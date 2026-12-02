/**
 * Wave 3 (S12): Co-resolved tempo peer durable SQL receipts.
 *
 * Verifies:
 *  1) Multi-agent quorum-resolved tempo batches populate `p_peer_receipts` on
 *     `noema_commit_command_settlement` with exact actor_id, idempotency_key,
 *     intent_digest, and outcome for EVERY co-resolved peer actor.
 *  2) After a subsequent batch replaces `last_accepted_snapshot` AND a full cold
 *     DO restart drops DO-local replay caches, every co-resolved actor still replays
 *     its exact committed outcome directly from durable SQL receipts (no COMMAND_RECEIPT_MISSING!).
 *  3) Retrying a co-resolved peer key with a mutated intent fails closed with IDEMPOTENCY_CONFLICT.
 *  4) Alarm-resolved multi-agent tempo batches with receipts enabled also persist durable
 *     SQL receipts for every settled peer actor atomically.
 *  5) `buildPeerCommandReceipts` deduplicates, excludes the primary actor, and skips failed outcomes.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { pinPlayerTempo } from "../src/player-tempo";
import {
  buildPeerCommandReceipts,
  canonicalizePeerReceipts,
  commandReceiptBinding,
  commitCanonicalSettlement,
  configureWorldHeadReadForTests,
  peerReceiptsBindingDigest,
  settlementRequestBindingDigest,
  type PeerCommandReceipt,
} from "../src/settle";
import type { CommandEnvelope, CommandResult, Env, PlayerPrincipal } from "../src/types";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type StoredSqlReceipt = {
  world_id: string;
  actor_id: string;
  idempotency_key: string;
  intent_digest: string;
  settlement_id: string;
  revision: number;
  sequence: number;
  outcome: CommandResult;
};

/**
 * In-memory Postgres simulator implementing 20261202010000 `noema_commit_command_settlement`
 * and `noema_get_command_settlement` semantics (including atomic `p_peer_receipts` persistence
 * and `IDEMPOTENCY_CONFLICT` protection).
 */
