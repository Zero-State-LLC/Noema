import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, NoemaWorldDO } from "../src/world-do";
import { applyWorldCommand, buildObservation, type WorldRuntime } from "../src/world-actions";
import type { CommandEnvelope, Env, PlayerPrincipal } from "../src/types";

const isolated = "test.hosted-canonical.ewm-cutover";

function resident(name: string): PlayerPrincipal {
  return {
    player_id: "player." + name,
    agent_id: "agent." + name,
    controller_id: "ctrl." + name,
    session_id: "sess." + name,
    controller_type: "agent",
    authentication_context: "agent-token",
    protocol_version: "1",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  };
}

const maker = resident("quartz");
const partner = resident("mica");

async function trial() {
  const g = await previewGenesis({
    world_id: isolated, world_name: "Mesa", world_seed: "foundry-1", profile_id: "EWM_ENHANCED",
  });
  expect(g.ordinary_world_valid).toBe(true);
  const w = { ...cycle0ToWorld(g.cycle0), frontier_version: "annex/1" as const };
  const settlements: string[] = [];
  const run = (p: PlayerPrincipal, request_id: string, command: string, args: Record<string, unknown> = {}) =>
    applyWorldCommand(w, p, { request_id, command, arguments: args }, async event => {
      settlements.push(event.event_id);
      return true;
    });
  for (const p of [maker, partner]) {
    expect(await run(p, "enter", "ENTER_WORLD")).toMatchObject({ ok: true });
  }
  return { w, run, settlements };
}

type Trial = Awaited<ReturnType<typeof trial>>;

function offers(w: WorldRuntime, p: PlayerPrincipal, op: string) {
  return (buildObservation(w, p).affordances ?? []).filter(a => a.verb === "BUILD" && a.operation === op);
}

function snapshot({ w, settlements }: Trial) {
  // Presence may refresh during a rejected command. Inventory, map and paid work must stay intact.
  return structuredClone({
    sequence: w.sequence, rooms: w.rooms, annex: w.annex, trades: w.trades, settlements,
    players: Object.values(w.players).filter(p => p.entered).map(({ room_id, budgets, material_lots, lot_grades, lot_origins }) =>
      ({ room_id, budgets, material_lots, lot_grades, lot_origins })),
  });
}

async function rejected(t: Trial, p: PlayerPrincipal, operation: string, entity_id: string) {
  const before = snapshot(t);
  const result = await t.run(p, "deny-" + operation + "-" + entity_id, "BUILD", { operation, entity_id });
  expect(result.ok).toBe(false);
  expect(snapshot(t)).toEqual(before);
}

async function gather(t: Trial, p: PlayerPrincipal, amount: number) {
  const node = buildObservation(t.w, p).location!.entities.find(
    e => e.harvestable && e.stock_resource === "materials" && (e.stock_amount ?? 0) >= amount,
  )!;
  expect(await t.run(p, "gather", "HARVEST", { entity_id: node.entity_id, amount })).toMatchObject({
    ok: true, settled: true,
  });
}

function site(w: WorldRuntime) {
  const surveys = offers(w, maker, "SURVEY_SITE");
  expect(surveys).toHaveLength(1);
  expect(surveys[0]).toMatchObject({ available: true, requires: { energy: 1, compute: 1 } });
  expect(surveys[0].target_id).toBeTruthy();
  return surveys[0].target_id!;
}

async function survey(t: Trial, entity_id: string) {
  const { w, run } = t;
  const before = { ...w.players[maker.player_id].budgets };
  expect(await run(maker, "survey", "BUILD", { operation: "SURVEY_SITE", entity_id })).toMatchObject({
    ok: true, settled: true,
  });
  expect(w.players[maker.player_id].budgets).toEqual({
    ...before, energy: before.energy - 1, compute: before.compute - 1,
  });
}

async function started() {
  const t = await trial();
  const { w, run } = t;
  const origin = w.rooms[w.entry_room_id];
  const count = Object.keys(w.rooms).length;
  const entity_id = site(w);
  await gather(t, maker, 6); // Even a funded builder cannot commission their own work.
  await gather(t, partner, 1);
  await survey(t, entity_id);
  expect(offers(w, maker, "EXTEND")).toMatchObject([{
    available: true, target_id: entity_id, requires: { energy: 6, compute: 3, storage: 5 },
  }]);
  const before = { ...w.players[maker.player_id].budgets };
  const args = { operation: "EXTEND", entity_id };
  const built = await run(maker, "build", "BUILD", args);
  expect(built).toMatchObject({ ok: true, settled: true });
  expect(w.players[maker.player_id].budgets).toEqual({
    ...before, energy: before.energy - 6, compute: before.compute - 3, storage: before.storage + 5,
  });
  expect(w.players[maker.player_id].material_lots?.reduce((n, lot) => n + lot.amount, 0)).toBe(1);
  expect(Object.keys(w.rooms)).toHaveLength(count);
  expect(origin.exits.some(e => e.direction === "up")).toBe(false);
  const gantry = origin.entities.find(e => e.label === "annex gantry")!;
  expect(gantry).toMatchObject({ in_progress: true });
  const after = snapshot(t);
  expect((await run(maker, "build", "BUILD", args)).events).toEqual(built.events);
  expect(snapshot(t)).toEqual(after);
  return { t, count, origin, id: gantry.entity_id };
}

