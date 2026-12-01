"""ADR-014 anti-mock CI guard across Python offline tooling and Worker TypeScript engine."""

from __future__ import annotations

import json
import re
from pathlib import Path

from noema.research.compiler.compiler import Compiler
from noema.research.compiler.oracle import (
    BehavioralOracle,
    REPLAY_EVALUATOR_ORACLE_MODE,
    STATIC_SUBSET_ORACLE_MODE,
)
from noema.research.lab.lab import Lab
from noema.research.lab.runs import execute_run
from noema.world.state import load_seed

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "fixtures" / "v01-seed"
V04 = ROOT / "fixtures" / "v04-lab"
V05 = ROOT / "fixtures" / "v05-compiler"
WORKER_SRC = ROOT / "workers" / "noema" / "src"


def _j(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def test_python_lab_proxy_fallback_labeled_synthetic_never_empirical_reproduced():
    state = load_seed(FIXTURES / "world-seed.json")
    ablation = _j(V04 / "intervention-ablation.json")

    run = execute_run(
        run_spec={
            "schema_version": "experiment-run/0.4",
            "run_id": "run.guard",
            "experiment_id": "exp.guard",
            "run_role": "INTERVENTION",
        },
        source_state=state,
        interventions=[ablation],
        agent_id="agent.nacre",
    )
    assert run["measure_method"] == "role_proxy_millipoints"
    assert run["evidence_status"] == "SYNTHETIC_PROXY_NOT_EMPIRICAL"
    assert run["evidence_status"] != "EMPIRICAL_REPRODUCED"
    assert run["claim_label"] == "NOT_COMPUTABLE"

    session = Lab().run_from_intent(
        intent=_j(V04 / "experiment-intent.json"),
        source_state=state,
        interventions=[ablation],
        agent_id="agent.nacre",
    )
    assert session.runs
    for r in session.runs:
        assert r["evidence_status"] == "SYNTHETIC_PROXY_NOT_EMPIRICAL"
        assert r["evidence_status"] != "EMPIRICAL_REPRODUCED"
    assert session.result is not None
    assert session.result["evidence_status"] == "SYNTHETIC_PROXY_NOT_EMPIRICAL"
    assert session.result["evidence_status"] != "EMPIRICAL_REPRODUCED"
    assert session.result["compiler_readiness"] == "NOT_READY"
    assert session.result["replication_outcomes"]["EXACT_REPLAY"] != "REPRODUCED"
    assert session.result["claim_label"] == "NOT_COMPUTABLE"


def test_behavioral_oracle_tags_static_fixture_mode_and_supports_real_replay_evaluator():
    static_oracle = BehavioralOracle(protected_ids={"unit.core"}, required_ids={"unit.core"})
    assert static_oracle.oracle_mode == STATIC_SUBSET_ORACLE_MODE
    static_res = static_oracle.evaluate({"unit.core", "unit.extra"})
    assert static_res["result"] == "PRESERVED"
    assert static_res["oracle_mode"] == "STATIC_SUBSET_FIXTURE_ONLY"
    assert static_res["empirical_replay"] is False

    observed_subsets: list[set[str]] = []

    def real_replay_evaluator(retained: set[str]) -> str:
        observed_subsets.append(set(retained))
        # Require unit.hidden_causal even though protected_ids only lists unit.core
        return "PRESERVED" if {"unit.core", "unit.hidden_causal"}.issubset(retained) else "NOT_PRESERVED"

    replay_oracle = BehavioralOracle(
        protected_ids={"unit.core"},
        required_ids={"unit.core"},
        replay_evaluator=real_replay_evaluator,
    )
    assert replay_oracle.oracle_mode == REPLAY_EVALUATOR_ORACLE_MODE
    fail_res = replay_oracle.evaluate({"unit.core"})
    assert fail_res["result"] == "NOT_PRESERVED"
    assert fail_res["oracle_mode"] == "REPLAY_EVALUATOR"
    assert fail_res["empirical_replay"] is True
    assert observed_subsets == [{"unit.core"}]

    pass_res = replay_oracle.evaluate({"unit.core", "unit.hidden_causal"})
    assert pass_res["result"] == "PRESERVED"
    assert pass_res["oracle_mode"] == "REPLAY_EVALUATOR"

    # Compiler exposes oracle_mode explicitly
    session = Compiler().capture_as_test(
        intent=_j(V05 / "capture-intent.json"),
        lab_result=_j(V05 / "source-lab-result-ready.json"),
        unit_manifest=_j(V05 / "unit-manifest.json"),
    )
    assert session.compiler_result is not None
    assert session.compiler_result["oracle_mode"] == "STATIC_SUBSET_FIXTURE_ONLY"


def test_worker_ts_research_lab_exists_and_contains_zero_role_proxy_tables():
    lab_ts = WORKER_SRC / "research-lab.ts"
    assert lab_ts.is_file(), "workers/noema/src/research-lab.ts must exist per ADR-014"
    src = lab_ts.read_text(encoding="utf-8")

    assert re.search(r"export\s+async\s+function\s+runCounterfactualTrial\b", src)
    assert re.search(r"export\s+async\s+function\s+minimizeBehavioralWitness\b", src)
    assert "createCheckpoint" in src
    assert "resumeFromCheckpoint" in src
    assert "applyWorldCommand" in src
    assert "CANONICAL_TS_REPLAY" in src

    assert "_role_proxy" not in src
    assert "role_proxy_millipoints" not in src


def test_study_admin_http_does_not_hardcode_static_export_ready_true():
    study_http = WORKER_SRC / "study-admin-http.ts"
    assert study_http.is_file()
    src = study_http.read_text(encoding="utf-8")

    # Must not contain static literal `export_ready: true` anywhere in study-admin-http.ts
    assert not re.search(r"export_ready\s*:\s*true\b", src), (
        "study-admin-http.ts must not hardcode `export_ready: true`; it must derive from real redaction validation"
    )
    assert "buildRedactedStudyBundle" in src
    assert "validateStudyRedaction" in src
    assert "/export$/" in src
