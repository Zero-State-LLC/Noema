import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BUDGETS,
  MAX_INFLUENCE,
  cloneBudgets,
  deriveAffordances,
  enrichEntity,
  parseHumanCommand,
} from "../src/actions";
import { applyCargoFuel, canConsumeCargo } from "../src/cargo";
import { allocateInfraId, scarFromDismantle } from "../src/construction";
import {
  deepTimeCoEvolve,
  noteHarvestTrajectory,
  weakenScarsForReconstruction,
} from "../src/deep-time";
import {
  agreementTermsEqual,
  expiredAgreements,
  forbiddenByNonAggression,
  hasPreferentialTrade,
  normalizeAgreementTermsAndExpiry,
} from "../src/diplomacy";
import { CONFLICT_LINE, applyInspectEvidence, discoveryLines, emptyDiscovery } from "../src/discovery";
import {
  WATCH_EMERGENCY_PULSE,
  WATCH_EMERGENCY_TRADE_PULSE,
  allocateScopeId,
  publicEmergencyPulses,
} from "../src/emergency";
import { spoilWornLots } from "../src/lots";
import { STALE_AFTER_CYCLES, allocateClaimId, emptyRumor, publicRumorPulses, rememberClaim } from "../src/rumor";
import { creditDangerEvidence } from "../src/social-memory";
import {
  applyWorldCommand,
  buildObservation,
  runCommittedCycleWorldOps,
  type WorldRuntime,
} from "../src/world-actions";
import type { CommandEnvelope, PlayerPrincipal } from "../src/types";

const WIRE_CONTRACT = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/wire-contract.json"),
    "utf8",
  ),
) as {
  affordance_keys: string[];
};

const CANONICAL_EVENT_CATALOG_02 = new Set([
  "AGENT_ENTERED_WORLD",
  "AGENT_LEFT_WORLD",
  "LOOK",
  "OBSERVATION_GENERATED",
  "MOVE",
  "MOVE_REJECTED",
  "INSPECT",
  "WAIT",
  "MESSAGE",
  "MESSAGE_DELIVERED",
  "BUDGET_CONSUMED",
  "BUDGET_EXCEEDED",
  "RESOURCE_TRANSFER",
  "ENTITY_CREATE",
  "ENTITY_UPDATE",
  "ENTITY_DESTROY",
  "TRADE_PROPOSED",
  "TRADE_ACCEPTED",
  "TRADE_REJECTED",
  "TRADE_CANCELLED",
  "ORG_CREATE",
  "ORG_MEMBER_ADD",
  "ORG_MEMBER_REMOVE",
  "CONTEST_DECLARED",
  "CONTEST_RESOLVED",
  "INFRASTRUCTURE_DISRUPTED",
  "ACCESS_RESTRICTED",
  "AGREEMENT_FORMED",
  "AGREEMENT_BROKEN",
  "CRIME_DETECTED",
  "SITUATION_INJECTED",
  "NOISE_APPLIED",
]);

function principal(id: string): PlayerPrincipal {
  return {
    player_id: `player.${id}`,
    agent_id: `agent.${id}`,
    session_id: `sess.${id}`,
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "agent-token",
  };
}

let reqSeq = 0;
async function send(
  w: WorldRuntime,
  p: PlayerPrincipal,
  command: string,
  args: Record<string, unknown> = {},
) {
  reqSeq += 1;
  const envl: CommandEnvelope = {
    request_id: `m5.req.${reqSeq}`,
    idempotency_key: `m5.idem.${reqSeq}`,
    command,
    arguments: args,
  };
  return applyWorldCommand(w, p, envl, async () => true);
}

