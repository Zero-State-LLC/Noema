import { expect, it } from "vitest";
import { buildWatchLive, type WatchRoomIn } from "../src/watch-live";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, NoemaWorldDO } from "../src/world-do";
import type { Env } from "../src/types";

const world_id = "test.hosted-canonical.ewm-cutover";
const site = "room.relay-quarter";
const seed = {entity_id:"entity.relay-7",entity_type:"INFRASTRUCTURE",label:"grid-trunk",condition:45};
const room = {room_id:site,name:"Relay Quarter",description:"Relay",exits:[],entities:[seed]};
type Input = Parameters<typeof buildWatchLive>[0];
const frame = (patch:Partial<Input>={})=>buildWatchLive({
  world_id, relay_version:"relay/1", rooms:{[site]:room},players:[],cycle:7,sequence:41,now:1000,events:[],...patch,
});
function cues(snapshot:Record<string,unknown>){
  return (snapshot.rooms as {entities:{relay?:unknown}[]}[]).flatMap(r=>r.entities)
    .filter(e=>Object.hasOwn(e,"relay")).map(e=>e.relay);
}
const at = (entity:WatchRoomIn["entities"][number])=>frame({rooms:{[site]:{...room,entities:[entity]}}});

it("shows only the seed's delivery band on opted-in isolated frames",()=>{
  for(const [condition,band] of [[0,"UNREACHABLE"],[24,"UNREACHABLE"],[25,"DELAYED"],
      [45,"DELAYED"],[49,"DELAYED"],[50,"IMMEDIATE"],[60,"IMMEDIATE"],[100,"IMMEDIATE"]] as const){
    const snap=at({...seed,condition});
    expect(cues(snap)).toEqual([{band}]);
    const old=frame({relay_version:undefined,rooms:{[site]:{...room,entities:[{...seed,condition}]}}});
    const projected=(snap.rooms as {entities:Record<string,unknown>[]}[])[0].entities[0];
    if(condition===45||condition===60)expect(projected.condition_band).toBe("degraded");
    delete projected.relay;
    expect(snap).toEqual(old);
  }
  for(const patch of [{relay_version:undefined},{relay_version:"future"},{world_id:"world.perihelion-reach-3"},
      {settlement_pending:true}])expect(cues(frame(patch as Partial<Input>))).toEqual([]);
});

it("suppresses missing, ambiguous, inaccessible or malformed assets",()=>{
  for(const condition of [undefined,null,NaN,Infinity,-1,0.1,100.1,101,"60"])
    expect(cues(at({...seed,condition:condition as number}))).toEqual([]);
  for(const patch of [{entity_type:"OBJECT"},{entity_id:"other"},{infra_type:"generator"},{label:" "},
      {hidden:true},{tags:["hidden"]},{visibility:"PRIVATE"},{scar:true},{in_progress:true},{unclaimed:true}])
    expect(cues(at({...seed,...patch}))).toEqual([]);
  for(const patch of [{hidden:true},{tags:["hidden"]},{visibility:"PRIVATE"},{room_id:"other"}])
    expect(cues(frame({rooms:{[site]:{...room,...patch}}}))).toEqual([]);
  const other={...room,room_id:"other"};
  expect(cues(frame({rooms:{other}}))).toEqual([]);
  expect(cues(frame({rooms:{[site]:room,alias:room}}))).toEqual([]);
  for(const conflict of [seed,{...seed,entity_type:"NODE"},
      {...seed,entity_id:"another",label:"remote relay"},{...seed,entity_id:"another",infra_type:"relay"}]){
    expect(cues(frame({rooms:{[site]:room,other:{...other,entities:[conflict]}}}))).toEqual([]);
  }
});

it("never consults hidden alternatives or private traffic to project local readiness",()=>{
  const extra={...seed,entity_id:"entity.hidden-relay",condition:100};
  const hidden={...room,room_id:"hidden",hidden:true,entities:[extra]};
  const rooms={[site]:{...room,entities:[seed,{...extra,hidden:true}]},hidden};
  expect(frame({rooms})).toEqual(frame());
  const snap=frame({events:[{event_type:"MESSAGE",sequence:41,cycle:7,payload:{
    message_id:"msg.private",sender_id:"player.private",recipient_id:"player.other",
    text:"Secret inspection notes",delayed:false,
  }}]});
  expect(cues(snap)).toEqual([{band:"DELAYED"}]);
  expect(JSON.stringify(snap)).not.toMatch(/msg\.private|player\.(private|other)|Secret inspection notes|entity\.relay-7|"condition":/);
});

