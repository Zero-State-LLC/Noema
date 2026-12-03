/**
 * PSR-2 Canonical TypeScript Compiler Oracle Replay Bridge (ADR-014 / M6).
 *
 * Bridges `scripts/run_psr2_compiler_oracle.mjs` directly to the authoritative
 * Hosted TypeScript World Engine in `research-lab.ts` (`minimizeBehavioralWitness`,
 * `runCounterfactualTrial`, `createResearchCheckpoint`, `resumeFromCheckpoint`,
 * `applyWorldCommand`).
 *
 * Every witness candidate subset and minimality claim is verified empirically by
 * replaying the real `WorldRuntime` checkpoint and controllers with zero mutation
 * of caller state, independent determinism re-verification, and fail-closed
 * recursive zero-secret guards.
 */

import { enrichEntity } from "./actions";
import { canonicalStateMaterial } from "./canonical-state";
import { stableStringify } from "./genesis";
import {
  assertSafeLabFilename,
  assertZeroSecretsInLab,
  sha256Digest,
  type LabControllerInput,
  type SerializedLabController,
} from "./psr2-ts-lab-runner";
import {
  createResearchCheckpoint,
  createScriptedController,
  minimizeBehavioralWitness,
  runCounterfactualTrial,
  type CheckpointInput,
  type LabArmResult,
  type LabController,
  type LabIntervention,
  type LabTrajectoryMetrics,
  type ResearchCheckpoint,
  type WitnessCandidate,
  type WitnessCandidateInput,
  type WitnessMinimizationTraceEntry,
} from "./research-lab";
import type { Checkpoint } from "./types";
import { resumeFromCheckpoint, type ApplyWorldCommandOptions, type WorldRuntime } from "./world-actions";

export interface DeclarativeBehaviorPredicateSpec {
  require_state_divergence_from_baseline?: boolean;
  min_resource_transfers?: number;
  max_resource_transfers?: number;
  min_repairs?: number;
  max_repairs?: number;
  min_failed_actions?: number;
  max_failed_actions?: number;
  min_succeeded_actions?: number;
  max_succeeded_actions?: number;
  min_event_count?: number;
  max_event_count?: number;
  min_agreements_formed?: number;
  min_agreements_fulfilled?: number;
  min_agreements_broken?: number;
  diverged_metrics?: Array<keyof LabTrajectoryMetrics>;
}

export type CanonicalReplayBehaviorPredicate =
  | ((arm: LabArmResult, baseline: LabArmResult) => boolean)
  | DeclarativeBehaviorPredicateSpec;

export interface CanonicalTsReplaySpec {
  checkpoint?: CheckpointInput;
  world_state?: WorldRuntime;
  controllers: LabControllerInput[];
  interventions?: LabIntervention[];
  witness_candidates?: WitnessCandidateInput[];
  steps?: number;
  base_now_ms?: number;
  admission?: ApplyWorldCommandOptions["admission"];
  max_oracle_calls?: number;
  behavior_predicate?: CanonicalReplayBehaviorPredicate;
  source_filenames?: string[];
}

export interface CanonicalTsReplayWitness {
  execution_mode: "CANONICAL_TS_REPLAY";
  production_mutated: false;
  status: "COMPILED" | "BUDGET_EXHAUSTED" | "INVALID_EVIDENCE";
  minimality_status: "ONE_MINIMAL" | "PARTIALLY_MINIMIZED" | "NOT_MINIMIZED";
  world_id: string;
  source_cycle: number;
  source_sequence: number;
  source_state_digest: string;
  steps: number;
  baseline_state_digest: string;
  baseline_event_chain_digest: string | null;
  sham_state_digest: string;
  sham_equivalent: boolean;
  minimal_witness_state_digest: string | null;
  minimal_witness_event_chain_digest: string | null;
  retained_witness_units: string[];
  removed_witness_units: string[];
  all_witness_units: string[];
  oracle_calls: number;
  cache_hits: number;
  determinism_reverified: boolean;
  baseline_metrics: LabTrajectoryMetrics;
  minimal_witness_metrics: LabTrajectoryMetrics | null;
  trace: WitnessMinimizationTraceEntry[];
  subset_verdicts: Record<string, "PRESERVED" | "NOT_PRESERVED">;
  witness_digest: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hydrateWorldEntities(world: WorldRuntime): WorldRuntime {
  const cloned = structuredClone(world);
  if (isPlainObject(cloned.rooms)) {
    for (const room of Object.values(cloned.rooms)) {
      if (!room || !Array.isArray(room.entities)) continue;
      room.entities = room.entities.map((ent) => {
        if (ent && typeof ent === "object" && !("affordances" in ent && Array.isArray(ent.affordances))) {
          return enrichEntity(ent);
        }
        return ent;
      });
    }
  }
  return cloned;
}

function resolveControllers(inputs: LabControllerInput[]): LabController[] {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("Canonical TS compiler replay requires at least one controller.");
  }
  return inputs.map((item) => {
    if ("decide" in item && typeof item.decide === "function") {
      return item;
    }
    const serialized = item as SerializedLabController;
    return createScriptedController(serialized.principal, serialized.script || []);
  });
}

