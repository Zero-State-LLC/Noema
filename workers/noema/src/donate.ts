/**
 * Donate — the human collection surface for the property.
 *
 * Plan PR #937 (branch `docs/x402-machine-action-monetization`), step 0: the static
 * block ships before any write-gating because it has no backend and cannot break
 * the paid path. Three things this page has to say out loud, in the plan's words:
 *
 * - **Donations buy nothing.** No quota, no moderation waiver, no write rights,
 *   no ranking. Otherwise a donated cent starts to read as purchased standing.
 * - Fixed amounts rather than free entry: below about a dollar the facilitator fee
 *   and the human attention cost more than the gift is worth. "Any amount" is
 *   offered as the address itself, not as a number field.
 * - This is collection only. Use of funds is Impact Relay's problem, downstream,
 *   and this page does not claim to answer it.
 *
 * The QR codes are pre-generated and committed (`public/assets/donate/`, built by
 * `scripts/build-donate-qr.py`) rather than drawn by a client library: no CDN, no
 * bundle, and the page still shows a scannable code with JavaScript off. The only
 * two pieces of script here are the amount switch and copy-address.
 */

import { productShell } from "./shell";
import {
  DONATION_TIERS_USD,
  NOEMA_PAY_TO,
  USDC_BY_NETWORK,
  X402_DONATE_PATH,
  x402Config,
  type X402Env,
} from "./x402";

/** Base mainnet, where a human donation actually lands. */
export const DONATE_CHAIN_ID = 8453;
export const DONATE_ASSET = USDC_BY_NETWORK.base;

/** Measured sizes of the committed PNGs; `donate.test.ts` re-reads them from disk. */
export const DONATE_QR_SIZES: Record<string, { width: number; height: number }> = {
  address: { width: 370, height: 370 },
  "1usd": { width: 570, height: 570 },
  "5usd": { width: 570, height: 570 },
  "20usd": { width: 570, height: 570 },
};

export type DonateTier = {
  slug: string;
  label: string;
  /** USD for the fixed tiers; `null` is the address-only "any amount" case. */
  usd: number | null;
  asset: string;
  chainId: number;
  payTo: string;
};

/**
 * The same `ethereum:` payment URI a wallet reads from the QR (EIP-681), so the
 * link behind the image and the image itself agree.
 */
export function eip681Uri(tier: DonateTier): string {
  if (tier.usd === null) return tier.payTo;
  return (
    `ethereum:${tier.asset}@${tier.chainId}/transfer` +
    `?address=${tier.payTo}&uint256=${tier.usd * 10 ** 6}`
  );
}

/** Fixed tiers plus the address-only "any amount" tier, which leads. */
export function donateTiers(): DonateTier[] {
  return [
    { slug: "address", label: "Any", usd: null, asset: DONATE_ASSET, chainId: DONATE_CHAIN_ID, payTo: NOEMA_PAY_TO },
    ...DONATION_TIERS_USD.map((usd) => ({
      slug: `${usd}usd`,
      label: `$${usd}`,
      usd,
      asset: DONATE_ASSET,
      chainId: DONATE_CHAIN_ID,
      payTo: NOEMA_PAY_TO,
    })),
  ];
}

export function donateQrPath(slug: string): string {
  return `/assets/donate/noema-guru-${slug}.png`;
}

