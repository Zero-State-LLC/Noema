import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi, afterEach } from "vitest";
import { mintControllerToken } from "../src/auth";
import { measureReplayCache } from "../scripts/measure-replay-cache.mjs";
import { storageFleet, jsonBytes } from "./storage-qualification-fixture";

afterEach(() => vi.useRealTimers());

describe("recovery40 storage identity and repeated failure boundaries", () => {
  it("isolates same key across Players but binds neither new Controller nor changed payload for the same Player", async () => {
    const h = await storageFleet();
    const key = { idempotency_key: "identity.shared" };
    const first = await h.send("MOVE", { direction: "east" }, key, h.tokens[0]);
    const second = await h.send("MOVE", { direction: "east" }, key, h.tokens[1]);
    expect(first.result.ok).toBe(true);
    expect(second.result.ok).toBe(true);
    expect(first.result.observation?.player_id).not.toBe(second.result.observation?.player_id);
    const renewed = await mintControllerToken(h.env, { handle: "renewed", playerId: "player.storage-0", controllerType: "agent", issuedByAdmin: true });
    const before = (await h.persistedWorld())!;
    h.restart();
    // Characterizes shipped Player+key identity. Not a proposed payload-conflict policy.
    const replay = await h.send("MOVE", { direction: "west" }, key, renewed.access_token);
    expect(replay.result).toEqual(first.result);
    const after = (await h.persistedWorld())!;
    expect(after.sequence).toBe(before.sequence);
    expect(after.players["player.storage-0"].room_id).toBe("room.b");
    expect(after.players["player.storage-1"].room_id).toBe("room.b");
    expect(after.players["player.storage-0"].budgets).toEqual(before.players["player.storage-0"].budgets);
  });

  it("repeated TOOBIG never durably drops holdings or replay entries, including cold retry", async () => {
    const h = await storageFleet();
    const acknowledged = (await h.send("MOVE", { direction: "east" }, { idempotency_key: "retained.move" })).result;
    const before = (await h.persistedWorld())!;
    h.setWorldByteCap(1024);
    for (let attempt = 0; attempt < 3; attempt++) {
      h.restart();
      const result = await h.send("LOOK", {}, { idempotency_key: `failed.${attempt}` });
      expect(result.result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
      expect(await h.persistedWorld()).toEqual(before);
    }
    expect(h.worldWriteBytes).toHaveLength(6);
    expect(h.worldWriteBytes.every(bytes => bytes > 1024)).toBe(true);
    h.setWorldByteCap(Infinity);
    h.restart();
    expect((await h.send("MOVE", { direction: "east" }, { idempotency_key: "retained.move" })).result).toEqual(acknowledged);
    const after = (await h.persistedWorld())!;
    expect(after.trades).toEqual(before.trades);
    for (const id of Object.keys(before.players)) {
      expect(after.players[id].material_lots).toEqual(before.players[id].material_lots);
      expect(after.players[id].budgets).toEqual(before.players[id].budgets);
    }
    for (const [key, result] of Object.entries(before.seen_idempotency)) expect(after.seen_idempotency[key]).toEqual(result);
  });

  it("measures a large real-handler room and a mixed-Player cache without round-robin cloned replies", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T00:00:00Z"));
    const h = await storageFleet();
    const world = (await h.persistedWorld())!;
    world.messages = world.messages.slice(-20);
    world.rooms["room.a"].description = "A retained mineral archive 雪🪨. ".repeat(600);
    world.rooms["room.a"].entities = Array.from({ length: 80 }, (_, i) => ({ entity_id: `entity.large.${i}`, entity_type: "SITE", label: `Distinct archive site ${i}`, condition: 40 }));
    world.seen_idempotency = {};
    await h.seedWorld(world);
    const samples: Array<{ player: number; command: string; bytes: number }> = [];
    for (let i = 0; i < 24; i++) {
      const player = i % 6;
      const command = i < 18 ? "LOOK" : "MOVE";
      const result = await h.send(command, command === "MOVE" ? { direction: "east" } : {}, { idempotency_key: `mixed.${i}` }, h.tokens[player]);
      expect(result.result.ok).toBe(true);
      expect(result.result.observation?.player_id).toBe(`player.storage-${player}`);
      samples.push({ player, command, bytes: jsonBytes(result.result) });
    }
    const persisted = (await h.persistedWorld())!;
    const report = { schema: "offline-mixed-player-cache/v1", metric: "JSON UTF-8 bytes, not platform serialization or production capacity", samples, measured: measureReplayCache(persisted) };
    expect(report.measured.entries).toBe(24);
    expect(report.measured.result_bytes.max).toBeGreaterThan(16 * 1024);
    expect(report.measured.over_budget_bytes).toBeGreaterThan(0);
    expect(new Set(samples.map(s => s.player)).size).toBe(6);
    if (process.env.UPDATE_STORAGE_ARTIFACT === "1") writeFileSync("test/fixtures/storage-mixed-player-report.json", JSON.stringify(report, null, 2) + "\n");
    expect(report).toEqual(JSON.parse(readFileSync("test/fixtures/storage-mixed-player-report.json", "utf8")));
    console.log("mixed-player storage report", JSON.stringify(report.measured));
  });
});
