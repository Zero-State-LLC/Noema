import { expect, it } from "vitest";
import { commandReceiptBatch } from "../src/world-actions/events";

it.each([[false, false], [false, true], [true, false], [true, true]])(
  "requires every acknowledgement in a receipt (%s then %s)", async (first, second) => {
    const world = { world_id: "test.hosted-canonical.receipt", cycle: 7, sequence: 1, unsettled: [] };
    const actor = { player_id: "player.test", controller_id: "ctrl.test", session_id: "session.test" };
    const batch = commandReceiptBatch(world, actor, async event => event.sequence === 2 ? first : second);
    expect(batch.settled).toBe(false);
    const start = batch.pushEvent("ENTITY_UPDATE", {});
    const end = batch.pushEvent("RESOURCE_TRANSFER", {});
    expect(await batch.settleEv(start)).toBe(first);
    expect(await batch.settleEv(end)).toBe(first && second);
    expect(batch.settled).toBe(first && second);
    expect(world.unsettled).toEqual([start, end].filter((_, index) => !(index ? second : first))
      .map(event => ({ ...event, ...actor, cycle: world.cycle })));
  },
);
