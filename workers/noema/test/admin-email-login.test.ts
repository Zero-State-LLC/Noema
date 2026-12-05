import { describe, expect, it } from "vitest";
import { adminCallbackHtml, adminHtml, adminLoginHtml } from "../src/admin";
import {
  ADMIN_AGENT_OPERATOR_EMAIL,
  ADMIN_OPERATOR_EMAIL,
  ADMIN_PARTNER_OPERATOR_EMAIL,
  GENERIC_LOGIN_MESSAGE,
  LoginThrottle,
  adminAllowlist,
  clientIp,
  consumeAdminMagicLink,
  mintAdminSession,
  normalizeEmail,
  operatorIdForEmail,
  parseAllowlist,
  requestAdminMagicLink,
  resolveAdmin,
  type AdminFetch,
} from "../src/admin-auth";
import {
  ADMIN_MAIL_SUBJECT,
  adminMagicLinkHref,
  composeAdminMail,
  renderAdminMailHtml,
} from "../src/admin-mail";
import { resolvePrincipal } from "../src/auth";
import { verifyHs256 } from "../src/jwt";
import type { Env } from "../src/types";

function env(partial: Partial<Env> = {}): Env {
  return {
    TOKEN_SIGNING_SECRET: "test-signing-secret",
    NOEMA_ENV: "production",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: "world-01",
    ADMIN_ALLOWLIST_EMAILS: "ops@example.com",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role",
    ...partial,
  } as Env;
}

describe("allowlist + throttle", () => {
  it("parses comma-separated mailboxes, trim + lowercase", () => {
    expect(parseAllowlist("  Ops@Example.COM, backup@x.io ")).toEqual([
      "ops@example.com",
      "backup@x.io",
    ]);
    expect(parseAllowlist(undefined)).toEqual([]);
    expect(parseAllowlist("")).toEqual([]);
  });

  it("always allows the hardcoded operator mailboxes", () => {
    expect(ADMIN_OPERATOR_EMAIL).toBe("zer0state@zer0state.com");
    expect(ADMIN_AGENT_OPERATOR_EMAIL).toBe("boof@agentmail.to");
    expect(ADMIN_PARTNER_OPERATOR_EMAIL).toBe("prabu.openclaw@gmail.com");
    expect(adminAllowlist(env({ ADMIN_ALLOWLIST_EMAILS: "" }))).toEqual([
      "zer0state@zer0state.com",
      "boof@agentmail.to",
      "prabu.openclaw@gmail.com",
    ]);
    expect(adminAllowlist(env())).toEqual([
      "zer0state@zer0state.com",
      "boof@agentmail.to",
      "prabu.openclaw@gmail.com",
      "ops@example.com",
    ]);
  });

  it("normalizes valid email and rejects bad shape", () => {
    expect(normalizeEmail("  Ops@Example.COM ")).toBe("ops@example.com");
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("no-at-sign")).toBeNull();
  });

  it("reads CF-Connecting-IP", () => {
    const req = new Request("https://noema.guru/v1/admin/login/request", {
      headers: { "CF-Connecting-IP": "203.0.113.9" },
    });
    expect(clientIp(req)).toBe("203.0.113.9");
    expect(clientIp(new Request("https://noema.guru/x"))).toBe("0.0.0.0");
  });

  it("allows 5 hits per key per hour then denies", () => {
    const t = new LoginThrottle();
    const now = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) expect(t.hit("ip:1.1.1.1", now)).toBe(true);
    expect(t.hit("ip:1.1.1.1", now + 1000)).toBe(false);
    expect(t.hit("ip:9.9.9.9", now)).toBe(true);
    expect(t.hit("ip:1.1.1.1", now + 3_600_001)).toBe(true);
  });

  it("exports the generic message", () => {
    expect(GENERIC_LOGIN_MESSAGE).toBe(
      "If that mailbox is authorized, a link is on the way.",
    );
  });
});

