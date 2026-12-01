/** Native structured-value storage. No JSON or runtime-specific serializers are used. */
interface SnapshotTransaction {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<unknown>;
}
export interface WorldSnapshotStorage extends SnapshotTransaction {
  transaction?<T>(callback: (transaction: SnapshotTransaction) => Promise<T>): Promise<T>;
}
const TAG = "__noema_world_snapshot__";
const FORMAT = "native-tree-v1";
const PREFIX = "__noema_world_chunk:";
export interface WorldSnapshotManifest {
  __noema_world_snapshot__: "native-tree-v1";
  generation: number;
  count: number;
  root: number;
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function integer(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
export function isWorldSnapshotManifest(value: unknown): value is WorldSnapshotManifest {
  return record(value) && value[TAG] === FORMAT && integer(value.generation) &&
    integer(value.count) && value.count > 0 && integer(value.root) && value.root < value.count &&
    Object.keys(value).length === 4;
}
function manifest(value: unknown): WorldSnapshotManifest | undefined {
  if (!record(value) || !Object.hasOwn(value, TAG)) return undefined;
  if (!isWorldSnapshotManifest(value)) throw new Error("Malformed world snapshot manifest");
  return value;
}
function key(generation: number, id: number): string { return `${PREFIX}${generation}:${id}`; }
/** Format marker of the flag-gated split store in world-snapshot-storage.ts. */
export const CHUNKED_WORLD_FORMAT = "noema-world-chunks/1";
/** True for a split-store root. This module never reads or overwrites one. */
export function isChunkedWorldPointer(value: unknown): boolean {
  return record(value) && value.format === CHUNKED_WORLD_FORMAT;
}
function refuseChunked(value: unknown): void {
  if (isChunkedWorldPointer(value)) {
    throw new Error("World snapshot uses noema-world-chunks/1 and requires the format-aware store");
  }
}
/** Every chunk key owned by a native-tree-v1 manifest. */
export function nativeWorldSnapshotKeys(value: WorldSnapshotManifest): string[] {
  return Array.from({ length: value.count }, (_, id) => key(value.generation, id));
}
function tooBig(error: unknown): boolean {
  return /\b(?:SQLITE_)?TOOBIG\b/i.test(String(error)) ||
    (error instanceof RangeError && /^Values cannot be larger than \d+ bytes\.?$/.test(error.message));
}
function corrupt(): never { throw new Error("Missing or malformed world snapshot chunk"); }

export async function loadWorldSnapshot<T>(storage: Pick<SnapshotTransaction, "get"> & Partial<Pick<WorldSnapshotStorage, "transaction">>): Promise<T | undefined> {
  // A read transaction prevents a concurrent save deleting the generation being read.
  if (storage.transaction) return storage.transaction(tx => loadWorldSnapshot<T>({ get: tx.get.bind(tx) }));
  const stored = await storage.get("world");
  refuseChunked(stored);
  const meta = manifest(stored);
  if (!meta) return stored as T | undefined;
  const visited = new Set<number>();
  const read = async (id: unknown): Promise<unknown> => {
    if (!integer(id) || id >= meta.count || visited.has(id)) return corrupt();
    visited.add(id);
    const node = await storage.get(key(meta.generation, id));
    if (!record(node) || typeof node.kind !== "string") return corrupt();
    if (node.kind === "leaf" && Object.keys(node).length === 2 && Object.hasOwn(node, "value")) return node.value;
    if (node.kind === "field" && Object.keys(node).length === 3) {
      const name = await read(node.key);
      if (typeof name !== "string") return corrupt();
      const result = {};
      Object.defineProperty(result, name, { value: await read(node.value), writable: true, enumerable: true, configurable: true });
      return result;
    }
    if (node.kind === "item" && Object.keys(node).length === 2) return [await read(node.value)];
    if (!["object", "array", "string"].includes(node.kind) || Object.keys(node).length !== 3) return corrupt();
    const left = await read(node.left);
    const right = await read(node.right);
    if (node.kind === "string") {
      if (typeof left !== "string" || typeof right !== "string") return corrupt();
      return left + right;
    }
    if (node.kind === "array") {
      if (!Array.isArray(left) || !Array.isArray(right)) return corrupt();
      return left.concat(right);
    }
    if (!record(left) || !record(right) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(left)) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(right))) return corrupt();
    const result = {};
    for (const part of [left, right]) for (const name of Object.keys(part)) {
      if (Object.hasOwn(result, name)) return corrupt();
      Object.defineProperty(result, name, { value: part[name], writable: true, enumerable: true, configurable: true });
    }
    return result;
  };
  const result = await read(meta.root);
  if (visited.size !== meta.count) return corrupt();
  return result as T;
}

