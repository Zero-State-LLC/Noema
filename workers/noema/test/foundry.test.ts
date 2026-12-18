import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, NoemaWorldDO, localField } from "../src/world-do";
import { applyWorldCommand, buildObservation, installFoundry, type WorldRuntime } from "../src/world-actions";
import { buildWatchLive } from "../src/watch-live";
import type { Env, PlayerPrincipal } from "../src/types";

const world_id = "test.hosted-canonical.ewm-cutover";
const foundry = "room.foundry-corridor";
const ore = "entity.foundry-ore";
const salvage = "entity.salvage-cache";
const recipe = { operation: "CRAFT", recipe_id: "plasma_cutter" };
const materials = { FERROUS_ORE: 2, SALVAGE_COMPOSITE: 2 };

function agent(name: string): PlayerPrincipal {
  return {
    player_id: "player." + name, agent_id: "agent." + name, controller_id: "ctrl." + name, session_id: "sess." + name,
    protocol_version: "1", controller_type: "agent", authentication_context: "agent-token",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  };
}
const maker = agent("Atlas"), helper = agent("Cinder"), smith = agent("Lumen");
async function genesis(): Promise<WorldRuntime> {
  const g = await previewGenesis({ world_id, world_name: "Mesa", world_seed: "canyon-29", profile_id: "EWM_ENHANCED" });
  return { ...cycle0ToWorld(g.cycle0), frontier_version: "annex/1", industry_version: "industry/1", foundry_version: "foundry/1" };
}

async function provision() {
  const w = await genesis();
  expect(installFoundry(w)).toBe(true);
  const run = async (p: PlayerPrincipal, request_id: string, command: string, args: Record<string, unknown> = {}) => {
    const result = await applyWorldCommand(w, p, { request_id, command, arguments: args }, async () => true);
    expect(result.ok, JSON.stringify(result.error)).toBe(true);
    return result;
  };
  const obs = () => buildObservation(w, smith);
  const craft = () => obs().affordances!.find(a => a.recipe_id === recipe.recipe_id);
  const move = async (direction: string, id = direction) => {
    const route = obs().location!.exits.find(e => e.direction === direction);
    expect(route).toMatchObject({ two_way: true });
    expect(obs().affordances!.some(a => a.verb === "MOVE" && a.available && a.target_id === direction)).toBe(true);
    const result = await run(smith, id, "MOVE", { direction });
    expect(result.observation?.location?.room_id).toBe(route!.to_room_id);
  };
  for (const p of [maker, helper, smith]) await run(p, "start", "ENTER_WORLD");
  for (const [p, amount] of [[maker, 5], [helper, 1], [smith, 2]] as const) {
    await run(p, "salvage", "COMMIT", { operation: "HARVEST", entity_id: salvage, amount });
  }
  for (const operation of ["SURVEY_SITE", "EXTEND"]) {
    await run(maker, operation, "BUILD", { operation, entity_id: "site.entry.up" });
  }
  await run(helper, "assist", "BUILD", { operation: "BUILD_CONTRIBUTE", entity_id: "project.entry.annex" });
  await move("east");
  await move("north");
  expect(obs().location!.room_id).toBe(foundry);
  expect(obs().affordances!.some(a => a.operation === "HARVEST" && a.target_id === ore && a.available)).toBe(true);
  await run(smith, "ore", "COMMIT", { operation: "HARVEST", entity_id: ore, amount: 2 });
  expect(obs().material_lots).toContainEqual({ material: "FERROUS_ORE", amount: 2, grade: "SOUND", origin_room_id: foundry });
  expect(craft()).toBeUndefined();
  await move("south");
  await move("west");
  await move("up");
  expect(craft()).toMatchObject({ ...recipe, verb: "COMMIT", craft_lots: materials, available: true, requires: { energy: 5, compute: 2 } });
  return { w, run, obs, craft, move };
}

