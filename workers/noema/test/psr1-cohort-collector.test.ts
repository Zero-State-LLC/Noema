import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  collectPsr1Cohort,
  scanForSecrets,
  validateSpecsCohortSummary,
} from "../../../scripts/psr1_cohort_collector.mjs";

const COLLECTOR_SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../scripts/psr1_cohort_collector.mjs",
);

function makeValidCohortInput(overrides: Record<string, unknown> = {}) {
  return {
    world_id: "world.perihelion-reach-3",
    worker_version_id: "43ac5b4e-134b-4857-932c-b9090b4b673d",
    expected_client_version: "noema-client==0.3.2",
    recorded_at: "2026-12-02T08:00:00Z",
    start_cycle: 100,
    end_cycle: 124,
    controllers: [
      {
        controller_id: "ctrl.oc.1",
        player_id: "player.oc1",
        integration_path: "official-client",
        client_version: "noema-client==0.3.2",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        decision_context_hash: "sha256:ctx-oc-1",
        consequential_acts: 6,
        total_actions: 24,
        start_cycle: 100,
        end_cycle: 124,
      },
      {
        controller_id: "ctrl.oc.2",
        player_id: "player.oc2",
        integration_path: "official-client",
        client_version: "noema-client==0.3.2",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        decision_context_hash: "sha256:ctx-oc-2",
        consequential_acts: 5,
        total_actions: 22,
        start_cycle: 100,
        end_cycle: 124,
      },
      {
        controller_id: "ctrl.fa.1",
        player_id: "player.fa1",
        integration_path: "framework-adapter",
        client_version: "noema-client==0.3.2+openai-adapter/1.0",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        decision_context_hash: "sha256:ctx-fa-1",
        consequential_acts: 6,
        total_actions: 23,
        start_cycle: 100,
        end_cycle: 124,
      },
      {
        controller_id: "ctrl.fa.2",
        player_id: "player.fa2",
        integration_path: "framework-adapter",
        client_version: "noema-client==0.3.2+openai-adapter/1.0",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        decision_context_hash: "sha256:ctx-fa-2",
        consequential_acts: 5,
        total_actions: 21,
        start_cycle: 100,
        end_cycle: 124,
      },
      {
        controller_id: "ctrl.t3.1",
        player_id: "player.t3a",
        integration_path: "custom-http-ws",
        client_version: "external-hermes-skill/0.4.0",
        operator_class: "tier-3",
        operator_id: "op.ext.alpha",
        decision_context_hash: "sha256:ctx-t3-1",
        consequential_acts: 7,
        total_actions: 25,
        start_cycle: 100,
        end_cycle: 124,
      },
      {
        controller_id: "ctrl.t3.2",
        player_id: "player.t3b",
        integration_path: "custom-http-ws",
        client_version: "external-raw-rest-ws/1.2.0",
        operator_class: "tier-3",
        operator_id: "op.ext.beta",
        decision_context_hash: "sha256:ctx-t3-2",
        consequential_acts: 6,
        total_actions: 24,
        start_cycle: 100,
        end_cycle: 124,
      },
    ],
    remint_rebind_cycles: [
      {
        controller_id: "ctrl.fa.1",
        previous_session_id: "sess.fa1old0001",
        new_session_id: "sess.fa1new0002",
        rebind_verified: true,
        post_rebind_action_ok: true,
        cycle: 106,
      },
      {
        controller_id: "ctrl.t3.1",
        previous_session_id: "sess.t31old0001",
        new_session_id: "sess.t31new0002",
        rebind_verified: true,
        post_rebind_action_ok: true,
        cycle: 114,
      },
    ],
    presence_dropout_recoveries: [
      {
        controller_id: "ctrl.t3.2",
        player_id: "player.t3b",
        dropout_observed: true,
        recovered: true,
        pre_dropout_present_count: 6,
        during_dropout_present_count: 5,
        post_recovery_present_count: 6,
        dropout_kind: "idle_timeout",
        cycle: 110,
      },
    ],
    path8_recover_checks: [
      {
        in_window: true,
        recover_ok: true,
        cycle: 112,
        pre_head: {
          world_id: "world.perihelion-reach-3",
          sequence: 412,
          cycle: 112,
          revision: 48,
          state_digest: "sha256:head-412",
        },
        post_head: {
          world_id: "world.perihelion-reach-3",
          sequence: 412,
          cycle: 112,
          revision: 48,
          state_digest: "sha256:head-412",
        },
      },
    ],
    contention_digests: [
      {
        digest: "sha256:contention-relay-core-105",
        target_id: "entity.relay-core",
        cycle: 105,
        actions: [
          {
            controller_id: "ctrl.oc.1",
            integration_path: "official-client",
            action_type: "HARVEST",
            sequence: 301,
            event_id: "evt.301",
          },
          {
            controller_id: "ctrl.fa.1",
            integration_path: "framework-adapter",
            action_type: "REPAIR",
            sequence: 302,
            event_id: "evt.302",
          },
          {
            controller_id: "ctrl.t3.1",
            integration_path: "custom-http-ws",
            action_type: "REPAIR",
            sequence: 303,
            event_id: "evt.303",
          },
        ],
      },
    ],
    observed_gateway_limits: [
      {
        status_code: 429,
        limit_scope: "per_controller_burst",
        controller_id: "ctrl.t3.1",
        retry_after_s: 2,
        remaining: 0,
        limit: 30,
        note: "observed during contention burst",
      },
    ],
    census_windows: [
      {
        label: "census-mid-window",
        source: "labeled_world_census",
        cycle: 112,
        present_player_ids: [
          "player.oc1",
          "player.oc2",
          "player.fa1",
          "player.fa2",
          "player.t3a",
          "player.t3b",
        ],
      },
    ],
    protocol_regressions: 0,
    ...overrides,
  };
}

