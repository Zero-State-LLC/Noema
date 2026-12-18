/**
 * Canonical TypeScript Counterfactual Lab & Behavioral Witness Compiler (ADR-014).
 *
 * Executes isolated counterfactual forks and delta-debugging witness minimization
 * directly on the authoritative Hosted TypeScript World Engine
 * (`createCheckpoint` / `resumeFromCheckpoint` / `applyWorldCommand` / `buildObservation`).
 *
 * Zero synthetic role-proxy lookup tables and zero static `issubset` shortcuts:
 * every metric and every oracle verdict is derived empirically from canonical
 * committed world events and resulting `WorldState` digests.
 */

import { MAX_INFLUENCE, clampInfluence, type Budgets } from "./actions";
import { canonicalEventDigest, canonicalStateMaterial } from "./canonical-state";
import { ensureDeepTime } from "./deep-time";
import { canonicalEventsForCommit } from "./settle";
import type { Checkpoint, CommandResult, Observation, PlayerPrincipal } from "./types";
import {
  applyWorldCommand,
  buildObservation,
  createCheckpoint,
  resumeFromCheckpoint,
  type ApplyWorldCommandOptions,
  type WorldRuntime,
} from "./world-actions";

export type LabArmRole = "BASELINE" | "SHAM_CONTROL" | "ABLATION" | "PERTURBATION";

export interface ResearchCheckpoint {
  checkpoint: Checkpoint;
  world: WorldRuntime;
  source_state_digest: string;
}

export type CheckpointInput =
  | ResearchCheckpoint
  | WorldRuntime
  | (Checkpoint & { world_state?: WorldRuntime });

export interface LabControllerStepContext {
  step: number;
  cycle: number;
  sequence: number;
  observation: Observation;
  world: Readonly<WorldRuntime>;
}

export interface LabControllerAction {
  command: string;
  arguments?: Record<string, unknown>;
}

export interface LabController {
  principal: PlayerPrincipal;
  decide: (ctx: LabControllerStepContext) => LabControllerAction | LabControllerAction[] | null;
}

export type LabIntervention =
  | {
      intervention_id: string;
      kind: "SHAM";
      op: "SHAM_NOOP";
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "ABLATION";
      op: "REMOVE_ENTITY";
      entity_id: string;
      room_id?: string;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "ABLATION" | "PERTURBATION";
      op: "SET_ENTITY_STOCK";
      entity_id: string;
      room_id?: string;
      stock_amount: number;
      max_stock?: number;
      regen_rate?: number;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "ABLATION" | "PERTURBATION";
      op: "DEGRADE_ENTITY";
      entity_id: string;
      room_id?: string;
      condition?: number;
      delta?: number;
      scar?: boolean;
      in_progress?: boolean;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "ABLATION";
      op: "REVOKE_AGREEMENT";
      agreement_id?: string;
      agreement_type?: string;
      remove?: boolean;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "PERTURBATION" | "ABLATION";
      op: "PERTURB_BUDGET";
      player_id: string;
      resource: keyof Budgets;
      value?: number;
      delta?: number;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "PERTURBATION" | "ABLATION";
      op: "SET_ACCESS_POLICY";
      restriction_id?: string;
      scope: "EXIT" | "ROOM";
      mode: "DENY" | "ALLOW_ONLY";
      applies_to: string;
      room_id?: string;
      exit_id?: string;
      expires_cycle?: number;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "PERTURBATION";
      op: "RESUME_PATCH";
      regen_multiplier?: number;
      influence_threshold_patch?: number;
      description?: string;
    }
  | {
      intervention_id: string;
      kind: "ABLATION" | "PERTURBATION";
      op: "CUSTOM";
      apply: (forkWorld: WorldRuntime) => void;
      description?: string;
    };

export interface LabTrialConfig {
  steps?: number;
  baseNowMs?: number;
  admission?: ApplyWorldCommandOptions["admission"];
  sourceWorld?: WorldRuntime;
  separateInterventionArms?: boolean;
}

export interface LabTrajectoryMetrics {
  event_count: number;
  attempted_actions: number;
  succeeded_actions: number;
  failed_actions: number;
  action_success_rate: number;
  resource_transfers: number;
  resource_transfer_amount: number;
  repairs: number;
  agreements_formed: number;
  agreements_fulfilled: number;
  agreements_broken: number;
  influence_delta: number;
  state_digest: string;
  event_chain_digest: string | null;
}

