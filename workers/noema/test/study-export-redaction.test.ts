import { describe, expect, it, vi } from "vitest";
import { mintHs256 } from "../src/jwt";
import worker, { NoemaWorldDO, StudyAdminDO } from "../src/index";
import { StudyAdminStore } from "../src/study-admin";
import { handleStudyAdminRequest } from "../src/study-admin-http";
import {
  FORBIDDEN_STUDY_KEYS,
  buildRedactedStudyBundle,
  loadStudyWorldEvidence,
  validateStudyRedaction,
  type StudyWorldSource,
} from "../src/study-export";
import {
  STUDY_EXPORT_ALLOWED_FIELDS,
  STUDY_EXPORT_FREE_TEXT_FIELDS,
  STUDY_EXPORT_ID_KEYED_FIELDS,
  isForbiddenStudyKey,
} from "../src/study-export-policy";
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

function bindStudyWorldInStore(store: StudyAdminStore, studyId: string, worldId: string): void {
  const res = store.bindStudyWorld({
    enabled: true,
    actorId: "admin-root",
    authEventId: "auth-bind",
    studyId,
    worldId,
    worldType: "STUDY",
    nowMs: 1_700_000_000_000,
  });
  if (!res.ok) throw new Error("failed to bind study world");
}

async function bindStudyWorldViaDo(
  studyDo: { fetch(req: Request): Promise<Response> },
  studyId: string,
  worldId: string,
): Promise<void> {
  const metaRes = await studyDo.fetch(
    new Request(`https://noema.guru/api/admin/worlds/${encodeURIComponent(worldId)}/metadata`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Noema-Admin-Actor": "admin-root",
        "X-Noema-Admin-Auth-Event": "auth-meta-world",
      },
      body: JSON.stringify({ world_type: "STUDY" }),
    }),
  );
  if (metaRes.status !== 201 && metaRes.status !== 200) {
    throw new Error(`failed to register study world metadata: ${metaRes.status}`);
  }
  const res = await studyDo.fetch(
    new Request(`https://noema.guru/api/admin/studies/${studyId}/world`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Noema-Admin-Actor": "admin-root",
        "X-Noema-Admin-Auth-Event": "auth-bind-world",
      },
      body: JSON.stringify({ world_id: worldId }),
    }),
  );
  if (res.status !== 201 && res.status !== 200) throw new Error(`failed to bind study world: ${res.status}`);
}

