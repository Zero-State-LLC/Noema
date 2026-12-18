import { describe, expect, it } from "vitest";
import { buildWatchLive, phraseWatchEvent } from "../src/watch-live";
import type { PlayerPrincipal } from "../src/types";
import type { MaterialLot } from "../src/lots";
import { applyWorldCommand, buildObservation, type WorldRuntime } from "../src/world-actions";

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

const proposer = resident("quartz");
const buyer = resident("feldspar");
const ore: MaterialLot = {
  material: "FERROUS_ORE", grade: "REFINED", amount: 2, origin_room_id: "room.foundry-corridor",
};
const cell: MaterialLot = {
  material: "SILICA_CELL", grade: "WORN", amount: 1, origin_room_id: "room.generator-hall",
};

async function offer(offered: Record<string, number>, requested: Record<string, number>) {
  const w: WorldRuntime = {
    world_id: "test.hosted-canonical.lots", cycle: 1, sequence: 0, entry_room_id: "room.hub",
    rooms: { "room.hub": { room_id: "room.hub", name: "Exchange", description: "Hall.", exits: [], entities: [] } },
    players: {}, messages: [], trades: {}, organizations: {}, seen_idempotency: {}, unsettled: [],
  };
  let settlements = 0;
  const settle = async () => { settlements++; return true; };
  for (const [person, lot] of [[proposer, ore], [buyer, cell]] as const) {
    const entry = await applyWorldCommand(w, person, { command: "ENTER_WORLD", request_id: "enter" }, settle);
    expect(entry.ok).toBe(true);
    const p = w.players[person.player_id];
    p.budgets.storage = 16 - lot.amount;
    p.material_lots = [{ ...lot }];
    p.lot_grades = { storage: lot.grade };
    p.lot_origins = { storage: { room_id: lot.origin_room_id!, room_name: "Source", producer_id: person.player_id } };
  }
  const proposal = await applyWorldCommand(w, proposer, {
    request_id: "offer", command: "TRADE", arguments: {
      phase: "propose", counterparty_id: buyer.player_id, offered, requested,
    },
  }, settle);
  expect(proposal.ok).toBe(true);
  const [trade] = Object.values(w.trades);
  const seller = w.players[proposer.player_id];
  const recipient = w.players[buyer.player_id];
  expect(seller.material_lots).toEqual([ore]);
  expect(recipient.material_lots).toEqual([cell]);
  const accept = () => applyWorldCommand(w, buyer, {
    request_id: "accept", command: "TRADE", arguments: { phase: "accept", trade_id: trade.trade_id },
  }, settle);
  const snapshot = () => structuredClone({
    // Presence timestamps may refresh even on rejection. Compare all economic state.
    players: Object.values(w.players).map(({ budgets, material_lots, lot_grades, lot_origins }) =>
      ({ budgets, material_lots, lot_grades, lot_origins })),
    trades: w.trades, sequence: w.sequence, settlements,
  });
  return { seller, recipient, accept, snapshot, w, settle };
}