describe("PSR-1 Cohort Collector (P07)", () => {
  it("compiles a valid 6-controller 3-path cohort passing both PSR-1 scenario and Specs #422 validators", () => {
    const result = collectPsr1Cohort(makeValidCohortInput());
    expect(result.ok).toBe(true);
    expect(result.status).toBe("PASS");
    expect(result.psr1_scenario_ok).toBe(true);
    expect(result.specs_validator_ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.secret_scan.clean).toBe(true);

    const summary = result.psr1_cohort_summary!;
    expect(validateSpecsCohortSummary(summary)).toEqual([]);
    expect(summary).toMatchObject({
      receipt_type: "psr1_cohort_summary",
      total_controllers: 6,
      non_first_party_controllers: 2,
      non_first_party_styles: ["custom-http-ws", "framework-adapter"],
      tier3_operators: 2,
      delta_cycle: 24,
      min_actions_per_player: 21,
      total_actions: 139,
      protocol_regressions: 0,
      min_consequential_acts_per_controller: 5,
      remint_rebind_cycles: 2,
      presence_dropout_recoveries: 1,
      path8_recover_pre_eq_post: 1,
      cross_path_consequential_contentions: 1,
      excluded_shared_context_controllers: 0,
    });

    const pack = result.evidence_pack!;
    expect(pack.controller_rows).toHaveLength(6);
    expect(pack.observed_gateway_limits.contract_status).toBe("OBSERVED_EVIDENCE_NOT_CONTRACT");
    expect(pack.observed_gateway_limits.count).toBe(1);
    expect(pack.honest_markings.dedicated_recovery_receipts.status).toBe("NOT_COMPUTABLE");
    expect(pack.evidence_pack_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(summary.summary_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("excludes controllers sharing a decision_context_hash fail-closed and marks them honestly", () => {
    const input = makeValidCohortInput();
    input.controllers[1].decision_context_hash = input.controllers[0].decision_context_hash;

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.psr1_scenario_ok).toBe(false);
    expect(result.specs_validator_ok).toBe(false);
    expect(result.psr1_cohort_summary!.total_controllers).toBe(4);
    expect(result.psr1_cohort_summary!.excluded_shared_context_controllers).toBe(2);

    const excluded = result.evidence_pack!.controller_rows.filter((r) => !r.included_in_cohort);
    expect(excluded).toHaveLength(2);
    expect(excluded.map((r) => r.controller_id)).toEqual(["ctrl.oc.1", "ctrl.oc.2"]);
    expect(excluded.every((r) => r.exclusion_reason === "shared_decision_context_hash")).toBe(true);
    expect(excluded.every((r) => r.deviation_note?.includes("shares decision_context_hash"))).toBe(true);
    expect(result.evidence_pack!.psr1_floor_checks.concurrent_controllers.status).toBe("FAIL");
    expect(result.evidence_pack!.psr1_floor_checks.integration_path_official_client.status).toBe("FAIL");
  });

  it("fails when any integration path has fewer than 2 independent Controllers or uses excluded MCP", () => {
    const input = makeValidCohortInput();
    input.controllers[5].integration_path = "mcp";

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.evidence_pack!.psr1_floor_checks.integration_path_custom_http_ws.status).toBe("FAIL");
    expect(result.evidence_pack!.controller_rows[5].included_in_cohort).toBe(false);
    expect(result.evidence_pack!.controller_rows[5].exclusion_reason).toBe("unsupported_integration_path");
  });

  it("fails when Tier-3 operators are absent even if 6 controllers exist across 3 paths", () => {
    const input = makeValidCohortInput();
    input.controllers[4].operator_class = "first-party";
    input.controllers[5].operator_class = "first-party";

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.psr1_cohort_summary!.tier3_operators).toBe(0);
    expect(result.psr1_cohort_summary!.non_first_party_controllers).toBe(0);
    expect(result.evidence_pack!.psr1_floor_checks.tier3_controllers.status).toBe("FAIL");
    expect(result.evidence_pack!.psr1_floor_checks.tier3_operators.status).toBe("FAIL");
    expect(result.specs_validator_errors).toContain("tier3_operators must be >= 1");
    expect(result.specs_validator_errors).toContain("non_first_party_controllers must be >= 2");
  });

  it("marks Tier-3 cushion controllers sharing an operator_id as not separately operated and marks off-pin first-party versions", () => {
    const input = makeValidCohortInput();
    input.controllers[5].operator_id = "op.ext.alpha"; // same external operator as ctrl.t3.1
    input.controllers[0].client_version = "noema-client==0.1.22"; // off-pin first-party

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(true);
    expect(result.psr1_cohort_summary!.tier3_operators).toBe(1);
    const t3Rows = result.evidence_pack!.controller_rows.filter((r) => r.operator_class === "tier-3");
    expect(t3Rows.every((r) => r.separately_operated === false)).toBe(true);
    expect(result.evidence_pack!.controller_rows[0].deviation_note).toContain("off-pin client_version");
  });

  it("fails when remint/rebind cycles < 2 or session_id does not rotate", () => {
    const input = makeValidCohortInput();
    input.remint_rebind_cycles[1].new_session_id = input.remint_rebind_cycles[1].previous_session_id;

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.evidence_pack!.psr1_floor_checks.remint_rebind_cycles.status).toBe("FAIL");
    expect(result.evidence_pack!.remint_rebind_summary.valid_count).toBe(1);
    expect(result.evidence_pack!.remint_rebind_summary.invalid[0].reason).toBe("session_id_did_not_rotate");
  });

  it("fails when presence dropout recovery is missing or inconsistent", () => {
    const input = makeValidCohortInput({
      presence_dropout_recoveries: [
        {
          controller_id: "ctrl.t3.2",
          player_id: "player.t3b",
          dropout_observed: true,
          recovered: false,
          pre_dropout_present_count: 6,
          during_dropout_present_count: 5,
        },
      ],
    });

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.evidence_pack!.psr1_floor_checks.presence_dropout_recoveries.status).toBe("FAIL");
    expect(result.evidence_pack!.presence_dropout_summary.invalid[0].reason).toBe("dropout_or_recovery_incomplete");
  });

  it("fails when Path 8 recover PRE head does not equal POST head", () => {
    const input = makeValidCohortInput();
    input.path8_recover_checks[0].post_head.sequence = 411;

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.evidence_pack!.psr1_floor_checks.path8_recover_pre_eq_post.status).toBe("FAIL");
    expect(result.evidence_pack!.path8_recover_summary.failed[0].reason).toBe("pre_head_post_head_mismatch");
  });

  it("rejects LOOK-only contention and single-path contention fail-closed", () => {
    const lookOnly = makeValidCohortInput({
      contention_digests: [
        {
          digest: "sha256:look-burst",
          target_id: "room.hub",
          cycle: 105,
          actions: [
            { controller_id: "ctrl.oc.1", action_type: "LOOK", sequence: 301 },
            { controller_id: "ctrl.t3.1", action_type: "LOOK", sequence: 302 },
          ],
        },
      ],
    });
    const r1 = collectPsr1Cohort(lookOnly);
    expect(r1.ok).toBe(false);
    expect(r1.evidence_pack!.psr1_floor_checks.cross_path_consequential_contentions.status).toBe("FAIL");
    expect(r1.evidence_pack!.cross_path_contention_summary.rejected[0].reason).toBe("look_only_or_non_consequential");

    const singlePath = makeValidCohortInput({
      contention_digests: [
        {
          digest: "sha256:same-path",
          target_id: "entity.relay-core",
          cycle: 105,
          actions: [
            { controller_id: "ctrl.oc.1", action_type: "REPAIR", sequence: 301 },
            { controller_id: "ctrl.oc.2", action_type: "REPAIR", sequence: 302 },
          ],
        },
      ],
    });
    const r2 = collectPsr1Cohort(singlePath);
    expect(r2.ok).toBe(false);
    expect(r2.evidence_pack!.cross_path_contention_summary.rejected[0].reason).toBe("single_integration_path");
  });

  it("marks missing Δcycle as NOT_COMPUTABLE and enforces both Δcycle >= 12 (PSR-1) and >= 24 (Specs #422)", () => {
    const missingCycles = makeValidCohortInput({ start_cycle: undefined, end_cycle: undefined });
    for (const c of missingCycles.controllers) {
      delete (c as Record<string, unknown>).start_cycle;
      delete (c as Record<string, unknown>).end_cycle;
    }
    const rMissing = collectPsr1Cohort(missingCycles);
    expect(rMissing.ok).toBe(false);
    expect(rMissing.evidence_pack!.psr1_floor_checks.delta_cycle_psr1.status).toBe("NOT_COMPUTABLE");
    expect(rMissing.evidence_pack!.honest_markings.delta_cycle.status).toBe("NOT_COMPUTABLE");

    const psr1Only = makeValidCohortInput({ start_cycle: 100, end_cycle: 114 });
    for (const c of psr1Only.controllers) {
      c.start_cycle = 100;
      c.end_cycle = 114;
      c.consequential_acts = 3;
      c.total_actions = 14;
    }
    const rDefault = collectPsr1Cohort(psr1Only);
    expect(rDefault.psr1_scenario_ok).toBe(true);
    expect(rDefault.specs_validator_ok).toBe(false);
    expect(rDefault.ok).toBe(false);

    const rScenarioOnly = collectPsr1Cohort(psr1Only, { floorProfile: "psr1-scenario" });
    expect(rScenarioOnly.ok).toBe(true);
    expect(rScenarioOnly.psr1_scenario_ok).toBe(true);
  });

  it("rejects /ready player counts as a labeled census", () => {
    const input = makeValidCohortInput({
      census_windows: [
        {
          label: "bad-ready",
          source: "/ready",
          cycle: 110,
          present_player_ids: ["player.oc1", "player.oc2"],
        },
      ],
    });
    const result = collectPsr1Cohort(input);
    expect(result.evidence_pack!.census_summary.valid_count).toBe(0);
    expect(result.evidence_pack!.census_summary.rejected_count).toBe(1);
    expect(result.evidence_pack!.census_summary.rejected[0].reason).toBe(
      "ready_is_weak_public_count_never_census",
    );
  });

  it("rejects every forbidden secret key and value fail-closed without echoing secrets", () => {
    const secretCases: Array<{ name: string; mutate: (doc: ReturnType<typeof makeValidCohortInput>) => void; needle: string }> = [
      {
        name: "token field key",
        mutate: (doc) => { (doc as Record<string, unknown>).access_token = "opaque-val-123"; },
        needle: "opaque-val-123",
      },
      {
        name: "secret field key",
        mutate: (doc) => { (doc as Record<string, unknown>).signing_secret = "super-secret-xyz"; },
        needle: "super-secret-xyz",
      },
      {
        name: "bearer value",
        mutate: (doc) => { doc.observed_gateway_limits[0].note = "Bearer abcdef1234567890"; },
        needle: "abcdef1234567890",
      },
      {
        name: "authorization header value",
        mutate: (doc) => { doc.observed_gateway_limits[0].note = "Authorization: Basic dXNlcjpwYXNz"; },
        needle: "dXNlcjpwYXNz",
      },
      {
        name: "nma_ token prefix",
        mutate: (doc) => { (doc.controllers[0] as Record<string, unknown>).deviation_note = "leaked nma_live_9876543210"; },
        needle: "nma_live_9876543210",
      },
      {
        name: "signed JWT value",
        mutate: (doc) => {
          (doc.controllers[0] as Record<string, unknown>).deviation_note =
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwbGF5ZXIxIn0.signature_segment_12345";
        },
        needle: "signature_segment_12345",
      },
      {
        name: "raw non-placeholder email",
        mutate: (doc) => { doc.controllers[4].operator_id = "alice@realcorp.io"; },
        needle: "alice@realcorp.io",
      },
    ];

    for (const tc of secretCases) {
      const doc = makeValidCohortInput();
      tc.mutate(doc);
      const scan = scanForSecrets(doc);
      expect(scan.clean, tc.name).toBe(false);
      const res = collectPsr1Cohort(doc);
      expect(res.ok, tc.name).toBe(false);
      expect(res.status, tc.name).toBe("REJECTED_SECRET_LEAK");
      expect(res.psr1_cohort_summary, tc.name).toBeNull();
      expect(JSON.stringify(res), `${tc.name} must never echo secret`).not.toContain(tc.needle);
    }
  });

  it("writes schema-valid cohort summary and evidence pack via CLI and exits 0", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-psr1-cli-"));
    try {
      const inputPath = join(dir, "input.json");
      const outCohort = join(dir, "psr1_cohort_summary.json");
      const outPack = join(dir, "psr1_evidence_pack.json");
      writeFileSync(inputPath, JSON.stringify(makeValidCohortInput()), "utf8");

      const proc = spawnSync(
        process.execPath,
        [COLLECTOR_SCRIPT, "--input", inputPath, "--out-cohort", outCohort, "--out-pack", outPack],
        { encoding: "utf8", timeout: 10_000 },
      );
      expect(proc.status, proc.stderr).toBe(0);
      const cohort = JSON.parse(readFileSync(outCohort, "utf8"));
      const pack = JSON.parse(readFileSync(outPack, "utf8"));
      expect(validateSpecsCohortSummary(cohort)).toEqual([]);
      expect(pack.verdict).toBe("PASS");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("P1 #3 regression: fails concurrency when 6 Controllers run in disjoint sequential windows with no census windows", () => {
    const input = makeValidCohortInput({ census_windows: [] });
    const disjointWindows: Array<[number, number]> = [
      [100, 103],
      [104, 107],
      [108, 111],
      [112, 115],
      [116, 119],
      [120, 124],
    ];
    input.controllers.forEach((c, idx) => {
      c.start_cycle = disjointWindows[idx][0];
      c.end_cycle = disjointWindows[idx][1];
    });

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.psr1_scenario_ok).toBe(false);
    expect(result.specs_validator_ok).toBe(false);
    expect(result.evidence_pack!.psr1_floor_checks.concurrent_controllers).toMatchObject({
      observed: 1,
      evidence_source: "controller_cycle_overlap",
      status: "FAIL",
    });
    expect(result.psr1_cohort_summary!.total_controllers).toBe(1);
    expect(result.psr1_cohort_summary!.concurrent_controllers).toBe(1);
    expect(result.psr1_cohort_summary!.independent_participating_controllers).toBe(6);
  });

  it("P1 #3 regression: marks concurrent_controllers NOT_COMPUTABLE and fails when neither valid census nor per-Controller intervals exist", () => {
    const input = makeValidCohortInput({
      census_windows: [
        {
          label: "weak-ready-only",
          source: "/ready",
          cycle: 112,
          present_player_ids: ["player.oc1", "player.oc2", "player.fa1", "player.fa2", "player.t3a", "player.t3b"],
        },
      ],
    });
    for (const c of input.controllers) {
      delete (c as Record<string, unknown>).start_cycle;
      delete (c as Record<string, unknown>).end_cycle;
    }

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(false);
    expect(result.evidence_pack!.psr1_floor_checks.concurrent_controllers).toMatchObject({
      observed: "NOT_COMPUTABLE",
      evidence_source: "NOT_COMPUTABLE",
      status: "NOT_COMPUTABLE",
    });
    expect(result.evidence_pack!.honest_markings.concurrent_controllers.status).toBe("NOT_COMPUTABLE");
    expect(result.psr1_cohort_summary!.total_controllers).toBe(0);
  });

  it("P1 #3 regression: derives concurrency from overlapping [first_seen_at, last_seen_at] timestamp intervals", () => {
    const input = makeValidCohortInput({ census_windows: [] });
    for (const c of input.controllers) {
      delete (c as Record<string, unknown>).start_cycle;
      delete (c as Record<string, unknown>).end_cycle;
      (c as Record<string, unknown>).first_seen_at = "2026-12-02T07:00:00Z";
      (c as Record<string, unknown>).last_seen_at = "2026-12-02T07:30:00Z";
    }

    const result = collectPsr1Cohort(input);
    expect(result.ok).toBe(true);
    expect(result.evidence_pack!.psr1_floor_checks.concurrent_controllers).toMatchObject({
      observed: 6,
      evidence_source: "controller_timestamp_overlap",
      status: "PASS",
    });
  });
});
