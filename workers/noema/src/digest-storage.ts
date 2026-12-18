import type { DigestEvent } from "./operator-digests";
import {
  isWorldSnapshotManifest, loadWorldSnapshot, saveWorldSnapshotInTransaction,
  type WorldSnapshotStorage,
} from "./world-storage";

// Use the existing native tree transaction codec with a disjoint key space.
// Unsplit arrays retain their original key and representation.
const key = (part: string) => part === "world" ? "digest_events" : "digest:" + part;

function scope(tx: WorldSnapshotStorage): WorldSnapshotStorage {
  return {
    get: <T>(part: string) => tx.get<T>(key(part)),
    put: (part, value) => tx.put(key(part), value),
    delete: part => tx.delete(key(part)),
  };
}

function rows(value: unknown): DigestEvent[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Malformed digest history");
  return value;
}

export async function loadDigest(storage: WorldSnapshotStorage): Promise<DigestEvent[]> {
  const root = await storage.get("digest_events");
  if (!isWorldSnapshotManifest(root)) return rows(root);
  if (!storage.transaction) throw new Error("Digest tree requires atomic storage");
  // Re-read the root in the transaction in case a newer generation replaced it.
  return storage.transaction(async tx => rows(await loadWorldSnapshot(scope(tx))));
}

export async function saveDigestInTransaction(tx: WorldSnapshotStorage, value: unknown): Promise<void> {
  if (!Array.isArray(value)) throw new Error("Malformed digest history");
  await saveWorldSnapshotInTransaction(scope(tx), value);
}