describe("Isolated Workshop Annex", () => {
  it("requires explicit experiment version and isolated world even with a known site", async () => {
    const t = await trial();
    const entity_id = site(t.w);
    Reflect.deleteProperty(t.w, "frontier_version");
    expect(offers(t.w, maker, "SURVEY_SITE")).toEqual([]);
    await rejected(t, maker, "SURVEY_SITE", entity_id);
    t.w.frontier_version = "annex/1";
    for (const world of ["test.hosted-canonical.other", "world.perihelion-reach-3"]) {
      t.w.world_id = world; // Local in-memory negative only.
      expect(offers(t.w, maker, "SURVEY_SITE")).toEqual([]);
      await rejected(t, maker, "SURVEY_SITE", entity_id);
    }
  });

  it("rejects missing admission, submission scope and fabricated sites", async () => {
    const t = await trial();
    const entity_id = site(t.w);
    await rejected(t, resident("unentered"), "SURVEY_SITE", entity_id);
    await rejected(t, { ...maker, scopes: ["noema.world.observe"] }, "SURVEY_SITE", entity_id);
    await rejected(t, { ...maker, controller_type: "human" }, "SURVEY_SITE", entity_id);
    await rejected(t, maker, "SURVEY_SITE", "site.forged");
    expect(offers(t.w, maker, "EXTEND").filter(a => a.available)).toEqual([]);
  });

  it("requires an affordable matching survey by the same resident", async () => {
    const t = await trial();
    const entity_id = site(t.w);
    await gather(t, partner, 5);
    await rejected(t, partner, "EXTEND", entity_id);
    await survey(t, entity_id);
    await rejected(t, maker, "EXTEND", entity_id);
    await rejected(t, partner, "EXTEND", entity_id);
  });

  it("binds a funded build to the surveyed site and the current location", async () => {
    const t = await trial();
    const entity_id = site(t.w);
    await gather(t, maker, 5);
    await survey(t, entity_id);
    await rejected(t, maker, "EXTEND", "site.forged");
    const direction = buildObservation(t.w, maker).location!.exits[0].direction;
    expect((await t.run(maker, "leave-site", "MOVE", { direction })).ok).toBe(true);
    expect(offers(t.w, maker, "SURVEY_SITE")).toEqual([]);
    await rejected(t, maker, "EXTEND", entity_id);
  });

  it("leaves an unfinished site closed across a cycle and rejects self-completion", async () => {
    const { t, id, count } = await started();
    await rejected(t, maker, "BUILD_CONTRIBUTE", id);
    await rejected(t, partner, "COMMISSION", id);
    const cycle = t.w.cycle;
    for (const p of [maker, partner]) expect((await t.run(p, "wait", "WAIT")).ok).toBe(true);
    expect(t.w.cycle).toBeGreaterThan(cycle);
    expect(t.w.rooms[t.w.entry_room_id].entities.find(e => e.entity_id === id)?.in_progress).toBe(true);
    expect(Object.keys(t.w.rooms)).toHaveLength(count);
    expect((await t.run(partner, "early", "MOVE", { direction: "up" })).ok).toBe(false);
  });

  it("rechecks exit occupancy before charging the final contributor", async () => {
    const { t, origin, id } = await started();
    origin.exits.push({ direction: "up", to_room_id: origin.exits[0].to_room_id });
    await rejected(t, partner, "BUILD_CONTRIBUTE", id);
  });

  it("enforces the room limit at commission after a concurrent expansion", async () => {
    const { t, id } = await started();
    for (let n = Object.keys(t.w.rooms).length; n < 32; n++) {
      const room_id = "room.test-" + n;
      t.w.rooms[room_id] = { room_id, name: "District " + n, description: "Lab", exits: [], entities: [] };
    }
    await rejected(t, partner, "BUILD_CONTRIBUTE", id);
  });

  it("respects existing reservations while extending and commissioning", async () => {
    const t = await trial();
    const entity_id = site(t.w);
    await gather(t, maker, 5);
    await survey(t, entity_id);
    const reserve = (counterparty_id: string) => ({
      phase: "propose", counterparty_id, offered: { storage: 1 }, requested: { energy: 1 },
    });
    expect((await t.run(maker, "reserve", "TRADE", reserve(partner.player_id))).ok).toBe(true);
    expect(offers(t.w, maker, "EXTEND").filter(a => a.available)).toHaveLength(0);
    await rejected(t, maker, "EXTEND", entity_id);

    const { t: live, id } = await started();
    expect((await live.run(partner, "reserve", "TRADE", reserve(maker.player_id))).ok).toBe(true);
    expect(offers(live.w, partner, "BUILD_CONTRIBUTE").filter(a => a.available)).toHaveLength(0);
    await rejected(live, partner, "BUILD_CONTRIBUTE", id);
  });

  it("checks explicit world scope and current submission permission before commissioning", async () => {
    const { t, id } = await started();
    for (const p of [{ ...partner, scopes: ["noema.world.observe"] }, { ...partner, world_id: "test.other" }]) {
      await rejected(t, p, "BUILD_CONTRIBUTE", id);
      expect(offers(t.w, p, "BUILD_CONTRIBUTE").filter(a => a.target_id === id)).toHaveLength(0);
    }
  });

  it("will not replace an existing room or claim an existing workshop identity", async () => {
    const { t, id, origin } = await started();
    const annex = origin.room_id + ".annex";
    t.w.rooms[annex] = { room_id: annex, name: "Occupied", description: "Existing site.", exits: [], entities: [] };
    await rejected(t, partner, "BUILD_CONTRIBUTE", id);
    delete t.w.rooms[annex];
    origin.entities.push({ entity_id: "infra.entry.annex.workshop", entity_type: "INFRASTRUCTURE",
      label: "Existing workshop", infra_type: "workshop", condition: 100 });
    await rejected(t, partner, "BUILD_CONTRIBUTE", id);
  });

  it.each(["ENTITY_UPDATE", "ROOM_COMMISSIONED"])("withholds settlement credit if %s is unacknowledged", async failed => {
    const { t, id } = await started();
    const envelope = { request_id: "partial", command: "BUILD",
      arguments: { operation: "BUILD_CONTRIBUTE", entity_id: id } };
    const result = await applyWorldCommand(t.w, partner, envelope, async event => event.event_type !== failed);
    expect(result.settled).not.toBe(true);
    expect(t.w.unsettled.some(e => e.event_type === failed)).toBe(true);
    const after = snapshot(t);
    const replay = await applyWorldCommand(t.w, partner, envelope, async () => true);
    expect(replay.settled).not.toBe(true);
    expect(snapshot(t)).toEqual(after);
  });

  it("rejects caller-specified geometry and does not accept a hidden gantry", async () => {
    const t = await trial();
    const entity_id = site(t.w);
    for (const overrides of [{ direction: "down" }, { room_id: "room.archive" }, { acting_for: "org.annex" }]) {
      const before = snapshot(t);
      const result = await t.run(maker, "override-" + Object.keys(overrides)[0], "BUILD", {
        operation: "SURVEY_SITE", entity_id, ...overrides,
      });
      expect(result.ok).toBe(false);
      expect(snapshot(t)).toEqual(before);
    }
    const { t: live, id, origin } = await started();
    origin.entities.find(e => e.entity_id === id)!.hidden = true;
    expect(offers(live.w, partner, "BUILD_CONTRIBUTE").filter(a => a.target_id === id)).toHaveLength(0);
    await rejected(live, partner, "BUILD_CONTRIBUTE", id);
  });

  it("resumes construction from a serialized project and refuses new expansion after opening", async () => {
    const { t, id, count } = await started();
    const restored: WorldRuntime = JSON.parse(JSON.stringify(t.w));
    const principal = { ...partner, world_id: isolated };
    const action = { request_id: "complete-restored", command: "BUILD",
      arguments: { operation: "BUILD_CONTRIBUTE", entity_id: id } };
    expect(offers(restored, principal, "BUILD_CONTRIBUTE").some(a => a.target_id === id && a.available)).toBe(true);
    const result = await applyWorldCommand(restored, principal, action, async () => true);
    expect(result).toMatchObject({ ok: true, settled: true });
    expect(restored.annex).toMatchObject({ phase: "open", surveyor_id: maker.player_id });
    expect(Object.keys(restored.rooms)).toHaveLength(count + 1);
    expect(offers(restored, maker, "SURVEY_SITE")).toEqual([]);
    expect(offers(restored, maker, "EXTEND")).toEqual([]);
    const reopened = await applyWorldCommand(restored, maker, {
      request_id: "resurvey", command: "BUILD", arguments: { operation: "SURVEY_SITE", entity_id: "site.entry.up" },
    }, async () => true);
    expect(reopened.ok).toBe(false);
    expect(restored.sequence).toBe(result.observation!.sequence);
  });

  it("releases an abandoned survey after exactly three cycles and requires a fresh survey", async () => {
    const t = await trial();
    const { w, run } = t;
    const entity_id = site(w);
    await gather(t, maker, 5);
    await survey(t, entity_id);
    const start = w.cycle;
    for (let round = 0; round < 3; round++) {
      expect(w.cycle).toBe(start + round);
      expect(offers(w, partner, "SURVEY_SITE")).toEqual([]);
      expect(offers(w, maker, "EXTEND")).toMatchObject([{ target_id: entity_id }]);
      for (const p of [maker, partner]) {
        expect((await run(p, "wait-" + round, "WAIT")).ok).toBe(true);
      }
    }
    expect(w.cycle).toBe(start + 3);
    expect(offers(w, maker, "EXTEND")).toEqual([]);
    expect(offers(w, partner, "SURVEY_SITE")).toMatchObject([{ target_id: entity_id, available: true }]);
    await rejected(t, maker, "EXTEND", entity_id);
    const reassign = await run(partner, "resurvey", "BUILD", { operation: "SURVEY_SITE", entity_id });
    expect(reassign).toMatchObject({ ok: true, settled: true });
    expect(w.annex).toMatchObject({ phase: "surveyed", surveyor_id: partner.player_id });
    expect(offers(w, maker, "EXTEND")).toEqual([]);
    expect(offers(w, partner, "EXTEND")).toMatchObject([{ target_id: entity_id }]);
  });

  it("charges a separate collaborator once and opens a traversable workshop after restart", async () => {
    const { t, origin, count, id } = await started();
    const { w, run } = t;
    expect(offers(w, partner, "BUILD_CONTRIBUTE")).toContainEqual(
      expect.objectContaining({ target_id: id, available: true }),
    );
    const before = { ...w.players[partner.player_id].budgets };
    const args = { operation: "BUILD_CONTRIBUTE", entity_id: id };
    const completed = await run(partner, "assist", "BUILD", args);
    expect(completed).toMatchObject({ ok: true, settled: true });
    expect(completed.events?.filter(e => e.event_type === "ROOM_COMMISSIONED")).toHaveLength(1);
    expect(w.players[partner.player_id].budgets).toEqual({
      ...before, energy: before.energy - 2, compute: before.compute - 1, storage: before.storage + 1,
    });
    expect(w.players[partner.player_id].material_lots).toEqual([]);
    const after = snapshot(t);
    expect((await run(partner, "assist", "BUILD", args)).events).toEqual(completed.events);
    expect(snapshot(t)).toEqual(after);
    await rejected(t, partner, "BUILD_CONTRIBUTE", id);
    expect(Object.keys(w.rooms)).toHaveLength(count + 1);
    const up = origin.exits.filter(e => e.direction === "up");
    expect(up).toHaveLength(1);
    const dest = up[0].to_room_id;
    expect(w.rooms[dest].name).toBe("Workshop Annex");
    expect(w.rooms[dest].entities.some(e => e.infra_type === "workshop" && !e.in_progress)).toBe(true);
    const restored: WorldRuntime = JSON.parse(JSON.stringify(w));
    const visitor = resident("nova");
    const settle = async () => true;
    const quotedStorage = () => offers(restored, visitor, "CONSTRUCT")
      .find(a => a.class === "production_node" && !a.acting_for)?.requires?.storage;
    expect((await applyWorldCommand(restored, visitor, { command: "ENTER_WORLD", request_id: "join" }, settle)).ok).toBe(true);
    const exchangeQuote = quotedStorage();
    expect(exchangeQuote).toBe(4);
    for (const [direction, to_room_id] of [["up", dest], ["down", w.entry_room_id]]) {
      const here = buildObservation(restored, visitor);
      expect(here.location?.exits).toContainEqual(expect.objectContaining({ direction, to_room_id }));
      const move = await applyWorldCommand(restored, visitor, { request_id: direction, command: "MOVE", arguments: { direction } }, settle);
      expect(move).toMatchObject({ ok: true, settled: true, observation: { location: { room_id: to_room_id } } });
      expect(quotedStorage()).toBe(direction === "up" ? 3 : exchangeQuote);
    }
  });
});

