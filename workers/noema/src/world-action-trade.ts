import { recordPersonalDelivery } from "./world-actions/trials";
import {
  COSTS,
  MAX_INFLUENCE,
  canPay,
  creditBoundedInfluence,
  debit,
  sanitizeTradeAmounts,
  titleCaseLabel,
  type Budgets,
  type CanonicalAction,
  type EntityRuntime,
  type OpenTrade,
} from "./actions";
import { creditCommitmentDelivery, hasPreferentialTrade } from "./diplomacy";
import { applyPracticeCredits, brokerWaivesCaution, ARTIFICER_TRACK } from "./practice";
import { mutationGroundingOk } from "./signal";
import {
  bumpImage,
  justifiedPunish,
  markQuarantine,
  noteConduct,
  noteGroundedProtocol,
  refreshSecondOrder,
  signalQuarantineMessage,
} from "./reputation";
import { activeFocusTrackIds } from "./focus";
import {
  creditAcceptedTrade,
  liveHostileToward,
  liveInstitutionHostileToward,
  liveInstitutionReliableToward,
  liveReliableToward,
  tradeCautionCost,
} from "./social-memory";
import {
  REPAIR_PROFILE,
  TRADE_PROFILE,
  emptyTreasury,
  ensureTreasury,
  occupiedOfficesFor,
  resolveInstitutionGrant,
  resolveOfficeConflict,
} from "./offices";
import { defaultEmergencyTemplates, resolveEmergencyFor, type EmergencyScope } from "./emergency";
import {
  STALL_DISCRETE_ITEMS_CAP,
  STALL_MAX_FILLS_PER_LISTING,
  STALL_MAX_OPEN_LISTINGS,
  STALL_MIN_OPERATIONAL_CONDITION,
  STALL_PER_RESOURCE_CAP,
  STALL_TOTAL_LOTS_CAP,
  WS02_EMERGENCY_SWAPS,
  allocateListingId,
  depositLotIntoStall,
  emptyStallState,
  roomHasSupersedingStall,
  sanitizeBarterAsset,
  selectMatchingItem,
  selectPlayerItemForAsset,
  stallEscrowedItems,
  stallHasFullReserve,
  summarizeAsset,
  withdrawLotFromStall,
  type BarterStallState,
  type ShopListing,
} from "./shops";
import {
  consumeGenericCargoLots,
  consumeMaterialLots,
  creditLot,
  creditMaterialLot,
  creditOrigin,
  reconcileMaterialLots,
  spendLot,
  spendOrigin,
  totalMaterialLots,
} from "./lots";
import {
  CARGO_RIG_CAPACITY_BONUS,
  carriedItemBulk,
  createCraftedItem,
  effectiveStorageCapacity,
  equippedItemsMap,
  isItemOperational,
  itemBulk,
  itemEntityCreatePayload,
  itemEntityUpdatePayload,
  occupiedCargoExcludingItems,
  type PortableItem,
} from "./items";
import {
  applyTradeStorage,
  canConsumeCargo,
  consumeCargo,
  ENERGY_GRANT,
  reservedCargoFromTrades,
} from "./cargo";
import { infraClassOf, isHiddenRoom } from "./construction";
import { type CommandResult } from "./types";
import { fail, recordPractice, success, unknownAction } from "./world-actions/results";
import { type WorldRuntime } from "./world-actions/runtime";
import { roomEntities, findEntity, isConstructSteward } from "./world-actions/rooms";
import { noteInstitutionPulse } from "./world-action-institutions";
import { planPersonalCargoTrade } from "./trade-materials";
import { type CommandContext } from "./world-actions/events";

export function reservedCargoFor(w: WorldRuntime, playerId: string): number {
  return reservedCargoFromTrades(Object.values(w.trades || {}), playerId);
}

function tradeStorageFail(
  request_id: string,
  result: { ok: false; code: "GIVER_NOT_CARRYING" | "RECEIVER_FULL" },
): CommandResult {
  return fail(
    request_id,
    "BUDGET_EXCEEDED",
    result.code === "GIVER_NOT_CARRYING"
      ? "You are not carrying that."
      : "They do not have enough free storage.",
  );
}

/** Player packs use cargo occupancy; institution treasuries are vault integers. */
function moveTradeStorage(
  giver: { storage?: number },
  receiver: { storage?: number },
  n: number,
  giverIsPack: boolean,
  receiverIsPack: boolean,
  giverCap?: number,
  giverItemBulk = 0,
): { ok: true } | { ok: false; code: "GIVER_NOT_CARRYING" | "RECEIVER_FULL" } {
  const amt = Math.max(0, Math.floor(n));
  if (amt <= 0) return { ok: true };
  if (giverIsPack && receiverIsPack) return applyTradeStorage(giver, receiver, amt, giverCap, giverItemBulk);
  if (giverIsPack) {
    if (!canConsumeCargo(giver.storage ?? 0, amt, 0, giverCap, giverItemBulk)) {
      return { ok: false, code: "GIVER_NOT_CARRYING" };
    }
    consumeCargo(giver, amt, giverCap);
    receiver.storage = Math.max(0, Math.floor(receiver.storage ?? 0)) + amt;
    return { ok: true };
  }
  const gs = Math.max(0, Math.floor(giver.storage ?? 0));
  if (gs < amt) return { ok: false, code: "GIVER_NOT_CARRYING" };
  if (receiverIsPack) {
    const rs = Math.max(0, Math.floor(receiver.storage ?? 0));
    if (rs < amt) return { ok: false, code: "RECEIVER_FULL" };
    giver.storage = gs - amt;
    receiver.storage = rs - amt;
    return { ok: true };
  }
  giver.storage = gs - amt;
  receiver.storage = Math.max(0, Math.floor(receiver.storage ?? 0)) + amt;
  return { ok: true };
}

function creditTradeStorage(
  receiver: { storage?: number },
  n: number,
  receiverIsPack: boolean,
): { ok: true } | { ok: false; code: "RECEIVER_FULL" } {
  const amt = Math.max(0, Math.floor(n));
  if (amt <= 0) return { ok: true };
  if (receiverIsPack) {
    const rs = Math.max(0, Math.floor(receiver.storage ?? 0));
    if (rs < amt) return { ok: false, code: "RECEIVER_FULL" };
    receiver.storage = rs - amt;
    return { ok: true };
  }
  receiver.storage = Math.max(0, Math.floor(receiver.storage ?? 0)) + amt;
  return { ok: true };
}

function recordTradeCommitmentLegs(
  w: WorldRuntime,
  fromId: string,
  toId: string,
  evId: string,
  amounts: Record<string, number>,
): void {
  const entries = Object.entries(amounts).filter(([, amt]) => typeof amt === "number" && amt > 0);
  for (const [res, amt] of entries) {
    const sourceId = entries.length > 1 ? `${evId}:${res}` : evId;
    creditCommitmentDelivery(w.agreements, {
      source_id: sourceId,
      from_id: fromId,
      to_id: toId,
      resource: res,
      amount: amt,
      cycle: w.cycle,
      kind: "TRADE",
    });
  }
}

function releaseTradeReserve(w: WorldRuntime, trade: OpenTrade): void {
  const dest = trade.acting_for
    ? w.organizations[trade.acting_for]
      ? ensureTreasury(w.organizations[trade.acting_for])
      : null
    : w.players[trade.proposer_id]?.budgets;
  if (dest) {
    for (const [res, amt] of Object.entries(trade.reserved || {})) {
      if (res === "storage" && !trade.acting_for) continue;
      if (res === "influence" && !trade.acting_for) {
        creditBoundedInfluence(dest, amt, MAX_INFLUENCE);
      } else {
        dest[res as keyof Budgets] = (dest[res as keyof Budgets] ?? 0) + amt;
      }
    }
  }
  trade.reserved = {};
}

