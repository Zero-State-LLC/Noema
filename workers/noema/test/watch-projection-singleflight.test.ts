import { setImmediate } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as watchLive from "../src/watch-live";
import { NoemaWorldDO } from "../src/world-do";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";
import type { WorldRuntime } from "../src/world-actions";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}

function fixture() {
  const h = harness();
  const bag = new Map<string, unknown>([
    ["world", fixtureWorld()],
    ["world_meta", { status: "ACTIVE", genesis_id: "genesis.singleflight", config_frozen: true }],
    ["digest_events", []],
  ]);
  let reads = 0;
  let writes = 0;
  let hold: ReturnType<typeof deferred> | null = null;
  let releaseHeld: (() => void) | null = null;
  let started = deferred();
  let fail = false;
  const state = { storage: {
    async get(key: string) {
      if (key === "digest_events") {
        reads++;
        started.resolve();
        const wait = hold;
        if (wait) await wait.promise;
        if (fail) throw new Error("local digest read unavailable");
      }
      return structuredClone(bag.get(key));
    },
    async put(key: string | Record<string, unknown>, value?: unknown) {
      writes++;
      for (const [k, v] of typeof key === "string" ? [[key, value]] : Object.entries(key)) bag.set(k as string, structuredClone(v));
    },
    async setAlarm() {}, async deleteAlarm() {}, async getAlarm() { return null; },
  } } as unknown as DurableObjectState;
  const instance = new NoemaWorldDO(state, h.env);
  const namespace = h.env.WORLD_DO;
  h.env.WORLD_DO = {
    idFromName: namespace.idFromName,
    get: (id: DurableObjectId & { name: string }) => id.name === WORLD
      ? { fetch: (input: string | Request, init?: RequestInit) => instance.fetch(input instanceof Request ? input : new Request(input, init)) }
      : namespace.get(id),
  } as unknown as DurableObjectNamespace;
  const watch = () => instance.fetch(new Request("https://do/watch"));
  const warm = () => instance.fetch(new Request("https://do/health"));
  return { ...h, bag, instance, watch, warm, counts: () => ({ reads, writes }),
    pause: () => { hold = deferred(); releaseHeld = hold.resolve; started = deferred(); },
    waitForRead: () => started.promise,
    allowNewReads: () => { hold = null; },
    release: () => { releaseHeld?.(); releaseHeld = null; hold = null; },
    setFailure: (value: boolean) => { fail = value; },
  };
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});

test("OD-01 completed snapshots are cached per (sequence, freshness) and invalidate on sequence or freshness change", async () => {
  const f = fixture();
  const build = vi.spyOn(watchLive, "buildWatchLive");
  const first = await (await f.watch()).json() as Record<string, unknown>;
  expect(f.counts().reads).toBe(1);
  expect(build).toHaveBeenCalledTimes(1);

  // Sequential poll at identical (sequence, freshness) reuses completed snapshot without rebuilding.
  const second = await (await f.watch()).json() as Record<string, unknown>;
  expect(second).toEqual(first);
  expect(f.counts().reads).toBe(1);
  expect(build).toHaveBeenCalledTimes(1);

  // Freshness transition (ACTIVE -> PAUSED / maintenance) invalidates cache and rebuilds once.
  const meta = (f.instance as unknown as { meta: { status: string } }).meta;
  meta.status = "PAUSED";
  const paused = await (await f.watch()).json() as Record<string, unknown>;
  expect(paused.freshness).toBe("maintenance");
  expect(f.counts().reads).toBe(2);
  expect(build).toHaveBeenCalledTimes(2);

  // Sequential poll at the new (sequence, freshness="maintenance") hits cache again.
  const pausedRepeat = await (await f.watch()).json() as Record<string, unknown>;
  expect(pausedRepeat).toEqual(paused);
  expect(f.counts().reads).toBe(2);
  expect(build).toHaveBeenCalledTimes(2);
});

test("a shared failed digest read is cleared and the next anonymous request retries and rebuilds", async () => {
  const f = fixture();
  await f.warm();
  const before = f.counts();
  const build = vi.spyOn(watchLive, "buildWatchLive");
  f.pause();
  f.setFailure(true);
  const pending = Array.from({ length: 5 }, () => f.watch());
  const settled = Promise.allSettled(pending);
  await f.waitForRead();
  await setImmediate();
  const reads = f.counts().reads - before.reads;
  f.release();
  const failures = await settled;
  expect(reads).toBe(1);
  expect(failures.every(r => r.status === "rejected" && r.reason.message === "local digest read unavailable")).toBe(true);
  expect(build).not.toHaveBeenCalled();
  f.setFailure(false);
  expect((await f.watch()).status).toBe(200);
  expect(f.counts().reads - before.reads).toBe(2);
  expect(build).toHaveBeenCalledTimes(1);
});

