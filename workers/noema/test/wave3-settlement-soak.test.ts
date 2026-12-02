/**
 * Wave 3 (S14): Automated settlement load & outbound HTTP payload-reduction soak benchmark.
 *
 * Qualification:
 *   - Measures **outbound HTTP JSON request payload bytes** emitted by `NoemaWorldDO` /
 *     `settle.ts` against a stubbed `fetch` transport (NOT PostgreSQL on-disk storage,
 *     WAL bytes, or TOAST compression).
 *   - Peer-receipt checks in this unit soak test run against the in-memory mock transport;
 *     real PostgreSQL schema, constraint, and RPC verification runs in CI's
 *     `Command receipts on PostgreSQL and workerd` job (`supabase/tests/command_settlement.py`).
 *
 * Simulates 500 mixed commands across 6 concurrent Controllers on a large world
 * fixture (~100 KiB canonical JSON) through the real `NoemaWorldDO` + `settle.ts`
 * + `settlement-delta.ts` stack, plus a 6-actor tempo batch peer-receipt check:
 *   - Verifies >= 80% outbound HTTP request payload byte reduction in delta-checkpoint
 *     mode (`NOEMA_CHECKPOINT_INTERVAL = 25`) vs full-world JSONB commits.
 *   - Verifies 100% replay/digest equivalence via `hydrateFromCheckpointAndDeltas`.
 *   - Verifies zero unexpected failures, zero `SETTLEMENT_RESYNC` storms, and exact
 *     deterministic commit/peer-receipt counts (no flaky wall-clock assertions).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BUDGETS } from "../src/actions";
import { canonicalStateMaterial } from "../src/canonical-state";
import { pinPlayerTempo } from "../src/player-tempo";
import {
  DEFAULT_CHECKPOINT_INTERVAL,
  hydrateFromCheckpointAndDeltas,
  type WorldStateDeltaPatch,
} from "../src/settlement-delta";
import { commandReceiptBinding, type PeerCommandReceipt } from "../src/settle";
import type { CommandEnvelope, CommandResult, Env, PlayerPrincipal } from "../src/types";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";
import { NoemaWorldDO } from "../src/world-do";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WORLD_ID = "test.wave3.soak";
const CONTROLLER_COUNT = 6;
const TOTAL_COMMANDS = 500;
const encoder = new TextEncoder();

function makeLargeWorldFixture(): WorldRuntime {
  const rooms: WorldRuntime["rooms"] = {};
  const roomCount = 16;
  const roomDesc =
    "A vaulted relay corridor lined with braided copper busbars, stamped inspection plates, " +
    "pressure manifolds, and etched transit timetables.";
  const archiveNote =
    "Recorded across early relay commissioning surveys; structural load bearings, conduit routing tables, " +
    "and historical charter provenance entries preserved verbatim in canonical world state. ".repeat(32);

  for (let i = 0; i < roomCount; i++) {
    const id = `room.sector-${i}`;
    const nextId = `room.sector-${(i + 1) % roomCount}`;
    const prevId = `room.sector-${(i - 1 + roomCount) % roomCount}`;
    rooms[id] = {
      room_id: id,
      name: `Sector ${i} Conduit`,
      description: `${roomDesc} Sector ${i}.`,
      exits: [
        { direction: "east", to_room_id: nextId },
        { direction: "west", to_room_id: prevId },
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

  // Seed rich background organizations, fossilized landmarks, and lore attractors (~100 KiB canonical state).
  const organizations: WorldRuntime["organizations"] = {};
  for (let i = 0; i < 12; i++) {
    const orgId = `org.charter-${i}`;
    organizations[orgId] = {
      org_id: orgId,
      name: `Charter Syndicate ${i}`,
      founder_id: `player.ctrl-${i % CONTROLLER_COUNT}`,
      members: [`player.ctrl-${i % CONTROLLER_COUNT}`],
      officers: [`player.ctrl-${i % CONTROLLER_COUNT}`],
      created_cycle: 1,
      charter_notes: `Charter ${i}: ${archiveNote}`,
    } as unknown as WorldRuntime["organizations"][string];
  }

  const scars: NonNullable<WorldRuntime["scars"]> = [];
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

  const loreAttractors: NonNullable<WorldRuntime["lore_attractors"]> = [];
  for (let i = 0; i < 20; i++) {
    loreAttractors.push({
      attractor_id: `lore.${i}`,
      label: `Archival Basin ${i}: ${archiveNote}`,
      weight: 0.75,
      room_id: `room.sector-${i % roomCount}`,
      basin: "crystallized",
    });
  }

  return {
    world_id: WORLD_ID,
    world_name: "Wave 3 Large Soak Sector",
    cycle: 1,
    sequence: 1,
    entry_room_id: "room.sector-0",
    rooms,
    players: {},
    trades: {},
    messages: [],
    organizations,
    scars,
    lore_attractors: loreAttractors,
    seen_idempotency: {},
    unsettled: [],
  };
}

function makeControllers(count: number): PlayerPrincipal[] {
  return Array.from({ length: count }, (_, idx) => ({
    player_id: `player.ctrl-${idx}`,
    agent_id: `agent.ctrl-${idx}`,
    session_id: `sess.ctrl-${idx}`,
    controller_id: `ctrl.${idx}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  }));
}

describe("Wave 3 S14 — automated settlement load & outbound HTTP payload-reduction soak", () => {
  it("runs 500 mixed commands across 6 concurrent Controllers with >= 80% outbound HTTP payload reduction, 100% digest equivalence, zero unexpected failures, zero RESYNC storms, and zero lost mock-transport peer receipts", async () => {
    const seed = makeLargeWorldFixture();
    const controllers = makeControllers(CONTROLLER_COUNT);
    const seedBytes = encoder.encode(JSON.stringify(seed)).byteLength;
    expect(seedBytes).toBeGreaterThan(50_000);

    const bag = new Map<string, unknown>([
      ["world", structuredClone(seed)],
      [
        "world_meta",
        {
          status: "ACTIVE",
          genesis_id: "genesis.wave3.soak",
          config_frozen: true,
          revision: 0,
          writer_generation: "do.soak.1",
          settlement_health: "HEALTHY",
        },
      ],
    ]);
    const storage = {
      async get(key: string) {
        const val = bag.get(key);
        return key === "world_meta" ? structuredClone(val) : val;
      },
      async put(key: string | Record<string, unknown>, value?: unknown) {
        if (typeof key === "string") bag.set(key, key === "world_meta" ? structuredClone(value) : value);
        else {
          for (const [k, v] of Object.entries(key)) {
            bag.set(k, k === "world_meta" ? structuredClone(v) : v);
          }
        }
      },
      async delete(key: string) {
        return bag.delete(key);
      },
      async setAlarm() {},
      async deleteAlarm() {},
      async getAlarm() {
        return null;
      },
    } as unknown as DurableObjectState["storage"];

    const env = {
      NOEMA_ENV: "production",
      NOEMA_PROTOCOL_VERSION: "1",
      DEFAULT_WORLD_ID: WORLD_ID,
      SUPABASE_URL: "https://wave3-soak.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-soak",
      NOEMA_COMMAND_RECEIPTS: "1",
      NOEMA_ALLOW_PROD_BOOTSTRAP: "1",
      NOEMA_CHECKPOINT_INTERVAL: String(DEFAULT_CHECKPOINT_INTERVAL),
    } as Env;

    const doInstance = new NoemaWorldDO({ storage } as unknown as DurableObjectState, env);

    // Durable Postgres simulator recording checkpoints, delta patches, receipts, and exact wire byte totals.
    let headRevision = 0;
    let headSequence = seed.sequence;
    let headCycle = seed.cycle;
    let headDigest: string | null = null;
    let headStateDigest: string | null = null;
    let headCheckpointRevision = 0;
    let headStateJson: Record<string, unknown> = structuredClone(seed) as unknown as Record<string, unknown>;
    let headStateBytes = encoder.encode(JSON.stringify(headStateJson)).byteLength;
    const checkpoints: Array<{ revision: number; state_json: Record<string, unknown>; state_digest: string }> = [];
    const deltaEntries: Array<{ revision: number; state_digest: string; delta_patch: WorldStateDeltaPatch | null }> = [];
    const sqlReceipts = new Map<string, { intent_digest: string; revision: number; sequence: number; outcome: CommandResult }>();

    let deltaModeTotalBytes = 0;
    let fullModeEquivalentTotalBytes = 0;
    let checkpointCommits = 0;
    let deltaCommits = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/noema_get_command_settlement")) {
        const body = JSON.parse(String(init?.body || "{}")) as {
          p_world_id: string;
          p_actor_id: string;
          p_idempotency_key: string;
          p_intent_digest: string;
        };
        const found = sqlReceipts.get(JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]));
        if (!found) return Response.json(null);
        if (found.intent_digest !== body.p_intent_digest) {
          return Response.json({ code: "P0001", message: "IDEMPOTENCY_CONFLICT" }, { status: 409 });
        }
        return Response.json({
          ok: true,
          idempotent: true,
          revision: found.revision,
          sequence: found.sequence,
          outcome: found.outcome,
        });
      }

      if (url.endsWith("/noema_commit_command_settlement")) {
        const rawBody = String(init?.body || "{}");
        const wireBytes = encoder.encode(rawBody).byteLength;
        deltaModeTotalBytes += wireBytes;

        const body = JSON.parse(rawBody) as {
          p_world_id: string;
          p_expected_revision: number;
          p_state_json: Record<string, unknown> | null;
          p_state_digest: string;
          p_is_checkpoint?: boolean;
          p_delta_patch?: WorldStateDeltaPatch | null;
          p_events: Array<{ sequence: number; cycle: number; digest: string }>;
          p_actor_id: string;
          p_idempotency_key: string;
          p_intent_digest: string;
          p_outcome: CommandResult;
          p_peer_receipts?: PeerCommandReceipt[];
        };

        const nextRev = body.p_expected_revision + 1;
        const lastEv = body.p_events.at(-1)!;
        const isCheckpoint = body.p_is_checkpoint ?? body.p_state_json !== null;

        if (isCheckpoint) {
          checkpointCommits++;
          headStateJson = body.p_state_json!;
          headStateBytes = encoder.encode(JSON.stringify(headStateJson)).byteLength;
          headCheckpointRevision = nextRev;
          checkpoints.push({
            revision: nextRev,
            state_json: body.p_state_json!,
            state_digest: body.p_state_digest,
          });
          fullModeEquivalentTotalBytes += wireBytes;
        } else {
          deltaCommits++;
          // Delta body minus delta_patch plus full state_json = exact full-snapshot commit wire size.
          const patchBytes = body.p_delta_patch
            ? encoder.encode(JSON.stringify(body.p_delta_patch)).byteLength
            : 0;
          fullModeEquivalentTotalBytes += wireBytes - patchBytes + headStateBytes;
        }

        deltaEntries.push({
          revision: nextRev,
          state_digest: body.p_state_digest,
          delta_patch: body.p_delta_patch ?? null,
        });

        headRevision = nextRev;
        headSequence = lastEv.sequence;
        headCycle = lastEv.cycle;
        headDigest = lastEv.digest;
        headStateDigest = body.p_state_digest;

        sqlReceipts.set(JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]), {
          intent_digest: body.p_intent_digest,
          revision: headRevision,
          sequence: headSequence,
          outcome: body.p_outcome,
        });
        for (const peer of body.p_peer_receipts || []) {
          sqlReceipts.set(JSON.stringify([body.p_world_id, peer.actor_id, peer.idempotency_key]), {
            intent_digest: peer.intent_digest,
            revision: headRevision,
            sequence: headSequence,
            outcome: peer.outcome,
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
        writer_generation: "do.soak.1",
        ledger_head_digest: headDigest,
        state_digest: headStateDigest,
      };
      return Response.json([
        url.endsWith(",state_json") ? { ...fence, world_id: WORLD_ID, state_json: headStateJson } : fence,
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const sendCommand = async (principal: PlayerPrincipal, envelope: CommandEnvelope): Promise<CommandResult> => {
      const res = await doInstance.fetch(
        new Request("https://do/do/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ world_id: WORLD_ID, principal, envelope }),
        }),
      );
      return res.json() as Promise<CommandResult>;
    };

    let resyncCount = 0;
    let executedCommands = 0;
    let succeededCommands = 0;
    // Zero unexpected failures tolerated; every single command in the 500-command soak must succeed.
    const unexpectedFailures: Array<{ cmd: number; code: string; message?: string }> = [];

    // 1. Concurrent ENTER_WORLD wave across all 6 Controllers.
    const enterResults = await Promise.all(
      controllers.map((ctrl, idx) =>
        sendCommand(ctrl, {
          request_id: `soak.enter.${idx}`,
          idempotency_key: `soak.enter.${idx}`,
          command: "ENTER_WORLD",
          arguments: {},
        }),
      ),
    );
    for (const [idx, r] of enterResults.entries()) {
      executedCommands++;
      if (r.ok) {
        succeededCommands++;
      } else {
        const code = r.error?.code || "UNKNOWN";
        unexpectedFailures.push({ cmd: idx, code, message: r.error?.message });
      }
      if (r.error?.code === "SETTLEMENT_RESYNC") resyncCount++;
    }
    expect(enterResults.every((r) => r.ok)).toBe(true);

    // 2. Run remaining commands in concurrent waves of 6 Controllers up to 500 total commands.
    // Mixes MOVE, HARVEST, REPAIR, MESSAGE, and LOOK across all 6 concurrent Controllers!
    let wave = 0;
    while (executedCommands < TOTAL_COMMANDS) {
      const batchSize = Math.min(CONTROLLER_COUNT, TOTAL_COMMANDS - executedCommands);
      const currentWave = wave++;
      const promises: Array<Promise<CommandResult>> = [];
      for (let c = 0; c < batchSize; c++) {
        const cmdNum = executedCommands + c;
        const ctrl = controllers[c];
        const mode = (currentWave + c) % 5;
        let envelope: CommandEnvelope;
        if (mode === 0) {
          envelope = {
            request_id: `soak.cmd.${cmdNum}`,
            idempotency_key: `soak.cmd.${cmdNum}`,
            command: "MOVE",
            arguments: { direction: currentWave % 2 === 0 ? "east" : "west" },
          };
        } else if (mode === 1) {
          envelope = {
            request_id: `soak.cmd.${cmdNum}`,
            idempotency_key: `soak.cmd.${cmdNum}`,
            command: "MESSAGE",
            arguments: { surface: "BOARD", text: `soak notice wave=${currentWave} ctrl=${c}` },
          };
        } else if (mode === 2) {
          const liveWorld = bag.get("world") as WorldRuntime;
          const player = liveWorld.players[ctrl.player_id];
          const roomId = player?.room_id || "room.sector-0";
          const sectorIdx = roomId.replace("room.sector-", "");
          const hasFreeStorage = (player?.budgets.storage ?? 0) >= 1;
          envelope = hasFreeStorage
            ? {
                request_id: `soak.cmd.${cmdNum}`,
                idempotency_key: `soak.cmd.${cmdNum}`,
                command: "HARVEST",
                arguments: { target_id: `node.energy.${sectorIdx}` },
              }
            : {
                request_id: `soak.cmd.${cmdNum}`,
                idempotency_key: `soak.cmd.${cmdNum}`,
                command: "MESSAGE",
                arguments: { surface: "SHOUT", text: `cargo full relay wave=${currentWave} ctrl=${c}` },
              };
        } else if (mode === 3) {
          const liveWorld = bag.get("world") as WorldRuntime;
          const player = liveWorld.players[ctrl.player_id];
          const roomId = player?.room_id || "room.sector-0";
          const sectorIdx = roomId.replace("room.sector-", "");
          const relay = liveWorld.rooms[roomId]?.entities.find((e) => e.entity_id === `relay.${sectorIdx}`);
          const hasCargo = (player?.budgets.storage ?? DEFAULT_BUDGETS.storage) < DEFAULT_BUDGETS.storage;
          const needsRepair = hasCargo && relay != null && (relay.condition ?? 100) < 100;
          envelope = needsRepair
            ? {
                request_id: `soak.cmd.${cmdNum}`,
                idempotency_key: `soak.cmd.${cmdNum}`,
                command: "REPAIR",
                arguments: { target_id: `relay.${sectorIdx}` },
              }
            : {
                request_id: `soak.cmd.${cmdNum}`,
                idempotency_key: `soak.cmd.${cmdNum}`,
                command: "MESSAGE",
                arguments: { surface: "BOARD", text: `relay status sector=${sectorIdx} wave=${currentWave}` },
              };
        } else {
          envelope = {
            request_id: `soak.cmd.${cmdNum}`,
            idempotency_key: `soak.cmd.${cmdNum}`,
            command: "MESSAGE",
            arguments: { surface: "SHOUT", text: `dispatch ack #${cmdNum}` },
          };
        }
        promises.push(sendCommand(ctrl, envelope));
      }
      const results = await Promise.all(promises);
      for (const [offset, r] of results.entries()) {
        const cmdNum = executedCommands;
        executedCommands++;
        if (r.ok) {
          succeededCommands++;
        } else {
          const code = r.error?.code || "UNKNOWN";
          unexpectedFailures.push({ cmd: cmdNum + offset, code, message: r.error?.message });
        }
        if (r.error?.code === "SETTLEMENT_RESYNC") resyncCount++;
      }
    }

    expect(executedCommands).toBe(TOTAL_COMMANDS);
    expect(unexpectedFailures).toEqual([]);
    expect(succeededCommands).toBe(TOTAL_COMMANDS);
    expect(resyncCount).toBe(0);
    // Deterministic accounting: every succeeded command committed exactly once (checkpoint or delta).
    expect(checkpointCommits + deltaCommits).toBe(TOTAL_COMMANDS);
    expect(deltaCommits).toBeGreaterThan(400);
    expect(checkpointCommits).toBeGreaterThanOrEqual(20);

    // 3. Assert >= 80% outbound HTTP request payload byte reduction vs full-world JSONB (stubbed fetch, not Postgres disk).
    const payloadReductionPct = (1 - deltaModeTotalBytes / fullModeEquivalentTotalBytes) * 100;
    expect(payloadReductionPct).toBeGreaterThanOrEqual(80);

    // 4. Assert 100% replay/digest equivalence from latest checkpoint + trailing deltas against live DO canonical state!
    const latestCheckpoint = checkpoints.at(-1)!;
    const trailingDeltas = deltaEntries.filter((d) => d.revision > latestCheckpoint.revision);
    const hydrated = await hydrateFromCheckpointAndDeltas(
      latestCheckpoint.state_json,
      trailingDeltas,
      undefined,
      {
        checkpointRevision: latestCheckpoint.revision,
        verifyIntermediateDigests: true,
      },
    );
    const finalLiveWorld = bag.get("world") as WorldRuntime;
    const finalMaterial = await canonicalStateMaterial(finalLiveWorld);
    expect(hydrated.state_digest).toBe(finalMaterial.state_digest);
    expect(hydrated.canonical_json).toBe(finalMaterial.canonical_json);
    expect(hydrated.state_digest).toBe(headStateDigest);

    // 5. Verify 6-controller tempo batch records durable SQL peer receipts for EVERY actor with zero lost receipts!
    const tempoWorld = structuredClone(finalLiveWorld);
    const tempoNow = 1_800_000_000_000;
    for (const ctrl of controllers) {
      if (tempoWorld.players[ctrl.player_id]) {
        tempoWorld.players[ctrl.player_id].last_seen_ms = tempoNow;
      }
    }
    expect(pinPlayerTempo(tempoWorld, { mode: "OBSERVED_LIVE", now: tempoNow, reason: "soak peer check" }).ok).toBe(true);
    bag.set("world", tempoWorld);
    headStateJson = structuredClone(tempoWorld) as unknown as Record<string, unknown>;
    headRevision += 1;
    headSequence = tempoWorld.sequence;
    const tempoDO = new NoemaWorldDO({ storage } as unknown as DurableObjectState, env);
    vi.spyOn(Date, "now").mockReturnValue(tempoNow);

    const tempoEnvelopes: CommandEnvelope[] = controllers.map((_ctrl, idx) => ({
      request_id: `soak.tempo.${idx}`,
      idempotency_key: `soak.tempo.key.${idx}`,
      command: "MESSAGE",
      arguments: { surface: "SHOUT", text: `tempo sync ${idx}` },
      world_id: WORLD_ID,
    }));
    for (let i = 0; i < CONTROLLER_COUNT; i++) {
      const res = await (await tempoDO.fetch(
        new Request("https://do/do/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ world_id: WORLD_ID, principal: controllers[i], envelope: tempoEnvelopes[i] }),
        }),
      )).json() as CommandResult;
      expect(res.ok).toBe(true);
    }

    // Verify all 6 controllers have durable SQL receipts in `sqlReceipts`!
    let verifiedPeerReceipts = 0;
    for (let i = 0; i < CONTROLLER_COUNT; i++) {
      const binding = await commandReceiptBinding(WORLD_ID, controllers[i].player_id, tempoEnvelopes[i]);
      const rec = sqlReceipts.get(JSON.stringify([WORLD_ID, binding.actor_id, binding.idempotency_key]));
      expect(rec, `lost peer receipt for ${controllers[i].player_id}`).toBeDefined();
      expect(rec!.intent_digest).toBe(binding.intent_digest);
      expect(rec!.outcome.ok).toBe(true);
      verifiedPeerReceipts++;
    }
    expect(verifiedPeerReceipts).toBe(CONTROLLER_COUNT);
    // Deterministic work/count verification (no flaky wall-clock timing assertion).
    expect(checkpoints.length).toBe(checkpointCommits);
    expect(deltaEntries.length).toBe(checkpointCommits + deltaCommits);
    expect(checkpointCommits + deltaCommits).toBe(TOTAL_COMMANDS + 1);
    expect(headRevision).toBe(checkpointCommits + deltaCommits + 1);
  }, 30_000);
});
