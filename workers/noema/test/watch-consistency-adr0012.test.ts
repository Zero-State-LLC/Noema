import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { NoemaWorldDO } from "../src/world-do";
import { buildWatchLive, type WatchSourceEvent } from "../src/watch-live";
import { buildWatchMap } from "../src/watch-map";
import { cloneBudgets, DEFAULT_BUDGETS, enrichEntity } from "../src/actions";
import { admitTempoAction, pinPlayerTempo } from "../src/player-tempo";
import type { Env, PlayerPrincipal } from "../src/types";

const NOW = Date.now();

function inhabitants() {
  return [
    "Aphelia-Founder",
    "Tallow-Quartermaster",
    "Rivet-Custodian",
    "Vellum-Archivist",
    "Cantor-Speaker",
    "Perigee-Surveyor",
  ];
}

function makeDoEnv(world: Record<string, unknown>, initialDigest: unknown[] = []) {
  const bag = new Map<string, unknown>([
    ["world", world],
    ["world_meta", { status: "ACTIVE", genesis_id: "genesis.adr0012", config_frozen: true, settlement_health: "HEALTHY" }],
    ["digest_events", initialDigest],
  ]);
  const state = {
    storage: {
      async get(key: string) {
        return structuredClone(bag.get(key));
      },
      async put(key: string, value: unknown) {
        bag.set(key, structuredClone(value));
      },
      async setAlarm() {},
      async deleteAlarm() {},
    },
  } as unknown as DurableObjectState;
  const env = { NOEMA_ENV: "test", DEFAULT_WORLD_ID: String(world.world_id || "world.adr0012") } as Env;
  const worldDo = new NoemaWorldDO(state, env);
  env.WORLD_DO = {
    idFromName: () => ({}),
    get: () => ({
      fetch: (request: Request | string, init?: RequestInit) =>
        worldDo.fetch(request instanceof Request ? request : new Request(request, init)),
    }),
  } as unknown as DurableObjectNamespace;
  return { env, worldDo, bag };
}

