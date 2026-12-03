/**
 * Canonical redacted STUDY export assembly & privacy verification (ADR-014 / #362).
 *
 * Reads canonical settled world state + events from Supabase (`readWorldHead` +
 * `noema_settled_events`) or `WORLD_DO`, strips all forbidden private/secret
 * fields, computes deterministic SHA-256 digests, and fails closed if canonical
 * evidence is absent or any privacy redaction invariant is violated.
 */

import { canonicalWorldState } from "./canonical-state";
import { sha256Hex, stableStringify } from "./genesis";
import {
  EMAIL_SOURCE,
  compileSecretPatterns,
  hasSecretPattern,
  leakCheckViews,
  normalizeForLeakCheck,
} from "./leak-patterns";
import { readWorldHead } from "./settle";
import type { Env } from "./types";
import type { WorldRuntime } from "./world-actions";
import {
  FORBIDDEN_STUDY_KEYS,
  PROCESS_LOCAL_STUDY_KEYS,
  STUDY_EXPORT_FREE_TEXT_FIELDS,
  STUDY_EXPORT_ID_KEYED_FIELDS,
  classifyStudyFieldKey,
  isForbiddenStudyKey,
  isSafeInWorldOwnerId,
} from "./study-export-policy";

export { FORBIDDEN_STUDY_KEYS, STUDY_EXPORT_FREE_TEXT_FIELDS, isForbiddenStudyKey, isSafeInWorldOwnerId };

export const STUDY_EXPORT_SCHEMA_VERSION = "noema.study_export.v1" as const;

const MAX_DROPPED_UNKNOWN_KEYS = 100;

const ALLOWED_EMAIL_DOMAINS = new Set<string>([
  "example.com",
  "users.noreply.github.com",
]);

const EMAIL_RE = new RegExp(`\\b${EMAIL_SOURCE}\\b`, "g");
// Credential patterns come from the shared leak-patterns module (one source of truth).
const PRIVATE_INBOX_RE =
  /"(?:private_inbox|inbox_messages)"\s*:\s*(?!null\b|"\[REDACTED\]"|\[\])/;

const VALUE_SECRET_PATTERNS: readonly RegExp[] = compileSecretPatterns("g");

function hasDisallowedEmailInView(text: string): boolean {
  EMAIL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EMAIL_RE.exec(text)) !== null) {
    if (!ALLOWED_EMAIL_DOMAINS.has(match[1].toLowerCase())) return true;
  }
  return false;
}

function hasDisallowedEmail(value: string): boolean {
  const views = leakCheckViews(value);
  if (views === null) return false;
  if (views === "OVERSIZED") return true;
  return views.some(hasDisallowedEmailInView);
}

function hasSensitiveSecretPattern(value: string): boolean {
  return hasSecretPattern(value);
}

export type StudyExportBlocker =
  | "NO_CANONICAL_EVIDENCE"
  | "WORLD_NOT_BOUND"
  | "WORLD_MISMATCH"
  | "WORLD_UNAVAILABLE"
  | "REDACTION_VIOLATION";

export interface StudySettledEvent {
  event_id: string;
  event_type: string;
  sequence: number;
  cycle: number;
  world_id?: string;
  player_id?: string;
  controller_id?: string;
  payload?: Record<string, unknown>;
  settled_at?: string;
  at?: number;
  [key: string]: unknown;
}

export interface StudyWorldSource {
  world_id: string;
  sequence: number;
  cycle: number;
  meta?: Record<string, unknown> | null;
  world_state: WorldRuntime | Record<string, unknown>;
  events: StudySettledEvent[];
}

export type StudyWorldEvidenceResult =
  | { ok: true; source: StudyWorldSource }
  | {
      ok: false;
      blockers: StudyExportBlocker[];
      message: string;
      world_id?: string | null;
      sequence?: number | null;
      event_count?: number;
    };

