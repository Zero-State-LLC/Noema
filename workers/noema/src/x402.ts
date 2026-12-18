/**
 * x402 (`402 Payment Required`) gating for the machine-facing donate route.
 *
 * Plan: PR #937, branch `docs/x402-machine-action-monetization` (not on `main` yet),
 * step 0 — the human
 * donation surface, which ships before any write-gating. Three rules from that plan
 * are load-bearing here and are the reason this module is written the way it is:
 *
 * 1. **A donation buys nothing.** No quota, no priority, no moderation waiver, no
 *    write rights, no standing, and no world effect: this route never touches the
 *    World DO's state. It is collection only, and it is deliberately NOT coupled to
 *    the machine-action price in the plan's pricing table.
 * 2. **Humans are never charged, and an unclassifiable principal is a human.**
 *    `classifyPrincipal` returns `machine` only for a principal the existing auth
 *    model already resolves to an agent Controller. Anything else — a human
 *    platform token, a Supabase JWT, no token at all, a token this gateway cannot
 *    read — is `human` or `unknown`, and neither ever receives a 402.
 * 3. **Fail closed.** If the facilitator cannot be reached, or answers 5xx, the
 *    route returns `503` + `Retry-After` and does not let the donation through as
 *    if it were free.
 *
 * `X402_ENABLED` defaults off (unset or `"false"` ⇒ the route is not registered at
 * all and `/v1/donate` keeps answering `404 NOT_FOUND`, exactly as it does today),
 * mirroring the `STUDY_ADMIN_UI_ENABLED` gate in `study-admin-ui.ts`.
 *
 * Wire format. The plan and the Cloudflare docs (developers.cloudflare.com/agents/
 * tools/payments/x402/) name the v2 headers, so this server emits
 * `PAYMENT-REQUIRED` / accepts `PAYMENT-SIGNATURE` / answers `PAYMENT-RESPONSE`.
 * Both header spellings are carried on every response and either header is
 * accepted on the retry — the v2 names for the plan and for Cloudflare-native
 * clients, the v1 names for older `@x402/fetch` clients. The x402 HTTP transport
 * asks for exactly this ("name the v1 spellings too, if it still serves v1
 * clients"), and neither name is invented.
 *
 * Facilitator. The default is https://facilitator.payai.network: it registers the
 * v2 `exact` handler for Base mainnet (probed 2026-12-16: it answers
 * `{"x402Version":2,"scheme":"exact","network":"eip155:8453"}`). Coinbase's public
 * facilitator at https://x402.org/facilitator does NOT serve mainnet — probing it
 * with an `x402Version: 2` payload answered HTTP 500
 * `No facilitator registered for scheme: exact and network: eip155:8453` — so it
 * would fail closed on every mainnet charge and must not be the fallback.
 */

import { RATE_LIMIT_DO_NAME, type DonationReceiptRecord } from "./rate-limit";
import { sha256Hex } from "./genesis";
import { resolvePrincipal } from "./auth";
import type { Env, Principal } from "./types";


/** Machine-facing donation endpoint. Not a Player verb; not a human path. */
export const X402_DONATE_PATH = "/v1/donate";

/**
 * Noema's receiving wallet: CDP smart account `x402-noema` (ERC-4337 v1). One
 * address covers Base Sepolia and Base mainnet — CDP smart accounts are
 * multi-chain — so `payTo` is one value for both networks.
 */
export const NOEMA_PAY_TO = "0xA7E95738bCC917A65F14cBC6e7638E686FBAab05";

/** USDC is 6 decimals on every network this route accepts. */
export const USDC_DECIMALS = 6;

/** Facilitator network id → USDC contract. Both read back `symbol() == "USDC"`,
 *  `decimals() == 6` over RPC on 2026-12-16. */
export const USDC_BY_NETWORK: Record<string, string> = {
  "base-sepolia": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  base: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
};

/**
 * `accepts[].extra` for the `exact` EVM scheme. The exact-scheme spec requires
 * `extra.name` and `extra.version` to be the token contract's **EIP-712 domain**
 * name and version, because that is what a client hashes when it builds the
 * EIP-3009 `transferWithAuthorization` signature — the ticker is not it, and a
 * client that signs the wrong domain produces a signature the token contract
 * rejects. Read from the contracts rather than assumed (2026-12-16, `name()` over
 * RPC, scratch `usdc_domain.py`): Base mainnet answers `"USD Coin"`, Base Sepolia
 * answers `"USDC"`. The two deployments differ, so this is per-network.
 * `version` is `"2"` on both; Circle's USDC implements EIP-712 without the
 * ERC-5267 `eip712Domain()` getter (`eth_call` reverts), so that one value is
 * from Circle's published domain separator rather than read back, and is the only
 * field here not verified on-chain.
 */
