import { immutableReplay } from "./immutable-replay";
import { saveDigestInTransaction } from "./digest-storage";
import type { CommandResult } from "./types";
import type { WorldRuntime } from "./world-actions";
import {
  CHUNKED_WORLD_FORMAT,
  isWorldSnapshotManifest,
  loadWorldSnapshot,
  nativeWorldSnapshotKeys,
  saveWorldSnapshot,
  saveWorldSnapshotInTransaction,
} from "./world-storage";

export const REPLAY_RECEIPT_LIMIT = 200;
const FORMAT = CHUNKED_WORLD_FORMAT;
const CHUNK_BYTES = 96 * 1024;
const STORAGE_BATCH = 32;
const MAX_CHUNKS = 512;
const MAX_BYTES = 16 * 1024 * 1024;
const encoder = new TextEncoder();

type BlobRef = { digest: string; parts: number };
type SnapshotPointer = {
  format: typeof FORMAT;
  world_id: string;
  generation: string;
  state: BlobRef;
  presence: BlobRef;
  replay: BlobRef[];
};
type StoredWorld = WorldRuntime | SnapshotPointer;
type PreparedBlob = { ref: BlobRef; json: string; size: number; bytes?: Uint8Array };
// Identity reuse is valid only for a detached immutable receipt and
// its own prepared entry. A renamed key changes the JSON and its digest.
const preparedReceipts = new WeakMap<CommandResult, PreparedBlob>();
type Player = WorldRuntime["players"][string];
type Presence = Record<string, Pick<Player, "last_seen_ms" | "controlling_session_id">>;
type Snapshot = {
  generation: string;
  state: PreparedBlob;
  presence: PreparedBlob;
  replay: Map<string, PreparedBlob>;
};

/**
 * Stored root formats under the `world` key:
 * - "absent": nothing stored.
 * - "plain": a whole world value (both stores write this when it fits).
 * - "native-tree-v1": main's lossless manifest (default production format).
 * - "noema-world-chunks/1": the flag-gated split replay/presence store.
 * Detection is exhaustive and fails closed, so neither format is ever read as the other.
 */
export type WorldSnapshotFormat = "absent" | "plain" | "native-tree-v1" | typeof CHUNKED_WORLD_FORMAT;
const NATIVE_TAG = "__noema_world_snapshot__";

export function detectWorldFormat(root: unknown): WorldSnapshotFormat {
  if (root === undefined) return "absent";
  // A world value is always a plain object. Anything else is corrupt, never a world.
  if (root === null || typeof root !== "object" || Array.isArray(root)) {
    throw new Error("Malformed world snapshot root");
  }
  const native = Object.hasOwn(root, NATIVE_TAG);
  // A world has no own "format" key, so any marker other than ours is an unknown format.
  if (Object.hasOwn(root, "format") && (root as { format?: unknown }).format !== FORMAT) {
    throw new Error("Unknown world snapshot format");
  }
  const chunked = Object.hasOwn(root, "format");
  if (native && chunked) throw new Error("Ambiguous world snapshot root");
  if (native) {
    if (!isWorldSnapshotManifest(root)) throw new Error("Malformed world snapshot manifest");
    return "native-tree-v1";
  }
  if (chunked) {
    const pointer = root as Partial<SnapshotPointer>;
    if (typeof pointer.world_id !== "string" || typeof pointer.generation !== "string" ||
        !pointer.state || !pointer.presence || !Array.isArray(pointer.replay)) {
      throw new Error("Malformed noema-world-chunks/1 pointer");
    }
    return FORMAT;
  }
  return "plain";
}

/** Comparable identity of a stored root: a manifest or pointer names its generation, a plain root is its value. */
function rootToken(root: unknown): string {
  return root === undefined ? "absent" : JSON.stringify(root);
}

function isPointer(world: unknown): world is SnapshotPointer {
  return detectWorldFormat(world) === FORMAT;
}

function pointerKeys(pointer: SnapshotPointer): string[] {
  return [pointer.state, pointer.presence, ...pointer.replay].flatMap(keysFor);
}

function partKey(ref: BlobRef, part: number): string {
  return `world.snapshot.${ref.digest}.${part}`;
}

