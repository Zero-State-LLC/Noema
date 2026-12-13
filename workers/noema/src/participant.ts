// Local fixture only. The hosted gateway never issues this principal.
import type { CommandEnvelope, ObservationAffordance, PlayerPrincipal } from "./types";
import { infraClassOf, isHiddenEntity, isHiddenRoom } from "./construction";
import { carriedItemBulk, effectiveStorageCapacity, resolveCarriedItem } from "./items";
import { CHAMBER_MAP_ENTRY_ROOM_ID, CHAMBER_MAP_ROOM_IDS } from "./chamber-map-graph";
import { isPathDirection, usablePath } from "./paths";
import type { WorldRuntime } from "./world-actions";

const guest = {
  player_id: "player.Guest", agent_id: "agent.Guest", controller_id: "ctrl.Guest", session_id: "sess.Guest",
  controller_type: "human", authentication_context: "local-participant", protocol_version: "1",
  world_id: "test.hosted-canonical.ewm-cutover", provenance: "isolated_field_trial",
};
const scopes = ["noema.player.read", "noema.world.observe", "noema.action.submit"];

export function fieldClaim(w: WorldRuntime, p: PlayerPrincipal) {
  return p.authentication_context === guest.authentication_context || p.provenance === guest.provenance ||
    (w.participation_version !== undefined && (p.player_id === guest.player_id || p.controller_type !== "agent"));
}

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}

export function fieldParticipant(w: WorldRuntime, p: PlayerPrincipal) {
  const existing = w.players?.[guest.player_id];
  return w.world_id === guest.world_id && w.frontier_version === "annex/1" &&
    w.participation_version === "field/1" &&
    exact(p, [...Object.keys(guest), "scopes"]) && Object.entries(guest).every(([k, v]) => p[k] === v) &&
    Array.isArray(p.scopes) && p.scopes.length === scopes.length && scopes.every((s, i) => p.scopes[i] === s) &&
    (!existing || (existing.controller_type === "human" && existing.controlling_session_id === guest.session_id &&
      existing.lifecycle_status === "ACTIVE"));
}

// This is an additional capability on the isolated field principal only.
// Use retained trades to enforce one lifetime proposal, including cancellations.
function counterEnabled(w: WorldRuntime) {
  return w.counter_version === "counter/1" && w.grid_version === "grid/1" &&
    w.foundry_version === "foundry/1" && w.industry_version === "industry/1";
}

const travelRooms = new Set<string>([...CHAMBER_MAP_ROOM_IDS, CHAMBER_MAP_ENTRY_ROOM_ID + ".annex"]);

function ramblerEnabled(w: WorldRuntime) {
  return w.rambler_version === "rambler/1" && w.paths_version === "paths/1" &&
    counterEnabled(w) && w.entry_room_id === CHAMBER_MAP_ENTRY_ROOM_ID;
}

// Validate the current personal offer, never a client-supplied destination or price.
function travelOffer(w: WorldRuntime, a: ObservationAffordance) {
  const actor = w.players[guest.player_id];
  const room = w.rooms[actor.room_id];
  const cost = a.requires?.energy;
  if (!ramblerEnabled(w) || a.action !== "MOVE" || a.acting_for || a.office_id || !a.available ||
      !isPathDirection(a.target_id) || (actor.disabled_until_cycle ?? 0) > w.cycle ||
      !Number.isSafeInteger(actor.budgets.energy) || (cost !== 1 && cost !== 2) || actor.budgets.energy - cost < 12 ||
      !room || room.room_id !== actor.room_id || !travelRooms.has(actor.room_id)) return false;
  const origin = w.rooms[w.entry_room_id];
  const up = origin?.exits.find(e => e.direction === "up" && e.to_room_id === w.entry_room_id + ".annex");
  if (!up || origin.room_id !== w.entry_room_id || !usablePath(w, origin, up)) return false;
  return room.exits.some(e => e.direction === a.target_id && travelRooms.has(e.to_room_id) && usablePath(w, room, e));
}

function commonsEnabled(w: WorldRuntime) {
  return w.commons_version === "commons/1" && ramblerEnabled(w);
}

