import { isRelayEntity, longRangeBand } from "./communication";
import { mutualDelivery, type MutualEvidence, type PublicDelivery, type ServiceOrganization } from "./mutual-watch";
import { usablePath } from "./paths";
import { yardGenerator, yardRoom } from "./yard";
/**
 * Public WATCH live snapshot — watch-live/1.0
 * Derived projection only. Never world truth. Never a writer.
 */

import { isResidentAgent, isWatchResidentId, type WatchResidentBinding, type WatchResidentId } from "./watch-resident";
import { sanitizePublicAppearance, type AppearanceGenome } from "./appearance";
import { RECHARGE_ENERGY_GRANT, RECHARGE_GENERATOR_WEAR, RECHARGE_MIN_GENERATOR_CONDITION } from "./actions";
import { gantry, workshop } from "./annex";
import { isHiddenEntity, isHiddenRoom } from "./construction";
import { hasSecretOrEmail, leakCheckViews } from "./leak-patterns";
import { ensureCulture, siteMarks, traditionStatus, type CultureState, type TraditionStatus } from "./culture";
import { isPresentNow, isPublicActivityPlayer, type PresencePlayer } from "./ops";
import { publicTitleLine, type PracticeState } from "./practice";
import { publicFocusLine, type FocusState } from "./focus";
import { watchPublicDescriptorLines, type SocialEvent } from "./social-memory";
import { aggregatePublicReconstructionFidelity, pressureBand, scarBand } from "./watch-map";
import { roomMarketBand, type BarterStallState } from "./shops";
import { roomCrimeBand, type CrimeDetectionRecord, type CrimeResidue } from "./crime";
import type { CommandResult } from "./types";
import { isolatedLedgerEventId } from "./test-world";
import { canonicalJson } from "./contest";
import { ITEM_REPAIR_WORKSHOP, equippedCategoriesForWatch, itemSpec, type PortableItem } from "./items";
import {
  glyphForEntity,
  glyphForExit,
  glyphForPlayer,
  glyphForProjection,
  glyphForRoom,
} from "./presentation/glyphs";
import {
  laterTraceInputs,
  projectRoomTraces,
  publicTraces,
  type LaterTraceOrg,
  type LaterTraceRumor,
} from "./play-traces";

export const WATCH_LIVE_PIN = "watch-live/1.0";

export type WatchTier = "NORMAL" | "NOTABLE" | "MAJOR";
type WatchRepairOutcome = "improved" | "fully_recovered";

export type WatchEvent = {
  sequence: number;
  cycle: number;
  tier: WatchTier;
  projection_id: string;
  line: string;
  glyph?: string;
  room_id?: string;
  occurred_at?: number;
  detail?: string;
  /** §6: public handle of the acting Player; omitted (never "A player") when not public. */
  actor_label?: string;
  resident_id?: WatchResidentId;
  repair_outcome?: WatchRepairOutcome;
  /** §4.A.1 / Gate D C5: server-derived public consequence; omitted when unprovable. */
  consequence?: string;
  /** RFC-0134: lowercase canonical presentation verb token. */
  verb?: string;
  /** RFC-0134: public entity label resolved strictly from publicEntities (never raw entity_id). */
  target_label?: string;
  /** ADR-0012 (2026-12-01 amendment): explicit causal edge only (never sequence-inferred). */
  caused_by?: string;
  /** M4: public line of an explicit public causal parent event; omitted unless resolvable publicly. */
  cause_summary?: string;
  /** ADR-0012 (2026-12-01 amendment): non-colliding synthetic identifier for ambient pulses. */
  synthetic_id?: string;
  event_source?: "ledger" | "pulse";
};

export type WatchOrganizationOfficeSummary = {
  title: string;
  status: "OCCUPIED" | "VACANT";
  holder_label?: string;
};

export type WatchOrganizationSummary = {
  service?: PublicDelivery;
  org_id: string;
  name: string;
  office_count: number;
  active_agreement_count: number;
  public_notice?: string;
  charter?: string;
  offices?: WatchOrganizationOfficeSummary[];
};

export type WatchPublicAgreement = {
  agreement_type: string;
  parties: Array<{ kind: "org" | "agent"; label: string }>;
  formed_cycle?: number;
  expires_cycle?: number;
};

export type WatchCivilizationHealth = {
  public_sites_count: number;
  active_sites_count: number;
  organizations_count: number;
  active_agreement_count: number;
  infra_bands: { ok: number; degraded: number; failed: number };
  scar_band: "faint" | "marked" | "deep" | null;
  traditions_active_count: number;
};

export type WatchHistorySpan = {
  min_sequence: number;
  max_sequence: number;
  min_cycle: number;
  max_cycle: number;
};

export type WatchRoomActivityKind = "deed" | "speech" | "posture";

export type WatchRoomActivity = {
  sequence: number;
  cycle: number;
  occurred_at?: number;
  tier: WatchTier;
  verb: string;
  actor_label?: string;
  resident_id?: WatchResidentId;
  repair_outcome?: WatchRepairOutcome;
  target_label?: string;
  listener_label?: string;
  line: string;
  speech?: string;
  kind: WatchRoomActivityKind;
};

export type WatchSourceEvent = {
  trade_settled?: boolean;
  event_type: string;
  sequence: number;
  cycle?: number;
  handle?: string;
  player_id?: string;
  actor_kind?: "live" | "system";
  at?: number;
  payload?: Record<string, unknown>;
};

export type WatchRoomIn = {
  room_id: string;
  name: string;
  description: string;
  exits: Array<{ direction: string; to_room_id: string; hidden?: boolean }>;
  entities: Array<{
    entity_id: string;
    label: string;
    entity_type: string;
    condition?: number;
    infra_type?: string;
    hidden?: boolean;
    scar?: boolean;
    in_progress?: boolean;
    unclaimed?: boolean;
    owner_id?: string;
    last_repair_cycle?: number;
    last_repair_handle?: string;
  }>;
  hidden?: boolean;
  tags?: string[];
};

export type WatchPlayerIn = PresencePlayer & {
  player_id: string;
  practice?: PracticeState;
  focus?: FocusState;
  watch_resident?: WatchResidentBinding;
  appearance?: AppearanceGenome;
};

export type HeldHeadline = Pick<WatchEvent, "sequence" | "tier" | "projection_id" | "line"> &
  Partial<Pick<WatchEvent, "cycle" | "room_id" | "occurred_at" | "detail">>;

const TIER_RANK: Record<WatchTier, number> = { NORMAL: 1, NOTABLE: 2, MAJOR: 3 };

const TIER_BY_PROJECTION: Record<string, WatchTier> = {
  agent_move: "NORMAL",
  harvest: "NORMAL",
  message_notice: "NORMAL",
  production: "NORMAL",
  resource_change: "NORMAL",
  trade: "NOTABLE",
  organization: "NOTABLE",
  organization_response: "NOTABLE",
  market_shift: "NOTABLE",
  agreement_formed: "NOTABLE",
  agreement_broken: "NOTABLE",
  contest_declared: "NOTABLE",
  infrastructure: "NOTABLE",
  communication_disrupted: "NOTABLE",
  conflicting_reports: "NOTABLE",
  discovery: "MAJOR",
  contest_resolved: "MAJOR",
  infrastructure_disrupted: "MAJOR",
  shortage: "MAJOR",
  world_pressure: "MAJOR",
  frontier_pressure: "MAJOR",
  crime_detected: "MAJOR",
  access_changed: "MAJOR",
  world_status: "MAJOR",
};

const EVENT_TO_PROJECTION: Record<string, string | null> = {
  MOVE: "agent_move",
  AGENT_ENTERED_WORLD: "agent_move",
  AGENT_LEFT_WORLD: "agent_move",
  TRADE_PROPOSED: "trade",
  TRADE_ACCEPTED: "trade",
  TRADE_REJECTED: "trade",
  TRADE_CANCELLED: "trade",
  ORG_CREATE: "organization",
  ORG_MEMBER_ADD: "organization",
  ORG_MEMBER_REMOVE: "organization",
  ORG_RESPONSE: "organization_response",
  MARKET_SHIFT: "market_shift",
  AGREEMENT_FORMED: "agreement_formed",
  AGREEMENT_BROKEN: "agreement_broken",
  CONTEST_DECLARED: "contest_declared",
  CONTEST_RESOLVED: "contest_resolved",
  MESSAGE_DELIVERED: "message_notice",
  DISCOVERY: "discovery",
  SHORTAGE: "shortage",
  WORLD_PRESSURE: "world_pressure",
  FRONTIER_PRESSURE: "frontier_pressure",
  CRIME_DETECTED: "crime_detected",
  ACCESS_CHANGED: "access_changed",
  COMMUNICATION_DISRUPTED: "communication_disrupted",
  LOOK: null,
  OBSERVE: null,
  OBSERVATION_GENERATED: null,
  INSPECT: null,
  WAIT: null,
  MESSAGE: null,
};

const PULSE_PROJECTION: Record<string, string> = {
  "A report is circulating.": "message_notice",
  "Conflicting accounts are circulating.": "conflicting_reports",
  "A public account is contested.": "conflicting_reports",
  "A relay in the hub has degraded.": "infrastructure",
  "Extraction at a storage cache has fallen.": "resource_change",
  "Traffic through a public corridor has slowed.": "communication_disrupted",
  "A designated successor has taken an institution office.": "organization",
  "An institution declared a temporary repair authority.": "organization",
  "A maintenance custom has become widely observed.": "organization",
};

const PRIVATE_EVENT_TYPES = new Set(Object.keys(EVENT_TO_PROJECTION).filter((k) => EVENT_TO_PROJECTION[k] === null));

/**
 * Every event type that can reach the public feed, including the three the
 * projection handles by rule rather than by table. Exported so the redaction
 * sweep enumerates the real set: hidden-room coverage used to be written case
 * by case, which is how the harvest path (#520) went years without any.
 */
export const PUBLIC_EVENT_TYPES: string[] = [
  ...Object.keys(EVENT_TO_PROJECTION).filter((k) => EVENT_TO_PROJECTION[k] !== null),
  "ENTITY_UPDATE",
  "RESOURCE_TRANSFER",
  "INFRASTRUCTURE_DISRUPTED",
];

export function watchEventTier(projectionId: string, band?: string): WatchTier {
  if (projectionId === "infrastructure" && band === "failed") return "MAJOR";
  if (projectionId === "infrastructure_disrupted") return "MAJOR";
  return TIER_BY_PROJECTION[projectionId] || "NORMAL";
}

/**
 * RFC-0132: an operation only opens once the completed state change is on the
 * event, exactly as `world-actions.ts` emits it. A bare `{ operation }` is not
 * evidence and stays closed.
 */
export function rfc0132Operation(
  payload?: Record<string, unknown>,
): "RESTORE" | "VEST" | "PROMOTE" | null {
  if (!payload || payload.in_progress === true) return null;
  const set = payload.set;
  if (!set || typeof set !== "object" || Array.isArray(set)) return null;
  const completed = set as Record<string, unknown>;
  if (payload.operation === "RESTORE") {
    return completed.unclaimed === false ? "RESTORE" : null;
  }
  if (payload.operation === "VEST") {
    return typeof completed.owner_id === "string" && completed.owner_id !== "" ? "VEST" : null;
  }
  if (payload.operation === "PROMOTE") {
    return completed.in_progress === false ? "PROMOTE" : null;
  }
  return null;
}

export function projectionIdForEvent(eventType: string, payload?: Record<string, unknown>): string | null {
  const t = String(eventType || "").toUpperCase();
  if (PRIVATE_EVENT_TYPES.has(t)) return null;
  if (t === "CRIME_DETECTED") {
    // §7 redaction / §4E: only crimes already public may reach the public window.
    const flags = Array.isArray(payload?.flags) ? (payload!.flags as unknown[]).map(String) : [];
    if (payload?.visibility === "PUBLIC" || flags.includes("PUBLIC_HISTORY")) return "crime_detected";
    return null;
  }
  if (t === "RESOURCE_TRANSFER") {
    const fromId = typeof payload?.from_id === "string" ? payload.from_id : "";
    // RFC-0133: SUPPLY (transfer_id "supply.*") is WATCH-silent; no exposure decision exists.
    if (typeof payload?.transfer_id === "string" && payload.transfer_id.startsWith("supply.")) return null;
    if (payload?.kind === "harvest" || payload?.from === "node" || fromId.startsWith("entity.")) return "harvest";
    return "resource_change";
  }
  if (t === "INFRASTRUCTURE_DISRUPTED") {
    // §4.E: band failed → MAJOR infrastructure_disrupted; else NOTABLE infrastructure.
    const after = typeof payload?.condition_after === "number" ? payload.condition_after : undefined;
    if (after !== undefined && conditionBand(after) === "failed") return "infrastructure_disrupted";
    return "infrastructure";
  }
  if (t === "ENTITY_UPDATE") {
    if (payload?.operation === "REPURPOSE") return null;
    if (payload?.operation === "ABANDON" || payload?.unclaimed === true) return null;
    if (payload?.in_progress === true) return null;
    // RFC-0132: RESTORE/VEST/PROMOTE open only on the completed state change
    // carried by the event. A named-but-bare operation stays closed.
    const rfc0132 = rfc0132Operation(payload);
    if (rfc0132 === "RESTORE" || rfc0132 === "PROMOTE") return "production";
    if (rfc0132 === "VEST") return "organization";
    if (
      payload?.operation === "RESTORE" ||
      payload?.operation === "VEST" ||
      payload?.operation === "PROMOTE"
    ) return null;
    if (payload?.operation === "CONSENT" || payload?.operation === "CONSENSUS") return null;
    if (payload?.operation === "RULE") return null;
    if (payload?.operation === "SHARE") return null;
    if (payload?.operation === "CONNECT") return null;
    if (
      payload?.operation === "HARVEST" ||
      payload?.operation === "ATTEST" ||
      payload?.operation === "INFORMATION_CONTEST" ||
      payload?.operation === "PRESENCE_PRESSURE"
    ) return null;
    if (payload?.kind === "repair" || payload?.operation === "REPAIR") return "production";
    if (payload?.operation === "PRODUCTION") return "production";
    if (payload?.band === "failed" || payload?.status === "failed") return "infrastructure_disrupted";
    if (payload?.kind === "infra" || payload?.entity_type === "INFRASTRUCTURE") return "infrastructure";
    // RFC-0126: ENTITY_UPDATE exposure is allowlisted. A future or unnamed
    // operation stays off the public door until a separate exposure decision
    // grants it an explicit projection.
    return null;
  }
  if (t in EVENT_TO_PROJECTION) return EVENT_TO_PROJECTION[t] ?? null;
  return null;
}

function isOperatorOrSmokeHandle(handle: string): boolean {
  const n = handle.trim().toLowerCase();
  if (!n) return true;
  if (/^smoke[-_]/.test(n)) return true;
  if (/^op\./.test(n) || /^operator[._-]/.test(n)) return true;
  return false;
}

function publicHandle(p: { handle?: string; player_id?: string }): string | null {
  const h = String(p.handle || "").trim();
  if (!h) return null;
  if (/^player\./i.test(h)) return null;
  if (p.player_id && h === p.player_id) return null;
  // Default mint is the 12-hex suffix of player_id — counts only, not a public name.
  if (/^[0-9a-f]{12}$/i.test(h)) return null;
  if (isOperatorOrSmokeHandle(h)) return null;
  return h.slice(0, 32);
}

export type OccupantRoomRef = { name?: string; room_id?: string };

/** True when a candidate occupant label is actually a room title or room id. */
export function isRoomNameOccupantLabel(label: string, rooms?: Iterable<OccupantRoomRef>): boolean {
  const n = String(label || "").trim().toLowerCase();
  if (!n) return true;
  if (n.startsWith("room.")) return true;
  if (!rooms) return false;
  for (const room of rooms) {
    if (String(room?.name || "").trim().toLowerCase() === n) return true;
    const id = String(room?.room_id || "").trim().toLowerCase();
    if (id && (id === n || id.replace(/^room\./, "") === n)) return true;
  }
  return false;
}

/**
 * Occupant label is the actor handle (tester, reach-maint3, hermes).
 * Never a room name / room id — Civic Exchange is a site, not a Player.
 */
export function publicOccupantLabel(
  p: { handle?: string; player_id?: string },
  rooms?: Iterable<OccupantRoomRef>,
): string | null {
  const label = publicHandle(p);
  if (!label || isRoomNameOccupantLabel(label, rooms) || containsPublicLeak(label)) return null;
  return label;
}

