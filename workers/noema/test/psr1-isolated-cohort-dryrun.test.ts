import { afterEach, describe, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import worker from "../src/index";
import { PRESENCE_IDLE_MS } from "../src/ops";
import { ACCEPTED_SEALS } from "../src/seal";
import { configureWorldHeadReadForTests } from "../src/settle";
import type { Env } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import { NoemaWorldDO } from "../src/world-do";
import { presentPlayerIds } from "../src/world-time";
import {
  collectPsr1Cohort,
  sha256Digest,
  validateSpecsCohortSummary,
} from "../../../scripts/psr1_cohort_collector.mjs";

const DRYRUN_WORLD_ID = "test.hosted-canonical.psr1-cohort-dryrun";
const ORIGIN = "https://noema-psr1-dryrun.invalid";
const SETTLEMENT_ORIGIN = "https://psr1-dryrun-settlement.invalid";
const SIGNING = "local-fixture-only-psr1-dryrun-signing";
const WORKER_VERSION_ID = "43ac5b4e-134b-4857-932c-b9090b4b673d";

type CanonicalHead = {
  world_id: string;
  sequence: number;
  cycle: number;
  revision: number;
  writer_generation: string;
  status: string;
  settlement_health: string;
  state_json: WorldRuntime;
  state_digest: string | null;
  ledger_head_digest: string | null;
};

type CohortControllerSpec = {
  controller_id: string;
  player_id: string;
  handle: string;
  integration_path: "official-client" | "framework-adapter" | "custom-http-ws";
  client_version: string;
  operator_class: "first-party" | "tier-3";
  operator_id: string;
  user_agent: string;
  decision_context_hash: string;
};

type CommandResponse = {
  ok: boolean;
  error?: { code: string; message?: string };
  events?: Array<{ event_id: string; event_type: string; sequence: number; payload?: Record<string, unknown> }>;
  observation?: {
    cycle?: number;
    location?: { room_id: string };
    in_world?: boolean;
  };
};

function decodeJwtSid(jwt: string): string {
  const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as { sid?: string };
  if (!payload.sid) throw new Error("JWT missing sid claim");
  return payload.sid;
}

function buildDryRunWorld(): WorldRuntime {
  return {
    world_id: DRYRUN_WORLD_ID,
    world_name: "PSR-1 Isolated Cohort Dry-Run",
    cycle: 0,
    sequence: 0,
    entry_room_id: "room.hub",
    rooms: {
      "room.hub": {
        room_id: "room.hub",
        name: "Arrival Hub",
        description: "Isolated PSR-1 staging hub.",
        exits: [{ direction: "east", to_room_id: "room.relay" }],
        entities: [
          enrichEntity({
            entity_id: "entity.salvage-cache",
            label: "salvage cache",
            entity_type: "RESOURCE",
            stock_resource: "materials",
            stock_amount: 60,
          }),
          enrichEntity({
            entity_id: "entity.relay-core",
            label: "relay core",
            entity_type: "INFRASTRUCTURE",
            condition: 10,
          }),
        ],
      },
      "room.relay": {
        room_id: "room.relay",
        name: "Relay Annex",
        description: "Eastern annex for multi-controller movement.",
        exits: [{ direction: "west", to_room_id: "room.hub" }],
        entities: [
          enrichEntity({
            entity_id: "entity.conduit-east",
            label: "conduit east",
            entity_type: "INFRASTRUCTURE",
            condition: 15,
          }),
        ],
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

function createIsolatedDryRunHarness(initialWorld: WorldRuntime) {
  const doNamesTouched = new Set<string>();
  const instances = new Map<string, NoemaWorldDO>();
  const stores = new Map<string, DurableObjectState>();
  const bags = new Map<string, Map<string, unknown>>();
  const alarms: Array<{ name: string; at: number | null }> = [];

  let head: CanonicalHead = {
    world_id: initialWorld.world_id,
    sequence: initialWorld.sequence,
    cycle: initialWorld.cycle,
    revision: 0,
    writer_generation: "do.1",
    status: "ACTIVE",
    settlement_health: "HEALTHY",
    state_json: structuredClone(initialWorld),
    state_digest: sha256Digest({ sequence: initialWorld.sequence, cycle: initialWorld.cycle }),
    ledger_head_digest: null,
  };
  const settledReceipts = new Map<string, Record<string, unknown>>();
  const fetchOriginsSeen = new Set<string>();

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      fetchOriginsSeen.add(url.origin);
      if (url.origin !== SETTLEMENT_ORIGIN) {
        throw new Error(`Forbidden external network call to ${url.origin}`);
      }
      if (url.pathname === "/rest/v1/noema_world_heads") {
        return Response.json([structuredClone(head)]);
      }
      if (url.pathname === "/rest/v1/rpc/noema_get_command_settlement") {
        const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
        const key = `${String(body.p_player_id || "")}:${String(body.p_idempotency_key || body.p_request_id || "")}`;
        return Response.json(settledReceipts.get(key) ?? null);
      }
      if (
        url.pathname === "/rest/v1/rpc/noema_commit_canonical_settlement" ||
        url.pathname === "/rest/v1/rpc/noema_commit_command_settlement"
      ) {
        const body = JSON.parse(String(init?.body || "{}")) as {
          p_expected_revision?: number;
          p_events?: Array<{ sequence: number; digest?: string }>;
          p_state_json?: WorldRuntime;
          p_state_digest?: string;
          p_writer_generation?: string;
          p_status?: string;
          p_settlement_health?: string;
          p_player_id?: string;
          p_request_id?: string;
          p_idempotency_key?: string;
          p_outcome?: Record<string, unknown>;
        };
        if (typeof body.p_expected_revision === "number" && body.p_expected_revision !== head.revision) {
          return Response.json({ code: "P0001", message: "HEAD_REVISION_CONFLICT" }, { status: 409 });
        }
        const last = Array.isArray(body.p_events) && body.p_events.length > 0 ? body.p_events.at(-1)! : null;
        const nextSequence = last ? last.sequence : head.sequence;
        const nextState = body.p_state_json ? structuredClone(body.p_state_json) : structuredClone(head.state_json);
        head = {
          ...head,
          sequence: nextSequence,
          cycle: nextState.cycle,
          revision: head.revision + 1,
          writer_generation: body.p_writer_generation || head.writer_generation,
          status: body.p_status || head.status,
          settlement_health: body.p_settlement_health || head.settlement_health,
          state_json: nextState,
          state_digest:
            body.p_state_digest ||
            sha256Digest({ sequence: nextSequence, cycle: nextState.cycle, revision: head.revision + 1 }),
          ledger_head_digest: last?.digest ?? head.ledger_head_digest,
        };
        if (body.p_player_id && (body.p_idempotency_key || body.p_request_id)) {
          const key = `${body.p_player_id}:${body.p_idempotency_key || body.p_request_id}`;
          settledReceipts.set(key, {
            ok: true,
            idempotent: true,
            revision: head.revision,
            sequence: head.sequence,
            outcome: body.p_outcome ?? null,
          });
        }
        return Response.json({
          ok: true,
          idempotent: false,
          revision: head.revision,
          sequence: head.sequence,
        });
      }
      if (
        url.pathname === "/rest/v1/noema_settled_events" ||
        url.pathname === "/rest/v1/noema_world_digests" ||
        url.pathname === "/rest/v1/noema_watch_snapshots"
      ) {
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected settlement mock route: ${url.pathname}`);
    }),
  );

  const env = {
    NOEMA_ENV: "test",
    NOEMA_PROTOCOL_VERSION: "1",
    NOEMA_COMMAND_RECEIPTS: "1",
    DEFAULT_WORLD_ID: DRYRUN_WORLD_ID,
    TOKEN_SIGNING_SECRET: SIGNING,
    SUPABASE_URL: SETTLEMENT_ORIGIN,
    SUPABASE_SERVICE_ROLE_KEY: "isolated-dryrun-key-not-real",
    WORLD_DO: {
      idFromName: (name: string) => ({ name }),
      get: ({ name }: { name: string }) => ({
        async fetch(input: string | Request, init?: RequestInit) {
          doNamesTouched.add(name);
          const request = input instanceof Request ? input : new Request(input, init);
          let instance = instances.get(name);
          if (!instance) {
            let state = stores.get(name);
            if (!state) {
              const bag = new Map<string, unknown>(
                name === DRYRUN_WORLD_ID
                  ? [
                      ["world", structuredClone(initialWorld)],
                      [
                        "world_meta",
                        {
                          status: "ACTIVE",
                          genesis_id: "genesis.psr1.isolated-dryrun",
                          config_frozen: true,
                          settlement_health: "HEALTHY",
                          writer_generation: "do.1",
                          revision: 0,
                        },
                      ],
                    ]
                  : [],
              );
              bags.set(name, bag);
              state = {
                storage: {
                  async get(key: string) {
                    return structuredClone(bag.get(key));
                  },
                  async put(key: string | Record<string, unknown>, value?: unknown) {
                    const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
                    for (const [k, v] of entries) {
                      bag.set(k, structuredClone(v));
                    }
                  },
                  async setAlarm(at: number) {
                    alarms.push({ name, at });
                  },
                  async deleteAlarm() {
                    alarms.push({ name, at: null });
                  },
                  async getAlarm() {
                    return alarms.filter((a) => a.name === name).at(-1)?.at ?? null;
                  },
                },
                acceptWebSocket() {},
              } as unknown as DurableObjectState;
              stores.set(name, state);
            }
            instance = new NoemaWorldDO(state, env);
            instances.set(name, instance);
          }
          return instance.fetch(request);
        },
      }),
    },
  } as unknown as Env;

  let reqCounter = 0;
  async function sendCommand(
    token: string,
    command: string,
    args: Record<string, unknown> = {},
    userAgent = "noema-client/0.3.2",
  ): Promise<{ status: number; body: CommandResponse }> {
    const reqId = `psr1.dryrun.${++reqCounter}`;
    const res = await worker.fetch(
      new Request(`${ORIGIN}/v1/command`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-Noema-Seal": ACCEPTED_SEALS[0],
          "User-Agent": userAgent,
        },
        body: JSON.stringify({
          request_id: reqId,
          idempotency_key: reqId,
          world_id: DRYRUN_WORLD_ID,
          command,
          arguments: args,
        }),
      }),
      env,
    );
    const body = (await res.json()) as CommandResponse;
    return { status: res.status, body };
  }

  async function adminLifecycle(action: string, reason: string) {
    const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(DRYRUN_WORLD_ID));
    const res = await stub.fetch("https://do/admin-lifecycle", {
      method: "POST",
      headers: { "content-type": "application/json", "x-noema-world-id": DRYRUN_WORLD_ID },
      body: JSON.stringify({ action, reason, world_id: DRYRUN_WORLD_ID }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  function currentHeadSnapshot() {
    return {
      world_id: head.world_id,
      sequence: head.sequence,
      cycle: head.cycle,
      revision: head.revision,
      state_digest: head.state_digest,
    };
  }

  function liveWorld(): WorldRuntime {
    const inst = instances.get(DRYRUN_WORLD_ID);
    if (!inst) throw new Error("DO not instantiated");
    return (inst as unknown as { world: WorldRuntime }).world;
  }

  return {
    env,
    sendCommand,
    adminLifecycle,
    currentHeadSnapshot,
    liveWorld,
    doNamesTouched,
    fetchOriginsSeen,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PSR-1 Isolated 6-Controller Staging Dry-Run (P08)", () => {
  it("runs 6 concurrent Controllers across all 3 paths through contention, 2 remints, presence recovery, Path 8 PRE==POST, and Δcycle=24 passing PSR-1 + Specs #422", async () => {
    let nowMs = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => nowMs);
    configureWorldHeadReadForTests({ now: () => nowMs, random: () => 0 });

    const seed = buildDryRunWorld();
    const h = createIsolatedDryRunHarness(seed);

    const specs: CohortControllerSpec[] = [
      {
        controller_id: "ctrl.dryrun.oc1",
        player_id: "player.oc1",
        handle: "oc1",
        integration_path: "official-client",
        client_version: "noema-client==0.3.2",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        user_agent: "noema-client/0.3.2",
        decision_context_hash: "sha256:dryrun-ctx-oc-1",
      },
      {
        controller_id: "ctrl.dryrun.oc2",
        player_id: "player.oc2",
        handle: "oc2",
        integration_path: "official-client",
        client_version: "noema-client==0.3.2",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        user_agent: "noema-client/0.3.2",
        decision_context_hash: "sha256:dryrun-ctx-oc-2",
      },
      {
        controller_id: "ctrl.dryrun.fa1",
        player_id: "player.fa1",
        handle: "fa1",
        integration_path: "framework-adapter",
        client_version: "noema-client==0.3.2+openai-adapter/1.0",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        user_agent: "noema-openai-adapter/1.0 noema-client/0.3.2",
        decision_context_hash: "sha256:dryrun-ctx-fa-1",
      },
      {
        controller_id: "ctrl.dryrun.fa2",
        player_id: "player.fa2",
        handle: "fa2",
        integration_path: "framework-adapter",
        client_version: "noema-client==0.3.2+openai-adapter/1.0",
        operator_class: "first-party",
        operator_id: "op.zerostate",
        user_agent: "noema-openai-adapter/1.0 noema-client/0.3.2",
        decision_context_hash: "sha256:dryrun-ctx-fa-2",
      },
      {
        controller_id: "ctrl.dryrun.t3a",
        player_id: "player.t3a",
        handle: "t3a",
        integration_path: "custom-http-ws",
        client_version: "external-hermes-skill/0.4.0",
        operator_class: "tier-3",
        operator_id: "op.external.alpha",
        user_agent: "external-hermes-skill/0.4.0",
        decision_context_hash: "sha256:dryrun-ctx-t3-a",
      },
      {
        controller_id: "ctrl.dryrun.t3b",
        player_id: "player.t3b",
        handle: "t3b",
        integration_path: "custom-http-ws",
        client_version: "external-raw-rest-ws/1.2.0",
        operator_class: "tier-3",
        operator_id: "op.external.beta",
        user_agent: "external-raw-rest-ws/1.2.0",
        decision_context_hash: "sha256:dryrun-ctx-t3-b",
      },
    ];

    const stateByCtrl = new Map<
      string,
      {
        spec: CohortControllerSpec;
        token: string;
        session_id: string;
        consequential_acts: number;
        total_actions: number;
        first_seen_at: string | null;
        last_seen_at: string | null;
      }
    >();

    for (const spec of specs) {
      const minted = await mintControllerToken(h.env, {
        handle: spec.handle,
        controllerType: "agent",
        playerId: spec.player_id,
        controllerId: spec.controller_id,
      });
      stateByCtrl.set(spec.controller_id, {
        spec,
        token: minted.access_token,
        session_id: decodeJwtSid(minted.access_token),
        consequential_acts: 0,
        total_actions: 0,
        first_seen_at: null,
        last_seen_at: null,
      });
    }

    async function exec(
      controllerId: string,
      command: string,
      args: Record<string, unknown> = {},
      isConsequential = false,
    ) {
      const st = stateByCtrl.get(controllerId)!;
      const res = await h.sendCommand(st.token, command, args, st.spec.user_agent);
      expect(res.status, `${controllerId} ${command} HTTP status`).toBe(200);
      expect(res.body.ok, `${controllerId} ${command}: ${JSON.stringify(res.body.error)}`).toBe(true);
      const isoNow = new Date(nowMs).toISOString();
      if (!st.first_seen_at) st.first_seen_at = isoNow;
      st.last_seen_at = isoNow;
      st.total_actions += 1;
      if (isConsequential) st.consequential_acts += 1;
      return res.body;
    }

    async function advanceOneCycle() {
      const cycleBefore = h.liveWorld().cycle;
      for (const spec of specs) {
        await exec(spec.controller_id, "WAIT", {}, false);
      }
      expect(h.liveWorld().cycle).toBe(cycleBefore + 1);
    }

    // 1. All 6 Controllers enter concurrently across all 3 integration paths.
    const enterResults = await Promise.all(specs.map((s) => exec(s.controller_id, "ENTER_WORLD", {}, false)));
    expect(enterResults.every((r) => r.ok)).toBe(true);
    expect(presentPlayerIds(h.liveWorld().players, nowMs)).toHaveLength(6);

    // 2. Real Cross-Path Consequential Contention against shared entities (`entity.salvage-cache` & `entity.relay-core`).
    const harvestContentionActions: Array<{
      controller_id: string;
      player_id: string;
      integration_path: string;
      action_type: string;
      sequence: number;
      event_id: string;
    }> = [];
    const harvestResponses = await Promise.all(
      specs.map(async (s) => {
        const res = await exec(s.controller_id, "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
        const ev = res.events?.find((e) => e.event_type === "ENTITY_UPDATE") ?? res.events?.[0];
        expect(ev).toBeDefined();
        return { spec: s, ev: ev! };
      }),
    );
    for (const { spec, ev } of harvestResponses) {
      harvestContentionActions.push({
        controller_id: spec.controller_id,
        player_id: spec.player_id,
        integration_path: spec.integration_path,
        action_type: "HARVEST",
        sequence: ev.sequence,
        event_id: ev.event_id,
      });
    }
    const cacheAfterHarvest = h
      .liveWorld()
      .rooms["room.hub"].entities.find((e) => e.entity_id === "entity.salvage-cache");
    expect(cacheAfterHarvest?.stock_amount).toBe(54);

    // Cross-path REPAIR contention on shared infrastructure `entity.relay-core` (all 3 paths).
    const repairBefore = h
      .liveWorld()
      .rooms["room.hub"].entities.find((e) => e.entity_id === "entity.relay-core")?.condition;
    const repairContentionActions: typeof harvestContentionActions = [];
    for (const cid of ["ctrl.dryrun.oc1", "ctrl.dryrun.fa1", "ctrl.dryrun.t3a"]) {
      const spec = stateByCtrl.get(cid)!.spec;
      const res = await exec(cid, "REPAIR", { entity_id: "entity.relay-core" }, true);
      const ev = res.events?.find((e) => e.event_type === "ENTITY_UPDATE") ?? res.events?.[0];
      expect(ev).toBeDefined();
      repairContentionActions.push({
        controller_id: spec.controller_id,
        player_id: spec.player_id,
        integration_path: spec.integration_path,
        action_type: "REPAIR",
        sequence: ev!.sequence,
        event_id: ev!.event_id,
      });
    }
    const repairAfter = h
      .liveWorld()
      .rooms["room.hub"].entities.find((e) => e.entity_id === "entity.relay-core")?.condition;
    expect(repairAfter).toBeGreaterThan(repairBefore ?? 0);

    const contentionDigests = [
      {
        digest: sha256Digest({ target_id: "entity.salvage-cache", actions: harvestContentionActions }),
        target_id: "entity.salvage-cache",
        cycle: h.liveWorld().cycle,
        actions: harvestContentionActions,
      },
      {
        digest: sha256Digest({ target_id: "entity.relay-core", actions: repairContentionActions }),
        target_id: "entity.relay-core",
        cycle: h.liveWorld().cycle,
        actions: repairContentionActions,
      },
    ];

    const remintRebindCycles: Array<{
      controller_id: string;
      player_id: string;
      previous_session_id: string;
      new_session_id: string;
      rebind_verified: boolean;
      post_rebind_action_ok: boolean;
      cycle: number;
    }> = [];

    const presenceDropoutRecoveries: Array<{
      controller_id: string;
      player_id: string;
      dropout_observed: boolean;
      recovered: boolean;
      pre_dropout_present_count: number;
      during_dropout_present_count: number;
      post_recovery_present_count: number;
      dropout_kind: string;
      cycle: number;
    }> = [];

    const path8RecoverChecks: Array<{
      in_window: boolean;
      recover_ok: boolean;
      cycle: number;
      pre_head: ReturnType<typeof h.currentHeadSnapshot>;
      post_head: ReturnType<typeof h.currentHeadSnapshot>;
    }> = [];

    const censusWindows: Array<{
      label: string;
      source: string;
      cycle: number;
      present_player_ids: string[];
    }> = [];

    // 3. Advance 24 full Deep Time cycles (`Δcycle = 24 >= 12` & `>= 24`), interleaving:
    //    - Cycle 4: all 6 MOVE east -> room.relay (consequential act #2)
    //    - Cycle 6: JWT remint/rebind #1 (`ctrl.dryrun.fa1`, framework-adapter) + MOVE west
    //    - Cycle 8: remaining 5 MOVE west -> room.hub (consequential act #3 for all 6)
    //    - Cycle 10: presence dropout + clean recovery (`ctrl.dryrun.t3b`, Tier-3)
    //    - Cycle 12: in-window Path 8 recover check asserting PRE head == POST head + labeled census
    //    - Cycle 16: JWT remint/rebind #2 (`ctrl.dryrun.t3a`, Tier-3 custom-http-ws) + HARVEST
    for (let cycle = 0; cycle < 24; cycle++) {
      nowMs += 1_000;

      if (cycle === 4) {
        for (const s of specs) {
          await exec(s.controller_id, "MOVE", { target_id: "east" }, true);
        }
      }

      if (cycle === 6) {
        const target = stateByCtrl.get("ctrl.dryrun.fa1")!;
        const prevSid = target.session_id;
        const reminted = await mintControllerToken(h.env, {
          handle: target.spec.handle,
          controllerType: "agent",
          playerId: target.spec.player_id,
          controllerId: target.spec.controller_id,
        });
        const newSid = decodeJwtSid(reminted.access_token);
        expect(newSid).not.toBe(prevSid);
        target.token = reminted.access_token;
        target.session_id = newSid;

        await exec(target.spec.controller_id, "MOVE", { target_id: "west" }, true);
        const boundSid = h.liveWorld().players[target.spec.player_id]?.controlling_session_id;
        expect(boundSid).toBe(newSid);
        remintRebindCycles.push({
          controller_id: target.spec.controller_id,
          player_id: target.spec.player_id,
          previous_session_id: prevSid,
          new_session_id: newSid,
          rebind_verified: boundSid === newSid,
          post_rebind_action_ok: true,
          cycle: h.liveWorld().cycle,
        });
      }

      if (cycle === 8) {
        for (const s of specs) {
          if (s.controller_id === "ctrl.dryrun.fa1") continue;
          await exec(s.controller_id, "MOVE", { target_id: "west" }, true);
        }
      }

      if (cycle === 10) {
        const preCount = presentPlayerIds(h.liveWorld().players, nowMs).length;
        expect(preCount).toBe(6);

        // Advance clock past PRESENCE_IDLE_MS while 5 controllers stay active and ctrl.dryrun.t3b goes silent.
        nowMs += PRESENCE_IDLE_MS + 5_000;
        for (const s of specs.slice(0, 5)) {
          await exec(s.controller_id, "LOOK", {}, false);
        }
        const duringPresent = presentPlayerIds(h.liveWorld().players, nowMs);
        expect(duringPresent).toHaveLength(5);
        expect(duringPresent).not.toContain("player.t3b");

        // Recover ctrl.dryrun.t3b with a real consequential action.
        await exec("ctrl.dryrun.t3b", "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
        const postPresent = presentPlayerIds(h.liveWorld().players, nowMs);
        expect(postPresent).toHaveLength(6);
        expect(postPresent).toContain("player.t3b");

        presenceDropoutRecoveries.push({
          controller_id: "ctrl.dryrun.t3b",
          player_id: "player.t3b",
          dropout_observed: true,
          recovered: true,
          pre_dropout_present_count: preCount,
          during_dropout_present_count: duringPresent.length,
          post_recovery_present_count: postPresent.length,
          dropout_kind: "idle_timeout",
          cycle: h.liveWorld().cycle,
        });
      }

      if (cycle === 12) {
        const preDrillPresent = presentPlayerIds(h.liveWorld().players, nowMs);
        expect(preDrillPresent).toHaveLength(6);
        censusWindows.push({
          label: "psr1-dryrun-mid-census",
          source: "labeled_world_census",
          cycle: h.liveWorld().cycle,
          present_player_ids: preDrillPresent,
        });

        const preHead = h.currentHeadSnapshot();
        const inc = await h.adminLifecycle("incident", "psr1-dryrun-path8-enter-incident");
        expect(inc.status).toBe(200);
        expect(inc.body.status).toBe("INCIDENT");

        const rec = await h.adminLifecycle("recover", "psr1-dryrun-path8-recover");
        expect(rec.status).toBe(200);
        expect(rec.body).toMatchObject({
          ok: true,
          status: "ACTIVE",
          settlement_health: "HEALTHY",
          recover_mode: "restore",
          head_present: true,
          revision: preHead.revision,
        });

        const postHead = h.currentHeadSnapshot();
        expect(postHead).toEqual(preHead);
        expect(h.liveWorld().sequence).toBe(preHead.sequence);
        expect(h.liveWorld().cycle).toBe(preHead.cycle);

        path8RecoverChecks.push({
          in_window: true,
          recover_ok: true,
          cycle: h.liveWorld().cycle,
          pre_head: preHead,
          post_head: postHead,
        });
      }

      if (cycle === 13) {
        const postRecoverPresent = presentPlayerIds(h.liveWorld().players, nowMs);
        expect(postRecoverPresent).toHaveLength(6);
      }

      if (cycle === 16) {
        const target = stateByCtrl.get("ctrl.dryrun.t3a")!;
        const prevSid = target.session_id;
        const reminted = await mintControllerToken(h.env, {
          handle: target.spec.handle,
          controllerType: "agent",
          playerId: target.spec.player_id,
          controllerId: target.spec.controller_id,
        });
        const newSid = decodeJwtSid(reminted.access_token);
        expect(newSid).not.toBe(prevSid);
        target.token = reminted.access_token;
        target.session_id = newSid;

        await exec(target.spec.controller_id, "HARVEST", { entity_id: "entity.salvage-cache", amount: 1 }, true);
        const boundSid = h.liveWorld().players[target.spec.player_id]?.controlling_session_id;
        expect(boundSid).toBe(newSid);
        remintRebindCycles.push({
          controller_id: target.spec.controller_id,
          player_id: target.spec.player_id,
          previous_session_id: prevSid,
          new_session_id: newSid,
          rebind_verified: boundSid === newSid,
          post_rebind_action_ok: true,
          cycle: h.liveWorld().cycle,
        });
      }

      await advanceOneCycle();
    }

    expect(h.liveWorld().cycle).toBe(24);

    // 4. Feed all collected receipts into scripts/psr1_cohort_collector.mjs (P07).
    const collectorInput = {
      world_id: DRYRUN_WORLD_ID,
      worker_version_id: WORKER_VERSION_ID,
      expected_client_version: "noema-client==0.3.2",
      recorded_at: "2026-12-02T08:00:00Z",
      start_cycle: 0,
      end_cycle: h.liveWorld().cycle,
      controllers: specs.map((spec) => {
        const st = stateByCtrl.get(spec.controller_id)!;
        return {
          controller_id: spec.controller_id,
          player_id: spec.player_id,
          integration_path: spec.integration_path,
          client_version: spec.client_version,
          operator_class: spec.operator_class,
          operator_id: spec.operator_id,
          decision_context_hash: spec.decision_context_hash,
          consequential_acts: st.consequential_acts,
          total_actions: st.total_actions,
          start_cycle: 0,
          end_cycle: h.liveWorld().cycle,
          first_seen_at: st.first_seen_at,
          last_seen_at: st.last_seen_at,
          protocol_regressions: 0,
        };
      }),
      remint_rebind_cycles: remintRebindCycles,
      presence_dropout_recoveries: presenceDropoutRecoveries,
      path8_recover_checks: path8RecoverChecks,
      contention_digests: contentionDigests,
      observed_gateway_limits: [
        {
          status_code: 200,
          limit_scope: "isolated_dryrun_no_rate_limit_triggered",
          note: "Zero 429 responses observed in isolated in-process DO dry-run",
        },
      ],
      census_windows: censusWindows,
      protocol_regressions: 0,
    };

    const collected = collectPsr1Cohort(collectorInput);
    expect(collected.errors).toEqual([]);
    expect(collected.ok).toBe(true);
    expect(collected.psr1_scenario_ok).toBe(true);
    expect(collected.specs_validator_ok).toBe(true);
    expect(collected.secret_scan.clean).toBe(true);

    const summary = collected.psr1_cohort_summary!;
    expect(validateSpecsCohortSummary(summary)).toEqual([]);
    expect(summary.total_controllers).toBe(6);
    expect(summary.concurrent_controllers).toBe(6);
    expect(collected.evidence_pack!.psr1_floor_checks.concurrent_controllers).toMatchObject({
      observed: 6,
      evidence_source: "labeled_census_and_interval_overlap",
      status: "PASS",
    });
    expect(summary.non_first_party_controllers).toBe(2);
    expect(summary.non_first_party_styles).toEqual(["custom-http-ws", "framework-adapter"]);
    expect(summary.tier3_operators).toBe(2);
    expect(summary.delta_cycle).toBe(24);
    expect(summary.min_consequential_acts_per_controller).toBeGreaterThanOrEqual(3);
    expect(summary.min_actions_per_player).toBeGreaterThanOrEqual(20);
    expect(summary.total_actions).toBeGreaterThanOrEqual(60);
    expect(summary.remint_rebind_cycles).toBe(2);
    expect(summary.presence_dropout_recoveries).toBe(1);
    expect(summary.path8_recover_pre_eq_post).toBe(1);
    expect(summary.cross_path_consequential_contentions).toBe(2);
    expect(summary.protocol_regressions).toBe(0);

    // 5. Isolation guarantees: zero production DO writes, zero external network calls.
    const worldDosTouched = [...h.doNamesTouched].filter((name) => !name.startsWith("__"));
    expect(worldDosTouched).toEqual([DRYRUN_WORLD_ID]);
    expect([...h.fetchOriginsSeen]).toEqual([SETTLEMENT_ORIGIN]);

    // 6. Fail-closed verification on dry-run receipts: shared context or head drift fails immediately.
    const sharedCtxCopy = structuredClone(collectorInput);
    sharedCtxCopy.controllers[1].decision_context_hash = sharedCtxCopy.controllers[0].decision_context_hash;
    const sharedRes = collectPsr1Cohort(sharedCtxCopy);
    expect(sharedRes.ok).toBe(false);
    expect(sharedRes.psr1_cohort_summary!.excluded_shared_context_controllers).toBe(2);

    const headDriftCopy = structuredClone(collectorInput);
    headDriftCopy.path8_recover_checks[0].post_head.sequence -= 1;
    const driftRes = collectPsr1Cohort(headDriftCopy);
    expect(driftRes.ok).toBe(false);
    expect(driftRes.evidence_pack!.psr1_floor_checks.path8_recover_pre_eq_post.status).toBe("FAIL");
  }, 30_000);
});
