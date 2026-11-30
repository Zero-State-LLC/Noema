"""Actual shell probes of the test-only CI manual source guard, not scheduler proof."""
from pathlib import Path
import re
import subprocess

import pytest

from test_runtime_ci_workflow import _run_steps

WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/ci.yml"
SHA = "a" * 40


def guard_steps():
    steps = [step for step in _run_steps(WORKFLOW.read_text()) if "EXPECTED_SHA" in step]
    assert len(steps) == 2, "both independent jobs must guard the dispatched source"
    return steps


def test_manual_dispatch_is_test_only_and_preserves_automatic_checks():
    text = WORKFLOW.read_text()
    assert "  workflow_dispatch:\n    inputs:\n      expected_sha:" in text
    assert "required: true\n        type: string" in text
    assert "  push:\n    branches: [ main ]" in text
    assert "  pull_request:\n    branches: [ main ]" in text
    assert "permissions:\n  contents: read" in text
    assert "${{ secrets." not in text
    assert "continue-on-error:" not in text
    assert not re.search(r"\bwrangler\s+(deploy|publish|secret)\b|\bsupabase\s+(db push|migration up)\b", text)
    assert text.count("EXPECTED_SHA: ${{ inputs.expected_sha }}") == 2
    assert text.count("ACTUAL_SHA: ${{ github.sha }}") == 2
    assert text.count("- name: Verify manually selected source\n      id: source_guard\n      working-directory: ${{ github.workspace }}") == 2
    assert "if: ${{ !cancelled() && steps.source_guard.outcome == 'success' }}\n      run: npm run typecheck" in text


@pytest.mark.parametrize("event,expected,actual,code", [
    ("workflow_dispatch", SHA, SHA, 0),
    ("workflow_dispatch", "b" * 40, SHA, 1),
    ("workflow_dispatch", "", SHA, 1),
    ("workflow_dispatch", "a" * 39, SHA, 1),
    ("workflow_dispatch", "A" * 40, SHA, 1),
    ("workflow_dispatch", "$(touch forbidden)", SHA, 1),
    ("pull_request", "", SHA, 0),
    ("push", "", SHA, 0),
])
def test_manual_guard_executes_literal_workflow_shell(tmp_path, event, expected, actual, code):
    for script in guard_steps():
        result = subprocess.run(
            ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script],
            cwd=tmp_path, env={"PATH": "/usr/bin:/bin", "CI_EVENT": event,
                               "EXPECTED_SHA": expected, "ACTUAL_SHA": actual},
            capture_output=True, text=True, timeout=5,
        )
        assert result.returncode == code, result.stderr
        assert not (tmp_path / "forbidden").exists()
        if code:
            assert expected not in result.stdout + result.stderr or not expected
