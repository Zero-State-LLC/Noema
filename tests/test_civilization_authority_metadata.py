"""A selected schema is not evidence that its contract is accepted or deployed."""
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]
SPEC = spec_from_file_location("civilization_authority_runner", ROOT / "scripts/qualify-civilization.py")
assert SPEC and SPEC.loader
RUNNER = module_from_spec(SPEC)
SPEC.loader.exec_module(RUNNER)


def test_schema_metadata_does_not_invent_selected_contract_status(monkeypatch, capsys, tmp_path):
    sdk = tmp_path / "sdk"
    specs = tmp_path / "specs"
    for path in (sdk / "src/noema_client/client.py", specs / "specs/hosted-observation.v1.schema.json",
                 specs / "specs/observation-identity.v1.schema.json"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"$id": path.name}), encoding="utf-8")
    original_is_file = Path.is_file
    monkeypatch.setattr(Path, "is_file", lambda path: True if str(path).endswith(
        "node_modules/vitest/vitest.mjs") else original_is_file(path))
    monkeypatch.setattr(RUNNER.sys, "argv", [str(ROOT / "scripts/qualify-civilization.py"),
                        "--client-path", str(sdk), "--specs-path", str(specs)])
    monkeypatch.setattr(RUNNER, "revision", lambda path: "source-only-fixture")
    monkeypatch.setattr(RUNNER, "source_digest", lambda path, pattern: "unchanged-source")
    monkeypatch.setattr(RUNNER.subprocess, "run", lambda command, **kwargs: SimpleNamespace(returncode=0))
    assert RUNNER.main() == 0
    evidence = json.loads(capsys.readouterr().out.splitlines()[0])
    rows = evidence["schema_ids"]
    assert len(rows) == 2
    assert all(row["authority"] == "selected Specs contract; acceptance and deployment not inferred from schema" for row in rows)
    assert evidence["specs_revision"] == "source-only-fixture"
    assert evidence["local_only"] is True
    assert evidence["compatibility_evidence_only"] is True
