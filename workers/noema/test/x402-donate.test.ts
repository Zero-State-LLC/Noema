/**
 * x402 donate surface: the paid `POST /v1/donate` route and the human `/donate`
 * page. Plan is PR #937 on branch `docs/x402-machine-action-monetization`, step 0
 * (humans before metering); the path is named, not linked, because that file is not
 * on `main` and a relative link would dangle.
 *
 * The five things under test are the ones the plan calls hard, in this order:
 * unpaid ⇒ 402 with a decodable challenge; paid ⇒ 2xx with a settlement header;
 * `X402_ENABLED` off ⇒ the path behaves exactly as it did before this file
 * existed; an unclassifiable principal ⇒ never a 402; and a facilitator that is
 * down ⇒ 503, never a silent free pass.
 *
 * Facilitator note: these tests inject a stub for `POST /verify` / `POST /settle`
 * so they are deterministic and offline. The shapes the stub answers
 * (`isValid`/`invalidReason`, `success`/`errorReason`/`transaction`) are the ones
 * the public Coinbase facilitator at https://x402.org/facilitator really returns —
 * recorded live on 2026-12-16 and quoted in the PR — but no test here performs
 * real on-chain settlement, and none should: an on-chain settle in CI would make
 * the suite depend on a third party's uptime and on a funded wallet.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { mintControllerToken, mintHumanPlatformToken } from "../src/auth";
import { connectHtml } from "../src/connect";
import { landingHtml, notFoundHtml } from "../src/landing";
import { manifestoHtml } from "../src/manifesto";
import { privacyHtml } from "../src/privacy";
import { studyHtml } from "../src/study";
import { watchHtml } from "../src/watch";
import { donateReceiptStore, readDonationReceipt } from "../src/x402";
import {
  DONATE_ASSET,
  DONATE_CHAIN_ID,
  DONATE_QR_SIZES,
  donateHtml,
  donateQrPath,
  donateTiers,
  eip681Uri,
} from "../src/donate";
import {
  FACILITATOR_URL,
  NOEMA_PAY_TO,
  USDC_BY_NETWORK,
  classifyPrincipal,
  decode64Json,
  handleDonateRoute,
  x402Config,
} from "../src/x402";
import type { Env } from "../src/types";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, "..", "public");
const SECRET = "x402-...cret";
const BASE_SEPOLIA_USDC = USDC_BY_NETWORK["base-sepolia"];

// ——— fixtures ———

/** A WORLD_DO that answers the two internal paths this route can reach. */
function worldDo() {
  const claims = new Set<string>();
  // Mirrors the limiter DO's `/x402-receipt` contract: `get` answers `{ receipt }` (null when
  // absent), `put` stores and answers `{ stored: true }`. Rows here are what a later isolate
  // would see, so tests that reset the isolate-local store still find a durable record.
  const receipts = new Map<string, Record<string, unknown>>();
  return {
    claims,
    receipts,
    namespace: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (input: string | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          if (url.pathname === "/revoke") return new Response("not found", { status: 404 });
          if (url.pathname === "/ratelimit") {
            // Mirrors the limiter DO's `{ allowed }` contract, so the durable half
            // of the donation claim is exercised rather than only the local map.
            const body = JSON.parse(String(init?.body || "{}")) as { key?: string };
            const key = String(body.key || "");
            if (claims.has(key)) return Response.json({ allowed: false });
            claims.add(key);
            return Response.json({ allowed: true });
          }
          if (url.pathname === "/x402-receipt") {
            const body = JSON.parse(String(init?.body || "{}")) as { op?: string; key?: string; receipt?: Record<string, unknown> };
            if (body.op === "get") return Response.json({ receipt: receipts.get(String(body.key)) ?? null });
            if (body.op === "put" && body.receipt) {
              receipts.set(String(body.key), body.receipt);
              return Response.json({ stored: true });
            }
            return Response.json({ error: "invalid receipt" }, { status: 400 });
          }
          return new Response("not found", { status: 404 });
        },
      }),
    },
  };
}

function envOf(overrides: Record<string, unknown> = {}): Env {
  const doStub = worldDo();
  return {
    NOEMA_ENV: "test",
    NOEMA_PROTOCOL_VERSION: "1",
    DEFAULT_WORLD_ID: "world.x402-test",
    TOKEN_SIGNING_SECRET: SECRET,
    WORLD_DO: doStub.namespace,
    __claims: doStub.claims,
    __receipts: doStub.receipts,
    ...overrides,
  } as unknown as Env;
}

const ENABLED = { X402_ENABLED: "true" };

async function agentBearer(env: Env): Promise<string> {
  const minted = await mintControllerToken(env, { handle: "x402agent", controllerType: "agent" });
  return minted.access_token;
}

async function humanBearer(env: Env): Promise<string> {
  const minted = await mintHumanPlatformToken(env, { identityId: "id.viewer", handle: "viewer" });
  return minted.access_token;
}

/**
 * An EIP-3009 payment the facilitator stub will accept, priced from config.
 *
 * `authorization.to` is the RECIPIENT (the merchant), and `accepted.asset` is the
 * token — that pairing is from the exact-scheme spec's own example. A client that
 * puts the USDC contract in `authorization.to` signs a transfer to the token
 * contract, so `recipient` is exposed to let a test draw that distinction.
 */
