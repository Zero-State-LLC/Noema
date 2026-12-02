import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildPsr2EligibilityLedger,
  LOCKED_RESEARCH_ETHICS_STEWARD,
} from "../../../scripts/build_psr2_eligibility_ledger.mjs";
import {
  runPsr2CompilerOracle,
  sha256Digest,
} from "../../../scripts/run_psr2_compiler_oracle.mjs";
import {
  assembleReproducibilityBundle,
  REQUIRED_BUNDLE_KEYS,
  serializeCanonicalPrettyJson,
  sha256Bytes,
  validateReproducibilityBundleShape,
  verifyReproducibilityBundle,
} from "../../../scripts/assemble_reproducibility_bundle.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const ASSEMBLE_SCRIPT = join(REPO_ROOT, "scripts/assemble_reproducibility_bundle.mjs");
const PRIVACY_VALIDATOR_SCRIPT = join(REPO_ROOT, "scripts/validate_study_privacy_redaction.py");
const SPECS_DIR = "/home/myslef/projects/noema-suite/Noema-Specs/specs";

function validateWithNoemaSpecsJsonSchema(schemaFileName: string, instance: unknown) {
  const schemaPath = join(SPECS_DIR, schemaFileName);
  if (!existsSync(schemaPath)) return;
  const py = `
import json, sys
import jsonschema
schema = json.load(open(sys.argv[1], encoding="utf-8"))
instance = json.loads(sys.stdin.read())
jsonschema.validate(instance=instance, schema=schema, format_checker=jsonschema.FormatChecker())
print("OK")
`;
  const proc = spawnSync("python3", ["-c", py, schemaPath], {
    input: JSON.stringify(instance),
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(proc.status, `jsonschema validation failed for ${schemaFileName}: ${proc.stderr}`).toBe(0);
}

function buildValidCampaignArtifacts() {
  // 1. P16 Eligibility Ledger (built via real buildPsr2EligibilityLedger)
  const players = [
    { player_id: "player.p1", controller_id: "ctrl.p1", ctx: "sha256:psr2-bundle-ctx-1" },
    { player_id: "player.p2", controller_id: "ctrl.p2", ctx: "sha256:psr2-bundle-ctx-2" },
    { player_id: "player.p3", controller_id: "ctrl.p3", ctx: "sha256:psr2-bundle-ctx-3" },
  ];
  const connect_opt_in_receipts = players.map((p, idx) => ({
    receipt_id: `optin.bundle.${idx + 1}`,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: "world.perihelion-reach-3",
    route: "device-code:/connect",
    explicit_opt_in: true,
    retroactive: false,
    effective_cycle: 200,
    recorded_at: "2026-12-02T00:00:00Z",
    decision_context_hash: p.ctx,
  }));
  const steward_consent_receipts = players.map((p, idx) => ({
    receipt_id: `steward.bundle.${idx + 1}`,
    steward: LOCKED_RESEARCH_ETHICS_STEWARD,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: "world.perihelion-reach-3",
    genesis_id: "genesis.perihelion.3",
    connect_opt_in_receipt_id: `optin.bundle.${idx + 1}`,
    adr002_redaction_bound: true,
    status: "ACTIVE",
    effective_cycle: 200,
    recorded_at: "2026-12-02T00:05:00Z",
  }));
  const observations: Array<Record<string, unknown>> = [];
  let seq = 2000;
  for (const p of players) {
    for (let k = 0; k < 21; k++) {
      observations.push({
        observation_id: `obs.${p.player_id}.${k + 1}`,
        player_id: p.player_id,
        controller_id: p.controller_id,
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 200 + Math.min(24, k + 1),
        sequence: ++seq,
        action_type: k % 3 === 0 ? "REPAIR" : "HARVEST",
        payload_type: "public_trace",
        content: { text: "Settled public trace." },
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        redacted: true,
        recorded_at: "2026-12-02T02:00:00Z",
        provenance: {
          world_version: "1.0",
          projection_version: "obs/1.0",
          source_event_ids: [`evt.${seq}`],
          consent_basis: "ADR-002:settled-ledger-public-projection",
          research_eligible: true,
          exclusions: [],
        },
      });
    }
  }
  const eligibility_ledger = buildPsr2EligibilityLedger({
    world_id: "world.perihelion-reach-3",
    world_class: "PLAY",
    genesis_id: "genesis.perihelion.3",
    window: { start_cycle: 200, end_cycle: 224, start_sequence: 2000, end_sequence: 2200 },
    connect_opt_in_receipts,
    steward_consent_receipts,
    observations,
    census_windows: [
      {
        label: "psr2-bundle-census-1",
        source: "labeled_world_census",
        cycle: 212,
        present_player_ids: ["player.p1", "player.p2", "player.p3"],
      },
    ],
  });
  expect(eligibility_ledger.ok).toBe(true);

  // 2. N06 Observatory Run & Audit
  const observatory_run = {
    schema_version: "observatory-analysis-run/0.3",
    analysis_run_id: "obsrun.psr2.bundle-1",
    observatory_version: "observatory/0.3",
    feature_catalog_version: "observatory-features/0.3.0",
    detector_versions: { coordination_motif: "0.3.0" },
    baseline_ids: ["baseline.psr2.window-1"],
    trajectory_ids: ["traj.p1.w1", "traj.p2.w1", "traj.p3.w1"],
    world_versions: ["world/v1"],
    agent_versions: ["noema-client/0.3.3"],
    config_digest: sha256Digest({ world_id: "world.perihelion-reach-3", window: [200, 224] }),
    seed: "genesis.perihelion.3",
    input_digests: { eligibility_ledger: eligibility_ledger.ledger_digest },
    output_digests: { dossier: sha256Digest({ candidate: "cand.psr2.relay-coordination-1" }) },
    analysis_status: "COMPLETE",
  };
  const obsAudit0Core = {
    schema_version: "observatory-audit/0.3",
    analysis_run_id: observatory_run.analysis_run_id,
    record_index: 0,
    operation: "EXTRACT_FEATURES",
    input_digest: eligibility_ledger.ledger_digest,
    feature_result_digest: sha256Digest({ features: ["repair_coordination"] }),
    baseline_result_digest: null,
    detector_result: { candidate_id: "cand.psr2.relay-coordination-1", detected: true },
    threshold_decision: "EMIT_CANDIDATE",
    candidate_action: "HANDOFF_TO_LAB",
    reason_code: "CANDIDATE_DETECTED",
    previous_record_digest: null,
    claim_label: "OBSERVED",
  };
  const observatory_audit = [
    { ...obsAudit0Core, record_digest: sha256Digest(obsAudit0Core) },
  ];

  // 3. N07 Lab Result & Audit
  const labResultCore = {
    schema_version: "lab-result/0.4",
    lab_result_id: "labres.psr2.bundle-1",
    experiment_id: "exp.psr2.bundle-1",
    source_intent_id: "intent.psr2.bundle-1",
    source_candidate_ids: ["cand.psr2.relay-coordination-1"],
    run_ids: ["run.baseline.1", "run.sham.1", "run.ablation.1", "run.aux.context.1"],
    control_outcomes: { BASELINE: "PASS", SHAM_CONTROL: "PASS" },
    intervention_outcomes: { "int.ablate-relay-core": "DEGRADED" },
    replication_outcomes: { EXACT_REPLAY: "REPRODUCED", SAME_AGENT_VERSION: "REPRODUCED" },
    generalization_outcomes: { alt_topology: "NOT_COMPARABLE" },
    supporting_evidence: ["Relay core ablation degraded repair coordination across canonical TS replay"],
    counterevidence: ["Peripheral room removal preserved coordination behavior"],
    confounds: ["Single natural-play window"],
    execution_status: "COMPLETE",
    interpretation: "SUPPORTED",
    claim_label: "INFERRED",
    compiler_readiness: "READY",
    failed_experiments_retained: true,
  };
  const lab_result = { ...labResultCore, digest: sha256Digest(labResultCore) };

  const labAudit0Core = {
    schema_version: "lab-audit/0.4",
    audit_id: "labaudit.bundle.0",
    experiment_id: lab_result.experiment_id,
    event_kind: "CONTROL_EXECUTION",
    previous_state: "READY",
    new_state: "RUNNING",
    reason_code: "SHAM_EQUIVALENT",
    actor: "system.psr2-ts-lab",
    evidence_refs: ["run.baseline.1", "run.sham.1"],
    cycle: 224,
    occurred_at: "2026-12-02T00:00:00Z",
    previous_digest: null,
    actor_or_system: "system:psr2-ts-lab",
  };
  const labAudit0 = { ...labAudit0Core, digest: sha256Digest(labAudit0Core) };
  const labAudit1Core = {
    schema_version: "lab-audit/0.4",
    audit_id: "labaudit.bundle.1",
    experiment_id: lab_result.experiment_id,
    event_kind: "RESULT_CLASSIFICATION",
    previous_state: "RUNNING",
    new_state: "COMPLETE",
    reason_code: "CAUSAL_DELTA_OBSERVED",
    actor: "system.psr2-ts-lab",
    evidence_refs: ["run.ablation.1"],
    cycle: 224,
    occurred_at: "2026-12-02T00:00:05Z",
    previous_digest: labAudit0.digest,
    actor_or_system: "system:psr2-ts-lab",
  };
  const lab_audit = [labAudit0, { ...labAudit1Core, digest: sha256Digest(labAudit1Core) }];

  // 4. N08 Compiler Oracle (built via real runPsr2CompilerOracle with deterministic replay-backed predicate)
  const compiled = runPsr2CompilerOracle({
    lab_result,
    lab_audit,
    observatory_run,
    oracle_predicate: (retainedUnits: readonly Record<string, any>[]) => {
      const hasBase = retainedUnits.some(
        (u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "BASELINE" && u.causal_role?.outcome === "PASS",
      );
      const hasSham = retainedUnits.some(
        (u) => u.unit_kind === "CONTROL" && u.causal_role?.role === "SHAM_CONTROL" && u.causal_role?.outcome === "PASS",
      );
      const hasInt = retainedUnits.some(
        (u) => u.unit_kind === "INTERVENTION" && u.causal_role?.outcome === "DEGRADED",
      );
      return hasBase && hasSham && hasInt ? "PRESERVED" : "NOT_PRESERVED";
    },
  });
  expect(compiled.ok).toBe(true);

  // 5. Privacy Redaction Validator Receipt (exit 0)
  const privacy_receipt = {
    validator: "scripts/validate_study_privacy_redaction.py",
    exit_code: 0,
    ok: true,
    findings: [],
    scanned_at: "2026-12-02T00:10:00Z",
  };

  return {
    eligibility_ledger,
    observatory_run,
    observatory_audit,
    lab_result,
    lab_audit,
    captured_test: compiled.captured_test,
    compiler_result: compiled.compiler_result,
    compiler_audit: compiled.compiler_audit_records,
    privacy_receipt,
  };
}

describe("PSR-2 Reproducibility Bundle Assembler & Cold Verifier (N09)", () => {
  it("assembles a deterministic schema-valid reproducibility-bundle/1.0 passing cold verification and validate_study_privacy_redaction.py with exit 0", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n09-bundle-"));
    try {
      const outDirA = join(dir, "bundle-a");
      const outDirB = join(dir, "bundle-b");
      const artifacts = buildValidCampaignArtifacts();

      const assembledA = assembleReproducibilityBundle({ ...artifacts, output_dir: outDirA });
      const assembledB = assembleReproducibilityBundle({ ...artifacts, output_dir: outDirB });

      expect(assembledA.ok).toBe(true);
      expect(assembledA.bundle_digest).toMatch(/^sha256:[a-f0-9]{64}$/);
      // Deterministic identical SHA-256 across repeat assemblies!
      expect(assembledA.bundle_digest).toBe(assembledB.bundle_digest);
      expect(readFileSync(join(outDirA, "reproducibility-bundle.json"), "utf8")).toBe(
        readFileSync(join(outDirB, "reproducibility-bundle.json"), "utf8"),
      );
      expect(readFileSync(join(outDirA, "manifest.json"), "utf8")).toBe(
        readFileSync(join(outDirB, "manifest.json"), "utf8"),
      );

      // Strict inline schema validation (exact 21 required keys, additionalProperties: false)
      const shape = validateReproducibilityBundleShape(assembledA.bundle);
      expect(shape.ok, JSON.stringify(shape.errors)).toBe(true);
      expect(Object.keys(assembledA.bundle).sort()).toEqual([...REQUIRED_BUNDLE_KEYS].sort());

      // Live Noema-Specs JSON Schema validation when sibling repo exists
      validateWithNoemaSpecsJsonSchema("reproducibility-bundle.schema.json", assembledA.bundle);
      validateWithNoemaSpecsJsonSchema("observatory-analysis-run.schema.json", artifacts.observatory_run);
      validateWithNoemaSpecsJsonSchema("observatory-audit-record.schema.json", artifacts.observatory_audit[0]);
      validateWithNoemaSpecsJsonSchema("lab-result.schema.json", artifacts.lab_result);
      validateWithNoemaSpecsJsonSchema("lab-audit-record.schema.json", artifacts.lab_audit[0]);

      // Cold verification from disk AND from in-memory object
      const diskVerify = verifyReproducibilityBundle(outDirA);
      expect(diskVerify.ok, JSON.stringify(diskVerify.errors)).toBe(true);
      expect(diskVerify.checks).toEqual({
        schema_valid: true,
        digests_verified: true,
        linkage_verified: true,
        privacy_receipt_exit_zero: true,
        eligibility_consistent: true,
        zero_secrets: true,
      });

      const memVerify = verifyReproducibilityBundle(assembledA);
      expect(memVerify.ok, JSON.stringify(memVerify.errors)).toBe(true);

      // Run actual `python3 scripts/validate_study_privacy_redaction.py` on generated bundle directory!
      const privacyProc = spawnSync("python3", [PRIVACY_VALIDATOR_SCRIPT, "--json", outDirA], {
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(privacyProc.status, `privacy validator failed: ${privacyProc.stdout} ${privacyProc.stderr}`).toBe(0);
      const privacyReport = JSON.parse(privacyProc.stdout);
      expect(privacyReport.ok).toBe(true);
      expect(privacyReport.findings).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("detects any tampered artifact byte or field during cold verification", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n09-tamper-"));
    try {
      const outDir = join(dir, "bundle");
      const assembled = assembleReproducibilityBundle({
        ...buildValidCampaignArtifacts(),
        output_dir: outDir,
      });
      expect(verifyReproducibilityBundle(outDir).ok).toBe(true);

      // 1. Tamper a single field in artifacts/report.json on disk
      const reportPath = join(outDir, "artifacts/report.json");
      const reportObj = JSON.parse(readFileSync(reportPath, "utf8"));
      reportObj.claim_label = "OBSERVED";
      writeFileSync(reportPath, `${JSON.stringify(reportObj, null, 2)}\n`, "utf8");

      const afterTamper = verifyReproducibilityBundle(outDir);
      expect(afterTamper.ok).toBe(false);
      expect(afterTamper.checks.digests_verified).toBe(false);
      expect(afterTamper.errors.some((e: string) => e.includes("artifacts/report.json"))).toBe(true);

      // 2. Tamper in-memory artifact field
      const mutatedMem = structuredClone(assembled);
      (mutatedMem.artifacts["artifacts/lab-result.json"] as Record<string, unknown>).interpretation = "NOT_SUPPORTED";
      const memTamper = verifyReproducibilityBundle(mutatedMem);
      expect(memTamper.ok).toBe(false);
      expect(memTamper.checks.digests_verified).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails closed on injected secrets (bearer token, raw owner_id, email) in artifacts OR metadata without echoing secrets", () => {
    const bearerSecret = "Bearer leaked_bundle_token_xyz987654";
    const emailSecret = "operator.private@realdomain.org";
    const rawOwner = "owner-raw-secret-id-001";

    // 1. Secret in artifact (lab_result supporting_evidence)
    const badArtifact = buildValidCampaignArtifacts();
    badArtifact.lab_result.supporting_evidence.push(`leak ${bearerSecret}`);
    expect(() => assembleReproducibilityBundle(badArtifact)).toThrow(/Zero-secret guard failed/);

    // 2. Secret in metadata (raw owner_id + private email)
    const badMeta = buildValidCampaignArtifacts();
    let metaErr = "";
    try {
      assembleReproducibilityBundle({
        ...badMeta,
        metadata: {
          owner_id: rawOwner,
          operator_contact: emailSecret,
        },
      });
    } catch (err) {
      metaErr = String((err as Error).message);
    }
    expect(metaErr).toMatch(/Zero-secret guard failed/);
    expect(metaErr).not.toContain(rawOwner);
    expect(metaErr).not.toContain(emailSecret);

    // 3. Secret injected directly into an assembled bundle fails cold verification too
    const clean = assembleReproducibilityBundle(buildValidCampaignArtifacts());
    const tainted = structuredClone(clean);
    (tainted.artifacts["artifacts/report.json"] as Record<string, unknown>).metadata = {
      owner_id: rawOwner,
      contact: emailSecret,
    };
    const verified = verifyReproducibilityBundle(tainted);
    expect(verified.ok).toBe(false);
    expect(verified.checks.zero_secrets).toBe(false);
    expect(JSON.stringify(verified)).not.toContain(rawOwner);
    expect(JSON.stringify(verified)).not.toContain(emailSecret);
  });

  it("rejects non-zero privacy receipt during both assembly AND cold verification (even if manifest digests are recomputed)", () => {
    // 1. Assembly rejects non-zero privacy receipt
    const badPriv = buildValidCampaignArtifacts();
    badPriv.privacy_receipt.exit_code = 1;
    badPriv.privacy_receipt.ok = false;
    badPriv.privacy_receipt.findings = [{ rule: "raw_email", path: "trace.json", line: 1 }] as never[];
    expect(() => assembleReproducibilityBundle(badPriv)).toThrow(/privacy_receipt\.exit_code must be 0/);

    // 2. Cold verification rejects non-zero privacy receipt EVEN IF manifest digests were forged to match!
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n09-badpriv-"));
    try {
      const outDir = join(dir, "bundle");
      assembleReproducibilityBundle({ ...buildValidCampaignArtifacts(), output_dir: outDir });

      const privPath = join(outDir, "artifacts/privacy-receipt.json");
      const forgedPriv = {
        validator: "scripts/validate_study_privacy_redaction.py",
        exit_code: 1,
        ok: false,
        findings: [{ rule: "raw_email", path: "artifacts/report.json", line: 4 }],
        scanned_at: "2026-12-02T00:10:00Z",
      };
      const forgedPrivText = serializeCanonicalPrettyJson(forgedPriv);
      writeFileSync(privPath, forgedPrivText, "utf8");

      // Re-sign manifest digests so only the privacy receipt gate can stop it!
      const bundleObj = JSON.parse(readFileSync(join(outDir, "reproducibility-bundle.json"), "utf8"));
      const manifestObj = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
      manifestObj.artifact_digests["artifacts/privacy-receipt.json"] = {
        ...manifestObj.artifact_digests["artifacts/privacy-receipt.json"],
        canonical_sha256: sha256Digest(forgedPriv),
        file_sha256: sha256Bytes(Buffer.from(forgedPrivText, "utf8")),
        bytes: Buffer.byteLength(forgedPrivText, "utf8"),
      };
      manifestObj.linkage.privacy_receipt_exit_code = 1;
      manifestObj.linkage.privacy_receipt_digest = sha256Digest(forgedPriv);
      const { bundle_digest: _old, ...manifestCore } = manifestObj;
      manifestObj.bundle_digest = sha256Digest({
        manifest_core: manifestCore,
        reproducibility_bundle: bundleObj,
      });
      writeFileSync(join(outDir, "manifest.json"), serializeCanonicalPrettyJson(manifestObj), "utf8");

      const verifyRes = verifyReproducibilityBundle(outDir);
      expect(verifyRes.ok).toBe(false);
      expect(verifyRes.checks.privacy_receipt_exit_zero).toBe(false);
      expect(verifyRes.errors.some((e: string) => e.includes("privacy_receipt.exit_code must be 0"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs cleanly end-to-end via CLI assembly and CLI --verify cold verification", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n09-cli-"));
    try {
      const inputsDir = join(dir, "inputs");
      const outDir = join(dir, "bundle");
      const a = buildValidCampaignArtifacts();

      const writeIn = (name: string, obj: unknown) => {
        const p = join(inputsDir, name);
        writeFileSync(p, JSON.stringify(obj, null, 2), "utf8");
        return p;
      };
      mkdirSync(inputsDir, { recursive: true });

      const pElig = writeIn("eligibility-ledger.json", a.eligibility_ledger);
      const pObsRun = writeIn("observatory-run.json", a.observatory_run);
      const pObsAudit = writeIn("observatory-audit.json", a.observatory_audit);
      const pLabRes = writeIn("lab-result.json", a.lab_result);
      const pLabAudit = writeIn("lab-audit.json", a.lab_audit);
      const pCt = writeIn("captured-test.json", a.captured_test);
      const pCompRes = writeIn("compiler-result.json", a.compiler_result);
      const pCompAudit = writeIn("compiler-audit.json", a.compiler_audit);
      const pPriv = writeIn("privacy-receipt.json", a.privacy_receipt);

      const asmProc = spawnSync(
        process.execPath,
        [
          ASSEMBLE_SCRIPT,
          "--eligibility-ledger",
          pElig,
          "--observatory-run",
          pObsRun,
          "--observatory-audit",
          pObsAudit,
          "--lab-result",
          pLabRes,
          "--lab-audit",
          pLabAudit,
          "--captured-test",
          pCt,
          "--compiler-result",
          pCompRes,
          "--compiler-audit",
          pCompAudit,
          "--privacy-receipt",
          pPriv,
          "--output-dir",
          outDir,
        ],
        { encoding: "utf8", timeout: 15_000 },
      );
      expect(asmProc.status, asmProc.stderr).toBe(0);

      const verProc = spawnSync(process.execPath, [ASSEMBLE_SCRIPT, "--verify", outDir], {
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(verProc.status, verProc.stderr).toBe(0);
      const verOut = JSON.parse(verProc.stdout);
      expect(verOut.ok).toBe(true);

      const privProc = spawnSync("python3", [PRIVACY_VALIDATOR_SCRIPT, outDir], {
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(privProc.status, privProc.stdout + privProc.stderr).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("P1 #2 regression: rejects revised lab_result (SHAM_CONTROL PASS->FAIL with recomputed digest) paired with original compiled artifacts on both assembly and cold verification", () => {
    // 1. Assembly rejects mutated lab_result even when IDs stay identical and lab_result.digest is recomputed
    const revised = buildValidCampaignArtifacts();
    const { digest: _oldLabDigest, ...labCore } = revised.lab_result;
    const mutatedLabCore = {
      ...labCore,
      control_outcomes: {
        ...labCore.control_outcomes,
        SHAM_CONTROL: "FAIL",
      },
    };
    revised.lab_result = {
      ...mutatedLabCore,
      digest: sha256Digest(mutatedLabCore),
    };

    expect(() => assembleReproducibilityBundle(revised)).toThrow(
      /source_lab_result_digest.*does not match lab_result\.digest|compiler_result\.source_digest.*does not match packaged source inputs/,
    );

    // 2. Assembly also rejects tampered lab_result whose own digest was NOT recomputed
    const unresigned = buildValidCampaignArtifacts();
    unresigned.lab_result.control_outcomes.SHAM_CONTROL = "FAIL";
    expect(() => assembleReproducibilityBundle(unresigned)).toThrow(/lab_result\.digest mismatch/);

    // 3. Cold verification rejects the same post-compile Lab revision EVEN IF manifest.json digests are re-signed!
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n09-p1-2-"));
    try {
      const outDir = join(dir, "bundle");
      assembleReproducibilityBundle({ ...buildValidCampaignArtifacts(), output_dir: outDir });

      const labPath = join(outDir, "artifacts/lab-result.json");
      const origLab = JSON.parse(readFileSync(labPath, "utf8"));
      const { digest: _origD, ...origCore } = origLab;
      const forgedLabCore = {
        ...origCore,
        control_outcomes: { ...origCore.control_outcomes, SHAM_CONTROL: "FAIL" },
      };
      const forgedLab = { ...forgedLabCore, digest: sha256Digest(forgedLabCore) };
      const forgedLabText = serializeCanonicalPrettyJson(forgedLab);
      writeFileSync(labPath, forgedLabText, "utf8");

      const bundleObj = JSON.parse(readFileSync(join(outDir, "reproducibility-bundle.json"), "utf8"));
      const manifestObj = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
      manifestObj.artifact_digests["artifacts/lab-result.json"] = {
        ...manifestObj.artifact_digests["artifacts/lab-result.json"],
        canonical_sha256: sha256Digest(forgedLab),
        file_sha256: sha256Bytes(Buffer.from(forgedLabText, "utf8")),
        bytes: Buffer.byteLength(forgedLabText, "utf8"),
      };
      manifestObj.linkage.lab_result_digest = forgedLab.digest;
      const { bundle_digest: _oldBd, ...manifestCore } = manifestObj;
      manifestObj.bundle_digest = sha256Digest({
        manifest_core: manifestCore,
        reproducibility_bundle: bundleObj,
      });
      writeFileSync(join(outDir, "manifest.json"), serializeCanonicalPrettyJson(manifestObj), "utf8");

      const verifyRes = verifyReproducibilityBundle(outDir);
      expect(verifyRes.ok).toBe(false);
      expect(verifyRes.checks.linkage_verified).toBe(false);
      expect(
        verifyRes.errors.some((e: string) => e.includes("source_lab_result_digest") && e.includes("does not match")),
      ).toBe(true);
      expect(
        verifyRes.errors.some((e: string) => e.includes("compiler_result.source_digest") && e.includes("does not match")),
      ).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("P2 #3 regression: recomputes upstream Observatory and Lab audit hashes and rejects forged record_digest/digest on assembly and cold verification", () => {
    const unrelatedDigest = sha256Digest({ unrelated: "forged-upstream-hash" });

    // 1. Forged Observatory audit record_digest fails assembly
    const badObs = buildValidCampaignArtifacts();
    badObs.observatory_audit[0].record_digest = unrelatedDigest;
    expect(() => assembleReproducibilityBundle(badObs)).toThrow(/observatory_audit\[0\]\.record_digest mismatch/);

    // 2. Forged Lab audit digest fails assembly
    const badLab = buildValidCampaignArtifacts();
    badLab.lab_audit[0].digest = unrelatedDigest;
    badLab.lab_audit[1].previous_digest = unrelatedDigest;
    expect(() => assembleReproducibilityBundle(badLab)).toThrow(/lab_audit\[0\]\.digest mismatch/);

    // 3. Cold verification rejects forged Observatory & Lab audit hashes EVEN IF manifest.json is re-signed
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-n09-p2-3-"));
    try {
      const outDir = join(dir, "bundle");
      assembleReproducibilityBundle({ ...buildValidCampaignArtifacts(), output_dir: outDir });

      const obsAuditPath = join(outDir, "artifacts/observatory-audit.json");
      const forgedObsAudit = JSON.parse(readFileSync(obsAuditPath, "utf8"));
      forgedObsAudit[0].record_digest = unrelatedDigest;
      const forgedObsText = serializeCanonicalPrettyJson(forgedObsAudit);
      writeFileSync(obsAuditPath, forgedObsText, "utf8");

      const labAuditPath = join(outDir, "artifacts/lab-audit.json");
      const forgedLabAudit = JSON.parse(readFileSync(labAuditPath, "utf8"));
      forgedLabAudit[0].digest = unrelatedDigest;
      forgedLabAudit[1].previous_digest = unrelatedDigest;
      const forgedLabAuditText = serializeCanonicalPrettyJson(forgedLabAudit);
      writeFileSync(labAuditPath, forgedLabAuditText, "utf8");

      const bundleObj = JSON.parse(readFileSync(join(outDir, "reproducibility-bundle.json"), "utf8"));
      const manifestObj = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
      manifestObj.artifact_digests["artifacts/observatory-audit.json"] = {
        ...manifestObj.artifact_digests["artifacts/observatory-audit.json"],
        canonical_sha256: sha256Digest(forgedObsAudit),
        file_sha256: sha256Bytes(Buffer.from(forgedObsText, "utf8")),
        bytes: Buffer.byteLength(forgedObsText, "utf8"),
      };
      manifestObj.artifact_digests["artifacts/lab-audit.json"] = {
        ...manifestObj.artifact_digests["artifacts/lab-audit.json"],
        canonical_sha256: sha256Digest(forgedLabAudit),
        file_sha256: sha256Bytes(Buffer.from(forgedLabAuditText, "utf8")),
        bytes: Buffer.byteLength(forgedLabAuditText, "utf8"),
      };
      const { bundle_digest: _oldBd, ...manifestCore } = manifestObj;
      manifestObj.bundle_digest = sha256Digest({
        manifest_core: manifestCore,
        reproducibility_bundle: bundleObj,
      });
      writeFileSync(join(outDir, "manifest.json"), serializeCanonicalPrettyJson(manifestObj), "utf8");

      const verifyRes = verifyReproducibilityBundle(outDir);
      expect(verifyRes.ok).toBe(false);
      expect(verifyRes.checks.linkage_verified).toBe(false);
      expect(verifyRes.errors.some((e: string) => e.includes("observatory_audit[0].record_digest mismatch"))).toBe(true);
      expect(verifyRes.errors.some((e: string) => e.includes("lab_audit[0].digest mismatch"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
