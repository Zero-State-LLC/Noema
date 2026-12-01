// Format coexistence for world snapshots: main's native-tree-v1 (default) and the
// flag-gated noema-world-chunks/1 split store. Storage-level only, no network.
import { serialize } from "node:v8";
import { describe, expect, it } from "vitest";
import type { CommandResult } from "../src/types";
import { bootstrapWorldState } from "../src/world-do";
import { detectWorldFormat, WorldSnapshotStorage } from "../src/world-snapshot-storage";
import { loadWorldSnapshot, saveWorldSnapshot } from "../src/world-storage";

const LIMIT = 128 * 1024;

/** Durable Object storage fake: per-value size cap, batched keys, rollback on throw. */
class Store {
  data = new Map<string, unknown>();
  failAt = Infinity;
  puts = 0;
  private put1(key: string, value: unknown) {
    if (++this.puts === this.failAt) throw new Error("injected write failure");
    if (serialize(value).byteLength > LIMIT) throw new Error("TOOBIG: value exceeds limit");
    this.data.set(key, structuredClone(value));
  }
  async get(key: string | string[]): Promise<unknown> {
    if (Array.isArray(key)) {
      return new Map(key.filter((k) => this.data.has(k)).map((k) => [k, structuredClone(this.data.get(k))]));
    }
    return structuredClone(this.data.get(key));
  }
  async put(key: string | Record<string, unknown>, value?: unknown) {
    if (typeof key === "string") this.put1(key, value);
    else for (const [k, v] of Object.entries(key)) this.put1(k, v);
  }
  async delete(key: string | string[]) {
    for (const k of Array.isArray(key) ? key : [key]) this.data.delete(k);
    return true;
  }
  async transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    const before = structuredClone(this.data);
    try { return await fn(this); } catch (error) { this.data = before; throw error; }
  }
  rows() { return structuredClone(this.data); }
  keys() { return [...this.data.keys()].sort(); }
}
const asDO = (store: Store) => store as unknown as DurableObjectStorage;
const asMain = (store: Store) => store as unknown as Parameters<typeof saveWorldSnapshot>[0];
const nativeKeys = (store: Store) => store.keys().filter((k) => k.startsWith("__noema_world_chunk:"));
const splitKeys = (store: Store) => store.keys().filter((k) => k.startsWith("world.snapshot."));

const receipt = (id: string, text = "ok"): CommandResult => ({ ok: true, request_id: id, events: [], observation: { consequence: text } as never });

function makeWorld(large: boolean, receipts = 50) {
  const world = bootstrapWorldState("test.hosted-canonical.format-migration");
  for (let i = 0; i < 6; i++) {
    world.players[`player.${i}`] = {
      entered: true, room_id: world.entry_room_id, handle: `P${i}`,
      last_seen_ms: 1000 + i, controlling_session_id: `sess.${i}`,
      budgets: { energy: i, attention: 1, compute: 2, storage: 3, influence: 4 },
    };
  }
  for (let i = 0; i < receipts; i++) world.seen_idempotency[`player.${i % 6}::k${i}`] = receipt(`r${i}`);
  if (large) {
    // About 300 KB: over the per-value cap so native-tree-v1 engages and the
    // split store needs several parts.
    world.messages = Array.from({ length: 60 }, (_, i) => ({ text: "原🌞 frontier log ".repeat(250) + i })) as never;
  }
  return world;
}

describe("world snapshot formats: flag-off regression", () => {
  for (const large of [false, true]) {
    it(`writes exactly main's ${large ? "native-tree-v1" : "plain"} rows and reads them back unchanged`, async () => {
      const viaStore = new Store();
      const viaMain = new Store();
      const world = makeWorld(large);
      await new WorldSnapshotStorage(asDO(viaStore), false).save(structuredClone(world));
      await saveWorldSnapshot(asMain(viaMain), structuredClone(world));
      expect(viaStore.rows()).toEqual(viaMain.rows());
      expect(detectWorldFormat(viaStore.data.get("world"))).toBe(large ? "native-tree-v1" : "plain");
      expect(splitKeys(viaStore)).toEqual([]);
      const storage = new WorldSnapshotStorage(asDO(viaStore), false);
      expect(await storage.load()).toEqual(await loadWorldSnapshot(asMain(viaMain)));
      expect(await storage.load()).toEqual(world);
      expect((await storage.identity())?.world_id).toBe(world.world_id);
      // A second save at the same state keeps main's rows (generation advance included).
      await storage.save(structuredClone(world));
      await saveWorldSnapshot(asMain(viaMain), structuredClone(world));
      expect(viaStore.rows()).toEqual(viaMain.rows());
    });
  }
});