function normalizeCandidateId(input: WitnessCandidateInput): string {
  if ("unit_id" in input && "intervention" in input) {
    return input.unit_id;
  }
  return input.intervention_id;
}

function normalizeCandidate(input: WitnessCandidateInput): {
  unit_id: string;
  mode: "REMOVE_UNIT" | "APPLY_INTERVENTION";
  intervention: LabIntervention;
} {
  if ("unit_id" in input && "intervention" in input) {
    return {
      unit_id: input.unit_id,
      mode: input.mode ?? "REMOVE_UNIT",
      intervention: input.intervention,
    };
  }
  return {
    unit_id: input.intervention_id,
    mode: "APPLY_INTERVENTION",
    intervention: input,
  };
}

function compileBehaviorPredicate(
  spec: CanonicalReplayBehaviorPredicate | undefined,
): (arm: LabArmResult, baseline: LabArmResult) => boolean {
  if (typeof spec === "function") {
    return spec;
  }
  if (isPlainObject(spec)) {
    const cfg = spec as DeclarativeBehaviorPredicateSpec;
    return (arm: LabArmResult, baseline: LabArmResult): boolean => {
      const m = arm.metrics;
      const b = baseline.metrics;
      if (cfg.require_state_divergence_from_baseline === true && m.state_digest === b.state_digest) {
        return false;
      }
      if (typeof cfg.min_resource_transfers === "number" && m.resource_transfers < cfg.min_resource_transfers) {
        return false;
      }
      if (typeof cfg.max_resource_transfers === "number" && m.resource_transfers > cfg.max_resource_transfers) {
        return false;
      }
      if (typeof cfg.min_repairs === "number" && m.repairs < cfg.min_repairs) {
        return false;
      }
      if (typeof cfg.max_repairs === "number" && m.repairs > cfg.max_repairs) {
        return false;
      }
      if (typeof cfg.min_failed_actions === "number" && m.failed_actions < cfg.min_failed_actions) {
        return false;
      }
      if (typeof cfg.max_failed_actions === "number" && m.failed_actions > cfg.max_failed_actions) {
        return false;
      }
      if (typeof cfg.min_succeeded_actions === "number" && m.succeeded_actions < cfg.min_succeeded_actions) {
        return false;
      }
      if (typeof cfg.max_succeeded_actions === "number" && m.succeeded_actions > cfg.max_succeeded_actions) {
        return false;
      }
      if (typeof cfg.min_event_count === "number" && m.event_count < cfg.min_event_count) {
        return false;
      }
      if (typeof cfg.max_event_count === "number" && m.event_count > cfg.max_event_count) {
        return false;
      }
      if (typeof cfg.min_agreements_formed === "number" && m.agreements_formed < cfg.min_agreements_formed) {
        return false;
      }
      if (typeof cfg.min_agreements_fulfilled === "number" && m.agreements_fulfilled < cfg.min_agreements_fulfilled) {
        return false;
      }
      if (typeof cfg.min_agreements_broken === "number" && m.agreements_broken < cfg.min_agreements_broken) {
        return false;
      }
      if (Array.isArray(cfg.diverged_metrics) && cfg.diverged_metrics.length > 0) {
        for (const key of cfg.diverged_metrics) {
          if (m[key] === b[key]) return false;
        }
      }
      return true;
    };
  }
  // Default empirical divergence predicate: state must diverge from baseline AND
  // at least one behavioral trajectory metric must change empirically on the real engine.
  return (arm: LabArmResult, baseline: LabArmResult): boolean => {
    const m = arm.metrics;
    const b = baseline.metrics;
    if (m.state_digest === b.state_digest) return false;
    return (
      m.resource_transfers !== b.resource_transfers ||
      m.repairs !== b.repairs ||
      m.failed_actions !== b.failed_actions ||
      m.succeeded_actions !== b.succeeded_actions ||
      m.agreements_formed !== b.agreements_formed ||
      m.agreements_fulfilled !== b.agreements_fulfilled ||
      m.agreements_broken !== b.agreements_broken ||
      m.influence_delta !== b.influence_delta ||
      m.event_count !== b.event_count
    );
  };
}

