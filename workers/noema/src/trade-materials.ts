import type { PlayerRuntime } from "./actions";
import {
  consumeGenericCargoLots, mixGrade, normalizeMaterialLots, reconcileMaterialLots, totalMaterialLots,
  type LotGrade, type LotOrigin, type MaterialLot,
} from "./lots";

type Pack = Pick<PlayerRuntime, "material_lots" | "lot_grades" | "lot_origins">;

function split(pack: Pack, occupied: number, units: number) {
  const before = reconcileMaterialLots(pack.material_lots, occupied, pack.lot_grades?.storage);
  const { lots, consumed } = consumeGenericCargoLots(before, units);
  // Generic consumption discards origin. Match the same normalized bucket
  // so a partial delivery retains the source of both halves.
  const sent = consumed.map(part => {
    const source = before.find(l => l.material === part.material && l.grade === part.grade)!;
    return { ...source, amount: part.amount };
  });
  return { lots, sent, origin: pack.lot_origins?.storage };
}

type Split = ReturnType<typeof split>;

function merge(retained: Split, incoming: Split) {
  const source = retained.lots.length ? retained.origin : incoming.origin;
  const mixed = retained.lots.length && incoming.sent.length &&
    (retained.origin?.room_id !== incoming.origin?.room_id ||
     retained.origin?.producer_id !== incoming.origin?.producer_id);
  return summarize([...retained.lots, ...incoming.sent], mixed ? undefined : source);
}

function summarize(all: MaterialLot[], source?: LotOrigin) {
  const lots = normalizeMaterialLots(all);
  let count = 0;
  let grade: LotGrade | undefined;
  for (const lot of lots) {
    // A mixed known/unknown origin cannot support an attribution.
    if (all.some(p => p.material === lot.material && p.grade === lot.grade && !p.origin_room_id)) {
      delete lot.origin_room_id;
    }
    grade = mixGrade(count, grade, lot.amount, lot.grade);
    count += lot.amount;
  }
  const origin = count && source && lots.every(l => l.origin_room_id === source.room_id)
    ? { ...source } : undefined;
  return { lots, grade, origin };
}

function install(pack: Pack, next: ReturnType<typeof summarize>) {
  pack.material_lots = next.lots;
  pack.lot_grades = { ...pack.lot_grades };
  pack.lot_origins = { ...pack.lot_origins };
  if (next.grade) pack.lot_grades.storage = next.grade;
  else delete pack.lot_grades.storage;
  if (next.origin) pack.lot_origins.storage = next.origin;
  else delete pack.lot_origins.storage;
}

/** A harvest increases cargo while decreasing free storage. Avoid inferring the
 * previous amount or producer from the free-slot balance. */
export function creditPersonalCargoLot(pack: Pack, occupied: number, lot: MaterialLot, origin?: LotOrigin): void {
  const prior = summarize(pack.material_lots ?? [], pack.lot_origins?.storage);
  const known = totalMaterialLots(prior.lots);
  const lots = known > occupied ? reconcileMaterialLots(prior.lots, occupied) : prior.lots;
  // Keep untyped legacy units unattributed even if their bucket also has known lots.
  if (known < occupied) lots.push({
    material: "SALVAGE_COMPOSITE", grade: pack.lot_grades?.storage ?? "SOUND", amount: occupied - known,
  });
  const same = known === occupied && prior.origin?.room_id === origin?.room_id &&
    prior.origin?.producer_id === origin?.producer_id;
  install(pack, summarize([...lots, lot], !occupied || same ? origin : undefined));
}

/** Recompute metadata after a typed operation already changed the lots and free slots. */
export function refreshCargoSummary(pack: Pack): void {
  install(pack, summarize(pack.material_lots ?? [], pack.lot_origins?.storage));
}

/** Account for a personal cargo debit using occupancy before the storage change. */
export function spendPersonalCargoLots(pack: Pack, occupied: number, units: number): void {
  const before = reconcileMaterialLots(pack.material_lots, occupied, pack.lot_grades?.storage);
  const { lots } = consumeGenericCargoLots(before, units);
  install(pack, summarize(lots, pack.lot_origins?.storage));
}

/** Called after capacity and reservation checks, before budgets move.
 * Both legs draw only from pre-trade holdings. Apply after both moves succeed. */
export function planPersonalCargoTrade(
  seller: Pack, sellerCargo: number, offered: number,
  buyer: Pack, buyerCargo: number, requested: number,
): () => void {
  const a = split(seller, sellerCargo, offered);
  const b = split(buyer, buyerCargo, requested);
  const sellerNext = merge(a, b);
  const buyerNext = merge(b, a);
  return () => {
    install(seller, sellerNext);
    install(buyer, buyerNext);
  };
}