describe("world snapshot formats: detection never misreads", () => {
  it("main's reader and writer refuse a split root instead of treating it as a world", async () => {
    const store = new Store();
    await new WorldSnapshotStorage(asDO(store), true).save(makeWorld(true));
    expect(detectWorldFormat(store.data.get("world"))).toBe("noema-world-chunks/1");
    await expect(loadWorldSnapshot(asMain(store))).rejects.toThrow("noema-world-chunks/1");
    const before = store.rows();
    await expect(saveWorldSnapshot(asMain(store), makeWorld(false))).rejects.toThrow("noema-world-chunks/1");
    expect(store.rows()).toEqual(before);
  });

  it("rejects ambiguous and malformed roots", () => {
    const manifest = { __noema_world_snapshot__: "native-tree-v1", generation: 1, count: 1, root: 0 };
    expect(detectWorldFormat(manifest)).toBe("native-tree-v1");
    expect(() => detectWorldFormat({ ...manifest, format: "noema-world-chunks/1" })).toThrow("Ambiguous");
    expect(() => detectWorldFormat({ ...manifest, count: 0 })).toThrow("Malformed");
    expect(() => detectWorldFormat({ format: "noema-world-chunks/1", world_id: "w" })).toThrow("Malformed");
    expect(detectWorldFormat(undefined)).toBe("absent");
    expect(detectWorldFormat(makeWorld(false))).toBe("plain");
  });

  it("refuses non-object roots and unknown format markers instead of reading them as a world", async () => {
    for (const root of [null, "world", 7, true, [makeWorld(false)]]) {
      expect(() => detectWorldFormat(root)).toThrow("Malformed world snapshot root");
    }
    for (const format of ["noema-world-chunks/2", "", null, 1]) {
      expect(() => detectWorldFormat({ ...makeWorld(false), format })).toThrow("Unknown world snapshot format");
    }
    expect(() => detectWorldFormat({ __noema_world_snapshot__: "native-tree-v2", generation: 1, count: 1, root: 0 })).toThrow("Malformed");
    const store = new Store();
    store.data.set("world", "not a world");
    await expect(new WorldSnapshotStorage(asDO(store), false).load()).rejects.toThrow("Malformed world snapshot root");
    await expect(new WorldSnapshotStorage(asDO(store), true).save(makeWorld(false))).rejects.toThrow("Malformed world snapshot root");
    expect(store.data.get("world")).toBe("not a world");
  });

  it("flag off still reads a split world and keeps it split until an explicit migration", async () => {
    const store = new Store();
    const world = makeWorld(true);
    await new WorldSnapshotStorage(asDO(store), true).save(structuredClone(world));
    const off = new WorldSnapshotStorage(asDO(store), false);
    const loaded = (await off.load())!;
    expect(loaded).toEqual(world);
    expect((await off.identity())?.world_id).toBe(world.world_id);
    loaded.cycle = 7;
    await off.save(loaded);
    expect(await off.format()).toBe("noema-world-chunks/1");
    expect(nativeKeys(store)).toEqual([]);
    expect((await new WorldSnapshotStorage(asDO(store), false).load())!.cycle).toBe(7);
  });
});

