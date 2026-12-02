import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HEAD_READ_BACKOFF_CAP_MS,
  HEAD_READ_TIMEOUT_MS,
  commandReceiptBinding,
  commitCanonicalSettlement,
  getCommandHead,
  readWorldHead,
} from "../src/settle";
import { NoemaWorldDO } from "../src/world-do";
import type { CommandEnvelope, CommandResult, Env, PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";

const worldId = "test.hosted-canonical.receipt-fence";
const env = {
  NOEMA_ENV: "test",
  DEFAULT_WORLD_ID: worldId,
  NOEMA_COMMAND_RECEIPTS: "1",
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test",
} as Env;
const principal = {
  player_id: "player.receipt-test",
  agent_id: "agent.receipt-test",
  controller_type: "agent",
  controller_id: "ctrl.receipt-test",
  session_id: "session.receipt-test",
  scopes: ["noema.action.submit", "noema.world.observe"],
  protocol_version: "1",
  authentication_context: "test",
} as PlayerPrincipal;
const envelope: CommandEnvelope = {
  request_id: "request.first",
  idempotency_key: "request.shared",
  command: "ENTER_WORLD",
};
const seedWorld = {
  world_id: worldId,
  world_name: "Receipt fence",
  cycle: 0,
  sequence: 1,
  entry_room_id: "room.hub",
  rooms: {
    "room.hub": {
      room_id: "room.hub", name: "Hub", description: "Receipt fence fixture.", exits: [], entities: [],
    },
  },
  players: {}, trades: {}, messages: [], organizations: {}, seen_idempotency: {}, unsettled: [],
};

function createObject() {
  const values = new Map<string, unknown>([
    ["world", seedWorld],
    ["world_meta", { revision: 1, writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY" }],
  ]);
  let failNextAtomicSave = false;
  const state = {
    storage: {
      async get(key: string) { return structuredClone(values.get(key)); },
      async put(entries: Record<string, unknown> | string, value?: unknown) {
        if (typeof entries === "string") values.set(entries, structuredClone(value));
        else {
          if (failNextAtomicSave) {
            failNextAtomicSave = false;
            throw new Error("storage unavailable");
          }
          for (const [key, item] of Object.entries(entries)) values.set(key, structuredClone(item));
        }
      },
      async setAlarm() {},
      async deleteAlarm() {},
    },
    getWebSockets() { return []; },
  } as unknown as DurableObjectState;
  let object = new NoemaWorldDO(state, env);
  return {
    failSave: () => { failNextAtomicSave = true; },
    restart: () => { object = new NoemaWorldDO(state, env); },
    send: async (incoming: CommandEnvelope = envelope) => (await object.fetch(new Request("https://do/command", {
      method: "POST",
      body: JSON.stringify({ world_id: worldId, principal, envelope: incoming }),
    }))).json() as Promise<CommandResult>,
    watch: async () => (await object.fetch(new Request("https://do/watch"))).json(),
    values,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("command receipt fencing", () => {
  it("binds only the stable actor, world, key and semantics across a transport retry", async () => {
    const original = await commandReceiptBinding(worldId, principal.player_id, {
      ...envelope, arguments: { a: 1, b: 2 },
    });
    const retry = await commandReceiptBinding(worldId, principal.player_id, {
      ...envelope, request_id: "request.retry", session_id: "session.retry", arguments: { b: 2, a: 1 },
    });
    const changed = await commandReceiptBinding(worldId, principal.player_id, {
      ...envelope, arguments: { a: 2, b: 2 },
    });
    expect(retry).toEqual(original);
    expect(changed.intent_digest).not.toBe(original.intent_digest);
    expect(changed.settlement_id).toBe(original.settlement_id);
  });

  it("accepts a compact fresh ack only at the candidate revision and sequence", async () => {
    const binding = await commandReceiptBinding(worldId, principal.player_id, envelope);
    const outcome = { request_id: envelope.request_id, ok: true, error: undefined } as CommandResult;
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: true, idempotent: false, revision: 2, sequence: 2 }))
      .mockResolvedValueOnce(Response.json({ ok: true, idempotent: false, revision: 2, sequence: 3 }))
      .mockResolvedValueOnce(Response.json({ ok: true, idempotent: true, revision: 2, sequence: 2 }));
    vi.stubGlobal("fetch", fetch);
    const input = {
      settlement_id: binding.settlement_id,
      expected_revision: 1,
      writer_generation: "do.1",
      status: "ACTIVE",
      settlement_health: "HEALTHY",
      world: seedWorld as WorldRuntime,
      principal,
      events: [{ event_id: "evt.test", event_type: "AGENT_ENTERED_WORLD", sequence: 2, payload: {} }],
      previous_digest: null,
    };
    expect(await commitCanonicalSettlement(env, input, { binding, outcome })).toStrictEqual({
      ok: true, idempotent: false, revision: 2, sequence: 2,
      outcome: { request_id: envelope.request_id, ok: true },
    });
    expect(await commitCanonicalSettlement(env, input, { binding, outcome }))
      .toEqual({ ok: false, code: "SETTLEMENT_UNCERTAIN" });
    expect(await commitCanonicalSettlement(env, input, { binding, outcome }))
      .toEqual({ ok: false, code: "SETTLEMENT_UNCERTAIN" });
  });

  it("distinguishes an empty head from an outage and rejects a cross-world snapshot", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ message: "offline" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([{
        world_id: worldId, revision: 1, sequence: 1,
        state_json: { ...seedWorld, world_id: "world.other" },
      }]));
    vi.stubGlobal("fetch", fetch);
    expect(await getCommandHead(env, worldId)).toEqual({ ok: true, head: null });
    expect(await getCommandHead(env, worldId)).toEqual({ ok: false, code: "SETTLEMENT_UNCERTAIN" });
    expect(await readWorldHead(env, worldId, { mode: "state", strict: true })).toEqual({ ok: false, code: "SETTLEMENT_UNCERTAIN" });
    expect(String(fetch.mock.calls[0][0])).toContain("select=revision,writer_generation,sequence,ledger_head_digest");
  });

  it("rejects a stale application writer generation before a reducer can commit", async () => {
    const { send, values } = createObject();
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(Response.json([{
        world_id: worldId, revision: 2, sequence: 1,
        state_json: seedWorld, writer_generation: "do.recovered",
      }]));
    vi.stubGlobal("fetch", fetch);
    expect(await send()).toMatchObject({ ok: false, error: { code: "STALE_FENCE" } });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(values.get("world_meta")).toMatchObject({ revision: 1, writer_generation: "do.1" });
  });

  it("rehydrates before a cold OBSERVE following a confirmed post-commit save failure", async () => {
    const { send, values, failSave, restart } = createObject();
    let state: WorldRuntime = seedWorld as WorldRuntime;
    let revision = 1;
    let digest: string | null = null;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) return Response.json(null);
      if (url.endsWith("/noema_commit_command_settlement")) {
        const body = JSON.parse(String(init?.body)) as {
          p_state_json: WorldRuntime;
          p_events: Array<{ digest: string }>;
        };
        state = body.p_state_json;
        digest = body.p_events.at(-1)!.digest;
        revision++;
        return Response.json({ ok: true, idempotent: false, revision, sequence: state.sequence });
      }
      const fence = { revision, sequence: state.sequence, writer_generation: "do.1", ledger_head_digest: digest };
      return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: worldId, state_json: state } : fence]);
    });
    vi.stubGlobal("fetch", fetch);
    failSave();
    const first = await send();
    expect(first.ok).toBe(true);
    expect(values.get("world_meta")).toMatchObject({ revision: 1 });
    restart();
    const observed = await send({ command: "OBSERVE", request_id: "request.observe" });
    expect(observed).toMatchObject({ ok: true, observation: { sequence: state.sequence, in_world: true } });
    expect(values.get("world_meta")).toMatchObject({ revision });
  });

  it("shows the previous WATCH sequence while a command candidate awaits durable commit", async () => {
    const { send, watch } = createObject();
    const fence = { revision: 1, sequence: 1, writer_generation: "do.1", ledger_head_digest: null };
    let reachedCommit!: () => void;
    let reply!: (value: Response) => void;
    const atCommit = new Promise<void>((resolve) => { reachedCommit = resolve; });
    const blocked = new Promise<Response>((resolve) => { reply = resolve; });
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(Response.json([{ ...fence, world_id: worldId, state_json: seedWorld }]))
      .mockResolvedValueOnce(Response.json([fence]))
      .mockImplementationOnce(() => { reachedCommit(); return blocked; })
      .mockResolvedValueOnce(Response.json(null));
    vi.stubGlobal("fetch", fetch);
    const command = send();
    await Promise.race([
      atCommit,
      command.then((result) => { throw new Error(JSON.stringify(result)); }),
    ]);
    expect(await watch()).toMatchObject({ sequence: 1 });
    reply(Response.json({ message: "offline" }, { status: 503 }));
    expect((await command).ok).toBe(false);
  });
});

