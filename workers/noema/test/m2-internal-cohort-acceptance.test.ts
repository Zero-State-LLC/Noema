import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enrichEntity } from "../src/actions";
import worker from "../src/index";
import { handleProtocolFrame } from "../src/protocol-ws";
import {
  commandThrottle,
  deviceDecisionThrottle,
  deviceThrottle,
  deviceTokenThrottle,
} from "../src/rate-limit";
import { ACCEPTED_SEALS } from "../src/seal";
import { NoemaWorldDO } from "../src/world-do";
import { WorldSnapshotStorage } from "../src/world-snapshot-storage";
import { presentPlayerIds } from "../src/world-time";
import {
  assertZeroSecretsInReceipt,
  DEFAULT_TEST_WORLD_ID,
  PRODUCTION_WORLD_ID,
  REPO_ROOT,
  resolveNoemaClientSrc,
  resolveNoemaSpecsValidator,
  runM2InternalCohort,
} from "../../../scripts/run_m2_internal_cohort.mjs";

type InternalCohortReceipt = Record<string, unknown>;

/**
 * TypeScript mirror of `Noema-Specs/tools/validate_locked_contracts.py:validate_internal_cohort_receipt`
 * so fail-closed schema validation runs in standalone single-repo CI even without sibling `Noema-Specs`.
 */
function validateInternalCohortReceiptStrict(receipt: InternalCohortReceipt): string[] {
  const errs: string[] = [];
  const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

  if (receipt.receipt_type !== "internal_cohort_acceptance") {
    errs.push("receipt_type must be 'internal_cohort_acceptance'");
  }
  if (receipt.evidence_class !== "INTERNAL_HETEROGENEOUS_COHORT") {
    errs.push("evidence_class must be 'INTERNAL_HETEROGENEOUS_COHORT'");
  }
  if (receipt.external_tier3_claimed !== false) {
    errs.push("external_tier3_claimed must be false");
  }
  if (receipt.system_residents_excluded !== true) {
    errs.push("system_residents_excluded must be true");
  }
  if (receipt.provenance !== "internal_test_world") {
    errs.push("provenance must be 'internal_test_world'");
  }
  for (const field of ["recorded_at", "engine_commit", "client_package"] as const) {
    const val = receipt[field];
    if (typeof val !== "string" || !val.trim()) {
      errs.push(`missing required field: ${field}`);
    }
  }
  if (receipt.world_scope !== "isolated_test_world") {
    errs.push("world_scope must be 'isolated_test_world'");
  }
  const worldId = receipt.world_id;
  if (typeof worldId !== "string" || !worldId.trim()) {
    errs.push("missing required field: world_id");
  } else {
    const wid = worldId.trim().toLowerCase();
    if (wid === PRODUCTION_WORLD_ID || !wid.startsWith("test.") || wid.length <= "test.".length) {
      errs.push("world_id must start with 'test.' and must not target production");
    }
  }
  if ("server_origin" in receipt) {
    const origin = receipt.server_origin;
    if (typeof origin !== "string" || !origin.trim() || origin.toLowerCase().includes("noema.guru")) {
      errs.push("server_origin must be a non-empty non-production origin");
    }
  }
  if (!isInt(receipt.total_controllers) || receipt.total_controllers < 6) {
    errs.push("total_controllers must be >= 6");
  }
  const styles = new Set(Array.isArray(receipt.client_styles) ? receipt.client_styles : []);
  if (!styles.has("official-client") || !styles.has("custom-http-ws")) {
    errs.push("client_styles must include both 'official-client' and 'custom-http-ws'");
  }
  if (!isInt(receipt.delta_cycle) || receipt.delta_cycle < 24) {
    errs.push("delta_cycle must be >= 24");
  }
  if (!isInt(receipt.min_actions_per_player) || receipt.min_actions_per_player < 20) {
    errs.push("min_actions_per_player must be >= 20");
  }
  if (!isInt(receipt.total_actions) || receipt.total_actions < 60) {
    errs.push("total_actions must be >= 60");
  }
  if (!isInt(receipt.protocol_regressions) || receipt.protocol_regressions !== 0) {
    errs.push("protocol_regressions must be 0");
  }
  for (const flag of [
    "reconnect_recovery_verified",
    "meaningful_outcomes_observed",
    "distinct_controller_identities",
    "independent_cognitive_state",
  ] as const) {
    if (receipt[flag] !== true) {
      errs.push(`${flag} must be true`);
    }
  }
  return errs;
}

