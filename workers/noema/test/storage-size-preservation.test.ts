import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CommandResult } from "../src/types";
import { jsonBytes, storageFleet } from "./storage-qualification-fixture";
import { harness } from "./agent-http-do-fixture";

describe("slice06 size-driven public HTTP/DO preservation", () => {
  it("compacts only the message tail under a measured cap and replays exactly after restart", async () => {
    const h = await storageFleet();
    const move = (await h.send("MOVE", { direction: "east" }, { idempotency_key: "once" })).result;
    expect(move.ok).toBe(true);
    const before = (await h.persistedWorld())!;
    const control = harness(before);
    expect((await (await control.command(h.tokens[0], "LOOK", {}, { request_id: "oracle.look", idempotency_key: "oracle.look" })).json() as CommandResult).ok).toBe(true);
    const expected = (await control.persistedWorld())!;
    const compactBytes = jsonBytes({ ...before, messages: before.messages.slice(-20) });
    const cap = Math.floor((jsonBytes(before) + compactBytes) / 2);
    h.setWorldByteCap(cap);
    expect((await h.send("LOOK")).result.ok).toBe(true);
    expect(h.worldWriteBytes).toHaveLength(2);
    expect(h.worldWriteBytes[0]).toBeGreaterThan(cap);
    expect(h.worldWriteBytes[1]).toBeLessThanOrEqual(cap);
    const after = (await h.persistedWorld())!;
    expect(Object.keys(after.players)).toEqual(Object.keys(before.players));
    for (const id of Object.keys(before.players)) {
      expect(after.players[id].budgets).toEqual(expected.players[id].budgets);
      expect(after.players[id].material_lots).toEqual(before.players[id].material_lots);
      expect(after.players[id].trade_memory).toEqual(before.players[id].trade_memory);
      expect(after.players[id].entered).toBe(before.players[id].entered);
    }
    expect(after.trades).toEqual(before.trades);
    expect(after.messages).toEqual(before.messages.slice(-20));
    for (const [key, result] of Object.entries(before.seen_idempotency)) expect(after.seen_idempotency[key]).toEqual(result);
    h.restart();
    expect((await h.send("MOVE", { direction: "east" }, { idempotency_key: "once" })).result).toEqual(move);
    expect((await h.persistedWorld())!.sequence).toBe(after.sequence);
    h.setWorldByteCap(Infinity);
    for (const token of h.tokens) expect((await h.send("LOOK", {}, {}, token)).result.ok).toBe(true);
  });

  it("fails closed on replay-dominated byte pressure even with an already bounded message tail", async () => {
    const h = await storageFleet();
    const fixture = JSON.parse(readFileSync("test/fixtures/storage-replay-cache.json", "utf8")) as {
      samples: Array<{ result: CommandResult }>;
    };
    const before = (await h.persistedWorld())!;
    before.messages = before.messages.slice(-20);
    before.seen_idempotency = Object.fromEntries(Array.from({ length: 56 }, (_, i) => [
      `player.fixture::pressure.${i}`, fixture.samples[i % 3].result,
    ]));
    await h.seedWorld(before);
    const cap = 128 * 1024;
    expect(jsonBytes(before)).toBeGreaterThan(cap * 4);
    h.setWorldByteCap(cap);
    expect((await h.send("LOOK")).result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(h.worldWriteBytes).toHaveLength(1);
    expect(h.worldWriteBytes[0]).toBeGreaterThan(cap);
    expect(await h.persistedWorld()).toEqual(before);
    h.restart();
    h.setWorldByteCap(Infinity);
    expect((await h.send("LOOK")).result.ok).toBe(true);
    const after = (await h.persistedWorld())!;
    expect(after.trades).toEqual(before.trades);
    for (const [key, result] of Object.entries(before.seen_idempotency)) expect(after.seen_idempotency[key]).toEqual(result);
    for (const id of Object.keys(before.players)) {
      expect(after.players[id].material_lots).toEqual(before.players[id].material_lots);
      expect(after.players[id].trade_memory).toEqual(before.players[id].trade_memory);
      expect(after.players[id].budgets.energy).toBe(before.players[id].budgets.energy);
    }
  });

  it.each([0, 20, 25])("preserves durable state when even the safe candidate exceeds the byte cap (%i messages)", async (count) => {
    const h = await storageFleet();
    const seeded = (await h.persistedWorld())!;
    seeded.messages = seeded.messages.slice(-count);
    if (count === 0) seeded.messages = [];
    await h.seedWorld(seeded);
    h.setWorldByteCap(1024);
    const result = (await h.send("LOOK")).result;
    expect(result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(h.worldWriteBytes).toHaveLength(count > 20 ? 2 : 1);
    expect(h.worldWriteBytes.every(bytes => bytes > 1024)).toBe(true);
    expect(await h.persistedWorld()).toEqual(seeded);
    const control = harness(seeded);
    expect((await (await control.command(h.tokens[0], "LOOK", {}, { request_id: "oracle.look", idempotency_key: "oracle.look" })).json() as CommandResult).ok).toBe(true);
    const expected = (await control.persistedWorld())!;
    h.restart();
    h.setWorldByteCap(Infinity);
    expect((await h.send("LOOK")).result.ok).toBe(true);
    const after = (await h.persistedWorld())!;
    for (const id of Object.keys(seeded.players)) {
      expect(after.players[id].budgets).toEqual(expected.players[id].budgets);
      expect(after.players[id].material_lots).toEqual(seeded.players[id].material_lots);
      expect(after.players[id].trade_memory).toEqual(seeded.players[id].trade_memory);
    }
    expect(after.messages).toEqual(seeded.messages);
    expect(after.trades).toEqual(seeded.trades);
  });
});