function fakeCanonicalSql() {
  let state: WorldRuntime = seedWorld as WorldRuntime;
  let revision = 1;
  let digest: string | null = null;
  let headFailures = 0;
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/noema_get_command_settlement")) return Response.json(null);
    if (url.endsWith("/noema_commit_command_settlement")) {
      const body = JSON.parse(String(init?.body)) as {
        p_state_json: WorldRuntime;
        p_events: Array<{ digest: string }>;
      };
      state = body.p_state_json;
      digest = body.p_events.at(-1)!.digest;
      revision++;
      return Response.json({ ok: true, idempotent: false, revision, sequence: state.sequence });
    }
    if (headFailures > 0) {
      headFailures--;
      return Response.json({ code: "57014", message: "canceling statement due to statement timeout" }, { status: 500 });
    }
    const fence = { revision, sequence: state.sequence, writer_generation: "do.1", ledger_head_digest: digest };
    return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: worldId, state_json: state } : fence]);
  });
  return {
    fetch,
    failHeadReads: (count: number) => { headFailures = count; },
    headReads: () => fetch.mock.calls.filter(([url]) => String(url).includes("/noema_world_heads")).length,
    fullHeadReads: () => fetch.mock.calls.filter(([url]) => String(url).endsWith(",state_json")).length,
  };
}

