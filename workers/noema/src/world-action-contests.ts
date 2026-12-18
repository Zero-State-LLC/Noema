import {
  MAX_INFLUENCE,
  canPay,
  creditBoundedInfluence,
  debit,
  isOrgMember,
  type Budgets,
  type CanonicalAction,
  type PlayerRuntime,
} from "./actions";
import {
  AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
  defenseSupportFor,
  forbiddenByNonAggression,
} from "./diplomacy";
import { creditMaintenanceOnly, ENGINEER_TRACK } from "./practice";
import { evaluateContestCrime, pruneExpiredResidues } from "./crime";
import { ensureTreasury, resolveInstitutionGrant, resolveOfficeConflict } from "./offices";
import {
  FAILED_CONTEST_DOUBLE_WEAR_SCORE,
  applyItemWear,
  computeContestEquipment,
  effectiveStorageCapacity,
  itemEntityUpdatePayload,
  itemSpec,
  selectSeizableUnequippedItem,
  type ContestEquipmentEffects,
} from "./items";
import { infraClassOf, isHiddenRoom, readyClassInRoom } from "./construction";
import {
  DECLARE_COST,
  DEFEND_COST,
  FORM_SPECS,
  contestOfficeProfile,
  MAX_OPEN_PER_AGENT,
  MAX_OPEN_PER_ROOM,
  defaultExpiresCycle,
  disruptionAfter,
  maxExpiresCycle,
  meetsMinimumStake,
  outcomeFromScore,
  resolutionDigest,
  sanitizeStake,
  scoreContest,
  seedPerturbation,
  seizureAmount,
  targetKindAllowed,
  type ContestForm,
  type ContestOutcome,
  type ContestTarget,
  type OpenContest,
  type StakeMap,
} from "./contest";
import { type CommandResult, type PlayerPrincipal } from "./types";
import { fail, success } from "./world-actions/results";
import { type RoomState, type WorldRuntime } from "./world-actions/runtime";
import { roomEntities, findEntity, isAccessDenied } from "./world-actions/rooms";
import { emitAgreementBroken } from "./world-action-agreements";
import { type SettleEv, type PushEv } from "./world-actions/events";

function contestStakeBudgets(
  w: WorldRuntime,
  playerId: string | undefined,
  actingFor?: string,
): Budgets | undefined {
  if (actingFor && w.organizations[actingFor]) return ensureTreasury(w.organizations[actingFor]);
  if (playerId) return w.players[playerId]?.budgets;
  return undefined;
}

function reserveStake(budgets: Budgets, stake: StakeMap): void {
  for (const [k, amt] of Object.entries(stake)) {
    budgets[k as keyof Budgets] = (budgets[k as keyof Budgets] ?? 0) - amt;
  }
}

function releaseStake(budgets: Budgets | undefined, stake: StakeMap, clampPlayerInfluence = true): void {
  if (!budgets) return;
  for (const [k, amt] of Object.entries(stake)) {
    if (k === "influence" && clampPlayerInfluence) {
      creditBoundedInfluence(budgets, amt, MAX_INFLUENCE);
    } else {
      budgets[k as keyof Budgets] = (budgets[k as keyof Budgets] ?? 0) + amt;
    }
  }
}

function canAffordStake(budgets: Budgets, cost: Partial<Budgets>, stake: StakeMap): boolean {
  const merged: Partial<Budgets> = { ...cost };
  for (const [k, amt] of Object.entries(stake)) {
    merged[k as keyof Budgets] = (merged[k as keyof Budgets] || 0) + amt;
  }
  return canPay(budgets, merged);
}

function openContests(w: WorldRuntime): OpenContest[] {
  return Object.values(w.contests || {}).filter((c) => c.status === "OPEN");
}