export async function applyTrade(
  ctx: CommandContext,
  action: Extract<CanonicalAction, { verb: "TRADE" }>,
): Promise<CommandResult> {
  const { w, principal, request_id, idem, pl, batch } = ctx;
  const { events, pushEvent, settleEv } = batch;
  const phase = action.arguments.phase;

  // RFC-0140: Barter stall management & atomic 1-turn fulfillment + WS02 emergency swaps.
  if (
    phase === "stock" ||
    phase === "withdraw" ||
    phase === "list" ||
    phase === "unlist" ||
    phase === "fulfill"
  ) {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "Storefront barter is available in public rooms only.");
    }
    w.stalls = w.stalls || {};
    w.items = w.items || {};
    w.clearing_tape = w.clearing_tape || [];

    const canManageStall = (stallEnt: EntityRuntime): boolean => {
      if (stallEnt.owner_id === principal.player_id || stallEnt.steward_id === principal.player_id) return true;
      if (isConstructSteward(w, stallEnt, principal.player_id)) return true;
      if (stallEnt.owner_id && stallEnt.owner_id.startsWith("org.")) {
        const org = w.organizations[stallEnt.owner_id];
        if (org) {
          if (occupiedOfficesFor(org, principal.player_id, TRADE_PROFILE).length > 0) return true;
          if (occupiedOfficesFor(org, principal.player_id, REPAIR_PROFILE).length > 0) return true;
        }
      }
      return false;
    };

    const ensureStallRecord = (stallEnt: EntityRuntime): BarterStallState => {
      if (!w.stalls![stallEnt.entity_id]) {
        w.stalls![stallEnt.entity_id] = emptyStallState(stallEnt.entity_id, room.room_id);
      }
      return w.stalls![stallEnt.entity_id];
    };

    // Case A: WS02 cold-start emergency salvage swap (TRADE phase="fulfill" with swap_id)
    if (phase === "fulfill" && action.arguments.swap_id) {
      const swapId = String(action.arguments.swap_id).trim();
      const swap = WS02_EMERGENCY_SWAPS.find((s) => s.swap_id === swapId);
      if (!swap) return fail(request_id, "INVALID_REQUEST", `Unknown WS02 emergency swap ${swapId}.`);
      if (roomHasSupersedingStall(w.stalls, roomEntities(room))) {
        return fail(
          request_id,
          "FORBIDDEN",
          "WS02 Quartermaster emergency swaps are SUPERSEDED while an operational barter stall serves this room.",
        );
      }
      const node = roomEntities(room).find(
        (e) => e.stock_resource && (e.stock_amount ?? 0) >= swap.requires_room_node_stock_min,
      );
      if (!node) {
        return fail(
          request_id,
          "FORBIDDEN",
          `WS02 swap requires a room resource node with stock >= ${swap.requires_room_node_stock_min}.`,
        );
      }
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      if (occCargo - reservedCargoFor(w, principal.player_id) < swap.want_cargo) {
        return fail(request_id, "BUDGET_EXCEEDED", `You need ${swap.want_cargo} cargo in hold for ${swap.swap_id}.`);
      }
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      const spentLots = consumeGenericCargoLots(reconciled, swap.want_cargo);
      pl.material_lots = spentLots.lots;
      pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + swap.want_cargo);
      node.stock_amount = Math.max(0, (node.stock_amount ?? 0) - swap.node_stock_debit);
      const nIdx = room.entities.findIndex((e) => e.entity_id === node.entity_id);
      if (nIdx >= 0) room.entities[nIdx] = node;
      const nodeEv = pushEvent("ENTITY_UPDATE", {
        entity_id: node.entity_id,
        set: { stock_amount: node.stock_amount },
        unset: [],
      });
      await settleEv(nodeEv);
      const legIn = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.ws02.${w.sequence + 1}.in`,
        from_id: principal.player_id,
        to_id: node.entity_id,
        resource: "storage",
        amount: swap.want_cargo,
      });
      await settleEv(legIn);

      if ("give_item" in swap && swap.give_item) {
        const item = createCraftedItem({
          archetype: swap.give_item.archetype as "arc_welder",
          owner_id: principal.player_id,
          creator_id: "service.quartermaster.01",
          origin_room_id: room.room_id,
          forged_cycle: w.cycle,
          sequence: w.sequence + 1,
          lowestLotGrade: "WORN",
          allRefined: false,
          makeshift: true,
        });
        item.condition = swap.give_item.condition;
        item.max_condition = swap.give_item.max_condition;
        const storageBeforeSwap = Math.floor(pl.budgets.storage ?? 0);
        w.items[item.item_id] = item;
        const willAutoEquipSwap = Boolean(
          item.equip_slot &&
            isItemOperational(item) &&
            !equippedItemsMap(w.items, principal.player_id)[item.equip_slot],
        );
        if (willAutoEquipSwap && item.equip_slot) {
          item.equipped_slot = item.equip_slot;
          const capBonus = item.archetype === "cargo_rig" ? CARGO_RIG_CAPACITY_BONUS : 0;
          const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
          pl.budgets.storage = Math.min(nextCap, Math.max(0, storageBeforeSwap - item.equipped_bulk + capBonus));
        } else {
          pl.budgets.storage = Math.max(0, storageBeforeSwap - item.bulk);
        }
        const itemEv = pushEvent("ENTITY_CREATE", itemEntityCreatePayload(item));
        await settleEv(itemEv);
        const line = `WS02 emergency swap complete: traded ${swap.want_cargo} cargo for ${item.label} (${item.condition}/${item.max_condition}).`;
        const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
      if ("give_energy" in swap && typeof swap.give_energy === "number") {
        const before = Math.floor(pl.budgets.energy ?? 0);
        const after = Math.min(swap.energy_clamp ?? ENERGY_GRANT, before + swap.give_energy);
        const gain = after - before;
        pl.budgets.energy = after;
        if (gain > 0) {
          const legOut = pushEvent("RESOURCE_TRANSFER", {
            transfer_id: `tx.ws02.${w.sequence + 1}.out`,
            from_id: node.entity_id,
            to_id: principal.player_id,
            resource: "energy",
            amount: gain,
          });
          await settleEv(legOut);
        }
        const line = `WS02 emergency swap complete: traded ${swap.want_cargo} cargo for +${gain} energy.`;
        const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
      return fail(request_id, "INVALID_REQUEST", "Malformed WS02 swap definition.");
    }

    if (phase === "stock" || phase === "withdraw") {
      const stallId = String(action.arguments.stall_id || "").trim();
      const stallEnt = findEntity(room, stallId);
      if (!stallEnt || infraClassOf(stallEnt) !== "barter_stall") {
        return fail(request_id, "NOT_FOUND", "That barter stall is not in this room.");
      }
      if (stallEnt.in_progress || stallEnt.scar) {
        return fail(request_id, "FORBIDDEN", "That barter stall is not operational.");
      }
      if (phase === "stock" && (stallEnt.condition ?? 0) < STALL_MIN_OPERATIONAL_CONDITION) {
        return fail(request_id, "FORBIDDEN", "Repair the barter stall to at least condition 25 before stocking.");
      }
      if (!canManageStall(stallEnt)) {
        return fail(request_id, "FORBIDDEN", "You do not manage that barter stall.");
      }
      const asset = sanitizeBarterAsset(action.arguments.asset);
      if (!asset) {
        return fail(request_id, "INVALID_REQUEST", "Valid asset (RESOURCE, LOT, or ITEM) required.");
      }
      const stall = ensureStallRecord(stallEnt);
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);

      if (phase === "stock") {
        if (asset.kind === "RESOURCE") {
          if ((pl.budgets[asset.resource] ?? 0) < asset.amount) {
            return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${asset.resource} to stock.`);
          }
          if ((stall.resources[asset.resource] ?? 0) + asset.amount > STALL_PER_RESOURCE_CAP) {
            return fail(request_id, "BUDGET_EXCEEDED", `Stall ${asset.resource} cap (${STALL_PER_RESOURCE_CAP}) exceeded.`);
          }
          pl.budgets[asset.resource] = (pl.budgets[asset.resource] ?? 0) - asset.amount;
          stall.resources[asset.resource] = (stall.resources[asset.resource] ?? 0) + asset.amount;
          const ev = pushEvent("RESOURCE_TRANSFER", {
            transfer_id: `tx.stock.${w.sequence + 1}`,
            from_id: principal.player_id,
            to_id: stall.stall_id,
            resource: asset.resource,
            amount: asset.amount,
          });
          await settleEv(ev);
        } else if (asset.kind === "LOT") {
          const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
          const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
          const deb = consumeMaterialLots(reconciled, { [asset.material]: asset.amount }, { minGrade: asset.grade || "WORN" });
          if (!deb.ok) {
            return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${asset.material} in hold to stock.`);
          }
          if (totalMaterialLots(stall.material_lots) + deb.totalUnits > STALL_TOTAL_LOTS_CAP) {
            return fail(request_id, "BUDGET_EXCEEDED", `Stall material lot cap (${STALL_TOTAL_LOTS_CAP}) exceeded.`);
          }
          for (const c of deb.consumed) {
            depositLotIntoStall(stall, c.material, c.grade, c.amount);
          }
          pl.material_lots = deb.lots;
          pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + deb.totalUnits);
          const ev = pushEvent("RESOURCE_TRANSFER", {
            transfer_id: `tx.stock.${w.sequence + 1}`,
            from_id: principal.player_id,
            to_id: stall.stall_id,
            resource: "storage",
            amount: deb.totalUnits,
          });
          await settleEv(ev);
        } else if (asset.kind === "ITEM") {
          if (stall.item_ids.length >= STALL_DISCRETE_ITEMS_CAP) {
            return fail(request_id, "BUDGET_EXCEEDED", `Stall item cap (${STALL_DISCRETE_ITEMS_CAP}) reached.`);
          }
          const item = selectPlayerItemForAsset(w.items, principal.player_id, asset);
          if (!item) return fail(request_id, "NOT_FOUND", "You are not carrying a matching item to stock.");
          if (item.equipped_slot) {
            return fail(request_id, "FORBIDDEN", "Unequip that item before stocking it in a barter stall.");
          }
          const freed = itemBulk(item);
          item.location = { kind: "CONTAINER", container_entity_id: stall.stall_id };
          stall.item_ids.push(item.item_id);
          pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + freed);
          const ev = pushEvent(
            "ENTITY_UPDATE",
            itemEntityUpdatePayload(item.item_id, { location: item.location }),
          );
          await settleEv(ev);
        } else {
          return fail(request_id, "INVALID_REQUEST", "Stock requires RESOURCE, LOT, or ITEM.");
        }
        const line = `Stocked ${summarizeAsset(asset)} into ${titleCaseLabel(stallEnt.label)}.`;
        const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
        w.seen_idempotency[idem] = result;
        return result;
      }

      // phase === "withdraw" (allowed even when stall is degraded per shop-catalog/0.1)
      const checkReservesAfter = (): boolean =>
        stall.listings
          .filter((l) => l.status === "OPEN" && l.fills_remaining > 0)
          .every((l) => stallHasFullReserve(stall, w.items, l.offer_asset, l.fills_remaining, l.listing_id));

      if (asset.kind === "RESOURCE") {
        if ((stall.resources[asset.resource] ?? 0) < asset.amount) {
          return fail(request_id, "BUDGET_EXCEEDED", `Stall does not hold ${asset.amount} ${asset.resource}.`);
        }
        stall.resources[asset.resource] -= asset.amount;
        if (!checkReservesAfter()) {
          stall.resources[asset.resource] += asset.amount;
          return fail(request_id, "FORBIDDEN", "Withdrawal would break 100% full reserve for open listings. Unlist first.");
        }
        if (asset.resource === "influence") {
          creditBoundedInfluence(pl.budgets, asset.amount, MAX_INFLUENCE);
        } else {
          pl.budgets[asset.resource] = (pl.budgets[asset.resource] ?? 0) + asset.amount;
        }
        const ev = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.withdraw.${w.sequence + 1}`,
          from_id: stall.stall_id,
          to_id: principal.player_id,
          resource: asset.resource,
          amount: asset.amount,
        });
        await settleEv(ev);
      } else if (asset.kind === "LOT") {
        if ((pl.budgets.storage ?? 0) < asset.amount) {
          return fail(request_id, "BUDGET_EXCEEDED", "Not enough free storage to withdraw those lots.");
        }
        const snap = stall.material_lots.map((l) => ({ ...l }));
        const wres = withdrawLotFromStall(stall, asset.material, asset.amount, asset.grade || "WORN");
        if (!wres.ok) return fail(request_id, "BUDGET_EXCEEDED", `Stall does not hold ${asset.amount} ${asset.material}.`);
        if (!checkReservesAfter()) {
          stall.material_lots = snap;
          return fail(request_id, "FORBIDDEN", "Withdrawal would break 100% full reserve for open listings. Unlist first.");
        }
        for (const c of wres.consumed) {
          pl.material_lots = creditMaterialLot(pl.material_lots, c.material, c.grade, c.amount);
        }
        pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - asset.amount);
        const ev = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.withdraw.${w.sequence + 1}`,
          from_id: stall.stall_id,
          to_id: principal.player_id,
          resource: "storage",
          amount: asset.amount,
        });
        await settleEv(ev);
      } else if (asset.kind === "ITEM") {
        const item = selectMatchingItem(stallEscrowedItems(stall, w.items), asset.predicate, asset.item_id);
        if (!item) return fail(request_id, "NOT_FOUND", "Stall does not hold a matching item.");
        if ((pl.budgets.storage ?? 0) < item.bulk) {
          return fail(request_id, "BUDGET_EXCEEDED", "Not enough free storage to withdraw that item.");
        }
        const prevIds = [...stall.item_ids];
        stall.item_ids = stall.item_ids.filter((id) => id !== item.item_id);
        item.location = { kind: "CONTAINER", container_entity_id: principal.player_id };
        if (!checkReservesAfter()) {
          stall.item_ids = prevIds;
          item.location = { kind: "CONTAINER", container_entity_id: stall.stall_id };
          return fail(request_id, "FORBIDDEN", "Withdrawal would break 100% full reserve for open listings. Unlist first.");
        }
        item.owner_id = principal.player_id;
        pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - item.bulk);
        const ev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(item.item_id, { location: item.location, owner_id: item.owner_id }),
        );
        await settleEv(ev);
      } else {
        return fail(request_id, "INVALID_REQUEST", "Withdraw requires RESOURCE, LOT, or ITEM.");
      }
      const line = `Withdrew ${summarizeAsset(asset)} from ${titleCaseLabel(stallEnt.label)}.`;
      const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (phase === "list") {
      const stallId = String(action.arguments.stall_id || "").trim();
      const stallEnt = findEntity(room, stallId);
      if (!stallEnt || infraClassOf(stallEnt) !== "barter_stall") {
        return fail(request_id, "NOT_FOUND", "That barter stall is not in this room.");
      }
      if (stallEnt.in_progress || stallEnt.scar || (stallEnt.condition ?? 0) < STALL_MIN_OPERATIONAL_CONDITION) {
        return fail(request_id, "FORBIDDEN", "That barter stall is not operational.");
      }
      if (!canManageStall(stallEnt)) {
        return fail(request_id, "FORBIDDEN", "You do not manage that barter stall.");
      }
      const stall = ensureStallRecord(stallEnt);
      if (stall.listings.filter((l) => l.status === "OPEN").length >= STALL_MAX_OPEN_LISTINGS) {
        return fail(request_id, "FORBIDDEN", `A barter stall may have at most ${STALL_MAX_OPEN_LISTINGS} open listings.`);
      }
      const offerAsset = sanitizeBarterAsset(action.arguments.offer_asset);
      const askAsset = sanitizeBarterAsset(action.arguments.ask_asset);
      const listingKind = action.arguments.listing_kind || "SELL_OFFER";
      const maxFills = Math.floor(Number(action.arguments.max_fills ?? 1));
      if (!offerAsset || !askAsset || maxFills < 1 || maxFills > STALL_MAX_FILLS_PER_LISTING) {
        return fail(request_id, "INVALID_REQUEST", `Valid offer_asset, ask_asset, and max_fills (1..${STALL_MAX_FILLS_PER_LISTING}) required.`);
      }
      if (!canPay(pl.budgets, { compute: 1 })) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to post a shop listing.");
      }
      if (!stallHasFullReserve(stall, w.items, offerAsset, maxFills)) {
        return fail(request_id, "BUDGET_EXCEEDED", "Stall escrow lacks 100% full reserve to back this listing.");
      }
      debit(pl.budgets, { compute: 1 });
      const listingId = allocateListingId(stall.stall_id, w.cycle, w.sequence + 1);
      const listing: ShopListing = {
        listing_id: listingId,
        stall_id: stall.stall_id,
        room_id: room.room_id,
        owner_id: stallEnt.owner_id || principal.player_id,
        listing_kind: listingKind,
        offer_asset: offerAsset,
        ask_asset: askAsset,
        max_fills: maxFills,
        fills_remaining: maxFills,
        created_cycle: w.cycle,
        status: "OPEN",
      };
      stall.listings.push(listing);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: { compute: 1 },
        reason: "SHOP_LIST",
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: stall.stall_id,
        set: { last_listing_id: listingId, open_listings: stall.listings.filter((l) => l.status === "OPEN").length },
        unset: [],
      });
      await settleEv(ev);
      const line = `Listed ${listingKind} ${listingId}: offering ${summarizeAsset(offerAsset)} for ${summarizeAsset(askAsset)} (${maxFills} fills).`;
      const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (phase === "unlist") {
      const listingId = String(action.arguments.listing_id || "").trim();
      let targetStall: BarterStallState | undefined;
      let targetListing: ShopListing | undefined;
      let stallEnt: EntityRuntime | undefined;
      for (const ent of roomEntities(room)) {
        if (infraClassOf(ent) !== "barter_stall") continue;
        const st = w.stalls[ent.entity_id];
        const hit = st?.listings.find((l) => l.listing_id === listingId && l.status === "OPEN");
        if (st && hit) {
          targetStall = st;
          targetListing = hit;
          stallEnt = ent;
          break;
        }
      }
      if (!targetStall || !targetListing || !stallEnt) {
        return fail(request_id, "NOT_FOUND", "No open listing with that ID in this room.");
      }
      if (!canManageStall(stallEnt)) {
        return fail(request_id, "FORBIDDEN", "You do not manage that barter stall.");
      }
      targetListing.status = "CLOSED";
      targetListing.fills_remaining = 0;
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: targetStall.stall_id,
        set: { open_listings: targetStall.listings.filter((l) => l.status === "OPEN").length },
        unset: [],
      });
      await settleEv(ev);
      const line = `Unlisted ${listingId}.`;
      const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // phase === "fulfill" on a barter_stall listing (atomic 1-turn settlement)
    const listingId = String(action.arguments.listing_id || "").trim();
    let stall: BarterStallState | undefined;
    let listing: ShopListing | undefined;
    let stallEnt: EntityRuntime | undefined;
    for (const ent of roomEntities(room)) {
      if (infraClassOf(ent) !== "barter_stall") continue;
      const st = w.stalls[ent.entity_id];
      const hit = st?.listings.find((l) => l.listing_id === listingId && l.status === "OPEN" && l.fills_remaining > 0);
      if (st && hit) {
        stall = st;
        listing = hit;
        stallEnt = ent;
        break;
      }
    }
    if (!stall || !listing || !stallEnt) {
      return fail(request_id, "NOT_FOUND", "That shop listing is not open in this room.");
    }
    if (stallEnt.in_progress || stallEnt.scar || (stallEnt.condition ?? 0) < STALL_MIN_OPERATIONAL_CONDITION) {
      return fail(request_id, "FORBIDDEN", "That barter stall is degraded or not operational.");
    }
    if (listing.owner_id === principal.player_id) {
      return fail(request_id, "FORBIDDEN", "You cannot fulfill your own shop listing.");
    }
    const sellerId = listing.owner_id;
    const liveHostile = liveHostileToward(pl.danger_memory, pl.deceptive_memory, pl.trade_memory, sellerId, w.cycle);
    const liveReliable = liveReliableToward(pl.trade_memory, sellerId, w.cycle);
    const brokerKnown = brokerWaivesCaution(pl.practice, sellerId, w.cycle, activeFocusTrackIds(pl.focus));
    const computeFee = Math.max(0, 1 + (liveHostile && !liveReliable && !brokerKnown ? 1 : 0) - (liveReliable || brokerKnown ? 1 : 0));
    if (!canPay(pl.budgets, { compute: computeFee })) {
      return fail(request_id, "BUDGET_EXCEEDED", `You need compute ${computeFee} to fulfill that listing.`);
    }

    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
    const buyerLotsReconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");

    // Validate buyer can pay ask_asset & stall can hold incoming ask_asset
    let buyerAskItem: PortableItem | undefined;
    let buyerConsumedLots: ReturnType<typeof consumeMaterialLots> | undefined;
    let buyerGenericConsumed: ReturnType<typeof consumeGenericCargoLots> | undefined;
    let buyerStorageFreed = 0;

    if (listing.ask_asset.kind === "RESOURCE") {
      const extra = listing.ask_asset.resource === "compute" ? computeFee : 0;
      if ((pl.budgets[listing.ask_asset.resource] ?? 0) < listing.ask_asset.amount + extra) {
        return fail(request_id, "BUDGET_EXCEEDED", `You lack ${listing.ask_asset.amount} ${listing.ask_asset.resource} to fulfill.`);
      }
      if ((stall.resources[listing.ask_asset.resource] ?? 0) + listing.ask_asset.amount > STALL_PER_RESOURCE_CAP) {
        return fail(request_id, "BUDGET_EXCEEDED", "Stall escrow cannot accept more of that resource.");
      }
    } else if (listing.ask_asset.kind === "LOT") {
      buyerConsumedLots = consumeMaterialLots(
        buyerLotsReconciled,
        { [listing.ask_asset.material]: listing.ask_asset.amount },
        { minGrade: listing.ask_asset.grade || "WORN" },
      );
      if (!buyerConsumedLots.ok) {
        return fail(request_id, "BUDGET_EXCEEDED", `You lack ${listing.ask_asset.amount} ${listing.ask_asset.material} to fulfill.`);
      }
      if (totalMaterialLots(stall.material_lots) + buyerConsumedLots.totalUnits > STALL_TOTAL_LOTS_CAP) {
        return fail(request_id, "BUDGET_EXCEEDED", "Stall lot escrow is full.");
      }
      buyerStorageFreed = buyerConsumedLots.totalUnits;
    } else if (listing.ask_asset.kind === "CARGO") {
      if (occCargo - reservedCargoFor(w, principal.player_id) < listing.ask_asset.amount) {
        return fail(request_id, "BUDGET_EXCEEDED", `You need ${listing.ask_asset.amount} cargo in hold to fulfill.`);
      }
      if (totalMaterialLots(stall.material_lots) + listing.ask_asset.amount > STALL_TOTAL_LOTS_CAP) {
        return fail(request_id, "BUDGET_EXCEEDED", "Stall lot escrow is full.");
      }
      buyerGenericConsumed = consumeGenericCargoLots(buyerLotsReconciled, listing.ask_asset.amount);
      buyerStorageFreed = listing.ask_asset.amount;
    } else if (listing.ask_asset.kind === "ITEM") {
      if (stall.item_ids.length >= STALL_DISCRETE_ITEMS_CAP) {
        return fail(request_id, "BUDGET_EXCEEDED", "Stall item escrow is full.");
      }
      buyerAskItem = selectPlayerItemForAsset(w.items, principal.player_id, listing.ask_asset);
      if (!buyerAskItem) {
        return fail(request_id, "BUDGET_EXCEEDED", "You are not carrying a matching item for this listing.");
      }
      buyerStorageFreed = itemBulk(buyerAskItem);
    }

    // Validate stall can supply offer_asset & buyer has storage capacity for incoming offer_asset
    let stallOfferItem: PortableItem | undefined;
    let buyerStorageNeeded = 0;
    if (listing.offer_asset.kind === "RESOURCE") {
      if ((stall.resources[listing.offer_asset.resource] ?? 0) < listing.offer_asset.amount) {
        return fail(request_id, "TRADE_FAILED", "Stall escrow is depleted.");
      }
    } else if (listing.offer_asset.kind === "LOT") {
      const check = consumeMaterialLots(
        stall.material_lots,
        { [listing.offer_asset.material]: listing.offer_asset.amount },
        { minGrade: listing.offer_asset.grade || "WORN" },
      );
      if (!check.ok) return fail(request_id, "TRADE_FAILED", "Stall lot escrow is depleted.");
      buyerStorageNeeded = listing.offer_asset.amount;
    } else if (listing.offer_asset.kind === "CARGO") {
      if (totalMaterialLots(stall.material_lots) < listing.offer_asset.amount) {
        return fail(request_id, "TRADE_FAILED", "Stall cargo escrow is depleted.");
      }
      buyerStorageNeeded = listing.offer_asset.amount;
    } else if (listing.offer_asset.kind === "ITEM") {
      stallOfferItem = selectMatchingItem(
        stallEscrowedItems(stall, w.items),
        listing.offer_asset.predicate,
        listing.offer_asset.item_id,
      );
      if (!stallOfferItem) return fail(request_id, "TRADE_FAILED", "Stall item escrow is depleted.");
      const canAutoEquip = Boolean(
        stallOfferItem.equip_slot &&
          stallOfferItem.condition > 0 &&
          !equippedItemsMap(w.items, principal.player_id)[stallOfferItem.equip_slot],
      );
      buyerStorageNeeded = canAutoEquip ? stallOfferItem.equipped_bulk : stallOfferItem.bulk;
    }

    const buyerFreeAfterAsk = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + buyerStorageFreed);
    if (buyerFreeAfterAsk < buyerStorageNeeded) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough free storage to receive the offered goods.");
    }

    // Execute atomic swap
    if (computeFee > 0) {
      debit(pl.budgets, { compute: computeFee });
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: { compute: computeFee },
        reason: "SHOP_FULFILL",
      });
    }

    const tradeId = `fill.${listing.listing_id}.${w.sequence + 1}`;
    let askLegEvId = "";
    let askResource = "";
    let askAmt = 0;
    let offerLegEvId = "";
    let offerResource = "";
    let offerAmt = 0;
    // 1. Buyer -> Stall (ask_asset)
    if (listing.ask_asset.kind === "RESOURCE") {
      pl.budgets[listing.ask_asset.resource] = (pl.budgets[listing.ask_asset.resource] ?? 0) - listing.ask_asset.amount;
      stall.resources[listing.ask_asset.resource] = (stall.resources[listing.ask_asset.resource] ?? 0) + listing.ask_asset.amount;
      const leg = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.${tradeId}.ask`,
        from_id: principal.player_id,
        to_id: stall.stall_id,
        resource: listing.ask_asset.resource,
        amount: listing.ask_asset.amount,
        trade_id: tradeId,
      });
      await settleEv(leg);
      askLegEvId = leg.event_id;
      askResource = listing.ask_asset.resource;
      askAmt = listing.ask_asset.amount;
    } else if (listing.ask_asset.kind === "LOT" && buyerConsumedLots?.ok) {
      pl.material_lots = buyerConsumedLots.lots;
      pl.budgets.storage = buyerFreeAfterAsk;
      for (const c of buyerConsumedLots.consumed) {
        depositLotIntoStall(stall, c.material, c.grade, c.amount);
      }
      const leg = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.${tradeId}.ask`,
        from_id: principal.player_id,
        to_id: stall.stall_id,
        resource: "storage",
        amount: buyerConsumedLots.totalUnits,
        trade_id: tradeId,
      });
      await settleEv(leg);
      askLegEvId = leg.event_id;
      askResource = "storage";
      askAmt = buyerConsumedLots.totalUnits;
    } else if (listing.ask_asset.kind === "CARGO" && buyerGenericConsumed) {
      pl.material_lots = buyerGenericConsumed.lots;
      pl.budgets.storage = buyerFreeAfterAsk;
      for (const c of buyerGenericConsumed.consumed) {
        depositLotIntoStall(stall, c.material, c.grade, c.amount);
      }
      const leg = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.${tradeId}.ask`,
        from_id: principal.player_id,
        to_id: stall.stall_id,
        resource: "storage",
        amount: listing.ask_asset.amount,
        trade_id: tradeId,
      });
      await settleEv(leg);
      askLegEvId = leg.event_id;
      askResource = "storage";
      askAmt = listing.ask_asset.amount;
    } else if (listing.ask_asset.kind === "ITEM" && buyerAskItem) {
      if (buyerAskItem.equipped_slot) buyerAskItem.equipped_slot = undefined;
      buyerAskItem.location = { kind: "CONTAINER", container_entity_id: stall.stall_id };
      buyerAskItem.owner_id = sellerId;
      stall.item_ids.push(buyerAskItem.item_id);
      pl.budgets.storage = buyerFreeAfterAsk;
      const leg = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(buyerAskItem.item_id, {
          location: buyerAskItem.location,
          owner_id: buyerAskItem.owner_id,
          equipped_slot: null,
        }),
      );
      await settleEv(leg);
    }

    // 2. Stall -> Buyer (offer_asset)
    if (listing.offer_asset.kind === "RESOURCE") {
      stall.resources[listing.offer_asset.resource] -= listing.offer_asset.amount;
      if (listing.offer_asset.resource === "influence") {
        creditBoundedInfluence(pl.budgets, listing.offer_asset.amount, MAX_INFLUENCE);
      } else {
        pl.budgets[listing.offer_asset.resource] = (pl.budgets[listing.offer_asset.resource] ?? 0) + listing.offer_asset.amount;
      }
      const leg = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.${tradeId}.offer`,
        from_id: stall.stall_id,
        to_id: principal.player_id,
        resource: listing.offer_asset.resource,
        amount: listing.offer_asset.amount,
        trade_id: tradeId,
      });
      await settleEv(leg);
      offerLegEvId = leg.event_id;
      offerResource = listing.offer_asset.resource;
      offerAmt = listing.offer_asset.amount;
    } else if (listing.offer_asset.kind === "LOT") {
      const wres = withdrawLotFromStall(stall, listing.offer_asset.material, listing.offer_asset.amount, listing.offer_asset.grade || "WORN");
      if (wres.ok) {
        for (const c of wres.consumed) {
          pl.material_lots = creditMaterialLot(pl.material_lots, c.material, c.grade, c.amount);
        }
      }
      pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - listing.offer_asset.amount);
      const leg = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.${tradeId}.offer`,
        from_id: stall.stall_id,
        to_id: principal.player_id,
        resource: "storage",
        amount: listing.offer_asset.amount,
        trade_id: tradeId,
      });
      await settleEv(leg);
      offerLegEvId = leg.event_id;
      offerResource = "storage";
      offerAmt = listing.offer_asset.amount;
    } else if (listing.offer_asset.kind === "CARGO") {
      const taken = consumeGenericCargoLots(stall.material_lots, listing.offer_asset.amount);
      stall.material_lots = taken.lots;
      for (const c of taken.consumed) {
        pl.material_lots = creditMaterialLot(pl.material_lots, c.material, c.grade, c.amount);
      }
      pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - listing.offer_asset.amount);
      const leg = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `tx.${tradeId}.offer`,
        from_id: stall.stall_id,
        to_id: principal.player_id,
        resource: "storage",
        amount: listing.offer_asset.amount,
        trade_id: tradeId,
      });
      await settleEv(leg);
      offerLegEvId = leg.event_id;
      offerResource = "storage";
      offerAmt = listing.offer_asset.amount;
    } else if (listing.offer_asset.kind === "ITEM" && stallOfferItem) {
      const storageBeforeOffer = Math.floor(pl.budgets.storage ?? 0);
      stall.item_ids = stall.item_ids.filter((id) => id !== stallOfferItem!.item_id);
      stallOfferItem.owner_id = principal.player_id;
      stallOfferItem.steward_id = principal.player_id;
      stallOfferItem.location = { kind: "CONTAINER", container_entity_id: principal.player_id };
      const willAutoEquipOffer = Boolean(
        stallOfferItem.equip_slot &&
          isItemOperational(stallOfferItem) &&
          !equippedItemsMap(w.items, principal.player_id)[stallOfferItem.equip_slot],
      );
      if (willAutoEquipOffer && stallOfferItem.equip_slot) {
        stallOfferItem.equipped_slot = stallOfferItem.equip_slot;
        const capBonus = stallOfferItem.archetype === "cargo_rig" ? CARGO_RIG_CAPACITY_BONUS : 0;
        const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
        pl.budgets.storage = Math.min(
          nextCap,
          Math.max(0, storageBeforeOffer - stallOfferItem.equipped_bulk + capBonus),
        );
      } else {
        pl.budgets.storage = Math.max(0, storageBeforeOffer - stallOfferItem.bulk);
      }
      const leg = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(stallOfferItem.item_id, {
          location: stallOfferItem.location,
          owner_id: stallOfferItem.owner_id,
          equipped_slot: stallOfferItem.equipped_slot ?? null,
        }),
      );
      await settleEv(leg);
    }

    listing.fills_remaining -= 1;
    if (listing.fills_remaining <= 0) {
      listing.status = "CLOSED";
    }

    // Append to room-local WS01 clearing tape (bounded per room on projection).
    w.clearing_tape.push({
      cycle: w.cycle,
      room_id: room.room_id,
      stall_id: stall.stall_id,
      listing_kind: listing.listing_kind,
      offer_summary: summarizeAsset(listing.offer_asset),
      ask_summary: summarizeAsset(listing.ask_asset),
    });
    if (w.clearing_tape.length > 100) w.clearing_tape = w.clearing_tape.slice(-100);

    const accEv = pushEvent("TRADE_ACCEPTED", {
      trade_id: tradeId,
      accepted_by: principal.player_id,
    });
    await settleEv(accEv);

    if (w.players[sellerId]) {
      if (askLegEvId) recordTradeCommitmentLegs(w, principal.player_id, sellerId, askLegEvId, { [askResource]: askAmt });
      if (offerLegEvId) recordTradeCommitmentLegs(w, sellerId, principal.player_id, offerLegEvId, { [offerResource]: offerAmt });
    }

    // Credit social memory & broker mastery for buyer and personal seller.
    if (w.players[sellerId]) {
      pl.trade_memory = creditAcceptedTrade(pl.trade_memory, sellerId, tradeId, w.cycle);
      w.players[sellerId].trade_memory = creditAcceptedTrade(
        w.players[sellerId].trade_memory,
        principal.player_id,
        tradeId,
        w.cycle,
      );
    }
    const storefrontParties = w.players[sellerId]
      ? { [tradeId]: { proposer_id: sellerId, counterparty_id: principal.player_id } }
      : undefined;
    recordPractice(w, principal.player_id, events, storefrontParties);
    // RFC-0144 §1.2: personal seller earns Artificer practice credit for crafted item sales on barter_stall.
    if (w.players[sellerId] && listing.offer_asset.kind === "ITEM" && stallOfferItem) {
      w.players[sellerId].practice = applyPracticeCredits(
        w.players[sellerId].practice,
        [{ track_id: ARTIFICER_TRACK, unit: stallOfferItem.item_id, recognition_unit: stallOfferItem.item_id }],
        w.cycle,
      );
    }

    const line = `Fulfilled ${listing.listing_kind} at ${titleCaseLabel(stallEnt.label)}: gave ${summarizeAsset(listing.ask_asset)}, received ${summarizeAsset(listing.offer_asset)}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "barter", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (phase === "propose") {
    const args = action.arguments as {
      counterparty_id?: string;
      counterparty?: string;
      target?: string;
      offered?: Record<string, number>;
      offer?: Record<string, number>;
      requested?: Record<string, number>;
      want?: Record<string, number>;
      wants?: Record<string, number>;
      acting_for?: string;
      office_id?: string;
    };
    const counterparty_id = String(args.counterparty_id || args.counterparty || args.target || "").trim();
    const offered = sanitizeTradeAmounts(args.offered || args.offer);
    const requested = sanitizeTradeAmounts(args.requested || args.want || args.wants);
    if (!counterparty_id || !offered || !requested) {
      return fail(
        request_id,
        "INVALID_REQUEST",
        "counterparty_id, offered, and requested are required (aliases: counterparty/offer/want).",
      );
    }
    const acting_for = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
    const office_id = action.arguments.office_id ? String(action.arguments.office_id) : undefined;
    const counterpartyIsOrg = counterparty_id.startsWith("org.");
    if (!counterpartyIsOrg && !w.players[counterparty_id]?.entered) {
      return fail(request_id, "FORBIDDEN", "Counterparty is not active.");
    }
    if (counterpartyIsOrg && (!w.organizations[counterparty_id] || w.organizations[counterparty_id].status !== "ACTIVE")) {
      return fail(request_id, "NOT_FOUND", "That institution is not known here.");
    }
    const actingPreview = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
    const liveHostile = actingPreview && w.organizations[actingPreview]
      ? liveInstitutionHostileToward(w.organizations[actingPreview].institution_memory, counterparty_id, w.cycle)
      : liveHostileToward(pl.danger_memory, pl.deceptive_memory, pl.trade_memory, counterparty_id, w.cycle);
    const liveReliable = actingPreview && w.organizations[actingPreview]
      ? liveInstitutionReliableToward(w.organizations[actingPreview].institution_memory, counterparty_id, w.cycle)
      : liveReliableToward(pl.trade_memory, counterparty_id, w.cycle);
    const brokerKnown = brokerWaivesCaution(pl.practice, counterparty_id, w.cycle, activeFocusTrackIds(pl.focus));
    const prefTrade = !actingPreview && hasPreferentialTrade(w.agreements, principal.player_id, counterparty_id);
    const caution = tradeCautionCost(liveHostile, liveReliable || brokerKnown || prefTrade);
    const tradeCost = { compute: Math.max(0, caution.total_compute - (prefTrade ? 1 : 0)) };
    if (!canPay(pl.budgets, tradeCost)) {
      return fail(
        request_id,
        "BUDGET_EXCEEDED",
        caution.reason_code
          ? "TRADE_CAUTION: You do not have enough compute to proceed with caution."
          : "You do not have enough compute.",
      );
    }
    let source = pl.budgets;
    let grantOfficeId: string | undefined;
    let emergencyScope: EmergencyScope | undefined;
    if (acting_for) {
      const grant = resolveInstitutionGrant(w.organizations, principal.player_id, acting_for, office_id, TRADE_PROFILE);
      if (grant.ok) {
        const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
        if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
        source = ensureTreasury(w.organizations[grant.org_id]);
        grantOfficeId = grant.office.office_id;
      } else {
        const org = w.organizations[acting_for];
        if (!org) return fail(request_id, "NOT_FOUND", "That institution is not known here.");
        const em = resolveEmergencyFor(
          org,
          principal.player_id,
          "TRADE",
          "treasury",
          w.cycle,
          action.arguments.emergency_scope_id,
        );
        if (!em.ok) return fail(request_id, grant.code, grant.message);
        const cap = em.scope.spent?.energy || 0;
        const offerEnergy = offered.energy || 0;
        const max = defaultEmergencyTemplates().find((t) => t.template_id === em.scope.template_id)?.max_spend?.energy ?? 10;
        if (cap + offerEnergy > max) {
          return fail(request_id, "FORBIDDEN", "That emergency spend cap is exhausted.");
        }
        source = ensureTreasury(org);
        emergencyScope = em.scope;
      }
    }
    const alreadyReserved = reservedCargoFor(w, principal.player_id);
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    for (const [res, amt] of Object.entries(offered)) {
      if (res === "storage") {
        if (acting_for) {
          if ((source.storage ?? 0) < amt) {
            return fail(request_id, "BUDGET_EXCEEDED", "Not enough storage in the treasury.");
          }
          continue;
        }
        if (!canConsumeCargo(source.storage ?? 0, amt, alreadyReserved, storageCap, playerItemBulk)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You are not carrying that.");
        }
        continue;
      }
      if ((source[res as keyof Budgets] ?? 0) < amt) {
        return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${res} in the ${acting_for ? "treasury" : "offer"}.`);
      }
    }
    debit(pl.budgets, tradeCost);
    const reserved: Record<string, number> = {};
    const offered_grades: Partial<Record<keyof Budgets, import("./lots").LotGrade>> = {};
    const offered_origins: NonNullable<OpenTrade["offered_origins"]> = {};
    for (const [res, amt] of Object.entries(offered)) {
      const key = res as keyof Budgets;
      offered_grades[key] = !acting_for ? pl.lot_grades?.[key] || "SOUND" : "SOUND";
      if (!acting_for && pl.lot_origins?.[key]) {
        offered_origins[key] = { ...pl.lot_origins[key] };
      }
      if (key === "storage") {
        if (acting_for) {
          source.storage = (source.storage ?? 0) - amt;
        } else if (!canConsumeCargo(source.storage ?? 0, amt, alreadyReserved, storageCap, playerItemBulk)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You are not carrying that.");
        }
        reserved[res] = amt;
        continue;
      }
      source[key] = (source[key] ?? 0) - amt;
      reserved[res] = amt;
      if (!acting_for) {
        pl.lot_grades = spendLot(pl.lot_grades, pl.budgets[key] ?? 0, key);
        pl.lot_origins = spendOrigin(pl.lot_origins, pl.budgets[key] ?? 0, key);
      }
    }
    if (emergencyScope) {
      emergencyScope.spent = emergencyScope.spent || {};
      emergencyScope.spent.energy = (emergencyScope.spent.energy || 0) + (offered.energy || 0);
    }
    const trade_id = `trade.${(w.sequence + 1).toString().padStart(4, "0")}`;
    w.trades[trade_id] = {
      trade_id,
      proposer_id: principal.player_id,
      counterparty_id,
      offered: { ...offered },
      requested: { ...requested },
      status: "OPEN",
      reserved,
      offered_grades,
      offered_origins,
      expires_cycle: action.arguments.expires_cycle,
      acting_for,
      office_id: grantOfficeId,
    };
    const ev = pushEvent("TRADE_PROPOSED", {
      trade_id,
      proposer_id: principal.player_id,
      counterparty_id,
      offered,
      requested,
      cost_paid: tradeCost,
      caution: caution.reason_code,
      acting_for: acting_for || null,
      office_id: grantOfficeId || null,
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Trade ${trade_id} offered. Resources reserved.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (phase === "accept") {
    const quarantined = signalQuarantineMessage(action.arguments.signal);
    if (quarantined) {
      markQuarantine(w);
      return fail(request_id, "FORBIDDEN", quarantined);
    }
    const trade = w.trades[action.arguments.trade_id || ""];
    if (!trade || trade.status !== "OPEN") {
      if (!canPay(pl.budgets, COSTS.TRADE)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough compute.");
      }
      return fail(request_id, "TRADE_FAILED", "Unknown or closed trade.");
    }
    const acceptActingFor = action.arguments.acting_for
      ? String(action.arguments.acting_for)
      : trade.counterparty_id.startsWith("org.")
        ? trade.counterparty_id
        : undefined;
    const prefAccept =
      !acceptActingFor &&
      !trade.acting_for &&
      hasPreferentialTrade(w.agreements, principal.player_id, trade.proposer_id);
    const acceptCost = { compute: Math.max(0, (COSTS.TRADE.compute ?? 1) - (prefAccept ? 1 : 0)) };
    if (!canPay(pl.budgets, acceptCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough compute.");
    }
    const acceptOfficeId = action.arguments.office_id ? String(action.arguments.office_id) : undefined;
    if (trade.counterparty_id.startsWith("org.")) {
      if (acceptActingFor !== trade.counterparty_id) {
        return fail(request_id, "FORBIDDEN", "Only that institution's officer can accept.");
      }
    } else if (trade.counterparty_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the counterparty can accept.");
    }
    if ((trade.acting_for || acceptActingFor) && trade.proposer_id === principal.player_id) {
      return fail(request_id, "FORBIDDEN", "One Player cannot authorize both sides.");
    }
    if (trade.expires_cycle != null && w.cycle > trade.expires_cycle) {
      releaseTradeReserve(w, trade);
      trade.status = "REJECTED";
      return fail(request_id, "TRADE_FAILED", "Trade expired.");
    }
    let payFrom = pl.budgets;
    let receiveInto = pl.budgets;
    if (acceptActingFor) {
      const grant = resolveInstitutionGrant(
        w.organizations,
        principal.player_id,
        acceptActingFor,
        acceptOfficeId,
        TRADE_PROFILE,
      );
      if (!grant.ok) return fail(request_id, grant.code, grant.message);
      payFrom = ensureTreasury(w.organizations[grant.org_id]);
      receiveInto = payFrom;
    }
    const proposerDest = trade.acting_for
      ? ensureTreasury(w.organizations[trade.acting_for] || { treasury: emptyTreasury() })
      : w.players[trade.proposer_id]?.budgets;
    if (!proposerDest) return fail(request_id, "TRADE_FAILED", "Proposer missing.");
    for (const [res, amt] of Object.entries(trade.requested)) {
      if (res === "storage") continue;
      if ((payFrom[res as keyof Budgets] ?? 0) < amt) {
        return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${res} to accept.`);
      }
    }
    const payIsPack = !acceptActingFor;
    const propIsPack = !trade.acting_for;
    const payCap = payIsPack ? effectiveStorageCapacity(w.items, principal.player_id) : undefined;
    const payItemBulk = payIsPack ? carriedItemBulk(w.items, principal.player_id) : 0;
    const propCap = propIsPack ? effectiveStorageCapacity(w.items, trade.proposer_id) : undefined;
    const propItemBulk = propIsPack ? carriedItemBulk(w.items, trade.proposer_id) : 0;
    // Both legs must be funded before the previews credit either pack. Spoilage
    // can leave less cargo than was held when the offer was created.
    const offeredUnits = trade.offered.storage ?? 0;
    const requestedUnits = trade.requested.storage ?? 0;
    if (payIsPack && requestedUnits && !canConsumeCargo(
      payFrom.storage ?? 0, requestedUnits, reservedCargoFor(w, principal.player_id), payCap, payItemBulk,
    )) return tradeStorageFail(request_id, { ok: false, code: "GIVER_NOT_CARRYING" });
    if (propIsPack && offeredUnits) {
      const otherHolds = reservedCargoFromTrades(
        Object.values(w.trades).filter(other => other !== trade), trade.proposer_id,
      );
      if (!canConsumeCargo(proposerDest.storage ?? 0, offeredUnits, otherHolds, propCap, propItemBulk)) {
        return tradeStorageFail(request_id, { ok: false, code: "GIVER_NOT_CARRYING" });
      }
    }
    const previewPay = { storage: payFrom.storage };
    const previewProp = { storage: proposerDest.storage };
    if (trade.requested.storage) {
      const preview = moveTradeStorage(
        previewPay,
        previewProp,
        trade.requested.storage,
        payIsPack,
        propIsPack,
        payCap,
        payItemBulk,
      );
      if (!preview.ok) return tradeStorageFail(request_id, preview);
    }
    if (trade.offered.storage) {
      const preview = propIsPack
        ? moveTradeStorage(previewProp, previewPay, trade.offered.storage, true, payIsPack, propCap, propItemBulk)
        : creditTradeStorage(previewPay, trade.offered.storage, payIsPack);
      if (!preview.ok) return tradeStorageFail(request_id, preview);
    }
    const applyLots = payIsPack && propIsPack && (offeredUnits || requestedUnits)
      ? planPersonalCargoTrade(
          w.players[trade.proposer_id],
          occupiedCargoExcludingItems(proposerDest.storage ?? 0, w.items, trade.proposer_id), offeredUnits,
          pl, occupiedCargoExcludingItems(payFrom.storage ?? 0, w.items, principal.player_id), requestedUnits,
        )
      : undefined;
    debit(pl.budgets, acceptCost);
    for (const [res, amt] of Object.entries(trade.requested)) {
      const key = res as keyof Budgets;
      if (key === "storage") {
        const moved = moveTradeStorage(payFrom, proposerDest, amt, payIsPack, propIsPack, payCap, payItemBulk);
        if (!moved.ok) return tradeStorageFail(request_id, moved);
        continue;
      }
      const incoming = !acceptActingFor ? pl.lot_grades?.[key] || "SOUND" : "SOUND";
      const incomingOrigin = !acceptActingFor ? pl.lot_origins?.[key] : undefined;
      payFrom[key] = (payFrom[key] ?? 0) - amt;
      if (key === "influence" && propIsPack) {
        creditBoundedInfluence(proposerDest, amt, MAX_INFLUENCE);
      } else {
        proposerDest[key] = (proposerDest[key] ?? 0) + amt;
      }
      if (!acceptActingFor) {
        pl.lot_grades = spendLot(pl.lot_grades, pl.budgets[key] ?? 0, key);
        pl.lot_origins = spendOrigin(pl.lot_origins, pl.budgets[key] ?? 0, key);
      }
      const proposer = w.players[trade.proposer_id];
      if (proposer && proposerDest === proposer.budgets) {
        proposer.lot_grades = creditLot(proposer.lot_grades, proposer.budgets, key, amt, incoming);
        proposer.lot_origins = creditOrigin(proposer.lot_origins, proposer.budgets, key, amt, incomingOrigin);
      }
    }
    for (const [res, amt] of Object.entries(trade.offered)) {
      const key = res as keyof Budgets;
      if (key === "storage") {
        const moved = propIsPack
          ? moveTradeStorage(proposerDest, receiveInto, amt, true, payIsPack, propCap, propItemBulk)
          : creditTradeStorage(receiveInto, amt, payIsPack);
        if (!moved.ok) return tradeStorageFail(request_id, moved);
        continue;
      }
      if (key === "influence" && payIsPack) {
        creditBoundedInfluence(receiveInto, amt, MAX_INFLUENCE);
      } else {
        receiveInto[key] = (receiveInto[key] ?? 0) + amt;
      }
      if (receiveInto === pl.budgets) {
        pl.lot_grades = creditLot(
          pl.lot_grades,
          pl.budgets,
          key,
          amt,
          trade.offered_grades?.[key] || "SOUND",
        );
        pl.lot_origins = creditOrigin(
          pl.lot_origins,
          pl.budgets,
          key,
          amt,
          trade.offered_origins?.[key],
        );
      }
    }
    applyLots?.();
    trade.reserved = {};
    trade.status = "SETTLED";
    bumpImage(pl, 1);
    noteConduct(pl, trade.proposer_id, 1);
    const proposerPl = w.players[trade.proposer_id];
    if (proposerPl) {
      bumpImage(proposerPl, 1);
      noteConduct(proposerPl, principal.player_id, 1);
      refreshSecondOrder(w.players, trade.proposer_id);
    }
    refreshSecondOrder(w.players, principal.player_id);
    noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
    if (trade.acting_for || acceptActingFor) {
      noteInstitutionPulse(w, "An institution traded from its treasury.", pl.room_id);
    }
    const evA = pushEvent("TRADE_ACCEPTED", {
      trade_id: trade.trade_id,
      accepted_by: principal.player_id,
      acting_for: acceptActingFor || null,
    });
    const evT1 = pushEvent("RESOURCE_TRANSFER", {
      trade_id: trade.trade_id,
      from_id: principal.player_id,
      to_id: trade.proposer_id,
      leg: "requested",
      resources: trade.requested,
    });
    const evT2 = pushEvent("RESOURCE_TRANSFER", {
      trade_id: trade.trade_id,
      from_id: trade.proposer_id,
      to_id: principal.player_id,
      leg: "offered",
      resources: trade.offered,
    });
    await settleEv(evA);
    await settleEv(evT1);
    await settleEv(evT2);
    if (!trade.acting_for && !acceptActingFor) {
      if (batch.settled && !acceptOfficeId) recordPersonalDelivery(w, trade, evT2.sequence);
      recordTradeCommitmentLegs(w, principal.player_id, trade.proposer_id, evT1.event_id, trade.requested);
      recordTradeCommitmentLegs(w, trade.proposer_id, principal.player_id, evT2.event_id, trade.offered);
    }
    const result = success(
      w,
      principal,
      request_id,
      events,
      batch.settled ? `Trade ${trade.trade_id} settled.` : `Trade ${trade.trade_id} settlement pending.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (phase === "reject" || phase === "cancel") {
    const trade = w.trades[action.arguments.trade_id || ""];
    if (!trade || trade.status !== "OPEN") {
      return fail(request_id, "TRADE_FAILED", "Unknown or closed trade.");
    }
    const isCounter = trade.counterparty_id === principal.player_id;
    const isProposer = trade.proposer_id === principal.player_id;
    if (phase === "reject" && !isCounter) {
      return fail(request_id, "FORBIDDEN", "Only the counterparty can reject.");
    }
    if (phase === "cancel" && !isProposer) {
      return fail(request_id, "FORBIDDEN", "Only the proposer can cancel.");
    }
    releaseTradeReserve(w, trade);
    trade.status = phase === "cancel" ? "CANCELLED" : "REJECTED";
    let punishedLine = "";
    if (phase === "reject" && mutationGroundingOk(action.arguments.signal) && action.arguments.signal?.grounding === "observed") {
      const punished = justifiedPunish(w, principal.player_id, trade.proposer_id, pl.room_id);
      // RFC-0123: the sanction must be visible to the punisher, not silent.
      if (punished.ok) punishedLine = " Your grounded refusal cost 1 influence and marked the proposer.";
    }
    const reason = action.arguments.reason || (phase === "cancel" ? "CANCELLED" : "DECLINED");
    const ev = pushEvent(phase === "cancel" ? "TRADE_CANCELLED" : "TRADE_REJECTED", {
      trade_id: trade.trade_id,
      reason,
      by: principal.player_id,
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Trade ${trade.trade_id} closed (${reason}).${punishedLine}`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  return unknownAction(request_id, action);
}
