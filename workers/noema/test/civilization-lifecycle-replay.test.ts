import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { mintControllerToken } from "../src/auth";
import { harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function scene(pinned: boolean) {
  const h = harness();
  h.env.ADMIN_OPERATOR_TOKEN = "lifecycle-replay-local-operator";
  const admin = await mintAdminSession(h.env, h.env.ADMIN_OPERATOR_TOKEN);
  if (admin instanceof Response) throw new Error("operator auth failed");
  const agent = await h.agent();
  expect(await (await h.command(agent.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
  if (pinned) {
    const peer = await mintControllerToken(h.env, { handle: "Peer", controllerType: "agent", playerId: "player.replay-peer" });
    expect(await (await h.command(peer.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
    const pin = await h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName(WORLD)).fetch(new Request("https://do/admin-tempo", {
      method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
      body: JSON.stringify({ action: "pin", mode: "OBSERVED_LIVE", reason: "local replay qualification" }),
    }));
    expect(pin.status).toBe(200);
  }
  const lifecycle = (action: string) => h.hit("/v1/admin/lifecycle", { action, reason: "local replay qualification" }, admin.access_token);
  return { h, agent, lifecycle };
}

describe("lifecycle read replay at actual Gateway / DO", () => {
  for (const pinned of [false, true]) {
    for (const command of ["LOOK", "OBSERVE"]) {
      it(`replays INCIDENT ${command} without spending attention again (${pinned ? "pinned" : "unpinned"})`, async () => {
        const s = await scene(pinned);
        expect((await s.lifecycle("incident")).status).toBe(200);
        const identity = { request_id: "incident.read", idempotency_key: "incident.read.once" };
        const first = await (await s.h.command(s.agent.access_token, command, {}, identity)).json();
        expect(first).toMatchObject({ ok: true });
        const before = (await s.h.persistedWorld())!;
        const replay = await (await s.h.command(s.agent.access_token, command, {}, identity)).json();
        const after = (await s.h.persistedWorld())!;
        expect.soft(after.players[s.agent.player_id].budgets, "cached reads must not spend attention twice").toEqual(before.players[s.agent.player_id].budgets);
        expect.soft(replay, "identical read identity must retain the original response").toEqual(first);
        expect(after.cycle).toBe(before.cycle);
        expect(after.sequence).toBe(before.sequence);
        expect(after.player_tempo).toEqual(before.player_tempo);
      });
    }
  }

  for (const exit of ["close", "resume"]) {
    it(`preserves rearmed pending COLLECT across cached OBSERVE after ${exit}`, async () => {
      const s = await scene(true);
      const moveIdentity = { request_id: "held.move", idempotency_key: "held.move.once", client_action_sequence: 1 };
      expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, moveIdentity)).json()).toMatchObject({ ok: true });
      const held = (await s.h.persistedWorld())!;
      expect(held.player_tempo?.accepted).toHaveLength(1);
      expect((await s.lifecycle("incident")).status).toBe(200);
      const clock = vi.spyOn(Date, "now").mockReturnValue(held.player_tempo!.collect_deadline_ms! + 1);
      await s.h.runAlarm();
      const readIdentity = { request_id: "held.observe", idempotency_key: "held.observe.once" };
      const cached = await (await s.h.command(s.agent.access_token, "OBSERVE", {}, readIdentity)).json();
      expect(cached).toMatchObject({ ok: true });
      expect((await s.h.persistedWorld())!.player_tempo).toEqual(held.player_tempo);
      expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBeNull();
      expect((await s.lifecycle("close")).status).toBe(200);
      if (exit === "resume") {
        expect((await s.lifecycle("pause")).status).toBe(200);
        expect((await s.lifecycle("resume")).status).toBe(200);
      }
      const rearmed = s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at;
      expect(rearmed).toBe(Date.now() + 1);
      expect(await (await s.h.command(s.agent.access_token, "OBSERVE", {}, readIdentity)).json()).toEqual(cached);
      expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at, "cached OBSERVE must not delete the lifecycle exit alarm").toBe(rearmed);
      clock.mockReturnValue(rearmed! + 1);
      await s.h.runAlarm();
      const done = (await s.h.persistedWorld())!;
      expect(done.cycle).toBe(held.cycle + 1);
      expect(done.players[s.agent.player_id].room_id).toBe("room.b");
      expect(done.player_tempo?.accepted).toEqual([]);
      const completed = await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, moveIdentity)).json();
      expect(completed).toMatchObject({ ok: true });
      expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, moveIdentity)).json()).toEqual(completed);
      await s.h.runAlarm();
      expect((await s.h.persistedWorld())!.sequence).toBe(done.sequence);
      expect((await s.h.persistedWorld())!.cycle).toBe(done.cycle);
      clock.mockReturnValue(done.player_tempo!.presentation_not_before_ms! + 1);
      await s.h.runAlarm();
      const collect = (await s.h.persistedWorld())!;
      expect(collect.player_tempo?.phase).toBe("COLLECT");
      const conflict = await (await s.h.command(s.agent.access_token, "MOVE", { direction: "west" }, {
        request_id: "held.move.conflict", idempotency_key: "held.move.different", client_action_sequence: 1,
      })).json();
      expect(conflict).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
      const afterConflict = (await s.h.persistedWorld())!;
      expect(afterConflict.player_tempo).toEqual(collect.player_tempo);
      expect(afterConflict.players[s.agent.player_id].budgets).toEqual(collect.players[s.agent.player_id].budgets);
      expect(afterConflict.sequence).toBe(collect.sequence);
    });
  }
});
