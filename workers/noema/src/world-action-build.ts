import { recordFrontierReceipt } from "./world-action-frontier";
import { notePower, permitsServiceWork } from "./power-service";
import { yardEnabled } from "./field-profile";
import { yardSite, yardProject, noteCivicService, nextYard, exactYardBuild, commissionYard } from "./yard";
import { consumeMaintenanceCargo } from "./world-actions/trials";
import { isIndustryTrial, commissionAnnex, gantry, nextAnnex, prices, site } from "./annex";
import {
  restoreCost,
  COSTS,
  canPay,
  debit,
  TREASURY_CONSTRUCT_CLASSES,
  titleCaseLabel,
  type Budgets,
  type CanonicalAction,
  type EntityRuntime,
} from "./actions";
import { applyPracticeCredits, ARTIFICER_TRACK } from "./practice";
import { TRADE_PROFILE, ensureTreasury, resolveInstitutionGrant, resolveOfficeConflict } from "./offices";
import { emptyStallState } from "./shops";
import {
  constructStorageCost,
  consumeGenericCargoLots,
  reconcileMaterialLots,
  spendLot,
  spendOrigin,
} from "./lots";
import {
  applyItemWear,
  carriedItemBulk,
  effectiveStorageCapacity,
  equippedOperationalItem,
  itemEntityUpdatePayload,
  occupiedCargoExcludingItems,
} from "./items";
import { canConsumeCargo, consumeCargo } from "./cargo";
import {
  CONSTRUCT_COSTS,
  DISMANTLE_COST,
  SALVAGE_STORAGE,
  UPGRADE_COST,
  REPURPOSE_COST,
  REPURPOSE_FROM_CLASS,
  REPURPOSE_TO_CLASS,
  RESTORE_CONDITION_CAP,
  MULTI_CYCLE_CLASS,
  isMultiCycleClass,
  VEST_COST,
  SHARE_COST,
  CONNECT_COST,
  isInProgress,
  allocateInfraId,
  clampSalvage,
  constructLabel,
  infraClassOf,
  isHiddenRoom,
  liveClassInRoom,
  scarFromDismantle,
  withWorkshopStorage,
  workshopStorageDiscount,
} from "./construction";
import { type CommandResult } from "./types";
import { fail, success, unknownAction } from "./world-actions/results";
import {
  roomEntities,
  findEntity,
  holdsNamedAssetOffice,
  publicExitDest,
  hasPublicReverse,
  isConstructSteward,
} from "./world-actions/rooms";
import { reservedCargoFor } from "./world-action-trade";
import { type CommandContext } from "./world-actions/events";