export function subsetVerdictKey(unitIds: readonly string[]): string {
  return [...unitIds].sort().join("::");
}

/**
 * Execute genuine canonical TS world engine replay and witness minimization via
 * `research-lab.ts:minimizeBehavioralWitness` + `runCounterfactualTrial`.
 */
export async function evaluateCanonicalTsReplayWitness(
  spec: CanonicalTsReplaySpec,
): Promise<CanonicalTsReplayWitness> {
  if (!isPlainObject(spec)) {
    throw new Error("Canonical TS compiler replay spec must be a plain object.");
  }

  if (Array.isArray(spec.source_filenames)) {
    for (const fp of spec.source_filenames) {
      if (typeof fp !== "string") {
        throw new Error("PSR-2 TS Compiler zero-secret guard failed (source_filename): filename must be a string");
      }
      assertSafeLabFilename(fp, "source_filename");
    }
  }

  const {
    source_filenames: _checkedFilenames,
    behavior_predicate: rawPredicate,
    ...scannableSpec
  } = spec;
  assertZeroSecretsInLab(
    {
      ...scannableSpec,
      ...(typeof rawPredicate === "function" ? {} : { behavior_predicate: rawPredicate ?? null }),
    },
    "ts_compiler_replay_input",
  );

  const controllers = resolveControllers(spec.controllers);
  const steps = Math.max(1, Math.floor(spec.steps ?? 4));
  const baseNowMs =
    typeof spec.base_now_ms === "number" && Number.isFinite(spec.base_now_ms)
      ? Math.floor(spec.base_now_ms)
      : 1_700_000_000_000;
  const admission = spec.admission ?? "hosted";
  const maxOracleCalls =
    typeof spec.max_oracle_calls === "number" && Number.isInteger(spec.max_oracle_calls) && spec.max_oracle_calls > 0
      ? spec.max_oracle_calls
      : 256;

  let checkpoint: ResearchCheckpoint;
  let originalWorldRef: WorldRuntime | null = null;
  let originalWorldBeforeDigest: string | null = null;

  async function preserveSuppliedCheckpoint(
    suppliedCp: Checkpoint,
    baseWorld: WorldRuntime,
  ): Promise<ResearchCheckpoint> {
    const preservedCp = structuredClone(suppliedCp);
    const hydratedWorld = hydrateWorldEntities(baseWorld);
    const previewWorld = structuredClone(hydratedWorld);
    resumeFromCheckpoint(previewWorld, preservedCp);
    const { state_digest: restoredStateDigest } = await canonicalStateMaterial(previewWorld);
    return {
      checkpoint: preservedCp,
      world: hydratedWorld,
      source_state_digest: restoredStateDigest,
    };
  }

  if (spec.checkpoint) {
    if ("world" in spec.checkpoint && "checkpoint" in spec.checkpoint && spec.checkpoint.world) {
      originalWorldRef = spec.checkpoint.world;
      originalWorldBeforeDigest = (await canonicalStateMaterial(originalWorldRef)).state_digest;
      checkpoint = await preserveSuppliedCheckpoint(spec.checkpoint.checkpoint, spec.checkpoint.world);
    } else if ("rooms" in spec.checkpoint && "players" in spec.checkpoint) {
      originalWorldRef = spec.checkpoint as WorldRuntime;
      originalWorldBeforeDigest = (await canonicalStateMaterial(originalWorldRef)).state_digest;
      checkpoint = await createResearchCheckpoint(
        hydrateWorldEntities(originalWorldRef),
        "psr2-ts-compiler-checkpoint",
      );
    } else {
      const cp = spec.checkpoint as Checkpoint & { world_state?: WorldRuntime };
      const ws = cp.world_state ?? spec.world_state;
      if (!ws) {
        throw new Error("Canonical TS compiler replay requires world_state or ResearchCheckpoint.");
      }
      originalWorldRef = ws;
      originalWorldBeforeDigest = (await canonicalStateMaterial(ws)).state_digest;
      checkpoint = await preserveSuppliedCheckpoint(cp, ws);
    }
  } else if (spec.world_state) {
    originalWorldRef = spec.world_state;
    originalWorldBeforeDigest = (await canonicalStateMaterial(spec.world_state)).state_digest;
    checkpoint = await createResearchCheckpoint(
      hydrateWorldEntities(spec.world_state),
      "psr2-ts-compiler-checkpoint",
    );
  } else {
    throw new Error("Canonical TS compiler replay requires either `checkpoint` or `world_state`.");
  }

  const candidatesInput: WitnessCandidateInput[] =
    Array.isArray(spec.witness_candidates) && spec.witness_candidates.length > 0
      ? spec.witness_candidates
      : Array.isArray(spec.interventions) && spec.interventions.length > 0
        ? spec.interventions
        : [];

  // 1. Run empirical BASELINE and SHAM_CONTROL directly on the canonical TS engine.
  const controlTrial = await runCounterfactualTrial(checkpoint, controllers, [], {
    steps,
    baseNowMs,
    admission,
  });
  const baselineArm = controlTrial.arms.baseline;
  const shamArm = controlTrial.arms.sham_control;
  const shamEquivalent =
    controlTrial.sham_equivalence.digests_equal && controlTrial.sham_equivalence.metrics_equal;

  const predicateFn = compileBehaviorPredicate(rawPredicate);
  const allCandidateIds = candidatesInput.map(normalizeCandidateId);

  if (candidatesInput.length === 0) {
    const emptyCore = {
      execution_mode: "CANONICAL_TS_REPLAY" as const,
      production_mutated: false as const,
      status: "INVALID_EVIDENCE" as const,
      minimality_status: "NOT_MINIMIZED" as const,
      world_id: checkpoint.world.world_id,
      source_cycle: checkpoint.checkpoint.cycle,
      source_sequence: checkpoint.checkpoint.sequence,
      source_state_digest: checkpoint.source_state_digest,
      steps,
      baseline_state_digest: baselineArm.metrics.state_digest,
      baseline_event_chain_digest: baselineArm.metrics.event_chain_digest,
      sham_state_digest: shamArm.metrics.state_digest,
      sham_equivalent: shamEquivalent,
      minimal_witness_state_digest: null,
      minimal_witness_event_chain_digest: null,
      retained_witness_units: [] as string[],
      removed_witness_units: [] as string[],
      all_witness_units: [] as string[],
      oracle_calls: 0,
      cache_hits: 0,
      determinism_reverified: false,
      baseline_metrics: structuredClone(baselineArm.metrics),
      minimal_witness_metrics: null,
      trace: [] as WitnessMinimizationTraceEntry[],
      subset_verdicts: {} as Record<string, "PRESERVED" | "NOT_PRESERVED">,
    };
    const witnessDigest = await sha256Digest(emptyCore);
    const out: CanonicalTsReplayWitness = { ...emptyCore, witness_digest: witnessDigest };
    assertZeroSecretsInLab(out, "ts_compiler_replay_output");
    return out;
  }

  // 2. Run genuine canonical TS delta-debugging witness minimization via `minimizeBehavioralWitness`.
  const minRes = await minimizeBehavioralWitness(
    checkpoint,
    controllers,
    (arm) => predicateFn(arm, baselineArm),
    candidatesInput,
    {
      steps,
      baseNowMs,
      admission,
      maxOracleCalls,
    },
  );

  // 3. Independent determinism double-check replay of the minimal witness on the real TS engine.
  let determinismReverified = false;
  if (minRes.status === "COMPILED" && minRes.minimal_witness) {
    const normalizedCandidates = candidatesInput.map(normalizeCandidate);
    const retainedSet = new Set(minRes.retained_units);
    const minimalInterventions: LabIntervention[] = [];
    for (const c of normalizedCandidates) {
      if (c.mode === "REMOVE_UNIT" && !retainedSet.has(c.unit_id)) {
        minimalInterventions.push(c.intervention);
      } else if (c.mode === "APPLY_INTERVENTION" && retainedSet.has(c.unit_id)) {
        minimalInterventions.push(c.intervention);
      }
    }

    const verifyTrial = await runCounterfactualTrial(checkpoint, controllers, minimalInterventions, {
      steps,
      baseNowMs,
      admission,
    });
    const verifiedArm =
      minimalInterventions.length > 0 ? verifyTrial.arms.ablation : verifyTrial.arms.baseline;
    const verifiedPredicate = Boolean(predicateFn(verifiedArm, baselineArm));
    determinismReverified =
      verifiedPredicate &&
      verifiedArm.metrics.state_digest === minRes.minimal_witness.metrics.state_digest &&
      verifiedArm.metrics.event_chain_digest === minRes.minimal_witness.metrics.event_chain_digest &&
      stableStringify(verifiedArm.metrics) === stableStringify(minRes.minimal_witness.metrics);
  }

  // 4. Verify caller's source world was never mutated during replay.
  if (originalWorldRef && originalWorldBeforeDigest) {
    const afterDigest = (await canonicalStateMaterial(originalWorldRef)).state_digest;
    if (afterDigest !== originalWorldBeforeDigest) {
      throw new Error(
        "Canonical TS compiler replay invariant violated: source world was mutated during minimization.",
      );
    }
  }

  const subsetVerdicts: Record<string, "PRESERVED" | "NOT_PRESERVED"> = {};
  for (const entry of minRes.trace) {
    subsetVerdicts[subsetVerdictKey(entry.retained_units)] = entry.preserved
      ? "PRESERVED"
      : "NOT_PRESERVED";
  }

  const core = {
    execution_mode: "CANONICAL_TS_REPLAY" as const,
    production_mutated: false as const,
    status: minRes.status,
    minimality_status: minRes.minimality_status,
    world_id: checkpoint.world.world_id,
    source_cycle: checkpoint.checkpoint.cycle,
    source_sequence: checkpoint.checkpoint.sequence,
    source_state_digest: checkpoint.source_state_digest,
    steps,
    baseline_state_digest: baselineArm.metrics.state_digest,
    baseline_event_chain_digest: baselineArm.metrics.event_chain_digest,
    sham_state_digest: shamArm.metrics.state_digest,
    sham_equivalent: shamEquivalent,
    minimal_witness_state_digest: minRes.minimal_witness?.metrics.state_digest ?? null,
    minimal_witness_event_chain_digest: minRes.minimal_witness?.metrics.event_chain_digest ?? null,
    retained_witness_units: [...minRes.retained_units].sort(),
    removed_witness_units: [...minRes.removed_units].sort(),
    all_witness_units: [...allCandidateIds].sort(),
    oracle_calls: minRes.oracle_calls,
    cache_hits: minRes.cache_hits,
    determinism_reverified: determinismReverified,
    baseline_metrics: structuredClone(baselineArm.metrics),
    minimal_witness_metrics: minRes.minimal_witness ? structuredClone(minRes.minimal_witness.metrics) : null,
    trace: structuredClone(minRes.trace),
    subset_verdicts: subsetVerdicts,
  };

  const witnessDigest = await sha256Digest(core);
  const output: CanonicalTsReplayWitness = {
    ...core,
    witness_digest: witnessDigest,
  };

  assertZeroSecretsInLab(output, "ts_compiler_replay_output");
  return output;
}