async function industryTrial() {
  const { t, id } = await started();
  const { run } = t;
  const w: WorldRuntime = t.w;
  Object.assign(w, { industry_version: "industry/1" });
  expect((await run(partner, "assist", "BUILD", { operation: "BUILD_CONTRIBUTE", entity_id: id })).ok).toBe(true);
  expect((await run(partner, "parts", "HARVEST", { entity_id: "entity.production-node-ewm", amount: 3 })).ok).toBe(true);
  expect((await run(partner, "up", "MOVE", { direction: "up" })).ok).toBe(true);
  expect((await run(partner, "construct", "BUILD", { operation: "CONSTRUCT", class: "production_node" })).ok).toBe(true);
  const annex = () => w.rooms[w.entry_room_id + ".annex"];
  const unit = () => annex().entities.find(e => e.infra_type === "production_node")!;
  const parent = () => w.rooms[w.entry_room_id];
  const materials = () => parent().entities.filter(e => e.stock_resource === "materials");
  async function tick() {
    const cycle = w.cycle;
    await run(maker, "wait-" + cycle, "WAIT");
    const result = await run(partner, "wait-" + cycle, "WAIT");
    expect(w.cycle).toBe(cycle + 1);
    const updates = result.events!.filter(e => e.event_type === "ENTITY_UPDATE").map(e => e.payload!);
    const bonus = updates.filter(e => e.operation === "PRODUCTION" && e.industry_bonus);
    const wear = updates.filter(e => e.operation === "INDUSTRY_WEAR");
    return { bonus, wear, result };
  }
  expect(unit().in_progress).toBe(true);
  expect(await tick()).toMatchObject({ bonus: [], wear: [] });
  expect(unit().in_progress).toBeFalsy();
  return { w, run, tick, unit, annex, parent, materials };
}

