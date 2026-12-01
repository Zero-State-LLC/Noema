"""ADR-014 anti-mock CI guard across Python offline tooling and Worker TypeScript engine."""

from __future__ import annotations

import json
import re
import shutil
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


# ---------------------------------------------------------------------------
# Worker TypeScript anti-mock scanner (ADR-014): whole-tree, spelling-insensitive.
# ---------------------------------------------------------------------------

# Synthetic role-proxy / static-subset oracle markers, in any spelling
# (snake_case, camelCase, PascalCase, SCREAMING_CASE, kebab-case).
MOCK_MARKER_RES = {
    "role_proxy": re.compile(r"role[\W_]*proxy", re.IGNORECASE),
    "proxy_millipoints": re.compile(r"proxy[\W_]*millipoints", re.IGNORECASE),
    "static_subset_oracle": re.compile(r"static[\W_]*subset|issubset", re.IGNORECASE),
}

# A flag is "constant-true" when its right-hand side cannot depend on real validation.
_CONST_TRUE = (
    r"(?:true"
    r"|1"
    r"|!\s*(?:false|0|null|undefined|\"\"|'')"
    r"|!!\s*(?:true|1|\"[^\"]+\"|'[^']+'|\[\s*\]|\{\s*\})"
    r"|Boolean\(\s*(?:true|1|!\s*0|!\s*false|\"[^\"]+\"|'[^']+'|\[\s*\]|\{\s*\})\s*\)"
    r"|\"[^\"]+\"|'[^']+'"
    r"|\[\s*\]|\{\s*\})"
)
GATE_FLAG_NAMES = r"(?:export_?ready|redaction_?verified)"
CONSTANT_TRUE_GATE_RE = re.compile(
    r"\b" + GATE_FLAG_NAMES + r"\b\s*(?::|=(?!=))\s*" + _CONST_TRUE + r"\s*(?=[,;})\n]|$)",
    re.IGNORECASE | re.MULTILINE,
)
# Ternaries / logical shortcuts that pin the flag true: `flag: x ? true : true`, `flag: x || true`.
PINNED_TRUE_GATE_RE = re.compile(
    r"\b" + GATE_FLAG_NAMES + r"\b\s*(?::|=(?!=))\s*[^,;}\n]*(?:\|\|\s*true\b|\?\s*true\s*:\s*true\b)",
    re.IGNORECASE,
)


def _code_lines(text: str):
    """Yield (line_number, line) for lines that are not pure comment lines."""
    for number, line in enumerate(text.splitlines(), start=1):
        stripped = line.strip()
        if stripped.startswith(("//", "/*", "*", "*/")):
            continue
        yield number, line


def find_mock_markers(text: str) -> list[tuple[str, int]]:
    hits: list[tuple[str, int]] = []
    for number, line in _code_lines(text):
        for name, pattern in MOCK_MARKER_RES.items():
            if pattern.search(line):
                hits.append((name, number))
    return hits


def find_constant_true_gate_flags(text: str) -> list[int]:
    code = "\n".join(line if not line.strip().startswith(("//", "/*", "*", "*/")) else "" for line in text.splitlines())
    lines: set[int] = set()
    for pattern in (CONSTANT_TRUE_GATE_RE, PINNED_TRUE_GATE_RE):
        for match in pattern.finditer(code):
            lines.add(code.count("\n", 0, match.start()) + 1)
    return sorted(lines)


def worker_source_files(root: Path) -> list[Path]:
    return sorted(
        p
        for p in root.rglob("*.ts")
        if not p.name.endswith((".test.ts", ".spec.ts", ".d.ts")) and "node_modules" not in p.parts
    )


def scan_worker_tree(root: Path) -> list[str]:
    """Return human-readable findings for every non-test Worker source file."""
    findings: list[str] = []
    for path in worker_source_files(root):
        text = path.read_text(encoding="utf-8")
        rel = path.relative_to(root).as_posix()
        for name, line in find_mock_markers(text):
            findings.append(f"{rel}:{line}: mock marker {name}")
        for line in find_constant_true_gate_flags(text):
            findings.append(f"{rel}:{line}: constant-true export gate flag")
    return findings


def test_worker_ts_research_lab_exists_and_has_replay_engine_markers():
    lab_ts = WORKER_SRC / "research-lab.ts"
    assert lab_ts.is_file(), "workers/noema/src/research-lab.ts must exist per ADR-014"
    src = lab_ts.read_text(encoding="utf-8")

    assert re.search(r"export\s+async\s+function\s+runCounterfactualTrial\b", src)
    assert re.search(r"export\s+async\s+function\s+minimizeBehavioralWitness\b", src)
    assert "createCheckpoint" in src
    assert "resumeFromCheckpoint" in src
    assert "applyWorldCommand" in src
    assert "CANONICAL_TS_REPLAY" in src