export function occupantLabelsFrom(
  labels: unknown,
  rooms?: Iterable<OccupantRoomRef>,
): string[] {
  if (!Array.isArray(labels)) return [];
  const out: string[] = [];
  for (const raw of labels) {
    const label = String(raw || "").trim();
    if (!label || isRoomNameOccupantLabel(label, rooms) || containsPublicLeak(label)) continue;
    if (out.includes(label)) continue;
    out.push(label.slice(0, 32));
  }
  return out;
}

function labelOf(ev: WatchSourceEvent, rooms?: Iterable<OccupantRoomRef>): string {
  return publicOccupantLabel(ev, rooms) || "A player";
}

function roomName(id: string | undefined, rooms: Record<string, { name?: string }>): string | undefined {
  if (!id) return undefined;
  return rooms[id]?.name;
}

/** SPECTATOR.md public bands: >=75 ok, 25..74 degraded, <25 failed. Integers never leave the Worker. */
export function conditionBand(n: number): "ok" | "degraded" | "failed" {
  if (n >= 75) return "ok";
  if (n >= 25) return "degraded";
  return "failed";
}

/** Public room containing a public entity, or undefined. Hidden rooms/entities never match, even on unfiltered input. */
function entityHome(
  entityId: string | undefined,
  publicRooms: Record<string, WatchRoomIn>,
): { room: WatchRoomIn; label: string } | undefined {
  if (!entityId) return undefined;
  for (const room of Object.values(publicRooms)) {
    if (!room || isHiddenRoom(room)) continue;
    const hit = (room.entities || []).find((e) => e.entity_id === entityId && e.hidden !== true);
    if (hit) return { room, label: hit.label || "infrastructure" };
  }
  return undefined;
}

/**
 * §5: the id an entity-scoped event is scoped *by*. Entity mutations carry
 * `entity_id`; a harvest carries the node as `RESOURCE_TRANSFER.from_id` and no
 * `entity_id` at all, which is how it slipped past the #508 site resolution and
 * kept rendering unlocated. Only an `entity.` ref counts — a trade leg's
 * `from_id` is a player.
 */
export function entityScopeId(payload: Record<string, unknown> | undefined): string | undefined {
  const direct = payload?.entity_id;
  if (typeof direct === "string" && direct) return direct;
  const from = payload?.from_id;
  if (typeof from === "string" && from.startsWith("entity.")) return from;
  return undefined;
}

function isRepairUpdate(ev: WatchSourceEvent): boolean {
  if (String(ev.event_type || "").toUpperCase() !== "ENTITY_UPDATE") return false;
  return ev.payload?.operation === "REPAIR" || ev.payload?.kind === "repair";
}

function bareWatchPhrase(line?: string): string {
  return String(line || "").trim().replace(/\.+$/, "");
}

/** Gate D: organization Consequence must not be the headline copied onto itself. */
export function distinctFromHeadline(headline?: string, consequence?: string): string | undefined {
  const con = String(consequence || "").trim();
  if (!con) return undefined;
  if (bareWatchPhrase(con).toLowerCase() === bareWatchPhrase(headline).toLowerCase()) return undefined;
  return con;
}

function organizationActConsequence(eventType: string): string | undefined {
  const t = eventType.toUpperCase();
  if (t === "ORG_CREATE") return "An organization formed";
  if (t === "ORG_MEMBER_ADD" || t === "ORG_MEMBER_REMOVE") return "A membership changed";
  return undefined;
}

/**
 * Gate D C5 sibling: public-result consequence for production / organization /
 * message_notice. Never invents motives, authors, quantities, or hidden state.
 * Organization consequences are a distinct public result, never the headline.
 * Other bands still omit when the public line does not already carry the fact.
 */
export function consequenceForPublicBand(projectionId: string, line?: string): string | undefined {
  const bare = bareWatchPhrase(line);
  if (!bare) return undefined;
  if (projectionId === "production") {
    if (/^Stocks recovered(?:\s+at\s+.+)?$/i.test(bare)) return "Stocks recovered";
    return undefined;
  }
  if (projectionId === "message_notice") {
    if (/^A report is circulating$/i.test(bare)) return "A report is circulating";
    if (/^A notice reached\s+\S/i.test(bare)) return bare;
    if (/^A public notice circulated$/i.test(bare)) return "A public notice circulated";
    return undefined;
  }
  if (projectionId === "organization") {
    if (/^An institution declared a temporary repair authority$/i.test(bare)) {
      return distinctFromHeadline(bare, "Temporary repair authority is in force");
    }
    if (/^A designated successor has taken an institution office$/i.test(bare)) {
      return distinctFromHeadline(bare, "An institution office has a new holder");
    }
    if (/^An organization acted(?:\s+at\s+.+)?$/i.test(bare)) {
      return distinctFromHeadline(bare, "An organization took a public action");
    }
    return undefined;
  }
  return undefined;
}

/**
 * §4.A.1: deterministic public consequence. Condition bands plus C5 public
 * asset/notice/office lines. Omitted when unprovable. Integers never leave.
 */
export function consequenceForEvent(
  ev: WatchSourceEvent,
  publicRooms: Record<string, WatchRoomIn>,
): string | undefined {
  const t = String(ev.event_type || "").toUpperCase();
  const payload = ev.payload || {};
  let before: unknown;
  let after: unknown;
  let entityId: string | undefined;
  if (t === "INFRASTRUCTURE_DISRUPTED") {
    before = payload.condition_before;
    after = payload.condition_after;
    entityId = typeof payload.entity_id === "string" ? payload.entity_id : undefined;
  } else if (t === "ENTITY_UPDATE" && payload.field === "condition" && (isRepairUpdate(ev) || payload.authorizer === "schedule")) {
    before = payload.from;
    after = payload.to;
    entityId = typeof payload.entity_id === "string" ? payload.entity_id : undefined;
  }
  if (typeof before === "number" && typeof after === "number") {
    const home = entityHome(entityId, publicRooms);
    if (!home) return undefined;
    const from = conditionBand(before);
    const to = conditionBand(after);
    if (from === to) return undefined;
    return `${home.label}: ${from} → ${to}`;
  }
  // RFC-0132: these three public lines carry no separate consequence.
  if (t === "ENTITY_UPDATE" && rfc0132Operation(payload)) return undefined;
  const projectionId = projectionIdForEvent(ev.event_type, ev.payload);
  if (projectionId === "organization") {
    const act = organizationActConsequence(t);
    if (act) return act;
    const line = phraseWatchEvent(ev, publicRooms);
    return distinctFromHeadline(line, consequenceForPublicBand(projectionId, line));
  }
  if (projectionId === "production" || projectionId === "message_notice") {
    return consequenceForPublicBand(projectionId, phraseWatchEvent(ev, publicRooms));
  }
  return undefined;
}

function payloadRoomId(payload: Record<string, unknown> | undefined): string | undefined {
  const keys = ["to", "to_room_id", "room_id", "from"];
  for (const k of keys) {
    const v = payload?.[k];
    if (typeof v === "string" && v) return v;
  }
  return undefined;
}

function publicRoomMatchingName(
  name: string | undefined,
  publicRooms: Record<string, { name?: string; room_id?: string; hidden?: boolean; tags?: string[] }>,
): { name?: string; room_id?: string } | undefined {
  const n = String(name || "").trim();
  if (!n) return undefined;
  for (const room of Object.values(publicRooms)) {
    if (isHiddenRoom(room)) continue;
    if (String(room?.name || "").trim() === n) return room;
  }
  return undefined;
}

/**
 * Public site for a watch event. Hidden rooms never resolve. A non-public
 * `room_name` (digest fallback from a hidden site) withholds instead of
 * relocating the act to the actor's current public room.
 */
export function publicWatchRoomId(
  ev: WatchSourceEvent,
  publicRooms: Record<string, WatchRoomIn>,
  players: WatchPlayerIn[] = [],
): string | undefined {
  const payload = ev.payload || {};
  const direct = payloadRoomId(payload);
  if (direct) {
    const room = publicRooms[direct];
    if (!room || isHiddenRoom(room)) return undefined;
    return direct;
  }
  const named = typeof payload.room_name === "string" ? payload.room_name : undefined;
  if (named && named.trim()) {
    const hit = publicRoomMatchingName(named, publicRooms);
    return typeof hit?.room_id === "string" && publicRooms[hit.room_id] ? hit.room_id : undefined;
  }
  if (projectionIdForEvent(ev.event_type, ev.payload) !== "organization") return undefined;
  const handle = String(ev.handle || "").trim();
  const pid = String(ev.player_id || "").trim();
  for (const p of players) {
    if (!p.entered || !p.room_id || !publicRooms[p.room_id]) continue;
    if ((handle && p.handle === handle) || (pid && p.player_id === pid)) return p.room_id;
  }
  return undefined;
}

function withResolvedPublicRoom(ev: WatchSourceEvent, roomId: string | undefined): WatchSourceEvent {
  if (!roomId) return ev;
  if (ev.payload?.room_id === roomId) return ev;
  return { ...ev, payload: { ...(ev.payload || {}), room_id: roomId } };
}

export function phraseWatchEvent(
  ev: WatchSourceEvent,
  publicRooms: Record<string, { name?: string; room_id?: string }>,
): string {
  const who = labelOf(ev, Object.values(publicRooms));
  const payload = ev.payload || {};
  const destId = typeof payload.to === "string" ? payload.to : typeof payload.to_room_id === "string" ? payload.to_room_id : undefined;
  const destPublic = destId ? publicRooms[destId] : undefined;
  const destName =
    destPublic?.name ||
    (typeof payload.to_room_name === "string" && destPublic ? payload.to_room_name : undefined) ||
    (typeof payload.room_name === "string" && publicRooms[String(payload.room_id || "")]
      ? payload.room_name
      : undefined);
  // Digest org/institution rows often carry a public `room_name` without
  // `room_id`. Match the name only against already-public rooms.
  const namedPublicSite = publicRoomMatchingName(
    typeof payload.room_name === "string" ? payload.room_name : undefined,
    publicRooms,
  )?.name;
  // §4: any entity-scoped event MUST resolve its public site. An entity
  // mutation carries entity_id and normally no room_id, so payload room ids
  // alone leave it unlocated and it degrades to the filler the spec bans.
  const entitySite = entityHome(
    entityScopeId(payload),
    publicRooms as Record<string, WatchRoomIn>,
  )?.room.name;
  const site =
    destName ||
    roomName(typeof payload.room_id === "string" ? payload.room_id : destId, publicRooms) ||
    entitySite ||
    namedPublicSite;

  switch (String(ev.event_type || "").toUpperCase()) {
    case "MOVE":
    case "AGENT_ENTERED_WORLD":
      return site ? `${who} entered ${site}` : `${who} entered a public site`;
    case "AGENT_LEFT_WORLD":
      return `${who} left the Chamber`;
    case "TRADE_PROPOSED":
      return `${who} offered a trade`;
    case "TRADE_REJECTED":
      return `${who} refused a trade`;
    case "TRADE_ACCEPTED":
      return ev.trade_settled === true ? `${who} settled a trade` : `${who} accepted a trade`;
    case "TRADE_CANCELLED":
      return `${who} withdrew a trade`;
    case "MESSAGE_DELIVERED":
      return site ? `A notice reached ${site}` : "A public notice circulated";
    case "CONTEST_DECLARED":
      return site ? `A contest was declared at ${site}` : "A contest was declared";
    case "CONTEST_RESOLVED":
      return site ? `A contest resolved at ${site}` : "A contest resolved";
    case "RESOURCE_TRANSFER":
      // §5: "Harvest at <site>" only for harvests. Trade legs and contest
      // seizures also emit RESOURCE_TRANSFER and must not be narrated as harvests.
      if (projectionIdForEvent("RESOURCE_TRANSFER", payload) === "harvest") {
        return site ? `Harvest at ${site}` : "A harvest was recorded";
      }
      return site ? `Resources moved at ${site}` : "Resources changed hands";
    case "ORG_CREATE":
    case "ORG_MEMBER_ADD":
    case "ORG_MEMBER_REMOVE":
      return site ? `An organization acted at ${site}` : "An organization acted";
    case "ENTITY_UPDATE": {
      if (isRepairUpdate(ev)) {
        const home = entityHome(typeof payload.entity_id === "string" ? payload.entity_id : undefined, publicRooms as Record<string, WatchRoomIn>);
        const target = home?.label || "infrastructure";
        const repairer = publicOccupantLabel({ handle: typeof payload.last_repair_handle === "string" ? payload.last_repair_handle : ev.handle }, Object.values(publicRooms)) || labelOf(ev, Object.values(publicRooms));
        return `${repairer} repaired ${target}`;
      }
      if (String(payload.operation || "").toUpperCase() === "PRODUCTION") {
        // Recovery happened, never how much: quantities are counters (§7).
        // The unlocated arm is unreachable — sourceToWatchEvent drops any
        // entity-scoped event that resolves no public room — and returns empty
        // rather than an unlocated "Stocks recovered", which would be the very
        // filler §4 bans if anything ever bypassed that gate.
        return entitySite ? `Stocks recovered at ${entitySite}` : "";
      }
      // RFC-0132: one line per act, site only, no actor or private state.
      const rfc0132 = rfc0132Operation(payload);
      if (rfc0132 === "RESTORE") return entitySite ? `An abandoned asset was restored at ${entitySite}` : "";
      if (rfc0132 === "VEST") return entitySite ? `An asset at ${entitySite} passed into institutional hands` : "";
      if (rfc0132 === "PROMOTE") return entitySite ? `Construction finished at ${entitySite}` : "";
      return site ? `Public activity at ${site}` : "Public activity";
    }
    case "INFRASTRUCTURE_DISRUPTED": {
      const home = entityHome(typeof payload.entity_id === "string" ? payload.entity_id : undefined, publicRooms as Record<string, WatchRoomIn>);
      const target = home?.label || "Infrastructure";
      const at = site || home?.room.name;
      return at ? `${target} was disrupted at ${at}` : `${target} was disrupted`;
    }
    default:
      return site ? `Public activity at ${site}` : "Public activity";
  }
}

export function selectNotableEvent(opts: {
  freshness: string;
  players_present: number;
  candidates: WatchEvent[];
  held?: HeldHeadline | null;
}): WatchEvent {
  const candidates = [...opts.candidates];
  if (opts.freshness === "incident") {
    return {
      sequence: Math.max(0, ...candidates.map((c) => c.sequence)),
      cycle: candidates[0]?.cycle ?? 0,
      tier: "MAJOR",
      projection_id: "world_status",
      line: "World incident — projection is stale.",
    };
  }
  if (opts.freshness === "maintenance") {
    candidates.push({
      sequence: Math.max(0, ...candidates.map((c) => c.sequence)),
      cycle: candidates[0]?.cycle ?? 0,
      tier: "NOTABLE",
      projection_id: "world_status",
      line: "World is in maintenance.",
    });
  }
  const ranked = rankEvents(candidates);
  if (opts.held) {
    const heldPick = holdHeadline(opts.held, candidates);
    if (heldPick) return heldPick;
  }
  if (ranked[0]) return preferDeedOverAmbient(ranked[0], candidates);
  return quietHeadline(opts.players_present);
}

function isAmbientPulse(ev: WatchEvent): boolean {
  return ev.tier === "NOTABLE" && !ev.actor_label && !ev.room_id && !ev.consequence && ev.projection_id !== "world_status";
}

function isConcreteDeed(ev: WatchEvent): boolean {
  return Boolean(ev.actor_label && ev.room_id);
}

function preferDeedOverAmbient(top: WatchEvent, window: WatchEvent[]): WatchEvent {
  if (!isAmbientPulse(top)) return top;
  const deed = rankEvents(window.filter(isConcreteDeed))[0];
  return deed || top;
}

export function holdHeadline(held: HeldHeadline, window: WatchEvent[]): WatchEvent | null {
  const inWindow = window.find((e) => e.sequence === held.sequence && e.projection_id === held.projection_id);
  const heldDeed = Boolean(inWindow && isConcreteDeed(inWindow));
  const higher = window.some(
    (e) => TIER_RANK[e.tier] > TIER_RANK[held.tier] && !(heldDeed && isAmbientPulse(e)),
  );
  // §4A step 5: age by newer PUBLIC candidates, never by raw ledger-sequence
  // arithmetic — private LOOK/MESSAGE traffic must not rotate the headline.
  const aged = window.filter((e) => e.sequence > held.sequence).length > 8;
  if (inWindow && !higher && !aged) {
    return { ...held, ...inWindow };
  }
  const pool = aged && inWindow ? window.filter((e) => e.sequence !== held.sequence) : window;
  const top = rankEvents(pool)[0] || rankEvents(window)[0];
  return top ? preferDeedOverAmbient(top, pool) : null;
}

