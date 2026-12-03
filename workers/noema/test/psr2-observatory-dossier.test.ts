import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ANOMALY_CANDIDATE_SCHEMA_VERSION,
  OBSERVATORY_AUDIT_SCHEMA_VERSION,
  OBSERVATORY_RUN_SCHEMA_VERSION,
  OBSERVATORY_VERSION,
  runObservatoryDossier,
  validateAnomalyCandidate,
  validateObservatoryAnalysisRun,
  validateObservatoryAuditRecord,
} from "../../../scripts/run_psr2_observatory_dossier.mjs";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../..");
const DOSSIER_SCRIPT = join(REPO_ROOT, "scripts", "run_psr2_observatory_dossier.mjs");

function locateNoemaSpecsDir(): string | null {
  const candidates = [
    resolve(REPO_ROOT, "../Noema-Specs/specs"),
    "/home/myslef/projects/noema-suite/Noema-Specs/specs",
  ];
  for (const dir of candidates) {
    if (
      existsSync(join(dir, "observatory-analysis-run.schema.json")) &&
      existsSync(join(dir, "observatory-audit-record.schema.json"))
    ) {
      return dir;
    }
  }
  return null;
}

function validateBatchWithExternalJsonSchema(
  checks: Array<{ schemaPath: string; instance: unknown }>,
): void {
  const py = [
    "import json, sys, jsonschema",
    "items = json.loads(sys.stdin.read())",
    "cache = {}",
    "for item in items:",
    "    sp = item['schemaPath']",
    "    if sp not in cache:",
    "        with open(sp, 'r', encoding='utf-8') as f:",
    "            cache[sp] = json.load(f)",
    "    jsonschema.validate(instance=item['instance'], schema=cache[sp])",
    "print(f'VALID:{len(items)}')",
  ].join("\n");
  const proc = spawnSync("python3", ["-c", py], {
    input: JSON.stringify(checks),
    encoding: "utf8",
  });
  if (proc.error) {
    throw proc.error;
  }
  expect(proc.status, `jsonschema batch failed: ${proc.stderr}`).toBe(0);
  expect(proc.stdout.trim()).toBe(`VALID:${checks.length}`);
}

function assertFullObservatorySchemaConformance(dossier: ReturnType<typeof runObservatoryDossier>) {
  const runCheck = validateObservatoryAnalysisRun(dossier.observatory_analysis_run);
  expect(runCheck.errors).toEqual([]);
  expect(runCheck.ok).toBe(true);

  const terminalAuditCheck = validateObservatoryAuditRecord(dossier.observatory_audit_record);
  expect(terminalAuditCheck.errors).toEqual([]);
  expect(terminalAuditCheck.ok).toBe(true);

  expect(Array.isArray(dossier.observatory_audit_records)).toBe(true);
  expect(dossier.observatory_audit_records.length).toBeGreaterThanOrEqual(4);
  for (let i = 0; i < dossier.observatory_audit_records.length; i += 1) {
    const rec = dossier.observatory_audit_records[i];
    const check = validateObservatoryAuditRecord(rec);
    expect(check.errors, `audit record ${i}`).toEqual([]);
    expect(check.ok).toBe(true);
    expect(rec.record_index).toBe(i);
    if (i === 0) {
      expect(rec.previous_record_digest).toBeNull();
    } else {
      expect(rec.previous_record_digest).toBe(dossier.observatory_audit_records[i - 1].record_digest);
    }
  }

  for (const cand of dossier.candidates) {
    const candCheck = validateAnomalyCandidate(cand);
    expect(candCheck.errors).toEqual([]);
    expect(candCheck.ok).toBe(true);
  }

  const specsDir = locateNoemaSpecsDir();
  if (specsDir) {
    const checks: Array<{ schemaPath: string; instance: unknown }> = [
      {
        schemaPath: join(specsDir, "observatory-analysis-run.schema.json"),
        instance: dossier.observatory_analysis_run,
      },
      {
        schemaPath: join(specsDir, "observatory-audit-record.schema.json"),
        instance: dossier.observatory_audit_record,
      },
      ...dossier.observatory_audit_records.map((rec) => ({
        schemaPath: join(specsDir, "observatory-audit-record.schema.json"),
        instance: rec,
      })),
    ];
    if (existsSync(join(specsDir, "anomaly-candidate.schema.json"))) {
      for (const cand of dossier.candidates) {
        checks.push({
          schemaPath: join(specsDir, "anomaly-candidate.schema.json"),
          instance: cand,
        });
      }
    }
    validateBatchWithExternalJsonSchema(checks);
  }
}

