import { expect, it } from "vitest";
import { coveredByControls, crossesLabel, crossesStem, residentStem } from "../src/watch-room-leaders.js";

const chip = { left: 40, right: 100, top: 30, bottom: 50 };
it("ends on the nearest capsule edge without covering the resident", () => {
  expect(residentStem(70, 90, chip, 160, 120)).toEqual([70, 87, 70, 50]);
  expect(residentStem(70, 5, chip, 160, 120)).toEqual([70, 8, 70, 30]);
  expect(residentStem(10, 40, chip, 160, 120)).toEqual([13, 40, 40, 40]);
  expect(residentStem(140, 40, chip, 160, 120)).toEqual([137, 40, 100, 40]);
  const [, , x, y] = residentStem(20, 10, chip, 160, 120)!;
  expect(Math.hypot(x - 50, y - 40)).toBeCloseTo(10);
});
it("avoids stems for nearby labels, offscreen residents and unmeasured boxes", () => {
  for (const [x, y] of [[70, 56], [70, 40], [-1, 40], [161, 40], [70, 121], [70, -1], [NaN, 0]]) {
    expect(residentStem(x, y, chip, 160, 120)).toBeNull();
  }
  expect(residentStem(70, 90, { ...chip, right: 40 }, 160, 120)).toBeNull();
});

it("detects occluded stems without rejecting clear diagonal or parallel paths", () => {
  expect(crossesLabel(70, 90, 70, 10, chip)).toBe(true);
  expect(crossesLabel(0, 40, 150, 40, chip)).toBe(true);
  expect(crossesLabel(10, 10, 110, 62, chip)).toBe(true);
  expect(crossesLabel(10, 10, 10, 90, chip)).toBe(false);
  expect(crossesLabel(10, 10, 45, 90, chip)).toBe(false);
  expect(crossesLabel(70, 55, 70, 90, chip)).toBe(false);
});

it("avoids crossed leader paths but permits parallel and shared endpoints", () => {
  expect(crossesStem(0, 0, 20, 20, 20, 0, 0, 20)).toBe(true);
  expect(crossesStem(0, 0, 20, 20, 10, 0, 30, 20)).toBe(false);
  expect(crossesStem(0, 0, 20, 20, 20, 20, 20, 0)).toBe(false);
});

it("keeps neighbors beside the toolbar visible at the same height", () => {
  const strip = { left: 14, top: 262, right: 329, bottom: 308 };
  expect(coveredByControls(320, 285, strip)).toBe(true);
  expect(coveredByControls(335, 285, strip)).toBe(true);
  expect(coveredByControls(340, 285, strip)).toBe(false);
  expect(coveredByControls(170, 240, strip)).toBe(false);
  expect(coveredByControls(320, 285, null)).toBe(false);
});

it("checks the line to the rounded edge when the center path misses a neighbor", () => {
  const neighbor = { left: 48, right: 52, top: 64, bottom: 72 };
  const [x, y, endX, endY] = residentStem(50, 90, chip, 160, 120)!;
  expect(crossesLabel(50, 90, 70, 40, neighbor)).toBe(false);
  expect(crossesLabel(x, y, endX, endY, neighbor)).toBe(true);
});
