import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, buildObservation, installFoundry, installPaths, validatePaths, type WorldRuntime } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";

const actor: PlayerPrincipal = {
  player_id: "player.Mica", agent_id: "agent.Mica", controller_id: "ctrl.Mica", session_id: "sess.Mica",
  controller_type: "agent", authentication_context: "agent-token", protocol_version: "1",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
};
const gate = "room.frontier-gate";
const outer = "room.outer-works";
const ring = "room.transit-ring";

async function fresh() {
  const g = await previewGenesis({
    world_id: "test.hosted-canonical.ewm-cutover", world_name: "Mesa", world_seed: "foundry-1", profile_id: "EWM_ENHANCED",
  });
  const w: WorldRuntime = { ...cycle0ToWorld(g.cycle0), frontier_version: "annex/1", industry_version: "industry/1",
    foundry_version: "foundry/1" };
  return { w, original: g.cycle0.rooms };
}
const enter = (w: WorldRuntime) =>
  applyWorldCommand(w, actor, { request_id: "enter", command: "ENTER_WORLD" }, async () => true);
const move = (w: WorldRuntime, direction: string, request_id = "m" + w.sequence) =>
  applyWorldCommand(w, actor, { request_id, command: "MOVE", arguments: { direction } }, async () => true);
async function atGate(repaired: boolean) {
  const { w } = await fresh();
  if (repaired) expect(installPaths(w)).toBe(true);
  expect((await enter(w)).ok).toBe(true);
  for (const d of ["east", "south"]) expect((await move(w, d)).ok).toBe(true);
  expect(w.players[actor.player_id].room_id).toBe(gate);
  return w;
}

describe("paths/1 isolated reciprocal map", () => {
  it("measures legacy first-match travel, preserves exact destination travel and receipt replay", async () => {
    const w = await atGate(false);
    expect(validatePaths(w)).toContain(gate + ": duplicate north");
    const offers = buildObservation(w, actor).affordances!.filter(a => a.action === "MOVE");
    expect(offers.map(o => o.target_id)).toEqual(["north", "north"]);
    const before = w.players[actor.player_id].budgets.energy;
    expect((await move(w, "north", "legacy")).ok).toBe(true);
    expect(w.players[actor.player_id]).toMatchObject({ room_id: ring, budgets: { energy: before - 1 } });
    expect((await move(w, "south")).ok).toBe(true);
    expect((await move(w, outer)).ok).toBe(true);
    expect(w.players[actor.player_id].room_id).toBe(outer);
    expect((await move(w, "north", "legacy")).ok).toBe(true);
    expect(w.players[actor.player_id].room_id).toBe(outer);
  });

  it.each([false, true])("checks all advertised journeys after JSON restart with paths/1 = %s", async (installed) => {
    const { w, original } = await fresh();
    const before = structuredClone(original);
    expect(installFoundry(w)).toBe(true);
    if (installed) expect(installPaths(w)).toBe(true);
    expect(original).toEqual(before);
    if (installed) {
      expect(w.paths_version).toBe("paths/1");
      expect(validatePaths(w)).toEqual([]);
      expect(w.rooms[gate].exits).toEqual([{ direction: "north", to_room_id: ring }, { direction: "northeast", to_room_id: outer }]);
      expect(w.rooms[outer].exits).toContainEqual({ direction: "southwest", to_room_id: gate });
    }
    expect((await enter(w)).ok).toBe(true);
    const pending = [w];
    const visited = new Set<string>();
    let count = 0;
    const mismatches: string[] = [];
    while (pending.length) {
      const state = pending.shift()!;
      const id = state.players[actor.player_id].room_id;
      if (visited.has(id)) continue;
      visited.add(id);
      const offers = buildObservation(state, actor).affordances!.filter(a => a.action === "MOVE");
      const exits = state.rooms[id].exits;
      expect(offers.map(o => o.target_id).sort()).toEqual(exits.map(e => e.direction).sort());
      for (const e of exits) {
        const next = JSON.parse(JSON.stringify(state)) as WorldRuntime;
        const start = next.players[actor.player_id].budgets.energy;
        const result = await move(next, e.direction);
        expect(result).toMatchObject({ ok: true, settled: true });
        const player = next.players[actor.player_id];
        expect(player.budgets.energy).toBe(start - 1);
        if (player.room_id !== e.to_room_id) mismatches.push([id, e.direction, e.to_room_id, player.room_id].join(" "));
        pending.push(next);
        count++;
      }
    }
    expect([visited.size, count]).toEqual([10, 24]);
    expect(mismatches).toEqual(installed ? [] : [[gate, "north", outer, ring].join(" ")]);
  });

  it("refuses other profiles, old state, reinstall, and unexpected or hidden links without mutation", async () => {
    const { w } = await fresh();
    function deny(state: WorldRuntime) {
      const before = structuredClone(state);
      expect(installPaths(state)).toBe(false);
      expect(state).toEqual(before);
    }
    deny({ ...w, world_id: "production" });
    deny({ ...w, frontier_version: undefined });
    deny({ ...w, sequence: 1 });
    deny({ ...w, cycle: 1 });
    deny(await atGate(false));
    const hidden = structuredClone(w);
    hidden.rooms[outer].exits[1].hidden = true;
    deny(hidden);
    const drift = structuredClone(w);
    drift.rooms[gate].exits[1].direction = "west";
    deny(drift);
    expect(installPaths(w)).toBe(true);
    deny(w);
    expect(installFoundry(w)).toBe(true);
  });

  it("rejects broken reciprocal paths and duplicates without debiting, with a safe independent exit", async () => {
    const w = await atGate(true);
    w.rooms[gate].exits.push({ direction: "NORTHEAST", to_room_id: "room.archive" });
    const before = structuredClone(w.players[actor.player_id]);
    const seq = w.sequence;
    for (const direction of ["northeast", outer]) {
      expect((await move(w, direction)).ok).toBe(false);
      expect(w.players[actor.player_id]).toMatchObject({ room_id: gate, budgets: before.budgets });
      expect(w.sequence).toBe(seq);
    }
    expect(buildObservation(w, actor).affordances!.filter(a => a.action === "MOVE").map(o => o.target_id)).toEqual(["north"]);
    expect((await move(w, "north")).ok).toBe(true);
    expect(w.players[actor.player_id].room_id).toBe(ring);
    w.rooms["room.archive"].exits = [];
    const issues = validatePaths(w);
    expect(issues).toContain("room.archive: disconnected");
    expect(issues).toContain(gate + ": duplicate northeast");
    w.rooms = Object.fromEntries(Object.entries(w.rooms).reverse());
    w.rooms[gate].exits.reverse();
    expect(validatePaths(w)).toEqual(issues);
  });
});
