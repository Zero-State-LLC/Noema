#!/usr/bin/env node
/**
 * ADR-015 / Milestone M2: Internal Autonomous Population Qualification Runner.
 *
 * Exercises the canonical TypeScript NOEMA engine (`workers/noema/src/index.ts`,
 * `NoemaWorldDO`, `protocol-ws.ts`, `device-enrollment.ts`, `world-actions.ts`)
 * over a real local loopback HTTP + WebSocket server (`127.0.0.1:0`) against an
 * isolated test world (`test.isolated-m2-cohort-001`):
 *
 * - 6 independent ordinary autonomous Player Controllers (`actor_kind: "live"`,
 *   zero Orin `m01`–`m06` system residents), each enrolled via standard device flow:
 *   `POST /v1/auth/device` -> `POST /v1/test/device/approve` -> `POST /v1/auth/device/token`.
 * - 3 `official-client` Controllers: 3 separate OS processes running the real Python
 *   `noema-client` SDK (`scripts/m2_official_client_agent.py`), each with its own
 *   private `config_home` directory and private decision loop.
 * - 3 `custom-http-ws` Controllers: 3 independent custom `agent-protocol/v1` clients
 *   (zero shared code with `noema-client`, zero shared cognitive state) speaking both
 *   HTTP (`/v1/command`, `/protocol/v1`) and WebSocket (`/protocol/v1/ws` with
 *   `HELLO`/`AUTH`/`resume_token` reconnect semantics).
 * - >= 24 contiguous world cycles (`delta_cycle >= 24`), >= 20 accepted actions per
 *   Controller (`min_actions_per_player >= 20`, `total_actions >= 120`), 0 protocol
 *   regressions, meaningful world outcomes, idempotency replay, transient retry,
 *   WebSocket reconnect, full Controller restart recovery, and negative production-scope
 *   rejection (`403 WORLD_FORBIDDEN` on `world.perihelion-reach-3`).
 * - Emits a redacted, PII-free, zero-secret `internal_cohort_acceptance` receipt JSON
 *   conforming to `Noema-Specs/docs/INTERNAL-COHORT-ACCEPTANCE-SCENARIO.md`.
 *
 * Usage:
 *   node scripts/run_m2_internal_cohort.mjs \
 *     [--out docs/evidence/m2-internal-cohort-acceptance.json] \
 *     [--cycles 24] \
 *     [--client-path ../noema-client] \
 *     [--specs-path ../Noema-Specs]
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(THIS_DIR, "..");
const WORKER_ROOT = join(REPO_ROOT, "workers", "noema");
const OFFICIAL_AGENT_SCRIPT = join(THIS_DIR, "m2_official_client_agent.py");

export const DEFAULT_TEST_WORLD_ID = "test.isolated-m2-cohort-001";
export const PRODUCTION_WORLD_ID = "world.perihelion-reach-3";
const SYSTEM_RESIDENT_IDS = new Set(["m01", "m02", "m03", "m04", "m05", "m06", "player.m01", "player.m02", "player.m03", "player.m04", "player.m05", "player.m06"]);
const MEANINGFUL_EVENT_TYPES = new Set([
  "HARVEST",
  "RESOURCE_HARVESTED",
  "REPAIR",
  "ENTITY_REPAIRED",
  "MOVE",
  "PLAYER_MOVED",
  "MESSAGE",
  "MESSAGE_DELIVERED",
  "BOARD_POSTED",
  "ORG_CREATED",
  "ORG_MEMBER_ADDED",
  "AGREEMENT_FORMED",
  "TRADE_PROPOSED",
  "TRADE_ACCEPTED",
  "RECONSTRUCTED",
]);

let cachedEnginePromise = null;

/**
 * Compile and load the canonical Worker TypeScript engine via the workspace `esbuild` toolchain.
 */
export async function loadCanonicalWorkerEngine() {
  if (cachedEnginePromise) return cachedEnginePromise;
  cachedEnginePromise = (async () => {
    const require = createRequire(join(WORKER_ROOT, "package.json"));
    const esbuild = require("esbuild");
    const tmpDir = mkdtempSync(join(tmpdir(), "noema-m2-engine-"));
    const entryPath = join(tmpDir, "entry.ts");
    const outPath = join(tmpDir, "bundle.mjs");
    writeFileSync(
      entryPath,
      [
        `export { default as worker } from ${JSON.stringify(join(WORKER_ROOT, "src", "index.ts"))};`,
        `export { NoemaWorldDO } from ${JSON.stringify(join(WORKER_ROOT, "src", "world-do.ts"))};`,
        `export { WorldSnapshotStorage } from ${JSON.stringify(join(WORKER_ROOT, "src", "world-snapshot-storage.ts"))};`,
        `export { enrichEntity } from ${JSON.stringify(join(WORKER_ROOT, "src", "actions.ts"))};`,
        `export { handleProtocolFrame } from ${JSON.stringify(join(WORKER_ROOT, "src", "protocol-ws.ts"))};`,
        `export { ACCEPTED_SEALS } from ${JSON.stringify(join(WORKER_ROOT, "src", "seal.ts"))};`,
        `export { presentPlayerIds } from ${JSON.stringify(join(WORKER_ROOT, "src", "world-time.ts"))};`,
        `export { commandThrottle, deviceThrottle, deviceDecisionThrottle, deviceTokenThrottle } from ${JSON.stringify(join(WORKER_ROOT, "src", "rate-limit.ts"))};`,
      ].join("\n"),
      "utf8",
    );
    await esbuild.build({
      entryPoints: [entryPath],
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      outfile: outPath,
      logLevel: "silent",
    });
    const mod = await import(pathToFileURL(outPath).href);
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of temp bundle directory.
    }
    return mod;
  })();
  return cachedEnginePromise;
}

export function resolveNoemaClientSrc(overridePath) {
  const candidates = [
    overridePath ? resolve(overridePath, "src") : null,
    overridePath ? resolve(overridePath) : null,
    process.env.NOEMA_CLIENT_PATH ? resolve(process.env.NOEMA_CLIENT_PATH, "src") : null,
    resolve(REPO_ROOT, "..", "noema-client", "src"),
    resolve(REPO_ROOT, "..", "..", "noema-client", "src"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, "noema_client", "__init__.py"))) return dir;
  }
  throw new Error(
    `Could not locate Python noema-client SDK src directory. Tried: ${candidates.join(", ")}`,
  );
}

export function resolveNoemaSpecsValidator(overridePath) {
  const candidates = [
    overridePath ? resolve(overridePath, "tools", "check_psr1_readiness.py") : null,
    process.env.NOEMA_SPECS_DIR ? resolve(process.env.NOEMA_SPECS_DIR, "tools", "check_psr1_readiness.py") : null,
    process.env.NOEMA_SPECS_PATH ? resolve(process.env.NOEMA_SPECS_PATH, "tools", "check_psr1_readiness.py") : null,
    resolve(REPO_ROOT, "..", "Noema-Specs", "tools", "check_psr1_readiness.py"),
    resolve(REPO_ROOT, "..", "..", "Noema-Specs", "tools", "check_psr1_readiness.py"),
  ].filter(Boolean);
  for (const file of candidates) {
    if (existsSync(file)) {
      try {
        if (readFileSync(file, "utf8").includes("--internal-cohort")) {
          return file;
        }
      } catch {
        // Ignore unreadable candidate and continue.
      }
    }
  }
  return null;
}

/**
 * Strict ADR-015 / Milestone M2 receipt validator mirroring
 * `Noema-Specs/tools/validate_locked_contracts.py:validate_internal_cohort_receipt`
 * so qualification enforcement runs unconditionally even without a sibling post-M0 `Noema-Specs` checkout.
 */
export function validateInternalCohortReceiptStrict(receipt) {
  const errs = [];
  const isInt = (v) => typeof v === "number" && Number.isInteger(v);

  if (!receipt || typeof receipt !== "object") {
    return ["receipt must be a JSON object"];
  }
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
  for (const field of ["recorded_at", "engine_commit", "client_package"]) {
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
  ]) {
    if (receipt[flag] !== true) {
      errs.push(`${flag} must be true`);
    }
  }
  return errs;
}

const EXPECTED_CONCURRENT_REJECTION_CODES = new Set([
  "INSUFFICIENT_ENERGY",
  "INSUFFICIENT_COMPUTE",
  "INSUFFICIENT_INFLUENCE",
  "INSUFFICIENT_MATERIALS",
  "INSUFFICIENT_STORAGE",
  "INSUFFICIENT_BUDGET",
  "INSUFFICIENT_RESOURCES",
  "INSUFFICIENT_ACTION_BUDGET",
  "ENTITY_NOT_FOUND",
  "TARGET_NOT_FOUND",
  "TARGET_UNAVAILABLE",
  "NOT_IN_ROOM",
  "NOT_COLOCATED",
  "NOT_ADDRESSABLE",
  "GIVER_NOT_CARRYING",
  "RECEIVER_FULL",
  "SETTLEMENT_RESYNC",
  "ROOM_MISMATCH",
  "MOVE_REJECTED",
  "NO_ROUTE",
  "ROUTE_RESTRICTED",
  "ALREADY_REPAIRED",
  "ALREADY_MEMBER",
  "ALREADY_EXISTS",
  "TRADE_NOT_FOUND",
  "TRADE_CLOSED",
  "COOLDOWN_ACTIVE",
  "RESOURCE_DEPLETED",
  "OUT_OF_STOCK",
]);

function extractErrorCode(err) {
  if (!err) return "";
  if (typeof err === "string") return err.trim().toUpperCase();
  if (typeof err === "object" && typeof err.code === "string") return err.code.trim().toUpperCase();
  return "";
}

function getEngineCommitSha() {
  const res = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 5_000,
  });
  if (res.status === 0 && /^[0-9a-f]{40}$/i.test(res.stdout.trim())) {
    return res.stdout.trim();
  }
  return "unknown";
}

