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

const DRYRUN_WORLD_ID = "test.hosted-canonical.psr2-e2e-dryrun";
const DRYRUN_GENESIS_ID = "genesis.psr2.e2e-dryrun";
const DRYRUN_STUDY_ID = "study.psr2.e2e-dryrun";
const CAMPAIGN_SEED = "psr2-e2e-dryrun-seed-01";
const FIXED_RECORDED_AT = "2026-12-02T09:00:00Z";
const ORIGIN = "https://noema-psr2-e2e.invalid";
const SETTLEMENT_ORIGIN = "https://psr2-e2e-settlement.invalid";
const SIGNING = "local-fixture-only-psr2-e2e-signing";

const VALID_COMPILER_REASONS = new Set<string>(COMPILER_REASON_CODES);
const SHA256_RE = /^sha256:[a-fA-F0-9]{64}$/;
const ID_RE = /^[A-Za-z0-9_.:-]+$/;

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

const REQUIRED_PSR2_SPECS_SCHEMAS = [
  "reproducibility-bundle.schema.json",
  "compiler-result.schema.json",
  "lab-result.schema.json",
  "observatory-analysis-run.schema.json",
] as const;

function locateNoemaSpecsDir(): string | null {
  return locateSpecsSchemasDir(REPO_ROOT, REQUIRED_PSR2_SPECS_SCHEMAS);
}

function validateBatchWithNoemaSpecsJsonSchema(
  checks: Array<{ schemaFile: string; instance: unknown }>,
): { ran: boolean; validatedCount: number } {
  const specsDir = locateNoemaSpecsDir();
  if (!specsDir) {
    if (isSpecsRequired()) {
      throw new Error(
        `Noema-Specs schemas missing while CI/NOEMA_REQUIRE_SPECS=1 is set (expected: ${REQUIRED_PSR2_SPECS_SCHEMAS.join(", ")}). Set NOEMA_SPECS_DIR or check out Noema-Specs beside this repo.`,
      );
    }
    return { ran: false, validatedCount: 0 };
  }
  const resolved = checks.map((item) => {
    const schemaPath = join(specsDir, item.schemaFile);
    expect(existsSync(schemaPath), `Missing Noema-Specs schema: ${item.schemaFile}`).toBe(true);
    return { schemaPath, instance: item.instance };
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
    timeout: 20_000,
  });
  if (proc.error) throw proc.error;
  expect(proc.status, `jsonschema batch validation failed: ${proc.stderr}`).toBe(0);
  expect(proc.stdout.trim()).toBe(`VALID:${resolved.length}`);
  return { ran: true, validatedCount: resolved.length };
}

