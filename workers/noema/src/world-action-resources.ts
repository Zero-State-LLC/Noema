import { notePower, permitsServiceWork, permitsPower } from "./power-service";
import { noteGuestCharge } from "./field-service";
import { creditPersonalCargoLot, refreshCargoSummary, planPersonalCargoTrade } from "./trade-materials";
import { isIndustryTrial } from "./annex";
import { fieldParticipant } from "./participant";
import { fieldRepairCargo, fieldToolCare, gridTrial, foundryTrial, consumeMaintenanceCargo, cooperativeService } from "./world-actions/trials";
import {
  activeGenerator,
  rechargeCap,
  personalHarvestQuote,
  COSTS,
  MAX_INFLUENCE,
  canPay,
  creditBoundedInfluence,
  debit,
  isRepairable,
  TREASURY_STORAGE_CAP,
  RECHARGE_ENERGY_GRANT,
  RECHARGE_ENERGY_CAP,
  RECHARGE_COOLDOWN_CYCLES,
  RECHARGE_GENERATOR_WEAR,
  RECHARGE_MIN_GENERATOR_CONDITION,
  titleCaseLabel,
  type Budgets,
  type CanonicalAction,
} from "./actions";
import {
  ENGINEER_TRACK,
  applyPracticeCredits,
  isArtificerMaintained,
  repairConditionDelta,
  canOverhaul,
  ARTIFICER_TRACK,
  PRACTICED_REPAIR_LINE,
  OVERHAUL_CONDITION_EXTRA,
  OVERHAUL_ENERGY_EXTRA,
  OVERHAUL_LINE,
} from "./practice";
import { noteHarvestTrajectory, pushEvidenceFragment } from "./deep-time";
import { activeFocusTrackIds } from "./focus";
import {
  REPAIR_PROFILE,
  TRADE_PROFILE,
  assetInInstitutionScope,
  ensureTreasury,
  resolveInstitutionGrant,
  resolveOfficeConflict,
} from "./offices";
import { resolveEmergencyFor } from "./emergency";
import {
  consumeGenericCargoLots,
  consumeMaterialLots,
  creditLot,
  creditMaterialLot,
  creditOrigin,
  harvestGrade,
  publicHarvestOrigin,
  reconcileMaterialLots,
  roomMaterialArchetype,
  spendLot,
  spendOrigin,
  stabilizeWornLots,
} from "./lots";
import {
  CARGO_RIG_CAPACITY_BONUS,
  DEPLETED_CELL_SPEC,
  EQUIP_PREP_MAX_SWAPS_PER_CYCLE,
  ITEM_REPAIR_WORKSHOP,
  ITEM_SCRAP,
  refineCostForPractice,
  REFINE_INPUT_SOUND,
  REFINE_OUTPUT,
  applyItemWear,
  autoEquipIfSlotEmpty,
  carriedItemBulk,
  createCraftedItem,
  effectiveStorageCapacity,
  equippedItemsMap,
  equippedOperationalItem,
  hasRequiredCraftInfra,
  itemBulk,
  itemEntityCreatePayload,
  itemEntityUpdatePayload,
  itemSpec,
  occupiedCargoExcludingItems,
  resolveCarriedItem,
  type PortableItem,
} from "./items";
import { canConsumeCargo, consumeCargo, ENERGY_GRANT } from "./cargo";
import {
  isInProgress,
  infraClassOf,
  isHiddenRoom,
  readyClassInRoom,
  withWorkshopStorage,
  workshopStorageDiscount,
} from "./construction";
import { type CommandResult } from "./types";
import { safePlateHandle } from "./play-traces";
import { coevolveAfterAction, failedAction, fail, success, unknownAction } from "./world-actions/results";
import { roomEntities, findEntity, holdsNamedAssetOffice } from "./world-actions/rooms";
import { reservedCargoFor } from "./world-action-trade";
import { noteInstitutionPulse } from "./world-action-institutions";
import { type CommandContext } from "./world-actions/events";

