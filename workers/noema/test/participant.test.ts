import { permitsServiceWork } from "../src/power-service";
import { noteFieldDelivery } from "../src/field-service";
import { buildWatchLive } from "../src/watch-live";
import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld, localField, NoemaWorldDO } from "../src/world-do";
import { applyWorldCommand, buildObservation, installFoundry, installPaths, validatePaths, type WorldRuntime } from "../src/world-actions";
import type { Env, CommandEnvelope, PlayerPrincipal } from "../src/types";

const guest: PlayerPrincipal = {
  player_id: "player.Guest", agent_id: "agent.Guest", controller_id: "ctrl.Guest", session_id: "sess.Guest",
  controller_type: "human", authentication_context: "local-participant", protocol_version: "1",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  world_id: "test.hosted-canonical.ewm-cutover", provenance: "isolated_field_trial",
};
const maker: PlayerPrincipal = {
  player_id: "player.Mica", agent_id: "agent.Mica", controller_id: "ctrl.Mica", session_id: "sess.Mica",
  controller_type: "agent", authentication_context: "agent-token", protocol_version: "1", scopes: guest.scopes,
};
const enter = { request_id: "enter", command: "ENTER_WORLD" };
const build = { request_id: "build", command: "BUILD",
  arguments: { operation: "BUILD_CONTRIBUTE", entity_id: "project.entry.annex" } };
function move(direction: string) {
  return { request_id: direction, command: "MOVE", arguments: { direction } };
}
async function trial() {
  const g = await previewGenesis({
    world_id: guest.world_id!, world_name: "Mesa", world_seed: "foundry-1", profile_id: "EWM_ENHANCED",
  });
  const w = Object.assign(cycle0ToWorld(g.cycle0), { frontier_version: "annex/1", participation_version: "field/1" }) as WorldRuntime;
  const settled: string[] = [];
  const run = (env: CommandEnvelope, p = guest, opts?: {}) =>
    applyWorldCommand(w, p, env, async e => { settled.push(e.event_id); return true; }, opts);
  const deny = async (env: CommandEnvelope, p = guest, opts?: {}) => {
    const before = structuredClone({ w, settled });
    expect(await run(env, p, opts)).toMatchObject({ ok: false });
    expect({ w, settled }).toEqual(before);
  };
  const offers = () => buildObservation(w, guest).affordances!;
  return { w, run, deny, offers, settled };
}

describe("isolated field participant", () => {
  it("preserves a regular agent named Guest outside the participant variant", async () => {
    const { w, run, deny } = await trial();
    delete w.participation_version;
    await deny(enter);
    const regular = { ...maker, player_id: guest.player_id, agent_id: guest.agent_id };
    expect((await run(enter, regular)).ok).toBe(true);
    expect(buildObservation(w, regular).affordances?.some(a => a.operation === "SURVEY_SITE")).toBe(true);
    w.participation_version = "field/1";
    await deny(enter);
  });

  it("keeps the receipt binding only in the existing idempotency cache", async () => {
    const { w, run } = await trial();
    const receipt = await run(enter);
    expect(receipt.ok).toBe(true);
    expect(receipt).not.toHaveProperty("receipt_intent_digest");
    const digest = w.seen_idempotency["player.Guest::enter"].receipt_intent_digest;
    expect(digest).toMatch(/^sha256:/);
    w.seen_idempotency = {};
    expect(JSON.stringify(w)).not.toContain(digest);
  });

  it("checks variant and exact identity before cache lookup, rejects changed intent and overrides", async () => {
    const { w, run, deny } = await trial();
    expect((await run(enter)).ok).toBe(true);
    for (const patch of [
      { player_id: maker.player_id }, { controller_type: "agent" }, { controller_type: "hybrid" },
      { agent_id: "other" }, { session_id: "other" }, { controller_id: "other" }, { kind: "human" },
      { authentication_context: "jwt" }, { role: "owner" }, { protocol_version: "2" },
      { provenance: undefined }, { scopes: [] }, { scopes: [...guest.scopes, "admin"] }, { world_id: "prod" },
    ]) await deny(enter, { ...guest, ...patch } as PlayerPrincipal);
    for (const patch of [{ world_id: "prod" }, { frontier_version: undefined }, { participation_version: undefined },
      { participation_version: "other" }]) {
      const prior = { ...w };
      Object.assign(w, patch);
      await deny(enter);
      Object.assign(w, prior);
    }
    await deny(enter, guest, {});
    for (const patch of [{ command: "WAIT" }, { idempotency_key: "enter" }, { player_id: guest.player_id },
      { arguments: { line: "wait" } }, { arguments: null }, { request_id: "" }, { command: "enter_world" },
      { world_id: guest.world_id }, { budgets: {} }]) await deny({ ...enter, ...patch } as CommandEnvelope);
    w.players[guest.player_id].controlling_session_id = "another";
    await deny(enter);
  });

  it("restricts participation to the current gantry and reciprocal annex route, then allows withdrawal", async () => {
    const { w, run, deny, offers, settled } = await trial();
    await deny({ request_id: "wait", command: "WAIT" });
    expect((await run(enter)).ok).toBe(true);
    expect(offers().every(a => a.verb === "WAIT" || a.operation === "HARVEST")).toBe(true);
    await deny(move("down"));
    await deny(build);
    await deny({ request_id: "write", command: "MESSAGE", arguments: { text: "x" } });
    await deny({ request_id: "survey", command: "BUILD", arguments: { operation: "SURVEY_SITE", entity_id: "site.entry.up" } });
    expect((await run(enter, maker)).ok).toBe(true);
    const entity_id = buildObservation(w, maker).location!.entities.find(
      e => e.harvestable && e.stock_resource === "materials" && (e.stock_amount ?? 0) >= 6,
    )!.entity_id;
    expect((await run({ request_id: "get", command: "HARVEST", arguments: { entity_id, amount: 5 } }, maker)).ok).toBe(true);
    for (const operation of ["SURVEY_SITE", "EXTEND"]) {
      expect((await run({ request_id: operation, command: "BUILD", arguments: { operation, entity_id: "site.entry.up" } }, maker)).ok).toBe(true);
    }
    expect(offers().find(a => a.verb === "BUILD")).toMatchObject({
      available: false, operation: "BUILD_CONTRIBUTE", target_label: "annex gantry", requires: { storage: 1 },
    });
    await deny(build);
    const harvest = { request_id: "haul", command: "COMMIT", arguments: { operation: "HARVEST", amount: 1, entity_id } };
    for (const patch of [{ amount: 2 }, { amount: "1" }, { entity_id: "unknown" }, { line: "wait" }]) {
      await deny({ ...harvest, arguments: { ...harvest.arguments, ...patch } });
    }
    await deny({ ...harvest, command: "HARVEST" });
    expect((await run(harvest)).ok).toBe(true);
    w.annex!.surveyor_id = guest.player_id;
    await deny(build);
    w.annex!.surveyor_id = maker.player_id;
    const result = await run(build);
    expect(result.ok).toBe(true);
    expect(w.annex?.phase).toBe("open");
    const before = structuredClone({ w, settled });
    expect(await run(build)).toEqual(result);
    expect({ w, settled }).toEqual(before);
    await deny({ ...build, request_id: "again" });
    expect(offers().filter(a => a.verb === "MOVE").map(a => a.target_id)).toEqual(["up"]);
    await deny(move("down"));
    const returnEdge = w.rooms[w.entry_room_id + ".annex"].exits[0];
    returnEdge.to_room_id = "room.archive";
    await deny(move("up"));
    returnEdge.to_room_id = w.entry_room_id;
    for (const direction of ["up", "down"]) expect((await run(move(direction))).ok).toBe(true);
    expect((await run({ request_id: "wait", command: "WAIT", arguments: {} })).ok).toBe(true);
    expect((await run({ request_id: "leave", command: "LEAVE_WORLD" })).ok).toBe(true);
    expect(w.players[guest.player_id].entered).toBe(false);
    await deny({ ...harvest, request_id: "later" });
  });
});

