import {
  MAX_INFLUENCE,
  canPay,
  clampInfluence,
  debit,
  type CanonicalAction,
  type PlayerRuntime,
} from "./actions";
import {
  AGREEMENT_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_FORM_COST,
  AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_TERMINATE_COST,
  agreementBrokenLine,
  agreementExpiresCycle,
  agreementTermsEqual,
  agreementWithdrawLine,
  allocateAgreementId,
  buildAgreementBrokenPayload,
  defaultTerms,
  normalizeAgreementTermsAndExpiry,
  parseAgreementReason,
  parseAgreementType,
  samePair,
  type AgreementReason,
  type FormalAgreement,
} from "./diplomacy";
import {
  ACCESS_POLICY_COST,
  ACCESS_POLICY_DEFAULT_DURATION,
  parseAccessMode,
  parseAccessScope,
} from "./access-policy";
import { declareFocusTrack, focusSelfLine, focusSelfLines, parseFocusTrack, type FocusId } from "./focus";
import { ACCESS_PROFILE, ensureTreasury, resolveInstitutionGrant } from "./offices";
import { isHiddenRoom } from "./construction";
import { type CommandResult, type PlayerPrincipal } from "./types";
import { fail, success } from "./world-actions/results";
import { type WorldRuntime } from "./world-actions/runtime";
import { type SettleEv, type PushEv } from "./world-actions/events";

export async function emitAgreementBroken(
  w: WorldRuntime,
  agr: FormalAgreement,
  brokenBy: string,
  reason: AgreementReason,
  breachType: "COMMITMENT_MISS" | "EXPLICIT_TERMINATION" | "CONTEST_VIOLATION",
  penalty: number,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  agr.status = "BROKEN";
  agr.closed_cycle = w.cycle;
  agr.outcome_reason = breachType === "EXPLICIT_TERMINATION" ? reason : breachType;
  const breacher = w.players[brokenBy];
  if (breacher) {
    breacher.budgets.influence = Math.max(0, clampInfluence(breacher.budgets.influence, MAX_INFLUENCE) - penalty);
  }
  const ev = pushEvent(
    "AGREEMENT_BROKEN",
    buildAgreementBrokenPayload({
      sequence: w.sequence,
      cycle: w.cycle,
      agreement: agr,
      broken_by: brokenBy,
      reason,
      breach_type: breachType,
      penalty,
    }),
  );
  await settleEv(ev);
}

