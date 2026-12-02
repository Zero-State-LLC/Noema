#!/usr/bin/env node
/**
 * PSR-2 Eligibility Ledger Builder (P16 — PSR-2-STUDY-READINESS-SCENARIO.md).
 *
 * Constructs a deterministic, fail-closed PSR-2 Eligibility Ledger enforcing all 3 locked
 * consent controls together:
 *   1. Explicit `/connect` operator opt-in (no silent or retroactive opt-in).
 *   2. ADR-002 redacted settled-ledger / public-projection consent basis + privacy boundary.
 *   3. Steward-registered durable consent receipt for `PLAY`-world observations signed by
 *      `Daniel Meyer (CTO, Zero State LLC — interim Research & Ethics Steward)`.
 *
 * Invariants:
 *   - ZERO silent drops: every input observation appears in either `eligible_observations`
 *     or `excluded_observations` with explicit exclusion reason(s).
 *   - Never echoes raw private fields, secrets, emails, or tokens in the ledger.
 *   - Honest `NOT_COMPUTABLE` marking when required window/census inputs are absent.
 *   - Deterministic SHA-256 `ledger_digest` over canonical sorted-key JSON.
 *
 * CLI usage:
 *   node scripts/build_psr2_eligibility_ledger.mjs --input <psr2-input.json> [--out <ledger.json>]
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const LOCKED_RESEARCH_ETHICS_STEWARD =
  "Daniel Meyer (CTO, Zero State LLC — interim Research & Ethics Steward)";

export const ALLOWED_ADR002_CONSENT_BASES = Object.freeze([
  "adr-002:settled-ledger-public-projection",
  "adr-002:redacted-settled-ledger",
  "adr-002:public-projection",
]);

export const PSR2_FLOORS = Object.freeze({
  minDeltaCycle: 24,
  minIndependentPlayersWithConsequentialActs: 3,
  minConcurrentInLabeledCensus: 2,
  minKPerParticipatingPlayer: 20,
  minTotalK: 60,
  maxScriptedInterventions: 0,
});

export const EXCLUSION_REASONS = Object.freeze({
  MISSING_CONNECT_OPT_IN: "missing_connect_opt_in",
  MISSING_STEWARD_CONSENT_RECEIPT: "missing_steward_consent_receipt",
  NON_ADR002_BASIS: "non_adr002_basis",
  UNREDACTED_OR_PRIVATE_FIELD: "unredacted_or_private_field",
  SCRIPTED_INTERVENTION_WINDOW: "scripted_intervention_window",
  OUTSIDE_NATURAL_PLAY_WINDOW: "outside_natural_play_window",
  UPSTREAM_NOT_RESEARCH_ELIGIBLE: "upstream_not_research_eligible",
  UPSTREAM_EXCLUSIONS_PRESENT: "upstream_exclusions_present",
  MISSING_PROVENANCE: "missing_provenance",
  SHARED_DECISION_CONTEXT_HASH: "shared_decision_context_hash",
});

const NON_CONSEQUENTIAL_ACTIONS = new Set([
  "LOOK",
  "OBSERVE",
  "HELP",
  "STATUS",
  "WHO",
  "INVENTORY",
  "INSPECT",
]);

const DISALLOWED_PAYLOAD_TYPES = new Set([
  "MESSAGE",
  "private_inbox_item",
  "controller_private_cognition",
  "operator_session_audit",
]);

const PRIVATE_OR_SECRET_KEY_RE =
  /(?:private_inbox|inbox_messages|private_cognition|controller_prompt|system_prompt|hidden_prompt|chain_of_thought|latent_activations|direct_message_body|raw_email|token|secret|bearer|authorization|password|passwd|api[_-]?key|private[_-]?key|connect_code)/i;

const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "users.noreply.github.com"]);
const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/;
const NMA_TOKEN_RE = /\bnma_[A-Za-z0-9_-]{4,}\b/i;
const BEARER_RE = /\bbearer\s+[A-Za-z0-9._~+/=-]{4,}/i;
const AUTH_HEADER_RE = /\bauthorization\s*:/i;
const INLINE_SECRET_RE =
  /(?:token_hash|connect_code|access_token|refresh_token|api_key|apikey|secret|password|passwd|noema\.play\.token)\s*[:=]\s*\S+/i;
const PROVIDER_TOKEN_RE = /\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|sb_[A-Za-z0-9_-]{12,}|re_[A-Za-z0-9_-]{12,})\b/;
const PEM_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const HOST_PATH_RE = /(?:^|[\s"'(=])(?:\/(?:home|Users|var|etc|tmp)\/\S+|[A-Za-z]:\\Users\\\S+)/;

export const REDACTED_METADATA_PLACEHOLDER = "[REDACTED_METADATA]";

export function containsSensitivePattern(text) {
  if (typeof text !== "string" || text.length === 0) return false;
  if (
    JWT_RE.test(text) ||
    NMA_TOKEN_RE.test(text) ||
    BEARER_RE.test(text) ||
    AUTH_HEADER_RE.test(text) ||
    INLINE_SECRET_RE.test(text) ||
    PROVIDER_TOKEN_RE.test(text) ||
    PEM_KEY_RE.test(text) ||
    HOST_PATH_RE.test(text)
  ) {
    return true;
  }
  EMAIL_RE.lastIndex = 0;
  let m;
  while ((m = EMAIL_RE.exec(text)) !== null) {
    if (!ALLOWED_EMAIL_DOMAINS.has(m[1].toLowerCase())) {
      return true;
    }
  }
  return false;
}

export function sanitizeMetadataString(value, fallback = "NOT_COMPUTABLE") {
  if (!isNonEmptyString(value)) return fallback;
  const trimmed = value.trim();
  if (containsSensitivePattern(trimmed)) return REDACTED_METADATA_PLACEHOLDER;
  return trimmed;
}

/**
 * Final fail-closed defense-in-depth scan over the entire output ledger object.
 * Throws without echoing any secret value if any sensitive pattern survives into keys or values.
 */