describe("admin mail render", () => {
  it("builds an /admin/callback href and privilege copy", () => {
    const href = adminMagicLinkHref("https://noema.guru", "abc+hash", "magiclink");
    expect(href).toBe(
      "https://noema.guru/admin/callback?token_hash=abc%2Bhash&type=magiclink",
    );
    const html = renderAdminMailHtml(href);
    expect(html).toContain("OPEN ADMIN");
    expect(html).toContain("Do not forward or share this message.");
    expect(html).toContain(href.replace(/&/g, "&amp;"));
    const mail = composeAdminMail(href, "zer0state@zer0state.com");
    expect(mail.subject).toBe("NOEMA Admin Access");
    expect(mail.to).toBe("zer0state@zer0state.com");
    expect(mail.text).toContain("Operator Plane");
    expect(mail.text).toContain("OPERATOR AGENT BRIEF");
    expect(mail.text).toContain("spawn a dedicated Admin agent");
    expect(mail.html + mail.text).not.toMatch(/ADMIN_OPERATOR_TOKEN|Activate Genesis|access_token|Bearer /);
  });
});

describe("requestAdminMagicLink", () => {
  it("400s on bad email", async () => {
    const res = await requestAdminMagicLink(env(), new Request("https://noema.guru/x"), {
      email: "nope",
    });
    expect(res.status).toBe(400);
  });

  it("returns the same 200 for unknown and allowlisted; only allowlisted calls otp", async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      return new Response("{}", { status: 200 });
    };
    const throttle = new LoginThrottle();
    const unknown = await requestAdminMagicLink(
      env(),
      new Request("https://noema.guru/x", { headers: { "CF-Connecting-IP": "1.1.1.1" } }),
      { email: "stranger@x.io" },
      { fetch: fetchImpl, throttle },
    );
    const known = await requestAdminMagicLink(
      env(),
      new Request("https://noema.guru/x", { headers: { "CF-Connecting-IP": "1.1.1.2" } }),
      { email: "Ops@Example.com" },
      { fetch: fetchImpl, throttle },
    );
    expect(unknown.status).toBe(200);
    expect(known.status).toBe(200);
    const unknownBody = await unknown.json();
    const knownBody = await known.json();
    expect(unknownBody).toEqual(knownBody);
    expect(knownBody).toEqual({
      ok: true,
      message: "If that mailbox is authorized, a link is on the way.",
    });
    expect(calls).toEqual(["https://example.supabase.co/auth/v1/otp"]);
  });

  it("requires an explicit email and does not default the operator mailbox", async () => {
    const calls: string[] = [];
    const res = await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "" }),
      new Request("https://noema.guru/x"),
      { email: "" },
      {
        fetch: async (url) => {
          calls.push(url);
          return new Response("{}");
        },
      },
    );
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
    const body = (await res.json()) as { error?: { message?: string } };
    expect(body.error?.message).toMatch(/email required/i);
  });

  it("does not call Supabase for a non-operator mailbox when the secret is empty", async () => {
    let called = false;
    await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "" }),
      new Request("https://noema.guru/x"),
      { email: "ops@example.com" },
      { fetch: async () => { called = true; return new Response("{}"); } },
    );
    expect(called).toBe(false);
  });

  it("429s on the sixth request from the same IP", async () => {
    const throttle = new LoginThrottle();
    const fetchImpl = async () => new Response("{}");
    for (let i = 0; i < 5; i++) {
      const res = await requestAdminMagicLink(
        env(),
        new Request("https://noema.guru/x", { headers: { "CF-Connecting-IP": "8.8.8.8" } }),
        { email: `n${i}@x.io` },
        { fetch: fetchImpl, throttle },
      );
      expect(res.status).toBe(200);
    }
    const sixth = await requestAdminMagicLink(
      env(),
      new Request("https://noema.guru/x", { headers: { "CF-Connecting-IP": "8.8.8.8" } }),
      { email: "last@x.io" },
      { fetch: fetchImpl, throttle },
    );
    expect(sixth.status).toBe(429);
    const body = (await sixth.json()) as { error: { code: string; retryable: boolean } };
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.retryable).toBe(true);
  });

  it("429s when the durable WORLD_DO throttle refuses", async () => {
    const res = await requestAdminMagicLink(
      env({
        WORLD_DO: {
          idFromName: (name: string) => name,
          get: () => ({
            fetch: async () => new Response(JSON.stringify({ allowed: false }), { status: 200 }),
          }),
        } as unknown as DurableObjectNamespace,
      }),
      new Request("https://noema.guru/x", { headers: { "CF-Connecting-IP": "203.0.113.10" } }),
      { email: "fresh@x.io" },
      { fetch: async () => new Response("{}"), throttle: new LoginThrottle() },
    );
    expect(res.status).toBe(429);
  });

  it("reads hashed_token from generate_link properties (Supabase admin shape)", async () => {
    const sent: Array<{ href: string }> = [];
    const res = await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "" }),
      new Request("https://noema.guru/x"),
      { email: ADMIN_OPERATOR_EMAIL },
      {
        fetch: async () =>
          new Response(
            JSON.stringify({
              properties: {
                hashed_token: "nested_tok",
                verification_type: "magiclink",
              },
            }),
            { status: 200 },
          ),
        sendAdmin: async (mail) => {
          sent.push(mail);
        },
      },
    );
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].href).toContain("token_hash=nested_tok");
  });

  it("worker-sends the Admin letter via generate_link when a mailer is provided", async () => {
    const calls: string[] = [];
    const sent: Array<{ to: string; subject: string; html: string; href: string }> = [];
    const fetchImpl: AdminFetch = async (url, init) => {
      calls.push(url);
      const body = JSON.parse(String(init?.body || "{}")) as { type?: string; email?: string };
      expect(body.type).toBe("magiclink");
      expect(body.email).toBe(ADMIN_OPERATOR_EMAIL);
      return new Response(
        JSON.stringify({ hashed_token: "tok_admin_1", verification_type: "magiclink" }),
        { status: 200 },
      );
    };
    const res = await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "" }),
      new Request("https://noema.guru/x"),
      { email: ADMIN_OPERATOR_EMAIL },
      {
        fetch: fetchImpl,
        sendAdmin: async (mail) => {
          sent.push(mail);
        },
      },
    );
    expect(res.status).toBe(200);
    expect(calls).toEqual(["https://example.supabase.co/auth/v1/admin/generate_link"]);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(ADMIN_OPERATOR_EMAIL);
    expect(sent[0].subject).toBe(ADMIN_MAIL_SUBJECT);
    expect(sent[0].html).toContain("OPEN ADMIN");
    expect(sent[0].html).toContain("privileged administrative access");
    expect(sent[0].href).toBe(
      "https://noema.guru/admin/callback?token_hash=tok_admin_1&type=magiclink",
    );
    expect(sent[0].html).toContain(sent[0].href.replace(/&/g, "&amp;"));
  });

  it("routes an additional allowlisted operator link to that operator", async () => {
    const sent: Array<{ to: string }> = [];
    const res = await requestAdminMagicLink(
      env(),
      new Request("https://noema.guru/x"),
      { email: "Ops@Example.com" },
      {
        throttle: new LoginThrottle(),
        fetch: async () =>
          new Response(
            JSON.stringify({ hashed_token: "tok_admin_extra", verification_type: "magiclink" }),
            { status: 200 },
          ),
        sendAdmin: async (mail) => {
          sent.push(mail);
        },
      },
    );
    expect(res.status).toBe(200);
    expect(sent.map((mail) => mail.to)).toEqual(["ops@example.com"]);
  });

  it("sends to the locked Admin-agent mailbox even when the secret is empty", async () => {
    const sent: Array<{ to: string }> = [];
    const res = await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "" }),
      new Request("https://noema.guru/x"),
      { email: ADMIN_AGENT_OPERATOR_EMAIL },
      {
        throttle: new LoginThrottle(),
        fetch: async () =>
          new Response(
            JSON.stringify({ hashed_token: "tok_admin_agent", verification_type: "magiclink" }),
            { status: 200 },
          ),
        sendAdmin: async (mail) => {
          sent.push(mail);
        },
      },
    );
    expect(res.status).toBe(200);
    expect(sent.map((mail) => mail.to)).toEqual(["boof@agentmail.to"]);
  });

  it("wires an Admin request through the real Resend adapter", async () => {
    const providerBodies: Array<Record<string, unknown>> = [];
    const res = await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "", RESEND_API_KEY: "re_test" }),
      new Request("https://noema.guru/x"),
      { email: ADMIN_OPERATOR_EMAIL },
      {
        throttle: new LoginThrottle(),
        fetch: async () =>
          new Response(JSON.stringify({ hashed_token: "adminhash", verification_type: "magiclink" }), {
            status: 200,
          }),
        mailFetch: async (input, init) => {
          expect(String(input)).toBe("https://api.resend.com/emails");
          expect(new Headers(init?.headers).get("authorization")).toBe("Bearer re_test");
          providerBodies.push(JSON.parse(String(init?.body || "{}")));
          return new Response(JSON.stringify({ id: "re-admin-1" }), {
            status: 200,
          });
        },
      },
    );
    expect(res.status).toBe(200);
    expect(providerBodies).toHaveLength(1);
    expect(providerBodies[0].tags).toEqual([{ name: "noema_message", value: "admin-magic-link" }]);
    expect(providerBodies[0].to).toEqual([ADMIN_OPERATOR_EMAIL]);
    expect(String(providerBodies[0].html)).toContain("OPEN ADMIN");
  });

  it("falls back Resend to ADMIN_MAIL without sending Supabase otp", async () => {
    const supabaseCalls: string[] = [];
    const bindingMessages: unknown[] = [];
    const res = await requestAdminMagicLink(
      env({
        ADMIN_ALLOWLIST_EMAILS: "",
        RESEND_API_KEY: "re_test",
        ADMIN_MAIL: { send: async (message) => { bindingMessages.push(message); } },
      }),
      new Request("https://noema.guru/x"),
      { email: ADMIN_OPERATOR_EMAIL },
      {
        throttle: new LoginThrottle(),
        fetch: async (url) => {
          supabaseCalls.push(url);
          return new Response(JSON.stringify({ hashed_token: "adminhash" }), { status: 200 });
        },
        mailFetch: async () =>
          new Response(JSON.stringify({ ErrorCode: 10, MessageID: "" }), { status: 422 }),
      },
    );
    expect(res.status).toBe(200);
    expect(supabaseCalls).toEqual(["https://example.supabase.co/auth/v1/admin/generate_link"]);
    expect(bindingMessages).toHaveLength(1);
  });

  it("falls back to Supabase otp when Resend fails and ADMIN_MAIL is absent", async () => {
    const supabaseCalls: string[] = [];
    const res = await requestAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "", RESEND_API_KEY: "re_test", ADMIN_MAIL: undefined }),
      new Request("https://noema.guru/x"),
      { email: ADMIN_OPERATOR_EMAIL },
      {
        throttle: new LoginThrottle(),
        fetch: async (url) => {
          supabaseCalls.push(url);
          if (url.endsWith("/admin/generate_link")) {
            return new Response(JSON.stringify({ hashed_token: "adminhash" }), { status: 200 });
          }
          return new Response("{}", { status: 200 });
        },
        mailFetch: async () =>
          new Response(JSON.stringify({ ErrorCode: 10, MessageID: "" }), { status: 422 }),
      },
    );
    expect(res.status).toBe(200);
    expect(supabaseCalls).toEqual([
      "https://example.supabase.co/auth/v1/admin/generate_link",
      "https://example.supabase.co/auth/v1/otp",
    ]);
  });

  it("still 200 if otp send fails", async () => {
    const res = await requestAdminMagicLink(
      env(),
      new Request("https://noema.guru/x"),
      { email: "ops@example.com" },
      { fetch: async () => new Response("nope", { status: 500 }) },
    );
    expect(res.status).toBe(200);
  });
});

