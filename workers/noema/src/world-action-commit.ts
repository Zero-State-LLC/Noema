import { permitsServiceWork } from "./power-service";
import { planPersonalCargoTrade } from "./trade-materials";
import { cooperativeService } from "./world-actions/trials";
import {
  COSTS,
  allocateOrgId,
  assignedOrgRole,
  canPay,
  debit,
  isOrgMember,
  isOrgOfficer,
  orgCreateCost,
  SUPPLY_MAX,
  TREASURY_STORAGE_CAP,
  titleCaseLabel,
  type Budgets,
  type CanonicalAction,
  type EntityRuntime,
  type OrgRole,
} from "./actions";
import {
  CONTRACT_CATALOG_ID,
  DEFAULT_CONTRACT_DURATION,
  MAX_OPEN_CONTRACTS_PER_ORG,
  allocateContractId,
  applyContractPayout,
  clampContractReward,
  contractPredicateHolds,
  openContractsForOrg,
  parseContractKind,
  type CivicContract,
} from "./contracts";
import { deterministicId } from "./ids";
import { creditCommitmentDelivery } from "./diplomacy";
import {
  ARC_LANCE_INFLUENCE_DISCOUNT,
  SANCTION_BASE_COST,
  SANCTION_ROOM_RESTRICTION_CYCLES,
  SANCTION_WINDOW_CYCLES,
  evaluateInvestigation,
  pruneExpiredResidues,
  sanctionInfluenceDebit,
} from "./crime";
import {
  bumpImage,
  ensureCoevo,
  markQuarantine,
  noteGroundedProtocol,
  refreshSecondOrder,
  signalQuarantineMessage,
} from "./reputation";
import {
  captureBaseRegenRates,
  ensureDeepTime,
  orgCreateExtraInfluence,
  persistDeepTime,
  ratchetOnOrgCreate,
  recomputeEffectiveRegen,
} from "./deep-time";
import {
  creditDangerEvidence,
  creditInstitutionDanger,
  liveInstitutionHostileToward,
} from "./social-memory";
import {
  ACCESS_PROFILE,
  REPAIR_PROFILE,
  TRADE_PROFILE,
  emptyTreasury,
  ensureTreasury,
  occupiedOfficesFor,
  resolveInstitutionGrant,
  resolveOfficeConflict,
  vacateHolderOffices,
} from "./offices";
import { defaultEmergencyTemplates } from "./emergency";
import {
  STALL_DISCRETE_ITEMS_CAP,
  STALL_MIN_OPERATIONAL_CONDITION,
  STALL_TOTAL_LOTS_CAP,
  depositLotIntoStall,
} from "./shops";
import {
  consumeGenericCargoLots,
  consumeMaterialLots,
  reconcileMaterialLots,
  spendLot,
  spendOrigin,
  totalMaterialLots,
} from "./lots";
import {
  carriedItemBulk,
  effectiveStorageCapacity,
  equippedOperationalItem,
  itemBulk,
  itemEntityUpdatePayload,
  occupiedCargoExcludingItems,
  parseItemArchetype,
  playerCarriedItems,
  type PortableItem,
} from "./items";
import { canConsumeCargo, consumeCargo, ENERGY_GRANT } from "./cargo";
import { infraClassOf, isHiddenRoom, withWorkshopStorage, workshopStorageDiscount } from "./construction";
import { type CommandResult } from "./types";
import { fail, success } from "./world-actions/results";
import { roomEntities, findEntity } from "./world-actions/rooms";
import { reservedCargoFor } from "./world-action-trade";
import { applyAgreementForm, applyAgreementTerminate, applyFocus, applyAccessPolicy } from "./world-action-agreements";
import {
  settleOfficeHandoff,
  settleEmergencyHandoff,
  applySuccessionDesignate,
  applySuccessionRule,
  applySuccessionConsent,
  applyEmergencyCommand,
  applyOfficeCommand,
} from "./world-action-institutions";
import { applyContestDeclare, applyContestDefend, applyContestWithdraw } from "./world-action-contests";
import { applyReconstructCommand, applyAttest } from "./world-action-history";
import { type CommandContext } from "./world-actions/events";
import { applyResourceCommand } from "./world-action-resources";

