import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { WATCH_SUCCESSION_PULSE } from "../src/succession";
import { pinPlayerTempo } from "../src/player-tempo";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function scene(pinned = false) {
  const world = fixtureWorld();
  if (pinned) expect(pinPlayerTempo(world, { mode: "OBSERVED_LIVE", now: Date.now(), reason: "isolated qualification initial policy" }).ok).toBe(true);
  const h = harness(world);
  const founder = await h.agent();
  const holder = await mintControllerToken(h.env, { handle: "Custodian", controllerType: "agent", playerId: "player.custodian" });
  const successor = await mintControllerToken(h.env, { handle: "Successor", controllerType: "agent", playerId: "player.successor" });
  const outsider = await mintControllerToken(h.env, { handle: "Outsider", controllerType: "agent", playerId: "player.outsider" });
  let actionSequence = 0;
  const send = async (who: typeof founder, command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
    if (pinned) {
      const tempo = (await h.persistedWorld())?.player_tempo;
      if (tempo?.phase === "PRESENT") {
        vi.spyOn(Date, "now").mockReturnValue(tempo.presentation_not_before_ms! + 1);
        // A prior restart or initial budget seed may have evicted the isolate.
        const wake = await h.hit("/v1/watch/live");
        expect(wake.status).toBe(200);
        await h.runAlarm();
      }
    }
    const id = `institution.${++actionSequence}`;
    const envelope = { request_id: id, idempotency_key: id, ...(pinned ? { client_action_sequence: actionSequence } : {}), ...extra };
    let response = await h.command(who.access_token, command, args, envelope);
    expect(response.status).toBe(200);
    if (pinned) {
      const tempo = (await h.persistedWorld())?.player_tempo;
      if (tempo?.accepted.length) {
        vi.spyOn(Date, "now").mockReturnValue(tempo.collect_deadline_ms! + 1);
        await h.runAlarm();
        response = await h.command(who.access_token, command, args, envelope);
        expect(response.status).toBe(200);
      }
    }
    return response.json() as Promise<CommandResult>;
  };
  const ok = async (...args: Parameters<typeof send>) => {
    const result = await send(...args);
    expect(result.ok, JSON.stringify(result.error)).toBe(true);
    return result;
  };
  for (const who of [founder, holder, successor, outsider]) await ok(who, "ENTER_WORLD");
  // Explicit initial scenario resources only. No later seeding or mocked application outcomes.
  const initial = (await h.persistedWorld())!;
  for (const player of Object.values(initial.players)) player.budgets = { energy: 70, compute: 60, attention: 60, storage: 16, influence: 60 };
  await h.seedWorld(initial);
  const civic = async () => {
    const w = (await h.persistedWorld())!;
    return structuredClone({ sequence: w.sequence, cycle: w.cycle, organizations: w.organizations,
      agreements: w.agreements, players: Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, { budgets: p.budgets, room_id: p.room_id }])) });
  };
  const denied = async (who: typeof founder, command: string, args: Record<string, unknown>, code = "FORBIDDEN") => {
    const before = await civic();
    const result = await send(who, command, args);
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(result.events || []).toEqual([]);
    expect(await civic()).toEqual(before);
  };
  const createOffice = async () => {
    await ok(founder, "ORG_CREATE", { name: "Continuity Compact", charter: "Keep a lawful public office" });
    const orgId = Object.keys((await h.persistedWorld())!.organizations)[0];
    for (const member of [holder, successor]) await ok(founder, "ORG_MEMBER_ADD", { org_id: orgId, agent_id: member.player_id, role: "member" });
    await ok(founder, "ORG_OFFICE_CREATE", { org_id: orgId, display_name: "Custodian", authority_profile: "PUBLISH_NOTICE" });
    const officeId = Object.keys((await h.persistedWorld())!.organizations[orgId].offices!)[0];
    await ok(founder, "ORG_OFFICE_ASSIGN", { office_id: officeId, agent_id: holder.player_id });
    return { orgId, officeId };
  };
  const routed = () => expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  return { h, founder, holder, successor, outsider, send, ok, denied, createOffice, routed };
}

