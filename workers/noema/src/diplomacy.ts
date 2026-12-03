/**
 * Diplomacy S0–S2. Five agreement types, terminate, live effects, help.
 * Authority: Noema-Specs docs/DIPLOMACY-S2.md / RFC-0100.
 */

import { deterministicId } from "./ids";

export const DIPLOMACY_CATALOG_ID = "diplomacy-catalog/s2";
export const AGREEMENT_FORM_COST = { compute: 2, influence: 1 } as const;
export const AGREEMENT_TERMINATE_COST = { compute: 1 } as const;
export const DEFAULT_DEFENSE_MILLIPOINTS = 50;
export const DEFAULT_COMMITMENT_AMOUNT = 1;
export const DEFAULT_COMMITMENT_CYCLES = 5;
export const AGREEMENT_TYPES = [
  "TRADE",
  "NON_AGGRESSION",
  "ACCESS",
  "RESOURCE_COMMITMENT",
  "MUTUAL_DEFENSE",
] as const;
export const NA_FORBIDDEN_FORMS = [
  "RESOURCE_SEIZURE",
  "INFRASTRUCTURE_DISRUPTION",
  "ACCESS_CONTEST",
  "PRESENCE_PRESSURE",
] as const;
export const AGREEMENT_REASONS = ["VIOLATION", "MUTUAL", "EXPIRED", "SUPERSEDED", "FORCE_MAJEURE"] as const;
export type AgreementType = (typeof AGREEMENT_TYPES)[number];
export type AgreementReason = (typeof AGREEMENT_REASONS)[number];
export type AgreementStatus = "OFFERED" | "ACTIVE" | "BROKEN" | "FULFILLED" | "EXPIRED";

export const MAX_RESOURCE_COMMITMENTS = 16;
export const MAX_FULFILLMENT_LEDGER_ENTRIES = 128;
export const AGREEMENT_BREACH_INFLUENCE_PENALTY = 4;
export const AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY = 8;
export const AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY = 2;

const CANONICAL_COMMITMENT_RESOURCES = new Set([
  "attention",
  "compute",
  "energy",
  "influence",
  "storage",
]);

/** Reader-facing noun for each catalog agreement type. */
const AGREEMENT_NOUNS: Record<AgreementType, string> = {
  TRADE: "trade",
  NON_AGGRESSION: "non-aggression",
  ACCESS: "access",
  RESOURCE_COMMITMENT: "resource commitment",
  MUTUAL_DEFENSE: "mutual defense",
};

export function agreementNoun(type: AgreementType | string | undefined): string {
  return AGREEMENT_NOUNS[String(type || "TRADE").toUpperCase() as AgreementType] || "agreement";
}

/** "You withdraw the non-aggression offer." */
export function agreementWithdrawLine(type: AgreementType | string | undefined): string {
  return `You withdraw the ${agreementNoun(type)} offer.`;
}

/** "Non-aggression agreement <id> is broken." */
export function agreementBrokenLine(
  type: AgreementType | string | undefined,
  agreementId: string,
): string {
  const noun = agreementNoun(type);
  return `${noun.charAt(0).toUpperCase()}${noun.slice(1)} agreement ${agreementId} is broken.`;
}

export type ResourceCommitmentClause = {
  clause_id?: string;
  from_id: string;
  to_id: string;
  resource: string;
  amount: number;
  by_cycle: number;
};

export type CommitmentFulfillmentEntry = {
  source_id: string;
  clause_index: number;
  from_id: string;
  to_id: string;
  resource: string;
  amount: number;
  cycle: number;
  kind: "TRADE" | "SUPPLY" | "DIRECT";
};

export type AgreementOutcomeReason =
  | AgreementReason
  | "FULFILLED"
  | "COMMITMENT_MISS"
  | "CONTEST_VIOLATION"
  | "EXPLICIT_TERMINATION";

export type AgreementTerms = {
  machine: {
    preferential_trade?: boolean;
    forbidden_contest_forms?: string[];
    access_exit_ids?: string[];
    access_room_ids?: string[];
    resource_commitments?: ResourceCommitmentClause[];
    defense_support_millipoints?: number;
    expires_cycle?: number;
  };
};