describe("Personal material trade settlement", () => {
  it("exchanges each pack's original lots, grades and origins exactly once", async () => {
    const { seller, recipient, accept, snapshot } = await offer({ storage: 2 }, { storage: 1 });
    const first = await accept();
    expect(first).toMatchObject({ ok: true, settled: true });
    const after = snapshot();
    expect((await accept()).events).toEqual(first.events);
    expect(snapshot()).toEqual(after);
    expect(seller.budgets.storage).toBe(15);
    expect(recipient.budgets.storage).toBe(14);
    expect(seller.material_lots).toEqual([cell]);
    expect(recipient.material_lots).toEqual([ore]);
    expect(seller.lot_grades?.storage).toBe(cell.grade);
    expect(recipient.lot_grades?.storage).toBe(ore.grade);
    expect(seller.lot_origins?.storage?.room_id).toBe(cell.origin_room_id);
    expect(recipient.lot_origins?.storage?.room_id).toBe(ore.origin_room_id);
  });

  it("splits offered cargo without changing the origin of either half", async () => {
    const { seller, recipient, accept } = await offer({ storage: 1 }, { energy: 1 });
    expect(await accept()).toMatchObject({ ok: true, settled: true });
    const half = { ...ore, amount: 1 };
    expect(seller.material_lots).toEqual([half]);
    expect(recipient.material_lots).toHaveLength(2);
    expect(recipient.material_lots).toEqual(expect.arrayContaining([half, cell]));
    expect(seller.budgets.storage).toBe(15);
    expect(recipient.budgets.storage).toBe(14);
  });

  it("preserves the reservation, both packs and ledger on insufficient requested cargo", async () => {
    const { accept, snapshot } = await offer({ storage: 2 }, { storage: 2 });
    const before = snapshot();
    expect(await accept()).toMatchObject({ ok: false, error: { code: "BUDGET_EXCEEDED" } });
    expect(snapshot()).toEqual(before);
  });

  it("does not replace spoiled offered cargo with incoming payment", async () => {
    const { seller, accept, snapshot } = await offer({ storage: 2 }, { storage: 1 });
    seller.budgets.storage += 1;
    seller.material_lots = [{ ...ore, amount: 1 }];
    const before = snapshot();
    expect(await accept()).toMatchObject({ ok: false, error: { code: "BUDGET_EXCEEDED" } });
    expect(snapshot()).toEqual(before);
  });

  it("releases only this offer's claim when checking the proposer's remaining cargo", async () => {
    const { seller, accept, snapshot, w, settle } = await offer({ storage: 1 }, { storage: 1 });
    const second = await applyWorldCommand(w, proposer, {
      request_id: "second", command: "TRADE", arguments: {
        phase: "propose", counterparty_id: buyer.player_id, offered: { storage: 1 }, requested: { energy: 1 },
      },
    }, settle);
    expect(second.ok).toBe(true);
    seller.budgets.storage += 1;
    seller.material_lots = [{ ...ore, amount: 1 }];
    const before = snapshot();
    expect(await accept()).toMatchObject({ ok: false, error: { code: "BUDGET_EXCEEDED" } });
    expect(snapshot()).toEqual(before);
  });

  it("does not spend cargo reserved on another open offer", async () => {
    const { w, settle, accept, snapshot } = await offer({ energy: 1 }, { storage: 1 });
    const reservation = await applyWorldCommand(w, buyer, {
      request_id: "hold", command: "TRADE", arguments: {
        phase: "propose", counterparty_id: proposer.player_id, offered: { storage: 1 }, requested: { compute: 1 },
      },
    }, settle);
    expect(reservation.ok).toBe(true);
    const before = snapshot();
    expect(await accept()).toMatchObject({ ok: false, error: { code: "BUDGET_EXCEEDED" } });
    expect(snapshot()).toEqual(before);
  });

  it("preserves unknown origins and reconciles an untyped legacy pack", async () => {
    const { seller, recipient, accept } = await offer({ storage: 2 }, { energy: 1 });
    seller.material_lots = undefined;
    seller.lot_origins = undefined;
    expect(await accept()).toMatchObject({ ok: true, settled: true });
    expect(seller.material_lots).toEqual([]);
    expect(seller.lot_grades?.storage).toBeUndefined();
    expect(recipient.material_lots).toContainEqual({material:"SALVAGE_COMPOSITE",grade:"REFINED",amount:2});
    expect(recipient.lot_origins?.storage).toBeUndefined();
    expect(recipient.lot_grades?.storage).toBe("WORN");
  });
});

describe("Acknowledgement of the full personal exchange", () => {
  // The sink may reject any subset of the handshake and transfer legs.
  // Preserve the original receipt and queue only the missing acknowledgements.
  it.each([0, 1, 2, 3, 4, 5, 6, 7])("reports the original result on replay (denial mask %i)", async mask => {
    const { w, seller, recipient } = await offer({ energy: 1 }, { storage: 3 });
    recipient.material_lots = [{ ...cell, amount: 3 }];
    recipient.budgets.storage = 13;
    const [trade] = Object.values(w.trades);
    expect(trade.reserved).toEqual({ energy: 1 });
    const command = { request_id: "exchange", command: "TRADE", arguments: { phase: "accept", trade_id: trade.trade_id } };
    const acknowledgements: string[] = [];
    const apply = (world: WorldRuntime) => applyWorldCommand(world, buyer, command, async e => {
      const index = acknowledgements.length;
      acknowledgements.push(e.event_id);
      return (mask & (1 << index)) === 0;
    });
    const result = await apply(w);
    expect(result).toMatchObject({ ok: true, settled: mask === 0, events: [
      { event_type: "TRADE_ACCEPTED", payload: { accepted_by: buyer.player_id } },
      { event_type: "RESOURCE_TRANSFER", payload: { leg: "requested", resources: { storage: 3 } } },
      { event_type: "RESOURCE_TRANSFER", payload: { leg: "offered", resources: { energy: 1 } } },
    ] });
    expect(result.observation?.consequence).toBe(mask === 0
      ? `Trade ${trade.trade_id} settled.` : `Trade ${trade.trade_id} settlement pending.`);
    const ids = result.events!.map(e => e.event_id);
    expect(acknowledgements).toEqual(ids);
    const missing = result.events!.filter((_, index) => mask & (1 << index));
    expect(w.unsettled).toMatchObject(missing.map(e => ({ ...e, player_id: buyer.player_id })));
    expect(recipient.material_lots).toEqual([]);
    expect(seller.material_lots).toContainEqual({ ...cell, amount: 3 });
    const restored = JSON.parse(JSON.stringify(w)) as WorldRuntime;
    const original = structuredClone(restored.seen_idempotency[buyer.player_id + "::exchange"]);
    const before = structuredClone({ trades: restored.trades, unsettled: restored.unsettled, sequence: restored.sequence });
    expect(await apply(restored)).toEqual(original);
    expect(acknowledgements).toEqual(ids);
    expect(restored).toMatchObject(before);
    expect(restored.players[buyer.player_id].budgets).toEqual(recipient.budgets);
    expect(restored.players[proposer.player_id].material_lots).toEqual(seller.material_lots);
  });
});

