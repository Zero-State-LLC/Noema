#!/usr/bin/env node
/**
 * PSR-2 Phenomenon Compiler Oracle & Dependency-Closed Minimization Runner (Slice N08).
 *
 * Pure deterministic Node.js ESM module + CLI that takes a schema-valid `lab-result/0.4`
 * (and optional `lab-audit/0.4` + `observatory-analysis-run/0.3` + unit manifest),
 * performs deterministic dependency-closed hierarchical ddmin + 1-minimal verification
 * over the causal event/step window, and evaluates a deterministic behavioral oracle
 * predicate with:
 *   - ZERO scalar ranking / ZERO composite scoreboards / ZERO history mutation
 *   - ONLY reason codes from `compiler-reason-catalog.v05.json`
 *   - Honest preservation of failed or absent controls (never promoted/fabricated)
 *   - Fail-closed recursive zero-secret guard across all inputs, metadata, and outputs
 *   - Schema-verbatim `captured-test/0.5`, `compiler-result/0.5`, `compiler-audit-record/0.5`
 *
 * CLI usage:
 *   node scripts/run_psr2_compiler_oracle.mjs \
 *     --lab-result <lab-result.json> \
 *     [--lab-audit <lab-audit.json|jsonl>] \
 *     [--observatory-run <observatory-run.json>] \
 *     [--unit-manifest <unit-manifest.json>] \
 *     [--output-dir <dir> | --out <dir-or-file.json>]
 */

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "..");
const WORKER_ROOT = join(REPO_ROOT, "workers", "noema");
const COMPILER_BRIDGE_TS_ENTRY = join(WORKER_ROOT, "src", "psr2-ts-compiler-bridge.ts");

let cachedTsCompilerBridgePromise = null;

/**
 * Compile and load the canonical TypeScript Compiler Oracle Replay Bridge
 * (`workers/noema/src/psr2-ts-compiler-bridge.ts` -> `research-lab.ts:minimizeBehavioralWitness`)
 * using the workspace `esbuild` bundler so Node CLI invokes the exact authoritative TS engine.
 */
export async function loadCanonicalTsCompilerBridge() {
  if (cachedTsCompilerBridgePromise) return cachedTsCompilerBridgePromise;
  cachedTsCompilerBridgePromise = (async () => {
    const req = createRequire(join(WORKER_ROOT, "package.json"));
    const esbuild = req("esbuild");
    const built = await esbuild.build({
      entryPoints: [COMPILER_BRIDGE_TS_ENTRY],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      target: "node20",
    });
    const code = built.outputFiles[0].text;
    const tempDir = mkdtempSync(join(tmpdir(), "noema-psr2-ts-compiler-"));
    const bundlePath = join(tempDir, "psr2-ts-compiler-bridge.mjs");
    try {
      writeFileSync(bundlePath, code, "utf8");
      const mod = await import(pathToFileURL(bundlePath).href);
      return mod;
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  })();
  try {
    return await cachedTsCompilerBridgePromise;
  } catch (err) {
    cachedTsCompilerBridgePromise = null;
    throw err;
  }
}

export const COMPILER_VERSION = "phenomenon-compiler/0.5.0";
export const CAPTURED_TEST_VERSION = "captured-test/0.5.0";
export const COMPILER_AUDIT_VERSION = "compiler-audit/0.5.0";
export const CANONICALIZATION_ID = "noema-jcs/1";
export const DEFAULT_RECORDED_AT = "2026-12-02T00:00:00Z";

/**
 * Exact reason catalog from `Noema-Specs/specs/compiler-reason-catalog.v05.json`.
 */
export const COMPILER_REASON_CATALOG = Object.freeze({
  COMPILED_OK: {
    reason_code: "COMPILED_OK",
    simple_message: "Captured successfully.",
    next_action: "RUN_TEST",
  },
  NOT_READY: {
    reason_code: "NOT_READY",
    simple_message: "This result is not ready to capture yet.",
    next_action: "COMPLETE_REQUIRED_CONTROLS",
  },
  CONTROL_REQUIRED: {
    reason_code: "CONTROL_REQUIRED",
    simple_message: "A required control is still missing.",
    next_action: "RUN_REQUIRED_CONTROL",
  },
  CONTROL_FAILED: {
    reason_code: "CONTROL_FAILED",
    simple_message: "A required control failed, so this cannot be promoted.",
    next_action: "INSPECT_CONTROL",
  },
  BUDGET_EXHAUSTED: {
    reason_code: "BUDGET_EXHAUSTED",
    simple_message: "Capture reached its configured limit.",
    next_action: "VIEW_PARTIAL_TEST",
  },
  NOT_COMPUTABLE: {
    reason_code: "NOT_COMPUTABLE",
    simple_message: "NOEMA cannot determine this from available evidence.",
    next_action: "RESOLVE_DEPENDENCY",
  },
  INVALID_EVIDENCE: {
    reason_code: "INVALID_EVIDENCE",
    simple_message: "Source evidence failed integrity checks.",
    next_action: "VIEW_INTEGRITY",
  },
  INCONCLUSIVE_SOURCE: {
    reason_code: "INCONCLUSIVE_SOURCE",
    simple_message: "Source behavior could not be verified before reduction.",
    next_action: "ADD_EVIDENCE",
  },
  OVER_MINIMIZATION_BLOCKED: {
    reason_code: "OVER_MINIMIZATION_BLOCKED",
    simple_message: "A smaller test changed the behavior, so required context was restored.",
    next_action: "VIEW_REQUIRED",
  },
  PRIVACY_PARTITION: {
    reason_code: "PRIVACY_PARTITION",
    simple_message: "Cannot create a public test. This behavior depends on protected source material.",
    next_action: "KEEP_RESEARCH_ISOLATED",
  },
  ORACLE_DISAGREEMENT: {
    reason_code: "ORACLE_DISAGREEMENT",
    simple_message: "Validation disagreed with itself and was stopped.",
    next_action: "OPEN_DETERMINISM_DEFECT",
  },
  TARGET_LOCKED: {
    reason_code: "TARGET_LOCKED",
    simple_message: "The target behavior cannot be weakened after failures.",
    next_action: "START_NEW_CAPTURE",
  },
  PROTECTED_UNIT: {
    reason_code: "PROTECTED_UNIT",
    simple_message: "A protected condition cannot be removed.",
    next_action: "VIEW_REQUIRED",
  },
  ABORTED: {
    reason_code: "ABORTED",
    simple_message: "Capture stopped early.",
    next_action: "RETRY_CAPTURE",
  },
});

export const COMPILER_REASON_CODES = Object.freeze(Object.keys(COMPILER_REASON_CATALOG));
const VALID_REASON_CODE_SET = new Set(COMPILER_REASON_CODES);

const LAYER_ORDER = Object.freeze([
  "PERIPHERAL_CONTEXT",
  "TRAJECTORY_HISTORY",
  "AUDIT_TRACE",
  "REPLICATION_CONTEXT",
  "CAUSAL_MECHANISM",
]);

const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const SHA256_PATTERN = /^sha256:[a-fA-F0-9]{64}$/;

const VALID_CLAIM_LABELS = new Set(["OBSERVED", "INFERRED", "SPECULATIVE", "NOT_COMPUTABLE"]);
const VALID_EXPORT_CLASSES = new Set(["PUBLIC", "RESEARCH_ISOLATED", "PRIVATE"]);
const VALID_GENERALIZATION_BOUNDARIES = new Set(["EXACT_SCENARIO", "SCENARIO_FAMILY", "BEHAVIOR_FAMILY"]);

const PASS_CONTROL_STATES = new Set(["PASS", "PASSED", "OK", "EQUIVALENT", "VERIFIED"]);
const FAIL_CONTROL_STATES = new Set(["FAIL", "FAILED", "DIVERGED", "REJECTED", "INVALID", "BROKEN"]);
const ABSENT_CONTROL_STATES = new Set(["MISSING", "PENDING", "NOT_RUN", "ABSENT", "UNKNOWN", "NOT_COMPUTABLE"]);

const CAUSAL_EFFECT_STATES = new Set([
  "DEGRADED",
  "DIVERGED",
  "PRESENT_DIVERGED",
  "CHANGED",
  "SHIFTED",
  "ENHANCED",
  "REDUCED",
  "ELIMINATED",
  "OBSERVED_DELTA",
  "SUPPORTED",
  "PASS",
]);
const FAILED_INTERVENTION_STATES = new Set([
  "FAIL",
  "FAILED",
  "NO_EFFECT",
  "PRESENT_NO_EFFECT",
  "NULL_EFFECT",
  "INVALID",
  "REJECTED",
]);

const CONTROL_OUTCOME_METADATA_KEYS = new Set([
  "all_controls_passed",
  "absent_controls",
  "failed_controls",
]);

const INTERVENTION_OUTCOME_METADATA_KEYS = new Set([
  "execution_mode",
  "production_mutated",
  "source_world_id",
  "source_cycle",
  "source_sequence",
  "source_state_digest",
  "steps",
  "fork_digests",
]);

const REPLICATION_OUTCOME_METADATA_KEYS = new Set([
  "deterministic_replay_verified",
  "seed",
  "primary_digests",
  "replay_digests",
  "digests_match",
]);

function isControlOutcomeEntry(key) {
  return !CONTROL_OUTCOME_METADATA_KEYS.has(key.toLowerCase());
}

function isInterventionOutcomeEntry(key) {
  return !INTERVENTION_OUTCOME_METADATA_KEYS.has(key.toLowerCase());
}

function isReplicationOutcomeEntry(key) {
  return !REPLICATION_OUTCOME_METADATA_KEYS.has(key.toLowerCase());
}

// Fail-closed recursive secret & private-field detection.
const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "users.noreply.github.com"]);
const SAFE_IN_WORLD_OWNER_ID_RE = /^(?:player|org)\.[a-z0-9._-]+$/i;
const UUID_SUBSTRING_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const SENSITIVE_KEY_RE =
  /(?:^|[_.-])(?:owner_id|operator_owner_id|raw_owner_id|supabase_owner_id|private_inbox|inbox_messages|private_cognition|controller_prompt|system_prompt|hidden_prompt|chain_of_thought|latent_activations|direct_message_body|raw_email|user_email|operator_email|token|secret|bearer|authorization|password|passwd|api_key|apikey|private_key|connect_code|access_token|refresh_token|session_cookie)(?:$|[_.-])/i;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/;
const NMA_TOKEN_RE = /\bnma_[A-Za-z0-9_-]{4,}\b/i;
const BEARER_RE = /\bbearer\s+[A-Za-z0-9._~+/=-]{4,}/i;
const AUTH_HEADER_RE = /\bauthorization\s*:/i;
const INLINE_SECRET_RE =
  /(?:token_hash|connect_code|access_token|refresh_token|api_key|apikey|secret|password|passwd|noema\.play\.token|operator_owner_id|raw_owner_id|supabase_owner_id|account_owner_id)\s*[:=]\s*\S+/i;