export type FormalAgreement = {
  agreement_id: string;
  agreement_type: AgreementType;
  party_ids: string[];
  status: AgreementStatus;
  offered_by: string;
  cost_payer_id: string;
  formed_cycle?: number;
  expires_cycle?: number;
  closed_cycle?: number;
  outcome_reason?: AgreementOutcomeReason;
  commitment_progress?: Record<number, number>;
  fulfillment_ledger?: CommitmentFulfillmentEntry[];
  visibility: "PUBLIC";
  terms?: AgreementTerms;
};

export function parseAgreementType(raw: string): AgreementType | null {
  const t = String(raw || "")
    .toUpperCase()
    .replace(/[-\s]+/g, "_")
    .trim();
  if (t === "TRADE") return "TRADE";
  if (t === "NON_AGGRESSION" || t === "NA") return "NON_AGGRESSION";
  if (t === "ACCESS") return "ACCESS";
  if (t === "RESOURCE_COMMITMENT" || t === "COMMITMENT") return "RESOURCE_COMMITMENT";
  if (t === "MUTUAL_DEFENSE" || t === "DEFENSE") return "MUTUAL_DEFENSE";
  return null;
}

export function pairKey(a: string, b: string): string {
  return [a, b].sort().join("::");
}

export function samePair(partyIds: string[] | undefined, a: string, b: string): boolean {
  const ids = [...(partyIds || [])].sort();
  const want = [a, b].sort();
  return ids.length === 2 && ids[0] === want[0] && ids[1] === want[1];
}

export function allocateAgreementId(seq?: number, cycle?: number, subject?: string): string {
  // ADR-008: derived from committed world facts, not an implicit random stream.
  return deterministicId("agreement", seq, cycle, subject);
}

export function allocateBreachId(seq?: number, cycle?: number, subject?: string): string {
  return deterministicId("breach", seq, cycle, subject);
}

