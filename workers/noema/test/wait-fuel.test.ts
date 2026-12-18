import { buildWatchLive } from "../src/watch-live";
import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";

function principal(name: string): PlayerPrincipal {
  return {
    player_id: "player." + name, agent_id: "agent." + name, controller_id: "ctrl." + name,
    session_id: "sess." + name, protocol_version: "1", controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    authentication_context: "agent-token",
  };
}

const seller = principal("Mica");
const buyer = principal("Opal");
const origin = { room_id: "room.archive", room_name: "Archive", producer_id: seller.player_id };
const cell = { material: "SILICA_CELL", grade: "REFINED", origin_room_id: origin.room_id } as const;

async function trial(units: number, energy: number, reserved = 0) {
  const g = await previewGenesis({
    world_id: "test.hosted-canonical.ewm-cutover", world_name: "Mesa",
    world_seed: "foundry-1", profile_id: "EWM_ENHANCED",
  });
  const world = cycle0ToWorld(g.cycle0);
  const run = async (p: PlayerPrincipal, request_id: string, command: string, args: Record<string, unknown> = {}) => {
    const result = await applyWorldCommand(world, p, { request_id, command, arguments: args }, async () => true);
    expect(result.ok).toBe(true);
    return result;
  };
  for (const p of [seller, buyer]) await run(p, "enter", "ENTER_WORLD");
  const player = world.players[seller.player_id];
  player.budgets.energy = energy;
  player.budgets.storage = 16 - units;
  if (units) {
    player.material_lots = [{ ...cell, amount: units }];
    player.lot_grades = { storage: "REFINED", compute: "SOUND" };
    player.lot_origins = { storage: origin, compute: origin };
  }
  if (reserved) await run(seller, "reserve", "TRADE", {
    phase: "propose", counterparty_id: buyer.player_id, offered: { storage: reserved }, requested: { compute: 1 },
  });
  return { world, player, run, wait: (id = "wait") => run(seller, id, "WAIT") };
}