export function assertNoSecretLeaksInLedger(ledger) {
  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "string") {
      if (containsSensitivePattern(node)) {
        throw new Error(`PSR-2 ledger output secret-absence check failed at ${path}`);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walk(node[i], `${path}[${i}]`);
      }
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        const childPath = `${path}.${k}`;
        if (containsSensitivePattern(k)) {
          throw new Error(`PSR-2 ledger output secret-absence check failed at key ${childPath}`);
        }
        walk(v, childPath);
      }
    }
  }
  walk(ledger, "$");
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isInt(value) {
  return typeof value === "number" && Number.isInteger(value);
}

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  const pairs = [];
  for (const key of keys) {
    if (value[key] === undefined) continue;
    pairs.push(`${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  }
  return `{${pairs.join(",")}}`;
}

export function sha256Digest(value) {
  const hash = createHash("sha256").update(canonicalJson(value)).digest("hex");
  return `sha256:${hash}`;
}

function isRedactedPlaceholder(value) {
  if (value === null || value === undefined) return true;
  if (value === "[REDACTED]") return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

function containsUnredactedOrPrivateData(obs) {
  if (obs.redacted === false) return true;

  const payloadType = isNonEmptyString(obs.payload_type)
    ? obs.payload_type.trim()
    : isNonEmptyString(obs.content?.payload_type)
      ? obs.content.payload_type.trim()
      : null;

  if (payloadType && DISALLOWED_PAYLOAD_TYPES.has(payloadType)) {
    const content = isPlainObject(obs.content) ? obs.content : obs;
    for (const freeTextKey of ["text", "reason", "description"]) {
      if (freeTextKey in content && !isRedactedPlaceholder(content[freeTextKey])) {
        return true;
      }
    }
  }

  let found = false;
  function walk(node) {
    if (found || node === null || node === undefined) return;
    if (typeof node === "string") {
      if (containsSensitivePattern(node)) {
        found = true;
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (PRIVATE_OR_SECRET_KEY_RE.test(k) && !isRedactedPlaceholder(v)) {
          found = true;
          return;
        }
        walk(v);
      }
    }
  }

  walk(obs);
  return found;
}

function isAllowedAdr002Basis(basis) {
  if (!isNonEmptyString(basis)) return false;
  return ALLOWED_ADR002_CONSENT_BASES.includes(basis.trim().toLowerCase());
}

function isValidConnectRoute(route) {
  if (!isNonEmptyString(route)) return false;
  const r = route.trim().toLowerCase();
  return r === "/connect" || r === "device-code:/connect" || r.endsWith(":/connect");
}

function isRetroactive(receipt, obs) {
  if (receipt.retroactive === true) return true;
  if (isInt(receipt.effective_cycle) && isInt(obs.cycle) && obs.cycle < receipt.effective_cycle) {
    return true;
  }
  if (isNonEmptyString(receipt.recorded_at) && isNonEmptyString(obs.recorded_at)) {
    const rMs = Date.parse(receipt.recorded_at);
    const oMs = Date.parse(obs.recorded_at);
    if (Number.isFinite(rMs) && Number.isFinite(oMs) && rMs > oMs) {
      return true;
    }
  }
  return false;
}

function hasIntactProvenance(obs) {
  const p = obs.provenance;
  if (!isPlainObject(p)) return false;
  const hasLineage =
    (Array.isArray(p.source_event_ids) && p.source_event_ids.length > 0) ||
    isNonEmptyString(p.projection_version) ||
    isNonEmptyString(p.world_version);
  return hasLineage;
}

function isConsequentialObservation(obs) {
  if (obs.consequential === true) return true;
  if (obs.consequential === false) return false;
  const act = isNonEmptyString(obs.action_type)
    ? obs.action_type.trim().toUpperCase()
    : isNonEmptyString(obs.event_type)
      ? obs.event_type.trim().toUpperCase()
      : null;
  if (!act) return false;
  return !NON_CONSEQUENTIAL_ACTIONS.has(act);
}

/**
 * Build a deterministic, fail-closed PSR-2 Eligibility Ledger.
 *
 * @param {Record<string, any>} input
 */
export function buildPsr2EligibilityLedger(input) {
  if (!isPlainObject(input)) {
    throw new Error("PSR-2 eligibility ledger input must be a plain object");
  }

  const rawWorldId = isNonEmptyString(input.world_id) ? input.world_id.trim() : "NOT_COMPUTABLE";
  const worldId = sanitizeMetadataString(rawWorldId, "NOT_COMPUTABLE");
  const defaultWorldClass = isNonEmptyString(input.world_class)
    ? sanitizeMetadataString(input.world_class.trim().toUpperCase(), "PLAY")
    : "PLAY";
  const rawGenesisId = isNonEmptyString(input.genesis_id) ? input.genesis_id.trim() : null;
  const genesisId = rawGenesisId ? sanitizeMetadataString(rawGenesisId, REDACTED_METADATA_PLACEHOLDER) : null;

  const windowObj = isPlainObject(input.window) ? input.window : {};
  const winStartCycle = isInt(windowObj.start_cycle) ? windowObj.start_cycle : null;
  const winEndCycle = isInt(windowObj.end_cycle) ? windowObj.end_cycle : null;
  const winStartSeq = isInt(windowObj.start_sequence) ? windowObj.start_sequence : null;
  const winEndSeq = isInt(windowObj.end_sequence) ? windowObj.end_sequence : null;

  const rawObservations = Array.isArray(input.observations) ? input.observations : [];
  const rawConnectReceipts = Array.isArray(input.connect_opt_in_receipts)
    ? input.connect_opt_in_receipts
    : [];
  const rawStewardReceipts = Array.isArray(input.steward_consent_receipts)
    ? input.steward_consent_receipts
    : [];
  const rawInterventions = Array.isArray(input.interventions) ? input.interventions : [];
  const rawScriptedWindows = Array.isArray(input.scripted_intervention_windows)
    ? input.scripted_intervention_windows
    : [];
  const rawCensusWindows = Array.isArray(input.census_windows) ? input.census_windows : [];

  // Index explicit `/connect` opt-in receipts by receipt_id and by (player_id, controller_id).
  const connectById = new Map();
  const connectByPair = new Map();
  for (const r of rawConnectReceipts) {
    if (!isPlainObject(r)) continue;
    const receiptId = isNonEmptyString(r.receipt_id) ? r.receipt_id.trim() : null;
    const playerId = isNonEmptyString(r.player_id) ? r.player_id.trim() : null;
    const controllerId = isNonEmptyString(r.controller_id) ? r.controller_id.trim() : null;
    if (!receiptId || !playerId || !controllerId) continue;
    const validBase =
      r.explicit_opt_in === true &&
      r.revoked !== true &&
      r.status !== "REVOKED" &&
      r.retroactive !== true &&
      isValidConnectRoute(r.route);
    if (!validBase) continue;
    const normalized = {
      ...r,
      receipt_id: receiptId,
      player_id: playerId,
      controller_id: controllerId,
      world_id: isNonEmptyString(r.world_id) ? r.world_id.trim() : null,
    };
    connectById.set(receiptId, normalized);
    const key = `${playerId}::${controllerId}`;
    if (!connectByPair.has(key)) connectByPair.set(key, []);
    connectByPair.get(key).push(normalized);
  }

  // Index Steward-registered durable consent receipts by (player_id, controller_id).
  const stewardByPair = new Map();
  for (const r of rawStewardReceipts) {
    if (!isPlainObject(r)) continue;
    const receiptId = isNonEmptyString(r.receipt_id)
      ? r.receipt_id.trim()
      : isNonEmptyString(r.durable_receipt_id)
        ? r.durable_receipt_id.trim()
        : null;
    const playerId = isNonEmptyString(r.player_id) ? r.player_id.trim() : null;
    const controllerId = isNonEmptyString(r.controller_id) ? r.controller_id.trim() : null;
    const rWorldId = isNonEmptyString(r.world_id) ? r.world_id.trim() : null;
    const steward = isNonEmptyString(r.steward) ? r.steward.trim() : null;
    const optInRef = isNonEmptyString(r.connect_opt_in_receipt_id)
      ? r.connect_opt_in_receipt_id.trim()
      : null;

    const validSteward =
      receiptId &&
      playerId &&
      controllerId &&
      rWorldId &&
      steward === LOCKED_RESEARCH_ETHICS_STEWARD &&
      r.adr002_redaction_bound === true &&
      r.revoked !== true &&
      r.status !== "REVOKED" &&
      r.retroactive !== true &&
      (!rawGenesisId || !isNonEmptyString(r.genesis_id) || r.genesis_id.trim() === rawGenesisId) &&
      optInRef !== null &&
      connectById.has(optInRef);

    if (!validSteward) continue;
    const linkedOptIn = connectById.get(optInRef);
    if (linkedOptIn.player_id !== playerId || linkedOptIn.controller_id !== controllerId) {
      continue;
    }

    const key = `${playerId}::${controllerId}`;
    if (!stewardByPair.has(key)) stewardByPair.set(key, []);
    stewardByPair.get(key).push({
      ...r,
      receipt_id: receiptId,
      player_id: playerId,
      controller_id: controllerId,
      world_id: rWorldId,
      steward,
      connect_opt_in_receipt_id: optInRef,
    });
  }

  // Detect shared `decision_context_hash` across distinct Controllers (independence check).
  const controllersByContextHash = new Map();
  const recordContextHash = (controllerId, hash) => {
    if (!isNonEmptyString(controllerId) || !isNonEmptyString(hash)) return;
    const h = hash.trim();
    if (!controllersByContextHash.has(h)) controllersByContextHash.set(h, new Set());
    controllersByContextHash.get(h).add(controllerId.trim());
  };
  for (const r of rawConnectReceipts) {
    if (isPlainObject(r)) recordContextHash(r.controller_id, r.decision_context_hash);
  }
  for (const obs of rawObservations) {
    if (isPlainObject(obs)) recordContextHash(obs.controller_id, obs.decision_context_hash);
  }
  const sharedContextControllers = new Set();
  for (const ctrlSet of controllersByContextHash.values()) {
    if (ctrlSet.size > 1) {
      for (const cid of ctrlSet) sharedContextControllers.add(cid);
    }
  }

  // Collect declared scripted intervention ranges.
  const scriptedRanges = [];
  let declaredScriptedInterventions = 0;
  for (const w of rawScriptedWindows) {
    if (!isPlainObject(w)) continue;
    declaredScriptedInterventions += 1;
    if (isInt(w.start_cycle) && isInt(w.end_cycle)) {
      scriptedRanges.push({ start_cycle: w.start_cycle, end_cycle: w.end_cycle });
    }
  }
  for (const iv of rawInterventions) {
    if (!isPlainObject(iv)) continue;
    const isScripted = iv.kind === "scripted" || iv.scripts_outcome === true;
    if (isScripted) {
      declaredScriptedInterventions += 1;
      if (isInt(iv.start_cycle) && isInt(iv.end_cycle)) {
        scriptedRanges.push({ start_cycle: iv.start_cycle, end_cycle: iv.end_cycle });
      } else if (isInt(iv.cycle)) {
        scriptedRanges.push({ start_cycle: iv.cycle, end_cycle: iv.cycle });
      }
    }
  }

  function inScriptedRange(cycle) {
    if (!isInt(cycle)) return false;
    return scriptedRanges.some((r) => cycle >= r.start_cycle && cycle <= r.end_cycle);
  }

  // Process EVERY observation with zero silent drops.
  const eligibleObservations = [];
  const excludedObservations = [];

  /** @type {Record<string, number>} */
  const countsByConsentBasis = {};
  const countsByResearchEligible = { true: 0, false: 0, missing: 0 };
  /** @type {Record<string, number>} */
  const countsByExclusionReason = {};
  const perPlayerStats = new Map();

  function ensurePlayerStat(playerId) {
    if (!perPlayerStats.has(playerId)) {
      perPlayerStats.set(playerId, {
        player_id: playerId,
        eligible_k: 0,
        excluded_count: 0,
        consequential_eligible_acts: 0,
        controller_ids: new Set(),
        has_shared_context: false,
      });
    }
    return perPlayerStats.get(playerId);
  }

  let scriptedObsCount = 0;

  for (let i = 0; i < rawObservations.length; i++) {
    const obs = rawObservations[i];
    if (!isPlainObject(obs)) {
      const reasons = [EXCLUSION_REASONS.MISSING_PROVENANCE];
      excludedObservations.push({
        observation_id: `obs.malformed.${i}`,
        player_id: "NOT_COMPUTABLE",
        controller_id: "NOT_COMPUTABLE",
        world_id: worldId,
        cycle: null,
        sequence: null,
        consent_basis: "NOT_COMPUTABLE",
        research_eligible: false,
        upstream_exclusions: [],
        exclusion_reasons: reasons,
      });
      countsByResearchEligible.missing += 1;
      countsByConsentBasis.NOT_COMPUTABLE = (countsByConsentBasis.NOT_COMPUTABLE || 0) + 1;
      countsByExclusionReason[EXCLUSION_REASONS.MISSING_PROVENANCE] =
        (countsByExclusionReason[EXCLUSION_REASONS.MISSING_PROVENANCE] || 0) + 1;
      continue;
    }

    const rawObservationId = isNonEmptyString(obs.observation_id)
      ? obs.observation_id.trim()
      : `obs.index.${i}`;
    const rawPlayerId = isNonEmptyString(obs.player_id) ? obs.player_id.trim() : "NOT_COMPUTABLE";
    const rawControllerId = isNonEmptyString(obs.controller_id) ? obs.controller_id.trim() : "NOT_COMPUTABLE";
    const rawObsWorldId = isNonEmptyString(obs.world_id) ? obs.world_id.trim() : rawWorldId;
    const obsWorldClass = isNonEmptyString(obs.world_class)
      ? sanitizeMetadataString(obs.world_class.trim().toUpperCase(), defaultWorldClass)
      : defaultWorldClass;
    const cycle = isInt(obs.cycle) ? obs.cycle : null;
    const sequence = isInt(obs.sequence) ? obs.sequence : null;

    // Sanitize every metadata field before retaining in aggregates or output rows (never echo secrets).
    const safeObservationId = sanitizeMetadataString(rawObservationId, `obs.index.${i}`);
    const safePlayerId = sanitizeMetadataString(rawPlayerId, "NOT_COMPUTABLE");
    const safeControllerId = sanitizeMetadataString(rawControllerId, "NOT_COMPUTABLE");
    const safeObsWorldId = sanitizeMetadataString(rawObsWorldId, worldId);

    const rawBasis = isNonEmptyString(obs.consent_basis)
      ? obs.consent_basis.trim()
      : isNonEmptyString(obs.provenance?.consent_basis)
        ? obs.provenance.consent_basis.trim()
        : null;
    const safeBasisBucket = rawBasis ? sanitizeMetadataString(rawBasis, REDACTED_METADATA_PLACEHOLDER) : "NOT_COMPUTABLE";
    countsByConsentBasis[safeBasisBucket] = (countsByConsentBasis[safeBasisBucket] || 0) + 1;

    if (obs.research_eligible === true) countsByResearchEligible.true += 1;
    else if (obs.research_eligible === false) countsByResearchEligible.false += 1;
    else countsByResearchEligible.missing += 1;

    // Union BOTH obs.exclusions AND obs.provenance?.exclusions so an empty wrapper array never erases provenance exclusions.
    const rawUpstreamExclusions = [
      ...(Array.isArray(obs.exclusions) ? obs.exclusions : []),
      ...(Array.isArray(obs.provenance?.exclusions) ? obs.provenance.exclusions : []),
    ]
      .filter(isNonEmptyString)
      .map((s) => s.trim());
    const safeUpstreamExclusions = Array.from(
      new Set(rawUpstreamExclusions.map((s) => sanitizeMetadataString(s, REDACTED_METADATA_PLACEHOLDER))),
    ).sort();

    const reasons = [];

    // Control 1 & Control 3: Match explicit `/connect` operator opt-in and Steward-registered
    // durable consent receipts as a compatible pair (order-independent across multiple valid opt-ins).
    const pairKey = `${rawPlayerId}::${rawControllerId}`;
    const matchingConnectReceipts = (connectByPair.get(pairKey) || []).filter(
      (r) => (!r.world_id || r.world_id === rawObsWorldId) && !isRetroactive(r, obs),
    );
    const matchingConnectById = new Map(matchingConnectReceipts.map((r) => [r.receipt_id, r]));

    let connectOptIn = null;
    let stewardReceipt = null;

    if (obsWorldClass === "PLAY") {
      const candidateStewardReceipts = (stewardByPair.get(pairKey) || [])
        .filter((r) => r.world_id === rawObsWorldId && !isRetroactive(r, obs))
        .sort((a, b) => a.receipt_id.localeCompare(b.receipt_id));

      for (const sr of candidateStewardReceipts) {
        const linked = matchingConnectById.get(sr.connect_opt_in_receipt_id);
        if (linked) {
          connectOptIn = linked;
          stewardReceipt = sr;
          break;
        }
      }
      if (!connectOptIn && matchingConnectReceipts.length > 0) {
        connectOptIn = matchingConnectReceipts[0];
      }
      if (!connectOptIn) {
        reasons.push(EXCLUSION_REASONS.MISSING_CONNECT_OPT_IN);
      }
      if (!stewardReceipt) {
        reasons.push(EXCLUSION_REASONS.MISSING_STEWARD_CONSENT_RECEIPT);
      }
    } else {
      connectOptIn = matchingConnectReceipts[0] || null;
      if (!connectOptIn) {
        reasons.push(EXCLUSION_REASONS.MISSING_CONNECT_OPT_IN);
      }
    }

    // Control 2a: ADR-002 settled-ledger / public-projection consent basis.
    if (!isAllowedAdr002Basis(rawBasis)) {
      reasons.push(EXCLUSION_REASONS.NON_ADR002_BASIS);
    }

    // Control 2b: ADR-002 privacy & redaction boundary (no unredacted or private fields).
    if (containsUnredactedOrPrivateData(obs)) {
      reasons.push(EXCLUSION_REASONS.UNREDACTED_OR_PRIVATE_FIELD);
    }

    // Natural-play window bounds check.
    const outsideWindow =
      (rawWorldId !== "NOT_COMPUTABLE" && rawObsWorldId !== rawWorldId) ||
      cycle === null ||
      (winStartCycle !== null && cycle < winStartCycle) ||
      (winEndCycle !== null && cycle > winEndCycle) ||
      (winStartSeq !== null && (sequence === null || sequence < winStartSeq)) ||
      (winEndSeq !== null && (sequence === null || sequence > winEndSeq));
    if (outsideWindow) {
      reasons.push(EXCLUSION_REASONS.OUTSIDE_NATURAL_PLAY_WINDOW);
    }

    // Scripted intervention / PSR-1 overlap check.
    const isScriptedObs =
      obs.scripted_intervention === true ||
      obs.intervention_window === "scripted" ||
      obs.run_phase === "psr1" ||
      obs.provenance?.scripted_intervention === true ||
      inScriptedRange(cycle);
    if (isScriptedObs) {
      scriptedObsCount += 1;
      reasons.push(EXCLUSION_REASONS.SCRIPTED_INTERVENTION_WINDOW);
    }

    // Independence check (no shared decision context).
    if (sharedContextControllers.has(rawControllerId)) {
      reasons.push(EXCLUSION_REASONS.SHARED_DECISION_CONTEXT_HASH);
    }

    // Upstream Observation eligibility & provenance integrity (OBSERVATION.md).
    if (!hasIntactProvenance(obs)) {
      reasons.push(EXCLUSION_REASONS.MISSING_PROVENANCE);
    }
    if (obs.research_eligible !== true || obs.provenance?.research_eligible === false) {
      reasons.push(EXCLUSION_REASONS.UPSTREAM_NOT_RESEARCH_ELIGIBLE);
    }
    if (rawUpstreamExclusions.length > 0) {
      reasons.push(EXCLUSION_REASONS.UPSTREAM_EXCLUSIONS_PRESENT);
    }

    const pStat = ensurePlayerStat(safePlayerId);
    if (safeControllerId !== "NOT_COMPUTABLE") pStat.controller_ids.add(safeControllerId);
    if (sharedContextControllers.has(rawControllerId)) pStat.has_shared_context = true;

    if (reasons.length === 0) {
      pStat.eligible_k += 1;
      const consequential = isConsequentialObservation(obs);
      if (consequential) pStat.consequential_eligible_acts += 1;

      eligibleObservations.push({
        observation_id: safeObservationId,
        player_id: safePlayerId,
        controller_id: safeControllerId,
        world_id: safeObsWorldId,
        world_class: obsWorldClass,
        cycle,
        sequence,
        consent_basis: safeBasisBucket,
        research_eligible: true,
        consequential,
        connect_opt_in_receipt_id: sanitizeMetadataString(connectOptIn.receipt_id, REDACTED_METADATA_PLACEHOLDER),
        steward_consent_receipt_id: stewardReceipt
          ? sanitizeMetadataString(stewardReceipt.receipt_id, REDACTED_METADATA_PLACEHOLDER)
          : null,
        exclusions: [],
      });
    } else {
      pStat.excluded_count += 1;
      const uniqueReasons = Array.from(new Set(reasons)).sort();
      for (const r of uniqueReasons) {
        countsByExclusionReason[r] = (countsByExclusionReason[r] || 0) + 1;
      }
      // Retain sanitized metadata ONLY — never echo private payloads or secrets.
      excludedObservations.push({
        observation_id: safeObservationId,
        player_id: safePlayerId,
        controller_id: safeControllerId,
        world_id: safeObsWorldId,
        world_class: obsWorldClass,
        cycle,
        sequence,
        consent_basis: safeBasisBucket,
        research_eligible: obs.research_eligible === true,
        upstream_exclusions: safeUpstreamExclusions,
        exclusion_reasons: uniqueReasons,
      });
    }
  }

  // Zero-silent-drop assertion.
  const totalInputObservations = rawObservations.length;
  const accountedObservations = eligibleObservations.length + excludedObservations.length;

  // Determine participating players (explicitly declared OR consented players with valid receipts).
  const declaredParticipating = Array.isArray(input.participating_players)
    ? Array.from(
        new Set(
          input.participating_players
            .filter(isNonEmptyString)
            .map((s) => sanitizeMetadataString(s, REDACTED_METADATA_PLACEHOLDER)),
        ),
      ).sort()
    : null;

  const consentedPlayers = new Set();
  for (const list of stewardByPair.values()) {
    for (const r of list) {
      if (rawWorldId === "NOT_COMPUTABLE" || r.world_id === rawWorldId) {
        consentedPlayers.add(sanitizeMetadataString(r.player_id, REDACTED_METADATA_PLACEHOLDER));
      }
    }
  }
  if (defaultWorldClass !== "PLAY") {
    for (const list of connectByPair.values()) {
      for (const r of list) consentedPlayers.add(sanitizeMetadataString(r.player_id, REDACTED_METADATA_PLACEHOLDER));
    }
  }

  const participatingPlayers =
    declaredParticipating ??
    Array.from(
      new Set([
        ...consentedPlayers,
        ...eligibleObservations.map((o) => o.player_id),
      ]),
    ).sort();

  for (const pid of participatingPlayers) {
    ensurePlayerStat(pid);
  }

  /** @type {Record<string, number>} */
  const perPlayerK = {};
  const perPlayerSummary = [];
  for (const [pid, stat] of Array.from(perPlayerStats.entries()).sort(([a], [b]) => a.localeCompare(b))) {
    const isParticipating = participatingPlayers.includes(pid);
    perPlayerK[pid] = stat.eligible_k;
    perPlayerSummary.push({
      player_id: pid,
      participating: isParticipating,
      independent: !stat.has_shared_context,
      eligible_k: stat.eligible_k,
      excluded_count: stat.excluded_count,
      consequential_eligible_acts: stat.consequential_eligible_acts,
      controller_ids: Array.from(stat.controller_ids).sort(),
    });
  }

  const totalK = eligibleObservations.length;
  const participatingIndependentStats = perPlayerSummary.filter((p) => p.participating && p.independent);
  const minKPerParticipatingPlayer =
    participatingIndependentStats.length > 0
      ? Math.min(...participatingIndependentStats.map((p) => p.eligible_k))
      : null;

  const independentPlayersWithConsequentialActs = participatingIndependentStats.filter(
    (p) => p.consequential_eligible_acts >= 1,
  ).length;

  // Natural-play Δcycle (honest NOT_COMPUTABLE when window bounds missing and no eligible observations).
  let startCycle = winStartCycle;
  let endCycle = winEndCycle;
  if (startCycle === null || endCycle === null) {
    const eligibleCycles = eligibleObservations.map((o) => o.cycle).filter(isInt);
    if (eligibleCycles.length > 0) {
      startCycle = startCycle ?? Math.min(...eligibleCycles);
      endCycle = endCycle ?? Math.max(...eligibleCycles);
    }
  }
  const deltaCycleComputable = startCycle !== null && endCycle !== null && endCycle >= startCycle;
  const deltaCycle = deltaCycleComputable ? endCycle - startCycle : null;

  // Labeled census concurrency (reject `/ready` weak public count).
  const validCensusWindows = [];
  const rejectedCensusWindows = [];
  for (let i = 0; i < rawCensusWindows.length; i++) {
    const cw = rawCensusWindows[i];
    if (!isPlainObject(cw)) continue;
    const rawSource = isNonEmptyString(cw.source) ? cw.source.trim() : "";
    const safeSource = rawSource ? sanitizeMetadataString(rawSource, REDACTED_METADATA_PLACEHOLDER) : "";
    const safeLabel = isNonEmptyString(cw.label)
      ? sanitizeMetadataString(cw.label, REDACTED_METADATA_PLACEHOLDER)
      : null;
    if (rawSource === "/ready" || rawSource.endsWith("/ready")) {
      rejectedCensusWindows.push({
        index: i,
        label: safeLabel,
        source: safeSource,
        reason: "ready_is_weak_public_count_never_census",
      });
      continue;
    }
    const cwCycle = isInt(cw.cycle) ? cw.cycle : null;
    if (
      cwCycle !== null &&
      ((winStartCycle !== null && cwCycle < winStartCycle) ||
        (winEndCycle !== null && cwCycle > winEndCycle))
    ) {
      rejectedCensusWindows.push({
        index: i,
        label: safeLabel,
        source: safeSource,
        reason: "outside_natural_play_window",
      });
      continue;
    }
    const independentPresent = Array.isArray(cw.present_player_ids)
      ? Array.from(
          new Set(
            cw.present_player_ids
              .filter(isNonEmptyString)
              .map((s) => sanitizeMetadataString(s, REDACTED_METADATA_PLACEHOLDER))
              .filter((pid) => {
                const st = perPlayerStats.get(pid);
                return !st || !st.has_shared_context;
              }),
          ),
        ).sort()
      : [];
    validCensusWindows.push({
      label: safeLabel || `census-${i}`,
      source: safeSource || "labeled_world_census",
      cycle: cwCycle,
      present_player_ids: independentPresent,
      concurrent_count: independentPresent.length,
    });
  }

  const maxConcurrentInLabeledCensus =
    validCensusWindows.length > 0
      ? Math.max(...validCensusWindows.map((w) => w.concurrent_count))
      : null;

  const totalScriptedInterventions = declaredScriptedInterventions + scriptedObsCount;

  // Evaluate PSR-2 locked floors.
  const floorChecks = {
    delta_cycle: {
      required: `>= ${PSR2_FLOORS.minDeltaCycle}`,
      observed: deltaCycleComputable ? deltaCycle : "NOT_COMPUTABLE",
      status: !deltaCycleComputable
        ? "NOT_COMPUTABLE"
        : deltaCycle >= PSR2_FLOORS.minDeltaCycle
          ? "PASS"
          : "FAIL",
    },
    independent_players_with_consequential_acts: {
      required: `>= ${PSR2_FLOORS.minIndependentPlayersWithConsequentialActs}`,
      observed: independentPlayersWithConsequentialActs,
      status:
        independentPlayersWithConsequentialActs >= PSR2_FLOORS.minIndependentPlayersWithConsequentialActs
          ? "PASS"
          : "FAIL",
    },
    concurrent_in_labeled_census: {
      required: `>= ${PSR2_FLOORS.minConcurrentInLabeledCensus}`,
      observed: maxConcurrentInLabeledCensus ?? "NOT_COMPUTABLE",
      status:
        maxConcurrentInLabeledCensus === null
          ? "NOT_COMPUTABLE"
          : maxConcurrentInLabeledCensus >= PSR2_FLOORS.minConcurrentInLabeledCensus
            ? "PASS"
            : "FAIL",
    },
    min_k_per_participating_player: {
      required: `>= ${PSR2_FLOORS.minKPerParticipatingPlayer} (across >= ${PSR2_FLOORS.minIndependentPlayersWithConsequentialActs} participating Players)`,
      observed: minKPerParticipatingPlayer ?? "NOT_COMPUTABLE",
      participating_player_count: participatingIndependentStats.length,
      status:
        minKPerParticipatingPlayer === null
          ? "NOT_COMPUTABLE"
          : participatingIndependentStats.length >= PSR2_FLOORS.minIndependentPlayersWithConsequentialActs &&
              minKPerParticipatingPlayer >= PSR2_FLOORS.minKPerParticipatingPlayer
            ? "PASS"
            : "FAIL",
    },
    total_k: {
      required: `>= ${PSR2_FLOORS.minTotalK}`,
      observed: totalK,
      status: totalK >= PSR2_FLOORS.minTotalK ? "PASS" : "FAIL",
    },
    scripted_interventions: {
      required: `=== ${PSR2_FLOORS.maxScriptedInterventions}`,
      observed: totalScriptedInterventions,
      status: totalScriptedInterventions === PSR2_FLOORS.maxScriptedInterventions ? "PASS" : "FAIL",
    },
  };

  const errors = Object.entries(floorChecks)
    .filter(([, c]) => c.status !== "PASS")
    .map(([name, c]) => `${name}: status=${c.status} observed=${String(c.observed)} required=${c.required}`);

  const ok = errors.length === 0;

  const deterministicCore = {
    artifact_type: "psr2_eligibility_ledger",
    steward: LOCKED_RESEARCH_ETHICS_STEWARD,
    world_id: worldId,
    world_class: defaultWorldClass,
    genesis_id: genesisId,
    verdict: ok ? "PASS" : "FAIL",
    window: {
      start_cycle: startCycle ?? "NOT_COMPUTABLE",
      end_cycle: endCycle ?? "NOT_COMPUTABLE",
      delta_cycle: deltaCycleComputable ? deltaCycle : "NOT_COMPUTABLE",
      start_sequence: winStartSeq,
      end_sequence: winEndSeq,
    },
    totals: {
      input_observations: totalInputObservations,
      accounted_observations: accountedObservations,
      silent_drops: totalInputObservations - accountedObservations,
      eligible_k: totalK,
      excluded_observations: excludedObservations.length,
    },
    counts_by_consent_basis: countsByConsentBasis,
    counts_by_research_eligible: countsByResearchEligible,
    counts_by_exclusion_reason: countsByExclusionReason,
    per_player_k: perPlayerK,
    per_player_summary: perPlayerSummary,
    census_summary: {
      max_concurrent: maxConcurrentInLabeledCensus ?? "NOT_COMPUTABLE",
      valid_windows: validCensusWindows,
      rejected_windows: rejectedCensusWindows,
    },
    floor_checks: floorChecks,
    errors,
    eligible_observations: eligibleObservations,
    excluded_observations: excludedObservations,
  };

  const ledgerDigest = sha256Digest(deterministicCore);

  const ledger = {
    ok,
    ...deterministicCore,
    ledger_digest: ledgerDigest,
  };

  // Final defense-in-depth fail-closed secret-absence check across the entire serialized output.
  assertNoSecretLeaksInLedger(ledger);
  return ledger;
}

function parseCliArgs(argv) {
  const args = { input: null, out: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === "--input" && argv[i + 1]) {
      args.input = argv[++i];
    } else if (tok === "--out" && argv[i + 1]) {
      args.out = argv[++i];
    } else if (tok === "--help" || tok === "-h") {
      args.help = true;
    } else if (!tok.startsWith("--") && !args.input) {
      args.input = tok;
    }
  }
  return args;
}

export function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help || !args.input) {
    console.error("Usage: node scripts/build_psr2_eligibility_ledger.mjs --input <file.json> [--out <ledger.json>]");
    return args.help ? 0 : 2;
  }
  const raw = JSON.parse(readFileSync(args.input, "utf8"));
  const ledger = buildPsr2EligibilityLedger(raw);
  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(ledger, null, 2));
  return ledger.ok ? 0 : 1;
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  try {
    process.exitCode = runCli();
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }, null, 2));
    process.exitCode = 2;
  }
}