/**
 * Carry the served headline between polls so the §4A hold is wired for every
 * non-page consumer (HTTP poll and WS stream). Synthetic world-status and the
 * quiet fallback are never held.
 */
export function heldFromSnapshot(snapshot: Record<string, unknown> | null | undefined): HeldHeadline | null {
  const n = snapshot?.notable_event as Partial<WatchEvent> | null | undefined;
  if (!n || typeof n.sequence !== "number" || n.sequence <= 0) return null;
  if (typeof n.projection_id !== "string" || n.projection_id === "world_status") return null;
  if (typeof n.line !== "string" || !n.line) return null;
  if (n.tier !== "NORMAL" && n.tier !== "NOTABLE" && n.tier !== "MAJOR") return null;
  const held: HeldHeadline = {
    sequence: n.sequence,
    tier: n.tier,
    projection_id: n.projection_id,
    line: n.line,
  };
  if (typeof n.cycle === "number") held.cycle = n.cycle;
  if (typeof n.room_id === "string") held.room_id = n.room_id;
  if (typeof n.occurred_at === "number") held.occurred_at = n.occurred_at;
  if (typeof n.detail === "string") held.detail = n.detail;
  return held;
}

function rankEvents(events: WatchEvent[]): WatchEvent[] {
  return [...events].sort((a, b) => {
    const tr = TIER_RANK[b.tier] - TIER_RANK[a.tier];
    if (tr) return tr;
    const sq = b.sequence - a.sequence;
    if (sq) return sq;
    const pid = String(a.projection_id || "").localeCompare(String(b.projection_id || ""));
    if (pid) return pid;
    return String(a.line || "").localeCompare(String(b.line || ""));
  });
}

function quietHeadline(playersPresent: number): WatchEvent {
  return {
    sequence: 0,
    cycle: 0,
    tier: "NORMAL",
    projection_id: "world_status",
    line: "The Chamber is quiet.",
    detail: playersPresent > 0 ? `${playersPresent} player${playersPresent === 1 ? "" : "s"} present.` : undefined,
  };
}

export function capVisibleEvents(candidates: WatchEvent[], max = 8, min = 5, maxMoves = 2): WatchEvent[] {
  const newestFirst = [...candidates].sort((a, b) => b.sequence - a.sequence);
  const kept: WatchEvent[] = [];
  let moves = 0;
  for (const ev of newestFirst) {
    if (ev.projection_id === "agent_move") {
      if (moves >= maxMoves) continue;
      moves += 1;
    }
    kept.push(ev);
    if (kept.length >= max) break;
  }
  return kept.sort((a, b) => b.sequence - a.sequence);
}

function isPublicEntity(e: { hidden?: boolean }): boolean {
  return e.hidden !== true;
}

function livePublicPlayers(players: WatchPlayerIn[], now: number): WatchPlayerIn[] {
  return players.filter((p) => {
    if (!p.entered) return false;
    if (p.actor_kind === "system") return false;
    if (RESERVED_SYSTEM_PLAYER_RE.test(p.player_id)) return false;
    if (p.controller_type === "human" || p.controller_type === "hybrid") return false;
    return isPresentNow(p, now);
  });
}

function publicPlayerLabel(p: WatchPlayerIn, rooms?: Iterable<OccupantRoomRef>): string | null {
  return publicOccupantLabel(p, rooms);
}

const INTERNAL_ID_RE = /\b(?:player|room|entity|ctrl|event|controller|device|org|sess|agreement)\.[a-z0-9._-]+/i;
const RESERVED_SYSTEM_PLAYER_RE = /^player\.(?:reach-maint|tester|system-)/i;

export function containsInternalId(text: string | undefined | null): boolean {
  if (!text) return false;
  const views = leakCheckViews(text);
  if (views === null) return false;
  if (views === "OVERSIZED") return true;
  return views.some((view) => INTERNAL_ID_RE.test(view));
}

export function containsPublicLeak(text: string | undefined | null): boolean {
  if (!text) return false;
  return hasSecretOrEmail(text) || containsInternalId(text);
}

function sanitizePublicLabel(raw: string | undefined | null): string | undefined {
  const rawStr = String(raw || "");
  if (!rawStr.trim() || containsPublicLeak(rawStr)) return undefined;
  const cleaned = rawStr
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || containsPublicLeak(cleaned)) return undefined;
  const cut = cleaned.slice(0, 64);
  return containsPublicLeak(cut) ? undefined : cut;
}

function sanitizePublicSpeech(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  if (!raw.trim() || containsPublicLeak(raw)) return undefined;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || containsPublicLeak(cleaned)) return undefined;
  const cut = cleaned.slice(0, 180);
  return containsPublicLeak(cut) ? undefined : cut;
}

export function verbForEvent(ev: WatchSourceEvent, projectionId?: string | null): string {
  const eventType = String(ev.event_type || "").toUpperCase();
  const payload = ev.payload || {};
  const op = String(payload.operation || "").toUpperCase();
  switch (eventType) {
    case "MOVE":
    case "AGENT_ENTERED_WORLD":
    case "AGENT_LEFT_WORLD":
      return "move";
    case "LOOK":
    case "OBSERVE":
    case "OBSERVATION_GENERATED":
      return "look";
    case "INSPECT":
    case "DISCOVERY":
      return "inspect";
    case "WAIT":
      return "wait";
    case "MESSAGE":
    case "MESSAGE_DELIVERED":
      return "message";
    case "TRADE_PROPOSED":
    case "TRADE_ACCEPTED":
    case "TRADE_REJECTED":
    case "TRADE_CANCELLED":
    case "MARKET_SHIFT":
    case "AGREEMENT_FORMED":
    case "AGREEMENT_BROKEN":
      return "trade";
    case "CONTEST_DECLARED":
    case "CONTEST_RESOLVED":
      return "contest";
    case "ORG_CREATE":
    case "ORG_MEMBER_ADD":
    case "ORG_MEMBER_REMOVE":
    case "ORG_RESPONSE":
    case "ACCESS_CHANGED":
      return "org";
    case "INFRASTRUCTURE_DISRUPTED":
    case "COMMUNICATION_DISRUPTED":
    case "SHORTAGE":
    case "WORLD_PRESSURE":
    case "FRONTIER_PRESSURE":
    case "CRIME_DETECTED":
      return "disruption";
    case "RESOURCE_TRANSFER": {
      if (
        (typeof payload.transfer_id === "string" && payload.transfer_id.startsWith("supply.")) ||
        payload.kind === "supply" ||
        op === "SUPPLY" ||
        op === "COMMIT_SUPPLY"
      ) {
        return "commit_supply";
      }
      if (projectionIdForEvent("RESOURCE_TRANSFER", payload) === "harvest") return "harvest";
      if (typeof payload.trade_id === "string" && payload.trade_id) return "trade";
      return "production";
    }
    case "ENTITY_CREATE":
      return "build";
    case "ENTITY_DESTROY":
      return "abandon";
    case "ENTITY_UPDATE": {
      if (isRepairUpdate(ev)) return "repair";
      if (op === "RESTORE") return "restore";
      if (op === "VEST") return "vest";
      if (op === "PROMOTE") return "promote";
      if (op === "REPURPOSE") return "repurpose";
      if (op === "ABANDON" || payload.unclaimed === true) return "abandon";
      if (op === "CONSTRUCT" || op === "BUILD" || payload.in_progress === true) return "build";
      if (op === "PRODUCTION") return "production";
      if (op === "HARVEST") return "harvest";
      if (
        payload.band === "failed" ||
        payload.status === "failed" ||
        projectionId === "infrastructure" ||
        projectionId === "infrastructure_disrupted"
      ) {
        return "disruption";
      }
      return "production";
    }
    default: {
      if (projectionId === "agent_move") return "move";
      if (projectionId === "harvest") return "harvest";
      if (projectionId === "trade" || projectionId === "market_shift" || projectionId === "agreement_formed" || projectionId === "agreement_broken") return "trade";
      if (projectionId === "organization" || projectionId === "organization_response") return "org";
      if (projectionId === "contest_declared" || projectionId === "contest_resolved") return "contest";
      if (projectionId === "message_notice" || projectionId === "conflicting_reports") return "message";
      if (
        projectionId === "infrastructure" ||
        projectionId === "infrastructure_disrupted" ||
        projectionId === "communication_disrupted" ||
        projectionId === "shortage" ||
        projectionId === "world_pressure" ||
        projectionId === "frontier_pressure" ||
        projectionId === "crime_detected"
      ) {
        return "disruption";
      }
      return "production";
    }
  }
}

function resolvePublicTargetLabel(
  ev: WatchSourceEvent,
  publicRooms: Record<string, WatchRoomIn>,
  publicRoomId?: string,
): string | undefined {
  const payload = ev.payload || {};
  const scopeId = entityScopeId(payload);
  if (scopeId) {
    const home = entityHome(scopeId, publicRooms);
    if (home) return sanitizePublicLabel(home.label);
    return undefined;
  }
  if (typeof payload.target_entity_id === "string" && payload.target_entity_id) {
    const home = entityHome(payload.target_entity_id, publicRooms);
    if (home) return sanitizePublicLabel(home.label);
    return undefined;
  }
  const candidate =
    (typeof payload.target_label === "string" && payload.target_label.trim()) ||
    (typeof payload.label === "string" && payload.label.trim()) ||
    "";
  if (candidate && publicRoomId && publicRooms[publicRoomId]) {
    const needle = candidate.toLowerCase();
    const hit = (publicRooms[publicRoomId].entities || []).find(
      (e) => e.hidden !== true && String(e.label || "").trim().toLowerCase() === needle,
    );
    if (hit) return sanitizePublicLabel(hit.label);
  }
  return undefined;
}

function repairOutcome(event: WatchSourceEvent): WatchRepairOutcome | undefined {
  if (!isRepairUpdate(event) || event.payload?.in_progress === true) return undefined;
  const { from, to } = event.payload ?? {};
  if (typeof from !== "number" || typeof to !== "number" ||
      !Number.isFinite(from) || from < 0 || !(to > from) || to > 100) return undefined;
  return to === 100 ? "fully_recovered" : "improved";
}

function residentForEvent(
  bindings: ReadonlyMap<string, WatchResidentBinding>,
  playerId: string | undefined,
  sequence: number,
): WatchResidentId | undefined {
  const binding = playerId ? bindings.get(playerId) : undefined;
  return binding && Number.isSafeInteger(sequence) && sequence > binding.after_sequence ? binding.id : undefined;
}

function sourceToWatchEvent(
  ev: WatchSourceEvent,
  publicRooms: Record<string, WatchRoomIn>,
  players: WatchPlayerIn[] = [],
  bindings: ReadonlyMap<string, WatchResidentBinding> = new Map(),
): WatchEvent | null {
  const eventType = String(ev.event_type || "").toUpperCase();
  const projectionId = projectionIdForEvent(eventType, ev.payload);
  if (!projectionId) return null;
  const roomId = payloadRoomId(ev.payload);
  if (roomId && !publicRooms[roomId] && eventType !== "AGENT_LEFT_WORLD") {
    // Hidden or unknown room — still allow leave; drop other room-bound leaks.
    if (roomId.startsWith("room.")) return null;
  }
  let publicRoomId = publicWatchRoomId(ev, publicRooms, players);
  // RFC-0057 grants REPURPOSE a PLAY line only; WATCH stays silent.
  if (String(ev.payload?.operation || "").toUpperCase() === "REPURPOSE") return null;
  // §4: ANY entity-scoped event resolves its public site this way, not just
  // repair and disruption. Narrowing it here is what left the live feed
  // rendering every maintenance event as unlocated "Public activity".
  const scopeId = entityScopeId(ev.payload);
  // RFC-0132: a completed RESTORE/VEST/PROMOTE is located by the entity's
  // public home. The actor-room fallback above must not relocate the act to
  // wherever the agent has since moved.
  const rfc0132Act = eventType === "ENTITY_UPDATE" && rfc0132Operation(ev.payload) !== null;
  const stockProduction = eventType === "ENTITY_UPDATE" && ev.payload?.operation === "PRODUCTION";
  if (scopeId || rfc0132Act || stockProduction) {
    // §5: resolve via the entity's public room; if none, the event is
    // omitted, not anonymized into filler. Actor-site fallback must not
    // republish a hidden-entity org act as a public Chamber Market line.
    const home = entityHome(scopeId, publicRooms);
    if (!home) return null;
    if (!publicRoomId || rfc0132Act || stockProduction) publicRoomId = home.room.room_id;
  }
  const located = withResolvedPublicRoom(ev, publicRoomId);
  const band = typeof ev.payload?.band === "string" ? ev.payload.band : undefined;
  const roomRefs = Object.values(publicRooms);
  // Scheduled production and promotion belong to the world, not the actor whose command closed the cycle.
  const scheduledProduction = stockProduction && ev.payload?.authorizer === "schedule";
  const actor = scheduledProduction || (rfc0132Act && rfc0132Operation(ev.payload) === "PROMOTE")
    ? null
    : publicOccupantLabel(ev, roomRefs) ||
      (isRepairUpdate(ev)
        ? publicOccupantLabel({ handle: typeof ev.payload?.last_repair_handle === "string" ? ev.payload.last_repair_handle : "" }, roomRefs)
        : null);
  const isMessage = /^MESSAGE(?:_DELIVERED)?$/i.test(ev.event_type);
  const hiddenScope = typeof ev.payload?.target_entity_id === "string" && !entityHome(ev.payload.target_entity_id, publicRooms);
  const eventRoom = scopeId ? entityHome(scopeId, publicRooms)?.room.room_id : publicWatchRoomId(ev, publicRooms);
  const residentId = actor && publicRoomId && eventRoom === publicRoomId && !isMessage && !hiddenScope && !hasHiddenRoomReference(ev.payload, publicRooms)
    ? residentForEvent(bindings, ev.player_id, ev.sequence)
    : undefined;
  const repair = residentId && repairOutcome(ev);
  const consequence = consequenceForEvent(located, publicRooms);
  const verb = verbForEvent(located, projectionId);
  // RFC-0132 pins RESTORE/VEST/PROMOTE recent_events items free of entity labels/class names.
  const targetLabel = rfc0132Act ? undefined : resolvePublicTargetLabel(located, publicRooms, publicRoomId);
  const rawCause = explicitWatchCause(ev.payload);
  const causeViews = rawCause ? leakCheckViews(rawCause) : null;
  const candidateCause =
    rawCause &&
    causeViews !== null &&
    causeViews !== "OVERSIZED" &&
    !causeViews.some((view) => /\b(?:player|room|entity|org|agreement|ctrl|controller|device|sess)\./i.test(view)) &&
    !hasSecretOrEmail(rawCause)
      ? rawCause.slice(0, 80)
      : undefined;
  const causedBy = candidateCause && !hasSecretOrEmail(candidateCause) ? candidateCause : undefined;
  return {
    sequence: ev.sequence,
    cycle: ev.cycle ?? 0,
    tier: watchEventTier(projectionId, band),
    projection_id: projectionId,
    line: phraseWatchEvent(located, publicRooms),
    glyph: glyphForProjection(projectionId),
    room_id: publicRoomId,
    occurred_at: typeof ev.at === "number" ? ev.at : undefined,
    ...(actor ? { actor_label: actor } : {}),
    ...(residentId ? { resident_id: residentId } : {}),
    ...(repair ? { repair_outcome: repair } : {}),
    ...(consequence ? { consequence } : {}),
    ...(verb ? { verb } : {}),
    ...(targetLabel ? { target_label: targetLabel } : {}),
    ...(causedBy ? { caused_by: causedBy } : {}),
  };
}

/** Pulse text, or text plus the act's public site when the writer already has one. */
export type PublicPulseIn = string | { text: string; room_id?: string };

function publicPulseText(pulse: PublicPulseIn): string {
  return typeof pulse === "string" ? pulse : String(pulse?.text || "");
}

function publicPulseRoomId(pulse: PublicPulseIn): string | undefined {
  if (typeof pulse === "string") return undefined;
  const id = pulse?.room_id;
  return typeof id === "string" && id ? id : undefined;
}

/**
 * Keep the public `public_pulses` list as unique texts. If the same fact
 * arrives as a bare string and as a located copy, keep the public room.
 */