function keysFor(ref: BlobRef): string[] {
  if (!/^[0-9a-f]{64}$/.test(ref.digest) ||
      !Number.isInteger(ref.parts) || ref.parts < 1 || ref.parts > MAX_CHUNKS) {
    throw new Error("Invalid world snapshot reference");
  }
  return Array.from({ length: ref.parts }, (_, index) => partKey(ref, index));
}

function batch<T>(values: T[]): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < values.length; i += STORAGE_BATCH) {
    batches.push(values.slice(i, i + STORAGE_BATCH));
  }
  return batches;
}

async function digestBytes(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function prepare(value: unknown, previous?: PreparedBlob): Promise<PreparedBlob> {
  const json = JSON.stringify(value);
  if (json === previous?.json) return previous;
  const bytes = encoder.encode(json);
  const parts = Math.ceil(bytes.length / CHUNK_BYTES);
  if (bytes.length > MAX_BYTES) throw new Error("TOOBIG world snapshot component");
  const digest = await digestBytes(bytes);
  return { ref: { digest, parts }, json, size: bytes.length, bytes };
}

async function readBlob(ref: BlobRef, stored: Map<string, Uint8Array>): Promise<PreparedBlob> {
  const keys = keysFor(ref);
  const parts = keys.map(key => {
    const part = stored.get(key);
    if (!part) throw new Error("Missing world snapshot chunk");
    return part;
  });
  // Hash original bytes. Only multi-part values require a contiguous copy.
  const size = parts.reduce((n, part) => n + part.length, 0);
  const bytes = parts.length === 1 ? parts[0] : new Uint8Array(size);
  if (parts.length > 1) {
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
  }
  if (await digestBytes(bytes) !== ref.digest) throw new Error("World snapshot digest mismatch");
  const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  return { ref, json, size };
}

async function readSnapshot(tx: DurableObjectTransaction, pointer: SnapshotPointer): Promise<Snapshot> {
  if (!Array.isArray(pointer.replay) || pointer.replay.length > REPLAY_RECEIPT_LIMIT) {
    throw new Error("Invalid world replay manifest");
  }
  const refs = [pointer.state, pointer.presence, ...pointer.replay];
  const keys = refs.flatMap(keysFor);
  if (keys.length > MAX_CHUNKS) throw new Error("Invalid world snapshot manifest size");
  const chunks = new Map<string, Uint8Array>();
  let size = 0;
  for (const group of batch(keys)) {
    for (const [key, value] of await tx.get<Uint8Array>(group)) {
      if (!(value instanceof Uint8Array) || value.length === 0 || value.length > CHUNK_BYTES) {
        throw new Error("Invalid world snapshot chunk");
      }
      size += value.length;
      if (size > MAX_BYTES) throw new Error("Invalid world snapshot byte size");
      chunks.set(key, value);
    }
  }
  const replay = new Map<string, PreparedBlob>();
  // Bound concurrent hashes and preserve FIFO order regardless of completion.
  for (let i = 0; i < pointer.replay.length; i += 8) {
    const verified = await Promise.all(pointer.replay.slice(i, i + 8).map(ref => readBlob(ref, chunks)));
    for (const blob of verified) {
      const [key] = JSON.parse(blob.json) as [string, CommandResult];
      if (typeof key !== "string" || replay.has(key)) throw new Error("Invalid world replay entry");
      replay.set(key, blob);
    }
  }
  return {
    generation: pointer.generation,
    state: await readBlob(pointer.state, chunks),
    presence: await readBlob(pointer.presence, chunks),
    replay,
  };
}

function materialize(snapshot: Snapshot, worldId: string): WorldRuntime {
  const world = JSON.parse(snapshot.state.json) as WorldRuntime;
  if (world.world_id !== worldId) throw new Error("Persisted snapshot world identity mismatch");
  const presence = JSON.parse(snapshot.presence.json) as Presence;
  for (const [id, values] of Object.entries(presence)) {
    if (!Object.hasOwn(world.players, id)) throw new Error("Invalid world snapshot presence entry");
    Object.assign(world.players[id], values);
  }
  world.seen_idempotency = Object.fromEntries(
    [...snapshot.replay.values()].map(({ json }) => JSON.parse(json) as [string, CommandResult]),
  );
  return world;
}

export class WorldSnapshotStorage {
  private generation: string | undefined;
  private cached: Snapshot | undefined;
  /** Set only by migrate("native-tree-v1"), which must retire split chunks atomically. */
  private converting = false;
  /** Root a migrate() read, rechecked inside its write transaction (stale-writer fence). */
  private expectedRoot: string | undefined;

  constructor(private readonly storage: DurableObjectStorage, private readonly enabled: boolean) {}

  private async read(): Promise<{ world?: WorldRuntime; generation?: string; format: WorldSnapshotFormat; root?: unknown }> {
    const root = await this.storage.get<StoredWorld>("world");
    const format = detectWorldFormat(root);
    if (format === "absent" || format === "plain") return { world: root as WorldRuntime | undefined, format, root };
    if (format === "native-tree-v1") {
      // Main's reader, unchanged, in its own read transaction. It refuses a
      // split root, so a concurrent conversion fails closed.
      return { world: await loadWorldSnapshot<WorldRuntime>(this.storage), format, root };
    }
    const pointer = root as SnapshotPointer;
    const cached = this.cached;
    if (cached?.generation === pointer.generation) {
      return { world: materialize(cached, pointer.world_id), generation: pointer.generation, format, root };
    }
    const loaded = await this.storage.transaction(async (tx) => {
      const current = await tx.get<StoredWorld>("world");
      const currentFormat = detectWorldFormat(current);
      if (currentFormat !== FORMAT) {
        return { world: await loadWorldSnapshot<WorldRuntime>({ get: tx.get.bind(tx) }), format: currentFormat, root: current };
      }
      const currentPointer = current as SnapshotPointer;
      return { snapshot: await readSnapshot(tx, currentPointer), worldId: currentPointer.world_id, format: currentFormat, root: current };
    });
    if (!("snapshot" in loaded) || !loaded.snapshot) return { world: loaded.world, format: loaded.format, root: loaded.root };
    const world = materialize(loaded.snapshot, loaded.worldId);
    this.cached = loaded.snapshot;
    return { world, generation: loaded.snapshot.generation, format, root: loaded.root };
  }

  /** Stored root format, detected without materializing the world. */
  async format(): Promise<WorldSnapshotFormat> {
    return detectWorldFormat(await this.storage.get<StoredWorld>("world"));
  }

  /**
   * World identity for binding checks. A split root carries world_id itself;
   * other formats use main's reader exactly as before.
   */
  async identity(): Promise<{ world_id?: string } | undefined> {
    const root = await this.storage.get<StoredWorld>("world");
    const format = detectWorldFormat(root);
    if (format === FORMAT) return { world_id: (root as SnapshotPointer).world_id };
    if (format === "native-tree-v1") return loadWorldSnapshot<WorldRuntime>(this.storage);
    return root as WorldRuntime | undefined;
  }

  async load(): Promise<WorldRuntime | undefined> {
    const snapshot = await this.read();
    this.generation = snapshot.generation;
    return snapshot.world;
  }

  /** Admin recovery/compatibility inspections must not change the save fence. */
  async inspect(): Promise<WorldRuntime | undefined> {
    return (await this.read()).world;
  }

  /**
   * Flag on: the split store (a native-tree-v1 root converts forward in one transaction).
   * Flag off: main's native-tree-v1 writer, unchanged. Disabling the flag does not
   * convert an already split world back implicitly; it stays readable and writable
   * until migrate("native-tree-v1") is run.
   */
  async save(
    world: WorldRuntime,
    meta?: unknown,
    replace = false,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    if (this.enabled || this.generation !== undefined) return this.saveChunked(world, meta, replace, extra);
    const root = await this.storage.get<StoredWorld>("world");
    if (detectWorldFormat(root) === FORMAT) return this.saveChunked(world, meta, replace, extra);
    return this.saveNative(world, meta, replace, extra);
  }

  /**
   * Explicit, idempotent migration of the stored world. A second call is a no-op.
   * Converting to the split store retains the newest REPLAY_RECEIPT_LIMIT replay
   * receipts, the same bound the live command path keeps; dropped_receipts reports
   * how many older ones were not carried over. Both directions are fenced: if the
   * stored root changes between this read and the write, the migration throws and
   * leaves the newer rows untouched.
   */
  async migrate(target: "native-tree-v1" | typeof CHUNKED_WORLD_FORMAT): Promise<{
    from: WorldSnapshotFormat; to: WorldSnapshotFormat; changed: boolean; dropped_receipts: number;
  }> {
    const { world, format, generation, root } = await this.read();
    const done = target === FORMAT ? format === FORMAT : format !== FORMAT;
    if (!world || done) return { from: format, to: format, changed: false, dropped_receipts: 0 };
    this.generation = generation;
    const receipts = Object.keys(world.seen_idempotency ?? {}).length;
    const dropped = target === FORMAT ? Math.max(0, receipts - REPLAY_RECEIPT_LIMIT) : 0;
    this.expectedRoot = rootToken(root);
    try {
      if (target === FORMAT) await this.saveChunked(world, undefined, false);
      else {
        this.converting = true;
        try { await this.saveNative(world, undefined, false); } finally { this.converting = false; }
      }
    } finally {
      this.expectedRoot = undefined;
    }
    if (dropped > 0) {
      console.warn(JSON.stringify({ event: "world_snapshot_migration_dropped_replay", world_id: world.world_id, dropped_receipts: dropped, kept: REPLAY_RECEIPT_LIMIT }));
    }
    return { from: format, to: await this.format(), changed: true, dropped_receipts: dropped };
  }

  private assertExpectedRoot(current: unknown): void {
    if (this.expectedRoot !== undefined && rootToken(current) !== this.expectedRoot) {
      throw new Error("World snapshot changed before save");
    }
  }

  private async saveNative(
    world: WorldRuntime,
    meta: unknown,
    replace: boolean,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    const previousGeneration = this.generation;
    const extraEntries = extra ? Object.entries(extra) : [];
    if (!this.storage.transaction) {
      // Legacy test/platform adapters without a transaction API. Preserve atomic
      // batch put pairing when meta or extra entries accompany the world snapshot.
      if (meta === undefined && extraEntries.length === 0) {
        await saveWorldSnapshot(this.storage, world);
      } else {
        const entries: Record<string, unknown> = { world };
        if (meta !== undefined) entries.world_meta = meta;
        if (extra) Object.assign(entries, extra);
        await this.storage.put(entries);
      }
      return;
    }
    if (meta === undefined && extraEntries.length === 0 && previousGeneration === undefined && !this.converting) {
      // Default production path: byte-for-byte main behavior.
      await saveWorldSnapshot(this.storage, world);
      this.generation = undefined;
      this.cached = undefined;
      return;
    }
    await this.storage.transaction(async (tx) => {
      const current = await tx.get<StoredWorld>("world");
      this.assertExpectedRoot(current);
      const currentPointer = isPointer(current) ? current : undefined;
      if (currentPointer && !replace && currentPointer.generation !== previousGeneration) {
        throw new Error("World snapshot changed before save");
      }
      await saveWorldSnapshotInTransaction(tx, world);
      if (meta !== undefined) await tx.put("world_meta", meta);
      for (const [key, value] of extraEntries) {
        if (key === "digest_events") await saveDigestInTransaction(tx, value);
        else await tx.put(key, value);
      }
      if (currentPointer) for (const group of batch(pointerKeys(currentPointer))) await tx.delete(group);
    });
    this.generation = undefined;
    this.cached = undefined;
  }

  private async saveChunked(
    world: WorldRuntime,
    meta: unknown,
    replace: boolean,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    const previousGeneration = this.generation;

    // Canonical snapshots and wire results are JSON. Retain insertion order for FIFO eviction.
    const { seen_idempotency, players, ...state } = world;
    const presence: Presence = Object.create(null);
    const semanticPlayers = Object.fromEntries(Object.entries(players ?? {}).map(([id, player]) => {
      const { last_seen_ms, controlling_session_id, ...semantic } = player;
      if (last_seen_ms !== undefined || controlling_session_id !== undefined) {
        presence[id] = { last_seen_ms, controlling_session_id };
      }
      return [id, semantic];
    }));
    const source = Object.entries(seen_idempotency ?? {});
    const replay = source.slice(-REPLAY_RECEIPT_LIMIT);
    const cached = this.cached;
    // Compare wire JSON, even for the same object, since a reducer can change a pending result in place.
    const snapshot = await prepare({ ...state, players: semanticPlayers }, cached?.state);
    const presenceBlob = await prepare(presence, cached?.presence);
    let size = snapshot.size + presenceBlob.size;
    const entries: PreparedBlob[] = [];
    for (const entry of replay) {
      const previous = cached?.replay.get(entry[0]);
      const stable = immutableReplay(entry[1]);
      const prepared = previous && stable && preparedReceipts.get(entry[1]) === previous
        ? previous : await prepare(entry, previous);
      if (stable) preparedReceipts.set(entry[1], prepared);
      size += prepared.size;
      if (size > MAX_BYTES) throw new Error("TOOBIG world snapshot and replay");
      entries.push(prepared);
    }
    const next: SnapshotPointer = {
      format: FORMAT,
      world_id: world.world_id,
      generation: crypto.randomUUID(),
      state: snapshot.ref,
      presence: presenceBlob.ref,
      replay: entries.map(({ ref }) => ref),
    };
    const all = [snapshot, presenceBlob, ...entries];
    const allKeys = new Set(all.flatMap(({ ref }) => keysFor(ref)));
    if (allKeys.size > MAX_CHUNKS || size > MAX_BYTES) {
      throw new Error("TOOBIG world snapshot and replay");
    }
    const generation = await this.storage.transaction(async (tx) => {
      const current = await tx.get<StoredWorld>("world");
      this.assertExpectedRoot(current);
      const currentFormat = detectWorldFormat(current);
      const currentPointer = currentFormat === FORMAT ? current as SnapshotPointer : undefined;
      // Forward conversion: retire main's native-tree-v1 chunks in this same transaction.
      const nativeKeys = currentFormat === "native-tree-v1"
        ? nativeWorldSnapshotKeys(current as unknown as Parameters<typeof nativeWorldSnapshotKeys>[0])
        : [];
      if (!replace && currentPointer?.generation !== previousGeneration) {
        throw new Error("World snapshot changed before save");
      }
      const previousRefs = currentPointer ? [currentPointer.state, currentPointer.presence, ...currentPointer.replay] : [];
      const previousKeys = new Set(previousRefs.flatMap(keysFor));
      const puts: Record<string, unknown> = {};
      for (const blob of all) {
        for (let i = 0; i < blob.ref.parts; i++) {
          const key = partKey(blob.ref, i);
          if (!previousKeys.has(key)) {
            const bytes = blob.bytes ??= encoder.encode(blob.json);
            puts[key] = bytes.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
          }
        }
      }
      const samePointer = currentPointer && currentPointer.state.digest === next.state.digest &&
        currentPointer.presence.digest === next.presence.digest &&
        currentPointer.replay.length === next.replay.length &&
        currentPointer.replay.every((ref, index) => ref.digest === next.replay[index].digest);
      if (!samePointer) puts.world = next;
      if (meta !== undefined) puts.world_meta = meta;
      for (const [key, value] of Object.entries(extra ?? {})) {
        if (key === "digest_events") await saveDigestInTransaction(tx, value);
        else puts[key] = value;
      }
      for (const group of batch(Object.entries(puts))) await tx.put(Object.fromEntries(group));
      const obsolete = [...previousKeys].filter((key) => !allKeys.has(key)).concat(nativeKeys);
      for (const group of batch(obsolete)) await tx.delete(group);
      return samePointer ? currentPointer.generation : next.generation;
    });
    this.generation = generation;
    for (const blob of all) delete blob.bytes;
    this.cached = {
      generation,
      state: snapshot,
      presence: presenceBlob,
      replay: new Map(replay.map(([key], index) => [key, entries[index]])),
    };
    for (const [key, value] of source.slice(0, Math.max(0, source.length - REPLAY_RECEIPT_LIMIT))) {
      if (seen_idempotency[key] === value) delete seen_idempotency[key];
    }
  }
}