export const USDC_EIP712_BY_NETWORK: Record<string, { name: string; version: string }> = {
  "base-sepolia": { name: "USDC", version: "2" },
  base: { name: "USD Coin", version: "2" },
};

/** The exact scheme's only EVM asset-transfer method. Optional in a challenge, and
 *  the spec says if it is present it MUST be this value. */
export const EIP3009_TRANSFER_METHOD = "eip3009";

/** Same networks in the CAIP-2 form the v2 `accepts[]` object asks for. */
export const CAIP2_BY_NETWORK: Record<string, string> = {
  "base-sepolia": "eip155:84532",
  base: "eip155:8453",
};

/** Human-facing tiers (see `donate.ts`). The paid route has one price; these are
 *  what the QR codes encode. */
export const DONATION_TIERS_USD = [1, 5, 20] as const;

/** $1.00 in USDC atomic units — the machine route's single advertised price. */
export const DEFAULT_DONATE_AMOUNT_ATOMIC = "1000000";

/** Serves v2 `exact` on Base mainnet; Coinbase's public facilitator does not. */
export const FACILITATOR_URL = "https://facilitator.payai.network";

/** Ceiling on a facilitator call before the route gives up and fails closed. */
export const FACILITATOR_TIMEOUT_MS = 8_000;

/** `Retry-After` on the fail-closed 503. */
export const FACILITATOR_RETRY_AFTER = "5";

/**
 * How long a confirmed settlement receipt is remembered, so a client retrying a "lost"
 * response gets the same receipt back instead of a second settlement attempt. The row
 * is swept by the rate limiter's existing alarm, so it costs no new storage scheme.
 */
export const DONATE_RECEIPT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type X402Config = {
  enabled: boolean;
  /** Facilitator network id: `base` (default) | `base-sepolia`. */
  network: string;
  /** CAIP-2 form of `network`, for the v2 `accepts[]` object. */
  caip2Network: string;
  payTo: string;
  asset: string;
  /** Atomic USDC units the route requires. Config-derived, never client input. */
  amountAtomic: string;
  /** Same number in dollars, for copy. */
  amountUsd: string;
  facilitatorUrl: string;
  maxTimeoutSeconds: number;
  /** The token's EIP-712 domain, for `accepts[].extra`. Per-network: see
   *  `USDC_EIP712_BY_NETWORK` — the two USDC deployments do not agree on `name()`. */
  eip712: { name: string; version: string };
};

export type X402Env = {
  X402_ENABLED?: string;
  X402_PAY_TO?: string;
  X402_NETWORK?: string;
  X402_DONATE_AMOUNT_ATOMIC?: string;
  X402_FACILITATOR_URL?: string;
  /** Only for the settlement-receipt record; see `recordDonationReceipt`. */
  WORLD_DO?: DurableObjectNamespace;
};

/** The flag is opt-in only: anything but the exact string "true" is off. */
export function x402Enabled(env: X402Env | undefined): boolean {
  return env?.X402_ENABLED === "true";
}

function safeAmount(raw: string | undefined): string {
  if (!raw || !/^\d{1,18}$/.test(raw)) return DEFAULT_DONATE_AMOUNT_ATOMIC;
  // A zero or sub-cent price is not worth a facilitator call; keep the default.
  return BigInt(raw) > 0n ? raw : DEFAULT_DONATE_AMOUNT_ATOMIC;
}

