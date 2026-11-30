/** Local platform fixture shared by P2.3 transport tests. No network dispatch. */
import { serialize } from "node:v8";
import { loadWorldSnapshot } from "../src/world-storage";
import { mintControllerToken } from "../src/auth";
import worker from "../src/index";
import { ACCEPTED_SEALS } from "../src/seal";
import type { Env } from "../src/types";
import { NoemaWorldDO } from "../src/world-do";
import type { WorldRuntime } from "../src/world-actions";

export const WORLD = "test.hosted-canonical.transport-boundary";
export const ORIGIN = "https://noema.invalid";
export const SIGNING = "local-fixture-only-transport-signing";

export function fixtureWorld(): WorldRuntime {
  return {
    world_id: WORLD, world_name: "Transport fixture", cycle: 0, sequence: 0,
    entry_room_id: "room.a",
    rooms: {
      "room.a": { room_id: "room.a", name: "Arrival", description: "A public arrival room.",
        exits: [{ direction: "east", to_room_id: "room.b" }],
        entities: [{ entity_id: "entity.box", label: "Box", entity_type: "SITE", condition: 40 }] },
      "room.b": { room_id: "room.b", name: "East", description: "A public eastern room.",
        exits: [{ direction: "west", to_room_id: "room.a" }], entities: [] },
      "room.hidden": { room_id: "room.hidden", name: "PRIVATE_ROOM_SENTINEL", description: "Hidden.",
        exits: [], entities: [], hidden: true, tags: ["hidden"] },
    },
    players: {}, trades: {}, messages: [], organizations: {}, seen_idempotency: {}, unsettled: [],
  };
}

