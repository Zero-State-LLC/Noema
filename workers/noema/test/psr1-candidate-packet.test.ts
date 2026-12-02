import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  CANDIDATE_PACKET_SCHEMA_VERSION,
  assertZeroSecrets,
  buildPsr1CandidatePacket,
  canonicalJson,
  renderCandidateMarkdown,
  sha256Digest,
  validatePsr1CandidateDeclaration,
  verifyPsr1CandidatePacketDir,
  writePsr1CandidatePacket,
} from "../../../scripts/psr1_candidate_packet.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..", "..");
const CLI_SCRIPT = join(REPO_ROOT, "scripts", "psr1_candidate_packet.mjs");
const PRIVACY_VALIDATOR = join(REPO_ROOT, "scripts", "validate_study_privacy_redaction.py");

const j = (...parts: string[]) => parts.join("");

const tempDirs: string[] = [];

function makeTempDir(prefix = "psr1-n12-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function hex64(seedHex: string): string {
  return `sha256:${seedHex.repeat(Math.ceil(64 / seedHex.length)).slice(0, 64)}`;
}

function makeValidDeclaration() {
  return {
    candidate_id: "psr1-compatibility-at-scale",
    world_id: "world.perihelion-reach-3",
    worker_version_id: "43ac5b4e-134b-4857-932c-b9090b4b673d",
    official_client_pin: "noema-client==0.3.3",
    declared_at: "2026-12-02T12:00:00Z",
    server_origin: "https://noema.guru",
    tracking_issue: "Zero-State-LLC/Noema#1052",
    campaign_date: "2026-12-02",
    controllers: [
      {
        controller_id: "ctrl.psr1.oc1",
        player_id: "player.psr1.oc1",
        integration_path: "official_client",
        client_version: "noema-client==0.3.3",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        operator_org: "Zero State LLC",
        host_isolation_boundary: "host.zs.official-cli-01",
        decision_context_hash: hex64("11a0"),
        shared_host_state: false,
        independent_decision_loop: true,
      },
      {
        controller_id: "ctrl.psr1.oc2",
        player_id: "player.psr1.oc2",
        integration_path: "official_client",
        client_version: "noema-client==0.3.3",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        operator_org: "Zero State LLC",
        host_isolation_boundary: "host.zs.official-lib-02",
        decision_context_hash: hex64("22b1"),
        shared_host_state: false,
        independent_decision_loop: true,
      },
      {
        controller_id: "ctrl.psr1.orin1",
        player_id: "player.psr1.orin1",
        integration_path: "openai_compatible_or_orin",
        client_version: "noema-client==0.3.3+orin-independent-mode/1.0",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        operator_org: "Zero State LLC",
        host_isolation_boundary: "host.orin.worker-01",
        decision_context_hash: hex64("33c2"),
        shared_host_state: false,
        independent_decision_loop: true,
      },
      {
        controller_id: "ctrl.psr1.orin2",
        player_id: "player.psr1.orin2",
        integration_path: "openai_compatible_or_orin",
        client_version: "noema-client==0.3.3+openai-compat/1.0",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        operator_org: "Zero State LLC",
        host_isolation_boundary: "host.orin.worker-02",
        decision_context_hash: hex64("44d3"),
        shared_host_state: false,
        independent_decision_loop: true,
      },
      {
        controller_id: "ctrl.psr1.t3a",
        player_id: "player.psr1.t3a",
        integration_path: "tier3_external",
        integration_style: "framework-adapter",
        client_version: "external-hermes-skill/0.5.0",
        operator_class: "tier-3",
        operator_id: "op.external.northstar",
        operator_org: "Northstar Labs",
        host_isolation_boundary: "host.ext.northstar-01",
        decision_context_hash: hex64("55e4"),
        shared_host_state: false,
        independent_decision_loop: true,
        enrollment_id: "enr.psr1.t3a.001",
      },
      {
        controller_id: "ctrl.psr1.t3b",
        player_id: "player.psr1.t3b",
        integration_path: "tier3_external",
        integration_style: "custom-http-ws",
        client_version: "external-raw-rest-ws/1.3.0",
        operator_class: "tier-3",
        operator_id: "op.external.solstice",
        operator_org: "Solstice Collective",
        host_isolation_boundary: "host.ext.solstice-01",
        decision_context_hash: hex64("66f5"),
        shared_host_state: false,
        independent_decision_loop: true,
        enrollment_id: "enr.psr1.t3b.002",
      },
    ],
    planned_drills: {
      remint_cycles: 2,
      dropout_recovery_count: 1,
      path8_recover_in_window: true,
      path8_pre_eq_post_required: true,
      rate_limit_observation_planned: true,
    },
    target_floors: {
      min_delta_cycle: 24,
      min_actions_per_player: 20,
      min_consequential_acts_per_controller: 3,
      min_total_actions: 60,
      max_protocol_regressions: 0,
    },
    intervention_budget: {
      max_operator_interventions: 4,
      world_reset_forbidden: true,
      outcome_scripting_forbidden: true,
      allowed_classes: ["CONTROL_PLANE", "WORLD_OPERATION", "EXTERNAL_INPUT", "RECOVERY"],
      notes: "Contact ops@example.com for pre-declared window drills only.",
    },
  };
}

