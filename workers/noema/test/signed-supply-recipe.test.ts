import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); }
});

it("moves regional materials between two signed residents and crafts useful energy across restarts", async () => {
  const civicRoom = "room.a";
  const silicaRoom = "room.generator-hall";
  const salvageCache = "entity.salvage-cache";
  const silicaCache = "entity.production-node-ewm";
  const stallId = "entity.barter-stall-1";
  const supplierId = "player.boundary";
  const producerId = "player.partner";
  const world = fixtureWorld();
  const cache = (entity_id: string) => enrichEntity({
    entity_id, label: "Resource cache", entity_type: "RESOURCE",
    condition: 100, stock_resource: "materials", stock_amount: 4, max_stock: 4, regen_rate: 0,
  });
  world.rooms[civicRoom].exits = [{ direction: "east", to_room_id: silicaRoom }];
  world.rooms[civicRoom].entities = [
    cache(salvageCache),
    { entity_id: "entity.workshop-1", label: "Workshop", entity_type: "INFRASTRUCTURE", infra_type: "workshop", condition: 100 },
    { entity_id: stallId, label: "Barter Stall", entity_type: "INFRASTRUCTURE", infra_type: "barter_stall", condition: 100, owner_id: supplierId },
  ];
  world.rooms[silicaRoom] = {
    room_id: silicaRoom, name: "Generator Hall", description: "A source of silica.",
    exits: [{ direction: "west", to_room_id: civicRoom }], entities: [cache(silicaCache)],
  };

  // Application routing, authentication, and reducers are real. Platform storage is emulated.
  const h = harness(world);
  const supplier = await h.agent();
  const producer = await mintControllerToken(h.env, { handle: "Partner", controllerType: "agent", playerId: producerId });
  const send = async (token: string, command: string, args: Record<string, unknown> = {}, envelope: Record<string, unknown> = {}) => {
    const response = await h.command(token, command, args, envelope);
    expect(response.status).toBe(200);
    return response.json() as Promise<CommandResult>;
  };
  const accepted = async (...params: Parameters<typeof send>) => {
    const result = await send(...params);
    expect(result.ok, JSON.stringify(result.error)).toBe(true);
    return result;
  };
  const state = async () => (await h.persistedWorld())!;
  await accepted(supplier.access_token, "ENTER_WORLD");
  await accepted(producer.access_token, "ENTER_WORLD");
  const initial = await state();
  // Set starting energy below the discharge cap so the full energy gain is measurable.
  initial.players[producerId].budgets.energy = 45;
  await h.seedWorld(initial);

  const movedOut = await accepted(supplier.access_token, "MOVE", { direction: "east" });
  expect(movedOut.observation?.location?.room_id).toBe(silicaRoom);
  await accepted(supplier.access_token, "HARVEST", { entity_id: silicaCache, amount: 1 });
  const movedBack = await accepted(supplier.access_token, "MOVE", { direction: "west" });
  expect(movedBack.observation?.location?.room_id).toBe(civicRoom);
  await accepted(producer.access_token, "HARVEST", { entity_id: salvageCache, amount: 1 });
  const backing = await state();
  expect(backing.rooms[silicaRoom].entities.find(entity => entity.entity_id === silicaCache)?.stock_amount).toBe(3);
  expect(backing.rooms[civicRoom].entities.find(entity => entity.entity_id === salvageCache)?.stock_amount).toBe(3);
  const silica = { material: "SILICA_CELL", grade: "SOUND", amount: 1 };
  const salvage = { material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 1 };
  expect(backing.players[supplierId].material_lots).toEqual([expect.objectContaining(silica)]);
  expect(backing.players[producerId].material_lots).toEqual([expect.objectContaining(salvage)]);

  const offer = { kind: "LOT", ...silica };
  const payment = { kind: "RESOURCE", resource: "energy", amount: 1 };
  await accepted(supplier.access_token, "TRADE", { phase: "stock", stall_id: stallId, asset: offer });
  const escrowed = await state();
  expect(escrowed.players[supplierId].material_lots).toEqual([]);
  expect(escrowed.stalls?.[stallId].material_lots).toEqual([expect.objectContaining(silica)]);
  const listed = await accepted(supplier.access_token, "TRADE", {
    phase: "list", stall_id: stallId, offer_asset: offer, ask_asset: payment, max_fills: 1,
  });
  const listingId = listed.observation?.shop_listings?.find(listing => listing.stall_id === stallId)?.listing_id;
  expect(listingId).toBeTruthy();
  const fill = { phase: "fulfill", listing_id: listingId };
  const fillEnvelope = { request_id: "supply.fill.once", idempotency_key: "supply.fill.once" };
  const beforeFill = await state();
  const filled = await accepted(producer.access_token, "TRADE", fill, fillEnvelope);
  expect(filled.events).toEqual(expect.arrayContaining([
    expect.objectContaining({ event_type: "RESOURCE_TRANSFER", payload: expect.objectContaining({
      from_id: stallId, to_id: producerId, resource: "storage", amount: 1,
    }) }),
  ]));
  const traded = await state();
  expect(traded.players[producerId].budgets.energy).toBe(beforeFill.players[producerId].budgets.energy - 1);
  expect(traded.players[producerId].budgets.storage).toBe(beforeFill.players[producerId].budgets.storage - 1);
  expect(traded.players[producerId].material_lots).toEqual(expect.arrayContaining([
    expect.objectContaining(silica), expect.objectContaining(salvage),
  ]));
  expect(traded.players[producerId].material_lots).toHaveLength(2);
  expect(traded.stalls?.[stallId]).toMatchObject({ material_lots: [], resources: { energy: 1 } });

  h.restart();
  expect(await accepted(producer.access_token, "TRADE", fill, fillEnvelope)).toEqual(filled);
  expect(await send(producer.access_token, "TRADE", fill)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  const afterRetries = await state();
  expect(afterRetries.sequence).toBe(traded.sequence);
  expect(afterRetries.players[producerId].budgets).toEqual(traded.players[producerId].budgets);
  expect(afterRetries.stalls?.[stallId]).toEqual(traded.stalls?.[stallId]);
  expect(afterRetries.players[producerId].material_lots).toEqual(traded.players[producerId].material_lots);
  await accepted(supplier.access_token, "TRADE", { phase: "withdraw", stall_id: stallId, asset: payment });
  const paid = await state();
  expect(paid.players[supplierId].budgets.energy).toBe(traded.players[supplierId].budgets.energy + 1);
  expect(paid.stalls?.[stallId].resources.energy).toBe(0);

  const crafted = await accepted(producer.access_token, "CRAFT", { recipe_id: "power_cell" });
  const cell = crafted.observation?.inventory?.find(item => item.archetype_id === "power_cell");
  expect(cell).toBeDefined();
  const itemId = cell!.item_id;
  const beforeDischarge = await state();
  expect(beforeDischarge.players[producerId].material_lots).toEqual([]);
  expect(beforeDischarge.players[producerId].budgets.energy).toBe(paid.players[producerId].budgets.energy - 4);
  expect(beforeDischarge.players[producerId].budgets.compute).toBe(paid.players[producerId].budgets.compute - 1);
  expect(beforeDischarge.items?.[itemId]).toMatchObject({ archetype: "power_cell", owner_id: producerId });

  h.restart();
  const discharged = await accepted(producer.access_token, "USE_ITEM", { item_id: itemId });
  expect(discharged.observation?.inventory?.find(item => item.item_id === itemId)?.archetype_id).toBe("depleted_cell");
  const finished = await state();
  expect(finished.players[producerId].budgets.energy).toBe(beforeDischarge.players[producerId].budgets.energy + 12);
  expect(finished.items?.[itemId]).toMatchObject({ archetype: "depleted_cell", condition: 0, owner_id: producerId });
  h.restart();
  expect(await send(producer.access_token, "USE_ITEM", { item_id: itemId })).toMatchObject({ ok: false });
  const afterDischargeRetry = await state();
  expect(afterDischargeRetry.sequence).toBe(finished.sequence);
  expect(afterDischargeRetry.players[producerId].budgets).toEqual(finished.players[producerId].budgets);
  expect(afterDischargeRetry.items?.[itemId]).toEqual(finished.items?.[itemId]);
});