describe("isolated Guest counter", () => {
  const leave = { request_id: "leave", command: "LEAVE_WORLD" };
  const trade = (request_id: string, args: Record<string, unknown>) =>
    ({ request_id, command: "TRADE", arguments: args });
  const terms = (cycle: number) => ({ phase: "propose", counterparty_id: maker.player_id,
    offered: { energy: 1 }, requested: { storage: 3 }, expires_cycle: cycle + 3 });

  async function counter({ travel = false, atOpening = false, yard = false } = {}) {
    const t = await trial();
    const { w, run, offers } = t;
    Object.assign(w, { industry_version: "industry/1", foundry_version: "foundry/1",
      grid_version: "grid/1", counter_version: "counter/1" });
    expect(installFoundry(w)).toBe(true);
    if (travel) {
      expect(installPaths(w)).toBe(true);
      w.rambler_version = "rambler/1";
    }
    if (yard) Object.assign(w, { yard_version: "yard/1", commons_version: "commons/1" });
    const menu = () => offers().filter(a => a.verb === "TRADE");
    for (const p of [maker, guest]) expect((await run(enter, p)).ok).toBe(true);
    const gather = async (name: string, amount: number, p = maker) => {
      const node = buildObservation(w, p).location!.entities.find(e =>
        e.harvestable && e.stock_resource === "materials" && (e.stock_amount ?? 0) >= amount)!;
      const result = await run({ request_id: name, command: "COMMIT",
        arguments: { operation: "HARVEST", entity_id: node.entity_id, amount } }, p);
      expect(result).toMatchObject({ ok: true, settled: true });
    };
    await gather("supply", 5);
    for (const operation of ["SURVEY_SITE", "EXTEND"]) {
      expect((await run({ request_id: operation, command: "BUILD",
        arguments: { operation, entity_id: "site.entry.up" } }, maker)).ok).toBe(true);
    }
    if (travel) {
      expect(offers().some(a => a.verb === "MOVE")).toBe(false);
      await t.deny(move("east"));
    }
    await gather("help", 1, guest);
    for (const cmd of [build, move("up"), move("down")]) expect((await run(cmd)).ok).toBe(true);
    await gather("power", 3);
    await gather("power-2", 2);
    const built = await run({ request_id: "plant", command: "BUILD",
      arguments: { operation: "CONSTRUCT", class: "generator" } }, maker);
    expect(built).toMatchObject({ ok: true, settled: true });
    const gen = () => w.rooms[w.entry_room_id].entities.find(e => e.infra_type === "generator")!;
    const wait = async () => {
      const cycle = w.cycle;
      for (const p of [maker, guest]) {
        if (w.players[p.player_id].entered)
          expect((await run({ request_id: "idle-" + cycle, command: "WAIT" }, p)).ok).toBe(true);
      }
      expect(w.cycle).toBe(cycle + 1);
    };
    for (let i = 0; !atOpening && i < 13; i++) {
      expect(menu()).toEqual([]);
      await wait();
    }
    if (!atOpening) expect(gen().unclaimed).toBe(true);
    w.seen_idempotency = {}; // Earlier fixture commands are already acknowledged by the host.
    const proposal = trade("offer", terms(w.cycle));
    if (!atOpening) expect(menu()).toMatchObject([{ action: "TRADE", verb: "TRADE", target_id: maker.player_id,
      target_label: "Mica", phase: "propose", available: true, requires: { compute: 1 },
      offered: { energy: 1 }, requested: { storage: 3 }, expires_cycle: w.cycle + 3 }]);
    return { ...t, proposal, wait, menu, gen, gather };
  }

  it("offers exactly one named exchange, reserves one energy and allows withdrawal after the seller leaves", async () => {
    const { w, run, deny, proposal, wait, menu, offers, settled } = await counter();
    const buyer = () => w.players[guest.player_id];
    const before = { ...buyer().budgets };
    const offer = await run(proposal);
    expect(offer).toMatchObject({ ok: true, settled: true, events: [{ event_type: "TRADE_PROPOSED" }] });
    const trade_id = offer.events![0].payload!.trade_id as string;
    expect(buyer().budgets).toEqual({ ...before, energy: before.energy - 1, compute: before.compute - 1 });
    expect(w.trades[trade_id]).toMatchObject({ status: "OPEN", reserved: { energy: 1 } });
    expect(offers().map(a => a.action).sort()).toEqual(["TRADE_CANCEL", "WAIT"]);
    await deny({ ...move("up"), request_id: "blocked" });
    await deny(leave);
    await deny(trade("repeat", terms(w.cycle)));
    await deny(trade("accept", { phase: "accept", trade_id }));
    await deny(trade("wrong", { phase: "cancel", trade_id: "trade.999999" }));
    expect((await run(leave, maker)).ok).toBe(true);
    for (let i = 0; i < 4; i++) await wait();
    const cancel = trade("cancel", { phase: "cancel", trade_id });
    expect(menu()).toMatchObject([{ phase: "cancel", target_id: trade_id, available: true }]);
    const restored = JSON.parse(JSON.stringify(w));
    Object.assign(w, restored);
    const count = settled.length;
    expect((await run(proposal)).events).toEqual(offer.events);
    expect(settled).toHaveLength(count);
    await deny(trade("offer", terms(w.cycle)));
    const cancelled = await run(cancel);
    expect(cancelled).toMatchObject({ ok: true, settled: true, events: [{ event_type: "TRADE_CANCELLED" }] });
    expect(buyer().budgets.energy).toBe(before.energy);
    expect(w.trades[trade_id]).toMatchObject({ status: "CANCELLED", reserved: {} });
    expect(await run(cancel)).toEqual(cancelled);
    expect(settled).toHaveLength(count + 1);
    expect((await run(leave)).ok).toBe(true);
    for (const p of [maker, guest]) expect((await run({ ...enter, request_id: "return" }, p)).ok).toBe(true);
    expect(menu()).toEqual([]);
    await deny(trade("second", terms(w.cycle)));
  });

  it("denies scope drift, overrides, nonlocal sellers, ambiguous sites and unbacked offers", async () => {
    const { w, run, deny, proposal, gen, menu } = await counter();
    for (const patch of [
      { counterparty_id: guest.player_id }, { counterparty_id: "player.Unknown" }, { offered: { energy: 2 } },
      { requested: { storage: 2 } }, { requested: { storage: 3, compute: 1 } }, { offered: { energy: "1" } },
      { expires_cycle: w.cycle + 4 }, { acting_for: "org.power" }, { office_id: "office.fake" },
      { line: "wait" }, { signal: {} }, { phase: "accept" }, { trade_id: "trade.8888" },
    ]) await deny(trade("deny", { ...terms(w.cycle), ...patch }));
    const invalid = async (record: () => object, patches: object[]) => {
      for (const patch of patches) {
        const prior = structuredClone(w);
        Object.assign(record(), patch);
        expect(menu()).toEqual([]);
        await deny(proposal);
        Object.assign(w, prior);
      }
    };
    await invalid(() => w.players[guest.player_id].budgets, [{ energy: 12 }, { energy: 76 }, { compute: 0 }, { storage: 2 }, { storage: 15 }]);
    await invalid(() => w.players[guest.player_id], [{ material_lots: [{ amount: 1, material: "SALVAGE_COMPOSITE", grade: "REFINED" }] }]);
    await invalid(() => w.players[maker.player_id], [{ room_id: w.entry_room_id + ".annex" }, { entered: false }, { handle: "Civic Exchange" },
      { lifecycle_status: "SUSPENDED" }, { controller_type: "human" }, { actor_kind: "system" }]);
    await invalid(() => w.rooms[w.entry_room_id], [{ hidden: true }, { tags: ["hidden"] }]);
    await invalid(gen, [{ hidden: true }, { scar: true }, { unclaimed: false }, { in_progress: true }]);
    const room = w.rooms[w.entry_room_id];
    room.entities.push({ ...gen(), entity_id: "infra.generator.duplicate" });
    await deny(proposal);
    room.entities.pop();
    const original = await run(proposal);
    expect(original.ok).toBe(true);
    for (const key of ["grid_version", "foundry_version", "industry_version", "frontier_version",
      "counter_version", "participation_version"]) {
      const original = Reflect.get(w, key);
      Reflect.deleteProperty(w, key);
      await deny(proposal);
      Reflect.set(w, key, original);
    }
    await deny(proposal, { ...guest, scopes: ["noema.world.observe"] });
    await deny(proposal, { ...guest, session_id: "changed" });
    await deny(trade("offer", { ...terms(w.cycle), counterparty_id: guest.player_id }));
  });

  it("preserves balances and replay eligibility after either rejected acknowledgement", async () => {
    const { w, run, proposal } = await counter();
    const reject = async (e: CommandEnvelope) => {
      const before = structuredClone(w);
      const result = await applyWorldCommand(w, guest, e, async () => false);
      expect(result).toMatchObject({ ok: false, error: { code: "SETTLEMENT_FAILED" } });
      expect(w).toEqual(before);
      expect(await run(e)).toMatchObject({ ok: true, settled: true });
    };
    await reject(proposal);
    const [trade_id] = Object.keys(w.trades);
    await reject(trade("cancel", { phase: "cancel", trade_id }));
    expect(w.trades[trade_id].reserved).toEqual({});
  });

  it("withholds inbound offers and allows the named agent alone to settle the Guest offer", async () => {
    const { w, run, deny, proposal, menu, gather } = await counter();
    const inbound = await run(trade("incoming", { ...terms(w.cycle), counterparty_id: guest.player_id }), maker);
    expect(inbound.ok).toBe(true);
    const id = inbound.events![0].payload!.trade_id;
    for (const phase of ["accept", "reject", "cancel"]) await deny(trade("forbidden", { phase, trade_id: id }));
    expect(menu().every(a => a.phase === "propose")).toBe(true);
    expect((await run(trade("withdraw", { phase: "cancel", trade_id: id }), maker)).ok).toBe(true);
    const result = await run(proposal);
    const trade_id = result.events![0].payload!.trade_id as string;
    await gather("fulfill", 3);
    const lots = structuredClone(w.players[maker.player_id].material_lots);
    const take = trade("accept", { phase: "accept", trade_id });
    expect(await run(take, maker)).toMatchObject({ ok: true, settled: true });
    expect(w.trades[trade_id]).toMatchObject({ status: "SETTLED", reserved: {} });
    expect(w.players[guest.player_id].material_lots).toEqual(lots);
    await deny(trade("late", { phase: "cancel", trade_id }));
    expect(menu()).toEqual([]);
  });

  it("walks all 26 directed public links in 11 rooms, without gaining remote extraction", async () => {
    const { w } = await counter({ travel: true, atOpening: true });
    const pending = [w];
    const seen = new Set<string>();
    let legs = 0;
    while (pending.length) {
      const state = pending.shift()!;
      const actor = state.players[guest.player_id];
      if (seen.has(actor.room_id)) continue;
      seen.add(actor.room_id);
      const obs = buildObservation(state, guest);
      const offers = obs.affordances!.filter(a => a.verb === "MOVE" && a.available);
      const exits = state.rooms[actor.room_id].exits;
      expect(offers.map(a => a.target_id).sort()).toEqual(exits.map(e => e.direction).sort());
      if (actor.room_id === "room.foundry-corridor") {
        expect(obs.affordances!.some(a => a.operation === "HARVEST")).toBe(false);
        const before = structuredClone(state);
        expect((await applyWorldCommand(state, guest, { request_id: "ore", command: "COMMIT",
          arguments: { operation: "HARVEST", amount: 1, entity_id: "entity.foundry-ore" } }, async () => true)).ok).toBe(false);
        expect(state).toEqual(before);
      }
      for (const exit of exits) {
        const next = JSON.parse(JSON.stringify(state)) as WorldRuntime;
        const cmd = { ...move(exit.direction), request_id: "walk-" + legs++ };
        const outcome = await applyWorldCommand(next, guest, cmd, async () => true);
        expect(outcome).toMatchObject({ ok: true, settled: true, events: [{ event_type: "MOVE", payload: {
          from: actor.room_id, to: exit.to_room_id, direction: exit.direction, cost_paid: { energy: 1 },
        } }] });
        expect(next.players[guest.player_id]).toMatchObject({ room_id: exit.to_room_id,
          budgets: { energy: actor.budgets.energy - 1 } });
        pending.push(next);
      }
    }
    expect([seen.size, legs]).toEqual([11, 26]);
  });

  it("obeys a scheduled route closure and refreshes after expiry", async () => {
    const { run, deny, offers, wait } = await counter({ travel: true });
    expect((await run(move("north"))).ok).toBe(true);
    const east = () => offers().find(a => a.verb === "MOVE" && a.target_id === "east");
    expect(east()).toMatchObject({ available: false, reason: "That route is restricted." });
    await deny(move("east"));
    for (let i = 0; i < 4; i++) await wait();
    expect(east()?.available).toBe(true);
    expect((await run(move("east"))).ok).toBe(true);
  });

  it("checks exact scope, receipt binding, action shape, open trade and settlement on personal travel", async () => {
    const { w, run, deny, settled, offers, proposal } = await counter({ travel: true });
    const cmd = move("east");
    for (const d of ["e", "EAST", " east", "room.transit-ring", "ne", "north-east"]) await deny(move(d));
    await deny({ ...cmd, arguments: { direction: "east", acting_for: "org.works" } });
    await deny(cmd, guest, {});
    for (const key of ["paths_version", "counter_version", "industry_version", "foundry_version", "grid_version"] as const) {
      const copy = { ...w };
      delete w[key];
      expect(offers().some(a => a.verb === "MOVE")).toBe(false);
      await deny(cmd);
      Object.assign(w, copy);
    }
    delete w.rambler_version;
    expect(offers().filter(a => a.verb === "MOVE").map(a => a.target_id)).toEqual(["up"]);
    await deny(cmd);
    w.rambler_version = "rambler/1";
    expect((await run(proposal)).ok).toBe(true);
    expect(offers().some(a => a.verb === "MOVE")).toBe(false);
    await deny(cmd);
    expect((await run(trade("cancel", { phase: "cancel", trade_id: Object.keys(w.trades)[0] }))).ok).toBe(true);
    const before = structuredClone(w);
    expect(await applyWorldCommand(w, guest, cmd, async () => false)).toMatchObject({
      ok: false, error: { code: "SETTLEMENT_FAILED" },
    });
    expect(w).toEqual(before);
    const done = await run(cmd);
    expect(done.ok).toBe(true);
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const after = structuredClone({ w, settled });
    expect((await run(cmd)).events).toEqual(done.events);
    expect({ w, settled }).toEqual(after);
    await deny({ ...move("north"), request_id: cmd.request_id });
    await deny(cmd, { ...guest, scopes: [] });
    delete w.counter_version;
    await deny(cmd);
  });

  it("withholds ambiguous, hidden, restricted and unreciprocated links and enforces the loaded floor", async () => {
    const { w, run, deny, gather, offers } = await counter({ travel: true });
    const east = move("east");
    const offered = () => offers().find(a => a.verb === "MOVE" && a.target_id === "east" && a.available);
    const ring = "room.transit-ring";
    const entry = w.entry_room_id;
    for (const mutate of [
      () => w.rooms[entry].exits.push({ direction: "EAST", to_room_id: "room.archive" }),
      () => w.rooms[ring].exits.push({ direction: "west", to_room_id: entry }),
      () => w.rooms[ring].exits = w.rooms[ring].exits.filter(e => e.direction !== "west"),
      () => w.rooms[ring].hidden = true,
      () => w.rooms[ring].exits.find(e => e.direction === "west")!.hidden = true,
      () => w.rooms[entry + ".annex"].exits = [],
      () => w.players[guest.player_id].disabled_until_cycle = w.cycle + 1,
      () => w.access_restrictions = [{ restriction_id: "trial", applies_to: guest.player_id,
        room_id: entry, scope: "EXIT" as const, mode: "DENY" as const, exit_id: "east", expires_cycle: w.cycle }],
    ]) {
      const before = structuredClone(w);
      mutate();
      expect(offered()).toBeUndefined();
      await deny(east);
      Object.assign(w, before);
    }
    const budgets = () => w.players[guest.player_id].budgets;
    budgets().energy = 12;
    expect(offered()).toBeUndefined();
    await deny(east);
    budgets().energy = 13;
    expect(offered()?.requires).toEqual({ energy: 1 });
    await gather("carry", 1, guest);
    budgets().energy = 13;
    expect(offered()).toBeUndefined();
    await deny(east);
    budgets().energy = 14;
    expect(offered()?.requires).toEqual({ energy: 2 });
    expect((await run(east)).ok).toBe(true);
    expect(budgets().energy).toBe(12);
    expect(offers().some(a => a.verb === "MOVE")).toBe(false);
    await deny(move("west"));
  });

  async function commons() {
    const t = await counter({ travel: true, atOpening: true });
    const { w, gen, wait, deny, offers } = t;
    const entity_id = gen().entity_id;
    const draw = (request_id: string) => ({ request_id, command: "COMMIT",
      arguments: { operation: "RECHARGE", entity_id } });
    const quote = () => offers().find(a => a.operation === "RECHARGE");
    w.commons_version = "commons/1";
    expect(quote()).toBeUndefined();
    await deny(draw("premature"));
    await wait();
    expect(quote()).toMatchObject({ action: "RECHARGE", verb: "COMMIT", operation: "RECHARGE",
      target_id: entity_id, target_label: "generator", available: true });
    return { ...t, entity_id, draw, quote };
  }

  it("shares the real service with independent cooldowns, no transfer of ownership and only aggregate WATCH", async () => {
    const { w, draw, gen, run, wait, quote, settled, deny, entity_id } = await commons();
    const actor = () => w.players[guest.player_id];
    const initial = { ...actor().budgets };
    const owner = { owner_id: maker.player_id, creator_id: maker.player_id, steward_id: maker.player_id,
      last_steward_cycle: gen().last_steward_cycle };
    const first = await run(draw("first"));
    expect(first).toMatchObject({ ok: true, settled: true, events: [{ event_type: "ENTITY_UPDATE",
      payload: { operation: "RECHARGE", actor_id: guest.player_id, entity_id, field: "condition",
        energy_delta: 4, from: 100, to: 98 } }] });
    expect(actor().budgets).toEqual({ ...initial, energy: initial.energy + 4 });
    expect(gen()).toMatchObject(owner);
    expect(quote()?.available).toBe(false);
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const before = structuredClone({ w, settled });
    expect((await run(draw("first"))).events).toEqual(first.events);
    expect({ w, settled }).toEqual(before);
    await deny(draw("first"), { ...guest, scopes: [] });
    await deny({ ...draw("first"), arguments: { operation: "RECHARGE", entity_id: "entity.generator.00000000" } });
    await deny(draw("early"));
    const other = await run(draw("resident"), maker);
    expect(other).toMatchObject({ ok: true, settled: true, events: [{ payload: { operation: "RECHARGE",
      from: 98, to: 96, actor_id: maker.player_id, energy_delta: 4 } }] });
    const frame = buildWatchLive({
      world_id: w.world_id, industry_version: w.industry_version, foundry_version: w.foundry_version,
      grid_version: w.grid_version, sequence: w.sequence, cycle: w.cycle, rooms: w.rooms,
      players: Object.entries(w.players).map(([player_id, p]) => ({ ...p, player_id })),
      events: [...first.events!, ...other.events!].map(e => ({ ...e, cycle: w.cycle })),
    });
    const machines = (frame.rooms as { entities: { power?: unknown }[] }[]).flatMap(r => r.entities);
    expect(machines.filter(e => e.power).map(e => e.power)).toEqual([{ draws: 2, cycle: w.cycle, sequence: w.sequence }]);
    expect(JSON.stringify(frame)).not.toMatch(/Guest|energy_delta|actor_id|RECHARGE|budgets|player_id|entity\.generator\./i);
    for (let i = 0; i < 2; i++) {
      await wait();
      expect(quote()?.available).toBe(false);
      await deny(draw("early-" + i));
    }
    await wait();
    actor().budgets.energy = 79;
    gen().condition = 25;
    expect(quote()?.available).toBe(true);
    expect((await run(draw("last"))).events![0].payload).toMatchObject({ energy_delta: 1, from: 25, to: 23 });
    expect(actor().budgets.energy).toBe(80);
    expect(gen()).toMatchObject({ ...owner, condition: 23 });
    expect(quote()).toBeUndefined();
    await deny(draw("exhausted"));
  });

  it("rejects failed settlement, other profiles, overrides, malformed or inaccessible civic plants", async () => {
    const { w, draw, gen, quote, deny, run } = await commons();
    const cmd = draw("retry");
    const base = structuredClone(w);
    expect(await applyWorldCommand(w, guest, cmd, async () => false)).toMatchObject({
      ok: false, error: { code: "SETTLEMENT_FAILED" },
    });
    expect(w).toEqual(base);
    for (const key of ["commons_version", "rambler_version", "paths_version", "counter_version", "grid_version",
      "foundry_version", "industry_version", "frontier_version", "participation_version"] as const) {
      delete w[key];
      expect(quote()).toBeUndefined();
      await deny(cmd);
      Object.assign(w, structuredClone(base));
    }
    for (const mutate of [
      () => w.rooms[w.entry_room_id].hidden = true,
      () => w.rooms[w.entry_room_id].entities.push({ ...gen(), entity_id: "entity.generator.00000001" }),
      () => w.rooms["room.archive"].entities.push({ ...gen() }),
      () => w.rooms[w.entry_room_id].entities[0].label = gen().entity_id,
      () => w.players[guest.player_id].disabled_until_cycle = w.cycle + 1,
      () => w.players[guest.player_id].budgets.energy = 80,
      () => gen().condition = 24,
      () => gen().scar = true,
      () => gen().hidden = true,
      () => gen().unclaimed = true,
      () => gen().owner_id = guest.player_id,
      () => gen().steward_id = undefined,
      () => gen().creator_id = "player.SomebodyElse",
    ]) {
      mutate();
      expect(quote()?.available).not.toBe(true);
      await deny(cmd);
      Object.assign(w, structuredClone(base));
    }
    await deny(cmd, guest, {});
    await deny({ ...cmd, command: "RECHARGE" });
    for (const extra of [{ amount: 4 }, { item_id: "cell" }, { entity_id: "generator" }, { acting_for: "org.test" }])
      await deny({ ...cmd, arguments: { ...cmd.arguments, ...extra } });
    expect((await run(move("east"))).ok).toBe(true);
    expect(quote()).toBeUndefined();
    await deny(cmd);
    expect((await run(move("west"))).ok).toBe(true);
    expect(await run(cmd)).toMatchObject({ ok: true, settled: true });
    delete w.commons_version;
    await deny(cmd);
  });

  const helper: PlayerPrincipal = { ...maker, player_id: "player.Iris", controller_id: "ctrl.Iris",
    session_id: "sess.Iris", agent_id: "agent.Iris" };
  const plot = "site.entry.south", project = "project.entry.yard", plant = "infra.entry.yard.generator";
  const yardId = "room.civic-exchange.yard";
  const solar = (operation: string, entity_id = plot) => ({
    request_id: "yard-" + operation, command: "BUILD", arguments: { operation, entity_id },
  });
  const survey = solar("SURVEY_SITE"), extend = solar("EXTEND"), finish = solar("BUILD_CONTRIBUTE", project);

  async function serviceTrial() {
    const t = await counter({ travel: true, yard: true });
    const { w, run, gen } = t;
    w.handover_version = "handover/1";
    w.service_version = "coop/1";
    w.players[guest.player_id].budgets.energy = 76;
    const commit = (operation: string, args: Record<string, unknown>) =>
      ({ command: "COMMIT", request_id: "office-" + operation, arguments: { operation, ...args } });
    expect((await run(enter, helper)).ok).toBe(true);
    const form = await run(commit("ORG_CREATE", { name: "Maintenance Mutual",
      charter: "Supply three materials to the founder for maintenance fuel." }), helper);
    expect(form.ok).toBe(true);
    const org_id = Object.keys(w.organizations)[0], agent_id = maker.player_id;
    expect((await run(commit("ORG_MEMBER_ADD", { org_id, agent_id, role: "member" }), helper)).ok).toBe(true);
    const create = await run(commit("ORG_OFFICE_CREATE", {
      org_id, display_name: "Works", profile: "OPERATE_RESOURCE_ACCOUNT",
    }), helper);
    expect(create.ok).toBe(true);
    const office_id = Object.keys(w.organizations[org_id].offices!)[0];
    expect((await run(commit("ORG_OFFICE_ASSIGN", { office_id, agent_id }), helper)).ok).toBe(true);
    const entity_id = buildObservation(w, maker).location!.entities.find(e =>
      e.stock_resource === "materials" && e.stock_amount! >= 3)!.entity_id;
    const grant = { acting_for: org_id, office_id, amount: 3 };
    expect((await run(commit("HARVEST", { ...grant, entity_id }), maker)).ok).toBe(true);
    const supply = commit("SUPPLY", { ...grant, resource: "storage", player_id: helper.player_id });
    const request = { command: "MESSAGE", request_id: "call-service", arguments: {
      recipient_id: agent_id, text: "Request generator service for " + gen().entity_id,
    } };
    return { ...t, request, supply };
  }

  it("reserves Civic wear in the Worker, even without a host admission filter", async () => {
    const { w, run, deny, offers, gen, supply, request, gather } = await serviceTrial();
    w.power_version = "reserve/1";
    noteFieldDelivery(w, await run(supply, maker));
    expect(offers().some(a => a.verb === "MESSAGE")).toBe(false);
    await deny(request);
    const entity_id = gen().entity_id;
    const draw = (request_id:string) => ({ command:"COMMIT", request_id, arguments:{operation:"RECHARGE",entity_id} });
    const available = () => offers().some(a => a.operation === "RECHARGE" && a.available);
    const call = { command:"MESSAGE", request_id:"peer", arguments:{
      recipient_id:maker.player_id, text:"Maintenance power request for "+entity_id,
    }};
    const founder = w.players[helper.player_id];
    founder.budgets.energy = 30;
    founder.material_lots = [];
    const prior = structuredClone(w);
    expect((await run(call,helper)).ok).toBe(true);
    expect(w.power_service).toBeUndefined();
    Object.assign(w,prior);
    // Seed the historical six-work checkpoint. The integrated test reconstructs
    // these references from the actual settled plant restoration events.
    w.power_restores = Array.from({length:6}, () => ++w.sequence);
    expect((await run(call,helper)).settled).toBe(true);
    expect(w.power_service?.request).toBe(w.sequence);
    await deny(draw("early"));
    await gather("repair-cargo", 5);
    await gather("extra-cargo", 2);
    expect((await run(solar("RESTORE",entity_id), maker)).ok).toBe(true);
    for (const request_id of ["one","two"]) {
      const repair = {command:"COMMIT",request_id,arguments:{operation:"REPAIR",entity_id}};
      expect(await run(repair,maker)).toMatchObject({ok:true});
      expect(available()).toBe(false);
    }
    expect((await run(draw("founder"),helper)).ok).toBe(true);
    await deny(draw("only-founder"));
    expect((await run(draw("operator"),maker)).ok).toBe(true);
    expect(available()).toBe(true);
    const original = structuredClone(w);
    const cmd = draw("extra");
    expect((await applyWorldCommand(w,guest,cmd,async()=>false)).ok).toBe(false);
    expect(w).toEqual(original);
    const before = gen().condition!;
    const result = await run(cmd);
    expect(result).toMatchObject({ok:true,settled:true});
    expect(w.power_service?.visitor_draw).toBe(w.sequence);
    expect(await run(cmd)).toEqual(result);
    expect(gen().condition).toBe(before-2);
    w.seen_idempotency = {};
    w.players[guest.player_id].budgets.energy = 72;
    for (let i=0; i<12; i++) {
      for (const p of [maker, helper, guest])
        expect((await run({command:"WAIT",request_id:"idle-after-" + i},p)).ok).toBe(true);
      w.seen_idempotency = {};
      if (i === 2) {
        await deny(draw("duplicate"));
        expect(available()).toBe(false);
      }
    }
    expect(gen().unclaimed).toBe(true);
    expect(w.power_service!.closed).toBeGreaterThan(w.power_service!.visitor_draw!);
    expect(w.power_service!.expired).toBeUndefined();
    const archived = structuredClone(w.power_service!);
    await gather("new-cargo",5);
    await gather("new-cargo-extra",2);
    const restore = {...solar("RESTORE",entity_id),request_id:"personal"};
    for (const change of [{closed:archived.visitor_draw},{closed:w.sequence+1},{closed:NaN},
        {expired:archived.closed},{restore:undefined},{operator_draws:[archived.closed!]}]) {
      w.power_service = {...archived,...change};
      expect((await run(restore,maker)).ok).toBe(false);
    }
    w.power_service = structuredClone(archived);
    expect(permitsServiceWork(w,maker.player_id,"REPAIR","unrelated",true)).toBe(true);
    expect(permitsServiceWork(w,maker.player_id,"REPAIR",entity_id,true)).toBe(false);
    expect(await run(restore,maker)).toMatchObject({ok:true});
    expect(await run({command:"COMMIT",request_id:"personal-repair",arguments:{operation:"REPAIR",entity_id}},maker))
      .toMatchObject({ok:true});
    expect(gen().condition).not.toBe(archived.condition);
    expect(await run(draw("personal-draw"),helper)).toMatchObject({ok:true});
    expect(w.power_service).toEqual(archived);
    await deny(draw("closed"));
  },15000);

  it("expires a deserted power request on its fourth committed WAIT and never reopens visitor service", async () => {
    const {w,run,deny,gen,supply,gather,offers,request} = await serviceTrial();
    w.power_version = "reserve/1";
    noteFieldDelivery(w,await run(supply,maker));
    const founder = w.players[helper.player_id];
    founder.budgets.energy = 30;
    founder.material_lots = [];
    w.power_restores = Array.from({length:6}, () => ++w.sequence);
    const entity_id = gen().entity_id;
    const call = { command:"MESSAGE", request_id:"peer", arguments:{
      recipient_id:maker.player_id, text:"Maintenance power request for "+entity_id,
    }};
    expect((await run(call,helper)).settled).toBe(true);
    const record = structuredClone(w.power_service!);
    expect((await run(leave,maker)).ok).toBe(true);
    for (let i=0; i<4; i++) {
      const cmd = { command:"WAIT", request_id:"absent-"+i };
      expect((await run(cmd)).ok).toBe(true);
      expect(w.cycle).toBe(record.cycle+i);
      expect(w.power_service).toEqual(record);
      if (i<3) {
        expect((await run(cmd,helper)).ok).toBe(true);
        continue;
      }
      await gather("last-fuel",2,helper);
      const before = structuredClone(w);
      expect(await applyWorldCommand(w,helper,cmd,async()=>false))
        .toMatchObject({ok:false,error:{code:"SETTLEMENT_FAILED"}});
      expect(w).toEqual(before);
      const result = await run(cmd,helper);
      expect(result).toMatchObject({ok:true});
      const event = result.events!.find(e=>e.event_type==="WAIT")!;
      expect(event.payload).toMatchObject({world_cycle:record.cycle+4,cycle_committed:true});
      expect(w.power_service).toEqual({...record,expired:event.sequence});
      expect(await run(cmd,helper)).toEqual(result);
      expect(w.cycle).toBe(record.cycle+4);
    }
    w.seen_idempotency = {};
    Object.assign(w,JSON.parse(JSON.stringify(w)));
    expect((await run({...enter,request_id:"return"},maker)).ok).toBe(true);
    const archived = structuredClone(w.power_service!);
    await gather("later-cargo",5);
    await gather("later-cargo-extra",2);
    const restore = solar("RESTORE",entity_id);
    for (const change of [{expired:record.request+3},{expired:w.sequence+1},{expired:undefined},
        {restore:archived.expired},{closed:archived.expired},{operator:record.founder},
        {repairs:[record.request+1]},{condition:-1},{visitor_draw:archived.expired}]) {
      w.power_service = {...archived,...change};
      expect((await run(restore,maker)).ok).toBe(false);
    }
    w.power_service = structuredClone(archived);
    expect(permitsServiceWork(w,maker.player_id,"REPAIR","unrelated",true)).toBe(true);
    expect(permitsServiceWork(w,maker.player_id,"REPAIR",entity_id,true)).toBe(false);
    expect(await run(restore,maker)).toMatchObject({ok:true,settled:true});
    expect(await run({command:"COMMIT",request_id:"repair",arguments:{operation:"REPAIR",entity_id}},maker))
      .toMatchObject({ok:true});
    const draw = {command:"COMMIT",request_id:"later",arguments:{operation:"RECHARGE",entity_id}};
    expect(await run(draw,helper)).toMatchObject({ok:true});
    expect(w.power_service).toEqual(archived);
    await deny(draw);
    await deny(request);
    expect(offers().some(a => a.verb === "WAIT")).toBe(true);
  },15000);

  it("checks fresh personal need, terms, grant and settlement even after replay pruning", async () => {
    const { w, run, deny, offers, gen, supply, request, proposal } = await serviceTrial();
    const available = () => offers().some(a => a.verb === "MESSAGE");
    await deny(request);
    const result = await run(supply, maker);
    expect(result.settled).toBe(true);
    noteFieldDelivery(w, { ...result, settled:false });
    expect(available()).toBe(false);
    noteFieldDelivery(w, result);
    expect(available()).toBe(true);
    const saved = structuredClone(w);
    for (const change of [
      () => delete w.handover_version,
      () => delete w.service_version,
      () => w.players[guest.player_id].budgets.energy = 77,
      () => w.players[guest.player_id].budgets.compute = 0,
      () => w.players[maker.player_id].entered = false,
      () => w.players[maker.player_id].room_id += ".annex",
      () => gen().unclaimed = false,
      () => w.rooms[w.entry_room_id].entities.push({ ...gen(), entity_id:"entity.generator.11111111" }),
      () => delete w.organizations[w.field_service!.org_id].offices,
      () => w.field_service!.operator = helper.player_id,
    ]) {
      change();
      expect(available()).toBe(false);
      await deny(request);
      Object.assign(w,structuredClone(saved));
    }
    w.players[guest.player_id].budgets.energy = 75;
    expect((await run(proposal)).ok).toBe(true);
    expect(available()).toBe(false);
    await deny(request);
    Object.assign(w,structuredClone(saved));
    for (const extra of [{ text:request.arguments.text+"!" }, { text:"Request generator service for entity.generator.00000000" },
        { recipient_id:helper.player_id }, { acting_for:w.field_service!.org_id }])
      await deny({ ...request, arguments:{ ...request.arguments, ...extra } });
    await deny(request,{ ...guest, session_id:"other" });
    const before = structuredClone(w);
    expect(await applyWorldCommand(w,guest,request,async e=>e.event_type!=="MESSAGE_DELIVERED"))
      .toMatchObject({ok:false,error:{code:"SETTLEMENT_FAILED"}});
    expect(w).toEqual(before);
    expect((await run(request)).ok).toBe(true);
    expect(w.players[guest.player_id].budgets.compute).toBe(before.players[guest.player_id].budgets.compute - 1);
    await deny({ ...request, arguments:{ ...request.arguments, recipient_id:helper.player_id } });
    w.seen_idempotency = {};
    w.messages = [];
    noteFieldDelivery(w, result);
    await deny(request);
    expect(available()).toBe(false);
  });

  it("renews at most twice after distinct paid guest draws and confirmed lapses", async () => {
    const { w, run, deny, offers, gen, supply, request, gather } = await serviceTrial();
    noteFieldDelivery(w, await run(supply, maker));
    const initial = structuredClone(w.field_service!);
    const offer = () => offers().find(a => a.verb === "MESSAGE");
    const call = (visit: number) => ({ ...request, request_id:"ask-" + visit, arguments: {
      ...request.arguments, text:request.arguments.text + (visit === 1 ? "" : " visit " + visit),
    } });
    const id = gen().entity_id;
    const draw = (visit: number) => ({ command:"COMMIT", request_id:"power-" + visit,
      arguments:{ operation:"RECHARGE", entity_id:id } });
    w.players[guest.player_id].budgets.energy = 60;
    Reflect.deleteProperty(w.field_service!, "visits");
    await deny(call(1));
    w.field_service = initial;
    for (let visit = 1; visit <= 3; visit++) {
      const cmd = call(visit);
      expect(offer()?.cmd).toBe("MESSAGE " + maker.player_id + " " + cmd.arguments.text);
      await deny(call(visit + 1));
      if (visit !== 1) {
        await deny({...call(visit - 1), request_id:"stale"});
        const chain: typeof initial = structuredClone(w.field_service!);
        w.field_service!.charged = chain.requested;
        await deny(cmd);
        w.field_service = chain;
      }
      const receipt = await run(cmd);
      expect(receipt).toMatchObject({ok:true, settled:true});
      expect(receipt.observation!.affordances!.some(a=>a.verb==="MESSAGE")).toBe(false);
      expect(w.field_service).toMatchObject({visits:visit, generator_id:id, requested:w.sequence});
      expect(w.field_service?.charged).toBeUndefined();
      expect(w.field_service?.lapsed).toBeUndefined();
      if (visit > 1) {
        expect((await run(draw(visit - 1))).ok).toBe(true);
        expect(w.field_service?.charged).toBeUndefined();
      }
      await gather("materials-" + visit, 5);
      expect(await run({...solar("RESTORE",id), request_id:"restore-" + visit}, maker))
        .toMatchObject({ok:true, settled:true});
      if (visit === 1) {
        expect((await run(draw(0), maker)).ok).toBe(true);
        expect(w.field_service?.charged).toBeUndefined();
        expect((await applyWorldCommand(w, guest, draw(visit), async()=>false)).ok).toBe(false);
        expect(w.field_service?.charged).toBeUndefined();
      }
      expect(await run(draw(visit))).toMatchObject({ok:true, settled:true});
      expect(w.field_service?.charged).toBe(w.sequence);
      gen().unclaimed = true;
      expect(offer()).toBeUndefined();
      delete gen().unclaimed;
      const start = w.cycle;
      for (let i=0; i<12; i++) {
        expect(offer()).toBeUndefined();
        for (const p of [maker, helper, guest])
          expect((await run({command:"WAIT",request_id:"cycle-" + (start+i)}, p)).ok).toBe(true);
        const key = guest.player_id + "::" + draw(visit).request_id;
        w.seen_idempotency = { [key]: w.seen_idempotency[key] };
      }
      expect(gen().unclaimed).toBe(true);
      expect(w.field_service?.lapsed).toBeGreaterThan(w.field_service!.charged!);
      Object.assign(w, JSON.parse(JSON.stringify(w)));
    }
    expect(offer()).toBeUndefined();
    await deny(call(4));
  }, 15000);

  it("delivers one private call only after local SUPPLY, across DO restarts", async () => {
    const { w, request, supply, gen } = await serviceTrial();
    const world_id = w.world_id;
    const rows = new Map<string, unknown>([["world", w]]);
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
    const env = { NOEMA_ENV:"test", DEFAULT_WORLD_ID:"local-unused", ISOLATED_WATCH_WORLD_ID:world_id,
      [localField]:true } as unknown as Env;
    let service = new NoemaWorldDO(state, env);
    const send = async (envelope: CommandEnvelope) => (await service.fetch(new Request("https://local.invalid/do/command",{
      method:"POST",body:JSON.stringify({world_id,principal:maker,envelope}),
    }))).json();
    let turn = 0;
    const observe = () => send({ command: "OBSERVE", request_id: "agent-view-" + (++turn) });
    const offer = async () => (await service[localField](guest)).observation!.affordances!.filter(a => a.verb === "MESSAGE");
    expect(await observe()).toMatchObject({ok:true});
    expect(await offer()).toEqual([]);
    expect(await send(supply)).toMatchObject({ok:true,settled:true});
    service = new NoemaWorldDO(state, env);
    expect(await observe()).toMatchObject({ok:true});
    expect(await offer()).toMatchObject([{target_id:maker.player_id,subject_id:gen().entity_id,available:true,requires:{compute:1}}]);
    const result = await service[localField](guest,request);
    expect(result).toMatchObject({ok:true,settled:true,events:[
      {event_type:"MESSAGE",payload:{...request.arguments,cost_paid:{compute:1}}},
      {event_type:"MESSAGE_DELIVERED"},
    ]});
    expect(result.observation!.affordances!.some(a=>a.verb==="MESSAGE")).toBe(false);
    expect(JSON.stringify(await observe())).toContain(request.arguments.text);
    service = new NoemaWorldDO(state, env);
    expect(await observe()).toMatchObject({ok:true});
    expect(await offer()).toEqual([]);
    expect(await service[localField](guest,request)).toEqual(result);
    expect((await service[localField](guest,{...request,request_id:"again"})).ok).toBe(false);
    for (const url of ["watch","watch?before_sequence=10000"]) {
      const response=await service.fetch(new Request("https://local.invalid/do/"+url,{headers:{"x-noema-world-id":world_id}}));
      expect(response.status).toBe(200);
      expect(await response.text()).not.toMatch(/Guest|Request generator service|field_service|MESSAGE_DELIVERED/);
    }
  });

  async function outage() {
    const t = await counter({ travel: true, yard: true });
    const { w, run, deny, gen, gather, wait } = t;
    const quote = (p = maker) => buildObservation(w, p).affordances!.find(a => a.verb === "BUILD" &&
      [plot, project].includes(a.target_id!));
    const restore = solar("RESTORE", gen().entity_id);
    expect(gen().unclaimed).toBe(true);
    expect(quote()).toBeUndefined();
    await deny(survey, maker);
    await gather("rebuild", 5);
    expect(await run(restore, maker)).toMatchObject({ ok: true, settled: true });
    expect(w.yard_need).toEqual({ generator_id: gen().entity_id, owner_id: maker.player_id, restored_cycle: 13 });
    for (let i = 0; i < 12; i++) {
      expect(quote()).toBeUndefined();
      await wait();
    }
    expect(w.yard_need?.lost_cycle).toBe(25);
    expect(gen().unclaimed).toBe(true);
    expect(quote()).toMatchObject({ action: "BUILD", operation: "SURVEY_SITE", target_id: plot,
      target_label: "Solar Yard", direction: "south", requires: { energy: 1, compute: 1 }, available: true });
    w.seen_idempotency = {};
    return { ...t, quote };
  }

  async function handover() {
    const t = await outage();
    const { w, run, deny, gather, quote } = t;
    w.handover_version = "handover/1";
    await deny(survey);
    expect(quote(guest)).toBeUndefined();
    expect(await run(survey, maker)).toMatchObject({ ok: true, settled: true });
    await gather("gantry-material", 5);
    await deny(extend);
    expect(await run(extend, maker)).toMatchObject({ ok: true, settled: true });
    expect(quote(guest)).toMatchObject({ verb: "BUILD", operation: "BUILD_CONTRIBUTE",
      direction: "south", target_id: project, target_label: "solar gantry", available: false,
      requires: { energy: 2, compute: 1, storage: 1 } });
    await deny(finish);
    return t;
  }

  it("accepts only the last paid personal handover and atomically replays its authenticated receipt", async () => {
    const { w, run, deny, gather, quote, settled } = await handover();
    await gather("carry", 1, guest);
    expect(quote(guest)?.available).toBe(true);
    const budgets = w.players[guest.player_id].budgets;
    for (const key of ["energy", "compute", "storage"] as const) {
      const saved = budgets[key];
      budgets[key] = key === "storage" ? -1 : 0;
      await deny(finish);
      budgets[key] = saved;
    }
    const wrong = { ...guest, session_id: "sess.Other" };
    expect(quote(wrong)).toBeUndefined();
    await deny(finish, wrong);
    await deny(finish, { ...guest, scopes: [...guest.scopes, "admin"] });
    await deny(finish, { ...guest, controller_type: "agent" });
    await deny(finish, { ...guest, authentication_context: "jwt" });
    await deny(finish, guest, {});
    await deny(solar("BUILD_CONTRIBUTE", "solar gantry"));
    await deny({ ...finish, command: "COMMIT" });
    await deny({ ...finish, arguments: { ...finish.arguments, acting_for: "org.test" } });
    await deny(solar("DISMANTLE", project));
    for (const key of ["yard_version", "handover_version", "commons_version"] as const) {
      const versions = { [key]: w[key] };
      delete w[key];
      expect(quote(guest)).toBeUndefined();
      await deny(finish);
      Object.assign(w, versions);
    }
    const before = structuredClone(w);
    for (const refused of ["BUDGET_CONSUMED", "ENTITY_UPDATE", "ROOM_COMMISSIONED"]) {
      const result = await applyWorldCommand(w, guest, finish, async e => e.event_type !== refused);
      expect(result).toMatchObject({ ok: false, error: { code: "SETTLEMENT_FAILED" } });
      expect(w).toEqual(before);
    }
    const done = await run(finish);
    expect(done).toMatchObject({ ok: true, settled: true, events: [
      { event_type: "BUDGET_CONSUMED", payload: { reason: "BUILD_CONTRIBUTE", player_id: guest.player_id,
        cost_paid: { energy: 2, compute: 1, storage: 1 } } },
      { event_type: "ENTITY_UPDATE", payload: { entity_id: project, completed: true, actor_id: guest.player_id } },
      { event_type: "ROOM_COMMISSIONED", payload: { room_id: yardId, project_id: project, actor_id: guest.player_id } },
    ] });
    const b = before.players[guest.player_id].budgets;
    expect(w.players[guest.player_id].budgets).toEqual({ ...b, energy: b.energy - 2, compute: b.compute - 1,
      storage: b.storage + 1 });
    expect(w.players[guest.player_id].material_lots).toEqual([]);
    expect(w.rooms[yardId].entities[0].owner_id).toBe(maker.player_id);
    expect(validatePaths(w)).toEqual([]);
    expect(quote(guest)).toBeUndefined();
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const committed = structuredClone({ w, settled });
    expect((await run(finish)).events).toEqual(done.events);
    expect({ w, settled }).toEqual(committed);
    await deny(finish, wrong);
    await deny({ request_id: finish.request_id, command: "WAIT" });
    await deny({ ...finish, request_id: "duplicate" });
    delete w.handover_version;
    await deny(finish);
    const view = buildWatchLive({ world_id: w.world_id, industry_version: w.industry_version,
      foundry_version: w.foundry_version, grid_version: w.grid_version, yard_version: w.yard_version,
      cycle: w.cycle, sequence: w.sequence, rooms: w.rooms,
      players: Object.entries(w.players).map(([player_id,p]) => ({ ...p, player_id })),
      events: done.events!.map(e => ({ ...e, cycle: w.cycle })),
    });
    expect(JSON.stringify(view)).toContain("Solar Yard");
    expect(JSON.stringify(view)).not.toMatch(/Guest|actor_id|player_id|cost_paid|BUDGET_CONSUMED|contributors|session_id|receipt_intent_digest/i);
  });

  it("allows a guest to decline without payment and another resident to finish", async () => {
    const { w, run, deny, gather } = await handover();
    const before = structuredClone(w.players[guest.player_id].budgets);
    expect((await run(leave)).ok).toBe(true);
    expect(w.players[guest.player_id].budgets).toEqual(before);
    expect(w.yard?.phase).toBe("building");
    expect(w.rooms[yardId]).toBeUndefined();
    await deny(finish);
    expect((await run(enter, helper)).ok).toBe(true);
    await gather("assist", 1, helper);
    expect(await run(finish, helper)).toMatchObject({ ok: true, settled: true });
    expect(w.yard?.phase).toBe("open");
  });

  it("commissions one reciprocal Solar Yard with settled work, real traversal and anonymous grid delivery", async () => {
    const { w, run, deny, gather, quote, settled, offers } = await outage();
    const view = (events: Parameters<typeof buildWatchLive>[0]["events"] = []) =>
      buildWatchLive({ world_id: w.world_id, industry_version: w.industry_version, foundry_version: w.foundry_version,
        grid_version: w.grid_version, yard_version: w.yard_version, cycle: w.cycle, sequence: w.sequence, rooms: w.rooms,
        players: Object.entries(w.players).map(([player_id,p]) => ({ ...p, player_id })),
        events: events.map(e => ({ ...e, cycle: w.cycle })),
      });
    const rooms = () => view().rooms as { room_id: string; entities: { label: string; in_progress?: boolean }[] }[];
    const gantry = () => rooms().find(r => r.room_id === w.entry_room_id)!.entities.find(e => e.label === "solar gantry");
    expect((await run(enter, helper)).ok).toBe(true);
    await deny(survey, helper);
    await deny(survey, guest);
    await deny(extend, maker);
    const rollback = async (cmd: CommandEnvelope, p: PlayerPrincipal, refused: string) => {
      const before = structuredClone(w);
      const result = await applyWorldCommand(w, p, cmd, async e => e.event_type !== refused);
      expect(result).toMatchObject({ ok: false, error: { code: "SETTLEMENT_FAILED" } });
      expect(w).toEqual(before);
    };
    await rollback(survey, maker, "SITE_SURVEYED");
    expect((await run(survey, maker)).events).toMatchObject([
      { payload: { reason: "SURVEY_SITE", cost_paid: { energy: 1, compute: 1 } } },
      { event_type: "SITE_SURVEYED", payload: { site_id: plot, direction: "south" } },
    ]);
    expect(quote()).toMatchObject({ operation: "EXTEND", available: false,
      requires: { energy: 6, compute: 3, storage: 5 } });
    await deny(extend, maker);
    await gather("stock", 5);
    await rollback(extend, maker, "ENTITY_CREATE");
    expect((await run(extend, maker)).events).toMatchObject([
      { payload: { reason: "EXTEND", cost_paid: { energy: 6, compute: 3, storage: 5 } } },
      { event_type: "ENTITY_CREATE", payload: { entity_id: project, label: "solar gantry", site_id: plot } },
    ]);
    expect(w.players[maker.player_id].material_lots).toEqual([]);
    expect(gantry()?.in_progress).toBe(true);
    expect(rooms().some(r => r.room_id === yardId)).toBe(false);
    expect(quote(helper)).toMatchObject({ operation: "BUILD_CONTRIBUTE", available: false, direction: "south",
      target_id: project, target_label: "solar gantry", player_id: maker.player_id,
      requires: { energy: 2, compute: 1, storage: 1 } });
    expect(quote()).toBeUndefined();
    await deny(finish, maker);
    await deny(finish, guest);
    await gather("support", 1, helper);
    await deny(solar("CONTRIBUTE", project), helper);
    await deny(solar("BUILD_CONTRIBUTE", "solar gantry"), helper);
    await deny({ ...finish, arguments: { ...finish.arguments, acting_for: "org.test" } }, helper);
    for (const refused of ["BUDGET_CONSUMED", "ENTITY_UPDATE", "ROOM_COMMISSIONED"]) await rollback(finish, helper, refused);
    const done = await run(finish, helper);
    expect(done).toMatchObject({ ok: true, settled: true, events: [
      { payload: { reason: "BUILD_CONTRIBUTE", cost_paid: { energy: 2, compute: 1, storage: 1 } } },
      { payload: { entity_id: project, completed: true } },
      { event_type: "ROOM_COMMISSIONED", payload: { direction: "south", room_id: yardId, project_id: project } },
    ] });
    expect(w.players[helper.player_id].material_lots).toEqual([]);
    expect(gantry()?.in_progress).toBeUndefined();
    expect(w.rooms[yardId].entities[0]).toMatchObject({ entity_id: plant, condition: 100, owner_id: maker.player_id });
    expect(validatePaths(w)).toEqual([]);
    Object.assign(w, JSON.parse(JSON.stringify(w)));
    const count = settled.length;
    expect((await run(finish, helper)).events).toEqual(done.events);
    expect(settled).toHaveLength(count);
    await deny({ ...finish, request_id: "late" }, helper);
    await deny({ ...finish, command: "WAIT" }, helper);
    await deny(finish, { ...helper, scopes: [] });
    await deny({ ...survey, request_id: "again" }, maker);
    const draw = { request_id: "draw", command: "COMMIT", arguments: { operation: "RECHARGE", entity_id: plant } };
    await deny(draw);
    expect(offers().find(a => a.target_id === "south")?.available).toBe(true);
    const draws = [];
    for (const p of [guest, helper]) {
      expect((await run(move("south"), p)).ok).toBe(true);
      const r = await run(draw, p);
      expect(r).toMatchObject({ ok: true, settled: true, events: [{ payload: {
        actor_id: p.player_id, operation: "RECHARGE", entity_id: plant, energy_delta: 4,
      } }] });
      draws.push(...r.events!);
      expect((await run(move("north"), p)).ok).toBe(true);
    }
    expect(w.rooms[yardId].entities[0].condition).toBe(96);
    const f = view(draws);
    const power = (f.rooms as {room_id: string; entities: {power?: unknown}[]}[]).find(r => r.room_id === yardId)!;
    expect(power.entities[0].power).toEqual({ cycle: w.cycle, draws: 2, sequence: draws[1].sequence });
    expect(JSON.stringify(f)).not.toMatch(/Guest|energy_delta|actor_id|RECHARGE|budgets|player_id|infra\.entry\.yard/i);
    w.rooms[yardId].exits[0].hidden = true;
    expect(JSON.stringify(view(draws))).not.toContain('"power":');
  });

  it("expires survey rights and rejects missing history, ownership drift or invalid geometry without charging", async () => {
    const { w, quote, deny, run, wait, gen } = await outage();
    const original = structuredClone(w);
    for (const change of [
      () => delete w.yard_need, () => delete w.yard_version, () => delete w.commons_version,
      () => delete w.paths_version, () => delete w.annex,
      () => w.yard_need!.lost_cycle = 13, () => gen().co_owner_id = helper.player_id,
      () => gen().owner_id = helper.player_id, () => gen().hidden = true,
      () => w.rooms[w.entry_room_id].exits.push({ direction: "south", to_room_id: "room.archive" }),
      () => w.rooms["room.archive"].exits = [],
      () => w.rooms["room.archive"].entities.push({ ...gen(), entity_id: plant }),
      () => { for (let i=0;i<22;i++) w.rooms["extra"+i]={ ...w.rooms["room.archive"], room_id:"extra"+i }; },
    ]) {
      change();
      expect(quote()).toBeUndefined();
      await deny(survey, maker);
      Object.assign(w, structuredClone(original));
      for (const id of Object.keys(w.rooms)) if (id.startsWith("extra")) delete w.rooms[id];
    }
    expect((await run(survey, maker)).ok).toBe(true);
    for (let i=0;i<3;i++) await wait();
    expect(quote()?.operation).toBe("SURVEY_SITE");
    await deny(extend, maker);
    await deny({ ...survey, request_id:"wrong" }, { ...maker, scopes: [] });
  });
});
