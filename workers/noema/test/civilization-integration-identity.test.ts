import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => vi.unstubAllGlobals());

describe("civilization authenticated observation campaign", () => {
  it("binds quiet observations to stored identity without entering an absent Player", async () => {
    const h = harness();
    const agent = await h.agent();
    const observe = (args: Record<string, unknown> = {}) => h.command(agent.access_token, "OBSERVE", {
      observation_schema: "noema.hosted-observation/1", ...args,
    });
    const absent = await observe();
    expect((await absent.json() as { ok: boolean }).ok).toBe(false);
    expect((await h.persistedWorld())?.players).toEqual({});
    const entered = await (await h.command(agent.access_token, "ENTER_WORLD")).json() as { ok: boolean; observation: Record<string, unknown> };
    expect(entered).toMatchObject({ ok: true });
    const looked = await (await h.command(agent.access_token, "LOOK")).json() as typeof entered;
    expect(looked).toMatchObject({ ok: true });
    for (const observation of [entered.observation, looked.observation]) {
      for (const field of ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol"]) {
        expect(observation).not.toHaveProperty(field);
      }
    }
    const legacy = await (await h.command(agent.access_token, "OBSERVE")).json() as { observation: Record<string, unknown> };
    for (const field of ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol"]) {
      expect(legacy.observation).not.toHaveProperty(field);
    }
    const before = (await h.persistedWorld())!;
    for (const [command, schema] of [["OBSERVE", "noema.hosted-observation/unsupported"], ["OBSERVE", null], ["OBSERVE", 1], ["LOOK", "noema.hosted-observation/1"], ["MOVE", "noema.hosted-observation/1"]] as const) {
      const rejected = await (await h.command(agent.access_token, command, { observation_schema: schema, direction: "east" })).json();
      expect(rejected).toMatchObject({ ok: false, error: { code: "INVALID_REQUEST" } });
      const retained = (await h.persistedWorld())!;
      expect(retained.sequence).toBe(before.sequence);
      expect(retained.players[agent.player_id].room_id).toBe(before.players[agent.player_id].room_id);
      expect(retained.players[agent.player_id].budgets).toEqual(before.players[agent.player_id].budgets);
    }
    const first = await (await observe()).json() as { observation: Record<string, unknown> };
    expect(first.observation).toMatchObject({
      identity_schema: "noema.observation-identity/1", world_id: WORLD,
      genesis_id: "genesis.test.transport", player_id: agent.player_id,
      controller_id: agent.controller_id, profile: "hosted", protocol: "agent-protocol/v1",
    });
    const spoofed = await (await observe({
      world_id: "test.hosted-canonical.substituted", player_id: "player.substituted",
      controller_id: "ctrl.substituted", genesis_id: "genesis.substituted",
    })).json() as typeof first;
    expect(spoofed.observation).toMatchObject({ world_id: WORLD, player_id: agent.player_id,
      controller_id: agent.controller_id, genesis_id: "genesis.test.transport" });
    const second = await (await observe()).json() as typeof first;
    expect(second.observation.cycle).toBe(first.observation.cycle);
    expect(second.observation.sequence).toBe(first.observation.sequence);
    expect((await h.persistedWorld())?.sequence).toBe(before.sequence);
    expect((await h.persistedWorld())?.players[agent.player_id].budgets).toEqual(before.players[agent.player_id].budgets);
    h.restart();
    expect((await (await observe()).json() as typeof first).observation).toMatchObject({
      world_id: WORLD, genesis_id: "genesis.test.transport", player_id: agent.player_id,
    });
    expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  });
});
