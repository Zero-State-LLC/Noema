import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, buildObservation, type WorldRuntime } from "../src/world-actions";
import type { PlayerPrincipal } from "../src/types";
import { harvestGrade, roomMaterialArchetype } from "../src/lots";

function resident(name: string): PlayerPrincipal {
  return {
    player_id: "player." + name, agent_id: "agent." + name,
    controller_id: "ctrl." + name, session_id: "sess." + name,
    controller_type: "agent", authentication_context: "agent-token", protocol_version: "1",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  };
}
const founder = resident("Quartz");
const operator = resident("Cinder");
const client = resident("Lumen");
const profile = "OPERATE_RESOURCE_ACCOUNT";
const world_id = "test.hosted-canonical.ewm-cutover";

async function trial() {
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "foundry-1", profile_id: "EWM_ENHANCED" });
  const w: WorldRuntime = Object.assign(cycle0ToWorld(g.cycle0), { service_version: "coop/1" as const });
  const events: string[] = [];
  const settle = async (e: { event_id: string }) => { events.push(e.event_id); return true; };
  for (const p of [founder, operator, client]) {
    expect((await applyWorldCommand(w, p, { request_id: "enter", command: "ENTER_WORLD" }, settle)).ok).toBe(true);
  }
  const obs = (p: PlayerPrincipal) => buildObservation(w, p);
  const offers = (p: PlayerPrincipal, op: string) => obs(p).affordances!.filter(a => a.operation === op);
  let id = 0;
  const run = (p: PlayerPrincipal, operation: string, args: Record<string, unknown>, request_id = "act-" + ++id) =>
    applyWorldCommand(w, p, { request_id, command: "COMMIT", arguments: { operation, ...args } }, settle);
  const form = await run(founder, "ORG_CREATE", { name: "Mesa Service", charter: "Supply public projects" });
  expect(form).toMatchObject({ ok: true, settled: true });
  const org_id = form.events!.find(e => e.event_type === "ORG_CREATE")!.payload!.org_id as string;
  const create = { org_id, display_name: "Works", profile };
  return { w, events, obs, offers, run, org_id, create };
}

async function assigned() {
  const t = await trial();
  const { offers, run, org_id, create } = t;
  const agent_id = operator.player_id;
  expect(offers(founder, "ORG_MEMBER_ADD")).toContainEqual(expect.objectContaining({ agent_id, role: "member", available: true }));
  expect(await run(founder, "ORG_MEMBER_ADD", { org_id, agent_id, role: "member" })).toMatchObject({ ok: true, settled: true });
  expect((await run(operator, "ORG_OFFICE_CREATE", create)).ok).toBe(false);
  const result = await run(founder, "ORG_OFFICE_CREATE", create);
  expect(result).toMatchObject({ ok: true, settled: true });
  const office_id = result.events!.find(e => e.event_type === "ENTITY_CREATE")!.payload!.entity_id as string;
  expect(offers(founder, "ORG_OFFICE_ASSIGN")).toContainEqual(expect.objectContaining({ office_id, agent_id, available: true }));
  expect((await run(operator, "ORG_OFFICE_ASSIGN", { office_id, agent_id })).ok).toBe(false);
  expect((await run(founder, "ORG_OFFICE_ASSIGN", { office_id, agent_id: client.player_id })).ok).toBe(false);
  expect(await run(founder, "ORG_OFFICE_ASSIGN", { office_id, agent_id })).toMatchObject({ ok: true, settled: true });
  const grant = { acting_for: org_id, office_id, amount: 1 };
  const node = t.obs(operator).location!.entities.find(e => e.stock_resource === "materials" && e.stock_amount! >= 2)!;
  const harvest = { ...grant, entity_id: node.entity_id };
  const supply = { ...grant, player_id: client.player_id, resource: "storage" };
  return { ...t, node, harvest, supply };
}