export type LabCommittedEvent = NonNullable<CommandResult["events"]>[number] & {
  cycle: number;
};

export interface LabArmResult {
  arm_id: string;
  role: LabArmRole;
  applied_interventions: string[];
  final_cycle: number;
  final_sequence: number;
  committed_events: LabCommittedEvent[];
  action_results: Array<{
    step: number;
    player_id: string;
    command: string;
    ok: boolean;
    error_code?: string;
  }>;
  metrics: LabTrajectoryMetrics;
}

export interface CausalDelta {
  event_count: number;
  attempted_actions: number;
  succeeded_actions: number;
  action_success_rate: number;
  resource_transfers: number;
  resource_transfer_amount: number;
  repairs: number;
  agreements_formed: number;
  agreements_fulfilled: number;
  agreements_broken: number;
  influence_delta: number;
  state_diverged: boolean;
}

export interface CounterfactualTrialResult {
  execution_mode: "CANONICAL_TS_REPLAY";
  source_world_id: string;
  source_cycle: number;
  source_sequence: number;
  source_state_digest: string;
  steps: number;
  production_mutated: false;
  fork_digests: {
    baseline: string;
    sham_control: string;
    ablation: string;
    [armId: string]: string;
  };
  sham_equivalence: {
    digests_equal: boolean;
    metrics_equal: boolean;
  };
  arms: {
    baseline: LabArmResult;
    sham_control: LabArmResult;
    ablation: LabArmResult;
    interventions?: LabArmResult[];
  };
  causal_delta: CausalDelta;
}

export interface WitnessCandidate {
  unit_id: string;
  label?: string;
  mode?: "REMOVE_UNIT" | "APPLY_INTERVENTION";
  intervention: LabIntervention;
}

export type WitnessCandidateInput = WitnessCandidate | LabIntervention;

export interface BehavioralMinimizationConfig extends LabTrialConfig {
  maxOracleCalls?: number;
}

export interface WitnessMinimizationTraceEntry {
  proposal_id: string;
  retained_units: string[];
  removed_units: string[];
  preserved: boolean;
  cache_hit: boolean;
  state_digest: string;
  event_count: number;
}

export interface BehavioralMinimizationResult {
  execution_mode: "CANONICAL_TS_REPLAY";
  status: "COMPILED" | "BUDGET_EXHAUSTED" | "INVALID_EVIDENCE";
  minimality_status: "ONE_MINIMAL" | "PARTIALLY_MINIMIZED" | "NOT_MINIMIZED";
  retained_units: string[];
  removed_units: string[];
  minimal_witness: LabArmResult | null;
  source_run: LabArmResult;
  oracle_calls: number;
  cache_hits: number;
  trace: WitnessMinimizationTraceEntry[];
  production_mutated: false;
}

/**
 * Capture a canonical immutable `ResearchCheckpoint` wrapping `createCheckpoint(world, note)`
 * and a cloned canonical world snapshot. Never mutates `world`.
 */
export async function createResearchCheckpoint(
  world: WorldRuntime,
  note?: string,
): Promise<ResearchCheckpoint> {
  const cloned = structuredClone(world);
  // Strip process-local DO delivery/retry caches from the isolated checkpoint clone
  // (excluded from canonicalWorldView) so counterfactual forks stay fast and O(world_state).
  cloned.seen_idempotency = {};
  cloned.unsettled = [];
  const cp = createCheckpoint(cloned, note);
  const { state_digest } = await canonicalStateMaterial(cloned);
  return {
    checkpoint: cp,
    world: cloned,
    source_state_digest: state_digest,
  };
}

function resolveCheckpointAndWorld(
  input: CheckpointInput,
  config?: LabTrialConfig,
): { checkpoint: Checkpoint; sourceWorld: WorldRuntime } {
  if ("world" in input && "checkpoint" in input && input.world && input.checkpoint) {
    return {
      checkpoint: structuredClone(input.checkpoint),
      sourceWorld: structuredClone(input.world),
    };
  }
  if ("rooms" in input && "players" in input && "world_id" in input) {
    const cloned = structuredClone(input);
    return {
      checkpoint: createCheckpoint(cloned, "research-lab-auto"),
      sourceWorld: cloned,
    };
  }
  const cp = input as Checkpoint & { world_state?: WorldRuntime };
  const world = cp.world_state ?? config?.sourceWorld;
  if (!world) {
    throw new Error(
      "runCounterfactualTrial requires a ResearchCheckpoint, WorldRuntime, or Checkpoint with world_state/config.sourceWorld.",
    );
  }
  return {
    checkpoint: structuredClone(cp),
    sourceWorld: structuredClone(world),
  };
}

