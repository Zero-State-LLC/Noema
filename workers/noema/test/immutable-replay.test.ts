import { expect, it } from "vitest";
import { cloneWithReplay, detachReplay, immutableReplay } from "../src/immutable-replay";
import { WorldSnapshotStorage } from "../src/world-snapshot-storage";
import { cycle0ToWorld, NoemaWorldDO } from "../src/world-do";
import { previewGenesis } from "../src/genesis";
import type { CommandResult, Env } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";

const world_id = "test.hosted-canonical.ewm-cutover";
async function fixture() {
  const g = await previewGenesis({world_id,world_name:"Mesa",world_seed:"canyon-29",profile_id:"EWM_ENHANCED"});
  const w = cycle0ToWorld(g.cycle0);
  let fail=false;
  const rows = new Map<string,unknown>([["world",structuredClone(w)]]);
  const storage = {
    async get(k:string|string[]) {
      return structuredClone(typeof k==="string" ? rows.get(k) : new Map(k.filter(x=>rows.has(x)).map(x=>[x,rows.get(x)])));
    },
    async put(k:string|Record<string,unknown>,v?:unknown) {
      for(const [name,item] of Object.entries(typeof k==="string"?{[k]:v}:k)) rows.set(name,structuredClone(item));
    },
    async delete(keys:string|string[]) {for(const k of [keys].flat())rows.delete(k)},
    async deleteAlarm() {},
    async transaction<T>(fn:(tx:DurableObjectTransaction)=>Promise<T>) {
      const before=structuredClone(rows);
      try {
        const result=await fn(storage as unknown as DurableObjectTransaction);
        if(fail)throw Error("save failed");
        return result;
      }catch(error){
        rows.clear();
        for(const [k,v] of before)rows.set(k,v);
        throw error;
      }
    },
  };
  const state = {storage,getWebSockets:()=>[]} as unknown as DurableObjectState;
  const store=()=>new WorldSnapshotStorage(state.storage,true);
  return {w,state,store,rows,interrupt:(flag:boolean)=>{fail=flag}};
}

it("isolates detached wire history and reserializes renamed and mutable entries",async()=>{
  const {w,store}=await fixture();
  const result = {ok:true,request_id:"r",observation:{cycle:1}} as CommandResult;
  w.seen_idempotency={a:result};
  detachReplay(w);
  const old=w.seen_idempotency.a;
  expect(immutableReplay(old)).toBe(true);
  result.observation!.cycle=2;
  expect(old.observation!.cycle).toBe(1);
  expect(()=>{old.observation!.cycle=3}).toThrow();
  expect(cloneWithReplay(w).seen_idempotency.a).toBe(old);
  const db=store();
  await db.save(w);
  w.seen_idempotency={b:old};
  await db.save(w);
  expect((await store().load())?.seen_idempotency).toEqual({b:old});
  const mutable=Object.freeze(result);
  expect(immutableReplay(mutable)).toBe(false);
  w.seen_idempotency.slot=mutable;
  w.player_tempo={accepted:[{idempotency_key:"slot"}]} as WorldRuntime["player_tempo"];
  detachReplay(w);
  expect(w.seen_idempotency.slot).toBe(mutable);
  const before=cloneWithReplay(w);
  await db.save(w);
  mutable.observation!.cycle=4;
  await db.save(w);
  expect(before.seen_idempotency.slot.observation!.cycle).toBe(2);
  expect((await store().load())?.seen_idempotency.slot.observation!.cycle).toBe(4);
});

it("checks permission before warm and cold replay and preserves committed history on save failure",async()=>{
  const {state,store,rows,interrupt}=await fixture();
  const env={NOEMA_ENV:"test",DEFAULT_WORLD_ID:"local-unused",NOEMA_BOUNDED_REPLAY_STORAGE:"1"} as Env;
  const cold=()=>new NoemaWorldDO(state,env);
  const service=cold();
  const send=async (target:NoemaWorldDO,command:string,request_id:string,readOnly=false)=>{
    const principal={player_id:"player.pilot",agent_id:"agent.pilot",controller_id:"ctrl.pilot",session_id:"sess.pilot",
      controller_type:"agent",authentication_context:"agent-token",protocol_version:"1",
      scopes:readOnly?["noema.world.observe"]:["noema.world.observe","noema.action.submit","noema.player.read"]};
    return (await target.fetch(new Request("https://local.invalid/do/command",{method:"POST",
      body:JSON.stringify({world_id,principal,envelope:{command,request_id,arguments:{}}})}))).json();
  };
  const entry=await send(service,"ENTER_WORLD","enter");
  expect(entry).toMatchObject({ok:true});
  const snapshot=structuredClone(rows);
  expect(await send(service,"OBSERVE","enter",true)).toMatchObject({ok:false,error:{code:"FORBIDDEN"}});
  interrupt(true);
  expect(await send(service,"WAIT","next")).toMatchObject({ok:false});
  interrupt(false);
  expect(rows).toEqual(snapshot);
  expect(await send(cold(),"OBSERVE","enter",true)).toMatchObject({ok:false,error:{code:"FORBIDDEN"}});
  expect(rows).toEqual(snapshot);
  expect(await send(service,"WAIT","next")).toMatchObject({ok:true});
  expect(await send(service,"ENTER_WORLD","enter")).toEqual(entry);
  expect(await send(cold(),"ENTER_WORLD","enter")).toEqual(entry);
  expect(Object.keys((await store().load())!.seen_idempotency)).toHaveLength(2);
});

it("rejects valid JSON corruption in every component before cold recovery",async()=>{
  const {w,store,rows}=await fixture();
  w.players.test={last_seen_ms:8181} as WorldRuntime["players"][string];
  w.sequence=8181;
  w.seen_idempotency={r:{ok:true,request_id:"8181",observation:{cycle:8181}} as CommandResult};
  await store().save(w);
  const pointer=rows.get("world") as {state:{digest:string};presence:{digest:string};replay:{digest:string}[]};
  for(const ref of [pointer.state,pointer.presence,...pointer.replay]){
    const key="world.snapshot."+ref.digest+".0";
    const original=rows.get(key) as Uint8Array;
    const before=new TextDecoder().decode(original);
    const after=before.replace("8181","8182");
    expect(after).not.toBe(before);
    expect(JSON.parse(after)).toBeDefined();
    rows.set(key,new TextEncoder().encode(after));
    const reader=store();
    await expect(reader.load()).rejects.toThrow("digest mismatch");
    await expect(reader.inspect()).rejects.toThrow("digest mismatch");
    rows.set(key,original);
    expect((await reader.load())!.sequence).toBe(8181);
  }
});

it("validates the whole byte stream when a UTF-8 character crosses a part boundary",async()=>{
  const {w,store,rows}=await fixture();
  const key="unicode";
  const prefix='["unicode",{"request_id":"';
  const value="x".repeat(96*1024-prefix.length-1)+"🌌";
  w.seen_idempotency={[key]:{request_id:value,ok:true} as CommandResult};
  await store().save(w);
  const ref=(rows.get("world") as {replay:{digest:string;parts:number}[]}).replay[0];
  expect(ref.parts).toBe(2);
  expect((await store().load())!.seen_idempotency[key].request_id===value).toBe(true);
  const tail=rows.get("world.snapshot."+ref.digest+".1") as Uint8Array;
  expect(tail[0]).toBe(0x9f);
  tail[2]^=1;
  await expect(store().load()).rejects.toThrow("digest mismatch");
});
