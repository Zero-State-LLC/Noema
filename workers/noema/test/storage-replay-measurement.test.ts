import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { measureReplayCache, reportFixture, jsonBytes, MAX_FIXTURE_BYTES, MAX_EXPANDED_BYTES } from "../scripts/measure-replay-cache.mjs";
import { storageFleet } from "./storage-qualification-fixture";

const fixturePath = "test/fixtures/storage-replay-cache.json";
const reportPath = "test/fixtures/storage-replay-cache-report.json";
afterEach(() => vi.useRealTimers());

describe("slice07 offline replay-cache byte budget artifact", () => {
  it("captures bounded real-handler samples and reproduces the checked-in measurement", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T00:00:00Z"));
    const h = await storageFleet();
    const bounded = (await h.persistedWorld())!;
    bounded.messages = bounded.messages.slice(-20);
    await h.seedWorld(bounded);
    const samples = [];
    for (const [command, args] of [
      ["LOOK", {}], ["INSPECT", { target_id: "entity.fixture.0" }], ["MOVE", { direction: "east" }],
    ] as const) {
      const { result } = await h.send(command, args);
      expect(result.ok, command).toBe(true);
      expect(result.observation).toBeTruthy();
      samples.push({ command, result });
    }
    const world = (await h.persistedWorld())!;
    // Replay-growth scenario excludes the separately tested archive tail.
    world.messages = world.messages.slice(-20);
    world.seen_idempotency = {};
    const fixture = { fixture_kind: "offline-storage-qualification-v1", world, samples };
    expect(jsonBytes(fixture)).toBeLessThan(MAX_FIXTURE_BYTES);
    const current = reportFixture(fixture);
    if (process.env.UPDATE_STORAGE_ARTIFACT === "1") {
      writeFileSync(fixturePath, JSON.stringify(fixture, null, 2) + "\n");
      writeFileSync(reportPath, JSON.stringify(current, null, 2) + "\n");
    }
    const savedFixture = JSON.parse(readFileSync(fixturePath, "utf8"));
    const savedReport = JSON.parse(readFileSync(reportPath, "utf8"));
    expect(reportFixture(savedFixture)).toEqual(savedReport);
    expect(current).toEqual(savedReport);
    const cli = execFileSync(process.execPath, ["scripts/measure-replay-cache.mjs", fixturePath], { encoding: "utf8" });
    expect(JSON.parse(cli)).toEqual(savedReport);
    expect(current.rows.map(row => row.entries)).toEqual([0, 1, 28, 56, 200]);
    expect(current.rows[4].cache_fraction).toBeGreaterThan(0.8);
    expect(current.rows[4].over_budget_bytes).toBeGreaterThan(0);
    expect(current.rows[4].hypothetical_without_observation_world_bytes).toBeLessThan(current.rows[4].world_bytes);
    expect(current.rows[4].exact_split.world_value_bytes).toBe(current.rows[0].world_bytes);
  });

  it("counts UTF-8 bytes and empty/key/punctuation overhead without mutating replay data", () => {
    const world = { players: {}, seen_idempotency: { "p::k": { ok: true, request_id: "é🪨", observation: { text: "雪" } } } };
    const original = structuredClone(world);
    const out = measureReplayCache(world, 32);
    expect(jsonBytes(world)).toBeGreaterThan(JSON.stringify(world).length);
    expect(out.world_bytes).toBe(jsonBytes(world));
    expect(out.cache_incremental_bytes).toBe(out.cache_object_bytes - 2);
    expect(out.over_budget_bytes).toBe(jsonBytes(world) - 32);
    expect(world).toEqual(original);
    expect(measureReplayCache({ seen_idempotency: {} }).result_bytes).toEqual({ min: 0, max: 0, sum: 0 });
    expect(() => measureReplayCache(world, -1)).toThrow("budget");
    expect(() => measureReplayCache({ seen_idempotency: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [i, {}])) })).toThrow("bounded");
    expect(() => measureReplayCache({ seen_idempotency: {}, padding: "x".repeat(MAX_EXPANDED_BYTES) })).toThrow("bounded");
    expect(() => reportFixture({ fixture_kind: "production" })).toThrow("offline fixture marker");
  });
});