function detectRealNoemaClient(): string | null {
  try {
    return resolveNoemaClientSrc();
  } catch {
    return null;
  }
}

const CANONICAL_ENGINE = {
  worker,
  NoemaWorldDO,
  WorldSnapshotStorage,
  enrichEntity,
  handleProtocolFrame,
  ACCEPTED_SEALS,
  presentPlayerIds,
  commandThrottle,
  deviceThrottle,
  deviceDecisionThrottle,
  deviceTokenThrottle,
};

const REAL_NOEMA_CLIENT_SRC = detectRealNoemaClient();
const COMMITTED_RECEIPT_PATH = resolve(REPO_ROOT, "docs", "evidence", "m2-internal-cohort-acceptance.json");

describe("ADR-015 / Milestone M2 — Internal Autonomous Population Qualification", () => {
  it("enforces fail-closed receipt schema and zero-secret boundaries", () => {
    const validBase: InternalCohortReceipt = {
      receipt_type: "internal_cohort_acceptance",
      evidence_class: "INTERNAL_HETEROGENEOUS_COHORT",
      external_tier3_claimed: false,
      system_residents_excluded: true,
      provenance: "internal_test_world",
      recorded_at: "2026-12-03T18:00:00Z",
      world_scope: "isolated_test_world",
      world_id: DEFAULT_TEST_WORLD_ID,
      server_origin: "http://127.0.0.1:8787",
      engine_commit: "0594477505944775059447750594477505944775",
      client_package: "noema-client==0.3.4",
      total_controllers: 6,
      client_styles: ["official-client", "custom-http-ws"],
      distinct_controller_identities: true,
      independent_cognitive_state: true,
      delta_cycle: 24,
      min_actions_per_player: 20,
      total_actions: 120,
      protocol_regressions: 0,
      reconnect_recovery_verified: true,
      meaningful_outcomes_observed: true,
    };

    expect(validateInternalCohortReceiptStrict(validBase)).toEqual([]);
    expect(() => assertZeroSecretsInReceipt(validBase, ["supersecret-approver-value"])).not.toThrow();

    // Fail closed on Tier-3 claim, system resident inclusion, production world/origin, or threshold shortfall.
    expect(validateInternalCohortReceiptStrict({ ...validBase, external_tier3_claimed: true }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, system_residents_excluded: false }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, world_id: PRODUCTION_WORLD_ID }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, server_origin: "https://noema.guru" }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, provenance: "production" }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, total_controllers: 5 }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, delta_cycle: 23 }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, min_actions_per_player: 19 }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, protocol_regressions: 1 }).length).toBeGreaterThan(0);
    expect(validateInternalCohortReceiptStrict({ ...validBase, client_styles: ["custom-http-ws"] }).length).toBeGreaterThan(0);

    // Zero-secret scanner fails closed on JWTs, Bearer tokens, or secret field names.
    expect(() =>
      assertZeroSecretsInReceipt({ ...validBase, leaked: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk" }),
    ).toThrow(/Zero-secret guard tripped/);
    expect(() =>
      assertZeroSecretsInReceipt({ ...validBase, access_token: "redacted-but-forbidden-key" }),
    ).toThrow(/Zero-secret guard tripped/);
  });

  it("validates the committed M2 evidence receipt against ADR-015 schema and Noema-Specs readiness validator", () => {
    expect(existsSync(COMMITTED_RECEIPT_PATH)).toBe(true);
    const receipt = JSON.parse(readFileSync(COMMITTED_RECEIPT_PATH, "utf8")) as InternalCohortReceipt;
    expect(validateInternalCohortReceiptStrict(receipt)).toEqual([]);
    expect(() => assertZeroSecretsInReceipt(receipt)).not.toThrow();

    const validatorScript = resolveNoemaSpecsValidator();
    if (validatorScript) {
      const check = spawnSync("python3", [validatorScript, "--internal-cohort", COMMITTED_RECEIPT_PATH], {
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(check.status, `${check.stdout}\n${check.stderr}`).toBe(0);
      expect(check.stdout).toContain("[PASS] ADR-015/M2 (internal_cohort): schema-valid receipt");
    }
  });

  it.skipIf(!REAL_NOEMA_CLIENT_SRC)(
    "executes full 6-Controller heterogeneous cohort (3 real Python noema-client + 3 custom-http-ws) for 24 contiguous cycles on canonical NoemaWorldDO",
    async () => {
      const { receipt, specsValidation } = await runM2InternalCohort({
        cycles: 24,
        worldId: DEFAULT_TEST_WORLD_ID,
        engine: CANONICAL_ENGINE,
        transport: "auto",
      });

      expect(validateInternalCohortReceiptStrict(receipt)).toEqual([]);
      expect(receipt.receipt_type).toBe("internal_cohort_acceptance");
      expect(receipt.evidence_class).toBe("INTERNAL_HETEROGENEOUS_COHORT");
      expect(receipt.external_tier3_claimed).toBe(false);
      expect(receipt.system_residents_excluded).toBe(true);
      expect(receipt.provenance).toBe("internal_test_world");
      expect(receipt.world_scope).toBe("isolated_test_world");
      expect(receipt.world_id).toBe(DEFAULT_TEST_WORLD_ID);
      expect(receipt.total_controllers).toBe(6);
      expect(receipt.client_styles).toEqual(["official-client", "custom-http-ws"]);
      expect(receipt.distinct_controller_identities).toBe(true);
      expect(receipt.independent_cognitive_state).toBe(true);
      expect(receipt.delta_cycle).toBeGreaterThanOrEqual(24);
      expect(receipt.min_actions_per_player).toBeGreaterThanOrEqual(20);
      expect(receipt.total_actions).toBeGreaterThanOrEqual(120);
      expect(receipt.protocol_regressions).toBe(0);
      expect(receipt.reconnect_recovery_verified).toBe(true);
      expect(receipt.meaningful_outcomes_observed).toBe(true);

      // Verify negative production security proofs.
      const prodProof = receipt.production_scope_rejection_proof;
      expect(prodProof.official_client_probe.http_status).toBe(403);
      expect(prodProof.official_client_probe.error_code).toBe("WORLD_FORBIDDEN");
      expect(prodProof.custom_http_ws_probe.http_status).toBe(403);
      expect(prodProof.custom_http_ws_probe.error_code).toBe("WORLD_FORBIDDEN");
      expect(prodProof.production_worker_direct_status).toBe(403);
      expect(prodProof.production_worker_direct_error_code).toBe("WORLD_FORBIDDEN");
      expect(prodProof.production_test_approve_hard_block_status).toBe(404);

      // Verify recovery mechanisms were genuinely exercised.
      const recovery = receipt.recovery_verification as Record<string, { ok?: boolean } | null>;
      expect(recovery.ws_resume_reconnect?.ok).toBe(true);
      expect(recovery.official_idempotency_replay?.ok).toBe(true);
      expect(recovery.custom_idempotency_replay?.ok).toBe(true);
      expect(recovery.official_transient_retry?.ok).toBe(true);
      expect(recovery.custom_transient_retry?.ok).toBe(true);
      expect(recovery.official_controller_restart?.ok).toBe(true);
      expect(recovery.custom_controller_restart?.ok).toBe(true);

      // Verify real world outcomes beyond LOOK/WAIT.
      expect(receipt.world_summary.live_player_count).toBe(6);
      expect(receipt.world_summary.organizations_created).toBeGreaterThanOrEqual(1);
      expect(receipt.world_summary.agreements_formed).toBeGreaterThanOrEqual(1);
      expect(receipt.world_summary.trades_created).toBeGreaterThanOrEqual(1);
      expect(receipt.world_summary.injected_retry_faults_recovered).toBeGreaterThanOrEqual(2);
      expect(receipt.world_summary.ws_connections_opened).toBeGreaterThanOrEqual(5);

      if (specsValidation.ran) {
        expect(specsValidation.exit_code).toBe(0);
        expect(specsValidation.output).toContain("[PASS] ADR-015/M2 (internal_cohort): schema-valid receipt");
      }
    },
    300_000,
  );
});
