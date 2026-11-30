"""Exercise the receipt verifier as an offline operator command, using synthetic claims."""

import copy
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "scripts" / "verify_qualification_receipt.py"
RUN = "20261130t000000z"


def claims() -> tuple[dict, dict]:
    manifest = {
        "schema": "noema-qualification-manifest/1", "run_id": RUN,
        "source_commit": "a" * 40, "worker": f"noema-733-acc-{RUN}",
        "worker_version": "synthetic-worker-version", "target_world": "test.hosted-canonical.synthetic",
        "configured_default_world": "test.hosted-canonical.synthetic-default",
        "required_checks": {key: ["synthetic_control"] for key in ["g1", "g2", "r0", "ac17"]},
    }
    receipt = {**manifest, "schema": "noema-733-hosted-gates/1", "source_tree_clean": True,
               "no_production_routes": True, "all_required_passed": True,
               "worker_url": f"https://noema-733-acc-{RUN}.zer0state-noema.workers.dev",
               "gates": {key: "passed" for key in ["g1", "g2", "g3", "r0", "ac17"]},
               "production_worker_version_control": {"unchanged": True, "production_version_before": "synthetic-production", "production_version_after": "synthetic-production"},
               "teardown": {"deleted": True, "secrets_scrubbed": True}}
    for section in ["g1_isolation", "g2_s3_readback", "r0_presentation", "ac17_stale_trace"]:
        receipt[section] = {"passed": True, "checks": {"synthetic_control": True}}
    receipt["g3_watch_home"] = {key: True for key in ["passed", "keyboard_ok", "skip_link_ok", "pause_refresh_ok", "reduced_motion_ok", "aria_live_bounded", "contrast_ok", "home_degradation_ok", "sentinel_absent"]}
    receipt["g3_watch_home"]["status"] = "recorded"
    return receipt, manifest


def invoke(tmp_path: Path, receipt: object, manifest: object) -> subprocess.CompletedProcess[str]:
    r, m = tmp_path / "receipt.json", tmp_path / "manifest.json"
    r.write_text(json.dumps(receipt), encoding="utf-8")
    m.write_text(json.dumps(manifest), encoding="utf-8")
    return subprocess.run([sys.executable, str(CLI), str(r), str(m)], capture_output=True, text=True, check=False)


def test_consistent_synthetic_claims_pass_only_consistency(tmp_path: Path) -> None:
    result = invoke(tmp_path, *claims())
    assert result.returncode == 0
    assert json.loads(result.stdout) == {"ok": True, "errors": [], "claim": "offline_consistency_only"}


@pytest.mark.parametrize("field", ["run_id", "source_commit", "worker", "worker_version", "target_world", "configured_default_world"])
def test_mixed_or_stale_binding_is_rejected(tmp_path: Path, field: str) -> None:
    receipt, manifest = claims()
    receipt[field] = "other-source-value"
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert f"binding_{field}" in json.loads(result.stdout)["errors"]


@pytest.mark.parametrize("section", ["g1_isolation", "g2_s3_readback", "g3_watch_home", "r0_presentation", "ac17_stale_trace"])
def test_missing_required_section_cannot_inherit_summary_pass(tmp_path: Path, section: str) -> None:
    receipt, manifest = claims()
    del receipt[section]
    assert invoke(tmp_path, receipt, manifest).returncode == 1


@pytest.mark.parametrize("bad", [False, "true", 1, None])
def test_non_boolean_phase_checks_fail(tmp_path: Path, bad: object) -> None:
    receipt, manifest = claims()
    receipt["ac17_stale_trace"]["checks"]["synthetic_control"] = bad
    assert invoke(tmp_path, receipt, manifest).returncode == 1


def test_missing_g3_check_and_empty_other_checks_fail(tmp_path: Path) -> None:
    receipt, manifest = claims()
    del receipt["g3_watch_home"]["keyboard_ok"]
    receipt["g1_isolation"]["checks"] = {}
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert {"g3_checks", "checks_g1"} <= set(json.loads(result.stdout)["errors"])


@pytest.mark.parametrize("field", ["source_tree_clean", "no_production_routes", "all_required_passed", "teardown", "production_worker_version_control"])
def test_missing_execution_controls_fail(tmp_path: Path, field: str) -> None:
    receipt, manifest = claims()
    del receipt[field]
    assert invoke(tmp_path, receipt, manifest).returncode == 1


@pytest.mark.parametrize("private", ["Authorization: Bearer SYNTHETIC_ONLY_TOKEN", "person@private.invalid"])
def test_privacy_failure_never_echoes_rejected_values(tmp_path: Path, private: str) -> None:
    receipt, manifest = claims()
    receipt["notes"] = private
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert "privacy_redaction" in json.loads(result.stdout)["errors"]
    assert private not in result.stdout + result.stderr


@pytest.mark.parametrize("bad", [[], None, "malformed fixture"])
def test_non_object_input_is_bounded_error(tmp_path: Path, bad: object) -> None:
    _, manifest = claims()
    result = invoke(tmp_path, bad, manifest)
    assert result.returncode == 2
    assert json.loads(result.stdout)["errors"] == ["input_error"]


def test_oversized_input_is_error(tmp_path: Path) -> None:
    receipt, manifest = claims()
    receipt["notes"] = "x" * (2 * 1024 * 1024)
    assert invoke(tmp_path, receipt, manifest).returncode == 2


def test_inputs_remain_unchanged(tmp_path: Path) -> None:
    receipt, manifest = claims()
    original = copy.deepcopy((receipt, manifest))
    assert invoke(tmp_path, receipt, manifest).returncode == 0
    assert (json.loads((tmp_path / "receipt.json").read_text()), json.loads((tmp_path / "manifest.json").read_text())) == original


@pytest.mark.parametrize("bad", [None, {}, {"g1": []}, {"g1": [None]}])
def test_missing_independent_named_checks_cannot_pass(tmp_path: Path, bad: object) -> None:
    receipt, manifest = claims()
    manifest["required_checks"] = bad
    assert invoke(tmp_path, receipt, manifest).returncode == 1


def test_declared_check_cannot_be_replaced_by_unrelated_success(tmp_path: Path) -> None:
    receipt, manifest = claims()
    receipt["g1_isolation"]["checks"] = {"unrelated_true": True}
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert "required_checks_g1" in json.loads(result.stdout)["errors"]