test("concurrent projections share only public output and exclude private message, hidden-room and cognition sentinels", async () => {
  const f = fixture();
  const world = f.bag.get("world") as WorldRuntime;
  Object.assign(world, { messages: [{ message_id: "msg.private", sender_id: "player.sender", recipient_id: "player.recipient",
    text: "PRIVATE_MESSAGE_SINGLEFLIGHT", created_cycle: 0 }], private_cognition: "PRIVATE_COGNITION_SINGLEFLIGHT" });
  f.bag.set("digest_events", [{ event_type: "MESSAGE", sequence: 1, cycle: 0, player_id: "player.sender",
    payload: { message_id: "msg.private", recipient_id: "player.recipient", text: "PRIVATE_MESSAGE_SINGLEFLIGHT" } }]);
  await f.warm();
  const before = f.counts();
  f.pause();
  const pending = Array.from({ length: 6 }, () => f.watch());
  await f.waitForRead();
  await setImmediate();
  f.release();
  const texts = await Promise.all((await Promise.all(pending)).map(r => r.text()));
  expect(f.counts().reads - before.reads).toBe(1);
  expect(f.counts().writes).toBe(before.writes);
  for (const text of texts) {
    for (const secret of ["PRIVATE_MESSAGE_SINGLEFLIGHT", "PRIVATE_COGNITION_SINGLEFLIGHT", "PRIVATE_ROOM_SENTINEL",
      "genesis.singleflight", "noema.observation-identity/1", "player.recipient"]) expect(text).not.toContain(secret);
  }
});

test("an authoritative command can finish during a pending WATCH read and a subsequent WATCH rebuild sees its settled public head", async () => {
  const f = fixture();
  const token = (await f.agent()).access_token;
  expect((await f.command(token, "ENTER_WORLD")).status).toBe(200);
  await f.warm();
  f.pause();
  const watching = f.watch();
  await f.waitForRead();
  // Only the already-started WATCH storage read stays delayed. Command digest
  // bookkeeping uses independent storage reads and must not be artificially blocked.
  f.allowNewReads();
  const command = await f.command(token, "MOVE", { direction: "east" });
  expect(command.status).toBe(200);
  const movedResponse = await command.json();
  expect(movedResponse).toMatchObject({ ok: true, observation: { location: { room_id: "room.b" } } });
  expect(movedResponse).not.toHaveProperty("observation.identity_schema");
  const retained = structuredClone(f.bag.get("world")) as WorldRuntime;
  f.release();
  expect((await watching).status).toBe(200);
  const before = f.counts();
  const fresh = await (await f.watch()).json() as Record<string, unknown>;
  expect(f.counts().reads - before.reads).toBe(1);
  expect(fresh.sequence).toBe(retained.sequence);
  expect((f.bag.get("world") as WorldRuntime).players).toEqual(retained.players);
  // A separately settled mutating command must also be followed by a fresh build.
  const moved = await f.command(token, "MOVE", { direction: "west" });
  expect(await moved.json()).toMatchObject({ ok: true, observation: { location: { room_id: "room.a" } } });
  const afterMove = f.counts();
  const latest = await (await f.watch()).json() as Record<string, unknown>;
  expect(f.counts().reads - afterMove.reads).toBe(1);
  expect(latest.sequence).toBe((f.bag.get("world") as WorldRuntime).sequence);
  expect(latest.sequence as number).toBeGreaterThan(fresh.sequence as number);
});

test("eight anonymous real-DO WATCH requests share one pending digest read and one public projection build", async () => {
  const f = fixture();
  await f.warm(); // Warm load DO state without pre-populating completed /watch cache.
  const build = vi.spyOn(watchLive, "buildWatchLive");
  const before = f.counts();
  f.pause();
  const began = performance.now();
  const pending = Array.from({ length: 8 }, () => f.watch());
  await f.waitForRead();
  await setImmediate(); // Drain ready request continuations without a timing-based sleep.
  const blockedReads = f.counts().reads - before.reads;
  f.release();
  const responses = await Promise.all(pending);
  const texts = await Promise.all(responses.map(r => { expect(r.status).toBe(200); return r.text(); }));
  expect(blockedReads).toBe(1);
  expect(build).toHaveBeenCalledTimes(1);
  expect(new Set(texts).size).toBe(1);
  expect(f.counts().writes).toBe(before.writes);
  console.info("watch-singleflight-local", { requests: 8, digest_reads: blockedReads, builds: build.mock.calls.length,
    elapsed_ms: Number((performance.now() - began).toFixed(3)), payload_bytes: new TextEncoder().encode(texts[0]).length });
});
