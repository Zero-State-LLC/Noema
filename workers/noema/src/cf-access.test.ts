import { describe, expect, it, vi } from "vitest";
import { buildVerifiedAdminRequest, verifyCfAccessAdmin } from "./cf-access";

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeJson(obj: unknown): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

async function makeSignedJwt(
  privateKey: CryptoKey,
  kid: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const headerB64 = encodeJson({ alg: "RS256", typ: "JWT", kid });
  const payloadB64 = encodeJson(payload);
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, data));
  return `${headerB64}.${payloadB64}.${toBase64Url(sig)}`;
}

describe("Cloudflare Access Admin JWT verification (cf-access.ts)", () => {
  it("verifies a valid RS256 Access JWT for an allowlisted admin email", async () => {
    const pair = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;

    const publicJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
    const kid = "test-kid-1";
    const nowSec = 1_700_000_000;
    const jwt = await makeSignedJwt(pair.privateKey, kid, {
      iss: "https://zero-state.cloudflareaccess.com",
      aud: ["aud-noema-admin-123"],
      email: "Admin@ZeroState.com",
      sub: "user-sub-1",
      iat: nowSec - 10,
      exp: nowSec + 300,
      jti: "evt-999",
    });

    const req = new Request("https://noema.guru/admin/studies", {
      headers: { "Cf-Access-Jwt-Assertion": jwt },
    });

    const res = await verifyCfAccessAdmin(
      req,
      {
        CF_ACCESS_TEAM_DOMAIN: "zero-state.cloudflareaccess.com",
        CF_ACCESS_AUD: "aud-noema-admin-123",
        ADMIN_ALLOWLIST_EMAILS: "admin@zerostate.com,ops@zerostate.com",
      },
      {
        nowSec,
        fetchJwks: async () => ({ keys: [{ ...publicJwk, kid }] }),
      },
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.email).toBe("admin@zerostate.com");
      expect(res.authEventId).toBe("cf-access:evt-999");
    }
  });

  it("rejects non-allowlisted emails with 403 CF_ACCESS_NOT_ALLOWLISTED", async () => {
    const pair = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;

    const publicJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
    const kid = "test-kid-2";
    const nowSec = 1_700_000_000;
    const jwt = await makeSignedJwt(pair.privateKey, kid, {
      iss: "https://zero-state.cloudflareaccess.com",
      aud: ["aud-noema-admin-123"],
      email: "outsider@example.com",
      sub: "user-sub-2",
      iat: nowSec - 10,
      exp: nowSec + 300,
    });

    const req = new Request("https://noema.guru/admin/studies", {
      headers: { "Cf-Access-Jwt-Assertion": jwt },
    });

    const res = await verifyCfAccessAdmin(
      req,
      {
        CF_ACCESS_TEAM_DOMAIN: "zero-state.cloudflareaccess.com",
        CF_ACCESS_AUD: "aud-noema-admin-123",
        ADMIN_ALLOWLIST_EMAILS: "admin@zerostate.com",
      },
      {
        nowSec,
        fetchJwks: async () => ({ keys: [{ ...publicJwk, kid }] }),
      },
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(403);
      expect(res.code).toBe("CF_ACCESS_NOT_ALLOWLISTED");
    }
  });

  it("fails closed when missing header or unconfigured", async () => {
    const req = new Request("https://noema.guru/admin/studies");
    const uncfg = await verifyCfAccessAdmin(req, {});
    expect(uncfg.ok).toBe(false);
    if (!uncfg.ok) expect(uncfg.code).toBe("CF_ACCESS_NOT_CONFIGURED");

    const missing = await verifyCfAccessAdmin(req, {
      CF_ACCESS_TEAM_DOMAIN: "zero-state.cloudflareaccess.com",
      CF_ACCESS_AUD: "aud-123",
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("CF_ACCESS_TOKEN_MISSING");
  });

  it("rejects tokens with future nbf (not-before) timestamp", async () => {
    const pair = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;

    const publicJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
    const kid = "test-kid-nbf";
    const nowSec = 1_700_000_000;
    const jwt = await makeSignedJwt(pair.privateKey, kid, {
      iss: "https://zero-state.cloudflareaccess.com",
      aud: ["aud-noema-admin-123"],
      email: "admin@zerostate.com",
      sub: "user-sub-3",
      iat: nowSec,
      nbf: nowSec + 3600,
      exp: nowSec + 7200,
    });

    const req = new Request("https://noema.guru/admin/studies", {
      headers: { "Cf-Access-Jwt-Assertion": jwt },
    });

    const res = await verifyCfAccessAdmin(
      req,
      {
        CF_ACCESS_TEAM_DOMAIN: "zero-state.cloudflareaccess.com",
        CF_ACCESS_AUD: "aud-noema-admin-123",
        ADMIN_ALLOWLIST_EMAILS: "admin@zerostate.com",
      },
      {
        nowSec,
        fetchJwks: async () => ({ keys: [{ ...publicJwk, kid }] }),
      },
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(401);
      expect(res.code).toBe("CF_ACCESS_TOKEN_NOT_YET_VALID");
    }
  });

  it("buildVerifiedAdminRequest strips spoofed X-Noema-Admin-* headers and injects verified identity", async () => {
    const pair = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;

    const publicJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
    const kid = "test-kid-hdr";
    const nowSec = 1_700_000_000;
    const jwt = await makeSignedJwt(pair.privateKey, kid, {
      iss: "https://zero-state.cloudflareaccess.com",
      aud: ["aud-noema-admin-123"],
      email: "admin@zerostate.com",
      sub: "user-sub-4",
      iat: nowSec - 5,
      exp: nowSec + 300,
      jti: "evt-hdr-1",
    });

    const req = new Request("https://noema.guru/api/admin/studies/study-1/invites", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": jwt,
        "X-Noema-Admin-Actor": "spoofed@evil.example",
        "X-Noema-Admin-Auth-Event": "spoofed-evt",
      },
    });

    const res = await buildVerifiedAdminRequest(
      req,
      {
        CF_ACCESS_TEAM_DOMAIN: "zero-state.cloudflareaccess.com",
        CF_ACCESS_AUD: "aud-noema-admin-123",
        ADMIN_ALLOWLIST_EMAILS: "admin@zerostate.com",
      },
      {
        nowSec,
        fetchJwks: async () => ({ keys: [{ ...publicJwk, kid }] }),
      },
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.request.headers.get("X-Noema-Admin-Actor")).toBe("admin@zerostate.com");
      expect(res.request.headers.get("X-Noema-Admin-Auth-Event")).toBe("cf-access:evt-hdr-1");
    }
  });
});