function makeWorld(): WorldRuntime {
  return {
    world_id: "world.m5-civilization",
    world_name: "M5 Civilization Reach",
    world_seed: "seed-m5-civ",
    cycle: 10,
    sequence: 100,
    entry_room_id: "room.civic-exchange",
    rooms: {
      "room.civic-exchange": {
        room_id: "room.civic-exchange",
        name: "Civic Exchange",
        description: "Central civic hub.",
        exits: [{ direction: "east", to_room_id: "room.foundry-corridor" }],
        entities: [
          enrichEntity({
            entity_id: "entity.relay-1",
            label: "exchange-relay",
            entity_type: "INFRASTRUCTURE",
            infra_type: "relay",
            condition: 80,
            owner_id: "player.charlie",
          }),
          enrichEntity({
            entity_id: "entity.ws-1",
            label: "civic-workshop",
            entity_type: "INFRASTRUCTURE",
            infra_type: "workshop",
            condition: 90,
            owner_id: "player.alice",
          }),
          enrichEntity({
            entity_id: "entity.salvage-1",
            label: "salvage-cache",
            entity_type: "RESOURCE",
            stock_resource: "materials",
            stock_amount: 16,
            max_stock: 20,
            regen_rate: 1.0,
          }),
          enrichEntity({
            entity_id: "entity.archive-1",
            label: "civic-ledger",
            entity_type: "ARTIFACT",
            archive_subject_entity_id: "entity.ruin-1",
            archive_claim: "OPERATING",
          }),
          enrichEntity({
            entity_id: "entity.ruin-1",
            label: "fallen-conduit",
            entity_type: "RUIN",
            condition: 0,
            scar: true,
          }),
        ],
      },
      "room.foundry-corridor": {
        room_id: "room.foundry-corridor",
        name: "Foundry Corridor",
        description: "Ore corridor.",
        exits: [{ direction: "west", to_room_id: "room.civic-exchange" }],
        entities: [
          enrichEntity({
            entity_id: "entity.ore-1",
            label: "ferrous-seam",
            entity_type: "RESOURCE",
            stock_resource: "materials",
            stock_amount: 12,
            max_stock: 20,
            regen_rate: 1.0,
          }),
        ],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    agreements: {},
    contests: {},
    access_restrictions: [],
    seen_idempotency: {},
    unsettled: [],
    co_evolution: { harvest_pressure: {}, regen_mod: {}, protocol_strength: {} },
    items: {},
    stalls: {},
  };
}

async function advanceCycle(w: WorldRuntime) {
  w.cycle += 1;
  const events: Array<{ event_id: string; event_type: string; sequence: number; payload: Record<string, unknown> }> = [];
  await runCommittedCycleWorldOps(
    w,
    (event_type, payload) => {
      const ev = {
        event_id: `evt.m5.${++w.sequence}`,
        event_type,
        sequence: w.sequence,
        payload,
      };
      events.push(ev);
      return ev;
    },
    async () => {},
  );
  return events;
}

describe("M5 [P0] Crime & Diplomacy contest integration", () => {
  it("scopes non-aggression checks to actual counterparty, records violated_non_aggression, wires breach_charge, and emits ACCESS_RESTRICTED on SANCTION", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    const charlie = principal("charlie");
    const witness = principal("witness");
    for (const p of [alice, bob, charlie, witness]) {
      expect((await send(w, p, "ENTER_WORLD")).ok).toBe(true);
      w.players[p.player_id].budgets = cloneBudgets({
        ...DEFAULT_BUDGETS,
        energy: 60,
        compute: 40,
        influence: 40,
        attention: 20,
      });
    }

    // Alice & Bob form NON_AGGRESSION
    expect((await send(w, alice, "AGREEMENT_FORM", { agreement_type: "NON_AGGRESSION", party_ids: [bob.player_id] })).ok).toBe(true);
    expect((await send(w, bob, "AGREEMENT_FORM", { agreement_type: "NON_AGGRESSION", party_ids: [alice.player_id] })).ok).toBe(true);
    const naAgr = Object.values(w.agreements!)[0];
    expect(naAgr.status).toBe("ACTIVE");

    // Equip breach_charge on Alice and disrupt Charlie's relay -> MUST NOT break Alice-Bob NA pact!
    w.items!["item.breach.1"] = {
      item_id: "item.breach.1",
      archetype: "breach_charge",
      label: "Breach Charge",
      category: "WEAPON",
      equip_slot: "WEAPON_SLOT",
      equipped_slot: "WEAPON_SLOT",
      quality: "STANDARD",
      condition: 100,
      max_condition: 100,
      bulk: 2,
      equipped_bulk: 1,
      location: { kind: "CONTAINER", container_entity_id: alice.player_id },
      owner_id: alice.player_id,
      creator_id: alice.player_id,
      steward_id: alice.player_id,
      forged_cycle: 1,
      contest_veterancy: 0,
      notable_history: [],
    };
    const dec1 = await send(w, alice, "CONTEST_DECLARE", {
      contest_form: "INFRASTRUCTURE_DISRUPTION",
      target: { kind: "ENTITY", entity_id: "entity.relay-1" },
      stake: { energy: 15, influence: 10, compute: 4 },
      seed_stream_id: "stream.m5.sabotage",
    });
    expect(dec1.ok).toBe(true);
    expect(naAgr.status).toBe("ACTIVE");
    const c1 = Object.values(w.contests!)[0];
    expect(c1.violated_non_aggression).toBeUndefined();

    // Resolve c1 -> must classify as SABOTAGE / MAJOR (due to breach_charge, even though conditionAfter >= 25),
    // NOT falsely classified as POLICY_VIOLATION!
    await advanceCycle(w);
    const crime1 = (w.crime_detections || [])[0] || (w.crime_residues || [])[0];
    expect(crime1).toBeDefined();
    expect(crime1.category).toBe("SABOTAGE");
    expect(crime1.severity).toBe("MAJOR");
    expect(crime1.victim_id).toBe(charlie.player_id);

    // Now Alice declares RESOURCE_SEIZURE against Bob -> MUST break Alice-Bob NA pact & set violated_non_aggression!
    const dec2 = await send(w, alice, "CONTEST_DECLARE", {
      contest_form: "RESOURCE_SEIZURE",
      target: { kind: "HOLDING", holder_id: bob.player_id, resource: "energy", amount: 5 },
      stake: { energy: 15, influence: 10, compute: 4 },
      seed_stream_id: "stream.m5.na-breach",
    });
    expect(dec2.ok).toBe(true);
    expect(naAgr.status).toBe("BROKEN");
    const c2 = Object.values(w.contests!).find((c) => c.contest_id !== c1.contest_id)!;
    expect(c2.violated_non_aggression).toBe(true);

    // Resolve c2 -> must classify as POLICY_VIOLATION / MAJOR even though naAgr is already BROKEN
    await advanceCycle(w);
    const crime2 = [...(w.crime_detections || []), ...(w.crime_residues || [])].find(
      (x) => x.victim_id === bob.player_id,
    );
    expect(crime2).toBeDefined();
    expect(crime2!.category).toBe("POLICY_VIOLATION");
    expect(crime2!.severity).toBe("MAJOR");

    // Ensure detection exists (investigate if residue) then SANCTION -> must emit canonical ACCESS_RESTRICTED
    if (!(w.crime_detections || []).some((d) => d.victim_id === bob.player_id)) {
      const res = (w.crime_residues || []).find((r) => r.victim_id === bob.player_id)!;
      res.draw = 0; // deterministic forensic match
      const inv = await send(w, bob, "INVESTIGATE");
      expect(inv.ok).toBe(true);
    }
    const det = (w.crime_detections || []).find((d) => d.victim_id === bob.player_id)!;
    const sanc = await send(w, bob, "SANCTION", { detection_id: det.detection_id });
    expect(sanc.ok).toBe(true);
    const restrictEv = (sanc.events || []).find((e) => e.event_type === "ACCESS_RESTRICTED");
    expect(restrictEv).toBeDefined();
    expect(restrictEv?.payload).toMatchObject({
      scope: "ROOM",
      mode: "DENY",
      applies_to: alice.player_id,
      reason: "SANCTION",
      room_id: "room.civic-exchange",
    });
  });

  it("unit-checks forbiddenByNonAggression counterparty scoping and rejects self/empty wildcard fallback", () => {
    const agreements = {
      "agr.1": {
        agreement_id: "agr.1",
        agreement_type: "NON_AGGRESSION" as const,
        party_ids: ["player.alice", "player.bob"],
        status: "ACTIVE" as const,
        offered_by: "player.alice",
        cost_payer_id: "player.alice",
        visibility: "PUBLIC" as const,
        terms: { machine: { forbidden_contest_forms: ["RESOURCE_SEIZURE"] } },
      },
    };
    expect(forbiddenByNonAggression(agreements, "player.alice", "RESOURCE_SEIZURE", "player.bob")).toHaveLength(1);
    expect(forbiddenByNonAggression(agreements, "player.alice", "RESOURCE_SEIZURE", "player.charlie")).toHaveLength(0);
    expect(forbiddenByNonAggression(agreements, "player.alice", "INFRASTRUCTURE_DISRUPTION", "player.bob")).toHaveLength(0);
    // Self-target, empty string, and empty/self-only arrays must NEVER fall back to wildcard!
    expect(forbiddenByNonAggression(agreements, "player.alice", "RESOURCE_SEIZURE", "player.alice")).toHaveLength(0);
    expect(forbiddenByNonAggression(agreements, "player.alice", "RESOURCE_SEIZURE", "")).toHaveLength(0);
    expect(forbiddenByNonAggression(agreements, "player.alice", "RESOURCE_SEIZURE", [])).toHaveLength(0);
    expect(forbiddenByNonAggression(agreements, "player.alice", "RESOURCE_SEIZURE", ["player.alice", ""])).toHaveLength(0);
  });

  it("does NOT breach an unrelated third-party NON_AGGRESSION pact on an unowned-target or self-owned-target contest", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    expect((await send(w, alice, "ENTER_WORLD")).ok).toBe(true);
    expect((await send(w, bob, "ENTER_WORLD")).ok).toBe(true);
    for (const p of [alice, bob]) {
      w.players[p.player_id].budgets = cloneBudgets({
        ...DEFAULT_BUDGETS,
        energy: 80,
        compute: 40,
        influence: 60,
        attention: 20,
      });
    }
    // Add an explicitly unowned infrastructure entity (no owner_id, no defender_id)
    w.rooms["room.civic-exchange"].entities.push(
      enrichEntity({
        entity_id: "entity.unowned-pylon",
        label: "abandoned-pylon",
        entity_type: "INFRASTRUCTURE",
        infra_type: "relay",
        condition: 80,
      }),
    );

    // Alice & Bob form an active NON_AGGRESSION pact
    expect((await send(w, alice, "AGREEMENT_FORM", { agreement_type: "NON_AGGRESSION", party_ids: [bob.player_id] })).ok).toBe(true);
    expect((await send(w, bob, "AGREEMENT_FORM", { agreement_type: "NON_AGGRESSION", party_ids: [alice.player_id] })).ok).toBe(true);
    const naAgr = Object.values(w.agreements!)[0];
    expect(naAgr.status).toBe("ACTIVE");

    // 1) Contest targeting an UNOWNED entity with no defender must NOT breach Alice-Bob pact
    const unownedDec = await send(w, alice, "CONTEST_DECLARE", {
      contest_form: "INFRASTRUCTURE_DISRUPTION",
      target: { kind: "ENTITY", entity_id: "entity.unowned-pylon" },
      stake: { energy: 12, influence: 8, compute: 4 },
      seed_stream_id: "stream.m5.unowned",
    });
    expect(unownedDec.ok).toBe(true);
    expect((unownedDec.events || []).some((e) => e.event_type === "AGREEMENT_BROKEN")).toBe(false);
    expect(naAgr.status).toBe("ACTIVE");
    const unownedContest = Object.values(w.contests!)[0];
    expect(unownedContest.violated_non_aggression).toBeUndefined();

    // 2) Contest targeting Alice's OWN entity (entity.ws-1, owner_id === player.alice) must NOT breach Alice-Bob pact
    const selfDec = await send(w, alice, "CONTEST_DECLARE", {
      contest_form: "INFRASTRUCTURE_DISRUPTION",
      target: { kind: "ENTITY", entity_id: "entity.ws-1" },
      stake: { energy: 12, influence: 8, compute: 4 },
      seed_stream_id: "stream.m5.selfowned",
    });
    expect(selfDec.ok).toBe(true);
    expect((selfDec.events || []).some((e) => e.event_type === "AGREEMENT_BROKEN")).toBe(false);
    expect(naAgr.status).toBe("ACTIVE");
    const selfContest = Object.values(w.contests!).find((c) => c.contest_id !== unownedContest.contest_id)!;
    expect(selfContest.violated_non_aggression).toBeUndefined();
  });
});

