/**
 * Wave 3 (S11): O(delta) canonical state patching and deterministic checkpoint + delta hydration.
 *
 * Delta commits transmit only structural changes relative to the prior canonical state
 * plus canonical events and the authoritative post-state SHA-256 digest. Periodic full
 * checkpoints (default every 25 revisions, plus bootstrap / cycle boundaries / explicit
 * force_checkpoint) anchor recovery so cold hydration reproduces the exact noema-jcs/1
 * canonical digest bit-for-bit.
 */
import { canonicalWorldState } from "./canonical-state";
import { sha256Hex, stableStringify } from "./genesis";
import type { WorldRuntime } from "./world-actions";

export const DEFAULT_CHECKPOINT_INTERVAL = 25;
export const DELTA_PATCH_VERSION = "noema-delta/1" as const;

export type DeltaPathSegment = string | number;

export type DeltaOp =
  | { op: "set"; path: DeltaPathSegment[]; value: unknown }
  | { op: "del"; path: DeltaPathSegment[] }
  | { op: "arr_push"; path: DeltaPathSegment[]; items: unknown[] }
  | { op: "arr_splice"; path: DeltaPathSegment[]; start: number; deleteCount: number; items?: unknown[] };

export type WorldStateDeltaPatch = {
  version: typeof DELTA_PATCH_VERSION;
  base_revision: number;
  target_revision: number;
  base_digest?: string;
  target_digest?: string;
  ops: DeltaOp[];
};

export type DeltaSettlementRecord =
  | WorldStateDeltaPatch
  | {
      revision?: number;
      sequence?: number;
      state_digest?: string;
      delta_patch?: WorldStateDeltaPatch | null;
    };

export type HydratedCheckpointState = {
  state: Record<string, unknown>;
  canonical_json: string;
  state_digest: string;
  revision: number | null;
  applied_deltas: number;
};

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertSafeKey(key: string): void {
  if (FORBIDDEN_KEYS.has(key)) {
    throw new Error(`DELTA_PATCH_INVALID_KEY: forbidden path segment "${key}"`);
  }
}

/**
 * Strip `undefined` object properties recursively so diffed values match
 * `noema-jcs/1` (`stableStringify`) semantics identically.
 */
function stripUndefinedCanonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedCanonical(item));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v === undefined) continue;
      out[key] = stripUndefinedCanonical(v);
    }
    return out;
  }
  return value;
}

function canonicalDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!canonicalDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    let aCount = 0;
    for (const k of Object.keys(a)) {
      if (a[k] === undefined) continue;
      aCount++;
      if (!Object.hasOwn(b, k) || b[k] === undefined) return false;
      if (!canonicalDeepEqual(a[k], b[k])) return false;
    }
    let bCount = 0;
    for (const k of Object.keys(b)) {
      if (b[k] !== undefined) bCount++;
    }
    return aCount === bCount;
  }
  return false;
}

