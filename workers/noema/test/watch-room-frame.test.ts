import { describe, expect, it } from "vitest";
import { basaltOutcrop, districtFrame, inspectionAngle, inspectionFace, inspectionRadius } from "../src/watch-room-stage-client.js";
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

it("shows the station cue only during the inspection and tracks clip time", () => {
  const target = { x: 4, z: -1 };
  const worker = { x: 4, z: 1, clipDuration: 2.5, actionRemaining: 2.5 };
  expect(inspectionAngle({ ...worker, pendingAction: {} }, target)).toBeNull();
  expect(inspectionAngle(worker, target)).toBe(0);
  expect(inspectionAngle({ ...worker, actionRemaining: 1.5 }, target)).toBeCloseTo(0.55);
  expect(inspectionAngle({ ...worker, actionRemaining: 0 }, target)).toBeNull();
  expect(inspectionAngle({ ...worker, actionRemaining: -0.02 }, target)).toBeNull();
});

it("keeps the station arc clear of follower rings even at the room edge", () => {
  const station = { x: 2, z: -1 };
  for (const radius of [0.54, 0.66]) {
    for (const distance of [1.2, 1.35, 1.402, 2.37]) {
      const actor = { x: station.x + distance, z: station.z };
      const arc = inspectionRadius(actor, station, radius);
      expect(arc).toBeGreaterThan(0);
      expect(arc).toBeLessThanOrEqual(0.76);
      expect(distance - radius - arc).toBeGreaterThan(0.1399);
    }
  }
  expect(inspectionRadius(station, station, 0.66)).toBe(0);
});

it("anchors the scan to the encoder spindle and the platform side of the coach", () => {
  const scale = { x: 1.31, z: 1.39 };
  const reel = inspectionFace("room.relay-quarter", "field encoder", scale)!;
  expect(reel.x / scale.x).toBeCloseTo(-0.48);
  expect(reel.z / scale.z).toBeGreaterThan(0.503);
  expect(reel.y).toBeCloseTo(1.608);
  const panel = inspectionFace("room.transit-ring", "coach", scale)!;
  expect(panel.x).toBeGreaterThan(0);
  expect(panel.z).toBeLessThan(0);
  expect(Math.hypot(panel.x / scale.x, panel.z / scale.z)).toBeCloseTo(0.57);
  expect(panel.y - panel.radius).toBeGreaterThan(1.17);
  expect(panel.y + panel.radius).toBeLessThan(1.89);
  expect(inspectionFace("room.transit-ring", "field encoder", scale)).toBeNull();
  expect(inspectionFace("room.archive", "coach", scale)).toBeNull();
});