function normalizeDeclareTarget(
  w: WorldRuntime,
  room: RoomState,
  form: ContestForm,
  target: ContestTarget,
  actorId: string,
): { ok: true; target: ContestTarget } | { ok: false; code: string; message: string } {
  if (!targetKindAllowed(form, target.kind)) {
    return { ok: false, code: "FORM_FORBIDDEN", message: "That target kind is not allowed for this form." };
  }
  if (target.kind === "ENTITY") {
    const ent = findEntity(room, target.entity_id);
    if (!ent) return { ok: false, code: "NOT_FOUND", message: "You do not see that target here." };
    if (form === "INFRASTRUCTURE_DISRUPTION" && ent.entity_type.toUpperCase() !== "INFRASTRUCTURE") {
      return { ok: false, code: "FORBIDDEN", message: "Disruption requires live infrastructure." };
    }
    if (form === "INFORMATION_CONTEST" && ent.entity_type.toUpperCase() !== "ARTIFACT") {
      return { ok: false, code: "FORBIDDEN", message: "That is not a public record." };
    }
    return { ok: true, target: { kind: "ENTITY", entity_id: ent.entity_id } };
  }
  if (target.kind === "ROOM") {
    return { ok: true, target: { kind: "ROOM", room_id: room.room_id } };
  }
  if (target.kind === "EXIT") {
    const exit = room.exits.find(
      (e) => e.direction === target.exit_id || e.to_room_id === target.exit_id,
    );
    if (!exit) return { ok: false, code: "NOT_FOUND", message: "There is no such exit here." };
    return { ok: true, target: { kind: "EXIT", exit_id: exit.direction } };
  }
  if (target.kind === "AGENT") {
    const other = w.players[target.agent_id];
    if (!other?.entered || other.room_id !== room.room_id) {
      return { ok: false, code: "NOT_COLOCATED", message: "That Player is not here." };
    }
    if (target.agent_id === actorId) {
      return { ok: false, code: "FORBIDDEN", message: "You cannot pressure yourself." };
    }
    return { ok: true, target };
  }
  if (target.kind === "HOLDING") {
    const holder = w.players[target.holder_id];
    if (!holder?.entered || holder.room_id !== room.room_id) {
      return { ok: false, code: "NOT_COLOCATED", message: "That holder is not here." };
    }
    return { ok: true, target };
  }
  return { ok: false, code: "FORM_FORBIDDEN", message: "Unknown target." };
}