function diffCanonicalValues(
  before: unknown,
  after: unknown,
  path: DeltaPathSegment[],
  ops: DeltaOp[],
): void {
  if (Object.is(before, after)) return;

  if (isPlainObject(before) && isPlainObject(after)) {
    const beforeKeys = Object.keys(before);
    const afterKeys = Object.keys(after);
    const beforeDefined: string[] = [];
    const afterDefined: string[] = [];
    for (let i = 0; i < beforeKeys.length; i++) {
      const k = beforeKeys[i];
      if (before[k] !== undefined) beforeDefined.push(k);
    }
    for (let i = 0; i < afterKeys.length; i++) {
      const k = afterKeys[i];
      if (after[k] !== undefined) afterDefined.push(k);
    }
    beforeDefined.sort();
    afterDefined.sort();

    for (let i = 0; i < beforeDefined.length; i++) {
      const key = beforeDefined[i];
      if (!Object.hasOwn(after, key) || after[key] === undefined) {
        ops.push({ op: "del", path: [...path, key] });
      }
    }
    for (let i = 0; i < afterDefined.length; i++) {
      const key = afterDefined[i];
      if (!Object.hasOwn(before, key) || before[key] === undefined) {
        ops.push({ op: "set", path: [...path, key], value: stripUndefinedCanonical(after[key]) });
      } else {
        diffCanonicalValues(before[key], after[key], [...path, key], ops);
      }
    }
    return;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    // Same-length fast path: single-pass recursive diff without pre-scan equality!
    if (before.length === after.length) {
      for (let i = 0; i < before.length; i++) {
        diffCanonicalValues(before[i], after[i], [...path, i], ops);
      }
      return;
    }

    let prefix = 0;
    const minLen = Math.min(before.length, after.length);
    while (prefix < minLen && canonicalDeepEqual(before[prefix], after[prefix])) {
      prefix++;
    }

    // Pure append: emit minimal arr_push.
    if (prefix === before.length && after.length > before.length) {
      ops.push({
        op: "arr_push",
        path,
        items: after.slice(prefix).map((item) => stripUndefinedCanonical(item)),
      });
      return;
    }

    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      canonicalDeepEqual(before[before.length - 1 - suffix], after[after.length - 1 - suffix])
    ) {
      suffix++;
    }

    const deleteCount = before.length - prefix - suffix;
    const inserted = after.slice(prefix, after.length - suffix).map((item) => stripUndefinedCanonical(item));
    ops.push({
      op: "arr_splice",
      path,
      start: prefix,
      deleteCount,
      ...(inserted.length > 0 ? { items: inserted } : {}),
    });
    return;
  }

  ops.push({ op: "set", path, value: stripUndefinedCanonical(after) });
}

/**
 * Compute a deterministic structural delta patch transforming `beforeCanonical`
 * into `afterCanonical`. Both inputs should be canonical world state objects
 * (as returned by `canonicalWorldState`).
 */
export function computeCanonicalDelta(
  beforeCanonical: Record<string, unknown>,
  afterCanonical: Record<string, unknown>,
  meta: {
    base_revision: number;
    target_revision: number;
    base_digest?: string;
    target_digest?: string;
  },
): WorldStateDeltaPatch {
  const ops: DeltaOp[] = [];
  diffCanonicalValues(beforeCanonical, afterCanonical, [], ops);
  return {
    version: DELTA_PATCH_VERSION,
    base_revision: meta.base_revision,
    target_revision: meta.target_revision,
    ...(meta.base_digest ? { base_digest: meta.base_digest } : {}),
    ...(meta.target_digest ? { target_digest: meta.target_digest } : {}),
    ops,
  };
}

function resolveContainer(
  root: Record<string, unknown>,
  path: DeltaPathSegment[],
): unknown {
  let cursor: unknown = root;
  for (const segment of path) {
    if (typeof segment === "number") {
      if (!Array.isArray(cursor) || segment < 0 || segment >= cursor.length) {
        throw new Error(`DELTA_PATCH_INVALID_PATH: array index ${segment} out of bounds`);
      }
      cursor = cursor[segment];
    } else {
      assertSafeKey(segment);
      if (!isPlainObject(cursor) || !Object.hasOwn(cursor, segment)) {
        throw new Error(`DELTA_PATCH_INVALID_PATH: missing object key "${segment}"`);
      }
      cursor = cursor[segment];
    }
  }
  return cursor;
}

