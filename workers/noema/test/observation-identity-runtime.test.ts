import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fixtureWorld, harness, WORLD, ORIGIN } from "./agent-http-do-fixture";
import { NoemaWorldDO } from "../src/world-do";
import { handleProtocolFrame } from "../src/protocol-ws";
import { ACCEPTED_SEALS } from "../src/seal";
import type { CommandResult } from "../src/types";

/** Positive identity cases explicitly select the candidate OBSERVE response shape.
 * ENTER, actions, anonymous hit() and public WATCH stay unnegotiated.
 */
function identityHarness() {
  const h = harness();
  const command = h.command;
  h.command = (token, verb, args = {}, extra = {}) => command(token, verb,
    verb === "OBSERVE" ? { ...args, observation_schema: "noema.hosted-observation/1" } : args, extra);
  return h;
}

// New test-local platform fixture variant. Application routing, auth and reducers remain real.
function withMeta(genesis_id: unknown) {
  const h = identityHarness();
  const bag = new Map<string, unknown>([
    ["world", fixtureWorld()],
    ["world_meta", { status: "ACTIVE", config_frozen: true, genesis_id, revision: 123 }],
  ]);
  let writes = 0;
  const state = { storage: {
    get: async (key: string) => structuredClone(bag.get(key)),
    put: async (key: string | Record<string, unknown>, value?: unknown) => {
      writes++;
      for (const [k, v] of typeof key === "string" ? [[key, value]] : Object.entries(key)) bag.set(k as string, structuredClone(v));
    },
    setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null,
  } } as unknown as DurableObjectState;
  const namespace = h.env.WORLD_DO;
  const instance = new NoemaWorldDO(state, h.env);
  h.env.WORLD_DO = {
    idFromName: namespace.idFromName,
    get: (id: DurableObjectId & { name: string }) => id.name === WORLD
      ? { fetch: (input: string | Request, init?: RequestInit) => instance.fetch(input instanceof Request ? input : new Request(input, init)) }
      : namespace.get(id),
  } as unknown as DurableObjectNamespace;
  return { ...h, bag, writeCount: () => writes };
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.unstubAllGlobals(); } });

test("authenticated HTTP publication binds stored world/genesis and authenticated controller without persisting identity", async () => {
  const h = identityHarness();
  const token = (await h.agent()).access_token;
  const me = await (await h.hit("/v1/me", undefined, token)).json() as { principal: { controller_id: string } };
  expect((await h.command(token, "ENTER_WORLD")).status).toBe(200);
  const before = await h.persistedWorld();
  const response = await h.command(token, "OBSERVE", { controller_id: "ctrl.spoof", genesis_id: "genesis.spoof" });
  const result = await response.json() as CommandResult;
  expect(result.observation).toMatchObject({
    identity_schema: "noema.observation-identity/1", world_id: WORLD,
    genesis_id: "genesis.test.transport", player_id: "player.boundary",
    controller_id: me.principal.controller_id, profile: "hosted", protocol: "agent-protocol/v1",
  });
  expect(result.observation).not.toHaveProperty("revision");
  const after = (await h.persistedWorld())!;
  expect(after.cycle).toBe(before!.cycle);
  expect(after.sequence).toBe(before!.sequence);
  expect(after.players["player.boundary"].room_id).toBe(before!.players["player.boundary"].room_id);
  // Existing OBSERVE records liveness/idempotency and normalizes Player state.
  // Publication must not put its extension in any of those retained structures.
  expect(JSON.stringify(after)).not.toContain("noema.observation-identity/1");
  h.restart();
  expect((await (await h.command(token, "OBSERVE")).json() as CommandResult).observation).toMatchObject({
    identity_schema: "noema.observation-identity/1", world_id: WORLD, genesis_id: "genesis.test.transport",
  });
});

test.each([undefined, null, "", " genesis.bad ", "genesis\u0000bad", "x".repeat(257), 7])(
  "real DO omits extension for missing/malformed canonical genesis %j despite request fallback claims", async (genesis) => {
    const h = withMeta(genesis);
    const token = (await h.agent()).access_token;
    await h.command(token, "ENTER_WORLD");
    const response = await h.command(token, "OBSERVE", { genesis_id: "genesis.requested", profile: "hosted" });
    expect(response.status).toBe(200);
    const body = await response.json() as CommandResult;
    expect(body.ok).toBe(true);
    for (const key of ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol", "revision"]) {
      expect(body.observation).not.toHaveProperty(key);
    }
    expect(body.observation?.player_id).toBe("player.boundary");
  },
);

test("real publication uses stored successor identity rather than configured default and does not expose private metadata", async () => {
  const h = withMeta("genesis.canonical");
  // Production's retained successor identity is allowed to differ from configured default.
  const stored = h.bag.get("world") as ReturnType<typeof fixtureWorld>;
  stored.world_id = "world.stored-successor";
  Object.assign(h.bag.get("world_meta")!, { world_seed: "PRIVATE_SEED", story_seed_ids: ["PRIVATE_STORY"] });
  const token = (await h.agent()).access_token;
  expect((await h.command(token, "ENTER_WORLD")).status).toBe(200);
  const response = await h.command(token, "OBSERVE");
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(JSON.parse(text).observation).toMatchObject({ world_id: "world.stored-successor", genesis_id: "genesis.canonical" });
  expect(text).not.toContain("PRIVATE_SEED");
  expect(text).not.toContain("PRIVATE_STORY");
});

