from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "check_expected_skips.py"


def _report(path: Path, cases: list[tuple[str, str, bool]]) -> Path:
    body = "".join(
        f'<testcase classname="{cls}" name="{name}">' + ('<skipped message="why"/>' if skipped else "") + "</testcase>"
        for cls, name, skipped in cases
    )
    path.write_text(f'<testsuites><testsuite name="s">{body}</testsuite></testsuites>', encoding="utf-8")
    return path


def _run(tmp_path: Path, cases: list[tuple[str, str, bool]]) -> subprocess.CompletedProcess[str]:
    allow = tmp_path / "allow.json"
    allow.write_text(json.dumps({"python": [{"id": "tests.a::test_listed", "reason": "needs PostgreSQL"}]}), encoding="utf-8")
    report = _report(tmp_path / "junit.xml", cases)
    return subprocess.run(
        [sys.executable, str(SCRIPT), "python", str(report), "--allowlist", str(allow)],
        capture_output=True,
        text=True,
        check=False,
    )


def test_listed_skip_passes(tmp_path: Path) -> None:
    result = _run(tmp_path, [("tests.a", "test_listed", True), ("tests.a", "test_runs", False)])
    assert result.returncode == 0, result.stderr


def test_unlisted_skip_fails_and_names_the_fix(tmp_path: Path) -> None:
    result = _run(tmp_path, [("tests.a", "test_listed", True), ("tests.b", "test_needs_specs", True)])
    assert result.returncode == 1
    assert "Unexpected skip in python: tests.b::test_needs_specs" in result.stderr
    assert "scripts/expected-skips.json" in result.stderr


def test_empty_report_fails(tmp_path: Path) -> None:
    assert _run(tmp_path, []).returncode == 1


def test_allowlist_entries_give_a_reason() -> None:
    allow = json.loads((ROOT / "scripts" / "expected-skips.json").read_text(encoding="utf-8"))
    for suite, entries in allow.items():
        for entry in entries:
            assert entry["reason"].strip(), f"{suite}: {entry['id']} has no reason"
