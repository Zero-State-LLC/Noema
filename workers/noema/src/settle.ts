import { hasLocalFrontier, isFrontierReceipt } from "./world-action-frontier";
import type { CommandEnvelope, CommandResult, Env, PlayerPrincipal } from "./types";
import { withoutReceiptBinding } from "./types";
import type { ResolvedTempoOutcome, UnsettledEvent, WorldRuntime } from "./world-actions";
import {
  canonicalEventDigest,
  canonicalStateDigestView,
  canonicalStateMaterial,
  canonicalWorldView,
} from "./canonical-state";
import { sha256Hex, stableStringify } from "./genesis";
import {
  computeCanonicalDelta,
  resolveCheckpointInterval,
  shouldPersistCheckpoint,
  type WorldStateDeltaPatch,
} from "./settlement-delta";

export interface SettlementEvent {
  event_id: string;
  event_type: string;
  sequence: number;
  cycle: number;
  world_id: string;
  player_id: string;
  controller_id: string;
  session_id: string;
  payload: Record<string, unknown>;
}

export type WorldHead = {
  world_id: string;
  sequence: number;
  cycle: number;
  genesis_id?: string | null;
  status: string;
  settlement_health: string;
  state_json: WorldRuntime;
  updated_at?: string;
  revision?: number;
  checkpoint_revision?: number | null;
  ledger_head_event_id?: string | null;
  state_digest?: string | null;
  writer_generation?: string | null;
  ledger_head_digest?: string | null;
};

export type CanonicalCommit =
  | { ok: true; revision: number; sequence: number; idempotent: boolean }
  | { ok: false; code: string };

/** Settlement failures that mean DO sequence drifted from the durable head. */
export const SOFT_SETTLEMENT_CODES = new Set([
  "NONCONTIGUOUS_SEQUENCE",
  "REVISION_MISMATCH",
  "EXPECTED_REVISION_MISMATCH",
  "SEQUENCE_GAP",
]);

/**
 * Structured CommandResult always travels as HTTP 200.
 * Clients must read `ok` / `error.code` — action failures are not transport errors.
 */
export function commandResultHttpStatus(_result: { ok?: boolean }): number {
  return 200;
}

export type SoftSettlementFailure = {
  mode: "soft_restore" | "incident";
  world: import("./world-actions").WorldRuntime | null;
  result: {
    ok: false;
    request_id: string;
    error: { code: string; message: string };
  };
  metaPatch: {
    status: "ACTIVE" | "INCIDENT";
    settlement_health: "HEALTHY" | "DEGRADED" | "BLOCKING";
    settlement_ok: boolean;
    revision?: number;
  };
};

/** CF Observability / wrangler log event. Search this literal to name the RPC class. */
export const SOFT_RESTORE_LOG_EVENT = "settlement_soft_restore";

export type SoftRestoreLog = {
  code: string;
  client_code: "SETTLEMENT_RESYNC";
  world_id: string;
  do_sequence: number | null;
  head_sequence: number | null;
  state_json_sequence: number | null;
  revision: number | null;
  writer_generation: string;
};

export function stateJsonSequence(head: WorldHead | null | undefined): number | null {
  const snap = head?.state_json;
  return snap && typeof snap === "object" && typeof snap.sequence === "number" ? snap.sequence : null;
}

export function softRestoreLog(input: {
  code: string;
  world_id: string;
  do_sequence?: number;
  head: WorldHead | null;
  writer_generation: string;
}): SoftRestoreLog {
  return {
    code: input.code,
    client_code: "SETTLEMENT_RESYNC",
    world_id: input.world_id,
    do_sequence: typeof input.do_sequence === "number" ? input.do_sequence : null,
    head_sequence: typeof input.head?.sequence === "number" ? input.head.sequence : null,
    state_json_sequence: stateJsonSequence(input.head),
    revision: typeof input.head?.revision === "number" ? input.head.revision : null,
    writer_generation: input.writer_generation,
  };
}

export function logSoftRestore(fields: SoftRestoreLog): void {
  console.warn(SOFT_RESTORE_LOG_EVENT, fields);
}

/** CF Observability / wrangler log event when restore clamps state_json.sequence to heads.sequence. */
export const HEAD_SEQUENCE_CLAMP_LOG_EVENT = "world_from_head_sequence_clamp";

export type HeadSequenceClampLog = {
  world_id: string;
  head_sequence: number;
  state_json_sequence: number;
  head_cycle: number | null;
  state_json_cycle: number | null;
};

/** Live DO sequence is not the durable head column. Head column is SoT. */
export function liveSequenceSkewedFromHead(
  liveSequence: number | undefined,
  headSequence: number | undefined,
): boolean {
  return typeof liveSequence === "number" && typeof headSequence === "number" && liveSequence !== headSequence;
}

function logHeadSequenceClamp(fields: HeadSequenceClampLog): void {
  console.warn(HEAD_SEQUENCE_CLAMP_LOG_EVENT, fields);
}

/**
 * Rapid PLAY can race the durable head into NONCONTIGUOUS_SEQUENCE.
 * When a head exists, restore it and ask the client to retry — do not INCIDENT.
 */
