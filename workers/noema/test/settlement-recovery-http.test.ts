import { afterEach, expect, it, vi } from "vitest";
import { canonicalWorldState } from "../src/canonical-state";
import { mintControllerToken } from "../src/auth";
import { fixtureWorld, harness } from "./agent-http-do-fixture";
import { pinPlayerTempo } from "../src/player-tempo";
import { applyWorldCommand, runPinnedTempoResolve } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

for (const failure of ["STALE_HEAD", "STALE_HEAD_THREE_CANDIDATES", "STALE_HEAD_UNAVAILABLE", "STATE_DIGEST_MISMATCH"] as const) {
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
    await applyWorldCommand(seed, { ...actor, player_id: "player.batch" }, { request_id: "batch", command: "ENTER_WORLD" }, async () => true);
    // Use a nonempty, non-default holding so rollback/retry cannot hide behind
    // room-only assertions. Canonical recovery must retain the idle actor too.
    seed.players[actor.player_id].budgets.energy = 37;
    seed.players[actor.player_id].material_lots = [{ material: "FERROUS_ORE", amount: 3, grade: "SOUND", origin_room_id: "room.a" }];
    seed.trades = { "trade.pending": { trade_id: "trade.pending", proposer_id: actor.player_id,
      counterparty_id: "player.idle", offered: { energy: 2 }, requested: { compute: 1 },
      reserved: { energy: 2 }, status: "OPEN" } };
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
      if (commits === 1 || (failure === "STALE_HEAD_THREE_CANDIDATES" && commits <= 3)) {
        const advanced = structuredClone(seed);
        advanced.sequence += commits;
        advanced.rooms["room.a"].description = "Canonical competing writer marker";
        head = { ...head, revision: 7 * commits, sequence: advanced.sequence, state_json: advanced };
        return Response.json({ code: "P0001", message: failure === "STALE_HEAD_UNAVAILABLE" || failure === "STALE_HEAD_THREE_CANDIDATES" ? "STALE_HEAD" : failure }, { status: 409 });
      }
      const body = JSON.parse(String(init?.body));
      const recoveredRevision = failure === "STALE_HEAD_THREE_CANDIDATES" ? 21 : 7;
      expect(body.p_expected_revision).toBe(recoveredRevision);
      // One revision covers the entire ordered multi-event tempo batch.
      expect(body.p_events.length).toBeGreaterThan(1);
      expect(body.p_events.map((event: { sequence: number }) => event.sequence)).toEqual(
        body.p_events.map((_: unknown, i: number) => head.sequence + i + 1));
      expect(body.p_state_json.sequence).toBe(body.p_events.at(-1).sequence);
      head = { ...head, revision: recoveredRevision + 1, sequence: body.p_state_json.sequence, cycle: body.p_state_json.cycle, state_json: body.p_state_json };
      return Response.json({ ok: true, revision: head.revision, sequence: head.sequence });
    }));
    const envelope = { request_id: "move", idempotency_key: "move", command: "MOVE", arguments: { target_id: "east" } };
    await h.hit("/v1/command", envelope, token);
    const batchToken = (await mintControllerToken(h.env, { handle: "batch", controllerType: "agent", playerId: "player.batch" })).access_token;
    expect((await (await h.hit("/v1/command", { ...envelope, request_id: "batch.move", idempotency_key: "batch.move" }, batchToken)).json() as { ok: boolean }).ok).toBe(true);
    const accepted = structuredClone((await h.persistedWorld())!.player_tempo!.accepted);
    const usedSequences = structuredClone((await h.persistedWorld())!.player_tempo!.last_used_sequence);
    vi.mocked(Date.now).mockReturnValue(clock + 20_001);
    await h.runAlarm();
    expect(commits).toBe(1);
    if (failure !== "STALE_HEAD" && failure !== "STALE_HEAD_THREE_CANDIDATES") {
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
    for (const id of Object.keys(seed.players)) {
      expect(rebased.players[id].budgets).toEqual(seed.players[id].budgets);
      expect(rebased.players[id].material_lots).toEqual(seed.players[id].material_lots);
    }
    expect(rebased.trades).toEqual(seed.trades);
    if (failure === "STALE_HEAD_THREE_CANDIDATES") {
      for (const revision of [14, 21]) {
        vi.mocked(Date.now).mockReturnValue(h.alarms.at(-1)!.at! + 1);
        await h.runAlarm();
        const retryState = (await h.persistedWorld())!;
        expect((await h.persistedMeta())!.revision).toBe(revision);
        expect(retryState.player_tempo?.accepted).toEqual(accepted);
        expect(retryState.player_tempo?.last_used_sequence).toEqual(usedSequences);
        expect(retryState.players).toEqual(rebased.players);
        expect(retryState.trades).toEqual(rebased.trades);
        expect(retryState.player_tempo?.phase).toBe("COLLECT");
      }
    }
    const finalRebased = (await h.persistedWorld())!;
    const expectedCommits = failure === "STALE_HEAD_THREE_CANDIDATES" ? 4 : 2;
    const next = h.alarms.at(-1)!.at!;
    expect(next).toBeGreaterThan(clock + 20_001);
    vi.mocked(Date.now).mockReturnValue(next + 1);
    const reference = structuredClone(finalRebased);
    // Same reducer, independent one-success/no-failed-attempt control. This is
    // synthetic economic equivalence, not a second SQL/platform witness.
    expect((await runPinnedTempoResolve(reference, async () => true, next + 1, async () => true, { admission: "hosted" })).ok).toBe(true);
    await h.runAlarm();
    expect(commits).toBe(expectedCommits);
    const committed = (await h.persistedWorld())!;
    for (const key of ["players", "trades", "organizations", "rooms", "cycle", "sequence"] as const) {
      expect(committed[key], key).toEqual(reference[key]);
    }
    expect(canonicalWorldState(committed)).toEqual(canonicalWorldState(reference));
    expect(committed.cycle).toBe(rebased.cycle + 1);
    expect((await h.persistedMeta())!.revision).toBe(failure === "STALE_HEAD_THREE_CANDIDATES" ? 22 : 8);
    expect(head.state_json.players).toEqual(canonicalWorldState(committed).players);
    expect(committed.players[actor.player_id].room_id).toBe("room.b");
    expect(committed.players[actor.player_id].budgets.energy).toBe(36);
    expect(committed.players["player.batch"].budgets.energy).toBe(seed.players["player.batch"].budgets.energy - 1);
    const retry = await (await h.hit("/v1/command", envelope, token)).json();
    expect(retry).toMatchObject({ ok: true });
    // Rebinding the controlling session is local ingress metadata, not an
    // economic second execution. Compare the complete canonical projection.
    expect(canonicalWorldState((await h.persistedWorld())!)).toEqual(canonicalWorldState(committed));
    expect(commits).toBe(expectedCommits);
  });
}

