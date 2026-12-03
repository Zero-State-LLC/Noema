import { describe, expect, it } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { enforcePrincipalWorldScope, INTERNAL_TEST_WORLD_PROVENANCE, mintControllerToken } from "../src/auth";
import {
  ADMIN_SESSION_APPROVER,
  approveDevice,
  approveDeviceReview,
  approveTestWorldDevice,
  reviewDevicePage,
  denyDevice,
  denyDeviceReview,
  DEVICE_PRUNE_GRACE_MS,
  DEVICE_TTL_MS,
  DEVICE_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  DeviceStateConflictError,
  durableDeviceStore,
  GAME_SCOPES,
  hashDeviceSecret,
  memoryDeviceStore,
  parseDeviceRecord,
  pollDeviceToken,
  deviceReviewEmailReady,
  previewDevice,
  startDeviceEnrollment,
  TEST_APPROVER_SECRET_HEADER,
  TEST_HARNESS_APPROVER_ID,
  verifyApprovedDeviceEnrollments,
} from "../src/device-enrollment";
import worker from "../src/index";
import { verifyHs256 } from "../src/jwt";
import { handleProtocolFrame, mintResumeToken, principalFromResume } from "../src/protocol-ws";
import { DEVICE_DECISION_LIMIT, DEVICE_TOKEN_LIMIT } from "../src/rate-limit";
import type { Env } from "../src/types";
import { NoemaWorldDO } from "../src/world-do";

function env(partial: Partial<Env> = {}): Env {
  return {
    TOKEN_SIGNING_SECRET: "test-signing-secret",
    NOEMA_ENV: "test",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: "world-01",
    ...partial,
  } as Env;
}

function reviewEnv(partial: Partial<Env> = {}): Env {
  return env({ DEVICE_REVIEW_TOKEN_SECRET: "review-secret", RESEND_API_KEY: "resend-key", ...partial } as Partial<Env>);
}

function okResend(calls: unknown[] = []): typeof fetch {
  return (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(JSON.parse(String(init?.body || "{}")));
    return Response.json({ id: "email_123" });
  }) as typeof fetch;
}

function reviewTokenFromMail(calls: unknown[], _action: "approve" | "deny" = "approve"): string {
  const text = String((calls.at(-1) as { text?: string })?.text || "");
  const match = text.match(/\/review\?token=([^\s]+)/);
  expect(match?.[1]).toBeTruthy();
  return decodeURIComponent(match![1]);
}

async function humanBearer(e = env()) {
  const minted = await mintControllerToken(e, {
    handle: "prabu",
    controllerType: "human",
    playerId: "player.prabu",
    amr: "email_magic_link",
  });
  return minted.access_token;
}

async function adminBearer(e = env()) {
  const minted = await mintAdminSession(
    { ...e, ADMIN_OPERATOR_TOKEN: "operator-token-value-ok" },
    "operator-token-value-ok",
  );
  expect(minted).not.toBeInstanceOf(Response);
  return (minted as { access_token: string }).access_token;
}

async function pendingUserCode(store: ReturnType<typeof memoryDeviceStore>, e: Env) {
  const started = await startDeviceEnrollment(
    e,
    new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
    { metadata: { runtime: "openclaw" } },
    { store },
  );
  const body = (await started.json()) as { user_code: string };
  return body.user_code;
}

async function completeShortCodeEnrollment(store: ReturnType<typeof memoryDeviceStore>, e: Env, handle: string) {
  const started = await startDeviceEnrollment(
    e,
    new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
    { metadata: { runtime: handle } },
    { store },
  );
  const { user_code } = (await started.json()) as { user_code: string };
  const approved = await approveDevice(
    e,
    new Request("https://noema.guru/v1/auth/device/approve", {
      method: "POST",
      headers: { authorization: `Bearer ${await humanBearer(e)}` },
    }),
    { user_code },
    { store },
  );
  expect(approved.status).toBe(200);
  const body = (await approved.json()) as {
    approval_receipt: string;
    independent_control_receipt: string;
    controller_binding_digest: string;
  };
  expect(body.approval_receipt).toMatch(/^approval\./);
  expect(body.independent_control_receipt).toMatch(/^receipt\./);
  expect(body.controller_binding_digest).toMatch(/^[0-9a-f]{64}$/);
  const rec = await store.getByUserCode(user_code);
  expect(rec).not.toBeNull();
  return rec!;
}