export async function resolveSoftSettlementFailure(input: {
  code: string;
  before: import("./world-actions").WorldRuntime;
  request_id: string;
  getHead: (worldId: string) => Promise<WorldHead | null>;
  writer_generation: string;
}): Promise<SoftSettlementFailure> {
  if (SOFT_SETTLEMENT_CODES.has(input.code)) {
    const head = await input.getHead(input.before.world_id);
    if (head && head.state_json && typeof head.sequence === "number") {
      const restored = worldFromHead(head, input.before);
      logSoftRestore(
        softRestoreLog({
          code: input.code,
          world_id: input.before.world_id,
          do_sequence: input.before.sequence,
          head,
          writer_generation: input.writer_generation,
        }),
      );
      return {
        mode: "soft_restore",
        world: restored,
        result: {
          ok: false,
          request_id: input.request_id,
          error: {
            code: "SETTLEMENT_RESYNC",
            message: "world head resynced after sequence drift; retry the command",
          },
        },
        metaPatch: {
          status: "ACTIVE",
          settlement_health: "HEALTHY",
          settlement_ok: true,
          revision: typeof head.revision === "number" ? head.revision : undefined,
        },
      };
    }
  }
  return {
    mode: "incident",
    world: input.before,
    result: {
      ok: false,
      request_id: input.request_id,
      error: {
        code: input.code,
        message: "canonical settlement was not committed; world entered INCIDENT",
      },
    },
    metaPatch: {
      status: "INCIDENT",
      settlement_health: "BLOCKING",
      settlement_ok: false,
    },
  };
}

/** Observational candidates use evt.obs.* and must not enter the canonical RPC. */
export function canonicalEventsForCommit<T extends { event_id: string }>(
  events: T[] | undefined | null,
): T[] {
  return (events || []).filter((event) => !event.event_id.startsWith("evt.obs."));
}

function restBase(env: Env): { url: string; key: string } | null {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ""), key };
}

/**
 * Best-effort durable settle to Supabase Postgres via REST.
 * No-ops when service role is unset (local Stage 0 without secrets).
 * Idempotent on event_id when a unique constraint exists.
 */