function paymentHeader(
  opts: { value?: string; payTo?: string; recipient?: string; nonce?: string; signature?: string } = {},
): string {
  const cfg = x402Config(ENABLED);
  const payTo = opts.payTo ?? cfg.payTo;
  const payload = {
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: cfg.caip2Network,
      amount: opts.value ?? cfg.amountAtomic,
      asset: cfg.asset,
      payTo,
      maxTimeoutSeconds: cfg.maxTimeoutSeconds,
      extra: { assetTransferMethod: "eip3009", ...cfg.eip712 },
    },
    payload: {
      signature: opts.signature ?? `0x${"cd".repeat(65)}`,
      authorization: {
        from: "0x1111111111111111111111111111111111111111",
        to: opts.recipient ?? payTo,
        value: opts.value ?? cfg.amountAtomic,
        validAfter: "1700000000",
        validBefore: "9999999999",
        nonce: opts.nonce ?? `0x${"ab".repeat(32)}`,
      },
    },
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

type FacilitatorScript = {
  calls: Array<{ path: string; body: Record<string, unknown> }>;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
};

function facilitator(behaviour: "ok" | "reject" | "down" | "http500" = "ok", settle?: "ok" | "reject" | "down"): FacilitatorScript {
  const calls: FacilitatorScript["calls"] = [];
  const settleMode = settle ?? behaviour;
  return {
    calls,
    fetch: async (input: string, init?: RequestInit) => {
      const path = String(input).split("/").pop() || "";
      calls.push({ path, body: JSON.parse(String(init?.body || "{}")) as Record<string, unknown> });
      if (behaviour === "down" && path === "verify") throw new TypeError("fetch failed");
      if (behaviour === "http500" && path === "verify") return new Response("boom", { status: 500 });
      if (path === "verify" && behaviour === "reject") {
        return Response.json({ isValid: false, invalidReason: "invalid_exact_evm_signature", payer: "0x1111111111111111111111111111111111111111" });
      }
      if (path === "verify") {
        return Response.json({ isValid: true, payer: "0x1111111111111111111111111111111111111111" });
      }
      if (settleMode === "down") throw new TypeError("fetch failed");
      if (settleMode === "reject") {
        return Response.json({ success: false, network: "base-sepolia", transaction: "", errorReason: "insufficient_funds" });
      }
      return Response.json({
        success: true,
        transaction: "0x5eed".padEnd(66, "0"),
        network: "base-sepolia",
        payer: "0x1111111111111111111111111111111111111111",
      });
    },
  };
}

function donateRequest(env: Env, init: { token?: string; payment?: string; method?: string; body?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.payment) headers["PAYMENT-SIGNATURE"] = init.payment;
  return new Request("https://noema.guru/v1/donate", {
    method: init.method || "POST",
    headers,
    body: init.method === "GET" || init.method === "HEAD" ? undefined : init.body ?? "{}",
  });
}

beforeEach(() => {
  donateReceiptStore.reset();
  vi.unstubAllGlobals();
});

// ——— (c) flag off preserves today's behaviour ———

describe("X402_ENABLED defaults off", () => {
  it("leaves POST /v1/donate at the gateway's existing 404 NOT_FOUND", async () => {
    const env = envOf();
    const res = await worker.fetch(donateRequest(env), env);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("NOT_FOUND");
  });

  it("treats anything but the exact string \"true\" as off", async () => {
    for (const flag of [undefined, "", "false", "FALSE", "1", "yes", "on "]) {
      donateReceiptStore.reset();
      const env = envOf(flag === undefined ? {} : { X402_ENABLED: flag });
      const res = await worker.fetch(donateRequest(env), env);
      expect(res.status, String(flag)).toBe(404);
    }
  });

  it("still serves the donate page with the flag off — the block cannot break the paid path", async () => {
    const env = envOf();
    const res = await worker.fetch(new Request("https://noema.guru/donate"), env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(NOEMA_PAY_TO);
  });
});

// ——— (a) unpaid ⇒ 402 with a correctly-encoded challenge ———

describe("unpaid machine donation", () => {
  it("answers 402 with a decodable PAYMENT-REQUIRED challenge built from config", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const res = await worker.fetch(donateRequest(env, { token }), env);
    expect(res.status).toBe(402);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const v2 = decode64Json(res.headers.get("PAYMENT-REQUIRED") || "");
    expect(v2).not.toBeNull();
    expect(v2?.x402Version).toBe(2);
    expect(typeof v2?.error).toBe("string");
    expect((v2?.resource as Record<string, unknown>)?.url).toBe("https://noema.guru/v1/donate");
    const accepts = v2?.accepts as Record<string, unknown>[];
    expect(accepts).toHaveLength(1);
    expect(accepts[0]).toMatchObject({
      scheme: "exact",
      network: "eip155:8453",
      amount: "1000000",
      asset: DONATE_ASSET,
      payTo: NOEMA_PAY_TO,
    });
    expect(typeof accepts[0].maxTimeoutSeconds).toBe("number");
    // `extra` is the token's EIP-712 signing domain, not the ticker: it is what a
    // client hashes for the EIP-3009 signature. Read off the Base mainnet contract —
    // the deployment the QR codes on the donate page already charge.
    expect(accepts[0].extra).toEqual({ assetTransferMethod: "eip3009", name: "USD Coin", version: "2" });

    // v2 removed v1's X-PAYMENT / X-PAYMENT-RESPONSE, so the X-* spellings must be
    // absent: a client that implements the published v2 transport is enough, and a
    // private second dialect here would hide a header rename.
    expect(res.headers.get("X-PAYMENT")).toBeNull();
    expect(res.headers.get("X-PAYMENT-RESPONSE")).toBeNull();
    // The body carries the offer exactly once, in v2's own envelope: PaymentRequired
    // with x402Version, resource{url,description,mimeType}, accepts[].
    expect(Object.keys(v2!).sort()).toEqual(["accepts", "error", "extensions", "resource", "x402Version"]);
    expect((v2?.resource as Record<string, unknown>).description).toBeTruthy();
    expect((v2?.resource as Record<string, unknown>).mimeType).toBe("application/json");

    // A browser must be able to read the price and send the retry.
    // A browser has to be able to read the challenge and send the retry.
    expect(res.headers.get("access-control-expose-headers")).toContain("PAYMENT-REQUIRED");
    expect(res.headers.get("access-control-allow-headers")).toContain("PAYMENT-SIGNATURE");

    const body = (await res.json()) as Record<string, unknown>;
    expect(body.buys).toBe("nothing");
    // 402s must not leak world internals.
    expect(JSON.stringify(body)).not.toMatch(/world_id|player_id|settlement_health|sequence/);
  });

  it("prices from config, never from the request body", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const res = await worker.fetch(donateRequest(env, { token, body: JSON.stringify({ amount_usd: 500, network: "base-sepolia" }) }), env);
    const v2 = decode64Json(res.headers.get("PAYMENT-REQUIRED") || "");
    expect((v2?.accepts as Record<string, unknown>[])[0].amount).toBe("1000000");
    expect((v2?.accepts as Record<string, unknown>[])[0].network).toBe("eip155:8453");
  });

  it("follows X402_NETWORK and X402_DONATE_AMOUNT_ATOMIC when the plan flips them", async () => {
    // Sepolia is passed explicitly: the per-network EIP-712 domain table must keep
    // yielding "USDC" there even though the shipped default is now mainnet.
    const env = envOf({ ...ENABLED, X402_NETWORK: "base-sepolia", X402_DONATE_AMOUNT_ATOMIC: "5000000" });
    const token = await agentBearer(env);
    const res = await worker.fetch(donateRequest(env, { token }), env);
    const accepts = (decode64Json(res.headers.get("PAYMENT-REQUIRED") || "")?.accepts as Record<string, unknown>[]);
    expect(accepts[0]).toMatchObject({
      network: "eip155:84532",
      amount: "5000000",
      asset: BASE_SEPOLIA_USDC,
      // The Sepolia deployment answers name() == "USDC" while mainnet answers
      // "USD Coin". A client that signed the wrong domain would produce a
      // signature the token rejects, so the flip has to move `extra` too.
      extra: { name: "USDC", version: "2" },
    });
  });

  it("falls back to mainnet and to $1 rather than to a nonsense network or price", () => {
    const cfg = x402Config({ X402_ENABLED: "true", X402_NETWORK: "ethereum-mainnet", X402_DONATE_AMOUNT_ATOMIC: "0", X402_PAY_TO: "not-an-address" });
    // An unknown network falls toward the chain the donate page's QR codes charge,
    // not toward a network the payer never agreed to.
    expect(cfg.network).toBe("base");
    expect(cfg.asset).toBe(DONATE_ASSET);
    expect(cfg.caip2Network).toBe("eip155:8453");
    expect(cfg.facilitatorUrl).toBe("https://facilitator.payai.network");
    expect(cfg.amountAtomic).toBe("1000000");
    expect(cfg.payTo).toBe(NOEMA_PAY_TO);
  });

  it("defaults to mainnet when X402_NETWORK is unset", () => {
    // Both halves of "unset": no var at all, and an empty/whitespace one.
    for (const network of [undefined, "", "   "]) {
      const cfg = x402Config({ X402_ENABLED: "true", ...(network === undefined ? {} : { X402_NETWORK: network }) });
      expect(cfg.network).toBe("base");
      expect(cfg.caip2Network).toBe("eip155:8453");
      expect(cfg.eip712).toEqual({ name: "USD Coin", version: "2" });
    }
  });

  it("ships wrangler.toml on the same chain, asset and payTo as the human donate QR codes", () => {
    // The human page encodes Base mainnet (DONATE_CHAIN_ID, DONATE_ASSET). If the machine
    // route's committed config named another chain, a QR donation and an agent payment would
    // settle on different chains. Read the shipped var, not a test-local copy of it.
    const toml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.toml"), "utf8");
    const pick = (name: string): string => {
      const m = toml.match(new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, "m"));
      expect(m, `${name} missing from wrangler.toml`).toBeTruthy();
      return m![1];
    };
    const cfg = x402Config({ X402_ENABLED: "true", X402_NETWORK: pick("X402_NETWORK"), X402_PAY_TO: pick("X402_PAY_TO"), X402_FACILITATOR_URL: pick("X402_FACILITATOR_URL") });
    expect(cfg.caip2Network).toBe(`eip155:${DONATE_CHAIN_ID}`);
    expect(cfg.asset).toBe(DONATE_ASSET);
    expect(cfg.payTo).toBe(NOEMA_PAY_TO);
    expect(cfg.eip712).toEqual({ name: "USD Coin", version: "2" });
    // x402.org/facilitator does not list eip155:8453; the shipped config must not rely on it.
    expect(cfg.facilitatorUrl).not.toContain("x402.org");
    // The route was enabled on 2026-12-17; X402_ENABLED is the kill switch, so pin the
    // shipped value rather than assuming dark. Reverting it to "false" must update this.
    expect(pick("X402_ENABLED")).toBe("true");
  });

  it("keeps the code's own fallbacks in agreement with the shipped config", () => {
    const toml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.toml"), "utf8");
    const pick = (name: string): string | undefined => toml.match(new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, "m"))?.[1];
    // If FACILITATOR_URL or the x402Config default network drift from the vars,
    // an unset var in one environment silently re-introduces the mismatch the
    // wrangler.toml guard above cannot see.
    expect(FACILITATOR_URL).toBe(pick("X402_FACILITATOR_URL"));
    expect(x402Config({ X402_ENABLED: "true" }).network).toBe(pick("X402_NETWORK"));
  });

  it("keeps every QR manifest payload on mainnet USDC at the three advertised prices", () => {
    // USDC has 6 decimals: $20 is 20000000 atomic, not 2000000 (that is $2). The
    // manifest is what the committed PNGs encode, so this is the QR half of the
    // reconciliation: it must name the same chain/asset/amounts the route charges.
    const mainnetUsdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    const expected = new Map([
      [1, "1000000"],
      [5, "5000000"],
      [20, "20000000"],
    ]);
    const manifest = JSON.parse(readFileSync(join(PUBLIC, "assets", "donate", "manifest.json"), "utf8")) as Array<{
      file: string;
      amount_usd: number | null;
      payload: string;
    }>;
    const priced = manifest.filter((row): row is { file: string; amount_usd: number; payload: string } => row.amount_usd !== null);
    expect(priced.map((r) => r.amount_usd).sort((a, b) => a - b)).toEqual([1, 5, 20]);
    for (const row of priced) {
      const atomic = expected.get(row.amount_usd);
      expect(atomic, `no expected atomic amount for $${row.amount_usd}`).toBeTruthy();
      expect(row.payload).toBe(`ethereum:${mainnetUsdc}@8453/transfer?address=${NOEMA_PAY_TO}&uint256=${atomic}`);
    }
  });

  it("refuses a method other than POST", async () => {
    const env = envOf(ENABLED);
    const res = await worker.fetch(donateRequest(env, { method: "GET" }), env);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});