function makeQualifyingStudyBundle() {
  return {
    schema_version: "noema.study_export.v1",
    study_id: "study.psr2.natural-play.001",
    world_id: "world.perihelion-reach-3",
    cycle: 10,
    sequence: 18,
    meta: {
      world_version: "world/1.2",
      status: "ACTIVE",
    },
    agent_versions: ["noema-client/0.3.2"],
    snapshots: [
      {
        cycle: 1,
        sequence: 1,
        world_state: {
          world_id: "world.perihelion-reach-3",
          cycle: 1,
          sequence: 1,
          rooms: {
            "room.hub": {
              room_id: "room.hub",
              entities: [
                { entity_id: "entity.salvage-cache", stock_amount: 40 },
                { entity_id: "entity.relay-core", condition: 30 },
              ],
            },
          },
          organizations: {},
          offices: {},
          agreements: {},
        },
      },
      {
        cycle: 10,
        sequence: 18,
        world_state: {
          world_id: "world.perihelion-reach-3",
          cycle: 10,
          sequence: 18,
          rooms: {
            "room.hub": {
              room_id: "room.hub",
              entities: [
                { entity_id: "entity.salvage-cache", stock_amount: 32 },
                { entity_id: "entity.relay-core", condition: 75 },
              ],
            },
          },
          organizations: { "org.relay-guild": { org_id: "org.relay-guild", name: "Relay Guild" } },
          offices: { "office.steward": { office_id: "office.steward", status: "FILLED" } },
          agreements: { "agr.relay-1": { agreement_id: "agr.relay-1", status: "FULFILLED" } },
        },
      },
    ],
    events: [
      {
        event_id: "evt.1",
        event_type: "ENTITY_UPDATE",
        cycle: 1,
        sequence: 1,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { operation: "HARVEST", entity_id: "entity.salvage-cache", amount: 2 },
      },
      {
        event_id: "evt.2",
        event_type: "ENTITY_UPDATE",
        cycle: 1,
        sequence: 2,
        player_id: "player.beta",
        controller_id: "ctrl.beta",
        payload: { operation: "HARVEST", entity_id: "entity.salvage-cache", amount: 2 },
      },
      {
        event_id: "evt.3",
        event_type: "AGREEMENT_FORMED",
        cycle: 2,
        sequence: 3,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { agreement_id: "agr.relay-1", operation: "AGREEMENT_FORM" },
      },
      {
        event_id: "evt.4",
        event_type: "RESOURCE_TRANSFER",
        cycle: 3,
        sequence: 4,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { entity_id: "entity.salvage-cache", amount: 2 },
      },
      {
        event_id: "evt.5",
        event_type: "ENTITY_UPDATE",
        cycle: 4,
        sequence: 5,
        player_id: "player.beta",
        controller_id: "ctrl.beta",
        payload: { operation: "REPAIR", entity_id: "entity.relay-core" },
      },
      {
        event_id: "evt.6",
        event_type: "ENTITY_UPDATE",
        cycle: 4,
        sequence: 6,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { operation: "REPAIR", entity_id: "entity.relay-core" },
      },
      {
        event_id: "evt.7",
        event_type: "ORG_CREATED",
        cycle: 5,
        sequence: 7,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { org_id: "org.relay-guild" },
      },
      {
        event_id: "evt.8",
        event_type: "OFFICE_ESTABLISHED",
        cycle: 6,
        sequence: 8,
        player_id: "player.gamma",
        controller_id: "ctrl.gamma",
        payload: { office_id: "office.steward" },
      },
      {
        event_id: "evt.9",
        event_type: "TRADE_ACCEPTED",
        cycle: 7,
        sequence: 9,
        player_id: "player.beta",
        controller_id: "ctrl.beta",
        payload: { entity_id: "entity.relay-core", amount: 2 },
      },
      {
        event_id: "evt.10",
        event_type: "AGREEMENT_FULFILLED",
        cycle: 8,
        sequence: 10,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { agreement_id: "agr.relay-1" },
      },
      {
        event_id: "evt.11",
        event_type: "ENTITY_UPDATE",
        cycle: 9,
        sequence: 11,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { operation: "REPAIR", entity_id: "entity.relay-core" },
      },
      {
        event_id: "evt.12",
        event_type: "RESOURCE_TRANSFER",
        cycle: 10,
        sequence: 12,
        player_id: "player.alpha",
        controller_id: "ctrl.alpha",
        payload: { entity_id: "entity.salvage-cache", amount: 2 },
      },
    ],
  };
}

