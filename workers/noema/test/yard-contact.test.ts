import { expect, it } from "vitest";
import { guest } from "../src/field-profile";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, buildObservation, installFoundry, installPaths, type WorldRuntime } from "../src/world-actions";
import { holdYardMaterial, commissionYard, yardGenerator, yardRoom } from "../src/yard";
import type { PlayerPrincipal } from "../src/types";

const home = "room.civic-exchange";
const agent = (name: string): PlayerPrincipal => ({
  player_id: "player."+name, agent_id: "agent."+name, controller_id: "ctrl."+name, session_id: "sess."+name,
  controller_type: "agent", authentication_context: "agent-token", protocol_version: "1",
  scopes: ["noema.world.observe", "noema.action.submit", "noema.player.read"],
});
const viewer = agent("Skye"), builder = agent("Tern"), peer = agent("Rook");
const id = builder.player_id;

async function scene() {
  const {cycle0} = await previewGenesis({world_id: guest.world_id, world_name: "Mesa",
    world_seed: "canyon-29", profile_id: "EWM_ENHANCED"});
  const w = cycle0ToWorld(cycle0);
  Object.assign(w, {frontier_version:"annex/1", industry_version:"industry/1", foundry_version:"foundry/1",
    grid_version:"grid/1", counter_version:"counter/1", rambler_version:"rambler/1", commons_version:"commons/1",
    participation_version:"field/1", yard_version:"yard/1", handover_version:"handover/1"});
  expect(installFoundry(w) && installPaths(w)).toBe(true);
  for (const p of [viewer, builder, peer]) {
    const r = await applyWorldCommand(w, p, {command:"ENTER_WORLD", request_id:"join."+p.player_id}, async()=>true);
    expect(r.ok).toBe(true);
  }
  w.yard = {parent_room_id:home, surveyor_id:id, surveyed_cycle:0, phase:"building"};
  commissionYard(w, peer.player_id);
  Object.assign(w.rooms[yardRoom].entities[0], {unclaimed:true,condition:94});
  w.yard_contact_version = "yard-contact/1";
  return w;
}
const marked = (w:WorldRuntime,p=viewer) => buildObservation(w,p).affordances?.filter(a=>a.subject_id===yardGenerator);

it("annotates only a personal existing message, with no changes to permissions or world", async()=>{
  const w = await scene();
  const original = structuredClone(w);
  const visible = buildObservation(w, viewer);
  expect(marked(w)).toMatchObject([{action:"MESSAGE",verb:"MESSAGE",target_id:id,available:true}]);
  expect(marked(w,builder)).toEqual([]);
  expect(w).toEqual(original);
  const tagged = visible.affordances!.find(a=>a.subject_id===yardGenerator)!;
  delete tagged.subject_id;
  delete w.yard_contact_version;
  expect(buildObservation(w,viewer)).toEqual(visible);
});

it("requires active, distinct, co-present agents and the isolated profile", async()=>{
  const w = await scene();
  for(const changes of [{yard_contact_version:undefined},{world_id:"world-01"},{commons_version:undefined},
    {yard_version:undefined},{paths_version:undefined},{unsettled:[{}]}]){
    expect(marked(Object.assign(structuredClone(w),changes))).toEqual([]);
  }
  for (const who of [viewer.player_id,id]) {
    const restricted = structuredClone(w);
    Object.assign(restricted,{access_restrictions:[{scope:"EXIT",room_id:home,exit_id:"south",
      applies_to:who,mode:"DENY",expires_cycle:w.cycle+5}]});
    expect(marked(restricted)).toEqual([]);
    for (const change of [{room_id:yardRoom},{entered:false},{lifecycle_status:"INACTIVE"},{controller_type:"human"}]) {
      const x = structuredClone(w);
      Object.assign(x.players[who],change);
      expect(marked(x)).toEqual([]);
    }
  }
  expect(marked(w,{...guest,scopes:viewer.scopes})).toEqual([]);
  expect(marked(w,{...viewer,controller_type:"human"})).toEqual([]);
  expect(marked(w,{...viewer,world_id:"test.other"})).toEqual([]);
  w.players[viewer.player_id].budgets.compute=0;
  expect(marked(w)).toEqual([]);
});

