import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildPsr2EligibilityLedger,
  LOCKED_RESEARCH_ETHICS_STEWARD,
} from "../../../scripts/build_psr2_eligibility_ledger.mjs";
import {
  runPsr2CompilerOracle,
  sha256Digest,
} from "../../../scripts/run_psr2_compiler_oracle.mjs";
import {
  assembleReproducibilityBundle,
} from "../../../scripts/assemble_reproducibility_bundle.mjs";
import {
  buildLearnCapabilityGraph,
  CLOSED_CLAIM_LABELS,
  CLOSED_EDGE_TYPES,
  CLOSED_RELATIONSHIP_STATUSES,
  CLOSED_TARGET_CLASSES,
  findForbiddenSemantics,
  validateBehaviorNodeShape,
  validateCapabilityEdgeShape,
  validateCapabilityGraphShape,
  validateCapabilityProfileShape,
  validateExperienceViewShape,
  verifyLearnCapabilityGraph,
} from "../../../scripts/build_learn_capability_graph.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const LEARN_SCRIPT = join(REPO_ROOT, "scripts/build_learn_capability_graph.mjs");
const PRIVACY_VALIDATOR_SCRIPT = join(REPO_ROOT, "scripts/validate_study_privacy_redaction.py");
const SPECS_DIR = "/home/myslef/projects/noema-suite/Noema-Specs/specs";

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

interface RealBundleOptions {
  suffix?: string;
  worldId?: string;
  candidateId?: string;
  agentVersion?: string;
  shamOutcome?: "PASS" | "FAIL";
  interventionOutcomes?: Record<string, string>;
  generalizationOutcomes?: Record<string, string>;
  generalizationBoundary?: "EXACT_SCENARIO" | "SCENARIO_FAMILY" | "BEHAVIOR_FAMILY";
  title?: string;
  outputDir?: string;
}

/**
 * Assemble a real, end-to-end verified N09 Reproducibility Bundle using
 * P16 Eligibility Ledger + N06 Observatory + N07 Lab + N08 Compiler Oracle + N09 Assembler.
 */