/** Mutates `target` in place according to `patch`. Caller owns cloning. */
export function applyCanonicalDeltaInPlace(
  target: Record<string, unknown>,
  patch: WorldStateDeltaPatch,
): Record<string, unknown> {
  if (!patch || patch.version !== DELTA_PATCH_VERSION || !Array.isArray(patch.ops)) {
    throw new Error("DELTA_PATCH_UNSUPPORTED_VERSION");
  }
  for (const op of patch.ops) {
    if (op.op === "set") {
      if (op.path.length === 0) {
        if (!isPlainObject(op.value)) {
          throw new Error("DELTA_PATCH_INVALID_ROOT");
        }
        for (const k of Object.keys(target)) delete target[k];
        Object.assign(target, structuredClone(op.value));
        continue;
      }
      const parent = resolveContainer(target, op.path.slice(0, -1));
      const leaf = op.path[op.path.length - 1];
      if (typeof leaf === "number") {
        if (!Array.isArray(parent) || leaf < 0 || leaf > parent.length) {
          throw new Error(`DELTA_PATCH_INVALID_PATH: array set index ${leaf} out of bounds`);
        }
        parent[leaf] = structuredClone(op.value);
      } else {
        assertSafeKey(leaf);
        if (!isPlainObject(parent)) {
          throw new Error(`DELTA_PATCH_INVALID_PATH: expected object parent for "${leaf}"`);
        }
        parent[leaf] = structuredClone(op.value);
      }
      continue;
    }

    if (op.op === "del") {
      if (op.path.length === 0) {
        throw new Error("DELTA_PATCH_INVALID_ROOT");
      }
      const parent = resolveContainer(target, op.path.slice(0, -1));
      const leaf = op.path[op.path.length - 1];
      if (typeof leaf === "number") {
        if (!Array.isArray(parent) || leaf < 0 || leaf >= parent.length) {
          throw new Error(`DELTA_PATCH_INVALID_PATH: array delete index ${leaf} out of bounds`);
        }
        parent.splice(leaf, 1);
      } else {
        assertSafeKey(leaf);
        if (!isPlainObject(parent)) {
          throw new Error(`DELTA_PATCH_INVALID_PATH: expected object parent for delete "${leaf}"`);
        }
        delete parent[leaf];
      }
      continue;
    }

    if (op.op === "arr_push") {
      const container = resolveContainer(target, op.path);
      if (!Array.isArray(container)) {
        throw new Error("DELTA_PATCH_INVALID_PATH: arr_push target is not an array");
      }
      for (const item of op.items) {
        container.push(structuredClone(item));
      }
      continue;
    }

    if (op.op === "arr_splice") {
      const container = resolveContainer(target, op.path);
      if (!Array.isArray(container)) {
        throw new Error("DELTA_PATCH_INVALID_PATH: arr_splice target is not an array");
      }
      const items = op.items ? op.items.map((item) => structuredClone(item)) : [];
      container.splice(op.start, op.deleteCount, ...items);
      continue;
    }

    throw new Error("DELTA_PATCH_UNKNOWN_OP");
  }
  return target;
}

/** Pure helper returning a new canonical state object with `patch` applied. */
export function applyCanonicalDelta(
  baseState: Record<string, unknown>,
  patch: WorldStateDeltaPatch,
): Record<string, unknown> {
  const clone = structuredClone(baseState);
  return applyCanonicalDeltaInPlace(clone, patch);
}

function isWorldStateDeltaPatch(value: unknown): value is WorldStateDeltaPatch {
  return (
    isPlainObject(value) &&
    value.version === DELTA_PATCH_VERSION &&
    Array.isArray(value.ops) &&
    typeof value.base_revision === "number" &&
    typeof value.target_revision === "number"
  );
}

/**
 * Deterministic checkpoint + delta replay hydration.
 *
 * Reconstructs canonical world state from a checkpoint snapshot plus ordered
 * delta patches (or a caller-supplied `applyDelta` reducer), verifying revision
 * continuity and final `noema-jcs/1` SHA-256 digest equivalence.
 */
