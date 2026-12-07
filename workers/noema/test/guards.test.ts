import { describe, expect, it } from "vitest";
import { clamp01, isPlainObject } from "../src/guards";

describe("isPlainObject", () => {
  it("accepts object literals, parsed JSON and null-prototype objects", () => {
    expect(isPlainObject({ a: 1 })).toBe(true);
    expect(isPlainObject(JSON.parse('{"a":1}'))).toBe(true);
    expect(isPlainObject(structuredClone({ a: 1 }))).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
  });

  it("rejects null, arrays, primitives and class instances", () => {
    for (const value of [null, undefined, [], "x", 1, new Date(0), new Map(), new (class Box {})()]) {
      expect(isPlainObject(value)).toBe(false);
    }
  });
});

describe("clamp01", () => {
  it("clamps into [0, 1]", () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0.25)).toBe(0.25);
    expect(clamp01(3)).toBe(1);
  });
});