it("retains a vacant office across DO restoration without inventing a successor or authority", async () => {
  const s = await scene();
  const { orgId, officeId } = await s.createOffice();
  await s.denied(s.outsider, "ORG_OFFICE_VACATE", { office_id: officeId });
  await s.denied(s.holder, "ORG_SUCCESSION_DESIGNATE", { office_id: officeId, successors: [s.successor.player_id] });
  await s.denied(s.founder, "ORG_SUCCESSION_DESIGNATE", { office_id: officeId, successors: [s.outsider.player_id] });
  await s.ok(s.holder, "ORG_OFFICE_VACATE", { office_id: officeId });
  const vacant = (await s.h.persistedWorld())!;
  expect(vacant.organizations[orgId].offices![officeId]).toMatchObject({ office_id: officeId, status: "VACANT" });
  expect(vacant.organizations[orgId].offices![officeId].holder_player_id).toBeUndefined();
  expect(vacant.organizations[orgId].offices![officeId].history.map(row => row.kind)).toEqual(["ASSIGNED", "VACATED"]);
  expect(vacant.institution_pulses || []).not.toContain(WATCH_SUCCESSION_PULSE);
  s.h.restart();
  await s.ok(s.successor, "OBSERVE");
  expect((await s.h.persistedWorld())!.organizations).toEqual(vacant.organizations);
  await s.denied(s.successor, "ORG_OFFICE_ACT", { org_id: orgId, office_id: officeId, notice: "UNAUTHORIZED_NOTICE_SENTINEL" });
  s.routed();
});

it("restores designated succession on the same institution and office, refusing the former holder", async () => {
  const s = await scene();
  const { orgId, officeId } = await s.createOffice();
  await s.ok(s.founder, "ORG_SUCCESSION_DESIGNATE", { office_id: officeId, successors: [s.successor.player_id] });
  const before = (await s.h.persistedWorld())!.organizations[orgId];
  s.h.restart();
  const envelope = { request_id: "continuity.vacate", idempotency_key: "continuity.vacate.once" };
  const resigned = await s.ok(s.holder, "ORG_OFFICE_VACATE", { office_id: officeId }, envelope);
  const after = (await s.h.persistedWorld())!;
  const org = after.organizations[orgId];
  expect(Object.keys(org.offices!)).toEqual([officeId]);
  expect(org.offices![officeId]).toMatchObject({ office_id: officeId, status: "OCCUPIED", holder_player_id: s.successor.player_id });
  expect(org.offices![officeId].history.map(row => row.kind)).toEqual(["ASSIGNED", "VACATED", "ASSIGNED"]);
  expect(org.treasury).toEqual(before.treasury);
  expect(after.institution_pulses).toContain(WATCH_SUCCESSION_PULSE);
  s.h.restart();
  expect(await s.send(s.holder, "ORG_OFFICE_VACATE", { office_id: officeId }, envelope)).toEqual(resigned);
  expect((await s.h.persistedWorld())!.sequence).toBe(after.sequence);
  await s.denied(s.holder, "ORG_OFFICE_ACT", { org_id: orgId, office_id: officeId, notice: "FORMER_HOLDER_NOTICE_SENTINEL" });
  const notice = await s.ok(s.successor, "ORG_OFFICE_ACT", { org_id: orgId, office_id: officeId, notice: "The custodian office continues." });
  expect(notice.events?.map(e => e.event_type)).toContain("ENTITY_UPDATE");
  const view = await s.ok(s.successor, "OBSERVE");
  expect(view.observation?.office_lines?.join(" ")).toMatch(/Successor/);
  const watch = await s.h.hit("/v1/watch/live");
  expect(watch.status).toBe(200);
  const wire = JSON.stringify(await watch.json());
  expect(wire).toContain(WATCH_SUCCESSION_PULSE);
  for (const privateField of ["PRIVATE_ROOM_SENTINEL", "controller_id", "access_token", "FORMER_HOLDER_NOTICE_SENTINEL"]) expect(wire).not.toContain(privateField);
  s.routed();
});

