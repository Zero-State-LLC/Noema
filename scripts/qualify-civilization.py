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
    parser.add_argument("--specs-path", type=Path, help="optional explicit Specs checkout, records source and schema compatibility evidence")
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
    if specs and not (specs / "specs/observation-identity.v1.schema.json").is_file():
        parser.error("specs path must contain the candidate observation identity schema")
    vitest = worker / "node_modules/vitest/vitest.mjs"
    if not vitest.is_file():
        parser.error("existing Worker dependencies required, this runner never installs packages")
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(("NOEMA_", "SUPABASE_", "CF_", "CLOUDFLARE_"))}
    env.pop("CIVILIZATION_ORIN_PATH", None)
    if orin:
        env["CIVILIZATION_ORIN_PATH"] = str(orin)
    env["CIVILIZATION_CLIENT_PATH"] = str(sdk)
    env["NO_PROXY"] = "127.0.0.1,localhost"
    env["no_proxy"] = env["NO_PROXY"]
    tests = sorted(str(path.relative_to(worker)) for path in (worker / "test").glob("civilization-integration*.test.ts"))
    tests += ["test/agent-http-do-materials.test.ts", "test/agent-http-do-org-identity.test.ts",
              "test/agent-http-do-mounted-social.test.ts", "test/agent-http-do-repair-trace.test.ts"]
    command = ["node", str(vitest), "run", *tests]
    optional_evidence = {}
    if orin:
        optional_evidence["orin_revision"] = revision(orin)
        optional_evidence["orin_source_sha256"] = source_digest(orin / "src", "*.py")
    if specs:
        optional_evidence["specs_revision"] = revision(specs)
        optional_evidence["specs_source_sha256"] = source_digest(specs / "specs", "*.json")
        optional_evidence["schema_ids"] = [
            {"path": str(path.relative_to(specs)), "id": json.loads(path.read_text()).get("$id"),
             "authority": "proposed candidate" if path.name in {"observation-identity.v1.schema.json", "hosted-observation.v1.schema.json"} else "existing schema, acceptance not inferred"}
            for path in sorted((specs / "specs").glob("*observation*.schema.json"))
        ]
    print(json.dumps({"local_only": True, "compatibility_evidence_only": True,
                      "requested_observation_schema": "noema.hosted-observation/1",
                      "identity_schema": "noema.observation-identity/1", **optional_evidence, "runtime_revision": revision(root),
                      "client_revision": revision(sdk), "runtime_source_sha256": source_digest(worker / "src", "*.ts"),
                      "client_source_sha256": source_digest(sdk / "src", "*.py"), "command": command,
                      "limits": ["in-memory Cloudflare platform storage, not hosted acceptance",
                                 "no SQL canonical settlement durability or production recovery proof",
                                 "candidate SDK source, not a released distribution"]}), flush=True)
    return subprocess.run(command, cwd=worker, env=env, check=False).returncode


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