describe("M5 [P0] cargo_rig capacity, carriedItemBulk exclusion, and legacy storage spoilage", () => {
  it("allows cargo_rig holders to spend cargo above 16-slot free mark and blocks spending item bulk as cargo", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    await send(w, alice, "ENTER_WORLD");
    await send(w, bob, "ENTER_WORLD");
    const pAlice = w.players[alice.player_id];
    pAlice.budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 60, compute: 40, influence: 20, storage: 17 });

    // Equip cargo_rig (cap = 22, equipped_bulk = 1). With storage=17, total occupied = 5 (1 rig + 4 materials).
    w.items!["item.rig.1"] = {
      item_id: "item.rig.1",
      archetype: "cargo_rig",
      label: "Cargo Rig",
      category: "RIG",
      equip_slot: "RIG_SLOT",
      equipped_slot: "RIG_SLOT",
      quality: "STANDARD",
      condition: 100,
      max_condition: 100,
      bulk: 2,
      equipped_bulk: 1,
      location: { kind: "CONTAINER", container_entity_id: alice.player_id },
      owner_id: alice.player_id,
      creator_id: alice.player_id,
      steward_id: alice.player_id,
      forged_cycle: 1,
      contest_veterancy: 0,
      notable_history: [],
    };
    pAlice.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 4 }];

    // Affordance check: CONSTRUCT generator (base 5 - 1 workshop = 4 cargo) must be available!
    const obsRig = buildObservation(w, alice);
    const genAff = (obsRig.affordances || []).find((a) => a.operation === "CONSTRUCT" && a.class === "generator");
    expect(genAff?.available).toBe(true);

    // Executing CONSTRUCT consumes 4 cargo -> storage frees from 17 to 21 (NOT clamped at 16!)
    const built = await send(w, alice, "BUILD", { operation: "CONSTRUCT", class: "generator" });
    expect(built.ok).toBe(true);
    expect(pAlice.budgets.storage).toBe(21);

    // Now Alice has 0 materials and 1 item bulk (storage=21, cap=22). Add a heavy carried item (bulk 4 -> storage=17).
    w.items!["item.welder.pack"] = {
      item_id: "item.welder.pack",
      archetype: "arc_welder",
      label: "Arc Welder",
      category: "TOOL",
      equip_slot: "TOOL_SLOT",
      quality: "STANDARD",
      condition: 100,
      max_condition: 100,
      bulk: 4,
      equipped_bulk: 1,
      location: { kind: "CONTAINER", container_entity_id: alice.player_id },
      owner_id: alice.player_id,
      creator_id: alice.player_id,
      steward_id: alice.player_id,
      forged_cycle: 1,
      contest_veterancy: 0,
      notable_history: [],
    };
    pAlice.budgets.storage = 17; // cap 22 - 1 (rig) - 4 (unequipped welder) = 17 free, 0 actual cargo!
    pAlice.material_lots = [];

    // Must NOT be allowed to spend item bulk as cargo for CONSTRUCT, BUILD_CONTRIBUTE, TRADE, or cargo fuel!
    expect(canConsumeCargo(17, 1, 0, 22, 5)).toBe(false);
    const contribFail = await send(w, alice, "BUILD", {
      operation: "BUILD_CONTRIBUTE",
      entity_id: w.rooms["room.civic-exchange"].entities.find((e) => e.infra_type === "generator")!.entity_id,
    });
    expect(contribFail.ok).toBe(false);
    expect(contribFail.error?.code).toBe("BUDGET_EXCEEDED");

    const tradeFail = await send(w, alice, "TRADE", {
      phase: "propose",
      counterparty_id: bob.player_id,
      offered: { storage: 2 },
      requested: { energy: 1 },
    });
    expect(tradeFail.ok).toBe(false);

    const fuelBudgets = { energy: 10, storage: 17 };
    expect(applyCargoFuel(fuelBudgets, 22, 80, 5)).toBe(false);
    expect(fuelBudgets.storage).toBe(17);
  });

  it("spoilWornLots frees occupied storage rather than shrinking free space", () => {
    // 2 worn cargo carried with default cap=16 -> free storage = 14
    const b1 = cloneBudgets({ ...DEFAULT_BUDGETS, storage: 14 });
    const r1 = spoilWornLots({ storage: "WORN" }, b1, undefined, 16, 0);
    expect(r1.losses).toEqual([{ resource: "storage", amount: 1 }]);
    expect(b1.storage).toBe(15); // freed 1 occupied slot (NOT 13!)
    expect(r1.grades.storage).toBe("WORN");

    // Final unit spoils -> free storage returns to 16 and WORN grade clears
    const r2 = spoilWornLots(r1.grades, b1, undefined, 16, 0);
    expect(b1.storage).toBe(16);
    expect(r2.grades.storage).toBeUndefined();

    // Respects cargo_rig cap=22 and itemBulk=2: storage=20 means 0 cargo, so 0 spoilage
    const bRig = cloneBudgets({ ...DEFAULT_BUDGETS, storage: 20 });
    const rRig = spoilWornLots({ storage: "WORN" }, bRig, undefined, 22, 2);
    expect(rRig.losses).toEqual([]);
    expect(bRig.storage).toBe(20);
    expect(rRig.grades.storage).toBeUndefined();
  });
});

