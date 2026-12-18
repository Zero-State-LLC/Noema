import { guest } from "../src/field-profile";
import { installFoundry, installPaths } from "../src/world-actions";
import { expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, NoemaWorldDO, localField } from "../src/world-do";
import type { Env, PlayerPrincipal } from "../src/types";

it("isolates guest presence, admission and receipts from HTTP agents and other environments", async () => {
  const world_id = "test.hosted-canonical.ewm-cutover";
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "canyon-29", profile_id: "EWM_ENHANCED" });
  const principal: PlayerPrincipal = {
    player_id: "player.pilot", agent_id: "agent.pilot", controller_id: "ctrl.pilot", session_id: "sess.pilot",
    controller_type: "agent", authentication_context: "agent-token", protocol_version: "1",
    scopes: ["noema.world.observe", "noema.action.submit", "noema.player.read"],
  };
  const w = cycle0ToWorld(g.cycle0);
  Object.assign(w, {frontier_version:"annex/1",industry_version:"industry/1",foundry_version:"foundry/1",
    grid_version:"grid/1",counter_version:"counter/1",rambler_version:"rambler/1",commons_version:"commons/1",
    participation_version:"field/1",yard_version:"yard/1",handover_version:"handover/1"});
  expect(installFoundry(w) && installPaths(w)).toBe(true);
  const rows = new Map<string, unknown>([["world",w]]);
  const state = {
    storage: {
      async get(key: string) { return structuredClone(rows.get(key)); },
      async put(key: string | Record<string, unknown>, value?: unknown) {
        for (const [k,v] of Object.entries(typeof key === "string" ? {[key]:value} : key)) rows.set(k,structuredClone(v));
      },
      async deleteAlarm() {},
    },
    getWebSockets() { return []; },
  } as unknown as DurableObjectState;
  const env = { NOEMA_ENV:"test", DEFAULT_WORLD_ID:"local-unused", ISOLATED_WATCH_WORLD_ID:world_id } as Env & { [localField]?: boolean };
  let service = new NoemaWorldDO(state,env);
  const participant: PlayerPrincipal = {...guest, scopes:["noema.player.read","noema.world.observe","noema.action.submit"]};
  const enter = {command:"ENTER_WORLD",request_id:"guest"};
  const send = async (p: PlayerPrincipal, envelope = enter) => (await service.fetch(new Request("https://local.invalid/do/command",{
    method:"POST",body:JSON.stringify({world_id,principal:p,envelope}),
  }))).json();
  expect(await send(principal,{...enter,request_id:"pilot"})).toMatchObject({ok:true});
  await expect(service[localField](participant,enter)).rejects.toThrow();
  env[localField]=true;
  for(const key of ["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"] as const){
    env[key]="disabled";
    await expect(service[localField](participant,enter)).rejects.toThrow();
    delete env[key];
  }
  expect(await send(participant)).toMatchObject({error:{code:"NOT_AUTHORIZED"}});
  await expect(service[localField]({...participant,session_id:"invalid"},enter)).rejects.toThrow();
  const first = await service[localField](participant,enter);
  expect(first.ok).toBe(true);
  const original = structuredClone(first);
  first.observation!.cycle=999;
  expect(await service[localField](participant,enter)).toEqual(original);
  const snapshot = await service.fetch(new Request("https://local.invalid/do/watch",{headers:{"x-noema-world-id":world_id}}));
  expect(snapshot.status).toBe(200);
  expect(await snapshot.text()).not.toMatch(/Guest|player_id|session_id|cost_paid/);
  const before = structuredClone(rows);
  env.NOEMA_BOUNDED_REPLAY_STORAGE="1";
  const other = {...principal,player_id:participant.player_id};
  for(const command of ["OBSERVE","WAIT"])
    expect(await send(other,{...enter,command})).toMatchObject({ok:false,error:{code:"FORBIDDEN"}});
  expect(rows).toEqual(before);
  delete env.NOEMA_BOUNDED_REPLAY_STORAGE;
  expect(await send(principal,{request_id:"idle",command:"WAIT"})).toMatchObject({ok:true});
  expect((await service[localField](participant)).observation?.in_world).toBe(true);
  expect(rows.has("operator_watch_lines")).toBe(false);
  const old = env.NOEMA_ENV;
  env.NOEMA_ENV="production";
  await expect(service[localField](participant)).rejects.toThrow();
  env.NOEMA_ENV=old;
  env.ISOLATED_WATCH_WORLD_ID="test.other";
  await expect(service[localField](participant)).rejects.toThrow();
  env.ISOLATED_WATCH_WORLD_ID=world_id;
  await expect(service[localField](participant,{command:"MESSAGE",request_id:"not-offered"})).rejects.toThrow();
  expect((await service[localField](participant,{command:"WAIT",request_id:"guest"})).ok).toBe(false);
  service=new NoemaWorldDO(state,env);
  await expect(service[localField](participant)).rejects.toThrow();
  expect(await send(principal,{request_id:"read",command:"OBSERVE"})).toMatchObject({ok:true});
  expect(await service[localField](participant,enter)).toEqual(original);
});

