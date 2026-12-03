/**
 * PSR-2 Non-Mocked TypeScript Lab Counterfactual Ablation Runner (Slice N07 / ADR-014).
 *
 * Executes genuine counterfactual branches (`baseline`, `sham_control`, `ablation`,
 * plus exact deterministic replay verification) directly through the canonical
 * Hosted TypeScript World Engine in `research-lab.ts` (`createResearchCheckpoint`,
 * `runCounterfactualTrial` -> `createCheckpoint`, `resumeFromCheckpoint`,
 * `applyWorldCommand`, `buildObservation`, `canonicalStateMaterial`).
 *
 * Emits schema-valid `lab-result/0.4` and hash-chained `lab-audit/0.4` records
 * matching `Noema-Specs/specs/lab-result.schema.json` and
 * `Noema-Specs/specs/lab-audit-record.schema.json`, preserves failed and absent
 * controls honestly, and enforces a fail-closed recursive zero-secret guard.
 */

import { enrichEntity } from "./actions";
import { canonicalStateMaterial } from "./canonical-state";
import { sha256Hex, stableStringify } from "./genesis";
import { EMAIL_SOURCE, hasSecretPattern, leakCheckViews } from "./leak-patterns";
import {
  createResearchCheckpoint,
  createScriptedController,
  runCounterfactualTrial,
  type CheckpointInput,
  type CounterfactualTrialResult,
  type LabArmResult,
  type LabController,
  type LabControllerAction,
  type LabIntervention,
  type LabTrajectoryMetrics,
  type ResearchCheckpoint,
} from "./research-lab";
import type { Checkpoint, PlayerPrincipal } from "./types";
import { isSafeInWorldOwnerId } from "./study-export-policy";
import { resumeFromCheckpoint, type ApplyWorldCommandOptions, type WorldRuntime } from "./world-actions";

export const LAB_RESULT_SCHEMA_VERSION = "lab-result/0.4" as const;
export const LAB_AUDIT_SCHEMA_VERSION = "lab-audit/0.4" as const;
export const LAB_SYSTEM_ACTOR = "system.psr2_ts_lab_runner" as const;

