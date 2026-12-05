import { expect, it } from "vitest";
import { workshopArcade } from "../src/watch-workshop-arcade.js";

it("keeps workshop bays outside the floor, with a lamp centered on every arch", () => {
  const {iron, lamps} = workshopArcade();
  expect(lamps.map(p => p[0])).toEqual([-8,-4,0,4,8]);
  expect(iron.length + lamps.length).toBeLessThan(180);
  for (const [x,y,z,w,h,d] of [...iron,...lamps]) {
    expect([x,y,z,w,h,d].every(Number.isFinite)).toBe(true);
    expect(Math.min(w,h,d)).toBeGreaterThan(0);
    expect(10 - Math.abs(z) - d/2).toBeGreaterThan(9.4);
  }
  for (const [x,y] of lamps) {
    expect(iron.some(p => p[0] === x && p[1] > y && p[3] > 0.5)).toBe(true);
  }
});