it("reports public acceptance without assuming all settlement legs succeeded", () => {
  expect(phraseWatchEvent({ event_type: "TRADE_ACCEPTED", sequence: 8 }, {}))
    .toBe("A player accepted a trade");
});

describe("Private trade-delivery/1 history", () => {
  const marker = "trade-delivery/1";
  const offered = { storage: 2 }, requested = { compute: 1 };
  const latest = (w: WorldRuntime, p: PlayerPrincipal) => buildObservation(w, p).trade_deliveries;

  it("publishes both legs only to the two parties and survives persistence and retries", async () => {
    const {w, accept, settle} = await offer(offered, requested);
    expect(buildObservation(w, proposer)).not.toHaveProperty("trade_deliveries");
    w.trade_delivery_version = marker;
    expect(latest(w, proposer)).toEqual([]);
    const [trade] = Object.values(w.trades);
    const outsider = resident("mica");
    await applyWorldCommand(w, outsider, { command: "ENTER_WORLD", request_id: "enter" }, settle);
    const result = await accept();
    const sequence = result.events!.at(-1)!.sequence;
    const item = { trade_id: trade.trade_id, proposer_id: proposer.player_id, counterparty_id: buyer.player_id,
      offered, requested, cycle: w.cycle, sequence };
    expect(result.observation?.trade_deliveries).toEqual([item]);
    expect(latest(w, proposer)).toEqual([item]);
    expect(buildObservation(w, proposer).trades).toEqual([]);
    expect(latest(w, outsider)).toEqual([]);
    expect(latest(w, {...buyer, world_id: "test.other"})).toEqual([]);
    expect(latest(w, {...buyer, scopes: []})).toEqual([]);
    const restored: WorldRuntime = JSON.parse(JSON.stringify(w));
    const again = await applyWorldCommand(restored, buyer, {
      request_id: "accept", command: "TRADE", arguments: { phase: "accept", trade_id: trade.trade_id },
    }, async () => { throw Error("duplicate settlement"); });
    expect(again.observation?.trade_deliveries).toEqual([item]);
    expect(latest(restored, buyer)).toEqual([item]);
    expect(latest(restored, proposer)).toEqual([item]);
    // References do not cross a personal observation, the trade or the other party's history.
    latest(w,buyer)![0].requested.compute = 100;
    result.observation!.trade_deliveries![0].offered.storage = 50;
    trade.offered.storage = 13;
    expect(latest(w,buyer)).toEqual([item]);
    expect(latest(w,proposer)).toEqual([item]);
    w.trade_deliveries![buyer.player_id][0].offered.storage = 88;
    expect(latest(w, proposer)).toEqual([item]);
    const frame = { world_id: w.world_id, cycle: w.cycle, sequence: w.sequence, rooms: w.rooms,
      players: [], events: result.events!, trade_deliveries: w.trade_deliveries, trade_delivery_version: marker };
    const watch = buildWatchLive(frame);
    expect(JSON.stringify(watch)).not.toMatch(/trade_deliveries|trade_delivery_version|trade\.\d+|counterparty_id/);
    restored.sequence--;
    expect(latest(restored, proposer)).toEqual([]);
  });

  it("does not retroactively credit legacy exchanges", async () => {
    const {w, accept} = await offer(offered, requested);
    const result = await accept();
    expect(result.observation).not.toHaveProperty("trade_deliveries");
    expect(w).not.toHaveProperty("trade_deliveries");
    w.trade_delivery_version = marker;
    expect(latest(w, buyer)).toEqual([]);
  });

  it.each([0,1,2])("withholds delivery on acknowledgement failure at index %i", async index => {
    const {w} = await offer(offered,requested);
    w.trade_delivery_version = marker;
    const trade_id = Object.keys(w.trades)[0];
    let i = 0;
    const response = await applyWorldCommand(w,buyer,{
      request_id:"denial",command:"TRADE",arguments:{phase:"accept",trade_id},
    },async()=>i++ !== index);
    expect(i).toBe(3);
    expect(response.settled).toBe(false);
    expect(response.observation?.trade_deliveries).toEqual([]);
    expect(latest(w,proposer)).toEqual([]);
    expect(w.trade_deliveries).toBeUndefined();
  });

  it("does not certify a transfer with earlier unsettled events", async()=>{
    const {w,accept} = await offer(offered,requested);
    w.trade_delivery_version = marker;
    await applyWorldCommand(w, resident("unresolved"), { command:"ENTER_WORLD", request_id:"enter" },async()=>false);
    expect(w.unsettled.length).toBe(1);
    expect((await accept()).ok).toBe(true);
    expect(latest(w,proposer)).toEqual([]);
  });

  it.each(["proposer", "counterparty"])("excludes represented work by the %s", async side => {
    const {w, settle} = await offer(offered,requested);
    w.trade_delivery_version = marker;
    const grant = {acting_for:"org.guild",office_id:"office.guild"};
    const holder = side === "proposer" ? proposer : buyer;
    w.organizations[grant.acting_for] = {
      org_id:grant.acting_for, name:"Guild", charter:"Trade", status:"ACTIVE",
      creator_id:holder.player_id, members:[], created_cycle:0,
      treasury:{energy:5,compute:5,storage:0,influence:0,attention:0},
      offices: { [grant.office_id]: {
        office_id:grant.office_id, institution_id:grant.acting_for, display_name:"Trade",
        status:"OCCUPIED", holder_player_id:holder.player_id, authority_profile:"OPERATE_RESOURCE_ACCOUNT",
        created_cycle:0, history:[],
      }},
    };
    const proposal = await applyWorldCommand(w,proposer,{
      command:"TRADE",request_id:"institutional",arguments:{
        phase:"propose",counterparty_id:buyer.player_id,offered:{energy:1},requested:{compute:1},
        ...(side==="proposer" ? grant : {}),
      },
    },settle);
    expect(proposal.ok).toBe(true);
    const accepted = await applyWorldCommand(w,buyer,{
      command:"TRADE",request_id:"institutional-accept",arguments:{
        phase:"accept",trade_id:proposal.events![0].payload!.trade_id,
        ...(side==="counterparty" ? grant : {}),
      },
    },settle);
    expect(accepted).toMatchObject({ok:true,settled:true});
    expect(w.trade_deliveries).toBeUndefined();
    expect(latest(w,buyer)).toEqual([]);
    expect(latest(w,proposer)).toEqual([]);
  });

  it("keeps the newest eight by sequence even within one cycle", async () => {
    const {w,accept,settle}=await offer(offered,requested);
    w.trade_delivery_version = marker;
    const first=await accept();
    const ids=[first.events!.at(-1)!.sequence];
    for(let i=0;i<10;i++){
      const proposal=await applyWorldCommand(w,proposer,{
        command:"TRADE",request_id:"proposal."+i,arguments:{
          phase:"propose",counterparty_id:buyer.player_id,offered:{energy:1},requested:{compute:1},
        },
      },settle);
      expect(proposal.ok).toBe(true);
      const trade_id=proposal.events![0].payload!.trade_id;
      const result=await applyWorldCommand(w,buyer,{
        command:"TRADE",request_id:"accept."+i,arguments:{phase:"accept",trade_id},
      },settle);
      expect(result.settled).toBe(true);
      ids.push(result.events!.at(-1)!.sequence);
    }
    for(const p of [buyer,proposer]){
      expect(w.trade_deliveries![p.player_id]).toHaveLength(8);
      expect(latest(w,p)!.map(r=>r.sequence)).toEqual(ids.slice(-8));
    }
  });
});
