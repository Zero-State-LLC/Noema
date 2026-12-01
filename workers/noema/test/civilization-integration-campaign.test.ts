import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => vi.unstubAllGlobals());

it("settles a lawful isolated supply, repair and civic contract campaign through Gateway and DO", async () => {
  const world = fixtureWorld();
  world.rooms["room.a"].entities = [
    enrichEntity({ entity_id: "entity.relay-7", label: "relay-7", entity_type: "INFRASTRUCTURE", condition: 55 }),
    enrichEntity({ entity_id: "entity.cache", label: "salvage cache", entity_type: "RESOURCE", stock_resource: "materials", stock_amount: 40 }),
    enrichEntity({ entity_id: "entity.private", label: "PRIVATE_INFRA_SENTINEL", entity_type: "INFRASTRUCTURE", condition: 55, hidden: true }),
  ];
  const h = harness(world);
  const founder = await h.agent();
  const quartermaster = await mintControllerToken(h.env, { handle: "Quartermaster", controllerType: "agent", playerId: "player.quartermaster" });
  const helper = await mintControllerToken(h.env, { handle: "Repairer", controllerType: "agent", playerId: "player.repairer" });
  const send = async (who: typeof founder, command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
    const response = await h.command(who.access_token, command, args, extra);
    expect(response.status).toBe(200);
    return response.json() as Promise<CommandResult>;
  };
  const ok = async (...args: Parameters<typeof send>) => {
    const result = await send(...args);
    expect(result.ok, JSON.stringify(result.error)).toBe(true);
    return result;
  };
  for (const who of [founder, quartermaster, helper]) await ok(who, "ENTER_WORLD");
  // Explicit initial scenario budgets, not synthesized action outcomes. No later state seeding.
  const initial = (await h.persistedWorld())!;
  for (const player of Object.values(initial.players)) player.budgets = { energy: 70, compute: 60, attention: 60, storage: 16, influence: 60 };
  await h.seedWorld(initial);
  await ok(founder, "ORG_CREATE", { name: "Maintenance Compact", charter: "maintain the public relay", org_id: "org.campaign" });
  const orgId = Object.keys((await h.persistedWorld())!.organizations)[0];
  await ok(founder, "ORG_MEMBER_ADD", { org_id: orgId, agent_id: quartermaster.player_id, role: "member" });
  await ok(founder, "ORG_OFFICE_CREATE", { org_id: orgId, display_name: "Quartermaster", authority_profile: "OPERATE_RESOURCE_ACCOUNT" });
  const officeId = Object.keys((await h.persistedWorld())!.organizations[orgId].offices!)[0];
  await ok(founder, "ORG_OFFICE_ASSIGN", { office_id: officeId, agent_id: quartermaster.player_id });
  const authority = { acting_for: orgId, office_id: officeId };
  const beforeRefusal = (await h.persistedWorld())!;
  const refused = await send(helper, "COMMIT", { operation: "HARVEST", entity_id: "entity.cache", amount: 8, ...authority });
  expect(refused.ok).toBe(false);
  expect((await h.persistedWorld())?.sequence).toBe(beforeRefusal.sequence);
  await ok(quartermaster, "COMMIT", { operation: "HARVEST", entity_id: "entity.cache", amount: 8, ...authority });
  expect((await h.persistedWorld())!.organizations[orgId].treasury?.storage).toBe(8);
  const helperBefore = (await h.persistedWorld())!.players[helper.player_id].budgets.storage;
  await ok(quartermaster, "SUPPLY", { player_id: helper.player_id, resource: "storage", amount: 2, ...authority });
  expect((await h.persistedWorld())!.players[helper.player_id].budgets.storage).toBe(helperBefore - 2);
  const supplied = (await h.persistedWorld())!;
  expect(supplied.organizations[orgId].treasury?.storage).toBe(6);
  expect(supplied.rooms["room.a"].entities.find(e => e.entity_id === "entity.cache")?.stock_amount).toBe(32);
  // SUPPLY's legacy cargo ledger does not claim typed-lot provenance.
  // Acquire typed repair material through its existing HARVEST producer instead.
  await ok(helper, "HARVEST", { entity_id: "entity.cache", amount: 1 });
  const suppliedView = await ok(helper, "OBSERVE");
  expect(suppliedView.observation?.material_lots).toEqual(expect.arrayContaining([expect.objectContaining({ material: "SALVAGE_COMPOSITE" })]));
  await ok(founder, "CONTRACT_POST", { org_id: orgId, contract_kind: "REPAIR_TARGET", entity_id: "entity.relay-7", target_condition: 60, reward_resource: "storage", reward_amount: 1 });
  const contractId = Object.keys((await h.persistedWorld())!.contracts!)[0];
  expect((await h.persistedWorld())!.organizations[orgId].treasury?.storage).toBe(5);
  expect((await send(founder, "CONTRACT_FULFILL", { contract_id: contractId })).ok).toBe(false);
  const beforeRepairStorage = (await h.persistedWorld())!.players[helper.player_id].budgets.storage;
  const envelope = { request_id: "campaign.repair", idempotency_key: "campaign.repair.once" };
  const repaired = await ok(helper, "REPAIR", { entity_id: "entity.relay-7" }, envelope);
  expect(repaired.events?.map(e => e.event_type)).toContain("ENTITY_UPDATE");
  const afterRepair = (await h.persistedWorld())!;
  const relay = afterRepair.rooms["room.a"].entities.find(e => e.entity_id === "entity.relay-7")!;
  expect(relay.condition).toBeGreaterThanOrEqual(60);
  expect(relay.last_repair_handle).toBe("Repairer");
  expect(afterRepair.players[helper.player_id].budgets.storage).toBeGreaterThan(beforeRepairStorage);
  h.restart();
  expect(await send(helper, "REPAIR", { entity_id: "entity.relay-7" }, envelope)).toEqual(repaired);
  expect((await h.persistedWorld())!.sequence).toBe(afterRepair.sequence);
  await ok(helper, "CONTRACT_FULFILL", { contract_id: contractId });
  expect((await h.persistedWorld())!.contracts![contractId]).toMatchObject({ status: "FULFILLED", fulfilled_by: helper.player_id });
  const privateText = "PRIVATE_CAMPAIGN_MESSAGE_SENTINEL";
  await ok(founder, "MESSAGE", { recipient_id: helper.player_id, text: privateText });
  const watch = await h.hit("/v1/watch/live");
  expect(watch.status).toBe(200);
  const wire = JSON.stringify(await watch.json());
  for (const sentinel of [privateText, "PRIVATE_INFRA_SENTINEL", "PRIVATE_ROOM_SENTINEL", "material_lots", "controller_id", "access_token"]) expect(wire).not.toContain(sentinel);
  await ok(helper, "MOVE", { direction: "east" });
  h.restart();
  const later = await ok(founder, "OBSERVE");
  expect(later.observation?.location?.traces).toEqual(expect.arrayContaining([
    { kind: "construction", visibility: "public", text: "A maintenance plate names Repairer as the last repairer." },
  ]));
  expect(later.observation?.players_here?.map(p => p.player_id)).not.toContain(helper.player_id);
  expect((await h.persistedWorld())!.organizations[orgId].offices![officeId].holder_player_id).toBe(quartermaster.player_id);
  expect(h.calls.filter(c => c.path === "/command").every(c => c.name === WORLD)).toBe(true);
});
