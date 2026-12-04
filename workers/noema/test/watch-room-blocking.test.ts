import { expect, it } from "vitest";
import { arrivalPose, boardingSpot, blocksFollowView, roomPositions } from "../src/watch-room-blocking.js";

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