describe("startDeviceEnrollment", () => {
  it("returns the production verification_uri regardless of the request origin", async () => {
    const store = memoryDeviceStore();
    const res = await startDeviceEnrollment(
      env({ NOEMA_ENV: "production" }),
      new Request("https://example.com/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      device_code: string;
      user_code: string;
      verification_uri: string;
      expires_in: number;
      interval: number;
      scopes: string[];
    };
    expect(body.verification_uri).toBe("https://noema.guru/connect");
  });

  it.each(["local", "test"])("uses the trusted request origin in %s", async (runtimeEnv) => {
    const store = memoryDeviceStore();
    const res = await startDeviceEnrollment(
      env({ NOEMA_ENV: runtimeEnv }),
      new Request("https://preview.example/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    const body = (await res.json()) as { verification_uri: string };
    expect(body.verification_uri).toBe("https://preview.example/connect");
  });

  it("does not trust hostile forwarded-origin headers in local and test environments", async () => {
    const store = memoryDeviceStore();
    const res = await startDeviceEnrollment(
      env(),
      new Request("https://preview.example/v1/auth/device", {
        method: "POST",
        headers: {
          "X-Forwarded-Host": "evil.example",
          "X-Forwarded-Proto": "https",
          Forwarded: "host=evil.example;proto=https",
        },
      }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    const body = (await res.json()) as { verification_uri: string };
    expect(body.verification_uri).toBe("https://preview.example/connect");
  });

  it("returns user_code, expiry, scopes, and no token", async () => {
    const store = memoryDeviceStore();
    const res = await startDeviceEnrollment(
      env(),
      new Request("https://example.com/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    const body = (await res.json()) as {
      user_code: string;
      verification_uri: string;
      expires_in: number;
      interval: number;
      scopes: string[];
      access_token?: string;
    };
    expect(body.user_code).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(body.verification_uri).toBe("https://example.com/connect");
    // Regression guard: expires_in was a hardcoded 600 while DEVICE_TTL_MS set the
    // real expiry. The client derives its polling deadline from this field, so a
    // drift between them would silently stop polling before the code expired.
    expect(body.expires_in).toBe(DEVICE_TTL_SECONDS);
    expect(body.expires_in).toBe(DEVICE_TTL_MS / 1000);
    expect(body.interval).toBe(DEVICE_POLL_INTERVAL_SECONDS);
    expect(body.interval).toBe(5);
    expect(body.scopes).toEqual([
      "noema.player.read",
      "noema.world.observe",
      "noema.action.submit",
    ]);
    expect(JSON.stringify(body)).not.toMatch(/access_token/);
    expect((body as { controller_id?: string }).controller_id).toMatch(/^ctrl\.device\.[a-f0-9]{12}$/);
  });

  it("mints controller_id at enroll and ignores a client-supplied id", async () => {
    const store = memoryDeviceStore();
    const res = await startDeviceEnrollment(
      env(),
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { controller_id: "ctrl.device.injected01" } as { metadata?: { runtime?: string }; scopes?: string[] },
      { store },
    );
    const body = (await res.json()) as { controller_id: string; device_code: string };
    expect(body.controller_id).toMatch(/^ctrl\.device\.[a-f0-9]{12}$/);
    expect(body.controller_id).not.toBe("ctrl.device.injected01");
    const rec = await store.getByDeviceCode(body.device_code);
    expect(rec?.controller_id).toBe(body.controller_id);
  });

  it("treats runtime labels as display-only", async () => {
    const store = memoryDeviceStore();
    for (const runtime of ["openclaw", "hermes", "grok-bot"]) {
      const res = await startDeviceEnrollment(
        env(),
        new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
        { metadata: { runtime }, scopes: ["noema.player.read", "noema.world.admin"] },
        { store },
      );
      const body = (await res.json()) as { scopes: string[] };
      // Admin dropped; always echo full GAME_SCOPES (matches minted JWT).
      expect(body.scopes).toEqual([
        "noema.player.read",
        "noema.world.observe",
        "noema.action.submit",
      ]);
    }
  });

  it("normalizes owner_email and sends focused review URL without changing device response shape", async () => {
    const store = memoryDeviceStore();
    const calls: unknown[] = [];
    const res = await startDeviceEnrollment(
      reviewEnv(),
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" }, owner_email: " Owner@Example.COM " },
      { store, fetchImpl: okResend(calls) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { device_code: string; review_delivery: string; access_token?: string };
    expect(body.review_delivery).toBe("sent");
    expect(body.access_token).toBeUndefined();
    expect(calls).toHaveLength(1);
    const mail = calls[0] as { to: string | string[]; text: string; html: string };
    expect(mail.to).toEqual(["owner@example.com"]);
    expect(mail.text).toContain("/v1/auth/device/review?token=");
    expect(mail.text).toContain("does not approve until you press Approve");
    expect(mail.text).not.toContain(body.device_code);
    expect(await store.getByDeviceCode(body.device_code)).not.toHaveProperty("access_token");
  });

  it("keeps fallback short-code approval when owner_email delivery fails or secret is absent", async () => {
    const store = memoryDeviceStore();
    const failed = await startDeviceEnrollment(
      reviewEnv(),
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { owner_email: "owner@example.com" },
      { store, fetchImpl: (async () => { throw new Error("mail down"); }) as typeof fetch },
    );
    expect(((await failed.json()) as { review_delivery: string }).review_delivery).toBe("failed");
    const unconfigured = await startDeviceEnrollment(
      env(),
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { owner_email: "owner@example.com" },
      { store },
    );
    const body = (await unconfigured.json()) as { user_code: string; review_delivery: string };
    expect(body.review_delivery).toBe("unconfigured");
    const token = await humanBearer(env());
    const approved = await approveDevice(
      env(),
      new Request("https://noema.guru/v1/auth/device/approve", { method: "POST", headers: { authorization: `Bearer ${token}` } }),
      { user_code: body.user_code },
      { store },
    );
    expect(approved.status).toBe(200);
  });
});

describe("device review token URLs", () => {
  it("approves by opaque token, delivers credentials only to polling, and rejects replay", async () => {
    const store = memoryDeviceStore();
    const e = reviewEnv();
    const calls: unknown[] = [];
    const started = await startDeviceEnrollment(e, new Request("https://noema.guru/v1/auth/device", { method: "POST" }), { metadata: { runtime: "openclaw" }, owner_email: "owner@example.com" }, { store, fetchImpl: okResend(calls) });
    const { device_code } = (await started.json()) as { device_code: string };
    const token = reviewTokenFromMail(calls);
    const approved = await approveDeviceReview(e, new Request(`https://noema.guru/v1/auth/device/review/approve?token=${token}`), { store });
    expect(approved.status).toBe(200);
    const approval = (await approved.json()) as {
      access_token?: string;
      approval_receipt?: string;
      independent_control_receipt?: string;
    };
    expect(approval).not.toHaveProperty("access_token");
    expect(approval.approval_receipt).toMatch(/^approval\./);
    expect(approval.independent_control_receipt).toMatch(/^receipt\./);
    expect((await approveDeviceReview(e, new Request(`https://noema.guru/v1/auth/device/review/approve?token=${token}`), { store })).status).toBe(401);
    const polled = await pollDeviceToken(e, new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }), { device_code }, { store });
    expect(polled.status).toBe(200);
    expect(((await polled.json()) as { access_token?: string }).access_token).toBeTruthy();
  });

  it("denies by token and prevents polling receipt", async () => {
    const store = memoryDeviceStore();
    const e = reviewEnv();
    const calls: unknown[] = [];
    const started = await startDeviceEnrollment(e, new Request("https://noema.guru/v1/auth/device", { method: "POST" }), { owner_email: "owner@example.com" }, { store, fetchImpl: okResend(calls) });
    const { device_code } = (await started.json()) as { device_code: string };
    const denied = await denyDeviceReview(e, new Request(`https://noema.guru/v1/auth/device/review/deny?token=${reviewTokenFromMail(calls, "deny")}`), { store });
    expect(denied.status).toBe(200);
    const polled = await pollDeviceToken(e, new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }), { device_code }, { store });
    expect(polled.status).toBe(401);
  });

  it("rejects expired, malformed, and mismatched world/runtime/scope tokens", async () => {
    const store = memoryDeviceStore();
    const e = reviewEnv();
    const now = Date.parse("2026-08-15T12:00:00Z");
    const calls: unknown[] = [];
    await startDeviceEnrollment(e, new Request("https://noema.guru/v1/auth/device", { method: "POST" }), { metadata: { runtime: "openclaw" }, owner_email: "owner@example.com" }, { store, now, fetchImpl: okResend(calls) });
    const token = reviewTokenFromMail(calls);
    expect((await approveDeviceReview(e, new Request("https://noema.guru/v1/auth/device/review/approve?token=not-a-token"), { store })).status).toBe(401);
    expect((await approveDeviceReview(e, new Request(`https://noema.guru/v1/auth/device/review/approve?token=${token}`), { store, now: now + DEVICE_TTL_MS + 1 })).status).toBe(409);

    const started2 = await startDeviceEnrollment(e, new Request("https://noema.guru/v1/auth/device", { method: "POST" }), { metadata: { runtime: "openclaw" }, owner_email: "owner@example.com" }, { store, now, fetchImpl: okResend(calls) });
    const { device_code } = (await started2.json()) as { device_code: string };
    const rec = await store.getByDeviceCode(device_code);
    await store.put({ ...rec!, review_world_id: "world.other" });
    expect((await approveDeviceReview(e, new Request(`https://noema.guru/v1/auth/device/review/approve?token=${reviewTokenFromMail(calls)}`), { store })).status).toBe(401);
  });
});


  it("GET renders review page without mutating; POST approve/deny mutate explicitly", async () => {
    const store = memoryDeviceStore();
    const e = reviewEnv();
    const calls: unknown[] = [];
    const started = await startDeviceEnrollment(e, new Request("https://noema.guru/v1/auth/device", { method: "POST" }), { metadata: { runtime: "openclaw" }, owner_email: "owner@example.com" }, { store, fetchImpl: okResend(calls) });
    const { device_code } = (await started.json()) as { device_code: string };
    const token = reviewTokenFromMail(calls);
    const page = await reviewDevicePage(e, new Request(`https://noema.guru/v1/auth/device/review?token=${token}`), { store });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("Opening this link does not approve or deny anything");
    expect(html).toContain('method="post" action="/v1/auth/device/review/approve"');
    expect((await store.getByDeviceCode(device_code))?.status).toBe("pending");
    const approved = await approveDeviceReview(e, new Request("https://noema.guru/v1/auth/device/review/approve", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) }), { store });
    expect(approved.status).toBe(200);
    expect((await store.getByDeviceCode(device_code))?.status).toBe("approved");
  });

describe("deviceReviewEmailReady", () => {
  it("is false until both the review secret and Resend key exist", () => {
    expect(deviceReviewEmailReady(env())).toBe(false);
    expect(deviceReviewEmailReady(env({ RESEND_API_KEY: "resend-key" } as Partial<Env>))).toBe(false);
    expect(deviceReviewEmailReady(env({ DEVICE_REVIEW_TOKEN_SECRET: "review-secret" } as Partial<Env>))).toBe(false);
    expect(deviceReviewEmailReady(reviewEnv())).toBe(true);
  });
});

describe("previewDevice", () => {
  it("returns public fields and never a token", async () => {
    const store = memoryDeviceStore();
    const started = await startDeviceEnrollment(
      env(),
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "hermes" } },
      { store },
    );
    const { user_code } = (await started.json()) as { user_code: string };
    const res = await previewDevice(
      env(),
      new Request(`https://noema.guru/v1/auth/device/preview?user_code=${user_code}`),
      { store },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; runtime: string; access_token?: string };
    expect(body.status).toBe("pending");
    expect(body.runtime).toBe("hermes");
    expect(body.access_token).toBeUndefined();
  });

  it("includes controller_id and a normalized XXXX-XXXX user_code", async () => {
    const store = memoryDeviceStore();
    const started = await startDeviceEnrollment(
      env(),
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "hermes" } },
      { store },
    );
    const { user_code, controller_id } = (await started.json()) as {
      user_code: string;
      controller_id: string;
    };
    const denorm = user_code.replace(/-/g, "").toLowerCase();
    const res = await previewDevice(
      env(),
      new Request(`https://noema.guru/v1/auth/device/preview?user_code=${denorm}`),
      { store },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      user_code: string;
      controller_id: string;
      status: string;
      runtime: string;
      expires_at: string;
      access_token?: string;
      player_id?: string;
    };
    expect(body.user_code).toBe(user_code);
    expect(body.user_code).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(body.controller_id).toBe(controller_id);
    expect(body.controller_id).toMatch(/^ctrl\.device\.[a-f0-9]{12}$/);
    expect(body.status).toBe("pending");
    expect(body.runtime).toBe("hermes");
    expect(body.expires_at).toBeTruthy();
    expect(body.access_token).toBeUndefined();
    expect(body.player_id).toBeUndefined();
    expect((await store.getByUserCode(user_code))?.status).toBe("pending");
  });

  it("is WATCH-safe: no credentials or player_id, but names the controller", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store },
    );
    const { user_code, controller_id } = (await started.json()) as {
      user_code: string;
      controller_id: string;
    };
    const pending = await previewDevice(e, new Request(`https://noema.guru/v1/auth/device/preview?user_code=${user_code}`), { store });
    const pendingBody = (await pending.json()) as { status: string; controller_id: string };
    expect(pendingBody.status).toBe("pending");
    expect(pendingBody.controller_id).toBe(controller_id);

    await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(e)}` },
      }),
      { user_code },
      { store },
    );
    const approved = await previewDevice(e, new Request(`https://noema.guru/v1/auth/device/preview?user_code=${user_code}`), { store });
    const body = (await approved.json()) as Record<string, unknown>;
    expect(body.status).toBe("approved");
    expect(body.controller_id).toBe(controller_id);
    expect(body).not.toHaveProperty("access_token");
    expect(body).not.toHaveProperty("player_id");
  });
});