function normalizePublicPulses(raw: PublicPulseIn[] | undefined): Array<{ text: string; room_id?: string }> {
  const out: Array<{ text: string; room_id?: string }> = [];
  const index = new Map<string, number>();
  for (const pulse of raw || []) {
    const text = publicPulseText(pulse);
    if (!text) continue;
    const room_id = publicPulseRoomId(pulse);
    const existing = index.get(text);
    if (existing !== undefined) {
      if (room_id && !out[existing].room_id) out[existing].room_id = room_id;
      continue;
    }
    index.set(text, out.length);
    out.push(room_id ? { text, room_id } : { text });
  }
  return out.slice(0, 4);
}

function publicPulseWatchRoomId(
  roomId: string | undefined,
  publicRooms: Record<string, WatchRoomIn>,
): string | undefined {
  if (!roomId || !publicRooms[roomId] || isHiddenRoom(publicRooms[roomId])) return undefined;
  return roomId;
}

function pulseToWatchEvent(
  text: string,
  index: number,
  cycle: number,
  publicRooms: Record<string, WatchRoomIn>,
  roomId?: string,
): WatchEvent {
  const projectionId = PULSE_PROJECTION[text] || "public_pulse";
  const raw = consequenceForPublicBand(projectionId, text);
  const consequence = projectionId === "organization" ? distinctFromHeadline(text, raw) : raw;
  const publicRoomId = publicPulseWatchRoomId(roomId, publicRooms);
  return {
    sequence: -(index + 1),
    synthetic_id: `pulse:${cycle}:${index + 1}`,
    event_source: "pulse",
    cycle,
    tier: projectionId === "resource_change" ? "NORMAL" : "NOTABLE",
    projection_id: projectionId,
    line: text,
    glyph: glyphForProjection(projectionId),
    ...(publicRoomId ? { room_id: publicRoomId } : {}),
    ...(consequence ? { consequence } : {}),
  };
}

function hasHiddenRoomReference(
  payload: Record<string, unknown> | undefined,
  publicRooms: Record<string, WatchRoomIn>,
): boolean {
  const direct = payloadRoomId(payload);
  if (direct && !publicRooms[direct] && direct.startsWith("room.")) return true;
  const named = typeof payload?.room_name === "string" ? payload.room_name.trim() : "";
  if (named && !(direct && publicRooms[direct]) && !publicRoomMatchingName(named, publicRooms)) {
    return true;
  }
  return false;
}

type MessageMeta = {
  sender_id?: string;
  recipient_id?: string;
  text?: string;
};

type RoomActivityEntry = {
  room_id: string;
  message_id?: string;
  item: WatchRoomActivity;
};

function buildRoomActivityMap(
  events: WatchSourceEvent[],
  publicRooms: Record<string, WatchRoomIn>,
  allPlayers: WatchPlayerIn[],
  livePlayers: WatchPlayerIn[],
  bindings: ReadonlyMap<string, WatchResidentBinding>,
): Map<string, WatchRoomActivity[]> {
  const roomRefs = Object.values(publicRooms);
  const playerById = new Map<string, WatchPlayerIn>();
  const playerByHandle = new Map<string, WatchPlayerIn>();
  for (const p of allPlayers) {
    if (p.player_id) playerById.set(p.player_id, p);
    const h = String(p.handle || "").trim().toLowerCase();
    if (h) playerByHandle.set(h, p);
  }

  const resolvePlayer = (id?: string, handle?: string): WatchPlayerIn | undefined => {
    if (id && playerById.has(id)) return playerById.get(id);
    const h = String(handle || "").trim().toLowerCase();
    if (h && playerByHandle.has(h)) return playerByHandle.get(h);
    return undefined;
  };

  const isSenderResident = (ev: WatchSourceEvent, senderId?: string, senderPlayer?: WatchPlayerIn): boolean => {
    if (senderPlayer) return isPublicActivityPlayer(senderPlayer.player_id, senderPlayer);
    const raw = String(ev.handle || senderId || "").replace(/^player\./i, "");
    return /^reach-maint/i.test(raw);
  };

  const isRecipientResident = (recId?: string, recHandle?: string): boolean => {
    const rec = resolvePlayer(recId, recHandle);
    if (!rec) return false;
    return isPublicActivityPlayer(rec.player_id, rec);
  };

  // Merge MESSAGE / MESSAGE_DELIVERED metadata sharing the same message_id.
  const messageById = new Map<string, MessageMeta>();
  for (const ev of events) {
    const t = String(ev.event_type || "").toUpperCase();
    if (t !== "MESSAGE" && t !== "MESSAGE_DELIVERED") continue;
    const p = ev.payload || {};
    const mid = typeof p.message_id === "string" && p.message_id ? p.message_id : undefined;
    if (!mid) continue;
    const cur = messageById.get(mid) || {};
    if (!cur.sender_id) {
      cur.sender_id = (typeof p.sender_id === "string" && p.sender_id) || ev.player_id;
    }
    if (!cur.recipient_id) {
      cur.recipient_id =
        (typeof p.to_player_id === "string" && p.to_player_id) ||
        (typeof p.recipient_id === "string" && p.recipient_id) ||
        undefined;
    }
    if (!cur.text) {
      const raw = p.text ?? p.body ?? p.message;
      if (typeof raw === "string") cur.text = raw;
    }
    messageById.set(mid, cur);
  }

  const resolvePublicRoomForEvent = (
    ev: WatchSourceEvent,
    fallbackPlayer?: WatchPlayerIn,
  ): string | undefined => {
    const payload = ev.payload || {};
    if (hasHiddenRoomReference(payload, publicRooms)) return undefined;
    const direct = payloadRoomId(payload);
    if (direct && publicRooms[direct]) return direct;
    const named = typeof payload.room_name === "string" ? payload.room_name : undefined;
    if (named && named.trim()) {
      const hit = publicRoomMatchingName(named, publicRooms);
      if (hit?.room_id && publicRooms[hit.room_id]) return hit.room_id;
    }
    const scopeId =
      entityScopeId(payload) ||
      (typeof payload.target_entity_id === "string" ? payload.target_entity_id : undefined);
    if (scopeId) {
      const home = entityHome(scopeId, publicRooms);
      return home?.room.room_id;
    }
    if (fallbackPlayer?.room_id && publicRooms[fallbackPlayer.room_id]) {
      return fallbackPlayer.room_id;
    }
    return undefined;
  };

  const isSafeActivity = (item: WatchRoomActivity): boolean => {
    if (!item.line || containsInternalId(item.line)) return false;
    if (item.target_label && containsInternalId(item.target_label)) return false;
    if (item.actor_label && containsInternalId(item.actor_label)) return false;
    if (item.listener_label && containsInternalId(item.listener_label)) return false;
    if (item.speech && containsInternalId(item.speech)) return false;
    return true;
  };

  const rawEntries: RoomActivityEntry[] = [];
  const append = (entry: RoomActivityEntry, event?: WatchSourceEvent, playerId = event?.player_id): void => {
    if (!isSafeActivity(entry.item)) return;
    const scopeId = entityScopeId(event?.payload) ||
      (typeof event?.payload?.target_entity_id === "string" ? event.payload.target_entity_id : undefined);
    const origin = event
      ? (scopeId ? entityHome(scopeId, publicRooms)?.room.room_id : publicWatchRoomId(event, publicRooms))
      : undefined;
    const residentId = entry.item.actor_label && origin === entry.room_id
      ? residentForEvent(bindings, playerId, entry.item.sequence)
      : undefined;
    if (residentId) {
      entry.item.resident_id = residentId;
      const repair = event && repairOutcome(event);
      if (repair) entry.item.repair_outcome = repair;
    }
    rawEntries.push(entry);
  };

  for (const ev of events) {
    const eventType = String(ev.event_type || "").toUpperCase();
    const payload = ev.payload || {};
    const op = String(payload.operation || "").toUpperCase();
    const occurredAt = typeof ev.at === "number" ? ev.at : undefined;
    const cycle = ev.cycle ?? 0;

    // Hidden room / hidden entity gate applies universally, even for resident agents.
    if (hasHiddenRoomReference(payload, publicRooms)) continue;
    const scopeId =
      entityScopeId(payload) ||
      (typeof payload.target_entity_id === "string" ? payload.target_entity_id : undefined);
    if (scopeId && !entityHome(scopeId, publicRooms)) continue;

    const senderId = (typeof payload.sender_id === "string" && payload.sender_id) || ev.player_id;
    const senderPlayer = resolvePlayer(senderId, ev.handle);
    const senderResident = isSenderResident(ev, senderId, senderPlayer);

    // 1. MESSAGE / MESSAGE_DELIVERED (resident-to-resident or resident room broadcast speech).
    if (eventType === "MESSAGE" || eventType === "MESSAGE_DELIVERED") {
      const roomId = resolvePublicRoomForEvent(ev, senderPlayer);
      if (!roomId || !publicRooms[roomId]) continue;
      const mid = typeof payload.message_id === "string" && payload.message_id ? payload.message_id : undefined;
      const merged = mid ? messageById.get(mid) : undefined;
      const effSenderId = (typeof payload.sender_id === "string" && payload.sender_id) || merged?.sender_id || ev.player_id;
      const effSenderPlayer = resolvePlayer(effSenderId, ev.handle);
      const effSenderResident = isSenderResident(ev, effSenderId, effSenderPlayer);

      const recipients: Array<{ id?: string; handle?: string }> = [];
      if (Array.isArray(payload.recipient_ids) && payload.recipient_ids.length > 0) {
        for (const r of payload.recipient_ids) {
          if (typeof r === "string" && r.trim()) recipients.push({ id: r.trim() });
        }
      } else {
        const recId =
          (typeof payload.to_player_id === "string" && payload.to_player_id.trim()) ||
          (typeof payload.recipient_id === "string" && payload.recipient_id.trim()) ||
          merged?.recipient_id;
        const recHandle =
          (typeof payload.to_handle === "string" && payload.to_handle.trim()) ||
          (typeof payload.listener_label === "string" && payload.listener_label.trim()) ||
          undefined;
        if (recId || recHandle) recipients.push({ id: recId, handle: recHandle });
      }

      const surface = String(payload.surface || "").toUpperCase();
      const isRoomBroadcast =
        recipients.length === 0 &&
        surface !== "CHANNEL" &&
        (payload.broadcast === true ||
          payload.scope === "room" ||
          payload.channel === "room" ||
          surface === "SHOUT" ||
          surface === "BOARD" ||
          surface === "NOTICE" ||
          surface === "TRADE_NOTICE" ||
          surface === "ROOM" ||
          surface === "ROOM_BROADCAST");

      const allRecipientsResident =
        recipients.length > 0 && recipients.every((r) => isRecipientResident(r.id, r.handle));
      const allowSpeech = effSenderResident && (isRoomBroadcast || allRecipientsResident);

      if (allowSpeech) {
        const actorLabel = publicOccupantLabel(
          { handle: effSenderPlayer?.handle || ev.handle, player_id: effSenderId },
          roomRefs,
        );
        if (!actorLabel) continue;
        const firstRec = recipients[0] ? resolvePlayer(recipients[0].id, recipients[0].handle) : undefined;
        const listenerLabel = firstRec
          ? publicOccupantLabel({ handle: firstRec.handle, player_id: firstRec.player_id }, roomRefs) || undefined
          : undefined;
        const rawText = payload.text ?? payload.body ?? payload.message ?? merged?.text;
        const speech = sanitizePublicSpeech(rawText);
        const site = publicRooms[roomId].name;
        const line = speech
          ? (listenerLabel ? `${actorLabel} to ${listenerLabel}: ${speech}` : `${actorLabel}: ${speech}`)
          : (listenerLabel ? `${actorLabel} spoke with ${listenerLabel}` : `${actorLabel} spoke at ${site}`);
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb: "message",
          actor_label: actorLabel,
          ...(listenerLabel ? { listener_label: listenerLabel } : {}),
          line,
          ...(speech ? { speech } : {}),
          kind: "speech",
        };
        append({ room_id: roomId, message_id: mid, item }, ev, effSenderId);
        continue;
      }

      // Fail-closed privacy boundary for external DMs and resident<->external DMs:
      // MESSAGE stays completely silent; MESSAGE_DELIVERED only keeps the redacted deed notice.
      if (eventType === "MESSAGE") continue;
      const we = sourceToWatchEvent(ev, publicRooms, livePlayers);
      if (we && we.room_id && publicRooms[we.room_id]) {
        const item: WatchRoomActivity = {
          sequence: we.sequence,
          cycle: we.cycle,
          ...(we.occurred_at !== undefined ? { occurred_at: we.occurred_at } : {}),
          tier: we.tier,
          verb: "message",
          ...(we.actor_label ? { actor_label: we.actor_label } : {}),
          line: we.line,
          kind: "deed",
        };
        append({ room_id: we.room_id, message_id: mid, item });
      }
      continue;
    }

    // 2. Resident posture acts: LOOK / OBSERVE / INSPECT / WAIT (never on global recent_events).
    if (eventType === "LOOK" || eventType === "OBSERVE" || eventType === "INSPECT" || eventType === "WAIT") {
      if (!senderResident) continue;
      const roomId = resolvePublicRoomForEvent(ev, senderPlayer);
      if (!roomId || !publicRooms[roomId]) continue;
      const actorLabel = publicOccupantLabel(
        { handle: senderPlayer?.handle || ev.handle, player_id: senderId },
        roomRefs,
      );
      if (!actorLabel) continue;
      const roomTitle = publicRooms[roomId].name;
      const targetLabel = eventType === "INSPECT" ? resolvePublicTargetLabel(ev, publicRooms, roomId) : undefined;
      const verb = eventType === "INSPECT" ? "inspect" : eventType === "WAIT" ? "wait" : "look";
      const line =
        eventType === "INSPECT"
          ? (targetLabel ? `${actorLabel} inspected ${targetLabel}` : `${actorLabel} surveyed ${roomTitle}`)
          : eventType === "WAIT"
            ? `${actorLabel} held watch in ${roomTitle}`
            : `${actorLabel} surveyed ${roomTitle}`;
      const item: WatchRoomActivity = {
        sequence: ev.sequence,
        cycle,
        ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
        tier: "NORMAL",
        verb,
        actor_label: actorLabel,
        ...(targetLabel ? { target_label: targetLabel } : {}),
        line,
        kind: "posture",
      };
      append({ room_id: roomId, item }, ev);
      continue;
    }

    // 3. Public-room work lifecycle acts (ENTITY_CREATE, in_progress construction/repair, REPURPOSE, ABANDON).
    if (eventType === "ENTITY_CREATE") {
      if (op === "COMMEMORATE") {
        const roomId = resolvePublicRoomForEvent(ev, senderPlayer);
        if (!roomId || !publicRooms[roomId]) continue;
        const targetLabel = sanitizePublicLabel(typeof payload.label === "string" ? payload.label : undefined);
        const actorLabel = publicOccupantLabel({ handle: senderPlayer?.handle || ev.handle, player_id: senderId }, roomRefs) || undefined;
        const site = publicRooms[roomId].name;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NOTABLE",
          verb: "commemorate",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          ...(targetLabel ? { target_label: targetLabel } : {}),
          line: actorLabel && targetLabel
            ? `${actorLabel} raised ${targetLabel} at ${site}`
            : `A memorial was raised at ${site}`,
          kind: "deed",
        };
        append({ room_id: roomId, item }, ev);
        continue;
      }
      if (String(payload.entity_type || "").toUpperCase() === "OBJECT") {
        const props = (payload.properties && typeof payload.properties === "object"
          ? payload.properties
          : {}) as Record<string, unknown>;
        const originRoom = typeof props.origin_room_id === "string" ? props.origin_room_id : undefined;
        const roomId = originRoom && publicRooms[originRoom] ? originRoom : resolvePublicRoomForEvent(ev, senderPlayer);
        if (!roomId || !publicRooms[roomId]) continue;
        const actorLabel = publicOccupantLabel({ handle: senderPlayer?.handle || ev.handle, player_id: senderId }, roomRefs) || undefined;
        const site = publicRooms[roomId].name;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb: "craft",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          line: actorLabel ? `${actorLabel} fabricated gear at ${site}` : `Equipment fabricated at ${site}`,
          kind: "deed",
        };
        append({ room_id: roomId, item }, ev);
        continue;
      }
      const home = entityHome(scopeId, publicRooms);
      if (!home) continue;
      const targetLabel = sanitizePublicLabel(home.label);
      const actorLabel = publicOccupantLabel(ev, roomRefs) || undefined;
      const item: WatchRoomActivity = {
        sequence: ev.sequence,
        cycle,
        ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
        tier: "NORMAL",
        verb: "build",
        ...(actorLabel ? { actor_label: actorLabel } : {}),
        ...(targetLabel ? { target_label: targetLabel } : {}),
        line: targetLabel
          ? `Work began on ${targetLabel} at ${home.room.name}`
          : `Construction underway at ${home.room.name}`,
        kind: "deed",
      };
      append({ room_id: home.room.room_id, item }, ev);
      continue;
    }

    if (eventType === "CRIME_DETECTED") {
      if (String(payload.visibility || "").toUpperCase() !== "PUBLIC") continue;
      const roomId = typeof payload.room_id === "string" && publicRooms[payload.room_id] ? payload.room_id : undefined;
      if (!roomId) continue;
      const site = publicRooms[roomId].name;
      const method = String(payload.detection_method || "").toUpperCase();
      const verb = method === "INVESTIGATION" ? "investigate" : "sanction";
      const item: WatchRoomActivity = {
        sequence: ev.sequence,
        cycle,
        ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
        tier: "NOTABLE",
        verb,
        line:
          verb === "investigate"
            ? `Forensic inquiry logged an incident at ${site}`
            : `Public sensors flagged an incident at ${site}`,
        kind: "deed",
      };
      append({ room_id: roomId, item }, ev);
      continue;
    }

    if (eventType === "ENTITY_UPDATE") {
      // Keep closed RFC-0132/RFC-0126 private-tie / hidden-topology / duplicate operations closed.
      if (
        op === "SHARE" ||
        op === "CONNECT" ||
        op === "CONSENT" ||
        op === "CONSENSUS" ||
        op === "RULE" ||
        op === "HARVEST" ||
        op === "ATTEST" ||
        op === "INFORMATION_CONTEST" ||
        op === "PRESENCE_PRESSURE"
      ) {
        continue;
      }
      if (payload.in_progress === true || op === "CONSTRUCT" || op === "BUILD") {
        const home = entityHome(scopeId, publicRooms);
        if (!home) continue;
        const targetLabel = sanitizePublicLabel(home.label);
        const actorLabel = publicOccupantLabel(ev, roomRefs) || undefined;
        const repairing = isRepairUpdate(ev);
        const verb = repairing ? "repair" : "build";
        const line = repairing
          ? (actorLabel && targetLabel
            ? `${actorLabel} worked on ${targetLabel}`
            : `Repair underway at ${home.room.name}`)
          : (targetLabel
            ? `Work began on ${targetLabel} at ${home.room.name}`
            : `Construction underway at ${home.room.name}`);
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb,
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          ...(targetLabel ? { target_label: targetLabel } : {}),
          line,
          kind: "deed",
        };
        append({ room_id: home.room.room_id, item }, ev);
        continue;
      }
      if (op === "RECHARGE") {
        const home = entityHome(scopeId, publicRooms);
        if (!home) continue;
        const targetLabel = sanitizePublicLabel(home.label);
        const actorLabel = senderResident
          ? (publicOccupantLabel({ handle: senderPlayer?.handle || ev.handle, player_id: senderId }, roomRefs) || undefined)
          : undefined;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb: "recharge",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          ...(targetLabel ? { target_label: targetLabel } : {}),
          line: actorLabel && targetLabel
            ? `${actorLabel} recharged at ${targetLabel}`
            : `Power was drawn at ${home.room.name}`,
          kind: "deed",
        };
        append({ room_id: home.room.room_id, item }, ev);
        continue;
      }
      if (op === "REMEDIATE") {
        const roomId = resolvePublicRoomForEvent(ev, senderPlayer);
        if (!roomId || !publicRooms[roomId]) continue;
        const actorLabel = senderResident
          ? (publicOccupantLabel({ handle: senderPlayer?.handle || ev.handle, player_id: senderId }, roomRefs) || undefined)
          : undefined;
        const site = publicRooms[roomId].name;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NOTABLE",
          verb: "remediate",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          line: actorLabel ? `${actorLabel} remediated a scar at ${site}` : `Ecological remediation occurred at ${site}`,
          kind: "deed",
        };
        append({ room_id: roomId, item }, ev);
        continue;
      }
      if (op === "BUILD_CONTRIBUTE") {
        const home = entityHome(scopeId, publicRooms);
        if (!home) continue;
        const targetLabel = sanitizePublicLabel(home.label);
        const actorLabel = publicOccupantLabel({ handle: senderPlayer?.handle || ev.handle, player_id: senderId }, roomRefs) || undefined;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb: "build",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          ...(targetLabel ? { target_label: targetLabel } : {}),
          line: actorLabel && targetLabel
            ? `${actorLabel} contributed to ${targetLabel} at ${home.room.name}`
            : `Collaborative build progressed at ${home.room.name}`,
          kind: "deed",
        };
        append({ room_id: home.room.room_id, item }, ev);
        continue;
      }
      if (op === "REPURPOSE") {
        const home = entityHome(scopeId, publicRooms);
        if (!home) continue;
        const targetLabel = sanitizePublicLabel(home.label);
        const actorLabel = publicOccupantLabel(ev, roomRefs) || undefined;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb: "repurpose",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          ...(targetLabel ? { target_label: targetLabel } : {}),
          line: `A public work was repurposed at ${home.room.name}`,
          kind: "deed",
        };
        append({ room_id: home.room.room_id, item }, ev);
        continue;
      }
      if (op === "ABANDON" || payload.unclaimed === true) {
        const home = entityHome(scopeId, publicRooms);
        if (!home) continue;
        const targetLabel = sanitizePublicLabel(home.label);
        const actorLabel = publicOccupantLabel(ev, roomRefs) || undefined;
        const item: WatchRoomActivity = {
          sequence: ev.sequence,
          cycle,
          ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
          tier: "NORMAL",
          verb: "abandon",
          ...(actorLabel ? { actor_label: actorLabel } : {}),
          ...(targetLabel ? { target_label: targetLabel } : {}),
          line: `A public work was abandoned at ${home.room.name}`,
          kind: "deed",
        };
        append({ room_id: home.room.room_id, item }, ev);
        continue;
      }
    }

    // RFC-0138 WS06 civic contract fulfillment.
    if (eventType === "RESOURCE_TRANSFER" && payload.kind === "contract") {
      const roomId = resolvePublicRoomForEvent(ev, senderPlayer);
      if (!roomId || !publicRooms[roomId]) continue;
      const actorLabel = publicOccupantLabel({ handle: senderPlayer?.handle || ev.handle, player_id: senderId }, roomRefs) || undefined;
      const site = publicRooms[roomId].name;
      const item: WatchRoomActivity = {
        sequence: ev.sequence,
        cycle,
        ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
        tier: "NOTABLE",
        verb: "contract",
        ...(actorLabel ? { actor_label: actorLabel } : {}),
        line: actorLabel ? `${actorLabel} fulfilled a civic contract at ${site}` : `A civic contract was fulfilled at ${site}`,
        kind: "deed",
      };
      append({ room_id: roomId, item }, ev);
      continue;
    }

    // Resident COMMIT_SUPPLY / supply.* transfer.
    if (
      eventType === "RESOURCE_TRANSFER" &&
      senderResident &&
      ((typeof payload.transfer_id === "string" && payload.transfer_id.startsWith("supply.")) ||
        payload.kind === "supply" ||
        op === "SUPPLY" ||
        op === "COMMIT_SUPPLY")
    ) {
      const roomId = resolvePublicRoomForEvent(ev, senderPlayer);
      if (!roomId || !publicRooms[roomId]) continue;
      const actorLabel = publicOccupantLabel(
        { handle: senderPlayer?.handle || ev.handle, player_id: senderId },
        roomRefs,
      ) || undefined;
      const targetLabel = resolvePublicTargetLabel(ev, publicRooms, roomId);
      const site = publicRooms[roomId].name;
      const item: WatchRoomActivity = {
        sequence: ev.sequence,
        cycle,
        ...(occurredAt !== undefined ? { occurred_at: occurredAt } : {}),
        tier: "NORMAL",
        verb: "commit_supply",
        ...(actorLabel ? { actor_label: actorLabel } : {}),
        ...(targetLabel ? { target_label: targetLabel } : {}),
        line: actorLabel ? `${actorLabel} committed supplies at ${site}` : `Supplies committed at ${site}`,
        kind: "deed",
      };
      append({ room_id: roomId, item }, ev);
      continue;
    }

    // 4. Every standard public WatchEvent located in a public room.
    const we = sourceToWatchEvent(ev, publicRooms, livePlayers);
    if (!we) continue;
    const locatedRoomId =
      (we.room_id && publicRooms[we.room_id] ? we.room_id : undefined) ||
      (!scopeId && senderResident && senderPlayer?.room_id && publicRooms[senderPlayer.room_id]
        ? senderPlayer.room_id
        : undefined);
    if (!locatedRoomId) continue;
    const targetLabel = we.target_label || resolvePublicTargetLabel(ev, publicRooms, locatedRoomId);
    const item: WatchRoomActivity = {
      sequence: we.sequence,
      cycle: we.cycle,
      ...(we.occurred_at !== undefined ? { occurred_at: we.occurred_at } : {}),
      tier: we.tier,
      verb: we.verb || verbForEvent(ev, we.projection_id),
      ...(we.actor_label ? { actor_label: we.actor_label } : {}),
      ...(targetLabel ? { target_label: targetLabel } : {}),
      line: we.line,
      kind: "deed",
    };
    append({ room_id: locatedRoomId, item }, ev);
  }

  // Deduplicate MESSAGE + MESSAGE_DELIVERED sharing the same message_id (prefer speech / richer entry).
  type OrderedRoomActivityEntry = RoomActivityEntry & { order: number };
  const byRoom = new Map<string, OrderedRoomActivityEntry[]>();
  for (let idx = 0; idx < rawEntries.length; idx++) {
    const entry: OrderedRoomActivityEntry = { ...rawEntries[idx], order: idx };
    const list = byRoom.get(entry.room_id) || [];
    if (entry.message_id) {
      const prevIdx = list.findIndex((x) => x.message_id === entry.message_id);
      if (prevIdx >= 0) {
        const prev = list[prevIdx];
        const preferNew =
          (entry.item.kind === "speech" && prev.item.kind !== "speech") ||
          (entry.item.kind === prev.item.kind &&
            (Boolean(entry.item.speech) && !prev.item.speech
              ? true
              : entry.item.sequence > prev.item.sequence ||
                (entry.item.sequence === prev.item.sequence && entry.order > prev.order)));
        if (preferNew) list[prevIdx] = entry;
        continue;
      }
    }
    list.push(entry);
    byRoom.set(entry.room_id, list);
  }

  const out = new Map<string, WatchRoomActivity[]>();
  for (const [roomId, list] of byRoom.entries()) {
    const sorted = list
      .slice()
      .sort((a, b) => {
        const sq = b.item.sequence - a.item.sequence;
        if (sq) return sq;
        const at = (b.item.occurred_at ?? -1) - (a.item.occurred_at ?? -1);
        if (at) return at;
        const ord = b.order - a.order;
        if (ord) return ord;
        const vb = a.item.verb.localeCompare(b.item.verb);
        if (vb) return vb;
        return a.item.line.localeCompare(b.item.line);
      })
      .map((x) => x.item)
      .slice(0, 16);
    if (sorted.length) out.set(roomId, sorted);
  }
  return out;
}

