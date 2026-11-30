import { readFileSync } from "node:fs";
import { serialize } from "node:v8";
import { describe, expect, it } from "vitest";
import type { WorldRuntime } from "../src/world-actions";
import { storageFleet } from "./storage-qualification-fixture";

// Unlike older preservation fixtures, this exercises native per-value limits on
// every key and atomic rollback, not a world-key-only JSON approximation.
describe("lossless oversized world persistence (#986)", () => {
  it("retains players, trades and exact receipts across an oversized save and cold restart", async () => {
    const h = await storageFleet();
    const move = (await h.send("MOVE", { direction: "east" }, { idempotency_key: "lossless.once" })).result;
    expect(move.ok).toBe(true);
    const seeded = (await h.persistedWorld())!;
    const fixture = JSON.parse(readFileSync("test/fixtures/storage-replay-cache.json", "utf8"));
    // Keep all 25 messages: the lossless path must not use tail compaction.
    seeded.seen_idempotency = { ...seeded.seen_idempotency, ...Object.fromEntries(Array.from({ length: 56 }, (_, i) => [
      `player.fixture::pressure.${i}`, structuredClone(fixture.samples[i % 3].result),
    ])) };
    await h.seedWorld(seeded);
    expect(serialize(seeded).byteLength).toBeGreaterThan(128 * 1024);
    expect(typeof h.enableSnapshotStorage).toBe("function");
    const controls = h.enableSnapshotStorage(128 * 1024);
    expect((await h.send("LOOK")).result.ok).toBe(true);
    expect(controls.rawEntries().some(([key]) => key.startsWith("__noema_world_chunk:"))).toBe(true);
    const after = (await h.persistedWorld())!;
    expect(after.messages).toEqual(seeded.messages);
    expect(after.trades).toEqual(seeded.trades);
    for (const id of Object.keys(seeded.players)) {
      expect(after.players[id].material_lots).toEqual(seeded.players[id].material_lots);
      expect(after.players[id].trade_memory).toEqual(seeded.players[id].trade_memory);
      expect(after.players[id].budgets.energy).toBe(seeded.players[id].budgets.energy);
    }
    for (const [key, receipt] of Object.entries(seeded.seen_idempotency)) expect(after.seen_idempotency[key]).toEqual(receipt);
    h.restart();
    expect((await h.send("MOVE", { direction: "east" }, { idempotency_key: "lossless.once" })).result).toEqual(move);
    expect((await h.persistedWorld())!.sequence).toBe(after.sequence);
    for (const token of h.tokens) expect((await h.send("LOOK", {}, {}, token)).result.ok).toBe(true);
  }, 30_000);

  it("does not bootstrap or overwrite a world whose published chunk is missing", async () => {
    const h = await storageFleet();
    const seeded = (await h.persistedWorld())!;
    const fixture = JSON.parse(readFileSync("test/fixtures/storage-replay-cache.json", "utf8"));
    seeded.messages = seeded.messages.slice(-20);
    seeded.seen_idempotency = Object.fromEntries(Array.from({ length: 56 }, (_, i) => [
      `player.fixture::pressure.${i}`, structuredClone(fixture.samples[i % 3].result),
    ]));
    await h.seedWorld(seeded);
    expect(typeof h.enableSnapshotStorage).toBe("function");
    const controls = h.enableSnapshotStorage(128 * 1024);
    expect((await h.send("LOOK")).result.ok).toBe(true);
    expect(controls.deleteChunk()).toBe(true);
    const before = controls.rawEntries();
    h.restart();
    expect((await h.send("LOOK")).result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(controls.rawEntries()).toEqual(before);
  });

  it.each([
    ["Set", () => new Set(["x".repeat(20000)])],
    ["Map", () => new Map([["big", "x".repeat(20000)]])],
    ["Uint8Array", () => new Uint8Array(20000)],
  ] as const)("rolls back the live world and returns COMMAND_FAILED when an oversized %s cannot persist", async (_name, make) => {
    const h = await storageFleet();
    expect((await h.send("LOOK")).result.ok).toBe(true);
    const seeded = structuredClone(await h.persistedWorld())! as WorldRuntime & { probe?: unknown };
    const sequence = seeded.sequence;
    seeded.probe = make();
    await h.seedWorld(seeded);
    h.enableSnapshotStorage(8 * 1024);
    const moved = await h.send("MOVE", { direction: "east" });
    expect(moved.result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(h.liveWorld()?.sequence).toBe(sequence);
    expect((h.liveWorld() as WorldRuntime & { probe?: unknown }).probe).toEqual(seeded.probe);
    expect((await h.persistedWorld())!.sequence).toBe(sequence);
    expect(await h.persistedWorld()).toEqual(seeded);
  }, 30_000);
});