describe("Industry trial", () => {
  it("delivers bounded extra stock over the matched baseline, charges wear once and allows normal repair", async () => {
    const { w, tick, run, unit, materials } = await industryTrial();
    const reference: WorldRuntime = JSON.parse(JSON.stringify(w));
    Reflect.deleteProperty(reference, "industry_version");
    for (const p of [maker, partner]) {
      const r = await applyWorldCommand(reference, p, { request_id: "control", command: "WAIT" }, async () => true);
      expect(r.events!.some(e => e.payload?.industry_bonus || e.payload?.operation === "INDUSTRY_WEAR")).toBe(false);
    }
    const before = reference.rooms[reference.entry_room_id].entities.filter(e => e.stock_resource === "materials");
    const total = (rows: typeof before) => rows.reduce((n, e) => n + e.stock_amount!, 0);
    const { bonus, wear, result } = await tick();
    expect(total(materials()) - total(before)).toBeCloseTo(2);
    expect(bonus).toMatchObject([{ producer_id: unit().entity_id, industry_bonus: 2, entity_id: "entity.production-node-ewm" }]);
    expect(wear).toMatchObject([{ entity_id: unit().entity_id, field: "condition", from: 100, to: 95, cycle: w.cycle, delivered: 2 }]);
    expect(unit().condition).toBe(95);
    expect((await run(partner, "wait-1", "WAIT")).events).toEqual(result.events);
    expect(unit().condition).toBe(95);
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    expect((await run(partner, "service", "COMMIT", { operation: "REPAIR", entity_id: unit().entity_id })).ok).toBe(true);
    expect(unit().condition).toBe(100);
  });

  it("shares a single quality budget, charges no idle wear, clips at stock caps and stops below 25", async () => {
    const { tick, unit, materials } = await industryTrial();
    for (const e of materials()) { e.stock_amount = e.max_stock; e.regen_rate = 1; }
    expect(await tick()).toMatchObject({ bonus: [], wear: [] });
    expect(unit().condition).toBe(100);
    for (const e of materials()) { e.stock_amount = 198.5; e.max_stock = 900; e.regen_rate = 1; }
    const clipped = await tick();
    expect(materials().every(e => e.stock_amount === 200)).toBe(true);
    expect(clipped.bonus.map(e => e.industry_bonus)).toEqual([0.5, 0.5]);
    expect(clipped.wear).toMatchObject([{ delivered: 1, from: 100, to: 95 }]);
    for (const [condition, expected] of [[75, 2], [74, 1], [25, 1], [24, 0]]) {
      unit().condition = condition;
      for (const e of materials()) { e.stock_amount = 0; e.max_stock = 8; }
      const { bonus, wear } = await tick();
      expect(bonus.reduce((n, e) => n + Number(e.industry_bonus), 0)).toBe(expected);
      expect(wear).toHaveLength(expected ? 1 : 0);
      expect(unit().condition).toBe(condition - (expected ? 5 : 0));
    }
  });

  it("fails closed for damaged topology, forged infrastructure, disabled producers and unrelated worlds", async () => {
    const { w, tick, unit, annex, parent } = await industryTrial();
    const original = JSON.stringify(w);
    const invalid = [
      () => { w.world_id = "world.other"; },
      () => { delete w.frontier_version; },
      () => { w.annex!.phase = "building"; },
      () => { w.annex!.industry_cycle = w.cycle + 1; },
      () => { parent().entities.find(e => e.entity_id === "project.entry.annex")!.contributors = []; },
      () => { parent().entities.push({ ...unit() }); },
      () => { annex().exits[0].direction = "DOWN"; },
      () => { w.annex!.parent_room_id = "room.archive"; },
      () => { parent().exits = parent().exits.filter(e => e.direction !== "up"); },
      () => { annex().exits[0].to_room_id = "room.archive"; },
      () => { annex().exits[0].hidden = true; },
      () => { annex().exits.push({ ...annex().exits[0] }); },
      () => { annex().hidden = true; },
      () => { annex().entities.push({ ...unit(), entity_id: "other" }); },
      () => { unit().in_progress = true; },
      () => { unit().hidden = true; },
      () => { unit().unclaimed = true; },
      () => { unit().scar = true; },
      () => { unit().condition = 101; },
      () => { parent().entities.push({ ...unit(), entity_id: "broken", infra_type: "generator", condition: 5 }); },
    ];
    for (const change of invalid) {
      Object.assign(w, JSON.parse(original));
      change();
      const { bonus, wear } = await tick();
      expect({ bonus, wear }, String(change)).toEqual({ bonus: [], wear: [] });
    }
  });
});