it("skips a designated member who lawfully leaves before the vacancy is resolved", async () => {
  const s = await scene();
  const { orgId, officeId } = await s.createOffice();
  await s.ok(s.founder, "ORG_MEMBER_ADD", { org_id: orgId, agent_id: s.outsider.player_id, role: "member" });
  await s.ok(s.founder, "ORG_SUCCESSION_DESIGNATE", { office_id: officeId, successors: [s.outsider.player_id, s.successor.player_id] });
  await s.ok(s.outsider, "ORG_MEMBER_REMOVE", { org_id: orgId, agent_id: s.outsider.player_id });
  s.h.restart();
  await s.ok(s.holder, "ORG_OFFICE_VACATE", { office_id: officeId });
  const org = (await s.h.persistedWorld())!.organizations[orgId];
  expect(org.offices![officeId]).toMatchObject({ status: "OCCUPIED", holder_player_id: s.successor.player_id });
  expect(org.offices![officeId].history.map(row => row.kind)).toEqual(["ASSIGNED", "VACATED", "ASSIGNED"]);
  await s.denied(s.outsider, "ORG_OFFICE_ACT", { org_id: orgId, office_id: officeId, notice: "DEPARTED_MEMBER_NOTICE_SENTINEL" });
  s.h.restart();
  await s.ok(s.successor, "OBSERVE");
  expect((await s.h.persistedWorld())!.organizations[orgId].offices![officeId]).toEqual(org.offices![officeId]);
  s.routed();
});

it("allows only the offerer to withdraw an unaccepted agreement, without inventing an active breach", async () => {
  const s = await scene();
  await s.ok(s.founder, "AGREEMENT_FORM", { agreement_type: "ACCESS", party_ids: [s.holder.player_id] });
  const offer = Object.values((await s.h.persistedWorld())!.agreements!)[0];
  expect(offer.status).toBe("OFFERED");
  await s.denied(s.holder, "AGREEMENT_TERMINATE", { agreement_id: offer.agreement_id, reason: "MUTUAL" });
  s.h.restart();
  const withdrawn = await s.ok(s.founder, "AGREEMENT_TERMINATE", { agreement_id: offer.agreement_id, reason: "MUTUAL" });
  expect(withdrawn.events?.some(e => e.event_type === "AGREEMENT_BROKEN")).not.toBe(true);
  expect((await s.h.persistedWorld())!.agreements![offer.agreement_id]).toBeUndefined();
  s.h.restart();
  await s.ok(s.holder, "OBSERVE");
  expect((await s.h.persistedWorld())!.agreements![offer.agreement_id]).toBeUndefined();
  await s.denied(s.founder, "AGREEMENT_TERMINATE", { agreement_id: offer.agreement_id, reason: "MUTUAL" }, "NOT_FOUND");
  s.routed();
});

