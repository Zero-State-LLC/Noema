import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { enrichEntity } from "../src/actions";
import { canonicalStateMaterial } from "../src/canonical-state";
import {
  LAB_AUDIT_SCHEMA_VERSION,
  LAB_RESULT_SCHEMA_VERSION,
  runPsr2TsLabAblation,
  validateLabAuditRecord,
  validateLabResultRecord,
  type TsLabAblationBundle,
} from "../src/psr2-ts-lab-runner";
import { createResearchCheckpoint, createScriptedController, type LabIntervention } from "../src/research-lab";
import type { PlayerPrincipal } from "../src/types";
import { createCheckpoint, type WorldRuntime } from "../src/world-actions";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../..");
const LAB_CLI_SCRIPT = join(REPO_ROOT, "scripts", "run_psr2_ts_lab_ablation.mjs");

function locateNoemaSpecsDir(): string | null {
  const candidates = [
    resolve(REPO_ROOT, "../Noema-Specs/specs"),
    "/home/myslef/projects/noema-suite/Noema-Specs/specs",
  ];
  for (const dir of candidates) {
    if (
      existsSync(join(dir, "lab-result.schema.json")) &&
      existsSync(join(dir, "lab-audit-record.schema.json"))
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

function assertFullLabSchemaConformance(bundle: TsLabAblationBundle) {
  const resCheck = validateLabResultRecord(bundle.lab_result);
  expect(resCheck.errors).toEqual([]);
  expect(resCheck.ok).toBe(true);
  expect(bundle.lab_result.schema_version).toBe(LAB_RESULT_SCHEMA_VERSION);
  expect(bundle.lab_result.failed_experiments_retained).toBe(true);

  const termAuditCheck = validateLabAuditRecord(bundle.lab_audit_record);
  expect(termAuditCheck.errors).toEqual([]);
  expect(termAuditCheck.ok).toBe(true);
  expect(bundle.lab_audit_record.schema_version).toBe(LAB_AUDIT_SCHEMA_VERSION);

  expect(bundle.lab_audit_records.length).toBeGreaterThanOrEqual(5);
  for (let i = 0; i < bundle.lab_audit_records.length; i += 1) {
    const rec = bundle.lab_audit_records[i];
    const check = validateLabAuditRecord(rec);
    expect(check.errors, `lab audit record ${i}`).toEqual([]);
    expect(check.ok).toBe(true);
    if (i === 0) {
      expect(rec.previous_digest).toBeNull();
    } else {
      expect(rec.previous_digest).toBe(bundle.lab_audit_records[i - 1].digest);
    }
  }
  expect(bundle.lab_audit_record).toEqual(bundle.lab_audit_records[bundle.lab_audit_records.length - 1]);

  const specsDir = locateNoemaSpecsDir();
  if (specsDir) {
    validateBatchWithExternalJsonSchema([
      { schemaPath: join(specsDir, "lab-result.schema.json"), instance: bundle.lab_result },
      { schemaPath: join(specsDir, "lab-audit-record.schema.json"), instance: bundle.lab_audit_record },
      ...bundle.lab_audit_records.map((rec) => ({
        schemaPath: join(specsDir, "lab-audit-record.schema.json"),
        instance: rec,
      })),
    ]);
  }
}

function makePrincipal(id: string): PlayerPrincipal {
  return {
    player_id: id,
    agent_id: `agent.${id}`,
    session_id: `sess.${id}`,
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
}

function makeCanonicalWorld(): WorldRuntime {
  return {
    world_id: "test.hosted-canonical.psr2-ts-lab",
    world_name: "PSR-2 TS Lab World",
    cycle: 1,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Relay Hub",
        description: "Central relay floor with an east corridor.",
        exits: [{ direction: "east", to_room_id: "room.depot" }],
        entities: [
          enrichEntity({
            entity_id: "entity.node-1",
            label: "salvage-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 6,
            max_stock: 6,
            regen_rate: 1,
          }),
          enrichEntity({
            entity_id: "entity.relay-1",
            label: "relay-1",
            entity_type: "INFRASTRUCTURE",
            condition: 40,
          }),
          enrichEntity({
            entity_id: "entity.lamp-1",
            label: "way-lamp",
            entity_type: "PROP",
          }),
        ],
      },
      "room.depot": {
        room_id: "room.depot",
        name: "Supply Depot",
        description: "Adjacent depot.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.spare-node",
            label: "spare-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 4,
            max_stock: 4,
          }),
        ],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    agreements: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

describe("PSR-2 Non-Mocked TypeScript Lab Counterfactual Ablation Runner (Slice N07 / ADR-014)", () => {
  it("executes real baseline, sham, and ablation arms on canonical TS engine with identical replay digests across repeated runs", async () => {
    const sourceWorld = makeCanonicalWorld();
    const beforeDigest = (await canonicalStateMaterial(sourceWorld)).state_digest;
    const checkpoint = await createResearchCheckpoint(sourceWorld, "psr2-n07-checkpoint");

    const alice = makePrincipal("player.alice");
    const controller = createScriptedController(alice, [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
      { command: "WAIT" },
    ]);

    const interventions: LabIntervention[] = [
      {
        intervention_id: "ablate.remove-node-1",
        kind: "ABLATION",
        op: "REMOVE_ENTITY",
        entity_id: "entity.node-1",
        room_id: "room.hub",
      },
    ];

    const runA = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.relay.ablation.001",
      source_intent_id: "intent.psr2.relay.001",
      source_candidate_ids: ["cand.resource_allocation_anomaly.001"],
      seed: "psr2-lab-seed-42",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint,
      controllers: [controller],
      interventions,
    });

    const runB = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.relay.ablation.001",
      source_intent_id: "intent.psr2.relay.001",
      source_candidate_ids: ["cand.resource_allocation_anomaly.001"],
      seed: "psr2-lab-seed-42",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint,
      controllers: [controller],
      interventions,
    });

    // Strict schema conformance (inline + live Noema-Specs JSON Schema)
    assertFullLabSchemaConformance(runA);

    // Deterministic replay digest equality across independent runs
    expect(runA.replay_digest).toBe(runB.replay_digest);
    expect(runA.bundle_digest).toBe(runB.bundle_digest);
    expect(runA.lab_result.digest).toBe(runB.lab_result.digest);
    expect(runA.lab_result).toEqual(runB.lab_result);
    expect(runA.lab_audit_records).toEqual(runB.lab_audit_records);

    // Real non-mocked canonical TS execution proofs
    expect(runA.execution_mode).toBe("CANONICAL_TS_REPLAY");
    expect(runA.production_mutated).toBe(false);
    expect(runA.lab_result.execution_status).toBe("COMPLETE");
    expect(runA.lab_result.interpretation).toBe("SUPPORTED");
    expect(runA.lab_result.claim_label).toBe("OBSERVED");
    expect(runA.lab_result.compiler_readiness).toBe("READY");
    expect(runA.lab_result.run_ids).toEqual([
      "run.baseline",
      "run.sham_control",
      "run.ablation",
      "run.replication",
    ]);

    const shamOutcome = runA.lab_result.control_outcomes.sham_control as Record<string, unknown>;
    expect(shamOutcome.status).toBe("PASSED");
    expect(shamOutcome.digests_equal).toBe(true);
    expect(shamOutcome.metrics_equal).toBe(true);

    const ablationOutcome = runA.lab_result.intervention_outcomes.ablation as Record<string, unknown>;
    expect(ablationOutcome.status).toBe("PRESENT_DIVERGED");
    expect(ablationOutcome.state_diverged).toBe(true);
    const causalDelta = ablationOutcome.causal_delta as Record<string, unknown>;
    expect(causalDelta.resource_transfers).toBe(-1);
    expect(causalDelta.repairs).toBe(-1);
    expect(causalDelta.influence_delta).toBe(-1);

    expect(runA.lab_result.replication_outcomes.EXACT_REPLAY).toBe("REPRODUCED");
    expect(runA.lab_result.replication_outcomes.deterministic_replay_verified).toBe(true);

    // Source WorldState remained 100% unmutated
    const afterDigest = (await canonicalStateMaterial(sourceWorld)).state_digest;
    expect(afterDigest).toBe(beforeDigest);
  });

  it("honestly preserves absent sham control, failing sham control, null ablation, and absent ablation without hiding failures", async () => {
    const sourceWorld = makeCanonicalWorld();
    const checkpoint = await createResearchCheckpoint(sourceWorld, "psr2-controls-check");
    const alice = makePrincipal("player.alice");
    const controller = createScriptedController(alice, [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
      { command: "WAIT" },
    ]);
    const validAblation: LabIntervention[] = [
      {
        intervention_id: "ablate.remove-node-1",
        kind: "ABLATION",
        op: "REMOVE_ENTITY",
        entity_id: "entity.node-1",
      },
    ];

    // 1. Absent sham control is preserved honestly (PARTIAL + INCONCLUSIVE + NOT_READY)
    const absentSham = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.absent-sham",
      source_intent_id: "intent.psr2.controls",
      source_candidate_ids: ["cand.controls.001"],
      seed: "seed-absent-sham",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint,
      controllers: [controller],
      interventions: validAblation,
      controls: { include_sham_control: false },
    });
    assertFullLabSchemaConformance(absentSham);
    expect(absentSham.lab_result.execution_status).toBe("PARTIAL");
    expect(absentSham.lab_result.interpretation).toBe("INCONCLUSIVE");
    expect(absentSham.lab_result.claim_label).toBe("NOT_COMPUTABLE");
    expect(absentSham.lab_result.compiler_readiness).toBe("NOT_READY");
    expect(absentSham.lab_result.control_outcomes.absent_controls).toContain("sham_control");
    expect((absentSham.lab_result.control_outcomes.sham_control as Record<string, unknown>).status).toBe(
      "ABSENT",
    );
    expect(absentSham.lab_result.confounds).toContain("MISSING_SHAM_CONTROL");

    // 2. Failing (contaminated) sham control executed on REAL TS engine is preserved as FAILED + REJECTED
    const failingSham = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.failing-sham",
      source_intent_id: "intent.psr2.controls",
      source_candidate_ids: ["cand.controls.002"],
      seed: "seed-failing-sham",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint,
      controllers: [controller],
      interventions: validAblation,
      controls: {
        include_sham_control: true,
        sham_intervention: {
          intervention_id: "sham.contaminated-stock-zero",
          kind: "PERTURBATION",
          op: "SET_ENTITY_STOCK",
          entity_id: "entity.node-1",
          stock_amount: 0,
        },
      },
    });
    assertFullLabSchemaConformance(failingSham);
    expect(failingSham.lab_result.compiler_readiness).toBe("REJECTED");
    expect(failingSham.lab_result.interpretation).toBe("INCONCLUSIVE");
    expect(failingSham.lab_result.claim_label).toBe("NOT_COMPUTABLE");
    expect(failingSham.lab_result.control_outcomes.failed_controls).toContain("sham_control");
    expect((failingSham.lab_result.control_outcomes.sham_control as Record<string, unknown>).status).toBe(
      "FAILED",
    );
    expect((failingSham.lab_result.control_outcomes.sham_control as Record<string, unknown>).digests_equal).toBe(
      false,
    );
    expect(failingSham.lab_result.confounds).toContain("SHAM_CONTROL_CONTAMINATED");
    expect(failingSham.lab_result.counterevidence.length).toBeGreaterThanOrEqual(1);

    // 3. Null-effect ablation (stock unchanged -> no state divergence) reports NOT_SUPPORTED honestly
    const nullAblation = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.null-ablation",
      source_intent_id: "intent.psr2.controls",
      source_candidate_ids: ["cand.controls.003"],
      seed: "seed-null-ablation",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint,
      controllers: [controller],
      interventions: [
        {
          intervention_id: "ablate.noop-stock-6",
          kind: "ABLATION",
          op: "SET_ENTITY_STOCK",
          entity_id: "entity.node-1",
          stock_amount: 6,
        },
      ],
    });
    assertFullLabSchemaConformance(nullAblation);
    expect(nullAblation.lab_result.execution_status).toBe("COMPLETE");
    expect(nullAblation.lab_result.interpretation).toBe("NOT_SUPPORTED");
    expect(nullAblation.lab_result.compiler_readiness).toBe("NOT_READY");
    expect((nullAblation.lab_result.intervention_outcomes.ablation as Record<string, unknown>).status).toBe(
      "PRESENT_NO_EFFECT",
    );

    // 4. Absent ablation (no interventions) is preserved honestly as PARTIAL + INCONCLUSIVE
    const absentAblation = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.absent-ablation",
      source_intent_id: "intent.psr2.controls",
      source_candidate_ids: ["cand.controls.004"],
      seed: "seed-absent-ablation",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint,
      controllers: [controller],
      interventions: [],
    });
    assertFullLabSchemaConformance(absentAblation);
    expect(absentAblation.lab_result.execution_status).toBe("PARTIAL");
    expect(absentAblation.lab_result.interpretation).toBe("INCONCLUSIVE");
    expect(absentAblation.lab_result.compiler_readiness).toBe("NOT_READY");
    expect(absentAblation.lab_result.control_outcomes.absent_controls).toContain("ablation");
  });

  it("fails closed on secret or raw PII injection in inputs, metadata, or filenames", async () => {
    const world = makeCanonicalWorld();
    const alice = makePrincipal("player.alice");
    const controller = createScriptedController(alice, [{ command: "ENTER_WORLD" }]);
    const interventions: LabIntervention[] = [
      { intervention_id: "ablate.node-1", kind: "ABLATION", op: "REMOVE_ENTITY", entity_id: "entity.node-1" },
    ];

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { note: "Authorization: Bearer super_secret_token_99999" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { owner_id: "raw-owner-secret-42" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { owner_id: "user@example.com" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { owner_id: "123e4567-e89b-12d3-a456-426614174000" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { operator_owner_id: "player.alice" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    // Real civilization world with built entity & crafted item (`owner_id: "player.alice"` / `"org.reach"`) passes cleanly!
    const ownedWorld = makeCanonicalWorld();
    ownedWorld.rooms["room.hub"].entities[1].owner_id = "org.reach";
    ownedWorld.items = {
      "item.test-1": {
        item_id: "item.test-1",
        archetype: "stabilizer_kit",
        label: "Stabilizer Kit",
        category: "CONSUMABLE",
        quality: "STANDARD",
        condition: 100,
        max_condition: 100,
        bulk: 1,
        equipped_bulk: 1,
        location: { kind: "ROOM", room_id: "room.hub" },
        owner_id: "player.alice",
        creator_id: "player.alice",
        forged_cycle: 1,
      },
    };
    const safeOwnedRes = await runPsr2TsLabAblation({
      world_state: ownedWorld,
      controllers: [controller],
      interventions,
    });
    expect(safeOwnedRes.execution_mode).toBe("CANONICAL_TS_REPLAY");
    expect(safeOwnedRes.lab_result.execution_status).toBe("COMPLETE");

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { note: "sk-live-secretapikey1234567890" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        metadata: { contact: "researcher@private-domain.org" },
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        source_filenames: ["/tmp/lab_credential_leak.json"],
      }),
    ).rejects.toThrow(/zero-secret guard/i);

    await expect(
      runPsr2TsLabAblation({
        world_state: world,
        controllers: [controller],
        interventions,
        source_filenames: ["/tmp/export_sk-live-secret123456.json"],
      }),
    ).rejects.toThrow(/zero-secret guard/i);
  });

  it("preserves a supplied earlier Checkpoint snapshot when paired with a later mutated world_state", async () => {
    const earlyWorld = makeCanonicalWorld();
    const earlyCheckpoint = createCheckpoint(earlyWorld, "early-stock-6-checkpoint");

    // Simulate a later world_state where entity.node-1 has been completely depleted (stock_amount = 0)
    const laterWorld = structuredClone(earlyWorld);
    laterWorld.cycle = 5;
    laterWorld.sequence = 42;
    const laterNode = laterWorld.rooms["room.hub"].entities.find((e) => e.entity_id === "entity.node-1");
    expect(laterNode).toBeDefined();
    laterNode!.stock_amount = 0;
    const laterDigestBefore = (await canonicalStateMaterial(laterWorld)).state_digest;

    const alice = makePrincipal("player.alice");
    const controller = createScriptedController(alice, [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
      { command: "WAIT" },
    ]);

    const result = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.preserve-checkpoint",
      source_intent_id: "intent.psr2.preserve-checkpoint",
      source_candidate_ids: ["cand.checkpoint.001"],
      seed: "seed-preserve-cp",
      steps: 4,
      base_now_ms: 1_700_000_000_000,
      checkpoint: earlyCheckpoint,
      world_state: laterWorld,
      controllers: [controller],
      interventions: [
        {
          intervention_id: "ablate.remove-node-1",
          kind: "ABLATION",
          op: "REMOVE_ENTITY",
          entity_id: "entity.node-1",
          room_id: "room.hub",
        },
      ],
    });

    assertFullLabSchemaConformance(result);

    // Baseline replayed from earlyCheckpoint's stock_amount=6 (NOT laterWorld's stock_amount=0),
    // so HARVEST and REPAIR both succeeded on baseline and diverged on ablation.
    const baseline = result.lab_result.control_outcomes.baseline as { metrics: { resource_transfers: number; repairs: number } };
    expect(baseline.metrics.resource_transfers).toBe(1);
    expect(baseline.metrics.repairs).toBe(1);
    const ablation = result.lab_result.intervention_outcomes.ablation as {
      causal_delta: { resource_transfers: number; repairs: number; state_diverged: boolean };
    };
    expect(ablation.causal_delta.resource_transfers).toBe(-1);
    expect(ablation.causal_delta.repairs).toBe(-1);
    expect(ablation.causal_delta.state_diverged).toBe(true);
    expect(result.reproducibility_refs.source_cycle).toBe(earlyCheckpoint.cycle);
    expect(result.reproducibility_refs.source_sequence).toBe(earlyCheckpoint.sequence);

    // The supplied laterWorld itself was never mutated.
    expect(laterWorld.rooms["room.hub"].entities.find((e) => e.entity_id === "entity.node-1")?.stock_amount).toBe(0);
    expect((await canonicalStateMaterial(laterWorld)).state_digest).toBe(laterDigestBefore);
  });

  it("executes end-to-end via Node CLI (scripts/run_psr2_ts_lab_ablation.mjs) using real esbuild-compiled TS Lab engine", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "psr2-n07-cli-"));
    try {
      const specPath = join(tmpDir, "ablation-spec.json");
      const dossierPath = join(tmpDir, "dossier.json");
      const outDirA = join(tmpDir, "out-a");
      const outDirB = join(tmpDir, "out-b");

      const specPayload = {
        experiment_id: "exp.psr2.cli.001",
        source_intent_id: "intent.psr2.cli.001",
        seed: "psr2-cli-seed-77",
        steps: 4,
        base_now_ms: 1_700_000_000_000,
        world_state: makeCanonicalWorld(),
        controllers: [
          {
            principal: makePrincipal("player.alice"),
            script: [
              { command: "ENTER_WORLD" },
              { command: "HARVEST", arguments: { entity_id: "entity.node-1", amount: 1 } },
              { command: "REPAIR", arguments: { entity_id: "entity.relay-1" } },
              { command: "WAIT" },
            ],
          },
        ],
        interventions: [
          {
            intervention_id: "ablate.remove-node-1",
            kind: "ABLATION",
            op: "REMOVE_ENTITY",
            entity_id: "entity.node-1",
            room_id: "room.hub",
          },
        ],
      };

      writeFileSync(specPath, JSON.stringify(specPayload, null, 2), "utf8");
      writeFileSync(
        dossierPath,
        JSON.stringify(
          {
            candidates: [{ candidate_id: "cand.from_dossier.001" }],
          },
          null,
          2,
        ),
        "utf8",
      );

      const procA = spawnSync(
        process.execPath,
        [LAB_CLI_SCRIPT, "--input", specPath, "--dossier", dossierPath, "--output-dir", outDirA],
        { encoding: "utf8" },
      );
      expect(procA.status, procA.stderr).toBe(0);

      const procB = spawnSync(
        process.execPath,
        [LAB_CLI_SCRIPT, "--input", specPath, "--dossier", dossierPath, "--output-dir", outDirB],
        { encoding: "utf8" },
      );
      expect(procB.status, procB.stderr).toBe(0);

      const bundleA = JSON.parse(
        readFileSync(join(outDirA, "ts_lab_ablation_bundle.json"), "utf8"),
      ) as TsLabAblationBundle;
      const bundleB = JSON.parse(
        readFileSync(join(outDirB, "ts_lab_ablation_bundle.json"), "utf8"),
      ) as TsLabAblationBundle;

      assertFullLabSchemaConformance(bundleA);
      expect(bundleA.replay_digest).toBe(bundleB.replay_digest);
      expect(bundleA.lab_result.digest).toBe(bundleB.lab_result.digest);
      expect(bundleA.lab_result.source_candidate_ids).toEqual(["cand.from_dossier.001"]);
      expect(bundleA.lab_result.compiler_readiness).toBe("READY");
      expect(bundleA.execution_mode).toBe("CANONICAL_TS_REPLAY");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
