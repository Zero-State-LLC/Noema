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
    before = (r.read_bytes(), m.read_bytes())
    result = subprocess.run([sys.executable, str(CLI), str(r), str(m)], capture_output=True, text=True, check=False, timeout=10)
    assert (r.read_bytes(), m.read_bytes()) == before
    return result


def test_consistent_synthetic_claims_pass_only_consistency(tmp_path: Path) -> None:
    result = invoke(tmp_path, *claims())
    assert result.returncode == 0
    assert json.loads(result.stdout) == {"ok": True, "errors": [], "claim": "offline_consistency_only"}


def invoke_raw(tmp_path: Path, raw: bytes, *, manifest_input: bool = False) -> subprocess.CompletedProcess[str]:
    """Use actual input bytes, not a round trip through the fixture encoder."""
    receipt, manifest = claims()
    r, m = tmp_path / "receipt.json", tmp_path / "manifest.json"
    r.write_bytes(json.dumps(receipt).encode())
    m.write_bytes(json.dumps(manifest).encode())
    (m if manifest_input else r).write_bytes(raw)
    before = (r.read_bytes(), m.read_bytes())
    result = subprocess.run([sys.executable, str(CLI), str(r), str(m)], capture_output=True, text=True, check=False, timeout=10)
    assert (r.read_bytes(), m.read_bytes()) == before
    return result


@pytest.mark.parametrize("manifest_input", [False, True])
@pytest.mark.parametrize("ambiguous", [
    b'{"notes":"Authorization: Bearer SYNTHETIC_PRIVATE","notes":"safe"}',
    b'{"nested":{"x":false,"\\u0078":true}}',
    b'{"notes":NaN}', b'{"notes":Infinity}', b'{"notes":-Infinity}',
    b'{"notes":1e9999}', b'{"notes":"\\ud800"}',
    b'\xff{"notes":"SYNTHETIC_PRIVATE"}',
    '{"notes":"SYNTHETIC_PRIVATE"}'.encode("utf-16"),
    b'\xef\xbb\xbf{}',
    b'{"notes":' + b'[' * 100 + b'0' + b']' * 100 + b'}',
])
def test_ambiguous_or_unbounded_decoding_fails_safely(tmp_path: Path, manifest_input: bool, ambiguous: bytes) -> None:
    result = invoke_raw(tmp_path, ambiguous, manifest_input=manifest_input)
    assert result.returncode == 2
    assert json.loads(result.stdout) == {"ok": False, "errors": ["input_error"], "claim": "offline_consistency_only"}
    assert result.stderr == ""
    assert "SYNTHETIC_PRIVATE" not in result.stdout


@pytest.mark.parametrize("bad", [
    {"g1": ["synthetic_control"], "g2": ["synthetic_control"], "r0": ["synthetic_control"], "ac17": ["synthetic_control"], "extra": ["silently_ignored"]},
    {key: ["synthetic_control", "synthetic_control"] for key in ["g1", "g2", "r0", "ac17"]},
    {key: [" "] for key in ["g1", "g2", "r0", "ac17"]},
    [], "synthetic_control", True,
])
def test_malformed_required_check_declarations_fail(tmp_path: Path, bad: object) -> None:
    receipt, manifest = claims()
    manifest["required_checks"] = bad
    if isinstance(bad, dict):
        for section in ["g1_isolation", "g2_s3_readback", "r0_presentation", "ac17_stale_trace"]:
            receipt[section]["checks"][" "] = True
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert "manifest_required_checks" in json.loads(result.stdout)["errors"]


@pytest.mark.parametrize("field", ["run_id", "source_commit", "worker", "worker_version", "target_world", "configured_default_world"])
@pytest.mark.parametrize("bad", [None, [], {}, True, 7, ""])
def test_wrong_typed_or_empty_bindings_fail_without_traceback(tmp_path: Path, field: str, bad: object) -> None:
    receipt, manifest = claims()
    receipt[field] = manifest[field] = bad
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert f"binding_{field}" in json.loads(result.stdout)["errors"]
    assert result.stderr == ""


def test_additional_true_receipt_checks_do_not_replace_manifest_names(tmp_path: Path) -> None:
    receipt, manifest = claims()
    receipt["g1_isolation"]["checks"]["additional_control"] = True
    assert invoke(tmp_path, receipt, manifest).returncode == 0


