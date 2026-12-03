import { describe, expect, it } from "vitest";
import { conduitRails, generatorFins, ironwork, relayTruss } from "../src/watch-stage-ironwork.js";

describe("WATCH industrial detail", () => {
  it("keeps the solid and dashed channels clear on flat spans and short ramps", () => {
    for (const length of [0.05, 0.31, 1, 5.3, 25, 100]) {
      const parts = conduitRails(length);
      expect(parts.length).toBeLessThanOrEqual(66);
      for (const [x, , z, width, , depth] of parts) {
        expect(Math.abs(x) - width / 2).toBeGreaterThan(0.045);
        expect(Math.abs(z) + depth / 2).toBeLessThanOrEqual(length / 2);
      }
    }
  });

  it("batches each landmark behind the agent plane without route event materials", () => {
    for (const parts of [generatorFins(), relayTruss()]) {
      expect(parts.every(([, , z, , , d]) => z + d / 2 < 0)).toBe(true);
      const mesh = ironwork(undefined, parts);
      expect(mesh.count).toBe(parts.length);
      expect(mesh.instanceColor?.count).toBe(parts.length);
      expect(mesh.material.userData.routeGlow).toBeUndefined();
      expect(Array.from(mesh.instanceMatrix.array).every(Number.isFinite)).toBe(true);
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });
});