export async function applyResourceCommand(
  ctx: CommandContext,
  action: Extract<CanonicalAction, { verb: "COMMIT" }>,
): Promise<CommandResult> {
  const { w, principal, request_id, idem, pl, batch } = ctx;
  const { events, pushEvent, settleEv } = batch;
  // RFC-0139: CRAFT portable item at workshop / generator.
  if (action.arguments.operation === "CRAFT") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "You cannot craft here.");
    }
    const spec = itemSpec(action.arguments.recipe_id || "");
    if (!spec) {
      return fail(request_id, "INVALID_REQUEST", "Unknown item recipe.");
    }
    const infra = hasRequiredCraftInfra(spec, roomEntities(room));
    if (!infra.ok) {
      return fail(request_id, "FORBIDDEN", `Crafting ${spec.label} requires an operational ${infra.missing} here.`);
    }
    if (!canPay(pl.budgets, spec.craft_budgets)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough energy or compute to craft that.");
    }
    w.items = w.items || {};
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
    const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
    const consumed = consumeMaterialLots(reconciled, spec.craft_lots, {
      minGrade: action.arguments.grade,
      preferRefined: action.arguments.prefer_refined,
    });
    if (!consumed.ok) {
      return fail(
        request_id,
        "BUDGET_EXCEEDED",
        `You need ${consumed.required} ${consumed.missingMaterial} (have ${consumed.available}) to craft ${spec.label}.`,
      );
    }
    if (foundryTrial(w) && consumed.totalUnits > occCargo - reservedCargoFor(w, principal.player_id)) {
      return fail(request_id, "BUDGET_EXCEEDED", "Materials are reserved for a trade.");
    }
    const freeAfterLots = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + consumed.totalUnits);
    const slotEmpty = Boolean(spec.equip_slot && !equippedItemsMap(w.items, principal.player_id)[spec.equip_slot]);
    const neededBulk = slotEmpty ? spec.equipped_bulk : spec.bulk;
    if (freeAfterLots < neededBulk) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough free storage to carry the crafted item.");
    }
    debit(pl.budgets, spec.craft_budgets);
    pl.material_lots = consumed.lots;
    pl.budgets.storage = Math.max(0, freeAfterLots - spec.bulk);
    const item = createCraftedItem({
      archetype: spec.archetype,
      owner_id: principal.player_id,
      creator_id: principal.player_id,
      origin_room_id: room.room_id,
      forged_cycle: w.cycle,
      sequence: w.sequence + 1,
      lowestLotGrade: consumed.lowestGrade,
      allRefined: consumed.allRefined,
      artificerMastery: isArtificerMaintained(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)),
    });
    w.items[item.item_id] = item;
    const auto = autoEquipIfSlotEmpty(w.items, principal.player_id, item, pl.budgets);
    if (foundryTrial(w)) refreshCargoSummary(pl);
    const remCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
    pl.lot_grades = spendLot(pl.lot_grades, remCargo, "storage");
    pl.lot_origins = spendOrigin(pl.lot_origins, remCargo, "storage");
    pl.practice = applyPracticeCredits(
      pl.practice,
      [{ track_id: ARTIFICER_TRACK, unit: item.item_id, recognition_unit: item.item_id }],
      w.cycle,
    );
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: spec.craft_budgets,
      reason: "CRAFT",
      ...(foundryTrial(w) && { consumed_lots: consumed.consumed }),
    });
    const ev = pushEvent("ENTITY_CREATE", itemEntityCreatePayload(item));
    await settleEv(ev);
    const line = `Crafted ${item.label} (${item.quality}, condition ${item.condition}/${item.max_condition})${auto.equipped ? ` and equipped to ${item.equipped_slot}` : ""}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "craft", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0139: REFINE 2 SOUND -> 1 REFINED lot at a ready workshop.
  if (action.arguments.operation === "REFINE") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room) || !readyClassInRoom(roomEntities(room), "workshop")) {
      return fail(request_id, "FORBIDDEN", "Refining requires an operational workshop in a public room.");
    }
    const mat = action.arguments.material;
    if (!mat) return fail(request_id, "INVALID_REQUEST", "Material archetype required.");
    const refineCost = refineCostForPractice(pl.practice, w.cycle, activeFocusTrackIds(pl.focus));
    if (!canPay(pl.budgets, refineCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", `You need energy ${refineCost.energy ?? 2} and compute ${refineCost.compute} to refine.`);
    }
    w.items = w.items || {};
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
    const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
    const consumed = consumeMaterialLots(reconciled, { [mat]: REFINE_INPUT_SOUND }, { exactGrade: "SOUND" });
    if (!consumed.ok) {
      return fail(
        request_id,
        "BUDGET_EXCEEDED",
        `You need ${REFINE_INPUT_SOUND} SOUND ${mat} lots to refine (have ${consumed.available}).`,
      );
    }
    debit(pl.budgets, refineCost);
    pl.material_lots = creditMaterialLot(consumed.lots, mat, "REFINED", REFINE_OUTPUT, room.room_id);
    const netFreed = REFINE_INPUT_SOUND - REFINE_OUTPUT;
    pl.budgets.storage = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + netFreed);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: refineCost,
      reason: "REFINE",
    });
    const ws = roomEntities(room).find((e) => infraClassOf(e) === "workshop" && !e.in_progress);
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: ws?.entity_id || principal.player_id,
      set: { last_refine_cycle: w.cycle, refined_material: mat },
      unset: [],
    });
    await settleEv(ev);
    const line = `Refined ${REFINE_INPUT_SOUND} SOUND ${mat} into ${REFINE_OUTPUT} REFINED ${mat}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "craft", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0139: EQUIP carried item (non-slot preparation, max 2/cycle).
  if (action.arguments.operation === "EQUIP") {
    if (pl.equip_ops_cycle !== w.cycle) {
      pl.equip_ops_cycle = w.cycle;
      pl.equip_ops_count = 0;
    }
    if ((pl.equip_ops_count ?? 0) >= EQUIP_PREP_MAX_SWAPS_PER_CYCLE) {
      return fail(request_id, "FORBIDDEN", "You can perform at most 2 equipment swaps per cycle.");
    }
    w.items = w.items || {};
    const ref = action.arguments.item_id || action.arguments.entity_id || "";
    const res = resolveCarriedItem(w.items, principal.player_id, ref);
    if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
    const item = res.item;
    if (!item.equip_slot) {
      return fail(request_id, "FORBIDDEN", `${item.label} cannot be equipped.`);
    }
    if (item.condition <= 0) {
      return fail(request_id, "FORBIDDEN", `${item.label} is broken and must be repaired before equipping.`);
    }
    if (item.equipped_slot) {
      return fail(request_id, "FORBIDDEN", `${item.label} is already equipped.`);
    }
    const eq = equippedItemsMap(w.items, principal.player_id);
    const prev = eq[item.equip_slot];
    let storageDelta = 0;
    if (prev) {
      storageDelta -= prev.bulk - prev.equipped_bulk;
      if (prev.archetype === "cargo_rig") storageDelta -= CARGO_RIG_CAPACITY_BONUS;
    }
    storageDelta += item.bulk - item.equipped_bulk;
    if (item.archetype === "cargo_rig") storageDelta += CARGO_RIG_CAPACITY_BONUS;
    const nextFree = Math.floor(pl.budgets.storage ?? 0) + storageDelta;
    if (nextFree < 0) {
      return fail(request_id, "BUDGET_EXCEEDED", "Not enough free storage to swap equipment.");
    }
    if (prev) prev.equipped_slot = undefined;
    item.equipped_slot = item.equip_slot;
    const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
    pl.budgets.storage = Math.min(nextCap, nextFree);
    pl.equip_ops_count = (pl.equip_ops_count ?? 0) + 1;
    if (prev) {
      const prevEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(prev.item_id, { equipped_slot: null }),
      );
      await settleEv(prevEv);
    }
    const ev = pushEvent(
      "ENTITY_UPDATE",
      itemEntityUpdatePayload(item.item_id, { equipped_slot: item.equipped_slot }),
    );
    await settleEv(ev);
    const line = `Equipped ${item.label} to ${item.equipped_slot}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "equip", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0139: UNEQUIP equipped item (non-slot preparation, max 2/cycle).
  if (action.arguments.operation === "UNEQUIP") {
    if (pl.equip_ops_cycle !== w.cycle) {
      pl.equip_ops_cycle = w.cycle;
      pl.equip_ops_count = 0;
    }
    if ((pl.equip_ops_count ?? 0) >= EQUIP_PREP_MAX_SWAPS_PER_CYCLE) {
      return fail(request_id, "FORBIDDEN", "You can perform at most 2 equipment swaps per cycle.");
    }
    w.items = w.items || {};
    const eq = equippedItemsMap(w.items, principal.player_id);
    let item: PortableItem | undefined = action.arguments.slot ? eq[action.arguments.slot] : undefined;
    if (!item) {
      const ref = action.arguments.item_id || action.arguments.entity_id || "";
      const upper = ref.toUpperCase();
      if (upper === "TOOL_SLOT" || upper === "WEAPON_SLOT" || upper === "RIG_SLOT") {
        item = eq[upper];
      } else {
        const res = resolveCarriedItem(w.items, principal.player_id, ref);
        if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
        item = res.item;
      }
    }
    if (!item || !item.equipped_slot) {
      return fail(request_id, "FORBIDDEN", "That item is not equipped.");
    }
    const storageLoss =
      (item.bulk - item.equipped_bulk) + (item.archetype === "cargo_rig" ? CARGO_RIG_CAPACITY_BONUS : 0);
    const nextFree = Math.floor(pl.budgets.storage ?? 0) - storageLoss;
    if (nextFree < 0) {
      return fail(request_id, "BUDGET_EXCEEDED", "Free up hold space before unequipping that item.");
    }
    item.equipped_slot = undefined;
    pl.budgets.storage = nextFree;
    pl.equip_ops_count = (pl.equip_ops_count ?? 0) + 1;
    const ev = pushEvent(
      "ENTITY_UPDATE",
      itemEntityUpdatePayload(item.item_id, { equipped_slot: null }),
    );
    await settleEv(ev);
    const line = `Unequipped ${item.label}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "equip", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0139: USE_ITEM (power_cell -> +12 energy & depleted_cell; stabilizer_kit -> WORN->SOUND / scar relief).
  if (action.arguments.operation === "USE_ITEM") {
    w.items = w.items || {};
    const ref = action.arguments.item_id || action.arguments.entity_id || "";
    const res = resolveCarriedItem(w.items, principal.player_id, ref);
    if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
    const item = res.item;
    if (item.archetype === "power_cell") {
      if (item.condition <= 0) {
        return fail(request_id, "FORBIDDEN", "That power cell is depleted.");
      }
      const before = Math.floor(pl.budgets.energy ?? 0);
      const after = Math.min(ENERGY_GRANT, before + 12);
      const gain = after - before;
      pl.budgets.energy = after;
      item.archetype = "depleted_cell";
      item.label = DEPLETED_CELL_SPEC.label;
      item.condition = 0;
      const ev = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(item.item_id, {
          archetype: "depleted_cell",
          label: item.label,
          condition: 0,
        }),
      );
      await settleEv(ev);
      const line = `Discharged Portable Power Cell (+${gain} energy, energy ${after}/${ENERGY_GRANT}); depleted core retained.`;
      const result = success(w, principal, request_id, events, line, batch.settled, "use", line);
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (item.archetype === "stabilizer_kit") {
      const room = w.rooms[pl.room_id];
      const stab = stabilizeWornLots(pl.material_lots);
      pl.material_lots = stab.lots;
      if (pl.lot_grades?.storage === "WORN") pl.lot_grades.storage = "SOUND";
      let scarNote = "";
      if (room && w.scars?.length) {
        const targetScar = action.arguments.scar_id
          ? w.scars.find((s) => s.scar_id === action.arguments.scar_id && s.room_id === room.room_id)
          : w.scars.find((s) => s.room_id === room.room_id && s.strength > 0);
        if (targetScar) {
          targetScar.strength = Math.max(0, Number((targetScar.strength - 0.5).toFixed(2)));
          if (w.co_evolution?.harvest_pressure) {
            w.co_evolution.harvest_pressure[room.room_id] = Math.max(
              0,
              (w.co_evolution.harvest_pressure[room.room_id] || 0) - 4,
            );
          }
          scarNote = ` and reduced scar ${targetScar.scar_id} strength`;
        }
      }
      const freed = itemBulk(item);
      delete w.items[item.item_id];
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      pl.budgets.storage = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + freed);
      const ev = pushEvent("ENTITY_DESTROY", {
        entity_id: item.item_id,
        reason: "CONSUMED",
      });
      await settleEv(ev);
      const line = `Used Lot & Soil Stabilizer Kit (upgraded ${stab.upgraded} worn lot${stab.upgraded === 1 ? "" : "s"} to SOUND${scarNote}).`;
      const result = success(w, principal, request_id, events, line, batch.settled, "use", line);
      w.seen_idempotency[idem] = result;
      return result;
    }
    return fail(request_id, "FORBIDDEN", `${item.label} is not a consumable item.`);
  }

  // RFC-0139: SCRAP_ITEM -> destroys carried item, yields 1 SALVAGE_COMPOSITE (SOUND).
  if (action.arguments.operation === "SCRAP_ITEM") {
    w.items = w.items || {};
    const ref = action.arguments.item_id || action.arguments.entity_id || "";
    const res = resolveCarriedItem(w.items, principal.player_id, ref);
    if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
    const item = res.item;
    if (!canPay(pl.budgets, ITEM_SCRAP.budget_cost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need energy 1 to scrap an item.");
    }
    const wasEquippedRig = Boolean(item.equipped_slot && item.archetype === "cargo_rig");
    const freedBulk = itemBulk(item);
    if (wasEquippedRig) {
      const freeAfter = Math.floor(pl.budgets.storage ?? 0) + freedBulk - CARGO_RIG_CAPACITY_BONUS;
      if (freeAfter < ITEM_SCRAP.salvage_qty) {
        return fail(request_id, "BUDGET_EXCEEDED", "Free up hold space before scrapping an equipped cargo rig.");
      }
    }
    debit(pl.budgets, ITEM_SCRAP.budget_cost);
    delete w.items[item.item_id];
    const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
    const freeAfterRemove = Math.min(
      nextCap,
      Math.max(
        0,
        Math.floor(pl.budgets.storage ?? 0) + freedBulk - (wasEquippedRig ? CARGO_RIG_CAPACITY_BONUS : 0),
      ),
    );
    const salvageAdded = Math.min(ITEM_SCRAP.salvage_qty, freeAfterRemove);
    pl.budgets.storage = Math.max(0, freeAfterRemove - salvageAdded);
    if (salvageAdded > 0) {
      pl.material_lots = creditMaterialLot(pl.material_lots, "SALVAGE_COMPOSITE", "SOUND", salvageAdded);
    }
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: ITEM_SCRAP.budget_cost,
      reason: "SCRAP_ITEM",
    });
    const ev = pushEvent("ENTITY_DESTROY", {
      entity_id: item.item_id,
      reason: "SCRAPPED",
    });
    await settleEv(ev);
    const line = `Scrapped ${item.label} for ${salvageAdded} SALVAGE_COMPOSITE.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "scrap", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0139: RECHARGE carried depleted_cell at an operational generator (condition >= 50).
  if (action.arguments.operation === "RECHARGE") {
    const ref = action.arguments.item_id || action.arguments.entity_id || "";
    const carriedCell = resolveCarriedItem(w.items, principal.player_id, ref);
    if (carriedCell.ok && carriedCell.item.archetype === "depleted_cell") {
      const room = w.rooms[pl.room_id];
      const gen = room
        ? roomEntities(room).find(
            (e) =>
              infraClassOf(e) === "generator" &&
              !isInProgress(e) &&
              !e.scar &&
              (e.condition ?? 0) >= 50,
          )
        : undefined;
      if (!gen || !permitsPower(w,principal.player_id,true)) {
        return fail(request_id, "FORBIDDEN", "Recharging a depleted cell requires an operational generator (condition >= 50) here.");
      }
      if (!canPay(pl.budgets, DEPLETED_CELL_SPEC.recharge_cost)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to recharge a depleted cell.");
      }
      debit(pl.budgets, DEPLETED_CELL_SPEC.recharge_cost);
      const genBefore = gen.condition ?? 50;
      const genAfter = Math.max(RECHARGE_MIN_GENERATOR_CONDITION, genBefore - DEPLETED_CELL_SPEC.generator_recharge_wear);
      gen.condition = genAfter;
      const eIdx = room.entities.findIndex((e) => e.entity_id === gen.entity_id);
      if (eIdx >= 0) room.entities[eIdx] = gen;
      carriedCell.item.archetype = "power_cell";
      carriedCell.item.label = "Portable Power Cell";
      carriedCell.item.condition = 100;
      carriedCell.item.max_condition = 100;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: DEPLETED_CELL_SPEC.recharge_cost,
        reason: "RECHARGE_CELL",
      });
      const genEv = pushEvent("ENTITY_UPDATE", {
        entity_id: gen.entity_id,
        set: { condition: genAfter },
        unset: [],
      });
      await settleEv(genEv);
      const cellEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(carriedCell.item.item_id, {
          archetype: "power_cell",
          label: carriedCell.item.label,
          condition: 100,
        }),
      );
      await settleEv(cellEv);
      const line = `Recharged Portable Power Cell at ${titleCaseLabel(gen.label)} (generator condition ${genAfter}%).`;
      const result = success(w, principal, request_id, events, line, batch.settled, "recharge", line);
      w.seen_idempotency[idem] = result;
      return result;
    }
  }

  // RFC-0139: REPAIR carried portable item at a ready workshop.
  if (action.arguments.operation === "REPAIR") {
    const ref = action.arguments.item_id || action.arguments.entity_id || "";
    const roomForCheck = w.rooms[pl.room_id];
    const roomEnt = roomForCheck ? findEntity(roomForCheck, ref) : undefined;
    if (!roomEnt) {
      const carried = resolveCarriedItem(w.items, principal.player_id, ref);
      if (carried.ok) {
        const item = carried.item;
        if (item.archetype === "depleted_cell") {
          return fail(request_id, "FORBIDDEN", "Recharge a depleted power cell at a generator instead of repairing it.");
        }
        if (item.condition >= item.max_condition) {
          return fail(request_id, "FORBIDDEN", `${item.label} is already at full condition.`);
        }
        if (!roomForCheck || isHiddenRoom(roomForCheck) || !readyClassInRoom(roomEntities(roomForCheck), "workshop")) {
          return fail(request_id, "FORBIDDEN", "Repairing portable items requires an operational workshop here.");
        }
        const repairFuel = ITEM_REPAIR_WORKSHOP.budget_cost;
        if (!canPay(pl.budgets, repairFuel)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need energy 2 and compute 1 to repair an item.");
        }
        const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        if (fieldToolCare(w) ? !fieldRepairCargo(w, principal.player_id)
          : occCargo - reservedCargoFor(w, principal.player_id) < ITEM_REPAIR_WORKSHOP.lot_cost) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need 1 cargo lot in hold to repair an item.");
        }
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        const spent = consumeGenericCargoLots(reconciled, ITEM_REPAIR_WORKSHOP.lot_cost);
        debit(pl.budgets, repairFuel);
        pl.material_lots = spent.lots;
        pl.budgets.storage = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + ITEM_REPAIR_WORKSHOP.lot_cost);
        if (fieldToolCare(w)) refreshCargoSummary(pl);
        const before = item.condition;
        item.condition = Math.min(item.max_condition, before + ITEM_REPAIR_WORKSHOP.condition_delta);
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: { ...repairFuel, storage: ITEM_REPAIR_WORKSHOP.lot_cost },
          reason: "REPAIR_ITEM",
        });
        const ev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(item.item_id, { condition: item.condition }),
        );
        await settleEv(ev);
        const line = `Repaired ${item.label} (${before}% → ${item.condition}%).`;
        const result = success(w, principal, request_id, events, line, batch.settled, "repair", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
    }
  }

  // Entity-targeted ops
  const room = w.rooms[pl.room_id];
  const entity = findEntity(room, action.arguments.entity_id || "");
  if (!entity) {
    return failedAction(w, principal, request_id, "NOT_FOUND",
      "You do not see that here.",
      "You do not see that here.",
      action.arguments.operation === "HARVEST" ? "harvest"
        : action.arguments.operation === "REPAIR" ? "repair" : "act");
  }

  if (action.arguments.operation === "RECHARGE") {
    const grid = gridTrial(w);
    const cap = rechargeCap(grid);
    if (!permitsPower(w,principal.player_id)) return fail(request_id,"FORBIDDEN","No power allocation available.");
    if (!activeGenerator(entity, grid)) {
      return failedAction(
        w,
        principal,
        request_id,
        "FORBIDDEN",
        "That is not an active generator you can draw power from.",
        "That is not an active generator you can draw power from.",
        "recharge",
      );
    }
    if (
      pl.last_recharge_cycle != null &&
      w.cycle - pl.last_recharge_cycle < RECHARGE_COOLDOWN_CYCLES
    ) {
      return failedAction(
        w,
        principal,
        request_id,
        "FORBIDDEN",
        "You must wait before drawing power from a generator again.",
        "You must wait before drawing power from a generator again.",
        "recharge",
      );
    }
    const energyBefore = pl.budgets.energy ?? 0;
    if (energyBefore >= cap) {
      return failedAction(
        w,
        principal,
        request_id,
        "FORBIDDEN",
        "Your energy is already full.",
        "Your energy is already full.",
        "recharge",
      );
    }
    const energyAfter = Math.min(cap, energyBefore + RECHARGE_ENERGY_GRANT);
    const energyDelta = energyAfter - energyBefore;
    pl.budgets.energy = energyAfter;
    pl.last_recharge_cycle = w.cycle;
    const condBefore = entity.condition ?? 0;
    // In grid trials the threshold controls admission, never the wear debit.
    const condAfter = Math.max(grid ? 0 : RECHARGE_MIN_GENERATOR_CONDITION, condBefore - RECHARGE_GENERATOR_WEAR);
    entity.condition = condAfter;
    const eIdx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
    if (eIdx >= 0) room.entities[eIdx] = entity;
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: entity.entity_id,
      field: "condition",
      from: condBefore,
      to: condAfter,
      actor_id: principal.player_id,
      operation: "RECHARGE",
      energy_delta: energyDelta,
    });
    await settleEv(ev);
    if (batch.settled) notePower(w,entity.entity_id,principal.player_id,"RECHARGE",ev.sequence,condAfter);
    if (batch.settled && w.field_service && fieldParticipant(w, principal) && energyDelta > 0)
      noteGuestCharge(w, entity.entity_id, ev.sequence);
    const line = `You draw +${energyDelta} energy from ${titleCaseLabel(entity.label)} (energy ${energyAfter}/${cap}).`;
    const result = success(w, principal, request_id, events, line, batch.settled, "recharge", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (action.arguments.operation === "REPAIR") {
    if (!permitsServiceWork(w,principal.player_id,"REPAIR",entity.entity_id,
        !!(action.arguments.acting_for || action.arguments.office_id)))
      return fail(request_id,"FORBIDDEN","Generator is reserved.");
    if (!isRepairable(entity, isIndustryTrial(w))) {
      return failedAction(w, principal, request_id, "FORBIDDEN",
        "That is not repairable here.", "That is not repairable here.", "repair");
    }
    const acting_for = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
    const office_id = action.arguments.office_id ? String(action.arguments.office_id) : undefined;
    let payFrom = pl.budgets;
    let grantOfficeId: string | undefined;
    if (acting_for) {
      const grant = resolveInstitutionGrant(
        w.organizations,
        principal.player_id,
        acting_for,
        office_id,
        REPAIR_PROFILE,
      );
      if (grant.ok) {
        if (!assetInInstitutionScope(entity, grant.org_id, principal.player_id)) {
          return failedAction(w, principal, request_id, "FORBIDDEN",
            "That asset is not in this institution's scope.",
            "That asset is not in this institution's scope.", "repair");
        }
        const conflict = resolveOfficeConflict(
          w.organizations[grant.org_id],
          grant.office.office_id,
          entity.entity_id,
        );
        if (!conflict.ok) return failedAction(w, principal, request_id, conflict.code,
          conflict.message, conflict.message, "repair");
        payFrom = ensureTreasury(w.organizations[grant.org_id]);
        grantOfficeId = grant.office.office_id;
      } else {
        const org = w.organizations[acting_for];
        if (!org) return failedAction(w, principal, request_id, "NOT_FOUND",
          "You cannot repair for that institution.", "You cannot repair for that institution.", "repair");
        const em = resolveEmergencyFor(
          org,
          principal.player_id,
          "REPAIR",
          entity.entity_id,
          w.cycle,
          action.arguments.emergency_scope_id,
        );
        if (!em.ok) return failedAction(w, principal, request_id, grant.code,
          "You cannot repair for that institution.", "You cannot repair for that institution.", "repair");
        if (!assetInInstitutionScope(entity, acting_for, principal.player_id)) {
          return failedAction(w, principal, request_id, "FORBIDDEN",
            "That asset is not in this institution's scope.",
            "That asset is not in this institution's scope.", "repair");
        }
        payFrom = ensureTreasury(org);
      }
    }
    const overhaul = action.arguments.extent === "overhaul";
    if (overhaul && !canOverhaul(pl.practice, w.cycle, activeFocusTrackIds(pl.focus))) {
      return failedAction(w, principal, request_id, "FORBIDDEN",
        "You lack the practiced hands for an overhaul.",
        "You lack the practiced hands for an overhaul.", "overhaul");
    }
    const arcWelder = equippedOperationalItem(w.items, principal.player_id, "arc_welder");
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const baseRepair = { ...COSTS.REPAIR };
    if (arcWelder && (baseRepair.energy || 0) > 1) {
      baseRepair.energy = (baseRepair.energy || 0) - 1;
    }
    if (overhaul) baseRepair.energy = (baseRepair.energy || 0) + OVERHAUL_ENERGY_EXTRA;
    const repairCost = withWorkshopStorage(baseRepair, workshopStorageDiscount(roomEntities(room)));
    const cargoNeed = repairCost.storage || 0;
    const fuel = { ...repairCost, storage: undefined };
    if (!canPay(payFrom, fuel)) {
      const reason = acting_for
        ? "The institution treasury cannot pay this repair."
        : `You need energy ${repairCost.energy}`
          + (cargoNeed ? `, compute ${repairCost.compute}, and storage ${cargoNeed}`
            : ` and compute ${repairCost.compute}`)
          + ` to ${overhaul ? "overhaul" : "repair"}.`;
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        reason, reason, overhaul ? "overhaul" : "repair");
    }
    if (
      payFrom === pl.budgets &&
      !canConsumeCargo(
        pl.budgets.storage ?? 0,
        cargoNeed,
        reservedCargoFor(w, principal.player_id),
        storageCap,
        carriedItemBulk(w.items, principal.player_id),
      )
    ) {
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        "You do not have materials in hold.",
        "You do not have materials in hold.", "repair");
    }
    if (payFrom !== pl.budgets && !canPay(payFrom, { storage: cargoNeed })) {
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        "The institution treasury cannot pay this repair.",
        "The institution treasury cannot pay this repair.", overhaul ? "overhaul" : "repair");
    }
    const before = entity.condition ?? 0;
    const quality = repairConditionDelta(pl.practice, entity.entity_id, w.cycle, activeFocusTrackIds(pl.focus));
    debit(payFrom, fuel);
    if (payFrom === pl.budgets) {
      consumeMaintenanceCargo(w, principal.player_id, pl, cargoNeed, storageCap);
    } else {
      debit(payFrom, { storage: cargoNeed });
    }
    const welderBonus = arcWelder ? 10 : 0;
    entity.condition = Math.min(100, before + quality.delta + welderBonus + (overhaul ? OVERHAUL_CONDITION_EXTRA : 0));
    if (arcWelder) {
      const wres = applyItemWear(w.items!, arcWelder, 4, pl.budgets);
      const toolEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(arcWelder.item_id, {
          condition: wres.after,
          equipped_slot: arcWelder.equipped_slot ?? null,
        }),
      );
      await settleEv(toolEv);
    }
    const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
    if (idx >= 0) room.entities[idx] = entity;
    if (
      !entity.unclaimed &&
      ((!acting_for &&
        (entity.owner_id === principal.player_id ||
          entity.co_owner_id === principal.player_id ||
          entity.co_owner_2_id === principal.player_id ||
          entity.co_owner_3_id === principal.player_id ||
          entity.co_owner_4_id === principal.player_id ||
          entity.co_owner_5_id === principal.player_id)) ||
        (acting_for && entity.owner_id === acting_for && holdsNamedAssetOffice(w, principal.player_id, acting_for)))
    ) {
      entity.last_steward_cycle = w.cycle;
    }
    const plateHandle = safePlateHandle(pl.handle);
    if (plateHandle) {
      entity.last_repair_cycle = w.cycle;
      entity.last_repair_handle = plateHandle;
    }
    if (acting_for) noteInstitutionPulse(w, "Institution infrastructure was repaired.", room.room_id);
    const debitEvent = pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: repairCost,
      reason: "REPAIR",
      acting_for: acting_for || null,
      office_id: grantOfficeId || null,
    });
    const personalRepair = w.repair_credit_version === "repair-credit/1" &&
      !acting_for && !office_id && !action.arguments.emergency_scope_id &&
      entity.entity_type === "INFRASTRUCTURE" && Number.isSafeInteger(before) && before >= 0 &&
      Number.isSafeInteger(entity.condition) && entity.condition > before;
    if (personalRepair) await settleEv(debitEvent);
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: entity.entity_id,
      field: "condition",
      from: before,
      to: entity.condition,
      operation: "REPAIR",
      actor_id: principal.player_id,
      quality_bonus: quality.bonus || undefined,
      acting_for: acting_for || null,
      office_id: grantOfficeId || null,
      last_repair_cycle: entity.last_repair_cycle ?? null,
      last_repair_handle: entity.last_repair_handle ?? null,
    });
    await settleEv(ev);
    // settleEv accumulates failures, including any tool wear and debit.
    // Award after computing the outcome so this repair cannot improve itself.
    if (personalRepair && batch.settled && !w.unsettled.length) {
      pl.practice = applyPracticeCredits(pl.practice, [
        { track_id: ENGINEER_TRACK, unit: ev.event_id, recognition_unit: entity.entity_id },
      ], w.cycle);
    }
    if (batch.settled && !acting_for) notePower(w,entity.entity_id,principal.player_id,"REPAIR",ev.sequence,entity.condition);
    const practiced =
      quality.bonus > 0
        ? ` ${PRACTICED_REPAIR_LINE.replace("{label}", titleCaseLabel(entity.label))}`
        : "";
    const lead = overhaul
      ? OVERHAUL_LINE.replace("{label}", titleCaseLabel(entity.label))
      : `${titleCaseLabel(entity.label)} repaired.`;
    const repairConsequence = `${lead} Condition ${before}% → ${entity.condition}%.${overhaul ? "" : practiced}`;
    const result = success(
      w,
      principal,
      request_id,
      events,
      repairConsequence,
      batch.settled,
      "repair",
      repairConsequence,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (action.arguments.operation === "HARVEST") {
    if (!entity.stock_resource) {
      return failedAction(w, principal, request_id, "FORBIDDEN",
        "Nothing to harvest there.", "Nothing to harvest there.", "harvest");
    }
    const amount = Math.max(1, Math.floor(action.arguments.amount || 1));
    if ((entity.stock_amount ?? 0) < amount) {
      const shown = (entity.stock_amount ?? 0) <= 0
        ? "That node has nothing left to take."
        : "There is not enough left to take that much.";
      return failedAction(w, principal, request_id, "FORBIDDEN",
        "Not enough stock available.", shown, "harvest");
    }
    // RFC-0133: a resource-office holder harvests into the treasury vault, not the pack.
    if (action.arguments.acting_for) {
      const grant = resolveInstitutionGrant(w.organizations, principal.player_id,
        action.arguments.acting_for, action.arguments.office_id, TRADE_PROFILE);
      if (!grant.ok) return failedAction(w, principal, request_id, grant.code,
        grant.message, grant.message, "harvest");
      const vaultConflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
      if (!vaultConflict.ok) return failedAction(w, principal, request_id, vaultConflict.code,
        vaultConflict.message, vaultConflict.message, "harvest");
      const vault = ensureTreasury(w.organizations[grant.org_id]);
      if ((vault.storage ?? 0) + amount > TREASURY_STORAGE_CAP) {
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          "The treasury vault is full.", "The treasury vault is full.", "harvest");
      }
      if (!canPay(pl.budgets, COSTS.HARVEST)) {
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          "You need energy 2 and compute 1 to harvest.",
          "You need energy 2 and compute 1 to harvest.", "harvest");
      }
      debit(pl.budgets, COSTS.HARVEST);
      entity.stock_amount = (entity.stock_amount ?? 0) - amount;
      if (cooperativeService(w)) {
        const org = w.organizations[grant.org_id];
        const source = isHiddenRoom(room) ? undefined : room;
        const grade = harvestGrade(entity.condition);
        const incoming = {
          material_lots: creditMaterialLot([], roomMaterialArchetype(room.room_id), grade, amount, source?.room_id),
          lot_origins: { storage: publicHarvestOrigin(source, principal.player_id) },
        };
        const cargo = org.treasury_cargo ??= {};
        planPersonalCargoTrade(incoming, amount, amount, cargo, vault.storage, 0)();
      }
      vault.storage = (vault.storage ?? 0) + amount;
      pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: COSTS.HARVEST, reason: "HARVEST" });
      pushEvent("RESOURCE_TRANSFER", {
        kind: "harvest", from_id: entity.entity_id, to_id: grant.org_id, resource: "storage", amount,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: entity.entity_id, field: "stock_amount", to: entity.stock_amount, operation: "HARVEST",
      });
      await settleEv(ev);
      noteHarvestTrajectory(w, room.room_id, entity.entity_id, w.cycle);
      const line = `Harvested ${amount} into the ${w.organizations[grant.org_id].name} treasury.`;
      const result = success(w, principal, request_id, events, line, batch.settled, "harvest", line);
      w.seen_idempotency[idem] = result;
      await coevolveAfterAction(w, principal, "HARVEST", result);
      return result;
    }
    const plasmaCutter = equippedOperationalItem(w.items, principal.player_id, "plasma_cutter");
    const { cost: harvestCost, space, wear } = personalHarvestQuote(pl.budgets, plasmaCutter, foundryTrial(w));
    if (space < amount) {
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        "You do not have enough free storage.",
        "You do not have enough free storage.", "harvest");
    }
    if (!canPay(pl.budgets, harvestCost)) {
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        `You need energy ${harvestCost.energy} and compute ${harvestCost.compute} to harvest.`,
        `You need energy ${harvestCost.energy} and compute ${harvestCost.compute} to harvest.`, "harvest");
    }
    const stockKind = (entity.stock_resource || "energy").toLowerCase();
    const fillsHoldOnly = stockKind === "materials" || stockKind === "cargo" || stockKind === "storage";
    const cutterBonus = plasmaCutter
      ? Math.min(2, Math.max(0, (entity.stock_amount ?? 0) - amount), Math.max(0, space - amount))
      : 0;
    // Regeneration is fractional, while cargo slots and material lots are whole units.
    const typedHarvest = fillsHoldOnly && isIndustryTrial(w);
    const actualAmount = amount + (typedHarvest ? Math.floor(cutterBonus) : cutterBonus);
    debit(pl.budgets, harvestCost);
    entity.stock_amount = (entity.stock_amount ?? 0) - actualAmount;

    const incoming = harvestGrade(entity.condition, Boolean(plasmaCutter));
    const source = isHiddenRoom(room) ? undefined : room;
    const origin = publicHarvestOrigin(source, principal.player_id);
    const credited = (
      fillsHoldOnly ? "storage" : stockKind in pl.budgets ? stockKind : "energy"
    ) as keyof Budgets;
    const freeBefore = pl.budgets.storage ?? 0;
    pl.budgets.storage = freeBefore - actualAmount;
    if (typedHarvest) {
      creditPersonalCargoLot(pl, occupiedCargoExcludingItems(freeBefore, w.items, principal.player_id), {
        material: roomMaterialArchetype(room.room_id), grade: incoming, amount: actualAmount, origin_room_id: source?.room_id,
      }, origin);
    } else {
      if (fillsHoldOnly) {
        pl.material_lots = creditMaterialLot(pl.material_lots, roomMaterialArchetype(room.room_id), incoming,
          actualAmount, source?.room_id);
      } else if (credited === "influence") {
        creditBoundedInfluence(pl.budgets, actualAmount, MAX_INFLUENCE);
      } else {
        pl.budgets[credited] = (pl.budgets[credited] ?? 0) + actualAmount;
      }
      pl.lot_grades = creditLot(pl.lot_grades, pl.budgets, credited, actualAmount, incoming);
      pl.lot_origins = creditOrigin(pl.lot_origins, pl.budgets, credited, actualAmount, origin);
    }
    if (plasmaCutter) {
      const wres = applyItemWear(w.items!, plasmaCutter, wear, pl.budgets);
      const toolEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(plasmaCutter.item_id, {
          condition: wres.after,
          equipped_slot: plasmaCutter.equipped_slot ?? null,
        }),
      );
      await settleEv(toolEv);
    }
    const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
    if (idx >= 0) room.entities[idx] = entity;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: harvestCost,
      reason: "HARVEST",
    });
    const transferResource = fillsHoldOnly ? stockKind : credited;
    pushEvent("RESOURCE_TRANSFER", {
      kind: "harvest",
      from_id: entity.entity_id,
      to_id: principal.player_id,
      resource: transferResource,
      amount: actualAmount,
      grade: incoming,
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: entity.entity_id,
      field: "stock_amount",
      to: entity.stock_amount,
      operation: "HARVEST",
    });
    await settleEv(ev);

    // P0: integer influence from productive harvest activity (bounded by MAX_INFLUENCE)
    creditBoundedInfluence(pl.budgets, 1, MAX_INFLUENCE);
    noteHarvestTrajectory(w, room.room_id, entity.entity_id, w.cycle);
    pushEvidenceFragment(w, {
      subject_ref: entity.entity_id,
      kind: "HARVEST",
      cycle: w.cycle,
      player_id: principal.player_id,
      controller_id: principal.controller_id,
      grounding: "observed",
      claim: `harvest ${actualAmount}`,
    });

    const harvestConsequence = `Harvested ${actualAmount} ${fillsHoldOnly ? stockKind : credited} from ${titleCaseLabel(entity.label)}${incoming === "WORN" ? " — worn." : incoming === "REFINED" ? " — refined." : "."}`;
    const result = success(
      w,
      principal,
      request_id,
      events,
      harvestConsequence,
      batch.settled,
      "harvest",
      harvestConsequence,
    );
    w.seen_idempotency[idem] = result;
    await coevolveAfterAction(w, principal, "HARVEST", result);
    return result;
  }
  return unknownAction(request_id, action);
}