export async function applyContestDeclare(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const form = args.contest_form;
  if (!form) return fail(request_id, "FORM_FORBIDDEN", "contest_form required");
  const stake = sanitizeStake(args.stake);
  if (!stake) return fail(request_id, "INVALID_REQUEST", "stake required");
  if (!meetsMinimumStake(stake, form)) {
    return fail(request_id, "BUDGET_EXCEEDED", "Stake is below the form minimum.");
  }
  if (!args.target) return fail(request_id, "INVALID_REQUEST", "target required");
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot be contested.");
  }
  const target = normalizeDeclareTarget(w, room, form, args.target, principal.player_id);
  if (!target.ok) return fail(request_id, target.code, target.message);
  const acting_for = args.acting_for ? String(args.acting_for) : undefined;
  const office_id = args.office_id ? String(args.office_id) : undefined;
  let payFrom = pl.budgets;
  let grantOfficeId: string | undefined;
  if (acting_for) {
    const grant = resolveInstitutionGrant(
      w.organizations,
      principal.player_id,
      acting_for,
      office_id,
      contestOfficeProfile(form),
    );
    if (!grant.ok) return fail(request_id, grant.code, grant.message);
    const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "contest");
    if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
    payFrom = ensureTreasury(w.organizations[grant.org_id]);
    grantOfficeId = grant.office.office_id;
  }
  if (!canAffordStake(payFrom, DECLARE_COST, stake)) {
    return fail(
      request_id,
      "BUDGET_EXCEEDED",
      acting_for ? "The institution treasury cannot fund this contest." : "You do not have enough resources to declare.",
    );
  }
  w.contests = w.contests || {};
  const open = openContests(w);
  if (open.filter((c) => c.declarer_id === principal.player_id).length >= MAX_OPEN_PER_AGENT) {
    return fail(request_id, "FORBIDDEN", "You already have the maximum open contests.");
  }
  if (open.filter((c) => c.room_id === room.room_id).length >= MAX_OPEN_PER_ROOM) {
    return fail(request_id, "FORBIDDEN", "This room already has the maximum open contests.");
  }
  let expires = args.expires_cycle ?? defaultExpiresCycle(w.cycle, form);
  if (expires <= w.cycle) expires = defaultExpiresCycle(w.cycle, form);
  if (expires > maxExpiresCycle(w.cycle, form)) expires = maxExpiresCycle(w.cycle, form);
  if (acting_for) {
    const orgOpen = open.filter((c) => c.acting_for === acting_for).length;
    if (orgOpen >= MAX_OPEN_PER_AGENT) {
      return fail(request_id, "FORBIDDEN", "That institution already has the maximum open contests.");
    }
  }
  debit(payFrom, DECLARE_COST);
  reserveStake(payFrom, stake);
  const contest_id = `contest.${(w.sequence + 1).toString().padStart(4, "0")}`;
  const seed_stream_id = args.seed_stream_id || `stream.contest.${w.world_id || "world"}`;
  w.contests[contest_id] = {
    contest_id,
    declarer_id: principal.player_id,
    defender_id: args.defender_id,
    acting_for,
    contest_form: form,
    target: target.target,
    room_id: room.room_id,
    stake,
    defender_stake: {},
    expires_cycle: expires,
    seed_stream_id,
    status: "OPEN",
  };
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: DECLARE_COST,
    reason: "CONTEST_DECLARE",
    acting_for: acting_for || null,
    office_id: grantOfficeId || null,
  });
  const ev = pushEvent("CONTEST_DECLARED", {
    contest_id,
    declarer_id: principal.player_id,
    contest_form: form,
    target: target.target,
    room_id: room.room_id,
    stake,
    defender_id: args.defender_id || null,
    acting_for: acting_for || null,
    expires_cycle: expires,
    seed_stream_id,
  });
  await settleEv(ev);
  const declaredTargetEnt =
    target.target.kind === "ENTITY" ? findEntity(room, target.target.entity_id) : null;
  const declaredCounterparty =
    args.defender_id ||
    (target.target.kind === "HOLDING"
      ? target.target.holder_id
      : target.target.kind === "AGENT"
        ? target.target.agent_id
        : declaredTargetEnt?.owner_id);
  const declaredCounterpartyIds = declaredCounterparty
    ? declaredCounterparty.startsWith("org.")
      ? (w.organizations[declaredCounterparty]?.members || [])
          .map((m) => m.agent_id)
          .filter((id) => id !== principal.player_id)
      : declaredCounterparty
    : undefined;
  const breachedNA = declaredCounterpartyIds
    ? forbiddenByNonAggression(
        w.agreements,
        principal.player_id,
        form,
        declaredCounterpartyIds,
      )
    : [];
  if (breachedNA.length > 0) {
    w.contests[contest_id].violated_non_aggression = true;
    for (const agr of breachedNA) {
      await emitAgreementBroken(
        w,
        agr,
        principal.player_id,
        "VIOLATION",
        "CONTEST_VIOLATION",
        AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
        pushEvent,
        settleEv,
      );
    }
  }
  const result = success(
    w,
    principal,
    request_id,
    events,
    `Contest ${contest_id} declared (${form.replace(/_/g, " ").toLowerCase()}).`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applyContestDefend(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const contest_id = String(args.contest_id || "").trim();
  const stake = sanitizeStake(args.stake);
  if (!contest_id || !stake) {
    return fail(request_id, "INVALID_REQUEST", "contest_id and stake required");
  }
  const contest = (w.contests || {})[contest_id];
  if (!contest || contest.status !== "OPEN") {
    return fail(request_id, "NOT_FOUND", "Unknown or closed contest.");
  }
  if (w.cycle >= contest.expires_cycle) {
    return fail(request_id, "FORBIDDEN", "The response deadline has passed.");
  }
  if (contest.declarer_id === principal.player_id) {
    return fail(request_id, "FORBIDDEN", "The declarer cannot defend.");
  }
  if (contest.defender_id && contest.defender_id !== principal.player_id) {
    return fail(request_id, "FORBIDDEN", "Another Player is already defending.");
  }
  if (pl.room_id !== contest.room_id) {
    return fail(request_id, "NOT_COLOCATED", "You must be in the contest room to defend.");
  }
  if (Object.keys(contest.defender_stake).length) {
    return fail(request_id, "FORBIDDEN", "Defense is already reserved.");
  }
  const defendFor = args.acting_for ? String(args.acting_for) : undefined;
  const defendOffice = args.office_id ? String(args.office_id) : undefined;
  let defendPay = pl.budgets;
  let defendOfficeId: string | undefined;
  if (defendFor) {
    if (contest.acting_for && contest.acting_for === defendFor) {
      return fail(request_id, "FORBIDDEN", "That institution is already a party to this contest.");
    }
    const grant = resolveInstitutionGrant(
      w.organizations,
      principal.player_id,
      defendFor,
      defendOffice,
      contestOfficeProfile(contest.contest_form),
    );
    if (!grant.ok) return fail(request_id, grant.code, grant.message);
    const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "contest");
    if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
    defendPay = ensureTreasury(w.organizations[grant.org_id]);
    defendOfficeId = grant.office.office_id;
  }
  if (!canAffordStake(defendPay, DEFEND_COST, stake)) {
    return fail(
      request_id,
      "BUDGET_EXCEEDED",
      defendFor ? "The institution treasury cannot fund this defense." : "You do not have enough resources to defend.",
    );
  }
  debit(defendPay, DEFEND_COST);
  reserveStake(defendPay, stake);
  contest.defender_id = principal.player_id;
  contest.defender_acting_for = defendFor;
  contest.defender_stake = stake;
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: DEFEND_COST,
    reason: "CONTEST_DEFEND",
    acting_for: defendFor || null,
    office_id: defendOfficeId || null,
  });
  const result = success(w, principal, request_id, events, `Defense reserved on ${contest_id}.`, false);
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applyContestWithdraw(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const contest_id = String(args.contest_id || "").trim();
  if (!contest_id) return fail(request_id, "INVALID_REQUEST", "contest_id required");
  const contest = (w.contests || {})[contest_id];
  if (!contest) return fail(request_id, "NOT_FOUND", "Unknown contest.");
  if (args.expected_status === "OPEN" && contest.status !== "OPEN") {
    return fail(request_id, "STALE_HEAD", "That contest is no longer open.");
  }
  if (contest.status !== "OPEN") {
    return fail(request_id, "NOT_FOUND", "Unknown or closed contest.");
  }
  if (w.cycle >= contest.expires_cycle) {
    return fail(request_id, "FORBIDDEN", "The response deadline has passed.");
  }
  const isDeclarer = contest.declarer_id === principal.player_id;
  const isDefender = contest.defender_id === principal.player_id;
  if (!isDeclarer && !isDefender) {
    return fail(request_id, "FORBIDDEN", "Only a participant may withdraw.");
  }

  let outcome: "SUCCESS" | "ABORTED" = isDeclarer ? "ABORTED" : "SUCCESS";
  const spentDeclarer: StakeMap = { ...contest.stake };
  const spentDefender: StakeMap = isDeclarer ? {} : { ...contest.defender_stake };
  if (isDeclarer) {
    releaseStake(
      contestStakeBudgets(w, contest.defender_id, contest.defender_acting_for),
      contest.defender_stake,
      !contest.defender_acting_for,
    );
  }
  contest.status = "CLOSED";
  const digest = await resolutionDigest({
    contest_id: contest.contest_id,
    outcome,
    score_millipoints: 0,
    declarer_stake_spent: spentDeclarer,
    defender_stake_spent: spentDefender,
    seed_stream_id: contest.seed_stream_id,
  });
  const ev = pushEvent("CONTEST_RESOLVED", {
    contest_id: contest.contest_id,
    outcome,
    resolved_by: principal.player_id,
    declarer_id: contest.declarer_id,
    defender_id: contest.defender_id || null,
    target: contest.target,
    declarer_stake_spent: spentDeclarer,
    defender_stake_spent: spentDefender,
    target_entity_id: contest.target.kind === "ENTITY" ? contest.target.entity_id : undefined,
    score_millipoints: 0,
    resolution_digest: digest,
  });
  await settleEv(ev);
  if (outcome === "SUCCESS") {
    await applyContestSuccessFollowOns(w, contest, outcome, pushEvent, settleEv);
  }
  const result = success(
    w,
    principal,
    request_id,
    events,
    isDeclarer
      ? `You withdraw from ${contest_id}. Your stake is forfeit.`
      : `You withdraw from ${contest_id}. The declarer holds the field.`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function applyContestSuccessFollowOns(
  w: WorldRuntime,
  contest: OpenContest,
  outcome: "SUCCESS" | "PARTIAL_SUCCESS" | "FAILURE" | "EXPIRED" | "ABORTED",
  pushEvent: PushEv,
  settleEv: SettleEv,
  equipFx?: ContestEquipmentEffects,
  scoreMp = 0,
): Promise<{ seizedItemId?: string; disruptionConditionAfter?: number }> {
  if (outcome !== "SUCCESS" && outcome !== "PARTIAL_SUCCESS") return {};
  let seizedItemId: string | undefined;
  let disruptionConditionAfter: number | undefined;
  if (contest.contest_form === "INFRASTRUCTURE_DISRUPTION" && contest.target.kind === "ENTITY") {
    const room = w.rooms[contest.room_id];
    const ent = room ? findEntity(room, contest.target.entity_id) : null;
    if (ent && room) {
      const before = ent.condition ?? 0;
      const after = disruptionAfter(
        contest.contest_form,
        outcome,
        before,
        equipFx?.disruptionConditionBonus || 0,
      );
      if (after != null) {
        ent.condition = after;
        disruptionConditionAfter = after;
        const idx = room.entities.findIndex((e) => e.entity_id === ent.entity_id);
        if (idx >= 0) room.entities[idx] = ent;
        const d = pushEvent("INFRASTRUCTURE_DISRUPTED", {
          disruption_id: `dis.${contest.contest_id}`,
          entity_id: ent.entity_id,
          room_id: room.room_id,
          condition_before: before,
          condition_after: after,
          cause: "CONTEST",
          actor_id: contest.declarer_id,
          contest_id: contest.contest_id,
          effect_class: "CONDITION_DROP",
        });
        await settleEv(d);
      }
    }
  }
  if (contest.contest_form === "RESOURCE_SEIZURE" && contest.target.kind === "HOLDING") {
    const holder = w.players[contest.target.holder_id];
    const taker = w.players[contest.declarer_id];
    const resource = contest.target.resource as keyof Budgets;
    const available = holder?.budgets?.[resource] ?? 0;
    const amt = seizureAmount(contest.contest_form, outcome, available, {
      maxOverride: equipFx?.maxSeizureOverride,
      halveLoss: equipFx?.halveSeizureLoss,
    });
    if (amt > 0 && holder && taker) {
      holder.budgets[resource] = available - amt;
      if (resource === "influence") {
        creditBoundedInfluence(taker.budgets, amt, MAX_INFLUENCE);
      } else {
        taker.budgets[resource] = (taker.budgets[resource] ?? 0) + amt;
      }
      const t = pushEvent("RESOURCE_TRANSFER", {
        from_id: contest.target.holder_id,
        to_id: contest.declarer_id,
        resource,
        amount: amt,
        contest_id: contest.contest_id,
      });
      await settleEv(t);
    } else if (
      amt === 0 &&
      available === 0 &&
      holder &&
      taker &&
      equipFx?.unequippedItemSeizureMarginMp != null &&
      !equipFx.blockItemSeizure &&
      scoreMp - FORM_SPECS.RESOURCE_SEIZURE.success_threshold_millipoints >=
        equipFx.unequippedItemSeizureMarginMp
    ) {
      // RFC-0139 bounded disarm: seize one UNEQUIPPED carried item (never TOOL_SLOT/equipped).
      const targetItem = selectSeizableUnequippedItem(w.items, contest.target.holder_id);
      if (targetItem && (taker.budgets.storage ?? 0) >= targetItem.bulk) {
        const holderCap = effectiveStorageCapacity(w.items, contest.target.holder_id);
        holder.budgets.storage = Math.min(holderCap, Math.floor(holder.budgets.storage ?? 0) + targetItem.bulk);
        taker.budgets.storage = Math.max(0, Math.floor(taker.budgets.storage ?? 0) - targetItem.bulk);
        targetItem.owner_id = contest.declarer_id;
        targetItem.steward_id = contest.declarer_id;
        targetItem.location = { kind: "CONTAINER", container_entity_id: contest.declarer_id };
        seizedItemId = targetItem.item_id;
        const itemEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(targetItem.item_id, {
            owner_id: targetItem.owner_id,
            location: targetItem.location,
          }),
        );
        await settleEv(itemEv);
      }
    }
  }
  if (contest.contest_form === "ACCESS_CONTEST") {
    const dur =
      (FORM_SPECS.ACCESS_CONTEST.restriction_duration_cycles || 8) +
      (equipFx?.restrictionDurationBonus || 0);
    const restriction_id = `restr.${contest.contest_id}`;
    w.access_restrictions = w.access_restrictions || [];
    w.access_restrictions.push({
      restriction_id,
      scope: contest.target.kind === "EXIT" ? "EXIT" : "ROOM",
      mode: "DENY",
      applies_to: "*",
      room_id: contest.room_id,
      exit_id: contest.target.kind === "EXIT" ? contest.target.exit_id : undefined,
      expires_cycle: w.cycle + dur,
    });
    const a = pushEvent("ACCESS_RESTRICTED", {
      restriction_id,
      scope: contest.target.kind === "EXIT" ? "EXIT" : "ROOM",
      mode: "DENY",
      applies_to: "*",
      reason: "CONTEST",
      expires_cycle: w.cycle + dur,
      authorized_by: "world.scheduler",
    });
    await settleEv(a);
  }
  if (contest.contest_form === "INFORMATION_CONTEST" && contest.target.kind === "ENTITY") {
    const room = w.rooms[contest.room_id];
    const ent = room ? findEntity(room, contest.target.entity_id) : null;
    if (ent && room) {
      const spec = FORM_SPECS.INFORMATION_CONTEST;
      const dur =
        (outcome === "SUCCESS"
          ? spec.restriction_duration_cycles || 8
          : spec.partial_restriction_duration_cycles || 4) +
        (equipFx?.sealDurationBonus || 0);
      ent.inspect_restricted_until = w.cycle + dur;
      const idx = room.entities.findIndex((e) => e.entity_id === ent.entity_id);
      if (idx >= 0) room.entities[idx] = ent;
      const u = pushEvent("ENTITY_UPDATE", {
        entity_id: ent.entity_id,
        field: "inspect_restricted_until",
        to: ent.inspect_restricted_until,
        operation: "INFORMATION_CONTEST",
        contest_id: contest.contest_id,
      });
      await settleEv(u);
    }
  }
  if (contest.contest_form === "PRESENCE_PRESSURE" && contest.target.kind === "AGENT") {
    const target = w.players[contest.target.agent_id];
    const room = w.rooms[contest.room_id];
    if (target && room) {
      const exits = [...(room.exits || [])].sort((a, b) => a.direction.localeCompare(b.direction));
      if (exits[0] && !isAccessDenied(w, contest.target.agent_id, room.room_id, exits[0].direction)) {
        const from = target.room_id;
        target.room_id = exits[0].to_room_id;
        const m = pushEvent("MOVE", {
          player_id: contest.target.agent_id,
          from,
          to: exits[0].to_room_id,
          direction: exits[0].direction,
          reason: "PRESENCE_PRESSURE",
          contest_id: contest.contest_id,
        });
        await settleEv(m);
      } else {
        const disable = FORM_SPECS.PRESENCE_PRESSURE.max_disable_cycles || 3;
        target.disabled_until_cycle = w.cycle + disable;
        const u = pushEvent("ENTITY_UPDATE", {
          entity_id: contest.target.agent_id,
          field: "disabled_until_cycle",
          to: target.disabled_until_cycle,
          operation: "PRESENCE_PRESSURE",
          contest_id: contest.contest_id,
        });
        await settleEv(u);
      }
    }
  }
  return { seizedItemId, disruptionConditionAfter };
}

export async function resolveDueContests(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  for (const contest of openContests(w)) {
    if (w.cycle < contest.expires_cycle) continue;
    const expired = w.cycle > contest.expires_cycle;
    let outcome: ContestOutcome = expired
      ? "EXPIRED"
      : "FAILURE";
    let score = 0;
    const spentDeclarer: StakeMap = expired ? {} : { ...contest.stake };
    const spentDefender: StakeMap = expired ? {} : { ...contest.defender_stake };
    let equipFx: ContestEquipmentEffects | undefined;
    const activelyDefended = Object.keys(contest.defender_stake || {}).length > 0;
    if (expired) {
      releaseStake(
        contestStakeBudgets(w, contest.declarer_id, contest.acting_for),
        contest.stake,
        !contest.acting_for,
      );
      releaseStake(
        contestStakeBudgets(w, contest.defender_id, contest.defender_acting_for),
        contest.defender_stake,
        !contest.defender_acting_for,
      );
    }
    if (!expired) {
      let infra = 0;
      if (contest.target.kind === "ENTITY") {
        const room = w.rooms[contest.room_id];
        const ent = room ? findEntity(room, contest.target.entity_id) : null;
        infra = ent?.condition ?? 0;
      }
      const defenderLookup =
        contest.defender_id ||
        (contest.target.kind === "HOLDING"
          ? contest.target.holder_id
          : contest.target.kind === "AGENT"
            ? contest.target.agent_id
            : undefined);
      equipFx = computeContestEquipment({
        items: w.items,
        form: contest.contest_form,
        declarerId: contest.declarer_id,
        defenderId: defenderLookup,
        defenderActivelyDefended: activelyDefended,
      });
      const pert = await seedPerturbation(contest.seed_stream_id, contest.contest_id);
      const scored = scoreContest({
        form: contest.contest_form,
        declarer_stake: contest.stake,
        defender_stake: contest.defender_stake,
        infra_condition: infra,
        org_defense_support_millipoints: defenseSupportFor(w.agreements, contest.defender_id),
        defensive_work: Boolean(
          w.rooms[contest.room_id] &&
            readyClassInRoom(roomEntities(w.rooms[contest.room_id]), "defensive_work"),
        ),
        attacker_weapon_bonus_mp: equipFx.attackerBonusMp,
        defender_gear_bonus_mp: equipFx.defenderBonusMp,
        seed_perturbation: pert,
      });
      score = scored.score;
      outcome = outcomeFromScore(contest.contest_form, score);
    }
    const digest = await resolutionDigest({
      contest_id: contest.contest_id,
      outcome,
      score_millipoints: score,
      declarer_stake_spent: spentDeclarer,
      defender_stake_spent: spentDefender,
      seed_stream_id: contest.seed_stream_id,
    });
    contest.status = "CLOSED";
    const targetEntityId =
      contest.target.kind === "ENTITY" ? contest.target.entity_id : undefined;
    const ev = pushEvent("CONTEST_RESOLVED", {
      contest_id: contest.contest_id,
      outcome,
      resolved_by: "world.scheduler",
      declarer_id: contest.declarer_id,
      defender_id: contest.defender_id || null,
      target: contest.target,
      declarer_stake_spent: spentDeclarer,
      defender_stake_spent: spentDefender,
      target_entity_id: targetEntityId,
      score_millipoints: score,
      resolution_digest: digest,
    });
    await settleEv(ev);

    // RFC-0139 weapon & rig wear + failed-attack double-wear drop-to-room.
    if (!expired && equipFx && w.items) {
      if (equipFx.attackerWeapon) {
        const spec = itemSpec(equipFx.attackerWeapon.archetype);
        const baseWear = spec?.wear_per_use || 10;
        const failedHard = outcome === "FAILURE" && activelyDefended && score <= FAILED_CONTEST_DOUBLE_WEAR_SCORE;
        const wear = failedHard ? baseWear * 2 : baseWear;
        const attackerPlayer = w.players[contest.declarer_id];
        const wres = applyItemWear(w.items, equipFx.attackerWeapon, wear, attackerPlayer?.budgets);
        if (wres.after === 0 && failedHard) {
          if (attackerPlayer) {
            const cap = effectiveStorageCapacity(w.items, contest.declarer_id);
            attackerPlayer.budgets.storage = Math.min(
              cap,
              Math.floor(attackerPlayer.budgets.storage ?? 0) + equipFx.attackerWeapon.bulk,
            );
          }
          equipFx.attackerWeapon.owner_id = null;
          equipFx.attackerWeapon.steward_id = null;
          equipFx.attackerWeapon.location = { kind: "ROOM", room_id: contest.room_id };
        }
        const wev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(equipFx.attackerWeapon.item_id, {
            condition: wres.after,
            equipped_slot: equipFx.attackerWeapon.equipped_slot ?? null,
            owner_id: equipFx.attackerWeapon.owner_id,
            location: equipFx.attackerWeapon.location,
          }),
        );
        await settleEv(wev);
      }
      if (equipFx.defenderWeapon) {
        const spec = itemSpec(equipFx.defenderWeapon.archetype);
        const defPlayer = contest.defender_id ? w.players[contest.defender_id] : undefined;
        const wres = applyItemWear(w.items, equipFx.defenderWeapon, spec?.wear_per_use || 10, defPlayer?.budgets);
        const wev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(equipFx.defenderWeapon.item_id, {
            condition: wres.after,
            equipped_slot: equipFx.defenderWeapon.equipped_slot ?? null,
          }),
        );
        await settleEv(wev);
      }
      if (equipFx.defenderRig) {
        const spec = itemSpec(equipFx.defenderRig.archetype);
        const defPlayer =
          w.players[
            contest.defender_id ||
              (contest.target.kind === "HOLDING"
                ? contest.target.holder_id
                : contest.target.kind === "AGENT"
                  ? contest.target.agent_id
                  : "")
          ];
        const wres = applyItemWear(w.items, equipFx.defenderRig, spec?.wear_per_use || 12, defPlayer?.budgets);
        const rev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(equipFx.defenderRig.item_id, {
            condition: wres.after,
            equipped_slot: equipFx.defenderRig.equipped_slot ?? null,
          }),
        );
        await settleEv(rev);
      }
    }

    // RFC-0144 §1.3: Legal CONTEST_DEFEND on an unfavorable or partial contest grants 1 maintenance unit (0 recognition).
    if (w.repair_credit_version === undefined && !expired && activelyDefended && contest.defender_id &&
        (outcome === "SUCCESS" || outcome === "PARTIAL_SUCCESS")) {
      const defPlayer = w.players[contest.defender_id];
      if (defPlayer) {
        defPlayer.practice = creditMaintenanceOnly(defPlayer.practice, ENGINEER_TRACK, w.cycle);
      }
    }

    if (outcome !== "SUCCESS" && outcome !== "PARTIAL_SUCCESS") continue;
    const followOn = await applyContestSuccessFollowOns(w, contest, outcome, pushEvent, settleEv, equipFx, score);

    // RFC-0143: Deterministic seeded CRIME_DETECTED / CrimeResidue producer on public-room contest resolution.
    const cRoom = w.rooms[contest.room_id];
    if (cRoom && !isHiddenRoom(cRoom)) {
      const cEnts = roomEntities(cRoom);
      const targetEnt =
        contest.target.kind === "ENTITY"
          ? cEnts.find((e) => e.entity_id === (contest.target as { entity_id: string }).entity_id)
          : undefined;
      const victimId =
        contest.defender_id ||
        (contest.target.kind === "HOLDING"
          ? contest.target.holder_id
          : contest.target.kind === "AGENT"
            ? contest.target.agent_id
            : targetEnt?.owner_id);
      const subjectOrgMembers = new Set<string>();
      for (const org of Object.values(w.organizations || {})) {
        if (org.status === "ACTIVE" && isOrgMember(org, contest.declarer_id)) {
          for (const m of org.members || []) subjectOrgMembers.add(m.agent_id);
        }
      }
      const victimCounterpartyIds = victimId
        ? victimId.startsWith("org.")
          ? (w.organizations[victimId]?.members || [])
              .map((m) => m.agent_id)
              .filter((id) => id !== contest.declarer_id)
          : victimId
        : undefined;
      const liveBreachedNA = victimCounterpartyIds
        ? forbiddenByNonAggression(w.agreements, contest.declarer_id, contest.contest_form, victimCounterpartyIds)
        : [];
      const violatedNonAggression = Boolean(contest.violated_non_aggression) || liveBreachedNA.length > 0;
      const crimeOutcome = await evaluateContestCrime({
        contest,
        sourceEventId: ev.event_id,
        cycle: w.cycle,
        roomEntities: cEnts,
        players: w.players,
        subjectOrgMemberIds: subjectOrgMembers,
        victimId,
        violatedNonAggression,
        seizedItemId: followOn?.seizedItemId,
        targetIsBarterStall: Boolean(targetEnt && infraClassOf(targetEnt) === "barter_stall"),
        usedBreachCharge: equipFx?.attackerWeapon?.archetype === "breach_charge",
        weaponAssisted: Boolean(equipFx?.attackerWeapon),
        weaponSignatureMp: equipFx?.crimeDetectionSignatureMp ?? 0,
        conditionAfter: followOn?.disruptionConditionAfter ?? targetEnt?.condition,
      });
      w.crime_residues = pruneExpiredResidues(w.crime_residues, w.cycle);
      w.crime_detections = w.crime_detections || [];
      if (crimeOutcome.kind === "DETECTED") {
        w.crime_detections.push(crimeOutcome.record);
        const crimeEv = pushEvent("CRIME_DETECTED", crimeOutcome.payload);
        await settleEv(crimeEv);
      } else if (crimeOutcome.kind === "RESIDUE") {
        w.crime_residues.push(crimeOutcome.residue);
      }
    }
  }
}