export async function saveWorldSnapshot(storage: WorldSnapshotStorage, world: unknown): Promise<void> {
  // Refuse reserved metadata masquerading as a legacy payload.
  if (record(world) && Object.hasOwn(world, TAG)) throw new Error("Reserved world snapshot metadata key");
  if (!storage.transaction) {
    const current = await storage.get("world");
    refuseChunked(current);
    if (manifest(current)) {
      throw new Error("World snapshot replacement requires atomic storage transactions");
    }
    // Compatibility for legacy test/platform adapters. Never publish chunks
    // without a transaction, and never split unrelated write failures.
    await storage.put("world", world);
    return;
  }
  await storage.transaction(async tx => {
    refuseChunked(await tx.get("world"));
    await saveWorldSnapshotInTransaction(tx, world);
  });
}

/**
 * The native-tree-v1 writer inside a caller-owned transaction. The caller is
 * responsible for any other format's chunks (the format-aware store deletes
 * noema-world-chunks/1 parts in the same transaction when converting back).
 */
export async function saveWorldSnapshotInTransaction(tx: SnapshotTransaction, world: unknown): Promise<void> {
  if (record(world) && Object.hasOwn(world, TAG)) throw new Error("Reserved world snapshot metadata key");
  // Re-read in the transaction so retries and overlapping writes select a fresh generation.
  const old = manifest(await tx.get("world"));
  try { await tx.put("world", world); }
  catch (error) {
    if (!tooBig(error)) throw error;
    const generation = (old?.generation ?? 0) + 1;
    if (!Number.isSafeInteger(generation)) throw new Error("World snapshot generation exhausted");
    // World snapshots are value trees. Acyclic aliases may occur in replay
    // receipts and are reconstructed as equal values across chunk boundaries.
    // Cycles cannot be represented by this tree codec and fail closed.
    const ancestors = new WeakSet<object>();
    const checkTree = (value: unknown): void => {
      if (value === null || typeof value !== "object") return;
      if (ancestors.has(value)) throw new Error("Unsupported oversized cyclic native value");
      ancestors.add(value);
      if (value instanceof Map) for (const [k, v] of value) { checkTree(k); checkTree(v); }
      else if (value instanceof Set) for (const item of value) checkTree(item);
      else if (ArrayBuffer.isView(value)) checkTree(value.buffer);
      else for (const name of Object.keys(value)) checkTree((value as Record<string, unknown>)[name]);
      ancestors.delete(value);
    };
    checkTree(world);
    let count = 0;
    const write = async (value: unknown): Promise<number> => {
      const id = count++;
      try { await tx.put(key(generation, id), { kind: "leaf", value }); return id; }
      catch (error) { if (!tooBig(error)) throw error; }
      let node: Record<string, unknown>;
      if (typeof value === "string" && value.length > 1) {
        const middle = Math.floor(value.length / 2);
        node = { kind: "string", left: await write(value.slice(0, middle)), right: await write(value.slice(middle)) };
      } else if (Array.isArray(value) && value.length > 0) {
        if (Object.keys(value).length !== value.length || Object.keys(value).some(k => !/^(0|[1-9]\d*)$/.test(k) || Number(k) >= value.length)) throw new Error("Unsupported oversized sparse array or array properties");
        if (value.length === 1) node = { kind: "item", value: await write(value[0]) };
        else {
          const middle = Math.floor(value.length / 2);
          node = { kind: "array", left: await write(value.slice(0, middle)), right: await write(value.slice(middle)) };
        }
      } else if (record(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
        const names = Object.keys(value);
        if (!names.length) throw new Error("Unsupported oversized empty object");
        if (names.length === 1) node = { kind: "field", key: await write(names[0]), value: await write(value[names[0]]) };
        else {
          const middle = Math.floor(names.length / 2);
          const part = (keys: string[]) => Object.fromEntries(keys.map(name => [name, value[name]]));
          node = { kind: "object", left: await write(part(names.slice(0, middle))), right: await write(part(names.slice(middle))) };
        }
      } else throw new Error("Unsupported oversized native value");
      await tx.put(key(generation, id), node);
      return id;
    };
    const root = await write(world);
    const next: WorldSnapshotManifest = { [TAG]: FORMAT, generation, count, root };
    await tx.put("world", next);
  }
  if (old) for (let id = 0; id < old.count; id++) await tx.delete(key(old.generation, id));
}