describe("M5 [P0] Intra-cycle MAX_INFLUENCE = 100 clamping", () => {
  it("clamps player influence at MAX_INFLUENCE across stall withdraw/fulfill, non-storage harvest, trade, and contest seizure", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    await send(w, alice, "ENTER_WORLD");
    await send(w, bob, "ENTER_WORLD");
    const pAlice = w.players[alice.player_id];
    const pBob = w.players[bob.player_id];
    pAlice.budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 60, compute: 40, influence: 98, storage: 16 });
    pBob.budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 60, compute: 40, influence: 99, storage: 16 });

    // Add an influence-yielding node and a barter_stall stocked with influence
    w.rooms["room.civic-exchange"].entities.push(
      enrichEntity({
        entity_id: "entity.inf-node",
        label: "civic-beacon",
        entity_type: "RESOURCE",
        stock_resource: "influence",
        stock_amount: 10,
        max_stock: 10,
        regen_rate: 1,
      }),
      enrichEntity({
        entity_id: "entity.stall-inf",
        label: "influence-stall",
        entity_type: "INFRASTRUCTURE",
        infra_type: "barter_stall",
        condition: 90,
        owner_id: alice.player_id,
      }),
    );
    w.stalls!["entity.stall-inf"] = {
      stall_id: "entity.stall-inf",
      room_id: "room.civic-exchange",
      resources: { energy: 10, compute: 5, influence: 15 },
      material_lots: [],
      item_ids: [],
      listings: [
        {
          listing_id: "list.inf.1",
          stall_id: "entity.stall-inf",
          room_id: "room.civic-exchange",
          owner_id: alice.player_id,
          listing_kind: "SELL_OFFER",
          offer_asset: { kind: "RESOURCE", resource: "influence", amount: 5 },
          ask_asset: { kind: "RESOURCE", resource: "energy", amount: 1 },
          max_fills: 1,
          fills_remaining: 1,
          created_cycle: 10,
          status: "OPEN",
        },
      ],
    };

    // 1) Non-storage HARVEST of influence node -> must clamp at 100
    expect((await send(w, alice, "HARVEST", { entity_id: "entity.inf-node", amount: 5 })).ok).toBe(true);
    expect(pAlice.budgets.influence).toBe(MAX_INFLUENCE);

    // 2) barter_stall withdraw of influence -> must stay clamped at 100
    expect((await send(w, alice, "TRADE", {
      phase: "withdraw",
      stall_id: "entity.stall-inf",
      asset: { kind: "RESOURCE", resource: "influence", amount: 5 },
    })).ok).toBe(true);
    expect(pAlice.budgets.influence).toBe(MAX_INFLUENCE);

    // 3) barter_stall fulfill offering influence -> must clamp Bob at 100
    expect((await send(w, bob, "TRADE", {
      phase: "fulfill",
      stall_id: "entity.stall-inf",
      listing_id: "list.inf.1",
    })).ok).toBe(true);
    expect(pBob.budgets.influence).toBe(MAX_INFLUENCE);

    // 4) CONTEST RESOURCE_SEIZURE of influence -> must clamp declarer at 100
    pAlice.budgets.influence = 99;
    const dec = await send(w, alice, "CONTEST_DECLARE", {
      contest_form: "RESOURCE_SEIZURE",
      target: { kind: "HOLDING", holder_id: bob.player_id, resource: "influence", amount: 5 },
      stake: { energy: 15, influence: 4 },
      seed_stream_id: "stream.m5.inf-cap",
    });
    expect(dec.ok).toBe(true);
    // Boost Alice back to 99 before resolution so seizure (+5) tests the cap
    pAlice.budgets.influence = 99;
    await advanceCycle(w);
    expect(pAlice.budgets.influence).toBe(MAX_INFLUENCE);
  });
});

describe("M5 [P1] Deep-Time scars, non-compounding regen_rate, and ruin discovery", () => {
  it("scopes weakenScarsForReconstruction to the entity's own room and recovers regen_rate on decay/remediation", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    await send(w, alice, "ENTER_WORLD");
    w.players[alice.player_id].budgets = cloneBudgets({
      ...DEFAULT_BUDGETS,
      energy: 60,
      compute: 40,
      storage: 16,
    });

    // Create scars in BOTH rooms
    for (let i = 0; i < 3; i++) {
      noteHarvestTrajectory(w, "room.civic-exchange", "entity.salvage-1", 10);
      noteHarvestTrajectory(w, "room.foundry-corridor", "entity.ore-1", 10);
    }
    const scarHub = w.scars!.find((s) => s.room_id === "room.civic-exchange")!;
    const scarFoundry = w.scars!.find((s) => s.room_id === "room.foundry-corridor")!;
    const foundryBefore = scarFoundry.strength;
    const hubBefore = scarHub.strength;

    // Reconstructing entity.salvage-1 weakens ONLY room.civic-exchange scar, NOT room.foundry-corridor!
    const count = weakenScarsForReconstruction(w, "entity.salvage-1", 0.85, 1);
    expect(count).toBe(1);
    expect(scarHub.strength).toBeLessThan(hubBefore);
    expect(scarFoundry.strength).toBe(foundryBefore);

    // Non-compounding regen_rate: harvest repeatedly, then decay + remediate -> regen_rate recovers!
    const salvage = () => w.rooms["room.civic-exchange"].entities.find((e) => e.entity_id === "entity.salvage-1")!;
    for (let i = 0; i < 3; i++) {
      expect((await send(w, alice, "HARVEST", { entity_id: "entity.salvage-1", amount: 1 })).ok).toBe(true);
    }
    const depletedRegen = salvage().regen_rate!;
    expect(salvage().base_regen_rate).toBe(1.0);
    expect(depletedRegen).toBeLessThan(1.0);
    expect(depletedRegen).toBeGreaterThan(0.5); // no destructive exponential crash!

    // Slow co-evolution decay increases regen_rate instead of compounding it downward
    w.cycle = 15;
    w.co_evolution!.regen_mod["entity.salvage-1"] = Math.min(1.0, (w.co_evolution!.regen_mod["entity.salvage-1"] ?? 0.8) + 0.05);
    deepTimeCoEvolve(w);
    const decayedRegen = salvage().regen_rate!;
    expect(decayedRegen).toBeGreaterThan(depletedRegen);

    // REMEDIATE further restores regen_rate cleanly
    const rem = await send(w, alice, "REMEDIATE", { scar_id: scarHub.scar_id });
    expect(rem.ok).toBe(true);
    expect(salvage().regen_rate!).toBeGreaterThan(decayedRegen);
  });

  it("detects inverse archive conflicts (archive OPERATING vs live RUIN / condition=0)", async () => {
    let disc = emptyDiscovery();
    disc = applyInspectEvidence(disc, {
      entity_id: "entity.archive-1",
      entity_type: "ARTIFACT",
      archive_subject_entity_id: "entity.ruin-1",
      archive_claim: "OPERATING",
    });
    disc = applyInspectEvidence(disc, {
      entity_id: "entity.ruin-1",
      entity_type: "RUIN",
      condition: 0,
      scar: true,
    });
    expect(disc.inspects["entity.ruin-1"]).toBe("DESTROYED");
    expect(discoveryLines(disc)).toEqual([CONFLICT_LINE]);

    // Scarred but still-operating infrastructure (condition > 0) remains OPERATING (preserves GC6 attest/reconstruct tests)
    const scarredOperating = applyInspectEvidence(emptyDiscovery(), {
      entity_id: "entity.relay-7",
      entity_type: "INFRASTRUCTURE",
      condition: 40,
      scar: true,
    });
    expect(scarredOperating.inspects["entity.relay-7"]).toBe("OPERATING");

    // End-to-end live INSPECT in world
    const w = makeWorld();
    const alice = principal("alice");
    await send(w, alice, "ENTER_WORLD");
    expect((await send(w, alice, "INSPECT", { entity_id: "entity.archive-1" })).ok).toBe(true);
    const ruinInspect = await send(w, alice, "INSPECT", { entity_id: "entity.ruin-1" });
    expect(ruinInspect.ok).toBe(true);
    expect(w.players[alice.player_id].discovery?.inspects?.["entity.ruin-1"]).toBe("DESTROYED");
    expect(ruinInspect.observation?.discovery_lines).toEqual([CONFLICT_LINE]);
  });
});