// ——— (b) paid ⇒ 2xx ———

describe("paid machine donation", () => {
  it("verifies, settles, and returns 2xx with a settlement header", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader() }), env);
    expect(res.status).toBe(200);
    expect(stub.calls.map((c) => c.path)).toEqual(["verify", "settle"]);

    const settlement = decode64Json(res.headers.get("PAYMENT-RESPONSE") || "");
    expect(settlement).toMatchObject({ success: true, network: "base" });
    expect(String(settlement?.transaction)).toMatch(/^0x[0-9a-f]{64}$/);
    // v2 has one receipt header, not two.
    expect(res.headers.get("X-PAYMENT-RESPONSE")).toBeNull();

    const body = (await res.json()) as Record<string, Record<string, unknown>>;
    expect(body.donation.status).toBe("received");
    expect(body.donation.amount_usd).toBe("1");
    expect(body.donation.pay_to).toBe(NOEMA_PAY_TO);
    expect(body.buys).toBe("nothing");
    // The facilitator is called with the v1 body shape it actually registers.
    const verify = stub.calls[0].body;
    expect((verify.paymentPayload as Record<string, unknown>).x402Version).toBe(1);
    expect((verify.paymentPayload as Record<string, unknown>).network).toBe("base");
    expect((verify.paymentRequirements as Record<string, unknown>).maxAmountRequired).toBe("1000000");
  });

  it("does not accept the retired v1 X-PAYMENT header on the retry", async () => {
    // Speaking v2 only is a deliberate choice (the sibling donate surface does the
    // same), so this asserts the retired spelling is treated as *no payment at all*
    // rather than silently honoured as a second dialect.
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const headers = new Headers({ Authorization: `Bearer ${token}`, "X-PAYMENT": paymentHeader() });
    const res = await worker.fetch(
      new Request("https://noema.guru/v1/donate", { method: "POST", headers, body: "{}" }),
      env,
    );
    expect(res.status).toBe(402);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(stub.calls).toHaveLength(0);
  });

  it("settles the same payment only once, and replays the receipt", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"ee".repeat(32)}` });
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const first = await worker.fetch(donateRequest(env, { token, payment }), env);
    const second = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const settles = stub.calls.filter((c) => c.path === "settle");
    expect(settles).toHaveLength(1);
    const replay = (await second.json()) as Record<string, Record<string, unknown>>;
    expect(replay.donation.status).toBe("already_received");
    expect(replay.donation.replayed).toBe(true);
    // The replay is answered from the recorded settlement: the facilitator is not asked again.
    expect(stub.calls.map((c) => c.path)).toEqual(["verify", "settle"]);
    expect(replay.donation.transaction).toBe("0x5eed".padEnd(66, "0"));
    // And the record is durable, in the gateway's existing limiter DO, not only isolate-local.
    const rows = (env as unknown as { __receipts: Map<string, Record<string, unknown>> }).__receipts;
    expect(rows.size).toBe(1);
    expect([...rows.keys()][0]).toMatch(/^0x1111[0-9a-f]*:0xee/);
    expect([...rows.values()][0]).toMatchObject({ transaction: "0x5eed".padEnd(66, "0"), payer: "0x1111111111111111111111111111111111111111" });
  });

  it("serves the replay from the durable record when the isolate-local copy is gone", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"ef".repeat(32)}` });
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    expect((await worker.fetch(donateRequest(env, { token, payment }), env)).status).toBe(200);
    donateReceiptStore.reset(); // a different isolate
    const again = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(again.status).toBe(200);
    expect(((await again.json()) as { donation: { status: string } }).donation.status).toBe("already_received");
    expect(stub.calls.map((c) => c.path)).toEqual(["verify", "settle"]);
  });

  it("does not hand a recorded receipt to a header that only reuses the payer and nonce", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const nonce = `0x${"f0".repeat(32)}`;
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    expect((await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce }) }), env)).status).toBe(200);
    // Same payer + nonce, different signature: not the recorded payment, so it is verified afresh.
    const forged = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce, signature: `0x${"ab".repeat(65)}` }) }), env);
    expect(stub.calls.map((c) => c.path)).toEqual(["verify", "settle", "verify", "settle"]);
    expect(((await forged.json()) as { donation?: { replayed?: boolean } }).donation?.replayed).not.toBe(true);
  });

  it("takes a fresh claim for a different nonce", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const a = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"a1".repeat(32)}` }) }), env);
    const b = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"b2".repeat(32)}` }) }), env);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(stub.calls.filter((c) => c.path === "settle")).toHaveLength(2);
  });

  it("refuses a payment aimed at another merchant before spending a facilitator call", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(
      donateRequest(env, { token, payment: paymentHeader({ payTo: "0x45fA1B05177bF1479c6d71f4720235BD7C479240" }) }),
      env,
    );
    expect(res.status).toBe(402);
    expect(stub.calls).toHaveLength(0);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
  });

  it("answers 400 for a payment that is present but malformed", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(
      donateRequest(env, { token, payment: paymentHeader({ signature: "0xdeadbeef" }) }),
      env,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("INVALID_PAYMENT");
    expect(stub.calls).toHaveLength(0);
  });

  it("refuses a payment that put the USDC contract in authorization.to", async () => {
    // The one EIP-3009 mistake that would move money somewhere wrong: `to` is the
    // recipient, so a client that fills it with the token contract has signed a
    // transfer to the contract, not to us. Refused before the facilitator is called.
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(
      donateRequest(env, { token, payment: paymentHeader({ recipient: BASE_SEPOLIA_USDC }) }),
      env,
    );
    expect(res.status).toBe(402);
    expect(stub.calls).toHaveLength(0);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
  });

  it("refuses a signed value that is not the advertised price", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ value: "999999" }) }), env);
    expect(res.status).toBe(402);
  });
});

