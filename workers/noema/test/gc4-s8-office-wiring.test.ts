/** GC4-S8 wiring onto ORG_OFFICE_ACT (RFC-0124 Accepted).
 *  Publish is configuration; a decision records who decided and never
 *  carries the operation out. No new verbs, no new events. */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyWorldCommand, buildObservation, type WorldRuntime } from "../src/world-actions";
import {
  COSTS,
  DEFAULT_BUDGETS,
  cloneBudgets,
  enrichEntity,
  isAdvisoryRuleDecisionAffordance,
} from "../src/actions";
import type { CommandEnvelope, CommandResult, PlayerPrincipal } from "../src/types";

type SettledEvent = NonNullable<CommandResult["events"]>[number];

const WIRE_CONTRACT = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/wire-contract.json"),
    "utf8",
  ),
) as {
  observation_top_level_keys: string[];
  affordance_keys: string[];
};

function principal(id: string): PlayerPrincipal {
  return {
    player_id: id,
    agent_id: `agent.${id}`,
    session_id: "sess.test",
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
}

function run(w: WorldRuntime, p: PlayerPrincipal, command: string, args: Record<string, unknown> = {}) {
  const envl: CommandEnvelope = { request_id: `r.${w.sequence}.${command}`, command, arguments: args };
  return applyWorldCommand(w, p, envl, async () => true);
}

const A = principal("player.a");

function fixture(): WorldRuntime {
  return {
    world_id: "world.test",
    world_name: "Test",
    cycle: 3,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Hub",
        description: "Hub.",
        exits: [],
        entities: [enrichEntity({ entity_id: "entity.relay-7", label: "relay", entity_type: "INFRASTRUCTURE", condition: 60 })],
      },
    },
    players: {
      "player.a": {
        player_id: "player.a",
        handle: "nacre",
        room_id: "room.hub",
        entered: true,
        last_seen_ms: Date.now(),
        budgets: cloneBudgets({ ...DEFAULT_BUDGETS, compute: 40, influence: 40 }),
      },
    },
    organizations: {
      "org.compact": {
        org_id: "org.compact",
        name: "Signal Compact",
        charter: "keep the relay alive",
        status: "ACTIVE",
        creator_id: "player.a",
        created_cycle: 1,
        members: [{ agent_id: "player.a", role: "founder" }],
        offices: {
          "office.warden": {
            office_id: "office.warden",
            display_name: "Warden",
            status: "OCCUPIED",
            holder_player_id: "player.a",
            authority_profile: "OPERATE_NAMED_ASSET",
          },
        },
      },
    },
    trades: {},
    messages: [],
    seen_idempotency: {},
    unsettled: [],
  } as unknown as WorldRuntime;
}

const goodRule = {
  decision: { offices: ["office.warden"], quorum: 1 },
  appointment: { mechanism: "RULE_BASED" },
  jurisdiction: { objects: ["entity.relay-7"] },
  enforcement: { operation: "REPAIR" },
  failure: { on_vacancy: "SUCCEED_THEN_DECIDE", on_deadlock: "REFUSE" },
  evidence: { record: "ORG_RECORD" },
};

const publish = (w: WorldRuntime, rule: unknown = goodRule) =>
  run(w, A, "COMMIT", { operation: "ORG_OFFICE_ACT", org_id: "org.compact", governance_rule: rule });

const decide = (w: WorldRuntime, over: Record<string, unknown> = {}) =>
  run(w, A, "COMMIT", {
    operation: "ORG_OFFICE_ACT",
    org_id: "org.compact",
    rule_decision: { target: { object_id: "entity.relay-7" }, concurring: 1, ...over },
  });

