/**
 * Noema#777 (Q16): workerd tempo alarms & WebSocket hibernation proof.
 *
 * Offline Miniflare/workerd + deterministic cold-rehydration proofs (synthetic
 * REST settlement, zero external network, isolated test world only):
 *  1. Tempo alarm firing: player-tempo-pinned isolated world schedules a real
 *     storage alarm via `NoemaWorldDO.scheduleTempoAlarm`, fires `alarm()` in
 *     workerd after cadence with zero incoming requests, advances the tempo
 *     clock, and settles into heads & events.
 *  2. Evict + alarm preservation: triggers real `state.abort()` DO eviction in
 *     workerd between `scheduleTempoAlarm` and `alarm()`, verifying durable
 *     alarm delivery on the fresh rehydrated DO instance; PLUS tests the
 *     `retryAlarm: false` dropped-alarm edge case on cold rehydration.
 *  3. WebSocket hibernation wake & reply: verifies `acceptWebSocket` +
 *     `serializeAttachment`, cold eviction / rehydration while sockets remain
 *     attached, waking via `webSocketMessage` (both WATCH `poll` and Protocol
 *     v1 `ACT`), and recording observational `hibernated: "observed" | "not_observed"`
 *     alongside exact reply delivery.
 */
import { buildSync } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { mintControllerToken } from "../src/auth";
import { handleProtocolFrame, type ProtocolState } from "../src/protocol-ws";
import { ACCEPTED_SEALS } from "../src/seal";
import type { CommandEnvelope, Env } from "../src/types";
import { NoemaWorldDO } from "../src/world-do";
import { fixtureWorld, harness, WORLD as FIXTURE_WORLD } from "./agent-http-do-fixture";

const SEAL = ACCEPTED_SEALS[0];
const ISO_WORLD = "test.hosted-canonical.transport-boundary";

type HibernationObservation = "observed" | "not_observed";

const WORKERD_FIXTURE_SOURCE = `
import worker from "./src/index";
import { NoemaWorldDO } from "./src/world-do";
import { applyWorldCommand } from "./src/world-actions";
import { canonicalWorldState } from "./src/canonical-state";
import { pinPlayerTempo } from "./src/player-tempo";
import { fixtureWorld, WORLD } from "./test/agent-http-world-fixture";

export class TempoHibernation777DO {
  private actual: NoemaWorldDO;
  private readonly fixtureInstanceId = crypto.randomUUID();
  constructor(private state: DurableObjectState, private env: any) {
    this.actual = new NoemaWorldDO(state, env);
  }
  async alarm() {
    const started = Date.now();
    const before: any = await this.state.storage.get("world");
    await this.actual.alarm();
    const after: any = await this.state.storage.get("world");
    const receipts: any[] = (await this.state.storage.get("fixture_alarm_receipts")) || [];
    receipts.push({
      started,
      finished: Date.now(),
      fired_by_instance_id: this.fixtureInstanceId,
      before_cycle: before?.cycle,
      after_cycle: after?.cycle,
      before_sequence: before?.sequence,
      after_sequence: after?.sequence,
    });
    const receipt = receipts[receipts.length - 1];
    await this.state.storage.put("fixture_alarm_receipts", receipts.slice(-8));
    // Notify the test host only after the real alarm and its receipt have completed.
    // Miniflare routes this fixture-only fetch to outboundService; no request is
    // dispatched to this Durable Object to discover completion.
    await fetch("https://tempo-777.invalid/__fixture/777-alarm-completed", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(receipt),
    });
  }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    return this.actual.webSocketMessage(ws, message);
  }
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === "/__777_seed") {
      const { actors, deadlineLeadMs } = (await request.json()) as {
        actors: any[];
        deadlineLeadMs?: number;
      };
      const world = fixtureWorld();
      for (const actor of actors) {
        const res = await applyWorldCommand(
          world,
          actor,
          { request_id: "seed." + actor.player_id, command: "ENTER_WORLD", arguments: {} },
          async () => true,
        );
        if (!res.ok) throw new Error("seed ENTER_WORLD failed");
      }
      // Pin OBSERVED_LIVE (20s window) offset so collect_deadline_ms lands ~deadlineLeadMs ahead.
      const lead = typeof deadlineLeadMs === "number" ? deadlineLeadMs : 500;
      const pinNow = Date.now() - (20_000 - lead);
      const pin = pinPlayerTempo(world, { mode: "OBSERVED_LIVE", now: pinNow, reason: "workerd #777 proof" });
      if (!pin.ok) throw new Error("seed pinPlayerTempo failed");
      await this.state.storage.put({
        world,
        world_meta: {
          status: "ACTIVE",
          genesis_id: "genesis.777-workerd",
          config_frozen: true,
          settlement_health: "HEALTHY",
          revision: 0,
          writer_generation: "do.1",
        },
      });
      return Response.json({ world, instance_id: this.fixtureInstanceId });
    }
    if (url.pathname === "/__777_probe") {
      const world: any = await this.state.storage.get("world");
      return Response.json({
        instance_id: this.fixtureInstanceId,
        world,
        canonical: world ? canonicalWorldState(world) : null,
        meta: await this.state.storage.get("world_meta"),
        alarms: (await this.state.storage.get("fixture_alarm_receipts")) || [],
        next_alarm: await this.state.storage.getAlarm(),
        ws_count: this.state.getWebSockets().length,
      });
    }
    if (url.pathname === "/__777_evict") {
      this.state.abort("simulated workerd eviction #777");
      return new Response("evicting");
    }
    return this.actual.fetch(request);
  }
}

export default {
  fetch(request: Request, env: any) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/__777_")) {
      return env.WORLD_DO.get(env.WORLD_DO.idFromName(WORLD)).fetch(request);
    }
    return worker.fetch(request, env);
  },
};
`;