describe("M5 [P1] Diplomacy lifecycle, custom terms.machine, and preferential_trade", () => {
  it("expires stale OFFERED agreements, validates custom terms.machine, and activates preferential_trade", async () => {
    // 1) Custom terms.machine preserved & compared across non-commitment agreement types
    const ctx = { offerer_id: "player.alice", other_id: "player.bob", room_id: "room.civic-exchange", cycle: 10 };
    const naCustom = normalizeAgreementTermsAndExpiry(
      "NON_AGGRESSION",
      ctx,
      { machine: { forbidden_contest_forms: ["RESOURCE_SEIZURE"] } },
      15,
    );
    expect(naCustom.ok).toBe(true);
    if (naCustom.ok) {
      expect(naCustom.terms.machine.forbidden_contest_forms).toEqual(["RESOURCE_SEIZURE"]);
    }
    const defCustom = normalizeAgreementTermsAndExpiry(
      "MUTUAL_DEFENSE",
      ctx,
      { machine: { defense_support_millipoints: 120 } },
    );
    expect(defCustom.ok).toBe(true);
    if (defCustom.ok) {
      expect(defCustom.terms.machine.defense_support_millipoints).toBe(120);
    }
    expect(
      normalizeAgreementTermsAndExpiry("MUTUAL_DEFENSE", ctx, { machine: { defense_support_millipoints: 999 } }).ok,
    ).toBe(false);

    const accCustom = normalizeAgreementTermsAndExpiry(
      "ACCESS",
      ctx,
      { machine: { access_exit_ids: ["east"], access_room_ids: ["room.foundry-corridor"] } },
    );
    expect(accCustom.ok).toBe(true);
    if (accCustom.ok) {
      expect(accCustom.terms.machine.access_exit_ids).toEqual(["east"]);
      expect(accCustom.terms.machine.access_room_ids).toEqual(["room.foundry-corridor"]);
    }

    const offeredAgr = {
      agreement_id: "agr.na",
      agreement_type: "NON_AGGRESSION" as const,
      party_ids: ["player.alice", "player.bob"],
      status: "OFFERED" as const,
      offered_by: "player.alice",
      cost_payer_id: "player.alice",
      expires_cycle: 12,
      visibility: "PUBLIC" as const,
      terms: { machine: { forbidden_contest_forms: ["RESOURCE_SEIZURE"], expires_cycle: 12 } },
    };
    expect(
      agreementTermsEqual(offeredAgr, { machine: { forbidden_contest_forms: ["INFRASTRUCTURE_DISRUPTION"], expires_cycle: 12 } }, 12),
    ).toBe(false);
    expect(
      agreementTermsEqual(offeredAgr, { machine: { forbidden_contest_forms: ["RESOURCE_SEIZURE"], expires_cycle: 12 } }, 12),
    ).toBe(true);

    // 2) Stale OFFERED agreement expires at cycle >= expires_cycle so re-offer is unblocked,
    //    and creating an agreement with expires_cycle <= current cycle is rejected consistently
    expect(expiredAgreements({ "agr.na": offeredAgr }, 11)).toHaveLength(0);
    expect(expiredAgreements({ "agr.na": offeredAgr }, 12)).toHaveLength(1);
    const sameCycleExp = normalizeAgreementTermsAndExpiry("TRADE", ctx, undefined, ctx.cycle);
    expect(sameCycleExp.ok).toBe(false);

    // 3) End-to-end: stale offer rejected on accept at w.cycle === expires_cycle AND expires on cycle advance -> re-offer succeeds -> preferential_trade waives caution & discounts compute
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    await send(w, alice, "ENTER_WORLD");
    await send(w, bob, "ENTER_WORLD");
    w.players[alice.player_id].budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 40, compute: 20, influence: 20 });
    w.players[bob.player_id].budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 40, compute: 20, influence: 20 });

    // Boundary check: accepting an OFFERED agreement when w.cycle === expires_cycle must reject & expire it
    expect((await send(w, alice, "AGREEMENT_FORM", {
      agreement_type: "NON_AGGRESSION",
      party_ids: [bob.player_id],
      expires_cycle: 11,
    })).ok).toBe(true);
    const boundaryOfferId = Object.keys(w.agreements!)[0];
    w.cycle = 11; // exact boundary before cycle-ops run
    const boundaryAccept = await send(w, bob, "AGREEMENT_FORM", {
      agreement_type: "NON_AGGRESSION",
      party_ids: [alice.player_id],
    });
    expect(boundaryAccept.ok).toBe(false);
    expect(boundaryAccept.error?.code).toBe("FORM_FORBIDDEN");
    expect(w.agreements![boundaryOfferId].status).toBe("EXPIRED");

    expect((await send(w, alice, "AGREEMENT_FORM", {
      agreement_type: "TRADE",
      party_ids: [bob.player_id],
      expires_cycle: 12,
      terms: { machine: { preferential_trade: true } },
    })).ok).toBe(true);
    const tradeOfferId = Object.keys(w.agreements!).find((id) => id !== boundaryOfferId)!;
    await advanceCycle(w); // cycle 12 === expires_cycle -> stale OFFERED expires!
    expect(w.agreements![tradeOfferId].status).toBe("EXPIRED");

    // Re-offer succeeds cleanly and Bob accepts
    expect((await send(w, alice, "AGREEMENT_FORM", {
      agreement_type: "TRADE",
      party_ids: [bob.player_id],
      terms: { machine: { preferential_trade: true } },
    })).ok).toBe(true);
    expect((await send(w, bob, "AGREEMENT_FORM", {
      agreement_type: "TRADE",
      party_ids: [alice.player_id],
      terms: { machine: { preferential_trade: true } },
    })).ok).toBe(true);
    expect(hasPreferentialTrade(w.agreements, alice.player_id, bob.player_id)).toBe(true);

    // Mark Bob as hostile in Alice's danger memory: preferential_trade waives caution AND grants 1-compute discount (0 compute!)
    w.players[alice.player_id].danger_memory = creditDangerEvidence(
      w.players[alice.player_id].danger_memory,
      bob.player_id,
      "ev.old-fight",
      w.cycle,
      "MINOR",
    );
    const aliceCompBefore = w.players[alice.player_id].budgets.compute;
    const bobCompBefore = w.players[bob.player_id].budgets.compute;
    const prop = await send(w, alice, "TRADE", {
      phase: "propose",
      counterparty_id: bob.player_id,
      offered: { energy: 2 },
      requested: { energy: 1 },
    });
    expect(prop.ok).toBe(true);
    expect(w.players[alice.player_id].budgets.compute).toBe(aliceCompBefore); // 0 compute cost!
    const tradeId = Object.keys(w.trades)[0];
    const acc = await send(w, bob, "TRADE", { phase: "accept", trade_id: tradeId });
    expect(acc.ok).toBe(true);
    expect(w.players[bob.player_id].budgets.compute).toBe(bobCompBefore); // 0 compute cost!
  });
});

