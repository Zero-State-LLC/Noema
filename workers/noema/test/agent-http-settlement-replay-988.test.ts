import { afterEach, expect, it, vi } from "vitest";
import { canonicalWorldState } from "../src/canonical-state";
import type { WorldHead } from "../src/settle";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => vi.unstubAllGlobals());

type SettlementBody = Record<string, unknown> & {
  p_events: Array<{ sequence: number; cycle: number; digest: string }>;
  p_state_json: WorldHead["state_json"];
};

function settlementService(h: ReturnType<typeof harness>, initial: WorldHead) {
  h.env.SUPABASE_URL = "https://settlement-replay.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-local-fixture";
  let head = initial;
  const commits: SettlementBody[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://settlement-replay.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") return Response.json([head]);
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    const body = JSON.parse(String(init?.body)) as SettlementBody;
    commits.push(body);
    if (commits.length > 1) {
      return Response.json({ code: "P0001", message: "DUPLICATE_EVENT_CONFLICT" }, { status: 409 });
    }
    const last = body.p_events.at(-1);
    if (!last) throw new Error("Expected a nonempty settlement batch");
    head = {
      ...head, sequence: last.sequence, cycle: last.cycle,
      revision: 1, state_json: body.p_state_json, ledger_head_digest: last.digest,
    };
    return Response.json({ ok: true, idempotent: false, revision: 1, sequence: last.sequence });
  }));
  return {
    commits,
    advanceHead() {
      const state = structuredClone(head.state_json);
      state.sequence = head.sequence + 1;
      head = { ...head, revision: 2, sequence: state.sequence, state_json: state };
    },
  };
}

it("returns the cached Agent HTTP outcome without rebuilding its committed settlement (#988)", async () => {
  const seed = fixtureWorld();
  const h = harness(seed);
  const service = settlementService(h, {
    world_id: seed.world_id, sequence: seed.sequence, cycle: seed.cycle,
    revision: 0, writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY", state_json: seed,
  });
  const token = (await h.agent()).access_token;
  const body = { request_id: "enter.once", idempotency_key: "enter.once", command: "ENTER_WORLD", arguments: {} };
  const first = await h.hit("/v1/command", body, token);
  const accepted = await first.json() as { ok: boolean };
  expect(first.status).toBe(200);
  expect(accepted.ok).toBe(true);
  const retry = await h.hit("/v1/command", body, token);
  expect(await retry.json()).toEqual(accepted);
  expect(service.commits).toHaveLength(1);
  expect((await h.persistedMeta())?.settlement_health).toBe("HEALTHY");
});

it("retains a positively committed outcome when a later head replaces optimistic world caches (#988)", async () => {
  const h = harness();
  const token = (await h.agent()).access_token;
  expect((await (await h.command(token, "ENTER_WORLD")).json() as { ok: boolean }).ok).toBe(true);
  const before = (await h.persistedWorld())!;
  const service = settlementService(h, {
    world_id: before.world_id, sequence: before.sequence, cycle: before.cycle,
    revision: 0, writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY",
    state_json: canonicalWorldState(before) as unknown as WorldHead["state_json"],
  });
  const body = { request_id: "move.once", idempotency_key: "move.once", command: "MOVE", arguments: { target_id: "east" } };
  const accepted = await (await h.hit("/v1/command", body, token)).json() as { ok: boolean };
  expect(accepted.ok).toBe(true);
  service.advanceHead();
  expect(await (await h.hit("/v1/command", body, token)).json()).toEqual(accepted);
  expect(service.commits).toHaveLength(1);
  expect((await h.persistedWorld())?.sequence).toBe(before.sequence + 2);
  expect((await h.persistedWorld())?.players["player.boundary"].room_id).toBe("room.b");
});
