import { RECHARGE_MIN_GENERATOR_CONDITION } from "./actions";
import { CHAMBER_MAP_ENTRY_ROOM_ID as home } from "./chamber-map-graph";
import { ABANDON_AFTER_CYCLES, infraClassOf, isHiddenEntity, isHiddenRoom } from "./construction";
import { fieldClaim, guest, fieldParticipant, handoverEnabled, yardEnabled } from "./field-profile";
import { usablePath, validatePaths } from "./paths";
import type { CommandEnvelope, PlayerPrincipal } from "./types";
import type { WorldRuntime } from "./world-actions";

export const yardRoom = home + ".yard";
export const yardGenerator = "infra.entry.yard.generator";
export const yardSite = "site.entry.south";
export const yardProject = "project.entry.yard";
export type YardNeed = { generator_id: string; owner_id: string; restored_cycle: number; lost_cycle?: number };

export function openYard(w: WorldRuntime) {
  if (!yardEnabled(w) || w.yard?.phase !== "open" || w.yard.parent_room_id !== home) return false;
  const parent = w.rooms[home];
  return parent?.room_id === home && parent.exits.some(e =>
    e.direction === "south" && e.to_room_id === yardRoom && usablePath(w, parent, e));
}

// Local private observation only. A visible unclaimed generator elsewhere
// in Civic Exchange is not evidence about the commissioned Solar Yard.
export function yardContact(w: WorldRuntime, principal: PlayerPrincipal) {
  if (w.yard_contact_version !== "yard-contact/1" || fieldClaim(w, principal) ||
      (principal.world_id !== undefined && principal.world_id !== w.world_id) ||
      w.unsettled?.length || !openYard(w)) return;
  const owner = w.yard?.surveyor_id;
  if (!owner || owner === principal.player_id || owner === guest.player_id) return;
  for (const id of [principal.player_id, owner]) {
    const p = w.players[id];
    if (!p || p.controller_type !== "agent" || p.lifecycle_status !== "ACTIVE" ||
        p.entered !== true || p.room_id !== home) return;
  }
  const machines = w.rooms[yardRoom].entities.filter(e => infraClassOf(e) === "generator");
  const g = machines[0];
  if (machines.length !== 1 || g.entity_id !== yardGenerator || g.entity_type !== "INFRASTRUCTURE" ||
      g.label !== "generator" || g.infra_type !== "generator" || g.unclaimed !== true ||
      typeof g.condition !== "number" || !Number.isSafeInteger(g.condition) ||
      g.condition < RECHARGE_MIN_GENERATOR_CONDITION || g.condition > 100 ||
      g.in_progress || g.scar || isHiddenEntity(g) ||
      g.creator_id !== owner || g.owner_id !== owner || g.steward_id !== owner ||
      g.steward_office_id || g.co_owner_id || g.co_owner_2_id || g.co_owner_3_id || g.co_owner_4_id || g.co_owner_5_id ||
      Object.values(w.rooms).flatMap(r => r.entities).filter(e => e.entity_id === yardGenerator).length !== 1) return;
  return owner;
}

// Bind the need to one resident-built machine. A stale marker cannot transfer
// to another generator, another steward or a shared asset.
export function civicGenerator(w: WorldRuntime) {
  if (!yardEnabled(w) || w.annex?.phase !== "open" || w.annex.parent_room_id !== home) return;
  const room = w.rooms[home];
  if (!room || room.room_id !== home || isHiddenRoom(room) ||
      !room.exits.some(e => e.direction === "up" && e.to_room_id === home + ".annex" && usablePath(w, room, e))) return;
  const generators = room.entities.filter(e => infraClassOf(e) === "generator");
  const g = generators[0];
  if (generators.length !== 1 || !g.owner_id || g.owner_id !== g.creator_id || g.owner_id !== g.steward_id ||
      g.co_owner_id || g.co_owner_2_id || g.co_owner_3_id || g.co_owner_4_id || g.co_owner_5_id ||
      g.entity_type !== "INFRASTRUCTURE" || g.label !== "generator" || g.infra_type !== "generator" || g.in_progress || g.scar || isHiddenEntity(g) ||
      w.players[g.owner_id]?.controller_type !== "agent" ||
      Object.values(w.rooms).flatMap(r => r.entities).filter(e => e.entity_id === g.entity_id).length !== 1) return;
  return g;
}

// Called only after successful settlement of the corresponding lifecycle event.
export function noteCivicService(w: WorldRuntime, id: string, operation: "RESTORE" | "ABANDON") {
  const g = civicGenerator(w);
  if (!g?.owner_id || id !== g.entity_id || w.yard?.phase === "open") return;
  if (operation === "RESTORE") {
    w.yard_need = { generator_id: id, owner_id: g.owner_id, restored_cycle: w.cycle };
    return;
  }
  const need = w.yard_need;
  if (need?.generator_id === id && need.owner_id === g.owner_id && g.unclaimed &&
      w.cycle >= need.restored_cycle + ABANDON_AFTER_CYCLES) need.lost_cycle = w.cycle;
}