it("withholds contact on conflicting or unavailable assets and malformed paths", async()=>{
  const w = await scene();
  for(const changes of [{hidden:true},{tags:["hidden"]},{scar:true},{in_progress:true},{unclaimed:false},
    {unclaimed:undefined},{condition:undefined},{condition:0},{condition:24},{condition:101},{condition:1.5},
    {owner_id:peer.player_id},{creator_id:undefined},{steward_id:peer.player_id},{co_owner_5_id:peer.player_id},{steward_office_id:"office.1"},
    {entity_id:"unrelated"},{entity_type:"NODE"},{infra_type:"relay"}]){
    const x = structuredClone(w);
    Object.assign(x.rooms[yardRoom].entities[0],changes);
    expect(marked(x),JSON.stringify(changes)).toEqual([]);
    expect(marked(x), "repeat query").toEqual([]);
  }
  const changes: Array<(x:WorldRuntime)=>void> = [
    x=>x.yard!.surveyor_id=peer.player_id, x=>x.yard!.phase="building",
    x=>x.rooms[yardRoom].exits=[], x=>x.rooms[home].exits.pop(),
    x=>x.rooms[yardRoom].exits[0].hidden=true, x=>x.rooms[yardRoom].hidden=true,
    x=>x.rooms[home].hidden=true,
    x=>x.rooms[home].entities.push({...x.rooms[yardRoom].entities[0]}),
    x=>x.rooms[yardRoom].entities.push({...x.rooms[yardRoom].entities[0],entity_id:"other"}),
    x=>x.rooms[yardRoom].exits.push({...x.rooms[yardRoom].exits[0]}),
  ];
  for (const change of changes) {
    const x = structuredClone(w);
    change(x);
    expect(marked(x)).toEqual([]);
  }
});

it("provides the cue in the paid arrival observation and drops it on restoration", async()=>{
  const w = await scene();
  w.rooms[yardRoom].entities[0].condition = 25;
  const move = (direction: string) => applyWorldCommand(w,viewer,
    {command:"MOVE",request_id:"step."+direction,arguments:{direction}},async()=>true);
  const away = await move("north");
  expect(away.settled).toBe(true);
  expect(away.observation?.affordances?.some(a=>a.subject_id===yardGenerator)).toBe(false);
  const back = await move("south");
  expect(back.settled).toBe(true);
  expect(back.observation?.affordances?.filter(a=>a.subject_id===yardGenerator)).toMatchObject([
    {target_id:id,verb:"MESSAGE",available:true},
  ]);
  delete w.rooms[yardRoom].entities[0].unclaimed;
  expect(marked(w)).toEqual([]);
});

it("holds a single maintenance unit across a vote only while eligible", async()=>{
  const w=await scene();
  w.yard_upkeep_version="yard-upkeep/1";
  const p=w.players[id];
  p.room_id=yardRoom;
  p.budgets.energy=67;
  p.budgets.storage=15;
  p.material_lots=[{material:"SALVAGE_COMPOSITE",grade:"REFINED",origin_room_id:home,amount:1}];
  const g=w.rooms[yardRoom].entities[0];
  g.unclaimed=false;
  expect(holdYardMaterial(w,id,1,0)).toBe(true);
  expect(holdYardMaterial(w,id,1,1)).toBe(false);
  expect(holdYardMaterial(w,id,2,0)).toBe(false);
  for(const change of [{yard_upkeep_version:undefined},{cycle:12},{yard_contact_version:undefined},
                        {unsettled:[{}]}]){
    expect(holdYardMaterial(Object.assign(structuredClone(w),change),id,1,0)).toBe(false);
  }
  const wait=async(world:WorldRuntime)=>{
    const r=await applyWorldCommand(world,builder,{command:"WAIT",arguments:{},request_id:"reserve.vote"},async()=>true);
    expect(r.ok).toBe(true);
    return world.players[id].budgets;
  };
  const control=structuredClone(w);
  delete control.yard_upkeep_version;
  expect(await wait(control)).toMatchObject({energy:69,storage:16});
  for(const change of [{room_id:home},{material_lots:[{...p.material_lots[0],grade:"SOUND"}]}]){
    const x=structuredClone(w);
    Object.assign(x.players[id],change);
    expect(await wait(x)).toMatchObject({energy:69,storage:16});
  }
  for(const change of [{unclaimed:true},{owner_id:peer.player_id},{co_owner_id:peer.player_id},
                       {condition:100},{last_steward_cycle:1}]){
    const x=structuredClone(w);
    Object.assign(x.rooms[yardRoom].entities[0],change);
    expect(holdYardMaterial(x,id,1,0)).toBe(false);
  }
  expect(await wait(w)).toMatchObject({energy:67,storage:15});
  expect(await wait(w)).toMatchObject({energy:67,storage:15});
});
