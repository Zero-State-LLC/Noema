import { afterEach, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { pinPlayerTempo } from "../src/player-tempo";
import { applyWorldCommand } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => { vi.unstubAllGlobals(); });

for (const storedSuccessor of [false, true]) {
  it(`retains the default DO candidate while an authenticated HTTP duplicate joins${storedSuccessor ? " with legacy stored successor identity" : ""}`, async () => {
    const seed = fixtureWorld();
    if (storedSuccessor) seed.world_id = "world.fixture-legacy-successor";
    const h = harness(seed);
    const actors = [];
    for (const handle of ["default-a", "default-b"]) {
      const issued = await mintControllerToken(h.env, { handle, controllerType: "agent" });
      const claims = JSON.parse(atob(issued.access_token.split(".")[1]));
      const principal = { ...claims, session_id: claims.sid } as PlayerPrincipal;
      expect((await applyWorldCommand(seed, principal, {
        request_id: `enter.${handle}`, command: "ENTER_WORLD", arguments: {},
      }, async () => true)).ok).toBe(true);
      actors.push({ principal, token: issued.access_token });
    }
    expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: Date.now(), reason: "default binding regression" }).ok).toBe(true);
    h.env.SUPABASE_URL = "https://default-binding.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-local-fixture";
    let head = { world_id: seed.world_id, state_json: structuredClone(seed), revision: 0,
      sequence: seed.sequence, cycle: seed.cycle, writer_generation: "do.1" };
    let commits = 0;
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      expect(url.origin).toBe("https://default-binding.invalid");
      if (url.pathname === "/rest/v1/noema_world_heads") return Response.json([head]);
      expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
      commits++;
      const body = JSON.parse(String(init?.body));
      entered();
      await gate;
      head = { ...head, state_json: body.p_state_json, cycle: body.p_state_json.cycle,
        sequence: body.p_state_json.sequence, revision: head.revision + 1 };
      return Response.json({ ok: true, revision: head.revision, sequence: head.sequence, idempotent: false });
    }));
    const [a, b] = actors;
    const first = { request_id: "default.move.a", idempotency_key: "default.move.a", command: "MOVE", arguments: { target_id: "east" } };
    const second = { ...first, request_id: "default.move.b", idempotency_key: "default.move.b" };
    expect((await h.hit("/v1/command", first, a.token)).status).toBe(200);
    let originalDone = false;
    let duplicateDone = false;
    const original = h.hit("/v1/command", second, b.token).then(async r => {
      originalDone = true;
      return { status: r.status, body: await r.json() };
    });
    await held;
    const duplicate = h.hit("/v1/command", second, b.token).then(async r => {
      duplicateDone = true;
      return { status: r.status, body: await r.json() };
    });
    try {
      await vi.waitFor(() => expect(h.calls.filter(call => call.path === "/command")).toHaveLength(3));
      expect(originalDone).toBe(false);
      expect(duplicateDone).toBe(false);
      expect(commits).toBe(1);
    } finally { release(); }
    const [receipt, replay] = await Promise.all([original, duplicate]);
    expect(receipt.status).toBe(200);
    expect(receipt.body).toMatchObject({ ok: true });
    expect(replay).toEqual(receipt);
    const local = await h.persistedWorld();
    expect(local?.world_id).toBe(seed.world_id);
    expect(local?.cycle).toBe(head.cycle);
    expect(local?.cycle).toBe(seed.cycle + 1);
    expect(local?.sequence).toBe(head.sequence);
    expect(local?.players[a.principal.player_id].room_id).toBe("room.b");
    expect(local?.players[b.principal.player_id].room_id).toBe("room.b");
    expect(local?.player_tempo?.phase).toBe("PRESENT");
    expect(commits).toBe(1);
    const retry = await h.hit("/v1/command", second, b.token);
    expect(await retry.json()).toEqual(receipt.body);
    expect(commits).toBe(1);
    h.restart();
    const recovered = await h.command(b.token, "OBSERVE");
    expect(await recovered.json()).toMatchObject({ ok: true, observation: { cycle: head.cycle } });
    expect((await h.persistedWorld())?.world_id).toBe(seed.world_id);
    expect(commits).toBe(1);
  });
}
