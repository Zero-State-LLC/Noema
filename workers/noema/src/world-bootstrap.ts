import { enrichEntity } from "./actions";
import { persistDeepTime } from "./deep-time";
import type { Cycle0World } from "./genesis";
import { ATTEST_WORLD_ID, attestChamberState, miniChamberState } from "./mini-chamber";
import { admitTestWorldId } from "./test-world";
import type { WorldRuntime as WorldState, RoomState as Room } from "./world-actions";

const DEMO_ROOMS: Record<string, Room> = {
  "room.relay-quarter": {
    room_id: "room.relay-quarter",
    name: "Relay Quarter",
    description:
      "A text-first Chamber entry. Power hums under the floor. Routes lead outward; nothing here is painted.",
    exits: [
      { direction: "east", to_room_id: "room.transit-ring" },
      { direction: "down", to_room_id: "room.infra-vault" },
    ],
    entities: [{ entity_id: "entity.relay-7", label: "relay-7", entity_type: "INFRASTRUCTURE" }],
  },
  "room.transit-ring": {
    room_id: "room.transit-ring",
    name: "Transit Ring",
    description: "A ring corridor of faded waymarks. East returns to the Relay Quarter.",
    exits: [{ direction: "west", to_room_id: "room.relay-quarter" }],
    entities: [],
  },
  "room.infra-vault": {
    room_id: "room.infra-vault",
    name: "Infrastructure Vault",
    description: "Cables and cold air. Up returns to the Relay Quarter.",
    exits: [{ direction: "up", to_room_id: "room.relay-quarter" }],
    entities: [],
  },
};

export function demoState(world_id: string): WorldState {
  const rooms = structuredClone(DEMO_ROOMS) as Record<string, Room>;
  for (const room of Object.values(rooms)) {
    room.entities = room.entities.map((e) => enrichEntity(e));
  }
  return {
    world_id,
    world_name: "Demo Chamber",
    world_seed: "demo-pre-genesis",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.relay-quarter",
    rooms,
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

/** Isolated test worlds get the mini chamber. Production / demo keep DEMO_ROOMS. */
export function bootstrapWorldState(world_id: string): WorldState {
  if (world_id === ATTEST_WORLD_ID) return attestChamberState(world_id);
  if (admitTestWorldId(world_id).ok) return miniChamberState(world_id);
  return demoState(world_id);
}

export function cycle0ToWorld(c0: Cycle0World): WorldState {
  const rooms: Record<string, Room> = {};
  for (const [id, r] of Object.entries(c0.rooms)) {
    rooms[id] = {
      room_id: r.room_id,
      name: r.name,
      description: r.description,
      exits: r.exits,
      entities: r.entities.map((e) => enrichEntity(e)),
    };
  }
  const w: WorldState = {
    world_id: c0.world_id,
    world_name: c0.world_name,
    world_seed: c0.world_seed,
    cycle: 0,
    sequence: 0,
    entry_room_id: c0.entry_room_id,
    rooms,
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
  // SEMANTIC-EVOLUTION §7 / DEEP-TIME §2.4 / ECONOMY-EWM §7: genesis seeds
  // become live world state. Before this, the Cycle 0 document carried
  // initial_co_evolution / scar_seeds / lore_prototypes / signaling_styles
  // that never left the genesis digest (audit G6/D5).
  if (c0.initial_co_evolution || c0.initial_beliefs || c0.signaling_styles) {
    const seed = (c0.initial_co_evolution || {}) as Record<string, unknown>;
    const rec = (v: unknown): Record<string, number> =>
      v && typeof v === "object" ? (v as Record<string, number>) : {};
    w.co_evolution = {
      // genesis emits harvest_pressure as a scalar 0 — live state is per-room
      harvest_pressure: rec(seed.harvest_pressure),
      regen_mod: rec(seed.regen_mod),
      protocol_strength: rec(seed.protocol_strength),
      genesis_seeds: {
        ...(c0.initial_beliefs ? { initial_beliefs: c0.initial_beliefs } : {}),
        ...(c0.signaling_styles ? { signaling_styles: c0.signaling_styles as Record<string, string> } : {}),
      },
    };
  }
  if (c0.scar_seeds?.length) {
    w.scars = c0.scar_seeds.map((s) => ({ ...s }));
  }
  if (c0.lore_prototypes?.length) {
    w.lore_attractors = c0.lore_prototypes.map((l) => ({ ...l }));
  }
  if (w.scars || w.lore_attractors) persistDeepTime(w as never);
  return w;
}