export function nextYard(w: WorldRuntime, p: PlayerPrincipal) {
  const participant = handoverEnabled(w) && w.yard?.phase === "building" && fieldParticipant(w, p);
  const need = w.yard_need;
  if (!need || need.lost_cycle === undefined || !Number.isSafeInteger(need.restored_cycle) ||
      !Number.isSafeInteger(need.lost_cycle) || need.restored_cycle < 0 ||
      need.lost_cycle < need.restored_cycle + ABANDON_AFTER_CYCLES || need.lost_cycle > w.cycle ||
      (!participant && p.controller_type !== "agent") || !p.scopes?.includes("noema.action.submit") ||
      (p.world_id !== undefined && p.world_id !== w.world_id)) return;
  const actor = w.players[p.player_id];
  if (!actor?.entered || actor.room_id !== home || actor.controller_type !== p.controller_type ||
      actor.lifecycle_status !== "ACTIVE" || (actor.disabled_until_cycle ?? 0) > w.cycle) return;
  const g = civicGenerator(w);
  if (!g?.unclaimed || g.entity_id !== need.generator_id || g.owner_id !== need.owner_id ||
      g.last_steward_cycle == null || !Number.isSafeInteger(g.last_steward_cycle) || g.last_steward_cycle < need.restored_cycle ||
      g.last_steward_cycle + ABANDON_AFTER_CYCLES !== need.lost_cycle) return;
  const parent = w.rooms[home];
  const rooms = Object.values(w.rooms);
  if (w.rooms[yardRoom] || rooms.length >= 32 || validatePaths(w).length ||
      parent.exits.some(e => e.direction.trim().toLowerCase() === "south")) return;
  const entities = rooms.flatMap(r => r.entities);
  if (entities.some(e => [yardGenerator, yardSite].includes(e.entity_id.toLowerCase()) ||
      [yardGenerator, yardSite, yardProject].includes(e.label.toLowerCase()))) return;
  const projects = entities.filter(e => e.entity_id.toLowerCase() === yardProject);
  const y = w.yard;
  const owner = p.player_id === g.owner_id;
  if (!y) return owner && !projects.length ? "SURVEY_SITE" : undefined;
  if (y.parent_room_id !== home || y.surveyor_id !== g.owner_id || !Number.isSafeInteger(y.surveyed_cycle) ||
      y.surveyed_cycle > w.cycle) return;
  if (y.phase === "surveyed" && owner && !projects.length)
    return y.surveyed_cycle < need.lost_cycle || w.cycle >= y.surveyed_cycle + 3 ? "SURVEY_SITE" : "EXTEND";
  const project = projects[0];
  if (y.phase === "building" && !owner && projects.length === 1 && parent.entities.includes(project) &&
      project.entity_id === yardProject && project.entity_type === "PROJECT" && project.label === "solar gantry" &&
      !isHiddenEntity(project) && project.in_progress && !project.scar && project.ready_cycle == null &&
      project.owner_id === g.owner_id && project.creator_id === g.owner_id) return "BUILD_CONTRIBUTE";
}

export function exactYardBuild(env: CommandEnvelope, operation: string, id: string) {
  const args = env.arguments;
  return env.command === "BUILD" && args?.entity_id === id && args.operation === operation &&
    Object.keys(args).length === 2;
}

export function commissionYard(w: WorldRuntime, actor_id: string) {
  const owner_id = w.yard!.surveyor_id;
  w.rooms[yardRoom] = {
    room_id: yardRoom, name: "Solar Yard", description: "A solar generation deck south of the exchange.",
    exits: [{ direction: "north", to_room_id: home }],
    entities: [{
      entity_id: yardGenerator, entity_type: "INFRASTRUCTURE", label: "generator", infra_type: "generator",
      owner_id, creator_id: owner_id, steward_id: owner_id, condition: 100, last_steward_cycle: w.cycle,
    }],
  };
  w.rooms[home].exits.push({ direction: "south", to_room_id: yardRoom });
  w.yard!.phase = "open";
  return { room_id: yardRoom, parent_room_id: home, direction: "south", project_id: yardProject, actor_id };
}

// Exclude only the last service unit from passive fuel. Explicit expenditures,
// trade reservations, spoilage and the lockout rule retain their precedence.
export function holdYardMaterial(w: WorldRuntime, who: string, cargo: number, reserved: number): boolean {
  if (w.yard_upkeep_version !== "yard-upkeep/1" || w.yard_contact_version !== "yard-contact/1" ||
      cargo !== 1 || reserved !== 0 || w.yard?.surveyor_id !== who || who === guest.player_id ||
      w.unsettled?.length || !openYard(w)) return false;
  const p = w.players[who];
  const lot = p?.material_lots?.[0];
  if (!lot || p.material_lots?.length !== 1 || lot.material !== "SALVAGE_COMPOSITE" ||
      lot.grade !== "REFINED" || lot.origin_room_id !== home || lot.amount !== 1 ||
      p.room_id !== yardRoom || p.controller_type !== "agent" || !p.entered ||
      p.lifecycle_status !== "ACTIVE" || (p.disabled_until_cycle ?? 0) > w.cycle) return false;
  const machines = w.rooms[yardRoom]?.entities.filter(e => infraClassOf(e) === "generator");
  const g = machines?.[0];
  return machines?.length === 1 && g.entity_id === yardGenerator && g.entity_type === "INFRASTRUCTURE" &&
    g.infra_type === "generator" && !g.unclaimed && !g.in_progress && !g.scar && !isHiddenEntity(g) &&
    g.owner_id === who && g.creator_id === who && g.steward_id === who && !g.steward_office_id &&
    !g.co_owner_id && !g.co_owner_2_id && !g.co_owner_3_id && !g.co_owner_4_id && !g.co_owner_5_id &&
    typeof g.condition === "number" && Number.isSafeInteger(g.condition) && g.condition > 0 && g.condition < 100 &&
    typeof g.last_steward_cycle === "number" && Number.isSafeInteger(g.last_steward_cycle) &&
    g.last_steward_cycle >= 0 && g.last_steward_cycle <= w.cycle &&
    w.cycle - g.last_steward_cycle < ABANDON_AFTER_CYCLES &&
    Object.values(w.rooms).flatMap(r => r.entities).filter(e => e.entity_id === yardGenerator).length === 1;
}