it("persists reciprocal agreement acceptance and terminal party-only termination without duplicate settlement", async () => {
  const s = await scene();
  await s.ok(s.founder, "AGREEMENT_FORM", { agreement_type: "TRADE", party_ids: [s.holder.player_id] });
  const offered = Object.values((await s.h.persistedWorld())!.agreements!)[0];
  expect(offered.status).toBe("OFFERED");
  await s.denied(s.holder, "AGREEMENT_TERMINATE", { agreement_id: offered.agreement_id, reason: "MUTUAL" });
  s.h.restart();
  const accepted = await s.ok(s.holder, "AGREEMENT_FORM", { agreement_type: "TRADE", party_ids: [s.founder.player_id] });
  expect(accepted.events?.filter(e => e.event_type === "AGREEMENT_FORMED")).toHaveLength(1);
  expect((await s.h.persistedWorld())!.agreements![offered.agreement_id]).toMatchObject({ status: "ACTIVE", party_ids: [s.founder.player_id, s.holder.player_id].sort() });
  const activeView = await s.ok(s.holder, "OBSERVE");
  expect(activeView.observation?.affordances).toEqual(expect.arrayContaining([expect.objectContaining({ operation: "AGREEMENT_TERMINATE", agreement_id: offered.agreement_id })]));
  await s.denied(s.outsider, "AGREEMENT_TERMINATE", { agreement_id: offered.agreement_id, reason: "MUTUAL" });
  await s.denied(s.founder, "AGREEMENT_FORM", { agreement_type: "TRADE", party_ids: [s.holder.player_id] });
  const envelope = { request_id: "continuity.end", idempotency_key: "continuity.end.once" };
  const ended = await s.ok(s.founder, "AGREEMENT_TERMINATE", { agreement_id: offered.agreement_id, reason: "MUTUAL" }, envelope);
  expect(ended.events?.filter(e => e.event_type === "AGREEMENT_BROKEN")).toEqual([expect.objectContaining({ payload: expect.objectContaining({ agreement_id: offered.agreement_id, breach_type: "EXPLICIT_TERMINATION", release_commitments: true }) })]);
  const terminal = (await s.h.persistedWorld())!;
  expect(terminal.agreements![offered.agreement_id].status).toBe("BROKEN");
  s.h.restart();
  expect(await s.send(s.founder, "AGREEMENT_TERMINATE", { agreement_id: offered.agreement_id, reason: "MUTUAL" }, envelope)).toEqual(ended);
  expect((await s.h.persistedWorld())!.sequence).toBe(terminal.sequence);
  await s.denied(s.holder, "AGREEMENT_TERMINATE", { agreement_id: offered.agreement_id, reason: "MUTUAL" });
  const endedView = await s.ok(s.holder, "OBSERVE");
  expect(endedView.observation?.affordances?.some(a => a.operation === "AGREEMENT_TERMINATE" && a.agreement_id === offered.agreement_id)).toBe(false);
  s.routed();
});

it("evaluates a real accepted resource commitment only after its deadline and restores its breach", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_796_054_400_000);
  const s = await scene(true);
  await s.ok(s.founder, "AGREEMENT_FORM", { agreement_type: "RESOURCE_COMMITMENT", party_ids: [s.holder.player_id] });
  await s.ok(s.holder, "AGREEMENT_FORM", { agreement_type: "RESOURCE_COMMITMENT", party_ids: [s.founder.player_id] });
  const agreement = Object.values((await s.h.persistedWorld())!.agreements!)[0];
  const term = agreement.terms!.machine.resource_commitments![0];
  expect(term).toMatchObject({ from_id: s.founder.player_id, to_id: s.holder.player_id, resource: "energy", amount: 1 });
  // Actual accepted WAIT slots resolve through the DO alarm and pinned OBSERVED_LIVE policy.
  // Only the input wall clock advances. No cycle/status edits or injected agreement records.
  let w = (await s.h.persistedWorld())!;
  let sawDueCycle = false;
  for (let guard = 0; w.cycle <= term.by_cycle && guard < 12; guard++) {
    if (w.cycle === term.by_cycle) sawDueCycle = true;
    expect(w.agreements![agreement.agreement_id].status).toBe("ACTIVE");
    await s.ok(s.founder, "WAIT");
    w = (await s.h.persistedWorld())!;
  }
  expect(sawDueCycle).toBe(true);
  expect(w.cycle).toBe(term.by_cycle + 1);
  expect(w.agreements![agreement.agreement_id].status).toBe("BROKEN");
  // The alarm settles its batch and clears unsettled, which is not an audit log.
  expect(w.unsettled).toEqual([]);
  const ended = structuredClone(w.agreements![agreement.agreement_id]);
  s.h.restart();
  await s.ok(s.holder, "OBSERVE");
  await s.ok(s.founder, "WAIT");
  const restored = (await s.h.persistedWorld())!;
  expect(restored.agreements![agreement.agreement_id]).toEqual(ended);
  expect(restored.unsettled).toEqual([]);
  s.routed();
});
