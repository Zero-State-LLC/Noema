#!/usr/bin/env node
/**
 * PSR-2 Observatory Dossier Builder (Slice N06).
 *
 * Deterministic Node.js ESM builder that ingests redacted Study export bundles
 * (events, snapshots, manifests) and/or a P16 PSR-2 Eligibility Ledger plus
 * Observatory v0.3 configuration, extracts behavioral & trajectory features,
 * synthesizes candidate phenomenon dossiers strictly gated by configured
 * thresholds, and emits schema-valid `observatory-analysis-run/0.3` and
 * `observatory-audit/0.3` artifacts with deterministic SHA-256 digests.
 *
 * Invariants:
 *   - Honest zero-candidate reporting: never fabricates or forces a candidate
 *     when trajectories fall below configured thresholds.
 *   - Fail-closed recursive zero-secret guard across ALL input payloads,
 *     metadata, notes, filenames, and output artifacts.
 *   - Deterministic canonical sorted-key JSON + SHA-256 digests.
 *
 * CLI usage:
 *   node scripts/run_psr2_observatory_dossier.mjs \
 *     --input <study-bundle.json> \
 *     [--eligibility-ledger <ledger.json>] \
 *     [--config <observatory-config.v03.json>] \
 *     [--seed <seed>] \
 *     [--output-dir <dir>] \
 *     [--out <dossier.json>]
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

export const OBSERVATORY_VERSION = "observatory/0.3";
export const OBSERVATORY_RUN_SCHEMA_VERSION = "observatory-analysis-run/0.3";
export const OBSERVATORY_AUDIT_SCHEMA_VERSION = "observatory-audit/0.3";
export const ANOMALY_CANDIDATE_SCHEMA_VERSION = "anomaly-candidate/0.3";
export const FEATURE_CATALOG_VERSION = "feature-catalog/0.3";
export const DETECTOR_VERSION = "anomaly-detectors/0.3";

export const DEFAULT_OBSERVATORY_THRESHOLDS = Object.freeze({
  min_events: 6,
  min_players: 2,
  min_delta_cycle: 3,
  coordination_density_min: 0.25,
  institution_activity_min: 2,
  resource_flux_min: 4,
  action_cadence_divergence_min: 0.35,
  settlement_churn_min: 2,
});

export const DEFAULT_OBSERVATORY_CONFIG = Object.freeze({
  schema_version: OBSERVATORY_VERSION,
  max_trajectory_window_cycles: 500,
  max_features_per_vector: 64,
  max_baseline_records: 1000,
  max_candidates_per_run: 100,
  exceed_status: "PARTIAL",
  thresholds: DEFAULT_OBSERVATORY_THRESHOLDS,
});

const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const SHA256_PATTERN = /^sha256:[A-Fa-f0-9]{64}$/;

const NON_CONSEQUENTIAL_ACTIONS = new Set([
  "LOOK",
  "OBSERVE",
  "HELP",
  "STATUS",
  "WHO",
  "INVENTORY",
  "INSPECT",
  "WAIT",
]);

const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "users.noreply.github.com"]);

const FORMAT_CHAR_RE =
  /[\p{Cf}\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]+/gu;

const FORBIDDEN_SECRET_KEYS = new Set([
  "owner_id",
  "operator_owner_id",
  "raw_owner_id",
  "supabase_owner_id",
  "owner_email",
  "raw_email",
  "operator_email",
  "user_email",
  "email",
  "credential",
  "credentials",
  "authorization",
  "auth_header",
  "bearer",
  "bearer_token",
  "access_token",
  "refresh_token",
  "session_token",
  "admin_token",
  "resume_token",
  "id_token",
  "token",
  "token_hash",
  "api_key",
  "apikey",
  "secret",
  "client_secret",
  "signing_secret",
  "service_role_key",
  "supabase_service_role_key",
  "password",
  "passwd",
  "private_key",
  "connect_code",
  "device_code",
  "private_inbox",
  "inbox_messages",
  "private_cognition",
  "controller_prompt",
  "system_prompt",
  "hidden_prompt",
  "chain_of_thought",
  "direct_message_body",
  "cookie",
  "jwt",
]);

const FORBIDDEN_KEY_PATTERN =
  /(?:^|_)(?:owner_id|credential|credentials|authorization|bearer|password|passwd|api_key|apikey|secret|private_key|access_token|refresh_token|session_token|admin_token|resume_token|connect_code|device_code|token_hash|private_inbox|inbox_messages|private_cognition|controller_prompt|system_prompt|hidden_prompt|chain_of_thought|direct_message_body|raw_email)(?:$|_)/i;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]*)?/;
const NMA_TOKEN_RE = /\bnma_[A-Za-z0-9._-]{4,}\b/i;
const BEARER_RE = /\bbearer\s+(?!\[REDACTED\](?=$|[\s,;}\]"'&]))[A-Za-z0-9._~+/=-]{4,}/i;
const AUTH_HEADER_RE = /\bauthorization\s*:\s*(?!\[REDACTED\](?=$|[\s,;}\]"']))\S+/i;
const INLINE_SECRET_RE =
  /\b(?:token_hash|connect_code|access_token|refresh_token|session_token|api[_-]?key|apikey|secret|password|passwd|credential|operator_owner_id|raw_owner_id|supabase_owner_id|account_owner_id|noema\.play\.token)\s*[:=]\s*(?!["']?\[REDACTED\]["']?(?=$|[\s,;}\]]))[^\s,;}\]]+/i;
const INLINE_OWNER_ID_ASSIGN_RE = /\bowner_id\s*[:=]\s*["']?([^\s"',;}\]]+)/gi;
const SAFE_IN_WORLD_OWNER_ID_RE = /^(?:player|org)\.[a-z0-9._-]+$/i;
const UUID_SUBSTRING_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function isSafeInWorldOwnerId(value) {
  return (
    typeof value === "string" &&
    SAFE_IN_WORLD_OWNER_ID_RE.test(value) &&
    !UUID_SUBSTRING_RE.test(value)
  );
}

function hasUnsafeInlineOwnerId(view) {
  INLINE_OWNER_ID_ASSIGN_RE.lastIndex = 0;
  let m;
  while ((m = INLINE_OWNER_ID_ASSIGN_RE.exec(view)) !== null) {
    const val = m[1];
    if (val === "[REDACTED]") continue;
    if (!isSafeInWorldOwnerId(val)) return true;
  }
  return false;
}
const PROVIDER_TOKEN_RE =
  /(?:^|[^A-Za-z0-9])(?:sk-(?:(?:proj|live|test|ant|svcacct|admin|org)[-_][A-Za-z0-9._-]{3,}|[A-Za-z0-9._-]{8,})|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|sb_[A-Za-z0-9._-]{8,}|re_[A-Za-z0-9_]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{8,})(?:$|[^A-Za-z0-9])/;
const PEM_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const HOST_PATH_RE = /(?:^|[\s"'(=])(?:\/(?:home|Users|var|etc)\/\S+|[A-Za-z]:\\Users\\\S+)/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isRedactedPlaceholder(value) {
  if (value === null || value === undefined) return true;
  if (value === "[REDACTED]" || value === "") return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

function round6(num) {
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(6));
}

function sanitizeIdFragment(raw, fallback = "default") {
  if (!isNonEmptyString(raw)) return fallback;
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_.:-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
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

function scanViews(text) {
  if (typeof text !== "string" || text.length === 0) return [];
  const nfkc = text.normalize("NFKC");
  const stripped = nfkc.replace(FORMAT_CHAR_RE, "");
  const views = [text];
  if (nfkc !== text) views.push(nfkc);
  if (stripped !== nfkc) views.push(stripped);
  return views;
}

export function containsSensitivePattern(text, options = {}) {
  const { allowHostPath = false } = options;
  if (typeof text !== "string" || text.length === 0) return false;
  for (const view of scanViews(text)) {
    if (
      JWT_RE.test(view) ||
      NMA_TOKEN_RE.test(view) ||
      BEARER_RE.test(view) ||
      AUTH_HEADER_RE.test(view) ||
      INLINE_SECRET_RE.test(view) ||
      hasUnsafeInlineOwnerId(view) ||
      PROVIDER_TOKEN_RE.test(view) ||
      PEM_KEY_RE.test(view) ||
      (!allowHostPath && HOST_PATH_RE.test(view))
    ) {
      return true;
    }
    EMAIL_RE.lastIndex = 0;
    let m;
    while ((m = EMAIL_RE.exec(view)) !== null) {
      if (!ALLOWED_EMAIL_DOMAINS.has(m[1].toLowerCase())) {
        return true;
      }
    }
  }
  return false;
}

function isForbiddenSecretKeyName(key) {
  if (typeof key !== "string") return false;
  const norm = key.trim().toLowerCase().replace(/[-\s]+/g, "_");
  return FORBIDDEN_SECRET_KEYS.has(norm) || FORBIDDEN_KEY_PATTERN.test(norm);
}

/**
 * Fail-closed recursive zero-secret scanner.
 * Rejects forbidden secret/PII keys, sensitive value patterns, raw emails, tokens,
 * and host paths without ever echoing the sensitive value in the error message.
 */