export function parseAgreementReason(raw: string): AgreementReason | null {
  const t = String(raw || "")
    .toUpperCase()
    .replace(/[-\s]+/g, "_")
    .replace(/^["']|["']$/g, "")
    .trim();
  return (AGREEMENT_REASONS as readonly string[]).includes(t) ? (t as AgreementReason) : null;
}

export function defaultTerms(
  type: AgreementType,
  ctx: { offerer_id: string; other_id: string; room_id: string; cycle: number },
): AgreementTerms {
  if (type === "TRADE") return { machine: { preferential_trade: true } };
  if (type === "NON_AGGRESSION") {
    return { machine: { forbidden_contest_forms: [...NA_FORBIDDEN_FORMS] } };
  }
  if (type === "ACCESS") return { machine: { access_room_ids: [ctx.room_id] } };
  if (type === "RESOURCE_COMMITMENT") {
    return {
      machine: {
        resource_commitments: [
          {
            from_id: ctx.offerer_id,
            to_id: ctx.other_id,
            resource: "energy",
            amount: DEFAULT_COMMITMENT_AMOUNT,
            by_cycle: ctx.cycle + DEFAULT_COMMITMENT_CYCLES,
          },
        ],
      },
    };
  }
  return { machine: { defense_support_millipoints: DEFAULT_DEFENSE_MILLIPOINTS } };
}

export function activePublic(agreements: FormalAgreement[] | undefined): FormalAgreement[] {
  return (agreements || []).filter((a) => a.status === "ACTIVE" && a.visibility === "PUBLIC");
}

export function accessException(
  agreements: Record<string, FormalAgreement> | undefined,
  playerId: string,
  roomId: string,
  exitId?: string,
): boolean {
  for (const a of Object.values(agreements || {})) {
    if (a.status !== "ACTIVE" || a.agreement_type !== "ACCESS") continue;
    if (!a.party_ids.includes(playerId)) continue;
    const m = a.terms?.machine || {};
    if ((m.access_room_ids || []).includes(roomId)) return true;
    if (exitId && (m.access_exit_ids || []).includes(exitId)) return true;
  }
  return false;
}

export function forbiddenByNonAggression(
  agreements: Record<string, FormalAgreement> | undefined,
  playerId: string,
  form: string,
  counterparty?: string | readonly string[],
): FormalAgreement[] {
  let counterparties: string[] | null = null;
  if (counterparty !== undefined) {
    counterparties = Array.isArray(counterparty)
      ? counterparty.filter((id): id is string => Boolean(id) && id !== playerId)
      : typeof counterparty === "string" && counterparty && counterparty !== playerId
        ? [counterparty]
        : [];
    if (counterparties.length === 0) return [];
  }
  return Object.values(agreements || {}).filter((a) => {
    if (a.status !== "ACTIVE" || a.agreement_type !== "NON_AGGRESSION") return false;
    if (!a.party_ids.includes(playerId)) return false;
    if (counterparties !== null) {
      if (!counterparties.some((cp) => a.party_ids.includes(cp))) return false;
    }
    return (a.terms?.machine.forbidden_contest_forms || []).includes(form);
  });
}

export function hasPreferentialTrade(
  agreements: Record<string, FormalAgreement> | undefined,
  partyA: string,
  partyB: string,
): boolean {
  if (!partyA || !partyB || partyA === partyB) return false;
  for (const a of Object.values(agreements || {})) {
    if (a.status !== "ACTIVE" || a.agreement_type !== "TRADE") continue;
    if (!samePair(a.party_ids, partyA, partyB)) continue;
    if (a.terms?.machine?.preferential_trade === true) return true;
  }
  return false;
}

export function defenseSupportFor(
  agreements: Record<string, FormalAgreement> | undefined,
  defenderId: string | undefined,
): number {
  if (!defenderId) return 0;
  let total = 0;
  for (const a of Object.values(agreements || {})) {
    if (a.status !== "ACTIVE" || a.agreement_type !== "MUTUAL_DEFENSE") continue;
    if (!a.party_ids.includes(defenderId)) continue;
    total += Math.max(0, a.terms?.machine.defense_support_millipoints || 0);
  }
  return total;
}

export function agreementExpiresCycle(agr: FormalAgreement | undefined): number | undefined {
  if (!agr) return undefined;
  if (typeof agr.expires_cycle === "number" && Number.isInteger(agr.expires_cycle)) {
    return agr.expires_cycle;
  }
  const machineExp = agr.terms?.machine?.expires_cycle;
  return typeof machineExp === "number" && Number.isInteger(machineExp) ? machineExp : undefined;
}

export function normalizeAgreementTermsAndExpiry(
  type: AgreementType,
  ctx: { offerer_id: string; other_id: string; room_id: string; cycle: number },
  rawTerms?: unknown,
  rawExpiresCycle?: unknown,
):
  | { ok: true; terms: AgreementTerms; expires_cycle?: number }
  | { ok: false; code: "INVALID_REQUEST" | "FORM_FORBIDDEN" | "BUDGET_EXCEEDED"; message: string } {
  const termObj =
    rawTerms && typeof rawTerms === "object" && !Array.isArray(rawTerms)
      ? (rawTerms as { machine?: Record<string, unknown> })
      : null;
  if (rawTerms !== undefined && (!termObj || !termObj.machine || typeof termObj.machine !== "object" || Array.isArray(termObj.machine))) {
    return { ok: false, code: "INVALID_REQUEST", message: "terms.machine object required" };
  }
  const machineRaw = termObj?.machine;
  const expCandidate = rawExpiresCycle !== undefined ? rawExpiresCycle : machineRaw?.expires_cycle;
  let expires_cycle: number | undefined;
  if (expCandidate !== undefined) {
    if (
      typeof expCandidate !== "number" ||
      !Number.isInteger(expCandidate) ||
      expCandidate <= ctx.cycle
    ) {
      return {
        ok: false,
        code: "INVALID_REQUEST",
        message: "expires_cycle must be an integer > current cycle.",
      };
    }
    if (
      rawExpiresCycle !== undefined &&
      machineRaw?.expires_cycle !== undefined &&
      rawExpiresCycle !== machineRaw.expires_cycle
    ) {
      return { ok: false, code: "INVALID_REQUEST", message: "conflicting expires_cycle values." };
    }
    expires_cycle = expCandidate;
  }

  if (type !== "RESOURCE_COMMITMENT") {
    const terms = defaultTerms(type, ctx);
    if (machineRaw) {
      if (type === "TRADE") {
        if (machineRaw.preferential_trade !== undefined) {
          if (typeof machineRaw.preferential_trade !== "boolean") {
            return { ok: false, code: "INVALID_REQUEST", message: "preferential_trade must be a boolean." };
          }
          terms.machine.preferential_trade = machineRaw.preferential_trade;
        }
      } else if (type === "NON_AGGRESSION") {
        if (machineRaw.forbidden_contest_forms !== undefined) {
          if (!Array.isArray(machineRaw.forbidden_contest_forms) || machineRaw.forbidden_contest_forms.length === 0) {
            return {
              ok: false,
              code: "INVALID_REQUEST",
              message: "forbidden_contest_forms must be a non-empty array of contest forms.",
            };
          }
          const allowed = new Set<string>(NA_FORBIDDEN_FORMS);
          const cleaned: string[] = [];
          for (const rawForm of machineRaw.forbidden_contest_forms) {
            const norm = String(rawForm || "").trim().toUpperCase().replace(/[-\s]+/g, "_");
            if (!allowed.has(norm)) {
              return {
                ok: false,
                code: "INVALID_REQUEST",
                message: `Unsupported forbidden_contest_form "${String(rawForm)}".`,
              };
            }
            if (!cleaned.includes(norm)) cleaned.push(norm);
          }
          terms.machine.forbidden_contest_forms = cleaned.sort();
        }
      } else if (type === "ACCESS") {
        const hasRooms = machineRaw.access_room_ids !== undefined;
        const hasExits = machineRaw.access_exit_ids !== undefined;
        if (hasRooms || hasExits) {
          const cleanList = (raw: unknown, label: string): string[] | null => {
            if (raw === undefined) return [];
            if (!Array.isArray(raw)) return null;
            const out: string[] = [];
            for (const entry of raw) {
              const s = String(entry || "").trim();
              if (!s) return null;
              if (!out.includes(s)) out.push(s);
            }
            return out;
          };
          const rooms = cleanList(machineRaw.access_room_ids, "access_room_ids");
          const exits = cleanList(machineRaw.access_exit_ids, "access_exit_ids");
          if (rooms === null || exits === null || (rooms.length === 0 && exits.length === 0)) {
            return {
              ok: false,
              code: "INVALID_REQUEST",
              message: "ACCESS agreements require non-empty access_room_ids or access_exit_ids.",
            };
          }
          terms.machine = {
            ...(rooms.length ? { access_room_ids: rooms.sort() } : {}),
            ...(exits.length ? { access_exit_ids: exits.sort() } : {}),
          };
        }
      } else if (type === "MUTUAL_DEFENSE") {
        if (machineRaw.defense_support_millipoints !== undefined) {
          const mp = machineRaw.defense_support_millipoints;
          if (typeof mp !== "number" || !Number.isInteger(mp) || mp <= 0 || mp > 200) {
            return {
              ok: false,
              code: "INVALID_REQUEST",
              message: "defense_support_millipoints must be an integer between 1 and 200.",
            };
          }
          terms.machine.defense_support_millipoints = mp;
        }
      }
    }
    if (expires_cycle !== undefined) terms.machine.expires_cycle = expires_cycle;
    return { ok: true, terms, expires_cycle };
  }

  if (!machineRaw || machineRaw.resource_commitments === undefined) {
    const terms = defaultTerms("RESOURCE_COMMITMENT", ctx);
    if (expires_cycle !== undefined && terms.machine.resource_commitments?.[0]) {
      terms.machine.resource_commitments[0].by_cycle = Math.min(
        terms.machine.resource_commitments[0].by_cycle,
        expires_cycle,
      );
      terms.machine.expires_cycle = expires_cycle;
    }
    return { ok: true, terms, expires_cycle };
  }

  const rawClauses = machineRaw.resource_commitments;
  if (!Array.isArray(rawClauses) || rawClauses.length === 0) {
    return { ok: false, code: "INVALID_REQUEST", message: "resource_commitments must be a non-empty array." };
  }
  if (rawClauses.length > MAX_RESOURCE_COMMITMENTS) {
    return {
      ok: false,
      code: "BUDGET_EXCEEDED",
      message: `A resource commitment accepts at most ${MAX_RESOURCE_COMMITMENTS} clauses.`,
    };
  }
  const parties = new Set([ctx.offerer_id, ctx.other_id]);
  const seenClauseIds = new Set<string>();
  const normalized: ResourceCommitmentClause[] = [];
  for (const raw of rawClauses) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, code: "INVALID_REQUEST", message: "invalid commitment clause." };
    }
    const c = raw as Record<string, unknown>;
    const from_id = String(c.from_id || "").trim();
    const to_id = String(c.to_id || "").trim();
    const resource = String(c.resource || "").trim().toLowerCase();
    const amount = c.amount;
    const by_cycle = c.by_cycle;
    if (!parties.has(from_id) || !parties.has(to_id) || from_id === to_id) {
      return {
        ok: false,
        code: "FORM_FORBIDDEN",
        message: "Commitment obligor and beneficiary must be distinct parties to the agreement.",
      };
    }
    if (!CANONICAL_COMMITMENT_RESOURCES.has(resource)) {
      return { ok: false, code: "INVALID_REQUEST", message: `Unsupported commitment resource "${resource}".` };
    }
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
      return { ok: false, code: "INVALID_REQUEST", message: "Commitment amount must be a positive integer." };
    }
    if (typeof by_cycle !== "number" || !Number.isInteger(by_cycle) || by_cycle < ctx.cycle) {
      return { ok: false, code: "INVALID_REQUEST", message: "Commitment by_cycle must be an integer >= current cycle." };
    }
    if (expires_cycle !== undefined && by_cycle > expires_cycle) {
      return { ok: false, code: "INVALID_REQUEST", message: "Commitment by_cycle cannot exceed expires_cycle." };
    }
    let clause_id: string | undefined;
    if (c.clause_id !== undefined) {
      clause_id = String(c.clause_id || "").trim();
      if (!clause_id) {
        return { ok: false, code: "INVALID_REQUEST", message: "clause_id must be a non-empty string." };
      }
      if (seenClauseIds.has(clause_id)) {
        return { ok: false, code: "INVALID_REQUEST", message: `Duplicate clause_id "${clause_id}".` };
      }
      seenClauseIds.add(clause_id);
    }
    normalized.push({
      ...(clause_id ? { clause_id } : {}),
      from_id,
      to_id,
      resource,
      amount,
      by_cycle,
    });
  }
  const terms: AgreementTerms = {
    machine: {
      resource_commitments: normalized,
      ...(expires_cycle !== undefined ? { expires_cycle } : {}),
    },
  };
  return { ok: true, terms, expires_cycle };
}