/**
 * Build a deterministic behavioral oracle predicate backed by genuine canonical TS
 * engine replay (`evaluateCanonicalTsReplayWitness` -> `minimizeBehavioralWitness`).
 */
export function createCanonicalTsReplayOraclePredicate(
  witness: CanonicalTsReplayWitness,
  labResult?: Record<string, unknown> | null,
): (
  retainedUnits: readonly Record<string, unknown>[],
  context?: Record<string, unknown>,
) => "PRESERVED" | "NOT_PRESERVED" | "INVALID" {
  const expectedLabSourceDigest =
    isPlainObject(labResult?.intervention_outcomes) &&
    typeof (labResult.intervention_outcomes as Record<string, unknown>).source_state_digest === "string"
      ? String((labResult.intervention_outcomes as Record<string, unknown>).source_state_digest)
      : null;

  const sourceMatchesLab =
    expectedLabSourceDigest === null || expectedLabSourceDigest === witness.source_state_digest;

  const witnessReady =
    witness.execution_mode === "CANONICAL_TS_REPLAY" &&
    witness.production_mutated === false &&
    witness.sham_equivalent === true &&
    witness.status === "COMPILED" &&
    Boolean(witness.minimal_witness_state_digest) &&
    sourceMatchesLab;

  const retainedWitnessRequired = new Set(witness.retained_witness_units);
  const hasAnyWitnessUnits = witness.all_witness_units.length > 0;

  return function canonicalTsReplayOraclePredicate(
    retainedUnits: readonly Record<string, unknown>[],
    context?: Record<string, unknown>,
  ): "PRESERVED" | "NOT_PRESERVED" | "INVALID" {
    if (witness.status === "COMPILED" && !witness.determinism_reverified) {
      return "INVALID";
    }
    if (!witnessReady) {
      return "NOT_PRESERVED";
    }

    const retainedIds = new Set(retainedUnits.map((u) => String(u.unit_id || "")));
    for (const u of retainedUnits) {
      const deps = Array.isArray(u.depends_on) ? (u.depends_on as string[]) : [];
      for (const dep of deps) {
        if (!retainedIds.has(dep)) return "NOT_PRESERVED";
      }
    }

    // Core causal anchors from Lab must remain intact.
    const hasBaselineUnit = retainedUnits.some((u) => {
      const role = u.causal_role as Record<string, unknown> | undefined;
      return u.unit_kind === "CONTROL" && role?.role === "BASELINE";
    });
    const hasShamUnit = retainedUnits.some((u) => {
      const role = u.causal_role as Record<string, unknown> | undefined;
      return u.unit_kind === "CONTROL" && role?.role === "SHAM_CONTROL";
    });
    const hasInterventionUnit = retainedUnits.some((u) => u.unit_kind === "INTERVENTION");
    const hasExactReplayUnit = retainedUnits.some((u) => {
      const role = u.causal_role as Record<string, unknown> | undefined;
      return u.unit_kind === "REPLICATION" && role?.replication_kind === "EXACT_REPLAY";
    });

    if (!hasBaselineUnit || !hasShamUnit || !hasInterventionUnit || !hasExactReplayUnit) {
      return "NOT_PRESERVED";
    }

    // If witness candidate units exist in the compiler unit graph, enforce the exact
    // empirical replay verdict recorded by `minimizeBehavioralWitness`.
    const witnessUnitsPresent = retainedUnits.filter((u) => u.unit_kind === "WITNESS_UNIT");
    const graphUsesWitnessUnits =
      hasAnyWitnessUnits && (context?.has_witness_units === true || witnessUnitsPresent.length > 0);
    if (graphUsesWitnessUnits) {
      const retainedWitnessIds = witnessUnitsPresent
        .map((u) => String((u.causal_role as Record<string, unknown> | undefined)?.witness_unit_id || ""))
        .filter(Boolean)
        .sort();
      const verdictKey = subsetVerdictKey(retainedWitnessIds);
      if (verdictKey in witness.subset_verdicts) {
        return witness.subset_verdicts[verdictKey];
      }
      for (const reqId of retainedWitnessRequired) {
        if (!retainedWitnessIds.includes(reqId)) {
          return "NOT_PRESERVED";
        }
      }
    }

    return "PRESERVED";
  };
}

export { assertSafeLabFilename, assertZeroSecretsInLab };
export type { WitnessCandidate, WitnessCandidateInput };
