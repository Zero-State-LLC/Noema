import hashlib
import json
from pathlib import Path

from scripts.export_study_pack import export_study_pack
from scripts.validate_study_privacy_redaction import main, validate_pack
from scripts.verify_study_pack_reconstruction import (
    canonical_json,
    main as verify_main,
    sha256_digest_canonical,
    verify_pack,
)


def test_clean_pack_passes(tmp_path: Path) -> None:
    (tmp_path / "public_watch.jsonl").write_text(
        '{"actor":"surveyor-01","note":"contact owner@example.com","private_inbox":"[REDACTED]"}\n',
        encoding="utf-8",
    )
    assert validate_pack(tmp_path) == []
    assert main([str(tmp_path)]) == 0


def test_detects_raw_email(tmp_path: Path) -> None:
    (tmp_path / "events.jsonl").write_text('{"email":"alice@realdomain.org"}\n', encoding="utf-8")
    findings = validate_pack(tmp_path)
    assert any(f["rule"] == "raw_email" for f in findings)
    assert main([str(tmp_path)]) == 1


def test_detects_tokens(tmp_path: Path) -> None:
    (tmp_path / "trace.log").write_text(
        "GET /play/callback?token_hash=abc123456\nAuthorization: Bearer secret-tok\n",
        encoding="utf-8",
    )
    findings = validate_pack(tmp_path)
    assert len([f for f in findings if f["rule"] == "session_or_callback_token"]) == 2


def test_detects_private_inbox_content(tmp_path: Path) -> None:
    (tmp_path / "state.json").write_text('{"private_inbox":["secret dm"]}\n', encoding="utf-8")
    findings = validate_pack(tmp_path)
    assert any(f["rule"] == "private_inbox_content" for f in findings)


def test_detects_internal_uuid_on_public_watch_surface(tmp_path: Path) -> None:
    (tmp_path / "watch_transcript.jsonl").write_text(
        '{"entity":"123e4567-e89b-12d3-a456-426614174000"}\n',
        encoding="utf-8",
    )
    findings = validate_pack(tmp_path)
    assert any(f["rule"] == "public_surface_internal_uuid" for f in findings)


def test_synced_leak_patterns_and_forbidden_private_fields(tmp_path: Path) -> None:
    samples = [
        ("api_key.json", '{"api_key":"real_secret_value"}', "forbidden_private_field"),
        ("password.json", '{"password":"hunter2secret"}', "forbidden_private_field"),
        ("cognition.json", '{"private_cognition":{"plan":"secret"}}', "forbidden_private_field"),
        ("prompt.json", '{"prompt_text":"You are a secret system prompt."}', "forbidden_private_field"),
        ("openai.log", "leaked sk-live-9876543210abcdef\n", "session_or_callback_token"),
        ("github.log", "token ghp_1234567890abcdef123456\n", "session_or_callback_token"),
        ("pem.txt", "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\n", "session_or_callback_token"),
        ("bearer.txt", "Bearer AbCdEf1234567890\n", "session_or_callback_token"),
        ("unsafe_owner_email.json", '{"owner_id":"user@example.com"}', "forbidden_private_field"),
        ("unsafe_owner_uuid.json", '{"owner_id":"123e4567-e89b-12d3-a456-426614174000"}', "forbidden_private_field"),
        ("operator_owner.json", '{"operator_owner_id":"player.alice"}', "forbidden_private_field"),
    ]
    for name, body, expected_rule in samples:
        sub = tmp_path / name.replace(".", "_")
        sub.mkdir()
        (sub / name).write_text(body, encoding="utf-8")
        findings = validate_pack(sub)
        assert any(f["rule"] == expected_rule for f in findings), f"{name}: got {findings}"
        assert main([str(sub)]) == 1


def test_allows_canonical_redacted_study_bundle_with_safe_in_world_owner_id(tmp_path: Path) -> None:
    bundle = {
        "schema_version": "noema.study_export.v1",
        "world_id": "study.clean",
        "redaction_summary": {
            "stripped_keys": ["api_key", "password", "private_cognition", "prompt_text", "world_seed"],
        },
        "world_state": {
            "rooms": {
                "room.hub": {
                    "entities": [
                        {"entity_id": "entity.workshop-1", "owner_id": "org.reach", "protocol_tokens": {"a": 1}}
                    ]
                }
            },
            "items": {"item.1": {"owner_id": "player.alice"}},
        },
    }
    (tmp_path / "study-bundle.json").write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    assert validate_pack(tmp_path) == []
    assert main([str(tmp_path)]) == 0


def test_verify_study_pack_v1_canonical_digests_and_extra_file_rejection(tmp_path: Path) -> None:
    src = tmp_path / "src"
    pack = tmp_path / "pack"
    src.mkdir()

    world_state = {"world_id": "study.recon", "cycle": 2, "sequence": 4, "rooms": {}}
    events = [{"event_id": "ev.1", "event_type": "HARVEST", "sequence": 4, "cycle": 2}]
    state_digest = sha256_digest_canonical(world_state)
    core = {
        "schema_version": "noema.study_export.v1",
        "study_id": "study.recon",
        "world_id": "study.recon",
        "cycle": 2,
        "sequence": 4,
        "event_count": len(events),
        "state_digest": state_digest,
        "world_state": world_state,
        "events": events,
    }
    study_bundle = {**core, "bundle_digest": sha256_digest_canonical(core), "redaction_verified": True}
    (src / "study-bundle.json").write_text(json.dumps(study_bundle, indent=2), encoding="utf-8")

    export_study_pack(src, pack, "study.recon", "worker-test")
    res = verify_pack(pack)
    assert res["ok"] is True, res
    assert res["manifest_format"] == "noema.study_pack.v1"
    assert res["unexpected_files"] == []
    assert verify_main([str(pack)]) == 0

    # Extra unmanifested file MUST fail closed!
    (pack / "sneaky-extra.txt").write_text("unmanifested", encoding="utf-8")
    extra_res = verify_pack(pack)
    assert extra_res["ok"] is False
    assert "sneaky-extra.txt" in extra_res["unexpected_files"]
    assert verify_main([str(pack)]) == 1
    (pack / "sneaky-extra.txt").unlink()

    # Tampered canonical state_digest inside valid-manifest file MUST fail closed!
    bad_src = tmp_path / "bad_src"
    bad_pack = tmp_path / "bad_pack"
    bad_src.mkdir()
    tampered_bundle = dict(study_bundle)
    tampered_bundle["state_digest"] = "sha256:" + ("0" * 64)
    (bad_src / "study-bundle.json").write_text(json.dumps(tampered_bundle, indent=2), encoding="utf-8")
    export_study_pack(bad_src, bad_pack, "study.recon", "worker-test")
    bad_res = verify_pack(bad_pack)
    assert bad_res["ok"] is False
    assert any("state_digest mismatch" in err for err in bad_res["errors"])