function applyInterventionToFork(forkWorld: WorldRuntime, iv: LabIntervention): void {
  if (iv.op === "SHAM_NOOP" || iv.op === "RESUME_PATCH") return;

  if (iv.op === "REMOVE_ENTITY") {
    for (const room of Object.values(forkWorld.rooms || {})) {
      if (iv.room_id && room.room_id !== iv.room_id) continue;
      room.entities = (room.entities || []).filter((e) => e.entity_id !== iv.entity_id);
    }
    return;
  }

  if (iv.op === "SET_ENTITY_STOCK") {
    for (const room of Object.values(forkWorld.rooms || {})) {
      if (iv.room_id && room.room_id !== iv.room_id) continue;
      for (const e of room.entities || []) {
        if (e.entity_id !== iv.entity_id) continue;
        e.stock_amount = Math.max(0, Math.floor(iv.stock_amount));
        if (typeof iv.max_stock === "number") {
          e.max_stock = Math.max(0, Math.floor(iv.max_stock));
        }
        if (typeof iv.regen_rate === "number") {
          e.regen_rate = Math.max(0, iv.regen_rate);
        }
      }
    }
    return;
  }

  if (iv.op === "DEGRADE_ENTITY") {
    for (const room of Object.values(forkWorld.rooms || {})) {
      if (iv.room_id && room.room_id !== iv.room_id) continue;
      for (const e of room.entities || []) {
        if (e.entity_id !== iv.entity_id) continue;
        if (typeof iv.condition === "number") {
          e.condition = Math.max(0, Math.min(100, Math.floor(iv.condition)));
        } else if (typeof iv.delta === "number") {
          e.condition = Math.max(0, Math.min(100, Math.floor((e.condition ?? 100) - iv.delta)));
        } else {
          e.condition = 0;
        }
        if (typeof iv.scar === "boolean") e.scar = iv.scar;
        if (typeof iv.in_progress === "boolean") e.in_progress = iv.in_progress;
      }
    }
    return;
  }

  if (iv.op === "REVOKE_AGREEMENT") {
    const agreements = forkWorld.agreements || {};
    for (const [id, agr] of Object.entries(agreements)) {
      const idMatch = iv.agreement_id ? id === iv.agreement_id : true;
      const typeMatch = iv.agreement_type ? agr.agreement_type === iv.agreement_type : true;
      if (!idMatch || !typeMatch) continue;
      if (iv.remove) {
        delete agreements[id];
      } else {
        agr.status = "BROKEN";
        agr.closed_cycle = forkWorld.cycle;
        agr.outcome_reason = "EXPLICIT_TERMINATION";
      }
    }
    return;
  }

  if (iv.op === "PERTURB_BUDGET") {
    const player = forkWorld.players?.[iv.player_id];
    if (!player) return;
    player.budgets = player.budgets || { attention: 0, compute: 0, energy: 0, influence: 0, storage: 0 };
    const prev = player.budgets[iv.resource] ?? 0;
    const rawNext =
      typeof iv.value === "number" ? iv.value : prev + (typeof iv.delta === "number" ? iv.delta : 0);
    player.budgets[iv.resource] =
      iv.resource === "influence"
        ? clampInfluence(rawNext, MAX_INFLUENCE)
        : Math.max(0, Math.floor(rawNext));
    return;
  }

  if (iv.op === "SET_ACCESS_POLICY") {
    forkWorld.access_restrictions = forkWorld.access_restrictions || [];
    forkWorld.access_restrictions.push({
      restriction_id: iv.restriction_id || `lab.restr.${forkWorld.cycle}.${forkWorld.access_restrictions.length}`,
      scope: iv.scope,
      mode: iv.mode,
      applies_to: iv.applies_to,
      ...(iv.room_id ? { room_id: iv.room_id } : {}),
      ...(iv.exit_id ? { exit_id: iv.exit_id } : {}),
      expires_cycle: iv.expires_cycle ?? forkWorld.cycle + 100,
    });
    return;
  }

  if (iv.op === "CUSTOM") {
    iv.apply(forkWorld);
  }
}

