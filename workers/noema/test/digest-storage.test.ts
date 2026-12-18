import { expect, it } from "vitest";
import { loadDigest, saveDigestInTransaction } from "../src/digest-storage";
import type { WorldSnapshotStorage } from "../src/world-storage";

it("keeps native history separate from world chunks and retires it on flat replacement", async () => {
  const rows = new Map<string, unknown>([["world", 7], ["__noema_world_chunk:0:0", "keep"]]);
  const tx: WorldSnapshotStorage = {
    async get<T>(key: string) { return rows.get(key) as T | undefined; },
    async put(key, value) {
      if (JSON.stringify(value).length > 240) throw new Error("SQLITE_TOOBIG");
      rows.set(key, structuredClone(value));
    },
    async delete(key) { return rows.delete(key); },
  };
  const db: WorldSnapshotStorage = { ...tx, transaction: fn => fn(tx) };
  const history = Array.from({ length: 30 }, (_, i) => ({
    sequence: i + 1, event_id: "e." + i, event_type: "MOVE", cycle: i, at: 100 + i,
    payload: { optional: undefined },
  }));
  await saveDigestInTransaction(tx, history);
  expect(await loadDigest(db)).toStrictEqual(history);
  expect(rows.get("world")).toBe(7);
  await expect(loadDigest(tx)).rejects.toThrow("atomic storage");
  const part = [...rows.keys()].find(k => k.startsWith("digest:"))!;
  const value = rows.get(part);
  rows.delete(part);
  await expect(loadDigest(db)).rejects.toThrow("Missing or malformed");
  rows.set(part, value);
  await saveDigestInTransaction(tx, history.slice(-1));
  expect(rows.size).toBe(3);
  expect(rows.get("__noema_world_chunk:0:0")).toBe("keep");
  expect(rows.get("digest_events")).toStrictEqual(history.slice(-1));
});

it("propagates unrelated errors and rejects damaged roots", async () => {
  const tx: WorldSnapshotStorage = {
    async get<T>() { return undefined as T | undefined; },
    async put() { throw new Error("offline"); },
    async delete() { throw new Error("unexpected deletion"); },
  };
  await expect(saveDigestInTransaction(tx, [])).rejects.toThrow("offline");
  await expect(loadDigest({ ...tx, async get<T>() { return { bad: true } as T; } })).rejects.toThrow("Malformed");
});
