// #999 review F3/F4: receipts on, a tempo batch resolved inside one actor's command.
// Co-resolved players have no SQL command receipt of their own, so their outcomes must
// still be bound (#989) and replay after a head resync instead of re-executing.
import { afterEach, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { pinPlayerTempo } from "../src/player-tempo";
import { configureWorldHeadReadForTests } from "../src/settle";
import type { PlayerPrincipal } from "../src/types";
import { applyWorldCommand } from "../src/world-actions";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

for (const { failedTrigger, terminal } of [
  { failedTrigger: false, terminal: false }, { failedTrigger: true, terminal: false }, { failedTrigger: false, terminal: true },
]) {
  it(terminal
    ? "receipts on: a co-resolved key without a durable receipt is refused terminally after its slot is replaced"
    : `receipts on: ${failedTrigger ? "a failing" : "a successful"} trigger binds co-resolved outcomes across a head resync`, async () => {
    const clock = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(clock);
    configureWorldHeadReadForTests({ now: () => 0, random: () => 1 });
    const seed = fixtureWorld();
    const actors: PlayerPrincipal[] = ["a", "b"].map((id) => ({
      player_id: `player.${id}`, agent_id: `agent.${id}`, session_id: `sess.${id}`,
      controller_id: `ctrl.${id}`, controller_type: "agent", protocol_version: "1",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"], authentication_context: "test",
    }));
    for (const actor of actors) {
      expect((await applyWorldCommand(seed, actor, { request_id: `enter.${actor.player_id}`, command: "ENTER_WORLD", arguments: {} }, async () => true)).ok).toBe(true);
    }
    expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: clock, reason: "receipt regression" }).ok).toBe(true);
    const h = harness(seed);
    Object.assign(h.env, { SUPABASE_URL: "https://receipt-tempo.invalid", SUPABASE_SERVICE_ROLE_KEY: "inert-fixture", NOEMA_COMMAND_RECEIPTS: "1" });
    let head = { world_id: seed.world_id, sequence: seed.sequence, cycle: seed.cycle, revision: 0,
      writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY", ledger_head_digest: null as string | null,
      state_json: structuredClone(seed) as unknown };
    const receipts = new Map<string, unknown>();
    const commits: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      expect(url.origin).toBe("https://receipt-tempo.invalid");
      if (url.pathname === "/rest/v1/noema_world_heads") {
        const { state_json, ...fence } = head;
        return Response.json([url.searchParams.get("select")?.endsWith(",state_json") ? head : fence]);
      }
      const body = JSON.parse(String(init?.body));
      const scope = JSON.stringify([body.p_actor_id, body.p_idempotency_key]);
      if (url.pathname === "/rest/v1/rpc/noema_get_command_settlement") {
        const stored = receipts.get(scope) as { intent: string; reply: unknown } | undefined;
        if (!stored) return Response.json(null);
        if (stored.intent !== body.p_intent_digest) return Response.json({ code: "P0001", message: "IDEMPOTENCY_CONFLICT" }, { status: 409 });
        return Response.json(stored.reply);
      }
      const name = url.pathname.slice("/rest/v1/rpc/".length);
      expect(["noema_commit_command_settlement", "noema_commit_canonical_settlement"]).toContain(name);
      commits.push(name);
      const last = body.p_events.at(-1);
      head = { ...head, sequence: last.sequence, cycle: body.p_state_json.cycle, revision: head.revision + 1,
        ledger_head_digest: last.digest, state_json: body.p_state_json };
      const ack = { ok: true, idempotent: false, revision: head.revision, sequence: head.sequence };
      if (name === "noema_commit_command_settlement") {
        receipts.set(scope, { intent: body.p_intent_digest, reply: { ...ack, idempotent: true, outcome: body.p_outcome } });
      }
      return Response.json(ack);
    }));
    const tokens = await Promise.all(actors.map(async (actor) => (await mintControllerToken(h.env, {
      handle: actor.player_id, controllerType: "agent", playerId: actor.player_id,
    })).access_token));
    const envelopes = actors.map((_, i) => ({ request_id: `move.${i}`, idempotency_key: `move.${i}`, command: "MOVE",
      arguments: { target_id: failedTrigger && i === 1 ? "nowhere" : "east" }, world_id: seed.world_id }));
    const send = async (i: number) => (await h.hit("/v1/command", envelopes[i], tokens[i])).json() as Promise<Record<string, unknown>>;

    await send(0);
    const trigger = await send(1);
    expect(commits).toEqual([failedTrigger ? "noema_commit_canonical_settlement" : "noema_commit_command_settlement"]);
    if (failedTrigger) expect(trigger).toMatchObject({ ok: false });
    else expect(trigger).toMatchObject({ ok: true });
    expect(await h.persistedMeta()).toMatchObject({ status: "ACTIVE" });

    const coResolved = await send(0);
    expect(coResolved).toMatchObject({ ok: true, events: expect.arrayContaining([
      expect.objectContaining({ event_type: "MOVE", payload: expect.objectContaining({ player_id: "player.a", to: "room.b" }) }),
    ]) });
    if (!terminal) {
      // A later canonical head replaces the local world and drops its replay cache.
      head = { ...head, revision: head.revision + 1, sequence: head.sequence + 1,
        state_json: { ...structuredClone(head.state_json as object), sequence: head.sequence + 1, seen_idempotency: {} } };
      const revision = head.revision;
      expect(await send(0)).toEqual(coResolved);
      expect(commits).toHaveLength(1);
      expect(head.revision).toBe(revision);
      // A changed intent on the co-resolved key is never replayed as the bound outcome.
      const changed = await (await h.hit("/v1/command", { ...envelopes[0], arguments: { target_id: "west" } }, tokens[0])).json() as { ok: boolean; events?: unknown[] };
      expect(Boolean(changed.ok && changed.events?.length)).toBe(false);
      expect(commits).toHaveLength(1);
      return;
    }

    // F6: once a later batch replaces the slot snapshot and the isolate restarts, a co-resolved
    // key has no durable receipt. The refusal is terminal, never a "retry the same key" loop.
    vi.mocked(Date.now).mockReturnValue(clock + 10_001);
    await h.runAlarm();
    const next = actors.map((_, i) => ({ ...envelopes[i], request_id: `next.${i}`, idempotency_key: `next.${i}`, arguments: { target_id: "west" } }));
    expect(await (await h.hit("/v1/command", next[0], tokens[0])).json()).toMatchObject({ ok: true });
    expect(await (await h.hit("/v1/command", next[1], tokens[1])).json()).toMatchObject({ ok: true });
    if (commits.length < 2) {
      vi.mocked(Date.now).mockReturnValue(clock + 10_001 + 20_001);
      await h.runAlarm();
    }
    expect(commits).toHaveLength(2);
    h.restart();
    for (let attempt = 0; attempt < 2; attempt++) {
      const missing = await send(0) as { ok: boolean; error?: { code: string; message: string } };
      expect(missing).toMatchObject({ ok: false, error: { code: "COMMAND_RECEIPT_MISSING" } });
      expect(missing.error!.message).toContain("Do not retry this key");
      expect(missing.error!.message).not.toContain("Retry with the same command key");
    }
    expect(commits).toHaveLength(2);
  });
}