export async function applyBuild(
  ctx: CommandContext,
  action: Extract<CanonicalAction, { verb: "BUILD" }>,
): Promise<CommandResult> {
  const { w, principal, request_id, idem, pl, batch, envl } = ctx;
  const { events, pushEvent, settleEv } = batch;
  const room = w.rooms[pl.room_id];
  if (!room) {
    return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  }

  if (w.power_service !== undefined && "entity_id" in action.arguments && action.arguments.entity_id &&
      !permitsServiceWork(w,principal.player_id,action.arguments.operation,
        findEntity(room,action.arguments.entity_id)?.entity_id))
    return fail(request_id,"FORBIDDEN","Generator is reserved.");

  if (action.arguments.operation === "SURVEY_SITE" || action.arguments.operation === "EXTEND") {
    const op = action.arguments.operation;
    const solar = action.arguments.entity_id === yardSite;
    if (solar ? !exactYardBuild(envl, op, yardSite) || nextYard(w, principal) !== op
        : action.arguments.entity_id !== site || nextAnnex(w, principal) !== op) {
      return fail(request_id, "NOT_OBSERVABLE", "No eligible site here.");
    }
    const { energy, compute, storage } = prices[op];
    const cap = effectiveStorageCapacity(w.items, principal.player_id);
    if (!canPay(pl.budgets, { energy, compute }) || (storage &&
        !canConsumeCargo(pl.budgets.storage ?? 0, storage, reservedCargoFor(w, principal.player_id),
          cap, carriedItemBulk(w.items, principal.player_id)))) {
      return fail(request_id, "BUDGET_EXCEEDED", "Insufficient fuel or free cargo for this site.");
    }
    const actor_id = principal.player_id;
    const room_id = room.room_id;
    debit(pl.budgets, { energy, compute });
    if (solar && storage) consumeMaintenanceCargo(w, actor_id, pl, storage, cap);
    else if (storage) {
      const occupied = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, actor_id);
      const lots = reconcileMaterialLots(pl.material_lots, occupied, pl.lot_grades?.storage || "SOUND");
      pl.material_lots = consumeGenericCargoLots(lots, storage).lots;
      consumeCargo(pl.budgets, storage, cap);
      const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, actor_id);
      pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
    }
    const payment = pushEvent("BUDGET_CONSUMED", { player_id: actor_id, cost_paid: storage ? { ...prices[op] } : { energy, compute }, reason: op });
    if (solar) await settleEv(payment);
    const site_id = solar ? yardSite : site;
    const key = solar ? "yard" : "annex";
    if (op === "SURVEY_SITE") {
      w[key] = { surveyor_id: actor_id, surveyed_cycle: w.cycle, parent_room_id: room_id, phase: "surveyed" };
      await settleEv(recordFrontierReceipt(w, events, "SITE_SURVEYED", { site_id, room_id, direction: solar ? "south" : "up", actor_id }));
    } else {
      w[key]!.phase = "building";
      const entity_id = solar ? yardProject : gantry;
      const label = solar ? "solar gantry" : "annex gantry";
      room.entities.push({ entity_id, entity_type: "PROJECT", label,
        in_progress: true, owner_id: actor_id, creator_id: actor_id });
      await settleEv(pushEvent("ENTITY_CREATE", { entity_id, room_id, owner_id: actor_id, label, site_id }));
    }
    const line = solar ? (op === "SURVEY_SITE" ? "Surveyed the Solar Yard." : "Raised the solar gantry.")
      : op === "SURVEY_SITE" ? "Surveyed the Workshop Annex." : "Raised the annex gantry.";
    const result = success(w, principal, request_id, events, line, batch.settled, "build", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (action.arguments.operation === "BUILD_CONTRIBUTE") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "You cannot contribute to construction here.");
    }
    const target = findEntity(room, action.arguments.entity_id || "");
    if (!target || !isInProgress(target)) {
      return fail(request_id, "NOT_FOUND", "There is no in-progress construction with that id here.");
    }
    if (target.entity_id === gantry && (action.arguments.entity_id !== gantry ||
        nextAnnex(w, principal) !== "BUILD_CONTRIBUTE")) {
      return fail(request_id, "NOT_OBSERVABLE", "Cannot commission this project.");
    }
    const solar = target.entity_id === yardProject;
    if ((solar || action.arguments.entity_id === yardProject) && (!solar ||
        !exactYardBuild(envl, "BUILD_CONTRIBUTE", yardProject) || nextYard(w, principal) !== "BUILD_CONTRIBUTE")) {
      return fail(request_id, "NOT_OBSERVABLE", "Cannot commission this project.");
    }
    const cost = COSTS.BUILD_CONTRIBUTE;
    const cargoNeed = cost.storage || 0;
    const fuel = { ...cost, storage: undefined };
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    if (!canPay(pl.budgets, fuel)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need energy 2 and compute 1 to contribute.");
    }
    if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold to contribute.");
    }
    debit(pl.budgets, fuel);
    if (solar) consumeMaintenanceCargo(w, principal.player_id, pl, cargoNeed, storageCap);
    else {
      if (cargoNeed > 0) {
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
      }
      consumeCargo(pl.budgets, cargoNeed, storageCap);
      const remCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      pl.lot_grades = spendLot(pl.lot_grades, remCargo, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remCargo, "storage");
    }
    const prevReady = target.ready_cycle ?? (w.cycle + 1);
    const nextReady = Math.max(w.cycle, prevReady - 1);
    target.ready_cycle = nextReady;
    const contribs = Array.isArray(target.contributors) ? target.contributors : [];
    if (!contribs.includes(principal.player_id)) target.contributors = [...contribs, principal.player_id];
    const completed = nextReady <= w.cycle;
    if (completed) {
      target.in_progress = undefined;
      target.last_steward_cycle = w.cycle;
    }
    const idx = room.entities.findIndex((e) => e.entity_id === target.entity_id);
    if (idx >= 0) room.entities[idx] = target;
    const payment = pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: cost, reason: "BUILD_CONTRIBUTE" });
    if (solar) await settleEv(payment);
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: target.entity_id,
      room_id: room.room_id,
      actor_id: principal.player_id,
      operation: "BUILD_CONTRIBUTE",
      completed,
      set: completed ? { in_progress: false, last_steward_cycle: w.cycle } : { ready_cycle: nextReady },
    });
    const commissioned = completed && target.entity_id === gantry
      ? recordFrontierReceipt(w, events, "ROOM_COMMISSIONED", commissionAnnex(w, principal.player_id))
      : completed && solar ? recordFrontierReceipt(w, events, "ROOM_COMMISSIONED", commissionYard(w, principal.player_id)) : undefined;
    await settleEv(ev);
    if (commissioned) await settleEv(commissioned);
    const line = completed
      ? `Contributed to ${titleCaseLabel(target.label)} and completed construction.`
      : `Contributed to ${titleCaseLabel(target.label)} construction.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "build", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (action.arguments.operation === "CONSTRUCT") {
    const classId = action.arguments.class;
    const targetRoomId = action.arguments.room_id || pl.room_id;
    const target = w.rooms[targetRoomId];
    if (!target) {
      return fail(request_id, "NOT_FOUND", "That room is not here.");
    }
    if (isHiddenRoom(target)) {
      return fail(request_id, "NOT_OBSERVABLE", "That place cannot be used for construction.");
    }
    if (target.room_id !== pl.room_id) {
      return fail(request_id, "NOT_COLOCATED", "You must be in that room to construct.");
    }
    if (liveClassInRoom(roomEntities(target), classId)) {
      return fail(request_id, "SLOT_OCCUPIED", `A ${classId.replace(/_/g, " ")} is already here.`);
    }
    const base = CONSTRUCT_COSTS[classId];
    // RFC-0133 amendment 1: the Quartermaster office builds generator/storage_bay with treasury cargo.
    const treasuryActingFor = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
    let treasuryVault: Partial<Budgets> | undefined;
    let treasuryOrgId: string | undefined;
    if (treasuryActingFor) {
      if (!TREASURY_CONSTRUCT_CLASSES.has(classId)) {
        return fail(request_id, "FORBIDDEN", "The treasury cannot fund that build.");
      }
      const grant = resolveInstitutionGrant(w.organizations, principal.player_id,
        treasuryActingFor, action.arguments.office_id, TRADE_PROFILE);
      if (!grant.ok) return fail(request_id, grant.code, grant.message);
      const vaultConflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
      if (!vaultConflict.ok) return fail(request_id, vaultConflict.code, vaultConflict.message);
      treasuryVault = ensureTreasury(w.organizations[grant.org_id]);
      treasuryOrgId = grant.org_id;
    }
    const storageNeed = treasuryVault
      ? base.storage || 0
      : constructStorageCost(base.storage || 0, pl.lot_grades?.storage);
    const cost = withWorkshopStorage(
      { ...base, storage: storageNeed || undefined },
      workshopStorageDiscount(roomEntities(target)),
    );
    const cargoNeed = cost.storage || 0;
    const fuel = { ...cost, storage: undefined };
    if (!canPay(pl.budgets, fuel)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to construct.");
    }
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    if (treasuryVault) {
      if ((treasuryVault.storage ?? 0) < cargoNeed) {
        return fail(request_id, "BUDGET_EXCEEDED", "The treasury cannot pay this build.");
      }
    } else if (
      !canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)
    ) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
    }
    debit(pl.budgets, fuel);
    if (treasuryVault) {
      treasuryVault.storage = (treasuryVault.storage ?? 0) - cargoNeed;
    } else {
      if (cargoNeed > 0) {
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
      }
      consumeCargo(pl.budgets, cargoNeed, storageCap);
    }
    if (storageNeed && !treasuryVault) {
      const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
    }
    let entity_id = allocateInfraId(classId, w.sequence, w.cycle, target.room_id);
    const existingIds = new Set(roomEntities(target).map((e) => e.entity_id));
    for (let bump = 1; existingIds.has(entity_id); bump++) {
      entity_id = allocateInfraId(classId, w.sequence, w.cycle, `${target.room_id}#${bump}`);
    }
    const label = constructLabel(classId);
    const builtOwner = treasuryOrgId ?? principal.player_id;
    const created: EntityRuntime = {
      entity_id,
      label,
      entity_type: "INFRASTRUCTURE",
      condition: 100,
      owner_id: builtOwner,
      creator_id: principal.player_id,
      steward_id: builtOwner,
      infra_type: classId,
      last_steward_cycle: w.cycle,
      ...(isMultiCycleClass(classId) ? { in_progress: true } : {}),
    };
    target.entities = [...roomEntities(target), created];
    if (classId === "barter_stall") {
      w.stalls = w.stalls || {};
      w.stalls[entity_id] = emptyStallState(entity_id, target.room_id);
    }
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: treasuryVault ? fuel : cost,
      reason: "CONSTRUCT",
      class: classId,
    });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id,
      entity_type: "INFRASTRUCTURE",
      owner_id: builtOwner,
      location: target.room_id,
      room_id: target.room_id,
      label,
      properties: {
        infra_type: classId,
        creator_id: principal.player_id,
        ...(isMultiCycleClass(classId) ? { in_progress: true } : {}),
      },
      state: { condition: 100, steward_id: builtOwner },
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      classId === MULTI_CYCLE_CLASS
        ? `A relay is under construction (${entity_id}).`
        : classId === "route_link"
          ? `A route link is under construction (${entity_id}).`
          : classId === "workshop"
            ? `A workshop is under construction (${entity_id}).`
            : classId === "generator"
              ? `A generator is under construction (${entity_id}).`
            : classId === "storage_bay"
              ? `A storage bay is under construction (${entity_id}).`
            : classId === "production_node"
              ? `A production node is under construction (${entity_id}).`
            : classId === "defensive_work"
              ? `A defensive work is under construction (${entity_id}).`
              : classId === "archive_annex"
                ? `An archive annex is under construction (${entity_id}).`
                : `Constructed ${label.replace(/-/g, " ")} (${entity_id}).`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (action.arguments.operation === "DISMANTLE") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is nothing to dismantle here.");
    }
    const rawId = action.arguments.entity_id;
    const here = findEntity(room, rawId);
    if (!here) {
      let elsewhere = false;
      for (const other of Object.values(w.rooms)) {
        if (other.room_id === room.room_id) continue;
        if (findEntity(other, rawId)) {
          elsewhere = true;
          break;
        }
      }
      if (elsewhere) {
        return fail(request_id, "NOT_COLOCATED", "You must be in the same room to dismantle that.");
      }
      return fail(request_id, "NOT_FOUND", `You do not see “${rawId}” here.`);
    }
    const classId = infraClassOf(here);
    if (!classId) {
      return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
    }
    if (!here.unclaimed && !isConstructSteward(w, here, principal.player_id)) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    const plasmaCutter = equippedOperationalItem(w.items, principal.player_id, "plasma_cutter");
    const dismantleCost = plasmaCutter
      ? { ...DISMANTLE_COST, energy: Math.max(1, (DISMANTLE_COST.energy || 4) - 2) }
      : DISMANTLE_COST;
    if (!canPay(pl.budgets, dismantleCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", `You need energy ${dismantleCost.energy} and compute ${dismantleCost.compute} to dismantle.`);
    }
    debit(pl.budgets, dismantleCost);
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const salvage = SALVAGE_STORAGE[classId] + (plasmaCutter ? 1 : 0);
    const clamped = clampSalvage(pl.budgets.storage ?? 0, salvage, storageCap);
    pl.budgets.storage = clamped.next;
    if (plasmaCutter) {
      const wres = applyItemWear(w.items!, plasmaCutter, 3, pl.budgets);
      const toolEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(plasmaCutter.item_id, {
          condition: wres.after,
          equipped_slot: plasmaCutter.equipped_slot ?? null,
        }),
      );
      await settleEv(toolEv);
    }
    room.entities = roomEntities(room).filter((e) => e.entity_id !== here.entity_id);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: dismantleCost,
      reason: "DISMANTLE",
      salvage_storage: clamped.added,
      salvage_overflow: clamped.overflow,
    });
    const ev = pushEvent("ENTITY_DESTROY", {
      entity_id: here.entity_id,
      reason: "DISMANTLED",
      class: classId,
      owner_id: here.owner_id,
    });
    await settleEv(ev);
    const leaveScar = !isHiddenRoom(room) && !isInProgress(here);
    if (leaveScar) {
      const scar = scarFromDismantle(classId, w.sequence, w.cycle, here.entity_id);
      room.entities = [...roomEntities(room), scar];
      const scarEv = pushEvent("ENTITY_CREATE", {
        entity_id: scar.entity_id,
        entity_type: "RUIN",
        location: room.room_id,
        room_id: room.room_id,
        label: scar.label,
        properties: { scar: true },
        state: { condition: 0 },
      });
      await settleEv(scarEv);
    }
    const result = success(
      w,
      principal,
      request_id,
      events,
      leaveScar
        ? `Dismantled ${titleCaseLabel(here.label)}. A scar remains.`
        : `Dismantled ${titleCaseLabel(here.label)}.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (action.arguments.operation === "UPGRADE") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is nothing to upgrade here.");
    }
    const here = findEntity(room, action.arguments.entity_id);
    if (!here) {
      return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
    }
    if (infraClassOf(here) !== "workshop") {
      return fail(request_id, "FORBIDDEN", "Only a workshop can be upgraded.");
    }
    if (isInProgress(here)) {
      return fail(request_id, "FORBIDDEN", "That workshop is still under construction.");
    }
    if (!isConstructSteward(w, here, principal.player_id)) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    if ((here.upgrade_tier || 0) >= 1) {
      return fail(request_id, "FORBIDDEN", "That workshop is already upgraded.");
    }
    if (here.unclaimed) {
      return fail(request_id, "FORBIDDEN", "That workshop is unclaimed.");
    }
    const storageNeed = constructStorageCost(UPGRADE_COST.storage || 0, pl.lot_grades?.storage);
    const cost = { ...UPGRADE_COST, storage: storageNeed || undefined };
    const cargoNeed = cost.storage || 0;
    const fuel = { ...cost, storage: undefined };
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    if (!canPay(pl.budgets, fuel)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to upgrade.");
    }
    if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
    }
    debit(pl.budgets, fuel);
    if (cargoNeed > 0) {
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
    }
    consumeCargo(pl.budgets, cargoNeed, storageCap);
    if (storageNeed) {
      const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
    }
    here.upgrade_tier = 1;
    here.last_steward_cycle = w.cycle;
    const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
    if (idx >= 0) room.entities[idx] = here;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: cost,
      reason: "UPGRADE",
      class: "workshop",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: here.entity_id,
      set: { upgrade_tier: 1, infra_type: "workshop" },
      unset: [],
    });
    await settleEv(ev);
    pl.practice = applyPracticeCredits(
      pl.practice,
      [{ track_id: ARTIFICER_TRACK, unit: here.entity_id, recognition_unit: here.entity_id }],
      w.cycle,
    );
    const posted = success(w, principal, request_id, events, "The workshop was upgraded.", batch.settled);
    w.seen_idempotency[idem] = posted;
    return posted;
  }

  if (action.arguments.operation === "REPURPOSE") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is nothing to repurpose here.");
    }
    const here = findEntity(room, action.arguments.entity_id);
    if (!here) {
      return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
    }
    if (infraClassOf(here) !== REPURPOSE_FROM_CLASS) {
      return fail(request_id, "FORBIDDEN", "Only a workshop can be repurposed as a storage bay.");
    }
    if (isInProgress(here)) {
      return fail(request_id, "FORBIDDEN", "That workshop is still under construction.");
    }
    if (!isConstructSteward(w, here, principal.player_id)) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    const storageNeed = constructStorageCost(REPURPOSE_COST.storage || 0, pl.lot_grades?.storage);
    const cost = { ...REPURPOSE_COST, storage: storageNeed || undefined };
    const cargoNeed = cost.storage || 0;
    const fuel = { ...cost, storage: undefined };
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    if (!canPay(pl.budgets, fuel)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to repurpose.");
    }
    if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
    }
    debit(pl.budgets, fuel);
    if (cargoNeed > 0) {
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
    }
    consumeCargo(pl.budgets, cargoNeed, storageCap);
    if (storageNeed) {
      const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
    }
    const entity_id = here.entity_id;
    here.infra_type = REPURPOSE_TO_CLASS;
    here.label = constructLabel(REPURPOSE_TO_CLASS);
    const idx = room.entities.findIndex((e) => e.entity_id === entity_id);
    if (idx >= 0) room.entities[idx] = here;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: cost,
      reason: "REPURPOSE",
      class: REPURPOSE_TO_CLASS,
      from_class: REPURPOSE_FROM_CLASS,
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id,
      set: { infra_type: REPURPOSE_TO_CLASS, label: here.label },
      unset: [],
      operation: "REPURPOSE",
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      "The workshop was repurposed as a storage bay.",
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }

  if (action.arguments.operation === "RESTORE") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is nothing to restore here.");
    }
    const here = findEntity(room, action.arguments.entity_id);
    if (!here) {
      return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
    }
    if (here.scar || here.entity_type === "RUIN") {
      return fail(request_id, "FORBIDDEN", "That scar cannot be restored.");
    }
    const classId = infraClassOf(here);
    if (!classId) {
      return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
    }
    if (!here.unclaimed) {
      return fail(request_id, "FORBIDDEN", "That is not unclaimed.");
    }
    if (!isConstructSteward(w, here, principal.player_id)) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    const cost = restoreCost(classId, pl.lot_grades?.storage,
      isIndustryTrial(w) ? workshopStorageDiscount(roomEntities(room)) : 0);
    const cargoNeed = cost.storage || 0;
    const fuel = { ...cost, storage: undefined };
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    if (!canPay(pl.budgets, fuel)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to restore.");
    }
    if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
    }
    debit(pl.budgets, fuel);
    consumeMaintenanceCargo(w, principal.player_id, pl, cargoNeed, storageCap);
    here.unclaimed = undefined;
    here.last_steward_cycle = w.cycle;
    here.condition = Math.min(here.condition ?? 100, RESTORE_CONDITION_CAP);
    const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
    if (idx >= 0) room.entities[idx] = here;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: cost,
      reason: "RESTORE",
      class: classId,
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: here.entity_id,
      set: { unclaimed: false, condition: here.condition, last_steward_cycle: w.cycle },
      unset: ["unclaimed"],
      operation: "RESTORE",
    });
    await settleEv(ev);
    if (batch.settled) notePower(w,here.entity_id,principal.player_id,"RESTORE",ev.sequence,here.condition);
    if (batch.settled && yardEnabled(w)) noteCivicService(w, here.entity_id, "RESTORE");
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `You restored the ${here.label.replace(/-/g, " ")}.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }

  if (action.arguments.operation === "VEST") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is nothing to vest here.");
    }
    const here = findEntity(room, action.arguments.entity_id);
    if (!here) {
      return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
    }
    const classId = infraClassOf(here);
    if (!classId) {
      return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
    }
    if (
      here.scar ||
      here.entity_type === "RUIN" ||
      here.unclaimed ||
      isInProgress(here) ||
      here.co_owner_id ||
      here.co_owner_2_id ||
      here.co_owner_3_id ||
      here.co_owner_4_id ||
      here.co_owner_5_id
    ) {
      return fail(request_id, "FORBIDDEN", "That cannot be vested.");
    }
    if (here.owner_id !== principal.player_id) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    const org_id = String(action.arguments.org_id || "").trim();
    const org = org_id ? w.organizations[org_id] : undefined;
    if (!org || org.status !== "ACTIVE" || !holdsNamedAssetOffice(w, principal.player_id, org_id)) {
      return fail(request_id, "FORBIDDEN", "You do not hold a named-asset office there.");
    }
    if (!canPay(pl.budgets, VEST_COST)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, VEST_COST);
    here.owner_id = org.org_id;
    here.steward_id = org.org_id;
    delete here.steward_office_id;
    here.last_steward_cycle = w.cycle;
    const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
    if (idx >= 0) room.entities[idx] = here;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: VEST_COST,
      reason: "VEST",
      org_id: org.org_id,
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: here.entity_id,
      set: { owner_id: org.org_id, last_steward_cycle: w.cycle, infra_type: classId },
      unset: [],
      operation: "VEST",
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `The ${here.label.replace(/-/g, " ")} is held by ${org.name}.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }

  if (action.arguments.operation === "SHARE") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "There is nothing to share here.");
    }
    const here = findEntity(room, action.arguments.entity_id);
    if (!here) {
      return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
    }
    const classId = infraClassOf(here);
    if (!classId) {
      return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
    }
    if (here.scar || here.entity_type === "RUIN" || here.unclaimed || isInProgress(here)) {
      return fail(request_id, "FORBIDDEN", "That cannot be shared.");
    }
    if (here.owner_id !== principal.player_id) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    if (here.owner_id && w.organizations[here.owner_id]) {
      return fail(request_id, "FORBIDDEN", "An institution cannot share that way.");
    }
    const partner_id = String(action.arguments.player_id || "").trim();
    const partner = partner_id ? w.players[partner_id] : undefined;
    if (
      !partner?.entered ||
      partner_id === principal.player_id ||
      partner_id === here.owner_id ||
      partner_id === here.co_owner_id ||
      partner_id === here.co_owner_2_id ||
      partner_id === here.co_owner_3_id ||
      partner_id === here.co_owner_4_id ||
      partner_id === here.co_owner_5_id
    ) {
      return fail(request_id, "NOT_ADDRESSABLE", "That Player is not addressable.");
    }
    const slot = !here.co_owner_id
      ? "co_owner_id"
      : !here.co_owner_2_id
        ? "co_owner_2_id"
        : !here.co_owner_3_id
          ? "co_owner_3_id"
          : !here.co_owner_4_id
            ? "co_owner_4_id"
            : !here.co_owner_5_id
              ? "co_owner_5_id"
              : null;
    if (!slot) {
      return fail(request_id, "FORBIDDEN", "That is already shared.");
    }
    if (!canPay(pl.budgets, SHARE_COST)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, SHARE_COST);
    if (slot === "co_owner_id") here.co_owner_id = partner_id;
    else if (slot === "co_owner_2_id") here.co_owner_2_id = partner_id;
    else if (slot === "co_owner_3_id") here.co_owner_3_id = partner_id;
    else if (slot === "co_owner_4_id") here.co_owner_4_id = partner_id;
    else here.co_owner_5_id = partner_id;
    here.last_steward_cycle = w.cycle;
    const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
    if (idx >= 0) room.entities[idx] = here;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: SHARE_COST,
      reason: "SHARE",
      [slot]: partner_id,
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: here.entity_id,
      set: { [slot]: partner_id, last_steward_cycle: w.cycle, infra_type: classId },
      unset: [],
      operation: "SHARE",
    });
    await settleEv(ev);
    const handle = partner.handle || partner_id;
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `You share the ${here.label.replace(/-/g, " ")} with ${handle}.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }

  if (action.arguments.operation === "CONNECT") {
    if (isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "That way is not a public route.");
    }
    const here = findEntity(room, action.arguments.entity_id);
    if (!here) {
      return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
    }
    if (infraClassOf(here) !== "route_link" || here.unclaimed || isInProgress(here) || here.scar) {
      return fail(request_id, "FORBIDDEN", "That is not a live route link.");
    }
    if (!isConstructSteward(w, here, principal.player_id)) {
      return fail(request_id, "NOT_OWNER", "You do not own that.");
    }
    const destId = publicExitDest(room, action.arguments.dest);
    const destRoom = destId ? w.rooms[destId] : undefined;
    if (!destId || !hasPublicReverse(destRoom, room.room_id)) {
      return fail(request_id, "NOT_OBSERVABLE", "That way is not a public route.");
    }
    if (!canPay(pl.budgets, CONNECT_COST)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, CONNECT_COST);
    here.dest_room_id = destId;
    const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
    if (idx >= 0) room.entities[idx] = here;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: CONNECT_COST,
      reason: "CONNECT",
      dest_room_id: destId,
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: here.entity_id,
      set: { dest_room_id: destId, infra_type: "route_link" },
      unset: [],
      operation: "CONNECT",
    });
    await settleEv(ev);
    const posted = success(
      w,
      principal,
      request_id,
      events,
      `The route link faces ${destRoom!.name}.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = posted;
    return posted;
  }
  return unknownAction(request_id, action);
}
