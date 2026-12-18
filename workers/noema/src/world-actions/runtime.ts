import { type PowerService } from "../power-service";
import { type FieldService } from "../field-service";
import { type YardNeed } from "../yard";
import type { Annex } from "../annex";
import {
  cloneBudgets,
  enrichEntity,
  type EntityRuntime,
  type InboxMessage,
  type OpenTrade,
  type Organization,
  type PlayerRuntime,
} from "../actions";
import { type CivicContract } from "../contracts";
import { SUCCESSOR_WORLD_ID } from "../genesis";
import { type FormalAgreement } from "../diplomacy";
import { emptyPressure } from "../pressure";
import { isAuthorizedHarvestNode, MAX_NODE_STOCK } from "../resource-production";
import { type CrimeDetectionRecord, type CrimeResidue } from "../crime";
import {
  ensureDeepTime,
  type EvidenceFragment,
  type LoreAttractor,
  type NormRatchet,
  type ScarRecord,
  type TrajectoryDigest,
} from "../deep-time";
import { emptyCulture } from "../culture";
import { ensureDiscovery } from "../discovery";
import { ensureTreasury } from "../offices";
import { defaultEmergencyTemplates } from "../emergency";
import { type ReconstructionRecord } from "../reconstruction";
import { emptyRumor } from "../rumor";
import { type PendingMessage } from "../communication";
import { type BarterStallState, type ClearingTapeEntry } from "../shops";
import { type PortableItem } from "../items";
import { type OpenContest } from "../contest";
import { type TradeDelivery, type Checkpoint, type CommandResult } from "../types";

/** P2: Checkpoint API - lightweight snapshot for causal experiments / SAR.
 *  Captures sufficient state to resume with interventions (modified params, injected events).
 */
export function createCheckpoint(w: WorldRuntime, note?: string): Checkpoint {
  const room_stocks: Record<string, Record<string, number>> = {};
  for (const [roomId, room] of Object.entries(w.rooms || {})) {
    room_stocks[roomId] = {};
    for (const e of room.entities || []) {
      if (e.stock_resource && typeof e.stock_amount === "number") {
        room_stocks[roomId][e.entity_id] = e.stock_amount;
      }
    }
  }
  const player_budgets: Record<string, Record<string, number>> = {};
  for (const [pid, p] of Object.entries(w.players || {})) {
    if (p.budgets) player_budgets[pid] = { ...p.budgets };
  }
  return {
    checkpoint_id: `cp.${w.world_id || "world"}.${w.cycle || 0}.${Date.now()}`,
    cycle: w.cycle || 0,
    sequence: w.sequence || 0,
    world_name: w.world_name || "unknown",
    world_seed: w.world_seed,
    snapshot: {
      room_stocks,
      player_budgets,
      co_evolution: w.co_evolution ? JSON.parse(JSON.stringify(w.co_evolution)) : undefined,
      genesis_evolutions: w.genesis_evolutions ? [...(w.genesis_evolutions)] : undefined,
      scars: w.scars ? JSON.parse(JSON.stringify(w.scars)) : undefined,
      trajectory_digest: w.trajectory_digest ? JSON.parse(JSON.stringify(w.trajectory_digest)) : undefined,
    },
    created_at: Date.now(),
    note,
  };
}

/** Apply checkpoint snapshot back into world (for resume-with-modification experiments).
 *  Supports param overrides via intervention patch object.
 */
