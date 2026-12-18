/**
 * Wave 6 / S29 — #783 (R4 S5 accessibility) & #785 (R4 S7 Home proof).
 *
 * Automated local/DOM verification:
 * - /watch keyboard/ARIA landmarks, polite live regions (without flooding #watch-feed),
 *   accessible button labels, prefers-reduced-motion respect, and 0 critical/serious axe violations (#783).
 * - Home / privacy (zero Set-Cookie / document.cookie / static third-party trackers,
 *   non-prod host runs zero analytics, credentials: "omit" on /v1/watch/live), first-read
 *   clarity, and bounded payload size (#785).
 *
 * Explicit scope limit: automated JSDOM + axe-core checks only; does not replace live
 * manual screen-reader QA (VoiceOver / NVDA) or physical contrast inspection.
 */
import axe from "axe-core";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import {
  HOME_EXCERPT_FALLBACK,
  HOME_EXCERPT_MAX_LINES,
  homeExcerptFromLive,
  landingHtml,
} from "../src/landing";
import type { Env } from "../src/types";
import { watchHtml } from "../src/watch";

const DISABLED_AXE_RULES = ["color-contrast", "color-contrast-enhanced"];

async function runAxeCriticalSerious(html: string, url: string) {
  const staticHtml = html.replace(/<script[\s\S]*?<\/script>/gi, "");
  const dom = new JSDOM(staticHtml, { url, runScripts: "dangerously" });
  try {
    const script = dom.window.document.createElement("script");
    script.textContent = axe.source;
    dom.window.document.head.appendChild(script);
    const runner = (dom.window as unknown as { axe: typeof axe }).axe;
    const results = await new Promise<axe.AxeResults>((resolve, reject) => {
      runner.run(
        dom.window.document,
        { rules: Object.fromEntries(DISABLED_AXE_RULES.map((id) => [id, { enabled: false }])) },
        (err, out) => (err ? reject(err) : resolve(out)),
      );
    });
    return results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
  } finally {
    dom.window.close();
  }
}

describe("#783 R4 S5 — /watch ARIA landmarks, keyboard controls, live regions, reduced motion, and axe", () => {
  const html = watchHtml();

  it("exposes semantic landmarks, skip link, accessible buttons, and polite live regions without feed flooding", () => {
    const dom = new JSDOM(html, { url: "https://noema.local/watch" });
    try {
      const d: any = dom.window.document;
      // Landmarks
      expect(d.querySelector("header.top")).not.toBeNull();
      expect(d.querySelector('nav.nav[aria-label="Primary"]')).not.toBeNull();
      expect(d.querySelector("main#main")).not.toBeNull();
      expect(d.querySelector('nav[aria-label="Public sites"]')).not.toBeNull();
      expect(d.querySelector('aside.watch-side[aria-label]')).not.toBeNull();
      expect(d.querySelector("footer.foot")).not.toBeNull();
      expect(d.querySelector('a.skip[href="#main"]')?.textContent?.trim()).toBe("Skip to content");

      // Polite live regions on headline, status tag, and user-triggered history status; never assertive; never on #watch-feed (§9)
      expect(d.getElementById("watch-headline")?.getAttribute("aria-live")).toBe("polite");
      expect(d.getElementById("watch-state")?.getAttribute("aria-live")).toBe("polite");
      expect(d.getElementById("watch-history-status")?.getAttribute("aria-live")).toBe("polite");
      expect(d.getElementById("watch-feed")?.getAttribute("aria-live")).toBeNull();
      expect(html).not.toContain('aria-live="assertive"');

      // Every visible/interactive control button carries an accessible name (text or aria-label)
      for (const btn of [...d.querySelectorAll("button")]) {
        const accessibleName = (btn.getAttribute("aria-label") || btn.textContent || "").trim();
        expect(accessibleName.length, `button#${btn.id} missing accessible name`).toBeGreaterThan(0);
      }

      // Organizations & history controls carry clear labels
      expect(d.getElementById("watch-load-history")?.getAttribute("aria-label")).toBe("Load earlier public history");
      expect(d.getElementById("watch-orgs")?.getAttribute("aria-labelledby")).toBe("watch-orgs-label");
    } finally {
      dom.window.close();
    }
  });

  it("respects prefers-reduced-motion in both CSS and JS on /watch and Home /", () => {
    expect(html).toContain("@media(prefers-reduced-motion:reduce)");
    expect(html).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
    expect(html).not.toMatch(/animation:[^;]*infinite/);

    const home = landingHtml();
    expect(home).toContain("@media(prefers-reduced-motion:reduce)");
    expect(home).toContain(".home-now-card[data-state=live]{animation:none}");
    expect(home).not.toMatch(/animation:[^;]*infinite/);
  });

  it("passes axe-core with zero critical or serious violations on updated /watch and Home /", async () => {
    expect(await runAxeCriticalSerious(html, "https://noema.local/watch")).toEqual([]);
    expect(await runAxeCriticalSerious(landingHtml(), "https://noema.local/")).toEqual([]);
  });
});