function makeValidEnrollments() {
  return [
    {
      receipt_type: "psr1_tier3_enrollment",
      enrollment_id: "enr.psr1.t3a.001",
      recorded_at: "2026-12-02T11:30:00Z",
      operator_tier: 3,
      operator_org: "Northstar Labs",
      server_origin: "https://noema.guru",
      worker_version_id: "43ac5b4e-134b-4857-932c-b9090b4b673d",
      world_id: "world.perihelion-reach-3",
      client_package: "noema-client==0.3.3",
      enrollment_route: "device-code:/connect",
      integration_style: "framework-adapter",
      first_observe_ok: true,
      controller_id: "ctrl.psr1.t3a",
      player_id: "player.psr1.t3a",
      binding_digest: hex64("aa11"),
      approver_amr: "admin_session",
      decision_context_hash: hex64("55e4"),
    },
    {
      receipt_type: "psr1_tier3_enrollment",
      enrollment_id: "enr.psr1.t3b.002",
      recorded_at: "2026-12-02T11:45:00Z",
      operator_tier: 3,
      operator_org: "Solstice Collective",
      server_origin: "https://noema.guru",
      worker_version_id: "43ac5b4e-134b-4857-932c-b9090b4b673d",
      world_id: "world.perihelion-reach-3",
      client_package: "noema-client==0.3.3",
      enrollment_route: "device-code:/connect",
      integration_style: "custom-http-ws",
      first_observe_ok: true,
      controller_id: "ctrl.psr1.t3b",
      player_id: "player.psr1.t3b",
      binding_digest: hex64("bb22"),
      approver_amr: "admin_session",
      decision_context_hash: hex64("66f5"),
    },
  ];
}