it("loads the flag from a private world on cold WATCH, never from the request",async()=>{
  const g=await previewGenesis({world_id,world_name:"Mesa",world_seed:"canyon-29",profile_id:"EWM_ENHANCED"});
  const w=cycle0ToWorld(g.cycle0);
  w.rooms[site].entities.find(e=>e.entity_id===seed.entity_id)!.condition=60;
  expect(cues(await harness(w).watch())).toEqual([]);
  w.relay_version="relay/1";
  expect(cues(await harness(w).watch())).toEqual([{band:"IMMEDIATE"}]);
});

function harness(w:ReturnType<typeof cycle0ToWorld>){
  const rows=new Map<string,unknown>([["world",w]]);
  const state={
    storage:{
      async get(key:string){return structuredClone(rows.get(key));},
      async put(key:string|Record<string,unknown>,value?:unknown){
        for(const [k,v] of Object.entries(typeof key==="string"?{[key]:value}:key))rows.set(k,structuredClone(v));
      },
      async deleteAlarm(){},
    },
    getWebSockets(){return [];},
  } as unknown as DurableObjectState;
  const cold=()=>new NoemaWorldDO(state,{NOEMA_ENV:"test",DEFAULT_WORLD_ID:"local-unused",ISOLATED_WATCH_WORLD_ID:world_id} as Env);
  async function watch(suffix="?relay_version=relay%2F1"){
    const res=await cold().fetch(new Request("https://local.invalid/do/watch"+suffix,{
      headers:{"x-noema-world-id":world_id},
    }));
    expect(res.status).toBe(200);
    return await res.json() as Record<string,unknown>;
  }
  let sequence=0;
  async function send(name:string,command:string,args:Record<string,string>={}){
    const principal={player_id:"player."+name,agent_id:"agent."+name,controller_id:"ctrl."+name,
      session_id:"sess."+name,controller_type:"agent",protocol_version:"1",authentication_context:"agent-token",
      scopes:["noema.player.read","noema.world.observe","noema.action.submit"]};
    const envelope={request_id:"test."+(++sequence),command,arguments:args};
    const result=await (await cold().fetch(new Request("https://local.invalid/do/command",{
      method:"POST",body:JSON.stringify({world_id,principal,envelope}),
    }))).json();
    expect(result).toMatchObject({ok:true,settled:true});
    return result;
  }
  return {send,watch};
}

it("omits private orders and report activity from cold snapshots and history, preserving travel",async()=>{
  const g=await previewGenesis({world_id,world_name:"Mesa",world_seed:"canyon-29",profile_id:"EWM_ENHANCED"});
  for(const enabled of [false,true]){
    const w=cycle0ToWorld(g.cycle0);
    w.rooms[site].entities.find(e=>e.entity_id===seed.entity_id)!.condition=60;
    if(enabled)w.relay_version="relay/1";
    const {send,watch}=harness(w);
    await send("Scout","ENTER_WORLD");
    await send("Keeper","ENTER_WORLD");
    const order=await send("Keeper","MESSAGE",{recipient_id:"player.Scout",
      text:"Inspect Relay Quarter. Report condition after service and at each scheduled inspection."});
    expect(order).toMatchObject({events:[{event_type:"MESSAGE"},{event_type:"MESSAGE_DELIVERED"}]});
    await send("Scout","MOVE",{direction:"north"});
    const report=await send("Scout","MESSAGE",{recipient_id:"player.Keeper",
      text:"Relay Quarter inspection at cycle 0. Condition 60."});
    expect(report).toMatchObject({events:[{event_type:"MESSAGE"},{event_type:"MESSAGE_DELIVERED"}]});
    const frame=JSON.stringify(await watch());
    const history=JSON.stringify(await watch("?before_sequence=8&limit=8"));
    const notice=/message_notice|notice reached|notice circulated|"(?:last_)?verb":"message"|Inspect Relay|Condition 60|msg\./i;
    for(const text of [frame,history]){
      if(enabled)expect(text).not.toMatch(notice);
      else expect(text).toMatch(notice);
      expect(text).toContain("Scout entered Relay Quarter");
    }
  }
});