describe("world snapshot formats: migration both ways", () => {
  for (const large of [false, true]) {
    it(`native to split to native round-trips a ${large ? "large" : "small"} world losslessly and idempotently`, async () => {
      const store = new Store();
      const world = makeWorld(large);
      await saveWorldSnapshot(asMain(store), structuredClone(world));
      const direct = store.rows();

      const forward = await new WorldSnapshotStorage(asDO(store), false).migrate("noema-world-chunks/1");
      expect(forward).toEqual({ from: large ? "native-tree-v1" : "plain", to: "noema-world-chunks/1", changed: true, dropped_receipts: 0 });
      expect(nativeKeys(store)).toEqual([]);
      expect(await new WorldSnapshotStorage(asDO(store), false).load()).toEqual(world);
      const split = store.rows();
      expect(await new WorldSnapshotStorage(asDO(store), true).migrate("noema-world-chunks/1"))
        .toEqual({ from: "noema-world-chunks/1", to: "noema-world-chunks/1", changed: false, dropped_receipts: 0 });
      expect(store.rows()).toEqual(split);

      const back = await new WorldSnapshotStorage(asDO(store), true).migrate("native-tree-v1");
      expect(back).toEqual({ from: "noema-world-chunks/1", to: large ? "native-tree-v1" : "plain", changed: true, dropped_receipts: 0 });
      expect(splitKeys(store)).toEqual([]);
      expect(await loadWorldSnapshot(asMain(store))).toEqual(world);
      // Deterministic: the same rows as a fresh native write of the materialized world.
      // (The split store re-appends presence fields, so player key order, and with it
      // the native tree shape, can differ from the very first write.)
      const fresh = new Store();
      await saveWorldSnapshot(asMain(fresh), await loadWorldSnapshot(asMain(store)));
      const migrated = store.rows();
      expect(migrated).toEqual(fresh.rows());
      if (!large) expect(migrated).toEqual(direct);
      expect((await new WorldSnapshotStorage(asDO(store), false).migrate("native-tree-v1")).changed).toBe(false);
      expect(store.rows()).toEqual(migrated);
    });
  }

  it("flag on converts a native-tree-v1 world forward on its next save and retires native chunks", async () => {
    const store = new Store();
    const world = makeWorld(true);
    await saveWorldSnapshot(asMain(store), structuredClone(world));
    expect(nativeKeys(store).length).toBeGreaterThan(1);
    const on = new WorldSnapshotStorage(asDO(store), true);
    const loaded = (await on.load())!;
    expect(loaded).toEqual(world);
    await on.save(loaded, { revision: 4 });
    expect(await on.format()).toBe("noema-world-chunks/1");
    expect(nativeKeys(store)).toEqual([]);
    expect(store.data.get("world_meta")).toEqual({ revision: 4 });
    expect(await new WorldSnapshotStorage(asDO(store), false).load()).toEqual(world);
  });

  it("migration to the split store keeps the newest replay receipts within the live bound", async () => {
    const store = new Store();
    const world = makeWorld(false, 230);
    await saveWorldSnapshot(asMain(store), structuredClone(world));
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (line: string) => { warnings.push(line); };
    try {
      const result = await new WorldSnapshotStorage(asDO(store), false).migrate("noema-world-chunks/1");
      expect(result).toEqual({ from: "plain", to: "noema-world-chunks/1", changed: true, dropped_receipts: 30 });
    } finally {
      console.warn = warn;
    }
    expect(warnings.map((line) => JSON.parse(line))).toEqual([{
      event: "world_snapshot_migration_dropped_replay", world_id: world.world_id, dropped_receipts: 30, kept: 200,
    }]);
    const restored = (await new WorldSnapshotStorage(asDO(store), false).load())!;
    expect(Object.keys(restored.seen_idempotency)).toEqual(Object.keys(world.seen_idempotency).slice(-200));
    const back = await new WorldSnapshotStorage(asDO(store), false).migrate("native-tree-v1");
    expect(back.dropped_receipts).toBe(0);
  });
});

