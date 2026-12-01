import { afterEach, expect, it, vi } from "vitest";
import { canonicalWorldState } from "../src/canonical-state";
import { HEAD_READ_BACKOFF_CAP_MS, type WorldHead } from "../src/settle";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

for (const { acknowledge, waitTimesOut, crossCommand } of [
  { acknowledge: true, waitTimesOut: false, crossCommand: false },
  { acknowledge: false, waitTimesOut: false, crossCommand: false },
  { acknowledge: true, waitTimesOut: true, crossCommand: false },
  { acknowledge: true, waitTimesOut: false, crossCommand: true },
  { acknowledge: false, waitTimesOut: false, crossCommand: true },
]) {
  it(`waits for pending settlement ${acknowledge ? "acceptance" : "rejection"}${waitTimesOut ? " with a bounded duplicate wait" : ""}${crossCommand ? " across MOVE/LOOK" : ""} before returning same-key replay (#988)`, async () => {
    let seed = fixtureWorld();
    const h = harness(seed);
    const token = (await h.agent()).access_token;
    if (crossCommand) {
      expect((await (await h.command(token, "ENTER_WORLD")).json() as { ok: boolean }).ok).toBe(true);
      seed = (await h.persistedWorld())!;
    }
    h.env.SUPABASE_URL = "https://pending-replay.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-local-fixture";
    let release!: () => void;
    let entered!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    let commits = 0;
    let unavailable = false;
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      const url = new URL(input);
      expect(url.origin).toBe("https://pending-replay.invalid");
      if (url.pathname === "/rest/v1/noema_world_heads") {
        return unavailable ? Response.json({}, { status: 503 }) : Response.json([{
          world_id: seed.world_id, sequence: seed.sequence, cycle: seed.cycle,
          revision: 0, writer_generation: "do.1", status: "ACTIVE",
          settlement_health: "HEALTHY", state_json: seed,
        }]);
      }
      expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
      commits += 1;
      entered();
      await pending;
      return acknowledge
        ? Response.json({ ok: true, idempotent: false, revision: 1, sequence: seed.sequence + 1 })
        : Response.json({ code: "P0001", message: "DUPLICATE_EVENT_CONFLICT" }, { status: 409 });
    }));
    const body = { request_id: "pending.once", idempotency_key: "pending.once",
      command: crossCommand ? "MOVE" : "ENTER_WORLD", arguments: crossCommand ? { target_id: "east" } : {} };
    const first = h.hit("/v1/command", body, token);
    await started;
    unavailable = true;
    if (waitTimesOut) vi.useFakeTimers();
    let finished = false;
    const retry = h.hit("/v1/command", crossCommand ? { ...body, command: "LOOK", arguments: {} } : body, token).then(async (response) => {
      const result = await response.json();
      finished = true;
      return result;
    });
    if (waitTimesOut) {
      await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
      await vi.advanceTimersByTimeAsync(10_001);
      await vi.waitFor(() => expect(finished).toBe(true));
    } else await new Promise((resolve) => setTimeout(resolve, 500));
    const escaped = finished;
    release();
    const original = await (await first).json() as { ok: boolean };
    const duplicate = await retry;
    expect(escaped).toBe(waitTimesOut);
    expect(original.ok).toBe(acknowledge);
    if (waitTimesOut) {
      expect(duplicate).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
      // While the head store is still unreadable, a same-key retry is told to resync (main's
      // contract), and the world stays ACTIVE rather than entering INCIDENT.
      expect(await (await h.hit("/v1/command", body, token)).json())
        .toMatchObject({ ok: false, error: { code: "SETTLEMENT_RESYNC" } });
      expect(await h.persistedMeta()).toMatchObject({ status: "ACTIVE" });
      // Once the store recovers and the head-read backoff elapses, the retry returns the
      // committed outcome without a second settlement.
      unavailable = false;
      await vi.advanceTimersByTimeAsync(HEAD_READ_BACKOFF_CAP_MS + 1);
      expect(await (await h.hit("/v1/command", body, token)).json()).toEqual(original);
      expect(vi.getTimerCount()).toBe(0);
    } else {
      expect(duplicate).toEqual(original);
    }
    expect(commits).toBe(1);
  });
}

type SettlementBody = Record<string, unknown> & {
  p_events: Array<{ sequence: number; cycle: number; digest: string }>;
  p_state_json: WorldHead["state_json"];
};

it("fails closed for an unacknowledged persisted reducer success instead of rebuilding a receipt (#988)", async () => {
  const h = harness();
  const token = (await h.agent()).access_token;
  expect((await (await h.command(token, "ENTER_WORLD")).json() as { ok: boolean }).ok).toBe(true);
  const before = (await h.persistedWorld())!;
  const replayKey = Object.keys(before.seen_idempotency).find((key) => key.startsWith("player.boundary::"))!
    .slice("player.boundary::".length);
  const service = settlementService(h, {
    world_id: before.world_id, sequence: before.sequence, cycle: before.cycle,
    revision: 0, writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY", state_json: before,
  });
  const result = await (await h.hit("/v1/command", {
    request_id: replayKey, idempotency_key: replayKey, command: "ENTER_WORLD", arguments: {},
  }, token)).json();
  expect(result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
  expect(service.commits).toHaveLength(0);
});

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