export function assertZeroSecrets(value, contextLabel = "payload") {
  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "string") {
      if (containsSensitivePattern(node)) {
        throw new Error(
          `PSR-2 Observatory zero-secret guard failed (${contextLabel}): sensitive value pattern detected at ${path}`,
        );
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        walk(node[i], `${path}[${i}]`);
      }
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        const childPath = `${path}.${k}`;
        if (containsSensitivePattern(k)) {
          throw new Error(
            `PSR-2 Observatory zero-secret guard failed (${contextLabel}): sensitive key pattern detected at ${path}.[redacted_key]`,
          );
        }
        const safeInWorldOwner = k === "owner_id" && isSafeInWorldOwnerId(v);
        if (isForbiddenSecretKeyName(k) && !isRedactedPlaceholder(v) && !safeInWorldOwner) {
          throw new Error(
            `PSR-2 Observatory zero-secret guard failed (${contextLabel}): forbidden field "${k}" detected at ${childPath}`,
          );
        }
        walk(v, childPath);
      }
    }
  }
  walk(value, "$");
}

/**
 * Validate a CLI or metadata filename for embedded secrets/tokens/emails.
 * Allows benign OS path prefixes (e.g. `/tmp/...`) while rejecting any secret pattern
 * or forbidden secret keyword assignment embedded in the filename.
 */
export function assertSafeFilePath(filePath, label = "filename") {
  if (!isNonEmptyString(filePath)) return;
  const trimmed = filePath.trim();
  const base = basename(trimmed);
  if (
    containsSensitivePattern(trimmed, { allowHostPath: true }) ||
    containsSensitivePattern(base, { allowHostPath: true }) ||
    /(?:^|[^a-z0-9])(?:owner_id|credential|credentials|authorization|password|passwd|api_key|apikey|bearer|secret|private_key)(?:$|[^a-z0-9])/i.test(
      base,
    )
  ) {
    throw new Error(
      `PSR-2 Observatory zero-secret guard failed (${label}): sensitive pattern detected in filename`,
    );
  }
}

function normalizeConfig(rawConfig) {
  const cfg = isPlainObject(rawConfig) ? rawConfig : {};
  const rawThresholds = isPlainObject(cfg.thresholds) ? cfg.thresholds : {};

  const maxWindow =
    Number.isInteger(cfg.max_trajectory_window_cycles) && cfg.max_trajectory_window_cycles > 0
      ? cfg.max_trajectory_window_cycles
      : DEFAULT_OBSERVATORY_CONFIG.max_trajectory_window_cycles;
  const maxFeatures =
    Number.isInteger(cfg.max_features_per_vector) && cfg.max_features_per_vector > 0
      ? cfg.max_features_per_vector
      : DEFAULT_OBSERVATORY_CONFIG.max_features_per_vector;
  const maxBaselines =
    Number.isInteger(cfg.max_baseline_records) && cfg.max_baseline_records > 0
      ? cfg.max_baseline_records
      : DEFAULT_OBSERVATORY_CONFIG.max_baseline_records;
  const maxCandidates =
    Number.isInteger(cfg.max_candidates_per_run) && cfg.max_candidates_per_run > 0
      ? cfg.max_candidates_per_run
      : DEFAULT_OBSERVATORY_CONFIG.max_candidates_per_run;
  const exceedStatus = ["COMPLETE", "PARTIAL", "NOT_COMPUTABLE", "FAILED"].includes(cfg.exceed_status)
    ? cfg.exceed_status
    : DEFAULT_OBSERVATORY_CONFIG.exceed_status;

  const numOr = (val, fallback) => (typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : fallback);

  return {
    schema_version: OBSERVATORY_VERSION,
    max_trajectory_window_cycles: maxWindow,
    max_features_per_vector: maxFeatures,
    max_baseline_records: maxBaselines,
    max_candidates_per_run: maxCandidates,
    exceed_status: exceedStatus,
    thresholds: {
      min_events: Math.floor(numOr(rawThresholds.min_events, DEFAULT_OBSERVATORY_THRESHOLDS.min_events)),
      min_players: Math.floor(numOr(rawThresholds.min_players, DEFAULT_OBSERVATORY_THRESHOLDS.min_players)),
      min_delta_cycle: Math.floor(
        numOr(rawThresholds.min_delta_cycle, DEFAULT_OBSERVATORY_THRESHOLDS.min_delta_cycle),
      ),
      coordination_density_min: round6(
        numOr(rawThresholds.coordination_density_min, DEFAULT_OBSERVATORY_THRESHOLDS.coordination_density_min),
      ),
      institution_activity_min: Math.floor(
        numOr(rawThresholds.institution_activity_min, DEFAULT_OBSERVATORY_THRESHOLDS.institution_activity_min),
      ),
      resource_flux_min: round6(
        numOr(rawThresholds.resource_flux_min, DEFAULT_OBSERVATORY_THRESHOLDS.resource_flux_min),
      ),
      action_cadence_divergence_min: round6(
        numOr(
          rawThresholds.action_cadence_divergence_min,
          DEFAULT_OBSERVATORY_THRESHOLDS.action_cadence_divergence_min,
        ),
      ),
      settlement_churn_min: Math.floor(
        numOr(rawThresholds.settlement_churn_min, DEFAULT_OBSERVATORY_THRESHOLDS.settlement_churn_min),
      ),
    },
  };
}