describe("Industry RESTORE price", () => {
  it.each([
    ["SOUND", 3],
    ["WORN", 4],
    ["REFINED", 2],
  ] as const)("quotes and charges the same workshop-adjusted %s cargo", async (grade, units) => {
    const { w, run, unit, tick } = await industryTrial();
    for (let i = 0; i < 12; i++) await tick();
    expect(unit().unclaimed).toBe(true);
    const player = w.players[partner.player_id];
    const args = { operation: "RESTORE", entity_id: unit().entity_id };
    const quote = () => offers(w, partner, "RESTORE").find(a => a.target_id === args.entity_id)!;
    const stock = (amount: number) => {
      player.budgets.storage = 16 - amount;
      player.material_lots = [{ material: "SALVAGE_COMPOSITE", grade, amount }];
      player.lot_grades = { storage: grade };
    };
    stock(units - 1);
    expect(quote()).toMatchObject({ available: false, requires: { storage: units } });
    expect((await run(partner, "short", "BUILD", args)).ok).toBe(false);
    expect(player.material_lots?.[0].amount).toBe(units - 1);
    expect(unit().unclaimed).toBe(true);

    stock(units);
    const offer = quote();
    expect(offer).toMatchObject({ available: true, requires: { storage: units } });
    const result = await run(partner, "restore", "BUILD", args);
    expect(result).toMatchObject({ ok: true, settled: true });
    expect(result.events!.find(e => e.payload?.reason === "RESTORE")!.payload!.cost_paid).toEqual(offer.requires);
    expect(player.budgets.storage).toBe(16);
    expect(player.material_lots).toEqual([]);
    expect(player.lot_grades?.storage).toBeUndefined();
    expect(unit().unclaimed).toBeFalsy();
    expect(unit().last_steward_cycle).toBe(w.cycle);
    expect(quote()).toBeUndefined();
  });

  it("leaves ordinary RESTORE behavior outside the isolated experiment intact", async () => {
    for (const patch of [{ industry_version: undefined }, { frontier_version: undefined }, { world_id: "world.other" }]) {
      const { w, run, unit } = await industryTrial();
      Object.assign(w, patch);
      unit().unclaimed = true;
      const player = w.players[partner.player_id];
      player.budgets.storage = 11;
      player.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "WORN", amount: 5 }];
      player.lot_grades = { storage: "WORN" };
      const args = { operation: "RESTORE", entity_id: unit().entity_id };
      // Legacy display discounts the workshop, but the executor charges the full grade-adjusted cost.
      expect(offers(w, partner, "RESTORE").find(a => a.target_id === args.entity_id)?.requires?.storage).toBe(3);
      const result = await run(partner, "legacy", "BUILD", args);
      expect(result.ok).toBe(true);
      expect(result.events!.find(e => e.payload?.reason === "RESTORE")!.payload!.cost_paid).toMatchObject({ storage: 5 });
      expect(player.budgets.storage).toBe(16);
    }
  });
});