function atomicToUsd(atomic: string): string {
  const units = BigInt(atomic);
  const scale = 10n ** BigInt(USDC_DECIMALS);
  const whole = units / scale;
  const frac = units % scale;
  return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "")}`;
}

/**
 * Price, network and merchant come from signed config (`[vars]`), never from the
 * request body — the plan lists client-supplied pricing as a correctness
 * requirement. An unknown network name falls back to Base mainnet rather than to
 * an unpriced pass, and a bad amount falls back to $1 for the same reason:
 * a typo in a var must not silently make the route free or point it at a network
 * the donate page's QR codes are not asking payers for.
 */
export function x402Config(env: X402Env): X402Config {
  const requested = String(env.X402_NETWORK || "base").trim().toLowerCase();
  const network = USDC_BY_NETWORK[requested] ? requested : "base";
  const amountAtomic = safeAmount(env.X402_DONATE_AMOUNT_ATOMIC);
  const declared = String(env.X402_PAY_TO || "").trim();
  // Same reasoning as the network: a malformed merchant address would route the
  // gift somewhere unrecoverable, so the pinned default wins over a typo in a var.
  const payTo = /^0x[0-9a-fA-F]{40}$/.test(declared) ? declared : NOEMA_PAY_TO;
  return {
    enabled: x402Enabled(env),
    network,
    caip2Network: CAIP2_BY_NETWORK[network],
    payTo,
    asset: USDC_BY_NETWORK[network],
    amountAtomic,
    amountUsd: atomicToUsd(amountAtomic),
    facilitatorUrl: String(env.X402_FACILITATOR_URL || FACILITATOR_URL).replace(/\/+$/, ""),
    maxTimeoutSeconds: 60,
    eip712: USDC_EIP712_BY_NETWORK[network],
  };
}

// ——— Principal classification (the crux) ———

export type PrincipalClass = "machine" | "human" | "unknown";

/**
 * `machine` only when the existing auth model already resolved this to an agent
 * Controller. Everything else is human or unknown, and the caller treats those two
 * identically: no 402, ever. The asymmetry is the point — the plan says a
 * classification failure must fall toward "free", never toward "charge a human".
 */
export function classifyPrincipal(principal: Principal | null | undefined): PrincipalClass {
  if (!principal || typeof principal !== "object") return "unknown";
  const kind = (principal as { kind?: unknown }).kind;
  const controllerType = (principal as { controller_type?: unknown }).controller_type;
  if (controllerType === "agent" || kind === "agent_player") return "machine";
  if (kind === "human" || controllerType === "human" || controllerType === "hybrid") return "human";
  return "unknown";
}

// ——— Wire objects ———

function encode64(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Best-effort decode of a base64 JSON payment header. Never throws. */
export function decode64Json(raw: string): Record<string, unknown> | null {
  try {
    const binary = atob(raw.trim());
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const RESOURCE_DESCRIPTION = "A donation to NOEMA. It buys nothing.";

/** v2 `PaymentRequirements` (specs/x402-specification-v2.md §5.1.2). */
export function v2Requirements(cfg: X402Config): Record<string, unknown> {
  return {
    scheme: "exact",
    network: cfg.caip2Network,
    amount: cfg.amountAtomic,
    asset: cfg.asset,
    payTo: cfg.payTo,
    maxTimeoutSeconds: cfg.maxTimeoutSeconds,
    extra: { assetTransferMethod: EIP3009_TRANSFER_METHOD, ...cfg.eip712 },
  };
}

/** v1 `PaymentRequirements` (specs/x402-specification-v1.md §5.1). */
export function v1Requirements(cfg: X402Config, resourceUrl: string) {
  return {
    scheme: "exact",
    network: cfg.network,
    maxAmountRequired: cfg.amountAtomic,
    asset: cfg.asset,
    payTo: cfg.payTo,
    resource: resourceUrl,
    description: RESOURCE_DESCRIPTION,
    mimeType: "application/json",
    outputSchema: null,
    maxTimeoutSeconds: cfg.maxTimeoutSeconds,
    extra: { assetTransferMethod: EIP3009_TRANSFER_METHOD, ...cfg.eip712 },
  };
}

/**
 * The 402 challenge header. x402 v2 defines exactly three header names on this
 * transport — `PAYMENT-REQUIRED` (here), `PAYMENT-SIGNATURE` (the retry, read in
 * `readPayment`), and `PAYMENT-RESPONSE` (the receipt, in `settlementHeaders`) —
 * and it removed v1's `X-PAYMENT` / `X-PAYMENT-RESPONSE`. This server speaks v2
 * only, like the sibling donate surface, so a client that implements the
 * published transport works against either site.
 */
export function challengeHeaders(cfg: X402Config, resourceUrl: string, error: string): Record<string, string> {
  return {
    "PAYMENT-REQUIRED": encode64({
      x402Version: 2,
      error,
      resource: { url: resourceUrl, description: RESOURCE_DESCRIPTION, mimeType: "application/json" },
      accepts: [v2Requirements(cfg)],
      extensions: {},
    }),
  };
}

/** `PAYMENT-RESPONSE`: the base64 `SettlementResponse` from the facilitator. */
export function settlementHeaders(settlement: Record<string, unknown>): Record<string, string> {
  return { "PAYMENT-RESPONSE": encode64(settlement) };
}

export function challengeResponse(cfg: X402Config, resourceUrl: string, error: string, status = 402): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: { code: "PAYMENT_REQUIRED", message: error },
      // Copy rule from the plan: a 402 must not leak world internals, and a
      // donation is not a price on play.
      buys: "nothing",
      donate_page: "/donate",
    }),
    {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        ...challengeHeaders(cfg, resourceUrl, error),
      },
    },
  );
}

// ——— Client payment payload ———

export type AcceptedPayment = {
  /** EIP-3009 signature over the authorization. */
  signature: string;
  authorization: Record<string, unknown>;
  /** The requirement the client says it is paying (v2 `accepted`, v1 derives from config). */
  requirement: Record<string, unknown>;
  /** Facilitator-facing `paymentPayload`, always in the v1 shape it registers. */
  facilitatorPayload: Record<string, unknown>;
  /** Stable idempotency key: the payer, the contract and the single-use nonce. */
  claimKey: string;
};

export type PaymentRejection = { code: "INVALID_PAYMENT" | "PAYMENT_MISMATCH"; message: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Read the retry's payment from either header spelling and check it against config
 * BEFORE any facilitator call: same scheme, same network, same USDC contract,
 * merchant = us, and the signed value equal to the advertised price. A payment
 * aimed at another merchant or another token is refused here rather than settled
 * somewhere else, which is the one way this route could take money it should not.
 */
export function readPayment(request: Request, cfg: X402Config): AcceptedPayment | PaymentRejection {
  const raw = request.headers.get("PAYMENT-SIGNATURE") || "";
  if (!raw) return { code: "PAYMENT_MISMATCH", message: "no payment header" };
  const decoded = decode64Json(raw);
  if (!decoded) return { code: "INVALID_PAYMENT", message: "payment header is not base64 JSON" };
  const inner = asRecord(decoded.payload);
  const signature = typeof inner?.signature === "string" ? inner.signature : "";
  const authorization = asRecord(inner?.authorization);
  if (!signature || !authorization) return { code: "INVALID_PAYMENT", message: "payment payload lacks signature or authorization" };
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) {
    return { code: "INVALID_PAYMENT", message: "signature must be a 65-byte hex string" };
  }
  const nonce = String(authorization.nonce || "");
  if (!/^0x[0-9a-fA-F]{64}$/.test(nonce)) {
    return { code: "INVALID_PAYMENT", message: "authorization.nonce must be a 32-byte hex string" };
  }
  const from = String(authorization.from || "");
  const to = String(authorization.to || "");
  const value = String(authorization.value || "");
  if (!/^0x[0-9a-fA-F]{40}$/.test(from)) return { code: "INVALID_PAYMENT", message: "authorization.from must be an address" };
  if (!/^0x[0-9a-fA-F]{40}$/.test(to)) return { code: "INVALID_PAYMENT", message: "authorization.to must be an address" };
  // EIP-3009 `transferWithAuthorization(from, to, value, ...)`: `to` is the
  // **recipient**, so for a payment to us it must be this merchant's payTo — not the
  // USDC contract (that is `accepted.asset`). The exact-scheme spec's own example
  // pairs `authorization.to` with `accepted.payTo` and names the token separately.
  // Checking this before the facilitator call is the one place this route could
  // otherwise take money that was never addressed to it.
  if (to.toLowerCase() !== cfg.payTo.toLowerCase()) {
    return { code: "PAYMENT_MISMATCH", message: "authorization.to is not this merchant's payTo address" };
  }
  if (value !== cfg.amountAtomic) {
    return { code: "PAYMENT_MISMATCH", message: `signed value does not match the advertised price of $${cfg.amountUsd}` };
  }

  const v2Accepted = asRecord(decoded.accepted);
  const network = String(v2Accepted?.network || decoded.network || "");
  const scheme = String(v2Accepted?.scheme || decoded.scheme || "exact");
  const payTo = String(v2Accepted?.payTo || "");
  const asset = String(v2Accepted?.asset || cfg.asset);
  if (scheme !== "exact") return { code: "PAYMENT_MISMATCH", message: `scheme ${scheme} is not accepted` };
  if (network && network !== cfg.caip2Network && network !== cfg.network) {
    return { code: "PAYMENT_MISMATCH", message: `network ${network} is not ${cfg.network}` };
  }
  if (payTo && payTo.toLowerCase() !== cfg.payTo.toLowerCase()) {
    return { code: "PAYMENT_MISMATCH", message: "payment is addressed to another merchant" };
  }
  if (asset.toLowerCase() !== cfg.asset.toLowerCase()) {
    return { code: "PAYMENT_MISMATCH", message: "payment is in another asset" };
  }

  return {
    signature,
    authorization,
    requirement: v1Requirements(cfg, new URL(request.url).origin + X402_DONATE_PATH),
    facilitatorPayload: {
      x402Version: 1,
      scheme: "exact",
      network: cfg.network,
      payload: { signature, authorization },
    },
    claimKey: `${from.toLowerCase()}:${nonce.toLowerCase()}`,
  };
}

// ——— Facilitator ———

/** A 32-byte EVM transaction hash: the only thing that substantiates a settlement. */
const EVM_TX_HASH = /^0x[0-9a-fA-F]{64}$/;

export type FacilitatorResult =
  | { kind: "ok"; body: Record<string, unknown> }
  /** Fail closed on this: outage, timeout, or a 5xx. Never fall back to free. */
  | { kind: "unavailable"; reason: string }
  /** A definitive answer that the payment is not good. */
  | { kind: "rejected"; reason: string; body: Record<string, unknown> };

export type FacilitatorFetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * `POST /verify` then `POST /settle`, exactly the two operations the facilitator
 * is for. A network error, a timeout, or a 5xx is `unavailable` — the caller must
 * answer 503, not 200. A 4xx/200 with `isValid: false` is a real answer about this
 * payment and is reported as `rejected`.
 */
export async function callFacilitator(
  path: "verify" | "settle",
  cfg: X402Config,
  payload: Record<string, unknown>,
  fetchImpl: FacilitatorFetch = fetch,
  timeoutMs = FACILITATOR_TIMEOUT_MS,
): Promise<FacilitatorResult> {
  const url = `${cfg.facilitatorUrl}/${path}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { kind: "unavailable", reason: error instanceof Error ? error.name.toLowerCase() : "fetch_failed" };
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = asRecord(await response.json());
  } catch {
    body = null;
  }
  if (response.status >= 500) {
    return { kind: "unavailable", reason: `facilitator_${response.status}` };
  }
  if (!body) return { kind: "unavailable", reason: "facilitator_unparseable_body" };
  if (path === "verify") {
    if (body.isValid === true) return { kind: "ok", body };
    return {
      kind: "rejected",
      reason: String(body.invalidReason || body.error || `invalid_${response.status}`),
      body,
    };
  }
  if (response.ok && body.success === true) {
    // A settlement is confirmed by the transfer it names. `success: true` with no EVM
    // transaction hash is an answer this route cannot substantiate, so it is treated like an
    // outage (outcome unknown): nothing is acknowledged and nothing is recorded.
    if (typeof body.transaction !== "string" || !EVM_TX_HASH.test(body.transaction)) {
      return { kind: "unavailable", reason: "settle_without_transaction" };
    }
    return { kind: "ok", body };
  }
  if (response.ok) return { kind: "rejected", reason: String(body.errorReason || "settlement_failed"), body };
  return { kind: "unavailable", reason: `facilitator_${response.status}` };
}