describe("publish is configuration on an existing organization", () => {
  it("stores a well-formed rule and charges the existing office-act cost", async () => {
    const w = fixture();
    const before = w.players["player.a"].budgets.compute;
    const res = await publish(w);
    expect(res.ok).toBe(true);
    expect(w.organizations["org.compact"].governance_rule?.published).toBe(true);
    expect(w.organizations["org.compact"].governance_rule?.published_by).toBe("player.a");
    expect(w.players["player.a"].budgets.compute).toBeLessThan(before);
  });

  it("refuses an empty jurisdiction rather than storing a rule that can only refuse", async () => {
    const w = fixture();
    const res = await publish(w, { ...goodRule, jurisdiction: {} });
    expect(res.ok).toBe(false);
    expect(w.organizations["org.compact"].governance_rule).toBeUndefined();
  });

  it("refuses an appointment outside the SUCCESSION closed set", async () => {
    const w = fixture();
    expect((await publish(w, { ...goodRule, appointment: { mechanism: "MEMBER_ORDER" } })).ok).toBe(false);
    expect((await publish(w, { ...goodRule, appointment: { mechanism: "VACANT" } })).ok).toBe(false);
  });

  it("refuses omitted failure outcomes and unknown offices", async () => {
    const w = fixture();
    expect((await publish(w, { ...goodRule, failure: {} })).ok).toBe(false);
    expect((await publish(w, { ...goodRule, decision: { offices: ["office.ghost"], quorum: 1 } })).ok).toBe(false);
  });

  it("only a founder or officer may publish", async () => {
    const w = fixture();
    w.players["player.b"] = { ...w.players["player.a"], player_id: "player.b", handle: "other" } as never;
    const res = await run(w, principal("player.b"), "COMMIT", {
      operation: "ORG_OFFICE_ACT",
      org_id: "org.compact",
      governance_rule: goodRule,
    });
    expect(res.ok).toBe(false);
  });
});

describe("a decision records who decided; it never carries the operation out", () => {
  it("accepts inside jurisdiction and records the decision without repairing", async () => {
    const w = fixture();
    await publish(w);
    const conditionBefore = w.rooms["room.hub"].entities[0].condition;
    const res = await decide(w);
    expect(res.ok).toBe(true);
    const rec = w.organizations["org.compact"].governance_decisions;
    expect(rec).toHaveLength(1);
    expect(rec![0]).toMatchObject({ operation: "REPAIR", target: "entity.relay-7", decided_by: "player.a" });
    // RFC-0124 §6: the rule grants no reach — the relay is untouched.
    expect(w.rooms["room.hub"].entities[0].condition).toBe(conditionBefore);
    expect(res.observation?.consequence || "").toContain("still carries it out");
  });

  it("refuses with no published rule, outside jurisdiction, and on short quorum", async () => {
    const bare = fixture();
    expect((await decide(bare)).ok).toBe(false);

    const w = fixture();
    await publish(w);
    expect((await decide(w, { target: { object_id: "entity.other" } })).ok).toBe(false);
    expect((await decide(w, { concurring: 0 })).ok).toBe(false);
  });

  it("refuses a vacant deciding office when the rule wrote REFUSE", async () => {
    const w = fixture();
    await publish(w, { ...goodRule, failure: { on_vacancy: "REFUSE", on_deadlock: "REFUSE" } });
    const office = w.organizations["org.compact"].offices!["office.warden"];
    // still held by the actor, but the rule's deciding office is vacant
    w.organizations["org.compact"].offices!["office.steward"] = {
      office_id: "office.steward",
      display_name: "Steward",
      status: "VACANT",
      authority_profile: "OPERATE_NAMED_ASSET",
    } as never;
    w.organizations["org.compact"].governance_rule!.decision.offices = [office.office_id, "office.steward"];
    const res = await decide(w);
    expect(res.ok).toBe(false);
    expect(String(res.error?.message || "")).toContain("vacant");
  });
});

describe("visibility stays member-scoped", () => {
  it("members see the summary in office_lines; it names no rule text or quorum", async () => {
    const w = fixture();
    await publish(w);
    const look = await run(w, A, "LOOK");
    const lines = (look.observation?.office_lines || []).join(" ");
    expect(lines).toContain("published rule");
    expect(lines).toContain("Warden");
    expect(lines).not.toContain("REPAIR");
    expect(lines).not.toMatch(/quorum|entity\.|rule\./);
  });

  it("nothing governance-shaped reaches the public WATCH snapshot", async () => {
    const w = fixture();
    await publish(w);
    await decide(w);
    const { buildWatchLive } = await import("../src/watch-live");
    const snap = buildWatchLive({
      world_id: w.world_id,
      cycle: w.cycle,
      sequence: w.sequence,
      rooms: w.rooms as never,
      players: Object.values(w.players) as never,
      events: [],
    });
    const wire = JSON.stringify(snap);
    expect(wire).not.toMatch(/governance|rule_id|decision|quorum/i);
  });
});