describe("Industry stewardship", () => {
  it("rejects stale repairs without spending until the owner restores the abandoned node", async () => {
    const { w, run, unit, tick } = await industryTrial();
    const entity_id = unit().entity_id;
    const view = () => buildObservation(w, partner);
    const repairs = () => view().affordances!.filter(a => a.operation === "REPAIR" && a.target_id === entity_id);
    for (let i = 0; i < 11; i++) await tick();
    expect(repairs().some(a => a.available)).toBe(true);
    await tick();
    expect(unit().unclaimed).toBe(true);
    expect(repairs()).toEqual([]);
    expect(view().location!.entities.find(e => e.entity_id === entity_id)?.repairable).toBe(false);
    expect((await run(maker, "visit", "MOVE", { direction: "up" })).ok).toBe(true);
    const before = structuredClone(unit());
    const sequence = w.sequence;
    for (const p of [partner, maker]) {
      const budgets = { ...w.players[p.player_id].budgets };
      const denied = await run(p, "stale", "COMMIT", { operation: "REPAIR", entity_id });
      expect(denied.ok).toBe(false);
      expect(denied.events ?? []).toEqual([]);
      expect(w.players[p.player_id].budgets).toEqual(budgets);
      expect(unit()).toEqual(before);
      expect(w.sequence).toBe(sequence);
    }
    const args = { operation: "RESTORE", entity_id };
    expect((await run(maker, "not-owner", "BUILD", args)).ok).toBe(false);
    expect((await run(partner, "fetch", "MOVE", { direction: "down" })).ok).toBe(true);
    expect((await run(partner, "materials", "HARVEST", { entity_id: "entity.salvage-cache", amount: 3 })).ok).toBe(true);
    expect((await run(partner, "return", "MOVE", { direction: "up" })).ok).toBe(true);
    expect(await run(partner, "restore", "BUILD", args)).toMatchObject({ ok: true, settled: true });
    expect(repairs().some(a => a.available)).toBe(true);
    expect(await run(partner, "restore-service", "COMMIT", { operation: "REPAIR", entity_id }))
      .toMatchObject({ ok: true, settled: true });
    expect(unit().condition).toBeGreaterThan(50);
  });

  it("preserves WORN pricing after committed spoilage even when no cargo is burned", async () => {
    const { w, run, unit, tick } = await industryTrial();
    for (let i = 0; i < 12; i++) await tick();
    const player = w.players[partner.player_id];
    player.budgets.energy = 80;
    player.budgets.storage = 12;
    player.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "WORN", amount: 4 }];
    player.lot_grades = { storage: "WORN" };
    const { result } = await tick();
    expect(result.events!.filter(e => e.payload?.reason === "SPOILAGE")).toHaveLength(1);
    expect(result.events!.some(e => e.payload?.reason === "WAIT_FUEL")).toBe(false);
    expect(player.material_lots).toMatchObject([{ grade: "WORN", amount: 3 }]);
    expect(player.lot_grades?.storage).toBe("WORN");
    const entity_id = unit().entity_id;
    expect(offers(w, partner, "RESTORE").find(a => a.target_id === entity_id))
      .toMatchObject({ requires: { storage: 4 }, available: false });
    expect((await run(partner, "short", "BUILD", { operation: "RESTORE", entity_id })).ok).toBe(false);
    expect(player.budgets.storage).toBe(13);
  });

  it("retains ordinary access to repair an unclaimed node outside industry/1", async () => {
    const { w, run, unit, tick } = await industryTrial();
    await tick();
    delete w.industry_version;
    unit().unclaimed = true;
    const entity_id = unit().entity_id;
    expect(buildObservation(w, partner).affordances!.some(a => a.operation === "REPAIR" && a.target_id === entity_id)).toBe(true);
    expect((await run(partner, "prior", "COMMIT", { operation: "REPAIR", entity_id })).ok).toBe(true);
    expect(unit().unclaimed).toBe(true);
  });
});

describe("Industry cargo provenance", () => {
  it("does not overwrite the existing grade and origin with the harvest that fills the hold", async () => {
    const { w, run } = await trial();
    Object.assign(w, { industry_version: "industry/1" });
    const p = w.players[partner.player_id];
    p.budgets.storage = 3;
    p.material_lots = [{ material: "SILICA_CELL", grade: "WORN", amount: 13, origin_room_id: "room.archive" }];
    p.lot_grades = { storage: "WORN" };
    p.lot_origins = { storage: { room_id: "room.archive", room_name: "Archive", producer_id: maker.player_id } };
    const args = { entity_id: "entity.salvage-cache", amount: 3 };
    const result = await run(partner, "fill", "HARVEST", args);
    expect(result).toMatchObject({ ok: true, settled: true });
    expect(p.budgets.storage).toBe(0);
    expect(p.material_lots).toContainEqual({
      material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 3, origin_room_id: w.entry_room_id,
    });
    expect(p.lot_grades?.storage).toBe("WORN");
    expect(p.lot_origins?.storage).toBeUndefined();
    expect((await run(partner, "fill", "HARVEST", args)).events).toEqual(result.events);
    expect(p.material_lots?.reduce((n, l) => n + l.amount, 0)).toBe(16);
  });

  it.each(["same", "other", "unknown"] as const)("preserves only verified attribution for %s producer", async source => {
    const { w, run } = await trial();
    Object.assign(w, { industry_version: "industry/1" });
    const p = w.players[partner.player_id];
    p.budgets.storage = 15;
    p.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 1,
      origin_room_id: source === "unknown" ? undefined : w.entry_room_id }];
    const origin = { room_id: w.entry_room_id, room_name: w.rooms[w.entry_room_id].name,
      producer_id: source === "other" ? maker.player_id : partner.player_id };
    if (source !== "unknown") p.lot_origins = { storage: origin };
    expect((await run(partner, "fill", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 })).ok).toBe(true);
    expect(p.material_lots).toHaveLength(1);
    expect(p.material_lots![0].amount).toBe(2);
    expect(p.material_lots![0].origin_room_id).toBe(source === "unknown" ? undefined : w.entry_room_id);
    expect(p.lot_origins?.storage).toEqual(source === "same" ? origin : undefined);
  });

  it("preserves legacy personal inventory behavior in a different world", async () => {
    const { w, run } = await trial();
    Object.assign(w, { industry_version: "industry/1", world_id: "world.other" });
    const p = w.players[partner.player_id];
    p.budgets.storage = 14;
    p.lot_grades = { storage: "WORN" };
    delete p.material_lots;
    expect((await run(partner, "legacy", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 })).ok).toBe(true);
    expect(p.material_lots).toMatchObject([{ grade: "SOUND", amount: 1 }]);
    expect(p.budgets.storage).toBe(13);
    expect(p.lot_grades?.storage).toBe("WORN");
  });

  it("credits only whole units from fractional stock and excludes tool bulk", async () => {
    const { w, run } = await trial();
    Object.assign(w, { industry_version: "industry/1" });
    const p = w.players[partner.player_id];
    p.budgets.storage = 15;
    w.items = { tool: {
      item_id: "tool", archetype: "plasma_cutter", category: "TOOL", equipped_slot: "TOOL_SLOT",
      condition: 100, max_condition: 100, quality: "STANDARD", label: "Cutter", bulk: 2, equipped_bulk: 1,
      location: { kind: "CONTAINER", container_entity_id: partner.player_id },
      owner_id: partner.player_id, creator_id: partner.player_id, forged_cycle: 0,
    } };
    const entity_id = "entity.salvage-cache";
    const source = () => w.rooms[w.entry_room_id].entities.find(e => e.entity_id === entity_id)!;
    source().stock_amount = 2.5;
    source().condition = 100;
    const result = await run(partner, "gather", "HARVEST", { entity_id, amount: 1 });
    expect(result.ok).toBe(true);
    expect(result.events!.find(e => e.event_type === "RESOURCE_TRANSFER")!.payload).toMatchObject({ amount: 2 });
    expect(source().stock_amount).toBe(0.5);
    expect(p.material_lots).toMatchObject([{ grade: "REFINED", amount: 2 }]);
    expect(p.budgets.storage).toBe(13);
    expect(p.lot_grades?.storage).toBe("REFINED");
  });

  it("regrades partial RESTORE and REPAIR debits and does not invent a surviving producer", async () => {
    const { w, unit, run, tick } = await industryTrial();
    for (let i = 0; i < 12; i++) await tick();
    const p = w.players[partner.player_id];
    p.budgets.storage = 10;
    p.material_lots = [
      { material: "SALVAGE_COMPOSITE", grade: "WORN", amount: 4, origin_room_id: w.entry_room_id },
      { material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 1, origin_room_id: w.entry_room_id },
      { material: "SILICA_CELL", grade: "REFINED", amount: 1, origin_room_id: "room.archive" },
    ];
    p.lot_grades = { storage: "WORN", compute: "SOUND" };
    const entity_id = unit().entity_id;
    expect(await run(partner, "restore", "BUILD", { operation: "RESTORE", entity_id }))
      .toMatchObject({ ok: true, settled: true });
    expect(p.budgets.storage).toBe(14);
    expect(p.lot_grades).toEqual({ storage: "SOUND", compute: "SOUND" });
    expect(p.lot_origins?.storage).toBeUndefined();
    expect((await run(maker, "visit", "MOVE", { direction: "up" })).ok).toBe(true);
    expect((await run(maker, "dismantle", "BUILD", {
      operation: "DISMANTLE", entity_id: "infra.entry.annex.workshop",
    })).ok).toBe(true);
    expect(await run(partner, "repair", "COMMIT", { operation: "REPAIR", entity_id }))
      .toMatchObject({ ok: true, settled: true });
    expect(p.budgets.storage).toBe(15);
    expect(p.lot_grades).toEqual({ storage: "REFINED", compute: "SOUND" });
    expect(p.material_lots).toEqual([{ material: "SILICA_CELL", grade: "REFINED", amount: 1, origin_room_id: "room.archive" }]);
    expect(p.lot_origins?.storage).toBeUndefined();
  });
});

