import { describe, expect, it } from "vitest";
import { canonicalStateMaterial } from "../src/canonical-state";
import type { CommandResult, Env } from "../src/types";
import { bootstrapWorldState, NoemaWorldDO } from "../src/world-do";
import { WorldSnapshotStorage } from "../src/world-snapshot-storage";

function fixture() {
  let rows = new Map<string, unknown>();
  let failDelete = false;
  let serial = Promise.resolve();
  const writes: string[][] = [];
  function ops(data: Map<string, unknown>, txn: boolean) {
    return {
      get: async (keys: string | string[]) => Array.isArray(keys)
        ? new Map(keys.filter((key) => data.has(key)).map((key) => [key, structuredClone(data.get(key))]))
        : structuredClone(data.get(keys)),
      put: async (keyOrRows: string | Record<string, unknown>, value?: unknown) => {
        const entries = typeof keyOrRows === "string" ? { [keyOrRows]: value } : keyOrRows;
        expect(Object.keys(entries).length).toBeLessThanOrEqual(32);
        if (txn) writes.push(Object.keys(entries));
        for (const [key, item] of Object.entries(entries)) {
          if (item instanceof Uint8Array) expect(item.byteLength).toBeLessThanOrEqual(96 * 1024);
          data.set(key, structuredClone(item));
        }
      },
      delete: async (keys: string[]) => {
        if (failDelete) throw new Error("injected after staged writes");
        for (const key of keys) data.delete(key);
      },
    };
  }
  const storage = {
    get: (keys: string) => ops(rows, false).get(keys),
    put: (keys: string, value: unknown) => ops(rows, false).put(keys, value),
    transaction: <T>(closure: (tx: DurableObjectTransaction) => Promise<T>): Promise<T> => {
      const pending = serial.then(async () => {
        const staged = structuredClone(rows);
        const result = await closure(ops(staged, true) as unknown as DurableObjectTransaction);
        rows = staged;
        return result;
      });
      serial = pending.then(() => undefined, () => undefined);
      return pending;
    },
  } as unknown as DurableObjectStorage;
  return {
    storage, writes,
    rows: () => structuredClone(rows),
    failNextDelete: (value: boolean) => { failDelete = value; },
  };
}

const result = (requestId: string, text = "原🌞") => ({
  request_id: requestId,
  ok: false,
  error: { code: "EXAMPLE", message: text },
}) satisfies CommandResult;

function makeWorld() {
  const world = bootstrapWorldState("test.hosted-canonical.snapshot-unit");
  world.players["player.test"] = {
    entered: true, room_id: world.entry_room_id, handle: "Test",
    last_seen_ms: 10, controlling_session_id: "sess.test",
    budgets: { energy: 1, attention: 2, compute: 3, storage: 4, influence: 5 },
  };
  return world;
}