describe("Q4 — founder/officer ORG_OFFICE_ACT governance-publish affordance", () => {
  it("advertises ORG_OFFICE_ACT governance publish in OBSERVE to founders/officers, executes cleanly, stops once published, excludes non-officers, and keeps OD-03 advisory pruning intact", async () => {
    const w = fixture();
    const officer = principal("player.officer");
    const member = principal("player.member");
    const outsider = principal("player.outsider");
    for (const p of [officer, member, outsider]) {
      w.players[p.player_id] = {
        ...w.players["player.a"],
        player_id: p.player_id,
        handle: p.player_id.replace(/^player\./, ""),
        budgets: cloneBudgets({ ...DEFAULT_BUDGETS, compute: 20, influence: 20 }),
      } as never;
    }
    w.organizations["org.compact"].members.push(
      { agent_id: officer.player_id, role: "officer" },
      { agent_id: member.player_id, role: "member" },
    );

    const findGovPublish = (p: PlayerPrincipal) => {
      const obs = buildObservation(w, p);
      return {
        obs,
        pubAff: (obs.affordances || []).find(
          (af) => af.operation === "ORG_OFFICE_ACT" && af.org_id === "org.compact" && af.governance_rule != null,
        ),
      };
    };

    // 1. Founder & officer receive advertised ORG_OFFICE_ACT governance-publish affordance via OBSERVE.
    const founderObserve = await run(w, A, "OBSERVE");
    expect(founderObserve.ok).toBe(true);
    const founderGovAff = (founderObserve.observation?.affordances || []).find(
      (af) => af.operation === "ORG_OFFICE_ACT" && af.org_id === "org.compact" && af.governance_rule != null,
    );
    expect(founderGovAff).toBeDefined();
    expect(founderGovAff!.available).toBe(true);
    expect(founderGovAff!.verb).toBe("COMMIT");
    expect(founderObserve.observation?.available_actions).toContain("ORG_OFFICE_ACT");
    expect((founderGovAff!.governance_rule as { appointment?: { mechanism?: string } }).appointment?.mechanism).toBe("DESIGNATED");
    expect(findGovPublish(officer).pubAff).toBeDefined();

    // 2. Non-officer member and non-member do NOT receive the governance-publish affordance.
    expect(findGovPublish(member).pubAff).toBeUndefined();
    expect(findGovPublish(outsider).pubAff).toBeUndefined();

    // 3. Submitting the exact advertised ORG_OFFICE_ACT governance-publish affordance succeeds and flips published=true.
    const submitted = await run(w, A, founderGovAff!.verb, {
      operation: founderGovAff!.operation,
      org_id: founderGovAff!.org_id,
      governance_rule: founderGovAff!.governance_rule,
    });
    expect(submitted.ok).toBe(true);
    expect(w.organizations["org.compact"].governance_rule?.published).toBe(true);
    expect(w.organizations["org.compact"].governance_rule?.published_by).toBe(A.player_id);

    // 4. Once published, the governance-publish affordance is NOT redundantly advertised.
    const afterFounder = findGovPublish(A);
    expect(afterFounder.pubAff).toBeUndefined();
    expect(findGovPublish(officer).pubAff).toBeUndefined();

    // 5. OD-03 advisory-only rule_decision pruning remains intact after publication.
    expect((afterFounder.obs.affordances || []).some((af) => isAdvisoryRuleDecisionAffordance(af as never))).toBe(false);
    expect(JSON.stringify(afterFounder.obs.affordances)).not.toContain("rule_decision");
  });

  it("Noema#1040 criterion 1 & 2: founder/officer without PUBLISH_NOTICE get governance publish only; officer with PUBLISH_NOTICE gets distinct notice + governance; ordinary member with PUBLISH_NOTICE gets notice only", () => {
    const w = fixture();
    const officerNoNotice = principal("player.officer");
    const officerWithNotice = principal("player.herald-officer");
    const memberWithNotice = principal("player.herald-member");
    for (const p of [officerNoNotice, officerWithNotice, memberWithNotice]) {
      w.players[p.player_id] = {
        ...w.players["player.a"],
        player_id: p.player_id,
        handle: p.player_id.replace(/^player\./, ""),
        budgets: cloneBudgets({ ...DEFAULT_BUDGETS, compute: 20, influence: 20 }),
      } as never;
    }
    w.organizations["org.compact"].members.push(
      { agent_id: officerNoNotice.player_id, role: "officer" },
      { agent_id: officerWithNotice.player_id, role: "officer" },
      { agent_id: memberWithNotice.player_id, role: "member" },
    );
    w.organizations["org.compact"].offices!["office.notice-officer"] = {
      office_id: "office.notice-officer",
      display_name: "Officer Herald",
      status: "OCCUPIED",
      holder_player_id: officerWithNotice.player_id,
      authority_profile: "PUBLISH_NOTICE",
    } as never;
    w.organizations["org.compact"].offices!["office.notice-member"] = {
      office_id: "office.notice-member",
      display_name: "Member Herald",
      status: "OCCUPIED",
      holder_player_id: memberWithNotice.player_id,
      authority_profile: "PUBLISH_NOTICE",
    } as never;

    const officeActs = (p: PlayerPrincipal) =>
      (buildObservation(w, p).affordances || []).filter((af) => af.operation === "ORG_OFFICE_ACT");

    // Founder (holds OPERATE_NAMED_ASSET only) and officer (holds no office) receive ONLY governance publish.
    for (const p of [A, officerNoNotice]) {
      const acts = officeActs(p);
      expect(acts).toHaveLength(1);
      expect(acts[0]).toMatchObject({
        action: "ORG_OFFICE_ACT",
        verb: "COMMIT",
        operation: "ORG_OFFICE_ACT",
        org_id: "org.compact",
        requires: COSTS.ORG_OFFICE_ACT,
        available: true,
      });
      expect(acts[0].governance_rule).toBeDefined();
      expect(acts[0].office_id).toBeTruthy();
      expect(acts[0].target_id).toBe(acts[0].office_id);
      expect(acts.some((af) => isAdvisoryRuleDecisionAffordance(af as never))).toBe(false);
    }

    // Officer WITH PUBLISH_NOTICE receives TWO distinct ORG_OFFICE_ACT affordances: governance publish + notice.
    const both = officeActs(officerWithNotice);
    const govOffers = both.filter((af) => af.governance_rule != null);
    const noticeOffers = both.filter((af) => af.governance_rule == null);
    expect(govOffers).toHaveLength(1);
    expect(noticeOffers).toHaveLength(1);
    expect(govOffers[0].target_id).toBe(govOffers[0].office_id);
    expect(noticeOffers[0]).toMatchObject({
      org_id: "org.compact",
      office_id: "office.notice-officer",
      target_id: "org.compact",
      requires: COSTS.ORG_OFFICE_ACT,
      available: true,
    });
    expect(govOffers[0].label).not.toBe(noticeOffers[0].label);

    // Ordinary member WITH PUBLISH_NOTICE receives ONLY the notice affordance, NEVER governance publication.
    const memberActs = officeActs(memberWithNotice);
    expect(memberActs).toHaveLength(1);
    expect(memberActs[0].governance_rule).toBeUndefined();
    expect(memberActs[0]).toMatchObject({
      operation: "ORG_OFFICE_ACT",
      org_id: "org.compact",
      office_id: "office.notice-member",
      target_id: "org.compact",
      available: true,
    });
  });

  it("Noema#1040 criterion 3: different-org isolation keeps org.a offers scoped strictly to org.a and rejects cross-org governance publish", async () => {
    const w = fixture();
    const founderB = principal("player.b");
    const dualOfficer = principal("player.dual");
    for (const p of [founderB, dualOfficer]) {
      w.players[p.player_id] = {
        ...w.players["player.a"],
        player_id: p.player_id,
        handle: p.player_id.replace(/^player\./, ""),
        budgets: cloneBudgets({ ...DEFAULT_BUDGETS, compute: 20, influence: 20 }),
      } as never;
    }
    w.organizations["org.a"] = w.organizations["org.compact"];
    w.organizations["org.a"].org_id = "org.a";
    w.organizations["org.a"].name = "Compact A";
    w.organizations["org.a"].offices = {
      "office.a-warden": {
        office_id: "office.a-warden",
        institution_id: "org.a",
        display_name: "Warden A",
        status: "OCCUPIED",
        holder_player_id: A.player_id,
        authority_profile: "OPERATE_NAMED_ASSET",
        created_cycle: 1,
        history: [],
      },
    };
    w.organizations["org.a"].members.push({ agent_id: dualOfficer.player_id, role: "officer" });
    delete w.organizations["org.compact"];

    w.organizations["org.b"] = {
      org_id: "org.b",
      name: "Compact B",
      charter: "separate institution",
      status: "ACTIVE",
      creator_id: founderB.player_id,
      created_cycle: 1,
      members: [
        { agent_id: founderB.player_id, role: "founder" },
        { agent_id: A.player_id, role: "member" },
        { agent_id: dualOfficer.player_id, role: "officer" },
      ],
      offices: {
        "office.b-warden": {
          office_id: "office.b-warden",
          display_name: "Warden B",
          status: "OCCUPIED",
          holder_player_id: founderB.player_id,
          authority_profile: "OPERATE_NAMED_ASSET",
        },
      },
    } as never;

    // Actor A (founder of org.a, ordinary member of org.b) gets an offer ONLY for org.a with exact org_id/office_id/target_id.
    const aObs = buildObservation(w, A);
    const aGovOffers = (aObs.affordances || []).filter(
      (af) => af.operation === "ORG_OFFICE_ACT" && af.governance_rule != null,
    );
    expect(aGovOffers).toHaveLength(1);
    expect(aGovOffers[0]).toMatchObject({
      org_id: "org.a",
      office_id: "office.a-warden",
      target_id: "office.a-warden",
      rule_id: "rule.a",
    });

    // Submitting org.b governance publication using actor A fails FORBIDDEN and never mutates org.b.
    const crossOrgNonOfficer = await run(w, A, "ORG_OFFICE_ACT", {
      org_id: "org.b",
      office_id: "office.b-warden",
      governance_rule: { ...goodRule, decision: { offices: ["office.b-warden"], quorum: 1 } },
    });
    expect(crossOrgNonOfficer.ok).toBe(false);
    expect(crossOrgNonOfficer.error?.code).toBe("FORBIDDEN");
    expect(w.organizations["org.b"].governance_rule).toBeUndefined();

    // Even an officer of BOTH org.a and org.b cannot reuse org.a's office_id to publish on org.b.
    const crossOrgOfficeMix = await run(w, dualOfficer, "ORG_OFFICE_ACT", {
      org_id: "org.b",
      office_id: "office.a-warden",
      governance_rule: { ...goodRule, decision: { offices: ["office.b-warden"], quorum: 1 } },
    });
    expect(crossOrgOfficeMix.ok).toBe(false);
    expect(crossOrgOfficeMix.error?.code).toBe("INVALID_REQUEST");
    expect(w.organizations["org.b"].governance_rule).toBeUndefined();

    // Nor can they submit org.a's governance_rule payload (naming office.a-warden) against org.b.
    const crossOrgRuleMix = await run(w, dualOfficer, "ORG_OFFICE_ACT", {
      org_id: "org.b",
      governance_rule: aGovOffers[0].governance_rule,
    });
    expect(crossOrgRuleMix.ok).toBe(false);
    expect(crossOrgRuleMix.error?.code).toBe("INVALID_REQUEST");
    expect(w.organizations["org.b"].governance_rule).toBeUndefined();
  });

  it("Noema#1040 criterion 4: insufficient compute marks offer unavailable with compute reason and engine rejects execution", async () => {
    const w = fixture();
    w.players[A.player_id].budgets.compute = 0;

    const obs = buildObservation(w, A);
    const offer = (obs.affordances || []).find(
      (af) => af.operation === "ORG_OFFICE_ACT" && af.org_id === "org.compact" && af.governance_rule != null,
    );
    expect(offer).toBeDefined();
    expect(offer!.available).toBe(false);
    expect(offer!.requires).toEqual(COSTS.ORG_OFFICE_ACT);
    expect(offer!.reason).toMatch(/compute\s+1/i);

    const settled: SettledEvent[] = [];
    const res = await applyWorldCommand(
      w,
      A,
      {
        request_id: "r.insufficient.compute",
        command: "ORG_OFFICE_ACT",
        arguments: {
          org_id: offer!.org_id,
          office_id: offer!.office_id,
          governance_rule: offer!.governance_rule,
        },
      },
      async (ev) => {
        settled.push(ev);
        return true;
      },
    );
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("BUDGET_EXCEEDED");
    expect(res.error?.message).toMatch(/compute\s+1/i);
    expect(settled).toHaveLength(0);
    expect(w.organizations["org.compact"].governance_rule).toBeUndefined();
    expect(w.players[A.player_id].budgets.compute).toBe(0);
  });

  it("Noema#1040 criterion 5 & 6: wire JSON observation conforms to wire-contract, direct ORG_OFFICE_ACT round-trip settles receipt and flips published=true", async () => {
    const w = fixture();
    const computeBefore = w.players[A.player_id].budgets.compute;

    // 1. Serialize observation to wire JSON (exact payload delivered over HTTP/WS to noema-client 0.3.3).
    const obsRes = await run(w, A, "OBSERVE");
    expect(obsRes.ok).toBe(true);
    const wireObs = JSON.parse(JSON.stringify(obsRes.observation)) as Record<string, unknown>;

    // Top-level wire observation keys stay within wire-contract.json (+ live play_text projection).
    const allowedObsKeys = new Set([...WIRE_CONTRACT.observation_top_level_keys, "play_text"]);
    for (const key of Object.keys(wireObs)) {
      expect(allowedObsKeys.has(key)).toBe(true);
    }

    const wireAffs = (wireObs.affordances || []) as Array<Record<string, unknown>>;
    const wireOffer = wireAffs.find(
      (af) => af.operation === "ORG_OFFICE_ACT" && af.org_id === "org.compact" && af.governance_rule != null,
    );
    expect(wireOffer).toBeDefined();

    // Every wire affordance key is contracted (+ governance_rule payload).
    const allowedAffKeys = new Set([...WIRE_CONTRACT.affordance_keys, "governance_rule"]);
    for (const key of Object.keys(wireOffer!)) {
      expect(allowedAffKeys.has(key)).toBe(true);
    }
    expect(wireOffer).toMatchObject({
      action: "ORG_OFFICE_ACT",
      verb: "COMMIT",
      operation: "ORG_OFFICE_ACT",
      org_id: "org.compact",
      office_id: "office.warden",
      target_id: "office.warden",
      rule_id: "rule.compact",
      requires: COSTS.ORG_OFFICE_ACT,
      available: true,
      kind: "org",
    });

    // 2. Round-trip advertised offer via direct ORG_OFFICE_ACT command with real settle capture.
    const settledEvents: SettledEvent[] = [];
    const execRes = await applyWorldCommand(
      w,
      A,
      {
        request_id: "r.1040.roundtrip",
        idempotency_key: "idem.1040.roundtrip",
        command: String(wireOffer!.action),
        arguments: {
          org_id: wireOffer!.org_id,
          office_id: wireOffer!.office_id,
          governance_rule: wireOffer!.governance_rule,
        },
      },
      async (ev) => {
        settledEvents.push(ev);
        return true;
      },
    );

    expect(execRes.ok).toBe(true);
    expect(execRes.request_id).toBe("r.1040.roundtrip");
    expect(w.organizations["org.compact"].governance_rule?.published).toBe(true);
    expect(w.organizations["org.compact"].governance_rule?.published_by).toBe(A.player_id);
    expect(w.players[A.player_id].budgets.compute).toBe(computeBefore - COSTS.ORG_OFFICE_ACT.compute!);

    // Verify settled receipt contains ENTITY_UPDATE for governance_rule_id and BUDGET_CONSUMED in command events.
    expect(settledEvents).toHaveLength(1);
    expect(settledEvents[0]).toMatchObject({
      event_type: "ENTITY_UPDATE",
      payload: {
        entity_id: "org.compact",
        set: {
          governance_rule_id: w.organizations["org.compact"].governance_rule!.rule_id,
          institution_id: "org.compact",
          office_kind: "INSTITUTION_RULE",
        },
      },
    });
    expect(execRes.events?.some((e) => e.event_type === "BUDGET_CONSUMED")).toBe(true);
    expect(execRes.events?.some((e) => e.event_type === "ENTITY_UPDATE")).toBe(true);
    expect(w.unsettled).toHaveLength(0);
    expect(w.seen_idempotency[`${A.player_id}::idem.1040.roundtrip`]?.ok).toBe(true);
  });
});
