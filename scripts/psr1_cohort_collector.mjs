#!/usr/bin/env node
/**
 * PSR-1 Cohort Collector & Validator (P07 — PSR-1-COMPATIBILITY-AT-SCALE-SCENARIO.md & #422).
 *
 * Compiles and validates a PSR-1 cohort evidence pack and `psr1_cohort_summary` JSON artifact
 * from per-Controller logs / receipts, enforcing:
 *   - Fail-closed secret scanning (zero secret-like keys or values; never echoes secrets).
 *   - Fail-closed shared `decision_context_hash` exclusion with honest marking.
 *   - All 3 integration paths (`>=2` per path, `>=6` concurrent independent Controllers, `>=1` Tier-3 operator).
 *   - `>=2` JWT remint/rebind cycles (`previous_session_id !== new_session_id`).
 *   - `>=1` presence dropout recovery.
 *   - `>=1` in-window Path 8 recover check with `PRE head == POST head`.
 *   - Deep Time progress (`Δcycle >= 12` for PSR-1 scenario; `>= 24` for Specs #422 readiness validator).
 *   - Consequential acts (`>= 3` per Controller for PSR-1; `>= 20/player` & `>= 60 total` for Specs #422).
 *   - `>=1` non-LOOK cross-path shared-target contention digest.
 *   - Observed Gateway rate-limit responses retained as evidence (never as a new contract).
 *   - Honest `NOT_COMPUTABLE` markings (dedicated recovery receipts, missing fields, `/ready` non-census).
 *
 * CLI usage:
 *   node scripts/psr1_cohort_collector.mjs --input <cohort-input.json> \
 *     [--out-cohort <psr1_cohort_summary.json>] \
 *     [--out-pack <psr1_evidence_pack.json>] \
 *     [--floor-profile specs-readiness|psr1-scenario]
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const INTEGRATION_PATHS = Object.freeze([
  "official-client",
  "framework-adapter",
  "custom-http-ws",
]);

export const NON_FIRST_PARTY_STYLES = Object.freeze([
  "framework-adapter",
  "custom-http-ws",
]);

export const ALLOWED_OPERATOR_CLASSES = Object.freeze([
  "first-party",
  "tier-2",
  "tier-3",
]);

export const NON_CONSEQUENTIAL_ACTIONS = Object.freeze(
  new Set(["LOOK", "OBSERVE", "HELP", "STATUS", "WHO", "INVENTORY", "INSPECT"]),
);

export const PSR1_SCENARIO_FLOORS = Object.freeze({
  minConcurrentControllers: 6,
  minPerIntegrationPath: 2,
  minTier3Controllers: 1,
  minTier3Operators: 1,
  minRemintRebindCycles: 2,
  minPresenceDropoutRecoveries: 1,
  minPath8RecoverChecks: 1,
  minDeltaCycle: 12,
  minConsequentialActsPerController: 3,
  minCrossPathConsequentialContentions: 1,
  maxProtocolRegressions: 0,
});

export const SPECS_COHORT_SUMMARY_FLOORS = Object.freeze({
  minTotalControllers: 6,
  minNonFirstPartyControllers: 2,
  requiredNonFirstPartyStyles: Object.freeze(["framework-adapter", "custom-http-ws"]),
  minTier3Operators: 1,
  minDeltaCycle: 24,
  minActionsPerPlayer: 20,
  minTotalActions: 60,
  maxProtocolRegressions: 0,
});

const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "users.noreply.github.com"]);

const FORBIDDEN_KEY_RE =
  /(?:token|secret|bearer|authorization|password|passwd|api[_-]?key|private[_-]?key|connect_code)/i;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/;
const NMA_TOKEN_RE = /\bnma_[A-Za-z0-9_-]{4,}\b/i;
const BEARER_VALUE_RE = /\bbearer\s+[A-Za-z0-9._~+/=-]{4,}/i;
const AUTH_HEADER_RE = /\bauthorization\s*:/i;
const INLINE_SECRET_RE =
  /(?:token_hash|connect_code|access_token|refresh_token|api_key|secret|password|noema\.play\.token)\s*[:=]\s*\S+/i;
const PEM_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const PROVIDER_TOKEN_RE = /\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|sb_[A-Za-z0-9_-]{12,})\b/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeInt(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseTimestampMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (isNonEmptyString(value)) {
    const parsed = Date.parse(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Closed-interval sweep-line returning peak simultaneous overlap across intervals,
 * or `null` when no valid intervals exist.
 */
export function computeMaxIntervalOverlap(intervals) {
  if (!Array.isArray(intervals) || intervals.length === 0) return null;
  const events = [];
  for (const iv of intervals) {
    if (!iv || typeof iv.start !== "number" || typeof iv.end !== "number") continue;
    if (!Number.isFinite(iv.start) || !Number.isFinite(iv.end) || iv.start > iv.end) continue;
    events.push({ pos: iv.start, delta: 1 });
    events.push({ pos: iv.end, delta: -1 });
  }
  if (events.length === 0) return null;
  events.sort((a, b) => a.pos - b.pos || b.delta - a.delta);
  let active = 0;
  let maxActive = 0;
  for (const ev of events) {
    active += ev.delta;
    if (active > maxActive) maxActive = active;
  }
  return maxActive;
}

/**
 * Recursively serialize JSON with sorted object keys for deterministic digests.
 */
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

/**
 * Fail-closed recursive secret scanner.
 * Reports ONLY `{ rule, path }` and NEVER echoes matched secret values.
 */