export interface RedactionSummary {
  stripped_key_count: number;
  stripped_keys: string[];
  /** Count of keys dropped because they are not on the export allowlist. */
  dropped_unknown_key_count: number;
  /** Sorted unique unknown key names dropped during assembly (capped at 100; forbidden keys/values are never echoed). */
  dropped_unknown_keys: string[];
  /** Count of PII/credential substrings replaced with `[REDACTED]` inside allowlisted string values. */
  redacted_value_count: number;
}

export interface RedactedStudyBundle {
  schema_version: typeof STUDY_EXPORT_SCHEMA_VERSION;
  study_id: string;
  world_id: string;
  cycle: number;
  sequence: number;
  event_count: number;
  state_digest: string;
  bundle_digest: string;
  redaction_verified: boolean;
  redaction_summary: RedactionSummary;
  meta?: Record<string, unknown>;
  world_state: Record<string, unknown>;
  events: Record<string, unknown>[];
}

export interface StudyRedactionViolation {
  rule: "forbidden_key" | "unknown_key" | "raw_email" | "session_or_callback_token" | "private_inbox_content" | "missing_evidence";
  path: string;
  key?: string;
}

export interface StudyRedactionValidation {
  ok: boolean;
  violations: StudyRedactionViolation[];
}

export type StudyWorldEvidenceProvider = (
  studyId: string,
  worldId: string,
) => Promise<StudyWorldEvidenceResult>;

export type StudyExportEnv = Partial<
  Pick<Env, "WORLD_DO" | "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY">
>;

interface ScrubState {
  strippedCount: number;
  strippedKeys: Set<string>;
  unknownCount: number;
  droppedUnknownKeys: Set<string>;
  redactedValueCount: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/** True when an entity-id key (inside an id-keyed container) is itself safe to export. */
function isSafeIdKey(key: string): boolean {
  if (!key || isForbiddenStudyKey(key) || hasSensitiveSecretPattern(key)) return false;
  return !hasDisallowedEmail(key);
}

function replaceSensitiveInText(input: string, stats: ScrubState): string {
  let out = input;
  for (const pattern of VALUE_SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    out = out.replace(pattern, () => {
      stats.redactedValueCount += 1;
      return "[REDACTED]";
    });
  }
  EMAIL_RE.lastIndex = 0;
  out = out.replace(EMAIL_RE, (fullMatch, domain: string) => {
    if (ALLOWED_EMAIL_DOMAINS.has(domain.toLowerCase())) return fullMatch;
    stats.redactedValueCount += 1;
    return "[REDACTED]";
  });
  return out;
}

/** Scrub PII/credential substrings inside an allowlisted string value, replacing matches with `[REDACTED]`. */
function scrubSensitiveString(value: string, stats: ScrubState): string {
  const views = leakCheckViews(value);
  if (views === null) return value;
  if (views === "OVERSIZED") {
    stats.redactedValueCount += 1;
    return "[REDACTED]";
  }
  if (!hasSecretPattern(value) && !hasDisallowedEmail(value)) {
    return value;
  }
  const beforeCount = stats.redactedValueCount;
  // Pass 1: scrub NFKC text with format chars intact so invisible boundaries
  // like `note\u200bghp_...` match at `\b`, then strip invisible format chars.
  const nfkc = value.normalize("NFKC");
  const pass1 = normalizeForLeakCheck(replaceSensitiveInText(nfkc, stats));
  // Pass 2: scrub the format-stripped text so internally split tokens like
  // `g\u200bh\u200dp_...` are also replaced cleanly.
  const out = replaceSensitiveInText(pass1, stats);
  // Fail closed if any view still matches or nothing was replaced after detection.
  if (stats.redactedValueCount === beforeCount || hasSecretPattern(out) || hasDisallowedEmail(out)) {
    stats.redactedValueCount += 1;
    return "[REDACTED]";
  }
  return out;
}

/**
 * Allowlist scrubber: a key survives only when it is an allowlisted field name (or an
 * entity id inside an id-keyed container) and is not forbidden. Everything else is dropped.
 * Allowlisted string values are scrubbed at the value level for PII/credential substrings.
 */
function scrubPrivateValue(value: unknown, stats: ScrubState, idKeyed = false): unknown {
  if (typeof value === "string") {
    return scrubSensitiveString(value, stats);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubPrivateValue(item, stats));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const rawVal = value[key];
    if (idKeyed) {
      if (!isSafeIdKey(key)) {
        stats.strippedCount += 1;
        stats.unknownCount += 1;
        continue;
      }
      if (rawVal === undefined) continue;
      out[key] = scrubPrivateValue(rawVal, stats);
      continue;
    }
    const normalized = key.trim().toLowerCase();
    if (PROCESS_LOCAL_STUDY_KEYS.has(normalized)) {
      stats.strippedCount += 1;
      stats.strippedKeys.add(normalized);
      continue;
    }
    const decision = classifyStudyFieldKey(key);
    if (decision === "forbidden") {
      stats.strippedCount += 1;
      // Only reviewed names are reported; alias/fragment matches are counted without echoing the key.
      if (FORBIDDEN_STUDY_KEYS.has(normalized)) stats.strippedKeys.add(normalized);
      else stats.unknownCount += 1;
      continue;
    }
    if (decision === "unknown") {
      stats.strippedCount += 1;
      stats.unknownCount += 1;
      // Report safe unknown key names for schema-drift auditing (never echo forbidden or PII-bearing keys).
      if (isSafeIdKey(key)) stats.droppedUnknownKeys.add(key);
      continue;
    }
    if (rawVal === undefined) continue;
    if (
      key === "owner_id" &&
      rawVal !== null &&
      rawVal !== "" &&
      rawVal !== "[REDACTED]" &&
      (!isSafeInWorldOwnerId(rawVal) || hasSensitiveSecretPattern(rawVal) || hasDisallowedEmail(rawVal))
    ) {
      stats.strippedCount += 1;
      stats.unknownCount += 1;
      continue;
    }
    out[key] = scrubPrivateValue(rawVal, stats, STUDY_EXPORT_ID_KEYED_FIELDS.has(key) && isPlainObject(rawVal));
  }
  return out;
}