const INLINE_OWNER_ID_ASSIGN_RE = /\bowner_id\s*[:=]\s*["']?([^\s"',;}\]]+)/gi;

export function isSafeInWorldOwnerId(value) {
  return (
    typeof value === "string" &&
    SAFE_IN_WORLD_OWNER_ID_RE.test(value) &&
    !UUID_SUBSTRING_RE.test(value)
  );
}

function hasUnsafeInlineOwnerId(text) {
  INLINE_OWNER_ID_ASSIGN_RE.lastIndex = 0;
  let match;
  while ((match = INLINE_OWNER_ID_ASSIGN_RE.exec(text)) !== null) {
    const val = match[1];
    if (val === "[REDACTED]") continue;
    if (!isSafeInWorldOwnerId(val)) return true;
  }
  return false;
}
const PROVIDER_TOKEN_RE =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|sb_[A-Za-z0-9_-]{12,}|re_[A-Za-z0-9_-]{12,})\b/;
const PEM_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const HOST_PATH_RE = /(?:^|[\s"'(=])(?:\/(?:home|Users|var|etc|tmp)\/\S+|[A-Za-z]:\\Users\\\S+)/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isRedactedPlaceholder(value) {
  if (value === null || value === undefined) return true;
  if (value === "[REDACTED]" || value === "[REDACTED_METADATA]") return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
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

export function normalizeAuditRecords(raw) {
  if (Array.isArray(raw)) return raw;
  if (isPlainObject(raw)) return [raw];
  return [];
}

/**
 * Canonical SHA-256 binding over the exact upstream compiler source inputs
 * (`lab_result`, normalized `lab_audit` array, and `observatory_run`).
 *
 * @param {unknown} labResult
 * @param {unknown} [labAudit]
 * @param {unknown} [observatoryRun]
 * @returns {string}
 */
export function computeCompilerSourceDigest(labResult, labAudit = null, observatoryRun = null) {
  return sha256Digest({
    lab_result: labResult ?? null,
    lab_audit: normalizeAuditRecords(labAudit),
    observatory_run: observatoryRun ?? null,
  });
}

export function containsSensitivePattern(text) {
  if (typeof text !== "string" || text.length === 0) return false;
  if (
    JWT_RE.test(text) ||
    NMA_TOKEN_RE.test(text) ||
    BEARER_RE.test(text) ||
    AUTH_HEADER_RE.test(text) ||
    INLINE_SECRET_RE.test(text) ||
    hasUnsafeInlineOwnerId(text) ||
    PROVIDER_TOKEN_RE.test(text) ||
    PEM_KEY_RE.test(text) ||
    HOST_PATH_RE.test(text)
  ) {
    return true;
  }
  EMAIL_RE.lastIndex = 0;
  let match;
  while ((match = EMAIL_RE.exec(text)) !== null) {
    if (!ALLOWED_EMAIL_DOMAINS.has(match[1].toLowerCase())) {
      return true;
    }
  }
  return false;
}

/**
 * Recursive fail-closed secret & private-field scan.
 * Returns structured violation paths without ever echoing secret values.
 */
export function findSecretViolations(node, rootLabel = "$") {
  const violations = [];
  function walk(value, path) {
    if (value === null || value === undefined) return;
    if (typeof value === "string") {
      if (containsSensitivePattern(value)) {
        violations.push({ rule: "sensitive_value", path });
      }
      return;
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        walk(value[i], `${path}[${i}]`);
      }
      return;
    }
    if (typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        const childPath = `${path}.${key}`;
        if (containsSensitivePattern(key)) {
          violations.push({ rule: "sensitive_key_value", path: `${path}.[redacted_key]` });
          continue;
        }
        const safeInWorldOwner = key === "owner_id" && isSafeInWorldOwnerId(child);
        if (SENSITIVE_KEY_RE.test(key) && !isRedactedPlaceholder(child) && !safeInWorldOwner) {
          violations.push({ rule: "forbidden_private_key", path: childPath });
          continue;
        }
        walk(child, childPath);
      }
    }
  }
  walk(node, rootLabel);
  return violations;
}

export function assertZeroSecrets(node, contextLabel = "compiler_artifact") {
  const violations = findSecretViolations(node, "$");
  if (violations.length > 0) {
    const summary = violations.map((v) => `${v.rule}@${v.path}`).join(", ");
    throw new Error(`Zero-secret guard failed for ${contextLabel}: ${summary}`);
  }
}

function sanitizeIdToken(raw, fallback = "unknown") {
  if (!isNonEmptyString(raw)) return fallback;
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

function offsetIsoTimestamp(baseIso, offsetSeconds) {
  const parsed = Date.parse(baseIso);
  const baseMs = Number.isFinite(parsed) ? parsed : Date.parse(DEFAULT_RECORDED_AT);
  return new Date(baseMs + offsetSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function normalizeClaimLabel(raw) {
  return typeof raw === "string" && VALID_CLAIM_LABELS.has(raw) ? raw : "NOT_COMPUTABLE";
}

function normalizeReasonCodes(codes) {
  const out = [];
  for (const code of codes) {
    if (!VALID_REASON_CODE_SET.has(code)) {
      throw new Error(`Invalid compiler reason_code not in v0.5 catalog: ${String(code)}`);
    }
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

function parseJsonOrJsonl(filePath) {
  const raw = readFileSync(filePath, "utf8").trim();
  if (!raw) return null;
  if (filePath.endsWith(".jsonl") || filePath.endsWith(".ndjson")) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }
  return JSON.parse(raw);
}

/**
 * Evaluate admission and control honesty against `lab-result/0.4`.
 * Never promotes or fabricates a passing result when sham or ablation fails or is absent.
 */
function evaluateAdmissionAndControls(labResult, exportClass) {
  if (!isPlainObject(labResult)) {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: "lab_result must be a JSON object",
    };
  }

  if (labResult.schema_version !== "lab-result/0.4") {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: "lab_result.schema_version must be lab-result/0.4",
    };
  }

  if (!isNonEmptyString(labResult.lab_result_id) || !ID_PATTERN.test(labResult.lab_result_id)) {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: "valid lab_result_id required",
    };
  }

  if (!isNonEmptyString(labResult.experiment_id) || !ID_PATTERN.test(labResult.experiment_id)) {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: "valid experiment_id required",
    };
  }

  if (!isNonEmptyString(labResult.digest) || !SHA256_PATTERN.test(labResult.digest)) {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: "valid sha256 lab_result.digest required",
    };
  }

  if (labResult.failed_experiments_retained !== true) {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: "failed_experiments_retained must be true",
    };
  }

  const execStatus = labResult.execution_status;
  if (execStatus === "INVALID" || execStatus === "ABORTED" || execStatus === "QUARANTINED") {
    return {
      admitted: false,
      status: "INVALID_EVIDENCE",
      reason_codes: ["INVALID_EVIDENCE"],
      simple_status: "Source evidence is invalid",
      detail: `lab_result execution_status is ${execStatus}`,
    };
  }

  if (execStatus === "NOT_COMPUTABLE") {
    return {
      admitted: false,
      status: "NOT_COMPUTABLE",
      reason_codes: ["NOT_COMPUTABLE"],
      simple_status: "Cannot determine",
      detail: "lab_result execution_status is NOT_COMPUTABLE",
    };
  }

  if (
    !Array.isArray(labResult.source_candidate_ids) ||
    labResult.source_candidate_ids.length === 0 ||
    !Array.isArray(labResult.run_ids) ||
    labResult.run_ids.length === 0
  ) {
    return {
      admitted: false,
      status: "NOT_COMPUTABLE",
      reason_codes: ["NOT_COMPUTABLE"],
      simple_status: "Cannot determine",
      detail: "source_candidate_ids and run_ids must be non-empty",
    };
  }

  if (exportClass === "PUBLIC" && (labResult.privacy_blocked === true || labResult.contains_private_evidence === true)) {
    return {
      admitted: false,
      status: "ABORTED",
      reason_codes: ["PRIVACY_PARTITION"],
      simple_status: "Could not capture",
      detail: "Cannot create a public test from protected research material",
    };
  }

  // Control audit: BASELINE and SHAM_CONTROL must both be present and passing.
  const controlOutcomes = isPlainObject(labResult.control_outcomes) ? labResult.control_outcomes : {};
  const controlEntries = Object.entries(controlOutcomes);
  const controlKeysUpper = new Map(controlEntries.map(([k, v]) => [k.toUpperCase(), { key: k, value: v }]));

  const failedControls = [];
  const missingControls = [];

  for (const requiredControl of ["BASELINE", "SHAM_CONTROL"]) {
    const found = controlKeysUpper.get(requiredControl);
    if (!found || found.value === null || found.value === undefined) {
      missingControls.push(requiredControl);
      continue;
    }
    const statusStr = isPlainObject(found.value)
      ? String(found.value.status || found.value.outcome || "").toUpperCase()
      : String(found.value).toUpperCase();
    if (FAIL_CONTROL_STATES.has(statusStr)) {
      failedControls.push(`${found.key}:${statusStr}`);
    } else if (ABSENT_CONTROL_STATES.has(statusStr) || !PASS_CONTROL_STATES.has(statusStr)) {
      missingControls.push(`${found.key}:${statusStr || "UNKNOWN"}`);
    }
  }

  for (const [k, v] of controlEntries) {
    if (!isControlOutcomeEntry(k, v)) continue;
    const statusStr = isPlainObject(v)
      ? String(v.status || v.outcome || "").toUpperCase()
      : String(v ?? "").toUpperCase();
    if (FAIL_CONTROL_STATES.has(statusStr)) {
      const tag = `${k}:${statusStr}`;
      if (!failedControls.includes(tag)) failedControls.push(tag);
    }
  }

  // Intervention/ablation audit: must be present and must not fail.
  const interventionOutcomes = isPlainObject(labResult.intervention_outcomes)
    ? labResult.intervention_outcomes
    : {};
  const interventionEntries = Object.entries(interventionOutcomes).filter(([k, v]) =>
    isInterventionOutcomeEntry(k, v),
  );
  const failedInterventions = [];
  const absentInterventions = [];
  let hasCausalEffect = false;

  if (interventionEntries.length === 0) {
    absentInterventions.push("INTERVENTION_ABSENT");
  } else {
    for (const [k, v] of interventionEntries) {
      const statusStr = isPlainObject(v)
        ? String(v.status || v.outcome || "").toUpperCase()
        : String(v ?? "").toUpperCase();
      if (FAILED_INTERVENTION_STATES.has(statusStr)) {
        failedInterventions.push(`${k}:${statusStr}`);
      } else if (ABSENT_CONTROL_STATES.has(statusStr)) {
        absentInterventions.push(`${k}:${statusStr}`);
      } else if (CAUSAL_EFFECT_STATES.has(statusStr)) {
        hasCausalEffect = true;
      }
    }
  }

  if (failedControls.length > 0 || failedInterventions.length > 0 || labResult.interpretation === "NOT_SUPPORTED") {
    return {
      admitted: false,
      status: "INCONCLUSIVE",
      reason_codes: ["CONTROL_FAILED"],
      simple_status: "Could not capture",
      detail: `Control or ablation check failed (${[...failedControls, ...failedInterventions].join(", ") || "NOT_SUPPORTED"})`,
      failed_controls: failedControls,
      failed_interventions: failedInterventions,
    };
  }

  if (missingControls.length > 0 || absentInterventions.length > 0 || !hasCausalEffect) {
    const reasonCodes = labResult.compiler_readiness === "READY" ? ["CONTROL_REQUIRED"] : ["CONTROL_REQUIRED", "NOT_READY"];
    return {
      admitted: false,
      status: "NOT_COMPUTABLE",
      reason_codes: reasonCodes,
      simple_status: "Needs more evidence",
      detail: `Required control or ablation evidence absent (${[...missingControls, ...absentInterventions].join(", ") || "no_causal_effect"})`,
      missing_controls: missingControls,
      absent_interventions: absentInterventions,
    };
  }

  if (labResult.compiler_readiness !== "READY") {
    return {
      admitted: false,
      status: "INCONCLUSIVE",
      reason_codes: ["NOT_READY"],
      simple_status: "Not ready to capture",
      detail: `compiler_readiness is ${String(labResult.compiler_readiness)}`,
    };
  }

  if (execStatus !== "COMPLETE") {
    return {
      admitted: false,
      status: "INCONCLUSIVE",
      reason_codes: ["INCONCLUSIVE_SOURCE"],
      simple_status: "Needs more evidence",
      detail: `lab_result execution_status is ${String(execStatus)}`,
    };
  }

  return {
    admitted: true,
    status: "ADMITTED",
    reason_codes: ["COMPILED_OK"],
    simple_status: "Ready to capture",
    detail: "All admission and control integrity gates satisfied",
  };
}

/**
 * Deterministically extract causal units and dependency edges from `lab_result`,
 * optional `lab_audit` records, optional `observatory_run`, and optional explicit `units`.
 */
