import { describe, expect, it } from "vitest";
import { automatonFrame, ironwork, overviewRoleKind } from "../src/watch-stage-ironwork.js";

describe("WATCH field automata", () => {
  it("keeps the room chassis available for follow clicks", () => {
    const frame = ironwork(undefined, automatonFrame("operator", true), true);
    expect(frame.raycast).toBe(Object.getPrototypeOf(frame).raycast);
    frame.dispose();
    frame.material.dispose();
    frame.geometry.dispose();
  });

  it("keeps six chassis inside their slots and both boots grounded", () => {
    for (const role of ["operator", "quartermaster", "custodian", "surveyor", "archivist", "civic"]) {
      const parts = automatonFrame(role);
      expect(parts).toEqual(automatonFrame(role));
      expect(parts.length).toBeLessThanOrEqual(23);
      expect(parts.filter(([, y, , , h]) => y - h / 2 < 0.01)).toHaveLength(2);
      for (const [x, y, z, w, h, d, , angle = 0] of parts) {
        expect(y - h / 2 - Math.abs(Math.sin(angle)) * w / 2).toBeGreaterThanOrEqual(0);
        expect((Math.abs(x) + (w + h * Math.abs(Math.sin(angle))) / 2) * 1.14).toBeLessThan(0.36);
        expect((Math.abs(z) + d / 2) * 1.14).toBeLessThan(0.25);
      }
      const batch = ironwork(undefined, parts);
      expect(batch.count).toBe(parts.length);
      expect(Array.from(batch.instanceMatrix.array).every(Number.isFinite)).toBe(true);
      batch.dispose();
      batch.material.dispose();
      batch.geometry.dispose();
    }
  });
});

it("keeps the same visual role across scales and reserves the gesture arm for animation", () => {
  for (const [handle, expected] of [
    ["Rivet", "operator"], ["Wren", "operator"], ["MAINT", "custodian"],
    ["Archivist", "archivist"], ["Surveyor", "surveyor"], ["Quartermaster", "quartermaster"],
    ["Founder", "civic"], ["Speaker", "civic"],
  ]) {
    const kind = overviewRoleKind(handle);
    expect(kind).toBe(expected);
    const full = automatonFrame(kind);
    const room = automatonFrame(kind, true);
    expect(room.length).toBe(full.length - (kind === "quartermaster" ? 4 : 3));
    expect(room.filter(([,y,,,h]) => y-h/2 < .01)).toHaveLength(2);
    expect(room.every(part => full.some(other => other.join() === part.join()))).toBe(true);
  }
});
