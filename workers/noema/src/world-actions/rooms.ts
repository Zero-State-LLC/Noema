import { usablePath } from "../paths";
import {
  cloneBudgets,
  enrichEntity,
  isHarvestable,
  titleCaseLabel,
  type EntityRuntime,
  type PlayerRuntime,
} from "../actions";
import { accessException } from "../diplomacy";
import { actorKindFromPrincipal } from "../ops";
import { REPAIR_PROFILE, occupiedOfficesFor } from "../offices";
import { isHiddenEntity, isHiddenRoom } from "../construction";
import { type PlayerPrincipal } from "../types";
import { type RoomState, type WorldRuntime } from "./runtime";

function handleFromPrincipal(principal: PlayerPrincipal): string {
  const agent = String(principal.agent_id || "").replace(/^agent\./, "");
  if (agent && agent.length >= 2 && !/^player\./i.test(agent) && !/^[0-9a-f]{12}$/i.test(agent)) {
    return agent.slice(0, 32);
  }
  const raw = principal.player_id.replace(/^player\./, "").slice(0, 32);
  return raw || "player";
}

/** First playable room: requested id, then entry, then any intact room. */
export function resolvePlayRoom(w: WorldRuntime, roomId?: string | null): RoomState | null {
  const rooms = w?.rooms;
  if (!rooms || typeof rooms !== "object") return null;
  const wanted = String(roomId || w.entry_room_id || "").trim();
  const hit = wanted ? rooms[wanted] : undefined;
  if (hit && typeof hit === "object" && hit.room_id) return hit;
  for (const room of Object.values(rooms)) {
    if (room && typeof room === "object" && room.room_id) return room;
  }
  return null;
}

export function ensurePlayer(w: WorldRuntime, principal: PlayerPrincipal, room_id: string): PlayerRuntime {
  if (!w.players || typeof w.players !== "object") w.players = {};
  const actorKind = actorKindFromPrincipal(principal);
  let p = w.players[principal.player_id];
  if (!p) {
    p = {
      room_id,
      entered: false,
      budgets: cloneBudgets(null),
      handle: handleFromPrincipal(principal),
      actor_kind: actorKind,
      lifecycle_status: "ACTIVE",
      controlling_session_id: principal.session_id,
    };
    w.players[principal.player_id] = p;
  } else if (!p.budgets) {
    p.budgets = cloneBudgets(null);
  } else {
    p.budgets = cloneBudgets(p.budgets);
  }
  if (!p.handle) p.handle = handleFromPrincipal(principal);
  // Do not manufacture physical presence for an already-entered Player.
  if (!p.room_id && !p.entered) p.room_id = room_id;
  p.actor_kind = actorKind;
  p.last_seen_ms = Date.now();
  if (principal.controller_type) p.controller_type = principal.controller_type;
  if (principal.operator_id) p.operator_id = principal.operator_id;
  return p;
}

export function roomEntities(room: RoomState | null | undefined): EntityRuntime[] {
  if (!room || typeof room !== "object") return [];
  const raw = Array.isArray(room.entities) ? room.entities : [];
  room.entities = raw
    .filter((e): e is NonNullable<typeof e> => Boolean(e && typeof e === "object"))
    .map((e) => enrichEntity(e));
  return room.entities.filter((e) => !isHiddenEntity(e));
}

export function publicExits(
  w: WorldRuntime,
  room: RoomState | undefined,
): Array<{ direction: string; to_room_id: string }> {
  return (room?.exits || []).filter((exit) => {
    if (w.paths_version === "paths/1" && w.frontier_version === "annex/1" &&
        w.world_id === "test.hosted-canonical.ewm-cutover") return usablePath(w, room!, exit);
    if (exit.hidden === true) return false;
    return !isHiddenRoom(w.rooms[exit.to_room_id]);
  });
}

export function findEntity(room: RoomState, idOrLabel: string): EntityRuntime | null {
  const ents = roomEntities(room);
  const t = idOrLabel.toLowerCase();
  return (
    ents.find((e) => e.entity_id.toLowerCase() === t || e.label.toLowerCase() === t) ||
    null
  );
}

export function deriveRoomCondition(room: RoomState): string {
  const ents = roomEntities(room);
  const bits: string[] = [];
  if (ents.some((e) => e.condition != null && e.condition < 50)) {
    bits.push("Infrastructure shows damage.");
  }
  if (ents.some(isHarvestable)) bits.push("A resource node can be worked.");
  if (!bits.length) {
    bits.push(ents.length ? "Objects here can be examined." : "Open ground — routes lead outward.");
  }
  return bits.slice(0, 2).join(" ");
}