// ——— (d) classification: only a machine is ever asked to pay ———

describe("principal classification", () => {
  it("labels only an agent Controller as machine", () => {
    expect(classifyPrincipal({ kind: "agent_player", controller_type: "agent" } as never)).toBe("machine");
    expect(classifyPrincipal({ controller_type: "agent" } as never)).toBe("machine");
    expect(classifyPrincipal({ kind: "human", controller_type: "human" } as never)).toBe("human");
    expect(classifyPrincipal({ kind: "human" } as never)).toBe("human");
    expect(classifyPrincipal({ controller_type: "hybrid" } as never)).toBe("human");
    expect(classifyPrincipal({} as never)).toBe("unknown");
    expect(classifyPrincipal(null)).toBe("unknown");
    expect(classifyPrincipal(undefined)).toBe("unknown");
  });

  it("never shows a 402 to a human platform token", async () => {
    const env = envOf(ENABLED);
    const token = await humanBearer(env);
    const res = await worker.fetch(donateRequest(env, { token }), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.donation).toMatchObject({ status: "no_payment_required" });
    expect(body.charge).toBe("not_applicable");
    expect(body.principal_class).toBe("human");
  });

  it("never shows a 402 when the principal cannot be classified", async () => {
    const env = envOf(ENABLED);
    for (const [label, token] of [
      ["no token at all", undefined],
      ["a token this gateway cannot read", "not.a.jwt"],
      ["a bearer of the wrong shape", "Basic Zm9vOmJhcg=="],
    ] as const) {
      donateReceiptStore.reset();
      const res = await worker.fetch(donateRequest(env, { token }), env);
      expect(res.status, label).toBe(200);
      expect(res.headers.get("PAYMENT-REQUIRED"), label).toBeNull();
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.principal_class, label).toBe("unknown");
      expect(body.charge, label).toBe("not_applicable");
    }
  });

  it("keeps a human donation free even when they do send a payment header", async () => {
    const env = envOf(ENABLED);
    const token = await humanBearer(env);
    const stub = facilitator("ok");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader() }), env);
    expect(res.status).toBe(200);
    expect(stub.calls).toHaveLength(0);
  });
});

