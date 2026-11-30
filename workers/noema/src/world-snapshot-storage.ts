import type { CommandResult } from "./types";
import type { WorldRuntime } from "./world-actions";

export const REPLAY_RECEIPT_LIMIT = 200;
const FORMAT = "noema-world-chunks/1";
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
type Player = WorldRuntime["players"][string];
type Presence = Record<string, Pick<Player, "last_seen_ms" | "controlling_session_id">>;
type Snapshot = {
  generation: string;
  state: PreparedBlob;
  presence: PreparedBlob;
  replay: Map<string, PreparedBlob>;
};

function isPointer(world: StoredWorld | undefined): world is SnapshotPointer {
  return world != null && "format" in world && world.format === FORMAT;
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

async function prepare(value: unknown, previous?: PreparedBlob): Promise<PreparedBlob> {
  const json = JSON.stringify(value);
  if (json === previous?.json) return previous;
  const bytes = encoder.encode(json);
  const parts = Math.ceil(bytes.length / CHUNK_BYTES);
  if (bytes.length > MAX_BYTES) throw new Error("TOOBIG world snapshot component");
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { ref: { digest, parts }, json, size: bytes.length, bytes };
}

function readBlob(ref: BlobRef, stored: Map<string, Uint8Array>): PreparedBlob {
  const keys = keysFor(ref);
  let json = "";
  let size = 0;
  // UTF-8 characters can straddle chunks.
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const [index, key] of keys.entries()) {
    const part = stored.get(key);
    if (!part) throw new Error("Missing world snapshot chunk");
    size += part.length;
    json += text.decode(part, { stream: index < keys.length - 1 });
  }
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
  for (const ref of pointer.replay) {
    const blob = readBlob(ref, chunks);
    const [key] = JSON.parse(blob.json) as [string, CommandResult];
    if (typeof key !== "string" || replay.has(key)) throw new Error("Invalid world replay entry");
    replay.set(key, blob);
  }
  return {
    generation: pointer.generation,
    state: readBlob(pointer.state, chunks),
    presence: readBlob(pointer.presence, chunks),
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

  constructor(private readonly storage: DurableObjectStorage, private readonly enabled: boolean) {}

  private async read(): Promise<{ world?: WorldRuntime; generation?: string }> {
    const root = await this.storage.get<StoredWorld>("world");
    if (!isPointer(root)) return { world: root };
    const cached = this.cached;
    if (cached?.generation === root.generation) {
      return { world: materialize(cached, root.world_id), generation: root.generation };
    }
    const loaded = await this.storage.transaction(async (tx) => {
      const current = await tx.get<StoredWorld>("world");
      if (!isPointer(current)) return { world: current };
      return { snapshot: await readSnapshot(tx, current), worldId: current.world_id };
    });
    if (!loaded.snapshot) return { world: loaded.world };
    const world = materialize(loaded.snapshot, loaded.worldId);
    this.cached = loaded.snapshot;
    return { world, generation: loaded.snapshot.generation };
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

  async save(world: WorldRuntime, meta?: unknown, replace = false): Promise<void> {
    const previousGeneration = this.generation;
    // Disabling the flag prevents new conversions. Existing pointers stay readable and writable.
    const replacingSplitWorld = replace && isPointer(await this.storage.get<StoredWorld>("world"));
    if (!this.enabled && previousGeneration === undefined && !replacingSplitWorld) {
      if (meta === undefined) await this.storage.put("world", world);
      else await this.storage.put({ world, world_meta: meta });
      return;
    }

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
      const prepared = await prepare(entry, cached?.replay.get(entry[0]));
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
      const currentPointer = isPointer(current) ? current : undefined;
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
      for (const group of batch(Object.entries(puts))) await tx.put(Object.fromEntries(group));
      const obsolete = [...previousKeys].filter((key) => !allKeys.has(key));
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
