import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => vi.unstubAllGlobals());

describe("accepted frontier route utility, not topology generation", () => {
  it.each([true, false])("measures loaded travel with constructed route %s", async construct => {
    const world = fixtureWorld();
    world.rooms["room.a"].exits.push({ direction: "down", to_room_id: "room.hidden", hidden: true },
      { direction: "north", to_room_id: "room.oneway" });
    world.rooms["room.oneway"] = { room_id: "room.oneway", name: "One way", description: "Public dead end.", entities: [], exits: [] };
    world.rooms["room.a"].entities = [enrichEntity({ entity_id: "entity.salvage-cache", label: "salvage cache",
      entity_type: "RESOURCE", condition: 100, stock_resource: "materials", stock_amount: 12, regen_rate: 0 })];
    const h = harness(world);
    const owner = await h.agent();
    let counter = 0;
    const send = async (token: string, command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
      const response = await h.command(token, command, args, { request_id: `frontier.${++counter}`, ...extra });
      expect(response.status).toBe(200);
      return response.json() as Promise<CommandResult>;
    };
    const ok = async (...args: Parameters<typeof send>) => {
      const result = await send(...args);
      expect(result.ok, JSON.stringify(result.error)).toBe(true);
      return result;
    };
    await ok(owner.access_token, "ENTER_WORLD");
    const initial = (await h.persistedWorld())!;
    initial.players[owner.player_id].budgets = { energy: 70, compute: 60, attention: 60, storage: 16, influence: 30 };
    await h.seedWorld(initial);
    const state = async () => (await h.persistedWorld())!;
    const topology = async () => Object.fromEntries(Object.entries((await state()).rooms).map(([id, room]) => [id, room.exits]));
    const originalTopology = await topology();
    const observe = async (token = owner.access_token) => {
      const result = await ok(token, "OBSERVE");
      expect(JSON.stringify(result.observation)).not.toContain("PRIVATE_ROOM_SENTINEL");
      return result;
    };
    const refusal = async (token: string, command: string, args: Record<string, unknown>, code: string) => {
      await ok(token, "LOOK"); // Normalize fractional harvest influence using the actual read path.
      const before = await state();
      const result = await send(token, command, args);
      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe(code);
      const after = await state();
      expect(after.sequence).toBe(before.sequence);
      expect(after.rooms).toEqual(before.rooms);
      expect(Object.fromEntries(Object.entries(after.players).map(([id, p]) => [id, { budgets: p.budgets, room_id: p.room_id }])))
        .toEqual(Object.fromEntries(Object.entries(before.players).map(([id, p]) => [id, { budgets: p.budgets, room_id: p.room_id }])));
    };
    await observe();
    await refusal(owner.access_token, "MOVE", { direction: "down" }, "MOVE_REJECTED");
    await ok(owner.access_token, "HARVEST", { entity_id: "entity.salvage-cache", amount: 6 });
    const measuredMove = async (token: string, id: string, direction: string, cost: number, destination: string) => {
      const before = await state();
      expect(before.players[id].budgets.storage).toBeLessThan(16);
      const moved = await ok(token, "MOVE", { direction });
      expect(moved.events).toEqual(expect.arrayContaining([expect.objectContaining({ event_type: "MOVE",
        payload: expect.objectContaining({ to: destination, cost_paid: { energy: cost } }) })]));
      const after = await state();
      expect(after.players[id].room_id).toBe(destination);
      expect(after.players[id].budgets.energy).toBe(before.players[id].budgets.energy - cost);
      expect(after.players[id].budgets.storage).toBe(before.players[id].budgets.storage);
    };
    // A real loaded round trip establishes the pre-construction control.
    await measuredMove(owner.access_token, owner.player_id, "east", 2, "room.b");
    await measuredMove(owner.access_token, owner.player_id, "west", 2, "room.a");
    let assetId: string | undefined;
    if (construct) {
      const before = await state();
      await ok(owner.access_token, "BUILD", { operation: "CONSTRUCT", class: "route_link" });
      const built = await state();
      const asset = built.rooms["room.a"].entities.find(e => e.infra_type === "route_link")!;
      assetId = asset.entity_id;
      expect(asset).toMatchObject({ owner_id: owner.player_id, in_progress: true });
      expect(built.players[owner.player_id].budgets.storage).toBe(before.players[owner.player_id].budgets.storage + 4);
      await refusal(owner.access_token, "BUILD", { operation: "CONNECT", entity_id: assetId, dest: "east" }, "FORBIDDEN");
    }
    const cycleBefore = (await state()).cycle;
    await ok(owner.access_token, "WAIT");
    expect((await state()).cycle).toBe(cycleBefore + 1);
    if (construct) {
      expect((await state()).rooms["room.a"].entities.find(e => e.entity_id === assetId)?.in_progress).toBeFalsy();
      const view = await observe();
      const offers = view.observation?.affordances?.filter(a => a.operation === "CONNECT" && a.target_id === assetId) || [];
      expect(offers.map(a => a.dest)).toEqual(["east"]);
      expect(offers[0]).toMatchObject({ action: "BUILD", available: true });
      for (const dest of ["down", "north", "room.absent"]) {
        await refusal(owner.access_token, "BUILD", { operation: "CONNECT", entity_id: assetId, dest }, "NOT_OBSERVABLE");
      }
      // HTTP admission is structured. A prose line inside LOOK is only a read, not CONNECT.
      const readOnly = await ok(owner.access_token, "LOOK", { line: offers[0].cmd });
      expect(readOnly.events?.some(e => e.payload?.operation === "CONNECT") ?? false).toBe(false);
      expect((await state()).rooms["room.a"].entities.find(e => e.entity_id === assetId)?.dest_room_id).toBeUndefined();
      const envelope = { request_id: "frontier.connect", idempotency_key: "frontier.connect.once" };
      const connectArgs = { operation: offers[0].operation, entity_id: offers[0].target_id, dest: offers[0].dest };
      const before = await state();
      const connected = await ok(owner.access_token, offers[0].action, connectArgs, envelope);
      expect(connected.events).toEqual(expect.arrayContaining([expect.objectContaining({ event_type: "ENTITY_UPDATE",
        payload: expect.objectContaining({ operation: "CONNECT", entity_id: assetId }) })]));
      const after = await state();
      expect(after.players[owner.player_id].budgets.compute).toBe(before.players[owner.player_id].budgets.compute - 1);
      expect(after.rooms["room.a"].entities.find(e => e.entity_id === assetId)?.dest_room_id).toBe("room.b");
      h.restart();
      expect(await send(owner.access_token, offers[0].action, connectArgs, envelope)).toEqual(connected);
      expect((await state()).sequence).toBe(after.sequence);
    } else {
      expect((await observe()).observation?.affordances?.filter(a => a.operation === "CONNECT")).toEqual([]);
    }
    expect(await topology()).toEqual(originalTopology);
    // The accepted utility is a departure-room cargo surcharge waiver, not a new exit.
    await measuredMove(owner.access_token, owner.player_id, "east", construct ? 1 : 2, "room.b");
    await measuredMove(owner.access_token, owner.player_id, "west", 2, "room.a");
    const guest = await mintControllerToken(h.env, { handle: "Frontier Guest", controllerType: "agent", playerId: "player.frontier-guest" });
    await ok(guest.access_token, "ENTER_WORLD");
    await ok(guest.access_token, "HARVEST", { entity_id: "entity.salvage-cache", amount: 2 });
    if (construct) await refusal(guest.access_token, "BUILD", { operation: "CONNECT", entity_id: assetId, dest: "east" }, "NOT_OWNER");
    await measuredMove(guest.access_token, guest.player_id, "east", construct ? 1 : 2, "room.b");
    h.restart();
    const guestView = await observe(guest.access_token);
    expect(guestView.observation?.location?.room_id).toBe("room.b");
    expect((await state()).players[guest.player_id].room_id).toBe("room.b");
    expect(await topology()).toEqual(originalTopology);
    const watch = await h.hit("/v1/watch/live");
    expect(watch.status).toBe(200);
    const wire = JSON.stringify(await watch.json());
    for (const secret of ["PRIVATE_ROOM_SENTINEL", "material_lots", "access_token", "controller_id"]) expect(wire).not.toContain(secret);
    expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  });
});
