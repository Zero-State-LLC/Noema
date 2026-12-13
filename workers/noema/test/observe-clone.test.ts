import { expect, it, vi } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, NoemaWorldDO } from "../src/world-do";
import type { Env, PlayerPrincipal } from "../src/types";

it("checks full replay permissions before isolating a fresh OBSERVE from unrelated history", async () => {
  const world_id = "test.hosted-canonical.ewm-cutover";
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "canyon-29", profile_id: "EWM_ENHANCED" });
  const principal: PlayerPrincipal = {
    player_id: "player.pilot", agent_id: "agent.pilot", controller_id: "ctrl.pilot", session_id: "sess.pilot",
    controller_type: "agent", authentication_context: "agent-token", protocol_version: "1",
    scopes: ["noema.world.observe", "noema.action.submit", "noema.player.read"],
  };
  const rows = new Map<string, unknown>([["world",cycle0ToWorld(g.cycle0)]]);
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
  const env = { NOEMA_ENV:"test", DEFAULT_WORLD_ID:"local-unused" } as Env;
  const service = new NoemaWorldDO(state, env);
  const send = async (request_id: string, command = "OBSERVE", scopes = principal.scopes, idempotency_key?: string) => {
    const envelope = { request_id, command, arguments:{}, idempotency_key };
    return (await service.fetch(new Request("https://local.invalid/do/command", {
      method:"POST", body:JSON.stringify({ world_id, principal:{ ...principal, scopes }, envelope }),
    }))).json();
  };
  const entry = await send("entry","ENTER_WORLD");
  expect(entry).toMatchObject({ok:true});
  const before = structuredClone(rows);
  // Enable the bounded fast path on this warmed legacy fixture.
  env.NOEMA_BOUNDED_REPLAY_STORAGE = "1";
  const read = ["noema.world.observe"];
  expect(await send("entry","OBSERVE",read)).toMatchObject({ok:false,error:{code:"FORBIDDEN"}});
  expect(await send("entry")).toEqual(entry);
  const copy = vi.spyOn(globalThis,"structuredClone");
  try {
    const fresh = await send("fresh","OBSERVE",read,"lookup");
    expect(fresh).toMatchObject({ok:true,observation:{player_id:principal.player_id}});
    const worlds = copy.mock.calls.map(([value]) => value as {seen_idempotency?:object})
      .filter(value => value?.seen_idempotency);
    expect(worlds.length).toBeGreaterThan(0);
    for (const world of worlds) expect(world.seen_idempotency).toEqual({});
    expect(await send("retry","OBSERVE",read,"lookup")).toEqual(fresh);
    expect(await send("denied","OBSERVE",[],"lookup")).toMatchObject({ok:false,error:{code:"FORBIDDEN"}});
  } finally {
    copy.mockRestore();
  }
  expect(rows).toEqual(before);
});
