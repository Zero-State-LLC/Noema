import { expect, it } from "vitest";
import { Bone, Group } from "three";
import { idleGlance } from "../src/watch-idle-glance.js";

it("returns every resident to the authored quaternion without frame-to-frame drift", () => {
  const starts = new Set();
  for (const id of ["aphelia","cantor","perigee","rivet","tallow","vellum"]) {
    const root = new Group(), head = new Bone();
    head.name = "mixamorigHead";
    root.add(head);
    const glance = idleGlance(root,id);
    head.rotateX(0.28);
    const pose = head.quaternion.clone();
    let first = null, peak = 0;
    for (let n=0;n<600;n++) {
      glance.sample(n/30);
      const angle = pose.angleTo(head.quaternion);
      if (angle > 0.001 && first === null) first = n;
      peak = Math.max(peak, angle);
      if (!n) expect(angle).toBeLessThan(1e-6);
    }
    expect(peak).toBeGreaterThan(0.12);
    expect(peak).toBeLessThan(0.29);
    starts.add(first);
    glance.restore();
    expect(head.quaternion.equals(pose)).toBe(true);
    expect(root.rotation.y).toBe(0);
  }
  expect(starts.size).toBe(6);
});

it("releases the head before an action and ignores missing or unrelated rigs", () => {
  const head = new Bone();
  expect(idleGlance(head,"aphelia")).toBeNull();
  head.name = "mixamorigHead";
  expect(idleGlance(head,"unknown")).toBeNull();
  const gaze = idleGlance(head,"aphelia");
  gaze.sample(1);
  gaze.restore();
  head.rotateY(0.7);
  const authored = head.quaternion.clone();
  gaze.restore();
  expect(head.quaternion.equals(authored)).toBe(true);
});