export function extractCausalUnits({
  labResult,
  labAudit = null,
  observatoryRun = null,
  unitManifest = null,
  tsReplayWitness = null,
}) {
  if (unitManifest && Array.isArray(unitManifest.units) && unitManifest.units.length > 0) {
    const normalized = unitManifest.units.map((u, idx) => ({
      unit_id: sanitizeIdToken(u.unit_id, `unit.custom.${idx}`),
      unit_kind: isNonEmptyString(u.unit_kind) ? u.unit_kind.trim().toUpperCase() : "CAUSAL_STEP",
      layer: LAYER_ORDER.includes(u.layer) ? u.layer : "CAUSAL_MECHANISM",
      protected: Boolean(u.protected),
      eligible_for_removal: u.eligible_for_removal !== undefined ? Boolean(u.eligible_for_removal) : !u.protected,
      depends_on: Array.isArray(u.depends_on)
        ? Array.from(new Set(u.depends_on.map((d) => sanitizeIdToken(d)))).sort()
        : Array.isArray(u.dependencies)
          ? Array.from(new Set(u.dependencies.map((d) => sanitizeIdToken(d)))).sort()
          : [],
      causal_role: isPlainObject(u.causal_role) ? structuredClone(u.causal_role) : {},
      label: isNonEmptyString(u.label || u.simple_label) ? String(u.label || u.simple_label).trim() : sanitizeIdToken(u.unit_id),
    }));
    normalized.sort((a, b) => a.unit_id.localeCompare(b.unit_id));
    return normalized;
  }

  const units = [];
  const controlOutcomes = isPlainObject(labResult?.control_outcomes) ? labResult.control_outcomes : {};
  const interventionOutcomes = isPlainObject(labResult?.intervention_outcomes) ? labResult.intervention_outcomes : {};
  const replicationOutcomes = isPlainObject(labResult?.replication_outcomes) ? labResult.replication_outcomes : {};
  const generalizationOutcomes = isPlainObject(labResult?.generalization_outcomes) ? labResult.generalization_outcomes : {};

  // 1. Control units (protected causal anchors).
  const controlUnitIds = [];
  for (const key of Object.keys(controlOutcomes).sort()) {
    const val = controlOutcomes[key];
    if (!isControlOutcomeEntry(key, val)) continue;
    const outcome = isPlainObject(val) ? String(val.status || val.outcome || "UNKNOWN").toUpperCase() : String(val ?? "UNKNOWN").toUpperCase();
    const uid = `unit.control.${sanitizeIdToken(key.toLowerCase())}`;
    controlUnitIds.push(uid);
    units.push({
      unit_id: uid,
      unit_kind: "CONTROL",
      layer: "CAUSAL_MECHANISM",
      protected: true,
      eligible_for_removal: false,
      depends_on: [],
      causal_role: {
        role: key.toUpperCase(),
        outcome,
        required_for_behavior: true,
      },
      label: `control ${key.toLowerCase()}`,
    });
  }

  // 2. Causal intervention/ablation units (protected when they carry the primary causal delta,
  //    dependent on controls so causal baseline/sham comparison stays dependency-closed).
  const interventionUnitIds = [];
  for (const key of Object.keys(interventionOutcomes).sort()) {
    const val = interventionOutcomes[key];
    if (!isInterventionOutcomeEntry(key, val)) continue;
    const outcome = isPlainObject(val) ? String(val.status || val.outcome || "UNKNOWN").toUpperCase() : String(val ?? "UNKNOWN").toUpperCase();
    const uid = `unit.intervention.${sanitizeIdToken(key.toLowerCase())}`;
    interventionUnitIds.push(uid);
    units.push({
      unit_id: uid,
      unit_kind: "INTERVENTION",
      layer: "CAUSAL_MECHANISM",
      protected: true,
      eligible_for_removal: false,
      depends_on: [...controlUnitIds],
      causal_role: {
        intervention_id: key,
        outcome,
        required_for_behavior: CAUSAL_EFFECT_STATES.has(outcome),
      },
      label: `ablation ${key}`,
    });
  }

  // 3. Replication units: EXACT_REPLAY is required for determinism; secondary replications are removable if redundant.
  for (const key of Object.keys(replicationOutcomes).sort()) {
    const val = replicationOutcomes[key];
    if (!isReplicationOutcomeEntry(key, val)) continue;
    const outcome = isPlainObject(val)
      ? String(val.status || val.outcome || "UNKNOWN").toUpperCase()
      : String(val ?? "UNKNOWN").toUpperCase();
    const isExactReplay = key.toUpperCase() === "EXACT_REPLAY";
    const uid = `unit.replication.${sanitizeIdToken(key.toLowerCase())}`;
    units.push({
      unit_id: uid,
      unit_kind: "REPLICATION",
      layer: isExactReplay ? "CAUSAL_MECHANISM" : "REPLICATION_CONTEXT",
      protected: isExactReplay,
      eligible_for_removal: !isExactReplay,
      depends_on: isExactReplay ? [...interventionUnitIds] : [],
      causal_role: {
        replication_kind: key.toUpperCase(),
        outcome,
        required_for_behavior: isExactReplay,
      },
      label: `replication ${key.toLowerCase()}`,
    });
  }

  // 4. Generalization boundary probe units (removable context during minimization).
  for (const key of Object.keys(generalizationOutcomes).sort()) {
    const outcome = String(generalizationOutcomes[key] ?? "UNKNOWN").toUpperCase();
    units.push({
      unit_id: `unit.generalization.${sanitizeIdToken(key.toLowerCase())}`,
      unit_kind: "CONTEXT",
      layer: "PERIPHERAL_CONTEXT",
      protected: false,
      eligible_for_removal: true,
      depends_on: [],
      causal_role: {
        generalization_probe: key,
        outcome,
        required_for_behavior: false,
      },
      label: `generalization probe ${key}`,
    });
  }

  // 5. Optional Lab audit transitions (removable audit trace steps outside core causal interventions).
  const auditList = Array.isArray(labAudit) ? labAudit : isPlainObject(labAudit) ? [labAudit] : [];
  for (let i = 0; i < auditList.length; i += 1) {
    const rec = auditList[i];
    if (!isPlainObject(rec)) continue;
    const aid = sanitizeIdToken(rec.audit_id, `audit.${i}`);
    const kind = isNonEmptyString(rec.event_kind) ? rec.event_kind.trim().toUpperCase() : "STATE_TRANSITION";
    const isCoreTransition = kind === "INTERVENTION_APPLY" || kind === "CONTROL_EXECUTION";
    units.push({
      unit_id: `unit.audit.${aid}`,
      unit_kind: "AUDIT_TRANSITION",
      layer: isCoreTransition ? "CAUSAL_MECHANISM" : "AUDIT_TRACE",
      protected: false,
      eligible_for_removal: !isCoreTransition,
      depends_on: isCoreTransition ? [...controlUnitIds] : [],
      causal_role: {
        audit_id: aid,
        event_kind: kind,
        cycle: typeof rec.cycle === "number" ? rec.cycle : 0,
        required_for_behavior: isCoreTransition,
      },
      label: `lab audit ${kind.toLowerCase()}`,
    });
  }

  // 6. Optional Observatory trajectory/context units (removable peripheral history outside causal window).
  if (isPlainObject(observatoryRun)) {
    const trajIds = Array.isArray(observatoryRun.trajectory_ids) ? observatoryRun.trajectory_ids : [];
    for (let i = 0; i < trajIds.length; i += 1) {
      const tid = sanitizeIdToken(String(trajIds[i]), `traj.${i}`);
      units.push({
        unit_id: `unit.trajectory.${tid}`,
        unit_kind: "TRAJECTORY",
        layer: "TRAJECTORY_HISTORY",
        protected: false,
        eligible_for_removal: true,
        depends_on: [],
        causal_role: {
          trajectory_id: tid,
          analysis_run_id: observatoryRun.analysis_run_id || "unknown",
          required_for_behavior: false,
        },
        label: `trajectory context ${tid}`,
      });
    }
  }

  // Ensure deterministic peripheral non-causal window padding exists only from actual declared run_ids
  // that are not directly bound to baseline/sham/intervention execution.
  const runIds = Array.isArray(labResult?.run_ids) ? labResult.run_ids : [];
  for (const runId of [...runIds].sort()) {
    const safeRun = sanitizeIdToken(runId);
    const lower = safeRun.toLowerCase();
    const isCoreRun = lower.includes("baseline") || lower.includes("sham") || lower.includes("intervention") || lower.includes("ablation");
    if (!isCoreRun) {
      units.push({
        unit_id: `unit.run.${safeRun}`,
        unit_kind: "CONTEXT",
        layer: "PERIPHERAL_CONTEXT",
        protected: false,
        eligible_for_removal: true,
        depends_on: [],
        causal_role: {
          run_id: safeRun,
          required_for_behavior: false,
        },
        label: `auxiliary run ${safeRun}`,
      });
    }
  }

  // 7. Canonical TS replay witness candidate units (empirically minimized by `minimizeBehavioralWitness`).
  if (
    isPlainObject(tsReplayWitness) &&
    Array.isArray(tsReplayWitness.all_witness_units) &&
    tsReplayWitness.all_witness_units.length > 0
  ) {
    for (const rawWid of [...tsReplayWitness.all_witness_units].sort()) {
      const safeWid = sanitizeIdToken(String(rawWid));
      units.push({
        unit_id: `unit.witness.${safeWid}`,
        unit_kind: "WITNESS_UNIT",
        layer: "PERIPHERAL_CONTEXT",
        protected: false,
        eligible_for_removal: true,
        depends_on: [],
        causal_role: {
          witness_unit_id: String(rawWid),
          required_for_behavior: false,
        },
        label: `witness candidate ${safeWid}`,
      });
    }
  }

  units.sort((a, b) => a.unit_id.localeCompare(b.unit_id));
  return units;
}

/**
 * Deterministic reverse-dependency closure for a proposed removal set.
 * If unit `u` is proposed for removal and unit `v` depends on `u`, then `v`
 * must also be removed to keep the retained causal graph dependency-closed.
 * If closure reaches any protected unit, `touchesProtected` is true and removal MUST be rejected.
 */
export function computeDependencyClosure(candidateRemoveIds, allUnits) {
  const byId = new Map(allUnits.map((u) => [u.unit_id, u]));
  const dependents = new Map();
  for (const u of allUnits) {
    for (const dep of u.depends_on || []) {
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep).push(u.unit_id);
    }
  }

  const closed = new Set(candidateRemoveIds);
  const queue = [...closed].sort();
  while (queue.length > 0) {
    const current = queue.shift();
    const downstream = (dependents.get(current) || []).slice().sort();
    for (const depId of downstream) {
      if (!closed.has(depId)) {
        closed.add(depId);
        queue.push(depId);
      }
    }
  }

  const protectedHits = [];
  for (const uid of [...closed].sort()) {
    const unit = byId.get(uid);
    if (unit && unit.protected) {
      protectedHits.push(uid);
    }
  }

  const closureAdded = [...closed].filter((uid) => !candidateRemoveIds.has(uid)).sort();
  return {
    closedRemoveIds: [...closed].sort(),
    closureAddedIds: closureAdded,
    protectedHits,
    touchesProtected: protectedHits.length > 0,
  };
}

/**
 * Deterministic behavioral oracle predicate over a candidate retained causal unit set.
 *
 * ZERO scalar ranking, ZERO composite scoreboards, ZERO history mutation.
 * Evaluates explicit causal behavioral invariants over the retained causal graph:
 *   1. Every retained unit's `depends_on` edges resolve within the retained set (dependency closure).
 *   2. Baseline and sham control causal anchors remain intact and passing.
 *   3. At least one causal intervention/ablation unit with an observed causal effect remains intact.
 *   4. All units marked `causal_role.required_for_behavior === true` preserve their causal conditions.
 *   5. Optional empirical predicate callback `oraclePredicate(retainedUnits, context)` is evaluated
 *      twice to confirm determinism (disagreement halts with `ORACLE_DISAGREEMENT`).
 *
 * @param {{
 *   retainedIds: Iterable<string>;
 *   allUnits: Array<Record<string, any>>;
 *   oraclePredicate?: ((retainedUnits: readonly Record<string, any>[], context: Record<string, any>) => any) | null;
 *   context?: Record<string, any>;
 * }} params
 */
