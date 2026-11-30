// Real DO route, value-isolated memory storage and explicitly fake canonical ACK.
import { afterEach, expect, it, vi } from "vitest";
import { NoemaWorldDO } from "../src/world-do";
import type { CommandResult, PlayerPrincipal } from "../src/types";
import { storageFleet } from "./storage-qualification-fixture";

afterEach(() => vi.unstubAllGlobals());

it.each(["world_meta", "world"])("characterizes canonical ACK then failed %s write and cold fence recovery", async failedKey => {
  const h = await storageFleet();
  const before = (await h.persistedWorld())!;
  // Independent no-failed-write control includes cargo-dependent MOVE costs.
  expect((await h.send("MOVE", { direction: "east" })).result.ok).toBe(true);
  expect((await h.send("MOVE", { direction: "west" })).result.ok).toBe(true);
  const expectedBudgets = (await h.persistedWorld())!.players["player.storage-0"].budgets;
  const initialMeta = { status: "ACTIVE", genesis_id: "genesis.test.transport", config_frozen: true, settlement_health: "HEALTHY", revision: 0 };
  const bag = new Map<string, unknown>([["world", before], ["world_meta", initialMeta]]);
  const order: string[] = [];
  let armed = false;
  let commits = 0;
  let head = { world_id: before.world_id, revision: 0, sequence: before.sequence, cycle: before.cycle,
    status: "ACTIVE", settlement_health: "HEALTHY", state_json: structuredClone(before), writer_generation: "do.1" };
  const storage = {
    async get(key: string) { return structuredClone(bag.get(key)); },
    async put(key: string | Record<string, unknown>, value?: unknown) {
      const entries: Array<[string, unknown]> = typeof key === "string" ? [[key, value]] : Object.entries(key);
      for (const [k, v] of entries) {
        order.push(`put:${k}`);
        if (armed && k === failedKey) { order.push(`refuse:${k}`); throw new Error("injected write unavailable"); }
        bag.set(k, structuredClone(v));
      }
    },
    async setAlarm() {}, async getAlarm() { return null; }, async deleteAlarm() {},
  };
  const state = { storage } as unknown as DurableObjectState;
  h.env.SUPABASE_URL = "https://write-cut.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-offline-fixture";
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://write-cut.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") return Response.json([structuredClone(head)]);
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    const body = JSON.parse(String(init?.body));
    expect(body.p_expected_revision).toBe(head.revision);
    head = { ...head, revision: head.revision + 1, sequence: body.p_state_json.sequence,
      cycle: body.p_state_json.cycle, state_json: structuredClone(body.p_state_json) };
    commits++;
    armed = commits === 1;
    order.push("canonical-ack");
    return Response.json({ ok: true, revision: head.revision, sequence: head.sequence, idempotent: false });
  }));
  const principal: PlayerPrincipal = { kind: "agent_player", player_id: "player.storage-0", agent_id: "agent.storage", session_id: "session.storage",
    controller_id: "controller.storage", controller_type: "agent", scopes: ["noema.world.observe", "noema.action.submit"], protocol_version: "1", authentication_context: "fixture" };
  let instance = new NoemaWorldDO(state, h.env);
  const command = async (verb: string, direction?: string) => {
    const response = await instance.fetch(new Request("https://do/command", { method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": before.world_id },
      body: JSON.stringify({ principal, world_id: before.world_id, envelope: { request_id: `cut.${verb}.${direction || ""}`, command: verb, arguments: direction ? { direction } : {} } }) }));
    return await response.json() as CommandResult;
  };
  expect(await command("MOVE", "east")).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
  expect(commits).toBe(1);
  expect(bag.get("world")).toEqual(before);
  expect(bag.get("world_meta")).toMatchObject({ revision: failedKey === "world_meta" ? 0 : 1 });
  expect(order.indexOf("canonical-ack")).toBeLessThan(order.indexOf(`refuse:${failedKey}`));
  expect(head.state_json.players[principal.player_id].room_id).toBe("room.b");
  armed = false;
  instance = new NoemaWorldDO(state, h.env);
  expect((await command("LOOK")).observation?.location?.room_id).toBe("room.a");
  expect(commits).toBe(1);
  // The next mutation, not the cold read, reconciles from canonical authority.
  const recovered = await command("MOVE", "west");
  expect(recovered.ok).toBe(true);
  expect(commits).toBe(2);
  expect(head.revision).toBe(2);
  expect(head.state_json.players[principal.player_id].room_id).toBe("room.a");
  expect(head.state_json.players[principal.player_id].material_lots).toEqual(before.players[principal.player_id].material_lots);
  expect(head.state_json.players[principal.player_id].budgets).toEqual(expectedBudgets);
  expect(bag.get("world_meta")).toMatchObject({ revision: 2, settlement_ok: true });
  expect((bag.get("world") as typeof before).players[principal.player_id].room_id).toBe("room.a");
});
