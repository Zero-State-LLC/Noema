import { afterEach, expect, it, vi } from "vitest";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => vi.unstubAllGlobals());

it("returns the cached Agent HTTP outcome without rebuilding its committed settlement (#988)", async () => {
  const seed = fixtureWorld();
  const h = harness(seed);
  h.env.SUPABASE_URL = "https://settlement-replay.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-local-fixture";
  let head: Record<string, unknown> = {
    world_id: seed.world_id, sequence: seed.sequence, cycle: seed.cycle,
    revision: 0, writer_generation: "do.1", state_json: seed,
  };
  const commits: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://settlement-replay.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") return Response.json([head]);
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown> & {
      p_events: Array<{ sequence: number; cycle: number; digest: string }>;
      p_state_json: Record<string, unknown>;
    };
    commits.push(body);
    if (commits.length > 1) {
      return Response.json({ code: "P0001", message: "DUPLICATE_EVENT_CONFLICT" }, { status: 409 });
    }
    const last = body.p_events.at(-1);
    if (!last) throw new Error("Expected a nonempty settlement batch");
    head = {
      world_id: seed.world_id, sequence: last.sequence, cycle: last.cycle,
      revision: 1, writer_generation: "do.1", state_json: body.p_state_json,
      ledger_head_digest: last.digest,
    };
    return Response.json({ ok: true, idempotent: false, revision: 1, sequence: last.sequence });
  }));

  const token = (await h.agent()).access_token;
  const body = { request_id: "enter.once", idempotency_key: "enter.once", command: "ENTER_WORLD", arguments: {} };
  const first = await h.hit("/v1/command", body, token);
  const accepted = await first.json() as { ok: boolean };
  expect(first.status).toBe(200);
  expect(accepted.ok).toBe(true);
  const retry = await h.hit("/v1/command", body, token);
  expect(await retry.json()).toEqual(accepted);
  expect(commits).toHaveLength(1);
  expect((await h.persistedMeta())?.settlement_health).toBe("HEALTHY");
});
