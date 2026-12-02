#!/usr/bin/env node
/**
 * PSR-2 Reproducibility Bundle Assembler & Cold Verifier (Slice N09).
 *
 * Packages all PSR-2 campaign artifacts (P16 Eligibility Ledger + N06 Observatory +
 * N07 Lab + N08 Compiler Oracle + Privacy Redaction Receipt) into a versioned
 * Reproducibility Bundle matching `Noema-Specs/specs/reproducibility-bundle.schema.json`
 * (`reproducibility-bundle/1.0`) VERBATIM, with:
 *   - Deterministic canonical sorted-key JSON serialization & SHA-256 manifest digests
 *   - Cold verifier (`verifyReproducibilityBundle`) with tamper detection, cross-artifact
 *     linkage verification, privacy-receipt exit-0 check, eligibility consistency check,
 *     and fail-closed recursive zero-secret scanning
 *   - Output layout compatible with `scripts/validate_study_privacy_redaction.py` (exit 0)
 *
 * CLI usage:
 *   node scripts/assemble_reproducibility_bundle.mjs \
 *     --eligibility-ledger <ledger.json> \
 *     --observatory-run <obs-run.json> \
 *     --observatory-audit <obs-audit.json|jsonl> \
 *     --lab-result <lab-result.json> \
 *     --lab-audit <lab-audit.json|jsonl> \
 *     [--captured-test <captured-test.json>] \
 *     --compiler-result <compiler-result.json> \
 *     --compiler-audit <compiler-audit.json|jsonl> \
 *     --privacy-receipt <privacy-receipt.json> \
 *     --output-dir <bundle-dir>
 *
 * Cold verify usage:
 *   node scripts/assemble_reproducibility_bundle.mjs --verify <bundle-dir>
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CANONICALIZATION_ID,
  COMPILER_REASON_CODES,
  assertZeroSecrets,
  canonicalJson,
  computeCompilerSourceDigest,
  containsSensitivePattern,
  findSecretViolations,
  sha256Digest,
  verifyCompiledOracle,
} from "./run_psr2_compiler_oracle.mjs";

export const REPRODUCIBILITY_BUNDLE_SCHEMA_VERSION = "reproducibility-bundle/1.0";
export const MANIFEST_SCHEMA_VERSION = "psr2-reproducibility-manifest/1.0";

export const REQUIRED_BUNDLE_KEYS = Object.freeze([
  "schema_version",
  "bundle_id",
  "phenomenon_case_id",
  "world_config",
  "world_seed",
  "protocol_versions",
  "agent_manifest",
  "agent_state_snapshot",
  "original_trajectory",
  "minimal_world_state",
  "situation",
  "observations",
  "actions",
  "outcomes",
  "replications",
  "perturbations",
  "ablations",
  "counterfactuals",
  "metrics",
  "report",
  "equivalence_boundary",
]);

const BUNDLE_FILE_POINTER_KEYS = Object.freeze([
  "world_config",
  "agent_manifest",
  "agent_state_snapshot",
  "original_trajectory",
  "minimal_world_state",
  "situation",
  "observations",
  "actions",
  "outcomes",
  "replications",
  "perturbations",
  "ablations",
  "counterfactuals",
  "metrics",
  "report",
]);

const REQUIRED_BUNDLE_KEY_SET = new Set(REQUIRED_BUNDLE_KEYS);
const VALID_REASON_CODE_SET = new Set(COMPILER_REASON_CODES);
const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const SHA256_PATTERN = /^sha256:[a-fA-F0-9]{64}$/;

export { canonicalJson, sha256Digest, containsSensitivePattern, findSecretViolations, assertZeroSecrets };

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

export function serializeCanonicalPrettyJson(value) {
  return `${JSON.stringify(sortKeysDeep(value), null, 2)}\n`;
}

export function sha256Bytes(bufferOrString) {
  const hash = createHash("sha256").update(bufferOrString).digest("hex");
  return `sha256:${hash}`;
}

function normalizeAuditList(raw) {
  if (Array.isArray(raw)) return raw;
  if (isPlainObject(raw)) return [raw];
  return [];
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
 * Strict verbatim structural validator for `reproducibility-bundle/1.0`
 * matching `Noema-Specs/specs/reproducibility-bundle.schema.json`.
 */
export function validateReproducibilityBundleShape(bundle) {
  const errors = [];
  if (!isPlainObject(bundle)) {
    return { ok: false, errors: ["reproducibility bundle must be a JSON object"] };
  }

  for (const reqKey of REQUIRED_BUNDLE_KEYS) {
    if (!(reqKey in bundle)) {
      errors.push(`missing required key: ${reqKey}`);
    }
  }
  for (const key of Object.keys(bundle)) {
    if (!REQUIRED_BUNDLE_KEY_SET.has(key)) {
      errors.push(`disallowed additional property: ${key}`);
    }
  }

  if (bundle.schema_version !== REPRODUCIBILITY_BUNDLE_SCHEMA_VERSION) {
    errors.push(`schema_version must be ${REPRODUCIBILITY_BUNDLE_SCHEMA_VERSION}`);
  }
  if (!isNonEmptyString(bundle.bundle_id) || !ID_PATTERN.test(bundle.bundle_id)) {
    errors.push("bundle_id must match ^[A-Za-z0-9_.:-]+$");
  }
  if (!isNonEmptyString(bundle.phenomenon_case_id) || !ID_PATTERN.test(bundle.phenomenon_case_id)) {
    errors.push("phenomenon_case_id must match ^[A-Za-z0-9_.:-]+$");
  }

  const stringFields = [
    "world_config",
    "world_seed",
    "agent_manifest",
    "agent_state_snapshot",
    "original_trajectory",
    "minimal_world_state",
    "situation",
    "observations",
    "actions",
    "outcomes",
    "replications",
    "perturbations",
    "ablations",
    "counterfactuals",
    "metrics",
    "report",
  ];
  for (const field of stringFields) {
    if (typeof bundle[field] !== "string") {
      errors.push(`${field} must be a string`);
    }
  }

  if (!Array.isArray(bundle.protocol_versions) || !bundle.protocol_versions.every((v) => typeof v === "string")) {
    errors.push("protocol_versions must be an array of strings");
  }
  if (!isPlainObject(bundle.equivalence_boundary)) {
    errors.push("equivalence_boundary must be an object");
  }

  return { ok: errors.length === 0, errors };
}

