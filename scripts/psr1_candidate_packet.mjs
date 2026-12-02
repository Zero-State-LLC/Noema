#!/usr/bin/env node
/**
 * PSR-1 Candidate Packet Generator & Pre-Flight Validator (Slice N12).
 *
 * Pure deterministic Node.js ESM module + CLI that validates every N12 / PSR-1:66
 * pre-flight requirement before live PSR-1 cohort execution begins, builds
 * deterministic `CANDIDATE.md` and `candidate_manifest.json` artifacts, and
 * cold-verifies an existing candidate packet directory.
 *
 * Enforces:
 *   1. Cohort size >= 6 spanning all 3 required integration paths (>= 2 each):
 *      - `official_client` (official `noema-client` CLI/lib)
 *      - `openai_compatible_or_orin` (OpenAI-compatible / Orin `--independent-mode`)
 *      - `tier3_external` (Tier-3 non-first-party Hermes / OpenClaw / raw REST-WS)
 *   2. Controller independence (PSR-1:66):
 *      - Distinct `controller_id`, `player_id`, `decision_context_hash` (`sha256:<64-hex>`),
 *        and `host_isolation_boundary` across all declared Controllers
 *      - Explicit `shared_host_state === false` and `independent_decision_loop === true`
 *      - >= 2 distinct external Tier-3 operators (distinct from first-party operators)
 *   3. Linked N11 `psr1_tier3_enrollment` receipts:
 *      - >= 2 valid receipts matching declared Tier-3 Controllers (`approver_amr === "admin_session"`,
 *        matching `world_id`, non-empty `enrollment_id` & `player_id`, zero secrets/PII)
 *   4. Planned resilience drills, deep-time floors, and explicit intervention budget:
 *      - `remint_cycles >= 2`, `dropout_recovery_count >= 1`, `path8_recover_in_window === true`
 *        (PRE == POST head verification required), `rate_limit_observation_planned === true`
 *      - `min_delta_cycle >= 24`, `min_actions_per_player >= 20`,
 *        `min_consequential_acts_per_controller >= 3`, `min_total_actions >= 60`
 *      - `max_operator_interventions` non-negative int, `world_reset_forbidden === true`,
 *        `outcome_scripting_forbidden === true`
 *   5. Fail-closed recursive zero-secret guard across inputs, metadata, filenames, and outputs
 *      (never echoes secrets in error messages).
 *
 * CLI usage:
 *   node scripts/psr1_candidate_packet.mjs \
 *     --input <declaration.json> \
 *     [--enrollments <dir-or-json>] \
 *     [--output-dir <dir>]
 *
 * Cold verification usage:
 *   node scripts/psr1_candidate_packet.mjs --verify <packet-dir>
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

export const CANDIDATE_PACKET_SCHEMA_VERSION = "psr1-candidate-packet/1.0";
export const CANONICALIZATION_ID = "noema-jcs/1";
export const ENROLLMENT_RECEIPT_TYPE = "psr1_tier3_enrollment";
export const REQUIRED_APPROVER_AMR = "admin_session";
export const REQUIRED_ENROLLMENT_ROUTE = "device-code:/connect";

export const REQUIRED_INTEGRATION_PATHS = Object.freeze([
  "official_client",
  "openai_compatible_or_orin",
  "tier3_external",
]);

export const COLLECTOR_PATH_BY_CANDIDATE_PATH = Object.freeze({
  official_client: "official-client",
  openai_compatible_or_orin: "framework-adapter",
  tier3_external: "custom-http-ws",
});

export const ALLOWED_OPERATOR_CLASSES = Object.freeze(["first-party", "tier-2", "tier-3"]);
export const ALLOWED_INTEGRATION_STYLES = Object.freeze([
  "official-client",
  "framework-adapter",
  "custom-http-ws",
]);
export const ALLOWED_INTERVENTION_CLASSES = Object.freeze([
  "CONTROL_PLANE",
  "WORLD_OPERATION",
  "EXTERNAL_INPUT",
  "RECOVERY",
]);

export const CANDIDATE_PREFLIGHT_FLOORS = Object.freeze({
  minTotalControllers: 6,
  minPerIntegrationPath: 2,
  minDistinctTier3Operators: 2,
  minLinkedTier3Enrollments: 2,
  minRemintCycles: 2,
  minDropoutRecoveryCount: 1,
  minDeltaCycle: 24,
  minActionsPerPlayer: 20,
  minConsequentialActsPerController: 3,
  minTotalActions: 60,
  maxProtocolRegressions: 0,
});

const SHA256_HEX_RE = /^sha256:[a-fA-F0-9]{64}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_.:/-]+$/;
const FIRST_PARTY_ORG_RE = /^(?:op\.)?zero[-_]?state(?:[-_]?llc)?$/i;

// Fail-closed secret, PII, and host-path guard patterns.
const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "users.noreply.github.com"]);
const FORMAT_CHAR_RE = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

const SENSITIVE_KEY_RE =
  /(?:^|[_.-])(?:owner_id|raw_owner_id|private_inbox|inbox_messages|private_cognition|controller_prompt|system_prompt|hidden_prompt|chain_of_thought|latent_activations|direct_message_body|raw_email|user_email|operator_email|token|tokens|secret|secrets|bearer|authorization|password|passwd|api_key|apikey|private_key|connect_code|device_code|access_token|refresh_token|session_cookie|cookie|credential|credentials)(?:$|[_.-])/i;

const FILENAME_SENSITIVE_RE =
  /(?:^|[_./-])(?:token|tokens|secret|secrets|bearer|password|passwd|credential|credentials|private[_-]?key|owner[_-]?id|connect[_-]?code|device[_-]?code)(?:$|[_./-])/i;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]{6,})?\b/;
const NMA_TOKEN_RE = /(?:^|[^A-Za-z0-9])(?:nma_[A-Za-z0-9_-]{4,}|noema_(?:live|secret|tok)[A-Za-z0-9_-]{4,})/i;
const BEARER_RE = /\bbearer\s+[A-Za-z0-9._~+/=-]{4,}/i;
const AUTH_HEADER_RE = /\bauthorization\s*:/i;
const CREDENTIAL_HEADER_RE = /\b(?:x-api-key|x-noema-admin-token|cookie)\s*:/i;
const INLINE_SECRET_RE =
  /(?:token_hash|connect_code|device_code|access_token|refresh_token|api_key|apikey|client_secret|signing_secret|secret|password|passwd|noema\.play\.token|owner_id|raw_owner_id)\s*[:=]\s*\S+/i;
const PROVIDER_TOKEN_RE =
  /(?:^|[^A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{8,}|sk_(?:live|test)_[A-Za-z0-9_-]{8,}|rk_(?:live|test)_[A-Za-z0-9_-]{8,}|whsec_[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|sb_[A-Za-z0-9_-]{10,}|sbp_[A-Za-z0-9_-]{10,}|re_[A-Za-z0-9_-]{12,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[0-9A-Za-z-]{10,}|glpat-[A-Za-z0-9_-]{12,}|npm_[A-Za-z0-9]{12,})\b/;
const PEM_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const URL_BASIC_AUTH_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@[^\s/]+/i;
const URL_SECRET_PARAM_RE = /[?&](?:token|access_token|refresh_token|api_key|apikey|secret|password|sig|signature|x-amz-signature)=[^&#\s]+/i;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const HOST_PATH_RE =
  /(?:^|[\s"'(=:,])(?:\/(?:home|Users|root|var|etc|tmp|private\/var|Volumes)\/[^\s"'`<>|]+|[A-Za-z]:\\(?:Users|Windows|Program Files)\\[^\s"'`<>|]+)/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeInt(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function sortKeysDeep(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => sortKeysDeep(item));
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) continue;
    out[key] = sortKeysDeep(value[key]);
  }
  return out;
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

export function serializeCanonicalPrettyJson(value) {
  return `${JSON.stringify(sortKeysDeep(value), null, 2)}\n`;
}

export function sha256Digest(value) {
  const hash = createHash("sha256").update(canonicalJson(value)).digest("hex");
  return `sha256:${hash}`;
}

export function sha256Bytes(bufferOrString) {
  const hash = createHash("sha256").update(bufferOrString).digest("hex");
  return `sha256:${hash}`;
}

function normalizedTextViews(text) {
  const nfkc = text.normalize("NFKC");
  const stripped = nfkc.replace(FORMAT_CHAR_RE, "");
  const spaced = nfkc.replace(FORMAT_CHAR_RE, " ");
  const views = new Set([text, nfkc, stripped, spaced]);
  return Array.from(views);
}

function detectStringSecretRules(text) {
  if (typeof text !== "string" || text.length === 0) return [];
  const rules = new Set();
  for (const view of normalizedTextViews(text)) {
    if (JWT_RE.test(view)) rules.add("jwt_token");
    if (NMA_TOKEN_RE.test(view)) rules.add("nma_token");
    if (BEARER_RE.test(view)) rules.add("bearer_token");
    if (AUTH_HEADER_RE.test(view)) rules.add("authorization_header");
    if (CREDENTIAL_HEADER_RE.test(view)) rules.add("credential_header");
    if (INLINE_SECRET_RE.test(view)) rules.add("inline_secret_assignment");
    if (PROVIDER_TOKEN_RE.test(view)) rules.add("provider_api_token");
    if (PEM_KEY_RE.test(view)) rules.add("pem_private_key");
    if (URL_BASIC_AUTH_RE.test(view)) rules.add("url_basic_auth");
    if (URL_SECRET_PARAM_RE.test(view)) rules.add("url_secret_param");
    if (HOST_PATH_RE.test(view)) rules.add("host_path");

    EMAIL_RE.lastIndex = 0;
    let match;
    while ((match = EMAIL_RE.exec(view)) !== null) {
      const domain = match[1].toLowerCase();
      if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
        rules.add("private_email");
        break;
      }
    }
  }
  return Array.from(rules).sort();
}

export function containsSensitivePattern(text) {
  return detectStringSecretRules(text).length > 0;
}

/**
 * Recursive fail-closed secret, PII, and host-path scanner.
 * Returns ONLY `{ rule, path }` entries and NEVER echoes secret values or sensitive keys.
 */