export async function hydrateFromCheckpointAndDeltas<TDelta = DeltaSettlementRecord>(
  checkpointState: Record<string, unknown> | WorldRuntime,
  deltaEvents: ReadonlyArray<TDelta>,
  applyDelta?: (state: Record<string, unknown>, delta: TDelta) => Record<string, unknown> | Promise<Record<string, unknown>>,
  opts?: {
    checkpointRevision?: number;
    expectedFinalDigest?: string;
    verifyIntermediateDigests?: boolean;
  },
): Promise<HydratedCheckpointState> {
  // Normalize checkpoint input to canonical form (idempotent if already canonical).
  let state = canonicalWorldState(checkpointState as WorldRuntime);
  let currentRevision: number | null =
    typeof opts?.checkpointRevision === "number" ? opts.checkpointRevision : null;
  let lastExpectedDigest: string | undefined = opts?.expectedFinalDigest;
  let appliedDeltas = 0;

  for (const entry of deltaEvents) {
    if (applyDelta) {
      state = await applyDelta(state, entry);
      appliedDeltas++;
      continue;
    }

    const patch: WorldStateDeltaPatch | null = isWorldStateDeltaPatch(entry)
      ? entry
      : isPlainObject(entry) && isWorldStateDeltaPatch(entry.delta_patch)
        ? entry.delta_patch
        : null;

    if (!patch) {
      throw new Error("DELTA_HYDRATE_MISSING_PATCH");
    }

    if (currentRevision !== null && patch.base_revision !== currentRevision) {
      throw new Error(
        `DELTA_HYDRATE_NONCONTIGUOUS_REVISION: expected base_revision ${currentRevision}, got ${patch.base_revision}`,
      );
    }

    if (opts?.verifyIntermediateDigests && patch.base_digest) {
      const beforeDigest = `sha256:${await sha256Hex(stableStringify(state))}`;
      if (beforeDigest !== patch.base_digest) {
        throw new Error(
          `DELTA_HYDRATE_BASE_DIGEST_MISMATCH: expected ${patch.base_digest}, got ${beforeDigest}`,
        );
      }
    }

    state = applyCanonicalDeltaInPlace(state, patch);
    currentRevision = patch.target_revision;
    appliedDeltas++;

    const entryDigest =
      patch.target_digest ??
      (isPlainObject(entry) && typeof entry.state_digest === "string" ? entry.state_digest : undefined);
    if (entryDigest) {
      lastExpectedDigest = entryDigest;
      if (opts?.verifyIntermediateDigests) {
        const afterDigest = `sha256:${await sha256Hex(stableStringify(state))}`;
        if (afterDigest !== entryDigest) {
          throw new Error(
            `DELTA_HYDRATE_TARGET_DIGEST_MISMATCH: expected ${entryDigest}, got ${afterDigest}`,
          );
        }
      }
    }
  }

  const canonical_json = stableStringify(state);
  const state_digest = `sha256:${await sha256Hex(canonical_json)}`;

  if (lastExpectedDigest && state_digest !== lastExpectedDigest) {
    throw new Error(
      `DELTA_HYDRATE_FINAL_DIGEST_MISMATCH: expected ${lastExpectedDigest}, got ${state_digest}`,
    );
  }

  return {
    state,
    canonical_json,
    state_digest,
    revision: currentRevision,
    applied_deltas: appliedDeltas,
  };
}

/**
 * Decides whether a commit writes a full checkpoint snapshot or an O(delta) commit.
 * Safe default: when `checkpointInterval <= 1`, always writes full state_json.
 */
export function shouldPersistCheckpoint(input: {
  checkpointInterval: number;
  expectedRevision: number;
  allowBootstrap?: boolean;
  forceCheckpoint?: boolean;
}): boolean {
  if (input.checkpointInterval <= 1) return true;
  if (input.forceCheckpoint === true) return true;
  if (input.expectedRevision === 0) return true;
  if (input.allowBootstrap === true) return true;
  return (input.expectedRevision + 1) % input.checkpointInterval === 0;
}

export function resolveCheckpointInterval(raw: string | undefined): number {
  if (!raw) return 1;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "default" || trimmed === "auto") return DEFAULT_CHECKPOINT_INTERVAL;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 1 ? parsed : 1;
}
