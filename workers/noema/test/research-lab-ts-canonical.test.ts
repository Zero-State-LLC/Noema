import { describe, expect, it } from "vitest";
import { enrichEntity } from "../src/actions";
import { canonicalEventDigest, canonicalStateMaterial } from "../src/canonical-state";
import {
  createResearchCheckpoint,
  createScriptedController,
  minimizeBehavioralWitness,
  runCounterfactualTrial,
  type LabController,
  type LabIntervention,
  type WitnessCandidate,
} from "../src/research-lab";
import type { PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";

function makePrincipal(id: string): PlayerPrincipal {
  return {
    player_id: id,
    agent_id: `agent.${id}`,
    session_id: `sess.${id}`,
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
}

function makeRichWorld(): WorldRuntime {
  return {
    world_id: "test.hosted-canonical.ts-lab",
    world_name: "TS Lab Reach",
    cycle: 1,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Relay Hub",
        description: "Central relay floor with an east corridor.",
        exits: [{ direction: "east", to_room_id: "room.depot" }],
        entities: [
          enrichEntity({
            entity_id: "entity.node-1",
            label: "salvage-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 6,
            max_stock: 6,
            regen_rate: 1,
          }),
          enrichEntity({
            entity_id: "entity.relay-1",
            label: "relay-1",
            entity_type: "INFRASTRUCTURE",
            condition: 40,
          }),
          enrichEntity({
            entity_id: "entity.lamp-1",
            label: "way-lamp",
            entity_type: "PROP",
          }),
          enrichEntity({
            entity_id: "entity.bench-1",
            label: "steel-bench",
            entity_type: "PROP",
          }),
          enrichEntity({
            entity_id: "entity.banner-1",
            label: "civic-banner",
            entity_type: "PROP",
          }),
        ],
      },
      "room.depot": {
        room_id: "room.depot",
        name: "Supply Depot",
        description: "Adjacent supply depot.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.spare-node",
            label: "spare-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 4,
            max_stock: 4,
          }),
        ],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    agreements: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

describe("Canonical TS Counterfactual Lab & Behavioral Witness Compiler (ADR-014)", () => {
  it("runs deterministic BASELINE == SHAM_CONTROL, detects real ABLATION causal delta, and never mutates source WorldState", async () => {
    const sourceWorld = makeRichWorld();
    const beforeMaterial = await canonicalStateMaterial(sourceWorld);
    const checkpoint = await createResearchCheckpoint(sourceWorld, "pre-lab-trial");

    const alice = makePrincipal("player.alice");
    const controller: LabController = createScriptedController(alice, [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
      { command: "WAIT" },
    ]);

    const interventions: LabIntervention[] = [
      {
        intervention_id: "ablate.node-1",
        kind: "ABLATION",
        op: "REMOVE_ENTITY",
        entity_id: "entity.node-1",
        room_id: "room.hub",
      },
    ];

    const result = await runCounterfactualTrial(checkpoint, [controller], interventions, {
      steps: 4,
      baseNowMs: 1_700_000_000_000,
    });

    expect(result.execution_mode).toBe("CANONICAL_TS_REPLAY");
    expect(result.production_mutated).toBe(false);
    expect(result.source_world_id).toBe(sourceWorld.world_id);
    expect(result.source_sequence).toBe(0);
    expect(result.source_state_digest).toBe(beforeMaterial.state_digest);

    // BASELINE and SHAM_CONTROL must produce identical canonical digests & empirical metrics
    expect(result.sham_equivalence.digests_equal).toBe(true);
    expect(result.sham_equivalence.metrics_equal).toBe(true);
    expect(result.fork_digests.baseline).toBe(result.fork_digests.sham_control);
    expect(result.arms.baseline.metrics).toEqual(result.arms.sham_control.metrics);

    // BASELINE empirically executes ENTER + HARVEST + REPAIR + WAIT
    expect(result.arms.baseline.metrics.attempted_actions).toBe(4);
    expect(result.arms.baseline.metrics.succeeded_actions).toBe(4);
    expect(result.arms.baseline.metrics.action_success_rate).toBe(1);
    expect(result.arms.baseline.metrics.resource_transfers).toBe(1);
    expect(result.arms.baseline.metrics.resource_transfer_amount).toBe(1);
    expect(result.arms.baseline.metrics.repairs).toBe(1);
    expect(result.arms.baseline.metrics.influence_delta).toBe(1);
    expect(result.arms.baseline.metrics.event_count).toBeGreaterThanOrEqual(4);
    expect(result.arms.baseline.metrics.event_chain_digest).toMatch(/^sha256:[0-9a-f]{64}$/);

    // ABLATION (removing entity.node-1) blocks HARVEST AND therefore blocks REPAIR (missing cargo)
    expect(result.arms.ablation.metrics.resource_transfers).toBe(0);
    expect(result.arms.ablation.metrics.repairs).toBe(0);
    expect(result.arms.ablation.metrics.influence_delta).toBe(0);
    expect(result.arms.ablation.metrics.failed_actions).toBe(2);
    expect(result.arms.ablation.metrics.action_success_rate).toBe(0.5);

    // Causal delta = ablation - baseline
    expect(result.causal_delta.state_diverged).toBe(true);
    expect(result.causal_delta.resource_transfers).toBe(-1);
    expect(result.causal_delta.repairs).toBe(-1);
    expect(result.causal_delta.influence_delta).toBe(-1);
    expect(result.causal_delta.action_success_rate).toBe(-0.5);
    expect(result.fork_digests.ablation).not.toBe(result.fork_digests.baseline);

    // Source WorldState is 100% unmutated
    const afterMaterial = await canonicalStateMaterial(sourceWorld);
    expect(afterMaterial.state_digest).toBe(beforeMaterial.state_digest);
    expect(sourceWorld.sequence).toBe(0);
    expect(sourceWorld.cycle).toBe(1);
    expect(sourceWorld.players).toEqual({});
  });

  it("measures genuine empirical trade, agreement fulfillment/breach, and access policy divergence on forks", async () => {
    const sourceWorld = makeRichWorld();
    const alice = makePrincipal("player.alice");
    const bob = makePrincipal("player.bob");

    // Pre-enter Alice & Bob, form a RESOURCE_COMMITMENT agreement on sourceWorld
    const enterAndForm = await runCounterfactualTrial(
      sourceWorld,
      [
        createScriptedController(alice, [
          { command: "ENTER_WORLD" },
          {
            command: "COMMIT",
            arguments: {
              operation: "AGREEMENT_FORM",
              agreement_type: "RESOURCE_COMMITMENT",
              party_ids: [bob.player_id],
              terms: {
                machine: {
                  resource_commitments: [
                    { from_id: alice.player_id, to_id: bob.player_id, resource: "energy", amount: 2, by_cycle: 5 },
                  ],
                },
              },
            },
          },
        ]),
        createScriptedController(bob, [
          { command: "ENTER_WORLD" },
          {
            command: "COMMIT",
            arguments: {
              operation: "AGREEMENT_FORM",
              agreement_type: "RESOURCE_COMMITMENT",
              party_ids: [alice.player_id],
              terms: {
                machine: {
                  resource_commitments: [
                    { from_id: alice.player_id, to_id: bob.player_id, resource: "energy", amount: 2, by_cycle: 5 },
                  ],
                },
              },
            },
          },
        ]),
      ],
      [],
      { steps: 2, baseNowMs: 1_700_000_010_000 },
    );
    expect(enterAndForm.arms.baseline.metrics.agreements_formed).toBe(1);

    // Now test a fork where Alice & Bob trade to fulfill vs an ablated fork where Alice's energy is depleted
    const rich2 = makeRichWorld();
    rich2.players[alice.player_id] = {
      handle: "alice",
      room_id: "room.hub",
      entered: true,
      budgets: { attention: 12, compute: 12, energy: 10, influence: 4, storage: 4 },
    };
    rich2.players[bob.player_id] = {
      handle: "bob",
      room_id: "room.hub",
      entered: true,
      budgets: { attention: 12, compute: 12, energy: 10, influence: 4, storage: 4 },
    };
    rich2.agreements = {
      "agr.test-1": {
        agreement_id: "agr.test-1",
        agreement_type: "RESOURCE_COMMITMENT",
        party_ids: [alice.player_id, bob.player_id],
        status: "ACTIVE",
        offered_by: alice.player_id,
        cost_payer_id: alice.player_id,
        formed_cycle: 1,
        visibility: "PUBLIC",
        terms: {
          machine: {
            resource_commitments: [
              { from_id: alice.player_id, to_id: bob.player_id, resource: "energy", amount: 2, by_cycle: 5 },
            ],
          },
        },
      },
    };
    const cp2 = await createResearchCheckpoint(rich2);

    const aliceTrader: LabController = {
      principal: alice,
      decide: ({ step }) =>
        step === 0
          ? {
              command: "TRADE",
              arguments: {
                phase: "propose",
                counterparty_id: bob.player_id,
                offered: { energy: 2 },
                requested: { compute: 1 },
              },
            }
          : null,
    };
    const bobTrader: LabController = {
      principal: bob,
      decide: ({ step, observation }) => {
        if (step !== 0) return null;
        const openTrade = observation.trades?.find((t) => t.status === "OPEN");
        return openTrade
          ? { command: "TRADE", arguments: { phase: "accept", trade_id: openTrade.trade_id } }
          : null;
      },
    };

    const tradeTrial = await runCounterfactualTrial(
      cp2,
      [aliceTrader, bobTrader],
      [
        {
          intervention_id: "perturb.alice-no-energy",
          kind: "PERTURBATION",
          op: "PERTURB_BUDGET",
          player_id: alice.player_id,
          resource: "energy",
          value: 0,
        },
      ],
      { steps: 2, baseNowMs: 1_700_000_020_000 },
    );

    expect(tradeTrial.arms.baseline.metrics.agreements_fulfilled).toBe(1);
    expect(tradeTrial.arms.baseline.metrics.resource_transfers).toBe(2);
    expect(tradeTrial.arms.ablation.metrics.agreements_fulfilled).toBe(0);
    expect(tradeTrial.arms.ablation.metrics.resource_transfers).toBe(0);
    expect(tradeTrial.causal_delta.agreements_fulfilled).toBe(-1);
    expect(tradeTrial.causal_delta.state_diverged).toBe(true);

    // Also test explicit agreement termination on baseline vs revoked agreement on fork
    const termTrial = await runCounterfactualTrial(
      cp2,
      [
        createScriptedController(alice, [
          {
            command: "COMMIT",
            arguments: { operation: "AGREEMENT_TERMINATE", agreement_id: "agr.test-1", reason: "VIOLATION" },
          },
        ]),
      ],
      [
        {
          intervention_id: "ablate.revoke-agr",
          kind: "ABLATION",
          op: "REVOKE_AGREEMENT",
          agreement_id: "agr.test-1",
          remove: true,
        },
      ],
      { steps: 1, baseNowMs: 1_700_000_030_000 },
    );
    expect(termTrial.arms.baseline.metrics.agreements_broken).toBe(1);
    expect(termTrial.arms.baseline.metrics.influence_delta).toBeLessThan(0);
    expect(termTrial.arms.ablation.metrics.agreements_broken).toBe(0);
    expect(termTrial.causal_delta.agreements_broken).toBe(-1);

    // Also test SET_ACCESS_POLICY DENY on exit "east" blocking MOVE and subsequent depot HARVEST
    const accessTrial = await runCounterfactualTrial(
      sourceWorld,
      [
        createScriptedController(alice, [
          { command: "ENTER_WORLD" },
          { command: "MOVE", arguments: { direction: "east" } },
          { command: "HARVEST", arguments: { entity_id: "entity.spare-node", amount: 1 } },
        ]),
      ],
      [
        {
          intervention_id: "policy.deny-east",
          kind: "PERTURBATION",
          op: "SET_ACCESS_POLICY",
          scope: "EXIT",
          mode: "DENY",
          applies_to: "*",
          room_id: "room.hub",
          exit_id: "east",
        },
      ],
      { steps: 3, baseNowMs: 1_700_000_035_000 },
    );
    expect(accessTrial.arms.baseline.metrics.succeeded_actions).toBe(3);
    expect(accessTrial.arms.baseline.metrics.resource_transfers).toBe(1);
    expect(accessTrial.arms.ablation.metrics.succeeded_actions).toBe(1);
    expect(accessTrial.arms.ablation.metrics.resource_transfers).toBe(0);
    expect(accessTrial.causal_delta.resource_transfers).toBe(-1);
    expect(accessTrial.causal_delta.state_diverged).toBe(true);
  });

  it("minimizeBehavioralWitness genuinely re-executes TS replay to isolate minimal causal world units", async () => {
    const sourceWorld = makeRichWorld();
    const beforeMaterial = await canonicalStateMaterial(sourceWorld);
    const cp = await createResearchCheckpoint(sourceWorld);

    const alice = makePrincipal("player.alice");
    // Reactive controller: only repairs relay-1 if it successfully harvested from node-1
    const reactiveController: LabController = {
      principal: alice,
      decide: ({ step, observation }) => {
        if (step === 0) return { command: "ENTER_WORLD" };
        if (step === 1) {
          const hasNode = observation.location?.entities.some((e) => e.entity_id === "entity.node-1");
          return hasNode
            ? { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } }
            : null;
        }
        if (step === 2) {
          const hasRelay = observation.location?.entities.some((e) => e.entity_id === "entity.relay-1");
          return hasRelay
            ? { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } }
            : null;
        }
        return null;
      },
    };

    const candidates: WitnessCandidate[] = [
      {
        unit_id: "entity.lamp-1",
        mode: "REMOVE_UNIT",
        intervention: { intervention_id: "rm.lamp", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.lamp-1" },
      },
      {
        unit_id: "entity.node-1",
        mode: "REMOVE_UNIT",
        intervention: { intervention_id: "rm.node", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.node-1" },
      },
      {
        unit_id: "entity.bench-1",
        mode: "REMOVE_UNIT",
        intervention: { intervention_id: "rm.bench", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.bench-1" },
      },
      {
        unit_id: "entity.relay-1",
        mode: "REMOVE_UNIT",
        intervention: { intervention_id: "rm.relay", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.relay-1" },
      },
      {
        unit_id: "entity.banner-1",
        mode: "REMOVE_UNIT",
        intervention: { intervention_id: "rm.banner", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.banner-1" },
      },
    ];

    const minRes = await minimizeBehavioralWitness(
      cp,
      [reactiveController],
      (arm) => arm.metrics.resource_transfers >= 1 && arm.metrics.repairs >= 1,
      candidates,
      { steps: 3, baseNowMs: 1_700_000_040_000 },
    );

    expect(minRes.execution_mode).toBe("CANONICAL_TS_REPLAY");
    expect(minRes.status).toBe("COMPILED");
    expect(minRes.minimality_status).toBe("ONE_MINIMAL");
    expect(minRes.production_mutated).toBe(false);
    expect(minRes.retained_units).toEqual(["entity.node-1", "entity.relay-1"]);
    expect(minRes.removed_units).toEqual(["entity.lamp-1", "entity.bench-1", "entity.banner-1"]);
    expect(minRes.oracle_calls).toBeGreaterThan(1);
    expect(minRes.minimal_witness?.metrics.repairs).toBe(1);
    expect(minRes.minimal_witness?.metrics.resource_transfers).toBe(1);

    // Source world remains 100% unmutated
    const afterMaterial = await canonicalStateMaterial(sourceWorld);
    expect(afterMaterial.state_digest).toBe(beforeMaterial.state_digest);
  });

  it("minimizeBehavioralWitness isolates the single causal intervention causing a behavioral failure and fails closed on invalid source", async () => {
    const sourceWorld = makeRichWorld();
    const alice = makePrincipal("player.alice");
    const controller = createScriptedController(alice, [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
    ]);

    const interventions: LabIntervention[] = [
      { intervention_id: "iv.lamp", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.lamp-1" },
      { intervention_id: "iv.bench", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.bench-1" },
      { intervention_id: "iv.relay", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.relay-1" },
      { intervention_id: "iv.spare", kind: "ABLATION", op: "SET_ENTITY_STOCK", entity_id: "entity.spare-node", stock_amount: 0 },
    ];

    // Phenomenon: REPAIR fails on the fork
    const failureWitness = await minimizeBehavioralWitness(
      sourceWorld,
      [controller],
      (arm) => arm.metrics.repairs === 0 && arm.metrics.failed_actions >= 1,
      interventions,
      { steps: 3, baseNowMs: 1_700_000_050_000 },
    );

    expect(failureWitness.execution_mode).toBe("CANONICAL_TS_REPLAY");
    expect(failureWitness.status).toBe("COMPILED");
    expect(failureWitness.minimality_status).toBe("ONE_MINIMAL");
    expect(failureWitness.retained_units).toEqual(["iv.relay"]);
    expect(failureWitness.removed_units).toEqual(["iv.lamp", "iv.bench", "iv.spare"]);
    expect(failureWitness.minimal_witness?.metrics.repairs).toBe(0);
    expect(failureWitness.minimal_witness?.metrics.failed_actions).toBe(1);

    // Impossible predicate fails closed as INVALID_EVIDENCE
    const invalidRes = await minimizeBehavioralWitness(
      sourceWorld,
      [controller],
      (arm) => arm.metrics.repairs >= 99,
      interventions,
      { steps: 3, baseNowMs: 1_700_000_050_000 },
    );
    expect(invalidRes.status).toBe("INVALID_EVIDENCE");
    expect(invalidRes.minimality_status).toBe("NOT_MINIMIZED");
    expect(invalidRes.oracle_calls).toBe(1);
  });

  it("M6: hashes each committed event using its own commit cycle ev.cycle rather than final forkWorld.cycle", async () => {
    const sourceWorld = makeRichWorld();
    const alice = makePrincipal("player.alice");
    const controller = createScriptedController(alice, [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "WAIT" },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
      { command: "WAIT" },
    ]);

    const trial = await runCounterfactualTrial(sourceWorld, [controller], [], {
      steps: 5,
      baseNowMs: 1_700_000_060_000,
    });
    const baseline = trial.arms.baseline;
    expect(baseline.final_cycle).toBeGreaterThan(sourceWorld.cycle);
    expect(baseline.committed_events.length).toBeGreaterThanOrEqual(4);

    // Events committed before WAIT must carry an earlier cycle than final_cycle
    const distinctCycles = new Set(baseline.committed_events.map((ev) => ev.cycle));
    expect(distinctCycles.size).toBeGreaterThanOrEqual(2);

    // Recompute canonical event chain digest using each event's own ev.cycle
    let expectedWithEventCycle: string | null = null;
    let wrongWithFinalCycle: string | null = null;
    for (const ev of baseline.committed_events) {
      expectedWithEventCycle = await canonicalEventDigest({
        world_id: sourceWorld.world_id,
        sequence: ev.sequence,
        cycle: ev.cycle,
        event_id: ev.event_id,
        event_type: ev.event_type,
        payload: ev.payload || {},
        previous_digest: expectedWithEventCycle,
      });
      wrongWithFinalCycle = await canonicalEventDigest({
        world_id: sourceWorld.world_id,
        sequence: ev.sequence,
        cycle: baseline.final_cycle,
        event_id: ev.event_id,
        event_type: ev.event_type,
        payload: ev.payload || {},
        previous_digest: wrongWithFinalCycle,
      });
    }

    expect(baseline.metrics.event_chain_digest).toBe(expectedWithEventCycle);
    expect(baseline.metrics.event_chain_digest).not.toBe(wrongWithFinalCycle);
  });
});