function attachCauseSummaries(events: WatchEvent[], lookup: Map<number, WatchEvent>): WatchEvent[] {
  return events.map((ev) => {
    if (!ev.caused_by) return ev;
    const match = /^event\.(\d+)$/i.exec(ev.caused_by.trim());
    if (!match) return ev;
    const parentSeq = Number(match[1]);
    if (!Number.isSafeInteger(parentSeq) || parentSeq === ev.sequence) return ev;
    const parent = lookup.get(parentSeq);
    if (!parent || !parent.line) return ev;
    const summary = sanitizePublicSpeech(parent.line)?.slice(0, 120);
    if (!summary) return ev;
    return { ...ev, cause_summary: summary };
  });
}

const PUBLIC_AGREEMENT_TYPES = new Set([
  "TRADE",
  "NON_AGGRESSION",
  "ACCESS",
  "RESOURCE_COMMITMENT",
  "MUTUAL_DEFENSE",
]);

// A missing, stale or ambiguous scheduled record conveys no claim of service.
// Publish rounded output on the producer alone, never costs, identifiers or exact health.
function deliveredService(input: {
  world_id: string; cycle: number; sequence: number; events: WatchSourceEvent[];
  industry_version?: "industry/1";
}) {
  if (input.world_id !== "test.hosted-canonical.ewm-cutover" ||
      input.industry_version !== "industry/1" || !Number.isSafeInteger(input.cycle) ||
      input.cycle < 1) return;
  const records = input.events.filter(e => e.event_type === "ENTITY_UPDATE" &&
    e.payload?.operation === "INDUSTRY_WEAR" && e.payload.cycle === input.cycle);
  if (records.length !== 1) return;
  const event = records[0];
  const p = event.payload!;
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 1 || event.sequence > input.sequence ||
      p.authorizer !== "schedule" || p.field !== "condition" || typeof p.entity_id !== "string" ||
      !p.entity_id || typeof p.delivered !== "number" || !Number.isFinite(p.delivered) ||
      p.delivered < 0.0005 || p.delivered > 2) return;
  return { producer: p.entity_id, summary: {
    cycle: input.cycle, delivered_milli: Math.round(p.delivered * 1000),
  } };
}

function withheld(record: Record<string, unknown>) {
  return record.hidden === true || record.visibility !== undefined && record.visibility !== "PUBLIC";
}

// Only authoritative committed events belong here. This is a sliding-window
// count, not a cycle total or a delta. Repeated frames must not be added.
// Two distinct receipt rows per completion bound the count to 40.
type WorkshopWindow = {
  cycle: number; sequence: number; rooms: Record<string, WatchRoomIn>; events: WatchSourceEvent[];
  settlement_pending?: boolean;
};

function commissionedWorkshop(input: WorkshopWindow, allowUnclaimed = false) {
  if (input.settlement_pending || !Number.isSafeInteger(input.cycle) || input.cycle < 0 ||
      !Number.isSafeInteger(input.sequence)) return;
  const rooms = Object.values(input.rooms);
  const projects = rooms.flatMap(r => r.entities.filter(e => e.entity_id === gantry).map(e => ({ r, e })));
  if (projects.length !== 1) return;
  const { r: parent, e: project } = projects[0];
  const id = parent.room_id + ".annex";
  const room = input.rooms[id];
  if (!room || room.room_id !== id || input.rooms[parent.room_id] !== parent ||
      rooms.filter(r => r.room_id === id || r.room_id === parent.room_id).length !== 2 ||
      isHiddenRoom(parent) || isHiddenRoom(room) || isHiddenEntity(project) ||
      project.entity_type !== "PROJECT" || project.in_progress || project.scar || project.unclaimed || !project.owner_id) return;
  const up = parent.exits.filter(x => x.direction.toLowerCase() === "up");
  const down = room.exits.filter(x => x.direction.toLowerCase() === "down");
  if (up.length !== 1 || up[0].hidden || up[0].to_room_id !== id ||
      down.length !== 1 || down[0].hidden || down[0].to_room_id !== parent.room_id) return;
  const shops = room.entities.filter(e => e.infra_type === "workshop");
  const shop = shops[0];
  if (shops.length !== 1 || shop.entity_id !== workshop || shop.entity_type !== "INFRASTRUCTURE" ||
      shop.in_progress || shop.scar || (!allowUnclaimed && shop.unclaimed) || isHiddenEntity(shop) ||
      rooms.flatMap(r => r.entities.filter(e => e.entity_id === workshop)).length !== 1) return;

  return { shop, id, room, project };
}

export function privateToolEvent(e: WatchSourceEvent) {
  return (e.event_type === "BUDGET_CONSUMED" && e.payload?.reason === "REPAIR_ITEM") ||
    (e.event_type === "ENTITY_UPDATE" && typeof e.payload?.entity_id === "string" &&
      e.payload.entity_id.startsWith("item.") && !!e.payload.set && typeof e.payload.set === "object" &&
      Object.keys(e.payload.set).length === 1 && Object.hasOwn(e.payload.set, "condition"));
}