def test_verify_reproducibility_bundle_v1_manifest_and_extra_file_rejection(tmp_path: Path) -> None:
    bundle_dir = tmp_path / "repro-bundle"
    (bundle_dir / "artifacts").mkdir(parents=True)

    artifact_payloads = {
        "artifacts/world-config.json": {"world_id": "study.repro"},
        "artifacts/agent-manifest.json": {"world_id": "study.repro"},
        "artifacts/agent-state-snapshot.json": {"world_id": "study.repro"},
        "artifacts/observatory-run.json": {"schema_version": "observatory-analysis-run/0.3"},
        "artifacts/captured-test.json": {"schema_version": "captured-test/0.5"},
        "artifacts/observatory-audit.json": [],
        "artifacts/eligibility-ledger.json": {"artifact_type": "psr2_eligibility_ledger"},
        "artifacts/actions-summary.json": {"world_id": "study.repro"},
        "artifacts/lab-result.json": {"schema_version": "lab-result/0.4"},
        "artifacts/lab-audit.json": [],
        "artifacts/compiler-result.json": {"schema_version": "compiler-result/0.5"},
        "artifacts/compiler-audit.json": [],
        "artifacts/privacy-receipt.json": {"exit_code": 0, "ok": True, "findings": []},
        "artifacts/report.json": {"artifact_type": "psr2_reproducibility_report"},
    }
    bundle_obj = {
        "schema_version": "reproducibility-bundle/1.0",
        "bundle_id": "bundle.test",
        "phenomenon_case_id": "case.test",
        "world_config": "artifacts/world-config.json",
        "world_seed": "seed-01",
        "protocol_versions": ["reproducibility-bundle/1.0"],
        "agent_manifest": "artifacts/agent-manifest.json",
        "agent_state_snapshot": "artifacts/agent-state-snapshot.json",
        "original_trajectory": "artifacts/observatory-run.json",
        "minimal_world_state": "artifacts/captured-test.json",
        "situation": "artifacts/observatory-audit.json",
        "observations": "artifacts/eligibility-ledger.json",
        "actions": "artifacts/actions-summary.json",
        "outcomes": "artifacts/lab-result.json",
        "replications": "artifacts/lab-audit.json",
        "perturbations": "artifacts/compiler-result.json",
        "ablations": "artifacts/lab-result.json",
        "counterfactuals": "artifacts/compiler-audit.json",
        "metrics": "artifacts/privacy-receipt.json",
        "report": "artifacts/report.json",
        "equivalence_boundary": {},
    }
    all_files = {"reproducibility-bundle.json": bundle_obj, **artifact_payloads}
    artifact_digests = {}
    for rel, obj in sorted(all_files.items()):
        text = json.dumps(obj, sort_keys=True, indent=2) + "\n"
        raw = text.encode("utf-8")
        (bundle_dir / rel).write_bytes(raw)
        artifact_digests[rel] = {
            "artifact_role": "artifact",
            "schema_version": "json",
            "canonical_sha256": sha256_digest_canonical(obj),
            "file_sha256": f"sha256:{hashlib.sha256(raw).hexdigest()}",
            "bytes": len(raw),
        }

    manifest_core = {
        "manifest_version": "psr2-reproducibility-manifest/1.0",
        "canonicalization": "noema-jcs/1",
        "bundle_id": "bundle.test",
        "phenomenon_case_id": "case.test",
        "world_id": "study.repro",
        "campaign_id": "campaign.test",
        "artifact_count": len(artifact_digests),
        "artifact_digests": artifact_digests,
        "linkage": {},
    }
    bundle_digest = sha256_digest_canonical(
        {"manifest_core": manifest_core, "reproducibility_bundle": bundle_obj}
    )
    manifest = {**manifest_core, "bundle_digest": bundle_digest}
    (bundle_dir / "manifest.json").write_text(
        json.dumps(manifest, sort_keys=True, indent=2) + "\n", encoding="utf-8"
    )

    ok_res = verify_pack(bundle_dir)
    assert ok_res["ok"] is True, ok_res
    assert ok_res["manifest_format"] == "reproducibility-bundle/1.0"
    assert ok_res["verified_files"] == len(all_files)
    assert ok_res["canonical_digests_verified"] is True

    # Extra unmanifested file inside artifacts/ fails closed!
    (bundle_dir / "artifacts" / "rogue.json").write_text("{}\n", encoding="utf-8")
    rogue_res = verify_pack(bundle_dir)
    assert rogue_res["ok"] is False
    assert "artifacts/rogue.json" in rogue_res["unexpected_files"]