// The shared action quote controls condition, cap and cooldown. Narrow it to
// personal grid service, never a carried-cell recharge or an ownership action.
function commonsOffer(w: WorldRuntime, a: ObservationAffordance) {
  const actor = w.players[guest.player_id];
  const room = w.rooms[w.entry_room_id];
  if (!commonsEnabled(w) || w.annex?.phase !== "open" || w.annex.parent_room_id !== w.entry_room_id ||
      actor.room_id !== w.entry_room_id || room?.room_id !== actor.room_id || isHiddenRoom(room) ||
      (actor.disabled_until_cycle ?? 0) > w.cycle || !Number.isSafeInteger(actor.budgets.energy) ||
      actor.budgets.energy < 0 || a.action !== "RECHARGE" || a.item_id || a.acting_for || a.office_id) return false;
  const machines = room.entities.filter(e => infraClassOf(e) === "generator");
  const g = machines[0];
  if (machines.length !== 1 || g.infra_type !== "generator" || g.label !== "generator" ||
      !g.owner_id || g.owner_id !== g.creator_id || g.steward_id !== g.owner_id ||
      w.players[g.owner_id]?.controller_type !== "agent" || isHiddenEntity(g) ||
      g.entity_id !== a.target_id || !/^entity\.generator\.[0-9a-f]{8}$/.test(g.entity_id)) return false;
  // The general executor also supports lookup by label. Reject ambiguous matches.
  const cell = resolveCarriedItem(w.items, guest.player_id, g.entity_id);
  return !(cell.ok && cell.item.archetype === "depleted_cell") &&
    !room.entities.some(e => e.label.toLowerCase() === g.entity_id) &&
    Object.values(w.rooms).flatMap(r => r.entities).filter(e => e.entity_id.toLowerCase() === g.entity_id).length === 1;
}

export function counterOpen(w: WorldRuntime) {
  return Object.values(w.trades || {}).some(t => t.proposer_id === guest.player_id && t.status === "OPEN");
}

function terms(a: Record<string, unknown>) {
  return exact(a.offered, ["energy"]) && a.offered.energy === 1 &&
    exact(a.requested, ["storage"]) && a.requested.storage === 3;
}

function counterOffer(w: WorldRuntime, a: ObservationAffordance, name?: string) {
  const id = a.target_id;
  if (!counterEnabled(w) || !id) return false;
  if (a.action === "TRADE_CANCEL") {
    const t = w.trades[id];
    // Cancellation must survive expiry, depleted budgets and seller departure.
    return t?.status === "OPEN" && t.trade_id === id && t.proposer_id === guest.player_id &&
      !t.acting_for && !t.office_id && terms(t) && exact(t.reserved, ["energy"]) && t.reserved.energy === 1;
  }
  if (a.action !== "TRADE" || !name || a.target_label !== name || id === guest.player_id ||
      !/^player\.[A-Za-z0-9_.-]{1,121}$/.test(id) || a.requires?.compute !== 1 ||
      Object.values(w.trades).some(t => t.proposer_id === guest.player_id)) return false;
  const buyer = w.players[guest.player_id];
  const seller = w.players[id];
  const room = w.rooms[w.entry_room_id];
  if (w.entry_room_id !== "room.civic-exchange" || room?.room_id !== w.entry_room_id || isHiddenRoom(room) ||
      !seller?.entered || seller.lifecycle_status !== "ACTIVE" || seller.controller_type !== "agent" ||
      seller.actor_kind !== "live" || seller.room_id !== room.room_id || buyer.room_id !== room.room_id ||
      (seller.disabled_until_cycle ?? 0) > w.cycle || (buyer.disabled_until_cycle ?? 0) > w.cycle) return false;
  const generators = room.entities.filter(e => infraClassOf(e) === "generator");
  const g = generators[0];
  if (generators.length !== 1 || !g.entity_id || g.unclaimed !== true || g.in_progress || g.scar ||
      isHiddenEntity(g) || Object.values(w.rooms).some(r =>
        r.entities.some(e => e !== g && e.entity_id === g.entity_id))) return false;
  const { energy, compute, storage } = buyer.budgets;
  return Number.isSafeInteger(energy) && energy >= 13 && energy <= 75 &&
    Number.isSafeInteger(compute) && compute >= 1 && Number.isSafeInteger(storage) && storage >= 3 &&
    !buyer.material_lots?.length &&
    storage + carriedItemBulk(w.items, guest.player_id) === effectiveStorageCapacity(w.items, guest.player_id);
}

