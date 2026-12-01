#!/usr/bin/env python3
"""Credential-free local civilization qualification. Never deploys or contacts a world."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client-path", type=Path, help="official candidate SDK checkout, default sibling noema-civilization-client")
    parser.add_argument("--orin-path", type=Path, help="optional explicit Orin candidate checkout, enables mandatory actual-helper integration")
    parser.add_argument("--specs-path", type=Path, help="optional explicit Specs checkout, requires actual full-schema validation")
    parser.add_argument("--validation-python", type=Path, help="existing Python interpreter with jsonschema and referencing, default current interpreter")
    parser.add_argument("--max-workers", type=positive_int, default=2,
                        help="maximum Vitest workers (positive integer, default 2), leaves test deadlines unchanged")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    worker = root / "workers/noema"
    sdk = (args.client_path or root.parent / "noema-civilization-client").resolve()
    if not (sdk / "src/noema_client/client.py").is_file():
        parser.error("client path must contain the official SDK source checkout")
    orin = args.orin_path.resolve() if args.orin_path else None
    specs = args.specs_path.resolve() if args.specs_path else None
    if orin and not (orin / "src/noema_orin/official_client.py").is_file():
        parser.error("orin path must contain the actual official-client helper source")
    if specs and not (specs / "specs/hosted-observation.v1.schema.json").is_file():
        parser.error("specs path must contain the complete candidate hosted observation schema")
    if args.validation_python and not specs:
        parser.error("validation-python requires explicit specs-path")
    validation_python = (args.validation_python.absolute() if args.validation_python else Path(sys.executable))
    if specs:
        try:
            capability = subprocess.run([str(validation_python), "-c", "from jsonschema import Draft202012Validator; from referencing import Registry, Resource"],
                                        capture_output=True, text=True, check=False, timeout=10)
        except (OSError, subprocess.TimeoutExpired):
            parser.error("validation-python must be an existing interpreter with jsonschema and referencing")
        if capability.returncode:
            parser.error("schema validation requires existing jsonschema and referencing, use --validation-python, no packages are installed")
    vitest = worker / "node_modules/vitest/vitest.mjs"
    if not vitest.is_file():
        parser.error("existing Worker dependencies required, this runner never installs packages")
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(("NOEMA_", "SUPABASE_", "CF_", "CLOUDFLARE_"))}
    for key in ("CIVILIZATION_ORIN_PATH", "CIVILIZATION_SPECS_PATH", "CIVILIZATION_VALIDATION_PYTHON"):
        env.pop(key, None)
    if specs:
        env["CIVILIZATION_SPECS_PATH"] = str(specs)
        env["CIVILIZATION_VALIDATION_PYTHON"] = str(validation_python)
    if orin:
        env["CIVILIZATION_ORIN_PATH"] = str(orin)
    env["CIVILIZATION_CLIENT_PATH"] = str(sdk)
    env["NO_PROXY"] = "127.0.0.1,localhost"
    env["no_proxy"] = env["NO_PROXY"]
    tests = sorted({str(path.relative_to(worker)) for path in (worker / "test").glob("civilization-*.test.ts")} | {
        "test/agent-http-do-materials.test.ts", "test/agent-http-do-org-identity.test.ts",
        "test/agent-http-do-mounted-social.test.ts", "test/agent-http-do-repair-trace.test.ts"})
    command = ["node", str(vitest), "run", *tests, f"--maxWorkers={args.max_workers}"]
    sources = {
        "runtime_source_sha256": (worker / "src", "*.ts"),
        "runtime_test_sha256": (worker / "test", "*.ts"),
        "client_source_sha256": (sdk / "src", "*.py"),
        "runner_source_sha256": (root / "scripts", "qualify-civilization.py"),
    }
    if orin:
        sources["orin_source_sha256"] = (orin / "src", "*.py")
    if specs:
        sources["specs_source_sha256"] = (specs / "specs", "*.json")
    before = {key: source_digest(path, pattern) for key, (path, pattern) in sources.items()}
    optional_evidence = {}
    if orin:
        optional_evidence["orin_revision"] = revision(orin)
    if specs:
        optional_evidence["specs_revision"] = revision(specs)
        optional_evidence["schema_ids"] = [
            {"path": str(path.relative_to(specs)), "id": json.loads(path.read_text()).get("$id"),
             "authority": "selected Specs contract; acceptance and deployment not inferred from schema"}
            for path in sorted((specs / "specs").glob("*observation*.schema.json"))
        ]
    print(json.dumps({"local_only": True, "compatibility_evidence_only": True,
                      "schema_validation": "REQUIRED" if specs else "NOT_RUN",
                      "requested_observation_schema": "noema.hosted-observation/1",
                      "identity_schema": "noema.observation-identity/1", **optional_evidence, "runtime_revision": revision(root),
                      "client_revision": revision(sdk), **before, "command": command,
                      "max_workers": args.max_workers,
                      "limits": ["in-memory Cloudflare platform storage, not hosted acceptance",
                                 "no SQL canonical settlement durability or production recovery proof",
                                 "candidate SDK source, not a released distribution",
                                 "before/after source digests are not hermetic execution or transient-drift detection"]}), flush=True)
    result = subprocess.run(command, cwd=worker, env=env, check=False).returncode
    after = {}
    unreadable = []
    for key, (path, pattern) in sources.items():
        try:
            after[key] = source_digest(path, pattern)
        except OSError:
            unreadable.append(key)
    changed = sorted(key for key in sources if before[key] != after.get(key))
    qualified = result == 0 and not changed
    print(json.dumps({"schema_validation": ("PASS" if qualified else "FAILED") if specs else "NOT_RUN",
                      "source_stability": "FAILED" if changed else "PASS", "changed_sources": changed,
                      "unreadable_sources": sorted(unreadable), "source_sha256_after": after,
                      "candidate_only": True}), flush=True)
    return result or (2 if changed else 0)


def positive_int(value: str) -> int:
    try:
        result = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be a positive integer") from exc
    if result < 1:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return result


def source_digest(path: Path, pattern: str) -> str:
    digest = hashlib.sha256()
    for source in sorted(path.rglob(pattern)):
        digest.update(str(source.relative_to(path)).encode())
        digest.update(b"\0")
        digest.update(source.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def revision(path: Path) -> str:
    return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=path, text=True).strip()


if __name__ == "__main__":
    sys.exit(main())