export function resumeFromCheckpoint(w: WorldRuntime, cp: Checkpoint, intervention?: { regen_multiplier?: number; influence_threshold_patch?: number }) {
  if (!cp.snapshot) return;
  // Restore stocks
  for (const [roomId, stocks] of Object.entries(cp.snapshot.room_stocks || {})) {
    const room = w.rooms?.[roomId];
    if (!room) continue;
    for (const e of room.entities || []) {
      if (e.entity_id in stocks) {
        e.stock_amount = stocks[e.entity_id];
      }
    }
  }
  // Restore budgets
  for (const [pid, budgets] of Object.entries(cp.snapshot.player_budgets || {})) {
    if (w.players?.[pid]) {
      w.players[pid].budgets = { attention: 0, compute: 0, energy: 0, influence: 0, storage: 0, ...budgets };
    }
  }
  // Restore co-evo state
  if (cp.snapshot.co_evolution) w.co_evolution = JSON.parse(JSON.stringify(cp.snapshot.co_evolution));
  if (cp.snapshot.genesis_evolutions) w.genesis_evolutions = [...cp.snapshot.genesis_evolutions];
  // Restore Deep Time trajectory state alongside co_evolution. ensureDeepTime
  // only rehydrates empty caches, so without this reset, post-checkpoint scars
  // and digests survived the resume and then overwrote the restored blob via
  // persistDeepTime — counterfactual runs silently kept the wrong history.
  w.scars = cp.snapshot.scars ? JSON.parse(JSON.stringify(cp.snapshot.scars)) : undefined;
  w.trajectory_digest = cp.snapshot.trajectory_digest
    ? JSON.parse(JSON.stringify(cp.snapshot.trajectory_digest))
    : undefined;
  // Derived caches not snapshotted directly follow the restored blob.
  w.evidence_fragments = undefined;
  w.norm_ratchets = undefined;
  w.lore_attractors = undefined;

  // Apply intervention patch for counterfactuals
  if (intervention) {
    if (typeof intervention.regen_multiplier === "number") {
      for (const room of Object.values(w.rooms || {})) {
        for (const e of room.entities || []) {
          if (typeof e.regen_rate === "number") {
            e.regen_rate = e.regen_rate * intervention.regen_multiplier;
          }
        }
      }
    }
    // Example: could patch global thresholds here
  }
  w.cycle = cp.cycle;
  w.sequence = cp.sequence;
  console.log(`[CHECKPOINT] Resumed from ${cp.checkpoint_id} at cycle ${cp.cycle}${intervention ? " with intervention" : ""}`);
}

export type UnsettledEvent = {
  event_id: string;
  payload: Record<string, unknown>;
  event_type?: string;
  sequence?: number;
  cycle?: number;
  player_id?: string;
  controller_id?: string;
  session_id?: string;
};

export type RoomState = {
  room_id: string;
  name: string;
  description: string;
  exits: Array<{ direction: string; to_room_id: string; hidden?: boolean }>;
  entities: EntityRuntime[];
  /** GC2-S0: hidden rooms are not construct targets. */
  hidden?: boolean;
  tags?: string[];
  /** GC5-S5 public board notices. Last 5. Never on hidden rooms. */
  board?: Array<{ text: string; cycle: number }>;
  /** GC5-S4 last public shout. Never on hidden rooms. */
  shout?: { text: string; cycle: number };
  /** GC5-S6 last institution notice. Never on hidden rooms. */
  institution_notice?: { text: string; cycle: number; org_id: string; org_name: string };
  /** GC5-S8 last public trade notice. Never on hidden rooms. */
  trade_notice?: { text: string; cycle: number };
};