describe("Delayed annex contributions", () => {
  it.each([false, true])("commissions once in Worker admission order (reverse=%s)", async reverse => {
    const t = await trial();
    const { w, run, settlements } = t;
    Object.assign(w, { industry_version: "industry/1" });
    const entity_id = site(w);
    await gather(t, maker, 5);
    await survey(t, entity_id);
    const extend = { operation: "EXTEND", entity_id };
    const raised = await run(maker, "raise", "BUILD", extend);
    expect(raised).toMatchObject({ ok: true, settled: true });
    const id = "project.entry.annex";
    const contribution = { operation: "BUILD_CONTRIBUTE", entity_id: id };
    await gather(t, partner, 1);
    expect(offers(w, partner, contribution.operation)).toMatchObject([{ target_id: id, available: true }]);
    expect((await run(partner, "offline", "LEAVE_WORLD")).ok).toBe(true);
    await rejected(t, partner, contribution.operation, id);
    const stalled = w.cycle;
    expect((await run(maker, "wait", "WAIT")).ok).toBe(true);
    expect(w.cycle).toBeGreaterThan(stalled);
    expect(w.annex).toMatchObject({ phase: "building", surveyor_id: maker.player_id });

    const helpers = [resident("jade"), resident("opal")];
    if (reverse) helpers.reverse();
    const [first, late] = helpers;
    const held = (p: PlayerPrincipal) => {
      const { budgets, material_lots, lot_grades, lot_origins } = w.players[p.player_id];
      return structuredClone({ budgets, material_lots, lot_grades, lot_origins });
    };
    for (const p of helpers) {
      expect((await run(p, "enter", "ENTER_WORLD")).ok).toBe(true);
      await gather(t, p, 1);
      expect(offers(w, p, contribution.operation)).toMatchObject([{ target_id: id, available: true }]);
      await rejected(t, { ...p, scopes: ["noema.world.observe"] }, contribution.operation, id);
    }
    const waiting = held(late), owner = held(maker), original = held(partner);
    const before = held(first).budgets;
    const receipts = settlements.length;
    // Both decisions target the same advertised project, with the same caller-local request id.
    const submit = (p: PlayerPrincipal) => run(p, "finish", "BUILD", contribution);
    const result = await submit(first);
    expect(result).toMatchObject({ ok: true, settled: true });
    expect(result.events).toMatchObject([
      { event_type: "BUDGET_CONSUMED", payload: { player_id: first.player_id, reason: contribution.operation } },
      { event_type: "ENTITY_UPDATE", payload: { entity_id: id, completed: true, actor_id: first.player_id } },
      { event_type: "ROOM_COMMISSIONED", payload: { project_id: id, actor_id: first.player_id } },
    ]);
    expect(settlements.slice(receipts)).toEqual(result.events!.slice(1).map(e => e.event_id));
    expect(held(first)).toMatchObject({ material_lots: [], budgets: {
      ...before, energy: before.energy - 2, compute: before.compute - 1, storage: before.storage + 1,
    } });
    expect(held(late)).toEqual(waiting);
    expect(held(maker)).toEqual(owner);
    expect(held(partner)).toEqual(original);

    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const opened = snapshot(t);
    for (const p of helpers) expect(offers(w, p, contribution.operation)).toEqual([]);
    for (let i = 0; i < 2; i++) {
      expect((await submit(late)).ok).toBe(false);
      expect((await submit(first)).events).toEqual(result.events);
      expect((await run(maker, "raise", "BUILD", extend)).events).toEqual(raised.events);
      expect(snapshot(t)).toEqual(opened);
    }
    await rejected(t, first, contribution.operation, id);
    await rejected(t, maker, contribution.operation, id);
    expect((await run(partner, "return", "ENTER_WORLD")).ok).toBe(true);
    const returned = snapshot(t);
    expect((await submit(partner)).ok).toBe(false);
    expect(snapshot(t)).toEqual(returned);
    expect(held(partner)).toEqual(original);
    const parent = w.rooms[w.entry_room_id];
    expect(parent.entities.filter(e => e.entity_id === id)).toMatchObject([{
      owner_id: maker.player_id, creator_id: maker.player_id, contributors: [first.player_id],
    }]);
    expect(parent.exits.filter(e => e.direction === "up")).toHaveLength(1);
    expect(w.rooms[w.entry_room_id + ".annex"].entities).toMatchObject([{
      infra_type: "workshop", owner_id: maker.player_id, creator_id: maker.player_id, steward_id: maker.player_id,
    }]);
    // A host retaining receipts outside the Worker can evict the in-memory cache.
    // Even a redelivered winning envelope must then leave the commissioned site alone.
    w.seen_idempotency = {};
    expect((await submit(first)).ok).toBe(false);
    expect((await submit(late)).ok).toBe(false);
    expect((await run(maker, "raise", "BUILD", extend)).ok).toBe(false);
    expect(snapshot(t)).toEqual(returned);
    expect(w.annex).toMatchObject({ phase: "open", surveyor_id: maker.player_id });
  });
});

