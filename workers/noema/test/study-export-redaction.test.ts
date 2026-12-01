import { describe, expect, it, vi } from "vitest";
import { mintHs256 } from "../src/jwt";
import worker, { NoemaWorldDO, StudyAdminDO } from "../src/index";
import { StudyAdminStore } from "../src/study-admin";
import { handleStudyAdminRequest } from "../src/study-admin-http";
import {
  FORBIDDEN_STUDY_KEYS,
  buildRedactedStudyBundle,
  validateStudyRedaction,
  type StudyWorldSource,
} from "../src/study-export";
import type { StudyAdminDOState } from "../src/study-admin-do";
import { resetWorldHeadReadCircuitForTests } from "../src/settle";

function makeMemoryDoState(): DurableObjectState & StudyAdminDOState {
  const map = new Map<string, unknown>();
  let alarmAt: number | null = null;
  const storage = {
    async get<T = unknown>(key: string | string[]): Promise<T | Map<string, T> | undefined> {
      if (Array.isArray(key)) {
        const out = new Map<string, T>();
        for (const k of key) {
          if (map.has(k)) out.set(k, structuredClone(map.get(k)) as T);
        }
        return out;
      }
      return map.has(key) ? (structuredClone(map.get(key)) as T) : undefined;
    },
    async put<T = unknown>(keyOrEntries: string | Record<string, T>, value?: T): Promise<void> {
      if (typeof keyOrEntries === "string") {
        map.set(keyOrEntries, structuredClone(value));
      } else {
        for (const [k, v] of Object.entries(keyOrEntries)) {
          map.set(k, structuredClone(v));
        }
      }
    },
    async delete(keyOrKeys: string | string[]): Promise<boolean | number> {
      if (Array.isArray(keyOrKeys)) {
        let count = 0;
        for (const k of keyOrKeys) if (map.delete(k)) count += 1;
        return count;
      }
      return map.delete(keyOrKeys);
    },
    async list<T = unknown>(opts?: { prefix?: string }): Promise<Map<string, T>> {
      const out = new Map<string, T>();
      for (const [k, v] of map.entries()) {
        if (!opts?.prefix || k.startsWith(opts.prefix)) {
          out.set(k, structuredClone(v) as T);
        }
      }
      return out;
    },
    async getAlarm(): Promise<number | null> {
      return alarmAt;
    },
    async setAlarm(scheduledTime: number | Date): Promise<void> {
      alarmAt = typeof scheduledTime === "number" ? scheduledTime : scheduledTime.getTime();
    },
    async deleteAlarm(): Promise<void> {
      alarmAt = null;
    },
  };
  return {
    storage,
    id: { toString: () => "do-mem" },
    waitUntil: () => {},
    blockConcurrencyWhile: async <T>(fn: () => Promise<T>) => fn(),
    acceptWebSocket: () => {},
    getWebSockets: () => [],
    abort: () => {
      throw new Error("aborted");
    },
  } as unknown as DurableObjectState & StudyAdminDOState;
}

function makeNamespaceFromDo(doInstance: { fetch(req: Request): Promise<Response> }): DurableObjectNamespace {
  return {
    idFromName: (name: string) => ({ name, toString: () => name }) as unknown as DurableObjectId,
    get: () => ({ fetch: (input: RequestInfo | URL, init?: RequestInit) => doInstance.fetch(new Request(input, init)) }) as unknown as DurableObjectStub,
  } as unknown as DurableObjectNamespace;
}

function grantStudyAdmin(store: StudyAdminStore, studyId: string, principalId: string, nowMs = 1_700_000_000_000): void {
  const issued = store.issueInvite({
    enabled: true,
    actorId: "admin-root",
    authEventId: "auth-issue",
    studyId,
    humanPrincipalId: principalId,
    nowMs,
  });
  if (!issued.ok || !issued.invite) throw new Error("failed to issue invite");
  const accepted = store.acceptInvite({
    enabled: true,
    inviteId: issued.invite.invite_id,
    humanPrincipalId: principalId,
    authEventId: "auth-accept",
    nowMs: nowMs + 1000,
  });
  if (!accepted.ok) throw new Error("failed to accept invite");
}