export function findSecretViolations(node, rootLabel = "$") {
  const findings = [];

  function walk(value, currentPath) {
    if (value === null || value === undefined) return;
    if (typeof value === "string") {
      const rules = detectStringSecretRules(value);
      for (const rule of rules) {
        findings.push({ rule, path: currentPath });
      }
      return;
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        walk(value[i], `${currentPath}[${i}]`);
      }
      return;
    }
    if (typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        const keyRules = detectStringSecretRules(key);
        if (keyRules.length > 0) {
          for (const rule of keyRules) {
            findings.push({ rule: `key_${rule}`, path: `${currentPath}.[redacted_key]` });
          }
          walk(child, `${currentPath}.[redacted_key]`);
          continue;
        }
        const childPath = `${currentPath}.${key}`;
        if (SENSITIVE_KEY_RE.test(key)) {
          findings.push({ rule: "sensitive_key", path: `${currentPath}.[redacted_key]` });
        }
        walk(child, childPath);
      }
    }
  }

  walk(node, rootLabel);
  return findings;
}

function scanFilenameForSecrets(name, label = "filename") {
  const findings = [];
  if (typeof name !== "string" || name.length === 0) return findings;
  const rules = detectStringSecretRules(name);
  for (const rule of rules) {
    findings.push({ rule: `filename_${rule}`, path: label });
  }
  if (FILENAME_SENSITIVE_RE.test(name)) {
    findings.push({ rule: "sensitive_filename", path: label });
  }
  return findings;
}

/**
 * Fail-closed recursive zero-secret assertion.
 * Throws an Error naming only rule + path (NEVER echoing secret values).
 */
export function assertZeroSecrets(value, label = "$") {
  const findings = findSecretViolations(value, label);
  if (findings.length > 0) {
    const summary = findings.map((f) => `${f.rule}@${f.path}`).join(", ");
    throw new Error(`Zero-secret guard rejected ${label}: ${summary}`);
  }
  return {
    clean: true,
    finding_count: 0,
    findings: [],
  };
}

function extractEnrollmentsArg(declaration, enrollmentsOrOptions) {
  if (Array.isArray(enrollmentsOrOptions)) {
    return {
      enrollments: enrollmentsOrOptions,
      enrollmentFilenames: [],
    };
  }
  if (isPlainObject(enrollmentsOrOptions)) {
    const enrollments = Array.isArray(enrollmentsOrOptions.enrollments)
      ? enrollmentsOrOptions.enrollments
      : Array.isArray(declaration?.enrollment_receipts)
        ? declaration.enrollment_receipts
        : Array.isArray(declaration?.tier3_enrollment_receipts)
          ? declaration.tier3_enrollment_receipts
          : [];
    const enrollmentFilenames = Array.isArray(enrollmentsOrOptions.enrollmentFilenames)
      ? enrollmentsOrOptions.enrollmentFilenames
      : [];
    return { enrollments, enrollmentFilenames };
  }
  if (Array.isArray(declaration?.enrollment_receipts)) {
    return { enrollments: declaration.enrollment_receipts, enrollmentFilenames: [] };
  }
  if (Array.isArray(declaration?.tier3_enrollment_receipts)) {
    return { enrollments: declaration.tier3_enrollment_receipts, enrollmentFilenames: [] };
  }
  return { enrollments: [], enrollmentFilenames: [] };
}

function normalizeIsoOrDeclaredAt(declaration) {
  const raw = declaration.declared_at ?? declaration.recorded_at ?? null;
  if (raw === null || raw === undefined) {
    return { ok: true, value: "UNSPECIFIED_PREFLIGHT" };
  }
  if (!isNonEmptyString(raw)) {
    return { ok: false, error: "declared_at must be a non-empty ISO-8601 UTC timestamp string" };
  }
  const trimmed = raw.trim();
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: "declared_at must be a valid ISO-8601 timestamp" };
  }
  return { ok: true, value: trimmed };
}

function escapeMdCell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function shortDigestPrefix(digest) {
  if (!isNonEmptyString(digest)) return "NOT_COMPUTABLE";
  const trimmed = digest.trim();
  if (trimmed.startsWith("sha256:") && trimmed.length >= 23) {
    return `${trimmed.slice(0, 23)}...`;
  }
  return trimmed.slice(0, 20);
}

/**
 * Validate a PSR-1 N12 candidate declaration and linked N11 Tier-3 enrollment receipts.
 *
 * @param {Record<string, any>} declaration
 * @param {Array<Record<string, any>> | { enrollments?: Array<Record<string, any>>, enrollmentFilenames?: string[] }} [enrollmentsOrOptions]
 */
