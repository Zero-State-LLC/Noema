import { afterEach, expect, it, vi } from "vitest";
import { fixtureWorld, harness } from "./agent-http-do-fixture";
import { pinPlayerTempo } from "../src/player-tempo";
import { applyWorldCommand } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("holds an empty overdue window without running cycle economic changes", async () => {
  const clock = 1_800_000_000_000;
  vi.spyOn(Date, "now").mockReturnValue(clock);
  const seed = fixtureWorld();
  const actor: PlayerPrincipal = { player_id: "player.boundary", agent_id: "agent.boundary", session_id: "sess.b",
    controller_id: "ctrl.b", controller_type: "agent", protocol_version: "1",
    scopes: ["noema.world.observe", "noema.action.submit"], authentication_context: "test" };
  await applyWorldCommand(seed, actor, { request_id: "enter", command: "ENTER_WORLD" }, async () => true);
  seed.players[actor.player_id].lot_grades = { energy: "WORN" };
  expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: clock, reason: "empty batch regression" }).ok).toBe(true);
  expect(seed.player_tempo?.accepted).toHaveLength(0);
  const energy = seed.players[actor.player_id].budgets.energy;
  const h = harness(seed);
  const token = (await h.agent()).access_token;
  h.env.SUPABASE_URL = "https://empty-batch.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
  let commits = 0;
  const head = { world_id: seed.world_id, revision: 0, sequence: seed.sequence, cycle: seed.cycle,
    status: "ACTIVE", settlement_health: "HEALTHY", writer_generation: "do.1", state_json: seed };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (new URL(input).pathname === "/rest/v1/noema_world_heads") return Response.json([head]);
    commits++;
    throw new Error("Empty windows must not emit economic settlement candidates");
  }));
  vi.mocked(Date.now).mockReturnValue(clock + 20_001);
  const response = await h.command(token, "COMMIT", { operation: "EQUIP", item_id: "item.missing" });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  expect(commits).toBe(0);
  const after = (await h.persistedWorld())!;
  expect(after.cycle).toBe(seed.cycle);
  expect(after.sequence).toBe(seed.sequence);
  expect(after.players[actor.player_id].budgets.energy).toBe(energy);
  expect(after.player_tempo?.accepted).toHaveLength(0);
  expect(after.player_tempo?.phase_open.reason).toBe("empty-window-held");
});