export function counterDetails(w: WorldRuntime, a: ObservationAffordance) {
  if (a.action === "TRADE_CANCEL") return { phase: "cancel" };
  return {
    phase: "propose", offered: { energy: 1 }, requested: { storage: 3 }, expires_cycle: w.cycle + 3,
    label: `Offer 1 energy for 3 cargo from ${a.target_label}`,
    cmd: `trade ${a.target_label} offer=energy:1 want=storage:3`,
  };
}

// Check syntax before replay. Current availability applies to new actions only.
export function fieldCommand(w: WorldRuntime, e: CommandEnvelope, gantry: string) {
  if (!exact(e, ["request_id", "command"]) && !exact(e, ["request_id", "command", "arguments"])) return false;
  if (typeof e.request_id !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(e.request_id)) return false;
  const a = e.arguments;
  switch (e.command) {
    case "TRADE":
      if (!counterEnabled(w)) return false;
      if (a?.phase === "cancel") return exact(a, ["phase", "trade_id"]) &&
        typeof a.trade_id === "string" && /^trade\.[0-9]+$/.test(a.trade_id);
      return exact(a, ["phase", "counterparty_id", "offered", "requested", "expires_cycle"]) &&
        a.phase === "propose" && typeof a.counterparty_id === "string" && terms(a) &&
        Number.isSafeInteger(a.expires_cycle);
    case "ENTER_WORLD":
    case "LEAVE_WORLD":
    case "WAIT":
      return !Object.hasOwn(e, "arguments") || exact(a, []);
    case "MOVE":
      return exact(a, ["direction"]) && (w.rambler_version === undefined
        ? a.direction === "up" || a.direction === "down"
        : ramblerEnabled(w) && isPathDirection(a.direction));
    case "BUILD":
      return exact(a, ["operation", "entity_id"]) && a.operation === "BUILD_CONTRIBUTE" && a.entity_id === gantry;
    case "COMMIT":
      if (a?.operation === "RECHARGE") return commonsEnabled(w) && exact(a, ["operation", "entity_id"]) &&
        typeof a.entity_id === "string" && /^entity\.generator\.[0-9a-f]{8}$/.test(a.entity_id);
      return exact(a, ["operation", "entity_id", "amount"]) && a.operation === "HARVEST" &&
        a.amount === 1 && typeof a.entity_id === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(a.entity_id);
    default:
      return false;
  }
}

export function fieldOffer(w: WorldRuntime, a: ObservationAffordance, gantry: string, name?: string) {
  const actor = w.players[guest.player_id];
  if (!actor?.entered) return false;
  if (a.verb === "TRADE") return counterOffer(w, a, name);
  if (counterOpen(w)) return a.verb === "WAIT";
  const origin = w.entry_room_id;
  const annex = origin + ".annex";
  switch (a.verb) {
    case "WAIT":
      return true;
    case "BUILD":
      return a.operation === "BUILD_CONTRIBUTE" && a.target_id === gantry;
    case "COMMIT":
      if (a.operation === "RECHARGE") return commonsOffer(w, a);
      // Travel does not confer extraction rights at newly reachable sites.
      if (w.rambler_version !== undefined && actor.room_id !== origin && actor.room_id !== annex) return false;
      return a.operation === "HARVEST" && w.rooms[actor.room_id]?.entities.some(e =>
        e.entity_id === a.target_id && e.stock_resource === "materials");
    case "MOVE": {
      if (w.annex?.phase !== "open" || w.annex.parent_room_id !== origin) return false;
      if (w.rambler_version !== undefined) return travelOffer(w, a);
      const up = w.rooms[origin]?.exits.filter(e => e.direction.toLowerCase() === "up");
      const down = w.rooms[annex]?.exits.filter(e => e.direction.toLowerCase() === "down");
      return up?.length === 1 && up[0].to_room_id === annex && down?.length === 1 && down[0].to_room_id === origin &&
        ((actor.room_id === origin && a.target_id === "up") || (actor.room_id === annex && a.target_id === "down"));
    }
    default:
      return false;
  }
}