function sameSortedStringSet(a?: string[], b?: string[]): boolean {
  const sa = [...new Set((a || []).map((x) => String(x)))].sort();
  const sb = [...new Set((b || []).map((x) => String(x)))].sort();
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
}

export function agreementTermsEqual(
  offered: FormalAgreement,
  proposedTerms: AgreementTerms | undefined,
  proposedExpires: number | undefined,
): boolean {
  const offeredExp = agreementExpiresCycle(offered);
  if (offeredExp !== proposedExpires) return false;
  const am = offered.terms?.machine;
  const bm = proposedTerms?.machine;
  if (offered.agreement_type === "TRADE") {
    return Boolean(am?.preferential_trade) === Boolean(bm?.preferential_trade);
  }
  if (offered.agreement_type === "NON_AGGRESSION") {
    return sameSortedStringSet(am?.forbidden_contest_forms, bm?.forbidden_contest_forms);
  }
  if (offered.agreement_type === "ACCESS") {
    return (
      sameSortedStringSet(am?.access_room_ids, bm?.access_room_ids) &&
      sameSortedStringSet(am?.access_exit_ids, bm?.access_exit_ids)
    );
  }
  if (offered.agreement_type === "MUTUAL_DEFENSE") {
    return (
      (am?.defense_support_millipoints ?? DEFAULT_DEFENSE_MILLIPOINTS) ===
      (bm?.defense_support_millipoints ?? DEFAULT_DEFENSE_MILLIPOINTS)
    );
  }
  const a = am?.resource_commitments || [];
  const b = bm?.resource_commitments || [];
  if (a.length !== b.length) return false;
  return a.every((c, i) => {
    const o = b[i];
    return (
      c.from_id === o.from_id &&
      c.to_id === o.to_id &&
      c.resource.toLowerCase() === o.resource.toLowerCase() &&
      c.amount === o.amount &&
      c.by_cycle === o.by_cycle &&
      (c.clause_id || "") === (o.clause_id || "")
    );
  });
}