export function harness(initialWorld: WorldRuntime = fixtureWorld(), emptyActiveWorldId?: string, storedAtIsolate?: WorldRuntime, publicTarget?: string) {
  const calls: Array<{ name: string; path: string }> = [];
  const writes: Array<{ name: string; key: string }> = [];
  const accepted: Array<{ name: string; socket: WebSocket }> = [];
  const alarms: Array<{ name: string; at: number | null }> = [];
  const instances = new Map<string, NoemaWorldDO>();
  let worldByteCap = Infinity;
  let worldWriteError: string | undefined;
  const worldWriteBytes: number[] = [];
  const stores = new Map<string, DurableObjectState>();
  const bags = new Map<string, Map<string, unknown>>();
  let snapshotStorageEnabled = false;
  // Deliberately partial Cloudflare platform fakes. All application handlers are real.
  const env = {
    NOEMA_ENV: publicTarget ? "test" : "production", NOEMA_PROTOCOL_VERSION: "1", DEFAULT_WORLD_ID: WORLD,
    ...(publicTarget ? { ISOLATED_WATCH_WORLD_ID: publicTarget } : {}),
    TOKEN_SIGNING_SECRET: SIGNING,
    WORLD_DO: {
      idFromName: (name: string) => ({ name }),
      get: ({ name }: { name: string }) => ({
        async fetch(input: string | Request, init?: RequestInit) {
          const request = input instanceof Request ? input : new Request(input, init);
          calls.push({ name, path: new URL(request.url).pathname });
          let instance = instances.get(name);
          if (!instance) {
            let state = stores.get(name);
            if (!state) {
              const bag = new Map<string, unknown>(name === WORLD ? [
                ["world", structuredClone(initialWorld)],
                ["world_meta", { status: "ACTIVE", genesis_id: "genesis.test.transport", config_frozen: true,
                  settlement_health: "HEALTHY" }],
              ] : name === emptyActiveWorldId ? [
                ...(storedAtIsolate ? [["world", structuredClone(storedAtIsolate)] as [string, unknown]] : []),
                ["world_meta", { status: "ACTIVE", config_frozen: true, settlement_health: "HEALTHY" }],
              ] : []);
              bags.set(name, bag);
              state = { storage: {
                async get(key: string) { return structuredClone(bag.get(key)); },
                async put(key: string | Record<string, unknown>, value?: unknown) {
                  const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
                  for (const [k, v] of entries) {
                    if (name === WORLD && k === "world") {
                      const bytes = new TextEncoder().encode(JSON.stringify(v)).byteLength;
                      worldWriteBytes.push(bytes);
                      if (worldWriteError) throw new Error(worldWriteError);
                      if (bytes > worldByteCap) throw new Error("string or blob too big: SQLITE_TOOBIG");
                    }
                    writes.push({ name, key: k });
                    bag.set(k, structuredClone(v));
                  }
                },
                async setAlarm(at: number) { alarms.push({ name, at }); },
                async deleteAlarm() { alarms.push({ name, at: null }); },
                async getAlarm() { return alarms.filter(a => a.name === name).at(-1)?.at ?? null; },
              }, acceptWebSocket(ws: WebSocket) { accepted.push({ name, socket: ws }); } } as unknown as DurableObjectState;
              stores.set(name, state);
            }
            instance = new NoemaWorldDO(state, env);
            instances.set(name, instance);
          }
          return instance.fetch(request);
        },
      }),
    },
  } as unknown as Env;
  async function hit(path: string, body?: Record<string, unknown>, token?: string, seal = ACCEPTED_SEALS[0], extraHeaders: Record<string, string> = {}) {
    const headers = new Headers({ "content-type": "application/json", ...extraHeaders });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (seal) headers.set("X-Noema-Seal", seal);
    return worker.fetch(new Request(`${ORIGIN}${path}`, {
      method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined,
    }), env);
  }
  let requestId = 0;
  const command = (token: string, command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    hit("/v1/command", { request_id: `http.${++requestId}`, command, arguments: args, ...extra }, token);
  const agent = () => mintControllerToken(env, { handle: "Boundary", controllerType: "agent", playerId: "player.boundary" });
  return { env, calls, writes, accepted, alarms, hit, command, agent, restart: () => instances.clear(),
    worldWriteBytes,
    setWorldByteCap: (bytes: number) => { worldByteCap = bytes; worldWriteBytes.length = 0; },
    setWorldWriteError: (error?: string) => { worldWriteError = error; worldWriteBytes.length = 0; },
    seedWorld: async (world: WorldRuntime) => {
      const store = stores.get(WORLD);
      if (!store) throw new Error("Instantiate the world before seeding");
      await store.storage.put("world", structuredClone(world));
      instances.clear();
    },
    runAlarm: async (name = WORLD) => {
      const instance = instances.get(name);
      if (!instance) throw new Error(`DO ${name} not instantiated`);
      await instance.alarm();
    },
    enableSnapshotStorage: (cap: number) => {
      const state = stores.get(WORLD);
      const bag = bags.get(WORLD);
      if (!state || !bag) throw new Error("Instantiate the world before enabling snapshots");
      snapshotStorageEnabled = true;
      const checkedPut = async (target: Map<string, unknown>, key: string | Record<string, unknown>, value?: unknown) => {
        const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
        for (const [, item] of entries) if (serialize(item).byteLength > cap) throw new Error("TOOBIG");
        for (const [name, item] of entries) target.set(name, structuredClone(item));
      };
      Object.assign(state.storage, {
        put: (key: string | Record<string, unknown>, value?: unknown) => checkedPut(bag, key, value),
        delete: async (key: string) => bag.delete(key),
        transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
          const staged = structuredClone(bag);
          const result = await callback({
            get: async (key: string) => structuredClone(staged.get(key)),
            put: (key: string, value: unknown) => checkedPut(staged, key, value),
            delete: async (key: string) => staged.delete(key),
          });
          bag.clear();
          for (const [key, value] of staged) bag.set(key, value);
          return result;
        },
      });
      return {
        deleteChunk: () => { const key = [...bag.keys()].find(key => key.startsWith("__noema_world_chunk:")); return key ? bag.delete(key) : false; },
        rawEntries: () => structuredClone([...bag.entries()]),
      };
    },
    persistedWorld: async (name = WORLD) => {
      const storage = stores.get(name)?.storage;
      return structuredClone(storage && snapshotStorageEnabled
        ? await loadWorldSnapshot<WorldRuntime>(storage)
        : await storage?.get<WorldRuntime>("world"));
    },
    persistedMeta: async (name = WORLD) => structuredClone(await stores.get(name)?.storage.get<Record<string, unknown>>("world_meta")),
    liveWorld: (name = WORLD) => {
      const instance = instances.get(name);
      if (!instance) throw new Error("DO not instantiated");
      return (instance as unknown as { world: WorldRuntime | null }).world;
    },
  };
}