export function validatePsr1CandidateDeclaration(declaration, enrollmentsOrOptions) {
  const { enrollments, enrollmentFilenames } = extractEnrollmentsArg(declaration, enrollmentsOrOptions);

  // 1. Fail-closed recursive secret scan BEFORE any structural interpretation.
  const secretFindings = [
    ...findSecretViolations(declaration, "$.declaration"),
    ...findSecretViolations(enrollments, "$.enrollments"),
  ];
  for (let i = 0; i < enrollmentFilenames.length; i += 1) {
    secretFindings.push(...scanFilenameForSecrets(enrollmentFilenames[i], `$.enrollment_files[${i}]`));
  }

  if (secretFindings.length > 0) {
    const secretScan = {
      clean: false,
      finding_count: secretFindings.length,
      findings: secretFindings,
    };
    return {
      ok: false,
      status: "REJECTED_SECRET_LEAK",
      secret_scan: secretScan,
      errors: secretFindings.map((f) => `secret_leak_detected:${f.rule}@${f.path}`),
      checks: /** @type {Record<string, any>} */ ({
        leak_guard: {
          status: "FAIL",
          finding_count: secretFindings.length,
        },
      }),
      normalized: null,
    };
  }

  const secretScan = {
    clean: true,
    finding_count: 0,
    findings: [],
  };

  if (!isPlainObject(declaration)) {
    return {
      ok: false,
      status: "FAIL",
      secret_scan: secretScan,
      errors: ["declaration must be a JSON object"],
      checks: /** @type {Record<string, any>} */ ({
        leak_guard: { status: "PASS", finding_count: 0 },
      }),
      normalized: null,
    };
  }

  /** @type {string[]} */
  const errors = [];

  // 2. Top-level candidate metadata.
  const candidateId = isNonEmptyString(declaration.candidate_id) ? declaration.candidate_id.trim() : null;
  if (!candidateId || !SAFE_ID_RE.test(candidateId)) {
    errors.push("candidate_id must be a non-empty safe identifier");
  }
  const worldId = isNonEmptyString(declaration.world_id) ? declaration.world_id.trim() : null;
  if (!worldId) {
    errors.push("world_id must be a non-empty string");
  }
  const workerVersionId = isNonEmptyString(declaration.worker_version_id)
    ? declaration.worker_version_id.trim()
    : null;
  if (!workerVersionId) {
    errors.push("worker_version_id must be a non-empty string");
  }
  const rawClientPin = declaration.official_client_pin ?? declaration.expected_client_version ?? declaration.client_pin;
  const officialClientPin = isNonEmptyString(rawClientPin) ? rawClientPin.trim() : null;
  if (!officialClientPin) {
    errors.push("official_client_pin must be a non-empty string (e.g. 'noema-client==0.3.3')");
  }
  const serverOrigin = isNonEmptyString(declaration.server_origin) ? declaration.server_origin.trim() : null;
  const trackingIssue = isNonEmptyString(declaration.tracking_issue) ? declaration.tracking_issue.trim() : null;
  const campaignDate = isNonEmptyString(declaration.campaign_date) ? declaration.campaign_date.trim() : null;

  const declaredAtResult = normalizeIsoOrDeclaredAt(declaration);
  if (!declaredAtResult.ok && declaredAtResult.error) {
    errors.push(declaredAtResult.error);
  }
  const declaredAt = declaredAtResult.ok && declaredAtResult.value ? declaredAtResult.value : "UNSPECIFIED_PREFLIGHT";

  // 3. Controllers validation (cohort size, 3-path coverage, PSR-1:66 independence).
  const rawControllers = Array.isArray(declaration.controllers) ? declaration.controllers : null;
  if (!rawControllers) {
    errors.push("controllers must be an array");
  }

  const pathCounts = {
    official_client: 0,
    openai_compatible_or_orin: 0,
    tier3_external: 0,
  };

  const seenControllerIds = new Set();
  const seenPlayerIds = new Set();
  const seenContextHashes = new Set();
  const seenHostBoundaries = new Set();

  let duplicateControllerIdCount = 0;
  let duplicatePlayerIdCount = 0;
  let duplicateContextHashCount = 0;
  let invalidContextHashCount = 0;
  let duplicateHostBoundaryCount = 0;
  let sharedHostStateViolations = 0;
  let nonIndependentLoopViolations = 0;
  let unsupportedPathCount = 0;
  let invalidTier3OperatorAttributionCount = 0;

  const normalizedControllers = [];
  const firstPartyOperators = new Set();
  const firstPartyOrgs = new Set();
  const tier3Operators = new Set();
  const tier3ControllerOrgs = new Set();
  const tier3OperatorControllerCounts = new Map();

  if (rawControllers) {
    for (let i = 0; i < rawControllers.length; i += 1) {
      const raw = rawControllers[i];
      if (!isPlainObject(raw)) {
        errors.push(`controllers[${i}] must be an object`);
        continue;
      }

      const controllerId = isNonEmptyString(raw.controller_id) ? raw.controller_id.trim() : null;
      const playerId = isNonEmptyString(raw.player_id) ? raw.player_id.trim() : null;
      const integrationPath = isNonEmptyString(raw.integration_path) ? raw.integration_path.trim() : null;
      const clientVersion = isNonEmptyString(raw.client_version) ? raw.client_version.trim() : null;
      const operatorClass = isNonEmptyString(raw.operator_class) ? raw.operator_class.trim() : null;
      const operatorIdRaw = raw.operator_id ?? raw.operator_org;
      const operatorId = isNonEmptyString(operatorIdRaw) ? operatorIdRaw.trim() : null;
      const explicitOperatorOrg = isNonEmptyString(raw.operator_org) ? raw.operator_org.trim() : null;
      const operatorOrg = explicitOperatorOrg;
      const hostIsolationBoundary = isNonEmptyString(raw.host_isolation_boundary)
        ? raw.host_isolation_boundary.trim()
        : null;
      const decisionContextHashRaw = isNonEmptyString(raw.decision_context_hash)
        ? raw.decision_context_hash.trim()
        : null;
      const integrationStyleRaw = isNonEmptyString(raw.integration_style) ? raw.integration_style.trim() : null;
      const enrollmentIdRef = isNonEmptyString(raw.enrollment_id) ? raw.enrollment_id.trim() : null;
      const notes = isNonEmptyString(raw.notes) ? raw.notes.trim() : null;

      if (!controllerId) {
        errors.push(`controllers[${i}].controller_id must be a non-empty string`);
      } else if (seenControllerIds.has(controllerId)) {
        duplicateControllerIdCount += 1;
        errors.push(`controllers[${i}].controller_id is duplicated: ${controllerId}`);
      } else {
        seenControllerIds.add(controllerId);
      }

      if (!playerId) {
        errors.push(`controllers[${i}].player_id must be a non-empty string`);
      } else if (seenPlayerIds.has(playerId)) {
        duplicatePlayerIdCount += 1;
        errors.push(`controllers[${i}].player_id is duplicated: ${playerId}`);
      } else {
        seenPlayerIds.add(playerId);
      }

      if (!integrationPath || !REQUIRED_INTEGRATION_PATHS.includes(integrationPath)) {
        unsupportedPathCount += 1;
        errors.push(
          `controllers[${i}].integration_path must be one of ${REQUIRED_INTEGRATION_PATHS.join(", ")}`,
        );
      } else {
        pathCounts[integrationPath] += 1;
      }

      if (!clientVersion) {
        errors.push(`controllers[${i}].client_version must be a non-empty string`);
      }

      if (!operatorClass || !ALLOWED_OPERATOR_CLASSES.includes(operatorClass)) {
        errors.push(
          `controllers[${i}].operator_class must be one of ${ALLOWED_OPERATOR_CLASSES.join(", ")}`,
        );
      }

      if (!operatorId) {
        errors.push(`controllers[${i}].operator_id must be a non-empty string`);
      }

      if (integrationStyleRaw && !ALLOWED_INTEGRATION_STYLES.includes(integrationStyleRaw)) {
        errors.push(
          `controllers[${i}].integration_style must be one of ${ALLOWED_INTEGRATION_STYLES.join(", ")}`,
        );
      }

      // PSR-1:66 strict decision_context_hash validation (`sha256:<64-hex>`, zero duplicates).
      let normalizedContextHash = null;
      if (!decisionContextHashRaw || !SHA256_HEX_RE.test(decisionContextHashRaw)) {
        invalidContextHashCount += 1;
        errors.push(
          `controllers[${i}].decision_context_hash must match sha256:<64-hex> (PSR-1:66)`,
        );
      } else {
        normalizedContextHash = `sha256:${decisionContextHashRaw.slice(7).toLowerCase()}`;
        if (seenContextHashes.has(normalizedContextHash)) {
          duplicateContextHashCount += 1;
          errors.push(
            `controllers[${i}].decision_context_hash is duplicated across Controllers (PSR-1:66)`,
          );
        } else {
          seenContextHashes.add(normalizedContextHash);
        }
      }

      // PSR-1:66 explicit shared_host_state: false & independent_decision_loop: true.
      if (raw.shared_host_state !== false) {
        sharedHostStateViolations += 1;
        errors.push(`controllers[${i}].shared_host_state must be explicitly false (PSR-1:66)`);
      }
      if (raw.independent_decision_loop !== true) {
        nonIndependentLoopViolations += 1;
        errors.push(`controllers[${i}].independent_decision_loop must be explicitly true (PSR-1:66)`);
      }

      // Distinct host isolation boundary across all Controllers.
      if (!hostIsolationBoundary) {
        errors.push(`controllers[${i}].host_isolation_boundary must be a non-empty string (PSR-1:66)`);
      } else {
        const boundaryKey = hostIsolationBoundary.toLowerCase();
        if (seenHostBoundaries.has(boundaryKey)) {
          duplicateHostBoundaryCount += 1;
          errors.push(
            `controllers[${i}].host_isolation_boundary is duplicated across Controllers (PSR-1:66)`,
          );
        } else {
          seenHostBoundaries.add(boundaryKey);
        }
      }

      // Operator attribution checks.
      if (integrationPath === "tier3_external") {
        if (operatorClass !== "tier-3") {
          invalidTier3OperatorAttributionCount += 1;
          errors.push(`controllers[${i}] on tier3_external must declare operator_class='tier-3'`);
        }
        if (operatorId) {
          const opLower = operatorId.toLowerCase();
          if (FIRST_PARTY_ORG_RE.test(operatorId) || (operatorOrg && FIRST_PARTY_ORG_RE.test(operatorOrg))) {
            invalidTier3OperatorAttributionCount += 1;
            errors.push(`controllers[${i}] on tier3_external cannot attribute to first-party Zero-State operator`);
          } else {
            tier3Operators.add(opLower);
            if (operatorOrg) {
              tier3ControllerOrgs.add(operatorOrg.toLowerCase());
            }
            tier3OperatorControllerCounts.set(opLower, (tier3OperatorControllerCounts.get(opLower) || 0) + 1);
          }
        }
      } else if (operatorClass === "first-party") {
        if (operatorId) firstPartyOperators.add(operatorId.toLowerCase());
        if (operatorOrg) firstPartyOrgs.add(operatorOrg.toLowerCase());
      }

      const collectorPath =
        integrationPath === "tier3_external" &&
        (integrationStyleRaw === "framework-adapter" || integrationStyleRaw === "custom-http-ws")
          ? integrationStyleRaw
          : integrationPath
            ? COLLECTOR_PATH_BY_CANDIDATE_PATH[integrationPath]
            : "NOT_COMPUTABLE";

      normalizedControllers.push({
        controller_id: controllerId || `INVALID_INDEX_${i}`,
        player_id: playerId || `INVALID_PLAYER_${i}`,
        integration_path: integrationPath || "INVALID",
        integration_style: collectorPath,
        collector_integration_path: collectorPath,
        client_version: clientVersion || "INVALID",
        operator_class: operatorClass || "INVALID",
        operator_id: operatorId || "INVALID",
        operator_org: operatorOrg,
        host_isolation_boundary: hostIsolationBoundary || "INVALID",
        decision_context_hash: normalizedContextHash || "INVALID",
        shared_host_state: typeof raw.shared_host_state === "boolean" ? raw.shared_host_state : null,
        independent_decision_loop:
          typeof raw.independent_decision_loop === "boolean" ? raw.independent_decision_loop : null,
        enrollment_id: enrollmentIdRef,
        separately_operated: true,
        notes,
      });
    }
  }

  // Ensure no Tier-3 operator or org collides with a first-party operator identifier or org.
  for (const op of tier3Operators) {
    if (firstPartyOperators.has(op)) {
      invalidTier3OperatorAttributionCount += 1;
      errors.push(`tier3_external operator '${op}' collides with a first-party operator_id`);
    }
  }
  for (const org of tier3ControllerOrgs) {
    if (firstPartyOrgs.has(org) || firstPartyOperators.has(org)) {
      invalidTier3OperatorAttributionCount += 1;
      errors.push(`tier3_external operator_org '${org}' collides with a first-party operator`);
    }
  }

  // Honest separately_operated marking for optional Tier-3 cushion controllers.
  for (const ctrl of normalizedControllers) {
    if (ctrl.integration_path === "tier3_external") {
      const count = tier3OperatorControllerCounts.get(ctrl.operator_id.toLowerCase()) || 0;
      if (count > 1) {
        ctrl.separately_operated = false;
      }
    }
  }

  const totalControllers = normalizedControllers.length;
  if (totalControllers < CANDIDATE_PREFLIGHT_FLOORS.minTotalControllers) {
    errors.push(
      `cohort must declare >= ${CANDIDATE_PREFLIGHT_FLOORS.minTotalControllers} Controllers (got ${totalControllers})`,
    );
  }
  for (const reqPath of REQUIRED_INTEGRATION_PATHS) {
    if (pathCounts[reqPath] < CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath) {
      errors.push(
        `integration path '${reqPath}' must declare >= ${CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath} Controllers (got ${pathCounts[reqPath]})`,
      );
    }
  }
  if (tier3Operators.size < CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators) {
    errors.push(
      `tier3_external must span >= ${CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators} distinct external Tier-3 operators (got ${tier3Operators.size})`,
    );
  }

  // 4. Linked N11 Tier-3 Enrollment Receipt verification.
  const tier3ControllersByPlayerId = new Map();
  for (const ctrl of normalizedControllers) {
    if (ctrl.integration_path === "tier3_external") {
      tier3ControllersByPlayerId.set(ctrl.player_id, ctrl);
    }
  }

  const normalizedEnrollments = [];
  const seenEnrollmentIds = new Set();
  const seenEnrollmentPlayerIds = new Set();
  const matchedTier3PlayerIds = new Set();
  const matchedTier3ReceiptOperators = new Set();
  const matchedTier3ReceiptOrgs = new Set();
  let invalidEnrollmentCount = 0;

  if (!Array.isArray(enrollments)) {
    invalidEnrollmentCount += 1;
    errors.push("enrollments must be an array of psr1_tier3_enrollment receipt objects");
  } else {
    for (let i = 0; i < enrollments.length; i += 1) {
      const receipt = enrollments[i];
      if (!isPlainObject(receipt)) {
        invalidEnrollmentCount += 1;
        errors.push(`enrollments[${i}] must be a JSON object`);
        continue;
      }

      const receiptErrors = [];
      if (receipt.receipt_type !== ENROLLMENT_RECEIPT_TYPE) {
        receiptErrors.push(`receipt_type must be '${ENROLLMENT_RECEIPT_TYPE}'`);
      }
      if (receipt.approver_amr !== REQUIRED_APPROVER_AMR) {
        receiptErrors.push(`approver_amr must be '${REQUIRED_APPROVER_AMR}'`);
      }

      const enrollmentId = isNonEmptyString(receipt.enrollment_id) ? receipt.enrollment_id.trim() : null;
      if (!enrollmentId) {
        receiptErrors.push("enrollment_id must be a non-empty string");
      } else if (seenEnrollmentIds.has(enrollmentId)) {
        receiptErrors.push(`duplicate enrollment_id: ${enrollmentId}`);
      }

      const playerId = isNonEmptyString(receipt.player_id) ? receipt.player_id.trim() : null;
      if (!playerId) {
        receiptErrors.push("player_id must be a non-empty string");
      } else if (seenEnrollmentPlayerIds.has(playerId)) {
        receiptErrors.push(`duplicate enrollment receipt for player_id: ${playerId}`);
      }

      const receiptWorldId = isNonEmptyString(receipt.world_id) ? receipt.world_id.trim() : null;
      if (!receiptWorldId) {
        receiptErrors.push("world_id must be a non-empty string");
      } else if (worldId && receiptWorldId !== worldId) {
        receiptErrors.push(`world_id '${receiptWorldId}' does not match candidate world_id '${worldId}'`);
      }

      if (receipt.operator_tier !== undefined && receipt.operator_tier !== 3) {
        receiptErrors.push("operator_tier must be 3");
      }
      if (receipt.enrollment_route !== undefined && receipt.enrollment_route !== REQUIRED_ENROLLMENT_ROUTE) {
        receiptErrors.push(`enrollment_route must be '${REQUIRED_ENROLLMENT_ROUTE}'`);
      }
      if (receipt.first_observe_ok !== undefined && receipt.first_observe_ok !== true) {
        receiptErrors.push("first_observe_ok must be true");
      }
      if (
        receipt.worker_version_id !== undefined &&
        (!isNonEmptyString(receipt.worker_version_id) ||
          (workerVersionId && receipt.worker_version_id.trim() !== workerVersionId))
      ) {
        receiptErrors.push("worker_version_id does not match candidate worker_version_id");
      }

      let receiptBindingDigest = null;
      if (receipt.binding_digest !== undefined && receipt.binding_digest !== null) {
        if (!isNonEmptyString(receipt.binding_digest) || !SHA256_HEX_RE.test(receipt.binding_digest.trim())) {
          receiptErrors.push("binding_digest must match sha256:<64-hex>");
        } else {
          receiptBindingDigest = `sha256:${receipt.binding_digest.trim().slice(7).toLowerCase()}`;
        }
      }

      let receiptContextHash = null;
      if (receipt.decision_context_hash !== undefined && receipt.decision_context_hash !== null) {
        if (
          !isNonEmptyString(receipt.decision_context_hash) ||
          !SHA256_HEX_RE.test(receipt.decision_context_hash.trim())
        ) {
          receiptErrors.push("decision_context_hash must match sha256:<64-hex>");
        } else {
          receiptContextHash = `sha256:${receipt.decision_context_hash.trim().slice(7).toLowerCase()}`;
        }
      }

      const receiptOperatorOrg = isNonEmptyString(receipt.operator_org) ? receipt.operator_org.trim() : null;
      const receiptOperatorId = isNonEmptyString(receipt.operator_id) ? receipt.operator_id.trim() : null;
      const receiptAttribution = receiptOperatorOrg || receiptOperatorId;
      if (receipt.operator_org !== undefined && !receiptOperatorOrg) {
        receiptErrors.push("operator_org must be a non-empty string when provided");
      }
      if (receipt.operator_id !== undefined && !receiptOperatorId) {
        receiptErrors.push("operator_id must be a non-empty string when provided");
      }
      if (!receiptAttribution) {
        receiptErrors.push("operator_org (or operator_id) must be a non-empty string");
      } else {
        const attrLower = receiptAttribution.toLowerCase();
        if (
          FIRST_PARTY_ORG_RE.test(receiptAttribution) ||
          firstPartyOperators.has(attrLower) ||
          firstPartyOrgs.has(attrLower)
        ) {
          receiptErrors.push("receipt operator attribution cannot belong to a first-party operator");
        }
      }

      const matchedCtrl = playerId ? tier3ControllersByPlayerId.get(playerId) : null;
      if (!matchedCtrl) {
        receiptErrors.push(
          `player_id '${playerId || "MISSING"}' does not match any declared tier3_external Controller`,
        );
      } else {
        if (
          isNonEmptyString(receipt.controller_id) &&
          receipt.controller_id.trim() !== matchedCtrl.controller_id
        ) {
          receiptErrors.push(
            `controller_id '${receipt.controller_id.trim()}' does not match declared Controller '${matchedCtrl.controller_id}'`,
          );
        }
        if (matchedCtrl.enrollment_id && enrollmentId && matchedCtrl.enrollment_id !== enrollmentId) {
          receiptErrors.push(
            `enrollment_id '${enrollmentId}' does not match declared Controller enrollment_id '${matchedCtrl.enrollment_id}'`,
          );
        }
        if (receiptContextHash && matchedCtrl.decision_context_hash !== receiptContextHash) {
          receiptErrors.push("receipt decision_context_hash does not match declared Controller decision_context_hash");
        }
        if (
          receiptOperatorOrg &&
          matchedCtrl.operator_org &&
          receiptOperatorOrg.toLowerCase() !== matchedCtrl.operator_org.toLowerCase()
        ) {
          receiptErrors.push(
            `operator_org '${receiptOperatorOrg}' does not match declared Controller operator_org '${matchedCtrl.operator_org}'`,
          );
        }
        if (
          receiptOperatorId &&
          receiptOperatorId.toLowerCase() !== matchedCtrl.operator_id.toLowerCase()
        ) {
          receiptErrors.push(
            `operator_id '${receiptOperatorId}' does not match declared Controller operator_id '${matchedCtrl.operator_id}'`,
          );
        }
      }

      if (receiptErrors.length > 0) {
        invalidEnrollmentCount += 1;
        for (const err of receiptErrors) {
          errors.push(`enrollments[${i}]: ${err}`);
        }
        continue;
      }

      seenEnrollmentIds.add(enrollmentId);
      seenEnrollmentPlayerIds.add(playerId);
      matchedTier3PlayerIds.add(playerId);
      matchedTier3ReceiptOperators.add(matchedCtrl.operator_id.toLowerCase());
      matchedTier3ReceiptOrgs.add(receiptAttribution.toLowerCase());

      // Back-fill linked enrollment_id on the normalized Tier-3 controller if omitted on controller row.
      if (!matchedCtrl.enrollment_id) {
        matchedCtrl.enrollment_id = enrollmentId;
      }

      normalizedEnrollments.push({
        receipt_type: ENROLLMENT_RECEIPT_TYPE,
        enrollment_id: enrollmentId,
        controller_id: isNonEmptyString(receipt.controller_id)
          ? receipt.controller_id.trim()
          : matchedCtrl.controller_id,
        player_id: playerId,
        world_id: receiptWorldId,
        worker_version_id: isNonEmptyString(receipt.worker_version_id)
          ? receipt.worker_version_id.trim()
          : workerVersionId || "NOT_COMPUTABLE",
        operator_tier: 3,
        operator_org: receiptAttribution,
        approver_amr: REQUIRED_APPROVER_AMR,
        enrollment_route: isNonEmptyString(receipt.enrollment_route)
          ? receipt.enrollment_route.trim()
          : REQUIRED_ENROLLMENT_ROUTE,
        client_package: isNonEmptyString(receipt.client_package)
          ? receipt.client_package.trim()
          : officialClientPin || "NOT_COMPUTABLE",
        first_observe_ok: receipt.first_observe_ok === undefined ? true : receipt.first_observe_ok === true,
        binding_digest: receiptBindingDigest,
        decision_context_hash: receiptContextHash || matchedCtrl.decision_context_hash,
        recorded_at: isNonEmptyString(receipt.recorded_at) ? receipt.recorded_at.trim() : null,
      });
    }
  }

  const missingTier3Enrollments = [];
  for (const [playerId, ctrl] of tier3ControllersByPlayerId.entries()) {
    if (!matchedTier3PlayerIds.has(playerId)) {
      missingTier3Enrollments.push(ctrl.controller_id);
      errors.push(
        `declared tier3_external Controller '${ctrl.controller_id}' (${playerId}) is missing a linked psr1_tier3_enrollment receipt`,
      );
    }
  }

  if (normalizedEnrollments.length < CANDIDATE_PREFLIGHT_FLOORS.minLinkedTier3Enrollments) {
    errors.push(
      `at least ${CANDIDATE_PREFLIGHT_FLOORS.minLinkedTier3Enrollments} valid linked psr1_tier3_enrollment receipts are required (got ${normalizedEnrollments.length})`,
    );
  }
  const distinctEnrolledTier3Operators = Math.min(
    matchedTier3ReceiptOperators.size,
    matchedTier3ReceiptOrgs.size,
  );
  if (matchedTier3ReceiptOperators.size < CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators) {
    errors.push(
      `linked psr1_tier3_enrollment receipts must cover >= ${CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators} distinct external Tier-3 operators (got ${matchedTier3ReceiptOperators.size})`,
    );
  }
  if (matchedTier3ReceiptOrgs.size < CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators) {
    errors.push(
      `linked psr1_tier3_enrollment receipts must cover >= ${CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators} distinct external Tier-3 operator_org values (got ${matchedTier3ReceiptOrgs.size})`,
    );
  }

  // 5. Planned resilience drills.
  const rawDrills = isPlainObject(declaration.planned_drills) ? declaration.planned_drills : null;
  if (!rawDrills) {
    errors.push("planned_drills must be an object");
  }
  const remintCycles =
    rawDrills && isNonNegativeInt(rawDrills.remint_cycles) ? rawDrills.remint_cycles : null;
  const dropoutRecoveryCount =
    rawDrills && isNonNegativeInt(rawDrills.dropout_recovery_count)
      ? rawDrills.dropout_recovery_count
      : null;
  const path8RecoverInWindow = rawDrills ? rawDrills.path8_recover_in_window === true : false;
  const path8PreEqPostRequired =
    rawDrills && rawDrills.path8_pre_eq_post_required !== undefined
      ? rawDrills.path8_pre_eq_post_required === true
      : path8RecoverInWindow;
  const rateLimitObservationPlanned = rawDrills
    ? rawDrills.rate_limit_observation_planned === true
    : false;

  if (remintCycles === null || remintCycles < CANDIDATE_PREFLIGHT_FLOORS.minRemintCycles) {
    errors.push(
      `planned_drills.remint_cycles must be an integer >= ${CANDIDATE_PREFLIGHT_FLOORS.minRemintCycles}`,
    );
  }
  if (
    dropoutRecoveryCount === null ||
    dropoutRecoveryCount < CANDIDATE_PREFLIGHT_FLOORS.minDropoutRecoveryCount
  ) {
    errors.push(
      `planned_drills.dropout_recovery_count must be an integer >= ${CANDIDATE_PREFLIGHT_FLOORS.minDropoutRecoveryCount}`,
    );
  }
  if (!path8RecoverInWindow) {
    errors.push(
      "planned_drills.path8_recover_in_window must be true (PRE == POST head verification required)",
    );
  }
  if (
    rawDrills &&
    rawDrills.path8_pre_eq_post_required !== undefined &&
    rawDrills.path8_pre_eq_post_required !== true
  ) {
    errors.push(
      "planned_drills.path8_pre_eq_post_required must be boolean true when provided (PRE == POST head verification required)",
    );
  }
  if (!rateLimitObservationPlanned) {
    errors.push("planned_drills.rate_limit_observation_planned must be true");
  }

  // 6. Target deep-time & action floors.
  const rawFloors = isPlainObject(declaration.target_floors) ? declaration.target_floors : null;
  if (!rawFloors) {
    errors.push("target_floors must be an object");
  }
  const minDeltaCycle =
    rawFloors && isNonNegativeInt(rawFloors.min_delta_cycle) ? rawFloors.min_delta_cycle : null;
  const minActionsPerPlayer =
    rawFloors && isNonNegativeInt(rawFloors.min_actions_per_player)
      ? rawFloors.min_actions_per_player
      : null;
  const minConsequentialActsPerController =
    rawFloors && isNonNegativeInt(rawFloors.min_consequential_acts_per_controller)
      ? rawFloors.min_consequential_acts_per_controller
      : null;
  const minTotalActions =
    rawFloors && isNonNegativeInt(rawFloors.min_total_actions) ? rawFloors.min_total_actions : null;
  const maxProtocolRegressions =
    rawFloors && rawFloors.max_protocol_regressions !== undefined
      ? rawFloors.max_protocol_regressions
      : 0;

  if (minDeltaCycle === null || minDeltaCycle < CANDIDATE_PREFLIGHT_FLOORS.minDeltaCycle) {
    errors.push(
      `target_floors.min_delta_cycle must be an integer >= ${CANDIDATE_PREFLIGHT_FLOORS.minDeltaCycle}`,
    );
  }
  if (
    minActionsPerPlayer === null ||
    minActionsPerPlayer < CANDIDATE_PREFLIGHT_FLOORS.minActionsPerPlayer
  ) {
    errors.push(
      `target_floors.min_actions_per_player must be an integer >= ${CANDIDATE_PREFLIGHT_FLOORS.minActionsPerPlayer}`,
    );
  }
  if (
    minConsequentialActsPerController === null ||
    minConsequentialActsPerController < CANDIDATE_PREFLIGHT_FLOORS.minConsequentialActsPerController
  ) {
    errors.push(
      `target_floors.min_consequential_acts_per_controller must be an integer >= ${CANDIDATE_PREFLIGHT_FLOORS.minConsequentialActsPerController}`,
    );
  }
  if (minTotalActions === null || minTotalActions < CANDIDATE_PREFLIGHT_FLOORS.minTotalActions) {
    errors.push(
      `target_floors.min_total_actions must be an integer >= ${CANDIDATE_PREFLIGHT_FLOORS.minTotalActions}`,
    );
  }
  if (
    minActionsPerPlayer !== null &&
    minConsequentialActsPerController !== null &&
    minConsequentialActsPerController > minActionsPerPlayer
  ) {
    errors.push(
      "target_floors.min_consequential_acts_per_controller cannot exceed target_floors.min_actions_per_player",
    );
  }
  if (maxProtocolRegressions !== CANDIDATE_PREFLIGHT_FLOORS.maxProtocolRegressions) {
    errors.push("target_floors.max_protocol_regressions must be 0");
  }

  // 7. Explicit intervention budget.
  const rawBudget = isPlainObject(declaration.intervention_budget)
    ? declaration.intervention_budget
    : null;
  if (!rawBudget) {
    errors.push("intervention_budget must be an object");
  }
  const maxOperatorInterventions =
    rawBudget && isNonNegativeInt(rawBudget.max_operator_interventions)
      ? rawBudget.max_operator_interventions
      : null;
  const worldResetForbidden = rawBudget ? rawBudget.world_reset_forbidden === true : false;
  const outcomeScriptingForbidden = rawBudget ? rawBudget.outcome_scripting_forbidden === true : false;
  let allowedClasses = [...ALLOWED_INTERVENTION_CLASSES];
  if (rawBudget && rawBudget.allowed_classes !== undefined) {
    if (
      !Array.isArray(rawBudget.allowed_classes) ||
      rawBudget.allowed_classes.length === 0 ||
      !rawBudget.allowed_classes.every(
        (c) => isNonEmptyString(c) && ALLOWED_INTERVENTION_CLASSES.includes(c.trim()),
      )
    ) {
      errors.push(
        `intervention_budget.allowed_classes must be a non-empty subset of ${ALLOWED_INTERVENTION_CLASSES.join(", ")}`,
      );
    } else {
      allowedClasses = Array.from(new Set(rawBudget.allowed_classes.map((c) => c.trim()))).sort();
    }
  } else {
    allowedClasses.sort();
  }
  const budgetNotes = rawBudget && isNonEmptyString(rawBudget.notes) ? rawBudget.notes.trim() : null;

  if (maxOperatorInterventions === null) {
    errors.push("intervention_budget.max_operator_interventions must be a non-negative integer");
  }
  if (!worldResetForbidden) {
    errors.push("intervention_budget.world_reset_forbidden must be explicitly true");
  }
  if (!outcomeScriptingForbidden) {
    errors.push("intervention_budget.outcome_scripting_forbidden must be explicitly true");
  }

  // Sort controllers and linked enrollments deterministically for canonical digests.
  const sortedControllers = [...normalizedControllers].sort((a, b) =>
    a.controller_id.localeCompare(b.controller_id),
  );
  const sortedEnrollments = [...normalizedEnrollments].sort(
    (a, b) =>
      a.enrollment_id.localeCompare(b.enrollment_id) || a.player_id.localeCompare(b.player_id),
  );

  // Build structured pre-flight checks table.
  const cohortCoverageOk =
    totalControllers >= CANDIDATE_PREFLIGHT_FLOORS.minTotalControllers &&
    REQUIRED_INTEGRATION_PATHS.every(
      (p) => pathCounts[p] >= CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath,
    ) &&
    unsupportedPathCount === 0;

  const controllerIndependenceOk =
    totalControllers > 0 &&
    duplicateControllerIdCount === 0 &&
    duplicatePlayerIdCount === 0 &&
    duplicateContextHashCount === 0 &&
    invalidContextHashCount === 0 &&
    duplicateHostBoundaryCount === 0 &&
    sharedHostStateViolations === 0 &&
    nonIndependentLoopViolations === 0 &&
    invalidTier3OperatorAttributionCount === 0 &&
    tier3Operators.size >= CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators;

  const tier3EnrollmentsOk =
    invalidEnrollmentCount === 0 &&
    missingTier3Enrollments.length === 0 &&
    sortedEnrollments.length >= CANDIDATE_PREFLIGHT_FLOORS.minLinkedTier3Enrollments &&
    distinctEnrolledTier3Operators >= CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators;

  const plannedDrillsOk =
    remintCycles !== null &&
    remintCycles >= CANDIDATE_PREFLIGHT_FLOORS.minRemintCycles &&
    dropoutRecoveryCount !== null &&
    dropoutRecoveryCount >= CANDIDATE_PREFLIGHT_FLOORS.minDropoutRecoveryCount &&
    path8RecoverInWindow === true &&
    path8PreEqPostRequired === true &&
    rateLimitObservationPlanned === true;

  const targetFloorsOk =
    minDeltaCycle !== null &&
    minDeltaCycle >= CANDIDATE_PREFLIGHT_FLOORS.minDeltaCycle &&
    minActionsPerPlayer !== null &&
    minActionsPerPlayer >= CANDIDATE_PREFLIGHT_FLOORS.minActionsPerPlayer &&
    minConsequentialActsPerController !== null &&
    minConsequentialActsPerController >= CANDIDATE_PREFLIGHT_FLOORS.minConsequentialActsPerController &&
    minTotalActions !== null &&
    minTotalActions >= CANDIDATE_PREFLIGHT_FLOORS.minTotalActions &&
    minConsequentialActsPerController <= minActionsPerPlayer &&
    maxProtocolRegressions === CANDIDATE_PREFLIGHT_FLOORS.maxProtocolRegressions;

  const interventionBudgetOk =
    maxOperatorInterventions !== null &&
    worldResetForbidden === true &&
    outcomeScriptingForbidden === true &&
    !errors.some((e) => e.startsWith("intervention_budget."));

  /** @type {Record<string, any>} */
  const checks = {
    leak_guard: {
      status: "PASS",
      finding_count: 0,
    },
    cohort_size_and_3path_coverage: {
      status: cohortCoverageOk ? "PASS" : "FAIL",
      total_controllers: totalControllers,
      required_total: CANDIDATE_PREFLIGHT_FLOORS.minTotalControllers,
      required_per_path: CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath,
      path_counts: { ...pathCounts },
    },
    controller_independence_psr1_66: {
      status: controllerIndependenceOk ? "PASS" : "FAIL",
      distinct_controller_ids: seenControllerIds.size,
      distinct_player_ids: seenPlayerIds.size,
      distinct_decision_context_hashes: seenContextHashes.size,
      distinct_host_isolation_boundaries: seenHostBoundaries.size,
      distinct_tier3_operators: tier3Operators.size,
      shared_host_state_violations: sharedHostStateViolations,
      non_independent_loop_violations: nonIndependentLoopViolations,
    },
    linked_tier3_enrollment_receipts: {
      status: tier3EnrollmentsOk ? "PASS" : "FAIL",
      valid_receipt_count: sortedEnrollments.length,
      required_receipt_count: CANDIDATE_PREFLIGHT_FLOORS.minLinkedTier3Enrollments,
      distinct_enrolled_tier3_operators: distinctEnrolledTier3Operators,
      distinct_enrolled_tier3_orgs: matchedTier3ReceiptOrgs.size,
      missing_controller_ids: missingTier3Enrollments.sort(),
      required_approver_amr: REQUIRED_APPROVER_AMR,
    },
    planned_resilience_drills: {
      status: plannedDrillsOk ? "PASS" : "FAIL",
      remint_cycles: remintCycles,
      dropout_recovery_count: dropoutRecoveryCount,
      path8_recover_in_window: path8RecoverInWindow,
      path8_pre_eq_post_required: path8PreEqPostRequired,
      rate_limit_observation_planned: rateLimitObservationPlanned,
    },
    target_deep_time_floors: {
      status: targetFloorsOk ? "PASS" : "FAIL",
      min_delta_cycle: minDeltaCycle,
      min_actions_per_player: minActionsPerPlayer,
      min_consequential_acts_per_controller: minConsequentialActsPerController,
      min_total_actions: minTotalActions,
      max_protocol_regressions: maxProtocolRegressions,
    },
    intervention_budget: {
      status: interventionBudgetOk ? "PASS" : "FAIL",
      max_operator_interventions: maxOperatorInterventions,
      world_reset_forbidden: worldResetForbidden,
      outcome_scripting_forbidden: outcomeScriptingForbidden,
      allowed_classes: allowedClasses,
    },
  };

  const allChecksPass = Object.values(checks).every((c) => c.status === "PASS");
  if (!allChecksPass && errors.length === 0) {
    errors.push("one or more pre-flight checks did not pass");
  }
  const ok = errors.length === 0 && allChecksPass;

  const normalized = {
    candidate_id: candidateId,
    world_id: worldId,
    worker_version_id: workerVersionId,
    official_client_pin: officialClientPin,
    declared_at: declaredAt,
    server_origin: serverOrigin,
    tracking_issue: trackingIssue,
    campaign_date: campaignDate,
    controllers: sortedControllers,
    linked_tier3_enrollments: sortedEnrollments,
    planned_drills: {
      remint_cycles: remintCycles,
      dropout_recovery_count: dropoutRecoveryCount,
      path8_recover_in_window: path8RecoverInWindow,
      path8_pre_eq_post_required: path8PreEqPostRequired,
      rate_limit_observation_planned: rateLimitObservationPlanned,
      rate_limit_contract_status: "OBSERVED_EVIDENCE_NOT_CONTRACT",
    },
    target_floors: {
      min_delta_cycle: minDeltaCycle,
      min_actions_per_player: minActionsPerPlayer,
      min_consequential_acts_per_controller: minConsequentialActsPerController,
      min_total_actions: minTotalActions,
      max_protocol_regressions: maxProtocolRegressions,
    },
    intervention_budget: {
      max_operator_interventions: maxOperatorInterventions,
      world_reset_forbidden: worldResetForbidden,
      outcome_scripting_forbidden: outcomeScriptingForbidden,
      allowed_classes: allowedClasses,
      notes: budgetNotes,
    },
  };

  return {
    ok,
    status: ok ? "PASS" : "FAIL",
    secret_scan: secretScan,
    errors,
    checks,
    normalized,
  };
}