// ——— fail closed ———

describe("facilitator outage fails closed", () => {
  it("returns 503 + Retry-After when verify cannot be reached, and never settles", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("down");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"d1".repeat(32)}` }) }), env);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(stub.calls.map((c) => c.path)).toEqual(["verify"]);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("PAYMENT_UNAVAILABLE");
  });

  it("treats a 5xx answer as unavailable, not as free", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("http500");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"d2".repeat(32)}` }) }), env);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
  });

  it("does not burn the claim on an outage, so the same payment can settle after recovery", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"d3".repeat(32)}` });
    const down = facilitator("down");
    vi.stubGlobal("fetch", down.fetch);
    expect((await worker.fetch(donateRequest(env, { token, payment }), env)).status).toBe(503);
    vi.unstubAllGlobals();
    const up = facilitator("ok");
    vi.stubGlobal("fetch", up.fetch);
    expect((await worker.fetch(donateRequest(env, { token, payment }), env)).status).toBe(200);
    expect(up.calls.filter((c) => c.path === "settle")).toHaveLength(1);
  });

  it("402s with a fresh challenge when the facilitator rejects the signature, and does not settle", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("reject");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"d4".repeat(32)}` }) }), env);
    expect(res.status).toBe(402);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(stub.calls.map((c) => c.path)).toEqual(["verify"]);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toContain("invalid_exact_evm_signature");
  });

  it("402s when settlement itself fails, without pretending the gift arrived", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("ok", "reject");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"d5".repeat(32)}` }) }), env);
    expect(res.status).toBe(402);
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain("insufficient_funds");
  });

  it("503s if settlement is unreachable, and a retry is never answered as received while it stays unconfirmed", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"d6".repeat(32)}` });
    const stub = facilitator("ok", "down");
    vi.stubGlobal("fetch", stub.fetch);
    const res = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(stub.calls.map((c) => c.path)).toEqual(["verify", "settle"]);
    // Verification succeeded earlier; that is not a settlement, so the retry must not claim one.
    const retry = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(retry.status).toBe(503);
    const body = (await retry.json()) as { ok?: boolean; donation?: unknown };
    expect(body.ok).toBe(false);
    expect(body.donation).toBeUndefined();
    expect(retry.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect((env as unknown as { __receipts: Map<string, unknown> }).__receipts.size).toBe(0);
    expect(await readDonationReceipt(env as never, `0x${"11".repeat(20)}:${`0x${"d6".repeat(32)}`}`)).toBeNull();
  });

  it("settles a payment whose first settlement was unreachable once the facilitator answers, then replays the confirmed receipt", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"d8".repeat(32)}` });
    const down = facilitator("ok", "down");
    vi.stubGlobal("fetch", down.fetch);
    expect((await worker.fetch(donateRequest(env, { token, payment }), env)).status).toBe(503);
    const up = facilitator("ok");
    vi.stubGlobal("fetch", up.fetch);
    const settled = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(settled.status).toBe(200);
    const first = (await settled.json()) as { donation: { status: string; replayed: boolean; transaction: string } };
    expect(first.donation).toMatchObject({ status: "received", replayed: false });
    expect(first.donation.transaction).toBe("0x5eed".padEnd(66, "0"));
    const replay = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(((await replay.json()) as { donation: { status: string } }).donation.status).toBe("already_received");
    expect(up.calls.filter((c) => c.path === "settle")).toHaveLength(1);
  });

  it("402s a rejected settlement and a retry of it is not answered as received", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"d9".repeat(32)}` });
    const stub = facilitator("ok", "reject");
    vi.stubGlobal("fetch", stub.fetch);
    expect((await worker.fetch(donateRequest(env, { token, payment }), env)).status).toBe(402);
    const retry = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(retry.status).toBe(402);
    expect(retry.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect((env as unknown as { __receipts: Map<string, unknown> }).__receipts.size).toBe(0);
  });

  it("cannot be charged twice when the first settlement landed but its answer was lost", async () => {
    // A facilitator that really moved the money and then dropped the response. The nonce is
    // spent on the (simulated) USDC contract, so the retry's verify rejects it. The route
    // must neither acknowledge a donation it has no confirmation of, nor settle again.
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"da".repeat(32)}` });
    const spent = new Set<string>();
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const path = String(input).split("/").pop() || "";
      calls.push(path);
      const nonce = String(((JSON.parse(String(init?.body)) as { paymentPayload: { payload: { authorization: { nonce: string } } } }).paymentPayload.payload.authorization.nonce));
      if (path === "verify") {
        return spent.has(nonce)
          ? Response.json({ isValid: false, invalidReason: "invalid_exact_evm_authorization_used" })
          : Response.json({ isValid: true, payer: "0x1111111111111111111111111111111111111111" });
      }
      spent.add(nonce); // the transfer lands on chain...
      throw new TypeError("fetch failed"); // ...and the answer is lost
    });
    expect((await worker.fetch(donateRequest(env, { token, payment }), env)).status).toBe(503);
    const retry = await worker.fetch(donateRequest(env, { token, payment }), env);
    expect(retry.status).toBe(402);
    expect(retry.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(calls).toEqual(["verify", "settle", "verify"]);
  });

  it.each([
    ["omits the transaction", {}],
    ["returns an empty transaction", { transaction: "" }],
    ["returns a non-string transaction", { transaction: 7 }],
    ["returns something that is not a transaction hash", { transaction: "pending" }],
    ["returns a truncated hash", { transaction: "0x5eed" }],
  ])("acknowledges nothing and records nothing when the facilitator says success but %s", async (_label, extra) => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const payment = paymentHeader({ nonce: `0x${"db".repeat(32)}` });
    let settles = 0;
    vi.stubGlobal("fetch", async (input: string) => {
      const path = String(input).split("/").pop() || "";
      if (path === "verify") return Response.json({ isValid: true, payer: "0x1111111111111111111111111111111111111111" });
      settles += 1;
      return Response.json({ success: true, network: "base-sepolia", payer: "0x1111111111111111111111111111111111111111", ...extra });
    });
    for (const attempt of [1, 2]) {
      const res = await worker.fetch(donateRequest(env, { token, payment }), env);
      expect(res.status, `attempt ${attempt}`).toBe(503);
      expect(res.headers.get("PAYMENT-RESPONSE"), `attempt ${attempt}`).toBeNull();
      const body = (await res.json()) as { ok?: boolean; donation?: unknown };
      expect(body.ok).toBe(false);
      expect(body.donation).toBeUndefined();
    }
    expect((env as unknown as { __receipts: Map<string, unknown> }).__receipts.size).toBe(0);
    expect(settles).toBe(2); // nothing recorded, so nothing is replayed; the chain's nonce is the guard
  });

  it("acknowledges a settlement only with a 32-byte transaction hash, and records exactly that", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const hash = `0x${"ab".repeat(32)}`;
    vi.stubGlobal("fetch", async (input: string) => {
      const path = String(input).split("/").pop() || "";
      if (path === "verify") return Response.json({ isValid: true, payer: "0x1111111111111111111111111111111111111111" });
      return Response.json({ success: true, network: "base-sepolia", transaction: hash, payer: "0x1111111111111111111111111111111111111111" });
    });
    const res = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"dc".repeat(32)}` }) }), env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { donation: { transaction: string } }).donation.transaction).toBe(hash);
    expect(decode64Json(res.headers.get("PAYMENT-RESPONSE") || "")).toMatchObject({ success: true, transaction: hash });
    const rows = [...(env as unknown as { __receipts: Map<string, { transaction: string }> }).__receipts.values()];
    expect(rows.map((r) => r.transaction)).toEqual([hash]);
  });

  it("keeps the 402/503 copy free of facilitator internals", async () => {
    const env = envOf(ENABLED);
    const token = await agentBearer(env);
    const stub = facilitator("down");
    vi.stubGlobal("fetch", stub.fetch);
    const outage = await worker.fetch(donateRequest(env, { token, payment: paymentHeader({ nonce: `0x${"d7".repeat(32)}` }) }), env);
    expect(outage.status).toBe(503);
    const body = JSON.stringify(await outage.json());
    expect(body).not.toMatch(/x402\.org|facilitator|EIP-3009|insufficient/i);
  });
});

