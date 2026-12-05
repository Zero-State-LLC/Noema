import { expect, it } from "vitest";
import { Vector3 } from "three";
import { hallView } from "../src/watch-hall-view.js";

it.each(["room.archive","room.civic-exchange","room.relay-quarter","room.generator-hall"])("keeps radius, heading and the user's original orbit through %s", room => {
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
    if (i===0 || i===360) expect(changed).toBe(false);
    if (i===180) expect(dir.y).toBeGreaterThan(room === "room.generator-hall" ? 12 : 13);
    previous = out.clone();
  }
});

it("leaves steep, vertical and unrelated views alone", () => {
  const target = new Vector3(), out = new Vector3();
  expect(hallView(new Vector3(0,24,-5),target,"room.archive",out)).toBe(false);
  expect(hallView(new Vector3(0,20,0),target,"room.archive",out)).toBe(false);
  expect(hallView(new Vector3(0,5,-15),target,"room.transit-ring",out)).toBe(false);
});