describe("world snapshot formats: mixed and partial states", () => {
  it("a failed migration in either direction leaves the previous rows intact and readable", async () => {
    for (const target of ["noema-world-chunks/1", "native-tree-v1"] as const) {
      const store = new Store();
      const world = makeWorld(true);
      if (target === "native-tree-v1") await new WorldSnapshotStorage(asDO(store), true).save(structuredClone(world));
      else await saveWorldSnapshot(asMain(store), structuredClone(world));
      const before = store.rows();
      store.puts = 0;
      store.failAt = 2;
      await expect(new WorldSnapshotStorage(asDO(store), false).migrate(target)).rejects.toThrow("injected");
      store.failAt = Infinity;
      expect(store.rows()).toEqual(before);
      expect(await new WorldSnapshotStorage(asDO(store), false).load()).toEqual(world);
    }
  });

  it("a split root with a missing part fails closed instead of reading a partial world", async () => {
    const store = new Store();
    await new WorldSnapshotStorage(asDO(store), true).save(makeWorld(true));
    store.data.delete(splitKeys(store)[0]);
    await expect(new WorldSnapshotStorage(asDO(store), false).load()).rejects.toThrow();
    await expect(new WorldSnapshotStorage(asDO(store), false).migrate("native-tree-v1")).rejects.toThrow();
  });

  it("a native manifest with a missing node fails closed through the format-aware store", async () => {
    const store = new Store();
    await saveWorldSnapshot(asMain(store), makeWorld(true));
    store.data.delete(nativeKeys(store)[0]);
    await expect(new WorldSnapshotStorage(asDO(store), true).load()).rejects.toThrow();
  });

  it("orphaned parts of the other format never change what the root reads", async () => {
    const native = new Store();
    const split = new Store();
    const world = makeWorld(true);
    await saveWorldSnapshot(asMain(native), structuredClone(world));
    await new WorldSnapshotStorage(asDO(split), true).save(structuredClone(world));
    for (const k of splitKeys(split)) native.data.set(k, split.data.get(k));
    for (const k of nativeKeys(native)) if (!split.data.has(k)) split.data.set(k, native.data.get(k));
    expect(await new WorldSnapshotStorage(asDO(native), true).load()).toEqual(world);
    expect(await loadWorldSnapshot(asMain(native))).toEqual(world);
    expect(await new WorldSnapshotStorage(asDO(split), false).load()).toEqual(world);
  });

  it("a flag-off save from a stale reader of a split root is fenced", async () => {
    const store = new Store();
    const world = makeWorld(false);
    const writer = new WorldSnapshotStorage(asDO(store), true);
    await writer.save(structuredClone(world));
    const stale = new WorldSnapshotStorage(asDO(store), false);
    const staleWorld = (await stale.load())!;
    world.cycle = 3;
    await writer.save(world);
    staleWorld.sequence++;
    await expect(stale.save(staleWorld)).rejects.toThrow("World snapshot changed before save");
    expect((await new WorldSnapshotStorage(asDO(store), false).load())!.cycle).toBe(3);
  });

  for (const target of ["noema-world-chunks/1", "native-tree-v1"] as const) {
    for (const large of [false, true]) {
      it(`migrate("${target}") of a ${large ? "native" : "plain"} root is fenced against a write that lands after its read`, async () => {
        const store = new Store();
        const world = makeWorld(large);
        if (target === "noema-world-chunks/1") await saveWorldSnapshot(asMain(store), structuredClone(world));
        else await new WorldSnapshotStorage(asDO(store), true).save(structuredClone(world));
        const newer = structuredClone(world);
        newer.cycle = 9;
        const migrating = new WorldSnapshotStorage(asDO(store), false);
        const internals = migrating as unknown as { read: () => Promise<unknown> };
        const read = internals.read.bind(migrating);
        // A concurrent writer commits between migrate()'s read and its write transaction.
        internals.read = async () => {
          const snapshot = await read();
          if (target === "noema-world-chunks/1") await saveWorldSnapshot(asMain(store), structuredClone(newer));
          else await new WorldSnapshotStorage(asDO(store), true).save(structuredClone(newer), undefined, true);
          return snapshot;
        };
        await expect(migrating.migrate(target)).rejects.toThrow("World snapshot changed before save");
        const reread = (await new WorldSnapshotStorage(asDO(store), false).load())!;
        expect(reread.cycle).toBe(9);
        expect(await new WorldSnapshotStorage(asDO(store), false).format()).toBe(
          target === "noema-world-chunks/1" ? (large ? "native-tree-v1" : "plain") : "noema-world-chunks/1");
        const retried = await new WorldSnapshotStorage(asDO(store), false).migrate(target);
        expect(retried.changed).toBe(true);
        expect((await new WorldSnapshotStorage(asDO(store), false).load())!.cycle).toBe(9);
      });
    }
  }
});
