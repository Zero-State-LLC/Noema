import { expect, it } from "vitest";
import { idleFollowOffset, arrivalPose, boardingSpot, gateHeight, gateWaypoint, blocksFollowView, roomPositions } from "../src/watch-room-blocking.js";

it("reserves distinct standing positions for crowded and shared workstations", () => {
  for (const target of [null, { x: 0, z: 0 }, { x: 7, z: 6 }]) {
    const reserve = roomPositions();
    const spots = Array.from({ length: 20 }, () => reserve(target, null));
    for (const [i, [x, z]] of spots.entries()) {
      expect(Math.abs(x)).toBeLessThanOrEqual(6.7);
      expect(Math.abs(z)).toBeLessThanOrEqual(5.7);
      for (const [a, b] of spots.slice(0, i)) expect(Math.hypot(x - a, z - b)).toBeGreaterThanOrEqual(1.2);
    }
  }
});

it("holds prior plaza positions when a neighbor leaves and gives newcomers the vacancy", () => {
  const first = roomPositions();
  const [vacancy, ...rest] = Array.from({ length: 6 }, () => first(null, null));
  const update = roomPositions();
  for (const [tx, tz] of rest.reverse()) expect(update(null, { tx, tz })).toEqual([tx, tz]);
  expect(update(null, null)).toEqual(vacancy);
});

it("keeps initial and reduced-motion poses stationary and bounds arrival steps", () => {
  const reserve = roomPositions();
  for (let i = 0; i < 16; i++) {
    const [x, z] = reserve(null, null);
    expect(arrivalPose(x, z, false, i)).toEqual([x, z]);
    const [sx, sz] = arrivalPose(x, z, true, i);
    expect(Math.abs(sz)).toBeLessThan(6);
    expect(Math.hypot(sx - x, sz - z)).toBeLessThan(1);
  }
});

it("keeps neighbors apart through staggered arrivals, including a stationary resident", () => {
  for (const target of [null, { x: 6.5, z: 5.6 }, { x: 0, z: 0 }]) {
    const reserve = roomPositions();
    const paths = Array.from({ length: 20 }, (_, i) => {
      const [x, z] = reserve(target, null);
      const [, start] = arrivalPose(x, z, i !== 0, i);
      return [x, z, start];
    });
    for (const [i, [x, z, start]] of paths.entries()) {
      for (const [a, b, other] of paths.slice(0, i)) {
        // Shortest distance between the two complete parallel paths.
        expect(Math.hypot(x - a, Math.max(0, b - start, z - other))).toBeGreaterThanOrEqual(0.81);
      }
    }
  }
});

it("keeps shared workstation assignments after a departure, including overflow spots", () => {
  const target = { x: 3, z: 2 };
  const initial = roomPositions();
  const spots = Array.from({ length: 8 }, () => initial(target, null));
  const refresh = roomPositions();
  for (const [tx, tz] of spots.slice(1)) {
    expect(refresh({ ...target }, { tx, tz, targetEnt: target })).toEqual([tx, tz]);
  }
});

it("keeps residents out of occupied machine slots", () => {
  const machine = { x: -4.8, z: -1.6 };
  const reserve = roomPositions([machine]);
  for (let i = 0; i < 12; i++) {
    const [x, z] = reserve(i < 8 ? null : machine, null);
    expect(Math.hypot(x - machine.x, z - machine.z)).toBeGreaterThanOrEqual(1.2);
  }
});

it("moves an idle resident clear of the Foundry bench when its anchor loads late", () => {
  const bench = { x: 3.9 * 1.31, z: 3.28 * 1.39 };
  const reserve = roomPositions([], [bench]);
  const [x, z] = reserve(null, { tx: 4.3, tz: 3.8 });
  expect(Math.hypot(x - bench.x, z - bench.z)).toBeGreaterThanOrEqual(1.85);
});

it("avoids a resident in the repair sightline but allows clear and elevated views", () => {
  const subject = { x: 1, y: 1.16, z: 2 };
  const camera = { x: 6, y: 3.66, z: 2 };
  expect(blocksFollowView(subject, camera, { x: 2.3, z: 2.2 })).toBe(true);
  expect(blocksFollowView(subject, camera, { x: 2.3, z: 3.2 })).toBe(false);
  expect(blocksFollowView(subject, camera, { x: 0, z: 2 })).toBe(false);
  expect(blocksFollowView(subject, camera, { x: 4, z: 2 })).toBe(false);
});

it("keeps the coach inspector on the platform and reserves it only once", () => {
  const anchor = { x: -4, z: 4.1 };
  const serviceSpot = boardingSpot("room.transit-ring", "coach", anchor);
  const coach = { ...anchor, serviceSpot };
  const reserve = roomPositions([coach]);
  const [x, z] = reserve(coach);
  expect(x).toBeCloseTo(-3.7);
  expect(z).toBeCloseTo(1.75);
  expect(reserve(coach)).not.toEqual(serviceSpot);
  expect(boardingSpot("room.archive", "coach", anchor)).toBeUndefined();
});

