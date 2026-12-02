import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildPsr2EligibilityLedger,
  EXCLUSION_REASONS,
  LOCKED_RESEARCH_ETHICS_STEWARD,
  REDACTED_METADATA_PLACEHOLDER,
} from "../../../scripts/build_psr2_eligibility_ledger.mjs";

const LEDGER_SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../scripts/build_psr2_eligibility_ledger.mjs",
);

function makeValidPsr2Input(overrides: Record<string, unknown> = {}) {
  const players = [
    { player_id: "player.p1", controller_id: "ctrl.p1", ctx: "sha256:psr2-ctx-1" },
    { player_id: "player.p2", controller_id: "ctrl.p2", ctx: "sha256:psr2-ctx-2" },
    { player_id: "player.p3", controller_id: "ctrl.p3", ctx: "sha256:psr2-ctx-3" },
  ];

  const connect_opt_in_receipts = players.map((p, idx) => ({
    receipt_id: `optin.${idx + 1}`,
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
    receipt_id: `steward.consent.${idx + 1}`,
    steward: LOCKED_RESEARCH_ETHICS_STEWARD,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: "world.perihelion-reach-3",
    genesis_id: "genesis.perihelion.3",
    connect_opt_in_receipt_id: `optin.${idx + 1}`,
    adr002_redaction_bound: true,
    status: "ACTIVE",
    effective_cycle: 200,
    recorded_at: "2026-12-02T00:05:00Z",
  }));

  const observations: Array<Record<string, unknown>> = [];
  let seq = 1000;
  for (let pIdx = 0; pIdx < players.length; pIdx++) {
    const p = players[pIdx];
    for (let k = 0; k < 22; k++) {
      const cycle = 200 + Math.min(24, k + 1);
      observations.push({
        observation_id: `obs.${p.player_id}.${k + 1}`,
        player_id: p.player_id,
        controller_id: p.controller_id,
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle,
        sequence: ++seq,
        action_type: k % 4 === 0 ? "MOVE" : "HARVEST",
        payload_type: "public_trace",
        content: { text: "Settled public movement trace." },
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

  return {
    world_id: "world.perihelion-reach-3",
    world_class: "PLAY",
    genesis_id: "genesis.perihelion.3",
    window: {
      start_cycle: 200,
      end_cycle: 224,
      start_sequence: 1000,
      end_sequence: 2000,
    },
    connect_opt_in_receipts,
    steward_consent_receipts,
    observations,
    census_windows: [
      {
        label: "natural-play-census-1",
        source: "labeled_world_census",
        cycle: 212,
        present_player_ids: ["player.p1", "player.p2", "player.p3"],
      },
    ],
    interventions: [
      {
        kind: "bounded_operator",
        scripts_outcome: false,
        cycle: 210,
        note: "routine health check (non-scripting)",
      },
    ],
    ...overrides,
  };
}

describe("PSR-2 Eligibility Ledger Builder (P16)", () => {
  it("passes all PSR-2 floors for a valid 3-player natural-play window with all 3 locked consent controls", () => {
    const ledger = buildPsr2EligibilityLedger(makeValidPsr2Input());
    expect(ledger.ok).toBe(true);
    expect(ledger.verdict).toBe("PASS");
    expect(ledger.errors).toEqual([]);
    expect(ledger.steward).toBe(LOCKED_RESEARCH_ETHICS_STEWARD);
    expect(ledger.totals).toEqual({
      input_observations: 66,
      accounted_observations: 66,
      silent_drops: 0,
      eligible_k: 66,
      excluded_observations: 0,
    });
    expect(ledger.per_player_k).toEqual({
      "player.p1": 22,
      "player.p2": 22,
      "player.p3": 22,
    });
    expect(ledger.floor_checks.delta_cycle.status).toBe("PASS");
    expect(ledger.floor_checks.independent_players_with_consequential_acts.status).toBe("PASS");
    expect(ledger.floor_checks.concurrent_in_labeled_census.status).toBe("PASS");
    expect(ledger.floor_checks.min_k_per_participating_player.status).toBe("PASS");
    expect(ledger.floor_checks.total_k.status).toBe("PASS");
    expect(ledger.floor_checks.scripted_interventions.status).toBe("PASS");
    expect(ledger.counts_by_consent_basis["ADR-002:settled-ledger-public-projection"]).toBe(66);
    expect(ledger.counts_by_research_eligible).toEqual({ true: 66, false: 0, missing: 0 });
    expect(ledger.ledger_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("enforces all 6 core exclusion reasons with zero silent drops and never echoes private values", () => {
    const input = makeValidPsr2Input();
    const privateSecretNeedle = "TOP_SECRET_PRIVATE_COGNITION_PROMPT_999";
    const leakedJwtNeedle =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwbGF5ZXIxIn0.secret_sig_payload_99";

    // Append 6 explicitly invalid observations covering every required exclusion reason:
    input.observations.push(
      // 1. Missing /connect explicit opt-in (unconsented bystander) + missing steward receipt
      {
        observation_id: "obs.excl.no_connect",
        player_id: "player.bystander",
        controller_id: "ctrl.bystander",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 205,
        sequence: 1501,
        action_type: "MOVE",
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        provenance: { source_event_ids: ["evt.1501"], projection_version: "obs/1.0" },
      },
      // 2. Missing Steward durable consent receipt on PLAY world (has /connect opt-in only)
      {
        observation_id: "obs.excl.no_steward",
        player_id: "player.connect_only",
        controller_id: "ctrl.connect_only",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 206,
        sequence: 1502,
        action_type: "MOVE",
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        provenance: { source_event_ids: ["evt.1502"], projection_version: "obs/1.0" },
      },
      // 3. Non-ADR-002 consent basis
      {
        observation_id: "obs.excl.non_adr002",
        player_id: "player.p1",
        controller_id: "ctrl.p1",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 207,
        sequence: 1503,
        action_type: "MOVE",
        consent_basis: "implicit-telemetry",
        research_eligible: true,
        exclusions: [],
        provenance: { source_event_ids: ["evt.1503"], projection_version: "obs/1.0" },
      },
      // 4a. Unredacted private cognition field
      {
        observation_id: "obs.excl.private_field",
        player_id: "player.p2",
        controller_id: "ctrl.p2",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 208,
        sequence: 1504,
        action_type: "MOVE",
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        controller_prompt: privateSecretNeedle,
        provenance: { source_event_ids: ["evt.1504"], projection_version: "obs/1.0" },
      },
      // 4b. Disallowed MESSAGE payload with text + leaked JWT
      {
        observation_id: "obs.excl.dm_and_jwt",
        player_id: "player.p2",
        controller_id: "ctrl.p2",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 209,
        sequence: 1505,
        action_type: "MESSAGE",
        payload_type: "MESSAGE",
        content: { text: `dm with ${leakedJwtNeedle}` },
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        provenance: { source_event_ids: ["evt.1505"], projection_version: "obs/1.0" },
      },
      // 5. Scripted intervention / PSR-1 overlap observation
      {
        observation_id: "obs.excl.scripted",
        player_id: "player.p3",
        controller_id: "ctrl.p3",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 210,
        sequence: 1506,
        action_type: "MOVE",
        run_phase: "psr1",
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        provenance: { source_event_ids: ["evt.1506"], projection_version: "obs/1.0" },
      },
      // 6. Outside natural-play window (cycle > end_cycle)
      {
        observation_id: "obs.excl.outside_window",
        player_id: "player.p3",
        controller_id: "ctrl.p3",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 230,
        sequence: 1507,
        action_type: "MOVE",
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        provenance: { source_event_ids: ["evt.1507"], projection_version: "obs/1.0" },
      },
    );

    // Give player.connect_only an explicit /connect opt-in WITHOUT a Steward receipt.
    input.connect_opt_in_receipts.push({
      receipt_id: "optin.connect_only",
      player_id: "player.connect_only",
      controller_id: "ctrl.connect_only",
      world_id: "world.perihelion-reach-3",
      route: "/connect",
      explicit_opt_in: true,
      retroactive: false,
      effective_cycle: 200,
      recorded_at: "2026-12-02T00:00:00Z",
      decision_context_hash: "sha256:psr2-ctx-connect-only",
    });

    const ledger = buildPsr2EligibilityLedger(input);

    // Zero silent drops invariant: 66 eligible + 7 excluded === 73 input observations!
    expect(ledger.totals.input_observations).toBe(73);
    expect(ledger.totals.accounted_observations).toBe(73);
    expect(ledger.totals.silent_drops).toBe(0);
    expect(ledger.totals.eligible_k).toBe(66);
    expect(ledger.totals.excluded_observations).toBe(7);

    // Scripted intervention observation must fail the scripted_interventions === 0 floor!
    expect(ledger.ok).toBe(false);
    expect(ledger.floor_checks.scripted_interventions.status).toBe("FAIL");

    const byId = new Map(ledger.excluded_observations.map((o) => [o.observation_id, o]));
    expect(byId.get("obs.excl.no_connect")?.exclusion_reasons).toEqual(
      expect.arrayContaining([
        EXCLUSION_REASONS.MISSING_CONNECT_OPT_IN,
        EXCLUSION_REASONS.MISSING_STEWARD_CONSENT_RECEIPT,
      ]),
    );
    expect(byId.get("obs.excl.no_steward")?.exclusion_reasons).toEqual([
      EXCLUSION_REASONS.MISSING_STEWARD_CONSENT_RECEIPT,
    ]);
    expect(byId.get("obs.excl.non_adr002")?.exclusion_reasons).toEqual([
      EXCLUSION_REASONS.NON_ADR002_BASIS,
    ]);
    expect(byId.get("obs.excl.private_field")?.exclusion_reasons).toEqual([
      EXCLUSION_REASONS.UNREDACTED_OR_PRIVATE_FIELD,
    ]);
    expect(byId.get("obs.excl.dm_and_jwt")?.exclusion_reasons).toEqual([
      EXCLUSION_REASONS.UNREDACTED_OR_PRIVATE_FIELD,
    ]);
    expect(byId.get("obs.excl.scripted")?.exclusion_reasons).toEqual([
      EXCLUSION_REASONS.SCRIPTED_INTERVENTION_WINDOW,
    ]);
    expect(byId.get("obs.excl.outside_window")?.exclusion_reasons).toEqual([
      EXCLUSION_REASONS.OUTSIDE_NATURAL_PLAY_WINDOW,
    ]);

    // Never echo raw private cognition or leaked JWTs anywhere in the output ledger.
    const serialized = JSON.stringify(ledger);
    expect(serialized).not.toContain(privateSecretNeedle);
    expect(serialized).not.toContain(leakedJwtNeedle);
  });

  it("rejects retroactive /connect opt-in and wrong Steward identity fail-closed", () => {
    const input = makeValidPsr2Input();
    // Retroactive opt-in for player.p1 (effective_cycle 215 > observations at cycles 201..214)
    input.connect_opt_in_receipts[0].effective_cycle = 215;
    // Wrong steward name for player.p2
    input.steward_consent_receipts[1].steward = "Someone Else";

    const ledger = buildPsr2EligibilityLedger(input);
    expect(ledger.ok).toBe(false);
    expect(ledger.totals.silent_drops).toBe(0);
    // player.p1 loses observations before cycle 215 (cycles 201..214 = 14 obs), leaving 8 eligible (< 20 floor)
    expect(ledger.per_player_k["player.p1"]).toBe(8);
    // player.p2 loses all 22 observations (wrong steward)
    expect(ledger.per_player_k["player.p2"]).toBe(0);
    expect(ledger.per_player_k["player.p3"]).toBe(22);
    expect(ledger.floor_checks.min_k_per_participating_player.status).toBe("FAIL");
    expect(ledger.floor_checks.total_k.status).toBe("FAIL");
  });

  it("keeps participating players green when an unconsented bystander is excluded with K=0", () => {
    const input = makeValidPsr2Input();
    input.observations.push({
      observation_id: "obs.bystander.1",
      player_id: "player.unconsented",
      controller_id: "ctrl.unconsented",
      world_id: "world.perihelion-reach-3",
      world_class: "PLAY",
      cycle: 210,
      sequence: 1999,
      action_type: "LOOK",
      consent_basis: "ADR-002:settled-ledger-public-projection",
      research_eligible: true,
      exclusions: [],
      provenance: { source_event_ids: ["evt.1999"], projection_version: "obs/1.0" },
    });

    const ledger = buildPsr2EligibilityLedger(input);
    expect(ledger.ok).toBe(true);
    expect(ledger.totals.silent_drops).toBe(0);
    expect(ledger.totals.eligible_k).toBe(66);
    expect(ledger.totals.excluded_observations).toBe(1);
    const bystander = ledger.per_player_summary.find((p) => p.player_id === "player.unconsented");
    expect(bystander).toMatchObject({ participating: false, eligible_k: 0, excluded_count: 1 });
  });

  it("enforces Δcycle >= 24, labeled census concurrency >= 2 (rejecting /ready), K >= 20/player, K >= 60, and independence", () => {
    // 1. Short window Δcycle < 24
    const shortWin = buildPsr2EligibilityLedger(
      makeValidPsr2Input({ window: { start_cycle: 200, end_cycle: 220 } }),
    );
    expect(shortWin.ok).toBe(false);
    expect(shortWin.floor_checks.delta_cycle.status).toBe("FAIL");

    // 2. /ready census rejected -> concurrent_in_labeled_census becomes NOT_COMPUTABLE
    const readyCensus = buildPsr2EligibilityLedger(
      makeValidPsr2Input({
        census_windows: [
          { label: "weak", source: "/ready", cycle: 212, present_player_ids: ["player.p1", "player.p2"] },
        ],
      }),
    );
    expect(readyCensus.ok).toBe(false);
    expect(readyCensus.floor_checks.concurrent_in_labeled_census.status).toBe("NOT_COMPUTABLE");
    expect(readyCensus.census_summary.rejected_windows[0].reason).toBe(
      "ready_is_weak_public_count_never_census",
    );

    // 3. Shared decision_context_hash excludes controllers from independent cohort
    const sharedCtxInput = makeValidPsr2Input();
    sharedCtxInput.connect_opt_in_receipts[1].decision_context_hash =
      sharedCtxInput.connect_opt_in_receipts[0].decision_context_hash;
    const sharedCtx = buildPsr2EligibilityLedger(sharedCtxInput);
    expect(sharedCtx.ok).toBe(false);
    expect(sharedCtx.counts_by_exclusion_reason[EXCLUSION_REASONS.SHARED_DECISION_CONTEXT_HASH]).toBe(44);
    expect(sharedCtx.floor_checks.independent_players_with_consequential_acts.status).toBe("FAIL");
  });

  it("produces a deterministic SHA-256 ledger_digest across runs and key permutations, sensitive to any change", () => {
    const inputA = makeValidPsr2Input();
    const inputB = makeValidPsr2Input();
    // Reorder keys in first observation to verify canonical key sorting
    const first = inputB.observations[0];
    inputB.observations[0] = Object.fromEntries(Object.entries(first).reverse());

    const ledgerA = buildPsr2EligibilityLedger(inputA);
    const ledgerB = buildPsr2EligibilityLedger(inputB);
    expect(ledgerA.ledger_digest).toBe(ledgerB.ledger_digest);

    // Flipping a single observation's sequence changes the SHA-256 digest
    const inputC = makeValidPsr2Input();
    inputC.observations[0].sequence = 99999;
    const ledgerC = buildPsr2EligibilityLedger(inputC);
    expect(ledgerC.ledger_digest).not.toBe(ledgerA.ledger_digest);
  });

  it("runs cleanly via CLI, writes deterministic ledger JSON, and exits 0 on PASS / 1 on FAIL", () => {
    const dir = mkdtempSync(join(tmpdir(), "noema-psr2-cli-"));
    try {
      const passIn = join(dir, "pass.json");
      const passOut = join(dir, "pass-ledger.json");
      writeFileSync(passIn, JSON.stringify(makeValidPsr2Input()), "utf8");

      const okProc = spawnSync(
        process.execPath,
        [LEDGER_SCRIPT, "--input", passIn, "--out", passOut],
        { encoding: "utf8", timeout: 10_000 },
      );
      expect(okProc.status, okProc.stderr).toBe(0);
      const written = JSON.parse(readFileSync(passOut, "utf8"));
      expect(written.ok).toBe(true);
      expect(written.totals.silent_drops).toBe(0);

      const failIn = join(dir, "fail.json");
      writeFileSync(
        failIn,
        JSON.stringify(makeValidPsr2Input({ window: { start_cycle: 200, end_cycle: 210 } })),
        "utf8",
      );
      const failProc = spawnSync(process.execPath, [LEDGER_SCRIPT, "--input", failIn], {
        encoding: "utf8",
        timeout: 10_000,
      });
      expect(failProc.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("P1 #1 regression: sanitizes secret-bearing obs.exclusions, obs.consent_basis, and IDs so zero secret substrings leak into the serialized ledger", () => {
    const input = makeValidPsr2Input();
    const bearerSecret = "Bearer leaked_bearer_token_987654321";
    const nmaSecret = "nma_live_secret_token_abcdef";
    const jwtSecret =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJwbGF5ZXIifQ.leaked_meta_sig_42";

    input.observations.push(
      {
        observation_id: "obs.meta.secret.1",
        player_id: "player.p1",
        controller_id: "ctrl.p1",
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 208,
        sequence: 1801,
        action_type: "MOVE",
        consent_basis: `custom-${nmaSecret}`,
        research_eligible: true,
        exclusions: [`reason:${bearerSecret}`],
        provenance: {
          source_event_ids: ["evt.1801"],
          projection_version: "obs/1.0",
          exclusions: [],
        },
      },
      {
        observation_id: `obs.${jwtSecret}`,
        player_id: `player.${nmaSecret}`,
        controller_id: `ctrl.${bearerSecret}`,
        world_id: "world.perihelion-reach-3",
        world_class: "PLAY",
        cycle: 209,
        sequence: 1802,
        action_type: "MOVE",
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
        provenance: {
          source_event_ids: ["evt.1802"],
          projection_version: "obs/1.0",
        },
      },
    );

    const ledger = buildPsr2EligibilityLedger(input);
    expect(ledger.totals.silent_drops).toBe(0);
    expect(ledger.totals.excluded_observations).toBe(2);

    const serialized = JSON.stringify(ledger);
    expect(serialized).not.toContain(bearerSecret);
    expect(serialized).not.toContain("leaked_bearer_token_987654321");
    expect(serialized).not.toContain(nmaSecret);
    expect(serialized).not.toContain(jwtSecret);

    const row1 = ledger.excluded_observations.find((o) => o.observation_id === "obs.meta.secret.1")!;
    expect(row1.exclusion_reasons).toEqual(
      expect.arrayContaining([
        EXCLUSION_REASONS.UNREDACTED_OR_PRIVATE_FIELD,
        EXCLUSION_REASONS.NON_ADR002_BASIS,
        EXCLUSION_REASONS.UPSTREAM_EXCLUSIONS_PRESENT,
      ]),
    );
    expect(row1.consent_basis).toBe(REDACTED_METADATA_PLACEHOLDER);
    expect(row1.upstream_exclusions).toEqual([REDACTED_METADATA_PLACEHOLDER]);
    expect(ledger.counts_by_consent_basis[REDACTED_METADATA_PLACEHOLDER]).toBe(1);

    const row2 = ledger.excluded_observations.find((o) => o.observation_id === REDACTED_METADATA_PLACEHOLDER)!;
    expect(row2.player_id).toBe(REDACTED_METADATA_PLACEHOLDER);
    expect(row2.controller_id).toBe(REDACTED_METADATA_PLACEHOLDER);
    expect(row2.exclusion_reasons).toContain(EXCLUSION_REASONS.UNREDACTED_OR_PRIVATE_FIELD);
  });

  it("P1 #2 regression: unions obs.exclusions and provenance.exclusions so empty obs.exclusions never erases provenance exclusions", () => {
    const input = makeValidPsr2Input();
    // Keep exactly 20 observations for player.p1 so excluding 1 fails the K >= 20 floor.
    let p1Seen = 0;
    input.observations = input.observations.filter((o) => {
      if (o.player_id !== "player.p1") return true;
      p1Seen += 1;
      return p1Seen <= 20;
    });
    const targetObs = input.observations.find((o) => o.player_id === "player.p1")!;
    targetObs.exclusions = [];
    (targetObs.provenance as Record<string, unknown>).exclusions = ["private_inbox_redacted"];

    const ledger = buildPsr2EligibilityLedger(input);
    expect(ledger.ok).toBe(false);
    expect(ledger.totals.silent_drops).toBe(0);
    expect(ledger.per_player_k["player.p1"]).toBe(19);
    expect(ledger.floor_checks.min_k_per_participating_player.status).toBe("FAIL");

    const excl = ledger.excluded_observations.find((o) => o.observation_id === targetObs.observation_id)!;
    expect(excl.exclusion_reasons).toContain(EXCLUSION_REASONS.UPSTREAM_EXCLUSIONS_PRESENT);
    expect(excl.upstream_exclusions).toEqual(["private_inbox_redacted"]);
  });

  it("P2 #4 regression: matches opt-in and Steward consent receipts as a compatible pair regardless of opt-in array ordering", () => {
    const input = makeValidPsr2Input();
    // Prepend a second valid /connect opt-in receipt for player.p1 before optin.1 (referenced by steward.consent.1).
    input.connect_opt_in_receipts.unshift({
      receipt_id: "optin.p1.newer_alt",
      player_id: "player.p1",
      controller_id: "ctrl.p1",
      world_id: "world.perihelion-reach-3",
      route: "device-code:/connect",
      explicit_opt_in: true,
      retroactive: false,
      effective_cycle: 200,
      recorded_at: "2026-12-02T00:02:00Z",
      decision_context_hash: "sha256:psr2-ctx-1",
    });

    const ledger = buildPsr2EligibilityLedger(input);
    expect(ledger.ok).toBe(true);
    expect(ledger.per_player_k["player.p1"]).toBe(22);
    expect(ledger.totals.eligible_k).toBe(66);
    expect(ledger.totals.excluded_observations).toBe(0);

    const p1Eligible = ledger.eligible_observations.filter((o) => o.player_id === "player.p1");
    expect(p1Eligible).toHaveLength(22);
    expect(p1Eligible.every((o) => o.connect_opt_in_receipt_id === "optin.1")).toBe(true);
    expect(p1Eligible.every((o) => o.steward_consent_receipt_id === "steward.consent.1")).toBe(true);
  });
});