describe("consumeAdminMagicLink", () => {
  it("mints admin-access for the hardcoded operator when the secret is empty", async () => {
    const minted = await consumeAdminMagicLink(
      env({ ADMIN_ALLOWLIST_EMAILS: "" }),
      { token_hash: "h", type: "magiclink" },
      {
        fetch: async () =>
          new Response(JSON.stringify({ user: { email: ADMIN_OPERATOR_EMAIL } }), {
            status: 200,
          }),
      },
    );
    expect(minted).not.toBeInstanceOf(Response);
    expect((minted as { role: string }).role).toBe("ADMIN");
  });

  it("400s without token_hash or code", async () => {
    const res = await consumeAdminMagicLink(env(), {});
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(400);
  });

  it("401s when verified email is not allowlisted and returns no access_token", async () => {
    const fetchImpl: AdminFetch = async () =>
      new Response(JSON.stringify({ user: { email: "stranger@x.io" } }), { status: 200 });
    const res = await consumeAdminMagicLink(
      env(),
      { token_hash: "h", type: "magiclink" },
      { fetch: fetchImpl },
    );
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(401);
    const body = (await (res as Response).json()) as {
      access_token?: string;
      refresh_token?: string;
    };
    expect(body.access_token).toBeUndefined();
    expect(body.refresh_token).toBeUndefined();
  });

  it("mints admin-access for allowlisted verify and omits supabase tokens", async () => {
    const fetchImpl: AdminFetch = async (url) => {
      expect(url).toContain("/auth/v1/verify");
      return new Response(JSON.stringify({ user: { email: "ops@example.com" } }), { status: 200 });
    };
    const minted = await consumeAdminMagicLink(
      env(),
      { token_hash: "h", type: "email" },
      { fetch: fetchImpl },
    );
    expect(minted).not.toBeInstanceOf(Response);
    const ok = minted as { access_token: string; role: string; session_id: string };
    expect(ok.role).toBe("ADMIN");
    expect(ok.session_id.startsWith("asess.")).toBe(true);
    expect("refresh_token" in ok).toBe(false);
    expect("provider_token" in ok).toBe(false);
    const claims = await verifyHs256(ok.access_token, "test-signing-secret");
    expect(claims.typ).toBe("admin-access");
    expect(claims.amr).toBe("email_magic_link");
    expect(claims.operator_id).toBe(await operatorIdForEmail("ops@example.com"));
    expect(String(claims.operator_id)).toMatch(/^op\.mail\.[a-f0-9]{16}$/);
    expect(JSON.stringify(claims)).not.toMatch(/ops@example.com/i);
  });

  it("401s when supabase verify returns 400 and returns no access_token", async () => {
    const res = await consumeAdminMagicLink(
      env(),
      { token_hash: "h", type: "magiclink" },
      { fetch: async () => new Response("expired", { status: 400 }) },
    );
    expect((res as Response).status).toBe(401);
    const body = (await (res as Response).json()) as {
      access_token?: string;
      error?: { code: string };
    };
    expect(body.access_token).toBeUndefined();
    expect(body.error?.code).toBe("NOT_AUTHORIZED");
  });

  it("502s when supabase verify fails upstream", async () => {
    const res = await consumeAdminMagicLink(
      env(),
      { token_hash: "h", type: "magiclink" },
      { fetch: async () => new Response("down", { status: 500 }) },
    );
    expect((res as Response).status).toBe(502);
  });
});