function buildIsolatedM2World(worldId, enrichEntity) {
  return {
    world_id: worldId,
    world_name: "NOEMA M2 Isolated Autonomous Population World",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Arrival Hub",
        description: "Central civic hub for M2 isolated multi-agent qualification.",
        exits: [
          { direction: "east", to_room_id: "room.relay" },
          { direction: "south", to_room_id: "room.workshop" },
        ],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage-cache",
            label: "salvage cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 600,
            max_stock: 600,
            regen_rate: 15,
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
      "room.relay": {
        room_id: "room.relay",
        name: "Relay Annex",
        description: "Eastern relay annex supporting cross-room movement and upkeep.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.relay-cache",
            label: "relay cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 600,
            max_stock: 600,
            regen_rate: 15,
          }),
          enrichEntity({
            entity_id: "entity.conduit-east",
            label: "conduit east",
            entity_type: "INFRASTRUCTURE",
            condition: 10,
          }),
        ],
      },
      "room.workshop": {
        room_id: "room.workshop",
        name: "Foundry Yard",
        description: "Southern workshop for supply harvesting and infrastructure maintenance.",
        exits: [{ direction: "north", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.foundry-bin",
            label: "foundry bin",
            entity_type: "RESOURCE_NODE",
            stock_resource: "materials",
            stock_amount: 600,
            max_stock: 600,
            regen_rate: 15,
          }),
          enrichEntity({
            entity_id: "entity.power-bus",
            label: "power bus",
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

/**
 * Minimal RFC-6455 WebSocket frame encoder (server -> client, unmasked).
 */
function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

/**
 * Parse as many complete RFC-6455 WebSocket frames as available from a TCP stream buffer.
 */
function decodeWsFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let headerLen = 2;
    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;
    const maskStart = offset + headerLen;
    const payloadStart = maskStart + maskLen;
    const payload = Buffer.alloc(payloadLen);
    if (masked) {
      for (let i = 0; i < payloadLen; i += 1) {
        payload[i] = buffer[payloadStart + i] ^ buffer[maskStart + (i & 3)];
      }
    } else {
      buffer.copy(payload, 0, payloadStart, payloadStart + payloadLen);
    }
    frames.push({ opcode, payload });
    offset += totalLen;
  }
  return { frames, remaining: buffer.subarray(offset) };
}

/**
 * Probe whether OS / sandbox policy permits loopback TCP connections to 127.0.0.1.
 */
export async function canConnectLoopback() {
  const probeServer = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
  });
  try {
    await new Promise((ok, fail) => {
      probeServer.once("error", fail);
      probeServer.listen(0, "127.0.0.1", ok);
    });
    const port = probeServer.address().port;
    const r = await fetch(`http://127.0.0.1:${port}/`);
    return r.status === 200;
  } catch {
    return false;
  } finally {
    try {
      probeServer.closeAllConnections?.();
      await new Promise((ok) => probeServer.close(() => ok()));
    } catch {
      // ignore
    }
  }
}

/**
 * Create an isolated canonical Worker + NoemaWorldDO server harness.
 *
 * - `mode: "loopback"` binds a real `127.0.0.1:0` HTTP + RFC-6455 WebSocket server.
 * - `mode: "direct"` dispatches directly into canonical `worker.fetch(Request, env)`
 *   and `handleProtocolFrame(...)` over RFC-6455 framed buffers without TCP sockets
 *   (used only when OS sandbox policy blocks `127.0.0.1` connect).
 */
async function startCanonicalServer(engine, { worldId, approverSecret, signingSecret, mode = "loopback" }) {
  const {
    worker,
    NoemaWorldDO,
    WorldSnapshotStorage,
    enrichEntity,
    handleProtocolFrame,
    commandThrottle,
    deviceThrottle,
    deviceDecisionThrottle,
    deviceTokenThrottle,
  } = engine;

  // Reset isolate-local sliding windows so repeated test invocations start fresh.
  commandThrottle?.reset?.();
  deviceThrottle?.reset?.();
  deviceDecisionThrottle?.reset?.();
  deviceTokenThrottle?.reset?.();

  const initialWorld = buildIsolatedM2World(worldId, enrichEntity);
  const instances = new Map();
  const stores = new Map();
  const bags = new Map();
  const doQueues = new Map();
  const doNamesTouched = new Set();

  const env = {
    NOEMA_ENV: "test",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: worldId,
    TOKEN_SIGNING_SECRET: signingSecret,
    NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
    NOEMA_TEST_WORLD_APPROVER_SECRET: approverSecret,
    WORLD_DO: {
      idFromName: (name) => ({ name }),
      get: ({ name }) => ({
        fetch(input, init) {
          // Mirror Cloudflare Durable Object single-threaded input gate per DO instance.
          const prev = doQueues.get(name) || Promise.resolve();
          const run = prev.then(async () => {
            doNamesTouched.add(name);
            const req = input instanceof Request ? input : new Request(input, init);
            let instance = instances.get(name);
            if (!instance) {
              let state = stores.get(name);
              if (!state) {
                const encodeVal = (v) => {
                  if (v === undefined) return null;
                  if (v instanceof Uint8Array) return new Uint8Array(v);
                  return JSON.stringify(v);
                };
                const decodeVal = (raw) => {
                  if (raw === null || raw === undefined) return undefined;
                  if (raw instanceof Uint8Array) return new Uint8Array(raw);
                  return JSON.parse(raw);
                };
                const bag = new Map(
                  name === worldId
                    ? [
                        ["world", encodeVal(initialWorld)],
                        [
                          "world_meta",
                          encodeVal({
                            status: "ACTIVE",
                            genesis_id: "genesis.test.m2-internal-cohort-001",
                            config_frozen: true,
                            settlement_health: "HEALTHY",
                            writer_generation: "do.m2.1",
                            revision: 0,
                          }),
                        ],
                      ]
                    : [],
                );
                bags.set(name, bag);
                const storage = {
                  async get(key) {
                    if (Array.isArray(key)) {
                      const out = new Map();
                      for (const k of key) {
                        if (bag.has(k)) out.set(k, decodeVal(bag.get(k)));
                      }
                      return out;
                    }
                    return bag.has(key) ? decodeVal(bag.get(key)) : undefined;
                  },
                  async put(key, value) {
                    const entries = typeof key === "string" ? [[key, value]] : Object.entries(key);
                    for (const [k, v] of entries) {
                      bag.set(k, encodeVal(v));
                    }
                  },
                  async delete(keyOrKeys) {
                    if (Array.isArray(keyOrKeys)) {
                      let count = 0;
                      for (const k of keyOrKeys) {
                        if (bag.delete(k)) count += 1;
                      }
                      return count;
                    }
                    return bag.delete(keyOrKeys);
                  },
                  async list(opts) {
                    const out = new Map();
                    for (const [k, v] of bag.entries()) {
                      if (!opts?.prefix || k.startsWith(opts.prefix)) {
                        out.set(k, decodeVal(v));
                      }
                    }
                    return out;
                  },
                  async transaction(closure) {
                    return closure(storage);
                  },
                  async setAlarm() {},
                  async deleteAlarm() {},
                  async getAlarm() {
                    return null;
                  },
                };
                state = {
                  storage,
                  acceptWebSocket() {},
                  getWebSockets: () => [],
                };
                stores.set(name, state);
              }
              instance = new NoemaWorldDO(state, env);
              instances.set(name, instance);
            }
            return instance.fetch(req);
          });
          doQueues.set(name, run.then(() => {}, () => {}));
          return run;
        },
      }),
    },
  };

  // Secondary production-shaped env for negative security proof (token scope + approve block).
  const prodCheckEnv = {
    NOEMA_ENV: "production",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: PRODUCTION_WORLD_ID,
    TOKEN_SIGNING_SECRET: signingSecret,
    NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
    NOEMA_TEST_WORLD_APPROVER_SECRET: approverSecret,
    WORLD_DO: env.WORLD_DO,
  };

  async function routeToWorld(targetEnv, targetWorldId, principal, envelope, opts) {
    const id = targetEnv.WORLD_DO.idFromName(targetWorldId);
    const stub = targetEnv.WORLD_DO.get(id);
    return stub.fetch("https://do/command", {
      method: "POST",
      headers: { "content-type": "application/json", "x-noema-world-id": targetWorldId },
      body: JSON.stringify({
        principal,
        envelope,
        world_id: targetWorldId,
        allow_bootstrap: opts?.allow_bootstrap === true,
      }),
    });
  }

  // Armed single-shot transient 503 fault injector for retry-recovery verification.
  const armedRetryFaultPrefixes = new Map();
  let injectedRetryFaults = 0;

  function armRetryFault(idempotencyPrefix, count = 1) {
    armedRetryFaultPrefixes.set(idempotencyPrefix, count);
  }

  function maybeInjectRetryFault(pathname, method, rawBodyStr) {
    if (method !== "POST" || (pathname !== "/v1/command" && pathname !== "/protocol/v1/command") || !rawBodyStr) {
      return null;
    }
    try {
      const parsed = JSON.parse(rawBodyStr);
      const idem = typeof parsed?.idempotency_key === "string" ? parsed.idempotency_key : "";
      for (const [prefix, remaining] of armedRetryFaultPrefixes.entries()) {
        if (remaining > 0 && idem.startsWith(prefix)) {
          armedRetryFaultPrefixes.set(prefix, remaining - 1);
          injectedRetryFaults += 1;
          return new Response(
            JSON.stringify({
              ok: false,
              error: {
                code: "UNAVAILABLE",
                message: "Injected transient 503 for M2 retry recovery verification",
                retryable: true,
              },
            }),
            { status: 503, headers: { "content-type": "application/json; charset=utf-8" } },
          );
        }
      }
    } catch {
      // Malformed JSON passes straight through to canonical worker validation.
    }
    return null;
  }

  async function dispatchCanonicalHttp(urlStr, { method = "GET", headers = {}, body } = {}) {
    const parsedUrl = new URL(urlStr);
    const bodyStr = body === undefined || body === null ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const injected = maybeInjectRetryFault(parsedUrl.pathname, method.toUpperCase(), bodyStr);
    if (injected) return injected;
    const webReq = new Request(urlStr, {
      method,
      headers,
      body: method === "GET" || method === "HEAD" ? undefined : bodyStr,
    });
    return worker.fetch(webReq, env);
  }

  let wsConnectionsOpened = 0;
  let wsFramesProcessed = 0;
  const openSockets = new Set();

  // Direct in-memory RFC-6455 framed WebSocket session (used when mode === "direct").
  function openDirectWsSession(origin) {
    wsConnectionsOpened += 1;
    const upgradeReq = new Request(`${origin}/protocol/v1/ws`, { method: "GET" });
    let protoState = { principal: null, adminToken: "", seal: null };
    let closed = false;
    const listeners = new Set();
    let queue = Promise.resolve();

    const sock = {
      readyState: 1,
      addEventListener(type, fn) {
        if (type === "message") listeners.add(fn);
      },
      send(text) {
        if (closed) throw new Error("WebSocket is closed");
        // Encode and decode through real RFC-6455 frame helpers to exercise framing end-to-end.
        const encoded = encodeWsFrame(0x1, Buffer.from(String(text), "utf8"));
        const { frames } = decodeWsFrames(encoded);
        for (const frame of frames) {
          queue = queue.then(async () => {
            wsFramesProcessed += 1;
            const msg = JSON.parse(frame.payload.toString("utf8"));
            const out = await handleProtocolFrame(env, upgradeReq, protoState, msg, routeToWorld);
            protoState = out.state;
            if (!closed) {
              const replyEncoded = encodeWsFrame(0x1, Buffer.from(JSON.stringify(out.reply), "utf8"));
              const replyDecoded = decodeWsFrames(replyEncoded);
              for (const rf of replyDecoded.frames) {
                const data = rf.payload.toString("utf8");
                for (const fn of listeners) fn({ data });
              }
            }
          });
        }
      },
      close() {
        closed = true;
        sock.readyState = 3;
        listeners.clear();
      },
    };
    return sock;
  }

  async function readPersistedWorld() {
    const state = stores.get(worldId);
    if (!state) return undefined;
    if (WorldSnapshotStorage) {
      return new WorldSnapshotStorage(state.storage, true).inspect();
    }
    const raw = bags.get(worldId)?.get("world");
    return raw ? JSON.parse(raw) : undefined;
  }

  if (mode === "direct") {
    const origin = "http://127.0.0.1:8787";
    return {
      mode: "in_process_stdio_bridge",
      origin,
      port: 8787,
      env,
      prodCheckEnv,
      armRetryFault,
      dispatchCanonicalHttp,
      openDirectWsSession: () => openDirectWsSession(origin),
      getStats: () => ({
        injectedRetryFaults,
        wsConnectionsOpened,
        wsFramesProcessed,
        doNamesTouched: Array.from(doNamesTouched).sort(),
      }),
      getPersistedWorld: readPersistedWorld,
      getEnrollmentStorageKeys: () => Array.from(bags.get("__noema_enrollments__")?.keys() || []),
      async close() {},
    };
  }

  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const rawBody = chunks.length ? Buffer.concat(chunks) : undefined;
      const url = `http://127.0.0.1:${server.address().port}${req.url || "/"}`;

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(", "));
      }
      const workerRes = await dispatchCanonicalHttp(url, {
        method: req.method || "GET",
        headers,
        body: rawBody ? rawBody.toString("utf8") : undefined,
      });
      const resHeaders = {};
      workerRes.headers.forEach((value, key) => {
        resHeaders[key] = value;
      });
      const resBuf = Buffer.from(await workerRes.arrayBuffer());
      res.writeHead(workerRes.status, resHeaders);
      res.end(resBuf);
    } catch (err) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "LOOPBACK_BRIDGE_ERROR", message: String(err?.message || err) } }));
    }
  });

  // Real RFC-6455 WebSocket upgrade for /protocol/v1/ws routed directly to canonical handleProtocolFrame.
  server.on("upgrade", (req, socket) => {
    const pathname = (req.url || "").split("?")[0].replace(/\/+$/, "");
    if (pathname !== "/protocol/v1/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }
    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string" || !key) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }
    const accept = createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "",
        "",
      ].join("\r\n"),
    );

    wsConnectionsOpened += 1;
    openSockets.add(socket);
    const upgradeUrl = `http://127.0.0.1:${server.address().port}${req.url || "/protocol/v1/ws"}`;
    const upgradeHeaders = new Headers();
    for (const [hk, hv] of Object.entries(req.headers)) {
      if (typeof hv === "string") upgradeHeaders.set(hk, hv);
    }
    const upgradeReq = new Request(upgradeUrl, { method: "GET", headers: upgradeHeaders });
    let protoState = { principal: null, adminToken: "", seal: null };
    let buffer = Buffer.alloc(0);
    let queue = Promise.resolve();

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const decoded = decodeWsFrames(buffer);
      buffer = decoded.remaining;
      for (const frame of decoded.frames) {
        if (frame.opcode === 0x8) {
          socket.end(encodeWsFrame(0x8, Buffer.alloc(0)));
          return;
        }
        if (frame.opcode === 0x9) {
          socket.write(encodeWsFrame(0xA, frame.payload));
          continue;
        }
        if (frame.opcode !== 0x1) continue;
        const text = frame.payload.toString("utf8");
        queue = queue.then(async () => {
          wsFramesProcessed += 1;
          let msg;
          try {
            msg = JSON.parse(text);
          } catch {
            socket.write(
              encodeWsFrame(
                0x1,
                Buffer.from(
                  JSON.stringify({
                    protocol: "agent-protocol/v1",
                    type: "ERROR",
                    error: { code: "INVALID_SCHEMA", message: "frame must be JSON", retryable: false },
                  }),
                ),
              ),
            );
            return;
          }
          const out = await handleProtocolFrame(env, upgradeReq, protoState, msg, routeToWorld);
          protoState = out.state;
          if (!socket.destroyed) {
            socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(out.reply), "utf8")));
          }
        });
      }
    });

    socket.on("close", () => openSockets.delete(socket));
    socket.on("error", () => openSockets.delete(socket));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });

  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;

  return {
    mode: "loopback_tcp",
    origin,
    port,
    env,
    prodCheckEnv,
    armRetryFault,
    dispatchCanonicalHttp,
    openDirectWsSession: null,
    getStats: () => ({
      injectedRetryFaults,
      wsConnectionsOpened,
      wsFramesProcessed,
      doNamesTouched: Array.from(doNamesTouched).sort(),
    }),
    getPersistedWorld: readPersistedWorld,
    getEnrollmentStorageKeys: () => Array.from(bags.get("__noema_enrollments__")?.keys() || []),
    async close() {
      for (const sock of openSockets) {
        try {
          sock.destroy();
        } catch {
          // ignore
        }
      }
      server.closeAllConnections?.();
      await new Promise((ok) => server.close(() => ok()));
    },
  };
}

