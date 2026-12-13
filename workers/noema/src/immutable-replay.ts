import type { CommandResult } from "./types";
import type { WorldRuntime } from "./world-actions";

// Only detached, recursively frozen wire values enter this set. A shallow
// Object.freeze supplied by another caller cannot grant sharing rights.
const sealed = new WeakSet<CommandResult>();

function freezeTree(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  for (const child of Object.values(value)) freezeTree(child);
  Object.freeze(value);
}

export function immutableReplay(value: CommandResult): boolean {
  return sealed.has(value);
}

export function detachReplay(world: WorldRuntime): void {
  // Unknown or partially restored tempo policies must retain mutable slots.
  if (world.player_tempo_policy_version !== undefined || world.player_tempo !== undefined) return;
  const entries = world.seen_idempotency;
  for (const [key, value] of Object.entries(entries || {})) {
    if (sealed.has(value)) continue;
    // Split storage persists JSON. Detach nested observation fields from
    // both the actor's live state and any result returned to a caller.
    const copy: CommandResult = JSON.parse(JSON.stringify(value));
    freezeTree(copy);
    sealed.add(copy);
    entries[key] = copy;
  }
}

export function cloneWithReplay<T extends WorldRuntime>(world: T): T {
  if (world.player_tempo_policy_version !== undefined || world.player_tempo !== undefined) return structuredClone(world);
  const entries = Object.entries(world.seen_idempotency ?? {});
  // Mutable tempo outcomes can be revised in place. Preserve normal clone
  // semantics (including shared references) for any mixed or legacy map.
  if (!entries.length || entries.some(([, value]) => !sealed.has(value))) return structuredClone(world);
  return { ...structuredClone({ ...world, seen_idempotency: {} }), seen_idempotency: Object.fromEntries(entries) };
}
