import { describe, expect, it } from "vitest";
import { escarpmentAtlas, vaultColumns, basinUvScale, cliffProfile, paintMineralFans, clearOfRoutes, sedimentAtlas } from "../src/watch-stage-geology.js";
import { mulberry32 } from "../src/watch-stage-craft.js";

describe("WATCH overview geology", () => {
  it("concentrates texture detail in the basin without folds or repeated tiles", () => {
    expect(8 * basinUvScale(8)).toBeGreaterThan(0.25);
    expect(64 * basinUvScale(64)).toBeCloseTo(0.5);
    let previous = 0;
    for (let radius = 1; radius <= 91; radius++) {
      const projection = radius * basinUvScale(radius);
      expect(projection).toBeGreaterThan(previous);
      expect(Math.min(64, radius) * basinUvScale(radius)).toBeLessThanOrEqual(0.5);
      previous = projection;
    }
  });

  it("closes both canyon sweeps outside the carved settlement basin", () => {
    for (const params of [[16.8, 22, 0.72, 0.95, 0.4], [21.4, 28.4, 1.45, 1.55, 2.1]] as const) {
      const profile = (angle: number) => cliffProfile(angle, ...params);
      const start = profile(0);
      const end = profile(2 * Math.PI);
      start.forEach((point, i) => point.forEach((value, j) => expect(value).toBeCloseTo(end[i][j], 8)));
      for (let i = 0; i < 192; i++) {
        const section = profile(i * Math.PI / 96);
        expect(section.length).toBe(start.length);
        expect(section.every(([radius, height]) => radius > 15.8 && Number.isFinite(height))).toBe(true);
        expect(section[0][1]).toBeLessThan(-0.15);
        expect(section.at(-1)![1]).toBeLessThan(-0.15);
      }
    }
  });

  it("registers relief to pigment and keeps a clear centre on every redraw", () => {
    function trace() {
      const points: number[] = [];
      function visit(x: number, y: number) { points.push(Math.hypot(x - 256, y - 256)); }
      return { points, beginPath() {}, moveTo: visit, lineTo: visit, stroke() {} };
    }
    const pigment = trace();
    const relief = trace();
    const redraw = trace();
    paintMineralFans(pigment, relief, mulberry32(1669));
    paintMineralFans(redraw, trace(), mulberry32(1669));
    expect(pigment.points.length).toBeGreaterThan(0);
    expect(pigment.points).toEqual(relief.points);
    expect(pigment.points).toEqual(redraw.points);
    expect(Math.min(...pigment.points)).toBeGreaterThan(20);
    expect(Math.max(...pigment.points)).toBeLessThan(201);
  });
});


it("keeps rock clusters away from route spans, endpoints and collapsed routes", () => {
  const a = { x: -2, z: -2 }, b = { x: 2, z: 2 };
  expect(clearOfRoutes(0, .1, .5, [[a,b]])).toBe(false);
  expect(clearOfRoutes(2.1, 2, .5, [[a,b]])).toBe(false);
  expect(clearOfRoutes(2, -2, .5, [[a,b]])).toBe(true);
  expect(clearOfRoutes(-2, -2, .5, [[a,a]])).toBe(false);
});

it("bakes repeatable opaque, registered terrain layers with warm and cool minerals", () => {
  const layers = sedimentAtlas(32, mulberry32(9021));
  expect(layers).toEqual(sedimentAtlas(32, mulberry32(9021)));
  for (const layer of layers) {
    expect(layer).toHaveLength(4096);
    expect(layer.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true);
  }
  const [rgb] = layers;
  expect(rgb.some((r,i) => i % 4 === 0 && r > rgb[i+2])).toBe(true);
  expect(rgb.some((r,i) => i % 4 === 0 && r < rgb[i+2])).toBe(true);
});

it("keeps Vault columns clear of all four landings and inside the previous footprint", () => {
  const columns = vaultColumns(mulberry32(38171));
  expect(columns).toHaveLength(48);
  expect(columns).toEqual(vaultColumns(mulberry32(38171)));
  for (const { x, z, radius, height } of columns) {
    expect(Math.min(Math.abs(x), Math.abs(z)) - radius).toBeGreaterThan(0.5);
    expect(Math.max(Math.abs(x), Math.abs(z)) + radius).toBeLessThan(2.08);
    expect(height).toBeGreaterThan(0.48);
  }
});

it("wraps a repeatable opaque foundation texture with distinct iron seams", () => {
  const pixels = escarpmentAtlas(32, mulberry32(1109));
  expect(pixels).toEqual(escarpmentAtlas(32, mulberry32(1109)));
  expect(pixels.length).toBe(32*32*4);
  expect(pixels.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
  for (let i = 0; i < pixels.length; i += 128) {
    expect(pixels.slice(i, i+4)).toEqual(pixels.slice(i+124, i+128));
  }
  expect(pixels.some((v,i) => i % 4 === 0 && v - pixels[i+2] > 50)).toBe(true);
});
