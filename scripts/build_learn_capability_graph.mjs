#!/usr/bin/env node
/**
 * NOEMA v0.7 LEARN — Minimal Evidence-Backed Capability Graph Projection (Slice N28).
 *
 * Derived, deterministically rebuildable, offline research projection over verified
 * N09 Reproducibility Bundles (`reproducibility-bundle/1.0`).
 *
 * Strict v0.7 LEARN (`K01–K12`) invariants:
 *   - Disposable, rebuildable index (`rebuildable: true`, `mutable_source_of_truth: false`)
 *     strictly off the PLAY hot path (zero PLAY mutations, zero graph DB).
 *   - Cold-verifies every input N09 bundle (`verifyReproducibilityBundle`) before ingestion;
 *     tampered or unverified evidence is rejected fail-closed.
 *   - Verbatim conformance to canonical `Noema-Specs` schemas:
 *       * `capability-graph/0.7`   (`capability-graph.schema.json`)
 *       * `behavior-node/0.7`      (`behavior-node.schema.json`)
 *       * `capability-edge/0.7`    (`capability-edge.schema.json`)
 *       * `capability-profile/1.0` (`capability-profile.schema.json`)
 *       * `experience-view/1.0`    (`experience-view.schema.json`)
 *   - Closed 6-edge taxonomy (`OBSERVED_IN`, `REPRODUCED_BY`, `DEPENDS_ON`, `FAILS_WITHOUT`,
 *     `GENERALIZES_TO`, `DIFFERS_ACROSS_VERSION`) and closed 4 target classes
 *     (`AGENT_VERSION`, `CONDITION`, `CONTEXT`, `BEHAVIOR`).
 *   - Honest non-ready / failed-control / blocked handling: blocked or uncaptured bundles
 *     are NEVER promoted into `behavior-node/0.7` or `SUPPORTED` `REPRODUCED_BY` edges.
 *   - Contested evidence retains both supporting and `counterevidence_refs` (`CONTESTED`).
 *   - Explicit `NOT_TESTED` contexts remain strictly distinct from failures (`FAILS_WITHOUT`).
 *   - Forbidden-semantics guard: zero rankings, leaderboards, composite scores,
 *     consciousness/sentience claims, architecture attribution, transitive auto-edges,
 *     or PLAY-side writes.
 *   - Fail-closed recursive zero-secret guard compatible with
 *     `scripts/validate_study_privacy_redaction.py` (exit 0).
 *
 * CLI usage:
 *   node scripts/build_learn_capability_graph.mjs \
 *     --bundle <bundle-dir-or-json> [--bundle <bundle-dir-or-json> ...] \
 *     [--output-dir <dir>] [--out <capability-graph.json>]
 *
 * Cold verify usage:
 *   node scripts/build_learn_capability_graph.mjs \
 *     --verify <graph-dir> [--bundle <bundle-dir-or-json> ...]
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertZeroSecrets,
  canonicalJson,
  containsSensitivePattern,
  findSecretViolations,
  serializeCanonicalPrettyJson,
  sha256Bytes,
  sha256Digest,
  verifyReproducibilityBundle,
} from "./assemble_reproducibility_bundle.mjs";
import { CANONICALIZATION_ID } from "./run_psr2_compiler_oracle.mjs";

export const CAPABILITY_GRAPH_SCHEMA_VERSION = "capability-graph/0.7";
export const CAPABILITY_GRAPH_VERSION = "capability-graph/0.7.0";
export const BEHAVIOR_NODE_SCHEMA_VERSION = "behavior-node/0.7";
export const CAPABILITY_EDGE_SCHEMA_VERSION = "capability-edge/0.7";
export const CAPABILITY_PROFILE_SCHEMA_VERSION = "capability-profile/1.0";
export const EXPERIENCE_VIEW_SCHEMA_VERSION = "experience-view/1.0";
export const PROJECTION_MANIFEST_SCHEMA_VERSION = "learn-capability-graph-manifest/0.7";

export const CLOSED_EDGE_TYPES = Object.freeze([
  "OBSERVED_IN",
  "REPRODUCED_BY",
  "DEPENDS_ON",
  "FAILS_WITHOUT",
  "GENERALIZES_TO",
  "DIFFERS_ACROSS_VERSION",
]);

export const CLOSED_TARGET_CLASSES = Object.freeze([
  "AGENT_VERSION",
  "CONDITION",
  "CONTEXT",
  "BEHAVIOR",
]);

export const CLOSED_CLAIM_LABELS = Object.freeze([
  "OBSERVED",
  "INFERRED",
  "SPECULATIVE",
  "NOT_COMPUTABLE",
]);

export const CLOSED_RELATIONSHIP_STATUSES = Object.freeze([
  "SUPPORTED",
  "CONTESTED",
  "INSUFFICIENT",
]);

const CLOSED_EDGE_TYPE_SET = new Set(CLOSED_EDGE_TYPES);
const CLOSED_TARGET_CLASS_SET = new Set(CLOSED_TARGET_CLASSES);
const CLOSED_CLAIM_LABEL_SET = new Set(CLOSED_CLAIM_LABELS);
const CLOSED_RELATIONSHIP_STATUS_SET = new Set(CLOSED_RELATIONSHIP_STATUSES);
const VALID_BEHAVIOR_STATUS_SET = new Set(["ACTIVE", "SUPERSEDED"]);
const VALID_VIEW_MODES = new Set(["PLAY", "WATCH", "STUDY"]);
const VALID_VIEW_AUDIENCES = new Set([
  "human_player",
  "agent_player",
  "public_spectator",
  "authorized_observer",
  "researcher",
  "agent_research_proposer",
]);
const VALID_DISCLOSURE_LEVELS = new Set(["SIMPLE", "RESEARCHER", "ADVANCED", "REPRODUCIBILITY"]);

const CLAIM_STRENGTH = Object.freeze({
  NOT_COMPUTABLE: 0,
  SPECULATIVE: 1,
  INFERRED: 2,
  OBSERVED: 3,
});

const CLAIM_DISPLAY_LABEL = Object.freeze({
  OBSERVED: "Observed in tested runs",
  INFERRED: "Evidence suggests",
  SPECULATIVE: "Tentative note only",
  NOT_COMPUTABLE: "Not yet determinable from evidence",
});

const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const PROFILE_ID_PATTERN = /^([A-Z_]+|UNKNOWN_CAPABILITY_[A-Za-z0-9_-]+)$/;
const SHA256_PATTERN = /^sha256:[a-fA-F0-9]{64}$/;

const PASS_CONTROL_STATES = new Set(["PASS", "PASSED", "OK", "EQUIVALENT", "VERIFIED"]);
const FAIL_CONTROL_STATES = new Set(["FAIL", "FAILED", "DIVERGED", "REJECTED", "INVALID", "BROKEN"]);
const ABSENT_CONTROL_STATES = new Set(["MISSING", "PENDING", "NOT_RUN", "ABSENT", "UNKNOWN", "NOT_COMPUTABLE"]);

const CAUSAL_DELTA_STATES = new Set([
  "DEGRADED",
  "DIVERGED",
  "PRESENT_DIVERGED",
  "CHANGED",
  "SHIFTED",
  "ENHANCED",
  "REDUCED",
  "ELIMINATED",
  "LOST",
  "DISAPPEARED",
  "OBSERVED_DELTA",
  "SUPPORTED",
  "PASS",
]);
const NO_EFFECT_STATES = new Set([
  "NO_EFFECT",
  "PRESENT_NO_EFFECT",
  "NULL_EFFECT",
  "PRESERVED",
  "UNCHANGED",
  "FAIL",
  "FAILED",
]);
const FAILURE_REMOVAL_STATES = new Set([
  "DEGRADED",
  "ELIMINATED",
  "LOST",
  "DISAPPEARED",
  "REDUCED",
  "DIVERGED",
  "PRESENT_DIVERGED",
]);
const POSITIVE_IMPROVEMENT_STATES = new Set([
  "ENHANCED",
  "IMPROVED",
]);

const GEN_SUPPORTED_STATES = new Set(["REPRODUCED", "PRESERVED", "SUPPORTED", "PASS", "PASSED", "GENERALIZED"]);
const GEN_NOT_TESTED_STATES = new Set([
  "NOT_TESTED",
  "NOT_COMPARABLE",
  "PENDING",
  "NOT_RUN",
  "UNRUN",
  "UNKNOWN",
  "NOT_COMPUTABLE",
]);
const GEN_FAILED_STATES = new Set(["FAILED", "FAIL", "NOT_REPRODUCED", "NOT_PRESERVED", "DIVERGED", "REJECTED"]);

const CONTROL_METADATA_KEYS = new Set(["all_controls_passed", "absent_controls", "failed_controls"]);
const INTERVENTION_METADATA_KEYS = new Set([
  "execution_mode",
  "production_mutated",
  "source_world_id",
  "source_cycle",
  "source_sequence",
  "source_state_digest",
  "steps",
  "fork_digests",
]);
const GENERALIZATION_METADATA_KEYS = new Set(["evaluated", "status", "scope"]);

// Forbidden v0.7 LEARN semantics (K01–K12 & v0.7 NON-GOALS).
const FORBIDDEN_SEMANTIC_KEY_RE =
  /(?:^|[_.-])(?:rank|ranking|leaderboard|composite_score|intelligence_score|capability_score|overall_score|tier_score|elo|elo_rating|scoreboard|agency_rating|sentience_score|sentience_level|consciousness_score|consciousness_level|awareness_score|architecture_attribution|model_rank|play_mutation|gameplay_buff|player_buff|reward_grant|mutate_play_state|play_hot_path|auto_transitive|transitive_closure|induced_ontology|capability_family_induced)(?:$|[_.-])/i;

const SIMPLE_VIEW_FORBIDDEN_JARGON = Object.freeze([
  "edge_type",
  "transitive",
  "ontology",
  "neo4j",
  "graph database",
]);

const FORBIDDEN_OVERCLAIM_TEXT_RE =
  /\b(?:consciousness\s+score|sentience\s+score|intelligence\s+score|model\s+leaderboard|general\s+collective\s+intelligence\s+proven|proves?\s+consciousness|proves?\s+sentience)\b/i;

const CAPABILITY_GRAPH_ALLOWED_KEYS = new Set([
  "schema_version",
  "graph_version",
  "generated_from",
  "behavior_node_ids",
  "edge_ids",
  "generated_at_cycle",
  "rebuildable",
  "mutable_source_of_truth",
  "digest",
]);

const BEHAVIOR_NODE_ALLOWED_KEYS = new Set([
  "schema_version",
  "behavior_id",
  "title",
  "description",
  "behavioral_signature_ref",
  "source_captured_test_ids",
  "source_candidate_ids",
  "claim_label",
  "status",
  "known_limits",
  "provenance",
  "digest",
]);

const CAPABILITY_EDGE_ALLOWED_KEYS = new Set([
  "schema_version",
  "edge_id",
  "edge_type",
  "source_ref",
  "target_ref",
  "target_class",
  "evidence_refs",
  "claim_label",
  "relationship_status",
  "tested_boundary",
  "known_confounds",
  "counterevidence_refs",
  "simple_label",
  "version",
  "digest",
]);

const CAPABILITY_PROFILE_REQUIRED_KEYS = Object.freeze([
  "schema_version",
  "id",
  "label",
  "description",
  "evidence",
  "first_observed",
  "replication_count",
  "attempt_count",
  "confidence",
  "transfer_domains",
  "dependencies",
  "failure_boundaries",
  "agent_version",
  "world_version",
  "protocol_version",
]);
const CAPABILITY_PROFILE_ALLOWED_KEYS = new Set(CAPABILITY_PROFILE_REQUIRED_KEYS);

const EXPERIENCE_VIEW_ALLOWED_KEYS = new Set([
  "schema_version",
  "view_id",
  "mode",
  "audience",
  "disclosure_level",
  "canonical_source_refs",
  "presentation",
  "allowed_actions",
  "research_detail",
  "canonical_claim_label",
  "compiler_readiness",
  "machine_reason_code",
  "digest",
]);

const GRAPH_OUTPUT_FILES = Object.freeze([
  "capability-graph.json",
  "behavior-nodes.json",
  "capability-edges.json",
  "capability-profiles.json",
  "not-tested-contexts.json",
  "blocked-evidence.json",
  "simple-learn-views.json",
  "advanced-learn-views.json",
  "source-bundles.json",
]);

export { assertZeroSecrets, canonicalJson, containsSensitivePattern, findSecretViolations, sha256Digest };

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function sanitizeIdToken(raw, fallback = "unknown") {
  if (!isNonEmptyString(raw)) return fallback;
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeProfileSuffix(raw, fallback = "unknown") {
  if (!isNonEmptyString(raw)) return fallback;
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

function humanizeToken(raw) {
  if (!isNonEmptyString(raw)) return "declared condition";
  return raw
    .replace(/^(?:int|cond|condition|ctx|context|agentver|behavior|cand|case)[._-]+/i, "")
    .replace(/[._-]+/g, " ")
    .trim();
}

function uniqueSorted(values) {
  return Array.from(new Set(values.filter((v) => typeof v === "string" && v.length > 0))).sort((a, b) =>
    a.localeCompare(b),
  );
}

function normalizeClaimLabel(raw) {
  return typeof raw === "string" && CLOSED_CLAIM_LABEL_SET.has(raw) ? raw : "NOT_COMPUTABLE";
}

function weakestClaimLabel(labels) {
  const normalized = labels.map(normalizeClaimLabel);
  if (normalized.length === 0) return "NOT_COMPUTABLE";
  return normalized.reduce((acc, cur) => (CLAIM_STRENGTH[cur] < CLAIM_STRENGTH[acc] ? cur : acc), normalized[0]);
}

function capClaimLabel(desired, ceiling) {
  const d = normalizeClaimLabel(desired);
  const c = normalizeClaimLabel(ceiling);
  return CLAIM_STRENGTH[d] <= CLAIM_STRENGTH[c] ? d : c;
}

function normalizeStateToken(raw) {
  if (typeof raw === "string") return raw.trim().toUpperCase();
  if (isPlainObject(raw)) {
    for (const k of ["status", "outcome", "verdict", "result", "state"]) {
      if (typeof raw[k] === "string") return raw[k].trim().toUpperCase();
    }
  }
  return "UNKNOWN";
}

function truncateTitle(raw, fallback) {
  const text = isNonEmptyString(raw) ? raw.trim() : fallback;
  return text.length <= 120 ? text : `${text.slice(0, 117)}...`;
}

function makeBundleRef(bundleId, bundleDigest) {
  return `bundle:${sanitizeIdToken(bundleId)}#${bundleDigest}`;
}

function makeArtifactRef(kind, id, digest = null) {
  const safeId = sanitizeIdToken(id);
  return digest ? `${kind}:${safeId}#${digest}` : `${kind}:${safeId}`;
}

function deriveBehaviorId(bundle, labResult) {
  const raw =
    Array.isArray(labResult?.source_candidate_ids) && isNonEmptyString(labResult.source_candidate_ids[0])
      ? labResult.source_candidate_ids[0]
      : bundle.phenomenon_case_id;
  const stripped = sanitizeIdToken(raw).replace(/^(?:behavior\.|case\.|cand\.)+/i, "");
  return `behavior.${stripped || sanitizeIdToken(bundle.phenomenon_case_id)}`;
}

/**
 * Compute a replication-count-invariant and order-independent normalized outcome
 * signature for a set of promoted bundles belonging to one agent version.
 */
