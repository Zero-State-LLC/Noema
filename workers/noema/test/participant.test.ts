import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, buildObservation, installFoundry, type WorldRuntime } from "../src/world-actions";
import type { CommandEnvelope, PlayerPrincipal } from "../src/types";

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

  async function counter() {
    const t = await trial();
    const { w, run, offers } = t;
    Object.assign(w, { industry_version: "industry/1", foundry_version: "foundry/1",
      grid_version: "grid/1", counter_version: "counter/1" });
    expect(installFoundry(w)).toBe(true);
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
    for (let i = 0; i < 13; i++) {
      expect(menu()).toEqual([]);
      await wait();
    }
    expect(gen().unclaimed).toBe(true);
    w.seen_idempotency = {}; // Earlier fixture commands are already acknowledged by the host.
    const proposal = trade("offer", terms(w.cycle));
    expect(menu()).toMatchObject([{ action: "TRADE", verb: "TRADE", target_id: maker.player_id,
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
});
