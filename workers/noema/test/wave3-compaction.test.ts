/**
 * Wave 3 (S13): Non-destructive bounded archival compaction tests.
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
 *     without ever deleting a Player or protected entity.
 */
import { describe, expect, it } from "vitest";
import type { EvidenceFragment, ScarRecord } from "../src/deep-time";
import type { FormalAgreement } from "../src/diplomacy";
import type { PortableItem } from "../src/items";
import type { ClearingTapeEntry } from "../src/shops";
import type { SocialEvent } from "../src/social-memory";
import type { CommandResult, Env, PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import {
  compactWorldForDurability,
  DEFAULT_MAX_CLEARING_TAPE,
  DEFAULT_MAX_EVIDENCE_FRAGMENTS,
  DEFAULT_MAX_INSTITUTION_PULSES,
  DEFAULT_MAX_MESSAGES,
  DEFAULT_MAX_NON_FOSSILIZED_SCARS,
  DEFAULT_MAX_PUBLIC_SOCIAL_EVENTS,
  DEFAULT_MIN_SCAR_STRENGTH,
} from "../src/world-compaction";
import { NoemaWorldDO } from "../src/world-do";
import { fixtureWorld, WORLD } from "./agent-http-do-fixture";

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

describe("Wave 3 S13 — non-destructive bounded archival compaction", () => {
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
  });
});
