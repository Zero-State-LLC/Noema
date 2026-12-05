/**
 * The CSP says exactly where fonts come from: this origin.
 *
 * HOSTED-FIRST-ENTRY pins the typography -- Syne for display, IBM Plex Sans and
 * Mono for interface and machine text. Until 2026-09-01 the pages asked Google
 * Fonts for them while the CSP allowed neither Google host, so every public
 * page rendered in system fallback (observed live against Worker c681fd71: the
 * token stack and a plain system stack produced identical text widths to the
 * hundredth of a pixel). The cause was font-src: absent, it inherited
 * `default-src 'self'` and blocked the woff2 files.
 *
 * Since 2026-12 the same files are served from public/assets/fonts/, so the
 * Google hosts are gone from the policy. font-src stays declared, and these
 * tests pin that no third-party font or stylesheet host comes back.
 */
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

async function cspFor(path: string): Promise<string> {
  const res = await worker.fetch(
    new Request(`https://noema.guru${path}`),
    {} as Env,
  );
  return res.headers.get("content-security-policy") || "";
}

function directive(csp: string, name: string): string {
  const found = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  return found || "";
}

describe("HTML CSP admits fonts and stylesheets from this origin only", () => {
  it("serves a CSP on the public door", async () => {
    expect(await cspFor("/watch")).toContain("default-src 'self'");
  });

  it("style-src admits no third-party stylesheet host", async () => {
    const styleSrc = directive(await cspFor("/watch"), "style-src");
    expect(styleSrc.split(/\s+/)).toEqual(["style-src", "'self'", "'unsafe-inline'"]);
  });

  it("font-src is declared, not inherited, and is this origin only", async () => {
    // The 2026-09-01 bug: font-src absent inherits default-src 'self'. It is
    // 'self' either way now, but the policy states it.
    const fontSrc = directive(await cspFor("/watch"), "font-src");
    expect(fontSrc, "font-src must be declared, not inherited").not.toBe("");
    expect(fontSrc.split(/\s+/)).toEqual(["font-src", "'self'"]);
  });

  it("no Google Fonts host remains anywhere in the policy", async () => {
    const csp = await cspFor("/watch");
    expect(csp).not.toContain("fonts.googleapis.com");
    expect(csp).not.toContain("fonts.gstatic.com");
  });

  it("stays otherwise closed", async () => {
    const csp = await cspFor("/watch");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    // The font and style directives carry no wildcard, and no third-party
    // image origin is admitted. connect-src
    // keeps its pre-existing localhost port wildcards for dev, plus the
    // GA4 collect hosts.
    expect(directive(csp, "style-src")).not.toContain("*");
    expect(directive(csp, "font-src")).not.toContain("*");
    // Third-party script origins: the zone-injected Cloudflare Web Analytics
    // beacon, and Google's gtag (exact host, no wildcard, no unsafe-eval).
    expect(directive(csp, "script-src").split(/\s+/).filter((s) => s.startsWith("https://"))).toEqual([
      "https://static.cloudflareinsights.com",
      "https://www.googletagmanager.com",
    ]);
    expect(directive(csp, "script-src")).not.toContain("*");
    // Pin the complete WATCH directive. The mesh decoder needs WebAssembly,
    // while the separate JavaScript 'unsafe-eval' permission stays forbidden.
    expect(directive(csp, "script-src").split(/\s+/)).toEqual([
      "script-src", "'self'", "'wasm-unsafe-eval'", "'unsafe-inline'",
      "https://static.cloudflareinsights.com", "https://www.googletagmanager.com",
    ]);
    expect(directive(csp, "img-src")).not.toContain("https://");
    expect(directive(csp, "connect-src")).toContain("https://*.google-analytics.com");
    expect(directive(csp, "connect-src")).toContain("https://*.analytics.google.com");
    expect(directive(csp, "connect-src")).toContain("https://*.googletagmanager.com");
  });

  it("applies to every HTML surface, not just /watch", async () => {
    for (const path of ["/watch", "/connect", "/", "/manifesto", "/study"]) {
      const csp = await cspFor(path);
      expect(directive(csp, "style-src"), path).not.toContain("https://");
      expect(directive(csp, "font-src").split(/\s+/), path).toEqual(["font-src", "'self'"]);
    }
  });
});