function sumTransferAmount(payload: Record<string, unknown> | undefined): number {
  if (!payload) return 0;
  if (typeof payload.amount === "number" && Number.isFinite(payload.amount)) {
    return payload.amount;
  }
  if (payload.resources && typeof payload.resources === "object" && !Array.isArray(payload.resources)) {
    let total = 0;
    for (const v of Object.values(payload.resources as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) total += v;
    }
    return total;
  }
  return 0;
}

/** Restore the fork before its first observation, action, or digest. */
export function restoreResearchFork(
  source: WorldRuntime,
  checkpoint: Checkpoint,
  intervention?: Parameters<typeof resumeFromCheckpoint>[2],
): WorldRuntime {
  const fork = structuredClone(source);
  fork.seen_idempotency = {};
  fork.unsettled = [];
  resumeFromCheckpoint(fork, checkpoint, intervention);
  // Resume invalidates derived caches. Use only the saved Deep Time blob,
  // never later history from the source or defaults for a legacy snapshot.
  if (checkpoint.snapshot?.co_evolution && fork.co_evolution?.deep_time) {
    ensureDeepTime(fork);
  }
  return fork;
}

async function executeArmReplay(input: {
  armId: string;
  role: LabArmRole;
  checkpoint: Checkpoint;
  sourceWorld: WorldRuntime;
  controllers: LabController[];
  interventions: LabIntervention[];
  steps: number;
  baseNowMs: number;
  admission: ApplyWorldCommandOptions["admission"];
}): Promise<LabArmResult> {
  const resumePatch = input.interventions.find(
    (iv): iv is Extract<LabIntervention, { op: "RESUME_PATCH" }> => iv.op === "RESUME_PATCH",
  );
  const forkWorld = restoreResearchFork(
    input.sourceWorld,
    input.checkpoint,
    resumePatch
      ? {
          regen_multiplier: resumePatch.regen_multiplier,
          influence_threshold_patch: resumePatch.influence_threshold_patch,
        }
      : undefined,
  );

  for (const iv of input.interventions) {
    applyInterventionToFork(forkWorld, iv);
  }

  const initialInfluenceByPlayer: Record<string, number> = {};
  for (const [pid, pl] of Object.entries(forkWorld.players || {})) {
    initialInfluenceByPlayer[pid] = Math.max(0, Math.floor(pl.budgets?.influence ?? 0));
  }
  const initialAgreementStatus: Record<string, string> = {};
  for (const [aid, agr] of Object.entries(forkWorld.agreements || {})) {
    initialAgreementStatus[aid] = agr.status;
  }

  const committedEvents: LabCommittedEvent[] = [];
  const seenEventIds = new Set<string>();
  const actionResults: LabArmResult["action_results"] = [];
  let attempted = 0;
  let succeeded = 0;

  for (let step = 0; step < input.steps; step += 1) {
    for (let actorIdx = 0; actorIdx < input.controllers.length; actorIdx += 1) {
      const controller = input.controllers[actorIdx];
      const observation = buildObservation(forkWorld, controller.principal);
      const decided = controller.decide({
        step,
        cycle: forkWorld.cycle,
        sequence: forkWorld.sequence,
        observation,
        world: forkWorld,
      });
      const actions = !decided ? [] : Array.isArray(decided) ? decided : [decided];
      for (let cmdIdx = 0; cmdIdx < actions.length; cmdIdx += 1) {
        const act = actions[cmdIdx];
        // Deterministic request_id/idempotency_key independent of armId so BASELINE
        // and SHAM_CONTROL produce byte-for-byte identical event/state digests.
        const key = `lab.s${step}.a${actorIdx}.c${cmdIdx}`;
        const res = await applyWorldCommand(
          forkWorld,
          controller.principal,
          {
            request_id: key,
            idempotency_key: key,
            command: act.command,
            arguments: act.arguments ? structuredClone(act.arguments) : {},
          },
          async () => true,
          {
            now: input.baseNowMs + step * 1000 + actorIdx * 10 + cmdIdx,
            admission: input.admission,
          },
        );
        attempted += 1;
        if (res.ok) succeeded += 1;
        actionResults.push({
          step,
          player_id: controller.principal.player_id,
          command: act.command,
          ok: res.ok,
          ...(res.error?.code ? { error_code: res.error.code } : {}),
        });
        const commitCycle = forkWorld.cycle;
        for (const ev of canonicalEventsForCommit(res.events)) {
          if (seenEventIds.has(ev.event_id)) continue;
          seenEventIds.add(ev.event_id);
          const rawCycle = (ev as unknown as { cycle?: unknown }).cycle;
          const evCycle = typeof rawCycle === "number" ? rawCycle : commitCycle;
          committedEvents.push({
            ...structuredClone(ev),
            cycle: evCycle,
          });
          // Record initial entry endowment so ENTER_WORLD starting budget isn't
          // miscounted as earned influence during the trajectory.
          if (ev.event_type === "AGENT_ENTERED_WORLD") {
            const pid = typeof ev.payload?.player_id === "string" ? ev.payload.player_id : "";
            const entryBudgets = ev.payload?.budgets as Record<string, unknown> | undefined;
            const entryInf = typeof entryBudgets?.influence === "number" ? entryBudgets.influence : 0;
            if (pid && !(pid in initialInfluenceByPlayer)) {
              initialInfluenceByPlayer[pid] = Math.max(0, Math.floor(entryInf));
            }
          }
        }
      }
    }
  }

  let resourceTransfers = 0;
  let resourceTransferAmount = 0;
  let repairs = 0;
  let agreementsFormed = 0;
  let agreementsFulfilledEvents = 0;
  let agreementsBrokenEvents = 0;
  let chainDigest: string | null = null;

  for (const ev of committedEvents) {
    chainDigest = await canonicalEventDigest({
      world_id: forkWorld.world_id,
      sequence: ev.sequence,
      cycle: typeof ev.cycle === "number" ? ev.cycle : forkWorld.cycle,
      event_id: ev.event_id,
      event_type: ev.event_type,
      payload: ev.payload || {},
      previous_digest: chainDigest,
    });
    if (ev.event_type === "RESOURCE_TRANSFER") {
      resourceTransfers += 1;
      resourceTransferAmount += sumTransferAmount(ev.payload);
    } else if (ev.event_type === "ENTITY_UPDATE" && ev.payload?.operation === "REPAIR") {
      repairs += 1;
    } else if (ev.event_type === "AGREEMENT_FORMED") {
      agreementsFormed += 1;
    } else if (ev.event_type === "AGREEMENT_FULFILLED") {
      agreementsFulfilledEvents += 1;
    } else if (ev.event_type === "AGREEMENT_BROKEN") {
      agreementsBrokenEvents += 1;
    }
  }

  let newlyFulfilledState = 0;
  for (const [aid, agr] of Object.entries(forkWorld.agreements || {})) {
    if (agr.status === "FULFILLED" && initialAgreementStatus[aid] !== "FULFILLED") {
      newlyFulfilledState += 1;
    }
  }
  const agreementsFulfilled = Math.max(agreementsFulfilledEvents, newlyFulfilledState);

  let influenceDelta = 0;
  for (const [pid, pl] of Object.entries(forkWorld.players || {})) {
    const beforeInf = initialInfluenceByPlayer[pid] ?? 0;
    const afterInf = Math.max(0, Math.floor(pl.budgets?.influence ?? 0));
    influenceDelta += afterInf - beforeInf;
  }

  const { state_digest } = await canonicalStateMaterial(forkWorld);

  return {
    arm_id: input.armId,
    role: input.role,
    applied_interventions: input.interventions.map((iv) => iv.intervention_id),
    final_cycle: forkWorld.cycle,
    final_sequence: forkWorld.sequence,
    committed_events: committedEvents,
    action_results: actionResults,
    metrics: {
      event_count: committedEvents.length,
      attempted_actions: attempted,
      succeeded_actions: succeeded,
      failed_actions: attempted - succeeded,
      action_success_rate: attempted > 0 ? Number((succeeded / attempted).toFixed(6)) : 0,
      resource_transfers: resourceTransfers,
      resource_transfer_amount: resourceTransferAmount,
      repairs,
      agreements_formed: agreementsFormed,
      agreements_fulfilled: agreementsFulfilled,
      agreements_broken: agreementsBrokenEvents,
      influence_delta: influenceDelta,
      state_digest,
      event_chain_digest: chainDigest,
    },
  };
}