export function scanForSecrets(value, basePath = "$") {
  const findings = [];

  function walk(node, currentPath) {
    if (node === null || node === undefined) return;
    if (typeof node === "string") {
      if (JWT_RE.test(node)) findings.push({ rule: "jwt_token", path: currentPath });
      if (NMA_TOKEN_RE.test(node)) findings.push({ rule: "nma_token", path: currentPath });
      if (BEARER_VALUE_RE.test(node)) findings.push({ rule: "bearer_token", path: currentPath });
      if (AUTH_HEADER_RE.test(node)) findings.push({ rule: "authorization_header", path: currentPath });
      if (INLINE_SECRET_RE.test(node)) findings.push({ rule: "inline_secret_assignment", path: currentPath });
      if (PEM_KEY_RE.test(node)) findings.push({ rule: "pem_private_key", path: currentPath });
      if (PROVIDER_TOKEN_RE.test(node)) findings.push({ rule: "provider_api_token", path: currentPath });
      EMAIL_RE.lastIndex = 0;
      let match;
      while ((match = EMAIL_RE.exec(node)) !== null) {
        const domain = match[1].toLowerCase();
        if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
          findings.push({ rule: "raw_email", path: currentPath });
          break;
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walk(node[i], `${currentPath}[${i}]`);
      }
      return;
    }
    if (typeof node === "object") {
      for (const [key, val] of Object.entries(node)) {
        const childPath = `${currentPath}.${key}`;
        if (FORBIDDEN_KEY_RE.test(key)) {
          findings.push({ rule: "forbidden_secret_key", path: childPath });
        }
        walk(val, childPath);
      }
    }
  }

  walk(value, basePath);
  return {
    clean: findings.length === 0,
    finding_count: findings.length,
    findings,
  };
}

/**
 * Exact JavaScript parity with Noema-Specs/tools/validate_locked_contracts.py::validate_psr1_cohort_summary.
 */
export function validateSpecsCohortSummary(doc) {
  const errs = [];
  if (!isPlainObject(doc)) return ["summary must be an object"];
  if ((doc.total_controllers ?? 0) < SPECS_COHORT_SUMMARY_FLOORS.minTotalControllers) {
    errs.push("total_controllers must be >= 6");
  }
  if ((doc.non_first_party_controllers ?? 0) < SPECS_COHORT_SUMMARY_FLOORS.minNonFirstPartyControllers) {
    errs.push("non_first_party_controllers must be >= 2");
  }
  const styles = new Set(Array.isArray(doc.non_first_party_styles) ? doc.non_first_party_styles : []);
  if (!SPECS_COHORT_SUMMARY_FLOORS.requiredNonFirstPartyStyles.every((s) => styles.has(s))) {
    errs.push("non_first_party_styles must include both 'framework-adapter' and 'custom-http-ws'");
  }
  if ((doc.tier3_operators ?? 0) < SPECS_COHORT_SUMMARY_FLOORS.minTier3Operators) {
    errs.push("tier3_operators must be >= 1");
  }
  if ((doc.delta_cycle ?? 0) < SPECS_COHORT_SUMMARY_FLOORS.minDeltaCycle) {
    errs.push("delta_cycle must be >= 24");
  }
  if ((doc.min_actions_per_player ?? 0) < SPECS_COHORT_SUMMARY_FLOORS.minActionsPerPlayer) {
    errs.push("min_actions_per_player must be >= 20");
  }
  if ((doc.total_actions ?? 0) < SPECS_COHORT_SUMMARY_FLOORS.minTotalActions) {
    errs.push("total_actions must be >= 60");
  }
  if ((doc.protocol_regressions ?? 1) !== SPECS_COHORT_SUMMARY_FLOORS.maxProtocolRegressions) {
    errs.push("protocol_regressions must be 0");
  }
  return errs;
}

function normalizeHead(head) {
  if (!isPlainObject(head)) return null;
  if (!isNonEmptyString(head.world_id)) return null;
  if (typeof head.sequence !== "number" || !Number.isInteger(head.sequence)) return null;
  if (typeof head.cycle !== "number" || !Number.isInteger(head.cycle)) return null;
  const normalized = {
    world_id: head.world_id.trim(),
    sequence: head.sequence,
    cycle: head.cycle,
  };
  if (head.revision !== undefined) normalized.revision = head.revision;
  if (head.state_digest !== undefined) normalized.state_digest = head.state_digest;
  return normalized;
}

/**
 * Compile and validate a PSR-1 cohort evidence pack + Specs-compatible `psr1_cohort_summary`.
 *
 * @param {Record<string, any>} input
 * @param {{ floorProfile?: "specs-readiness" | "psr1-scenario" }} [options]
 */
