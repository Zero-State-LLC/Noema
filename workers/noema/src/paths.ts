import { chamberMapRooms, CHAMBER_MAP_ENTRY_ROOM_ID } from "./chamber-map-graph";
import { isHiddenRoom } from "./construction";
import type { RoomState, WorldRuntime } from "./world-actions";

type PathRoom = Pick<RoomState, "room_id" | "exits" | "hidden" | "tags">;
type Graph = { entry_room_id: string; rooms: Record<string, PathRoom> };
type Exit = RoomState["exits"][number];
const opposite = new Map([
  ["north", "south"], ["south", "north"], ["east", "west"], ["west", "east"],
  ["up", "down"], ["down", "up"], ["northeast", "southwest"], ["southwest", "northeast"],
]);

export function isPathDirection(direction: unknown): direction is string {
  return typeof direction === "string" && opposite.has(direction);
}

function unique(room: PathRoom, exit: Exit): boolean {
  return room.exits.filter(e => e.direction.trim().toLowerCase() === exit.direction).length === 1 &&
    room.exits.filter(e => e.to_room_id === exit.to_room_id).length === 1;
}

// The isolated map is public and reciprocal. A broken link must not be offered
// or charged, even when an actor addresses it by destination instead of label.
export function usablePath(w: Graph, room: PathRoom, exit: Exit): boolean {
  const dest = w.rooms[exit.to_room_id];
  if (!dest || dest.room_id !== exit.to_room_id || dest === room || isHiddenRoom(room) || isHiddenRoom(dest) ||
      exit.hidden || !opposite.has(exit.direction) || !unique(room, exit)) return false;
  return dest.exits.some(e => !e.hidden && e.to_room_id === room.room_id &&
    e.direction === opposite.get(exit.direction) && unique(dest, e));
}

/** Internal diagnostics for the complete paths/1 map, never a client payload. */
export function validatePaths(w: Graph): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  const pending = [w.entry_room_id];
  if (!w.rooms[w.entry_room_id]) issues.push("missing entry");
  while (pending.length) {
    const id = pending.pop()!;
    const room = w.rooms[id];
    if (!room || seen.has(id)) continue;
    seen.add(id);
    for (const e of room.exits) if (usablePath(w, room, e)) pending.push(e.to_room_id);
  }
  for (const [id, room] of Object.entries(w.rooms)) {
    if (room.room_id !== id || isHiddenRoom(room)) issues.push(id + ": invalid room");
    if (!seen.has(id)) issues.push(id + ": disconnected");
    const labels = new Set<string>();
    for (const e of room.exits) {
      const label = e.direction.trim().toLowerCase();
      if (labels.has(label)) issues.push(id + ": duplicate " + label);
      labels.add(label);
      if (!usablePath(w, room, e)) issues.push(id + ": invalid " + e.direction + " to " + e.to_room_id);
    }
  }
  return issues.sort();
}

/** Explicit pre-admission opt-in. No mutation of the shared cycle-zero exit arrays. */
export function installPaths(w: WorldRuntime): boolean {
  if (w.world_id !== "test.hosted-canonical.ewm-cutover" || w.frontier_version !== "annex/1" ||
      w.paths_version !== undefined || w.entry_room_id !== CHAMBER_MAP_ENTRY_ROOM_ID ||
      w.cycle !== 0 || w.sequence !== 0 || Object.keys(w.players).length ||
      Object.keys(w.seen_idempotency).length || w.unsettled.length || w.annex) return false;
  const legacy = chamberMapRooms();
  const rooms = { ...w.rooms };
  if (Object.keys(rooms).length !== Object.keys(legacy).length) return false;
  for (const [id, expected] of Object.entries(legacy)) {
    const room = rooms[id];
    if (!room || room.exits.length !== expected.exits.length || !expected.exits.every(link =>
      room.exits.some(e => e.direction === link.direction && e.to_room_id === link.to_room_id))) return false;
  }
  const gate = "room.frontier-gate";
  const outer = "room.outer-works";
  function relabel(from: string, to: string, direction: string) {
    const room = rooms[from];
    rooms[from] = { ...room, exits: room.exits.map(e => e.to_room_id === to ? { ...e, direction } : e) };
  }
  relabel(gate, outer, "northeast");
  relabel(outer, gate, "southwest");
  if (validatePaths({ rooms, entry_room_id: w.entry_room_id }).length) return false;
  w.rooms = rooms;
  w.paths_version = "paths/1";
  return true;
}