export async function settleEvent(env: Env, principal: PlayerPrincipal, ev: SettlementEvent): Promise<boolean> {
  if (isFrontierReceipt(ev.event_type)) return false;
  const rest = restBase(env);
  if (!rest) return false;
  const { url, key } = rest;

  const body = {
    event_id: ev.event_id,
    event_type: ev.event_type,
    sequence: ev.sequence,
    cycle: ev.cycle,
    world_id: ev.world_id,
    player_id: ev.player_id,
    controller_id: principal.controller_id,
    session_id: principal.session_id,
    payload: ev.payload,
    settled_at: new Date().toISOString(),
  };

  try {
    const res = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/noema_settled_events?on_conflict=event_id`,
      {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(body),
      },
    );
    if (res.ok || res.status === 409) return true;
    // Table not applied yet: do not fail-close PLAY. Events still settle.
    if (res.status === 404 || res.status === 406) return true;
    return false;
  } catch {
    return false;
  }
}

/** Settle Genesis activation (admin). Uses synthetic principal ids for audit trail. */
export async function settleGenesisActivation(
  env: Env,
  payload: {
    genesis_id: string;
    world_id: string;
    cycle0_digest: string;
    world_seed: string;
    profile_id: string;
    story_seed_ids: string[];
    admin_session_id: string;
  },
): Promise<{ settled: boolean; settlement_id: string }> {
  const settlement_id = `settlement.${payload.genesis_id}`;
  const fakePrincipal: PlayerPrincipal = {
    player_id: "system.genesis",
    agent_id: "system.genesis",
    session_id: payload.admin_session_id,
    controller_id: "ctrl.admin.operator",
    controller_type: "hybrid",
    scopes: ["noema.world.admin"],
    protocol_version: "1",
    authentication_context: "operator_token",
  };
  const settled = await settleEvent(env, fakePrincipal, {
    event_id: settlement_id,
    event_type: "GENESIS_ACTIVATED",
    sequence: 0,
    cycle: 0,
    world_id: payload.world_id,
    player_id: "system.genesis",
    controller_id: "ctrl.admin.operator",
    session_id: payload.admin_session_id,
    payload: {
      genesis_id: payload.genesis_id,
      cycle0_digest: payload.cycle0_digest,
      world_seed: payload.world_seed,
      profile_id: payload.profile_id,
      story_seed_ids: payload.story_seed_ids,
      activated_at: new Date().toISOString(),
    },
  });
  return { settled, settlement_id };
}

/** Restore only when the DO has no world. Never clobber a live copy. */
export function shouldRestoreFromHead(stored: WorldRuntime | null | undefined): boolean {
  return !stored;
}

/** Cold hydrate: use the durable snapshot, or fail closed when a configured head read failed. */
export function worldAfterHeadRead(input: {
  stored: WorldRuntime | null | undefined;
  read: WorldHeadRead;
  fallback: WorldRuntime;
  supabaseConfigured: boolean;
}): { ok: true; world: WorldRuntime } | { ok: false; code: "SETTLEMENT_RESYNC" } {
  if (!shouldRestoreFromHead(input.stored)) {
    return { ok: true, world: input.stored || input.fallback };
  }
  if (!input.supabaseConfigured) {
    return { ok: true, world: worldFromHead(null, input.fallback) };
  }
  if (!input.read.ok) return { ok: false, code: "SETTLEMENT_RESYNC" };
  return { ok: true, world: worldFromHead(input.read.head, input.fallback) };
}

export const HEAD_READ_RESYNC_MESSAGE =
  "world head unavailable after a durable head read failure; retry the command";

/** Hydrate from head.state_json, then clamp sequence/cycle to the head columns (SoT). */
export function worldFromHead(
  head: WorldHead | null,
  fallback: WorldRuntime,
): WorldRuntime {
  if (!head) return fallback;
  const snap = head.state_json;
  if (!snap || typeof snap !== "object" || !snap.rooms) return fallback;
  if (typeof head.sequence !== "number") return snap;
  const jsonSequence = typeof snap.sequence === "number" ? snap.sequence : null;
  const jsonCycle = typeof snap.cycle === "number" ? snap.cycle : null;
  if (jsonSequence !== null && jsonSequence !== head.sequence) {
    logHeadSequenceClamp({
      world_id: head.world_id,
      head_sequence: head.sequence,
      state_json_sequence: jsonSequence,
      head_cycle: typeof head.cycle === "number" ? head.cycle : null,
      state_json_cycle: jsonCycle,
    });
  }
  return {
    ...snap,
    sequence: head.sequence,
    cycle: typeof head.cycle === "number" ? head.cycle : snap.cycle,
  };
}

export async function putWorldHead(
  env: Env,
  head: Omit<WorldHead, "updated_at">,
): Promise<boolean> {
  const rest = restBase(env);
  if (!rest) return false;
  try {
    const res = await fetch(`${rest.url}/rest/v1/noema_world_heads?on_conflict=world_id`, {
      method: "POST",
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        world_id: head.world_id,
        sequence: head.sequence,
        cycle: head.cycle,
        genesis_id: head.genesis_id ?? null,
        status: head.status,
        settlement_health: head.settlement_health,
        state_json: head.state_json,
        revision: head.revision ?? 0,
        ledger_head_event_id: head.ledger_head_event_id ?? null,
        state_digest: head.state_digest ?? null,
        writer_generation: head.writer_generation ?? null,
        updated_at: new Date().toISOString(),
      }),
    });
    if (res.ok || res.status === 409) return true;
    // Table not applied yet: do not fail-close PLAY. Events still settle.
    if (res.status === 404 || res.status === 406) return true;
    return false;
  } catch {
    return false;
  }
}

export type CanonicalHeadPulse = {
  head_present: boolean;
  head_revision: number | null;
  head_sequence: number | null;
  head_cycle: number | null;
  do_sequence: number | null;
  do_cycle: number | null;
  do_revision: number | null;
  state_json_sequence: number | null;
  do_ne_head: boolean;
  head_ne_state_json: boolean;
  /** Empty when aligned or head absent. Read-only diagnose string for ops. */
  mismatch: string | null;
};

export type HeadSequenceCheck = {
  head_sequence: number | null;
  state_json_sequence: number | null;
  do_sequence: number | null;
  do_ne_head: boolean;
  head_ne_state_json: boolean;
  mismatch: string | null;
};

/** Compare durable `noema_world_heads.sequence` to DO / `state_json.sequence`. Does not mutate. */
export function compareHeadSequences(
  head: WorldHead | null | undefined,
  live: { sequence?: number },
): HeadSequenceCheck {
  const head_sequence = typeof head?.sequence === "number" ? head.sequence : null;
  const json_sequence = stateJsonSequence(head);
  const do_sequence = typeof live.sequence === "number" ? live.sequence : null;
  const do_ne_head = head_sequence !== null && do_sequence !== null && head_sequence !== do_sequence;
  const head_ne_state_json =
    head_sequence !== null && json_sequence !== null && head_sequence !== json_sequence;
  const parts: string[] = [];
  if (do_ne_head) {
    parts.push(`DO sequence ${do_sequence} ≠ durable head sequence ${head_sequence}`);
  }
  if (head_ne_state_json) {
    parts.push(`durable head sequence ${head_sequence} ≠ state_json.sequence ${json_sequence}`);
  }
  return {
    head_sequence,
    state_json_sequence: json_sequence,
    do_sequence,
    do_ne_head,
    head_ne_state_json,
    mismatch: parts.length ? parts.join("; ") : null,
  };
}

/** Admin-only counters. Never includes state_json, players, or genesis inputs. */
export function summarizeCanonicalHead(
  head: WorldHead | null | undefined,
  live: { sequence?: number; cycle?: number; revision?: number | null },
): CanonicalHeadPulse {
  const check = compareHeadSequences(head, live);
  return {
    head_present: Boolean(head && typeof head.sequence === "number"),
    head_revision: typeof head?.revision === "number" ? head.revision : null,
    head_sequence: check.head_sequence,
    head_cycle: typeof head?.cycle === "number" ? head.cycle : null,
    do_sequence: check.do_sequence,
    do_cycle: typeof live.cycle === "number" ? live.cycle : null,
    do_revision: typeof live.revision === "number" ? live.revision : null,
    state_json_sequence: check.state_json_sequence,
    do_ne_head: check.do_ne_head,
    head_ne_state_json: check.head_ne_state_json,
    mismatch: check.mismatch,
  };
}

/** Explicit head columns. Never `select=*`, never `canonical_state_json`. */
export const WORLD_HEAD_META_SELECT = [
  "world_id",
  "sequence",
  "cycle",
  "genesis_id",
  "status",
  "settlement_health",
  "updated_at",
  "revision",
  "ledger_head_event_id",
  "state_digest",
  "writer_generation",
  "ledger_head_digest",
].join(",");

export const WORLD_HEAD_STATE_SELECT = `${WORLD_HEAD_META_SELECT},state_json`;

export const HEAD_READ_BACKOFF_MS = 1_000;
export const HEAD_READ_BACKOFF_CAP_MS = 30_000;
/** Bounded fetch timeout for head reads so hung upstream reads cannot stall single-flight WATCH waiters. */
export const HEAD_READ_TIMEOUT_MS = 5_000;

export type WorldHeadReadMode = "meta" | "state";

export type WorldHeadRead =
  | { ok: true; head: WorldHead | null }
  | { ok: false; code: "SETTLEMENT_UNCONFIGURED" | "SETTLEMENT_RESYNC" | "SETTLEMENT_UNCERTAIN" };

export type WorldHeadReadClock = {
  now: () => number;
  sleep?: (ms: number) => Promise<void>;
  random: () => number;
};

const defaultWorldHeadReadClock: WorldHeadReadClock = {
  now: () => Date.now(),
  random: () => Math.random(),
};

let worldHeadReadClock: WorldHeadReadClock = defaultWorldHeadReadClock;
let headReadTimeoutMsOverride: number | null = null;

type HeadReadCircuit = { failures: number; retryAt: number };
const worldHeadReadCircuits = new Map<string, HeadReadCircuit>();

export function configureWorldHeadReadForTests(next: WorldHeadReadClock | null): void {
  worldHeadReadClock = next ?? defaultWorldHeadReadClock;
}

export function configureWorldHeadReadTimeoutForTests(timeoutMs: number | null): void {
  headReadTimeoutMsOverride = timeoutMs;
}

export function resetWorldHeadReadCircuitForTests(): void {
  worldHeadReadCircuits.clear();
  worldHeadReadClock = defaultWorldHeadReadClock;
  headReadTimeoutMsOverride = null;
}

async function withHeadReadTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMsOverride?: number,
): Promise<T> {
  const timeoutMs = timeoutMsOverride ?? headReadTimeoutMsOverride ?? HEAD_READ_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new DOMException("Head read timed out", "AbortError");
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    const work = operation(controller.signal);
    work.catch(() => {});
    return await Promise.race([work, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function jitteredHeadReadDelay(baseMs: number): number {
  const capped = Math.min(baseMs, HEAD_READ_BACKOFF_CAP_MS);
  return Math.floor(capped * (0.5 + 0.5 * worldHeadReadClock.random()));
}

function worldHeadCircuitOpen(worldId: string): boolean {
  const entry = worldHeadReadCircuits.get(worldId);
  return Boolean(entry && worldHeadReadClock.now() < entry.retryAt);
}

function recordWorldHeadReadFailure(worldId: string): void {
  const prev = worldHeadReadCircuits.get(worldId);
  const failures = Math.min((prev?.failures ?? 0) + 1, 16);
  const base = HEAD_READ_BACKOFF_MS * 2 ** (failures - 1);
  worldHeadReadCircuits.set(worldId, {
    failures,
    retryAt: worldHeadReadClock.now() + jitteredHeadReadDelay(base),
  });
}

function recordWorldHeadReadSuccess(worldId: string): void {
  worldHeadReadCircuits.delete(worldId);
}

/** When a per-world head-read circuit is open, the instant a probe is allowed. */
export function nextWorldHeadReadRetryAt(worldId: string): number | null {
  const entry = worldHeadReadCircuits.get(worldId);
  if (!entry || worldHeadReadClock.now() >= entry.retryAt) return null;
  return entry.retryAt;
}

function retryableHeadReadFailure(status: number, body: unknown): boolean {
  if (status >= 500) return true;
  return Boolean(
    body &&
      typeof body === "object" &&
      (body as { code?: unknown }).code === "57014",
  );
}

export async function readWorldHead(
  env: Env,
  worldId: string,
  options?: { mode?: WorldHeadReadMode; strict?: boolean; timeoutMs?: number },
): Promise<WorldHeadRead> {
  const rest = restBase(env);
  if (!rest) return { ok: false, code: "SETTLEMENT_UNCONFIGURED" };
  if (worldHeadCircuitOpen(worldId)) return { ok: false, code: "SETTLEMENT_RESYNC" };
  const mode = options?.mode ?? "state";
  const select = mode === "meta" ? WORLD_HEAD_META_SELECT : WORLD_HEAD_STATE_SELECT;
  try {
    return await withHeadReadTimeout(async (signal) => {
      const res = await fetch(
        `${rest.url}/rest/v1/noema_world_heads?world_id=eq.${encodeURIComponent(worldId)}&select=${select}`,
        {
          headers: {
            apikey: rest.key,
            Authorization: `Bearer ${rest.key}`,
            Accept: "application/json",
          },
          signal,
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as WorldHead[];
        if (Array.isArray(rows)) {
          recordWorldHeadReadSuccess(worldId);
          // #999 strict mode: a present row must be exactly this world's well-formed
          // snapshot; a malformed or cross-world row is uncertain, never absence.
          if (!options?.strict || rows.length === 0) return { ok: true, head: rows[0] ?? null };
          const head = rows[0];
          if (
            rows.length === 1 && head?.world_id === worldId &&
            Number.isSafeInteger(head.revision) && head.revision! >= 0 &&
            Number.isSafeInteger(head.sequence) && head.sequence >= 0 &&
            (mode === "meta" || (
              head.state_json?.world_id === worldId &&
              head.state_json.rooms && typeof head.state_json.rooms === "object" &&
              !Array.isArray(head.state_json.rooms)
            ))
          ) return { ok: true, head };
          return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
        }
      }
      const body = await res.json().catch(() => null);
      if (retryableHeadReadFailure(res.status, body)) {
        recordWorldHeadReadFailure(worldId);
      }
      return { ok: false, code: "SETTLEMENT_RESYNC" };
    }, options?.timeoutMs);
  } catch {
    recordWorldHeadReadFailure(worldId);
    return { ok: false, code: "SETTLEMENT_RESYNC" };
  }
}

/** State-mode convenience. Errors and an open circuit return null; prefer `readWorldHead`. */
export async function getWorldHead(env: Env, worldId: string): Promise<WorldHead | null> {
  const read = await readWorldHead(env, worldId, { mode: "state" });
  return read.ok ? read.head : null;
}

export type CommandReceiptBinding = {
  actor_id: string;
  idempotency_key: string;
  intent_digest: string;
  settlement_id: string;
};

type ReceiptFound = {
  ok: true;
  revision: number;
  sequence: number;
  idempotent: boolean;
  outcome: CommandResult;
};
type ReceiptFailure = { ok: false; code: string };
export type CommandReceiptLookup = ReceiptFound | ReceiptFailure | { ok: true; missing: true };

export async function commandReceiptBinding(
  worldId: string, actorId: string, envelope: CommandEnvelope,
): Promise<CommandReceiptBinding> {
  const key = envelope.idempotency_key || envelope.request_id;
  const intent = stableStringify({
    command: envelope.command.trim().toUpperCase(),
    arguments: envelope.arguments || {},
    client_action_sequence: envelope.client_action_sequence ?? null,
    protocol_version: envelope.protocol_version ?? "1",
  });
  return {
    actor_id: actorId,
    idempotency_key: key,
    intent_digest: `sha256:${await sha256Hex(intent)}`,
    settlement_id: `command.${await sha256Hex(stableStringify([worldId, actorId, key]))}`,
  };
}

function receiptArgs(receipt: CommandReceiptBinding) {
  return {
    p_actor_id: receipt.actor_id,
    p_idempotency_key: receipt.idempotency_key,
    p_intent_digest: receipt.intent_digest,
  };
}

function parseReceipt(body: Record<string, unknown> | null, idempotent: boolean): ReceiptFound | ReceiptFailure {
  const outcome = body?.outcome as CommandResult | undefined;
  if (
    body?.ok !== true ||
    typeof body.revision !== "number" || !Number.isSafeInteger(body.revision) || body.revision < 1 ||
    typeof body.sequence !== "number" || !Number.isSafeInteger(body.sequence) || body.sequence < 0 ||
    body.idempotent !== idempotent ||
    outcome?.ok !== true || typeof outcome.request_id !== "string"
  ) {
    return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
  }
  return {
    ok: true, revision: body.revision, sequence: body.sequence, idempotent, outcome,
  };
}

export async function getCommandReceipt(
  env: Env, worldId: string, receipt: CommandReceiptBinding,
): Promise<CommandReceiptLookup> {
  const rest = restBase(env);
  if (!rest) return { ok: false, code: "SETTLEMENT_UNCONFIGURED" };
  try {
    const response = await fetch(`${rest.url}/rest/v1/rpc/noema_get_command_settlement`, {
      method: "POST",
      headers: { apikey: rest.key, Authorization: `Bearer ${rest.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_world_id: worldId, ...receiptArgs(receipt) }),
    });
    const body = await response.json() as Record<string, unknown> | null;
    if (!response.ok) return { ok: false, code: rpcFailureCode(body, response.status) };
    return body === null ? { ok: true, missing: true } : parseReceipt(body, true);
  } catch {
    return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
  }
}

