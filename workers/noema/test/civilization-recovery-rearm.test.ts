import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { mintControllerToken } from "../src/auth";
import type { AdoptLiveHeadInput } from "../src/incident-recover";
import type { WorldHead } from "../src/settle";
import { harness, WORLD } from "./agent-http-do-fixture";

const canonical = vi.hoisted(() => ({ getHead: vi.fn(), adopt: vi.fn() }));
vi.mock("../src/settle", async importOriginal => ({
  ...await importOriginal<typeof import("../src/settle")>(),
  getWorldHead: (...args: unknown[]) => canonical.getHead(...args),
  commitAdoptedLiveHead: (...args: unknown[]) => canonical.adopt(...args),
}));
beforeEach(() => {
  canonical.getHead.mockReset(); canonical.adopt.mockReset();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function scene(completed = false) {
  const h = harness();
  h.env.ADMIN_OPERATOR_TOKEN = "recovery-rearm-local-operator";
  const admin = await mintAdminSession(h.env, h.env.ADMIN_OPERATOR_TOKEN);
  if (admin instanceof Response) throw new Error("operator auth failed");
  const agent = await h.agent();
  const peer = await mintControllerToken(h.env, { handle: "Peer", controllerType: "agent", playerId: "player.recovery-peer" });
  for (const a of [agent, peer]) expect(await (await h.command(a.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
  expect((await h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName(WORLD)).fetch(new Request("https://do/admin-tempo", {
    method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
    body: JSON.stringify({ action: "pin", mode: "OBSERVED_LIVE", reason: "local recovery qualification" }),
  }))).status).toBe(200);
  const identity = { request_id: "recovery.move", idempotency_key: "recovery.move.once", client_action_sequence: 1 };
  expect(await (await h.command(agent.access_token, "MOVE", { direction: "east" }, identity)).json()).toMatchObject({ ok: true });
  let held = (await h.persistedWorld())!;
  const clock = vi.spyOn(Date, "now").mockReturnValue(held.player_tempo!.collect_deadline_ms! + 1);
  if (completed) {
    await h.runAlarm(); held = (await h.persistedWorld())!;
    expect(held.player_tempo?.phase).toBe("PRESENT");
    clock.mockReturnValue(held.player_tempo!.presentation_not_before_ms! + 1);
  }
  const lifecycle = (action: string) => h.hit("/v1/admin/lifecycle", { action, reason: "local recovery qualification" }, admin.access_token);
  expect((await lifecycle("incident")).status).toBe(200);
  await h.runAlarm();
  expect(h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBeNull();
  expect((await h.persistedWorld())!.player_tempo).toEqual(held.player_tempo);
  return { h, agent, identity, held, clock, lifecycle };
}

function adoption(mode: "ok" | "failed" | "ambiguous") {
  let head: WorldHead | null = null;
  canonical.getHead.mockImplementation(async () => head);
  canonical.adopt.mockImplementation(async (_env: unknown, input: AdoptLiveHeadInput) => {
    if (mode === "failed") return { ok: false, code: "SETTLEMENT_UNCERTAIN" };
    if (mode === "ok") head = {
      world_id: WORLD, sequence: input.world.sequence, cycle: input.world.cycle,
      status: "ACTIVE", settlement_health: "HEALTHY", state_json: structuredClone(input.world),
      revision: 7, state_digest: "sha256:local-recovery-rearm",
    };
    return { ok: true, revision: 7, sequence: input.world.sequence, idempotent: false };
  });
}

describe("actual lifecycle recover rearms held work with canonical dependencies substituted", () => {
  for (const pause of [false, true]) it(`adopts overdue COLLECT unchanged and completes once${pause ? " while PAUSED" : ""}`, async () => {
    const s = await scene(); adoption("ok");
    const response = await s.lifecycle("recover");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, status: "ACTIVE", recover_mode: "adopt", head_present: true, revision: 7 });
    expect(canonical.adopt).toHaveBeenCalledTimes(1);
    expect(canonical.getHead).toHaveBeenCalledTimes(2);
    const recovered = (await s.h.persistedWorld())!;
    expect(recovered.player_tempo).toEqual(s.held.player_tempo);
    expect(recovered.seen_idempotency).toEqual(s.held.seen_idempotency);
    expect(recovered.players[s.agent.player_id]).toEqual(s.held.players[s.agent.player_id]);
    expect(recovered.sequence).toBe(s.held.sequence);
    expect(recovered.cycle).toBe(s.held.cycle);
    const wakeup = s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at;
    expect(wakeup, "successful recovery must wake the preserved overdue COLLECT").toBe(Date.now() + 1);
    if (pause) expect((await s.lifecycle("pause")).status).toBe(200);
    s.clock.mockReturnValue(wakeup! + 1);
    await s.h.runAlarm();
    const done = (await s.h.persistedWorld())!;
    expect(done.cycle).toBe(s.held.cycle + 1);
    expect(done.players[s.agent.player_id].room_id).toBe("room.b");
    expect(done.player_tempo?.accepted).toEqual([]);
    if (pause) {
      expect(await s.h.persistedMeta()).toMatchObject({ status: "PAUSED" });
      expect((await s.lifecycle("resume")).status).toBe(200);
    }
    const replay = await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, s.identity)).json();
    expect(replay).toMatchObject({ ok: true });
    expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, s.identity)).json()).toEqual(replay);
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.sequence).toBe(done.sequence);
    expect((await s.h.persistedWorld())!.cycle).toBe(done.cycle);
    if (pause) expect(await s.h.persistedMeta()).toMatchObject({ status: "ACTIVE" });
  });

  for (const mode of ["failed", "ambiguous"] as const) it(`${mode} canonical adoption retains INCIDENT without a wakeup`, async () => {
    const s = await scene(); adoption(mode);
    const response = await s.lifecycle("recover");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: mode === "failed" ? "SETTLEMENT_UNCERTAIN" : "HEAD_PRESENT_FALSE" } });
    expect(await s.h.persistedMeta()).toMatchObject({ status: "INCIDENT" });
    expect((await s.h.persistedWorld())!.player_tempo).toEqual(s.held.player_tempo);
    expect((await s.h.persistedWorld())!.seen_idempotency).toEqual(s.held.seen_idempotency);
    expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBeNull();
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.sequence).toBe(s.held.sequence);
    expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBeNull();
  });

  it("retains existing failed RESOLVE recovery discard and sequence release semantics", async () => {
    const s = await scene();
    const failed = structuredClone(s.held);
    failed.player_tempo!.phase = "RESOLVE";
    failed.player_tempo!.settlement_failed = true;
    await s.h.seedWorld(failed);
    adoption("ok");
    expect((await s.lifecycle("recover")).status).toBe(200);
    const recovered = (await s.h.persistedWorld())!;
    expect(recovered.player_tempo?.phase).toBe("COLLECT");
    expect(recovered.player_tempo?.accepted).toEqual([]);
    expect(recovered.player_tempo?.collect_deadline_ms).toBeGreaterThan(Date.now());
    expect(recovered.seen_idempotency[`${s.agent.player_id}::${s.identity.idempotency_key}`]).toBeUndefined();
    expect(recovered.player_tempo?.last_used_sequence[s.agent.player_id]).toBeUndefined();
    expect(recovered.cycle).toBe(s.held.cycle);
    expect(recovered.sequence).toBe(s.held.sequence);
    expect(recovered.players[s.agent.player_id].room_id).toBe("room.a");
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.sequence).toBe(s.held.sequence);
  });

  it("rearms overdue PRESENT after recovery without repeating an already completed MOVE", async () => {
    const s = await scene(true); adoption("ok");
    expect((await s.lifecycle("recover")).status).toBe(200);
    expect((await s.h.persistedWorld())!.player_tempo).toEqual(s.held.player_tempo);
    expect(s.h.alarms.filter(a => a.name === WORLD).at(-1)?.at).toBe(Date.now() + 1);
    await s.h.runAlarm();
    const after = (await s.h.persistedWorld())!;
    expect(after.player_tempo?.phase).toBe("COLLECT");
    expect(after.player_tempo?.accepted).toEqual([]);
    expect(after.cycle).toBe(s.held.cycle);
    expect(after.sequence).toBe(s.held.sequence);
    expect(after.players[s.agent.player_id].room_id).toBe("room.b");
    expect(await (await s.h.command(s.agent.access_token, "MOVE", { direction: "east" }, s.identity)).json()).toMatchObject({ ok: true });
    await s.h.runAlarm();
    expect((await s.h.persistedWorld())!.sequence).toBe(after.sequence);
  });
});