function runCandidateCli(args: string[]) {
  const res = spawnSync(process.execPath, [CLI_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  return res;
}

describe("PSR-1 Candidate Packet Generator & Pre-Flight Validator (Slice N12)", () => {
  it("builds deterministic CANDIDATE.md + candidate_manifest.json across repeated runs, passes cold --verify CLI, and passes validate_study_privacy_redaction.py", () => {
    const declA = makeValidDeclaration();
    const enrA = makeValidEnrollments();

    // Reverse input array ordering to prove canonical sorting determinism.
    const declB = makeValidDeclaration();
    declB.controllers = [...declB.controllers].reverse();
    const enrB = [...makeValidEnrollments()].reverse();

    const pktA = buildPsr1CandidatePacket(declA, enrA);
    const pktB = buildPsr1CandidatePacket(declB, enrB);

    expect(pktA.ok, JSON.stringify(pktA.errors)).toBe(true);
    expect(pktB.ok, JSON.stringify(pktB.errors)).toBe(true);
    expect(pktA.manifest?.schema_version).toBe(CANDIDATE_PACKET_SCHEMA_VERSION);
    expect(pktA.candidate_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(pktA.declaration_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(pktA.markdown_digest).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Identical SHA-256 digests and exact rendered outputs across repeated / reordered runs.
    expect(pktA.candidate_digest).toBe(pktB.candidate_digest);
    expect(pktA.declaration_digest).toBe(pktB.declaration_digest);
    expect(pktA.markdown_digest).toBe(pktB.markdown_digest);
    expect(pktA.markdown).toBe(pktB.markdown);
    expect(canonicalJson(pktA.manifest)).toBe(canonicalJson(pktB.manifest));
    expect(renderCandidateMarkdown(pktA)).toBe(pktA.markdown);
    expect(sha256Digest({ a: 1, b: 2 })).toBe(sha256Digest({ b: 2, a: 1 }));

    // Verify key content rendered into CANDIDATE.md.
    expect(pktA.markdown).toContain("psr1-compatibility-at-scale");
    expect(pktA.markdown).toContain("official_client");
    expect(pktA.markdown).toContain("openai_compatible_or_orin");
    expect(pktA.markdown).toContain("tier3_external");
    expect(pktA.markdown).toContain("enr.psr1.t3a.001");
    expect(pktA.markdown).toContain("enr.psr1.t3b.002");
    expect(pktA.markdown).toContain("PRE head == POST head verification required");
    expect(pktA.markdown).toContain(pktA.candidate_digest!);
    expect(
      pktA.manifest?.controllers.every(
        (c: { shared_host_state: boolean | null; independent_decision_loop: boolean | null }) =>
          c.shared_host_state === false && c.independent_decision_loop === true,
      ),
    ).toBe(true);

    // Exercise full CLI build -> cold --verify -> Python privacy redaction validator pipeline.
    const workDir = makeTempDir("psr1-n12-cli-");
    const inputPath = join(workDir, "declaration.json");
    const enrollDir = join(workDir, "enrollments");
    const packetDir1 = join(workDir, "packet-run-1");
    const packetDir2 = join(workDir, "packet-run-2");

    writeFileSync(inputPath, `${JSON.stringify(declA, null, 2)}\n`, "utf8");
    const enrollFile = join(workDir, "enrollments.json");
    writeFileSync(enrollFile, `${JSON.stringify(enrA, null, 2)}\n`, "utf8");

    // Also test --enrollments with a directory of individual JSON files.
    const dirModeWork = makeTempDir("psr1-n12-enrdir-");
    writeFileSync(join(dirModeWork, "t3a.json"), `${JSON.stringify(enrA[0], null, 2)}\n`, "utf8");
    writeFileSync(join(dirModeWork, "t3b.json"), `${JSON.stringify(enrA[1], null, 2)}\n`, "utf8");
    void enrollDir;

    const build1 = runCandidateCli([
      "--input",
      inputPath,
      "--enrollments",
      enrollFile,
      "--output-dir",
      packetDir1,
    ]);
    expect(build1.status, build1.stderr || build1.stdout).toBe(0);
    const build1Json = JSON.parse(build1.stdout) as { ok: boolean; candidate_digest: string };
    expect(build1Json.ok).toBe(true);
    expect(build1Json.candidate_digest).toBe(pktA.candidate_digest);

    const build2 = runCandidateCli([
      "--input",
      inputPath,
      "--enrollments",
      dirModeWork,
      "--output-dir",
      packetDir2,
    ]);
    expect(build2.status, build2.stderr || build2.stdout).toBe(0);

    // Byte-for-byte identical outputs across JSON-file and directory enrollment runs.
    expect(readFileSync(join(packetDir1, "CANDIDATE.md"), "utf8")).toBe(
      readFileSync(join(packetDir2, "CANDIDATE.md"), "utf8"),
    );
    expect(readFileSync(join(packetDir1, "candidate_manifest.json"), "utf8")).toBe(
      readFileSync(join(packetDir2, "candidate_manifest.json"), "utf8"),
    );

    // Cold --verify CLI passes with exit 0.
    const verifyRes = runCandidateCli(["--verify", packetDir1]);
    expect(verifyRes.status, verifyRes.stderr || verifyRes.stdout).toBe(0);
    const verifyJson = JSON.parse(verifyRes.stdout) as {
      ok: boolean;
      digests: { candidate_digest: string; declaration_digest: string; markdown_digest: string };
    };
    expect(verifyJson.ok).toBe(true);
    expect(verifyJson.digests.candidate_digest).toBe(pktA.candidate_digest);
    expect(verifyJson.digests.declaration_digest).toBe(pktA.declaration_digest);
    expect(verifyJson.digests.markdown_digest).toBe(pktA.markdown_digest);

    // Official repo STUDY privacy redaction validator exits 0 with zero findings.
    const privacyOut = execFileSync("python3", [PRIVACY_VALIDATOR, "--json", packetDir1], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const privacyReport = JSON.parse(privacyOut) as { ok: boolean; findings: unknown[] };
    expect(privacyReport.ok).toBe(true);
    expect(privacyReport.findings).toEqual([]);
  });

  it("fails closed on PSR-1:66 independence violations (duplicate decision_context_hash, shared_host_state: true, non-independent loop, duplicate host boundary)", () => {
    // 1. Duplicate decision_context_hash (case-variant hex duplicate too).
    const dupHashDecl = makeValidDeclaration();
    dupHashDecl.controllers[1].decision_context_hash = `sha256:${dupHashDecl.controllers[0].decision_context_hash.slice(7).toUpperCase()}`;
    const dupHashRes = validatePsr1CandidateDeclaration(dupHashDecl, makeValidEnrollments());
    expect(dupHashRes.ok).toBe(false);
    expect(dupHashRes.checks.controller_independence_psr1_66.status).toBe("FAIL");
    expect(dupHashRes.errors.some((e: string) => e.includes("decision_context_hash is duplicated"))).toBe(true);

    // 2. Malformed decision_context_hash (not sha256:<64-hex>).
    const badHashDecl = makeValidDeclaration();
    badHashDecl.controllers[0].decision_context_hash = "sha256:short-not-64-hex";
    const badHashRes = validatePsr1CandidateDeclaration(badHashDecl, makeValidEnrollments());
    expect(badHashRes.ok).toBe(false);
    expect(badHashRes.errors.some((e: string) => e.includes("sha256:<64-hex>"))).toBe(true);

    // 3. shared_host_state: true fails closed.
    const sharedHostDecl = makeValidDeclaration();
    sharedHostDecl.controllers[2].shared_host_state = true;
    const sharedHostRes = buildPsr1CandidatePacket(sharedHostDecl, makeValidEnrollments());
    expect(sharedHostRes.ok).toBe(false);
    expect(sharedHostRes.manifest).toBeNull();
    expect(sharedHostRes.checks.controller_independence_psr1_66.status).toBe("FAIL");
    expect(sharedHostRes.errors.some((e: string) => e.includes("shared_host_state"))).toBe(true);

    // 4. independent_decision_loop: false fails closed.
    const nonIndepLoopDecl = makeValidDeclaration();
    nonIndepLoopDecl.controllers[3].independent_decision_loop = false;
    const nonIndepLoopRes = validatePsr1CandidateDeclaration(nonIndepLoopDecl, makeValidEnrollments());
    expect(nonIndepLoopRes.ok).toBe(false);
    expect(nonIndepLoopRes.errors.some((e: string) => e.includes("independent_decision_loop"))).toBe(true);

    // 5. Duplicate host_isolation_boundary fails closed.
    const dupBoundaryDecl = makeValidDeclaration();
    dupBoundaryDecl.controllers[1].host_isolation_boundary = dupBoundaryDecl.controllers[0].host_isolation_boundary;
    const dupBoundaryRes = validatePsr1CandidateDeclaration(dupBoundaryDecl, makeValidEnrollments());
    expect(dupBoundaryRes.ok).toBe(false);
    expect(dupBoundaryRes.errors.some((e: string) => e.includes("host_isolation_boundary is duplicated"))).toBe(true);
  });

  it("fails closed when any required integration path has < 2 Controllers, Tier-3 has < 2 distinct operators, or linked Tier-3 admin_session enrollments are insufficient/invalid", () => {
    // 1. official_client < 2 (only 1 official_client, 3 openai_compatible_or_orin, 2 tier3_external).
    const underOfficial = makeValidDeclaration();
    underOfficial.controllers[1].integration_path = "openai_compatible_or_orin";
    const underOfficialRes = validatePsr1CandidateDeclaration(underOfficial, makeValidEnrollments());
    expect(underOfficialRes.ok).toBe(false);
    expect(underOfficialRes.checks.cohort_size_and_3path_coverage.status).toBe("FAIL");
    expect(underOfficialRes.errors.some((e: string) => e.includes("official_client"))).toBe(true);

    // 2. openai_compatible_or_orin < 2.
    const underOrin = makeValidDeclaration();
    underOrin.controllers[3].integration_path = "official_client";
    const underOrinRes = validatePsr1CandidateDeclaration(underOrin, makeValidEnrollments());
    expect(underOrinRes.ok).toBe(false);
    expect(underOrinRes.errors.some((e: string) => e.includes("openai_compatible_or_orin"))).toBe(true);

    // 3. tier3_external < 2 (and MCP rejected).
    const mcpDecl = makeValidDeclaration();
    mcpDecl.controllers[5].integration_path = "mcp";
    const mcpRes = validatePsr1CandidateDeclaration(mcpDecl, makeValidEnrollments());
    expect(mcpRes.ok).toBe(false);
    expect(mcpRes.errors.some((e: string) => e.includes("tier3_external"))).toBe(true);

    // 4. Only 1 distinct external Tier-3 operator across the 2 Tier-3 Controllers.
    const singleTier3Op = makeValidDeclaration();
    singleTier3Op.controllers[5].operator_id = singleTier3Op.controllers[4].operator_id;
    singleTier3Op.controllers[5].operator_org = singleTier3Op.controllers[4].operator_org;
    const singleTier3OpRes = validatePsr1CandidateDeclaration(singleTier3Op, makeValidEnrollments());
    expect(singleTier3OpRes.ok).toBe(false);
    expect(singleTier3OpRes.errors.some((e: string) => e.includes("distinct external Tier-3 operators"))).toBe(true);

    // 5. Only 1 Tier-3 enrollment receipt provided (< 2).
    const oneReceiptRes = validatePsr1CandidateDeclaration(makeValidDeclaration(), [makeValidEnrollments()[0]]);
    expect(oneReceiptRes.ok).toBe(false);
    expect(oneReceiptRes.checks.linked_tier3_enrollment_receipts.status).toBe("FAIL");
    expect(oneReceiptRes.errors.some((e: string) => e.includes("missing a linked psr1_tier3_enrollment receipt"))).toBe(true);

    // 6. approver_amr !== "admin_session" rejected.
    const badAmrReceipts = makeValidEnrollments();
    badAmrReceipts[1].approver_amr = "out_of_band_token";
    const badAmrRes = validatePsr1CandidateDeclaration(makeValidDeclaration(), badAmrReceipts);
    expect(badAmrRes.ok).toBe(false);
    expect(badAmrRes.errors.some((e: string) => e.includes("approver_amr must be 'admin_session'"))).toBe(true);

    // 7. Mismatched world_id or missing enrollment_id in Tier-3 receipt rejected.
    const badWorldReceipts = makeValidEnrollments();
    badWorldReceipts[0].world_id = "world.wrong-world";
    badWorldReceipts[1].enrollment_id = "";
    const badWorldRes = validatePsr1CandidateDeclaration(makeValidDeclaration(), badWorldReceipts);
    expect(badWorldRes.ok).toBe(false);
    expect(badWorldRes.errors.some((e: string) => e.includes("does not match candidate world_id"))).toBe(true);
    expect(badWorldRes.errors.some((e: string) => e.includes("enrollment_id must be a non-empty string"))).toBe(true);
  });

  it("fails closed when planned resilience drills, target floors, or intervention budget guardrails are violated", () => {
    // 1. remint_cycles < 2 and missing Path 8 recover.
    const weakDrills = makeValidDeclaration();
    weakDrills.planned_drills.remint_cycles = 1;
    weakDrills.planned_drills.path8_recover_in_window = false;
    weakDrills.planned_drills.rate_limit_observation_planned = false;
    weakDrills.planned_drills.dropout_recovery_count = 0;
    const weakDrillsRes = validatePsr1CandidateDeclaration(weakDrills, makeValidEnrollments());
    expect(weakDrillsRes.ok).toBe(false);
    expect(weakDrillsRes.checks.planned_resilience_drills.status).toBe("FAIL");
    expect(weakDrillsRes.errors.some((e: string) => e.includes("remint_cycles"))).toBe(true);
    expect(weakDrillsRes.errors.some((e: string) => e.includes("path8_recover_in_window"))).toBe(true);
    expect(weakDrillsRes.errors.some((e: string) => e.includes("dropout_recovery_count"))).toBe(true);
    expect(weakDrillsRes.errors.some((e: string) => e.includes("rate_limit_observation_planned"))).toBe(true);

    // 2. Weak deep-time / action floors.
    const weakFloors = makeValidDeclaration();
    weakFloors.target_floors.min_delta_cycle = 12;
    weakFloors.target_floors.min_actions_per_player = 10;
    weakFloors.target_floors.min_consequential_acts_per_controller = 2;
    weakFloors.target_floors.min_total_actions = 40;
    const weakFloorsRes = validatePsr1CandidateDeclaration(weakFloors, makeValidEnrollments());
    expect(weakFloorsRes.ok).toBe(false);
    expect(weakFloorsRes.checks.target_deep_time_floors.status).toBe("FAIL");
    expect(weakFloorsRes.errors.some((e: string) => e.includes("min_delta_cycle"))).toBe(true);
    expect(weakFloorsRes.errors.some((e: string) => e.includes("min_actions_per_player"))).toBe(true);
    expect(weakFloorsRes.errors.some((e: string) => e.includes("min_consequential_acts_per_controller"))).toBe(true);
    expect(weakFloorsRes.errors.some((e: string) => e.includes("min_total_actions"))).toBe(true);

    // 3. world_reset_forbidden: false or outcome_scripting_forbidden: false or negative budget.
    const badBudget = makeValidDeclaration();
    badBudget.intervention_budget.world_reset_forbidden = false;
    badBudget.intervention_budget.outcome_scripting_forbidden = false;
    badBudget.intervention_budget.max_operator_interventions = -1;
    const badBudgetRes = validatePsr1CandidateDeclaration(badBudget, makeValidEnrollments());
    expect(badBudgetRes.ok).toBe(false);
    expect(badBudgetRes.checks.intervention_budget.status).toBe("FAIL");
    expect(badBudgetRes.errors.some((e: string) => e.includes("world_reset_forbidden"))).toBe(true);
    expect(badBudgetRes.errors.some((e: string) => e.includes("outcome_scripting_forbidden"))).toBe(true);
    expect(badBudgetRes.errors.some((e: string) => e.includes("max_operator_interventions"))).toBe(true);
  });

  it("fails closed on secret, PII, and host-path injection in declaration, enrollments, or filenames without echoing the secret", () => {
    const secretCases: Array<{ name: string; secretValue: string; inject: (d: Record<string, unknown>, e: Record<string, unknown>[]) => void }> = [
      {
        name: "bearer_token",
        secretValue: j("Bearer ", "live_secret_tok_9876543210"),
        inject: (d) => {
          (d.intervention_budget as Record<string, unknown>).notes = j("Auth header Bearer ", "live_secret_tok_9876543210");
        },
      },
      {
        name: "nma_token",
        secretValue: j("nma", "_", "A1b2C3d4E5f6g7h8"),
        inject: (_d, e) => {
          e[0].note = j("minted ", "nma", "_", "A1b2C3d4E5f6g7h8");
        },
      },
      {
        name: "openai_sk_key",
        secretValue: j("sk", "-", "proj-AbCdEf1234567890"),
        inject: (d) => {
          ((d.controllers as Record<string, unknown>[])[2]).notes = j("key ", "sk", "-", "proj-AbCdEf1234567890");
        },
      },
      {
        name: "github_ghp_token",
        secretValue: j("ghp", "_", "abcdefghij1234567890"),
        inject: (_d, e) => {
          e[1].operator_org = j("Org ", "ghp", "_", "abcdefghij1234567890");
        },
      },
      {
        name: "jwt_token",
        secretValue: j("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue99"),
        inject: (d) => {
          (d.intervention_budget as Record<string, unknown>).notes = j("eyJ", "hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue99");
        },
      },
      {
        name: "raw_owner_id_key",
        secretValue: "owner_sensitive_alpha_99",
        inject: (_d, e) => {
          e[0].owner_id = "owner_sensitive_alpha_99";
        },
      },
      {
        name: "password_assignment",
        secretValue: j("super_secret_pw_", "hunter299"),
        inject: (d) => {
          (d.intervention_budget as Record<string, unknown>).notes = j("password=", "super_secret_pw_", "hunter299");
        },
      },
      {
        name: "private_email",
        secretValue: j("alice.private", "@stealth-corp.io"),
        inject: (_d, e) => {
          e[0].contact = j("alice.private", "@stealth-corp.io");
        },
      },
      {
        name: "linux_host_path",
        secretValue: j("/home/", "alice/private-keys/id_ed25519"),
        inject: (d) => {
          ((d.controllers as Record<string, unknown>[])[0]).notes = j("stored at /home/", "alice/private-keys/id_ed25519");
        },
      },
      {
        name: "macos_host_path",
        secretValue: j("/Users/", "bob/Documents/noema-cred.json"),
        inject: (_d, e) => {
          e[1].host_note = j("/Users/", "bob/Documents/noema-cred.json");
        },
      },
    ];

    for (const sc of secretCases) {
      const decl = makeValidDeclaration() as Record<string, unknown>;
      const enrs = makeValidEnrollments() as Record<string, unknown>[];
      sc.inject(decl, enrs);

      const res = buildPsr1CandidatePacket(decl, enrs);
      expect(res.ok, `expected secret rejection for ${sc.name}`).toBe(false);
      expect(res.status, `expected REJECTED_SECRET_LEAK for ${sc.name}`).toBe("REJECTED_SECRET_LEAK");
      expect(res.manifest, `manifest must be null for ${sc.name}`).toBeNull();
      expect(res.markdown, `markdown must be null for ${sc.name}`).toBeNull();

      const serializedResult = JSON.stringify(res);
      expect(serializedResult, `secret value leaked in result for ${sc.name}`).not.toContain(sc.secretValue);

      expect(() => assertZeroSecrets({ decl, enrs }, "$.test")).toThrow();
      try {
        assertZeroSecrets({ decl, enrs }, "$.test");
      } catch (err) {
        const msg = String((err as Error).message);
        expect(msg, `secret value leaked in assertZeroSecrets error for ${sc.name}`).not.toContain(sc.secretValue);
      }
    }

    // Allowed placeholder email on users.noreply.github.com must NOT fail secret guard.
    const cleanPlaceholderDecl = makeValidDeclaration();
    cleanPlaceholderDecl.intervention_budget.notes = "Reviewers: dev@users.noreply.github.com and ops@example.com";
    expect(buildPsr1CandidatePacket(cleanPlaceholderDecl, makeValidEnrollments()).ok).toBe(true);

    // Sensitive filename in --enrollments fails closed via CLI (exit 2) without writing output files.
    const workDir = makeTempDir("psr1-n12-secret-file-");
    const inputPath = join(workDir, "declaration.json");
    const badEnrFile = join(workDir, j("secret_", "token_receipt.json"));
    const outDir = join(workDir, "should-not-exist");
    writeFileSync(inputPath, `${JSON.stringify(makeValidDeclaration(), null, 2)}\n`, "utf8");
    writeFileSync(badEnrFile, `${JSON.stringify(makeValidEnrollments(), null, 2)}\n`, "utf8");

    const cliRes = runCandidateCli([
      "--input",
      inputPath,
      "--enrollments",
      badEnrFile,
      "--output-dir",
      outDir,
    ]);
    expect(cliRes.status).toBe(2);
    const cliJson = JSON.parse(cliRes.stdout) as { ok: boolean; status: string };
    expect(cliJson.ok).toBe(false);
    expect(cliJson.status).toBe("REJECTED_SECRET_LEAK");
    expect(cliRes.stdout).not.toContain("secret_token_receipt");
  });

  it("cold verifier rejects tampered CANDIDATE.md, mutated candidate_manifest.json, missing files, and post-build secret injection", () => {
    const packet = buildPsr1CandidatePacket(makeValidDeclaration(), makeValidEnrollments());
    expect(packet.ok).toBe(true);

    // 1. Tampered CANDIDATE.md fails both programmatic verifier and --verify CLI.
    const tamperMdDir = makeTempDir("psr1-n12-tamper-md-");
    writePsr1CandidatePacket(packet, tamperMdDir);
    expect(verifyPsr1CandidatePacketDir(tamperMdDir).ok).toBe(true);

    const mdPath = join(tamperMdDir, "CANDIDATE.md");
    const origMd = readFileSync(mdPath, "utf8");
    writeFileSync(mdPath, `${origMd}\n<!-- tampered -->\n`, "utf8");

    const tamperMdVerify = verifyPsr1CandidatePacketDir(tamperMdDir);
    expect(tamperMdVerify.ok).toBe(false);
    expect(tamperMdVerify.errors.some((e: string) => e.includes("markdown_digest mismatch"))).toBe(true);
    expect(runCandidateCli(["--verify", tamperMdDir]).status).toBe(1);

    // 2. Mutated candidate_manifest.json fails both programmatic verifier and --verify CLI.
    const tamperJsonDir = makeTempDir("psr1-n12-tamper-json-");
    writePsr1CandidatePacket(packet, tamperJsonDir);
    const manifestPath = join(tamperJsonDir, "candidate_manifest.json");
    const mutatedManifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
    (mutatedManifest.intervention_budget as Record<string, unknown>).max_operator_interventions = 99;
    writeFileSync(manifestPath, `${JSON.stringify(mutatedManifest, null, 2)}\n`, "utf8");

    const tamperJsonVerify = verifyPsr1CandidatePacketDir(tamperJsonDir);
    expect(tamperJsonVerify.ok).toBe(false);
    expect(tamperJsonVerify.errors.some((e: string) => e.includes("declaration_digest mismatch"))).toBe(true);
    expect(runCandidateCli(["--verify", tamperJsonDir]).status).toBe(1);

    // 3. Post-build secret injection into packet dir returns REJECTED_SECRET_LEAK (CLI exit 2) without echoing secret.
    const secretDir = makeTempDir("psr1-n12-tamper-secret-");
    writePsr1CandidatePacket(packet, secretDir);
    const leakedToken = j("nma", "_", "postbuildleak9999");
    writeFileSync(join(secretDir, "CANDIDATE.md"), `${origMd}\n${leakedToken}\n`, "utf8");

    const secretVerifyCli = runCandidateCli(["--verify", secretDir]);
    expect(secretVerifyCli.status).toBe(2);
    expect(secretVerifyCli.stdout).not.toContain(leakedToken);
    expect((JSON.parse(secretVerifyCli.stdout) as { status: string }).status).toBe("REJECTED_SECRET_LEAK");

    // 4. Missing CANDIDATE.md fails closed.
    const missingFileDir = makeTempDir("psr1-n12-missing-");
    writePsr1CandidatePacket(packet, missingFileDir);
    unlinkSync(join(missingFileDir, "CANDIDATE.md"));
    const missingVerify = verifyPsr1CandidatePacketDir(missingFileDir);
    expect(missingVerify.ok).toBe(false);
    expect(missingVerify.errors.some((e: string) => e.includes("missing required file: CANDIDATE.md"))).toBe(true);
  });

  it("regression (Codex P1): redacts credential-bearing filenames in verifyPsr1CandidatePacketDir and --verify CLI output (with and without manifest)", () => {
    const packet = buildPsr1CandidatePacket(makeValidDeclaration(), makeValidEnrollments());
    expect(packet.ok).toBe(true);

    const credA = j("sk", "-proj-secret-123456");
    const credB = j("nma", "_abc123456");
    const credC = j("sk", "-proj-bare-998877");
    const credDir = j("nma", "_nested_dir_7766");

    // Case 1: Packet directory WITH valid manifest + credential-bearing files.
    const withManifestDir = makeTempDir("psr1-n12-credname-manifest-");
    writePsr1CandidatePacket(packet, withManifestDir);
    writeFileSync(join(withManifestDir, `${credA}.txt`), "clean body\n", "utf8");
    writeFileSync(join(withManifestDir, `bearer_token_${credB}.json`), "{}\n", "utf8");

    const resWithManifest = verifyPsr1CandidatePacketDir(withManifestDir);
    expect(resWithManifest.ok).toBe(false);
    expect(resWithManifest.status).toBe("REJECTED_SECRET_LEAK");
    const serializedWithManifest = JSON.stringify(resWithManifest);
    expect(serializedWithManifest).not.toContain(credA);
    expect(serializedWithManifest).not.toContain(credB);

    const cliWithManifest = runCandidateCli(["--verify", withManifestDir]);
    expect(cliWithManifest.status).toBe(2);
    expect(cliWithManifest.stdout).not.toContain(credA);
    expect(cliWithManifest.stdout).not.toContain(credB);
    expect(cliWithManifest.stderr).not.toContain(credA);
    expect(cliWithManifest.stderr).not.toContain(credB);

    // Case 2: Bare directory WITHOUT manifest + credential-bearing file and nested credential-bearing directory.
    const bareDir = makeTempDir("psr1-n12-credname-bare-");
    writeFileSync(join(bareDir, `${credC}.txt`), "body\n", "utf8");
    const nestedCredDir = join(bareDir, credDir);
    mkdirSync(nestedCredDir, { recursive: true });
    writeFileSync(join(nestedCredDir, "note.txt"), `leak ${credC}\n`, "utf8");

    const resBare = verifyPsr1CandidatePacketDir(bareDir);
    expect(resBare.ok).toBe(false);
    expect(resBare.status).toBe("REJECTED_SECRET_LEAK");
    const serializedBare = JSON.stringify(resBare);
    expect(serializedBare).not.toContain(credC);
    expect(serializedBare).not.toContain(credDir);

    const cliBare = runCandidateCli(["--verify", bareDir]);
    expect(cliBare.status).toBe(2);
    expect(cliBare.stdout).not.toContain(credC);
    expect(cliBare.stdout).not.toContain(credDir);
    expect(cliBare.stderr).not.toContain(credC);
    expect(cliBare.stderr).not.toContain(credDir);
  });

  it("regression (Codex P2): rejects duplicate receipt operator_org even when declared Tier-3 operator_ids differ, and rejects operator_org contradictions", () => {
    // Case 1: Second Tier-3 receipt shares operator_org with first receipt while declared operator_ids differ.
    const sharedOrgReceipts = makeValidEnrollments();
    sharedOrgReceipts[1].operator_org = sharedOrgReceipts[0].operator_org;
    const sharedOrgRes = validatePsr1CandidateDeclaration(makeValidDeclaration(), sharedOrgReceipts);
    expect(sharedOrgRes.ok).toBe(false);
    expect(sharedOrgRes.checks.linked_tier3_enrollment_receipts.status).toBe("FAIL");
    expect(
      sharedOrgRes.errors.some((e: string) => e.includes("operator_org")),
    ).toBe(true);

    // Case 2: Even if controllers omit operator_org and keep distinct operator_ids, two receipts sharing operator_org MUST fail.
    const omittedOrgDecl = makeValidDeclaration();
    delete (omittedOrgDecl.controllers[4] as { operator_org?: string }).operator_org;
    delete (omittedOrgDecl.controllers[5] as { operator_org?: string }).operator_org;
    const omittedOrgRes = validatePsr1CandidateDeclaration(omittedOrgDecl, sharedOrgReceipts);
    expect(omittedOrgRes.ok).toBe(false);
    expect(omittedOrgRes.checks.linked_tier3_enrollment_receipts.status).toBe("FAIL");
    expect(
      omittedOrgRes.errors.some((e: string) => e.includes("distinct external Tier-3 operator_org")),
    ).toBe(true);

    // Case 3: Contradictory operator_org between receipt and declared Controller fails closed.
    const mismatchOrgReceipts = makeValidEnrollments();
    mismatchOrgReceipts[1].operator_org = "Unrelated External Org";
    const mismatchOrgRes = validatePsr1CandidateDeclaration(makeValidDeclaration(), mismatchOrgReceipts);
    expect(mismatchOrgRes.ok).toBe(false);
    expect(
      mismatchOrgRes.errors.some((e: string) => e.includes("does not match declared Controller operator_org")),
    ).toBe(true);

    // Case 4: Valid receipts with distinct operator_org still pass when controllers omit operator_org and cold-verify cleanly.
    const validOmittedOrgPkt = buildPsr1CandidatePacket(omittedOrgDecl, makeValidEnrollments());
    expect(validOmittedOrgPkt.ok, JSON.stringify(validOmittedOrgPkt.errors)).toBe(true);
    const omittedOrgDir = makeTempDir("psr1-n12-omitted-org-");
    writePsr1CandidatePacket(validOmittedOrgPkt, omittedOrgDir);
    expect(verifyPsr1CandidatePacketDir(omittedOrgDir).ok).toBe(true);
  });

  it("regression (Codex P2): rejects non-boolean and non-true path8_pre_eq_post_required declarations ('false', 0, null, false, 'true', 1)", () => {
    for (const badVal of ["false", 0, null, false, "true", 1] as unknown[]) {
      const decl = makeValidDeclaration();
      (decl.planned_drills as Record<string, unknown>).path8_pre_eq_post_required = badVal;
      const res = validatePsr1CandidateDeclaration(decl, makeValidEnrollments());
      expect(res.ok, `expected ok=false for path8_pre_eq_post_required=${String(badVal)}`).toBe(false);
      expect(res.status, `expected FAIL for path8_pre_eq_post_required=${String(badVal)}`).toBe("FAIL");
      expect(res.checks.planned_resilience_drills.status).toBe("FAIL");
      expect(
        res.errors.some((e: string) => e.includes("path8_pre_eq_post_required")),
        `expected error mentioning path8_pre_eq_post_required for ${String(badVal)}`,
      ).toBe(true);

      const pkt = buildPsr1CandidatePacket(decl, makeValidEnrollments());
      expect(pkt.ok).toBe(false);
      expect(pkt.manifest).toBeNull();
    }

    // Omitting path8_pre_eq_post_required (undefined) when path8_recover_in_window=true remains valid and cold-verifies.
    const omittedFlagDecl = makeValidDeclaration();
    delete (omittedFlagDecl.planned_drills as { path8_pre_eq_post_required?: boolean }).path8_pre_eq_post_required;
    const omittedFlagPkt = buildPsr1CandidatePacket(omittedFlagDecl, makeValidEnrollments());
    expect(omittedFlagPkt.ok, JSON.stringify(omittedFlagPkt.errors)).toBe(true);
    const omittedFlagDir = makeTempDir("psr1-n12-omitted-prepost-");
    writePsr1CandidatePacket(omittedFlagPkt, omittedFlagDir);
    expect(verifyPsr1CandidatePacketDir(omittedFlagDir).ok).toBe(true);
  });
});