function richPrivateSource(worldId = "study.test-alpha"): StudyWorldSource {
  return {
    world_id: worldId,
    sequence: 4,
    cycle: 2,
    meta: {
      status: "ACTIVE",
      genesis_id: "genesis.abc",
      world_seed: "secret-seed-do-not-leak",
      story_seed_ids: ["HIDDEN_SEED"],
    },
    world_state: {
      world_id: worldId,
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
    bindStudyWorldInStore(store, "study-alpha", "study.test-alpha");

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

    // Case 2: Raw email inside a public board notice is scrubbed at the value level (#1027),
    // while an unredacted envelope violation (e.g. raw email in study_id) still fails closed with REDACTION_VIOLATION.
    const boardEmailSource = richPrivateSource();
    boardEmailSource.events.push({
      event_id: "evt.000004",
      event_type: "MESSAGE",
      sequence: 4,
      cycle: 2,
      payload: {
        surface: "BOARD",
        text: "Contact operator@secret-org.org directly!",
      },
    });
    const boardEmailProvider = async () => ({ ok: true as const, source: boardEmailSource });

    const scrubbedReady = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-alpha/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", worldEvidenceProvider: boardEmailProvider },
    );
    expect(scrubbedReady!.status).toBe(200);
    const scrubbedReadyBody = (await scrubbedReady!.json()) as { export_ready: boolean; blockers: string[] };
    expect(scrubbedReadyBody.export_ready).toBe(true);
    expect(scrubbedReadyBody.blockers).toEqual([]);

    const scrubbedExport = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-alpha/export", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", worldEvidenceProvider: boardEmailProvider },
    );
    expect(scrubbedExport!.status).toBe(200);
    const scrubbedBundle = (await scrubbedExport!.json()) as {
      events: Array<{ payload?: { text?: string } }>;
      redaction_summary: { redacted_value_count: number };
    };
    expect(scrubbedBundle.events[3].payload?.text).toBe("Contact [REDACTED] directly!");
    expect(scrubbedBundle.redaction_summary.redacted_value_count).toBe(1);
    expect(JSON.stringify(scrubbedBundle)).not.toContain("operator@secret-org.org");

    // Envelope-level raw email (not free-text scrubbed) must still fail closed with REDACTION_VIOLATION
    const leakyStudyId = "study-operator@secret-org.org";
    grantStudyAdmin(store, leakyStudyId, "human-alice");
    bindStudyWorldInStore(store, leakyStudyId, "study.test-leaky");
    const leakProvider = async () => ({ ok: true as const, source: richPrivateSource("study.test-leaky") });

    const leakReady = await handleStudyAdminRequest(
      new Request(`https://noema.guru/api/study-admin/studies/${encodeURIComponent(leakyStudyId)}/export-ready`, {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", worldEvidenceProvider: leakProvider },
    );
    expect(leakReady!.status).toBe(200);
    const leakBody = (await leakReady!.json()) as { export_ready: boolean; blockers: string[] };
    expect(leakBody.export_ready).toBe(false);
    expect(leakBody.blockers).toEqual(["REDACTION_VIOLATION"]);

    const leakExport = await handleStudyAdminRequest(
      new Request(`https://noema.guru/api/study-admin/studies/${encodeURIComponent(leakyStudyId)}/export`, {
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

    await bindStudyWorldViaDo(studyDo, "study-e2e", worldId);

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

    await bindStudyWorldViaDo(studyDo, "study-pg", "study.pg-canon");

    const src = richPrivateSource("study.pg-canon");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("noema_world_heads")) {
        return new Response(
          JSON.stringify([
            {
              world_id: "study.pg-canon",
              sequence: 4,
              cycle: 2,
              status: "ACTIVE",
              settlement_health: "HEALTHY",
              revision: 7,
              state_json: { ...src.world_state, world_id: "study.pg-canon" },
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
      expect(readyJson.world_id).toBe("study.pg-canon");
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
    });
    const studyNs = makeNamespaceFromDo(studyDo);

    const env = {
      WORLD_DO: worldNs,
      STUDY_ADMIN_DO: studyNs,
      STUDY_ADMIN_UI_ENABLED: "true",
      CF_ACCESS_TEAM_DOMAIN: "noema.cloudflareaccess.com",
      CF_ACCESS_AUD: "aud-study-export-test",
      ADMIN_ALLOWLIST_EMAILS: "admin@noema.test",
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

    await bindStudyWorldViaDo(studyDo, "study-gw", worldId);

    const blocked = await worker.fetch(
      new Request(`https://noema.guru/api/study-admin/studies/study-gw/export?world_id=${worldId}`, {
        headers: { Authorization: `Bearer ${humanJwt}` },
      }),
      env as never,
    );
    expect(blocked.status).toBe(409);
  });
});

describe("STUDY export allowlist redaction (#1021 F1)", () => {
  it("drops unknown keys everywhere (world_state, nested, events, payload, meta), counts them, and reports sorted unique key names", async () => {
    const src = richPrivateSource();
    const world = src.world_state as Record<string, unknown>;
    world.zz_unreviewed_top = "UNREVIEWED_TOP_VALUE";
    (world.players as Record<string, Record<string, unknown>>)["player.alpha"].zz_unreviewed_nested = "UNREVIEWED_NESTED";
    (src.meta as Record<string, unknown>).zz_unreviewed_meta = "UNREVIEWED_META";
    (src.events[0].payload as Record<string, unknown>).zz_unreviewed_payload = "UNREVIEWED_PAYLOAD";
    src.events[1].zz_unreviewed_event = "UNREVIEWED_EVENT";
    // Duplicate unknown key name should be deduplicated in dropped_unknown_keys
    (src.events[2].payload as Record<string, unknown>).zz_unreviewed_payload = "UNREVIEWED_PAYLOAD_DUP";

    const bundle = await buildRedactedStudyBundle("study-alpha", src);
    const raw = JSON.stringify(bundle);
    for (const v of [
      "UNREVIEWED_TOP_VALUE",
      "UNREVIEWED_NESTED",
      "UNREVIEWED_META",
      "UNREVIEWED_PAYLOAD",
      "UNREVIEWED_PAYLOAD_DUP",
      "UNREVIEWED_EVENT",
    ]) {
      expect(raw).not.toContain(v);
    }
    const payloadTree = JSON.stringify({
      meta: bundle.meta,
      world_state: bundle.world_state,
      events: bundle.events,
    });
    expect(payloadTree).not.toContain("zz_unreviewed");
    expect(bundle.redaction_summary.dropped_unknown_key_count).toBeGreaterThanOrEqual(6);
    expect(bundle.redaction_summary.dropped_unknown_keys).toEqual([
      "zz_unreviewed_event",
      "zz_unreviewed_meta",
      "zz_unreviewed_nested",
      "zz_unreviewed_payload",
      "zz_unreviewed_top",
    ]);
    // Unknown key names are kept separate from forbidden stripped_keys.
    expect(bundle.redaction_summary.stripped_keys.join(",")).not.toContain("zz_unreviewed");
    expect(validateStudyRedaction(bundle).ok).toBe(true);
    // Allowlisted public data is preserved.
    expect(raw).toContain("Relay repaired at Anchor.");
    expect(raw).toContain("room.anchor");
    expect(raw).toContain("player.alpha");
  });

  it("caps dropped_unknown_keys at 100 and never echoes forbidden aliases or PII-bearing keys", async () => {
    const src = richPrivateSource();
    const world = src.world_state as Record<string, unknown>;
    for (let i = 0; i < 125; i += 1) {
      world[`zz_drift_${String(i).padStart(3, "0")}`] = `VAL_${i}`;
    }
    world["alice@private-domain.org"] = "SHOULD_NOT_ECHO_KEY_OR_VAL";
    world["bearerToken"] = "SHOULD_NOT_ECHO_FORBIDDEN_ALIAS";

    const bundle = await buildRedactedStudyBundle("study-alpha", src);
    expect(bundle.redaction_summary.dropped_unknown_keys).toHaveLength(100);
    expect(bundle.redaction_summary.dropped_unknown_keys[0]).toBe("zz_drift_000");
    expect(bundle.redaction_summary.dropped_unknown_keys[99]).toBe("zz_drift_099");
    expect(bundle.redaction_summary.dropped_unknown_key_count).toBeGreaterThanOrEqual(126);
    const raw = JSON.stringify(bundle);
    expect(raw).not.toContain("alice@private-domain.org");
    expect(raw).not.toContain("bearerToken");
    expect(raw).not.toContain("SHOULD_NOT_ECHO");
    expect(validateStudyRedaction(bundle).ok).toBe(true);
  });

  it("scrubs PII and credentials inside allowlisted free-text fields (text, reason, description) and rejects unredacted leaks (#1027)", async () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzIn0.signaturevalue123";
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtestkeydata\n-----END RSA PRIVATE KEY-----";
    const src = richPrivateSource();
    ((src.world_state.rooms as Record<string, Record<string, unknown>>)["room.anchor"]).description =
      `Anchor hall maintained by ops@corp-secret.io using nma_livekey12345 and ${pem}`;
    src.events.push(
      {
        event_id: "evt.000004",
        event_type: "MESSAGE",
        sequence: 4,
        cycle: 2,
        world_id: "world.study-test",
        player_id: "player.alpha",
        payload: {
          surface: "BOARD",
          text: `Use Authorization: Bearer tok_supersecret99, sk-live-987654321, ghp_abcdefghij1234, sbp_1234567890ab, or ${jwt}. Allowed: doc@example.com`,
        },
      },
      {
        event_id: "evt.000005",
        event_type: "GOVERNANCE_DECISION",
        sequence: 5,
        cycle: 2,
        world_id: "world.study-test",
        player_id: "player.alpha",
        payload: {
          reason: "Escalated with api_key=sk-proj-secret77 and password=\"hunter2\" by lead@private-org.net",
        },
      },
    );

    const bundle = await buildRedactedStudyBundle("study-alpha", src);
    expect(validateStudyRedaction(bundle).ok).toBe(true);
    expect(bundle.redaction_summary.redacted_value_count).toBeGreaterThanOrEqual(11);

    const serialized = JSON.stringify({
      meta: bundle.meta,
      world_state: bundle.world_state,
      events: bundle.events,
    });
    for (const secret of [
      "ops@corp-secret.io",
      "nma_livekey12345",
      "BEGIN RSA PRIVATE KEY",
      "MIIEowIBAAKCAQEAtestkeydata",
      "tok_supersecret99",
      "sk-live-987654321",
      "ghp_abcdefghij1234",
      "sbp_1234567890ab",
      jwt,
      "sk-proj-secret77",
      "hunter2",
      "lead@private-org.net",
    ]) {
      expect(serialized).not.toContain(secret);
    }
    // Allowed non-PII domain and surrounding public text stay intact
    expect(serialized).toContain("doc@example.com");
    expect(serialized).toContain("[REDACTED]");

    // Independent verifier must reject every injected pattern if assembly is bypassed
    const clean = await buildRedactedStudyBundle("study-alpha", richPrivateSource());
    const leakSamples: Array<{ field: "text" | "reason" | "description"; value: string; rule: string }> = [
      { field: "text", value: "email me at leak@private-org.io", rule: "raw_email" },
      { field: "text", value: "Bearer supersecret_bearer_token", rule: "session_or_callback_token" },
      { field: "text", value: "key nma_abcdef123456", rule: "session_or_callback_token" },
      { field: "reason", value: "token sk-live-abcdef123456", rule: "session_or_callback_token" },
      { field: "reason", value: "pat ghp_1234567890abcdef", rule: "session_or_callback_token" },
      { field: "reason", value: "supa sbp_1234567890abcdef", rule: "session_or_callback_token" },
      { field: "description", value: jwt, rule: "session_or_callback_token" },
      { field: "description", value: pem, rule: "session_or_callback_token" },
      { field: "description", value: "secret=topsecretvalue123", rule: "session_or_callback_token" },
    ];
    for (const sample of leakSamples) {
      const mutated = structuredClone(clean) as any;
      if (sample.field === "description") {
        mutated.world_state.rooms["room.anchor"].description = sample.value;
      } else {
        mutated.events[2].payload[sample.field] = sample.value;
      }
      const res = validateStudyRedaction(mutated);
      expect(res.ok, `expected rejection for ${sample.field}: ${sample.value}`).toBe(false);
      expect(res.violations.some((v) => v.rule === sample.rule)).toBe(true);
    }
  });

  it("drops private-cognition and credential aliases (prompt, plan, thought, inner_monologue, token, ...)", async () => {
    const aliases = [
      "prompt",
      "plan",
      "thought",
      "thoughts",
      "inner_monologue",
      "innerMonologue",
      "Inner-Monologue",
      "token",
      "id_token",
      "bearerToken",
      "sessionToken",
      "reasoning",
      "system_prompt",
      "chain_of_thought",
      "scratchpad",
      "reflection",
    ];
    const src = richPrivateSource();
    const player = (src.world_state.players as Record<string, Record<string, unknown>>)["player.alpha"];
    const payload = src.events[2].payload as Record<string, unknown>;
    for (const [i, alias] of aliases.entries()) {
      player[alias] = `ALIAS_PLAYER_${i}`;
      payload[alias] = `ALIAS_PAYLOAD_${i}`;
      (src.meta as Record<string, unknown>)[alias] = `ALIAS_META_${i}`;
    }
    const bundle = await buildRedactedStudyBundle("study-alpha", src);
    const raw = JSON.stringify(bundle);
    expect(raw).not.toContain("ALIAS_");
    for (const alias of aliases) {
      expect(isForbiddenStudyKey(alias)).toBe(true);
    }
    expect(validateStudyRedaction(bundle).ok).toBe(true);
  });

  it("independent verifier rejects unknown keys and aliases even if assembly were bypassed", async () => {
    const clean = await buildRedactedStudyBundle("study-alpha", richPrivateSource());
    expect(validateStudyRedaction(clean).ok).toBe(true);

    for (const [mutate, rule] of [
      [(b: any) => (b.world_state.zz_unreviewed = "x"), "unknown_key"],
      [(b: any) => (b.events[0].payload.zz_unreviewed = "x"), "unknown_key"],
      [(b: any) => (b.meta = { ...(b.meta || {}), zz_unreviewed: "x" }), "unknown_key"],
      [(b: any) => (b.events[0].payload.inner_monologue = "x"), "forbidden_key"],
      [(b: any) => (b.world_state.players["player.alpha"].plan = "x"), "forbidden_key"],
      [(b: any) => (b.events[1].payload.token = "x"), "forbidden_key"],
      [(b: any) => (b.events[1].payload.thought = "x"), "forbidden_key"],
      [(b: any) => (b.events[1].payload.prompt = "x"), "forbidden_key"],
    ] as const) {
      const bad = structuredClone(clean) as any;
      mutate(bad);
      const res = validateStudyRedaction(bad);
      expect(res.ok).toBe(false);
      expect(res.violations.some((v) => v.rule === rule)).toBe(true);
    }
  });

  it("keeps entity ids in id-keyed containers but drops and flags unsafe ids without echoing them", async () => {
    const src = richPrivateSource();
    const rooms = src.world_state.rooms as Record<string, unknown>;
    rooms["room.leaky@private-domain.org"] = { room_id: "room.leaky", name: "Leaky", description: "d", exits: [], entities: [] };
    const players = src.world_state.players as Record<string, unknown>;
    players["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.abcdefghijk"] = { player_id: "player.jwtid" };
    const bundle = await buildRedactedStudyBundle("study-alpha", src);
    const raw = JSON.stringify(bundle);
    expect(raw).toContain("room.anchor");
    expect(raw).not.toContain("room.leaky@private-domain.org");
    expect(raw).not.toContain("eyJhbGci");
    expect(validateStudyRedaction(bundle).ok).toBe(true);

    const bad = structuredClone(bundle) as any;
    bad.world_state.rooms["room.leaky@private-domain.org"] = { room_id: "x" };
    const res = validateStudyRedaction(bad);
    expect(res.ok).toBe(false);
    expect(JSON.stringify(res.violations)).not.toContain("private-domain.org");
  });

  it("policy invariants: allowlist and forbidden sets are disjoint; id-keyed and free-text fields are allowlisted", () => {
    for (const field of STUDY_EXPORT_ALLOWED_FIELDS) {
      expect(isForbiddenStudyKey(field), `allowlisted field ${field} must not be forbidden`).toBe(false);
    }
    for (const field of STUDY_EXPORT_ID_KEYED_FIELDS) {
      expect(STUDY_EXPORT_ALLOWED_FIELDS.has(field), `id-keyed ${field} must be allowlisted`).toBe(true);
    }
    expect(Array.from(STUDY_EXPORT_FREE_TEXT_FIELDS).sort()).toEqual(["description", "reason", "text"]);
    for (const field of STUDY_EXPORT_FREE_TEXT_FIELDS) {
      expect(STUDY_EXPORT_ALLOWED_FIELDS.has(field), `free-text ${field} must be allowlisted`).toBe(true);
      expect(isForbiddenStudyKey(field), `free-text ${field} must not be forbidden`).toBe(false);
    }
    for (const forbidden of ["identity_id", "jti", "session_id", "idempotency_key", "last_seen_ms", "seen_idempotency"]) {
      expect(STUDY_EXPORT_ALLOWED_FIELDS.has(forbidden)).toBe(false);
    }
  });
});

describe("STUDY export world scope (#1021 F2)", () => {
  const T = 1_700_000_000_000;
  const adminHeaders = {
    "Content-Type": "application/json",
    "X-Noema-Admin-Actor": "admin-root",
    "X-Noema-Admin-Auth-Event": "auth-w",
  };
  const human = { "X-Noema-Human-Principal": "human-alice" };

  function evidenceFor(worldId: string): StudyWorldSource {
    const src = richPrivateSource();
    src.world_id = worldId;
    (src.world_state as Record<string, unknown>).world_id = worldId;
    for (const ev of src.events) ev.world_id = worldId;
    return src;
  }

  it("rejects export and export-ready with 409 WORLD_NOT_BOUND when the study has no bound world (no default fallback)", async () => {
    const store = new StudyAdminStore();
    grantStudyAdmin(store, "study-w", "human-alice");
    const provider = vi.fn(async () => ({ ok: true as const, source: evidenceFor("world-01") }));
    for (const suffix of ["export-ready", "export", "export?world_id=world-01"]) {
      const res = await handleStudyAdminRequest(
        new Request(`https://noema.guru/api/study-admin/studies/study-w/${suffix}`, { headers: human }),
        { store, envFlag: "true", worldEvidenceProvider: provider },
      );
      expect(res!.status).toBe(409);
      expect(((await res!.json()) as { code: string }).code).toBe("WORLD_NOT_BOUND");
    }
    expect(provider).not.toHaveBeenCalled();
  });

  it("rejects a world_id that differs from the bound world with 403 and never loads evidence", async () => {
    const store = new StudyAdminStore();
    grantStudyAdmin(store, "study-w", "human-alice");
    bindStudyWorldInStore(store, "study-w", "study.bound");
    const provider = vi.fn(async (_study: string, world: string) => ({ ok: true as const, source: evidenceFor(world) }));
    for (const route of ["export-ready", "export"]) {
      for (const q of ["?world_id=study.other", "?world_id=world-01", "?world_id="]) {
        const res = await handleStudyAdminRequest(
          new Request(`https://noema.guru/api/study-admin/studies/study-w/${route}${q}`, { headers: human }),
          { store, envFlag: "true", worldEvidenceProvider: provider },
        );
        expect(res!.status).toBe(403);
        const body = (await res!.json()) as { code: string };
        expect(body.code).toBe("WORLD_MISMATCH");
        expect(JSON.stringify(body)).not.toContain("study.bound");
      }
    }
    expect(provider).not.toHaveBeenCalled();
  });

  it("serves the bound world when world_id is omitted or equal, and always loads the bound world", async () => {
    const store = new StudyAdminStore();
    grantStudyAdmin(store, "study-w", "human-alice");
    bindStudyWorldInStore(store, "study-w", "study.bound");
    const provider = vi.fn(async (_study: string, world: string) => ({ ok: true as const, source: evidenceFor(world) }));
    for (const q of ["", "?world_id=study.bound", "?world_id=%20study.bound%20"]) {
      const res = await handleStudyAdminRequest(
        new Request(`https://noema.guru/api/study-admin/studies/study-w/export${q}`, { headers: human }),
        { store, envFlag: "true", worldEvidenceProvider: provider },
      );
      expect(res!.status).toBe(200);
      expect(((await res!.json()) as { world_id: string }).world_id).toBe("study.bound");
    }
    expect(provider.mock.calls.every((c) => c[1] === "study.bound")).toBe(true);
  });

  it("fails closed with WORLD_MISMATCH when a source returns a different world than the bound one", async () => {
    const store = new StudyAdminStore();
    grantStudyAdmin(store, "study-w", "human-alice");
    bindStudyWorldInStore(store, "study-w", "study.bound");
    const wrongWorld = async () => ({ ok: true as const, source: evidenceFor("world.live-other") });
    const ready = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-w/export-ready", { headers: human }),
      { store, envFlag: "true", worldEvidenceProvider: wrongWorld },
    );
    expect(((await ready!.json()) as { export_ready: boolean; blockers: string[] })).toMatchObject({
      export_ready: false,
      blockers: ["WORLD_MISMATCH"],
    });
    const exp = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-w/export", { headers: human }),
      { store, envFlag: "true", worldEvidenceProvider: wrongWorld },
    );
    expect(exp!.status).toBe(409);
    expect(JSON.stringify(await exp!.json())).not.toContain("world.live-other");
  });

  it("loader never defaults to DEFAULT_WORLD_ID or world-01 and never touches WORLD_DO without a bound world", async () => {
    const get = vi.fn();
    const ns = { idFromName: vi.fn(), get } as unknown as DurableObjectNamespace;
    for (const bound of [undefined, "", "   "]) {
      const res = await loadStudyWorldEvidence({ WORLD_DO: ns } as never, bound);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.blockers).toEqual(["WORLD_NOT_BOUND"]);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("bind route: requires fresh admin auth, validates ids, is idempotent, refuses rebinding, audits, and persists", async () => {
    const store = new StudyAdminStore();
    for (const wid of ["study.one", "study.two"]) {
      store.registerWorldMetadata({
        enabled: true,
        actorId: "admin-root",
        authEventId: `auth-meta-${wid}`,
        worldId: wid,
        worldType: "STUDY",
        nowMs: T,
      });
    }
    const ctx = { store, envFlag: "true", nowMs: () => T };
    const bind = (body: unknown, headers: Record<string, string> = adminHeaders) =>
      handleStudyAdminRequest(
        new Request("https://noema.guru/api/admin/studies/study-b/world", {
          method: "POST",
          headers: { Origin: "https://noema.guru", ...headers },
          body: JSON.stringify(body),
        }),
        ctx,
      );

    expect((await bind({ world_id: "study.one" }, { "Content-Type": "application/json" }))!.status).toBe(401);
    for (const bad of ["", "has space", "../x", "a".repeat(200), 5]) {
      expect((await bind({ world_id: bad }))!.status).toBe(400);
    }
    expect(store.getStudyWorld("study-b")).toBeUndefined();

    const first = await bind({ world_id: "study.one" });
    expect(first!.status).toBe(201);
    const again = await bind({ world_id: "study.one" });
    expect(again!.status).toBe(200);
    expect(((await again!.json()) as { code: string }).code).toBe("ALREADY_BOUND");
    const conflict = await bind({ world_id: "study.two" });
    expect(conflict!.status).toBe(409);
    expect(store.getStudyWorld("study-b")).toBe("study.one");
    expect(store.getAuditLog().filter((e) => e.event_type === "study_world_bound")).toHaveLength(1);

    const restored = new StudyAdminStore();
    restored.hydrate(JSON.parse(JSON.stringify(store.serialize())));
    expect(restored.getStudyWorld("study-b")).toBe("study.one");

    const disabled = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/admin/studies/study-b/world", {
        method: "POST",
        headers: { Origin: "https://noema.guru", ...adminHeaders },
        body: JSON.stringify({ world_id: "study.one" }),
      }),
      { store, envFlag: undefined },
    );
    expect(disabled!.status).toBe(404);
  });

  it("WORLD_DO /study-export-source requires the world header, never serves or seeds another world", async () => {
    const worldId = "test.world-guard.study";
    const doState = makeMemoryDoState();
    const worldDo = new NoemaWorldDO(doState, {
      NOEMA_ENV: "test",
      NOEMA_PROTOCOL_VERSION: "1",
      DEFAULT_WORLD_ID: worldId,
      ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
      WORLD_DO: {} as DurableObjectNamespace,
    });
    const call = (headers: Record<string, string>) =>
      worldDo.fetch(new Request("https://do/study-export-source", { headers }));

    // No world header: refused.
    expect((await call({})).status).toBe(403);
    // Nothing persisted yet: empty evidence for the named world, and no world is seeded or saved.
    const empty = await call({ "x-noema-world-id": worldId });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ ok: true, world_id: worldId, sequence: 0, events: [] });
    expect(await doState.storage.get("world")).toBeUndefined();

    // Persist the world, then a request naming a different world is refused.
    await worldDo.fetch(new Request("https://do/health", { headers: { "x-noema-world-id": worldId } }));
    const wrong = await call({ "x-noema-world-id": "world.some-other" });
    expect(wrong.status).toBe(403);
    expect(JSON.stringify(await wrong.json())).not.toContain("world_state");
  });

  it("M6: allows safe in-world player.*/org.* owner_id & new M5 fields while failing closed on unsafe owner_id", async () => {
    const source: StudyWorldSource = {
      world_id: "study.m6.owner-policy",
      sequence: 12,
      cycle: 4,
      world_state: {
        world_id: "study.m6.owner-policy",
        world_name: "M6 Policy World",
        cycle: 4,
        sequence: 12,
        entry_room_id: "room.hub",
        rooms: {
          "room.hub": {
            room_id: "room.hub",
            name: "Hub",
            description: "Hub with built workshop",
            exits: [],
            entities: [
              {
                entity_id: "entity.workshop-1",
                label: "workshop",
                entity_type: "INFRASTRUCTURE",
                infra_type: "workshop",
                owner_id: "org.reach",
                creator_id: "player.alice",
                condition: 100,
                last_work_cycle: 4,
              },
            ],
          },
        },
        items: {
          "item.stabilizer-1": {
            item_id: "item.stabilizer-1",
            archetype: "stabilizer_kit",
            label: "Stabilizer Kit",
            category: "CONSUMABLE",
            owner_id: "player.alice",
            creator_id: "player.alice",
            forged_cycle: 3,
            condition: 100,
            max_condition: 100,
            bulk: 1,
            equipped_bulk: 1,
          },
        },
        agreements: {
          "agr.1": {
            agreement_id: "agr.1",
            agreement_type: "RESOURCE_COMMITMENT",
            status: "ACTIVE",
            party_ids: ["player.alice", "player.bob"],
            breach_id: "breach.none",
            influence_delta: 2,
            influence_applied: true,
            influence_delta_by_party: { "player.alice": 1, "player.bob": 1 },
            commitment_progress: { "clause.0": { amount: 2 } },
            terms: {
              machine: {
                release_commitments: [{ from_id: "player.alice", to_id: "player.bob", resource: "energy", amount: 1 }],
              },
            },
          },
        },
        players: {
          "player.alice": {
            player_id: "player.alice",
            handle: "alice",
            room_id: "room.hub",
            entered: true,
            flags: ["active"],
            counterparties: ["player.bob"],
            latent_progress: 3,
            danger_memory: {
              at: { "room.hub": 2 },
              severity: { "room.hub": 1 },
            },
            operator_owner_id: "player.alice",
            raw_owner_id: "player.alice",
            supabase_owner_id: "player.alice",
          },
        },
      },
      events: [
        {
          event_id: "ev.1",
          event_type: "ENTITY_CREATE",
          sequence: 12,
          cycle: 4,
          player_id: "player.alice",
          payload: {
            entity_id: "entity.workshop-1",
            owner_id: "player.alice",
          },
        },
      ],
    };

    const bundle = await buildRedactedStudyBundle("study.m6.owner-policy", source);
    expect(bundle.redaction_summary.dropped_unknown_keys).toEqual([]);
    const validation = validateStudyRedaction(bundle);
    expect(validation.violations).toEqual([]);
    expect(validation.ok).toBe(true);

    // Safe in-world owner_id preserved; forbidden operator/raw/supabase owner_id stripped
    const ws = bundle.world_state as Record<string, unknown>;
    const hub = (ws.rooms as Record<string, { entities: Array<Record<string, unknown>> }>)["room.hub"];
    expect(hub.entities[0].owner_id).toBe("org.reach");
    expect((ws.items as Record<string, Record<string, unknown>>)["item.stabilizer-1"].owner_id).toBe("player.alice");
    const alice = (ws.players as Record<string, Record<string, unknown>>)["player.alice"];
    expect(alice.operator_owner_id).toBeUndefined();
    expect(alice.raw_owner_id).toBeUndefined();
    expect(alice.supabase_owner_id).toBeUndefined();

    // Unsafe owner_id values (email / raw UUID / token-like) MUST fail closed in validateStudyRedaction!
    for (const badOwner of [
      "user@example.com",
      "123e4567-e89b-12d3-a456-426614174000",
      "player.123e4567-e89b-12d3-a456-426614174000",
      "usr_raw_owner_999",
      "org.nma_secret123456",
    ]) {
      const poisoned = structuredClone(bundle);
      const pHub = (poisoned.world_state.rooms as Record<string, { entities: Array<Record<string, unknown>> }>)["room.hub"];
      pHub.entities[0].owner_id = badOwner;
      const check = validateStudyRedaction(poisoned);
      expect(check.ok, `unsafe owner_id "${badOwner}" must fail closed`).toBe(false);
    }
  });
});
