/** Real public admission and DO handlers, synthetic value-isolated storage/RPC only. */
import { afterEach, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { handleProtocolFrame, type ProtocolState } from "../src/protocol-ws";
import { ACCEPTED_SEALS } from "../src/seal";
import type { WorldHead } from "../src/settle";
import type { CommandResult } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

type Commit = { p_world_id: string; p_expected_revision: number; p_state_json: WorldRuntime;
  p_events: Array<{ sequence: number; event_type: string }> };
function canonicalService(h: ReturnType<typeof harness>, seeds: WorldRuntime[]) {
  const heads = new Map<string, WorldHead>(seeds.map(seed => [seed.world_id, {
    world_id: seed.world_id, revision: 0, sequence: seed.sequence, cycle: seed.cycle,
    status: "ACTIVE", settlement_health: "HEALTHY", state_json: structuredClone(seed),
  }]));
  const commits: Commit[] = [];
  h.env.SUPABASE_URL = "https://next40-settlement.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-offline-fixture";
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://next40-settlement.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") {
      const world = url.searchParams.get("world_id")!.replace(/^eq\./, "");
      return Response.json(heads.has(world) ? [heads.get(world)] : []);
    }
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    const body: Commit = JSON.parse(String(init?.body));
    const head = heads.get(body.p_world_id)!;
    expect(body.p_expected_revision).toBe(head.revision);
    expect(body.p_events.map(event => event.sequence)).toEqual(
      body.p_events.map((_, i) => head.sequence + i + 1));
    expect(body.p_state_json.sequence).toBe(body.p_events.at(-1)!.sequence);
    commits.push(body);
    const next = { ...head, revision: head.revision! + 1, sequence: body.p_state_json.sequence,
      cycle: body.p_state_json.cycle, state_json: structuredClone(body.p_state_json) };
    heads.set(body.p_world_id, next);
    return Response.json({ ok: true, revision: next.revision, sequence: next.sequence, idempotent: false });
  }));
  return { heads, commits };
}

it("replays a lost ACKed HTTP response exactly while warm and characterizes cold receipt refusal", async () => {
  const h = harness();
  const token = (await h.agent()).access_token;
  expect((await (await h.command(token, "ENTER_WORLD")).json() as CommandResult).ok).toBe(true);
  const before = (await h.persistedWorld())!;
  const service = canonicalService(h, [before]);
  const body = { request_id: "lost-response", idempotency_key: "lost-response", command: "MOVE", arguments: { target_id: "east" } };
  // The transport observer captures the response, while the simulated client discards it.
  // This is response loss after known ACK, not an ambiguous canonical RPC timeout.
  const lost = await h.hit("/v1/command", body, token);
  expect(lost.status).toBe(200);
  const wire = await lost.text();
  expect(JSON.parse(wire)).toMatchObject({ ok: true, observation: { location: { room_id: "room.b" } } });
  const committed = (await h.persistedWorld())!;
  expect(committed.players["player.boundary"].budgets.energy).toBe(before.players["player.boundary"].budgets.energy - 1);
  const retry = await h.hit("/v1/command", body, token);
  expect(retry.status).toBe(200);
  expect(await retry.text()).toBe(wire);
  expect(await h.persistedWorld()).toEqual(committed);
  expect(service.commits).toHaveLength(1);
  // Owner-gated limitation, not approval of a cold exact-replay contract. The
  // original exact cold assertion failed and is recorded in the decision packet.
  h.restart();
  const cold = await h.hit("/v1/command", body, token);
  expect(cold.status).toBe(200);
  expect(await cold.json()).toEqual({ ok: false, request_id: body.request_id,
    error: { code: "COMMAND_FAILED", message: "The prior action is not acknowledged locally. Retry after canonical resync." } });
  expect(await h.persistedWorld()).toEqual(committed);
  expect(service.commits).toHaveLength(1);
  expect(service.heads.get(WORLD)?.revision).toBe(1);
});

