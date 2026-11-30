import { describe, expect, it } from "vitest";
import { selectNotableEvent, type WatchEvent } from "../src/watch-live";

const event = (sequence: number, line: string, extra: Partial<WatchEvent> = {}): WatchEvent => ({
  sequence, cycle: 4, tier: "NORMAL", projection_id: "agent_move", line, ...extra,
});
function permutations<T>(items: T[]): T[][] {
  if (!items.length) return [[]];
  return items.flatMap((item, i) => permutations(items.filter((_, j) => i !== j)).map(rest => [item, ...rest]));
}
function select(candidates: WatchEvent[]) {
  return selectNotableEvent({ freshness: "fresh", players_present: 2, candidates });
}

describe("#784 WATCH selection repeatability", () => {
  it("ranks equal-sequence candidates by projection then literal line independently of input order", () => {
    const candidates = [event(10, "Zulu"), event(10, "Alpha"), event(10, "Other", { projection_id: "trade" })];
    for (const order of permutations(candidates)) expect(select(order).line).toBe("Alpha");
  });

  it("selects the highest-ranked concrete deed instead of the first transport entry when replacing ambient news", () => {
    const candidates = [
      event(12, "Ambient", { tier: "NOTABLE", projection_id: "ambient" }),
      event(10, "Older deed", { actor_label: "Wren", room_id: "room.market" }),
      event(11, "Newer deed", { actor_label: "Finch", room_id: "room.market" }),
    ];
    for (const order of permutations(candidates)) expect(select(order).line).toBe("Newer deed");
  });
});
