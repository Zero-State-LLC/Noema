import { expect, it } from "vitest";
import { buildWatchLive, type WatchSourceEvent } from "../src/watch-live";

const id = "room.civic-exchange";
function draw(sequence: number, actor: string, from: number): WatchSourceEvent {
  return { sequence, cycle: 4, event_type: "ENTITY_UPDATE", player_id: actor, handle: "HiddenHandle",
    payload: { operation: "RECHARGE", entity_id: "private.gen", actor_id: actor, field: "condition",
      from, to: from - 2, energy_delta: 4 } };
}
const one = draw(7,"private.smith",100), two = draw(9,"private.volunteer",98);
type Input = Parameters<typeof buildWatchLive>[0];
const generator = { entity_id:"private.gen", label:"generator", entity_type:"INFRASTRUCTURE",
  infra_type:"generator", condition:96 };
const exchange = { room_id:id, name:"Civic Exchange", description:"Hub", exits:[], entities:[generator] };
const frame = (patch:Partial<Input>={})=>buildWatchLive({
  world_id:"test.hosted-canonical.ewm-cutover", industry_version:"industry/1", foundry_version:"foundry/1",
  grid_version:"grid/1", rooms:{[id]:exchange}, players:[], cycle:4, sequence:10, events:[one,two], ...patch });
const cues = (patch:Partial<Input>={})=>(frame(patch).rooms as Array<{entities:{power?: unknown}[]}>)
  .flatMap(r=>r.entities).filter(e=>e.power).map(e=>e.power);

it("reports only an anonymous current-cycle service window",()=>{
  expect(cues()).toEqual([{cycle:4,sequence:9,draws:2}]);
  expect(cues({events:[two]})).toEqual([{cycle:4,sequence:9,draws:1}]);
  expect(JSON.stringify(frame())).not.toMatch(/private\.|HiddenHandle|energy_delta|actor_id|RECHARGE/);
  expect(cues({cycle:5})).toEqual([]);
  expect(cues({sequence:8})).toEqual([]);
  expect(cues({grid_version:undefined})).toEqual([]);
  expect(cues({foundry_version:undefined})).toEqual([]);
  expect(cues({settlement_pending:true})).toEqual([]);
  const later = Array.from({length:80},(_,i)=>({sequence:i+10,event_type:"WAIT",cycle:4}));
  expect(cues({sequence:89,events:[one,two,...later]})).toEqual([]);
});
it("suppresses ambiguous identity, hidden rows, unsettled wear and duplicate deliveries",()=>{
  for(const change of [{condition:95},{unclaimed:true},{scar:true},{in_progress:true},{hidden:true}]){
    expect(cues({rooms:{[id]:{...exchange,entities:[{...generator,...change}]}}})).toEqual([]);
  }
  expect(cues({rooms:{[id]:{...exchange,entities:[generator,generator]}}})).toEqual([]);
  for(const events of [[one,two,two],[two,one],[one,draw(8,"private.smith",98)],
      [one,{...two,player_id:"other"}]])expect(cues({events})).toEqual([]);
  for(const change of [{energy_delta:8},{from:99},{visibility:"PRIVATE"},{to:95}]){
    expect(cues({events:[one,{...two,payload:{...two.payload,...change}}]})).toEqual([]);
  }
});