export type WorldRuntime = {
  trade_delivery_version?: "trade-delivery/1";
  trade_deliveries?: Record<string, TradeDelivery[]>;
  repair_credit_version?: "repair-credit/1";
  yard_upkeep_version?: "yard-upkeep/1";
  yard_contact_version?: "yard-contact/1";
  relay_version?: "relay/1";
  power_version?: "reserve/1";
  power_service?: PowerService;
  power_restores?: number[];
  field_service?: FieldService;
  handover_version?: "handover/1";
  yard_version?: "yard/1";
  yard_need?: YardNeed;
  yard?: Omit<Annex, "industry_cycle">;
  commons_version?: "commons/1";
  rambler_version?: "rambler/1";
  paths_version?: "paths/1";
  counter_version?: "counter/1";
  grid_version?: "grid/1";
  foundry_version?: "foundry/1";
  industry_version?: "industry/1";
  service_version?: "coop/1";
  participation_version?: "field/1";
  frontier_version?: "annex/1";
  annex?: Annex;
  world_id: string;
  world_name?: string;
  world_seed?: string;
  cycle: number;
  sequence: number;
  /** Hosted world kind for player-tempo mode containment. Unset worlds infer it. */
  world_kind?: import("../player-tempo").WorldKind;
  /** Unset keeps RFC-0019 WAIT quorum. Pin is `player-tempo/1.0`. */
  player_tempo_policy_version?: string;
  player_tempo_mode?: import("../player-tempo").TempoMode;
  player_tempo?: import("../player-tempo").PlayerTempoState;
  /** WR-S0 last public report. Projection only. Never on WATCH. */
  last_report?: { cycle: number; lines: string[] };
  entry_room_id: string;
  rooms: Record<string, RoomState>;
  players: Record<string, PlayerRuntime>;
  trades: Record<string, OpenTrade>;
  messages: InboxMessage[];
  pending_messages?: PendingMessage[];
  organizations: Record<string, Organization>;
  reconstructions?: Record<string, ReconstructionRecord>;
  agreements?: Record<string, FormalAgreement>;
  /** RFC-0138: WS06 bounded, escrowed civic contracts. */
  contracts?: Record<string, CivicContract>;
  /** RFC-0139: portable items (OBJECT entities in player/stall/room containers). */
  items?: Record<string, PortableItem>;
  /** RFC-0140: full-reserve barter_stall storefronts & local WS01 clearing tape. */
  stalls?: Record<string, BarterStallState>;
  clearing_tape?: ClearingTapeEntry[];
  /** RFC-0143: forensic crime residues and seeded crime detections. */
  crime_residues?: CrimeResidue[];
  crime_detections?: CrimeDetectionRecord[];
  contests?: Record<string, OpenContest>;
  access_restrictions?: Array<{
    restriction_id: string;
    scope: "EXIT" | "ROOM";
    mode: "DENY" | "ALLOW_ONLY";
    applies_to: string;
    room_id?: string;
    exit_id?: string;
    expires_cycle: number;
  }>;
  seen_idempotency: Record<string, CommandResult>;
  unsettled: UnsettledEvent[];
  /** GC9-S0 derived site custom cache. Not WorldState. */
  culture?: import("../culture").CultureState;
  /** GC10-S0 schedule activation count. Not a PLAY label. */
  pressure?: import("../pressure").PressureState;
  /** GC5-S2 claim/transmission cache. Projection of MESSAGE, not truth. */
  rumor?: import("../rumor").RumorState;
  /** Public institution consequence pulses. No balances. */
  institution_pulses?: string[];
  /** Public room_id for a stored institution pulse text. Hidden rooms are never stored. */
  institution_pulse_sites?: Record<string, string>;
  /** GC3-S2 public social events for WATCH/PLAY bands. Derived cache. */
  public_social_events?: import("../social-memory").SocialEvent[];
  /** P1 Co-evolution state: tracks activity pressure for env/agent adaptation. */
  co_evolution?: {
    harvest_pressure: Record<string, number>;  // room_id -> cumulative harvests
    regen_mod: Record<string, number>;         // entity_id -> multiplier on regen (default 1.0)
    protocol_strength?: Record<string, number>;
    protocol_tokens?: Record<string, string[]>;
    last_evo_cycle?: number;
    last_quarantine_cycle?: number;
    /** Compressed Deep Time blob. Survives settlement with harvest_pressure. */
    deep_time?: import("../deep-time").DeepTimeBlob;
    genesis_seeds?: { initial_beliefs?: Record<string, number>; signaling_styles?: Record<string, string> };
  };
  /** P1 Living Genesis: micro-evolution events applied at runtime (would feed future genesis reseed). */
  genesis_evolutions?: Array<{
    cycle: number;
    kind: string;
    details: string;
    room_id?: string;
    lineage_id?: string;
    parent_kind?: string;
  }>;
  /** Deep Time compressed scars. Derived from harvest/attest trajectories. Not a second ledger. */
  scars?: ScarRecord[];
  evidence_fragments?: EvidenceFragment[];
  /** Canonical observation evidence metadata; retained in semantic state. */
  observation_digests?: Record<string, unknown>;
  trajectory_digest?: Record<string, TrajectoryDigest>;
  norm_ratchets?: Record<string, NormRatchet>;
  lore_attractors?: LoreAttractor[];
};

