import { afterEach, expect, it, vi } from "vitest";
import { fixtureWorld, harness } from "./agent-http-do-fixture";
import { pinPlayerTempo } from "../src/player-tempo";
import { applyWorldCommand } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";
import { configureWorldHeadReadForTests, HEAD_READ_BACKOFF_CAP_MS } from "../src/settle";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

for (const failure of ["STALE_HEAD", "STALE_HEAD_UNAVAILABLE", "STATE_DIGEST_MISMATCH"] as const) {
  it(`real alarm handler ${failure} rebases and retries only contention`, async () => {
    const clock = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(clock);
    const seed = fixtureWorld();
    const actor: PlayerPrincipal = { player_id: "player.boundary", agent_id: "agent.boundary", session_id: "sess.b",
      controller_id: "ctrl.b", controller_type: "agent", protocol_version: "1",
      scopes: ["noema.world.observe", "noema.action.submit"], authentication_context: "test" };
    await applyWorldCommand(seed, actor, { request_id: "enter", command: "ENTER_WORLD" }, async () => true);
    // An idle participant keeps the submitted slot in COLLECT until the alarm.
    await applyWorldCommand(seed, { ...actor, player_id: "player.idle" }, { request_id: "idle", command: "ENTER_WORLD" }, async () => true);
    expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: clock, reason: "recovery regression" }).ok).toBe(true);
    const h = harness(seed);
    const token = (await h.agent()).access_token;
    h.env.SUPABASE_URL = "https://recovery.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
    let head = { world_id: seed.world_id, revision: 0, sequence: seed.sequence, cycle: seed.cycle,
      status: "ACTIVE", settlement_health: "HEALTHY", writer_generation: "do.1", state_json: structuredClone(seed) };
    let commits = 0;
    let readsAfterFailure = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/rest/v1/noema_world_heads") {
        if (commits === 1) {
          readsAfterFailure++;
          if (failure === "STALE_HEAD_UNAVAILABLE") return Response.json({}, { status: 503 });
        }
        return Response.json([head]);
      }
      expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
      commits++;
      if (commits === 1) {
        const advanced = structuredClone(seed);
        advanced.sequence += 1;
        advanced.rooms["room.a"].description = "Canonical competing writer marker";
        head = { ...head, revision: 7, sequence: advanced.sequence, state_json: advanced };
        return Response.json({ code: "P0001", message: failure === "STALE_HEAD_UNAVAILABLE" ? "STALE_HEAD" : failure }, { status: 409 });
      }
      const body = JSON.parse(String(init?.body));
      expect(body.p_expected_revision).toBe(7);
      expect(body.p_events[0].sequence).toBe(head.sequence + 1);
      head = { ...head, revision: 8, sequence: body.p_state_json.sequence, cycle: body.p_state_json.cycle, state_json: body.p_state_json };
      return Response.json({ ok: true, revision: 8, sequence: head.sequence });
    }));
    const envelope = { request_id: "move", idempotency_key: "move", command: "MOVE", arguments: { target_id: "east" } };
    await h.hit("/v1/command", envelope, token);
    const accepted = structuredClone((await h.persistedWorld())!.player_tempo!.accepted);
    const usedSequences = structuredClone((await h.persistedWorld())!.player_tempo!.last_used_sequence);
    vi.mocked(Date.now).mockReturnValue(clock + 20_001);
    await h.runAlarm();
    expect(commits).toBe(1);
    if (failure !== "STALE_HEAD") {
      expect((await h.persistedMeta())!.status).toBe("INCIDENT");
      expect((await h.persistedWorld())!.player_tempo?.settlement_failed).toBe(true);
      return;
    }
    expect(readsAfterFailure).toBe(1);
    expect((await h.persistedMeta())!.revision).toBe(7);
    const rebased = (await h.persistedWorld())!;
    expect(rebased.sequence).toBe(head.sequence);
    expect(rebased.rooms["room.a"].description).toBe("Canonical competing writer marker");
    expect(rebased.player_tempo?.phase).toBe("COLLECT");
    expect(rebased.player_tempo?.accepted).toEqual(accepted);
    expect(rebased.player_tempo?.last_used_sequence).toEqual(usedSequences);
    expect(rebased.players[actor.player_id].room_id).toBe("room.a");
    const next = h.alarms.at(-1)!.at!;
    expect(next).toBeGreaterThan(clock + 20_001);
    vi.mocked(Date.now).mockReturnValue(next + 1);
    await h.runAlarm();
    expect(commits).toBe(2);
    expect((await h.persistedWorld())!.players[actor.player_id].room_id).toBe("room.b");
    const retry = await (await h.hit("/v1/command", envelope, token)).json();
    expect(retry).toMatchObject({ ok: true });
    expect(commits).toBe(2);
  });
}

for (const code of ["HTTP_520", "HTTP_503", "57014"]) {
  it(`resyncs and stays ACTIVE after ${code} if the post-failure head is unavailable, then a retry settles once`, async () => {
    const headClock = { t: 0 };
    configureWorldHeadReadForTests({ now: () => headClock.t, random: () => 1 });
    const h = harness();
    const token = (await h.agent()).access_token;
    await h.command(token, "ENTER_WORLD");
    const before = (await h.persistedWorld())!;
    let phase: "first" | "failed" | "recovered" = "first";
    let commits = 0;
    h.env.SUPABASE_URL = "https://recovery.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (new URL(input).pathname === "/rest/v1/noema_world_heads") return phase === "failed"
        ? Response.json({}, { status: 503 })
        : Response.json([{ world_id: before.world_id, revision: 0, sequence: before.sequence, cycle: before.cycle, state_json: before }]);
      expect(new URL(input).pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
      commits++;
      if (phase === "recovered") {
        const body = JSON.parse(String(init?.body)) as { p_events: Array<{ sequence: number }> };
        return Response.json({ ok: true, idempotent: false, revision: 1, sequence: body.p_events.at(-1)!.sequence });
      }
      phase = "failed";
      return code.startsWith("HTTP_") ? new Response("gateway unavailable", { status: Number(code.slice(5)) })
        : Response.json({ code: "57014", message: "canceling statement due to statement timeout" }, { status: 500 });
    }));
    const result = await (await h.command(token, "MOVE", { target_id: "east" }, { idempotency_key: "uncertain" })).json();
    expect(result).toMatchObject({ ok: false, error: { code: "SETTLEMENT_RESYNC" } });
    const meta = (await h.persistedMeta())!;
    expect(meta).toMatchObject({ status: "ACTIVE" });
    expect(meta.settlement_health).not.toBe("BLOCKING");
    expect(meta.settlement_ok).not.toBe(false);
    const after = (await h.persistedWorld())!;
    expect(after.players["player.boundary"].room_id).toBe(before.players["player.boundary"].room_id);
    expect(after.seen_idempotency["player.boundary::uncertain"]).toBeUndefined();
    expect(commits).toBe(1);

    // The store recovers and the head-read backoff elapses: the same key settles exactly once.
    phase = "recovered";
    headClock.t += HEAD_READ_BACKOFF_CAP_MS + 1;
    const retried = await (await h.command(token, "MOVE", { target_id: "east" }, { idempotency_key: "uncertain" })).json();
    expect(retried).toMatchObject({ ok: true, events: expect.arrayContaining([
      expect.objectContaining({ event_type: "MOVE" }),
    ]) });
    expect(commits).toBe(2);
    expect((await h.persistedMeta())!).toMatchObject({ status: "ACTIVE", revision: 1 });
    expect((await h.persistedWorld())!.players["player.boundary"].room_id).not.toBe(before.players["player.boundary"].room_id);
  });
}