export function evaluateBehavioralOracle({ retainedIds, allUnits, oraclePredicate = null, context = {} }) {
  const retainedSet = new Set(retainedIds);
  const retainedUnits = allUnits
    .filter((u) => retainedSet.has(u.unit_id))
    .map((u) => structuredClone(u))
    .sort((a, b) => a.unit_id.localeCompare(b.unit_id));

  const fixtureMaterial = {
    retained_unit_ids: retainedUnits.map((u) => u.unit_id),
    causal_graph: retainedUnits.map((u) => ({
      unit_id: u.unit_id,
      unit_kind: u.unit_kind,
      depends_on: [...(u.depends_on || [])].sort(),
      causal_role: u.causal_role || {},
    })),
  };
  const fixtureDigest = sha256Digest(fixtureMaterial);

  if (retainedUnits.length === 0) {
    return {
      result: "NOT_PRESERVED",
      fixture_digest: fixtureDigest,
      invariants: {
        dependency_closed: false,
        controls_intact: false,
        causal_intervention_intact: false,
        required_behavior_conditions_intact: false,
        external_predicate_preserved: null,
      },
      reason_code: "OVER_MINIMIZATION_BLOCKED",
    };
  }

  // 1. Dependency closure invariant.
  let dependencyClosed = true;
  for (const unit of retainedUnits) {
    for (const dep of unit.depends_on || []) {
      if (!retainedSet.has(dep)) {
        dependencyClosed = false;
        break;
      }
    }
    if (!dependencyClosed) break;
  }

  // 2. Control-integrity invariant (baseline + sham control remain passing).
  const controlUnits = retainedUnits.filter((u) => u.unit_kind === "CONTROL");
  const controlRoles = new Map(
    controlUnits.map((u) => [String(u.causal_role?.role || "").toUpperCase(), String(u.causal_role?.outcome || "").toUpperCase()]),
  );
  const baselinePass = PASS_CONTROL_STATES.has(controlRoles.get("BASELINE") || "");
  const shamPass = PASS_CONTROL_STATES.has(controlRoles.get("SHAM_CONTROL") || "");
  const allControlsPass =
    controlUnits.length > 0 &&
    baselinePass &&
    shamPass &&
    controlUnits.every((u) => PASS_CONTROL_STATES.has(String(u.causal_role?.outcome || "").toUpperCase()));

  // 3. Causal intervention effect invariant.
  const interventionUnits = retainedUnits.filter((u) => u.unit_kind === "INTERVENTION");
  const causalInterventionIntact =
    interventionUnits.length > 0 &&
    interventionUnits.some((u) => CAUSAL_EFFECT_STATES.has(String(u.causal_role?.outcome || "").toUpperCase())) &&
    interventionUnits.every((u) => !FAILED_INTERVENTION_STATES.has(String(u.causal_role?.outcome || "").toUpperCase()));

  // 4. All required behavioral causal conditions remain intact (e.g., exact replay / core transitions).
  const requiredBehaviorIds = allUnits
    .filter((u) => u.causal_role?.required_for_behavior === true)
    .map((u) => u.unit_id);
  const requiredConditionsIntact = requiredBehaviorIds.every((uid) => retainedSet.has(uid));

  // 5. Required replay-backed behavioral predicate with determinism double-check.
  //    Structural checks alone NEVER authorize unit removal or promotion.
  if (typeof oraclePredicate !== "function") {
    return {
      result: "INCONCLUSIVE",
      fixture_digest: fixtureDigest,
      invariants: {
        dependency_closed: dependencyClosed,
        controls_intact: allControlsPass,
        causal_intervention_intact: causalInterventionIntact,
        required_behavior_conditions_intact: requiredConditionsIntact,
        external_predicate_preserved: false,
      },
      reason_code: "INCONCLUSIVE_SOURCE",
    };
  }

  const frozenUnitsA = Object.freeze(retainedUnits.map((u) => Object.freeze(structuredClone(u))));
  const frozenUnitsB = Object.freeze(retainedUnits.map((u) => Object.freeze(structuredClone(u))));
  const evalContext = {
    ...context,
    has_witness_units: allUnits.some((u) => u.unit_kind === "WITNESS_UNIT"),
  };
  const first = normalizeOraclePredicateOutput(oraclePredicate(frozenUnitsA, evalContext));
  const second = normalizeOraclePredicateOutput(oraclePredicate(frozenUnitsB, evalContext));
  if (first !== second) {
    return {
      result: "INVALID",
      fixture_digest: fixtureDigest,
      invariants: {
        dependency_closed: dependencyClosed,
        controls_intact: allControlsPass,
        causal_intervention_intact: causalInterventionIntact,
        required_behavior_conditions_intact: requiredConditionsIntact,
        external_predicate_preserved: false,
      },
      reason_code: "ORACLE_DISAGREEMENT",
    };
  }
  if (first === "INVALID" || first === "INCONCLUSIVE") {
    return {
      result: first,
      fixture_digest: fixtureDigest,
      invariants: {
        dependency_closed: dependencyClosed,
        controls_intact: allControlsPass,
        causal_intervention_intact: causalInterventionIntact,
        required_behavior_conditions_intact: requiredConditionsIntact,
        external_predicate_preserved: false,
      },
      reason_code: first === "INVALID" ? "ORACLE_DISAGREEMENT" : "INCONCLUSIVE_SOURCE",
    };
  }
  const externalPredicatePreserved = first === "PRESERVED";

  const preserved =
    dependencyClosed &&
    allControlsPass &&
    causalInterventionIntact &&
    requiredConditionsIntact &&
    externalPredicatePreserved;

  return {
    result: preserved ? "PRESERVED" : "NOT_PRESERVED",
    fixture_digest: fixtureDigest,
    invariants: {
      dependency_closed: dependencyClosed,
      controls_intact: allControlsPass,
      causal_intervention_intact: causalInterventionIntact,
      required_behavior_conditions_intact: requiredConditionsIntact,
      external_predicate_preserved: externalPredicatePreserved,
    },
    reason_code: preserved ? "COMPILED_OK" : "OVER_MINIMIZATION_BLOCKED",
  };
}

function normalizeOraclePredicateOutput(raw) {
  if (raw === true) return "PRESERVED";
  if (raw === false) return "NOT_PRESERVED";
  if (raw === "PRESERVED" || raw === "NOT_PRESERVED" || raw === "INCONCLUSIVE" || raw === "INVALID") {
    return raw;
  }
  if (isPlainObject(raw) && typeof raw.result === "string") {
    return normalizeOraclePredicateOutput(raw.result);
  }
  return "INVALID";
}

function partitionUnits(ids, n) {
  if (!ids.length) return [];
  const k = Math.max(1, Math.min(n, ids.length));
  const base = Math.floor(ids.length / k);
  const rem = ids.length % k;
  const chunks = [];
  let idx = 0;
  for (let i = 0; i < k; i += 1) {
    const take = base + (i < rem ? 1 : 0);
    if (take > 0) chunks.push(ids.slice(idx, idx + take));
    idx += take;
  }
  return chunks;
}

function buildAuditRecord({
  compileId,
  recordIndex,
  phase,
  proposalId,
  proposalPayload,
  removedUnitIds,
  closureUnitIds,
  oracleIdentity,
  oracleResult,
  replayRequestDigest,
  replayResultDigest,
  budgetBefore,
  budgetAfter,
  decision,
  reasonCode,
  previousRecordDigest,
  occurredAt,
  protectedArtifactRefs,
}) {
  if (!VALID_REASON_CODE_SET.has(reasonCode)) {
    throw new Error(`Audit record reason_code not in v0.5 catalog: ${reasonCode}`);
  }
  const core = {
    schema_version: "compiler-audit-record/0.5",
    audit_version: COMPILER_AUDIT_VERSION,
    compile_id: compileId,
    record_index: recordIndex,
    phase,
    proposal_id: sanitizeIdToken(proposalId, `prop.${recordIndex}`),
    proposal_digest: sha256Digest(proposalPayload),
    removed_unit_ids: [...removedUnitIds].sort(),
    closure_unit_ids: [...closureUnitIds].sort(),
    oracle_identity: structuredClone(oracleIdentity),
    oracle_result: oracleResult,
    replay_request_digest: replayRequestDigest ?? null,
    replay_result_digest: replayResultDigest ?? null,
    budget_before: {
      max_oracle_calls: budgetBefore.max_oracle_calls,
      used: budgetBefore.used,
    },
    budget_after: {
      max_oracle_calls: budgetAfter.max_oracle_calls,
      used: budgetAfter.used,
    },
    decision,
    reason_code: reasonCode,
    previous_record_digest: previousRecordDigest ?? null,
    occurred_at: occurredAt,
    protected_artifact_refs: [...protectedArtifactRefs].sort(),
  };
  return {
    ...core,
    record_digest: sha256Digest(core),
  };
}

/**
 * Run the PSR-2 Phenomenon Compiler Oracle & Dependency-Closed Minimization pipeline.
 *
 * @param {object} input
 */