describe("admin isolation", () => {
  it("resolveAdmin accepts email-minted token and labels amr", async () => {
    const fetchImpl: AdminFetch = async () =>
      new Response(JSON.stringify({ user: { email: "ops@example.com" } }), { status: 200 });
    const minted = (await consumeAdminMagicLink(
      env(),
      { token_hash: "h", type: "magiclink" },
      { fetch: fetchImpl },
    )) as { access_token: string; session_id: string };
    const admin = await resolveAdmin(
      new Request("https://noema.guru/v1/admin/overview", {
        headers: { Authorization: `Bearer ${minted.access_token}` },
      }),
      env(),
    );
    expect(admin).not.toBeInstanceOf(Response);
    expect((admin as { authentication_context: string }).authentication_context).toBe(
      "email_magic_link",
    );
  });

  it("GET /v1/me path rejects admin-access (resolvePrincipal 401)", async () => {
    const fetchImpl: AdminFetch = async () =>
      new Response(JSON.stringify({ user: { email: "ops@example.com" } }), { status: 200 });
    const minted = (await consumeAdminMagicLink(
      env(),
      { token_hash: "h", type: "magiclink" },
      { fetch: fetchImpl },
    )) as { access_token: string };
    const me = await resolvePrincipal(
      new Request("https://noema.guru/v1/me", {
        headers: { Authorization: `Bearer ${minted.access_token}` },
      }),
      env(),
    );
    expect(me).toBeInstanceOf(Response);
    expect((me as Response).status).toBe(401);
  });

  it("CLI mint still works and resolveAdmin reports operator_token", async () => {
    const minted = await mintAdminSession(env({ ADMIN_OPERATOR_TOKEN: "op-secret-token" }), "op-secret-token");
    expect(minted).not.toBeInstanceOf(Response);
    const tok = (minted as { access_token: string }).access_token;
    const admin = await resolveAdmin(
      new Request("https://noema.guru/v1/admin/overview", {
        headers: { Authorization: `Bearer ${tok}` },
      }),
      env(),
    );
    expect((admin as { authentication_context: string }).authentication_context).toBe(
      "operator_token",
    );
    expect((admin as { operator_id: string }).operator_id).toBe("op.token");
  });
});

