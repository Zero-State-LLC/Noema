import { describe, expect, it } from "vitest";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";
import { fillsActionSlot } from "../src/player-tempo";
import { roomMaterialArchetype, harvestGrade, MATERIAL_ARCHETYPES, type MaterialArchetype, type MaterialLot, type LotGrade } from "../src/lots";
import { createCraftedItem, effectiveStorageCapacity, carriedItemBulk } from "../src/items";
import { scoreContest } from "../src/contest";
import type { PlayerPrincipal } from "../src/types";

const noopSettle = async () => true;

type AffordabilityCase = {
  material?: MaterialArchetype;
  name: string;
  lots?: MaterialLot[];
  cargo: number;
  succeeds: boolean;
  legacyGrade?: LotGrade;
  equipment?: "tool" | "rig";
  energy?: number;
  compute?: number;
};

describe("#987 public material affordability parity", () => {
  const sound = (amount: number): MaterialLot => ({ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount });
  const refined = (amount: number): MaterialLot => ({ material: "SALVAGE_COMPOSITE", grade: "REFINED", amount });
  const silica = (amount: number, grade: LotGrade = "SOUND"): MaterialLot => ({ material: "SILICA_CELL", grade, amount });
  const refineCases: AffordabilityCase[] = [
    { name: "exact SOUND pair", lots: [sound(2)], cargo: 2, succeeds: true },
    { name: "preserves existing REFINED", lots: [sound(2), refined(3)], cargo: 5, succeeds: true },
    { name: "REFINED only", lots: [refined(2)], cargo: 2, succeeds: false },
    { name: "one SOUND cannot borrow REFINED", lots: [sound(1), refined(2)], cargo: 3, succeeds: false },
    { name: "WORN cannot replace SOUND", lots: [{ ...sound(2), grade: "WORN" }], cargo: 2, succeeds: false },
    { name: "trim removes one SOUND", lots: [sound(2)], cargo: 1, succeeds: false },
    { name: "trim leaves only REFINED", lots: [sound(2), refined(2)], cargo: 2, succeeds: false },
    { name: "legacy default SOUND shortfall", cargo: 2, succeeds: true },
    { name: "legacy WORN shortfall", cargo: 2, legacyGrade: "WORN", succeeds: false },
    { name: "legacy REFINED shortfall", cargo: 2, legacyGrade: "REFINED", succeeds: false },
    { name: "carried tool bulk is not cargo", lots: [sound(2)], cargo: 1, equipment: "tool", succeeds: false },
    { name: "equipped rig extends capacity", lots: [sound(2)], cargo: 2, equipment: "rig", succeeds: true },
    { name: "energy gates affordable materials", lots: [sound(2)], cargo: 2, energy: 1, succeeds: false },
    { name: "compute gates affordable materials", lots: [sound(2)], cargo: 2, compute: 0, succeeds: false },
  ];
  const computeCases: AffordabilityCase[] = [
    { name: "no silica", lots: [sound(2)], cargo: 2, succeeds: false },
    { name: "one silica", lots: [silica(1)], cargo: 1, succeeds: false },
    { name: "two silica", lots: [silica(2)], cargo: 2, succeeds: true },
    { name: "WORN and REFINED silica qualify", lots: [silica(1, "WORN"), silica(1, "REFINED")], cargo: 2, succeeds: true },
    { name: "trim removes silica", lots: [silica(2)], cargo: 1, succeeds: false },
    { name: "legacy shortfall is not silica", cargo: 2, succeeds: false },
    { name: "carried tool bulk is not silica", lots: [silica(2)], cargo: 1, equipment: "tool", succeeds: false },
    { name: "equipped rig capacity retains silica", lots: [silica(2)], cargo: 2, equipment: "rig", succeeds: true },
    { name: "energy required", lots: [silica(2)], cargo: 2, energy: 0, succeeds: false },
    { name: "compute cap", lots: [silica(2)], cargo: 2, compute: 64, succeeds: false },
  ];

  for (const operation of ["REFINE", "CONVERT"] as const) {
    const cases = operation === "REFINE"
      ? MATERIAL_ARCHETYPES.flatMap(material => refineCases.map(c => ({ ...c, name: `${material}: ${c.name}`, material,
        lots: c.lots?.map(l => ({ ...l, material })),
        // Legacy reconciliation only credits SALVAGE_COMPOSITE, never regional ore/cells.
        succeeds: c.succeeds && (c.lots !== undefined || material === "SALVAGE_COMPOSITE"),
      })))
      : computeCases;
    it.each(cases)(`${operation}: $name`, async (testCase) => {
      const material = testCase.material ?? "SALVAGE_COMPOSITE";
      const w = makeItemWorld(`world-987-${operation}-${testCase.name}`);
      const p = principalFor("affordability");
      w.rooms[w.entry_room_id].entities.push({
        entity_id: "entity.annex-987", label: "annex", entity_type: "INFRASTRUCTURE",
        infra_type: "archive_annex", condition: 100,
      });
      await applyWorldCommand(w, p, { request_id: "enter", command: "ENTER_WORLD" }, noopSettle);
      const pl = w.players[p.player_id];
      pl.budgets.energy = testCase.energy ?? 20;
      pl.budgets.compute = testCase.compute ?? 10;
      pl.material_lots = testCase.lots;
      pl.lot_grades = testCase.legacyGrade ? { storage: testCase.legacyGrade } : {};
      if (testCase.equipment) {
        const item = createCraftedItem({
          archetype: testCase.equipment === "rig" ? "cargo_rig" : "arc_welder",
          owner_id: p.player_id, creator_id: p.player_id, forged_cycle: w.cycle,
          sequence: w.sequence, lowestLotGrade: "SOUND", allRefined: false,
        });
        if (testCase.equipment === "rig") item.equipped_slot = "RIG_SLOT";
        w.items = { [item.item_id]: item };
      }
      pl.budgets.storage = effectiveStorageCapacity(w.items, p.player_id) - carriedItemBulk(w.items, p.player_id) - testCase.cargo;
      const beforeLots = structuredClone(pl.material_lots);
      const beforeBudgets = { ...pl.budgets };
      const look = await applyWorldCommand(w, p, { request_id: "look", command: "LOOK" }, noopSettle);
      expect(look.ok).toBe(true);
      const affordance = look.observation?.affordances?.find((a) =>
        a.operation === operation && (operation === "REFINE" ? a.material === material : a.convert_mode === "compute"),
      );
      expect(affordance?.available ?? false).toBe(testCase.succeeds);
      // LOOK must project reconciliation, never persist a trim or credit.
      expect(pl.material_lots).toEqual(beforeLots);
      expect(pl.budgets.storage).toBe(beforeBudgets.storage);
      // LOOK pays attention normally. Snapshot after it for atomic refusal checks.
      beforeBudgets.attention = pl.budgets.attention;
      const result = await applyWorldCommand(w, p, {
        request_id: "act", command: "COMMIT",
        arguments: operation === "REFINE"
          ? { operation, material }
          : { operation, convert_mode: "compute" },
      }, noopSettle);
      expect(result.ok).toBe(testCase.succeeds);
      if (!testCase.succeeds) {
        expect(result.error?.code).toBe("BUDGET_EXCEEDED");
        expect(pl.material_lots).toEqual(beforeLots);
        expect(pl.budgets).toEqual(beforeBudgets);
      } else if (operation === "REFINE") {
        const priorRefined = beforeLots?.find((l) => l.grade === "REFINED")?.amount ?? 0;
        expect(pl.material_lots).toEqual([expect.objectContaining({
          material, grade: "REFINED", amount: priorRefined + 1,
        })]);
        expect(pl.budgets.storage).toBe(beforeBudgets.storage + 1);
        expect(pl.budgets.energy).toBe(beforeBudgets.energy - 2);
        expect(pl.budgets.compute).toBe(beforeBudgets.compute - 1);
      } else {
        expect(pl.material_lots).toEqual([]);
        expect(pl.budgets.storage).toBe(beforeBudgets.storage + 2);
        expect(pl.budgets.energy).toBe(beforeBudgets.energy - 1);
        expect(pl.budgets.compute).toBe(beforeBudgets.compute + 5);
      }
    });
  }
});