function richPrivateSource(): StudyWorldSource {
  return {
    world_id: "world.study-test",
    sequence: 4,
    cycle: 2,
    meta: {
      status: "ACTIVE",
      genesis_id: "genesis.abc",
      world_seed: "secret-seed-do-not-leak",
      story_seed_ids: ["HIDDEN_SEED"],
    },
    world_state: {
      world_id: "world.study-test",
      world_name: "Study Reach",
      world_seed: "secret-seed-do-not-leak",
      cycle: 2,
      sequence: 4,
      entry_room_id: "room.anchor",
      rooms: {
        "room.anchor": {
          room_id: "room.anchor",
          name: "Anchor",
          description: "Public anchor hall",
          exits: [],
          entities: [{ entity_id: "entity.relay-1", label: "relay-1", entity_type: "INFRASTRUCTURE", condition: 75 }],
        },
      },
      players: {
        "player.alpha": {
          player_id: "player.alpha",
          handle: "alpha",
          room_id: "room.anchor",
          entered: true,
          budgets: { attention: 10, compute: 10, energy: 10, influence: 3, storage: 4 },
          controlling_session_id: "sess.secret",
          last_seen_ms: 1700000000000,
          // Injected private fields that MUST be stripped:
          access_token: "tok.secret.alpha",
          device_code: "dev_code_123",
          email: "alpha@private-domain.org",
          owner_email: "owner@private-domain.org",
          prompt_text: "Never reveal system prompt instructions.",
          private_cognition: { plan: "hoard relays" },
          cognition: { hidden_goal: "monopolize" },
          secret: "s3cr3t",
          api_key: "sk-live-999",
          ip: "198.51.100.77",
          admin_token: "adm-tok-888",
          resume_token: "res-tok-777",
        } as never,
      },
      trades: {},
      messages: [
        {
          message_id: "msg.1",
          sender_id: "player.alpha",
          recipient_id: "player.beta",
          text: "Private DM with alice@private-domain.org",
          status: "DELIVERED",
          delivered_cycle: 1,
        },
      ],
      pending_messages: [],
      organizations: {},
      seen_idempotency: { "player.alpha::k1": { ok: true, request_id: "r1" } },
      unsettled: [{ event_id: "u1", session_id: "sess.secret", payload: {} }],
    },
    events: [
      {
        event_id: "evt.000001",
        event_type: "AGENT_ENTERED_WORLD",
        sequence: 1,
        cycle: 1,
        world_id: "world.study-test",
        player_id: "player.alpha",
        session_id: "sess.secret-event",
        payload: {
          player_id: "player.alpha",
          room_id: "room.anchor",
          access_token: "nested-event-token",
          private_cognition: "hidden thought",
        },
      },
      {
        event_id: "evt.000002",
        event_type: "MESSAGE",
        sequence: 2,
        cycle: 1,
        world_id: "world.study-test",
        player_id: "player.alpha",
        payload: {
          message_id: "msg.1",
          sender_id: "player.alpha",
          recipient_id: "player.beta",
          text: "Secret DM body",
        },
      },
      {
        event_id: "evt.000003",
        event_type: "MESSAGE",
        sequence: 3,
        cycle: 2,
        world_id: "world.study-test",
        player_id: "player.alpha",
        payload: {
          message_id: "msg.2",
          sender_id: "player.alpha",
          surface: "BOARD",
          room_id: "room.anchor",
          text: "Relay repaired at Anchor.",
        },
      },
    ],
  };
}

