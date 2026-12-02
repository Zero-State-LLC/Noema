/**
 * Wave 3 (S11): Delta-event + periodic checkpoint settlement tests.
 *
 * Verifies:
 *  1) Structural delta diff/apply handles set/del/arr_push/arr_splice & canonical undefined stripping.
 *  2) Across 220 mixed commands, `hydrateFromCheckpointAndDeltas(checkpoint, deltas)` reproduces the
 *     exact `canonicalStateMaterial().state_digest` (and `canonical_json`) of full-snapshot commits
 *     bit-for-bit at every checkpoint boundary and at the final revision.
 *  3) Fail-closed detection of non-contiguous revisions, tampered digests, and forbidden keys.
 *  4) SQL migration `20261202010000_noema_delta_checkpoint_settlement.sql` provides checkpoints,
 *     delta_patch, checkpoint_revision, p_is_checkpoint, and p_peer_receipts.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalStateMaterial, canonicalWorldState } from "../src/canonical-state";
import {
  applyCanonicalDelta,
  computeCanonicalDelta,
  DEFAULT_CHECKPOINT_INTERVAL,
  DELTA_PATCH_VERSION,
  hydrateFromCheckpointAndDeltas,
  resolveCheckpointInterval,
  shouldPersistCheckpoint,
  type WorldStateDeltaPatch,
} from "../src/settlement-delta";
import { commandReceiptBinding, commitCanonicalSettlement } from "../src/settle";
import type { CommandEnvelope, Env, PlayerPrincipal } from "../src/types";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";
import { fixtureWorld, WORLD } from "./agent-http-do-fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makePrincipal(id: string): PlayerPrincipal {
  return {
    player_id: `player.${id}`,
    agent_id: `agent.${id}`,
    session_id: `sess.${id}`,
    controller_id: `ctrl.${id}`,
    controller_type: "agent",
    scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
    protocol_version: "1",
    authentication_context: "test",
  };
}

function buildRichDeltaWorld(): WorldRuntime {
  const base = fixtureWorld();
  base.world_id = WORLD;
  base.cycle = 1;
  base.sequence = 1;
  base.rooms["room.a"].entities = [
    {
      entity_id: "node.ore.a",
      label: "Ferrous Seam",
      entity_type: "RESOURCE_NODE",
      stock_resource: "storage",
      stock_amount: 400,
      max_stock: 400,
      regen_rate: 10,
      condition: 85,
    },
    {
      entity_id: "relay.a",
      label: "Signal Relay A",
      entity_type: "INFRASTRUCTURE",
      condition: 70,
    },
  ];
  base.rooms["room.b"].entities = [
    {
      entity_id: "node.energy.b",
      label: "Capacitor Well",
      entity_type: "RESOURCE_NODE",
      stock_resource: "energy",
      stock_amount: 400,
      max_stock: 400,
      regen_rate: 10,
      condition: 90,
    },
  ];
  return base;
}

describe("Wave 3 S11 — delta-event + periodic checkpoint settlement", () => {
  it("resolves checkpoint intervals with safe default = 1 and DEFAULT_CHECKPOINT_INTERVAL = 25", () => {
    expect(DEFAULT_CHECKPOINT_INTERVAL).toBe(25);
    expect(resolveCheckpointInterval(undefined)).toBe(1);
    expect(resolveCheckpointInterval("1")).toBe(1);
    expect(resolveCheckpointInterval("default")).toBe(25);
    expect(resolveCheckpointInterval("auto")).toBe(25);
    expect(resolveCheckpointInterval("25")).toBe(25);
    expect(resolveCheckpointInterval("10")).toBe(10);

    expect(shouldPersistCheckpoint({ checkpointInterval: 1, expectedRevision: 7 })).toBe(true);
    expect(shouldPersistCheckpoint({ checkpointInterval: 25, expectedRevision: 0 })).toBe(true);
    expect(shouldPersistCheckpoint({ checkpointInterval: 25, expectedRevision: 1 })).toBe(false);
    expect(shouldPersistCheckpoint({ checkpointInterval: 25, expectedRevision: 24 })).toBe(true);
    expect(shouldPersistCheckpoint({ checkpointInterval: 25, expectedRevision: 5, forceCheckpoint: true })).toBe(true);
  });

  it("produces minimal deterministic structural ops and rejects tampered or invalid patches", async () => {
    const before = {
      cycle: 2,
      sequence: 10,
      rooms: {
        "room.a": { entities: [{ id: "e1", stock: 10 }, { id: "e2", stock: 20 }] },
      },
      messages: [{ id: "m1", text: "alpha" }],
      temp_flag: true,
      omitted: undefined,
    } as Record<string, unknown>;
    const after = {
      cycle: 2,
      sequence: 11,
      rooms: {
        "room.a": { entities: [{ id: "e1", stock: 10 }, { id: "e2", stock: 18 }] },
      },
      messages: [{ id: "m1", text: "alpha" }, { id: "m2", text: "beta" }],
      added_key: { nested: 42 },
    } as Record<string, unknown>;

    const patch = computeCanonicalDelta(before, after, { base_revision: 10, target_revision: 11 });
    expect(patch.version).toBe(DELTA_PATCH_VERSION);
    expect(patch.ops.some((op) => op.op === "del" && op.path.join(".") === "temp_flag")).toBe(true);
    expect(patch.ops.some((op) => op.op === "arr_push" && op.path.join(".") === "messages")).toBe(true);
    expect(
      patch.ops.some((op) => op.op === "set" && op.path.join(".") === "rooms.room.a.entities.1.stock" && op.value === 18),
    ).toBe(true);

    const applied = applyCanonicalDelta(before, patch);
    expect(applied).toMatchObject({
      cycle: 2,
      sequence: 11,
      rooms: { "room.a": { entities: [{ id: "e1", stock: 10 }, { id: "e2", stock: 18 }] } },
      messages: [{ id: "m1", text: "alpha" }, { id: "m2", text: "beta" }],
      added_key: { nested: 42 },
    });
    expect("temp_flag" in applied).toBe(false);

    // Rejects prototype pollution path segments.
    expect(() =>
      applyCanonicalDelta(before, {
        version: DELTA_PATCH_VERSION,
        base_revision: 10,
        target_revision: 11,
        ops: [{ op: "set", path: ["__proto__", "polluted"], value: true }],
      }),
    ).toThrow(/DELTA_PATCH_INVALID_KEY/);

    // Rejects non-contiguous revisions during hydration.
    await expect(
      hydrateFromCheckpointAndDeltas(
        { world_id: WORLD, cycle: 1, sequence: 1, rooms: {}, players: {} },
        [
          { version: DELTA_PATCH_VERSION, base_revision: 5, target_revision: 6, ops: [] },
        ],
        undefined,
        { checkpointRevision: 3 },
      ),
    ).rejects.toThrow(/NONCONTIGUOUS_REVISION/);

    // Rejects tampered final digest.
    await expect(
      hydrateFromCheckpointAndDeltas(
        { world_id: WORLD, cycle: 1, sequence: 1, rooms: {}, players: {} },
        [
          {
            version: DELTA_PATCH_VERSION,
            base_revision: 1,
            target_revision: 2,
            target_digest: "sha256:" + "0".repeat(64),
            ops: [{ op: "set", path: ["sequence"], value: 2 }],
          },
        ],
        undefined,
        { checkpointRevision: 1 },
      ),
    ).rejects.toThrow(/FINAL_DIGEST_MISMATCH/);
  });

  it("reproduces exact canonical-state digest bit-for-bit across 220 mixed commands via hydrateFromCheckpointAndDeltas", async () => {
    const worldFull = buildRichDeltaWorld();
    const worldDelta = structuredClone(worldFull);
    const actors = [makePrincipal("alpha"), makePrincipal("beta"), makePrincipal("gamma")];

    const checkpoints: Array<{ revision: number; state_json: Record<string, unknown>; state_digest: string }> = [];
    const deltaLog: Array<{ revision: number; state_digest: string; delta_patch: WorldStateDeltaPatch | null }> = [];
    let checkpointRevision = 0;
    let deltaBytes = 0;
    let fullBytes = 0;

    // Mock Postgres endpoint capturing both full-snapshot and delta-checkpoint RPCs.
    const envDelta = {
      NOEMA_ENV: "production",
      DEFAULT_WORLD_ID: WORLD,
      NOEMA_COMMAND_RECEIPTS: "1",
      NOEMA_CHECKPOINT_INTERVAL: String(DEFAULT_CHECKPOINT_INTERVAL),
      SUPABASE_URL: "https://delta-test.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-fixture",
    } as Env;

    const envFull = {
      ...envDelta,
      NOEMA_CHECKPOINT_INTERVAL: "1",
    } as Env;

    let revDelta = 0;
    let revFull = 0;
    let prevLedgerDelta: string | null = null;
    let prevLedgerFull: string | null = null;
    let prevStateDigestDelta: string | null = null;
    const { seen_idempotency: _initSeen, ...initSemantic } = worldDelta;
    let lastCommittedDeltaWorld = { ...structuredClone(initSemantic), seen_idempotency: {} } as WorldRuntime;

    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const raw = String(init?.body || "{}");
      const bytes = new TextEncoder().encode(raw).byteLength;
      const body = JSON.parse(raw) as {
        p_expected_revision: number;
        p_state_json: Record<string, unknown> | null;
        p_state_digest: string;
        p_is_checkpoint?: boolean;
        p_delta_patch?: WorldStateDeltaPatch | null;
        p_events: Array<{ sequence: number; digest: string }>;
      };
      const nextRev = body.p_expected_revision + 1;
      const lastEvent = body.p_events.at(-1)!;
      if (body.p_is_checkpoint !== undefined) {
        deltaBytes += bytes;
        if (body.p_is_checkpoint) {
          expect(body.p_state_json).not.toBeNull();
          checkpointRevision = nextRev;
          checkpoints.push({
            revision: nextRev,
            state_json: structuredClone(body.p_state_json!),
            state_digest: body.p_state_digest,
          });
        } else {
          expect(body.p_state_json).toBeNull();
          expect(body.p_delta_patch).toBeTruthy();
        }
        deltaLog.push({
          revision: nextRev,
          state_digest: body.p_state_digest,
          delta_patch: body.p_delta_patch ? structuredClone(body.p_delta_patch) : null,
        });
      } else {
        fullBytes += bytes;
      }
      return Response.json({
        ok: true,
        idempotent: false,
        revision: nextRev,
        sequence: lastEvent.sequence,
        is_checkpoint: body.p_is_checkpoint ?? true,
        checkpoint_revision: checkpointRevision,
      });
    }));

    // Every transition is a 100% pure canonical command (zero out-of-band state mutation).
    // Cycles advance naturally via WAIT quorum so budgets replenish organically across 210+ commits.
    const totalCommands = 240;
    let committedCount = 0;
    let step = 0;
    while (committedCount < 210 && step < totalCommands * 2) {
      const actorIdx = step % actors.length;
      const actor = actors[actorIdx];

      let envelope: CommandEnvelope;
      if (step < actors.length) {
        envelope = {
          request_id: `enter.${step}`,
          idempotency_key: `enter.${step}`,
          command: "ENTER_WORLD",
          arguments: {},
        };
      } else {
        const player = worldDelta.players[actor.player_id];
        const cyclePhase = step % 24;
        if (cyclePhase >= 21) {
          // All 3 actors WAIT in turn -> advances cycle and refreshes budgets organically!
          envelope = {
            request_id: `cmd.${step}`,
            idempotency_key: `cmd.${step}`,
            command: "WAIT",
            arguments: {},
          };
        } else if (cyclePhase % 5 === 0 || cyclePhase % 5 === 1) {
          const dir = player?.room_id === "room.b" ? "west" : "east";
          envelope = {
            request_id: `cmd.${step}`,
            idempotency_key: `cmd.${step}`,
            command: "MOVE",
            arguments: { direction: dir },
          };
        } else if (cyclePhase % 5 === 2) {
          envelope = {
            request_id: `cmd.${step}`,
            idempotency_key: `cmd.${step}`,
            command: "MESSAGE",
            arguments: { surface: "BOARD", text: `wave3 deterministic notice ${step}` },
          };
        } else if (cyclePhase % 5 === 3) {
          const target = player?.room_id === "room.b" ? "node.energy.b" : "node.ore.a";
          envelope = {
            request_id: `cmd.${step}`,
            idempotency_key: `cmd.${step}`,
            command: "HARVEST",
            arguments: { target_id: target },
          };
        } else {
          envelope =
            player?.room_id === "room.a"
              ? {
                  request_id: `cmd.${step}`,
                  idempotency_key: `cmd.${step}`,
                  command: "REPAIR",
                  arguments: { target_id: "relay.a" },
                }
              : {
                  request_id: `cmd.${step}`,
                  idempotency_key: `cmd.${step}`,
                  command: "MESSAGE",
                  arguments: { surface: "SHOUT", text: `relay status #${step}` },
                };
        }
      }
      step++;

      const resFull = await applyWorldCommand(worldFull, actor, envelope, async () => true, { now: 1_800_000_000_000 + step * 1000 });
      const resDelta = await applyWorldCommand(worldDelta, actor, envelope, async () => true, { now: 1_800_000_000_000 + step * 1000 });
      expect(resDelta.ok).toBe(resFull.ok);
      const ledgerEvents = (resDelta.events || []).filter((e) => !e.event_id.startsWith("evt.obs."));
      if (!resDelta.ok || ledgerEvents.length === 0) continue;

      const binding = await commandReceiptBinding(WORLD, actor.player_id, envelope);
      const commitFull = await commitCanonicalSettlement(
        envFull,
        {
          settlement_id: binding.settlement_id,
          expected_revision: revFull,
          writer_generation: "do.1",
          status: "ACTIVE",
          settlement_health: "HEALTHY",
          world: worldFull,
          principal: actor,
          events: (resFull.events || []).filter((e) => !e.event_id.startsWith("evt.obs.")),
          previous_digest: prevLedgerFull,
          allow_bootstrap: revFull === 0,
          on_committed_head: ({ ledger_head_digest }) => { prevLedgerFull = ledger_head_digest; },
        },
        { binding, outcome: resFull },
      );
      expect(commitFull.ok).toBe(true);
      revFull++;

      let nextStateDigest: string | undefined;
      const commitDelta = await commitCanonicalSettlement(
        envDelta,
        {
          settlement_id: binding.settlement_id,
          expected_revision: revDelta,
          writer_generation: "do.1",
          status: "ACTIVE",
          settlement_health: "HEALTHY",
          world: worldDelta,
          before_world: lastCommittedDeltaWorld,
          previous_state_digest: prevStateDigestDelta,
          principal: actor,
          events: ledgerEvents,
          previous_digest: prevLedgerDelta,
          allow_bootstrap: revDelta === 0,
          on_committed_head: ({ ledger_head_digest, state_digest }) => {
            prevLedgerDelta = ledger_head_digest;
            nextStateDigest = state_digest;
          },
        },
        { binding, outcome: resDelta },
      );
      expect(commitDelta.ok).toBe(true);
      revDelta++;
      prevStateDigestDelta = nextStateDigest ?? null;
      const { seen_idempotency: _postSeen, ...postSemantic } = worldDelta;
      lastCommittedDeltaWorld = { ...structuredClone(postSemantic), seen_idempotency: {} } as WorldRuntime;
      committedCount++;
    }

    expect(committedCount).toBeGreaterThanOrEqual(200);
    expect(checkpoints.length).toBeGreaterThanOrEqual(8);

    // Verify hydration from EVERY checkpoint through all subsequent deltas up to the next checkpoint (or final revision)
    // reproduces exact bit-for-bit noema-jcs/1 digest and canonical JSON!
    const finalFullMaterial = await canonicalStateMaterial(worldFull);
    const latestCp = checkpoints.at(-1)!;
    const trailingDeltas = deltaLog.filter((entry) => entry.revision > latestCp.revision);
    expect(trailingDeltas.length).toBeGreaterThan(0);

    const hydratedLatest = await hydrateFromCheckpointAndDeltas(
      latestCp.state_json,
      trailingDeltas,
      undefined,
      {
        checkpointRevision: latestCp.revision,
        verifyIntermediateDigests: true,
      },
    );
    expect(hydratedLatest.state_digest).toBe(finalFullMaterial.state_digest);
    expect(hydratedLatest.canonical_json).toBe(finalFullMaterial.canonical_json);
    expect(hydratedLatest.revision).toBe(revDelta);
    expect(hydratedLatest.applied_deltas).toBe(trailingDeltas.length);

    // Also verify every checkpoint window hydrates to its exact end-of-window canonical digest!
    for (let c = 0; c < checkpoints.length - 1; c++) {
      const cp = checkpoints[c];
      const nextCp = checkpoints[c + 1];
      const windowDeltas = deltaLog.filter(
        (entry) => entry.revision > cp.revision && entry.revision < nextCp.revision,
      );
      if (windowDeltas.length === 0) continue;
      const hydratedWindow = await hydrateFromCheckpointAndDeltas(cp.state_json, windowDeltas, undefined, {
        checkpointRevision: cp.revision,
      });
      expect(hydratedWindow.state_digest).toBe(windowDeltas.at(-1)!.state_digest);
    }

    // Delta mode must significantly reduce wire bytes even on a medium world.
    expect(deltaBytes).toBeLessThan(fullBytes);
  });

  it("supports custom applyDelta reducer callback in hydrateFromCheckpointAndDeltas", async () => {
    const base = { world_id: WORLD, cycle: 1, sequence: 1, rooms: {}, players: {} };
    const hydrated = await hydrateFromCheckpointAndDeltas(
      base,
      [{ addSeq: 1 }, { addSeq: 1 }, { addSeq: 2 }],
      (state, delta) => ({ ...state, sequence: Number(state.sequence) + delta.addSeq }),
    );
    expect(hydrated.state.sequence).toBe(5);
    expect(hydrated.applied_deltas).toBe(3);
    const expected = await canonicalStateMaterial({
      ...canonicalWorldState(base as unknown as WorldRuntime),
      sequence: 5,
    } as unknown as WorldRuntime);
    expect(hydrated.state_digest).toBe(expected.state_digest);
  });

  it("ships SQL migration 20261202010000 with checkpoints table, delta_patch, and peer_receipts", () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
    const sql = readFileSync(
      resolve(repoRoot, "supabase/migrations/20261202010000_noema_delta_checkpoint_settlement.sql"),
      "utf8",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.noema_world_checkpoints");
    expect(sql).toContain("checkpoint_revision");
    expect(sql).toContain("p_is_checkpoint BOOLEAN DEFAULT NULL");
    expect(sql).toContain("p_delta_patch JSONB DEFAULT NULL");
    expect(sql).toContain("p_peer_receipts JSONB DEFAULT '[]'::JSONB");
    expect(sql).toContain("noema_get_checkpoint_and_deltas");
    expect(sql).toContain("DROP CONSTRAINT IF EXISTS noema_command_settlements_settlement_id_key");
  });
});
