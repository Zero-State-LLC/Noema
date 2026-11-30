import { serialize } from "node:v8";
import { describe, expect, it } from "vitest";
import { loadWorldSnapshot, saveWorldSnapshot } from "../src/world-storage";

class Store {
  data = new Map<string, unknown>();
  failAt = Infinity;
  puts = 0;
  constructor(readonly limit = 512) {}
  async get<T>(key: string): Promise<T | undefined> { return structuredClone(this.data.get(key)) as T | undefined; }
  async put(key: string, value: unknown) {
    if (++this.puts === this.failAt) throw new Error("injected write failure");
    if (serialize(value).byteLength > this.limit) throw new Error("TOOBIG: value exceeds limit");
    this.data.set(key, structuredClone(value));
  }
  async delete(key: string) { return this.data.delete(key); }
  async transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    const before = structuredClone(this.data);
    try { return await fn(this); } catch (error) { this.data = before; throw error; }
  }
}
const largeWorld = () => ({
  players: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}`, { budget: i, text: "🌱漢字\ud800".repeat(60), missing: undefined }])),
  trades: Array.from({ length: 40 }, (_, i) => ({ from: `p${i}`, amount: i })),
  replay: { result: { nan: NaN, infinity: Infinity, negative: -Infinity, zero: -0, optional: undefined } },
});

describe("native world snapshot storage", () => {
  it("retains the legacy small-world value and reads legacy/absent snapshots", async () => {
    const store = new Store();
    expect(await loadWorldSnapshot(store)).toBeUndefined();
    const world = { players: {}, optional: undefined, number: NaN };
    await saveWorldSnapshot(store, world);
    expect(await store.get("world")).toEqual(world);
    expect([...store.data.keys()]).toEqual(["world"]);
    expect(await loadWorldSnapshot(store)).toEqual(world);
  });
  it("cold-loads oversized native payloads without losing unicode or special values", async () => {
    const store = new Store();
    const world = largeWorld();
    await saveWorldSnapshot(store, world);
    expect(store.data.size).toBeGreaterThan(2);
    expect(await loadWorldSnapshot(store)).toEqual(world);
    const sparse = new Array(1000); sparse[900] = undefined;
    await saveWorldSnapshot(store, { sparse, longKey: { ["鍵".repeat(1000)]: "value" } });
    const restored = await loadWorldSnapshot<any>(store);
    expect(restored.sparse).toEqual(sparse);
    expect(0 in restored.sparse).toBe(false);
    expect(900 in restored.sparse).toBe(true);
    expect(restored.longKey).toEqual({ ["鍵".repeat(1000)]: "value" });
  });
  it("cleans prior generations transactionally without touching unrelated keys", async () => {
    const store = new Store();
    await store.put("other", { retain: true });
    await saveWorldSnapshot(store, largeWorld());
    const old = [...store.data.keys()].filter(k => k !== "world" && k !== "other");
    await saveWorldSnapshot(store, { ...largeWorld(), cycle: 2 });
    expect(old.every(k => !store.data.has(k))).toBe(true);
    expect(await store.get("other")).toEqual({ retain: true });
    await saveWorldSnapshot(store, { small: true });
    expect([...store.data.keys()].sort()).toEqual(["other", "world"]);
  });
  it("rolls back any chunk/publication/cleanup failure to the prior snapshot", async () => {
    const baseline = new Store(); await saveWorldSnapshot(baseline, largeWorld());
    const probe = new Store(); probe.data = structuredClone(baseline.data);
    await saveWorldSnapshot(probe, { ...largeWorld(), cycle: 3 });
    for (const offset of [2, 10, 100, probe.puts - 1, probe.puts]) {
      const store = new Store(); store.data = structuredClone(baseline.data);
      store.failAt = offset;
      await expect(saveWorldSnapshot(store, { ...largeWorld(), cycle: 3 })).rejects.toThrow("injected");
      expect(store.data).toEqual(baseline.data);
      expect(await loadWorldSnapshot(store)).toEqual(largeWorld());
    }
    const store = new Store(); store.data = structuredClone(baseline.data);
    let deleted = 0;
    store.delete = async key => {
      if (++deleted === 5) throw new Error("cleanup failure");
      return store.data.delete(key);
    };
    await expect(saveWorldSnapshot(store, { small: true })).rejects.toThrow("cleanup");
    expect(store.data).toEqual(baseline.data);
  });
  it("fails closed on missing and malformed chunks", async () => {
    const store = new Store(); await saveWorldSnapshot(store, largeWorld());
    const key = [...store.data.keys()].find(k => k !== "world")!;
    const prior = store.data.get(key); store.data.delete(key);
    await expect(loadWorldSnapshot(store)).rejects.toThrow();
    store.data.set(key, { kind: "bogus" });
    await expect(loadWorldSnapshot(store)).rejects.toThrow();
    store.data.set(key, prior);
    expect(await loadWorldSnapshot(store)).toEqual(largeWorld());
  });
  it("fails closed on malformed manifests, cycles, duplicate references and extra chunks", async () => {
    const store = new Store();
    store.data.set("world", { __noema_world_snapshot__: "native-tree-v1", generation: 1, count: 0, root: 0 });
    await expect(loadWorldSnapshot(store)).rejects.toThrow("manifest");
    await expect(saveWorldSnapshot(store, { replacement: true })).rejects.toThrow("manifest");
    for (const node of [
      { kind: "string", left: 0, right: 0 },
      { kind: "array", left: 1, right: 1 },
      { kind: "leaf", value: "ok", extra: true },
    ]) {
      store.data.set("world", { __noema_world_snapshot__: "native-tree-v1", generation: 1, count: 2, root: 0 });
      store.data.set("__noema_world_chunk:1:0", node);
      store.data.set("__noema_world_chunk:1:1", { kind: "leaf", value: [] });
      await expect(loadWorldSnapshot(store)).rejects.toThrow("chunk");
    }
  });
  it("recognizes the documented native size RangeError but propagates unrelated errors", async () => {
    const store = new Store();
    const put = store.put.bind(store);
    store.put = async (key, value) => {
      try { await put(key, value); }
      catch (error) {
        if (String(error).includes("TOOBIG")) throw new RangeError("Values cannot be larger than 131072 bytes.");
        throw error;
      }
    };
    await saveWorldSnapshot(store, largeWorld());
    expect(await loadWorldSnapshot(store)).toEqual(largeWorld());
    const before = structuredClone(store.data);
    const unrelated = new RangeError("Maximum call stack size exceeded");
    store.put = async () => { throw unrelated; };
    await expect(saveWorldSnapshot(store, { next: true })).rejects.toBe(unrelated);
    expect(store.data).toEqual(before);
  });
  it("recovers SQLITE_TOOBIG writes into native chunks and cleans the previous generation", async () => {
    const store = new Store();
    const put = store.put.bind(store);
    let sizeFailures = 0;
    store.put = async (key, value) => {
      try { await put(key, value); }
      catch (error) {
        if (!String(error).includes("TOOBIG")) throw error;
        sizeFailures++;
        throw new Error("string or blob too big: SQLITE_TOOBIG");
      }
    };
    await store.put("unrelated", { retain: true });
    await saveWorldSnapshot(store, { previous: true });
    const world = largeWorld();
    await saveWorldSnapshot(store, world);
    expect(sizeFailures).toBeGreaterThan(1);
    expect(await loadWorldSnapshot(store)).toEqual(world);
    const oldChunks = [...store.data.keys()].filter(key => key.startsWith("__noema_world_chunk:"));
    expect(oldChunks.length).toBeGreaterThan(0);
    const next = { ...world, cycle: 2 };
    await saveWorldSnapshot(store, next);
    expect(await loadWorldSnapshot(store)).toEqual(next);
    expect(oldChunks.every(key => !store.data.has(key))).toBe(true);
    expect(await store.get("unrelated")).toEqual({ retain: true });
  });
  it.each([false, true])("fails closed on an oversized sparse array while retaining prior chunked=%s state", async chunked => {
    const store = new Store();
    await store.put("unrelated", { retain: true });
    const previous = chunked ? largeWorld() : { previous: true };
    await saveWorldSnapshot(store, previous);
    const before = structuredClone(store.data);
    const sparse = new Array(1000);
    sparse[900] = "🌱".repeat(2000);
    expect(serialize({ kind: "leaf", value: sparse }).byteLength).toBeGreaterThan(store.limit);
    const next = { first: "x".repeat(800), sparse };
    await expect(saveWorldSnapshot(store, next)).rejects.toThrow("Unsupported oversized sparse array");
    expect(store.data).toEqual(before);
    expect(await loadWorldSnapshot(store)).toEqual(previous);
    expect(await store.get("unrelated")).toEqual({ retain: true });
    expect(0 in sparse).toBe(false);
    expect(sparse.length).toBe(1000);
  });
  it("never attempts non-atomic fallback on storage without transactions", async () => {
    const store = new Store();
    const legacy = { get: store.get.bind(store), put: store.put.bind(store), delete: store.delete.bind(store) };
    await saveWorldSnapshot(legacy, { previous: true });
    await expect(saveWorldSnapshot(legacy, largeWorld())).rejects.toThrow("TOOBIG");
    expect(await loadWorldSnapshot(legacy)).toEqual({ previous: true });
    expect([...store.data.keys()]).toEqual(["world"]);
  });
  it("retains native exotic leaves and acyclic aliases but rejects oversized cycles", async () => {
    const store = new Store();
    const world = { ...largeWorld(), date: new Date(0), bytes: new Uint8Array([1, 2]), map: new Map([["a", undefined]]), set: new Set(["a"]) };
    await saveWorldSnapshot(store, world);
    expect(await loadWorldSnapshot(store)).toEqual(world);
    const shared = { a: 1 };
    const aliased = { ...world, a: shared, b: shared };
    await saveWorldSnapshot(store, aliased);
    expect(await loadWorldSnapshot(store)).toEqual(aliased);
    const cycle: any = { ...largeWorld() }; cycle.self = cycle;
    await expect(saveWorldSnapshot(store, cycle)).rejects.toThrow("Unsupported");
    expect(await loadWorldSnapshot(store)).toEqual(aliased);
  });
  it.each([
    ["Map", () => new Map([["big", "x".repeat(3000)]])],
    ["Set", () => new Set(["x".repeat(3000)])],
    ["Uint8Array", () => new Uint8Array(5000)],
  ] as const)("rejects an unsupported oversized %s without replacing prior state", async (_name, make) => {
    const store = new Store(); await saveWorldSnapshot(store, { prior: true });
    await expect(saveWorldSnapshot(store, make())).rejects.toThrow("Unsupported");
    expect(await loadWorldSnapshot(store)).toEqual({ prior: true });
  });
});
