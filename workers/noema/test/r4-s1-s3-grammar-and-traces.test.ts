/**
 * Wave 6 / S27 — #779 (R4 S1) & #781 (R4 S3) room grammar and environmental trace proofs.
 *
 * - Canonical room grammar (`Room -> EXITS -> STATUS`), wait/partial outcome coverage,
 *   deterministic section ordering, and zero malformed lines (#779).
 * - Environmental traces (scars, lore attractors, harvest pressure) have deterministic
 *   updates, canonical provenance, and strict public-text safety — never leaking
 *   private rooms, hidden entities, tokens, emails, or internal IDs (#781).
 */
import { describe, expect, it } from "vitest";
import { enrichEntity } from "../src/actions";
import {
  containsSensitiveTraceLeak,
  laterTraceInputs,
  projectRoomTraces,
  publicTraces,
  type TraceRoom,
} from "../src/play-traces";
import {
  fourBeatFromResult,
  lowNoiseRoomText,
  playTextFromObservation,
  roomPresentationModel,
  type LocationObs,
} from "../src/play-ui";
import { toPlayerView } from "../src/presentation/player-view";
import type { PlayerPrincipal } from "../src/types";
import { buildWatchLive } from "../src/watch-live";
import { applyWorldCommand, type WorldRuntime } from "../src/world-actions";

const NOW = 1_750_000_000_000;

const agent: PlayerPrincipal = {
  player_id: "player.s27-agent",
  agent_id: "agent.s27-agent",
  session_id: "sess.s27",
  controller_id: "ctrl.s27-agent",
  controller_type: "agent",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  protocol_version: "1",
  authentication_context: "test",
};

function makeLocation(): LocationObs {
  return {
    room_id: "room.grid-anchor",
    name: "Grid Anchor",
    description: "A weathered junction along the main relay line.",
    condition: "The trunk relay is degraded.",
    entities: [
      { entity_id: "entity.z-cache", label: "salvage-cache", entity_type: "RESOURCE_NODE", stock_resource: "storage", stock_amount: 6 },
      { entity_id: "entity.a-relay", label: "trunk-relay", entity_type: "INFRASTRUCTURE", condition: 45, repairable: true },
    ],
    exits: [
      { direction: "west", to_room_id: "room.west", to_room_name: "West Slip" },
      { direction: "east", to_room_id: "room.east", to_room_name: "East Yard" },
    ],
  };
}

function makeWorld(): WorldRuntime {
  return {
    world_id: "test.hosted-canonical.s27",
    world_name: "Grammar & Trace Reach",
    cycle: 3,
    sequence: 10,
    entry_room_id: "room.grid-anchor",
    rooms: {
      "room.grid-anchor": {
        room_id: "room.grid-anchor",
        name: "Grid Anchor",
        description: "A weathered junction along the main relay line.",
        exits: [{ direction: "east", to_room_id: "room.east" }],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage",
            label: "salvage-cache",
            entity_type: "RESOURCE_NODE",
            stock_resource: "storage",
            stock_amount: 12,
            max_stock: 12,
            regen_rate: 1,
          }),
          enrichEntity({
            entity_id: "entity.relay",
            label: "trunk-relay",
            entity_type: "INFRASTRUCTURE",
            condition: 60,
          }),
        ],
      },
      "room.east": {
        room_id: "room.east",
        name: "East Yard",
        description: "Quiet depot.",
        exits: [{ direction: "west", to_room_id: "room.grid-anchor" }],
        entities: [],
      },
    },
    players: {},
    trades: {},
    messages: [],
    organizations: {},
    seen_idempotency: {},
    unsettled: [],
  };
}

