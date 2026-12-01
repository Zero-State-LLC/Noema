"""Bounded scheduling contract through the actual qualification runner main."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import pytest


RUNNER = Path(__file__).resolve().parents[1] / "scripts/qualify-civilization.py"
CONTROLS = {
    "test/agent-http-do-materials.test.ts",
    "test/agent-http-do-org-identity.test.ts",
    "test/agent-http-do-mounted-social.test.ts",
    "test/agent-http-do-repair-trace.test.ts",
}


@pytest.fixture
def runner(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("civilization_worker_limit_runner", RUNNER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    root = tmp_path / "runtime"
    worker = root / "workers/noema"
    sdk = tmp_path / "sdk"
    for relative, content in {
        "scripts/qualify-civilization.py": RUNNER.read_text(),
        "workers/noema/node_modules/vitest/vitest.mjs": "// existing dependency\n",
        "workers/noema/src/world.ts": "// stable source\n",
        "workers/noema/test/civilization-zeta.test.ts": "// campaign z\n",
        "workers/noema/test/civilization-alpha.test.ts": "// campaign a\n",
        "workers/noema/test/civilization-new-frontier.test.ts": "// future campaign\n",
        "workers/noema/test/unrelated.test.ts": "// not selected\n",
    }.items():
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    client = sdk / "src/noema_client/client.py"
    client.parent.mkdir(parents=True)
    client.write_text("# actual checkout marker\n")
    monkeypatch.setattr(module, "__file__", str(root / "scripts/qualify-civilization.py"))
    monkeypatch.setattr(module, "revision", lambda path: "fixture-revision")
    calls = []
    state = SimpleNamespace(returncode=0, mutate=False)

    def captured_run(command, **kwargs):
        calls.append((command, kwargs))
        if state.mutate:
            (worker / "src/world.ts").write_text("// changed during execution\n")
        return SimpleNamespace(returncode=state.returncode)

    monkeypatch.setattr(module.subprocess, "run", captured_run)

    def invoke(*arguments):
        monkeypatch.setattr(module.sys, "argv", [str(RUNNER), "--client-path", str(sdk), *arguments])
        return module.main()

    return SimpleNamespace(invoke=invoke, calls=calls, state=state, worker=worker)


def evidence(capsys):
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


def test_default_command_caps_workers_at_two(runner, capsys):
    assert runner.invoke() == 0
    assert len(runner.calls) == 1
    command, kwargs = runner.calls[0]
    assert "--maxWorkers=2" in command
    assert command[:3] == ["node", str(runner.worker / "node_modules/vitest/vitest.mjs"), "run"]
    assert kwargs.keys() == {"cwd", "env", "check"}
    assert kwargs["cwd"] == runner.worker
    assert kwargs["check"] is False
    metadata, final = evidence(capsys)
    assert metadata["max_workers"] == 2
    assert type(metadata["max_workers"]) is int
    assert metadata["command"] == command
    assert final["source_stability"] == "PASS"


@pytest.mark.parametrize("limit", [1, 3, 12])
def test_positive_override_is_used_and_recorded(runner, capsys, limit):
    assert runner.invoke("--max-workers", str(limit)) == 0
    command = runner.calls[0][0]
    assert [arg for arg in command if arg.startswith("--maxWorkers")] == [f"--maxWorkers={limit}"]
    metadata, _ = evidence(capsys)
    assert metadata["max_workers"] == limit
    assert type(metadata["max_workers"]) is int


@pytest.mark.parametrize("value", ["0", "-1", "two", "1.5"])
def test_invalid_limits_fail_before_any_subprocess(runner, value):
    with pytest.raises(SystemExit) as error:
        runner.invoke("--max-workers", value)
    assert error.value.code == 2
    assert runner.calls == []


def test_limit_retains_exhaustive_sorted_campaigns_and_mounted_controls(runner, capsys):
    assert runner.invoke() == 0
    command = runner.calls[0][0]
    selected = [arg for arg in command[3:] if not arg.startswith("--")]
    expected = sorted(CONTROLS | {
        str(path.relative_to(runner.worker))
        for path in (runner.worker / "test").glob("civilization-*.test.ts")
    })
    assert selected == expected
    assert len(selected) == len(set(selected))
    assert not any("timeout" in arg.lower() or "retry" in arg.lower() for arg in command)
    assert len(runner.calls) == 1
    evidence(capsys)


@pytest.mark.parametrize("returncode", [1, 7])
def test_worker_failure_exit_is_preserved_without_retry(runner, capsys, returncode):
    runner.state.returncode = returncode
    assert runner.invoke() == returncode
    assert len(runner.calls) == 1
    _, final = evidence(capsys)
    assert final["source_stability"] == "PASS"


@pytest.mark.parametrize("returncode,expected", [(0, 2), (7, 7)])
def test_source_drift_still_fails_and_preserves_worker_failure(runner, capsys, returncode, expected):
    runner.state.returncode = returncode
    runner.state.mutate = True
    assert runner.invoke() == expected
    assert len(runner.calls) == 1
    _, final = evidence(capsys)
    assert final["source_stability"] == "FAILED"
    assert final["changed_sources"] == ["runtime_source_sha256"]