describe("WAIT cargo accounting", () => {
  it("burns the last unit once, clamps energy, and clears only storage metadata", async () => {
    const { player, wait } = await trial(1, 79);
    const first = await wait();
    expect(player.budgets).toMatchObject({ storage: 16, energy: 80 });
    expect(player.material_lots).toEqual([]);
    expect(first.observation?.material_lots).toEqual([]);
    expect(player.lot_grades).toEqual({ compute: "SOUND" });
    expect(player.lot_origins).toEqual({ compute: origin });
    expect((await wait()).events).toEqual(first.events);
    expect(player.budgets).toMatchObject({ storage: 16, energy: 80 });
  });

  it("consumes only unreserved cargo and leaves the existing trade deliverable", async () => {
    const { player, world, wait, run } = await trial(3, 10, 2);
    await wait();
    await wait(); // Same request cannot charge twice.
    await wait("later");
    expect(player.budgets).toMatchObject({ storage: 14, energy: 12 });
    expect(player.material_lots).toEqual([{ ...cell, amount: 2 }]);
    expect(player.lot_origins?.storage).toEqual(origin);
    const [trade] = Object.values(world.trades);
    await run(buyer, "accept", "TRADE", { phase: "accept", trade_id: trade.trade_id });
    expect(world.players[buyer.player_id].material_lots).toEqual([{ ...cell, amount: 2 }]);
    expect(player.material_lots).toEqual([]);
  });

  it("recomputes the grade from the remaining lots and drops unsupported attribution", async () => {
    const { player, wait } = await trial(2, 10);
    player.material_lots = [{ ...cell, amount: 1 }, {
      material: "SALVAGE_COMPOSITE", grade: "SOUND", origin_room_id: "room.outer-works", amount: 1,
    }];
    player.lot_grades!.storage = "SOUND";
    player.lot_origins!.storage = { ...origin, room_id: "room.outer-works" };
    await wait();
    expect(player.material_lots).toEqual([{ ...cell, amount: 1 }]);
    expect(player.lot_grades?.storage).toBe("REFINED");
    expect(player.lot_origins?.storage).toBeUndefined();
  });

  it("frees precisely one cargo slot on full-hold emergency rest after quorum", async () => {
    const { world, player, run, wait } = await trial(16, 0);
    await run(buyer, "quorum", "WAIT");
    await wait();
    expect(world.cycle).toBe(1);
    expect(player.budgets).toMatchObject({ energy: 2, storage: 1 });
    expect(player.material_lots).toEqual([{ ...cell, amount: 15 }]);
  });

  it("does not release a reserved slot on full-hold emergency rest", async () => {
    const { player, wait } = await trial(16, 0, 16);
    await wait();
    expect(player.budgets).toMatchObject({ energy: 2, storage: 0 });
    expect(player.material_lots).toEqual([{ ...cell, amount: 16 }]);
  });

  it("uses actual rig capacity and excludes item bulk", async () => {
    const { world, player, wait } = await trial(1, 0);
    world.items = { rig: {
      item_id: "rig", archetype: "cargo_rig", category: "RIG", equipped_slot: "RIG_SLOT",
      condition: 100, max_condition: 100, quality: "STANDARD", label: "Rig", bulk: 2, equipped_bulk: 1,
      location: { kind: "CONTAINER", container_entity_id: seller.player_id },
      owner_id: seller.player_id, creator_id: seller.player_id, forged_cycle: 0,
    } };
    player.budgets.storage = 20; // Capacity 22 minus equipped rig and one cell.
    await wait();
    expect(player.budgets).toMatchObject({ storage: 21, energy: 2 });
    expect(player.material_lots).toEqual([]);
    await wait("again");
    expect(player.budgets).toMatchObject({ storage: 21, energy: 2 });
    player.budgets.energy = 0;
    await wait("empty-rig");
    expect(player.budgets).toMatchObject({ storage: 21, energy: 2 });
  });

  it("accounts for committed-cycle spoilage separately from fuel", async () => {
    const { player, run, wait } = await trial(3, 10);
    player.material_lots = [{ ...cell, amount: 2 }, { material: "SILICA_CELL", amount: 1, grade: "WORN" }];
    player.lot_grades!.storage = "WORN";
    await run(buyer, "quorum", "WAIT");
    const result = await wait();
    expect(result.events?.filter(e => e.payload?.reason === "SPOILAGE")).toHaveLength(1);
    expect(player.budgets).toMatchObject({ storage: 15, energy: 12 });
    expect(player.material_lots).toEqual([{ ...cell, amount: 1 }]);
    expect(player.lot_grades?.storage).toBe("REFINED");
  });

  it("does not rewrite lots at the grant or consume cargo on empty-hold rest", async () => {
    const fullEnergy = await trial(2, 80);
    await fullEnergy.wait();
    expect(fullEnergy.player.budgets).toMatchObject({ energy: 80, storage: 14 });
    expect(fullEnergy.player.material_lots).toEqual([{ ...cell, amount: 2 }]);
    const empty = await trial(0, 1);
    await empty.wait();
    expect(empty.player.budgets).toMatchObject({ energy: 2, storage: 16 });
  });
});

const industry = { frontier_version: "annex/1", industry_version: "industry/1" } as const;

