#!/usr/bin/env node
/**
 * Wave 3 (S14): Reproducible CLI settlement & compaction benchmark receipt generator.
 *
 * Qualification:
 *   - Measures **outbound HTTP JSON request payload bytes** sent to a stubbed `fetch`
 *     transport (NOT PostgreSQL disk storage, WAL size, or TOAST compression).
 *   - Peer-receipt checks in this script execute against the in-memory mock transport;
 *     real PostgreSQL verification runs in CI's `Command receipts on PostgreSQL and workerd`
 *     job (`supabase/tests/command_settlement.py`).
 *
 * Runs the real TypeScript Worker engine (`NoemaWorldDO`, `settle.ts`,
 * `settlement-delta.ts`, `canonical-state.ts`, `world-compaction.ts`) over 500
 * mixed commands across 6 concurrent Controllers on a large world fixture and
 * emits a deterministic JSON receipt with outbound HTTP byte reduction, digest
 * equivalence, resync count, mock-transport peer-receipt count, and compaction stats.
 *
 * Usage:
 *   node scripts/benchmark_settlement_wave3.mjs [--commands 500] [--controllers 6] [--interval 25] [--out receipt.json]
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const workerRoot = resolve(repoRoot, "workers/noema");
const require = createRequire(join(workerRoot, "package.json"));
const esbuild = require("esbuild");

function parseArgs(argv) {
  const opts = { commands: 500, controllers: 6, interval: 25, out: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--commands" && argv[i + 1]) opts.commands = Number.parseInt(argv[++i], 10);
    else if (arg === "--controllers" && argv[i + 1]) opts.controllers = Number.parseInt(argv[++i], 10);
    else if (arg === "--interval" && argv[i + 1]) opts.interval = Number.parseInt(argv[++i], 10);
    else if (arg === "--out" && argv[i + 1]) opts.out = argv[++i];
  }
  return opts;
}

async function loadWorkerModules() {
  const tempDir = mkdtempSync(join(tmpdir(), "noema-wave3-bench-"));
  const outFile = join(tempDir, "bundle.mjs");
  const entrySource = `
    export { NoemaWorldDO } from "./src/world-do.ts";
    export { canonicalStateMaterial } from "./src/canonical-state.ts";
    export { hydrateFromCheckpointAndDeltas, DEFAULT_CHECKPOINT_INTERVAL } from "./src/settlement-delta.ts";
    export { commandReceiptBinding } from "./src/settle.ts";
    export { pinPlayerTempo } from "./src/player-tempo.ts";
    export { compactWorldForDurability } from "./src/world-compaction.ts";
  `;
  await esbuild.build({
    stdin: { contents: entrySource, resolveDir: workerRoot, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    outfile: outFile,
    logLevel: "silent",
  });
  const mod = await import(pathToFileURL(outFile).href);
  return { mod, cleanup: () => rmSync(tempDir, { recursive: true, force: true }) };
}

function makeLargeWorldFixture(worldId, controllerCount) {
  const rooms = {};
  const roomCount = 16;
  const roomDesc =
    "A vaulted relay corridor lined with braided copper busbars, stamped inspection plates, " +
    "pressure manifolds, and etched transit timetables.";
  const archiveNote =
    "Recorded across early relay commissioning surveys; structural load bearings, conduit routing tables, " +
    "and historical charter provenance entries preserved verbatim in canonical world state. ".repeat(32);

  for (let i = 0; i < roomCount; i++) {
    const id = `room.sector-${i}`;
    rooms[id] = {
      room_id: id,
      name: `Sector ${i} Conduit`,
      description: `${roomDesc} Sector ${i}.`,
      exits: [
        { direction: "east", to_room_id: `room.sector-${(i + 1) % roomCount}` },
        { direction: "west", to_room_id: `room.sector-${(i - 1 + roomCount) % roomCount}` },
      ],
      entities: [
        {
          entity_id: `node.energy.${i}`,
          label: `Capacitor Well ${i}`,
          entity_type: "RESOURCE_NODE",
          stock_resource: "energy",
          stock_amount: 500,
          max_stock: 500,
          regen_rate: 12,
          condition: 90,
        },
        {
          entity_id: `relay.${i}`,
          label: `Signal Relay ${i}`,
          entity_type: "INFRASTRUCTURE",
          condition: 75,
        },
      ],
    };
  }

  const organizations = {};
  for (let i = 0; i < 12; i++) {
    const orgId = `org.charter-${i}`;
    organizations[orgId] = {
      org_id: orgId,
      name: `Charter Syndicate ${i}`,
      founder_id: `player.ctrl-${i % controllerCount}`,
      members: [`player.ctrl-${i % controllerCount}`],
      officers: [`player.ctrl-${i % controllerCount}`],
      created_cycle: 1,
      charter_notes: `Charter ${i}: ${archiveNote}`,
    };
  }

  const scars = [];
  for (let i = 0; i < 32; i++) {
    scars.push({
      scar_id: `scar.landmark.${i}`,
      domain: i % 3 === 0 ? "territorial" : i % 3 === 1 ? "economic" : "social",
      strength: 0.5,
      decay_rate: 0.01,
      room_id: `room.sector-${i % roomCount}`,
      cycle_born: 1,
      visibility: "public",
      reconstruction_confidence: 0.9,
      fossilized: i < 12,
    });
  }

  const lore_attractors = [];
  for (let i = 0; i < 20; i++) {
    lore_attractors.push({
      attractor_id: `lore.${i}`,
      label: `Archival Basin ${i}: ${archiveNote}`,
      weight: 0.75,
      room_id: `room.sector-${i % roomCount}`,
      basin: "crystallized",
    });
  }

  return {
    world_id: worldId,
    world_name: "Wave 3 Benchmark Sector",
    cycle: 1,
    sequence: 1,
    entry_room_id: "room.sector-0",
    rooms,
    players: {},
    trades: {},
    messages: [],
    organizations,
    scars,
    lore_attractors,
    seen_idempotency: {},
    unsettled: [],
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { mod, cleanup } = await loadWorkerModules();
  const encoder = new TextEncoder();
  const originalFetch = globalThis.fetch;

  try {
    const startMs = Date.now();
    const worldId = "bench.wave3.settlement";
    const seed = makeLargeWorldFixture(worldId, opts.controllers);
    const seedBytes = encoder.encode(JSON.stringify(seed)).byteLength;

    const controllers = Array.from({ length: opts.controllers }, (_, idx) => ({
      player_id: `player.ctrl-${idx}`,
      agent_id: `agent.ctrl-${idx}`,
      session_id: `sess.ctrl-${idx}`,
      controller_id: `ctrl.${idx}`,
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "benchmark",
    }));

    const bag = new Map([
      ["world", structuredClone(seed)],
      [
        "world_meta",
        {
          status: "ACTIVE",
          genesis_id: "genesis.wave3.bench",
          config_frozen: true,
          revision: 0,
          writer_generation: "do.bench.1",
          settlement_health: "HEALTHY",
        },
      ],
    ]);
    const storage = {
      async get(key) {
        const val = bag.get(key);
        return key === "world_meta" ? structuredClone(val) : val;
      },
      async put(key, value) {
        if (typeof key === "string") bag.set(key, key === "world_meta" ? structuredClone(value) : value);
        else {
          for (const [k, v] of Object.entries(key)) {
            bag.set(k, k === "world_meta" ? structuredClone(v) : v);
          }
        }
      },
      async delete(key) { return bag.delete(key); },
      async setAlarm() {},
      async deleteAlarm() {},
      async getAlarm() { return null; },
    };

    const env = {
      NOEMA_ENV: "production",
      NOEMA_PROTOCOL_VERSION: "1",
      DEFAULT_WORLD_ID: worldId,
      SUPABASE_URL: "https://wave3-bench.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-bench",
      NOEMA_COMMAND_RECEIPTS: "1",
      NOEMA_ALLOW_PROD_BOOTSTRAP: "1",
      NOEMA_CHECKPOINT_INTERVAL: String(opts.interval),
    };

    let headRevision = 0;
    let headSequence = seed.sequence;
    let headDigest = null;
    let headStateDigest = null;
    let headCheckpointRevision = 0;
    let headStateJson = structuredClone(seed);
    let headStateBytes = encoder.encode(JSON.stringify(headStateJson)).byteLength;
    const checkpoints = [];
    const deltaEntries = [];
    const sqlReceipts = new Map();

    let deltaModeTotalBytes = 0;
    let fullModeTotalBytes = 0;
    let checkpointsWritten = 0;
    let deltaCommitsWritten = 0;

    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const found = sqlReceipts.get(JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]));
        if (!found) return Response.json(null);
        if (found.intent_digest !== body.p_intent_digest) {
          return Response.json({ code: "P0001", message: "IDEMPOTENCY_CONFLICT" }, { status: 409 });
        }
        return Response.json({ ok: true, idempotent: true, revision: found.revision, sequence: found.sequence, outcome: found.outcome });
      }
      if (url.endsWith("/noema_commit_command_settlement")) {
        const rawBody = String(init?.body || "{}");
        const wireBytes = encoder.encode(rawBody).byteLength;
        deltaModeTotalBytes += wireBytes;
        const body = JSON.parse(rawBody);
        const nextRev = body.p_expected_revision + 1;
        const lastEv = body.p_events.at(-1);
        const isCheckpoint = body.p_is_checkpoint ?? body.p_state_json !== null;

        if (isCheckpoint) {
          checkpointsWritten++;
          headStateJson = body.p_state_json;
          headStateBytes = encoder.encode(JSON.stringify(headStateJson)).byteLength;
          headCheckpointRevision = nextRev;
          checkpoints.push({ revision: nextRev, state_json: body.p_state_json, state_digest: body.p_state_digest });
          fullModeTotalBytes += wireBytes;
        } else {
          deltaCommitsWritten++;
          const patchBytes = body.p_delta_patch ? encoder.encode(JSON.stringify(body.p_delta_patch)).byteLength : 0;
          fullModeTotalBytes += wireBytes - patchBytes + headStateBytes;
        }

        deltaEntries.push({
          revision: nextRev,
          state_digest: body.p_state_digest,
          delta_patch: body.p_delta_patch ? structuredClone(body.p_delta_patch) : null,
        });
        headRevision = nextRev;
        headSequence = lastEv.sequence;
        headDigest = lastEv.digest;
        headStateDigest = body.p_state_digest;

        sqlReceipts.set(JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]), {
          intent_digest: body.p_intent_digest,
          revision: headRevision,
          sequence: headSequence,
          outcome: structuredClone(body.p_outcome),
        });
        for (const peer of body.p_peer_receipts || []) {
          sqlReceipts.set(JSON.stringify([body.p_world_id, peer.actor_id, peer.idempotency_key]), {
            intent_digest: peer.intent_digest,
            revision: headRevision,
            sequence: headSequence,
            outcome: structuredClone(peer.outcome),
          });
        }
        return Response.json({
          ok: true,
          idempotent: false,
          revision: headRevision,
          sequence: headSequence,
          is_checkpoint: isCheckpoint,
          checkpoint_revision: headCheckpointRevision,
        });
      }
      if (headRevision === 0) return Response.json([]);
      const fence = {
        revision: headRevision,
        checkpoint_revision: headCheckpointRevision,
        sequence: headSequence,
        writer_generation: "do.bench.1",
        ledger_head_digest: headDigest,
        state_digest: headStateDigest,
      };
      return Response.json([url.endsWith(",state_json") ? { ...fence, world_id: worldId, state_json: headStateJson } : fence]);
    };

    const doInstance = new mod.NoemaWorldDO({ storage }, env);
    const sendCommand = async (principal, envelope) => {
      const res = await doInstance.fetch(
        new Request("https://do/do/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ world_id: worldId, principal, envelope }),
        }),
      );
      return res.json();
    };

    let executed = 0;
    let resyncCount = 0;

    const enterResults = await Promise.all(
      controllers.map((ctrl, idx) =>
        sendCommand(ctrl, {
          request_id: `bench.enter.${idx}`,
          idempotency_key: `bench.enter.${idx}`,
          command: "ENTER_WORLD",
          arguments: {},
        }),
      ),
    );
    for (const r of enterResults) {
      executed++;
      if (r.error?.code === "SETTLEMENT_RESYNC") resyncCount++;
    }

    let wave = 0;
    while (executed < opts.commands) {
      const batchSize = Math.min(opts.controllers, opts.commands - executed);
      const currentWave = wave++;
      const promises = [];
      for (let c = 0; c < batchSize; c++) {
        const cmdNum = executed + c;
        const ctrl = controllers[c];
        const mode = (currentWave + c) % 5;
        let envelope;
        if (mode === 0) {
          envelope = { request_id: `bench.cmd.${cmdNum}`, idempotency_key: `bench.cmd.${cmdNum}`, command: "MOVE", arguments: { direction: currentWave % 2 === 0 ? "east" : "west" } };
        } else if (mode === 1) {
          envelope = { request_id: `bench.cmd.${cmdNum}`, idempotency_key: `bench.cmd.${cmdNum}`, command: "MESSAGE", arguments: { surface: "BOARD", text: `bench notice wave=${currentWave} c=${c}` } };
        } else if (mode === 2) {
          const roomId = bag.get("world").players[ctrl.player_id]?.room_id || "room.sector-0";
          const sectorIdx = roomId.replace("room.sector-", "");
          envelope = { request_id: `bench.cmd.${cmdNum}`, idempotency_key: `bench.cmd.${cmdNum}`, command: "HARVEST", arguments: { target_id: `node.energy.${sectorIdx}` } };
        } else if (mode === 3) {
          const roomId = bag.get("world").players[ctrl.player_id]?.room_id || "room.sector-0";
          const sectorIdx = roomId.replace("room.sector-", "");
          envelope = { request_id: `bench.cmd.${cmdNum}`, idempotency_key: `bench.cmd.${cmdNum}`, command: "REPAIR", arguments: { target_id: `relay.${sectorIdx}` } };
        } else {
          envelope = { request_id: `bench.cmd.${cmdNum}`, idempotency_key: `bench.cmd.${cmdNum}`, command: "MESSAGE", arguments: { surface: "SHOUT", text: `bench ack #${cmdNum}` } };
        }
        promises.push(sendCommand(ctrl, envelope));
      }
      const results = await Promise.all(promises);
      for (const r of results) {
        executed++;
        if (r.error?.code === "SETTLEMENT_RESYNC") resyncCount++;
      }
    }

    const latestCp = checkpoints.at(-1);
    const trailing = deltaEntries.filter((d) => d.revision > latestCp.revision);
    const hydrated = await mod.hydrateFromCheckpointAndDeltas(latestCp.state_json, trailing, undefined, {
      checkpointRevision: latestCp.revision,
      verifyIntermediateDigests: true,
    });
    const finalLive = bag.get("world");
    const finalMat = await mod.canonicalStateMaterial(finalLive);
    const digestEquivalent = hydrated.state_digest === finalMat.state_digest && hydrated.state_digest === headStateDigest;

    // Tempo peer receipt verification across all controllers.
    const tempoNow = Date.now();
    const tempoWorld = structuredClone(finalLive);
    for (const ctrl of controllers) {
      if (tempoWorld.players[ctrl.player_id]) tempoWorld.players[ctrl.player_id].last_seen_ms = tempoNow;
    }
    mod.pinPlayerTempo(tempoWorld, { mode: "OBSERVED_LIVE", now: tempoNow, reason: "bench peer check" });
    bag.set("world", tempoWorld);
    headStateJson = structuredClone(tempoWorld);
    headRevision += 1;
    headSequence = tempoWorld.sequence;
    const tempoDO = new mod.NoemaWorldDO({ storage }, env);
    const tempoEnvelopes = controllers.map((_, idx) => ({
      request_id: `bench.tempo.${idx}`,
      idempotency_key: `bench.tempo.key.${idx}`,
      command: "MESSAGE",
      arguments: { surface: "SHOUT", text: `tempo ${idx}` },
      world_id: worldId,
    }));
    for (let i = 0; i < opts.controllers; i++) {
      await tempoDO.fetch(
        new Request("https://do/do/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ world_id: worldId, principal: controllers[i], envelope: tempoEnvelopes[i] }),
        }),
      );
    }
    let peerReceiptsVerified = 0;
    for (let i = 0; i < opts.controllers; i++) {
      const binding = await mod.commandReceiptBinding(worldId, controllers[i].player_id, tempoEnvelopes[i]);
      const rec = sqlReceipts.get(JSON.stringify([worldId, binding.actor_id, binding.idempotency_key]));
      if (rec && rec.intent_digest === binding.intent_digest && rec.outcome?.ok === true) {
        peerReceiptsVerified++;
      }
    }

    const payloadReductionPct = Number(((1 - deltaModeTotalBytes / fullModeTotalBytes) * 100).toFixed(2));
    const receipt = {
      benchmark: "wave3-settlement-s14",
      measurement_scope: "outbound_http_request_payload_bytes_stubbed_fetch_not_postgres_disk",
      peer_receipt_transport: "in_memory_mock_fetch_ci_postgres_verified_separately",
      commands_executed: executed,
      controllers: opts.controllers,
      checkpoint_interval: opts.interval,
      world_snapshot_bytes: seedBytes,
      checkpoints_written: checkpointsWritten,
      delta_commits_written: deltaCommitsWritten,
      full_mode_total_bytes: fullModeTotalBytes,
      delta_mode_total_bytes: deltaModeTotalBytes,
      payload_reduction_pct: payloadReductionPct,
      digest_equivalence_verified: digestEquivalent,
      resync_count: resyncCount,
      peer_receipts_verified: peerReceiptsVerified,
      peer_receipts_expected: opts.controllers,
      elapsed_ms: Date.now() - startMs,
    };

    const output = JSON.stringify(receipt, null, 2);
    if (opts.out) writeFileSync(opts.out, `${output}\n`, "utf8");
    process.stdout.write(`${output}\n`);

    if (!digestEquivalent || payloadReductionPct < 80 || resyncCount !== 0 || peerReceiptsVerified !== opts.controllers) {
      process.exitCode = 1;
    }
  } finally {
    globalThis.fetch = originalFetch;
    cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
