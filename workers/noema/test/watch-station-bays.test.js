import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { stationBayVisible, stationSpanBlocked, stationLabelPriority } from "../src/watch-room-stage-client.js";

const bays = ["west", "shed", "east"].map(side => "cutaway_station_" + side);

it("exports three roof groups and a removable West span without public route semantics", () => {
  const bytes = readFileSync(new URL("../public/assets/world/transit-ring-room.glb", import.meta.url));
  const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const parts = doc.nodes.filter(node => node.extras?.cutaway === true);
  expect(parts.map(p => p.name).sort()).toEqual([...bays, "cutaway_station_span"].sort());
  for (const part of parts) {
    expect(part.children.length).toBeGreaterThan(0);
    expect(part.extras.semantic).toBeUndefined();
  }
});

it.each([-1, 1])("opens and restores the three bays separately in direction %i", sign => {
  const state = [true, true, true];
  const changes = [];
  for (let degree = 0; degree <= 360; degree++) {
    const theta = degree * Math.PI / 180;
    const dir = { x: sign * Math.sin(theta), y: 0, z: Math.cos(theta) };
    const next = bays.map((name, i) => stationBayVisible(name, dir, state[i]));
    const changed = next.flatMap((on, i) => on !== state[i] ? [i] : []);
    expect(changed.length).toBeLessThanOrEqual(1);
    changes.push(...changed);
    state.splice(0, 3, ...next);
    if (degree === 180) expect(state).toEqual([false, false, false]);
  }
  expect(state).toEqual([true, true, true]);
  expect(changes).toEqual(sign > 0 ? [2, 1, 0, 2, 1, 0] : [0, 1, 2, 0, 1, 2]);
});

it("holds the previous state at the boundary and restores all roofs from overhead", () => {
  for (const previous of [true, false]) {
    expect(stationBayVisible(bays[1], { x: 0.95, y: 0, z: -0.31 }, previous)).toBe(previous);
    expect(stationBayVisible("cutaway_east_post", { x: 0, y: 0, z: -1 }, previous)).toBe(previous);
  }
  for (const name of bays) expect(stationBayVisible(name, { x: 0, y: 0.9, z: -0.436 }, false)).toBe(true);
});

it("clears the West beam only for a resident behind the opening at beam height", () => {
  const gate = { x: -8, y: 0, z: 0 };
  const resident = { x: 0, y: 0, z: 0 };
  const blocked = (x, y, z, open = false) =>
    stationSpanBlocked({ x, y, z }, gate, resident, open);
  expect(blocked(-16, 4.5, 0)).toBe(true);
  expect(blocked(-16, 6, 0)).toBe(false);
  expect(blocked(16, 4.5, 0)).toBe(false);
  expect(blocked(-16, 0, 0)).toBe(false);
  expect(blocked(-16, 4.5, 2.9)).toBe(false);
  expect(blocked(-16, 4.5, 2.9, true)).toBe(true);
  expect(blocked(-16, 4.5, 3.2, true)).toBe(false);
});

it("prioritizes a lone idle station name without changing follow, crowds or work", () => {
  const room = "room.transit-ring";
  expect(stationLabelPriority(room, 1, null, false)).toBe("33");
  expect(stationLabelPriority(room, 2, null, false)).toBe("28");
  expect(stationLabelPriority(room, 1, {}, false)).toBe("28");
  expect(stationLabelPriority("room.archive", 1, null, false)).toBe("28");
  expect(stationLabelPriority(room, 1, null, true)).toBe("38");
});
