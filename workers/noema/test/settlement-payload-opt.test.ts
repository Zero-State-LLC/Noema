/**
 * Regression suite for Slice 0 Settlement Scalability & Read-Path Isolation:
 *  1) Warm verified DO skips readWorldHead(mode: "state") downloads and redundant second getCommandHead() calls,
 *     verifying via skinny getCommandHead() and falling back to full state read on head mismatch.
 *  2) commitCanonicalSettlement omits duplicate p_canonical_state_json (sends null) and honors NOEMA_CHECKPOINT_INTERVAL
 *     while forcing checkpoints on bootstrap & cycle advancement.
 *  3) Pure read-only OBSERVE bypasses commandQueue even when a mutating commit is blocked on slow PG settlement,
 *     while preserving fail-closed INCIDENT / idempotency conflict checks.
 *  4) wrangler.toml defaults NOEMA_COMMAND_RECEIPTS = "1".
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoemaWorldDO } from "../src/world-do";
import type { WorldRuntime } from "../src/world-actions";
import type { CommandEnvelope, Env, PlayerPrincipal } from "../src/types";
import { fixtureWorld, WORLD } from "./agent-http-do-fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function createReceiptObject(extraEnv: Partial<Env> = {}) {
  const seed = fixtureWorld();
  const bag = new Map<string, unknown>([
    ["world", structuredClone(seed)],
    ["world_meta", {
      status: "ACTIVE",
      genesis_id: "genesis.opt",
      config_frozen: true,
      revision: 1,
      writer_generation: "do.1",
      settlement_health: "HEALTHY",
    }],
  ]);
  const storage = {
    get: async (key: string) => structuredClone(bag.get(key)),
    put: async (key: string | Record<string, unknown>, value?: unknown) => {
      if (typeof key === "string") bag.set(key, structuredClone(value));
      else for (const [k, v] of Object.entries(key)) bag.set(k, structuredClone(v));
    },
    delete: async (key: string) => bag.delete(key),
    setAlarm: async () => {},
    deleteAlarm: async () => {},
    getAlarm: async () => null,
  } as unknown as DurableObjectState["storage"];
  const env = {
    NOEMA_ENV: "production",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: WORLD,
    SUPABASE_URL: "https://receipts-opt.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-fixture",
    NOEMA_COMMAND_RECEIPTS: "1",
    ...extraEnv,
  } as Env;
  const doInstance = new NoemaWorldDO({ storage } as unknown as DurableObjectState, env);
  const principal: PlayerPrincipal = {
    player_id: "player.opt",
    agent_id: "agent.opt",
    session_id: "sess.opt",
    controller_id: "ctrl.opt",
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
  let seq = 0;
  const send = async (patch: Partial<CommandEnvelope> = {}) => {
    const n = ++seq;
    const envelope: CommandEnvelope = {
      request_id: patch.request_id || `req.${n}`,
      idempotency_key: patch.idempotency_key || `req.${n}`,
      command: patch.command || "MOVE",
      arguments: patch.arguments || { direction: "east" },
    };
    const res = await doInstance.fetch(
      new Request("https://do/do/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ principal, envelope }),
      }),
    );
    return res.json() as Promise<Record<string, unknown>>;
  };
  return { seed, bag, doInstance, principal, env, send };
}

describe("Slice 0 settlement payload and read-path optimization", () => {
  it("skips full state_json downloads & redundant head RPCs on warm verified DO and omits duplicate canonical_state_json", async () => {
    const obj = createReceiptObject();
    let headState = structuredClone(obj.seed);
    let revision = 1;
    let digest: string | null = null;
    const commits: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) return Response.json(null);
      if (url.endsWith("/noema_commit_command_settlement")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown> & {
          p_state_json: WorldRuntime | null;
          p_canonical_state_json: string | null;
          p_events: Array<{ digest: string; sequence: number }>;
        };
        commits.push(body);
        expect(body.p_canonical_state_json).toBeNull();
        expect(String(body.p_state_digest)).toMatch(/^sha256:[0-9a-f]{64}$/);
        if (body.p_state_json) headState = body.p_state_json;
        const last = body.p_events.at(-1)!;
        digest = last.digest;
        revision += 1;
        return Response.json({ ok: true, idempotent: false, revision, sequence: last.sequence });
      }
      const fence = { revision, sequence: headState.sequence, writer_generation: "do.1", ledger_head_digest: digest };
      return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: WORLD, state_json: headState } : fence]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Command 1 (cold DO): full hydrate via state_json + pre-commit getCommandHead.
    expect(await obj.send({ command: "ENTER_WORLD", arguments: {} })).toMatchObject({ ok: true });
    const fullAfterCold = fetchMock.mock.calls.filter(([u]) => String(u).endsWith(",state_json")).length;
    expect(fullAfterCold).toBe(1);

    // Command 2 & 3 (warm DO): ZERO full state_json downloads; 1 skinny getCommandHead each.
    const callsBeforeWarm = fetchMock.mock.calls.length;
    expect(await obj.send({ command: "MOVE", arguments: { direction: "east" } })).toMatchObject({ ok: true });
    expect(await obj.send({ command: "MOVE", arguments: { direction: "west" } })).toMatchObject({ ok: true });

    const warmCalls = fetchMock.mock.calls.slice(callsBeforeWarm).map(([u]) => String(u));
    expect(warmCalls.filter((u) => u.endsWith(",state_json"))).toHaveLength(0);
    expect(warmCalls.filter((u) => u.includes("select=revision,writer_generation,sequence,ledger_head_digest"))).toHaveLength(2);
    expect(warmCalls.filter((u) => u.endsWith("/noema_commit_command_settlement"))).toHaveLength(2);
    expect(commits).toHaveLength(3);
  });

  it("falls back to full readWorldHead(state) on warm DO when Postgres head mismatches local digest/revision", async () => {
    const obj = createReceiptObject();
    let headState = structuredClone(obj.seed);
    let revision = 1;
    let digest: string | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) return Response.json(null);
      if (url.endsWith("/noema_commit_command_settlement")) {
        const body = JSON.parse(String(init?.body)) as {
          p_state_json: WorldRuntime;
          p_events: Array<{ digest: string; sequence: number }>;
        };
        headState = body.p_state_json;
        digest = body.p_events.at(-1)!.digest;
        revision += 1;
        return Response.json({ ok: true, idempotent: false, revision, sequence: body.p_events.at(-1)!.sequence });
      }
      const fence = { revision, sequence: headState.sequence, writer_generation: "do.1", ledger_head_digest: digest };
      return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: WORLD, state_json: headState } : fence]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Warm up DO with ENTER_WORLD
    expect(await obj.send({ command: "ENTER_WORLD", arguments: {} })).toMatchObject({ ok: true });

    // Simulate external revision/sequence/digest advancement on Postgres head
    revision += 1;
    headState = { ...structuredClone(headState), sequence: headState.sequence + 1 };
    digest = "sha256:" + "a".repeat(64);
    const beforeMismatchCalls = fetchMock.mock.calls.length;

    expect(await obj.send({ command: "MOVE", arguments: { direction: "east" } })).toMatchObject({ ok: true });
    const mismatchCalls = fetchMock.mock.calls.slice(beforeMismatchCalls).map(([u]) => String(u));
    expect(mismatchCalls.some((u) => u.endsWith(",state_json"))).toBe(true);
    expect((obj.bag.get("world_meta") as { revision: number }).revision).toBe(revision);
  });

  it("honors NOEMA_CHECKPOINT_INTERVAL > 1 by omitting p_state_json between intervals and sending it on boundaries/cycle advance", async () => {
    const obj = createReceiptObject({ NOEMA_CHECKPOINT_INTERVAL: "3", NOEMA_ALLOW_PROD_BOOTSTRAP: "1" });
    let headState = structuredClone(obj.seed);
    let revision = 0; // bootstrap
    let digest: string | null = null;
    (obj.bag.get("world_meta") as { revision: number }).revision = 0;

    const payloads: Array<{ expected: number; hasState: boolean; forceFlag: unknown; canonical: unknown }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) return Response.json(null);
      if (url.endsWith("/noema_commit_command_settlement")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown> & {
          p_expected_revision: number;
          p_state_json: WorldRuntime | null;
          p_canonical_state_json: string | null;
          p_force_checkpoint?: boolean;
          p_events: Array<{ digest: string; sequence: number }>;
        };
        payloads.push({
          expected: body.p_expected_revision,
          hasState: body.p_state_json !== null,
          forceFlag: body.p_force_checkpoint,
          canonical: body.p_canonical_state_json,
        });
        if (body.p_state_json) headState = body.p_state_json;
        else headState = { ...headState, sequence: body.p_events.at(-1)!.sequence };
        digest = body.p_events.at(-1)!.digest;
        revision += 1;
        return Response.json({ ok: true, idempotent: false, revision, sequence: body.p_events.at(-1)!.sequence });
      }
      if (revision === 0) return Response.json([]);
      const fence = { revision, sequence: headState.sequence, writer_generation: "do.1", ledger_head_digest: digest };
      return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: WORLD, state_json: headState } : fence]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // rev 0 -> 1: initial checkpoint (expected_revision === 0) -> p_state_json sent
    expect(await obj.send({ command: "ENTER_WORLD", arguments: {} })).toMatchObject({ ok: true });
    // rev 1 -> 2: non-checkpoint (2 % 3 !== 0) -> p_state_json: null
    expect(await obj.send({ command: "MOVE", arguments: { direction: "east" } })).toMatchObject({ ok: true });
    // rev 2 -> 3: checkpoint boundary (3 % 3 === 0) -> p_state_json sent + p_force_checkpoint: true
    expect(await obj.send({ command: "MOVE", arguments: { direction: "west" } })).toMatchObject({ ok: true });
    // rev 3 -> 4: WAIT advances world.cycle (cycle 0 -> 1) -> force_checkpoint sends p_state_json even though 4 % 3 !== 0
    expect(await obj.send({ command: "WAIT", arguments: {} })).toMatchObject({ ok: true });

    expect(payloads).toEqual([
      { expected: 0, hasState: true, forceFlag: true, canonical: null },
      { expected: 1, hasState: false, forceFlag: false, canonical: null },
      { expected: 2, hasState: true, forceFlag: true, canonical: null },
      { expected: 3, hasState: true, forceFlag: true, canonical: null },
    ]);
  });

  it("keeps pure read-only OBSERVE off commandQueue while PG commit is blocked, preserving INCIDENT/idempotency fail-closed checks", async () => {
    const obj = createReceiptObject();
    let headState = structuredClone(obj.seed);
    let revision = 1;
    let digest: string | null = null;
    let commitBlocked = false;
    let commitStarted!: () => void;
    let releaseCommit!: (res: Response) => void;
    const atCommit = new Promise<void>((resolve) => { commitStarted = resolve; });
    const pendingCommit = new Promise<Response>((resolve) => { releaseCommit = resolve; });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) return Response.json(null);
      if (url.endsWith("/noema_commit_command_settlement")) {
        const body = JSON.parse(String(init?.body)) as {
          p_state_json: WorldRuntime;
          p_events: Array<{ digest: string; sequence: number }>;
        };
        if (commitBlocked) {
          commitStarted();
          return pendingCommit;
        }
        headState = body.p_state_json;
        digest = body.p_events.at(-1)!.digest;
        revision += 1;
        return Response.json({ ok: true, idempotent: false, revision, sequence: body.p_events.at(-1)!.sequence });
      }
      const fence = { revision, sequence: headState.sequence, writer_generation: "do.1", ledger_head_digest: digest };
      return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: WORLD, state_json: headState } : fence]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Warm DO and enter player cleanly
    expect(await obj.send({ command: "ENTER_WORLD", arguments: {} })).toMatchObject({ ok: true });
    const seqBeforeBlocked = (obj.bag.get("world") as WorldRuntime).sequence;

    // Now block next mutating commit on Postgres!
    commitBlocked = true;
    const blockedMovePromise = obj.send({
      request_id: "move.slow",
      idempotency_key: "move.slow.key",
      command: "MOVE",
      arguments: { direction: "east" },
    });
    await atCommit;

    // Fire concurrent OBSERVE while MOVE holds commandQueue waiting on PG!
    const obsRes = await obj.send({
      request_id: "obs.concurrent",
      idempotency_key: "obs.concurrent.key",
      command: "OBSERVE",
      arguments: { observation_schema: "noema.hosted-observation/1" },
    });
    expect(obsRes.ok).toBe(true);
    expect((obsRes.observation as { sequence: number; location: { room_id: string } })).toMatchObject({
      sequence: seqBeforeBlocked,
      location: { room_id: "room.a" },
    });

    // Fail-closed check: OBSERVE reusing an evented idempotency key from seen_idempotency refuses with IDEMPOTENCY_CONFLICT!
    const enterKey = "req.1";
    const conflictRes = await obj.send({
      request_id: "obs.conflict",
      idempotency_key: enterKey,
      command: "OBSERVE",
      arguments: {},
    });
    expect(conflictRes).toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_CONFLICT" } });

    // Release slow MOVE commit so test cleans up cleanly
    revision += 1;
    releaseCommit(Response.json({ ok: true, idempotent: false, revision, sequence: seqBeforeBlocked + 1 }));
    const moveRes = await blockedMovePromise;
    expect(moveRes).toMatchObject({ ok: true });
  });

  it("sets NOEMA_COMMAND_RECEIPTS = '1' in wrangler.toml [vars]", () => {
    const workerRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const wrangler = readFileSync(resolve(workerRoot, "wrangler.toml"), "utf8");
    expect(wrangler).toMatch(/\[vars\][\s\S]*?NOEMA_COMMAND_RECEIPTS\s*=\s*"1"/);
  });
});