describe("cooperative service", () => {
  it("adds Works alongside Notice only to eligible officers in an opted-in trial", async () => {
    const { offers, w, create } = await trial();
    expect(offers(founder, "ORG_OFFICE_CREATE")).toContainEqual(expect.objectContaining({ profile: "PUBLISH_NOTICE" }));
    expect(offers(founder, "ORG_OFFICE_CREATE")).toContainEqual(expect.objectContaining({ ...create, available: true }));
    expect(offers(operator, "ORG_OFFICE_CREATE")).toEqual([]);
    w.world_id = "prod";
    expect(offers(founder, "ORG_OFFICE_CREATE").map(a => a.profile)).toEqual(["PUBLISH_NOTICE"]);
    w.world_id = world_id;
    delete w.service_version;
    expect(offers(founder, "ORG_OFFICE_CREATE").map(a => a.profile)).toEqual(["PUBLISH_NOTICE"]);
  });

  it("does not claim successful settlement when office persistence fails", async () => {
    const { w, create } = await trial();
    const result = await applyWorldCommand(w, founder, {
      request_id: "pending", command: "COMMIT", arguments: { operation: "ORG_OFFICE_CREATE", ...create },
    }, async () => false);
    expect(result).toMatchObject({ ok: true, settled: false });
    expect(w.unsettled).toContainEqual(expect.objectContaining({ event_type: "ENTITY_CREATE" }));
  });

  it("preserves the remaining grade after a partial delivery and removes reserved treasury stock", async () => {
    const { w, run, org_id, harvest, supply } = await assigned();
    const org = w.organizations[org_id];
    const node = w.rooms[w.entry_room_id].entities.find(e => e.entity_id === harvest.entity_id)!;
    node.condition = 20;
    expect((await run(operator, "HARVEST", { ...harvest, amount: 2 })).ok).toBe(true);
    const receiver = w.players[client.player_id];
    const free = receiver.budgets.storage;
    receiver.budgets.storage = 0;
    expect((await run(operator, "SUPPLY", supply)).ok).toBe(false);
    receiver.budgets.storage = free;
    expect(org.treasury!.storage).toBe(2);
    expect((await run(operator, "SUPPLY", supply)).ok).toBe(true);
    const lot = { grade: "WORN", material: roomMaterialArchetype(w.entry_room_id), amount: 1, origin_room_id: w.entry_room_id };
    expect(receiver.material_lots).toEqual([lot]);
    expect(org.treasury_cargo?.material_lots).toEqual([lot]);
    expect(org.treasury!.storage).toBe(1);
    const reserved = await applyWorldCommand(w, operator, {
      request_id: "reserve", command: "TRADE", arguments: {
        acting_for: org_id, office_id: harvest.office_id, phase: "propose",
        counterparty_id: client.player_id, offered: { storage: 1 }, requested: { energy: 1 },
      },
    }, async () => true);
    expect(reserved.ok).toBe(true);
    expect(org.treasury!.storage).toBe(0);
    expect(org.treasury_cargo?.material_lots ?? []).toEqual([]);
    expect((await run(operator, "SUPPLY", supply)).ok).toBe(false);
    expect(receiver.material_lots).toEqual([lot]);
  });

  it("protects grants and private balances, persists and delivers one sourced lot exactly once", async () => {
    const { w, offers, obs, events, run, org_id, harvest, supply, node } = await assigned();
    const org = () => w.organizations[org_id];
    const pack = () => w.players[client.player_id];
    const treasury = () => obs(operator).organizations!.find(o => o.org_id === org_id)!.treasury!;
    const stock = () => obs(operator).location!.entities.find(e => e.entity_id === harvest.entity_id)!.stock_amount!;
    const office = obs(client).organizations!.find(o => o.org_id === org_id)!.offices![0];
    expect(office).toMatchObject({ status: "OCCUPIED", authority_profile: profile, holder_handle: "Cinder" });
    expect(office).not.toHaveProperty("holder_player_id");
    expect(offers(operator, "HARVEST")).toContainEqual(expect.objectContaining({
      acting_for: org_id, office_id: harvest.office_id, target_id: node.entity_id, available: true,
    }));
    for (const p of [founder, client]) {
      expect(offers(p, "HARVEST").some(a => a.acting_for)).toBe(false);
      expect((await run(p, "HARVEST", harvest)).ok).toBe(false);
      expect(obs(p).organizations!.find(o => o.org_id === org_id)!.treasury).toBeUndefined();
    }
    const before = stock();
    const free = pack().budgets.storage;
    expect(await run(operator, "HARVEST", harvest)).toMatchObject({ ok: true, settled: true });
    expect(stock()).toBe(before - 1);
    expect(treasury().storage).toBe(1);
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    expect(offers(operator, "SUPPLY")).toContainEqual(expect.objectContaining({
      acting_for: org_id, office_id: supply.office_id, player_id: client.player_id, resource: "storage", available: true,
    }));
    expect((await run(founder, "SUPPLY", supply)).ok).toBe(false);
    expect((await run(operator, "SUPPLY", { ...supply, player_id: operator.player_id })).ok).toBe(false);
    expect((await run(operator, "SUPPLY", { ...supply, amount: 2 })).ok).toBe(false);
    expect((await run(operator, "SUPPLY", { ...supply, office_id: "office.other" })).ok).toBe(false);
    expect(org().treasury!.storage).toBe(1);
    expect(pack().budgets.storage).toBe(free);
    const sent = await run(operator, "SUPPLY", supply, "deliver");
    expect(sent).toMatchObject({ ok: true, settled: true });
    expect(sent.events).toContainEqual(expect.objectContaining({ event_type: "RESOURCE_TRANSFER", payload: expect.objectContaining({
      from_id: org_id, to_id: client.player_id, resource: "storage", amount: 1,
    }) }));
    const count = events.length;
    expect(await run(operator, "SUPPLY", supply, "deliver")).toEqual(sent);
    expect((await run(operator, "SUPPLY", supply)).ok).toBe(false);
    expect(events).toHaveLength(count);
    expect(treasury().storage).toBe(0);
    expect(pack().budgets.storage).toBe(free - 1);
    expect(obs(client).material_lots).toEqual([{
      material: roomMaterialArchetype(w.entry_room_id), grade: harvestGrade(node.condition), amount: 1,
      origin_room_id: w.entry_room_id,
    }]);
    expect(pack().lot_origins?.storage?.producer_id).toBe(operator.player_id);
  });
});