describe("approveDevice", () => {
  it("binds the approver player_id and does not return an access token", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    const { user_code } = (await started.json()) as { user_code: string };
    const token = await humanBearer(e);
    const res = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
      { user_code },
      { store },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      player_id: string;
      access_token?: string;
      status: string;
      controller_id: string;
      approval_receipt: string;
      independent_control_receipt: string;
      controller_binding_digest: string;
    };
    expect(body.status).toBe("approved");
    expect(body.player_id).toMatch(/^player\./);
    expect(body.player_id).not.toBe("player.prabu");
    expect(body.access_token).toBeUndefined();
    expect(body.controller_id).toMatch(/^ctrl\.device\.[a-f0-9]{12}$/);
    expect(body.approval_receipt).toMatch(/^approval\./);
    expect(body.independent_control_receipt).toMatch(/^receipt\./);
    expect(body.controller_binding_digest).toMatch(/^[0-9a-f]{64}$/);
    const stored = await store.getByUserCode(user_code);
    expect(stored).not.toHaveProperty("access_token");
    expect(stored?.status).toBe("approved");
    expect(stored?.approver_id).toBe("id.prabu");
    expect(stored?.approver_amr).toBe("email_magic_link");
    expect(stored?.approver_id).not.toBe(ADMIN_SESSION_APPROVER);
  });

  it("binds when the human submits a denormalized user_code", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    const { user_code, controller_id } = (await started.json()) as {
      user_code: string;
      controller_id: string;
    };
    const denorm = user_code.replace(/-/g, "").toLowerCase();
    expect(denorm).not.toBe(user_code);
    const res = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(e)}` },
      }),
      { user_code: denorm },
      { store },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; user_code: string; controller_id: string };
    expect(body.status).toBe("approved");
    expect(body.user_code).toBe(user_code);
    expect(body.controller_id).toBe(controller_id);
    expect(await store.getByUserCode(user_code)).toMatchObject({ status: "approved", controller_id });
    expect(await store.getByUserCode(denorm)).toMatchObject({ status: "approved", controller_id });
  });

  it("rejects an agent bearer", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store },
    );
    const { user_code } = (await started.json()) as { user_code: string };
    const agent = await mintControllerToken(e, { handle: "bot", controllerType: "agent" });
    const res = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${agent.access_token}` },
      }),
      { user_code },
      { store },
    );
    expect(res.status).toBe(403);
  });

  it("verifies three independently approved enrollments and rejects contention/recovery gaps", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const records = [
      await completeShortCodeEnrollment(store, e, "controller-a"),
      await completeShortCodeEnrollment(store, e, "controller-b"),
      await completeShortCodeEnrollment(store, e, "controller-c"),
    ];

    expect((await verifyApprovedDeviceEnrollments(records)).ok).toBe(true);
    expect(new Set(records.map((record) => record.controller_id)).size).toBe(3);
    expect(new Set(records.map((record) => record.approval_receipt)).size).toBe(3);
    expect(new Set(records.map((record) => record.independent_control_receipt)).size).toBe(3);

    const contention = records.map((record) => ({ ...record, controller_id: records[0].controller_id }));
    const contended = await verifyApprovedDeviceEnrollments(contention);
    expect(contended.ok).toBe(false);
    expect(contended.reason).toContain("contention");

    const recoveryRequired = records.map((record, index) => ({
      ...record,
      status: index === 0 ? "expired" as const : record.status,
    }));
    const recovered = await verifyApprovedDeviceEnrollments(recoveryRequired);
    expect(recovered.ok).toBe(false);
    expect(recovered.reason).toContain("approved or redeemed");
  });

  it("accepts an Admin session bearer and labels the approver admin_session", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const user_code = await pendingUserCode(store, e);
    const res = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await adminBearer(e)}` },
      }),
      { user_code },
      { store },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      controller_id: string;
      approval_receipt: string;
      independent_control_receipt: string;
      controller_binding_digest: string;
      approver_id?: string;
      approver_amr?: string;
      access_token?: string;
    };
    expect(body.status).toBe("approved");
    expect(body.access_token).toBeUndefined();
    expect(body.controller_id).toMatch(/^ctrl\.device\.[a-f0-9]{12}$/);
    expect(body.approval_receipt).toMatch(/^approval\./);
    expect(body.independent_control_receipt).toMatch(/^receipt\./);
    expect(body.controller_binding_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(body.approver_id).toBe(ADMIN_SESSION_APPROVER);
    expect(body.approver_amr).toBe(ADMIN_SESSION_APPROVER);
    const stored = await store.getByUserCode(user_code);
    expect(stored?.status).toBe("approved");
    expect(stored?.approver_id).toBe(ADMIN_SESSION_APPROVER);
    expect(stored?.approver_amr).toBe(ADMIN_SESSION_APPROVER);
    expect(stored?.controller_id).toBe(body.controller_id);
    expect(stored?.controller_binding_digest).toBe(body.controller_binding_digest);
  });

  it("rejects approve when both play and Admin bearers are missing", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const user_code = await pendingUserCode(store, e);
    const res = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", { method: "POST" }),
      { user_code },
      { store },
    );
    expect(res.status).toBe(401);
    expect((await store.getByUserCode(user_code))?.status).toBe("pending");
  });

  it("does not rebind on a second Admin approve of the same code", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const user_code = await pendingUserCode(store, e);
    const headers = { authorization: `Bearer ${await adminBearer(e)}` };
    const first = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", { method: "POST", headers }),
      { user_code },
      { store },
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { controller_id: string; approval_receipt: string };
    const second = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", { method: "POST", headers }),
      { user_code },
      { store },
    );
    expect(second.status).toBe(409);
    const stored = await store.getByUserCode(user_code);
    expect(stored?.controller_id).toBe(firstBody.controller_id);
    expect(stored?.approval_receipt).toBe(firstBody.approval_receipt);
    expect(stored?.approver_id).toBe(ADMIN_SESSION_APPROVER);
  });
});

describe("denyDevice", () => {
  it("marks denied", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store },
    );
    const { user_code } = (await started.json()) as { user_code: string };
    const token = await humanBearer(e);
    const res = await denyDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/deny", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
      { user_code },
      { store },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("denied");
  });

  it("accepts an Admin session bearer for deny", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const user_code = await pendingUserCode(store, e);
    const res = await denyDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/deny", {
        method: "POST",
        headers: { authorization: `Bearer ${await adminBearer(e)}` },
      }),
      { user_code },
      { store },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("denied");
    expect((await store.getByUserCode(user_code))?.status).toBe("denied");
  });

  it("fail-closed: poll after deny returns 401 and no access_token", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store },
    );
    const { device_code, user_code } = (await started.json()) as {
      device_code: string;
      user_code: string;
    };
    const token = await humanBearer(e);
    await denyDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/deny", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
      { user_code },
      { store },
    );
    const res = await pollDeviceToken(
      e,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store },
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { access_token?: string };
    expect(body.access_token).toBeUndefined();
  });
});

describe("pollDeviceToken", () => {
  it("returns authorization_pending then the token once", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store },
    );
    const { device_code, user_code, controller_id } = (await started.json()) as {
      device_code: string;
      user_code: string;
      controller_id: string;
    };
    const pending = await pollDeviceToken(
      e,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store },
    );
    expect(pending.status).toBe(200);
    expect(((await pending.json()) as { status: string }).status).toBe("authorization_pending");

    const human = await humanBearer(e);
    await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${human}` },
      }),
      { user_code },
      { store },
    );
    const first = await pollDeviceToken(
      e,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store },
    );
    const minted = (await first.json()) as {
      access_token: string;
      status: string;
      player_id: string;
      controller_id: string;
      scopes: string[];
    };
    expect(minted.status).toBe("approved");
    expect(minted.player_id).toMatch(/^player\./);
    expect(minted.player_id).not.toBe("player.prabu");
    expect(minted.controller_id).toBe(controller_id);
    expect(minted.access_token.length).toBeGreaterThan(20);
    expect(minted.scopes).toEqual([...GAME_SCOPES]);
    const claims = await verifyHs256(minted.access_token, "test-signing-secret");
    expect(claims.typ).toBe("access");
    expect(claims.controller_type).toBe("agent");
    expect(claims.controller_id).toBe(controller_id);
    expect(claims.scopes).toEqual([...GAME_SCOPES]);
    const stored = await store.getByDeviceCode(device_code);
    expect(stored?.status).toBe("redeemed");
    expect(stored).not.toHaveProperty("access_token");

    const second = await pollDeviceToken(
      e,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store },
    );
    expect(second.status).toBe(401);
  });

  it("expires pending enrollments", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const now = Date.parse("2026-08-15T12:00:00Z");
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store, now },
    );
    const { device_code } = (await started.json()) as { device_code: string };
    const res = await pollDeviceToken(
      e,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store, now: now + DEVICE_TTL_MS + 1 },
    );
    expect(res.status).toBe(401);
  });
});