function fullWorldFixture() {
  const players: Record<string, Record<string, unknown>> = {};
  for (const [i, handle] of inhabitants().entries()) {
    players[`player.00000000000${i}`] = {
      handle,
      room_id: "room.civic-exchange",
      entered: true,
      last_seen_ms: NOW,
      actor_kind: "live",
      controller_type: "agent",
      public_activity: true,
      budgets: cloneBudgets(DEFAULT_BUDGETS),
      lifecycle_status: "ACTIVE",
    };
  }
  players["player.reach-maint3"] = {
    handle: "reach-maint3",
    room_id: "room.civic-exchange",
    entered: true,
    last_seen_ms: NOW,
    actor_kind: "system",
    controller_type: "agent",
    public_activity: true,
    budgets: cloneBudgets(DEFAULT_BUDGETS),
    lifecycle_status: "ACTIVE",
  };

  return {
    world_id: "world.adr0012",
    world_name: "Perihelion ADR-0012",
    cycle: 20,
    sequence: 100,
    entry_room_id: "room.civic-exchange",
    rooms: {
      "room.civic-exchange": {
        room_id: "room.civic-exchange",
        name: "Civic Exchange",
        description: "Central plaza.",
        exits: [{ direction: "east", to_room_id: "room.relay-quarter", two_way: true }],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage-cache",
            label: "salvage-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "storage",
            stock_amount: 8,
          }),
          enrichEntity({
            entity_id: "entity.relay-mast",
            label: "relay-mast",
            entity_type: "INFRASTRUCTURE",
            condition: 55,
          }),
        ],
      },
      "room.relay-quarter": {
        room_id: "room.relay-quarter",
        name: "Relay Quarter",
        description: "Relay yard.",
        exits: [{ direction: "west", to_room_id: "room.civic-exchange", two_way: true }],
        entities: [],
      },
      "room.vault": {
        room_id: "room.vault",
        name: "Sealed Vault",
        description: "Hidden archive.",
        hidden: true,
        exits: [],
        entities: [],
      },
    },
    players,
    trades: {},
    messages: [],
    organizations: {
      "org.civic-stewards": {
        org_id: "org.civic-stewards",
        name: "Civic Stewards",
        charter: "Keep the conduits lit.",
        status: "ACTIVE",
        creator_id: "player.000000000000",
        members: [{ agent_id: "player.000000000000", role: "founder" }],
        created_cycle: 1,
        offices: {
          "office.warden": {
            office_id: "office.warden",
            display_name: "Grid Warden",
            status: "OCCUPIED",
            authority_profile: "REPAIR_INFRASTRUCTURE",
            holder_player_id: "player.000000000000",
          },
        },
        public_notice: "Scheduled maintenance on East Relay.",
        treasury: { attention: 0, compute: 12, energy: 25, influence: 4, storage: 10 },
        channel: { text: "private channel secret", cycle: 20 },
      },
    },
    agreements: {
      "agr.pub.1": {
        agreement_id: "agr.pub.1",
        agreement_type: "TRADE",
        party_ids: ["player.000000000000", "player.000000000001"],
        status: "ACTIVE",
        offered_by: "player.000000000000",
        cost_payer_id: "player.000000000000",
        visibility: "PUBLIC",
      },
    },
    reconstructions: {
      "rec.priv": {
        reconstruction_id: "rec.priv",
        author_player_id: "player.000000000000",
        subject_ref: "entity.relay-mast",
        claim: "Private draft.",
        evidence_refs: [],
        created_cycle: 5,
        status: "RECORDED",
        epistemic: "OPEN",
        visibility: "PRIVATE",
        fidelity: 0.99,
      },
      "rec.pub.1": {
        reconstruction_id: "rec.pub.1",
        author_player_id: "player.000000000000",
        subject_ref: "entity.relay-mast",
        claim: "Public draft one.",
        evidence_refs: [],
        created_cycle: 5,
        status: "RECORDED",
        epistemic: "OPEN",
        visibility: "PUBLIC",
        fidelity: 0.2,
      },
      "rec.pub.2": {
        reconstruction_id: "rec.pub.2",
        author_player_id: "player.000000000001",
        subject_ref: "entity.relay-mast",
        claim: "Public draft two.",
        evidence_refs: [],
        created_cycle: 6,
        status: "RECORDED",
        epistemic: "OPEN",
        visibility: "PUBLIC",
        fidelity: 0.6,
      },
    },
    seen_idempotency: {},
    unsettled: [],
  };
}

