// Accepted read/lifecycle conformance only. Complete original six-case proposal is preserved
// byte-for-byte in proposals/civilization-lifecycle-hold.ts.fixture. Policy decision: Noema#1010.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import { harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function scene() {
  const h = harness();
  h.env.ADMIN_OPERATOR_TOKEN = "quiet-local-operator-fixture";
  const session = await mintAdminSession(h.env, h.env.ADMIN_OPERATOR_TOKEN);
  if (session instanceof Response) throw new Error("local operator authentication failed");
  const agent = await h.agent();
  expect(await (await h.command(agent.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
  const observe = async () => {
    const res = await h.command(agent.access_token, "OBSERVE", { observation_schema: "noema.hosted-observation/1" });
    expect(res.status).toBe(200);
    const result = await res.json() as CommandResult;
    expect(result).toMatchObject({ ok: true, observation: { world_id: WORLD, player_id: agent.player_id,
      controller_id: agent.controller_id, genesis_id: "genesis.test.transport" } });
    expect(result.events || []).toEqual([]);
    return result;
  };
  const lifecycle = (action: string, token = session.access_token) => h.hit("/v1/admin/lifecycle", { action, reason: "isolated quiet qualification" }, token);
  const status = async (expected: string) => {
    const res = await h.hit("/v1/admin/overview", undefined, session.access_token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ world: { meta: { status: expected } } });
    expect(await h.persistedMeta()).toMatchObject({ status: expected });
  };
  const reads = async (count: number) => {
    const before = (await h.persistedWorld())!;
    for (let i = 0; i < count; i++) {
      const result = await observe();
      expect(result.observation).toMatchObject({ cycle: before.cycle, sequence: before.sequence });
      const watch = await h.hit("/v1/watch/live");
      expect(watch.status).toBe(200);
      const wire = JSON.stringify(await watch.json());
      for (const privateField of ["PRIVATE_ROOM_SENTINEL", "controller_id", "access_token", "material_lots", "seen_idempotency", "pending_clarify", "quiet.held.move", "overdue.move"]) {
        expect(wire).not.toContain(privateField);
      }
    }
    const after = (await h.persistedWorld())!;
    expect(after.cycle).toBe(before.cycle);
    expect(after.sequence).toBe(before.sequence);
    expect(after.messages).toEqual(before.messages);
    expect(after.unsettled).toEqual(before.unsettled);
    // Read response replay entries may be cached. They are not committed Player actions.
    for (const [key, result] of Object.entries(before.seen_idempotency)) expect(after.seen_idempotency[key]).toEqual(result);
    for (const [key, result] of Object.entries(after.seen_idempotency)) {
      if (!(key in before.seen_idempotency)) {
        expect(result.events || []).toEqual([]);
        expect(result.observation?.sequence).toBe(before.sequence);
      }
    }
    expect(after.player_tempo).toEqual(before.player_tempo);
    expect(Object.keys(after.players)).toEqual(Object.keys(before.players));
    for (const id of Object.keys(before.players)) {
      expect(after.players[id].budgets).toEqual(before.players[id].budgets);
      expect(after.players[id].room_id).toBe(before.players[id].room_id);
      expect(after.players[id].pending_clarify).toEqual(before.players[id].pending_clarify);
    }
  };
  return { h, agent, observe, lifecycle, status, reads, session };
}

describe("civilization quiet and operator incident actual-interface campaigns", () => {
  it("performs 32 authenticated observations and public WATCH polls without manufacturing actions or economics", async () => {
    const s = await scene();
    await s.reads(16);
    s.h.restart();
    await s.reads(16);
    await s.status("ACTIVE");
    expect(s.h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  });

  it("retains PAUSED and INCIDENT across restart, reads safely, and resumes through operator lifecycle only", async () => {
    const s = await scene();
    expect((await s.lifecycle("pause", s.agent.access_token)).status).toBe(403);
    for (const [action, expected, exit] of [["pause", "PAUSED", "resume"], ["incident", "INCIDENT", "close"]] as const) {
      const before = (await s.h.persistedWorld())!;
      expect(await (await s.lifecycle(action)).json()).toMatchObject({ ok: true, status: expected });
      s.h.restart();
      await s.status(expected);
      await s.reads(8);
      const denied = await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" })).json() as CommandResult;
      expect(denied.ok).toBe(false);
      expect(denied.events || []).toEqual([]);
      expect((await s.h.persistedWorld())!.players[s.agent.player_id].room_id).toBe(before.players[s.agent.player_id].room_id);
      expect((await s.h.persistedWorld())!.players[s.agent.player_id].budgets).toEqual(before.players[s.agent.player_id].budgets);
      expect(await (await s.lifecycle(exit)).json()).toMatchObject({ ok: true, status: "ACTIVE" });
      s.h.restart();
      await s.status("ACTIVE");
      await s.reads(4);
      expect((await s.h.persistedWorld())!.sequence).toBe(before.sequence);
    }
    expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" })).json()).toMatchObject({ ok: true });
    expect((await s.h.persistedWorld())!.players[s.agent.player_id].room_id).toBe("room.b");
  });

  it("reports unavailable cold reads without treating a failed canonical read as successful recovery", async () => {
    const s = await scene();
    expect((await s.lifecycle("incident")).status).toBe(200);
    const before = (await s.h.persistedWorld())!;
    s.h.env.SUPABASE_URL = "https://canonical-read.invalid";
    s.h.env.SUPABASE_SERVICE_ROLE_KEY = "local-read-failure-fixture";
    const network = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({ error: "isolated unavailable backend" }, { status: 503 }));
    vi.stubGlobal("fetch", network);
    s.h.restart();
    const observe = await s.h.command(s.agent.access_token, "OBSERVE", { observation_schema: "noema.hosted-observation/1" });
    // A retained DO snapshot is readable independently of canonical availability.
    expect(await observe.json()).toMatchObject({ ok: true, observation: { sequence: before.sequence, cycle: before.cycle } });
    const recovered = await s.lifecycle("recover");
    expect(recovered.status).toBeGreaterThanOrEqual(400);
    expect(await recovered.json()).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
    expect(await s.h.persistedMeta()).toMatchObject({ status: "INCIDENT" });
    const after = (await s.h.persistedWorld())!;
    expect(after.sequence).toBe(before.sequence);
    expect(after.cycle).toBe(before.cycle);
    expect(after.players[s.agent.player_id].budgets).toEqual(before.players[s.agent.player_id].budgets);
    expect(network).toHaveBeenCalled();
    expect(network.mock.calls.every(call => !String(call[0]).includes("/rpc/"))).toBe(true);
  });

  it("holds a real accepted command identity during paused and incident reads and settles it once after lawful resume", async () => {
    const s = await scene();
    const quietPeer = await mintControllerToken(s.h.env, { handle: "Quiet peer", controllerType: "agent", playerId: "player.quiet-peer" });
    expect(await (await s.h.command(quietPeer.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
    // Existing internal operator/test interface, not a Player command or synthetic transition.
    const pin = await s.h.env.WORLD_DO.get(s.h.env.WORLD_DO.idFromName(WORLD)).fetch(new Request("https://do/admin-tempo", {
      method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
      body: JSON.stringify({ action: "pin", mode: "OBSERVED_LIVE", reason: "isolated initial policy" }),
    }));
    expect(pin.status).toBe(200);
    const envelope = { request_id: "quiet.held.move", idempotency_key: "quiet.held.move.once", client_action_sequence: 1 };
    const accepted = await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, envelope)).json() as CommandResult;
    expect(accepted.ok).toBe(true);
    const held = (await s.h.persistedWorld())!;
    expect(held.player_tempo?.accepted).toHaveLength(1);
    expect(held.player_tempo?.accepted[0]).toMatchObject({ player_id: s.agent.player_id, idempotency_key: envelope.idempotency_key,
      client_action_sequence: 1, envelope: { request_id: envelope.request_id } });
    for (const [action, expected, exit] of [["pause", "PAUSED", "resume"], ["incident", "INCIDENT", "close"]] as const) {
      expect((await s.lifecycle(action)).status).toBe(200);
      s.h.restart();
      await s.status(expected);
      await s.reads(8);
      expect((await s.h.persistedWorld())!.player_tempo?.accepted).toEqual(held.player_tempo!.accepted);
      expect((await s.lifecycle(exit)).status).toBe(200);
    }
    vi.spyOn(Date, "now").mockReturnValue(held.player_tempo!.collect_deadline_ms! + 1);
    // Past the deadline this read is the triggering command for overdue resolution (#988):
    // it carries exactly the held batch's events so they settle canonically. Paused and
    // incident reads above still carry none.
    const trigger = await s.h.command(s.agent.access_token, "OBSERVE", { observation_schema: "noema.hosted-observation/1" });
    expect(trigger.status).toBe(200);
    const triggered = await trigger.json() as CommandResult;
    expect(triggered).toMatchObject({ ok: true, observation: { world_id: WORLD, player_id: s.agent.player_id } });
    expect(triggered.events).toHaveLength(1);
    expect(triggered.events![0]).toMatchObject({ event_type: "MOVE",
      payload: { player_id: s.agent.player_id, from: "room.a", to: "room.b", direction: "east" } });
    await s.h.runAlarm();
    const settled = (await s.h.persistedWorld())!;
    expect(settled.players[s.agent.player_id].room_id).toBe("room.b");
    expect(settled.cycle).toBe(held.cycle + 1);
    expect(settled.player_tempo?.accepted).toEqual([]);
    const replay = await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, envelope)).json() as CommandResult;
    expect(replay.ok).toBe(true);
    expect((await s.h.persistedWorld())!.sequence).toBe(settled.sequence);
    expect((await s.h.persistedWorld())!.players[s.agent.player_id].budgets).toEqual(settled.players[s.agent.player_id].budgets);
  });
});