describe("#779 R4 S1 — canonical room grammar, wait/partial coverage, zero malformed lines", () => {
  it("renders canonical Room -> EXITS -> STATUS ordering deterministically without malformed lines", () => {
    const loc = makeLocation();
    const budgets = { energy: 10, attention: 8, compute: 6, storage: 4, influence: 2 };
    const model = roomPresentationModel({ location: loc, budgets, consequence: "You inspect the relay." });
    const reversedModel = roomPresentationModel({
      location: { ...loc, entities: [...loc.entities].reverse(), exits: [...loc.exits].reverse() },
      budgets,
      consequence: "You inspect the relay.",
    });

    const text = lowNoiseRoomText(model);
    expect(lowNoiseRoomText(reversedModel)).toBe(text);

    // Canonical section ordering: Room name -> EXITS -> STATUS
    const roomIdx = text.indexOf("Grid Anchor");
    const exitsIdx = text.indexOf("\nEXITS\n");
    const statusIdx = text.indexOf("\nSTATUS\n");
    expect(roomIdx).toBeGreaterThanOrEqual(0);
    expect(exitsIdx).toBeGreaterThan(roomIdx);
    expect(statusIdx).toBeGreaterThan(exitsIdx);

    // Zero malformed lines, placeholders, or raw IDs
    const lines = text.split("\n");
    expect(lines.length).toBeGreaterThan(4);
    for (const line of lines) {
      expect(line.trim().length, `empty/blank line in:\n${text}`).toBeGreaterThan(0);
      expect(line).not.toMatch(/undefined|NaN|\[object Object\]|entity\.|room\./);
    }

    // Full observation text + player view stay well-formed
    const fullText = playTextFromObservation({ location: loc, budgets, consequence: "You inspect the relay." });
    expect(fullText).toContain("EXITS");
    expect(fullText).toContain("STATUS");
    expect(fullText).not.toMatch(/undefined|NaN|\[object Object\]|entity\.|room\./);

    const view = toPlayerView({ world_name: "Reach", cycle: 3, location: loc, budgets });
    expect(view.locationName).toBe("Grid Anchor");
    expect(view.relayIntegrity).toBe(45);
    expect(view.status.some((r) => r.label === "Energy" && r.value === "10")).toBe(true);
  });

  it("covers wait, partial, ok, and fail beats cleanly and settles solo WAIT canonically", async () => {
    const waitBeat = fourBeatFromResult({ command: "WAIT", ok: true, consequence: "Cycle advanced." });
    expect(waitBeat.outcome).toBe("wait");
    expect(waitBeat.tried).toBe("You wait.");
    expect(waitBeat.changed).toBe("Cycle advanced.");

    const partialBeat = fourBeatFromResult({
      command: "HARVEST",
      ok: true,
      partial: true,
      consequence: "Yield was capped by storage.",
      affordances: [{ cmd: "look", available: true }],
    });
    expect(partialBeat.outcome).toBe("partial");
    expect(partialBeat.next).toBe("look");

    const failBeat = fourBeatFromResult({
      command: "MOVE",
      ok: false,
      errorCode: "INVALID_REQUEST",
      errorMessage: "No exit north.",
    });
    expect(failBeat.outcome).toBe("fail");
    expect(failBeat.changed).toBe("No exit north.");

    // Real world WAIT advances cycle cleanly for solo occupant without malformed play_text
    const w = makeWorld();
    expect(
      (await applyWorldCommand(w, agent, { request_id: "e1", idempotency_key: "e1", command: "ENTER_WORLD", arguments: {} }, async () => true)).ok,
    ).toBe(true);
    const waitRes = await applyWorldCommand(
      w,
      agent,
      { request_id: "w1", idempotency_key: "w1", command: "WAIT", arguments: {} },
      async () => true,
    );
    expect(waitRes.ok).toBe(true);
    expect(waitRes.events?.[0]?.payload?.cycle_committed).toBe(true);
    const playText = String(waitRes.observation?.play_text || "");
    expect(playText).not.toMatch(/undefined|NaN|\[object Object\]/);
  });
});