@pytest.mark.parametrize("raw", [b'{"Authorization: Bearer SYNTHETIC_PRIVATE":', b'"person@private.invalid" trailing', b'{"notes":"\\xPRIVATE"}'])
def test_secret_bearing_malformed_json_is_rule_only(tmp_path: Path, raw: bytes) -> None:
    result = invoke_raw(tmp_path, raw)
    assert result.returncode == 2
    assert json.loads(result.stdout)["errors"] == ["input_error"]
    assert result.stderr == ""


@pytest.mark.parametrize("manifest_input", [False, True])
def test_duplicate_key_cannot_hide_failed_binding_in_otherwise_passing_claims(tmp_path: Path, manifest_input: bool) -> None:
    receipt, manifest = claims()
    obj = manifest if manifest_input else receipt
    raw = json.dumps(obj).encode()
    raw = b'{"source_commit":"stale-source",' + raw[1:]
    result = invoke_raw(tmp_path, raw, manifest_input=manifest_input)
    assert result.returncode == 2
    assert json.loads(result.stdout)["errors"] == ["input_error"]
    assert result.stderr == ""


@pytest.mark.parametrize("count,expected", [(63, 0), (64, 2)])
def test_depth_limit_is_explicit_and_shallow_claims_still_pass(tmp_path: Path, count: int, expected: int) -> None:
    receipt, _ = claims()
    raw = json.dumps(receipt).encode()
    raw = raw[:-1] + b',"notes":' + b'[' * count + b'0' + b']' * count + b'}'
    assert invoke_raw(tmp_path, raw).returncode == expected


def test_node_budget_rejects_wide_document_below_byte_limit(tmp_path: Path) -> None:
    raw = b'{"notes":[' + b'0,' * 100_000 + b'0]}'
    assert len(raw) < 2 * 1024 * 1024
    result = invoke_raw(tmp_path, raw)
    assert result.returncode == 2
    assert json.loads(result.stdout)["errors"] == ["input_error"]
    assert result.stderr == ""


def test_json_brackets_and_escapes_in_strings_do_not_count_as_depth(tmp_path: Path) -> None:
    receipt, manifest = claims()
    receipt["notes"] = '[\\"' * 100 + '\\]' * 100 + ' café 😀'
    assert invoke(tmp_path, receipt, manifest).returncode == 0


@pytest.mark.parametrize("gate", ["g1", "g2", "r0", "ac17"])
@pytest.mark.parametrize("bad", [None, {}, "synthetic_control", [None], [[]], [True], [], [""], [" "]])
def test_each_required_gate_has_named_string_list(tmp_path: Path, gate: str, bad: object) -> None:
    receipt, manifest = claims()
    manifest["required_checks"][gate] = bad
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert "manifest_required_checks" in json.loads(result.stdout)["errors"]
    assert result.stderr == ""


@pytest.mark.parametrize("gate", ["g1", "g2", "r0", "ac17"])
def test_missing_required_manifest_gate_fails(tmp_path: Path, gate: str) -> None:
    receipt, manifest = claims()
    del manifest["required_checks"][gate]
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert "manifest_required_checks" in json.loads(result.stdout)["errors"]


@pytest.mark.parametrize("version", [True, 1, ["synthetic-production"], {"version": "synthetic-production"}, " "])
def test_production_version_control_requires_nonblank_strings(tmp_path: Path, version: object) -> None:
    receipt, manifest = claims()
    receipt["production_worker_version_control"].update(production_version_before=version, production_version_after=version)
    result = invoke(tmp_path, receipt, manifest)
    assert result.returncode == 1
    assert "production_version_control" in json.loads(result.stdout)["errors"]
    assert result.stderr == ""


def test_missing_file_has_no_path_or_traceback_disclosure(tmp_path: Path) -> None:
    missing = tmp_path / "person@private.invalid"
    result = subprocess.run([sys.executable, str(CLI), str(missing), str(missing)], capture_output=True, text=True, check=False, timeout=10)
    assert result.returncode == 2
    assert json.loads(result.stdout)["errors"] == ["input_error"]
    assert result.stderr == ""
    assert str(missing) not in result.stdout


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