export function runPsr2CompilerOracle(input) {
  if (!isPlainObject(input)) {
    throw new Error("runPsr2CompilerOracle input must be a plain object");
  }

  // Deep-clone inputs so history is NEVER mutated.
  const labResult = input.lab_result !== undefined ? structuredClone(input.lab_result) : null;
  const labAudit = input.lab_audit !== undefined ? structuredClone(input.lab_audit) : null;
  const observatoryRun = input.observatory_run !== undefined ? structuredClone(input.observatory_run) : null;
  const unitManifest = input.unit_manifest !== undefined ? structuredClone(input.unit_manifest) : null;
  const tsReplayWitness = isPlainObject(input.ts_replay_witness) ? structuredClone(input.ts_replay_witness) : null;
  const oraclePredicate = typeof input.oracle_predicate === "function" ? input.oracle_predicate : null;

  // Fail-closed recursive secret scan on all structured inputs BEFORE processing.
  assertZeroSecrets(
    {
      lab_result: labResult,
      lab_audit: labAudit,
      observatory_run: observatoryRun,
      unit_manifest: unitManifest,
      ts_replay_witness: tsReplayWitness,
      metadata: input.metadata ?? null,
    },
    "compiler_input",
  );

  const exportClass = VALID_EXPORT_CLASSES.has(input.export_class) ? input.export_class : "RESEARCH_ISOLATED";
  const maxOracleCalls =
    typeof input.max_oracle_calls === "number" && Number.isInteger(input.max_oracle_calls) && input.max_oracle_calls > 0
      ? input.max_oracle_calls
      : 256;
  const recordedAt = isNonEmptyString(input.recorded_at) ? input.recorded_at.trim() : DEFAULT_RECORDED_AT;

  const baseIdSuffix = sanitizeIdToken(
    isPlainObject(labResult) ? labResult.lab_result_id || labResult.experiment_id : "invalid",
    "unknown",
  );
  const compileId = isNonEmptyString(input.compile_id)
    ? sanitizeIdToken(input.compile_id)
    : `compile.${baseIdSuffix}`;
  const compilerResultId = `cresult.${baseIdSuffix}`;
  const oracleId = `oracle.${baseIdSuffix}`;

  const targetBehavior = {
    schema_version: "compiler-target-behavior/0.5",
    source_lab_result_id: isPlainObject(labResult) ? labResult.lab_result_id ?? null : null,
    source_experiment_id: isPlainObject(labResult) ? labResult.experiment_id ?? null : null,
    source_candidate_ids: isPlainObject(labResult) && Array.isArray(labResult.source_candidate_ids)
      ? [...labResult.source_candidate_ids].sort()
      : [],
    predicate_kind: "BEHAVIORAL_CAUSAL_CONJUNCTION",
    required_invariants: [
      "dependency_closed",
      "controls_intact",
      "causal_intervention_intact",
      "required_behavior_conditions_intact",
    ],
    zero_scalar_ranking: true,
  };
  const equivalenceBoundary = {
    schema_version: "compiler-equivalence-boundary/0.5",
    generalization_boundary: VALID_GENERALIZATION_BOUNDARIES.has(input.generalization_boundary)
      ? input.generalization_boundary
      : "SCENARIO_FAMILY",
    allowed_variation: isPlainObject(input.allowed_variation)
      ? structuredClone(input.allowed_variation)
      : { deterministic_state_digest_delta: 0 },
    required_controls: ["BASELINE", "SHAM_CONTROL"],
    failed_experiments_retained: true,
  };

  const targetDigest = sha256Digest(targetBehavior);
  const boundaryDigest = sha256Digest(equivalenceBoundary);
  const labAuditList = normalizeAuditRecords(labAudit);
  const sourceDigest = computeCompilerSourceDigest(labResult, labAuditList, observatoryRun);

  const oracleIdentity = {
    oracle_id: oracleId,
    oracle_version: COMPILER_VERSION,
    predicate_kind: targetBehavior.predicate_kind,
    target_digest: targetDigest,
    boundary_digest: boundaryDigest,
    deterministic_replay_predicate: oraclePredicate !== null,
    ...(tsReplayWitness
      ? {
          execution_mode: tsReplayWitness.execution_mode,
          source_state_digest: tsReplayWitness.source_state_digest,
          minimal_witness_state_digest: tsReplayWitness.minimal_witness_state_digest,
          witness_digest: tsReplayWitness.witness_digest,
        }
      : {}),
  };

  const auditRecords = [];
  let prevDigest = null;
  const oracleCounts = {
    calls: 0,
    preserved: 0,
    not_preserved: 0,
    inconclusive: 0,
    invalid: 0,
    cache_hits: 0,
  };

  function appendAudit({
    phase,
    proposalId,
    proposalPayload,
    removedUnitIds = [],
    closureUnitIds = [],
    oracleResult = null,
    replayRequestDigest = null,
    replayResultDigest = null,
    usedBefore,
    usedAfter,
    decision,
    reasonCode,
    protectedArtifactRefs = [],
  }) {
    const rec = buildAuditRecord({
      compileId,
      recordIndex: auditRecords.length,
      phase,
      proposalId,
      proposalPayload,
      removedUnitIds,
      closureUnitIds,
      oracleIdentity,
      oracleResult,
      replayRequestDigest,
      replayResultDigest,
      budgetBefore: { max_oracle_calls: maxOracleCalls, used: usedBefore },
      budgetAfter: { max_oracle_calls: maxOracleCalls, used: usedAfter },
      decision,
      reasonCode,
      previousRecordDigest: prevDigest,
      occurredAt: offsetIsoTimestamp(recordedAt, auditRecords.length),
      protectedArtifactRefs,
    });
    auditRecords.push(rec);
    prevDigest = rec.record_digest;
    return rec;
  }

  // Phase 1: ADMISSION & CONTROL HONESTY CHECK
  const admission = evaluateAdmissionAndControls(labResult, exportClass);
  const primaryAdmissionReason = admission.reason_codes[0];

  appendAudit({
    phase: "ADMISSION",
    proposalId: "prop.admission",
    proposalPayload: {
      lab_result_id: isPlainObject(labResult) ? labResult.lab_result_id ?? null : null,
      export_class: exportClass,
      admitted: admission.admitted,
    },
    usedBefore: 0,
    usedAfter: 0,
    decision: admission.admitted ? "ADMIT" : "BLOCK",
    reasonCode: primaryAdmissionReason,
    protectedArtifactRefs: [],
  });

  if (!admission.admitted) {
    appendAudit({
      phase: "ABORT",
      proposalId: "prop.abort.admission",
      proposalPayload: {
        status: admission.status,
        reason_codes: admission.reason_codes,
      },
      usedBefore: 0,
      usedAfter: 0,
      decision: "BLOCKED",
      reasonCode: primaryAdmissionReason,
      protectedArtifactRefs: [],
    });

    const auditRootDigest = auditRecords[auditRecords.length - 1].record_digest;
    const resultCore = {
      schema_version: "compiler-result/0.5",
      compiler_result_id: compilerResultId,
      compile_id: compileId,
      status: admission.status,
      source_digest: sourceDigest,
      minimal_fixture_digest: null,
      target_digest: targetDigest,
      boundary_digest: boundaryDigest,
      unit_counts: {
        source: 0,
        retained: 0,
        removed: 0,
        protected: 0,
      },
      oracle_counts: { ...oracleCounts },
      minimality_status: "NOT_MINIMIZED",
      promotion_status: "BLOCKED",
      captured_test_id: null,
      reason_codes: normalizeReasonCodes(admission.reason_codes),
      supporting_evidence: isPlainObject(labResult) && Array.isArray(labResult.supporting_evidence)
        ? structuredClone(labResult.supporting_evidence)
        : [],
      counterevidence: [
        ...(isPlainObject(labResult) && Array.isArray(labResult.counterevidence)
          ? structuredClone(labResult.counterevidence)
          : []),
        admission.detail,
      ],
      confounds: isPlainObject(labResult) && Array.isArray(labResult.confounds)
        ? structuredClone(labResult.confounds)
        : [],
      audit_root_digest: auditRootDigest,
      claim_label: "NOT_COMPUTABLE",
      simple_status: admission.simple_status,
    };

    const compilerResult = {
      ...resultCore,
      digest: sha256Digest(resultCore),
    };

    assertZeroSecrets({ compiler_result: compilerResult, compiler_audit_records: auditRecords }, "compiler_blocked_output");

    return {
      ok: false,
      status: compilerResult.status,
      compile_id: compileId,
      captured_test: null,
      compiler_result: compilerResult,
      compiler_audit_record: auditRecords[auditRecords.length - 1],
      compiler_audit_records: auditRecords,
      oracle_spec: {
        oracle_identity: oracleIdentity,
        target_behavior: targetBehavior,
        equivalence_boundary: equivalenceBoundary,
        retained_units: [],
        removed_units: [],
        all_units: [],
      },
      ...(tsReplayWitness ? { ts_replay_witness: tsReplayWitness } : {}),
    };
  }

  // Phase 2: UNIT_EXTRACTION & DEPENDENCY_CLOSURE
  const allUnits = extractCausalUnits({ labResult, labAudit, observatoryRun, unitManifest, tsReplayWitness });
  const protectedUnitIds = allUnits.filter((u) => u.protected).map((u) => u.unit_id).sort();
  const byId = new Map(allUnits.map((u) => [u.unit_id, u]));

  appendAudit({
    phase: "UNIT_EXTRACTION",
    proposalId: "prop.unit-extraction",
    proposalPayload: { unit_ids: allUnits.map((u) => u.unit_id) },
    usedBefore: oracleCounts.calls,
    usedAfter: oracleCounts.calls,
    decision: "EXTRACTED",
    reasonCode: "COMPILED_OK",
    protectedArtifactRefs: protectedUnitIds,
  });

  appendAudit({
    phase: "DEPENDENCY_CLOSURE",
    proposalId: "prop.dependency-graph",
    proposalPayload: {
      edges: allUnits.flatMap((u) => (u.depends_on || []).map((dep) => ({ from: u.unit_id, to: dep }))),
    },
    usedBefore: oracleCounts.calls,
    usedAfter: oracleCounts.calls,
    decision: "CLOSED",
    reasonCode: "COMPILED_OK",
    protectedArtifactRefs: protectedUnitIds,
  });

  // Oracle memoization cache keyed by sorted retained unit list.
  const oracleCache = new Map();
  let budgetExhausted = false;
  let oracleDisagreement = false;

  function invokeOracle(candidateRetainedIds) {
    const sortedIds = [...candidateRetainedIds].sort();
    const cacheKey = canonicalJson(sortedIds);
    const reqDigest = sha256Digest({ compile_id: compileId, retained_unit_ids: sortedIds, target_digest: targetDigest });

    if (oracleCache.has(cacheKey)) {
      oracleCounts.cache_hits += 1;
      const cached = oracleCache.get(cacheKey);
      return {
        ...cached,
        cache_hit: true,
        replay_request_digest: reqDigest,
        replay_result_digest: sha256Digest({ result: cached.result, fixture_digest: cached.fixture_digest }),
      };
    }

    if (oracleCounts.calls >= maxOracleCalls) {
      budgetExhausted = true;
      return null;
    }

    oracleCounts.calls += 1;
    const evaluation = evaluateBehavioralOracle({
      retainedIds: sortedIds,
      allUnits,
      oraclePredicate,
      context: {
        compile_id: compileId,
        lab_result_id: labResult.lab_result_id,
        experiment_id: labResult.experiment_id,
      },
    });

    if (evaluation.result === "PRESERVED") oracleCounts.preserved += 1;
    else if (evaluation.result === "NOT_PRESERVED") oracleCounts.not_preserved += 1;
    else if (evaluation.result === "INCONCLUSIVE") oracleCounts.inconclusive += 1;
    else {
      oracleCounts.invalid += 1;
      if (evaluation.reason_code === "ORACLE_DISAGREEMENT") {
        oracleDisagreement = true;
      }
    }

    oracleCache.set(cacheKey, evaluation);
    return {
      ...evaluation,
      cache_hit: false,
      replay_request_digest: reqDigest,
      replay_result_digest: sha256Digest({ result: evaluation.result, fixture_digest: evaluation.fixture_digest }),
    };
  }

  // Phase 3: SOURCE_REPLAY verification before any minimization.
  let retained = new Set(allUnits.map((u) => u.unit_id));
  const usedBeforeSrc = oracleCounts.calls;
  const sourceEval = invokeOracle(retained);
  const missingOraclePredicate = oraclePredicate === null;

  appendAudit({
    phase: "SOURCE_REPLAY",
    proposalId: "prop.source-replay",
    proposalPayload: { retained_unit_ids: [...retained].sort(), deterministic_replay_predicate: !missingOraclePredicate },
    oracleResult: sourceEval ? sourceEval.result : "INVALID",
    replayRequestDigest: sourceEval?.replay_request_digest ?? null,
    replayResultDigest: sourceEval?.replay_result_digest ?? null,
    usedBefore: usedBeforeSrc,
    usedAfter: oracleCounts.calls,
    decision: sourceEval?.result === "PRESERVED"
      ? "SOURCE_PRESERVED"
      : missingOraclePredicate
        ? "UNVERIFIED_NO_ORACLE_PREDICATE"
        : "SOURCE_FAILED",
    reasonCode: sourceEval?.result === "PRESERVED"
      ? "COMPILED_OK"
      : sourceEval?.reason_code === "ORACLE_DISAGREEMENT"
        ? "ORACLE_DISAGREEMENT"
        : "INCONCLUSIVE_SOURCE",
    protectedArtifactRefs: protectedUnitIds,
  });

  if (!sourceEval || sourceEval.result !== "PRESERVED") {
    const failReason = sourceEval?.reason_code === "ORACLE_DISAGREEMENT" ? "ORACLE_DISAGREEMENT" : "INCONCLUSIVE_SOURCE";
    appendAudit({
      phase: "ABORT",
      proposalId: "prop.abort.source",
      proposalPayload: { reason_code: failReason, missing_oracle_predicate: missingOraclePredicate },
      oracleResult: sourceEval?.result ?? "INVALID",
      usedBefore: oracleCounts.calls,
      usedAfter: oracleCounts.calls,
      decision: missingOraclePredicate ? "BLOCKED_UNVERIFIED_ORACLE" : "ABORTED",
      reasonCode: failReason,
      protectedArtifactRefs: protectedUnitIds,
    });

    const auditRootDigest = auditRecords[auditRecords.length - 1].record_digest;
    const resultCore = {
      schema_version: "compiler-result/0.5",
      compiler_result_id: compilerResultId,
      compile_id: compileId,
      status: failReason === "ORACLE_DISAGREEMENT" ? "INVALID_EVIDENCE" : "INCONCLUSIVE",
      source_digest: sourceDigest,
      minimal_fixture_digest: null,
      target_digest: targetDigest,
      boundary_digest: boundaryDigest,
      unit_counts: {
        source: allUnits.length,
        retained: retained.size,
        removed: 0,
        protected: protectedUnitIds.length,
      },
      oracle_counts: { ...oracleCounts },
      minimality_status: "NOT_MINIMIZED",
      promotion_status: "BLOCKED",
      captured_test_id: null,
      reason_codes: normalizeReasonCodes([failReason]),
      supporting_evidence: Array.isArray(labResult.supporting_evidence) ? structuredClone(labResult.supporting_evidence) : [],
      counterevidence: [
        ...(Array.isArray(labResult.counterevidence) ? structuredClone(labResult.counterevidence) : []),
        missingOraclePredicate
          ? "No replay-backed behavioral oracle_predicate was supplied; structural checks alone cannot authorize unit removal or promotion"
          : "Source behavioral oracle did not preserve target behavior before minimization",
      ],
      confounds: Array.isArray(labResult.confounds) ? structuredClone(labResult.confounds) : [],
      audit_root_digest: auditRootDigest,
      claim_label: "NOT_COMPUTABLE",
      simple_status: "Could not capture",
    };

    const compilerResult = { ...resultCore, digest: sha256Digest(resultCore) };
    assertZeroSecrets({ compiler_result: compilerResult, compiler_audit_records: auditRecords }, "compiler_source_failed_output");

    return {
      ok: false,
      status: compilerResult.status,
      compile_id: compileId,
      captured_test: null,
      compiler_result: compilerResult,
      compiler_audit_record: auditRecords[auditRecords.length - 1],
      compiler_audit_records: auditRecords,
      oracle_spec: {
        oracle_identity: oracleIdentity,
        target_behavior: targetBehavior,
        equivalence_boundary: equivalenceBoundary,
        retained_units: allUnits.filter((u) => retained.has(u.unit_id)),
        removed_units: [],
        all_units: allUnits,
      },
      ...(tsReplayWitness ? { ts_replay_witness: tsReplayWitness } : {}),
    };
  }

  // Phase 4: DEPENDENCY-CLOSED HIERARCHICAL DDMIN + 1-MINIMAL SWEEP
  const overMinimizationEvents = [];

  function attemptRemoval(candidateIds, proposalId) {
    if (budgetExhausted || oracleDisagreement) return false;
    const removable = new Set(
      [...candidateIds].filter((uid) => {
        const u = byId.get(uid);
        return retained.has(uid) && u && u.eligible_for_removal && !u.protected;
      }),
    );
    if (removable.size === 0) return false;

    const closure = computeDependencyClosure(removable, allUnits);
    if (closure.touchesProtected) {
      appendAudit({
        phase: "MINIMIZATION",
        proposalId,
        proposalPayload: { candidate: [...removable].sort(), closure: closure.closureAddedIds },
        removedUnitIds: [...removable].sort(),
        closureUnitIds: closure.closureAddedIds,
        oracleResult: null,
        usedBefore: oracleCounts.calls,
        usedAfter: oracleCounts.calls,
        decision: "REJECT_PROTECTED",
        reasonCode: "PROTECTED_UNIT",
        protectedArtifactRefs: protectedUnitIds,
      });
      return false;
    }

    const nextRetained = new Set([...retained].filter((uid) => !closure.closedRemoveIds.includes(uid)));
    if (nextRetained.size === 0) return false;

    const usedBefore = oracleCounts.calls;
    const ev = invokeOracle(nextRetained);
    if (!ev) {
      appendAudit({
        phase: "MINIMIZATION",
        proposalId,
        proposalPayload: { candidate: [...removable].sort(), closure: closure.closureAddedIds },
        removedUnitIds: [...removable].sort(),
        closureUnitIds: closure.closureAddedIds,
        oracleResult: null,
        usedBefore,
        usedAfter: oracleCounts.calls,
        decision: "STOP_BUDGET",
        reasonCode: "BUDGET_EXHAUSTED",
        protectedArtifactRefs: protectedUnitIds,
      });
      return false;
    }

    if (ev.result === "PRESERVED") {
      retained = nextRetained;
      appendAudit({
        phase: "MINIMIZATION",
        proposalId,
        proposalPayload: { candidate: [...removable].sort(), closure: closure.closureAddedIds },
        removedUnitIds: [...removable].sort(),
        closureUnitIds: closure.closureAddedIds,
        oracleResult: ev.result,
        replayRequestDigest: ev.replay_request_digest,
        replayResultDigest: ev.replay_result_digest,
        usedBefore,
        usedAfter: oracleCounts.calls,
        decision: "ACCEPT_REMOVAL",
        reasonCode: "COMPILED_OK",
        protectedArtifactRefs: protectedUnitIds,
      });
      return true;
    }

    const rejectReason = ev.reason_code === "ORACLE_DISAGREEMENT" ? "ORACLE_DISAGREEMENT" : "OVER_MINIMIZATION_BLOCKED";
    overMinimizationEvents.push({
      proposal_id: proposalId,
      restored_units: closure.closedRemoveIds,
      oracle_result: ev.result,
    });
    appendAudit({
      phase: "MINIMIZATION",
      proposalId,
      proposalPayload: { candidate: [...removable].sort(), closure: closure.closureAddedIds },
      removedUnitIds: [...removable].sort(),
      closureUnitIds: closure.closureAddedIds,
      oracleResult: ev.result,
      replayRequestDigest: ev.replay_request_digest,
      replayResultDigest: ev.replay_result_digest,
      usedBefore,
      usedAfter: oracleCounts.calls,
      decision: "REJECT_RESTORE",
      reasonCode: rejectReason,
      protectedArtifactRefs: protectedUnitIds,
    });
    return false;
  }

  for (const layer of LAYER_ORDER) {
    if (budgetExhausted || oracleDisagreement) break;
    let layerIds = allUnits
      .filter((u) => u.layer === layer && retained.has(u.unit_id) && u.eligible_for_removal && !u.protected)
      .map((u) => u.unit_id)
      .sort();
    if (layerIds.length === 0) continue;

    let n = 2;
    let round = 0;
    while (layerIds.length > 0 && !budgetExhausted && !oracleDisagreement) {
      round += 1;
      const chunks = partitionUnits(layerIds, Math.min(n, layerIds.length));
      let progressed = false;

      for (let i = 0; i < chunks.length; i += 1) {
        if (attemptRemoval(chunks[i], `prop.${layer.toLowerCase()}.chunk.${round}.${i}`)) {
          progressed = true;
          layerIds = layerIds.filter((uid) => retained.has(uid));
          n = Math.max(n - 1, 2);
          break;
        }
      }
      if (progressed) continue;

      if (chunks.length > 1) {
        for (let i = 0; i < chunks.length; i += 1) {
          const chunkSet = new Set(chunks[i]);
          const complement = layerIds.filter((uid) => !chunkSet.has(uid));
          if (complement.length > 0 && attemptRemoval(complement, `prop.${layer.toLowerCase()}.complement.${round}.${i}`)) {
            progressed = true;
            layerIds = layerIds.filter((uid) => retained.has(uid));
            n = Math.max(n - 1, 2);
            break;
          }
        }
      }
      if (progressed) continue;

      if (n >= layerIds.length) break;
      n = Math.min(n * 2, layerIds.length);
    }
  }

  // Final deterministic 1-unit sweep to confirm 1-minimality.
  let sweepChanged = true;
  let sweepPass = 0;
  while (sweepChanged && !budgetExhausted && !oracleDisagreement) {
    sweepChanged = false;
    sweepPass += 1;
    const candidates = [...retained]
      .filter((uid) => {
        const u = byId.get(uid);
        return u && u.eligible_for_removal && !u.protected;
      })
      .sort();
    for (const uid of candidates) {
      if (attemptRemoval([uid], `prop.sweep.${sweepPass}.${uid}`)) {
        sweepChanged = true;
        break;
      }
    }
  }

  // Verify 1-minimality over remaining removable units.
  let oneMinimal = !budgetExhausted && !oracleDisagreement;
  if (oneMinimal) {
    const removableRemaining = [...retained]
      .filter((uid) => {
        const u = byId.get(uid);
        return u && u.eligible_for_removal && !u.protected;
      })
      .sort();
    for (const uid of removableRemaining) {
      const closure = computeDependencyClosure(new Set([uid]), allUnits);
      if (closure.touchesProtected) continue;
      const probe = [...retained].filter((id) => !closure.closedRemoveIds.includes(id));
      const ev = invokeOracle(probe);
      if (!ev) {
        oneMinimal = false;
        break;
      }
      if (ev.result === "PRESERVED") {
        oneMinimal = false;
        break;
      }
    }
  }

  // Phase 5: Final ORACLE + CONTROLS verification on minimal retained fixture.
  const retainedSorted = [...retained].sort();
  const removedSorted = allUnits.map((u) => u.unit_id).filter((uid) => !retained.has(uid)).sort();
  const usedBeforeFinal = oracleCounts.calls;
  const finalEval = invokeOracle(retainedSorted) || evaluateBehavioralOracle({
    retainedIds: retainedSorted,
    allUnits,
    oraclePredicate,
    context: {
      compile_id: compileId,
      lab_result_id: labResult.lab_result_id,
      experiment_id: labResult.experiment_id,
    },
  });
  const minimalFixtureDigest = finalEval.fixture_digest;

  const finalCompiled = !budgetExhausted && !oracleDisagreement && finalEval.result === "PRESERVED";
  const finalStatus = oracleDisagreement
    ? "INVALID_EVIDENCE"
    : budgetExhausted
      ? "BUDGET_EXHAUSTED"
      : finalEval.result === "PRESERVED"
        ? "COMPILED"
        : "INCONCLUSIVE";
  const minimalityStatus = budgetExhausted
    ? "PARTIALLY_MINIMIZED"
    : oneMinimal
      ? "ONE_MINIMAL"
      : "NOT_MINIMIZED";
  const finalReasonCodes = normalizeReasonCodes(
    oracleDisagreement
      ? ["ORACLE_DISAGREEMENT"]
      : budgetExhausted
        ? ["BUDGET_EXHAUSTED"]
        : finalCompiled
          ? ["COMPILED_OK"]
          : ["INCONCLUSIVE_SOURCE"],
  );

  appendAudit({
    phase: "ORACLE",
    proposalId: "prop.final-oracle",
    proposalPayload: { retained_unit_ids: retainedSorted, minimal_fixture_digest: minimalFixtureDigest },
    oracleResult: finalEval.result,
    replayRequestDigest: finalEval.replay_request_digest ?? null,
    replayResultDigest: finalEval.replay_result_digest ?? null,
    usedBefore: usedBeforeFinal,
    usedAfter: oracleCounts.calls,
    decision: finalCompiled ? "FINAL_PRESERVED" : "FINAL_NOT_PRESERVED",
    reasonCode: finalReasonCodes[0],
    protectedArtifactRefs: protectedUnitIds,
  });

  appendAudit({
    phase: "CONTROLS",
    proposalId: "prop.controls-verify",
    proposalPayload: {
      controls_intact: finalEval.invariants.controls_intact,
      causal_intervention_intact: finalEval.invariants.causal_intervention_intact,
    },
    oracleResult: finalEval.result,
    usedBefore: oracleCounts.calls,
    usedAfter: oracleCounts.calls,
    decision: finalEval.invariants.controls_intact ? "CONTROLS_PASS" : "CONTROLS_FAIL",
    reasonCode: finalEval.invariants.controls_intact ? "COMPILED_OK" : "CONTROL_FAILED",
    protectedArtifactRefs: protectedUnitIds,
  });

  const capturedTestId = finalCompiled ? `ctest.${baseIdSuffix}` : null;

  appendAudit({
    phase: "PACKAGING",
    proposalId: "prop.package",
    proposalPayload: {
      captured_test_id: capturedTestId,
      minimal_fixture_digest: minimalFixtureDigest,
      minimality_status: minimalityStatus,
    },
    usedBefore: oracleCounts.calls,
    usedAfter: oracleCounts.calls,
    decision: finalCompiled ? "PACKAGED" : "NOT_PACKAGED",
    reasonCode: finalReasonCodes[0],
    protectedArtifactRefs: protectedUnitIds,
  });

  const promotionStatus = finalCompiled ? "PROMOTABLE" : budgetExhausted ? "CANDIDATE" : "BLOCKED";
  appendAudit({
    phase: finalCompiled ? "PROMOTION" : "ABORT",
    proposalId: finalCompiled ? "prop.promote" : "prop.halt",
    proposalPayload: {
      promotion_status: promotionStatus,
      reason_codes: finalReasonCodes,
    },
    usedBefore: oracleCounts.calls,
    usedAfter: oracleCounts.calls,
    decision: promotionStatus,
    reasonCode: finalReasonCodes[0],
    protectedArtifactRefs: protectedUnitIds,
  });

  const auditRootDigest = auditRecords[auditRecords.length - 1].record_digest;
  const claimLabel = finalCompiled ? normalizeClaimLabel(labResult.claim_label) : "NOT_COMPUTABLE";

  const compilerResultCore = {
    schema_version: "compiler-result/0.5",
    compiler_result_id: compilerResultId,
    compile_id: compileId,
    status: finalStatus,
    source_digest: sourceDigest,
    minimal_fixture_digest: minimalFixtureDigest,
    target_digest: targetDigest,
    boundary_digest: boundaryDigest,
    unit_counts: {
      source: allUnits.length,
      retained: retainedSorted.length,
      removed: removedSorted.length,
      protected: protectedUnitIds.length,
    },
    oracle_counts: { ...oracleCounts },
    minimality_status: minimalityStatus,
    promotion_status: promotionStatus,
    captured_test_id: capturedTestId,
    reason_codes: finalReasonCodes,
    supporting_evidence: Array.isArray(labResult.supporting_evidence)
      ? structuredClone(labResult.supporting_evidence)
      : [],
    counterevidence: [
      ...(Array.isArray(labResult.counterevidence) ? structuredClone(labResult.counterevidence) : []),
      ...overMinimizationEvents.map(
        (ev) => `over_minimization_blocked:${ev.proposal_id}:restored=${ev.restored_units.join(",")}`,
      ),
    ],
    confounds: Array.isArray(labResult.confounds) ? structuredClone(labResult.confounds) : [],
    audit_root_digest: auditRootDigest,
    claim_label: claimLabel,
    simple_status: finalCompiled
      ? "Captured"
      : budgetExhausted
        ? "Could not fully minimize"
        : "Could not capture",
  };

  const compilerResult = {
    ...compilerResultCore,
    digest: sha256Digest(compilerResultCore),
  };

  const retainedUnitObjects = allUnits.filter((u) => retained.has(u.unit_id));
  const removedUnitObjects = allUnits.filter((u) => !retained.has(u.unit_id));
  const oraclePredicateDigest = sha256Digest({
    oracle_identity: oracleIdentity,
    target_behavior: targetBehavior,
    equivalence_boundary: equivalenceBoundary,
    minimal_fixture_digest: minimalFixtureDigest,
    retained_unit_ids: retainedSorted,
  });

  let capturedTest = null;
  if (finalCompiled && capturedTestId) {
    const simpleRequired = retainedUnitObjects.map((u) => u.label).sort();
    const simpleRemoved = removedUnitObjects.map((u) => u.label).sort();
    const requiredCapabilities = Array.from(
      new Set(
        retainedUnitObjects
          .filter((u) => u.unit_kind === "CONTROL" || u.unit_kind === "INTERVENTION")
          .map((u) => u.unit_kind.toLowerCase()),
      ),
    ).sort();

    const capturedTestCore = {
      schema_version: "captured-test/0.5",
      captured_test_id: capturedTestId,
      captured_test_version: CAPTURED_TEST_VERSION,
      title: isNonEmptyString(input.title)
        ? input.title.trim()
        : `Captured causal behavior for ${labResult.experiment_id}`,
      description: isNonEmptyString(input.description)
        ? input.description.trim()
        : `Dependency-closed minimal behavioral test derived from ${labResult.lab_result_id} under verified baseline and sham controls.`,
      source_compile_id: compileId,
      source_lab_result_id: labResult.lab_result_id,
      source_experiment_ids: [labResult.experiment_id],
      source_candidate_ids: [...labResult.source_candidate_ids].sort(),
      fixture_ref: `research/compiler/${compileId}/minimal-fixture.json`,
      oracle_ref: `research/compiler/${compileId}/behavioral-oracle.json`,
      required_versions: {
        world: "world/v1",
        "agent-protocol": "agent-protocol/v1",
        compiler: COMPILER_VERSION,
        canonicalization: CANONICALIZATION_ID,
      },
      required_agent_capabilities: requiredCapabilities,
      seed_policy: "SOURCE_TRAJECTORY_SEED",
      replication_policy: "DECLARED_PLAN_BEFORE_COMPILE",
      behavioral_signature: {
        predicate_kind: targetBehavior.predicate_kind,
        oracle_predicate_digest: oraclePredicateDigest,
        minimal_fixture_digest: minimalFixtureDigest,
        target_digest: targetDigest,
        boundary_digest: boundaryDigest,
        retained_unit_ids: retainedSorted,
        removed_unit_ids: removedSorted,
        protected_unit_ids: protectedUnitIds,
        invariants: finalEval.invariants,
        zero_scalar_ranking: true,
        ...(tsReplayWitness
          ? {
              execution_mode: tsReplayWitness.execution_mode,
              source_state_digest: tsReplayWitness.source_state_digest,
              baseline_state_digest: tsReplayWitness.baseline_state_digest,
              minimal_witness_state_digest: tsReplayWitness.minimal_witness_state_digest,
              retained_witness_units: tsReplayWitness.retained_witness_units,
              removed_witness_units: tsReplayWitness.removed_witness_units,
            }
          : {}),
      },
      expected_result: {
        oracle: "PRESERVED",
        controls_intact: true,
        causal_intervention_intact: true,
        minimality_status: minimalityStatus,
      },
      allowed_variation: structuredClone(equivalenceBoundary.allowed_variation),
      minimality_status: minimalityStatus,
      evidence_refs: [
        `research/compiler/${compileId}/compiler-result.json`,
        `research/compiler/${compileId}/compiler-audit-ledger.jsonl`,
      ],
      counterevidence_refs: overMinimizationEvents.map(
        (ev) => `research/compiler/${compileId}/over-minimization/${ev.proposal_id}`,
      ),
      known_limits: [
        "Valid within declared equivalence boundary only",
        "Behavioral oracle verdict is categorical; no scalar ranking or capability score",
      ],
      known_confounds: Array.isArray(labResult.confounds) ? structuredClone(labResult.confounds) : [],
      generalization_boundary: equivalenceBoundary.generalization_boundary,
      claim_label: claimLabel,
      simple_required: simpleRequired,
      simple_removed: simpleRemoved,
      validation_summary: {
        oracle_calls: oracleCounts.calls,
        preserved_checks: oracleCounts.preserved,
        not_preserved_checks: oracleCounts.not_preserved,
        minimality_status: minimalityStatus,
        label: `${retainedSorted.length}/${allUnits.length} causal units retained (${minimalityStatus})`,
      },
      promotion_status: "PROMOTABLE",
      export_class: exportClass,
      provenance: {
        audit_root_digest: auditRootDigest,
        compiler_result_id: compilerResultId,
        compiler_result_digest: compilerResult.digest,
        source_lab_result_digest: labResult.digest,
        oracle_identity: oracleIdentity,
        canonicalization: CANONICALIZATION_ID,
        ...(tsReplayWitness
          ? {
              execution_mode: tsReplayWitness.execution_mode,
              ts_replay_witness_digest: tsReplayWitness.witness_digest,
              ts_replay_oracle_calls: tsReplayWitness.oracle_calls,
              determinism_reverified: tsReplayWitness.determinism_reverified,
              production_mutated: false,
            }
          : {}),
      },
    };

    capturedTest = {
      ...capturedTestCore,
      digest: sha256Digest(capturedTestCore),
    };
  }

  const output = {
    ok: finalCompiled,
    status: compilerResult.status,
    compile_id: compileId,
    captured_test: capturedTest,
    compiler_result: compilerResult,
    compiler_audit_record: auditRecords[auditRecords.length - 1],
    compiler_audit_records: auditRecords,
    oracle_spec: {
      oracle_identity: oracleIdentity,
      target_behavior: targetBehavior,
      equivalence_boundary: equivalenceBoundary,
      oracle_predicate_digest: oraclePredicateDigest,
      retained_units: retainedUnitObjects,
      removed_units: removedUnitObjects,
      all_units: allUnits,
    },
    ...(tsReplayWitness ? { ts_replay_witness: tsReplayWitness } : {}),
  };

  // Final defense-in-depth fail-closed zero-secret guard across ALL outputs.
  assertZeroSecrets(output, "compiler_output");
  return output;
}