it("isolates identical retry keys by authenticated Player and admitted world through public HTTP", async () => {
  const target = "test.hosted-canonical.next40-retry-isolation";
  const otherWorld = { ...fixtureWorld(), world_id: target };
  const h = harness(fixtureWorld(), target, otherWorld);
  const a = await h.agent();
  const b = await mintControllerToken(h.env, { handle: "other", controllerType: "agent", playerId: "player.other" });
  const service = canonicalService(h, [fixtureWorld(), otherWorld]);
  const body = { request_id: "shared", idempotency_key: "shared", command: "ENTER_WORLD", arguments: {} };
  const receipts = new Map<string, string>();
  for (const world of [WORLD, target]) {
    h.env.DEFAULT_WORLD_ID = world;
    for (const agent of [a, b]) {
      const response = await h.hit("/v1/command", body, agent.access_token);
      expect(response.status).toBe(200);
      const wire = await response.text();
      expect(JSON.parse(wire)).toMatchObject({ ok: true, observation: { player_id: agent.player_id } });
      receipts.set(`${world}/${agent.player_id}`, wire);
    }
  }
  expect(service.commits).toHaveLength(4);
  // A later LOOK both normalizes newly entered Player records and changes the
  // current observation. Exact replay must still return each original receipt.
  for (const world of [WORLD, target]) {
    h.env.DEFAULT_WORLD_ID = world;
    for (const agent of [a, b]) {
      expect((await (await h.command(agent.access_token, "LOOK")).json() as CommandResult).ok).toBe(true);
    }
  }
  expect(service.commits).toHaveLength(4);
  for (const world of [target, WORLD]) {
    h.env.DEFAULT_WORLD_ID = world;
    const snapshot = await h.persistedWorld(world);
    for (const agent of [b, a]) {
      expect(await (await h.hit("/v1/command", body, agent.access_token)).text()).toBe(receipts.get(`${world}/${agent.player_id}`));
    }
    expect(await h.persistedWorld(world)).toEqual(snapshot);
  }
  expect(service.commits).toHaveLength(4);
  h.restart();
  for (const world of [target, WORLD]) {
    h.env.DEFAULT_WORLD_ID = world;
    const snapshot = await h.persistedWorld(world);
    for (const agent of [b, a]) {
      const cold = await h.hit("/v1/command", body, agent.access_token);
      expect(cold.status).toBe(200);
      expect(await cold.json()).toEqual({ ok: false, request_id: body.request_id,
        error: { code: "COMMAND_FAILED", message: "The prior action is not acknowledged locally. Retry after canonical resync." } });
    }
    expect(await h.persistedWorld(world)).toEqual(snapshot);
    expect(service.heads.get(world)?.revision).toBe(2);
    expect(Object.keys(snapshot!.players).sort()).toEqual([a.player_id, b.player_id].sort());
  }
  expect(service.commits).toHaveLength(4);
});

it("a pending HTTP mutation cannot leak optimistic success to a same-key WS ACT when SQL rejects", async () => {
  const h = harness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  await h.command(token, "LOOK");
  const beforeAuth = (await h.persistedWorld())!;
  const route: Parameters<typeof handleProtocolFrame>[4] = async (_env, world, principal, envelope) =>
    h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName(world)).fetch(new Request("https://do/command", {
      method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": world },
      body: JSON.stringify({ principal, envelope, world_id: world }),
    }));
  const request = new Request("https://noema.invalid/protocol/v1/ws");
  const state: ProtocolState = { principal: null, adminToken: "" };
  const auth = await handleProtocolFrame(h.env, request, state, {
    type: "AUTH", request_id: "auth", body: { access_token: token, prompt_version_hash: ACCEPTED_SEALS[0] },
  }, route);
  expect(auth.reply.type).toBe("AUTH_ACK");
  // AUTH loads/migrates the stored world. Compare against that normalized
  // snapshot rather than mistaking empty migration fields for economic effects.
  const before = (await h.persistedWorld())!;
  expect(before.players["player.boundary"].budgets).toEqual(beforeAuth.players["player.boundary"].budgets);
  h.env.SUPABASE_URL = "https://next40-pending.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-offline-fixture";
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  let commits = 0;
  let held = false;
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://next40-pending.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") return held ? Response.json({}, { status: 503 }) :
      Response.json([{ world_id: WORLD, revision: 0, sequence: before.sequence, cycle: before.cycle, state_json: before }]);
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    commits++;
    held = true;
    entered();
    await gate;
    return Response.json({ code: "P0001", message: "DUPLICATE_EVENT_CONFLICT" }, { status: 409 });
  }));
  const envelope = { request_id: "pending-cross", idempotency_key: "pending-cross", command: "MOVE", arguments: { target_id: "east" } };
  const first = h.hit("/v1/command", envelope, token);
  await started;
  let finished = false;
  const retry = handleProtocolFrame(h.env, request, auth.state, {
    type: "ACT", request_id: envelope.request_id, idempotency_key: envelope.idempotency_key,
    body: { action: { verb: "MOVE", parameters: envelope.arguments } },
  }, route).then(out => { finished = true; return out; });
  try {
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(finished).toBe(false);
  } finally { release(); }
  const original = await (await first).json();
  const duplicate = await retry;
  expect(original).toMatchObject({ ok: false });
  expect(duplicate.reply.type).toBe("ACT_RESULT");
  expect(duplicate.reply.body).toEqual(original);
  expect(commits).toBe(1);
  const after = (await h.persistedWorld())!;
  expect(after.players).toEqual(before.players);
  expect(after.sequence).toBe(before.sequence);
  expect(after.seen_idempotency["player.boundary::pending-cross"]).toBeUndefined();
});