function createPeerReceiptSqlSimulator(seed: WorldRuntime) {
  let head = {
    world_id: seed.world_id,
    sequence: seed.sequence,
    cycle: seed.cycle,
    revision: 0,
    checkpoint_revision: 0,
    writer_generation: "do.1",
    status: "ACTIVE",
    settlement_health: "HEALTHY",
    ledger_head_digest: null as string | null,
    state_json: structuredClone(seed) as WorldRuntime,
  };
  const receipts = new Map<string, StoredSqlReceipt>();
  const commitCalls: Array<{
    rpc: string;
    primary_actor: string;
    settlement_id: string;
    peer_receipts: PeerCommandReceipt[];
  }> = [];

  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/noema_world_heads") {
      const { state_json: _state, ...fence } = head;
      return Response.json([url.searchParams.get("select")?.endsWith(",state_json") ? head : fence]);
    }
    const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
    if (url.pathname === "/rest/v1/rpc/noema_get_command_settlement") {
      const scope = JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]);
      const found = receipts.get(scope);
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
    const rpc = url.pathname.slice("/rest/v1/rpc/".length);
    const events = body.p_events as Array<{ sequence: number; digest: string }>;
    const last = events.at(-1)!;
    const stateJson = (body.p_state_json as WorldRuntime | null) ?? head.state_json;
    const nextRevision = head.revision + 1;
    const peerReceipts = Array.isArray(body.p_peer_receipts)
      ? (body.p_peer_receipts as PeerCommandReceipt[])
      : [];

    // Atomic validation of primary + peer receipts before committing state (mirrors Postgres txn rollback).
    const staged: Array<[string, StoredSqlReceipt]> = [];
    if (rpc === "noema_commit_command_settlement") {
      const primaryScope = JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]);
      staged.push([
        primaryScope,
        {
          world_id: String(body.p_world_id),
          actor_id: String(body.p_actor_id),
          idempotency_key: String(body.p_idempotency_key),
          intent_digest: String(body.p_intent_digest),
          settlement_id: String(body.p_settlement_id),
          revision: nextRevision,
          sequence: last.sequence,
          outcome: structuredClone(body.p_outcome as CommandResult),
        },
      ]);
      for (const peer of peerReceipts) {
        if (!peer.actor_id || !peer.idempotency_key || !/^sha256:[0-9a-f]{64}$/.test(peer.intent_digest)) {
          return Response.json({ code: "P0001", message: "INVALID_COMMAND_RECEIPT" }, { status: 400 });
        }
        if (!peer.outcome || peer.outcome.ok !== true) {
          return Response.json({ code: "P0001", message: "INVALID_COMMAND_OUTCOME" }, { status: 400 });
        }
        const peerScope = JSON.stringify([body.p_world_id, peer.actor_id, peer.idempotency_key]);
        const existing = receipts.get(peerScope);
        if (existing) {
          if (existing.intent_digest !== peer.intent_digest) {
            return Response.json({ code: "P0001", message: "IDEMPOTENCY_CONFLICT" }, { status: 409 });
          }
          continue;
        }
        staged.push([
          peerScope,
          {
            world_id: String(body.p_world_id),
            actor_id: peer.actor_id,
            idempotency_key: peer.idempotency_key,
            intent_digest: peer.intent_digest,
            settlement_id: String(body.p_settlement_id),
            revision: nextRevision,
            sequence: last.sequence,
            outcome: structuredClone(peer.outcome),
          },
        ]);
      }
    }

    head = {
      ...head,
      sequence: last.sequence,
      cycle: stateJson.cycle,
      revision: nextRevision,
      checkpoint_revision: body.p_state_json ? nextRevision : head.checkpoint_revision,
      ledger_head_digest: last.digest,
      state_json: structuredClone(stateJson),
    };
    for (const [scope, rec] of staged) receipts.set(scope, rec);
    commitCalls.push({
      rpc,
      primary_actor: String(body.p_actor_id || ""),
      settlement_id: String(body.p_settlement_id || ""),
      peer_receipts: structuredClone(peerReceipts),
    });

    return Response.json({
      ok: true,
      idempotent: false,
      revision: head.revision,
      sequence: head.sequence,
      is_checkpoint: body.p_state_json !== null,
      checkpoint_revision: head.checkpoint_revision,
    });
  });

  return { fetchMock, receipts, commitCalls, getHead: () => head };
}