type CommandHead = Pick<WorldHead, "revision" | "writer_generation" | "sequence" | "ledger_head_digest">;
export async function getCommandHead(
  env: Env, worldId: string, options?: { timeoutMs?: number },
): Promise<{ ok: true; head: CommandHead | null } | ReceiptFailure> {
  const rest = restBase(env);
  if (!rest) return { ok: false, code: "SETTLEMENT_UNCONFIGURED" };
  try {
    return await withHeadReadTimeout(async (signal) => {
      const response = await fetch(
        `${rest.url}/rest/v1/noema_world_heads?world_id=eq.${encodeURIComponent(worldId)}&select=revision,writer_generation,sequence,ledger_head_digest`,
        {
          headers: { apikey: rest.key, Authorization: `Bearer ${rest.key}`, Accept: "application/json" },
          signal,
        },
      );
      if (response.ok) {
        const rows = await response.json() as CommandHead[];
        if (Array.isArray(rows)) {
          if (rows.length === 0) return { ok: true as const, head: null };
          const head = rows[0];
          if (
            rows.length === 1 && head && Number.isSafeInteger(head.revision) && head.revision! >= 0 &&
            Number.isSafeInteger(head.sequence) && head.sequence >= 0 &&
            (head.writer_generation === null || typeof head.writer_generation === "string") &&
            (head.ledger_head_digest === null || typeof head.ledger_head_digest === "string")
          ) return { ok: true as const, head };
        }
      }
      return { ok: false as const, code: "SETTLEMENT_UNCERTAIN" };
    }, options?.timeoutMs);
  } catch {
    // Absence must be established by a successful empty result.
  }
  return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
}

