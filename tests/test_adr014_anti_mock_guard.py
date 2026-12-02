"""ADR-014 anti-mock CI guard across Python offline tooling and Worker TypeScript engine."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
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
# Worker TypeScript anti-mock scanner (ADR-014): AST-based, whole-tree.
# Implemented in workers/noema/scripts/adr014-anti-mock-guard.mjs using the
# TypeScript compiler API already shipped with the Worker. This pytest module
# is the blocking CI entry point (ci.yml offline Python suite).
# ---------------------------------------------------------------------------

SCANNER = ROOT / "workers" / "noema" / "scripts" / "adr014-anti-mock-guard.mjs"
_TS_PKG = ROOT / "workers" / "noema" / "node_modules" / "typescript"


def _require_scanner() -> None:
    if not SCANNER.is_file():
        raise RuntimeError(f"missing AST scanner: {SCANNER}")
    if not _TS_PKG.is_dir():
        raise RuntimeError(
            "workers/noema/node_modules/typescript is required; run npm ci in workers/noema"
        )


def _run_scanner_raw(mode: str, args: list[str] | None = None, payload: dict | None = None) -> tuple[int, dict]:
    _require_scanner()
    cmd = ["node", str(SCANNER), mode, *(args or [])]
    result = subprocess.run(
        cmd,
        input=None if payload is None else json.dumps(payload),
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        check=False,
    )
    data = json.loads(result.stdout) if result.stdout.strip() else {}
    return result.returncode, data


def _run_scanner(mode: str, args: list[str] | None = None, payload: dict | None = None) -> dict:
    returncode, data = _run_scanner_raw(mode, args=args, payload=payload)
    if returncode != 0:
        raise RuntimeError(f"anti-mock scanner failed ({returncode}): {data}")
    return data


def find_mock_markers(text: str) -> list[tuple[str, int]]:
    hits = _run_scanner("batch", payload={"markers": [text]})["markers"][0]
    return [(h["kind"], int(h["line"])) for h in hits]


def find_constant_true_gate_flags(text: str) -> list[int]:
    hits = _run_scanner("batch", payload={"gates": [text]})["gates"][0]
    return [int(h["line"]) for h in hits]


def worker_source_files(root: Path) -> list[Path]:
    data = _run_scanner("tree", args=[str(root)])
    return [root / rel for rel in data["files"]]


def scan_worker_tree(root: Path) -> list[str]:
    return list(_run_scanner("tree", args=[str(root)])["findings"])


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
    files = worker_source_files(WORKER_SRC)
    assert len(files) > 50, "scanner must see the whole Worker source tree"
    # Colocated *.test.ts under src (outside a test/ directory) are included.
    assert any(p.name.endswith(".test.ts") and "test" not in p.parent.parts for p in files)
    assert scan_worker_tree(WORKER_SRC) == []


def test_study_admin_http_derives_export_ready_from_real_redaction_validation():
    study_http = WORKER_SRC / "study-admin-http.ts"
    assert study_http.is_file()
    src = study_http.read_text(encoding="utf-8")

    assert "buildRedactedStudyBundle" in src
    assert "validateStudyRedaction" in src
    assert "/export$/" in src
    assert "const exportReady = redaction.ok;" in src


# --- self-tests: known bypass spellings, ADVERSARY mutants, and legit code ---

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
    "const _role_proxy = 1; // trailing comment does not hide preceding code",
    # ADVERSARY G, I
    "/* n */ const roleProxy = 1;",
    "const k = 2\n* roleProxy;",
    # #1029 synonym mock identifiers
    "const mockRoleMetrics = () => ({ score: 1 });",
    "export const role_proxy_metrics = { a: 1 };",
    "const fake_lab_result = { ok: true };",
    "const fakeLabResult = compute();",
    "const mock_role_metrics = [];",
    # #1032 remaining mock/stub synonyms and folded/template string spellings
    "const stubOracle = () => true;",
    "const dummyOracle = { pass: true };",
    "const syntheticRoleMetrics = {};",
    "const placeholderRoleScore = 1;",
    "const proxyScore = compute();",
    "const mockExperiment = () => ({});",
    "const fakeTrial = run();",
    "const stubCounterfactual = null;",
    "const kind = 'role_' + 'proxy';",
    "const kind2 = `mock_${'oracle'}`;",
]

MARKER_CLEAN = [
    "/*\n * Zero synthetic role-proxy lookup tables and zero static `issubset` shortcuts:\n */",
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
    # The three #1024 regressions vs the old regex, plus cheap AST follow-ups
    "const z = { export_ready: true as boolean };",
    "const z = {\n  export_ready: true // note\n};",
    "/* n */ const z = { export_ready: true };",
    "const z = { export_ready: (true) };",
    "const z = { export_ready: ok ?? true };",
    "const z = { 'export_ready': true };",
    'const z = { "export_ready": true };',
    "z['export_ready'] = true;",
    'z["export_ready"] = true;',
    "z['export_' + 'ready'] = true;",
    "const ready = true; const z = { export_ready: ready };",
    "const z = { ...base, export_ready: true };",
    "const z = { export_ready:\n  true };",
    "const exportReady = redaction.ok || true;",
    "s.isSubsetOf(t); const z = { export_ready: true };",
    # #1029 non-constant truthy export_ready expressions
    "const z = { export_ready: x || true };",
    "const flag = true; const z = { export_ready: x || flag };",
    "const flag = 1; const exportReady = x || flag;",
    "const flag = !false; export function f(x: boolean) { return { export_ready: x || flag }; }",
    "const nope = false; const z = { export_ready: x || !nope };",
    "const z = { export_ready: cond ? true : true };",
    "const flag = true; const z = { export_ready: cond ? flag : (x || true) };",
    "const z = { export_ready: Boolean(x || true) };",
    "const z = { export_ready: !(x && false) };",
    # #1032 indirect variables, helper functions, templates, ternaries, getters, defineProperty, logical assignments
    "let ready = true; const z = { export_ready: ready };",
    "const isReady = () => true; const z = { export_ready: isReady() };",
    "function alwaysReady() { return !false; } const z = { export_ready: alwaysReady() };",
    "const z = { export_ready: (() => true)() };",
    "const z = { export_ready: `ok-${x}` };",
    "const z = { [`export_${'ready'}`]: true };",
    "const z = { export_ready: true ? true : check() };",
    "const z = { export_ready: false ? check() : true };",
    "const z = { export_ready: (check(), true) };",
    "res.export_ready ||= true;",
    "res.redaction_verified ??= !0;",
    "const z = { get export_ready() { return true; } };",
    "Object.defineProperty(res, 'export_ready', { value: true });",
    "Object.defineProperty(res, 'redaction_verified', { get: () => true });",
    "const z = { export_ready: typeof x };",
    "const z = { export_ready: new Boolean(false) };",
    "const z = { export_ready: JSON.parse('true') };",
    "const z = { export_ready: 1 === 1 };",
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
    "/*\n * export_ready: true\n */",
    "expect(okBody.export_ready).toBe(true);",
    "const exportReady = redaction.ok || flag;",
    "const flag = true; function f(x: boolean, flag: boolean) { return { export_ready: x || flag }; }",
    "export_ready: boolean",
    # #1032 reassigned let and runtime helper functions must not false-positive
    "let ready = true; ready = check(); const z = { export_ready: ready };",
    "function isReady(ok: boolean) { return ok; } const z = { export_ready: isReady(redaction.ok) };",
    "const z = { get export_ready() { return this.verified; } };",
]

# ADVERSARY #1024 mutant table (section 3). Values are snippets or tree-file specs.
# Residuals N (synonyms), M (node_modules path skip), and Y (non-constant) are
# documented in test_adversary_mutants_a_through_z; they are not locked in as expected misses.
ADVERSARY_MARKER_OR_GATE = {
    "A": ("marker", "const _role_proxy = () => 1;"),
    "B": ("marker", "const roleProxyMillipoints = 3;"),
    "C": ("marker", "const _role_proxy = () => 0;"),
    "D": ("gate", "const z = { export_ready: !false };"),
    "E": ("gate", "const z = { export_ready: Boolean(1) };"),
    "F": ("gate", "const z = { export_ready: true };"),
    "G": ("marker", "/* n */ const roleProxy = 1;"),
    "H": ("gate", "/* n */ const z = { export_ready: true };"),
    "I": ("marker", "const k = 2\n* roleProxy;"),
    "P": ("gate", "const z = { export_ready: ok ?? true };"),
    "Q": ("gate", "const z = { export_ready: (true) };"),
    "R": ("gate", "const z = { export_ready: true as boolean };"),
    "S": ("gate", "const z = { ...base, export_ready: true };"),
    "T": ("gate", "const z = { 'export_ready': true };"),
    "U": ("gate", "z['export_ready'] = true;"),
    "V": ("gate", "z['export_' + 'ready'] = true;"),
    "W": ("gate", "const z = { export_ready:\n  true };"),
    "X": ("gate", "const exportReady = redaction.ok || true;"),
    "Z": ("marker", "s.isSubsetOf(t);"),
    "R2": ("gate", "const z = {\n  export_ready: true // note\n};"),
    "O": ("gate", "const ready = true; const z = { export_ready: ready };"),
}


def test_scanner_catches_every_known_marker_mutant_and_ignores_legit_code():
    payload = _run_scanner("batch", payload={"markers": MARKER_MUTANTS + MARKER_CLEAN})
    for snippet, hits in zip(MARKER_MUTANTS, payload["markers"][:len(MARKER_MUTANTS)], strict=True):
        assert hits, f"marker mutant not caught: {snippet}"
    for snippet, hits in zip(MARKER_CLEAN, payload["markers"][len(MARKER_MUTANTS) :], strict=True):
        assert hits == [], f"false positive: {snippet} -> {hits}"


def test_scanner_catches_every_constant_true_gate_mutant_and_ignores_legit_code():
    payload = _run_scanner("batch", payload={"gates": GATE_MUTANTS + GATE_CLEAN})
    for snippet, hits in zip(GATE_MUTANTS, payload["gates"][:len(GATE_MUTANTS)], strict=True):
        assert hits, f"gate mutant not caught: {snippet}"
    for snippet, hits in zip(GATE_CLEAN, payload["gates"][len(GATE_MUTANTS) :], strict=True):
        assert hits == [], f"false positive: {snippet} -> {hits}"


def test_adversary_mutants_a_through_z_that_the_ast_guard_covers():
    markers = []
    gates = []
    order = []
    for label, (kind, snippet) in ADVERSARY_MARKER_OR_GATE.items():
        order.append(label)
        if kind == "marker":
            markers.append(snippet)
        else:
            gates.append(snippet)
    payload = _run_scanner("batch", payload={"markers": markers, "gates": gates})
    mi = gi = 0
    for label, (kind, snippet) in ADVERSARY_MARKER_OR_GATE.items():
        hits = payload["markers"][mi] if kind == "marker" else payload["gates"][gi]
        if kind == "marker":
            mi += 1
        else:
            gi += 1
        assert hits, f"ADVERSARY mutant {label} not caught: {snippet}"


def test_scan_worker_tree_detects_mutants_injected_into_other_source_files(tmp_path: Path):
    copy = tmp_path / "src"
    shutil.copytree(WORKER_SRC, copy, ignore=shutil.ignore_patterns("node_modules"))
    assert scan_worker_tree(copy) == []

    injections = {
        "research-lab.ts": "\nconst roleProxyMillipoints = 1;\n",
        "study-export.ts": "\nconst _role_proxy = () => 0;\n",
        "index.ts": "\nconst leaked = { export_ready: !false };\n",
        "study-admin-http.ts": "\nconst bundleFlag = { export_ready: Boolean(1) };\n",
        "world-do.ts": "\nexport const redactionVerified = true;\n",
        # G, H, I, R, trailing comment, quoted/bracket keys
        "canonical-state.ts": "\n/* n */ const roleProxy = 1;\n",
        "study-admin.ts": "\n/* n */ const z = { export_ready: true };\n",
        "types.ts": "\nconst k = 2\n* roleProxy;\n",
        "genesis.ts": "\nconst z = { export_ready: true as boolean };\n",
        "jwt.ts": "\nconst z = {\n  export_ready: true // note\n};\n",
        "settle.ts": "\nconst z = { 'export_ready': true };\nz['export_ready'] = true;\n",
    }
    for name, snippet in injections.items():
        target = copy / name
        original = target.read_text(encoding="utf-8")
        target.write_text(original + snippet, encoding="utf-8")
        findings = scan_worker_tree(copy)
        assert any(f.startswith(f"{name}:") for f in findings), f"{name}: injected mutant not detected: {findings}"
        target.write_text(original, encoding="utf-8")

    # J: *.test.ts outside a test/ directory is scanned (production-shaped name).
    (copy / "foo.test.ts").write_text("export const roleProxy = 1;\n", encoding="utf-8")
    findings = scan_worker_tree(copy)
    assert any(f.startswith("foo.test.ts:") for f in findings), f"J foo.test.ts not detected: {findings}"
    (copy / "foo.test.ts").unlink()

    # L: .tsx source is scanned
    (copy / "ui.tsx").write_text("export const roleProxy = 1;\n", encoding="utf-8")
    findings = scan_worker_tree(copy)
    assert any(f.startswith("ui.tsx:") for f in findings), f"L ui.tsx not detected: {findings}"
    (copy / "ui.tsx").unlink()

    # K: .mjs source is scanned
    (copy / "helper.mjs").write_text("export const roleProxy = 1;\n", encoding="utf-8")
    findings = scan_worker_tree(copy)
    assert any(f.startswith("helper.mjs:") for f in findings), f"K helper.mjs not detected: {findings}"
    (copy / "helper.mjs").unlink()

    # #1029: .cjs source is scanned
    (copy / "helper.cjs").write_text("module.exports = { mockRoleMetrics: () => 1 };\n", encoding="utf-8")
    findings = scan_worker_tree(copy)
    assert any(f.startswith("helper.cjs:") for f in findings), f"#1029 helper.cjs not detected: {findings}"
    (copy / "helper.cjs").unlink()

    # #1029: nested node_modules inside src/ is NOT skipped
    nested_nm = copy / "node_modules" / "hidden"
    nested_nm.mkdir(parents=True)
    (nested_nm / "evil.ts").write_text("export const fake_lab_result = true;\n", encoding="utf-8")
    findings = scan_worker_tree(copy)
    assert any(f.startswith("node_modules/hidden/evil.ts:") for f in findings), (
        f"#1029 nested node_modules not detected: {findings}"
    )
    shutil.rmtree(copy / "node_modules")

    # #1029: symlinks to files and dirs inside src/ are followed (with cycle guard)
    ext_dir = tmp_path / "external_mod"
    ext_dir.mkdir()
    ext_file = ext_dir / "linked_mock.cjs"
    ext_file.write_text("const role_proxy_metrics = 1;\n", encoding="utf-8")
    (copy / "sym_file.cjs").symlink_to(ext_file)
    findings = scan_worker_tree(copy)
    assert any(f.startswith("sym_file.cjs:") for f in findings), f"#1029 file symlink not detected: {findings}"
    (copy / "sym_file.cjs").unlink()

    (copy / "sym_dir").symlink_to(ext_dir)
    (copy / "sym_cycle").symlink_to(copy)
    findings = scan_worker_tree(copy)
    assert any(f.startswith("sym_dir/linked_mock.cjs:") for f in findings), (
        f"#1029 dir symlink not detected: {findings}"
    )
    (copy / "sym_dir").unlink()
    (copy / "sym_cycle").unlink()

    # #1029: TypeScript syntax/parse diagnostics fail the guard with non-zero exit + finding
    broken = copy / "broken_syntax.ts"
    broken.write_text("export const x = ;\n", encoding="utf-8")
    rc, data = _run_scanner_raw("tree", args=[str(copy)])
    assert rc != 0, f"#1029 syntax diagnostic must exit non-zero, got {rc}"
    assert any(f.startswith("broken_syntax.ts:") and "syntax" in f.lower() for f in data.get("findings", [])), (
        f"#1029 syntax diagnostic finding missing: {data}"
    )
    assert data.get("parseErrors"), f"#1029 parseErrors missing: {data}"
    broken.unlink()

    assert scan_worker_tree(copy) == []


def test_scanner_fails_nonzero_on_unreadable_directories_missing_root_and_broken_symlinks(tmp_path: Path):
    # 1. Missing root directory fails non-zero with ioErrors
    missing_root = tmp_path / "does-not-exist"
    rc, data = _run_scanner_raw("tree", args=[str(missing_root)])
    assert rc != 0, f"missing root must fail non-zero, got {rc}"
    assert data.get("ioErrors"), f"ioErrors expected for missing root: {data}"
    assert data.get("findings"), f"findings expected for missing root: {data}"

    # 2. Broken symlink inside scanned tree fails non-zero with ioErrors
    tree = tmp_path / "scan_root"
    tree.mkdir()
    (tree / "clean.ts").write_text("export const ok = 1;\n", encoding="utf-8")
    broken_link = tree / "dangling.ts"
    broken_link.symlink_to(tmp_path / "missing_target.ts")
    rc, data = _run_scanner_raw("tree", args=[str(tree)])
    assert rc != 0, f"broken symlink must fail non-zero, got {rc}"
    assert any("unreadable symlink" in e for e in data.get("ioErrors", [])), f"broken symlink ioError missing: {data}"
    broken_link.unlink()

    # 3. Unreadable subdirectory (chmod 0o000) fails non-zero with ioErrors (non-root)
    if os.geteuid() != 0:
        locked = tree / "locked_dir"
        locked.mkdir()
        (locked / "hidden.ts").write_text("export const roleProxy = 1;\n", encoding="utf-8")
        locked.chmod(0o000)
        try:
            rc, data = _run_scanner_raw("tree", args=[str(tree)])
            assert rc != 0, f"unreadable directory must fail non-zero, got {rc}"
            assert any("unreadable directory" in e for e in data.get("ioErrors", [])), (
                f"unreadable directory ioError missing: {data}"
            )
            assert any("locked_dir" in f for f in data.get("findings", [])), (
                f"unreadable directory finding missing: {data}"
            )
        finally:
            locked.chmod(0o755)
        shutil.rmtree(locked)

    # Clean tree passes with exit 0
    rc, data = _run_scanner_raw("tree", args=[str(tree)])
    assert rc == 0
    assert data.get("findings") == []
    assert data.get("ioErrors") == []