const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const SHA256_PATTERN = /^sha256:[a-fA-F0-9]{64}$/;
const ALLOWED_EMAIL_DOMAINS = new Set<string>(["example.com", "users.noreply.github.com"]);
const EMAIL_RE = new RegExp(`\\b${EMAIL_SOURCE}\\b`, "g");
const HOST_PATH_RE = /(?:^|[\s"'(=])(?:\/(?:home|Users|var|etc)\/\S+|[A-Za-z]:\\Users\\\S+)/;
const EXTRA_INLINE_SECRET_RE =
  /\b(?:operator_owner_id|raw_owner_id|supabase_owner_id|account_owner_id|credential|credentials|authorization)\s*[:=]\s*(?!["']?\[REDACTED\]["']?(?=$|[\s,;}\]]))[^\s,;}\]]+/i;
const INLINE_OWNER_ID_ASSIGN_RE = /\bowner_id\s*[:=]\s*["']?([^\s"',;}\]]+)/gi;

const FORBIDDEN_SECRET_KEYS = new Set<string>([
  "owner_id",
  "operator_owner_id",
  "raw_owner_id",
  "supabase_owner_id",
  "owner_email",
  "raw_email",
  "operator_email",
  "user_email",
  "email",
  "credential",
  "credentials",
  "authorization",
  "auth_header",
  "bearer",
  "bearer_token",
  "access_token",
  "refresh_token",
  "session_token",
  "admin_token",
  "resume_token",
  "id_token",
  "token",
  "token_hash",
  "api_key",
  "apikey",
  "secret",
  "client_secret",
  "signing_secret",
  "service_role_key",
  "supabase_service_role_key",
  "password",
  "passwd",
  "private_key",
  "connect_code",
  "device_code",
  "private_inbox",
  "inbox_messages",
  "private_cognition",
  "controller_prompt",
  "system_prompt",
  "hidden_prompt",
  "chain_of_thought",
  "direct_message_body",
  "cookie",
  "jwt",
]);

const FORBIDDEN_KEY_PATTERN =
  /(?:^|_)(?:owner_id|credential|credentials|authorization|bearer|password|passwd|api_key|apikey|secret|private_key|access_token|refresh_token|session_token|admin_token|resume_token|connect_code|device_code|token_hash|private_inbox|inbox_messages|private_cognition|controller_prompt|system_prompt|hidden_prompt|chain_of_thought|direct_message_body|raw_email)(?:$|_)/i;

export interface SerializedLabController {
  principal: PlayerPrincipal;
  script: Array<LabControllerAction | LabControllerAction[] | null>;
}

export type LabControllerInput = LabController | SerializedLabController;

export interface TsLabControlOptions {
  include_sham_control?: boolean;
  sham_intervention?: LabIntervention | null;
  include_ablation?: boolean;
  verify_replication?: boolean;
}

export interface TsLabAblationSpec {
  experiment_id?: string;
  source_intent_id?: string;
  source_candidate_ids?: string[];
  seed?: string;
  steps?: number;
  base_now_ms?: number;
  admission?: ApplyWorldCommandOptions["admission"];
  checkpoint?: CheckpointInput;
  world_state?: WorldRuntime;
  controllers: LabControllerInput[];
  interventions?: LabIntervention[];
  controls?: TsLabControlOptions;
  metadata?: Record<string, unknown>;
  source_filenames?: string[];
}

export type LabExecutionStatus =
  | "DRAFT"
  | "VALIDATED"
  | "READY"
  | "RUNNING"
  | "COMPLETE"
  | "INVALID"
  | "ABORTED"
  | "PARTIAL"
  | "NOT_COMPUTABLE"
  | "QUARANTINED";

export type LabInterpretation =
  | "SUPPORTED"
  | "PARTIALLY_SUPPORTED"
  | "NOT_SUPPORTED"
  | "INCONCLUSIVE";

export type LabClaimLabel = "OBSERVED" | "INFERRED" | "SPECULATIVE" | "NOT_COMPUTABLE";

export type LabCompilerReadiness = "READY" | "NOT_READY" | "REJECTED";

export type LabAuditEventKind =
  | "DESIGN_VALIDATION"
  | "FORK_CREATION"
  | "INTERVENTION_APPLY"
  | "CONTROL_EXECUTION"
  | "RUN_START"
  | "RUN_END"
  | "DIVERGENCE"
  | "METRIC_CALCULATION"
  | "REPLICATION_COMPARISON"
  | "RESULT_CLASSIFICATION"
  | "CANDIDATE_HANDOFF"
  | "STATE_TRANSITION"
  | "PLAN_GENERATION";

export interface LabResultRecord {
  schema_version: typeof LAB_RESULT_SCHEMA_VERSION;
  lab_result_id: string;
  experiment_id: string;
  source_intent_id: string;
  source_candidate_ids: string[];
  run_ids: string[];
  control_outcomes: Record<string, unknown>;
  intervention_outcomes: Record<string, unknown>;
  replication_outcomes: Record<string, unknown>;
  generalization_outcomes: Record<string, unknown>;
  supporting_evidence: unknown[];
  counterevidence: unknown[];
  confounds: unknown[];
  execution_status: LabExecutionStatus;
  interpretation: LabInterpretation;
  claim_label: LabClaimLabel;
  compiler_readiness: LabCompilerReadiness;
  failed_experiments_retained: true;
  digest: string;
}

export interface LabAuditRecord {
  schema_version: typeof LAB_AUDIT_SCHEMA_VERSION;
  audit_id: string;
  experiment_id: string;
  event_kind: LabAuditEventKind;
  previous_state: string | null;
  new_state: string;
  reason_code: string;
  actor: string;
  evidence_refs: string[];
  cycle: number;
  occurred_at: string;
  previous_digest: string | null;
  digest: string;
  actor_or_system: string;
}

export interface TsLabAblationBundle {
  artifact_type: "psr2_ts_lab_ablation";
  execution_mode: "CANONICAL_TS_REPLAY";
  production_mutated: false;
  seed: string;
  replay_digest: string;
  bundle_digest: string;
  lab_result: LabResultRecord;
  lab_audit_record: LabAuditRecord;
  lab_audit_records: LabAuditRecord[];
  reproducibility_refs: {
    world_id: string;
    source_cycle: number;
    source_sequence: number;
    source_state_digest: string;
    steps: number;
    seed: string;
    fork_digests: Record<string, string>;
    replay_digest: string;
    lab_result_digest: string;
    audit_chain_digest: string;
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isRedactedPlaceholder(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (value === "[REDACTED]" || value === "") return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

function sanitizeId(raw: unknown, fallback: string): string {
  if (!isNonEmptyString(raw)) return fallback;
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_.:-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function sha256Digest(value: unknown): Promise<string> {
  return `sha256:${await sha256Hex(stableStringify(value))}`;
}

function hasDisallowedEmail(text: string): boolean {
  const views = leakCheckViews(text);
  if (views === null) return false;
  if (views === "OVERSIZED") return true;
  for (const view of views) {
    EMAIL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = EMAIL_RE.exec(view)) !== null) {
      if (!ALLOWED_EMAIL_DOMAINS.has(m[1].toLowerCase())) {
        return true;
      }
    }
  }
  return false;
}

function hasUnsafeInlineOwnerId(view: string): boolean {
  INLINE_OWNER_ID_ASSIGN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_OWNER_ID_ASSIGN_RE.exec(view)) !== null) {
    const val = m[1];
    if (val === "[REDACTED]") continue;
    if (!isSafeInWorldOwnerId(val)) return true;
  }
  return false;
}

export function containsSensitiveLabPattern(text: string, allowHostPath = false): boolean {
  if (!text) return false;
  if (hasSecretPattern(text) || hasDisallowedEmail(text)) return true;
  const views = leakCheckViews(text);
  if (views === "OVERSIZED") return true;
  if (views === null) return false;
  for (const view of views) {
    if (EXTRA_INLINE_SECRET_RE.test(view)) return true;
    if (hasUnsafeInlineOwnerId(view)) return true;
    if (!allowHostPath && HOST_PATH_RE.test(view)) return true;
  }
  return false;
}

function isForbiddenSecretKey(key: string): boolean {
  const norm = key.trim().toLowerCase().replace(/[-\s]+/g, "_");
  return FORBIDDEN_SECRET_KEYS.has(norm) || FORBIDDEN_KEY_PATTERN.test(norm);
}

/**
 * Fail-closed recursive zero-secret guard across all inputs, metadata, filenames, and outputs.
 */
export function assertZeroSecretsInLab(value: unknown, contextLabel = "lab_payload"): void {
  function walk(node: unknown, path: string): void {
    if (node === null || node === undefined || typeof node === "function") return;
    if (typeof node === "string") {
      if (containsSensitiveLabPattern(node)) {
        throw new Error(
          `PSR-2 TS Lab zero-secret guard failed (${contextLabel}): sensitive value pattern detected at ${path}`,
        );
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        walk(node[i], `${path}[${i}]`);
      }
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const childPath = `${path}.${k}`;
        if (containsSensitiveLabPattern(k)) {
          throw new Error(
            `PSR-2 TS Lab zero-secret guard failed (${contextLabel}): sensitive key pattern detected at ${path}.[redacted_key]`,
          );
        }
        const safeInWorldOwner = k === "owner_id" && isSafeInWorldOwnerId(v);
        if (isForbiddenSecretKey(k) && !isRedactedPlaceholder(v) && !safeInWorldOwner) {
          throw new Error(
            `PSR-2 TS Lab zero-secret guard failed (${contextLabel}): forbidden field "${k}" detected at ${childPath}`,
          );
        }
        walk(v, childPath);
      }
    }
  }
  walk(value, "$");
}

const FORBIDDEN_FILENAME_TOKENS = new Set<string>([
  "owner_id",
  "credential",
  "credentials",
  "authorization",
  "password",
  "passwd",
  "api_key",
  "apikey",
  "bearer",
  "secret",
  "private_key",
]);

function hasForbiddenFilenameToken(base: string): boolean {
  const lower = base.toLowerCase();
  const snakeTokens = lower.split(/[^a-z0-9_]+/).filter(Boolean);
  for (const tok of snakeTokens) {
    if (FORBIDDEN_FILENAME_TOKENS.has(tok)) return true;
    const parts = tok.split("_").filter(Boolean);
    for (let i = 0; i < parts.length; i += 1) {
      if (FORBIDDEN_FILENAME_TOKENS.has(parts[i])) return true;
      if (i + 1 < parts.length && FORBIDDEN_FILENAME_TOKENS.has(`${parts[i]}_${parts[i + 1]}`)) {
        return true;
      }
    }
  }
  return false;
}

export function assertSafeLabFilename(filePath: string, label = "filename"): void {
  if (!isNonEmptyString(filePath)) return;
  const trimmed = filePath.trim();
  const segments = trimmed.split(/[\\/]/);
  const base = segments[segments.length - 1] || trimmed;
  // Normalize underscore separators into spaces so canonical `hasSecretPattern`
  // from `./leak-patterns` catches underscore-prefixed keys without duplicating regexes.
  const baseNormalizedForScan = base.replace(/_/g, " ");
  if (
    containsSensitiveLabPattern(trimmed, true) ||
    containsSensitiveLabPattern(base, true) ||
    hasSecretPattern(baseNormalizedForScan) ||
    hasForbiddenFilenameToken(base)
  ) {
    throw new Error(
      `PSR-2 TS Lab zero-secret guard failed (${label}): sensitive pattern detected in filename`,
    );
  }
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
    throw new Error("PSR-2 TS Lab ablation requires at least one controller.");
  }
  return inputs.map((item) => {
    if ("decide" in item && typeof item.decide === "function") {
      return item;
    }
    const serialized = item as SerializedLabController;
    return createScriptedController(serialized.principal, serialized.script || []);
  });
}

function summarizeArmMetrics(arm: LabArmResult): {
  arm_id: string;
  role: string;
  applied_interventions: string[];
  final_cycle: number;
  final_sequence: number;
  metrics: LabTrajectoryMetrics;
} {
  return {
    arm_id: arm.arm_id,
    role: arm.role,
    applied_interventions: [...arm.applied_interventions],
    final_cycle: arm.final_cycle,
    final_sequence: arm.final_sequence,
    metrics: structuredClone(arm.metrics),
  };
}

async function appendAuditRecord(
  records: LabAuditRecord[],
  input: {
    experimentId: string;
    eventKind: LabAuditEventKind;
    previousState: string | null;
    newState: string;
    reasonCode: string;
    evidenceRefs: string[];
    cycle: number;
    occurredAt: string;
  },
): Promise<LabAuditRecord> {
  const previousDigest = records.length > 0 ? records[records.length - 1].digest : null;
  const auditIndex = records.length;
  const auditId = `audit.${sanitizeId(input.experimentId, "exp")}.${auditIndex}`;
  const core = {
    schema_version: LAB_AUDIT_SCHEMA_VERSION,
    audit_id: auditId,
    experiment_id: input.experimentId,
    event_kind: input.eventKind,
    previous_state: input.previousState,
    new_state: input.newState,
    reason_code: input.reasonCode,
    actor: LAB_SYSTEM_ACTOR,
    evidence_refs: input.evidenceRefs,
    cycle: Math.max(0, Math.floor(input.cycle)),
    occurred_at: input.occurredAt,
    previous_digest: previousDigest,
    actor_or_system: LAB_SYSTEM_ACTOR,
  };
  const digest = await sha256Digest(core);
  const record: LabAuditRecord = {
    ...core,
    digest,
  };
  records.push(record);
  return record;
}

/**
 * Execute a genuinely non-mocked TypeScript Lab counterfactual ablation trial
 * directly on `workers/noema/src/research-lab.ts`, returning schema-valid
 * `lab-result/0.4` and hash-chained `lab-audit/0.4` records.
 */
export async function runPsr2TsLabAblation(spec: TsLabAblationSpec): Promise<TsLabAblationBundle> {
  if (!isPlainObject(spec)) {
    throw new Error("PSR-2 TS Lab ablation spec must be a plain object.");
  }

  // 1. Fail-closed zero-secret scan across all inputs, filenames, metadata, world_state, and interventions.
  if (Array.isArray(spec.source_filenames)) {
    for (const fp of spec.source_filenames) {
      if (typeof fp !== "string") {
        throw new Error("PSR-2 TS Lab zero-secret guard failed (source_filename): filename must be a string");
      }
      assertSafeLabFilename(fp, "source_filename");
    }
  }
  const { source_filenames: _checkedFilenames, ...specPayload } = spec;
  assertZeroSecretsInLab(specPayload, "ts_lab_input");

  const controllers = resolveControllers(spec.controllers);
  const steps = Math.max(1, Math.floor(spec.steps ?? 4));
  const seed = isNonEmptyString(spec.seed) ? spec.seed.trim() : "psr2-ts-lab-seed-default";
  const baseNowMs =
    typeof spec.base_now_ms === "number" && Number.isFinite(spec.base_now_ms)
      ? Math.floor(spec.base_now_ms)
      : 1_700_000_000_000;
  const admission = spec.admission ?? "hosted";

  const includeShamControl = spec.controls?.include_sham_control !== false;
  const customShamIntervention = spec.controls?.sham_intervention ?? null;
  const rawInterventions = Array.isArray(spec.interventions) ? spec.interventions : [];
  const includeAblation = spec.controls?.include_ablation !== false && rawInterventions.length > 0;
  const verifyReplication = spec.controls?.verify_replication !== false;

  // 2. Preserve supplied Checkpoint verbatim (or capture a fresh immutable ResearchCheckpoint
  // when only a WorldRuntime is supplied). Never overwrite a supplied Checkpoint's snapshot
  // with a later `world_state`.
  let checkpoint: ResearchCheckpoint;
  let originalWorldBeforeDigest: string | null = null;
  let originalWorldRef: WorldRuntime | null = null;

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
      checkpoint = await preserveSuppliedCheckpoint(
        spec.checkpoint.checkpoint,
        spec.checkpoint.world,
      );
    } else if ("rooms" in spec.checkpoint && "players" in spec.checkpoint) {
      originalWorldRef = spec.checkpoint as WorldRuntime;
      originalWorldBeforeDigest = (await canonicalStateMaterial(originalWorldRef)).state_digest;
      checkpoint = await createResearchCheckpoint(
        hydrateWorldEntities(originalWorldRef),
        "psr2-ts-lab-checkpoint",
      );
    } else {
      const cp = spec.checkpoint as Checkpoint & { world_state?: WorldRuntime };
      const ws = cp.world_state ?? spec.world_state;
      if (!ws) {
        throw new Error("PSR-2 TS Lab ablation requires world_state or ResearchCheckpoint.");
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
      "psr2-ts-lab-checkpoint",
    );
  } else {
    throw new Error("PSR-2 TS Lab ablation requires either `checkpoint` or `world_state`.");
  }

  const experimentSeedDigest = await sha256Digest({
    source_state_digest: checkpoint.source_state_digest,
    world_id: checkpoint.world.world_id,
    steps,
    seed,
    base_now_ms: baseNowMs,
    interventions: rawInterventions.map((iv) => iv.intervention_id),
    controls: {
      include_sham_control: includeShamControl,
      sham_intervention_id: customShamIntervention?.intervention_id ?? null,
      include_ablation: includeAblation,
    },
  });

  const experimentId = sanitizeId(
    spec.experiment_id,
    `exp.psr2.${experimentSeedDigest.slice(7, 19)}`,
  );
  const sourceIntentId = sanitizeId(
    spec.source_intent_id,
    `intent.psr2.${experimentSeedDigest.slice(7, 19)}`,
  );
  const sourceCandidateIds =
    Array.isArray(spec.source_candidate_ids) && spec.source_candidate_ids.length > 0
      ? spec.source_candidate_ids.map((c, idx) => sanitizeId(c, `cand.psr2.${idx + 1}`))
      : [`cand.psr2.${experimentSeedDigest.slice(7, 19)}`];

  const auditRecords: LabAuditRecord[] = [];
  const baseIso = (offsetMs: number) => new Date(baseNowMs + offsetMs).toISOString();
  const startCycle = checkpoint.world.cycle;

  await appendAuditRecord(auditRecords, {
    experimentId,
    eventKind: "DESIGN_VALIDATION",
    previousState: "DRAFT",
    newState: "VALIDATED",
    reasonCode: "ZERO_SECRET_AND_CHECKPOINT_VALIDATED",
    evidenceRefs: [checkpoint.source_state_digest, ...sourceCandidateIds],
    cycle: startCycle,
    occurredAt: baseIso(0),
  });

  // 3. Execute real canonical TS counterfactual trial via `runCounterfactualTrial`.
  const primaryInterventions: LabIntervention[] = includeAblation ? rawInterventions : [];
  const primaryTrial: CounterfactualTrialResult = await runCounterfactualTrial(
    checkpoint,
    controllers,
    primaryInterventions,
    {
      steps,
      baseNowMs,
      admission,
    },
  );

  // If a custom sham intervention was supplied, run it through the REAL engine from the exact same checkpoint.
  let shamArm: LabArmResult | null = null;
  let shamDigestsEqual: boolean | null = null;
  let shamMetricsEqual: boolean | null = null;

  if (includeShamControl) {
    if (customShamIntervention && customShamIntervention.op !== "SHAM_NOOP") {
      const customShamTrial = await runCounterfactualTrial(
        checkpoint,
        controllers,
        [customShamIntervention],
        {
          steps,
          baseNowMs,
          admission,
        },
      );
      shamArm = {
        ...customShamTrial.arms.ablation,
        arm_id: "arm.sham_control",
        role: "SHAM_CONTROL",
      };
      shamDigestsEqual =
        primaryTrial.arms.baseline.metrics.state_digest === shamArm.metrics.state_digest &&
        primaryTrial.arms.baseline.metrics.event_chain_digest === shamArm.metrics.event_chain_digest;
      shamMetricsEqual =
        stableStringify(primaryTrial.arms.baseline.metrics) === stableStringify(shamArm.metrics);
    } else {
      shamArm = primaryTrial.arms.sham_control;
      shamDigestsEqual = primaryTrial.sham_equivalence.digests_equal;
      shamMetricsEqual = primaryTrial.sham_equivalence.metrics_equal;
    }
  }

  const baselineArm = primaryTrial.arms.baseline;
  const ablationArm = includeAblation ? primaryTrial.arms.ablation : null;

  const runIds: string[] = ["run.baseline"];
  if (includeShamControl && shamArm) runIds.push("run.sham_control");
  if (includeAblation && ablationArm) runIds.push("run.ablation");

  await appendAuditRecord(auditRecords, {
    experimentId,
    eventKind: "FORK_CREATION",
    previousState: "VALIDATED",
    newState: "RUNNING",
    reasonCode: "CANONICAL_TS_CHECKPOINT_FORKS_CREATED",
    evidenceRefs: [
      checkpoint.source_state_digest,
      baselineArm.metrics.state_digest,
      ...(shamArm ? [shamArm.metrics.state_digest] : []),
      ...(ablationArm ? [ablationArm.metrics.state_digest] : []),
    ],
    cycle: startCycle,
    occurredAt: baseIso(100),
  });

  const shamPassed = Boolean(includeShamControl && shamArm && shamDigestsEqual && shamMetricsEqual);
  const shamStatus = !includeShamControl
    ? "ABSENT"
    : shamPassed
      ? "PASSED"
      : "FAILED";

  const absentControls: string[] = [];
  const failedControls: string[] = [];
  if (!includeShamControl) absentControls.push("sham_control");
  else if (!shamPassed) failedControls.push("sham_control");
  if (!includeAblation) absentControls.push("ablation");

  await appendAuditRecord(auditRecords, {
    experimentId,
    eventKind: "CONTROL_EXECUTION",
    previousState: "RUNNING",
    newState: shamStatus === "FAILED" ? "CONTROL_FAILED" : shamStatus === "ABSENT" ? "CONTROL_ABSENT" : "CONTROLS_VERIFIED",
    reasonCode:
      shamStatus === "PASSED"
        ? "SHAM_CONTROL_INVARIANCE_VERIFIED"
        : shamStatus === "ABSENT"
          ? "SHAM_CONTROL_ABSENT"
          : "SHAM_CONTROL_DIVERGED",
    evidenceRefs: [
      baselineArm.metrics.state_digest,
      ...(shamArm ? [shamArm.metrics.state_digest] : []),
    ],
    cycle: baselineArm.final_cycle,
    occurredAt: baseIso(200),
  });

  const ablationDiverged = Boolean(ablationArm && primaryTrial.causal_delta.state_diverged);
  await appendAuditRecord(auditRecords, {
    experimentId,
    eventKind: "INTERVENTION_APPLY",
    previousState: auditRecords[auditRecords.length - 1].new_state,
    newState: !includeAblation
      ? "ABLATION_ABSENT"
      : ablationDiverged
        ? "ABLATION_DIVERGED"
        : "ABLATION_NO_EFFECT",
    reasonCode: !includeAblation
      ? "ABLATION_INTERVENTION_ABSENT"
      : ablationDiverged
        ? "CAUSAL_STATE_DIVERGENCE_OBSERVED"
        : "NO_STATE_DIVERGENCE_OBSERVED",
    evidenceRefs: [
      baselineArm.metrics.state_digest,
      ...(ablationArm ? [ablationArm.metrics.state_digest] : []),
    ],
    cycle: ablationArm ? ablationArm.final_cycle : baselineArm.final_cycle,
    occurredAt: baseIso(300),
  });

  // 4. Independent exact deterministic replication replay from the same checkpoint & seed.
  let replicationDigestsMatch = false;
  let primaryDigests: Record<string, string> = {
    baseline: baselineArm.metrics.state_digest,
    ...(shamArm ? { sham_control: shamArm.metrics.state_digest } : {}),
    ...(ablationArm ? { ablation: ablationArm.metrics.state_digest } : {}),
  };
  let replayDigests: Record<string, string> = {};

  if (verifyReplication) {
    runIds.push("run.replication");
    const replayTrial = await runCounterfactualTrial(
      checkpoint,
      controllers,
      primaryInterventions,
      {
        steps,
        baseNowMs,
        admission,
      },
    );
    let replayShamDigest: string | null = null;
    if (includeShamControl) {
      if (customShamIntervention && customShamIntervention.op !== "SHAM_NOOP") {
        const replayCustomSham = await runCounterfactualTrial(
          checkpoint,
          controllers,
          [customShamIntervention],
          {
            steps,
            baseNowMs,
            admission,
          },
        );
        replayShamDigest = replayCustomSham.arms.ablation.metrics.state_digest;
      } else {
        replayShamDigest = replayTrial.arms.sham_control.metrics.state_digest;
      }
    }

    replayDigests = {
      baseline: replayTrial.arms.baseline.metrics.state_digest,
      ...(replayShamDigest ? { sham_control: replayShamDigest } : {}),
      ...(includeAblation ? { ablation: replayTrial.arms.ablation.metrics.state_digest } : {}),
    };

    replicationDigestsMatch =
      stableStringify(primaryDigests) === stableStringify(replayDigests) &&
      baselineArm.metrics.event_chain_digest === replayTrial.arms.baseline.metrics.event_chain_digest &&
      (!ablationArm ||
        ablationArm.metrics.event_chain_digest === replayTrial.arms.ablation.metrics.event_chain_digest);

    await appendAuditRecord(auditRecords, {
      experimentId,
      eventKind: "REPLICATION_COMPARISON",
      previousState: auditRecords[auditRecords.length - 1].new_state,
      newState: replicationDigestsMatch ? "REPLICATION_REPRODUCED" : "REPLICATION_DIVERGED",
      reasonCode: replicationDigestsMatch
        ? "EXACT_REPLAY_DIGESTS_IDENTICAL"
        : "EXACT_REPLAY_DIGEST_MISMATCH",
      evidenceRefs: Object.values(replayDigests),
      cycle: baselineArm.final_cycle,
      occurredAt: baseIso(400),
    });
  }

  // Verify caller's source world was never mutated.
  if (originalWorldRef && originalWorldBeforeDigest) {
    const afterDigest = (await canonicalStateMaterial(originalWorldRef)).state_digest;
    if (afterDigest !== originalWorldBeforeDigest) {
      throw new Error("PSR-2 TS Lab invariant violated: source world was mutated during counterfactual replay.");
    }
  }

  // 5. Honest classification: preserve failed or absent controls without hiding or fabricating passes.
  const supportingEvidence: unknown[] = [];
  const counterevidence: unknown[] = [];
  const confounds: unknown[] = [];

  if (shamPassed) {
    supportingEvidence.push({
      kind: "sham_control_equivalence",
      baseline_state_digest: baselineArm.metrics.state_digest,
      sham_state_digest: shamArm?.metrics.state_digest ?? null,
      digests_equal: shamDigestsEqual,
      metrics_equal: shamMetricsEqual,
    });
  } else if (shamStatus === "FAILED") {
    counterevidence.push({
      kind: "sham_control_failed_invariance",
      baseline_state_digest: baselineArm.metrics.state_digest,
      sham_state_digest: shamArm?.metrics.state_digest ?? null,
      digests_equal: shamDigestsEqual,
      metrics_equal: shamMetricsEqual,
      reason: "SHAM_CONTROL_DIVERGED",
    });
    confounds.push("SHAM_CONTROL_CONTAMINATED");
  } else {
    counterevidence.push({
      kind: "sham_control_absent",
      reason: "SHAM_CONTROL_ABSENT",
    });
    confounds.push("MISSING_SHAM_CONTROL");
  }

  if (includeAblation && ablationArm) {
    if (ablationDiverged) {
      supportingEvidence.push({
        kind: "ablation_causal_divergence",
        baseline_state_digest: baselineArm.metrics.state_digest,
        ablation_state_digest: ablationArm.metrics.state_digest,
        applied_interventions: ablationArm.applied_interventions,
        causal_delta: primaryTrial.causal_delta,
      });
    } else {
      counterevidence.push({
        kind: "ablation_no_causal_divergence",
        baseline_state_digest: baselineArm.metrics.state_digest,
        ablation_state_digest: ablationArm.metrics.state_digest,
        applied_interventions: ablationArm.applied_interventions,
        causal_delta: primaryTrial.causal_delta,
      });
    }
  } else {
    counterevidence.push({
      kind: "ablation_absent",
      reason: "ABLATION_INTERVENTION_ABSENT",
    });
    confounds.push("MISSING_ABLATION_INTERVENTION");
  }

  if (verifyReplication) {
    if (replicationDigestsMatch) {
      supportingEvidence.push({
        kind: "exact_deterministic_replay",
        seed,
        primary_digests: primaryDigests,
        replay_digests: replayDigests,
      });
    } else {
      counterevidence.push({
        kind: "deterministic_replay_diverged",
        seed,
        primary_digests: primaryDigests,
        replay_digests: replayDigests,
      });
      confounds.push("NON_DETERMINISTIC_REPLAY");
    }
  } else {
    confounds.push("REPLICATION_NOT_EXECUTED");
  }

  let executionStatus: LabExecutionStatus = "COMPLETE";
  if (verifyReplication && !replicationDigestsMatch) {
    executionStatus = "INVALID";
  } else if (absentControls.length > 0 || !verifyReplication) {
    executionStatus = "PARTIAL";
  }

  let interpretation: LabInterpretation = "INCONCLUSIVE";
  if (
    executionStatus === "COMPLETE" &&
    shamPassed &&
    includeAblation &&
    replicationDigestsMatch
  ) {
    interpretation = ablationDiverged ? "SUPPORTED" : "NOT_SUPPORTED";
  }

  const claimLabel: LabClaimLabel =
    executionStatus === "COMPLETE" && shamPassed && replicationDigestsMatch
      ? "OBSERVED"
      : "NOT_COMPUTABLE";

  let compilerReadiness: LabCompilerReadiness = "NOT_READY";
  if (failedControls.length > 0 || (verifyReplication && !replicationDigestsMatch)) {
    compilerReadiness = "REJECTED";
  } else if (
    executionStatus === "COMPLETE" &&
    interpretation === "SUPPORTED" &&
    shamPassed &&
    replicationDigestsMatch
  ) {
    compilerReadiness = "READY";
  }

  const controlOutcomes: Record<string, unknown> = {
    baseline: {
      status: "PASSED",
      present: true,
      passed: true,
      ...summarizeArmMetrics(baselineArm),
    },
    sham_control: shamArm
      ? {
          status: shamStatus,
          present: true,
          passed: shamPassed,
          digests_equal: shamDigestsEqual,
          metrics_equal: shamMetricsEqual,
          reason: shamPassed ? "SHAM_EQUIVALENT_TO_BASELINE" : "SHAM_CONTROL_DIVERGED",
          ...summarizeArmMetrics(shamArm),
        }
      : {
          status: "ABSENT",
          present: false,
          passed: false,
          digests_equal: null,
          metrics_equal: null,
          state_digest: null,
          event_chain_digest: null,
          reason: "SHAM_CONTROL_ABSENT",
          metrics: null,
        },
    all_controls_passed: absentControls.length === 0 && failedControls.length === 0,
    absent_controls: absentControls,
    failed_controls: failedControls,
  };

  const interventionOutcomes: Record<string, unknown> = {
    execution_mode: primaryTrial.execution_mode,
    production_mutated: false,
    source_world_id: primaryTrial.source_world_id,
    source_cycle: checkpoint.checkpoint.cycle,
    source_sequence: checkpoint.checkpoint.sequence,
    source_state_digest: checkpoint.source_state_digest,
    steps: primaryTrial.steps,
    fork_digests: primaryDigests,
    ablation: ablationArm
      ? {
          status: ablationDiverged ? "PRESENT_DIVERGED" : "PRESENT_NO_EFFECT",
          present: true,
          state_diverged: ablationDiverged,
          causal_delta: primaryTrial.causal_delta,
          ...summarizeArmMetrics(ablationArm),
        }
      : {
          status: "ABSENT",
          present: false,
          state_diverged: false,
          applied_interventions: [],
          state_digest: null,
          event_chain_digest: null,
          causal_delta: null,
          metrics: null,
        },
  };

  const replicationOutcomes: Record<string, unknown> = {
    EXACT_REPLAY: !verifyReplication
      ? "NOT_EXECUTED"
      : replicationDigestsMatch
        ? "REPRODUCED"
        : "DIVERGED",
    deterministic_replay_verified: verifyReplication && replicationDigestsMatch,
    seed,
    primary_digests: primaryDigests,
    replay_digests: replayDigests,
    digests_match: verifyReplication ? replicationDigestsMatch : false,
  };

  const generalizationOutcomes: Record<string, unknown> = {
    evaluated: false,
    status: "NOT_EVALUATED_SINGLE_CHECKPOINT",
    scope: "SINGLE_WORLD_CHECKPOINT",
  };

  // Assemble strictly conformant `lab-result/0.4` (additionalProperties: false).
  const labResultCoreWithoutIds = {
    schema_version: LAB_RESULT_SCHEMA_VERSION,
    experiment_id: experimentId,
    source_intent_id: sourceIntentId,
    source_candidate_ids: sourceCandidateIds,
    run_ids: runIds,
    control_outcomes: controlOutcomes,
    intervention_outcomes: interventionOutcomes,
    replication_outcomes: replicationOutcomes,
    generalization_outcomes: generalizationOutcomes,
    supporting_evidence: supportingEvidence,
    counterevidence,
    confounds,
    execution_status: executionStatus,
    interpretation,
    claim_label: claimLabel,
    compiler_readiness: compilerReadiness,
    failed_experiments_retained: true as const,
  };
  const preResultDigest = await sha256Digest(labResultCoreWithoutIds);
  const labResultId = `labres.${preResultDigest.slice(7, 19)}`;
  const labResultCore = {
    ...labResultCoreWithoutIds,
    lab_result_id: labResultId,
  };
  const labResultDigest = await sha256Digest(labResultCore);

  const labResult: LabResultRecord = {
    schema_version: LAB_RESULT_SCHEMA_VERSION,
    lab_result_id: labResultId,
    experiment_id: experimentId,
    source_intent_id: sourceIntentId,
    source_candidate_ids: sourceCandidateIds,
    run_ids: runIds,
    control_outcomes: controlOutcomes,
    intervention_outcomes: interventionOutcomes,
    replication_outcomes: replicationOutcomes,
    generalization_outcomes: generalizationOutcomes,
    supporting_evidence: supportingEvidence,
    counterevidence,
    confounds,
    execution_status: executionStatus,
    interpretation,
    claim_label: claimLabel,
    compiler_readiness: compilerReadiness,
    failed_experiments_retained: true,
    digest: labResultDigest,
  };

  const terminalAuditRecord = await appendAuditRecord(auditRecords, {
    experimentId,
    eventKind: "RESULT_CLASSIFICATION",
    previousState: auditRecords[auditRecords.length - 1].new_state,
    newState: `${executionStatus}:${interpretation}:${compilerReadiness}`,
    reasonCode:
      compilerReadiness === "READY"
        ? "CAUSAL_ABLATION_SUPPORTED_AND_REPRODUCED"
        : compilerReadiness === "REJECTED"
          ? "CONTROL_OR_REPLAY_FAILED_RETAINED"
          : "INCONCLUSIVE_OR_NOT_SUPPORTED_RETAINED",
    evidenceRefs: [labResultDigest, ...Object.values(primaryDigests)],
    cycle: ablationArm ? ablationArm.final_cycle : baselineArm.final_cycle,
    occurredAt: baseIso(500),
  });

  const auditChainDigest = await sha256Digest(auditRecords);
  const replayDigest = await sha256Digest({
    source_state_digest: checkpoint.source_state_digest,
    seed,
    steps,
    fork_digests: primaryDigests,
    replay_digests: replayDigests,
  });

  const bundleCore = {
    artifact_type: "psr2_ts_lab_ablation" as const,
    execution_mode: "CANONICAL_TS_REPLAY" as const,
    production_mutated: false as const,
    seed,
    replay_digest: replayDigest,
    lab_result: labResult,
    lab_audit_record: terminalAuditRecord,
    lab_audit_records: auditRecords,
    reproducibility_refs: {
      world_id: primaryTrial.source_world_id,
      source_cycle: checkpoint.checkpoint.cycle,
      source_sequence: checkpoint.checkpoint.sequence,
      source_state_digest: checkpoint.source_state_digest,
      steps: primaryTrial.steps,
      seed,
      fork_digests: primaryDigests,
      replay_digest: replayDigest,
      lab_result_digest: labResultDigest,
      audit_chain_digest: auditChainDigest,
    },
  };
  const bundleDigest = await sha256Digest(bundleCore);

  const bundle: TsLabAblationBundle = {
    ...bundleCore,
    bundle_digest: bundleDigest,
  };

  // Final fail-closed defense-in-depth zero-secret scan over ALL emitted outputs.
  assertZeroSecretsInLab(bundle, "ts_lab_output");
  return bundle;
}

const LAB_RESULT_ALLOWED_KEYS = new Set<string>([
  "schema_version",
  "lab_result_id",
  "experiment_id",
  "source_intent_id",
  "source_candidate_ids",
  "run_ids",
  "control_outcomes",
  "intervention_outcomes",
  "replication_outcomes",
  "generalization_outcomes",
  "supporting_evidence",
  "counterevidence",
  "confounds",
  "execution_status",
  "interpretation",
  "claim_label",
  "compiler_readiness",
  "failed_experiments_retained",
  "digest",
]);

const LAB_RESULT_REQUIRED_KEYS = Array.from(LAB_RESULT_ALLOWED_KEYS);

const LAB_AUDIT_ALLOWED_KEYS = new Set<string>([
  "schema_version",
  "audit_id",
  "experiment_id",
  "event_kind",
  "previous_state",
  "new_state",
  "reason_code",
  "actor",
  "evidence_refs",
  "cycle",
  "occurred_at",
  "previous_digest",
  "digest",
  "actor_or_system",
]);

const LAB_AUDIT_REQUIRED_KEYS = [
  "schema_version",
  "audit_id",
  "experiment_id",
  "event_kind",
  "previous_state",
  "new_state",
  "reason_code",
  "actor",
  "evidence_refs",
  "cycle",
  "previous_digest",
  "digest",
  "actor_or_system",
];

/** Strict inline validator mirroring `Noema-Specs/specs/lab-result.schema.json`. */
export function validateLabResultRecord(obj: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ["must be a plain object"] };
  for (const k of Object.keys(obj)) {
    if (!LAB_RESULT_ALLOWED_KEYS.has(k)) errors.push(`unexpected property: ${k}`);
  }
  for (const k of LAB_RESULT_REQUIRED_KEYS) {
    if (!(k in obj)) errors.push(`missing required property: ${k}`);
  }
  if (obj.schema_version !== LAB_RESULT_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${LAB_RESULT_SCHEMA_VERSION}`);
  }
  for (const idField of ["lab_result_id", "experiment_id", "source_intent_id"]) {
    if (typeof obj[idField] !== "string" || !ID_PATTERN.test(obj[idField] as string)) {
      errors.push(`${idField} must match ^[A-Za-z0-9_.:-]+$`);
    }
  }
  for (const arrIdField of ["source_candidate_ids", "run_ids"]) {
    const arr = obj[arrIdField];
    if (!Array.isArray(arr) || arr.length < 1) {
      errors.push(`${arrIdField} must be non-empty array`);
    } else if (arr.some((item) => typeof item !== "string" || !ID_PATTERN.test(item))) {
      errors.push(`${arrIdField} items must match ^[A-Za-z0-9_.:-]+$`);
    }
  }
  for (const objField of [
    "control_outcomes",
    "intervention_outcomes",
    "replication_outcomes",
    "generalization_outcomes",
  ]) {
    if (!isPlainObject(obj[objField])) errors.push(`${objField} must be object`);
  }
  for (const arrField of ["supporting_evidence", "counterevidence", "confounds"]) {
    if (!Array.isArray(obj[arrField])) errors.push(`${arrField} must be array`);
  }
  if (
    ![
      "DRAFT",
      "VALIDATED",
      "READY",
      "RUNNING",
      "COMPLETE",
      "INVALID",
      "ABORTED",
      "PARTIAL",
      "NOT_COMPUTABLE",
      "QUARANTINED",
    ].includes(String(obj.execution_status))
  ) {
    errors.push("invalid execution_status");
  }
  if (
    !["SUPPORTED", "PARTIALLY_SUPPORTED", "NOT_SUPPORTED", "INCONCLUSIVE"].includes(
      String(obj.interpretation),
    )
  ) {
    errors.push("invalid interpretation");
  }
  if (!["OBSERVED", "INFERRED", "SPECULATIVE", "NOT_COMPUTABLE"].includes(String(obj.claim_label))) {
    errors.push("invalid claim_label");
  }
  if (!["READY", "NOT_READY", "REJECTED"].includes(String(obj.compiler_readiness))) {
    errors.push("invalid compiler_readiness");
  }
  if (obj.failed_experiments_retained !== true) {
    errors.push("failed_experiments_retained must be true");
  }
  if (typeof obj.digest !== "string" || !SHA256_PATTERN.test(obj.digest)) {
    errors.push("digest must be sha256:<64-hex>");
  }
  return { ok: errors.length === 0, errors };
}

/** Strict inline validator mirroring `Noema-Specs/specs/lab-audit-record.schema.json`. */
export function validateLabAuditRecord(obj: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ["must be a plain object"] };
  for (const k of Object.keys(obj)) {
    if (!LAB_AUDIT_ALLOWED_KEYS.has(k)) errors.push(`unexpected property: ${k}`);
  }
  for (const k of LAB_AUDIT_REQUIRED_KEYS) {
    if (!(k in obj)) errors.push(`missing required property: ${k}`);
  }
  if (obj.schema_version !== LAB_AUDIT_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${LAB_AUDIT_SCHEMA_VERSION}`);
  }
  for (const idField of ["audit_id", "experiment_id", "actor"]) {
    if (typeof obj[idField] !== "string" || !ID_PATTERN.test(obj[idField] as string)) {
      errors.push(`${idField} must match ^[A-Za-z0-9_.:-]+$`);
    }
  }
  if (
    ![
      "DESIGN_VALIDATION",
      "FORK_CREATION",
      "INTERVENTION_APPLY",
      "CONTROL_EXECUTION",
      "RUN_START",
      "RUN_END",
      "DIVERGENCE",
      "METRIC_CALCULATION",
      "REPLICATION_COMPARISON",
      "RESULT_CLASSIFICATION",
      "CANDIDATE_HANDOFF",
      "STATE_TRANSITION",
      "PLAN_GENERATION",
    ].includes(String(obj.event_kind))
  ) {
    errors.push("invalid event_kind");
  }
  if (obj.previous_state !== null && typeof obj.previous_state !== "string") {
    errors.push("previous_state must be string or null");
  }
  if (typeof obj.new_state !== "string") errors.push("new_state must be string");
  if (typeof obj.reason_code !== "string") errors.push("reason_code must be string");
  if (!Array.isArray(obj.evidence_refs) || obj.evidence_refs.some((r) => typeof r !== "string")) {
    errors.push("evidence_refs must be array of strings");
  }
  if (!Number.isInteger(obj.cycle) || (obj.cycle as number) < 0) {
    errors.push("cycle must be integer >= 0");
  }
  if (
    obj.previous_digest !== null &&
    (typeof obj.previous_digest !== "string" || !SHA256_PATTERN.test(obj.previous_digest))
  ) {
    errors.push("previous_digest must be sha256:<64-hex> or null");
  }
  if (typeof obj.digest !== "string" || !SHA256_PATTERN.test(obj.digest)) {
    errors.push("digest must be sha256:<64-hex>");
  }
  if (typeof obj.actor_or_system !== "string" || obj.actor_or_system.length < 1) {
    errors.push("actor_or_system must be non-empty string");
  }
  if (obj.occurred_at !== undefined && typeof obj.occurred_at !== "string") {
    errors.push("occurred_at must be ISO date-time string");
  }
  return { ok: errors.length === 0, errors };
}
