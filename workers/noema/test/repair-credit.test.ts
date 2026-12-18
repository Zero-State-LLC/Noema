import { expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { createCraftedItem } from "../src/items";
import { creditsFromEvent, ENGINEER_TRACK, HERALD_TRACK, isRecognizedEngineer } from "../src/practice";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";

const actor: PlayerPrincipal = {
  player_id:"player.Tern", agent_id:"agent.Tern", controller_id:"ctrl.Tern", session_id:"sess.Tern",
  controller_type:"agent", authentication_context:"agent-token", protocol_version:"1",
  scopes:["noema.world.observe","noema.action.submit","noema.player.read"],
};
const id = actor.player_id, marker = "repair-credit/1";
const accept = async () => true;

async function trial(marked = true) {
  const {cycle0} = await previewGenesis({world_id:"test.hosted-canonical.ewm-cutover", world_name:"Mesa",
    world_seed:"canyon-29", profile_id:"EWM_ENHANCED"});
  const w: WorldRuntime = cycle0ToWorld(cycle0);
  if (marked) w.repair_credit_version = marker;
  expect((await applyWorldCommand(w, actor, {command:"ENTER_WORLD", request_id:"enter"}, accept)).ok).toBe(true);
  const targets = ["pump", "bridge", "mill", "ruin"].map(label => ({
    entity_id:"entity."+label, label, entity_type:label==="ruin"?"RUIN":"INFRASTRUCTURE", condition:30,
  }));
  w.rooms[w.entry_room_id].entities.push(...targets);
  const commit = (request_id:string, args:Record<string,unknown>, settle:Parameters<typeof applyWorldCommand>[3]=accept) =>
    applyWorldCommand(w, actor, {command:"COMMIT", request_id, arguments:args}, settle);
  const harvest = {operation:"HARVEST", entity_id:"entity.salvage-cache", amount:5};
  function equip(archetype:"arc_welder"|"plasma_cutter") {
    const tool = createCraftedItem({archetype, creator_id:id, owner_id:id, forged_cycle:0,
      sequence:w.sequence, lowestLotGrade:"SOUND", allRefined:false});
    tool.equipped_slot = "TOOL_SLOT";
    w.items = {[tool.item_id]:tool};
    w.players[id].budgets.storage -= tool.equipped_bulk;
    return tool.item_id;
  }
  const fix = (index:number) => ({operation:"REPAIR", entity_id:targets[index].entity_id});
  const practice = () => w.players[id].practice;
  return {w, harvest, commit, targets, fix, equip, practice};
}

it("excludes cutter wear while keeping the historical unmarked result", async () => {
  for (const marked of [true,false]) {
    const {equip,commit,harvest,practice} = await trial(marked);
    const tool = equip("plasma_cutter");
    const r = await commit("cut",harvest);
    expect(r.ok && r.settled).toBe(true);
    expect(r.events![0].payload).toMatchObject({entity_id:tool,set:{condition:97}});
    expect(practice()?.recognition?.[ENGINEER_TRACK] ?? []).toEqual(marked?[]:[tool]);
  }
});

it("never derives a marked repair from a projection and preserves herald credits", () => {
  for (const payload of [
    {set:{condition:97}}, {operation:"RESTORE",set:{condition:50}},
    {operation:"REPAIR",actor_id:id,field:"condition",from:20,to:35},
  ]) {
    const event = {event_id:"event.1",event_type:"ENTITY_UPDATE",payload:{entity_id:"entity.pump",...payload}};
    expect(creditsFromEvent(event,{actingPlayerId:id,repairCreditVersion:marker})).toEqual([]);
  }
  const notice = {event_id:"event.2",event_type:"ENTITY_UPDATE",payload:{set:{public_notice:"Ready",condition:70}}};
  expect(creditsFromEvent(notice,{actingPlayerId:id,repairCreditVersion:marker})).toMatchObject([{track_id:HERALD_TRACK}]);
});

it("requires three distinct paid infrastructure repairs, with the bonus only on a later visit", async () => {
  const {w,commit,harvest,fix,practice,targets} = await trial();
  expect((await commit("stock",harvest)).ok).toBe(true);
  for (const i of [3,0,1,2]) {
    const repair = await commit("fix"+i,fix(i));
    expect(repair).toMatchObject({ok:true,settled:true});
    expect(repair.events!.at(-1)!.payload).toMatchObject({operation:"REPAIR",from:30,to:45});
    expect(isRecognizedEngineer(practice())).toBe(i===2);
  }
  expect(practice()?.recognition?.[ENGINEER_TRACK]).toEqual(targets.slice(0,3).map(t=>t.entity_id));
  Object.assign(w,JSON.parse(JSON.stringify(w)));
  const paid = await commit("again",fix(0));
  expect(paid.events!.at(-1)!.payload).toMatchObject({from:45,to:65,quality_bonus:5});
  expect((await commit("again",fix(0),async()=>{throw Error("duplicate payment");})).events).toEqual(paid.events);
  expect(practice()?.tracks[ENGINEER_TRACK]).toHaveLength(4);
  expect(practice()?.recognition?.[ENGINEER_TRACK]).toHaveLength(3);
});

it("checks tool wear, payment and condition acknowledgements before crediting the target alone", async () => {
  for (const refused of [-1,0,1,2]) {
    const {equip,commit,harvest,practice,fix,w} = await trial();
    expect((await commit("stock",harvest)).ok).toBe(true);
    equip("arc_welder");
    const ids:string[] = [];
    const result = await commit("work",fix(0),async e=>{
      expect(practice()?.tracks[ENGINEER_TRACK]).toBeUndefined();
      ids.push(e.event_id);
      return ids.length-1!==refused;
    });
    expect(result).toMatchObject({ok:true,settled:refused===-1});
    expect(ids).toHaveLength(3);
    expect(ids).toEqual(result.events!.map(e=>e.event_id));
    expect(w.unsettled.map(e=>e.event_id)).toEqual(refused===-1?[]:[ids[refused]]);
    expect(practice()?.tracks[ENGINEER_TRACK] ?? []).toEqual(refused===-1?[ids[2]]:[]);
    expect(practice()?.recognition?.[ENGINEER_TRACK] ?? []).toEqual(refused===-1?["entity.pump"]:[]);
  }
});

it("excludes even a permitted treasury repair from personal engineering", async () => {
  const {w,commit,fix,practice} = await trial();
  const org_id = "org.Solar", office_id = "office.Solar";
  w.organizations[org_id] = {org_id,name:"Solar",charter:"Repair",creator_id:id,status:"ACTIVE",created_cycle:0,
    members:[{agent_id:id,role:"member"}], treasury:{attention:0,energy:10,storage:3,compute:10,influence:0},
    offices:{[office_id]:{office_id,institution_id:org_id,display_name:"Operator",status:"OCCUPIED",
      authority_profile:"OPERATE_NAMED_ASSET",holder_player_id:id,created_cycle:0,history:[]}}};
  const result = await commit("public",{...fix(0),acting_for:org_id,office_id});
  expect(result).toMatchObject({ok:true,settled:true});
  expect(result.events!.at(-1)!.payload).toMatchObject({acting_for:org_id,office_id,from:30,to:45});
  expect(practice()?.recognition?.[ENGINEER_TRACK]).toBeUndefined();
});

it("does not refresh mastery after a refusal, replay or unresolved earlier event", async () => {
  const {commit,harvest,practice,fix,w} = await trial();
  expect((await commit("stock",harvest)).ok).toBe(true);
  expect((await commit("first",fix(0))).settled).toBe(true);
  const before = structuredClone(practice());
  w.cycle++;
  const refused = await commit("pending",fix(1),async e=>e.event_type!=="BUDGET_CONSUMED");
  expect(refused.settled).toBe(false);
  expect((await commit("pending",fix(1))).settled).toBe(false);
  expect(practice()).toEqual(before);
  expect((await commit("later",fix(2))).ok).toBe(true);
  expect(w.unsettled).toHaveLength(1);
  expect(practice()).toEqual(before);
});
