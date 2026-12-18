import type { WorldRuntime } from "./world-actions";
import { CHAMBER_MAP_ENTRY_ROOM_ID } from "./chamber-map-graph";

export function counterEnabled(w: WorldRuntime) {
  return w.counter_version === "counter/1" && w.grid_version === "grid/1" &&
    w.foundry_version === "foundry/1" && w.industry_version === "industry/1";
}

export function ramblerEnabled(w: WorldRuntime) {
  return w.rambler_version === "rambler/1" && w.paths_version === "paths/1" &&
    counterEnabled(w) && w.entry_room_id === CHAMBER_MAP_ENTRY_ROOM_ID;
}

export function commonsEnabled(w: WorldRuntime) {
  return w.commons_version === "commons/1" && ramblerEnabled(w);
}

export function yardEnabled(w: WorldRuntime) {
  return w.yard_version === "yard/1" && commonsEnabled(w) && w.participation_version === "field/1" &&
    w.frontier_version === "annex/1" && w.world_id === "test.hosted-canonical.ewm-cutover";
}