describe("approveDevice fail-closed after expiry", () => {
  it("rejects approve after DEVICE_TTL_MS with 409", async () => {
    const store = memoryDeviceStore();
    const e = env();
    const now = Date.parse("2026-08-15T12:00:00Z");
    const started = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store, now },
    );
    const { user_code } = (await started.json()) as { user_code: string };
    const token = await humanBearer(e);
    const res = await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
      { user_code },
      { store, now: now + DEVICE_TTL_MS + 1 },
    );
    expect(res.status).toBe(409);
  });
});

describe("durableDeviceStore", () => {
  it("is exported", () => {
    expect(typeof durableDeviceStore).toBe("function");
  });
});

describe("parseDeviceRecord", () => {
  it("rejects list bags, missing device_code_hash, and other non-records", () => {
    expect(parseDeviceRecord({ records: [] })).toBeNull();
    expect(parseDeviceRecord({ records: [{ device_code_hash: "x" }] })).toBeNull();
    expect(parseDeviceRecord(null)).toBeNull();
    expect(parseDeviceRecord({})).toBeNull();
    expect(parseDeviceRecord({ device_code: "raw-only", user_code: "ABCD-1234", status: "pending" })).toBeNull();
  });

  it("accepts a hash-only DeviceRecord-shaped object", () => {
    const rec = parseDeviceRecord({
      device_code_hash: "h",
      user_code: "ABCD-1234",
      scopes: [],
      runtime: "openclaw",
      status: "pending",
      player_id: null,
      controller_id: null,
      issued_at: "2026-01-01T00:00:00Z",
      expires_at: "2026-01-01T00:10:00Z",
    });
    expect(rec?.device_code_hash).toBe("h");
    expect(rec?.user_code).toBe("ABCD-1234");
    expect(rec?.status).toBe("pending");
    expect(rec).not.toHaveProperty("device_code");
  });

  it("drops leftover access_token and raw device_code fields from stored JSON", () => {
    const rec = parseDeviceRecord({
      device_code: "should-not-survive",
      device_code_hash: "abc-hash",
      user_code: "ABCD-1234",
      status: "approved",
      access_token: "should-not-survive",
    });
    expect(rec?.device_code_hash).toBe("abc-hash");
    expect(rec).not.toHaveProperty("device_code");
    expect(rec).not.toHaveProperty("access_token");
  });
});

function createDeviceDoHarness(opts: { envOverrides?: Partial<Env>; storageDelayMs?: number } = {}) {
  const bags = new Map<string, Map<string, unknown>>();
  const instances = new Map<string, NoemaWorldDO>();
  const doFetches: Array<{ name: string; url: string; method: string; body?: string }> = [];
  const delay = opts.storageDelayMs ?? 0;

  const worldDoNamespace = {
    idFromName: (name: string) => ({ name }),
    get: ({ name }: { name: string }) => ({
      async fetch(input: string | Request, init?: RequestInit) {
        const req = input instanceof Request ? input : new Request(input, init);
        const bodyText = req.method === "GET" || req.method === "HEAD" ? undefined : await req.clone().text();
        doFetches.push({ name, url: req.url, method: req.method, body: bodyText });
        let inst = instances.get(name);
        if (!inst) {
          let bag = bags.get(name);
          if (!bag) {
            bag = new Map<string, unknown>();
            bags.set(name, bag);
          }
          const state = {
            storage: {
              async get(key: string) {
                if (delay > 0) await new Promise((r) => setTimeout(r, delay));
                return structuredClone(bag!.get(key));
              },
              async put(key: string | Record<string, unknown>, value?: unknown) {
                if (delay > 0) await new Promise((r) => setTimeout(r, delay));
                if (typeof key === "string") {
                  bag!.set(key, structuredClone(value));
                } else {
                  for (const [k, v] of Object.entries(key)) {
                    bag!.set(k, structuredClone(v));
                  }
                }
              },
              async delete(key: string | string[]) {
                const keys = Array.isArray(key) ? key : [key];
                for (const k of keys) bag!.delete(k);
                return true;
              },
              async list(listOpts?: { prefix?: string; limit?: number; startAfter?: string }) {
                const out = new Map<string, unknown>();
                const keys = [...bag!.keys()].sort();
                for (const k of keys) {
                  if (listOpts?.prefix && !k.startsWith(listOpts.prefix)) continue;
                  if (listOpts?.startAfter && k <= listOpts.startAfter) continue;
                  out.set(k, structuredClone(bag!.get(k)));
                  if (listOpts?.limit && out.size >= listOpts.limit) break;
                }
                return out;
              },
              async getAlarm() {
                return null;
              },
              async setAlarm() {},
              async deleteAlarm() {},
            },
          } as unknown as DurableObjectState;
          inst = new NoemaWorldDO(state, testEnv);
          instances.set(name, inst);
        }
        return inst.fetch(req);
      },
    }),
  } as unknown as DurableObjectNamespace;

  const testEnv = env({
    WORLD_DO: worldDoNamespace,
    ...(opts.envOverrides || {}),
  });

  const getDevicesBag = () =>
    structuredClone(
      (bags.get("__noema_enrollments__")?.get("devices") as Record<string, Record<string, unknown>> | undefined) || {},
    );

  const seedDevicesBag = (records: Record<string, Record<string, unknown>>) => {
    let bag = bags.get("__noema_enrollments__");
    if (!bag) {
      bag = new Map<string, unknown>();
      bags.set("__noema_enrollments__", bag);
    }
    bag.set("devices", structuredClone(records));
  };

  return { env: testEnv, doFetches, getDevicesBag, seedDevicesBag, instances };
}

