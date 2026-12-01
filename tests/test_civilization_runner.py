"""The isolated acceptance entry point must not silently omit later campaign slices."""
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
from types import SimpleNamespace

import pytest


ROOT = Path(__file__).resolve().parents[1]
SPEC = spec_from_file_location("qualify_civilization", ROOT / "scripts/qualify-civilization.py")
assert SPEC and SPEC.loader
RUNNER = module_from_spec(SPEC)
SPEC.loader.exec_module(RUNNER)


def run_selection(monkeypatch, capsys, returncode=0):
    commands = []
    original_is_file = Path.is_file
    monkeypatch.setattr(Path, "is_file", lambda path: True if str(path).endswith(
        ("src/noema_client/client.py", "node_modules/vitest/vitest.mjs")) else original_is_file(path))
    monkeypatch.setattr(RUNNER.sys, "argv", [str(ROOT / "scripts/qualify-civilization.py")])
    monkeypatch.setattr(RUNNER, "revision", lambda path: "isolated-selection-test")
    monkeypatch.setattr(RUNNER, "source_digest", lambda path, pattern: f"digest:{path.name}:{pattern}")
    monkeypatch.setattr(RUNNER.subprocess, "run", lambda command, **kwargs:
                        (commands.append(command), SimpleNamespace(returncode=returncode))[1])
    assert RUNNER.main() == returncode
    lines = capsys.readouterr().out.splitlines()
    final = json.loads(lines[-1])
    assert final["source_stability"] == "PASS"
    assert final["changed_sources"] == []
    assert final["schema_validation"] == "NOT_RUN"
    return commands[0], json.loads(lines[0])


def test_actual_runner_selects_both_new_runtime_campaigns(monkeypatch, capsys):
    command, _ = run_selection(monkeypatch, capsys)
    assert "test/civilization-supply-lifecycle.test.ts" in command
    assert "test/civilization-institutional-continuity.test.ts" in command
    assert command[-1] == "--maxWorkers=2"
    selected = command[3:-1]
    assert selected == sorted(set(selected))
    assert "test/agent-http-do-materials.test.ts" in selected
    assert all((ROOT / "workers/noema" / name).is_file() for name in selected)


def test_runner_binds_test_source_fingerprint_without_claiming_hosted_acceptance(monkeypatch, capsys):
    _, evidence = run_selection(monkeypatch, capsys)
    assert evidence.get("runtime_test_sha256") == "digest:test:*.ts"
    assert evidence["local_only"] is True
    assert evidence["compatibility_evidence_only"] is True
    assert evidence["schema_validation"] == "NOT_RUN"


@pytest.mark.parametrize("changed_key", [
    "runtime_source_sha256", "runtime_test_sha256", "client_source_sha256",
    "orin_source_sha256", "specs_source_sha256", "runner_source_sha256",
])
@pytest.mark.parametrize("failure_mode", ["changed", "unreadable"])
def test_source_drift_cannot_produce_a_successful_qualification(monkeypatch, capsys, tmp_path, changed_key, failure_mode):
    sdk, orin, specs = (tmp_path / name for name in ("sdk", "orin", "specs"))
    for path in (sdk / "src/noema_client/client.py", orin / "src/noema_orin/official_client.py",
                 specs / "specs/hosted-observation.v1.schema.json"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("{}")
    monkeypatch.setattr(RUNNER.sys, "argv", [str(ROOT / "scripts/qualify-civilization.py"),
                        "--client-path", str(sdk), "--orin-path", str(orin), "--specs-path", str(specs)])
    monkeypatch.setattr(RUNNER, "revision", lambda path: "source-stability-test")
    original_is_file = Path.is_file
    monkeypatch.setattr(Path, "is_file", lambda path: True if str(path).endswith(
        "node_modules/vitest/vitest.mjs") else original_is_file(path))
    source_keys = {
        (ROOT / "workers/noema/src", "*.ts"): "runtime_source_sha256",
        (ROOT / "workers/noema/test", "*.ts"): "runtime_test_sha256",
        (sdk / "src", "*.py"): "client_source_sha256",
        (orin / "src", "*.py"): "orin_source_sha256",
        (specs / "specs", "*.json"): "specs_source_sha256",
        (ROOT / "scripts", "qualify-civilization.py"): "runner_source_sha256",
    }
    ran = False

    def digest(path, pattern):
        key = source_keys[(path, pattern)]
        if ran and key == changed_key:
            if failure_mode == "unreadable":
                raise PermissionError("source became unreadable")
            return f"{key}:changed"
        return f"{key}:original"

    def execute(command, **kwargs):
        nonlocal ran
        if command[0] == "node":
            ran = True
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(RUNNER, "source_digest", digest)
    monkeypatch.setattr(RUNNER.subprocess, "run", execute)
    assert RUNNER.main() != 0
    final = json.loads(capsys.readouterr().out.splitlines()[-1])
    assert final["source_stability"] == "FAILED"
    assert final["changed_sources"] == [changed_key]
    assert final["schema_validation"] != "PASS"
    assert final["unreadable_sources"] == ([changed_key] if failure_mode == "unreadable" else [])


def test_unchanged_sources_do_not_mask_a_failing_test_process(monkeypatch, capsys):
    run_selection(monkeypatch, capsys, returncode=17)


def test_source_digest_detects_additions_edits_and_deletions(tmp_path):
    first = tmp_path / "first.py"
    first.write_text("original")
    original = RUNNER.source_digest(tmp_path, "*.py")
    first.write_text("edited")
    assert RUNNER.source_digest(tmp_path, "*.py") != original
    first.write_text("original")
    second = tmp_path / "second.py"
    second.write_text("added")
    assert RUNNER.source_digest(tmp_path, "*.py") != original
    second.unlink()
    assert RUNNER.source_digest(tmp_path, "*.py") == original
    first.unlink()
    assert RUNNER.source_digest(tmp_path, "*.py") != original