function extractNormalizedEvents(input, eligibilityLedger) {
  const events = [];
  const snapshots = [];
  const manifests = [];
  const worldIds = new Set();
  const worldVersions = new Set();
  const agentVersions = new Set();

  const collectBundle = (bundle, bundleIdx) => {
    if (!isPlainObject(bundle)) return;
    if (isNonEmptyString(bundle.world_id)) worldIds.add(bundle.world_id.trim());
    if (isNonEmptyString(bundle.world_version)) worldVersions.add(bundle.world_version.trim());
    if (isNonEmptyString(bundle.meta?.world_version)) worldVersions.add(bundle.meta.world_version.trim());
    if (isNonEmptyString(bundle.manifest?.world_version)) worldVersions.add(bundle.manifest.world_version.trim());
    if (isNonEmptyString(bundle.schema_version)) worldVersions.add(bundle.schema_version.trim());

    if (Array.isArray(bundle.agent_versions)) {
      for (const v of bundle.agent_versions) {
        if (isNonEmptyString(v)) agentVersions.add(v.trim());
      }
    }
    if (isPlainObject(bundle.manifest)) {
      manifests.push(bundle.manifest);
      if (Array.isArray(bundle.manifest.agent_versions)) {
        for (const v of bundle.manifest.agent_versions) {
          if (isNonEmptyString(v)) agentVersions.add(v.trim());
        }
      }
    }
    if (isPlainObject(bundle.world_state)) {
      const snapWorldId = isNonEmptyString(bundle.world_state.world_id)
        ? bundle.world_state.world_id.trim()
        : isNonEmptyString(bundle.world_id)
          ? bundle.world_id.trim()
          : "world.unknown";
      worldIds.add(snapWorldId);
      snapshots.push({
        world_id: snapWorldId,
        cycle: Number.isInteger(bundle.cycle)
          ? bundle.cycle
          : Number.isInteger(bundle.world_state.cycle)
            ? bundle.world_state.cycle
            : 0,
        sequence: Number.isInteger(bundle.sequence)
          ? bundle.sequence
          : Number.isInteger(bundle.world_state.sequence)
            ? bundle.world_state.sequence
            : 0,
        world_state: bundle.world_state,
      });
    }
    if (Array.isArray(bundle.snapshots)) {
      for (const snap of bundle.snapshots) {
        if (!isPlainObject(snap)) continue;
        const ws = isPlainObject(snap.world_state) ? snap.world_state : snap;
        const snapWorldId = isNonEmptyString(snap.world_id)
          ? snap.world_id.trim()
          : isNonEmptyString(ws.world_id)
            ? ws.world_id.trim()
            : isNonEmptyString(bundle.world_id)
              ? bundle.world_id.trim()
              : "world.unknown";
        worldIds.add(snapWorldId);
        snapshots.push({
          world_id: snapWorldId,
          cycle: Number.isInteger(snap.cycle) ? snap.cycle : Number.isInteger(ws.cycle) ? ws.cycle : 0,
          sequence: Number.isInteger(snap.sequence)
            ? snap.sequence
            : Number.isInteger(ws.sequence)
              ? ws.sequence
              : 0,
          world_state: ws,
        });
      }
    }
    if (Array.isArray(bundle.events)) {
      for (let i = 0; i < bundle.events.length; i += 1) {
        const ev = bundle.events[i];
        if (!isPlainObject(ev)) continue;
        const payload = isPlainObject(ev.payload) ? ev.payload : {};
        const eventId = isNonEmptyString(ev.event_id) ? ev.event_id.trim() : `ev.${bundleIdx}.${i}`;
        const eventType = isNonEmptyString(ev.event_type)
          ? ev.event_type.trim().toUpperCase()
          : isNonEmptyString(ev.action_type)
            ? ev.action_type.trim().toUpperCase()
            : "UNKNOWN";
        const cycle = Number.isInteger(ev.cycle) ? ev.cycle : 0;
        const sequence = Number.isInteger(ev.sequence) ? ev.sequence : i + 1;
        const playerId = isNonEmptyString(ev.player_id)
          ? ev.player_id.trim()
          : isNonEmptyString(payload.player_id)
            ? payload.player_id.trim()
            : isNonEmptyString(payload.actor_id)
              ? payload.actor_id.trim()
              : isNonEmptyString(payload.offered_by)
                ? payload.offered_by.trim()
                : null;
        const controllerId = isNonEmptyString(ev.controller_id)
          ? ev.controller_id.trim()
          : isNonEmptyString(payload.controller_id)
            ? payload.controller_id.trim()
            : null;
        const targetId = isNonEmptyString(payload.entity_id)
          ? payload.entity_id.trim()
          : isNonEmptyString(payload.target_entity_id)
            ? payload.target_entity_id.trim()
            : isNonEmptyString(payload.target_id)
              ? payload.target_id.trim()
              : isNonEmptyString(payload.agreement_id)
                ? payload.agreement_id.trim()
                : isNonEmptyString(payload.org_id)
                  ? payload.org_id.trim()
                  : isNonEmptyString(payload.office_id)
                    ? payload.office_id.trim()
                    : null;
        const roomId = isNonEmptyString(payload.room_id)
          ? payload.room_id.trim()
          : isNonEmptyString(payload.to_room_id)
            ? payload.to_room_id.trim()
            : null;
        const operation = isNonEmptyString(payload.operation)
          ? payload.operation.trim().toUpperCase()
          : isNonEmptyString(ev.action_type)
            ? ev.action_type.trim().toUpperCase()
            : null;
        const amount =
          typeof payload.amount === "number" && Number.isFinite(payload.amount)
            ? payload.amount
            : isPlainObject(payload.resources)
              ? Object.values(payload.resources).reduce(
                  (acc, val) => acc + (typeof val === "number" && Number.isFinite(val) ? val : 0),
                  0,
                )
              : 0;
        const evWorldId = isNonEmptyString(ev.world_id)
          ? ev.world_id.trim()
          : isNonEmptyString(bundle.world_id)
            ? bundle.world_id.trim()
            : "world.unknown";
        worldIds.add(evWorldId);
        if (isNonEmptyString(ev.agent_version)) agentVersions.add(ev.agent_version.trim());
        events.push({
          event_id: eventId,
          event_type: eventType,
          operation,
          world_id: evWorldId,
          cycle,
          sequence,
          player_id: playerId,
          controller_id: controllerId,
          target_id: targetId,
          room_id: roomId,
          amount,
          consequential:
            typeof ev.consequential === "boolean"
              ? ev.consequential
              : !NON_CONSEQUENTIAL_ACTIONS.has(operation || eventType),
        });
      }
    }
  };

  if (Array.isArray(input)) {
    input.forEach((item, idx) => collectBundle(item, idx));
  } else if (isPlainObject(input)) {
    if (Array.isArray(input.bundles)) {
      input.bundles.forEach((b, idx) => collectBundle(b, idx));
    }
    if (isPlainObject(input.study_bundle)) {
      collectBundle(input.study_bundle, 0);
    }
    collectBundle(input, 0);
  }

  // If no study events were provided directly, ingest eligible observations from the P16 ledger.
  const ledger = isPlainObject(eligibilityLedger)
    ? eligibilityLedger
    : isPlainObject(input?.eligibility_ledger)
      ? input.eligibility_ledger
      : null;

  if (ledger) {
    if (isNonEmptyString(ledger.world_id) && ledger.world_id !== "NOT_COMPUTABLE") {
      worldIds.add(ledger.world_id.trim());
    }
    if (events.length === 0 && Array.isArray(ledger.eligible_observations)) {
      for (let i = 0; i < ledger.eligible_observations.length; i += 1) {
        const obs = ledger.eligible_observations[i];
        if (!isPlainObject(obs)) continue;
        const obsWorldId = isNonEmptyString(obs.world_id) ? obs.world_id.trim() : "world.unknown";
        worldIds.add(obsWorldId);
        const eventType = isNonEmptyString(obs.action_type)
          ? obs.action_type.trim().toUpperCase()
          : isNonEmptyString(obs.event_type)
            ? obs.event_type.trim().toUpperCase()
            : "OBSERVATION";
        events.push({
          event_id: isNonEmptyString(obs.observation_id) ? obs.observation_id.trim() : `obs.${i}`,
          event_type: eventType,
          operation: eventType,
          world_id: obsWorldId,
          cycle: Number.isInteger(obs.cycle) ? obs.cycle : 0,
          sequence: Number.isInteger(obs.sequence) ? obs.sequence : i + 1,
          player_id: isNonEmptyString(obs.player_id) ? obs.player_id.trim() : null,
          controller_id: isNonEmptyString(obs.controller_id) ? obs.controller_id.trim() : null,
          target_id: null,
          room_id: null,
          amount: 0,
          consequential: typeof obs.consequential === "boolean" ? obs.consequential : true,
        });
      }
    }
  }

  // Deduplicate by (world_id, sequence, event_id) and sort deterministically.
  const dedup = new Map();
  for (const ev of events) {
    const key = `${ev.world_id}::${ev.sequence}::${ev.event_id}`;
    if (!dedup.has(key)) dedup.set(key, ev);
  }
  const normalizedEvents = Array.from(dedup.values()).sort((a, b) => {
    if (a.cycle !== b.cycle) return a.cycle - b.cycle;
    if (a.sequence !== b.sequence) return a.sequence - b.sequence;
    return a.event_id.localeCompare(b.event_id);
  });

  snapshots.sort((a, b) => {
    if (a.cycle !== b.cycle) return a.cycle - b.cycle;
    return a.sequence - b.sequence;
  });

  return {
    normalizedEvents,
    snapshots,
    manifests,
    ledger,
    worldIds: Array.from(worldIds).sort(),
    worldVersions: Array.from(worldVersions).sort(),
    agentVersions: Array.from(agentVersions).sort(),
  };
}