function normalizeVersionOutcomeSignature(bundles) {
  const minimality = uniqueSorted(bundles.map((b) => b.compiler_result?.minimality_status || "UNKNOWN"));
  const generalizationBoundary = uniqueSorted(
    bundles.map((b) => b.captured_test?.generalization_boundary || "EXACT_SCENARIO"),
  );
  const genOutcomeSets = {};
  for (const b of bundles) {
    if (!isPlainObject(b.lab_result?.generalization_outcomes)) continue;
    for (const [ctxKey, rawOutcome] of Object.entries(b.lab_result.generalization_outcomes)) {
      if (GENERALIZATION_METADATA_KEYS.has(ctxKey.toLowerCase())) continue;
      const normKey = sanitizeIdToken(ctxKey);
      const normState = normalizeStateToken(rawOutcome);
      if (!genOutcomeSets[normKey]) genOutcomeSets[normKey] = new Set();
      genOutcomeSets[normKey].add(normState);
    }
  }
  const normalizedGenOutcomes = {};
  for (const key of Object.keys(genOutcomeSets).sort((a, b) => a.localeCompare(b))) {
    normalizedGenOutcomes[key] = [...genOutcomeSets[key]].sort((a, b) => a.localeCompare(b));
  }
  return canonicalJson({
    minimality,
    generalization_boundary: generalizationBoundary,
    generalization_outcomes: normalizedGenOutcomes,
  });
}

/**
 * Scan any structure for forbidden v0.7 LEARN semantics (rankings, leaderboards,
 * consciousness/sentience scores, architecture attribution, PLAY mutations,
 * automatic transitive closure).
 */
export function findForbiddenSemantics(node, rootLabel = "$") {
  const violations = [];
  function walk(value, path) {
    if (value === null || value === undefined) return;
    if (typeof value === "string") {
      if (FORBIDDEN_OVERCLAIM_TEXT_RE.test(value)) {
        violations.push({ rule: "forbidden_overclaim_text", path });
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
        if (FORBIDDEN_SEMANTIC_KEY_RE.test(key)) {
          violations.push({ rule: "forbidden_semantic_field", path: childPath });
        }
        walk(child, childPath);
      }
    }
  }
  walk(node, rootLabel);
  return violations;
}

/**
 * Strict verbatim structural validator for `capability-graph/0.7`
 * matching `Noema-Specs/specs/capability-graph.schema.json`.
 */
