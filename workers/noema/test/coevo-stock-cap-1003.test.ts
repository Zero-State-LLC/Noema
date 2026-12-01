/**
 * Regression suite for #1003:
 *  1) coevolveAfterAction must grow harvestable max_stock at most once per cycle per entity
 *     and never exceed MAX_NODE_STOCK.
 *  2) sanitizeCorruptedNodeStocks / DO load() repairs corrupted snapshots (e.g. 1.505e144 or Infinity)
 *     back down to <= MAX_NODE_STOCK while preserving all entered players, budgets, items, and ledger sequence.
 */
import { describe, expect, it } from "vitest";
import { cloneBudgets, DEFAULT_BUDGETS, enrichEntity } from "../src/actions";
import { MAX_NODE_STOCK } from "../src/resource-production";
import {
  applyWorldCommand,
  sanitizeCorruptedNodeStocks,
  type WorldRuntime,
} from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";
import { harness, WORLD } from "./agent-http-do-fixture";

const FOUNDING_HANDLES = [
  "Aphelia-Founder",
  "Tallow-Quartermaster",
  "Rivet-Custodian",
  "Vellum-Archivist",
  "Cantor-Speaker",
  "Perigee-Surveyor",
] as const;

function makePrincipal(playerId: string): PlayerPrincipal {
  return {
    player_id: playerId,
    agent_id: `agent.${playerId}`,
    session_id: "sess.1003",
    controller_id: `ctrl.${playerId}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
}

function makeCoevoWorld(): WorldRuntime {
  const players: WorldRuntime["players"] = {};
  FOUNDING_HANDLES.forEach((handle, idx) => {
    const id = `player.${handle.toLowerCase()}`;
    players[id] = {
      room_id: "room.hub",
      entered: true,
      handle,
      budgets: cloneBudgets({
        ...DEFAULT_BUDGETS,
        attention: 40 + idx,
        compute: 40 + idx,
        energy: 40 + idx,
        influence: 10 + idx,
        storage: 20 + idx,
      }),
      material_lots: [{ material: "SILICA_CELL", grade: "SOUND", amount: 2 + idx }],
      practice: { catalog_id: "mastery-catalog/gc1-s1", tracks: {}, recognition: {} },
      trade_memory: { catalog_id: "social-memory-catalog/gc3-s0", edges: {} },
      danger_memory: { catalog_id: "social-memory-catalog/gc3-s1", edges: {} },
      deceptive_memory: { catalog_id: "social-memory-catalog/gc3-s6", edges: {} },
    };
  });

  return {
    world_id: WORLD,
    world_name: "Perihelion-Reach-3",
    cycle: 3,
    sequence: 412,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Civic Exchange",
        description: "Central node room.",
        exits: [],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage-cache",
            label: "salvage-cache",
            entity_type: "RESOURCE",
            stock_resource: "materials",
            stock_amount: 100,
            max_stock: 18,
            regen_rate: 1.15,
          }),
          enrichEntity({
            entity_id: "entity.relay-7",
            label: "relay",
            entity_type: "INFRASTRUCTURE",
            condition: 90,
          }),
        ],
      },
    },
    players,
    trades: {},
    messages: [],
    organizations: {},
    items: {
      "item.custom": {
        item_id: "item.custom",
        archetype: "chrono_lens",
        label: "Chronometer",
        category: "TOOL",
        quality: "STANDARD",
        condition: 100,
        max_condition: 100,
        bulk: 1,
        equipped_bulk: 1,
        location: { kind: "ROOM", room_id: "room.hub" },
        owner_id: "player.aphelia-founder",
        creator_id: "player.aphelia-founder",
        forged_cycle: 1,
      },
    },
    seen_idempotency: {},
    unsettled: [],
    co_evolution: {
      harvest_pressure: { "room.hub": 10 },
      regen_mod: {},
      protocol_strength: {},
    },
    genesis_evolutions: [],
  };
}

describe("#1003 coevolveAfterAction capacity guard and sanitization", () => {
  it("grows max_stock at most once per cycle even under repeated harvests in the same cycle", async () => {
    const world = makeCoevoWorld();
    const principal = makePrincipal("player.aphelia-founder");
    const getNode = () => world.rooms["room.hub"].entities[0];
    getNode().stock_amount = 18;
    getNode().max_stock = 18;

    for (let i = 0; i < 12; i += 1) {
      getNode().stock_amount = 18;
      world.players[principal.player_id].budgets.energy = 50;
      world.players[principal.player_id].budgets.compute = 50;
      world.players[principal.player_id].budgets.storage = 50;
      const res = await applyWorldCommand(
        world,
        principal,
        {
          request_id: `req.harvest.${i}`,
          command: "HARVEST",
          arguments: { target_id: "entity.salvage-cache" },
          idempotency_key: `idem.harvest.${i}`,
        },
        async () => true,
      );
      expect(res.ok).toBe(true);
    }

    expect(getNode().max_stock).toBe(20);
    expect(world.co_evolution?.last_evo_cycle).toBe(3);
    expect(getNode().last_evo_cycle).toBe(3);
    const capEvents = (world.genesis_evolutions || []).filter((ev) => ev.kind === "MICRO_GENESIS_CAPACITY");
    expect(capEvents).toHaveLength(1);
    expect(capEvents[0].cycle).toBe(3);
  });

  it("caps max_stock strictly at MAX_NODE_STOCK across many adaptation cycles", async () => {
    const world = makeCoevoWorld();
    const principal = makePrincipal("player.aphelia-founder");
    const getNode = () => world.rooms["room.hub"].entities[0];
    getNode().max_stock = 18;

    for (let c = 0; c <= 120; c += 3) {
      world.cycle = c;
      world.co_evolution!.harvest_pressure["room.hub"] = 10;
      getNode().stock_amount = 10;
      world.players[principal.player_id].budgets.energy = 50;
      world.players[principal.player_id].budgets.compute = 50;
      world.players[principal.player_id].budgets.attention = 50;
      world.players[principal.player_id].budgets.storage = 50;
      const res = await applyWorldCommand(
        world,
        principal,
        {
          request_id: `req.cap.${c}`,
          command: "HARVEST",
          arguments: { target_id: "entity.salvage-cache" },
          idempotency_key: `idem.cap.${c}`,
        },
        async () => true,
      );
      expect(res.ok).toBe(true);
      expect(getNode().max_stock).toBeLessThanOrEqual(MAX_NODE_STOCK);
      expect(Number.isFinite(getNode().max_stock)).toBe(true);
      expect(Number.isFinite(getNode().regen_rate ?? 0)).toBe(true);
    }

    expect(getNode().max_stock).toBe(MAX_NODE_STOCK);
    const capEvents = (world.genesis_evolutions || []).filter((ev) => ev.kind === "MICRO_GENESIS_CAPACITY");
    expect(capEvents.at(-1)?.details).toContain(`-> ${MAX_NODE_STOCK}`);
    // Further adaptation triggers must not push redundant events once already at MAX_NODE_STOCK
    const countAtCap = capEvents.length;
    world.cycle = 126;
    getNode().stock_amount = 10;
    world.players[principal.player_id].budgets.storage = 50;
    await applyWorldCommand(
      world,
      principal,
      {
        request_id: "req.cap.after",
        command: "HARVEST",
        arguments: { target_id: "entity.salvage-cache" },
        idempotency_key: "idem.cap.after",
      },
      async () => true,
    );
    expect((world.genesis_evolutions || []).filter((ev) => ev.kind === "MICRO_GENESIS_CAPACITY").length).toBe(
      countAtCap,
    );
  });

  it("repairs a 1.505e144 corrupted snapshot on DO load while preserving all entered players and ledger sequence", async () => {
    const corrupted = makeCoevoWorld();
    corrupted.rooms["room.hub"].entities[0].max_stock = 1.505e144;
    corrupted.rooms["room.hub"].entities[0].stock_amount = 1.505e144;
    corrupted.rooms["room.hub"].entities[0].regen_rate = Number.POSITIVE_INFINITY;

    const expectedPlayers = structuredClone(corrupted.players);
    const expectedSequence = corrupted.sequence;
    const expectedItems = structuredClone(corrupted.items);

    const h = harness(corrupted);
    const res = await h.hit("/v1/watch/live");
    expect(res.status).toBe(200);

    const live = h.liveWorld();
    const persisted = await h.persistedWorld();
    for (const w of [live, persisted]) {
      expect(w).toBeTruthy();
      const repairedNode = w!.rooms["room.hub"].entities.find((e) => e.entity_id === "entity.salvage-cache");
      expect(repairedNode?.max_stock).toBe(MAX_NODE_STOCK);
      expect(repairedNode?.stock_amount).toBe(MAX_NODE_STOCK);
      expect(Number.isFinite(repairedNode?.regen_rate ?? 0)).toBe(true);
      expect(w!.sequence).toBe(expectedSequence);
      expect(w!.items).toEqual(expectedItems);
      for (const handle of FOUNDING_HANDLES) {
        const pid = `player.${handle.toLowerCase()}`;
        expect(w!.players[pid].entered).toBe(true);
        expect(w!.players[pid].handle).toBe(handle);
        expect(w!.players[pid].budgets).toEqual(expectedPlayers[pid].budgets);
        expect(w!.players[pid].material_lots).toEqual(expectedPlayers[pid].material_lots);
      }
    }
  });

  it("sanitizeCorruptedNodeStocks is idempotent and leaves healthy compatibility stock_amount <= MAX_NODE_STOCK intact", () => {
    const world = makeCoevoWorld();
    const node = world.rooms["room.hub"].entities[0];
    node.max_stock = 18;
    node.stock_amount = 40; // existing compatibility fixture shape
    expect(sanitizeCorruptedNodeStocks(world)).toBe(false);
    expect(node.stock_amount).toBe(40);
    expect(node.max_stock).toBe(18);

    node.max_stock = Number.POSITIVE_INFINITY;
    node.stock_amount = 250;
    expect(sanitizeCorruptedNodeStocks(world)).toBe(true);
    expect(node.max_stock).toBe(MAX_NODE_STOCK);
    expect(node.stock_amount).toBe(MAX_NODE_STOCK);
    expect(sanitizeCorruptedNodeStocks(world)).toBe(false);
  });
});
