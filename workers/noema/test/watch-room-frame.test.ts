import { describe, expect, it } from "vitest";
import { basaltOutcrop, districtFrame } from "../src/watch-room-stage-client.js";
// @ts-expect-error Three is packaged as a JavaScript dependency in the browser.
import { BoxGeometry, Matrix4 } from "three";

describe("WATCH static cutaway architecture", () => {
  it("shares the frame geometry and keeps projected portals clear in every district", () => {
    const unit = new BoxGeometry();
    for (const kind of ["generator", "relay", "archive", "civic", "transit", "foundry", "storage", "vault", "outer", "frontier"]) {
      const frame = districtFrame(kind, unit);
      expect(frame.geometry).toBe(unit);
      expect(frame.count).toBeLessThanOrEqual(240);
      expect(frame.castShadow && frame.receiveShadow).toBe(true);
      const m = new Matrix4();
      for (let i = 0; i < frame.count; i++) {
        frame.getMatrixAt(i, m);
        expect(m.determinant()).toBeGreaterThan(0);
        const [x, y, z] = m.elements.slice(12, 15);
        if (y > 0) expect(Math.min(Math.abs(x), Math.abs(z))).toBeGreaterThan(2.5);
      }
      frame.dispose();
      frame.material.dispose();
    }
    unit.dispose();
  });

  it("uses a bounded, fully shaded nondegenerate rock mesh with upward caps", () => {
    const geometry = basaltOutcrop();
    const { position, normal, color } = geometry.attributes;
    expect(position.count).toBe(7 * (5 * 6 + 3));
    expect(color.count).toBe(position.count);
    for (let i = 0; i < position.count; i++) {
      expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1);
      if (i % 33 >= 30) expect(normal.getY(i)).toBeGreaterThan(0);
    }
    geometry.dispose();
  });
});
