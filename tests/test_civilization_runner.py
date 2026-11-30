"""The isolated acceptance entry point must not silently omit later campaign slices."""
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]
SPEC = spec_from_file_location("qualify_civilization", ROOT / "scripts/qualify-civilization.py")
assert SPEC and SPEC.loader
RUNNER = module_from_spec(SPEC)
SPEC.loader.exec_module(RUNNER)


def run_selection(monkeypatch, capsys):
    commands = []
    original_is_file = Path.is_file
    monkeypatch.setattr(Path, "is_file", lambda path: True if str(path).endswith(
        ("src/noema_client/client.py", "node_modules/vitest/vitest.mjs")) else original_is_file(path))
    monkeypatch.setattr(RUNNER.sys, "argv", [str(ROOT / "scripts/qualify-civilization.py")])
    monkeypatch.setattr(RUNNER, "revision", lambda path: "isolated-selection-test")
    monkeypatch.setattr(RUNNER, "source_digest", lambda path, pattern: f"digest:{path.name}:{pattern}")
    monkeypatch.setattr(RUNNER.subprocess, "run", lambda command, **kwargs:
                        (commands.append(command), SimpleNamespace(returncode=0))[1])
    assert RUNNER.main() == 0
    return commands[0], json.loads(capsys.readouterr().out.splitlines()[0])


def test_actual_runner_selects_both_new_runtime_campaigns(monkeypatch, capsys):
    command, _ = run_selection(monkeypatch, capsys)
    assert "test/civilization-supply-lifecycle.test.ts" in command
    assert "test/civilization-institutional-continuity.test.ts" in command
    selected = command[3:]
    assert selected == sorted(set(selected))
    assert "test/agent-http-do-materials.test.ts" in selected
    assert all((ROOT / "workers/noema" / name).is_file() for name in selected)


def test_runner_binds_test_source_fingerprint_without_claiming_hosted_acceptance(monkeypatch, capsys):
    _, evidence = run_selection(monkeypatch, capsys)
    assert evidence.get("runtime_test_sha256") == "digest:test:*.ts"
    assert evidence["local_only"] is True
    assert evidence["compatibility_evidence_only"] is True
    assert evidence["schema_validation"] == "NOT_RUN"
