import { expect, it } from "vitest";
import { toWatchSourceEvents } from "../src/world-projections";
import { phraseWatchEvent } from "../src/watch-live";
import type { DigestEvent } from "../src/operator-digests";

const rows: DigestEvent[] = [
  { event_id: "a", event_type: "TRADE_ACCEPTED", cycle: 2, sequence: 8, at: 1,
    payload: { trade_id: "t", accepted_by: "buyer" } },
  { event_id: "b", event_type: "RESOURCE_TRANSFER", cycle: 2, sequence: 9, at: 1,
    payload: { trade_id: "t", leg: "requested", from_id: "buyer", to_id: "seller" } },
  { event_id: "c", event_type: "RESOURCE_TRANSFER", cycle: 2, sequence: 10, at: 1,
    payload: { trade_id: "t", leg: "offered", from_id: "seller", to_id: "buyer" } },
];

function line(events: DigestEvent[], pending = false) {
  const [accepted] = toWatchSourceEvents({
    players: {}, messages: [], unsettled: pending ? [{ event_id: "c", payload: {} }] : [],
  }, events);
  return phraseWatchEvent(accepted, {});
}

it("requires both ordered legs from the same trade before reporting settlement", () => {
  expect(line(rows)).toBe("A player settled a trade");
  expect(line(rows, true)).toBe("A player accepted a trade");
  for (const events of [
    rows.slice(0, 1), rows.slice(0, 2), [rows[0], rows[2], rows[1]],
    [rows[0], rows[1], { ...rows[2], cycle: 3 }],
    [rows[0], rows[1], { ...rows[2], sequence: 11 }],
    [rows[0], rows[1], { ...rows[2], payload: { ...rows[2].payload, trade_id: "other" } }],
    [rows[0], rows[1], { ...rows[2], payload: { ...rows[2].payload, to_id: "other" } }],
  ]) expect(line(events)).toBe("A player accepted a trade");
});
