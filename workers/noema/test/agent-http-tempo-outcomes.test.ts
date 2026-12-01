import { afterEach, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { pinPlayerTempo } from "../src/player-tempo";
import { applyWorldCommand } from "../src/world-actions";
import { configureWorldHeadReadForTests, HEAD_READ_BACKOFF_CAP_MS } from "../src/settle";
import type { PlayerPrincipal } from "../src/types";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

for (const trigger of ["alarm", "command", "overdue", "overdue-look"] as const) {
  for (const { acknowledge, failedSlot } of [
    { acknowledge: true, failedSlot: false }, { acknowledge: false, failedSlot: false },
    { acknowledge: true, failedSlot: true }, { acknowledge: false, failedSlot: true },
  ]) {
    if (trigger.startsWith("overdue") && failedSlot) continue;
    // Rejection codes the real SQL raises after 20261201010000: DUPLICATE_EVENT_CONFLICT for a
    // same-world lost race (contention), SETTLEMENT_CONFLICT only for another world's settlement id.
    // Real-PG coverage of the first: scripts/settlement-lost-race-verification.mjs.
    for (const rejection of acknowledge ? [""] : ["DUPLICATE_EVENT_CONFLICT", "SETTLEMENT_CONFLICT"]) {
    it(`retains every ${trigger}-resolved slot only after SQL ${acknowledge ? "acceptance" : `rejection (${rejection})`}${failedSlot ? " including failed actions" : ""}`, async () => {
      const clock = 1_800_000_000_000;
      vi.spyOn(Date, "now").mockReturnValue(clock);
      const seed = fixtureWorld();
      const actors: PlayerPrincipal[] = ["a", "b", ...(trigger !== "command" ? ["idle"] : [])].map((id) => ({
        player_id: `player.${id}`, agent_id: `agent.${id}`, session_id: `sess.${id}`,
        controller_id: `ctrl.${id}`, controller_type: "agent", protocol_version: "1",
        scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"], authentication_context: "test",
      }));
      for (const actor of actors) {
        expect((await applyWorldCommand(seed, actor, { request_id: `enter.${actor.player_id}`, command: "ENTER_WORLD", arguments: {} }, async () => true)).ok).toBe(true);
      }
      expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: clock, reason: "HTTP regression" }).ok).toBe(true);
      // Head-read backoff runs on its own clock so the frozen tempo clock cannot pin a circuit open.
      const headClock = { t: 0 };
      configureWorldHeadReadForTests({ now: () => headClock.t, random: () => 1 });
      const h = harness(seed);
      h.env.SUPABASE_URL = "https://tempo-outcome.invalid";
      h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
      let head = { world_id: seed.world_id, sequence: seed.sequence, cycle: seed.cycle,
        revision: 0, writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY", state_json: seed };
      let commits = 0;
      let held = false;
      let release!: () => void;
      let entered!: () => void;
      const pending = new Promise<void>((resolve) => { release = resolve; });
      const started = new Promise<void>((resolve) => { entered = resolve; });
      vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        expect(url.origin).toBe("https://tempo-outcome.invalid");
        if (url.pathname === "/rest/v1/noema_world_heads") return held ? Response.json({}, { status: 503 }) : Response.json([head]);
        expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
        commits++;
        entered();
        if (acknowledge) { held = true; await pending; held = false; }
        if (!acknowledge) return Response.json({ code: "P0001", message: rejection }, { status: 409 });
        const body = JSON.parse(String(init?.body));
        const last = body.p_events.at(-1);
        head = { ...head, sequence: last.sequence, cycle: body.p_state_json.cycle,
          revision: head.revision + 1, state_json: body.p_state_json };
        return Response.json({ ok: true, idempotent: false, revision: head.revision, sequence: head.sequence });
      }));
      const tokens = await Promise.all(actors.slice(0, 2).map(async (actor) => (await mintControllerToken(h.env, {
        handle: actor.player_id, controllerType: "agent", playerId: actor.player_id,
      })).access_token));
      const envelopes = tokens.map((_, i) => ({ request_id: `move.${i}`, idempotency_key: `move.${i}`,
        command: trigger === "overdue-look" && i === 1 ? "LOOK" : "MOVE", arguments: { target_id: failedSlot && i === 1 ? "nowhere" : "east" }, world_id: seed.world_id }));
      await (await h.hit("/v1/command", envelopes[0], tokens[0])).json();
      if (trigger.startsWith("overdue")) vi.mocked(Date.now).mockReturnValue(clock + 20_001);
      const second = h.hit("/v1/command", envelopes[1], tokens[1]);
      let resolution: Promise<unknown> = second;
      if (trigger === "alarm") {
        await second;
        vi.mocked(Date.now).mockReturnValue(clock + 20_001);
        resolution = h.runAlarm();
      }
      if (acknowledge) {
        await expect.poll(() => commits, { timeout: 500 }).toBe(1);
        await started;
        // Another player's optimistic reducer result must not escape as a receipt.
        const premature = await (await h.hit("/v1/command", envelopes[0], tokens[0])).json() as { ok: boolean; events?: unknown[] };
        expect(Boolean(premature.ok && premature.events?.length)).toBe(false);
        // The in-flight head read is unavailable: main's contract is retry (resync), never a receipt.
        expect(premature).toMatchObject({ ok: false, error: { code: "SETTLEMENT_RESYNC" } });
        release();
      }
      await resolution;
      // A head read that failed while the batch was in flight backs off; retries resume once it elapses.
      headClock.t += HEAD_READ_BACKOFF_CAP_MS + 1;
      expect(commits).toBe(1);
      if (acknowledge) {
        const expected = [];
        for (let i = 0; i < 2; i++) {
          const outcome = await (await h.hit("/v1/command", envelopes[i], tokens[i])).json();
          if (trigger.startsWith("overdue") && i === 1) {
            // The new slot may be pace-limited while the overdue batch resolves.
            expect((outcome as { events?: unknown[] }).events || []).not.toEqual(expect.arrayContaining([
              expect.objectContaining({ event_type: "MOVE", payload: expect.objectContaining({ player_id: actors[i].player_id }) }),
            ]));
          }
          else if (failedSlot && i === 1) expect(outcome).toMatchObject({ ok: false, error: expect.objectContaining({ code: expect.any(String) }) });
          else expect(outcome).toMatchObject({ ok: true, events: expect.arrayContaining([
            expect.objectContaining({ event_type: "MOVE", payload: expect.objectContaining({ player_id: actors[i].player_id, from: "room.a", to: "room.b" }) }),
          ]) });
          expected.push(outcome);
        }
        for (const resync of [false, true]) {
          if (resync) {
            head = { ...head, revision: head.revision + 1, sequence: head.sequence + 1,
              state_json: { ...structuredClone(head.state_json), sequence: head.sequence + 1, seen_idempotency: {} } };
          }
          for (let i = 0; i < 2; i++) {
            expect(await (await h.hit("/v1/command", envelopes[i], tokens[i])).json()).toEqual(expected[i]);
          }
          expect(commits).toBe(1);
        }
      } else {
        // A rejected batch cannot turn any slot's optimistic reducer success into a receipt.
        for (let i = 0; i < 2; i++) {
          const retry = await (await h.hit("/v1/command", envelopes[i], tokens[i])).json() as { ok: boolean; events?: Array<{ event_type: string }>; error?: { code: string } };
          if (rejection === "SETTLEMENT_CONFLICT") {
            // Another world's settlement id is an incident: mutations are blocked, a read-only LOOK
            // still observes, and no slot's MOVE is ever replayed as a receipt.
            if (envelopes[i].command === "MOVE") expect(retry).toMatchObject({ ok: false, error: { code: "WORLD_INCIDENT" } });
            expect((retry.events || []).some((event) => event.event_type === "MOVE")).toBe(false);
          } else {
            expect(Boolean(retry.ok && retry.events?.length)).toBe(false);
          }
        }
      }
    });
    }
  }
}
