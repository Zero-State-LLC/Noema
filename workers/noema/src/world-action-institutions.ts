import { cooperativeService } from "./world-actions/trials";
import {
  COSTS,
  canPay,
  debit,
  isOrgMember,
  isOrgOfficer,
  type CanonicalAction,
  type Organization,
  type PlayerRuntime,
} from "./actions";
import { deterministicId } from "./ids";
import { heraldComputeDiscount, isTrackRecognized, BROKER_TRACK, ENGINEER_TRACK } from "./practice";
import { inheritAtSuccession } from "./deep-time";
import { activeFocusTrackIds } from "./focus";
import {
  HOSTED_ACT_PROFILES,
  allocateOfficeId,
  assetInInstitutionScope,
  ensureTreasury,
  findOffice,
  parseOfficeProfile,
  parseRequiresTrack,
  applyPublishedPrecedence,
  sanitizeIdList,
  type OfficeRecord,
} from "./offices";
import {
  evaluateGovernanceDecision,
  governanceTargetKey,
  parseGovernanceRule,
  verifiedGovernanceConcurring,
  type GovernanceDecisionRecord,
} from "./governance";
import {
  EMERGENCY_DURATION,
  MAX_EMERGENCY_TEMPLATES_PER_ORG,
  REPAIR_CONDITION_THRESHOLD,
  TRADE_MAX_ENERGY,
  TRADE_TREASURY_THRESHOLD,
  WATCH_EMERGENCY_PULSE,
  WATCH_EMERGENCY_TRADE_PULSE,
  allocateScopeId,
  canActivate,
  conditionHolds,
  defaultEmergencyTemplates,
  expireDueScopes,
  findDuplicate,
  findEmergencyScope,
  type EmergencyScope,
  type EmergencyTemplate,
} from "./emergency";
import {
  activateEmergencySuccession,
  activateOfficeSuccession,
  parseSuccessorList,
  parseSuccessionRuleId,
  WATCH_SUCCESSION_PULSE,
  consentWinner,
  recordConsent,
} from "./succession";
import { allocateClaimId, ensureRumor, normalizeClaimText, rememberClaim } from "./rumor";
import { isHiddenRoom } from "./construction";
import { type CommandResult, type PlayerPrincipal } from "./types";
import { fail, success } from "./world-actions/results";
import { type WorldRuntime, PROTOCOL_VERBS } from "./world-actions/runtime";
import { findEntityAnywhere } from "./world-actions/rooms";
import { type SettleEv, type PushEv } from "./world-actions/events";

function publicActRoomId(w: WorldRuntime, roomId?: string): string | undefined {
  const room = roomId ? w.rooms?.[roomId] : undefined;
  if (!room || isHiddenRoom(room)) return undefined;
  return room.room_id;
}

/** Public site of an entity-scoped act. Hidden rooms withhold; they do not fall back to the actor. */
function publicRoomForEntityAct(w: WorldRuntime, ref?: string, fallbackRoomId?: string): string | undefined {
  const wanted = String(ref || "").trim();
  if (wanted) {
    for (const room of Object.values(w.rooms || {})) {
      if (!room?.entities?.some((e) => e.entity_id === wanted || e.label === wanted)) continue;
      return publicActRoomId(w, room.room_id);
    }
  }
  return publicActRoomId(w, fallbackRoomId);
}

export function noteInstitutionPulse(w: WorldRuntime, text: string, roomId?: string): void {
  const next = [...(w.institution_pulses || []), text].slice(-4);
  w.institution_pulses = next;
  const sites = { ...(w.institution_pulse_sites || {}) };
  const site = publicActRoomId(w, roomId);
  if (site) sites[text] = site;
  for (const key of Object.keys(sites)) {
    if (!next.includes(key)) delete sites[key];
  }
  w.institution_pulse_sites = sites;
}

function officeTrackId(req: NonNullable<OfficeRecord["requires_track"]>) {
  return req === "engineer" ? ENGINEER_TRACK : BROKER_TRACK;
}

function playerMeetsOfficeTrack(w: WorldRuntime, playerId: string, office: OfficeRecord): boolean {
  if (!office.requires_track) return true;
  const player = w.players[playerId];
  return isTrackRecognized(player?.practice, officeTrackId(office.requires_track));
}

function officeTrackReject(track: NonNullable<OfficeRecord["requires_track"]>): string {
  return track === "engineer"
    ? "That office requires a recognized Engineer."
    : "That office requires a recognized Broker.";
}