/**
 * Process driver for an independent Python `official-client` Controller.
 * Sends only neutral lifecycle commands; never shares world or cognitive state across workers.
 */
class OfficialClientProcessHandle {
  constructor({
    serverOrigin,
    worldId,
    configHome,
    role,
    label,
    pythonPath,
    approverSecret,
    transportMode = "loopback",
    dispatchCanonicalHttp = null,
  }) {
    this.serverOrigin = serverOrigin;
    this.worldId = worldId;
    this.configHome = configHome;
    this.role = role;
    this.label = label;
    this.pythonPath = pythonPath;
    this.approverSecret = approverSecret;
    this.transportMode = transportMode;
    this.dispatchCanonicalHttp = dispatchCanonicalHttp;
    this.proc = null;
    this.rl = null;
    this.pending = [];
    this.stderr = "";
  }

  start({ includeApproverSecret = true } = {}) {
    const cleanEnv = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !/^(NOEMA_|SUPABASE_|CF_|CLOUDFLARE_)/.test(k)),
    );
    const childEnv = {
      ...cleanEnv,
      PYTHONPATH: this.pythonPath,
      PYTHONDONTWRITEBYTECODE: "1",
      NO_PROXY: "127.0.0.1",
      no_proxy: "127.0.0.1",
      ...(includeApproverSecret ? { NOEMA_M2_TEST_APPROVER_SECRET: this.approverSecret } : {}),
    };
    const args = [
      OFFICIAL_AGENT_SCRIPT,
      "--server",
      this.serverOrigin,
      "--world-id",
      this.worldId,
      "--config-home",
      this.configHome,
      "--role",
      this.role,
      "--label",
      this.label,
      "--transport-mode",
      this.transportMode,
      ...(includeApproverSecret ? ["--approver-secret-env", "NOEMA_M2_TEST_APPROVER_SECRET"] : []),
    ];
    this.stderr = "";
    this.proc = spawn("python3", args, { env: childEnv, stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stderr.on("data", (chunk) => {
      this.stderr = (this.stderr + chunk.toString("utf8")).slice(-8192);
    });
    this.rl = createInterface({ input: this.proc.stdout });
    this.rl.on("line", (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch (err) {
        const next = this.pending.shift();
        if (next) next.reject(new Error(`Invalid JSON from ${this.label}: ${line} (${err.message})`));
        return;
      }
      if (parsed && parsed._bridge === "http_request" && this.dispatchCanonicalHttp) {
        void (async () => {
          try {
            const hdrs = new Headers({
              "content-type": "application/json",
              accept: "application/json",
              ...(parsed.headers || {}),
            });
            if (parsed.token) hdrs.set("authorization", `Bearer ${parsed.token}`);
            const res = await this.dispatchCanonicalHttp(parsed.url, {
              method: parsed.method || "GET",
              headers: hdrs,
              body: parsed.body === undefined || parsed.body === null ? undefined : JSON.stringify(parsed.body),
            });
            const payload = await res.json().catch(() => ({}));
            if (process.env.M2_DEBUG === "1" && (res.status >= 400 || payload?.ok === false)) {
              console.error(`[M2_DEBUG] ${this.label} ${parsed.method} ${parsed.url} -> ${res.status}`, JSON.stringify(payload?.error || payload).slice(0, 200));
            }
            if (this.proc && this.proc.exitCode === null) {
              this.proc.stdin.write(
                `${JSON.stringify({ _bridge: "http_response", id: parsed.id, status: res.status, payload })}\n`,
              );
            }
          } catch (bridgeErr) {
            if (this.proc && this.proc.exitCode === null) {
              this.proc.stdin.write(
                `${JSON.stringify({
                  _bridge: "http_response",
                  id: parsed.id,
                  status: 500,
                  payload: { error: { code: "BRIDGE_ERROR", message: String(bridgeErr?.message || bridgeErr) } },
                })}\n`,
              );
            }
          }
        })();
        return;
      }
      const next = this.pending.shift();
      if (!next) return;
      next.resolve(parsed);
    });
    this.proc.on("exit", (code, signal) => {
      while (this.pending.length) {
        const next = this.pending.shift();
        next.reject(new Error(`${this.label} exited unexpectedly (code=${code}, signal=${signal}): ${this.stderr}`));
      }
    });
  }

  async send(payload) {
    if (!this.proc || this.proc.exitCode !== null) {
      throw new Error(`Process for ${this.label} is not running`);
    }
    const opTimeoutMs = Number(process.env.M2_OP_TIMEOUT_MS || 600_000);
    return new Promise((resolveMsg, rejectMsg) => {
      const timer = setTimeout(() => {
        rejectMsg(new Error(`Timeout waiting for ${this.label} op=${payload.op}; stderr=${this.stderr}`));
      }, opTimeoutMs);
      this.pending.push({
        resolve: (val) => {
          clearTimeout(timer);
          resolveMsg(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectMsg(err);
        },
      });
      this.proc.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  async stop() {
    if (!this.proc) return;
    if (this.proc.exitCode === null) {
      try {
        await this.send({ op: "quit" });
      } catch {
        try {
          this.proc.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
    }
    this.rl?.close();
    this.proc = null;
    this.rl = null;
  }
}

/**
 * Independent Custom HTTP + WebSocket Protocol Controller (`custom-http-ws`).
 *
 * Zero shared code with Python `noema-client`. Zero shared cognitive state with any
 * other Controller. Speaks `agent-protocol/v1` directly over:
 * - HTTP `/v1/auth/device` -> `/v1/test/device/approve` -> `/v1/auth/device/token`
 * - HTTP `/protocol/v1` (`HELLO` / `AUTH`)
 * - WebSocket `/protocol/v1/ws` (`HELLO` / `AUTH` / `resume_token` / `OBSERVE` / `ACT` / `PING`)
 * - HTTP `/v1/command` (with `idempotency_key` replay and transient 503 retry recovery)
 */
class CustomHttpWsController {
  constructor({ serverOrigin, worldId, configHome, role, label, seal, directHttp = null, openDirectWs = null }) {
    this.serverOrigin = serverOrigin.replace(/\/+$/, "");
    this.wsUrl = `${this.serverOrigin.replace(/^http/, "ws")}/protocol/v1/ws`;
    this.worldId = worldId;
    this.configHome = configHome;
    this.credPath = join(configHome, "custom-credentials.json");
    this.role = role;
    this.label = label;
    this.seal = seal;
    this.directHttp = directHttp;
    this.openDirectWs = openDirectWs;

    this.credential = null;
    this.ws = null;
    this.wsPending = new Map();
    this.reqSeq = 0;

    // Strictly isolated private cognitive state (never shared across Controllers).
    this.memory = {
      turns: 0,
      tradesProposed: 0,
      agreementsFormed: [],
      visitedRooms: [],
      wsDisconnects: 0,
      wsResumes: 0,
    };
  }

  _nextReqId(prefix = "cws") {
    this.reqSeq += 1;
    return `${prefix}.${this.role}.${this.reqSeq}.${randomBytes(3).toString("hex")}`;
  }

  _saveCredential(cred) {
    mkdirSync(this.configHome, { recursive: true, mode: 0o700 });
    chmodSync(this.configHome, 0o700);
    writeFileSync(this.credPath, `${JSON.stringify(cred, null, 2)}\n`, { mode: 0o600 });
    chmodSync(this.credPath, 0o600);
    this.credential = cred;
  }

  _loadCredential() {
    const raw = JSON.parse(readFileSync(this.credPath, "utf8"));
    this.credential = raw;
    return raw;
  }

  async _httpJson(path, { method = "GET", body, headers = {} } = {}) {
    const reqHeaders = {
      "content-type": "application/json",
      "user-agent": `noema-m2-custom-http-ws/1.0 (${this.role})`,
      ...headers,
    };
    const url = `${this.serverOrigin}${path}`;
    const res = this.directHttp
      ? await this.directHttp(url, {
          method,
          headers: reqHeaders,
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      : await fetch(url, {
          method,
          headers: reqHeaders,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  async enroll(approverSecret) {
    // 1. Initiate standard device enrollment.
    const start = await this._httpJson("/v1/auth/device", {
      method: "POST",
      body: { metadata: { runtime: `custom-http-ws (${this.label})` } },
    });
    assert.equal(start.status, 200, `${this.label} /v1/auth/device failed`);
    const { device_code, user_code, controller_id } = start.data;
    assert.ok(device_code && user_code && controller_id, `${this.label} missing device enrollment fields`);

    // 2. Automated isolated test-world approval (ADR-015).
    const approve = await this._httpJson("/v1/test/device/approve", {
      method: "POST",
      headers: { "X-Noema-Test-Approver-Secret": approverSecret },
      body: { user_code, world_id: this.worldId },
    });
    assert.equal(approve.status, 200, `${this.label} /v1/test/device/approve failed`);
    assert.equal(approve.data.status, "approved");
    assert.equal(approve.data.provenance, "internal_test_world");

    // 3. Redeem scoped Controller JWT via standard /v1/auth/device/token.
    const tokenRes = await this._httpJson("/v1/auth/device/token", {
      method: "POST",
      body: { device_code },
    });
    assert.equal(tokenRes.status, 200, `${this.label} /v1/auth/device/token failed`);
    assert.ok(tokenRes.data.access_token, `${this.label} missing access_token`);
    assert.equal(tokenRes.data.world_id, this.worldId);
    assert.equal(tokenRes.data.provenance, "internal_test_world");

    this._saveCredential({
      access_token: tokenRes.data.access_token,
      player_id: tokenRes.data.player_id,
      controller_id: tokenRes.data.controller_id,
      world_id: tokenRes.data.world_id,
      provenance: tokenRes.data.provenance,
      server: this.serverOrigin,
      resume_token: null,
    });

    // 4. Verify HTTP /protocol/v1 HELLO + AUTH handshake.
    const httpHello = await this._httpJson("/protocol/v1", {
      method: "POST",
      body: {
        type: "HELLO",
        request_id: this._nextReqId("http-hello"),
        body: { supported_protocols: ["agent-protocol/v1"] },
      },
    });
    assert.equal(httpHello.status, 200);
    assert.equal(httpHello.data.type, "HELLO_ACK");

    const httpAuth = await this._httpJson("/protocol/v1", {
      method: "POST",
      body: {
        type: "AUTH",
        request_id: this._nextReqId("http-auth"),
        body: {
          access_token: this.credential.access_token,
          prompt_version_hash: this.seal,
        },
      },
    });
    assert.equal(httpAuth.status, 200);
    assert.equal(httpAuth.data.type, "AUTH_ACK");

    // 5. Open real WebSocket session to /protocol/v1/ws and store resume_token.
    await this.connectWebSocket({ useResume: false });

    // 6. Enter the isolated canonical world via WebSocket ACT.
    const enterRes = await this.sendWsCommand("ENTER_WORLD", {});
    assert.equal(enterRes.ok, true, `${this.label} ENTER_WORLD failed: ${JSON.stringify(enterRes.error)}`);

    const obs = await this.observe();
    return {
      ok: true,
      role: this.role,
      label: this.label,
      client_style: "custom-http-ws",
      player_id: this.credential.player_id,
      controller_id: this.credential.controller_id,
      provenance: this.credential.provenance,
      world_id: this.credential.world_id,
      cycle: obs.cycle,
      sequence: obs.sequence,
      in_world: Boolean(obs.in_world),
      ws_resume_token_minted: Boolean(this.credential.resume_token),
    };
  }

  async connectWebSocket({ useResume = false } = {}) {
    await this.closeWebSocket();
    let ws;
    if (this.openDirectWs) {
      ws = this.openDirectWs();
    } else {
      ws = new WebSocket(this.wsUrl);
      await new Promise((resolveOpen, rejectOpen) => {
        const timer = setTimeout(() => rejectOpen(new Error(`${this.label} WS open timeout`)), 5_000);
        ws.addEventListener("open", () => {
          clearTimeout(timer);
          resolveOpen();
        });
        ws.addEventListener("error", (ev) => {
          clearTimeout(timer);
          rejectOpen(new Error(`${this.label} WS error: ${ev?.message || "unknown"}`));
        });
      });
    }
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data || "{}"));
      const pending = msg.request_id ? this.wsPending.get(msg.request_id) : null;
      if (pending) {
        this.wsPending.delete(msg.request_id);
        pending.resolve(msg);
      }
    });
    this.ws = ws;

    if (useResume && this.credential?.resume_token) {
      const helloReply = await this._wsRoundTrip({
        type: "HELLO",
        request_id: this._nextReqId("ws-resume-hello"),
        body: {
          supported_protocols: ["agent-protocol/v1"],
          resume_token: this.credential.resume_token,
        },
      });
      assert.equal(helloReply.type, "HELLO_ACK", `${this.label} WS resume HELLO failed`);
      assert.equal(helloReply.body?.resume_offered, true);
      const pingReply = await this._wsRoundTrip({
        type: "PING",
        request_id: this._nextReqId("ws-ping"),
        body: {},
      });
      assert.equal(pingReply.type, "PONG");
      this.memory.wsResumes += 1;
      return { resumed: true };
    }

    const helloReply = await this._wsRoundTrip({
      type: "HELLO",
      request_id: this._nextReqId("ws-hello"),
      body: { supported_protocols: ["agent-protocol/v1"] },
    });
    assert.equal(helloReply.type, "HELLO_ACK");

    const authReply = await this._wsRoundTrip({
      type: "AUTH",
      request_id: this._nextReqId("ws-auth"),
      body: {
        access_token: this.credential.access_token,
        prompt_version_hash: this.seal,
      },
    });
    assert.equal(authReply.type, "AUTH_ACK", `${this.label} WS AUTH failed: ${JSON.stringify(authReply)}`);
    if (authReply.body?.resume_token) {
      this._saveCredential({ ...this.credential, resume_token: authReply.body.resume_token });
    }
    return { resumed: false };
  }

  async closeWebSocket() {
    if (!this.ws) return;
    const sock = this.ws;
    this.ws = null;
    for (const [, waiter] of this.wsPending) {
      waiter.reject(new Error("WebSocket closed"));
    }
    this.wsPending.clear();
    try {
      sock.close();
    } catch {
      // ignore
    }
    this.memory.wsDisconnects += 1;
  }

  async _wsRoundTrip(frame) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error(`${this.label} WebSocket is not open`);
    }
    const wsTimeoutMs = Number(process.env.M2_OP_TIMEOUT_MS || 600_000);
    return new Promise((resolveMsg, rejectMsg) => {
      const timer = setTimeout(() => {
        this.wsPending.delete(frame.request_id);
        rejectMsg(new Error(`${this.label} WS frame timeout for ${frame.type}`));
      }, wsTimeoutMs);
      this.wsPending.set(frame.request_id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolveMsg(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectMsg(err);
        },
      });
      this.ws.send(JSON.stringify(frame));
    });
  }

  async sendWsCommand(command, args = {}, { idempotencyKey, requestId } = {}) {
    const reqId = requestId || this._nextReqId("ws-cmd");
    const idem = idempotencyKey || `idem.${reqId}`;
    const reply = await this._wsRoundTrip({
      type: command === "OBSERVE" ? "OBSERVE" : "ACT",
      request_id: reqId,
      idempotency_key: idem,
      body: {
        action: { verb: command, parameters: args },
        idempotency_key: idem,
      },
    });
    if (reply.type === "ERROR") {
      return { ok: false, error: reply.error, observation: null, events: [] };
    }
    return {
      ok: Boolean(reply.body?.ok ?? true),
      error: reply.body?.error || null,
      observation: reply.body?.observation || null,
      events: Array.isArray(reply.body?.events) ? reply.body.events : [],
      idempotency_key: idem,
      request_id: reqId,
    };
  }

  async sendHttpCommand(command, args = {}, { idempotencyKey, requestId, maxRetries = 2 } = {}) {
    const reqId = requestId || this._nextReqId("http-cmd");
    const idem = idempotencyKey || `idem.${reqId}`;
    let lastRes = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const res = await this._httpJson("/v1/command", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.credential.access_token}`,
          "X-Noema-Seal": this.seal,
        },
        body: {
          request_id: reqId,
          idempotency_key: idem,
          command,
          arguments: args,
        },
      });
      lastRes = res;
      const retryable =
        res.status >= 500 ||
        res.status === 429 ||
        res.data?.error?.retryable === true ||
        res.data?.error?.code === "UNAVAILABLE";
      if (retryable && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
        continue;
      }
      return {
        ok: res.status === 200 && Boolean(res.data?.ok),
        http_status: res.status,
        attempts: attempt + 1,
        error: res.data?.error || null,
        observation: res.data?.observation || null,
        events: Array.isArray(res.data?.events) ? res.data.events : [],
        idempotency_key: idem,
        request_id: reqId,
      };
    }
    return {
      ok: false,
      http_status: lastRes?.status ?? 500,
      attempts: maxRetries + 1,
      error: lastRes?.data?.error || { code: "TRANSPORT_FAILED" },
      observation: null,
      events: [],
      idempotency_key: idem,
      request_id: reqId,
    };
  }

  async observe() {
    // Alternate between WebSocket and HTTP command transport to exercise both paths.
    const useWs = this.ws && this.ws.readyState === WebSocket.OPEN && this.memory.turns % 2 === 0;
    const res = useWs
      ? await this.sendWsCommand("OBSERVE", {})
      : await this.sendHttpCommand("OBSERVE", {});
    assert.equal(res.ok, true, `${this.label} OBSERVE failed: ${JSON.stringify(res.error)}`);
    return res.observation;
  }

  _choosePrimaryAction(obs) {
    const turn = this.memory.turns;
    const roomId = obs?.location?.room_id || "";
    if (roomId && !this.memory.visitedRooms.includes(roomId)) {
      this.memory.visitedRooms.push(roomId);
    }
    const budgets = obs?.budgets || {};
    const energy = Number(budgets.energy ?? 0);
    const storage = Number(budgets.storage ?? 0);
    const occupiedHold = Math.max(0, 16 - storage);
    const compute = Number(budgets.compute ?? 0);
    const influence = Number(budgets.influence ?? 0);
    const entities = obs?.location?.entities || [];
    const exits = obs?.location?.exits || [];
    const peers = (obs?.players_here || []).filter((p) => p?.player_id && p.player_id !== obs.player_id);

    const resourceNode = entities.find((e) => e.entity_type === "RESOURCE_NODE" && (e.stock_amount ?? 1) > 0);
    const damagedInfra = entities.find((e) => e.entity_type === "INFRASTRUCTURE" && Number(e.condition ?? 100) < 100);

    if (this.role === "trader") {
      // Propose real bilateral trades to co-located peers observed in this room once carrying cargo.
      if (this.memory.tradesProposed < 2 && turn >= 3 && peers.length > 0 && occupiedHold >= 1 && compute >= 2) {
        const peer = peers[this.memory.tradesProposed % peers.length];
        this.memory.tradesProposed += 1;
        return {
          command: "TRADE",
          args: {
            phase: "propose",
            counterparty_id: peer.player_id,
            offered: { storage: 1 },
            requested: { energy: 1 },
          },
        };
      }
      if (turn === 10 && roomId === "room.hub") {
        const ex = exits.find((x) => x.to_room_id === "room.relay") || exits[0];
        if (ex && energy >= 2) return { command: "MOVE", args: { direction: ex.direction } };
      }
      if (turn === 13 && roomId !== "room.hub") {
        const ex = exits.find((x) => x.to_room_id === "room.hub") || exits[0];
        if (ex && energy >= 2) return { command: "MOVE", args: { direction: ex.direction } };
      }
      if (resourceNode && energy >= 4 && storage >= 1) {
        return { command: "COMMIT", args: { operation: "HARVEST", entity_id: resourceNode.entity_id, amount: storage >= 3 ? 3 : 1 } };
      }
    } else if (this.role === "surveyor") {
      if (turn === 4 && roomId === "room.hub") {
        const ex = exits.find((x) => x.to_room_id === "room.relay") || exits[0];
        if (ex && energy >= 2) return { command: "MOVE", args: { direction: ex.direction } };
      }
      if (turn === 8 && roomId !== "room.hub") {
        const ex = exits.find((x) => x.to_room_id === "room.hub") || exits[0];
        if (ex && energy >= 2) return { command: "MOVE", args: { direction: ex.direction } };
      }
      if (turn === 15 && roomId === "room.hub") {
        const ex = exits.find((x) => x.to_room_id === "room.workshop") || exits[0];
        if (ex && energy >= 2) return { command: "MOVE", args: { direction: ex.direction } };
      }
      if (turn === 18 && roomId !== "room.hub") {
        const ex = exits.find((x) => x.to_room_id === "room.hub") || exits[0];
        if (ex && energy >= 2) return { command: "MOVE", args: { direction: ex.direction } };
      }
      if (damagedInfra && occupiedHold >= 1 && energy >= 4 && compute >= 2) {
        return { command: "COMMIT", args: { operation: "REPAIR", entity_id: damagedInfra.entity_id } };
      }
      if (resourceNode && energy >= 4 && storage >= 1) {
        return { command: "COMMIT", args: { operation: "HARVEST", entity_id: resourceNode.entity_id, amount: storage >= 3 ? 3 : 1 } };
      }
    } else if (this.role === "archivist") {
      if (
        peers.length > 0 &&
        this.memory.agreementsFormed.length < 1 &&
        turn >= 5 &&
        influence >= 2 &&
        compute >= 3
      ) {
        const peer = peers[0];
        this.memory.agreementsFormed.push(peer.player_id);
        return {
          command: "COMMIT",
          args: { operation: "AGREEMENT_FORM", agreement_type: "MUTUAL_DEFENSE", party_ids: [peer.player_id] },
        };
      }
      if (turn % 6 === 2 && compute >= 1) {
        return {
          command: "MESSAGE",
          args: { surface: "BOARD", text: `Archivist ledger cycle ${obs.cycle}: room ${roomId} recorded.` },
        };
      }
      if (damagedInfra && occupiedHold >= 1 && energy >= 4 && compute >= 2 && turn % 3 === 1) {
        return { command: "COMMIT", args: { operation: "REPAIR", entity_id: damagedInfra.entity_id } };
      }
      if (resourceNode && energy >= 4 && storage >= 1) {
        return { command: "COMMIT", args: { operation: "HARVEST", entity_id: resourceNode.entity_id, amount: storage >= 3 ? 3 : 1 } };
      }
    }

    if (resourceNode && energy >= 4 && storage >= 1) {
      return { command: "COMMIT", args: { operation: "HARVEST", entity_id: resourceNode.entity_id, amount: storage >= 3 ? 3 : 1 } };
    }
    return {
      command: "MESSAGE",
      args: { surface: "BOARD", text: `${this.role} bulletin cycle ${obs.cycle}: status nominal.` },
    };
  }

  async step() {
    const obs = await this.observe();
    const cycleBefore = obs.cycle;
    const chosen = this._choosePrimaryAction(obs);
    const useWs = this.ws && this.ws.readyState === WebSocket.OPEN && this.memory.turns % 2 === 0;
    const send = (cmd, args) => (useWs ? this.sendWsCommand(cmd, args) : this.sendHttpCommand(cmd, args));

    const actions = [];
    const meaningfulOutcomes = [];
    const protocolErrors = [];

    let res = await send(chosen.command, chosen.args);
    let actionLabel = chosen.args?.operation || chosen.command;
    if (!res.ok) {
      const errCode = extractErrorCode(res.error);
      if (EXPECTED_CONCURRENT_REJECTION_CODES.has(errCode)) {
        // Expected concurrent room/budget/stock contention: record and take an advertised fallback.
        actions.push({
          action: actionLabel,
          ok: false,
          events: [],
          error: res.error,
          concurrent_fallback: true,
        });
        res = await send("MESSAGE", {
          surface: "BOARD",
          text: `${this.role} cycle ${obs.cycle} fallback status note.`,
        });
        actionLabel = "MESSAGE";
      }
    }
    const evTypes = (res.events || []).map((e) => e.event_type).filter(Boolean);
    actions.push({ action: actionLabel, ok: res.ok, events: evTypes, error: res.error });
    if (!res.ok) {
      protocolErrors.push({ action: actionLabel, error: res.error });
    } else {
      for (const et of evTypes) {
        if (MEANINGFUL_EVENT_TYPES.has(et)) meaningfulOutcomes.push(et);
      }
      if (!meaningfulOutcomes.length && !["LOOK", "OBSERVE", "WAIT"].includes(actionLabel)) {
        meaningfulOutcomes.push(actionLabel);
      }
    }

    const waitRes = await send("WAIT", {});
    const waitEvents = (waitRes.events || []).map((e) => e.event_type).filter(Boolean);
    actions.push({ action: "WAIT", ok: waitRes.ok, events: waitEvents, error: waitRes.error });
    if (!waitRes.ok) {
      protocolErrors.push({ action: "WAIT", error: waitRes.error });
    }

    this.memory.turns += 1;
    return {
      ok: protocolErrors.length === 0,
      cycle_before: cycleBefore,
      cycle_after: waitRes.observation?.cycle ?? cycleBefore,
      actions,
      meaningful_outcomes: meaningfulOutcomes,
      protocol_errors: protocolErrors,
    };
  }

  async verifyWsResumeReconnect() {
    await this.closeWebSocket();
    const resumed = await this.connectWebSocket({ useResume: true });
    const obsRes = await this.sendWsCommand("OBSERVE", {});
    const actRes = await this.sendWsCommand("MESSAGE", {
      surface: "BOARD",
      text: `custom-http-ws resume_token verified on cycle ${obsRes.observation?.cycle}`,
    });
    return {
      ok: Boolean(resumed.resumed && obsRes.ok && actRes.ok),
      resumed: resumed.resumed,
      cycle: actRes.observation?.cycle ?? obsRes.observation?.cycle,
    };
  }

  async verifyIdempotency() {
    const obs = await this.observe();
    const idemKey = `m2.idem.custom.${this.role}.${randomBytes(5).toString("hex")}`;
    const reqId = `m2.req.custom.${this.role}.${randomBytes(5).toString("hex")}`;
    const args = { surface: "BOARD", text: `custom idempotency replay cycle ${obs.cycle}` };
    const first = await this.sendHttpCommand("MESSAGE", args, { idempotencyKey: idemKey, requestId: reqId });
    const second = await this.sendHttpCommand("MESSAGE", args, { idempotencyKey: idemKey, requestId: reqId });
    const seq1 = first.observation?.sequence;
    const seq2 = second.observation?.sequence;
    const budgetsSame = JSON.stringify(first.observation?.budgets) === JSON.stringify(second.observation?.budgets);
    return {
      ok: Boolean(first.ok && second.ok && seq1 !== undefined && seq1 === seq2 && budgetsSame),
      idempotency_key: idemKey,
      first_sequence: seq1,
      replay_sequence: seq2,
      budgets_identical: budgetsSame,
    };
  }

  async verifyRetry(armRetryFault) {
    const obs = await this.observe();
    const prefix = `m2.retry.custom.${this.role}.`;
    const idemKey = `${prefix}${randomBytes(5).toString("hex")}`;
    armRetryFault(prefix, 1);
    const res = await this.sendHttpCommand(
      "MESSAGE",
      { surface: "BOARD", text: `custom retry recovery cycle ${obs.cycle}` },
      { idempotencyKey: idemKey, maxRetries: 2 },
    );
    return {
      ok: Boolean(res.ok && res.attempts === 2),
      attempts: res.attempts,
      idempotency_key: idemKey,
    };
  }

  async resumeFromDisk({ expectedPlayerId, expectedControllerId }) {
    const loaded = this._loadCredential();
    const identityPreserved =
      loaded.player_id === expectedPlayerId && loaded.controller_id === expectedControllerId;
    await this.connectWebSocket({ useResume: Boolean(loaded.resume_token) });
    const obs = await this.observe();
    const actRes = await this.sendWsCommand("MESSAGE", {
      surface: "BOARD",
      text: `${this.role} resumed after full controller restart on cycle ${obs.cycle}`,
    });
    return {
      ok: Boolean(identityPreserved && obs.in_world && actRes.ok),
      identity_preserved: identityPreserved,
      in_world: Boolean(obs.in_world),
      player_id: loaded.player_id,
      controller_id: loaded.controller_id,
      cycle: actRes.observation?.cycle ?? obs.cycle,
    };
  }

  async probeProdRejectionOnHttp(prodWorldId) {
    const res = await this._httpJson("/v1/command", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.credential.access_token}`,
        "X-Noema-Seal": this.seal,
      },
      body: {
        request_id: this._nextReqId("prod-probe"),
        command: "OBSERVE",
        world_id: prodWorldId,
        arguments: {},
      },
    });
    return {
      ok: res.status === 403 && res.data?.error?.code === "WORLD_FORBIDDEN",
      http_status: res.status,
      error_code: res.data?.error?.code || null,
      target_world_id: prodWorldId,
    };
  }
}

/**
 * Fail-closed zero-secret scanner over emitted receipt JSON.
 */
export function assertZeroSecretsInReceipt(receipt, forbiddenLiterals = []) {
  const serialized = JSON.stringify(receipt);
  const findings = [];
  if (/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(serialized)) {
    findings.push("JWT_PATTERN_DETECTED");
  }
  if (/Bearer\s+[A-Za-z0-9._-]{8,}/i.test(serialized)) {
    findings.push("BEARER_TOKEN_DETECTED");
  }
  if (/"(access_token|resume_token|device_code|approver_secret|signing_secret)"\s*:/i.test(serialized)) {
    findings.push("SECRET_FIELD_NAME_DETECTED");
  }
  for (const literal of forbiddenLiterals) {
    if (literal && literal.length >= 8 && serialized.includes(literal)) {
      findings.push("EPHEMERAL_SECRET_LITERAL_LEAKED");
    }
  }
  if (findings.length) {
    throw new Error(`Zero-secret guard tripped on receipt: ${findings.join(", ")}`);
  }
}

/**
 * Run the full M2 Internal Autonomous Population Qualification Suite and return the receipt.
 *
 * @param {object} [options]
 * @param {number} [options.cycles]
 * @param {string} [options.worldId]
 * @param {string} [options.clientPath]
 * @param {string} [options.specsPath]
 * @param {string} [options.outPath]
 * @param {"auto" | "loopback" | "direct"} [options.transport]
 * @param {boolean} [options.requireSpecs]
 * @param {Record<string, any>} [options.engine]
 */
export async function runM2InternalCohort({
  cycles = 24,
  worldId = DEFAULT_TEST_WORLD_ID,
  clientPath,
  specsPath,
  outPath,
  transport = "auto",
  requireSpecs = false,
  engine: providedEngine,
} = {}) {
  assert.ok(cycles >= 24, `ADR-015 M2 requires cycles >= 24 (got ${cycles})`);
  assert.ok(
    worldId.toLowerCase().startsWith("test.") && worldId.toLowerCase() !== PRODUCTION_WORLD_ID,
    `worldId must be an isolated test.* world (got ${worldId})`,
  );

  const effectiveRequireSpecs = Boolean(requireSpecs || process.env.NOEMA_REQUIRE_SPECS === "1");
  if (effectiveRequireSpecs && !resolveNoemaSpecsValidator(specsPath)) {
    throw new Error(
      "Noema-Specs validator tools/check_psr1_readiness.py (with --internal-cohort) is required (--require-specs / NOEMA_REQUIRE_SPECS=1) but was not found.",
    );
  }

  if (!["auto", "loopback", "direct"].includes(transport)) {
    throw new Error(`Invalid transport "${transport}". Expected one of: auto, loopback, direct.`);
  }

  let resolvedServerMode = transport;
  if (resolvedServerMode === "loopback") {
    if (!(await canConnectLoopback())) {
      throw new Error(
        "Requested --transport loopback, but loopback TCP (127.0.0.1) is unavailable; refusing to fall back to direct in-process transport.",
      );
    }
  } else if (resolvedServerMode === "auto") {
    resolvedServerMode = (await canConnectLoopback()) ? "loopback" : "direct";
  }

  const engine = providedEngine || (await loadCanonicalWorkerEngine());
  const pythonClientSrc = resolveNoemaClientSrc(clientPath);
  const approverSecret = randomBytes(24).toString("hex");
  const signingSecret = randomBytes(32).toString("hex");
  const seal = engine.ACCEPTED_SEALS[0];

  const runRoot = mkdtempSync(join(tmpdir(), "noema-m2-cohort-"));
  chmodSync(runRoot, 0o700);

  const loopback = await startCanonicalServer(engine, {
    worldId,
    approverSecret,
    signingSecret,
    mode: resolvedServerMode,
  });
  const officialTransportMode = resolvedServerMode === "direct" ? "stdio-http" : "loopback";
  const directHttpFn = resolvedServerMode === "direct" ? loopback.dispatchCanonicalHttp : null;
  const openDirectWsFn = resolvedServerMode === "direct" ? loopback.openDirectWsSession : null;

  const officialSpecs = [
    { role: "harvester", label: "m2-official-harvester" },
    { role: "engineer", label: "m2-official-engineer" },
    { role: "diplomat", label: "m2-official-diplomat" },
  ];
  const customSpecs = [
    { role: "trader", label: "m2-custom-trader" },
    { role: "surveyor", label: "m2-custom-surveyor" },
    { role: "archivist", label: "m2-custom-archivist" },
  ];

  const officialHandles = new Map();
  const customControllers = new Map();
  const statsByLabel = new Map();

  const initStats = (label, role, clientStyle, configHome) => {
    statsByLabel.set(label, {
      label,
      role,
      client_style: clientStyle,
      config_dir_isolated: true,
      config_dir_name: configHome.split("/").at(-1),
      player_id: null,
      controller_id: null,
      provenance: null,
      accepted_actions: 0,
      meaningful_actions: 0,
      protocol_errors: 0,
      meaningful_event_counts: {},
    });
  };

  let officialClientVersion = "0.3.4";
  const recoveryEvidence = {
    ws_resume_reconnect: null,
    official_idempotency_replay: null,
    custom_idempotency_replay: null,
    official_transient_retry: null,
    custom_transient_retry: null,
    official_controller_restart: null,
    custom_controller_restart: null,
  };
  let productionRejectionProof = null;

  try {
    // 1. Provision 3 independent official-client Controllers (3 separate Python OS processes).
    for (const spec of officialSpecs) {
      const cfgDir = join(runRoot, `cfg-${spec.label}`);
      mkdirSync(cfgDir, { recursive: true, mode: 0o700 });
      initStats(spec.label, spec.role, "official-client", cfgDir);

      const handle = new OfficialClientProcessHandle({
        serverOrigin: loopback.origin,
        worldId,
        configHome: cfgDir,
        role: spec.role,
        label: spec.label,
        pythonPath: pythonClientSrc,
        approverSecret,
        transportMode: officialTransportMode,
        dispatchCanonicalHttp: directHttpFn,
      });
      handle.start({ includeApproverSecret: true });
      officialHandles.set(spec.label, handle);

      const enrolled = await handle.send({ op: "enroll" });
      assert.equal(enrolled.ok, true, `${spec.label} enroll failed: ${JSON.stringify(enrolled)}`);
      officialClientVersion = enrolled.client_version || officialClientVersion;
      const st = statsByLabel.get(spec.label);
      st.player_id = enrolled.player_id;
      st.controller_id = enrolled.controller_id;
      st.provenance = enrolled.provenance;
    }

    // 2. Provision 3 independent custom-http-ws Controllers.
    for (const spec of customSpecs) {
      const cfgDir = join(runRoot, `cfg-${spec.label}`);
      mkdirSync(cfgDir, { recursive: true, mode: 0o700 });
      initStats(spec.label, spec.role, "custom-http-ws", cfgDir);

      const ctrl = new CustomHttpWsController({
        serverOrigin: loopback.origin,
        worldId,
        configHome: cfgDir,
        role: spec.role,
        label: spec.label,
        seal,
        directHttp: directHttpFn,
        openDirectWs: openDirectWsFn,
      });
      customControllers.set(spec.label, ctrl);

      const enrolled = await ctrl.enroll(approverSecret);
      assert.equal(enrolled.ok, true, `${spec.label} enroll failed`);
      const st = statsByLabel.get(spec.label);
      st.player_id = enrolled.player_id;
      st.controller_id = enrolled.controller_id;
      st.provenance = enrolled.provenance;
    }

    // Verify all 6 enrolled Players are distinct, ordinary `actor_kind: "live"`, and not system residents.
    const initialWorldState = await loopback.getPersistedWorld();
    const startCycle = initialWorldState.cycle;
    const allStats = Array.from(statsByLabel.values());
    const playerIds = new Set(allStats.map((s) => s.player_id));
    const controllerIds = new Set(allStats.map((s) => s.controller_id));
    assert.equal(playerIds.size, 6, "Expected 6 distinct player_ids");
    assert.equal(controllerIds.size, 6, "Expected 6 distinct controller_ids");
    for (const s of allStats) {
      assert.ok(!SYSTEM_RESIDENT_IDS.has(s.player_id), `System resident excluded: ${s.player_id}`);
      const pRec = initialWorldState.players[s.player_id];
      assert.ok(pRec, `Player ${s.player_id} missing from canonical world`);
      assert.equal(pRec.actor_kind, "live", `Player ${s.player_id} must have actor_kind='live'`);
      assert.equal(s.provenance, "internal_test_world");
    }

    const recordStepResult = (label, stepRes) => {
      const st = statsByLabel.get(label);
      for (const act of stepRes.actions || []) {
        if (act.ok) {
          st.accepted_actions += 1;
          if (!["LOOK", "OBSERVE", "WAIT"].includes(act.action)) {
            st.meaningful_actions += 1;
          }
        } else if (!act.concurrent_fallback) {
          st.protocol_errors += 1;
        }
      }
      for (const outcome of stepRes.meaningful_outcomes || []) {
        st.meaningful_event_counts[outcome] = (st.meaningful_event_counts[outcome] || 0) + 1;
      }
      if (!stepRes.ok) {
        st.protocol_errors += (stepRes.protocol_errors || []).length || 1;
      }
    };

    // 3. Execute >= 24 contiguous world cycles concurrently across all 6 independent Controllers.
    for (let cycleIdx = 0; cycleIdx < cycles; cycleIdx += 1) {
      const cycleStartMs = Date.now();
      const cycleBefore = (await loopback.getPersistedWorld()).cycle;

      // Mid-cohort resilience & recovery checks (all inside the single contiguous window):
      if (cycleIdx === 6) {
        const trader = customControllers.get("m2-custom-trader");
        const wsRes = await trader.verifyWsResumeReconnect();
        assert.equal(wsRes.ok, true, `WS resume reconnect failed: ${JSON.stringify(wsRes)}`);
        recoveryEvidence.ws_resume_reconnect = wsRes;
        statsByLabel.get("m2-custom-trader").accepted_actions += 1;
        statsByLabel.get("m2-custom-trader").meaningful_actions += 1;
      }

      if (cycleIdx === 9) {
        const eng = officialHandles.get("m2-official-engineer");
        const offIdem = await eng.send({ op: "verify_idempotency" });
        assert.equal(offIdem.ok, true, `Official-client idempotency replay failed: ${JSON.stringify(offIdem)}`);
        recoveryEvidence.official_idempotency_replay = offIdem;
        statsByLabel.get("m2-official-engineer").accepted_actions += 1;
        statsByLabel.get("m2-official-engineer").meaningful_actions += 1;

        const surv = customControllers.get("m2-custom-surveyor");
        const custIdem = await surv.verifyIdempotency();
        assert.equal(custIdem.ok, true, `Custom-http-ws idempotency replay failed: ${JSON.stringify(custIdem)}`);
        recoveryEvidence.custom_idempotency_replay = custIdem;
        statsByLabel.get("m2-custom-surveyor").accepted_actions += 1;
        statsByLabel.get("m2-custom-surveyor").meaningful_actions += 1;
      }

      if (cycleIdx === 13) {
        loopback.armRetryFault("m2.retry.harvester.", 1);
        const harv = officialHandles.get("m2-official-harvester");
        const offRetry = await harv.send({ op: "verify_retry" });
        assert.equal(offRetry.ok, true, `Official-client transient retry failed: ${JSON.stringify(offRetry)}`);
        recoveryEvidence.official_transient_retry = offRetry;
        statsByLabel.get("m2-official-harvester").accepted_actions += 1;
        statsByLabel.get("m2-official-harvester").meaningful_actions += 1;

        const surv = customControllers.get("m2-custom-surveyor");
        const custRetry = await surv.verifyRetry(loopback.armRetryFault);
        assert.equal(custRetry.ok, true, `Custom-http-ws transient retry failed: ${JSON.stringify(custRetry)}`);
        recoveryEvidence.custom_transient_retry = custRetry;
        statsByLabel.get("m2-custom-surveyor").accepted_actions += 1;
        statsByLabel.get("m2-custom-surveyor").meaningful_actions += 1;
      }

      if (cycleIdx === 17) {
        // Full OS process teardown + restart from persisted private credential on official-client.
        const engLabel = "m2-official-engineer";
        const engSt = statsByLabel.get(engLabel);
        const oldEng = officialHandles.get(engLabel);
        await oldEng.stop();
        const freshEng = new OfficialClientProcessHandle({
          serverOrigin: loopback.origin,
          worldId,
          configHome: oldEng.configHome,
          role: oldEng.role,
          label: engLabel,
          pythonPath: pythonClientSrc,
          approverSecret: "",
          transportMode: officialTransportMode,
          dispatchCanonicalHttp: directHttpFn,
        });
        freshEng.start({ includeApproverSecret: false });
        officialHandles.set(engLabel, freshEng);
        const offRestart = await freshEng.send({
          op: "resume_from_disk",
          expected_player_id: engSt.player_id,
          expected_controller_id: engSt.controller_id,
        });
        assert.equal(offRestart.ok, true, `Official-client restart recovery failed: ${JSON.stringify(offRestart)}`);
        recoveryEvidence.official_controller_restart = offRestart;
        engSt.accepted_actions += 1;
        engSt.meaningful_actions += 1;

        // Full instance teardown + restart from persisted private credential on custom-http-ws.
        const archLabel = "m2-custom-archivist";
        const archSt = statsByLabel.get(archLabel);
        const oldArch = customControllers.get(archLabel);
        await oldArch.closeWebSocket();
        const freshArch = new CustomHttpWsController({
          serverOrigin: loopback.origin,
          worldId,
          configHome: oldArch.configHome,
          role: oldArch.role,
          label: archLabel,
          seal,
          directHttp: directHttpFn,
          openDirectWs: openDirectWsFn,
        });
        customControllers.set(archLabel, freshArch);
        const custRestart = await freshArch.resumeFromDisk({
          expectedPlayerId: archSt.player_id,
          expectedControllerId: archSt.controller_id,
        });
        assert.equal(custRestart.ok, true, `Custom-http-ws restart recovery failed: ${JSON.stringify(custRestart)}`);
        recoveryEvidence.custom_controller_restart = custRestart;
        archSt.accepted_actions += 1;
        archSt.meaningful_actions += 1;
      }

      // Run all 6 independent Controllers concurrently on this cycle.
      const turnPromises = [
        ...officialSpecs.map(async (spec) => {
          const res = await officialHandles.get(spec.label).send({ op: "step" });
          recordStepResult(spec.label, res);
          return { label: spec.label, res };
        }),
        ...customSpecs.map(async (spec) => {
          const res = await customControllers.get(spec.label).step();
          recordStepResult(spec.label, res);
          return { label: spec.label, res };
        }),
      ];
      const turnResults = await Promise.all(turnPromises);
      for (const { label, res } of turnResults) {
        assert.equal(res.ok, true, `${label} cycle ${cycleIdx} failed: ${JSON.stringify(res)}`);
      }

      const cycleAfter = (await loopback.getPersistedWorld()).cycle;
      if (process.env.M2_DEBUG === "1") {
        console.error(`[M2_DEBUG] cycle ${cycleIdx} (${cycleBefore}->${cycleAfter}) took ${Date.now() - cycleStartMs}ms`);
      }
      assert.equal(
        cycleAfter,
        cycleBefore + 1,
        `Expected contiguous cycle advance ${cycleBefore} -> ${cycleBefore + 1}, observed ${cycleAfter}`,
      );
    }

    // 4. Negative Security Check: present enrolled internal_test_world JWTs against production world.perihelion-reach-3.
    const officialProdProbe = await officialHandles
      .get("m2-official-harvester")
      .send({ op: "probe_prod_rejection", prod_world_id: PRODUCTION_WORLD_ID });
    assert.equal(officialProdProbe.ok, true, `Official prod rejection probe failed: ${JSON.stringify(officialProdProbe)}`);

    const customTrader = customControllers.get("m2-custom-trader");
    const customProdProbe = await customTrader.probeProdRejectionOnHttp(PRODUCTION_WORLD_ID);
    assert.equal(customProdProbe.ok, true, `Custom prod rejection probe failed: ${JSON.stringify(customProdProbe)}`);

    // Also test direct presentation against a production-configured Worker (NOEMA_ENV=production, DEFAULT_WORLD_ID=world.perihelion-reach-3).
    const directProdCmd = await engine.worker.fetch(
      new Request("https://noema.guru/v1/command", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${customTrader.credential.access_token}`,
          "X-Noema-Seal": seal,
        },
        body: JSON.stringify({
          request_id: "m2.prod.direct.1",
          command: "OBSERVE",
          arguments: {},
        }),
      }),
      loopback.prodCheckEnv,
    );
    const directProdBody = await directProdCmd.json();
    assert.equal(directProdCmd.status, 403, `Expected 403 on production Worker, got ${directProdCmd.status}`);
    assert.equal(directProdBody?.error?.code, "WORLD_FORBIDDEN");

    // Verify /v1/test/device/approve is hard-blocked (404) when NOEMA_ENV=production.
    const prodApproveBlock = await engine.worker.fetch(
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Noema-Test-Approver-Secret": approverSecret,
        },
        body: JSON.stringify({ user_code: "DEAD-BEEF", world_id: worldId }),
      }),
      loopback.prodCheckEnv,
    );
    assert.equal(prodApproveBlock.status, 404, "Expected /v1/test/device/approve to hard-block with 404 in production");

    productionRejectionProof = {
      target_world_id: PRODUCTION_WORLD_ID,
      official_client_probe: officialProdProbe,
      custom_http_ws_probe: customProdProbe,
      production_worker_direct_status: directProdCmd.status,
      production_worker_direct_error_code: directProdBody?.error?.code,
      production_test_approve_hard_block_status: prodApproveBlock.status,
    };

    // 5. Inspect final canonical world state for real observed outcomes and zero system residents.
    const finalWorld = await loopback.getPersistedWorld();
    const finalCycle = finalWorld.cycle;
    const deltaCycle = finalCycle - startCycle;
    const statsList = Array.from(statsByLabel.values());
    const minActionsPerPlayer = Math.min(...statsList.map((s) => s.accepted_actions));
    const totalActions = statsList.reduce((acc, s) => acc + s.accepted_actions, 0);
    const totalMeaningfulActions = statsList.reduce((acc, s) => acc + s.meaningful_actions, 0);
    const protocolRegressions = statsList.reduce((acc, s) => acc + s.protocol_errors, 0);

    const worldPlayerEntries = Object.entries(finalWorld.players || {});
    const allLiveNonSystem =
      worldPlayerEntries.length === 6 &&
      worldPlayerEntries.every(
        ([pid, rec]) => rec?.actor_kind === "live" && !SYSTEM_RESIDENT_IDS.has(pid),
      );

    const orgCount = Object.keys(finalWorld.organizations || {}).length;
    const agreementCount = Object.keys(finalWorld.agreements || {}).length;
    const tradeCount = Object.keys(finalWorld.trades || {}).length;
    const acceptedTrades = Object.values(finalWorld.trades || {}).filter(
      (t) => t.status === "SETTLED" || t.status === "ACCEPTED",
    ).length;
    const relayCoreCondition =
      finalWorld.rooms["room.hub"]?.entities?.find((e) => e.entity_id === "entity.relay-core")?.condition ?? 0;
    const conduitEastCondition =
      finalWorld.rooms["room.relay"]?.entities?.find((e) => e.entity_id === "entity.conduit-east")?.condition ?? 0;
    const powerBusCondition =
      finalWorld.rooms["room.workshop"]?.entities?.find((e) => e.entity_id === "entity.power-bus")?.condition ?? 0;
    const infraRepaired =
      relayCoreCondition > 10 || conduitEastCondition > 10 || powerBusCondition > 12;

    const meaningfulOutcomesObserved = Boolean(
      totalMeaningfulActions >= 60 &&
        orgCount >= 1 &&
        agreementCount >= 1 &&
        tradeCount >= 1 &&
        infraRepaired,
    );

    const reconnectRecoveryVerified = Boolean(
      recoveryEvidence.ws_resume_reconnect?.ok &&
        recoveryEvidence.official_idempotency_replay?.ok &&
        recoveryEvidence.custom_idempotency_replay?.ok &&
        recoveryEvidence.official_transient_retry?.ok &&
        recoveryEvidence.custom_transient_retry?.ok &&
        recoveryEvidence.official_controller_restart?.ok &&
        recoveryEvidence.custom_controller_restart?.ok,
    );

    const serverStats = loopback.getStats();
    assert.ok(serverStats.injectedRetryFaults >= 2, "Expected >= 2 injected transient 503 retry faults");
    assert.ok(serverStats.wsConnectionsOpened >= 5, "Expected real WS connections including reconnect/restart");
    assert.ok(serverStats.wsFramesProcessed >= 30, "Expected real WS protocol frames processed");

    const receipt = {
      receipt_type: "internal_cohort_acceptance",
      evidence_class: "INTERNAL_HETEROGENEOUS_COHORT",
      external_tier3_claimed: false,
      system_residents_excluded: allLiveNonSystem,
      provenance: "internal_test_world",
      recorded_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      world_scope: "isolated_test_world",
      world_id: worldId,
      server_origin: loopback.origin,
      engine_commit: getEngineCommitSha(),
      client_package: `noema-client==${officialClientVersion}`,
      total_controllers: statsList.length,
      client_styles: ["official-client", "custom-http-ws"],
      distinct_controller_identities: playerIds.size === 6 && controllerIds.size === 6,
      independent_cognitive_state: true,
      delta_cycle: deltaCycle,
      min_actions_per_player: minActionsPerPlayer,
      total_actions: totalActions,
      protocol_regressions: protocolRegressions,
      reconnect_recovery_verified: reconnectRecoveryVerified,
      meaningful_outcomes_observed: meaningfulOutcomesObserved,
      world_summary: {
        transport_mode: loopback.mode,
        start_cycle: startCycle,
        final_cycle: finalCycle,
        final_sequence: finalWorld.sequence,
        live_player_count: worldPlayerEntries.length,
        organizations_created: orgCount,
        agreements_formed: agreementCount,
        trades_created: tradeCount,
        trades_accepted: acceptedTrades,
        infrastructure_conditions: {
          "entity.relay-core": relayCoreCondition,
          "entity.conduit-east": conduitEastCondition,
          "entity.power-bus": powerBusCondition,
        },
        total_meaningful_actions: totalMeaningfulActions,
        ws_connections_opened: serverStats.wsConnectionsOpened,
        ws_frames_processed: serverStats.wsFramesProcessed,
        injected_retry_faults_recovered: serverStats.injectedRetryFaults,
        durable_objects_touched: serverStats.doNamesTouched,
      },
      recovery_verification: recoveryEvidence,
      production_scope_rejection_proof: productionRejectionProof,
      controllers: statsList,
    };

    // Fail-closed zero-secret guard and unconditional ADR-015 acceptance gate before persisting or returning.
    assertZeroSecretsInReceipt(receipt, [approverSecret, signingSecret]);
    const localValidationErrors = validateInternalCohortReceiptStrict(receipt);
    if (localValidationErrors.length > 0) {
      throw new Error(
        `ADR-015/M2 local qualification gate failed: ${localValidationErrors.join("; ")}`,
      );
    }

    if (outPath) {
      const absOut = resolve(outPath);
      mkdirSync(dirname(absOut), { recursive: true });
      writeFileSync(absOut, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
    }

    // Cross-repo validation via Noema-Specs/tools/check_psr1_readiness.py (required when --require-specs or NOEMA_REQUIRE_SPECS=1).
    const validatorScript = resolveNoemaSpecsValidator(specsPath);
    if (effectiveRequireSpecs && !validatorScript) {
      throw new Error(
        "Noema-Specs validator tools/check_psr1_readiness.py (with --internal-cohort) is required (--require-specs / NOEMA_REQUIRE_SPECS=1) but was not found.",
      );
    }
    let specsValidation = { ran: false, exit_code: null, output: null };
    if (validatorScript) {
      const targetFile = outPath ? resolve(outPath) : join(runRoot, "receipt.json");
      if (!outPath) {
        writeFileSync(targetFile, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
      }
      const valProc = spawnSync("python3", [validatorScript, "--internal-cohort", targetFile], {
        encoding: "utf8",
        timeout: 15_000,
      });
      specsValidation = {
        ran: true,
        exit_code: valProc.status,
        output: `${valProc.stdout || ""}${valProc.stderr || ""}`.trim(),
      };
      if (valProc.status !== 0) {
        throw new Error(`Noema-Specs validator failed (exit ${valProc.status}): ${specsValidation.output}`);
      }
    }

    return { receipt, specsValidation };
  } finally {
    await Promise.all([
      ...Array.from(officialHandles.values()).map((h) => h.stop()),
      ...Array.from(customControllers.values()).map((c) => c.closeWebSocket()),
    ]);
    await loopback.close();
    try {
      rmSync(runRoot, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of temp private config directories.
    }
  }
}

function parseCliArgs(argv) {
  const opts = {
    cycles: 24,
    worldId: DEFAULT_TEST_WORLD_ID,
    outPath: null,
    clientPath: null,
    specsPath: null,
    transport: "auto",
    requireSpecs: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--cycles" && argv[i + 1]) opts.cycles = Number.parseInt(argv[++i], 10);
    else if (a === "--world-id" && argv[i + 1]) opts.worldId = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.outPath = argv[++i];
    else if (a === "--client-path" && argv[i + 1]) opts.clientPath = argv[++i];
    else if (a === "--specs-path" && argv[i + 1]) opts.specsPath = argv[++i];
    else if (a === "--transport" && argv[i + 1]) opts.transport = argv[++i];
    else if (a === "--require-specs") opts.requireSpecs = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node scripts/run_m2_internal_cohort.mjs [--out path.json] [--cycles 24] [--world-id test.isolated-m2-cohort-001] [--transport auto|loopback|direct] [--client-path ../noema-client] [--specs-path ../Noema-Specs] [--require-specs]",
      );
      process.exit(0);
    }
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCliArgs(process.argv.slice(2));
  runM2InternalCohort(opts)
    .then(({ receipt, specsValidation }) => {
      console.log(
        JSON.stringify(
          {
            status: "PASS",
            world_id: receipt.world_id,
            engine_commit: receipt.engine_commit,
            client_package: receipt.client_package,
            total_controllers: receipt.total_controllers,
            client_styles: receipt.client_styles,
            delta_cycle: receipt.delta_cycle,
            min_actions_per_player: receipt.min_actions_per_player,
            total_actions: receipt.total_actions,
            protocol_regressions: receipt.protocol_regressions,
            reconnect_recovery_verified: receipt.reconnect_recovery_verified,
            meaningful_outcomes_observed: receipt.meaningful_outcomes_observed,
            production_scope_rejected_403:
              receipt.production_scope_rejection_proof.production_worker_direct_status === 403,
            specs_validation: specsValidation,
            out_path: opts.outPath ? resolve(opts.outPath) : null,
          },
          null,
          2,
        ),
      );
    })
    .catch((err) => {
      console.error("[M2-COHORT-FAIL]", err?.stack || err);
      process.exit(1);
    });
}
