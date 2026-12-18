import { expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, NoemaWorldDO } from "../src/world-do";
import type { Env, PlayerPrincipal } from "../src/types";

it("commits local digest and operator history with the snapshot, never on rollback", async () => {
  const world_id = "test.hosted-canonical.ewm-cutover";
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "canyon-29", profile_id: "EWM_ENHANCED" });
  const principal: PlayerPrincipal = {
    player_id: "player.tester-1", agent_id: "agent.tester-1", controller_id: "ctrl.tester-1",
    session_id: "sess.tester-1", controller_type: "agent", protocol_version: "1",
    authentication_context: "agent-token", scopes: ["noema.world.observe", "noema.action.submit", "noema.player.read"],
  };
  const start = cycle0ToWorld(g.cycle0);
  const rows = new Map<string, unknown>([["world", start]]);
  let fail = true;
  let interrupted = false;
  const state = {
    storage: {
      async get(key: string) { return structuredClone(rows.get(key)); },
      async put(key: string | Record<string, unknown>, value?: unknown) {
        const batch = typeof key === "string" ? { [key]: value } : key;
        if (fail && Object.hasOwn(batch, "world")) {
          interrupted = true;
          throw new Error("interrupted snapshot batch");
        }
        for (const [k, v] of Object.entries(batch)) rows.set(k, structuredClone(v));
      },
      async deleteAlarm() {},
    },
    getWebSockets() { return []; },
  } as unknown as DurableObjectState;
  const cold = () => new NoemaWorldDO(state, { NOEMA_ENV: "test", DEFAULT_WORLD_ID: "local-unused" } as Env);
  const enter = async (target: NoemaWorldDO) => {
    const envelope = { request_id: "entry", command: "ENTER_WORLD", arguments: {} };
    return (await target.fetch(new Request("https://local.invalid/do/command", {
      method: "POST", body: JSON.stringify({ world_id, principal, envelope }),
    }))).json();
  };
  expect(await enter(cold())).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
  expect(interrupted).toBe(true);
  expect(rows).toEqual(new Map([["world", start]]));
  fail = false;
  const saved = await enter(cold());
  expect(saved).toMatchObject({ ok: true });
  expect(await enter(cold())).toMatchObject({ ok: true });
  expect(rows.get("digest_events")).toHaveLength(1);
  expect(rows.get("operator_watch_lines")).toHaveLength(1);
});