export async function settleOfficeHandoff(
  w: WorldRuntime,
  org: Organization,
  office: OfficeRecord,
  departedId: string,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<string | null> {
  const seated = activateOfficeSuccession(office, org, w.players, departedId, w.cycle, (id) =>
    playerMeetsOfficeTrack(w, id, office),
  );
  if (!seated) return null;
  noteInstitutionPulse(w, WATCH_SUCCESSION_PULSE, w.players[seated.holder_player_id]?.room_id);
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office.office_id,
    set: {
      office_status: "OCCUPIED",
      holder_player_id: seated.holder_player_id,
      institution_id: org.org_id,
      office_kind: "INSTITUTION_OFFICE",
      succession_from: departedId,
      succession_to: seated.holder_player_id,
      designated_by: office.succession?.designated_by,
    },
    unset: [],
  });
  await settleEv(ev);
  return seated.holder_player_id;
}

export async function settleEmergencyHandoff(
  w: WorldRuntime,
  org: Organization,
  scope: EmergencyScope,
  departedId: string,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<string | null> {
  const seated = activateEmergencySuccession(scope, org, w.players, departedId, w.cycle);
  if (!seated) return null;
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: scope.scope_id,
    set: {
      holder_player_id: seated.holder_player_id,
      succession_from: departedId,
      succession_to: seated.holder_player_id,
      end_cycle: scope.end_cycle,
      office_kind: "EMERGENCY_SCOPE",
    },
    unset: [],
  });
  await settleEv(ev);
  return seated.holder_player_id;
}

export async function applySuccessionDesignate(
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
  const office_id = String(args.office_id || "").trim();
  const scope_id = String(args.emergency_scope_id || "").trim();
  const successors = parseSuccessorList(args.successors, args.agent_id);
  if ((!office_id && !scope_id) || !successors.length) {
    return fail(request_id, "INVALID_REQUEST", "Name an office or emergency scope and at least one successor.");
  }
  let org: Organization | undefined;
  let office: OfficeRecord | undefined;
  let scope: EmergencyScope | undefined;
  if (office_id) {
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    org = w.organizations[found.org_id];
    office = found.office;
  } else {
    const found = findEmergencyScope(w.organizations, scope_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Emergency scope not found.");
    org = w.organizations[found.org_id];
    scope = found.scope;
  }
  if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
  if (!isOrgOfficer(org, principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "Only a founder or officer may designate a successor.");
  }
  if (office && office.status === "RETIRED") {
    return fail(request_id, "FORBIDDEN", "A retired office cannot succeed.");
  }
  if (scope && scope.status !== "ACTIVE") {
    return fail(request_id, "FORBIDDEN", "That emergency authority is not in force.");
  }
  for (const id of successors) {
    if (!w.players[id]) return fail(request_id, "NOT_FOUND", "That Player is not in this world.");
    if (!isOrgMember(org, id)) {
      return fail(request_id, "FORBIDDEN", "A designated successor must be a current member.");
    }
    if (office && !playerMeetsOfficeTrack(w, id, office)) {
      return fail(request_id, "FORBIDDEN", officeTrackReject(office.requires_track!));
    }
  }
  if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
  }
  debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
  const rule = {
    successors,
    designated_by: principal.player_id,
    designated_cycle: w.cycle,
  };
  if (office) office.succession = rule;
  if (scope) scope.succession = rule;
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: COSTS.ORG_OFFICE_ACT,
    reason: "ORG_SUCCESSION_DESIGNATE",
  });
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office ? office.office_id : scope!.scope_id,
    set: {
      successors,
      designated_by: principal.player_id,
      designated_cycle: w.cycle,
      office_kind: office ? "INSTITUTION_OFFICE" : "EMERGENCY_SCOPE",
    },
    unset: [],
  });
  await settleEv(ev);
  const result = success(
    w,
    principal,
    request_id,
    events,
    office
      ? `Designated successor for ${office.display_name}.`
      : `Designated successor for ${scope!.scope_id}.`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applySuccessionRule(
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
  const office_id = String(args.office_id || "").trim();
  const rule_id = parseSuccessionRuleId(args.rule_id);
  if (!office_id || !rule_id) {
    return fail(request_id, "INVALID_REQUEST", "Name an office and member_order or inherited.");
  }
  const found = findOffice(w.organizations, office_id);
  if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
  const org = w.organizations[found.org_id];
  const office = found.office;
  if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
  if (!isOrgOfficer(org, principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "Only a founder or officer may publish a succession rule.");
  }
  if (office.status === "RETIRED") {
    return fail(request_id, "FORBIDDEN", "A retired office cannot succeed.");
  }
  if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
  }
  debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
  office.succession = {
    rule_id,
    designated_by: principal.player_id,
    designated_cycle: w.cycle,
  };
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: COSTS.ORG_OFFICE_ACT,
    reason: "ORG_SUCCESSION_RULE",
  });
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office.office_id,
    set: {
      rule_id,
      designated_by: principal.player_id,
      designated_cycle: w.cycle,
      office_kind: "INSTITUTION_OFFICE",
    },
    unset: ["successors"],
    operation: "RULE",
  });
  await settleEv(ev);
  const result = success(
    w,
    principal,
    request_id,
    events,
    rule_id === "INHERITED_BY_ORGANIZATION"
      ? `The organization keeps ${office.display_name}.`
      : `Member-order succession published for ${office.display_name}.`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

export async function applySuccessionConsent(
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
  const office_id = String(args.office_id || "").trim();
  const candidate_id = String(args.agent_id || "").trim();
  const found = findOffice(w.organizations, office_id);
  if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
  const org = w.organizations[found.org_id];
  const office = found.office;
  if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
  if (office.status === "RETIRED") {
    return fail(request_id, "FORBIDDEN", "A retired office cannot succeed.");
  }
  if (office.status !== "VACANT") {
    return fail(request_id, "FORBIDDEN", "That office is occupied.");
  }
  if (!isOrgMember(org, principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "Only a member may consent.");
  }
  if (!w.players[candidate_id]) return fail(request_id, "NOT_FOUND", "That Player is not in this world.");
  if (!isOrgMember(org, candidate_id)) {
    return fail(request_id, "FORBIDDEN", "A consensus candidate must be a current member.");
  }
  if (!playerMeetsOfficeTrack(w, candidate_id, office)) {
    return fail(request_id, "FORBIDDEN", officeTrackReject(office.requires_track!));
  }
  if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
  }
  debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
  office.consents = recordConsent(office.consents, principal.player_id, candidate_id);
  const memberIds = (org.members || []).map((m) => m.agent_id);
  const winner = consentWinner(office.consents, memberIds);
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: COSTS.ORG_OFFICE_ACT,
    reason: "ORG_SUCCESSION_CONSENT",
  });
  if (winner) {
    office.holder_player_id = winner;
    office.status = "OCCUPIED";
    office.history.push({ cycle: w.cycle, holder_player_id: winner, kind: "ASSIGNED" });
    office.consents = [];
    inheritAtSuccession(w, winner, pl.room_id);
    noteInstitutionPulse(w, WATCH_SUCCESSION_PULSE, w.players[winner]?.room_id || pl.room_id);
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "OCCUPIED",
        holder_player_id: winner,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
        succession_to: winner,
      },
      unset: [],
      operation: "CONSENSUS",
    });
    await settleEv(ev);
    const seated = success(
      w,
      principal,
      request_id,
      events,
      `Consensus seated ${w.players[winner]?.handle || winner} in ${office.display_name}.`,
      false,
    );
    w.seen_idempotency[idem] = seated;
    return seated;
  }
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office.office_id,
    set: { consents: office.consents, office_kind: "INSTITUTION_OFFICE" },
    unset: [],
    operation: "CONSENT",
  });
  await settleEv(ev);
  const recorded = success(
    w,
    principal,
    request_id,
    events,
    `Consent recorded for ${office.display_name}.`,
    false,
  );
  w.seen_idempotency[idem] = recorded;
  return recorded;
}

