/**
 * Opt-in live probe against the public Coinbase facilitator (no CI dependency).
 *
 *   NOEMA_X402_LIVE_PROBE=1 npx vitest run test/x402-live-facilitator.test.ts
 *
 * Skipped by default so the suite never depends on a third party's uptime or on a
 * funded wallet. What it does prove, and what the stubbed suite cannot: that the
 * exact `PAYMENT-REQUIRED` challenge this gateway emits and the exact
 * `POST /verify` body it sends are accepted by the deployed facilitator, which
 * then answers from its own EVM scheme handler. What it does NOT prove: on-chain
 * settlement. The signature below is a filler, so the honest answer from a live
 * facilitator is a signature-level rejection — 402, not 503 — and that mapping is
 * the thing asserted.
 */
import { describe, expect, it } from "vitest";
import {
  callFacilitator,
  challengeHeaders,
  decode64Json,
  readPayment,
  x402Config,
} from "../src/x402";

const LIVE = process.env.NOEMA_X402_LIVE_PROBE === "1";
const cfg = x402Config({ X402_ENABLED: "true" });

function fillerPaymentHeader(): string {
  const payload = {
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: cfg.caip2Network,
      amount: cfg.amountAtomic,
      asset: cfg.asset,
      payTo: cfg.payTo,
      maxTimeoutSeconds: cfg.maxTimeoutSeconds,
      extra: { assetTransferMethod: "eip3009", ...cfg.eip712 },
    },
    payload: {
      signature: `0x${"cd".repeat(65)}`,
      authorization: {
        from: "0x1111111111111111111111111111111111111111",
        // EIP-3009 `to` is the recipient: this merchant, not the token contract.
        to: cfg.payTo,
        value: cfg.amountAtomic,
        validAfter: "1700000000",
        validBefore: "9999999999",
        nonce: `0x${"ab".repeat(32)}`,
      },
    },
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

describe.skipIf(!LIVE)("live facilitator probe (NOEMA_X402_LIVE_PROBE=1)", () => {
  it("emits a challenge the deployed facilitator can read, and maps its answer to 402 not 503", async () => {
    const headers = challengeHeaders(cfg, "https://noema.guru/v1/donate", "PAYMENT-SIGNATURE header is required");
    const v2 = decode64Json(headers["PAYMENT-REQUIRED"]);
    expect(v2?.x402Version).toBe(2);
    expect(headers["X-PAYMENT"]).toBeUndefined();

    const request = new Request("https://noema.guru/v1/donate", {
      method: "POST",
      headers: { "PAYMENT-SIGNATURE": fillerPaymentHeader() },
    });
    const payment = readPayment(request, cfg);
    expect("code" in payment).toBe(false);
    if ("code" in payment) return;
    const body = { paymentPayload: payment.facilitatorPayload, paymentRequirements: payment.requirement };

    const verify = await callFacilitator("verify", cfg, body);
    const settle = await callFacilitator("settle", cfg, body);
    // Real answers land as `rejected` (a 402 the client can act on). `unavailable`
    // here means the facilitator did not understand us or was down, which the
    // route would answer 503 — a false alarm, and the bug this probe guards.
    expect(verify.kind, JSON.stringify(verify)).toBe("rejected");
    expect(settle.kind, JSON.stringify(settle)).toBe("rejected");
    if (verify.kind !== "rejected" || settle.kind !== "rejected") return;
    expect(String(verify.body.invalidReason)).toMatch(/exact_evm/);
  }, 60_000);
});