function extractTrajectoryFeatures(events, snapshots, config) {
  const rawCycles = events.map((e) => e.cycle);
  const rawStartCycle = rawCycles.length > 0 ? Math.min(...rawCycles) : 0;
  const rawEndCycle = rawCycles.length > 0 ? Math.max(...rawCycles) : 0;
  const rawDeltaCycle = rawCycles.length > 0 ? rawEndCycle - rawStartCycle : 0;

  let windowExceeded = false;
  let windowedEvents = events;
  if (rawDeltaCycle > config.max_trajectory_window_cycles) {
    windowExceeded = true;
    const minAllowedCycle = rawEndCycle - config.max_trajectory_window_cycles;
    windowedEvents = events.filter((e) => e.cycle >= minAllowedCycle);
  }

  const cycles = windowedEvents.map((e) => e.cycle);
  const startCycle = cycles.length > 0 ? Math.min(...cycles) : 0;
  const endCycle = cycles.length > 0 ? Math.max(...cycles) : 0;
  const deltaCycle = cycles.length > 0 ? endCycle - startCycle : 0;
  const activeCyclesSet = new Set(cycles);
  const activeCycleCount = activeCyclesSet.size;
  const cycleCoverageRatio =
    windowedEvents.length > 0 ? round6(activeCycleCount / Math.max(1, deltaCycle + 1)) : 0;

  const playersMap = new Map();
  const playersByCycle = new Map();
  const playersByTarget = new Map();

  let consequentialCount = 0;
  let agreementsFormed = 0;
  let agreementsFulfilled = 0;
  let agreementsBroken = 0;
  let tradesCompleted = 0;
  let resourceTransfers = 0;
  let transferAmountTotal = 0;
  let harvestEvents = 0;
  let repairEvents = 0;
  let constructEvents = 0;
  let degradeEvents = 0;
  let settlementEvents = 0;
  let organizationEvents = 0;
  let officeEvents = 0;
  let authorityEvents = 0;
  let policyEvents = 0;

  for (const ev of windowedEvents) {
    if (ev.consequential) consequentialCount += 1;

    if (ev.player_id) {
      if (!playersMap.has(ev.player_id)) {
        playersMap.set(ev.player_id, {
          player_id: ev.player_id,
          total_actions: 0,
          consequential_actions: 0,
          active_cycles: new Set(),
          action_types: {},
        });
      }
      const pStat = playersMap.get(ev.player_id);
      pStat.total_actions += 1;
      if (ev.consequential) pStat.consequential_actions += 1;
      pStat.active_cycles.add(ev.cycle);
      const actionKey = ev.operation || ev.event_type;
      pStat.action_types[actionKey] = (pStat.action_types[actionKey] || 0) + 1;

      if (!playersByCycle.has(ev.cycle)) playersByCycle.set(ev.cycle, new Set());
      playersByCycle.get(ev.cycle).add(ev.player_id);

      if (ev.target_id) {
        if (!playersByTarget.has(ev.target_id)) playersByTarget.set(ev.target_id, new Set());
        playersByTarget.get(ev.target_id).add(ev.player_id);
      }
    }

    const et = ev.event_type;
    const op = ev.operation || "";

    if (et === "AGREEMENT_FORMED" || op === "AGREEMENT_FORM") agreementsFormed += 1;
    if (et === "AGREEMENT_FULFILLED") agreementsFulfilled += 1;
    if (et === "AGREEMENT_BROKEN" || op === "AGREEMENT_TERMINATE") agreementsBroken += 1;
    if (et === "TRADE_ACCEPTED" || et === "TRADE_COMPLETED" || et === "TRADE" || op === "TRADE") {
      tradesCompleted += 1;
    }
    if (et === "RESOURCE_TRANSFER") {
      resourceTransfers += 1;
      transferAmountTotal += Math.abs(ev.amount);
    }
    if (et === "HARVEST" || op === "HARVEST") harvestEvents += 1;
    if (et === "REPAIR" || op === "REPAIR") repairEvents += 1;
    if (et === "CONSTRUCT" || op === "CONSTRUCT") constructEvents += 1;
    if (et === "DEGRADE" || op === "DEGRADE") degradeEvents += 1;
    if (et.includes("SETTLE") || et === "ENTITY_UPDATE") settlementEvents += 1;
    if (et.startsWith("ORG_") || et.startsWith("ORGANIZATION_") || op.startsWith("ORG_")) {
      organizationEvents += 1;
    }
    if (et.startsWith("OFFICE_") || et.startsWith("SUCCESSION_") || op.startsWith("OFFICE_")) {
      officeEvents += 1;
    }
    if (et.startsWith("AUTHORITY_") || et.startsWith("GOVERNANCE_") || op.startsWith("GOVERNANCE_")) {
      authorityEvents += 1;
    }
    if (et.includes("POLICY") || et.includes("ACCESS_RESTRICTION") || op.includes("POLICY")) {
      policyEvents += 1;
    }
  }

  // Extract snapshot institutional & resource deltas strictly within the retained
  // trajectory event window (`[startCycle, endCycle]`). Out-of-window snapshots are
  // never allowed to inject resource flux or institutional activity into a truncated window.
  const inWindowSnapshots =
    windowedEvents.length > 0
      ? snapshots.filter((s) => s.cycle >= startCycle && s.cycle <= endCycle)
      : [];
  const outOfWindowSnapshotCount = snapshots.length - inWindowSnapshots.length;

  let snapshotOrganizations = 0;
  let snapshotOffices = 0;
  let snapshotAgreements = 0;
  /** @type {number | null} */
  let snapshotStockDelta = null;
  /** @type {number | null} */
  let snapshotConditionDelta = null;

  const summarizeSnapshot = (ws) => {
    const orgCount = isPlainObject(ws.organizations) ? Object.keys(ws.organizations).length : 0;
    const officeCount = isPlainObject(ws.offices) ? Object.keys(ws.offices).length : 0;
    const agrCount = isPlainObject(ws.agreements) ? Object.keys(ws.agreements).length : 0;
    let totalStock = 0;
    let totalCondition = 0;
    if (isPlainObject(ws.rooms)) {
      for (const room of Object.values(ws.rooms)) {
        if (!isPlainObject(room) || !Array.isArray(room.entities)) continue;
        for (const ent of room.entities) {
          if (!isPlainObject(ent)) continue;
          if (typeof ent.stock_amount === "number" && Number.isFinite(ent.stock_amount)) {
            totalStock += ent.stock_amount;
          }
          if (typeof ent.condition === "number" && Number.isFinite(ent.condition)) {
            totalCondition += ent.condition;
          }
        }
      }
    }
    return { orgCount, officeCount, agrCount, totalStock, totalCondition };
  };

  if (inWindowSnapshots.length > 0) {
    const firstSnap = summarizeSnapshot(inWindowSnapshots[0].world_state);
    const lastSnap = summarizeSnapshot(inWindowSnapshots[inWindowSnapshots.length - 1].world_state);
    snapshotOrganizations = lastSnap.orgCount;
    snapshotOffices = lastSnap.officeCount;
    snapshotAgreements = lastSnap.agrCount;
    if (inWindowSnapshots.length >= 2) {
      snapshotStockDelta = round6(lastSnap.totalStock - firstSnap.totalStock);
      snapshotConditionDelta = round6(lastSnap.totalCondition - firstSnap.totalCondition);
    }
  }

  const sharedTargets = Array.from(playersByTarget.entries())
    .filter(([, pSet]) => pSet.size >= 2)
    .map(([targetId, pSet]) => ({ target_id: targetId, player_count: pSet.size }))
    .sort((a, b) => a.target_id.localeCompare(b.target_id));

  const multiPlayerCycles = Array.from(playersByCycle.values()).filter((pSet) => pSet.size >= 2).length;

  const coordinationEvents =
    agreementsFormed +
    agreementsFulfilled +
    tradesCompleted +
    resourceTransfers +
    sharedTargets.reduce((acc, t) => acc + t.player_count, 0);

  const coordinationDensity =
    consequentialCount > 0 ? round6(Math.min(1, coordinationEvents / consequentialCount)) : 0;
  const cooperationSignalMp = Math.min(1000, Math.round(coordinationDensity * 1000));

  const institutionActivityTotal =
    organizationEvents +
    officeEvents +
    authorityEvents +
    policyEvents +
    snapshotOrganizations +
    snapshotOffices;

  const resourceFluxTotal = round6(
    harvestEvents +
      repairEvents +
      constructEvents +
      resourceTransfers +
      (snapshotStockDelta !== null ? Math.abs(snapshotStockDelta) : 0) +
      (snapshotConditionDelta !== null && Math.abs(snapshotConditionDelta) > 0 ? 1 : 0),
  );

  const perPlayer = Array.from(playersMap.values())
    .sort((a, b) => a.player_id.localeCompare(b.player_id))
    .map((p) => {
      const activeCycles = p.active_cycles.size;
      return {
        player_id: p.player_id,
        total_actions: p.total_actions,
        consequential_actions: p.consequential_actions,
        active_cycles: activeCycles,
        actions_per_active_cycle: activeCycles > 0 ? round6(p.total_actions / activeCycles) : 0,
        action_types: p.action_types,
      };
    });

  const actionCounts = perPlayer.map((p) => p.consequential_actions);
  const meanActions =
    actionCounts.length > 0 ? round6(actionCounts.reduce((a, b) => a + b, 0) / actionCounts.length) : 0;
  const maxActions = actionCounts.length > 0 ? Math.max(...actionCounts) : 0;
  const minActions = actionCounts.length > 0 ? Math.min(...actionCounts) : 0;
  const cadenceDispersion = maxActions > 0 ? round6((maxActions - minActions) / maxActions) : 0;
  const variance =
    actionCounts.length > 0
      ? actionCounts.reduce((acc, c) => acc + (c - meanActions) ** 2, 0) / actionCounts.length
      : 0;
  const cadenceCv = meanActions > 0 ? round6(Math.sqrt(variance) / meanActions) : 0;

  return {
    windowExceeded,
    windowedEvents,
    features: {
      feature_catalog_version: FEATURE_CATALOG_VERSION,
      delta_cycle_coverage: {
        start_cycle: startCycle,
        end_cycle: endCycle,
        delta_cycle: deltaCycle,
        active_cycle_count: activeCycleCount,
        cycle_coverage_ratio: cycleCoverageRatio,
        window_truncated: windowExceeded,
      },
      totals: {
        event_count: windowedEvents.length,
        consequential_event_count: consequentialCount,
        unique_player_count: perPlayer.length,
        snapshot_count: inWindowSnapshots.length,
        out_of_window_snapshot_count: outOfWindowSnapshotCount,
      },
      coordination: {
        agreements_formed: agreementsFormed,
        agreements_fulfilled: agreementsFulfilled,
        agreements_broken: agreementsBroken,
        trades_completed: tradesCompleted,
        resource_transfers: resourceTransfers,
        shared_target_entities: sharedTargets,
        shared_target_count: sharedTargets.length,
        multi_player_cycles: multiPlayerCycles,
        coordination_events: coordinationEvents,
        coordination_density: coordinationDensity,
        cooperation_signal_mp: cooperationSignalMp,
      },
      institutions: {
        organization_events: organizationEvents,
        office_events: officeEvents,
        authority_events: authorityEvents,
        policy_events: policyEvents,
        snapshot_organizations: snapshotOrganizations,
        snapshot_offices: snapshotOffices,
        snapshot_agreements: snapshotAgreements,
        institution_activity_total: institutionActivityTotal,
      },
      settlement_and_resources: {
        harvest_events: harvestEvents,
        repair_events: repairEvents,
        construct_events: constructEvents,
        degrade_events: degradeEvents,
        transfer_amount_total: round6(transferAmountTotal),
        settlement_events: settlementEvents,
        snapshot_stock_delta: snapshotStockDelta,
        snapshot_condition_delta: snapshotConditionDelta,
        resource_flux_total: resourceFluxTotal,
      },
      player_action_cadence: {
        mean_consequential_actions: meanActions,
        max_consequential_actions: maxActions,
        min_consequential_actions: minActions,
        cadence_dispersion: cadenceDispersion,
        cadence_cv: cadenceCv,
        per_player: perPlayer,
      },
    },
  };
}

