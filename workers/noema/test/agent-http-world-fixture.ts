/** Runtime-neutral world fixture. Kept free of Node-only imports so private
 * offline bundles (scripts/tempo-platform-fixture.ts) can load it in workerd. */
import type { WorldRuntime } from "../src/world-actions";

export const WORLD = "test.hosted-canonical.transport-boundary";

export function fixtureWorld(): WorldRuntime {
  return {
    world_id: WORLD, world_name: "Transport fixture", cycle: 0, sequence: 0,
    entry_room_id: "room.a",
    rooms: {
      "room.a": { room_id: "room.a", name: "Arrival", description: "A public arrival room.",
        exits: [{ direction: "east", to_room_id: "room.b" }],
        entities: [{ entity_id: "entity.box", label: "Box", entity_type: "SITE", condition: 40 }] },
      "room.b": { room_id: "room.b", name: "East", description: "A public eastern room.",
        exits: [{ direction: "west", to_room_id: "room.a" }], entities: [] },
      "room.hidden": { room_id: "room.hidden", name: "PRIVATE_ROOM_SENTINEL", description: "Hidden.",
        exits: [], entities: [], hidden: true, tags: ["hidden"] },
    },
    players: {}, trades: {}, messages: [], organizations: {}, seen_idempotency: {}, unsettled: [],
  };
}