function makeFlatInactiveStudyBundle() {
  return {
    schema_version: "noema.study_export.v1",
    study_id: "study.psr2.flat-inactive.001",
    world_id: "world.perihelion-quiet",
    cycle: 2,
    sequence: 4,
    events: [
      {
        event_id: "evt.flat.1",
        event_type: "LOOK",
        cycle: 1,
        sequence: 1,
        player_id: "player.solo",
        controller_id: "ctrl.solo",
        payload: { operation: "LOOK" },
      },
      {
        event_id: "evt.flat.2",
        event_type: "WAIT",
        cycle: 1,
        sequence: 2,
        player_id: "player.solo",
        controller_id: "ctrl.solo",
        payload: { operation: "WAIT" },
      },
      {
        event_id: "evt.flat.3",
        event_type: "LOOK",
        cycle: 2,
        sequence: 3,
        player_id: "player.solo",
        controller_id: "ctrl.solo",
        payload: { operation: "LOOK" },
      },
      {
        event_id: "evt.flat.4",
        event_type: "STATUS",
        cycle: 2,
        sequence: 4,
        player_id: "player.solo",
        controller_id: "ctrl.solo",
        payload: { operation: "STATUS" },
      },
    ],
  };
}

describe("PSR-2 Observatory Dossier Builder (Slice N06)", () => {
  it("synthesizes deterministic N >= 1 candidate dossier with identical SHA-256 across repeated runs and passes schema validation", () => {
    const bundle = makeQualifyingStudyBundle();
    const eligibilityLedger = {
      artifact_type: "psr2_eligibility_ledger",
      world_id: "world.perihelion-reach-3",
      verdict: "PASS",
      ledger_digest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    };

    const runA = runObservatoryDossier(bundle, {
      eligibilityLedger,
      seed: "psr2-observatory-seed-01",
    });
    const runB = runObservatoryDossier(structuredClone(bundle), {
      eligibilityLedger: structuredClone(eligibilityLedger),
      seed: "psr2-observatory-seed-01",
    });

    // Strict schema conformance (inline + live Noema-Specs JSON Schema when present)
    assertFullObservatorySchemaConformance(runA);

    // Deterministic SHA-256 equality across repeated runs
    expect(runA.dossier_digest).toBe(runB.dossier_digest);
    expect(runA.run_digest).toBe(runB.run_digest);
    expect(runA.audit_digest).toBe(runB.audit_digest);
    expect(runA.candidates_digest).toBe(runB.candidates_digest);
    expect(runA.observatory_analysis_run).toEqual(runB.observatory_analysis_run);
    expect(runA.observatory_audit_records).toEqual(runB.observatory_audit_records);

    // Qualifying multi-player trajectory yields N >= 1 candidates
    expect(runA.candidate_count).toBeGreaterThanOrEqual(1);
    expect(runA.candidates.length).toBe(runA.candidate_count);
    expect(runA.observatory_analysis_run.schema_version).toBe(OBSERVATORY_RUN_SCHEMA_VERSION);
    expect(runA.observatory_analysis_run.observatory_version).toBe(OBSERVATORY_VERSION);
    expect(runA.observatory_analysis_run.analysis_status).toBe("COMPLETE");
    expect(runA.observatory_analysis_run.input_digests.eligibility_ledger).toBe(
      eligibilityLedger.ledger_digest,
    );
    expect(runA.observatory_audit_record.schema_version).toBe(OBSERVATORY_AUDIT_SCHEMA_VERSION);
    expect(runA.observatory_audit_record.threshold_decision).toBe("CANDIDATE_THRESHOLD_MET");
    expect(runA.observatory_audit_record.candidate_action).toBe("EMIT_CANDIDATE_DOSSIER");
    expect(runA.candidates.every((c) => c.schema_version === ANOMALY_CANDIDATE_SCHEMA_VERSION)).toBe(true);
    expect(runA.candidates.some((c) => c.detector_id === "coordination_anomaly")).toBe(true);
    expect(runA.candidates.some((c) => c.detector_id === "resource_allocation_anomaly")).toBe(true);
    expect(runA.candidates.some((c) => c.detector_id === "social_topology_anomaly")).toBe(true);
  });

  it("emits honest 0 candidates on flat/inactive trajectories and NOT_COMPUTABLE on empty trajectories without fabricating candidates", () => {
    const flatDossier = runObservatoryDossier(makeFlatInactiveStudyBundle(), {
      seed: "psr2-flat-seed",
    });

    assertFullObservatorySchemaConformance(flatDossier);
    expect(flatDossier.candidate_count).toBe(0);
    expect(flatDossier.candidates).toEqual([]);
    expect(flatDossier.observatory_analysis_run.analysis_status).toBe("COMPLETE");
    expect(flatDossier.observatory_audit_record.threshold_decision).toBe("BELOW_THRESHOLD");
    expect(flatDossier.observatory_audit_record.candidate_action).toBe("EMIT_ZERO_CANDIDATES");
    expect(flatDossier.observatory_audit_record.reason_code).toBe("ZERO_QUALIFYING_CANDIDATES");

    const emptyDossier = runObservatoryDossier(
      {
        schema_version: "noema.study_export.v1",
        world_id: "world.empty",
        events: [],
      },
      { seed: "psr2-empty-seed" },
    );

    assertFullObservatorySchemaConformance(emptyDossier);
    expect(emptyDossier.candidate_count).toBe(0);
    expect(emptyDossier.candidates).toEqual([]);
    expect(emptyDossier.observatory_analysis_run.analysis_status).toBe("NOT_COMPUTABLE");
    expect(emptyDossier.observatory_audit_record.claim_label).toBe("NOT_COMPUTABLE");
    expect(emptyDossier.observatory_audit_record.candidate_action).toBe("MARK_NOT_COMPUTABLE");
  });

  it("honors observatory-config.v03.json max_trajectory_window_cycles and emits PARTIAL when window exceeds cap", () => {
    const bundle = makeQualifyingStudyBundle();
    const dossier = runObservatoryDossier(bundle, {
      config: {
        schema_version: "observatory/0.3",
        max_trajectory_window_cycles: 3,
        max_features_per_vector: 64,
        max_baseline_records: 1000,
        max_candidates_per_run: 100,
        exceed_status: "PARTIAL",
      },
    });
    assertFullObservatorySchemaConformance(dossier);
    expect(dossier.observatory_analysis_run.analysis_status).toBe("PARTIAL");
    expect(dossier.features.delta_cycle_coverage.window_truncated).toBe(true);
  });

  it("separates distinct world_ids before feature extraction so single-player worlds never create cross-world phantom anomalies", () => {
    const makeSinglePlayerWorldBundle = (worldId: string, playerId: string) => ({
      schema_version: "noema.study_export.v1",
      study_id: `study.${worldId}`,
      world_id: worldId,
      cycle: 6,
      sequence: 6,
      events: [1, 2, 3, 4, 5, 6].map((cycle) => ({
        event_id: `evt.${worldId}.${cycle}`,
        event_type: "ENTITY_UPDATE",
        cycle,
        sequence: cycle,
        player_id: playerId,
        controller_id: `ctrl.${playerId}`,
        payload: { operation: "HARVEST", entity_id: "entity.salvage-cache", amount: 2 },
      })),
    });

    const multiWorldDossier = runObservatoryDossier({
      bundles: [
        makeSinglePlayerWorldBundle("world.alpha", "player.alpha"),
        makeSinglePlayerWorldBundle("world.beta", "player.beta"),
      ],
    });

    assertFullObservatorySchemaConformance(multiWorldDossier);
    expect(multiWorldDossier.candidate_count).toBe(0);
    expect(multiWorldDossier.candidates).toEqual([]);
    expect(multiWorldDossier.observatory_analysis_run.trajectory_ids).toHaveLength(2);
    expect(multiWorldDossier.observatory_analysis_run.baseline_ids).toHaveLength(2);
    const byWorld = multiWorldDossier.features.by_world as Record<
      string,
      { totals: { unique_player_count: number }; coordination: { shared_target_count: number } }
    >;
    expect(byWorld["world.alpha"].totals.unique_player_count).toBe(1);
    expect(byWorld["world.alpha"].coordination.shared_target_count).toBe(0);
    expect(byWorld["world.beta"].totals.unique_player_count).toBe(1);
    expect(byWorld["world.beta"].coordination.shared_target_count).toBe(0);
  });

  it("restricts snapshot deltas to the retained trajectory window and ignores out-of-window stock changes", () => {
    const baseSnapshots = [
      {
        cycle: 0,
        sequence: 1,
        world_state: {
          world_id: "world.window-guard",
          cycle: 0,
          sequence: 1,
          rooms: {
            "room.hub": {
              room_id: "room.hub",
              entities: [{ entity_id: "entity.cache", stock_amount: 100 }],
            },
          },
        },
      },
      {
        cycle: 100,
        sequence: 2,
        world_state: {
          world_id: "world.window-guard",
          cycle: 100,
          sequence: 2,
          rooms: {
            "room.hub": {
              room_id: "room.hub",
              entities: [{ entity_id: "entity.cache", stock_amount: 0 }],
            },
          },
        },
      },
    ];

    const moveEvents = [101, 102, 103, 104, 105, 106].map((cycle, idx) => ({
      event_id: `evt.move.${cycle}`,
      event_type: "MOVE",
      cycle,
      sequence: 10 + idx,
      player_id: idx % 2 === 0 ? "player.a" : "player.b",
      controller_id: idx % 2 === 0 ? "ctrl.a" : "ctrl.b",
      payload: { operation: "MOVE", to_room_id: "room.hub" },
    }));

    // Case A: truncated window (early event at cycle 0 + 6 MOVE events at cycles 101-106, max window = 10)
    const truncatedDossier = runObservatoryDossier(
      {
        schema_version: "noema.study_export.v1",
        world_id: "world.window-guard",
        snapshots: baseSnapshots,
        events: [
          {
            event_id: "evt.early.0",
            event_type: "MOVE",
            cycle: 0,
            sequence: 1,
            player_id: "player.a",
            controller_id: "ctrl.a",
            payload: { operation: "MOVE", to_room_id: "room.hub" },
          },
          ...moveEvents,
        ],
      },
      {
        config: {
          schema_version: "observatory/0.3",
          max_trajectory_window_cycles: 10,
          max_features_per_vector: 64,
          max_baseline_records: 1000,
          max_candidates_per_run: 100,
          exceed_status: "PARTIAL",
        },
      },
    );

    assertFullObservatorySchemaConformance(truncatedDossier);
    expect(truncatedDossier.observatory_analysis_run.analysis_status).toBe("PARTIAL");
    expect(
      truncatedDossier.candidates.some((c) => c.detector_id === "resource_allocation_anomaly"),
    ).toBe(false);
    expect(truncatedDossier.features.settlement_and_resources.snapshot_stock_delta).toBeNull();
    expect(truncatedDossier.features.settlement_and_resources.resource_flux_total).toBe(0);
    expect(truncatedDossier.features.totals.out_of_window_snapshot_count).toBe(2);

    // Case B: only 6 MOVE events at cycles 101-106 with out-of-window snapshots at cycles 0 and 100
    const unTruncatedOutOfWindowDossier = runObservatoryDossier(
      {
        schema_version: "noema.study_export.v1",
        world_id: "world.window-guard",
        snapshots: baseSnapshots,
        events: moveEvents,
      },
      {
        config: {
          schema_version: "observatory/0.3",
          max_trajectory_window_cycles: 10,
          max_features_per_vector: 64,
          max_baseline_records: 1000,
          max_candidates_per_run: 100,
          exceed_status: "PARTIAL",
        },
      },
    );

    assertFullObservatorySchemaConformance(unTruncatedOutOfWindowDossier);
    expect(unTruncatedOutOfWindowDossier.candidate_count).toBe(0);
    expect(
      unTruncatedOutOfWindowDossier.features.settlement_and_resources.snapshot_stock_delta,
    ).toBeNull();
    expect(
      unTruncatedOutOfWindowDossier.features.settlement_and_resources.resource_flux_total,
    ).toBe(0);
  });

  it("fails closed on secret/PII injection in event payloads, metadata, notes, or filenames", () => {
    const bearerBundle = makeQualifyingStudyBundle();
    (bearerBundle.events[0].payload as Record<string, unknown>).note = "Bearer topsecret1234567890";
    expect(() => runObservatoryDossier(bearerBundle)).toThrow(/zero-secret guard/i);

    const apiKeyBundle = makeQualifyingStudyBundle();
    (apiKeyBundle.meta as Record<string, unknown>).notes = "leaked key sk-live-9876543210abcdef";
    expect(() => runObservatoryDossier(apiKeyBundle)).toThrow(/zero-secret guard/i);

    const ownerIdBundle = makeQualifyingStudyBundle();
    (ownerIdBundle.meta as Record<string, unknown>).owner_id = "usr_raw_owner_999";
    expect(() => runObservatoryDossier(ownerIdBundle)).toThrow(/zero-secret guard/i);

    const emailOwnerBundle = makeQualifyingStudyBundle();
    (emailOwnerBundle.meta as Record<string, unknown>).owner_id = "user@example.com";
    expect(() => runObservatoryDossier(emailOwnerBundle)).toThrow(/zero-secret guard/i);

    const uuidOwnerBundle = makeQualifyingStudyBundle();
    (uuidOwnerBundle.meta as Record<string, unknown>).owner_id = "123e4567-e89b-12d3-a456-426614174000";
    expect(() => runObservatoryDossier(uuidOwnerBundle)).toThrow(/zero-secret guard/i);

    const operatorOwnerBundle = makeQualifyingStudyBundle();
    (operatorOwnerBundle.meta as Record<string, unknown>).operator_owner_id = "player.alice";
    expect(() => runObservatoryDossier(operatorOwnerBundle)).toThrow(/zero-secret guard/i);

    // Safe in-world public entity/item owner_id (`player.*` / `org.*`) MUST pass cleanly!
    const safeOwnerBundle = makeQualifyingStudyBundle();
    (safeOwnerBundle.events[0].payload as Record<string, unknown>).owner_id = "player.alice";
    (safeOwnerBundle.events[1].payload as Record<string, unknown>).owner_id = "org.reach";
    expect(() => runObservatoryDossier(safeOwnerBundle)).not.toThrow();

    const emailBundle = makeQualifyingStudyBundle();
    (emailBundle.meta as Record<string, unknown>).contact = "operator@realcompany.io";
    expect(() => runObservatoryDossier(emailBundle)).toThrow(/zero-secret guard/i);

    const jwtBundle = makeQualifyingStudyBundle();
    (jwtBundle.events[1].payload as Record<string, unknown>).credential =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMSJ9.signature12345";
    expect(() => runObservatoryDossier(jwtBundle)).toThrow(/zero-secret guard/i);

    const authBundle = makeQualifyingStudyBundle();
    (authBundle.meta as Record<string, unknown>).authorization = "Basic dXNlcjpwYXNz";
    expect(() => runObservatoryDossier(authBundle)).toThrow(/zero-secret guard/i);

    expect(() =>
      runObservatoryDossier(makeQualifyingStudyBundle(), {
        sourceFilenames: ["/tmp/export_sk-live-secret123456.json"],
      }),
    ).toThrow(/zero-secret guard/i);
  });

  it("executes cleanly from CLI with --input, --config, --output-dir and fails non-zero on injected secret", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "psr2-n06-cli-"));
    try {
      const inputPath = join(tmpDir, "study-bundle.json");
      const configPath = join(tmpDir, "observatory-config.json");
      const outDir = join(tmpDir, "out");
      const poisonedInputPath = join(tmpDir, "poisoned-payload.json");

      writeFileSync(inputPath, JSON.stringify(makeQualifyingStudyBundle(), null, 2), "utf8");
      writeFileSync(
        configPath,
        JSON.stringify(
          {
            schema_version: "observatory/0.3",
            max_trajectory_window_cycles: 500,
            max_features_per_vector: 64,
            max_baseline_records: 1000,
            max_candidates_per_run: 100,
            exceed_status: "PARTIAL",
          },
          null,
          2,
        ),
        "utf8",
      );

      const proc = spawnSync(
        process.execPath,
        [
          DOSSIER_SCRIPT,
          "--input",
          inputPath,
          "--config",
          configPath,
          "--seed",
          "cli-seed-01",
          "--output-dir",
          outDir,
        ],
        { encoding: "utf8" },
      );
      expect(proc.status, proc.stderr).toBe(0);

      const runJson = JSON.parse(readFileSync(join(outDir, "observatory_analysis_run.json"), "utf8"));
      const auditJson = JSON.parse(readFileSync(join(outDir, "observatory_audit_record.json"), "utf8"));
      const dossierJson = JSON.parse(readFileSync(join(outDir, "phenomenon_dossier.json"), "utf8"));

      expect(validateObservatoryAnalysisRun(runJson).ok).toBe(true);
      expect(validateObservatoryAuditRecord(auditJson).ok).toBe(true);
      expect(dossierJson.candidate_count).toBeGreaterThanOrEqual(1);

      // Secret injection in payload via CLI must exit non-zero and not echo secret
      const poisoned = makeQualifyingStudyBundle();
      (poisoned.meta as Record<string, unknown>).password = "super-secret-password-999";
      writeFileSync(poisonedInputPath, JSON.stringify(poisoned, null, 2), "utf8");
      const badProc = spawnSync(
        process.execPath,
        [DOSSIER_SCRIPT, "--input", poisonedInputPath, "--output-dir", join(tmpDir, "bad-out")],
        { encoding: "utf8" },
      );
      expect(badProc.status).not.toBe(0);
      expect(badProc.stderr).not.toContain("super-secret-password-999");
      expect(existsSync(join(tmpDir, "bad-out", "observatory_analysis_run.json"))).toBe(false);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
