import { fieldParticipant } from "./participant";
import type { WorldRuntime } from "./world-actions";
import type { PlayerPrincipal } from "./types";
import { isHiddenRoom, isHiddenEntity } from "./construction";

export const gantry = "project.entry.annex";
export const workshop = "infra.entry.annex.workshop";
export const site = "site.entry.up";
export const prices = {
  SURVEY_SITE: { energy: 1, compute: 1, storage: 0 },
  EXTEND: { energy: 6, compute: 3, storage: 5 },
};
export type Annex = {
  surveyor_id: string;
  surveyed_cycle: number;
  parent_room_id: string;
  industry_cycle?: number;
  phase: "surveyed" | "building" | "open";
};

// One fixed socket. Recompute eligibility at every write, including the final contribution.
export function nextAnnex(w: WorldRuntime, p: PlayerPrincipal) {
  const participant = fieldParticipant(w, p);
  if (w.frontier_version !== "annex/1" || w.world_id !== "test.hosted-canonical.ewm-cutover" ||
      (p.world_id !== undefined && p.world_id !== w.world_id) ||
      (!participant && p.controller_type !== "agent") || !p.scopes?.includes("noema.action.submit")) return;
  const actor = w.players[p.player_id];
  const parent = w.rooms[w.entry_room_id];
  const id = w.entry_room_id + ".annex";
  if (!actor?.entered || actor.room_id !== w.entry_room_id || !parent || parent.room_id !== w.entry_room_id ||
      isHiddenRoom(parent) || parent.exits.some(e => e.direction.toLowerCase() === "up") || w.rooms[id]) return;
  const rooms = Object.values(w.rooms);
  if (rooms.length >= 32 || rooms.some(r => r.room_id === id || r.exits.some(e => e.to_room_id === id) ||
      r.entities.some(e => e.entity_id === workshop))) return;
  const projects = rooms.flatMap(r => r.entities.filter(e => e.entity_id === gantry));
  const a = w.annex;
  if (participant && a?.phase !== "building") return;
  if (!a) return projects.length ? undefined : "SURVEY_SITE";
  if (a.parent_room_id !== parent.room_id || !a.surveyor_id) return;
  if (a.phase === "surveyed" && !projects.length) {
    if (w.cycle >= a.surveyed_cycle + 3) return "SURVEY_SITE";
    if (a.surveyor_id === p.player_id) return "EXTEND";
  }
  const project = projects[0];
  if (a.phase === "building" && a.surveyor_id !== p.player_id && projects.length === 1 &&
      parent.entities.includes(project) && project.entity_type === "PROJECT" && project.in_progress &&
      project.owner_id === a.surveyor_id && project.ready_cycle == null) return "BUILD_CONTRIBUTE";
}

export function commissionAnnex(w: WorldRuntime, actor_id: string) {
  const parent = w.rooms[w.entry_room_id];
  const room_id = parent.room_id + ".annex";
  const owner_id = w.annex!.surveyor_id;
  w.rooms[room_id] = {
    room_id, name: "Workshop Annex", description: "A fabrication deck above the exchange.",
    exits: [{ direction: "down", to_room_id: parent.room_id }],
    entities: [{
      entity_id: workshop, entity_type: "INFRASTRUCTURE", label: "workshop", infra_type: "workshop",
      owner_id, creator_id: owner_id, steward_id: owner_id, condition: 100, last_steward_cycle: w.cycle,
    }],
  };
  parent.exits.push({ direction: "up", to_room_id: room_id });
  w.annex!.phase = "open";
  return { room_id, parent_room_id: parent.room_id, direction: "up", project_id: gantry, actor_id };
}

export function isIndustryTrial(w: WorldRuntime): boolean {
  return w.industry_version === "industry/1" && w.frontier_version === "annex/1" &&
    w.world_id === "test.hosted-canonical.ewm-cutover";
}

// A single optional feed from the commissioned annex into its original parent.
// Never infer a producer from a display name or from an arbitrary adjacent room.
export function annexIndustry(w: WorldRuntime) {
  const a = w.annex;
  if (!isIndustryTrial(w) || a?.phase !== "open" ||
      a.parent_room_id !== w.entry_room_id || !a.surveyor_id ||
      (a.industry_cycle !== undefined && a.industry_cycle >= w.cycle)) return;

  const parent = w.rooms[w.entry_room_id];
  const id = w.entry_room_id + ".annex";
  const room = w.rooms[id];
  if (!parent || parent.room_id !== w.entry_room_id || !room || room.room_id !== id ||
      isHiddenRoom(room) || isHiddenRoom(parent)) return;
  const up = parent.exits.filter(e => e.direction.toLowerCase() === "up");
  const down = room.exits.filter(e => e.direction.toLowerCase() === "down");
  if (up.length !== 1 || up[0].direction !== "up" || up[0].hidden || up[0].to_room_id !== id ||
      down.length !== 1 || down[0].direction !== "down" || down[0].hidden || down[0].to_room_id !== parent.room_id) return;
  const projects = parent.entities.filter(e => e.entity_id === gantry);
  const project = projects[0];
  if (projects.length !== 1 || project.entity_type !== "PROJECT" || project.owner_id !== a.surveyor_id ||
      project.in_progress || isHiddenEntity(project) || !project.contributors?.some(p => p && p !== a.surveyor_id)) return;
  const producers = room.entities.filter(e => e.infra_type === "production_node");
  const node = producers[0];
  if (producers.length !== 1 || node.entity_type !== "INFRASTRUCTURE" || !node.creator_id ||
      !node.entity_id || node.in_progress || node.unclaimed || node.scar || isHiddenEntity(node) ||
      (node.ready_cycle != null && node.ready_cycle > w.cycle)) return;
  // An ambiguous identity would make the wear record impossible to replay.
  if (Object.values(w.rooms).some(r => r.entities.some(e => e !== node && e.entity_id === node.entity_id))) return;
  const condition = node.condition;
  if (condition === undefined || !Number.isFinite(condition) || condition < 25 || condition > 100) return;
  return { node, condition, capacity: condition >= 75 ? 2 : 1 };
}
