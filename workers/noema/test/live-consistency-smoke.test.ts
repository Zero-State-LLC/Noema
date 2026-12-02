/**
 * Wave 6 / S30 — Unit tests for scripts/verify_live_consistency.mjs.
 *
 * Exercises both passing (including real Worker + NoemaWorldDO in-memory routes)
 * and failing (contradictory fidelity, leaked system actor, duplicate sequence,
 * invalid pagination status, missing version pins / unhealthy ready) fixtures.
 */
import { describe, expect, it } from "vitest";
import { verifyLiveConsistency } from "../../../scripts/verify_live_consistency.mjs";
import { cloneBudgets, DEFAULT_BUDGETS, enrichEntity } from "../src/actions";
import worker from "../src/index";
import type { Env } from "../src/types";
import { NoemaWorldDO } from "../src/world-do";

type FixtureOverrides = {
  version?: Record<string, unknown>;
  ready?: Record<string, unknown>;
  live?: Record<string, unknown>;
  map?: Record<string, unknown>;
  history?: Record<string, unknown>;
  invalidStatus?: number;
};

function makeFixtureFetch(overrides: FixtureOverrides = {}) {
  const baseVersion = {
    product: "noema",
    world_id: "world.smoke.01",
    worker_version_id: "235a4a49-524e-4a1d-9cf7-eda37a7bd711",
    official_client: "0.4.2",
    specs_git: "966a689c20f38b04b7ec6a4429275fbc450532fb",
    ...overrides.version,
  };
  const baseReady = {
    ready: true,
    status: "ACTIVE",
    settlement_health: "HEALTHY",
    world: { ok: true, world_id: "world.smoke.01", status: "ACTIVE", settlement_health: "HEALTHY" },
    ...overrides.ready,
  };
  const baseLive = {
    projection: "public",
    world_id: "world.smoke.01",
    cycle: 20,
    sequence: 50,
    reconstruction_fidelity: 0.4,
    players_present: 1,
    agents: [{ label: "Aphelia-Founder", room_id: "room.hub", room_name: "Hub", active: true }],
    organizations: [
      { org_id: "org.stewards", name: "Civic Stewards", office_count: 1, active_agreement_count: 1 },
    ],
    recent_events: [
      { sequence: 50, cycle: 20, line: "Aphelia-Founder inspected Relay" },
      { sequence: 48, cycle: 19, line: "Aphelia-Founder moved to Hub" },
    ],
    ...overrides.live,
  };
  const baseMap = {
    projection: "public-map",
    world_id: "world.smoke.01",
    health: { players_present: 1, cycle: 20, scar_band: null, reconstruction_fidelity: 0.4 },
    ...overrides.map,
  };
  const baseHistory = {
    projection: "public",
    world_id: "world.smoke.01",
    before_sequence: 50,
    limit: 5,
    has_more: true,
    next_before_sequence: 42,
    recent_events: [
      { sequence: 48, cycle: 19, line: "Aphelia-Founder moved to Hub" },
      { sequence: 42, cycle: 18, line: "Aphelia-Founder repaired Relay" },
    ],
    ...overrides.history,
  };

  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(String(input));
    if (url.pathname === "/version") {
      return new Response(JSON.stringify(baseVersion), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/ready") {
      return new Response(JSON.stringify(baseReady), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/v1/watch/map") {
      return new Response(JSON.stringify(baseMap), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/v1/watch/live") {
      const before = url.searchParams.get("before_sequence");
      if (before === "invalid") {
        return new Response(JSON.stringify({ error: { code: "INVALID_REQUEST" } }), {
          status: overrides.invalidStatus ?? 400,
          headers: { "content-type": "application/json" },
        });
      }
      if (before !== null) {
        return new Response(JSON.stringify(baseHistory), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify(baseLive), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("Not Found", { status: 404 });
  };
}

describe("scripts/verify_live_consistency.mjs — permanent live consistency smoke", () => {
  it("passes on a consistent mocked fixture", async () => {
    const report = await verifyLiveConsistency({
      baseUrl: "https://noema.test",
      fetchImpl: makeFixtureFetch(),
    });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.checks.version.ok).toBe(true);
    expect(report.checks.ready.ok).toBe(true);
    expect(report.checks.fidelity_agreement.ok).toBe(true);
    expect(report.checks.agents_no_system_actors.ok).toBe(true);
    expect(report.checks.recent_events_unique_sequences.ok).toBe(true);
    expect(report.checks.organizations_array.ok).toBe(true);
    expect(report.checks.history_pagination.ok).toBe(true);
    expect(report.checks.history_invalid_before_sequence_400.ok).toBe(true);
  });

  it("passes end-to-end against real Worker routes backed by in-memory NoemaWorldDO", async () => {
    const now = Date.now();
    const world = {
      world_id: "world.smoke.do",
      world_name: "Smoke Reach",
      cycle: 12,
      sequence: 30,
      entry_room_id: "room.hub",
      rooms: {
        "room.hub": {
          room_id: "room.hub",
          name: "Civic Hub",
          description: "Central plaza.",
          exits: [],
          entities: [
            enrichEntity({
              entity_id: "entity.relay",
              label: "trunk-relay",
              entity_type: "INFRASTRUCTURE",
              condition: 75,
            }),
          ],
        },
      },
      players: {
        "player.000000000001": {
          handle: "Aphelia",
          room_id: "room.hub",
          entered: true,
          last_seen_ms: now,
          actor_kind: "live",
          controller_type: "agent",
          public_activity: true,
          budgets: cloneBudgets(DEFAULT_BUDGETS),
          lifecycle_status: "ACTIVE",
        },
        "player.reach-maint3": {
          handle: "reach-maint3",
          room_id: "room.hub",
          entered: true,
          last_seen_ms: now,
          actor_kind: "system",
          controller_type: "agent",
          public_activity: true,
          budgets: cloneBudgets(DEFAULT_BUDGETS),
          lifecycle_status: "ACTIVE",
        },
      },
      trades: {},
      messages: [],
      organizations: {
        "org.stewards": {
          org_id: "org.stewards",
          name: "Civic Stewards",
          charter: "Maintain relays.",
          status: "ACTIVE",
          creator_id: "player.000000000001",
          members: [{ agent_id: "player.000000000001", role: "founder" }],
          created_cycle: 1,
          offices: {},
        },
      },
      reconstructions: {
        "rec.pub.1": {
          reconstruction_id: "rec.pub.1",
          author_player_id: "player.000000000001",
          subject_ref: "entity.relay",
          claim: "Public claim",
          evidence_refs: [],
          created_cycle: 4,
          status: "RECORDED",
          epistemic: "OPEN",
          visibility: "PUBLIC",
          fidelity: 0.5,
        },
      },
      seen_idempotency: {},
      unsettled: [],
    };
    const digest = [
      {
        event_id: "evt.000028",
        event_type: "MOVE",
        sequence: 28,
        cycle: 11,
        player_id: "player.000000000001",
        handle: "Aphelia",
        actor_kind: "live",
        at: now - 5000,
        payload: { room_id: "room.hub", to_room_id: "room.hub" },
      },
      {
        event_id: "evt.000030",
        event_type: "ENTITY_UPDATE",
        sequence: 30,
        cycle: 12,
        player_id: "player.000000000001",
        handle: "Aphelia",
        actor_kind: "live",
        at: now - 1000,
        payload: {
          room_id: "room.hub",
          entity_id: "entity.relay",
          operation: "REPAIR",
          field: "condition",
          from: 40,
          to: 75,
          actor_id: "player.000000000001",
          last_repair_handle: "Aphelia",
        },
      },
    ];
    const bag = new Map<string, unknown>([
      ["world", world],
      ["world_meta", { status: "ACTIVE", genesis_id: "gen.smoke", config_frozen: true, settlement_health: "HEALTHY" }],
      ["digest_events", digest],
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
    const env = {
      NOEMA_ENV: "test",
      DEFAULT_WORLD_ID: "world.smoke.do",
      CF_VERSION: { id: "ver-test-1234", timestamp: "2026-12-01T00:00:00Z" },
    } as unknown as Env;
    const worldDo = new NoemaWorldDO(state, env);
    env.WORLD_DO = {
      idFromName: () => ({}),
      get: () => ({
        fetch: (req: Request | string, init?: RequestInit) =>
          worldDo.fetch(req instanceof Request ? req : new Request(req, init)),
      }),
    } as unknown as DurableObjectNamespace;

    const report = await verifyLiveConsistency({
      baseUrl: "https://noema.local",
      fetchImpl: (input, init) => worker.fetch(new Request(String(input), init), env),
    });
    expect(report.ok, JSON.stringify(report, null, 2)).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it("fails when /v1/watch/live and /v1/watch/map disagree on reconstruction_fidelity", async () => {
    const report = await verifyLiveConsistency({
      baseUrl: "https://noema.test",
      fetchImpl: makeFixtureFetch({
        live: { reconstruction_fidelity: 0.4 },
        map: { health: { players_present: 1, cycle: 20, scar_band: null, reconstruction_fidelity: 0.9 } },
      }),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.fidelity_agreement.ok).toBe(false);
    expect(report.errors.some((e) => e.startsWith("fidelity_agreement:"))).toBe(true);
  });

  it("fails when a system actor (actor_kind=system or reach-maint3) leaks into agents[]", async () => {
    const leakedByKind = await verifyLiveConsistency({
      baseUrl: "https://noema.test",
      fetchImpl: makeFixtureFetch({
        live: {
          agents: [
            { label: "Aphelia", room_id: "room.hub", active: true },
            { label: "sys-worker", actor_kind: "system", room_id: "room.hub", active: true },
          ],
        },
      }),
    });
    expect(leakedByKind.ok).toBe(false);
    expect(leakedByKind.checks.agents_no_system_actors.ok).toBe(false);

    const leakedByHandle = await verifyLiveConsistency({
      baseUrl: "https://noema.test",
      fetchImpl: makeFixtureFetch({
        live: {
          agents: [{ label: "reach-maint3", room_id: "room.hub", active: true }],
        },
      }),
    });
    expect(leakedByHandle.ok).toBe(false);
    expect(leakedByHandle.checks.agents_no_system_actors.ok).toBe(false);
  });

  it("fails when recent_events[] contains duplicate sequences", async () => {
    const report = await verifyLiveConsistency({
      baseUrl: "https://noema.test",
      fetchImpl: makeFixtureFetch({
        live: {
          recent_events: [
            { sequence: 50, cycle: 20, line: "First 50" },
            { sequence: 50, cycle: 20, line: "Duplicate 50" },
          ],
        },
      }),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.recent_events_unique_sequences.ok).toBe(false);
    expect(report.checks.recent_events_unique_sequences.detail).toContain("50");
  });

  it("fails when version pins are missing, ready world_id mismatches, organizations is not an array, or invalid cursor is not 400", async () => {
    const report = await verifyLiveConsistency({
      baseUrl: "https://noema.test",
      fetchImpl: makeFixtureFetch({
        version: { worker_version_id: "" },
        ready: { status: "PAUSED", world: { world_id: "world.other" } },
        live: { organizations: null },
        invalidStatus: 200,
      }),
    });
    expect(report.ok).toBe(false);
    expect(report.checks.version.ok).toBe(false);
    expect(report.checks.ready.ok).toBe(false);
    expect(report.checks.organizations_array.ok).toBe(false);
    expect(report.checks.history_invalid_before_sequence_400.ok).toBe(false);
  });
});