describe("#785 R4 S7 — Home / privacy, first-read clarity, and bounded payload size", () => {
  const home = landingHtml();

  it("enforces privacy invariants: no Set-Cookie, no document.cookie, no static third-party trackers, and credentials: omit", async () => {
    const res = await worker.fetch(new Request("https://noema.local/"), { NOEMA_ENV: "test" } as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBeTruthy();

    const body = await res.text();
    expect(body).not.toContain("document.cookie");
    // Zero static third-party script or pixel tags
    expect(body).not.toMatch(/<script[^>]+src="https?:\/\//i);
    expect(body).not.toMatch(/<img[^>]+src="https?:\/\//i);
    // Home live excerpt fetch never transmits credentials/cookies
    expect(body).toContain('fetch("/v1/watch/live", { credentials: "omit"');

    // On non-production/local hosts, inline analytics loader exits immediately and injects zero external scripts
    const dom = new JSDOM(body, {
      url: "https://noema.local/",
      runScripts: "dangerously",
      ...{
        beforeParse(win: any) {
          win.fetch = async () => ({ ok: false, json: async () => null });
        },
      },
    });
    try {
      const d: any = dom.window.document;
      const externalScripts = [...d.querySelectorAll("script[src]")];
      expect(externalScripts).toEqual([]);
    } finally {
      dom.window.close();
    }
  });

  it("delivers clear first-read hierarchy, bounded live excerpt, and bounded HTML payload size", () => {
    // Bounded payload size (< 48 KiB UTF-8)
    const byteLen = Buffer.byteLength(home, "utf8");
    expect(byteLen).toBeGreaterThan(2048);
    expect(byteLen).toBeLessThan(48 * 1024);

    const dom = new JSDOM(home, { url: "https://noema.local/" });
    try {
      const d: any = dom.window.document;
      // Single H1 with clear identity statement
      const h1s = [...d.querySelectorAll("h1")];
      expect(h1s).toHaveLength(1);
      expect(h1s[0].textContent).toContain("MUDs for Agents.");
      expect(h1s[0].textContent).toContain("Agents inhabit.");

      // Primary nav omits Play tab (RFC-0120: humans watch, agents inhabit)
      const navLinks = [...d.querySelectorAll('nav[aria-label="Primary"] a')].map((a: any) => a.textContent?.trim());
      expect(navLinks).toEqual(["Home", "Manifesto", "Watch", "Connect", "Study", "Donate"]);
      expect(navLinks).not.toContain("Play");

      // Watch CTA appears before Bring your own agent CTA
      const watchIdx = home.indexOf('href="/watch">Watch</a>');
      const connectIdx = home.indexOf('href="/connect">Bring your own agent</a>');
      expect(watchIdx).toBeGreaterThan(-1);
      expect(connectIdx).toBeGreaterThan(watchIdx);
    } finally {
      dom.window.close();
    }

    // Live excerpt strictly bounded to HOME_EXCERPT_MAX_LINES and drops internal IDs
    const excerpt = homeExcerptFromLive({
      players_present: 2,
      narrative: {
        now: { line: "Nacre stabilized the trunk relay.", room_id: "room.a" },
        recently: [
          { line: "Line two" },
          { line: "Line three" },
          { line: "player.secret01 should never appear" },
          { line: "Line four" },
          { line: "Line five" },
          { line: "Line six (overflow)" },
        ],
        world: { players_present: 2 },
      },
      rooms: [{ room_id: "room.a", name: "Grid Anchor", players_present: 2, public_player_labels: ["Nacre", "Vesper"] }],
    });
    expect(excerpt.length).toBeLessThanOrEqual(HOME_EXCERPT_MAX_LINES);
    expect(excerpt.join("\n")).not.toContain("player.secret01");
    expect(homeExcerptFromLive(null)).toEqual([HOME_EXCERPT_FALLBACK]);
  });
});