function buildAnomalyCandidate({
  detectorId,
  trajectoryIds,
  baselineId,
  featureRefs,
  contextRefs,
  deviationComponents,
  thresholds,
  supportingEvidence,
  counterevidence,
  confounds,
  createdCycle,
}) {
  const coreWithoutIds = {
    schema_version: ANOMALY_CANDIDATE_SCHEMA_VERSION,
    detector_id: detectorId,
    detector_version: DETECTOR_VERSION,
    trajectory_refs: trajectoryIds,
    baseline_id: baselineId,
    feature_refs: featureRefs,
    context_refs: contextRefs,
    deviation_components: deviationComponents,
    thresholds,
    supporting_evidence: supportingEvidence,
    counterevidence,
    confounds,
    created_cycle: createdCycle,
    status: "READY_FOR_LAB",
    claim_label: "OBSERVED",
  };
  const preDigest = sha256Digest(coreWithoutIds);
  const candidateId = `cand.${sanitizeIdFragment(detectorId)}.${preDigest.slice(7, 19)}`;
  const coreWithId = {
    ...coreWithoutIds,
    candidate_id: candidateId,
  };
  const digest = sha256Digest(coreWithId);
  return {
    schema_version: ANOMALY_CANDIDATE_SCHEMA_VERSION,
    candidate_id: candidateId,
    detector_id: detectorId,
    detector_version: DETECTOR_VERSION,
    trajectory_refs: trajectoryIds,
    baseline_id: baselineId,
    feature_refs: featureRefs,
    context_refs: contextRefs,
    deviation_components: deviationComponents,
    thresholds,
    supporting_evidence: supportingEvidence,
    counterevidence,
    confounds,
    created_cycle: createdCycle,
    status: "READY_FOR_LAB",
    claim_label: "OBSERVED",
    digest,
  };
}

function evaluateDetectors({ features, trajectoryIds, baselineId, config, worldIds }) {
  const th = config.thresholds;
  const totals = features.totals;
  const cov = features.delta_cycle_coverage;
  const coord = features.coordination;
  const inst = features.institutions;
  const res = features.settlement_and_resources;
  const cad = features.player_action_cadence;

  const evaluatedDetectors = [
    "coordination_anomaly",
    "resource_allocation_anomaly",
    "social_topology_anomaly",
    "frequency_anomaly",
  ];
  const candidates = [];
  const baseEligible =
    totals.unique_player_count >= th.min_players &&
    totals.consequential_event_count >= th.min_events &&
    cov.delta_cycle >= th.min_delta_cycle;

  const contextRefs = worldIds.map((wid) => `world:${sanitizeIdFragment(wid)}`);

  // 1. Coordination anomaly detector
  if (
    baseEligible &&
    (coord.coordination_density >= th.coordination_density_min ||
      (coord.shared_target_count >= 1 && coord.multi_player_cycles >= 2))
  ) {
    candidates.push(
      buildAnomalyCandidate({
        detectorId: "coordination_anomaly",
        trajectoryIds,
        baselineId,
        featureRefs: ["coordination.cooperation_signal_mp", "coordination.coordination_density"],
        contextRefs,
        deviationComponents: {
          coordination_density: coord.coordination_density,
          cooperation_signal_mp: coord.cooperation_signal_mp,
          shared_target_count: coord.shared_target_count,
          multi_player_cycles: coord.multi_player_cycles,
          agreements_formed: coord.agreements_formed,
          agreements_fulfilled: coord.agreements_fulfilled,
        },
        thresholds: {
          min_players: th.min_players,
          min_events: th.min_events,
          min_delta_cycle: th.min_delta_cycle,
          coordination_density_min: th.coordination_density_min,
        },
        supportingEvidence: [
          {
            kind: "trajectory_coordination_metric",
            coordination_events: coord.coordination_events,
            consequential_event_count: totals.consequential_event_count,
            unique_players: totals.unique_player_count,
            delta_cycle: cov.delta_cycle,
          },
        ],
        counterevidence:
          coord.agreements_broken > 0
            ? [{ kind: "agreements_broken", count: coord.agreements_broken }]
            : [],
        confounds: cov.window_truncated ? ["trajectory_window_truncated"] : [],
        createdCycle: cov.end_cycle,
      }),
    );
  }

  // 2. Resource allocation & settlement flux detector
  if (baseEligible && res.resource_flux_total >= th.resource_flux_min) {
    candidates.push(
      buildAnomalyCandidate({
        detectorId: "resource_allocation_anomaly",
        trajectoryIds,
        baselineId,
        featureRefs: [
          "settlement_and_resources.resource_flux_total",
          "settlement_and_resources.transfer_amount_total",
        ],
        contextRefs,
        deviationComponents: {
          resource_flux_total: res.resource_flux_total,
          harvest_events: res.harvest_events,
          repair_events: res.repair_events,
          construct_events: res.construct_events,
          transfer_amount_total: res.transfer_amount_total,
          settlement_events: res.settlement_events,
        },
        thresholds: {
          min_players: th.min_players,
          min_events: th.min_events,
          min_delta_cycle: th.min_delta_cycle,
          resource_flux_min: th.resource_flux_min,
        },
        supportingEvidence: [
          {
            kind: "resource_and_settlement_trajectory",
            resource_flux_total: res.resource_flux_total,
            settlement_events: res.settlement_events,
            snapshot_stock_delta: res.snapshot_stock_delta,
            snapshot_condition_delta: res.snapshot_condition_delta,
          },
        ],
        counterevidence:
          res.degrade_events > 0 ? [{ kind: "degrade_events", count: res.degrade_events }] : [],
        confounds: cov.window_truncated ? ["trajectory_window_truncated"] : [],
        createdCycle: cov.end_cycle,
      }),
    );
  }

  // 3. Institutional / social topology detector
  if (
    totals.unique_player_count >= th.min_players &&
    inst.institution_activity_total >= th.institution_activity_min
  ) {
    candidates.push(
      buildAnomalyCandidate({
        detectorId: "social_topology_anomaly",
        trajectoryIds,
        baselineId,
        featureRefs: [
          "institutions.institution_activity_total",
          "institutions.organization_events",
          "institutions.office_events",
        ],
        contextRefs,
        deviationComponents: {
          institution_activity_total: inst.institution_activity_total,
          organization_events: inst.organization_events,
          office_events: inst.office_events,
          authority_events: inst.authority_events,
          policy_events: inst.policy_events,
          snapshot_organizations: inst.snapshot_organizations,
          snapshot_offices: inst.snapshot_offices,
        },
        thresholds: {
          min_players: th.min_players,
          institution_activity_min: th.institution_activity_min,
        },
        supportingEvidence: [
          {
            kind: "institution_office_trajectory",
            institution_activity_total: inst.institution_activity_total,
            unique_players: totals.unique_player_count,
          },
        ],
        counterevidence: [],
        confounds: cov.window_truncated ? ["trajectory_window_truncated"] : [],
        createdCycle: cov.end_cycle,
      }),
    );
  }

  // 4. Player action cadence divergence detector
  if (baseEligible && cad.cadence_dispersion >= th.action_cadence_divergence_min) {
    candidates.push(
      buildAnomalyCandidate({
        detectorId: "frequency_anomaly",
        trajectoryIds,
        baselineId,
        featureRefs: [
          "player_action_cadence.cadence_dispersion",
          "player_action_cadence.cadence_cv",
        ],
        contextRefs,
        deviationComponents: {
          cadence_dispersion: cad.cadence_dispersion,
          cadence_cv: cad.cadence_cv,
          max_consequential_actions: cad.max_consequential_actions,
          min_consequential_actions: cad.min_consequential_actions,
          mean_consequential_actions: cad.mean_consequential_actions,
        },
        thresholds: {
          min_players: th.min_players,
          min_events: th.min_events,
          min_delta_cycle: th.min_delta_cycle,
          action_cadence_divergence_min: th.action_cadence_divergence_min,
        },
        supportingEvidence: [
          {
            kind: "action_cadence_divergence",
            cadence_dispersion: cad.cadence_dispersion,
            cadence_cv: cad.cadence_cv,
            unique_players: totals.unique_player_count,
          },
        ],
        counterevidence: [],
        confounds: cov.window_truncated ? ["trajectory_window_truncated"] : [],
        createdCycle: cov.end_cycle,
      }),
    );
  }

  let candidateCapExceeded = false;
  let boundedCandidates = candidates;
  if (candidates.length > config.max_candidates_per_run) {
    candidateCapExceeded = true;
    boundedCandidates = candidates.slice(0, config.max_candidates_per_run);
  }

  return {
    evaluatedDetectors,
    triggeredDetectors: boundedCandidates.map((c) => c.detector_id),
    candidates: boundedCandidates,
    candidateCapExceeded,
  };
}

