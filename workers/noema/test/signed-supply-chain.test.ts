import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import type { WatchEvent } from "../src/watch-live";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

const sellerId = "player.boundary";
const buyerId = "player.partner";
const stallId = "entity.supply-stall";
const cacheId = "entity.salvage-cache";
const otherCacheId = "entity.production-node-ewm";
const workshopId = "entity.background-workshop";
const lot = { kind: "LOT", material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 4 };
const payment = { kind: "RESOURCE", resource: "energy", amount: 1 };

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 15));
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function campaign(buildFacility: boolean) {
  const world = fixtureWorld();
  world.rooms["room.a"].entities = [enrichEntity({
    entity_id: stallId, entity_type: "INFRASTRUCTURE", label: "Supply stall", owner_id: sellerId,
    infra_type: "barter_stall", condition: 100,
  }), enrichEntity({
    entity_id: otherCacheId, entity_type: "RESOURCE", label: "Arrival cache", condition: 100,
    stock_resource: "materials", stock_amount: 0, max_stock: 16, regen_rate: 1,
  }), enrichEntity({
    entity_id: workshopId, entity_type: "INFRASTRUCTURE", label: "Arrival workshop", owner_id: sellerId,
    infra_type: "workshop", condition: 100, in_progress: true,
  })];
  world.rooms["room.b"].entities = [enrichEntity({
    entity_id: cacheId, entity_type: "RESOURCE", label: "Salvage cache", condition: 100,
    stock_resource: "materials", stock_amount: 4, max_stock: 16, regen_rate: 2,
  })];
  world.pending_messages = [{
    message_id: "message.fixture.timed",
    sender_id: buyerId, recipient_id: sellerId, text: "PRIVATE_MESSAGE_SENTINEL",
    sent_cycle: 0, deliver_at_cycle: 1,
  }];
  const h = harness(world);
  const seller = await h.agent();
  const buyer = await mintControllerToken(h.env, { handle: "Partner", controllerType: "agent", playerId: buyerId });
  const send = async (actor: typeof seller, command: string, args: Record<string, unknown> = {},
    extra: Record<string, unknown> = {}) => {
    const response = await h.command(actor.access_token, command, args, extra);
    expect(response.status, await response.clone().text()).toBe(200);
    return await response.json() as CommandResult;
  };
  const ok = async (...args: Parameters<typeof send>) => {
    const result = await send(...args);
    expect(result.ok, JSON.stringify(result.error)).toBe(true);
    return result;
  };
  const state = async () => (await h.persistedWorld())!;
  const watch = async (query = "") => {
    const response = await h.hit(`/v1/watch/live${query}`);
    expect(response.status, await response.clone().text()).toBe(200);
    return await response.json() as {
      projection: string;
      sequence: number;
      recent_events: WatchEvent[];
      rooms?: unknown[];
    };
  };
  const stock = async () => {
    const amount = (await state()).rooms["room.b"].entities.find(e => e.entity_id === cacheId)?.stock_amount;
    if (typeof amount !== "number") throw new Error("Missing authoritative cache stock");
    return amount;
  };
  const deposit = { phase: "stock", stall_id: stallId, asset: lot };
  await ok(seller, "ENTER_WORLD");
  await ok(buyer, "ENTER_WORLD");
  expect((await state()).players[sellerId].material_lots ?? []).toEqual([]);
  expect((await state()).players[buyerId].material_lots ?? []).toEqual([]);

  await ok(seller, "MOVE", { direction: "east" });
  const harvest = await ok(seller, "HARVEST", { entity_id: cacheId, amount: 4 });
  expect(harvest.events).toEqual(expect.arrayContaining([expect.objectContaining({
    event_type: "RESOURCE_TRANSFER",
    payload: expect.objectContaining({ from_id: cacheId, to_id: sellerId, amount: 4 }),
  })]));
  expect(await stock()).toBe(0);
  const away = await send(seller, "TRADE", deposit);
  expect(away.ok).toBe(false);
  expect(away.error?.code).toBe("NOT_FOUND");
  await ok(seller, "MOVE", { direction: "west" });
  const holdLoaded = await state();
  expect(holdLoaded.players[sellerId].material_lots).toEqual([
    expect.objectContaining({ material: lot.material, grade: lot.grade, amount: 4 }),
  ]);
  await ok(seller, "TRADE", deposit);
  const escrowed = await state();
  expect(escrowed.players[sellerId].material_lots).toEqual([]);
  expect(escrowed.players[sellerId].budgets.storage).toBe(holdLoaded.players[sellerId].budgets.storage + 4);
  expect(escrowed.stalls?.[stallId].material_lots).toEqual([
    expect.objectContaining({ material: lot.material, grade: lot.grade, amount: 4 }),
  ]);
  const listed = await ok(seller, "TRADE", {
    phase: "list", listing_kind: "SELL_OFFER", stall_id: stallId,
    offer_asset: lot, ask_asset: payment, max_fills: 1,
  });
  const listingId = listed.observation?.shop_listings?.[0]?.listing_id;
  expect(listingId).toBeTruthy();
  const purchase = { phase: "fulfill", listing_id: listingId };
  const key = { request_id: "supply.purchase", idempotency_key: "supply.purchase.once" };
  const beforeFill = await state();
  const receipt = await ok(buyer, "TRADE", purchase, key);
  const filled = await state();
  expect(filled.stalls?.[stallId].material_lots).toEqual([]);
  expect(filled.stalls?.[stallId].resources.energy).toBe(1);
  expect(filled.players[buyerId].budgets.energy).toBe(beforeFill.players[buyerId].budgets.energy - 1);
  expect(filled.players[buyerId].budgets.storage).toBe(beforeFill.players[buyerId].budgets.storage - 4);
  expect(filled.players[buyerId].material_lots).toEqual([
    expect.objectContaining({ material: lot.material, grade: lot.grade, amount: 4 }),
  ]);
  h.restart();
  expect(await send(buyer, "TRADE", purchase, key)).toEqual(receipt);
  const replayed = await state();
  expect(replayed.sequence).toBe(filled.sequence);
  expect(replayed.stalls).toEqual(filled.stalls);
  expect(replayed.players[buyerId].budgets).toEqual(filled.players[buyerId].budgets);
  expect(replayed.players[buyerId].material_lots).toEqual(filled.players[buyerId].material_lots);
  const secondFill = await send(buyer, "TRADE", purchase);
  expect(secondFill.ok).toBe(false);
  expect(secondFill.error?.code).toBe("NOT_FOUND");
  const refused = await state();
  expect(refused.sequence).toBe(replayed.sequence);
  expect(refused.stalls).toEqual(replayed.stalls);
  expect(refused.players[buyerId].budgets).toEqual(replayed.players[buyerId].budgets);
  expect(refused.players[buyerId].material_lots).toEqual(replayed.players[buyerId].material_lots);
  expect(refused.players[sellerId].budgets).toEqual(replayed.players[sellerId].budgets);
  await ok(seller, "TRADE", { phase: "withdraw", stall_id: stallId, asset: payment });
  const paid = await state();
  expect(paid.stalls?.[stallId].resources.energy ?? 0).toBe(0);
  expect(paid.players[sellerId].budgets.energy).toBe(filled.players[sellerId].budgets.energy + 1);

  await ok(buyer, "MOVE", { direction: "east" });
  let facilityId: string | undefined;
  if (buildFacility) {
    const beforeBuild = await state();
    await ok(buyer, "BUILD", { operation: "CONSTRUCT", class: "production_node" });
    const constructed = await state();
    const facility = constructed.rooms["room.b"].entities.find(e => e.infra_type === "production_node");
    expect(facility).toMatchObject({ owner_id: buyerId, in_progress: true, condition: 100 });
    facilityId = facility?.entity_id;
    expect(constructed.players[buyerId].material_lots).toEqual([]);
    expect(constructed.players[buyerId].budgets.storage).toBe(beforeBuild.players[buyerId].budgets.storage + 4);
    expect(constructed.players[buyerId].budgets.energy).toBe(beforeBuild.players[buyerId].budgets.energy - 7);
  }
  await ok(seller, "MOVE", { direction: "east" });
  expect(await stock()).toBe(0);
  const beforeWait = await state();
  const beforeProjection = await watch();
  h.restart();
  const resumed = await watch();
  expect(resumed.sequence).toBe(beforeProjection.sequence);
  expect(resumed.recent_events).toEqual(beforeProjection.recent_events);
  expect(resumed.rooms).toEqual(beforeProjection.rooms);
  expect(await stock()).toBe(0);
  if (buildFacility) {
    const pending = (await state()).rooms["room.b"].entities.find(entity => entity.entity_id === facilityId);
    expect(pending).toMatchObject({ in_progress: true, owner_id: buyerId });
  }
  await ok(buyer, "WAIT");
  expect((await state()).cycle).toBe(beforeWait.cycle);
  const tick = await ok(seller, "WAIT");
  const commissioned = await state();
  expect(commissioned.cycle).toBe(beforeWait.cycle + 1);
  const cooccurring = tick.events?.filter(event =>
    (event.payload?.operation === "PRODUCTION" && [cacheId, otherCacheId].includes(String(event.payload?.entity_id))) ||
    (event.payload?.operation === "PROMOTE" && [facilityId, workshopId].includes(String(event.payload?.entity_id))),
  ) ?? [];
  expect(cooccurring).toHaveLength(buildFacility ? 4 : 3);
  const neutralStock = cooccurring.find(event => event.payload?.entity_id === otherCacheId);
  const workshopPromotion = cooccurring.find(event => event.payload?.entity_id === workshopId);
  const delivered = tick.events?.find(event => event.event_type === "MESSAGE_DELIVERED");
  expect(neutralStock?.payload).toMatchObject({ from: 0, to: 1 });
  if (!neutralStock || !workshopPromotion || !delivered) throw new Error("Missing co-occurring cycle events");
  expect(neutralStock.sequence).toBeLessThan(delivered.sequence);
  expect(delivered.sequence).toBeLessThan(workshopPromotion.sequence);
  expect(beforeProjection.sequence).toBe(beforeWait.sequence);
  expect(beforeProjection.recent_events.some(event => event.verb === "promote")).toBe(false);
  const commissionedProjection = await watch();
  expect(commissionedProjection.projection).toBe("public");
  expect(commissionedProjection.sequence).toBe(commissioned.sequence);
  const historyQuery = `?before_sequence=${commissioned.sequence + 1}&limit=20`;
  const commissionedHistory = await watch(historyQuery);
  const cooccurringSeqs = cooccurring.map(event => event.sequence).sort((a, b) => b - a);
  const matchingHistory = commissionedHistory.recent_events.filter(event => cooccurringSeqs.includes(event.sequence));
  expect(matchingHistory.map(event => event.sequence)).toEqual(cooccurringSeqs);
  for (const event of cooccurring) {
    const projected = matchingHistory.find(entry => entry.sequence === event.sequence);
    const room = event.payload?.entity_id === workshopId || event.payload?.entity_id === otherCacheId
      ? "room.a" : "room.b";
    const promote = event.payload?.operation === "PROMOTE";
    expect(projected).toMatchObject({
      room_id: room,
      verb: promote ? "promote" : "production",
      line: `${promote ? "Construction finished" : "Stocks recovered"} at ${room === "room.a" ? "Arrival" : "East"}`,
    });
    expect(projected).not.toHaveProperty("caused_by");
    expect(projected).not.toHaveProperty("payload");
    expect(projected).not.toHaveProperty("actor_label");
    expect(projected).not.toHaveProperty("resident_id");
  }
  expect(JSON.stringify(commissionedHistory)).not.toContain("PRIVATE_MESSAGE_SENTINEL");
  const paged = await watch(`?before_sequence=${cooccurringSeqs[0]}&limit=1`);
  expect(paged.recent_events).toEqual(
    commissionedHistory.recent_events.filter(event => event.sequence < cooccurringSeqs[0]).slice(0, 1),
  );
  expect(paged.recent_events).toHaveLength(1);
  if (buildFacility) {
    const facility = commissioned.rooms["room.b"].entities.find(e => e.entity_id === facilityId);
    expect(facility).toMatchObject({ owner_id: buyerId, condition: 100 });
    expect(facility?.in_progress).toBeFalsy();
    const production = tick.events?.find(event => event.payload?.operation === "PRODUCTION" &&
      event.payload?.entity_id === cacheId);
    const promotion = tick.events?.find(event => event.payload?.operation === "PROMOTE" &&
      event.payload?.entity_id === facilityId);
    if (!production || !promotion) throw new Error("Missing facility promotion or production");
    expect(promotion.sequence).toBeLessThan(production.sequence);
  }
  const firstStock = await stock();
  await ok(buyer, "WAIT");
  await ok(seller, "WAIT");
  const settled = await state();
  expect(settled.cycle).toBe(commissioned.cycle + 1);
  const produced = await stock();
  h.restart();
  await ok(seller, "OBSERVE");
  expect((await state()).rooms).toEqual(settled.rooms);
  expect(await stock()).toBe(produced);
  const restoredHistory = await watch(historyQuery);
  expect(restoredHistory.recent_events).toEqual(commissionedHistory.recent_events);
  const output = produced - firstStock;
  const harvestable = Math.floor(output);
  expect(harvestable).toBe(buildFacility ? 5 : 1);
  await ok(seller, "HARVEST", { entity_id: cacheId, amount: harvestable });
  expect(await stock()).toBeCloseTo(produced - harvestable);
  expect((await state()).players[sellerId].material_lots).toEqual([
    expect.objectContaining({ material: lot.material, grade: lot.grade, amount: harvestable }),
  ]);
  expect(h.calls.filter(call => call.path === "/command").every(call => call.name === WORLD)).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
  return { output, cycle: settled.cycle };
}

it("transports and barters harvested material to commission capacity another resident uses after restart", async () => {
  const control = await campaign(false);
  const built = await campaign(true);
  expect(built.cycle).toBe(control.cycle);
  expect(built.output).toBeCloseTo(3 * control.output);
});
