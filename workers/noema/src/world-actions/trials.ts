import { type PlayerRuntime } from "../actions";
import { occupiedCargoExcludingItems } from "../items";
import { spendOrigin, spendLot, consumeGenericCargoLots, reconcileMaterialLots } from "../lots";
import { spendPersonalCargoLots } from "../trade-materials";
import { consumeCargo } from "../cargo";
import { isIndustryTrial } from "../annex";
import { type WorldRuntime } from "./runtime";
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