describe("command receipt follow-ups", () => {
  it("replays an eventless success on the same key and rejects a changed intent", async () => {
    const { send, restart } = createObject();
    const sql = fakeCanonicalSql();
    vi.stubGlobal("fetch", sql.fetch);
    const entered = await send();
    expect(entered.ok).toBe(true);
    expect(entered.events?.length).toBeGreaterThan(0);

    const again: CommandEnvelope = { request_id: "request.again", idempotency_key: "request.again", command: "ENTER_WORLD" };
    const eventless = await send(again);
    expect(eventless.ok).toBe(true);
    expect(eventless.events ?? []).toHaveLength(0);
    expect(sql.fetch.mock.calls.filter(([url]) => String(url).endsWith("/noema_commit_command_settlement"))).toHaveLength(1);

    const retry = await send({ ...again, request_id: "request.again.retry" });
    expect(retry).toStrictEqual(eventless);
    restart();
    expect(await send({ ...again, request_id: "request.again.cold" })).toStrictEqual(eventless);
    expect(await send({ ...again, request_id: "request.again.changed", arguments: { note: "different" } }))
      .toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_CONFLICT" } });
  });

  it("backs off WATCH verification after a head read failure", async () => {
    const { watch } = createObject();
    const sql = fakeCanonicalSql();
    vi.stubGlobal("fetch", sql.fetch);
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      sql.failHeadReads(1);
      expect(await watch()).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
      const afterFailure = sql.headReads();
      expect(afterFailure).toBe(1);
      expect(await watch()).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
      expect(sql.headReads()).toBe(afterFailure);
      now += 60_000;
      expect(await watch()).toMatchObject({ sequence: 1 });
      expect(sql.headReads()).toBe(afterFailure + 1);
      expect(sql.fullHeadReads()).toBe(0);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("shares one verification across concurrent WATCH requests", async () => {
    const { watch } = createObject();
    const fence = { revision: 1, sequence: 1, writer_generation: "do.1", ledger_head_digest: null };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fetch = vi.fn(async () => { await gate; return Response.json([fence]); });
    vi.stubGlobal("fetch", fetch);
    const views = Promise.all([watch(), watch(), watch()]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    for (const view of await views) expect(view).toMatchObject({ sequence: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("re-saves a matching head after a local save failure without a full head read", async () => {
    const { send, watch, values, failSave } = createObject();
    const sql = fakeCanonicalSql();
    vi.stubGlobal("fetch", sql.fetch);
    failSave();
    expect((await send()).ok).toBe(true);
    expect(values.get("world_meta")).toMatchObject({ revision: 1 });
    const fullReads = sql.fullHeadReads();
    expect(await watch()).toMatchObject({ sequence: 2 });
    expect(sql.fullHeadReads()).toBe(fullReads);
    expect(values.get("world_meta")).toMatchObject({ revision: 2 });
  });

  it("aborts a hung single-flight WATCH head read on timeout and transitions waiters into bounded backoff (#1032 item 3)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    try {
      const { watch } = createObject();
      const signals: AbortSignal[] = [];
      let hang = true;
      const fence = { revision: 1, sequence: 1, writer_generation: "do.1", ledger_head_digest: null };
      const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal);
        if (!hang) return Promise.resolve(Response.json([fence]));
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
          });
        });
      });
      vi.stubGlobal("fetch", fetchMock);

      // Four concurrent WATCH readers share one hung head read.
      const pending = Promise.all([watch(), watch(), watch(), watch()]);
      await vi.advanceTimersByTimeAsync(HEAD_READ_TIMEOUT_MS - 1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(signals).toHaveLength(1);
      expect(signals[0].aborted).toBe(false);

      // At the timeout boundary, the AbortController fires and all waiters unblock cleanly.
      await vi.advanceTimersByTimeAsync(1);
      expect(signals[0].aborted).toBe(true);
      const responses = await pending;
      for (const body of responses) {
        expect(body).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
      }
      expect(vi.getTimerCount()).toBe(0);

      // Immediately after timeout, WATCH is in 1s backoff and fails fast without calling fetch.
      await vi.advanceTimersByTimeAsync(500);
      expect(await watch()).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Once backoff elapses and upstream recovers, WATCH probes once, cleans up its timer, and serves.
      hang = false;
      await vi.advanceTimersByTimeAsync(500);
      expect(await watch()).toMatchObject({ sequence: 1 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doubles WATCH verification backoff (1s -> 2s -> 4s -> 8s -> 16s -> 30s -> 30s) and holds strictly at the 30s cap (#1032 item 3)", async () => {
    const { watch } = createObject();
    const sql = fakeCanonicalSql();
    vi.stubGlobal("fetch", sql.fetch);
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const expectedDelays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000];
      expect(HEAD_READ_BACKOFF_CAP_MS).toBe(30_000);
      sql.failHeadReads(expectedDelays.length);

      let expectedReads = 0;
      for (const delay of expectedDelays) {
        // Trigger a failed probe.
        expect(await watch()).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
        expectedReads += 1;
        expect(sql.headReads()).toBe(expectedReads);

        // 1ms before backoff expires: must fail fast with zero upstream reads.
        now += delay - 1;
        expect(await watch()).toMatchObject({ error: { code: "SETTLEMENT_RESYNC" } });
        expect(sql.headReads()).toBe(expectedReads);

        // Exactly at the backoff boundary: next iteration is allowed to probe.
        now += 1;
      }

      // Next probe succeeds and resets backoff cleanly.
      expect(await watch()).toMatchObject({ sequence: 1 });
      expect(sql.headReads()).toBe(expectedReads + 1);
      expect(sql.fullHeadReads()).toBe(0);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