describe("admin login HTML", () => {
  it("splits live players and system actors", async () => {
    const html = adminHtml();
    expect(html).toContain('id="live-player-list"');
    expect(html).toContain('id="system-actor-list"');
    expect(html).toMatch(/Live players/);
    expect(html).toMatch(/System actors/);
  });

  it("Watch agents is per-operator and jumps after agent mint", () => {
    const html = adminHtml();
    expect(html).toContain('id="agent-watch"');
    expect(html).toContain("showAgentWatch");
    expect(html).toMatch(/agents you minted or enrolled/i);
    expect(html).toContain('id="world-key"');
    expect(html).toContain("<summary>Key</summary>");
    expect(html).toContain('id="awatch-phosphor"');
    expect(html).toContain('id="awatch-mode-pixel"');
    expect(html).toContain(">PIXEL</button>");
    expect(html).toMatch(/Sketch/);
    expect(html).toContain("NoemaAdminPhosphor");
    expect(html).toContain("phosphorSnapshotFromOperatorWatch");
    expect(html).toContain("followOperatorWatch");
    expect(html).toContain('id="awatch-agents"');
    expect(html).toContain('id="awatch-follow-all"');
    expect(html).toContain("All agents");
    expect(html).toContain("awatch-roster");
    expect(html).toContain("NoemaAdminPhosphorPick");
    expect(html).toContain('#awatch-sites .awatch-pick[aria-pressed="true"]');
    expect(html).toContain(".awatch-phos{position:relative;z-index:1}");
    expect(html).not.toContain("legend.png");
  });

  it("offers close incident without reseed", () => {
    const html = adminHtml();
    expect(html).toContain('id="life-close"');
    expect(html).toMatch(/Close incident/);
    expect(html).toMatch(/without reseeding|does not reseed/i);
    expect(html).toContain('id="life-recover"');
    expect(html).toMatch(/Recover world/);
    expect(html).toMatch(/live Durable Object snapshot|first canonical head/i);
  });

  it("does not assign attention messages or actor labels via unescaped innerHTML", () => {
    const html = adminHtml();
    expect(html).not.toMatch(/li\.innerHTML\s*=\s*"<strong>"\s*\+\s*\(m\.message/);
    expect(html).not.toMatch(/li\.innerHTML\s*=\s*"<strong>"\s*\+\s*label/);
    expect(html).toMatch(/strong\.textContent\s*=\s*strongText/);
    expect(html).toMatch(/pairLi\(m\.message,\s*m\.level\)/);
    expect(html).toContain('pairLi(label, row.player_id, "actor")');
    expect(html).toContain("details.textContent = presence");
    expect(html).toContain("status.textContent = (isPublic");
  });

  it("escapes genesis preview fields before assigning innerHTML", () => {
    const html = adminHtml();
    expect(html).not.toMatch(/\$\("g-preview-body"\)\.innerHTML/);
    expect(html).toMatch(/g-preview-body/);
    expect(html).toMatch(/body\.replaceChildren\(\)/);
    expect(html).toMatch(/th\.character/);
    expect(html).toMatch(/textContent/);
  });

  it("is email-only and locked to the operator mailbox", () => {
    const html = adminLoginHtml();
    expect(html).toContain('id="email"');
    expect(html).toContain("zer0state@zer0state.com");
    expect(html).toContain("/v1/admin/login/request");
    expect(html).not.toContain("admin_token");
    expect(html).not.toContain("Operator token");
    expect(html.toLowerCase()).toContain("not a player");
  });

  it("shows a generic notice when error=1", () => {
    const html = adminLoginHtml();
    expect(html).toContain('get("error")');
    expect(html).toContain("expired or invalid");
    expect(html).not.toContain("token_hash");
    expect(html).not.toContain("refresh_token");
  });

  it("shares semantic tokens as an operator register, not PLAY fantasy", () => {
    const html = adminHtml();
    const login = adminLoginHtml();
    for (const page of [html, login]) {
      expect(page).toContain("--color-state-warning");
      expect(page).toContain("--operator-accent:var(--color-state-warning)");
      expect(page).toContain(":focus-visible{outline:2px solid var(--color-border-focus)");
      expect(page).toContain('href="#admin-main"');
      expect(page).toContain("prefers-reduced-motion");
      expect(page).toContain("OPERATOR");
      expect(page).not.toContain("var(--copper)");
      expect(page).not.toContain("--copper:");
      expect(page).not.toContain("NOEMA // PERIHELION");
      expect(page).not.toContain("AVAILABLE HERE");
      expect(page).not.toContain('id="cmd"');
      expect(page).not.toContain("TOKEN_SIGNING_SECRET");
      expect(page).not.toContain("ADMIN_OPERATOR_TOKEN");
      expect(page).not.toMatch(/Bearer [A-Za-z0-9._-]{20,}/);
    }
    expect(html).toContain('id="overview"');
    expect(html).toContain('id="kv-world"');
    expect(html).toContain('id="genesis"');
    expect(html).toContain("canonical_head");
    expect(html).toContain("Health");
    expect(html).toContain("Head present");
    expect(html).toContain("Genesis ID");
    expect(html).toContain("ADMIN / operations");
    expect(html).toContain("Keep the world legible.");
  });

  it("callback posts token_hash to consume", () => {
    const html = adminCallbackHtml();
    expect(html).toContain("/v1/admin/login/consume");
    expect(html).toContain("token_hash");
    expect(html).toContain("location.hash");
    expect(html).toContain("noema.admin.token");
    expect(html).toContain("/admin/login?error=1");
    expect(html).not.toContain("refresh_token");
    expect(html).not.toContain("provider_token");
  });
});
