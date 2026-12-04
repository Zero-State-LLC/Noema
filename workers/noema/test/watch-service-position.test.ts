import { expect, it } from "vitest";
import { roomPositions } from "../src/watch-room-blocking.js";
it("reserves the flywheel service position once and keeps the next visitor clear", () => {
  const machine = { x: 4.43, z: -2.45, serviceSpot: [4.66,-1.19] };
  const reserve = roomPositions([machine]);
  const first = reserve(machine, null);
  expect(first).toEqual(machine.serviceSpot);
  const second = reserve(machine, null);
  expect(Math.hypot(second[0]-first[0],second[1]-first[1])).toBeGreaterThanOrEqual(1.2);
});