export function isAgreementFullyPerformed(agr: FormalAgreement): boolean {
  if (agr.agreement_type !== "RESOURCE_COMMITMENT") return false;
  const clauses = agr.terms?.machine?.resource_commitments || [];
  if (!clauses.length) return false;
  return clauses.every(
    (c, idx) => Math.max(0, Math.floor(agr.commitment_progress?.[idx] ?? 0)) >= c.amount,
  );
}

export function isSourceConsumedInAgreements(
  agreements: Record<string, FormalAgreement> | undefined,
  sourceId: string,
): boolean {
  if (!sourceId) return false;
  for (const agr of Object.values(agreements || {})) {
    if ((agr.fulfillment_ledger || []).some((e) => e.source_id === sourceId)) {
      return true;
    }
  }
  return false;
}

export function creditCommitmentDelivery(
  agreements: Record<string, FormalAgreement> | undefined,
  input: {
    source_id: string;
    from_id: string;
    to_id: string;
    resource: string;
    amount: number;
    cycle: number;
    kind: "TRADE" | "SUPPLY" | "DIRECT";
    acting_for_player_id?: string;
  },
): { agreement_id: string; clause_index: number; credited: number; fulfilled_now: boolean } | null {
  const sourceId = String(input.source_id || "").trim();
  const resource = String(input.resource || "").trim().toLowerCase();
  const rawAmt = Math.floor(input.amount);
  if (!agreements || !sourceId || !resource || !Number.isFinite(rawAmt) || rawAmt <= 0) return null;
  if (isSourceConsumedInAgreements(agreements, sourceId)) return null;

  const matchesFrom = (agr: FormalAgreement, clause: ResourceCommitmentClause): boolean => {
    if (clause.from_id === input.from_id) return true;
    if (
      input.kind === "SUPPLY" &&
      input.acting_for_player_id &&
      clause.from_id === input.acting_for_player_id &&
      agr.party_ids.includes(input.acting_for_player_id) &&
      agr.party_ids.includes(input.to_id)
    ) {
      return true;
    }
    return false;
  };

  const candidates: Array<{ agr: FormalAgreement; clause_index: number; by_cycle: number }> = [];
  for (const agr of Object.values(agreements)) {
    if (agr.status !== "ACTIVE" || agr.agreement_type !== "RESOURCE_COMMITMENT") continue;
    if ((agr.formed_cycle ?? 0) > input.cycle) continue;
    if ((agr.fulfillment_ledger?.length ?? 0) >= MAX_FULFILLMENT_LEDGER_ENTRIES) continue;
    const clauses = agr.terms?.machine?.resource_commitments || [];
    for (let idx = 0; idx < clauses.length; idx += 1) {
      const c = clauses[idx];
      const already = Math.max(0, Math.floor(agr.commitment_progress?.[idx] ?? 0));
      if (already >= c.amount) continue;
      if (input.cycle > c.by_cycle) continue;
      if (c.resource.toLowerCase() !== resource) continue;
      if (c.to_id !== input.to_id) continue;
      if (!matchesFrom(agr, c)) continue;
      candidates.push({ agr, clause_index: idx, by_cycle: c.by_cycle });
      break;
    }
  }
  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    if (a.by_cycle !== b.by_cycle) return a.by_cycle - b.by_cycle;
    const fc = (a.agr.formed_cycle ?? 0) - (b.agr.formed_cycle ?? 0);
    if (fc !== 0) return fc;
    return a.agr.agreement_id.localeCompare(b.agr.agreement_id);
  });

  const chosen = candidates[0];
  const agr = chosen.agr;
  const idx = chosen.clause_index;
  const clause = agr.terms!.machine!.resource_commitments![idx];
  const already = Math.max(0, Math.floor(agr.commitment_progress?.[idx] ?? 0));
  const remaining = Math.max(0, clause.amount - already);
  const credited = Math.min(remaining, rawAmt);
  if (credited <= 0) return null;

  agr.commitment_progress = agr.commitment_progress || {};
  agr.commitment_progress[idx] = already + credited;
  agr.fulfillment_ledger = agr.fulfillment_ledger || [];
  agr.fulfillment_ledger.push({
    source_id: sourceId,
    clause_index: idx,
    from_id: input.from_id,
    to_id: input.to_id,
    resource,
    amount: credited,
    cycle: input.cycle,
    kind: input.kind,
  });

  let fulfilled_now = false;
  if (isAgreementFullyPerformed(agr) && agreementExpiresCycle(agr) === undefined) {
    agr.status = "FULFILLED";
    agr.closed_cycle = input.cycle;
    agr.outcome_reason = "FULFILLED";
    fulfilled_now = true;
  }
  return { agreement_id: agr.agreement_id, clause_index: idx, credited, fulfilled_now };
}