function isPrivateMessageEvent(ev: Record<string, unknown>): boolean {
  const et = String(ev.event_type || "").toUpperCase();
  if (et !== "MESSAGE" && et !== "MESSAGE_DELIVERED") return false;
  const payload = isPlainObject(ev.payload) ? ev.payload : undefined;
  if (!payload) return false;
  const surface = String(payload.surface || "").toUpperCase();
  if (surface === "CHANNEL") return true;
  if (typeof payload.recipient_id === "string" && payload.recipient_id.length > 0) return true;
  if (typeof payload.to_player_id === "string" && payload.to_player_id.length > 0) return true;
  return !surface || (surface !== "BOARD" && surface !== "SHOUT" && surface !== "NOTICE" && surface !== "TRADE_NOTICE");
}

function scrubEvent(ev: StudySettledEvent, stats: ScrubState): Record<string, unknown> {
  let target: StudySettledEvent = ev;
  let redactedPrivateText = false;
  if (isPrivateMessageEvent(ev) && isPlainObject(ev.payload) && "text" in ev.payload) {
    const nextPayload = { ...ev.payload };
    delete nextPayload.text;
    nextPayload.text_redacted = true;
    target = { ...ev, payload: nextPayload };
    redactedPrivateText = true;
  }
  const scrubbed = scrubPrivateValue(target, stats) as Record<string, unknown>;
  if (redactedPrivateText) {
    stats.strippedCount += 1;
    stats.strippedKeys.add("private_message_text");
  }
  return scrubbed;
}

function scrubSafeMeta(meta: Record<string, unknown> | null | undefined, stats: ScrubState): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  return scrubPrivateValue(meta, stats) as Record<string, unknown>;
}

/**
 * Assemble a canonical, deterministically hashed, privacy-scrubbed STUDY export bundle.
 * Always run `validateStudyRedaction` before certifying `redaction_verified = true`.
 */