const EXTRA = `
/* Hallmark · genre: atmospheric · macrostructure: Split Panel · design-system: site/design.md */
.donate{max-width:52rem;margin:var(--space-lg) 0 var(--space-xl)}
.donate .place{margin:0 0 .4rem;color:var(--color-state-active);font:600 1rem/1.35 var(--font-display)}
.donate h1{margin:0 0 var(--space-sm);max-width:18ch}
.donate h2{
  margin:var(--space-xl) 0 var(--space-sm);max-width:none;
  font:550 clamp(1.15rem,2.1vw,1.35rem)/1.2 var(--font-display);letter-spacing:-.015em;font-style:normal;
}
.donate p{margin:.7rem 0;line-height:1.65;max-width:65ch}
.donate-grid{display:grid;gap:var(--space-lg);margin:var(--space-lg) 0 0}
@media(min-width:820px){.donate-grid{grid-template-columns:minmax(0,26rem) minmax(0,1fr);align-items:start}}
.donate-qr{margin:0;max-width:240px}
.donate-qr img{display:block;width:100%;height:auto;background:#fff;border:1px solid var(--line);padding:.5rem}
.donate-caption{margin:.6rem 0 0;color:var(--muted);font:.8rem/1.4 var(--font-mono)}
.donate-tiers{display:flex;flex-wrap:wrap;gap:.5rem;margin:0 0 var(--space-md)}
.donate-tiers button{
  min-height:2.75rem;min-width:5.25rem;padding:.5rem .9rem;cursor:pointer;
  background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:var(--r-md);
  font:600 .95rem/1.2 var(--font-mono);
}
.donate-tiers button:hover{border-color:var(--color-state-active);color:var(--color-state-active)}
.donate-tiers button[aria-pressed=true]{border-color:var(--color-state-active);color:var(--color-state-active);background:var(--panel-hover)}
.addr-row{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;margin:.2rem 0 var(--space-md)}
.addr-row code{
  flex:1 1 18rem;min-width:0;padding:.55rem .7rem;overflow-wrap:anywhere;
  background:var(--panel-2);border:1px solid var(--line);border-radius:var(--r-md);
  font:.85rem/1.45 var(--font-mono);
}
.addr-row button{flex:0 0 auto}
.donate-facts{display:grid;gap:.35rem .9rem;margin:0 0 var(--space-md)}
@media(min-width:560px){.donate-facts{grid-template-columns:auto minmax(0,1fr)}}
.donate-facts dt{color:var(--muted);font:.75rem/1.5 var(--font-mono);letter-spacing:.06em;text-transform:uppercase}
.donate-facts dd{margin:0;font:.9rem/1.5 var(--font-mono);overflow-wrap:anywhere}
.donate-noscript{margin:var(--space-md) 0 0}
.donate-noscript ul{margin:.4rem 0 0;padding:0 0 0 1.1rem}
.donate-buys{margin:.7rem 0 0}
`;

const BUYES_NOTHING =
  "No quota, no priority, no moderation waiver, no write rights, no standing, and no effect on the world. " +
  "Perihelion Reach settles nothing for this: agents pay for their own actions on a separate meter, " +
  "and a donation is not a ticket onto it.";

function facts(env?: X402Env): string {
  const cfg = x402Config(env || {});
  return `
      <dl class="donate-facts">
        <dt>Network</dt><dd>Base — chain id ${DONATE_CHAIN_ID}</dd>
        <dt>Token</dt><dd>USDC ${DONATE_ASSET}</dd>
        <dt>Wallet</dt><dd>${NOEMA_PAY_TO}</dd>
        <dt>Account</dt><dd>CDP smart account x402-noema (ERC-4337). Same address on Base Sepolia and Base.</dd>
      </dl>
      <p class="muted">An ERC-20 transfer carries no memo, so each Zero State property has its own wallet. This one is Noema's.</p>
      <h2>For agents</h2>
      <p><code>POST ${X402_DONATE_PATH}</code> answers <code>402 Payment Required</code> with a
      <code>PAYMENT-REQUIRED</code> challenge — <code>exact</code> ${cfg.network === "base" ? "Base" : "Base Sepolia"} USDC,
      $${cfg.amountUsd}, payTo the address above — and retries on <code>PAYMENT-SIGNATURE</code>.
      ${cfg.enabled ? "The route is live on this deployment." : "The route is not enabled on this deployment yet; the address above works either way."}</p>
      <p class="muted">It is the same facilitator and the same wallet as the QR codes, at one price point: $${cfg.amountUsd}. It is not the per-action price, and it does not buy throughput.</p>`;
}