function validatePrivacyReceipt(receipt) {
  const errors = [];
  if (!isPlainObject(receipt)) {
    return { ok: false, errors: ["privacy_receipt must be a JSON object"] };
  }
  if (receipt.exit_code !== 0) {
    errors.push(`privacy_receipt.exit_code must be 0, got ${String(receipt.exit_code)}`);
  }
  if (receipt.ok !== true) {
    errors.push("privacy_receipt.ok must be true");
  }
  if (!Array.isArray(receipt.findings) || receipt.findings.length !== 0) {
    errors.push("privacy_receipt.findings must be an empty array");
  }
  return { ok: errors.length === 0, errors };
}

function validateEligibilityLedgerConsistency(ledger, expectedWorldId = null) {
  const errors = [];
  if (!isPlainObject(ledger)) {
    return { ok: false, errors: ["eligibility_ledger must be a JSON object"] };
  }
  if (ledger.artifact_type !== "psr2_eligibility_ledger") {
    errors.push(`eligibility_ledger.artifact_type must be psr2_eligibility_ledger, got ${String(ledger.artifact_type)}`);
  }
  if (ledger.ok !== true || ledger.verdict !== "PASS") {
    errors.push(`eligibility_ledger must have ok=true and verdict=PASS (got ok=${String(ledger.ok)}, verdict=${String(ledger.verdict)})`);
  }
  if (!isNonEmptyString(ledger.world_id)) {
    errors.push("eligibility_ledger.world_id must be non-empty");
  } else if (expectedWorldId && ledger.world_id !== expectedWorldId) {
    errors.push(`eligibility_ledger.world_id (${ledger.world_id}) != expected (${expectedWorldId})`);
  }
  if (!isPlainObject(ledger.totals)) {
    errors.push("eligibility_ledger.totals missing");
  } else {
    if (ledger.totals.silent_drops !== 0) {
      errors.push(`eligibility_ledger.totals.silent_drops must be 0, got ${String(ledger.totals.silent_drops)}`);
    }
    if (ledger.totals.input_observations !== ledger.totals.accounted_observations) {
      errors.push("eligibility_ledger input_observations != accounted_observations");
    }
  }
  if (!isNonEmptyString(ledger.ledger_digest) || !SHA256_PATTERN.test(ledger.ledger_digest)) {
    errors.push("eligibility_ledger.ledger_digest must be a valid sha256 digest");
  } else {
    // Recompute ledger_digest when deterministic core fields are present (matches build_psr2_eligibility_ledger.mjs).
    const { ok: _ok, ledger_digest: digest, ...core } = ledger;
    if ("eligible_observations" in core && "excluded_observations" in core && "floor_checks" in core) {
      const recomputed = sha256Digest(core);
      if (recomputed !== digest) {
        errors.push(`eligibility_ledger.ledger_digest mismatch: expected ${recomputed}, got ${digest}`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

function validateCrossArtifactLinkage({
  eligibilityLedger,
  observatoryRun,
  observatoryAudit,
  labResult,
  labAudit,
  capturedTest,
  compilerResult,
  compilerAudit,
  privacyReceipt,
}) {
  const errors = [];

  // 1. Eligibility Ledger
  const eligCheck = validateEligibilityLedgerConsistency(eligibilityLedger);
  errors.push(...eligCheck.errors);

  // 2. Privacy Receipt
  const privCheck = validatePrivacyReceipt(privacyReceipt);
  errors.push(...privCheck.errors);

  // 3. Observatory Run + Audit
  if (!isPlainObject(observatoryRun) || observatoryRun.schema_version !== "observatory-analysis-run/0.3") {
    errors.push("observatory_run must have schema_version observatory-analysis-run/0.3");
  } else {
    if (!isNonEmptyString(observatoryRun.analysis_run_id) || !ID_PATTERN.test(observatoryRun.analysis_run_id)) {
      errors.push("observatory_run.analysis_run_id invalid");
    }
    if (!isNonEmptyString(observatoryRun.config_digest) || !SHA256_PATTERN.test(observatoryRun.config_digest)) {
      errors.push("observatory_run.config_digest invalid");
    }
  }

  const obsAuditList = normalizeAuditList(observatoryAudit);
  if (obsAuditList.length === 0) {
    errors.push("observatory_audit must contain at least one record");
  } else {
    let prevObs = null;
    for (let i = 0; i < obsAuditList.length; i += 1) {
      const rec = obsAuditList[i];
      if (!isPlainObject(rec) || rec.schema_version !== "observatory-audit/0.3") {
        errors.push(`observatory_audit[${i}] invalid schema_version`);
        continue;
      }
      if (isPlainObject(observatoryRun) && rec.analysis_run_id !== observatoryRun.analysis_run_id) {
        errors.push(`observatory_audit[${i}].analysis_run_id mismatch`);
      }
      if (rec.record_index !== i) {
        errors.push(`observatory_audit[${i}].record_index expected ${i}`);
      }
      if ("previous_record_digest" in rec && rec.previous_record_digest !== prevObs) {
        errors.push(`observatory_audit[${i}].previous_record_digest chain break`);
      }
      if (!isNonEmptyString(rec.record_digest) || !SHA256_PATTERN.test(rec.record_digest)) {
        errors.push(`observatory_audit[${i}].record_digest invalid`);
      } else {
        const { record_digest: obsRecDigest, ...obsCore } = rec;
        const expectedObsDigest = sha256Digest(obsCore);
        if (obsRecDigest !== expectedObsDigest) {
          errors.push(
            `observatory_audit[${i}].record_digest mismatch: expected ${expectedObsDigest}, got ${obsRecDigest}`,
          );
        }
      }
      prevObs = rec.record_digest;
    }
  }

  // 4. Lab Result + Audit
  if (!isPlainObject(labResult) || labResult.schema_version !== "lab-result/0.4") {
    errors.push("lab_result must have schema_version lab-result/0.4");
  } else {
    if (labResult.failed_experiments_retained !== true) {
      errors.push("lab_result.failed_experiments_retained must be true");
    }
    if (!isNonEmptyString(labResult.digest) || !SHA256_PATTERN.test(labResult.digest)) {
      errors.push("lab_result.digest invalid");
    } else {
      const { digest: labDigest, ...labResultCore } = labResult;
      const expectedLabDigest = sha256Digest(labResultCore);
      if (labDigest !== expectedLabDigest) {
        errors.push(`lab_result.digest mismatch: expected ${expectedLabDigest}, got ${labDigest}`);
      }
    }
  }

  const labAuditList = normalizeAuditList(labAudit);
  if (labAuditList.length === 0) {
    errors.push("lab_audit must contain at least one record");
  } else {
    let prevLab = null;
    for (let i = 0; i < labAuditList.length; i += 1) {
      const rec = labAuditList[i];
      if (!isPlainObject(rec) || rec.schema_version !== "lab-audit/0.4") {
        errors.push(`lab_audit[${i}] invalid schema_version`);
        continue;
      }
      if (isPlainObject(labResult) && rec.experiment_id !== labResult.experiment_id) {
        errors.push(`lab_audit[${i}].experiment_id mismatch`);
      }
      if (rec.previous_digest !== prevLab) {
        errors.push(`lab_audit[${i}].previous_digest chain break`);
      }
      if (!isNonEmptyString(rec.digest) || !SHA256_PATTERN.test(rec.digest)) {
        errors.push(`lab_audit[${i}].digest invalid`);
      } else {
        const { digest: labAuditDigest, ...labAuditCore } = rec;
        const expectedLabAuditDigest = sha256Digest(labAuditCore);
        if (labAuditDigest !== expectedLabAuditDigest) {
          errors.push(
            `lab_audit[${i}].digest mismatch: expected ${expectedLabAuditDigest}, got ${labAuditDigest}`,
          );
        }
      }
      prevLab = rec.digest;
    }
  }

  // 5. Compiler Result + Audit + Captured Test (cryptographically bound to packaged source digests)
  const compilerAuditList = normalizeAuditList(compilerAudit);
  const actualCapturedTest =
    isPlainObject(capturedTest) && capturedTest.schema_version === "captured-test/0.5"
      ? capturedTest
      : null;

  const compilerVerify = verifyCompiledOracle(actualCapturedTest, compilerResult, {
    auditRecords: compilerAuditList,
  });
  if (!compilerVerify.ok) {
    errors.push(...compilerVerify.errors.map((e) => `compiler_verify:${e}`));
  }

  if (actualCapturedTest && isPlainObject(labResult)) {
    if (actualCapturedTest.source_lab_result_id !== labResult.lab_result_id) {
      errors.push("captured_test.source_lab_result_id does not match lab_result.lab_result_id");
    }
    if (!Array.isArray(actualCapturedTest.source_experiment_ids) || !actualCapturedTest.source_experiment_ids.includes(labResult.experiment_id)) {
      errors.push("captured_test.source_experiment_ids does not include lab_result.experiment_id");
    }
    if (actualCapturedTest.provenance?.source_lab_result_digest !== labResult.digest) {
      errors.push(
        `captured_test.provenance.source_lab_result_digest (${String(actualCapturedTest.provenance?.source_lab_result_digest)}) does not match lab_result.digest (${String(labResult.digest)})`,
      );
    }
  }

  if (isPlainObject(compilerResult) && isPlainObject(labResult)) {
    const expectedSourceDigest = computeCompilerSourceDigest(labResult, labAuditList, observatoryRun);
    if (compilerResult.source_digest !== expectedSourceDigest) {
      errors.push(
        `compiler_result.source_digest (${String(compilerResult.source_digest)}) does not match packaged source inputs (${expectedSourceDigest})`,
      );
    }
  }

  if (isPlainObject(compilerResult) && Array.isArray(compilerResult.reason_codes)) {
    for (const rc of compilerResult.reason_codes) {
      if (!VALID_REASON_CODE_SET.has(rc)) {
        errors.push(`compiler_result contains non-catalog reason_code: ${String(rc)}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Assemble a deterministic, schema-valid PSR-2 Reproducibility Bundle (`reproducibility-bundle/1.0`)
 * with canonical SHA-256 manifest digests and fail-closed zero-secret & linkage guarantees.
 */
export function assembleReproducibilityBundle(input) {
  if (!isPlainObject(input)) {
    throw new Error("assembleReproducibilityBundle input must be a plain object");
  }

  const eligibilityLedger = structuredClone(input.eligibility_ledger);
  const observatoryRun = structuredClone(input.observatory_run);
  const observatoryAudit = normalizeAuditList(structuredClone(input.observatory_audit));
  const labResult = structuredClone(input.lab_result);
  const labAudit = normalizeAuditList(structuredClone(input.lab_audit));
  const capturedTest = input.captured_test ? structuredClone(input.captured_test) : null;
  const compilerResult = structuredClone(input.compiler_result);
  const compilerAudit = normalizeAuditList(structuredClone(input.compiler_audit));
  const privacyReceipt = structuredClone(input.privacy_receipt);
  const extraMetadata = input.metadata ? structuredClone(input.metadata) : null;

  // Fail-closed recursive zero-secret scan across ALL inputs & metadata before assembly.
  assertZeroSecrets(
    {
      eligibility_ledger: eligibilityLedger,
      observatory_run: observatoryRun,
      observatory_audit: observatoryAudit,
      lab_result: labResult,
      lab_audit: labAudit,
      captured_test: capturedTest,
      compiler_result: compilerResult,
      compiler_audit: compilerAudit,
      privacy_receipt: privacyReceipt,
      metadata: extraMetadata,
    },
    "reproducibility_bundle_input",
  );

  // Fail-closed cross-artifact linkage, eligibility, and privacy-receipt validation.
  const linkageCheck = validateCrossArtifactLinkage({
    eligibilityLedger,
    observatoryRun,
    observatoryAudit,
    labResult,
    labAudit,
    capturedTest,
    compilerResult,
    compilerAudit,
    privacyReceipt,
  });
  if (!linkageCheck.ok) {
    throw new Error(`Reproducibility bundle assembly blocked: ${linkageCheck.errors.join("; ")}`);
  }

  const worldId = eligibilityLedger.world_id;
  const campaignId = isNonEmptyString(input.campaign_id)
    ? sanitizeIdToken(input.campaign_id)
    : `campaign.${sanitizeIdToken(worldId)}.psr2`;
  const phenomenonCaseId = isNonEmptyString(input.phenomenon_case_id)
    ? sanitizeIdToken(input.phenomenon_case_id)
    : `case.${sanitizeIdToken(labResult.source_candidate_ids?.[0] || labResult.experiment_id)}`;
  const bundleId = isNonEmptyString(input.bundle_id)
    ? sanitizeIdToken(input.bundle_id)
    : `bundle.${sanitizeIdToken(compilerResult.compile_id)}`;
  const worldSeed = isNonEmptyString(observatoryRun.seed)
    ? observatoryRun.seed.trim()
    : isNonEmptyString(eligibilityLedger.genesis_id)
      ? eligibilityLedger.genesis_id.trim()
      : "NOT_COMPUTABLE";

  const protocolVersions = Array.from(
    new Set(
      [
        "event-catalog/0.2",
        observatoryRun.schema_version,
        observatoryAudit[0]?.schema_version,
        labResult.schema_version,
        labAudit[0]?.schema_version,
        capturedTest?.schema_version,
        compilerResult.schema_version,
        compilerAudit[0]?.schema_version,
        REPRODUCIBILITY_BUNDLE_SCHEMA_VERSION,
      ].filter(isNonEmptyString),
    ),
  ).sort();

  // Derive sanitized supporting bundle view artifacts (zero secrets, zero scalar rankings).
  const worldConfigArtifact = {
    artifact_type: "psr2_world_config_projection",
    world_id: worldId,
    world_class: eligibilityLedger.world_class || "PLAY",
    genesis_id: eligibilityLedger.genesis_id ?? null,
    window: eligibilityLedger.window ?? null,
    world_versions: Array.isArray(observatoryRun.world_versions) ? observatoryRun.world_versions : [],
    canonicalization: CANONICALIZATION_ID,
  };

  const agentManifestArtifact = {
    artifact_type: "psr2_agent_manifest_projection",
    world_id: worldId,
    agent_versions: Array.isArray(observatoryRun.agent_versions) ? observatoryRun.agent_versions : [],
    participating_players: Array.isArray(eligibilityLedger.per_player_summary)
      ? eligibilityLedger.per_player_summary
          .filter((p) => p.participating)
          .map((p) => ({
            player_id: p.player_id,
            independent: Boolean(p.independent),
            eligible_k: p.eligible_k,
            consequential_eligible_acts: p.consequential_eligible_acts,
            controller_ids: Array.isArray(p.controller_ids) ? [...p.controller_ids].sort() : [],
          }))
      : [],
  };

  const agentStateSnapshotArtifact = {
    artifact_type: "psr2_agent_state_snapshot_projection",
    world_id: worldId,
    window: eligibilityLedger.window ?? null,
    census_summary: eligibilityLedger.census_summary ?? null,
    per_player_k: eligibilityLedger.per_player_k ?? {},
    eligibility_ledger_digest: eligibilityLedger.ledger_digest,
  };

  const actionsSummaryArtifact = {
    artifact_type: "psr2_actions_summary_projection",
    world_id: worldId,
    totals: eligibilityLedger.totals ?? {},
    counts_by_consent_basis: eligibilityLedger.counts_by_consent_basis ?? {},
    counts_by_research_eligible: eligibilityLedger.counts_by_research_eligible ?? {},
    counts_by_exclusion_reason: eligibilityLedger.counts_by_exclusion_reason ?? {},
    run_ids: Array.isArray(labResult.run_ids) ? [...labResult.run_ids].sort() : [],
  };

  const capturedTestArtifact = capturedTest ?? {
    artifact_type: "psr2_captured_test_absent",
    captured_test: null,
    compile_id: compilerResult.compile_id,
    status: compilerResult.status,
    promotion_status: compilerResult.promotion_status,
    reason_codes: compilerResult.reason_codes,
  };

  const reportArtifact = {
    artifact_type: "psr2_reproducibility_report",
    bundle_id: bundleId,
    phenomenon_case_id: phenomenonCaseId,
    campaign_id: campaignId,
    world_id: worldId,
    claim_label: compilerResult.claim_label,
    compiler_status: compilerResult.status,
    promotion_status: compilerResult.promotion_status,
    minimality_status: compilerResult.minimality_status,
    reason_codes: compilerResult.reason_codes,
    supporting_evidence: compilerResult.supporting_evidence,
    counterevidence: compilerResult.counterevidence,
    confounds: compilerResult.confounds,
    known_limits: capturedTest?.known_limits ?? [
      "Valid within declared equivalence boundary only",
      "No scalar ranking or composite scoreboard emitted",
    ],
    zero_scalar_ranking: true,
    privacy_receipt_exit_code: privacyReceipt.exit_code,
    ...(extraMetadata ? { metadata: extraMetadata } : {}),
  };

  const equivalenceBoundary = {
    boundary_digest: compilerResult.boundary_digest,
    target_digest: compilerResult.target_digest,
    minimal_fixture_digest: compilerResult.minimal_fixture_digest,
    minimality_status: compilerResult.minimality_status,
    generalization_boundary: capturedTest?.generalization_boundary ?? "EXACT_SCENARIO",
    allowed_variation: capturedTest?.allowed_variation ?? { deterministic_state_digest_delta: 0 },
    claim_label: compilerResult.claim_label,
    required_controls: Object.keys(labResult.control_outcomes || {})
      .filter((k) => !["all_controls_passed", "absent_controls", "failed_controls"].includes(k.toLowerCase()))
      .sort(),
    failed_experiments_retained: labResult.failed_experiments_retained,
  };

  // Exact `reproducibility-bundle/1.0` object matching schema VERBATIM (21 keys, additionalProperties: false).
  const bundle = {
    schema_version: REPRODUCIBILITY_BUNDLE_SCHEMA_VERSION,
    bundle_id: bundleId,
    phenomenon_case_id: phenomenonCaseId,
    world_config: "artifacts/world-config.json",
    world_seed: worldSeed,
    protocol_versions: protocolVersions,
    agent_manifest: "artifacts/agent-manifest.json",
    agent_state_snapshot: "artifacts/agent-state-snapshot.json",
    original_trajectory: "artifacts/observatory-run.json",
    minimal_world_state: "artifacts/captured-test.json",
    situation: "artifacts/observatory-audit.json",
    observations: "artifacts/eligibility-ledger.json",
    actions: "artifacts/actions-summary.json",
    outcomes: "artifacts/lab-result.json",
    replications: "artifacts/lab-audit.json",
    perturbations: "artifacts/compiler-result.json",
    ablations: "artifacts/lab-result.json",
    counterfactuals: "artifacts/compiler-audit.json",
    metrics: "artifacts/privacy-receipt.json",
    report: "artifacts/report.json",
    equivalence_boundary: equivalenceBoundary,
  };

  const shapeCheck = validateReproducibilityBundleShape(bundle);
  if (!shapeCheck.ok) {
    throw new Error(`Internal reproducibility-bundle/1.0 shape error: ${shapeCheck.errors.join("; ")}`);
  }

  const artifacts = {
    "artifacts/actions-summary.json": actionsSummaryArtifact,
    "artifacts/agent-manifest.json": agentManifestArtifact,
    "artifacts/agent-state-snapshot.json": agentStateSnapshotArtifact,
    "artifacts/captured-test.json": capturedTestArtifact,
    "artifacts/compiler-audit.json": compilerAudit,
    "artifacts/compiler-result.json": compilerResult,
    "artifacts/eligibility-ledger.json": eligibilityLedger,
    "artifacts/lab-audit.json": labAudit,
    "artifacts/lab-result.json": labResult,
    "artifacts/observatory-audit.json": observatoryAudit,
    "artifacts/observatory-run.json": observatoryRun,
    "artifacts/privacy-receipt.json": privacyReceipt,
    "artifacts/report.json": reportArtifact,
    "artifacts/world-config.json": worldConfigArtifact,
  };

  const artifactRoles = {
    "reproducibility-bundle.json": "reproducibility_bundle",
    "artifacts/actions-summary.json": "actions_summary",
    "artifacts/agent-manifest.json": "agent_manifest",
    "artifacts/agent-state-snapshot.json": "agent_state_snapshot",
    "artifacts/captured-test.json": "captured_test",
    "artifacts/compiler-audit.json": "compiler_audit",
    "artifacts/compiler-result.json": "compiler_result",
    "artifacts/eligibility-ledger.json": "eligibility_ledger",
    "artifacts/lab-audit.json": "lab_audit",
    "artifacts/lab-result.json": "lab_result",
    "artifacts/observatory-audit.json": "observatory_audit",
    "artifacts/observatory-run.json": "observatory_run",
    "artifacts/privacy-receipt.json": "privacy_receipt",
    "artifacts/report.json": "report",
    "artifacts/world-config.json": "world_config",
  };

  const serializedFiles = {};
  const artifactDigests = {};

  // Hash reproducibility-bundle.json + every artifact file deterministically.
  const allPackagedEntries = [
    ["reproducibility-bundle.json", bundle],
    ...Object.entries(artifacts).sort(([a], [b]) => a.localeCompare(b)),
  ];

  for (const [relPath, obj] of allPackagedEntries) {
    const serialized = serializeCanonicalPrettyJson(obj);
    serializedFiles[relPath] = serialized;
    const schemaVer = Array.isArray(obj)
      ? obj[0]?.schema_version ?? "array"
      : obj?.schema_version ?? obj?.artifact_type ?? "json";
    artifactDigests[relPath] = {
      artifact_role: artifactRoles[relPath] || "artifact",
      schema_version: schemaVer,
      canonical_sha256: sha256Digest(obj),
      file_sha256: sha256Bytes(Buffer.from(serialized, "utf8")),
      bytes: Buffer.byteLength(serialized, "utf8"),
    };
  }

  const linkage = {
    world_id: worldId,
    campaign_id: campaignId,
    eligibility_ledger_digest: eligibilityLedger.ledger_digest,
    observatory_analysis_run_id: observatoryRun.analysis_run_id,
    observatory_config_digest: observatoryRun.config_digest,
    observatory_audit_root_digest: observatoryAudit[observatoryAudit.length - 1]?.record_digest ?? null,
    lab_result_id: labResult.lab_result_id,
    lab_experiment_id: labResult.experiment_id,
    lab_result_digest: labResult.digest,
    lab_audit_root_digest: labAudit[labAudit.length - 1]?.digest ?? null,
    compile_id: compilerResult.compile_id,
    compiler_result_id: compilerResult.compiler_result_id,
    compiler_result_digest: compilerResult.digest,
    compiler_audit_root_digest: compilerResult.audit_root_digest,
    captured_test_id: capturedTest?.captured_test_id ?? null,
    captured_test_digest: capturedTest?.digest ?? null,
    privacy_receipt_exit_code: privacyReceipt.exit_code,
    privacy_receipt_digest: sha256Digest(privacyReceipt),
  };

  const manifestCore = {
    manifest_version: MANIFEST_SCHEMA_VERSION,
    canonicalization: CANONICALIZATION_ID,
    bundle_id: bundleId,
    phenomenon_case_id: phenomenonCaseId,
    world_id: worldId,
    campaign_id: campaignId,
    artifact_count: Object.keys(artifactDigests).length,
    artifact_digests: artifactDigests,
    linkage,
  };

  const bundleDigest = sha256Digest({
    manifest_core: manifestCore,
    reproducibility_bundle: bundle,
  });

  const manifest = {
    ...manifestCore,
    bundle_digest: bundleDigest,
  };

  // Final defense-in-depth fail-closed zero-secret guard across entire bundle + manifest + artifacts.
  assertZeroSecrets({ bundle, manifest, artifacts }, "reproducibility_bundle_output");

  if (isNonEmptyString(input.output_dir)) {
    const outDir = input.output_dir;
    mkdirSync(join(outDir, "artifacts"), { recursive: true });
    for (const [relPath, content] of Object.entries(serializedFiles)) {
      writeFileSync(join(outDir, relPath), content, "utf8");
    }
    writeFileSync(join(outDir, "manifest.json"), serializeCanonicalPrettyJson(manifest), "utf8");
  }

  return {
    ok: true,
    bundle_id: bundleId,
    phenomenon_case_id: phenomenonCaseId,
    bundle_digest: bundleDigest,
    bundle,
    manifest,
    artifacts,
  };
}

/**
 * Cold verifier for a PSR-2 Reproducibility Bundle (either a directory path on disk
 * OR an assembled in-memory `{ bundle, manifest, artifacts }` object).
 *
 * Verifies:
 *   1. Verbatim `reproducibility-bundle/1.0` schema conformance
 *   2. Every artifact's file & canonical SHA-256 digest and top-level `bundle_digest`
 *   3. No missing referenced files and no unexpected tampered files in `artifacts/`
 *   4. Cross-artifact linkage (Observatory, Lab, Compiler, Eligibility Ledger, Privacy Receipt)
 *   5. Fail-closed recursive zero-secret scan across the entire bundle & metadata
 */
export function verifyReproducibilityBundle(bundleDirOrObject) {
  const errors = [];
  const checks = {
    schema_valid: false,
    digests_verified: false,
    linkage_verified: false,
    privacy_receipt_exit_zero: false,
    eligibility_consistent: false,
    zero_secrets: false,
  };

  let bundle = null;
  let manifest = null;
  const loadedArtifacts = {};
  const loadedRawBytes = {};
  let fromDisk = false;
  let diskDir = null;

  if (typeof bundleDirOrObject === "string") {
    fromDisk = true;
    diskDir = bundleDirOrObject;
    const bundlePath = join(diskDir, "reproducibility-bundle.json");
    const manifestPath = join(diskDir, "manifest.json");
    if (!existsSync(bundlePath)) {
      errors.push("missing reproducibility-bundle.json");
    } else {
      try {
        const raw = readFileSync(bundlePath);
        loadedRawBytes["reproducibility-bundle.json"] = raw;
        bundle = JSON.parse(raw.toString("utf8"));
      } catch (err) {
        errors.push(`failed to parse reproducibility-bundle.json: ${String(err?.message || err)}`);
      }
    }
    if (!existsSync(manifestPath)) {
      errors.push("missing manifest.json");
    } else {
      try {
        manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      } catch (err) {
        errors.push(`failed to parse manifest.json: ${String(err?.message || err)}`);
      }
    }

    if (isPlainObject(manifest) && isPlainObject(manifest.artifact_digests)) {
      for (const relPath of Object.keys(manifest.artifact_digests).sort()) {
        if (relPath === "reproducibility-bundle.json") continue;
        const fullPath = join(diskDir, relPath);
        if (!existsSync(fullPath)) {
          errors.push(`missing packaged artifact: ${relPath}`);
          continue;
        }
        try {
          const raw = readFileSync(fullPath);
          loadedRawBytes[relPath] = raw;
          loadedArtifacts[relPath] = JSON.parse(raw.toString("utf8"));
        } catch (err) {
          errors.push(`failed to parse ${relPath}: ${String(err?.message || err)}`);
        }
      }

      // Detect unexpected untracked files inside `artifacts/`.
      const artifactsDir = join(diskDir, "artifacts");
      if (existsSync(artifactsDir)) {
        for (const entry of readdirSync(artifactsDir).sort()) {
          const rel = `artifacts/${entry}`;
          if (!(rel in manifest.artifact_digests)) {
            errors.push(`untracked file in artifacts directory: ${rel}`);
          }
        }
      }
    }
  } else if (isPlainObject(bundleDirOrObject)) {
    bundle = bundleDirOrObject.bundle ?? null;
    manifest = bundleDirOrObject.manifest ?? null;
    if (isPlainObject(bundleDirOrObject.artifacts)) {
      for (const [k, v] of Object.entries(bundleDirOrObject.artifacts)) {
        loadedArtifacts[k] = v;
      }
    }
  } else {
    errors.push("verifyReproducibilityBundle requires a bundle directory path or object");
  }

  // 1. Structural schema verification of `reproducibility-bundle/1.0`.
  const shape = validateReproducibilityBundleShape(bundle);
  if (!shape.ok) {
    errors.push(...shape.errors.map((e) => `schema:${e}`));
  } else {
    checks.schema_valid = true;
  }

  // 2. Fail-closed recursive zero-secret scan across bundle, manifest, and ALL artifacts.
  const secretViolations = findSecretViolations(
    {
      bundle,
      manifest,
      artifacts: loadedArtifacts,
    },
    "$",
  );
  if (secretViolations.length > 0) {
    errors.push(`secret_leak_detected:${secretViolations.map((v) => `${v.rule}@${v.path}`).join(",")}`);
  } else {
    checks.zero_secrets = true;
  }

  // 3. Manifest & artifact digest recomputation (tamper detection).
  let digestMismatchCount = 0;
  if (!isPlainObject(manifest) || !isPlainObject(manifest.artifact_digests)) {
    errors.push("manifest.artifact_digests missing");
    digestMismatchCount += 1;
  } else {
    if (manifest.manifest_version !== MANIFEST_SCHEMA_VERSION) {
      errors.push(`manifest.manifest_version must be ${MANIFEST_SCHEMA_VERSION}`);
      digestMismatchCount += 1;
    }
    if (bundle && manifest.bundle_id !== bundle.bundle_id) {
      errors.push("manifest.bundle_id does not match reproducibility-bundle.json");
      digestMismatchCount += 1;
    }
    if (bundle && manifest.phenomenon_case_id !== bundle.phenomenon_case_id) {
      errors.push("manifest.phenomenon_case_id does not match reproducibility-bundle.json");
      digestMismatchCount += 1;
    }
    if (manifest.artifact_count !== Object.keys(manifest.artifact_digests).length) {
      errors.push("manifest.artifact_count mismatch");
      digestMismatchCount += 1;
    }

    // Verify every file pointer in reproducibility-bundle.json exists in manifest & artifacts.
    if (isPlainObject(bundle)) {
      for (const ptrKey of BUNDLE_FILE_POINTER_KEYS) {
        const relPath = bundle[ptrKey];
        if (!isNonEmptyString(relPath) || !(relPath in manifest.artifact_digests)) {
          errors.push(`reproducibility-bundle.${ptrKey} references unindexed artifact: ${String(relPath)}`);
          digestMismatchCount += 1;
        }
      }
    }

    // Recompute every artifact's canonical & file SHA-256 digest.
    for (const [relPath, meta] of Object.entries(manifest.artifact_digests).sort(([a], [b]) => a.localeCompare(b))) {
      const obj = relPath === "reproducibility-bundle.json" ? bundle : loadedArtifacts[relPath];
      if (obj === undefined || obj === null) {
        errors.push(`artifact missing for digest verification: ${relPath}`);
        digestMismatchCount += 1;
        continue;
      }
      const actualCanonical = sha256Digest(obj);
      if (actualCanonical !== meta.canonical_sha256) {
        errors.push(`canonical_sha256 mismatch for ${relPath}: expected ${meta.canonical_sha256}, got ${actualCanonical}`);
        digestMismatchCount += 1;
      }
      if (fromDisk && loadedRawBytes[relPath]) {
        const raw = loadedRawBytes[relPath];
        const actualFileSha = sha256Bytes(raw);
        if (actualFileSha !== meta.file_sha256) {
          errors.push(`file_sha256 mismatch for ${relPath}: expected ${meta.file_sha256}, got ${actualFileSha}`);
          digestMismatchCount += 1;
        }
        if (raw.byteLength !== meta.bytes) {
          errors.push(`byte length mismatch for ${relPath}: expected ${meta.bytes}, got ${raw.byteLength}`);
          digestMismatchCount += 1;
        }
      }
    }

    // Recompute top-level bundle_digest.
    const { bundle_digest: declaredBundleDigest, ...manifestCore } = manifest;
    const expectedBundleDigest = sha256Digest({
      manifest_core: manifestCore,
      reproducibility_bundle: bundle,
    });
    if (declaredBundleDigest !== expectedBundleDigest) {
      errors.push(`bundle_digest mismatch: expected ${expectedBundleDigest}, got ${String(declaredBundleDigest)}`);
      digestMismatchCount += 1;
    }

    checks.digests_verified = digestMismatchCount === 0;
  }

  // 4. Cross-artifact linkage, eligibility ledger consistency, and privacy receipt exit 0.
  const eligibilityLedger = loadedArtifacts["artifacts/eligibility-ledger.json"];
  const observatoryRun = loadedArtifacts["artifacts/observatory-run.json"];
  const observatoryAudit = loadedArtifacts["artifacts/observatory-audit.json"];
  const labResult = loadedArtifacts["artifacts/lab-result.json"];
  const labAudit = loadedArtifacts["artifacts/lab-audit.json"];
  const capturedTest = loadedArtifacts["artifacts/captured-test.json"];
  const compilerResult = loadedArtifacts["artifacts/compiler-result.json"];
  const compilerAudit = loadedArtifacts["artifacts/compiler-audit.json"];
  const privacyReceipt = loadedArtifacts["artifacts/privacy-receipt.json"];

  const privCheck = validatePrivacyReceipt(privacyReceipt);
  checks.privacy_receipt_exit_zero = privCheck.ok;

  const eligCheck = validateEligibilityLedgerConsistency(eligibilityLedger, manifest?.world_id ?? null);
  checks.eligibility_consistent = eligCheck.ok;

  const linkageCheck = validateCrossArtifactLinkage({
    eligibilityLedger,
    observatoryRun,
    observatoryAudit,
    labResult,
    labAudit,
    capturedTest,
    compilerResult,
    compilerAudit,
    privacyReceipt,
  });
  if (!linkageCheck.ok) {
    errors.push(...linkageCheck.errors.map((e) => `linkage:${e}`));
  }

  // Verify manifest.linkage matches packaged artifact IDs & digests.
  let manifestLinkageOk = linkageCheck.ok;
  if (isPlainObject(manifest?.linkage)) {
    const ml = manifest.linkage;
    if (isPlainObject(eligibilityLedger) && ml.eligibility_ledger_digest !== eligibilityLedger.ledger_digest) {
      errors.push("manifest.linkage.eligibility_ledger_digest mismatch");
      manifestLinkageOk = false;
    }
    if (isPlainObject(observatoryRun) && ml.observatory_analysis_run_id !== observatoryRun.analysis_run_id) {
      errors.push("manifest.linkage.observatory_analysis_run_id mismatch");
      manifestLinkageOk = false;
    }
    if (isPlainObject(labResult) && ml.lab_result_digest !== labResult.digest) {
      errors.push("manifest.linkage.lab_result_digest mismatch");
      manifestLinkageOk = false;
    }
    if (isPlainObject(compilerResult) && ml.compiler_result_digest !== compilerResult.digest) {
      errors.push("manifest.linkage.compiler_result_digest mismatch");
      manifestLinkageOk = false;
    }
    if (ml.privacy_receipt_exit_code !== 0) {
      errors.push(`manifest.linkage.privacy_receipt_exit_code must be 0, got ${String(ml.privacy_receipt_exit_code)}`);
      manifestLinkageOk = false;
    }
    if (isPlainObject(privacyReceipt) && ml.privacy_receipt_digest !== sha256Digest(privacyReceipt)) {
      errors.push("manifest.linkage.privacy_receipt_digest mismatch");
      manifestLinkageOk = false;
    }
  } else {
    errors.push("manifest.linkage missing");
    manifestLinkageOk = false;
  }
  checks.linkage_verified = manifestLinkageOk;

  const ok =
    errors.length === 0 &&
    checks.schema_valid &&
    checks.digests_verified &&
    checks.linkage_verified &&
    checks.privacy_receipt_exit_zero &&
    checks.eligibility_consistent &&
    checks.zero_secrets;

  return {
    ok,
    bundle_id: bundle?.bundle_id ?? null,
    bundle_digest: manifest?.bundle_digest ?? null,
    verified_artifact_count: isPlainObject(manifest?.artifact_digests)
      ? Object.keys(manifest.artifact_digests).length
      : 0,
    checks,
    errors,
  };
}

function parseCliArgs(argv) {
  const args = {
    eligibilityLedger: null,
    observatoryRun: null,
    observatoryAudit: null,
    labResult: null,
    labAudit: null,
    capturedTest: null,
    compilerResult: null,
    compilerAudit: null,
    privacyReceipt: null,
    outputDir: null,
    bundleId: null,
    phenomenonCaseId: null,
    campaignId: null,
    verify: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--eligibility-ledger" && argv[i + 1]) args.eligibilityLedger = argv[++i];
    else if (tok === "--observatory-run" && argv[i + 1]) args.observatoryRun = argv[++i];
    else if (tok === "--observatory-audit" && argv[i + 1]) args.observatoryAudit = argv[++i];
    else if (tok === "--lab-result" && argv[i + 1]) args.labResult = argv[++i];
    else if (tok === "--lab-audit" && argv[i + 1]) args.labAudit = argv[++i];
    else if (tok === "--captured-test" && argv[i + 1]) args.capturedTest = argv[++i];
    else if (tok === "--compiler-result" && argv[i + 1]) args.compilerResult = argv[++i];
    else if (tok === "--compiler-audit" && argv[i + 1]) args.compilerAudit = argv[++i];
    else if (tok === "--privacy-receipt" && argv[i + 1]) args.privacyReceipt = argv[++i];
    else if ((tok === "--output-dir" || tok === "--out") && argv[i + 1]) args.outputDir = argv[++i];
    else if (tok === "--bundle-id" && argv[i + 1]) args.bundleId = argv[++i];
    else if (tok === "--phenomenon-case-id" && argv[i + 1]) args.phenomenonCaseId = argv[++i];
    else if (tok === "--campaign-id" && argv[i + 1]) args.campaignId = argv[++i];
    else if (tok === "--verify" && argv[i + 1]) args.verify = argv[++i];
    else if (tok === "--help" || tok === "-h") args.help = true;
  }
  return args;
}

export function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    console.error(
      "Usage: node scripts/assemble_reproducibility_bundle.mjs --eligibility-ledger <p> --observatory-run <p> --observatory-audit <p> --lab-result <p> --lab-audit <p> [--captured-test <p>] --compiler-result <p> --compiler-audit <p> --privacy-receipt <p> --output-dir <dir>\n" +
        "       node scripts/assemble_reproducibility_bundle.mjs --verify <bundle-dir>",
    );
    return 0;
  }

  if (args.verify) {
    const verification = verifyReproducibilityBundle(args.verify);
    console.log(JSON.stringify(verification, null, 2));
    return verification.ok ? 0 : 1;
  }

  const requiredFlags = [
    ["--eligibility-ledger", args.eligibilityLedger],
    ["--observatory-run", args.observatoryRun],
    ["--observatory-audit", args.observatoryAudit],
    ["--lab-result", args.labResult],
    ["--lab-audit", args.labAudit],
    ["--compiler-result", args.compilerResult],
    ["--compiler-audit", args.compilerAudit],
    ["--privacy-receipt", args.privacyReceipt],
  ];
  const missing = requiredFlags.filter(([, val]) => !val).map(([flag]) => flag);
  if (missing.length > 0) {
    console.error(`Missing required CLI flags: ${missing.join(", ")}`);
    return 2;
  }

  const assembled = assembleReproducibilityBundle({
    eligibility_ledger: parseJsonOrJsonl(args.eligibilityLedger),
    observatory_run: parseJsonOrJsonl(args.observatoryRun),
    observatory_audit: parseJsonOrJsonl(args.observatoryAudit),
    lab_result: parseJsonOrJsonl(args.labResult),
    lab_audit: parseJsonOrJsonl(args.labAudit),
    captured_test: args.capturedTest ? parseJsonOrJsonl(args.capturedTest) : null,
    compiler_result: parseJsonOrJsonl(args.compilerResult),
    compiler_audit: parseJsonOrJsonl(args.compilerAudit),
    privacy_receipt: parseJsonOrJsonl(args.privacyReceipt),
    output_dir: args.outputDir || undefined,
    bundle_id: args.bundleId || undefined,
    phenomenon_case_id: args.phenomenonCaseId || undefined,
    campaign_id: args.campaignId || undefined,
  });

  console.log(
    JSON.stringify(
      {
        ok: assembled.ok,
        bundle_id: assembled.bundle_id,
        phenomenon_case_id: assembled.phenomenon_case_id,
        bundle_digest: assembled.bundle_digest,
        output_dir: args.outputDir || null,
        artifact_count: assembled.manifest.artifact_count,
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
