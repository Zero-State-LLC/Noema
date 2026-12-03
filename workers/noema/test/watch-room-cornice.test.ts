import { describe, expect, it } from "vitest";
import { districtCornice } from "../src/watch-room-stage-client.js";
// @ts-expect-error The Worker ships Three as a browser-only JavaScript dependency.
import { BoxGeometry, Matrix4, MeshStandardMaterial } from "three";

describe("WATCH room cutaway elevations", () => {
  it("gives all ten districts distinct, bounded silhouettes in two shared-geometry draws", () => {
    const geometry = new BoxGeometry();
    const body = new MeshStandardMaterial();
    const trim = new MeshStandardMaterial();
    const profiles = new Set<string>();
    for (const kind of ["generator", "relay", "archive", "civic", "transit", "foundry", "storage", "vault", "outer", "frontier"]) {
      const batches = districtCornice(kind, geometry, body, trim);
      expect(batches).toHaveLength(2);
      const [ribs, caps] = batches;
      expect(ribs.material).toBe(body);
      expect(caps.material).toBe(trim);
      expect(ribs.count).toBe(caps.count);
      expect(ribs.count).toBeLessThanOrEqual(36);
      const profile = [];
      for (const batch of batches) {
        expect(batch.geometry).toBe(geometry);
        for (let i = 0; i < batch.count; i++) {
          const pose = new Matrix4();
          batch.getMatrixAt(i, pose);
          const [, , , , , height, , , , , , , x, y, z] = pose.elements;
          expect(pose.determinant()).toBeGreaterThan(0);
          expect(y - height / 2).toBeGreaterThan(4.59);
          expect(y + height / 2).toBeLessThan(6.5);
          expect(x < -8 || z < -7).toBe(true);
          if (batch === ribs) profile.push(height);
        }
        batch.dispose();
      }
      profiles.add(profile.join(","));
    }
    expect(profiles.size).toBe(10);
    geometry.dispose();
    body.dispose();
    trim.dispose();
  });
});
