import { describe, expect, it } from "vitest";
import { createCraftedItem, carriedItemBulk, effectiveStorageCapacity } from "../src/items";
import type { MaterialLot, LotGrade } from "../src/lots";
import type { CommandResult, PlayerPrincipal } from "../src/types";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

// Real Worker routing, authentication, and DO handlers. Only platform storage is
// emulated by the shared fixture. This is not deployed/hosted acceptance.
async function materialHarness(lots: MaterialLot[] | undefined, cargo: number, grade?: LotGrade, rig = false) {
  const world = fixtureWorld();
  world.rooms[world.entry_room_id].entities.push({ entity_id: "entity.annex", label: "annex", entity_type: "INFRASTRUCTURE", infra_type: "archive_annex", condition: 100 });
  world.rooms[world.entry_room_id].entities.push({ entity_id: "entity.workshop", label: "workshop", entity_type: "INFRASTRUCTURE", infra_type: "workshop", condition: 100 });
  const principal: PlayerPrincipal = { player_id: "player.boundary", agent_id: "agent.boundary", session_id: "session.fixture", controller_id: "ctrl.agent.boundary", controller_type: "agent", scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"], protocol_version: "1", authentication_context: "agent-token" };
  const initial = harness(world);
  const agent = await initial.agent();
  expect((await (await initial.command(agent.access_token, "ENTER_WORLD", {}, { request_id: "seed.enter" })).json() as CommandResult).ok).toBe(true);
  const seeded = (await initial.persistedWorld())!;
  const player = seeded.players[principal.player_id];
  player.budgets.energy = 20;
  player.budgets.compute = 10;
  player.material_lots = lots;
  player.lot_grades = grade ? { storage: grade } : {};
  if (rig) {
    const item = createCraftedItem({ archetype: "cargo_rig", owner_id: principal.player_id, creator_id: principal.player_id, forged_cycle: 0, sequence: world.sequence, lowestLotGrade: "SOUND", allRefined: false });
    item.equipped_slot = "RIG_SLOT";
    seeded.items = { [item.item_id]: item };
  }
  player.budgets.storage = effectiveStorageCapacity(seeded.items, principal.player_id) - carriedItemBulk(seeded.items, principal.player_id) - cargo;
  const h = harness(seeded);
  const send = async (command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
    const response = await h.command(agent.access_token, command, args, extra);
    expect(response.status).toBe(200);
    return response.json() as Promise<CommandResult>;
  };
  return { h, send, id: principal.player_id };
}

const lot = (grade: LotGrade, amount: number): MaterialLot => ({ material: "SALVAGE_COMPOSITE", grade, amount });
describe("#987 authenticated REFINE Worker HTTP to DO", () => {
  it.each([
    { name: "exact SOUND", lots: [lot("SOUND", 2)], cargo: 2, ok: true },
    { name: "higher grade cannot substitute", lots: [lot("SOUND", 1), lot("REFINED", 2)], cargo: 3, ok: false },
    { name: "trim removes SOUND", lots: [lot("SOUND", 2), lot("REFINED", 2)], cargo: 2, ok: false },
    { name: "legacy SOUND", lots: undefined, cargo: 2, ok: true },
    { name: "legacy REFINED", lots: undefined, cargo: 2, grade: "REFINED" as const, ok: false },
    { name: "cargo rig", lots: [lot("SOUND", 2)], cargo: 2, rig: true, ok: true },
  ])("$name", async c => {
    const { h, send, id } = await materialHarness(c.lots, c.cargo, c.grade, c.rig);
    const look = await send("LOOK");
    expect(look.ok, JSON.stringify(look)).toBe(true);
    expect(look.observation?.affordances?.find(a => a.operation === "REFINE" && a.material === "SALVAGE_COMPOSITE")?.available ?? false, JSON.stringify(look.observation?.affordances)).toBe(c.ok);
    const before = (await h.persistedWorld())!;
    const envelope = { request_id: "refine.http", idempotency_key: "refine.http.idem" };
    const result = await send("COMMIT", { operation: "REFINE", material: "SALVAGE_COMPOSITE" }, envelope);
    expect(result.ok).toBe(c.ok);
    const after = (await h.persistedWorld())!;
    if (c.ok) {
      expect(after.players[id].budgets.energy).toBe(before.players[id].budgets.energy - 2);
      expect(after.players[id].budgets.compute).toBe(before.players[id].budgets.compute - 1);
      expect(after.players[id].budgets.storage).toBe(before.players[id].budgets.storage + 1);
      expect(after.players[id].material_lots).toEqual([{ ...lot("REFINED", 1), origin_room_id: "room.a" }]);
    } else {
      expect(result.error?.code, JSON.stringify(result)).toBe("BUDGET_EXCEEDED");
      expect(after.players[id].budgets).toEqual(before.players[id].budgets);
      expect(after.players[id].material_lots).toEqual(before.players[id].material_lots);
      expect(after.sequence).toBe(before.sequence);
    }
    h.restart();
    expect(await send("COMMIT", { operation: "REFINE", material: "SALVAGE_COMPOSITE" }, envelope)).toEqual(result);
    expect((await h.persistedWorld())?.players[id].budgets).toEqual(after.players[id].budgets);
    expect((await h.persistedWorld())?.players[id].material_lots).toEqual(after.players[id].material_lots);
    expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
  });
});