describe("#1056 hash-only device_code storage, dual-read migration, atomic redemption, pruning, and rate limits", () => {
  it("never persists raw device_code in any storage key or record field, and looks up by hash", async () => {
    const h = createDeviceDoHarness();
    const store = durableDeviceStore(h.env);
    const started = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store },
    );
    expect(started.status).toBe(200);
    const { device_code, user_code } = (await started.json()) as { device_code: string; user_code: string };
    const expectedHash = await hashDeviceSecret(device_code);

    const storedAfterStart = h.getDevicesBag();
    expect(Object.keys(storedAfterStart)).toEqual([expectedHash]);
    expect(JSON.stringify(storedAfterStart)).not.toContain(device_code);
    expect(storedAfterStart[expectedHash]).not.toHaveProperty("device_code");
    expect(storedAfterStart[expectedHash].device_code_hash).toBe(expectedHash);

    // Approve and poll via raw device_code; lookup works strictly via hash.
    const approved = await approveDevice(
      h.env,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(h.env)}` },
      }),
      { user_code },
      { store },
    );
    expect(approved.status).toBe(200);

    const polled = await pollDeviceToken(
      h.env,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store },
    );
    expect(polled.status).toBe(200);
    const tokenBody = (await polled.json()) as { access_token?: string; status: string };
    expect(tokenBody.status).toBe("approved");
    expect(tokenBody.access_token).toBeTruthy();

    // Neither DO fetch URLs/bodies nor persisted storage ever contain raw device_code.
    const storedAfterRedeem = h.getDevicesBag();
    expect(Object.keys(storedAfterRedeem)).toEqual([expectedHash]);
    expect(JSON.stringify(storedAfterRedeem)).not.toContain(device_code);
    for (const call of h.doFetches) {
      expect(call.url).not.toContain(device_code);
      expect(call.body || "").not.toContain(device_code);
    }
  });

  it("dual-read migration reads and redeems legacy raw-keyed DO records and strips raw device_code on write", async () => {
    const h = createDeviceDoHarness();
    const store = durableDeviceStore(h.env);
    const legacyRawCode = "legacy_raw_device_code_0123456789";
    const legacyHash = await hashDeviceSecret(legacyRawCode);
    const now = Date.now();
    h.seedDevicesBag({
      [legacyRawCode]: {
        device_code: legacyRawCode,
        device_code_hash: legacyHash,
        user_code: "CAFE-BABE",
        scopes: [...GAME_SCOPES],
        runtime: "legacy-agent",
        status: "approved",
        player_id: "player.devicelegacy01",
        controller_id: "ctrl.device.legacy01",
        issued_at: new Date(now - 60_000).toISOString(),
        expires_at: new Date(now + DEVICE_TTL_MS).toISOString(),
      },
    });

    // Dual-read GET via hashed device_code returns sanitized record without raw device_code.
    const loaded = await store.getByDeviceCode(legacyRawCode);
    expect(loaded).not.toBeNull();
    expect(loaded?.device_code_hash).toBe(legacyHash);
    expect(loaded?.user_code).toBe("CAFE-BABE");
    expect(loaded).not.toHaveProperty("device_code");

    // Redemption succeeds once and migrates storage to hash-only key without raw device_code.
    const first = await pollDeviceToken(
      h.env,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code: legacyRawCode },
      { store, now },
    );
    expect(first.status).toBe(200);
    expect(((await first.json()) as { access_token?: string }).access_token).toBeTruthy();

    const migratedBag = h.getDevicesBag();
    expect(Object.keys(migratedBag)).toEqual([legacyHash]);
    expect(migratedBag[legacyRawCode]).toBeUndefined();
    expect(JSON.stringify(migratedBag)).not.toContain(legacyRawCode);
    expect(migratedBag[legacyHash].status).toBe("redeemed");

    // Replay returns 401 redeemed.
    const replay = await pollDeviceToken(
      h.env,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code: legacyRawCode },
      { store, now },
    );
    expect(replay.status).toBe(401);
    expect(await replay.json()).toMatchObject({
      error: { code: "NOT_AUTHORIZED", message: "device enrollment redeemed" },
    });
  });

  it("atomic single-use redemption: concurrent pollDeviceToken calls yield at most one credential", async () => {
    // 1) In-memory store concurrency check.
    const memStore = memoryDeviceStore();
    const e = env();
    const memStart = await startDeviceEnrollment(
      e,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store: memStore },
    );
    const { device_code: memCode, user_code: memUser } = (await memStart.json()) as {
      device_code: string;
      user_code: string;
    };
    await approveDevice(
      e,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(e)}` },
      }),
      { user_code: memUser },
      { store: memStore },
    );
    const memResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        pollDeviceToken(
          e,
          new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
          { device_code: memCode },
          { store: memStore },
        ),
      ),
    );
    const memBodies = await Promise.all(memResponses.map(async (r) => ({ status: r.status, body: await r.json() })));
    expect(memBodies.filter((r) => r.status === 200)).toHaveLength(1);
    expect(memBodies.filter((r) => r.status === 401)).toHaveLength(4);
    for (const failed of memBodies.filter((r) => r.status === 401)) {
      expect(failed.body).toMatchObject({ error: { code: "NOT_AUTHORIZED", message: "device enrollment redeemed" } });
      expect(failed.body).not.toHaveProperty("access_token");
    }

    // 2) Real NoemaWorldDO + durableDeviceStore with deliberate async storage delay.
    const h = createDeviceDoHarness({ storageDelayMs: 5 });
    const doStore = durableDeviceStore(h.env);
    const doStart = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store: doStore },
    );
    const { device_code: doCode, user_code: doUser } = (await doStart.json()) as {
      device_code: string;
      user_code: string;
    };
    await approveDevice(
      h.env,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(h.env)}` },
      }),
      { user_code: doUser },
      { store: doStore },
    );
    const doResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        pollDeviceToken(
          h.env,
          new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
          { device_code: doCode },
          { store: doStore },
        ),
      ),
    );
    const doBodies = await Promise.all(doResponses.map(async (r) => ({ status: r.status, body: await r.json() })));
    expect(doBodies.filter((r) => r.status === 200)).toHaveLength(1);
    expect(doBodies.filter((r) => r.status === 401)).toHaveLength(4);
    for (const failed of doBodies.filter((r) => r.status === 401)) {
      expect(failed.body).toMatchObject({ error: { code: "NOT_AUTHORIZED", message: "device enrollment redeemed" } });
      expect(failed.body).not.toHaveProperty("access_token");
    }
  });

  it("prunes expired device records on subsequent writes after expires_at + grace window", async () => {
    const h = createDeviceDoHarness();
    const store = durableDeviceStore(h.env);
    const t0 = Date.parse("2026-10-01T00:00:00Z");

    const firstStart = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "old-agent" } },
      { store, now: t0 },
    );
    const { device_code: oldCode } = (await firstStart.json()) as { device_code: string };
    const oldHash = await hashDeviceSecret(oldCode);

    // Within grace window: old record is retained so late polls still see "expired".
    const withinGrace = t0 + DEVICE_TTL_MS + Math.floor(DEVICE_PRUNE_GRACE_MS / 2);
    const midStart = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "mid-agent" } },
      { store, now: withinGrace },
    );
    const { device_code: midCode } = (await midStart.json()) as { device_code: string };
    const midHash = await hashDeviceSecret(midCode);
    expect(Object.keys(h.getDevicesBag())).toContain(oldHash);
    expect(Object.keys(h.getDevicesBag())).toContain(midHash);

    // Past expires_at + grace window: subsequent write prunes the old expired entry.
    const pastGrace = t0 + DEVICE_TTL_MS + DEVICE_PRUNE_GRACE_MS + 1;
    const freshStart = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "fresh-agent" } },
      { store, now: pastGrace },
    );
    const { device_code: freshCode } = (await freshStart.json()) as { device_code: string };
    const freshHash = await hashDeviceSecret(freshCode);

    const bagAfterPrune = h.getDevicesBag();
    expect(bagAfterPrune[oldHash]).toBeUndefined();
    expect(bagAfterPrune[freshHash]).toBeDefined();

    // memoryDeviceStore also prunes expired entries on subsequent writes past grace.
    const memStore = memoryDeviceStore();
    const memOld = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store: memStore, now: t0 },
    );
    const { device_code: memOldCode } = (await memOld.json()) as { device_code: string };
    expect(await memStore.getByDeviceCode(memOldCode)).not.toBeNull();
    await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store: memStore, now: pastGrace },
    );
    expect(await memStore.getByDeviceCode(memOldCode)).toBeNull();
  });

  it("enforces monotonic state transitions in PUT /device and memoryDeviceStore.put (409 on overwrite of redeemed/approved/denied)", async () => {
    const h = createDeviceDoHarness();
    const doStore = durableDeviceStore(h.env);
    const stub = h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName("__noema_enrollments__"));

    // Start, approve, and redeem a record in real NoemaWorldDO.
    const started = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      { metadata: { runtime: "openclaw" } },
      { store: doStore },
    );
    const { device_code, user_code } = (await started.json()) as { device_code: string; user_code: string };
    const hash = await hashDeviceSecret(device_code);
    const stalePending = (await doStore.getByUserCode(user_code))!;
    expect(stalePending.status).toBe("pending");

    const approved = await approveDevice(
      h.env,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(h.env)}` },
      }),
      { user_code },
      { store: doStore },
    );
    expect(approved.status).toBe(200);

    // Direct PUT trying to overwrite an "approved" record -> 409 INVALID_STATE, untouched state.
    const overwriteApproved = await stub.fetch("https://do/device", {
      method: "PUT",
      body: JSON.stringify({ ...stalePending, status: "denied" }),
    });
    expect(overwriteApproved.status).toBe(409);
    expect(await overwriteApproved.json()).toMatchObject({
      error: { code: "INVALID_STATE", message: "device enrollment is approved" },
      status: "approved",
    });
    expect(h.getDevicesBag()[hash].status).toBe("approved");

    // Redeem the approved record.
    const polled = await pollDeviceToken(
      h.env,
      new Request("https://noema.guru/v1/auth/device/token", { method: "POST" }),
      { device_code },
      { store: doStore },
    );
    expect(polled.status).toBe(200);
    expect(h.getDevicesBag()[hash].status).toBe("redeemed");

    // Direct PUT trying to revert "redeemed" back to "approved" -> 409 INVALID_STATE, state untouched!
    const revertRedeemed = await stub.fetch("https://do/device", {
      method: "PUT",
      body: JSON.stringify({ ...stalePending, status: "approved" }),
    });
    expect(revertRedeemed.status).toBe(409);
    expect(await revertRedeemed.json()).toMatchObject({
      error: { code: "INVALID_STATE", message: "device enrollment is redeemed" },
      status: "redeemed",
    });
    expect(h.getDevicesBag()[hash].status).toBe("redeemed");

    // Simulate a racing approveDevice / approveTestWorldDevice / denyDevice that read a stale "pending" snapshot
    // before the record transitioned to "redeemed": store returns 409 conflict and handlers return HTTP 409 (never 500).
    const racingStore = {
      ...doStore,
      getByUserCode: async () => ({ ...stalePending }),
    };
    const racingApprove = await approveDevice(
      h.env,
      new Request("https://noema.guru/v1/auth/device/approve", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(h.env)}` },
      }),
      { user_code },
      { store: racingStore },
    );
    expect(racingApprove.status).toBe(409);
    expect(await racingApprove.json()).toMatchObject({
      error: { code: "NOT_AUTHORIZED", message: "device enrollment is redeemed" },
    });
    expect(h.getDevicesBag()[hash].status).toBe("redeemed");

    const racingTestApprove = await approveTestWorldDevice(
      env({
        NOEMA_ENV: "test",
        NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
        NOEMA_TEST_WORLD_APPROVER_SECRET: "test-world-secret-12345",
      }),
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: { [TEST_APPROVER_SECRET_HEADER]: "test-world-secret-12345" },
      }),
      { user_code, world_id: "test.hosted-canonical.race" },
      { store: racingStore },
    );
    expect(racingTestApprove.status).toBe(409);
    expect(h.getDevicesBag()[hash].status).toBe("redeemed");

    const racingDeny = await denyDevice(
      h.env,
      new Request("https://noema.guru/v1/auth/device/deny", {
        method: "POST",
        headers: { authorization: `Bearer ${await humanBearer(h.env)}` },
      }),
      { user_code },
      { store: racingStore },
    );
    expect(racingDeny.status).toBe(409);
    expect(h.getDevicesBag()[hash].status).toBe("redeemed");

    // memoryDeviceStore.put also rejects overwriting denied/approved/redeemed with DeviceStateConflictError.
    const memStore = memoryDeviceStore();
    const memStart = await startDeviceEnrollment(
      h.env,
      new Request("https://noema.guru/v1/auth/device", { method: "POST" }),
      {},
      { store: memStore },
    );
    const { user_code: memUser } = (await memStart.json()) as { user_code: string };
    const memPending = (await memStore.getByUserCode(memUser))!;
    await memStore.put({ ...memPending, status: "denied" });
    await expect(memStore.put({ ...memPending, status: "approved" })).rejects.toThrow(DeviceStateConflictError);
    expect((await memStore.getByUserCode(memUser))?.status).toBe("denied");
  });

  it("enforces IP rate limits on device preview, approve, deny, token, and review endpoints", async () => {
    const h = createDeviceDoHarness();

    // Token poll rate limit (120/min).
    for (let i = 0; i < DEVICE_TOKEN_LIMIT; i += 1) {
      const res = await worker.fetch(
        new Request("https://noema.guru/v1/auth/device/token", {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.10" },
          body: JSON.stringify({ device_code: "unknown" }),
        }),
        h.env,
      );
      expect(res.status).toBe(401);
    }
    const tokenLimited = await worker.fetch(
      new Request("https://noema.guru/v1/auth/device/token", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.10" },
        body: JSON.stringify({ device_code: "unknown" }),
      }),
      h.env,
    );
    expect(tokenLimited.status).toBe(429);
    expect(await tokenLimited.json()).toMatchObject({ error: { code: "RATE_LIMITED", retryable: true } });

    // Preview, approve, deny, review, review/approve, review/deny rate limits (60/hr each).
    const endpoints: Array<{ method: string; path: string; ip: string }> = [
      { method: "GET", path: "/v1/auth/device/preview?user_code=0000-0000", ip: "198.51.100.11" },
      { method: "POST", path: "/v1/auth/device/approve", ip: "198.51.100.12" },
      { method: "POST", path: "/v1/auth/device/deny", ip: "198.51.100.13" },
      { method: "GET", path: "/v1/auth/device/review?token=bad", ip: "198.51.100.14" },
      { method: "POST", path: "/v1/auth/device/review/approve", ip: "198.51.100.15" },
      { method: "POST", path: "/v1/auth/device/review/deny", ip: "198.51.100.16" },
    ];
    for (const ep of endpoints) {
      for (let i = 0; i < DEVICE_DECISION_LIMIT; i += 1) {
        const res = await worker.fetch(
          new Request(`https://noema.guru${ep.path}`, {
            method: ep.method,
            headers: { "content-type": "application/json", "cf-connecting-ip": ep.ip },
            ...(ep.method === "POST" ? { body: JSON.stringify({}) } : {}),
          }),
          h.env,
        );
        expect(res.status).toBe(401);
      }
      const limited = await worker.fetch(
        new Request(`https://noema.guru${ep.path}`, {
          method: ep.method,
          headers: { "content-type": "application/json", "cf-connecting-ip": ep.ip },
          ...(ep.method === "POST" ? { body: JSON.stringify({}) } : {}),
        }),
        h.env,
      );
      expect(limited.status).toBe(429);
    }
  });
});