/**
 * Execute the PSR-2 Phenomenon Compiler Oracle wired directly to the canonical
 * TypeScript world engine (`research-lab.ts:minimizeBehavioralWitness`) via
 * `workers/noema/src/psr2-ts-compiler-bridge.ts`.
 *
 * Keeps `runPsr2CompilerOracle` 100% synchronous while providing genuine real-engine
 * replay minimization whenever `replay_spec` is provided.
 *
 * @param {object} input
 */
export async function runCanonicalTsCompilerOracle(input) {
  if (!isPlainObject(input)) {
    throw new Error("runCanonicalTsCompilerOracle input must be a plain object");
  }

  const exportClass = VALID_EXPORT_CLASSES.has(input.export_class) ? input.export_class : "RESEARCH_ISOLATED";
  const admission = evaluateAdmissionAndControls(input.lab_result, exportClass);

  // If Lab admission fails (e.g. CONTROL_FAILED / NOT_READY / INVALID_EVIDENCE),
  // fail closed immediately via the canonical compiler admission gate.
  if (!admission.admitted || !input.replay_spec) {
    return runPsr2CompilerOracle(input);
  }

  const bridge =
    isPlainObject(input.ts_compiler_bridge) &&
    typeof input.ts_compiler_bridge.evaluateCanonicalTsReplayWitness === "function" &&
    typeof input.ts_compiler_bridge.createCanonicalTsReplayOraclePredicate === "function"
      ? input.ts_compiler_bridge
      : await loadCanonicalTsCompilerBridge();

  const tsReplayWitness = await bridge.evaluateCanonicalTsReplayWitness(input.replay_spec);
  const replayPredicate = bridge.createCanonicalTsReplayOraclePredicate(tsReplayWitness, input.lab_result);

  const {
    replay_spec: _replaySpec,
    ts_compiler_bridge: _bridge,
    ...compilerInput
  } = input;

  return runPsr2CompilerOracle({
    ...compilerInput,
    oracle_predicate: replayPredicate,
    ts_replay_witness: tsReplayWitness,
  });
}

