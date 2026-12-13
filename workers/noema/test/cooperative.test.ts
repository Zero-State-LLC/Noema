import { buildWatchLive, type WatchOrganizationSummary } from "../src/watch-live";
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

async function trial(mutual = false) {
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "foundry-1", profile_id: "EWM_ENHANCED" });
  const w: WorldRuntime = Object.assign(cycle0ToWorld(g.cycle0), { service_version: "coop/1" as const });
  if (mutual) w.handover_version = "handover/1";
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
  const form = await run(founder, "ORG_CREATE", mutual ? {
    name: "Maintenance Mutual", charter: "Supply three materials to the founder for maintenance fuel.",
  } : { name: "Mesa Service", charter: "Supply public projects" });
  expect(form).toMatchObject({ ok: true, settled: true });
  const org_id = form.events!.find(e => e.event_type === "ORG_CREATE")!.payload!.org_id as string;
  const create = { org_id, display_name: "Works", profile };
  return { w, events, obs, offers, run, org_id, create };
}

async function assigned(mutual = false) {
  const t = await trial(mutual);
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

describe("Maintenance Mutual WATCH", () => {
  type Input = Parameters<typeof buildWatchLive>[0];
  const orgs = (input: Input) => buildWatchLive(input).organizations as WatchOrganizationSummary[];

  async function receipt(accept = true) {
    const { w, run, harvest, supply } = await assigned(true);
    expect(await run(operator, "HARVEST", { ...harvest, amount: 3 })).toMatchObject({ ok: true, settled: true });
    const envelope = { request_id: "private-supply", command: "COMMIT", arguments: {
      ...supply, operation: "SUPPLY", amount: 3, player_id: founder.player_id,
    } };
    let settled_supply: Input["settled_supply"];
    const result = await applyWorldCommand(w, operator, envelope, async event => {
      if (accept) settled_supply = structuredClone(event);
      return accept;
    });
    expect(result).toMatchObject({ ok: true, settled: accept });
    const input: Input = {
      world_id, service_version: w.service_version, handover_version: w.handover_version,
      cycle: w.cycle, sequence: w.sequence, rooms: w.rooms, players: [],
      events: result.events!.map(e => ({ ...e, cycle: w.cycle })),
      handles: { [operator.player_id]: "Cinder" },
      settlement_pending: !!w.unsettled.length, organizations: Object.values(w.organizations),
      mutual_delivery: result, settled_supply,
    };
    return { input, replay: () => applyWorldCommand(w, operator, envelope,
      async () => { throw Error("unexpected repeat charge"); }) };
  }

  it("reports only the exact settled delivery and keeps it stable on replay and window rollover", async () => {
    const { input, replay } = await receipt();
    const service = { cycle: input.cycle, sequence: input.sequence, units: 3 };
    input.organizations!.unshift({ name: "Old Club", org_id: "org.club", status: "ACTIVE" });
    const summaries = orgs(input);
    expect(summaries.map(s => s.service)).toEqual([undefined, service]);
    expect(summaries[1].offices).toEqual(orgs({ ...input, service_version: undefined })[1].offices);
    expect(JSON.stringify(buildWatchLive(input))).not.toMatch(
      /private-supply|player\.Quartz|player\.Cinder|holder_player_id|treasury|budgets|transfer_id|cost_paid|material_lots|sender_id/
    );
    const replayed = await replay();
    expect(orgs({ ...input, mutual_delivery: replayed })).toEqual(summaries);
    const later = JSON.parse(JSON.stringify(input)) as Input;
    later.cycle += 90;
    later.sequence += 200;
    later.events = [];
    expect(orgs(later)).toEqual(summaries);
  });

  it("ignores failed settlement and conflicting, malformed or unauthorized evidence", async () => {
    const { input: failed } = await receipt(false);
    expect(orgs(failed)[0].service).toBeUndefined();
    failed.settlement_pending = false;
    failed.settled_supply = failed.mutual_delivery!.events![1];
    expect(orgs(failed)[0].service).toBeUndefined();
    const { input } = await receipt();
    const changes: ((x: Input) => unknown)[] = [
      x => delete x.handover_version, x => delete x.service_version,
      x => x.world_id = "prod", x => x.settlement_pending = true,
      x => delete x.settled_supply, x => delete x.mutual_delivery,
      x => x.settled_supply!.payload!.amount = 2,
      x => x.settled_supply!.payload!.to_id = client.player_id,
      x => x.mutual_delivery!.request_id = "different",
      x => x.mutual_delivery!.provenance!.player_id = founder.player_id,
      x => x.mutual_delivery!.events![0].payload!.cost_paid = { compute: 0 },
      x => x.mutual_delivery!.events![1].payload!.visibility = "PRIVATE",
      x => x.mutual_delivery!.observation!.sequence++,
      x => x.mutual_delivery!.observation!.cycle++,
      x => x.mutual_delivery!.observation!.organizations![0].treasury!.storage = 3,
      x => x.organizations![0].creator_id = operator.player_id,
      x => x.organizations![0].status = "INACTIVE",
      x => x.organizations![0].charter = "different",
      x => x.organizations!.push(structuredClone(x.organizations![0])),
      x => Object.values(x.organizations![0].offices!)[0].holder_player_id = client.player_id,
      x => x.events.push(x.events[1]), x => x.events.reverse(), x => x.events[1].payload!.amount = 4,
    ];
    for (const change of changes) {
      const altered = JSON.parse(JSON.stringify(input)) as Input;
      change(altered);
      expect(orgs(altered).every(s => !s.service), String(change)).toBe(true);
    }
  });
});
