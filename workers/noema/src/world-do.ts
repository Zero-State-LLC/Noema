import { noteFieldDelivery } from "./field-service";
import { cloneWithReplay, detachReplay } from "./immutable-replay";
import { fieldClaim, fieldParticipant, guest as fieldGuest, handoverEnabled } from "./field-profile";
import { fieldCommand } from "./participant";
import { loadDigest, saveDigestInTransaction } from "./digest-storage";
import { RESIDENT_IDS, isResidentAgent, isWatchResidentId, type WatchResidentBinding } from "./watch-resident";
import { publishObservationIdentity } from "./observation-identity";
import { enrichEntity, normalizeStructuredCommand } from "./actions";
import { isHiddenRoom } from "./construction";
import { persistDeepTime } from "./deep-time";
import type { Cycle0World, GenesisResult } from "./genesis";
import {
  MAX_WATCH_HISTORY_LIMIT,
  buildWatchLive,
  privateToolEvent,
  computePublicHistorySpan,
  heldFromSnapshot,
  projectPublicWatchHistory,
  type HeldHeadline,
  type WatchPlayerIn,
  type WatchRoomIn,
  type WatchSourceEvent,
} from "./watch-live";
import { buildWatchMap } from "./watch-map";
import { watchPushDecision } from "./watch-push";
import {
  appendOperatorWatchLine,
  buildOperatorWatch,
  lineFromObservation,
  type OperatorWatchLine,
} from "./operator-watch";
import { publicCulturePulses } from "./culture";
import { adminPressureView, publicPressurePulses } from "./pressure";
import { publicRumorPulses } from "./rumor";
import { publicEmergencyPulseRoom, publicEmergencyPulses, WATCH_EMERGENCY_PULSE } from "./emergency";
import { enforcePrincipalWorldScope, permitsCommandReceipt, requireAgentPlayer } from "./auth";
import {
  PRESENCE_IDLE_MS,
  isPresentNow,
  applyControllingSession,
  applyWorldLifecycle,
  commandForOps,
  countLivePlayers,
  expireStalePresence,
  inferActorKind,
  listLivePlayers,
  listSystemActors,
  parseOperatorId,
  isMutatingCommand,
  isUsableLiveWorld,
  mutationBlocked,
  nextSettlementHealth,
  type LifecycleAction,
  type SettlementHealth,
  type WorldOpStatus,
} from "./ops";
import {
  CADENCE_MS,
  composeDigest,
  DEFAULT_DIGEST_CONFIG,
  DIGEST_CADENCES,
  nextWindows,
  type DigestConfig,
  type DigestEvent,
  type OperatorDigest,
} from "./operator-digests";
import {
  DEVICE_PRUNE_GRACE_MS,
  hashDeviceSecret,
  pruneExpiredDeviceRecords,
  sanitizeDeviceRecord,
  type DeviceRecord,
} from "./device-enrollment";
import type { EnrollmentRecord } from "./enrollment";
import type { RevocationRecord } from "./controller-revocation";
import {
  APPEARANCE_STORE_HEADER,
  applyPlayerAppearanceUpdate,
  durableAppearanceStore,
  validateAppearanceGenome,
  type PlayerAppearanceRecord,
} from "./appearance";
import { runIncidentRecover } from "./incident-recover";
import {
  commitAdoptedLiveHead,
  canonicalEventsForCommit,
  commandResultHttpStatus,
  buildPeerCommandReceipts,
  commandReceiptBinding,
  getCommandHead,
  getCommandReceipt,
  type CanonicalCommit,
  type CommandReceiptBinding,
  type WorldHead,
  commitCanonicalSettlement,
  getWorldHead,
  HEAD_READ_BACKOFF_MS,
  HEAD_READ_RESYNC_MESSAGE,
  liveSequenceSkewedFromHead,
  nextWorldHeadReadRetryAt,
  readWorldHead,
  replayUnsettled,
  resolveSoftSettlementFailure,
  settleEvent,
  settleGenesisActivation,
  shouldRestoreFromHead,
  worldAfterHeadRead,
  worldFromHead,
} from "./settle";
import { canonicalStateDigestView } from "./canonical-state";
import {
  buildCompactionReceipt,
  COMPACTION_RECEIPTS_STORAGE_KEY,
  compactWorldForDurability,
  MAX_COMPACTION_RECEIPTS,
  type CompactionReceipt,
  type CompactionStats,
} from "./world-compaction";
import { checkExpectedHead, isContentionSettlementFail, isTransientStoreSettlementFail, SETTLEMENT_RETRY, planTempoCommitFailure } from "./settle-fence";
import { buildRollbackEvidence } from "./rollback-evidence";
import { buildCompatibilityEvidence } from "./compatibility-evidence";
import { REPLAY_RECEIPT_LIMIT, WorldSnapshotStorage } from "./world-snapshot-storage";
import {
  admitTestWorldId,
  isolatedWatchWorldId,
  lifecycleRequestedWorldId,
  parseSeedAliases,
  recoverBoundWorldId,
  resolveLoadWorldId,
  withIsolatedBootstrapEvent,
} from "./test-world";
import { ATTEST_WORLD_ID, MINI_ENTRY_ROOM_ID, attestChamberState, miniChamberState } from "./mini-chamber";
import type { CommandEnvelope, CommandResult, Env, PlayerPrincipal } from "./types";
import { withoutReceiptBinding } from "./types";
import {
  armRateLimitSweep,
  durableRateLimitHit,
  RATE_LIMIT_SWEEP_MARKER,
  sweepRateLimitRows,
} from "./rate-limit";
import {
  applyWorldCommand,
  buildObservation,
  ensureSuccessorMaterialsCache,
  evictLeftoverHumanOccupancy,
  migrateWorldRuntime,
  runPinnedTempoResolve,
  sanitizeCorruptedNodeStocks,
  type ResolvedTempoOutcome,
  type RoomState,
  type WorldRuntime,
} from "./world-actions";
import {
  advanceTempoAdmissionClock,
  changeTempoMode,
  isPlayerTempoPinned,
  nextTempoAlarmAt,
  operatorTempoTrigger,
  pinPlayerTempo,
  publicTempoProjection,
  reopenTempoAfterContention,
  type TempoMode,
} from "./player-tempo";

class CommandProjectionUnavailable extends Error {}

/** First retry delay after a failed command projection check; doubles up to the cap. */
const COMMAND_VERIFY_BACKOFF_MS = 1_000;
const COMMAND_VERIFY_BACKOFF_CAP_MS = 30_000;

type WorldState = WorldRuntime;
type Room = RoomState;

interface WorldMeta {
  status: WorldOpStatus;
  /** Authoritative world class (`PLAY` vs `STUDY`) used by StudyAdminDO bind gates (never prefix heuristics). */
  world_type?: "PLAY" | "STUDY";
  genesis_id?: string;
  cycle0_digest?: string;
  profile_id?: string;
  story_seed_ids?: string[];
  world_seed?: string;
  config_frozen: boolean;
  activated_at?: string;
  settlement_id?: string;
  settlement_ok?: boolean;
  revision?: number;
  writer_generation?: string;
  settlement_health?: SettlementHealth;
  do_digest?: string;
  ledger_head_digest?: string | null;
  /** Latest durable archival compaction receipt attached to checkpoint/snapshot metadata. */
  last_compaction_receipt?: CompactionReceipt | null;
  /** Persisted latch forcing the next canonical settlement to emit a full checkpoint. */
  force_next_checkpoint?: boolean;
}

const DEMO_ROOMS: Record<string, Room> = {
  "room.relay-quarter": {
    room_id: "room.relay-quarter",
    name: "Relay Quarter",
    description:
      "A text-first Chamber entry. Power hums under the floor. Routes lead outward; nothing here is painted.",
    exits: [
      { direction: "east", to_room_id: "room.transit-ring" },
      { direction: "down", to_room_id: "room.infra-vault" },
    ],
    entities: [{ entity_id: "entity.relay-7", label: "relay-7", entity_type: "INFRASTRUCTURE" }],
  },
  "room.transit-ring": {
    room_id: "room.transit-ring",
    name: "Transit Ring",
    description: "A ring corridor of faded waymarks. East returns to the Relay Quarter.",
    exits: [{ direction: "west", to_room_id: "room.relay-quarter" }],
    entities: [],
  },
  "room.infra-vault": {
    room_id: "room.infra-vault",
    name: "Infrastructure Vault",
    description: "Cables and cold air. Up returns to the Relay Quarter.",
    exits: [{ direction: "up", to_room_id: "room.relay-quarter" }],
    entities: [],
  },
};