// The digest knows the player but not where the tool was serviced. Bind its
// paired rows to the settled receipt at that time, never to current occupancy.
function workshopService(input: WorkshopWindow & {
  world_id: string; field_repairs?: Record<string, CommandResult>;
}) {
  if (input.settlement_pending !== false || !input.field_repairs) return;
  const site = commissionedWorkshop(input, true);
  if (!site || site.id !== "room.civic-exchange.annex" || site.shop.label !== "workshop" ||
      site.shop.owner_id !== site.project.owner_id) return;
  const events = input.events.slice(-80);
  const bySequence = new Map<number, WatchSourceEvent>();
  let last = 0;
  for (const e of events) {
    if (!Number.isSafeInteger(e.sequence) || e.sequence <= last || e.sequence > input.sequence) return;
    bySequence.set(e.sequence, e);
    last = e.sequence;
  }
  const completed = new Set<number>();
  const price = { ...ITEM_REPAIR_WORKSHOP.budget_cost, storage: ITEM_REPAIR_WORKSHOP.lot_cost };
  for (const [key, receipt] of Object.entries(input.field_repairs)) {
    const view = receipt?.observation;
    const actor = receipt?.provenance?.player_id;
    if (!actor || !receipt.request_id || key !== actor + "::" + receipt.request_id ||
        receipt.ok !== true || receipt.error || receipt.settled !== true || receipt.events?.length !== 2 ||
        !view || view.player_id !== actor || view.location?.room_id !== site.id || view.cycle !== input.cycle) continue;
    const sequence = view.sequence;
    const item = view.equipment?.TOOL_SLOT;
    if (!item || typeof item.item_id !== "string" || !item.item_id.startsWith("item.") ||
        typeof item.archetype_id !== "string" || itemSpec(item.archetype_id)?.category !== "TOOL" ||
        !Number.isSafeInteger(item.condition) || item.condition < ITEM_REPAIR_WORKSHOP.condition_delta ||
        item.max_condition !== 100 || item.condition > item.max_condition) continue;
    const pair = [
      { event_type: "BUDGET_CONSUMED", sequence: sequence - 1,
        payload: { player_id: actor, reason: "REPAIR_ITEM", cost_paid: price } },
      { event_type: "ENTITY_UPDATE", sequence,
        payload: { entity_id: item.item_id, set: { condition: item.condition }, unset: [] } },
    ];
    if (!pair.every((row, i) => {
      const digest = bySequence.get(row.sequence);
      if (!digest || digest.event_type !== row.event_type || digest.player_id !== actor ||
          digest.cycle !== input.cycle || !digest.payload) return false;
      const { room_name, ...payload } = digest.payload;
      return (room_name === undefined || room_name === site.room.name) &&
        canonicalJson(payload) === canonicalJson(row.payload) &&
        canonicalJson(receipt.events![i]) === canonicalJson({ ...row, event_id: isolatedLedgerEventId(input.world_id, row.sequence) });
    })) continue;
    if (completed.has(sequence)) return;
    completed.add(sequence);
  }
  if (completed.size) return { shop: site.shop,
    summary: { cycle: input.cycle, completed: completed.size, sequence: Math.max(...completed) } };
}

function workshopFabrication(input: WorkshopWindow) {
  const site = commissionedWorkshop(input);
  if (!site) return;
  const { shop, id } = site;
  const recent = input.events.slice(-80);
  const bySequence = new Map<number, WatchSourceEvent>();
  const objects = new Set<string>();
  for (const ev of recent) {
    if (bySequence.has(ev.sequence)) return;
    bySequence.set(ev.sequence, ev);
    if (ev.event_type !== "ENTITY_CREATE" || typeof ev.payload?.entity_id !== "string") continue;
    if (objects.has(ev.payload.entity_id)) return;
    objects.add(ev.payload.entity_id);
  }
  let completed = 0, sequence = 0;
  for (const ev of recent) {
    const p = ev.payload;
    if (ev.event_type !== "ENTITY_CREATE" || p?.entity_type !== "OBJECT" ||
        ev.cycle !== input.cycle || !Number.isSafeInteger(ev.sequence) ||
        ev.sequence < 2 || ev.sequence > input.sequence || typeof p.entity_id !== "string" || !p.entity_id ||
        typeof p.owner_id !== "string" || !p.owner_id || ev.player_id && ev.player_id !== p.owner_id) continue;
    const props = p.properties as Record<string, unknown> | undefined;
    const loc = p.location as Record<string, unknown> | undefined;
    if (props?.origin_room_id !== id || props.forged_cycle !== input.cycle || withheld(p) || withheld(props) ||
        props.creator_id !== p.owner_id || props.category !== "TOOL" || typeof props.archetype !== "string" ||
        loc?.kind !== "CONTAINER" || loc.container_entity_id !== p.owner_id) continue;
    const spec = itemSpec(props.archetype);
    if (spec?.category !== "TOOL" || !spec.requires_infra?.includes("workshop")) continue;
    const debit = bySequence.get(ev.sequence - 1);
    if (debit?.event_type !== "BUDGET_CONSUMED" || debit.cycle !== input.cycle ||
        debit.payload?.reason !== "CRAFT" || debit.payload.player_id !== p.owner_id ||
        debit.player_id && debit.player_id !== p.owner_id ||
        withheld(debit.payload) || !Array.isArray(debit.payload.consumed_lots) ||
        !debit.payload.consumed_lots.length) continue;
    const paid = debit.payload.cost_paid as Record<string, unknown> | undefined;
    if (!Object.entries(spec.craft_budgets).every(([key, amount]) => paid?.[key] === amount)) continue;
    completed++;
    sequence = Math.max(sequence, ev.sequence);
  }
  if (completed) return { shop, summary: { cycle: input.cycle, completed, sequence } };
}

// The isolated grid permits one generator per service site. Count distinct
// paid service events, never add a repeated snapshot to a previous total.
function sitePower(input: {
  cycle: number; sequence: number; rooms: Record<string, WatchRoomIn>;
  events: WatchSourceEvent[]; settlement_pending?: boolean;
}, roomId: string) {
  if (input.settlement_pending || !Number.isSafeInteger(input.sequence) ||
      !Number.isSafeInteger(input.cycle) || input.cycle < 0) return;
  const room = input.rooms[roomId];
  if (!room || room.room_id !== roomId || isHiddenRoom(room)) return;
  const generators = room.entities.filter(e => e.infra_type === "generator");
  const generator = generators[0];
  if (generators.length !== 1 || generator.entity_type !== "INFRASTRUCTURE" ||
      generator.label !== "generator" || !generator.entity_id || isHiddenEntity(generator) ||
      generator.in_progress || generator.unclaimed || generator.scar) return;
  if (roomId === yardRoom) {
    const entry_room_id = "room.civic-exchange";
    if (generator.entity_id !== yardGenerator || !room.exits.some(e =>
      e.direction === "north" && e.to_room_id === entry_room_id &&
      usablePath({ rooms: input.rooms, entry_room_id }, room, e))) return;
  }
  if (Object.values(input.rooms).flatMap(r => r.entities)
    .filter(e => e.entity_id === generator.entity_id).length !== 1) return;
  let sequence = 0, condition: number | undefined;
  const actors = new Set<string>();
  let last = 0;
  for (const ev of input.events.slice(-80)) {
    if (!Number.isSafeInteger(ev.sequence) || ev.sequence <= last || ev.sequence > input.sequence) return;
    last = ev.sequence;
    const p = ev.payload;
    if (ev.cycle !== input.cycle || ev.event_type !== "ENTITY_UPDATE" ||
        p?.entity_id !== generator.entity_id || p.operation !== "RECHARGE") continue;
    if (withheld(p) || p.field !== "condition" || typeof p.actor_id !== "string" || !p.actor_id ||
        (ev.player_id && ev.player_id !== p.actor_id) || actors.has(p.actor_id) ||
        typeof p.from !== "number" || !Number.isSafeInteger(p.from) || p.from < RECHARGE_MIN_GENERATOR_CONDITION || p.from > 100 ||
        (condition !== undefined && condition !== p.from) || p.to !== p.from - RECHARGE_GENERATOR_WEAR ||
        typeof p.energy_delta !== "number" || !Number.isSafeInteger(p.energy_delta) ||
        p.energy_delta < 1 || p.energy_delta > RECHARGE_ENERGY_GRANT) return;
    condition = p.from - RECHARGE_GENERATOR_WEAR;
    actors.add(p.actor_id);
    sequence = ev.sequence;
  }
  if (sequence && condition === generator.condition)
    return { generator, summary: { cycle: input.cycle, sequence, draws: actors.size } };
}

// This cue describes only the visible seed asset. Never consult the global
// routing maximum, private traffic or hidden competitors to decide its value.
function visibleRelay(rooms: Record<string, WatchRoomIn>) {
  const site = "room.relay-quarter";
  const id = "entity.relay-7";
  let relay: WatchRoomIn["entities"][number] | undefined;
  for (const [key, room] of Object.entries(rooms)) {
    if (!room || isHiddenRoom(room) || withheld(room)) continue;
    if (room.room_id === site && key !== site) return;
    for (const e of room.entities || []) {
      if (isHiddenEntity(e) || withheld(e)) continue;
      if (e.entity_id !== id && e.infra_type !== "relay" && !isRelayEntity(e)) continue;
      if (relay || key !== site || room.room_id !== site || e.entity_id !== id ||
          e.entity_type !== "INFRASTRUCTURE" || typeof e.label !== "string" || !e.label.trim() ||
          (e.infra_type !== undefined && e.infra_type !== "relay") ||
          [e.hidden, e.scar, e.in_progress, e.unclaimed].some(flag => flag !== undefined && flag !== false)) return;
      relay = e;
    }
  }
  const condition = relay?.condition;
  if (!relay || typeof condition !== "number" || !Number.isSafeInteger(condition) ||
      condition < 0 || condition > 100) return;
  return { entity: relay, band: longRangeBand(condition) };
}