describe("world snapshot storage", () => {
  it("migrates inline state into bounded UTF-8 chunks and keeps the last 200 actor-scoped receipts", async () => {
    const { storage, rows } = fixture();
    const world = makeWorld();
    const large = result("large", "原🌞".repeat(16000));
    for (let i = 0; i < 200; i++) world.seen_idempotency[`player.a::${i}`] = result(String(i));
    world.seen_idempotency["player.b::199"] = large;
    await storage.put("world", world);
    const snapshot = new WorldSnapshotStorage(storage, true);
    const loaded = (await snapshot.load())!;
    expect(loaded).toStrictEqual(world);
    await snapshot.save(loaded, { revision: 3 });
    const fresh = new WorldSnapshotStorage(storage, false); // the converted format remains sticky
    const restored = (await fresh.load())!;
    expect(Object.keys(restored.seen_idempotency)).toEqual(Object.keys(world.seen_idempotency).slice(1));
    expect(restored.seen_idempotency["player.a::199"]).toEqual(result("199"));
    expect(restored.seen_idempotency["player.b::199"]).toEqual(large);
    expect(restored.players).toEqual(world.players);
    expect((await canonicalStateMaterial(restored)).state_digest).toBe((await canonicalStateMaterial(world)).state_digest);
    expect(rows().get("world_meta")).toEqual({ revision: 3 });
    expect(rows().get("world")).toMatchObject({ world_id: world.world_id, format: "noema-world-chunks/1" });
    await fresh.save(restored);
    expect(rows().get("world")).toMatchObject({ format: "noema-world-chunks/1" });
  });

  it("keeps the world bytes unchanged for a new replay and a presence-only refresh", async () => {
    const { storage, rows, writes } = fixture();
    const snapshot = new WorldSnapshotStorage(storage, true);
    const world = makeWorld();
    await snapshot.save(world);
    const pointer = rows().get("world") as { state: { digest: string }; presence: { digest: string } };
    writes.length = 0;
    world.players["player.test"].last_seen_ms = 22;
    world.seen_idempotency["player.a::retry"] = result("retry");
    await snapshot.save(world);
    expect(writes.flat()).toHaveLength(3); // new replay, changed presence, manifest
    expect(writes.flat()).not.toContain(`world.snapshot.${pointer.state.digest}.0`);
    expect(rows().get("world")).toMatchObject({ state: pointer.state });
    const restored = (await snapshot.load())!;
    expect(restored.players["player.test"].last_seen_ms).toBe(22);
    restored.seen_idempotency["player.a::retry"].error!.message = "updated pending result";
    await snapshot.save(restored);
    const reloaded = (await new WorldSnapshotStorage(storage, true).load())!;
    expect(reloaded.seen_idempotency["player.a::retry"].error!.message).toBe("updated pending result");
  });

  it("leaves the previous world, meta, and exact receipts after a staged write fails", async () => {
    const { storage, rows, failNextDelete } = fixture();
    const snapshot = new WorldSnapshotStorage(storage, true);
    const world = makeWorld();
    world.seen_idempotency["player.a::old"] = result("old");
    await snapshot.save(world, { revision: 3 });
    const previous = rows();
    world.sequence = 9;
    world.seen_idempotency["player.a::old"] = result("replacement");
    failNextDelete(true);
    await expect(snapshot.save(world, { revision: 4 })).rejects.toThrow("injected after staged writes");
    expect(rows()).toEqual(previous);
    failNextDelete(false);
    await snapshot.save(world, { revision: 4 });
    expect((await new WorldSnapshotStorage(storage, true).load())?.sequence).toBe(9);
  });

  it("hydrates compatibility evidence on an admin-status read after restart", async () => {
    const { storage } = fixture();
    const snapshots = new WorldSnapshotStorage(storage, true);
    const world = makeWorld();
    await snapshots.save(world, { status: "ACTIVE", config_frozen: true });
    const instance = new NoemaWorldDO({ storage } as DurableObjectState, {
      DEFAULT_WORLD_ID: world.world_id,
      NOEMA_ENV: "test",
    } as Env);
    const response = await instance.fetch(new Request("http://world/admin-status"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      world_id: world.world_id,
      persisted_player_count: 1,
      room_count: Object.keys(world.rooms).length,
      compatibility_evidence: { source_present: true, migration_ok: true },
    });
  });

  it("rejects a stale writer and can replace a converted world without resurrecting receipts", async () => {
    const { storage } = fixture();
    const first = new WorldSnapshotStorage(storage, true);
    const second = new WorldSnapshotStorage(storage, true);
    const world = makeWorld();
    await first.save(world);
    const stale = (await second.load())!;
    world.seen_idempotency["player.a::old"] = result("old");
    await first.save(world);
    stale.sequence++;
    await expect(second.save(stale)).rejects.toThrow("World snapshot changed before save");
    const replacement = makeWorld();
    await new WorldSnapshotStorage(storage, false).save(replacement, { revision: 0 }, true);
    expect(await first.inspect()).toEqual(replacement);
  });
});