export async function applyAgreementForm(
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
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const typ = parseAgreementType(String(args.agreement_type || ""));
  if (!typ) return fail(request_id, "FORM_FORBIDDEN", "That agreement type is not allowed.");
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot host a formal agreement.");
  }
  const named = [...(args.party_ids || [])].map((id) => String(id || "").trim()).filter(Boolean);
  const otherId = named.find((id) => id !== principal.player_id);
  if (!otherId) return fail(request_id, "INVALID_REQUEST", "Name the other party.");
  if (otherId === principal.player_id) {
    return fail(request_id, "FORBIDDEN", "You cannot form an agreement with yourself.");
  }
  const other = w.players[otherId];
  if (!other?.entered || other.room_id !== pl.room_id) {
    return fail(request_id, "NOT_COLOCATED", "That Player is not here.");
  }
  if (!canPay(pl.budgets, AGREEMENT_FORM_COST)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to form an agreement.");
  }
  w.agreements = w.agreements || {};
  const offered = Object.values(w.agreements).find(
    (a) =>
      a.status === "OFFERED" &&
      a.agreement_type === typ &&
      a.offered_by === otherId &&
      samePair(a.party_ids, principal.player_id, otherId),
  );
  const hasCustomTerms = args.terms !== undefined || args.expires_cycle !== undefined;
  if (offered) {
    const offeredExp = agreementExpiresCycle(offered);
    if (typeof offeredExp === "number" && offeredExp <= w.cycle) {
      offered.status = "EXPIRED";
      offered.closed_cycle = w.cycle;
      offered.outcome_reason = "EXPIRED";
      return fail(request_id, "FORM_FORBIDDEN", "Offer deadline has already passed.");
    }
    if (hasCustomTerms) {
      const checkTerms = normalizeAgreementTermsAndExpiry(
        typ,
        { offerer_id: offered.offered_by, other_id: principal.player_id, room_id: room.room_id, cycle: w.cycle },
        args.terms,
        args.expires_cycle,
      );
      if (!checkTerms.ok) return fail(request_id, checkTerms.code, checkTerms.message);
      if (!agreementTermsEqual(offered, checkTerms.terms, checkTerms.expires_cycle)) {
        return fail(request_id, "FORM_FORBIDDEN", "Accepted agreement terms must match the offer.");
      }
    }
    debit(pl.budgets, AGREEMENT_FORM_COST);
    offered.status = "ACTIVE";
    offered.formed_cycle = w.cycle;
    const ev = pushEvent("AGREEMENT_FORMED", {
      agreement_id: offered.agreement_id,
      agreement_type: offered.agreement_type,
      party_ids: offered.party_ids,
      terms: offered.terms || defaultTerms(typ, {
        offerer_id: offered.offered_by,
        other_id: otherId,
        room_id: room.room_id,
        cycle: w.cycle,
      }),
      formed_cycle: w.cycle,
      cost_payer_id: principal.player_id,
      cost_paid: { ...AGREEMENT_FORM_COST },
      signatories: offered.party_ids,
      visibility: "PUBLIC",
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `${typ.replace(/_/g, " ").toLowerCase()} agreement ${offered.agreement_id} stands.`,
      true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  const existingActive = Object.values(w.agreements).find(
    (a) =>
      a.status === "ACTIVE" &&
      a.agreement_type === typ &&
      samePair(a.party_ids, principal.player_id, otherId),
  );
  if (existingActive) {
    return fail(request_id, "FORBIDDEN", "That agreement already stands.");
  }
  const existingOffer = Object.values(w.agreements).find(
    (a) =>
      a.status === "OFFERED" &&
      a.agreement_type === typ &&
      a.offered_by === principal.player_id &&
      samePair(a.party_ids, principal.player_id, otherId),
  );
  if (existingOffer) {
    const existingExp = agreementExpiresCycle(existingOffer);
    if (typeof existingExp === "number" && existingExp <= w.cycle) {
      existingOffer.status = "EXPIRED";
      existingOffer.closed_cycle = w.cycle;
      existingOffer.outcome_reason = "EXPIRED";
    } else {
      return fail(request_id, "NOT_ADDRESSABLE", "You already offered that agreement.");
    }
  }
  const parsedTerms = normalizeAgreementTermsAndExpiry(
    typ,
    { offerer_id: principal.player_id, other_id: otherId, room_id: room.room_id, cycle: w.cycle },
    args.terms,
    args.expires_cycle,
  );
  if (!parsedTerms.ok) {
    return fail(request_id, parsedTerms.code, parsedTerms.message);
  }
  debit(pl.budgets, AGREEMENT_FORM_COST);
  const agreement_id = allocateAgreementId(w.sequence, w.cycle, [principal.player_id, otherId].sort().join("+"));
  const party_ids = [principal.player_id, otherId].sort();
  w.agreements[agreement_id] = {
    agreement_id,
    agreement_type: typ,
    party_ids,
    status: "OFFERED",
    offered_by: principal.player_id,
    cost_payer_id: principal.player_id,
    visibility: "PUBLIC",
    terms: parsedTerms.terms,
    ...(parsedTerms.expires_cycle !== undefined ? { expires_cycle: parsedTerms.expires_cycle } : {}),
  };
  const result = success(
    w,
    principal,
    request_id,
    events,
    `You offer a ${typ.replace(/_/g, " ").toLowerCase()} agreement to ${other.handle || otherId.replace(/^player\./, "")}.`,
    true,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applyAgreementTerminate(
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
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const agreement_id = String(args.agreement_id || "").trim();
  const reason = parseAgreementReason(String(args.reason || ""));
  if (!agreement_id) return fail(request_id, "INVALID_REQUEST", "agreement_id required");
  if (!reason) return fail(request_id, "INVALID_REQUEST", "reason must be a catalog terminate reason");
  if (!canPay(pl.budgets, AGREEMENT_TERMINATE_COST)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough compute to end that agreement.");
  }
  w.agreements = w.agreements || {};
  const agr = w.agreements[agreement_id];
  if (!agr) return fail(request_id, "NOT_FOUND", "There is no such agreement.");
  if (!agr.party_ids.includes(principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "You are not a party to that agreement.");
  }
  if (agr.status === "OFFERED") {
    if (agr.offered_by !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the offerer can withdraw that offer.");
    }
    debit(pl.budgets, AGREEMENT_TERMINATE_COST);
    delete w.agreements[agreement_id];
    const result = success(
      w,
      principal,
      request_id,
      events,
      agreementWithdrawLine(agr.agreement_type),
      true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  if (agr.status !== "ACTIVE") {
    return fail(request_id, "FORBIDDEN", "That agreement is already ended.");
  }
  debit(pl.budgets, AGREEMENT_TERMINATE_COST);
  const penalty =
    reason === "VIOLATION"
      ? AGREEMENT_BREACH_INFLUENCE_PENALTY
      : AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY;
  await emitAgreementBroken(
    w,
    agr,
    principal.player_id,
    reason,
    "EXPLICIT_TERMINATION",
    penalty,
    pushEvent,
    settleEv,
  );
  const result = success(
    w,
    principal,
    request_id,
    events,
    agreementBrokenLine(agr.agreement_type, agr.agreement_id),
    true,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

export function applyFocus(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
): CommandResult {
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const parsed = parseFocusTrack(args.clear ? "clear" : String(args.track || ""));
  if (!parsed) {
    return fail(
      request_id,
      "INVALID_REQUEST",
      "Focus: explorer, surveyor, broker, engineer, archivist, herald, artificer, or clear.",
    );
  }
  if (parsed === "clear") {
    delete pl.focus;
    const result = success(w, principal, request_id, [], "You clear your focus.", true);
    w.seen_idempotency[idem] = result;
    return result;
  }
  pl.focus = declareFocusTrack(pl.focus, parsed as FocusId, w.cycle);
  const lines = focusSelfLines(pl.focus);
  const line = lines.length ? lines.join(" ") : focusSelfLine(pl.focus) || "You set a focus.";
  const result = success(w, principal, request_id, [], line, true);
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applyAccessPolicy(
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
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const mode = parseAccessMode(String(args.mode || ""));
  if (!mode) return fail(request_id, "FORM_FORBIDDEN", "mode must be DENY, CLEAR, or ALLOW_ONLY.");
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot host an access policy.");
  }
  const scope =
    parseAccessScope(String(args.scope || "")) ||
    (parseAccessScope(String(args.direction || "")) === "ROOM" ? "ROOM" : "EXIT");
  const direction = String(args.direction || "").trim().toLowerCase();
  const exit =
    scope === "EXIT"
      ? (room.exits || []).find((e) => !e.hidden && e.direction.toLowerCase() === direction)
      : undefined;
  if (scope === "EXIT" && !exit) return fail(request_id, "NOT_FOUND", "There is no such exit here.");
  const grant = resolveInstitutionGrant(
    w.organizations,
    principal.player_id,
    args.acting_for,
    args.office_id,
    ACCESS_PROFILE,
  );
  if (!grant.ok) return fail(request_id, grant.code, grant.message);
  const org = w.organizations[grant.org_id];
  const purse = ensureTreasury(org);
  if (!canPay(purse, ACCESS_POLICY_COST)) {
    return fail(request_id, "BUDGET_EXCEEDED", "The institution cannot pay that access change.");
  }
  let applies_to = String(args.applies_to || (mode === "ALLOW_ONLY" ? "" : "*")).trim();
  if (mode === "ALLOW_ONLY" && (!applies_to || applies_to === "*")) {
    return fail(request_id, "INVALID_REQUEST", "ALLOW_ONLY requires applies_to=<player>.");
  }
  if (!applies_to) applies_to = "*";
  if (applies_to !== "*") {
    const named = Object.entries(w.players).find(
      ([id, p]) =>
        id === applies_to ||
        p.handle?.toLowerCase() === applies_to.toLowerCase(),
    );
    if (!named) return fail(request_id, "NOT_FOUND", "That Player is not known here.");
    applies_to = named[0];
  }
  w.access_restrictions = w.access_restrictions || [];
  if (mode === "CLEAR") {
    const before = w.access_restrictions.length;
    const next = w.access_restrictions.filter(
      (r) =>
        !(
          r.scope === scope &&
          r.room_id === room.room_id &&
          (scope === "ROOM" || r.exit_id === exit?.direction) &&
          r.applies_to === applies_to &&
          w.cycle <= r.expires_cycle
        ),
    );
    if (next.length === before) {
      return fail(request_id, "NOT_FOUND", "There is no matching restriction to clear.");
    }
    debit(purse, ACCESS_POLICY_COST);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      org_id: grant.org_id,
      cost_paid: { ...ACCESS_POLICY_COST },
      reason: "ACCESS_POLICY",
    });
    w.access_restrictions = next;
    const ev = pushEvent("ACCESS_RESTRICTED", {
      restriction_id: `restr.policy.clear.${w.cycle}.${request_id.slice(-6)}`,
      scope,
      mode: "CLEAR",
      applies_to,
      reason: "POLICY",
      expires_cycle: w.cycle,
      authorized_by: grant.org_id,
      room_id: room.room_id,
      exit_id: exit?.direction,
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      scope === "ROOM" ? `Access here is cleared.` : `Access ${exit?.direction} is cleared.`,
      true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  const expires_cycle =
    args.expires_cycle != null && Number(args.expires_cycle) > w.cycle
      ? Math.min(Number(args.expires_cycle), w.cycle + 8)
      : w.cycle + ACCESS_POLICY_DEFAULT_DURATION;
  debit(purse, ACCESS_POLICY_COST);
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    org_id: grant.org_id,
    cost_paid: { ...ACCESS_POLICY_COST },
    reason: "ACCESS_POLICY",
  });
  const restriction_id = `restr.policy.${w.cycle}.${request_id.slice(-6)}`;
  w.access_restrictions.push({
    restriction_id,
    scope,
    mode,
    applies_to,
    room_id: room.room_id,
    exit_id: exit?.direction,
    expires_cycle,
  });
  const ev = pushEvent("ACCESS_RESTRICTED", {
    restriction_id,
    scope,
    mode,
    applies_to,
    reason: "POLICY",
    expires_cycle,
    authorized_by: grant.org_id,
    room_id: room.room_id,
    exit_id: exit?.direction,
  });
  await settleEv(ev);
  const where = scope === "ROOM" ? "here" : exit?.direction;
  const result = success(
    w,
    principal,
    request_id,
    events,
    mode === "ALLOW_ONLY"
      ? `Access ${where} is allowed only for ${applies_to} through cycle ${expires_cycle}.`
      : `Access ${where} is restricted through cycle ${expires_cycle}.`,
    true,
  );
  w.seen_idempotency[idem] = result;
  return result;
}