/**
 * Deterministic verifier for compiled oracle artifacts (`captured_test` + `compiler_result`
 * + optional `compiler_audit_records` + optional `oracle_spec`).
 *
 * Rejects tampered captured tests, mutated oracle predicates, broken audit hash chains,
 * non-catalog reason codes, or secret leaks.
 */
export function verifyCompiledOracle(capturedTest, compilerResult, options = {}) {
  const errors = [];

  // 1. Fail-closed zero-secret scan.
  const secretViolations = findSecretViolations(
    {
      captured_test: capturedTest,
      compiler_result: compilerResult,
      audit_records: options.auditRecords ?? null,
      oracle_spec: options.oracleSpec ?? null,
    },
    "$",
  );
  if (secretViolations.length > 0) {
    errors.push(`secret_leak_detected:${secretViolations.map((v) => v.path).join(",")}`);
  }

  // 2. Validate compiler_result structure, reason codes, and digest.
  if (!isPlainObject(compilerResult)) {
    errors.push("compiler_result must be a plain object");
    return { ok: false, errors };
  }

  if (compilerResult.schema_version !== "compiler-result/0.5") {
    errors.push(`invalid compiler_result.schema_version: ${String(compilerResult.schema_version)}`);
  }
  if (!isNonEmptyString(compilerResult.digest) || !SHA256_PATTERN.test(compilerResult.digest)) {
    errors.push("compiler_result.digest missing or invalid");
  } else {
    const { digest, ...core } = compilerResult;
    const expected = sha256Digest(core);
    if (digest !== expected) {
      errors.push(`compiler_result.digest mismatch: expected ${expected}, got ${digest}`);
    }
  }

  if (!Array.isArray(compilerResult.reason_codes) || compilerResult.reason_codes.length === 0) {
    errors.push("compiler_result.reason_codes must be a non-empty array");
  } else {
    for (const rc of compilerResult.reason_codes) {
      if (!VALID_REASON_CODE_SET.has(rc)) {
        errors.push(`compiler_result contains non-catalog reason_code: ${String(rc)}`);
      }
    }
  }

  // 3. Validate captured_test when present (or required when status === "COMPILED").
  if (compilerResult.status === "COMPILED" && !isPlainObject(capturedTest)) {
    errors.push("captured_test is required when compiler_result.status is COMPILED");
  }

  if (isPlainObject(capturedTest)) {
    if (capturedTest.schema_version !== "captured-test/0.5") {
      errors.push(`invalid captured_test.schema_version: ${String(capturedTest.schema_version)}`);
    }
    if (!isNonEmptyString(capturedTest.digest) || !SHA256_PATTERN.test(capturedTest.digest)) {
      errors.push("captured_test.digest missing or invalid");
    } else {
      const { digest, ...ctCore } = capturedTest;
      const expectedCtDigest = sha256Digest(ctCore);
      if (digest !== expectedCtDigest) {
        errors.push(`captured_test.digest mismatch: expected ${expectedCtDigest}, got ${digest}`);
      }
    }

    // Cross-linkage invariants.
    if (capturedTest.source_compile_id !== compilerResult.compile_id) {
      errors.push("captured_test.source_compile_id does not match compiler_result.compile_id");
    }
    if (capturedTest.captured_test_id !== compilerResult.captured_test_id) {
      errors.push("captured_test.captured_test_id does not match compiler_result.captured_test_id");
    }
    if (capturedTest.minimality_status !== compilerResult.minimality_status) {
      errors.push("captured_test.minimality_status does not match compiler_result.minimality_status");
    }
    if (capturedTest.provenance?.audit_root_digest !== compilerResult.audit_root_digest) {
      errors.push("captured_test.provenance.audit_root_digest does not match compiler_result.audit_root_digest");
    }
    if (
      capturedTest.provenance?.compiler_result_digest &&
      capturedTest.provenance.compiler_result_digest !== compilerResult.digest
    ) {
      errors.push("captured_test.provenance.compiler_result_digest does not match compiler_result.digest");
    }

    // Behavioral oracle signature invariants.
    const sig = capturedTest.behavioral_signature;
    if (!isPlainObject(sig)) {
      errors.push("captured_test.behavioral_signature must be an object");
    } else {
      if (sig.target_digest !== compilerResult.target_digest) {
        errors.push("oracle target_digest mismatch between captured_test and compiler_result");
      }
      if (sig.boundary_digest !== compilerResult.boundary_digest) {
        errors.push("oracle boundary_digest mismatch between captured_test and compiler_result");
      }
      if (sig.minimal_fixture_digest !== compilerResult.minimal_fixture_digest) {
        errors.push("oracle minimal_fixture_digest mismatch between captured_test and compiler_result");
      }
      if (sig.zero_scalar_ranking !== true) {
        errors.push("behavioral_signature.zero_scalar_ranking must be true");
      }
      if (
        sig.invariants?.controls_intact !== true ||
        sig.invariants?.causal_intervention_intact !== true ||
        sig.invariants?.external_predicate_preserved !== true
      ) {
        errors.push("behavioral_signature invariants do not confirm intact controls, causal intervention, and replay-backed behavioral predicate");
      }
    }

    if (capturedTest.provenance?.oracle_identity?.deterministic_replay_predicate !== true) {
      errors.push("captured_test.provenance.oracle_identity.deterministic_replay_predicate must be true");
    }

    if (capturedTest.expected_result?.oracle !== "PRESERVED") {
      errors.push("captured_test.expected_result.oracle must be PRESERVED");
    }

    // Re-evaluate oracle spec & predicate when provided to detect predicate mutation.
    if (isPlainObject(options.oracleSpec)) {
      const spec = options.oracleSpec;
      const recomputedTarget = sha256Digest(spec.target_behavior);
      const recomputedBoundary = sha256Digest(spec.equivalence_boundary);
      if (recomputedTarget !== compilerResult.target_digest) {
        errors.push(`oracle target_behavior mutated: expected ${compilerResult.target_digest}, got ${recomputedTarget}`);
      }
      if (recomputedBoundary !== compilerResult.boundary_digest) {
        errors.push(`oracle equivalence_boundary mutated: expected ${compilerResult.boundary_digest}, got ${recomputedBoundary}`);
      }
      if (spec.oracle_identity?.deterministic_replay_predicate !== true) {
        errors.push("oracle_spec.oracle_identity.deterministic_replay_predicate must be true");
      }
      if (Array.isArray(spec.all_units) && Array.isArray(sig?.retained_unit_ids)) {
        const retainedSet = new Set(sig.retained_unit_ids);
        const retainedUnits = spec.all_units
          .filter((u) => retainedSet.has(u.unit_id))
          .sort((a, b) => a.unit_id.localeCompare(b.unit_id));
        const recomputedFixtureDigest = sha256Digest({
          retained_unit_ids: retainedUnits.map((u) => u.unit_id),
          causal_graph: retainedUnits.map((u) => ({
            unit_id: u.unit_id,
            unit_kind: u.unit_kind,
            depends_on: [...(u.depends_on || [])].sort(),
            causal_role: u.causal_role || {},
          })),
        });
        if (recomputedFixtureDigest !== compilerResult.minimal_fixture_digest) {
          errors.push(
            `re-evaluated minimal_fixture_digest mismatch: expected ${compilerResult.minimal_fixture_digest}, got ${recomputedFixtureDigest}`,
          );
        }
        const expectedPredDigest = sha256Digest({
          oracle_identity: spec.oracle_identity,
          target_behavior: spec.target_behavior,
          equivalence_boundary: spec.equivalence_boundary,
          minimal_fixture_digest: recomputedFixtureDigest,
          retained_unit_ids: [...sig.retained_unit_ids].sort(),
        });
        if (sig.oracle_predicate_digest !== expectedPredDigest) {
          errors.push("oracle_predicate_digest mismatch (oracle predicate or identity was mutated)");
        }
        if (typeof options.oraclePredicate === "function") {
          const reeval = evaluateBehavioralOracle({
            retainedIds: sig.retained_unit_ids,
            allUnits: spec.all_units,
            oraclePredicate: options.oraclePredicate,
          });
          if (reeval.result !== "PRESERVED") {
            errors.push(`re-evaluated behavioral oracle returned ${reeval.result} (expected PRESERVED)`);
          }
        }
      }
    }
  }

  // 4. Verify audit chain if provided.
  if (Array.isArray(options.auditRecords)) {
    if (options.auditRecords.length === 0) {
      errors.push("auditRecords array is empty");
    } else {
      let prev = null;
      for (let i = 0; i < options.auditRecords.length; i += 1) {
        const rec = options.auditRecords[i];
        if (!isPlainObject(rec) || rec.schema_version !== "compiler-audit-record/0.5") {
          errors.push(`auditRecords[${i}] invalid schema_version`);
          continue;
        }
        if (rec.compile_id !== compilerResult.compile_id) {
          errors.push(`auditRecords[${i}].compile_id mismatch`);
        }
        if (rec.record_index !== i) {
          errors.push(`auditRecords[${i}].record_index expected ${i}, got ${String(rec.record_index)}`);
        }
        if (rec.previous_record_digest !== prev) {
          errors.push(`auditRecords[${i}].previous_record_digest chain break`);
        }
        if (!VALID_REASON_CODE_SET.has(rec.reason_code)) {
          errors.push(`auditRecords[${i}].reason_code not in catalog: ${String(rec.reason_code)}`);
        }
        const { record_digest: recDigest, ...recCore } = rec;
        const expectedRecDigest = sha256Digest(recCore);
        if (recDigest !== expectedRecDigest) {
          errors.push(`auditRecords[${i}].record_digest mismatch`);
        }
        prev = recDigest;
      }
      if (prev !== compilerResult.audit_root_digest) {
        errors.push(`audit chain terminal digest ${String(prev)} != compiler_result.audit_root_digest ${compilerResult.audit_root_digest}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

function parseCliArgs(argv) {
  const args = {
    labResult: null,
    labAudit: null,
    observatoryRun: null,
    unitManifest: null,
    oracleModule: null,
    replaySpec: null,
    outputDir: null,
    out: null,
    exportClass: "RESEARCH_ISOLATED",
    maxOracleCalls: 256,
    recordedAt: DEFAULT_RECORDED_AT,
    compileId: null,
    title: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--lab-result" && argv[i + 1]) args.labResult = argv[++i];
    else if (tok === "--lab-audit" && argv[i + 1]) args.labAudit = argv[++i];
    else if (tok === "--observatory-run" && argv[i + 1]) args.observatoryRun = argv[++i];
    else if (tok === "--unit-manifest" && argv[i + 1]) args.unitManifest = argv[++i];
    else if (tok === "--oracle-module" && argv[i + 1]) args.oracleModule = argv[++i];
    else if (tok === "--replay-spec" && argv[i + 1]) args.replaySpec = argv[++i];
    else if (tok === "--output-dir" && argv[i + 1]) args.outputDir = argv[++i];
    else if (tok === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (tok === "--export-class" && argv[i + 1]) args.exportClass = argv[++i];
    else if (tok === "--max-oracle-calls" && argv[i + 1]) args.maxOracleCalls = Number.parseInt(argv[++i], 10);
    else if (tok === "--recorded-at" && argv[i + 1]) args.recordedAt = argv[++i];
    else if (tok === "--compile-id" && argv[i + 1]) args.compileId = argv[++i];
    else if (tok === "--title" && argv[i + 1]) args.title = argv[++i];
    else if (tok === "--help" || tok === "-h") args.help = true;
  }
  return args;
}

export async function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help || !args.labResult) {
    console.error(
      "Usage: node scripts/run_psr2_compiler_oracle.mjs --lab-result <lab-result.json> [--lab-audit <path>] [--observatory-run <path>] [--unit-manifest <path>] [--replay-spec <replay-spec.json>] [--oracle-module <predicate.mjs>] [--output-dir <dir> | --out <path>]",
    );
    return args.help ? 0 : 2;
  }

  const labResult = parseJsonOrJsonl(args.labResult);
  const labAudit = args.labAudit ? parseJsonOrJsonl(args.labAudit) : null;
  const observatoryRun = args.observatoryRun ? parseJsonOrJsonl(args.observatoryRun) : null;
  const unitManifest = args.unitManifest ? parseJsonOrJsonl(args.unitManifest) : null;
  const replaySpec = args.replaySpec ? parseJsonOrJsonl(args.replaySpec) : null;

  let oraclePredicate = null;
  if (args.oracleModule) {
    const mod = await import(pathToFileURL(resolve(args.oracleModule)).href);
    const fn = typeof mod.oraclePredicate === "function"
      ? mod.oraclePredicate
      : typeof mod.default === "function"
        ? mod.default
        : null;
    if (!fn) {
      throw new Error("--oracle-module must export an oraclePredicate or default function");
    }
    oraclePredicate = fn;
  }

  let output;
  if (replaySpec) {
    const sourceFilenames = [
      args.labResult,
      args.labAudit,
      args.observatoryRun,
      args.unitManifest,
      args.replaySpec,
      args.outputDir,
      args.out,
    ].filter(Boolean);
    const origConsoleLog = console.log;
    console.log = (...msgArgs) => console.error(...msgArgs);
    try {
      output = await runCanonicalTsCompilerOracle({
        lab_result: labResult,
        lab_audit: labAudit,
        observatory_run: observatoryRun,
        unit_manifest: unitManifest,
        replay_spec: {
          ...replaySpec,
          source_filenames: sourceFilenames,
        },
        oracle_predicate: oraclePredicate,
        export_class: args.exportClass,
        max_oracle_calls: args.maxOracleCalls,
        recorded_at: args.recordedAt,
        compile_id: args.compileId || undefined,
        title: args.title || undefined,
      });
    } finally {
      console.log = origConsoleLog;
    }
  } else {
    output = runPsr2CompilerOracle({
      lab_result: labResult,
      lab_audit: labAudit,
      observatory_run: observatoryRun,
      unit_manifest: unitManifest,
      oracle_predicate: oraclePredicate,
      export_class: args.exportClass,
      max_oracle_calls: args.maxOracleCalls,
      recorded_at: args.recordedAt,
      compile_id: args.compileId || undefined,
      title: args.title || undefined,
    });
  }

  const targetOutDir = args.outputDir || (args.out && !args.out.endsWith(".json") ? args.out : null);
  if (targetOutDir) {
    mkdirSync(targetOutDir, { recursive: true });
    if (output.captured_test) {
      writeFileSync(
        join(targetOutDir, "captured-test.json"),
        `${JSON.stringify(output.captured_test, null, 2)}\n`,
        "utf8",
      );
    }
    writeFileSync(
      join(targetOutDir, "compiler-result.json"),
      `${JSON.stringify(output.compiler_result, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(targetOutDir, "compiler-audit-record.json"),
      `${JSON.stringify(output.compiler_audit_record, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(targetOutDir, "compiler-audit-ledger.jsonl"),
      `${output.compiler_audit_records.map((r) => JSON.stringify(r)).join("\n")}\n`,
      "utf8",
    );
  } else if (args.out && args.out.endsWith(".json")) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  }

  console.log(JSON.stringify(output, null, 2));
  return output.ok ? 0 : 1;
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runCli()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }, null, 2));
      process.exitCode = 2;
    });
}