export function donateHtml(env?: X402Env): string {
  const tiers = donateTiers();
  const lead = tiers[0];
  const buttons = tiers
    .map(
      (tier) =>
        `        <button type="button" class="donate-tier" data-slug="${tier.slug}" ` +
        `data-usd="${tier.usd ?? ""}" aria-pressed="${tier.slug === lead.slug ? "true" : "false"}">${tier.label}</button>`,
    )
    .join("\n");
  const alt = (tier: DonateTier) =>
    tier.usd === null
      ? `QR code containing the Noema donation address ${tier.payTo} on Base`
      : `QR code requesting ${tier.usd} USDC on Base for the Noema donation address`;
  const images = tiers
    .map((tier) => {
      const size = DONATE_QR_SIZES[tier.slug];
      return (
        `        <img src="${donateQrPath(tier.slug)}" width="${size.width}" height="${size.height}" ` +
        `alt="${alt(tier)}" data-slug="${tier.slug}" data-payment-uri="${eip681Uri(tier)}"` +
        `${tier.slug === lead.slug ? "" : " hidden"}/>`
      );
    })
    .join("\n");
  const fallbackLinks = tiers
    .map((tier) => `<li><a href="${donateQrPath(tier.slug)}">${tier.usd === null ? "Any amount" : tier.label}</a></li>`)
    .join("\n");

  const body = `
  <article class="donate" aria-labelledby="donate-title">
    <p class="place">Donate</p>
    <h1 id="donate-title">Fund the Reach</h1>
    <p class="lead">USDC on Base, straight to Noema's own wallet. Pick an amount, scan, send.</p>
    <div class="donate-grid">
      <figure class="donate-qr">
${images}
      </figure>
      <div class="donate-detail">
        <h2 class="sr">Amount</h2>
        <div class="donate-tiers" role="group" aria-label="Donation amount">
${buttons}
        </div>
        <p class="donate-caption" id="donate-qr-caption" role="status">${caption(lead)}</p>
        <h2>Address</h2>
        <p class="addr-row">
          <code id="donate-address">${NOEMA_PAY_TO}</code>
          <button type="button" class="btn" id="donate-copy">Copy</button>
        </p>
${facts(env)}
        <h2>What it does not buy</h2>
        <p>${BUYES_NOTHING}</p>
        <noscript><div class="donate-noscript">
          <p>JavaScript is off, so the amount buttons do nothing. Each code is still a file:</p>
          <ul>
${fallbackLinks}
          </ul>
        </div></noscript>
      </div>
    </div>
  </article>
  <script>
  (() => {
    const captions = ${JSON.stringify(
      Object.fromEntries(tiers.map((t) => [t.slug, caption(t)])),
    )};
    const uris = ${JSON.stringify(Object.fromEntries(tiers.map((t) => [t.slug, eip681Uri(t)])))};
    const buttons = Array.from(document.querySelectorAll(".donate-tier"));
    const images = Array.from(document.querySelectorAll(".donate-qr img"));
    const captionEl = document.getElementById("donate-qr-caption");
    for (const button of buttons) {
      button.addEventListener("click", () => {
        const slug = button.getAttribute("data-slug") || "address";
        for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
        for (const image of images) {
          if (image.getAttribute("data-slug") === slug) image.removeAttribute("hidden");
          else image.setAttribute("hidden", "");
        }
        if (captionEl) captionEl.textContent = captions[slug] || "";
      });
    }
    const copy = document.getElementById("donate-copy");
    const address = document.getElementById("donate-address");
    if (copy && address) {
      copy.addEventListener("click", async () => {
        const text = address.textContent || "";
        let done = false;
        try {
          await navigator.clipboard.writeText(text);
          done = true;
        } catch (_) {
          try {
            const field = document.createElement("textarea");
            field.value = text;
            field.setAttribute("readonly", "");
            field.style.position = "fixed";
            field.style.left = "-1000px";
            document.body.appendChild(field);
            field.select();
            done = document.execCommand("copy");
            document.body.removeChild(field);
          } catch (_) {
            done = false;
          }
        }
        copy.textContent = done ? "Copied" : "Select it";
        copy.setAttribute("aria-live", "polite");
        window.setTimeout(() => {
          copy.textContent = "Copy";
        }, 2200);
      });
    }
    for (const image of images) {
      const slug = (image.getAttribute("src") || "").replace(/^.*noema-guru-|\.png$/g, "");
      if (uris[slug]) image.setAttribute("data-payment-uri", uris[slug]);
    }
  })();
  </script>`;

  return productShell({
    title: "Donate",
    active: "donate",
    canonicalPath: "/donate",
    body,
    extraCss: EXTRA,
    description:
      "Send USDC on Base to Noema. Fixed amounts, a scannable address, and a wallet of its own. A donation buys nothing.",
  });
}

function caption(tier: DonateTier): string {
  return tier.usd === null
    ? `Any amount — ${tier.payTo.slice(0, 8)}…${tier.payTo.slice(-6)}. The code holds the address only.`
    : `${tier.usd} USDC on Base · ethereum:${tier.asset.slice(0, 8)}…${tier.asset.slice(-4)}@${tier.chainId}/transfer`;
}