describe("ADR-0012 (2026-12-01 amendment): WATCH consistency, attribution, pulses & history", () => {
  it("aligns /v1/watch/live, /v1/watch/map, and /ready on players_present (excluding system actors) and reconstruction_fidelity", async () => {
    const world = fullWorldFixture();
    const { env } = makeDoEnv(world);

    const readyRes = await worker.fetch(new Request("https://noema.test/ready"), env);
    const liveRes = await worker.fetch(new Request("https://noema.test/v1/watch/live"), env);
    const mapRes = await worker.fetch(new Request("https://noema.test/v1/watch/map"), env);

    expect(readyRes.status).toBe(200);
    expect(liveRes.status).toBe(200);
    expect(mapRes.status).toBe(200);

    const ready = (await readyRes.json()) as { world: { players: number } };
    const live = (await liveRes.json()) as {
      players_present: number;
      agents: Array<{ label: string }>;
      reconstruction_fidelity: number;
      organizations: Array<Record<string, unknown>>;
      active_agreement_count: number;
    };
    const map = (await mapRes.json()) as {
      health: { players_present: number; reconstruction_fidelity: number };
    };

    // Exact inhabitant count agreement: 6 live inhabitants (reach-maint3 system actor excluded!)
    expect(ready.world.players).toBe(6);
    expect(live.players_present).toBe(6);
    expect(map.health.players_present).toBe(6);
    expect(live.agents).toHaveLength(6);
    expect(live.agents.map((a) => a.label)).toEqual(inhabitants());

    // Unified mean reconstruction_fidelity over PUBLIC records only ((0.2 + 0.6) / 2 = 0.4)
    expect(live.reconstruction_fidelity).toBe(0.4);
    expect(map.health.reconstruction_fidelity).toBe(0.4);
    // Direct buildWatchMap fallback matches too
    expect((buildWatchMap({ live: live as never }).health as { reconstruction_fidelity: number }).reconstruction_fidelity).toBe(0.4);

    // Compact redaction-safe public organization & active agreement summary
    expect(live.active_agreement_count).toBe(1);
    expect(live.organizations).toEqual([
      {
        org_id: "org.civic-stewards",
        name: "Civic Stewards",
        office_count: 1,
        active_agreement_count: 1,
        public_notice: "Scheduled maintenance on East Relay.",
        charter: "Keep the conduits lit.",
        offices: [
          {
            title: "Grid Warden",
            status: "OCCUPIED",
            holder_label: "Aphelia-Founder",
          },
        ],
      },
    ]);
    const serialized = JSON.stringify(live);
    expect(serialized).not.toContain("private channel secret");
    expect(serialized).not.toContain("treasury");
    expect(serialized).not.toContain("members");
  });

  it("preserves true actor_id / actor_label on tempo-resolved digest events instead of stamping player.system-tempo", async () => {
    const world = fullWorldFixture() as unknown as Parameters<typeof pinPlayerTempo>[0] &
      Parameters<typeof admitTempoAction>[0] & {
        player_tempo: { collect_deadline_ms: number };
        players: Record<string, { budgets: { storage: number } }>;
      };
    // Give Rivet-Custodian cargo in hold (free storage 12 < 16 capacity) so REPAIR executes
    world.players["player.000000000002"].budgets.storage = 12;
    const pinned = pinPlayerTempo(world, { mode: "OBSERVED_LIVE", now: NOW, reason: "test" });
    expect(pinned.ok).toBe(true);

    const apheliaPrincipal: PlayerPrincipal = {
      player_id: "player.000000000000",
      agent_id: "agent.aphelia",
      session_id: "sess.aph",
      controller_id: "ctrl.aph",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "controller_token",
    };
    const rivetPrincipal: PlayerPrincipal = {
      player_id: "player.000000000002",
      agent_id: "agent.rivet",
      session_id: "sess.riv",
      controller_id: "ctrl.riv",
      controller_type: "agent",
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "controller_token",
    };
    const adm1 = admitTempoAction(world, {
      principal: apheliaPrincipal,
      envelope: {
        request_id: "r.tempo.1",
        idempotency_key: "tempo.move.1",
        command: "MOVE",
        arguments: { direction: "east" },
      },
      verb: "MOVE",
      now: NOW,
    });
    expect(adm1.ok).toBe(true);
    const adm2 = admitTempoAction(world, {
      principal: rivetPrincipal,
      envelope: {
        request_id: "r.tempo.2",
        idempotency_key: "tempo.rep.1",
        command: "REPAIR",
        arguments: { entity_id: "entity.relay-mast" },
      },
      verb: "REPAIR",
      now: NOW + 1,
    });
    expect(adm2.ok).toBe(true);
    // Force deadline elapsed so alarm() executes runPinnedTempoResolve + recordDigestEvents
    world.player_tempo.collect_deadline_ms = NOW - 1;

    const { env, worldDo, bag } = makeDoEnv(world as unknown as Record<string, unknown>, []);
    await worldDo.alarm();

    const storedDigest = (bag.get("digest_events") || []) as Array<{
      event_type: string;
      player_id?: string;
      handle?: string;
    }>;
    const moveRow = storedDigest.find((e) => e.event_type === "MOVE");
    const repairRow = storedDigest.find((e) => e.event_type === "ENTITY_UPDATE");
    expect(moveRow?.player_id).toBe("player.000000000000");
    expect(moveRow?.handle).toBe("Aphelia-Founder");
    expect(repairRow?.player_id).toBe("player.000000000002");
    expect(repairRow?.handle).toBe("Rivet-Custodian");
    expect(storedDigest.some((e) => e.player_id === "player.system-tempo")).toBe(false);

    const liveRes = await worker.fetch(new Request("https://noema.test/v1/watch/live"), env);
    const live = (await liveRes.json()) as {
      recent_events: Array<{ projection_id: string; actor_label?: string; line: string }>;
    };
    expect(live.recent_events.find((e) => e.line.includes("repaired relay-mast"))?.actor_label).toBe("Rivet-Custodian");
    expect(live.recent_events.find((e) => e.line.includes("entered Relay Quarter"))?.actor_label).toBe("Aphelia-Founder");
  });

  it("scans full event window for agents[], never pairs newer wait with older target_label, wires caused_by, and keeps pulses non-colliding", () => {
    const world = fullWorldFixture();
    // Build 30 events:
    // - Seq 10: Aphelia harvested salvage-cache (older than top-16 events!)
    // - Seq 20: Rivet harvested salvage-cache
    // - Seq 85: Rivet waited (newer posture event -> must NOT inherit seq 20's target_label "salvage-cache"!)
    // - Seq 80..99: Tallow moves with explicit caused_by on seq 99
    const events: WatchSourceEvent[] = [
      {
        event_type: "RESOURCE_TRANSFER",
        sequence: 10,
        cycle: 18,
        player_id: "player.000000000000",
        handle: "Aphelia-Founder",
        actor_kind: "live",
        at: NOW - 30_000,
        payload: { kind: "harvest", from_id: "entity.salvage-cache", amount: 2 },
      },
      {
        event_type: "RESOURCE_TRANSFER",
        sequence: 20,
        cycle: 18,
        player_id: "player.000000000002",
        handle: "Rivet-Custodian",
        actor_kind: "live",
        at: NOW - 25_000,
        payload: { kind: "harvest", from_id: "entity.salvage-cache", amount: 1 },
      },
      ...Array.from({ length: 20 }, (_, i) => ({
        event_type: "MOVE",
        sequence: 80 + i,
        cycle: 20,
        player_id: "player.000000000001",
        handle: "Tallow-Quartermaster",
        actor_kind: "live" as const,
        at: NOW - (20 - i) * 1000,
        payload: {
          to: "room.civic-exchange",
          to_room_name: "Civic Exchange",
          ...(i === 19 ? { caused_by: "event.80" } : {}),
        },
      })),
      {
        event_type: "WAIT",
        sequence: 85,
        cycle: 20,
        player_id: "player.000000000002",
        handle: "Rivet-Custodian",
        actor_kind: "live",
        at: NOW - 1000,
        payload: { room_id: "room.civic-exchange", room_name: "Civic Exchange" },
      },
    ];

    const snap = buildWatchLive({
      world_id: world.world_id,
      cycle: 20,
      sequence: 99,
      rooms: world.rooms as never,
      players: Object.entries(world.players).map(([player_id, p]) => ({ player_id, ...(p as object) })) as never,
      events,
      public_pulses: ["A report is circulating.", "Conflicting accounts are circulating."],
      now: NOW,
    });

    const agents = snap.agents as Array<{
      label: string;
      last_action: string | null;
      last_verb?: string;
      last_target_label?: string;
    }>;
    const aphelia = agents.find((a) => a.label === "Aphelia-Founder")!;
    expect(aphelia.last_action).toContain("Harvest at Civic Exchange");
    expect(aphelia.last_verb).toBe("harvest");
    expect(aphelia.last_target_label).toBe("salvage-cache");

    const rivet = agents.find((a) => a.label === "Rivet-Custodian")!;
    expect(rivet.last_verb).toBe("wait");
    expect(rivet.last_action).toBe("Rivet-Custodian held watch in Civic Exchange");
    expect(rivet.last_target_label).toBeUndefined();

    // Verify causal edge surfaced strictly from explicit caused_by
    const recent = snap.recent_events as Array<{ sequence: number; caused_by?: string; synthetic_id?: string }>;
    expect(recent.find((e) => e.sequence === 99)?.caused_by).toBe("event.80");
    expect(recent.find((e) => e.sequence === 98)?.caused_by).toBeUndefined();

    // Non-colliding pulse sequences: build small snapshot with both ledger event at head & pulses
    const pulseSnap = buildWatchLive({
      world_id: world.world_id,
      cycle: 20,
      sequence: 50,
      rooms: world.rooms as never,
      players: [],
      events: [
        {
          event_type: "ENTITY_UPDATE",
          sequence: 50,
          cycle: 20,
          handle: "Aphelia-Founder",
          player_id: "player.000000000000",
          actor_kind: "live",
          at: NOW,
          payload: { entity_id: "entity.relay-mast", operation: "REPAIR", from: 50, to: 65 },
        },
        {
          event_type: "MOVE",
          sequence: 49,
          cycle: 20,
          handle: "Aphelia-Founder",
          player_id: "player.000000000000",
          actor_kind: "live",
          at: NOW - 500,
          payload: { to: "room.civic-exchange" },
        },
      ],
      public_pulses: ["A report is circulating.", "Conflicting accounts are circulating."],
      now: NOW,
    });
    const pulseEvents = pulseSnap.recent_events as Array<{ sequence: number; synthetic_id?: string; event_source?: string }>;
    const sequences = pulseEvents.map((e) => e.sequence);
    expect(new Set(sequences).size).toBe(sequences.length);
    const pulsesOnly = pulseEvents.filter((e) => e.event_source === "pulse");
    expect(pulsesOnly).toHaveLength(2);
    expect(pulsesOnly.every((e) => e.sequence < 0 && typeof e.synthetic_id === "string")).toBe(true);
  });

  it("serves bounded ?before_sequence=<N> public history with §7 redaction and zero cache/hold mutation", async () => {
    const world = fullWorldFixture();
    const digest = [
      // Private message (never exposed)
      {
        event_id: "ev.1",
        event_type: "MESSAGE",
        sequence: 1,
        cycle: 1,
        player_id: "player.000000000000",
        handle: "Aphelia-Founder",
        at: NOW - 10_000,
        payload: { message_id: "m.1", recipient_id: "player.000000000001", text: "secret mail", room_id: "room.civic-exchange" },
      },
      // Hidden vault event (never exposed)
      {
        event_id: "ev.2",
        event_type: "MOVE",
        sequence: 2,
        cycle: 1,
        player_id: "player.000000000000",
        handle: "Aphelia-Founder",
        at: NOW - 9000,
        payload: { to: "room.vault", to_room_name: "Sealed Vault" },
      },
      // Public events 3..12
      ...Array.from({ length: 10 }, (_, idx) => {
        const s = idx + 3;
        return {
          event_id: `ev.${s}`,
          event_type: "MOVE",
          sequence: s,
          cycle: 2,
          player_id: "player.000000000000",
          handle: "Aphelia-Founder",
          at: NOW - (12 - s) * 1000,
          payload: { to: s % 2 === 0 ? "room.civic-exchange" : "room.relay-quarter" },
        };
      }),
    ];
    const { env } = makeDoEnv(world, digest);

    // Invalid cursor or over-limit requests fail closed cleanly with 400
    const badCursor = await worker.fetch(new Request("https://noema.test/v1/watch/live?before_sequence=-5"), env);
    expect(badCursor.status).toBe(400);
    const overLimit = await worker.fetch(new Request("https://noema.test/v1/watch/live?before_sequence=10&limit=999"), env);
    expect(overLimit.status).toBe(400);

    // Page 1 before_sequence=10, limit=4 -> sequences [9, 8, 7, 6], has_more=true, next_before_sequence=6
    const p1Res = await worker.fetch(new Request("https://noema.test/v1/watch/live?before_sequence=10&limit=4"), env);
    expect(p1Res.status).toBe(200);
    const p1 = (await p1Res.json()) as {
      recent_events: Array<{ sequence: number }>;
      has_more: boolean;
      next_before_sequence: number | null;
      before_sequence: number;
    };
    expect(p1.before_sequence).toBe(10);
    expect(p1.recent_events.map((e) => e.sequence)).toEqual([9, 8, 7, 6]);
    expect(p1.has_more).toBe(true);
    expect(p1.next_before_sequence).toBe(6);

    // Page 2 before_sequence=6, limit=4 -> skips hidden ev.2 and private ev.1 -> [5, 4, 3], has_more=false
    const p2Res = await worker.fetch(new Request("https://noema.test/v1/watch/live?before_sequence=6&limit=4"), env);
    expect(p2Res.status).toBe(200);
    const p2 = (await p2Res.json()) as {
      recent_events: Array<{ sequence: number }>;
      has_more: boolean;
      next_before_sequence: number | null;
    };
    expect(p2.recent_events.map((e) => e.sequence)).toEqual([5, 4, 3]);
    expect(p2.has_more).toBe(false);
    expect(p2.next_before_sequence).toBeNull();
    expect(JSON.stringify(p2)).not.toContain("Sealed Vault");
    expect(JSON.stringify(p2)).not.toContain("secret mail");
  });
});
