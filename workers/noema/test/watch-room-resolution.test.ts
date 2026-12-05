import { describe, it, expect } from "vitest";
import { roomResolution } from "../src/watch-room-resolution.js";

function clock(dpr: number) {
  const policy = roomResolution(dpr);
  let now = 0;
  policy.sample(now);
  return { policy, run(frames: number, gap: number) {
    let changes = 0;
    for (let i = 0; i < frames; i++) if (policy.sample(now += gap)) changes++;
    return changes;
  }};
}

describe("WATCH room render scale", () => {
  it("keeps native detail through transient stalls and 30 Hz pacing", () => {
    const { policy, run } = clock(3);
    expect(run(7, 90)).toBe(0);
    expect(run(300, 1000 / 30)).toBe(0);
    expect(policy.ratio).toBe(2);
  });
  it("bounds high-density work, cools down and recovers after sustained headroom", () => {
    const { policy, run } = clock(2);
    expect(run(8, 50)).toBe(1);
    expect(policy.ratio).toBe(1.75);
    expect(run(39, 50)).toBe(0);
    expect(run(240, 50)).toBe(3);
    expect(policy.ratio).toBe(1);
    expect(run(119, 16)).toBe(0);
    expect(run(1, 16)).toBe(1);
    expect(run(1000, 16)).toBe(3);
    expect(policy.ratio).toBe(2);
  });
  it("responds to severe DPR 2 stalls interleaved with fast compositor callbacks", () => {
    const { policy, run } = clock(2);
    for (const gap of [1254, 22, 1614, 1875]) run(1, gap);
    expect(policy.ratio).toBe(1.5);
    for (const gap of [54, 1166, 579, 2711, 1040, 1163, 1211]) run(1, gap);
    expect(policy.ratio).toBe(1);
  });
  it("counts stalls at positions 1, 3 and 5 but expires the first by position 6", () => {
    const inside = clock(2), outside = clock(2);
    for (const gap of [200, 16, 200, 16, 200]) inside.run(1, gap);
    for (const gap of [200, 16, 200, 16, 16, 200]) outside.run(1, gap);
    expect(inside.policy.ratio).toBe(1.5);
    expect(outside.policy.ratio).toBe(2);
  });
  it("expires isolated stalls", () => {
    const { policy, run } = clock(2);
    for (let i = 0; i < 10; i++) { run(1, 400); run(4, 17); }
    expect(policy.ratio).toBe(2);
  });
  it("restores detail on a 30 Hz display despite isolated missed frames", () => {
    const { policy, run } = clock(1);
    run(8, 50);
    run(20, 100);
    for (let i = 0; i < 4; i++) { run(30, 1000 / 30); run(1, 67); }
    expect(policy.ratio).toBe(1);
  });
  it("ignores suspended time and never increases a low native pixel ratio", () => {
    const { policy, run } = clock(1);
    run(7, 60);
    policy.reset();
    expect(run(1, 300)).toBe(0);
    expect(run(7, 60)).toBe(0);
    expect(run(1, 5000)).toBe(0);
    expect(run(100, 120)).toBe(1);
    expect(policy.ratio).toBe(0.75);
    expect(clock(0.6).run(200, 70)).toBe(0);
  });
});