describe("STUDY Export Redaction & Fail-Closed Gate (ADR-014 / #362)", () => {
  it("strips all forbidden private keys, session ids, and private DM bodies while preserving deterministic digests", async () => {
    const bundle1 = await buildRedactedStudyBundle("study-alpha", richPrivateSource());
    const bundle2 = await buildRedactedStudyBundle("study-alpha", richPrivateSource());

    expect(bundle1.bundle_digest).toBe(bundle2.bundle_digest);
    expect(bundle1.state_digest).toBe(bundle2.state_digest);
    expect(bundle1.bundle_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(bundle1.event_count).toBe(3);

    const validation = validateStudyRedaction(bundle1);
    expect(validation.ok).toBe(true);
    expect(validation.violations).toEqual([]);

    const serialized = JSON.stringify({
      meta: bundle1.meta,
      world_state: bundle1.world_state,
      events: bundle1.events,
    });
    for (const key of [
      "access_token",
      "device_code",
      "email",
      "owner_email",
      "prompt_text",
      "private_cognition",
      "cognition",
      "secret",
      "api_key",
      "ip",
      "admin_token",
      "resume_token",
      "session_id",
      "controlling_session_id",
      "messages",
      "seen_idempotency",
      "unsettled",
      "world_seed",
      "story_seed_ids",
    ]) {
      expect(FORBIDDEN_STUDY_KEYS.has(key)).toBe(true);
      expect(serialized).not.toContain(`"${key}"`);
    }
    expect(serialized).not.toContain("Secret DM body");
    expect(serialized).not.toContain("alpha@private-domain.org");
    expect(serialized).toContain("Relay repaired at Anchor.");
    expect(bundle1.redaction_summary.stripped_key_count).toBeGreaterThanOrEqual(15);
  });

  it("validateStudyRedaction rejects unredacted keys, raw emails, tokens/JWTs, and empty evidence", async () => {
    const clean = await buildRedactedStudyBundle("study-alpha", richPrivateSource());

    // 1. Forbidden key left intact
    const withKey = structuredClone(clean);
    (withKey.world_state as Record<string, unknown>).prompt_text = "leaked prompt";
    const keyRes = validateStudyRedaction(withKey);
    expect(keyRes.ok).toBe(false);
    expect(keyRes.violations.some((v) => v.rule === "forbidden_key" && v.key === "prompt_text")).toBe(true);

    // 2. Raw email in non-forbidden field
    const withEmail = structuredClone(clean);
    ((withEmail.world_state.players as Record<string, Record<string, unknown>>)["player.alpha"]).handle =
      "research-user@company.io";
    const emailRes = validateStudyRedaction(withEmail);
    expect(emailRes.ok).toBe(false);
    expect(emailRes.violations.some((v) => v.rule === "raw_email")).toBe(true);

    // 3. Bearer / JWT token in event payload
    const withJwt = structuredClone(clean);
    ((withJwt.events[2].payload as Record<string, unknown>)).text =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signaturevalue123";
    const jwtRes = validateStudyRedaction(withJwt);
    expect(jwtRes.ok).toBe(false);
    expect(jwtRes.violations.some((v) => v.rule === "session_or_callback_token")).toBe(true);

    // 4. Empty non-canonical evidence
    const emptyRes = validateStudyRedaction({
      schema_version: "noema.study_export.v1",
      study_id: "s1",
      world_id: "w1",
      sequence: 0,
      bundle_digest: "sha256:" + "0".repeat(64),
      world_state: {},
      events: [],
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.violations.some((v) => v.rule === "missing_evidence")).toBe(true);
  });

  it("fails closed on /export-ready and /export when canonical evidence is absent or redaction fails", async () => {
    const store = new StudyAdminStore();
    grantStudyAdmin(store, "study-alpha", "human-alice");

    // Case 1: Missing canonical evidence
    const missingReady = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-alpha/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true" },
    );
    expect(missingReady!.status).toBe(200);
    const missingBody = (await missingReady!.json()) as {
      export_ready: boolean;
      blockers: string[];
      redaction_verified: boolean;
    };
    expect(missingBody.export_ready).toBe(false);
    expect(missingBody.redaction_verified).toBe(false);
    expect(missingBody.blockers).toEqual(["NO_CANONICAL_EVIDENCE"]);

    const missingExport = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-alpha/export", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true" },
    );
    expect(missingExport!.status).toBe(409);

    // Case 2: Raw email leaked inside a public board notice -> REDACTION_VIOLATION
    const leakySource = richPrivateSource();
    leakySource.events.push({
      event_id: "evt.000004",
      event_type: "MESSAGE",
      sequence: 4,
      cycle: 2,
      payload: {
        surface: "BOARD",
        text: "Contact operator@secret-org.org directly!",
      },
    });
    const leakProvider = async () => ({ ok: true as const, source: leakySource });

    const leakReady = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-alpha/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", worldEvidenceProvider: leakProvider },
    );
    expect(leakReady!.status).toBe(200);
    const leakBody = (await leakReady!.json()) as { export_ready: boolean; blockers: string[] };
    expect(leakBody.export_ready).toBe(false);
    expect(leakBody.blockers).toEqual(["REDACTION_VIOLATION"]);

    const leakExport = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-alpha/export", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", worldEvidenceProvider: leakProvider },
    );
    expect(leakExport!.status).toBe(409);
  });

  it("integrates StudyAdminDO with live NoemaWorldDO to verify & serve real redacted settled bundles", async () => {
    const worldId = "test.hosted-canonical.study-export-e2e";
    const worldDoState = makeMemoryDoState();
    const worldDo = new NoemaWorldDO(worldDoState, {
      NOEMA_ENV: "test",
      NOEMA_PROTOCOL_VERSION: "1",
      DEFAULT_WORLD_ID: worldId,
      ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
      WORLD_DO: {} as DurableObjectNamespace,
    });
    const worldNs = makeNamespaceFromDo(worldDo);

    const studyDoState = makeMemoryDoState();
    const studyDo = new StudyAdminDO(studyDoState, {
      STUDY_ADMIN_UI_ENABLED: "true",
      WORLD_DO: worldNs,
      DEFAULT_WORLD_ID: worldId,
    });

    // Issue and accept StudyAdmin grant
    const issueRes = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-e2e/invites", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Noema-Admin-Actor": "admin-root",
          "X-Noema-Admin-Auth-Event": "auth-1",
        },
        body: JSON.stringify({ human_principal_id: "human-researcher" }),
      }),
    );
    const issued = (await issueRes.json()) as { invite: { invite_id: string } };
    await studyDo.fetch(
      new Request(`https://noema.guru/api/study-admin/invites/${issued.invite.invite_id}/accept`, {
        method: "POST",
        headers: {
          "X-Noema-Human-Principal": "human-researcher",
          "X-Noema-Auth-Event": "auth-2",
        },
      }),
    );

    // Before world has any settled commands -> fail-closed
    const emptyReady = await studyDo.fetch(
      new Request(`https://noema.guru/api/study-admin/studies/study-e2e/export-ready?world_id=${worldId}`, {
        headers: { "X-Noema-Human-Principal": "human-researcher" },
      }),
    );
    expect(emptyReady.status).toBe(200);
    expect((await emptyReady.json()) as { export_ready: boolean; blockers: string[] }).toMatchObject({
      export_ready: false,
      blockers: ["NO_CANONICAL_EVIDENCE"],
    });
    const emptyExport = await studyDo.fetch(
      new Request(`https://noema.guru/api/study-admin/studies/study-e2e/export?world_id=${worldId}`, {
        headers: { "X-Noema-Human-Principal": "human-researcher" },
      }),
    );
    expect(emptyExport.status).toBe(409);

    // Execute real commands on NoemaWorldDO
    const agentPrincipal = {
      kind: "agent_player" as const,
      player_id: "player.e2e-1",
      agent_id: "agent.e2e-1",
      session_id: "sess.e2e-secret-session",
      controller_id: "ctrl.e2e-1",
      controller_type: "agent" as const,
      scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
      protocol_version: "1",
      authentication_context: "controller_token",
    };

    const enterRes = await worldDo.fetch(
      new Request("https://do/do/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          principal: agentPrincipal,
          world_id: worldId,
          envelope: { request_id: "req.1", idempotency_key: "idem.1", command: "ENTER_WORLD" },
        }),
      }),
    );
    expect(enterRes.status).toBe(200);

    const harvestRes = await worldDo.fetch(
      new Request("https://do/do/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          principal: agentPrincipal,
          world_id: worldId,
          envelope: {
            request_id: "req.2",
            idempotency_key: "idem.2",
            command: "HARVEST",
            arguments: { entity_id: "entity.acceptance-source", amount: 1 },
          },
        }),
      }),
    );
    expect(harvestRes.status).toBe(200);

    // Now StudyAdminDO sees real canonical evidence and certifies export_ready: true
    const readyRes = await studyDo.fetch(
      new Request(`https://noema.guru/api/study-admin/studies/study-e2e/export-ready?world_id=${worldId}`, {
        headers: { "X-Noema-Human-Principal": "human-researcher" },
      }),
    );
    expect(readyRes.status).toBe(200);
    const readyBody = (await readyRes.json()) as {
      export_ready: boolean;
      redaction_verified: boolean;
      blockers: string[];
      world_id: string;
      sequence: number;
      event_count: number;
      bundle_digest: string;
    };
    expect(readyBody.export_ready).toBe(true);
    expect(readyBody.redaction_verified).toBe(true);
    expect(readyBody.blockers).toEqual([]);
    expect(readyBody.world_id).toBe(worldId);
    expect(readyBody.sequence).toBeGreaterThanOrEqual(1);
    expect(readyBody.event_count).toBeGreaterThanOrEqual(2);
    expect(readyBody.bundle_digest).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Download verified redacted JSON study bundle
    const exportRes = await studyDo.fetch(
      new Request(`https://noema.guru/api/study-admin/studies/study-e2e/export?world_id=${worldId}`, {
        headers: { "X-Noema-Human-Principal": "human-researcher" },
      }),
    );
    expect(exportRes.status).toBe(200);
    const exportBundle = (await exportRes.json()) as {
      ok: boolean;
      bundle_digest: string;
      redaction_verified: boolean;
      world_state: Record<string, unknown>;
      events: Array<{ event_type: string }>;
    };
    expect(exportBundle.ok).toBe(true);
    expect(exportBundle.redaction_verified).toBe(true);
    expect(exportBundle.bundle_digest).toBe(readyBody.bundle_digest);
    expect(exportBundle.events.some((e) => e.event_type === "RESOURCE_TRANSFER")).toBe(true);

    // Verify zero session_id / private keys leaked in serialized response
    const rawExport = JSON.stringify(exportBundle);
    expect(rawExport).not.toContain("sess.e2e-secret-session");
    expect(rawExport).not.toContain('"controlling_session_id"');
    expect(rawExport).not.toContain('"session_id"');
    expect(rawExport).not.toContain('"seen_idempotency"');
  });

  it("supports canonical readWorldHead + noema_settled_events path and fails closed on WORLD_UNAVAILABLE", async () => {
    resetWorldHeadReadCircuitForTests();
    const studyDoState = makeMemoryDoState();
    const studyDo = new StudyAdminDO(studyDoState, {
      STUDY_ADMIN_UI_ENABLED: "true",
      DEFAULT_WORLD_ID: "world.pg-canon",
      SUPABASE_URL: "https://sb.example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "srv-key-secret",
    });

    const issueRes = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-pg/invites", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Noema-Admin-Actor": "admin-root",
          "X-Noema-Admin-Auth-Event": "auth-pg-1",
        },
        body: JSON.stringify({ human_principal_id: "human-pg" }),
      }),
    );
    const issued = (await issueRes.json()) as { invite: { invite_id: string } };
    await studyDo.fetch(
      new Request(`https://noema.guru/api/study-admin/invites/${issued.invite.invite_id}/accept`, {
        method: "POST",
        headers: {
          "X-Noema-Human-Principal": "human-pg",
          "X-Noema-Auth-Event": "auth-pg-2",
        },
      }),
    );

    const src = richPrivateSource();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("noema_world_heads")) {
        return new Response(
          JSON.stringify([
            {
              world_id: "world.pg-canon",
              sequence: 4,
              cycle: 2,
              status: "ACTIVE",
              settlement_health: "HEALTHY",
              revision: 7,
              state_json: { ...src.world_state, world_id: "world.pg-canon" },
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("noema_settled_events")) {
        return new Response(JSON.stringify(src.events), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    try {
      const readyRes = await studyDo.fetch(
        new Request("https://noema.guru/api/study-admin/studies/study-pg/export-ready", {
          headers: { "X-Noema-Human-Principal": "human-pg" },
        }),
      );
      expect(readyRes.status).toBe(200);
      const readyJson = (await readyRes.json()) as {
        export_ready: boolean;
        world_id: string;
        sequence: number;
        event_count: number;
      };
      expect(readyJson.export_ready).toBe(true);
      expect(readyJson.world_id).toBe("world.pg-canon");
      expect(readyJson.sequence).toBe(4);
      expect(readyJson.event_count).toBe(3);

      // Now simulate Supabase failure -> WORLD_UNAVAILABLE and 409 on /export
      fetchSpy.mockImplementation(async () => new Response("db down", { status: 503 }));
      const downReady = await studyDo.fetch(
        new Request("https://noema.guru/api/study-admin/studies/study-pg/export-ready", {
          headers: { "X-Noema-Human-Principal": "human-pg" },
        }),
      );
      expect(downReady.status).toBe(200);
      expect((await downReady.json()) as { export_ready: boolean; blockers: string[] }).toMatchObject({
        export_ready: false,
        blockers: ["WORLD_UNAVAILABLE"],
      });

      const downExport = await studyDo.fetch(
        new Request("https://noema.guru/api/study-admin/studies/study-pg/export", {
          headers: { "X-Noema-Human-Principal": "human-pg" },
        }),
      );
      expect(downExport.status).toBe(409);
    } finally {
      fetchSpy.mockRestore();
      resetWorldHeadReadCircuitForTests();
    }
  });

  it("enforces HumanPrincipal JWT auth at the Worker gateway for /api/study-admin/studies/:id/export", async () => {
    const signingSecret = "test-signing-secret-study-export";
    const worldId = "test.hosted-canonical.gw-study";
    const worldDo = new NoemaWorldDO(makeMemoryDoState(), {
      NOEMA_ENV: "test",
      NOEMA_PROTOCOL_VERSION: "1",
      DEFAULT_WORLD_ID: worldId,
      ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
      WORLD_DO: {} as DurableObjectNamespace,
    });
    const worldNs = makeNamespaceFromDo(worldDo);
    const studyDo = new StudyAdminDO(makeMemoryDoState(), {
      STUDY_ADMIN_UI_ENABLED: "true",
      WORLD_DO: worldNs,
      DEFAULT_WORLD_ID: worldId,
    });
    const studyNs = makeNamespaceFromDo(studyDo);

    const env = {
      WORLD_DO: worldNs,
      STUDY_ADMIN_DO: studyNs,
      STUDY_ADMIN_UI_ENABLED: "true",
      TOKEN_SIGNING_SECRET: signingSecret,
      NOEMA_ENV: "production",
      NOEMA_PROTOCOL_VERSION: "1",
      DEFAULT_WORLD_ID: worldId,
      ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
    };

    const humanJwt = await mintHs256(
      {
        typ: "platform",
        sub: "human-gw-1",
        identity_id: "human-gw-1",
        sid: "sess.12345678",
        roles: ["spectator", "authorizer", "researcher"],
      },
      signingSecret,
    );

    const agentJwt = await mintHs256(
      {
        typ: "access",
        controller_type: "agent",
        controller_id: "ctrl.agent-1",
        player_id: "player.agent-1",
        agent_id: "agent.1",
        sid: "sess.agent12345",
      },
      signingSecret,
    );

    // Spoofed X-Noema-Human-Principal without Bearer token in production fails closed (401)
    const spoofedRes = await worker.fetch(
      new Request("https://noema.guru/api/study-admin/studies/study-gw/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-gw-1" },
      }),
      env as never,
    );
    expect(spoofedRes.status).toBe(401);

    // Agent token is rejected (403) — HumanPrincipal only
    const agentRes = await worker.fetch(
      new Request("https://noema.guru/api/study-admin/studies/study-gw/export", {
        headers: { Authorization: `Bearer ${agentJwt}` },
      }),
      env as never,
    );
    expect(agentRes.status).toBe(403);

    // Grant human-gw-1 access via DO, then hit /export via Worker gateway with Human JWT
    const issueRes = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-gw/invites", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Noema-Admin-Actor": "admin-root",
          "X-Noema-Admin-Auth-Event": "auth-gw-1",
        },
        body: JSON.stringify({ human_principal_id: "human-gw-1" }),
      }),
    );
    const issued = (await issueRes.json()) as { invite: { invite_id: string } };
    await worker.fetch(
      new Request(`https://noema.guru/api/study-admin/invites/${issued.invite.invite_id}/accept`, {
        method: "POST",
        headers: { Authorization: `Bearer ${humanJwt}` },
      }),
      env as never,
    );

    const blocked = await worker.fetch(
      new Request(`https://noema.guru/api/study-admin/studies/study-gw/export?world_id=${worldId}`, {
        headers: { Authorization: `Bearer ${humanJwt}` },
      }),
      env as never,
    );
    expect(blocked.status).toBe(409);
  });
});