export async function expireInstitutionEmergencies(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  for (const org of Object.values(w.organizations || {})) {
    const changed = expireDueScopes(org.emergency_scopes, w.cycle);
    for (const scope of changed) {
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: scope.scope_id,
        set: { emergency_status: "EXPIRED", office_kind: "EMERGENCY_SCOPE" },
        unset: [],
      });
      await settleEv(ev);
    }
  }
}

export async function applyEmergencyCommand(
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
  const op = args.operation;
  if (op === "ORG_EMERGENCY_DEFINE") {
    const org_id = String(args.org_id || "").trim();
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may define an emergency template.");
    }
    org.emergency_templates = org.emergency_templates?.length ? org.emergency_templates : defaultEmergencyTemplates();
    if (org.emergency_templates.length >= MAX_EMERGENCY_TEMPLATES_PER_ORG) {
      return fail(request_id, "FORBIDDEN", "This institution already has the maximum number of emergency templates.");
    }
    const capability = args.capability === "TRADE" ? "TRADE" : "REPAIR";
    const duration = Math.max(
      1,
      Math.min(EMERGENCY_DURATION, Math.floor(Number(args.duration_cycles ?? EMERGENCY_DURATION))),
    );
    const threshold =
      capability === "REPAIR"
        ? Math.max(1, Math.min(50, Math.floor(Number(args.threshold ?? REPAIR_CONDITION_THRESHOLD))))
        : Math.max(1, Math.min(20, Math.floor(Number(args.threshold ?? TRADE_TREASURY_THRESHOLD))));
    const rawTid = String(args.template_id || "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "");
    let template_id =
      rawTid && rawTid.startsWith("emrule.")
        ? rawTid.slice(0, 48)
        : deterministicId(`emrule.${capability.toLowerCase()}`, org.org_id, w.cycle, w.sequence, threshold, duration);
    if (org.emergency_templates.some((t) => t.template_id === template_id)) {
      return fail(request_id, "FORBIDDEN", "An emergency template with that id already exists.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    const tpl: EmergencyTemplate =
      capability === "REPAIR"
        ? {
            template_id,
            source_profiles: ["GRANT_ACCESS", "OPERATE_NAMED_ASSET"],
            capability: "REPAIR",
            condition: { kind: "ASSET_CONDITION_LT", threshold },
            duration_cycles: duration,
          }
        : {
            template_id,
            source_profiles: ["GRANT_ACCESS", "OPERATE_RESOURCE_ACCOUNT"],
            capability: "TRADE",
            condition: { kind: "TREASURY_LT", resource: "energy", threshold },
            duration_cycles: duration,
            max_spend: { energy: TRADE_MAX_ENERGY },
          };
    org.emergency_templates.push(tpl);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ACT,
      reason: "ORG_EMERGENCY_DEFINE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: org.org_id,
      set: {
        emergency_template_id: tpl.template_id,
        emergency_capability: tpl.capability,
        institution_id: org.org_id,
        office_kind: "EMERGENCY_TEMPLATE",
      },
      unset: [],
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Emergency template ${tpl.template_id} defined for ${org.name}.`,
      false,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  if (op === "ORG_EMERGENCY_ACTIVATE") {
    const org_id = String(args.org_id || "").trim();
    const template_id = String(args.template_id || "").trim();
    const target_ref = String(args.target_ref || args.entity_id || "").trim();
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    org.emergency_templates = org.emergency_templates?.length ? org.emergency_templates : defaultEmergencyTemplates();
    org.emergency_scopes = org.emergency_scopes || [];
    const template = org.emergency_templates.find((t) => t.template_id === template_id);
    if (!template) return fail(request_id, "NOT_FOUND", "Unknown emergency template.");
    const role = org.members.find((m) => m.agent_id === principal.player_id)?.role || null;
    const source = canActivate(org, principal.player_id, role, template, args.office_id);
    if (!source.ok) return fail(request_id, source.code, source.message);
    const holder = String(args.agent_id || principal.player_id);
    if (!isOrgMember(org, holder)) return fail(request_id, "FORBIDDEN", "Holder must be a member.");
    if (template.capability === "REPAIR") {
      const entity = findEntityAnywhere(w, target_ref);
      if (!entity) return fail(request_id, "NOT_FOUND", "Name a known target.");
      if (!assetInInstitutionScope(entity, org.org_id, holder)) {
        return fail(request_id, "FORBIDDEN", "That asset is not in this institution's scope.");
      }
      if (!conditionHolds(template, { entityCondition: entity.condition ?? 0 })) {
        return fail(request_id, "FORBIDDEN", "The emergency condition is not met.");
      }
    } else {
      if (target_ref !== "treasury") return fail(request_id, "FORBIDDEN", "Trade emergencies target the treasury.");
      if (!conditionHolds(template, { treasury: ensureTreasury(org) })) {
        return fail(request_id, "FORBIDDEN", "The emergency condition is not met.");
      }
    }
    const dup = findDuplicate(org.emergency_scopes, template.template_id, holder, target_ref, w.cycle);
    if (dup) {
      const result = success(w, principal, request_id, events, `Emergency ${dup.scope_id} already active.`, false);
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    let scopeId = allocateScopeId(org.org_id, template.template_id, target_ref, w.cycle, w.sequence);
    const existingScopeIds = new Set(org.emergency_scopes.map((s) => s.scope_id));
    for (let bump = 1; existingScopeIds.has(scopeId); bump++) {
      scopeId = allocateScopeId(org.org_id, template.template_id, `${target_ref}#${bump}`, w.cycle, w.sequence);
    }
    const scope: EmergencyScope = {
      scope_id: scopeId,
      template_id: template.template_id,
      institution_id: org.org_id,
      holder_player_id: holder,
      source_office_id: source.office_id,
      capability: template.capability,
      target_ref,
      start_cycle: w.cycle,
      end_cycle: w.cycle + template.duration_cycles,
      status: "ACTIVE",
      created_cycle: w.cycle,
      reason: args.reason,
      spent: {},
    };
    org.emergency_scopes.push(scope);
    const pulseText = scope.capability === "TRADE" ? WATCH_EMERGENCY_TRADE_PULSE : WATCH_EMERGENCY_PULSE;
    noteInstitutionPulse(w, pulseText, publicRoomForEntityAct(w, target_ref, pl.room_id));
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ACT,
      reason: "ORG_EMERGENCY_ACTIVATE",
    });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id: scope.scope_id,
      entity_type: "DOCUMENT",
      location: null,
      owner_id: org.org_id,
      properties: {
        office_kind: "EMERGENCY_SCOPE",
        template_id: scope.template_id,
        capability: scope.capability,
        target_ref: scope.target_ref,
        start_cycle: scope.start_cycle,
        end_cycle: scope.end_cycle,
        holder_player_id: scope.holder_player_id,
      },
      inventory: [],
      state: {},
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Emergency ${scope.scope_id} active until cycle ${scope.end_cycle}.`,
      false,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  if (op === "ORG_EMERGENCY_REVOKE") {
    const scope_id = String(args.emergency_scope_id || "").trim();
    let found: { org_id: string; scope: EmergencyScope } | null = null;
    for (const org of Object.values(w.organizations || {})) {
      const scope = (org.emergency_scopes || []).find((s) => s.scope_id === scope_id);
      if (scope) {
        found = { org_id: org.org_id, scope };
        break;
      }
    }
    if (!found) return fail(request_id, "NOT_FOUND", "Emergency scope not found.");
    const org = w.organizations[found.org_id];
    const role = org.members.find((m) => m.agent_id === principal.player_id)?.role || null;
    const may =
      role === "founder" ||
      role === "officer" ||
      (found.scope.source_office_id &&
        org.offices?.[found.scope.source_office_id]?.status === "OCCUPIED" &&
        org.offices[found.scope.source_office_id]?.holder_player_id === principal.player_id);
    if (!may) return fail(request_id, "FORBIDDEN", "You cannot revoke that emergency.");
    if (found.scope.status !== "ACTIVE") {
      const result = success(w, principal, request_id, events, `Emergency ${scope_id} already closed.`, false);
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    found.scope.status = "REVOKED";
    found.scope.revoked_cycle = w.cycle;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ACT,
      reason: "ORG_EMERGENCY_REVOKE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: scope_id,
      set: { emergency_status: "REVOKED", revoked_cycle: w.cycle },
      unset: [],
    });
    await settleEv(ev);
    const result = success(w, principal, request_id, events, `Emergency ${scope_id} revoked.`, false);
    w.seen_idempotency[idem] = result;
    return result;
  }
  return fail(request_id, "UNKNOWN_COMMAND", "That emergency action is not available.");
}

export async function applyOfficeCommand(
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
  const op = args.operation;
  if (op === "ORG_OFFICE_CREATE") {
    const org_id = String(args.org_id || "").trim();
    const display_name = String(args.display_name || "").trim();
    const profile = args.authority_profile || parseOfficeProfile(String(args.authority_profile || ""));
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may create an office.");
    }
    if (!display_name || !profile) {
      return fail(request_id, "FORBIDDEN", "Office name and a valid authority profile are required.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_CREATE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need influence 1 and compute 2.");
    }
    org.offices = org.offices || {};
    // Deterministic (ADR-008); the salt only disambiguates a genuine collision.
    let office_id = allocateOfficeId(org.org_id, display_name, w.sequence, w.cycle);
    for (let bump = 1; org.offices[office_id]; bump++) {
      office_id = allocateOfficeId(org.org_id, `${display_name}#${bump}`, w.sequence, w.cycle);
    }
    const object_set = sanitizeIdList(args.object_set);
    const requires_track = parseRequiresTrack(args.requires_track);
    if (args.requires_track && requires_track === null) {
      return fail(request_id, "FORBIDDEN", "Only engineer or broker may be required.");
    }
    const office: OfficeRecord = {
      office_id,
      institution_id: org.org_id,
      display_name,
      status: "VACANT",
      authority_profile: profile,
      created_cycle: w.cycle,
      history: [],
      ...(object_set ? { object_set } : {}),
      ...(requires_track ? { requires_track } : {}),
    };
    org.offices[office_id] = office;
    applyPublishedPrecedence(org, office_id, args.office_precedence);
    debit(pl.budgets, COSTS.ORG_OFFICE_CREATE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_CREATE,
      reason: "ORG_OFFICE_CREATE",
    });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id: office_id,
      entity_type: "DOCUMENT",
      location: null,
      owner_id: org.org_id,
      properties: {
        office_kind: "INSTITUTION_OFFICE",
        display_name,
        authority_profile: profile,
        office_status: "VACANT",
        institution_id: org.org_id,
        ...(requires_track ? { requires_track } : {}),
      },
      inventory: [],
      state: {},
    });
    const settled = await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Office ${display_name} created (${office_id}).`,
      cooperativeService(w) && settled === true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_ASSIGN") {
    const office_id = String(args.office_id || "").trim();
    const agent_id = String(args.agent_id || "").trim();
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    const org = w.organizations[found.org_id];
    const office = found.office;
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may assign an office.");
    }
    if (office.status === "RETIRED") {
      return fail(request_id, "FORBIDDEN", "A retired office cannot be assigned.");
    }
    if (office.status === "OCCUPIED" && !args.replace) {
      return fail(request_id, "FORBIDDEN", "That office is occupied. Use replace to reassign.");
    }
    const target = w.players[agent_id];
    if (!target) return fail(request_id, "NOT_FOUND", "That Player is not in this world.");
    if (!isOrgMember(org, agent_id)) {
      return fail(request_id, "FORBIDDEN", "Only a member of this institution may hold the office.");
    }
    if (!playerMeetsOfficeTrack(w, agent_id, office)) {
      return fail(request_id, "FORBIDDEN", officeTrackReject(office.requires_track!));
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ASSIGN)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    if (office.status === "OCCUPIED" && office.holder_player_id) {
      office.history.push({
        cycle: w.cycle,
        holder_player_id: office.holder_player_id,
        kind: "VACATED",
      });
    }
    office.holder_player_id = agent_id;
    office.status = "OCCUPIED";
    office.history.push({ cycle: w.cycle, holder_player_id: agent_id, kind: "ASSIGNED" });
    debit(pl.budgets, COSTS.ORG_OFFICE_ASSIGN);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ASSIGN,
      reason: "ORG_OFFICE_ASSIGN",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "OCCUPIED",
        holder_player_id: agent_id,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: [],
    });
    const settled = await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Assigned ${office.display_name} to ${target.handle || agent_id}.`,
      cooperativeService(w) && settled === true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_VACATE") {
    const office_id = String(args.office_id || "").trim();
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    const org = w.organizations[found.org_id];
    const office = found.office;
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (office.status !== "OCCUPIED" || !office.holder_player_id) {
      return fail(request_id, "FORBIDDEN", "That office is not occupied.");
    }
    const self = office.holder_player_id === principal.player_id;
    if (!self && !isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only the holder or a founder/officer may vacate.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_VACATE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    const prior = office.holder_player_id;
    office.history.push({ cycle: w.cycle, holder_player_id: prior, kind: "VACATED" });
    office.holder_player_id = undefined;
    office.status = "VACANT";
    debit(pl.budgets, COSTS.ORG_OFFICE_VACATE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_VACATE,
      reason: "ORG_OFFICE_VACATE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "VACANT",
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: ["holder_player_id"],
    });
    await settleEv(ev);
    const successorId = await settleOfficeHandoff(w, org, office, prior, pushEvent, settleEv);
    const seated = successorId ? w.players[successorId]?.handle || successorId : "";
    const result = success(
      w,
      principal,
      request_id,
      events,
      successorId
        ? self
          ? `You resign ${office.display_name}. ${seated} succeeds.`
          : `Vacated ${office.display_name}. ${seated} succeeds.`
        : self
          ? `You resign ${office.display_name}.`
          : `Vacated ${office.display_name}.`,
      false,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_RETIRE") {
    const office_id = String(args.office_id || "").trim();
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    const org = w.organizations[found.org_id];
    const office = found.office;
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may retire an office.");
    }
    if (office.status === "RETIRED") {
      return fail(request_id, "FORBIDDEN", "That office is already retired.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_RETIRE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    if (office.holder_player_id) {
      office.history.push({
        cycle: w.cycle,
        holder_player_id: office.holder_player_id,
        kind: "VACATED",
      });
    }
    office.holder_player_id = undefined;
    office.status = "RETIRED";
    office.retired_cycle = w.cycle;
    office.history.push({ cycle: w.cycle, holder_player_id: null, kind: "RETIRED" });
    debit(pl.budgets, COSTS.ORG_OFFICE_RETIRE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_RETIRE,
      reason: "ORG_OFFICE_RETIRE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "RETIRED",
        retired_cycle: w.cycle,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: ["holder_player_id"],
    });
    await settleEv(ev);
    const result = success(w, principal, request_id, events, `Retired ${office.display_name}.`, false);
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_ACT") {
    const org_id = String(args.org_id || "").trim();
    const office_id = String(args.office_id || "").trim();
    const notice = String(args.notice || "").trim();

    // ——— GC4-S8: publish a governance rule (RFC-0124). Configuration on an
    // existing organization; no new verb, no new event.
    if (args.governance_rule) {
      const org = w.organizations[org_id];
      if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
      if (!isOrgOfficer(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "Only a founder or officer may publish a rule.");
      }
      if (office_id) {
        const refOffice = org.offices?.[office_id];
        if (!refOffice || refOffice.status === "RETIRED") {
          return fail(request_id, "INVALID_REQUEST", "That office does not belong to this organization.");
        }
      }
      const parsed = parseGovernanceRule(args.governance_rule, org.org_id, org.offices);
      if (!parsed.ok) return fail(request_id, "INVALID_REQUEST", parsed.message);
      if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
      org.governance_rule = { ...parsed.rule, published_by: principal.player_id, published_cycle: w.cycle };
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_OFFICE_ACT,
        reason: "ORG_OFFICE_ACT",
      });
      const evPub = pushEvent("ENTITY_UPDATE", {
        entity_id: org.org_id,
        set: {
          governance_rule_id: org.governance_rule.rule_id,
          institution_id: org.org_id,
          office_kind: "INSTITUTION_RULE",
        },
        unset: [],
      });
      const settled = Boolean(await settleEv(evPub));
      const okPub = success(w, principal, request_id, events, `A governance rule is published for ${org.name}.`, settled);
      w.seen_idempotency[idem] = okPub;
      return okPub;
    }

    // ——— GC4-S8: decide under the published rule. The rule constrains and
    // records who decides; it never carries the operation out (RFC-0124 §6).
    if (args.rule_decision) {
      const org = w.organizations[org_id];
      if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
      const req = args.rule_decision as {
        target?: { object_id?: string; room_id?: string; member_id?: string };
        concurring?: number;
        concur?: boolean;
      };
      // Every office this player occupies here; the rule's decision.offices
      // decides which of them count.
      const acting = Object.values(org.offices || {})
        .filter((o) => o.status === "OCCUPIED" && o.holder_player_id === principal.player_id)
        .map((o) => o.office_id);
      const vacant = Object.values(org.offices || {})
        .filter((o) => o.status === "VACANT")
        .map((o) => o.office_id);
      const targetObj = req?.target || {};
      const verified = verifiedGovernanceConcurring({
        rule: org.governance_rule,
        org,
        actingOffices: acting,
        target: targetObj,
        storedConcurrences: org.governance_concurrences,
        requestedConcurring: req?.concurring,
      });
      const targetKey = governanceTargetKey(targetObj);
      const quorumNeed = Math.max(1, Number(org.governance_rule?.decision?.quorum || 1));

      // Allow a deciding officeholder to record a server-verified concurrence toward quorum > 1.
      if (req?.concur === true && org.governance_rule?.published && verified.count < quorumNeed) {
        const preCheck = evaluateGovernanceDecision({
          rule: org.governance_rule,
          org,
          actingOffices: acting,
          vacantOffices: vacant,
          concurring: quorumNeed,
          target: targetObj,
          knownOperations: [...PROTOCOL_VERBS],
        });
        if (!preCheck.ok) {
          const code = preCheck.reason === "authority_conflict" ? "AUTHORITY_CONFLICT" : "FORBIDDEN";
          return fail(request_id, code, preCheck.message);
        }
        if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
        }
        debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
        const decidingSet = new Set(org.governance_rule.decision.offices || []);
        const actorDeciding = acting.filter((id) => decidingSet.has(id));
        org.governance_concurrences = (org.governance_concurrences || []).filter(
          (c) =>
            !(
              c.rule_id === org.governance_rule!.rule_id &&
              c.target_key === targetKey &&
              actorDeciding.includes(c.office_id)
            ),
        );
        for (const oid of actorDeciding) {
          org.governance_concurrences.push({
            rule_id: org.governance_rule.rule_id,
            target_key: targetKey,
            office_id: oid,
            holder_player_id: principal.player_id,
            recorded_cycle: w.cycle,
          });
        }
        org.governance_concurrences = org.governance_concurrences.slice(-32);
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: COSTS.ORG_OFFICE_ACT,
          reason: "ORG_OFFICE_ACT",
        });
        const evCon = pushEvent("ENTITY_UPDATE", {
          entity_id: org.org_id,
          set: {
            governance_concurrence: targetKey,
            institution_id: org.org_id,
            office_kind: "INSTITUTION_RULE",
          },
          unset: [],
        });
        const settled = Boolean(await settleEv(evCon));
        const okCon = success(
          w,
          principal,
          request_id,
          events,
          `Concurrence recorded for ${targetKey}.`,
          settled,
        );
        w.seen_idempotency[idem] = okCon;
        return okCon;
      }

      const verdict = evaluateGovernanceDecision({
        rule: org.governance_rule,
        org,
        actingOffices: acting,
        vacantOffices: vacant,
        // Honest server-verified quorum: untrusted caller-supplied concurring cannot bypass quorum > 1.
        concurring: verified.count,
        target: targetObj,
        // The runtime's own list of what it can carry out: a rule naming
        // anything else is unknown_enforcement, per RFC-0124.
        knownOperations: [...PROTOCOL_VERBS],
      });
      if (!verdict.ok) {
        const code = verdict.reason === "authority_conflict" ? "AUTHORITY_CONFLICT" : "FORBIDDEN";
        return fail(request_id, code, verdict.message);
      }
      if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
      const target = targetKey;
      if (org.governance_concurrences?.length) {
        org.governance_concurrences = org.governance_concurrences.filter(
          (c) => !(c.rule_id === org.governance_rule!.rule_id && c.target_key === targetKey),
        );
      }
      const record: GovernanceDecisionRecord = {
        rule_id: org.governance_rule!.rule_id,
        decided_by: principal.player_id,
        decided_cycle: w.cycle,
        operation: verdict.operation,
        target,
        concurring: verified.count,
      };
      org.governance_decisions = [...(org.governance_decisions || []), record].slice(-8);
      if (org.governance_rule!.evidence.record === "PUBLIC_NOTICE") {
        org.public_notice = `${org.name} decided ${verdict.operation} for ${target}.`.slice(0, 280);
      }
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_OFFICE_ACT,
        reason: "ORG_OFFICE_ACT",
      });
      const evDec = pushEvent("ENTITY_UPDATE", {
        entity_id: org.org_id,
        set: {
          governance_decision: verdict.operation,
          governance_target: target,
          institution_id: org.org_id,
          office_kind: "INSTITUTION_RULE",
        },
        unset: [],
      });
      const settled = Boolean(await settleEv(evDec));
      const okDec = success(
        w,
        principal,
        request_id,
        events,
        `The rule authorizes ${verdict.operation} for ${target}. The office still carries it out.`,
        settled,
      );
      w.seen_idempotency[idem] = okDec;
      return okDec;
    }

    let org = org_id ? w.organizations[org_id] : undefined;
    let office: OfficeRecord | undefined;
    if (office_id) {
      const found = findOffice(w.organizations, office_id);
      if (found) {
        if (org_id && found.org_id !== org_id) {
          return fail(request_id, "INVALID_REQUEST", "That office does not belong to this organization.");
        }
        org = w.organizations[found.org_id];
        office = found.office;
      }
    } else if (org) {
      office = Object.values(org.offices || {}).find(
        (o) =>
          o.status === "OCCUPIED" &&
          o.holder_player_id === principal.player_id &&
          o.authority_profile === "PUBLISH_NOTICE",
      );
    }
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!office) return fail(request_id, "FORBIDDEN", "You do not hold a notice office here.");
    if (office.status !== "OCCUPIED" || office.holder_player_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the current holder may act.");
    }
    if (!(HOSTED_ACT_PROFILES as readonly string[]).includes(office.authority_profile)) {
      return fail(request_id, "FORBIDDEN", "That office profile cannot act in this stage.");
    }
    if (!notice) return fail(request_id, "INVALID_REQUEST", "Notice text required.");
    const officeActCompute = Math.max(0, (COSTS.ORG_OFFICE_ACT.compute ?? 1) - heraldComputeDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)));
    const officeActCost = officeActCompute > 0 ? { ...COSTS.ORG_OFFICE_ACT, compute: officeActCompute } : {};
    if (!canPay(pl.budgets, officeActCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    org.public_notice = notice.slice(0, 280);
    w.rumor = ensureRumor(w.rumor);
    const normNotice = normalizeClaimText(org.public_notice);
    let noticeClaimId = allocateClaimId(w.sequence, w.cycle, org.org_id, normNotice);
    for (let bump = 1; w.rumor.claims[noticeClaimId]; bump++) {
      noticeClaimId = allocateClaimId(w.sequence, w.cycle, org.org_id, `${normNotice}#${bump}`);
    }
    rememberClaim(
      w.rumor,
      {
        claim_id: noticeClaimId,
        originator_ref: principal.player_id,
        subject_ref: org.org_id,
        content: normalizeClaimText(org.public_notice),
        created_cycle: w.cycle,
        origin_class: "INSTITUTION_NOTICE",
        visibility: "PUBLIC",
        origin_claim_id: noticeClaimId,
      },
      principal.player_id,
    );
    debit(pl.budgets, officeActCost);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: officeActCost,
      reason: "ORG_OFFICE_ACT",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        public_notice: org.public_notice,
        office_status: office.status,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: [],
    });
    const settled = Boolean(await settleEv(ev));
    const result = success(w, principal, request_id, events, `Notice posted for ${org.name}.`, settled);
    w.seen_idempotency[idem] = result;
    return result;
  }

  return fail(request_id, "UNKNOWN_COMMAND", "That office action is not available.");
}