it("keeps idle residents outside the dispatch counter without losing the service position", () => {
  const dispatch = { x: 0, z: 6.116 };
  const desk = { x: 0, z: 5.056, clearance: 1.4 };
  const reserve = roomPositions([dispatch], [desk]);
  const [x, z] = reserve(dispatch, null);
  expect(Math.hypot(x, z - dispatch.z)).toBeLessThan(1.5);
  for (let i = 0; i < 5; i++) {
    const [a, b] = reserve(null, null);
    expect(Math.hypot(a, b - desk.z)).toBeGreaterThanOrEqual(desk.clearance);
  }
});

it("approaches the Boundary instrument on five rising treads and leaves the same way", () => {
  const room = "room.frontier-gate";
  const center = 3.86 * 1.31;
  const spot = boardingSpot(room, "boundary", { x: center, z: -2.12 * 1.39 })!;
  const [x, z] = spot;
  expect(gateWaypoint(room, -2.8, 2.6, x, z)).toEqual([center, 0]);
  expect(gateWaypoint(room, center, 0, x, z)).toBeNull();
  expect(gateWaypoint(room, x, z, -2.8, 2.6)).toEqual([center, 0]);
  expect(gateWaypoint(room, center, 0, -2.8, 2.6)).toBeNull();
  expect(gateHeight(room, x, z)).toBeCloseTo(0.84);
  for (let i = 0; i < 5; i++) {
    const tread = -(0.43 + i * 0.23) * 1.39;
    expect(gateHeight(room, center, tread)).toBeCloseTo(0.129 + i * 0.134);
    expect(gateHeight(room, -center, tread)).toBeCloseTo(0.129 + i * 0.134);
    expect(gateHeight(room, 0, tread)).toBe(0);
  }
  expect(gateHeight("room.archive", x, z)).toBe(0);
  expect(gateWaypoint("room.archive", x, z, 0, 0)).toBeNull();
});

it("keeps unassigned Transit Ring arrivals clear of the coach without moving returning residents", () => {
  const room = "room.transit-ring";
  const reserve = roomPositions([], [], room);
  const first = reserve(null, null);
  expect(first).toEqual([1.45, -0.65]);
  const next = reserve(null, null);
  expect(Math.hypot(next[0] - first[0], next[1] - first[1])).toBeGreaterThanOrEqual(1.2);
  expect(roomPositions([], [], room)(null, { tx: 2.8, tz: 1.4 })).toEqual([2.8, 1.4]);
  expect(roomPositions([], [{ x: first[0], z: first[1] }], room)(null, null)).not.toEqual(first);
  expect(roomPositions([], [], "room.archive")(null, null)).toEqual([-2.8, 2.6]);
  const coach = { x: -4, z: 4, serviceSpot: [-3.7, 1.65] };
  expect(roomPositions([coach], [], room)(coach, null)).toEqual(coach.serviceSpot);
});

it("frames idle faces below the brim without clipping boots or changing the dolly distance", () => {
  for (const portrait of [false, true]) {
    const [x, y, z] = idleFollowOffset(portrait, "vellum");
    const pitch = Math.atan2(y, z);
    const previous = portrait ? Math.hypot(2.2, 5.2) : Math.hypot(1.65, 4);
    expect(Math.hypot(x, y, z)).toBeCloseTo(previous, 1);
    expect(pitch * 180 / Math.PI).toBeGreaterThan(13);
    expect(Math.atan2(1.16 + y - 1.84, z) * 180 / Math.PI).toBeLessThan(9);
    // Both chassis ends fit inside the 36-degree vertical field of view.
    for (const height of [0, 2.32]) {
      expect(Math.abs(Math.atan2(1.16 + y - height, z) - pitch)).toBeLessThan(Math.PI / 10);
    }
  }
});

it("keeps Aphelia's idle camera just below the brim and inside the orbit limit", () => {
  for (const portrait of [false, true]) {
    const [x, y, z] = idleFollowOffset(portrait, "aphelia");
    expect(1.16 + y).toBeLessThan(1.84);
    expect(Math.atan2(y, z) * 180 / Math.PI).toBeGreaterThan(5);
    expect(Math.hypot(x, y, z)).toBeCloseTo(Math.hypot(...idleFollowOffset(portrait, "rivet")), 1);
  }
});

it("reserves Civic's medallion once and preserves merchant service positions", () => {
  const room = "room.civic-exchange";
  const reserve = roomPositions([], [], room);
  expect(reserve(null, null)).toEqual([0, 0.65]);
  expect(reserve(null, null)).not.toEqual([0, 0.65]);
  expect(roomPositions([], [{x:0,z:0.65}], room)(null,null)).not.toEqual([0, 0.65]);
  const stall = { x: 4, z: -2, serviceSpot: [4, -0.6] };
  expect(roomPositions([], [], room)(stall, null)).toEqual(stall.serviceSpot);
});
