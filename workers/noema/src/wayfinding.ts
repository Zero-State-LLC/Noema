import { workshop } from "./annex";
import { CHAMBER_MAP_ENTRY_ROOM_ID as home } from "./chamber-map-graph";
import { isHiddenEntity } from "./construction";
import { yardGenerator, yardRoom } from "./yard";
import type { DestinationKind } from "./types";
import type { RoomState, WorldRuntime } from "./world-actions";

// Called only on publicExits from the paths/1 trial, after usablePath has
// checked both directions. Identity says nothing about stock or service.
export function destinationKind(w: WorldRuntime, origin: string,
  exit: RoomState["exits"][number]): DestinationKind {
  const id = exit.to_room_id;
  if (id === home) return "entry";
  if (id === "room.transit-ring") return "transit";
  const visible = w.rooms[id].entities.filter(e => !isHiddenEntity(e));
  if (id === "room.foundry-corridor") {
    const seams = visible.filter(e => e.entity_id === "entity.foundry-ore");
    const seam = seams[0];
    return seams.length === 1 && seam.entity_type === "NODE" && seam.stock_resource === "materials" &&
      !seam.in_progress && !seam.scar ? "foundry" : "other";
  }
  if (origin !== home) return "other";
  const annex = id === home + ".annex" && exit.direction === "up";
  if (!annex && !(id === yardRoom && exit.direction === "south")) return "other";
  const site = annex ? w.annex : w.yard;
  if (site?.phase !== "open" || site.parent_room_id !== home) return "other";
  const type = annex ? "workshop" : "generator";
  const expected = annex ? workshop : yardGenerator;
  const candidates = visible.filter(e => e.entity_id === expected || e.infra_type === type);
  const facility = candidates[0];
  if (candidates.length !== 1 || facility.entity_id !== expected || facility.entity_type !== "INFRASTRUCTURE" ||
      facility.infra_type !== type || facility.in_progress || facility.scar) return "other";
  return annex ? "workshop" : "solar_yard";
}