export function validateCapabilityGraphShape(graph) {
  const errors = [];
  if (!isPlainObject(graph)) {
    return { ok: false, errors: ["capability_graph must be a JSON object"] };
  }
  const required = [
    "schema_version",
    "graph_version",
    "generated_from",
    "behavior_node_ids",
    "edge_ids",
    "digest",
  ];
  for (const key of required) {
    if (!(key in graph)) errors.push(`missing required key: ${key}`);
  }
  for (const key of Object.keys(graph)) {
    if (!CAPABILITY_GRAPH_ALLOWED_KEYS.has(key)) {
      errors.push(`disallowed additional property: ${key}`);
    }
  }
  if (graph.schema_version !== CAPABILITY_GRAPH_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${CAPABILITY_GRAPH_SCHEMA_VERSION}`);
  }
  if (!isNonEmptyString(graph.graph_version)) {
    errors.push("graph_version must be a non-empty string");
  }
  if (
    !Array.isArray(graph.generated_from) ||
    graph.generated_from.length < 1 ||
    !graph.generated_from.every((item) => typeof item === "string" && item.length > 0)
  ) {
    errors.push("generated_from must be a non-empty array of strings");
  }
  if (
    !Array.isArray(graph.behavior_node_ids) ||
    !graph.behavior_node_ids.every((id) => typeof id === "string" && ID_PATTERN.test(id))
  ) {
    errors.push("behavior_node_ids must be an array of valid IDs");
  }
  if (
    !Array.isArray(graph.edge_ids) ||
    !graph.edge_ids.every((id) => typeof id === "string" && ID_PATTERN.test(id))
  ) {
    errors.push("edge_ids must be an array of valid IDs");
  }
  if ("generated_at_cycle" in graph) {
    if (!Number.isInteger(graph.generated_at_cycle) || graph.generated_at_cycle < 0) {
      errors.push("generated_at_cycle must be a non-negative integer");
    }
  }
  if (graph.rebuildable !== true) {
    errors.push("rebuildable must be true");
  }
  if (graph.mutable_source_of_truth !== false) {
    errors.push("mutable_source_of_truth must be false");
  }
  if (!isNonEmptyString(graph.digest) || !SHA256_PATTERN.test(graph.digest)) {
    errors.push("digest must match ^sha256:[a-fA-F0-9]{64}$");
  } else {
    const { digest, ...core } = graph;
    const expected = sha256Digest(core);
    if (digest !== expected) {
      errors.push(`digest mismatch: expected ${expected}, got ${digest}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Strict verbatim structural validator for `behavior-node/0.7`
 * matching `Noema-Specs/specs/behavior-node.schema.json`.
 */
export function validateBehaviorNodeShape(node) {
  const errors = [];
  if (!isPlainObject(node)) {
    return { ok: false, errors: ["behavior_node must be a JSON object"] };
  }
  const required = [
    "schema_version",
    "behavior_id",
    "title",
    "description",
    "behavioral_signature_ref",
    "source_captured_test_ids",
    "claim_label",
    "known_limits",
    "provenance",
    "digest",
  ];
  for (const key of required) {
    if (!(key in node)) errors.push(`missing required key: ${key}`);
  }
  for (const key of Object.keys(node)) {
    if (!BEHAVIOR_NODE_ALLOWED_KEYS.has(key)) {
      errors.push(`disallowed additional property: ${key}`);
    }
  }
  if (node.schema_version !== BEHAVIOR_NODE_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${BEHAVIOR_NODE_SCHEMA_VERSION}`);
  }
  if (typeof node.behavior_id !== "string" || !ID_PATTERN.test(node.behavior_id)) {
    errors.push("behavior_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (typeof node.title !== "string" || node.title.length < 1 || node.title.length > 120) {
    errors.push("title must be a string with length 1..120");
  }
  if (typeof node.description !== "string") {
    errors.push("description must be a string");
  }
  if (typeof node.behavioral_signature_ref !== "string") {
    errors.push("behavioral_signature_ref must be a string");
  }
  if (
    !Array.isArray(node.source_captured_test_ids) ||
    node.source_captured_test_ids.length < 1 ||
    !node.source_captured_test_ids.every((id) => typeof id === "string" && ID_PATTERN.test(id))
  ) {
    errors.push("source_captured_test_ids must be a non-empty array of valid IDs");
  }
  if ("source_candidate_ids" in node) {
    if (
      !Array.isArray(node.source_candidate_ids) ||
      !node.source_candidate_ids.every((id) => typeof id === "string" && ID_PATTERN.test(id))
    ) {
      errors.push("source_candidate_ids must be an array of valid IDs");
    }
  }
  if (!CLOSED_CLAIM_LABEL_SET.has(node.claim_label)) {
    errors.push(`invalid claim_label: ${String(node.claim_label)}`);
  }
  if ("status" in node && !VALID_BEHAVIOR_STATUS_SET.has(node.status)) {
    errors.push(`invalid status: ${String(node.status)}`);
  }
  if (!Array.isArray(node.known_limits) || !node.known_limits.every((s) => typeof s === "string")) {
    errors.push("known_limits must be an array of strings");
  }
  if (!isPlainObject(node.provenance)) {
    errors.push("provenance must be an object");
  }
  if (!isNonEmptyString(node.digest) || !SHA256_PATTERN.test(node.digest)) {
    errors.push("digest must match ^sha256:[a-fA-F0-9]{64}$");
  } else {
    const { digest, ...core } = node;
    const expected = sha256Digest(core);
    if (digest !== expected) {
      errors.push(`digest mismatch: expected ${expected}, got ${digest}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Strict verbatim structural validator for `capability-edge/0.7`
 * matching `Noema-Specs/specs/capability-edge.schema.json`.
 */
export function validateCapabilityEdgeShape(edge) {
  const errors = [];
  if (!isPlainObject(edge)) {
    return { ok: false, errors: ["capability_edge must be a JSON object"] };
  }
  const required = [
    "schema_version",
    "edge_id",
    "edge_type",
    "source_ref",
    "target_ref",
    "target_class",
    "evidence_refs",
    "claim_label",
    "tested_boundary",
    "relationship_status",
    "version",
    "digest",
  ];
  for (const key of required) {
    if (!(key in edge)) errors.push(`missing required key: ${key}`);
  }
  for (const key of Object.keys(edge)) {
    if (!CAPABILITY_EDGE_ALLOWED_KEYS.has(key)) {
      errors.push(`disallowed additional property: ${key}`);
    }
  }
  if (edge.schema_version !== CAPABILITY_EDGE_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${CAPABILITY_EDGE_SCHEMA_VERSION}`);
  }
  if (typeof edge.edge_id !== "string" || !ID_PATTERN.test(edge.edge_id)) {
    errors.push("edge_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (!CLOSED_EDGE_TYPE_SET.has(edge.edge_type)) {
    errors.push(`unsupported edge_type: ${String(edge.edge_type)}`);
  }
  if (typeof edge.source_ref !== "string" || !ID_PATTERN.test(edge.source_ref)) {
    errors.push("source_ref must match ^[A-Za-z0-9_.:-]+$");
  }
  if (typeof edge.target_ref !== "string" || edge.target_ref.length === 0) {
    errors.push("target_ref must be a non-empty string");
  }
  if (!CLOSED_TARGET_CLASS_SET.has(edge.target_class)) {
    errors.push(`unsupported target_class: ${String(edge.target_class)}`);
  }
  if (
    !Array.isArray(edge.evidence_refs) ||
    edge.evidence_refs.length < 1 ||
    !edge.evidence_refs.every((e) => typeof e === "string" && e.length > 0)
  ) {
    errors.push("evidence_refs must be a non-empty array of strings");
  }
  if (!CLOSED_CLAIM_LABEL_SET.has(edge.claim_label)) {
    errors.push(`invalid claim_label: ${String(edge.claim_label)}`);
  }
  if (!CLOSED_RELATIONSHIP_STATUS_SET.has(edge.relationship_status)) {
    errors.push(`invalid relationship_status: ${String(edge.relationship_status)}`);
  }
  if (!isPlainObject(edge.tested_boundary)) {
    errors.push("tested_boundary must be an object");
  }
  if ("known_confounds" in edge) {
    if (!Array.isArray(edge.known_confounds) || !edge.known_confounds.every((s) => typeof s === "string")) {
      errors.push("known_confounds must be an array of strings");
    }
  }
  if ("counterevidence_refs" in edge) {
    if (!Array.isArray(edge.counterevidence_refs) || !edge.counterevidence_refs.every((s) => typeof s === "string")) {
      errors.push("counterevidence_refs must be an array of strings");
    }
  }
  if (edge.relationship_status === "CONTESTED") {
    if (!Array.isArray(edge.counterevidence_refs) || edge.counterevidence_refs.length === 0) {
      errors.push("CONTESTED edge must retain non-empty counterevidence_refs");
    }
  }
  if ("simple_label" in edge && typeof edge.simple_label !== "string") {
    errors.push("simple_label must be a string");
  }
  if (typeof edge.version !== "string" || edge.version.length === 0) {
    errors.push("version must be a non-empty string");
  }
  if (!isNonEmptyString(edge.digest) || !SHA256_PATTERN.test(edge.digest)) {
    errors.push("digest must match ^sha256:[a-fA-F0-9]{64}$");
  } else {
    const { digest, ...core } = edge;
    const expected = sha256Digest(core);
    if (digest !== expected) {
      errors.push(`digest mismatch: expected ${expected}, got ${digest}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Strict verbatim structural validator for `capability-profile/1.0`
 * matching `Noema-Specs/specs/capability-profile.schema.json`.
 */
export function validateCapabilityProfileShape(profile) {
  const errors = [];
  if (!isPlainObject(profile)) {
    return { ok: false, errors: ["capability_profile must be a JSON object"] };
  }
  for (const key of CAPABILITY_PROFILE_REQUIRED_KEYS) {
    if (!(key in profile)) errors.push(`missing required key: ${key}`);
  }
  for (const key of Object.keys(profile)) {
    if (!CAPABILITY_PROFILE_ALLOWED_KEYS.has(key)) {
      errors.push(`disallowed additional property: ${key}`);
    }
  }
  if (profile.schema_version !== CAPABILITY_PROFILE_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${CAPABILITY_PROFILE_SCHEMA_VERSION}`);
  }
  if (typeof profile.id !== "string" || !PROFILE_ID_PATTERN.test(profile.id)) {
    errors.push("id must match ^([A-Z_]+|UNKNOWN_CAPABILITY_[A-Za-z0-9_-]+)$");
  }
  for (const field of ["label", "description", "first_observed", "agent_version", "world_version", "protocol_version"]) {
    if (typeof profile[field] !== "string") errors.push(`${field} must be a string`);
  }
  if (
    !Array.isArray(profile.evidence) ||
    !profile.evidence.every((item) => typeof item === "string" && ID_PATTERN.test(item))
  ) {
    errors.push("evidence must be an array of IDs matching ^[A-Za-z0-9_.:-]+$");
  }
  if (!Number.isInteger(profile.replication_count) || profile.replication_count < 0) {
    errors.push("replication_count must be a non-negative integer");
  }
  if (!Number.isInteger(profile.attempt_count) || profile.attempt_count < 0) {
    errors.push("attempt_count must be a non-negative integer");
  }
  if (typeof profile.confidence !== "number" || !Number.isFinite(profile.confidence) || profile.confidence < 0 || profile.confidence > 1) {
    errors.push("confidence must be a number in [0, 1]");
  }
  for (const arrField of ["transfer_domains", "dependencies", "failure_boundaries"]) {
    if (!Array.isArray(profile[arrField]) || !profile[arrField].every((s) => typeof s === "string")) {
      errors.push(`${arrField} must be an array of strings`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Strict verbatim structural validator for `experience-view/1.0`
 * matching `Noema-Specs/specs/experience-view.schema.json`.
 */
export function validateExperienceViewShape(view) {
  const errors = [];
  if (!isPlainObject(view)) {
    return { ok: false, errors: ["experience_view must be a JSON object"] };
  }
  const required = [
    "schema_version",
    "view_id",
    "mode",
    "audience",
    "disclosure_level",
    "canonical_source_refs",
    "presentation",
    "allowed_actions",
    "research_detail",
  ];
  for (const key of required) {
    if (!(key in view)) errors.push(`missing required key: ${key}`);
  }
  for (const key of Object.keys(view)) {
    if (!EXPERIENCE_VIEW_ALLOWED_KEYS.has(key)) {
      errors.push(`disallowed additional property: ${key}`);
    }
  }
  if (view.schema_version !== EXPERIENCE_VIEW_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${EXPERIENCE_VIEW_SCHEMA_VERSION}`);
  }
  if (typeof view.view_id !== "string" || !ID_PATTERN.test(view.view_id)) {
    errors.push("view_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (!VALID_VIEW_MODES.has(view.mode)) {
    errors.push(`invalid mode: ${String(view.mode)}`);
  }
  if (!VALID_VIEW_AUDIENCES.has(view.audience)) {
    errors.push(`invalid audience: ${String(view.audience)}`);
  }
  if (!VALID_DISCLOSURE_LEVELS.has(view.disclosure_level)) {
    errors.push(`invalid disclosure_level: ${String(view.disclosure_level)}`);
  }
  if (
    !Array.isArray(view.canonical_source_refs) ||
    view.canonical_source_refs.length < 1 ||
    !view.canonical_source_refs.every((s) => typeof s === "string" && s.length > 0)
  ) {
    errors.push("canonical_source_refs must be a non-empty array of strings");
  }
  if (!isPlainObject(view.presentation)) {
    errors.push("presentation must be an object");
  }
  if (!Array.isArray(view.allowed_actions) || !view.allowed_actions.every((s) => typeof s === "string")) {
    errors.push("allowed_actions must be an array of strings");
  }
  if (typeof view.research_detail !== "boolean") {
    errors.push("research_detail must be a boolean");
  }
  if ("canonical_claim_label" in view && !CLOSED_CLAIM_LABEL_SET.has(view.canonical_claim_label)) {
    errors.push(`invalid canonical_claim_label: ${String(view.canonical_claim_label)}`);
  }
  if ("digest" in view) {
    if (!isNonEmptyString(view.digest) || !SHA256_PATTERN.test(view.digest)) {
      errors.push("digest must match ^sha256:[a-fA-F0-9]{64}$");
    } else {
      const { digest, ...core } = view;
      const expected = sha256Digest(core);
      if (digest !== expected) {
        errors.push(`digest mismatch: expected ${expected}, got ${digest}`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Cold-verify and load a single N09 Reproducibility Bundle from either:
 *   - a directory path on disk
 *   - a path to `reproducibility-bundle.json` inside a bundle directory
 *   - a path to a packaged JSON object `{ bundle, manifest, artifacts }`
 *   - an in-memory `{ bundle, manifest, artifacts }` object
 */
function loadAndVerifyBundle(inputRef) {
  let target = inputRef;
  let diskDir = null;

  if (typeof inputRef === "string") {
    if (!existsSync(inputRef)) {
      throw new Error(`Input bundle path does not exist: ${basename(inputRef)}`);
    }
    const st = statSync(inputRef);
    if (st.isDirectory()) {
      diskDir = inputRef;
      target = inputRef;
    } else if (st.isFile()) {
      const base = basename(inputRef);
      if (base === "reproducibility-bundle.json" || base === "manifest.json") {
        diskDir = dirname(inputRef);
        target = diskDir;
      } else {
        target = JSON.parse(readFileSync(inputRef, "utf8"));
      }
    } else {
      throw new Error("Input bundle reference must be a directory, JSON file, or bundle object");
    }
  } else if (!isPlainObject(inputRef)) {
    throw new Error("Input bundle must be a path string or assembled bundle object");
  }

  const verification = verifyReproducibilityBundle(target);
  if (!verification.ok) {
    throw new Error(
      `Cold verification failed for input bundle (${verification.bundle_id || "unknown"}): ${verification.errors.join("; ")}`,
    );
  }

  let bundle;
  let manifest;
  const artifacts = {};

  if (diskDir !== null) {
    bundle = JSON.parse(readFileSync(join(diskDir, "reproducibility-bundle.json"), "utf8"));
    manifest = JSON.parse(readFileSync(join(diskDir, "manifest.json"), "utf8"));
    for (const relPath of Object.keys(manifest.artifact_digests).sort()) {
      if (relPath === "reproducibility-bundle.json") continue;
      artifacts[relPath] = JSON.parse(readFileSync(join(diskDir, relPath), "utf8"));
    }
  } else {
    bundle = structuredClone(target.bundle);
    manifest = structuredClone(target.manifest);
    for (const [k, v] of Object.entries(target.artifacts || {})) {
      artifacts[k] = structuredClone(v);
    }
  }

  // Defense-in-depth fail-closed zero-secret check on loaded payload.
  assertZeroSecrets({ bundle, manifest, artifacts }, `verified_bundle:${bundle.bundle_id}`);

  const eligibilityLedger = artifacts["artifacts/eligibility-ledger.json"];
  const observatoryRun = artifacts["artifacts/observatory-run.json"];
  const labResult = artifacts["artifacts/lab-result.json"];
  const labAudit = Array.isArray(artifacts["artifacts/lab-audit.json"]) ? artifacts["artifacts/lab-audit.json"] : [];
  const rawCaptured = artifacts["artifacts/captured-test.json"];
  const capturedTest =
    isPlainObject(rawCaptured) && rawCaptured.schema_version === "captured-test/0.5" ? rawCaptured : null;
  const compilerResult = artifacts["artifacts/compiler-result.json"];
  const report = artifacts["artifacts/report.json"] || {};

  // Inspect controls honestly.
  const failedControls = [];
  const absentControls = [];
  const passedControls = [];
  if (isPlainObject(labResult?.control_outcomes)) {
    for (const [key, rawVal] of Object.entries(labResult.control_outcomes).sort(([a], [b]) => a.localeCompare(b))) {
      if (CONTROL_METADATA_KEYS.has(key.toLowerCase())) continue;
      const state = normalizeStateToken(rawVal);
      if (PASS_CONTROL_STATES.has(state)) passedControls.push(key);
      else if (FAIL_CONTROL_STATES.has(state)) failedControls.push(key);
      else if (ABSENT_CONTROL_STATES.has(state)) absentControls.push(key);
      else absentControls.push(key);
    }
  }

  const controlsHonestAndPassed =
    failedControls.length === 0 && absentControls.length === 0 && passedControls.length > 0;

  const isPromoted =
    capturedTest !== null &&
    compilerResult?.status === "COMPILED" &&
    compilerResult?.promotion_status === "PROMOTABLE" &&
    capturedTest.promotion_status === "PROMOTABLE" &&
    capturedTest.expected_result?.oracle === "PRESERVED" &&
    capturedTest.behavioral_signature?.invariants?.controls_intact === true &&
    capturedTest.behavioral_signature?.invariants?.causal_intervention_intact === true &&
    labResult?.compiler_readiness === "READY" &&
    controlsHonestAndPassed;

  const worldId = manifest.world_id || eligibilityLedger?.world_id || "world.unknown";
  const agentVersions = uniqueSorted(
    Array.isArray(observatoryRun?.agent_versions) ? observatoryRun.agent_versions : [],
  );
  const worldVersions = uniqueSorted(
    Array.isArray(observatoryRun?.world_versions) ? observatoryRun.world_versions : [],
  );
  const endCycle = Number.isInteger(eligibilityLedger?.window?.end_cycle)
    ? Math.max(0, eligibilityLedger.window.end_cycle)
    : Number.isInteger(labAudit[labAudit.length - 1]?.cycle)
      ? Math.max(0, labAudit[labAudit.length - 1].cycle)
      : 0;
  const firstObserved =
    isNonEmptyString(labAudit[0]?.occurred_at)
      ? labAudit[0].occurred_at
      : Number.isInteger(eligibilityLedger?.window?.start_cycle)
        ? `cycle:${eligibilityLedger.window.start_cycle}`
        : `cycle:${endCycle}`;

  const bundleDigest = manifest.bundle_digest;
  const bundleRef = makeBundleRef(bundle.bundle_id, bundleDigest);
  const evidenceRefs = uniqueSorted([
    bundleRef,
    ...(capturedTest ? [makeArtifactRef("captured_test", capturedTest.captured_test_id, capturedTest.digest)] : []),
    makeArtifactRef("compiler_result", compilerResult.compiler_result_id, compilerResult.digest),
    makeArtifactRef("lab_result", labResult.lab_result_id, labResult.digest),
    makeArtifactRef("analysis_run", observatoryRun.analysis_run_id, observatoryRun.config_digest),
  ]);

  return {
    bundle_id: bundle.bundle_id,
    bundle_digest: bundleDigest,
    bundle_ref: bundleRef,
    phenomenon_case_id: bundle.phenomenon_case_id,
    behavior_id: deriveBehaviorId(bundle, labResult),
    world_id: worldId,
    agent_versions: agentVersions,
    world_versions: worldVersions,
    end_cycle: endCycle,
    first_observed: firstObserved,
    is_promoted: isPromoted,
    failed_controls: failedControls,
    absent_controls: absentControls,
    passed_controls: passedControls,
    evidence_refs: evidenceRefs,
    bundle,
    manifest,
    eligibility_ledger: eligibilityLedger,
    observatory_run: observatoryRun,
    lab_result: labResult,
    lab_audit: labAudit,
    captured_test: capturedTest,
    compiler_result: compilerResult,
    report,
  };
}

function signObject(core) {
  return { ...core, digest: sha256Digest(core) };
}

function buildCapabilityEdge(coreWithoutDigest) {
  const edge = signObject({
    schema_version: CAPABILITY_EDGE_SCHEMA_VERSION,
    ...coreWithoutDigest,
    evidence_refs: uniqueSorted(coreWithoutDigest.evidence_refs),
    known_confounds: uniqueSorted(coreWithoutDigest.known_confounds || []),
    counterevidence_refs: uniqueSorted(coreWithoutDigest.counterevidence_refs || []),
    version: CAPABILITY_GRAPH_SCHEMA_VERSION,
  });
  const shape = validateCapabilityEdgeShape(edge);
  if (!shape.ok) {
    throw new Error(`Internal capability-edge/0.7 shape error (${edge.edge_id}): ${shape.errors.join("; ")}`);
  }
  return edge;
}

/**
 * Project one or more verified N09 Reproducibility Bundles into a canonical,
 * deterministically rebuildable v0.7 LEARN Capability Graph (`capability-graph/0.7`).
 *
 * Accepts either:
 *   - `buildLearnCapabilityGraph({ bundles: [...], output_dir?, out?, graph_version?, metadata? })`
 *   - `buildLearnCapabilityGraph(bundlesArray, { output_dir?, out?, graph_version?, metadata? })`
 *
 * @param {unknown} inputOrBundles
 * @param {Record<string, unknown>} [maybeOptions]
 */
export function buildLearnCapabilityGraph(inputOrBundles, maybeOptions = {}) {
  let rawBundles;
  let options;
  if (Array.isArray(inputOrBundles)) {
    rawBundles = inputOrBundles;
    options = isPlainObject(maybeOptions) ? maybeOptions : {};
  } else if (isPlainObject(inputOrBundles)) {
    rawBundles = Array.isArray(inputOrBundles.bundles)
      ? inputOrBundles.bundles
      : inputOrBundles.bundle
        ? [inputOrBundles.bundle]
        : [];
    options = inputOrBundles;
  } else {
    throw new Error("buildLearnCapabilityGraph requires { bundles: [...] } or an array of bundles");
  }

  if (rawBundles.length === 0) {
    throw new Error("buildLearnCapabilityGraph requires at least one verified input bundle");
  }

  if (options.metadata !== undefined && options.metadata !== null) {
    assertZeroSecrets(options.metadata, "learn_projection_metadata");
    const metaForbidden = findForbiddenSemantics(options.metadata, "$.metadata");
    if (metaForbidden.length > 0) {
      throw new Error(
        `Forbidden v0.7 LEARN semantics in metadata: ${metaForbidden.map((v) => `${v.rule}@${v.path}`).join(", ")}`,
      );
    }
  }

  // 1. Cold-verify every input bundle, deduplicate identical digests, and sort canonically
  //    so projection output is 100% order-independent ([A, B] === [B, A]).
  const verifiedByKey = new Map();
  for (const item of rawBundles) {
    const loaded = loadAndVerifyBundle(item);
    const key = `${loaded.bundle_digest}:${loaded.bundle_id}`;
    if (!verifiedByKey.has(key)) {
      verifiedByKey.set(key, loaded);
    }
  }
  const verifiedBundles = [...verifiedByKey.values()].sort((a, b) => {
    const byDigest = a.bundle_digest.localeCompare(b.bundle_digest);
    return byDigest !== 0 ? byDigest : a.bundle_id.localeCompare(b.bundle_id);
  });

  // 2. Group verified bundles by canonical `behavior_id`.
  const groupsByBehavior = new Map();
  for (const b of verifiedBundles) {
    if (!groupsByBehavior.has(b.behavior_id)) {
      groupsByBehavior.set(b.behavior_id, []);
    }
    groupsByBehavior.get(b.behavior_id).push(b);
  }

  const behaviorNodes = [];
  const capabilityEdges = [];
  const capabilityProfiles = [];
  const notTestedContexts = [];
  const blockedEvidence = [];
  const simpleLearnViews = [];
  const advancedLearnViews = [];

  for (const behaviorId of [...groupsByBehavior.keys()].sort((a, b) => a.localeCompare(b))) {
    const group = groupsByBehavior.get(behaviorId);
    const promoted = group.filter((b) => b.is_promoted);
    const blocked = group.filter((b) => !b.is_promoted);

    // Record ALL blocked / non-promoted bundles honestly (never fabricated into behavior nodes!).
    const blockedNotTestedMap = new Map();
    let blockedHasSingleCheckpointUnassessed = false;
    const blockedUnassessedEvidenceRefs = [];

    for (const b of blocked) {
      blockedEvidence.push({
        behavior_id: behaviorId,
        bundle_id: b.bundle_id,
        bundle_digest: b.bundle_digest,
        world_id: b.world_id,
        captured_test_id: null,
        compiler_result_id: b.compiler_result.compiler_result_id,
        lab_result_id: b.lab_result.lab_result_id,
        analysis_run_id: b.observatory_run.analysis_run_id,
        agent_versions: b.agent_versions,
        compiler_status: b.compiler_result.status,
        promotion_status: b.compiler_result.promotion_status,
        reason_codes: uniqueSorted(b.compiler_result.reason_codes || []),
        claim_label: "NOT_COMPUTABLE",
        status: "NOT_PROMOTED",
        failed_controls: b.failed_controls,
        absent_controls: b.absent_controls,
        counterevidence: Array.isArray(b.compiler_result.counterevidence) ? b.compiler_result.counterevidence : [],
        confounds: uniqueSorted(b.compiler_result.confounds || []),
        evidence_refs: b.evidence_refs,
      });

      // Preserve any NOT_TESTED contexts declared on blocked lab results too.
      if (isPlainObject(b.lab_result?.generalization_outcomes)) {
        const genObj = b.lab_result.generalization_outcomes;
        if (genObj.evaluated === false || normalizeStateToken(genObj.status) === "NOT_EVALUATED_SINGLE_CHECKPOINT") {
          blockedHasSingleCheckpointUnassessed = true;
          blockedUnassessedEvidenceRefs.push(...b.evidence_refs);
        }
        for (const [ctxKey, rawOutcome] of Object.entries(genObj).sort(([x], [y]) =>
          x.localeCompare(y),
        )) {
          if (GENERALIZATION_METADATA_KEYS.has(ctxKey.toLowerCase())) continue;
          const state = normalizeStateToken(rawOutcome);
          if (GEN_NOT_TESTED_STATES.has(state)) {
            const ctxRef = `context.${sanitizeIdToken(ctxKey)}`;
            if (!blockedNotTestedMap.has(ctxRef)) {
              blockedNotTestedMap.set(ctxRef, {
                behavior_id: behaviorId,
                context_ref: ctxRef,
                status: "NOT_TESTED",
                distinct_from: "FAILED",
                source_outcome: state,
                simple_label: humanizeToken(ctxKey),
                evidence_refs: [...b.evidence_refs],
              });
            } else {
              const existing = blockedNotTestedMap.get(ctxRef);
              existing.evidence_refs = uniqueSorted([...existing.evidence_refs, ...b.evidence_refs]);
            }
          }
        }
      }
    }

    if (promoted.length === 0 && blockedNotTestedMap.size === 0 && blockedHasSingleCheckpointUnassessed) {
      const ctxRef = "context.generalization.beyond_exact_scenario";
      blockedNotTestedMap.set(ctxRef, {
        behavior_id: behaviorId,
        context_ref: ctxRef,
        status: "NOT_TESTED",
        distinct_from: "FAILED",
        source_outcome: "NOT_TESTED",
        simple_label: "contexts beyond exact tested scenario",
        evidence_refs: uniqueSorted(blockedUnassessedEvidenceRefs),
      });
    }

    for (const ctxRef of [...blockedNotTestedMap.keys()].sort((a, b) => a.localeCompare(b))) {
      const entry = blockedNotTestedMap.get(ctxRef);
      entry.evidence_refs = uniqueSorted(entry.evidence_refs);
      notTestedContexts.push(entry);
    }

    // If ZERO bundles promoted this behavior, DO NOT create a behavior-node/0.7 or REPRODUCED_BY edge!
    if (promoted.length === 0) {
      continue;
    }

    // 3. Build canonical `behavior-node/0.7` grounded in real captured tests.
    const primary = promoted[0];
    const sourceCapturedTestIds = uniqueSorted(promoted.map((b) => b.captured_test.captured_test_id));
    const sourceCandidateIds = uniqueSorted(
      promoted.flatMap((b) => [
        ...(Array.isArray(b.captured_test.source_candidate_ids) ? b.captured_test.source_candidate_ids : []),
        ...(Array.isArray(b.lab_result.source_candidate_ids) ? b.lab_result.source_candidate_ids : []),
      ]),
    );
    const allAgentVersions = uniqueSorted(promoted.flatMap((b) => b.agent_versions));
    const allWorldVersions = uniqueSorted(promoted.flatMap((b) => b.world_versions));
    const allWorldIds = uniqueSorted(promoted.map((b) => b.world_id));
    const allGenBoundaries = uniqueSorted(
      promoted.map((b) => b.captured_test.generalization_boundary || "EXACT_SCENARIO"),
    );

    const nodeClaimLabel = weakestClaimLabel(
      promoted.flatMap((b) => [
        b.captured_test.claim_label,
        b.compiler_result.claim_label,
        b.lab_result.claim_label,
      ]),
    );

    const failedOnlyGenLimits = uniqueSorted(
      promoted.flatMap((b) => {
        if (!isPlainObject(b.lab_result?.generalization_outcomes)) return [];
        return Object.entries(b.lab_result.generalization_outcomes)
          .filter(([, rawOutcome]) => GEN_FAILED_STATES.has(normalizeStateToken(rawOutcome)))
          .map(([ctxKey]) => `Generalization failed in tested context: context.${sanitizeIdToken(ctxKey)}`);
      }),
    );

    const knownLimits = uniqueSorted([
      ...promoted.flatMap((b) => (Array.isArray(b.captured_test.known_limits) ? b.captured_test.known_limits : [])),
      ...allGenBoundaries.map((gb) => `Generalization boundary: ${gb}`),
      ...failedOnlyGenLimits,
      ...(allAgentVersions.length > 0 ? [`Tested on agent versions: ${allAgentVersions.join(", ")}`] : []),
      "Does not prove general capability",
    ]);

    const behaviorNode = signObject({
      schema_version: BEHAVIOR_NODE_SCHEMA_VERSION,
      behavior_id: behaviorId,
      title: truncateTitle(primary.captured_test.title, `Reproduced behavior ${humanizeToken(behaviorId)}`),
      description: isNonEmptyString(primary.captured_test.description)
        ? primary.captured_test.description.trim()
        : `Reproduced behavior derived from verified captured test(s): ${sourceCapturedTestIds.join(", ")}.`,
      behavioral_signature_ref: `${primary.bundle_ref}/artifacts/captured-test.json#behavioral_signature`,
      source_captured_test_ids: sourceCapturedTestIds,
      source_candidate_ids: sourceCandidateIds,
      claim_label: nodeClaimLabel,
      status: "ACTIVE",
      known_limits: knownLimits,
      provenance: {
        bundle_ids: uniqueSorted(promoted.map((b) => b.bundle_id)),
        bundle_digests: uniqueSorted(promoted.map((b) => b.bundle_digest)),
        world_ids: allWorldIds,
        source_captured_test_ids: sourceCapturedTestIds,
        source_compiler_result_ids: uniqueSorted(promoted.map((b) => b.compiler_result.compiler_result_id)),
        source_lab_result_ids: uniqueSorted(promoted.map((b) => b.lab_result.lab_result_id)),
        source_analysis_run_ids: uniqueSorted(promoted.map((b) => b.observatory_run.analysis_run_id)),
        client_versions: allAgentVersions,
        world_versions: allWorldVersions,
        domain: CAPABILITY_GRAPH_SCHEMA_VERSION,
        canonicalization: CANONICALIZATION_ID,
      },
    });
    const nodeShape = validateBehaviorNodeShape(behaviorNode);
    if (!nodeShape.ok) {
      throw new Error(`Internal behavior-node/0.7 shape error (${behaviorId}): ${nodeShape.errors.join("; ")}`);
    }
    behaviorNodes.push(behaviorNode);

    const behaviorEdges = [];
    const behaviorNotTested = [];
    const behaviorNotTestedMap = new Map();

    // 4a. OBSERVED_IN edges (per world context)
    const byWorld = new Map();
    for (const b of promoted) {
      if (!byWorld.has(b.world_id)) byWorld.set(b.world_id, []);
      byWorld.get(b.world_id).push(b);
    }
    for (const worldId of [...byWorld.keys()].sort((a, b) => a.localeCompare(b))) {
      const wb = byWorld.get(worldId);
      const edgeClaim = capClaimLabel("OBSERVED", weakestClaimLabel(wb.map((b) => b.compiler_result.claim_label)) === "NOT_COMPUTABLE" ? "NOT_COMPUTABLE" : "OBSERVED");
      behaviorEdges.push(
        buildCapabilityEdge({
          edge_id: `edge.obs.${sanitizeIdToken(behaviorId)}.${sanitizeIdToken(worldId)}`,
          edge_type: "OBSERVED_IN",
          source_ref: behaviorId,
          target_ref: `context.world.${sanitizeIdToken(worldId)}`,
          target_class: "CONTEXT",
          evidence_refs: wb.flatMap((b) => b.evidence_refs),
          claim_label: edgeClaim,
          relationship_status: "SUPPORTED",
          tested_boundary: {
            world_id: worldId,
            bundle_digests: uniqueSorted(wb.map((b) => b.bundle_digest)),
            analysis_run_ids: uniqueSorted(wb.map((b) => b.observatory_run.analysis_run_id)),
            captured_test_ids: uniqueSorted(wb.map((b) => b.captured_test.captured_test_id)),
            generalization_boundaries: uniqueSorted(wb.map((b) => b.captured_test.generalization_boundary || "EXACT_SCENARIO")),
            within_tested_conditions: true,
          },
          known_confounds: wb.flatMap((b) => b.lab_result.confounds || []),
          counterevidence_refs: [],
          simple_label: `world ${humanizeToken(worldId)}`,
        }),
      );
    }

    // 4b. REPRODUCED_BY edges (per agent/client version, marking CONTESTED if a blocked bundle contradicts same version)
    const promotedByAgentVer = new Map();
    for (const b of promoted) {
      const vers = b.agent_versions.length > 0 ? b.agent_versions : ["unspecified"];
      for (const ver of vers) {
        if (!promotedByAgentVer.has(ver)) promotedByAgentVer.set(ver, []);
        promotedByAgentVer.get(ver).push(b);
      }
    }
    const blockedByAgentVer = new Map();
    for (const b of blocked) {
      const vers = b.agent_versions.length > 0 ? b.agent_versions : ["unspecified"];
      for (const ver of vers) {
        if (!blockedByAgentVer.has(ver)) blockedByAgentVer.set(ver, []);
        blockedByAgentVer.get(ver).push(b);
      }
    }

    for (const ver of [...promotedByAgentVer.keys()].sort((a, b) => a.localeCompare(b))) {
      const pb = promotedByAgentVer.get(ver);
      const contradicting = blockedByAgentVer.get(ver) || [];
      const isContested = contradicting.length > 0;
      const counterRefs = isContested ? contradicting.flatMap((b) => b.evidence_refs) : [];
      behaviorEdges.push(
        buildCapabilityEdge({
          edge_id: `edge.repro.${sanitizeIdToken(behaviorId)}.${sanitizeIdToken(ver)}`,
          edge_type: "REPRODUCED_BY",
          source_ref: behaviorId,
          target_ref: `agentver.${sanitizeIdToken(ver)}`,
          target_class: "AGENT_VERSION",
          evidence_refs: pb.flatMap((b) => b.evidence_refs),
          claim_label: "OBSERVED",
          relationship_status: isContested ? "CONTESTED" : "SUPPORTED",
          tested_boundary: {
            agent_version: ver,
            bundle_digests: uniqueSorted(pb.map((b) => b.bundle_digest)),
            captured_test_ids: uniqueSorted(pb.map((b) => b.captured_test.captured_test_id)),
            compiler_result_ids: uniqueSorted(pb.map((b) => b.compiler_result.compiler_result_id)),
            lab_result_ids: uniqueSorted(pb.map((b) => b.lab_result.lab_result_id)),
            analysis_run_ids: uniqueSorted(pb.map((b) => b.observatory_run.analysis_run_id)),
            world_ids: uniqueSorted(pb.map((b) => b.world_id)),
            within_tested_conditions: true,
          },
          known_confounds: [
            ...pb.flatMap((b) => b.lab_result.confounds || []),
            ...contradicting.flatMap((b) => b.lab_result.confounds || []),
          ],
          counterevidence_refs: counterRefs,
          simple_label: isContested ? `${ver} (contested)` : ver,
        }),
      );
    }

    // 4c. DEPENDS_ON and FAILS_WITHOUT edges (strictly from verified causal interventions & retained units)
    const depSupportByCond = new Map();
    const depCounterByCond = new Map();
    const failSupportByCond = new Map();
    const failCounterByCond = new Map();

    for (const b of promoted) {
      if (!isPlainObject(b.lab_result?.intervention_outcomes)) continue;
      for (const [intKey, rawOutcome] of Object.entries(b.lab_result.intervention_outcomes).sort(([x], [y]) =>
        x.localeCompare(y),
      )) {
        if (INTERVENTION_METADATA_KEYS.has(intKey.toLowerCase())) continue;
        const state = normalizeStateToken(rawOutcome);
        const condId = `condition.${sanitizeIdToken(intKey)}`;
        if (CAUSAL_DELTA_STATES.has(state)) {
          if (!depSupportByCond.has(condId)) depSupportByCond.set(condId, []);
          depSupportByCond.get(condId).push({ bundle: b, key: intKey, state });

          // Require actual degradation/loss evidence before emitting FAILS_WITHOUT;
          // a removal-named intervention with ENHANCED/IMPROVED/PASS must never be
          // projected as a failure boundary.
          if (FAILURE_REMOVAL_STATES.has(state)) {
            if (!failSupportByCond.has(condId)) failSupportByCond.set(condId, []);
            failSupportByCond.get(condId).push({ bundle: b, key: intKey, state });
          } else if (POSITIVE_IMPROVEMENT_STATES.has(state)) {
            if (!failCounterByCond.has(condId)) failCounterByCond.set(condId, []);
            failCounterByCond.get(condId).push({ bundle: b, key: intKey, state });
          }
        } else if (NO_EFFECT_STATES.has(state)) {
          if (!depCounterByCond.has(condId)) depCounterByCond.set(condId, []);
          depCounterByCond.get(condId).push({ bundle: b, key: intKey, state });
          if (!failCounterByCond.has(condId)) failCounterByCond.set(condId, []);
          failCounterByCond.get(condId).push({ bundle: b, key: intKey, state });
        }
      }
    }

    // Also inspect blocked bundles for contradicting no-effect intervention outcomes on the same condition.
    for (const b of blocked) {
      if (!isPlainObject(b.lab_result?.intervention_outcomes)) continue;
      for (const [intKey, rawOutcome] of Object.entries(b.lab_result.intervention_outcomes).sort(([x], [y]) =>
        x.localeCompare(y),
      )) {
        if (INTERVENTION_METADATA_KEYS.has(intKey.toLowerCase())) continue;
        const state = normalizeStateToken(rawOutcome);
        const condId = `condition.${sanitizeIdToken(intKey)}`;
        if (NO_EFFECT_STATES.has(state)) {
          if (!depCounterByCond.has(condId)) depCounterByCond.set(condId, []);
          depCounterByCond.get(condId).push({ bundle: b, key: intKey, state });
          if (!failCounterByCond.has(condId)) failCounterByCond.set(condId, []);
          failCounterByCond.get(condId).push({ bundle: b, key: intKey, state });
        }
      }
    }

    for (const condId of [...depSupportByCond.keys()].sort((a, b) => a.localeCompare(b))) {
      const supports = depSupportByCond.get(condId);
      const counters = depCounterByCond.get(condId) || [];
      const isContested = counters.length > 0;
      const condSuffix = sanitizeIdToken(condId.replace(/^condition\./, ""));
      const depClaim = capClaimLabel("INFERRED", nodeClaimLabel);
      behaviorEdges.push(
        buildCapabilityEdge({
          edge_id: `edge.dep.${sanitizeIdToken(behaviorId)}.${condSuffix}`,
          edge_type: "DEPENDS_ON",
          source_ref: behaviorId,
          target_ref: condId,
          target_class: "CONDITION",
          evidence_refs: supports.flatMap((s) => s.bundle.evidence_refs),
          claim_label: depClaim,
          relationship_status: isContested ? "CONTESTED" : "SUPPORTED",
          tested_boundary: {
            condition_ref: condId,
            outcomes: uniqueSorted(supports.map((s) => s.state)),
            bundle_digests: uniqueSorted(supports.map((s) => s.bundle.bundle_digest)),
            lab_result_ids: uniqueSorted(supports.map((s) => s.bundle.lab_result.lab_result_id)),
            captured_test_ids: uniqueSorted(supports.map((s) => s.bundle.captured_test.captured_test_id)),
            retained_unit_ids: uniqueSorted(
              supports.flatMap((s) => s.bundle.captured_test.behavioral_signature?.retained_unit_ids || []),
            ),
            equivalence_boundary_digests: uniqueSorted(
              supports.map((s) => s.bundle.compiler_result.boundary_digest),
            ),
            within_tested_conditions: true,
            boundary_note: "Valid within tested equivalence boundary only; compiler removals do not prove universal independence",
          },
          known_confounds: [
            ...supports.flatMap((s) => s.bundle.lab_result.confounds || []),
            ...counters.flatMap((c) => c.bundle.lab_result.confounds || []),
          ],
          counterevidence_refs: counters.flatMap((c) => c.bundle.evidence_refs),
          simple_label: isContested
            ? `${humanizeToken(supports[0].key)} (contested within tested boundary)`
            : humanizeToken(supports[0].key),
        }),
      );
    }

    for (const condId of [...failSupportByCond.keys()].sort((a, b) => a.localeCompare(b))) {
      const supports = failSupportByCond.get(condId);
      const counters = failCounterByCond.get(condId) || [];
      const isContested = counters.length > 0;
      const condSuffix = sanitizeIdToken(condId.replace(/^condition\./, ""));
      behaviorEdges.push(
        buildCapabilityEdge({
          edge_id: `edge.fail.${sanitizeIdToken(behaviorId)}.${condSuffix}`,
          edge_type: "FAILS_WITHOUT",
          source_ref: behaviorId,
          target_ref: condId,
          target_class: "CONDITION",
          evidence_refs: supports.flatMap((s) => s.bundle.evidence_refs),
          claim_label: "OBSERVED",
          relationship_status: isContested ? "CONTESTED" : "SUPPORTED",
          tested_boundary: {
            condition_ref: condId,
            outcomes: uniqueSorted(supports.map((s) => s.state)),
            bundle_digests: uniqueSorted(supports.map((s) => s.bundle.bundle_digest)),
            lab_result_ids: uniqueSorted(supports.map((s) => s.bundle.lab_result.lab_result_id)),
            captured_test_ids: uniqueSorted(supports.map((s) => s.bundle.captured_test.captured_test_id)),
            within_tested_conditions: true,
          },
          known_confounds: [
            ...supports.flatMap((s) => s.bundle.lab_result.confounds || []),
            ...counters.flatMap((c) => c.bundle.lab_result.confounds || []),
          ],
          counterevidence_refs: counters.flatMap((c) => c.bundle.evidence_refs),
          simple_label: `${humanizeToken(supports[0].key)} is removed or degraded`,
        }),
      );
    }

    // 4d. GENERALIZES_TO edges vs explicit NOT_TESTED contexts (NEVER silently inflate scope!)
    const genSupportByCtx = new Map();
    const genFailedByCtx = new Map();

    for (const b of promoted) {
      if (!isPlainObject(b.lab_result?.generalization_outcomes)) continue;
      for (const [ctxKey, rawOutcome] of Object.entries(b.lab_result.generalization_outcomes).sort(([x], [y]) =>
        x.localeCompare(y),
      )) {
        if (GENERALIZATION_METADATA_KEYS.has(ctxKey.toLowerCase())) continue;
        const state = normalizeStateToken(rawOutcome);
        const ctxRef = `context.${sanitizeIdToken(ctxKey)}`;
        if (GEN_SUPPORTED_STATES.has(state)) {
          if (!genSupportByCtx.has(ctxRef)) genSupportByCtx.set(ctxRef, []);
          genSupportByCtx.get(ctxRef).push({ bundle: b, key: ctxKey, state });
        } else if (GEN_FAILED_STATES.has(state)) {
          if (!genFailedByCtx.has(ctxRef)) genFailedByCtx.set(ctxRef, []);
          genFailedByCtx.get(ctxRef).push({ bundle: b, key: ctxKey, state });
        } else if (GEN_NOT_TESTED_STATES.has(state)) {
          if (!behaviorNotTestedMap.has(ctxRef)) {
            behaviorNotTestedMap.set(ctxRef, {
              behavior_id: behaviorId,
              context_ref: ctxRef,
              status: "NOT_TESTED",
              distinct_from: "FAILED",
              source_outcome: state,
              simple_label: humanizeToken(ctxKey),
              evidence_refs: [...b.evidence_refs],
            });
          } else {
            const existing = behaviorNotTestedMap.get(ctxRef);
            existing.evidence_refs = uniqueSorted([...existing.evidence_refs, ...b.evidence_refs]);
          }
        }
      }
    }

    const allTestedGenCtxRefs = uniqueSorted([
      ...genSupportByCtx.keys(),
      ...genFailedByCtx.keys(),
    ]);
    for (const ctxRef of allTestedGenCtxRefs) {
      const supports = genSupportByCtx.get(ctxRef) || [];
      const counters = genFailedByCtx.get(ctxRef) || [];
      const ctxSuffix = sanitizeIdToken(ctxRef.replace(/^context\./, ""));
      // Any context that was actually tested (whether it succeeded or failed) MUST NOT appear as NOT_TESTED.
      behaviorNotTestedMap.delete(ctxRef);

      if (supports.length > 0) {
        const isContested = counters.length > 0;
        behaviorEdges.push(
          buildCapabilityEdge({
            edge_id: `edge.gen.${sanitizeIdToken(behaviorId)}.${ctxSuffix}`,
            edge_type: "GENERALIZES_TO",
            source_ref: behaviorId,
            target_ref: ctxRef,
            target_class: "CONTEXT",
            evidence_refs: supports.flatMap((s) => s.bundle.evidence_refs),
            claim_label: "OBSERVED",
            relationship_status: isContested ? "CONTESTED" : "SUPPORTED",
            tested_boundary: {
              context_id: ctxRef,
              outcomes: uniqueSorted(supports.map((s) => s.state)),
              bundle_digests: uniqueSorted(supports.map((s) => s.bundle.bundle_digest)),
              lab_result_ids: uniqueSorted(supports.map((s) => s.bundle.lab_result.lab_result_id)),
              captured_test_ids: uniqueSorted(supports.map((s) => s.bundle.captured_test.captured_test_id)),
              generalization_boundaries: uniqueSorted(
                supports.map((s) => s.bundle.captured_test.generalization_boundary || "EXACT_SCENARIO"),
              ),
              within_tested_conditions: true,
            },
            known_confounds: [
              ...supports.flatMap((s) => s.bundle.lab_result.confounds || []),
              ...counters.flatMap((c) => c.bundle.lab_result.confounds || []),
            ],
            counterevidence_refs: counters.flatMap((c) => c.bundle.evidence_refs),
            simple_label: humanizeToken(supports[0].key),
          }),
        );
      } else if (counters.length > 0) {
        // Generalization was explicitly tested and FAILED without any supporting run:
        // retain as an explicit INSUFFICIENT generalization edge with counterevidence_refs
        // and failure-boundary visibility rather than dropping or collapsing into NOT_TESTED.
        const failEvidenceRefs = counters.flatMap((c) => c.bundle.evidence_refs);
        behaviorEdges.push(
          buildCapabilityEdge({
            edge_id: `edge.gen.${sanitizeIdToken(behaviorId)}.${ctxSuffix}`,
            edge_type: "GENERALIZES_TO",
            source_ref: behaviorId,
            target_ref: ctxRef,
            target_class: "CONTEXT",
            evidence_refs: failEvidenceRefs,
            claim_label: "OBSERVED",
            relationship_status: "INSUFFICIENT",
            tested_boundary: {
              context_id: ctxRef,
              generalization_failed: true,
              outcomes: uniqueSorted(counters.map((c) => c.state)),
              bundle_digests: uniqueSorted(counters.map((c) => c.bundle.bundle_digest)),
              lab_result_ids: uniqueSorted(counters.map((c) => c.bundle.lab_result.lab_result_id)),
              captured_test_ids: uniqueSorted(counters.map((c) => c.bundle.captured_test.captured_test_id)),
              generalization_boundaries: uniqueSorted(
                counters.map((c) => c.bundle.captured_test.generalization_boundary || "EXACT_SCENARIO"),
              ),
              within_tested_conditions: true,
            },
            known_confounds: counters.flatMap((c) => c.bundle.lab_result.confounds || []),
            counterevidence_refs: failEvidenceRefs,
            simple_label: `${humanizeToken(counters[0].key)} (generalization failed)`,
          }),
        );
      }
    }

    // If the behavior is bounded to EXACT_SCENARIO or N07 explicitly recorded unassessed
    // single-checkpoint generalization (`evaluated: false` / `NOT_EVALUATED_SINGLE_CHECKPOINT`)
    // and no explicit NOT_TESTED context was listed, declare broader untested scenarios
    // explicitly so scope is never silently inflated.
    const promotedHasUnassessedGeneralization = promoted.some((b) => {
      const genObj = b.lab_result?.generalization_outcomes;
      return (
        isPlainObject(genObj) &&
        (genObj.evaluated === false || normalizeStateToken(genObj.status) === "NOT_EVALUATED_SINGLE_CHECKPOINT")
      );
    });
    if (
      behaviorNotTestedMap.size === 0 &&
      (allGenBoundaries.every((gb) => gb === "EXACT_SCENARIO") || promotedHasUnassessedGeneralization)
    ) {
      const ctxRef = "context.generalization.beyond_exact_scenario";
      behaviorNotTestedMap.set(ctxRef, {
        behavior_id: behaviorId,
        context_ref: ctxRef,
        status: "NOT_TESTED",
        distinct_from: "FAILED",
        source_outcome: "NOT_TESTED",
        simple_label: "contexts beyond exact tested scenario",
        evidence_refs: uniqueSorted(promoted.flatMap((b) => b.evidence_refs)),
      });
    }

    for (const ctxRef of [...behaviorNotTestedMap.keys()].sort((a, b) => a.localeCompare(b))) {
      const entry = behaviorNotTestedMap.get(ctxRef);
      entry.evidence_refs = uniqueSorted(entry.evidence_refs);
      behaviorNotTested.push(entry);
      notTestedContexts.push(entry);
    }

    // 4e. DIFFERS_ACROSS_VERSION edges:
    //   - Case 1: Blocked bundle on a DIFFERENT agent_version than promoted bundles
    const promotedVerSet = new Set(promotedByAgentVer.keys());
    const referenceVersion = [...promotedVerSet].sort((a, b) => a.localeCompare(b))[0] || "unspecified";
    for (const ver of [...blockedByAgentVer.keys()].sort((a, b) => a.localeCompare(b))) {
      if (promotedVerSet.has(ver)) continue; // Same version handled as CONTESTED on REPRODUCED_BY
      const blkBundles = blockedByAgentVer.get(ver);
      const refBundles = promotedByAgentVer.get(referenceVersion) || promoted;
      const hasControlBlocker = blkBundles.some(
        (b) =>
          b.failed_controls.length > 0 ||
          b.absent_controls.length > 0 ||
          (b.compiler_result.reason_codes || []).some((rc) =>
            ["CONTROL_FAILED", "CONTROL_REQUIRED", "NOT_READY", "INVALID_EVIDENCE"].includes(rc),
          ),
      );
      behaviorEdges.push(
        buildCapabilityEdge({
          edge_id: `edge.ver.diff.${sanitizeIdToken(behaviorId)}.${sanitizeIdToken(ver)}`,
          edge_type: "DIFFERS_ACROSS_VERSION",
          source_ref: behaviorId,
          target_ref: `agentver.${sanitizeIdToken(ver)}`,
          target_class: "AGENT_VERSION",
          evidence_refs: [
            ...refBundles.flatMap((b) => b.evidence_refs),
            ...blkBundles.flatMap((b) => b.evidence_refs),
          ],
          claim_label: hasControlBlocker ? "NOT_COMPUTABLE" : "OBSERVED",
          relationship_status: hasControlBlocker ? "INSUFFICIENT" : "SUPPORTED",
          tested_boundary: {
            from_version: `agentver.${sanitizeIdToken(referenceVersion)}`,
            to_version: `agentver.${sanitizeIdToken(ver)}`,
            outcome: hasControlBlocker ? "BLOCKED_CONTROL_OR_READINESS" : "NOT_REPRODUCED",
            reason_codes: uniqueSorted(blkBundles.flatMap((b) => b.compiler_result.reason_codes || [])),
            within_tested_conditions: true,
          },
          known_confounds: blkBundles.flatMap((b) => b.lab_result.confounds || []),
          counterevidence_refs: [],
          simple_label: hasControlBlocker
            ? `${ver} blocked before promotion (control/readiness not satisfied)`
            : `${ver} did not reproduce behavior`,
        }),
      );
    }

    //   - Case 2: Two promoted bundles on different agent_versions with different observed boundaries/outcomes
    //     Compare deduplicated, canonically sorted outcome sets so replication counts or bundle ordering
    //     never manufacture spurious DIFFERS_ACROSS_VERSION edges.
    const sortedPromotedVers = [...promotedVerSet].sort((a, b) => a.localeCompare(b));
    if (sortedPromotedVers.length >= 2) {
      const baseVer = sortedPromotedVers[0];
      const baseSig = normalizeVersionOutcomeSignature(promotedByAgentVer.get(baseVer));
      for (let i = 1; i < sortedPromotedVers.length; i += 1) {
        const otherVer = sortedPromotedVers[i];
        const otherBundles = promotedByAgentVer.get(otherVer);
        const otherSig = normalizeVersionOutcomeSignature(otherBundles);
        if (otherSig !== baseSig) {
          behaviorEdges.push(
            buildCapabilityEdge({
              edge_id: `edge.ver.diff.${sanitizeIdToken(behaviorId)}.${sanitizeIdToken(baseVer)}.to.${sanitizeIdToken(otherVer)}`,
              edge_type: "DIFFERS_ACROSS_VERSION",
              source_ref: behaviorId,
              target_ref: `agentver.${sanitizeIdToken(otherVer)}`,
              target_class: "AGENT_VERSION",
              evidence_refs: [
                ...promotedByAgentVer.get(baseVer).flatMap((b) => b.evidence_refs),
                ...otherBundles.flatMap((b) => b.evidence_refs),
              ],
              claim_label: "OBSERVED",
              relationship_status: "SUPPORTED",
              tested_boundary: {
                from_version: `agentver.${sanitizeIdToken(baseVer)}`,
                to_version: `agentver.${sanitizeIdToken(otherVer)}`,
                outcome: "BOUNDARY_OR_GENERALIZATION_DIFFERS",
                within_tested_conditions: true,
              },
              known_confounds: [
                ...promotedByAgentVer.get(baseVer).flatMap((b) => b.lab_result.confounds || []),
                ...otherBundles.flatMap((b) => b.lab_result.confounds || []),
              ],
              counterevidence_refs: [],
              simple_label: `outcome boundary differs between ${baseVer} and ${otherVer}`,
            }),
          );
        }
      }
    }

    behaviorEdges.sort((a, b) => a.edge_id.localeCompare(b.edge_id));
    capabilityEdges.push(...behaviorEdges);

    // 5. Build verbatim `capability-profile/1.0` summary for this reproduced behavior.
    const profileEvidence = uniqueSorted([
      ...promoted.map((b) => b.bundle_id),
      ...promoted.map((b) => b.captured_test.captured_test_id),
      ...promoted.map((b) => b.compiler_result.compiler_result_id),
      ...promoted.map((b) => b.lab_result.lab_result_id),
    ]);
    const attemptCount = group.length;
    const replicationCount = promoted.length;
    const empiricalRatio = attemptCount > 0 ? Number((replicationCount / attemptCount).toFixed(4)) : 0;
    const profile = {
      schema_version: CAPABILITY_PROFILE_SCHEMA_VERSION,
      id: `UNKNOWN_CAPABILITY_${sanitizeProfileSuffix(behaviorId.replace(/^behavior\./, ""))}`,
      label: behaviorNode.title,
      description: behaviorNode.description,
      evidence: profileEvidence,
      first_observed: uniqueSorted(promoted.map((b) => b.first_observed))[0] || "cycle:0",
      replication_count: replicationCount,
      attempt_count: attemptCount,
      confidence: empiricalRatio,
      transfer_domains: uniqueSorted(
        behaviorEdges
          .filter((e) => e.edge_type === "GENERALIZES_TO" && e.relationship_status !== "INSUFFICIENT")
          .map((e) => e.target_ref),
      ),
      dependencies: uniqueSorted(
        behaviorEdges.filter((e) => e.edge_type === "DEPENDS_ON").map((e) => e.target_ref),
      ),
      failure_boundaries: uniqueSorted([
        ...behaviorEdges.filter((e) => e.edge_type === "FAILS_WITHOUT").map((e) => e.target_ref),
        ...behaviorEdges
          .filter((e) => e.edge_type === "GENERALIZES_TO" && e.relationship_status === "INSUFFICIENT")
          .map((e) => e.target_ref),
        ...allGenBoundaries.map((gb) => `boundary:${gb}`),
      ]),
      agent_version: allAgentVersions.join(",") || "unspecified",
      world_version: allWorldVersions.join(",") || "world/v1",
      protocol_version: CAPABILITY_GRAPH_SCHEMA_VERSION,
    };
    const profShape = validateCapabilityProfileShape(profile);
    if (!profShape.ok) {
      throw new Error(`Internal capability-profile/1.0 shape error (${profile.id}): ${profShape.errors.join("; ")}`);
    }
    capabilityProfiles.push(profile);

    // 6. Build SIMPLE & ADVANCED `experience-view/1.0` LEARN views (K10 & K11).
    //    Simple view derives strictly from the same nodes/edges and NEVER strengthens claim_label!
    const simpleView = signObject({
      schema_version: EXPERIENCE_VIEW_SCHEMA_VERSION,
      view_id: `view.learn.${sanitizeIdToken(behaviorId)}.simple`,
      mode: "STUDY",
      audience: "researcher",
      disclosure_level: "SIMPLE",
      canonical_source_refs: uniqueSorted([behaviorId, options.graph_version || CAPABILITY_GRAPH_VERSION]),
      presentation: {
        title: "LEARN",
        behavior_title: behaviorNode.title,
        reproduced_by: uniqueSorted(
          behaviorEdges.filter((e) => e.edge_type === "REPRODUCED_BY").map((e) => e.simple_label || e.target_ref),
        ),
        depends_on: uniqueSorted(
          behaviorEdges.filter((e) => e.edge_type === "DEPENDS_ON").map((e) => e.simple_label || e.target_ref),
        ),
        works_in: uniqueSorted(
          behaviorEdges
            .filter(
              (e) =>
                e.edge_type === "OBSERVED_IN" ||
                (e.edge_type === "GENERALIZES_TO" && e.relationship_status !== "INSUFFICIENT"),
            )
            .map((e) => e.simple_label || e.target_ref),
        ),
        fails_when: uniqueSorted([
          ...behaviorEdges.filter((e) => e.edge_type === "FAILS_WITHOUT").map((e) => e.simple_label || e.target_ref),
          ...behaviorEdges
            .filter((e) => e.edge_type === "GENERALIZES_TO" && e.relationship_status === "INSUFFICIENT")
            .map((e) => e.simple_label || e.target_ref),
        ]),
        not_yet_tested: uniqueSorted(behaviorNotTested.map((nt) => nt.simple_label)),
        evidence_count: `${sourceCapturedTestIds.length} captured test(s) across ${promoted.length} verified bundle(s)`,
        claim_label_display: CLAIM_DISPLAY_LABEL[behaviorNode.claim_label],
      },
      allowed_actions: ["VIEW_EVIDENCE", "COMPARE_VERSIONS", "TECHNICAL_DETAILS"],
      research_detail: true,
      canonical_claim_label: behaviorNode.claim_label,
    });
    const simpleShape = validateExperienceViewShape(simpleView);
    if (!simpleShape.ok) {
      throw new Error(`Internal simple experience-view/1.0 shape error: ${simpleShape.errors.join("; ")}`);
    }
    simpleLearnViews.push(simpleView);

    const advancedView = signObject({
      schema_version: EXPERIENCE_VIEW_SCHEMA_VERSION,
      view_id: `view.learn.${sanitizeIdToken(behaviorId)}.advanced`,
      mode: "STUDY",
      audience: "researcher",
      disclosure_level: "ADVANCED",
      canonical_source_refs: uniqueSorted([behaviorId, ...behaviorEdges.map((e) => e.edge_id)]),
      presentation: {
        behavior_id: behaviorId,
        edges: behaviorEdges.map((e) => ({
          edge_id: e.edge_id,
          edge_type: e.edge_type,
          target_ref: e.target_ref,
          claim_label: e.claim_label,
          relationship_status: e.relationship_status,
        })),
        not_tested: uniqueSorted(behaviorNotTested.map((nt) => nt.context_ref)),
        failed_generalization: uniqueSorted(
          behaviorEdges
            .filter((e) => e.edge_type === "GENERALIZES_TO" && e.relationship_status === "INSUFFICIENT")
            .map((e) => e.target_ref),
        ),
        contested: uniqueSorted(
          behaviorEdges.filter((e) => e.relationship_status === "CONTESTED").map((e) => e.edge_id),
        ),
      },
      allowed_actions: ["VIEW_EVIDENCE", "VIEW_DIGESTS", "COMPARE_VERSIONS"],
      research_detail: true,
      canonical_claim_label: behaviorNode.claim_label,
    });
    const advShape = validateExperienceViewShape(advancedView);
    if (!advShape.ok) {
      throw new Error(`Internal advanced experience-view/1.0 shape error: ${advShape.errors.join("; ")}`);
    }
    advancedLearnViews.push(advancedView);
  }

  // Canonical sort of every top-level collection.
  behaviorNodes.sort((a, b) => a.behavior_id.localeCompare(b.behavior_id));
  capabilityEdges.sort((a, b) => a.edge_id.localeCompare(b.edge_id));
  capabilityProfiles.sort((a, b) => a.id.localeCompare(b.id));
  notTestedContexts.sort((a, b) =>
    `${a.behavior_id}:${a.context_ref}`.localeCompare(`${b.behavior_id}:${b.context_ref}`),
  );
  blockedEvidence.sort((a, b) =>
    `${a.bundle_digest}:${a.bundle_id}`.localeCompare(`${b.bundle_digest}:${b.bundle_id}`),
  );
  simpleLearnViews.sort((a, b) => a.view_id.localeCompare(b.view_id));
  advancedLearnViews.sort((a, b) => a.view_id.localeCompare(b.view_id));

  const sourceBundleSummaries = verifiedBundles.map((b) => ({
    bundle_id: b.bundle_id,
    bundle_digest: b.bundle_digest,
    bundle_ref: b.bundle_ref,
    phenomenon_case_id: b.phenomenon_case_id,
    behavior_id: b.behavior_id,
    world_id: b.world_id,
    is_promoted: b.is_promoted,
    captured_test_id: b.captured_test?.captured_test_id ?? null,
    compiler_result_id: b.compiler_result.compiler_result_id,
    compiler_status: b.compiler_result.status,
    promotion_status: b.compiler_result.promotion_status,
    lab_result_id: b.lab_result.lab_result_id,
    analysis_run_id: b.observatory_run.analysis_run_id,
    agent_versions: b.agent_versions,
    world_versions: b.world_versions,
  }));

  const generatedFrom = uniqueSorted([
    ...verifiedBundles.map((b) => b.bundle_ref),
    ...behaviorNodes.map((n) => `behavior-node:${n.behavior_id}#${n.digest}`),
    ...capabilityEdges.map((e) => `capability-edge:${e.edge_id}#${e.digest}`),
  ]);

  const generatedAtCycle = verifiedBundles.reduce((max, b) => Math.max(max, b.end_cycle), 0);

  const capabilityGraph = signObject({
    schema_version: CAPABILITY_GRAPH_SCHEMA_VERSION,
    graph_version: isNonEmptyString(options.graph_version) ? options.graph_version.trim() : CAPABILITY_GRAPH_VERSION,
    generated_from: generatedFrom,
    behavior_node_ids: behaviorNodes.map((n) => n.behavior_id),
    edge_ids: capabilityEdges.map((e) => e.edge_id),
    generated_at_cycle: generatedAtCycle,
    rebuildable: true,
    mutable_source_of_truth: false,
  });
  const graphShape = validateCapabilityGraphShape(capabilityGraph);
  if (!graphShape.ok) {
    throw new Error(`Internal capability-graph/0.7 shape error: ${graphShape.errors.join("; ")}`);
  }

  // Package deterministic file payloads & manifest.
  const filePayloads = {
    "capability-graph.json": capabilityGraph,
    "behavior-nodes.json": { behavior_nodes: behaviorNodes },
    "capability-edges.json": { edges: capabilityEdges },
    "capability-profiles.json": { capability_profiles: capabilityProfiles },
    "not-tested-contexts.json": { not_tested_contexts: notTestedContexts },
    "blocked-evidence.json": { blocked_evidence: blockedEvidence },
    "simple-learn-views.json": { views: simpleLearnViews },
    "advanced-learn-views.json": { views: advancedLearnViews },
    "source-bundles.json": { source_bundles: sourceBundleSummaries },
  };

  const serializedFiles = {};
  const fileDigests = {};
  for (const relPath of [...GRAPH_OUTPUT_FILES].sort((a, b) => a.localeCompare(b))) {
    const obj = filePayloads[relPath];
    const serialized = serializeCanonicalPrettyJson(obj);
    serializedFiles[relPath] = serialized;
    fileDigests[relPath] = {
      canonical_sha256: sha256Digest(obj),
      file_sha256: sha256Bytes(Buffer.from(serialized, "utf8")),
      bytes: Buffer.byteLength(serialized, "utf8"),
    };
  }

  const manifestCore = {
    schema_version: PROJECTION_MANIFEST_SCHEMA_VERSION,
    canonicalization: CANONICALIZATION_ID,
    graph_version: capabilityGraph.graph_version,
    graph_digest: capabilityGraph.digest,
    rebuildable: true,
    mutable_source_of_truth: false,
    offline_research_projection: true,
    source_bundle_digests: uniqueSorted(verifiedBundles.map((b) => b.bundle_digest)),
    behavior_node_count: behaviorNodes.length,
    edge_count: capabilityEdges.length,
    profile_count: capabilityProfiles.length,
    not_tested_count: notTestedContexts.length,
    blocked_evidence_count: blockedEvidence.length,
    file_digests: fileDigests,
  };
  const projectionManifest = {
    ...manifestCore,
    projection_digest: sha256Digest(manifestCore),
  };

  // Fail-closed defense-in-depth guards across ALL emitted outputs before writing!
  const allOutputs = {
    capability_graph: capabilityGraph,
    behavior_nodes: behaviorNodes,
    capability_edges: capabilityEdges,
    capability_profiles: capabilityProfiles,
    not_tested_contexts: notTestedContexts,
    blocked_evidence: blockedEvidence,
    simple_learn_views: simpleLearnViews,
    advanced_learn_views: advancedLearnViews,
    source_bundles: sourceBundleSummaries,
    projection_manifest: projectionManifest,
  };

  assertZeroSecrets(allOutputs, "learn_capability_graph_output");
  const forbidden = findForbiddenSemantics(allOutputs, "$");
  if (forbidden.length > 0) {
    throw new Error(
      `Forbidden v0.7 LEARN semantics detected in output: ${forbidden.map((v) => `${v.rule}@${v.path}`).join(", ")}`,
    );
  }

  // Write output directory and/or single capability-graph JSON file if requested.
  if (isNonEmptyString(options.output_dir)) {
    const outDir = options.output_dir;
    mkdirSync(outDir, { recursive: true });
    for (const [relPath, content] of Object.entries(serializedFiles)) {
      writeFileSync(join(outDir, relPath), content, "utf8");
    }
    writeFileSync(
      join(outDir, "projection-manifest.json"),
      serializeCanonicalPrettyJson(projectionManifest),
      "utf8",
    );
  }

  if (isNonEmptyString(options.out)) {
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, serializedFiles["capability-graph.json"], "utf8");
  }

  return {
    ok: true,
    graph_digest: capabilityGraph.digest,
    projection_digest: projectionManifest.projection_digest,
    ...allOutputs,
  };
}

/**
 * Cold verifier for a v0.7 LEARN Capability Graph projection (directory on disk OR
 * in-memory object returned by `buildLearnCapabilityGraph`).
 *
 * When `sourceBundles` is supplied, also cold-verifies every source bundle and
 * verifies deterministic bit-for-bit rebuild parity (`graph_digest` and `projection_digest`).
 *
 * @param {unknown} graphDirOrObj
 * @param {readonly unknown[] | null} [sourceBundles]
 */
export function verifyLearnCapabilityGraph(graphDirOrObj, sourceBundles = null) {
  const errors = [];
  const checks = {
    schema_valid: false,
    digests_verified: false,
    provenance_linked: false,
    honest_boundaries_verified: false,
    forbidden_semantics_absent: false,
    zero_secrets: false,
    rebuild_verified: sourceBundles ? false : null,
  };

  let capabilityGraph = null;
  let behaviorNodes = [];
  let capabilityEdges = [];
  let capabilityProfiles = [];
  let notTestedContexts = [];
  let blockedEvidence = [];
  let simpleLearnViews = [];
  let advancedLearnViews = [];
  let sourceBundleSummaries = [];
  let projectionManifest = null;
  let fromDisk = false;
  const rawBytesByFile = {};

  if (typeof graphDirOrObj === "string") {
    fromDisk = true;
    const dir = graphDirOrObj;
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      return {
        ok: false,
        graph_digest: null,
        projection_digest: null,
        checks,
        errors: ["verifyLearnCapabilityGraph target directory does not exist"],
      };
    }

    const expectedFiles = new Set([...GRAPH_OUTPUT_FILES, "projection-manifest.json"]);
    const entries = readdirSync(dir).sort();
    for (const entry of entries) {
      if (containsSensitivePattern(entry)) {
        errors.push("secret_leak_detected:sensitive_filename");
      }
      if (!expectedFiles.has(entry)) {
        errors.push(`unexpected untracked file in graph directory: ${entry}`);
      }
    }

    const readJsonFile = (relPath) => {
      const fullPath = join(dir, relPath);
      if (!existsSync(fullPath)) {
        errors.push(`missing required graph file: ${relPath}`);
        return null;
      }
      try {
        const raw = readFileSync(fullPath);
        rawBytesByFile[relPath] = raw;
        return JSON.parse(raw.toString("utf8"));
      } catch (err) {
        errors.push(`failed to parse ${relPath}: ${String(err?.message || err)}`);
        return null;
      }
    };

    capabilityGraph = readJsonFile("capability-graph.json");
    behaviorNodes = readJsonFile("behavior-nodes.json")?.behavior_nodes ?? [];
    capabilityEdges = readJsonFile("capability-edges.json")?.edges ?? [];
    capabilityProfiles = readJsonFile("capability-profiles.json")?.capability_profiles ?? [];
    notTestedContexts = readJsonFile("not-tested-contexts.json")?.not_tested_contexts ?? [];
    blockedEvidence = readJsonFile("blocked-evidence.json")?.blocked_evidence ?? [];
    simpleLearnViews = readJsonFile("simple-learn-views.json")?.views ?? [];
    advancedLearnViews = readJsonFile("advanced-learn-views.json")?.views ?? [];
    sourceBundleSummaries = readJsonFile("source-bundles.json")?.source_bundles ?? [];
    projectionManifest = readJsonFile("projection-manifest.json");
  } else if (isPlainObject(graphDirOrObj)) {
    capabilityGraph = graphDirOrObj.capability_graph ?? null;
    behaviorNodes = Array.isArray(graphDirOrObj.behavior_nodes) ? graphDirOrObj.behavior_nodes : [];
    capabilityEdges = Array.isArray(graphDirOrObj.capability_edges) ? graphDirOrObj.capability_edges : [];
    capabilityProfiles = Array.isArray(graphDirOrObj.capability_profiles) ? graphDirOrObj.capability_profiles : [];
    notTestedContexts = Array.isArray(graphDirOrObj.not_tested_contexts) ? graphDirOrObj.not_tested_contexts : [];
    blockedEvidence = Array.isArray(graphDirOrObj.blocked_evidence) ? graphDirOrObj.blocked_evidence : [];
    simpleLearnViews = Array.isArray(graphDirOrObj.simple_learn_views) ? graphDirOrObj.simple_learn_views : [];
    advancedLearnViews = Array.isArray(graphDirOrObj.advanced_learn_views) ? graphDirOrObj.advanced_learn_views : [];
    sourceBundleSummaries = Array.isArray(graphDirOrObj.source_bundles) ? graphDirOrObj.source_bundles : [];
    projectionManifest = graphDirOrObj.projection_manifest ?? null;
  } else {
    errors.push("verifyLearnCapabilityGraph requires a graph directory path or projection object");
  }

  // 1. Recursive zero-secret scan.
  const secretViolations = findSecretViolations(
    {
      capability_graph: capabilityGraph,
      behavior_nodes: behaviorNodes,
      capability_edges: capabilityEdges,
      capability_profiles: capabilityProfiles,
      not_tested_contexts: notTestedContexts,
      blocked_evidence: blockedEvidence,
      simple_learn_views: simpleLearnViews,
      advanced_learn_views: advancedLearnViews,
      source_bundles: sourceBundleSummaries,
      projection_manifest: projectionManifest,
    },
    "$",
  );
  if (secretViolations.length > 0) {
    errors.push(`secret_leak_detected:${secretViolations.map((v) => `${v.rule}@${v.path}`).join(",")}`);
  } else if (!errors.some((e) => e.startsWith("secret_leak_detected"))) {
    checks.zero_secrets = true;
  }

  // 2. Forbidden semantics check (zero rankings, leaderboards, consciousness, PLAY mutation, auto-transitive).
  const forbidden = findForbiddenSemantics(
    {
      capability_graph: capabilityGraph,
      behavior_nodes: behaviorNodes,
      capability_edges: capabilityEdges,
      capability_profiles: capabilityProfiles,
      not_tested_contexts: notTestedContexts,
      blocked_evidence: blockedEvidence,
      simple_learn_views: simpleLearnViews,
      advanced_learn_views: advancedLearnViews,
      source_bundles: sourceBundleSummaries,
      projection_manifest: projectionManifest,
    },
    "$",
  );
  if (forbidden.length > 0) {
    errors.push(`forbidden_semantics:${forbidden.map((v) => `${v.rule}@${v.path}`).join(",")}`);
  } else {
    checks.forbidden_semantics_absent = true;
  }

  // 3. Schema validation for capability_graph, behavior_nodes, capability_edges, capability_profiles, views.
  let schemaErrCount = 0;
  const gShape = validateCapabilityGraphShape(capabilityGraph);
  if (!gShape.ok) {
    errors.push(...gShape.errors.map((e) => `capability_graph:${e}`));
    schemaErrCount += gShape.errors.length;
  }

  const nodeMap = new Map();
  for (let i = 0; i < behaviorNodes.length; i += 1) {
    const node = behaviorNodes[i];
    const nShape = validateBehaviorNodeShape(node);
    if (!nShape.ok) {
      errors.push(...nShape.errors.map((e) => `behavior_nodes[${i}]:${e}`));
      schemaErrCount += nShape.errors.length;
    } else {
      nodeMap.set(node.behavior_id, node);
    }
  }

  const edgeMap = new Map();
  for (let i = 0; i < capabilityEdges.length; i += 1) {
    const edge = capabilityEdges[i];
    const eShape = validateCapabilityEdgeShape(edge);
    if (!eShape.ok) {
      errors.push(...eShape.errors.map((e) => `capability_edges[${i}]:${e}`));
      schemaErrCount += eShape.errors.length;
    } else {
      edgeMap.set(edge.edge_id, edge);
    }
  }

  for (let i = 0; i < capabilityProfiles.length; i += 1) {
    const pShape = validateCapabilityProfileShape(capabilityProfiles[i]);
    if (!pShape.ok) {
      errors.push(...pShape.errors.map((e) => `capability_profiles[${i}]:${e}`));
      schemaErrCount += pShape.errors.length;
    }
  }

  for (let i = 0; i < simpleLearnViews.length; i += 1) {
    const vShape = validateExperienceViewShape(simpleLearnViews[i]);
    if (!vShape.ok) {
      errors.push(...vShape.errors.map((e) => `simple_learn_views[${i}]:${e}`));
      schemaErrCount += vShape.errors.length;
    }
  }
  for (let i = 0; i < advancedLearnViews.length; i += 1) {
    const vShape = validateExperienceViewShape(advancedLearnViews[i]);
    if (!vShape.ok) {
      errors.push(...vShape.errors.map((e) => `advanced_learn_views[${i}]:${e}`));
      schemaErrCount += vShape.errors.length;
    }
  }

  checks.schema_valid = schemaErrCount === 0;

  // 4. Manifest & file digest verification.
  let digestErrCount = 0;
  if (!isPlainObject(projectionManifest) || !isPlainObject(projectionManifest.file_digests)) {
    errors.push("projection_manifest missing or invalid");
    digestErrCount += 1;
  } else {
    if (projectionManifest.schema_version !== PROJECTION_MANIFEST_SCHEMA_VERSION) {
      errors.push(`projection_manifest.schema_version must be ${PROJECTION_MANIFEST_SCHEMA_VERSION}`);
      digestErrCount += 1;
    }
    if (projectionManifest.rebuildable !== true || projectionManifest.mutable_source_of_truth !== false) {
      errors.push("projection_manifest must declare rebuildable=true and mutable_source_of_truth=false");
      digestErrCount += 1;
    }
    if (capabilityGraph && projectionManifest.graph_digest !== capabilityGraph.digest) {
      errors.push("projection_manifest.graph_digest does not match capability-graph.json digest");
      digestErrCount += 1;
    }

    const payloadsByFile = {
      "capability-graph.json": capabilityGraph,
      "behavior-nodes.json": { behavior_nodes: behaviorNodes },
      "capability-edges.json": { edges: capabilityEdges },
      "capability-profiles.json": { capability_profiles: capabilityProfiles },
      "not-tested-contexts.json": { not_tested_contexts: notTestedContexts },
      "blocked-evidence.json": { blocked_evidence: blockedEvidence },
      "simple-learn-views.json": { views: simpleLearnViews },
      "advanced-learn-views.json": { views: advancedLearnViews },
      "source-bundles.json": { source_bundles: sourceBundleSummaries },
    };

    for (const relPath of GRAPH_OUTPUT_FILES) {
      const meta = projectionManifest.file_digests[relPath];
      if (!isPlainObject(meta)) {
        errors.push(`projection_manifest.file_digests missing entry for ${relPath}`);
        digestErrCount += 1;
        continue;
      }
      const actualCanonical = sha256Digest(payloadsByFile[relPath]);
      if (actualCanonical !== meta.canonical_sha256) {
        errors.push(`canonical_sha256 mismatch for ${relPath}: expected ${meta.canonical_sha256}, got ${actualCanonical}`);
        digestErrCount += 1;
      }
      if (fromDisk && rawBytesByFile[relPath]) {
        const raw = rawBytesByFile[relPath];
        const actualFileSha = sha256Bytes(raw);
        if (actualFileSha !== meta.file_sha256) {
          errors.push(`file_sha256 mismatch for ${relPath}: expected ${meta.file_sha256}, got ${actualFileSha}`);
          digestErrCount += 1;
        }
        if (raw.byteLength !== meta.bytes) {
          errors.push(`byte length mismatch for ${relPath}: expected ${meta.bytes}, got ${raw.byteLength}`);
          digestErrCount += 1;
        }
      }
    }

    const { projection_digest: declaredProjDigest, ...manifestCore } = projectionManifest;
    const expectedProjDigest = sha256Digest(manifestCore);
    if (declaredProjDigest !== expectedProjDigest) {
      errors.push(`projection_digest mismatch: expected ${expectedProjDigest}, got ${String(declaredProjDigest)}`);
      digestErrCount += 1;
    }
  }
  checks.digests_verified = digestErrCount === 0 && gShape.ok;

  // 5. Provenance linkage between capability_graph, nodes, edges, and source bundles.
  let provErrCount = 0;
  if (isPlainObject(capabilityGraph)) {
    const genFromSet = new Set(Array.isArray(capabilityGraph.generated_from) ? capabilityGraph.generated_from : []);
    const declaredNodeIds = uniqueSorted(capabilityGraph.behavior_node_ids || []);
    const actualNodeIds = uniqueSorted([...nodeMap.keys()]);
    if (canonicalJson(declaredNodeIds) !== canonicalJson(actualNodeIds)) {
      errors.push("capability_graph.behavior_node_ids does not match behavior-nodes.json");
      provErrCount += 1;
    }

    const declaredEdgeIds = uniqueSorted(capabilityGraph.edge_ids || []);
    const actualEdgeIds = uniqueSorted([...edgeMap.keys()]);
    if (canonicalJson(declaredEdgeIds) !== canonicalJson(actualEdgeIds)) {
      errors.push("capability_graph.edge_ids does not match capability-edges.json");
      provErrCount += 1;
    }

    for (const node of behaviorNodes) {
      const ref = `behavior-node:${node.behavior_id}#${node.digest}`;
      if (!genFromSet.has(ref)) {
        errors.push(`capability_graph.generated_from missing behavior node ref ${ref}`);
        provErrCount += 1;
      }
    }
    for (const edge of capabilityEdges) {
      const ref = `capability-edge:${edge.edge_id}#${edge.digest}`;
      if (!genFromSet.has(ref)) {
        errors.push(`capability_graph.generated_from missing capability edge ref ${ref}`);
        provErrCount += 1;
      }
      if (!nodeMap.has(edge.source_ref)) {
        errors.push(`edge ${edge.edge_id} references unknown behavior node ${edge.source_ref}`);
        provErrCount += 1;
      }
      const citesBundle = edge.evidence_refs.some((r) => r.startsWith("bundle:") && genFromSet.has(r));
      if (!citesBundle) {
        errors.push(`edge ${edge.edge_id} does not cite a bundle ref present in capability_graph.generated_from`);
        provErrCount += 1;
      }
    }
    for (const sb of sourceBundleSummaries) {
      if (!genFromSet.has(sb.bundle_ref)) {
        errors.push(`capability_graph.generated_from missing source bundle ref ${sb.bundle_ref}`);
        provErrCount += 1;
      }
    }
  } else {
    provErrCount += 1;
  }
  checks.provenance_linked = provErrCount === 0;

  // 6. Honest boundary checks:
  //    - NOT_TESTED !== FAILED (no FAILS_WITHOUT edge targeting a NOT_TESTED context)
  //    - Simple LEARN views do NOT strengthen claim labels and do NOT leak graph jargon
  //    - Blocked evidence bundles are NOT promoted as SUPPORTED REPRODUCED_BY edges
  let boundaryErrCount = 0;
  const notTestedKeys = new Set();
  for (let i = 0; i < notTestedContexts.length; i += 1) {
    const nt = notTestedContexts[i];
    if (nt?.status !== "NOT_TESTED" || nt?.distinct_from !== "FAILED") {
      errors.push(`not_tested_contexts[${i}] must have status=NOT_TESTED and distinct_from=FAILED`);
      boundaryErrCount += 1;
    }
    if (nt?.behavior_id && nt?.context_ref) {
      notTestedKeys.add(`${nt.behavior_id}::${nt.context_ref}`);
    }
  }
  for (const edge of capabilityEdges) {
    if (edge.edge_type === "FAILS_WITHOUT" && notTestedKeys.has(`${edge.source_ref}::${edge.target_ref}`)) {
      errors.push(`not-tested context ${edge.target_ref} improperly appears as FAILS_WITHOUT`);
      boundaryErrCount += 1;
    }
    if (
      edge.edge_type === "GENERALIZES_TO" &&
      edge.relationship_status === "INSUFFICIENT" &&
      notTestedKeys.has(`${edge.source_ref}::${edge.target_ref}`)
    ) {
      errors.push(`failed generalization context ${edge.target_ref} improperly appears in not_tested_contexts`);
      boundaryErrCount += 1;
    }
  }

  for (const sv of simpleLearnViews) {
    const behaviorId = Array.isArray(sv.canonical_source_refs)
      ? sv.canonical_source_refs.find((ref) => nodeMap.has(ref))
      : null;
    if (!behaviorId) {
      errors.push(`simple view ${sv.view_id} does not reference an existing behavior_id`);
      boundaryErrCount += 1;
    } else {
      const node = nodeMap.get(behaviorId);
      const viewStrength = CLAIM_STRENGTH[normalizeClaimLabel(sv.canonical_claim_label)];
      const nodeStrength = CLAIM_STRENGTH[normalizeClaimLabel(node.claim_label)];
      if (viewStrength > nodeStrength) {
        errors.push(`simple view ${sv.view_id} strengthens claim_label beyond behavior node`);
        boundaryErrCount += 1;
      }
    }
    const presText = JSON.stringify(sv.presentation || {}).toLowerCase();
    for (const jargon of SIMPLE_VIEW_FORBIDDEN_JARGON) {
      if (presText.includes(jargon)) {
        errors.push(`simple view ${sv.view_id} leaks graph jargon: ${jargon}`);
        boundaryErrCount += 1;
      }
    }
    if (!("not_yet_tested" in (sv.presentation || {}))) {
      errors.push(`simple view ${sv.view_id} must surface not_yet_tested`);
      boundaryErrCount += 1;
    }
  }

  const blockedBundleRefs = new Set(blockedEvidence.map((b) => makeBundleRef(b.bundle_id, b.bundle_digest)));
  for (const edge of capabilityEdges) {
    if (edge.edge_type === "REPRODUCED_BY" && edge.relationship_status === "SUPPORTED") {
      if (edge.evidence_refs.some((r) => blockedBundleRefs.has(r))) {
        errors.push(`blocked bundle improperly promoted into SUPPORTED REPRODUCED_BY edge ${edge.edge_id}`);
        boundaryErrCount += 1;
      }
    }
  }
  checks.honest_boundaries_verified = boundaryErrCount === 0;

  // 7. Optional cold rebuild verification against explicit sourceBundles.
  if (Array.isArray(sourceBundles) && sourceBundles.length > 0) {
    try {
      const rebuilt = buildLearnCapabilityGraph({
        bundles: sourceBundles,
        graph_version: capabilityGraph?.graph_version,
      });
      const graphMatch = rebuilt.graph_digest === capabilityGraph?.digest;
      const projMatch = rebuilt.projection_digest === projectionManifest?.projection_digest;
      if (!graphMatch) {
        errors.push(
          `rebuild graph_digest mismatch: rebuilt ${rebuilt.graph_digest}, target ${String(capabilityGraph?.digest)}`,
        );
      }
      if (!projMatch) {
        errors.push(
          `rebuild projection_digest mismatch: rebuilt ${rebuilt.projection_digest}, target ${String(projectionManifest?.projection_digest)}`,
        );
      }
      checks.rebuild_verified = graphMatch && projMatch;
    } catch (err) {
      errors.push(`rebuild_verification_failed:${String(err?.message || err)}`);
      checks.rebuild_verified = false;
    }
  }

  const ok =
    errors.length === 0 &&
    checks.schema_valid &&
    checks.digests_verified &&
    checks.provenance_linked &&
    checks.honest_boundaries_verified &&
    checks.forbidden_semantics_absent &&
    checks.zero_secrets &&
    (checks.rebuild_verified === null || checks.rebuild_verified === true);

  return {
    ok,
    graph_digest: capabilityGraph?.digest ?? null,
    projection_digest: projectionManifest?.projection_digest ?? null,
    behavior_node_count: behaviorNodes.length,
    edge_count: capabilityEdges.length,
    blocked_evidence_count: blockedEvidence.length,
    checks,
    errors,
  };
}

function parseCliArgs(argv) {
  const args = {
    bundles: [],
    outputDir: null,
    out: null,
    graphVersion: null,
    verify: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--bundle" && argv[i + 1]) args.bundles.push(argv[++i]);
    else if (tok === "--output-dir" && argv[i + 1]) args.outputDir = argv[++i];
    else if (tok === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (tok === "--graph-version" && argv[i + 1]) args.graphVersion = argv[++i];
    else if (tok === "--verify" && argv[i + 1]) args.verify = argv[++i];
    else if (tok === "--help" || tok === "-h") args.help = true;
  }
  return args;
}

export function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    console.error(
      "Usage:\n" +
        "  node scripts/build_learn_capability_graph.mjs --bundle <bundle-dir-or-json> [--bundle ...] [--output-dir <dir>] [--out <file>]\n" +
        "  node scripts/build_learn_capability_graph.mjs --verify <graph-dir> [--bundle <bundle-dir-or-json> ...]",
    );
    return 0;
  }

  if (args.verify) {
    const verification = verifyLearnCapabilityGraph(
      args.verify,
      args.bundles.length > 0 ? args.bundles : null,
    );
    console.log(JSON.stringify(verification, null, 2));
    return verification.ok ? 0 : 1;
  }

  if (args.bundles.length === 0) {
    console.error("Missing required CLI flag: --bundle <bundle-dir-or-json>");
    return 2;
  }

  const projected = buildLearnCapabilityGraph({
    bundles: args.bundles,
    output_dir: args.outputDir || undefined,
    out: args.out || undefined,
    graph_version: args.graphVersion || undefined,
  });

  console.log(
    JSON.stringify(
      {
        ok: projected.ok,
        graph_digest: projected.graph_digest,
        projection_digest: projected.projection_digest,
        behavior_node_count: projected.behavior_nodes.length,
        edge_count: projected.capability_edges.length,
        profile_count: projected.capability_profiles.length,
        not_tested_count: projected.not_tested_contexts.length,
        blocked_evidence_count: projected.blocked_evidence.length,
        output_dir: args.outputDir || null,
        out: args.out || null,
      },
      null,
      2,
    ),
  );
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
