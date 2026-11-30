import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => vi.unstubAllGlobals());

// Application routing/auth/reducers are real. Only Cloudflare platform storage is emulated.
// Zero regeneration is a deliberately isolated initial-condition negative control.
describe("bounded accepted supply and infrastructure lifecycle", () => {
  it.each([1, 0])("qualifies three cycles with initial regeneration %s", async regeneration => {
    const world = fixtureWorld();
    world.rooms["room.a"].entities = [enrichEntity({ entity_id: "entity.salvage-cache",
      label: "salvage cache", entity_type: "RESOURCE", condition: 100,
      stock_resource: "materials", stock_amount: 4, regen_rate: regeneration, max_stock: 4 })];
    const h = harness(world);
    const agent = await h.agent();
    let counter = 0;
    const send = async (command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
      const response = await h.command(agent.access_token, command, args,
        { request_id: `supply.${++counter}`, ...extra });
      expect(response.status).toBe(200);
      return response.json() as Promise<CommandResult>;
    };
    const ok = async (...args: Parameters<typeof send>) => {
      const result = await send(...args);
      expect(result.ok, JSON.stringify(result.error)).toBe(true);
      return result;
    };
    await ok("ENTER_WORLD");
    const initial = (await h.persistedWorld())!;
    // Scenario endowment only, before the campaign. Never patch later outcomes or clock state.
    initial.players[agent.player_id].budgets = { energy: 70, compute: 60, attention: 60, storage: 16, influence: 30 };
    await h.seedWorld(initial);
    const state = async () => (await h.persistedWorld())!;
    const stock = async () => (await state()).rooms["room.a"].entities.find(e => e.entity_id === "entity.salvage-cache")!.stock_amount!;
    const refusal = async (command: string, args: Record<string, unknown>, code: string) => {
      // LOOK applies the runtime's integer budget normalization after fractional harvest influence.
      await ok("LOOK");
      const before = await state();
      const result = await send(command, args);
      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe(code);
      const after = await state();
      expect(after.sequence).toBe(before.sequence);
      expect(after.players[agent.player_id].budgets).toEqual(before.players[agent.player_id].budgets);
      expect(after.rooms).toEqual(before.rooms);
      return result;
    };
    await refusal("BUILD", { operation: "CONSTRUCT", class: "production_node" }, "BUDGET_EXCEEDED");
    const beforeHarvest = await state();
    const harvest = await ok("HARVEST", { entity_id: "entity.salvage-cache", amount: 4 });
    expect(harvest.events?.map(e => e.event_type)).toContain("RESOURCE_TRANSFER");
    expect(await stock()).toBe(0);
    const filled = await state();
    expect(filled.players[agent.player_id].budgets.storage).toBe(12);
    expect(filled.players[agent.player_id].budgets.energy).toBe(beforeHarvest.players[agent.player_id].budgets.energy - 2);
    expect(filled.players[agent.player_id].material_lots).toEqual(expect.arrayContaining([
      expect.objectContaining({ material: "SALVAGE_COMPOSITE", amount: 4 }),
    ]));
    await refusal("HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, "FORBIDDEN");
    const envelope = { request_id: "supply.construct", idempotency_key: "supply.construct.once" };
    const built = await ok("BUILD", { operation: "CONSTRUCT", class: "production_node" }, envelope);
    const constructed = await state();
    const asset = constructed.rooms["room.a"].entities.find(e => e.infra_type === "production_node")!;
    expect(asset).toMatchObject({ owner_id: agent.player_id, in_progress: true, condition: 100 });
    expect(constructed.players[agent.player_id].budgets.storage).toBe(16);
    expect(constructed.players[agent.player_id].budgets.energy).toBe(filled.players[agent.player_id].budgets.energy - 7);
    h.restart();
    expect(await send("BUILD", { operation: "CONSTRUCT", class: "production_node" }, envelope)).toEqual(built);
    expect((await state()).sequence).toBe(constructed.sequence);

    let recoveredTotal = 0;
    for (let cycle = 1; cycle <= 3; cycle++) {
      const before = await state();
      const priorStock = await stock();
      const waited = await ok("WAIT");
      const advanced = await state();
      expect(advanced.cycle).toBe(before.cycle + 1);
      expect(advanced.rooms["room.a"].entities.find(e => e.entity_id === asset.entity_id)?.in_progress).toBeFalsy();
      const recovered = await stock();
      expect(recovered).toBeLessThanOrEqual(4);
      if (regeneration) {
        expect(recovered).toBeGreaterThan(priorStock);
        expect(waited.events).toEqual(expect.arrayContaining([expect.objectContaining({ event_type: "ENTITY_UPDATE",
          payload: expect.objectContaining({ entity_id: "entity.salvage-cache", operation: "PRODUCTION" }) })]));
        const amount = Math.floor(recovered);
        expect(amount).toBeGreaterThan(0);
        await ok("HARVEST", { entity_id: "entity.salvage-cache", amount });
        recoveredTotal += amount;
        expect(await stock()).toBeCloseTo(recovered - amount);
      } else {
        expect(recovered).toBe(0);
        expect(waited.events?.filter(e => e.payload?.operation === "PRODUCTION")).toEqual([]);
      }
      await refusal("HARVEST", { entity_id: "entity.salvage-cache", amount: Math.floor(await stock()) + 1 }, "FORBIDDEN");
      const durable = await state();
      h.restart();
      await ok("OBSERVE");
      const resumed = await state();
      expect(resumed.cycle).toBe(durable.cycle);
      expect(resumed.players[agent.player_id].budgets).toEqual(durable.players[agent.player_id].budgets);
      expect(resumed.players[agent.player_id].material_lots).toEqual(durable.players[agent.player_id].material_lots);
      expect(resumed.rooms).toEqual(durable.rooms);
    }
    expect(recoveredTotal > 0).toBe(Boolean(regeneration));
    expect((await state()).cycle).toBe(initial.cycle + 3);
    await refusal("BUILD", { operation: "CONSTRUCT", class: "production_node" }, "SLOT_OCCUPIED");
    const publicView = await ok("OBSERVE");
    expect(JSON.stringify(publicView.observation)).toContain(asset.entity_id);
    const watch = await h.hit("/v1/watch/live");
    expect(watch.status).toBe(200);
    const wire = JSON.stringify(await watch.json());
    for (const privateField of ["PRIVATE_ROOM_SENTINEL", "material_lots", "access_token", "controller_id"]) expect(wire).not.toContain(privateField);
    expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  });
});