function principalFor(id: string): PlayerPrincipal {
  return {
    player_id: `player.${id}`,
    agent_id: `agent.${id}`,
    session_id: `sess.${id}`,
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "agent-token",
  };
}

function makeItemWorld(id: string): WorldRuntime {
  return {
    world_id: id,
    world_name: "Perihelion Reach",
    world_seed: "seed-rfc0139",
    cycle: 5,
    sequence: 10,
    entry_room_id: "room.foundry-corridor",
    rooms: {
      "room.foundry-corridor": {
        room_id: "room.foundry-corridor",
        name: "Foundry Corridor",
        description: "Heavy ore smelting bays.",
        exits: [{ direction: "east", to_room_id: "room.civic-exchange" }],
        entities: [
          {
            entity_id: "entity.ore-vein-1",
            label: "ore-vein-1",
            entity_type: "RESOURCE_NODE",
            condition: 90,
            stock_resource: "materials",
            stock_amount: 12,
            max_stock: 18,
            regen_rate: 1,
          },
          {
            entity_id: "entity.workshop-test",
            label: "workshop",
            entity_type: "INFRASTRUCTURE",
            infra_type: "workshop",
            condition: 100,
          },
          {
            entity_id: "entity.generator-test",
            label: "generator",
            entity_type: "INFRASTRUCTURE",
            infra_type: "generator",
            condition: 90,
          },
        ],
      },
      "room.civic-exchange": {
        room_id: "room.civic-exchange",
        name: "Civic Exchange",
        description: "Central barter deck.",
        exits: [{ direction: "west", to_room_id: "room.foundry-corridor" }],
        entities: [],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

describe("RFC-0139: regional material lots, portable items, tools, rigs, and contest weapons", () => {
  it("maps Perihelion rooms to regional material archetypes and applies plasma_cutter REFINED harvest grade", () => {
    expect(roomMaterialArchetype("room.foundry-corridor")).toBe("FERROUS_ORE");
    expect(roomMaterialArchetype("room.generator-hall")).toBe("SILICA_CELL");
    expect(roomMaterialArchetype("room.civic-exchange")).toBe("SALVAGE_COMPOSITE");
    expect(harvestGrade(40, false)).toBe("WORN");
    expect(harvestGrade(90, false)).toBe("SOUND");
    expect(harvestGrade(90, true)).toBe("REFINED");
  });

  it("crafts arc_welder with auto-equip, enforces non-slot EQUIP/UNEQUIP max 2/cycle, and applies repair bonuses", async () => {
    const w = makeItemWorld("world-rfc0139-1");
    const p = principalFor("artificer");
    await applyWorldCommand(w, p, { request_id: "r-enter", command: "ENTER_WORLD" }, noopSettle);
    const room = w.rooms["room.foundry-corridor"];
    const pl = w.players[p.player_id];
    pl.budgets.energy = 40;
    pl.budgets.compute = 20;
    pl.budgets.storage = 13; // 3 occupied
    pl.material_lots = [
      { material: "FERROUS_ORE", grade: "SOUND", amount: 2 },
      { material: "SILICA_CELL", grade: "SOUND", amount: 1 },
    ];

    expect(fillsActionSlot("COMMIT", "EQUIP")).toBe(false);
    expect(fillsActionSlot("COMMIT", "UNEQUIP")).toBe(false);
    expect(fillsActionSlot("COMMIT", "CRAFT")).toBe(true);

    const craft = await applyWorldCommand(
      w,
      p,
      { request_id: "r-craft", command: "CRAFT", arguments: { recipe_id: "arc_welder" } },
      noopSettle,
    );
    expect(craft.ok).toBe(true);
    const inv = craft.observation?.inventory || [];
    expect(inv.length).toBe(1);
    expect(inv[0].archetype_id).toBe("arc_welder");
    expect(inv[0].equipped_slot).toBe("TOOL_SLOT");
    expect(craft.observation?.equipment?.TOOL_SLOT?.archetype_id).toBe("arc_welder");

    const itemId = inv[0].item_id;
    const u1 = await applyWorldCommand(
      w,
      p,
      { request_id: "r-u1", command: "UNEQUIP", arguments: { item_id: itemId } },
      noopSettle,
    );
    expect(u1.ok).toBe(true);
    const e1 = await applyWorldCommand(
      w,
      p,
      { request_id: "r-e1", command: "EQUIP", arguments: { item_id: itemId } },
      noopSettle,
    );
    expect(e1.ok).toBe(true);
    const u2 = await applyWorldCommand(
      w,
      p,
      { request_id: "r-u2", command: "UNEQUIP", arguments: { item_id: itemId } },
      noopSettle,
    );
    expect(u2.ok).toBe(false);
    expect(u2.error?.code).toBe("FORBIDDEN");

    room.entities.push({
      entity_id: "entity.relay-wear",
      label: "relay-wear",
      entity_type: "INFRASTRUCTURE",
      infra_type: "relay",
      condition: 50,
    });
    pl.budgets.storage = 13;
    pl.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 2 }];
    const energyBefore = pl.budgets.energy;
    const rep = await applyWorldCommand(
      w,
      p,
      { request_id: "r-rep", command: "COMMIT", arguments: { operation: "REPAIR", entity_id: "entity.relay-wear" } },
      noopSettle,
    );
    expect(rep.ok).toBe(true);
    expect(energyBefore - pl.budgets.energy).toBe(2);
    const relayAfter = room.entities.find((e) => e.entity_id === "entity.relay-wear");
    expect(relayAfter?.condition).toBe(75);
    expect(w.items?.[itemId]?.condition).toBe(96);
  });

  it("refines 2 SOUND lots into 1 REFINED lot and crafts TEMPERED condition 120 items", async () => {
    const w = makeItemWorld("world-rfc0139-2");
    const p = principalFor("refiner");
    await applyWorldCommand(w, p, { request_id: "r-enter", command: "ENTER_WORLD" }, noopSettle);
    const pl = w.players[p.player_id];
    pl.budgets.energy = 50;
    pl.budgets.compute = 30;
    pl.budgets.storage = 10;
    pl.material_lots = [
      { material: "FERROUS_ORE", grade: "SOUND", amount: 4 },
      { material: "SILICA_CELL", grade: "SOUND", amount: 2 },
    ];

    const r1 = await applyWorldCommand(
      w,
      p,
      { request_id: "ref-1", command: "REFINE", arguments: { material: "FERROUS_ORE" } },
      noopSettle,
    );
    const r2 = await applyWorldCommand(
      w,
      p,
      { request_id: "ref-2", command: "REFINE", arguments: { material: "FERROUS_ORE" } },
      noopSettle,
    );
    const r3 = await applyWorldCommand(
      w,
      p,
      { request_id: "ref-3", command: "REFINE", arguments: { material: "SILICA_CELL" } },
      noopSettle,
    );
    expect(r1.ok && r2.ok && r3.ok).toBe(true);

    const craft = await applyWorldCommand(
      w,
      p,
      { request_id: "craft-temp", command: "CRAFT", arguments: { recipe_id: "arc_welder", prefer_refined: true } },
      noopSettle,
    );
    expect(craft.ok).toBe(true);
    const welded = craft.observation?.inventory?.[0];
    expect(welded?.quality).toBe("TEMPERED");
    expect(welded?.condition).toBe(120);
    expect(welded?.max_condition).toBe(120);
  });

  it("handles power_cell discharge -> depleted_cell -> generator RECHARGE lifecycle and cargo_rig move waiver", async () => {
    const w = makeItemWorld("world-rfc0139-3");
    const p = principalFor("hauler");
    await applyWorldCommand(w, p, { request_id: "r-enter", command: "ENTER_WORLD" }, noopSettle);
    const pl = w.players[p.player_id];
    pl.budgets.energy = 20;
    pl.budgets.compute = 20;
    pl.budgets.storage = 10;
    pl.material_lots = [
      { material: "SILICA_CELL", grade: "SOUND", amount: 1 },
      { material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 3 },
      { material: "FERROUS_ORE", grade: "SOUND", amount: 2 },
    ];

    const cCell = await applyWorldCommand(
      w,
      p,
      { request_id: "c-cell", command: "CRAFT", arguments: { recipe_id: "power_cell" } },
      noopSettle,
    );
    expect(cCell.ok).toBe(true);
    const cellId = cCell.observation?.inventory?.find((i) => i.archetype_id === "power_cell")?.item_id!;
    const eBeforeUse = pl.budgets.energy;
    const used = await applyWorldCommand(
      w,
      p,
      { request_id: "u-cell", command: "USE_ITEM", arguments: { item_id: cellId } },
      noopSettle,
    );
    expect(used.ok).toBe(true);
    expect(pl.budgets.energy).toBe(eBeforeUse + 12);
    expect(w.items?.[cellId]?.archetype).toBe("depleted_cell");

    const rech = await applyWorldCommand(
      w,
      p,
      { request_id: "rc-cell", command: "RECHARGE", arguments: { item_id: cellId } },
      noopSettle,
    );
    expect(rech.ok).toBe(true);
    expect(w.items?.[cellId]?.archetype).toBe("power_cell");
    expect(w.items?.[cellId]?.condition).toBe(100);

    const cRig = await applyWorldCommand(
      w,
      p,
      { request_id: "c-rig", command: "CRAFT", arguments: { recipe_id: "cargo_rig" } },
      noopSettle,
    );
    expect(cRig.ok).toBe(true);
    expect(cRig.observation?.equipment?.RIG_SLOT?.archetype_id).toBe("cargo_rig");
    expect(pl.budgets.storage).toBeGreaterThan(16);

    // Move while carrying cargo with cargo_rig equipped: energy cost is 1 (cargo extra waived)
    const eBeforeMove = pl.budgets.energy;
    const mv = await applyWorldCommand(
      w,
      p,
      { request_id: "mv-1", command: "MOVE", arguments: { direction: "east" } },
      noopSettle,
    );
    expect(mv.ok).toBe(true);
    expect(eBeforeMove - pl.budgets.energy).toBe(1);
  });

  it("scores contest-rules/0.2.1 equipment modifiers in pure integer millipoints", () => {
    const base = scoreContest({
      form: "INFRASTRUCTURE_DISRUPTION",
      declarer_stake: { energy: 10, influence: 6, compute: 2 },
      defender_stake: { energy: 6, influence: 4 },
      infra_condition: 80,
      seed_perturbation: 0,
    });
    const armed = scoreContest({
      form: "INFRASTRUCTURE_DISRUPTION",
      declarer_stake: { energy: 10, influence: 6, compute: 2 },
      defender_stake: { energy: 6, influence: 4 },
      infra_condition: 80,
      attacker_weapon_bonus_mp: 140,
      defender_gear_bonus_mp: 100,
      seed_perturbation: 0,
    });
    expect(armed.score - base.score).toBe(40);
  });
});