import { ADMIN_OPERATOR_EMAIL, exchangeAdminAccess, operatorIdForEmail, resolveAdmin } from "./admin-auth";
import type { Env } from "./types";

it("exchanges only same-origin, signed and allowlisted Admin identities with bounded lifetime", async () => {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256",
  }, true, ["sign", "verify"]) as CryptoKeyPair;
  const key = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const env = { NOEMA_ENV: "production", TOKEN_SIGNING_SECRET: "test-only-admin-key",
    CF_ACCESS_TEAM_DOMAIN: "test-admin.cloudflareaccess.com", CF_ACCESS_AUD: "test-admin-aud" } as Env;
  const origin = "https://noema.guru";
  const claims = {
    iss: "https://test-admin.cloudflareaccess.com",
    aud: "test-admin-aud",
    email: ADMIN_OPERATOR_EMAIL, exp: Math.floor(Date.now() / 1000) + 120,
  };
  const exchange = async (changes = {}, source = origin, signed = true) => {
    const headers = new Headers({ Origin: source, "X-Noema-Admin": "session", "Cf-Access-Authenticated-User-Email": ADMIN_OPERATOR_EMAIL });
    if (signed) headers.set("Cf-Access-Jwt-Assertion", await makeSignedJwt(pair.privateKey, "test", { ...claims, ...changes }));
    return exchangeAdminAccess(new Request(origin + "/admin/access-session", { method: "POST", headers }), env);
  };
  vi.stubGlobal("fetch", async () => Response.json({ keys: [{ ...key, kid: "test" }] }));
  try {
    expect((await exchange({}, "https://other.test")).status).toBe(403);
    expect((await exchange({}, origin, false)).status).toBe(401);
    expect((await exchange({ aud: "other" })).status).toBe(401);
    expect((await exchange({ exp: 1 })).status).toBe(401);
    expect((await exchange({ email: "other@example.org" })).status).toBe(403);
    const response = await exchange();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const session = await response.json() as { access_token: string; expires_in: number };
    expect(session.expires_in).toBeLessThanOrEqual(120);
    expect(await resolveAdmin(new Request(origin, { headers: { Authorization: "Bearer " + session.access_token } }), env))
      .toMatchObject({ authentication_context: "cloudflare_access", operator_id: await operatorIdForEmail(ADMIN_OPERATOR_EMAIL) });
  } finally {
    vi.unstubAllGlobals();
  }
});