export function inspectDetail(entity: EntityRuntime): string {
  const label = titleCaseLabel(entity.label);
  if (entity.condition != null && entity.condition < 100) {
    return `${label} condition ${entity.condition}%.`;
  }
  if (isHarvestable(entity)) {
    return `${label} holds ${entity.stock_amount} ${entity.stock_resource} available to harvest.`;
  }
  return `${label} is here.`;
}

export function holdsNamedAssetOffice(w: WorldRuntime, playerId: string, orgId: string): boolean {
  const org = w.organizations[orgId];
  if (!org || org.status !== "ACTIVE") return false;
  return occupiedOfficesFor(org, playerId, REPAIR_PROFILE).length > 0;
}

export function publicExitDest(room: RoomState, raw: string): string | null {
  const t = String(raw || "").trim();
  if (!t) return null;
  const exits = room.exits || [];
  const byDir = exits.find((e) => !e.hidden && e.direction.toLowerCase() === t.toLowerCase());
  if (byDir) return byDir.to_room_id;
  const byId = exits.find((e) => !e.hidden && e.to_room_id === t);
  return byId ? byId.to_room_id : null;
}

export function hasPublicReverse(room: RoomState | undefined, fromRoomId: string): boolean {
  if (!room || isHiddenRoom(room)) return false;
  return (room.exits || []).some((e) => !e.hidden && e.to_room_id === fromRoomId);
}

export function isConstructSteward(
  w: WorldRuntime,
  entity: {
    owner_id?: string;
    steward_id?: string;
    steward_office_id?: string;
    co_owner_id?: string;
    co_owner_2_id?: string;
    co_owner_3_id?: string;
    co_owner_4_id?: string;
    co_owner_5_id?: string;
  },
  playerId: string,
): boolean {
  if (
    entity.owner_id === playerId ||
    entity.steward_id === playerId ||
    entity.co_owner_id === playerId ||
    entity.co_owner_2_id === playerId ||
    entity.co_owner_3_id === playerId ||
    entity.co_owner_4_id === playerId ||
    entity.co_owner_5_id === playerId
  ) {
    return true;
  }
  if (entity.steward_office_id) {
    for (const org of Object.values(w.organizations || {})) {
      if (org.status !== "ACTIVE") continue;
      const off = org.offices?.[entity.steward_office_id];
      if (off && off.status === "OCCUPIED" && off.holder_player_id === playerId) {
        return true;
      }
    }
  }
  const orgId = entity.owner_id;
  if (orgId && w.organizations[orgId]) return holdsNamedAssetOffice(w, playerId, orgId);
  return false;
}

function restrictionHits(
  r: { scope: "EXIT" | "ROOM"; room_id?: string; exit_id?: string },
  roomId: string,
  direction?: string,
): boolean {
  return (
    (r.scope === "ROOM" && r.room_id === roomId) ||
    (r.scope === "EXIT" && r.room_id === roomId && Boolean(direction) && r.exit_id === direction)
  );
}

export function isAccessDenied(
  w: WorldRuntime,
  playerId: string,
  roomId: string,
  direction?: string,
): boolean {
  for (const r of w.access_restrictions || []) {
    if (r.mode !== "DENY") continue;
    if (w.cycle > r.expires_cycle) continue;
    if (r.applies_to !== playerId && r.applies_to !== "*") continue;
    if (!restrictionHits(r, roomId, direction)) continue;
    if (accessException(w.agreements, playerId, r.room_id || roomId, r.exit_id)) continue;
    return true;
  }
  let allowHit = false;
  let listed = false;
  for (const r of w.access_restrictions || []) {
    if (r.mode !== "ALLOW_ONLY") continue;
    if (w.cycle > r.expires_cycle) continue;
    if (!restrictionHits(r, roomId, direction)) continue;
    allowHit = true;
    if (r.applies_to === playerId) listed = true;
  }
  return allowHit && !listed;
}

export function findEntityAnywhere(w: WorldRuntime, idOrLabel: string): EntityRuntime | null {
  for (const room of Object.values(w.rooms)) {
    const found = findEntity(room, idOrLabel);
    if (found) return found;
  }
  return null;
}