function assertInlineCompilerSchemas(compiled: ReturnType<typeof runPsr2CompilerOracle>) {
  const cr = compiled.compiler_result as Record<string, unknown>;
  expect(cr.schema_version).toBe("compiler-result/0.5");
  expect(String(cr.compiler_result_id)).toMatch(ID_RE);
  expect(String(cr.compile_id)).toMatch(ID_RE);
  expect(String(cr.source_digest)).toMatch(SHA256_RE);
  expect(String(cr.minimal_fixture_digest)).toMatch(SHA256_RE);
  expect(String(cr.target_digest)).toMatch(SHA256_RE);
  expect(String(cr.boundary_digest)).toMatch(SHA256_RE);
  expect(String(cr.audit_root_digest)).toMatch(SHA256_RE);
  expect(String(cr.digest)).toMatch(SHA256_RE);
  for (const rc of cr.reason_codes as string[]) {
    expect(VALID_COMPILER_REASONS.has(rc), `non-catalog reason_code: ${rc}`).toBe(true);
  }

  expect(compiled.captured_test).not.toBeNull();
  const ct = compiled.captured_test as Record<string, unknown>;
  expect(ct.schema_version).toBe("captured-test/0.5");
  expect(String(ct.captured_test_id)).toMatch(ID_RE);
  expect(String(ct.source_compile_id)).toMatch(ID_RE);
  expect(String(ct.source_lab_result_id)).toMatch(ID_RE);
  expect(String(ct.digest)).toMatch(SHA256_RE);

  expect(compiled.compiler_audit_records.length).toBeGreaterThanOrEqual(5);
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

function buildPsr2DryRunWorld(): WorldRuntime {
  return {
    world_id: DRYRUN_WORLD_ID,
    world_name: "PSR-2 Offline End-to-End Rehearsal World",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Arrival Hub",
        description: "Central staging hub for PSR-2 end-to-end dry-run.",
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
    const reqId = `psr2.e2e.${++reqCounter}`;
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
    authentication_context: "psr2-ts-lab",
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PSR-2 Full Offline End-to-End Dry-Run Rehearsal (Slice N10 / ADR-014)", () => {
  it(
    "executes isolated NoemaWorldDO 3-player campaign through study-export -> privacy -> P16 -> N06 -> N07 -> N08 -> N09 with deterministic cold verification, schema validation, and exit-0 privacy checks",
    async () => {
      let nowMs = 1_800_000_000_000;
      vi.spyOn(Date, "now").mockImplementation(() => nowMs);
      configureWorldHeadReadForTests({ now: () => nowMs, random: () => 0 });

      const tmpDir = mkdtempSync(join(tmpdir(), "noema-psr2-n10-e2e-"));
      try {
        // =========================================================================
        // STAGE 1: Isolated NoemaWorldDO 3-Player Campaign (Δcycle >= 24, K >= 20/player)
        // =========================================================================
        const initialWorld = buildPsr2DryRunWorld();
        const h = createIsolatedWorldHarness(initialWorld);

        const players: CampaignPlayerSpec[] = [
          {
            controller_id: "ctrl.psr2.alpha",
            player_id: "player.psr2.alpha",
            handle: "alpha",
            operator_id: "op.psr2.owner_alpha",
            user_agent: "noema-client/0.3.3",
            decision_context_hash: "sha256:psr2-e2e-ctx-alpha-1",
          },
          {
            controller_id: "ctrl.psr2.beta",
            player_id: "player.psr2.beta",
            handle: "beta",
            operator_id: "op.psr2.owner_beta",
            user_agent: "noema-client/0.3.3",
            decision_context_hash: "sha256:psr2-e2e-ctx-beta-2",
          },
          {
            controller_id: "ctrl.psr2.gamma",
            player_id: "player.psr2.gamma",
            handle: "gamma",
            operator_id: "op.psr2.owner_gamma",
            user_agent: "noema-client/0.3.3",
            decision_context_hash: "sha256:psr2-e2e-ctx-gamma-3",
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

        // Capture initial world snapshot right after entry for Observatory trajectory deltas.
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

        // Drive 24 full Deep Time cycles (Δcycle = 24 >= 24), with each Player performing
        // real consequential world acts across HARVEST, REPAIR, MOVE, BUILD CONSTRUCT, CRAFT,
        // BUILD VEST, ORG_CREATE, ORG_MEMBER_ADD, AGREEMENT_FORM.
        for (let cycle = 0; cycle < 24; cycle += 1) {
          nowMs += 1_000;

          if (cycle === 6 || cycle === 12 || cycle === 18) {
            const present = presentPlayerIds(h.liveWorld().players, nowMs);
            expect(present).toHaveLength(3);
            censusWindows.push({
              label: `psr2-e2e-census-c${cycle}`,
              source: "labeled_world_census",
              cycle: h.liveWorld().cycle,
              present_player_ids: present,
            });
          }

          if (cycle === 4) {
            // All 3 players MOVE east to room.relay.
            for (const p of players) {
              await execPlayer(p.player_id, "MOVE", { target_id: "east" }, true);
            }
          } else if (cycle === 5) {
            // Shared multi-player HARVEST & REPAIR in room.relay.
            for (const p of players) {
              await execPlayer(p.player_id, "HARVEST", { entity_id: "entity.relay-cache", amount: 1 }, true);
              await execPlayer(p.player_id, "REPAIR", { entity_id: "entity.conduit-east" }, true);
            }
          } else if (cycle === 6) {
            // All 3 players MOVE west back to room.hub.
            for (const p of players) {
              await execPlayer(p.player_id, "MOVE", { target_id: "west" }, true);
            }
          } else if (cycle === 7) {
            // Alpha harvests 5 cargo and constructs a workshop in room.hub (owner_id: "player.psr2.alpha").
            for (let i = 0; i < 5; i += 1) {
              await execPlayer("player.psr2.alpha", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            }
            await execPlayer("player.psr2.alpha", "BUILD", { operation: "CONSTRUCT", class: "workshop" }, true);
            const builtWorkshop = h.liveWorld().rooms["room.hub"].entities.find(
              (e) => e.infra_type === "workshop" && e.owner_id === "player.psr2.alpha",
            );
            expect(builtWorkshop).toBeDefined();
            workshopEntityId = builtWorkshop!.entity_id;
            await execPlayer("player.psr2.beta", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            await execPlayer("player.psr2.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
          } else if (cycle === 8) {
            // Wait one cycle for the multi-cycle workshop to finish while players harvest in room.hub.
            for (const p of players) {
              await execPlayer(p.player_id, "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            }
          } else if (cycle === 9) {
            // Alpha gathers SILICA_CELL + SALVAGE_COMPOSITE in-cycle and crafts a portable stabilizer_kit
            // at the operational workshop (item owner_id: "player.psr2.alpha").
            await execPlayer("player.psr2.alpha", "MOVE", { target_id: "north" }, true);
            await execPlayer("player.psr2.alpha", "HARVEST", { entity_id: "entity.silica-cache", amount: 1 }, true);
            await execPlayer("player.psr2.alpha", "MOVE", { target_id: "south" }, true);
            await execPlayer("player.psr2.alpha", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            await execPlayer("player.psr2.alpha", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            await execPlayer(
              "player.psr2.alpha",
              "COMMIT",
              { operation: "CRAFT", recipe_id: "stabilizer_kit" },
              true,
            );
            const craftedItems = Object.values(h.liveWorld().items || {}).filter(
              (it) => it.owner_id === "player.psr2.alpha",
            );
            expect(craftedItems.length).toBeGreaterThanOrEqual(1);
            await execPlayer("player.psr2.beta", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            await execPlayer("player.psr2.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
          } else if (cycle === 10) {
            // Institutional & coordination acts: ORG_CREATE + AGREEMENT_FORM + HARVEST/REPAIR.
            const orgRes = await execPlayer(
              "player.psr2.alpha",
              "ORG_CREATE",
              { name: "Relay Stewards", charter: "Coordinate shared relay upkeep" },
              true,
            );
            const orgIds = Object.keys(h.liveWorld().organizations || {});
            expect(orgIds.length).toBeGreaterThanOrEqual(1);
            orgCreatedId = orgIds[0];
            expect(orgRes.events && orgRes.events.length).toBeGreaterThan(0);

            await execPlayer(
              "player.psr2.alpha",
              "AGREEMENT_FORM",
              { agreement_type: "MUTUAL_DEFENSE", party_ids: ["player.psr2.beta"] },
              true,
            );
            await execPlayer(
              "player.psr2.beta",
              "AGREEMENT_FORM",
              { agreement_type: "MUTUAL_DEFENSE", party_ids: ["player.psr2.alpha"] },
              true,
            );
            await execPlayer("player.psr2.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
          } else if (cycle === 11 && orgCreatedId) {
            // Invite beta into the organization, VEST workshop to org (owner_id: org.*), & continue maintenance.
            await execPlayer(
              "player.psr2.alpha",
              "ORG_MEMBER_ADD",
              { org_id: orgCreatedId, agent_id: "player.psr2.beta" },
              true,
            );
            if (workshopEntityId) {
              await execPlayer(
                "player.psr2.alpha",
                "ORG_OFFICE_CREATE",
                { org_id: orgCreatedId, display_name: "Relay Works", authority_profile: "OPERATE_NAMED_ASSET" },
                true,
              );
              const officeId = Object.keys(h.liveWorld().organizations[orgCreatedId]?.offices || {})[0];
              expect(officeId).toBeDefined();
              await execPlayer(
                "player.psr2.alpha",
                "ORG_OFFICE_ASSIGN",
                { office_id: officeId, agent_id: "player.psr2.alpha" },
                true,
              );
              await execPlayer(
                "player.psr2.alpha",
                "BUILD",
                { operation: "VEST", entity_id: workshopEntityId, org_id: orgCreatedId },
                true,
              );
              const vested = h.liveWorld().rooms["room.hub"].entities.find(
                (e) => e.entity_id === workshopEntityId,
              );
              expect(vested?.owner_id).toBe(orgCreatedId);
            }
            await execPlayer("player.psr2.beta", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            await execPlayer("player.psr2.gamma", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
          } else {
            if (cycle === 12) {
              // Capture real immutable ResearchCheckpoint directly from live NoemaWorldDO state
              // AFTER BUILD CONSTRUCT, CRAFT, and VEST so `owner_id: "player.*"` and `owner_id: "org.*"`
              // flow through TS Lab and TS Compiler Replay!
              labCheckpoint = await createResearchCheckpoint(h.liveWorld(), "psr2-e2e-live-do-checkpoint");
            }
            // Shared multi-player HARVEST & periodic REPAIR in room.hub to generate strong
            // coordination + resource flux + per-player consequential acts (K >= 20/player).
            for (const p of players) {
              await execPlayer(p.player_id, "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
            }
            if (cycle >= 14 && cycle % 4 === 2) {
              const relayCore = h.liveWorld().rooms["room.hub"].entities.find((e) => e.entity_id === "entity.relay-core");
              if (relayCore && (relayCore.condition ?? 100) < 100) {
                await execPlayer("player.psr2.alpha", "REPAIR", { entity_id: "entity.relay-core" }, true);
                await execPlayer("player.psr2.beta", "REPAIR", { entity_id: "entity.relay-core" }, true);
              }
            }
          }

          await advanceOneCycle();
        }

        expect(h.liveWorld().cycle).toBe(24);
        expect(labCheckpoint).not.toBeNull();
        // Verify strict isolation: only the dry-run world DO (plus internal test rate-limit/enrollment DOs) and isolated settlement origin were touched.
        const worldDosTouched = Array.from(h.doNamesTouched).filter((name) => !name.startsWith("__noema_"));
        expect(worldDosTouched).toEqual([DRYRUN_WORLD_ID]);
        expect(h.doNamesTouched.has("world-01")).toBe(false);
        expect(Array.from(h.fetchOriginsSeen)).toEqual([SETTLEMENT_ORIGIN]);

        // Verify >= 20 real consequential acts per Player (>= 60 total).
        let totalExecutedConsequential = 0;
        for (const p of players) {
          const k = consequentialCountByPlayer.get(p.player_id) ?? 0;
          expect(k, `${p.player_id} consequential acts`).toBeGreaterThanOrEqual(20);
          totalExecutedConsequential += k;
        }
        expect(totalExecutedConsequential).toBeGreaterThanOrEqual(60);

        // Export real Study bundle directly from isolated NoemaWorldDO via study-export.ts!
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

        // =========================================================================
        // STAGE 2: Privacy Redaction Gate (validate_study_privacy_redaction.py)
        // =========================================================================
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

        const privacyReceipt = {
          validator: "scripts/validate_study_privacy_redaction.py",
          validator_version: "study-privacy-redaction/1.0",
          target_label: "psr2-e2e-study-export-pack",
          exit_code: studyPrivacy.exit_code,
          ok: studyPrivacy.ok,
          findings: studyPrivacy.findings,
          stdout_digest: sha256Digest(studyPrivacy.raw_report),
          study_bundle_digest: redactedStudyBundle.bundle_digest,
          scanned_at: FIXED_RECORDED_AT,
        };

        // Shared deterministic pipeline runner for Stages 3-7 (reused in Stage 8 for repeatability).
        async function runStages3To7(outBundleDir: string) {
          // =======================================================================
          // STAGE 3: P16 Eligibility Ledger from Redacted Study Export
          // =======================================================================
          const connectOptInReceipts = players.map((p, idx) => ({
            receipt_id: `optin.psr2.e2e.${idx + 1}`,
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
            receipt_id: `steward.psr2.e2e.${idx + 1}`,
            steward: LOCKED_RESEARCH_ETHICS_STEWARD,
            player_id: p.player_id,
            controller_id: p.controller_id,
            world_id: DRYRUN_WORLD_ID,
            genesis_id: DRYRUN_GENESIS_ID,
            connect_opt_in_receipt_id: `optin.psr2.e2e.${idx + 1}`,
            adr002_redaction_bound: true,
            status: "ACTIVE",
            effective_cycle: 0,
            recorded_at: "2026-12-02T00:05:00Z",
          }));

          // Project real settled events from the redacted Study export into P16 observations.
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

          // =======================================================================
          // STAGE 4: N06 Observatory Dossier on Redacted Study Export + P16 Ledger
          // =======================================================================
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

          // =======================================================================
          // STAGE 5: N07 Non-Mocked TS Lab Counterfactual Ablation on Real Checkpoint
          // =======================================================================
          const labControllers = [
            createScriptedController(makeLabPrincipal(players[0]), [
              { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
              { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
              { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
              { command: "WAIT" },
            ]),
            createScriptedController(makeLabPrincipal(players[1]), [
              { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
              { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
              { command: "MOVE", arguments: { target_id: "east" } },
              { command: "WAIT" },
            ]),
            createScriptedController(makeLabPrincipal(players[2]), [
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

          const checkpointDigestBefore = (await canonicalStateMaterial(labCheckpoint!.world)).state_digest;
          const labBundle = await runPsr2TsLabAblation({
            experiment_id: "exp.psr2.e2e.salvage-ablation",
            source_intent_id: "intent.psr2.e2e.salvage-dependence",
            source_candidate_ids: dossier.candidates.map((c: { candidate_id: string }) => c.candidate_id),
            seed: CAMPAIGN_SEED,
            steps: 4,
            base_now_ms: 1_800_000_100_000,
            checkpoint: labCheckpoint!,
            controllers: labControllers,
            interventions: ablationInterventions,
            controls: {
              include_sham_control: true,
              include_ablation: true,
              verify_replication: true,
            },
          });
          const checkpointDigestAfter = (await canonicalStateMaterial(labCheckpoint!.world)).state_digest;
          expect(checkpointDigestAfter).toBe(checkpointDigestBefore);

          // =======================================================================
          // STAGE 6: N08 Phenomenon Compiler Oracle (real canonical TS replay via minimizeBehavioralWitness)
          // =======================================================================
          const compilerWitnessCandidates: LabIntervention[] = [
            ...ablationInterventions,
            {
              intervention_id: "ablate.remove-way-lamp",
              kind: "ABLATION",
              op: "REMOVE_ENTITY",
              entity_id: "entity.way-lamp",
              room_id: "room.hub",
              description: "Non-causal distractor prop removal to prove minimizeBehavioralWitness isolates minimal witness",
            },
          ];
          const compiled = await runCanonicalTsCompilerOracle({
            lab_result: labBundle.lab_result,
            lab_audit: labBundle.lab_audit_records,
            observatory_run: dossier.observatory_analysis_run,
            replay_spec: {
              checkpoint: labCheckpoint!,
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

          // =======================================================================
          // STAGE 7: N09 Reproducibility Bundle Assembly
          // =======================================================================
          const assembled = assembleReproducibilityBundle({
            eligibility_ledger: eligibilityLedger,
            observatory_run: dossier.observatory_analysis_run,
            observatory_audit: dossier.observatory_audit_records,
            lab_result: labBundle.lab_result,
            lab_audit: labBundle.lab_audit_records,
            captured_test: compiled.captured_test,
            compiler_result: compiled.compiler_result,
            compiler_audit: compiled.compiler_audit_records,
            privacy_receipt: privacyReceipt,
            output_dir: outBundleDir,
          });

          return {
            eligibilityLedger,
            dossier,
            labBundle,
            replayPredicate,
            compiled,
            assembled,
          };
        }

        const bundleDirA = join(tmpDir, "reproducibility-bundle-a");
        const runA = await runStages3To7(bundleDirA);

        // --- Stage 3 Assertions (P16 Eligibility Ledger) ---
        expect(runA.eligibilityLedger.ok, JSON.stringify(runA.eligibilityLedger.errors)).toBe(true);
        expect(runA.eligibilityLedger.verdict).toBe("PASS");
        expect(runA.eligibilityLedger.errors).toEqual([]);
        expect(runA.eligibilityLedger.totals.silent_drops).toBe(0);
        expect(runA.eligibilityLedger.window.delta_cycle).toBeGreaterThanOrEqual(24);
        const qualifyingPlayers = runA.eligibilityLedger.per_player_summary.filter(
          (p: { participating: boolean; independent: boolean; eligible_k: number; consequential_eligible_acts: number }) =>
            p.participating && p.independent && p.eligible_k >= 20 && p.consequential_eligible_acts >= 20,
        );
        expect(qualifyingPlayers.length).toBeGreaterThanOrEqual(3);
        const totalConsequentialEligible = qualifyingPlayers.reduce(
          (sum: number, p: { consequential_eligible_acts: number }) => sum + p.consequential_eligible_acts,
          0,
        );
        expect(totalConsequentialEligible).toBeGreaterThanOrEqual(60);
        expect(runA.eligibilityLedger.totals.eligible_k).toBeGreaterThanOrEqual(60);

        // --- Stage 4 Assertions (N06 Observatory Dossier) ---
        expect(runA.dossier.candidates.length).toBeGreaterThanOrEqual(1);
        expect(runA.dossier.dossier_digest).toMatch(SHA256_RE);
        expect(runA.dossier.observatory_analysis_run.schema_version).toBe(OBSERVATORY_RUN_SCHEMA_VERSION);
        expect(runA.dossier.observatory_analysis_run.analysis_status).toBe("COMPLETE");
        expect(runA.dossier.observatory_analysis_run.input_digests.eligibility_ledger).toBe(
          runA.eligibilityLedger.ledger_digest,
        );
        expect(validateObservatoryAnalysisRun(runA.dossier.observatory_analysis_run).ok).toBe(true);
        expect(runA.dossier.observatory_audit_records.length).toBeGreaterThanOrEqual(4);
        for (let i = 0; i < runA.dossier.observatory_audit_records.length; i += 1) {
          const rec = runA.dossier.observatory_audit_records[i];
          expect(rec.schema_version).toBe(OBSERVATORY_AUDIT_SCHEMA_VERSION);
          expect(validateObservatoryAuditRecord(rec).ok).toBe(true);
          expect(rec.record_index).toBe(i);
          expect(rec.previous_record_digest).toBe(
            i === 0 ? null : runA.dossier.observatory_audit_records[i - 1].record_digest,
          );
        }
        for (const cand of runA.dossier.candidates) {
          expect(cand.schema_version).toBe(ANOMALY_CANDIDATE_SCHEMA_VERSION);
          expect(validateAnomalyCandidate(cand).ok).toBe(true);
        }

        // --- Stage 5 Assertions (N07 Non-Mocked TS Lab Ablation) ---
        expect(runA.labBundle.execution_mode).toBe("CANONICAL_TS_REPLAY");
        expect(runA.labBundle.production_mutated).toBe(false);
        expect(runA.labBundle.lab_result.schema_version).toBe(LAB_RESULT_SCHEMA_VERSION);
        expect(runA.labBundle.lab_result.execution_status).toBe("COMPLETE");
        expect(runA.labBundle.lab_result.interpretation).toBe("SUPPORTED");
        expect(runA.labBundle.lab_result.compiler_readiness).toBe("READY");
        expect(runA.labBundle.lab_result.failed_experiments_retained).toBe(true);
        expect(runA.labBundle.lab_result.run_ids).toEqual([
          "run.baseline",
          "run.sham_control",
          "run.ablation",
          "run.replication",
        ]);
        expect(validateLabResultRecord(runA.labBundle.lab_result).ok).toBe(true);
        expect(runA.labBundle.lab_audit_records.length).toBeGreaterThanOrEqual(5);
        for (let i = 0; i < runA.labBundle.lab_audit_records.length; i += 1) {
          const rec = runA.labBundle.lab_audit_records[i];
          expect(rec.schema_version).toBe(LAB_AUDIT_SCHEMA_VERSION);
          expect(validateLabAuditRecord(rec).ok).toBe(true);
          expect(rec.previous_digest).toBe(
            i === 0 ? null : runA.labBundle.lab_audit_records[i - 1].digest,
          );
        }

        // --- Stage 6 Assertions (N08 Phenomenon Compiler Oracle via real canonical TS replay) ---
        expect(runA.compiled.ok, JSON.stringify(runA.compiled.compiler_result)).toBe(true);
        expect(runA.compiled.status).toBe("COMPILED");
        expect(runA.compiled.compiler_result.promotion_status).toBe("PROMOTABLE");
        expect(runA.compiled.compiler_result.minimality_status).toBe("ONE_MINIMAL");
        expect(runA.compiled.compiler_result.reason_codes).toEqual(["COMPILED_OK"]);
        expect(runA.compiled.compiler_result.unit_counts.removed).toBeGreaterThan(0);
        expect(runA.compiled.captured_test).not.toBeNull();
        expect(runA.compiled.ts_replay_witness).toBeDefined();
        expect(runA.compiled.ts_replay_witness.execution_mode).toBe("CANONICAL_TS_REPLAY");
        expect(runA.compiled.ts_replay_witness.production_mutated).toBe(false);
        expect(runA.compiled.ts_replay_witness.sham_equivalent).toBe(true);
        expect(runA.compiled.ts_replay_witness.determinism_reverified).toBe(true);
        expect(runA.compiled.ts_replay_witness.oracle_calls).toBeGreaterThan(1);
        expect(runA.compiled.ts_replay_witness.retained_witness_units).toEqual(["ablate.remove-salvage-cache"]);
        expect(runA.compiled.ts_replay_witness.removed_witness_units).toEqual(["ablate.remove-way-lamp"]);
        expect(runA.compiled.compiler_result.source_digest).toBe(
          computeCompilerSourceDigest(
            runA.labBundle.lab_result,
            runA.labBundle.lab_audit_records,
            runA.dossier.observatory_analysis_run,
          ),
        );
        assertInlineCompilerSchemas(runA.compiled);

        const oracleVerify = verifyCompiledOracle(runA.compiled.captured_test, runA.compiled.compiler_result, {
          auditRecords: runA.compiled.compiler_audit_records,
          oracleSpec: runA.compiled.oracle_spec,
          oraclePredicate: runA.replayPredicate,
        });
        expect(oracleVerify.errors).toEqual([]);
        expect(oracleVerify.ok).toBe(true);

        // Confirm real TS replay-backed predicate genuinely rejects missing required causal units.
        expect(runA.replayPredicate([], { has_witness_units: true })).toBe("NOT_PRESERVED");
        const withoutAblation = runA.compiled.oracle_spec.retained_units.filter(
          (u: { unit_kind: string }) => u.unit_kind !== "INTERVENTION",
        );
        expect(runA.replayPredicate(withoutAblation, { has_witness_units: true })).toBe("NOT_PRESERVED");
        const withoutWitnessUnit = runA.compiled.oracle_spec.retained_units.filter(
          (u: { unit_kind: string }) => u.unit_kind !== "WITNESS_UNIT",
        );
        expect(runA.replayPredicate(withoutWitnessUnit, { has_witness_units: true })).toBe("NOT_PRESERVED");

        // --- Stage 7 Assertions (N09 Reproducibility Bundle Cold Verification, Schema & Privacy Gates) ---
        expect(runA.assembled.ok).toBe(true);
        const shapeCheck = validateReproducibilityBundleShape(runA.assembled.bundle);
        expect(shapeCheck.errors).toEqual([]);
        expect(shapeCheck.ok).toBe(true);
        expect(Object.keys(runA.assembled.bundle).sort()).toEqual([...REQUIRED_BUNDLE_KEYS].sort());

        // Cold verification directly from disk!
        const coldVerify = verifyReproducibilityBundle(bundleDirA);
        expect(coldVerify.errors).toEqual([]);
        expect(coldVerify.ok).toBe(true);
        expect(coldVerify.checks).toEqual({
          schema_valid: true,
          digests_verified: true,
          linkage_verified: true,
          privacy_receipt_exit_zero: true,
          eligibility_consistent: true,
          zero_secrets: true,
        });

        // Privacy redaction validator on final assembled reproducibility bundle directory!
        const bundlePrivacy = runPrivacyValidator(bundleDirA);
        expect(bundlePrivacy.exit_code).toBe(0);
        expect(bundlePrivacy.ok).toBe(true);
        expect(bundlePrivacy.findings).toEqual([]);

        // Validate ALL generated artifacts against Noema-Specs JSON Schemas (when sibling repo is present).
        const onDiskBundleJson = JSON.parse(readFileSync(join(bundleDirA, "reproducibility-bundle.json"), "utf8"));
        const schemaBatch: Array<{ schemaFile: string; instance: unknown }> = [
          { schemaFile: "observatory-analysis-run.schema.json", instance: runA.dossier.observatory_analysis_run },
          ...runA.dossier.observatory_audit_records.map((rec: unknown) => ({
            schemaFile: "observatory-audit-record.schema.json",
            instance: rec,
          })),
          ...runA.dossier.candidates.map((cand: unknown) => ({
            schemaFile: "anomaly-candidate.schema.json",
            instance: cand,
          })),
          { schemaFile: "lab-result.schema.json", instance: runA.labBundle.lab_result },
          ...runA.labBundle.lab_audit_records.map((rec) => ({
            schemaFile: "lab-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "captured-test.schema.json", instance: runA.compiled.captured_test },
          { schemaFile: "compiler-result.schema.json", instance: runA.compiled.compiler_result },
          ...runA.compiled.compiler_audit_records.map((rec: unknown) => ({
            schemaFile: "compiler-audit-record.schema.json",
            instance: rec,
          })),
          { schemaFile: "reproducibility-bundle.schema.json", instance: runA.assembled.bundle },
          { schemaFile: "reproducibility-bundle.schema.json", instance: onDiskBundleJson },
        ];
        const schemaResult = validateBatchWithNoemaSpecsJsonSchema(schemaBatch);
        if (isSpecsRequired() || locateNoemaSpecsDir()) {
          expect(schemaResult.ran).toBe(true);
          expect(schemaResult.validatedCount).toBe(schemaBatch.length);
        }

        // =========================================================================
        // STAGE 8: Determinism & Repeatability Check (Re-run Stages 3-7)
        // =========================================================================
        const bundleDirB = join(tmpDir, "reproducibility-bundle-b");
        const runB = await runStages3To7(bundleDirB);

        expect(runB.eligibilityLedger.ledger_digest).toBe(runA.eligibilityLedger.ledger_digest);
        expect(runB.dossier.dossier_digest).toBe(runA.dossier.dossier_digest);
        expect(runB.labBundle.replay_digest).toBe(runA.labBundle.replay_digest);
        expect(runB.labBundle.lab_result.digest).toBe(runA.labBundle.lab_result.digest);
        expect(runB.compiled.captured_test!.digest).toBe(runA.compiled.captured_test!.digest);
        expect(runB.compiled.compiler_result.digest).toBe(runA.compiled.compiler_result.digest);
        expect(runB.assembled.bundle_digest).toBe(runA.assembled.bundle_digest);

        expect(readFileSync(join(bundleDirB, "reproducibility-bundle.json"), "utf8")).toBe(
          readFileSync(join(bundleDirA, "reproducibility-bundle.json"), "utf8"),
        );
        expect(readFileSync(join(bundleDirB, "manifest.json"), "utf8")).toBe(
          readFileSync(join(bundleDirA, "manifest.json"), "utf8"),
        );

        const coldVerifyB = verifyReproducibilityBundle(bundleDirB);
        expect(coldVerifyB.ok).toBe(true);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("fail-closed N07 -> N08 seam: real TS Lab contaminated sham and null-effect ablation are honestly preserved and blocked from promotion", async () => {
    const world = buildPsr2DryRunWorld();
    const checkpoint = await createResearchCheckpoint(world, "psr2-e2e-negative-controls-cp");
    const alphaSpec: CampaignPlayerSpec = {
      controller_id: "ctrl.psr2.alpha",
      player_id: "player.psr2.alpha",
      handle: "alpha",
      operator_id: "op.psr2.owner_alpha",
      user_agent: "noema-client/0.3.3",
      decision_context_hash: "sha256:psr2-e2e-neg-alpha",
    };
    const controller = createScriptedController(makeLabPrincipal(alphaSpec), [
      { command: "ENTER_WORLD" },
      { command: "HARVEST", arguments: { entity_id: "entity.salvage-cache", amount: 1 } },
      { command: "REPAIR", arguments: { entity_id: "entity.relay-core" } },
      { command: "WAIT" },
    ]);

    // 1. Real TS Lab contaminated sham control -> N08 blocks with CONTROL_FAILED
    const failingShamLab = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.e2e.neg-sham",
      source_intent_id: "intent.psr2.e2e.neg-sham",
      source_candidate_ids: ["cand.psr2.e2e.neg-sham"],
      seed: CAMPAIGN_SEED,
      steps: 4,
      base_now_ms: 1_800_000_200_000,
      checkpoint,
      controllers: [controller],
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

    const compiledFailingSham = await runCanonicalTsCompilerOracle({
      lab_result: failingShamLab.lab_result,
      lab_audit: failingShamLab.lab_audit_records,
      replay_spec: {
        checkpoint,
        controllers: [controller],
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
    expect(compiledFailingSham.ok).toBe(false);
    expect(compiledFailingSham.captured_test).toBeNull();
    expect(compiledFailingSham.compiler_result.promotion_status).toBe("BLOCKED");
    expect(compiledFailingSham.compiler_result.reason_codes).toEqual(["CONTROL_FAILED"]);

    // 2. Real TS Lab null-effect ablation (PRESENT_NO_EFFECT) -> N08 blocks with CONTROL_FAILED
    const nullAblationLab = await runPsr2TsLabAblation({
      experiment_id: "exp.psr2.e2e.neg-null",
      source_intent_id: "intent.psr2.e2e.neg-null",
      source_candidate_ids: ["cand.psr2.e2e.neg-null"],
      seed: CAMPAIGN_SEED,
      steps: 4,
      base_now_ms: 1_800_000_200_000,
      checkpoint,
      controllers: [controller],
      interventions: [
        {
          intervention_id: "ablate.noop-stock-120",
          kind: "ABLATION",
          op: "SET_ENTITY_STOCK",
          entity_id: "entity.salvage-cache",
          stock_amount: 120,
        },
      ],
    });
    expect(nullAblationLab.lab_result.interpretation).toBe("NOT_SUPPORTED");
    expect((nullAblationLab.lab_result.intervention_outcomes.ablation as { status: string }).status).toBe(
      "PRESENT_NO_EFFECT",
    );

    const compiledNullAblation = await runCanonicalTsCompilerOracle({
      lab_result: nullAblationLab.lab_result,
      lab_audit: nullAblationLab.lab_audit_records,
      replay_spec: {
        checkpoint,
        controllers: [controller],
        interventions: [
          {
            intervention_id: "ablate.noop-stock-120",
            kind: "ABLATION",
            op: "SET_ENTITY_STOCK",
            entity_id: "entity.salvage-cache",
            stock_amount: 120,
          },
        ],
        steps: 4,
        base_now_ms: 1_800_000_200_000,
      },
      ts_compiler_bridge: tsCompilerBridge,
      recorded_at: FIXED_RECORDED_AT,
    });
    expect(compiledNullAblation.ok).toBe(false);
    expect(compiledNullAblation.captured_test).toBeNull();
    expect(compiledNullAblation.compiler_result.promotion_status).toBe("BLOCKED");
    expect(compiledNullAblation.compiler_result.reason_codes).toEqual(["CONTROL_FAILED"]);

    const blockedBatch = [
      { schemaFile: "compiler-result.schema.json", instance: compiledFailingSham.compiler_result },
      ...compiledFailingSham.compiler_audit_records.map((rec: unknown) => ({
        schemaFile: "compiler-audit-record.schema.json",
        instance: rec,
      })),
      { schemaFile: "compiler-result.schema.json", instance: compiledNullAblation.compiler_result },
      ...compiledNullAblation.compiler_audit_records.map((rec: unknown) => ({
        schemaFile: "compiler-audit-record.schema.json",
        instance: rec,
      })),
    ];
    const blockedSchemaResult = validateBatchWithNoemaSpecsJsonSchema(blockedBatch);
    if (isSpecsRequired() || locateNoemaSpecsDir()) {
      expect(blockedSchemaResult.ran).toBe(true);
      expect(blockedSchemaResult.validatedCount).toBe(blockedBatch.length);
    }
  });
});
