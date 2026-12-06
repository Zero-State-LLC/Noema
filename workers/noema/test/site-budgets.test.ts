/**
 * S0 guardrails for the five public pages (docs/redesign/baseline-and-recommendations.md):
 * HTML weight, third-party hosts, image and font ceilings, and LCP image hints.
 *
 * Ceilings sit about 10% above the sizes measured on 2026-12-05. Raise one only
 * with the reason in the PR; a page that outgrows its ceiling should shed weight first.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { FONT_PRELOADS } from "../src/theme/font-faces";
import type { Env } from "../src/types";

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const KiB = 1024;

/** Raw served HTML ceilings, bytes. Home's 48 KiB matches r4-s5-s7-a11y-and-home. */
const PAGES: Array<{ path: string; ceiling: number }> = [
  { path: "/", ceiling: 48 * KiB },
  { path: "/manifesto", ceiling: 56 * KiB },
  { path: "/connect", ceiling: 68 * KiB },
  { path: "/study", ceiling: 64 * KiB },
  { path: "/privacy", ceiling: 40 * KiB },
];

/**
 * Pages whose first image is the largest paint: it must load eagerly, first. Study left this list in S4:
 * its figure is now an inline SVG of the Reach (page-art.ts), so it has no image to wait for.
 */
const LCP_IMAGE_PAGES = ["/"];

const env = { NOEMA_ENV: "production" } as unknown as Env;

async function served(path: string): Promise<string> {
  const res = await worker.fetch(new Request(`https://noema.guru${path}`), env);
  expect(res.status, path).toBe(200);
  return res.text();
}

function tags(html: string, name: string): string[] {
  return html.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) ?? [];
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"));
  return m ? m[1] : null;
}

/** Every URL a tag would fetch: src, href, and each srcset candidate. */
function fetchedUrls(tag: string): string[] {
  const out: string[] = [];
  for (const name of ["src", "href"]) {
    const v = attr(tag, name);
    if (v) out.push(v);
  }
  const set = attr(tag, "srcset");
  if (set) for (const part of set.split(",")) out.push(part.trim().split(/\s+/)[0]);
  return out;
}

function isSameOrigin(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  if (url.startsWith("data:")) return true;
  return url.startsWith("https://noema.guru/") || url === "https://noema.guru";
}

function size(rel: string): number {
  return statSync(join(PUBLIC, rel)).size;
}

describe("S0 page weight", () => {
  for (const { path, ceiling } of PAGES) {
    it(`${path} HTML stays under ${ceiling / KiB} KiB`, async () => {
      const html = await served(path);
      expect(Buffer.byteLength(html, "utf8")).toBeLessThan(ceiling);
    });
  }

  it("/ with the portrait stays under 72 KiB and loads no image", async () => {
    // Owner decision 2 (2026-12-05) server-renders the world on Home: 65 KiB measured with the
    // 2026-12-05 record. The route graph is inline SVG, so the portrait adds no image request.
    const record = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "watch-live-public-2026-12-05.json"), "utf8");
    const world = {
      ...env,
      WORLD_DO: { idFromName: (name: string) => name, get: () => ({ fetch: async () => new Response(record) }) },
    } as unknown as Env;
    const res = await worker.fetch(new Request("https://noema.guru/"), world);
    const html = await res.text();
    expect(html).toContain('class="portrait"');
    expect(Buffer.byteLength(html, "utf8")).toBeLessThan(72 * KiB);
    expect(tags(html, "img")).toEqual([]);
  });
});

describe("S0 third-party hosts", () => {
  for (const { path } of PAGES) {
    it(`${path} fetches scripts, styles, fonts and images from noema.guru only`, async () => {
      const html = await served(path);
      const fetched = ["script", "link", "img", "source"].flatMap((name) => tags(html, name).flatMap(fetchedUrls));
      expect(fetched.length).toBeGreaterThan(0);
      expect(fetched.filter((url) => !isSameOrigin(url))).toEqual([]);
      expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    });
  }
});

describe("S0 images and fonts", () => {
  it("every image on the five pages declares its size and exists in public/", async () => {
    for (const { path } of PAGES) {
      const html = await served(path);
      for (const img of tags(html, "img")) {
        expect(attr(img, "width"), `${path} ${img}`).toMatch(/^\d+$/);
        expect(attr(img, "height"), `${path} ${img}`).toMatch(/^\d+$/);
      }
      for (const url of ["img", "source"].flatMap((name) => tags(html, name).flatMap(fetchedUrls))) {
        if (url.startsWith("data:")) continue;
        const rel = url.replace("https://noema.guru", "").replace(/^\//, "").split("?")[0];
        expect(statSync(join(PUBLIC, rel)).isFile(), `${path} ${url}`).toBe(true);
      }
    }
  });

  it("the largest image on Home loads first and is never lazy", async () => {
    for (const path of LCP_IMAGE_PAGES) {
      const html = await served(path);
      const first = tags(html, "img")[0];
      expect(first, path).toBeDefined();
      expect(attr(first, "fetchpriority"), path).toBe("high");
      expect(attr(first, "loading"), path).not.toBe("lazy");
      const picture = html.slice(html.lastIndexOf("<picture", html.indexOf(first)), html.indexOf(first));
      expect(picture, path).toContain('type="image/avif"');
      expect(picture, path).toContain('type="image/webp"');
    }
  });

  it("modern image encodes stay under their ceilings", () => {
    expect(size("assets/hero-table.avif")).toBeLessThan(112 * KiB);
    expect(size("assets/hero-table.webp")).toBeLessThan(150 * KiB);
    expect(size("assets/study-traces.avif")).toBeLessThan(8 * KiB);
    expect(size("assets/study-traces.webp")).toBeLessThan(10 * KiB);
    expect(size("assets/study-traces-640.avif")).toBeLessThan(4 * KiB);
    expect(size("assets/study-traces-640.webp")).toBeLessThan(4 * KiB);
  });

  it("self-hosted fonts stay small, licensed, and preloaded sparingly", () => {
    const dir = join(PUBLIC, "assets", "fonts");
    const woff2 = readdirSync(dir).filter((f) => f.endsWith(".woff2"));
    expect(woff2.length).toBeGreaterThan(0);
    const total = woff2.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
    expect(total).toBeLessThan(288 * KiB);
    expect(FONT_PRELOADS.length).toBeLessThanOrEqual(2);
    for (const href of FONT_PRELOADS) expect(size(href.replace(/^\//, ""))).toBeLessThan(48 * KiB);
    expect(readFileSync(join(dir, "OFL.txt"), "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });
});