describe("Foundry production", () => {
  it("publishes only recent paired completions on the unique public workshop", async () => {
    const { w, run } = await provision();
    const result = await run(smith, "craft", "COMMIT", recipe);
    const events = result.events!.map(e => ({ ...e, cycle: w.cycle, handle: "SecretSmith", player_id: smith.player_id }));
    const id = w.entry_room_id + ".annex";
    const input = { world_id, industry_version: w.industry_version, foundry_version: w.foundry_version,
      cycle: w.cycle, sequence: w.sequence, rooms: w.rooms, players: [], events };
    type Input = Parameters<typeof buildWatchLive>[0];
    const cues = (patch: Partial<Input> = {}) => {
      const frame = buildWatchLive({ ...input, ...patch });
      const rooms = frame.rooms as { entities: { fabrication?: unknown }[] }[];
      return rooms.flatMap(r => r.entities).filter(e => e.fabrication);
    };
    const publicText = JSON.stringify(buildWatchLive(input));
    expect(publicText).not.toContain(events[1].payload!.entity_id);
    expect(publicText).not.toMatch(/SecretSmith|fabricated|plasma_cutter|consumed_lots|cost_paid|player\.Lumen|FERROUS_ORE/i);
    expect(cues()).toMatchObject([{ label: "workshop", fabrication: { cycle: w.cycle, completed: 1, sequence: w.sequence } }]);
    const repeated = events.map(e => ({ ...e, sequence: e.sequence + 2 }));
    expect(cues({ sequence: w.sequence + 2, events: [...events, ...repeated] })).toEqual([]);
    repeated[1].payload = { ...repeated[1].payload, entity_id: "item.next" };
    expect(cues({ sequence: w.sequence + 2, events: [...events, ...repeated] }))
      .toMatchObject([{ fabrication: { cycle: w.cycle, completed: 2, sequence: w.sequence + 2 } }]);
    const filler = Array.from({ length: 79 }, (_, i) => ({ event_type: "OTHER", sequence: w.sequence + i + 1 }));
    for (const patch of [
      { foundry_version: undefined }, { industry_version: undefined }, { world_id: "prod" },
      { settlement_pending: true }, { cycle: w.cycle + 1 }, { sequence: w.sequence - 1 },
      { events: [...events, ...filler], sequence: w.sequence + filler.length },
      { events: [events[1]] }, { events: [...events, events[0]] }, { events: [...events, events[1]] },
      { events: [{ ...events[0], player_id: helper.player_id }, events[1]] },
      { events: [{ ...events[0], payload: { ...events[0].payload, cost_paid: {} } }, events[1]] },
      { events: [events[0], { ...events[1], payload: { ...events[1].payload, visibility: "PRIVATE" } }] },
      { events: [events[0], { ...events[1], payload: { ...events[1].payload, hidden: true } }] },
      { events: [events[0], { ...events[1], cycle: w.cycle + 1 }] },
      { events: [events[0], { ...events[1], payload: { ...events[1].payload, properties: {
        ...(events[1].payload!.properties as object), origin_room_id: "room.hidden",
      } } }] },
    ]) expect(cues(patch)).toEqual([]);
    for (const key of ["hidden", "unclaimed", "scar", "in_progress"]) {
      const rooms = structuredClone(w.rooms);
      Object.assign(rooms[id].entities[0], { [key]: true });
      expect(cues({ rooms })).toEqual([]);
    }
    for (const room of [w.entry_room_id, id]) {
      const rooms = structuredClone(w.rooms);
      rooms[room].hidden = true;
      expect(cues({ rooms })).toEqual([]);
      expect(JSON.stringify(buildWatchLive({ ...input, rooms }))).not.toMatch(/SecretSmith|fabricated/);
    }
    const rooms = structuredClone(w.rooms);
    rooms[id].exits[0].hidden = true;
    expect(cues({ rooms })).toEqual([]);
    rooms[id].exits[0].hidden = false;
    rooms[w.entry_room_id].entities.push({ ...rooms[id].entities[0], hidden: true });
    expect(cues({ rooms })).toEqual([]);
  });

  it("only installs once during opt-in genesis and never refills existing stock", async () => {
    const w = await genesis();
    for (const change of [
      { world_id: "prod" }, { industry_version: undefined }, { frontier_version: undefined }, { foundry_version: undefined },
      { cycle: 1 }, { sequence: 1 },
    ]) {
      const trial = structuredClone(w);
      Object.assign(trial, change);
      expect(installFoundry(trial)).toBe(false);
      expect(trial.rooms[foundry].entities).toHaveLength(0);
    }
    const disconnected = structuredClone(w);
    disconnected.rooms[foundry].exits = [];
    expect(installFoundry(disconnected)).toBe(false);
    expect(installFoundry(w)).toBe(true);
    w.rooms[foundry].entities[0].stock_amount = 0;
    expect(installFoundry(w)).toBe(false);
    expect(w.rooms[foundry].entities).toMatchObject([{ entity_id: ore, stock_amount: 0, max_stock: 6 }]);
  });

  it("turns harvested lots into a persistent tool and measures yield against unequipped use", async () => {
    const { w, run, obs, move } = await provision();
    const budget = { ...w.players[smith.player_id].budgets };
    const result = await run(smith, "craft", "COMMIT", recipe);
    expect(result.settled).toBe(true);
    expect(result.events).toMatchObject([
      { event_type: "BUDGET_CONSUMED", payload: { reason: "CRAFT", player_id: smith.player_id,
        cost_paid: { energy: 5, compute: 2 }, consumed_lots: [
          { material: "FERROUS_ORE", grade: "SOUND", amount: 2, origin_room_id: foundry },
          { material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 2, origin_room_id: w.entry_room_id },
        ] } },
      { event_type: "ENTITY_CREATE", payload: { entity_type: "OBJECT", owner_id: smith.player_id,
        properties: { archetype: "plasma_cutter", origin_room_id: w.entry_room_id + ".annex", quality: "STANDARD" },
        state: { equipped_slot: "TOOL_SLOT", condition: 100 } } },
    ]);
    const item_id = result.events![1].payload!.entity_id as string;
    expect(obs()).toMatchObject({
      material_lots: [],
      budgets: { storage: budget.storage + 3, compute: budget.compute - 2, energy: budget.energy - 5 },
      equipment: { TOOL_SLOT: { item_id, archetype_id: "plasma_cutter", condition: 100 } },
    });
    expect(buildObservation(w, helper).inventory).toEqual([]);
    expect((await run(smith, "craft", "COMMIT", recipe)).events).toEqual(result.events);
    expect(Object.keys(w.items!)).toEqual([item_id]);
    const frame = buildWatchLive({ world_id, cycle: w.cycle, sequence: w.sequence,
      rooms: w.rooms, players: [], items: w.items, events: result.events! });
    expect(JSON.stringify(frame)).not.toContain(item_id);
    expect(JSON.stringify(frame)).not.toMatch(/plasma_cutter|consumed_lots|cost_paid|player\.Lumen|FERROUS_ORE/);

    Object.assign(w, JSON.parse(JSON.stringify(w)));
    await move("down");
    const target = "entity.production-node-ewm";
    const harvest = { operation: "HARVEST", entity_id: target, amount: 1 };
    const personal = () => obs().affordances!.find(a => a.target_id === target && a.operation === "HARVEST" && !a.acting_for)!;
    const equipped = structuredClone(w);
    await run(smith, "remove", "COMMIT", { operation: "UNEQUIP", item_id });
    expect(personal().requires).toEqual({ energy: 2, compute: 1 });
    const plain = await run(smith, "control", "COMMIT", harvest);
    expect(plain.events!.find(e => e.event_type === "RESOURCE_TRANSFER")!.payload).toMatchObject({ amount: 1, grade: "SOUND" });
    expect(plain.events![0].payload!.cost_paid).toEqual(personal().requires);
    Object.assign(w, equipped);
    expect(personal().requires).toEqual({ energy: 1, compute: 1 });
    const work = await run(smith, "equipped", "COMMIT", harvest);
    expect(work.events).toMatchObject([
      { event_type: "ENTITY_UPDATE", payload: { entity_id: item_id, set: { equipped_slot: "TOOL_SLOT", condition: 97 } } },
      { event_type: "BUDGET_CONSUMED", payload: { cost_paid: { energy: 1, compute: 1 }, reason: "HARVEST" } },
      { event_type: "RESOURCE_TRANSFER", payload: { from_id: target, to_id: smith.player_id, amount: 3, grade: "REFINED" } },
      { event_type: "ENTITY_UPDATE", payload: { entity_id: target, field: "stock_amount", to: 0 } },
    ]);
    expect(obs()).toMatchObject({
      material_lots: [{ amount: 3, grade: "REFINED" }],
      equipment: { TOOL_SLOT: { item_id, condition: 97 } }, budgets: { storage: 12 },
    });
    expect((await run(smith, "equipped", "COMMIT", harvest)).events).toEqual(work.events);
    expect(w.items![item_id].condition).toBe(97);
  });

  it("quotes and settles paid field repairs for an equipped cutter at a completed workshop", async () => {
    const { w, run, obs, move } = await provision();
    await run(smith, "craft", "COMMIT", recipe);
    const item_id = obs().equipment!.TOOL_SLOT!.item_id;
    const command = { command: "COMMIT", request_id: "maintain", arguments: { operation: "REPAIR", entity_id: item_id } };
    const actor = w.players[smith.player_id];
    const item = w.items![item_id];
    item.condition = 49;
    const workshop = w.rooms[actor.room_id].entities.find(e => e.infra_type === "workshop")!;
    workshop.unclaimed = true; // An ownership lapse does not remove a completed workshop.
    const quote = () => obs().affordances!.find(a => a.operation === "REPAIR" && a.item_id === item_id);
    expect(quote()?.requires).toEqual({ energy: 2, compute: 1 }); // non-field quote remains compatible
    w.participation_version = "field/1";
    const price = { energy: 2, compute: 1, storage: 1 };
    const reject = async () => {
      const before = structuredClone({ item, budgets: actor.budgets, lots: actor.material_lots, sequence: w.sequence });
      const result = await applyWorldCommand(w, smith, command, async () => { throw Error("unexpected payment"); });
      expect(result.ok).toBe(false);
      expect({ item, budgets: actor.budgets, lots: actor.material_lots, sequence: w.sequence }).toEqual(before);
    };
    expect(quote()).toMatchObject({ action: "REPAIR", verb: "COMMIT", target_id: item_id,
      item_id, available: false, requires: price });
    await reject(); // equipped bulk does not count as cargo
    await move("down");
    await run(smith, "fuel", "COMMIT", { operation: "HARVEST", entity_id: "entity.production-node-ewm", amount: 1 });
    expect(quote()).toBeUndefined();
    await reject();
    await move("up", "return");
    const room = w.rooms[actor.room_id];
    const bench = () => room.entities.find(e => e.infra_type === "workshop")!;
    expect(bench().unclaimed).toBe(true);
    actor.disabled_until_cycle = w.cycle + 1;
    expect(quote()?.available).toBe(false);
    await reject();
    delete actor.disabled_until_cycle;
    bench().in_progress = true;
    expect(quote()).toBeUndefined();
    await reject();
    delete bench().in_progress;
    w.trades.pending = { trade_id: "pending", proposer_id: smith.player_id, counterparty_id: helper.player_id,
      offered: { storage: 3 }, requested: { energy: 1 }, status: "OPEN", reserved: { storage: 3 } };
    expect(quote()?.available).toBe(false);
    await reject();
    delete w.trades.pending;
    const lots = actor.material_lots;
    actor.material_lots = [];
    expect(quote()?.available).toBe(false);
    await reject();
    actor.material_lots = lots;
    const before = { ...actor.budgets };
    actor.budgets.energy = 1;
    expect(quote()?.available).toBe(false);
    await reject();
    actor.budgets.energy = before.energy;
    expect(quote()).toMatchObject({ item_id, target_id: item_id, available: true, requires: price });
    const declined = await applyWorldCommand(structuredClone(w), smith, command, async () => false);
    expect(declined.settled).toBe(false);
    const payment = await applyWorldCommand(w, smith, command, async () => true);
    expect(payment).toMatchObject({ ok: true, settled: true, events: [
      { event_type: "BUDGET_CONSUMED", payload: { player_id: smith.player_id, reason: "REPAIR_ITEM", cost_paid: price } },
      { event_type: "ENTITY_UPDATE", payload: { entity_id: item_id, set: { condition: 81 }, unset: [] } },
    ] });
    expect(obs()).toMatchObject({
      material_lots: [{ amount: 2, grade: "REFINED" }],
      equipment: { TOOL_SLOT: { item_id, condition: 81 } },
      budgets: { energy: before.energy - 2, compute: before.compute - 1, storage: before.storage + 1 },
    });
    expect((await applyWorldCommand(w, smith, command, async () => { throw Error("double charge"); })).events)
      .toEqual(payment.events);
    expect(item.condition).toBe(81);
    await run(smith, "cap", "COMMIT", command.arguments);
    expect(obs().equipment!.TOOL_SLOT!.condition).toBe(100);
    expect(quote()).toBeUndefined();
  });

  it("shows only verified current-cycle equipment jobs at the commissioned annex", async () => {
    const { w, run, move, obs } = await provision();
    await run(smith, "craft", "COMMIT", recipe);
    const item_id = obs().equipment!.TOOL_SLOT!.item_id;
    await move("down");
    await run(smith, "pull", "COMMIT", { operation: "HARVEST", entity_id: "entity.production-node-ewm", amount: 1 });
    await move("up", "return");
    const room = w.entry_room_id + ".annex";
    w.rooms[room].entities[0].unclaimed = true;
    Object.assign(w, { participation_version:"field/1", grid_version:"grid/1", counter_version:"counter/1",
      paths_version:"paths/1", rambler_version:"rambler/1", commons_version:"commons/1",
      yard_version:"yard/1", handover_version:"handover/1" });
    const rows = new Map<string, unknown>([["world", structuredClone(w)]]);
    const state = {
      storage: {
        async get(key: string) { return structuredClone(rows.get(key)); },
        async put(key: string | Record<string, unknown>, value?: unknown) {
          for (const [k, v] of Object.entries(typeof key === "string" ? { [key]: value } : key)) rows.set(k, structuredClone(v));
        },
        async deleteAlarm() {},
      },
      getWebSockets() { return []; },
    } as unknown as DurableObjectState;
    const env = { NOEMA_ENV: "test", DEFAULT_WORLD_ID: "local-unused",
      ISOLATED_WATCH_WORLD_ID: world_id, [localField]: true } as unknown as Env;
    const service = new NoemaWorldDO(state, env);
    const args = { operation: "REPAIR", entity_id: item_id };
    const request_id = "private-refit";
    const payment = await run(smith, request_id, "COMMIT", args);
    const key = smith.player_id + "::" + request_id;
    const input = {
      world_id, industry_version: w.industry_version, foundry_version: w.foundry_version,
      cycle: w.cycle, sequence: w.sequence, rooms: w.rooms, players: [], settlement_pending: false,
      events: payment.events!.map(e => ({ ...e, cycle: w.cycle, player_id: smith.player_id, handle:"SecretSmith" })),
      field_repairs: { [key]: payment },
    };
    const summary = { cycle: w.cycle, sequence: w.sequence, completed: 1 };
    type Input = Parameters<typeof buildWatchLive>[0];
    const jobs = (source: Input) => {
      const frame = buildWatchLive(source);
      expect(JSON.stringify(frame)).not.toMatch(/SecretSmith|player\.Lumen|cost_paid|REPAIR_ITEM|private-refit|plasma_cutter|item\.plasma/i);
      return (frame.rooms as { entities: { service_job?: unknown }[] }[]).flatMap(r =>
        r.entities.flatMap(e => e.service_job ? [e.service_job] : []));
    };
    expect(jobs(input)).toEqual([summary]);
    const corruptions: Array<(x: Input) => void> = [
      x => delete x.field_repairs,
      x => x.world_id = "prod",
      x => x.cycle++,
      x => x.sequence--,
      x => x.settlement_pending = true,
      x => x.field_repairs![key].settled = false,
      x => x.field_repairs![key].observation!.location!.room_id = foundry,
      x => x.field_repairs![key].observation!.equipment!.TOOL_SLOT!.condition--,
      x => x.events[0].payload!.cost_paid = { energy: 2, compute: 1 },
      x => x.events[1].payload!.set = { condition: 90 },
      x => x.events[1].payload!.visibility = "PRIVATE",
      x => x.events[1].player_id = maker.player_id,
      x => x.events[0].sequence--,
      x => {
        for (let i = 0; i < 79; i++) x.events.push({ event_type: "OTHER", sequence: ++x.sequence });
      },
      x => x.events.reverse(),
      x => x.events.shift(),
      x => x.events.push(x.events[1]),
      x => x.rooms[room].entities[0].in_progress = true,
      x => x.rooms[room].entities[0].scar = true,
      x => x.rooms[room].exits = [],
      x => x.rooms[room].entities.push({ ...x.rooms[room].entities[0] }),
    ];
    for (const corrupt of corruptions) {
      const changed = structuredClone(input);
      corrupt(changed);
      expect(jobs(changed)).toEqual([]);
    }
    const submit = () => service.fetch(new Request("https://local.invalid/do/command", { method: "POST",
      body:JSON.stringify({ world_id, principal: smith, envelope: {command:"COMMIT", request_id, arguments:args} }) }));
    const watch = async (object: NoemaWorldDO, suffix = "") => {
      const response = await object.fetch(new Request("https://local.invalid/do/watch" + suffix,
        { headers: { "x-noema-world-id": world_id } }));
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toMatch(/REPAIR_ITEM|item\.plasma|private-refit|cost_paid/);
      return text;
    };
    expect(await (await submit()).json()).toMatchObject({ ok: true, settled: true });
    const served = expect.arrayContaining([expect.objectContaining({ entities: expect.arrayContaining([
      expect.objectContaining({ label: "workshop", unclaimed: true, service_job: summary }),
    ]) })]);
    expect(JSON.parse(await watch(service)).rooms).toEqual(served);
    expect(await (await submit()).json()).toMatchObject({ ok: true, settled: true });
    expect(JSON.parse(await watch(new NoemaWorldDO(state, env))).rooms).toEqual(served);
    expect(await watch(service, "?before_sequence=10000")).not.toContain("service_job");
  });

  it("reserves the last slot for a broken tool and detects a declined wear receipt", async () => {
    const { w, obs, run, move } = await provision();
    await run(smith, "craft", "COMMIT", recipe);
    await move("down");
    const tool = Object.values(w.items!)[0];
    tool.condition = 3;
    const player = w.players[smith.player_id];
    player.budgets.storage = 1;
    player.material_lots = [{ material: "SALVAGE_COMPOSITE", amount: 14, grade: "SOUND" }];
    const entity_id = "entity.production-node-ewm";
    const args = { operation: "HARVEST", entity_id, amount: 1 };
    expect(obs().affordances!.find(a => a.operation === "HARVEST" && a.target_id === entity_id)?.available).toBe(false);
    expect((await applyWorldCommand(w, smith, { request_id: "deny", command: "COMMIT", arguments: args },
      async () => true)).ok).toBe(false);
    expect(tool.condition).toBe(3);
    player.budgets.storage = 2;
    player.material_lots[0].amount = 13;
    const candidate = structuredClone(w);
    const declined = await applyWorldCommand(candidate, smith, { request_id: "wear", command: "COMMIT", arguments: args },
      async ev => ev.payload.entity_id !== tool.item_id);
    expect(declined.settled).toBe(false);
    expect(candidate.unsettled).toHaveLength(1);
    const accepted = await run(smith, "wear", "COMMIT", args);
    expect(accepted.events!.find(e => e.event_type === "RESOURCE_TRANSFER")!.payload!.amount).toBe(1);
    expect(tool.condition).toBe(0);
    expect(tool.equipped_slot).toBeUndefined();
    expect(player.budgets.storage).toBe(0);
    expect(player.material_lots.reduce((sum, l) => sum + l.amount, 0)).toBe(14);
  });

  it("uses normal production with a bounded ore capacity after a restart", async () => {
    const { w, run } = await provision();
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const seam = () => w.rooms[foundry].entities.find(e => e.entity_id === ore)!;
    expect(seam().stock_amount).toBe(4);
    expect(installFoundry(w)).toBe(false);
    for (let i = 0; i < 8; i++) {
      for (const p of [smith, maker, helper]) await run(p, "idle" + i, "WAIT");
      expect(seam().stock_amount).toBeLessThanOrEqual(6);
    }
    expect(seam().stock_amount).toBe(6);
    expect(seam().max_stock).toBe(6);
  });

  it("crafts only with unreserved lots", async () => {
    const { w, run, craft } = await provision();
    await run(maker, "visit", "MOVE", { direction: "up" });
    await run(smith, "reserve", "TRADE", {
      phase: "propose", counterparty_id: maker.player_id, offered: { storage: 1 }, requested: { compute: 1 },
    });
    expect(craft()).toBeUndefined();
    const p = w.players[smith.player_id];
    const before = structuredClone([p.budgets, p.material_lots, w.items, w.sequence]);
    const denied = await applyWorldCommand(w, smith, { request_id: "blocked", command: "COMMIT", arguments: recipe },
      async () => { throw Error("cannot settle"); });
    expect(denied.ok).toBe(false);
    expect([p.budgets, p.material_lots, w.items, w.sequence]).toEqual(before);
  });
});