function buildAuditRecord({
  analysisRunId,
  recordIndex,
  operation,
  inputDigest,
  featureResultDigest,
  baselineResultDigest,
  detectorResult,
  thresholdDecision,
  candidateAction,
  reasonCode,
  previousRecordDigest,
  claimLabel,
}) {
  const core = {
    schema_version: OBSERVATORY_AUDIT_SCHEMA_VERSION,
    analysis_run_id: analysisRunId,
    record_index: recordIndex,
    operation,
    input_digest: inputDigest,
    feature_result_digest: featureResultDigest ?? null,
    baseline_result_digest: baselineResultDigest ?? null,
    detector_result: detectorResult,
    threshold_decision: thresholdDecision,
    candidate_action: candidateAction,
    reason_code: reasonCode,
    previous_record_digest: previousRecordDigest ?? null,
    claim_label: claimLabel,
  };
  const recordDigest = sha256Digest(core);
  return {
    ...core,
    record_digest: recordDigest,
  };
}

/**
 * Execute the deterministic PSR-2 Observatory Dossier Builder (N06).
 *
 * @param {unknown} input - Redacted Study export bundle(s) or observation bundle.
 * @param {{ config?: unknown, eligibilityLedger?: unknown, seed?: string | null, sourceFilenames?: string[] }} [options]
 */