export type PeerCommandReceipt = {
  actor_id: string;
  idempotency_key: string;
  intent_digest: string;
  outcome: CommandResult;
};

const INTENT_DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const UTF8_ENCODER = new TextEncoder();

function utf8Hex(value: string): string {
  return Array.from(UTF8_ENCODER.encode(value), (b) => b.toString(16).padStart(2, "0")).join("");
}

function peerCanonicalSortKey(peer: Pick<PeerCommandReceipt, "actor_id" | "idempotency_key" | "intent_digest">): string {
  return `${utf8Hex(peer.actor_id)}:${utf8Hex(peer.idempotency_key)}:${peer.intent_digest}`;
}

/**
 * Deterministically sort co-resolved peer receipts by canonical UTF-8 hex identity
 * `(actor_id, idempotency_key, intent_digest)` so both Worker and PostgreSQL
 * (`COLLATE "C"`) produce identical ordering and binding digests.
 */
export function canonicalizePeerReceipts(
  peers: readonly PeerCommandReceipt[] | undefined | null,
): PeerCommandReceipt[] {
  if (!peers?.length) return [];
  return [...peers].sort((a, b) => {
    const ka = peerCanonicalSortKey(a);
    const kb = peerCanonicalSortKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

/**
 * Canonical SHA-256 digest of co-resolved peer receipts. Bit-for-bit identical to
 * PostgreSQL `public.noema_peer_receipts_binding_digest(p_peer_receipts)`.
 *
 * Trust assumption: the authenticated Cloudflare Worker Durable Object
 * (`NoemaWorldDO`) is the sole authority computing co-resolved peer receipts and
 * invoking `noema_commit_command_settlement` under the PostgreSQL `service_role`
 * credential. SQL verifies structural validity, atomic `command_identity`
 * uniqueness, and canonical `peer_receipts_digest` / `request_binding_digest`
 * equality on replay so retrying the same settlement with a mutated peer set is
 * rejected as `IDEMPOTENCY_CONFLICT`.
 */
export async function peerReceiptsBindingDigest(
  peers: readonly PeerCommandReceipt[] | undefined | null,
): Promise<string> {
  const canonical = canonicalizePeerReceipts(peers);
  const joined = canonical.map(peerCanonicalSortKey).join(",");
  return `sha256:${await sha256Hex(joined)}`;
}

/**
 * Canonical Worker-side settlement request binding digest covering the commit
 * envelope and canonicalized co-resolved `peer_receipts`.
 */
export async function settlementRequestBindingDigest(input: {
  world_id: string;
  expected_revision: number;
  writer_generation: string;
  genesis_id?: string | null;
  status: string;
  settlement_health: string;
  state_digest: string;
  events: ReadonlyArray<{ event_id: string; sequence: number; digest: string }>;
  peer_receipts?: readonly PeerCommandReceipt[] | null;
}): Promise<string> {
  const peerDigest = await peerReceiptsBindingDigest(input.peer_receipts);
  const material = stableStringify({
    world_id: input.world_id,
    expected_revision: input.expected_revision,
    writer_generation: input.writer_generation,
    genesis_id: input.genesis_id ?? null,
    status: input.status,
    settlement_health: input.settlement_health,
    state_digest: input.state_digest,
    events: input.events.map((e) => ({
      event_id: e.event_id,
      sequence: e.sequence,
      digest: e.digest,
    })),
    peer_receipts_digest: peerDigest,
  });
  return `sha256:${await sha256Hex(material)}`;
}

/**
 * Build durable SQL peer receipt entries for all successful co-resolved tempo
 * actors other than the primary command actor, in canonical deterministic order.
 *
 * Trust assumption: computed solely inside the authenticated `NoemaWorldDO`
 * before committing under PostgreSQL `service_role`.
 */
export async function buildPeerCommandReceipts(
  worldId: string,
  primary: Pick<CommandReceiptBinding, "actor_id" | "idempotency_key"> | null,
  outcomes: ResolvedTempoOutcome[],
): Promise<PeerCommandReceipt[]> {
  if (!outcomes.length) return [];
  const seen = new Set<string>();
  if (primary) {
    seen.add(`${primary.actor_id}::${primary.idempotency_key}`);
  }
  const peers: PeerCommandReceipt[] = [];
  for (const entry of outcomes) {
    if (!entry.player_id || !entry.idempotency_key) continue;
    if (entry.result?.ok !== true || typeof entry.result.request_id !== "string") continue;
    const scopeKey = `${entry.player_id}::${entry.idempotency_key}`;
    if (seen.has(scopeKey)) continue;
    let intentDigest = entry.receipt_intent_digest;
    if (!intentDigest || !INTENT_DIGEST_RE.test(intentDigest)) {
      if (!entry.envelope) continue;
      const bound = await commandReceiptBinding(worldId, entry.player_id, entry.envelope);
      intentDigest = bound.intent_digest;
    }
    seen.add(scopeKey);
    peers.push({
      actor_id: entry.player_id,
      idempotency_key: entry.idempotency_key,
      intent_digest: intentDigest,
      outcome: withoutReceiptBinding(structuredClone(entry.result)),
    });
  }
  return canonicalizePeerReceipts(peers);
}

type CanonicalCommitInput = {
  settlement_id: string;
  expected_revision: number;
  writer_generation: string;
  genesis_id?: string | null;
  status: string;
  settlement_health: string;
  world: WorldRuntime;
  /** Optional pre-command world snapshot used to emit an O(delta) patch on non-checkpoint ticks. */
  before_world?: WorldRuntime;
  /** Optional precomputed state digest of `before_world` to avoid double hashing. */
  previous_state_digest?: string | null;
  /** Optional caller-supplied delta patch (overrides automatic diffing). */
  delta_patch?: WorldStateDeltaPatch | null;
  principal: PlayerPrincipal;
  events: NonNullable<CommandResult["events"]>;
  previous_digest: string | null;
  allow_bootstrap?: boolean;
  force_checkpoint?: boolean;
  /** Optional in-memory hook reporting committed head metadata without changing wire return fields. */
  on_committed_head?: (info: {
    ledger_head_digest: string | null;
    state_digest?: string;
    is_checkpoint?: boolean;
    payload_bytes?: number;
    request_binding_digest?: string;
    peer_receipts_digest?: string;
  }) => void;
};

type CanonicalCommandReceiptArg = {
  binding: CommandReceiptBinding;
  outcome: CommandResult;
  peer_receipts?: PeerCommandReceipt[];
};

export function commitCanonicalSettlement(env: Env, input: CanonicalCommitInput): Promise<CanonicalCommit>;
export function commitCanonicalSettlement(
  env: Env, input: CanonicalCommitInput, command: CanonicalCommandReceiptArg,
): Promise<ReceiptFound | ReceiptFailure>;
/**
 * The only hosted mutation acknowledgement boundary.  The RPC owns the single
 * Postgres transaction; a failed or ambiguous response is never an ACK.
 */
export async function commitCanonicalSettlement(
  env: Env, input: CanonicalCommitInput, command?: CanonicalCommandReceiptArg,
): Promise<CanonicalCommit | ReceiptFound> {
  if (hasLocalFrontier(input.world) || (input.before_world && hasLocalFrontier(input.before_world)) ||
      input.events.some(event => isFrontierReceipt(event.event_type))) {
    return { ok: false, code: "LOCAL_FRONTIER_ONLY" };
  }
  const rest = restBase(env);
  if (!rest) return { ok: false, code: "SETTLEMENT_UNCONFIGURED" };
  try {
    const checkpointInterval = resolveCheckpointInterval(env.NOEMA_CHECKPOINT_INTERVAL);
    const persistStateCheckpoint = shouldPersistCheckpoint({
      checkpointInterval,
      expectedRevision: input.expected_revision,
      allowBootstrap: input.allow_bootstrap,
      forceCheckpoint: input.force_checkpoint,
    });
    const material = await canonicalStateDigestView(input.world);
    let previous = input.previous_digest;
    const events = [];
    for (const event of input.events) {
      const payload = event.payload || {};
      const digest = await canonicalEventDigest({
        world_id: input.world.world_id,
        sequence: event.sequence,
        cycle: input.world.cycle,
        event_id: event.event_id,
        event_type: event.event_type,
        payload,
        previous_digest: previous,
      });
      events.push({
        event_id: event.event_id,
        event_type: event.event_type,
        sequence: event.sequence,
        cycle: input.world.cycle,
        player_id: input.principal.player_id,
        controller_id: input.principal.controller_id,
        session_id: input.principal.session_id,
        payload,
        previous_digest: previous,
        digest,
      });
      previous = digest;
    }
    const deltaPatch: WorldStateDeltaPatch | null =
      !persistStateCheckpoint
        ? (input.delta_patch ??
          (input.before_world
            ? computeCanonicalDelta(canonicalWorldView(input.before_world), material.state_view, {
                base_revision: input.expected_revision,
                target_revision: input.expected_revision + 1,
                ...(input.previous_state_digest ? { base_digest: input.previous_state_digest } : {}),
                target_digest: material.state_digest,
              })
            : null))
        : null;
    const canonicalPeers = command ? canonicalizePeerReceipts(command.peer_receipts) : [];
    const peerReceiptsDigest = command ? await peerReceiptsBindingDigest(canonicalPeers) : undefined;
    const requestBindingDigest = await settlementRequestBindingDigest({
      world_id: input.world.world_id,
      expected_revision: input.expected_revision,
      writer_generation: input.writer_generation,
      genesis_id: input.genesis_id ?? null,
      status: input.status,
      settlement_health: input.settlement_health,
      state_digest: material.state_digest,
      events,
      peer_receipts: canonicalPeers,
    });
    const rpc = command ? "noema_commit_command_settlement" : "noema_commit_canonical_settlement";
    const requestPayload = JSON.stringify({
      p_settlement_id: input.settlement_id,
      p_world_id: input.world.world_id,
      p_expected_revision: input.expected_revision,
      p_writer_generation: input.writer_generation,
      p_genesis_id: input.genesis_id ?? null,
      p_status: input.status,
      p_settlement_health: input.settlement_health,
      p_state_json: persistStateCheckpoint ? material.state_view : null,
      p_canonical_state_json: null,
      p_state_digest: material.state_digest,
      p_events: events,
      p_allow_bootstrap: input.allow_bootstrap === true,
      ...(command && {
        ...receiptArgs(command.binding),
        p_outcome: command.outcome,
        ...(checkpointInterval > 1 || input.force_checkpoint === true
          ? { p_force_checkpoint: persistStateCheckpoint }
          : {}),
        ...(checkpointInterval > 1
          ? {
              p_is_checkpoint: persistStateCheckpoint,
              ...(deltaPatch ? { p_delta_patch: deltaPatch } : {}),
            }
          : {}),
        ...(canonicalPeers.length
          ? { p_peer_receipts: canonicalPeers }
          : {}),
      }),
    });
    const payloadBytes = new TextEncoder().encode(requestPayload).byteLength;
    const res = await fetch(`${rest.url}/rest/v1/rpc/${rpc}`, {
      method: "POST",
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        "Content-Type": "application/json",
      },
      body: requestPayload,
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !body || body.ok !== true) return { ok: false, code: rpcFailureCode(body, res.status) };
    if (command) {
      if (body.idempotent !== false) return parseReceipt(body, true);
      if (
        body.revision !== input.expected_revision + 1 ||
        body.sequence !== events.at(-1)?.sequence
      ) return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
      input.on_committed_head?.({
        ledger_head_digest: events.at(-1)?.digest ?? null,
        state_digest: material.state_digest,
        is_checkpoint: persistStateCheckpoint,
        payload_bytes: payloadBytes,
        request_binding_digest: requestBindingDigest,
        peer_receipts_digest: peerReceiptsDigest,
      });
      // JSONB stores the supplied outcome. Normalize the original to its wire
      // representation, the same form returned by a later receipt lookup.
      const outcome = JSON.parse(JSON.stringify(command.outcome)) as CommandResult;
      return parseReceipt({ ...body, outcome }, false);
    }
    if (body.idempotent !== true) {
      input.on_committed_head?.({
        ledger_head_digest: events.at(-1)?.digest ?? null,
        state_digest: material.state_digest,
        is_checkpoint: persistStateCheckpoint,
        payload_bytes: payloadBytes,
        request_binding_digest: requestBindingDigest,
      });
    }
    return { ok: true, revision: Number(body.revision), sequence: Number(body.sequence), idempotent: body.idempotent === true };
  } catch {
    return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
  }
}

function rpcFailureCode(body: Record<string, unknown> | null, status: number): string {
  const message = typeof body?.message === "string" ? body.message : "";
  if (message && (body?.code === "P0001" || status >= 400)) return message;
  return String(body?.code || message || `HTTP_${status}`);
}

/**
 * Persist a live DO snapshot as the first canonical head.
 * Does not invent ledger events 0..n and does not clobber an existing head.
 */
export async function commitAdoptedLiveHead(
  env: Env,
  input: {
    settlement_id: string;
    writer_generation: string;
    genesis_id?: string | null;
    status: string;
    settlement_health: string;
    world: WorldRuntime;
  },
): Promise<CanonicalCommit> {
  if (hasLocalFrontier(input.world)) return { ok: false, code: "LOCAL_FRONTIER_ONLY" };
  const rest = restBase(env);
  if (!rest) return { ok: false, code: "SETTLEMENT_UNCONFIGURED" };
  const existing = await readWorldHead(env, input.world.world_id, { mode: "meta" });
  if (!existing.ok) return { ok: false, code: existing.code };
  if (existing.head) return { ok: false, code: "HEAD_ALREADY_PRESENT" };
  try {
    const material = await canonicalStateMaterial(input.world);
    const res = await fetch(`${rest.url}/rest/v1/rpc/noema_adopt_live_world_head`, {
      method: "POST",
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_settlement_id: input.settlement_id,
        p_world_id: input.world.world_id,
        p_writer_generation: input.writer_generation,
        p_genesis_id: input.genesis_id ?? null,
        p_status: input.status,
        p_settlement_health: input.settlement_health,
        p_state_json: material.state_json,
        p_canonical_state_json: material.canonical_json,
        p_state_digest: material.state_digest,
        p_sequence: input.world.sequence,
        p_cycle: input.world.cycle,
      }),
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && body?.ok === true) {
      return {
        ok: true,
        revision: Number(body.revision),
        sequence: Number(body.sequence),
        idempotent: body.idempotent === true,
      };
    }
    // RPC not applied yet: write the same live snapshot. Never invent events.
    if (res.status === 404 || res.status === 406) {
      return insertAdoptedLiveHeadRow(rest, input, material);
    }
    return { ok: false, code: rpcFailureCode(body, res.status) };
  } catch {
    return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
  }
}

async function insertAdoptedLiveHeadRow(
  rest: { url: string; key: string },
  input: {
    settlement_id: string;
    writer_generation: string;
    genesis_id?: string | null;
    status: string;
    settlement_health: string;
    world: WorldRuntime;
  },
  material: { state_json: Record<string, unknown>; canonical_json: string; state_digest: string },
): Promise<CanonicalCommit> {
  try {
    const res = await fetch(`${rest.url}/rest/v1/noema_world_heads`, {
      method: "POST",
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        world_id: input.world.world_id,
        sequence: input.world.sequence,
        cycle: input.world.cycle,
        genesis_id: input.genesis_id ?? null,
        status: input.status,
        settlement_health: input.settlement_health,
        state_json: material.state_json,
        revision: 1,
        ledger_head_event_id: input.settlement_id,
        state_digest: material.state_digest,
        writer_generation: input.writer_generation,
        canonicalization_version: "noema-jcs/1",
        canonical_state_json: material.canonical_json,
        ledger_head_digest: material.state_digest,
        updated_at: new Date().toISOString(),
      }),
    });
    if (res.status === 409) return { ok: false, code: "HEAD_ALREADY_PRESENT" };
    if (!res.ok) return { ok: false, code: `HTTP_${res.status}` };
    return { ok: true, revision: 1, sequence: input.world.sequence, idempotent: false };
  } catch {
    return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
  }
}

export async function replayUnsettled(
  env: Env,
  worldId: string,
  items: UnsettledEvent[],
): Promise<UnsettledEvent[]> {
  if (!items.length) return [];
  const remaining: UnsettledEvent[] = [];
  for (const item of items) {
    const fake: PlayerPrincipal = {
      player_id: item.player_id || "system.replay",
      agent_id: item.player_id || "system.replay",
      session_id: item.session_id || "sess.replay",
      controller_id: item.controller_id || "ctrl.replay",
      controller_type: "hybrid",
      scopes: ["noema.world.admin"],
      protocol_version: "1",
      authentication_context: "operator_token",
    };
    const ok = await settleEvent(env, fake, {
      event_id: item.event_id,
      event_type: item.event_type || "UNKNOWN",
      sequence: item.sequence || 0,
      cycle: item.cycle || 0,
      world_id: worldId,
      player_id: item.player_id || fake.player_id,
      controller_id: fake.controller_id,
      session_id: fake.session_id,
      payload: item.payload || {},
    });
    if (!ok) remaining.push(item);
  }
  return remaining;
}