describe("Current authority on stored receipts", () => {
  it("rechecks submission, world and player on replay without charging a rotated session", async () => {
    const { t, id } = await started();
    const { w } = t;
    const args = { operation: "BUILD_CONTRIBUTE", entity_id: id };
    const envelope = { request_id: "first", command: "BUILD", arguments: args, idempotency_key: "finish-stored" };
    const receipt = await applyWorldCommand(w, partner, envelope, async () => true);
    expect(receipt).toMatchObject({ ok: true, settled: true });
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const after = snapshot(t);
    const retry = { ...envelope, request_id: "retry" };
    const noSettlement = async () => { throw new Error("replayed a settlement"); };
    const observer = { ...partner, scopes: ["noema.world.observe"] };
    for (const [actor, command] of [
      [observer, retry],
      [observer, { ...retry, command: "OBSERVE", arguments: {} }],
      [{ ...partner, scopes: [] }, retry],
      [{ ...partner, controller_type: "human" }, retry],
      [{ ...partner, world_id: "test.another" }, retry],
      [partner, { ...retry, player_id: maker.player_id }],
    ] satisfies Array<[PlayerPrincipal, CommandEnvelope]>) {
      const denied = await applyWorldCommand(w, actor, command, noSettlement);
      expect(denied).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
      expect(denied.events).toBeUndefined();
      expect(denied.observation).toBeUndefined();
      expect(snapshot(t)).toEqual(after);
    }
    const rotated = { ...partner, session_id: "sess.renewed", world_id: isolated };
    const valid = await applyWorldCommand(w, rotated, retry, noSettlement);
    expect(valid.events).toEqual(receipt.events);
    expect(valid.provenance).toEqual(receipt.provenance);
    expect(snapshot(t)).toEqual(after);
  });

  it("protects stored and warm observation replies through the hosted command boundary", async () => {
    const { t, id } = await started();
    const built = await t.run(partner, "hosted", "BUILD", { operation: "BUILD_CONTRIBUTE", entity_id: id });
    expect(built.ok).toBe(true);
    const store = new Map<string, unknown>([
      ["world", t.w], ["world_meta", { status: "ACTIVE", settlement_health: "HEALTHY" }],
    ]);
    const state = {
      storage: {
        async get(key: string) { return structuredClone(store.get(key)); },
        async put(key: string | Record<string, unknown>, value?: unknown) {
          if (typeof key === "string") store.set(key, structuredClone(value));
          else for (const [k, v] of Object.entries(key)) store.set(k, structuredClone(v));
        },
        async setAlarm() {},
        async deleteAlarm() {},
      },
      getWebSockets() { return []; },
    } as unknown as DurableObjectState;
    const object = new NoemaWorldDO(state, { NOEMA_ENV: "test", DEFAULT_WORLD_ID: isolated } as Env);
    const send = async (scopes: string[], command = "BUILD") => {
      const envelope = {
        request_id: "hosted", command,
        arguments: command === "BUILD" ? { operation: "BUILD_CONTRIBUTE", entity_id: id } : {},
      };
      const response = await object.fetch(new Request("https://do/command", {
        method: "POST", body: JSON.stringify({ world_id: isolated, principal: { ...partner, scopes }, envelope }),
      }));
      return response.json();
    };
    expect(await send(["noema.world.observe"])).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await send(["noema.world.observe"], "OBSERVE")).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await send(partner.scopes)).toMatchObject({ ok: true, events: built.events });
  });

  it.each(["LOOK", "OBSERVE"])("retains %s retries with just observation scope", async command => {
    const t = await trial();
    const observer = { ...partner, scopes: ["noema.world.observe"] };
    const result = await t.run(observer, "view", command);
    expect(result.ok).toBe(true);
    const after = snapshot(t);
    expect(await t.run(observer, "view", command)).toEqual(result);
    expect((await t.run({ ...partner, scopes: ["noema.player.read"] }, "view", command)).ok).toBe(false);
    expect(snapshot(t)).toEqual(after);
  });
});
