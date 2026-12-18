import { type PlayerPrincipal, type TradeDelivery } from "../types";
import { type OpenTrade, type PlayerRuntime } from "../actions";
import { isHiddenRoom, isHiddenEntity } from "../construction";
import { ITEM_REPAIR_WORKSHOP, occupiedCargoExcludingItems } from "../items";
import { spendOrigin, spendLot, consumeGenericCargoLots, reconcileMaterialLots, totalMaterialLots } from "../lots";
import { spendPersonalCargoLots } from "../trade-materials";
import { consumeCargo } from "../cargo";
import { reservedCargoFor } from "../world-action-trade";
import { isIndustryTrial } from "../annex";
import { roomEntities } from "./rooms";
import { type RoomState, type WorldRuntime } from "./runtime";
export function cooperativeService(w: WorldRuntime): boolean {
  return w.world_id === "test.hosted-canonical.ewm-cutover" && w.service_version === "coop/1";
}

// Personal REPAIR and RESTORE have already checked reservations and capacity.
export function consumeMaintenanceCargo(w: WorldRuntime, id: string, pl: PlayerRuntime, units: number, cap: number) {
  if (units > 0) {
    const occupied = occupiedCargoExcludingItems(pl.budgets.storage, w.items, id);
    if (isIndustryTrial(w)) {
      spendPersonalCargoLots(pl, occupied, units);
    } else {
      const lots = reconcileMaterialLots(pl.material_lots, occupied, pl.lot_grades?.storage || "SOUND");
      pl.material_lots = consumeGenericCargoLots(lots, units).lots;
    }
  }
  consumeCargo(pl.budgets, units, cap);
  if (!isIndustryTrial(w) || !units) {
    const remaining = occupiedCargoExcludingItems(pl.budgets.storage, w.items, id);
    pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
    pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
  }
}

export function foundryTrial(w: WorldRuntime) {
  return isIndustryTrial(w) && w.foundry_version === "foundry/1";
}

/** Fresh isolated genesis extension, never an action, migration or stock refill. */
export function installFoundry(w: WorldRuntime): boolean {
  if (!foundryTrial(w) || w.cycle !== 0 || w.sequence !== 0 || Object.keys(w.players).length ||
      w.entry_room_id !== "room.civic-exchange") return false;
  const entry = w.rooms[w.entry_room_id];
  const transit = w.rooms["room.transit-ring"];
  const foundry = w.rooms["room.foundry-corridor"];
  const connects = (room: RoomState, direction: string, destination: RoomState) => {
    const matches = room.exits.filter(e => e.direction.toLowerCase() === direction);
    return matches.length === 1 && !matches[0].hidden && matches[0].direction === direction &&
      matches[0].to_room_id === destination.room_id;
  };
  if (!entry || !transit || !foundry || entry.room_id !== w.entry_room_id ||
      transit.room_id !== "room.transit-ring" || foundry.room_id !== "room.foundry-corridor" ||
      [entry, transit, foundry].some(isHiddenRoom) || !connects(entry, "east", transit) ||
      !connects(transit, "west", entry) || !connects(transit, "north", foundry) ||
      !connects(foundry, "south", transit) || foundry.entities.some(e => e.stock_resource) ||
      Object.values(w.rooms).some(r => r.entities.some(e => e.entity_id === "entity.foundry-ore"))) return false;
  foundry.entities.push({
    entity_id: "entity.foundry-ore", entity_type: "NODE", label: "ferrous seam", condition: 100,
    stock_resource: "materials", stock_amount: 6, max_stock: 6, regen_rate: 1,
  });
  return true;
}

export function gridTrial(w: WorldRuntime) {
  return foundryTrial(w) && w.grid_version === "grid/1";
}

export function fieldToolCare(w: WorldRuntime) {
  return w.participation_version === "field/1" && foundryTrial(w);
}

// In this trial typed lots already exist. Never turn untracked occupancy
// (or a worn tool's own bulk) into a repair payment via legacy reconciliation.
export function fieldRepairCargo(w: WorldRuntime, id: string) {
  const actor = w.players[id];
  if (!actor?.entered || (actor.disabled_until_cycle ?? 0) > w.cycle || !actor.room_id ||
      w.rooms[actor.room_id]?.room_id !== actor.room_id ||
      ![actor.budgets.storage, actor.budgets.compute, actor.budgets.energy].every(n => Number.isSafeInteger(n) && n >= 0))
    return false;
  const units = occupiedCargoExcludingItems(actor.budgets.storage, w.items, id);
  return totalMaterialLots(actor.material_lots) === units &&
    units - reservedCargoFor(w, id) >= ITEM_REPAIR_WORKSHOP.lot_cost;
}

// Entity normalization rewrites the room and discards tag-only visibility.
// In the contact study, a remote lookup must preserve that boundary.
export function attestationEntities(w: WorldRuntime, r: RoomState) {
  if (w.yard_contact_version !== "yard-contact/1") return roomEntities(r);
  return roomEntities({ ...r, entities: r.entities.filter(e => !isHiddenEntity(e)) });
}

const DELIVERY_LIMIT = 8;

export function recordPersonalDelivery(w: WorldRuntime, t: OpenTrade, sequence: number) {
  if (w.trade_delivery_version !== "trade-delivery/1" || w.unsettled.length ||
      t.status !== "SETTLED" || t.acting_for || t.office_id || t.proposer_id === t.counterparty_id ||
      sequence !== w.sequence) return;
  const history = w.trade_deliveries ??= {};
  for (const id of [t.proposer_id, t.counterparty_id]) {
    const prior = history[id] ?? [];
    history[id] = [...prior.slice(1 - DELIVERY_LIMIT), {
      trade_id: t.trade_id, proposer_id: t.proposer_id, counterparty_id: t.counterparty_id,
      offered: { ...t.offered }, requested: { ...t.requested }, sequence, cycle: w.cycle,
    }];
  }
}

export function personalDeliveries(w: WorldRuntime, principal: PlayerPrincipal): TradeDelivery[] {
  const id = principal.player_id;
  const owner = w.players[id];
  if (!owner?.entered || owner.lifecycle_status !== "ACTIVE" ||
      owner.controller_type !== principal.controller_type ||
      !principal.scopes?.includes("noema.world.observe") ||
      (principal.world_id !== undefined && principal.world_id !== w.world_id)) return [];
  const records = w.trade_deliveries?.[id] ?? [];
  return records.slice(-DELIVERY_LIMIT).filter(r =>
    (r.proposer_id === id || r.counterparty_id === id) &&
    r.sequence <= w.sequence && r.cycle <= w.cycle
  ).map(({trade_id, proposer_id, counterparty_id, offered, requested, sequence, cycle}) => ({
    trade_id, proposer_id, counterparty_id, offered: { ...offered }, requested: { ...requested }, sequence, cycle,
  }));
}