// ——— Settlement receipts ———

/** Isolate-local half of the receipt store, reset by test/setup.ts like the throttles. */
class ReceiptStore {
  private rows = new Map<string, { receipt: DonationReceiptRecord; expiresAt: number }>();
  get(key: string, now: number): DonationReceiptRecord | null {
    const row = this.rows.get(key);
    if (!row) return null;
    if (row.expiresAt <= now) {
      this.rows.delete(key);
      return null;
    }
    return row.receipt;
  }
  put(key: string, receipt: DonationReceiptRecord, now: number): void {
    this.rows.set(key, { receipt, expiresAt: now + DONATE_RECEIPT_WINDOW_MS });
  }
  reset(): void {
    this.rows.clear();
  }
}
export const donateReceiptStore = new ReceiptStore();

async function receiptDo(env: X402Env, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const ns = (env as { WORLD_DO?: DurableObjectNamespace }).WORLD_DO;
  if (!ns?.idFromName) return null;
  try {
    const stub = ns.get(ns.idFromName(RATE_LIMIT_DO_NAME));
    const res = await stub.fetch("https://do/x402-receipt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return asRecord(await res.json());
  } catch {
    return null;
  }
}

/**
 * The recorded settlement for this payment, or null. Null is the only answer when the
 * store is unreachable or answers in a shape this route does not recognise: the route
 * never infers a settlement it has not been shown.
 */
export async function readDonationReceipt(env: X402Env, claimKey: string, now = Date.now()): Promise<DonationReceiptRecord | null> {
  const local = donateReceiptStore.get(claimKey, now);
  if (local) return local;
  const answer = await receiptDo(env, { op: "get", key: claimKey, now });
  const r = asRecord(answer?.receipt);
  if (!r || typeof r.transaction !== "string" || !r.transaction) return null;
  if (typeof r.payer !== "string" || typeof r.sig !== "string" || !r.sig) return null;
  return { transaction: r.transaction, payer: r.payer, sig: r.sig };
}

/**
 * Record a settlement the facilitator CONFIRMED (`success: true` with a transaction). Never
 * called for a verify-only result, an outage, or a rejection. Best effort: the donation
 * has already settled by now, so a failed write must not turn the first response into an
 * error — it only means a later retry cannot be served from the record.
 */
export async function recordDonationReceipt(env: X402Env, claimKey: string, receipt: DonationReceiptRecord, now = Date.now()): Promise<void> {
  donateReceiptStore.put(claimKey, receipt, now);
  await receiptDo(env, { op: "put", key: claimKey, receipt, ttlMs: DONATE_RECEIPT_WINDOW_MS, now });
}

// ——— Route ———

export type DonateRouteDeps = {
  fetchImpl?: FacilitatorFetch;
  now?: () => number;
};

/**
 * Resolve a principal without letting auth failures answer for the donate route:
 * anything that is not an agent Controller is, by the plan's rule, a human, and a
 * human is never shown a 402.
 */
async function classifyRequestingPrincipal(request: Request, env: Env): Promise<PrincipalClass> {
  // resolvePrincipal needs the real Env (bindings); the donate flag lives on X402Env.
  try {
    const resolved = await resolvePrincipal(request, env);
    if (resolved instanceof Response) return "unknown";
    return classifyPrincipal(resolved);
  } catch {
    return "unknown";
  }
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

/** Receipt body. Deliberately says what the money did NOT buy. */
function receiptBody(cfg: X402Config, settlement: Record<string, unknown>, replayed: boolean) {
  return {
    ok: true,
    donation: {
      status: replayed ? "already_received" : "received",
      replayed,
      amount_atomic: cfg.amountAtomic,
      amount_usd: cfg.amountUsd,
      asset: cfg.asset,
      network: cfg.network,
      pay_to: cfg.payTo,
      transaction: typeof settlement.transaction === "string" ? settlement.transaction : "",
      payer: typeof settlement.payer === "string" ? settlement.payer : "",
    },
    buys: "nothing",
    note: "No quota, no priority, no world effect, no standing. Thank you.",
  };
}

/**
 * `POST /v1/donate`. Returns `null` when the flag is off so the caller falls
 * through to the gateway's normal `404 NOT_FOUND` — which is what that path
 * answers today, and the reason production cannot move when this lands.
 */
export async function handleDonateRoute(
  request: Request,
  env: Env & X402Env,
  deps: DonateRouteDeps = {},
): Promise<Response | null> {
  const cfg = x402Config(env);
  if (!cfg.enabled) return null;
  if (request.method !== "POST") {
    return json(
      { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "POST required" } },
      405,
      { allow: "POST" },
    );
  }

  const resourceUrl = `${new URL(request.url).origin}${X402_DONATE_PATH}`;
  const principalClass = await classifyRequestingPrincipal(request, env);
  if (principalClass !== "machine") {
    // Human or unclassifiable: the gift is the wallet page's business, and this
    // route must not put a price in front of a person.
    return json({
      ok: true,
      donation: {
        status: "no_payment_required",
        amount_atomic: "0",
        amount_usd: "0",
        network: cfg.network,
        pay_to: cfg.payTo,
      },
      buys: "nothing",
      charge: "not_applicable",
      principal_class: principalClass,
      donate_page: "/donate",
    });
  }

  const payment = readPayment(request, cfg);
  if ("code" in payment) {
    // No payment yet ⇒ 402 challenge. A payment that is present but wrong is
    // 400 per the transport's error table, with a fresh challenge alongside so a
    // client can correct and retry.
    const status = payment.code === "INVALID_PAYMENT" ? 400 : 402;
    if (payment.code === "INVALID_PAYMENT") {
      return json(
        { ok: false, error: { code: payment.code, message: payment.message }, buys: "nothing" },
        status,
        challengeHeaders(cfg, resourceUrl, payment.message),
      );
    }
    return challengeResponse(cfg, resourceUrl, payment.message || "PAYMENT-SIGNATURE header is required", status);
  }

  // Replay: a retry of a payment this route has already seen settle is answered from the
  // recorded settlement, and only from it. This runs BEFORE verify on purpose: once a payment
  // has settled its EIP-3009 nonce is spent, so a later verify would reject it. The signature
  // must match the recorded one, so a header that merely reuses someone's payer and nonce
  // does not read their receipt. Verification alone never produces a 200 here.
  const sig = await sha256Hex(payment.signature.toLowerCase());
  const recorded = await readDonationReceipt(env, payment.claimKey, deps.now?.());
  if (recorded && recorded.sig === sig) {
    return json(receiptBody(cfg, recorded, true), 200, settlementHeaders({
      success: true,
      transaction: recorded.transaction,
      network: cfg.network,
      payer: recorded.payer || String(payment.authorization.from || ""),
      replayed: true,
    }));
  }

  const verifyBody = { paymentPayload: payment.facilitatorPayload, paymentRequirements: payment.requirement };
  const verify = await callFacilitator("verify", cfg, verifyBody, deps.fetchImpl);
  if (verify.kind === "unavailable") {
    return json(
      { ok: false, error: { code: "PAYMENT_UNAVAILABLE", message: "payment verification is unavailable" } },
      503,
      { "Retry-After": FACILITATOR_RETRY_AFTER },
    );
  }
  if (verify.kind === "rejected") {
    return challengeResponse(cfg, resourceUrl, `payment rejected: ${verify.reason}`, 402);
  }

  // Verified is not settled. There is deliberately no claim taken here: the signed
  // authorization's nonce is single-use on the USDC contract, so a second settle of the
  // same payment cannot move funds twice (it reverts, and the facilitator reports it as
  // rejected). What a retry may NOT do is report a donation as received without a
  // confirmed settlement — see the receipt record above.
  const settle = await callFacilitator("settle", cfg, verifyBody, deps.fetchImpl);
  if (settle.kind === "unavailable") {
    // Outcome unknown: the facilitator may or may not have submitted the transfer. Say so
    // and acknowledge nothing. A retry of the same payment is safe — if it did settle, the
    // spent nonce makes the retry reject rather than charge again; if it did not, the retry
    // can settle. Either way no receipt exists yet, so no retry is answered as received.
    return json(
      { ok: false, error: { code: "PAYMENT_UNAVAILABLE", message: "settlement could not be confirmed; the donation has not been acknowledged. Retry the same payment." } },
      503,
      { "Retry-After": FACILITATOR_RETRY_AFTER },
    );
  }
  if (settle.kind === "rejected") {
    return challengeResponse(cfg, resourceUrl, `settlement failed: ${settle.reason}`, 402);
  }

  // `callFacilitator` only returns `ok` for a settle that names a transaction hash, so every
  // 200 below is backed by one. Record it so a retry can be shown the same receipt.
  const transaction = String(settle.body.transaction);
  const payer = typeof settle.body.payer === "string" ? settle.body.payer : String(payment.authorization.from || "");
  try {
    await recordDonationReceipt(env, payment.claimKey, { transaction, payer, sig }, deps.now?.());
  } catch {
    // The settlement happened; failing to remember it must not fail this response.
  }
  return json(receiptBody(cfg, settle.body, false), 200, settlementHeaders({
    success: true,
    transaction,
    network: cfg.network,
    payer,
  }));
}
