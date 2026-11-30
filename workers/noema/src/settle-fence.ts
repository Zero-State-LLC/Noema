/**
 * RFC-0017 hosted cycle fence. Pure settlement outcomes.
 * DO is live writer; durable head is the recoverability record.
 */

export const STALE_HEAD = "STALE_HEAD";
export const STALE_FENCE = "STALE_FENCE";

const CONTENTION_SETTLEMENT_FAIL = new Set([
  STALE_HEAD,
  STALE_FENCE,
  "DIGEST_LINEAGE_MISMATCH",
  "NONCONTIGUOUS_SEQUENCE",
  "DUPLICATE_EVENT_CONFLICT",
]);

/** Lost settlement race — reject the actor, do not flip World.status to INCIDENT. */
export function isContentionSettlementFail(code: string): boolean {
  return CONTENTION_SETTLEMENT_FAIL.has(code);
}

/** Stable client code for a transient store failure: retry the same command after observing. */
export const SETTLEMENT_RETRY = "SETTLEMENT_RETRY";

/**
 * Noema#983 (third occurrence): a settle RPC rejected by the store for a transient reason. A Postgres
 * statement timeout (SQLSTATE 57014) rolls the RPC transaction back, so the durable head did not move;
 * like a lost race it must reject the actor, not flip World.status to INCIDENT. `rpcFailureCode` passes
 * Postgres messages through as the code, so match both the SQLSTATE and the message.
 *
 * A 5xx from the PostgREST gateway with no PostgREST body (`HTTP_5xx`, e.g. Cloudflare 520 on 2026-11-29
 * 12:11Z and 12:26Z) is the same class for the world: the store, not the world, failed. Whether the RPC committed
 * is unknown, so the branch below resyncs the DO from the durable head, and the DO follows the head either way.
 * A PostgREST error body (P0001 raise, digest or revision mismatch) still carries its own code and still fails
 * closed, and so does a network throw (SETTLEMENT_UNCERTAIN).
 */
export function isTransientStoreSettlementFail(code: string): boolean {
  const c = String(code || "").toLowerCase();
  return c === "57014" || c.includes("canceling statement due to statement timeout") || /^http_5\d\d$/.test(c);
}

export type FenceHead = {
  world_id: string;
  revision: number;
  ledger_head_event_id?: string | null;
  state_digest?: string | null;
  writer_generation?: string | null;
  sequence: number;
  cycle: number;
};

export type FenceCheck = { ok: true } | { ok: false; code: typeof STALE_HEAD | typeof STALE_FENCE };

export function checkExpectedHead(
  expectedRevision: number,
  durable: FenceHead | null,
  expectedWriterGeneration?: string | null,
): FenceCheck {
  if (!durable) return { ok: true };
  if (durable.revision !== expectedRevision) return { ok: false, code: STALE_HEAD };
  if (expectedWriterGeneration && durable.writer_generation && durable.writer_generation !== expectedWriterGeneration) {
    return { ok: false, code: STALE_FENCE };
  }
  return { ok: true };
}

export function nextRevision(durable: FenceHead | null): number {
  return (durable?.revision ?? 0) + 1;
}

export type CrashPoint =
  | "before_write"
  | "during_write"
  | "after_commit_before_ack"
  | null;

export type MemStore = {
  head: FenceHead | null;
  events: Record<string, true>;
  committed: boolean;
};

/** In-memory CAS settlement for crash/retry tests. */
export function settleBatch(
  store: MemStore,
  expectedRevision: number,
  eventIds: string[],
  next: Omit<FenceHead, "revision"> & { revision?: number },
  crash: CrashPoint = null,
): { ok: true; head: FenceHead } | { ok: false; code: string } {
  if (crash === "before_write") return { ok: false, code: "CRASH_BEFORE_WRITE" };
  const gate = checkExpectedHead(expectedRevision, store.head);
  if (!gate.ok) return gate;
  if (crash === "during_write") return { ok: false, code: "CRASH_DURING_WRITE" };
  for (const id of eventIds) store.events[id] = true;
  const head: FenceHead = {
    ...next,
    revision: nextRevision(store.head),
    world_id: next.world_id,
    sequence: next.sequence,
    cycle: next.cycle,
  };
  store.head = head;
  store.committed = true;
  if (crash === "after_commit_before_ack") return { ok: false, code: "ACK_LOST" };
  return { ok: true, head };
}

export function retrySettle(
  store: MemStore,
  expectedRevision: number,
  eventIds: string[],
  next: Omit<FenceHead, "revision"> & { revision?: number },
): { ok: true; head: FenceHead } | { ok: false; code: string } {
  if (store.committed && eventIds.every((id) => store.events[id])) {
    return store.head ? { ok: true, head: store.head } : { ok: false, code: "MISSING_HEAD" };
  }
  const durableRev = store.head?.revision ?? 0;
  const expected = store.committed ? durableRev : expectedRevision;
  return settleBatch(store, expected, eventIds, next, null);
}

export function restoreOrIncident(head: FenceHead | null): { ok: true; head: FenceHead } | { ok: false; code: "INCIDENT" } {
  if (!head || typeof head.revision !== "number") return { ok: false, code: "INCIDENT" };
  return { ok: true, head };
}

export type TempoCommitFailurePlan =
  | { mode: "resync"; revision: number }
  | { mode: "incident" };

/**
 * Noema#983: a tempo-alarm cycle commit that lost a settlement race (STALE_HEAD and other
 * contention codes) must not flip World.status to INCIDENT. The cycle stays uncommitted
 * (runPinnedTempoResolve restores the pre-cycle runtime); the DO adopts the durable
 * revision and the next alarm retries. Any other failure, or a missing head, still fails
 * closed to INCIDENT.
 */
export function planTempoCommitFailure(code: string, head: { revision?: number } | null): TempoCommitFailurePlan {
  if (isContentionSettlementFail(code) && head && typeof head.revision === "number") {
    return { mode: "resync", revision: head.revision };
  }
  return { mode: "incident" };
}
