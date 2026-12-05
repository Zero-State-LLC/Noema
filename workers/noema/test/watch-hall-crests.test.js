import { expect, it } from "vitest";
import { hallCrest } from "../src/watch-hall-crests.js";

it.each(["civic","archive","vault","relay","storage"])("keeps the %s crest against the rear wall and clear of the lintel opening", kind => {
  const metal = [], glass = [];
  hallCrest(kind, metal, glass);
  expect(metal.length + glass.length).toBeLessThan(128);
  expect(glass.length).toBeGreaterThanOrEqual(kind === "storage" ? 5 : 9);
  for (const [x,y,z,w,h,d,color,angle=0] of [...metal,...glass]) {
    expect([x,y,z,w,h,d,color,angle].every(Number.isFinite)).toBe(true);
    expect(Math.min(w,h,d)).toBeGreaterThan(0);
    const jamb = kind === "vault" && Math.abs(x) > 2.4;
    expect(z+d/2).toBeLessThan(jamb ? -5 : -6.2);
    expect(z-d/2).toBeGreaterThan(-7);
    const dx=(w*Math.abs(Math.cos(angle))+h*Math.abs(Math.sin(angle)))/2;
    const dy=(w*Math.abs(Math.sin(angle))+h*Math.abs(Math.cos(angle)))/2;
    if (y-dy < 3.45) expect(Math.abs(x)-dx).toBeGreaterThan(1.68);
  }
});

it("leaves the existing gallery instances untouched in every other district", () => {
  const metal = [[1]], glass = [[2]];
  for (const kind of ["foundry","transit","generator","frontier","outer"]) hallCrest(kind,metal,glass);
  expect(metal).toEqual([[1]]);
  expect(glass).toEqual([[2]]);
});