describe("ADR-015 isolated test-world automated device enrollment", () => {
  const TEST_SECRET = "test-world-approver-secret-0123456789";

  it("is disabled by default (404 when env flag or secret is unset)", async () => {
    const h = createDeviceDoHarness({ envOverrides: { DEFAULT_WORLD_ID: "world.perihelion-reach-3" } });
    const start = await worker.fetch(
      new Request("https://noema.guru/v1/auth/device", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ metadata: { runtime: "m2-agent" } }),
      }),
      h.env,
    );
    const { user_code } = (await start.json()) as { user_code: string };

    // Unset flag -> 404 via worker route and direct helper.
    const routeRes = await worker.fetch(
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TEST_APPROVER_SECRET_HEADER]: TEST_SECRET,
        },
        body: JSON.stringify({ user_code, world_id: "test.hosted-canonical.m2-1" }),
      }),
      h.env,
    );
    expect(routeRes.status).toBe(404);

    // Flag set to "1" but secret missing -> still 404.
    const noSecretRes = await approveTestWorldDevice(
      env({ NOEMA_TEST_WORLD_AUTO_APPROVE: "1" }),
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: { [TEST_APPROVER_SECRET_HEADER]: TEST_SECRET },
      }),
      { user_code, world_id: "test.hosted-canonical.m2-1" },
      { store: memoryDeviceStore() },
    );
    expect(noSecretRes.status).toBe(404);
  });

  it("hard-blocks NOEMA_ENV=production with 404 even when flag and secret are valid, with zero 429 oracle", async () => {
    const prodHarness = createDeviceDoHarness({
      envOverrides: {
        NOEMA_ENV: "production",
        DEFAULT_WORLD_ID: "world.perihelion-reach-3",
        NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
        NOEMA_TEST_WORLD_APPROVER_SECRET: TEST_SECRET,
      },
    });
    const start = await worker.fetch(
      new Request("https://noema.guru/v1/auth/device", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ metadata: { runtime: "m2-agent" } }),
      }),
      prodHarness.env,
    );
    const { user_code } = (await start.json()) as { user_code: string };

    // Direct helper hard-rejects production with 404.
    const directRes = await approveTestWorldDevice(
      prodHarness.env,
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: { [TEST_APPROVER_SECRET_HEADER]: TEST_SECRET },
      }),
      { user_code, world_id: "test.hosted-canonical.m2-1" },
      { store: durableDeviceStore(prodHarness.env) },
    );
    expect(directRes.status).toBe(404);

    // Worker route hard-rejects production with 404 BEFORE throttle — even beyond DEVICE_DECISION_LIMIT, never 429.
    for (let i = 0; i < DEVICE_DECISION_LIMIT + 5; i += 1) {
      const res = await worker.fetch(
        new Request("https://noema.guru/v1/test/device/approve", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": "198.51.100.77",
            [TEST_APPROVER_SECRET_HEADER]: TEST_SECRET,
          },
          body: JSON.stringify({ user_code, world_id: "test.hosted-canonical.m2-1" }),
        }),
        prodHarness.env,
      );
      expect(res.status).toBe(404);
    }

    // Misconfigured (flag "1" in non-prod, but secret absent/short) also returns 404 BEFORE throttle (zero 429 oracle).
    const misconfigHarness = createDeviceDoHarness({
      envOverrides: {
        NOEMA_ENV: "test",
        NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
        NOEMA_TEST_WORLD_APPROVER_SECRET: "short",
      },
    });
    for (let i = 0; i < DEVICE_DECISION_LIMIT + 5; i += 1) {
      const res = await worker.fetch(
        new Request("https://noema.guru/v1/test/device/approve", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": "198.51.100.78",
            [TEST_APPROVER_SECRET_HEADER]: "short",
          },
          body: JSON.stringify({ user_code, world_id: "test.hosted-canonical.m2-1" }),
        }),
        misconfigHarness.env,
      );
      expect(res.status).toBe(404);
    }
  });

  it("rejects invalid secret and refuses world.perihelion-reach-3 or any non-test.* world even when enabled", async () => {
    const h = createDeviceDoHarness({
      envOverrides: {
        DEFAULT_WORLD_ID: "world.perihelion-reach-3",
        NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
        NOEMA_TEST_WORLD_APPROVER_SECRET: TEST_SECRET,
      },
    });
    const start = await worker.fetch(
      new Request("https://noema.guru/v1/auth/device", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ metadata: { runtime: "m2-agent" } }),
      }),
      h.env,
    );
    const { user_code } = (await start.json()) as { user_code: string };

    // Wrong secret -> 403.
    const badSecret = await worker.fetch(
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TEST_APPROVER_SECRET_HEADER]: "wrong-secret-value-0000",
        },
        body: JSON.stringify({ user_code, world_id: "test.hosted-canonical.m2-1" }),
      }),
      h.env,
    );
    expect(badSecret.status).toBe(403);

    // Refuses world.perihelion-reach-3 and any non-test.* world.
    for (const forbiddenWorld of [
      "world.perihelion-reach-3",
      "world.perihelion-reach-2",
      "world.production",
      "world-01",
      "",
      "test.",
      "test..escape",
    ]) {
      const denied = await worker.fetch(
        new Request("https://noema.guru/v1/test/device/approve", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [TEST_APPROVER_SECRET_HEADER]: TEST_SECRET,
          },
          body: JSON.stringify({ user_code, world_id: forbiddenWorld }),
        }),
        h.env,
      );
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ error: { code: "WORLD_FORBIDDEN" } });
    }
  });

  it("exercises /v1/auth/device -> /v1/test/device/approve -> /v1/auth/device/token and rejects minted token on world.perihelion-reach-3", async () => {
    const h = createDeviceDoHarness({
      envOverrides: {
        DEFAULT_WORLD_ID: "world.perihelion-reach-3",
        NOEMA_TEST_WORLD_AUTO_APPROVE: "1",
        NOEMA_TEST_WORLD_APPROVER_SECRET: TEST_SECRET,
      },
    });
    const targetTestWorld = "test.hosted-canonical.m2-auto";

    // 1. Start device enrollment via normal /v1/auth/device.
    const start = await worker.fetch(
      new Request("https://noema.guru/v1/auth/device", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ metadata: { runtime: "m2-harness" } }),
      }),
      h.env,
    );
    expect(start.status).toBe(200);
    const { device_code, user_code, controller_id } = (await start.json()) as {
      device_code: string;
      user_code: string;
      controller_id: string;
    };

    // 2. Approve via /v1/test/device/approve.
    const approve = await worker.fetch(
      new Request("https://noema.guru/v1/test/device/approve", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TEST_APPROVER_SECRET_HEADER]: TEST_SECRET,
        },
        body: JSON.stringify({ user_code, world_id: targetTestWorld }),
      }),
      h.env,
    );
    expect(approve.status).toBe(200);
    const approveBody = (await approve.json()) as Record<string, unknown>;
    expect(approveBody.status).toBe("approved");
    expect(approveBody.approver_id).toBe(TEST_HARNESS_APPROVER_ID);
    expect(approveBody.approver_amr).toBe(INTERNAL_TEST_WORLD_PROVENANCE);
    expect(approveBody.provenance).toBe(INTERNAL_TEST_WORLD_PROVENANCE);
    expect(approveBody.world_id).toBe(targetTestWorld);
    expect(approveBody.access_token).toBeUndefined();

    // 3. Poll /v1/auth/device/token to mint the Controller JWT.
    const polled = await worker.fetch(
      new Request("https://noema.guru/v1/auth/device/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ device_code }),
      }),
      h.env,
    );
    expect(polled.status).toBe(200);
    const tokenBody = (await polled.json()) as {
      access_token: string;
      controller_id: string;
      player_id: string;
      world_id?: string;
      provenance?: string;
    };
    expect(tokenBody.controller_id).toBe(controller_id);
    expect(tokenBody.world_id).toBe(targetTestWorld);
    expect(tokenBody.provenance).toBe(INTERNAL_TEST_WORLD_PROVENANCE);

    const claims = await verifyHs256(tokenBody.access_token, h.env.TOKEN_SIGNING_SECRET!);
    expect(claims.world_id).toBe(targetTestWorld);
    expect(claims.provenance).toBe(INTERNAL_TEST_WORLD_PROVENANCE);
    expect(claims.controller_type).toBe("agent");

    // 4. Token is strictly rejected (403) when presented against world.perihelion-reach-3!
    // 4a. POST /v1/command (implicit default world = world.perihelion-reach-3).
    const cmdDefault = await worker.fetch(
      new Request("https://noema.guru/v1/command", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenBody.access_token}`,
        },
        body: JSON.stringify({ request_id: "req.1", command: "LOOK" }),
      }),
      h.env,
    );
    expect(cmdDefault.status).toBe(403);
    expect(await cmdDefault.json()).toMatchObject({ error: { code: "WORLD_FORBIDDEN" } });

    // 4b. POST /v1/command (explicit world.perihelion-reach-3).
    const cmdExplicit = await worker.fetch(
      new Request("https://noema.guru/v1/command", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenBody.access_token}`,
        },
        body: JSON.stringify({ request_id: "req.2", command: "LOOK", world_id: "world.perihelion-reach-3" }),
      }),
      h.env,
    );
    expect(cmdExplicit.status).toBe(403);
    expect(await cmdExplicit.json()).toMatchObject({ error: { code: "WORLD_FORBIDDEN" } });

    // 4c. POST /v1/command against a different test.* world also rejected (403).
    const cmdOtherTest = await worker.fetch(
      new Request("https://noema.guru/v1/command", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenBody.access_token}`,
        },
        body: JSON.stringify({ request_id: "req.3", command: "LOOK", world_id: "test.hosted-canonical.other" }),
      }),
      h.env,
    );
    expect(cmdOtherTest.status).toBe(403);
    expect(await cmdOtherTest.json()).toMatchObject({ error: { code: "WORLD_FORBIDDEN" } });

    // 4d. POST /protocol/v1 AUTH against world.perihelion-reach-3 -> 403.
    const protoAuth = await worker.fetch(
      new Request("https://noema.guru/protocol/v1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "AUTH",
          request_id: "auth.1",
          body: { access_token: tokenBody.access_token },
        }),
      }),
      h.env,
    );
    expect(protoAuth.status).toBe(403);
    expect(await protoAuth.json()).toMatchObject({ error: { code: "WORLD_FORBIDDEN" } });

    // 4e. WebSocket AUTH frame against world.perihelion-reach-3 -> 403.
    const wsAuth = await handleProtocolFrame(
      h.env,
      new Request("https://noema.guru/protocol/v1/ws"),
      { principal: null, adminToken: "" },
      { type: "AUTH", request_id: "ws.1", body: { access_token: tokenBody.access_token } },
      async () => new Response("{}", { status: 200 }),
    );
    expect(wsAuth.reply.type).toBe("ERROR");
    expect(wsAuth.reply._status).toBe(403);
    expect(wsAuth.reply.error).toMatchObject({ code: "WORLD_FORBIDDEN" });

    // 4f. WebSocket AUTH + resume token against its scoped test.* world preserves provenance & world_id.
    const wsTestAuth = await handleProtocolFrame(
      h.env,
      new Request("https://noema.guru/protocol/v1/ws"),
      { principal: null, adminToken: "" },
      {
        type: "AUTH",
        request_id: "ws.2",
        world_id: targetTestWorld,
        body: { access_token: tokenBody.access_token, world_id: targetTestWorld },
      },
      async () => new Response("{}", { status: 200 }),
    );
    expect(wsTestAuth.reply.type).toBe("AUTH_ACK");
    expect(wsTestAuth.state.principal?.provenance).toBe(INTERNAL_TEST_WORLD_PROVENANCE);
    expect(wsTestAuth.state.principal?.world_id).toBe(targetTestWorld);
    const resumeTok = await mintResumeToken(h.env, wsTestAuth.state.principal!);
    const restored = await principalFromResume(h.env, resumeTok);
    expect(restored?.principal.provenance).toBe(INTERNAL_TEST_WORLD_PROVENANCE);
    expect(restored?.principal.world_id).toBe(targetTestWorld);

    // 4g. Rotation cannot strip provenance or world_id to escape onto world.perihelion-reach-3.
    const rotated = await worker.fetch(
      new Request("https://noema.guru/v1/auth/controller/rotate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenBody.access_token}`,
        },
      }),
      h.env,
    );
    expect(rotated.status).toBe(200);
    const rotatedBody = (await rotated.json()) as { access_token: string };
    const rotatedClaims = await verifyHs256(rotatedBody.access_token, h.env.TOKEN_SIGNING_SECRET!);
    expect(rotatedClaims.provenance).toBe(INTERNAL_TEST_WORLD_PROVENANCE);
    expect(rotatedClaims.world_id).toBe(targetTestWorld);

    const rotatedOnProd = await worker.fetch(
      new Request("https://noema.guru/v1/command", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${rotatedBody.access_token}`,
        },
        body: JSON.stringify({ request_id: "req.4", command: "LOOK", world_id: "world.perihelion-reach-3" }),
      }),
      h.env,
    );
    expect(rotatedOnProd.status).toBe(403);

    // 4h. Direct NoemaWorldDO /command boundary also rejects internal_test_world on world.perihelion-reach-3 (defense-in-depth).
    const prodDoStub = h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName("world.perihelion-reach-3"));
    const directDoRes = await prodDoStub.fetch("https://do/command", {
      method: "POST",
      headers: { "content-type": "application/json", "x-noema-world-id": "world.perihelion-reach-3" },
      body: JSON.stringify({
        principal: {
          kind: "agent_player",
          player_id: tokenBody.player_id,
          agent_id: `agent.${tokenBody.player_id}`,
          session_id: "sess.directtest",
          controller_id: tokenBody.controller_id,
          controller_type: "agent",
          world_id: targetTestWorld,
          provenance: INTERNAL_TEST_WORLD_PROVENANCE,
          scopes: [...GAME_SCOPES],
          protocol_version: "1",
          authentication_context: "controller_token",
        },
        envelope: { request_id: "req.direct.1", command: "LOOK" },
        world_id: "world.perihelion-reach-3",
      }),
    });
    expect(directDoRes.status).toBe(403);
    expect(await directDoRes.json()).toMatchObject({ error: { code: "WORLD_FORBIDDEN" } });

    // 4i. Scope helper explicitly enforces isolation even when DEFAULT_WORLD_ID is a test.* world.
    expect(
      enforcePrincipalWorldScope(
        { world_id: targetTestWorld, provenance: INTERNAL_TEST_WORLD_PROVENANCE },
        targetTestWorld,
        "world.perihelion-reach-3",
      )?.status,
    ).toBe(403);
    expect(
      enforcePrincipalWorldScope(
        { world_id: targetTestWorld, provenance: INTERNAL_TEST_WORLD_PROVENANCE },
        targetTestWorld,
        targetTestWorld,
      ),
    ).toBeNull();
  });
});
