import { afterEach, expect, it, vi } from "vitest";
import { isFrontierReceipt, recordFrontierReceipt } from "../src/world-action-frontier";
import { commitAdoptedLiveHead, commitCanonicalSettlement, replayUnsettled } from "../src/settle";
import type { CommandResult, Env, PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";

const world_id = "test.hosted-canonical.ewm-cutover";
const env = { SUPABASE_URL: "https://test.invalid", SUPABASE_SERVICE_ROLE_KEY: "unused" } as Env;
const principal = { player_id: "player.test" } as PlayerPrincipal;
const meta = { settlement_id: "local", writer_generation: "do.1", status: "ACTIVE", settlement_health: "HEALTHY" };

afterEach(() => vi.unstubAllGlobals());

it.each(["SITE_SURVEYED", "ROOM_COMMISSIONED"] as const)("keeps %s inside the local annex trial", async type => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const events: NonNullable<CommandResult["events"]> = [];
  const w = { world_id, sequence: 4, frontier_version: "annex/1" as const };
  expect(isFrontierReceipt(type)).toBe(true);
  expect(isFrontierReceipt("ENTITY_UPDATE")).toBe(false);
  for (const other of ["world.perihelion-reach-3", "test.hosted-canonical.other"]) {
    expect(() => recordFrontierReceipt({ ...w, world_id: other }, events, type, {})).toThrow();
  }
  expect(() => recordFrontierReceipt({ ...w, frontier_version: undefined }, events, type, {})).toThrow();
  expect(() => recordFrontierReceipt(w, events, "UNKNOWN" as typeof type, {})).toThrow();
  expect(events).toHaveLength(0);
  expect(w.sequence).toBe(4);
  const ev = recordFrontierReceipt(w, events, type, { actor_id: principal.player_id });
  expect(ev).toMatchObject({ event_type: type, sequence: 5 });
  expect(events).toEqual([ev]);
  const item = { ...ev, player_id: principal.player_id, cycle: 2 };
  expect(await replayUnsettled(env, world_id, [item])).toEqual([item]);
  const world = { world_id, sequence: 5, cycle: 2, unsettled: [] } as unknown as WorldRuntime;
  const trial = { ...world, ...w };
  const refused = { ok: false, code: "LOCAL_FRONTIER_ONLY" };
  const commit = { ...meta, principal, events, world, expected_revision: 1, previous_digest: null };
  expect(await commitCanonicalSettlement(env, commit)).toEqual(refused);
  expect(await commitCanonicalSettlement(env, { ...commit, events: [], world: trial })).toEqual(refused);
  expect(await commitCanonicalSettlement(env, { ...commit, events: [], before_world: trial })).toEqual(refused);
  expect(await commitAdoptedLiveHead(env, { ...meta, world: trial })).toEqual(refused);
  expect(await commitAdoptedLiveHead(env, { ...meta, world: { ...world, unsettled: [item] } })).toEqual(refused);
  expect(request).not.toHaveBeenCalled();
});
