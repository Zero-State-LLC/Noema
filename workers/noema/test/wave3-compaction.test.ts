/**
 * Wave 3 (S13): Bounded archival compaction tests.
 *
 * Verifies:
 *  1) Compacts a bloated ~10 MiB world fixture down dramatically while preserving EVERY:
 *     - Player (budgets, material_lots, trade_memory, actor_kind, entered)
 *     - Portable inventory item
 *     - Organization
 *     - Active/offered FormalAgreement
 *     - Fossilized landmark scar (`fossilized === true`)
 *  2) Bounds all high-churn archival collections to their exact caps:
 *     - Non-fossilized scars (drops strength < 0.01, caps remaining at 200 newest; mirrors co_evolution.deep_time)
 *     - institution_pulses (newest 80 + cleans orphan institution_pulse_sites)
 *     - public_social_events (newest 120)
 *     - clearing_tape (newest 200)
 *     - messages (drops expired older than window, caps newest 200)
 *     - evidence_fragments (bounded 200, prioritizes unarchived; mirrors co_evolution.deep_time)
 *  3) Never mutates the input world object in place.
 *  4) Wired safely into `NoemaWorldDO.save()` TOOBIG path: recovers from SQLITE_TOOBIG
 *     without ever deleting a Player or protected entity, records a durable operator
 *     compaction receipt (`compaction_receipts` + checkpoint `world_meta`), recomputes
 *     `state_digest`, and forces a checkpoint so cold checkpoint+delta hydration matches
 *     the live head digest.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalStateMaterial } from "../src/canonical-state";
import type { EvidenceFragment, ScarRecord } from "../src/deep-time";
import type { FormalAgreement } from "../src/diplomacy";
import type { PortableItem } from "../src/items";
import { hydrateFromCheckpointAndDeltas, type WorldStateDeltaPatch } from "../src/settlement-delta";
import type { ClearingTapeEntry } from "../src/shops";
import type { SocialEvent } from "../src/social-memory";
import type { CommandResult, Env, PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import {
  COMPACTION_RECEIPTS_STORAGE_KEY,
  compactWorldForDurability,
  DEFAULT_MAX_CLEARING_TAPE,
  DEFAULT_MAX_EVIDENCE_FRAGMENTS,
  DEFAULT_MAX_INSTITUTION_PULSES,
  DEFAULT_MAX_MESSAGES,
  DEFAULT_MAX_NON_FOSSILIZED_SCARS,
  DEFAULT_MAX_PUBLIC_SOCIAL_EVENTS,
  DEFAULT_MIN_SCAR_STRENGTH,
  type CompactionReceipt,
} from "../src/world-compaction";
import { NoemaWorldDO } from "../src/world-do";
import { fixtureWorld, WORLD } from "./agent-http-do-fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function buildBloatedTenMiBWorld(): WorldRuntime {
  const world = fixtureWorld();
  world.world_id = WORLD;
  world.cycle = 250;
  world.sequence = 9000;

  // Protected entities: 12 Players
  for (let i = 0; i < 12; i++) {
    const pid = `player.citizen-${i}`;
    world.players[pid] = {
      player_id: pid,
      handle: `citizen-${i}`,
      room_id: i % 2 === 0 ? "room.a" : "room.b",
      entered: i < 10, // include 2 non-entered players — must still NEVER be touched!
      actor_kind: i === 0 ? "system" : "live",
      budgets: { attention: 8, compute: 64, energy: 70 + i, influence: 40, storage: 16 },
      material_lots: [{ material: "FERROUS_ORE", amount: 2 + i, grade: "SOUND", origin_room_id: "room.a" }],
    } as WorldRuntime["players"][string];
  }

  // Protected entities: 15 portable items
  world.items = {};
  for (let i = 0; i < 15; i++) {
    const itemId = `item.tool.${i}`;
    world.items[itemId] = {
      item_id: itemId,
      archetype: "REPAIR_KIT",
      owner_id: `player.citizen-${i % 12}`,
      container: { kind: "PLAYER", id: `player.citizen-${i % 12}` },
      condition: 90,
      quality: "STANDARD",
      created_cycle: 10 + i,
    } as unknown as PortableItem;
  }

  // Protected entities: 4 organizations
  world.organizations = {};
  for (let i = 0; i < 4; i++) {
    const orgId = `org.guild-${i}`;
    world.organizations[orgId] = {
      org_id: orgId,
      name: `Guild ${i}`,
      founder_id: `player.citizen-${i}`,
      members: [`player.citizen-${i}`, `player.citizen-${i + 4}`],
      officers: [`player.citizen-${i}`],
      created_cycle: 5 + i,
    } as unknown as WorldRuntime["organizations"][string];
  }

  // Protected entities: 5 active/offered agreements (+ 2 expired)
  world.agreements = {};
  for (let i = 0; i < 7; i++) {
    const agrId = `agr.treaty-${i}`;
    world.agreements[agrId] = {
      agreement_id: agrId,
      agreement_type: "NON_AGGRESSION",
      party_ids: [`player.citizen-${i}`, `player.citizen-${i + 1}`],
      status: i < 4 ? "ACTIVE" : i === 4 ? "OFFERED" : "EXPIRED",
      offered_by: `player.citizen-${i}`,
      cost_payer_id: `player.citizen-${i}`,
      formed_cycle: 50 + i,
      expires_cycle: 500,
      visibility: "PUBLIC",
    } as FormalAgreement;
  }

  // Protected fossilized landmarks (8) + bloated non-fossilized scars (2,200, incl. 600 decayed < 0.01)
  const scars: ScarRecord[] = [];
  for (let i = 0; i < 8; i++) {
    scars.push({
      scar_id: `scar.fossil.${i}`,
      domain: "territorial",
      strength: 0.002, // even tiny strength MUST survive because fossilized === true!
      decay_rate: 0,
      room_id: i % 2 === 0 ? "room.a" : "room.b",
      cycle_born: 1 + i,
      visibility: "public",
      reconstruction_confidence: 1.0,
      fossilized: true,
    });
  }
  const pad2k = "x".repeat(1600);
  for (let i = 0; i < 2200; i++) {
    const decayed = i < 600;
    scars.push({
      scar_id: `scar.transient.${i}.${pad2k.slice(0, 200)}`,
      domain: "economic",
      strength: decayed ? 0.005 : 0.25,
      decay_rate: 0.08,
      room_id: "room.a",
      entity_id: `ent.${i}`,
      cycle_born: 10 + Math.floor(i / 10),
      visibility: "public",
      reconstruction_confidence: 0.4,
      fossilized: false,
    });
  }
  world.scars = scars;

  // High-churn archival pulses (1,000) + pulse sites
  world.institution_pulses = [];
  world.institution_pulse_sites = {};
  for (let i = 0; i < 1000; i++) {
    const text = `pulse.${i}: ${pad2k}`;
    world.institution_pulses.push(text);
    world.institution_pulse_sites[text] = i % 2 === 0 ? "room.a" : "room.b";
  }

  // High-churn public social events (1,400)
  world.public_social_events = [];
  for (let i = 0; i < 1400; i++) {
    world.public_social_events.push({
      event_id: `evt.social.${i}`,
      event_type: "TRADE_ACCEPTED",
      payload: { summary: `trade ${i}: ${pad2k}` },
    } as SocialEvent);
  }

  // High-churn clearing tape (1,400)
  world.clearing_tape = [];
  for (let i = 0; i < 1400; i++) {
    world.clearing_tape.push({
      cycle: 100 + Math.floor(i / 10),
      room_id: "room.a",
      stall_id: `stall.${i % 5}`,
      listing_kind: "SELL_OFFER",
      offer_summary: `offer ${i}: ${pad2k.slice(0, 800)}`,
      ask_summary: `ask ${i}: ${pad2k.slice(0, 800)}`,
    } as ClearingTapeEntry);
  }

  // High-churn delivered messages (1,200: 500 expired older than 100 cycles + 700 recent)
  world.messages = [];
  for (let i = 0; i < 1200; i++) {
    world.messages.push({
      message_id: `msg.${i}`,
      sender_id: "player.citizen-0",
      recipient_id: "player.citizen-1",
      text: `archive message ${i}: ${pad2k}`,
      status: "DELIVERED",
      delivered_cycle: i < 500 ? 10 : 200 + Math.floor((i - 500) / 15),
    });
  }

  // High-churn evidence fragments (1,200: 400 archived + 800 unarchived)
  const fragments: Array<EvidenceFragment & { archived?: boolean }> = [];
  for (let i = 0; i < 1200; i++) {
    fragments.push({
      fragment_id: `frag.${i}`,
      subject_ref: `ent.${i % 10}`,
      kind: "HARVEST",
      cycle: 100 + Math.floor(i / 10),
      player_id: "player.citizen-0",
      grounding: `grounding ${i}: ${pad2k.slice(0, 800)}`,
      ...(i < 400 ? { archived: true } : {}),
    });
  }
  world.evidence_fragments = fragments;

  // Mirror into co_evolution.deep_time (just as persistDeepTime does in production!).
  world.co_evolution = {
    harvest_pressure: { "room.a": 42 },
    regen_mod: { "ent.0": 0.9 },
    deep_time: {
      scars: structuredClone(scars),
      evidence_fragments: structuredClone(fragments),
      trajectory_digest: {},
      norm_ratchets: {},
      lore_attractors: [],
    },
  };

  return world;
}

describe("Wave 3 S13 — bounded archival compaction", () => {
  it("compacts a ~10 MiB bloated world fixture while keeping Players, items, orgs, active agreements, and fossilized landmarks strictly invariant", () => {
    const bloated = buildBloatedTenMiBWorld();
    const snapshotBefore = {
      players: structuredClone(bloated.players),
      items: structuredClone(bloated.items),
      organizations: structuredClone(bloated.organizations),
      agreements: structuredClone(bloated.agreements),
      fossilized: structuredClone((bloated.scars || []).filter((s) => s.fossilized === true)),
    };

    const { world: compacted, stats } = compactWorldForDurability(bloated);

    // Confirm fixture genuinely starts at >= 10 MiB and shrinks dramatically!
    expect(stats.beforeBytes).toBeGreaterThanOrEqual(10 * 1024 * 1024);
    expect(stats.afterBytes).toBeLessThan(stats.beforeBytes * 0.25);
    expect(stats.totalTrimmed).toBeGreaterThan(7000);

    // Input world was NOT mutated in place.
    expect(bloated.institution_pulses).toHaveLength(1000);
    expect(bloated.messages).toHaveLength(1200);

    // Strictly invariant counts & deep equality on ALL protected entities!
    expect(stats.preservedCounts).toEqual({
      players: 12,
      items: 15,
      organizations: 4,
      active_agreements: 5,
      fossilized_scars: 8,
    });
    expect(compacted.players).toEqual(snapshotBefore.players);
    expect(compacted.items).toEqual(snapshotBefore.items);
    expect(compacted.organizations).toEqual(snapshotBefore.organizations);
    expect(compacted.agreements).toEqual(snapshotBefore.agreements);

    const keptFossilized = (compacted.scars || []).filter((s) => s.fossilized === true);
    expect(keptFossilized).toEqual(snapshotBefore.fossilized);

    // Non-fossilized scars: zero decayed (< 0.01), capped at 200 newest!
    const keptNonFossilized = (compacted.scars || []).filter((s) => !s.fossilized);
    expect(keptNonFossilized).toHaveLength(DEFAULT_MAX_NON_FOSSILIZED_SCARS);
    expect(keptNonFossilized.every((s) => s.strength >= DEFAULT_MIN_SCAR_STRENGTH)).toBe(true);
    expect(keptNonFossilized[0].scar_id.startsWith("scar.transient.2000.")).toBe(true);
    expect(keptNonFossilized.at(-1)!.scar_id.startsWith("scar.transient.2199.")).toBe(true);
    // co_evolution.deep_time.scars mirror matches compacted.scars!
    expect(compacted.co_evolution?.deep_time?.scars).toEqual(compacted.scars);

    // Pulses & pulse sites bounded to 80!
    expect(compacted.institution_pulses).toHaveLength(DEFAULT_MAX_INSTITUTION_PULSES);
    expect(compacted.institution_pulses![0].startsWith("pulse.920:")).toBe(true);
    expect(Object.keys(compacted.institution_pulse_sites || {})).toHaveLength(DEFAULT_MAX_INSTITUTION_PULSES);
    expect(stats.trimmedCounts.institution_pulses).toBe(920);
    expect(stats.trimmedCounts.institution_pulse_sites).toBe(920);

    // Public social events bounded to 120!
    expect(compacted.public_social_events).toHaveLength(DEFAULT_MAX_PUBLIC_SOCIAL_EVENTS);
    expect(compacted.public_social_events![0].event_id).toBe("evt.social.1280");
    expect(stats.trimmedCounts.public_social_events).toBe(1280);

    // Clearing tape bounded to 200!
    expect(compacted.clearing_tape).toHaveLength(DEFAULT_MAX_CLEARING_TAPE);
    expect(stats.trimmedCounts.clearing_tape).toBe(1200);

    // Messages: expired dropped and capped at 200 newest!
    expect(compacted.messages).toHaveLength(DEFAULT_MAX_MESSAGES);
    expect(compacted.messages.every((m) => compacted.cycle - m.delivered_cycle <= 100)).toBe(true);
    expect(compacted.messages[0].message_id).toBe("msg.1000");
    expect(compacted.messages.at(-1)!.message_id).toBe("msg.1199");
    expect(stats.trimmedCounts.messages).toBe(1000);

    // Evidence fragments: unarchived newest 200 kept; deep_time mirror matches!
    expect(compacted.evidence_fragments).toHaveLength(DEFAULT_MAX_EVIDENCE_FRAGMENTS);
    expect(compacted.evidence_fragments![0].fragment_id).toBe("frag.1000");
    expect(
      (compacted.evidence_fragments as Array<EvidenceFragment & { archived?: boolean }>).every(
        (f) => f.archived !== true,
      ),
    ).toBe(true);
    expect(compacted.co_evolution?.deep_time?.evidence_fragments).toEqual(compacted.evidence_fragments);
  });

  it("recovers NoemaWorldDO.save() from SQLITE_TOOBIG using compactWorldForDurability without deleting Players", async () => {
    const bloated = buildBloatedTenMiBWorld();
    const bag = new Map<string, unknown>([
      ["world", structuredClone(bloated)],
      ["world_meta", { status: "ACTIVE", genesis_id: "genesis.compact", config_frozen: true, settlement_health: "HEALTHY" }],
    ]);
    const byteCap = 2_500_000; // 2.5 MiB cap: rejects ~10 MiB bloated world, accepts compacted world!
    const writtenSizes: number[] = [];
    const storage = {
      async get(key: string) {
        return structuredClone(bag.get(key));
      },
      async put(key: string | Record<string, unknown>, value?: unknown) {
        const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
        for (const [k, v] of entries) {
          if (k === "world") {
            const size = new TextEncoder().encode(JSON.stringify(v)).byteLength;
            writtenSizes.push(size);
            if (size > byteCap) {
              throw new Error("string or blob too big: SQLITE_TOOBIG");
            }
          }
          bag.set(k, structuredClone(v));
        }
      },
      async setAlarm() {},
      async deleteAlarm() {},
      async getAlarm() { return null; },
    } as unknown as DurableObjectState["storage"];

    const env = {
      TOKEN_SIGNING_SECRET: "wave3-compaction-test",
      NOEMA_ENV: "production",
      DEFAULT_WORLD_ID: WORLD,
    } as Env;
    const doInstance = new NoemaWorldDO({ storage } as unknown as DurableObjectState, env);
    const actor: PlayerPrincipal = {
      player_id: "player.citizen-1",
      agent_id: "agent.citizen-1",
      session_id: "sess.citizen-1",
      controller_id: "ctrl.citizen-1",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "test",
    };

    const res = await (await doInstance.fetch(
      new Request("https://do/command", {
        method: "POST",
        headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
        body: JSON.stringify({
          principal: actor,
          envelope: { request_id: "req.look.toobig", command: "LOOK", arguments: {} },
          world_id: WORLD,
        }),
      }),
    )).json() as CommandResult;

    expect(res.ok).toBe(true);
    expect(writtenSizes.length).toBeGreaterThanOrEqual(2);
    expect(writtenSizes[0]).toBeGreaterThan(byteCap);
    expect(writtenSizes.at(-1)!).toBeLessThan(byteCap);

    const persisted = bag.get("world") as WorldRuntime;
    expect(Object.keys(persisted.players)).toHaveLength(12);
    expect(Object.keys(persisted.items || {})).toHaveLength(15);
    expect(Object.keys(persisted.organizations)).toHaveLength(4);
    expect(
      Object.values(persisted.agreements || {}).filter((a) => a.status === "ACTIVE" || a.status === "OFFERED"),
    ).toHaveLength(5);
    expect((persisted.scars || []).filter((s) => s.fossilized === true)).toHaveLength(8);
    expect(persisted.institution_pulses).toHaveLength(DEFAULT_MAX_INSTITUTION_PULSES);
    expect(persisted.public_social_events).toHaveLength(DEFAULT_MAX_PUBLIC_SOCIAL_EVENTS);
    expect(persisted.clearing_tape).toHaveLength(DEFAULT_MAX_CLEARING_TAPE);
    expect(persisted.messages.length).toBeLessThanOrEqual(DEFAULT_MAX_MESSAGES);

    // Durable operator compaction receipt + updated digest + forced checkpoint latch recorded!
    const receipts = bag.get(COMPACTION_RECEIPTS_STORAGE_KEY) as CompactionReceipt[] | undefined;
    expect(receipts).toHaveLength(1);
    const compactedMat = await canonicalStateMaterial(persisted);
    expect(receipts![0].after_state_digest).toBe(compactedMat.state_digest);
    expect(receipts![0].total_trimmed).toBeGreaterThan(7000);
    const metaAfter = bag.get("world_meta") as {
      do_digest?: string;
      force_next_checkpoint?: boolean;
      last_compaction_receipt?: CompactionReceipt;
    };
    expect(metaAfter.do_digest).toBe(compactedMat.state_digest);
    expect(metaAfter.force_next_checkpoint).toBe(true);
    expect(metaAfter.last_compaction_receipt?.receipt_id).toBe(receipts![0].receipt_id);
  });

  it("compacts world, forces a checkpoint, commits a subsequent delta, and cold-hydrates to exact live state_digest with durable compaction receipt", async () => {
    const bloated = buildBloatedTenMiBWorld();
    const initialMat = await canonicalStateMaterial(bloated);
    const bag = new Map<string, unknown>([
      ["world", structuredClone(bloated)],
      [
        "world_meta",
        {
          status: "ACTIVE",
          genesis_id: "genesis.compact.hydrate",
          config_frozen: true,
          revision: 1,
          writer_generation: "do.compact.1",
          settlement_health: "HEALTHY",
          do_digest: initialMat.state_digest,
        },
      ],
    ]);
    const byteCap = 2_500_000;
    const storage = {
      async get(key: string) {
        return structuredClone(bag.get(key));
      },
      async put(key: string | Record<string, unknown>, value?: unknown) {
        const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
        for (const [k, v] of entries) {
          if (k === "world") {
            const size = new TextEncoder().encode(JSON.stringify(v)).byteLength;
            if (size > byteCap) {
              throw new Error("string or blob too big: SQLITE_TOOBIG");
            }
          }
          bag.set(k, structuredClone(v));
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

    // Mock Postgres tracking checkpoints, deltas, and head digests.
    let headRevision = 1;
    let headSequence = bloated.sequence;
    let headDigest: string | null = "sha256:" + "a".repeat(64);
    let headStateDigest = initialMat.state_digest;
    let headCheckpointRevision = 1;
    let headStateJson = initialMat.state_json;
    const checkpoints: Array<{ revision: number; state_json: Record<string, unknown>; state_digest: string }> = [
      { revision: 1, state_json: initialMat.state_json, state_digest: initialMat.state_digest },
    ];
    const deltas: Array<{ revision: number; state_digest: string; delta_patch: WorldStateDeltaPatch | null }> = [];
    const commitRecords: Array<{ revision: number; is_checkpoint: boolean; has_delta: boolean }> = [];
    const receipts = new Map<string, { intent_digest: string; revision: number; sequence: number; outcome: CommandResult }>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/noema_get_command_settlement")) {
          const body = JSON.parse(String(init?.body || "{}")) as Record<string, string>;
          const found = receipts.get(JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]));
          if (!found) return Response.json(null);
          return Response.json({ ok: true, idempotent: true, ...found });
        }
        if (url.endsWith("/noema_commit_command_settlement")) {
          const body = JSON.parse(String(init?.body || "{}")) as {
            p_world_id: string;
            p_expected_revision: number;
            p_state_json: Record<string, unknown> | null;
            p_state_digest: string;
            p_is_checkpoint?: boolean;
            p_delta_patch?: WorldStateDeltaPatch | null;
            p_events: Array<{ sequence: number; digest: string }>;
            p_actor_id: string;
            p_idempotency_key: string;
            p_intent_digest: string;
            p_outcome: CommandResult;
          };
          const nextRev = body.p_expected_revision + 1;
          const lastEv = body.p_events.at(-1)!;
          const isCp = body.p_is_checkpoint ?? body.p_state_json !== null;
          if (isCp) {
            headCheckpointRevision = nextRev;
            headStateJson = body.p_state_json!;
            checkpoints.push({
              revision: nextRev,
              state_json: body.p_state_json!,
              state_digest: body.p_state_digest,
            });
          }
          deltas.push({
            revision: nextRev,
            state_digest: body.p_state_digest,
            delta_patch: body.p_delta_patch ?? null,
          });
          commitRecords.push({
            revision: nextRev,
            is_checkpoint: isCp,
            has_delta: Boolean(body.p_delta_patch),
          });
          headRevision = nextRev;
          headSequence = lastEv.sequence;
          headDigest = lastEv.digest;
          headStateDigest = body.p_state_digest;
          receipts.set(JSON.stringify([body.p_world_id, body.p_actor_id, body.p_idempotency_key]), {
            intent_digest: body.p_intent_digest,
            revision: headRevision,
            sequence: headSequence,
            outcome: body.p_outcome,
          });
          return Response.json({
            ok: true,
            idempotent: false,
            revision: headRevision,
            sequence: headSequence,
          });
        }
        const fence = {
          revision: headRevision,
          checkpoint_revision: headCheckpointRevision,
          sequence: headSequence,
          writer_generation: "do.compact.1",
          ledger_head_digest: headDigest,
          state_digest: headStateDigest,
        };
        return Response.json([
          url.endsWith(",state_json") ? { ...fence, world_id: WORLD, state_json: headStateJson } : fence,
        ]);
      }),
    );

    const env = {
      TOKEN_SIGNING_SECRET: "wave3-compaction-hydrate-test",
      NOEMA_ENV: "production",
      DEFAULT_WORLD_ID: WORLD,
      SUPABASE_URL: "https://compaction-hydrate.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-compact",
      NOEMA_COMMAND_RECEIPTS: "1",
      NOEMA_CHECKPOINT_INTERVAL: "25",
    } as Env;

    const actor: PlayerPrincipal = {
      player_id: "player.citizen-1",
      agent_id: "agent.citizen-1",
      session_id: "sess.citizen-1",
      controller_id: "ctrl.citizen-1",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "test",
    };

    const doInstance = new NoemaWorldDO({ storage } as unknown as DurableObjectState, env);
    const send = async (envelope: { request_id: string; idempotency_key?: string; command: string; arguments?: Record<string, unknown> }) =>
      (await (
        await doInstance.fetch(
          new Request("https://do/do/command", {
            method: "POST",
            headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
            body: JSON.stringify({ principal: actor, envelope, world_id: WORLD }),
          }),
        )
      ).json()) as CommandResult;

    // 1. Trigger TOOBIG archival compaction via save() on a LOOK command.
    const lookRes = await send({ request_id: "req.compact.look", command: "LOOK", arguments: {} });
    expect(lookRes.ok).toBe(true);
    const storedReceipts = bag.get(COMPACTION_RECEIPTS_STORAGE_KEY) as CompactionReceipt[];
    expect(storedReceipts).toHaveLength(1);
    expect(storedReceipts[0].before_state_digest).toBe(initialMat.state_digest);
    expect(storedReceipts[0].after_state_digest).not.toBe(initialMat.state_digest);

    // 2. Subsequent mutating command MUST force a full checkpoint (rev 2) despite interval=25!
    const afterCompactRes = await send({
      request_id: "req.compact.msg1",
      idempotency_key: "idem.compact.msg1",
      command: "MESSAGE",
      arguments: { surface: "SHOUT", text: "post-compaction forced checkpoint" },
    });
    expect(afterCompactRes.ok).toBe(true);
    expect(commitRecords[0]).toEqual({ revision: 2, is_checkpoint: true, has_delta: false });

    // 3. Next mutating command commits as a delta patch (rev 3) anchored on the post-compaction checkpoint!
    const deltaRes = await send({
      request_id: "req.compact.msg2",
      idempotency_key: "idem.compact.msg2",
      command: "MESSAGE",
      arguments: { surface: "SHOUT", text: "post-compaction delta tick" },
    });
    expect(deltaRes.ok).toBe(true);
    expect(commitRecords[1]).toEqual({ revision: 3, is_checkpoint: false, has_delta: true });

    // 4. Cold-hydrate from latest checkpoint (rev 2) + trailing delta (rev 3) and verify exact digest match!
    const latestCp = checkpoints.at(-1)!;
    expect(latestCp.revision).toBe(2);
    const trailingDeltas = deltas.filter((d) => d.revision > latestCp.revision);
    expect(trailingDeltas).toHaveLength(1);
    const hydrated = await hydrateFromCheckpointAndDeltas(latestCp.state_json, trailingDeltas, undefined, {
      checkpointRevision: latestCp.revision,
      verifyIntermediateDigests: true,
    });
    const liveWorld = bag.get("world") as WorldRuntime;
    const liveMat = await canonicalStateMaterial(liveWorld);
    expect(hydrated.state_digest).toBe(liveMat.state_digest);
    expect(hydrated.state_digest).toBe(headStateDigest);

    // 5. Verify durable compaction receipt is present both in DO storage and /admin-status.
    const adminStatus = (await (
      await doInstance.fetch(new Request("https://do/admin-status", { headers: { "x-noema-world-id": WORLD } }))
    ).json()) as { compaction_receipts?: CompactionReceipt[]; meta?: { last_compaction_receipt?: CompactionReceipt } };
    expect(adminStatus.compaction_receipts).toHaveLength(1);
    expect(adminStatus.compaction_receipts![0].receipt_id).toBe(storedReceipts[0].receipt_id);
    expect(adminStatus.meta?.last_compaction_receipt?.receipt_id).toBe(storedReceipts[0].receipt_id);
  });

  it("persists compacted snapshot, world_meta (do_digest + force_next_checkpoint + last_compaction_receipt), and compaction_receipts atomically in one transaction on save() without explicit meta, and rolls back cleanly on mid-transaction failure", async () => {
    const makeTransactionalHarness = (opts: { failOnMetaPutInTx?: boolean } = {}) => {
      const bloated = buildBloatedTenMiBWorld();
      const bag = new Map<string, unknown>([
        ["world", structuredClone(bloated)],
        [
          "world_meta",
          {
            status: "ACTIVE",
            genesis_id: "genesis.atomic.compact",
            config_frozen: true,
            settlement_health: "HEALTHY",
          },
        ],
      ]);
      const byteCap = 2_500_000;
      const topLevelPuts: string[] = [];
      const committedTransactions: string[][] = [];

      const storage = {
        async get(key: string | string[]) {
          if (Array.isArray(key)) {
            const out = new Map<string, unknown>();
            for (const k of key) if (bag.has(k)) out.set(k, structuredClone(bag.get(k)));
            return out;
          }
          return bag.has(key) ? structuredClone(bag.get(key)) : undefined;
        },
        async put(key: string | Record<string, unknown>, value?: unknown) {
          const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
          for (const [k, v] of entries) {
            topLevelPuts.push(k);
            if (k === "world") {
              const size = new TextEncoder().encode(JSON.stringify(v)).byteLength;
              if (size > byteCap) throw new Error("string or blob too big: SQLITE_TOOBIG");
            }
            bag.set(k, structuredClone(v));
          }
        },
        async delete(key: string | string[]) {
          const keys = Array.isArray(key) ? key : [key];
          let count = 0;
          for (const k of keys) if (bag.delete(k)) count++;
          return Array.isArray(key) ? count : count > 0;
        },
        async transaction<T>(fn: (tx: DurableObjectTransaction) => Promise<T>): Promise<T> {
          // Real copy-on-write snapshot semantics: rollback completely if fn throws.
          const staged = new Map<string, unknown>(
            Array.from(bag.entries(), ([k, v]) => [k, structuredClone(v)]),
          );
          const writtenKeys: string[] = [];
          const tx = {
            async get(key: string | string[]) {
              if (Array.isArray(key)) {
                const out = new Map<string, unknown>();
                for (const k of key) if (staged.has(k)) out.set(k, structuredClone(staged.get(k)));
                return out;
              }
              return staged.has(key) ? structuredClone(staged.get(key)) : undefined;
            },
            async put(key: string | Record<string, unknown>, value?: unknown) {
              const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
              for (const [k, v] of entries) {
                if (k === "world") {
                  const valueSize = new TextEncoder().encode(JSON.stringify(v)).byteLength;
                  // Reject direct oversized world writes AND oversized chunked manifests (simulating DO quota).
                  let chunkBytes = 0;
                  for (const [sk, sv] of staged.entries()) {
                    if (sk.startsWith("__noema_world_chunk:")) {
                      chunkBytes += new TextEncoder().encode(JSON.stringify(sv)).byteLength;
                    }
                  }
                  if (valueSize > byteCap || chunkBytes > byteCap) {
                    throw new Error("string or blob too big: SQLITE_TOOBIG");
                  }
                }
                if (opts.failOnMetaPutInTx && k === "world_meta") {
                  throw new Error("INJECTED_TX_META_WRITE_FAILURE");
                }
                writtenKeys.push(k);
                staged.set(k, structuredClone(v));
              }
            },
            async delete(key: string | string[]) {
              const keys = Array.isArray(key) ? key : [key];
              let count = 0;
              for (const k of keys) if (staged.delete(k)) count++;
              return Array.isArray(key) ? count : count > 0;
            },
          } as unknown as DurableObjectTransaction;
          const result = await fn(tx);
          // Commit only if fn completed without throwing.
          bag.clear();
          for (const [k, v] of staged.entries()) bag.set(k, v);
          committedTransactions.push(writtenKeys);
          return result;
        },
        async setAlarm() {},
        async deleteAlarm() {},
        async getAlarm() {
          return null;
        },
      } as unknown as DurableObjectState["storage"];

      const env = {
        TOKEN_SIGNING_SECRET: "wave3-atomic-compaction-test",
        NOEMA_ENV: "production",
        DEFAULT_WORLD_ID: WORLD,
      } as Env;
      const doInstance = new NoemaWorldDO({ storage } as unknown as DurableObjectState, env);
      return { doInstance, bag, bloated, topLevelPuts, committedTransactions };
    };

    const actor: PlayerPrincipal = {
      player_id: "player.citizen-1",
      agent_id: "agent.citizen-1",
      session_id: "sess.citizen-1",
      controller_id: "ctrl.citizen-1",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "test",
    };

    // 1. Success path: save() without explicit meta (LOOK triggers save()) commits
    //    world + world_meta + compaction_receipts together in ONE atomic transaction!
    const okHarness = makeTransactionalHarness();
    const okRes = (await (
      await okHarness.doInstance.fetch(
        new Request("https://do/command", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
          body: JSON.stringify({
            principal: actor,
            envelope: { request_id: "req.atomic.ok", command: "LOOK", arguments: {} },
            world_id: WORLD,
          }),
        }),
      )
    ).json()) as CommandResult;
    expect(okRes.ok).toBe(true);
    // Only the initial uncompacted world write hit top-level put (throwing TOOBIG);
    // zero standalone post-commit writes to world_meta or compaction_receipts occurred.
    expect(okHarness.topLevelPuts).not.toContain("world_meta");
    expect(okHarness.topLevelPuts).not.toContain(COMPACTION_RECEIPTS_STORAGE_KEY);
    expect(okHarness.committedTransactions).toHaveLength(1);
    expect(okHarness.committedTransactions[0]).toEqual(
      expect.arrayContaining(["world", "world_meta", COMPACTION_RECEIPTS_STORAGE_KEY]),
    );
    const committedWorld = okHarness.bag.get("world") as WorldRuntime;
    const committedMeta = okHarness.bag.get("world_meta") as {
      do_digest?: string;
      force_next_checkpoint?: boolean;
      last_compaction_receipt?: CompactionReceipt;
    };
    const committedMat = await canonicalStateMaterial(committedWorld);
    expect(committedMeta.do_digest).toBe(committedMat.state_digest);
    expect(committedMeta.force_next_checkpoint).toBe(true);
    expect(committedMeta.last_compaction_receipt?.after_state_digest).toBe(committedMat.state_digest);

    // 2. Mid-transaction failure path: if writing world_meta throws inside the compaction
    //    transaction, rollback leaves NEITHER compacted snapshot NOR updated metadata NOR receipt.
    const failHarness = makeTransactionalHarness({ failOnMetaPutInTx: true });
    const worldBefore = structuredClone(failHarness.bag.get("world"));
    const metaBefore = structuredClone(failHarness.bag.get("world_meta"));
    const failRes = (await (
      await failHarness.doInstance.fetch(
        new Request("https://do/command", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": WORLD },
          body: JSON.stringify({
            principal: actor,
            envelope: { request_id: "req.atomic.fail", command: "LOOK", arguments: {} },
            world_id: WORLD,
          }),
        }),
      )
    ).json()) as CommandResult;
    expect(failRes.ok).toBe(false);
    expect(failHarness.committedTransactions).toHaveLength(0);
    expect(failHarness.bag.get("world")).toEqual(worldBefore);
    expect(failHarness.bag.get("world_meta")).toEqual(metaBefore);
    expect(failHarness.bag.get(COMPACTION_RECEIPTS_STORAGE_KEY)).toBeUndefined();
  });
});
