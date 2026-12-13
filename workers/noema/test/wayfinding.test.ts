import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, buildObservation, installFoundry, installPaths, type WorldRuntime } from "../src/world-actions";
import { commissionAnnex } from "../src/annex";
import { commissionYard } from "../src/yard";
import type { PlayerPrincipal } from "../src/types";

const actor: PlayerPrincipal = {
  player_id: "player.Mica", agent_id: "agent.Mica", controller_id: "ctrl.Mica", session_id: "sess.Mica",
  controller_type: "agent", authentication_context: "agent-token", protocol_version: "1",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
};
const home = "room.civic-exchange", transit = "room.transit-ring", foundry = "room.foundry-corridor";
const view = (w: WorldRuntime) => buildObservation(w, actor);
const exit = (w: WorldRuntime, id: string) => view(w).location!.exits.find(e => e.to_room_id === id);
async function trial() {
  const g = await previewGenesis({ world_id: "test.hosted-canonical.ewm-cutover", world_name: "Mesa",
    world_seed: "foundry-1", profile_id: "EWM_ENHANCED" });
  const w: WorldRuntime = { ...cycle0ToWorld(g.cycle0), frontier_version:"annex/1",
    industry_version:"industry/1", foundry_version:"foundry/1", service_version:"coop/1" };
  expect(installPaths(w) && installFoundry(w)).toBe(true);
  const receipt = await applyWorldCommand(w, actor, {request_id:"admit", command:"ENTER_WORLD"}, async () => true);
  expect(receipt.ok).toBe(true);
  return w;
}

describe("personal destination hints", () => {
  it("classifies public neighbors by identity, without quoting remote stock", async () => {
    const w = await trial();
    expect(exit(w, transit)?.destination_kind).toBe("transit");
    expect(exit(w, "room.archive")?.destination_kind).toBe("other");
    w.rooms[foundry].name = "Solar Yard";
    const seam = w.rooms[foundry].entities[0];
    seam.label = "workshop";
    seam.stock_amount = 0;
    const moved = await applyWorldCommand(w, actor, {request_id:"go", command:"MOVE",
      arguments:{direction:"east"}}, async () => true);
    expect(moved.observation!.location!.exits.find(e => e.to_room_id === home)?.destination_kind).toBe("entry");
    expect(exit(w, foundry)).toEqual({ direction:"north", to_room_id:foundry, to_room_name:"Solar Yard",
      two_way:true, destination_kind:"foundry" });
    w.rooms[foundry].entities[0].hidden = true;
    expect(exit(w, foundry)?.destination_kind).toBe("other");
    delete w.rooms[foundry].entities[0].hidden;
    w.rooms[foundry].entities[0].entity_id = "entity.unrelated";
    expect(exit(w, foundry)?.destination_kind).toBe("other");
    w.rooms[foundry].exits.find(e => e.to_room_id === transit)!.hidden = true;
    expect(exit(w, foundry)).toBeUndefined();
  });

  it.each([[".annex", "workshop", "annex"], [".yard", "solar_yard", "yard"]] as const)(
    "requires the commissioned parent, route and visible infrastructure for %s", async (suffix, kind, key) => {
      const w = await trial();
      const project = () => ({ phase:"building" as const, parent_room_id:home,
        surveyor_id:actor.player_id, surveyed_cycle:w.cycle });
      w.annex = project();
      commissionAnnex(w, "player.Other");
      w.yard = project();
      commissionYard(w, "player.Other");
      const id = home + suffix, room = w.rooms[id];
      room.name = "Transit Ring";
      const facility = room.entities[0];
      Object.assign(facility, { unclaimed:true, condition:0, label:"unrelated", owner_id:"player.Other" });
      expect(exit(w, id)?.destination_kind).toBe(kind);
      expect(exit(JSON.parse(JSON.stringify(w)), id)?.destination_kind).toBe(kind);
      for (const change of [
        (x: WorldRuntime) => x[key]!.phase = "building",
        (x: WorldRuntime) => x[key]!.parent_room_id = transit,
        (x: WorldRuntime) => x.rooms[id].entities[0].in_progress = true,
        (x: WorldRuntime) => x.rooms[id].entities[0].hidden = true,
        (x: WorldRuntime) => x.rooms[id].entities[0].scar = true,
        (x: WorldRuntime) => x.rooms[id].entities.push({ ...facility, entity_id:"infra.duplicate" }),
        (x: WorldRuntime) => x.rooms[id].entities[0].entity_id = "infra.other",
      ]) {
        const copy = structuredClone(w);
        change(copy);
        expect(exit(copy, id)?.destination_kind).toBe("other");
      }
      room.exits.push({ ...room.exits[0] });
      expect(exit(w, id)).toBeUndefined();
    });

  it("omits the field outside the trial and preserves offer semantics", async () => {
    const w = await trial();
    const original = view(w);
    for (const marker of ["service_version", "paths_version", "industry_version", "foundry_version", "frontier_version"] as const) {
      const copy = structuredClone(w);
      delete copy[marker];
      const result = view(copy);
      expect(result.location!.exits.every(e => !Object.hasOwn(e, "destination_kind"))).toBe(true);
      if (marker === "service_version") expect(result.affordances).toEqual(original.affordances);
    }
    w.world_id = "prod";
    expect(view(w).location!.exits.every(e => !Object.hasOwn(e,"destination_kind"))).toBe(true);
  });
});
