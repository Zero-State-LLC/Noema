import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { StudyAdminStore } from "./study-admin";
import { StudyAdminDO, type StudyAdminDOState } from "./study-admin-do";
import { handleStudyAdminRequest } from "./study-admin-http";

describe("Study Admin hardening (Wave 3: expiry sweep, rate limit, study-scoped export)", () => {
  it("sweeps expired pending invites cleanly", () => {
    const store = new StudyAdminStore();
    const t0 = 1_700_000_000_000;
    const issued = store.issueInvite({
      enabled: true,
      actorId: "admin-1",
      authEventId: "evt-1",
      studyId: "study-1",
      humanPrincipalId: "human-1",
      ttlDays: 1,
      nowMs: t0,
    });
    expect(issued.ok).toBe(true);
    expect(store.sweepExpiredInvites(t0 + 1000)).toBe(0);
    expect(store.sweepExpiredInvites(t0 + 2 * 24 * 60 * 60 * 1000)).toBe(1);
  });

  it("rate-limits invite accept attempts with 429 RATE_LIMITED after 10 attempts", async () => {
    const store = new StudyAdminStore();
    const attempts = new Map<string, number>();
    let lastStatus = 0;
    for (let i = 0; i < 11; i += 1) {
      const res = await handleStudyAdminRequest(
        new Request("https://noema.guru/api/study-admin/invites/inv_missing/accept", {
          method: "POST",
          headers: {
            "X-Noema-Human-Principal": "human-1",
            "X-Noema-Auth-Event": `auth-${i}`,
          },
        }),
        { store, envFlag: "true", acceptAttempts: attempts },
      );
      lastStatus = res!.status;
    }
    expect(lastStatus).toBe(429);
  });

  it("gates /api/study-admin/studies/:studyId/export-ready strictly by active StudyAdmin grant", async () => {
    const store = new StudyAdminStore();
    const t0 = 1_700_000_000_000;

    // Denied before grant
    const before = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-1/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", nowMs: () => t0 },
    );
    expect(before!.status).toBe(403);

    // Issue + accept invite for study-1
    const issued = store.issueInvite({
      enabled: true,
      actorId: "admin-1",
      authEventId: "evt-1",
      studyId: "study-1",
      humanPrincipalId: "human-alice",
      nowMs: t0,
    });
    expect(issued.ok).toBe(true);
    if (issued.ok && issued.invite) {
      store.acceptInvite({
        enabled: true,
        inviteId: issued.invite.invite_id,
        humanPrincipalId: "human-alice",
        authEventId: "evt-2",
        nowMs: t0 + 1000,
      });
    }

    store.bindStudyWorld({
      enabled: true,
      actorId: "admin-root",
      authEventId: "evt-bind",
      studyId: "study-1",
      worldId: "study.world-1",
      nowMs: t0 + 500,
    });

    // Allowed for study-1, still denied for study-2; fails closed without canonical world evidence
    const noEvidenceReady = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-1/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", nowMs: () => t0 + 2000 },
    );
    expect(noEvidenceReady!.status).toBe(200);
    const noEvBody = (await noEvidenceReady!.json()) as {
      export_ready: boolean;
      redaction_verified: boolean;
      blockers: string[];
    };
    expect(noEvBody.export_ready).toBe(false);
    expect(noEvBody.redaction_verified).toBe(false);
    expect(noEvBody.blockers).toContain("NO_CANONICAL_EVIDENCE");

    const blockedExport = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-1/export", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", nowMs: () => t0 + 2000 },
    );
    expect(blockedExport!.status).toBe(409);

    // Succeeds when real canonical world evidence is supplied and passes redaction
    const okRes = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-1/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      {
        store,
        envFlag: "true",
        nowMs: () => t0 + 2000,
        worldEvidenceProvider: async () => ({
          ok: true,
          source: {
            world_id: "study.world-1",
            sequence: 2,
            cycle: 1,
            world_state: {
              world_id: "study.world-1",
              cycle: 1,
              sequence: 2,
              entry_room_id: "room.hub",
              rooms: { "room.hub": { room_id: "room.hub", name: "Hub", description: "Hub", exits: [], entities: [] } },
              players: {},
              trades: {},
              messages: [],
              organizations: {},
              seen_idempotency: {},
              unsettled: [],
            },
            events: [
              { event_id: "evt.000001", event_type: "AGENT_ENTERED_WORLD", sequence: 1, cycle: 1, payload: { player_id: "player.a" } },
            ],
          },
        }),
      },
    );
    expect(okRes!.status).toBe(200);
    const okBody = (await okRes!.json()) as {
      export_ready: boolean;
      redaction_verified: boolean;
      bundle_digest: string;
    };
    expect(okBody.export_ready).toBe(true);
    expect(okBody.redaction_verified).toBe(true);
    expect(okBody.bundle_digest).toMatch(/^sha256:[0-9a-f]{64}$/);

    const otherStudy = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/study-admin/studies/study-2/export-ready", {
        headers: { "X-Noema-Human-Principal": "human-alice" },
      }),
      { store, envFlag: "true", nowMs: () => t0 + 2000 },
    );
    expect(otherStudy!.status).toBe(403);
  });

  it("supports audit pagination and CSV export on GET /api/admin/studies/:studyId/audit", async () => {
    const store = new StudyAdminStore();
    const t0 = 1_700_000_000_000;
    store.issueInvite({
      enabled: true,
      actorId: "admin-1",
      authEventId: "evt-1",
      studyId: "study-1",
      humanPrincipalId: "human-1",
      nowMs: t0,
    });
    store.issueInvite({
      enabled: true,
      actorId: "admin-1",
      authEventId: "evt-2",
      studyId: "study-1",
      humanPrincipalId: "human-2",
      nowMs: t0 + 1000,
    });

    const page = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/admin/studies/study-1/audit?limit=1&offset=1", {
        headers: { "X-Noema-Admin-Auth-Event": "evt-3" },
      }),
      { store, envFlag: "true", nowMs: () => t0 + 2000 },
    );
    expect(page!.status).toBe(200);
    const body = (await page!.json()) as { total: number; events: unknown[] };
    expect(body.total).toBe(2);
    expect(body.events.length).toBe(1);

    const csvRes = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/admin/studies/study-1/audit?format=csv", {
        headers: { "X-Noema-Admin-Auth-Event": "evt-4" },
      }),
      { store, envFlag: "true", nowMs: () => t0 + 2000 },
    );
    expect(csvRes!.status).toBe(200);
    expect(csvRes!.headers.get("Content-Type")).toContain("text/csv");
    const csvText = await csvRes!.text();
    expect(csvText).toContain("event_id,event_type,actor_id");
    expect(csvText).toContain("invite_issued");
  });

  it("accepts application/x-www-form-urlencoded POST bodies on invite issue", async () => {
    const store = new StudyAdminStore();
    const res = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/admin/studies/study-form/invites", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://noema.guru",
          "X-Noema-Admin-Actor": "admin-1",
          "X-Noema-Admin-Auth-Event": "evt-form-1",
        },
        body: "human_principal_id=human-form-alice&ttl_days=7",
      }),
      { store, envFlag: "true", nowMs: () => 1_700_000_000_000 },
    );
    expect(res!.status).toBe(201);
    const body = (await res!.json()) as { ok: boolean; invite: { human_principal_id: string } };
    expect(body.ok).toBe(true);
    expect(body.invite.human_principal_id).toBe("human-form-alice");
  });

  it("persists acceptAttempts across serialize/hydrate for durable rate limiting", () => {
    const store1 = new StudyAdminStore();
    store1.acceptAttempts.set("inv_1", 5);
    const snap = store1.serialize();

    const store2 = new StudyAdminStore();
    store2.hydrate(snap);
    expect(store2.acceptAttempts.get("inv_1")).toBe(5);
  });
});