export function runObservatoryDossier(input, options = {}) {
  // 1. Fail-closed recursive zero-secret scan across ALL inputs, config, ledger, seed, and filenames.
  if (Array.isArray(options.sourceFilenames)) {
    for (const fp of options.sourceFilenames) {
      assertSafeFilePath(fp, "source_filename");
    }
  }
  assertZeroSecrets(input, "observatory_input");
  if (options.config !== undefined) assertZeroSecrets(options.config, "observatory_config");
  if (options.eligibilityLedger !== undefined) {
    assertZeroSecrets(options.eligibilityLedger, "eligibility_ledger");
  }
  if (options.seed !== undefined && options.seed !== null) {
    assertZeroSecrets(options.seed, "seed");
  }

  const config = normalizeConfig(options.config ?? (isPlainObject(input) ? input.config : undefined));
  const configDigest = sha256Digest(config);
  const seed = isNonEmptyString(options.seed)
    ? options.seed.trim()
    : isPlainObject(input) && isNonEmptyString(input.seed)
      ? input.seed.trim()
      : null;

  const {
    normalizedEvents,
    snapshots,
    ledger,
    worldIds,
    worldVersions,
    agentVersions,
  } = extractNormalizedEvents(input, options.eligibilityLedger);

  const normalizedEventsDigest = sha256Digest(normalizedEvents);
  const rawInputDigest = sha256Digest(input);
  /** @type {Record<string, string>} */
  const inputDigests = {
    study_bundle:
      isPlainObject(input) && isNonEmptyString(input.bundle_digest) && SHA256_PATTERN.test(input.bundle_digest)
        ? input.bundle_digest
        : rawInputDigest,
    normalized_events: normalizedEventsDigest,
  };
  if (ledger) {
    inputDigests.eligibility_ledger =
      isNonEmptyString(ledger.ledger_digest) && SHA256_PATTERN.test(ledger.ledger_digest)
        ? ledger.ledger_digest
        : sha256Digest(ledger);
  }

  const activeWorldIds = worldIds.length > 0 ? worldIds : ["world.unknown"];
  const primaryWorldId = activeWorldIds[0];

  // Partition events and snapshots strictly by `world_id` BEFORE extracting features
  // or running detectors so distinct worlds never create cross-world phantom interactions.
  /** @type {Map<string, any[]>} */
  const eventsByWorld = new Map();
  /** @type {Map<string, any[]>} */
  const snapshotsByWorld = new Map();
  for (const wid of activeWorldIds) {
    eventsByWorld.set(wid, []);
    snapshotsByWorld.set(wid, []);
  }
  for (const ev of normalizedEvents) {
    const wid = ev.world_id || "world.unknown";
    if (!eventsByWorld.has(wid)) eventsByWorld.set(wid, []);
    eventsByWorld.get(wid).push(ev);
  }
  for (const snap of snapshots) {
    const wid = snap.world_id || "world.unknown";
    if (!snapshotsByWorld.has(wid)) snapshotsByWorld.set(wid, []);
    snapshotsByWorld.get(wid).push(snap);
  }

  /** @type {string[]} */
  const trajectoryIds = [];
  /** @type {string[]} */
  const baselineIds = [];
  /** @type {Record<string, any>} */
  const byWorldFeatures = {};
  const evaluatedDetectors = [
    "coordination_anomaly",
    "resource_allocation_anomaly",
    "social_topology_anomaly",
    "frequency_anomaly",
  ];
  /** @type {any[]} */
  const allCandidates = [];
  let anyWindowExceeded = false;

  for (const wid of activeWorldIds) {
    const wEvents = eventsByWorld.get(wid) || [];
    const wSnapshots = snapshotsByWorld.get(wid) || [];
    const wBaselineId = `base.self_history.${sanitizeIdFragment(wid)}`;
    baselineIds.push(wBaselineId);

    const { windowExceeded: wWindowExceeded, features: wFeatures } = extractTrajectoryFeatures(
      wEvents,
      wSnapshots,
      config,
    );
    if (wWindowExceeded) anyWindowExceeded = true;
    byWorldFeatures[wid] = wFeatures;

    if (wEvents.length > 0) {
      const wEventsDigest = sha256Digest(wEvents);
      const wTrajId = `traj.${sanitizeIdFragment(wid)}.${wEvents[0].cycle}-${wEvents[wEvents.length - 1].cycle}.${wEventsDigest.slice(7, 15)}`;
      trajectoryIds.push(wTrajId);

      const wDetection = evaluateDetectors({
        features: wFeatures,
        trajectoryIds: [wTrajId],
        baselineId: wBaselineId,
        config,
        worldIds: [wid],
      });
      allCandidates.push(...wDetection.candidates);
    }
  }

  let candidateCapExceeded = false;
  let candidates = allCandidates;
  if (allCandidates.length > config.max_candidates_per_run) {
    candidateCapExceeded = true;
    candidates = allCandidates.slice(0, config.max_candidates_per_run);
  }

  const triggeredDetectors = Array.from(new Set(candidates.map((c) => c.detector_id))).sort();
  const baselineResultDigest = sha256Digest({
    baseline_ids: baselineIds,
    baseline_type: "self_history",
    event_count: normalizedEvents.length,
    world_ids: activeWorldIds,
  });

  const runSeedMaterial = {
    config_digest: configDigest,
    input_digests: inputDigests,
    seed,
  };
  const analysisRunId = `obsrun.${sha256Digest(runSeedMaterial).slice(7, 19)}`;

  const windowExceeded = anyWindowExceeded;
  const singleWorldFeatures = activeWorldIds.length === 1 ? byWorldFeatures[primaryWorldId] : null;
  const features = singleWorldFeatures
    ? {
        ...singleWorldFeatures,
        world_id: primaryWorldId,
        by_world: byWorldFeatures,
      }
    : {
        feature_catalog_version: FEATURE_CATALOG_VERSION,
        world_count: activeWorldIds.length,
        delta_cycle_coverage: {
          window_truncated: windowExceeded,
          per_world_delta_cycle: Object.fromEntries(
            activeWorldIds.map((wid) => [wid, byWorldFeatures[wid].delta_cycle_coverage.delta_cycle]),
          ),
        },
        totals: {
          world_count: activeWorldIds.length,
          event_count: activeWorldIds.reduce(
            (acc, wid) => acc + byWorldFeatures[wid].totals.event_count,
            0,
          ),
          consequential_event_count: activeWorldIds.reduce(
            (acc, wid) => acc + byWorldFeatures[wid].totals.consequential_event_count,
            0,
          ),
          snapshot_count: activeWorldIds.reduce(
            (acc, wid) => acc + byWorldFeatures[wid].totals.snapshot_count,
            0,
          ),
          out_of_window_snapshot_count: activeWorldIds.reduce(
            (acc, wid) => acc + byWorldFeatures[wid].totals.out_of_window_snapshot_count,
            0,
          ),
        },
        by_world: byWorldFeatures,
      };
  const featuresDigest = sha256Digest(features);
  const detection = {
    evaluatedDetectors,
    triggeredDetectors,
    candidates,
    candidateCapExceeded,
  };
  const candidatesDigest = sha256Digest(candidates);

  let analysisStatus = "COMPLETE";
  if (normalizedEvents.length === 0) {
    analysisStatus = "NOT_COMPUTABLE";
  } else if (windowExceeded || detection.candidateCapExceeded) {
    analysisStatus = config.exceed_status;
  }

  const claimLabel =
    analysisStatus === "NOT_COMPUTABLE" ? "NOT_COMPUTABLE" : "OBSERVED";

  const thresholdDecision =
    normalizedEvents.length === 0
      ? "INSUFFICIENT_EVIDENCE"
      : candidates.length > 0
        ? "CANDIDATE_THRESHOLD_MET"
        : "BELOW_THRESHOLD";
  const candidateAction =
    normalizedEvents.length === 0
      ? "MARK_NOT_COMPUTABLE"
      : candidates.length > 0
        ? "EMIT_CANDIDATE_DOSSIER"
        : "EMIT_ZERO_CANDIDATES";
  const reasonCode =
    normalizedEvents.length === 0
      ? "NO_OBSERVABLE_EVENTS"
      : candidates.length > 0
        ? "DETERMINISTIC_THRESHOLD_PASS"
        : "ZERO_QUALIFYING_CANDIDATES";

  // Build hash-chained audit records (every record individually conforms to observatory-audit/0.3).
  const auditRecords = [];
  const rec0 = buildAuditRecord({
    analysisRunId,
    recordIndex: 0,
    operation: "INGEST_AND_REDACTION_CHECK",
    inputDigest: normalizedEventsDigest,
    featureResultDigest: null,
    baselineResultDigest: null,
    detectorResult: {
      input_event_count: normalizedEvents.length,
      snapshot_count: snapshots.length,
      redaction_check: "PASSED",
    },
    thresholdDecision: normalizedEvents.length > 0 ? "INPUT_ACCEPTED" : "INSUFFICIENT_EVIDENCE",
    candidateAction: "PROCEED_TO_FEATURE_EXTRACTION",
    reasonCode: normalizedEvents.length > 0 ? "REDACTED_INPUT_VERIFIED" : "NO_OBSERVABLE_EVENTS",
    previousRecordDigest: null,
    claimLabel,
  });
  auditRecords.push(rec0);

  const rec1 = buildAuditRecord({
    analysisRunId,
    recordIndex: 1,
    operation: "EXTRACT_TRAJECTORY_FEATURES",
    inputDigest: normalizedEventsDigest,
    featureResultDigest: featuresDigest,
    baselineResultDigest,
    detectorResult: {
      world_count: activeWorldIds.length,
      consequential_events: features.totals.consequential_event_count,
      ...(singleWorldFeatures
        ? {
            unique_players: singleWorldFeatures.totals.unique_player_count,
            delta_cycle: singleWorldFeatures.delta_cycle_coverage.delta_cycle,
          }
        : {}),
      window_truncated: windowExceeded,
    },
    thresholdDecision: windowExceeded ? "WINDOW_BOUND_EXCEEDED" : "FEATURES_COMPUTED",
    candidateAction: "PROCEED_TO_DETECTORS",
    reasonCode: windowExceeded ? "EXCEEDED_MAX_TRAJECTORY_WINDOW" : "FEATURES_EXTRACTED",
    previousRecordDigest: rec0.record_digest,
    claimLabel,
  });
  auditRecords.push(rec1);

  const rec2 = buildAuditRecord({
    analysisRunId,
    recordIndex: 2,
    operation: "EVALUATE_DETECTORS",
    inputDigest: featuresDigest,
    featureResultDigest: featuresDigest,
    baselineResultDigest,
    detectorResult: {
      candidate_count: candidates.length,
      evaluated_detectors: detection.evaluatedDetectors,
      triggered_detectors: detection.triggeredDetectors,
      candidate_ids: candidates.map((c) => c.candidate_id),
    },
    thresholdDecision,
    candidateAction,
    reasonCode,
    previousRecordDigest: rec1.record_digest,
    claimLabel,
  });
  auditRecords.push(rec2);

  const rec3 = buildAuditRecord({
    analysisRunId,
    recordIndex: 3,
    operation: "FINALIZE_DOSSIER",
    inputDigest: candidatesDigest,
    featureResultDigest: featuresDigest,
    baselineResultDigest,
    detectorResult: {
      analysis_status: analysisStatus,
      candidate_count: candidates.length,
      candidates_digest: candidatesDigest,
    },
    thresholdDecision,
    candidateAction,
    reasonCode,
    previousRecordDigest: rec2.record_digest,
    claimLabel,
  });
  auditRecords.push(rec3);

  const auditChainDigest = sha256Digest(auditRecords);
  const detectorVersions = Object.fromEntries(
    detection.evaluatedDetectors.map((d) => [d, DETECTOR_VERSION]),
  );

  const dossierPayloadCore = {
    artifact_type: "psr2_observatory_dossier",
    observatory_version: OBSERVATORY_VERSION,
    analysis_run_id: analysisRunId,
    world_id: primaryWorldId,
    world_ids: worldIds,
    seed,
    analysis_status: analysisStatus,
    trajectory_ids: trajectoryIds,
    baseline_ids: baselineIds,
    candidate_count: candidates.length,
    candidates,
    features,
    config,
    config_digest: configDigest,
    input_digests: inputDigests,
    features_digest: featuresDigest,
    candidates_digest: candidatesDigest,
    audit_chain_digest: auditChainDigest,
  };
  const dossierDigest = sha256Digest(dossierPayloadCore);

  // Strictly conformant `observatory-analysis-run/0.3` (additionalProperties: false).
  const observatoryAnalysisRun = {
    schema_version: OBSERVATORY_RUN_SCHEMA_VERSION,
    analysis_run_id: analysisRunId,
    observatory_version: OBSERVATORY_VERSION,
    feature_catalog_version: FEATURE_CATALOG_VERSION,
    detector_versions: detectorVersions,
    baseline_ids: baselineIds,
    trajectory_ids: trajectoryIds,
    world_versions: worldVersions.length > 0 ? worldVersions : ["world/1.0"],
    agent_versions: agentVersions,
    config_digest: configDigest,
    seed,
    input_digests: inputDigests,
    output_digests: {
      dossier_digest: dossierDigest,
      features_digest: featuresDigest,
      candidates_digest: candidatesDigest,
      audit_chain_digest: auditChainDigest,
    },
    analysis_status: analysisStatus,
  };

  const runDigest = sha256Digest(observatoryAnalysisRun);
  const terminalAuditRecord = auditRecords[auditRecords.length - 1];

  const result = {
    ...dossierPayloadCore,
    dossier_digest: dossierDigest,
    run_digest: runDigest,
    audit_digest: terminalAuditRecord.record_digest,
    observatory_analysis_run: observatoryAnalysisRun,
    observatory_audit_record: terminalAuditRecord,
    observatory_audit_records: auditRecords,
  };

  // Final fail-closed defense-in-depth zero-secret check over ALL output artifacts.
  assertZeroSecrets(result, "observatory_dossier_output");
  return result;
}

const RUN_ALLOWED_KEYS = new Set([
  "schema_version",
  "analysis_run_id",
  "observatory_version",
  "feature_catalog_version",
  "detector_versions",
  "baseline_ids",
  "trajectory_ids",
  "world_versions",
  "agent_versions",
  "config_digest",
  "seed",
  "input_digests",
  "output_digests",
  "analysis_status",
]);

const RUN_REQUIRED_KEYS = [
  "schema_version",
  "analysis_run_id",
  "observatory_version",
  "feature_catalog_version",
  "trajectory_ids",
  "config_digest",
  "input_digests",
  "output_digests",
  "analysis_status",
];

const AUDIT_ALLOWED_KEYS = new Set([
  "schema_version",
  "analysis_run_id",
  "record_index",
  "operation",
  "input_digest",
  "feature_result_digest",
  "baseline_result_digest",
  "detector_result",
  "threshold_decision",
  "candidate_action",
  "reason_code",
  "previous_record_digest",
  "record_digest",
  "claim_label",
]);

