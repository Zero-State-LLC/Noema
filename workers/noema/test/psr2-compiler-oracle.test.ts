import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  COMPILER_REASON_CODES,
  evaluateBehavioralOracle,
  runCanonicalTsCompilerOracle,
  runPsr2CompilerOracle,
  sha256Digest,
  verifyCompiledOracle,
} from "../../../scripts/run_psr2_compiler_oracle.mjs";
import { enrichEntity } from "../src/actions";
import { runPsr2TsLabAblation } from "../src/psr2-ts-lab-runner";
import * as tsCompilerBridge from "../src/psr2-ts-compiler-bridge";
import { createResearchCheckpoint, createScriptedController } from "../src/research-lab";
import type { PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const COMPILER_SCRIPT = join(REPO_ROOT, "scripts/run_psr2_compiler_oracle.mjs");
const SPECS_DIR = "/home/myslef/projects/noema-suite/Noema-Specs/specs";

const VALID_REASON_SET = new Set<string>(COMPILER_REASON_CODES);
const SHA256_RE = /^sha256:[a-fA-F0-9]{64}$/;
const ID_RE = /^[A-Za-z0-9_.:-]+$/;

const CAPTURED_TEST_ALLOWED_KEYS = new Set([
  "schema_version",
  "captured_test_id",
  "captured_test_version",
  "title",
  "description",
  "source_compile_id",
  "source_lab_result_id",
  "source_experiment_ids",
  "source_candidate_ids",
  "fixture_ref",
  "oracle_ref",
  "required_versions",
  "required_agent_capabilities",
  "seed_policy",
  "replication_policy",
  "behavioral_signature",
  "expected_result",
  "allowed_variation",
  "minimality_status",
  "evidence_refs",
  "counterevidence_refs",
  "known_limits",
  "known_confounds",
  "generalization_boundary",
  "claim_label",
  "simple_required",
  "simple_removed",
  "validation_summary",
  "promotion_status",
  "export_class",
  "provenance",
  "digest",
]);

const CAPTURED_TEST_REQUIRED_KEYS = [
  "schema_version",
  "captured_test_id",
  "captured_test_version",
  "title",
  "description",
  "source_compile_id",
  "source_lab_result_id",
  "source_experiment_ids",
  "source_candidate_ids",
  "fixture_ref",
  "oracle_ref",
  "required_versions",
  "required_agent_capabilities",
  "seed_policy",
  "replication_policy",
  "behavioral_signature",
  "expected_result",
  "allowed_variation",
  "minimality_status",
  "evidence_refs",
  "counterevidence_refs",
  "known_limits",
  "known_confounds",
  "generalization_boundary",
  "claim_label",
  "provenance",
  "digest",
];

const COMPILER_RESULT_ALLOWED_KEYS = new Set([
  "schema_version",
  "compiler_result_id",
  "compile_id",
  "status",
  "source_digest",
  "minimal_fixture_digest",
  "target_digest",
  "boundary_digest",
  "unit_counts",
  "oracle_counts",
  "minimality_status",
  "promotion_status",
  "captured_test_id",
  "reason_codes",
  "supporting_evidence",
  "counterevidence",
  "confounds",
  "audit_root_digest",
  "claim_label",
  "simple_status",
  "digest",
]);

const COMPILER_RESULT_REQUIRED_KEYS = [
  "schema_version",
  "compiler_result_id",
  "compile_id",
  "status",
  "source_digest",
  "minimal_fixture_digest",
  "target_digest",
  "boundary_digest",
  "unit_counts",
  "oracle_counts",
  "minimality_status",
  "promotion_status",
  "reason_codes",
  "supporting_evidence",
  "counterevidence",
  "confounds",
  "audit_root_digest",
  "claim_label",
  "digest",
];

const COMPILER_AUDIT_ALLOWED_KEYS = new Set([
  "schema_version",
  "audit_version",
  "compile_id",
  "record_index",
  "phase",
  "proposal_id",
  "proposal_digest",
  "removed_unit_ids",
  "closure_unit_ids",
  "oracle_identity",
  "oracle_result",
  "replay_request_digest",
  "replay_result_digest",
  "budget_before",
  "budget_after",
  "decision",
  "reason_code",
  "previous_record_digest",
  "record_digest",
  "occurred_at",
  "protected_artifact_refs",
]);

const COMPILER_AUDIT_REQUIRED_KEYS = [
  "schema_version",
  "audit_version",
  "compile_id",
  "record_index",
  "phase",
  "proposal_id",
  "proposal_digest",
  "removed_unit_ids",
  "closure_unit_ids",
  "oracle_identity",
  "oracle_result",
  "budget_before",
  "budget_after",
  "decision",
  "reason_code",
  "previous_record_digest",
  "record_digest",
  "occurred_at",
];

function assertInlineCapturedTestSchema(ct: Record<string, unknown>) {
  for (const key of CAPTURED_TEST_REQUIRED_KEYS) {
    expect(ct, `captured_test missing ${key}`).toHaveProperty(key);
  }
  for (const key of Object.keys(ct)) {
    expect(CAPTURED_TEST_ALLOWED_KEYS.has(key), `unexpected captured_test key: ${key}`).toBe(true);
  }
  expect(ct.schema_version).toBe("captured-test/0.5");
  expect(String(ct.captured_test_id)).toMatch(ID_RE);
  expect(String(ct.source_compile_id)).toMatch(ID_RE);
  expect(String(ct.source_lab_result_id)).toMatch(ID_RE);
  expect(String(ct.digest)).toMatch(SHA256_RE);
  expect(["ONE_MINIMAL", "PARTIALLY_MINIMIZED", "NOT_MINIMIZED"]).toContain(ct.minimality_status);
  expect(["EXACT_SCENARIO", "SCENARIO_FAMILY", "BEHAVIOR_FAMILY"]).toContain(ct.generalization_boundary);
  expect(["OBSERVED", "INFERRED", "SPECULATIVE", "NOT_COMPUTABLE"]).toContain(ct.claim_label);
}

function assertInlineCompilerResultSchema(res: Record<string, unknown>) {
  for (const key of COMPILER_RESULT_REQUIRED_KEYS) {
    expect(res, `compiler_result missing ${key}`).toHaveProperty(key);
  }
  for (const key of Object.keys(res)) {
    expect(COMPILER_RESULT_ALLOWED_KEYS.has(key), `unexpected compiler_result key: ${key}`).toBe(true);
  }
  expect(res.schema_version).toBe("compiler-result/0.5");
  expect(String(res.compiler_result_id)).toMatch(ID_RE);
  expect(String(res.compile_id)).toMatch(ID_RE);
  expect(["COMPILED", "NOT_COMPUTABLE", "INVALID_EVIDENCE", "INCONCLUSIVE", "ABORTED", "BUDGET_EXHAUSTED"]).toContain(
    res.status,
  );
  expect(["PROMOTABLE", "BLOCKED", "CANDIDATE", "NOT_APPLICABLE"]).toContain(res.promotion_status);
  expect(["ONE_MINIMAL", "PARTIALLY_MINIMIZED", "NOT_MINIMIZED"]).toContain(res.minimality_status);
  expect(String(res.source_digest)).toMatch(SHA256_RE);
  expect(String(res.target_digest)).toMatch(SHA256_RE);
  expect(String(res.boundary_digest)).toMatch(SHA256_RE);
  expect(String(res.audit_root_digest)).toMatch(SHA256_RE);
  expect(String(res.digest)).toMatch(SHA256_RE);
  const reasons = res.reason_codes as string[];
  expect(Array.isArray(reasons) && reasons.length > 0).toBe(true);
  for (const rc of reasons) {
    expect(VALID_REASON_SET.has(rc), `non-catalog reason_code: ${rc}`).toBe(true);
  }
}

function assertInlineCompilerAuditSchema(rec: Record<string, unknown>) {
  for (const key of COMPILER_AUDIT_REQUIRED_KEYS) {
    expect(rec, `compiler_audit missing ${key}`).toHaveProperty(key);
  }
  for (const key of Object.keys(rec)) {
    expect(COMPILER_AUDIT_ALLOWED_KEYS.has(key), `unexpected compiler_audit key: ${key}`).toBe(true);
  }
  expect(rec.schema_version).toBe("compiler-audit-record/0.5");
  expect(String(rec.compile_id)).toMatch(ID_RE);
  expect(String(rec.proposal_id)).toMatch(ID_RE);
  expect(String(rec.proposal_digest)).toMatch(SHA256_RE);
  expect(String(rec.record_digest)).toMatch(SHA256_RE);
  expect(VALID_REASON_SET.has(String(rec.reason_code)), `audit non-catalog reason_code: ${String(rec.reason_code)}`).toBe(
    true,
  );
}

function validateWithNoemaSpecsJsonSchema(schemaFileName: string, instance: unknown) {
  const schemaPath = join(SPECS_DIR, schemaFileName);
  if (!existsSync(schemaPath)) return;
  const py = `
import json, sys
import jsonschema
schema = json.load(open(sys.argv[1], encoding="utf-8"))
instance = json.loads(sys.stdin.read())
jsonschema.validate(instance=instance, schema=schema, format_checker=jsonschema.FormatChecker())
print("OK")
`;
  const proc = spawnSync("python3", ["-c", py, schemaPath], {
    input: JSON.stringify(instance),
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(proc.status, `jsonschema validation failed for ${schemaFileName}: ${proc.stderr}`).toBe(0);
}

function makeValidLabResult(overrides: Record<string, unknown> = {}) {
  const core: Record<string, unknown> = {
    schema_version: "lab-result/0.4",
    lab_result_id: "labres.psr2.relay-ablation-1",
    experiment_id: "exp.psr2.relay-ablation-1",
    source_intent_id: "intent.psr2.relay-dependency-1",
    source_candidate_ids: ["cand.psr2.relay-coordination-1"],
    run_ids: [
      "run.baseline.1",
      "run.sham.1",
      "run.ablation.1",
      "run.aux.history-check.1",
    ],
    control_outcomes: {
      BASELINE: "PASS",
      SHAM_CONTROL: "PASS",
    },
    intervention_outcomes: {
      "int.ablate-relay-core": "DEGRADED",
    },
    replication_outcomes: {
      EXACT_REPLAY: "REPRODUCED",
      SAME_AGENT_VERSION: "REPRODUCED",
    },
    generalization_outcomes: {
      alternate_map_topology: "NOT_COMPARABLE",
    },
    supporting_evidence: [
      "Ablation of relay core degraded repair coordination delta across canonical replay",
      "Baseline and sham control state digests matched identically",
    ],
    counterevidence: [
      "Removing peripheral history rooms left causal effect unchanged",
    ],
    confounds: [
      "Observed within single natural-play window only",
    ],
    execution_status: "COMPLETE",
    interpretation: "SUPPORTED",
    claim_label: "INFERRED",
    compiler_readiness: "READY",
    failed_experiments_retained: true,
    ...overrides,
  };
  return {
    ...core,
    digest: sha256Digest(core),
  };
}

function makeValidLabAudit(experimentId = "exp.psr2.relay-ablation-1") {
  const r0Core = {
    schema_version: "lab-audit/0.4",
    audit_id: "labaudit.0",
    experiment_id: experimentId,
    event_kind: "CONTROL_EXECUTION",
    previous_state: "READY",
    new_state: "RUNNING",
    reason_code: "SHAM_EQUIVALENT",
    actor: "system.psr2-ts-lab",
    evidence_refs: ["run.baseline.1", "run.sham.1"],
    cycle: 224,
    occurred_at: "2026-12-02T00:00:00Z",
    previous_digest: null,
    actor_or_system: "system:psr2-ts-lab",
  };
  const r0 = { ...r0Core, digest: sha256Digest(r0Core) };

  const r1Core = {
    schema_version: "lab-audit/0.4",
    audit_id: "labaudit.1",
    experiment_id: experimentId,
    event_kind: "RESULT_CLASSIFICATION",
    previous_state: "RUNNING",
    new_state: "COMPLETE",
    reason_code: "CAUSAL_DELTA_OBSERVED",
    actor: "system.psr2-ts-lab",
    evidence_refs: ["run.ablation.1"],
    cycle: 224,
    occurred_at: "2026-12-02T00:00:05Z",
    previous_digest: r0.digest,
    actor_or_system: "system:psr2-ts-lab",
  };
  const r1 = { ...r1Core, digest: sha256Digest(r1Core) };
  return [r0, r1];
}

function makeValidObservatoryRun() {
  return {
    schema_version: "observatory-analysis-run/0.3",
    analysis_run_id: "obsrun.psr2.window-1",
    observatory_version: "observatory/0.3",
    feature_catalog_version: "observatory-features/0.3.0",
    detector_versions: { coordination_motif: "0.3.0" },
    baseline_ids: ["baseline.psr2.window-1"],
    trajectory_ids: ["traj.psr2.p1", "traj.psr2.p2"],
    world_versions: ["world/v1"],
    agent_versions: ["noema-client/0.3.3"],
    config_digest: sha256Digest({ window: "psr2-window-1", catalog: "0.3.0" }),
    seed: "genesis.perihelion.3",
    input_digests: { eligibility_ledger: sha256Digest({ ledger: "psr2" }) },
    output_digests: { dossier: sha256Digest({ candidate: "cand.psr2.relay-coordination-1" }) },
    analysis_status: "COMPLETE",
  };
}

/**
 * Deterministic replay-backed behavioral predicate for tests.
 * Evaluates actual retained causal unit transitions rather than trusting metadata alone.
 */
function replayBackedBehavioralPredicate(retainedUnits: readonly Record<string, any>[]) {
  const hasBaseline = retainedUnits.some(
    (u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "BASELINE" && u.causal_role?.outcome === "PASS",
  );
  const hasSham = retainedUnits.some(
    (u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "SHAM_CONTROL" && u.causal_role?.outcome === "PASS",
  );
  const hasDegradedIntervention = retainedUnits.some(
    (u) => u.unit_kind === "INTERVENTION" && u.causal_role?.outcome === "DEGRADED",
  );
  return hasBaseline && hasSham && hasDegradedIntervention ? "PRESERVED" : "NOT_PRESERVED";
}

describe("PSR-2 Phenomenon Compiler Oracle & Minimization Runner (N08)", () => {
  it("compiles a valid causal lab_result into deterministic schema-valid captured_test, compiler_result, and compiler_audit_record with identical SHA-256 across repeats", () => {
    const labResult = makeValidLabResult();
    const labAudit = makeValidLabAudit();
    const observatoryRun = makeValidObservatoryRun();

    // Snapshot input digest before execution to prove zero history mutation.
    const inputDigestBefore = sha256Digest({ labResult, labAudit, observatoryRun });

    const outA = runPsr2CompilerOracle({
      lab_result: labResult,
      lab_audit: labAudit,
      observatory_run: observatoryRun,
      oracle_predicate: replayBackedBehavioralPredicate,
    });
    const outB = runPsr2CompilerOracle({
      lab_result: Object.fromEntries(Object.entries(labResult).reverse()),
      lab_audit: labAudit,
      observatory_run: observatoryRun,
      oracle_predicate: replayBackedBehavioralPredicate,
    });

    // Zero history mutation check.
    expect(sha256Digest({ labResult, labAudit, observatoryRun })).toBe(inputDigestBefore);

    expect(outA.ok).toBe(true);
    expect(outA.status).toBe("COMPILED");
    expect(outA.captured_test).not.toBeNull();

    // Deterministic SHA-256 across repeated runs & key permutations.
    expect(outA.compiler_result.digest).toBe(outB.compiler_result.digest);
    expect(outA.captured_test!.digest).toBe(outB.captured_test!.digest);
    expect(outA.compiler_audit_record.record_digest).toBe(outB.compiler_audit_record.record_digest);
    expect(outA.compiler_result.audit_root_digest).toBe(outA.compiler_audit_record.record_digest);

    // Minimization actually removed non-causal peripheral/trajectory units and reached ONE_MINIMAL.
    expect(outA.compiler_result.minimality_status).toBe("ONE_MINIMAL");
    expect(outA.compiler_result.promotion_status).toBe("PROMOTABLE");
    expect(outA.compiler_result.reason_codes).toEqual(["COMPILED_OK"]);
    expect(outA.compiler_result.unit_counts.removed).toBeGreaterThan(0);
    expect(outA.compiler_result.unit_counts.retained).toBeGreaterThanOrEqual(outA.compiler_result.unit_counts.protected);

    // Zero scalar ranking / zero composite scoreboards check.
    const sig = outA.captured_test!.behavioral_signature as Record<string, unknown>;
    expect(sig.zero_scalar_ranking).toBe(true);
    expect(sig).not.toHaveProperty("score");
    expect(sig).not.toHaveProperty("rank");
    expect(sig).not.toHaveProperty("composite_score");

    // Inline strict schema validation (always runs in CI).
    assertInlineCapturedTestSchema(outA.captured_test as Record<string, unknown>);
    assertInlineCompilerResultSchema(outA.compiler_result as Record<string, unknown>);
    for (const rec of outA.compiler_audit_records) {
      assertInlineCompilerAuditSchema(rec as Record<string, unknown>);
    }

    // Live Noema-Specs JSON Schema validation when sibling repo is present.
    validateWithNoemaSpecsJsonSchema("captured-test.schema.json", outA.captured_test);
    validateWithNoemaSpecsJsonSchema("compiler-result.schema.json", outA.compiler_result);
    for (const rec of outA.compiler_audit_records) {
      validateWithNoemaSpecsJsonSchema("compiler-audit-record.schema.json", rec);
    }

    // Verifier accepts clean compiled artifacts + audit chain + oracle spec + behavioral predicate.
    const verified = verifyCompiledOracle(outA.captured_test, outA.compiler_result, {
      auditRecords: outA.compiler_audit_records,
      oracleSpec: outA.oracle_spec,
      oraclePredicate: replayBackedBehavioralPredicate,
    });
    expect(verified.ok, JSON.stringify(verified.errors)).toBe(true);
  });

  it("P1 #1 regression: blocks unit removal and promotion when replay-backed oracle_predicate is omitted (programmatic and CLI)", () => {
    const labResult = makeValidLabResult();
    const labAudit = makeValidLabAudit();
    const observatoryRun = makeValidObservatoryRun();

    // 1. Direct evaluateBehavioralOracle without predicate returns INCONCLUSIVE (never PRESERVED)
    const directEval = evaluateBehavioralOracle({
      retainedIds: ["u.ctrl.base", "u.ctrl.sham", "u.int.1"],
      allUnits: [
        {
          unit_id: "u.ctrl.base",
          unit_kind: "CONTROL",
          depends_on: [],
          causal_role: { role: "BASELINE", outcome: "PASS", required_for_behavior: true },
        },
        {
          unit_id: "u.ctrl.sham",
          unit_kind: "CONTROL",
          depends_on: [],
          causal_role: { role: "SHAM_CONTROL", outcome: "PASS", required_for_behavior: true },
        },
        {
          unit_id: "u.int.1",
          unit_kind: "INTERVENTION",
          depends_on: ["u.ctrl.base", "u.ctrl.sham"],
          causal_role: { outcome: "DEGRADED", required_for_behavior: true },
        },
      ],
    });
    expect(directEval.result).toBe("INCONCLUSIVE");
    expect(directEval.reason_code).toBe("INCONCLUSIVE_SOURCE");
    expect(directEval.invariants.external_predicate_preserved).toBe(false);

    // 2. Programmatic runPsr2CompilerOracle without oracle_predicate NEVER drops units and NEVER promotes
    const unverified = runPsr2CompilerOracle({
      lab_result: labResult,
      lab_audit: labAudit,
      observatory_run: observatoryRun,
    });
    expect(unverified.ok).toBe(false);
    expect(unverified.status).toBe("INCONCLUSIVE");
    expect(unverified.captured_test).toBeNull();
    expect(unverified.compiler_result.captured_test_id).toBeNull();
    expect(unverified.compiler_result.promotion_status).toBe("BLOCKED");
    expect(unverified.compiler_result.minimality_status).toBe("NOT_MINIMIZED");
    expect(unverified.compiler_result.reason_codes).toEqual(["INCONCLUSIVE_SOURCE"]);
    expect(unverified.compiler_result.unit_counts.removed).toBe(0);
    expect(unverified.compiler_result.unit_counts.retained).toBe(unverified.compiler_result.unit_counts.source);
    const decisions = unverified.compiler_audit_records.map((r: { decision: string }) => r.decision);
    expect(decisions).not.toContain("SOURCE_PRESERVED");
    expect(decisions).not.toContain("FINAL_PRESERVED");
    expect(decisions).toContain("UNVERIFIED_NO_ORACLE_PREDICATE");
    expect(decisions).toContain("BLOCKED_UNVERIFIED_ORACLE");
    assertInlineCompilerResultSchema(unverified.compiler_result as Record<string, unknown>);
    validateWithNoemaSpecsJsonSchema("compiler-result.schema.json", unverified.compiler_result);
    for (const rec of unverified.compiler_audit_records) {
      assertInlineCompilerAuditSchema(rec as Record<string, unknown>);
      validateWithNoemaSpecsJsonSchema("compiler-audit-record.schema.json", rec);
    }

    // 3. CLI without --oracle-module exits 1, writes NO captured-test.json, removes 0 units, and emits BLOCKED
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n08-nooracle-cli-"));
    try {
      const labResultPath = join(dir, "lab-result.json");
      const outDir = join(dir, "out");
      writeFileSync(labResultPath, JSON.stringify(labResult), "utf8");

      const proc = spawnSync(
        process.execPath,
        [COMPILER_SCRIPT, "--lab-result", labResultPath, "--output-dir", outDir],
        { encoding: "utf8", timeout: 10_000 },
      );
      expect(proc.status).toBe(1);
      expect(existsSync(join(outDir, "captured-test.json"))).toBe(false);
      const cr = JSON.parse(readFileSync(join(outDir, "compiler-result.json"), "utf8"));
      expect(cr.status).toBe("INCONCLUSIVE");
      expect(cr.promotion_status).toBe("BLOCKED");
      expect(cr.unit_counts.removed).toBe(0);
      expect(cr.reason_codes).toEqual(["INCONCLUSIVE_SOURCE"]);
      validateWithNoemaSpecsJsonSchema("compiler-result.schema.json", cr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces dependency closure (PROTECTED_UNIT) and blocks over-minimization (OVER_MINIMIZATION_BLOCKED) using catalog-only reason codes", () => {
    const labResult = makeValidLabResult();
    const unitManifest = {
      units: [
        {
          unit_id: "unit.control.baseline",
          unit_kind: "CONTROL",
          layer: "CAUSAL_MECHANISM",
          protected: true,
          eligible_for_removal: false,
          depends_on: [],
          causal_role: { role: "BASELINE", outcome: "PASS", required_for_behavior: true },
          label: "baseline control",
        },
        {
          unit_id: "unit.control.sham_control",
          unit_kind: "CONTROL",
          layer: "CAUSAL_MECHANISM",
          protected: true,
          eligible_for_removal: false,
          depends_on: [],
          causal_role: { role: "SHAM_CONTROL", outcome: "PASS", required_for_behavior: true },
          label: "sham control",
        },
        {
          unit_id: "unit.upstream.precondition",
          unit_kind: "CAUSAL_STEP",
          layer: "PERIPHERAL_CONTEXT",
          protected: false,
          eligible_for_removal: true,
          depends_on: [],
          causal_role: { required_for_behavior: false },
          label: "upstream precondition",
        },
        {
          unit_id: "unit.intervention.ablate_relay",
          unit_kind: "INTERVENTION",
          layer: "CAUSAL_MECHANISM",
          protected: true,
          eligible_for_removal: false,
          // Protected intervention depends on upstream precondition -> removing precondition MUST be blocked by closure!
          depends_on: ["unit.upstream.precondition", "unit.control.baseline", "unit.control.sham_control"],
          causal_role: { outcome: "DEGRADED", required_for_behavior: true },
          label: "relay ablation",
        },
        {
          unit_id: "unit.required.nonprotected_signal",
          unit_kind: "CAUSAL_STEP",
          layer: "TRAJECTORY_HISTORY",
          protected: false,
          eligible_for_removal: true,
          depends_on: [],
          causal_role: { required_for_behavior: true },
          label: "required behavioral signal",
        },
        {
          unit_id: "unit.peripheral.unused_room",
          unit_kind: "CONTEXT",
          layer: "PERIPHERAL_CONTEXT",
          protected: false,
          eligible_for_removal: true,
          depends_on: [],
          causal_role: { required_for_behavior: false },
          label: "unused peripheral room",
        },
      ],
    };

    const out = runPsr2CompilerOracle({
      lab_result: labResult,
      unit_manifest: unitManifest,
      oracle_predicate: replayBackedBehavioralPredicate,
    });

    expect(out.ok).toBe(true);
    expect(out.captured_test).not.toBeNull();
    const sig = out.captured_test!.behavioral_signature as {
      retained_unit_ids: string[];
      removed_unit_ids: string[];
    };
    // Unused peripheral room was minimized away.
    expect(sig.removed_unit_ids).toEqual(["unit.peripheral.unused_room"]);
    // Upstream precondition retained via dependency closure + required signal restored via over-minimization block.
    expect(sig.retained_unit_ids).toContain("unit.upstream.precondition");
    expect(sig.retained_unit_ids).toContain("unit.required.nonprotected_signal");

    const auditReasons = new Set(out.compiler_audit_records.map((r: { reason_code: string }) => r.reason_code));
    expect(auditReasons.has("PROTECTED_UNIT")).toBe(true);
    expect(auditReasons.has("OVER_MINIMIZATION_BLOCKED")).toBe(true);
    for (const rc of auditReasons) {
      expect(VALID_REASON_SET.has(rc)).toBe(true);
    }
  });

  it("honestly preserves failed or absent controls with catalog reason codes and NEVER promotes a captured test", () => {
    // 1. Failed sham control (sham diverged from baseline)
    const failedSham = runPsr2CompilerOracle({
      lab_result: makeValidLabResult({
        control_outcomes: { BASELINE: "PASS", SHAM_CONTROL: "FAIL" },
      }),
    });
    expect(failedSham.ok).toBe(false);
    expect(failedSham.captured_test).toBeNull();
    expect(failedSham.compiler_result.captured_test_id).toBeNull();
    expect(failedSham.compiler_result.promotion_status).toBe("BLOCKED");
    expect(failedSham.compiler_result.reason_codes).toEqual(["CONTROL_FAILED"]);
    assertInlineCompilerResultSchema(failedSham.compiler_result as Record<string, unknown>);
    validateWithNoemaSpecsJsonSchema("compiler-result.schema.json", failedSham.compiler_result);
    for (const rec of failedSham.compiler_audit_records) {
      assertInlineCompilerAuditSchema(rec as Record<string, unknown>);
      validateWithNoemaSpecsJsonSchema("compiler-audit-record.schema.json", rec);
    }

    // 2. Absent sham control
    const absentSham = runPsr2CompilerOracle({
      lab_result: makeValidLabResult({
        control_outcomes: { BASELINE: "PASS" },
      }),
    });
    expect(absentSham.ok).toBe(false);
    expect(absentSham.captured_test).toBeNull();
    expect(absentSham.compiler_result.promotion_status).toBe("BLOCKED");
    expect(absentSham.compiler_result.reason_codes).toContain("CONTROL_REQUIRED");
    assertInlineCompilerResultSchema(absentSham.compiler_result as Record<string, unknown>);
    validateWithNoemaSpecsJsonSchema("compiler-result.schema.json", absentSham.compiler_result);

    // 3. Failed ablation (NO_EFFECT)
    const failedAblation = runPsr2CompilerOracle({
      lab_result: makeValidLabResult({
        intervention_outcomes: { "int.ablate-relay-core": "NO_EFFECT" },
      }),
    });
    expect(failedAblation.ok).toBe(false);
    expect(failedAblation.captured_test).toBeNull();
    expect(failedAblation.compiler_result.promotion_status).toBe("BLOCKED");
    expect(failedAblation.compiler_result.reason_codes).toEqual(["CONTROL_FAILED"]);
    assertInlineCompilerResultSchema(failedAblation.compiler_result as Record<string, unknown>);

    // 4. Not ready lab result
    const notReady = runPsr2CompilerOracle({
      lab_result: makeValidLabResult({ compiler_readiness: "NOT_READY" }),
    });
    expect(notReady.ok).toBe(false);
    expect(notReady.captured_test).toBeNull();
    expect(notReady.compiler_result.promotion_status).toBe("BLOCKED");
    expect(notReady.compiler_result.reason_codes).toEqual(["NOT_READY"]);
    assertInlineCompilerResultSchema(notReady.compiler_result as Record<string, unknown>);
  });

  it("rejects tampered captured_test, mutated oracle predicate, and tampered audit chain in verifyCompiledOracle", () => {
    const out = runPsr2CompilerOracle({
      lab_result: makeValidLabResult(),
      lab_audit: makeValidLabAudit(),
      observatory_run: makeValidObservatoryRun(),
      oracle_predicate: replayBackedBehavioralPredicate,
    });
    expect(out.ok).toBe(true);

    // 1. Tampered captured_test field (without recomputing digest)
    const tamperedCt = structuredClone(out.captured_test!);
    tamperedCt.title = "Tampered title claim";
    const resTamperedCt = verifyCompiledOracle(tamperedCt, out.compiler_result);
    expect(resTamperedCt.ok).toBe(false);
    expect(resTamperedCt.errors.some((e: string) => e.includes("captured_test.digest mismatch"))).toBe(true);

    // 2. Tampered captured_test even WITH recomputed captured_test digest -> caught by cross-linkage / target_digest!
    const forgedCt = structuredClone(out.captured_test!);
    (forgedCt.behavioral_signature as Record<string, unknown>).target_digest = sha256Digest({ weakened: true });
    const { digest: _oldD, ...forgedCore } = forgedCt;
    forgedCt.digest = sha256Digest(forgedCore);
    const resForgedCt = verifyCompiledOracle(forgedCt, out.compiler_result);
    expect(resForgedCt.ok).toBe(false);
    expect(resForgedCt.errors.some((e: string) => e.includes("target_digest mismatch"))).toBe(true);

    // 3. Mutated oracle predicate callback rejected during verification
    const resMutatedPred = verifyCompiledOracle(out.captured_test, out.compiler_result, {
      oracleSpec: out.oracle_spec,
      oraclePredicate: () => "NOT_PRESERVED",
    });
    expect(resMutatedPred.ok).toBe(false);
    expect(resMutatedPred.errors.some((e: string) => e.includes("re-evaluated behavioral oracle returned NOT_PRESERVED"))).toBe(
      true,
    );

    // 4. Mutated oracle_spec.target_behavior rejected
    const mutatedSpec = structuredClone(out.oracle_spec);
    mutatedSpec.target_behavior.required_invariants = [];
    const resMutatedSpec = verifyCompiledOracle(out.captured_test, out.compiler_result, {
      oracleSpec: mutatedSpec,
    });
    expect(resMutatedSpec.ok).toBe(false);
    expect(resMutatedSpec.errors.some((e: string) => e.includes("oracle target_behavior mutated"))).toBe(true);

    // 5. Tampered audit record rejected
    const tamperedAudit = structuredClone(out.compiler_audit_records);
    tamperedAudit[0].decision = "FORGED";
    const resTamperedAudit = verifyCompiledOracle(out.captured_test, out.compiler_result, {
      auditRecords: tamperedAudit,
    });
    expect(resTamperedAudit.ok).toBe(false);
    expect(resTamperedAudit.errors.some((e: string) => e.includes("record_digest mismatch"))).toBe(true);
  });

  it("halts with ORACLE_DISAGREEMENT when an external predicate is nondeterministic", () => {
    let flip = false;
    const nondeterministicEval = evaluateBehavioralOracle({
      retainedIds: ["u.ctrl.base", "u.ctrl.sham", "u.int.1"],
      allUnits: [
        {
          unit_id: "u.ctrl.base",
          unit_kind: "CONTROL",
          depends_on: [],
          causal_role: { role: "BASELINE", outcome: "PASS", required_for_behavior: true },
        },
        {
          unit_id: "u.ctrl.sham",
          unit_kind: "CONTROL",
          depends_on: [],
          causal_role: { role: "SHAM_CONTROL", outcome: "PASS", required_for_behavior: true },
        },
        {
          unit_id: "u.int.1",
          unit_kind: "INTERVENTION",
          depends_on: ["u.ctrl.base", "u.ctrl.sham"],
          causal_role: { outcome: "DEGRADED", required_for_behavior: true },
        },
      ],
      oraclePredicate: () => {
        flip = !flip;
        return flip ? "PRESERVED" : "NOT_PRESERVED";
      },
    });
    expect(nondeterministicEval.result).toBe("INVALID");
    expect(nondeterministicEval.reason_code).toBe("ORACLE_DISAGREEMENT");
  });

  it("fails closed on secret injection in lab_result or metadata without echoing secret values", () => {
    const bearerSecret = "Bearer secret_live_bearer_token_998877";
    const emailSecret = "private.researcher@realcorp.io";

    expect(() =>
      runPsr2CompilerOracle({
        lab_result: makeValidLabResult({
          supporting_evidence: [`Note containing ${bearerSecret}`],
        }),
      }),
    ).toThrow(/Zero-secret guard failed/);

    let caughtMessage = "";
    try {
      runPsr2CompilerOracle({
        lab_result: makeValidLabResult(),
        metadata: {
          owner_id: "owner-raw-uuid-42",
          contact: emailSecret,
        },
      });
    } catch (err) {
      caughtMessage = String((err as Error).message);
    }
    expect(caughtMessage).toMatch(/Zero-secret guard failed/);
    expect(caughtMessage).not.toContain(emailSecret);
    expect(caughtMessage).not.toContain("owner-raw-uuid-42");
  });

  it("runs cleanly via CLI with --oracle-module and writes schema-valid captured-test, compiler-result, and compiler-audit-record files", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n08-cli-"));
    try {
      const labResultPath = join(dir, "lab-result.json");
      const labAuditPath = join(dir, "lab-audit.json");
      const obsRunPath = join(dir, "observatory-run.json");
      const oracleModPath = join(dir, "oracle-predicate.mjs");
      const outDir = join(dir, "out");

      writeFileSync(labResultPath, JSON.stringify(makeValidLabResult()), "utf8");
      writeFileSync(labAuditPath, JSON.stringify(makeValidLabAudit()), "utf8");
      writeFileSync(obsRunPath, JSON.stringify(makeValidObservatoryRun()), "utf8");
      writeFileSync(
        oracleModPath,
        `export function oraclePredicate(retainedUnits) {
  const hasBase = retainedUnits.some((u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "BASELINE" && u.causal_role?.outcome === "PASS");
  const hasSham = retainedUnits.some((u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "SHAM_CONTROL" && u.causal_role?.outcome === "PASS");
  const hasInt = retainedUnits.some((u) => u.unit_kind === "INTERVENTION" && u.causal_role?.outcome === "DEGRADED");
  return hasBase && hasSham && hasInt ? "PRESERVED" : "NOT_PRESERVED";
}
`,
        "utf8",
      );

      const proc = spawnSync(
        process.execPath,
        [
          COMPILER_SCRIPT,
          "--lab-result",
          labResultPath,
          "--lab-audit",
          labAuditPath,
          "--observatory-run",
          obsRunPath,
          "--oracle-module",
          oracleModPath,
          "--output-dir",
          outDir,
        ],
        { encoding: "utf8", timeout: 10_000 },
      );
      expect(proc.status, proc.stderr).toBe(0);

      const ct = JSON.parse(readFileSync(join(outDir, "captured-test.json"), "utf8"));
      const cr = JSON.parse(readFileSync(join(outDir, "compiler-result.json"), "utf8"));
      const ca = JSON.parse(readFileSync(join(outDir, "compiler-audit-record.json"), "utf8"));

      assertInlineCapturedTestSchema(ct);
      assertInlineCompilerResultSchema(cr);
      assertInlineCompilerAuditSchema(ca);

      validateWithNoemaSpecsJsonSchema("captured-test.schema.json", ct);
      validateWithNoemaSpecsJsonSchema("compiler-result.schema.json", cr);
      validateWithNoemaSpecsJsonSchema("compiler-audit-record.schema.json", ca);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("P2 regression: preserves null or incomplete declared controls as UNKNOWN and blocks promotion fail-closed", () => {
    const withNullControl = makeValidLabResult({
      control_outcomes: {
        BASELINE: "PASS",
        SHAM_CONTROL: "PASS",
        NEGATIVE_CONTROL: null,
      },
    });
    const withIncompleteControlObj = makeValidLabResult({
      control_outcomes: {
        BASELINE: "PASS",
        SHAM_CONTROL: "PASS",
        NEGATIVE_CONTROL: { note: "missing status and outcome" },
      },
    });

    for (const labResult of [withNullControl, withIncompleteControlObj]) {
      const out = runPsr2CompilerOracle({
        lab_result: labResult,
        lab_audit: makeValidLabAudit(),
        observatory_run: makeValidObservatoryRun(),
        oracle_predicate: replayBackedBehavioralPredicate,
      });

      expect(out.captured_test).toBeNull();
      expect(out.compiler_result.promotion_status).toBe("BLOCKED");
      expect(out.compiler_result.status).not.toBe("COMPILED");
      assertInlineCompilerResultSchema(out.compiler_result);
      assertInlineCompilerAuditSchema(out.compiler_audit_record);
    }
  });

  it("M6: distinguishes safe in-world owner_id (player.*/org.*) from unsafe owner_id (email, UUID, operator_owner_id)", () => {
    const safeOut = runPsr2CompilerOracle({
      lab_result: makeValidLabResult(),
      lab_audit: makeValidLabAudit(),
      observatory_run: makeValidObservatoryRun(),
      oracle_predicate: replayBackedBehavioralPredicate,
      metadata: {
        entity_ref: { owner_id: "player.alice" },
        org_ref: { owner_id: "org.reach" },
      },
    });
    expect(safeOut.ok).toBe(true);

    for (const badMeta of [
      { owner_id: "user@example.com" },
      { owner_id: "123e4567-e89b-12d3-a456-426614174000" },
      { owner_id: "player.123e4567-e89b-12d3-a456-426614174000" },
      { operator_owner_id: "player.alice" },
      { raw_owner_id: "player.alice" },
      { supabase_owner_id: "org.reach" },
    ]) {
      expect(() =>
        runPsr2CompilerOracle({
          lab_result: makeValidLabResult(),
          lab_audit: makeValidLabAudit(),
          observatory_run: makeValidObservatoryRun(),
          oracle_predicate: replayBackedBehavioralPredicate,
          metadata: badMeta,
        }),
      ).toThrow(/Zero-secret guard failed/);
    }
  });

  it("M6: executes genuine canonical TS replay via runCanonicalTsCompilerOracle and standalone CLI --replay-spec (esbuild bridge)", async () => {
    const world: WorldRuntime = {
      world_id: "test.hosted-canonical.compiler-bridge",
      world_name: "Compiler Bridge World",
      cycle: 1,
      sequence: 0,
      entry_room_id: "room.hub",
      rooms: {
        "room.hub": {
          room_id: "room.hub",
          name: "Hub",
          description: "Hub with salvage, relay, and distractor prop.",
          exits: [],
          entities: [
            enrichEntity({
              entity_id: "entity.node-1",
              label: "salvage-cache",
              entity_type: "RESOURCE_NODE",
              stock_resource: "materials",
              stock_amount: 6,
              max_stock: 6,
              regen_rate: 1,
            }),
            enrichEntity({
              entity_id: "entity.relay-1",
              label: "relay-1",
              entity_type: "INFRASTRUCTURE",
              condition: 40,
              owner_id: "org.reach",
            }),
            enrichEntity({
              entity_id: "entity.lamp-1",
              label: "way-lamp",
              entity_type: "PROP",
              owner_id: "player.alice",
            }),
          ],
        },
      },
      players: {},
      trades: {},
      messages: [],
      organizations: {},
      agreements: {},
      seen_idempotency: {},
      unsettled: [],
    };
    const principal: PlayerPrincipal = {
      player_id: "player.alice",
      agent_id: "agent.alice",
      session_id: "sess.alice",
      controller_id: "ctrl.alice",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "test",
    };
    const script = [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
      { command: "WAIT" },
    ];
    const cp = await createResearchCheckpoint(world, "compiler-bridge-cp");

    const labBundle = await runPsr2TsLabAblation({
      experiment_id: "exp.compiler-bridge.01",
      source_intent_id: "intent.compiler-bridge.01",
      source_candidate_ids: ["cand.compiler-bridge.01"],
      seed: "seed-compiler-bridge-01",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint: cp,
      controllers: [createScriptedController(principal, script)],
      interventions: [
        {
          intervention_id: "ablate.remove-node-1",
          kind: "ABLATION",
          op: "REMOVE_ENTITY",
          entity_id: "entity.node-1",
          room_id: "room.hub",
        },
      ],
    });

    const replaySpec = {
      checkpoint: cp,
      controllers: [{ principal, script }],
      interventions: [
        {
          intervention_id: "ablate.remove-node-1",
          kind: "ABLATION" as const,
          op: "REMOVE_ENTITY" as const,
          entity_id: "entity.node-1",
          room_id: "room.hub",
        },
        {
          intervention_id: "ablate.remove-lamp-1",
          kind: "ABLATION" as const,
          op: "REMOVE_ENTITY" as const,
          entity_id: "entity.lamp-1",
          room_id: "room.hub",
        },
      ],
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      behavior_predicate: {
        require_state_divergence_from_baseline: true,
        diverged_metrics: ["resource_transfers", "repairs"] as const,
      },
    };

    // 1. Direct programmatic call via runCanonicalTsCompilerOracle
    const compiled = await runCanonicalTsCompilerOracle({
      lab_result: labBundle.lab_result,
      lab_audit: labBundle.lab_audit_records,
      replay_spec: replaySpec,
      ts_compiler_bridge: tsCompilerBridge,
    });
    expect(compiled.ok).toBe(true);
    expect(compiled.status).toBe("COMPILED");
    expect(compiled.ts_replay_witness.execution_mode).toBe("CANONICAL_TS_REPLAY");
    expect(compiled.ts_replay_witness.determinism_reverified).toBe(true);
    expect(compiled.ts_replay_witness.retained_witness_units).toEqual(["ablate.remove-node-1"]);
    expect(compiled.ts_replay_witness.removed_witness_units).toEqual(["ablate.remove-lamp-1"]);
    expect(compiled.captured_test).not.toBeNull();
    assertInlineCapturedTestSchema(compiled.captured_test!);
    assertInlineCompilerResultSchema(compiled.compiler_result);

    // 2. Standalone Node CLI with --replay-spec (compiles bridge via esbuild, zero --oracle-module)
    const dir = mkdtempSync(join(tmpdir(), "psr2-n08-ts-replay-cli-"));
    try {
      const labResultPath = join(dir, "lab-result.json");
      const labAuditPath = join(dir, "lab-audit.json");
      const replaySpecPath = join(dir, "replay-spec.json");
      const outDir = join(dir, "out");
      writeFileSync(labResultPath, JSON.stringify(labBundle.lab_result), "utf8");
      writeFileSync(labAuditPath, JSON.stringify(labBundle.lab_audit_records), "utf8");
      writeFileSync(replaySpecPath, JSON.stringify(replaySpec), "utf8");

      const proc = spawnSync(
        process.execPath,
        [
          COMPILER_SCRIPT,
          "--lab-result",
          labResultPath,
          "--lab-audit",
          labAuditPath,
          "--replay-spec",
          replaySpecPath,
          "--output-dir",
          outDir,
        ],
        { encoding: "utf8", timeout: 30_000 },
      );
      expect(proc.status, proc.stderr).toBe(0);
      const cliOut = JSON.parse(proc.stdout);
      expect(cliOut.ok).toBe(true);
      expect(cliOut.ts_replay_witness.execution_mode).toBe("CANONICAL_TS_REPLAY");
      expect(cliOut.ts_replay_witness.retained_witness_units).toEqual(["ablate.remove-node-1"]);
      expect(cliOut.ts_replay_witness.removed_witness_units).toEqual(["ablate.remove-lamp-1"]);
      expect(cliOut.captured_test.digest).toBe(compiled.captured_test!.digest);
      expect(cliOut.compiler_result.digest).toBe(compiled.compiler_result.digest);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