/**
 * Execute an isolated counterfactual trial on the canonical Hosted TypeScript engine.
 *
 * Forks `checkpoint` into isolated `BASELINE`, `SHAM_CONTROL`, and `ABLATION`/`PERTURBATION`
 * worlds, executes real deterministic `LabController` step loops via `applyWorldCommand`,
 * and measures empirical trajectory metrics and `causal_delta = ablation - baseline`.
 */
export async function runCounterfactualTrial(
  checkpointInput: CheckpointInput,
  controllers: LabController[],
  interventions: LabIntervention[],
  config: LabTrialConfig = {},
): Promise<CounterfactualTrialResult> {
  const { checkpoint, sourceWorld } = resolveCheckpointAndWorld(checkpointInput, config);
  const steps = Math.max(1, Math.floor(config.steps ?? 4));
  const baseNowMs = config.baseNowMs ?? checkpoint.created_at ?? Date.now();
  const admission = config.admission ?? "hosted";

  const { state_digest: sourceStateDigest } = await canonicalStateMaterial(sourceWorld);

  const baseline = await executeArmReplay({
    armId: "arm.baseline",
    role: "BASELINE",
    checkpoint,
    sourceWorld,
    controllers,
    interventions: [],
    steps,
    baseNowMs,
    admission,
  });

  const shamControl = await executeArmReplay({
    armId: "arm.sham_control",
    role: "SHAM_CONTROL",
    checkpoint,
    sourceWorld,
    controllers,
    interventions: [{ intervention_id: "sham.noop", kind: "SHAM", op: "SHAM_NOOP" }],
    steps,
    baseNowMs,
    admission,
  });

  const treatmentRole: LabArmRole = interventions.some((iv) => iv.kind === "ABLATION")
    ? "ABLATION"
    : "PERTURBATION";
  const ablation = await executeArmReplay({
    armId: treatmentRole === "ABLATION" ? "arm.ablation" : "arm.perturbation",
    role: treatmentRole,
    checkpoint,
    sourceWorld,
    controllers,
    interventions,
    steps,
    baseNowMs,
    admission,
  });

  let perInterventionArms: LabArmResult[] | undefined;
  const extraDigests: Record<string, string> = {};
  if (config.separateInterventionArms && interventions.length > 1) {
    perInterventionArms = [];
    for (const iv of interventions) {
      const armRole: LabArmRole = iv.kind === "ABLATION" ? "ABLATION" : "PERTURBATION";
      const arm = await executeArmReplay({
        armId: `arm.${iv.intervention_id}`,
        role: armRole,
        checkpoint,
        sourceWorld,
        controllers,
        interventions: [iv],
        steps,
        baseNowMs,
        admission,
      });
      perInterventionArms.push(arm);
      extraDigests[arm.arm_id] = arm.metrics.state_digest;
    }
  }

  const causalDelta: CausalDelta = {
    event_count: ablation.metrics.event_count - baseline.metrics.event_count,
    attempted_actions: ablation.metrics.attempted_actions - baseline.metrics.attempted_actions,
    succeeded_actions: ablation.metrics.succeeded_actions - baseline.metrics.succeeded_actions,
    action_success_rate: Number(
      (ablation.metrics.action_success_rate - baseline.metrics.action_success_rate).toFixed(6),
    ),
    resource_transfers: ablation.metrics.resource_transfers - baseline.metrics.resource_transfers,
    resource_transfer_amount:
      ablation.metrics.resource_transfer_amount - baseline.metrics.resource_transfer_amount,
    repairs: ablation.metrics.repairs - baseline.metrics.repairs,
    agreements_formed: ablation.metrics.agreements_formed - baseline.metrics.agreements_formed,
    agreements_fulfilled:
      ablation.metrics.agreements_fulfilled - baseline.metrics.agreements_fulfilled,
    agreements_broken: ablation.metrics.agreements_broken - baseline.metrics.agreements_broken,
    influence_delta: ablation.metrics.influence_delta - baseline.metrics.influence_delta,
    state_diverged: ablation.metrics.state_digest !== baseline.metrics.state_digest,
  };

  const digestsEqual =
    baseline.metrics.state_digest === shamControl.metrics.state_digest &&
    baseline.metrics.event_chain_digest === shamControl.metrics.event_chain_digest;
  const metricsEqual =
    JSON.stringify(baseline.metrics) === JSON.stringify(shamControl.metrics);

  return {
    execution_mode: "CANONICAL_TS_REPLAY",
    source_world_id: sourceWorld.world_id,
    source_cycle: sourceWorld.cycle,
    source_sequence: sourceWorld.sequence,
    source_state_digest: sourceStateDigest,
    steps,
    production_mutated: false,
    fork_digests: {
      baseline: baseline.metrics.state_digest,
      sham_control: shamControl.metrics.state_digest,
      ablation: ablation.metrics.state_digest,
      ...extraDigests,
    },
    sham_equivalence: {
      digests_equal: digestsEqual,
      metrics_equal: metricsEqual,
    },
    arms: {
      baseline,
      sham_control: shamControl,
      ablation,
      ...(perInterventionArms ? { interventions: perInterventionArms } : {}),
    },
    causal_delta: causalDelta,
  };
}

