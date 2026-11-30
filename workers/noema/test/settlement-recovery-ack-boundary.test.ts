import { afterEach, expect, it, vi } from "vitest";
import { canonicalWorldState } from "../src/canonical-state";
import { harness } from "./agent-http-do-fixture";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// The fake RPC deliberately distinguishes rejection before persistence from a
// persisted candidate whose acknowledgment is lost. This is not a SQL witness.
it.each([
  { committed: false, readable: true }, { committed: true, readable: true },
  { committed: false, readable: false }, { committed: true, readable: false },
])("ambiguous RPC $committed with recovery head readable=$readable preserves the acknowledgment boundary", async ({ committed, readable }) => {
  const h = harness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  await h.command(token, "LOOK");
  const before = (await h.persistedWorld())!;
  before.players["player.boundary"].budgets.energy = 37;
  before.players["player.boundary"].material_lots = [{ material: "FERROUS_ORE", amount: 3, grade: "SOUND", origin_room_id: "room.a" }];
  await h.seedWorld(before);
  let head = structuredClone(before);
  let revision = 0;
  let calls = 0;
  let recoveryReads = 0;
  h.env.SUPABASE_URL = "https://recovery.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://recovery.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") {
      if (calls) recoveryReads++;
      if (calls && !readable) return Response.json({}, { status: 503 });
      // A forbidden second recovery read would see a different lineage and
      // economics, making mixed revision/snapshot adoption observable.
      const state = structuredClone(head);
      if (recoveryReads > 1) {
        state.sequence += 50;
        state.players["player.boundary"].budgets.energy = 1;
      }
      return Response.json([{ world_id: head.world_id, revision: recoveryReads > 1 ? 99 : revision,
        sequence: state.sequence, cycle: state.cycle, status: "ACTIVE", settlement_health: "HEALTHY", state_json: state }]);
    }
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    calls++;
    expect(calls).toBe(1);
    const body = JSON.parse(String(init?.body));
    expect(body.p_expected_revision).toBe(0);
    expect(body.p_events.length).toBeGreaterThan(0);
    expect(body.p_events.map((event: { sequence: number }) => event.sequence)).toEqual(
      body.p_events.map((_: unknown, i: number) => before.sequence + i + 1));
    if (committed) {
      head = structuredClone(body.p_state_json);
      revision = 1;
      expect(head.sequence).toBe(body.p_events.at(-1).sequence);
    }
    return new Response("acknowledgment unavailable", { status: 520 });
  }));
  const response = await (await h.command(token, "MOVE", { target_id: "east" }, { idempotency_key: "lost-rpc-ack" })).json();
  expect(response).toMatchObject({ ok: false, error: { code: readable ? "SETTLEMENT_RETRY" : "HTTP_520" } });
  expect(recoveryReads).toBe(1);
  expect(calls).toBe(1);
  if (!readable) {
    expect((await h.persistedMeta())!).toMatchObject({ status: "INCIDENT", settlement_health: "BLOCKING" });
    const blocked = (await h.persistedWorld())!;
    expect(blocked.players["player.boundary"].budgets).toEqual(before.players["player.boundary"].budgets);
    expect(blocked.players["player.boundary"].material_lots).toEqual(before.players["player.boundary"].material_lots);
    expect(blocked.players["player.boundary"].room_id).toBe("room.a");
    expect(blocked.seen_idempotency["player.boundary::lost-rpc-ack"]).toBeUndefined();
    expect(head.players["player.boundary"].room_id).toBe(committed ? "room.b" : "room.a");
    return;
  }
  expect((await h.persistedMeta())!).toMatchObject({ revision, status: "ACTIVE", settlement_health: "HEALTHY" });
  const recovered = (await h.persistedWorld())!;
  expect(canonicalWorldState(recovered)).toEqual(canonicalWorldState(head));
  expect(recovered.players["player.boundary"].budgets.energy).toBe(committed ? 36 : 37);
  expect(recovered.players["player.boundary"].room_id).toBe(committed ? "room.b" : "room.a");
  expect(recovered.players["player.boundary"].material_lots).toEqual(before.players["player.boundary"].material_lots);
  h.restart();
  // LOOK is local and must not manufacture another settlement or a head read.
  expect(await (await h.command(token, "LOOK")).json()).toMatchObject({ ok: true });
  expect(calls).toBe(1);
  expect(recoveryReads).toBe(1);
  const cold = (await h.persistedWorld())!;
  // A fresh LOOK spends its own attention, but never repeats MOVE energy.
  expect(cold.players["player.boundary"].budgets).toEqual({
    ...recovered.players["player.boundary"].budgets,
    attention: recovered.players["player.boundary"].budgets.attention - 1,
  });
  expect(cold.players["player.boundary"].material_lots).toEqual(recovered.players["player.boundary"].material_lots);
  expect(cold.sequence).toBe(recovered.sequence);
});