export async function buildRedactedStudyBundle(
  studyId: string,
  source: StudyWorldSource,
): Promise<RedactedStudyBundle> {
  const stats: ScrubState = {
    strippedCount: 0,
    strippedKeys: new Set<string>(),
    unknownCount: 0,
    droppedUnknownKeys: new Set<string>(),
    redactedValueCount: 0,
  };

  const baseWorld =
    isPlainObject(source.world_state) && "rooms" in source.world_state
      ? canonicalWorldState(source.world_state as WorldRuntime)
      : source.world_state;

  const redactedWorldState = scrubPrivateValue(baseWorld, stats) as Record<string, unknown>;
  const sortedEvents = [...(source.events || [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  const redactedEvents = sortedEvents.map((ev) => scrubEvent(ev, stats));
  const safeMeta = scrubSafeMeta(source.meta, stats);

  const worldId = String(source.world_id || (redactedWorldState.world_id as string) || "");
  const sequence = Number.isFinite(source.sequence)
    ? Number(source.sequence)
    : Number(redactedWorldState.sequence ?? 0);
  const cycle = Number.isFinite(source.cycle)
    ? Number(source.cycle)
    : Number(redactedWorldState.cycle ?? 0);

  const state_digest = `sha256:${await sha256Hex(stableStringify(redactedWorldState))}`;
  const core = {
    schema_version: STUDY_EXPORT_SCHEMA_VERSION,
    study_id: studyId,
    world_id: worldId,
    cycle,
    sequence,
    event_count: redactedEvents.length,
    state_digest,
    ...(safeMeta ? { meta: safeMeta } : {}),
    world_state: redactedWorldState,
    events: redactedEvents,
  };
  const bundle_digest = `sha256:${await sha256Hex(stableStringify(core))}`;

  return {
    ...core,
    bundle_digest,
    redaction_verified: false,
    redaction_summary: {
      stripped_key_count: stats.strippedCount,
      stripped_keys: Array.from(stats.strippedKeys).sort(),
      dropped_unknown_key_count: stats.unknownCount,
      dropped_unknown_keys: Array.from(stats.droppedUnknownKeys).sort().slice(0, MAX_DROPPED_UNKNOWN_KEYS),
      redacted_value_count: stats.redactedValueCount,
    },
  };
}

function scanValueForPrivacyViolations(
  value: unknown,
  path: string,
  violations: StudyRedactionViolation[],
  idKeyed = false,
): void {
  if (typeof value === "string") {
    const views = leakCheckViews(value);
    if (views === null) return;
    if (views === "OVERSIZED") {
      violations.push({ rule: "session_or_callback_token", path });
      return;
    }
    if (views.some(hasDisallowedEmailInView)) {
      violations.push({ rule: "raw_email", path });
    }
    if (hasSensitiveSecretPattern(value)) {
      violations.push({ rule: "session_or_callback_token", path });
    }
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanValueForPrivacyViolations(value[i], `${path}[${i}]`, violations);
    }
    return;
  }

  if (!isPlainObject(value)) return;

  for (const key of Object.keys(value)) {
    const childPath = `${path}.${key}`;
    if (idKeyed) {
      // Entity ids are data, but an id may not carry a credential, forbidden name, or raw email.
      if (!isSafeIdKey(key)) {
        // Never echo an unsafe id (it may itself be a credential or address) in the path.
        violations.push({ rule: "forbidden_key", path: `${path}.[unsafe_id]` });
        continue;
      }
      scanValueForPrivacyViolations(value[key], childPath, violations);
      continue;
    }
    const decision = classifyStudyFieldKey(key);
    if (decision === "forbidden") {
      violations.push({ rule: "forbidden_key", path: childPath, key });
      continue;
    }
    if (decision === "unknown") {
      // Allowlist verifier: unknown keys are never certified.
      violations.push({ rule: "unknown_key", path: childPath, key });
      continue;
    }
    if (
      key === "owner_id" &&
      value[key] !== null &&
      value[key] !== undefined &&
      value[key] !== "" &&
      value[key] !== "[REDACTED]" &&
      !isSafeInWorldOwnerId(value[key])
    ) {
      violations.push({ rule: "forbidden_key", path: childPath, key });
      continue;
    }
    scanValueForPrivacyViolations(
      value[key],
      childPath,
      violations,
      STUDY_EXPORT_ID_KEYED_FIELDS.has(key) && isPlainObject(value[key]),
    );
  }
}

/**
 * Independent fail-closed redaction verifier for assembled STUDY bundles.
 * Rejects any forbidden private key, raw email, bearer/session token, JWT,
 * private inbox content, or empty non-canonical bundle.
 */
export function validateStudyRedaction(bundle: unknown): StudyRedactionValidation {
  const violations: StudyRedactionViolation[] = [];
  if (!isPlainObject(bundle)) {
    return {
      ok: false,
      violations: [{ rule: "missing_evidence", path: "$" }],
    };
  }

  const worldId = typeof bundle.world_id === "string" ? bundle.world_id.trim() : "";
  const seq = typeof bundle.sequence === "number" ? bundle.sequence : -1;
  const events = Array.isArray(bundle.events) ? bundle.events : null;
  const worldState = isPlainObject(bundle.world_state) ? bundle.world_state : null;
  const bundleDigest = typeof bundle.bundle_digest === "string" ? bundle.bundle_digest : "";
  if (
    !worldId ||
    !worldState ||
    !events ||
    (events.length === 0 && seq <= 0) ||
    !/^sha256:[0-9a-f]{64}$/i.test(bundleDigest)
  ) {
    violations.push({ rule: "missing_evidence", path: "$" });
  }

  // Inspect world_state, events, and meta while ignoring summary metadata key names in redaction_summary.stripped_keys
  const inspectTarget: Record<string, unknown> = {
    study_id: bundle.study_id,
    world_id: bundle.world_id,
    cycle: bundle.cycle,
    sequence: bundle.sequence,
    meta: bundle.meta,
    world_state: bundle.world_state,
    events: bundle.events,
  };
  // Envelope scalars are scanned for emails/tokens; the allowlist applies to the
  // free-form meta, world_state and events sub-trees (the root keys are fixed above).
  for (const [rootKey, rootValue] of Object.entries(inspectTarget)) {
    scanValueForPrivacyViolations(rootValue, `$.${rootKey}`, violations);
  }

  try {
    const serialized = JSON.stringify(inspectTarget);
    if (PRIVATE_INBOX_RE.test(serialized)) {
      violations.push({ rule: "private_inbox_content", path: "$" });
    }
  } catch {
    violations.push({ rule: "missing_evidence", path: "$" });
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

function hasCanonicalEvidence(source: StudyWorldSource | null | undefined): boolean {
  if (!source || !source.world_id || !isPlainObject(source.world_state)) return false;
  const seq = typeof source.sequence === "number" ? source.sequence : -1;
  const evLen = Array.isArray(source.events) ? source.events.length : 0;
  return evLen > 0 || seq > 0;
}

/**
 * Load canonical world state and settled events for the study's bound world from Supabase (`readWorldHead` +
 * `noema_settled_events`) or `WORLD_DO` (`GET /study-export-source`).
 */
export async function loadStudyWorldEvidence(
  env: StudyExportEnv,
  boundWorldId: string | undefined,
): Promise<StudyWorldEvidenceResult> {
  // The world must be the study's bound world. There is no default world fallback.
  const worldId = (boundWorldId || "").trim();
  if (!worldId) {
    return {
      ok: false,
      blockers: ["WORLD_NOT_BOUND"],
      message: "No world is bound to this study.",
      world_id: null,
      sequence: null,
      event_count: 0,
    };
  }

  const supabaseUrl = env.SUPABASE_URL?.replace(/\/$/, "");
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;

  if (supabaseUrl && supabaseKey) {
    const headRead = await readWorldHead(env as Env, worldId, { mode: "state", strict: true });
    if (!headRead.ok) {
      return {
        ok: false,
        blockers: ["WORLD_UNAVAILABLE"],
        message: `Canonical world head unavailable (${headRead.code}).`,
        world_id: worldId,
        sequence: null,
        event_count: 0,
      };
    }

    if (headRead.head) {
      let events: StudySettledEvent[] = [];
      try {
        const res = await fetch(
          `${supabaseUrl}/rest/v1/noema_settled_events?world_id=eq.${encodeURIComponent(worldId)}&order=sequence.asc&limit=5000`,
          {
            headers: {
              apikey: supabaseKey,
              Authorization: `Bearer ${supabaseKey}`,
              Accept: "application/json",
            },
          },
        );
        if (res.ok) {
          const rows = (await res.json()) as unknown;
          if (Array.isArray(rows)) {
            events = rows as StudySettledEvent[];
          }
        } else if (res.status >= 500) {
          return {
            ok: false,
            blockers: ["WORLD_UNAVAILABLE"],
            message: `Canonical settled events store returned HTTP ${res.status}.`,
            world_id: worldId,
            sequence: headRead.head.sequence,
            event_count: 0,
          };
        }
      } catch {
        return {
          ok: false,
          blockers: ["WORLD_UNAVAILABLE"],
          message: "Failed to query canonical settled events.",
          world_id: worldId,
          sequence: headRead.head.sequence,
          event_count: 0,
        };
      }

      const source: StudyWorldSource = {
        world_id: headRead.head.world_id,
        sequence: headRead.head.sequence,
        cycle: headRead.head.cycle,
        meta: {
          status: headRead.head.status,
          genesis_id: headRead.head.genesis_id ?? null,
          settlement_health: headRead.head.settlement_health,
          revision: headRead.head.revision ?? null,
        },
        world_state: headRead.head.state_json,
        events,
      };
      if (!hasCanonicalEvidence(source)) {
        return {
          ok: false,
          blockers: ["NO_CANONICAL_EVIDENCE"],
          message: "Canonical world head has no settled events or progression yet.",
          world_id: source.world_id,
          sequence: source.sequence,
          event_count: source.events.length,
        };
      }
      return { ok: true, source };
    }
  }

  if (env.WORLD_DO) {
    try {
      const id = env.WORLD_DO.idFromName(worldId);
      const stub = env.WORLD_DO.get(id);
      const res = await stub.fetch("https://do/study-export-source", {
        headers: { "x-noema-world-id": worldId },
      });
      if (!res.ok) {
        return {
          ok: false,
          blockers: ["WORLD_UNAVAILABLE"],
          message: `WORLD_DO returned HTTP ${res.status}.`,
          world_id: worldId,
          sequence: null,
          event_count: 0,
        };
      }
      const data = (await res.json()) as Partial<StudyWorldSource> & { ok?: boolean };
      const source: StudyWorldSource = {
        world_id: String(data.world_id || worldId),
        sequence: typeof data.sequence === "number" ? data.sequence : -1,
        cycle: typeof data.cycle === "number" ? data.cycle : 0,
        meta: data.meta ?? null,
        world_state: (data.world_state || {}) as Record<string, unknown>,
        events: Array.isArray(data.events) ? data.events : [],
      };
      if (!hasCanonicalEvidence(source)) {
        return {
          ok: false,
          blockers: ["NO_CANONICAL_EVIDENCE"],
          message: "World Durable Object has no settled events or progression yet.",
          world_id: source.world_id,
          sequence: source.sequence,
          event_count: source.events.length,
        };
      }
      return { ok: true, source };
    } catch {
      return {
        ok: false,
        blockers: ["WORLD_UNAVAILABLE"],
        message: "Failed to read canonical evidence from WORLD_DO.",
        world_id: worldId,
        sequence: null,
        event_count: 0,
      };
    }
  }

  return {
    ok: false,
    blockers: ["NO_CANONICAL_EVIDENCE"],
    message: "No canonical world evidence source is bound.",
    world_id: null,
    sequence: null,
    event_count: 0,
  };
}
