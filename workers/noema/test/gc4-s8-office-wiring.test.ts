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
  it("does not advertise an unversioned governance publication on OBSERVE", async () => {
    const w = fixture();
    const observation = (await run(w, A, "OBSERVE")).observation!;
    expect(observation.affordances?.some((aff) => "governance_rule" in aff)).toBe(false);
    expect(observation.available_actions).not.toContain("ORG_OFFICE_ACT");

    // Existing notice offer and structured publication remain independent.
    w.organizations["org.compact"].offices!["office.warden"].authority_profile = "PUBLISH_NOTICE";
    const notice = buildObservation(w, A).affordances?.filter((aff) => aff.action === "ORG_OFFICE_ACT");
    expect(notice).toEqual([expect.objectContaining({ cmd: expect.stringMatching(/^notice /) })]);
    expect((await publish(w)).ok).toBe(true);
  });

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

describe("structured publication and stable observation wire", () => {
  it("rejects cross-organization structured publication without changing either rule", async () => {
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
      governance_rule: { ...goodRule, decision: { offices: ["office.a-warden"], quorum: 1 } },
    });
    expect(crossOrgRuleMix.ok).toBe(false);
    expect(crossOrgRuleMix.error?.code).toBe("INVALID_REQUEST");
    expect(w.organizations["org.b"].governance_rule).toBeUndefined();
  });

  it("rejects structured publication without compute or settlement", async () => {
    const w = fixture();
    w.players[A.player_id].budgets.compute = 0;

    const settled: SettledEvent[] = [];
    const res = await applyWorldCommand(
      w,
      A,
      {
        request_id: "r.insufficient.compute",
        command: "ORG_OFFICE_ACT",
        arguments: {
          org_id: "org.compact",
          office_id: "office.warden",
          governance_rule: goodRule,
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

  it("keeps existing observation keys and settles explicit publication", async () => {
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
    const allowedAffKeys = new Set(WIRE_CONTRACT.affordance_keys);
    for (const row of wireAffs) {
      expect(Object.keys(row).filter((key) => !allowedAffKeys.has(key))).toEqual([]);
      expect(row).not.toHaveProperty("governance_rule");
      expect(isAdvisoryRuleDecisionAffordance(row as never)).toBe(false);
    }

    const settledEvents: SettledEvent[] = [];
    const execRes = await applyWorldCommand(
      w,
      A,
      {
        request_id: "r.1040.roundtrip",
        idempotency_key: "idem.1040.roundtrip",
        command: "ORG_OFFICE_ACT",
        arguments: {
          org_id: "org.compact",
          office_id: "office.warden",
          governance_rule: goodRule,
        },
      },
      async (ev) => {
        settledEvents.push(ev);
        return true;
      },
    );

    expect(execRes.ok).toBe(true);
    expect(execRes.settled).toBe(true);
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

  it("propagates settlement status on ORG_OFFICE_ACT governance decision, concurrence, and notice", async () => {
    const w = fixture();
    w.organizations["org.compact"].offices!["office.herald"] = {
      office_id: "office.herald",
      institution_id: "org.compact",
      display_name: "Herald",
      status: "OCCUPIED",
      holder_player_id: "player.a",
      authority_profile: "PUBLISH_NOTICE",
      created_cycle: 1,
      history: [],
    };

    const pub = await publish(w, {
      ...goodRule,
      decision: { offices: ["office.warden", "office.herald"], quorum: 2 },
    });
    expect(pub.ok).toBe(true);
    expect(pub.settled).toBe(true);

    const concurred = await decide(w, { concur: true });
    expect(concurred.ok).toBe(true);
    expect(concurred.settled).toBe(true);

    const decided = await decide(w, { concurring: 2 });
    expect(decided.ok).toBe(true);
    expect(decided.settled).toBe(true);

    const notice = await run(w, A, "ORG_OFFICE_ACT", {
      org_id: "org.compact",
      office_id: "office.herald",
      notice: "Relay maintenance scheduled.",
    });
    expect(notice.ok).toBe(true);
    expect(notice.settled).toBe(true);

    const unsettledNotice = await applyWorldCommand(
      w,
      A,
      {
        request_id: "r.notice.unsettled",
        idempotency_key: "i.notice.unsettled",
        command: "ORG_OFFICE_ACT",
        arguments: {
          org_id: "org.compact",
          office_id: "office.herald",
          notice: "Unsettled notice.",
        },
      },
      async () => false,
    );
    expect(unsettledNotice.ok).toBe(true);
    expect(unsettledNotice.settled).toBe(false);
    expect(w.unsettled.length).toBeGreaterThan(0);
  });
});