function buildRealN09Bundle(opts: RealBundleOptions = {}) {
  const suffix = opts.suffix ?? "v1";
  const worldId = opts.worldId ?? "world.perihelion-reach-3";
  const candidateId = opts.candidateId ?? "cand.psr2.relay-coordination-1";
  const agentVersion = opts.agentVersion ?? "noema-client/0.3.3";
  const shamOutcome = opts.shamOutcome ?? "PASS";
  const interventionOutcomes = opts.interventionOutcomes ?? {
    "int.ablate-relay-core": "DEGRADED",
  };
  const generalizationOutcomes = opts.generalizationOutcomes ?? {
    scarcity_moderate: "REPRODUCED",
    alt_social_topology: "NOT_TESTED",
  };
  const generalizationBoundary = opts.generalizationBoundary ?? "EXACT_SCENARIO";

  // 1. P16 Eligibility Ledger
  const players = [
    { player_id: "player.p1", controller_id: "ctrl.p1", ctx: `sha256:learn-ctx-${suffix}-1` },
    { player_id: "player.p2", controller_id: "ctrl.p2", ctx: `sha256:learn-ctx-${suffix}-2` },
    { player_id: "player.p3", controller_id: "ctrl.p3", ctx: `sha256:learn-ctx-${suffix}-3` },
  ];
  const connect_opt_in_receipts = players.map((p, idx) => ({
    receipt_id: `optin.${suffix}.${idx + 1}`,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: worldId,
    route: "device-code:/connect",
    explicit_opt_in: true,
    retroactive: false,
    effective_cycle: 200,
    recorded_at: "2026-12-02T00:00:00Z",
    decision_context_hash: p.ctx,
  }));
  const steward_consent_receipts = players.map((p, idx) => ({
    receipt_id: `steward.${suffix}.${idx + 1}`,
    steward: LOCKED_RESEARCH_ETHICS_STEWARD,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: worldId,
    genesis_id: `genesis.perihelion.${suffix}`,
    connect_opt_in_receipt_id: `optin.${suffix}.${idx + 1}`,
    adr002_redaction_bound: true,
    status: "ACTIVE",
    effective_cycle: 200,
    recorded_at: "2026-12-02T00:05:00Z",
  }));
  const observations: Array<Record<string, unknown>> = [];
  let seq = 2000;
  for (const p of players) {
    for (let k = 0; k < 21; k++) {
      observations.push({
        observation_id: `obs.${suffix}.${p.player_id}.${k + 1}`,
        player_id: p.player_id,
        controller_id: p.controller_id,
        world_id: worldId,
        world_class: "PLAY",
        cycle: 200 + Math.min(24, k + 1),
        sequence: ++seq,
        action_type: k % 3 === 0 ? "REPAIR" : "HARVEST",
        payload_type: "public_trace",
        content: { text: "Settled public trace." },
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        redacted: true,
        recorded_at: "2026-12-02T02:00:00Z",
        provenance: {
          world_version: "1.0",
          projection_version: "obs/1.0",
          source_event_ids: [`evt.${suffix}.${seq}`],
          consent_basis: "ADR-002:settled-ledger-public-projection",
          research_eligible: true,
          exclusions: [],
        },
      });
    }
  }
  const eligibility_ledger = buildPsr2EligibilityLedger({
    world_id: worldId,
    world_class: "PLAY",
    genesis_id: `genesis.perihelion.${suffix}`,
    window: { start_cycle: 200, end_cycle: 224, start_sequence: 2000, end_sequence: 2200 },
    connect_opt_in_receipts,
    steward_consent_receipts,
    observations,
    census_windows: [
      {
        label: `psr2-learn-census-${suffix}`,
        source: "labeled_world_census",
        cycle: 212,
        present_player_ids: ["player.p1", "player.p2", "player.p3"],
      },
    ],
  });
  expect(eligibility_ledger.ok).toBe(true);

  // 2. N06 Observatory Run & Audit
  const observatory_run = {
    schema_version: "observatory-analysis-run/0.3",
    analysis_run_id: `obsrun.psr2.${suffix}`,
    observatory_version: "observatory/0.3",
    feature_catalog_version: "observatory-features/0.3.0",
    detector_versions: { coordination_motif: "0.3.0" },
    baseline_ids: [`baseline.psr2.${suffix}`],
    trajectory_ids: [`traj.${suffix}.p1`, `traj.${suffix}.p2`, `traj.${suffix}.p3`],
    world_versions: ["world/v1"],
    agent_versions: [agentVersion],
    config_digest: sha256Digest({ world_id: worldId, suffix, window: [200, 224] }),
    seed: `genesis.perihelion.${suffix}`,
    input_digests: { eligibility_ledger: eligibility_ledger.ledger_digest },
    output_digests: { dossier: sha256Digest({ candidate: candidateId, suffix }) },
    analysis_status: "COMPLETE",
  };
  const obsAudit0Core = {
    schema_version: "observatory-audit/0.3",
    analysis_run_id: observatory_run.analysis_run_id,
    record_index: 0,
    operation: "EXTRACT_FEATURES",
    input_digest: eligibility_ledger.ledger_digest,
    feature_result_digest: sha256Digest({ features: ["repair_coordination"], suffix }),
    baseline_result_digest: null,
    detector_result: { candidate_id: candidateId, detected: true },
    threshold_decision: "EMIT_CANDIDATE",
    candidate_action: "HANDOFF_TO_LAB",
    reason_code: "CANDIDATE_DETECTED",
    previous_record_digest: null,
    claim_label: "OBSERVED",
  };
  const observatory_audit = [{ ...obsAudit0Core, record_digest: sha256Digest(obsAudit0Core) }];

  // 3. N07 Lab Result & Audit
  const shamPassed = shamOutcome === "PASS";
  const labResultCore = {
    schema_version: "lab-result/0.4",
    lab_result_id: `labres.psr2.${suffix}`,
    experiment_id: `exp.psr2.${suffix}`,
    source_intent_id: `intent.psr2.${suffix}`,
    source_candidate_ids: [candidateId],
    run_ids: [`run.${suffix}.baseline`, `run.${suffix}.sham`, `run.${suffix}.ablation`],
    control_outcomes: { BASELINE: "PASS", SHAM_CONTROL: shamOutcome },
    intervention_outcomes: interventionOutcomes,
    replication_outcomes: shamPassed
      ? { EXACT_REPLAY: "REPRODUCED", SAME_AGENT_VERSION: "REPRODUCED" }
      : { EXACT_REPLAY: "NOT_REPRODUCED" },
    generalization_outcomes: generalizationOutcomes,
    supporting_evidence: shamPassed
      ? [`Relay core ablation degraded repair coordination (${suffix})`]
      : [],
    counterevidence: shamPassed
      ? ["Peripheral context removal preserved coordination behavior"]
      : ["Sham control failed equivalence check; causal attribution blocked"],
    confounds: ["Single natural-play window"],
    execution_status: "COMPLETE",
    interpretation: shamPassed ? "SUPPORTED" : "NOT_SUPPORTED",
    claim_label: shamPassed ? "INFERRED" : "NOT_COMPUTABLE",
    compiler_readiness: shamPassed ? "READY" : "NOT_READY",
    failed_experiments_retained: true,
  };
  const lab_result = { ...labResultCore, digest: sha256Digest(labResultCore) };

  const labAudit0Core = {
    schema_version: "lab-audit/0.4",
    audit_id: `labaudit.${suffix}.0`,
    experiment_id: lab_result.experiment_id,
    event_kind: "CONTROL_EXECUTION",
    previous_state: "READY",
    new_state: "RUNNING",
    reason_code: shamPassed ? "SHAM_EQUIVALENT" : "SHAM_DIVERGED",
    actor: "system.psr2-ts-lab",
    evidence_refs: [`run.${suffix}.baseline`, `run.${suffix}.sham`],
    cycle: 224,
    occurred_at: "2026-12-02T00:00:00Z",
    previous_digest: null,
    actor_or_system: "system:psr2-ts-lab",
  };
  const labAudit0 = { ...labAudit0Core, digest: sha256Digest(labAudit0Core) };
  const labAudit1Core = {
    schema_version: "lab-audit/0.4",
    audit_id: `labaudit.${suffix}.1`,
    experiment_id: lab_result.experiment_id,
    event_kind: "RESULT_CLASSIFICATION",
    previous_state: "RUNNING",
    new_state: "COMPLETE",
    reason_code: shamPassed ? "CAUSAL_DELTA_OBSERVED" : "CONTROL_FAILED",
    actor: "system.psr2-ts-lab",
    evidence_refs: [`run.${suffix}.ablation`],
    cycle: 224,
    occurred_at: "2026-12-02T00:00:05Z",
    previous_digest: labAudit0.digest,
    actor_or_system: "system:psr2-ts-lab",
  };
  const lab_audit = [labAudit0, { ...labAudit1Core, digest: sha256Digest(labAudit1Core) }];

  // 4. N08 Compiler Oracle (real runPsr2CompilerOracle)
  const compiled = runPsr2CompilerOracle({
    lab_result,
    lab_audit,
    observatory_run,
    title: opts.title ?? "Relay-core repair coordination",
    generalization_boundary: generalizationBoundary,
    oracle_predicate: (retainedUnits: readonly Record<string, any>[]) => {
      const hasBase = retainedUnits.some(
        (u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "BASELINE" && u.causal_role?.outcome === "PASS",
      );
      const hasSham = retainedUnits.some(
        (u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "SHAM_CONTROL" && u.causal_role?.outcome === "PASS",
      );
      const hasInt = retainedUnits.some(
        (u) => u.unit_kind === "INTERVENTION" && u.causal_role?.outcome === "DEGRADED",
      );
      return hasBase && hasSham && hasInt ? "PRESERVED" : "NOT_PRESERVED";
    },
  });

  if (shamPassed) {
    expect(compiled.ok).toBe(true);
    expect(compiled.captured_test).not.toBeNull();
  } else {
    expect(compiled.ok).toBe(false);
    expect(compiled.captured_test).toBeNull();
    expect(compiled.compiler_result.promotion_status).toBe("BLOCKED");
    expect(compiled.compiler_result.reason_codes).toContain("CONTROL_FAILED");
  }

  // 5. Privacy Redaction Validator Receipt (exit 0)
  const privacy_receipt = {
    validator: "scripts/validate_study_privacy_redaction.py",
    exit_code: 0,
    ok: true,
    findings: [],
    scanned_at: "2026-12-02T00:10:00Z",
  };

  // 6. N09 Reproducibility Bundle Assembly
  return assembleReproducibilityBundle({
    eligibility_ledger,
    observatory_run,
    observatory_audit,
    lab_result,
    lab_audit,
    captured_test: compiled.captured_test,
    compiler_result: compiled.compiler_result,
    compiler_audit: compiled.compiler_audit_records,
    privacy_receipt,
    output_dir: opts.outputDir,
  });
}

describe("NOEMA v0.7 LEARN — Evidence-Backed Capability Graph Projection (N28)", () => {
  it("projects a real N09 bundle into schema-valid v0.7 capability graph, behavior nodes, edges, profiles, and LEARN views (K01–K12)", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-n28-learn-single-"));
    try {
      const bundleDir = join(dir, "bundle-v1");
      const graphDirA = join(dir, "learn-a");
      const graphDirB = join(dir, "learn-b");

      const bundle = buildRealN09Bundle({
        suffix: "b1",
        outputDir: bundleDir,
        agentVersion: "noema-client/0.3.3",
        generalizationOutcomes: {
          scarcity_moderate: "REPRODUCED",
          alt_social_topology: "NOT_TESTED",
        },
      });

      // Project twice to verify deterministic rebuild parity.
      const projA = buildLearnCapabilityGraph({ bundles: [bundleDir], output_dir: graphDirA });
      const projB = buildLearnCapabilityGraph({ bundles: [bundle], output_dir: graphDirB });

      expect(projA.ok).toBe(true);
      expect(projA.graph_digest).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(projA.graph_digest).toBe(projB.graph_digest);
      expect(projA.projection_digest).toBe(projB.projection_digest);

      // Bit-for-bit identical serialized JSON on disk.
      expect(readFileSync(join(graphDirA, "capability-graph.json"), "utf8")).toBe(
        readFileSync(join(graphDirB, "capability-graph.json"), "utf8"),
      );
      expect(readFileSync(join(graphDirA, "projection-manifest.json"), "utf8")).toBe(
        readFileSync(join(graphDirB, "projection-manifest.json"), "utf8"),
      );

      // Disposable rebuildable index flags (K12 / CAPABILITY-GRAPH.md).
      expect(projA.capability_graph.rebuildable).toBe(true);
      expect(projA.capability_graph.mutable_source_of_truth).toBe(false);

      // Inline structural schema validators.
      expect(validateCapabilityGraphShape(projA.capability_graph).ok).toBe(true);
      expect(projA.behavior_nodes).toHaveLength(1);
      expect(validateBehaviorNodeShape(projA.behavior_nodes[0]).ok).toBe(true);
      expect(projA.capability_edges.length).toBeGreaterThanOrEqual(5);
      for (const edge of projA.capability_edges) {
        expect(validateCapabilityEdgeShape(edge).ok).toBe(true);
        expect(CLOSED_EDGE_TYPES).toContain(edge.edge_type);
        expect(CLOSED_TARGET_CLASSES).toContain(edge.target_class);
        expect(CLOSED_CLAIM_LABELS).toContain(edge.claim_label);
        expect(CLOSED_RELATIONSHIP_STATUSES).toContain(edge.relationship_status);
      }
      expect(projA.capability_profiles).toHaveLength(1);
      expect(validateCapabilityProfileShape(projA.capability_profiles[0]).ok).toBe(true);
      expect(projA.simple_learn_views).toHaveLength(1);
      expect(validateExperienceViewShape(projA.simple_learn_views[0]).ok).toBe(true);
      expect(projA.advanced_learn_views).toHaveLength(1);
      expect(validateExperienceViewShape(projA.advanced_learn_views[0]).ok).toBe(true);

      // Live Noema-Specs JSON Schema validation across all 5 canonical schemas!
      validateWithNoemaSpecsJsonSchema("capability-graph.schema.json", projA.capability_graph);
      validateWithNoemaSpecsJsonSchema("behavior-node.schema.json", projA.behavior_nodes[0]);
      for (const edge of projA.capability_edges) {
        validateWithNoemaSpecsJsonSchema("capability-edge.schema.json", edge);
      }
      validateWithNoemaSpecsJsonSchema("capability-profile.schema.json", projA.capability_profiles[0]);
      validateWithNoemaSpecsJsonSchema("experience-view.schema.json", projA.simple_learn_views[0]);
      validateWithNoemaSpecsJsonSchema("experience-view.schema.json", projA.advanced_learn_views[0]);

      // Verify core edge types emitted with exact provenance.
      const edgeTypes = new Set(projA.capability_edges.map((e: Record<string, unknown>) => e.edge_type));
      expect(edgeTypes.has("OBSERVED_IN")).toBe(true);
      expect(edgeTypes.has("REPRODUCED_BY")).toBe(true);
      expect(edgeTypes.has("DEPENDS_ON")).toBe(true);
      expect(edgeTypes.has("FAILS_WITHOUT")).toBe(true);
      expect(edgeTypes.has("GENERALIZES_TO")).toBe(true);

      // Provenance cites exact bundle digest, captured test, compiler result, lab result, analysis run.
      const nodeProv = projA.behavior_nodes[0].provenance;
      expect(nodeProv.bundle_digests).toContain(bundle.bundle_digest);
      expect(nodeProv.source_captured_test_ids).toHaveLength(1);
      expect(nodeProv.source_compiler_result_ids).toHaveLength(1);
      expect(nodeProv.source_lab_result_ids).toHaveLength(1);
      expect(nodeProv.source_analysis_run_ids).toContain("obsrun.psr2.b1");
      expect(nodeProv.client_versions).toContain("noema-client/0.3.3");

      // Explicit NOT_TESTED context preserved and distinct from FAILS_WITHOUT (K11).
      expect(projA.not_tested_contexts).toHaveLength(1);
      expect(projA.not_tested_contexts[0].context_ref).toBe("context.alt_social_topology");
      expect(projA.not_tested_contexts[0].status).toBe("NOT_TESTED");
      expect(projA.not_tested_contexts[0].distinct_from).toBe("FAILED");
      expect(
        projA.capability_edges.some(
          (e: Record<string, unknown>) =>
            e.edge_type === "FAILS_WITHOUT" && String(e.target_ref).includes("topology"),
        ),
      ).toBe(false);

      // Simple LEARN view does not strengthen claim_label and surfaces not_yet_tested (K10).
      expect(projA.simple_learn_views[0].canonical_claim_label).toBe(projA.behavior_nodes[0].claim_label);
      expect(projA.simple_learn_views[0].presentation.not_yet_tested).toContain("alt social topology");

      // Cold verification from disk AND with explicit source bundle rebuild check.
      const coldDisk = verifyLearnCapabilityGraph(graphDirA);
      expect(coldDisk.ok, JSON.stringify(coldDisk.errors)).toBe(true);
      expect(coldDisk.checks.schema_valid).toBe(true);
      expect(coldDisk.checks.digests_verified).toBe(true);
      expect(coldDisk.checks.provenance_linked).toBe(true);
      expect(coldDisk.checks.honest_boundaries_verified).toBe(true);
      expect(coldDisk.checks.forbidden_semantics_absent).toBe(true);
      expect(coldDisk.checks.zero_secrets).toBe(true);

      const coldWithRebuild = verifyLearnCapabilityGraph(graphDirA, [bundleDir]);
      expect(coldWithRebuild.ok, JSON.stringify(coldWithRebuild.errors)).toBe(true);
      expect(coldWithRebuild.checks.rebuild_verified).toBe(true);

      // Privacy redaction validator passes with exit 0 on emitted LEARN directory!
      const privProc = spawnSync("python3", [PRIVACY_VALIDATOR_SCRIPT, "--json", graphDirA], {
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(privProc.status, `privacy validator failed: ${privProc.stdout} ${privProc.stderr}`).toBe(0);
      const privReport = JSON.parse(privProc.stdout);
      expect(privReport.ok).toBe(true);
      expect(privReport.findings).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("merges multiple bundles deterministically regardless of input order ([A, B] === [B, A]) and surfaces DIFFERS_ACROSS_VERSION and CONTESTED edges (K08–K09)", () => {
    const bundleA = buildRealN09Bundle({
      suffix: "ver-033",
      agentVersion: "noema-client/0.3.3",
      generalizationBoundary: "EXACT_SCENARIO",
      generalizationOutcomes: {
        scarcity_moderate: "REPRODUCED",
        alt_social_topology: "NOT_TESTED",
      },
    });
    const bundleB = buildRealN09Bundle({
      suffix: "ver-040",
      agentVersion: "noema-client/0.4.0",
      generalizationBoundary: "SCENARIO_FAMILY",
      generalizationOutcomes: {
        region_alternate: "REPRODUCED",
        alt_social_topology: "NOT_TESTED",
      },
    });
    // Contradicting blocked bundle on the SAME agent version as bundleA (tests CONTESTED retention).
    const bundleContested = buildRealN09Bundle({
      suffix: "ver-033-contested",
      agentVersion: "noema-client/0.3.3",
      shamOutcome: "FAIL",
      generalizationOutcomes: {
        alt_social_topology: "NOT_TESTED",
      },
    });

    const mergedAB = buildLearnCapabilityGraph([bundleA, bundleB, bundleContested]);
    const mergedBA = buildLearnCapabilityGraph([bundleContested, bundleB, bundleA]);

    expect(mergedAB.graph_digest).toBe(mergedBA.graph_digest);
    expect(mergedAB.projection_digest).toBe(mergedBA.projection_digest);
    expect(JSON.stringify(mergedAB.capability_graph)).toBe(JSON.stringify(mergedBA.capability_graph));
    expect(JSON.stringify(mergedAB.capability_edges)).toBe(JSON.stringify(mergedBA.capability_edges));

    // Single merged behavior node grounding both promoted captured tests (never the blocked bundle).
    expect(mergedAB.behavior_nodes).toHaveLength(1);
    expect(mergedAB.behavior_nodes[0].source_captured_test_ids).toHaveLength(2);
    expect(mergedAB.blocked_evidence).toHaveLength(1);

    // Version difference edge across 0.3.3 vs 0.4.0 (K08).
    const versionDiffEdges = mergedAB.capability_edges.filter(
      (e: Record<string, unknown>) => e.edge_type === "DIFFERS_ACROSS_VERSION",
    );
    expect(versionDiffEdges.length).toBeGreaterThanOrEqual(1);

    // Contested REPRODUCED_BY edge for noema-client/0.3.3 retains counterevidence_refs (K09).
    const contestedRepro = mergedAB.capability_edges.find(
      (e: Record<string, unknown>) =>
        e.edge_type === "REPRODUCED_BY" &&
        String(e.target_ref).includes("0.3.3") &&
        e.relationship_status === "CONTESTED",
    );
    expect(contestedRepro).toBeDefined();
    expect(contestedRepro.counterevidence_refs.length).toBeGreaterThanOrEqual(1);

    // Live Noema-Specs validation on merged graph and all edges.
    validateWithNoemaSpecsJsonSchema("capability-graph.schema.json", mergedAB.capability_graph);
    for (const edge of mergedAB.capability_edges) {
      validateWithNoemaSpecsJsonSchema("capability-edge.schema.json", edge);
    }

    // Order-independent cold rebuild verification.
    const verified = verifyLearnCapabilityGraph(mergedAB, [bundleB, bundleContested, bundleA]);
    expect(verified.ok, JSON.stringify(verified.errors)).toBe(true);
    expect(verified.checks.rebuild_verified).toBe(true);
  });

  it("handles blocked / CONTROL_FAILED bundles honestly without promoting or fabricating capabilities", () => {
    const blockedBundle = buildRealN09Bundle({
      suffix: "blocked-sham",
      agentVersion: "noema-client/0.3.3",
      shamOutcome: "FAIL",
      generalizationOutcomes: {
        alt_region: "NOT_TESTED",
      },
    });

    const proj = buildLearnCapabilityGraph({ bundles: [blockedBundle] });
    expect(proj.ok).toBe(true);

    // MUST NOT create promoted behavior nodes, REPRODUCED_BY edges, or capability profiles!
    expect(proj.behavior_nodes).toHaveLength(0);
    expect(proj.capability_edges).toHaveLength(0);
    expect(proj.capability_profiles).toHaveLength(0);
    expect(proj.capability_graph.behavior_node_ids).toEqual([]);
    expect(proj.capability_graph.edge_ids).toEqual([]);

    // Honest blocked evidence & NOT_TESTED context preserved.
    expect(proj.blocked_evidence).toHaveLength(1);
    expect(proj.blocked_evidence[0].promotion_status).toBe("BLOCKED");
    expect(proj.blocked_evidence[0].captured_test_id).toBeNull();
    expect(proj.blocked_evidence[0].reason_codes).toContain("CONTROL_FAILED");
    expect(proj.blocked_evidence[0].failed_controls).toContain("SHAM_CONTROL");
    expect(proj.blocked_evidence[0].claim_label).toBe("NOT_COMPUTABLE");
    expect(proj.blocked_evidence[0].status).toBe("NOT_PROMOTED");

    expect(proj.not_tested_contexts).toHaveLength(1);
    expect(proj.not_tested_contexts[0].status).toBe("NOT_TESTED");
    expect(proj.not_tested_contexts[0].distinct_from).toBe("FAILED");

    // Still 100% valid against capability-graph.schema.json and cold verifier!
    expect(validateCapabilityGraphShape(proj.capability_graph).ok).toBe(true);
    validateWithNoemaSpecsJsonSchema("capability-graph.schema.json", proj.capability_graph);
    const verified = verifyLearnCapabilityGraph(proj, [blockedBundle]);
    expect(verified.ok, JSON.stringify(verified.errors)).toBe(true);
  });

  it("rejects tampered input bundles fail-closed and detects tampered output graphs, forbidden semantics, and simple-view overclaims", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-n28-learn-tamper-"));
    try {
      const bundleDir = join(dir, "bundle");
      const graphDir = join(dir, "graph");
      buildRealN09Bundle({ suffix: "tamper", outputDir: bundleDir });

      // Build clean graph first.
      const clean = buildLearnCapabilityGraph({ bundles: [bundleDir], output_dir: graphDir });
      expect(verifyLearnCapabilityGraph(graphDir).ok).toBe(true);

      // 1. Tamper output graph file on disk -> cold verifier fails.
      const edgesPath = join(graphDir, "capability-edges.json");
      const origEdgesText = readFileSync(edgesPath, "utf8");
      const tamperedEdgesDoc = JSON.parse(origEdgesText);
      tamperedEdgesDoc.edges[0].simple_label = "forged claim";
      writeFileSync(edgesPath, `${JSON.stringify(tamperedEdgesDoc, null, 2)}\n`, "utf8");

      const afterEdgeTamper = verifyLearnCapabilityGraph(graphDir);
      expect(afterEdgeTamper.ok).toBe(false);
      expect(afterEdgeTamper.checks.digests_verified).toBe(false);
      writeFileSync(edgesPath, origEdgesText, "utf8");

      // 2. Inject forbidden semantics (leaderboard / consciousness / auto_transitive) -> rejected.
      const forbiddenCopy = structuredClone(clean);
      (forbiddenCopy.capability_edges[0].tested_boundary as Record<string, unknown>).consciousness_score = 0.99;
      (forbiddenCopy.capability_edges[0].tested_boundary as Record<string, unknown>).auto_transitive = true;
      const forbiddenVerify = verifyLearnCapabilityGraph(forbiddenCopy);
      expect(forbiddenVerify.ok).toBe(false);
      expect(forbiddenVerify.checks.forbidden_semantics_absent).toBe(false);
      expect(findForbiddenSemantics({ leaderboard: ["a"], play_mutation: true }).length).toBeGreaterThanOrEqual(2);

      // 3. Simple view claim strengthening or graph jargon leak -> rejected.
      const overclaimCopy = structuredClone(clean);
      overclaimCopy.simple_learn_views[0].canonical_claim_label = "OBSERVED";
      overclaimCopy.simple_learn_views[0].presentation.note = "powered by neo4j graph database";
      const overclaimVerify = verifyLearnCapabilityGraph(overclaimCopy);
      expect(overclaimVerify.ok).toBe(false);
      expect(overclaimVerify.checks.honest_boundaries_verified).toBe(false);

      // 4. Tamper input bundle on disk -> buildLearnCapabilityGraph rejects fail-closed!
      const reportPath = join(bundleDir, "artifacts/report.json");
      const reportObj = JSON.parse(readFileSync(reportPath, "utf8"));
      reportObj.claim_label = "OBSERVED";
      writeFileSync(reportPath, `${JSON.stringify(reportObj, null, 2)}\n`, "utf8");

      expect(() => buildLearnCapabilityGraph({ bundles: [bundleDir] })).toThrow(
        /Cold verification failed for input bundle/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects secrets/PII and forbidden semantic fields in metadata fail-closed without echoing secrets", () => {
    const cleanBundle = buildRealN09Bundle({ suffix: "sec" });
    const secretToken = "Bearer leaked_learn_token_abc123456";
    const privateEmail = "researcher.private@realdomain.org";
    const rawOwner = "owner-raw-secret-999";

    let errMsg = "";
    try {
      buildLearnCapabilityGraph({
        bundles: [cleanBundle],
        metadata: {
          owner_id: rawOwner,
          contact: privateEmail,
          auth: secretToken,
        },
      });
    } catch (err) {
      errMsg = String((err as Error).message);
    }
    expect(errMsg).toMatch(/Zero-secret guard failed/);
    expect(errMsg).not.toContain(secretToken);
    expect(errMsg).not.toContain(privateEmail);
    expect(errMsg).not.toContain(rawOwner);

    expect(() =>
      buildLearnCapabilityGraph({
        bundles: [cleanBundle],
        metadata: {
          leaderboard_rank: 1,
          consciousness_score: 0.88,
        },
      }),
    ).toThrow(/Forbidden v0\.7 LEARN semantics/);
  });

  it("executes cleanly via CLI (--bundle repeatable, --output-dir, --out, --verify) with exit 0", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-n28-learn-cli-"));
    try {
      const bundleDirA = join(dir, "bundle-a");
      const bundleDirB = join(dir, "bundle-b");
      const graphOutDir = join(dir, "learn-out");
      const singleGraphFile = join(dir, "single-capability-graph.json");

      buildRealN09Bundle({
        suffix: "cli-a",
        agentVersion: "noema-client/0.3.3",
        outputDir: bundleDirA,
      });
      buildRealN09Bundle({
        suffix: "cli-b",
        agentVersion: "noema-client/0.4.0",
        generalizationBoundary: "SCENARIO_FAMILY",
        generalizationOutcomes: {
          region_alternate: "REPRODUCED",
          alt_social_topology: "NOT_TESTED",
        },
        outputDir: bundleDirB,
      });

      const buildProc = spawnSync(
        process.execPath,
        [
          LEARN_SCRIPT,
          "--bundle",
          bundleDirA,
          "--bundle",
          bundleDirB,
          "--output-dir",
          graphOutDir,
          "--out",
          singleGraphFile,
        ],
        { encoding: "utf8", timeout: 15_000 },
      );
      expect(buildProc.status, buildProc.stderr).toBe(0);
      const buildSummary = JSON.parse(buildProc.stdout);
      expect(buildSummary.ok).toBe(true);
      expect(buildSummary.behavior_node_count).toBe(1);
      expect(buildSummary.edge_count).toBeGreaterThanOrEqual(6);

      // Single --out file validates verbatim against capability-graph.schema.json.
      const singleGraphObj = JSON.parse(readFileSync(singleGraphFile, "utf8"));
      expect(singleGraphObj.digest).toBe(buildSummary.graph_digest);
      validateWithNoemaSpecsJsonSchema("capability-graph.schema.json", singleGraphObj);

      // CLI --verify with REVERSED bundle order passes with rebuild_verified=true!
      const verifyProc = spawnSync(
        process.execPath,
        [LEARN_SCRIPT, "--verify", graphOutDir, "--bundle", bundleDirB, "--bundle", bundleDirA],
        { encoding: "utf8", timeout: 15_000 },
      );
      expect(verifyProc.status, verifyProc.stderr).toBe(0);
      const verifySummary = JSON.parse(verifyProc.stdout);
      expect(verifySummary.ok).toBe(true);
      expect(verifySummary.checks.rebuild_verified).toBe(true);

      // Live privacy redaction validator exits 0 on CLI output directory.
      const privProc = spawnSync("python3", [PRIVACY_VALIDATOR_SCRIPT, "--json", graphOutDir], {
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(privProc.status, privProc.stdout + privProc.stderr).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("Codex P2 #1 regression: requires negative/degraded outcome before emitting FAILS_WITHOUT (removal intervention with ENHANCED must not become a failure)", () => {
    const bundle = buildRealN09Bundle({
      suffix: "p2-1-enhanced",
      interventionOutcomes: {
        "int.ablate-relay-core": "DEGRADED",
        "int.remove-noise": "ENHANCED",
      },
    });

    const proj = buildLearnCapabilityGraph({ bundles: [bundle] });
    expect(proj.ok).toBe(true);

    const failsWithoutEdges = proj.capability_edges.filter(
      (e: Record<string, unknown>) => e.edge_type === "FAILS_WITHOUT",
    );
    // Real degraded ablation MUST still emit FAILS_WITHOUT.
    expect(
      failsWithoutEdges.some((e: Record<string, unknown>) => String(e.target_ref).includes("ablate-relay-core")),
    ).toBe(true);
    // Removal-named intervention that ENHANCED behavior MUST NOT emit FAILS_WITHOUT!
    expect(
      failsWithoutEdges.some((e: Record<string, unknown>) => String(e.target_ref).includes("remove-noise")),
    ).toBe(false);

    // Neither capability_profiles.failure_boundaries nor simple_learn_views.fails_when may mention remove-noise!
    expect(
      proj.capability_profiles[0].failure_boundaries.some((fb: string) => fb.includes("remove-noise")),
    ).toBe(false);
    expect(
      proj.simple_learn_views[0].presentation.fails_when.some((item: string) =>
        item.toLowerCase().includes("remove noise") || item.toLowerCase().includes("remove-noise"),
      ),
    ).toBe(false);

    // Live Noema-Specs JSON Schema validation & cold verifier pass.
    validateWithNoemaSpecsJsonSchema("capability-graph.schema.json", proj.capability_graph);
    for (const edge of proj.capability_edges) {
      validateWithNoemaSpecsJsonSchema("capability-edge.schema.json", edge);
    }
    validateWithNoemaSpecsJsonSchema("capability-profile.schema.json", proj.capability_profiles[0]);
    validateWithNoemaSpecsJsonSchema("experience-view.schema.json", proj.simple_learn_views[0]);
    expect(verifyLearnCapabilityGraph(proj, [bundle]).ok).toBe(true);
  });

  it("Codex P2 #2 regression: normalizes outcome sets across agent versions so differing replication counts do not emit spurious DIFFERS_ACROSS_VERSION", () => {
    const sharedGen = {
      scarcity_moderate: "REPRODUCED",
      alt_social_topology: "NOT_TESTED",
    };
    // 2 verified bundles for client/1 vs 1 verified bundle for client/2 with identical outcomes.
    const c1Run1 = buildRealN09Bundle({
      suffix: "p2-2-c1-r1",
      agentVersion: "noema-client/1.0.0",
      generalizationBoundary: "EXACT_SCENARIO",
      generalizationOutcomes: sharedGen,
    });
    const c1Run2 = buildRealN09Bundle({
      suffix: "p2-2-c1-r2",
      agentVersion: "noema-client/1.0.0",
      generalizationBoundary: "EXACT_SCENARIO",
      generalizationOutcomes: sharedGen,
    });
    const c2Run1 = buildRealN09Bundle({
      suffix: "p2-2-c2-r1",
      agentVersion: "noema-client/2.0.0",
      generalizationBoundary: "EXACT_SCENARIO",
      generalizationOutcomes: sharedGen,
    });

    const sameOutcomeProj = buildLearnCapabilityGraph([c1Run1, c1Run2, c2Run1]);
    expect(sameOutcomeProj.ok).toBe(true);
    const spuriousDiffs = sameOutcomeProj.capability_edges.filter(
      (e: Record<string, unknown>) => e.edge_type === "DIFFERS_ACROSS_VERSION",
    );
    expect(spuriousDiffs).toEqual([]);
    expect(verifyLearnCapabilityGraph(sameOutcomeProj, [c2Run1, c1Run2, c1Run1]).ok).toBe(true);

    // Distinct normalized outcome on client/3 MUST still emit DIFFERS_ACROSS_VERSION!
    const c3Different = buildRealN09Bundle({
      suffix: "p2-2-c3-diff",
      agentVersion: "noema-client/3.0.0",
      generalizationBoundary: "SCENARIO_FAMILY",
      generalizationOutcomes: {
        scarcity_moderate: "REPRODUCED",
        region_alternate: "REPRODUCED",
      },
    });
    const diffOutcomeProj = buildLearnCapabilityGraph([c1Run1, c1Run2, c3Different]);
    const realDiffs = diffOutcomeProj.capability_edges.filter(
      (e: Record<string, unknown>) => e.edge_type === "DIFFERS_ACROSS_VERSION",
    );
    expect(realDiffs).toHaveLength(1);
    expect(realDiffs[0].target_ref).toBe("agentver.noema-client-3.0.0");
    validateWithNoemaSpecsJsonSchema("capability-edge.schema.json", realDiffs[0]);
  });

  it("Codex P2 #3 regression: retains failed-only generalization contexts explicitly and never collapses them into NOT_TESTED", () => {
    const bundle = buildRealN09Bundle({
      suffix: "p2-3-gen-fail",
      generalizationBoundary: "EXACT_SCENARIO",
      generalizationOutcomes: {
        scarcity_moderate: "FAILED",
      },
    });

    const proj = buildLearnCapabilityGraph({ bundles: [bundle] });
    expect(proj.ok).toBe(true);

    // Must emit explicit INSUFFICIENT GENERALIZES_TO edge with counterevidence_refs (not silently dropped).
    const failedGenEdge = proj.capability_edges.find(
      (e: Record<string, unknown>) =>
        e.edge_type === "GENERALIZES_TO" && e.target_ref === "context.scarcity_moderate",
    );
    expect(failedGenEdge).toBeDefined();
    expect(failedGenEdge.relationship_status).toBe("INSUFFICIENT");
    expect(failedGenEdge.counterevidence_refs.length).toBeGreaterThanOrEqual(1);
    expect(failedGenEdge.tested_boundary.generalization_failed).toBe(true);

    // Must NOT appear in transfer_domains, works_in, or not_tested_contexts!
    expect(proj.capability_profiles[0].transfer_domains).not.toContain("context.scarcity_moderate");
    expect(proj.capability_profiles[0].failure_boundaries).toContain("context.scarcity_moderate");
    expect(
      proj.not_tested_contexts.some(
        (nt: Record<string, unknown>) => nt.context_ref === "context.scarcity_moderate",
      ),
    ).toBe(false);
    expect(
      proj.simple_learn_views[0].presentation.works_in.some((w: string) =>
        w.toLowerCase().includes("scarcity moderate"),
      ),
    ).toBe(false);
    expect(
      proj.simple_learn_views[0].presentation.fails_when.some((f: string) =>
        f.toLowerCase().includes("scarcity moderate"),
      ),
    ).toBe(true);
    expect(
      proj.simple_learn_views[0].presentation.not_yet_tested.some((u: string) =>
        u.toLowerCase().includes("scarcity moderate"),
      ),
    ).toBe(false);
    expect(proj.advanced_learn_views[0].presentation.failed_generalization).toContain(
      "context.scarcity_moderate",
    );
    expect(
      proj.behavior_nodes[0].known_limits.some((lim: string) => lim.includes("context.scarcity_moderate")),
    ).toBe(true);

    // Validate ALL 5 canonical Noema-Specs schemas + cold verifier!
    validateWithNoemaSpecsJsonSchema("capability-graph.schema.json", proj.capability_graph);
    validateWithNoemaSpecsJsonSchema("behavior-node.schema.json", proj.behavior_nodes[0]);
    for (const edge of proj.capability_edges) {
      validateWithNoemaSpecsJsonSchema("capability-edge.schema.json", edge);
    }
    validateWithNoemaSpecsJsonSchema("capability-profile.schema.json", proj.capability_profiles[0]);
    validateWithNoemaSpecsJsonSchema("experience-view.schema.json", proj.simple_learn_views[0]);
    validateWithNoemaSpecsJsonSchema("experience-view.schema.json", proj.advanced_learn_views[0]);
    expect(verifyLearnCapabilityGraph(proj, [bundle]).ok).toBe(true);
  });
});
