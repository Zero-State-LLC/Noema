import { setImmediate } from "node:timers/promises";
import { afterEach, expect, test, vi } from "vitest";
import * as watchLive from "../src/watch-live";
import { NoemaWorldDO } from "../src/world-do";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";
import type { WorldRuntime } from "../src/world-actions";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}

/** Platform storage/namespace only. Gateway, authentication, DO and reducer are real. */
function campaign() {
  const h = harness();
  const world = fixtureWorld();
  Object.assign(world, { private_cognition: "CONTENTION_PRIVATE_COGNITION", messages: [{
    message_id: "msg.secret", sender_id: "player.secret.sender", recipient_id: "player.secret.recipient",
    text: "CONTENTION_PRIVATE_MESSAGE", created_cycle: 0,
  }] });
  const bag = new Map<string, unknown>([
    ["world", world],
    ["world_meta", { status: "ACTIVE", genesis_id: "genesis.contention.private", config_frozen: true }],
    ["digest_events", []],
  ]);
  const gets: Record<string, number> = {};
  const puts: Record<string, number> = {};
  let gate: ReturnType<typeof deferred> | undefined;
  let began = deferred();
  const state = { storage: {
    async get(key: string) {
      gets[key] = (gets[key] || 0) + 1;
      if (key === "digest_events") {
        const held = gate;
        began.resolve();
        if (held) await held.promise;
      }
      return structuredClone(bag.get(key));
    },
    async put(key: string | Record<string, unknown>, value?: unknown) {
      for (const [k, v] of typeof key === "string" ? [[key, value]] : Object.entries(key)) {
        puts[k as string] = (puts[k as string] || 0) + 1;
        bag.set(k as string, structuredClone(v));
      }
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
  return { ...h, bag, gets, puts,
    watch: () => h.hit("/v1/watch/live"),
    // Under OD-01, sequential polls at identical (sequence, freshness) reuse the completed snapshot cache.
    // Clear only the completed projection cache here so the paused burst exercises singleflight rebuild under contention.
    pause() {
      (instance as unknown as { watchSnapshotCache: unknown }).watchSnapshotCache = null;
      gate = deferred();
      began = deferred();
      return gate;
    },
    wait: () => began.promise,
    unholdNewReads() { gate = undefined; },
  };
}

afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});

test("bounded 1/8/32 Gateway spectator bursts preserve six lawful writes and rebuild fresh public projections", async () => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); }));
  const f = campaign();
  const token = (await f.agent()).access_token;
  expect(await (await f.command(token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
  await f.watch(); // Hydration may write. Counters below are warm deltas only.
  const build = vi.spyOn(watchLive, "buildWatchLive");
  const receipts: unknown[] = [];
  const commandIds: string[] = [];
  const sequences: number[] = [];
  for (const size of [1, 8, 32]) {
    // Retain the actual pre-write response, then consume it after the writes.
    // This is explicitly an old response, not a claim that a later request is stale.
    const oldResponse = await f.watch();
    const oldSequence = (f.bag.get("world") as WorldRuntime).sequence;
    const beforeReads = f.gets.digest_events;
    const beforeBuilds = build.mock.calls.length;
    const held = f.pause();
    const pending = Array.from({ length: size }, () => f.watch());
    await f.wait();
    await setImmediate(); // Drain ready continuations, no wall-time threshold.
    expect(f.gets.digest_events - beforeReads).toBe(1);
    expect(build.mock.calls.length).toBe(beforeBuilds);
    f.unholdNewReads(); // Commands must not inherit the spectator's storage barrier.
    for (const direction of ["east", "west"]) {
      const request_id = `contention.${size}.${direction}`;
      const response = await f.command(token, "MOVE", { direction }, { request_id, idempotency_key: request_id });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({ ok: true, request_id, observation: { location: {
        room_id: direction === "east" ? "room.b" : "room.a",
      } } });
      const committed = structuredClone(f.bag.get("world"));
      const replay = await f.command(token, "MOVE", { direction }, { request_id, idempotency_key: request_id });
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(body);
      expect(f.bag.get("world")).toEqual(committed);
      commandIds.push(request_id);
      sequences.push((f.bag.get("world") as WorldRuntime).sequence);
    }
    const retained = structuredClone(f.bag.get("world")) as WorldRuntime;
    const afterCommandsReads = f.gets.digest_events;
    const afterCommandsPuts = structuredClone(f.puts);
    held.resolve();
    const texts = await Promise.all(pending.map(async p => {
      const r = await p;
      expect(r.status).toBe(200);
      return r.text();
    }));
    expect(build.mock.calls.length - beforeBuilds).toBe(1);
    expect(f.gets.digest_events).toBe(afterCommandsReads);
    expect(f.puts).toEqual(afterCommandsPuts);
    expect(new Set(texts).size).toBe(1);
    expect(JSON.parse(await oldResponse.text()).sequence).toBe(oldSequence);
    expect(retained.sequence).toBeGreaterThan(oldSequence);
    for (const text of texts) {
      expect(JSON.parse(text).sequence).toBe(retained.sequence);
      expect(new TextEncoder().encode(text).length).toBeLessThan(16_384);
      for (const secret of ["CONTENTION_PRIVATE_MESSAGE", "CONTENTION_PRIVATE_COGNITION", "PRIVATE_ROOM_SENTINEL",
        "player.secret.recipient", "genesis.contention.private", "noema.observation-identity/1", token]) {
        expect(text).not.toContain(secret);
      }
    }
    const fresh = await f.watch();
    expect((await fresh.json() as { sequence: number }).sequence).toBe(retained.sequence);
    expect(f.gets.digest_events - afterCommandsReads).toBe(1);
    expect(build.mock.calls.length - beforeBuilds).toBe(2);
    expect(f.puts).toEqual(afterCommandsPuts);
    expect(f.bag.get("world")).toEqual(retained);
    receipts.push({ requests: size, shared_reads: 1, shared_builds: 1,
      subsequent_reads: 1, subsequent_builds: 1, sequence: retained.sequence,
      payload_bytes: new TextEncoder().encode(texts[0]).length });
  }
  expect(new Set(commandIds).size).toBe(6);
  expect(sequences.every((s, i) => i === 0 || s > sequences[i - 1])).toBe(true);
  const final = f.bag.get("world") as WorldRuntime;
  expect(final.players["player.boundary"].room_id).toBe("room.a");
  for (const id of commandIds) expect(final.seen_idempotency[`player.boundary::${id}`]).toMatchObject({ ok: true, request_id: id });
  expect(Object.keys(final.seen_idempotency).filter(k => k.includes("contention."))).toHaveLength(6);
  console.info("civilization-spectator-contention-local", JSON.stringify(receipts));
});
