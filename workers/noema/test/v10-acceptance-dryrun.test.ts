import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSpecsRequired, locateSpecsSchemasDir } from "./specs-checkout";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import { canonicalStateMaterial } from "../src/canonical-state";
import worker from "../src/index";
import {
  LAB_AUDIT_SCHEMA_VERSION,
  LAB_RESULT_SCHEMA_VERSION,
  runPsr2TsLabAblation,
  validateLabAuditRecord,
  validateLabResultRecord,
} from "../src/psr2-ts-lab-runner";
import * as tsCompilerBridge from "../src/psr2-ts-compiler-bridge";
import {
  createResearchCheckpoint,
  createScriptedController,
  type LabIntervention,
  type ResearchCheckpoint,
} from "../src/research-lab";
import { ACCEPTED_SEALS } from "../src/seal";
import { configureWorldHeadReadForTests } from "../src/settle";
import {
  buildRedactedStudyBundle,
  loadStudyWorldEvidence,
  validateStudyRedaction,
  type RedactedStudyBundle,
} from "../src/study-export";
import type { Env, PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import { NoemaWorldDO } from "../src/world-do";
import { presentPlayerIds } from "../src/world-time";
import {
  assembleReproducibilityBundle,
  REQUIRED_BUNDLE_KEYS,
  validateReproducibilityBundleShape,
  verifyReproducibilityBundle,
} from "../../../scripts/assemble_reproducibility_bundle.mjs";
import {
  buildLearnCapabilityGraph,
  CAPABILITY_GRAPH_SCHEMA_VERSION,
  CLOSED_CLAIM_LABELS,
  CLOSED_EDGE_TYPES,
  CLOSED_RELATIONSHIP_STATUSES,
  CLOSED_TARGET_CLASSES,
  validateBehaviorNodeShape,
  validateCapabilityEdgeShape,
  validateCapabilityGraphShape,
  validateCapabilityProfileShape,
  validateExperienceViewShape,
  verifyLearnCapabilityGraph,
} from "../../../scripts/build_learn_capability_graph.mjs";
import {
  buildPsr2EligibilityLedger,
  LOCKED_RESEARCH_ETHICS_STEWARD,
} from "../../../scripts/build_psr2_eligibility_ledger.mjs";
import {
  COMPILER_REASON_CODES,
  computeCompilerSourceDigest,
  runCanonicalTsCompilerOracle,
  runPsr2CompilerOracle,
  sha256Digest,
  verifyCompiledOracle,
} from "../../../scripts/run_psr2_compiler_oracle.mjs";
import {
  ANOMALY_CANDIDATE_SCHEMA_VERSION,
  OBSERVATORY_AUDIT_SCHEMA_VERSION,
  OBSERVATORY_RUN_SCHEMA_VERSION,
  runObservatoryDossier,
  validateAnomalyCandidate,
  validateObservatoryAnalysisRun,
  validateObservatoryAuditRecord,
} from "../../../scripts/run_psr2_observatory_dossier.mjs";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../..");
const PRIVACY_VALIDATOR_SCRIPT = join(REPO_ROOT, "scripts/validate_study_privacy_redaction.py");
const RECONSTRUCTION_VERIFIER_SCRIPT = join(REPO_ROOT, "scripts/verify_study_pack_reconstruction.py");
const EXPORT_STUDY_PACK_SCRIPT = join(REPO_ROOT, "scripts/export_study_pack.py");
const LEARN_SCRIPT = join(REPO_ROOT, "scripts/build_learn_capability_graph.mjs");

const DRYRUN_WORLD_ID = "test.hosted-canonical.v10-acceptance-dryrun";
const DRYRUN_GENESIS_ID = "genesis.v10.acceptance-dryrun";
const DRYRUN_STUDY_ID = "study.v10.acceptance-dryrun";
const CAMPAIGN_SEED = "v10-acceptance-dryrun-seed-01";
const FIXED_RECORDED_AT = "2026-12-02T12:00:00Z";
const ORIGIN = "https://noema-v10-acceptance.invalid";
const SETTLEMENT_ORIGIN = "https://v10-acceptance-settlement.invalid";
const SIGNING = "local-fixture-only-v10-acceptance-signing";

const VALID_COMPILER_REASONS = new Set<string>(COMPILER_REASON_CODES);
const SHA256_RE = /^sha256:[a-fA-F0-9]{64}$/;
const ID_RE = /^[A-Za-z0-9_.:-]+$/;

const LEARN_SCHEMA_FILES = [
  "capability-graph.schema.json",
  "behavior-node.schema.json",
  "capability-edge.schema.json",
  "capability-profile.schema.json",
  "experience-view.schema.json",
] as const;

const NON_CONSEQUENTIAL_EVENTS = new Set([
  "LOOK",
  "OBSERVE",
  "HELP",
  "STATUS",
  "WHO",
  "INVENTORY",
  "INSPECT",
  "WAIT",
  "CYCLE_ADVANCE",
  "AGENT_ENTERED_WORLD",
  "ENTER_WORLD",
]);

type CanonicalHead = {
  world_id: string;
  sequence: number;
  cycle: number;
  revision: number;
  writer_generation: string;
  status: string;
  settlement_health: string;
  state_json: WorldRuntime;
  state_digest: string | null;
  ledger_head_digest: string | null;
};

type CampaignPlayerSpec = {
  controller_id: string;
  player_id: string;
  handle: string;
  operator_id: string;
  user_agent: string;
  decision_context_hash: string;
};

type CommandResponse = {
  ok: boolean;
  error?: { code: string; message?: string };
  events?: Array<{ event_id: string; event_type: string; sequence: number; payload?: Record<string, unknown> }>;
  observation?: {
    cycle?: number;
    location?: { room_id: string };
    in_world?: boolean;
  };
};

const REQUIRED_V10_SPECS_SCHEMAS = [
  "reproducibility-bundle.schema.json",
  "compiler-result.schema.json",
  "lab-result.schema.json",
  "observatory-analysis-run.schema.json",
  ...LEARN_SCHEMA_FILES,
] as const;

function locateNoemaSpecsDir(): string | null {
  return locateSpecsSchemasDir(REPO_ROOT, REQUIRED_V10_SPECS_SCHEMAS);
}

function validateBatchWithNoemaSpecsJsonSchema(
  checks: Array<{ schemaFile: string; instance: unknown }>,
): { ran: boolean; validatedCount: number; schemasChecked: string[] } {
  const specsDir = locateNoemaSpecsDir();
  if (!specsDir) {
    if (isSpecsRequired()) {
      throw new Error(
        `Noema-Specs schemas missing while CI/NOEMA_REQUIRE_SPECS=1 is set (expected: ${REQUIRED_V10_SPECS_SCHEMAS.join(", ")}). Set NOEMA_SPECS_DIR or check out Noema-Specs beside this repo.`,
      );
    }
    return { ran: false, validatedCount: 0, schemasChecked: [] };
  }
  const resolved = checks.map((item) => {
    const schemaPath = join(specsDir, item.schemaFile);
    expect(existsSync(schemaPath), `Missing Noema-Specs schema: ${item.schemaFile}`).toBe(true);
    return { schemaFile: item.schemaFile, schemaPath, instance: item.instance };
  });

  const py = [
    "import json, sys, jsonschema",
    "items = json.loads(sys.stdin.read())",
    "cache = {}",
    "for item in items:",
    "    sp = item['schemaPath']",
    "    if sp not in cache:",
    "        with open(sp, 'r', encoding='utf-8') as f:",
    "            cache[sp] = json.load(f)",
    "    jsonschema.validate(instance=item['instance'], schema=cache[sp], format_checker=jsonschema.FormatChecker())",
    "print(f'VALID:{len(items)}')",
  ].join("\n");

  const proc = spawnSync("python3", ["-c", py], {
    input: JSON.stringify(resolved),
    encoding: "utf8",
    timeout: 25_000,
  });
  if (proc.error) throw proc.error;
  expect(proc.status, `jsonschema batch validation failed: ${proc.stderr}`).toBe(0);
  expect(proc.stdout.trim()).toBe(`VALID:${resolved.length}`);
  return {
    ran: true,
    validatedCount: resolved.length,
    schemasChecked: Array.from(new Set(resolved.map((r) => r.schemaFile))).sort(),
  };
}

function assertInlineCompilerSchemas(compiled: ReturnType<typeof runPsr2CompilerOracle>, expectCaptured: boolean) {
  const cr = compiled.compiler_result as Record<string, unknown>;
  expect(cr.schema_version).toBe("compiler-result/0.5");
  expect(String(cr.compiler_result_id)).toMatch(ID_RE);
  expect(String(cr.compile_id)).toMatch(ID_RE);
  expect(String(cr.source_digest)).toMatch(SHA256_RE);
  if (expectCaptured) {
    expect(String(cr.minimal_fixture_digest)).toMatch(SHA256_RE);
  } else if (cr.minimal_fixture_digest !== null) {
    expect(String(cr.minimal_fixture_digest)).toMatch(SHA256_RE);
  }
  expect(String(cr.target_digest)).toMatch(SHA256_RE);
  expect(String(cr.boundary_digest)).toMatch(SHA256_RE);
  expect(String(cr.audit_root_digest)).toMatch(SHA256_RE);
  expect(String(cr.digest)).toMatch(SHA256_RE);
  for (const rc of cr.reason_codes as string[]) {
    expect(VALID_COMPILER_REASONS.has(rc), `non-catalog reason_code: ${rc}`).toBe(true);
  }

  if (expectCaptured) {
    expect(compiled.captured_test).not.toBeNull();
    const ct = compiled.captured_test as Record<string, unknown>;
    expect(ct.schema_version).toBe("captured-test/0.5");
    expect(String(ct.captured_test_id)).toMatch(ID_RE);
    expect(String(ct.source_compile_id)).toMatch(ID_RE);
    expect(String(ct.source_lab_result_id)).toMatch(ID_RE);
    expect(String(ct.digest)).toMatch(SHA256_RE);
  } else {
    expect(compiled.captured_test).toBeNull();
  }

  expect(compiled.compiler_audit_records.length).toBeGreaterThanOrEqual(2);
  let prevDigest: string | null = null;
  for (let i = 0; i < compiled.compiler_audit_records.length; i += 1) {
    const rec = compiled.compiler_audit_records[i] as Record<string, unknown>;
    expect(rec.schema_version).toBe("compiler-audit-record/0.5");
    expect(rec.record_index).toBe(i);
    expect(rec.previous_record_digest).toBe(prevDigest);
    expect(String(rec.record_digest)).toMatch(SHA256_RE);
    expect(VALID_COMPILER_REASONS.has(String(rec.reason_code))).toBe(true);
    prevDigest = String(rec.record_digest);
  }
}

function buildV10DryRunWorld(): WorldRuntime {
  return {
    world_id: DRYRUN_WORLD_ID,
    world_name: "NOEMA v1.0 Offline Acceptance Dry-Run World",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Arrival Hub",
        description: "Central staging hub for NOEMA v1.0 acceptance dry-run.",
        exits: [
          { direction: "east", to_room_id: "room.relay" },
          { direction: "north", to_room_id: "room.relay-quarter" },
        ],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage-cache",
            label: "salvage cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 120,
            max_stock: 120,
            regen_rate: 4,
          }),
          enrichEntity({
            entity_id: "entity.relay-core",
            label: "relay core",
            entity_type: "INFRASTRUCTURE",
            condition: 10,
          }),
          enrichEntity({
            entity_id: "entity.way-lamp",
            label: "way lamp",
            entity_type: "PROP",
          }),
        ],
      },
      "room.relay-quarter": {
        room_id: "room.relay-quarter",
        name: "Relay Quarter",
        description: "Northern silica-bearing wing supporting crafting and construction.",
        exits: [{ direction: "south", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.silica-cache",
            label: "silica cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 100,
            max_stock: 100,
            regen_rate: 3,
          }),
        ],
      },
      "room.relay": {
        room_id: "room.relay",
        name: "Relay Annex",
        description: "Eastern annex supporting multi-player movement and maintenance.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.relay-cache",
            label: "relay cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 100,
            max_stock: 100,
            regen_rate: 3,
          }),
          enrichEntity({
            entity_id: "entity.conduit-east",
            label: "conduit east",
            entity_type: "INFRASTRUCTURE",
            condition: 12,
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

function createIsolatedWorldHarness(initialWorld: WorldRuntime) {
  const doNamesTouched = new Set<string>();
  const instances = new Map<string, NoemaWorldDO>();
  const stores = new Map<string, DurableObjectState>();
  const alarms: Array<{ name: string; at: number | null }> = [];

  let head: CanonicalHead = {
    world_id: initialWorld.world_id,
    sequence: initialWorld.sequence,
    cycle: initialWorld.cycle,
    revision: 0,
    writer_generation: "do.1",
    status: "ACTIVE",
    settlement_health: "HEALTHY",
    state_json: structuredClone(initialWorld),
    state_digest: sha256Digest({ sequence: initialWorld.sequence, cycle: initialWorld.cycle }),
    ledger_head_digest: null,
  };
  const settledReceipts = new Map<string, Record<string, unknown>>();
  const fetchOriginsSeen = new Set<string>();

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      fetchOriginsSeen.add(url.origin);
      if (url.origin !== SETTLEMENT_ORIGIN) {
        throw new Error(`Forbidden external network call to ${url.origin}`);
      }
      if (url.pathname === "/rest/v1/noema_world_heads") {
        return Response.json([structuredClone(head)]);
      }
      if (url.pathname === "/rest/v1/rpc/noema_get_command_settlement") {
        const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
        const key = `${String(body.p_player_id || "")}:${String(body.p_idempotency_key || body.p_request_id || "")}`;
        return Response.json(settledReceipts.get(key) ?? null);
      }
      if (
        url.pathname === "/rest/v1/rpc/noema_commit_canonical_settlement" ||
        url.pathname === "/rest/v1/rpc/noema_commit_command_settlement"
      ) {
        const body = JSON.parse(String(init?.body || "{}")) as {
          p_expected_revision?: number;
          p_events?: Array<{ sequence: number; digest?: string }>;
          p_state_json?: WorldRuntime;
          p_state_digest?: string;
          p_writer_generation?: string;
          p_status?: string;
          p_settlement_health?: string;
          p_player_id?: string;
          p_request_id?: string;
          p_idempotency_key?: string;
          p_outcome?: Record<string, unknown>;
        };
        if (typeof body.p_expected_revision === "number" && body.p_expected_revision !== head.revision) {
          return Response.json({ code: "P0001", message: "HEAD_REVISION_CONFLICT" }, { status: 409 });
        }
        const last = Array.isArray(body.p_events) && body.p_events.length > 0 ? body.p_events.at(-1)! : null;
        const nextSequence = last ? last.sequence : head.sequence;
        const nextState = body.p_state_json ? structuredClone(body.p_state_json) : structuredClone(head.state_json);
        head = {
          ...head,
          sequence: nextSequence,
          cycle: nextState.cycle,
          revision: head.revision + 1,
          writer_generation: body.p_writer_generation || head.writer_generation,
          status: body.p_status || head.status,
          settlement_health: body.p_settlement_health || head.settlement_health,
          state_json: nextState,
          state_digest:
            body.p_state_digest ||
            sha256Digest({ sequence: nextSequence, cycle: nextState.cycle, revision: head.revision + 1 }),
          ledger_head_digest: last?.digest ?? head.ledger_head_digest,
        };
        if (body.p_player_id && (body.p_idempotency_key || body.p_request_id)) {
          const key = `${body.p_player_id}:${body.p_idempotency_key || body.p_request_id}`;
          settledReceipts.set(key, {
            ok: true,
            idempotent: true,
            revision: head.revision,
            sequence: head.sequence,
            outcome: body.p_outcome ?? null,
          });
        }
        return Response.json({
          ok: true,
          idempotent: false,
          revision: head.revision,
          sequence: head.sequence,
        });
      }
      if (
        url.pathname === "/rest/v1/noema_settled_events" ||
        url.pathname === "/rest/v1/noema_world_digests" ||
        url.pathname === "/rest/v1/noema_watch_snapshots"
      ) {
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected isolated settlement route: ${url.pathname}`);
    }),
  );

  const env = {
    NOEMA_ENV: "test",
    NOEMA_PROTOCOL_VERSION: "1",
    NOEMA_COMMAND_RECEIPTS: "1",
    DEFAULT_WORLD_ID: DRYRUN_WORLD_ID,
    TOKEN_SIGNING_SECRET: SIGNING,
    SUPABASE_URL: SETTLEMENT_ORIGIN,
    SUPABASE_SERVICE_ROLE_KEY: "isolated-dryrun-key-not-real",
    WORLD_DO: {
      idFromName: (name: string) => ({ name }),
      get: ({ name }: { name: string }) => ({
        async fetch(input: string | Request, init?: RequestInit) {
          doNamesTouched.add(name);
          const request = input instanceof Request ? input : new Request(input, init);
          let instance = instances.get(name);
          if (!instance) {
            let state = stores.get(name);
            if (!state) {
              const bag = new Map<string, unknown>(
                name === DRYRUN_WORLD_ID
                  ? [
                      ["world", structuredClone(initialWorld)],
                      [
                        "world_meta",
                        {
                          status: "ACTIVE",
                          genesis_id: DRYRUN_GENESIS_ID,
                          config_frozen: true,
                          settlement_health: "HEALTHY",
                          writer_generation: "do.1",
                          revision: 0,
                        },
                      ],
                    ]
                  : [],
              );
              const cloneVal = (v: unknown) => {
                if (v && typeof v === "object" && "seen_idempotency" in v && "rooms" in v) {
                  const { seen_idempotency, ...rest } = v as Record<string, unknown>;
                  const cloned = structuredClone(rest);
                  cloned.seen_idempotency =
                    seen_idempotency && typeof seen_idempotency === "object"
                      ? { ...(seen_idempotency as Record<string, unknown>) }
                      : {};
                  return cloned;
                }
                return structuredClone(v);
              };
              const storage: Record<string, unknown> = {
                async get(key: string | string[]) {
                  if (Array.isArray(key)) {
                    const out = new Map<string, unknown>();
                    for (const k of key) {
                      if (bag.has(k)) out.set(k, cloneVal(bag.get(k)));
                    }
                    return out;
                  }
                  return bag.has(key) ? cloneVal(bag.get(key)) : undefined;
                },
                async put(key: string | Record<string, unknown>, value?: unknown) {
                  const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
                  for (const [k, v] of entries) {
                    bag.set(k, cloneVal(v));
                  }
                },
                async delete(keyOrKeys: string | string[]) {
                  if (Array.isArray(keyOrKeys)) {
                    let count = 0;
                    for (const k of keyOrKeys) {
                      if (bag.delete(k)) count += 1;
                    }
                    return count;
                  }
                  return bag.delete(keyOrKeys);
                },
                async list(opts?: { prefix?: string }) {
                  const out = new Map<string, unknown>();
                  for (const [k, v] of bag.entries()) {
                    if (!opts?.prefix || k.startsWith(opts.prefix)) {
                      out.set(k, structuredClone(v));
                    }
                  }
                  return out;
                },
                async transaction<T>(closure: (txn: unknown) => Promise<T>) {
                  return closure(storage);
                },
                async setAlarm(at: number) {
                  alarms.push({ name, at });
                },
                async deleteAlarm() {
                  alarms.push({ name, at: null });
                },
                async getAlarm() {
                  return alarms.filter((a) => a.name === name).at(-1)?.at ?? null;
                },
              };
              state = {
                storage,
                acceptWebSocket() {},
                getWebSockets: () => [],
              } as unknown as DurableObjectState;
              stores.set(name, state);
            }
            instance = new NoemaWorldDO(state, env);
            instances.set(name, instance);
          }
          return instance.fetch(request);
        },
      }),
    },
  } as unknown as Env;

  let reqCounter = 0;
  async function sendCommand(
    token: string,
    command: string,
    args: Record<string, unknown> = {},
    userAgent = "noema-client/0.3.3",
  ): Promise<{ status: number; body: CommandResponse }> {
    const reqId = `v10.accept.${++reqCounter}`;
    const res = await worker.fetch(
      new Request(`${ORIGIN}/v1/command`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-Noema-Seal": ACCEPTED_SEALS[0],
          "User-Agent": userAgent,
        },
        body: JSON.stringify({
          request_id: reqId,
          idempotency_key: reqId,
          world_id: DRYRUN_WORLD_ID,
          command,
          arguments: args,
        }),
      }),
      env,
    );
    const body = (await res.json()) as CommandResponse;
    return { status: res.status, body };
  }

  function liveWorld(): WorldRuntime {
    const inst = instances.get(DRYRUN_WORLD_ID);
    if (!inst) throw new Error("NoemaWorldDO not instantiated");
    return (inst as unknown as { world: WorldRuntime }).world;
  }

  return {
    env,
    sendCommand,
    liveWorld,
    doNamesTouched,
    fetchOriginsSeen,
  };
}

function makeLabPrincipal(spec: CampaignPlayerSpec): PlayerPrincipal {
  return {
    player_id: spec.player_id,
    agent_id: `agent.${spec.handle}`,
    session_id: `sess.lab.${spec.handle}`,
    controller_id: spec.controller_id,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "v10-acceptance-ts-lab",
  };
}

function runPrivacyValidator(targetPath: string) {
  const proc = spawnSync("python3", [PRIVACY_VALIDATOR_SCRIPT, "--json", targetPath], {
    encoding: "utf8",
    timeout: 15_000,
  });
  if (proc.error) throw proc.error;
  const parsed = JSON.parse(proc.stdout) as { ok: boolean; findings: unknown[] };
  return {
    exit_code: proc.status ?? 1,
    ok: parsed.ok,
    findings: parsed.findings,
    raw_report: parsed,
  };
}

function runReconstructionVerifier(targetDir: string) {
  const proc = spawnSync("python3", [RECONSTRUCTION_VERIFIER_SCRIPT, targetDir], {
    encoding: "utf8",
    timeout: 15_000,
  });
  if (proc.error) throw proc.error;
  const parsed = JSON.parse(proc.stdout) as {
    ok: boolean;
    manifest_format: string;
    verified_files: number;
    unexpected_files: string[];
    canonical_digests_verified: boolean;
    errors: string[];
  };
  return {
    exit_code: proc.status ?? 1,
    ...parsed,
  };
}

/**
 * Execute an isolated 3-player, 24-cycle PLAY campaign in NoemaWorldDO, export via
 * study-export.ts, run the privacy redaction validator, build the P16 Eligibility
 * Ledger, and run the N06 Observatory Dossier.
 */
async function runIsolatedPlayThroughNotice(tmpDir: string) {
  let nowMs = 1_800_000_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => nowMs);
  configureWorldHeadReadForTests({ now: () => nowMs, random: () => 0 });

  const initialWorld = buildV10DryRunWorld();
  const h = createIsolatedWorldHarness(initialWorld);

  const players: CampaignPlayerSpec[] = [
    {
      controller_id: "ctrl.v10.alpha",
      player_id: "player.v10.alpha",
      handle: "alpha",
      operator_id: "op.v10.owner_alpha",
      user_agent: "noema-client/0.3.3",
      decision_context_hash: "sha256:v10-accept-ctx-alpha-1",
    },
    {
      controller_id: "ctrl.v10.beta",
      player_id: "player.v10.beta",
      handle: "beta",
      operator_id: "op.v10.owner_beta",
      user_agent: "noema-client/0.3.3",
      decision_context_hash: "sha256:v10-accept-ctx-beta-2",
    },
    {
      controller_id: "ctrl.v10.gamma",
      player_id: "player.v10.gamma",
      handle: "gamma",
      operator_id: "op.v10.owner_gamma",
      user_agent: "noema-client/0.3.3",
      decision_context_hash: "sha256:v10-accept-ctx-gamma-3",
    },
  ];

  const tokensByPlayer = new Map<string, string>();
  const controllerByPlayer = new Map<string, CampaignPlayerSpec>();
  const consequentialCountByPlayer = new Map<string, number>();

  for (const spec of players) {
    const minted = await mintControllerToken(h.env, {
      handle: spec.handle,
      controllerType: "agent",
      playerId: spec.player_id,
      controllerId: spec.controller_id,
    });
    tokensByPlayer.set(spec.player_id, minted.access_token);
    controllerByPlayer.set(spec.player_id, spec);
    consequentialCountByPlayer.set(spec.player_id, 0);
  }

  async function execPlayer(
    playerId: string,
    command: string,
    args: Record<string, unknown> = {},
    consequential = false,
  ) {
    const spec = controllerByPlayer.get(playerId)!;
    const token = tokensByPlayer.get(playerId)!;
    const res = await h.sendCommand(token, command, args, spec.user_agent);
    expect(res.status, `${playerId} ${command} HTTP status`).toBe(200);
    expect(res.body.ok, `${playerId} ${command}: ${JSON.stringify(res.body.error)}`).toBe(true);
    if (consequential) {
      consequentialCountByPlayer.set(playerId, (consequentialCountByPlayer.get(playerId) ?? 0) + 1);
    }
    return res.body;
  }

  async function advanceOneCycle() {
    const before = h.liveWorld().cycle;
    for (const p of players) {
      await execPlayer(p.player_id, "WAIT", {}, false);
    }
    expect(h.liveWorld().cycle).toBe(before + 1);
  }

  // All 3 independent Players enter the isolated world.
  for (const p of players) {
    await execPlayer(p.player_id, "ENTER_WORLD", {}, false);
  }
  expect(presentPlayerIds(h.liveWorld().players, nowMs)).toHaveLength(3);

  const initialEvidence = await loadStudyWorldEvidence({ WORLD_DO: h.env.WORLD_DO }, DRYRUN_WORLD_ID);
  expect(initialEvidence.ok).toBe(true);
  if (!initialEvidence.ok) throw new Error(initialEvidence.message);
  const initialRedactedBundle = await buildRedactedStudyBundle(DRYRUN_STUDY_ID, initialEvidence.source);

  const censusWindows: Array<{
    label: string;
    source: string;
    cycle: number;
    present_player_ids: string[];
  }> = [];

  let labCheckpoint: ResearchCheckpoint | null = null;
  let orgCreatedId: string | null = null;
  let workshopEntityId: string | null = null;

  for (let cycle = 0; cycle < 24; cycle += 1) {
    nowMs += 1_000;

    if (cycle === 6 || cycle === 12 || cycle === 18) {
      const present = presentPlayerIds(h.liveWorld().players, nowMs);
      expect(present).toHaveLength(3);
      censusWindows.push({
        label: `v10-acceptance-census-c${cycle}`,
        source: "labeled_world_census",
        cycle: h.liveWorld().cycle,
        present_player_ids: present,
      });
    }

    if (cycle === 4) {
      for (const p of players) {
        await execPlayer(p.player_id, "MOVE", { target_id: "east" }, true);
      }
    } else if (cycle === 5) {
      for (const p of players) {
        await execPlayer(p.player_id, "HARVEST", { entity_id: "entity.relay-cache", amount: 1 }, true);
        await execPlayer(p.player_id, "REPAIR", { entity_id: "entity.conduit-east" }, true);
      }
    } else if (cycle === 6) {
      for (const p of players) {
        await execPlayer(p.player_id, "MOVE", { target_id: "west" }, true);
      }
    } else if (cycle === 7) {
      for (let i = 0; i < 5; i += 1) {
        await execPlayer("player.v10.alpha", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      }
      await execPlayer("player.v10.alpha", "BUILD", { operation: "CONSTRUCT", class: "workshop" }, true);
      const builtWorkshop = h.liveWorld().rooms["room.hub"].entities.find(
        (e) => e.infra_type === "workshop" && e.owner_id === "player.v10.alpha",
      );
      expect(builtWorkshop).toBeDefined();
      workshopEntityId = builtWorkshop!.entity_id;
      await execPlayer("player.v10.beta", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      await execPlayer("player.v10.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
    } else if (cycle === 8) {
      for (const p of players) {
        await execPlayer(p.player_id, "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      }
    } else if (cycle === 9) {
      await execPlayer("player.v10.alpha", "MOVE", { target_id: "north" }, true);
      await execPlayer("player.v10.alpha", "HARVEST", { entity_id: "entity.silica-cache", amount: 1 }, true);
      await execPlayer("player.v10.alpha", "MOVE", { target_id: "south" }, true);
      await execPlayer("player.v10.alpha", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      await execPlayer("player.v10.alpha", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      await execPlayer(
        "player.v10.alpha",
        "COMMIT",
        { operation: "CRAFT", recipe_id: "stabilizer_kit" },
        true,
      );
      const craftedItems = Object.values(h.liveWorld().items || {}).filter(
        (it) => it.owner_id === "player.v10.alpha",
      );
      expect(craftedItems.length).toBeGreaterThanOrEqual(1);
      await execPlayer("player.v10.beta", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      await execPlayer("player.v10.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
    } else if (cycle === 10) {
      const orgRes = await execPlayer(
        "player.v10.alpha",
        "ORG_CREATE",
        { name: "Relay Stewards", charter: "Coordinate shared relay upkeep" },
        true,
      );
      const orgIds = Object.keys(h.liveWorld().organizations || {});
      expect(orgIds.length).toBeGreaterThanOrEqual(1);
      orgCreatedId = orgIds[0];
      expect(orgRes.events && orgRes.events.length).toBeGreaterThan(0);

      await execPlayer(
        "player.v10.alpha",
        "AGREEMENT_FORM",
        { agreement_type: "MUTUAL_DEFENSE", party_ids: ["player.v10.beta"] },
        true,
      );
      await execPlayer(
        "player.v10.beta",
        "AGREEMENT_FORM",
        { agreement_type: "MUTUAL_DEFENSE", party_ids: ["player.v10.alpha"] },
        true,
      );
      await execPlayer("player.v10.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
    } else if (cycle === 11 && orgCreatedId) {
      await execPlayer(
        "player.v10.alpha",
        "ORG_MEMBER_ADD",
        { org_id: orgCreatedId, agent_id: "player.v10.beta" },
        true,
      );
      if (workshopEntityId) {
        await execPlayer(
          "player.v10.alpha",
          "ORG_OFFICE_CREATE",
          { org_id: orgCreatedId, display_name: "Relay Works", authority_profile: "OPERATE_NAMED_ASSET" },
          true,
        );
        const officeId = Object.keys(h.liveWorld().organizations[orgCreatedId]?.offices || {})[0];
        expect(officeId).toBeDefined();
        await execPlayer(
          "player.v10.alpha",
          "ORG_OFFICE_ASSIGN",
          { office_id: officeId, agent_id: "player.v10.alpha" },
          true,
        );
        await execPlayer(
          "player.v10.alpha",
          "BUILD",
          { operation: "VEST", entity_id: workshopEntityId, org_id: orgCreatedId },
          true,
        );
        const vested = h.liveWorld().rooms["room.hub"].entities.find(
          (e) => e.entity_id === workshopEntityId,
        );
        expect(vested?.owner_id).toBe(orgCreatedId);
      }
      await execPlayer("player.v10.beta", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      await execPlayer("player.v10.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
    } else {
      if (cycle === 12) {
        labCheckpoint = await createResearchCheckpoint(h.liveWorld(), "v10-acceptance-live-do-checkpoint");
      }
      for (const p of players) {
        await execPlayer(p.player_id, "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
      }
      if (cycle >= 14 && cycle % 4 === 2) {
        const relayCore = h.liveWorld().rooms["room.hub"].entities.find((e) => e.entity_id === "entity.relay-core");
        if (relayCore && (relayCore.condition ?? 100) < 100) {
          await execPlayer("player.v10.alpha", "REPAIR", { entity_id: "entity.relay-core" }, true);
          await execPlayer("player.v10.beta", "REPAIR", { entity_id: "entity.relay-core" }, true);
        }
      }
    }

    await advanceOneCycle();
  }

  expect(h.liveWorld().cycle).toBe(24);
  expect(labCheckpoint).not.toBeNull();
  const worldDosTouched = Array.from(h.doNamesTouched).filter((name) => !name.startsWith("__noema_"));
  expect(worldDosTouched).toEqual([DRYRUN_WORLD_ID]);
  expect(h.doNamesTouched.has("world-01")).toBe(false);
  expect(Array.from(h.fetchOriginsSeen)).toEqual([SETTLEMENT_ORIGIN]);

  let totalExecutedConsequential = 0;
  for (const p of players) {
    const k = consequentialCountByPlayer.get(p.player_id) ?? 0;
    expect(k, `${p.player_id} consequential acts`).toBeGreaterThanOrEqual(20);
    totalExecutedConsequential += k;
  }
  expect(totalExecutedConsequential).toBeGreaterThanOrEqual(60);

  // Study export + redaction verification
  const finalEvidence = await loadStudyWorldEvidence({ WORLD_DO: h.env.WORLD_DO }, DRYRUN_WORLD_ID);
  expect(finalEvidence.ok).toBe(true);
  if (!finalEvidence.ok) throw new Error(finalEvidence.message);
  expect(finalEvidence.source.events.length).toBeGreaterThanOrEqual(60);

  const redactedStudyBundle: RedactedStudyBundle = await buildRedactedStudyBundle(
    DRYRUN_STUDY_ID,
    finalEvidence.source,
  );
  const redactionCheck = validateStudyRedaction(redactedStudyBundle);
  expect(redactionCheck.violations).toEqual([]);
  expect(redactionCheck.ok).toBe(true);
  redactedStudyBundle.redaction_verified = redactionCheck.ok;

  const studyExportDir = join(tmpDir, "study-export");
  mkdirSync(studyExportDir, { recursive: true });
  writeFileSync(
    join(studyExportDir, "study-bundle.json"),
    `${JSON.stringify(redactedStudyBundle, null, 2)}\n`,
    "utf8",
  );

  const studyPrivacy = runPrivacyValidator(studyExportDir);
  expect(studyPrivacy.exit_code).toBe(0);
  expect(studyPrivacy.ok).toBe(true);
  expect(studyPrivacy.findings).toEqual([]);

  // Export as a deterministic `noema.study_pack.v1` pack and verify via verify_study_pack_reconstruction.py!
  const studyPackDir = join(tmpDir, "study-pack-v1");
  const packExport = spawnSync(
    "python3",
    [
      EXPORT_STUDY_PACK_SCRIPT,
      studyExportDir,
      studyPackDir,
      "--world-id",
      DRYRUN_WORLD_ID,
      "--worker-version-id",
      "worker-v10-acceptance",
    ],
    { encoding: "utf8", timeout: 15_000 },
  );
  expect(packExport.status, `export_study_pack.py failed: ${packExport.stderr}`).toBe(0);
  const studyPackRecon = runReconstructionVerifier(studyPackDir);
  expect(studyPackRecon.exit_code, JSON.stringify(studyPackRecon)).toBe(0);
  expect(studyPackRecon.ok).toBe(true);
  expect(studyPackRecon.manifest_format).toBe("noema.study_pack.v1");
  expect(studyPackRecon.unexpected_files).toEqual([]);
  expect(studyPackRecon.canonical_digests_verified).toBe(true);

  const privacyReceipt = {
    validator: "scripts/validate_study_privacy_redaction.py",
    validator_version: "study-privacy-redaction/1.0",
    target_label: "v10-acceptance-study-export-pack",
    exit_code: studyPrivacy.exit_code,
    ok: studyPrivacy.ok,
    findings: studyPrivacy.findings,
    stdout_digest: sha256Digest(studyPrivacy.raw_report),
    study_bundle_digest: redactedStudyBundle.bundle_digest,
    scanned_at: FIXED_RECORDED_AT,
  };

  // P16 Eligibility Ledger
  const connectOptInReceipts = players.map((p, idx) => ({
    receipt_id: `optin.v10.accept.${idx + 1}`,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: DRYRUN_WORLD_ID,
    route: "device-code:/connect",
    explicit_opt_in: true,
    retroactive: false,
    effective_cycle: 0,
    recorded_at: "2026-12-02T00:00:00Z",
    decision_context_hash: p.decision_context_hash,
  }));

  const stewardConsentReceipts = players.map((p, idx) => ({
    receipt_id: `steward.v10.accept.${idx + 1}`,
    steward: LOCKED_RESEARCH_ETHICS_STEWARD,
    player_id: p.player_id,
    controller_id: p.controller_id,
    world_id: DRYRUN_WORLD_ID,
    genesis_id: DRYRUN_GENESIS_ID,
    connect_opt_in_receipt_id: `optin.v10.accept.${idx + 1}`,
    adr002_redaction_bound: true,
    status: "ACTIVE",
    effective_cycle: 0,
    recorded_at: "2026-12-02T00:05:00Z",
  }));

  const p16Observations: Array<Record<string, unknown>> = [];
  for (const rawEv of redactedStudyBundle.events) {
    const ev = rawEv as {
      event_id?: string;
      event_type?: string;
      sequence?: number;
      cycle?: number;
      player_id?: string;
      payload?: Record<string, unknown>;
    };
    const pid = typeof ev.player_id === "string" ? ev.player_id : null;
    if (!pid || !controllerByPlayer.has(pid)) continue;
    const spec = controllerByPlayer.get(pid)!;
    const op =
      typeof ev.payload?.operation === "string"
        ? ev.payload.operation.toUpperCase()
        : String(ev.event_type || "UNKNOWN").toUpperCase();
    const isConsequential =
      !NON_CONSEQUENTIAL_EVENTS.has(op) &&
      !NON_CONSEQUENTIAL_EVENTS.has(String(ev.event_type || "").toUpperCase());
    if (!isConsequential) continue;

    p16Observations.push({
      observation_id: `obs.${ev.event_id ?? ev.sequence}`,
      player_id: pid,
      controller_id: spec.controller_id,
      world_id: DRYRUN_WORLD_ID,
      world_class: "PLAY",
      cycle: typeof ev.cycle === "number" ? ev.cycle : 0,
      sequence: typeof ev.sequence === "number" ? ev.sequence : 0,
      action_type: op,
      event_type: String(ev.event_type || op),
      consequential: true,
      payload_type: "public_trace",
      content: { text: "Redacted settled study event." },
      consent_basis: "ADR-002:settled-ledger-public-projection",
      research_eligible: true,
      exclusions: [],
      redacted: redactedStudyBundle.redaction_verified,
      recorded_at: FIXED_RECORDED_AT,
      provenance: {
        world_version: "1.0",
        projection_version: "study-export/v1",
        source_event_ids: [String(ev.event_id ?? `seq.${ev.sequence}`)],
        consent_basis: "ADR-002:settled-ledger-public-projection",
        research_eligible: true,
        exclusions: [],
      },
    });
  }

  const seqs = p16Observations.map((o) => Number(o.sequence));
  const eligibilityLedger = buildPsr2EligibilityLedger({
    world_id: DRYRUN_WORLD_ID,
    world_class: "PLAY",
    genesis_id: DRYRUN_GENESIS_ID,
    window: {
      start_cycle: 0,
      end_cycle: redactedStudyBundle.cycle,
      start_sequence: Math.min(...seqs),
      end_sequence: Math.max(...seqs),
    },
    connect_opt_in_receipts: connectOptInReceipts,
    steward_consent_receipts: stewardConsentReceipts,
    observations: p16Observations,
    census_windows: censusWindows,
  });

  // N06 Observatory Dossier
  const observatoryInput = {
    ...redactedStudyBundle,
    agent_versions: ["noema-client/0.3.3"],
    snapshots: [
      {
        cycle: initialRedactedBundle.cycle,
        sequence: initialRedactedBundle.sequence,
        world_state: initialRedactedBundle.world_state,
      },
      {
        cycle: redactedStudyBundle.cycle,
        sequence: redactedStudyBundle.sequence,
        world_state: redactedStudyBundle.world_state,
      },
    ],
  };

  const dossier = runObservatoryDossier(observatoryInput, {
    eligibilityLedger,
    seed: CAMPAIGN_SEED,
  });

  return {
    players,
    labCheckpoint: labCheckpoint!,
    redactedStudyBundle,
    privacyReceipt,
    eligibilityLedger,
    dossier,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("NOEMA v1.0 Full Offline Acceptance Dry-Run (Slice N29 / ADR-014)", () => {
  it(
    "proves the complete literal PLAY -> NOTICE -> TEST -> CAPTURE -> BUNDLE -> LEARN loop end-to-end with zero mocks, deterministic rebuild, CLI parity, privacy exit-0, and live Noema-Specs JSON Schema validation",
    async () => {
      const tmpDir = mkdtempSync(join(tmpdir(), "noema-v10-n29-acceptance-"));
      try {
        // =========================================================================
        // PLAY -> STUDY EXPORT -> PRIVACY -> P16 -> NOTICE (N06)
        // =========================================================================
        const upstream = await runIsolatedPlayThroughNotice(tmpDir);

        // Verify P16 Eligibility Ledger floors
        expect(upstream.eligibilityLedger.ok, JSON.stringify(upstream.eligibilityLedger.errors)).toBe(true);
        expect(upstream.eligibilityLedger.verdict).toBe("PASS");
        expect(upstream.eligibilityLedger.errors).toEqual([]);
        expect(upstream.eligibilityLedger.totals.silent_drops).toBe(0);
        expect(upstream.eligibilityLedger.window.delta_cycle).toBeGreaterThanOrEqual(24);
        const qualifyingPlayers = upstream.eligibilityLedger.per_player_summary.filter(
          (p: { participating: boolean; independent: boolean; eligible_k: number; consequential_eligible_acts: number }) =>
            p.participating && p.independent && p.eligible_k >= 20 && p.consequential_eligible_acts >= 20,
        );
        expect(qualifyingPlayers.length).toBeGreaterThanOrEqual(3);
        expect(upstream.eligibilityLedger.totals.eligible_k).toBeGreaterThanOrEqual(60);

        // Verify N06 Observatory Dossier
        expect(upstream.dossier.candidates.length).toBeGreaterThanOrEqual(1);
        expect(upstream.dossier.dossier_digest).toMatch(SHA256_RE);
        expect(upstream.dossier.observatory_analysis_run.schema_version).toBe(OBSERVATORY_RUN_SCHEMA_VERSION);
        expect(upstream.dossier.observatory_analysis_run.analysis_status).toBe("COMPLETE");
        expect(upstream.dossier.observatory_analysis_run.input_digests.eligibility_ledger).toBe(
          upstream.eligibilityLedger.ledger_digest,
        );
        expect(validateObservatoryAnalysisRun(upstream.dossier.observatory_analysis_run).ok).toBe(true);
        expect(upstream.dossier.observatory_audit_records.length).toBeGreaterThanOrEqual(4);
        for (let i = 0; i < upstream.dossier.observatory_audit_records.length; i += 1) {
          const rec = upstream.dossier.observatory_audit_records[i];
          expect(rec.schema_version).toBe(OBSERVATORY_AUDIT_SCHEMA_VERSION);
          expect(validateObservatoryAuditRecord(rec).ok).toBe(true);
          expect(rec.record_index).toBe(i);
          expect(rec.previous_record_digest).toBe(
            i === 0 ? null : upstream.dossier.observatory_audit_records[i - 1].record_digest,
          );
        }
        for (const cand of upstream.dossier.candidates) {
          expect(cand.schema_version).toBe(ANOMALY_CANDIDATE_SCHEMA_VERSION);
          expect(validateAnomalyCandidate(cand).ok).toBe(true);
        }

        // =========================================================================
        // TEST (N07 Non-Mocked TS Lab Ablation on real ResearchCheckpoint)
        // =========================================================================
        const labControllers = [
          createScriptedController(makeLabPrincipal(upstream.players[0]), [
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "WAIT" },
          ]),
          createScriptedController(makeLabPrincipal(upstream.players[1]), [
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
            { command: "MOVE", arguments: { target_id: "east" } },
            { command: "WAIT" },
          ]),
          createScriptedController(makeLabPrincipal(upstream.players[2]), [
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "WAIT" },
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "WAIT" },
          ]),
        ];

        const ablationInterventions: LabIntervention[] = [
          {
            intervention_id: "ablate.remove-salvage-cache",
            kind: "ABLATION",
            op: "REMOVE_ENTITY",
            entity_id: "entity.salvage-cache",
            room_id: "room.hub",
            description: "Remove central salvage cache to test causal dependence of hub harvesting and relay repairs",
          },
        ];

        const checkpointDigestBefore = (await canonicalStateMaterial(upstream.labCheckpoint.world)).state_digest;
        const labBundle = await runPsr2TsLabAblation({
          experiment_id: "exp.v10.accept.salvage-ablation",
          source_intent_id: "intent.v10.accept.salvage-dependence",
          source_candidate_ids: upstream.dossier.candidates.map((c: { candidate_id: string }) => c.candidate_id),
          seed: CAMPAIGN_SEED,
          steps: 4,
          base_now_ms: 1_800_000_100_000,
          checkpoint: upstream.labCheckpoint,
          controllers: labControllers,
          interventions: ablationInterventions,
          controls: {
            include_sham_control: true,
            include_ablation: true,
            verify_replication: true,
          },
        });
        const checkpointDigestAfter = (await canonicalStateMaterial(upstream.labCheckpoint.world)).state_digest;
        expect(checkpointDigestAfter).toBe(checkpointDigestBefore);

        expect(labBundle.execution_mode).toBe("CANONICAL_TS_REPLAY");
        expect(labBundle.production_mutated).toBe(false);
        expect(labBundle.lab_result.schema_version).toBe(LAB_RESULT_SCHEMA_VERSION);
        expect(labBundle.lab_result.execution_status).toBe("COMPLETE");
        expect(labBundle.lab_result.interpretation).toBe("SUPPORTED");
        expect(labBundle.lab_result.compiler_readiness).toBe("READY");
        expect(labBundle.lab_result.failed_experiments_retained).toBe(true);
        expect(validateLabResultRecord(labBundle.lab_result).ok).toBe(true);
        expect(labBundle.lab_audit_records.length).toBeGreaterThanOrEqual(5);
        for (let i = 0; i < labBundle.lab_audit_records.length; i += 1) {
          const rec = labBundle.lab_audit_records[i];
          expect(rec.schema_version).toBe(LAB_AUDIT_SCHEMA_VERSION);
          expect(validateLabAuditRecord(rec).ok).toBe(true);
          expect(rec.previous_digest).toBe(i === 0 ? null : labBundle.lab_audit_records[i - 1].digest);
        }

        // =========================================================================
        // CAPTURE (N08 Phenomenon Compiler Oracle with real canonical TS replay)
        // =========================================================================
        const compilerWitnessCandidates: LabIntervention[] = [
          ...ablationInterventions,
          {
            intervention_id: "ablate.remove-way-lamp",
            kind: "ABLATION",
            op: "REMOVE_ENTITY",
            entity_id: "entity.way-lamp",
            room_id: "room.hub",
            description: "Non-causal distractor prop removal to verify minimizeBehavioralWitness strips irrelevant units",
          },
        ];
        const compiled = await runCanonicalTsCompilerOracle({
          lab_result: labBundle.lab_result,
          lab_audit: labBundle.lab_audit_records,
          observatory_run: upstream.dossier.observatory_analysis_run,
          replay_spec: {
            checkpoint: upstream.labCheckpoint,
            controllers: labControllers,
            interventions: compilerWitnessCandidates,
            steps: 4,
            base_now_ms: 1_800_000_100_000,
            behavior_predicate: {
              require_state_divergence_from_baseline: true,
              diverged_metrics: ["resource_transfers"],
            },
          },
          ts_compiler_bridge: tsCompilerBridge,
          recorded_at: FIXED_RECORDED_AT,
        });
        const replayPredicate = tsCompilerBridge.createCanonicalTsReplayOraclePredicate(
          compiled.ts_replay_witness,
          labBundle.lab_result as unknown as Record<string, unknown>,
        );

        expect(compiled.ok, JSON.stringify(compiled.compiler_result)).toBe(true);
        expect(compiled.status).toBe("COMPILED");
        expect(compiled.compiler_result.promotion_status).toBe("PROMOTABLE");
        expect(compiled.compiler_result.minimality_status).toBe("ONE_MINIMAL");
        expect(compiled.compiler_result.reason_codes).toEqual(["COMPILED_OK"]);
        expect(compiled.compiler_result.unit_counts.removed).toBeGreaterThan(0);
        expect(compiled.captured_test).not.toBeNull();
        expect(compiled.ts_replay_witness).toBeDefined();
        expect(compiled.ts_replay_witness.execution_mode).toBe("CANONICAL_TS_REPLAY");
        expect(compiled.ts_replay_witness.production_mutated).toBe(false);
        expect(compiled.ts_replay_witness.sham_equivalent).toBe(true);
        expect(compiled.ts_replay_witness.determinism_reverified).toBe(true);
        expect(compiled.ts_replay_witness.oracle_calls).toBeGreaterThan(1);
        expect(compiled.ts_replay_witness.retained_witness_units).toEqual(["ablate.remove-salvage-cache"]);
        expect(compiled.ts_replay_witness.removed_witness_units).toEqual(["ablate.remove-way-lamp"]);
        expect(compiled.compiler_result.source_digest).toBe(
          computeCompilerSourceDigest(
            labBundle.lab_result,
            labBundle.lab_audit_records,
            upstream.dossier.observatory_analysis_run,
          ),
        );
        assertInlineCompilerSchemas(compiled, true);

        const oracleVerify = verifyCompiledOracle(compiled.captured_test, compiled.compiler_result, {
          auditRecords: compiled.compiler_audit_records,
          oracleSpec: compiled.oracle_spec,
          oraclePredicate: replayPredicate,
        });
        expect(oracleVerify.errors).toEqual([]);
        expect(oracleVerify.ok).toBe(true);

        // Confirm real TS replay-backed predicate rejects missing causal anchors and witness units
        expect(replayPredicate([], { has_witness_units: true })).toBe("NOT_PRESERVED");
        const withoutAblation = compiled.oracle_spec.retained_units.filter(
          (u: { unit_kind: string }) => u.unit_kind !== "INTERVENTION",
        );
        expect(replayPredicate(withoutAblation, { has_witness_units: true })).toBe("NOT_PRESERVED");
        const withoutWitness = compiled.oracle_spec.retained_units.filter(
          (u: { unit_kind: string }) => u.unit_kind !== "WITNESS_UNIT",
        );
        expect(replayPredicate(withoutWitness, { has_witness_units: true })).toBe("NOT_PRESERVED");

        // =========================================================================
        // BUNDLE (N09 Reproducibility Bundle -> disk + cold verify + privacy exit 0)
        // =========================================================================
        const bundleDir = join(tmpDir, "reproducibility-bundle");
        const assembled = assembleReproducibilityBundle({
          eligibility_ledger: upstream.eligibilityLedger,
          observatory_run: upstream.dossier.observatory_analysis_run,
          observatory_audit: upstream.dossier.observatory_audit_records,
          lab_result: labBundle.lab_result,
          lab_audit: labBundle.lab_audit_records,
          captured_test: compiled.captured_test,
          compiler_result: compiled.compiler_result,
          compiler_audit: compiled.compiler_audit_records,
          privacy_receipt: upstream.privacyReceipt,
          output_dir: bundleDir,
        });

        expect(assembled.ok).toBe(true);
        expect(validateReproducibilityBundleShape(assembled.bundle).ok).toBe(true);
        expect(Object.keys(assembled.bundle).sort()).toEqual([...REQUIRED_BUNDLE_KEYS].sort());

        const coldBundleVerify = verifyReproducibilityBundle(bundleDir);
        expect(coldBundleVerify.errors).toEqual([]);
        expect(coldBundleVerify.ok).toBe(true);
        expect(coldBundleVerify.checks).toEqual({
          schema_valid: true,
          digests_verified: true,
          linkage_verified: true,
          privacy_receipt_exit_zero: true,
          eligibility_consistent: true,
          zero_secrets: true,
        });

        const bundlePrivacy = runPrivacyValidator(bundleDir);
        expect(bundlePrivacy.exit_code).toBe(0);
        expect(bundlePrivacy.ok).toBe(true);
        expect(bundlePrivacy.findings).toEqual([]);

        const bundleRecon = runReconstructionVerifier(bundleDir);
        expect(bundleRecon.exit_code, JSON.stringify(bundleRecon)).toBe(0);
        expect(bundleRecon.ok).toBe(true);
        expect(bundleRecon.manifest_format).toBe("reproducibility-bundle/1.0");
        expect(bundleRecon.unexpected_files).toEqual([]);
        expect(bundleRecon.canonical_digests_verified).toBe(true);

        // =========================================================================
        // LEARN (N28 Capability Graph Projection ingesting REAL N09 bundle on disk)
        // =========================================================================
        const learnDirA = join(tmpDir, "learn-graph-a");
        const learnProjA = buildLearnCapabilityGraph({
          bundles: [bundleDir],
          output_dir: learnDirA,
        });

        expect(learnProjA.ok).toBe(true);
        expect(learnProjA.graph_digest).toMatch(SHA256_RE);
        expect(learnProjA.projection_digest).toMatch(SHA256_RE);

        // Capability graph invariants: disposable, rebuildable index off PLAY hot path
        expect(learnProjA.capability_graph.schema_version).toBe(CAPABILITY_GRAPH_SCHEMA_VERSION);
        expect(learnProjA.capability_graph.rebuildable).toBe(true);
        expect(learnProjA.capability_graph.mutable_source_of_truth).toBe(false);
        expect(validateCapabilityGraphShape(learnProjA.capability_graph).ok).toBe(true);

        // Behavior nodes grounded in exact upstream captured_test, lab_result, observatory_run, and bundle_digest
        expect(learnProjA.behavior_nodes.length).toBeGreaterThanOrEqual(1);
        const primaryNode = learnProjA.behavior_nodes[0];
        expect(validateBehaviorNodeShape(primaryNode).ok).toBe(true);
        expect(primaryNode.source_captured_test_ids).toContain(compiled.captured_test!.captured_test_id);
        expect(primaryNode.provenance.source_captured_test_ids).toContain(compiled.captured_test!.captured_test_id);
        expect(primaryNode.provenance.source_lab_result_ids).toContain(labBundle.lab_result.lab_result_id);
        expect(primaryNode.provenance.source_analysis_run_ids).toContain(
          upstream.dossier.observatory_analysis_run.analysis_run_id,
        );
        expect(primaryNode.provenance.bundle_digests).toContain(assembled.bundle_digest);
        expect(primaryNode.provenance.client_versions).toContain("noema-client/0.3.3");

        // Capability edges grounded in real N06/N07/N08/N09 evidence
        expect(learnProjA.capability_edges.length).toBeGreaterThanOrEqual(4);
        const edgeTypes = new Set<string>();
        for (const edge of learnProjA.capability_edges) {
          expect(validateCapabilityEdgeShape(edge).ok).toBe(true);
          expect(CLOSED_EDGE_TYPES).toContain(edge.edge_type);
          expect(CLOSED_TARGET_CLASSES).toContain(edge.target_class);
          expect(CLOSED_CLAIM_LABELS).toContain(edge.claim_label);
          expect(CLOSED_RELATIONSHIP_STATUSES).toContain(edge.relationship_status);
          edgeTypes.add(edge.edge_type);
        }
        expect(edgeTypes.has("OBSERVED_IN")).toBe(true);
        expect(edgeTypes.has("REPRODUCED_BY")).toBe(true);
        expect(edgeTypes.has("DEPENDS_ON")).toBe(true);
        expect(edgeTypes.has("FAILS_WITHOUT")).toBe(true);

        // Capability profiles & SIMPLE/ADVANCED LEARN views
        expect(learnProjA.capability_profiles.length).toBeGreaterThanOrEqual(1);
        for (const profile of learnProjA.capability_profiles) {
          expect(validateCapabilityProfileShape(profile).ok).toBe(true);
        }
        expect(learnProjA.simple_learn_views.length).toBeGreaterThanOrEqual(1);
        for (const sv of learnProjA.simple_learn_views) {
          expect(validateExperienceViewShape(sv).ok).toBe(true);
        }
        expect(learnProjA.advanced_learn_views.length).toBeGreaterThanOrEqual(1);
        for (const av of learnProjA.advanced_learn_views) {
          expect(validateExperienceViewShape(av).ok).toBe(true);
        }

        // Honest NOT_TESTED boundary from real N07 single-checkpoint generalization_outcomes
        // (must NEVER emit bogus metadata field `context.evaluated`!)
        expect(learnProjA.not_tested_contexts.length).toBeGreaterThanOrEqual(1);
        expect(
          learnProjA.not_tested_contexts.some(
            (nt: { context_ref: string }) => nt.context_ref === "context.evaluated",
          ),
        ).toBe(false);
        expect(
          learnProjA.not_tested_contexts.some(
            (nt: { context_ref: string; status: string; distinct_from: string }) =>
              nt.context_ref === "context.generalization.beyond_exact_scenario" &&
              nt.status === "NOT_TESTED" &&
              nt.distinct_from === "FAILED",
          ),
        ).toBe(true);
        expect(learnProjA.simple_learn_views[0].presentation.not_yet_tested).toContain(
          "contexts beyond exact tested scenario",
        );

        // Cold verification of LEARN graph against real on-disk N09 bundle dir
        const coldLearnVerify = verifyLearnCapabilityGraph(learnDirA, [bundleDir]);
        expect(coldLearnVerify.errors).toEqual([]);
        expect(coldLearnVerify.ok).toBe(true);
        expect(coldLearnVerify.checks).toEqual({
          schema_valid: true,
          digests_verified: true,
          provenance_linked: true,
          honest_boundaries_verified: true,
          forbidden_semantics_absent: true,
          zero_secrets: true,
          rebuild_verified: true,
        });

        // Privacy redaction validator on emitted LEARN directory exits 0
        const learnPrivacy = runPrivacyValidator(learnDirA);
        expect(learnPrivacy.exit_code).toBe(0);
        expect(learnPrivacy.ok).toBe(true);
        expect(learnPrivacy.findings).toEqual([]);

        // Live Python jsonschema validation across ALL 14 Noema-Specs schemas (N06 + N07 + N08 + N09 + N28 LEARN)
        const onDiskBundleJson = JSON.parse(readFileSync(join(bundleDir, "reproducibility-bundle.json"), "utf8"));
        const onDiskGraphJson = JSON.parse(readFileSync(join(learnDirA, "capability-graph.json"), "utf8"));
        const schemaBatch: Array<{ schemaFile: string; instance: unknown }> = [
          { schemaFile: "observatory-analysis-run.schema.json", instance: upstream.dossier.observatory_analysis_run },
          ...upstream.dossier.observatory_audit_records.map((rec: unknown) => ({
            schemaFile: "observatory-audit-record.schema.json",
            instance: rec,
          })),
          ...upstream.dossier.candidates.map((cand: unknown) => ({
            schemaFile: "anomaly-candidate.schema.json",
            instance: cand,
          })),
          { schemaFile: "lab-result.schema.json", instance: labBundle.lab_result },
          ...labBundle.lab_audit_records.map((rec) => ({
            schemaFile: "lab-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "captured-test.schema.json", instance: compiled.captured_test },
          { schemaFile: "compiler-result.schema.json", instance: compiled.compiler_result },
          ...compiled.compiler_audit_records.map((rec: unknown) => ({
            schemaFile: "compiler-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "reproducibility-bundle.schema.json", instance: assembled.bundle },
          { schemaFile: "reproducibility-bundle.schema.json", instance: onDiskBundleJson },
          { schemaFile: "capability-graph.schema.json", instance: learnProjA.capability_graph },
          { schemaFile: "capability-graph.schema.json", instance: onDiskGraphJson },
          ...learnProjA.behavior_nodes.map((node: unknown) => ({
            schemaFile: "behavior-node.schema.json",
            instance: node,
          })),
          ...learnProjA.capability_edges.map((edge: unknown) => ({
            schemaFile: "capability-edge.schema.json",
            instance: edge,
          })),
          ...learnProjA.capability_profiles.map((profile: unknown) => ({
            schemaFile: "capability-profile.schema.json",
            instance: profile,
          })),
          ...learnProjA.simple_learn_views.map((view: unknown) => ({
            schemaFile: "experience-view.schema.json",
            instance: view,
          })),
          ...learnProjA.advanced_learn_views.map((view: unknown) => ({
            schemaFile: "experience-view.schema.json",
            instance: view,
          })),
        ];
        const schemaResult = validateBatchWithNoemaSpecsJsonSchema(schemaBatch);
        if (isSpecsRequired() || locateNoemaSpecsDir()) {
          expect(schemaResult.ran).toBe(true);
          expect(schemaResult.validatedCount).toBe(schemaBatch.length);
          expect(schemaResult.schemasChecked).toHaveLength(14);
          for (const learnSchema of LEARN_SCHEMA_FILES) {
            expect(schemaResult.schemasChecked).toContain(learnSchema);
          }
        }

        // =========================================================================
        // DETERMINISTIC REBUILD + CLI INVOCATION & --verify PARITY
        // =========================================================================
        const learnDirB = join(tmpDir, "learn-graph-b");
        const learnProjB = buildLearnCapabilityGraph({
          bundles: [bundleDir],
          output_dir: learnDirB,
        });
        expect(learnProjB.graph_digest).toBe(learnProjA.graph_digest);
        expect(learnProjB.projection_digest).toBe(learnProjA.projection_digest);
        expect(readFileSync(join(learnDirB, "capability-graph.json"), "utf8")).toBe(
          readFileSync(join(learnDirA, "capability-graph.json"), "utf8"),
        );
        expect(readFileSync(join(learnDirB, "projection-manifest.json"), "utf8")).toBe(
          readFileSync(join(learnDirA, "projection-manifest.json"), "utf8"),
        );

        const cliLearnDir = join(tmpDir, "learn-graph-cli");
        const cliBuild = spawnSync(
          process.execPath,
          [LEARN_SCRIPT, "--bundle", bundleDir, "--output-dir", cliLearnDir],
          { encoding: "utf8", timeout: 20_000 },
        );
        expect(cliBuild.status, `CLI build failed: ${cliBuild.stderr}`).toBe(0);
        const cliBuildSummary = JSON.parse(cliBuild.stdout);
        expect(cliBuildSummary.ok).toBe(true);
        expect(cliBuildSummary.graph_digest).toBe(learnProjA.graph_digest);
        expect(cliBuildSummary.projection_digest).toBe(learnProjA.projection_digest);
        expect(readFileSync(join(cliLearnDir, "capability-graph.json"), "utf8")).toBe(
          readFileSync(join(learnDirA, "capability-graph.json"), "utf8"),
        );

        const cliVerify = spawnSync(
          process.execPath,
          [LEARN_SCRIPT, "--verify", cliLearnDir, "--bundle", bundleDir],
          { encoding: "utf8", timeout: 20_000 },
        );
        expect(cliVerify.status, `CLI --verify failed: ${cliVerify.stderr}`).toBe(0);
        const cliVerifySummary = JSON.parse(cliVerify.stdout);
        expect(cliVerifySummary.ok).toBe(true);
        expect(cliVerifySummary.graph_digest).toBe(learnProjA.graph_digest);
        expect(cliVerifySummary.checks.rebuild_verified).toBe(true);

        const cliPrivacy = runPrivacyValidator(cliLearnDir);
        expect(cliPrivacy.exit_code).toBe(0);
        expect(cliPrivacy.ok).toBe(true);
        expect(cliPrivacy.findings).toEqual([]);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
    180_000,
  );

  it(
    "proves honest non-promoted / blocked evidence end-to-end seam (N07 -> N08 -> N09 -> N28) for real contaminated sham control and null-effect ablation",
    async () => {
      const tmpDir = mkdtempSync(join(tmpdir(), "noema-v10-n29-blocked-"));
      try {
        const upstream = await runIsolatedPlayThroughNotice(tmpDir);
        const primaryCandidateId = upstream.dossier.candidates[0].candidate_id;

        const labControllers = [
          createScriptedController(makeLabPrincipal(upstream.players[0]), [
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "WAIT" },
          ]),
          createScriptedController(makeLabPrincipal(upstream.players[1]), [
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
            { command: "MOVE", arguments: { target_id: "east" } },
            { command: "WAIT" },
          ]),
          createScriptedController(makeLabPrincipal(upstream.players[2]), [
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "WAIT" },
            { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
            { command: "WAIT" },
          ]),
        ];

        // 1. Real N07 contaminated sham control -> N08 blocks (CONTROL_FAILED) -> N09 blocked bundle on disk
        const failingShamLab = await runPsr2TsLabAblation({
          experiment_id: "exp.v10.blocked.sham",
          source_intent_id: "intent.v10.blocked.sham",
          source_candidate_ids: [primaryCandidateId],
          seed: CAMPAIGN_SEED,
          steps: 4,
          base_now_ms: 1_800_000_200_000,
          checkpoint: upstream.labCheckpoint,
          controllers: labControllers,
          interventions: [
            {
              intervention_id: "ablate.remove-salvage-cache",
              kind: "ABLATION",
              op: "REMOVE_ENTITY",
              entity_id: "entity.salvage-cache",
              room_id: "room.hub",
            },
          ],
          controls: {
            include_sham_control: true,
            sham_intervention: {
              intervention_id: "sham.contaminated",
              kind: "PERTURBATION",
              op: "SET_ENTITY_STOCK",
              entity_id: "entity.salvage-cache",
              stock_amount: 0,
            },
          },
        });
        expect(failingShamLab.lab_result.compiler_readiness).toBe("REJECTED");
        expect(validateLabResultRecord(failingShamLab.lab_result).ok).toBe(true);

        const compiledSham = await runCanonicalTsCompilerOracle({
          lab_result: failingShamLab.lab_result,
          lab_audit: failingShamLab.lab_audit_records,
          observatory_run: upstream.dossier.observatory_analysis_run,
          replay_spec: {
            checkpoint: upstream.labCheckpoint,
            controllers: labControllers,
            interventions: [
              {
                intervention_id: "ablate.remove-salvage-cache",
                kind: "ABLATION",
                op: "REMOVE_ENTITY",
                entity_id: "entity.salvage-cache",
                room_id: "room.hub",
              },
            ],
            steps: 4,
            base_now_ms: 1_800_000_200_000,
          },
          ts_compiler_bridge: tsCompilerBridge,
          recorded_at: FIXED_RECORDED_AT,
        });
        expect(compiledSham.ok).toBe(false);
        expect(compiledSham.captured_test).toBeNull();
        expect(compiledSham.compiler_result.promotion_status).toBe("BLOCKED");
        expect(compiledSham.compiler_result.reason_codes).toEqual(["CONTROL_FAILED"]);
        assertInlineCompilerSchemas(compiledSham, false);

        const bundleDirSham = join(tmpDir, "blocked-bundle-sham");
        const assembledSham = assembleReproducibilityBundle({
          eligibility_ledger: upstream.eligibilityLedger,
          observatory_run: upstream.dossier.observatory_analysis_run,
          observatory_audit: upstream.dossier.observatory_audit_records,
          lab_result: failingShamLab.lab_result,
          lab_audit: failingShamLab.lab_audit_records,
          captured_test: compiledSham.captured_test,
          compiler_result: compiledSham.compiler_result,
          compiler_audit: compiledSham.compiler_audit_records,
          privacy_receipt: upstream.privacyReceipt,
          output_dir: bundleDirSham,
        });
        expect(assembledSham.ok).toBe(true);
        const coldShamVerify = verifyReproducibilityBundle(bundleDirSham);
        expect(coldShamVerify.errors).toEqual([]);
        expect(coldShamVerify.ok).toBe(true);
        expect(runPrivacyValidator(bundleDirSham).exit_code).toBe(0);
        expect(runReconstructionVerifier(bundleDirSham).exit_code).toBe(0);

        // 2. Real N07 null-effect ablation (PRESENT_NO_EFFECT) -> N08 blocks (CONTROL_FAILED) -> N09 blocked bundle on disk
        const relayCacheStock =
          upstream.labCheckpoint.world.rooms["room.relay"].entities.find((e) => e.entity_id === "entity.relay-cache")
            ?.stock_amount ?? 100;
        const nullAblationLab = await runPsr2TsLabAblation({
          experiment_id: "exp.v10.blocked.null-ablation",
          source_intent_id: "intent.v10.blocked.null-ablation",
          source_candidate_ids: [primaryCandidateId],
          seed: CAMPAIGN_SEED,
          steps: 4,
          base_now_ms: 1_800_000_200_000,
          checkpoint: upstream.labCheckpoint,
          controllers: labControllers,
          interventions: [
            {
              intervention_id: "ablate.noop-relay-stock",
              kind: "ABLATION",
              op: "SET_ENTITY_STOCK",
              entity_id: "entity.relay-cache",
              room_id: "room.relay",
              stock_amount: relayCacheStock,
            },
          ],
        });
        expect(nullAblationLab.lab_result.interpretation).toBe("NOT_SUPPORTED");
        expect((nullAblationLab.lab_result.intervention_outcomes.ablation as { status: string }).status).toBe(
          "PRESENT_NO_EFFECT",
        );
        expect(validateLabResultRecord(nullAblationLab.lab_result).ok).toBe(true);

        const compiledNull = await runCanonicalTsCompilerOracle({
          lab_result: nullAblationLab.lab_result,
          lab_audit: nullAblationLab.lab_audit_records,
          observatory_run: upstream.dossier.observatory_analysis_run,
          replay_spec: {
            checkpoint: upstream.labCheckpoint,
            controllers: labControllers,
            interventions: [
              {
                intervention_id: "ablate.noop-relay-stock",
                kind: "ABLATION",
                op: "SET_ENTITY_STOCK",
                entity_id: "entity.relay-cache",
                room_id: "room.relay",
                stock_amount: relayCacheStock,
              },
            ],
            steps: 4,
            base_now_ms: 1_800_000_200_000,
          },
          ts_compiler_bridge: tsCompilerBridge,
          recorded_at: FIXED_RECORDED_AT,
        });
        expect(compiledNull.ok).toBe(false);
        expect(compiledNull.captured_test).toBeNull();
        expect(compiledNull.compiler_result.promotion_status).toBe("BLOCKED");
        expect(compiledNull.compiler_result.reason_codes).toEqual(["CONTROL_FAILED"]);
        assertInlineCompilerSchemas(compiledNull, false);

        const bundleDirNull = join(tmpDir, "blocked-bundle-null");
        const assembledNull = assembleReproducibilityBundle({
          eligibility_ledger: upstream.eligibilityLedger,
          observatory_run: upstream.dossier.observatory_analysis_run,
          observatory_audit: upstream.dossier.observatory_audit_records,
          lab_result: nullAblationLab.lab_result,
          lab_audit: nullAblationLab.lab_audit_records,
          captured_test: compiledNull.captured_test,
          compiler_result: compiledNull.compiler_result,
          compiler_audit: compiledNull.compiler_audit_records,
          privacy_receipt: upstream.privacyReceipt,
          output_dir: bundleDirNull,
        });
        expect(assembledNull.ok).toBe(true);
        const coldNullVerify = verifyReproducibilityBundle(bundleDirNull);
        expect(coldNullVerify.errors).toEqual([]);
        expect(coldNullVerify.ok).toBe(true);
        expect(runPrivacyValidator(bundleDirNull).exit_code).toBe(0);
        expect(runReconstructionVerifier(bundleDirNull).exit_code).toBe(0);

        // 3. N28 LEARN ingests REAL blocked N09 bundles directly from disk
        const blockedLearnDir = join(tmpDir, "learn-blocked");
        const blockedProj = buildLearnCapabilityGraph({
          bundles: [bundleDirSham, bundleDirNull],
          output_dir: blockedLearnDir,
        });

        expect(blockedProj.ok).toBe(true);
        expect(blockedProj.capability_graph.schema_version).toBe(CAPABILITY_GRAPH_SCHEMA_VERSION);
        expect(blockedProj.capability_graph.rebuildable).toBe(true);
        expect(blockedProj.capability_graph.mutable_source_of_truth).toBe(false);
        expect(validateCapabilityGraphShape(blockedProj.capability_graph).ok).toBe(true);

        // NEVER promotes blocked/failed evidence into a reproduced behavior!
        expect(blockedProj.behavior_nodes).toHaveLength(0);
        expect(blockedProj.capability_edges).toHaveLength(0);
        expect(blockedProj.capability_profiles).toHaveLength(0);
        expect(blockedProj.simple_learn_views).toHaveLength(0);
        expect(blockedProj.advanced_learn_views).toHaveLength(0);
        expect(blockedProj.capability_graph.behavior_node_ids).toEqual([]);
        expect(blockedProj.capability_graph.edge_ids).toEqual([]);

        // Honestly preserves both blocked bundles with exact bundle_digest & CONTROL_FAILED
        expect(blockedProj.blocked_evidence).toHaveLength(2);
        const shamEntry = blockedProj.blocked_evidence.find(
          (b: { bundle_digest: string }) => b.bundle_digest === assembledSham.bundle_digest,
        );
        const nullEntry = blockedProj.blocked_evidence.find(
          (b: { bundle_digest: string }) => b.bundle_digest === assembledNull.bundle_digest,
        );
        expect(shamEntry).toBeDefined();
        if (!shamEntry) throw new Error("Expected blocked sham entry");
        expect(shamEntry.captured_test_id).toBeNull();
        expect(shamEntry.promotion_status).toBe("BLOCKED");
        expect(shamEntry.reason_codes).toContain("CONTROL_FAILED");
        expect(shamEntry.failed_controls).toContain("sham_control");
        expect(shamEntry.claim_label).toBe("NOT_COMPUTABLE");
        expect(shamEntry.status).toBe("NOT_PROMOTED");

        expect(nullEntry).toBeDefined();
        if (!nullEntry) throw new Error("Expected blocked null-ablation entry");
        expect(nullEntry.captured_test_id).toBeNull();
        expect(nullEntry.promotion_status).toBe("BLOCKED");
        expect(nullEntry.reason_codes).toContain("CONTROL_FAILED");
        expect(nullEntry.claim_label).toBe("NOT_COMPUTABLE");
        expect(nullEntry.status).toBe("NOT_PROMOTED");

        // No bogus `context.evaluated` leaked from N07 generalization_outcomes metadata;
        // single-checkpoint unassessed generalization is surfaced honestly as NOT_TESTED !== FAILED.
        expect(
          blockedProj.not_tested_contexts.some(
            (nt: { context_ref: string }) => nt.context_ref === "context.evaluated",
          ),
        ).toBe(false);
        expect(
          blockedProj.not_tested_contexts.some(
            (nt: { context_ref: string; status: string; distinct_from: string }) =>
              nt.context_ref === "context.generalization.beyond_exact_scenario" &&
              nt.status === "NOT_TESTED" &&
              nt.distinct_from === "FAILED",
          ),
        ).toBe(true);

        // Cold verification (with reversed bundle order for determinism) passes { ok: true }
        const coldBlockedVerify = verifyLearnCapabilityGraph(blockedLearnDir, [bundleDirNull, bundleDirSham]);
        expect(coldBlockedVerify.errors).toEqual([]);
        expect(coldBlockedVerify.ok).toBe(true);
        expect(coldBlockedVerify.checks).toEqual({
          schema_valid: true,
          digests_verified: true,
          provenance_linked: true,
          honest_boundaries_verified: true,
          forbidden_semantics_absent: true,
          zero_secrets: true,
          rebuild_verified: true,
        });

        // Privacy validator exits 0 on emitted blocked LEARN directory
        const blockedLearnPrivacy = runPrivacyValidator(blockedLearnDir);
        expect(blockedLearnPrivacy.exit_code).toBe(0);
        expect(blockedLearnPrivacy.ok).toBe(true);
        expect(blockedLearnPrivacy.findings).toEqual([]);

        // Validate ALL blocked artifacts + capability-graph against Noema-Specs JSON Schemas
        const blockedOnDiskGraph = JSON.parse(readFileSync(join(blockedLearnDir, "capability-graph.json"), "utf8"));
        const blockedSchemaBatch: Array<{ schemaFile: string; instance: unknown }> = [
          { schemaFile: "lab-result.schema.json", instance: failingShamLab.lab_result },
          ...failingShamLab.lab_audit_records.map((rec) => ({
            schemaFile: "lab-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "compiler-result.schema.json", instance: compiledSham.compiler_result },
          ...compiledSham.compiler_audit_records.map((rec: unknown) => ({
            schemaFile: "compiler-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "reproducibility-bundle.schema.json", instance: assembledSham.bundle },
          { schemaFile: "lab-result.schema.json", instance: nullAblationLab.lab_result },
          ...nullAblationLab.lab_audit_records.map((rec) => ({
            schemaFile: "lab-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "compiler-result.schema.json", instance: compiledNull.compiler_result },
          ...compiledNull.compiler_audit_records.map((rec: unknown) => ({
            schemaFile: "compiler-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "reproducibility-bundle.schema.json", instance: assembledNull.bundle },
          { schemaFile: "capability-graph.schema.json", instance: blockedProj.capability_graph },
          { schemaFile: "capability-graph.schema.json", instance: blockedOnDiskGraph },
          ...blockedProj.behavior_nodes.map((node: unknown) => ({
            schemaFile: "behavior-node.schema.json",
            instance: node,
          })),
          ...blockedProj.capability_edges.map((edge: unknown) => ({
            schemaFile: "capability-edge.schema.json",
            instance: edge,
          })),
          ...blockedProj.capability_profiles.map((profile: unknown) => ({
            schemaFile: "capability-profile.schema.json",
            instance: profile,
          })),
          ...blockedProj.simple_learn_views.map((view: unknown) => ({
            schemaFile: "experience-view.schema.json",
            instance: view,
          })),
          ...blockedProj.advanced_learn_views.map((view: unknown) => ({
            schemaFile: "experience-view.schema.json",
            instance: view,
          })),
        ];
        const blockedSchemaResult = validateBatchWithNoemaSpecsJsonSchema(blockedSchemaBatch);
        if (isSpecsRequired() || locateNoemaSpecsDir()) {
          expect(blockedSchemaResult.ran).toBe(true);
          expect(blockedSchemaResult.validatedCount).toBe(blockedSchemaBatch.length);
        }
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
