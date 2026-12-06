"""The Lighthouse workflow records medians and never gates (owner decision 22, 2026-12-05).

Static checks on .github/workflows/lighthouse.yml, plus the medians script run on
fixture reports. No network and no browser: the script's `summarize` step is pure.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = (ROOT / ".github/workflows/lighthouse.yml").read_text(encoding="utf-8")
DEPLOY = (ROOT / ".github/workflows/deploy-worker-pin-pr.yml").read_text(encoding="utf-8")
SCRIPT = ROOT / "scripts/lighthouse_medians.mjs"
NODE = shutil.which("node")


def test_workflow_never_gates_a_build() -> None:
    assert re.search(r"^\s+continue-on-error: true$", WORKFLOW, re.M)
    triggers = WORKFLOW.split("\non:\n", 1)[1].split("\npermissions:", 1)[0]
    assert "workflow_dispatch:" in triggers
    assert "workflow_run:" in triggers
    assert "pull_request" not in triggers
    assert "push:" not in triggers


def test_workflow_runs_after_the_deploy_workflow() -> None:
    deploy_name = re.search(r"^name: (.+)$", DEPLOY, re.M).group(1).strip()
    assert f'workflows: ["{deploy_name}"]' in WORKFLOW
    assert "github.event.workflow_run.conclusion == 'success'" in WORKFLOW


def test_workflow_is_read_only_and_keeps_inputs_out_of_shell() -> None:
    permissions = WORKFLOW.split("\npermissions:\n", 1)[1].split("\n\n", 1)[0]
    assert permissions.strip() == "contents: read"
    assert "persist-credentials: false" in WORKFLOW
    for line in WORKFLOW.splitlines():
        if line.strip().startswith("run:"):
            assert "${{" not in line, line


def _report(perf: float, lcp: float) -> dict:
    return {
        "lighthouseVersion": "12.8.2",
        "environment": {"benchmarkIndex": 1500},
        "categories": {
            "performance": {"score": perf},
            "accessibility": {"score": 1},
            "best-practices": {"score": 1},
            "seo": {"score": 1},
        },
        "audits": {
            "first-contentful-paint": {"numericValue": 900},
            "largest-contentful-paint": {"numericValue": lcp},
            "total-blocking-time": {"numericValue": 100},
            "cumulative-layout-shift": {"numericValue": 0.01},
            "speed-index": {"numericValue": 1200},
            "total-byte-weight": {"numericValue": 200 * 1024},
        },
    }


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_summarize_takes_per_metric_medians_and_lists_failures(tmp_path: Path) -> None:
    for run, (perf, lcp) in enumerate([(0.7, 3000), (0.9, 2000), (0.8, 2500)], start=1):
        (tmp_path / f"home-{run}.json").write_text(json.dumps(_report(perf, lcp)))
    (tmp_path / "study-1.json").write_text("not json")
    (tmp_path / "failures.json").write_text(json.dumps([{"page": "study", "run": 2, "reason": "timeout"}]))

    result = subprocess.run([NODE, str(SCRIPT), "summarize", str(tmp_path)], capture_output=True, text=True, check=False)
    assert result.returncode == 0, result.stderr

    medians = json.loads((tmp_path / "medians.json").read_text())
    pages = {p["name"]: p for p in medians["pages"]}
    assert [p["path"] for p in medians["pages"]] == [
        "/",
        "/manifesto",
        "/connect",
        "/study",
        "/privacy",
        "/whitepaper",
        "/whitepaper/economy",
    ]
    assert pages["home"]["runs"] == 3
    assert pages["home"]["medians"]["performance"] == 80
    assert pages["home"]["medians"]["largest-contentful-paint"] == 2500
    assert pages["study"]["runs"] == 0
    assert pages["study"]["failed"] == 1
    assert pages["study"]["medians"]["performance"] is None
    table = (tmp_path / "medians.md").read_text()
    assert "| / | 3 | 80 | 100 | 100 | 100 | 900 ms | 2500 ms | 100 ms | 0.010 | 1200 ms | 200 KiB | 1500 |" in table
    assert "- study run 2: timeout" in table


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_summarize_keeps_hyphenated_pages_apart(tmp_path: Path) -> None:
    # Codex review on #1134: `whitepaper-economy-<run>.json` was ignored, and a prefix match
    # would also have counted it as a `whitepaper` run.
    (tmp_path / "whitepaper-1.json").write_text(json.dumps(_report(0.6, 4000)))
    for run, (perf, lcp) in enumerate([(0.9, 2000), (0.7, 3000)], start=1):
        (tmp_path / f"whitepaper-economy-{run}.json").write_text(json.dumps(_report(perf, lcp)))

    result = subprocess.run([NODE, str(SCRIPT), "summarize", str(tmp_path)], capture_output=True, text=True, check=False)
    assert result.returncode == 0, result.stderr

    pages = {p["name"]: p for p in json.loads((tmp_path / "medians.json").read_text())["pages"]}
    assert pages["whitepaper"]["runs"] == 1
    assert pages["whitepaper"]["medians"]["performance"] == 60
    assert pages["whitepaper-economy"]["runs"] == 2
    assert pages["whitepaper-economy"]["medians"]["largest-contentful-paint"] == 2500


@pytest.mark.skipif(NODE is None, reason="node is not installed")
@pytest.mark.parametrize("base", ["http://noema.guru", "https://noema.guru/watch", "file:///etc/passwd"])
def test_run_refuses_a_non_https_origin_without_failing(tmp_path: Path, base: str) -> None:
    out = tmp_path / "out"
    result = subprocess.run(
        [NODE, str(SCRIPT), "run", "--base", base, "--runs", "1", "--out", str(out)],
        capture_output=True,
        text=True,
        check=False,
        env={"PATH": "", "LIGHTHOUSE_BIN": "/nonexistent"},
    )
    assert result.returncode == 0
    assert "--base must be an https origin" in result.stderr
    assert not out.exists()


FAKE_LIGHTHOUSE = """#!/usr/bin/env node
// Stands in for Lighthouse: writes one report with performance 0.9 to --output-path.
const out = process.argv.find((a) => a.startsWith("--output-path=")).slice("--output-path=".length);
require("fs").writeFileSync(out, JSON.stringify({ lighthouseVersion: "12.8.2", categories: { performance: { score: 0.9 } }, audits: {} }));
"""


@pytest.mark.skipif(NODE is None, reason="node is not installed")
def test_run_starts_clean_in_a_reused_folder(tmp_path: Path) -> None:
    # Codex review on #1113: a reused folder mixed earlier reports into new medians.
    out = tmp_path / "out"
    out.mkdir()
    for run in (1, 2, 3):
        (out / f"home-{run}.json").write_text(json.dumps(_report(0.1, 9000)))
    (out / "failures.json").write_text(json.dumps([{"page": "home", "run": 9, "reason": "old"}]))
    (out / "whitepaper-economy-2.json").write_text(json.dumps(_report(0.1, 9000)))
    (out / "keep-me.txt").write_text("not the script's file")
    fake = tmp_path / "fake-lighthouse.cjs"
    fake.write_text(FAKE_LIGHTHOUSE)
    fake.chmod(0o755)

    result = subprocess.run(
        [NODE, str(SCRIPT), "run", "--base", "https://example.test", "--runs", "1", "--out", str(out)],
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "LIGHTHOUSE_BIN": str(fake)},
    )
    assert result.returncode == 0, result.stderr
    medians = json.loads((out / "medians.json").read_text())
    home = next(p for p in medians["pages"] if p["name"] == "home")
    assert home["runs"] == 1
    assert home["medians"]["performance"] == 90
    assert medians["failures"] == []
    assert not (out / "home-2.json").exists()
    assert not (out / "whitepaper-economy-2.json").exists()
    assert (out / "keep-me.txt").exists()