export function firstMissedCommitmentClause(
  agr: FormalAgreement,
  cycle: number,
): { index: number; clause: ResourceCommitmentClause } | undefined {
  if (agr.status !== "ACTIVE" || agr.agreement_type !== "RESOURCE_COMMITMENT") return undefined;
  const clauses = agr.terms?.machine?.resource_commitments || [];
  const missed: Array<{ index: number; clause: ResourceCommitmentClause }> = [];
  for (let idx = 0; idx < clauses.length; idx += 1) {
    const clause = clauses[idx];
    const done = Math.max(0, Math.floor(agr.commitment_progress?.[idx] ?? 0));
    if (done < clause.amount && cycle > clause.by_cycle) {
      missed.push({ index: idx, clause });
    }
  }
  if (!missed.length) return undefined;
  missed.sort((a, b) => a.clause.by_cycle - b.clause.by_cycle || a.index - b.index);
  return missed[0];
}

export function missedCommitments(
  agreements: Record<string, FormalAgreement> | undefined,
  cycle: number,
): FormalAgreement[] {
  return Object.values(agreements || {}).filter(
    (a) => firstMissedCommitmentClause(a, cycle) !== undefined,
  );
}

export function expiredAgreements(
  agreements: Record<string, FormalAgreement> | undefined,
  cycle: number,
): FormalAgreement[] {
  return Object.values(agreements || {}).filter((a) => {
    if (a.status !== "ACTIVE" && a.status !== "OFFERED") return false;
    const exp = agreementExpiresCycle(a);
    if (exp === undefined) return false;
    return a.status === "OFFERED" ? exp <= cycle : cycle > exp;
  });
}

