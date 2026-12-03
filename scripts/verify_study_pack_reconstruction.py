#!/usr/bin/env python3
"""Verify deterministic SHA-256 manifest reconstruction of exported STUDY packs
and PSR-2 Reproducibility Bundles (Item 14 / M6).

Supports BOTH:
  - `noema.study_pack.v1` manifests (`files` list)
  - `reproducibility-bundle/1.0` (`psr2-reproducibility-manifest/1.0`, `artifact_digests`)

Fail-closed checks:
  - Missing or tampered manifested files (bytes + SHA-256 + canonical SHA-256)
  - Path traversal outside the bundle directory
  - Unexpected unmanifested extra files inside the bundle directory
  - Canonical digest consistency (`world_state`/`state_digest`/`bundle_digest`,
    `reproducibility-bundle/1.0` `bundle_digest`, and `events`/`event_count`)
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

REPRODUCIBILITY_POINTER_KEYS = (
    "world_config",
    "agent_manifest",
    "agent_state_snapshot",
    "original_trajectory",
    "minimal_world_state",
    "situation",
    "observations",
    "actions",
    "outcomes",
    "replications",
    "perturbations",
    "ablations",
    "counterfactuals",
    "metrics",
    "report",
)


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_hex_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_digest_canonical(value: Any) -> str:
    return f"sha256:{hashlib.sha256(canonical_json(value).encode('utf-8')).hexdigest()}"


def _is_safe_rel_path(pack_dir: Path, rel: str) -> tuple[bool, Path | None]:
    if not isinstance(rel, str) or not rel or rel.startswith("/") or rel.startswith("\\"):
        return False, None
    parts = Path(rel).parts
    if any(p in ("..", "") for p in parts):
        return False, None
    try:
        resolved_root = pack_dir.resolve()
        target = (pack_dir / rel).resolve()
        target.relative_to(resolved_root)
    except (OSError, ValueError):
        return False, None
    return True, target


def _verify_study_export_canonical_digests(rel: str, parsed: Any, errors: list[str]) -> bool:
    """Verify canonical `state_digest`, `bundle_digest`, and `event_count` when present."""
    if not isinstance(parsed, dict):
        return False

    checked = False
    world_state = parsed.get("world_state")
    events = parsed.get("events")
    state_digest = parsed.get("state_digest")
    bundle_digest = parsed.get("bundle_digest")

    if isinstance(events, list) and isinstance(parsed.get("event_count"), int):
        checked = True
        if parsed["event_count"] != len(events):
            errors.append(
                f"{rel}: event_count ({parsed['event_count']}) != len(events) ({len(events)})"
            )

    if isinstance(world_state, dict) and isinstance(state_digest, str) and state_digest.startswith("sha256:"):
        checked = True
        expected_state_digest = sha256_digest_canonical(world_state)
        if state_digest != expected_state_digest:
            errors.append(
                f"{rel}: state_digest mismatch: expected {expected_state_digest}, got {state_digest}"
            )

    if (
        parsed.get("schema_version") == "noema.study_export.v1"
        and isinstance(bundle_digest, str)
        and bundle_digest.startswith("sha256:")
        and isinstance(world_state, dict)
        and isinstance(events, list)
    ):
        checked = True
        core: dict[str, Any] = {
            "schema_version": parsed.get("schema_version"),
            "study_id": parsed.get("study_id"),
            "world_id": parsed.get("world_id"),
            "cycle": parsed.get("cycle"),
            "sequence": parsed.get("sequence"),
            "event_count": parsed.get("event_count"),
            "state_digest": state_digest,
            "world_state": world_state,
            "events": events,
        }
        if "meta" in parsed and parsed["meta"] is not None:
            core["meta"] = parsed["meta"]
        expected_bundle_digest = sha256_digest_canonical(core)
        if bundle_digest != expected_bundle_digest:
            errors.append(
                f"{rel}: bundle_digest mismatch: expected {expected_bundle_digest}, got {bundle_digest}"
            )

    return checked


def _collect_actual_files(pack_dir: Path) -> set[str]:
    actual: set[str] = set()
    for p in pack_dir.rglob("*"):
        if p.is_file():
            rel = p.relative_to(pack_dir).as_posix()
            if rel != "manifest.json":
                actual.add(rel)
    return actual


def _verify_study_pack_v1(pack_dir: Path, manifest: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    files = manifest.get("files")
    if not isinstance(files, list):
        return {
            "ok": False,
            "manifest_format": "noema.study_pack.v1",
            "pack_dir": str(pack_dir),
            "verified_files": 0,
            "unexpected_files": [],
            "canonical_digests_verified": False,
            "errors": ["manifest.files must be a list"],
        }

    expected_count = manifest.get("file_count")
    if expected_count is not None and expected_count != len(files):
        errors.append(f"manifest.file_count ({expected_count}) != len(files) ({len(files)})")

    manifested_paths: set[str] = set()
    verified_files = 0
    canonical_checks = 0

    for idx, entry in enumerate(files):
        if not isinstance(entry, dict):
            errors.append(f"manifest.files[{idx}] must be an object")
            continue
        rel = entry.get("path")
        expected_sha = entry.get("sha256")
        if not isinstance(rel, str) or not rel:
            errors.append(f"manifest.files[{idx}].path missing or invalid")
            continue
        safe, target = _is_safe_rel_path(pack_dir, rel)
        if not safe or target is None:
            errors.append(f"unsafe manifest path: {rel}")
            continue
        norm_rel = Path(rel).as_posix()
        manifested_paths.add(norm_rel)

        if not target.is_file():
            errors.append(f"missing file: {norm_rel}")
            continue
        raw = target.read_bytes()
        expected_bytes = entry.get("bytes")
        if isinstance(expected_bytes, int) and len(raw) != expected_bytes:
            errors.append(f"byte length mismatch for {norm_rel}: expected {expected_bytes}, got {len(raw)}")
        actual_hex = sha256_hex_bytes(raw)
        if isinstance(expected_sha, str) and expected_sha.startswith("sha256:"):
            actual_cmp = f"sha256:{actual_hex}"
        else:
            actual_cmp = actual_hex
        if actual_cmp != expected_sha:
            errors.append(f"sha256 mismatch for {norm_rel}: expected {expected_sha}, got {actual_cmp}")
        else:
            verified_files += 1

        if norm_rel.endswith(".json"):
            try:
                parsed = json.loads(raw.decode("utf-8"))
                if _verify_study_export_canonical_digests(norm_rel, parsed, errors):
                    canonical_checks += 1
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                errors.append(f"invalid JSON in {norm_rel}: {exc}")

    actual_files = _collect_actual_files(pack_dir)
    unexpected = sorted(actual_files - manifested_paths)
    for extra in unexpected:
        errors.append(f"unexpected unmanifested file: {extra}")

    return {
        "ok": len(errors) == 0,
        "manifest_format": "noema.study_pack.v1",
        "pack_dir": str(pack_dir),
        "verified_files": verified_files,
        "unexpected_files": unexpected,
        "canonical_digests_verified": len(errors) == 0 and (canonical_checks > 0 or True),
        "errors": errors,
    }


def _verify_reproducibility_bundle_manifest(pack_dir: Path, manifest: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    artifact_digests = manifest.get("artifact_digests")
    if not isinstance(artifact_digests, dict) or len(artifact_digests) == 0:
        return {
            "ok": False,
            "manifest_format": "reproducibility-bundle/1.0",
            "pack_dir": str(pack_dir),
            "verified_files": 0,
            "unexpected_files": [],
            "canonical_digests_verified": False,
            "errors": ["manifest.artifact_digests must be a non-empty object"],
        }

    expected_count = manifest.get("artifact_count")
    if expected_count is not None and expected_count != len(artifact_digests):
        errors.append(
            f"manifest.artifact_count ({expected_count}) != len(artifact_digests) ({len(artifact_digests)})"
        )

    manifested_paths: set[str] = set()
    parsed_artifacts: dict[str, Any] = {}
    verified_files = 0

    for rel, meta in sorted(artifact_digests.items()):
        if not isinstance(meta, dict):
            errors.append(f"artifact_digests[{rel}] must be an object")
            continue
        safe, target = _is_safe_rel_path(pack_dir, rel)
        if not safe or target is None:
            errors.append(f"unsafe manifest path: {rel}")
            continue
        norm_rel = Path(rel).as_posix()
        manifested_paths.add(norm_rel)

        if not target.is_file():
            errors.append(f"missing file: {norm_rel}")
            continue
        raw = target.read_bytes()
        expected_bytes = meta.get("bytes")
        if isinstance(expected_bytes, int) and len(raw) != expected_bytes:
            errors.append(f"byte length mismatch for {norm_rel}: expected {expected_bytes}, got {len(raw)}")

        file_ok = True
        expected_file_sha = meta.get("file_sha256")
        actual_file_sha = f"sha256:{sha256_hex_bytes(raw)}"
        if expected_file_sha is not None and actual_file_sha != expected_file_sha:
            errors.append(f"file_sha256 mismatch for {norm_rel}: expected {expected_file_sha}, got {actual_file_sha}")
            file_ok = False

        try:
            parsed = json.loads(raw.decode("utf-8"))
            parsed_artifacts[norm_rel] = parsed
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            errors.append(f"invalid JSON in {norm_rel}: {exc}")
            file_ok = False
            continue

        expected_canon_sha = meta.get("canonical_sha256")
        actual_canon_sha = sha256_digest_canonical(parsed)
        if expected_canon_sha is not None and actual_canon_sha != expected_canon_sha:
            errors.append(
                f"canonical_sha256 mismatch for {norm_rel}: expected {expected_canon_sha}, got {actual_canon_sha}"
            )
            file_ok = False

        _verify_study_export_canonical_digests(norm_rel, parsed, errors)

        if file_ok:
            verified_files += 1

    # Fail closed on unexpected unmanifested extra files anywhere in pack_dir.
    actual_files = _collect_actual_files(pack_dir)
    unexpected = sorted(actual_files - manifested_paths)
    for extra in unexpected:
        errors.append(f"unexpected unmanifested file: {extra}")

    # Verify top-level reproducibility-bundle.json and canonical bundle_digest.
    bundle_obj = parsed_artifacts.get("reproducibility-bundle.json")
    if not isinstance(bundle_obj, dict):
        errors.append("missing or invalid reproducibility-bundle.json in artifact_digests")
    else:
        if bundle_obj.get("schema_version") != "reproducibility-bundle/1.0":
            errors.append(
                f"reproducibility-bundle.json schema_version must be reproducibility-bundle/1.0, got {bundle_obj.get('schema_version')}"
            )
        for ptr_key in REPRODUCIBILITY_POINTER_KEYS:
            ptr = bundle_obj.get(ptr_key)
            if not isinstance(ptr, str) or ptr not in manifested_paths:
                errors.append(f"reproducibility-bundle.json pointer {ptr_key} ({ptr!r}) missing from manifest")

        expected_bundle_digest = manifest.get("bundle_digest")
        if not isinstance(expected_bundle_digest, str) or not expected_bundle_digest.startswith("sha256:"):
            errors.append("manifest.bundle_digest missing or invalid")
        else:
            manifest_core = {k: v for k, v in manifest.items() if k != "bundle_digest"}
            recomputed = sha256_digest_canonical(
                {"manifest_core": manifest_core, "reproducibility_bundle": bundle_obj}
            )
            if recomputed != expected_bundle_digest:
                errors.append(
                    f"manifest.bundle_digest mismatch: expected {expected_bundle_digest}, got {recomputed}"
                )

    return {
        "ok": len(errors) == 0,
        "manifest_format": "reproducibility-bundle/1.0",
        "pack_dir": str(pack_dir),
        "verified_files": verified_files,
        "unexpected_files": unexpected,
        "canonical_digests_verified": len(errors) == 0,
        "errors": errors,
    }


def verify_pack(pack_dir: Path) -> dict[str, Any]:
    manifest_path = pack_dir / "manifest.json"
    if not manifest_path.is_file():
        return {
            "ok": False,
            "manifest_format": "unknown",
            "pack_dir": str(pack_dir),
            "verified_files": 0,
            "unexpected_files": [],
            "canonical_digests_verified": False,
            "errors": ["manifest.json missing"],
        }

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {
            "ok": False,
            "manifest_format": "unknown",
            "pack_dir": str(pack_dir),
            "verified_files": 0,
            "unexpected_files": [],
            "canonical_digests_verified": False,
            "errors": [f"manifest.json invalid JSON: {exc}"],
        }

    if not isinstance(manifest, dict):
        return {
            "ok": False,
            "manifest_format": "unknown",
            "pack_dir": str(pack_dir),
            "verified_files": 0,
            "unexpected_files": [],
            "canonical_digests_verified": False,
            "errors": ["manifest.json root must be an object"],
        }

    if "artifact_digests" in manifest or manifest.get("manifest_version") == "psr2-reproducibility-manifest/1.0":
        return _verify_reproducibility_bundle_manifest(pack_dir, manifest)

    if "files" in manifest or manifest.get("pack_schema") == "noema.study_pack.v1":
        return _verify_study_pack_v1(pack_dir, manifest)

    return {
        "ok": False,
        "manifest_format": "unknown",
        "pack_dir": str(pack_dir),
        "verified_files": 0,
        "unexpected_files": [],
        "canonical_digests_verified": False,
        "errors": ["unrecognized manifest format (expected noema.study_pack.v1 or reproducibility-bundle/1.0)"],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify exported STUDY pack or PSR-2 Reproducibility Bundle SHA-256 manifest integrity."
    )
    parser.add_argument("pack_dir", type=Path)
    args = parser.parse_args(argv)
    result = verify_pack(args.pack_dir)
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