function buildCandidateCore(validation) {
  const { normalized, checks } = validation;
  const declarationDigest = sha256Digest(normalized);

  const cohortSummary = {
    total_controllers: normalized.controllers.length,
    path_counts: { ...checks.cohort_size_and_3path_coverage.path_counts },
    distinct_decision_context_hashes: checks.controller_independence_psr1_66.distinct_decision_context_hashes,
    distinct_host_isolation_boundaries: checks.controller_independence_psr1_66.distinct_host_isolation_boundaries,
    distinct_tier3_operators: checks.controller_independence_psr1_66.distinct_tier3_operators,
    linked_tier3_enrollment_count: normalized.linked_tier3_enrollments.length,
    mcp_excluded: true,
  };

  const honestMarkings = {
    claim_state: "DECLARED",
    verdict_status: "NOT_COMPUTABLE",
    verdict_reason:
      "Pre-flight candidate declaration only; PSR-1 PASS requires live cohort execution, receipts, and human-yes.",
    dedicated_recovery_receipts: "NOT_COMPUTABLE",
    ready_endpoint_policy: "WEAK_PUBLIC_COUNT_NEVER_CENSUS",
    gateway_limits_policy: "OBSERVED_EVIDENCE_NOT_CONTRACT",
  };

  const core = {
    schema_version: CANDIDATE_PACKET_SCHEMA_VERSION,
    canonicalization: CANONICALIZATION_ID,
    candidate_id: normalized.candidate_id,
    world_id: normalized.world_id,
    worker_version_id: normalized.worker_version_id,
    official_client_pin: normalized.official_client_pin,
    declared_at: normalized.declared_at,
    server_origin: normalized.server_origin,
    tracking_issue: normalized.tracking_issue,
    campaign_date: normalized.campaign_date,
    declaration_digest: declarationDigest,
    cohort_summary: cohortSummary,
    controllers: normalized.controllers,
    linked_tier3_enrollments: normalized.linked_tier3_enrollments,
    planned_drills: normalized.planned_drills,
    target_floors: normalized.target_floors,
    intervention_budget: normalized.intervention_budget,
    checks,
    honest_markings: honestMarkings,
    leak_guard_scan: {
      clean: validation.secret_scan.clean,
      finding_count: validation.secret_scan.finding_count,
    },
  };

  const candidateDigest = sha256Digest(core);
  return { core, declarationDigest, candidateDigest };
}