export async function applyCommit(
  ctx: CommandContext,
  action: Extract<CanonicalAction, { verb: "COMMIT" }>,
): Promise<CommandResult> {
  const { w, principal, request_id, idem, pl, batch } = ctx;
  const { events, pushEvent, settleEv } = batch;
  if (action.arguments.operation === "CONTEST_DECLARE") {
    return applyContestDeclare(
      w,
      principal,
      request_id,
      idem,
      action.arguments,
      pl,
      events,
      pushEvent,
      settleEv,
    );
  }
  if (action.arguments.operation === "CONTEST_WITHDRAW") {
    return applyContestWithdraw(
      w,
      principal,
      request_id,
      idem,
      action.arguments,
      pl,
      events,
      pushEvent,
      settleEv,
    );
  }
  if (action.arguments.operation === "CONTEST_DEFEND") {
    return applyContestDefend(
      w,
      principal,
      request_id,
      idem,
      action.arguments,
      pl,
      events,
      pushEvent,
      settleEv,
    );
  }
  if (action.arguments.operation === "ATTEST") {
    return applyAttest(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "AGREEMENT_FORM") {
    return applyAgreementForm(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "AGREEMENT_TERMINATE") {
    return applyAgreementTerminate(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "ACCESS_POLICY") {
    return applyAccessPolicy(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "FOCUS") {
    return applyFocus(w, principal, request_id, idem, action.arguments, pl);
  }
  if (
    action.arguments.operation === "ORG_OFFICE_CREATE" ||
    action.arguments.operation === "ORG_OFFICE_ASSIGN" ||
    action.arguments.operation === "ORG_OFFICE_VACATE" ||
    action.arguments.operation === "ORG_OFFICE_RETIRE" ||
    action.arguments.operation === "ORG_OFFICE_ACT"
  ) {
    return applyOfficeCommand(
      w,
      principal,
      request_id,
      idem,
      action.arguments,
      pl,
      events,
      pushEvent,
      settleEv,
    );
  }
  if (
    action.arguments.operation === "ORG_EMERGENCY_ACTIVATE" ||
    action.arguments.operation === "ORG_EMERGENCY_REVOKE" ||
    action.arguments.operation === "ORG_EMERGENCY_DEFINE"
  ) {
    return applyEmergencyCommand(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "ORG_SUCCESSION_DESIGNATE") {
    return applySuccessionDesignate(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "ORG_SUCCESSION_CONSENT") {
    return applySuccessionConsent(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (action.arguments.operation === "ORG_SUCCESSION_RULE") {
    return applySuccessionRule(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
  }
  if (
    action.arguments.operation === "RECONSTRUCT" ||
    action.arguments.operation === "RECONSTRUCT_SUPERSEDE" ||
    action.arguments.operation === "RECONSTRUCT_PUBLISH"
  ) {
    return applyReconstructCommand(
      w,
      principal,
      request_id,
      idem,
      action.arguments,
      pl,
      events,
      pushEvent,
      settleEv,
    );
  }
  // ——— ORG_CREATE ———
  if (action.arguments.operation === "ORG_CREATE") {
    const extra = orgCreateExtraInfluence(w);
    const orgCost = orgCreateCost(extra);
    if (!canPay(pl.budgets, orgCost)) {
      return fail(
        request_id,
        "BUDGET_EXCEEDED",
        extra
          ? `Path dependence: you need influence ${orgCost.influence} and compute 2 to form another organization.`
          : "You need influence 5 and compute 2 to form an organization.",
      );
    }
    const name = String(action.arguments.name || "").trim();
    const charter = String(action.arguments.charter || "").trim();
    if (!name || !charter) {
      return fail(request_id, "INVALID_REQUEST", "name and charter required");
    }
    // Server allocates org_id unless agent supplied a fresh unused id
    let org_id = action.arguments.org_id?.trim();
    if (org_id) {
      if (w.organizations[org_id]) {
        return fail(request_id, "FORBIDDEN", "org_id already exists");
      }
    } else {
      let salt = 0;
      org_id = allocateOrgId(name, w.sequence + salt, w.cycle);
      while (w.organizations[org_id]) {
        salt += 1;
        org_id = allocateOrgId(name, w.sequence + salt, w.cycle);
      }
    }
    const orgQ = signalQuarantineMessage(action.arguments.signal);
    if (orgQ) {
      markQuarantine(w);
      return fail(request_id, "FORBIDDEN", orgQ);
    }
    debit(pl.budgets, orgCost);
    ratchetOnOrgCreate(w, w.cycle);
    bumpImage(pl, 1);
    refreshSecondOrder(w.players, principal.player_id);
    noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
    const members =
      action.arguments.initial_members && action.arguments.initial_members.length
        ? action.arguments.initial_members.map((m) => ({
            agent_id: m.agent_id,
            role: assignedOrgRole(m.role),
          }))
        : [{ agent_id: principal.player_id, role: "founder" as OrgRole }];
    if (!members.some((m) => m.agent_id === principal.player_id)) {
      members.unshift({ agent_id: principal.player_id, role: "founder" });
    } else {
      // Ensure creator is founder
      members.forEach((m) => {
        if (m.agent_id === principal.player_id) m.role = "founder";
      });
    }
    w.organizations[org_id] = {
      org_id,
      name,
      charter,
      status: "ACTIVE",
      creator_id: principal.player_id,
      members,
      created_cycle: w.cycle,
      offices: {},
      treasury: emptyTreasury(),
      emergency_templates: defaultEmergencyTemplates(),
      emergency_scopes: [],
    };
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: orgCost,
      reason: "ORG_CREATE",
    });
    const ev = pushEvent("ORG_CREATE", {
      org_id,
      name,
      charter,
      creator_id: principal.player_id,
      members,
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Organization formed: ${name} (${org_id}). You are founder.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— ORG_MEMBER_ADD ———
  if (action.arguments.operation === "ORG_MEMBER_ADD") {
    if (!canPay(pl.budgets, COSTS.ORG_MEMBER_ADD)) {
      return fail(
        request_id,
        "BUDGET_EXCEEDED",
        "You need influence 1 and compute 2 to invite a member.",
      );
    }
    const org_id = String(action.arguments.org_id || "").trim();
    const agent_id = String(action.arguments.agent_id || "").trim();
    const role = assignedOrgRole(action.arguments.role);
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") {
      return fail(request_id, "NOT_FOUND", "Organization not found.");
    }
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may invite.");
    }
    if (!w.players[agent_id]?.entered) {
      return fail(request_id, "FORBIDDEN", "Invitee is not active in the world.");
    }
    if (isOrgMember(org, agent_id)) {
      return fail(request_id, "FORBIDDEN", "Already a member.");
    }
    if (role === "founder") {
      return fail(request_id, "FORBIDDEN", "Cannot invite as founder.");
    }
    debit(pl.budgets, COSTS.ORG_MEMBER_ADD);
    org.members.push({
      agent_id,
      role: role === "officer" ? "officer" : role === "advisor" ? "advisor" : "member",
    });
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_MEMBER_ADD,
      reason: "ORG_MEMBER_ADD",
    });
    const ev = pushEvent("ORG_MEMBER_ADD", {
      org_id,
      agent_id,
      role: role === "officer" ? "officer" : role === "advisor" ? "advisor" : "member",
      by: principal.player_id,
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Invited ${agent_id} to ${org.name} as ${role === "officer" ? "officer" : role === "advisor" ? "advisor" : "member"}.`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— ORG_MEMBER_REMOVE (leave or remove) ———
  if (action.arguments.operation === "ORG_MEMBER_REMOVE") {
    const org_id = String(action.arguments.org_id || "").trim();
    let agent_id = String(action.arguments.agent_id || "").trim() || principal.player_id;
    const reason = String(action.arguments.reason || "REMOVED");
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") {
      return fail(request_id, "NOT_FOUND", "Organization not found.");
    }
    const selfLeave = agent_id === principal.player_id;
    if (!selfLeave && !isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may remove members.");
    }
    if (!isOrgMember(org, agent_id)) {
      return fail(request_id, "NOT_FOUND", "That Player is not a member.");
    }
    // Prevent removing last founder without another founder
    const target = org.members.find((m) => m.agent_id === agent_id)!;
    if (target.role === "founder") {
      const founders = org.members.filter((m) => m.role === "founder");
      if (founders.length <= 1 && org.members.length > 1) {
        return fail(
          request_id,
          "FORBIDDEN",
          "Cannot remove the only founder while other members remain.",
        );
      }
    }
    if (!canPay(pl.budgets, COSTS.ORG_MEMBER_REMOVE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_MEMBER_REMOVE);
    org.members = org.members.filter((m) => m.agent_id !== agent_id);
    const vacated = vacateHolderOffices(org, agent_id, w.cycle);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_MEMBER_REMOVE,
      reason: "ORG_MEMBER_REMOVE",
    });
    const ev = pushEvent("ORG_MEMBER_REMOVE", {
      org_id,
      agent_id,
      reason,
      by: principal.player_id,
    });
    await settleEv(ev);
    for (const office of vacated) {
      const vac = pushEvent("ENTITY_UPDATE", {
        entity_id: office.office_id,
        set: {
          office_status: "VACANT",
          holder_player_id: null,
          institution_id: org.org_id,
          office_kind: "INSTITUTION_OFFICE",
        },
        unset: ["holder_player_id"],
      });
      await settleEv(vac);
      await settleOfficeHandoff(w, org, office, agent_id, pushEvent, settleEv);
    }
    for (const scope of org.emergency_scopes || []) {
      await settleEmergencyHandoff(w, org, scope, agent_id, pushEvent, settleEv);
    }
    const result = success(
      w,
      principal,
      request_id,
      events,
      selfLeave
        ? `You left ${org.name}.`
        : `Removed ${agent_id} from ${org.name} (${reason}).`,
      batch.settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0133 SUPPLY: a resource-office holder hands treasury energy or cargo to a Player here.
  if (action.arguments.operation === "SUPPLY") {
    const a = action.arguments;
    const grant = resolveInstitutionGrant(
      w.organizations, principal.player_id, a.acting_for, a.office_id, TRADE_PROFILE);
    if (!grant.ok) return fail(request_id, grant.code, grant.message);
    const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
    if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
    const toId = String(a.player_id || "");
    const to = w.players[toId];
    if (toId === principal.player_id) return fail(request_id, "FORBIDDEN", "You cannot supply yourself.");
    if (!to?.entered || to.room_id !== pl.room_id) {
      return fail(request_id, "FORBIDDEN", "They are not here to receive supplies.");
    }
    const res = a.resource === "storage" ? "storage" : a.resource === "energy" ? "energy" : null;
    const amount = Math.floor(Number(a.amount) || 0);
    if (!res || amount < 1 || amount > SUPPLY_MAX) {
      return fail(request_id, "INVALID_REQUEST", `Supply 1 to ${SUPPLY_MAX} energy or storage.`);
    }
    const treasury = ensureTreasury(w.organizations[grant.org_id]);
    if ((treasury[res] ?? 0) < amount) {
      return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${res} in the treasury.`);
    }
    if (res === "storage" && (to.budgets.storage ?? 0) < amount) {
      return fail(request_id, "BUDGET_EXCEEDED", "They do not have enough free storage.");
    }
    if (res === "energy" && (to.budgets.energy ?? 0) + amount > ENERGY_GRANT) {
      return fail(request_id, "BUDGET_EXCEEDED", "They cannot take that much energy.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    if (res === "storage" && cooperativeService(w)) {
      const org = w.organizations[grant.org_id];
      const cargo = org.treasury_cargo ??= {};
      planPersonalCargoTrade(cargo, treasury.storage, amount, to,
        occupiedCargoExcludingItems(to.budgets.storage, w.items, toId), 0)();
    }
    treasury[res] = (treasury[res] ?? 0) - amount;
    if (res === "energy") {
      to.budgets.energy = (to.budgets.energy ?? 0) + amount;
    } else {
      to.budgets.storage = (to.budgets.storage ?? 0) - amount;
    }
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id, cost_paid: COSTS.ORG_OFFICE_ACT, reason: "SUPPLY",
    });
    const xfer = pushEvent("RESOURCE_TRANSFER", {
      transfer_id: `supply.${request_id}`, from_id: grant.org_id, to_id: toId, resource: res, amount,
    });
    await settleEv(xfer);
    creditCommitmentDelivery(w.agreements, {
      source_id: xfer.event_id,
      from_id: grant.org_id,
      to_id: toId,
      resource: res,
      amount,
      cycle: w.cycle,
      kind: "SUPPLY",
      acting_for_player_id: principal.player_id,
    });
    const line = `You supply ${amount} ${res === "storage" ? "cargo" : res} to ${to.handle || toId}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "supply", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0137 COMMEMORATE: anchor a crystallized lore attractor or fossilized public scar as a permanent MONUMENT.
  if (action.arguments.operation === "COMMEMORATE") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "This place cannot be commemorated.");
    }
    ensureDeepTime(w as never);
    const wantRef = String(action.arguments.attractor_id || action.arguments.scar_id || "").trim();
    const lore = (w.lore_attractors || []).find(
      (a) =>
        (!a.room_id || a.room_id === room.room_id) &&
        (a.basin === "crystallized" || a.weight >= 0.8) &&
        (!wantRef || a.attractor_id === wantRef),
    );
    const fossilScar = !lore
      ? (w.scars || []).find(
          (s) =>
            s.room_id === room.room_id &&
            s.visibility === "public" &&
            s.fossilized === true &&
            (!wantRef || s.scar_id === wantRef),
        )
      : undefined;
    const targetRef = lore?.attractor_id || fossilScar?.scar_id;
    const slugBase = (lore?.label || fossilScar?.domain || "memory")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "memory";
    if (!targetRef) {
      return fail(request_id, "NOT_FOUND", "There is no crystallized lore or fossilized scar here to commemorate.");
    }
    if (roomEntities(room).some((e) => e.commemorated_ref === targetRef)) {
      return fail(request_id, "FORBIDDEN", "That memory has already been commemorated here.");
    }
    if (!canPay(pl.budgets, COSTS.COMMEMORATE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need attention 2 and influence 1 to commemorate.");
    }
    debit(pl.budgets, COSTS.COMMEMORATE);
    const monumentId = deterministicId("entity.memorial", w.sequence, w.cycle, `${room.room_id}:${targetRef}`);
    const label = `memorial-${slugBase}`;
    const monument: EntityRuntime = {
      entity_id: monumentId,
      label,
      entity_type: "MONUMENT",
      condition: 100,
      owner_id: principal.player_id,
      commemorated_ref: targetRef,
    };
    room.entities = [...roomEntities(room), monument];
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.COMMEMORATE,
      reason: "COMMEMORATE",
    });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id: monumentId,
      room_id: room.room_id,
      label,
      entity_type: "MONUMENT",
      actor_id: principal.player_id,
      operation: "COMMEMORATE",
      commemorated_ref: targetRef,
    });
    await settleEv(ev);
    const line = `Commemorated ${label} in ${room.name}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "commemorate", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0137 REMEDIATE: steward an un-fossilized public economic scar (never RFC-0051 dismantle ruins).
  if (action.arguments.operation === "REMEDIATE") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "This place cannot be remediated.");
    }
    ensureDeepTime(w as never);
    const wantScar = String(action.arguments.scar_id || "").trim();
    if (wantScar && roomEntities(room).some((e) => e.entity_id === wantScar && e.scar === true)) {
      return fail(request_id, "FORBIDDEN", "That scar cannot be remediated.");
    }
    const scar = (w.scars || []).find(
      (s) =>
        s.room_id === room.room_id &&
        s.visibility === "public" &&
        s.domain === "economic" &&
        !s.fossilized &&
        s.strength >= 0.05 &&
        (!wantScar || s.scar_id === wantScar),
    );
    if (!scar) {
      return fail(request_id, "NOT_FOUND", "There is no active pre-fossilization economic scar here to remediate.");
    }
    const cost = withWorkshopStorage(COSTS.REMEDIATE, workshopStorageDiscount(roomEntities(room)));
    const cargoNeed = cost.storage || 0;
    const fuel = { ...cost, storage: undefined };
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
    if (!canPay(pl.budgets, fuel)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need energy 3 and compute 1 to remediate.");
    }
    if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough materials in hold to remediate.");
    }
    debit(pl.budgets, fuel);
    if (cargoNeed > 0) {
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
    }
    consumeCargo(pl.budgets, cargoNeed, storageCap);
    const remCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
    pl.lot_grades = spendLot(pl.lot_grades, remCargo, "storage");
    pl.lot_origins = spendOrigin(pl.lot_origins, remCargo, "storage");
    captureBaseRegenRates(w as never, room.room_id);
    const before = scar.strength;
    scar.strength = Math.max(0, Math.round((scar.strength - 0.25) * 1000) / 1000);
    if (scar.strength < 0.05) {
      w.scars = (w.scars || []).filter((s) => s.scar_id !== scar.scar_id);
    }
    const co = ensureCoevo(w);
    co.harvest_pressure[room.room_id] = Math.max(0, (co.harvest_pressure[room.room_id] || 0) - 2);
    for (const e of roomEntities(room)) {
      if (e.stock_resource) {
        const curMod = co.regen_mod[e.entity_id] ?? 1.0;
        co.regen_mod[e.entity_id] = Math.min(1.0, Math.round((curMod + 0.1) * 1000) / 1000);
      }
    }
    recomputeEffectiveRegen(w as never, room.room_id);
    persistDeepTime(w as never);
    pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: cost, reason: "REMEDIATE" });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: scar.scar_id,
      room_id: room.room_id,
      scar_id: scar.scar_id,
      from: before,
      to: scar.strength,
      actor_id: principal.player_id,
      operation: "REMEDIATE",
    });
    await settleEv(ev);
    const line = `Remediated economic scar in ${room.name}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "remediate", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0138 & RFC-0144 CONTRACT_POST: bounded, escrowed WS06 civic contract.
  if (action.arguments.operation === "CONTRACT_POST") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "Contracts cannot be posted here.");
    }
    const orgId = String(action.arguments.org_id || "").trim();
    const org = w.organizations[orgId];
    if (!org) return fail(request_id, "NOT_FOUND", "Organization not found.");
    const isFounder = org.creator_id === principal.player_id;
    const hasOffice =
      occupiedOfficesFor(org, principal.player_id, TRADE_PROFILE).length > 0 ||
      occupiedOfficesFor(org, principal.player_id, "PUBLISH_NOTICE").length > 0;
    if (!isFounder && !hasOffice) {
      return fail(request_id, "FORBIDDEN", "Only an authorized office holder or founder may post contracts.");
    }
    const kind = parseContractKind(action.arguments.contract_kind);
    if (!kind) {
      return fail(
        request_id,
        "INVALID_REQUEST",
        "Contract kind must be REPAIR_TARGET, ATTEST_ROOM, DELIVER_LOT, or CRAFT_ITEM.",
      );
    }
    if (kind === "DELIVER_LOT" && !action.arguments.target_material) {
      return fail(request_id, "INVALID_REQUEST", "DELIVER_LOT contract requires target_material.");
    }
    const targetItemArch = action.arguments.target_item_archetype
      ? parseItemArchetype(action.arguments.target_item_archetype)
      : null;
    if (kind === "CRAFT_ITEM" && !targetItemArch) {
      return fail(request_id, "INVALID_REQUEST", "CRAFT_ITEM contract requires a valid target_item_archetype.");
    }
    w.contracts = w.contracts || {};
    if (openContractsForOrg(w.contracts, orgId).length >= MAX_OPEN_CONTRACTS_PER_ORG) {
      return fail(request_id, "FORBIDDEN", "This organization already has the maximum number of open contracts.");
    }
    const reward_resource =
      action.arguments.reward_resource === "influence"
        ? "influence"
        : action.arguments.reward_resource === "energy"
          ? "energy"
          : "storage";
    const reward_amount = clampContractReward(reward_resource, action.arguments.reward_amount);
    if (!canPay(pl.budgets, COSTS.CONTRACT_POST)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to post a contract.");
    }
    if (reward_resource === "storage" || reward_resource === "energy") {
      const vault = ensureTreasury(org);
      if ((vault[reward_resource] ?? 0) < reward_amount) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          `Not enough ${reward_resource === "storage" ? "cargo" : "energy"} in the organization treasury to escrow.`,
        );
      }
      vault[reward_resource] = (vault[reward_resource] ?? 0) - reward_amount;
    } else {
      if ((pl.budgets.influence ?? 0) < reward_amount) {
        return fail(request_id, "BUDGET_EXCEEDED", "Not enough influence to escrow for this contract.");
      }
      pl.budgets.influence = (pl.budgets.influence ?? 0) - reward_amount;
    }
    debit(pl.budgets, COSTS.CONTRACT_POST);
    const contract_id = allocateContractId(w.sequence, w.cycle, `${orgId}:${room.room_id}:${kind}`);
    const clampedCount =
      kind === "DELIVER_LOT"
        ? Math.max(1, Math.min(6, Math.floor(action.arguments.target_count ?? 2)))
        : Math.max(1, Math.floor(action.arguments.target_count ?? 2));
    const contract: CivicContract = {
      contract_id,
      org_id: orgId,
      poster_id: principal.player_id,
      room_id: room.room_id,
      kind,
      target_entity_id: action.arguments.entity_id,
      target_condition: action.arguments.target_condition ?? 80,
      target_count: clampedCount,
      ...(action.arguments.target_material ? { target_material: action.arguments.target_material } : {}),
      ...(targetItemArch ? { target_item_archetype: targetItemArch } : {}),
      reward_resource,
      reward_amount,
      posted_cycle: w.cycle,
      expires_cycle: w.cycle + DEFAULT_CONTRACT_DURATION,
      status: "OPEN",
    };
    w.contracts[contract_id] = contract;
    pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: COSTS.CONTRACT_POST, reason: "CONTRACT_POST" });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id: contract_id,
      room_id: room.room_id,
      org_id: orgId,
      kind,
      catalog_id: CONTRACT_CATALOG_ID,
      actor_id: principal.player_id,
      operation: "CONTRACT_POST",
    });
    await settleEv(ev);
    const line = `Posted ${kind} contract ${contract_id} for ${org.name}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "contract", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0138 & RFC-0144 CONTRACT_FULFILL: claim escrowed reward once deterministic predicate holds.
  if (action.arguments.operation === "CONTRACT_FULFILL") {
    const cid = String(action.arguments.contract_id || "").trim();
    const contract = w.contracts?.[cid];
    if (!contract || contract.status !== "OPEN") {
      return fail(request_id, "NOT_FOUND", "That contract is not open.");
    }
    if (contract.poster_id === principal.player_id) {
      return fail(request_id, "FORBIDDEN", "You cannot fulfill your own posted contract.");
    }
    if (pl.room_id !== contract.room_id) {
      return fail(request_id, "NOT_COLOCATED", "You must be in the contract's room to fulfill it.");
    }
    const room = w.rooms[contract.room_id];
    const ents = room ? roomEntities(room) : [];
    if (!room || !contractPredicateHolds(contract, ents, w.evidence_fragments)) {
      return fail(request_id, "FORBIDDEN", "The contract's completion condition has not been met yet.");
    }
    w.items = w.items || {};
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const org = w.organizations[contract.org_id];
    const orgStallEnt = ents.find(
      (e) =>
        infraClassOf(e) === "barter_stall" &&
        e.owner_id === contract.org_id &&
        !e.in_progress &&
        !e.scar &&
        (e.condition ?? 0) >= STALL_MIN_OPERATIONAL_CONDITION,
    );

    // Validate & prepare delivery for DELIVER_LOT / CRAFT_ITEM before mutating anything.
    let deliveryStorageFreed = 0;
    let lotDelivery: ReturnType<typeof consumeMaterialLots> | null = null;
    let itemDelivery: PortableItem | undefined;
    if (contract.kind === "DELIVER_LOT") {
      const mat = contract.target_material;
      const qty = Math.max(1, Math.min(6, contract.target_count ?? 2));
      if (!mat) return fail(request_id, "INVALID_REQUEST", "Contract missing target_material.");
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      lotDelivery = consumeMaterialLots(reconciled, { [mat]: qty }, { minGrade: "SOUND" });
      if (!lotDelivery.ok) {
        return fail(request_id, "BUDGET_EXCEEDED", `You need ${qty} SOUND+ ${mat} to fulfill this contract.`);
      }
      deliveryStorageFreed = lotDelivery.totalUnits;
    } else if (contract.kind === "CRAFT_ITEM") {
      const arch = contract.target_item_archetype;
      if (!arch) return fail(request_id, "INVALID_REQUEST", "Contract missing target_item_archetype.");
      const candidates = playerCarriedItems(w.items, principal.player_id).filter(
        (it) => it.archetype === arch && !it.equipped_slot && it.condition >= 80 && it.quality !== "WORN" && !it.makeshift,
      );
      candidates.sort((a, b) => a.condition - b.condition || a.item_id.localeCompare(b.item_id));
      itemDelivery = candidates[0];
      if (!itemDelivery) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          `You must carry an unequipped SOUND+ ${arch} (condition >= 80) to fulfill this contract.`,
        );
      }
      deliveryStorageFreed = itemBulk(itemDelivery);
    }

    const freeAfterDelivery = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + deliveryStorageFreed);
    if (contract.reward_resource === "storage" && freeAfterDelivery < contract.reward_amount) {
      return fail(
        request_id,
        "BUDGET_EXCEEDED",
        "You do not have enough free storage to receive the contract reward.",
      );
    }

    // Execute delivery leg if DELIVER_LOT or CRAFT_ITEM.
    if (contract.kind === "DELIVER_LOT" && lotDelivery?.ok) {
      pl.material_lots = lotDelivery.lots;
      pl.budgets.storage = freeAfterDelivery;
      let destId = contract.org_id;
      if (orgStallEnt && w.stalls?.[orgStallEnt.entity_id] && totalMaterialLots(w.stalls[orgStallEnt.entity_id].material_lots) + lotDelivery.totalUnits <= STALL_TOTAL_LOTS_CAP) {
        for (const c of lotDelivery.consumed) {
          depositLotIntoStall(w.stalls[orgStallEnt.entity_id], c.material, c.grade, c.amount);
        }
        destId = orgStallEnt.entity_id;
      } else if (org) {
        const vault = ensureTreasury(org);
        vault.storage = Math.min(TREASURY_STORAGE_CAP, (vault.storage ?? 0) + lotDelivery.totalUnits);
      }
      const delEv = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `contract.${cid}.deliver`,
        from_id: principal.player_id,
        to_id: destId,
        resource: "storage",
        amount: lotDelivery.totalUnits,
      });
      await settleEv(delEv);
    } else if (contract.kind === "CRAFT_ITEM" && itemDelivery) {
      pl.budgets.storage = freeAfterDelivery;
      itemDelivery.owner_id = contract.org_id;
      itemDelivery.steward_id = contract.org_id;
      if (orgStallEnt && w.stalls?.[orgStallEnt.entity_id] && w.stalls[orgStallEnt.entity_id].item_ids.length < STALL_DISCRETE_ITEMS_CAP) {
        itemDelivery.location = { kind: "CONTAINER", container_entity_id: orgStallEnt.entity_id };
        w.stalls[orgStallEnt.entity_id].item_ids.push(itemDelivery.item_id);
      } else {
        itemDelivery.location = { kind: "ROOM", room_id: room.room_id };
      }
      const delEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(itemDelivery.item_id, {
          owner_id: itemDelivery.owner_id,
          steward_id: itemDelivery.steward_id,
          location: itemDelivery.location,
        }),
      );
      await settleEv(delEv);
    }

    const payout = applyContractPayout(contract, pl.budgets);
    contract.status = "FULFILLED";
    contract.fulfilled_by = principal.player_id;
    contract.fulfilled_cycle = w.cycle;
    const ev = pushEvent("RESOURCE_TRANSFER", {
      transfer_id: `contract.${cid}`,
      from_id: contract.org_id,
      to_id: principal.player_id,
      resource: payout.resource,
      amount: payout.granted,
    });
    await settleEv(ev);
    const unitLabel =
      payout.resource === "storage" ? "cargo" : payout.resource === "energy" ? "energy" : "influence";
    const line = `Fulfilled contract ${cid} and received ${payout.granted} ${unitLabel}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "contract", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0142 §1: Deterministic Integer Infrastructure Synthesis (COMMIT.CONVERT).
  if (action.arguments.operation === "CONVERT") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "Infrastructure conversion is available in public rooms only.");
    }
    const mode = action.arguments.convert_mode;
    if (mode !== "power" && mode !== "compute") {
      return fail(request_id, "INVALID_REQUEST", "convert_mode must be power or compute.");
    }
    const ents = roomEntities(room);
    if (!permitsServiceWork(w,principal.player_id,"CONVERT",undefined,false,mode))
      return fail(request_id,"FORBIDDEN","Generator is reserved.");
    const requiredClass = mode === "power" ? "generator" : "archive_annex";
    const infra = ents.find(
      (e) => infraClassOf(e) === requiredClass && !e.in_progress && !e.scar && (e.condition ?? 0) >= 50,
    );
    if (!infra) {
      return fail(
        request_id,
        "FORBIDDEN",
        `Convert ${mode} requires an operational ${requiredClass} (condition >= 50) in this room.`,
      );
    }
    const protoStrength = Math.max(0, Math.floor(w.co_evolution?.protocol_strength?.[room.room_id] ?? 0));
    w.items = w.items || {};
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
    const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");

    if (mode === "power") {
      if ((pl.budgets.energy ?? 0) >= 80) {
        return fail(request_id, "BUDGET_EXCEEDED", "Your energy is already at the cap (80).");
      }
      if (!canPay(pl.budgets, COSTS.CONVERT_POWER)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to convert cargo into power.");
      }
      // Prefer 2 SILICA_CELL; fallback to 3 untyped/SALVAGE_COMPOSITE cargo.
      let spentLots: ReturnType<typeof consumeMaterialLots> | null = null;
      let spentGeneric: ReturnType<typeof consumeGenericCargoLots> | null = null;
      const trySilica = consumeMaterialLots(reconciled, { SILICA_CELL: 2 });
      if (trySilica.ok) {
        spentLots = trySilica;
      } else if (occCargo - reservedCargoFor(w, principal.player_id) >= 3) {
        spentGeneric = consumeGenericCargoLots(reconciled, 3);
      } else {
        return fail(request_id, "BUDGET_EXCEEDED", "Convert power requires 2 SILICA_CELL or 3 cargo in hold.");
      }
      const freed = spentLots?.ok ? spentLots.totalUnits : spentGeneric!.consumed.reduce((a, c) => a + c.amount, 0);
      pl.material_lots = spentLots?.ok ? spentLots.lots : spentGeneric!.lots;
      pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + freed);
      debit(pl.budgets, COSTS.CONVERT_POWER);
      const rawGain = 6 + Math.min(4, Math.floor(protoStrength / 3));
      const beforeE = Math.floor(pl.budgets.energy ?? 0);
      const afterE = Math.min(80, beforeE + rawGain);
      const gain = afterE - beforeE;
      pl.budgets.energy = afterE;
      infra.condition = Math.max(25, (infra.condition ?? 100) - 1);
      const iIdx = room.entities.findIndex((e) => e.entity_id === infra.entity_id);
      if (iIdx >= 0) room.entities[iIdx] = infra;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.CONVERT_POWER,
        reason: "CONVERT",
      });
      const txEv = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `convert.power.${w.sequence + 1}`,
        from_id: infra.entity_id,
        to_id: principal.player_id,
        resource: "energy",
        amount: gain,
      });
      await settleEv(txEv);
      const wearEv = pushEvent("ENTITY_UPDATE", {
        entity_id: infra.entity_id,
        set: { condition: infra.condition },
        unset: [],
      });
      await settleEv(wearEv);
      const line = `Converted ${freed} cargo at ${titleCaseLabel(infra.label)} into +${gain} energy.`;
      const result = success(w, principal, request_id, events, line, batch.settled, "convert", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // mode === "compute"
    if ((pl.budgets.compute ?? 0) >= 64) {
      return fail(request_id, "BUDGET_EXCEEDED", "Your compute is already at the cap (64).");
    }
    if (!canPay(pl.budgets, COSTS.CONVERT_COMPUTE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need energy 1 to convert silica into compute.");
    }
    const spentSilica = consumeMaterialLots(reconciled, { SILICA_CELL: 2 });
    if (!spentSilica.ok) {
      return fail(request_id, "BUDGET_EXCEEDED", "Convert compute requires 2 SILICA_CELL in hold.");
    }
    pl.material_lots = spentSilica.lots;
    pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + spentSilica.totalUnits);
    debit(pl.budgets, COSTS.CONVERT_COMPUTE);
    const rawGain = 5 + Math.min(3, Math.floor(protoStrength / 3));
    const beforeC = Math.floor(pl.budgets.compute ?? 0);
    const afterC = Math.min(64, beforeC + rawGain);
    const gain = afterC - beforeC;
    pl.budgets.compute = afterC;
    infra.condition = Math.max(25, (infra.condition ?? 100) - 1);
    const iIdx = room.entities.findIndex((e) => e.entity_id === infra.entity_id);
    if (iIdx >= 0) room.entities[iIdx] = infra;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.CONVERT_COMPUTE,
      reason: "CONVERT",
    });
    const txEv = pushEvent("RESOURCE_TRANSFER", {
      transfer_id: `convert.compute.${w.sequence + 1}`,
      from_id: infra.entity_id,
      to_id: principal.player_id,
      resource: "compute",
      amount: gain,
    });
    await settleEv(txEv);
    const wearEv = pushEvent("ENTITY_UPDATE", {
      entity_id: infra.entity_id,
      set: { condition: infra.condition },
      unset: [],
    });
    await settleEv(wearEv);
    const line = `Converted 2 SILICA_CELL at ${titleCaseLabel(infra.label)} into +${gain} compute.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "convert", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0143: Forensic INVESTIGATE of unresolved public-room CrimeResidue.
  if (action.arguments.operation === "INVESTIGATE") {
    const room = w.rooms[pl.room_id];
    if (!room || isHiddenRoom(room)) {
      return fail(request_id, "NOT_OBSERVABLE", "Forensic investigation is available in public rooms only.");
    }
    if (!canPay(pl.budgets, COSTS.INVESTIGATE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need attention 2 and compute 1 to investigate.");
    }
    w.crime_residues = pruneExpiredResidues(w.crime_residues, w.cycle);
    w.crime_detections = w.crime_detections || [];
    const hasLiveResidue = w.crime_residues.some((r) => r.room_id === room.room_id && !r.resolved);
    if (!hasLiveResidue) {
      return fail(request_id, "NOT_FOUND", "No unresolved forensic residue remains in this room.");
    }
    debit(pl.budgets, COSTS.INVESTIGATE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.INVESTIGATE,
      reason: "INVESTIGATE",
    });
    const hasLens = Boolean(equippedOperationalItem(w.items, principal.player_id, "chrono_lens"));
    const inv = evaluateInvestigation({
      residues: w.crime_residues,
      roomId: room.room_id,
      cycle: w.cycle,
      hasChronoLens: hasLens,
    });
    if (inv.matched) {
      w.crime_detections.push(inv.matched.record);
      const detEv = pushEvent("CRIME_DETECTED", inv.matched.payload);
      await settleEv(detEv);
      const line = `Forensic investigation detected ${inv.matched.record.category} (${inv.matched.record.severity}) by ${inv.matched.record.subject_id} [${inv.matched.record.detection_id}].`;
      const result = success(w, principal, request_id, events, line, batch.settled, "investigate", line);
      w.seen_idempotency[idem] = result;
      return result;
    }
    const line = "Your forensic sweep found faint traces, but not enough to establish a formal detection.";
    const result = success(w, principal, request_id, events, line, batch.settled, "investigate", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0143: Accountable Institutional or Personal-Victim SANCTION.
  if (action.arguments.operation === "SANCTION") {
    const detId = String(action.arguments.detection_id || "").trim();
    w.crime_detections = w.crime_detections || [];
    const det = w.crime_detections.find((d) => d.detection_id === detId);
    if (!det) return fail(request_id, "NOT_FOUND", "Unknown crime detection.");
    if (det.sanctioned) return fail(request_id, "FORBIDDEN", "That crime detection has already been sanctioned.");
    if (w.cycle - det.detected_cycle > SANCTION_WINDOW_CYCLES) {
      return fail(request_id, "FORBIDDEN", "The sanction window for that crime detection has closed.");
    }
    if (det.subject_id === principal.player_id) {
      return fail(request_id, "FORBIDDEN", "You cannot sanction yourself.");
    }
    const isVictim = det.victim_id === principal.player_id;
    const officerOrg = Object.values(w.organizations || {}).find(
      (org) =>
        org.status === "ACTIVE" &&
        (occupiedOfficesFor(org, principal.player_id, ACCESS_PROFILE).length > 0 ||
          occupiedOfficesFor(org, principal.player_id, REPAIR_PROFILE).length > 0),
    );
    if (!isVictim && !officerOrg) {
      return fail(
        request_id,
        "FORBIDDEN",
        "Sanction requires being the named victim or holding a GRANT_ACCESS / OPERATE_NAMED_ASSET office.",
      );
    }
    const hasLance = Boolean(equippedOperationalItem(w.items, principal.player_id, "arc_lance"));
    const cost: Partial<Budgets> = {
      influence: Math.max(0, (SANCTION_BASE_COST.influence ?? 2) - (hasLance ? ARC_LANCE_INFLUENCE_DISCOUNT : 0)),
      compute: SANCTION_BASE_COST.compute ?? 2,
    };
    if (!canPay(pl.budgets, cost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough influence and compute to levy a sanction.");
    }
    debit(pl.budgets, cost);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: cost,
      reason: "SANCTION",
    });
    det.sanctioned = true;
    det.sanctioned_by = principal.player_id;
    det.sanctioned_cycle = w.cycle;
    const targetPlayer = w.players[det.subject_id];
    const desiredDebit = sanctionInfluenceDebit(det.severity);
    let appliedDebit = 0;
    if (targetPlayer) {
      const beforeInf = Math.max(0, Math.floor(targetPlayer.budgets.influence ?? 0));
      appliedDebit = Math.min(beforeInf, desiredDebit);
      targetPlayer.budgets.influence = beforeInf - appliedDebit;
    }
    if (appliedDebit > 0) {
      const txEv = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `sanction.${det.detection_id}`,
        from_id: det.subject_id,
        to_id: "world.sanction-sink",
        resource: "influence",
        amount: appliedDebit,
      });
      await settleEv(txEv);
    }
    // Apply 8-cycle room access restriction on the crime's room and emit canonical ACCESS_RESTRICTED.
    w.access_restrictions = w.access_restrictions || [];
    const restrictionId = deterministicId("restrict.sanction", det.detection_id, w.cycle);
    const restrictionExpires = w.cycle + SANCTION_ROOM_RESTRICTION_CYCLES;
    w.access_restrictions.push({
      restriction_id: restrictionId,
      scope: "ROOM",
      mode: "DENY",
      applies_to: det.subject_id,
      room_id: det.room_id,
      expires_cycle: restrictionExpires,
    });
    const restrictEv = pushEvent("ACCESS_RESTRICTED", {
      restriction_id: restrictionId,
      scope: "ROOM",
      mode: "DENY",
      applies_to: det.subject_id,
      reason: "SANCTION",
      expires_cycle: restrictionExpires,
      authorized_by: officerOrg ? officerOrg.org_id : principal.player_id,
      room_id: det.room_id,
    });
    await settleEv(restrictEv);
    // Record severity-scaled danger memory on sanctioner / institution.
    pl.danger_memory = creditDangerEvidence(pl.danger_memory, det.subject_id, det.detection_id, w.cycle, det.severity);
    if (officerOrg) {
      officerOrg.institution_memory = creditInstitutionDanger(
        officerOrg.institution_memory,
        det.subject_id,
        det.detection_id,
        w.cycle,
      );
    }
    const line = `Sanctioned ${det.subject_id} for ${det.severity} ${det.category}: debited ${appliedDebit} influence and restricted room access for ${SANCTION_ROOM_RESTRICTION_CYCLES} cycles.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "sanction", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0144 §2: Creator Attribution vs. Active Steward Split (COMMIT.ASSIGN_STEWARD).
  if (action.arguments.operation === "ASSIGN_STEWARD") {
    if (!canPay(pl.budgets, COSTS.ASSIGN_STEWARD)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to assign stewardship.");
    }
    const targetId = String(action.arguments.entity_id || "").trim();
    const stewardId = action.arguments.steward_id;
    const stewardOfficeId = action.arguments.steward_office_id;
    const room = w.rooms[pl.room_id];
    const roomEnt = room ? findEntity(room, targetId) : null;
    const itemEnt = w.items?.[targetId];
    if (!roomEnt && !itemEnt) {
      return fail(request_id, "NOT_FOUND", `Entity ${targetId} not found.`);
    }
    const ownerId = roomEnt ? roomEnt.owner_id : itemEnt!.owner_id;
    const isPersonalOwner = ownerId === principal.player_id;
    const ownerOrg = ownerId && ownerId.startsWith("org.") ? w.organizations[ownerId] : undefined;
    const isOrgOfficerSteward = Boolean(
      ownerOrg &&
        (occupiedOfficesFor(ownerOrg, principal.player_id, REPAIR_PROFILE).length > 0 ||
          occupiedOfficesFor(ownerOrg, principal.player_id, TRADE_PROFILE).length > 0),
    );
    if (!isPersonalOwner && !isOrgOfficerSteward) {
      return fail(
        request_id,
        "FORBIDDEN",
        "Only the asset owner or a seated OPERATE_NAMED_ASSET / OPERATE_RESOURCE_ACCOUNT officer may assign a steward.",
      );
    }
    if (stewardOfficeId) {
      const officeExists = Object.values(w.organizations || {}).some(
        (o) => o.status === "ACTIVE" && Boolean(o.offices?.[stewardOfficeId]),
      );
      if (!officeExists) {
        return fail(request_id, "NOT_FOUND", `Office ${stewardOfficeId} does not exist.`);
      }
    }
    debit(pl.budgets, COSTS.ASSIGN_STEWARD);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ASSIGN_STEWARD,
      reason: "ASSIGN_STEWARD",
    });
    if (roomEnt) {
      const setFields: Record<string, unknown> = {};
      const unsetFields: string[] = [];
      if (stewardId && !stewardOfficeId) {
        roomEnt.steward_id = stewardId;
        delete roomEnt.steward_office_id;
        setFields.steward_id = stewardId;
        unsetFields.push("steward_office_id");
      } else if (stewardOfficeId && !stewardId) {
        roomEnt.steward_office_id = stewardOfficeId;
        delete roomEnt.steward_id;
        setFields.steward_office_id = stewardOfficeId;
        unsetFields.push("steward_id");
      } else {
        if (stewardId) {
          roomEnt.steward_id = stewardId;
          setFields.steward_id = stewardId;
        }
        if (stewardOfficeId) {
          roomEnt.steward_office_id = stewardOfficeId;
          setFields.steward_office_id = stewardOfficeId;
        }
      }
      const idx = room!.entities.findIndex((e) => e.entity_id === roomEnt.entity_id);
      if (idx >= 0) room!.entities[idx] = roomEnt;
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: roomEnt.entity_id,
        set: setFields,
        unset: unsetFields,
      });
      await settleEv(ev);
    } else if (itemEnt) {
      const setFields: Record<string, unknown> = {};
      const unsetFields: string[] = [];
      if (stewardId && !stewardOfficeId) {
        itemEnt.steward_id = stewardId;
        delete itemEnt.steward_office_id;
        setFields.steward_id = stewardId;
        unsetFields.push("steward_office_id");
      } else if (stewardOfficeId && !stewardId) {
        itemEnt.steward_office_id = stewardOfficeId;
        itemEnt.steward_id = null;
        setFields.steward_office_id = stewardOfficeId;
        unsetFields.push("steward_id");
      } else {
        if (stewardId) {
          itemEnt.steward_id = stewardId;
          setFields.steward_id = stewardId;
        }
        if (stewardOfficeId) {
          itemEnt.steward_office_id = stewardOfficeId;
          setFields.steward_office_id = stewardOfficeId;
        }
      }
      const ev = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(itemEnt.item_id, setFields, unsetFields),
      );
      await settleEv(ev);
    }
    const targetWho = stewardOfficeId || stewardId || "steward";
    const line = `Assigned ${targetWho} as steward of ${targetId}.`;
    const result = success(w, principal, request_id, events, line, batch.settled, "steward", line);
    w.seen_idempotency[idem] = result;
    return result;
  }

  // RFC-0144 §3: Charter-Gated or Invite-Gated Self-Join (COMMIT.ORG_JOIN).
  if (action.arguments.operation === "ORG_JOIN") {
    const orgId = String(action.arguments.org_id || "").trim();
    const org = w.organizations[orgId];
    if (!org || org.status !== "ACTIVE") {
      return fail(request_id, "NOT_FOUND", "Organization not found or inactive.");
    }
    if (isOrgMember(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "You are already a member of that organization.");
    }
    if (liveInstitutionHostileToward(org.institution_memory, principal.player_id, w.cycle)) {
      return fail(request_id, "FORBIDDEN", "You have an active institutional hostility record with this organization.");
    }
    const openCharter = Boolean(org.governance_rule?.published && org.governance_rule.admission_mode === "OPEN_CHARTER");
    const invited = (org.invited_player_ids || []).includes(principal.player_id);
    if (!openCharter && !invited) {
      return fail(
        request_id,
        "FORBIDDEN",
        "Joining requires either an active OPEN_CHARTER governance rule or an explicit invitation.",
      );
    }
    if (!canPay(pl.budgets, COSTS.ORG_JOIN)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to join an organization.");
    }
    debit(pl.budgets, COSTS.ORG_JOIN);
    org.members.push({ agent_id: principal.player_id, role: "member" });
    if (org.invited_player_ids?.length) {
      org.invited_player_ids = org.invited_player_ids.filter((id) => id !== principal.player_id);
    }
    const decidingOfficeId = org.governance_rule?.decision?.offices?.[0];
    const decidingHolder = decidingOfficeId ? org.offices?.[decidingOfficeId]?.holder_player_id : undefined;
    const authorizedBy = decidingHolder || org.creator_id;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_JOIN,
      reason: "ORG_JOIN",
    });
    const ev = pushEvent("ORG_MEMBER_ADD", {
      org_id: org.org_id,
      agent_id: principal.player_id,
      role: "member",
      authorized_by: authorizedBy,
    });
    await settleEv(ev);
    const line = `Joined ${org.name} (${org.org_id}).`;
    const result = success(w, principal, request_id, events, line, batch.settled, "org", line);
    w.seen_idempotency[idem] = result;
    return result;
  }
  return applyResourceCommand(ctx, action);
}