test("real idempotent observation replay retains snapshot coordinates without stamping a newer meta revision or persisting publication fields", async () => {
  const h = withMeta("genesis.canonical");
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  const extra = { request_id: "replay.identity", idempotency_key: "replay.identity" };
  const first = await (await h.command(token, "OBSERVE", {}, extra)).json() as CommandResult;
  await h.command(token, "MOVE", { direction: "east" });
  const replay = await (await h.command(token, "OBSERVE", {}, extra)).json() as CommandResult;
  expect(replay.observation).toEqual(first.observation);
  expect(replay.observation).not.toHaveProperty("revision");
  const retained = h.bag.get("world") as ReturnType<typeof fixtureWorld>;
  expect(JSON.stringify(retained.seen_idempotency)).not.toContain("noema.observation-identity/1");
});

test("adding identity incurs no additional storage writes compared with the same legacy OBSERVE path", async () => {
  const deltas: number[] = [];
  for (const genesis of [undefined, "genesis.canonical"]) {
    const h = withMeta(genesis);
    const token = (await h.agent()).access_token;
    await h.command(token, "ENTER_WORLD");
    await h.command(token, "OBSERVE"); // Warm pre-existing migration/normalization behavior.
    const before = h.writeCount();
    const response = await h.command(token, "OBSERVE");
    expect(response.status).toBe(200);
    deltas.push(h.writeCount() - before);
  }
  expect(deltas[1]).toBe(deltas[0]);
});

test.each([
  { player_id: "player.other" }, { controller_id: "ctrl.other" },
  { world_id: "world.other" }, { genesis_id: "genesis.other" },
  { cycle: true }, { sequence: -1 },
])("real cached observation cannot authenticate substituted/malformed snapshot %j", async (substitution) => {
  const h = withMeta("genesis.canonical");
  const token = (await h.agent()).access_token;
  const stored = h.bag.get("world") as ReturnType<typeof fixtureWorld>;
  stored.seen_idempotency["player.boundary::cached.invalid"] = {
    ok: true, request_id: "cached.invalid", observation: {
      player_id: "player.boundary", cycle: 0, sequence: 0, ...substitution,
      identity_schema: "noema.observation-identity/1", profile: "hosted", protocol: "agent-protocol/v1",
    },
  } as CommandResult;
  await h.command(token, "ENTER_WORLD");
  const response = await h.command(token, "OBSERVE", {}, { request_id: "cached.invalid", idempotency_key: "cached.invalid" });
  expect(response.status).toBe(200);
  const body = await response.json() as CommandResult;
  for (const key of ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol", "revision"]) {
    expect(body.observation).not.toHaveProperty(key);
  }
});

test("unauthenticated command and public WATCH cannot receive authenticated identity", async () => {
  const h = identityHarness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  const calls = h.calls.filter(c => c.path === "/command").length;
  const denied = await h.hit("/v1/command", { command: "OBSERVE" });
  expect(denied.status).toBe(401);
  expect(await denied.text()).not.toContain("noema.observation-identity/1");
  expect(h.calls.filter(c => c.path === "/command")).toHaveLength(calls);
  for (const path of ["/watch", "/v1/watch/live", "/v1/watch/map"]) {
    const response = await h.hit(path);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("noema.observation-identity/1");
    expect(text).not.toContain("genesis.test.transport");
  }
});

test.each(["genesis.canonical", undefined])("authenticated WS frame -> real DO shares identity publication semantics (%j)", async (genesis) => {
  const h = withMeta(genesis);
  const credential = await h.agent();
  const request = new Request(`${ORIGIN}/protocol/v1/ws`);
  const route: Parameters<typeof handleProtocolFrame>[4] = async (env, world_id, principal, envelope, opts) => {
    const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(world_id));
    return stub.fetch("https://do/command", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ principal, envelope, ...opts }) });
  };
  const denied = await handleProtocolFrame(h.env, request, { principal: null, adminToken: "" }, { type: "OBSERVE" }, route);
  expect(denied.reply.type).toBe("ERROR");
  const auth = await handleProtocolFrame(h.env, request, { principal: null, adminToken: "" }, {
    type: "AUTH", request_id: "auth", body: { access_token: credential.access_token, prompt_version_hash: ACCEPTED_SEALS[0] },
  }, route);
  expect(auth.reply.type).toBe("AUTH_ACK");
  const entered = await handleProtocolFrame(h.env, request, auth.state, {
    type: "ACT", request_id: "enter", body: { action: { verb: "ENTER_WORLD" } },
  }, route);
  expect(entered.reply.type).toBe("ACT_RESULT");
  const observed = await handleProtocolFrame(h.env, request, entered.state, {
    type: "OBSERVE", request_id: "observe", body: { arguments: {
      observation_schema: "noema.hosted-observation/1", controller_id: "ctrl.spoof", genesis_id: "genesis.spoof",
    } },
  }, route);
  expect(observed.reply.type).toBe("OBSERVE");
  const body = observed.reply.body as CommandResult;
  expect(body.ok).toBe(true);
  if (genesis) expect(body.observation).toMatchObject({ identity_schema: "noema.observation-identity/1",
    world_id: WORLD, genesis_id: genesis, controller_id: credential.controller_id, profile: "hosted", protocol: "agent-protocol/v1" });
  else expect(body.observation).not.toHaveProperty("identity_schema");
  expect(body.observation).not.toHaveProperty("revision");
});