for (const code of ["HTTP_520", "HTTP_503", "57014"]) {
  it(`fails closed after ${code} if the post-failure head is unavailable`, async () => {
    const h = harness();
    const token = (await h.agent()).access_token;
    await h.command(token, "ENTER_WORLD");
    const before = (await h.persistedWorld())!;
    let failed = false;
    h.env.SUPABASE_URL = "https://recovery.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      if (new URL(input).pathname === "/rest/v1/noema_world_heads") return failed
        ? Response.json({}, { status: 503 })
        : Response.json([{ world_id: before.world_id, revision: 0, sequence: before.sequence, cycle: before.cycle, state_json: before }]);
      failed = true;
      return code.startsWith("HTTP_") ? new Response("gateway unavailable", { status: Number(code.slice(5)) })
        : Response.json({ code: "57014", message: "canceling statement due to statement timeout" }, { status: 500 });
    }));
    const result = await (await h.command(token, "MOVE", { target_id: "east" }, { idempotency_key: "uncertain" })).json();
    expect(result).toMatchObject({ ok: false });
    expect((await h.persistedMeta())!).toMatchObject({ status: "INCIDENT", settlement_health: "BLOCKING", settlement_ok: false });
    const after = (await h.persistedWorld())!;
    expect(after.players["player.boundary"].room_id).toBe(before.players["player.boundary"].room_id);
    expect(after.seen_idempotency["player.boundary::uncertain"]).toBeUndefined();
  });
}
