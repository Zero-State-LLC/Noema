import { expect, it } from "vitest";
import { movePulse, replayClock } from "../src/watch-room-replay.js";

it("shows a stable UTC clock across midnight and omits invalid times", () => {
  expect(replayClock(Date.UTC(2026, 11, 4, 0, 3, 5))).toBe("00:03:05 UTC");
  for (const t of [NaN, Infinity, 1e20, undefined]) expect(replayClock(t)).toBe("");
});

it("damps two movement pulses on the event clock without restarting on refresh", () => {
  const at = 1800000000000;
  const peak = movePulse(at, at + 1500);
  expect(peak).toBeGreaterThan(0.8);
  expect(movePulse(at, at + 4500)).toBeLessThan(peak);
  expect(movePulse(at, at + 3000)).toBeCloseTo(0);
  for (const offset of [-1, 0, 6000, 60000]) expect(movePulse(at, at + offset)).toBe(0);
  expect(movePulse(undefined, at)).toBe(0);
});