export const PROTOCOL_VERBS = new Set([
  "LOOK",
  "MOVE",
  "INSPECT",
  "WAIT",
  "MESSAGE",
  "TRADE",
  "COMMIT",
  "HARVEST",
  "REPAIR",
  "ORG_CREATE",
  "ORG_MEMBER_ADD",
  "ORG_MEMBER_REMOVE",
  "ORG_OFFICE_CREATE",
  "ORG_OFFICE_ASSIGN",
  "ORG_OFFICE_VACATE",
  "ORG_OFFICE_RETIRE",
  "ORG_OFFICE_ACT",
  "ORG_EMERGENCY_ACTIVATE",
  "ORG_EMERGENCY_REVOKE",
  "ORG_SUCCESSION_DESIGNATE",
  "ORG_SUCCESSION_CONSENT",
  "ORG_SUCCESSION_RULE",
  "RECONSTRUCT",
  "RECONSTRUCT_SUPERSEDE",
  "RECONSTRUCT_PUBLISH",
  "ENTER_WORLD",
  "LEAVE_WORLD",
  "JOIN",
  "OBSERVE",
  "TALK",
  "USE",
  "CONSULT",
  "SERVICE",
  "BUILD",
  "CONTEST_DECLARE",
  "CONTEST_DEFEND",
  "CONTEST_WITHDRAW",
  "ATTEST",
  "AGREEMENT_FORM",
  "AGREEMENT_TERMINATE",
  "FOCUS",
]);

/**
 * Idempotent, player-preserving repair pass for node stock corruption (#1003).
 * Clamps any max_stock > MAX_NODE_STOCK or non-finite max_stock to MAX_NODE_STOCK,
 * and clamps corrupted stock_amount without modifying player budgets, inventories,
 * or world ledger sequence.
 */
export function sanitizeCorruptedNodeStocks(w: WorldRuntime): boolean {
  let repaired = false;
  for (const room of Object.values(w.rooms || {})) {
    if (!room || typeof room !== "object") continue;
    for (const e of room.entities || []) {
      if (!e || typeof e !== "object" || !e.stock_resource) continue;
      let hadCorruptMax = false;
      if (typeof e.max_stock === "number") {
        if (!Number.isFinite(e.max_stock) || e.max_stock > MAX_NODE_STOCK) {
          e.max_stock = MAX_NODE_STOCK;
          hadCorruptMax = true;
          repaired = true;
        } else if (e.max_stock < 0) {
          e.max_stock = 18;
          hadCorruptMax = true;
          repaired = true;
        }
      }
      if (typeof e.stock_amount === "number") {
        if (!Number.isFinite(e.stock_amount) || e.stock_amount < 0) {
          e.stock_amount = 0;
          repaired = true;
        } else if (hadCorruptMax || e.stock_amount > MAX_NODE_STOCK) {
          const cap =
            typeof e.max_stock === "number" && Number.isFinite(e.max_stock) && e.max_stock > 0
              ? Math.min(MAX_NODE_STOCK, e.max_stock)
              : MAX_NODE_STOCK;
          const nextStock = Math.min(e.stock_amount, cap);
          if (nextStock !== e.stock_amount) {
            e.stock_amount = nextStock;
            repaired = true;
          }
        }
      }
      if (
        typeof e.regen_rate === "number" &&
        (!Number.isFinite(e.regen_rate) || e.regen_rate < 0 || e.regen_rate > MAX_NODE_STOCK)
      ) {
        e.regen_rate = !Number.isFinite(e.regen_rate) || e.regen_rate < 0 ? 0 : MAX_NODE_STOCK;
        repaired = true;
      }
    }
  }
  return repaired;
}

