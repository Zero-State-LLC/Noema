import { fieldParticipant } from "./participant";
import type { WorldRuntime } from "./world-actions";
import type { PlayerPrincipal } from "./types";
import { isHiddenRoom } from "./construction";

export const gantry = "project.entry.annex";
const workshop = "infra.entry.annex.workshop";
export const site = "site.entry.up";
export const prices = {
  SURVEY_SITE: { energy: 1, compute: 1, storage: 0 },
  EXTEND: { energy: 6, compute: 3, storage: 5 },
};
export type Annex = {
  surveyor_id: string;
  surveyed_cycle: number;
  parent_room_id: string;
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
