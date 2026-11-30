#!/usr/bin/env python3
"""Offline consistency check for an existing 733 receipt and independent run manifest.

This validates recorded claims, not their truth, signature or actual hosted execution.
No provider, network or subprocess calls are made. Historical receipts are not edited.
"""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

from validate_study_privacy_redaction import scan_text

MAX_BYTES = 2 * 1024 * 1024
MAX_DEPTH = 64
MAX_NODES = 100_000
BINDINGS = ("run_id", "source_commit", "worker", "worker_version", "target_world", "configured_default_world")
SECTIONS = {
    "g1": "g1_isolation", "g2": "g2_s3_readback", "g3": "g3_watch_home",
    "r0": "r0_presentation", "ac17": "ac17_stale_trace",
}
G3_FLAGS = (
    "passed", "keyboard_ok", "skip_link_ok", "pause_refresh_ok", "reduced_motion_ok",
    "aria_live_bounded", "contrast_ok", "home_degradation_ok", "sentinel_absent",
)


def unique_object(pairs: list[tuple[str, object]]) -> dict:
    """Reject duplicate decoded keys, including escaped aliases, at every depth."""
    obj: dict = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate key")
        obj[key] = value
    return obj


def bounded_json(text: str) -> dict:
    # Bound depth before recursive JSON decoding. Brackets inside strings do not
    # count, including escaped quotes and backslashes. Syntax remains json's job.
    depth = 0
    quoted = escaped = False
    for char in text:
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quoted = False
        elif char == '"':
            quoted = True
        elif char in "[{":
            depth += 1
            if depth > MAX_DEPTH:
                raise ValueError("input too deep")
        elif char in "]}":
            depth -= 1
    obj = json.loads(text, object_pairs_hook=unique_object)
    if not isinstance(obj, dict):
        raise ValueError("input must be an object")
    pending: list[object] = [obj]
    nodes = 0
    while pending:
        value = pending.pop()
        nodes += 1
        if nodes > MAX_NODES:
            raise ValueError("input too complex")
        if isinstance(value, dict):
            pending.extend(value.keys())
            pending.extend(value.values())
        elif isinstance(value, list):
            pending.extend(value)
        elif isinstance(value, str):
            value.encode("utf-8", errors="strict")
        elif isinstance(value, float) and not math.isfinite(value):
            raise ValueError("nonfinite number")
    return obj


def read_object(path: Path) -> dict:
    with path.open("rb") as source:
        raw = source.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("input too large")
    # Strict UTF-8 only, no BOM or automatic UTF-16/32 detection.
    return bounded_json(raw.decode("utf-8", errors="strict"))


def verify(receipt: dict, manifest: dict) -> list[str]:
    errors: list[str] = []
    if manifest.get("schema") != "noema-qualification-manifest/1":
        errors.append("manifest_schema")
    if receipt.get("schema") != "noema-733-hosted-gates/1":
        errors.append("receipt_schema")
    for key in BINDINGS:
        expected = manifest.get(key)
        if not isinstance(expected, str) or not expected.strip() or receipt.get(key) != expected:
            errors.append(f"binding_{key}")
    sha = manifest.get("source_commit")
    if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{40}", sha):
        errors.append("manifest_source_commit")
    run = manifest.get("run_id")
    if not isinstance(run, str) or not re.fullmatch(r"[0-9]{8}t[0-9]{6}z", run):
        errors.append("manifest_run_id")
    if manifest.get("worker") != f"noema-733-acc-{run}":
        errors.append("manifest_worker")
    for key in ("target_world", "configured_default_world"):
        world = manifest.get(key)
        if (not isinstance(world, str)
                or not re.fullmatch(r"test\.hosted-canonical\.[A-Za-z0-9][A-Za-z0-9.-]{0,47}", world)
                or world.endswith(".") or ".." in world):
            errors.append(f"manifest_{key}")
    if manifest.get("target_world") == manifest.get("configured_default_world"):
        errors.append("manifest_distinct_worlds")
    if receipt.get("worker_url") != f"https://{manifest.get('worker')}.zer0state-noema.workers.dev":
        errors.append("worker_url")
    if receipt.get("source_tree_clean") is not True or receipt.get("no_production_routes") is not True:
        errors.append("source_or_route_control")
    if receipt.get("all_required_passed") is not True:
        errors.append("required_verdict")
    gates = receipt.get("gates")
    required_checks = manifest.get("required_checks")
    required_gates = set(SECTIONS) - {"g3"}
    if (not isinstance(required_checks, dict)
            or set(required_checks) != required_gates
            or any(not isinstance(names, list) or not names
                   or any(not isinstance(name, str) or not name.strip() for name in names)
                   or len(names) != len(set(names))
                   for names in required_checks.values())):
        errors.append("manifest_required_checks")
    for gate, key in SECTIONS.items():
        if not isinstance(gates, dict) or gates.get(gate) != "passed":
            errors.append(f"gate_{gate}")
        section = receipt.get(key)
        if not isinstance(section, dict) or section.get("passed") is not True:
            errors.append(f"section_{gate}")
            continue
        if gate == "g3":
            if section.get("status") != "recorded" or any(section.get(flag) is not True for flag in G3_FLAGS):
                errors.append("g3_checks")
        else:
            checks = section.get("checks")
            expected_checks = required_checks.get(gate) if isinstance(required_checks, dict) else None
            if not isinstance(expected_checks, list) or not expected_checks or any(not isinstance(name, str) or not name for name in expected_checks):
                errors.append(f"manifest_checks_{gate}")
            elif not isinstance(checks, dict) or any(checks.get(name) is not True for name in expected_checks):
                errors.append(f"required_checks_{gate}")
            if not isinstance(checks, dict) or not checks or any(value is not True for value in checks.values()):
                errors.append(f"checks_{gate}")
    control = receipt.get("production_worker_version_control")
    if (not isinstance(control, dict) or control.get("unchanged") is not True
            or not isinstance(control.get("production_version_before"), str)
            or not control["production_version_before"].strip()
            or control.get("production_version_before") != control.get("production_version_after")):
        errors.append("production_version_control")
    teardown = receipt.get("teardown")
    if not isinstance(teardown, dict) or teardown.get("deleted") is not True or teardown.get("secrets_scrubbed") is not True:
        errors.append("teardown")
    # Report only rule identifiers, never rejected values or private source lines.
    if scan_text(json.dumps(receipt), "receipt.json") or scan_text(json.dumps(manifest), "manifest.json"):
        errors.append("privacy_redaction")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    try:
        errors = verify(read_object(args.receipt), read_object(args.manifest))
    except (OSError, ValueError, RecursionError):
        print(json.dumps({"ok": False, "errors": ["input_error"], "claim": "offline_consistency_only"}))
        return 2
    print(json.dumps({"ok": not errors, "errors": errors, "claim": "offline_consistency_only"}))
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
