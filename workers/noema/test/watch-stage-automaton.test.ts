import { describe, expect, it } from "vitest";
import { automatonFrame, ironwork } from "../src/watch-stage-ironwork.js";

describe("WATCH field automata", () => {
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