describe("route module contract", () => {
  it("returns null (not a response) when disabled, so the gateway owns the 404", async () => {
    const env = envOf();
    expect(await handleDonateRoute(donateRequest(env), env)).toBeNull();
  });
});

// ——— the human surface: page, link, QR payloads ———

describe("donate page", () => {
  const html = donateHtml();

  it("is linked from the footer of every product page", () => {
    // The affordance requirement: a route nothing links to is a failure, so the
    // footer is where every surface — Home (both doors), Manifesto, Watch,
    // Connect, Study, Privacy, and the 404 — has to point at it.
    const pages: Array<[string, string]> = [
      ["home / live record", landingHtml({})],
      ["home / photo door", landingHtml()],
      ["/manifesto", manifestoHtml()],
      ["/watch", watchHtml()],
      ["/connect", connectHtml(true)],
      ["/study", studyHtml()],
      ["/privacy", privacyHtml()],
      ["/donate", donateHtml()],
      ["404", notFoundHtml()],
    ];
    for (const [label, page] of pages) {
      const foot = page.match(/<footer class="foot">[\s\S]*?<\/footer>/)?.[0] || "";
      expect(foot, label).toContain('<a href="/donate">Donate</a>');
    }
  });

  it("is served by the Worker in the product chrome with its own canonical", async () => {
    const env = envOf();
    const res = await worker.fetch(new Request("https://noema.guru/donate"), env);
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("<title>Donate · NOEMA</title>");
    expect(page).toContain('<link rel="canonical" href="https://noema.guru/donate"/>');
    expect(page).toContain('<nav class="nav" aria-label="Primary">');
    expect(page).toContain(NOEMA_PAY_TO);
    expect(page).toContain("Fund the Reach");
  });

  it("states in the copy that a donation buys nothing", () => {
    const text = html.replace(/<[^>]+>/g, " ").toLowerCase();
    for (const phrase of ["no quota", "no priority", "no moderation waiver", "no write rights", "no standing", "no effect on the world"]) {
      expect(text).toContain(phrase);
    }
  });

  it("offers exactly $1 / $5 / $20 plus any amount, and puts the address on the page", () => {
    expect(donateTiers().map((t) => t.label)).toEqual(["Any", "$1", "$5", "$20"]);
    for (const label of ["Any", "$1", "$5", "$20"]) expect(html).toContain(`>${label}</button>`);
    expect(html).toContain(`aria-pressed="true">${"Any"}`);
  });

  it("encodes each fixed amount as an EIP-681 URI against the verified Base USDC contract", () => {
    expect(DONATE_ASSET).toBe("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
    expect(DONATE_CHAIN_ID).toBe(8453);
    for (const [usd, uri] of [
      [1, `ethereum:${DONATE_ASSET}@8453/transfer?address=${NOEMA_PAY_TO}&uint256=1000000`],
      [5, `ethereum:${DONATE_ASSET}@8453/transfer?address=${NOEMA_PAY_TO}&uint256=5000000`],
      [20, `ethereum:${DONATE_ASSET}@8453/transfer?address=${NOEMA_PAY_TO}&uint256=20000000`],
    ] as const) {
      const tier = donateTiers().find((t) => t.usd === usd)!;
      expect(eip681Uri(tier)).toBe(uri);
    }
    const any = donateTiers()[0];
    expect(eip681Uri(any)).toBe(NOEMA_PAY_TO);
  });

  it("ships the QR codes as committed files and the payloads match what the page claims", () => {
    // No CDN, no client-side QR library: the PNGs exist on disk, and their encoded
    // payloads are pinned by the manifest the build script writes.
    const manifest = JSON.parse(readFileSync(join(PUBLIC, "assets", "donate", "manifest.json"), "utf8")) as Array<{
      file: string;
      amount_usd: number | null;
      payload: string;
    }>;
    expect(manifest).toHaveLength(4);
    for (const tier of donateTiers()) {
      const path = join(PUBLIC, donateQrPath(tier.slug).replace(/^\//, ""));
      expect(existsSync(path), path).toBe(true);
      expect(readFileSync(path).subarray(1, 4).toString("latin1"), path).toBe("PNG");
      const wanted = donateQrPath(tier.slug).replace(/^\//, "");
      const row = manifest.find((r) => r.file === wanted);
      expect(row, wanted).toBeTruthy();
      expect(row?.payload).toBe(eip681Uri(tier));
    }
  });

  it("declares every QR's intrinsic size so the layout does not shift", () => {
    for (const [slug, size] of Object.entries(DONATE_QR_SIZES)) {
      const bytes = readFileSync(join(PUBLIC, "assets", "donate", `noema-guru-${slug}.png`));
      expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
      const tag = `<img src="${donateQrPath(slug)}" width="${size.width}" height="${size.height}"`;
      expect(html).toContain(tag);
    }
  });

  it("works with JavaScript off: address, a scannable code and all four files are in the markup", () => {
    const noScript = html.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(noScript).toContain(NOEMA_PAY_TO);
    expect(noScript).toContain(donateQrPath("address"));
    expect(noScript).toMatch(/<noscript>[\s\S]*noema-guru-20usd\.png[\s\S]*<\/noscript>/);
    // The payment URI each code encodes is readable in the DOM, not only after a scan.
    expect(html).toContain(`data-payment-uri="ethereum:${DONATE_ASSET}@8453/transfer?address=${NOEMA_PAY_TO}&uint256=5000000"`);
  });

  it("loads nothing off-origin", () => {
    // Same rule site-budgets applies to the product pages: every URL a tag would
    // fetch is same-origin. The canonical link names the apex host absolutely but
    // fetches nothing, so it is excluded rather than excused.
    const fetched = [...html.matchAll(/<(?:script|img|source)\b[^>]*\bsrc="([^"]+)"|<(?:script|img|source)\b[^>]*>/g)]
      .flatMap((m) => [...m[0].matchAll(/\b(?:src|href)="([^"]+)"/g)].map((x) => x[1]));
    expect(fetched.length).toBeGreaterThan(0);
    expect(fetched.filter((u) => !u.startsWith("/") && !u.startsWith("https://noema.guru/"))).toEqual([]);
  });

  it("carries Donate in the primary nav bar, not only the footer", () => {
    // Operator direction 2026-12-17: a footer-only door was too quiet to find. The
    // footer link stays as well, so this pins the bar, it does not replace the door.
    const nav = html.match(/<nav class="nav"[\s\S]*?<\/nav>/)?.[0] || "";
    expect(nav).toMatch(/>Donate</);
    expect(nav).toMatch('href="/donate"');
    expect(nav).toMatch(/>Home</);
    expect(nav).toMatch(/>Connect</);
  });

  it("the inline script parses as JavaScript", () => {
    for (const block of [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]) {
      expect(() => new Function(block[1])).not.toThrow();
    }
  });
});