describe("industry WAIT receipts", () => {
  it("settles nonquorum fuel exactly once with the clamped gain and keeps it out of WATCH", async () => {
    const { world, player } = await trial(2, 79);
    Object.assign(world, industry);
    const sequence = world.sequence;
    const calls: string[] = [];
    const submit = () => applyWorldCommand(world, seller, { request_id: "fuel", command: "WAIT" }, async ev => {
      calls.push(ev.event_id);
      return true;
    });
    const receipt = await submit();
    expect(receipt.settled).toBe(true);
    expect(world.cycle).toBe(0);
    expect(world.sequence).toBe(sequence + 1);
    const paid = receipt.events!.filter(ev => ev.event_type === "BUDGET_CONSUMED");
    expect(paid).toHaveLength(1);
    expect(paid[0].payload).toEqual({
      reason: "WAIT_FUEL", player_id: seller.player_id, cost_paid: { storage: 1 }, energy_gained: 1,
    });
    expect(paid[0].sequence).toBe(world.sequence);
    expect(await submit()).toEqual(receipt);
    expect(calls).toEqual([paid[0].event_id]);
    expect(player.budgets).toMatchObject({ storage: 15, energy: 80 });
    const frame = buildWatchLive({
      world_id: world.world_id, cycle: world.cycle, sequence: world.sequence,
      rooms: world.rooms, players: [], events: paid,
    });
    expect(JSON.stringify(frame)).not.toMatch(/WAIT_FUEL|player\.Mica|energy_gained|cost_paid|BUDGET_CONSUMED/);
  });

  it.each(["WAIT_FUEL", "SPOILAGE"])("surfaces a declined %s despite success on other cycle events", async reason => {
    const { world, player, run } = await trial(3, 10);
    Object.assign(world, industry);
    player.material_lots = [{ ...cell, amount: 2 }, { material: "SILICA_CELL", amount: 1, grade: "WORN" }];
    player.lot_grades!.storage = "WORN";
    await run(buyer, "quorum", "WAIT");
    const env = { request_id: "denied", command: "WAIT" };
    const result = await applyWorldCommand(world, seller, env, async e => e.payload.reason !== reason);
    expect(result).toMatchObject({ ok: true, settled: false });
    expect(world.unsettled.map(e => e.payload.reason)).toEqual([reason]);
    expect(result.events?.filter(e => e.payload?.reason === "WAIT_FUEL")).toMatchObject([{
      payload: { energy_gained: 2, cost_paid: { storage: 1 } },
    }]);
    expect(await applyWorldCommand(world, seller, env, async () => { throw Error("duplicate settlement"); })).toEqual(result);
  });

  it("charges full-hold lockout rest but records no burn without consumed cargo", async () => {
    const { world, run, wait } = await trial(16, 0);
    Object.assign(world, industry);
    await run(buyer, "quorum", "WAIT");
    const result = await wait();
    expect(result.settled).toBe(true);
    expect(result.events?.filter(e => e.payload?.reason === "WAIT_FUEL")).toMatchObject([{
      payload: { energy_gained: 2, cost_paid: { storage: 1 } },
    }]);
    for (const [units, energy, reserved] of [[16, 0, 16], [0, 1, 0], [2, 80, 0]]) {
      const t = await trial(units, energy, reserved);
      Object.assign(t.world, industry);
      const free = await t.wait();
      expect(free.settled).toBe(false);
      expect(free.events?.some(e => e.payload?.reason === "WAIT_FUEL")).toBe(false);
    }
  });

  it("keeps ordinary WAIT behavior without both gates and the isolated world ID", async () => {
    for (const variant of [{}, { industry_version: "industry/1" }, { frontier_version: "annex/1" },
      { ...industry, world_id: "world.other" }]) {
      const { world, player, wait } = await trial(1, 10);
      Object.assign(world, variant);
      const sequence = world.sequence;
      const result = await wait();
      expect(result.settled).toBe(false);
      expect(result.events?.map(e => e.event_type)).toEqual(["WAIT"]);
      expect(world.sequence).toBe(sequence);
      expect(player.budgets).toMatchObject({ energy: 12, storage: 16 });
    }
  });
});

describe("industry typed spoilage", () => {
  it("keeps the surviving grade and clears origin after the final worn lot spoils", async () => {
    for (const refined of [2, 0]) {
      const { world, player, run, wait } = await trial(1 + refined, 80);
      Object.assign(world, industry);
      player.material_lots = [{ ...cell, grade: "WORN", amount: 1 }, { ...cell, amount: refined }];
      player.lot_grades!.storage = "WORN";
      await run(buyer, "quorum", "WAIT");
      const result = await wait();
      expect(result.events?.filter(e => e.payload?.reason === "SPOILAGE")).toHaveLength(1);
      expect(player.budgets.storage).toBe(16 - refined);
      expect(player.lot_grades?.storage).toBe(refined ? "REFINED" : undefined);
      expect(player.lot_origins?.storage).toEqual(refined ? origin : undefined);
      expect(player.lot_grades?.compute).toBe("SOUND");
    }
  });

  it("retains scalar-only legacy spoilage in the trial", async () => {
    const { world, player, run, wait } = await trial(2, 80);
    Object.assign(world, industry);
    delete player.material_lots;
    player.lot_grades!.storage = "WORN";
    await run(buyer, "quorum", "WAIT");
    const result = await wait();
    expect(result.events?.filter(e => e.payload?.reason === "SPOILAGE")).toHaveLength(1);
    expect(player.budgets.storage).toBe(15);
    expect(player.lot_grades?.storage).toBe("WORN");
  });
});