def test_worker_ts_tree_has_no_role_proxy_oracle_shortcut_or_constant_true_export_gate():
    assert len(worker_source_files(WORKER_SRC)) > 50, "scanner must see the whole Worker source tree"
    assert scan_worker_tree(WORKER_SRC) == []


def test_study_admin_http_derives_export_ready_from_real_redaction_validation():
    study_http = WORKER_SRC / "study-admin-http.ts"
    assert study_http.is_file()
    src = study_http.read_text(encoding="utf-8")

    assert "buildRedactedStudyBundle" in src
    assert "validateStudyRedaction" in src
    assert "/export$/" in src
    assert "const exportReady = redaction.ok;" in src


# --- self-tests: the scanner must catch the known bypass spellings and not flag legit code ---

MARKER_MUTANTS = [
    "const _role_proxy = () => 1;",
    "const roleProxyMillipoints = 3;",
    "function RoleProxy() {}",
    "const ROLE_PROXY_TABLE = {};",
    "const x = { 'role-proxy': 1 };",
    "export const proxy_millipoints = 1;",
    "const proxyMillipoints = lookup[role];",
    "const ok = retained.issubset(required);",
    "const STATIC_SUBSET_ORACLE = true;",
    "const staticSubsetOracle = () => true;",
    "const y = 1; // trailing comment does not hide code with _role_proxy",
]

MARKER_CLEAN = [
    " * Zero synthetic role-proxy lookup tables and zero static `issubset` shortcuts:",
    "// _role_proxy is forbidden here",
    "/* roleProxyMillipoints must not exist */",
    "const role = player.role; const proxyUrl = config.proxy;",
    "const subset = items.filter((i) => allowed.has(i));",
    "export const CANONICAL_TS_REPLAY = 'CANONICAL_TS_REPLAY';",
]

GATE_MUTANTS = [
    "export_ready: true,",
    "export_ready: !false,",
    "export_ready: !0,",
    "export_ready: !!1,",
    "export_ready: !!'yes',",
    "export_ready: Boolean(1),",
    "export_ready: Boolean(true),",
    "export_ready: 1,",
    "export_ready: 'ready',",
    "export_ready: [],",
    "export_ready: ok || true,",
    "export_ready: ok ? true : true,",
    "const exportReady = true;",
    "let exportReady = !false;",
    "result.export_ready = true;",
    "redaction_verified: true,",
    "bundle.redaction_verified = Boolean('x');",
    "return { redactionVerified: true };",
]

GATE_CLEAN = [
    "export_ready: false,",
    "export_ready: boolean;",
    "export_ready: exportReady,",
    "export_ready: evaluation.export_ready,",
    "const exportReady = redaction.ok;",
    "bundle.redaction_verified = exportReady;",
    "redaction_verified: false,",
    "if (exportReady === true) { return 1; }",
    "if (!evaluation.export_ready || !evaluation.bundle) {",
    "// export_ready: true is forbidden",
    " * export_ready: true",
]


def test_scanner_catches_every_known_marker_mutant_and_ignores_legit_code():
    for snippet in MARKER_MUTANTS:
        assert find_mock_markers(snippet), f"marker mutant not caught: {snippet}"
    for snippet in MARKER_CLEAN:
        assert find_mock_markers(snippet) == [], f"false positive: {snippet}"


def test_scanner_catches_every_constant_true_gate_mutant_and_ignores_legit_code():
    for snippet in GATE_MUTANTS:
        assert find_constant_true_gate_flags(snippet), f"gate mutant not caught: {snippet}"
    for snippet in GATE_CLEAN:
        assert find_constant_true_gate_flags(snippet) == [], f"false positive: {snippet}"


def test_scan_worker_tree_detects_mutants_injected_into_other_source_files(tmp_path: Path):
    copy = tmp_path / "src"
    shutil.copytree(WORKER_SRC, copy, ignore=shutil.ignore_patterns("node_modules", "*.test.ts"))
    assert scan_worker_tree(copy) == []

    injections = {
        "research-lab.ts": "\nconst roleProxyMillipoints = 1;\n",
        "study-export.ts": "\nconst _role_proxy = () => 0;\n",
        "index.ts": "\nconst leaked = { export_ready: !false };\n",
        "study-admin-http.ts": "\nconst bundleFlag = { export_ready: Boolean(1) };\n",
        "world-do.ts": "\nexport const redactionVerified = true;\n",
    }
    for name, snippet in injections.items():
        target = copy / name
        original = target.read_text(encoding="utf-8")
        target.write_text(original + snippet, encoding="utf-8")
        findings = scan_worker_tree(copy)
        assert any(f.startswith(f"{name}:") for f in findings), f"{name}: injected mutant not detected: {findings}"
        target.write_text(original, encoding="utf-8")
    assert scan_worker_tree(copy) == []
