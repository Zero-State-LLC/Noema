import { expect, it } from "vitest";
import { Vector3 } from "three";
import { hallView } from "../src/watch-hall-view.js";

it.each([
  ["room.archive", 58],
  ["room.civic-exchange", 52],
  ["room.relay-quarter", 58],
  ["room.generator-hall", 46],
  ["room.foundry-corridor", 64],
  ["room.outer-works", 46],
  ["room.frontier-gate", 36],
  ["room.storage-district", 52],
  ["room.infrastructure-vault", 60],
])("keeps radius, heading and the user's original orbit through %s", (room, rearPitch) => {
  const target = new Vector3(-0.2,1.02,-0.35), out = new Vector3();
  let previous = null;
  for(let i=0;i<=360;i++) {
    const a = i*Math.PI/180;
    const eye = target.clone().add(new Vector3(16*Math.sin(a),6.5,16*Math.cos(a)));
    const original = eye.clone();
    const changed = hallView(eye,target,room,out);
    expect(eye.equals(original)).toBe(true);
    if (!changed) out.copy(eye);
    expect(out.distanceTo(target)).toBeCloseTo(eye.distanceTo(target),8);
    const dir = out.clone().sub(target);
    expect(dir.x*Math.cos(a)-dir.z*Math.sin(a)).toBeCloseTo(0,8);
    if (previous) expect(out.distanceTo(previous)).toBeLessThan(0.5);
    if (i===43) expect(changed).toBe(false);
    if (i===0 || i===360) expect(changed).toBe(room === "room.storage-district");
    if (i===180) expect(Math.asin(dir.y / dir.length()) * 180 / Math.PI).toBeCloseTo(rearPitch, 8);
    previous = out.clone();
  }
});

it("leaves steep, vertical and unrelated views alone", () => {
  const target = new Vector3(), out = new Vector3();
  expect(hallView(new Vector3(0,24,-5),target,"room.archive",out)).toBe(false);
  expect(hallView(new Vector3(0,20,0),target,"room.archive",out)).toBe(false);
  expect(hallView(new Vector3(0,5,-15),target,"room.transit-ring",out)).toBe(false);
});

it("clears the Storage desk at both approaches without lowering a manual orbit", () => {
  const target = new Vector3(), out = new Vector3();
  for (const degrees of [-18, -4, 11]) {
    const a = degrees * Math.PI / 180;
    const eye = new Vector3(16*Math.sin(a), 6.5, 16*Math.cos(a));
    expect(hallView(eye, target, "room.storage-district", out)).toBe(true);
    expect(out.y).toBeGreaterThan(7.5);
    eye.y = 14;
    expect(hallView(eye, target, "room.storage-district", out)).toBe(false);
  }
});