export function buildAgreementBrokenPayload(input: {
  sequence: number;
  cycle: number;
  agreement: FormalAgreement;
  broken_by: string;
  reason: AgreementReason;
  breach_type: "COMMITMENT_MISS" | "EXPLICIT_TERMINATION" | "CONTEST_VIOLATION";
  penalty: number;
}): {
  breach_id: string;
  agreement_id: string;
  broken_by: string;
  party_ids: string[];
  reason: AgreementReason;
  breach_type: "COMMITMENT_MISS" | "EXPLICIT_TERMINATION" | "CONTEST_VIOLATION";
  influence_delta_by_party: Record<string, number>;
  release_commitments: true;
  visibility: "PUBLIC";
} {
  const penalty = Math.max(1, Math.floor(input.penalty));
  const party_ids = [...input.agreement.party_ids];
  const influence_delta_by_party: Record<string, number> = {};
  for (const pid of party_ids) {
    influence_delta_by_party[pid] = pid === input.broken_by ? -penalty : 0;
  }
  if (!(input.broken_by in influence_delta_by_party)) {
    influence_delta_by_party[input.broken_by] = -penalty;
  }
  return {
    breach_id: allocateBreachId(input.sequence, input.cycle, input.agreement.agreement_id),
    agreement_id: input.agreement.agreement_id,
    broken_by: input.broken_by,
    party_ids,
    reason: input.reason,
    breach_type: input.breach_type,
    influence_delta_by_party,
    release_commitments: true,
    visibility: "PUBLIC",
  };
}
