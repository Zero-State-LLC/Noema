import { describe, expect, it } from "vitest";
import { buildWatchLive, type WatchSourceEvent } from "../src/watch-live";

const producer = { entity_id: "entity.secret-id", entity_type: "INFRASTRUCTURE",
  label: "production-node", condition: 82, infra_type: "production_node" };
const wear = { sequence: 11, event_type: "ENTITY_UPDATE", payload: {
  field: "condition", operation: "INDUSTRY_WEAR", authorizer: "schedule",
  entity_id: producer.entity_id, cycle: 4, delivered: 1.2378, from: 87, to: 82,
} };
function frame(events: WatchSourceEvent[], extras = {}, override = {}, duplicate = false) {
  const room = { room_id: "room.deck", name: "Deck", description: "", exits: [],
    entities: [{ ...producer, ...override }, ...(duplicate ? [producer] : [])] };
  return buildWatchLive({ world_id: "test.hosted-canonical.ewm-cutover",
    industry_version: "industry/1", sequence: 12, cycle: 4, events, players: [],
    rooms: { "room.deck": room }, ...extras });
}

describe("public service attribution", () => {
  it("limits publication to rounded current delivery and existing condition band", () => {
    const snapshot = frame([wear, { event_type: "BUDGET_CONSUMED", sequence: 12,
      payload: { player_id: "player.hidden", reason: "WAIT_FUEL", cost_paid: {storage: 1} } }]);
    expect(snapshot).toMatchObject({rooms:[{entities:[{industry:{cycle:4,delivered_milli:1238}}]}]});
    expect(JSON.stringify(snapshot)).not.toMatch(/entity.secret-id|player.hidden|cost_paid|WAIT_FUEL|"condition":|1\.2378/);
  });
  it("omits stale, malformed, duplicate, uncommissioned or unattributed service", () => {
    const absent = (view: ReturnType<typeof frame>) => expect(JSON.stringify(view)).not.toContain("delivered_milli");
    for (const delivered of [-1, 0, NaN, Infinity, "1", 2.01, 0.00001])
      absent(frame([{...wear,payload:{...wear.payload,delivered}}]));
    for (const override of [{hidden:true},{in_progress:true},{scar:true},{unclaimed:true},{infra_type:"relay"}])
      absent(frame([wear], {}, override));
    for (const extras of [{cycle:5},{industry_version:undefined},{world_id:"other"},{sequence:10}])
      absent(frame([wear], extras));
    absent(frame([wear, wear]));
    absent(frame([wear], {}, {}, true));
    absent(frame([{...wear,payload:{...wear.payload,authorizer:"claim"}}]));
  });
});