/**
 * Render deterministic human-readable `CANDIDATE.md` ready for
 * `Noema/docs/evidence/psr1-<date>/CANDIDATE.md`.
 */
export function renderCandidateMarkdown(packetOrManifest) {
  const manifest =
    isPlainObject(packetOrManifest) && isPlainObject(packetOrManifest.manifest)
      ? packetOrManifest.manifest
      : packetOrManifest;

  if (!isPlainObject(manifest)) {
    throw new Error("renderCandidateMarkdown requires a valid candidate packet or manifest object");
  }

  const lines = [];
  lines.push(`# PSR-1 Candidate Declaration — \`${manifest.candidate_id}\``);
  lines.push("");
  lines.push(
    "> **State:** `DECLARED` (Pre-Flight Packet · NOT a `PASS` verdict). Generated deterministically by `scripts/psr1_candidate_packet.mjs` (`psr1-candidate-packet/1.0`). Adds no gameplay verbs, event types, or industries (`OD-07` Hard Semantic Freeze).",
  );
  lines.push("");

  lines.push("## 1. Candidate Pins & Digests");
  lines.push("");
  lines.push("| Field | Value |");
  lines.push("|---|---|");
  lines.push(`| \`schema_version\` | \`${escapeMdCell(manifest.schema_version)}\` |`);
  lines.push(`| \`candidate_id\` | \`${escapeMdCell(manifest.candidate_id)}\` |`);
  lines.push(`| \`world_id\` | \`${escapeMdCell(manifest.world_id)}\` |`);
  lines.push(`| \`worker_version_id\` | \`${escapeMdCell(manifest.worker_version_id)}\` |`);
  lines.push(`| \`official_client_pin\` | \`${escapeMdCell(manifest.official_client_pin)}\` |`);
  lines.push(`| \`declared_at\` | \`${escapeMdCell(manifest.declared_at)}\` |`);
  if (manifest.server_origin) {
    lines.push(`| \`server_origin\` | \`${escapeMdCell(manifest.server_origin)}\` |`);
  }
  if (manifest.tracking_issue) {
    lines.push(`| \`tracking_issue\` | \`${escapeMdCell(manifest.tracking_issue)}\` |`);
  }
  if (manifest.campaign_date) {
    lines.push(`| \`campaign_date\` | \`${escapeMdCell(manifest.campaign_date)}\` |`);
  }
  lines.push(`| \`declaration_digest\` | \`${escapeMdCell(manifest.declaration_digest)}\` |`);
  lines.push(`| \`candidate_digest\` | \`${escapeMdCell(manifest.candidate_digest)}\` |`);
  lines.push("");

  lines.push("## 2. Cohort Path Coverage & Independence (`PSR-1:66`)");
  lines.push("");
  const summary = manifest.cohort_summary;
  lines.push("| Dimension | Declared | Floor | Status |");
  lines.push("|---|---|---|---|");
  lines.push(
    `| Total independent Controllers | ${summary.total_controllers} | >= ${CANDIDATE_PREFLIGHT_FLOORS.minTotalControllers} | \`${manifest.checks.cohort_size_and_3path_coverage.status}\` |`,
  );
  lines.push(
    `| Path 1: \`official_client\` | ${summary.path_counts.official_client} | >= ${CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath} | \`${summary.path_counts.official_client >= CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath ? "PASS" : "FAIL"}\` |`,
  );
  lines.push(
    `| Path 2: \`openai_compatible_or_orin\` | ${summary.path_counts.openai_compatible_or_orin} | >= ${CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath} | \`${summary.path_counts.openai_compatible_or_orin >= CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath ? "PASS" : "FAIL"}\` |`,
  );
  lines.push(
    `| Path 3: \`tier3_external\` | ${summary.path_counts.tier3_external} | >= ${CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath} | \`${summary.path_counts.tier3_external >= CANDIDATE_PREFLIGHT_FLOORS.minPerIntegrationPath ? "PASS" : "FAIL"}\` |`,
  );
  lines.push(
    `| Distinct \`decision_context_hash\` | ${summary.distinct_decision_context_hashes} | == ${summary.total_controllers} (zero duplicates) | \`${manifest.checks.controller_independence_psr1_66.status}\` |`,
  );
  lines.push(
    `| Distinct \`host_isolation_boundary\` | ${summary.distinct_host_isolation_boundaries} | == ${summary.total_controllers} (zero shared host state) | \`${manifest.checks.controller_independence_psr1_66.status}\` |`,
  );
  lines.push(
    `| Distinct external Tier-3 operators | ${summary.distinct_tier3_operators} | >= ${CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators} | \`${summary.distinct_tier3_operators >= CANDIDATE_PREFLIGHT_FLOORS.minDistinctTier3Operators ? "PASS" : "FAIL"}\` |`,
  );
  lines.push(
    `| Linked N11 Tier-3 enrollment receipts | ${summary.linked_tier3_enrollment_count} | >= ${CANDIDATE_PREFLIGHT_FLOORS.minLinkedTier3Enrollments} (\`approver_amr=admin_session\`) | \`${manifest.checks.linked_tier3_enrollment_receipts.status}\` |`,
  );
  lines.push("");

  lines.push("## 3. Declared Cohort Table");
  lines.push("");
  lines.push(
    "| Controller ID | Player ID | Path | Operator Class | Operator ID | Host Isolation Boundary | Client Version | `decision_context_hash` Prefix | Shared Host State | Independent Loop | Linked Enrollment ID |",
  );
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const ctrl of manifest.controllers) {
    lines.push(
      `| \`${escapeMdCell(ctrl.controller_id)}\` | \`${escapeMdCell(ctrl.player_id)}\` | \`${escapeMdCell(ctrl.integration_path)}\` | \`${escapeMdCell(ctrl.operator_class)}\` | \`${escapeMdCell(ctrl.operator_id)}\` | \`${escapeMdCell(ctrl.host_isolation_boundary)}\` | \`${escapeMdCell(ctrl.client_version)}\` | \`${escapeMdCell(shortDigestPrefix(ctrl.decision_context_hash))}\` | \`${String(ctrl.shared_host_state)}\` | \`${String(ctrl.independent_decision_loop)}\` | ${ctrl.enrollment_id ? `\`${escapeMdCell(ctrl.enrollment_id)}\`` : "—"} |`,
    );
  }
  lines.push("");

  lines.push("## 4. Linked N11 Tier-3 Enrollment Receipts");
  lines.push("");
  lines.push(
    "| Enrollment ID | Controller ID | Player ID | Operator Org | World ID | `approver_amr` | Route | Binding Digest Prefix |",
  );
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const rec of manifest.linked_tier3_enrollments) {
    lines.push(
      `| \`${escapeMdCell(rec.enrollment_id)}\` | \`${escapeMdCell(rec.controller_id)}\` | \`${escapeMdCell(rec.player_id)}\` | \`${escapeMdCell(rec.operator_org)}\` | \`${escapeMdCell(rec.world_id)}\` | \`${escapeMdCell(rec.approver_amr)}\` | \`${escapeMdCell(rec.enrollment_route)}\` | ${rec.binding_digest ? `\`${escapeMdCell(shortDigestPrefix(rec.binding_digest))}\`` : "—"} |`,
    );
  }
  lines.push("");

  lines.push("## 5. Planned Resilience Drills & Target Floors");
  lines.push("");
  const drills = manifest.planned_drills;
  const floors = manifest.target_floors;
  lines.push("### Resilience Drill Plan");
  lines.push("");
  lines.push(`- **JWT remint / session rebind cycles:** \`${drills.remint_cycles}\` (floor: \`>= ${CANDIDATE_PREFLIGHT_FLOORS.minRemintCycles}\`)`);
  lines.push(`- **Presence dropout recoveries:** \`${drills.dropout_recovery_count}\` (floor: \`>= ${CANDIDATE_PREFLIGHT_FLOORS.minDropoutRecoveryCount}\`)`);
  lines.push(
    `- **In-window Path 8 recover drill:** \`${String(drills.path8_recover_in_window)}\` — **PRE head == POST head verification required** (\`path8_pre_eq_post_required=${String(drills.path8_pre_eq_post_required)}\`)`,
  );
  lines.push(
    `- **Gateway rate-limit observation planned:** \`${String(drills.rate_limit_observation_planned)}\` (\`OBSERVED_EVIDENCE_NOT_CONTRACT\`)`,
  );
  lines.push("");

  lines.push("### Target Deep-Time & Action Floors");
  lines.push("");
  lines.push(`- **Deep Time progress (\`min_delta_cycle\`):** \`>= ${floors.min_delta_cycle}\` (Specs #422 floor: \`>= ${CANDIDATE_PREFLIGHT_FLOORS.minDeltaCycle}\`)`);
  lines.push(`- **Minimum actions per Player (\`min_actions_per_player\`):** \`>= ${floors.min_actions_per_player}\` (floor: \`>= ${CANDIDATE_PREFLIGHT_FLOORS.minActionsPerPlayer}\`)`);
  lines.push(`- **Minimum consequential acts per Controller (\`min_consequential_acts_per_controller\`):** \`>= ${floors.min_consequential_acts_per_controller}\` (floor: \`>= ${CANDIDATE_PREFLIGHT_FLOORS.minConsequentialActsPerController}\`)`);
  lines.push(`- **Minimum total cohort actions (\`min_total_actions\`):** \`>= ${floors.min_total_actions}\` (floor: \`>= ${CANDIDATE_PREFLIGHT_FLOORS.minTotalActions}\`)`);
  lines.push(`- **Protocol regressions allowed (\`max_protocol_regressions\`):** \`${floors.max_protocol_regressions}\``);
  lines.push("");

  lines.push("## 6. Intervention Budget & Integrity Guardrails");
  lines.push("");
  const budget = manifest.intervention_budget;
  lines.push(`- **Max operator interventions (\`max_operator_interventions\`):** \`${budget.max_operator_interventions}\``);
  lines.push(`- **World reset forbidden (\`world_reset_forbidden\`):** \`${String(budget.world_reset_forbidden)}\``);
  lines.push(`- **Outcome scripting forbidden (\`outcome_scripting_forbidden\`):** \`${String(budget.outcome_scripting_forbidden)}\``);
  lines.push(`- **Allowed intervention classes:** ${budget.allowed_classes.map((c) => `\`${escapeMdCell(c)}\``).join(", ")}`);
  if (budget.notes) {
    lines.push(`- **Budget notes:** ${escapeMdCell(budget.notes)}`);
  }
  lines.push("");

  lines.push("## 7. Honest Markings & Explicit Non-Claims");
  lines.push("");
  lines.push("- **Claim state:** `DECLARED` pre-flight packet; document existence promotes nothing and is NOT a `PASS` verdict.");
  lines.push("- **Dedicated recovery-receipt objects:** remain `NOT_COMPUTABLE` (carried forward per PSR-1 contract; not invented).");
  lines.push("- **Census ground truth:** `/ready` player counts are weak public counts, never the census.");
  lines.push("- **MCP exclusion:** MCP is excluded from PSR-1.");
  lines.push("- **Zero-secret verification:** Recursive secret, PII, and host-path scan passed with `0` findings.");
  lines.push("");
  lines.push(`<!-- candidate_digest:${manifest.candidate_digest} -->`);
  lines.push("");

  return lines.join("\n");
}

/**
 * Validate and build a deterministic PSR-1 candidate packet (`CANDIDATE.md` + `candidate_manifest.json`).
 */
export function buildPsr1CandidatePacket(declaration, enrollmentsOrOptions) {
  const validation = validatePsr1CandidateDeclaration(declaration, enrollmentsOrOptions);
  if (!validation.ok) {
    return {
      ok: false,
      status: validation.status,
      errors: validation.errors,
      checks: validation.checks,
      secret_scan: validation.secret_scan,
      candidate_digest: null,
      declaration_digest: null,
      markdown_digest: null,
      manifest: null,
      markdown: null,
    };
  }

  const { core, declarationDigest, candidateDigest } = buildCandidateCore(validation);
  const preliminaryManifest = {
    ...core,
    candidate_digest: candidateDigest,
  };
  const markdown = renderCandidateMarkdown(preliminaryManifest);
  const markdownDigest = sha256Bytes(markdown);

  const manifest = sortKeysDeep({
    ...core,
    candidate_digest: candidateDigest,
    markdown_digest: markdownDigest,
  });

  // Fail-closed zero-secret verification over rendered outputs as well.
  const outputSecretFindings = [
    ...findSecretViolations(manifest, "$.output.candidate_manifest"),
    ...findSecretViolations(markdown, "$.output.CANDIDATE_md"),
  ];
  if (outputSecretFindings.length > 0) {
    return {
      ok: false,
      status: "REJECTED_SECRET_LEAK",
      errors: outputSecretFindings.map((f) => `secret_leak_detected:${f.rule}@${f.path}`),
      checks: {
        ...validation.checks,
        leak_guard: {
          status: "FAIL",
          finding_count: outputSecretFindings.length,
        },
      },
      secret_scan: {
        clean: false,
        finding_count: outputSecretFindings.length,
        findings: outputSecretFindings,
      },
      candidate_digest: null,
      declaration_digest: null,
      markdown_digest: null,
      manifest: null,
      markdown: null,
    };
  }

  return {
    ok: true,
    status: "PASS",
    errors: [],
    checks: validation.checks,
    secret_scan: validation.secret_scan,
    candidate_digest: candidateDigest,
    declaration_digest: declarationDigest,
    markdown_digest: markdownDigest,
    manifest,
    markdown,
  };
}

/**
 * Write validated `CANDIDATE.md` and `candidate_manifest.json` to `outputDir`.
 */
export function writePsr1CandidatePacket(packet, outputDir) {
  if (!packet || packet.ok !== true || !packet.manifest || typeof packet.markdown !== "string") {
    throw new Error("Cannot write candidate packet: packet validation did not pass");
  }
  assertZeroSecrets(packet.manifest, "$.write.candidate_manifest");
  assertZeroSecrets(packet.markdown, "$.write.CANDIDATE_md");

  mkdirSync(outputDir, { recursive: true });
  const manifestPath = join(outputDir, "candidate_manifest.json");
  const markdownPath = join(outputDir, "CANDIDATE.md");
  const manifestText = serializeCanonicalPrettyJson(packet.manifest);
  assertZeroSecrets(manifestText, "$.write.candidate_manifest_text");

  writeFileSync(manifestPath, manifestText, "utf8");
  writeFileSync(markdownPath, packet.markdown, "utf8");
  return {
    manifest_path: manifestPath,
    markdown_path: markdownPath,
  };
}

/**
 * Cold-verify an existing PSR-1 candidate packet directory (`candidate_manifest.json` + `CANDIDATE.md`).
 */
export function verifyPsr1CandidatePacketDir(packetDir) {
  const errors = [];
  const secretFindings = [];

  if (!isNonEmptyString(packetDir) || !existsSync(packetDir)) {
    return {
      ok: false,
      status: "FAIL",
      errors: ["packet directory does not exist"],
      secret_scan: { clean: true, finding_count: 0, findings: [] },
      digests: null,
    };
  }

  let dirStat;
  try {
    dirStat = statSync(packetDir);
  } catch {
    return {
      ok: false,
      status: "FAIL",
      errors: ["packet directory could not be inspected"],
      secret_scan: { clean: true, finding_count: 0, findings: [] },
      digests: null,
    };
  }
  if (!dirStat.isDirectory()) {
    return {
      ok: false,
      status: "FAIL",
      errors: ["verify target must be a directory"],
      secret_scan: { clean: true, finding_count: 0, findings: [] },
      digests: null,
    };
  }

  // Scan every filename and text file inside the packet directory (recursively) for secrets/PII.
  // Always use index-based redacted labels so credential-bearing filenames are NEVER echoed in findings or logs.
  let entryCounter = 0;
  function scanDirEntries(dir) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const label = `packet_file[${entryCounter}]`;
      entryCounter += 1;
      secretFindings.push(...scanFilenameForSecrets(entry.name, `$.files.${label}`));
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDirEntries(abs);
      } else if (entry.isFile() && /\.(?:json|md|txt|yaml|yml|jsonl|ndjson|log)$/i.test(entry.name)) {
        const text = readFileSync(abs, "utf8");
        secretFindings.push(...findSecretViolations(text, `$.file_text.${label}`));
      }
    }
  }
  scanDirEntries(packetDir);

  if (secretFindings.length > 0) {
    return {
      ok: false,
      status: "REJECTED_SECRET_LEAK",
      errors: secretFindings.map((f) => `secret_leak_detected:${f.rule}@${f.path}`),
      secret_scan: {
        clean: false,
        finding_count: secretFindings.length,
        findings: secretFindings,
      },
      digests: null,
    };
  }

  const manifestPath = join(packetDir, "candidate_manifest.json");
  const markdownPath = join(packetDir, "CANDIDATE.md");
  if (!existsSync(manifestPath)) {
    errors.push("missing required file: candidate_manifest.json");
  }
  if (!existsSync(markdownPath)) {
    errors.push("missing required file: CANDIDATE.md");
  }
  if (errors.length > 0) {
    return {
      ok: false,
      status: "FAIL",
      errors,
      secret_scan: { clean: true, finding_count: 0, findings: [] },
      digests: null,
    };
  }

  const manifestRaw = readFileSync(manifestPath, "utf8");
  const markdownRaw = readFileSync(markdownPath, "utf8");

  let manifest;
  try {
    manifest = JSON.parse(manifestRaw);
  } catch {
    return {
      ok: false,
      status: "FAIL",
      errors: ["candidate_manifest.json is not valid JSON"],
      secret_scan: { clean: true, finding_count: 0, findings: [] },
      digests: null,
    };
  }

  // Recursive object-level secret scan on parsed manifest (catches sensitive keys too).
  const parsedSecretFindings = findSecretViolations(manifest, "$.candidate_manifest");
  if (parsedSecretFindings.length > 0) {
    return {
      ok: false,
      status: "REJECTED_SECRET_LEAK",
      errors: parsedSecretFindings.map((f) => `secret_leak_detected:${f.rule}@${f.path}`),
      secret_scan: {
        clean: false,
        finding_count: parsedSecretFindings.length,
        findings: parsedSecretFindings,
      },
      digests: null,
    };
  }

  if (!isPlainObject(manifest)) {
    return {
      ok: false,
      status: "FAIL",
      errors: ["candidate_manifest.json root must be a JSON object"],
      secret_scan: { clean: true, finding_count: 0, findings: [] },
      digests: null,
    };
  }

  if (manifest.schema_version !== CANDIDATE_PACKET_SCHEMA_VERSION) {
    errors.push(`schema_version must be '${CANDIDATE_PACKET_SCHEMA_VERSION}'`);
  }

  // Reconstruct declaration & linked enrollments from manifest and re-run full N12 pre-flight validation.
  const reconstructedDeclaration = {
    candidate_id: manifest.candidate_id,
    world_id: manifest.world_id,
    worker_version_id: manifest.worker_version_id,
    official_client_pin: manifest.official_client_pin,
    declared_at: manifest.declared_at === "UNSPECIFIED_PREFLIGHT" ? undefined : manifest.declared_at,
    server_origin: manifest.server_origin,
    tracking_issue: manifest.tracking_issue,
    campaign_date: manifest.campaign_date,
    controllers: manifest.controllers,
    planned_drills: manifest.planned_drills,
    target_floors: manifest.target_floors,
    intervention_budget: manifest.intervention_budget,
  };
  const reconstructedEnrollments = Array.isArray(manifest.linked_tier3_enrollments)
    ? manifest.linked_tier3_enrollments
    : [];

  const rebuilt = buildPsr1CandidatePacket(reconstructedDeclaration, reconstructedEnrollments);
  if (!rebuilt.ok) {
    errors.push(...rebuilt.errors.map((e) => `preflight_revalidation:${e}`));
  } else {
    if (manifest.declaration_digest !== rebuilt.declaration_digest) {
      errors.push("declaration_digest mismatch against revalidated declaration");
    }
    if (manifest.candidate_digest !== rebuilt.candidate_digest) {
      errors.push("candidate_digest mismatch against revalidated candidate core");
    }
    if (canonicalJson(manifest.checks) !== canonicalJson(rebuilt.checks)) {
      errors.push("checks block in candidate_manifest.json does not match revalidated checks");
    }
    if (canonicalJson(manifest) !== canonicalJson(rebuilt.manifest)) {
      errors.push("candidate_manifest.json contains mutated or extraneous fields");
    }

    const actualMarkdownDigest = sha256Bytes(markdownRaw);
    if (manifest.markdown_digest !== actualMarkdownDigest) {
      errors.push("markdown_digest mismatch: CANDIDATE.md was modified");
    }
    if (markdownRaw !== rebuilt.markdown) {
      errors.push("CANDIDATE.md content does not match deterministic rendering from candidate_manifest.json");
    }
  }

  const ok = errors.length === 0;
  return {
    ok,
    status: ok ? "PASS" : "FAIL",
    errors,
    secret_scan: { clean: true, finding_count: 0, findings: [] },
    digests: ok
      ? {
          declaration_digest: rebuilt.declaration_digest,
          candidate_digest: rebuilt.candidate_digest,
          markdown_digest: rebuilt.markdown_digest,
        }
      : null,
  };
}

function loadEnrollmentsFromPath(targetPath) {
  const st = statSync(targetPath);
  const receipts = [];
  const filenames = [];

  if (st.isDirectory()) {
    const entries = readdirSync(targetPath, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".json"))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      filenames.push(entry.name);
      const parsed = JSON.parse(readFileSync(join(targetPath, entry.name), "utf8"));
      if (Array.isArray(parsed)) {
        receipts.push(...parsed);
      } else if (isPlainObject(parsed) && Array.isArray(parsed.receipts)) {
        receipts.push(...parsed.receipts);
      } else {
        receipts.push(parsed);
      }
    }
  } else {
    filenames.push(basename(targetPath));
    const parsed = JSON.parse(readFileSync(targetPath, "utf8"));
    if (Array.isArray(parsed)) {
      receipts.push(...parsed);
    } else if (isPlainObject(parsed) && Array.isArray(parsed.receipts)) {
      receipts.push(...parsed.receipts);
    } else {
      receipts.push(parsed);
    }
  }

  return { enrollments: receipts, enrollmentFilenames: filenames };
}

function parseCliArgs(argv) {
  const args = {
    input: null,
    enrollments: null,
    outputDir: null,
    verify: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--input" && argv[i + 1]) {
      args.input = argv[++i];
    } else if (tok === "--enrollments" && argv[i + 1]) {
      args.enrollments = argv[++i];
    } else if (tok === "--output-dir" && argv[i + 1]) {
      args.outputDir = argv[++i];
    } else if (tok === "--verify" && argv[i + 1]) {
      args.verify = argv[++i];
    } else if (tok === "--help" || tok === "-h") {
      args.help = true;
    }
  }
  return args;
}

export function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help || (!args.verify && !args.input)) {
    console.error(
      "Usage:\n" +
        "  node scripts/psr1_candidate_packet.mjs --input <declaration.json> [--enrollments <dir-or-json>] [--output-dir <dir>]\n" +
        "  node scripts/psr1_candidate_packet.mjs --verify <packet-dir>",
    );
    return args.help ? 0 : 2;
  }

  if (args.verify) {
    const result = verifyPsr1CandidatePacketDir(args.verify);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "REJECTED_SECRET_LEAK") return 2;
    return result.ok ? 0 : 1;
  }

  const inputFilenameFindings = scanFilenameForSecrets(basename(args.input), "$.input_filename");
  if (inputFilenameFindings.length > 0) {
    const failPayload = {
      ok: false,
      status: "REJECTED_SECRET_LEAK",
      errors: inputFilenameFindings.map((f) => `secret_leak_detected:${f.rule}@${f.path}`),
      secret_scan: {
        clean: false,
        finding_count: inputFilenameFindings.length,
        findings: inputFilenameFindings,
      },
    };
    console.log(JSON.stringify(failPayload, null, 2));
    return 2;
  }

  const declaration = JSON.parse(readFileSync(args.input, "utf8"));
  let enrollmentsOption;
  if (args.enrollments) {
    enrollmentsOption = loadEnrollmentsFromPath(args.enrollments);
  }

  const packet = buildPsr1CandidatePacket(declaration, enrollmentsOption);
  if (packet.ok && args.outputDir) {
    writePsr1CandidatePacket(packet, args.outputDir);
  }

  const summary = {
    ok: packet.ok,
    status: packet.status,
    candidate_digest: packet.candidate_digest,
    declaration_digest: packet.declaration_digest,
    markdown_digest: packet.markdown_digest,
    checks: packet.checks,
    secret_scan: packet.secret_scan,
    errors: packet.errors,
  };
  console.log(JSON.stringify(summary, null, 2));

  if (packet.status === "REJECTED_SECRET_LEAK") return 2;
  return packet.ok ? 0 : 1;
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
    const rawMsg = String(err?.message || err);
    const safeMsg = containsSensitivePattern(rawMsg)
      ? "Command failed with redacted sensitive error message"
      : rawMsg;
    console.error(JSON.stringify({ ok: false, status: "ERROR", error: safeMsg }, null, 2));
    process.exitCode = 2;
  }
}