function normalizeWitnessCandidate(input: WitnessCandidateInput): Required<Pick<WitnessCandidate, "unit_id" | "mode" | "intervention">> & {
  label?: string;
} {
  if ("unit_id" in input && "intervention" in input) {
    return {
      unit_id: input.unit_id,
      label: input.label,
      mode: input.mode ?? "REMOVE_UNIT",
      intervention: input.intervention,
    };
  }
  return {
    unit_id: input.intervention_id,
    label: input.description,
    mode: "APPLY_INTERVENTION",
    intervention: input,
  };
}

function partitionIds(items: string[], n: number): string[][] {
  if (!items.length) return [];
  const k = Math.max(1, Math.min(n, items.length));
  const out: string[][] = [];
  const size = Math.floor(items.length / k);
  const rem = items.length % k;
  let idx = 0;
  for (let i = 0; i < k; i += 1) {
    const end = idx + size + (i < rem ? 1 : 0);
    if (end > idx) out.push(items.slice(idx, end));
    idx = end;
  }
  return out;
}

/**
 * Compiler real replay oracle: delta-debugs candidate world units or interventions
 * by re-executing the canonical TypeScript world engine + controllers on each
 * reduced fork and evaluating `predicate(armResult)` directly on empirical replay.
 */
export async function minimizeBehavioralWitness(
  checkpointInput: CheckpointInput,
  controllers: LabController[],
  predicate: (trialResult: LabArmResult) => boolean,
  candidatesInput: WitnessCandidateInput[],
  config: BehavioralMinimizationConfig = {},
): Promise<BehavioralMinimizationResult> {
  const { checkpoint, sourceWorld } = resolveCheckpointAndWorld(checkpointInput, config);
  const steps = Math.max(1, Math.floor(config.steps ?? 4));
  const baseNowMs = config.baseNowMs ?? checkpoint.created_at ?? Date.now();
  const admission = config.admission ?? "hosted";
  const maxOracleCalls = Math.max(1, Math.floor(config.maxOracleCalls ?? 256));

  const candidates = candidatesInput.map(normalizeWitnessCandidate);
  const allIds = candidates.map((c) => c.unit_id);
  const byId = new Map(candidates.map((c) => [c.unit_id, c]));

  const cache = new Map<string, { preserved: boolean; arm: LabArmResult }>();
  const trace: WitnessMinimizationTraceEntry[] = [];
  let oracleCalls = 0;
  let cacheHits = 0;
  let budgetExhausted = false;

  const interventionsForRetained = (retainedIds: string[]): LabIntervention[] => {
    const retainedSet = new Set(retainedIds);
    const out: LabIntervention[] = [];
    for (const c of candidates) {
      if (c.mode === "REMOVE_UNIT" && !retainedSet.has(c.unit_id)) {
        out.push(c.intervention);
      } else if (c.mode === "APPLY_INTERVENTION" && retainedSet.has(c.unit_id)) {
        out.push(c.intervention);
      }
    }
    return out;
  };

  const evaluateSubset = async (
    retainedIds: string[],
    proposalId: string,
  ): Promise<{ ok: boolean; preserved: boolean; arm?: LabArmResult }> => {
    const sorted = [...retainedIds].sort();
    const cacheKey = sorted.join("::");
    const cached = cache.get(cacheKey);
    const removedIds = allIds.filter((id) => !sorted.includes(id));
    if (cached) {
      cacheHits += 1;
      trace.push({
        proposal_id: proposalId,
        retained_units: sorted,
        removed_units: removedIds,
        preserved: cached.preserved,
        cache_hit: true,
        state_digest: cached.arm.metrics.state_digest,
        event_count: cached.arm.metrics.event_count,
      });
      return { ok: true, preserved: cached.preserved, arm: cached.arm };
    }
    if (oracleCalls >= maxOracleCalls) {
      budgetExhausted = true;
      return { ok: false, preserved: false };
    }
    oracleCalls += 1;
    const armInterventions = interventionsForRetained(sorted);
    const arm = await executeArmReplay({
      armId: `witness.${proposalId}`,
      role: armInterventions.some((iv) => iv.kind === "ABLATION")
        ? "ABLATION"
        : armInterventions.length > 0
          ? "PERTURBATION"
          : "BASELINE",
      checkpoint,
      sourceWorld,
      controllers,
      interventions: armInterventions,
      steps,
      baseNowMs,
      admission,
    });
    const preserved = Boolean(predicate(arm));
    cache.set(cacheKey, { preserved, arm });
    trace.push({
      proposal_id: proposalId,
      retained_units: sorted,
      removed_units: removedIds,
      preserved,
      cache_hit: false,
      state_digest: arm.metrics.state_digest,
      event_count: arm.metrics.event_count,
    });
    return { ok: true, preserved, arm };
  };

  const sourceEval = await evaluateSubset(allIds, "source");
  if (!sourceEval.ok || !sourceEval.arm || !sourceEval.preserved) {
    return {
      execution_mode: "CANONICAL_TS_REPLAY",
      status: "INVALID_EVIDENCE",
      minimality_status: "NOT_MINIMIZED",
      retained_units: allIds,
      removed_units: [],
      minimal_witness: sourceEval.arm ?? null,
      source_run: sourceEval.arm!,
      oracle_calls: oracleCalls,
      cache_hits: cacheHits,
      trace,
      production_mutated: false,
    };
  }

  let retained = [...allIds];
  let bestArm = sourceEval.arm;

  // Classic Zeller ddmin loop over real TS replay
  let n = 2;
  while (retained.length > 1 && !budgetExhausted) {
    const chunks = partitionIds(retained, n);
    let progressed = false;

    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = new Set(chunks[i]);
      const reduced = retained.filter((id) => !chunk.has(id));
      if (!reduced.length) continue;
      const attempt = await evaluateSubset(reduced, `ddmin.chunk.${n}.${i}`);
      if (!attempt.ok) break;
      if (attempt.preserved && attempt.arm) {
        retained = reduced;
        bestArm = attempt.arm;
        n = Math.max(n - 1, 2);
        progressed = true;
        break;
      }
    }
    if (progressed || budgetExhausted) continue;

    for (let i = 0; i < chunks.length; i += 1) {
      const complement = retained.filter((id) => chunks[i].includes(id));
      if (!complement.length || complement.length === retained.length) continue;
      const attempt = await evaluateSubset(complement, `ddmin.complement.${n}.${i}`);
      if (!attempt.ok) break;
      if (attempt.preserved && attempt.arm) {
        retained = complement;
        bestArm = attempt.arm;
        n = Math.max(n - 1, 2);
        progressed = true;
        break;
      }
    }
    if (progressed || budgetExhausted) continue;

    if (n >= retained.length) break;
    n = Math.min(2 * n, retained.length);
  }

  // Final 1-minimal sweep (including checking empty set if len === 1 and candidate allows)
  let sweepChanged = true;
  let sweepPass = 0;
  while (sweepChanged && !budgetExhausted) {
    sweepChanged = false;
    sweepPass += 1;
    for (const uid of [...retained]) {
      const candidateSet = retained.filter((id) => id !== uid);
      if (!candidateSet.length && byId.get(uid)?.mode === "APPLY_INTERVENTION") {
        // Keep testing empty set when verifying whether any intervention was actually necessary
      } else if (!candidateSet.length) {
        continue;
      }
      const attempt = await evaluateSubset(candidateSet, `sweep.${sweepPass}.${uid}`);
      if (!attempt.ok) break;
      if (attempt.preserved && attempt.arm) {
        retained = candidateSet;
        bestArm = attempt.arm;
        sweepChanged = true;
        break;
      }
    }
  }

  const retainedSet = new Set(retained);
  const removed = allIds.filter((id) => !retainedSet.has(id));

  return {
    execution_mode: "CANONICAL_TS_REPLAY",
    status: budgetExhausted ? "BUDGET_EXHAUSTED" : "COMPILED",
    minimality_status: budgetExhausted ? "PARTIALLY_MINIMIZED" : "ONE_MINIMAL",
    retained_units: retained,
    removed_units: removed,
    minimal_witness: bestArm,
    source_run: sourceEval.arm,
    oracle_calls: oracleCalls,
    cache_hits: cacheHits,
    trace,
    production_mutated: false,
  };
}

/** Deterministic scripted controller helper for reproducible TS Lab trials. */
export function createScriptedController(
  principal: PlayerPrincipal,
  script: Array<LabControllerAction | LabControllerAction[] | null>,
): LabController {
  return {
    principal,
    decide: ({ step }) => script[step] ?? null,
  };
}
