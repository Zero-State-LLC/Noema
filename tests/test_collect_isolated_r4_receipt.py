"""Operator-facing local receipt collection must not manufacture acceptance."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "scripts" / "collect_isolated_r4_receipt.py"


def run_collector(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(CLI), *args], cwd=ROOT, capture_output=True, text=True, check=False
    )


def test_metadata_collection_does_not_claim_unexecuted_checks() -> None:
    result = run_collector()
    assert result.returncode == 0
    receipt = json.loads(result.stdout)
    assert receipt["evidence_kind"] == "local_metadata_only"
    assert receipt["acceptance_verified"] is False
    assert receipt["ac17_status"] == "not_run_by_collector"
    assert receipt["c9_status"] == "not_run_by_collector"
    assert receipt["workerd_alarm_hibernation_777"] == "not_run_by_collector"
    assert set(receipt["r4_slices"].values()) == {"not_run_by_collector"}
    assert receipt["privacy_redaction_exit_code"] is None


def test_clean_pack_is_only_redaction_evidence(tmp_path: Path) -> None:
    (tmp_path / "public.json").write_text('{"note":"public control"}', encoding="utf-8")
    result = run_collector("--pack-dir", str(tmp_path))
    assert result.returncode == 0
    receipt = json.loads(result.stdout)
    assert receipt["privacy_redaction_exit_code"] == 0
    assert receipt["acceptance_verified"] is False


def test_private_pack_fails_without_echoing_private_text(tmp_path: Path) -> None:
    private_text = "SYNTHETIC_PRIVATE_BODY_40"
    (tmp_path / "private.json").write_text(
        json.dumps({"private_inbox": [private_text]}), encoding="utf-8"
    )
    result = run_collector("--pack-dir", str(tmp_path))
    assert result.returncode == 1
    assert json.loads(result.stdout)["privacy_redaction_exit_code"] == 1
    assert private_text not in result.stdout + result.stderr


def test_missing_pack_is_an_error_not_success(tmp_path: Path) -> None:
    result = run_collector("--pack-dir", str(tmp_path / "missing"))
    assert result.returncode == 2
    assert json.loads(result.stdout)["privacy_redaction_exit_code"] == 2
