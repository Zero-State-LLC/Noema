import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NoemaWorldDO } from "../src/world-do";
import { harness, WORLD } from "./agent-http-do-fixture";
import type { CommandResult } from "../src/types";

const schema = "noema.hosted-observation/1";
const extension = ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol", "revision"];
const application = NoemaWorldDO.prototype as unknown as { applyCommand(...args: unknown[]): Promise<CommandResult> };
beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); } });

test.each([
  ["LOOK", {}], ["INSPECT", { target_id: "entity.box" }], ["MOVE", { direction: "east" }], ["OBSERVE", {}],
] as const)("default %s response is byte-for-byte the unextended reducer result", async (command, args) => {
  const h = harness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  const key = `default.${command}`;
  const response = await h.command(token, command, args, { request_id: key, idempotency_key: key });
  expect(response.status).toBe(200);
  const text = await response.text();
  const retained = (await h.persistedWorld())!;
  const canonicalResult = retained.seen_idempotency[`player.boundary::${key}`];
  expect(canonicalResult).toBeDefined();
  expect(text).toBe(JSON.stringify(canonicalResult));
  expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(canonicalResult)));
  for (const field of extension) expect(JSON.parse(text).observation).not.toHaveProperty(field);
});

test("explicit supported OBSERVE negotiation receives authenticated identity without modifying the cached result", async () => {
  const h = harness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  const response = await h.command(token, "OBSERVE", { observation_schema: schema }, { request_id: "selected", idempotency_key: "selected" });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, observation: {
    identity_schema: "noema.observation-identity/1", world_id: WORLD, genesis_id: "genesis.test.transport",
    player_id: "player.boundary", profile: "hosted", protocol: "agent-protocol/v1",
  } });
  expect((await h.persistedWorld())!.seen_idempotency["player.boundary::selected"].observation).not.toHaveProperty("identity_schema");
});

test.each([0, false, null, {}, [], "", "unsupported", "noema.hosted-observation/2", "noema.observation-identity/1"])(
  "unsupported/nonstring OBSERVE schema %j is rejected before applyCommand or world mutation", async (observation_schema) => {
    const h = harness();
    const token = (await h.agent()).access_token;
    await h.command(token, "ENTER_WORLD");
    const before = await h.persistedWorld();
    const writes = h.writes.filter(w => w.name === WORLD).length;
    const apply = vi.spyOn(application, "applyCommand");
    const response = await h.command(token, "OBSERVE", { observation_schema });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    expect(apply).not.toHaveBeenCalled();
    expect(await h.persistedWorld()).toEqual(before);
    expect(h.writes.filter(w => w.name === WORLD)).toHaveLength(writes);
  },
);

test.each(["LOOK", "MOVE", "ENTER_WORLD", "INSPECT"])("negotiation on %s is rejected before command application", async (command) => {
  const h = harness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  const before = await h.persistedWorld();
  const apply = vi.spyOn(application, "applyCommand");
  const response = await h.command(token, command, { observation_schema: schema, direction: "east", target_id: "entity.box" });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  expect(apply).not.toHaveBeenCalled();
  expect(await h.persistedWorld()).toEqual(before);
});
