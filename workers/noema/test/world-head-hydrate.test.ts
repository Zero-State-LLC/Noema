/**
 * R1: world-head reads must not use select=* or pull canonical_state_json.
 * Meta reads skip state_json; state is fetched only when a restore needs it.
 * 5xx / 57014 back off with jitter and open a circuit; they are not "no head".
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commitAdoptedLiveHead,
  getWorldHead,
  readWorldHead,
  resetWorldHeadReadCircuitForTests,
  configureWorldHeadReadForTests,
  worldAfterHeadRead,
  WORLD_HEAD_META_SELECT,
  WORLD_HEAD_STATE_SELECT,
  type WorldHead,
} from "../src/settle";
import type { Env } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import { harness, WORLD } from "./agent-http-do-fixture";

function emptyWorld(id = "world.test"): WorldRuntime {
  return {
    world_id: id,
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Hub",
        description: "Restored.",
        exits: [],
        entities: [],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

function env(): Env {
  return {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
  } as Env;
}

function headRow(overrides: Partial<WorldHead> = {}): WorldHead {
  const world = emptyWorld("world.perihelion-reach-3");
  world.sequence = 104569;
  return {
    world_id: "world.perihelion-reach-3",
    sequence: 104569,
    cycle: 12,
    status: "ACTIVE",
    settlement_health: "HEALTHY",
    state_json: world,
    revision: 54645,
    state_digest: "sha256:deadbeef",
    writer_generation: "do.1",
    ledger_head_digest: "sha256:ledger",
    ...overrides,
  };
}

function selectParam(url: string): string {
  return new URL(url).searchParams.get("select") || "";
}

function jsonRes(body: unknown, status = 200, extra?: { code?: string; message?: string }): Response {
  if (extra?.code) {
    return new Response(JSON.stringify({ code: extra.code, message: extra.message || "" }), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  resetWorldHeadReadCircuitForTests();
  configureWorldHeadReadForTests(null);
  vi.unstubAllGlobals();
});

describe("world head column selection", () => {
  it("never uses select=* and never asks for canonical_state_json", () => {
    expect(WORLD_HEAD_META_SELECT.includes("*")).toBe(false);
    expect(WORLD_HEAD_STATE_SELECT.includes("*")).toBe(false);
    expect(WORLD_HEAD_META_SELECT).not.toContain("canonical_state_json");
    expect(WORLD_HEAD_STATE_SELECT).not.toContain("canonical_state_json");
    expect(WORLD_HEAD_META_SELECT.split(",")).toEqual(
      expect.arrayContaining([
        "world_id",
        "sequence",
        "cycle",
        "revision",
        "writer_generation",
        "state_digest",
        "ledger_head_digest",
      ]),
    );
    expect(WORLD_HEAD_META_SELECT.split(",")).not.toContain("state_json");
    expect(WORLD_HEAD_STATE_SELECT.split(",")).toContain("state_json");
    expect(WORLD_HEAD_STATE_SELECT.startsWith(WORLD_HEAD_META_SELECT)).toBe(true);
  });

  it("meta mode fetches explicit columns without state_json", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      const row = headRow();
      delete (row as { state_json?: WorldRuntime }).state_json;
      return jsonRes([row]);
    }));
    const read = await readWorldHead(env(), "world.perihelion-reach-3", { mode: "meta" });
    expect(read).toEqual({ ok: true, head: expect.objectContaining({
      world_id: "world.perihelion-reach-3",
      sequence: 104569,
      revision: 54645,
      writer_generation: "do.1",
    }) });
    expect(urls).toHaveLength(1);
    expect(selectParam(urls[0])).toBe(WORLD_HEAD_META_SELECT);
    expect(selectParam(urls[0])).not.toContain("state_json");
    expect(urls[0]).not.toContain("select=*");
    expect(urls[0]).not.toContain("canonical_state_json");
  });

  it("state mode fetches state_json only when a restore needs the full snapshot", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return jsonRes([headRow()]);
    }));
    const read = await readWorldHead(env(), "world.perihelion-reach-3", { mode: "state" });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.head?.state_json?.rooms).toBeDefined();
      expect(read.head).not.toHaveProperty("canonical_state_json");
    }
    expect(selectParam(urls[0])).toBe(WORLD_HEAD_STATE_SELECT);
    expect(selectParam(urls[0])).toContain("state_json");
    expect(urls[0]).not.toContain("select=*");
    expect(urls[0]).not.toContain("canonical_state_json");
  });

  it("getWorldHead stays a state-mode convenience and still skips canonical_state_json", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return jsonRes([headRow()]);
    }));
    const head = await getWorldHead(env(), "world.perihelion-reach-3");
    expect(head?.state_json?.world_id).toBe("world.perihelion-reach-3");
    expect(selectParam(urls[0])).toBe(WORLD_HEAD_STATE_SELECT);
    expect(urls[0]).not.toContain("canonical_state_json");
  });

  it("a successful empty list is absence, not an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonRes([])));
    const read = await readWorldHead(env(), "world.missing", { mode: "meta" });
    expect(read).toEqual({ ok: true, head: null });
  });
});

describe("head-read 5xx / 57014 backoff and circuit breaker", () => {
  it("does not treat a 5xx as a missing head", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonRes({ message: "timeout" }, 504)));
    const read = await readWorldHead(env(), "world.perihelion-reach-3", { mode: "meta" });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.code).toBe("SETTLEMENT_RESYNC");
  });

  it("treats PostgREST 57014 statement timeout as a failed read, not absence", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      jsonRes(null, 500, { code: "57014", message: "canceling statement due to statement timeout" }),
    ));
    const read = await readWorldHead(env(), "world.perihelion-reach-3", { mode: "state" });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.code).toBe("SETTLEMENT_RESYNC");
  });

  it("opens a per-world circuit with exponential backoff and jitter, then fails fast", async () => {
    const now = { t: 1_000 };
    const sleeps: number[] = [];
    const randoms: number[] = [];
    configureWorldHeadReadForTests({
      now: () => now.t,
      sleep: async (ms) => { sleeps.push(ms); },
      random: () => {
        randoms.push(0.5);
        return 0.5;
      },
    });
    const fetchMock = vi.fn(async () => jsonRes({ message: "bad gateway" }, 502));
    vi.stubGlobal("fetch", fetchMock);

    const first = await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(first.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("SETTLEMENT_RESYNC");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const other = await readWorldHead(env(), "world.b", { mode: "meta" });
    expect(other.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // equal jitter: delay * (0.5 + 0.5 * 0.5) = 0.75 * base
    now.t = 1_000 + 749;
    await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    now.t = 1_000 + 750;
    const retried = await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(retried.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Second failure doubles the base (1s -> 2s) before jitter: 2000 * 0.75 = 1500
    now.t = 1_000 + 750 + 1499;
    await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    now.t = 1_000 + 750 + 1500;
    await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    expect(sleeps).toEqual([]);
    expect(randoms.length).toBeGreaterThan(0);
  });

  it("closes the circuit after a successful probe", async () => {
    const now = { t: 5_000 };
    configureWorldHeadReadForTests({
      now: () => now.t,
      sleep: async () => {},
      random: () => 1,
    });
    const fetchMock = vi.fn(async () => jsonRes({ message: "timeout" }, 504));
    vi.stubGlobal("fetch", fetchMock);
    await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now.t = 5_000 + 1_000;
    fetchMock.mockImplementation(async () => jsonRes([headRow()]));
    const recovered = await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(recovered).toEqual({ ok: true, head: expect.objectContaining({ revision: 54645 }) });

    const follow = await readWorldHead(env(), "world.a", { mode: "meta" });
    expect(follow.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("existence checks must not treat a failed head read as absence", () => {
  it("commitAdoptedLiveHead uses a meta read and refuses to adopt when the GET is 5xx", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: (init?.method || "GET").toUpperCase(), url });
      return jsonRes({ message: "timeout" }, 504);
    }));
    const committed = await commitAdoptedLiveHead(env(), {
      settlement_id: "settlement.adopt-live.world.perihelion-reach-3",
      writer_generation: "do.1",
      status: "ACTIVE",
      settlement_health: "HEALTHY",
      world: emptyWorld("world.perihelion-reach-3"),
    });
    expect(committed.ok).toBe(false);
    if (!committed.ok) expect(committed.code).toBe("SETTLEMENT_RESYNC");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(calls.some((c) => c.url.includes("noema_adopt_live_world_head"))).toBe(false);
    expect(selectParam(calls[0].url)).toBe(WORLD_HEAD_META_SELECT);
    expect(calls[0].url).not.toContain("canonical_state_json");
  });
});

describe("cold hydrate fail-closed", () => {
  it("does not bootstrap a configured world when the durable head read failed", () => {
    const fallback = emptyWorld("world.perihelion-reach-3");
    const failed = worldAfterHeadRead({
      stored: null,
      read: { ok: false, code: "SETTLEMENT_RESYNC" },
      fallback,
      supabaseConfigured: true,
    });
    expect(failed).toEqual({ ok: false, code: "SETTLEMENT_RESYNC" });
  });

  it("hydrates from state_json when the DO cache is cold and the head read succeeded", () => {
    const fallback = emptyWorld("world.fallback");
    const restored = worldAfterHeadRead({
      stored: null,
      read: { ok: true, head: headRow() },
      fallback,
      supabaseConfigured: true,
    });
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.world.world_id).toBe("world.perihelion-reach-3");
      expect(restored.world.sequence).toBe(104569);
    }
  });

  it("keeps a live DO copy and does not fetch-restore when storage already has the world", () => {
    const stored = emptyWorld("world.live");
    stored.sequence = 9;
    const kept = worldAfterHeadRead({
      stored,
      read: { ok: false, code: "SETTLEMENT_RESYNC" },
      fallback: emptyWorld("world.fallback"),
      supabaseConfigured: true,
    });
    expect(kept).toEqual({ ok: true, world: stored });
  });
});


function headUrls(calls: string[]): string[] {
  return calls.filter((url) => url.includes("/rest/v1/noema_world_heads"));
}

describe("hosted command head reads", () => {
  it("uses a meta head read on the hot path when the Durable Object cache is warm and aligned", async () => {
    const h = harness();
    const token = (await h.agent()).access_token;
    expect((await h.command(token, "ENTER_WORLD")).status).toBe(200);
    const before = (await h.persistedWorld())!;
    const urls: string[] = [];
    const commitBodies: Array<Record<string, unknown>> = [];
    h.env.SUPABASE_URL = "https://settlement.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "local-fixture-only-not-a-service-key";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      urls.push(url.pathname + url.search);
      if (url.origin !== "https://settlement.invalid") throw new Error("External network forbidden");
      if (url.pathname === "/rest/v1/noema_world_heads") {
        const row = {
          world_id: WORLD,
          sequence: before.sequence,
          cycle: before.cycle,
          revision: 0,
          status: "ACTIVE",
          settlement_health: "HEALTHY",
          writer_generation: "do.1",
          ledger_head_digest: "sha256:ledger",
        };
        return Response.json([row]);
      }
      if (url.pathname === "/rest/v1/rpc/noema_commit_canonical_settlement") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        commitBodies.push(body);
        return Response.json({ ok: true, revision: 1, sequence: body.p_state_json ? (body.p_state_json as WorldRuntime).sequence : before.sequence + 1, idempotent: false });
      }
      throw new Error(`Unexpected fake settlement route ${url.pathname}`);
    }));
    const moved = await h.command(token, "MOVE", { target_id: "east" });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ ok: true });
    const gets = headUrls(urls);
    expect(gets.length).toBeGreaterThan(0);
    expect(gets.every((url) => !url.includes("select=*"))).toBe(true);
    expect(gets.every((url) => !url.includes("canonical_state_json"))).toBe(true);
    expect(gets.every((url) => !url.includes("state_json"))).toBe(true);
    expect(gets.every((url) => url.includes(`select=${WORLD_HEAD_META_SELECT}`))).toBe(true);
    expect(commitBodies[0]?.p_allow_bootstrap).not.toBe(true);
  });

  it("fetches state_json only after a meta mismatch, never canonical_state_json", async () => {
    const h = harness();
    const token = (await h.agent()).access_token;
    expect((await h.command(token, "ENTER_WORLD")).status).toBe(200);
    const before = (await h.persistedWorld())!;
    const restored = structuredClone(before);
    restored.sequence = before.sequence + 10;
    const urls: string[] = [];
    h.env.SUPABASE_URL = "https://settlement.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "local-fixture-only-not-a-service-key";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      urls.push(url.pathname + url.search);
      if (url.pathname === "/rest/v1/noema_world_heads") {
        const select = url.searchParams.get("select") || "";
        if (select.includes("state_json")) {
          return Response.json([{
            world_id: WORLD,
            sequence: restored.sequence,
            cycle: restored.cycle,
            revision: 7,
            status: "ACTIVE",
            settlement_health: "HEALTHY",
            writer_generation: "do.1",
            state_json: restored,
          }]);
        }
        return Response.json([{
          world_id: WORLD,
          sequence: restored.sequence,
          cycle: restored.cycle,
          revision: 7,
          status: "ACTIVE",
          settlement_health: "HEALTHY",
          writer_generation: "do.1",
        }]);
      }
      if (url.pathname === "/rest/v1/rpc/noema_commit_canonical_settlement") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({ ok: true, revision: 8, sequence: (body.p_state_json as WorldRuntime).sequence, idempotent: false });
      }
      throw new Error(`Unexpected fake settlement route ${url.pathname}`);
    }));
    const moved = await h.command(token, "MOVE", { target_id: "east" });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ ok: true });
    const gets = headUrls(urls);
    expect(gets[0]).toContain(`select=${WORLD_HEAD_META_SELECT}`);
    expect(gets[0]).not.toContain("state_json");
    expect(gets.some((url) => url.includes(`select=${WORLD_HEAD_STATE_SELECT}`))).toBe(true);
    expect(gets.every((url) => !url.includes("select=*") && !url.includes("canonical_state_json"))).toBe(true);
    const after = (await h.persistedWorld())!;
    expect(after.sequence).toBe(restored.sequence + 1);
  });

  it("returns SETTLEMENT_RESYNC on a 5xx head read and does not bootstrap a missing head", async () => {
    const h = harness();
    const token = (await h.agent()).access_token;
    expect((await h.command(token, "ENTER_WORLD")).status).toBe(200);
    const before = (await h.persistedWorld())!;
    const urls: string[] = [];
    h.env.SUPABASE_URL = "https://settlement.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "local-fixture-only-not-a-service-key";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      urls.push(url.pathname);
      return Response.json({ message: "timeout" }, { status: 504 });
    }));
    const moved = await h.command(token, "MOVE", { target_id: "east" });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ ok: false, error: { code: "SETTLEMENT_RESYNC" } });
    expect(urls.some((path) => path.includes("noema_adopt_live_world_head"))).toBe(false);
    expect(urls.some((path) => path.includes("noema_commit_canonical_settlement"))).toBe(false);
    const after = (await h.persistedWorld())!;
    expect(after.sequence).toBe(before.sequence);
    expect(after.players["player.boundary"].room_id).toBe(before.players["player.boundary"].room_id);
  });
});