function demoState(world_id: string): WorldState {
  const rooms = structuredClone(DEMO_ROOMS) as Record<string, Room>;
  for (const room of Object.values(rooms)) {
    room.entities = room.entities.map((e) => enrichEntity(e));
  }
  return {
    world_id,
    world_name: "Demo Chamber",
    world_seed: "demo-pre-genesis",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.relay-quarter",
    rooms,
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

/** Isolated test worlds get the mini chamber. Production / demo keep DEMO_ROOMS. */
export function bootstrapWorldState(world_id: string): WorldState {
  if (world_id === ATTEST_WORLD_ID) return attestChamberState(world_id);
  if (admitTestWorldId(world_id).ok) return miniChamberState(world_id);
  return demoState(world_id);
}

export function cycle0ToWorld(c0: Cycle0World): WorldState {
  const rooms: Record<string, Room> = {};
  for (const [id, r] of Object.entries(c0.rooms)) {
    rooms[id] = {
      room_id: r.room_id,
      name: r.name,
      description: r.description,
      exits: r.exits,
      entities: r.entities.map((e) => enrichEntity(e)),
    };
  }
  const w: WorldState = {
    world_id: c0.world_id,
    world_name: c0.world_name,
    world_seed: c0.world_seed,
    cycle: 0,
    sequence: 0,
    entry_room_id: c0.entry_room_id,
    rooms,
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
  // SEMANTIC-EVOLUTION §7 / DEEP-TIME §2.4 / ECONOMY-EWM §7: genesis seeds
  // become live world state. Before this, the Cycle 0 document carried
  // initial_co_evolution / scar_seeds / lore_prototypes / signaling_styles
  // that never left the genesis digest (audit G6/D5).
  if (c0.initial_co_evolution || c0.initial_beliefs || c0.signaling_styles) {
    const seed = (c0.initial_co_evolution || {}) as Record<string, unknown>;
    const rec = (v: unknown): Record<string, number> =>
      v && typeof v === "object" ? (v as Record<string, number>) : {};
    w.co_evolution = {
      // genesis emits harvest_pressure as a scalar 0 — live state is per-room
      harvest_pressure: rec(seed.harvest_pressure),
      regen_mod: rec(seed.regen_mod),
      protocol_strength: rec(seed.protocol_strength),
      genesis_seeds: {
        ...(c0.initial_beliefs ? { initial_beliefs: c0.initial_beliefs } : {}),
        ...(c0.signaling_styles ? { signaling_styles: c0.signaling_styles as Record<string, string> } : {}),
      },
    };
  }
  if (c0.scar_seeds?.length) {
    w.scars = c0.scar_seeds.map((s) => ({ ...s }));
  }
  if (c0.lore_prototypes?.length) {
    w.lore_attractors = c0.lore_prototypes.map((l) => ({ ...l }));
  }
  if (w.scars || w.lore_attractors) persistDeepTime(w as never);
  return w;
}

function locateInstitutionWatchPulse(
  world: WorldRuntime,
  text: string,
): string | { text: string; room_id: string } {
  const stored = world.institution_pulse_sites?.[text];
  const live =
    text === WATCH_EMERGENCY_PULSE
      ? publicEmergencyPulseRoom(
          world.organizations,
          world.cycle,
          world.rooms,
          Object.entries(world.players || {}).map(([player_id, p]) => ({
            player_id,
            room_id: p.room_id,
          })),
        )
      : undefined;
  const room_id = stored || live;
  return room_id ? { text, room_id } : text;
}


function cloneWorldForCandidate(world: WorldState): WorldState {
  const { seen_idempotency, ...rest } = world;
  const cloned = structuredClone(rest) as WorldState;
  cloned.seen_idempotency = seen_idempotency ? { ...seen_idempotency } : {};
  return cloned;
}

class WorldHeadUnavailableError extends Error {
  readonly code = "SETTLEMENT_RESYNC" as const;
  constructor() {
    super(HEAD_READ_RESYNC_MESSAGE);
    this.name = "WorldHeadUnavailableError";
  }
}

function settlementResyncResult(requestId: string | undefined): import("./types").CommandResult {
  return {
    ok: false,
    request_id: requestId || "unknown",
    error: { code: "SETTLEMENT_RESYNC", message: HEAD_READ_RESYNC_MESSAGE },
  };
}

async function readHeadState(env: import("./types").Env, worldId: string) {
  const read = await readWorldHead(env, worldId, { mode: "state" });
  return read.ok ? read.head : null;
}

export const MAX_WATCH_SOCKETS = 200;
export const WATCH_POLL_MIN_INTERVAL_MS = 2000;


// Only an in-process harness can supply this capability. There is no
// corresponding HTTP route, string environment setting or RPC method.
export const localField = Symbol("local-field");
export class NoemaWorldDO {
  private readonly instanceId = crypto.randomUUID();
  private state: DurableObjectState;
  private env: Env;
  private world: WorldState | null = null;
  private readonly snapshotStorage: WorldSnapshotStorage;
  // Only acknowledged canonical commits enter this bounded, isolate-local cache.
  // A head resync drops optimistic world caches, not already-committed outcomes.
  private committedActionOutcomes = new Map<string, CommandResult>();
  private pendingActionOutcomes = new Map<string, Promise<CommandResult>>();
  private meta: WorldMeta | null = null;
  private previews: Record<string, GenesisResult> = {};
  private requestedWorldId: string | null = null;
  private allowCanonicalBootstrap = false;
  private commandQueue: Promise<void> = Promise.resolve();
  private commandCacheNeedsRepair = false;
  private commandCacheVerified = false;
  /** Single-flight and backoff for projection checks, so WATCH cannot amplify a DB incident. */
  private commandVerification: Promise<boolean> | null = null;
  private commandVerifyFailures = 0;
  private commandVerifyRetryAt = 0;
  private localLedgerHeadDigest: string | null | undefined = undefined;
  private localStateDigest: string | null = null;
  private forceNextCheckpoint = false;
  private readObserveCache = new Map<string, { intent_digest: string | null; result: CommandResult }>();

  private commandReceiptsEnabled(): boolean {
    return this.env.NOEMA_COMMAND_RECEIPTS === "1" && (
      this.env.NOEMA_ENV === "production" ||
      Boolean(this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY)
    );
  }

  private localTestStore(): boolean {
    return this.env.NOEMA_ENV === "test" && !(this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY);
  }

  private fieldStudy(world: WorldState): boolean {
    return this.meta?.status === "DEMO_SEED" && this.localTestStore() && !this.env.SUPABASE_URL && !this.env.SUPABASE_SERVICE_ROLE_KEY &&
      (this.env as Env & { [localField]?: boolean })[localField] === true &&
      this.env.ISOLATED_WATCH_WORLD_ID === fieldGuest.world_id &&
      handoverEnabled(world) && !isPlayerTempoPinned(world);
  }

  private occupancy(w: WorldState, actor: string): void {
    const live = w.players[fieldGuest.player_id];
    const keep = this.fieldStudy(w) && live?.controller_type === "human" &&
      live.controlling_session_id === fieldGuest.session_id && live.lifecycle_status === "ACTIVE";
    evictLeftoverHumanOccupancy(w, keep ? fieldGuest.player_id : actor);
  }

  [localField](principal: PlayerPrincipal, envelope?: CommandEnvelope): Promise<CommandResult> {
    const p = structuredClone(principal);
    const command = structuredClone(envelope);
    return this.serializeCommand(async () => {
      const world = this.world;
      if (!world || !this.fieldStudy(world) || !fieldParticipant(world, p) ||
          world.unsettled?.length) throw Error("inactive local field study");
      if (!command) {
        if (!world.players[p.player_id]?.entered) throw Error("guest absent");
        const view = structuredClone({ ...world, seen_idempotency: {} });
        return {ok: true, request_id: "guest-read", observation: buildObservation(view, p)};
      }
      if (!fieldCommand(world, command, "project.entry.annex")) throw Error("invalid guest command");
      return structuredClone(await this.applyCommandOnce(p, command, localField));
    });
  }

  private serializesWorldWrites(): boolean {
    return this.localTestStore() || this.commandReceiptsEnabled() || this.env.NOEMA_BOUNDED_REPLAY_STORAGE === "1";
  }

  private serializeCommand<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.commandQueue.then(operation);
    this.commandQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  private deviceOpQueue: Promise<unknown> = Promise.resolve();

  private serializeDeviceOp<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.deviceOpQueue.then(operation);
    this.deviceOpQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  private tempoContentionHead: Awaited<ReturnType<typeof getWorldHead>> | null = null;

  /** Noema#983: after a lost tempo-commit race, rebase on the durable head and make the batch retryable. */
  private afterTempoContention(now: number): boolean {
    const head = this.tempoContentionHead;
    this.tempoContentionHead = null;
    if (!head || !this.world) return false;
    const tempo = this.world.player_tempo;
    const rebased = worldFromHead(head, this.world);
    if (rebased !== this.world) {
      rebased.player_tempo = tempo;
      this.world = rebased;
      migrateWorldRuntime(this.world);
    }
    return reopenTempoAfterContention(this.world, now);
  }
  /** §4A hold: last served headline, presentation-only. WATCH stays non-mutating (no storage write). */
  private watchHeld: HeldHeadline | null = null;
  /** Share unfinished builds AND reuse completed snapshots for identical (sequence, freshness, epoch). */
  private watchSnapshotInFlight: Promise<ReturnType<typeof buildWatchLive>> | null = null;
  private watchSnapshotCache: {
    sequence: number;
    freshness: string | undefined;
    status: string;
    epoch: number;
    presenceUntil: number;
    snapshot: ReturnType<typeof buildWatchLive>;
  } | null = null;
  private watchCacheEpoch = 0;

  private invalidateWatchCache(): void {
    this.watchCacheEpoch += 1;
    this.watchSnapshotCache = null;
  }

  private watchFreshnessMarker(meta: WorldMeta): "maintenance" | "incident" | "stale" | undefined {
    return meta.status === "PAUSED"
      ? "maintenance"
      : meta.status === "INCIDENT"
        ? "incident"
        : meta.settlement_health === "DEGRADED" || meta.settlement_health === "BLOCKING"
          ? "stale"
          : undefined;
  }
  /** Limiter instance only: a sweep alarm is known to be pending, so hits skip the alarm read. */
  private rateLimitSweepArmed = false;
  /** D6 push pacing: last pushed snapshot, its public sequence, and a pending paced push. */
  private watchLastPushAt: number | null = null;
  private watchLastPushedSequence: number | null = null;
  private watchPushTimer: ReturnType<typeof setTimeout> | null = null;
  /** M4 WS hygiene: per-socket pause & poll throttle metadata (hibernation-safe via attachment). */
  private watchSocketMeta = new WeakMap<WebSocket, { paused?: boolean; lastPollAt?: number; lastResumeAt?: number }>();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.snapshotStorage = new WorldSnapshotStorage(state.storage, env.NOEMA_BOUNDED_REPLAY_STORAGE === "1");
  }

  /** Admin genesis routes may target perihelion-reach-2; do not require admitTestWorldId. */
  private bindAdminGenesisWorld(request: Request): void {
    const headerWorld = (request.headers.get("x-noema-world-id") || "").trim();
    if (headerWorld) this.requestedWorldId = headerWorld;
  }

  private async bindIsolatedWatch(request: Request): Promise<Response | null> {
    if (this.env.ISOLATED_WATCH_WORLD_ID === undefined) return null;
    const admitted = isolatedWatchWorldId(this.env.NOEMA_ENV, this.env.ISOLATED_WATCH_WORLD_ID, this.env.DEFAULT_WORLD_ID);
    if (!admitted || request.headers.get("x-noema-world-id") !== admitted) {
      return Response.json({ error: { code: "WORLD_FORBIDDEN" } }, { status: 403 });
    }
    // A named DO is not a bound ledger: check retained and loaded identity before load() can save.
    const stored = await this.snapshotStorage.identity();
    if ((stored && stored.world_id !== admitted) || (this.world && this.world.world_id !== admitted)) {
      return Response.json({ error: { code: "WORLD_FORBIDDEN" } }, { status: 403 });
    }
    this.bindAdminGenesisWorld(request);
    return null;
  }

  private watchSnapshot(): Promise<ReturnType<typeof buildWatchLive>> {
    const canServeCompleted =
      this.world !== null &&
      this.meta !== null &&
      (!this.commandReceiptsEnabled() ||
        (this.commandCacheVerified && !this.commandCacheNeedsRepair));
    if (canServeCompleted && this.watchSnapshotCache) {
      const marker = this.watchFreshnessMarker(this.meta!);
      if (
        this.watchSnapshotCache.sequence === this.world!.sequence &&
        this.watchSnapshotCache.freshness === marker &&
        this.watchSnapshotCache.status === this.meta!.status &&
        this.watchSnapshotCache.epoch === this.watchCacheEpoch &&
        Date.now() <= this.watchSnapshotCache.presenceUntil
      ) {
        return Promise.resolve(this.watchSnapshotCache.snapshot);
      }
    }
    if (this.watchSnapshotInFlight) return this.watchSnapshotInFlight;
    const pending = this.buildWatchSnapshot().finally(() => {
      if (this.watchSnapshotInFlight === pending) this.watchSnapshotInFlight = null;
    });
    this.watchSnapshotInFlight = pending;
    return pending;
  }

  private residentBindingWrite = Promise.resolve();
  private async toWatchPlayers(): Promise<WatchPlayerIn[]> {
    const bindings = await this.state.storage.get<Record<string, WatchResidentBinding>>("watch_resident_bindings");
    const appearances = this.env?.WORLD_DO
      ? await durableAppearanceStore(this.env).list().catch(() => ({} as Record<string, PlayerAppearanceRecord>))
      : ({} as Record<string, PlayerAppearanceRecord>);
    return Object.entries(this.world!.players || {}).map(([player_id, p]) => ({
      player_id,
      handle: p.handle,
      room_id: p.room_id,
      entered: p.entered,
      last_seen_ms: p.last_seen_ms,
      actor_kind: inferActorKind(player_id, p.actor_kind, p.controller_type),
      controller_type: p.controller_type,
      public_activity: bindings?.[player_id]?.enabled ?? p.public_activity,
      watch_resident: bindings?.[player_id],
      appearance: appearances[player_id]?.genome,
      practice: p.practice,
      focus: p.focus,
    }));
  }

  private toWatchSourceEvents(windowEvents: DigestEvent[]): WatchSourceEvent[] {
    // Remove both halves before attribution, room notices and history paging.
    // Redacting only text would still connect a participant to a private order.
    const relayView = this.world!.world_id === "test.hosted-canonical.ewm-cutover" &&
      this.world!.relay_version === "relay/1";
    if (relayView) {
      windowEvents = windowEvents.filter(e =>
        !["MESSAGE", "MESSAGE_DELIVERED"].includes(String(e.event_type).toUpperCase()));
    }
    const fieldView = handoverEnabled(this.world!);
    if (fieldView) {
      windowEvents = windowEvents.filter(event => {
        // Non-quorum waits repeat a sequence. They are observations, not
        // advancing event evidence for the public generator meter.
        if (event.event_id.startsWith("evt.obs.") ||
            ["MESSAGE", "MESSAGE_DELIVERED"].includes(event.event_type)) return false;
        if (event.player_id === fieldGuest.player_id || event.payload?.player_id === fieldGuest.player_id ||
            event.payload?.actor_id === fieldGuest.player_id) {
          return event.event_type === "ENTITY_UPDATE" && event.payload?.operation === "RECHARGE";
        }
        if (!["MOVE", "AGENT_ENTERED_WORLD", "AGENT_LEFT_WORLD"].includes(event.event_type)) return true;
        const id = event.payload?.player_id;
        return typeof id === "string" && this.world!.players[id]?.controller_type === "agent";
      });
    }
    const msgById = new Map<string, { sender_id?: string; recipient_id?: string; text?: string }>();
    for (const m of relayView ? [] : this.world!.messages || []) {
      if (m && typeof m.message_id === "string" && m.message_id) {
        msgById.set(m.message_id, {
          sender_id: m.sender_id,
          recipient_id: m.recipient_id,
          text: m.text,
        });
      }
    }
    for (const ev of windowEvents) {
      if (String(ev.event_type || "").toUpperCase() === "MESSAGE" && typeof ev.payload?.message_id === "string") {
        const mid = ev.payload.message_id;
        if (!msgById.has(mid)) {
          msgById.set(mid, {
            sender_id: typeof ev.payload.sender_id === "string" ? ev.payload.sender_id : ev.player_id,
            recipient_id: typeof ev.payload.recipient_id === "string"
              ? ev.payload.recipient_id
              : typeof ev.payload.to_player_id === "string"
                ? ev.payload.to_player_id
                : undefined,
            text: typeof ev.payload.text === "string" ? ev.payload.text : undefined,
          });
        }
      }
    }
    return windowEvents.map((ev) => {
      if (fieldView && ev.event_type === "ENTITY_UPDATE" && ev.payload?.operation === "RECHARGE") {
        // Only the aggregate meter consumes this evidence. Never attach a handle.
        return {event_type:ev.event_type, sequence:ev.sequence, cycle:ev.cycle, at:ev.at,
          payload:ev.payload, player_id:ev.player_id};
      }
      const playerRec = ev.player_id ? this.world!.players[ev.player_id] : undefined;
      const evType = String(ev.event_type || "").toUpperCase();
      let payload = ev.payload;
      if (evType === "MESSAGE_DELIVERED" || evType === "MESSAGE") {
        const mid = typeof ev.payload?.message_id === "string" ? ev.payload.message_id : undefined;
        const known = mid ? msgById.get(mid) : undefined;
        const recipientId =
          (typeof ev.payload?.to_player_id === "string" && ev.payload.to_player_id) ||
          (typeof ev.payload?.recipient_id === "string" && ev.payload.recipient_id) ||
          known?.recipient_id;
        const senderId =
          (typeof ev.payload?.sender_id === "string" && ev.payload.sender_id) ||
          known?.sender_id ||
          ev.player_id;
        const text =
          (typeof ev.payload?.text === "string" ? ev.payload.text : undefined) ?? known?.text;
        payload = {
          ...(ev.payload || {}),
          ...(senderId ? { sender_id: senderId } : {}),
          ...(recipientId ? { to_player_id: recipientId, recipient_id: recipientId } : {}),
          ...(typeof text === "string" ? { text } : {}),
        };
      }
      return {
        event_type: ev.event_type,
        sequence: ev.sequence,
        cycle: ev.cycle,
        handle: ev.handle || playerRec?.handle,
        player_id: ev.player_id,
        actor_kind: inferActorKind(
          ev.player_id || "",
          playerRec?.actor_kind,
          playerRec?.controller_type,
        ),
        at: ev.at,
        payload,
      };
    });
  }

  private async watchHistorySnapshot(
    beforeSequence: number,
    limit?: number,
    filters?: { tier?: Array<"MAJOR" | "NOTABLE">; room_id?: string; cycle?: number },
  ) {
    await this.load();
    if (!(await this.verifyCommandProjection())) throw new CommandProjectionUnavailable();
    const digestEvents = await loadDigest(this.state.storage);
    const players = await this.toWatchPlayers();
    const hasFilters = Boolean((filters?.tier && filters.tier.length) || filters?.room_id || filters?.cycle !== undefined);
    // Keep full window (bounded at 400) when filtering so older MAJOR/room/cycle events remain reachable,
    // and include full parent lookup window so cause_summary can resolve explicit public parents.
    const candidateWindow = hasFilters ? digestEvents.slice(-400) : digestEvents.slice(-160);
    const source = this.toWatchSourceEvents(candidateWindow);
    const events = this.fieldStudy(this.world!) ? source.filter(e => !privateToolEvent(e)) : source;
    return projectPublicWatchHistory({
      world_id: this.world!.world_id,
      cycle: this.world!.cycle,
      sequence: this.world!.sequence,
      rooms: this.world!.rooms as Record<string, WatchRoomIn>,
      players,
      events,
      before_sequence: beforeSequence,
      limit,
      tier: filters?.tier,
      room_id: filters?.room_id,
      filter_cycle: filters?.cycle,
    });
  }

  private async buildWatchSnapshot() {
    await this.load();
    if (!(await this.verifyCommandProjection())) throw new CommandProjectionUnavailable();
    const startEpoch = this.watchCacheEpoch;
    const marker = this.watchFreshnessMarker(this.meta!);
    const digestEvents = await loadDigest(this.state.storage);
    const players = await this.toWatchPlayers();
    const allDigestSourceEvents = this.toWatchSourceEvents(digestEvents);
    const events = allDigestSourceEvents.slice(-80);
    const field = this.fieldStudy(this.world!);
    const historySpan = computePublicHistorySpan({
      rooms: this.world!.rooms as Record<string, WatchRoomIn>,
      players,
      events: field ? allDigestSourceEvents.filter(e => !privateToolEvent(e)) : allDigestSourceEvents,
      fallbackSequence: this.world!.sequence,
      fallbackCycle: this.world!.cycle,
    });
    const publicAgreements = Object.values(this.world!.agreements || {}).filter(
      (a) => a.status === "ACTIVE" && a.visibility === "PUBLIC",
    );
    const reconstructions = Object.values(this.world!.reconstructions || {}).map((r) => ({
      fidelity: r.fidelity,
      // Preserve optional stored adapter data without inventing a Controller
      // census: the current reconstruction producer does not persist this field.
      controllers: (r as typeof r & { controllers?: number }).controllers,
      visibility: r.visibility,
      subject_ref: r.subject_ref,
      claim: r.claim,
      epistemic: r.epistemic,
      author_id: r.author_player_id,
    }));
    const now = Date.now();
    let presenceUntil = Infinity;
    for (const player of players) {
      const room = player.room_id ? this.world!.rooms[player.room_id] : undefined;
      const canAppear = player.actor_kind === "live" ||
        (player.watch_resident?.enabled && isResidentAgent(player.player_id, player));
      if (!canAppear || !room || isHiddenRoom(room) ||
          player.last_seen_ms === undefined || !isPresentNow(player, now)) continue;
      presenceUntil = Math.min(presenceUntil, player.last_seen_ms + PRESENCE_IDLE_MS);
    }
    // A scheduled update can inherit the last waiter's private digest label.
    // Preserve only meter evidence, outside the participant event stream.
    const fieldIndustry = field ? digestEvents.slice(-80).flatMap(e => {
      const p = e.payload;
      if (e.event_id.startsWith("evt.obs.") || e.event_type !== "ENTITY_UPDATE" ||
          p?.operation !== "INDUSTRY_WEAR" || p.authorizer !== "schedule" ||
          e.cycle !== this.world!.cycle || p.cycle !== e.cycle ||
          p.player_id !== undefined || p.actor_id !== undefined) return [];
      const { entity_id, field, operation, authorizer, cycle, delivered } = p;
      return [{event_type:e.event_type, sequence:e.sequence,
        payload:{entity_id, field, operation, authorizer, cycle, delivered}}];
    }) : undefined;
    const snap = buildWatchLive({
      relay_version: this.world!.relay_version,
      field_industry: fieldIndustry,
      field_repairs: field && this.world!.annex?.phase === "open"
        ? (events.some(e => e.payload?.reason === "REPAIR_ITEM" && e.cycle === this.world!.cycle)
          ? Object.fromEntries(Object.entries(this.world!.seen_idempotency).filter(([, receipt]) =>
              receipt.events?.[0]?.payload?.reason === "REPAIR_ITEM")) : {})
        : undefined,
      industry_version: this.world!.industry_version,
      foundry_version: this.world!.foundry_version,
      grid_version: this.world!.grid_version,
      yard_version: this.world!.yard_version,
      settlement_pending: Boolean(this.world!.unsettled?.length),
      now,
      world_id: this.world!.world_id,
      cycle: this.world!.cycle,
      sequence: this.world!.sequence,
      rooms: this.world!.rooms as Record<string, WatchRoomIn>,
      players,
      events,
      held: this.watchHeld,
      handles: Object.fromEntries(
        Object.entries(this.world!.players || {}).map(([id, p]) => [id, p.handle]),
      ),
      world_status: this.meta!.status,
      freshness: marker,
      public_pulses: [
        ...publicCulturePulses(
          this.world!.culture,
          this.world!.cycle,
          Object.values(this.world!.reconstructions || {}).map((r) => ({
            subject_ref: r.subject_ref,
            visibility: r.visibility,
            claim: r.claim,
            epistemic: r.epistemic,
            author_id: r.author_player_id,
          })),
        ),
        ...publicPressurePulses(this.world!.pressure, this.world!.cycle),
        ...publicRumorPulses(this.world!.rumor, this.world!.cycle),
        ...(this.world!.institution_pulses || []).map((text) => locateInstitutionWatchPulse(this.world!, text)),
        ...publicEmergencyPulses(this.world!.organizations, this.world!.cycle).map((text) =>
          locateInstitutionWatchPulse(this.world!, text),
        ),
      ],
      rumor: this.world!.rumor,
      organizations: Object.values(this.world!.organizations || {}).map((o) => {
        const memberSet = new Set((o.members || []).map((m) => m.agent_id));
        const orgAgreementCount = publicAgreements.filter(
          (a) => (a.party_ids || []).some((pid) => pid === o.org_id || memberSet.has(pid)),
        ).length;
        return {
          org_id: o.org_id,
          name: o.name,
          charter: o.charter,
          status: o.status,
          offices: o.offices,
          public_notice: o.public_notice,
          active_agreement_count: orgAgreementCount,
        };
      }),
      agreements: publicAgreements.map((a) => ({
        status: a.status,
        visibility: a.visibility,
        party_ids: a.party_ids,
        agreement_type: a.agreement_type,
        formed_cycle: a.formed_cycle,
        expires_cycle: a.expires_cycle,
      })),
      // Let the public builder select both fields after checking visibility.
      reconstructions,
      scars: (this.world as { scars?: Array<{ room_id?: string; strength: number; visibility: string; domain: string; fossilized?: boolean }> } | null)?.scars,
      harvest_pressure: this.world!.co_evolution?.harvest_pressure,
      protocol_strength: this.world!.co_evolution?.protocol_strength,
      history_span: historySpan,
      lore_attractors: (this.world as { lore_attractors?: Array<{ room_id?: string; label: string; weight: number; basin: string }> } | null)?.lore_attractors,
      culture: this.world!.culture,
      stalls: this.world!.stalls,
      crime_residues: this.world!.crime_residues,
      crime_detections: this.world!.crime_detections,
      items: this.world!.items,
    });
    this.watchHeld = heldFromSnapshot(snap);
    if (
      this.watchCacheEpoch === startEpoch &&
      (!this.commandReceiptsEnabled() ||
        (this.commandCacheVerified && !this.commandCacheNeedsRepair))
    ) {
      this.watchSnapshotCache = {
        sequence: this.world!.sequence,
        freshness: marker,
        status: this.meta!.status,
        epoch: startEpoch,
        presenceUntil,
        snapshot: snap,
      };
    }
    return snap;
  }

  private async operatorWatchSnapshot(operatorId?: string) {
    await this.load();
    if (!(await this.verifyCommandProjection())) throw new CommandProjectionUnavailable();
    const lines = (await this.state.storage.get<OperatorWatchLine[]>("operator_watch_lines")) || [];
    return buildOperatorWatch({
      world_id: this.world!.world_id,
      cycle: this.world!.cycle,
      sequence: this.world!.sequence,
      rooms: this.world!.rooms,
      players: this.world!.players,
      lines,
      operator_id: operatorId,
    });
  }

  /**
   * The isolated-world admission rule for one WATCH socket. Hibernation
   * discards instance fields, so a retained socket must present the exact
   * binding before this world may serve it. False means "do not serve".
   */
  private async watchSocketAdmitted(ws: WebSocket): Promise<boolean> {
    // Hibernation discards instance fields; never let a retained socket load the default world.
    const attachment = ws.deserializeAttachment?.() as unknown;
    if (this.env.ISOLATED_WATCH_WORLD_ID === undefined) {
      if (attachment == null) return true;
      if (
        typeof attachment === "object" &&
        (attachment as { kind?: unknown }).kind === undefined &&
        (attachment as { world_id?: unknown }).world_id === undefined
      ) {
        return true;
      }
      return false;
    }
    const admitted = isolatedWatchWorldId(this.env.NOEMA_ENV, this.env.ISOLATED_WATCH_WORLD_ID, this.env.DEFAULT_WORLD_ID);
    if (!admitted || !attachment || typeof attachment !== "object" ||
        (attachment as { kind?: unknown }).kind !== "isolated-watch" ||
        (attachment as { world_id?: unknown }).world_id !== admitted) {
      return false;
    }
    const stored = await this.snapshotStorage.identity();
    if ((stored && stored.world_id !== admitted) || (this.world && this.world.world_id !== admitted)) {
      return false;
    }
    this.requestedWorldId = admitted;
    return true;
  }

  private isWatchSocketPaused(ws: WebSocket): boolean {
    const meta = this.watchSocketMeta.get(ws);
    if (meta?.paused === true) return true;
    const attachment = ws.deserializeAttachment?.() as { paused?: unknown } | null | undefined;
    return Boolean(attachment && typeof attachment === "object" && attachment.paused === true);
  }

  private setWatchSocketPaused(ws: WebSocket, paused: boolean): void {
    const meta = this.watchSocketMeta.get(ws) || {};
    meta.paused = paused;
    this.watchSocketMeta.set(ws, meta);
    if (typeof ws.serializeAttachment === "function") {
      try {
        const existing = ws.deserializeAttachment?.() as Record<string, unknown> | null | undefined;
        const next = existing && typeof existing === "object" ? { ...existing, paused } : { paused };
        ws.serializeAttachment(next);
      } catch {
        /* attachment optional on non-hibernating test mocks */
      }
    }
  }

  private closeDeadWatchSocket(ws: WebSocket, reason = "send failed"): void {
    this.watchSocketMeta.delete(ws);
    try {
      if (typeof ws.close === "function") ws.close(1011, reason);
    } catch {
      /* already closed */
    }
  }

  /**
   * D6 push and paced playback: after public events are stored, push the same
   * watch-live/1.0 snapshot the socket already serves — at most one per burst
   * window, and only when the public sequence moved. Presentation only: no new
   * fields, and a failure to push never disturbs the caller.
   */
  private async pushWatchSnapshot(): Promise<void> {
    if (typeof this.state.getWebSockets !== "function") return;
    const sockets = this.state.getWebSockets();
    if (!sockets || !sockets.length) return;
    const sequence = this.world?.sequence ?? 0;
    const decision = watchPushDecision({
      lastPushAt: this.watchLastPushAt,
      lastPushedSequence: this.watchLastPushedSequence,
      now: Date.now(),
      sequence,
    });
    if (!decision.push) return;
    if (decision.delayMs > 0) {
      // One pending paced push at a time; the later event joins it.
      if (this.watchPushTimer === null) {
        this.watchPushTimer = setTimeout(() => {
          this.watchPushTimer = null;
          void this.pushWatchSnapshot().catch(() => {});
        }, decision.delayMs);
      }
      return;
    }
    // Build once for every socket: a partial or failed snapshot is never sent.
    let text: string;
    try {
      text = JSON.stringify(await this.watchSnapshot());
    } catch {
      return;
    }
    for (const ws of sockets) {
      if (this.isWatchSocketPaused(ws)) continue;
      try {
        if (!(await this.watchSocketAdmitted(ws))) continue;
      } catch {
        continue;
      }
      try {
        ws.send(text);
      } catch {
        this.closeDeadWatchSocket(ws, "send failed");
      }
    }
    this.watchLastPushAt = Date.now();
    this.watchLastPushedSequence = sequence;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    const text = message.trim().toLowerCase();
    if (text === "pause") {
      this.setWatchSocketPaused(ws, true);
      return;
    }
    if (text !== "poll" && text !== "resume") {
      // Ignore unknown control frames cleanly without triggering snapshot builds.
      return;
    }
    const isResume = text === "resume";
    const wasPaused = this.isWatchSocketPaused(ws);
    if (!isResume && wasPaused) {
      // Honor paused state: ignore poll frames while paused.
      return;
    }
    if (isResume) {
      this.setWatchSocketPaused(ws, false);
    }
    try {
      if (!(await this.watchSocketAdmitted(ws))) {
        throw new Error("isolated WATCH socket binding unavailable");
      }
      const now = Date.now();
      const meta = this.watchSocketMeta.get(ws) || {};
      if (isResume && wasPaused) {
        if (typeof meta.lastResumeAt === "number" && now - meta.lastResumeAt < WATCH_POLL_MIN_INTERVAL_MS) {
          return;
        }
        meta.lastResumeAt = now;
        meta.lastPollAt = now;
      } else {
        if (typeof meta.lastPollAt === "number" && now - meta.lastPollAt < WATCH_POLL_MIN_INTERVAL_MS) {
          return;
        }
        meta.lastPollAt = now;
      }
      this.watchSocketMeta.set(ws, meta);
      const payload = JSON.stringify(await this.watchSnapshot());
      try {
        ws.send(payload);
      } catch {
        this.closeDeadWatchSocket(ws, "send failed");
      }
    } catch {
      try {
        ws.send(JSON.stringify({ pin: "watch-live/1.0", freshness: "unavailable" }));
      } catch {
        this.closeDeadWatchSocket(ws, "send failed");
      }
    }
  }

  webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): void {
    this.watchSocketMeta.delete(ws);
  }

  webSocketError(ws: WebSocket, _error: unknown): void {
    this.closeDeadWatchSocket(ws, "socket error");
  }

  private async tryReadOnlyObserveRequest(request: Request, url: URL): Promise<Response | null> {
    if (!this.world || !this.meta) return null;
    if (this.commandReceiptsEnabled() && (!this.commandCacheVerified || this.commandCacheNeedsRepair)) {
      return null;
    }
    if (isPlayerTempoPinned(this.world) || (this.world.unsettled && this.world.unsettled.length > 0)) {
      return null;
    }
    const raw = (await request.clone().json().catch(() => null)) as {
      principal?: PlayerPrincipal;
      envelope?: CommandEnvelope;
      world_id?: string;
      allow_bootstrap?: boolean;
    } | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const { principal, envelope: command, world_id, allow_bootstrap } = raw;
    if (!principal?.player_id || !command || command.command !== "OBSERVE" || allow_bootstrap === true) {
      return null;
    }
    const headerWorld = url.searchParams.get("world_id") || request.headers.get("x-noema-world-id");
    const requested = String(world_id || headerWorld || "").trim();
    const admitted = admitTestWorldId(requested, this.env.DEFAULT_WORLD_ID);
    if ((!admitted.ok && this.requestedWorldId !== null) || (admitted.ok && this.world.world_id !== admitted.world_id)) {
      return null;
    }
    const selectedObservation = Object.prototype.hasOwnProperty.call(
      command.arguments || {}, "observation_schema",
    );
    if (selectedObservation && command.arguments?.observation_schema !== "noema.hosted-observation/1") {
      return null;
    }
    if (typeof command.arguments?.line === "string" || command.arguments?._macro_step !== undefined) {
      return null;
    }
    const parsed = normalizeStructuredCommand(command.command, command.arguments || {});
    if (!parsed.ok || parsed.action.verb !== "OBSERVE") return null;

    const agent = requireAgentPlayer(principal);
    if (agent instanceof Response) return agent;
    if (fieldClaim(this.world, agent)) return Response.json(this.receiptError(command, "FORBIDDEN"), { status: 403 });
    const playerRec = this.world.players?.[agent.player_id];
    if (!playerRec?.entered) return null;
    if ((playerRec.lifecycle_status || "ACTIVE") !== "ACTIVE") {
      return Response.json({
        ok: false,
        request_id: command.request_id || "unknown",
        error: { code: "PLAYER_UNAVAILABLE", message: "This Player is no longer active." },
      }, { status: 403 });
    }
    if (command.player_id && command.player_id !== agent.player_id) {
      return Response.json(this.receiptError(command, "FORBIDDEN"), { status: 200 });
    }

    const replayKey = command.idempotency_key || command.request_id;
    const actionReplayId = replayKey
      ? JSON.stringify([this.world.world_id, this.meta.genesis_id ?? null, agent.player_id, replayKey])
      : null;
    if (actionReplayId && this.pendingActionOutcomes.has(actionReplayId)) return null;

    const cached = replayKey ? this.world.seen_idempotency?.[`${agent.player_id}::${replayKey}`] : undefined;
    if (this.commandReceiptsEnabled() && canonicalEventsForCommit(cached?.events).length) {
      return Response.json(this.receiptError(command, "IDEMPOTENCY_CONFLICT"), { status: 200 });
    }
    const committedOutcome = actionReplayId ? this.committedActionOutcomes.get(actionReplayId) : undefined;
    if (!permitsCommandReceipt(agent, this.world.world_id, command, committedOutcome ?? cached)) {
      return Response.json(this.receiptError(command, "FORBIDDEN"), { status: 200 });
    }
    if (committedOutcome) {
      const out = withoutReceiptBinding(structuredClone(committedOutcome));
      return Response.json(
        selectedObservation ? publishObservationIdentity(out, agent, this.world, this.meta) : out,
        { status: commandResultHttpStatus(out) },
      );
    }
    if (
      this.env.SUPABASE_URL &&
      this.env.SUPABASE_SERVICE_ROLE_KEY &&
      cached?.ok &&
      canonicalEventsForCommit(cached.events).length &&
      !committedOutcome
    ) {
      return Response.json({
        ok: false,
        request_id: command.request_id || "unknown",
        error: { code: "COMMAND_FAILED", message: "The prior action is not acknowledged locally. Retry after canonical resync." },
      });
    }
    if (cached) {
      const out = withoutReceiptBinding(structuredClone(cached));
      return Response.json(
        selectedObservation ? publishObservationIdentity(out, agent, this.world, this.meta) : out,
        { status: commandResultHttpStatus(out) },
      );
    }
    if (command.idempotency_key && actionReplayId) {
      const obsCached = this.readObserveCache.get(actionReplayId);
      if (obsCached) {
        if (this.commandReceiptsEnabled()) {
          const binding = await commandReceiptBinding(this.world.world_id, agent.player_id, command);
          if (obsCached.intent_digest && obsCached.intent_digest !== binding.intent_digest) {
            return Response.json(this.receiptError(command, "IDEMPOTENCY_CONFLICT"), { status: 200 });
          }
        }
        const out = withoutReceiptBinding(structuredClone(obsCached.result));
        return Response.json(
          selectedObservation ? publishObservationIdentity(out, agent, this.world, this.meta) : out,
          { status: commandResultHttpStatus(out) },
        );
      }
    }

    // All replay and permission checks above ran against the full ledger.
    // This unpinned OBSERVE is a miss and its scratch result is never saved.
    // Keep every semantic field isolated without cloning unrelated receipts.
    const viewWorld = structuredClone({ ...this.world, seen_idempotency: {} });
    this.occupancy(viewWorld, agent.player_id);
    const applied = await applyWorldCommand(viewWorld, agent, command, async () => true, {
      now: Date.now(),
      worldPaused: this.meta.status === "PAUSED",
      holdTempoAdmission: true,
      admission: "hosted",
    });
    if (command.idempotency_key && actionReplayId && applied.ok) {
      const intent_digest = this.commandReceiptsEnabled()
        ? (await commandReceiptBinding(this.world.world_id, agent.player_id, command)).intent_digest
        : null;
      this.readObserveCache.set(actionReplayId, { intent_digest, result: structuredClone(applied) });
      if (this.readObserveCache.size > 200) {
        const oldest = this.readObserveCache.keys().next().value;
        if (oldest !== undefined) this.readObserveCache.delete(oldest);
      }
    }
    const result = selectedObservation
      ? publishObservationIdentity(applied, agent, viewWorld, this.meta)
      : applied;
    return Response.json(result, { status: commandResultHttpStatus(result) });
  }

  async fetch(request: Request): Promise<Response> {
    try {
      // The local test store mutates a working copy until save or rollback.
      // Preserve the bounded read-only OBSERVE path inside the same queue.
      if (this.localTestStore() && (request.method === "GET" || request.method === "POST")) {
        return await this.serializeCommand(async () => {
          if (request.method === "POST" && this.env.NOEMA_BOUNDED_REPLAY_STORAGE === "1") {
            const url = new URL(request.url);
            if (url.pathname === "/do/command") {
              const fast = await this.tryReadOnlyObserveRequest(request, url);
              if (fast) return fast;
            }
          }
          return this.handleRequest(request);
        });
      }
      if (request.method === "POST" && this.serializesWorldWrites()) {
        const url = new URL(request.url);
        if (url.pathname === "/do/command") {
          const fastObserve = await this.tryReadOnlyObserveRequest(request, url);
          if (fastObserve) return fastObserve;
        }
        return await this.serializeCommand(() => this.handleRequest(request));
      }
      return await this.handleRequest(request);
    } catch (error) {
      if (error instanceof WorldHeadUnavailableError) {
        return Response.json(
          { ok: false, error: { code: "SETTLEMENT_RESYNC", message: HEAD_READ_RESYNC_MESSAGE } },
          { status: 200 },
        );
      }
      if (!(error instanceof CommandProjectionUnavailable)) throw error;
      return Response.json({ freshness: "unavailable", error: { code: "SETTLEMENT_RESYNC" } }, { status: 503 });
    }
  }

  private async handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "POST" && (path === "/isolated-instance/probe" || path === "/isolated-instance/evict")) {
      const requested = request.headers.get("x-noema-world-id") || "";
      const admitted = isolatedWatchWorldId(this.env.NOEMA_ENV, requested, this.env.DEFAULT_WORLD_ID);
      if (!admitted || admitted !== this.env.ISOLATED_WATCH_WORLD_ID) {
        return Response.json({ ok: false }, { status: 403 });
      }
      const stored = await this.snapshotStorage.identity();
      if ((stored && stored.world_id !== admitted) || (this.world && this.world.world_id !== admitted)) {
        return Response.json({ ok: false }, { status: 403 });
      }
      if (path === "/isolated-instance/evict") {
        // The deployed runtime supports retryAlarm; the checked-in generated type predates it.
        (this.state.abort as (reason: string, options: { retryAlarm: boolean }) => void)(
          "isolated verification reset", { retryAlarm: false },
        );
        throw new Error("DO abort unexpectedly returned");
      }
      return Response.json({ world_id: admitted, instance_id: this.instanceId });
    }

    if (request.method === "POST" && path === "/isolated-tempo/pin") {
      if (this.env.NOEMA_ENV !== "test") return Response.json({ ok: false }, { status: 404 });
      const body: unknown = await request.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          Object.keys(body).some((key) => key !== "world_id")) {
        return Response.json({ error: { code: "INVALID_REQUEST" } }, { status: 400 });
      }
      const raw = (body as { world_id?: unknown }).world_id;
      const admitted = typeof raw === "string" ? isolatedWatchWorldId(this.env.NOEMA_ENV, raw, this.env.DEFAULT_WORLD_ID) : null;
      if (!admitted || admitted !== this.env.ISOLATED_WATCH_WORLD_ID ||
          request.headers.get("x-noema-world-id") !== admitted) {
        return Response.json({ ok: false }, { status: 403 });
      }
      const stored = await this.snapshotStorage.identity();
      if ((stored && stored.world_id !== admitted) || (this.world && this.world.world_id !== admitted)) {
        return Response.json({ ok: false }, { status: 403 });
      }
      if (!stored) return Response.json({ error: { code: "CONFLICT", message: "test world must be initialized" } }, { status: 409 });
      this.requestedWorldId = admitted;
      await this.load();
      if (this.world!.world_id !== admitted) return Response.json({ ok: false }, { status: 403 });
      const beforePin = structuredClone(this.world!);
      const now = Date.now();
      const pinned = pinPlayerTempo(this.world!, {
        mode: "OBSERVED_LIVE", now, reason: "isolated alarm proof", defaultWorldId: this.env.DEFAULT_WORLD_ID,
      });
      if (!pinned.ok) return Response.json({ error: { code: pinned.code, message: pinned.message } }, { status: 409 });
      let persisted = false;
      try { persisted = await this.save(); } catch { persisted = false; }
      if (!persisted) {
        this.world = beforePin;
        return Response.json({ error: { code: "CONFLICT", message: "isolated tempo pin was not persisted" } }, { status: 503 });
      }
      await this.scheduleTempoAlarm(now);
      return Response.json({ ok: true, world_id: admitted, player_tempo: publicTempoProjection(this.world!, now) });
    }

    if (request.method === "POST" && path === "/admin-seed-aliases") {
      const body = (await request.json().catch(() => ({}))) as { world_id?: string; player_id?: string; aliases?: unknown };
      // Test-only: re-check independently of the gateway before any load or write.
      const admitted = isolatedWatchWorldId(this.env.NOEMA_ENV, body.world_id, this.env.DEFAULT_WORLD_ID);
      if (!admitted || admitted !== this.env.ISOLATED_WATCH_WORLD_ID || request.headers.get("x-noema-world-id") !== admitted) {
        return Response.json({ ok: false }, { status: 403 });
      }
      const aliases = parseSeedAliases(body.aliases);
      if (!aliases) return Response.json({ error: { code: "INVALID_REQUEST", message: "invalid aliases" } }, { status: 400 });
      this.requestedWorldId = admitted;
      await this.load();
      const stored = await this.snapshotStorage.identity();
      if ((stored && stored.world_id !== admitted) || this.world!.world_id !== admitted) {
        return Response.json({ ok: false }, { status: 403 });
      }
      const player = this.world!.players[String(body.player_id || "")];
      if (!player) return Response.json({ error: { code: "PLAYER_NOT_FOUND", message: "player not entered" } }, { status: 404 });
      player.command_aliases = aliases;
      await this.save();
      return Response.json({ ok: true, world_id: this.world!.world_id, alias_count: Object.keys(player.command_aliases).length });
    }

    if (path.endsWith("/ratelimit") || path === "/ratelimit") {
      if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
      const body = (await request.json().catch(() => ({}))) as {
        key?: string;
        limit?: number;
        windowMs?: number;
        now?: number;
      };
      const key = String(body.key || "");
      const limit = Number(body.limit);
      const windowMs = Number(body.windowMs);
      const now = Number(body.now) || Date.now();
      if (!key || !Number.isFinite(limit) || !Number.isFinite(windowMs) || limit < 1 || windowMs < 1) {
        return Response.json({ error: "invalid ratelimit" }, { status: 400 });
      }
      const allowed = await durableRateLimitHit(this.state.storage, key, limit, windowMs, now);
      if (!this.rateLimitSweepArmed) {
        try {
          await armRateLimitSweep(this.state.storage, Date.now());
          this.rateLimitSweepArmed = true;
        } catch {
          // Cleanup is best-effort and never changes the answer; the next hit retries.
        }
      }
      return Response.json({ allowed });
    }

    if (path.endsWith("/enroll") || path === "/enroll") {
      const bag =
        (await this.state.storage.get<Record<string, EnrollmentRecord>>("enrollments")) || {};
      if (request.method === "PUT") {
        const rec = (await request.json()) as EnrollmentRecord;
        if (!rec?.enrollment_id) return Response.json({ error: "enrollment_id required" }, { status: 400 });
        bag[rec.enrollment_id] = rec;
        await this.state.storage.put("enrollments", bag);
        return Response.json({ ok: true });
      }
      if (request.method === "GET") {
        const id = url.searchParams.get("id");
        if (id) {
          const rec = bag[id];
          if (!rec) return new Response("{}", { status: 404 });
          return Response.json(rec);
        }
        return Response.json({ records: Object.values(bag) });
      }
      return new Response("method not allowed", { status: 405 });
    }

    if (path.endsWith("/revoke") || path === "/revoke") {
      const bag =
        (await this.state.storage.get<Record<string, RevocationRecord>>("revocations")) || {};
      if (request.method === "PUT") {
        const rec = (await request.json()) as RevocationRecord;
        if (!rec?.kind || !rec?.id) return Response.json({ error: "kind and id required" }, { status: 400 });
        bag[`${rec.kind}:${rec.id}`] = rec;
        await this.state.storage.put("revocations", bag);
        return Response.json({ ok: true });
      }
      if (request.method === "GET") {
        const kind = url.searchParams.get("kind") || "";
        const id = url.searchParams.get("id") || "";
        const rec = bag[`${kind}:${id}`];
        if (!rec) return new Response("{}", { status: 404 });
        return Response.json(rec);
      }
      return new Response("method not allowed", { status: 405 });
    }

    if (path.endsWith("/appearance/invalidate-watch") || path === "/appearance/invalidate-watch") {
      if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
      this.invalidateWatchCache();
      return Response.json({ ok: true });
    }

    if (path.endsWith("/appearance/list") || path === "/appearance/list") {
      if (request.headers.get(APPEARANCE_STORE_HEADER) !== "1" || this.world) {
        return Response.json(
          { error: { code: "FORBIDDEN", message: "appearance store routes require enrollment DO" } },
          { status: 403 },
        );
      }
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const bag =
        (await this.state.storage.get<Record<string, PlayerAppearanceRecord>>("player_appearances")) || {};
      return Response.json({ records: bag });
    }

    if (path.endsWith("/appearance") || path === "/appearance") {
      if (request.headers.get(APPEARANCE_STORE_HEADER) !== "1" || this.world) {
        return Response.json(
          { error: { code: "FORBIDDEN", message: "appearance store routes require enrollment DO" } },
          { status: 403 },
        );
      }
      if (request.method === "GET") {
        const playerId = (url.searchParams.get("player_id") || "").trim();
        if (!playerId) return new Response("{}", { status: 404 });
        const bag =
          (await this.state.storage.get<Record<string, PlayerAppearanceRecord>>("player_appearances")) || {};
        const rec = bag[playerId];
        if (!rec) return new Response("{}", { status: 404 });
        return Response.json(rec);
      }
      if (request.method === "PUT") {
        const body = (await request.json().catch(() => ({}))) as {
          player_id?: unknown;
          genome?: unknown;
          now?: unknown;
          effective_world_seq?: unknown;
        };
        const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
        if (!playerId) return Response.json({ error: { code: "INVALID_REQUEST", message: "player_id required" } }, { status: 400 });
        const validated = validateAppearanceGenome(body.genome);
        if (!validated.ok) {
          return Response.json({ error: { code: "INVALID_APPEARANCE", message: validated.error } }, { status: 400 });
        }
        const nowMs = typeof body.now === "number" && Number.isFinite(body.now) ? body.now : Date.now();
        const effective_world_seq =
          typeof body.effective_world_seq === "number" && Number.isInteger(body.effective_world_seq) && body.effective_world_seq >= 0
            ? body.effective_world_seq
            : 0;
        return this.serializeDeviceOp(async () => {
          const bag =
            (await this.state.storage.get<Record<string, PlayerAppearanceRecord>>("player_appearances")) || {};
          const existing = bag[playerId] ?? null;
          const result = applyPlayerAppearanceUpdate(existing, validated.value, {
            player_id: playerId,
            nowMs,
            effective_world_seq,
          });
          if (result.outcome === "created" || result.outcome === "updated") {
            bag[playerId] = result.record;
            await this.state.storage.put("player_appearances", bag);
          }
          const status =
            result.outcome === "immutable_conflict" ? 409 : result.outcome === "cooldown" ? 429 : 200;
          return Response.json(result, { status });
        });
      }
      return new Response("method not allowed", { status: 405 });
    }

    if (path.endsWith("/device/redeem") || path === "/device/redeem") {
      if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
      const body = (await request.json().catch(() => ({}))) as {
        device_code_hash?: string;
        device_code?: string;
        now?: number;
      };
      const hash =
        typeof body.device_code_hash === "string" && body.device_code_hash.trim()
          ? body.device_code_hash.trim()
          : typeof body.device_code === "string" && body.device_code
            ? await hashDeviceSecret(body.device_code)
            : "";
      if (!hash) return Response.json({ error: "device_code_hash required" }, { status: 400 });
      const now = typeof body.now === "number" && Number.isFinite(body.now) ? body.now : Date.now();
      return this.serializeDeviceOp(async () => {
        type StoredDevice = DeviceRecord & { device_code?: string; access_token?: unknown };
        const bag = (await this.state.storage.get<Record<string, StoredDevice>>("devices")) || {};
        let matchedKey: string | null = null;
        let matchedRaw: StoredDevice | null = null;
        if (bag[hash]) {
          matchedKey = hash;
          matchedRaw = bag[hash];
        } else {
          // One-TTL dual-read migration: locate legacy records keyed by raw device_code.
          for (const [key, entry] of Object.entries(bag)) {
            if (!entry || typeof entry !== "object") continue;
            const byField = typeof entry.device_code_hash === "string" && entry.device_code_hash === hash;
            const byRawField =
              !byField && typeof entry.device_code === "string" && (await hashDeviceSecret(entry.device_code)) === hash;
            const byRawKey =
              !byField && !byRawField && key !== entry.device_code_hash && (await hashDeviceSecret(key)) === hash;
            if (byField || byRawField || byRawKey) {
              matchedKey = key;
              matchedRaw = entry;
              break;
            }
          }
        }
        if (!matchedKey || !matchedRaw) {
          return Response.json({ outcome: "not_found" }, { status: 404 });
        }
        const rec = sanitizeDeviceRecord({ ...matchedRaw, device_code_hash: hash });
        const exp = Date.parse(rec.expires_at);
        const isExpired = Number.isFinite(exp) && exp <= now;
        if (rec.status === "pending") {
          if (isExpired) {
            const expiredRec = sanitizeDeviceRecord({ ...rec, status: "expired" });
            if (matchedKey !== hash) delete bag[matchedKey];
            bag[hash] = expiredRec;
            pruneExpiredDeviceRecords(bag, now, DEVICE_PRUNE_GRACE_MS, hash);
            await this.state.storage.put("devices", bag);
            return Response.json({ outcome: "expired", record: expiredRec }, { status: 409 });
          }
          return Response.json({ outcome: "pending", record: rec }, { status: 200 });
        }
        if (rec.status === "expired") {
          return Response.json({ outcome: "expired", record: rec }, { status: 409 });
        }
        if (rec.status === "denied") {
          return Response.json({ outcome: "denied", record: rec }, { status: 409 });
        }
        if (rec.status === "redeemed") {
          return Response.json({ outcome: "already_redeemed", code: "ALREADY_REDEEMED", record: rec }, { status: 409 });
        }
        if (rec.status === "approved") {
          if (isExpired) {
            const expiredRec = sanitizeDeviceRecord({ ...rec, status: "expired" });
            if (matchedKey !== hash) delete bag[matchedKey];
            bag[hash] = expiredRec;
            pruneExpiredDeviceRecords(bag, now, DEVICE_PRUNE_GRACE_MS, hash);
            await this.state.storage.put("devices", bag);
            return Response.json({ outcome: "expired", record: expiredRec }, { status: 409 });
          }
          if (!rec.player_id || !rec.controller_id) {
            return Response.json({ outcome: "missing_binding", record: rec }, { status: 409 });
          }
          const redeemed = sanitizeDeviceRecord({ ...rec, status: "redeemed" });
          if (matchedKey !== hash) delete bag[matchedKey];
          bag[hash] = redeemed;
          pruneExpiredDeviceRecords(bag, now, DEVICE_PRUNE_GRACE_MS, hash);
          await this.state.storage.put("devices", bag);
          return Response.json({ outcome: "redeemed", record: redeemed }, { status: 200 });
        }
        return Response.json({ outcome: "already_redeemed", code: "ALREADY_REDEEMED", record: rec }, { status: 409 });
      });
    }

    if (path.endsWith("/device") || path === "/device") {
      type StoredDevice = DeviceRecord & { device_code?: string; access_token?: unknown };
      if (request.method === "PUT") {
        const incoming = (await request.json()) as StoredDevice;
        const hash =
          typeof incoming?.device_code_hash === "string" && incoming.device_code_hash.trim()
            ? incoming.device_code_hash.trim()
            : "";
        if (!hash) return Response.json({ error: "device_code_hash required" }, { status: 400 });
        const nowParam = Number(url.searchParams.get("now"));
        const now = Number.isFinite(nowParam) && nowParam > 0 ? nowParam : Date.now();
        return this.serializeDeviceOp(async () => {
          const bag = (await this.state.storage.get<Record<string, StoredDevice>>("devices")) || {};
          // Locate any existing hash-keyed or legacy raw-keyed entry for this device_code_hash.
          let existing: StoredDevice | null = bag[hash] || null;
          const legacyKeys: string[] = [];
          for (const [key, entry] of Object.entries(bag)) {
            if (key === hash || !entry || typeof entry !== "object") continue;
            const sameHash = entry.device_code_hash === hash;
            const sameRaw =
              !sameHash &&
              ((typeof entry.device_code === "string" && (await hashDeviceSecret(entry.device_code)) === hash) ||
                (await hashDeviceSecret(key)) === hash);
            if (sameHash || sameRaw) {
              if (!existing) existing = entry;
              legacyKeys.push(key);
            }
          }
          // Monotonic state guard: once a record leaves "pending", PUT must never overwrite it.
          if (existing && existing.status !== "pending") {
            return Response.json(
              {
                error: { code: "INVALID_STATE", message: `device enrollment is ${existing.status}` },
                status: existing.status,
              },
              { status: 409 },
            );
          }
          for (const key of legacyKeys) delete bag[key];
          const clean = sanitizeDeviceRecord({ ...incoming, device_code_hash: hash });
          bag[hash] = clean;
          pruneExpiredDeviceRecords(bag, now, DEVICE_PRUNE_GRACE_MS, hash);
          await this.state.storage.put("devices", bag);
          return Response.json({ ok: true });
        });
      }
      if (request.method === "GET") {
        const bag = (await this.state.storage.get<Record<string, StoredDevice>>("devices")) || {};
        const deviceCodeHashParam = (url.searchParams.get("device_code_hash") || "").trim();
        const rawDeviceCodeParam = url.searchParams.get("device_code") || "";
        const lookupHash = deviceCodeHashParam || (rawDeviceCodeParam ? await hashDeviceSecret(rawDeviceCodeParam) : "");
        const userCode = (url.searchParams.get("user_code") || "").replace(/[^a-fA-F0-9]/g, "").toUpperCase();
        const reviewTokenHash = url.searchParams.get("review_token_hash") || "";
        const hydrate = async (key: string, entry: StoredDevice): Promise<DeviceRecord> => {
          const h =
            typeof entry.device_code_hash === "string" && entry.device_code_hash
              ? entry.device_code_hash
              : await hashDeviceSecret(typeof entry.device_code === "string" && entry.device_code ? entry.device_code : key);
          return sanitizeDeviceRecord({ ...entry, device_code_hash: h });
        };
        if (lookupHash) {
          if (bag[lookupHash]) {
            return Response.json(await hydrate(lookupHash, bag[lookupHash]));
          }
          // One-TTL dual-read migration: fall back to legacy raw-keyed entries.
          for (const [key, entry] of Object.entries(bag)) {
            if (!entry || typeof entry !== "object") continue;
            const byField = typeof entry.device_code_hash === "string" && entry.device_code_hash === lookupHash;
            const byRawField =
              !byField && typeof entry.device_code === "string" && (await hashDeviceSecret(entry.device_code)) === lookupHash;
            const byRawKey =
              !byField && !byRawField && key !== entry.device_code_hash && (await hashDeviceSecret(key)) === lookupHash;
            if (byField || byRawField || byRawKey) {
              return Response.json(sanitizeDeviceRecord({ ...entry, device_code_hash: lookupHash }));
            }
          }
          return new Response("{}", { status: 404 });
        }
        if (userCode) {
          const found = Object.entries(bag).find(
            ([, r]) => typeof r?.user_code === "string" && r.user_code.replace(/-/g, "").toUpperCase() === userCode,
          );
          if (!found) return new Response("{}", { status: 404 });
          return Response.json(await hydrate(found[0], found[1]));
        }
        if (reviewTokenHash) {
          const found = Object.entries(bag).find(([, r]) => r?.review_token_hash === reviewTokenHash);
          if (!found) return new Response("{}", { status: 404 });
          return Response.json(await hydrate(found[0], found[1]));
        }
        // No resolvable lookup key — same as unknown id (do not list the bag).
        return new Response("{}", { status: 404 });
      }
      return new Response("method not allowed", { status: 405 });
    }

    if (request.method === "GET" && path.endsWith("/health")) {
      this.bindAdminGenesisWorld(request);
      await this.load();
      return Response.json({
        ok: true,
        world_id: this.world!.world_id,
        world_name: this.world!.world_name || null,
        cycle: this.world!.cycle,
        sequence: this.world!.sequence,
        players: countLivePlayers(this.world!.players),
        status: this.meta!.status,
        settlement_health: this.meta!.settlement_health || "HEALTHY",
        genesis_id: this.meta!.genesis_id || null,
        playable: isUsableLiveWorld(this.world),
      });
    }

    if (request.method === "GET" && path.endsWith("/watch")) {
      const forbidden = await this.bindIsolatedWatch(request);
      if (forbidden) return forbidden;
      const beforeParam = url.searchParams.get("before_sequence");
      if (beforeParam !== null) {
        const beforeSeq = Number(beforeParam);
        if (!/^\d+$/.test(beforeParam) || !Number.isSafeInteger(beforeSeq)) {
          return Response.json(
            { error: { code: "INVALID_REQUEST", message: "before_sequence must be a non-negative safe integer" } },
            { status: 400 },
          );
        }
        const limitParam = url.searchParams.get("limit");
        let limit = 8;
        if (limitParam !== null) {
          const parsedLimit = Number(limitParam);
          if (!/^\d+$/.test(limitParam) || parsedLimit < 1 || parsedLimit > MAX_WATCH_HISTORY_LIMIT) {
            return Response.json(
              { error: { code: "INVALID_REQUEST", message: `limit must be an integer between 1 and ${MAX_WATCH_HISTORY_LIMIT}` } },
              { status: 400 },
            );
          }
          limit = parsedLimit;
        }
        const tierParam = url.searchParams.get("tier");
        let tier: Array<"MAJOR" | "NOTABLE"> | undefined;
        if (tierParam !== null && tierParam !== "") {
          const parts = tierParam.split(",").map((p) => p.trim().toUpperCase()).filter(Boolean);
          if (!parts.length || parts.some((p) => p !== "MAJOR" && p !== "NOTABLE")) {
            return Response.json(
              { error: { code: "INVALID_REQUEST", message: "tier must be MAJOR, NOTABLE, or MAJOR,NOTABLE" } },
              { status: 400 },
            );
          }
          tier = Array.from(new Set(parts)) as Array<"MAJOR" | "NOTABLE">;
        }
        const roomIdParam = url.searchParams.get("room_id");
        const room_id = roomIdParam !== null && roomIdParam.trim() ? roomIdParam.trim().slice(0, 96) : undefined;
        const cycleParam = url.searchParams.get("cycle");
        let cycle: number | undefined;
        if (cycleParam !== null && cycleParam !== "") {
          const parsedCycle = Number(cycleParam);
          if (!/^\d+$/.test(cycleParam) || !Number.isSafeInteger(parsedCycle)) {
            return Response.json(
              { error: { code: "INVALID_REQUEST", message: "cycle must be a non-negative safe integer" } },
              { status: 400 },
            );
          }
          cycle = parsedCycle;
        }
        return Response.json(await this.watchHistorySnapshot(beforeSeq, limit, { tier, room_id, cycle }));
      }
      return Response.json(await this.watchSnapshot());
    }
    if (request.method === "GET" && path.endsWith("/watch-map")) {
      const forbidden = await this.bindIsolatedWatch(request);
      if (forbidden) return forbidden;
      const live = await this.watchSnapshot();
      const w = this.world;
      return Response.json(
        buildWatchMap({
          live,
          scars: (w as { scars?: Array<{ room_id?: string; strength: number; visibility: string; domain: string }> } | null)?.scars,
          harvest_pressure: w?.co_evolution?.harvest_pressure,
          protocol_strength: w?.co_evolution?.protocol_strength,
          reconstructions: Object.values(w?.reconstructions || {}).map((r) => ({
            fidelity: (r as { fidelity?: number }).fidelity,
            visibility: r.visibility,
          })),
        }),
      );
    }

    if (request.method === "GET" && path.endsWith("/admin-watch")) {
      const operatorId = parseOperatorId(url.searchParams.get("operator_id"));
      return Response.json(await this.operatorWatchSnapshot(operatorId));
    }

    if (path.endsWith("/watch-stream") && request.headers.get("Upgrade") === "websocket") {
      const forbidden = await this.bindIsolatedWatch(request);
      if (forbidden) return forbidden;
      const activeSockets = typeof this.state.getWebSockets === "function" ? this.state.getWebSockets().length : 0;
      if (activeSockets >= MAX_WATCH_SOCKETS) {
        return Response.json(
          { error: { code: "WATCH_CAPACITY", message: "WATCH stream at capacity" } },
          { status: 503 },
        );
      }
      const pair = new WebSocketPair();
      if (this.env.ISOLATED_WATCH_WORLD_ID !== undefined) {
        // Only the validated, configured target may survive on a hibernating socket.
        pair[1].serializeAttachment({ kind: "isolated-watch", world_id: this.requestedWorldId });
      }
      this.state.acceptWebSocket(pair[1]);
      try {
        pair[1].send(JSON.stringify(await this.watchSnapshot()));
      } catch {
        try {
          pair[1].send(JSON.stringify({ pin: "watch-live/1.0", freshness: "unavailable" }));
        } catch {
          this.closeDeadWatchSocket(pair[1], "initial send failed");
        }
      }
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (request.method === "GET" && path.endsWith("/admin-status")) {
      const rawStoredWorld = await this.snapshotStorage.inspect();
      const compatibilityEvidence = buildCompatibilityEvidence(rawStoredWorld);
      await this.load();
      const roomList = Object.values(this.world!.rooms);
      const digestEvents = await loadDigest(this.state.storage);
      const compactionReceipts =
        (await this.state.storage.get<CompactionReceipt[]>(COMPACTION_RECEIPTS_STORAGE_KEY)) || [];
      const rollbackEvidence = await buildRollbackEvidence(this.world!, digestEvents);
      const bindings = await this.state.storage.get<Record<string, WatchResidentBinding>>("watch_resident_bindings");
      const reserved = new Set(Object.values(bindings ?? {}).map(b => b.id));
      // Read the same public projection as WATCH. A failed preview must never
      // prevent the operator from withdrawing a public assignment.
      const projected = reserved.size
        ? await this.watchSnapshot().then(s => Array.isArray(s.agents)
          ? new Set(s.agents.map(a => a.resident_id)) : null).catch(() => null)
        : null;
      const now = Date.now();
      const describeBinding = (player: ReturnType<typeof listLivePlayers>[number]) => {
        const binding = bindings?.[player.player_id];
        const eligible = isResidentAgent(player.player_id, player) && player.entered;
        return {
          ...player,
          present_now: isPresentNow(player, now),
          resident_eligible: eligible,
          ...(binding && {
            public_activity: binding.enabled,
            resident_id: binding.id,
            resident_visible: projected?.has(binding.id) ?? null,
          }),
        };
      };
      const livePlayers = listLivePlayers(this.world!.players, now).map(describeBinding);
      return Response.json({
        world_id: this.world!.world_id,
        world_name: this.world!.world_name,
        cycle: this.world!.cycle,
        sequence: this.world!.sequence,
        persisted_player_count: Object.keys(this.world!.players || {}).length,
        players_present: countLivePlayers(this.world!.players),
        player_ids: livePlayers.map((p) => p.player_id),
        available_residents: RESIDENT_IDS.filter(id => !reserved.has(id)),
        live_players: livePlayers,
        system_actors: listSystemActors(this.world!.players).map(describeBinding),
        rooms: roomList.map((r) => ({
          room_id: r.room_id,
          name: r.name,
          entity_count: r.entities.length,
          exit_count: r.exits.length,
        })),
        room_count: roomList.length,
        entity_count: roomList.reduce((n, r) => n + r.entities.length, 0),
        unsettled_count: this.world!.unsettled.length,
        entry_room_id: this.world!.entry_room_id,
        settlement_health: this.meta!.settlement_health || "HEALTHY",
        rollback_evidence: rollbackEvidence,
        compatibility_evidence: compatibilityEvidence,
        compaction_receipts: compactionReceipts,
        meta: this.publicMeta(),
        preview_count: Object.keys(this.previews).length,
        player_tempo: publicTempoProjection(this.world!, Date.now()),
        pressure: adminPressureView(this.world!.pressure),
        emergency_scopes: Object.values(this.world!.organizations || {}).flatMap((o) =>
          (o.emergency_scopes || []).map((s) => ({
            scope_id: s.scope_id,
            institution_id: s.institution_id,
            holder_player_id: s.holder_player_id,
            capability: s.capability,
            target_ref: s.target_ref,
            start_cycle: s.start_cycle,
            end_cycle: s.end_cycle,
            status: s.status,
            succession: s.succession || null,
          })),
        ),
        offices: Object.values(this.world!.organizations || {}).flatMap((o) =>
          Object.values(o.offices || {}).map((office) => ({
            office_id: office.office_id,
            institution_id: office.institution_id,
            display_name: office.display_name,
            status: office.status,
            holder_player_id: office.holder_player_id || null,
            authority_profile: office.authority_profile,
            succession: office.succession || null,
          })),
        ),
      });
    }

    if (request.method === "POST" && path.endsWith("/operator/player/public-activity")) {
      if (request.headers.get("x-noema-world-id") === this.env.ISOLATED_WATCH_WORLD_ID) {
        const denied = await this.bindIsolatedWatch(request);
        if (denied) return denied;
      } else {
        this.bindAdminGenesisWorld(request);
      }
      await this.load();
      const body = (await request.json().catch(() => ({}))) as {
        player_id?: unknown;
        public_activity?: unknown;
        resident_id?: unknown;
      };
      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      if (!playerId || typeof body.public_activity !== "boolean") {
        return Response.json(
          { error: { code: "INVALID_REQUEST", message: "player_id and boolean public_activity required" } },
          { status: 400 },
        );
      }
      const player = Object.hasOwn(this.world!.players, playerId) ? this.world!.players[playerId] : undefined;
      if (!player) {
        return Response.json(
          { error: { code: "PLAYER_NOT_FOUND", message: "player not found" } },
          { status: 404 },
        );
      }
      const update = this.residentBindingWrite.then(async () => {
        const bindings = await this.state.storage.get<Record<string, WatchResidentBinding>>("watch_resident_bindings") ?? {};
        const existing = bindings[playerId];
        const residentId = body.resident_id;
        const publicActivity = body.public_activity === true;
        if (residentId !== undefined) {
          if (!isWatchResidentId(residentId) || !publicActivity) {
            return Response.json(
              { error: { code: "INVALID_REQUEST", message: "resident_id requires a canonical id and public_activity=true" } },
              { status: 400 },
            );
          }
          if (!player.entered || !isResidentAgent(playerId, player)) {
            return Response.json(
              { error: { code: "INELIGIBLE_RESIDENT", message: "resident binding requires an entered Agent Player outside the maintenance and tester roles" } },
              { status: 409 },
            );
          }
          if ((existing && existing.id !== residentId) ||
            Object.entries(bindings).some(([id, candidate]) => id !== playerId && candidate.id === residentId)) {
            return Response.json(
              { error: { code: "RESIDENT_BINDING_CONFLICT", message: "resident identity is already assigned" } },
              { status: 409 },
            );
          }
        }
        const id = existing?.id ?? (isWatchResidentId(residentId) ? residentId : undefined);
        if (id) {
          if (!existing || existing.enabled !== publicActivity) {
            bindings[playerId] = { id, enabled: publicActivity, after_sequence: this.world!.sequence };
            await this.state.storage.put("watch_resident_bindings", bindings);
            this.invalidateWatchCache();
          }
        } else {
          // Existing RFC-0134 visibility control for Players without a character binding.
          player.public_activity = publicActivity;
          await this.save();
        }
        await this.pushWatchSnapshot().catch(() => {});
        return Response.json({
          ok: true,
          world_id: this.world!.world_id,
          player_id: playerId,
          public_activity: publicActivity,
          ...(publicActivity && id ? { resident_id: id } : {}),
        });
      });
      this.residentBindingWrite = update.then(() => {}, () => {});
      return update;
    }

    if (request.method === "POST" && path.endsWith("/admin-lifecycle")) {
      const body = (await request.json()) as { action?: string; reason?: string; world_id?: string };
      const bound = lifecycleRequestedWorldId(body.world_id || request.headers.get("x-noema-world-id"));
      this.requestedWorldId = bound;
      await this.load();
      const action = String(body.action || "").toLowerCase();
      if (action === "recover") {
        const stored = await this.snapshotStorage.inspect();
        const boundWorld = recoverBoundWorldId(bound, stored?.world_id, this.world?.world_id);
        if (!boundWorld.ok) {
          return Response.json(
            { error: { code: boundWorld.code, message: boundWorld.message } },
            { status: 403 },
          );
        }
        const recovered = await runIncidentRecover(
          {
            status: this.meta!.status,
            settlement: (this.meta!.settlement_health || "HEALTHY") as SettlementHealth,
            storedWorld: stored,
            currentWorld: this.world!,
            genesisId: this.meta!.genesis_id || null,
            writerGeneration: this.meta!.writer_generation || "do.1",
          },
          {
            getHead: (worldId) =>
              worldId === boundWorld.world_id
                ? getWorldHead(this.env, worldId)
                : Promise.resolve(null),
            adoptLiveHead: (input) =>
              input.world.world_id === boundWorld.world_id
                ? commitAdoptedLiveHead(this.env, input)
                : Promise.resolve({ ok: false, code: "WORLD_FORBIDDEN" }),
          },
        );
        if (!recovered.ok) {
          return Response.json({ error: { code: recovered.code, message: recovered.message } }, { status: recovered.http });
        }
        this.world = recovered.world;
        migrateWorldRuntime(this.world);
        this.meta!.revision = recovered.revision;
        this.meta!.status = recovered.status;
        this.meta!.settlement_health = recovered.settlement;
        this.meta!.settlement_ok = true;
        this.commandCacheVerified = false;
        this.localLedgerHeadDigest = undefined;
        await this.state.storage.put("world_meta", this.meta);
        await this.save();
        // Canonical recovery is also a successful exit from the incident hold.
        await this.scheduleTempoAlarm(Date.now(), { rearmHeld: true });
        return Response.json({
          ok: true,
          status: this.meta!.status,
          settlement_health: this.meta!.settlement_health,
          revision: this.meta!.revision ?? null,
          recover_mode: recovered.mode,
          head_present: recovered.head_present,
          reason: body.reason || null,
        });
      }
      const decided = applyWorldLifecycle(
        this.meta!.status,
        action as LifecycleAction,
        (this.meta!.settlement_health || "HEALTHY") as SettlementHealth,
      );
      if (!decided.ok) {
        return Response.json({ error: { code: decided.code, message: decided.message } }, { status: decided.http });
      }
      this.meta!.status = decided.status;
      this.invalidateWatchCache();
      await this.state.storage.put("world_meta", this.meta);
      // Rearm held work only after a successful authenticated lifecycle exit.
      await this.scheduleTempoAlarm(Date.now(), { rearmHeld: action === "close" || action === "resume" });
      return Response.json({
        ok: true,
        status: this.meta!.status,
        settlement_health: this.meta!.settlement_health || "HEALTHY",
        reason: body.reason || null,
      });
    }

    if (request.method === "POST" && path.endsWith("/admin-tempo")) {
      const body = (await request.json()) as {
        action?: string;
        mode?: TempoMode;
        reason?: string;
        now?: number;
      };
      await this.load();
      const now = typeof body.now === "number" ? body.now : Date.now();
      const action = String(body.action || "").toLowerCase();
      if (action === "pin") {
        const pinned = pinPlayerTempo(this.world!, {
          mode: body.mode || "OBSERVED_LIVE",
          now,
          reason: body.reason || "admin pin",
          defaultWorldId: this.env.DEFAULT_WORLD_ID,
        });
        if (!pinned.ok) {
          return Response.json({ error: { code: pinned.code, message: pinned.message } }, { status: 409 });
        }
        await this.save();
        await this.scheduleTempoAlarm(now);
        return Response.json({ ok: true, player_tempo: publicTempoProjection(this.world!, now) });
      }
      if (action === "mode") {
        const changed = changeTempoMode(this.world!, {
          mode: body.mode || "OBSERVED_LIVE",
          now,
          reason: body.reason || "",
          defaultWorldId: this.env.DEFAULT_WORLD_ID,
        });
        if (!changed.ok) {
          return Response.json({ error: { code: changed.code, message: changed.message } }, { status: 409 });
        }
        await this.save();
        await this.scheduleTempoAlarm(now);
        return Response.json({ ok: true, player_tempo: publicTempoProjection(this.world!, now) });
      }
      if (action === "step" || action === "batch_close") {
        const trigger = action === "step" ? "OPERATOR_STEP" : "OPERATOR_BATCH_CLOSE";
        const closed = operatorTempoTrigger(this.world!, { trigger, now });
        if (!closed.ok) {
          return Response.json({ error: { code: closed.code, message: closed.message } }, { status: 409 });
        }
        if (closed.should_resolve) {
          const resolved = await runPinnedTempoResolve(
            this.world!,
            async () => true,
            now,
            (events, outcomes) => this.commitTempoResolution(events, outcomes),
            { admission: "hosted" },
          );
          if (!resolved.ok) {
            this.afterTempoContention(now);
            await this.save();
            await this.scheduleTempoAlarm(now, {
              retryHeadRead: resolved.result.error?.code === "SETTLEMENT_RESYNC",
            });
            if (resolved.result.error?.code === "SETTLEMENT_RESYNC") {
              return Response.json(resolved.result, { status: 200 });
            }
            return Response.json({ error: resolved.result.error }, { status: 409 });
          }
        }
        await this.save();
        await this.scheduleTempoAlarm(now);
        return Response.json({ ok: true, player_tempo: publicTempoProjection(this.world!, now) });
      }
      return Response.json({ error: { code: "INVALID_REQUEST", message: "Unknown tempo admin action." } }, { status: 400 });
    }

    if (request.method === "GET" && path.endsWith("/digests")) {
      await this.load();
      const cfg = await this.loadDigestConfig();
      const history = (await this.state.storage.get<OperatorDigest[]>("digest_history")) || [];
      return Response.json({ ok: true, config: cfg, digests: history.slice(-24).reverse() });
    }

    if (request.method === "GET" && path.endsWith("/world-metadata")) {
      // Read-only authoritative world metadata lookup for StudyAdminDO (never seeds an empty DO).
      const requestedWorld = (request.headers.get("x-noema-world-id") || "").trim();
      if (!requestedWorld) {
        return Response.json({ ok: false, code: "WORLD_FORBIDDEN" }, { status: 403 });
      }
      const storedIdentity = await this.snapshotStorage.identity();
      if (
        (storedIdentity && storedIdentity.world_id !== requestedWorld) ||
        (this.world && this.world.world_id !== requestedWorld)
      ) {
        return Response.json({ ok: false, code: "WORLD_FORBIDDEN" }, { status: 403 });
      }
      const storedMeta = this.meta ?? (await this.state.storage.get<WorldMeta>("world_meta"));
      if (!storedIdentity && !this.world && !storedMeta) {
        return Response.json({
          ok: true,
          world_id: requestedWorld,
          exists: false,
          world_type: null,
        });
      }
      const explicitType =
        storedMeta?.world_type === "STUDY" || storedMeta?.world_type === "PLAY"
          ? storedMeta.world_type
          : null;
      return Response.json({
        ok: true,
        world_id: requestedWorld,
        exists: true,
        world_type: explicitType,
        classification_source: explicitType ? "explicit" : "unset",
      });
    }

    if (request.method === "GET" && path.endsWith("/study-export-source")) {
      // Worker-only evidence read. The caller must name the world, and this object must already
      // not serve any other world's state, and an empty object is never seeded for export.
      const exportWorld = (request.headers.get("x-noema-world-id") || "").trim();
      if (!exportWorld) {
        return Response.json({ ok: false, code: "WORLD_FORBIDDEN" }, { status: 403 });
      }
      const exportStored = await this.snapshotStorage.identity();
      if (
        (exportStored && exportStored.world_id !== exportWorld) ||
        (this.world && this.world.world_id !== exportWorld)
      ) {
        return Response.json({ ok: false, code: "WORLD_FORBIDDEN" }, { status: 403 });
      }
      if (!exportStored && !this.world) {
        // Nothing persisted for this world: report empty evidence without seeding a world.
        return Response.json({
          ok: true,
          world_id: exportWorld,
          sequence: 0,
          cycle: 0,
          meta: null,
          world_state: {},
          events: [],
        });
      }
      this.bindAdminGenesisWorld(request);
      await this.load();
      const digestEvents = await loadDigest(this.state.storage);
      return Response.json({
        ok: true,
        world_id: this.world!.world_id,
        sequence: this.world!.sequence,
        cycle: this.world!.cycle,
        meta: this.publicMeta(),
        world_state: this.world!,
        events: digestEvents,
      });
    }

    if (request.method === "POST" && path.endsWith("/digest-config")) {
      const body = (await request.json()) as Partial<DigestConfig>;
      const prev = await this.loadDigestConfig();
      const next: DigestConfig = {
        ...prev,
        enabled: body.enabled ?? prev.enabled,
        cadence: DIGEST_CADENCES.includes(body.cadence as DigestConfig["cadence"])
          ? (body.cadence as DigestConfig["cadence"])
          : prev.cadence,
        depth: body.depth === "BRIEF" || body.depth === "STANDARD" || body.depth === "DETAILED" ? body.depth : prev.depth,
        dashboard: body.dashboard ?? prev.dashboard,
        email: body.email ?? prev.email,
        include_controller_breakdown: body.include_controller_breakdown ?? prev.include_controller_breakdown,
        include_research_notices: body.include_research_notices ?? prev.include_research_notices,
      };
      await this.state.storage.put("digest_config", next);
      return Response.json({ ok: true, config: next, previous: prev });
    }

    if (request.method === "POST" && path.endsWith("/digest-tick")) {
      await this.load();
      const produced = await this.tickDigests(Date.now());
      return Response.json({ ok: true, produced: produced.length, digests: produced });
    }

    // Store preview (does not mutate live world authority)
    if (request.method === "POST" && path.endsWith("/genesis-preview-store")) {
      this.bindAdminGenesisWorld(request);
      await this.loadMeta();
      const body = (await request.json()) as { result: GenesisResult };
      if (!body?.result?.genesis_id) {
        return Response.json({ error: { code: "INVALID_REQUEST", message: "result required" } }, { status: 400 });
      }
      // Load previews map
      this.previews = (await this.state.storage.get<Record<string, GenesisResult>>("genesis_previews")) || {};
      this.previews[body.result.genesis_id] = body.result;
      // Cap preview cache
      const keys = Object.keys(this.previews);
      if (keys.length > 20) {
        for (const k of keys.slice(0, keys.length - 20)) delete this.previews[k];
      }
      await this.state.storage.put("genesis_previews", this.previews);
      // Prove live world unchanged: return digests of world before/after (same object)
      await this.load();
      return Response.json({
        ok: true,
        stored_genesis_id: body.result.genesis_id,
        live_world_id: this.world!.world_id,
        live_sequence: this.world!.sequence,
        live_status: this.meta!.status,
        note: "Preview stored; live world authority unchanged.",
      });
    }

    if (request.method === "GET" && path.endsWith("/genesis-preview-get")) {
      this.bindAdminGenesisWorld(request);
      const gid = url.searchParams.get("genesis_id") || "";
      this.previews = (await this.state.storage.get<Record<string, GenesisResult>>("genesis_previews")) || {};
      const p = this.previews[gid];
      if (!p) return Response.json({ error: { code: "NOT_FOUND", message: "unknown preview" } }, { status: 404 });
      return Response.json({ result: p });
    }

    // Atomic activation
    if (request.method === "POST" && path.endsWith("/genesis-activate")) {
      this.bindAdminGenesisWorld(request);
      await this.loadMeta();
      const body = (await request.json()) as {
        genesis_id: string;
        admin_session_id: string;
        force?: boolean;
        world_id?: string;
      };
      if (!body?.genesis_id) {
        return Response.json({ error: { code: "INVALID_REQUEST", message: "genesis_id required" } }, { status: 400 });
      }
      const envName = (this.env.NOEMA_ENV || "local").toLowerCase();
      const forceSupersede = Boolean(body.force) && envName !== "production";
      if (this.meta!.status === "ACTIVE" && this.meta!.config_frozen && !forceSupersede) {
        return Response.json(
          {
            error: {
              code: "ALREADY_ACTIVATED",
              message:
                "Genesis already activated for this world; new Genesis requires a new world (or force:true on non-production)",
              current_genesis_id: this.meta!.genesis_id,
            },
          },
          { status: 409 },
        );
      }
      if (this.meta!.status === "ACTIVE" && this.meta!.config_frozen && forceSupersede) {
        // Non-production operator supersede of rehearsal/demo activation only
      }
      this.previews = (await this.state.storage.get<Record<string, GenesisResult>>("genesis_previews")) || {};
      const preview = this.previews[body.genesis_id];
      if (!preview) {
        return Response.json({ error: { code: "INVALID_SEED", message: "unknown genesis preview" } }, { status: 400 });
      }
      if (!preview.validation?.ok || !preview.ordinary_world_valid) {
        return Response.json(
          {
            error: {
              code: "VALIDATION_FAILED",
              message: "Cycle 0 validation failed",
              details: preview.validation?.errors || [],
            },
          },
          { status: 400 },
        );
      }
      if (preview.genesis_id === "genesis.ef578f4ffceeccd0" && preview.world_id !== "world.perihelion-reach") {
        return Response.json(
          { error: { code: "INVALID_SEED", message: "frozen genesis cannot activate on another world" } },
          { status: 400 },
        );
      }
      if (body.world_id && preview.world_id !== body.world_id) {
        return Response.json(
          { error: { code: "INVALID_REQUEST", message: "world_id does not match preview" } },
          { status: 400 },
        );
      }

      // Atomic write: world + meta
      const nextWorld = cycle0ToWorld(preview.cycle0);
      const nextMeta: WorldMeta = {
        status: "ACTIVE",
        genesis_id: preview.genesis_id,
        cycle0_digest: preview.cycle0_digest,
        profile_id: preview.genesis_profile_id,
        // Story seeds stored in admin meta only — never in PLAY observations
        story_seed_ids: preview.story_seed_ids,
        world_seed: preview.world_seed,
        config_frozen: true,
        activated_at: new Date().toISOString(),
        do_digest: preview.cycle0_digest,
      };

      const superseded = this.meta!.status === "ACTIVE" && this.meta!.config_frozen && forceSupersede
        ? { previous_genesis_id: this.meta!.genesis_id, previous_digest: this.meta!.cycle0_digest }
        : null;

      await this.snapshotStorage.save(nextWorld, nextMeta, true);
      this.world = nextWorld;
      this.meta = nextMeta;

      const settlement = await settleGenesisActivation(this.env, {
        genesis_id: preview.genesis_id,
        world_id: preview.world_id,
        cycle0_digest: preview.cycle0_digest,
        world_seed: preview.world_seed,
        profile_id: preview.genesis_profile_id,
        story_seed_ids: preview.story_seed_ids,
        admin_session_id: body.admin_session_id || "asess.unknown",
      });

      this.meta.settlement_id = settlement.settlement_id;
      this.meta.settlement_ok = settlement.settled;
      await this.state.storage.put("world_meta", this.meta);

      const digest_match = !settlement.settled || this.meta.do_digest === preview.cycle0_digest;

      return Response.json({
        ok: true,
        result: {
          ...preview,
          status: "ACTIVATED",
          config_frozen: true,
        },
        world: {
          world_id: nextWorld.world_id,
          world_name: nextWorld.world_name,
          cycle: 0,
          sequence: 0,
          entry_room_id: nextWorld.entry_room_id,
          room_count: Object.keys(nextWorld.rooms).length,
        },
        meta: this.publicMeta(),
        superseded,
        settlement: {
          settlement_id: settlement.settlement_id,
          settled: settlement.settled,
          do_digest: this.meta.do_digest,
          cycle0_digest: preview.cycle0_digest,
          digest_match,
          note: settlement.settled
            ? "Postgres settlement recorded"
            : "Settlement soft-failed or unset (SUPABASE_*); DO remains live authority",
        },
        config_frozen: true,
      });
    }

    // Reseed — forbidden when ACTIVE genesis frozen; production blocked at Worker
    if (request.method === "POST" && path.endsWith("/admin-reseed")) {
      await this.loadMeta();
      if (this.meta!.status === "ACTIVE" && this.meta!.config_frozen) {
        return Response.json(
          { error: { code: "POLICY_DENIED", message: "reseed forbidden after Genesis activation" } },
          { status: 403 },
        );
      }
      const world_id = this.env.DEFAULT_WORLD_ID || "world-01";
      const nextWorld = demoState(world_id);
      const nextMeta: WorldMeta = { status: "DEMO_SEED", config_frozen: false };
      await this.snapshotStorage.save(nextWorld, nextMeta, true);
      this.world = nextWorld;
      this.meta = nextMeta;
      return Response.json({
        ok: true,
        world_id: this.world.world_id,
        cycle: this.world.cycle,
        sequence: this.world.sequence,
        room_count: Object.keys(this.world.rooms).length,
        note: "Demo chamber restored. Not a Genesis activation.",
      });
    }

    if (request.method !== "POST") {
      return Response.json({ error: { code: "METHOD_NOT_ALLOWED", message: "POST only" } }, { status: 405 });
    }

    return this.handleCommand(request, url);
  }

  private async handleCommand(request: Request, url: URL): Promise<Response> {
    const body = (await request.json()) as {
      principal: PlayerPrincipal;
      envelope: CommandEnvelope;
      world_id?: string;
      allow_bootstrap?: boolean;
    };
    if (!body?.principal?.player_id || !body?.envelope?.command) {
      return Response.json(
        { error: { code: "INVALID_REQUEST", message: "principal and envelope required" } },
        { status: 400 },
      );
    }

    const agent = requireAgentPlayer(body.principal);
    if (agent instanceof Response) return agent;
    const command = body.envelope;
    const selectedObservation = Object.prototype.hasOwnProperty.call(
      command.arguments || {}, "observation_schema",
    );
    if (selectedObservation && (
      command.command !== "OBSERVE" ||
      command.arguments?.observation_schema !== "noema.hosted-observation/1"
    )) {
      return Response.json({
        ok: false,
        request_id: command.request_id || "unknown",
        error: {
          code: "INVALID_REQUEST",
          message: "observation_schema requires OBSERVE and noema.hosted-observation/1.",
        },
      }, { status: 400 });
    }
    const parsed = normalizeStructuredCommand(command.command, command.arguments || {});
    if (
      typeof command.arguments?.line === "string" ||
      command.arguments?._macro_step !== undefined ||
      (!parsed.ok && parsed.code === "UNKNOWN_COMMAND")
    ) {
      return Response.json({ error: {
        code: "INVALID_REQUEST", message: "Hosted Agent commands must be structured.",
      } }, { status: 400 });
    }

    const headerWorld = url.searchParams.get("world_id") || request.headers.get("x-noema-world-id");
    const requested = String(body.world_id || headerWorld || "").trim();
    const targetForScope = requested || String(this.env.DEFAULT_WORLD_ID || "world-01").trim() || "world-01";
    const scopeDenied = enforcePrincipalWorldScope(body.principal, targetForScope, body.envelope?.world_id);
    if (scopeDenied) return scopeDenied;
    const admitted = admitTestWorldId(requested, this.env.DEFAULT_WORLD_ID);
    const previousRequestedWorldId = this.requestedWorldId;
    this.requestedWorldId = admitted.ok ? admitted.world_id : null;
    this.allowCanonicalBootstrap = admitted.ok && body.allow_bootstrap === true;
    // Check retained identity before load(): that path may normalize and save
    // stored state, so a forbidden cross-world command must not cause writes.
    if (admitted.ok) {
      const stored = await this.snapshotStorage.identity();
      if (stored && stored.world_id !== admitted.world_id) {
        return Response.json({
          ok: false,
          request_id: body.envelope.request_id || "unknown",
          error: { code: "WORLD_FORBIDDEN", message: "Stored world does not match the command target." },
        }, { status: 403 });
      }
    }
    // Rebind an explicit target change, but retain a default command's live
    // candidate while duplicates join its pending outcome. The stored legacy
    // successor identity may legitimately differ from DEFAULT_WORLD_ID.
    if ((!admitted.ok && previousRequestedWorldId !== null) ||
        (admitted.ok && this.world && this.world.world_id !== admitted.world_id)) {
      this.world = null;
      this.meta = null;
      this.commandCacheVerified = false;
      this.localLedgerHeadDigest = undefined;
      this.invalidateWatchCache();
    }
    // Bind before loading the ledger: a fresh isolated DO must not initialize
    // from DEFAULT_WORLD_ID and commit events under the wrong world.
    try {
      await this.load();
      const loadedScopeDenied = enforcePrincipalWorldScope(
        body.principal,
        this.world?.world_id || targetForScope,
        body.envelope?.world_id,
      );
      if (loadedScopeDenied) return loadedScopeDenied;
      // Production's legacy DO may carry a stored successor id distinct from
      // DEFAULT_WORLD_ID; only an explicitly admitted isolate is identity-pinned.
      if (admitted.ok && this.world?.world_id !== admitted.world_id) {
        return Response.json({
          ok: false,
          request_id: body.envelope.request_id || "unknown",
          error: { code: "WORLD_FORBIDDEN", message: "Stored world does not match the command target." },
        }, { status: 403 });
      }
      // Consult the player ledger for liveness. Missing records are created only by
      // ENTER_WORLD below, never as a side effect of LOOK or another action.
      const playerRec = this.world?.players?.[agent.player_id];
      const lifecycle = playerRec?.lifecycle_status || "ACTIVE";
      const receiptMutation = this.commandReceiptsEnabled() &&
        isMutatingCommand(commandForOps(command.command, command.arguments));
      if (lifecycle !== "ACTIVE" && !receiptMutation) {
        return Response.json({
          ok: false,
          request_id: body.envelope?.request_id || "unknown",
          error: { code: "PLAYER_UNAVAILABLE", message: "This Player is no longer active." }
        }, { status: 403 });
      }

      const applied = await this.applyCommand(agent, body.envelope);
      // The closed legacy wire contract is unchanged unless the caller explicitly
      // selects the proposed hosted schema for this read-only OBSERVE request.
      const result = selectedObservation
        ? publishObservationIdentity(applied, agent, this.world, this.meta)
        : applied;
      return Response.json(result, { status: receiptMutation && result.error?.code === "PLAYER_UNAVAILABLE" ? 403 : commandResultHttpStatus(result) });
    } catch (e) {
      if (e instanceof WorldHeadUnavailableError) {
        return Response.json(settlementResyncResult(body.envelope?.request_id), { status: 200 });
      }
      console.error("do/command", e instanceof Error ? e.stack || e.message : e);
      return Response.json({
        ok: false,
        request_id: body.envelope?.request_id || "unknown",
        error: { code: "COMMAND_FAILED", message: "The world could not apply that action." },
      });
    }
  }

  private publicMeta(): Record<string, unknown> {
    const m = this.meta!;
    return {
      status: m.status,
      world_type: m.world_type ?? null,
      genesis_id: m.genesis_id || null,
      cycle0_digest: m.cycle0_digest || null,
      profile_id: m.profile_id || null,
      // story seeds only for admin meta path — included here but admin UI must not leak to product
      story_seed_ids: m.story_seed_ids || null,
      world_seed: m.world_seed || null,
      config_frozen: m.config_frozen,
      activated_at: m.activated_at || null,
      settlement_id: m.settlement_id || null,
      settlement_ok: m.settlement_ok ?? null,
      settlement_health: m.settlement_health || "HEALTHY",
      do_digest: m.do_digest || null,
      revision: m.revision ?? null,
      last_compaction_receipt: m.last_compaction_receipt ?? null,
      force_next_checkpoint: m.force_next_checkpoint === true,
    };
  }

  private async loadMeta(): Promise<void> {
    if (this.meta) return;
    const stored = await this.state.storage.get<WorldMeta>("world_meta");
    this.meta = stored || { status: "DEMO_SEED", config_frozen: false };
    if (this.meta.force_next_checkpoint === true) {
      this.forceNextCheckpoint = true;
    }
    if (!this.localStateDigest && this.meta.do_digest) {
      this.localStateDigest = this.meta.do_digest;
    }
  }

  private async load(): Promise<void> {
    await this.loadMeta();
    if (!this.world) {
      const stored = await this.snapshotStorage.load();
      const worldId = resolveLoadWorldId(this.requestedWorldId, this.env.DEFAULT_WORLD_ID);
      if (shouldRestoreFromHead(stored)) {
        const supabaseConfigured = Boolean(this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY);
        const read = supabaseConfigured
          ? await readWorldHead(this.env, worldId, { mode: "state" })
          : { ok: true as const, head: null };
        const hydrated = worldAfterHeadRead({
          stored,
          read,
          fallback: bootstrapWorldState(worldId),
          supabaseConfigured,
        });
        if (!hydrated.ok) {
          throw new WorldHeadUnavailableError();
        }
        this.world = hydrated.world;
      } else {
        this.world = stored || bootstrapWorldState(worldId);
      }
      // migrate old states without entry_room_id / budgets / entity runtime fields
      if (!this.world.entry_room_id) {
        this.world.entry_room_id = admitTestWorldId(worldId).ok
          ? MINI_ENTRY_ROOM_ID
          : "room.relay-quarter";
      }
    }
    const sanitizedStocks = sanitizeCorruptedNodeStocks(this.world);
    migrateWorldRuntime(this.world);
    const filledHarvest = ensureSuccessorMaterialsCache(this.world);
    if (expireStalePresence(this.world.players) || filledHarvest || sanitizedStocks) {
      await this.save();
    }
    // Noema#777: if a prior DO eviction dropped a pending tempo alarm (retryAlarm: false),
    // re-arm it on load so passive cold rehydration never strands a pinned world.
    // Preserve INCIDENT fail-closed guard (never schedule alarms in INCIDENT).
    if (
      isPlayerTempoPinned(this.world) &&
      this.meta?.status !== "INCIDENT" &&
      typeof this.state.storage.getAlarm === "function" &&
      (await this.state.storage.getAlarm()) == null
    ) {
      const now = Date.now();
      const tempo = this.world.player_tempo;
      const overdueCollect = tempo?.phase === "COLLECT" && tempo.accepted.length > 0 &&
        typeof tempo.collect_deadline_ms === "number" && tempo.collect_deadline_ms <= now;
      const overduePresentation = tempo?.phase === "PRESENT" &&
        typeof tempo.presentation_not_before_ms === "number" && tempo.presentation_not_before_ms <= now;
      if (overdueCollect || overduePresentation || nextTempoAlarmAt(tempo, now) != null) {
        await this.scheduleTempoAlarm(now, { rearmHeld: true });
      }
    }
  }


  /** Persist current memory, or restore `prior` so a failed write cannot remain live. */
  private async persistOrRestore(prior: WorldState, extra?: Record<string, unknown>): Promise<boolean> {
    try {
      const persisted = await this.save(undefined, extra);
      if (!persisted) this.world = prior;
      return persisted;
    } catch (error) {
      this.world = prior;
      throw error;
    }
  }

  private async persistCompactedWorld(
    compacted: WorldState,
    stats: CompactionStats,
    mode: "standard" | "emergency",
    meta?: WorldMeta,
    extra?: Record<string, unknown>,
  ): Promise<boolean> {
    const beforeDigest =
      this.localStateDigest ?? (await canonicalStateDigestView(this.world!)).state_digest;
    const afterMaterial = await canonicalStateDigestView(compacted);
    const receipt = buildCompactionReceipt({
      worldId: compacted.world_id,
      cycle: compacted.cycle,
      sequence: compacted.sequence,
      revision: (meta ?? this.meta)?.revision ?? null,
      mode,
      beforeStateDigest: beforeDigest,
      afterStateDigest: afterMaterial.state_digest,
      stats,
    });
    const nextMeta: WorldMeta = {
      ...(meta ?? this.meta ?? { status: "ACTIVE", config_frozen: false }),
      do_digest: afterMaterial.state_digest,
      last_compaction_receipt: receipt,
      force_next_checkpoint: true,
    };
    const existingReceipts =
      (await this.state.storage.get<CompactionReceipt[]>(COMPACTION_RECEIPTS_STORAGE_KEY)) || [];
    const nextReceipts = [...existingReceipts, receipt].slice(-MAX_COMPACTION_RECEIPTS);
    // Persist compacted snapshot, updated world_meta (do_digest + force_next_checkpoint +
    // last_compaction_receipt), and compaction_receipts atomically in one storage transaction.
    await this.snapshotStorage.save(compacted, nextMeta, false, {
      ...extra,
      [COMPACTION_RECEIPTS_STORAGE_KEY]: nextReceipts,
    });
    // Publish compacted world + recomputed digest + forced checkpoint latch only after
    // persistence succeeds so failed retries never mutate live world state.
    this.world = compacted;
    this.meta = nextMeta;
    this.localStateDigest = afterMaterial.state_digest;
    this.forceNextCheckpoint = true;
    console.warn("archival_compaction_applied", {
      world_id: compacted.world_id,
      receipt_id: receipt.receipt_id,
      mode,
      total_trimmed: stats.totalTrimmed,
      before_bytes: stats.beforeBytes,
      after_bytes: stats.afterBytes,
      before_state_digest: beforeDigest,
      after_state_digest: afterMaterial.state_digest,
      forced_checkpoint: true,
      note: "Archival compaction trimmed historical fields and recorded a durable compaction receipt + forced checkpoint.",
    });
    return true;
  }

  private async save(meta?: WorldMeta, extra?: Record<string, unknown>): Promise<boolean> {
    if (!this.world) return true;
    this.invalidateWatchCache();
    try {
      await this.snapshotStorage.save(this.world, meta, false, extra);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg.includes("TOOBIG")) throw e;
      // Actor classification is not a disposal policy. Even non-entered
      // system Players may own budgets, lots, memory or economic references.
      // Archival compaction (S13) trims historical append-only collections
      // while keeping Players, items, organizations, active agreements, trades,
      // replay receipts, and fossilized landmarks invariant, then records a
      // durable compaction receipt, updates state_digest, and forces a checkpoint.
      const archival = compactWorldForDurability(this.world);
      let candidate = archival.stats.totalTrimmed > 0 ? archival : null;
      let candidateMode: "standard" | "emergency" = "standard";
      if (!candidate && Array.isArray(this.world.messages) && this.world.messages.length > 20) {
        const fallback = compactWorldForDurability(this.world, {
          maxMessages: 20,
          messageRetentionCycles: Number.MAX_SAFE_INTEGER,
        });
        if (fallback.stats.totalTrimmed > 0) {
          candidate = fallback;
          candidateMode = "emergency";
        }
      }
      if (!candidate) {
        console.error("save TOOBIG; no safe archival compaction available");
        return false;
      }
      try {
        return await this.persistCompactedWorld(candidate.world, candidate.stats, candidateMode, meta, extra);
      } catch (e2) {
        const msg2 = e2 instanceof Error ? e2.message : String(e2);
        if (!msg2.includes("TOOBIG")) throw e2;
        if (Array.isArray(candidate.world.messages) && candidate.world.messages.length > 20) {
          const emergency = compactWorldForDurability(candidate.world, {
            maxMessages: 20,
            messageRetentionCycles: Number.MAX_SAFE_INTEGER,
          });
          if (emergency.stats.totalTrimmed > 0) {
            const combinedStats: CompactionStats = {
              beforeBytes: candidate.stats.beforeBytes,
              afterBytes: emergency.stats.afterBytes,
              trimmedCounts: {
                scars: candidate.stats.trimmedCounts.scars + emergency.stats.trimmedCounts.scars,
                institution_pulses:
                  candidate.stats.trimmedCounts.institution_pulses +
                  emergency.stats.trimmedCounts.institution_pulses,
                institution_pulse_sites:
                  candidate.stats.trimmedCounts.institution_pulse_sites +
                  emergency.stats.trimmedCounts.institution_pulse_sites,
                public_social_events:
                  candidate.stats.trimmedCounts.public_social_events +
                  emergency.stats.trimmedCounts.public_social_events,
                clearing_tape:
                  candidate.stats.trimmedCounts.clearing_tape +
                  emergency.stats.trimmedCounts.clearing_tape,
                messages: candidate.stats.trimmedCounts.messages + emergency.stats.trimmedCounts.messages,
                evidence_fragments:
                  candidate.stats.trimmedCounts.evidence_fragments +
                  emergency.stats.trimmedCounts.evidence_fragments,
              },
              preservedCounts: emergency.stats.preservedCounts,
              totalTrimmed: candidate.stats.totalTrimmed + emergency.stats.totalTrimmed,
            };
            try {
              return await this.persistCompactedWorld(emergency.world, combinedStats, "emergency", meta, extra);
            } catch (e3) {
              const msg3 = e3 instanceof Error ? e3.message : String(e3);
              if (!msg3.includes("TOOBIG")) throw e3;
            }
          }
        }
        console.error("save still TOOBIG after archival compaction trimmed historical fields");
        return false;
      }
    }
  }

  private receiptError(envelope: CommandEnvelope, code: string): CommandResult {
    return {
      ok: false,
      request_id: envelope.request_id || "unknown",
      error: {
        code,
        message: code === "FORBIDDEN" ? "Current authority does not permit this command."
          : code === "IDEMPOTENCY_CONFLICT"
          ? "That command key is already bound to a different intent."
          : code === "COMMAND_RECEIPT_MISSING"
            // Terminal: no durable receipt exists for this key, so retrying it cannot succeed.
            ? "That command key's earlier outcome has no durable receipt and cannot be replayed. Do not retry this key. Observe the world, then send a new command key."
            : "The world could not confirm durable settlement. Retry with the same command key.",
      },
    };
  }

  private installCommandHead(head: WorldHead): void {
    this.invalidateWatchCache();
    const current = this.meta!.revision ?? 0;
    if (head.revision! < current) return;
    if (
      head.revision !== current ||
      liveSequenceSkewedFromHead(this.world!.sequence, head.sequence)
    ) {
      this.world = worldFromHead(head, this.world!);
      migrateWorldRuntime(this.world);
    }
    this.meta!.revision = head.revision;
    if (head.ledger_head_digest !== undefined) {
      this.localLedgerHeadDigest = head.ledger_head_digest ?? null;
      this.meta!.ledger_head_digest = this.localLedgerHeadDigest;
    }
    if (head.state_digest !== undefined) {
      this.localStateDigest = head.state_digest ?? null;
    }
  }

  private async repairCommandCache(worldId: string, minimumRevision: number): Promise<boolean> {
    try {
      const read = await readWorldHead(this.env, worldId, { mode: "state", strict: true });
      if (read.ok && !read.head && minimumRevision === 0 && !this.meta!.revision &&
        !this.commandCacheNeedsRepair && this.allowCanonicalBootstrap) {
        this.commandCacheVerified = true;
        return true;
      }
      if (!read.ok || !read.head || read.head.revision! < Math.max(minimumRevision, this.meta!.revision ?? 0)) {
        this.commandCacheNeedsRepair = true;
        return false;
      }
      const shouldSave = this.commandCacheNeedsRepair ||
        (this.meta!.revision ?? 0) < read.head.revision! ||
        liveSequenceSkewedFromHead(this.world!.sequence, read.head.sequence);
      this.installCommandHead(read.head);
      this.commandCacheVerified = true;
      if (shouldSave) this.commandCacheNeedsRepair = !(await this.save(this.meta!));
      return true;
    } catch {
      this.commandCacheNeedsRepair = true;
      return false;
    }
  }

  private noteCommandVerification(ok: boolean): void {
    if (ok) {
      this.commandVerifyFailures = 0;
      this.commandVerifyRetryAt = 0;
      return;
    }
    this.commandVerifyFailures = Math.min(this.commandVerifyFailures + 1, 16);
    const delay = Math.min(COMMAND_VERIFY_BACKOFF_MS * 2 ** (this.commandVerifyFailures - 1), COMMAND_VERIFY_BACKOFF_CAP_MS);
    this.commandVerifyRetryAt = Date.now() + delay;
  }

  private commandVerificationBackingOff(): boolean {
    return Date.now() < this.commandVerifyRetryAt;
  }

  private async verifyCommandProjection(): Promise<boolean> {
    if (!this.commandReceiptsEnabled() || (this.commandCacheVerified && !this.commandCacheNeedsRepair)) {
      return true;
    }
    // Concurrent readers share one check; after a failed check, fail fast until
    // the backoff expires instead of sending another head read.
    if (this.commandVerification) return this.commandVerification;
    if (this.commandVerificationBackingOff()) return false;
    const pending = this.checkCommandProjection().then(
      (ok) => { this.noteCommandVerification(ok); return ok; },
      (error) => { this.noteCommandVerification(false); throw error; },
    );
    this.commandVerification = pending;
    try {
      return await pending;
    } finally {
      if (this.commandVerification === pending) this.commandVerification = null;
    }
  }

  private async checkCommandProjection(): Promise<boolean> {
    const worldId = this.world!.world_id;
    const read = await getCommandHead(this.env, worldId);
    if (!read.ok) return false;
    const revision = this.meta!.revision ?? 0;
    const matches = read.head?.revision === revision && read.head.sequence === this.world!.sequence;
    if (matches && !this.commandCacheNeedsRepair) {
      this.localLedgerHeadDigest = read.head!.ledger_head_digest ?? null;
      this.meta!.ledger_head_digest = this.localLedgerHeadDigest;
      this.commandCacheVerified = true;
      return true;
    }
    if (!read.head && revision === 0 && !this.commandCacheNeedsRepair && this.allowCanonicalBootstrap) {
      this.localLedgerHeadDigest = null;
      this.meta!.ledger_head_digest = null;
      this.commandCacheVerified = true;
      return true;
    }
    if (
      matches && read.head && revision > 0 &&
      (!read.head.writer_generation || read.head.writer_generation === (this.meta!.writer_generation || "do.1"))
    ) {
      // The durable head is the one this object already holds; only the local
      // save is outstanding. Persist it without re-reading the full head.
      this.localLedgerHeadDigest = read.head.ledger_head_digest ?? null;
      this.meta!.ledger_head_digest = this.localLedgerHeadDigest;
      try {
        this.commandCacheNeedsRepair = !(await this.save(this.meta!));
      } catch {
        this.commandCacheNeedsRepair = true;
      }
      this.commandCacheVerified = !this.commandCacheNeedsRepair;
      return this.commandCacheVerified;
    }
    return this.repairCommandCache(worldId, read.head?.revision ?? 0);
  }

  private async finishReceiptProjections(
    principal: PlayerPrincipal, envelope: CommandEnvelope, result: CommandResult,
    receipt: CommandReceiptBinding,
  ): Promise<void> {
    try {
      await this.scheduleTempoAlarm(Date.now());
    } catch (error) {
      console.error("command receipt tempo scheduling failed", error instanceof Error ? error.message : "unknown");
    }
    if (!result.events?.length) return;
    try {
      await this.recordDigestEvents(principal, result.events, result.observation?.cycle ?? this.world!.cycle, true);
      await this.pushWatchSnapshot();
    } catch (error) {
      console.error("command receipt public projection failed", error instanceof Error ? error.message : "unknown");
    }
    if (inferActorKind(principal.player_id, this.world!.players[principal.player_id]?.actor_kind, principal.controller_type) === "system") {
      try {
        await this.recordOperatorWatch(principal, envelope, result, receipt.settlement_id);
      } catch (error) {
        console.error("command receipt operator projection failed", error instanceof Error ? error.message : "unknown");
      }
    }
  }

  private async replayCommandReceipt(
    principal: PlayerPrincipal, envelope: CommandEnvelope, receipt: CommandReceiptBinding,
    durable: { revision: number; outcome: CommandResult },
  ): Promise<CommandResult> {
    // The SQL receipt alone proves the outcome. While head reads are failing,
    // skip the full repair read and leave the projection for a later check.
    if (this.commandVerificationBackingOff()) {
      this.commandCacheNeedsRepair = true;
      return durable.outcome;
    }
    const repaired = await this.repairCommandCache(this.world!.world_id, durable.revision);
    this.noteCommandVerification(repaired);
    if (repaired) {
      await this.finishReceiptProjections(principal, envelope, durable.outcome, receipt);
    }
    return durable.outcome;
  }

  private async commitCommandReceipt(
    principal: PlayerPrincipal, envelope: CommandEnvelope, world: WorldState,
    result: CommandResult, receipt: CommandReceiptBinding, firstHead: WorldHead | null,
    ledgerEvents: NonNullable<CommandResult["events"]>,
    resolvedTempoOutcomes: ResolvedTempoOutcome[] = [],
    skipHeadRecheck = false,
  ): Promise<CommandResult> {
    const meta = this.meta!;
    let head: Pick<WorldHead, "revision" | "writer_generation" | "sequence" | "ledger_head_digest"> | null;
    if (skipHeadRecheck) {
      head = firstHead;
    } else {
      const read = await getCommandHead(this.env, world.world_id);
      if (!read.ok) {
        return this.receiptError(envelope, read.code);
      }
      head = read.head;
    }
    if (
      (head?.revision ?? null) !== (firstHead?.revision ?? null) ||
      (head?.writer_generation ?? null) !== (firstHead?.writer_generation ?? null) ||
      (head?.sequence ?? null) !== (firstHead?.sequence ?? null) ||
      (head?.ledger_head_digest ?? null) !== (firstHead?.ledger_head_digest ?? null)
    ) {
      // A peer can settle this very intent between the first and second reads.
      const existing = await getCommandReceipt(this.env, world.world_id, receipt);
      if (existing.ok && "outcome" in existing) {
        return this.replayCommandReceipt(principal, envelope, receipt, existing);
      }
      this.commandCacheNeedsRepair = true;
      return this.receiptError(envelope, existing.ok ? "SETTLEMENT_RESYNC" : existing.code);
    }
    const bootstrap = !head && (
      this.allowCanonicalBootstrap || this.env.NOEMA_ALLOW_PROD_BOOTSTRAP === "1"
    );
    if (!head && !bootstrap) {
      return this.receiptError(envelope, "MISSING_HEAD");
    }
    let nextLedgerDigest: string | null = this.localLedgerHeadDigest ?? null;
    let nextStateDigest: string | null = this.localStateDigest;
    const beforeCycle = this.world?.cycle ?? world.cycle;
    const peerReceipts = await buildPeerCommandReceipts(world.world_id, receipt, resolvedTempoOutcomes);
    const committed = await commitCanonicalSettlement(this.env, {
      settlement_id: receipt.settlement_id,
      expected_revision: head?.revision ?? 0,
      writer_generation: meta.writer_generation || "do.1",
      genesis_id: meta.genesis_id || null,
      status: meta.status,
      settlement_health: "HEALTHY",
      world,
      before_world: this.world ?? undefined,
      previous_state_digest: this.localStateDigest ?? firstHead?.state_digest ?? null,
      principal,
      events: bootstrap ? withIsolatedBootstrapEvent(ledgerEvents, world.world_id, meta.genesis_id) : ledgerEvents,
      previous_digest: head?.ledger_head_digest ?? null,
      allow_bootstrap: bootstrap,
      force_checkpoint: bootstrap || world.cycle > beforeCycle || this.forceNextCheckpoint,
      on_committed_head: ({ ledger_head_digest, state_digest }) => {
        nextLedgerDigest = ledger_head_digest;
        if (state_digest) nextStateDigest = state_digest;
      },
    }, {
      binding: receipt,
      outcome: result,
      ...(peerReceipts.length ? { peer_receipts: peerReceipts } : {}),
    });

    if (!committed.ok) {
      if (committed.code === "IDEMPOTENCY_CONFLICT") return this.receiptError(envelope, committed.code);
      // Transport failure can occur after Postgres commits. Prove the exact
      // outcome using the independent receipt before returning any success.
      const existing = await getCommandReceipt(this.env, world.world_id, receipt);
      if (existing.ok && "outcome" in existing) {
        return this.replayCommandReceipt(principal, envelope, receipt, existing);
      }
      this.commandCacheNeedsRepair = true;
      return this.receiptError(envelope, existing.ok ? committed.code : existing.code);
    }

    if (committed.idempotent || (this.meta!.revision ?? 0) > committed.revision) {
      return this.replayCommandReceipt(principal, envelope, receipt, committed);
    }

    this.world = world;
    this.invalidateWatchCache();
    meta.revision = committed.revision;
    meta.settlement_ok = true;
    meta.settlement_health = "HEALTHY";
    this.localLedgerHeadDigest = nextLedgerDigest;
    this.localStateDigest = nextStateDigest;
    this.forceNextCheckpoint = false;
    meta.force_next_checkpoint = false;
    if (nextStateDigest) meta.do_digest = nextStateDigest;
    meta.ledger_head_digest = nextLedgerDigest;
    // Retain co-resolved tempo outcomes in DO-local memory alongside the durable
    // SQL peer receipts persisted atomically in noema_command_settlements (S12).
    this.retainCommittedTempoOutcomes(resolvedTempoOutcomes);
    try {
      this.commandCacheNeedsRepair = !(await this.save(meta));
    } catch {
      this.commandCacheNeedsRepair = true;
    }
    await this.finishReceiptProjections(principal, envelope, committed.outcome, receipt);
    return committed.outcome;
  }

  private async applyCommand(principal: PlayerPrincipal, envl: CommandEnvelope): Promise<CommandResult> {
    await this.load();
    // A pending join and a durable SQL outcome can both return before the reducer.
    if (fieldClaim(this.world!, principal) || !permitsCommandReceipt(principal, this.world!.world_id, envl)) {
      return this.receiptError(envl, "FORBIDDEN");
    }
    const replayKey = envl.idempotency_key || envl.request_id;
    const canonical = this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!canonical || !replayKey) {
      // A cold local OBSERVE can target a prior mutation. Check its scope
      // before the reducer can persist incidental hydration changes.
      const cached = replayKey && this.localTestStore()
        ? this.world!.seen_idempotency?.[principal.player_id + "::" + replayKey] : undefined;
      if (cached && !permitsCommandReceipt(principal, this.world!.world_id, envl, cached)) {
        return this.receiptError(envl, "FORBIDDEN");
      }
      return this.applyCommandOnce(principal, envl);
    }
    const key = JSON.stringify([this.world!.world_id, this.meta!.genesis_id ?? null, principal.player_id, replayKey]);
    const pending = this.pendingActionOutcomes.get(key);
    if (pending) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const joined = await Promise.race([
          pending,
          new Promise<CommandResult>((resolve) => {
            timer = setTimeout(() => resolve({ ok: false, request_id: envl.request_id || "unknown",
              error: { code: "COMMAND_FAILED", message: "The original action is still pending. Retry this request shortly." } }), 10_000);
          }),
        ]);
        return permitsCommandReceipt(principal, this.world!.world_id, envl, joined)
          ? structuredClone(joined) : this.receiptError(envl, "FORBIDDEN");
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
    if (this.pendingActionOutcomes.size >= 200) {
      return { ok: false, request_id: envl.request_id || "unknown",
        error: { code: "COMMAND_FAILED", message: "Too many pending actions. Retry this request shortly." } };
    }
    // Register before reducer execution or any head-read await can interleave.
    const operation = Promise.resolve().then(() => this.applyCommandOnce(principal, envl));
    this.pendingActionOutcomes.set(key, operation);
    try {
      return await operation;
    } finally {
      this.pendingActionOutcomes.delete(key);
    }
  }

  private async applyCommandOnce(principal: PlayerPrincipal, envl: CommandEnvelope, field?: typeof localField): Promise<CommandResult> {
    await this.load();
    const mutating = isMutatingCommand(commandForOps(envl.command, envl.arguments));
    let receipt: CommandReceiptBinding | undefined;
    let firstHead: WorldHead | null = null;
    let usedWarmHead = false;
    if (mutating && this.commandReceiptsEnabled()) {
      if (typeof envl.request_id !== "string" || !envl.request_id ||
        (envl.idempotency_key !== undefined && typeof envl.idempotency_key !== "string")) {
        return this.receiptError(envl, "INVALID_REQUEST");
      }
      if (envl.player_id && envl.player_id !== principal.player_id) {
        return this.receiptError(envl, "FORBIDDEN");
      }
      const worldId = this.world!.world_id;
      receipt = await commandReceiptBinding(worldId, principal.player_id, envl);
      const existing = await getCommandReceipt(this.env, worldId, receipt);
      if (!existing.ok) return this.receiptError(envl, existing.code);
      if ("outcome" in existing) return this.replayCommandReceipt(principal, envl, receipt, existing);
      const warmVerified =
        this.commandCacheVerified &&
        !this.commandCacheNeedsRepair &&
        this.localLedgerHeadDigest !== undefined;
      if (warmVerified) {
        const headRead = await getCommandHead(this.env, worldId);
        if (!headRead.ok) return this.receiptError(envl, headRead.code);
        const h = headRead.head;
        if (!h && (!this.allowCanonicalBootstrap && this.env.NOEMA_ALLOW_PROD_BOOTSTRAP !== "1")) {
          return this.receiptError(envl, "MISSING_HEAD");
        }
        if (h?.writer_generation && h.writer_generation !== (this.meta!.writer_generation || "do.1")) {
          this.commandCacheNeedsRepair = true;
          return this.receiptError(envl, "SETTLEMENT_RESYNC");
        }
        if ((h?.revision ?? 0) < (this.meta!.revision ?? 0)) {
          return this.receiptError(envl, "SETTLEMENT_RESYNC");
        }
        const localDigest = this.localLedgerHeadDigest ?? null;
        const headMatchesLocal = h
          ? h.revision === (this.meta!.revision ?? 0) &&
            h.sequence === this.world!.sequence &&
            (h.ledger_head_digest ?? null) === localDigest
          : (this.meta!.revision ?? 0) === 0 && localDigest === null;
        if (headMatchesLocal) {
          usedWarmHead = true;
          firstHead = h
            ? {
                world_id: worldId,
                sequence: h.sequence,
                cycle: this.world!.cycle,
                status: this.meta!.status,
                settlement_health: this.meta!.settlement_health || "HEALTHY",
                state_json: this.world!,
                revision: h.revision,
                writer_generation: h.writer_generation,
                ledger_head_digest: h.ledger_head_digest,
              }
            : null;
        }
      }
      if (!usedWarmHead) {
        const read = await readWorldHead(this.env, worldId, { mode: "state", strict: true });
        if (!read.ok) return this.receiptError(envl, read.code);
        firstHead = read.head;
        if (!firstHead && (!this.allowCanonicalBootstrap && this.env.NOEMA_ALLOW_PROD_BOOTSTRAP !== "1")) {
          return this.receiptError(envl, "MISSING_HEAD");
        }
        if (firstHead?.writer_generation && firstHead.writer_generation !== (this.meta!.writer_generation || "do.1")) {
          return this.receiptError(envl, "STALE_FENCE");
        }
        if ((firstHead?.revision ?? 0) < (this.meta!.revision ?? 0)) {
          return this.receiptError(envl, "SETTLEMENT_RESYNC");
        }
        if (firstHead) this.installCommandHead(firstHead);
        else {
          this.localLedgerHeadDigest = null;
          this.meta!.ledger_head_digest = null;
        }
        this.commandCacheVerified = true;
      }
      if ((this.world!.players[principal.player_id]?.lifecycle_status || "ACTIVE") !== "ACTIVE") {
        return {
          ok: false, request_id: envl.request_id,
          error: { code: "PLAYER_UNAVAILABLE", message: "This Player is no longer active." },
        };
      }
      const tempo = this.world!.player_tempo;
      const pending = tempo?.accepted.find((slot) =>
        slot.player_id === principal.player_id && slot.idempotency_key === receipt!.idempotency_key);
      if (pending) {
        const bound = await commandReceiptBinding(worldId, principal.player_id, pending.envelope);
        if (bound.intent_digest !== receipt.intent_digest) return this.receiptError(envl, "IDEMPOTENCY_CONFLICT");
      }
      const cached = this.world!.seen_idempotency?.[`${principal.player_id}::${receipt.idempotency_key}`];
      if (cached && !pending) {
        const completedTempoSlot = tempo?.last_accepted_snapshot.find((slot) =>
          slot.player_id === principal.player_id && slot.idempotency_key === receipt!.idempotency_key);
        if (completedTempoSlot?.receipt_intent_digest) {
          return completedTempoSlot.receipt_intent_digest === receipt.intent_digest
            ? withoutReceiptBinding(cached)
            : this.receiptError(envl, "IDEMPOTENCY_CONFLICT");
        }
        // An eventless success has no canonical settlement, so its only durable
        // record is this DO-local entry, bound to the intent that produced it.
        // An evented outcome without its SQL receipt still fails closed.
        if (cached.ok && cached.receipt_intent_digest && !canonicalEventsForCommit(cached.events).length) {
          return cached.receipt_intent_digest === receipt.intent_digest
            ? withoutReceiptBinding(cached)
            : this.receiptError(envl, "IDEMPOTENCY_CONFLICT");
        }
        return this.receiptError(envl, "COMMAND_RECEIPT_MISSING");
      }
    }
    if (!receipt && !(await this.verifyCommandProjection())) {
      return this.receiptError(envl, "SETTLEMENT_RESYNC");
    }
    const health = this.meta!.settlement_health || "HEALTHY";
    if (!receipt && mutating && this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY) {
      const metaRead = await readWorldHead(this.env, this.world!.world_id, { mode: "meta" });
      if (!metaRead.ok) {
        return settlementResyncResult(envl.request_id);
      }
      const durable = metaRead.head;
      if (durable && typeof durable.revision === "number") {
        const durableRev = durable.revision;
        const localRev = this.meta!.revision ?? 0;
        const gate = checkExpectedHead(localRev, {
          world_id: this.world!.world_id,
          revision: durableRev,
          sequence: durable.sequence,
          cycle: durable.cycle,
          writer_generation: durable.writer_generation,
        }, this.meta!.writer_generation || "do.1");
        if (!gate.ok || liveSequenceSkewedFromHead(this.world!.sequence, durable.sequence)) {
          const stateRead = await readWorldHead(this.env, this.world!.world_id, { mode: "state" });
          if (!stateRead.ok || !stateRead.head) {
            return settlementResyncResult(envl.request_id);
          }
          this.world = worldFromHead(stateRead.head, this.world!);
          migrateWorldRuntime(this.world);
          this.meta!.revision = typeof stateRead.head.revision === "number"
            ? stateRead.head.revision
            : durableRev;
          await this.save();
        }
      }
    }
    const local = this.localTestStore();
    const w = receipt ? cloneWorldForCandidate(this.world!) : this.world!;
    const priorLocal = local ? cloneWithReplay(w) : undefined;
    this.occupancy(w, principal.player_id);
    const replayKey = envl.idempotency_key || envl.request_id;
    if (!mutating && this.commandReceiptsEnabled() &&
      canonicalEventsForCommit(w.seen_idempotency?.[`${principal.player_id}::${replayKey}`]?.events).length) {
      return this.receiptError(envl, "IDEMPOTENCY_CONFLICT");
    }
    const actionReplayId = replayKey
      ? JSON.stringify([w.world_id, this.meta!.genesis_id ?? null, principal.player_id, replayKey])
      : null;
    const committedOutcome = actionReplayId ? this.committedActionOutcomes.get(actionReplayId) : undefined;
    if (receipt && committedOutcome) {
      // A co-resolved tempo slot settled inside another actor's receipt commit. Its
      // outcome is already canonical: replay it, never re-commit its events.
      const slot = this.world!.player_tempo?.last_accepted_snapshot.find((entry) =>
        entry.player_id === principal.player_id && entry.idempotency_key === receipt!.idempotency_key);
      if (slot?.receipt_intent_digest && slot.receipt_intent_digest !== receipt.intent_digest) {
        return this.receiptError(envl, "IDEMPOTENCY_CONFLICT");
      }
      return withoutReceiptBinding(structuredClone(committedOutcome));
    }
    if (committedOutcome && replayKey) {
      w.seen_idempotency ??= {};
      w.seen_idempotency[`${principal.player_id}::${replayKey}`] = structuredClone(committedOutcome);
    }
    if (receipt && actionReplayId && envl.idempotency_key) {
      const obsCached = this.readObserveCache.get(actionReplayId);
      if (obsCached) {
        return obsCached.intent_digest === receipt.intent_digest
          ? withoutReceiptBinding(structuredClone(obsCached.result))
          : this.receiptError(envl, "IDEMPOTENCY_CONFLICT");
      }
    }
    const idempotentReplay = Boolean(
      replayKey && w.seen_idempotency?.[`${principal.player_id}::${replayKey}`],
    );
    const cachedOutcome = replayKey ? w.seen_idempotency?.[`${principal.player_id}::${replayKey}`] : undefined;
    if (this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY &&
        cachedOutcome?.ok && canonicalEventsForCommit(cachedOutcome.events).length && !committedOutcome) {
      // Reducer caches and persisted snapshots are not canonical receipts.
      // In-flight duplicates join above. Unverified historical entries fail closed.
      return { ok: false, request_id: envl.request_id || "unknown",
        error: { code: "COMMAND_FAILED", message: "The prior action is not acknowledged locally. Retry after canonical resync." } };
    }
    if (mutating) {
      const gate = mutationBlocked(this.meta!.status, health);
      if (gate) {
        return {
          ok: false,
          request_id: envl.request_id || "unknown",
          error: { code: gate.code, message: gate.message },
        };
      }
      const player = w.players[principal.player_id];
      const session = applyControllingSession(player?.controlling_session_id, principal.session_id, true);
      if (player) player.controlling_session_id = session.session_id;
    }

    if (mutating && w.unsettled?.length) {
      // Pre-canonical candidates have no revision/digest lineage and cannot be
      // folded into the atomic settlement contract.  Do not turn DO-local
      // history into canonical facts by replaying it through the legacy sink.
      if (this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY) {
        this.meta!.status = "INCIDENT";
        this.meta!.settlement_health = "BLOCKING";
        await this.state.storage.put("world_meta", this.meta);
        return {
          ok: false,
          request_id: envl.request_id || "unknown",
          error: { code: "UNMIGRATED_UNSETTLED_HISTORY", message: "operator snapshot import is required before canonical mutation" },
        };
      }
      w.unsettled = await replayUnsettled(this.env, w.world_id, w.unsettled);
    }

    // Reducers may mutate only behind a durable commit.  Preserve the precise
    // pre-command state so an RPC rejection cannot become DO-only truth.
    const before = priorLocal ?? (receipt ? this.world! : structuredClone(w));
    const resolvedTempoOutcomes: ResolvedTempoOutcome[] = [];
    let result: CommandResult;
    try {
      result = await applyWorldCommand(w, principal, envl, async () => {
        // applyWorldCommand emits candidates one-by-one.  They are collected in
        // result.events and committed as one batch below, after the final state
        // is known.  Never write a candidate separately here.
        return true;
      }, field === localField ? undefined : {
        now: Date.now(),
        worldPaused: this.meta!.status === "PAUSED",
        // Nonmutating INCIDENT reads must not enter the admission clock, which
        // otherwise resolves overdue batches even for OBSERVE. Mutations have
        // already been denied by mutationBlocked above.
        holdTempoAdmission: !mutating && this.meta!.status === "INCIDENT",
        admission: "hosted",
        receiptIntentDigest: receipt?.intent_digest,
        onTempoResolved: (outcomes) => resolvedTempoOutcomes.push(...outcomes),
      });
    } catch (e) {
      console.error("applyWorldCommand", e instanceof Error ? e.stack || e.message : e);
      if (!receipt) this.world = before;
      const code = isUsableLiveWorld(w) ? "COMMAND_FAILED" : "WORLD_NOT_READY";
      const message =
        code === "WORLD_NOT_READY"
          ? "The world has no playable location yet."
          : "The world could not apply that action.";
      return {
        ok: false,
        request_id: envl.request_id || "unknown",
        error: { code, message },
        observation: {
          cycle: w.cycle || 0,
          sequence: w.sequence || 0,
          world_name: w.world_name || w.world_id || "Unknown World",
          player_id: principal.player_id,
          in_world: false,
          available_actions: [],
          consequence: message,
        },
      };
    }
    if (mutating && w.players[principal.player_id]) {
      w.players[principal.player_id].controlling_session_id = principal.session_id;
    }
    const ledgerEvents = canonicalEventsForCommit(result.events);
    if (receipt && result.ok && ledgerEvents.length) {
      this.finalizeCommandState(w, principal, result);
      return this.commitCommandReceipt(
        principal, envl, w, result, receipt, firstHead, ledgerEvents, resolvedTempoOutcomes, usedWarmHead,
      );
    }
    if (receipt) {
      this.world = w;
      if (result.ok && !ledgerEvents.length) {
        this.bindEventlessReceipt(w, principal, receipt);
        // Eventless mutating commands (e.g. non-quorum WAIT) update local semantic state
        // without a Postgres commit; force a full checkpoint on the next canonical commit
        // so delta patches never diff against an uncommitted base state.
        if (mutating) this.forceNextCheckpoint = true;
      }
    }
    // A cached action outcome is not a new candidate. Rebuilding its event
    // lineage at the current head would change the original settlement request.
    const hasResolvedTempoBatch = resolvedTempoOutcomes.length > 0;
    // A failed triggering slot can still resolve other players' successful slots.
    // Settle that entire batch before retaining or publishing any slot outcome.
    if ((mutating || hasResolvedTempoBatch) && !idempotentReplay && (result.ok || hasResolvedTempoBatch) && ledgerEvents.length && this.env.SUPABASE_URL && this.env.SUPABASE_SERVICE_ROLE_KEY) {
      const durableRead = await readWorldHead(this.env, w.world_id, { mode: "meta" });
      if (!durableRead.ok) {
        this.world = before;
        return settlementResyncResult(envl.request_id);
      }
      const durable = durableRead.head;
      // Fail closed: a missing durable head must never auto-bootstrap the
      // production world (a Postgres outage/restore window would otherwise
      // re-emit a sequence-0 WORLD_BOOTSTRAP over live history). Bootstrapping
      // requires the explicit per-request admit (isolated worlds) or the
      // operator env latch set only for a genesis activation window.
      const operatorLatch =
        (this.env as { NOEMA_ALLOW_PROD_BOOTSTRAP?: string }).NOEMA_ALLOW_PROD_BOOTSTRAP === "1";
      const bootstrapEmpty = !durable && (this.allowCanonicalBootstrap || operatorLatch);
      const toCommit = bootstrapEmpty
        ? withIsolatedBootstrapEvent(ledgerEvents, w.world_id, this.meta!.genesis_id)
        : ledgerEvents;
      let nextLegacyDigest: string | null = this.localLedgerHeadDigest ?? null;
      const beforeCycle = this.world?.cycle ?? w.cycle;
      const committed = await commitCanonicalSettlement(this.env, {
        settlement_id: `settlement.${toCommit.map((event) => event.event_id).join(".")}`,
        expected_revision: this.meta!.revision ?? 0,
        writer_generation: this.meta!.writer_generation || "do.1",
        genesis_id: this.meta!.genesis_id || null,
        status: this.meta!.status,
        settlement_health: "HEALTHY",
        world: w,
        principal,
        events: toCommit,
        previous_digest: durable?.ledger_head_digest ?? null,
        allow_bootstrap: bootstrapEmpty,
        force_checkpoint: bootstrapEmpty || w.cycle > beforeCycle || this.forceNextCheckpoint,
        on_committed_head: ({ ledger_head_digest, state_digest }) => {
          nextLegacyDigest = ledger_head_digest;
          if (state_digest) this.localStateDigest = state_digest;
        },
      });
      if (!committed.ok) {
        // Soft-restore sequence drift (PR #363). Contention races stay ACTIVE with resync.
        // Other durable failures still INCIDENT via resolveSoftSettlementFailure.
        if (isContentionSettlementFail(committed.code) || isTransientStoreSettlementFail(committed.code)) {
          // Noema#983: transient store failures reject the actor without entering INCIDENT.
          // A timeout rolls back, but a gateway 5xx can hide a committed RPC.
          // Either requires a successfully read authoritative head before retrying.
          const transient = !isContentionSettlementFail(committed.code);
          const headRead = await readWorldHead(this.env, w.world_id, { mode: "state" });
          if (!headRead.ok) {
            this.world = before;
            try { await this.persistOrRestore(before); } catch { /* already restored */ }
            return settlementResyncResult(envl.request_id);
          }
          const head = headRead.head;
          if (head && head.state_json && typeof head.revision === "number") {
            this.world = worldFromHead(head, before);
            migrateWorldRuntime(this.world);
            this.meta!.revision = head.revision;
          } else {
            // A gateway failure can hide a commit. Without a readable head there
            // is no authoritative boundary to adopt, so never report HEALTHY.
            this.world = before;
            this.meta!.status = "INCIDENT";
            this.meta!.settlement_health = "BLOCKING";
            this.meta!.settlement_ok = false;
            await this.state.storage.put("world_meta", this.meta);
            await this.save();
            return { ok: false, request_id: envl.request_id || "unknown",
              error: { code: committed.code, message: "Canonical head unavailable after settlement failure; world entered INCIDENT." } };
          }
          // Prefer SETTLEMENT_RESYNC for sequence-class soft codes; else race message.
          const soft = await resolveSoftSettlementFailure({
            code: committed.code,
            before: this.world,
            request_id: envl.request_id || "unknown",
            getHead: async () => head,
            writer_generation: this.meta!.writer_generation || "do.1",
          });
          if (soft.mode === "soft_restore") {
            this.world = soft.world || this.world;
            this.meta!.settlement_ok = soft.metaPatch.settlement_ok;
            this.meta!.settlement_health = soft.metaPatch.settlement_health;
            this.meta!.status = soft.metaPatch.status;
            if (typeof soft.metaPatch.revision === "number") {
              this.meta!.revision = soft.metaPatch.revision;
            }
            await this.state.storage.put("world_meta", this.meta);
            try { await this.persistOrRestore(before); } catch { /* already restored */ }
            return soft.result;
          }
          // Contention without soft code: no INCIDENT, ask retry
          this.meta!.settlement_ok = true;
          this.meta!.settlement_health = "HEALTHY";
          this.meta!.status = "ACTIVE";
          await this.state.storage.put("world_meta", this.meta);
          try { await this.persistOrRestore(before); } catch { /* already restored */ }
          return {
            ok: false,
            request_id: envl.request_id || "unknown",
            error: transient
              ? { code: SETTLEMENT_RETRY, message: "The world store was briefly unavailable. Observe and try again." }
              : { code: committed.code, message: "That action lost the settlement race. Observe and try again." },
          };
        }
        const soft = await resolveSoftSettlementFailure({
          code: committed.code,
          before,
          request_id: envl.request_id || "unknown",
          getHead: (worldId) => readHeadState(this.env, worldId),
          writer_generation: this.meta!.writer_generation || "do.1",
        });
        this.world = soft.world || before;
        this.meta!.settlement_ok = soft.metaPatch.settlement_ok;
        this.meta!.settlement_health = soft.metaPatch.settlement_health;
        this.meta!.status = soft.metaPatch.status;
        if (typeof soft.metaPatch.revision === "number") {
          this.meta!.revision = soft.metaPatch.revision;
        } else if (soft.mode === "incident") {
          this.meta!.settlement_health = nextSettlementHealth(health, false);
        }
        await this.state.storage.put("world_meta", this.meta);
        try { await this.persistOrRestore(before); } catch { /* already restored */ }
        return soft.result;
      }
      this.retainCommittedTempoOutcomes(resolvedTempoOutcomes);
      if (actionReplayId) {
        this.committedActionOutcomes.set(actionReplayId, structuredClone(result));
        if (this.committedActionOutcomes.size > 200) {
          const oldest = this.committedActionOutcomes.keys().next().value;
          if (oldest !== undefined) this.committedActionOutcomes.delete(oldest);
        }
      }
      this.meta!.revision = committed.revision;
      this.meta!.settlement_ok = true;
      this.meta!.settlement_health = "HEALTHY";
      this.localLedgerHeadDigest = nextLegacyDigest;
      this.forceNextCheckpoint = false;
      this.meta!.force_next_checkpoint = false;
      if (this.localStateDigest) this.meta!.do_digest = this.localStateDigest;
      this.meta!.ledger_head_digest = nextLegacyDigest;
      this.invalidateWatchCache();
      await this.state.storage.put("world_meta", this.meta);
    }
    // Without a remote commit the local snapshot is the authoritative boundary.
    // Publish its history in the same transaction, including compaction retries.
    const staged: Record<string, unknown> | undefined = local ? {} : undefined;
    const publish = (result.ok || hasResolvedTempoBatch) && result.events?.length && !idempotentReplay;
    let persisted = false;
    let prepared = false;
    try {
      if (publish) {
        if (local && envl.arguments?.operation === "SUPPLY" && this.fieldStudy(w)) noteFieldDelivery(w, result);
        await this.recordDigestEvents(principal, result.events!, w.cycle, false, staged);
        if (!local) await this.pushWatchSnapshot().catch(() => {});
      }
      this.finalizeCommandState(w, principal, result);
      if (field !== localField && result.ok && !idempotentReplay && inferActorKind(
        principal.player_id, w.players[principal.player_id]?.actor_kind, principal.controller_type,
      ) === "system") {
        await this.recordOperatorWatch(principal, envl, result, undefined, staged);
      }
      prepared = true;
      persisted = await this.persistOrRestore(before, staged);
    } catch (error) {
      // Receipt commands surface storage faults to the caller; legacy commands
      // report COMMAND_FAILED. Both restore the pre-command world first.
      if (receipt || (!local && !prepared)) throw error;
      if (local) this.world = before;
      persisted = false;
    }
    if (!persisted) {
      if (receipt) this.world = before;
      return {
        ok: false,
        request_id: envl.request_id || "unknown",
        error: { code: "COMMAND_FAILED", message: "The world could not persist that action." },
      };
    }
    if (local && publish) await this.pushWatchSnapshot().catch(() => {});
    await this.scheduleTempoAlarm(Date.now());
    return result;
  }

  /** Bind an eventless success to its intent so a same-key retry replays it, see applyCommand. */
  private bindEventlessReceipt(w: WorldState, principal: PlayerPrincipal, receipt: CommandReceiptBinding): void {
    const key = `${principal.player_id}::${receipt.idempotency_key}`;
    const cached = w.seen_idempotency?.[key];
    if (!cached?.ok || cached.receipt_intent_digest || canonicalEventsForCommit(cached.events).length) return;
    // Copy: the caller returns `result`, which may be this same object.
    w.seen_idempotency[key] = { ...cached, receipt_intent_digest: receipt.intent_digest };
  }

  private finalizeCommandState(w: WorldState, principal: PlayerPrincipal, result: CommandResult): void {
    const actor = result.ok ? w.players[principal.player_id] : undefined;
    if (actor) {
      if (principal.controller_type) actor.controller_type = principal.controller_type;
      const operatorId = parseOperatorId(principal.operator_id);
      if (operatorId) actor.operator_id = operatorId;
    }
    const keys = Object.keys(w.seen_idempotency || {});
    if (keys.length > REPLAY_RECEIPT_LIMIT) {
      for (const k of keys.slice(0, keys.length - REPLAY_RECEIPT_LIMIT)) delete w.seen_idempotency[k];
    }
    if (this.localTestStore() && this.env.NOEMA_BOUNDED_REPLAY_STORAGE === "1" &&
        !this.env.SUPABASE_URL && !this.env.SUPABASE_SERVICE_ROLE_KEY && !isPlayerTempoPinned(w)) {
      detachReplay(w);
    }
  }

  private async scheduleTempoAlarm(now: number, opts?: { retryHeadRead?: boolean; rearmHeld?: boolean }): Promise<void> {
    if (!this.world || !isPlayerTempoPinned(this.world)) return;
    if (this.meta?.status === "INCIDENT") {
      await this.state.storage.deleteAlarm();
      return;
    }
    const tempo = this.world.player_tempo;
    const overdueCollect = tempo?.phase === "COLLECT" && tempo.accepted.length > 0 &&
      typeof tempo.collect_deadline_ms === "number" && tempo.collect_deadline_ms <= now;
    const overduePresentation = tempo?.phase === "PRESENT" &&
      typeof tempo.presentation_not_before_ms === "number" && tempo.presentation_not_before_ms <= now;
    if (overdueCollect || overduePresentation) {
      if (opts?.rearmHeld) {
        await this.state.storage.setAlarm(now + 1);
        return;
      }
      // Cached command replays do not service the admission clock. Retain an
      // existing wakeup without postponing it or replacing head-read backoff.
      // If the alarm was dropped (e.g. retryAlarm: false eviction), re-arm
      // instead of falling through to deleteAlarm().
      if (!opts?.retryHeadRead) {
        if (typeof this.state.storage.getAlarm === "function" && (await this.state.storage.getAlarm()) != null) {
          return;
        }
        await this.state.storage.setAlarm(now + 1);
        return;
      }
    }
    const next = nextTempoAlarmAt(this.world.player_tempo, now);
    if (next != null) {
      await this.state.storage.setAlarm(next);
      return;
    }
    if (opts?.retryHeadRead) {
      const retryAt = nextWorldHeadReadRetryAt(this.world.world_id) ?? now + HEAD_READ_BACKOFF_MS;
      await this.state.storage.setAlarm(Math.max(retryAt, now + 1));
      return;
    }
    await this.state.storage.deleteAlarm();
  }

  /** Preserve the batch's slot outcomes after SQL acceptance, including failures.
   * Reducer caches are disposable and pending admissions are not receipts.
   */
  private retainCommittedTempoOutcomes(outcomes: ResolvedTempoOutcome[]): void {
    for (const outcome of outcomes) {
      const key = JSON.stringify([this.world!.world_id, this.meta!.genesis_id ?? null, outcome.player_id, outcome.idempotency_key]);
      this.committedActionOutcomes.set(key, structuredClone(outcome.result));
      if (this.committedActionOutcomes.size > 200) {
        const oldest = this.committedActionOutcomes.keys().next().value;
        if (oldest !== undefined) this.committedActionOutcomes.delete(oldest);
      }
    }
  }

  private async commitTempoResolution(events: NonNullable<CommandResult["events"]>, outcomes: ResolvedTempoOutcome[] = []): Promise<boolean | "SETTLEMENT_RESYNC"> {
    const ledgerEvents = canonicalEventsForCommit(events);
    if (!ledgerEvents.length || !this.env.SUPABASE_URL || !this.env.SUPABASE_SERVICE_ROLE_KEY) return true;
    const durableRead = await readWorldHead(this.env, this.world!.world_id, { mode: "meta" });
    if (!durableRead.ok) return "SETTLEMENT_RESYNC";
    const durable = durableRead.head;
    const operatorLatch =
      (this.env as { NOEMA_ALLOW_PROD_BOOTSTRAP?: string }).NOEMA_ALLOW_PROD_BOOTSTRAP === "1";
    const bootstrapEmpty = !durable && (this.allowCanonicalBootstrap || operatorLatch);
    const toCommit = bootstrapEmpty
      ? withIsolatedBootstrapEvent(ledgerEvents, this.world!.world_id, this.meta!.genesis_id)
      : ledgerEvents;
    const principal: PlayerPrincipal = {
      player_id: "player.system-tempo",
      agent_id: "agent.system-tempo",
      session_id: "sess.system-tempo",
      controller_id: "ctrl.system-tempo",
      controller_type: "agent",
      scopes: ["noema.world.observe"],
      protocol_version: "1",
      authentication_context: "tempo-alarm",
    };
    let nextTempoDigest: string | null = this.localLedgerHeadDigest ?? null;
    let nextTempoStateDigest: string | null = this.localStateDigest;
    const baseCommitInput = {
      expected_revision: this.meta!.revision ?? 0,
      writer_generation: this.meta!.writer_generation || "do.1",
      genesis_id: this.meta!.genesis_id || null,
      status: this.meta!.status,
      settlement_health: "HEALTHY",
      world: this.world!,
      principal,
      events: toCommit,
      previous_digest: durable?.ledger_head_digest ?? null,
      allow_bootstrap: bootstrapEmpty,
      force_checkpoint: true,
      on_committed_head: ({ ledger_head_digest, state_digest }: { ledger_head_digest: string | null; state_digest?: string }) => {
        nextTempoDigest = ledger_head_digest;
        if (state_digest) nextTempoStateDigest = state_digest;
      },
    };
    let committed: CanonicalCommit;
    const alarmPrimaryCandidate = this.commandReceiptsEnabled()
      ? outcomes.find((entry) => entry.result?.ok === true && entry.envelope && typeof entry.result.request_id === "string")
      : undefined;
    if (alarmPrimaryCandidate && alarmPrimaryCandidate.envelope) {
      const primaryBinding = await commandReceiptBinding(
        this.world!.world_id,
        alarmPrimaryCandidate.player_id,
        alarmPrimaryCandidate.envelope,
      );
      const peerReceipts = await buildPeerCommandReceipts(this.world!.world_id, primaryBinding, outcomes);
      committed = await commitCanonicalSettlement(
        this.env,
        { ...baseCommitInput, settlement_id: primaryBinding.settlement_id },
        {
          binding: primaryBinding,
          outcome: withoutReceiptBinding(structuredClone(alarmPrimaryCandidate.result)),
          ...(peerReceipts.length ? { peer_receipts: peerReceipts } : {}),
        },
      );
    } else {
      committed = await commitCanonicalSettlement(this.env, {
        ...baseCommitInput,
        settlement_id: `settlement.${toCommit.map((event) => event.event_id).join(".")}`,
      });
    }
    if (!committed.ok) {
      const head = isContentionSettlementFail(committed.code)
        ? await getWorldHead(this.env, this.world!.world_id) : null;
      const plan = planTempoCommitFailure(committed.code, head?.state_json ? head : null);
      if (plan.mode === "resync") {
        // Lost race (Noema#983): stay ACTIVE and adopt the durable revision. The caller's
        // failClosed restores the pre-cycle runtime; afterTempoContention() then rebases on
        // the head and reopens COLLECT so the next alarm retries the same batch.
        this.meta!.revision = plan.revision;
        this.tempoContentionHead = head;
        this.invalidateWatchCache();
        await this.state.storage.put("world_meta", this.meta);
        return false;
      }
      this.meta!.settlement_ok = false;
      this.meta!.settlement_health = "BLOCKING";
      this.meta!.status = "INCIDENT";
      this.invalidateWatchCache();
      await this.state.storage.put("world_meta", this.meta);
      return false;
    }
    this.retainCommittedTempoOutcomes(outcomes);
    this.meta!.revision = committed.revision;
    this.meta!.settlement_ok = true;
    this.meta!.settlement_health = "HEALTHY";
    this.localLedgerHeadDigest = nextTempoDigest;
    this.localStateDigest = nextTempoStateDigest;
    this.meta!.ledger_head_digest = nextTempoDigest;
    this.invalidateWatchCache();
    await this.state.storage.put("world_meta", this.meta);
    return true;
  }

  async alarm(): Promise<void> {
    if (this.serializesWorldWrites()) return this.serializeCommand(() => this.handleAlarm());
    return this.handleAlarm();
  }

  private async handleAlarm(): Promise<void> {
    // Only `__noema_rate_limits__` carries the marker; world instances fall through to tempo unchanged.
    if (await this.state.storage.get(RATE_LIMIT_SWEEP_MARKER)) {
      this.rateLimitSweepArmed = false;
      await sweepRateLimitRows(this.state.storage, Date.now());
      return;
    }
    try {
      await this.load();
    } catch (e) {
      if (e instanceof WorldHeadUnavailableError) return;
      throw e;
    }
    if (!this.world || !isPlayerTempoPinned(this.world)) return;
    const now = Date.now();
    // PAUSED permits deterministic completion of admitted work. INCIDENT does
    // not: no existing explicit policy qualifies completion under that status.
    // Preserve even PRESENT/empty clocks and pending identities without spinning.
    if (this.meta?.status === "INCIDENT") {
      await this.state.storage.deleteAlarm();
      return;
    }
    const adv = advanceTempoAdmissionClock(this.world, now);
    if (adv.should_resolve) {
      const resolved = await runPinnedTempoResolve(
        this.world,
        async () => true,
        now,
        (events, outcomes) => this.commitTempoResolution(events, outcomes),
        { admission: "hosted" },
      );
      if (!resolved.ok) {
        this.afterTempoContention(now);
        await this.save();
        await this.scheduleTempoAlarm(now, {
          retryHeadRead: resolved.result.error?.code === "SETTLEMENT_RESYNC",
        });
        return;
      }
      if (resolved.events.length) {
        const actor: PlayerPrincipal = {
          player_id: "player.system-tempo",
          agent_id: "agent.system-tempo",
          session_id: "sess.system-tempo",
          controller_id: "ctrl.system-tempo",
          controller_type: "agent",
          scopes: ["noema.world.observe"],
          protocol_version: "1",
          authentication_context: "tempo-alarm",
        };
        await this.recordDigestEvents(actor, resolved.events, this.world.cycle);
        await this.pushWatchSnapshot().catch(() => {});
      }
    }
    await this.save();
    await this.scheduleTempoAlarm(now);
  }

  private async loadDigestConfig(): Promise<DigestConfig> {
    return (await this.state.storage.get<DigestConfig>("digest_config")) || { ...DEFAULT_DIGEST_CONFIG };
  }

  private resolveDigestEventPlayerId(
    ev: { event_type: string; payload?: Record<string, unknown> },
    fallbackPlayerId: string,
  ): string | undefined {
    const p = ev.payload || {};
    const strPlayer = (v: unknown): string | undefined =>
      typeof v === "string" && v.startsWith("player.") ? v : undefined;
    for (const key of [
      "player_id",
      "actor_id",
      "accepted_by",
      "proposer_id",
      "rejected_by",
      "cancelled_by",
      "declarer_id",
      "sender_id",
      "attester_id",
      "broken_by",
      "founder_id",
      "creator_id",
      "agent_id",
    ]) {
      const hit = strPlayer(p[key]);
      if (hit) return hit;
    }
    if (String(ev.event_type || "").toUpperCase() === "RESOURCE_TRANSFER") {
      if (p.kind === "harvest") {
        const harvester = strPlayer(p.to_id);
        if (harvester) return harvester;
      }
      const fromPlayer = strPlayer(p.from_id);
      if (fromPlayer) return fromPlayer;
      const toPlayer = strPlayer(p.to_id);
      if (toPlayer) return toPlayer;
    }
    if (typeof p.last_repair_handle === "string" && p.last_repair_handle.trim()) {
      const targetHandle = p.last_repair_handle.trim();
      for (const [id, rec] of Object.entries(this.world?.players || {})) {
        if (rec.handle === targetHandle) return id;
      }
    }
    if (fallbackPlayerId === "player.system-tempo") return undefined;
    return fallbackPlayerId || undefined;
  }

  private async recordDigestEvents(
    principal: PlayerPrincipal,
    events: NonNullable<CommandResult["events"]>,
    cycle: number,
    deduplicate = false,
    staged?: Record<string, unknown>,
  ): Promise<void> {
    const now = Date.now();
    const rows: DigestEvent[] = events.map((ev) => {
      const effectivePlayerId = this.resolveDigestEventPlayerId(ev, principal.player_id);
      const actorRec = effectivePlayerId ? this.world?.players[effectivePlayerId] : undefined;
      const actorHandle = actorRec?.handle;
      const actorFallbackRoom = actorRec?.room_id ? this.world?.rooms[actorRec.room_id]?.name : undefined;
      const payloadRoom =
        typeof ev.payload?.room_id === "string" ? this.world?.rooms[ev.payload.room_id]?.name : undefined;
      return {
        event_id: ev.event_id,
        event_type: ev.event_type,
        sequence: ev.sequence,
        cycle,
        ...(effectivePlayerId ? { player_id: effectivePlayerId } : {}),
        ...(actorHandle ? { handle: actorHandle } : {}),
        at: now,
        payload: {
          ...(ev.payload || {}),
          ...((payloadRoom || actorFallbackRoom) ? { room_name: payloadRoom || actorFallbackRoom } : {}),
        },
      };
    });
    const prev = await loadDigest(this.state.storage);
    const eventIds = deduplicate ? new Set(prev.map((event) => event.event_id)) : null;
    const added = eventIds ? rows.filter((event) => !eventIds.has(event.event_id)) : rows;
    if (!added.length) return;
    const next = [...prev, ...added];
    if (deduplicate) next.sort((a, b) => a.sequence - b.sequence);
    if (staged) staged.digest_events = next.slice(-2000);
    else if (this.localTestStore() && this.state.storage.transaction) {
      await this.state.storage.transaction(tx => saveDigestInTransaction(tx, next.slice(-2000)));
    } else await this.state.storage.put("digest_events", next.slice(-2000));
    this.invalidateWatchCache();
  }

  private async recordOperatorWatch(
    principal: PlayerPrincipal,
    envl: CommandEnvelope,
    result: CommandResult,
    settlementId?: string,
    staged?: Record<string, unknown>,
  ): Promise<void> {
    const player = this.world?.players[principal.player_id];
    const roomId = player?.room_id;
    const room = roomId ? this.world?.rooms[roomId] : undefined;
    const phrased = lineFromObservation({
      command: commandForOps(envl.command, envl.arguments),
      consequence: result.observation?.consequence,
      location: result.observation?.location,
      situation: result.observation?.situation,
    });
    const prev = (await this.state.storage.get<OperatorWatchLine[]>("operator_watch_lines")) || [];
    if (settlementId && prev.some((line) => line.settlement_id === settlementId)) return;
    const next = appendOperatorWatchLine(prev, {
      ...(settlementId && { settlement_id: settlementId }),
      at: Date.now(),
      handle: player?.handle || principal.player_id.replace(/^player\./, ""),
      room_id: room && !isHiddenRoom(room) ? room.room_id : undefined,
      room_name: room && !isHiddenRoom(room) ? room.name : undefined,
      command: phrased.command,
      line: phrased.line,
      glyph: phrased.glyph,
      operator_id: parseOperatorId(principal.operator_id) || parseOperatorId(player?.operator_id),
    });
    if (staged) staged.operator_watch_lines = next;
    else await this.state.storage.put("operator_watch_lines", next);
  }

  private async tickDigests(now: number): Promise<OperatorDigest[]> {
    const cfg = await this.loadDigestConfig();
    if (!cfg.enabled || cfg.cadence === "OFF" || this.meta?.status === "ARCHIVED") return [];
    const lastEnd = (await this.state.storage.get<number>("digest_last_end")) || now - CADENCE_MS[cfg.cadence];
    const windows = nextWindows(lastEnd, cfg.cadence, now);
    if (!windows.length) return [];
    const events = await loadDigest(this.state.storage);
    const w = this.world!;
    const snap = {
      world_id: w.world_id,
      world_name: w.world_name,
      world_status: this.meta!.status,
      settlement_health: this.meta!.settlement_health || "HEALTHY",
      players_present: countLivePlayers(w.players),
      open_trades: Object.values(w.trades || {}).filter((t) => t.status === "OPEN").length,
    };
    const history = (await this.state.storage.get<OperatorDigest[]>("digest_history")) || [];
    const produced: OperatorDigest[] = [];
    for (const win of windows) {
      produced.push(composeDigest(events, snap, cfg, win));
    }
    const nextHist = [...history, ...produced].slice(-24);
    await this.state.storage.put({
      digest_history: nextHist,
      digest_last_end: windows[windows.length - 1].end,
    });
    return produced;
  }
}