describe("#781 R4 S3 — environmental traces, deterministic updates, provenance, and public-text safety", () => {
  it("projects scars, lore attractors, and harvest pressure deterministically with canonical provenance", async () => {
    // 1. Canonical provenance in projectRoomTraces, stripped in publicTraces
    const traceRoom: TraceRoom = {
      entities: [
        { entity_id: "entity.scar-b", label: "conduit-b", scar: true },
        { entity_id: "entity.scar-a", label: "conduit-a", scar: true },
        { entity_id: "entity.hidden-scar", label: "vault-scar", scar: true, hidden: true },
      ],
      board: [{ text: "Keep the east relay clear.", cycle: 3 }],
    };
    const projected = projectRoomTraces(traceRoom);
    const reversed = projectRoomTraces({ ...traceRoom, entities: [...traceRoom.entities!].reverse() });
    expect(projected).toEqual(reversed);
    expect(projected.map((t) => t.source_state_ref)).toEqual([
      { kind: "entity", entity_id: "entity.scar-a", field: "scar" },
      { kind: "entity", entity_id: "entity.scar-b", field: "scar" },
      { kind: "room", field: "board" },
    ]);
    const pub = publicTraces(projected);
    expect(JSON.stringify(pub)).not.toContain("source_state_ref");
    expect(JSON.stringify(pub)).not.toContain("entity.scar-");
    expect(JSON.stringify(pub)).not.toContain("vault-scar");

    // 2. Deterministic harvest pressure updates in runtime co-evolution
    const w = makeWorld();
    await applyWorldCommand(w, agent, { request_id: "he", idempotency_key: "he", command: "ENTER_WORLD", arguments: {} }, async () => true);
    const h1 = await applyWorldCommand(
      w,
      agent,
      { request_id: "h1", idempotency_key: "h1", command: "HARVEST", arguments: { entity_id: "entity.salvage" } },
      async () => true,
    );
    expect(h1.ok).toBe(true);
    expect(w.co_evolution?.harvest_pressure?.["room.grid-anchor"]).toBe(1);

    // 3. WATCH public projection exposes scars, lore attractors, and harvest pressure as bands on public rooms only
    const watchSnap = buildWatchLive({
      world_id: "world.s27",
      cycle: 8,
      sequence: 20,
      rooms: {
        "room.grid-anchor": {
          room_id: "room.grid-anchor",
          name: "Grid Anchor",
          description: "Public hub.",
          exits: [],
          entities: [{ entity_id: "entity.relay", label: "trunk-relay", entity_type: "INFRASTRUCTURE", scar: true }],
        },
        "room.secret-vault": {
          room_id: "room.secret-vault",
          name: "Secret Vault",
          description: "Private room.",
          hidden: true,
          exits: [],
          entities: [{ entity_id: "entity.secret", label: "hidden-core", entity_type: "INFRASTRUCTURE", scar: true }],
        },
      },
      players: [],
      events: [],
      scars: [
        { room_id: "room.grid-anchor", domain: "infrastructure", visibility: "public", strength: 0.7, fossilized: true },
        { room_id: "room.grid-anchor", domain: "infrastructure", visibility: "private", strength: 0.9, fossilized: true },
        { room_id: "room.secret-vault", domain: "infrastructure", visibility: "public", strength: 0.9, fossilized: true },
      ],
      harvest_pressure: {
        "room.grid-anchor": 6,
        "room.secret-vault": 99,
      },
      lore_attractors: [
        { room_id: "room.grid-anchor", label: "Relay Vigil", weight: 0.9, basin: "crystallized" },
        { room_id: "room.secret-vault", label: "Vault Secret", weight: 1.0, basin: "crystallized" },
      ],
      now: NOW,
    });

    const rooms = watchSnap.rooms as Array<Record<string, unknown>>;
    expect(rooms).toHaveLength(1);
    expect(rooms[0].room_id).toBe("room.grid-anchor");
    expect(rooms[0].scar_band).toBeTruthy();
    expect(rooms[0].scar_fossilized).toBe(true);
    expect(rooms[0].pressure_band).toBeTruthy();
    expect(rooms[0].lore_state).toBe("crystallized");
    expect(rooms[0].lore_label).toBe("Relay Vigil");
    expect(JSON.stringify(watchSnap)).not.toMatch(/Secret Vault|room\.secret-vault|Vault Secret|hidden-core/);
  });

  it("blocks tokens, emails, internal IDs, private rooms, and hidden entities from leaking into public traces", () => {
    const leaks = [
      "Contact operator@example.com for reset",
      "Auth Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigvalue",
      "Token noema_live_secret_token_9999",
      "Secret sk_live_abcd12345678",
      "Blame player.000000000001 for outage",
      "Check entity.relay-secret-9 now",
      "Session sess.private-991 leaked",
      "Controller ctrl.admin-42 active",
      "Meet in room.sealed-vault tonight",
    ];
    for (const sample of leaks) {
      expect(containsSensitiveTraceLeak(sample), sample).toBe(true);
      const traces = projectRoomTraces({ board: [{ text: sample, cycle: 5 }] });
      expect(traces, `leaked via board trace: ${sample}`).toEqual([]);
    }

    // Hidden rooms return zero traces regardless of content
    expect(projectRoomTraces({ hidden: true, board: [{ text: "Public-looking line", cycle: 1 }] })).toEqual([]);

    // Later trace inputs ignore hidden entities and private rumors
    const later = laterTraceInputs({
      room_id: "room.grid-anchor",
      entities: [{ entity_id: "entity.hidden-1", owner_id: "org.hidden", hidden: true }],
      rumor: { claims: { c1: { visibility: "PRIVATE", subject_ref: "room.grid-anchor" } } },
      orgs: [{ org_id: "org.hidden", name: "Hidden Order" }],
    });
    expect(later).toEqual({});

    // WATCH projection drops lore attractors, org notices, and causes containing emails/tokens/internal IDs
    const snap = buildWatchLive({
      world_id: "world.s27.safety",
      cycle: 4,
      sequence: 12,
      rooms: {
        "room.grid-anchor": {
          room_id: "room.grid-anchor",
          name: "Grid Anchor",
          description: "Public hub.",
          exits: [],
          entities: [],
        },
      },
      players: [],
      events: [
        {
          event_type: "MOVE",
          sequence: 12,
          cycle: 4,
          handle: "Nacre",
          player_id: "player.aaaaaaaaaaaa",
          actor_kind: "live",
          at: NOW,
          payload: {
            room_id: "room.grid-anchor",
            to_room_id: "room.grid-anchor",
            caused_by: "email leak admin@noema.test",
          },
        },
      ],
      lore_attractors: [
        { room_id: "room.grid-anchor", label: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig", weight: 0.95, basin: "crystallized" },
        { room_id: "room.grid-anchor", label: "Safe Lore", weight: 0.5, basin: "forming" },
      ],
      organizations: [
        {
          org_id: "org.stewards",
          name: "Civic Stewards",
          status: "ACTIVE",
          public_notice: "Email ops@example.com with noema_secret_12345678",
        },
      ],
      now: NOW,
    });

    const wire = JSON.stringify(snap);
    expect(wire).not.toMatch(/admin@noema\.test|ops@example\.com|Bearer |eyJhbGci|noema_secret_/);
    expect(wire).toContain("Safe Lore");
    expect(wire).toContain("Civic Stewards");
  });
});