describe("Wave 3 S12 — co-resolved tempo peer durable SQL receipts", () => {
  it("populates durable SQL peer receipts for every co-resolved actor in a 4-agent quorum tempo batch and replays after cold DO restart", async () => {
    const clock = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(clock);
    configureWorldHeadReadForTests({ now: () => 0, random: () => 1 });

    const seed = fixtureWorld();
    const actors: PlayerPrincipal[] = ["a", "b", "c", "d"].map((id) => ({
      player_id: `player.${id}`,
      agent_id: `agent.${id}`,
      session_id: `sess.${id}`,
      controller_id: `ctrl.${id}`,
      controller_type: "agent",
      protocol_version: "1",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      authentication_context: "test",
    }));

    for (const actor of actors) {
      const entered = await applyWorldCommand(
        seed,
        actor,
        { request_id: `enter.${actor.player_id}`, command: "ENTER_WORLD", arguments: {} },
        async () => true,
      );
      expect(entered.ok).toBe(true);
    }
    expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: clock, reason: "wave3 peer receipts" }).ok).toBe(true);

    const h = harness(seed);
    Object.assign(h.env, {
      SUPABASE_URL: "https://peer-receipts.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "inert-fixture",
      NOEMA_COMMAND_RECEIPTS: "1",
    });

    const sql = createPeerReceiptSqlSimulator(seed);
    vi.stubGlobal("fetch", sql.fetchMock);

    const tokens = await Promise.all(
      actors.map(async (actor) => (await mintControllerToken(h.env, {
        handle: actor.player_id,
        controllerType: "agent",
        playerId: actor.player_id,
      })).access_token),
    );

    const envelopes: CommandEnvelope[] = actors.map((actor, idx) => ({
      request_id: `batch1.req.${idx}`,
      idempotency_key: `batch1.key.${actor.player_id}`,
      command: idx % 2 === 0 ? "MOVE" : "MESSAGE",
      arguments:
        idx % 2 === 0
          ? { target_id: "east" }
          : { surface: "SHOUT", text: `hello from ${actor.player_id}` },
      world_id: seed.world_id,
    }));

    const send = async (idx: number, envl: CommandEnvelope = envelopes[idx]) =>
      (await h.hit("/v1/command", envl as unknown as Record<string, unknown>, tokens[idx])).json() as Promise<CommandResult>;

    // First 3 actors are admitted into COLLECT; 4th triggers participant quorum resolution!
    expect((await send(0)).ok).toBe(true);
    expect((await send(1)).ok).toBe(true);
    expect((await send(2)).ok).toBe(true);
    expect(sql.commitCalls).toHaveLength(0);

    const triggerRes = await send(3);
    expect(triggerRes.ok).toBe(true);
    expect(sql.commitCalls).toHaveLength(1);
    expect(sql.commitCalls[0].rpc).toBe("noema_commit_command_settlement");
    expect(sql.commitCalls[0].primary_actor).toBe("player.d");
    expect(sql.commitCalls[0].peer_receipts).toHaveLength(3);

    // Verify EVERY co-resolved actor got an exact durable SQL receipt matching its command key & intent digest.
    for (let i = 0; i < actors.length; i++) {
      const expectedBinding = await commandReceiptBinding(seed.world_id, actors[i].player_id, envelopes[i]);
      const scope = JSON.stringify([seed.world_id, expectedBinding.actor_id, expectedBinding.idempotency_key]);
      const stored = sql.receipts.get(scope);
      expect(stored, `missing SQL receipt for ${actors[i].player_id}`).toBeDefined();
      expect(stored!.actor_id).toBe(expectedBinding.actor_id);
      expect(stored!.idempotency_key).toBe(expectedBinding.idempotency_key);
      expect(stored!.intent_digest).toBe(expectedBinding.intent_digest);
      expect(stored!.settlement_id).toBe(sql.commitCalls[0].settlement_id);
      expect(stored!.outcome.ok).toBe(true);
    }

    // Advance into a second tempo batch so `last_accepted_snapshot` is completely replaced, then cold-restart DO!
    vi.mocked(Date.now).mockReturnValue(clock + 10_001);
    await h.runAlarm();
    const batch2Envelopes: CommandEnvelope[] = actors.map((actor, idx) => ({
      request_id: `batch2.req.${idx}`,
      idempotency_key: `batch2.key.${actor.player_id}`,
      command: "LOOK",
      arguments: {},
      world_id: seed.world_id,
    }));
    // Submit a mutating batch2 to force commit #2 and overwrite last_accepted_snapshot.
    const batch2Move: CommandEnvelope[] = actors.map((actor, idx) => ({
      request_id: `batch2.move.${idx}`,
      idempotency_key: `batch2.move.${actor.player_id}`,
      command: "MESSAGE",
      arguments: { surface: "BOARD", text: `batch2 ping ${idx}` },
      world_id: seed.world_id,
    }));
    void batch2Envelopes;
    for (let i = 0; i < actors.length; i++) {
      expect((await send(i, batch2Move[i])).ok).toBe(true);
    }
    expect(sql.commitCalls).toHaveLength(2);

    // Cold restart DO (drops all in-memory caches) and replay EVERY actor's batch1 command!
    h.restart();
    for (let i = 0; i < actors.length; i++) {
      const replay = await send(i, { ...envelopes[i], request_id: `retry.batch1.${i}` });
      expect(replay.ok).toBe(true);
      const scope = JSON.stringify([seed.world_id, actors[i].player_id, envelopes[i].idempotency_key]);
      expect(replay).toEqual(sql.receipts.get(scope)!.outcome);
    }
    // Zero new commits occurred on replay!
    expect(sql.commitCalls).toHaveLength(2);

    // Changed intent on a co-resolved peer's key fails closed with IDEMPOTENCY_CONFLICT!
    const conflict = await send(0, { ...envelopes[0], request_id: "conflict.a", arguments: { target_id: "west" } });
    expect(conflict).toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_CONFLICT" } });
    expect(sql.commitCalls).toHaveLength(2);
  });

  it("persists durable SQL peer receipts for alarm-resolved multi-agent tempo batches", async () => {
    const clock = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(clock);
    configureWorldHeadReadForTests({ now: () => 0, random: () => 1 });

    const seed = fixtureWorld();
    const actors: PlayerPrincipal[] = ["a", "b", "idle"].map((id) => ({
      player_id: `player.${id}`,
      agent_id: `agent.${id}`,
      session_id: `sess.${id}`,
      controller_id: `ctrl.${id}`,
      controller_type: "agent",
      protocol_version: "1",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      authentication_context: "test",
    }));
    for (const actor of actors) {
      expect(
        (await applyWorldCommand(seed, actor, { request_id: `enter.${actor.player_id}`, command: "ENTER_WORLD", arguments: {} }, async () => true)).ok,
      ).toBe(true);
    }
    expect(pinPlayerTempo(seed, { mode: "OBSERVED_LIVE", now: clock, reason: "alarm peer receipts" }).ok).toBe(true);

    const h = harness(seed);
    Object.assign(h.env, {
      SUPABASE_URL: "https://peer-alarm.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "inert-fixture",
      NOEMA_COMMAND_RECEIPTS: "1",
    });

    const sql = createPeerReceiptSqlSimulator(seed);
    vi.stubGlobal("fetch", sql.fetchMock);

    const tokens = await Promise.all(
      actors.slice(0, 2).map(async (actor) => (await mintControllerToken(h.env, {
        handle: actor.player_id,
        controllerType: "agent",
        playerId: actor.player_id,
      })).access_token),
    );
    const envelopes: CommandEnvelope[] = [0, 1].map((idx) => ({
      request_id: `alarm.req.${idx}`,
      idempotency_key: `alarm.key.${idx}`,
      command: "MOVE",
      arguments: { target_id: "east" },
      world_id: seed.world_id,
    }));

    // Only 2 of 3 players submit; quorum not reached -> alarm resolves both!
    expect(((await (await h.hit("/v1/command", envelopes[0] as unknown as Record<string, unknown>, tokens[0])).json()) as CommandResult).ok).toBe(true);
    expect(((await (await h.hit("/v1/command", envelopes[1] as unknown as Record<string, unknown>, tokens[1])).json()) as CommandResult).ok).toBe(true);
    expect(sql.commitCalls).toHaveLength(0);

    vi.mocked(Date.now).mockReturnValue(clock + 20_001);
    await h.runAlarm();

    expect(sql.commitCalls).toHaveLength(1);
    expect(sql.commitCalls[0].rpc).toBe("noema_commit_command_settlement");
    expect(sql.commitCalls[0].peer_receipts).toHaveLength(1);

    // Cold restart DO and verify BOTH players replay cleanly from durable SQL receipts!
    h.restart();
    for (let i = 0; i < 2; i++) {
      const replay = await (await h.hit("/v1/command", envelopes[i] as unknown as Record<string, unknown>, tokens[i])).json() as CommandResult;
      expect(replay.ok).toBe(true);
      const expectedBinding = await commandReceiptBinding(seed.world_id, actors[i].player_id, envelopes[i]);
      const stored = sql.receipts.get(JSON.stringify([seed.world_id, expectedBinding.actor_id, expectedBinding.idempotency_key]));
      expect(stored).toBeDefined();
      expect(stored!.intent_digest).toBe(expectedBinding.intent_digest);
      expect(replay).toEqual(stored!.outcome);
    }
    expect(sql.commitCalls).toHaveLength(1);
  });

  it("buildPeerCommandReceipts excludes primary actor, deduplicates keys, and filters failed outcomes", async () => {
    const envlA: CommandEnvelope = { request_id: "req.a", idempotency_key: "key.a", command: "MOVE", arguments: { direction: "east" } };
    const envlB: CommandEnvelope = { request_id: "req.b", idempotency_key: "key.b", command: "MOVE", arguments: { direction: "west" } };
    const envlFail: CommandEnvelope = { request_id: "req.f", idempotency_key: "key.f", command: "MOVE", arguments: { direction: "nowhere" } };
    const bindingA = await commandReceiptBinding("world.test", "player.a", envlA);
    const bindingB = await commandReceiptBinding("world.test", "player.b", envlB);

    const peers = await buildPeerCommandReceipts("world.test", bindingA, [
      { player_id: "player.a", idempotency_key: "key.a", receipt_intent_digest: bindingA.intent_digest, envelope: envlA, result: { ok: true, request_id: "req.a" } },
      { player_id: "player.b", idempotency_key: "key.b", envelope: envlB, result: { ok: true, request_id: "req.b" } },
      { player_id: "player.b", idempotency_key: "key.b", envelope: envlB, result: { ok: true, request_id: "req.b" } },
      { player_id: "player.f", idempotency_key: "key.f", envelope: envlFail, result: { ok: false, request_id: "req.f", error: { code: "NO_EXIT", message: "no exit" } } },
    ]);

    expect(peers).toHaveLength(1);
    expect(peers[0]).toEqual({
      actor_id: "player.b",
      idempotency_key: "key.b",
      intent_digest: bindingB.intent_digest,
      outcome: { ok: true, request_id: "req.b" },
    });
  });

  it("binds canonicalized peer_receipts into request_binding_digest and rejects retries with a different peer set", async () => {
    const peerA: PeerCommandReceipt = {
      actor_id: "player.alpha",
      idempotency_key: "k.alpha",
      intent_digest: "sha256:" + "1".repeat(64),
      outcome: { ok: true, request_id: "req.alpha" },
    };
    const peerB: PeerCommandReceipt = {
      actor_id: "player.beta",
      idempotency_key: "k.beta",
      intent_digest: "sha256:" + "2".repeat(64),
      outcome: { ok: true, request_id: "req.beta" },
    };
    const peerC: PeerCommandReceipt = {
      actor_id: "player.gamma",
      idempotency_key: "k.gamma",
      intent_digest: "sha256:" + "3".repeat(64),
      outcome: { ok: true, request_id: "req.gamma" },
    };

    // Permutation-invariant canonicalization and digest
    expect(canonicalizePeerReceipts([peerB, peerA]).map((p) => p.actor_id)).toEqual([
      "player.alpha",
      "player.beta",
    ]);
    const digestAB = await peerReceiptsBindingDigest([peerA, peerB]);
    const digestBA = await peerReceiptsBindingDigest([peerB, peerA]);
    const digestAOnly = await peerReceiptsBindingDigest([peerA]);
    const digestAC = await peerReceiptsBindingDigest([peerA, peerC]);
    const digestEmpty = await peerReceiptsBindingDigest([]);
    expect(digestAB).toBe(digestBA);
    expect(digestAB).not.toBe(digestAOnly);
    expect(digestAB).not.toBe(digestAC);
    expect(digestAB).not.toBe(digestEmpty);

    const reqBase = {
      world_id: "world.bind.test",
      expected_revision: 0,
      writer_generation: "do.1",
      genesis_id: null,
      status: "ACTIVE",
      settlement_health: "HEALTHY",
      state_digest: "sha256:" + "9".repeat(64),
      events: [{ event_id: "evt.1", sequence: 1, digest: "sha256:" + "8".repeat(64) }],
    };
    const reqDigestAB = await settlementRequestBindingDigest({ ...reqBase, peer_receipts: [peerA, peerB] });
    const reqDigestBA = await settlementRequestBindingDigest({ ...reqBase, peer_receipts: [peerB, peerA] });
    const reqDigestAC = await settlementRequestBindingDigest({ ...reqBase, peer_receipts: [peerA, peerC] });
    expect(reqDigestAB).toBe(reqDigestBA);
    expect(reqDigestAB).not.toBe(reqDigestAC);

    // End-to-end replay check against a mock SQL server enforcing 20261202030000 peer-receipt binding!
    const storedByScope = new Map<
      string,
      { intent_digest: string; peer_binding: string; revision: number; sequence: number; outcome: CommandResult }
    >();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}")) as {
          p_world_id: string;
          p_actor_id: string;
          p_idempotency_key: string;
          p_intent_digest: string;
          p_outcome: CommandResult;
          p_peer_receipts?: PeerCommandReceipt[];
          p_expected_revision: number;
          p_events: Array<{ sequence: number }>;
        };
        const scope = JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]);
        const incomingPeerBinding = await peerReceiptsBindingDigest(body.p_peer_receipts || []);
        const existing = storedByScope.get(scope);
        if (existing) {
          if (existing.intent_digest !== body.p_intent_digest || existing.peer_binding !== incomingPeerBinding) {
            return Response.json({ code: "P0001", message: "IDEMPOTENCY_CONFLICT" }, { status: 409 });
          }
          return Response.json({
            ok: true,
            idempotent: true,
            revision: existing.revision,
            sequence: existing.sequence,
            outcome: existing.outcome,
          });
        }
        const rev = body.p_expected_revision + 1;
        const seq = body.p_events.at(-1)!.sequence;
        storedByScope.set(scope, {
          intent_digest: body.p_intent_digest,
          peer_binding: incomingPeerBinding,
          revision: rev,
          sequence: seq,
          outcome: body.p_outcome,
        });
        return Response.json({ ok: true, idempotent: false, revision: rev, sequence: seq });
      }),
    );

    const world = fixtureWorld();
    const principal: PlayerPrincipal = {
      player_id: "player.primary",
      agent_id: "agent.primary",
      session_id: "sess.primary",
      controller_id: "ctrl.primary",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "test",
    };
    const binding = await commandReceiptBinding(world.world_id, principal.player_id, {
      request_id: "req.bind.1",
      idempotency_key: "key.bind.1",
      command: "WAIT",
      arguments: {},
    });
    const env = {
      SUPABASE_URL: "https://peer-binding.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
    } as Env;
    const baseInput = {
      settlement_id: binding.settlement_id,
      expected_revision: 0,
      writer_generation: "do.1",
      status: "ACTIVE",
      settlement_health: "HEALTHY",
      world,
      principal,
      events: [
        {
          event_id: "evt.bind.1",
          event_type: "WAIT",
          sequence: 1,
          payload: {},
        },
      ],
      previous_digest: null,
      allow_bootstrap: true,
    };

    let reportedPeerDigest: string | undefined;
    let reportedReqDigest: string | undefined;
    const first = await commitCanonicalSettlement(
      env,
      {
        ...baseInput,
        on_committed_head: ({ peer_receipts_digest, request_binding_digest }) => {
          reportedPeerDigest = peer_receipts_digest;
          reportedReqDigest = request_binding_digest;
        },
      },
      { binding, outcome: { ok: true, request_id: "req.bind.1" }, peer_receipts: [peerB, peerA] },
    );
    expect(first.ok).toBe(true);
    expect(reportedPeerDigest).toBe(digestAB);
    expect(reportedReqDigest).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Same peer set in permuted order -> accepted as idempotent replay!
    const exactReplay = await commitCanonicalSettlement(env, baseInput, {
      binding,
      outcome: { ok: true, request_id: "req.bind.1" },
      peer_receipts: [peerA, peerB],
    });
    expect(exactReplay.ok).toBe(true);
    if (exactReplay.ok) expect(exactReplay.idempotent).toBe(true);

    // Different peer set (peerC instead of peerB, or dropped peers) -> REJECTED as IDEMPOTENCY_CONFLICT!
    const mutatedReplay = await commitCanonicalSettlement(env, baseInput, {
      binding,
      outcome: { ok: true, request_id: "req.bind.1" },
      peer_receipts: [peerA, peerC],
    });
    expect(mutatedReplay).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" });

    const droppedReplay = await commitCanonicalSettlement(env, baseInput, {
      binding,
      outcome: { ok: true, request_id: "req.bind.1" },
      peer_receipts: [],
    });
    expect(droppedReplay).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" });
  });

  it("ships forward migration 20261202030000 with CREATE OR REPLACE, duplicate index cleanup, and peer binding", () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
    const sql = readFileSync(
      resolve(repoRoot, "supabase/migrations/20261202030000_noema_wave3_hygiene_and_peer_binding.sql"),
      "utf8",
    );
    expect(sql).toContain("DROP INDEX IF EXISTS public.noema_canonical_settlements_world_rev_idx");
    expect(sql).toContain("DROP INDEX IF EXISTS public.noema_world_checkpoints_world_rev_desc_idx");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.noema_peer_receipts_binding_digest");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.noema_commit_command_settlement");
    expect(sql).toContain("peer_receipts_digest");
    expect(sql).not.toMatch(/CREATE\s+FUNCTION\s+(?!OR\s+REPLACE)/i);
  });
});