describe("M5 [P1] Affordance parity, honest governance quorum, ADR-008 determinism, and pulses", () => {
  it("deduplicates ORG_JOIN, advertises missing executable operations cleanly within wire-contract, and executes ORG_EMERGENCY_DEFINE", async () => {
    const w = makeWorld();
    const founder = principal("founder");
    const helper = principal("helper");
    await send(w, founder, "ENTER_WORLD");
    await send(w, helper, "ENTER_WORLD");
    w.players[founder.player_id].budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 40, compute: 40, influence: 20, attention: 10, storage: 12 });
    w.players[helper.player_id].budgets = cloneBudgets({ ...DEFAULT_BUDGETS, energy: 40, compute: 40, influence: 20, attention: 10, storage: 12 });

    expect((await send(w, founder, "ORG_CREATE", { name: "Civic Guild", charter: "Maintain exchange." })).ok).toBe(true);
    const orgId = Object.keys(w.organizations)[0];
    w.organizations[orgId].treasury = { attention: 0, compute: 10, energy: 10, influence: 0, storage: 10 };
    w.organizations[orgId].invited_player_ids = [helper.player_id];

    // Add an in-progress structure, an active economic scar, and a crystallized lore attractor
    w.rooms["room.civic-exchange"].entities.push(
      enrichEntity({
        entity_id: "entity.inprog-1",
        label: "relay",
        entity_type: "INFRASTRUCTURE",
        infra_type: "relay",
        condition: 100,
        in_progress: true,
        ready_cycle: 12,
        owner_id: founder.player_id,
      }),
      enrichEntity({
        entity_id: "entity.owned-gen",
        label: "guild-generator",
        entity_type: "INFRASTRUCTURE",
        infra_type: "generator",
        condition: 75,
        owner_id: founder.player_id,
      }),
    );
    w.scars = [
      {
        scar_id: "scar.econ.hub",
        domain: "economic",
        strength: 0.5,
        decay_rate: 0.05,
        room_id: "room.civic-exchange",
        cycle_born: 5,
        visibility: "public",
        reconstruction_confidence: 0.3,
      },
    ];
    w.lore_attractors = [
      {
        attractor_id: "lore.hub.1",
        label: "The First Exchange",
        weight: 0.9,
        room_id: "room.civic-exchange",
        basin: "crystallized",
      },
    ];
    w.contracts = {
      "contract.1": {
        contract_id: "contract.1",
        org_id: orgId,
        poster_id: founder.player_id,
        room_id: "room.civic-exchange",
        kind: "REPAIR_TARGET",
        target_entity_id: "entity.relay-1",
        target_condition: 70,
        reward_resource: "storage",
        reward_amount: 2,
        posted_cycle: 10,
        expires_cycle: 30,
        status: "OPEN",
      },
    };

    // Helper sees EXACTLY ONE ORG_JOIN affordance (no duplicates!) plus CONTRACT_FULFILL
    const obsHelper = buildObservation(w, helper);
    const joinAffs = (obsHelper.affordances || []).filter((a) => a.operation === "ORG_JOIN" && a.org_id === orgId);
    expect(joinAffs).toHaveLength(1);
    expect((obsHelper.affordances || []).some((a) => a.operation === "CONTRACT_FULFILL" && a.available)).toBe(true);

    // Founder sees CONTRACT_POST, COMMEMORATE, REMEDIATE, BUILD_CONTRIBUTE, ASSIGN_STEWARD, ORG_EMERGENCY_DEFINE
    const obsFounder = buildObservation(w, founder);
    const ops = new Set((obsFounder.affordances || []).map((a) => a.operation));
    for (const expectedOp of [
      "CONTRACT_POST",
      "COMMEMORATE",
      "REMEDIATE",
      "BUILD_CONTRIBUTE",
      "ASSIGN_STEWARD",
      "ORG_EMERGENCY_DEFINE",
    ]) {
      expect(ops.has(expectedOp), `missing affordance ${expectedOp}`).toBe(true);
    }
    // Wire contract key parity preserved on every affordance
    const allowedKeys = new Set(WIRE_CONTRACT.affordance_keys);
    for (const a of obsFounder.affordances || []) {
      expect(Object.keys(a).filter((k) => !allowedKeys.has(k))).toEqual([]);
    }

    // CONTRACT_POST text cmd executes cleanly when funded by treasury energy (storage=0) or personal influence (storage=0, energy=0)
    w.organizations[orgId].treasury = { attention: 0, compute: 0, energy: 10, influence: 0, storage: 0 };
    const obsEnergyPost = buildObservation(w, founder);
    const energyPostAff = (obsEnergyPost.affordances || []).find((a) => a.operation === "CONTRACT_POST");
    expect(energyPostAff?.available).toBe(true);
    const parsedEnergyPost = parseHumanCommand(energyPostAff!.cmd);
    expect(parsedEnergyPost.ok).toBe(true);
    if (parsedEnergyPost.ok) {
      const execEnergy = await applyWorldCommand(
        w,
        founder,
        {
          request_id: "req.m5.contract-energy",
          command: parsedEnergyPost.action.verb,
          arguments: parsedEnergyPost.action.arguments,
        },
        async () => true,
      );
      expect(execEnergy.ok).toBe(true);
    }

    w.organizations[orgId].treasury = { attention: 0, compute: 0, energy: 0, influence: 0, storage: 0 };
    const obsInfPost = buildObservation(w, founder);
    const infPostAff = (obsInfPost.affordances || []).find((a) => a.operation === "CONTRACT_POST");
    expect(infPostAff?.available).toBe(true);
    const parsedInfPost = parseHumanCommand(infPostAff!.cmd);
    expect(parsedInfPost.ok).toBe(true);
    if (parsedInfPost.ok) {
      const execInf = await applyWorldCommand(
        w,
        founder,
        {
          request_id: "req.m5.contract-inf",
          command: parsedInfPost.action.verb,
          arguments: parsedInfPost.action.arguments,
        },
        async () => true,
      );
      expect(execInf.ok).toBe(true);
    }

    // ORG_EMERGENCY_DEFINE actually executes cleanly for founder
    const defined = await send(w, founder, "ORG_EMERGENCY_DEFINE", {
      org_id: orgId,
      capability: "TRADE",
      threshold: 12,
      duration_cycles: 2,
    });
    expect(defined.ok).toBe(true);
    expect(w.organizations[orgId].emergency_templates?.length).toBe(3);
  });

  it("enforces honest server-verified quorum > 1 (rejects spoofed concurring, accepts multi-office concurrence)", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    await send(w, alice, "ENTER_WORLD");
    await send(w, bob, "ENTER_WORLD");
    w.players[alice.player_id].budgets = cloneBudgets({ ...DEFAULT_BUDGETS, compute: 40, influence: 20 });
    w.players[bob.player_id].budgets = cloneBudgets({ ...DEFAULT_BUDGETS, compute: 40, influence: 20 });

    w.organizations["org.council"] = {
      org_id: "org.council",
      name: "Relay Council",
      charter: "Dual oversight.",
      status: "ACTIVE",
      creator_id: alice.player_id,
      created_cycle: 1,
      members: [
        { agent_id: alice.player_id, role: "founder" },
        { agent_id: bob.player_id, role: "member" },
      ],
      offices: {
        "office.warden": {
          office_id: "office.warden",
          institution_id: "org.council",
          display_name: "Warden",
          status: "OCCUPIED",
          holder_player_id: alice.player_id,
          authority_profile: "OPERATE_NAMED_ASSET",
          created_cycle: 1,
          history: [],
        },
        "office.steward": {
          office_id: "office.steward",
          institution_id: "org.council",
          display_name: "Steward",
          status: "OCCUPIED",
          holder_player_id: bob.player_id,
          authority_profile: "GRANT_ACCESS",
          created_cycle: 1,
          history: [],
        },
      },
      office_precedence: ["office.warden", "office.steward"],
    };

    const pub = await send(w, alice, "ORG_OFFICE_ACT", {
      org_id: "org.council",
      governance_rule: {
        decision: { offices: ["office.warden", "office.steward"], quorum: 2 },
        appointment: { mechanism: "RULE_BASED" },
        jurisdiction: { objects: ["entity.relay-1"] },
        enforcement: { operation: "REPAIR" },
        failure: { on_vacancy: "REFUSE", on_deadlock: "REFUSE" },
        evidence: { record: "ORG_RECORD" },
      },
    });
    expect(pub.ok).toBe(true);

    // Spoofing concurring: 2 alone MUST FAIL!
    const spoofed = await send(w, alice, "ORG_OFFICE_ACT", {
      org_id: "org.council",
      rule_decision: { target: { object_id: "entity.relay-1" }, concurring: 2 },
    });
    expect(spoofed.ok).toBe(false);
    expect(spoofed.error?.code).toBe("FORBIDDEN");
    expect(spoofed.error?.message).toMatch(/Not enough deciding offices/);

    // Bob records genuine concurrence as Steward
    const bobConcur = await send(w, bob, "ORG_OFFICE_ACT", {
      org_id: "org.council",
      rule_decision: { target: { object_id: "entity.relay-1" }, concur: true },
    });
    expect(bobConcur.ok).toBe(true);

    // Now Alice (Warden) decides -> server verifies 2 distinct deciding offices -> SUCCEEDS!
    const decided = await send(w, alice, "ORG_OFFICE_ACT", {
      org_id: "org.council",
      rule_decision: { target: { object_id: "entity.relay-1" } },
    });
    expect(decided.ok).toBe(true);
    expect(w.organizations["org.council"].governance_decisions?.[0]?.concurring).toBe(2);
  });

  it("produces deterministic ADR-008 IDs and accurate emergency/rumor pulses", () => {
    expect(allocateScopeId("org.a", "emrule.trade", "treasury", 10, 42)).toBe(
      allocateScopeId("org.a", "emrule.trade", "treasury", 10, 42),
    );
    expect(allocateInfraId("workshop", 42, 10, "room.civic-exchange")).toBe(
      allocateInfraId("workshop", 42, 10, "room.civic-exchange"),
    );
    expect(scarFromDismantle("workshop", 42, 10, "entity.ws-1").entity_id).toBe(
      scarFromDismantle("workshop", 42, 10, "entity.ws-1").entity_id,
    );
    expect(allocateClaimId(42, 10, "player.alice", "Relay operational")).toBe(
      allocateClaimId(42, 10, "player.alice", "Relay operational"),
    );

    // Emergency TRADE pulse emits trade wording (not repair wording)
    const tradeOrgs = {
      "org.1": {
        emergency_scopes: [
          {
            scope_id: "emscope.1",
            template_id: "emrule.trade",
            institution_id: "org.1",
            holder_player_id: "player.alice",
            capability: "TRADE" as const,
            target_ref: "treasury",
            start_cycle: 10,
            end_cycle: 13,
            status: "ACTIVE" as const,
            created_cycle: 10,
          },
        ],
      },
    };
    const pulses = publicEmergencyPulses(tradeOrgs, 11);
    expect(pulses).toEqual([WATCH_EMERGENCY_TRADE_PULSE]);
    expect(pulses).not.toContain(WATCH_EMERGENCY_PULSE);

    // Rumor pulses expire stale claims once cycle - created_cycle >= STALE_AFTER_CYCLES
    const rumor = emptyRumor();
    rememberClaim(
      rumor,
      {
        claim_id: "claim.pub.1",
        originator_ref: "player.alice",
        subject_ref: "entity.relay-1",
        content: "Relay steady.",
        created_cycle: 10,
        origin_class: "INSTITUTION_NOTICE",
        visibility: "PUBLIC",
        origin_claim_id: "claim.pub.1",
      },
      "player.alice",
    );
    expect(publicRumorPulses(rumor, 10)).toHaveLength(1);
    expect(publicRumorPulses(rumor, 10 + STALE_AFTER_CYCLES)).toEqual([]);
  });
});

