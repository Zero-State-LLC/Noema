import { sha256Hex, stableStringify } from "./genesis";
import type { WorldRuntime } from "./world-actions";

export const CANONICAL_STATE_VERSION = "noema-jcs/1";

/**
 * Zero-clone canonical view excluding process-local delivery/retry caches and
 * player presence metadata. Read-only: callers must not mutate nested fields.
 * Produces the exact same canonical JSON and SHA-256 digest as `canonicalWorldState`.
 */
export function canonicalWorldView(world: WorldRuntime): Record<string, unknown> {
  const { seen_idempotency: _seen, unsettled: _unsettled, players, ...semantic } = world;
  const canonicalPlayers: Record<string, Record<string, unknown>> = {};
  for (const [id, player] of Object.entries(players || {})) {
    const {
      last_seen_ms: _lastSeen,
      controlling_session_id: _ctrlSess,
      ...semanticPlayer
    } = player as Record<string, unknown>;
    canonicalPlayers[id] = semanticPlayer;
  }
  return { ...semantic, players: canonicalPlayers };
}

/**
 * Excludes process-local delivery and retry caches.  These values do not alter
 * world meaning and must never change the durable state digest.
 */
export function canonicalWorldState(world: WorldRuntime): Record<string, unknown> {
  return structuredClone(canonicalWorldView(world));
}

/**
 * Raised when the canonical serializer produced text that is not valid JSON.
 * This must never be silently persisted or hashed: RFC-0003 requires
 * noema-jcs/1 canonical text to be valid I-JSON. Producers are responsible
 * for filtering `undefined` out of optional-field objects before building
 * semantic world state (see world-actions.ts RECONSTRUCT handling); this is
 * the last-resort backstop so a future producer bug fails loudly here
 * instead of shipping unparsable text into settlement.
 */
export class CanonicalStateSerializationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "CanonicalStateSerializationError";
    if (options?.cause !== undefined) (this as { cause?: unknown }).cause = options.cause;
  }
}

/**
 * Zero-clone digest helper for O(delta) commits that do not serialize or return
 * a mutated copy of `state_json`. Preserves the exact noema-jcs/1 I-JSON validation
 * backstop and produces the bit-for-bit identical `state_digest`.
 */
export async function canonicalStateDigestView(world: WorldRuntime): Promise<{
  state_view: Record<string, unknown>;
  canonical_json: string;
  state_digest: string;
}> {
  const state_view = canonicalWorldView(world);
  const canonical_json = stableStringify(state_view);
  try {
    JSON.parse(canonical_json);
  } catch (cause) {
    throw new CanonicalStateSerializationError(
      "canonical world state serialized to non-JSON text; refusing to hash or persist it. " +
        "An upstream producer wrote an unsupported value (e.g. undefined) into semantic world state.",
      { cause },
    );
  }
  return { state_view, canonical_json, state_digest: `sha256:${await sha256Hex(canonical_json)}` };
}

export async function canonicalStateMaterial(world: WorldRuntime): Promise<{
  state_json: Record<string, unknown>;
  canonical_json: string;
  state_digest: string;
}> {
  const { state_view, canonical_json, state_digest } = await canonicalStateDigestView(world);
  return { state_json: structuredClone(state_view), canonical_json, state_digest };
}

export async function canonicalEventDigest(input: {
  world_id: string;
  sequence: number;
  cycle: number;
  event_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  previous_digest: string | null;
}): Promise<string> {
  const canonical_json = stableStringify(input);
  try {
    // Same I-JSON backstop as canonicalStateMaterial(): event payloads are
    // producer-built `Record<string, unknown>` (settle.ts settlement commit),
    // so an undefined array element in a payload would otherwise be hashed
    // into the durable event digest chain as non-JSON text — the same class
    // of #634 regression, one function lower in the same file.
    JSON.parse(canonical_json);
  } catch (cause) {
    throw new CanonicalStateSerializationError(
      "canonical event digest serialized to non-JSON text; refusing to hash it into the settlement chain. " +
        "An upstream producer wrote an unsupported value (e.g. undefined) into an event payload.",
      { cause },
    );
  }
  return `sha256:${await sha256Hex(canonical_json)}`;
}
