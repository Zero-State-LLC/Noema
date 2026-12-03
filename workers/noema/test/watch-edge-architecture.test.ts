import { expect, it } from "vitest";
import { craneTruss, gateApproach, markerHeight } from "../src/watch-edge-architecture.js";
import { ironwork } from "../src/watch-stage-ironwork.js";

it("batches static district detail without intercepting resident or exit clicks", () => {
  for (const build of [craneTruss, gateApproach]) {
    const parts = build();
    expect(parts).toEqual(build());
    expect(parts.length).toBeLessThanOrEqual(64);
    const mesh = ironwork(undefined, parts);
    expect(mesh.count).toBe(parts.length);
    expect(Array.from(mesh.instanceMatrix.array).every(Number.isFinite)).toBe(true);
    const hits: unknown[] = [];
    mesh.raycast({}, hits);
    expect(hits).toEqual([]);
    mesh.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("keeps the approach open for the actual north exit", () => {
  for (const [x, y, , w, h, , , angle = 0] of gateApproach()) {
    const bottom = y - (Math.abs(Math.cos(angle)) * h + Math.abs(Math.sin(angle)) * w) / 2;
    if (bottom > 2.9 || y + h / 2 < 0.06) continue;
    expect(Math.abs(x) - w / 2).toBeGreaterThan(1);
  }
});

it("suspends the spreader over the pad, clear of residents", () => {
  const radius = Math.hypot(5, 2.8);
  const end = craneTruss().filter(([x]) => Math.abs(x - radius) < 0.02);
  expect(end.length).toBeGreaterThanOrEqual(5);
  for (const [, y, , , h] of end) expect(y - h / 2).toBeGreaterThan(1.9);
});

it("keeps selection rings visible over the pad and gate approach", () => {
  expect(markerHeight("outer")).toBeGreaterThan(0.04 + 2.9 * 0.036);
  for (const [, y, , , h] of gateApproach()) {
    if (y < 0.1) expect(markerHeight("frontier")).toBeGreaterThan(y + h / 2);
  }
  expect(markerHeight("archive")).toBe(0.025);
});