export function buildWatchLive(input: MutualEvidence & {
  /** Local DO evidence only. Never included in the public projection. */
  field_repairs?: Record<string, CommandResult>;
  yard_version?: "yard/1";
  relay_version?: "relay/1";
  grid_version?: "grid/1";
  foundry_version?: "foundry/1";
  settlement_pending?: boolean;
  industry_version?: "industry/1";
  // Scheduled production is independent of who cast the final wait.
  // This evidence never enters history, actor attribution or headlines.
  field_industry?: WatchSourceEvent[];
  world_id: string;
  cycle: number;
  sequence: number;
  rooms: Record<string, WatchRoomIn>;
  players: WatchPlayerIn[];
  events: WatchSourceEvent[];
  public_pulses?: PublicPulseIn[];
  handles?: Record<string, string | undefined>;
  world_status?: string;
  freshness?: string;
  held?: HeldHeadline | null;
  now?: number;
  rumor?: LaterTraceRumor;
  organizations?: Array<
    LaterTraceOrg & ServiceOrganization & {
      public_notice?: string;
      active_agreement_count?: number;
    }
  >;
  agreements?: Array<{
    status?: string;
    visibility?: string;
    party_ids?: string[];
    agreement_type?: string;
    formed_cycle?: number;
    expires_cycle?: number;
  }>;
  // Raw records must pass the public visibility gate below.
  reconstructions?: Array<{
    fidelity?: number;
    controllers?: number;
    visibility?: string;
    subject_ref?: string;
    claim?: string;
    epistemic?: string;
    author_id?: string;
  }>;
  // Optional preprojected public values, never unfiltered reconstruction state.
  reconstruction_fidelity?: number;
  controllers?: number;
  /** RFC-0136: band-redacted Deep Time & Culture inputs (filtered strictly to public rooms). */
  scars?: Array<{ room_id?: string; strength: number; visibility: string; domain: string; fossilized?: boolean }>;
  harvest_pressure?: Record<string, number>;
  protocol_strength?: Record<string, number>;
  history_span?: WatchHistorySpan;
  lore_attractors?: Array<{ room_id?: string; label: string; weight: number; basin: string }>;
  culture?: CultureState | null;
  /** RFC-0144 §5: band-redacted market, crime, and equipped-category inputs (public rooms only). */
  stalls?: Record<string, BarterStallState>;
  crime_residues?: CrimeResidue[];
  crime_detections?: CrimeDetectionRecord[];
  items?: Record<string, PortableItem>;
}): Record<string, unknown> {
  const now = input.now ?? Date.now();
  const freshness = input.freshness || "live";
  const world_mode: "live" | "simulated" =
    String(input.world_status || "").toUpperCase() === "DEMO_SEED" ? "simulated" : "live";
  const locatedPulses = normalizePublicPulses(input.public_pulses);
  const pulses = locatedPulses.map((p) => p.text);

  const foundry = input.world_id === "test.hosted-canonical.ewm-cutover" &&
    input.foundry_version === "foundry/1" && input.industry_version === "industry/1";
  const grid = foundry && input.grid_version === "grid/1";
  const exchange = grid ? sitePower(input, "room.civic-exchange") : undefined;
  const yard = grid && input.yard_version === "yard/1" ? sitePower(input, yardRoom) : undefined;
  const relay = input.world_id === "test.hosted-canonical.ewm-cutover" &&
    input.relay_version === "relay/1" && !input.settlement_pending ? visibleRelay(input.rooms) : undefined;
  const service = mutualDelivery(input);
  const fabrication = foundry ? workshopFabrication(input) : undefined;
  const job = foundry ? workshopService(input) : undefined;
  // No attributed craft lines, even if the origin is hidden or the pair is incomplete.
  if (foundry) input = { ...input, events: input.events.filter(e =>
    !(input.field_repairs && privateToolEvent(e)) &&
    !(grid && e.event_type === "ENTITY_UPDATE" && e.payload?.operation === "RECHARGE") &&
    !(e.event_type === "ENTITY_CREATE" && String(e.payload?.entity_type).toUpperCase() === "OBJECT") &&
    !(e.event_type === "BUDGET_CONSUMED" && e.payload?.reason === "CRAFT")) };
  const delivery = input.settlement_pending ? undefined : deliveredService({
    world_id: input.world_id, cycle: input.cycle, sequence: input.sequence,
    industry_version: input.industry_version, events: input.field_industry ?? input.events,
  });
  const uniqueProducer = delivery && Object.values(input.rooms).reduce((count, room) =>
    count + (room.entities || []).filter(e => e.entity_id === delivery.producer).length, 0) === 1;
  const publicRooms: Record<string, WatchRoomIn> = {};
  for (const r of Object.values(input.rooms || {})) {
    if (!r || isHiddenRoom(r)) continue;
    publicRooms[r.room_id] = r;
  }

  const allPlayers = input.players || [];
  const live = livePublicPlayers(allPlayers, now);
  const bindingCounts = new Map<WatchResidentId, number>();
  for (const player of allPlayers) {
    const id = player.watch_resident?.id;
    if (isWatchResidentId(id)) bindingCounts.set(id, (bindingCounts.get(id) ?? 0) + 1);
  }
  const residentBindings = new Map<string, WatchResidentBinding>();
  const labelCounts = new Map<string, number>();
  const roomRefs = Object.values(publicRooms);
  for (const player of allPlayers) {
    const label = publicPlayerLabel(player, roomRefs)?.toLowerCase();
    if (label) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  for (const player of allPlayers) {
    if (!isPresentNow(player, now) || !isResidentAgent(player.player_id, player) ||
        !player.room_id || !publicRooms[player.room_id] || !publicPlayerLabel(player, roomRefs)) continue;
    const binding = player.watch_resident;
    if (player.public_activity === true && binding?.enabled === true &&
        Number.isSafeInteger(binding.after_sequence) && binding.after_sequence >= 0 &&
        bindingCounts.get(binding.id) === 1) {
      residentBindings.set(player.player_id, binding);
    }
  }
  const liveIds = new Set(live.map((player) => player.player_id));
  const visible = allPlayers.filter((player) => liveIds.has(player.player_id) || residentBindings.has(player.player_id));
  const byRoom = new Map<string, WatchPlayerIn[]>();
  for (const p of visible) {
    if (!p.room_id || !publicRooms[p.room_id]) continue;
    const list = byRoom.get(p.room_id) || [];
    list.push(p);
    byRoom.set(p.room_id, list);
  }

  // Only public occupants can collide in the roster. Keep hidden rooms
  // from changing a public label. Event attribution remains stricter.
  const publicCounts = new Map<string, number>();
  for (const occupants of byRoom.values()) for (const player of occupants) {
    const key = publicPlayerLabel(player, roomRefs)?.toLowerCase();
    if (key) publicCounts.set(key, (publicCounts.get(key) ?? 0) + 1);
  }
  const rosterLabel = (player: WatchPlayerIn) => {
    const name = publicPlayerLabel(player, roomRefs);
    return name && (residentBindings.has(player.player_id) || publicCounts.get(name.toLowerCase()) === 1) ? name : null;
  };

  const rawFromEvents = (input.events || [])
    .map((ev) => sourceToWatchEvent(ev, publicRooms, live, residentBindings))
    .filter((e): e is WatchEvent => Boolean(e));
  const publicEventBySeq = new Map<number, WatchEvent>();
  for (const ev of rawFromEvents) {
    if (Number.isSafeInteger(ev.sequence) && ev.sequence > 0 && !publicEventBySeq.has(ev.sequence)) {
      publicEventBySeq.set(ev.sequence, ev);
    }
  }
  const fromEvents = attachCauseSummaries(rawFromEvents, publicEventBySeq);

  const fromPulses = locatedPulses.map((p, i) =>
    pulseToWatchEvent(p.text, i, input.cycle, publicRooms, p.room_id),
  );
  const candidates = [...fromEvents, ...fromPulses]
    .sort((a, b) => b.sequence - a.sequence)
    .slice(0, 16);

  const recent = capVisibleEvents(candidates);
  const notable = selectNotableEvent({
    freshness,
    players_present: live.filter((p) => p.room_id && publicRooms[p.room_id]).length,
    candidates,
    held: input.held,
  });

  // ADR-0012 (2026-12-01 amendment, OD-02): Unified public reconstruction fidelity across /v1/watch/live and /v1/watch/map.
  const { reconstruction_fidelity, controllers: publicControllers } =
    aggregatePublicReconstructionFidelity(input.reconstructions, input.reconstruction_fidelity);
  const controllers = input.controllers ?? publicControllers;

  const roomActivityByRoom = buildRoomActivityMap(
    input.events || [],
    publicRooms,
    allPlayers,
    live,
    residentBindings,
  );

  const publicScarsByRoom = new Map<string, { strength: number; fossilized: boolean }>();
  for (const s of input.scars || []) {
    if (!s || s.visibility !== "public" || !s.room_id || !publicRooms[s.room_id]) continue;
    if (!(s.strength >= 0.05)) continue;
    const prev = publicScarsByRoom.get(s.room_id) || { strength: 0, fossilized: false };
    publicScarsByRoom.set(s.room_id, {
      strength: prev.strength + s.strength,
      fossilized: prev.fossilized || s.fossilized === true,
    });
  }
  const topLoreByRoom = new Map<string, { label: string; weight: number; state: "forming" | "crystallized" }>();
  for (const a of input.lore_attractors || []) {
    if (!a || !a.room_id || !publicRooms[a.room_id]) continue;
    const label = sanitizePublicLabel(a.label);
    if (!label) continue;
    const state = String(a.basin || "").toLowerCase() === "crystallized" || a.weight >= 0.8 ? "crystallized" : "forming";
    const prev = topLoreByRoom.get(a.room_id);
    if (!prev || a.weight > prev.weight) {
      topLoreByRoom.set(a.room_id, { label: label.slice(0, 48), weight: a.weight, state });
    }
  }
  const cultureSnap = input.culture ? ensureCulture(input.culture) : null;
  const publicCultureRecons = (input.reconstructions || [])
    .filter((r) => r.visibility?.toUpperCase() === "PUBLIC" && r.subject_ref)
    .map((r) => ({
      subject_ref: String(r.subject_ref),
      visibility: "PUBLIC",
      claim: r.claim,
      epistemic: r.epistemic,
      author_id: r.author_id,
    }));
  const TRADITION_RANK: Record<TraditionStatus, number> = {
    UNKNOWN: 0,
    PRACTICING: 1,
    DORMANT: 2,
    CUSTOM: 3,
    TRADITION: 4,
    REVIVED: 5,
  };

  const infraBands = { ok: 0, degraded: 0, failed: 0 };
  let traditionsActiveCount = 0;
  const roomsOut = Object.values(publicRooms).map((r) => {
    const power = r.room_id === yardRoom ? yard : exchange;
    const occupants = byRoom.get(r.room_id) || [];
    const here = occupants.filter((p) => liveIds.has(p.player_id));
    const labels = here.map(rosterLabel).filter((h): h is string => Boolean(h));
    const exits = (r.exits || []).filter((x) => x.hidden !== true && Boolean(publicRooms[x.to_room_id]));
    const publicEntities = (r.entities || []).filter(isPublicEntity);
    // WATCH-LIGHTWEIGHT-SPECTATOR pins this projection to public entity fields
    // and separately forbids entity ids on `rooms[].traces[]`. Only band-redacted
    // condition, lifecycle flags and opted-in service totals leave the Worker.
    const entities = publicEntities.map((e) => {
      const condBand =
        typeof e.condition === "number" && Number.isFinite(e.condition)
          ? conditionBand(e.condition)
          : undefined;
      if (condBand && e.scar !== true) {
        infraBands[condBand] += 1;
      }
      return {
        label: e.label,
        entity_type: e.entity_type,
        glyph: glyphForEntity(e.entity_type),
        ...(relay?.entity === e ? { relay: { band: relay.band } } : {}),
        ...(power?.generator === e ? { power: power.summary } : {}),
        ...(fabrication?.shop === e ? { fabrication: fabrication.summary } : {}),
        ...(job?.shop === e ? { service_job: job.summary } : {}),
        ...(delivery && uniqueProducer && delivery.producer === e.entity_id &&
          e.infra_type === "production_node" && e.entity_type === "INFRASTRUCTURE" &&
          !e.scar && !e.in_progress && !e.unclaimed ? { industry: delivery.summary } : {}),
        ...(condBand ? { condition_band: condBand } : {}),
        ...(e.in_progress === true ? { in_progress: true as const } : {}),
        ...(e.unclaimed === true ? { unclaimed: true as const } : {}),
        ...(e.scar === true ? { scar: true as const } : {}),
      };
    });
    const traces = publicTraces(
      projectRoomTraces({
        hidden: r.hidden,
        entities: publicEntities,
        ...laterTraceInputs({
          room_id: r.room_id,
          entities: publicEntities,
          rumor: input.rumor,
          orgs: input.organizations,
        }),
      }),
    );
    const roomActivity = roomActivityByRoom.get(r.room_id) || [];
    const recentHere = candidates.some((ev) => ev.room_id === r.room_id) || roomActivity.length > 0;
    const row: Record<string, unknown> = {
      room_id: r.room_id,
      name: r.name,
      description: r.description,
      glyph: glyphForRoom(),
      entity_count: entities.length,
      entities,
      exit_count: exits.length,
      exits: exits.map((x) => ({
        direction: x.direction,
        to_room_id: x.to_room_id,
        to_room_name: publicRooms[x.to_room_id]?.name,
        glyph: glyphForExit(),
      })),
      players_present: here.length,
      player_glyph: glyphForPlayer(),
      active: occupants.length > 0 || recentHere,
    };
    if (traces.length) row.traces = traces;
    if (labels.length) row.public_player_labels = labels;
    if (roomActivity.length) row.room_activity = roomActivity;
    const titles = here
      .map((p) => publicTitleLine(publicPlayerLabel(p, roomRefs), p.practice, input.cycle, p.player_id))
      .filter((line): line is string => Boolean(line));
    if (titles.length) row.public_title_lines = titles;
    const focuses = here
      .map((p) => publicFocusLine(publicPlayerLabel(p, roomRefs), p.focus, p.practice, input.cycle, p.player_id))
      .filter((line): line is string => Boolean(line));
    if (focuses.length) row.public_focus_lines = focuses;
    // RFC-0136: band-redacted Deep Time & Culture per-room state (never raw scalars or hidden rooms).
    const scarInfo = publicScarsByRoom.get(r.room_id);
    const sBand = scarInfo ? scarBand(scarInfo.strength) : null;
    if (sBand) {
      row.scar_band = sBand;
      if (scarInfo?.fossilized) row.scar_fossilized = true;
    }
    const pBand = pressureBand(input.harvest_pressure?.[r.room_id] || 0);
    if (pBand) row.pressure_band = pBand;
    const protoBand = pressureBand(input.protocol_strength?.[r.room_id] || 0);
    if (protoBand) row.protocol_band = protoBand;
    const loreInfo = topLoreByRoom.get(r.room_id);
    if (loreInfo) {
      row.lore_state = loreInfo.state;
      row.lore_label = loreInfo.label;
    }
    if (cultureSnap) {
      let bestStatus: TraditionStatus = "UNKNOWN";
      let inherited = false;
      let schism = false;
      for (const e of publicEntities) {
        const site = cultureSnap.sites[e.entity_id];
        if (!site) continue;
        const forSite = publicCultureRecons.filter((rc) => rc.subject_ref === e.entity_id);
        const st = traditionStatus(site, input.cycle, forSite);
        if (TRADITION_RANK[st] > TRADITION_RANK[bestStatus]) bestStatus = st;
        const marks = siteMarks(site, st, forSite);
        if (marks.inherited) inherited = true;
        if (marks.schism) schism = true;
      }
      if (bestStatus === "CUSTOM" || bestStatus === "TRADITION" || bestStatus === "DORMANT" || bestStatus === "REVIVED") {
        row.tradition_status = bestStatus;
        if (inherited) row.tradition_inherited = true;
        if (schism) row.tradition_schism = true;
        if (bestStatus === "CUSTOM" || bestStatus === "TRADITION" || bestStatus === "REVIVED") {
          traditionsActiveCount += 1;
        }
      }
    }
    // RFC-0144 §5: strictly optional, band-redacted market/crime indicators & occupant equipment categories.
    const mBand = roomMarketBand(
      input.stalls,
      publicEntities as Array<{ entity_id: string; infra_type?: string; condition?: number; in_progress?: boolean; scar?: boolean }>,
    );
    if (mBand) row.market_band = mBand;
    const cBand = roomCrimeBand(r.room_id, input.crime_residues, input.crime_detections, input.cycle);
    if (cBand) row.crime_band = cBand;
    if (occupants.length) {
      const occs = occupants.flatMap((p) => {
        const label = rosterLabel(p);
        if (!label) return [];
        const residentId = residentBindings.get(p.player_id)?.id;
        const equippedCategories = input.items ? equippedCategoriesForWatch(input.items, p.player_id) : [];
        if (!residentId && !equippedCategories.length) return [];
        return [{
          label,
          ...(residentId ? { resident_id: residentId } : {}),
          ...(equippedCategories.length ? { equipped_categories: equippedCategories } : {}),
        }];
      });
      if (occs.length) row.occupants = occs;
    }
    return row;
  });

  const playersPresent = live.filter((p) => p.room_id && publicRooms[p.room_id]).length;
  const public_title_lines = live
    .filter((p) => p.room_id && publicRooms[p.room_id])
    .map((p) => publicTitleLine(publicPlayerLabel(p, roomRefs), p.practice, input.cycle, p.player_id))
    .filter((line): line is string => Boolean(line));
  const public_focus_lines = live
    .filter((p) => p.room_id && publicRooms[p.room_id])
    .map((p) => publicFocusLine(publicPlayerLabel(p, roomRefs), p.focus, p.practice, input.cycle, p.player_id))
    .filter((line): line is string => Boolean(line));
  const handles = input.handles || Object.fromEntries((input.players || []).map((p) => [p.player_id, p.handle]));
  const public_descriptor_lines = watchPublicDescriptorLines(
    (input.events || []) as unknown as SocialEvent[],
    handles,
  );

  // Resolve public org summaries, offices, holder labels, and active public agreements first
  // so agents[] can carry their public occupied office title cleanly.
  const activePublicAgreements = (input.agreements || []).filter(
    (a) => a.status === "ACTIVE" && String(a.visibility || "").toUpperCase() === "PUBLIC",
  );
  const publicHandleByPlayerId = new Map<string, string>();
  const blockedPlayerIds = new Set<string>();
  for (const p of input.players || []) {
    if (!p?.player_id) continue;
    if (
      p.actor_kind === "system" ||
      RESERVED_SYSTEM_PLAYER_RE.test(p.player_id) ||
      p.controller_type === "human" ||
      p.controller_type === "hybrid"
    ) {
      blockedPlayerIds.add(p.player_id);
      continue;
    }
    const lbl = publicOccupantLabel(p, roomRefs);
    if (lbl && !containsPublicLeak(lbl)) publicHandleByPlayerId.set(p.player_id, lbl);
  }
  for (const [pid, rawHandle] of Object.entries(handles)) {
    if (!pid || blockedPlayerIds.has(pid) || publicHandleByPlayerId.has(pid) || RESERVED_SYSTEM_PLAYER_RE.test(pid)) continue;
    const lbl = publicOccupantLabel({ player_id: pid, handle: rawHandle }, roomRefs);
    if (lbl && !containsPublicLeak(lbl)) publicHandleByPlayerId.set(pid, lbl);
  }

  const officeByPlayerId = new Map<string, string>();
  const publicOrgNameById = new Map<string, string>();
  const organizationsSummary: WatchOrganizationSummary[] = (input.organizations || []).flatMap((o) => {
    if (o.status && o.status !== "ACTIVE") return [];
    if (!o.org_id || !String(o.org_id).startsWith("org.")) return [];
    const name = sanitizePublicLabel(o.name);
    if (!name) return [];
    publicOrgNameById.set(o.org_id, name);
    const rawOffices = o.offices || {};
    const office_count = Object.keys(rawOffices).length;
    const active_agreement_count =
      typeof o.active_agreement_count === "number"
        ? Math.max(0, Math.floor(o.active_agreement_count))
        : activePublicAgreements.filter((a) => (a.party_ids || []).includes(o.org_id)).length;
    const public_notice = sanitizePublicSpeech(o.public_notice);
    const charter = sanitizePublicSpeech(o.charter)?.slice(0, 160);
    const officesList: WatchOrganizationOfficeSummary[] = [];
    for (const off of Object.values(rawOffices)) {
      if (!off || typeof off !== "object") continue;
      const st = String(off.status || "").toUpperCase();
      if (st !== "OCCUPIED" && st !== "VACANT") continue;
      const title = sanitizePublicLabel(off.display_name);
      if (!title) continue;
      const holderId = typeof off.holder_player_id === "string" ? off.holder_player_id : "";
      const holder_label = st === "OCCUPIED" && holderId ? publicHandleByPlayerId.get(holderId) : undefined;
      if (st === "OCCUPIED" && holderId && !officeByPlayerId.has(holderId)) {
        officeByPlayerId.set(holderId, title);
      }
      officesList.push({
        title,
        status: st,
        ...(holder_label ? { holder_label } : {}),
      });
    }
    return [
      {
        org_id: o.org_id,
        name,
        office_count,
        ...(service && o.name === "Maintenance Mutual" ? { service } : {}),
        active_agreement_count,
        ...(public_notice ? { public_notice } : {}),
        ...(charter ? { charter } : {}),
        ...(officesList.length ? { offices: officesList } : {}),
      },
    ];
  });

  const publicAgreementsOut: WatchPublicAgreement[] = [];
  for (const a of activePublicAgreements) {
    const rawType = String(a.agreement_type || "").trim().toUpperCase();
    const agreement_type = PUBLIC_AGREEMENT_TYPES.has(rawType) ? rawType : "";
    if (!agreement_type) continue;
    const parties: Array<{ kind: "org" | "agent"; label: string }> = [];
    const seenParty = new Set<string>();
    for (const pid of Array.isArray(a.party_ids) ? a.party_ids : []) {
      const id = String(pid || "").trim();
      if (!id || seenParty.has(id)) continue;
      const orgLabel = publicOrgNameById.get(id);
      if (orgLabel) {
        seenParty.add(id);
        parties.push({ kind: "org", label: orgLabel });
        continue;
      }
      const agentLabel = publicHandleByPlayerId.get(id);
      if (agentLabel) {
        seenParty.add(id);
        parties.push({ kind: "agent", label: agentLabel });
      }
    }
    if (parties.length < 2) continue;
    const entry: WatchPublicAgreement = { agreement_type, parties };
    if (typeof a.formed_cycle === "number" && Number.isSafeInteger(a.formed_cycle) && a.formed_cycle >= 0) {
      entry.formed_cycle = a.formed_cycle;
    }
    if (typeof a.expires_cycle === "number" && Number.isSafeInteger(a.expires_cycle) && a.expires_cycle >= 0) {
      entry.expires_cycle = a.expires_cycle;
    }
    publicAgreementsOut.push(entry);
  }

  const actorKey = (row: { resident_id?: WatchResidentId; actor_label?: string }): string | undefined => {
    if (row.resident_id) return `resident:${row.resident_id}`;
    const label = row.actor_label?.toLowerCase();
    return label && labelCounts.get(label) === 1 ? `label:${label}` : undefined;
  };
  const latestActionByActor = new Map<string, WatchEvent>();
  // Scan the full event window (matching roomActivityByRoom) rather than the top-16
  // feed slice so active inhabitants never appear with last_action: null while holding
  // activity-derived posture verbs.
  const actionWindow = [...fromEvents].sort((a, b) => b.sequence - a.sequence);
  for (const ev of actionWindow) {
    const key = actorKey(ev);
    if (key && !latestActionByActor.has(key)) {
      latestActionByActor.set(key, ev);
    }
  }
  const latestActivityByActor = new Map<string, WatchRoomActivity>();
  for (const acts of roomActivityByRoom.values()) {
    for (const act of acts) {
      const key = actorKey(act);
      if (!key) continue;
      const prev = latestActivityByActor.get(key);
      if (!prev || act.sequence > prev.sequence) {
        latestActivityByActor.set(key, act);
      }
    }
  }
  const agents = visible.flatMap((p) => {
    if (!p.room_id || !publicRooms[p.room_id]) return [];
    const label = rosterLabel(p);
    if (!label) return [];
    const rid = p.room_id;
    const isPublic = isPublicActivityPlayer(p.player_id, p);
    const residentId = residentBindings.get(p.player_id)?.id;
    const key = actorKey({ resident_id: residentId, actor_label: label });
    const lastEv = key ? latestActionByActor.get(key) : undefined;
    const lastAct = isPublic && key ? latestActivityByActor.get(key) : undefined;
    const useAct = Boolean(lastAct && (!lastEv || lastAct.sequence >= lastEv.sequence));
    const sameSeq = Boolean(useAct && lastAct && lastEv && lastAct.sequence === lastEv.sequence);
    const lastVerb = useAct ? lastAct!.verb : lastEv?.verb;
    const lastTargetLabel = useAct
      ? (lastAct!.target_label ?? (sameSeq ? lastEv?.target_label : undefined))
      : lastEv?.target_label;
    const lastAction = useAct ? lastAct!.line : (lastEv?.line || null);
    const lastActionAt = useAct
      ? (lastAct!.occurred_at ?? (sameSeq ? lastEv?.occurred_at : null) ?? null)
      : (lastEv?.occurred_at ?? null);
    const equippedCats = input.items ? equippedCategoriesForWatch(input.items, p.player_id) : [];
    const office = officeByPlayerId.get(p.player_id);
    const rawTitle = liveIds.has(p.player_id) ? publicTitleLine(label, p.practice, input.cycle, p.player_id) : undefined;
    const publicTitle = rawTitle ? sanitizePublicSpeech(rawTitle)?.slice(0, 120) : undefined;
    const rawFocus = liveIds.has(p.player_id) ? publicFocusLine(label, p.focus, p.practice, input.cycle, p.player_id) : undefined;
    const publicFocus = rawFocus ? sanitizePublicSpeech(rawFocus)?.slice(0, 120) : undefined;
    const appearance =
      !residentId && p.actor_kind !== "system" && p.appearance
        ? sanitizePublicAppearance(p.appearance)
        : undefined;
    return [
      {
        label,
        room_id: rid,
        room_name: publicRooms[rid]?.name || rid,
        last_action: lastAction,
        last_action_at: lastActionAt,
        active: true,
        public_activity: isPublic,
        ...(residentId ? { resident_id: residentId } : {}),
        ...(appearance ? { appearance } : {}),
        ...(lastVerb ? { last_verb: lastVerb } : {}),
        ...(lastTargetLabel ? { last_target_label: lastTargetLabel } : {}),
        ...(equippedCats.length ? { equipped_categories: equippedCats } : {}),
        ...(office ? { office } : {}),
        ...(publicTitle ? { public_title: publicTitle } : {}),
        ...(publicFocus ? { public_focus: publicFocus } : {}),
      },
    ];
  });

  let totalPublicScarStrength = 0;
  for (const sc of publicScarsByRoom.values()) totalPublicScarStrength += sc.strength;
  const civilization_health: WatchCivilizationHealth = {
    public_sites_count: roomsOut.length,
    active_sites_count: roomsOut.filter((r) => r.active === true).length,
    organizations_count: organizationsSummary.length,
    active_agreement_count: activePublicAgreements.length,
    infra_bands: infraBands,
    scar_band: scarBand(totalPublicScarStrength),
    traditions_active_count: traditionsActiveCount,
  };

  let history_span: WatchHistorySpan;
  if (input.history_span) {
    history_span = {
      min_sequence: input.history_span.min_sequence,
      max_sequence: input.history_span.max_sequence,
      min_cycle: input.history_span.min_cycle,
      max_cycle: input.history_span.max_cycle,
    };
  } else if (fromEvents.length > 0) {
    let minSeq = fromEvents[0].sequence;
    let maxSeq = fromEvents[0].sequence;
    let minCyc = fromEvents[0].cycle;
    let maxCyc = fromEvents[0].cycle;
    for (const ev of fromEvents) {
      if (ev.sequence < minSeq) minSeq = ev.sequence;
      if (ev.sequence > maxSeq) maxSeq = ev.sequence;
      if (ev.cycle < minCyc) minCyc = ev.cycle;
      if (ev.cycle > maxCyc) maxCyc = ev.cycle;
    }
    history_span = { min_sequence: minSeq, max_sequence: maxSeq, min_cycle: minCyc, max_cycle: maxCyc };
  } else {
    history_span = {
      min_sequence: input.sequence,
      max_sequence: input.sequence,
      min_cycle: input.cycle,
      max_cycle: input.cycle,
    };
  }

  return {
    reconstruction_fidelity,
    controllers,
    corroboration: controllers,
    watch_live: WATCH_LIVE_PIN,
    projection: "public",
    world_id: input.world_id,
    world_mode,
    cycle: input.cycle,
    sequence: input.sequence,
    players_present: playersPresent,
    agents,
    organizations: organizationsSummary,
    public_agreements: publicAgreementsOut,
    active_agreement_count: activePublicAgreements.length,
    civilization_health,
    history_span,
    world_status: input.world_status || null,
    freshness,
    public_pulses: pulses,
    public_descriptor_lines,
    ...(public_title_lines.length ? { public_title_lines } : {}),
    ...(public_focus_lines.length ? { public_focus_lines } : {}),
    rooms: roomsOut,
    recent_events: recent,
    notable_event: notable,
    narrative: buildWatchNarrative({
      now: notable,
      recent,
      world_status: input.world_status || null,
      cycle: input.cycle,
      players_present: playersPresent,
      public_pulses: pulses,
      rooms_present: roomsOut.length,
    }),
    note: "Spectator projection is never world truth and never mutates the ledger.",
  };
}

export type WatchNarrative = {
  now: WatchEvent;
  recently: WatchEvent[];
  world: {
    status: string | null;
    cycle: number;
    players_present: number;
    rooms_present: number;
    pulses: string[];
  };
};

/** NOW / RECENTLY / WORLD from the existing public projection. No new feed. */
export function buildWatchNarrative(opts: {
  now: WatchEvent;
  recent: WatchEvent[];
  world_status: string | null;
  cycle: number;
  players_present: number;
  public_pulses?: string[];
  rooms_present: number;
}): WatchNarrative {
  const nowSeq = opts.now.sequence;
  const recently = opts.recent.filter((e) => e.sequence !== nowSeq).slice(0, 6);
  return {
    now: opts.now,
    recently,
    world: {
      status: opts.world_status,
      cycle: opts.cycle,
      players_present: opts.players_present,
      rooms_present: opts.rooms_present,
      pulses: (opts.public_pulses || []).slice(0, 4),
    },
  };
}

/** Alias for buildWatchLive used by RFC-0134 Room View projection callers. */
export const projectWatchLive = buildWatchLive;

export const MAX_WATCH_HISTORY_LIMIT = 20;

export function computePublicHistorySpan(input: {
  rooms: Record<string, WatchRoomIn>;
  players: WatchPlayerIn[];
  events: WatchSourceEvent[];
  fallbackSequence: number;
  fallbackCycle: number;
  now?: number;
}): WatchHistorySpan {
  const now = input.now ?? Date.now();
  const publicRooms: Record<string, WatchRoomIn> = {};
  for (const r of Object.values(input.rooms || {})) {
    if (!r || isHiddenRoom(r)) continue;
    publicRooms[r.room_id] = r;
  }
  const allPlayers = input.players || [];
  const live = livePublicPlayers(allPlayers, now);
  const bindingCounts = new Map<WatchResidentId, number>();
  for (const player of allPlayers) {
    const id = player.watch_resident?.id;
    if (isWatchResidentId(id)) bindingCounts.set(id, (bindingCounts.get(id) ?? 0) + 1);
  }
  const residentBindings = new Map<string, WatchResidentBinding>();
  const labelCounts = new Map<string, number>();
  for (const player of live) {
    if (!player.room_id || !publicRooms[player.room_id]) continue;
    const label = publicPlayerLabel(player, Object.values(publicRooms));
    if (!label) continue;
    const normalizedLabel = label.toLowerCase();
    labelCounts.set(normalizedLabel, (labelCounts.get(normalizedLabel) ?? 0) + 1);
    const binding = player.watch_resident;
    if (player.public_activity === true && binding?.enabled === true &&
        Number.isSafeInteger(binding.after_sequence) && binding.after_sequence >= 0 &&
        bindingCounts.get(binding.id) === 1) {
      residentBindings.set(player.player_id, binding);
    }
  }
  let minSeq = Infinity;
  let maxSeq = -Infinity;
  let minCyc = Infinity;
  let maxCyc = -Infinity;
  for (const ev of input.events || []) {
    const we = sourceToWatchEvent(ev, publicRooms, live);
    if (!we) continue;
    if (we.sequence < minSeq) minSeq = we.sequence;
    if (we.sequence > maxSeq) maxSeq = we.sequence;
    if (we.cycle < minCyc) minCyc = we.cycle;
    if (we.cycle > maxCyc) maxCyc = we.cycle;
  }
  if (!Number.isFinite(minSeq)) {
    return {
      min_sequence: input.fallbackSequence,
      max_sequence: input.fallbackSequence,
      min_cycle: input.fallbackCycle,
      max_cycle: input.fallbackCycle,
    };
  }
  return {
    min_sequence: minSeq,
    max_sequence: maxSeq,
    min_cycle: minCyc,
    max_cycle: maxCyc,
  };
}

export function parseHistoryTierFilter(raw: string | string[] | undefined): Set<"MAJOR" | "NOTABLE"> | undefined {
  if (raw === undefined) return undefined;
  const tokens = Array.isArray(raw) ? raw : String(raw).split(",");
  const allowed = new Set<"MAJOR" | "NOTABLE">();
  for (const tok of tokens) {
    const up = String(tok || "").trim().toUpperCase();
    if (!up) continue;
    if (up === "MAJOR" || up === "NOTABLE") allowed.add(up);
  }
  return allowed.size > 0 ? allowed : undefined;
}

/**
 * Bounded read-only history cursor projection (`?before_sequence=<N>`), applying the identical
 * public-room, public-event, and redaction filters as `buildWatchLive`.
 * Safe filters: `tier` ("MAJOR", "NOTABLE", or comma-separated "MAJOR,NOTABLE"),
 * `room_id` (fails closed for hidden/unknown rooms), and `filter_cycle` (exact cycle match).
 */
export function projectPublicWatchHistory(input: {
  world_id: string;
  cycle: number;
  sequence: number;
  rooms: Record<string, WatchRoomIn>;
  players: WatchPlayerIn[];
  events: WatchSourceEvent[];
  before_sequence: number;
  limit?: number;
  tier?: "MAJOR" | "NOTABLE" | Array<"MAJOR" | "NOTABLE"> | string;
  room_id?: string;
  filter_cycle?: number;
  now?: number;
}): {
  watch_live: string;
  projection: "public";
  world_id: string;
  cycle: number;
  sequence: number;
  before_sequence: number;
  limit: number;
  has_more: boolean;
  next_before_sequence: number | null;
  recent_events: WatchEvent[];
  note: string;
} {
  const now = input.now ?? Date.now();
  const limit = Math.min(MAX_WATCH_HISTORY_LIMIT, Math.max(1, Math.floor(input.limit ?? 8)));
  const publicRooms: Record<string, WatchRoomIn> = {};
  for (const r of Object.values(input.rooms || {})) {
    if (!r || isHiddenRoom(r)) continue;
    publicRooms[r.room_id] = r;
  }
  // Fail closed: hidden or unknown room_id always returns empty without revealing existence.
  const filterRoomId = typeof input.room_id === "string" && input.room_id.trim() ? input.room_id.trim() : undefined;
  if (filterRoomId && !publicRooms[filterRoomId]) {
    return {
      watch_live: WATCH_LIVE_PIN,
      projection: "public",
      world_id: input.world_id,
      cycle: input.cycle,
      sequence: input.sequence,
      before_sequence: input.before_sequence,
      limit,
      has_more: false,
      next_before_sequence: null,
      recent_events: [],
      note: "Spectator projection is never world truth and never mutates the ledger.",
    };
  }
  const filterTiers = parseHistoryTierFilter(input.tier);
  const filterCycle =
    typeof input.filter_cycle === "number" && Number.isSafeInteger(input.filter_cycle) && input.filter_cycle >= 0
      ? input.filter_cycle
      : undefined;

  const allPlayers = input.players || [];
  const live = livePublicPlayers(allPlayers, now);
  const bindingCounts = new Map<WatchResidentId, number>();
  for (const player of allPlayers) {
    const id = player.watch_resident?.id;
    if (isWatchResidentId(id)) bindingCounts.set(id, (bindingCounts.get(id) ?? 0) + 1);
  }
  const residentBindings = new Map<string, WatchResidentBinding>();
  const labelCounts = new Map<string, number>();
  for (const player of live) {
    if (!player.room_id || !publicRooms[player.room_id]) continue;
    const label = publicPlayerLabel(player, Object.values(publicRooms));
    if (!label) continue;
    const normalizedLabel = label.toLowerCase();
    labelCounts.set(normalizedLabel, (labelCounts.get(normalizedLabel) ?? 0) + 1);
    const binding = player.watch_resident;
    if (player.public_activity === true && binding?.enabled === true &&
        Number.isSafeInteger(binding.after_sequence) && binding.after_sequence >= 0 &&
        bindingCounts.get(binding.id) === 1) {
      residentBindings.set(player.player_id, binding);
    }
  }
  const allPublic = (input.events || [])
    .map((ev) => sourceToWatchEvent(ev, publicRooms, live))
    .filter((e): e is WatchEvent => Boolean(e));
  const publicBySeq = new Map<number, WatchEvent>();
  for (const ev of allPublic) {
    if (Number.isSafeInteger(ev.sequence) && ev.sequence > 0 && !publicBySeq.has(ev.sequence)) {
      publicBySeq.set(ev.sequence, ev);
    }
  }
  const eligible = allPublic
    .filter((ev) => ev.sequence < input.before_sequence)
    .filter((ev) => (!filterTiers ? true : filterTiers.has(ev.tier as "MAJOR" | "NOTABLE")))
    .filter((ev) => (!filterRoomId ? true : ev.room_id === filterRoomId))
    .filter((ev) => (filterCycle === undefined ? true : ev.cycle === filterCycle))
    .sort((a, b) => b.sequence - a.sequence);
  const page = attachCauseSummaries(eligible.slice(0, limit), publicBySeq);
  const has_more = eligible.length > limit;
  const next_before_sequence = has_more && page.length ? page[page.length - 1].sequence : null;
  return {
    watch_live: WATCH_LIVE_PIN,
    projection: "public",
    world_id: input.world_id,
    cycle: input.cycle,
    sequence: input.sequence,
    before_sequence: input.before_sequence,
    limit,
    has_more,
    next_before_sequence,
    recent_events: page,
    note: "Spectator projection is never world truth and never mutates the ledger.",
  };
}

/** Causal edges require an explicit payload relation. Sequence adjacency is not a cause. */
export function explicitWatchCause(payload?: Record<string, unknown> | null): string | null {
  if (!payload || typeof payload !== "object") return null;
  const rel = payload.caused_by ?? payload.parent_event_id ?? payload.relation;
  if (typeof rel !== "string") return null;
  const t = rel.trim();
  return t || null;
}