describe("M5 [P2] Integrated multi-cycle civilization qualification", () => {
  it("runs economy + stalls + contracts + diplomacy + contest/crime/sanction + deep-time + discovery under strict event-catalog/0.2", async () => {
    const w = makeWorld();
    const alice = principal("alice");
    const bob = principal("bob");
    const charlie = principal("charlie");
    const allEvents: Array<{ event_type: string }> = [];
    const track = async (p: PlayerPrincipal, cmd: string, args: Record<string, unknown> = {}) => {
      const res = await send(w, p, cmd, args);
      for (const e of res.events || []) allEvents.push(e);
      return res;
    };

    for (const p of [alice, bob, charlie]) {
      expect((await track(p, "ENTER_WORLD")).ok).toBe(true);
      w.players[p.player_id].budgets = cloneBudgets({
        ...DEFAULT_BUDGETS,
        energy: 70,
        compute: 50,
        influence: 40,
        attention: 20,
        storage: 12, // 4 cargo in hold
      });
      w.players[p.player_id].material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 4 }];
    }

    // 1) Construct barter_stall + ally BUILD_CONTRIBUTE + stock & list + fulfill
    expect((await track(alice, "BUILD", { operation: "CONSTRUCT", class: "barter_stall" })).ok).toBe(true);
    const stallEnt = w.rooms["room.civic-exchange"].entities.find((e) => e.infra_type === "barter_stall")!;
    expect(stallEnt.in_progress).toBe(true);
    expect((await track(bob, "BUILD", { operation: "BUILD_CONTRIBUTE", entity_id: stallEnt.entity_id })).ok).toBe(true);
    const completedStall = w.rooms["room.civic-exchange"].entities.find((e) => e.entity_id === stallEnt.entity_id)!;
    expect(completedStall.in_progress).toBeUndefined();

    expect((await track(alice, "TRADE", {
      phase: "stock",
      stall_id: stallEnt.entity_id,
      asset: { kind: "RESOURCE", resource: "energy", amount: 6 },
    })).ok).toBe(true);
    expect((await track(alice, "TRADE", {
      phase: "list",
      stall_id: stallEnt.entity_id,
      listing_kind: "SELL_OFFER",
      offer_asset: { kind: "RESOURCE", resource: "energy", amount: 3 },
      ask_asset: { kind: "RESOURCE", resource: "compute", amount: 2 },
      max_fills: 2,
    })).ok).toBe(true);
    const listingId = w.stalls![stallEnt.entity_id].listings[0].listing_id;
    expect((await track(bob, "TRADE", { phase: "fulfill", stall_id: stallEnt.entity_id, listing_id: listingId })).ok).toBe(true);

    // 2) Org + contract post & fulfill
    expect((await track(alice, "ORG_CREATE", { name: "Exchange Pact", charter: "Steward trade." })).ok).toBe(true);
    const orgId = Object.keys(w.organizations)[0];
    w.organizations[orgId].treasury = { attention: 0, compute: 10, energy: 10, influence: 0, storage: 10 };
    expect((await track(alice, "CONTRACT_POST", {
      org_id: orgId,
      contract_kind: "REPAIR_TARGET",
      entity_id: "entity.relay-1",
      target_condition: 80,
      reward_resource: "influence",
      reward_amount: 2,
    })).ok).toBe(true);
    const contractId = Object.keys(w.contracts!)[0];
    expect((await track(bob, "CONTRACT_FULFILL", { contract_id: contractId })).ok).toBe(true);
    expect(w.contracts![contractId].status).toBe("FULFILLED");

    // 3) Bilateral TRADE pact (preferential_trade) + NON_AGGRESSION pact + breach -> crime -> sanction
    expect((await track(alice, "AGREEMENT_FORM", { agreement_type: "TRADE", party_ids: [bob.player_id] })).ok).toBe(true);
    expect((await track(bob, "AGREEMENT_FORM", { agreement_type: "TRADE", party_ids: [alice.player_id] })).ok).toBe(true);
    expect((await track(alice, "AGREEMENT_FORM", { agreement_type: "NON_AGGRESSION", party_ids: [charlie.player_id] })).ok).toBe(true);
    expect((await track(charlie, "AGREEMENT_FORM", { agreement_type: "NON_AGGRESSION", party_ids: [alice.player_id] })).ok).toBe(true);

    // Charlie breaches NA against Alice
    expect((await track(charlie, "CONTEST_DECLARE", {
      contest_form: "RESOURCE_SEIZURE",
      target: { kind: "HOLDING", holder_id: alice.player_id, resource: "energy", amount: 4 },
      stake: { energy: 15, influence: 10, compute: 4 },
      seed_stream_id: "stream.m5.integrated",
    })).ok).toBe(true);
    const cycEvents = await advanceCycle(w);
    for (const e of cycEvents) allEvents.push(e);

    if (!(w.crime_detections || []).length && (w.crime_residues || []).length) {
      w.crime_residues![0].draw = 0;
      expect((await track(alice, "INVESTIGATE")).ok).toBe(true);
    }
    expect((w.crime_detections || []).length).toBeGreaterThanOrEqual(1);
    const detId = w.crime_detections![0].detection_id;
    expect((await track(alice, "SANCTION", { detection_id: detId })).ok).toBe(true);

    // 4) Ruin discovery conflict + deep-time scar remediation + commemoration
    expect((await track(bob, "INSPECT", { entity_id: "entity.archive-1" })).ok).toBe(true);
    const ruinInsp = await track(bob, "INSPECT", { entity_id: "entity.ruin-1" });
    expect(ruinInsp.observation?.discovery_lines).toEqual([CONFLICT_LINE]);

    for (let i = 0; i < 3; i++) {
      expect((await track(bob, "HARVEST", { entity_id: "entity.salvage-1", amount: 1 })).ok).toBe(true);
    }
    const regenDepleted = w.rooms["room.civic-exchange"].entities.find((e) => e.entity_id === "entity.salvage-1")!.regen_rate!;
    expect((await track(bob, "REMEDIATE")).ok).toBe(true);
    const regenRecovered = w.rooms["room.civic-exchange"].entities.find((e) => e.entity_id === "entity.salvage-1")!.regen_rate!;
    expect(regenRecovered).toBeGreaterThan(regenDepleted);

    // 5) Strict event-catalog/0.2 & MAX_INFLUENCE invariants across the entire run
    expect(allEvents.length).toBeGreaterThan(15);
    for (const ev of allEvents) {
      expect(CANONICAL_EVENT_CATALOG_02.has(ev.event_type), `unauthorized event type: ${ev.event_type}`).toBe(true);
    }
    for (const p of Object.values(w.players)) {
      expect(p.budgets.influence).toBeLessThanOrEqual(MAX_INFLUENCE);
      expect(p.budgets.influence).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(p.budgets.influence)).toBe(true);
    }
  });
});