/** Migrate legacy player/entity shapes after load. */
export function migrateWorldRuntime(w: WorldRuntime): void {
  if (!w.rooms || typeof w.rooms !== "object") w.rooms = {};
  if (!w.players || typeof w.players !== "object") w.players = {};
  if (!w.seen_idempotency || typeof w.seen_idempotency !== "object") w.seen_idempotency = {};
  if (!Array.isArray(w.unsettled)) w.unsettled = [];
  w.trades = w.trades || {};
  w.messages = w.messages || [];
  w.organizations = w.organizations || {};
  w.reconstructions = w.reconstructions || {};
  w.contracts = w.contracts || {};
  w.items = w.items || {};
  w.stalls = w.stalls || {};
  w.clearing_tape = w.clearing_tape || [];
  for (const org of Object.values(w.organizations)) {
    if (!org.offices) org.offices = {};
    if (!Array.isArray(org.members)) org.members = [];
  }
  if (!w.culture) w.culture = emptyCulture();
  for (const room of Object.values(w.rooms)) {
    if (!room || typeof room !== "object") continue;
    const raw = Array.isArray(room.entities) ? room.entities : [];
    room.entities = raw
      .filter((e): e is NonNullable<typeof e> => Boolean(e && typeof e === "object"))
      .map((e) => {
        const next = enrichEntity(e);
        if (next.stock_resource) {
          if (typeof next.max_stock !== "number") next.max_stock = 18;
          const canonicalFractionalMaterials =
            room.room_id === "room.civic-exchange" &&
            (next.entity_id === "entity.salvage-cache" || next.entity_id === "entity.production-node-ewm");
          // Canonical Civic Exchange harvest nodes recover on cycle commit (#482).
          // Persisted worlds may retain fractional stock after older co-evolution
          // logic while lacking the Genesis regeneration metadata. Restore it only
          // for the closed canonical node catalog, never for trade boards or
          // ordinary scarcity fixtures.
          if (
            canonicalFractionalMaterials &&
            (next.stock_amount ?? 0) < 1 &&
            (!(typeof next.regen_rate === "number") || next.regen_rate < 0.3)
          ) {
            next.regen_rate = next.entity_id === "entity.production-node-ewm" ? 0.9 : 1.15;
          } else if (
            typeof next.regen_rate !== "number" &&
            isAuthorizedHarvestNode(next.entity_id) &&
            (next.stock_amount ?? 0) === 0
          ) {
            next.regen_rate = 1;
          }
        }
        return next;
      });
    if (!Array.isArray(room.exits)) room.exits = [];
  }
  for (const p of Object.values(w.players)) {
    if (!p.budgets) p.budgets = cloneBudgets(null);
    else p.budgets = cloneBudgets(p.budgets);
    if (!p.practice) p.practice = { catalog_id: "mastery-catalog/gc1-s1", tracks: {}, recognition: {} };
    if (!p.trade_memory) p.trade_memory = { catalog_id: "social-memory-catalog/gc3-s0", edges: {} };
    if (!p.danger_memory) p.danger_memory = { catalog_id: "social-memory-catalog/gc3-s1", edges: {} };
    if (!p.deceptive_memory) p.deceptive_memory = { catalog_id: "social-memory-catalog/gc3-s6", edges: {} };
    p.discovery = ensureDiscovery(p.discovery);
  }
  w.contests = w.contests || {};
  w.agreements = w.agreements || {};
  w.access_restrictions = w.access_restrictions || [];
  if (!w.pressure) w.pressure = emptyPressure();
  if (!w.rumor) w.rumor = emptyRumor();
  w.institution_pulses = w.institution_pulses || [];
  w.institution_pulse_sites = w.institution_pulse_sites || {};
  w.public_social_events = w.public_social_events || [];
  w.pending_messages = w.pending_messages || [];
  if (!w.co_evolution) w.co_evolution = { harvest_pressure: {}, regen_mod: {} };
  ensureDeepTime(w);
  for (const org of Object.values(w.organizations || {})) {
    ensureTreasury(org);
    if (!org.emergency_templates?.length) org.emergency_templates = defaultEmergencyTemplates();
    org.emergency_scopes = org.emergency_scopes || [];
  }
  sanitizeCorruptedNodeStocks(w);
}

/** Live successor Civic Exchange harvest node from #445. Frozen first world unchanged. */
export function ensureSuccessorMaterialsCache(w: WorldRuntime): boolean {
  if (w.world_id !== SUCCESSOR_WORLD_ID) return false;
  const room = w.rooms?.["room.civic-exchange"];
  if (!room) return false;
  if (!Array.isArray(room.entities)) room.entities = [];
  if (room.entities.some((e) => e.entity_id === "entity.salvage-cache")) return false;
  if (room.entities.some((e) => e.stock_resource === "materials" && (e.stock_amount ?? 0) > 0)) return false;
  room.entities.push(
    enrichEntity({
      entity_id: "entity.salvage-cache",
      label: "salvage-cache",
      entity_type: "NODE",
      stock_resource: "materials",
      stock_amount: 4,
    }),
  );
  return true;
}