describe("StudyAdminDO study-to-world bind hardening (#1028)", () => {
  const t0 = 1_700_000_000_000;
  const adminHeaders = {
    "Content-Type": "application/json",
    Origin: "https://noema.guru",
    "X-Noema-Admin-Actor": "admin-root",
    "X-Noema-Admin-Auth-Event": "auth-world-1",
  };

  function makeMemoryStudyDoState(): StudyAdminDOState {
    const map = new Map<string, unknown>();
    return {
      storage: {
        async get<T = unknown>(key: string): Promise<T | undefined> {
          return map.has(key) ? (structuredClone(map.get(key)) as T) : undefined;
        },
        async put<T = unknown>(key: string, value: T): Promise<void> {
          map.set(key, structuredClone(value));
        },
      },
    };
  }

  it("accepts study.* and test.* worlds by default and refuses live PLAY worlds with 400 INVALID_WORLD_SCOPE without consent receipt", async () => {
    const store = new StudyAdminStore();
    const ctx = { store, envFlag: "true", nowMs: () => t0 };

    const bind = (studyId: string, body: Record<string, unknown>, headers: Record<string, string> = adminHeaders) =>
      handleStudyAdminRequest(
        new Request(`https://noema.guru/api/admin/studies/${studyId}/world`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        }),
        ctx,
      );

    // 401 without fresh admin auth & 403 on cross-origin CSRF for POST bind
    const bindNoAuth = await bind("study-1", { world_id: "study.cohort-a" }, {
      "Content-Type": "application/json",
      Origin: "https://noema.guru",
    });
    expect(bindNoAuth!.status).toBe(401);
    const bindBadCsrf = await bind("study-1", { world_id: "study.cohort-a" }, {
      ...adminHeaders,
      Origin: "https://evil.example",
    });
    expect(bindBadCsrf!.status).toBe(403);

    // Default allowed: study.* and test.*
    const studyOk = await bind("study-1", { world_id: "study.cohort-a" });
    expect(studyOk!.status).toBe(201);
    const testOk = await bind("study-2", { world_id: "test.hosted-canonical.iso-1" });
    expect(testOk!.status).toBe(201);

    // Refused: live PLAY worlds without explicit consent + receipt
    for (const playWorld of ["world.perihelion-reach-3", "world-01", "prod.live-1"]) {
      const refused = await bind("study-play-1", { world_id: playWorld });
      expect(refused!.status).toBe(400);
      expect(((await refused!.json()) as { code: string }).code).toBe("INVALID_WORLD_SCOPE");
    }

    // Refused: consent flag without receipt, receipt without consent flag, empty receipt, or non-boolean JSON flag
    for (const badBody of [
      { world_id: "world.perihelion-reach-3", allow_play_world_consent: true },
      { world_id: "world.perihelion-reach-3", allow_play_world_consent: true, consent_receipt_id: "   " },
      { world_id: "world.perihelion-reach-3", consent_receipt_id: "rcpt_123" },
      { world_id: "world.perihelion-reach-3", allow_play_world_consent: false, consent_receipt_id: "rcpt_123" },
      { world_id: "world.perihelion-reach-3", allow_play_world_consent: "true", consent_receipt_id: "rcpt_123" },
    ]) {
      const refused = await bind("study-play-1", badBody);
      expect(refused!.status).toBe(400);
      expect(((await refused!.json()) as { code: string }).code).toBe("INVALID_WORLD_SCOPE");
    }
    expect(store.getStudyWorld("study-play-1")).toBeUndefined();

    // Accepted: PLAY world with explicit allow_play_world_consent: true AND non-empty consent_receipt_id (audited)
    const consented = await bind("study-play-1", {
      world_id: "world.perihelion-reach-3",
      allow_play_world_consent: true,
      consent_receipt_id: "consent.rcpt.2026-12-01.001",
    });
    expect(consented!.status).toBe(201);
    expect(await consented!.json()).toMatchObject({
      ok: true,
      code: "BOUND",
      study_id: "study-play-1",
      world_id: "world.perihelion-reach-3",
      consent_receipt_id: "consent.rcpt.2026-12-01.001",
    });
    const auditEvents = store.getAuditLog().filter((e) => e.study_id === "study-play-1");
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]).toMatchObject({
      event_type: "study_world_bound",
      world_id: "world.perihelion-reach-3",
      consent_receipt_id: "consent.rcpt.2026-12-01.001",
    });
  });

  it("enforces 1:1 active world-to-study uniqueness with 409 WORLD_ALREADY_BOUND", async () => {
    const store = new StudyAdminStore();
    const ctx = { store, envFlag: "true", nowMs: () => t0 };

    const first = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ world_id: "study.shared-world" }),
      }),
      ctx,
    );
    expect(first!.status).toBe(201);

    const collision = await handleStudyAdminRequest(
      new Request("https://noema.guru/api/admin/studies/study-b/world", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ world_id: "study.shared-world" }),
      }),
      ctx,
    );
    expect(collision!.status).toBe(409);
    const body = (await collision!.json()) as { ok: boolean; code: string; message: string };
    expect(body.ok).toBe(false);
    expect(body.code).toBe("WORLD_ALREADY_BOUND");
    expect(body.message).not.toContain("study-a");
    expect(store.getStudyWorld("study-a")).toBe("study.shared-world");
    expect(store.getStudyWorld("study-b")).toBeUndefined();
  });

  it("supports audited DELETE /api/admin/studies/:id/world with auth, CSRF, reason, audit event, persistence, and clean rebind", async () => {
    const doState = makeMemoryStudyDoState();
    const studyDo = new StudyAdminDO(doState, { STUDY_ADMIN_UI_ENABLED: "true" });

    // Bind study-a -> study.rebind-1
    const bound = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ world_id: "study.rebind-1" }),
      }),
    );
    expect(bound.status).toBe(201);

    // 401 without fresh admin auth
    const noAuth = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Origin: "https://noema.guru" },
        body: JSON.stringify({ reason: "cleanup" }),
      }),
    );
    expect(noAuth.status).toBe(401);

    // 403 on cross-origin CSRF
    const badCsrf = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "DELETE",
        headers: { ...adminHeaders, Origin: "https://evil.example" },
        body: JSON.stringify({ reason: "cleanup" }),
      }),
    );
    expect(badCsrf.status).toBe(403);
    expect(((await badCsrf.json()) as { code: string }).code).toBe("CSRF_ORIGIN_MISMATCH");

    // 400 when reason is missing or blank
    const missingReason = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "DELETE",
        headers: adminHeaders,
        body: JSON.stringify({ reason: "   " }),
      }),
    );
    expect(missingReason.status).toBe(400);

    // 200 audited unbind via JSON body
    const unbound = await studyDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "DELETE",
        headers: adminHeaders,
        body: JSON.stringify({ reason: "Study cohort rotated to fresh isolated world" }),
      }),
    );
    expect(unbound.status).toBe(200);
    expect(await unbound.json()).toMatchObject({
      ok: true,
      code: "UNBOUND",
      study_id: "study-a",
      world_id: "study.rebind-1",
      reason: "Study cohort rotated to fresh isolated world",
    });

    // Cold restart DO: unbind must persist and emit immutable study.world_unbound audit event
    const restartedDo = new StudyAdminDO(doState, { STUDY_ADMIN_UI_ENABLED: "true" });
    const auditRes = await restartedDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/audit", {
        headers: { "X-Noema-Admin-Auth-Event": "auth-audit-1" },
      }),
    );
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      events: Array<{ event_type: string; world_id?: string; reason?: string }>;
    };
    expect(auditBody.events.some((e) =>
      e.event_type === "study.world_unbound" &&
      e.world_id === "study.rebind-1" &&
      e.reason === "Study cohort rotated to fresh isolated world",
    )).toBe(true);

    // Second unbind returns 404 NOT_FOUND
    const alreadyUnbound = await restartedDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world?reason=duplicate", {
        method: "DELETE",
        headers: adminHeaders,
      }),
    );
    expect(alreadyUnbound.status).toBe(404);

    // Released world can now bind cleanly to study-b, and study-a can bind cleanly to study.rebind-2
    const rebindB = await restartedDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-b/world", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ world_id: "study.rebind-1" }),
      }),
    );
    expect(rebindB.status).toBe(201);

    const rebindA = await restartedDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-a/world", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ world_id: "study.rebind-2" }),
      }),
    );
    expect(rebindA.status).toBe(201);

    // Unbind via query string ?reason=... also works
    const unbindQuery = await restartedDo.fetch(
      new Request("https://noema.guru/api/admin/studies/study-b/world?reason=archive+complete", {
        method: "DELETE",
        headers: {
          Origin: "https://noema.guru",
          "X-Noema-Admin-Actor": "admin-root",
          "X-Noema-Admin-Auth-Event": "auth-world-2",
        },
      }),
    );
    expect(unbindQuery.status).toBe(200);
    expect(await unbindQuery.json()).toMatchObject({
      ok: true,
      code: "UNBOUND",
      study_id: "study-b",
      world_id: "study.rebind-1",
      reason: "archive complete",
    });
  });

  it("keeps STUDY_ADMIN_UI_ENABLED unset/fail-closed in wrangler.toml", () => {
    const wranglerPath = resolve(__dirname, "..", "wrangler.toml");
    const wranglerText = readFileSync(wranglerPath, "utf8");
    const activeLines = wranglerText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"));
    expect(activeLines.some((line) => /^STUDY_ADMIN_UI_ENABLED\s*=/.test(line))).toBe(false);
  });
});