export function collectPsr1Cohort(input, options = {}) {
  const floorProfile = options.floorProfile || "specs-readiness";
  if (floorProfile !== "specs-readiness" && floorProfile !== "psr1-scenario") {
    throw new Error(`Unsupported floorProfile: ${floorProfile}`);
  }

  // 1. Fail-closed secret scan across the entire raw input BEFORE any processing.
  const secretScan = scanForSecrets(input);
  if (!secretScan.clean) {
    return {
      ok: false,
      status: "REJECTED_SECRET_LEAK",
      floor_profile: floorProfile,
      psr1_scenario_ok: false,
      specs_validator_ok: false,
      secret_scan: secretScan,
      errors: secretScan.findings.map((f) => `secret_leak_detected:${f.rule}@${f.path}`),
      psr1_scenario_errors: ["secret_scan must be clean (0 findings)"],
      specs_validator_errors: ["rejected due to secret leak"],
      evidence_pack: null,
      psr1_cohort_summary: null,
    };
  }

  if (!isPlainObject(input)) {
    return {
      ok: false,
      status: "FAIL",
      floor_profile: floorProfile,
      psr1_scenario_ok: false,
      specs_validator_ok: false,
      secret_scan: secretScan,
      errors: ["input must be a JSON object"],
      psr1_scenario_errors: ["input must be a JSON object"],
      specs_validator_errors: ["input must be a JSON object"],
      evidence_pack: null,
      psr1_cohort_summary: null,
    };
  }

  const worldId = isNonEmptyString(input.world_id) ? input.world_id.trim() : "NOT_COMPUTABLE";
  const workerVersionId = isNonEmptyString(input.worker_version_id) ? input.worker_version_id.trim() : "NOT_COMPUTABLE";
  const recordedAt = isNonEmptyString(input.recorded_at)
    ? input.recorded_at.trim()
    : new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const expectedClientVersion = isNonEmptyString(input.expected_client_version)
    ? input.expected_client_version.trim()
    : null;

  const rawControllers = Array.isArray(input.controllers) ? input.controllers : [];
  const contextHashCounts = new Map();
  const controllerIdCounts = new Map();

  for (const row of rawControllers) {
    if (!isPlainObject(row)) continue;
    if (isNonEmptyString(row.decision_context_hash)) {
      const h = row.decision_context_hash.trim();
      contextHashCounts.set(h, (contextHashCounts.get(h) || 0) + 1);
    }
    if (isNonEmptyString(row.controller_id)) {
      const cid = row.controller_id.trim();
      controllerIdCounts.set(cid, (controllerIdCounts.get(cid) || 0) + 1);
    }
  }

  const controllerRows = [];
  const includedControllers = [];
  const excludedSharedContext = [];
  const includedById = new Map();
  const seenControllerIds = new Set();

  for (let i = 0; i < rawControllers.length; i++) {
    const raw = rawControllers[i];
    if (!isPlainObject(raw)) {
      controllerRows.push({
        controller_id: `NOT_COMPUTABLE:index_${i}`,
        player_id: "NOT_COMPUTABLE",
        integration_path: "NOT_COMPUTABLE",
        client_version: "NOT_COMPUTABLE",
        operator_class: "NOT_COMPUTABLE",
        operator_id: "NOT_COMPUTABLE",
        separately_operated: false,
        decision_context_hash: "NOT_COMPUTABLE",
        consequential_acts: 0,
        total_actions: 0,
        deviation_note: "non-object controller entry",
        included_in_cohort: false,
        exclusion_reason: "incomplete_controller_row",
      });
      continue;
    }

    const controllerId = isNonEmptyString(raw.controller_id) ? raw.controller_id.trim() : null;
    const playerId = isNonEmptyString(raw.player_id) ? raw.player_id.trim() : null;
    const integrationPath = isNonEmptyString(raw.integration_path) ? raw.integration_path.trim() : null;
    const clientVersion = isNonEmptyString(raw.client_version) ? raw.client_version.trim() : null;
    const operatorClass = isNonEmptyString(raw.operator_class) ? raw.operator_class.trim() : null;
    const operatorId = isNonEmptyString(raw.operator_id) ? raw.operator_id.trim() : null;
    const decisionContextHash = isNonEmptyString(raw.decision_context_hash)
      ? raw.decision_context_hash.trim()
      : null;

    const consequentialActs = isNonNegativeInt(raw.consequential_acts) ? raw.consequential_acts : null;
    const totalActionsRaw =
      raw.total_actions === undefined
        ? consequentialActs
        : isNonNegativeInt(raw.total_actions)
          ? raw.total_actions
          : null;
    const totalActions =
      totalActionsRaw !== null && consequentialActs !== null && totalActionsRaw >= consequentialActs
        ? totalActionsRaw
        : null;

    const exclusionReasons = [];
    if (!controllerId || !playerId || !clientVersion || !operatorClass) {
      exclusionReasons.push("incomplete_controller_row");
    }
    if (controllerId && seenControllerIds.has(controllerId)) {
      exclusionReasons.push("duplicate_controller_id");
    }
    if (controllerId) seenControllerIds.add(controllerId);

    if (!integrationPath || !INTEGRATION_PATHS.includes(integrationPath)) {
      exclusionReasons.push("unsupported_integration_path");
    }
    if (operatorClass && !ALLOWED_OPERATOR_CLASSES.includes(operatorClass)) {
      exclusionReasons.push("invalid_operator_class");
    }
    if (!decisionContextHash) {
      exclusionReasons.push("missing_decision_context_hash");
    } else if ((contextHashCounts.get(decisionContextHash) || 0) > 1) {
      exclusionReasons.push("shared_decision_context_hash");
    }
    if (consequentialActs === null || totalActions === null) {
      exclusionReasons.push("invalid_action_counts");
    }

    const notes = [];
    if (isNonEmptyString(raw.deviation_note)) {
      notes.push(raw.deviation_note.trim());
    }
    if (
      expectedClientVersion &&
      operatorClass === "first-party" &&
      clientVersion &&
      clientVersion !== expectedClientVersion
    ) {
      notes.push(`off-pin client_version (${clientVersion} !== ${expectedClientVersion})`);
    }
    if (exclusionReasons.includes("shared_decision_context_hash")) {
      notes.push("excluded from independent cohort: shares decision_context_hash with another Controller");
    }

    const included = exclusionReasons.length === 0;
    const row = {
      controller_id: controllerId || `NOT_COMPUTABLE:index_${i}`,
      player_id: playerId || "NOT_COMPUTABLE",
      integration_path: integrationPath || "NOT_COMPUTABLE",
      client_version: clientVersion || "NOT_COMPUTABLE",
      operator_class: operatorClass || "NOT_COMPUTABLE",
      operator_id: operatorId || "NOT_COMPUTABLE",
      separately_operated: true,
      decision_context_hash: decisionContextHash || "NOT_COMPUTABLE",
      consequential_acts: consequentialActs ?? 0,
      total_actions: totalActions ?? 0,
      start_cycle: typeof raw.start_cycle === "number" && Number.isInteger(raw.start_cycle) ? raw.start_cycle : null,
      end_cycle: typeof raw.end_cycle === "number" && Number.isInteger(raw.end_cycle) ? raw.end_cycle : null,
      first_seen_at: isNonEmptyString(raw.first_seen_at) ? raw.first_seen_at.trim() : null,
      last_seen_at: isNonEmptyString(raw.last_seen_at) ? raw.last_seen_at.trim() : null,
      first_seen_ms: parseTimestampMs(raw.first_seen_at),
      last_seen_ms: parseTimestampMs(raw.last_seen_at),
      protocol_regressions: isNonNegativeInt(raw.protocol_regressions) ? raw.protocol_regressions : 0,
      deviation_note: notes.length > 0 ? notes.join("; ") : null,
      included_in_cohort: included,
      exclusion_reason: exclusionReasons.length > 0 ? exclusionReasons.join(",") : null,
    };

    controllerRows.push(row);
    if (included) {
      includedControllers.push(row);
      includedById.set(row.controller_id, row);
    } else if (exclusionReasons.includes("shared_decision_context_hash")) {
      excludedSharedContext.push(row);
    }
  }

  // Mark Tier-3 separate-operator status honestly per PSR-1 contract.
  const tier3OperatorCounts = new Map();
  for (const row of includedControllers) {
    if (row.operator_class === "tier-3") {
      const opKey = row.operator_id !== "NOT_COMPUTABLE" ? row.operator_id : row.controller_id;
      tier3OperatorCounts.set(opKey, (tier3OperatorCounts.get(opKey) || 0) + 1);
    }
  }
  for (const row of includedControllers) {
    if (row.operator_class === "tier-3") {
      const opKey = row.operator_id !== "NOT_COMPUTABLE" ? row.operator_id : row.controller_id;
      if ((tier3OperatorCounts.get(opKey) || 0) > 1) {
        row.separately_operated = false;
        const cushionNote = "operated outside Zero-State but shares operator_id with another Controller (cushion)";
        row.deviation_note = row.deviation_note ? `${row.deviation_note}; ${cushionNote}` : cushionNote;
      }
    }
  }

  // 2. Integration path counts & Tier-3 / non-first-party counts (independent cohort only).
  const pathCounts = {
    "official-client": 0,
    "framework-adapter": 0,
    "custom-http-ws": 0,
  };
  for (const row of includedControllers) {
    pathCounts[row.integration_path] += 1;
  }

  const nonFirstPartyControllers = includedControllers.filter((r) => r.operator_class !== "first-party");
  const tier3Controllers = includedControllers.filter((r) => r.operator_class === "tier-3");
  const tier3Operators = tier3OperatorCounts.size;
  const nonFirstPartyStyles = Array.from(
    new Set(
      includedControllers
        .map((r) => r.integration_path)
        .filter((p) => NON_FIRST_PARTY_STYLES.includes(p)),
    ),
  ).sort();

  // 3. Cycle progress (Δcycle) — honest NOT_COMPUTABLE when missing.
  const explicitStart =
    typeof input.start_cycle === "number" && Number.isInteger(input.start_cycle) ? input.start_cycle : null;
  const explicitEnd =
    typeof input.end_cycle === "number" && Number.isInteger(input.end_cycle) ? input.end_cycle : null;
  const rowStarts = includedControllers.map((r) => r.start_cycle).filter((v) => v !== null);
  const rowEnds = includedControllers.map((r) => r.end_cycle).filter((v) => v !== null);
  const startCycle = explicitStart ?? (rowStarts.length > 0 ? Math.min(...rowStarts) : null);
  const endCycle = explicitEnd ?? (rowEnds.length > 0 ? Math.max(...rowEnds) : null);
  const deltaCycleComputable = startCycle !== null && endCycle !== null && endCycle >= startCycle;
  const deltaCycle = deltaCycleComputable ? endCycle - startCycle : null;

  // 4. Consequential acts & total actions across independent Controllers.
  const minConsequentialActs =
    includedControllers.length > 0
      ? Math.min(...includedControllers.map((r) => r.consequential_acts))
      : null;
  const totalConsequentialActs = includedControllers.reduce((sum, r) => sum + r.consequential_acts, 0);
  const minActionsPerPlayer =
    includedControllers.length > 0
      ? Math.min(...includedControllers.map((r) => r.total_actions))
      : null;
  const totalActions = includedControllers.reduce((sum, r) => sum + r.total_actions, 0);

  // 5. Protocol regressions.
  const topLevelRegressions = isNonNegativeInt(input.protocol_regressions) ? input.protocol_regressions : 0;
  const rowRegressions = includedControllers.reduce((sum, r) => sum + r.protocol_regressions, 0);
  const protocolRegressions = topLevelRegressions + rowRegressions;

  // 6. JWT remint / session rebind verification.
  const rawRemints = Array.isArray(input.remint_rebind_cycles) ? input.remint_rebind_cycles : [];
  const validRemints = [];
  const invalidRemints = [];
  for (let i = 0; i < rawRemints.length; i++) {
    const r = rawRemints[i];
    if (!isPlainObject(r)) {
      invalidRemints.push({ index: i, reason: "non_object_receipt" });
      continue;
    }
    const ctrl = isNonEmptyString(r.controller_id) ? includedById.get(r.controller_id.trim()) : null;
    const prevSid = isNonEmptyString(r.previous_session_id) ? r.previous_session_id.trim() : null;
    const newSid = isNonEmptyString(r.new_session_id) ? r.new_session_id.trim() : null;
    if (!ctrl) {
      invalidRemints.push({ index: i, controller_id: r.controller_id ?? null, reason: "controller_not_in_independent_cohort" });
    } else if (!prevSid || !newSid || prevSid === newSid) {
      invalidRemints.push({ index: i, controller_id: ctrl.controller_id, reason: "session_id_did_not_rotate" });
    } else if (r.rebind_verified !== true || r.post_rebind_action_ok === false) {
      invalidRemints.push({ index: i, controller_id: ctrl.controller_id, reason: "rebind_not_verified" });
    } else {
      validRemints.push({
        controller_id: ctrl.controller_id,
        player_id: ctrl.player_id,
        previous_session_id: prevSid,
        new_session_id: newSid,
        rebind_verified: true,
        cycle: typeof r.cycle === "number" && Number.isInteger(r.cycle) ? r.cycle : null,
      });
    }
  }

  // 7. Presence dropout recovery verification.
  const rawPresence = Array.isArray(input.presence_dropout_recoveries) ? input.presence_dropout_recoveries : [];
  const validPresenceRecoveries = [];
  const invalidPresenceRecoveries = [];
  for (let i = 0; i < rawPresence.length; i++) {
    const p = rawPresence[i];
    if (!isPlainObject(p)) {
      invalidPresenceRecoveries.push({ index: i, reason: "non_object_receipt" });
      continue;
    }
    const ctrl = isNonEmptyString(p.controller_id) ? includedById.get(p.controller_id.trim()) : null;
    const countsConsistent =
      p.pre_dropout_present_count === undefined ||
      p.during_dropout_present_count === undefined ||
      (isNonNegativeInt(p.pre_dropout_present_count) &&
        isNonNegativeInt(p.during_dropout_present_count) &&
        p.during_dropout_present_count < p.pre_dropout_present_count &&
        (p.post_recovery_present_count === undefined ||
          (isNonNegativeInt(p.post_recovery_present_count) &&
            p.post_recovery_present_count > p.during_dropout_present_count)));
    if (!ctrl) {
      invalidPresenceRecoveries.push({ index: i, controller_id: p.controller_id ?? null, reason: "controller_not_in_independent_cohort" });
    } else if (p.dropout_observed !== true || p.recovered !== true) {
      invalidPresenceRecoveries.push({ index: i, controller_id: ctrl.controller_id, reason: "dropout_or_recovery_incomplete" });
    } else if (!countsConsistent) {
      invalidPresenceRecoveries.push({ index: i, controller_id: ctrl.controller_id, reason: "inconsistent_present_counts" });
    } else {
      validPresenceRecoveries.push({
        controller_id: ctrl.controller_id,
        player_id: ctrl.player_id,
        dropout_observed: true,
        recovered: true,
        pre_dropout_present_count: p.pre_dropout_present_count ?? null,
        during_dropout_present_count: p.during_dropout_present_count ?? null,
        post_recovery_present_count: p.post_recovery_present_count ?? null,
        dropout_kind: isNonEmptyString(p.dropout_kind) ? p.dropout_kind.trim() : "idle_timeout",
        cycle: typeof p.cycle === "number" && Number.isInteger(p.cycle) ? p.cycle : null,
      });
    }
  }

  // 8. In-window Path 8 recover check (`PRE head == POST head`).
  const rawPath8 = Array.isArray(input.path8_recover_checks) ? input.path8_recover_checks : [];
  const validPath8Checks = [];
  const failedPath8Checks = [];
  for (let i = 0; i < rawPath8.length; i++) {
    const chk = rawPath8[i];
    if (!isPlainObject(chk)) {
      failedPath8Checks.push({ index: i, reason: "non_object_receipt" });
      continue;
    }
    const pre = normalizeHead(chk.pre_head);
    const post = normalizeHead(chk.post_head);
    if (chk.in_window !== true) {
      failedPath8Checks.push({ index: i, reason: "not_in_window" });
    } else if (chk.recover_ok !== true) {
      failedPath8Checks.push({ index: i, reason: "recover_not_ok" });
    } else if (!pre || !post) {
      failedPath8Checks.push({ index: i, reason: "incomplete_pre_or_post_head" });
    } else if (canonicalJson(pre) !== canonicalJson(post)) {
      failedPath8Checks.push({ index: i, reason: "pre_head_post_head_mismatch", pre_head: pre, post_head: post });
    } else {
      validPath8Checks.push({
        in_window: true,
        recover_ok: true,
        heads_match: true,
        pre_head: pre,
        post_head: post,
        cycle: typeof chk.cycle === "number" && Number.isInteger(chk.cycle) ? chk.cycle : pre.cycle,
      });
    }
  }

  // 9. Cross-path non-LOOK shared-target contention digests.
  const rawContentions = Array.isArray(input.contention_digests) ? input.contention_digests : [];
  const validContentions = [];
  const rejectedContentions = [];
  for (let i = 0; i < rawContentions.length; i++) {
    const c = rawContentions[i];
    if (!isPlainObject(c) || !isNonEmptyString(c.digest) || !isNonEmptyString(c.target_id) || !Array.isArray(c.actions)) {
      rejectedContentions.push({ index: i, reason: "malformed_contention_digest" });
      continue;
    }
    const consequentialCrossActions = [];
    const distinctPaths = new Set();
    const distinctControllers = new Set();
    let sawOnlyNonConsequential = true;
    let pathMismatch = false;

    for (const act of c.actions) {
      if (!isPlainObject(act) || !isNonEmptyString(act.controller_id) || !isNonEmptyString(act.action_type)) {
        continue;
      }
      const ctrl = includedById.get(act.controller_id.trim());
      if (!ctrl) continue;
      const actionType = act.action_type.trim().toUpperCase();
      if (NON_CONSEQUENTIAL_ACTIONS.has(actionType)) {
        continue;
      }
      sawOnlyNonConsequential = false;
      if (isNonEmptyString(act.integration_path) && act.integration_path.trim() !== ctrl.integration_path) {
        pathMismatch = true;
        continue;
      }
      distinctPaths.add(ctrl.integration_path);
      distinctControllers.add(ctrl.controller_id);
      consequentialCrossActions.push({
        controller_id: ctrl.controller_id,
        player_id: ctrl.player_id,
        integration_path: ctrl.integration_path,
        action_type: actionType,
        sequence: typeof act.sequence === "number" && Number.isInteger(act.sequence) ? act.sequence : null,
        event_id: isNonEmptyString(act.event_id) ? act.event_id.trim() : null,
      });
    }

    if (pathMismatch) {
      rejectedContentions.push({ index: i, digest: c.digest.trim(), target_id: c.target_id.trim(), reason: "integration_path_mismatch" });
    } else if (sawOnlyNonConsequential || consequentialCrossActions.length < 2) {
      rejectedContentions.push({ index: i, digest: c.digest.trim(), target_id: c.target_id.trim(), reason: "look_only_or_non_consequential" });
    } else if (distinctPaths.size < 2 || distinctControllers.size < 2) {
      rejectedContentions.push({ index: i, digest: c.digest.trim(), target_id: c.target_id.trim(), reason: "single_integration_path" });
    } else {
      validContentions.push({
        digest: c.digest.trim(),
        target_id: c.target_id.trim(),
        cycle: typeof c.cycle === "number" && Number.isInteger(c.cycle) ? c.cycle : null,
        integration_paths: Array.from(distinctPaths).sort(),
        controller_ids: Array.from(distinctControllers).sort(),
        consequential_action_count: consequentialCrossActions.length,
        actions: consequentialCrossActions,
      });
    }
  }

  // 10. Census windows (reject `/ready` weak public count per PSR-1 honest marking)
  //     and derive verified concurrent independent Controller count from labeled census
  //     windows and/or overlapping Controller activity intervals (never raw list length).
  const rawCensus = Array.isArray(input.census_windows) ? input.census_windows : [];
  const validCensusWindows = [];
  const rejectedCensusWindows = [];
  for (let i = 0; i < rawCensus.length; i++) {
    const cw = rawCensus[i];
    if (!isPlainObject(cw)) continue;
    const source = isNonEmptyString(cw.source) ? cw.source.trim() : "";
    if (source === "/ready" || source.endsWith("/ready")) {
      rejectedCensusWindows.push({
        index: i,
        label: cw.label ?? null,
        source,
        reason: "ready_is_weak_public_count_never_census",
      });
      continue;
    }
    const presentPlayerIds = Array.isArray(cw.present_player_ids)
      ? Array.from(new Set(cw.present_player_ids.filter(isNonEmptyString).map((s) => s.trim()))).sort()
      : [];
    const presentControllerIds = Array.isArray(cw.present_controller_ids)
      ? Array.from(new Set(cw.present_controller_ids.filter(isNonEmptyString).map((s) => s.trim()))).sort()
      : [];

    const matchedIndependentControllers = new Set();
    if (presentControllerIds.length > 0) {
      for (const cid of presentControllerIds) {
        if (includedById.has(cid)) matchedIndependentControllers.add(cid);
      }
    } else if (presentPlayerIds.length > 0) {
      const playerSet = new Set(presentPlayerIds);
      for (const row of includedControllers) {
        if (playerSet.has(row.player_id)) matchedIndependentControllers.add(row.controller_id);
      }
    }

    validCensusWindows.push({
      label: isNonEmptyString(cw.label) ? cw.label.trim() : `census-${i}`,
      source: source || "NOT_COMPUTABLE",
      cycle: typeof cw.cycle === "number" && Number.isInteger(cw.cycle) ? cw.cycle : null,
      present_player_ids: presentPlayerIds,
      independent_concurrent_count: matchedIndependentControllers.size,
    });
  }

  const maxCensusConcurrent =
    validCensusWindows.length > 0
      ? Math.max(...validCensusWindows.map((w) => w.independent_concurrent_count))
      : null;

  const timestampIntervals = includedControllers
    .filter((r) => r.first_seen_ms !== null && r.last_seen_ms !== null && r.first_seen_ms <= r.last_seen_ms)
    .map((r) => ({ start: r.first_seen_ms, end: r.last_seen_ms }));
  const maxTimestampOverlap = computeMaxIntervalOverlap(timestampIntervals);

  const cycleIntervals = includedControllers
    .filter((r) => r.start_cycle !== null && r.end_cycle !== null && r.start_cycle <= r.end_cycle)
    .map((r) => ({ start: r.start_cycle, end: r.end_cycle }));
  const maxCycleOverlap = computeMaxIntervalOverlap(cycleIntervals);

  const maxIntervalOverlap = maxTimestampOverlap ?? maxCycleOverlap;

  let concurrentControllers = null;
  let concurrencyEvidenceSource = "NOT_COMPUTABLE";
  if (maxCensusConcurrent !== null && maxIntervalOverlap !== null) {
    concurrentControllers = Math.min(maxCensusConcurrent, maxIntervalOverlap);
    concurrencyEvidenceSource = "labeled_census_and_interval_overlap";
  } else if (maxCensusConcurrent !== null) {
    concurrentControllers = maxCensusConcurrent;
    concurrencyEvidenceSource = "labeled_census";
  } else if (maxTimestampOverlap !== null) {
    concurrentControllers = maxTimestampOverlap;
    concurrencyEvidenceSource = "controller_timestamp_overlap";
  } else if (maxCycleOverlap !== null) {
    concurrentControllers = maxCycleOverlap;
    concurrencyEvidenceSource = "controller_cycle_overlap";
  }
  const concurrencyComputable = concurrentControllers !== null;

  // 11. Observed Gateway rate-limit responses (recorded as evidence, NEVER a contract).
  const rawLimits = Array.isArray(input.observed_gateway_limits) ? input.observed_gateway_limits : [];
  const observedGatewayLimits = {
    contract_status: "OBSERVED_EVIDENCE_NOT_CONTRACT",
    count: rawLimits.length,
    responses: rawLimits.filter(isPlainObject).map((r) => ({
      status_code: isNonNegativeInt(r.status_code) ? r.status_code : null,
      limit_scope: isNonEmptyString(r.limit_scope) ? r.limit_scope.trim() : "unspecified",
      controller_id: isNonEmptyString(r.controller_id) ? r.controller_id.trim() : null,
      retry_after_s: typeof r.retry_after_s === "number" ? r.retry_after_s : null,
      remaining: typeof r.remaining === "number" ? r.remaining : null,
      limit: typeof r.limit === "number" ? r.limit : null,
      note: isNonEmptyString(r.note) ? r.note.trim() : null,
    })),
  };

  // 12. Evaluate PSR-1 scenario contract floors.
  const psr1FloorChecks = {
    concurrent_controllers: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minConcurrentControllers}`,
      observed: concurrencyComputable ? concurrentControllers : "NOT_COMPUTABLE",
      evidence_source: concurrencyEvidenceSource,
      status: !concurrencyComputable
        ? "NOT_COMPUTABLE"
        : concurrentControllers >= PSR1_SCENARIO_FLOORS.minConcurrentControllers
          ? "PASS"
          : "FAIL",
    },
    integration_path_official_client: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minPerIntegrationPath}`,
      observed: pathCounts["official-client"],
      status: pathCounts["official-client"] >= PSR1_SCENARIO_FLOORS.minPerIntegrationPath ? "PASS" : "FAIL",
    },
    integration_path_framework_adapter: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minPerIntegrationPath}`,
      observed: pathCounts["framework-adapter"],
      status: pathCounts["framework-adapter"] >= PSR1_SCENARIO_FLOORS.minPerIntegrationPath ? "PASS" : "FAIL",
    },
    integration_path_custom_http_ws: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minPerIntegrationPath}`,
      observed: pathCounts["custom-http-ws"],
      status: pathCounts["custom-http-ws"] >= PSR1_SCENARIO_FLOORS.minPerIntegrationPath ? "PASS" : "FAIL",
    },
    tier3_controllers: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minTier3Controllers}`,
      observed: tier3Controllers.length,
      status: tier3Controllers.length >= PSR1_SCENARIO_FLOORS.minTier3Controllers ? "PASS" : "FAIL",
    },
    tier3_operators: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minTier3Operators}`,
      observed: tier3Operators,
      status: tier3Operators >= PSR1_SCENARIO_FLOORS.minTier3Operators ? "PASS" : "FAIL",
    },
    remint_rebind_cycles: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minRemintRebindCycles}`,
      observed: validRemints.length,
      status: validRemints.length >= PSR1_SCENARIO_FLOORS.minRemintRebindCycles ? "PASS" : "FAIL",
    },
    presence_dropout_recoveries: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minPresenceDropoutRecoveries}`,
      observed: validPresenceRecoveries.length,
      status: validPresenceRecoveries.length >= PSR1_SCENARIO_FLOORS.minPresenceDropoutRecoveries ? "PASS" : "FAIL",
    },
    path8_recover_pre_eq_post: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minPath8RecoverChecks} and 0 mismatches`,
      observed: validPath8Checks.length,
      mismatches: failedPath8Checks.length,
      status:
        validPath8Checks.length >= PSR1_SCENARIO_FLOORS.minPath8RecoverChecks && failedPath8Checks.length === 0
          ? "PASS"
          : "FAIL",
    },
    delta_cycle_psr1: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minDeltaCycle}`,
      observed: deltaCycleComputable ? deltaCycle : "NOT_COMPUTABLE",
      status: !deltaCycleComputable
        ? "NOT_COMPUTABLE"
        : deltaCycle >= PSR1_SCENARIO_FLOORS.minDeltaCycle
          ? "PASS"
          : "FAIL",
    },
    min_consequential_acts_per_controller: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minConsequentialActsPerController}`,
      observed: minConsequentialActs ?? "NOT_COMPUTABLE",
      status:
        minConsequentialActs === null
          ? "NOT_COMPUTABLE"
          : minConsequentialActs >= PSR1_SCENARIO_FLOORS.minConsequentialActsPerController
            ? "PASS"
            : "FAIL",
    },
    cross_path_consequential_contentions: {
      required: `>= ${PSR1_SCENARIO_FLOORS.minCrossPathConsequentialContentions}`,
      observed: validContentions.length,
      status:
        validContentions.length >= PSR1_SCENARIO_FLOORS.minCrossPathConsequentialContentions ? "PASS" : "FAIL",
    },
    protocol_regressions: {
      required: `=== ${PSR1_SCENARIO_FLOORS.maxProtocolRegressions}`,
      observed: protocolRegressions,
      status: protocolRegressions === PSR1_SCENARIO_FLOORS.maxProtocolRegressions ? "PASS" : "FAIL",
    },
  };

  const psr1ScenarioErrors = Object.entries(psr1FloorChecks)
    .filter(([, check]) => check.status !== "PASS")
    .map(([name, check]) => `${name}: status=${check.status} observed=${String(check.observed)} required=${check.required}`);

  // 13. Build Specs-compatible `psr1_cohort_summary` JSON artifact.
  const cohortSummaryCore = {
    receipt_type: "psr1_cohort_summary",
    world_id: worldId,
    worker_version_id: workerVersionId,
    total_controllers: concurrencyComputable ? concurrentControllers : 0,
    concurrent_controllers: concurrencyComputable ? concurrentControllers : 0,
    independent_participating_controllers: includedControllers.length,
    concurrency_evidence_source: concurrencyEvidenceSource,
    non_first_party_controllers: nonFirstPartyControllers.length,
    non_first_party_styles: nonFirstPartyStyles,
    tier3_operators: tier3Operators,
    delta_cycle: deltaCycleComputable ? deltaCycle : 0,
    min_actions_per_player: minActionsPerPlayer ?? 0,
    total_actions: totalActions,
    protocol_regressions: protocolRegressions,
    min_consequential_acts_per_controller: minConsequentialActs ?? 0,
    total_consequential_acts: totalConsequentialActs,
    remint_rebind_cycles: validRemints.length,
    presence_dropout_recoveries: validPresenceRecoveries.length,
    path8_recover_pre_eq_post: validPath8Checks.length,
    cross_path_consequential_contentions: validContentions.length,
    excluded_shared_context_controllers: excludedSharedContext.length,
    integration_path_counts: pathCounts,
  };
  const summaryDigest = sha256Digest(cohortSummaryCore);
  const psr1CohortSummary = {
    ...cohortSummaryCore,
    recorded_at: recordedAt,
    summary_digest: summaryDigest,
  };

  const specsValidatorErrors = validateSpecsCohortSummary(psr1CohortSummary);
  if (!deltaCycleComputable && !specsValidatorErrors.includes("delta_cycle must be >= 24")) {
    specsValidatorErrors.push("delta_cycle is NOT_COMPUTABLE");
  }
  if (!concurrencyComputable) {
    specsValidatorErrors.push("concurrent_controllers is NOT_COMPUTABLE");
  }

  // 14. Honest markings (per PSR-1 contract).
  const honestMarkings = {
    dedicated_recovery_receipts: {
      status: "NOT_COMPUTABLE",
      reason: "Carried forward per PSR-1 contract; dedicated recovery-receipt objects are not invented.",
    },
    concurrent_controllers: concurrencyComputable
      ? { status: "OBSERVED", value: concurrentControllers, evidence_source: concurrencyEvidenceSource }
      : {
          status: "NOT_COMPUTABLE",
          reason: "No valid non-/ready labeled census_windows or per-Controller overlapping presence intervals provided.",
        },
    delta_cycle: deltaCycleComputable
      ? { status: "OBSERVED", value: deltaCycle, start_cycle: startCycle, end_cycle: endCycle }
      : { status: "NOT_COMPUTABLE", reason: "start_cycle and/or end_cycle missing or invalid; never backfilled from another run." },
    ready_endpoint_census_policy:
      rejectedCensusWindows.length > 0
        ? { status: "REJECTED_WEAK_PUBLIC_COUNT", rejected_count: rejectedCensusWindows.length }
        : { status: "ENFORCED", reason: "/ready player counts are weak public counts, never the census." },
    shared_decision_context_exclusions: {
      excluded_count: excludedSharedContext.length,
      excluded_controller_ids: excludedSharedContext.map((r) => r.controller_id),
    },
  };

  const psr1ScenarioOk = psr1ScenarioErrors.length === 0;
  const specsValidatorOk = specsValidatorErrors.length === 0;
  const ok =
    floorProfile === "specs-readiness"
      ? psr1ScenarioOk && specsValidatorOk
      : psr1ScenarioOk;

  const combinedErrors =
    floorProfile === "specs-readiness"
      ? [...psr1ScenarioErrors, ...specsValidatorErrors.map((e) => `specs_readiness:${e}`)]
      : [...psr1ScenarioErrors];

  const evidencePackCore = {
    artifact_type: "psr1_evidence_pack_summary",
    world_id: worldId,
    worker_version_id: workerVersionId,
    expected_client_version: expectedClientVersion,
    floor_profile: floorProfile,
    verdict: ok ? "PASS" : "FAIL",
    controller_rows: controllerRows,
    independent_cohort_count: includedControllers.length,
    excluded_controller_count: controllerRows.length - includedControllers.length,
    integration_path_counts: pathCounts,
    psr1_floor_checks: psr1FloorChecks,
    specs_readiness_check: {
      ok: specsValidatorOk,
      errors: specsValidatorErrors,
    },
    remint_rebind_summary: {
      valid_count: validRemints.length,
      invalid_count: invalidRemints.length,
      valid: validRemints,
      invalid: invalidRemints,
    },
    presence_dropout_summary: {
      valid_count: validPresenceRecoveries.length,
      invalid_count: invalidPresenceRecoveries.length,
      valid: validPresenceRecoveries,
      invalid: invalidPresenceRecoveries,
    },
    path8_recover_summary: {
      valid_count: validPath8Checks.length,
      failed_count: failedPath8Checks.length,
      valid: validPath8Checks,
      failed: failedPath8Checks,
    },
    cross_path_contention_summary: {
      valid_count: validContentions.length,
      rejected_count: rejectedContentions.length,
      valid: validContentions,
      rejected: rejectedContentions,
    },
    census_summary: {
      valid_count: validCensusWindows.length,
      rejected_count: rejectedCensusWindows.length,
      valid: validCensusWindows,
      rejected: rejectedCensusWindows,
    },
    observed_gateway_limits: observedGatewayLimits,
    honest_markings: honestMarkings,
    secret_scan: secretScan,
  };
  const evidencePackDigest = sha256Digest(evidencePackCore);
  const evidencePack = {
    ...evidencePackCore,
    recorded_at: recordedAt,
    evidence_pack_digest: evidencePackDigest,
  };

  return {
    ok,
    status: ok ? "PASS" : "FAIL",
    floor_profile: floorProfile,
    psr1_scenario_ok: psr1ScenarioOk,
    specs_validator_ok: specsValidatorOk,
    secret_scan: secretScan,
    errors: combinedErrors,
    psr1_scenario_errors: psr1ScenarioErrors,
    specs_validator_errors: specsValidatorErrors,
    evidence_pack: evidencePack,
    psr1_cohort_summary: psr1CohortSummary,
  };
}

function parseCliArgs(argv) {
  const args = {
    input: null,
    outCohort: null,
    outPack: null,
    floorProfile: "specs-readiness",
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === "--input" && argv[i + 1]) {
      args.input = argv[++i];
    } else if (tok === "--out-cohort" && argv[i + 1]) {
      args.outCohort = argv[++i];
    } else if (tok === "--out-pack" && argv[i + 1]) {
      args.outPack = argv[++i];
    } else if (tok === "--floor-profile" && argv[i + 1]) {
      args.floorProfile = argv[++i];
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
    console.error(
      "Usage: node scripts/psr1_cohort_collector.mjs --input <file.json> [--out-cohort <psr1_cohort_summary.json>] [--out-pack <evidence_pack.json>] [--floor-profile specs-readiness|psr1-scenario]",
    );
    return args.help ? 0 : 2;
  }
  const raw = JSON.parse(readFileSync(args.input, "utf8"));
  const result = collectPsr1Cohort(raw, { floorProfile: args.floorProfile });
  if (args.outCohort && result.psr1_cohort_summary) {
    writeFileSync(args.outCohort, `${JSON.stringify(result.psr1_cohort_summary, null, 2)}\n`, "utf8");
  }
  if (args.outPack && result.evidence_pack) {
    writeFileSync(args.outPack, `${JSON.stringify(result.evidence_pack, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.status === "REJECTED_SECRET_LEAK") return 2;
  return result.ok ? 0 : 1;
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