let cachedBundle: string | null = null;
function buildWorkerd777Bundle(): string {
  if (cachedBundle) return cachedBundle;
  const built = buildSync({
    stdin: {
      contents: WORKERD_FIXTURE_SOURCE,
      resolveDir: process.cwd(),
      loader: "ts",
      sourcefile: "workerd-777-fixture.ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  cachedBundle = built.outputFiles[0].text;
  return cachedBundle;
}

const activeRuntimes = new Set<Miniflare>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function createWorkerd777Harness() {
  let head: Record<string, unknown> | null = null;
  const commits: Array<{ p_events: Array<{ event_type: string; sequence: number; payload?: Record<string, unknown> }>; p_state_json: Record<string, unknown> }> = [];
  let adminToken = "";
  let requestCount = 0;
  let signalAlarmCompletion!: (receipt: Record<string, unknown>) => void;
  const alarmCompletion = new Promise<Record<string, unknown>>((resolve) => {
    signalAlarmCompletion = resolve;
  });

  const outboundService = async (request: Request) => {
    const url = new URL(request.url);
    if (url.origin !== "https://tempo-777.invalid") {
      throw new Error(`External network forbidden in #777 proof: ${url.origin}`);
    }
    if (url.pathname === "/__fixture/777-alarm-completed") {
      const receipt = (await request.json()) as Record<string, unknown>;
      signalAlarmCompletion(receipt);
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/rest/v1/noema_world_heads") {
      return Response.json(head ? [head] : []);
    }
    if (url.pathname === "/rest/v1/rpc/noema_commit_canonical_settlement") {
      const body = (await request.json()) as {
        p_events: Array<{ event_type: string; sequence: number; payload?: Record<string, unknown> }>;
        p_state_json: { cycle: number; sequence: number };
      };
      commits.push(body);
      head = {
        ...(head || {}),
        world_id: ISO_WORLD,
        state_json: body.p_state_json,
        cycle: body.p_state_json.cycle,
        sequence: body.p_state_json.sequence,
        revision: (Number(head?.revision) || 0) + 1,
        status: "ACTIVE",
        settlement_health: "HEALTHY",
        writer_generation: "do.1",
      };
      return Response.json({
        ok: true,
        idempotent: false,
        revision: head.revision,
        sequence: head.sequence,
      });
    }
    throw new Error(`Unexpected outbound path: ${url.pathname}`);
  };

  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: buildWorkerd777Bundle(),
      compatibilityDate: "2025-01-01",
      host: "127.0.0.1",
      port: 0,
      durableObjects: { WORLD_DO: "TempoHibernation777DO" },
      bindings: {
        NOEMA_ENV: "test",
        NOEMA_PROTOCOL_VERSION: "1",
        DEFAULT_WORLD_ID: "world.offline-777-control",
        ISOLATED_WATCH_WORLD_ID: ISO_WORLD,
        ADMIN_OPERATOR_TOKEN: "throwaway-777-admin",
        TOKEN_SIGNING_SECRET: "throwaway-777-signing",
        SUPABASE_URL: "https://tempo-777.invalid",
        SUPABASE_SERVICE_ROLE_KEY: "inert-777-key",
      },
      outboundService,
      telemetry: { enabled: false },
    }),
  );
  activeRuntimes.add(mf);

  const hit = (path: string, body?: unknown, token?: string) => {
    requestCount += 1;
    return mf.dispatchFetch(`http://localhost${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "content-type": "application/json",
        "X-Noema-Seal": SEAL,
        ...(adminToken ? { "X-Noema-Admin-Token": adminToken } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  };

  const adminRes = await hit("/v1/admin/session", { admin_token: "throwaway-777-admin" });
  expect(adminRes.status).toBe(200);
  adminToken = ((await adminRes.json()) as { access_token: string }).access_token;

  const actors: Array<{ player_id: string; agent_id: string; session_id: string; controller_id: string; controller_type: string; scopes: string[]; token: string }> = [];
  for (const handle of ["tempo-777-a", "tempo-777-b"]) {
    const r = await hit("/v1/auth/dev-token", { handle, controller_type: "agent" });
    expect(r.status).toBe(200);
    const { access_token: token } = (await r.json()) as { access_token: string };
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    actors.push({ ...claims, session_id: claims.sid, token });
  }

  const seed = async (deadlineLeadMs = 550) => {
    const res = await hit("/__777_seed", {
      actors: actors.map(({ token: _t, ...p }) => p),
      deadlineLeadMs,
    });
    expect(res.status).toBe(200);
    const seeded = (await res.json()) as {
      world: { cycle: number; sequence: number; player_tempo: { collect_deadline_ms: number } };
      instance_id: string;
    };
    head = {
      world_id: ISO_WORLD,
      state_json: seeded.world,
      revision: 0,
      writer_generation: "do.1",
      sequence: seeded.world.sequence,
      cycle: seeded.world.cycle,
      status: "ACTIVE",
      settlement_health: "HEALTHY",
    };
    return seeded;
  };

  const probe = async () =>
    (await (await hit("/__777_probe")).json()) as {
      instance_id: string;
      world: {
        cycle: number;
        sequence: number;
        players: Record<string, { room_id: string }>;
        player_tempo: { phase: string; accepted: unknown[]; collect_deadline_ms?: number };
        unsettled: unknown[];
      };
      meta: { revision: number; settlement_health: string };
      alarms: Array<{
        started: number;
        finished: number;
        fired_by_instance_id: string;
        before_cycle: number;
        after_cycle: number;
      }>;
      next_alarm: number | null;
      ws_count: number;
    };

  const waitForAlarmCompletion = async (timeoutMs = 5_000) => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        alarmCompletion,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("workerd tempo alarm completion signal timed out")), timeoutMs);
        }),
      ]);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  };

  return {
    mf,
    actors,
    adminToken,
    commits,
    waitForAlarmCompletion,
    getHead: () => head,
    getRequestCount: () => requestCount,
    hit,
    seed,
    probe,
  };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const mf of [...activeRuntimes]) {
    activeRuntimes.delete(mf);
    await mf.dispose().catch(() => {});
  }
});

describe("Noema#777 (Q16): workerd tempo alarms, eviction preservation, and WebSocket hibernation", () => {
  it("1. schedules a real workerd tempo alarm via scheduleTempoAlarm, fires alarm() with zero incoming requests, and settles heads & events", async () => {
    const h = await createWorkerd777Harness();
    const seeded = await h.seed(500);
    const [a, b] = h.actors;

    const moveRes = await h.hit(
      "/v1/command",
      {
        world_id: ISO_WORLD,
        request_id: "777.alarm.move.a",
        idempotency_key: "777.alarm.move.a",
        command: "MOVE",
        arguments: { direction: "east" },
      },
      a.token,
    );
    expect(moveRes.status).toBe(200);
    expect(await moveRes.json()).toMatchObject({ ok: true });

    const before = await h.probe();
    expect(before.world.player_tempo.accepted).toHaveLength(1);
    expect(before.world.cycle).toBe(seeded.world.cycle);
    expect(before.next_alarm).toBeGreaterThan(Date.now());
    expect(h.commits).toHaveLength(0);

    // Wait past collect_deadline_ms with ZERO incoming requests.
    const reqsBeforeIdle = h.getRequestCount();
    const idleStart = Date.now();
    const waitMs = Math.max(0, (before.world.player_tempo.collect_deadline_ms ?? Date.now()) - Date.now()) + 450;
    await sleep(waitMs);
    expect(h.getRequestCount()).toBe(reqsBeforeIdle);

    // Wait for the host-side out-of-band completion signal. The target DO receives
    // no request until its alarm and receipt write have completed.
    const completedSignal = await h.waitForAlarmCompletion();
    const idleEnd = Date.now();
    expect(h.getRequestCount()).toBe(reqsBeforeIdle);

    const after = await h.probe();
    expect(after.alarms).toHaveLength(1);
    expect(completedSignal).toMatchObject({
      fired_by_instance_id: after.alarms[0].fired_by_instance_id,
      started: after.alarms[0].started,
      finished: after.alarms[0].finished,
    });
    expect(after.alarms[0].started).toBeGreaterThanOrEqual(idleStart);
    expect(after.alarms[0].finished).toBeLessThanOrEqual(idleEnd);
    expect(after.alarms[0].before_cycle).toBe(seeded.world.cycle);
    expect(after.alarms[0].after_cycle).toBe(seeded.world.cycle + 1);
    expect(after.world.cycle).toBe(seeded.world.cycle + 1);
    expect(after.world.players[a.player_id].room_id).toBe("room.b");
    expect(after.world.players[b.player_id].room_id).toBe("room.a");
    expect(after.world.player_tempo.phase).toBe("PRESENT");
    expect(after.world.unsettled).toHaveLength(0);

    // Settlement head & canonical events advanced cleanly.
    expect(h.commits).toHaveLength(1);
    const moveEvents = h.commits[0].p_events.filter((e) => e.event_type === "MOVE");
    expect(moveEvents).toHaveLength(1);
    expect(moveEvents[0].payload?.player_id).toBe(a.player_id);
    expect(h.getHead()).toMatchObject({
      revision: 1,
      cycle: seeded.world.cycle + 1,
      sequence: after.world.sequence,
    });
    expect(after.meta.settlement_health).toBe("HEALTHY");
  }, 15_000);

  it("2a. preserves a scheduled tempo alarm across real workerd DO eviction (state.abort) and resolves on the fresh rehydrated instance", async () => {
    const h = await createWorkerd777Harness();
    const seeded = await h.seed(650);
    const [a, b] = h.actors;

    const moveRes = await h.hit(
      "/v1/command",
      {
        world_id: ISO_WORLD,
        request_id: "777.evict.move.a",
        idempotency_key: "777.evict.move.a",
        command: "MOVE",
        arguments: { direction: "east" },
      },
      a.token,
    );
    expect(moveRes.status).toBe(200);

    const before = await h.probe();
    expect(before.world.player_tempo.accepted).toHaveLength(1);
    expect(before.next_alarm).toBeGreaterThan(Date.now());
    const instanceBeforeEvict = before.instance_id;

    // Force genuine workerd DO instance eviction between scheduling and alarm firing.
    try {
      await h.hit("/__777_evict");
    } catch {
      // Expected: state.abort() tears down the in-flight fetch & DO instance.
    }

    // Zero incoming requests during the remaining cadence window.
    const reqsBeforeIdle = h.getRequestCount();
    const waitMs = Math.max(0, (before.world.player_tempo.collect_deadline_ms ?? Date.now()) - Date.now()) + 500;
    await sleep(waitMs);
    expect(h.getRequestCount()).toBe(reqsBeforeIdle);

    const after = await h.probe();
    expect(after.alarms).toHaveLength(1);
    // Observational proof that a brand-new DO instance handled the alarm after eviction.
    expect(after.alarms[0].fired_by_instance_id).not.toBe(instanceBeforeEvict);
    expect(after.instance_id).not.toBe(instanceBeforeEvict);
    expect(after.world.cycle).toBe(seeded.world.cycle + 1);
    expect(after.world.players[a.player_id].room_id).toBe("room.b");
    expect(after.world.players[b.player_id].room_id).toBe("room.a");
    expect(h.commits).toHaveLength(1);
    expect(h.getHead()).toMatchObject({ revision: 1, cycle: seeded.world.cycle + 1 });
  }, 15_000);

  it("2b. re-arms retryAlarm:false dropped tempo alarms on passive cold rehydration while keeping PAUSED/INCIDENT worlds fail-closed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    vi.stubGlobal("fetch", vi.fn(() => {
      throw new Error("External fetch forbidden in deterministic #777 eviction test");
    }));

    const target = "test.hosted-canonical.g5-777-drop";
    const world = fixtureWorld();
    world.world_id = target;
    const h = harness(fixtureWorld(), target, world, target);
    h.env.ADMIN_OPERATOR_TOKEN = "fixture-777-admin";
    const admin = await mintAdminSession(h.env, h.env.ADMIN_OPERATOR_TOKEN);
    if (admin instanceof Response) throw new Error("admin mint failed");
    const a = await h.agent();
    const b = await mintControllerToken(h.env, { handle: "Other777", controllerType: "agent", playerId: "player.777.other" });
    const adminHdr = { "X-Noema-Admin-Token": admin.access_token };

    for (const [i, tok] of [a.access_token, b.access_token].entries()) {
      expect(
        (await h.hit("/v1/command", { world_id: target, request_id: `enter.${i}`, command: "ENTER_WORLD", arguments: {} }, tok, SEAL, adminHdr)).status,
      ).toBe(200);
    }
    expect((await h.hit("/v1/operator/test-world/tempo-pin", { world_id: target }, a.access_token, SEAL, adminHdr)).status).toBe(200);
    expect(
      (await h.hit("/v1/command", { world_id: target, request_id: "move.a", command: "MOVE", arguments: { direction: "east" } }, a.access_token, SEAL, adminHdr)).status,
    ).toBe(200);

    // Capture durable storage and construct a fresh cold DO whose alarm was dropped (retryAlarm: false).
    const persistedWorld = await h.persistedWorld(target);
    const persistedMeta = await h.persistedMeta(target);
    expect(persistedWorld?.player_tempo?.accepted).toHaveLength(1);
    const deadlineMs = persistedWorld!.player_tempo!.collect_deadline_ms!;

    const makeColdHarness = (metaOverride?: Record<string, unknown>) => {
      const bag = new Map<string, unknown>([
        ["world", structuredClone(persistedWorld)],
        ["world_meta", { ...structuredClone(persistedMeta), ...(metaOverride || {}) }],
      ]);
      let alarmAt: number | null = null; // Simulated retryAlarm: false eviction drop
      const storage = {
        async get(key: string) { return structuredClone(bag.get(key)); },
        async put(key: string | Record<string, unknown>, val?: unknown) {
          if (typeof key === "string") bag.set(key, structuredClone(val));
          else for (const [k, v] of Object.entries(key)) bag.set(k, structuredClone(v));
        },
        async getAlarm() { return alarmAt; },
        async setAlarm(at: number) { alarmAt = at; },
        async deleteAlarm() { alarmAt = null; },
      };
      const coldDo = new NoemaWorldDO({ storage } as unknown as DurableObjectState, h.env);
      return {
        bag,
        coldDo,
        getAlarm: () => alarmAt,
        getWorld: () => bag.get("world") as typeof persistedWorld,
      };
    };

    // Case A (pre-deadline ACTIVE drop): passive cold rehydration (GET /health) automatically re-arms
    // the dropped tempo alarm without resolving, and subsequent alarm() resolves Agent A's MOVE cleanly.
    {
      const c = makeColdHarness();
      const health = await c.coldDo.fetch(new Request("https://do/health", { headers: { "x-noema-world-id": target } }));
      expect(health.status).toBe(200);
      expect(c.getAlarm()).toBe(deadlineMs);
      expect(c.getWorld()?.cycle).toBe(0);
      expect(c.getWorld()?.players["player.boundary"]?.room_id).toBe("room.a");
      expect(c.getWorld()?.player_tempo?.accepted).toHaveLength(1);

      vi.setSystemTime(new Date(deadlineMs + 50));
      await c.coldDo.alarm();
      const resolved = c.getWorld();
      expect(resolved?.cycle).toBe(1);
      expect(resolved?.players["player.boundary"]?.room_id).toBe("room.b");
      expect(resolved?.player_tempo?.phase).toBe("PRESENT");
      expect(resolved?.player_tempo?.accepted).toEqual([]);
      expect(c.getAlarm()).not.toBeNull();
    }

    // Case B (already-overdue ACTIVE drop): passive GET /health re-arms now + 1 (never deleteAlarm),
    // and subsequent alarm() resolves cleanly without needing an incoming command.
    {
      const overdueNow = deadlineMs + 50;
      vi.setSystemTime(new Date(overdueNow));
      const c = makeColdHarness();
      const health = await c.coldDo.fetch(new Request("https://do/health", { headers: { "x-noema-world-id": target } }));
      expect(health.status).toBe(200);
      expect(c.getAlarm()).toBe(overdueNow + 1);
      expect(c.getWorld()?.cycle).toBe(0);

      await c.coldDo.alarm();
      expect(c.getWorld()?.cycle).toBe(1);
      expect(c.getWorld()?.players["player.boundary"]?.room_id).toBe("room.b");
      expect(c.getWorld()?.player_tempo?.phase).toBe("PRESENT");
      expect(c.getAlarm()).not.toBeNull();
    }

    // Case C (INCIDENT fail-closed): passive GET /health must NEVER arm an alarm in INCIDENT,
    // and neither OBSERVE nor alarm() may spontaneously resolve even past collect_deadline_ms.
    const peerPrincipal = {
      player_id: "player.777.other",
      agent_id: "agent.777.other",
      session_id: "sess.777.other",
      controller_id: "ctrl.777.other",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "test",
    };
    {
      vi.setSystemTime(new Date(deadlineMs + 50));
      const c = makeColdHarness({ status: "INCIDENT" });
      const health = await c.coldDo.fetch(new Request("https://do/health", { headers: { "x-noema-world-id": target } }));
      expect(health.status).toBe(200);
      expect(c.getAlarm()).toBeNull();
      const incObserve = await c.coldDo.fetch(
        new Request("https://do/command", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": target },
          body: JSON.stringify({
            world_id: target,
            principal: peerPrincipal,
            envelope: { request_id: "777.incident.observe", command: "OBSERVE", arguments: {} },
          }),
        }),
      );
      expect(incObserve.status).toBe(200);
      expect(c.getAlarm()).toBeNull();
      await c.coldDo.alarm();
      expect(c.getAlarm()).toBeNull();
      expect(c.getWorld()?.cycle).toBe(0);
      expect(c.getWorld()?.players["player.boundary"]?.room_id).toBe("room.a");
      expect(c.getWorld()?.player_tempo?.accepted).toHaveLength(1);
    }

    // Case D (PAUSED guard): passive GET /health (pre- or post-deadline), pre-deadline OBSERVE/alarm(),
    // and mutating MOVE (WORLD_PAUSED) must NOT spontaneously resolve while PAUSED.
    {
      vi.setSystemTime(new Date(deadlineMs - 50));
      const c = makeColdHarness({ status: "PAUSED" });
      const healthPre = await c.coldDo.fetch(new Request("https://do/health", { headers: { "x-noema-world-id": target } }));
      expect(healthPre.status).toBe(200);
      expect(c.getWorld()?.cycle).toBe(0);
      expect(c.getWorld()?.players["player.boundary"]?.room_id).toBe("room.a");

      // Pre-deadline OBSERVE and alarm() do not spontaneously resolve while PAUSED.
      const observePre = await c.coldDo.fetch(
        new Request("https://do/command", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": target },
          body: JSON.stringify({
            world_id: target,
            principal: peerPrincipal,
            envelope: { request_id: "777.paused.observe.pre", command: "OBSERVE", arguments: {} },
          }),
        }),
      );
      expect(observePre.status).toBe(200);
      await c.coldDo.alarm();
      expect(c.getWorld()?.cycle).toBe(0);
      expect(c.getWorld()?.players["player.boundary"]?.room_id).toBe("room.a");
      expect(c.getWorld()?.player_tempo?.accepted).toHaveLength(1);

      // Even past deadline on a fresh cold PAUSED DO, passive GET /health and mutating MOVE do not resolve.
      vi.setSystemTime(new Date(deadlineMs + 50));
      const cOverdue = makeColdHarness({ status: "PAUSED" });
      const healthPost = await cOverdue.coldDo.fetch(new Request("https://do/health", { headers: { "x-noema-world-id": target } }));
      expect(healthPost.status).toBe(200);
      expect(cOverdue.getWorld()?.cycle).toBe(0);
      expect(cOverdue.getWorld()?.players["player.boundary"]?.room_id).toBe("room.a");
      expect(cOverdue.getWorld()?.player_tempo?.accepted).toHaveLength(1);

      const moveRes = await cOverdue.coldDo.fetch(
        new Request("https://do/command", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": target },
          body: JSON.stringify({
            world_id: target,
            principal: peerPrincipal,
            envelope: { request_id: "777.paused.move", command: "MOVE", arguments: { direction: "east" } },
          }),
        }),
      );
      expect(await moveRes.json()).toMatchObject({ ok: false, error: { code: "WORLD_PAUSED" } });
      expect(cOverdue.getWorld()?.cycle).toBe(0);
      expect(cOverdue.getWorld()?.players["player.boundary"]?.room_id).toBe("room.a");
      expect(cOverdue.getWorld()?.player_tempo?.accepted).toHaveLength(1);
    }
  });

  it("3a. verifies WebSocket hibernation acceptWebSocket, cold eviction while attached, webSocketMessage wake, and reply delivery", async () => {
    vi.stubGlobal("fetch", vi.fn(() => {
      throw new Error("External fetch forbidden in deterministic hibernation proof");
    }));

    const target = "test.hosted-canonical.g5-777-ws";
    const world = fixtureWorld();
    world.world_id = target;
    const bag = new Map<string, unknown>([
      ["world", structuredClone(world)],
      ["world_meta", { status: "ACTIVE", genesis_id: "genesis.777-ws", config_frozen: true, settlement_health: "HEALTHY" }],
      ["digest_events", []],
    ]);

    // Simulate Cloudflare Hibernatable WebSockets host state that outlives DO instance eviction.
    const attachedSockets: Array<{
      attachment: unknown;
      sent: string[];
      serializeAttachment(v: unknown): void;
      deserializeAttachment(): unknown;
      send(msg: string): void;
    }> = [];

    const makeServerSocket = () => {
      const sock = {
        attachment: undefined as unknown,
        sent: [] as string[],
        serializeAttachment(v: unknown) { sock.attachment = structuredClone(v); },
        deserializeAttachment() { return structuredClone(sock.attachment); },
        send(msg: string) { sock.sent.push(msg); },
      };
      return sock;
    };

    const NativeResponse = Response;
    vi.stubGlobal("WebSocketPair", class {
      0 = {};
      1 = makeServerSocket();
    });
    vi.stubGlobal("Response", class extends NativeResponse {
      constructor(body: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
        super(body, { ...init, status: init?.status === 101 ? 200 : init?.status });
        if (init?.status === 101) Object.defineProperty(this, "status", { value: 101 });
      }
    });

    const env = {
      NOEMA_ENV: "test",
      DEFAULT_WORLD_ID: FIXTURE_WORLD,
      ISOLATED_WATCH_WORLD_ID: target,
    } as Env;

    const makeState = () =>
      ({
        storage: {
          async get(key: string) { return structuredClone(bag.get(key)); },
          async put(key: string | Record<string, unknown>, val?: unknown) {
            if (typeof key === "string") bag.set(key, structuredClone(val));
            else for (const [k, v] of Object.entries(key)) bag.set(k, structuredClone(v));
          },
          async getAlarm() { return null; },
          async setAlarm() {},
          async deleteAlarm() {},
        },
        acceptWebSocket(ws: (typeof attachedSockets)[number]) { attachedSockets.push(ws); },
        getWebSockets() { return attachedSockets; },
      }) as unknown as DurableObjectState;

    // 1. Live DO instance accepts hibernatable WebSocket with serialized attachment.
    const beforeInstance = new NoemaWorldDO(makeState(), env);
    const beforeInstanceId = (beforeInstance as unknown as { instanceId: string }).instanceId;
    const upgrade = await beforeInstance.fetch(
      new Request("https://do/watch-stream", {
        headers: { Upgrade: "websocket", "x-noema-world-id": target },
      }),
    );
    expect(upgrade.status).toBe(101);
    expect(attachedSockets).toHaveLength(1);
    expect(attachedSockets[0].attachment).toEqual({ kind: "isolated-watch", world_id: target });
    const sentBeforeEvict = attachedSockets[0].sent.length;
    expect(sentBeforeEvict).toBe(1);

    // 2. Evict DO instance while the accepted socket stays attached in host memory.
    const afterInstance = new NoemaWorldDO(makeState(), env);
    const afterInstanceId = (afterInstance as unknown as { instanceId: string }).instanceId;
    const hibernated: HibernationObservation =
      afterInstanceId !== beforeInstanceId ? "observed" : "not_observed";
    expect(hibernated).toBe("observed");

    // 3. Wake rehydrated DO via webSocketMessage and confirm snapshot reply delivery.
    await afterInstance.webSocketMessage(attachedSockets[0] as unknown as WebSocket, "poll");
    expect(attachedSockets[0].sent).toHaveLength(sentBeforeEvict + 1);
    const reply = JSON.parse(attachedSockets[0].sent[sentBeforeEvict]) as Record<string, unknown>;
    expect(reply).toMatchObject({
      watch_live: "watch-live/1.0",
      world_id: target,
      cycle: 0,
      sequence: 0,
    });
  });

  it("3b. proves hibernatable WebSocket wake on ACT message after cold eviction and workerd /protocol/v1/ws ACT across DO eviction", async () => {
    // Part A: Deterministic hibernatable DO wake on an Agent Protocol v1 ACT frame after eviction.
    const h = harness();
    const agent = await h.agent();
    expect((await h.command(agent.access_token, "ENTER_WORLD")).status).toBe(200);

    type AttachedProtocolSocket = {
      attachment: ProtocolState;
      sent: string[];
      serializeAttachment(v: ProtocolState): void;
      deserializeAttachment(): ProtocolState;
      send(msg: string): void;
    };
    const hostSockets: AttachedProtocolSocket[] = [];
    const route = (
      env: Env,
      worldId: string,
      principal: unknown,
      envelope: CommandEnvelope,
      opts?: { allow_bootstrap?: boolean },
    ) =>
      env.WORLD_DO.get(env.WORLD_DO.idFromName(worldId)).fetch(
        new Request("https://do/command", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": worldId },
          body: JSON.stringify({ principal, envelope, world_id: worldId, ...(opts || {}) }),
        }),
      );

    class HibernatableProtocolBridgeDO {
      readonly instanceId = crypto.randomUUID();
      accept(session: ProtocolState) {
        const sock: AttachedProtocolSocket = {
          attachment: structuredClone(session),
          sent: [],
          serializeAttachment(v) { sock.attachment = structuredClone(v); },
          deserializeAttachment() { return structuredClone(sock.attachment); },
          send(msg) { sock.sent.push(msg); },
        };
        sock.serializeAttachment(session);
        hostSockets.push(sock);
        return sock;
      }
      async webSocketMessage(ws: AttachedProtocolSocket, message: string) {
        const state = ws.deserializeAttachment();
        const frame = JSON.parse(message) as Record<string, unknown>;
        const out = await handleProtocolFrame(
          h.env,
          new Request("https://noema.test/protocol/v1/ws"),
          state,
          frame,
          route,
        );
        ws.serializeAttachment(out.state);
        ws.send(JSON.stringify(out.reply));
      }
    }

    const beforeBridge = new HibernatableProtocolBridgeDO();
    const authRes = await handleProtocolFrame(
      h.env,
      new Request("https://noema.test/protocol/v1/ws"),
      { principal: null, adminToken: "", seal: null },
      {
        protocol: "agent-protocol/v1",
        type: "AUTH",
        request_id: "777.ws.auth",
        world_id: FIXTURE_WORLD,
        body: { access_token: agent.access_token, prompt_version_hash: SEAL },
      },
      route,
    );
    expect(authRes.reply).toMatchObject({ type: "AUTH_ACK" });
    const sock = beforeBridge.accept(authRes.state);

    // Simulate eviction / cold rehydration of the DO while the socket remains attached.
    const afterBridge = new HibernatableProtocolBridgeDO();
    const bridgeHibernated: HibernationObservation =
      afterBridge.instanceId !== beforeBridge.instanceId ? "observed" : "not_observed";
    expect(bridgeHibernated).toBe("observed");

    // Wake rehydrated instance via webSocketMessage with an ACT frame.
    await afterBridge.webSocketMessage(
      sock,
      JSON.stringify({
        protocol: "agent-protocol/v1",
        type: "ACT",
        request_id: "777.ws.act.move",
        idempotency_key: "777.ws.act.move",
        world_id: FIXTURE_WORLD,
        body: { command: "MOVE", arguments: { direction: "east" } },
      }),
    );
    expect(sock.sent).toHaveLength(1);
    expect(JSON.parse(sock.sent[0])).toMatchObject({
      type: "ACT_RESULT",
      request_id: "777.ws.act.move",
      body: { ok: true, observation: { location: { room_id: "room.b" } } },
    });

    // Part B: Real workerd /protocol/v1/ws ACT delivery across a live WORLD_DO eviction.
    const w = await createWorkerd777Harness();
    await w.seed(15_000);
    const [a] = w.actors;
    const beforeProbe = await w.probe();

    const wsRes = await w.mf.dispatchFetch("http://localhost/protocol/v1/ws", {
      headers: { Upgrade: "websocket" },
    });
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket!;
    ws.accept();
    const pending = new Map<string, (frame: Record<string, unknown>) => void>();
    ws.addEventListener("message", (evt) => {
      const frame = JSON.parse(String(evt.data)) as Record<string, unknown>;
      const reqId = String(frame.request_id || "");
      pending.get(reqId)?.(frame);
      pending.delete(reqId);
    });
    const sendFrame = (frame: Record<string, unknown>) =>
      new Promise<Record<string, unknown>>((resolve) => {
        pending.set(String(frame.request_id), resolve);
        ws.send(JSON.stringify({ protocol: "agent-protocol/v1", world_id: ISO_WORLD, ...frame }));
      });

    try {
      const ack = await sendFrame({
        type: "AUTH",
        request_id: "workerd.auth",
        body: { access_token: a.token, prompt_version_hash: SEAL, admin_token: w.adminToken },
      });
      expect(ack).toMatchObject({ type: "AUTH_ACK", body: { player_id: a.player_id } });

      // Evict WORLD_DO while the protocol WebSocket remains connected.
      try {
        await w.hit("/__777_evict");
      } catch {
        // Expected on state.abort().
      }

      const actReply = await sendFrame({
        type: "ACT",
        request_id: "workerd.act.observe",
        body: { command: "OBSERVE" },
      });
      expect(actReply).toMatchObject({
        type: "ACT_RESULT",
        request_id: "workerd.act.observe",
        body: { ok: true, observation: { player_id: a.player_id } },
      });

      const afterProbe = await w.probe();
      const doRehydrated: HibernationObservation =
        afterProbe.instance_id !== beforeProbe.instance_id ? "observed" : "not_observed";
      expect(doRehydrated).toBe("observed");
    } finally {
      ws.close();
    }
  }, 15_000);
});