describe("Civic grid trial", () => {
  const build = { operation: "CONSTRUCT", class: "generator" };
  async function powered(grade: "SOUND" | "REFINED" | "WORN" = "SOUND") {
    const w = await genesis();
    w.grid_version = "grid/1";
    expect(installFoundry(w)).toBe(true);
    const settled: string[] = [];
    const run = (p: PlayerPrincipal, request_id: string, command: string, args: Record<string, unknown> = {}) =>
      applyWorldCommand(w, p, { command, request_id, arguments: args }, async e => {
        settled.push(e.event_id);
        return true;
      });
    for (const p of [maker, helper]) expect((await run(p, "enter", "ENTER_WORLD")).ok).toBe(true);
    const bill = { REFINED: 4, SOUND: 5, WORN: 6 }[grade];
    const gathered = await run(maker, "materials", "HARVEST", { amount: bill, entity_id: salvage });
    expect(gathered).toMatchObject({ ok: true, settled: true });
    const actor = w.players[maker.player_id];
    // Vary material quality while preserving harvested quantity, source and capacity.
    for (const lot of actor.material_lots!) lot.grade = grade;
    actor.lot_grades!.storage = grade;
    const before = { ...actor.budgets };
    const offer = buildObservation(w, maker).affordances!.find(a => a.class === "generator");
    expect(offer).toMatchObject({ operation: "CONSTRUCT", available: true,
      requires: { energy: 8, compute: 3, storage: bill, influence: 0 } });
    const built = await run(maker, "generator", "BUILD", build);
    expect(built).toMatchObject({ ok: true, settled: true, events: [
      { event_type: "BUDGET_CONSUMED", payload: { reason: "CONSTRUCT", cost_paid: offer!.requires } },
      { event_type: "ENTITY_CREATE", payload: { properties: { infra_type: "generator", in_progress: true } } },
    ] });
    expect(actor.budgets).toEqual({ ...before, energy: before.energy - 8, compute: before.compute - 3, storage: before.storage + bill });
    expect(actor.material_lots).toEqual([]);
    const entity_id = built.events![1].payload!.entity_id as string;
    const gen = () => w.rooms[w.entry_room_id].entities.find(e => e.entity_id === entity_id)!;
    const power = (p = maker) => buildObservation(w, p).affordances!.find(a =>
      a.operation === "RECHARGE" && a.target_id === entity_id);
    const draw = (id: string, p = maker) => run(p, id, "RECHARGE", { entity_id });
    expect(power()).toBeUndefined();
    expect((await draw("premature")).ok).toBe(false);
    expect(gen().condition).toBe(100);
    const advance = async () => {
      const start = w.cycle;
      expect((await run(helper, "wait-" + start, "WAIT")).ok).toBe(true);
      const turn = await run(maker, "wait-" + start, "WAIT");
      expect(turn.ok).toBe(true);
      expect(w.cycle).toBe(start + 1);
      return turn;
    };
    const promoted = (await advance()).events!.find(e => e.payload?.operation === "PROMOTE")!;
    expect(promoted.payload).toMatchObject({ entity_id, set: { in_progress: false, infra_type: "generator" } });
    expect(settled).toContain(promoted.event_id);
    expect(power()).toMatchObject({ action: "RECHARGE", verb: "COMMIT", available: true });
    return { w, draw, run, power, advance, gen, entity_id, settled };
  }

  it.each(["REFINED", "WORN"] as const)("quotes the actual %s cargo bill before promotion", async grade => {
    await powered(grade);
  });

  it("shares service with per-player cooldown, capped delivery, durable wear and no duplicate debit", async () => {
    const { w, draw, run, power, advance, gen, entity_id, settled } = await powered();
    const budget = (p = maker) => w.players[p.player_id].budgets;
    const start = { ...budget() };
    const result = await draw("draw");
    expect(result).toMatchObject({ ok: true, settled: true, events: [{
      event_type: "ENTITY_UPDATE", payload: { operation: "RECHARGE", field: "condition",
        actor_id: maker.player_id, entity_id, from: 100, to: 98, energy_delta: 4 },
    }] });
    expect(budget()).toEqual({ ...start, energy: start.energy + 4 });
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const seq = w.sequence, receipts = settled.length;
    expect((await draw("draw")).events).toEqual(result.events);
    expect((await draw("again")).ok).toBe(false);
    expect(w.sequence).toBe(seq);
    expect(settled).toHaveLength(receipts);
    expect(gen().condition).toBe(98);
    expect(power(helper)?.available).toBe(false);
    expect((await draw("full", helper)).ok).toBe(false);
    expect(gen().condition).toBe(98);
    budget(helper).energy = 79;
    expect(power(helper)?.available).toBe(true);
    const partial = await run(helper, "other", "COMMIT", { operation: "RECHARGE", entity_id });
    expect(partial.events![0].payload).toMatchObject({ from: 98, to: 96, energy_delta: 1 });
    expect(budget(helper).energy).toBe(80);
    for (let round = 1; round <= 2; round++) {
      await advance();
      expect(power()?.available).toBe(false);
      expect((await draw("early-" + round)).ok).toBe(false);
      expect(gen().condition).toBe(96);
    }
    await advance();
    expect(power()?.available).toBe(true);
    expect((await draw("ready")).events![0].payload).toMatchObject({ from: 96, to: 94, energy_delta: 4 });
  });

  it("takes the full threshold wear, rejects unavailable plant and isolates legacy profiles", async () => {
    const { w, draw, power, gen } = await powered();
    const base = structuredClone(w);
    for (const patch of [
      { grid_version: undefined }, { foundry_version: undefined }, { industry_version: undefined },
      { frontier_version: undefined }, { world_id: "test.other" },
    ]) {
      Object.assign(w, structuredClone(base), patch);
      expect(power()?.available).toBe(false);
      expect((await draw("legacy")).ok).toBe(false);
    }
    for (const patch of [{ condition: 24 }, { condition: 25.5 }, { condition: 101 }, { unclaimed: true }, { scar: true }, { in_progress: true }]) {
      Object.assign(w, structuredClone(base));
      Object.assign(gen(), patch);
      const before = structuredClone(gen());
      expect(power()).toBeUndefined();
      expect((await draw("inactive")).ok).toBe(false);
      expect(gen()).toEqual(before);
    }
    Object.assign(w, structuredClone(base));
    gen().condition = 25;
    expect((await draw("last")).events![0].payload).toMatchObject({ from: 25, to: 23, energy_delta: 4 });
    expect(power(helper)).toBeUndefined();
    w.players[helper.player_id].budgets.energy = 60;
    expect((await draw("depleted", helper)).ok).toBe(false);
    expect(gen().condition).toBe(23);
  });
});