it("shows scheduled plant output when the guest supplies the final wait without publishing guest evidence", async () => {
  const world_id = guest.world_id;
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "canyon-29", profile_id: "EWM_ENHANCED" });
  const w = cycle0ToWorld(g.cycle0);
  Object.assign(w, {frontier_version:"annex/1",industry_version:"industry/1",foundry_version:"foundry/1",
    grid_version:"grid/1",counter_version:"counter/1",rambler_version:"rambler/1",commons_version:"commons/1",
    participation_version:"field/1",yard_version:"yard/1",handover_version:"handover/1"});
  expect(installFoundry(w) && installPaths(w)).toBe(true);
  w.cycle = 12;
  w.sequence = 54;
  const id = "entity.test-plant";
  const room = w.rooms[w.entry_room_id];
  room.entities.push({...room.entities[0], entity_id:id, entity_type:"INFRASTRUCTURE", label:"production-node",
    condition:40, infra_type:"production_node"});
  const wear = {event_id:"evt.test.54",event_type:"ENTITY_UPDATE",cycle:12,sequence:54,at:100,
    handle:"PrivateGuest",player_id:guest.player_id,payload:{operation:"INDUSTRY_WEAR",authorizer:"schedule",
    field:"condition",entity_id:id,cycle:12,from:45,to:40,delivered:0.6224,room_name:"PrivateSite"}};
  async function project(events: unknown[]) {
    const rows = new Map<string, unknown>([["world",w],["digest_events",events]]);
    const storage = {async get(k:string){return structuredClone(rows.get(k));},
      async put(k:string,v:unknown){rows.set(k,structuredClone(v));}, async deleteAlarm(){}};
    const state = {storage,getWebSockets(){return [];}} as unknown as DurableObjectState;
    const env = {NOEMA_ENV:"test",DEFAULT_WORLD_ID:"local-unused",ISOLATED_WATCH_WORLD_ID:world_id,
      [localField]:true} as Env & { [localField]?: boolean };
    const obj = new NoemaWorldDO(state,env);
    const response = await obj.fetch(new Request("https://local.invalid/do/watch",{headers:{"x-noema-world-id":world_id}}));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toMatch(/Guest|PrivateSite|player_id|test-plant|0\.6224|INDUSTRY_WEAR/);
    return text;
  }
  expect(await project([wear])).toContain('"delivered_milli":622');
  for (const events of [[wear,wear],[{...wear,cycle:11}],[{...wear,event_id:"evt.obs.54"}],
    [{...wear,payload:{...wear.payload,actor_id:guest.player_id}}],
    [{...wear,payload:{...wear.payload,authorizer:"participant"}}]]) {
    expect(await project(events)).not.toContain("delivered_milli");
  }
});
