import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { mintControllerToken } from "../src/auth";
import { harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function scene() {
  const h = harness();
  h.env.ADMIN_OPERATOR_TOKEN = "lifecycle-local-operator";
  const admin = await mintAdminSession(h.env, h.env.ADMIN_OPERATOR_TOKEN);
  if (admin instanceof Response) throw new Error("operator auth failed");
  const agent = await h.agent();
  const peer = await mintControllerToken(h.env, { handle: "Peer", controllerType: "agent", playerId: "player.lifecycle-peer" });
  for (const a of [agent, peer]) expect(await (await h.command(a.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
  const pin = await h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName(WORLD)).fetch(new Request("https://do/admin-tempo", {
    method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
    body: JSON.stringify({ action: "pin", mode: "OBSERVED_LIVE", reason: "local qualification" }),
  }));
  expect(pin.status).toBe(200);
  const envelope = { request_id: "lifecycle.move", idempotency_key: "lifecycle.move.once", client_action_sequence: 1 };
  expect(await (await h.command(agent.access_token, "MOVE", { direction: "east" }, envelope)).json()).toMatchObject({ ok: true });
  const held = (await h.persistedWorld())!;
  expect(held.player_tempo?.accepted).toHaveLength(1);
  const lifecycle = (action: string, token = admin.access_token) => h.hit("/v1/admin/lifecycle", { action, reason: "local qualification" }, token);
  const reopen = () => h.command(agent.access_token, "OBSERVE");
  return { h, agent, lifecycle, held, envelope, reopen };
}

describe("accepted lifecycle policy at Gateway / DO / alarm", () => {
  it("completes an already-admitted PAUSED action once, not before its deadline", async () => {
    const s = await scene();
    expect((await s.lifecycle("pause")).status).toBe(200);
    s.h.restart(); await s.reopen();
    const clock = vi.spyOn(Date, "now").mockReturnValue(s.held.player_tempo!.collect_deadline_ms! - 1);
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.player_tempo).toEqual(s.held.player_tempo);
    clock.mockReturnValue(s.held.player_tempo!.collect_deadline_ms! + 1);
    await s.h.runAlarm();
    const done = (await s.h.persistedWorld())!;
    expect(done.cycle).toBe(s.held.cycle + 1);
    expect(done.players[s.agent.player_id].room_id).toBe("room.b");
    expect(done.player_tempo?.accepted).toEqual([]);
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.sequence).toBe(done.sequence);
    expect((await s.lifecycle("resume")).status).toBe(200);
    expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, s.envelope)).json()).toMatchObject({ ok: true });
    expect((await s.h.persistedWorld())!.sequence).toBe(done.sequence);
  });

  it("holds PRESENT through INCIDENT and rearms its lawful exit without manufacturing an empty cycle", async () => {
    const s = await scene();
    const clock = vi.spyOn(Date, "now").mockReturnValue(s.held.player_tempo!.collect_deadline_ms! + 1);
    await s.h.runAlarm();
    const present = (await s.h.persistedWorld())!;
    expect(present.player_tempo?.phase).toBe("PRESENT");
    expect((await s.lifecycle("incident")).status).toBe(200);
    clock.mockReturnValue(present.player_tempo!.presentation_not_before_ms! + 1);
    s.h.restart(); await s.reopen(); await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.player_tempo).toEqual(present.player_tempo);
    expect((await s.lifecycle("close")).status).toBe(200);
    expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBe(Date.now() + 1);
    await s.h.runAlarm();
    const collect = (await s.h.persistedWorld())!;
    expect(collect.player_tempo?.phase).toBe("COLLECT");
    expect(collect.cycle).toBe(present.cycle);
    clock.mockReturnValue(collect.player_tempo!.collect_deadline_ms! + 1);
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.cycle).toBe(present.cycle);
    expect((await s.h.persistedWorld())!.player_tempo?.accepted).toEqual([]);
  });

  it("fails closed on unavailable canonical authority without a settlement RPC and retains retry backoff", async () => {
    const s = await scene();
    expect((await s.lifecycle("pause")).status).toBe(200);
    s.h.env.SUPABASE_URL = "https://canonical-lifecycle.invalid";
    s.h.env.SUPABASE_SERVICE_ROLE_KEY = "local-fixture-only";
    const network = vi.fn(async (_input: RequestInfo | URL) => Response.json({ error: "unavailable" }, { status: 503 }));
    vi.stubGlobal("fetch", network);
    vi.spyOn(Date, "now").mockReturnValue(s.held.player_tempo!.collect_deadline_ms! + 1);
    await s.h.runAlarm();
    const after = (await s.h.persistedWorld())!;
    expect(after.cycle).toBe(s.held.cycle);
    expect(after.sequence).toBe(s.held.sequence);
    expect(after.player_tempo?.accepted).toEqual(s.held.player_tempo?.accepted);
    expect(after.players[s.agent.player_id].budgets).toEqual(s.held.players[s.agent.player_id].budgets);
    expect(network).toHaveBeenCalled();
    expect(network.mock.calls.every(([input]) => !String(input).includes("/rpc/"))).toBe(true);
    expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBeGreaterThan(Date.now());
    expect(await s.h.persistedMeta()).toMatchObject({ status: "PAUSED" });
  });

  it("holds generic INCIDENT pending identities without spinning and rearms only after authenticated close", async () => {
    const s = await scene();
    expect((await s.lifecycle("incident")).status).toBe(200);
    s.h.restart(); await s.reopen();
    vi.spyOn(Date, "now").mockReturnValue(s.held.player_tempo!.collect_deadline_ms! + 1);
    for (let i = 0; i < 4; i++) {
      await s.h.runAlarm();
      await s.reopen();
      const after = (await s.h.persistedWorld())!;
      expect(after.cycle, "generic INCIDENT has no qualified completion policy").toBe(s.held.cycle);
      expect(after.sequence).toBe(s.held.sequence);
      expect(after.player_tempo).toEqual(s.held.player_tempo);
      expect(after.players[s.agent.player_id].budgets).toEqual(s.held.players[s.agent.player_id].budgets);
      expect(after.players[s.agent.player_id].room_id).toBe("room.a");
      expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBeNull();
      s.h.restart(); await s.reopen();
    }
    expect((await s.lifecycle("close", s.agent.access_token)).status).toBe(403);
    expect((await s.lifecycle("resume")).status).toBe(409);
    expect((await s.lifecycle("close")).status).toBe(200);
    expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBe(Date.now() + 1);
    s.h.restart(); await s.reopen(); await s.h.runAlarm();
    const done = (await s.h.persistedWorld())!;
    expect(done.cycle).toBe(s.held.cycle + 1);
    expect(done.players[s.agent.player_id].room_id).toBe("room.b");
    expect(done.player_tempo?.accepted).toEqual([]);
    expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, s.envelope)).json()).toMatchObject({ ok: true });
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.sequence).toBe(done.sequence);
  });
});
