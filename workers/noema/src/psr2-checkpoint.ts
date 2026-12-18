import { enrichEntity } from "./actions";
import { canonicalStateMaterial } from "./canonical-state";
import { isPlainObject } from "./guards";
import {
  createResearchCheckpoint,
  restoreResearchFork,
  type CheckpointInput,
  type ResearchCheckpoint,
} from "./research-lab";
import type { Checkpoint } from "./types";
import type { WorldRuntime } from "./world-actions";

function hydrateWorldEntities(world: WorldRuntime): WorldRuntime {
  const cloned = structuredClone(world);
  if (isPlainObject(cloned.rooms)) {
    for (const room of Object.values(cloned.rooms)) {
      if (!room || !Array.isArray(room.entities)) continue;
      room.entities = room.entities.map((ent) => {
        if (ent && typeof ent === "object" && !("affordances" in ent && Array.isArray(ent.affordances))) {
          return enrichEntity(ent);
        }
        return ent;
      });
    }
  }
  return cloned;
}

/** Lab and Compiler must identify the same starting state for the same replay. */
export async function preparePsr2Checkpoint(
  spec: { checkpoint?: CheckpointInput; world_state?: WorldRuntime },
  runner: "lab" | "compiler",
) {
  const label = runner === "lab" ? "PSR-2 TS Lab ablation" : "Canonical TS compiler replay";
  const input = spec.checkpoint;
  let originalWorldRef: WorldRuntime | undefined;
  let supplied: Checkpoint | undefined;
  if (!input) {
    originalWorldRef = spec.world_state;
    if (!originalWorldRef) throw new Error(label + " requires either `checkpoint` or `world_state`.");
  } else if ("world" in input && "checkpoint" in input && input.world) {
    if (!input.checkpoint) throw new Error(label + " requires a checkpoint for the supplied world.");
    originalWorldRef = input.world;
    supplied = input.checkpoint;
  } else if ("rooms" in input && "players" in input) {
    originalWorldRef = input;
  } else {
    const raw = input as Checkpoint & { world_state?: WorldRuntime };
    supplied = raw;
    originalWorldRef = raw.world_state ?? spec.world_state;
    if (!originalWorldRef) throw new Error(label + " requires world_state or ResearchCheckpoint.");
  }

  const originalWorldBeforeDigest = (await canonicalStateMaterial(originalWorldRef)).state_digest;
  const world = hydrateWorldEntities(originalWorldRef);
  let checkpoint: ResearchCheckpoint;
  if (supplied) {
    // An earlier snapshot can accompany a later base world. Never recapture it
    // or trust a digest provided by the caller.
    const saved = structuredClone(supplied);
    const restored = restoreResearchFork(world, saved);
    const { state_digest } = await canonicalStateMaterial(restored);
    checkpoint = { checkpoint: saved, world, source_state_digest: state_digest };
  } else {
    checkpoint = await createResearchCheckpoint(world, `psr2-ts-${runner}-checkpoint`);
  }
  return { checkpoint, originalWorldRef, originalWorldBeforeDigest };
}
