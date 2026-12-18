import { expect, it } from "vitest";
import type { DigestEvent } from "../src/operator-digests";

it("attributes harvest to the receiving Player before the transfer source", async () => {
  const { resolveDigestEventPlayerId } = await import("../src/world-projections");
  const transfer = { event_type: "RESOURCE_TRANSFER", payload: {
    kind: "harvest", from_id: "player.source", to_id: "player.collector",
  } };
  expect(resolveDigestEventPlayerId(null, transfer, "player.fallback")).toBe("player.collector");
  expect(resolveDigestEventPlayerId(null, { event_type: "WAIT" }, "player.system-tempo")).toBeUndefined();
});

it("joins delivery to its matching message without rewriting digest evidence", async () => {
  const { toWatchSourceEvents } = await import("../src/world-projections");
  const event: DigestEvent = {
    event_type: "MESSAGE_DELIVERED", event_id: "evt.1", sequence: 1, at: 100, cycle: 1,
    payload: { message_id: "msg.1" },
  };
  const world = {
    players: {},
    messages: [{
      message_id: "msg.1", sender_id: "player.a", recipient_id: "player.b", text: "Test",
      status: "DELIVERED" as const, delivered_cycle: 1,
    }],
  };
  const [source] = toWatchSourceEvents(world, [event]);
  expect(source.payload).toMatchObject({ sender_id: "player.a", recipient_id: "player.b", text: "Test" });
  expect(event.payload).toEqual({ message_id: "msg.1" });
});

it("creates independent demo room state on each bootstrap", async () => {
  const { demoState } = await import("../src/world-bootstrap");
  const first = demoState("test.demo");
  const second = demoState("test.demo");
  expect(first.rooms).toEqual(second.rooms);
  expect(first.rooms[first.entry_room_id].entities).not.toBe(second.rooms[second.entry_room_id].entities);
});
