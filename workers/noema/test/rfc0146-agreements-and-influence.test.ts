import { describe, expect, it } from "vitest";
import {
  DEFAULT_BUDGETS,
  MAX_INFLUENCE,
  cloneBudgets,
  deriveAffordances,
  enrichEntity,
  isAdvisoryRuleDecisionAffordance,
} from "../src/actions";
import {
  AGREEMENT_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY,
  MAX_RESOURCE_COMMITMENTS,
  creditCommitmentDelivery,
  type FormalAgreement,
} from "../src/diplomacy";
import { applyContractPayout, expireDueContracts, type CivicContract } from "../src/contracts";
import {
  applyWorldCommand,
  buildObservation,
  runCommittedCycleWorldOps,
  runPinnedTempoResolve,
  type WorldRuntime,
} from "../src/world-actions";
import { pinPlayerTempo } from "../src/player-tempo";
import type { CommandEnvelope, PlayerPrincipal } from "../src/types";

function principal(id: string): PlayerPrincipal {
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

function makeWorld(): WorldRuntime {
  return {
    world_id: "test.hosted-canonical.rfc0146",
    world_name: "RFC-0146 World",
    cycle: 1,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Civic Exchange",
        description: "Open exchange floor.",
        exits: [],
        entities: [
          enrichEntity({
            entity_id: "entity.node-1",
            label: "salvage-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "storage",
            stock_amount: 12,
            max_stock: 12,
          }),
          enrichEntity({
            entity_id: "entity.infra-1",
            label: "relay-mast",
            entity_type: "INFRASTRUCTURE",
            condition: 90,
          }),
          enrichEntity({
            entity_id: "entity.art-1",
            label: "archive-slab",
            entity_type: "ARTIFACT",
            condition: 90,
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

let seq = 0;
async function run(w: WorldRuntime, p: PlayerPrincipal, command: string, args: Record<string, unknown> = {}) {
  seq += 1;
  const envl: CommandEnvelope = {
    request_id: `req.${seq}`,
    idempotency_key: `idem.${seq}`,
    command,
    arguments: args,
  };
  return applyWorldCommand(w, p, envl, async () => true);
}

describe("RFC-0146: AGREEMENT_BROKEN party_ids, influence debit, and social memory", () => {
  it("populates party_ids, non-zero negative influence_delta_by_party (floored at 0), and social memory on EXPLICIT_TERMINATION", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    const b = principal("player.bob");
    await run(w, a, "ENTER_WORLD");
    await run(w, b, "ENTER_WORLD");

    await run(w, a, "COMMIT", { operation: "AGREEMENT_FORM", agreement_type: "TRADE", party_ids: [b.player_id] });
    await run(w, b, "COMMIT", { operation: "AGREEMENT_FORM", agreement_type: "TRADE", party_ids: [a.player_id] });
    const agrId = Object.keys(w.agreements || {})[0];
    expect(agrId).toBeTruthy();

    w.players[a.player_id].budgets.influence = 1; // < penalty (4 for VIOLATION), verifies floor at 0
    const terminated = await run(w, a, "COMMIT", {
      operation: "AGREEMENT_TERMINATE",
      agreement_id: agrId,
      reason: "VIOLATION",
    });
    expect(terminated.ok).toBe(true);
    const broken = terminated.events?.find((e) => e.event_type === "AGREEMENT_BROKEN");
    expect(broken).toBeTruthy();
    expect(broken!.payload?.party_ids).toEqual([a.player_id, b.player_id].sort());
    expect(broken!.payload?.influence_delta_by_party).toEqual({
      [a.player_id]: -AGREEMENT_BREACH_INFLUENCE_PENALTY,
      [b.player_id]: 0,
    });
    expect(w.players[a.player_id].budgets.influence).toBe(0);

    // Dyadic social memory genuinely recorded on counterparty Bob
    expect(w.players[b.player_id].danger_memory?.edges[a.player_id]).toContain(broken!.payload?.breach_id);
    expect(w.players[b.player_id].deceptive_memory?.edges[a.player_id]).toContain(broken!.payload?.breach_id);

    // MUTUAL termination also applies non-zero penalty & records party_ids
    w.players[a.player_id].budgets.influence = 10;
    await run(w, b, "COMMIT", { operation: "AGREEMENT_FORM", agreement_type: "ACCESS", party_ids: [a.player_id] });
    await run(w, a, "COMMIT", { operation: "AGREEMENT_FORM", agreement_type: "ACCESS", party_ids: [b.player_id] });
    const accessId = Object.values(w.agreements || {}).find((ag) => ag.agreement_type === "ACCESS")!.agreement_id;
    w.players[a.player_id].budgets.influence = 10;
    const mutual = await run(w, a, "COMMIT", {
      operation: "AGREEMENT_TERMINATE",
      agreement_id: accessId,
      reason: "MUTUAL",
    });
    expect(mutual.ok).toBe(true);
    const mutualEv = mutual.events?.find((e) => e.event_type === "AGREEMENT_BROKEN");
    expect(mutualEv!.payload?.influence_delta_by_party).toEqual({
      [a.player_id]: -AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY,
      [b.player_id]: 0,
    });
    expect(w.players[a.player_id].budgets.influence).toBe(10 - AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY);
  });

  it("populates party_ids, negative influence_delta_by_party, and social memory on CONTEST_VIOLATION", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    const b = principal("player.bob");
    await run(w, a, "ENTER_WORLD");
    await run(w, b, "ENTER_WORLD");

    await run(w, a, "COMMIT", { operation: "AGREEMENT_FORM", agreement_type: "NON_AGGRESSION", party_ids: [b.player_id] });
    await run(w, b, "COMMIT", { operation: "AGREEMENT_FORM", agreement_type: "NON_AGGRESSION", party_ids: [a.player_id] });

    const infBefore = w.players[a.player_id].budgets.influence;
    const declared = await run(w, a, "COMMIT", {
      operation: "CONTEST_DECLARE",
      contest_form: "INFRASTRUCTURE_DISRUPTION",
      target: { kind: "ENTITY", entity_id: "entity.infra-1" },
      defender_id: b.player_id,
      stake: { energy: 12, influence: 8, compute: 4 },
    });
    expect(declared.ok).toBe(true);
    const broken = declared.events?.find((e) => e.event_type === "AGREEMENT_BROKEN");
    expect(broken?.payload?.party_ids).toEqual([a.player_id, b.player_id].sort());
    expect(broken?.payload?.influence_delta_by_party).toEqual({
      [a.player_id]: -AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
      [b.player_id]: 0,
    });
    // Declaring pays cost (influence: 1 + stake.influence: 8 = 9) PLUS contest breach penalty (8)
    expect(w.players[a.player_id].budgets.influence).toBe(
      infBefore - 9 - AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
    );
    expect(w.players[b.player_id].danger_memory?.edges[a.player_id]).toContain(broken?.payload?.breach_id);
    expect(w.players[b.player_id].deceptive_memory?.edges[a.player_id]).toContain(broken?.payload?.breach_id);
  });

  it("populates party_ids, influence debit, and social memory on COMMITMENT_MISS during pinned tempo resolve", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    const b = principal("player.bob");
    await run(w, a, "ENTER_WORLD");
    await run(w, b, "ENTER_WORLD");
    pinPlayerTempo(w as never, { mode: "FAST_TEST", now: 1_700_000_000_000, reason: "test" });

    w.agreements = {
      "agreement.miss": {
        agreement_id: "agreement.miss",
        agreement_type: "RESOURCE_COMMITMENT",
        party_ids: [a.player_id, b.player_id],
        status: "ACTIVE",
        offered_by: a.player_id,
        cost_payer_id: a.player_id,
        formed_cycle: 1,
        visibility: "PUBLIC",
        terms: {
          machine: {
            resource_commitments: [
              { from_id: a.player_id, to_id: b.player_id, resource: "energy", amount: 5, by_cycle: 1 },
            ],
          },
        },
      },
    };
    const infBefore = w.players[a.player_id].budgets.influence;
    const resolved = await runPinnedTempoResolve(w, async () => true, 1_700_000_010_000);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const broken = resolved.events.find((e) => e.event_type === "AGREEMENT_BROKEN");
    expect(broken).toBeTruthy();
    expect(broken?.payload?.breach_type).toBe("COMMITMENT_MISS");
    expect(broken?.payload?.party_ids).toEqual([a.player_id, b.player_id]);
    expect(broken?.payload?.influence_delta_by_party).toEqual({
      [a.player_id]: -AGREEMENT_BREACH_INFLUENCE_PENALTY,
      [b.player_id]: 0,
    });
    expect(w.players[a.player_id].budgets.influence).toBe(infBefore - AGREEMENT_BREACH_INFLUENCE_PENALTY);
    expect(w.players[b.player_id].danger_memory?.edges[a.player_id]).toContain(broken?.payload?.breach_id);
    expect(w.players[b.player_id].deceptive_memory?.edges[a.player_id]).toContain(broken?.payload?.breach_id);
  });
});

describe("RFC-0146: RESOURCE_COMMITMENT fulfillment ledger & lifecycle", () => {
  it("fulfills via partial and final TRADE accept deliveries -> FULFILLED (no AGREEMENT_BROKEN, no terminate affordance)", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    const b = principal("player.bob");
    await run(w, a, "ENTER_WORLD");
    await run(w, b, "ENTER_WORLD");

    const offer = await run(w, a, "COMMIT", {
      operation: "AGREEMENT_FORM",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [b.player_id],
      terms: {
        machine: {
          resource_commitments: [
            { clause_id: "c1", from_id: a.player_id, to_id: b.player_id, resource: "energy", amount: 3, by_cycle: 4 },
          ],
        },
      },
    });
    expect(offer.ok).toBe(true);
    const agrId = Object.keys(w.agreements || {})[0];
    // Mismatched reciprocal acceptance must fail
    const badAccept = await run(w, b, "COMMIT", {
      operation: "AGREEMENT_FORM",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [a.player_id],
      terms: {
        machine: {
          resource_commitments: [
            { clause_id: "c1", from_id: a.player_id, to_id: b.player_id, resource: "energy", amount: 9, by_cycle: 4 },
          ],
        },
      },
    });
    expect(badAccept.ok).toBe(false);

    const accept = await run(w, b, "COMMIT", {
      operation: "AGREEMENT_FORM",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [a.player_id],
    });
    expect(accept.ok).toBe(true);

    // Partial delivery #1: Alice offers 1 energy to Bob
    await run(w, a, "TRADE", { phase: "propose", counterparty_id: b.player_id, offered: { energy: 1 }, requested: { compute: 1 } });
    const t1 = Object.keys(w.trades)[0];
    await run(w, b, "TRADE", { phase: "accept", trade_id: t1 });
    expect(w.agreements?.[agrId].status).toBe("ACTIVE");
    expect(w.agreements?.[agrId].commitment_progress?.[0]).toBe(1);

    // Delivery #2: Alice delivers 2 energy -> 3/3 -> FULFILLED!
    await run(w, a, "TRADE", { phase: "propose", counterparty_id: b.player_id, offered: { energy: 2 }, requested: { compute: 1 } });
    const t2 = Object.values(w.trades).find((t) => t.status === "OPEN")!.trade_id;
    await run(w, b, "TRADE", { phase: "accept", trade_id: t2 });
    const agr = w.agreements![agrId];
    expect(agr.status).toBe("FULFILLED");
    expect(agr.outcome_reason).toBe("FULFILLED");
    expect(agr.commitment_progress?.[0]).toBe(3);
    expect(agr.fulfillment_ledger).toHaveLength(2);

    // Subsequent cycle advance past deadline does NOT falsely breach FULFILLED agreement
    w.cycle = 6;
    const cycleEvents: Array<{ event_type: string }> = [];
    await runCommittedCycleWorldOps(
      w,
      (event_type, payload) => {
        const ev = { event_id: `e.${event_type}`, event_type, sequence: ++w.sequence, payload };
        cycleEvents.push(ev);
        return ev;
      },
      async () => {},
    );
    expect(agr.status).toBe("FULFILLED");
    expect(cycleEvents.some((e) => e.event_type === "AGREEMENT_BROKEN")).toBe(false);

    // Terminal FULFILLED agreement offers no AGREEMENT_TERMINATE affordance
    const obs = buildObservation(w, a);
    expect((obs.affordances || []).some((af) => af.operation === "AGREEMENT_TERMINATE" && af.agreement_id === agrId)).toBe(false);
  });

  it("supports SUPPLY fulfillment, keeps active until expires_cycle -> EXPIRED, and evaluates misses BEFORE expiry", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    const b = principal("player.bob");
    await run(w, a, "ENTER_WORLD");
    await run(w, b, "ENTER_WORLD");

    await run(w, a, "COMMIT", { operation: "ORG_CREATE", name: "Supply Guild", charter: "Deliveries." });
    const orgId = Object.keys(w.organizations)[0];
    const existingOffices = new Set(Object.keys(w.organizations[orgId].offices || {}));
    const createdOffice = await run(w, a, "COMMIT", {
      operation: "ORG_OFFICE_CREATE",
      org_id: orgId,
      display_name: "Quartermaster",
      authority_profile: "OPERATE_RESOURCE_ACCOUNT",
    });
    expect(createdOffice.ok).toBe(true);
    const officeId = Object.keys(w.organizations[orgId].offices || {}).find((id) => !existingOffices.has(id))!;
    const assigned = await run(w, a, "COMMIT", {
      operation: "ORG_OFFICE_ASSIGN",
      org_id: orgId,
      office_id: officeId,
      agent_id: a.player_id,
    });
    expect(assigned.ok).toBe(true);
    w.organizations[orgId].treasury = { attention: 0, compute: 0, energy: 10, storage: 0, influence: 0 };

    // Agreement with expires_cycle = 3 and commitment by_cycle = 3
    await run(w, a, "COMMIT", {
      operation: "AGREEMENT_FORM",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [b.player_id],
      expires_cycle: 3,
      terms: {
        machine: {
          resource_commitments: [
            { from_id: a.player_id, to_id: b.player_id, resource: "energy", amount: 2, by_cycle: 3 },
          ],
        },
      },
    });
    await run(w, b, "COMMIT", {
      operation: "AGREEMENT_FORM",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [a.player_id],
    });
    const agrId = Object.keys(w.agreements || {})[0];
    // Lower Bob's energy below cap so SUPPLY succeeds
    w.players[b.player_id].budgets.energy = 10;

    const supplied = await run(w, a, "COMMIT", {
      operation: "SUPPLY",
      acting_for: orgId,
      office_id: officeId,
      player_id: b.player_id,
      resource: "energy",
      amount: 2,
    });
    expect(supplied.ok).toBe(true);
    // Performed, yet stays ACTIVE because expires_cycle=3 has not elapsed
    expect(w.agreements![agrId].status).toBe("ACTIVE");
    expect(w.agreements![agrId].commitment_progress?.[0]).toBe(2);

    // Advance cleanly past expires_cycle=3 -> transitions to EXPIRED without AGREEMENT_BROKEN
    w.cycle = 4;
    const expEvents: Array<{ event_type: string }> = [];
    await runCommittedCycleWorldOps(
      w,
      (event_type, payload) => {
        const ev = { event_id: `e.${expEvents.length}`, event_type, sequence: ++w.sequence, payload };
        expEvents.push(ev);
        return ev;
      },
      async () => {},
    );
    expect(w.agreements![agrId].status).toBe("EXPIRED");
    expect(w.agreements![agrId].outcome_reason).toBe("EXPIRED");
    expect(expEvents.some((e) => e.event_type === "AGREEMENT_BROKEN")).toBe(false);

    // Ordering rule: unfulfilled clause with by_cycle === expires_cycle MUST breach BEFORE expiring
    w.agreements!["agreement.due-eq-end"] = {
      agreement_id: "agreement.due-eq-end",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [a.player_id, b.player_id],
      status: "ACTIVE",
      offered_by: a.player_id,
      cost_payer_id: a.player_id,
      formed_cycle: 1,
      expires_cycle: 4,
      visibility: "PUBLIC",
      terms: {
        machine: {
          resource_commitments: [
            { from_id: a.player_id, to_id: b.player_id, resource: "energy", amount: 5, by_cycle: 4 },
          ],
          expires_cycle: 4,
        },
      },
    };
    w.cycle = 5;
    const missEvents: Array<{ event_type: string }> = [];
    await runCommittedCycleWorldOps(
      w,
      (event_type, payload) => {
        const ev = { event_id: `m.${missEvents.length}`, event_type, sequence: ++w.sequence, payload };
        missEvents.push(ev);
        return ev;
      },
      async () => {},
    );
    expect(w.agreements!["agreement.due-eq-end"].status).toBe("BROKEN");
    expect(missEvents.some((e) => e.event_type === "AGREEMENT_BROKEN")).toBe(true);
  });

  it("enforces one-source exact-once deduplication across agreements and rejects > 16 clauses", async () => {
    const agreements: Record<string, FormalAgreement> = {
      a1: {
        agreement_id: "a1",
        agreement_type: "RESOURCE_COMMITMENT" as const,
        party_ids: ["player.alice", "player.bob"],
        status: "ACTIVE" as const,
        offered_by: "player.alice",
        cost_payer_id: "player.alice",
        formed_cycle: 1,
        visibility: "PUBLIC" as const,
        terms: {
          machine: {
            resource_commitments: [
              { from_id: "player.alice", to_id: "player.bob", resource: "energy", amount: 2, by_cycle: 5 },
              { from_id: "player.alice", to_id: "player.bob", resource: "energy", amount: 2, by_cycle: 6 },
            ],
          },
        },
      },
      a2: {
        agreement_id: "a2",
        agreement_type: "RESOURCE_COMMITMENT" as const,
        party_ids: ["player.alice", "player.bob"],
        status: "ACTIVE" as const,
        offered_by: "player.alice",
        cost_payer_id: "player.alice",
        formed_cycle: 1,
        visibility: "PUBLIC" as const,
        terms: {
          machine: {
            resource_commitments: [
              { from_id: "player.alice", to_id: "player.bob", resource: "energy", amount: 2, by_cycle: 5 },
            ],
          },
        },
      },
    };
    const hit1 = creditCommitmentDelivery(agreements, {
      source_id: "evt.unique.1",
      from_id: "player.alice",
      to_id: "player.bob",
      resource: "energy",
      amount: 10,
      cycle: 2,
      kind: "TRADE",
    });
    expect(hit1).toMatchObject({ agreement_id: "a1", clause_index: 0, credited: 2 });
    // Clause 1 of a1 and a2 remain untouched (one source -> one clause, no splitting or cross-agreement reuse)
    expect(agreements.a1.commitment_progress?.[1]).toBeUndefined();
    expect(agreements.a2.commitment_progress?.[0]).toBeUndefined();
    // Replaying exact same source_id yields null
    expect(
      creditCommitmentDelivery(agreements, {
        source_id: "evt.unique.1",
        from_id: "player.alice",
        to_id: "player.bob",
        resource: "energy",
        amount: 2,
        cycle: 2,
        kind: "TRADE",
      }),
    ).toBeNull();

    const w = makeWorld();
    const a = principal("player.alice");
    const b = principal("player.bob");
    await run(w, a, "ENTER_WORLD");
    await run(w, b, "ENTER_WORLD");
    const tooMany = Array.from({ length: MAX_RESOURCE_COMMITMENTS + 1 }, (_, i) => ({
      clause_id: `c${i}`,
      from_id: a.player_id,
      to_id: b.player_id,
      resource: "energy",
      amount: 1,
      by_cycle: 10,
    }));
    const rejected = await run(w, a, "COMMIT", {
      operation: "AGREEMENT_FORM",
      agreement_type: "RESOURCE_COMMITMENT",
      party_ids: [b.player_id],
      terms: { machine: { resource_commitments: tooMany } },
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.error?.code).toBe("BUDGET_EXCEEDED");
  });
});

describe("RFC-0146: finite integer influence cap & advisory rule_decision pruning", () => {
  it("eliminates +0.5 fractional drift and enforces MAX_INFLUENCE across HARVEST, ATTEST, contracts, and cycle ops", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    await run(w, a, "ENTER_WORLD");
    const pl = w.players[a.player_id];
    pl.budgets.influence = MAX_INFLUENCE - 1;
    pl.budgets.storage = 16;

    const harv = await run(w, a, "HARVEST", { entity_id: "entity.node-1", amount: 1 });
    expect(harv.ok).toBe(true);
    expect(pl.budgets.influence).toBe(MAX_INFLUENCE);
    expect(Number.isInteger(pl.budgets.influence)).toBe(true);

    const att = await run(w, a, "COMMIT", {
      operation: "ATTEST",
      entity_id: "entity.art-1",
      subject_entity_id: "entity.infra-1",
      archive_claim: "OPERATING",
    });
    expect(att.ok).toBe(true);
    expect(pl.budgets.influence).toBe(MAX_INFLUENCE);
    expect(Number.isInteger(pl.budgets.influence)).toBe(true);

    // cloneBudgets and cycle maintenance clamp legacy fractional / over-cap influence
    const legacyClone = cloneBudgets({ ...DEFAULT_BUDGETS, influence: 150.5 });
    expect(legacyClone.influence).toBe(MAX_INFLUENCE);
    pl.budgets.influence = 109.5;
    await runCommittedCycleWorldOps(w, () => ({ event_id: "e.c", event_type: "WAIT", sequence: ++w.sequence, payload: {} }), async () => {});
    expect(pl.budgets.influence).toBe(MAX_INFLUENCE);

    // Contract rewards stay capped at MAX_INFLUENCE
    const contract: CivicContract = {
      contract_id: "contract.1",
      org_id: "org.1",
      poster_id: a.player_id,
      room_id: "room.hub",
      kind: "ATTEST_ROOM",
      target_entity_id: "entity.infra-1",
      reward_resource: "influence",
      reward_amount: 3,
      posted_cycle: 1,
      expires_cycle: 1,
      status: "OPEN",
    };
    pl.budgets.influence = MAX_INFLUENCE - 1;
    const payout = applyContractPayout(contract, pl.budgets);
    expect(payout.granted).toBe(1);
    expect(pl.budgets.influence).toBe(MAX_INFLUENCE);
    expireDueContracts({ [contract.contract_id]: contract }, w.organizations, w.players, 5);
    expect(pl.budgets.influence).toBe(MAX_INFLUENCE);
  });

  it("prunes advisory ORG_OFFICE_ACT.rule_decision entries from deriveAffordances and buildObservation", async () => {
    const w = makeWorld();
    const a = principal("player.alice");
    await run(w, a, "ENTER_WORLD");
    await run(w, a, "COMMIT", { operation: "ORG_CREATE", name: "Civic Council", charter: "Maintain standards." });
    const orgId = Object.keys(w.organizations)[0];
    const existingOffices = new Set(Object.keys(w.organizations[orgId].offices || {}));
    const createdOffice = await run(w, a, "COMMIT", {
      operation: "ORG_OFFICE_CREATE",
      org_id: orgId,
      display_name: "Herald",
      authority_profile: "PUBLISH_NOTICE",
    });
    expect(createdOffice.ok).toBe(true);
    const officeId = Object.keys(w.organizations[orgId].offices || {}).find((id) => !existingOffices.has(id))!;
    const assigned = await run(w, a, "COMMIT", {
      operation: "ORG_OFFICE_ASSIGN",
      org_id: orgId,
      office_id: officeId,
      agent_id: a.player_id,
    });
    expect(assigned.ok).toBe(true);
    w.organizations[orgId].governance_rule = {
      rule_id: "rule.01",
      published: true,
      admission_mode: "OPEN_CHARTER",
      decision_quorum: 1,
    } as never;

    const obs = buildObservation(w, a);
    expect((obs.affordances || []).some((af) => isAdvisoryRuleDecisionAffordance(af as never))).toBe(false);
    expect(JSON.stringify(obs.affordances)).not.toContain("rule_decision");
    expect(JSON.stringify(obs.available_actions)).not.toContain("rule_decision");

    // Verify deriveAffordances directly too
    const direct = deriveAffordances({
      entities: w.rooms["room.hub"].entities,
      exits: [],
      budgets: w.players[a.player_id].budgets,
      otherPlayers: [],
      openTrades: [],
      organizations: Object.values(w.organizations),
      selfId: a.player_id,
      hiddenRoom: false,
      roomId: "room.hub",
      observerRoomId: "room.hub",
    });
    expect(direct.some((af) => isAdvisoryRuleDecisionAffordance(af as never))).toBe(false);
    // Explicit PUBLISH_NOTICE ORG_OFFICE_ACT affordance remains advertised cleanly
    expect(direct.some((af) => af.operation === "ORG_OFFICE_ACT")).toBe(true);
  });
});