const AUDIT_REQUIRED_KEYS = [
  "schema_version",
  "analysis_run_id",
  "record_index",
  "operation",
  "input_digest",
  "record_digest",
  "claim_label",
];

const CANDIDATE_ALLOWED_KEYS = new Set([
  "schema_version",
  "candidate_id",
  "status",
  "claim_label",
  "supporting_evidence",
  "counterevidence",
  "confounds",
  "digest",
  "detector_id",
  "detector_version",
  "trajectory_refs",
  "baseline_id",
  "feature_refs",
  "context_refs",
  "deviation_components",
  "thresholds",
  "created_cycle",
]);

const CANDIDATE_REQUIRED_KEYS = [
  "schema_version",
  "candidate_id",
  "detector_id",
  "detector_version",
  "trajectory_refs",
  "baseline_id",
  "status",
  "claim_label",
  "digest",
];

/** Strict inline validator mirroring `Noema-Specs/specs/observatory-analysis-run.schema.json`. */
export function validateObservatoryAnalysisRun(obj) {
  const errors = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ["must be a plain object"] };
  for (const k of Object.keys(obj)) {
    if (!RUN_ALLOWED_KEYS.has(k)) errors.push(`unexpected property: ${k}`);
  }
  for (const k of RUN_REQUIRED_KEYS) {
    if (!(k in obj)) errors.push(`missing required property: ${k}`);
  }
  if (obj.schema_version !== OBSERVATORY_RUN_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${OBSERVATORY_RUN_SCHEMA_VERSION}`);
  }
  if (typeof obj.analysis_run_id !== "string" || !ID_PATTERN.test(obj.analysis_run_id)) {
    errors.push("analysis_run_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (obj.observatory_version !== OBSERVATORY_VERSION) {
    errors.push(`observatory_version must be ${OBSERVATORY_VERSION}`);
  }
  if (typeof obj.feature_catalog_version !== "string") {
    errors.push("feature_catalog_version must be string");
  }
  if (!Array.isArray(obj.trajectory_ids)) errors.push("trajectory_ids must be array");
  if (typeof obj.config_digest !== "string" || !SHA256_PATTERN.test(obj.config_digest)) {
    errors.push("config_digest must be sha256:<64-hex>");
  }
  if (!isPlainObject(obj.input_digests)) errors.push("input_digests must be object");
  if (!isPlainObject(obj.output_digests)) errors.push("output_digests must be object");
  if (!["COMPLETE", "PARTIAL", "NOT_COMPUTABLE", "FAILED"].includes(obj.analysis_status)) {
    errors.push("invalid analysis_status");
  }
  if (obj.seed !== undefined && obj.seed !== null && typeof obj.seed !== "string") {
    errors.push("seed must be string or null");
  }
  if (obj.detector_versions !== undefined && !isPlainObject(obj.detector_versions)) {
    errors.push("detector_versions must be object");
  }
  for (const arrKey of ["baseline_ids", "world_versions", "agent_versions"]) {
    if (obj[arrKey] !== undefined && !Array.isArray(obj[arrKey])) {
      errors.push(`${arrKey} must be array`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Strict inline validator mirroring `Noema-Specs/specs/observatory-audit-record.schema.json`. */
export function validateObservatoryAuditRecord(obj) {
  const errors = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ["must be a plain object"] };
  for (const k of Object.keys(obj)) {
    if (!AUDIT_ALLOWED_KEYS.has(k)) errors.push(`unexpected property: ${k}`);
  }
  for (const k of AUDIT_REQUIRED_KEYS) {
    if (!(k in obj)) errors.push(`missing required property: ${k}`);
  }
  if (obj.schema_version !== OBSERVATORY_AUDIT_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${OBSERVATORY_AUDIT_SCHEMA_VERSION}`);
  }
  if (typeof obj.analysis_run_id !== "string" || !ID_PATTERN.test(obj.analysis_run_id)) {
    errors.push("analysis_run_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (!Number.isInteger(obj.record_index) || obj.record_index < 0) {
    errors.push("record_index must be integer >= 0");
  }
  if (typeof obj.operation !== "string") errors.push("operation must be string");
  if (typeof obj.input_digest !== "string" || !SHA256_PATTERN.test(obj.input_digest)) {
    errors.push("input_digest must be sha256:<64-hex>");
  }
  if (typeof obj.record_digest !== "string" || !SHA256_PATTERN.test(obj.record_digest)) {
    errors.push("record_digest must be sha256:<64-hex>");
  }
  if (!["OBSERVED", "INFERRED", "SPECULATIVE", "NOT_COMPUTABLE"].includes(obj.claim_label)) {
    errors.push("invalid claim_label");
  }
  for (const nullableStr of ["feature_result_digest", "baseline_result_digest", "previous_record_digest"]) {
    if (obj[nullableStr] !== undefined && obj[nullableStr] !== null && typeof obj[nullableStr] !== "string") {
      errors.push(`${nullableStr} must be string or null`);
    }
  }
  if (obj.detector_result !== undefined && !isPlainObject(obj.detector_result)) {
    errors.push("detector_result must be object");
  }
  return { ok: errors.length === 0, errors };
}

/** Strict inline validator mirroring `Noema-Specs/specs/anomaly-candidate.schema.json`. */
export function validateAnomalyCandidate(obj) {
  const errors = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ["must be a plain object"] };
  for (const k of Object.keys(obj)) {
    if (!CANDIDATE_ALLOWED_KEYS.has(k)) errors.push(`unexpected property: ${k}`);
  }
  for (const k of CANDIDATE_REQUIRED_KEYS) {
    if (!(k in obj)) errors.push(`missing required property: ${k}`);
  }
  if (obj.schema_version !== ANOMALY_CANDIDATE_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${ANOMALY_CANDIDATE_SCHEMA_VERSION}`);
  }
  if (typeof obj.candidate_id !== "string" || !ID_PATTERN.test(obj.candidate_id)) {
    errors.push("candidate_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (typeof obj.baseline_id !== "string" || !ID_PATTERN.test(obj.baseline_id)) {
    errors.push("baseline_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (typeof obj.digest !== "string" || !SHA256_PATTERN.test(obj.digest)) {
    errors.push("digest must be sha256:<64-hex>");
  }
  return { ok: errors.length === 0, errors };
}

function parseCliArgs(argv) {
  const args = {
    input: null,
    config: null,
    eligibilityLedger: null,
    outputDir: null,
    out: null,
    seed: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--input" && argv[i + 1]) {
      args.input = argv[++i];
    } else if (tok === "--config" && argv[i + 1]) {
      args.config = argv[++i];
    } else if (tok === "--eligibility-ledger" && argv[i + 1]) {
      args.eligibilityLedger = argv[++i];
    } else if ((tok === "--output-dir" || tok === "--out-dir") && argv[i + 1]) {
      args.outputDir = argv[++i];
    } else if (tok === "--out" && argv[i + 1]) {
      args.out = argv[++i];
    } else if (tok === "--seed" && argv[i + 1]) {
      args.seed = argv[++i];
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
      "Usage: node scripts/run_psr2_observatory_dossier.mjs --input <study-bundle.json> [--eligibility-ledger <ledger.json>] [--config <observatory-config.v03.json>] [--seed <seed>] [--output-dir <dir>] [--out <dossier.json>]",
    );
    return args.help ? 0 : 2;
  }

  const sourceFilenames = [args.input, args.config, args.eligibilityLedger, args.out, args.outputDir].filter(
    Boolean,
  );
  for (const fp of sourceFilenames) {
    assertSafeFilePath(fp, "cli_path");
  }

  const rawInput = JSON.parse(readFileSync(args.input, "utf8"));
  const rawConfig = args.config ? JSON.parse(readFileSync(args.config, "utf8")) : undefined;
  const rawLedger = args.eligibilityLedger
    ? JSON.parse(readFileSync(args.eligibilityLedger, "utf8"))
    : undefined;

  const dossier = runObservatoryDossier(rawInput, {
    config: rawConfig,
    eligibilityLedger: rawLedger,
    seed: args.seed,
    sourceFilenames,
  });

  if (args.outputDir) {
    mkdirSync(args.outputDir, { recursive: true });
    writeFileSync(
      join(args.outputDir, "observatory_analysis_run.json"),
      `${JSON.stringify(dossier.observatory_analysis_run, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(args.outputDir, "observatory_audit_record.json"),
      `${JSON.stringify(dossier.observatory_audit_record, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(args.outputDir, "observatory_audit_records.json"),
      `${JSON.stringify(dossier.observatory_audit_records, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(args.outputDir, "phenomenon_dossier.json"),
      `${JSON.stringify(dossier, null, 2)}\n`,
      "utf8",
    );
  }
  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify(dossier, null, 2)}\n`, "utf8");
  }

  console.log(JSON.stringify(dossier, null, 2));
  return 0;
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
