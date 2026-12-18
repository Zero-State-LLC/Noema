import { describe, expect, it } from "vitest";
import { enrichEntity } from "../src/actions";
import { canonicalStateMaterial } from "../src/canonical-state";
import { ensureDeepTime, persistDeepTime } from "../src/deep-time";
import { evaluateCanonicalTsReplayWitness } from "../src/psr2-ts-compiler-bridge";
import { runPsr2TsLabAblation, type TsLabAblationSpec } from "../src/psr2-ts-lab-runner";
import { createResearchCheckpoint, runCounterfactualTrial } from "../src/research-lab";
import type { PlayerPrincipal } from "../src/types";
import { resumeFromCheckpoint, type WorldRuntime } from "../src/world-actions";

const player: PlayerPrincipal = {
  player_id: "player.archive", agent_id: "agent.archive", session_id: "sess.archive",
  controller_id: "ctrl.archive", controller_type: "agent", protocol_version: "1",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  authentication_context: "test",
};

function source(history: "legacy" | "empty" | "recorded") {
  const w: WorldRuntime = {
    world_id: "test.hosted-canonical.psr2-restore", world_name: "Archive",
    cycle: 3, sequence: 7, entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub", name: "Hub", description: "A salvage bay.", exits: [],
        entities: [enrichEntity({
          entity_id: "entity.cache", label: "cache", entity_type: "RESOURCE_NODE",
          stock_resource: "materials", stock_amount: 6, max_stock: 6, regen_rate: 1,
        })],
      },
    },
    players: {}, trades: {}, messages: [], organizations: {}, agreements: {},
    seen_idempotency: {}, unsettled: [],
  };
  if (history === "legacy") return w;
  ensureDeepTime(w);
  if (history === "recorded") {
    w.evidence_fragments = [{
      fragment_id: "fragment.1", subject_ref: "entity.cache", kind: "HARVEST",
      cycle: 2, player_id: player.player_id,
    }];
    w.lore_attractors = [{ attractor_id: "lore.1", label: "archive", weight: 1, basin: "forming" }];
    w.norm_ratchets = {
      hub: { key: "hub", reversal_cost: 1, path_dependence_strength: 1, established_cycle: 2, hits: 1 },
    };
    persistDeepTime(w);
  }
  return w;
}

const settings: TsLabAblationSpec = {
  steps: 2, base_now_ms: 1_700_000_000_000,
  controllers: [{ principal: player, script: [
    { command: "ENTER_WORLD" },
    { command: "HARVEST", arguments: { entity_id: "entity.cache", amount: 1 } },
  ] }],
  interventions: [{
    intervention_id: "without.cache", kind: "ABLATION", op: "REMOVE_ENTITY",
    entity_id: "entity.cache", room_id: "room.hub",
  }],
};

async function measure(runner: "Lab" | "Compiler", input: Partial<TsLabAblationSpec>) {
  const spec = { ...settings, ...input };
  const untouched = structuredClone(spec);
  if (runner === "Lab") {
    const result = await runPsr2TsLabAblation(spec);
    expect(spec).toStrictEqual(untouched);
    return { source: result.reproducibility_refs.source_state_digest, replay: result.replay_digest };
  }
  const result = await evaluateCanonicalTsReplayWitness(spec);
  expect(spec).toStrictEqual(untouched);
  return { source: result.source_state_digest, replay: result.witness_digest };
}

describe("PSR-2 source state at a research checkpoint", () => {
  for (const runner of ["Lab", "Compiler"] as const) {
    it.each(["empty", "recorded", "paired", "embedded"] as const)(
      runner + " preserves the pre-command digest and replay for %s history",
      async (variant) => {
        const world = source(variant === "empty" ? "empty" : "recorded");
        const expected = (await canonicalStateMaterial(world)).state_digest;
        const fresh = await measure(runner, { world_state: world });
        expect(fresh.source).toBe(expected);
        const saved = JSON.parse(JSON.stringify(await createResearchCheckpoint(world)));
        // A serialized digest is a claim. Derive it again from the restored state.
        saved.source_state_digest = "sha256:" + "0".repeat(64);
        const later = source("empty");
        later.sequence += 8;
        later.cycle += 1;
        later.rooms["room.hub"].entities[0].stock_amount = 0;
        const supplied = variant === "paired"
          ? { checkpoint: saved.checkpoint, world_state: later }
          : variant === "embedded"
            ? { checkpoint: { ...saved.checkpoint, world_state: later } }
            : { checkpoint: saved };
        expect(await measure(runner, supplied)).toEqual(fresh);
        const legacy = source("legacy");
        const historical = await createResearchCheckpoint(legacy);
        expect(await measure(runner, { checkpoint: historical })).toEqual(
          await measure(runner, { checkpoint: legacy }),
        );
        await expect(measure(runner, { checkpoint: saved.checkpoint })).rejects.toThrow(/requires world_state/);
        await expect(measure(runner, { checkpoint: { ...saved, checkpoint: null } })).rejects.toThrow();
        await expect(measure(runner, {})).rejects.toThrow(/requires either/);
      },
    );
  }

  it.each(["empty", "recorded"] as const)("restores %s history even before a first observation", async (history) => {
    const world = source(history);
    const saved = await createResearchCheckpoint(world);
    const untouched = structuredClone(saved);
    const trial = await runCounterfactualTrial(saved, [], [], { steps: 1 });
    for (const arm of Object.values(trial.arms).flat()) {
      expect(arm.metrics.attempted_actions).toBe(0);
      expect(arm.committed_events).toEqual([]);
      expect(arm.metrics.state_digest).toBe(saved.source_state_digest);
    }
    expect(saved).toStrictEqual(untouched);
    // The low-level primitive still drops any later derived values.
    const raw = source("recorded");
    resumeFromCheckpoint(raw, saved.checkpoint);
    expect(raw.evidence_fragments).toBeUndefined();
    expect(raw.lore_attractors).toBeUndefined();
    expect(raw.norm_ratchets).toBeUndefined();
  });
});
