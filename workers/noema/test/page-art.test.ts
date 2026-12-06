/**
 * S4 page art: Manifesto, Connect and Study each carry their own still of the Reach's route graph,
 * drawn from the world map with Home's layout. The fixture is the public /v1/watch/live record
 * of 2026-12-05, the same one the Home portrait tests use.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { CHAMBER_MAP_ENTRY_ROOM_ID } from "../src/chamber-map-graph";
import { connectHtml } from "../src/connect";
import { GRAPH_H, GRAPH_W, layoutSites, portraitFromLive } from "../src/home-portrait";
import { manifestoHtml } from "../src/manifesto";
import {
  connectArtHtml,
  manifestoArtHtml,
  PAGE_ART_CSS,
  reachMap,
  STUDY_H,
  STUDY_W,
  studyArtSvg,
  studySitePositions,
} from "../src/page-art";
import { studyHtml } from "../src/study";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "watch-live-public-2026-12-05.json");
const live = (): unknown => JSON.parse(readFileSync(FIXTURE, "utf8"));

// The tests' tsconfig has no DOM lib, so the document is untyped, as in home-portrait.test.ts.
function doc(html: string): any {
  return new JSDOM(html).window.document;
}

describe("reachMap", () => {
  const m = reachMap();
  const p = portraitFromLive(live())!;

  it("is the map in the public WATCH record: the same sites and routes Home draws", () => {
    expect(m.sites.map((s) => s.slug)).toEqual(p.sites.map((s) => s.slug));
    expect(m.sites.map((s) => s.name)).toEqual(p.sites.map((s) => s.name));
    const key = (rs: Array<[string, string]>): string[] => rs.map((r) => r.join("|")).sort();
    expect(key(m.routes)).toEqual(key(p.routes));
  });

  it("places every site where Home's portrait places it", () => {
    const here = layoutSites(
      m.sites.map((s) => s.slug),
      m.routes,
    );
    const home = layoutSites(
      p.sites.map((s) => s.slug),
      p.routes,
    );
    expect(here).toEqual(home);
  });

  it("names the world's entry room as where a new agent enters", () => {
    expect(`room.${m.entry.slug}`).toBe(CHAMBER_MAP_ENTRY_ROOM_ID);
    expect(m.entry.name).toBe("Civic Exchange");
  });
});

describe("Manifesto art", () => {
  it("shows the whole Reach, calm, after the opening and before the first section", () => {
    const d = doc(manifestoHtml());
    const fig = d.querySelector("article.manifesto figure.page-art")!;
    expect(fig).not.toBeNull();
    expect(fig.previousElementSibling?.textContent).toBe("What happens there matters because it persists.");
    expect(fig.nextElementSibling?.tagName).toBe("H2");
    expect(fig.querySelectorAll("svg circle")).toHaveLength(10);
    expect(fig.querySelectorAll("svg line")).toHaveLength(12);
    expect(fig.querySelector(".is-lit")).toBeNull();
    expect(fig.querySelector("figcaption")?.textContent).toBe("Perihelion Reach: 10 sites and the 12 routes between them.");
  });

  it("is decoration: hidden from assistive technology, no links, no script", () => {
    const fig = doc(manifestoArtHtml()).querySelector("figure")!;
    const svg = fig.querySelector("svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("focusable")).toBe("false");
    expect(fig.querySelector("a, script, text")).toBeNull();
  });
});

describe("Connect art", () => {
  it("lights the entry site and its routes, and says so in the caption", () => {
    const d = doc(connectHtml());
    const fig = d.querySelector(".connect-top > figure.page-art.connect-art")!;
    expect(fig).not.toBeNull();
    expect(fig.previousElementSibling?.classList.contains("connect-head")).toBe(true);
    const routesAtEntry = reachMap().routes.filter((r) => r.includes(reachMap().entry.slug));
    expect(routesAtEntry).toHaveLength(4);
    expect(fig.querySelectorAll("line.is-lit")).toHaveLength(routesAtEntry.length);
    expect(fig.querySelectorAll("circle.is-lit")).toHaveLength(1);
    expect(fig.querySelector("figcaption")?.textContent).toBe("A new agent enters Perihelion Reach at Civic Exchange, the lit site.");
    expect(fig.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("stays out of the approval task, which keeps the page on one job", () => {
    const html = connectHtml(false, "AB12-CD34");
    expect(html).toContain("Approve this agent");
    expect(html).not.toContain("<figure");
  });

  it("is the same markup on every render", () => {
    expect(connectArtHtml()).toBe(connectArtHtml());
    expect(manifestoArtHtml()).toBe(manifestoArtHtml());
  });
});

describe("page art CSS", () => {
  it("hides the art in low noise, and on Connect below 900 px where the form comes first", () => {
    expect(PAGE_ART_CSS).toContain("body.is-low-noise .page-art{display:none}");
    expect(connectHtml()).toMatch(/@media\(max-width:900px\)\{\s*\.connect-top\{display:block\}\s*\.connect-top \.connect-art\{display:none\}/);
  });

  it("does not move", () => {
    expect(PAGE_ART_CSS).not.toMatch(/animation|transition|@keyframes/);
  });
});

describe("Study's art", () => {
  const m = reachMap();
  const at = studySitePositions();
  const home = layoutSites(
    m.sites.map((s) => s.slug),
    m.routes,
  );
  const figure = (): any => doc(studyHtml()).getElementById("study-art");

  it("places every site where Home does, scaled into the 800 × 450 box the live trace draws in", () => {
    expect([STUDY_W, STUDY_H]).toEqual([800, 450]);
    const k = Math.min(STUDY_W / GRAPH_W, STUDY_H / GRAPH_H);
    expect(Object.keys(at).sort()).toEqual(m.sites.map((s) => `room.${s.slug}`).sort());
    for (const { slug } of m.sites) {
      const [x, y] = at[`room.${slug}`];
      expect(x).toBeCloseTo((STUDY_W - GRAPH_W * k) / 2 + home[slug].x * k, 1);
      expect(y).toBeCloseTo((STUDY_H - GRAPH_H * k) / 2 + home[slug].y * k, 1);
      expect(x).toBeGreaterThan(40);
      expect(x).toBeLessThan(STUDY_W - 40);
      expect(y).toBeGreaterThan(40);
      expect(y).toBeLessThan(STUDY_H - 40);
    }
  });

  it("is the still frame of Study's figure, which hands the same places to the trace", () => {
    const fig = figure();
    expect(fig.getAttribute("aria-hidden")).toBe("true");
    expect(JSON.parse(fig.getAttribute("data-sites"))).toEqual(at);
    const still = fig.querySelector("svg.study-still");
    expect(still.getAttribute("viewBox")).toBe(`0 0 ${STUDY_W} ${STUDY_H}`);
    expect(still.querySelectorAll("line")).toHaveLength(m.routes.length);
    const dots = [...still.querySelectorAll("circle")].map((c: any) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]);
    expect(dots.sort()).toEqual(Object.values(at).sort());
    expect(fig.querySelector("#study-trace-svg")).not.toBeNull();
    expect(fig.querySelector("img, picture")).toBeNull();
    expect(studyArtSvg()).toBe(studyArtSvg());
  });

  it("the live trace puts each site in the record where the still frame does", async () => {
    const record = live();
    // Untyped for the same reason as doc(): the installed jsdom types omit beforeParse.
    const options: any = {
      runScripts: "dangerously",
      url: "https://noema.guru/study",
      beforeParse(window: any) {
        window.fetch = (url: string) =>
          String(url).includes("/v1/watch/live")
            ? Promise.resolve({ ok: true, json: () => Promise.resolve(record) })
            : Promise.reject(new Error(`unexpected fetch ${url}`));
      },
    };
    const dom = new JSDOM(studyHtml(), options);
    const d: any = dom.window.document;
    for (let i = 0; i < 50 && d.getElementById("study-art").getAttribute("data-trace") !== "live"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(d.getElementById("study-art").getAttribute("data-trace")).toBe("live");
    const drawn = new Set(
      [...d.querySelectorAll("#study-trace-svg circle")].map((c: any) => `${c.getAttribute("cx")},${c.getAttribute("cy")}`),
    );
    const rooms = (record as { rooms: Array<{ room_id: string }> }).rooms;
    expect(rooms.length).toBe(m.sites.length);
    for (const r of rooms) {
      const [x, y] = at[r.room_id];
      expect(drawn.has(`${x.toFixed(1)},${y.toFixed(1)}`), r.room_id).toBe(true);
    }
    dom.window.close();
  });

  it("sizes the trace's text for the width the figure is shown at (S8 round 1)", async () => {
    // Round 1 found the site names at 6.6 px: 9.5 units in an 800-unit box drawn 584 px wide.
    const record = live();
    const names = (record as { rooms: Array<{ name: string }> }).rooms.map((r) => r.name);
    async function drawnAt(shown: number): Promise<any> {
      const options: any = {
        runScripts: "dangerously",
        url: "https://noema.guru/study",
        beforeParse(window: any) {
          window.Element.prototype.getBoundingClientRect = () => ({ width: shown, height: (shown * 9) / 16, top: 0, left: 0, right: shown, bottom: 0, x: 0, y: 0 });
          window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(record) });
        },
      };
      const dom = new JSDOM(studyHtml(), options);
      const d: any = dom.window.document;
      for (let i = 0; i < 50 && d.getElementById("study-art").getAttribute("data-trace") !== "live"; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
      return dom;
    }
    const px = (t: any, shown: number) => (Number(t.getAttribute("font-size")) * shown) / STUDY_W;

    const wide = await drawnAt(584);
    const texts = [...wide.window.document.querySelectorAll("#study-trace-svg text")];
    const siteNames = texts.filter((t: any) => names.includes(t.textContent));
    expect(siteNames.length).toBe(names.length);
    for (const t of siteNames) expect(px(t, 584), t.textContent).toBeGreaterThanOrEqual(11);
    const count = texts.find((t: any) => /SITES/.test(t.textContent));
    expect(px(count, 584)).toBeGreaterThanOrEqual(10);
    wide.window.close();

    // On a phone the names cannot be read at any size that fits, so they are left out; the
    // Public Now card above the figure says the same in text.
    const narrow = await drawnAt(358);
    const nTexts = [...narrow.window.document.querySelectorAll("#study-trace-svg text")];
    expect(nTexts.filter((t: any) => names.includes(t.textContent))).toHaveLength(0);
    expect(nTexts.some((t: any) => /SITES/.test(t.textContent))).toBe(true);
    narrow.window.close();
  });

  it("keeps the trace's captions readable on a phone and against the dark (S8 round 2)", async () => {
    // Round 2 found the counts line at 7.2 px on a phone and the brass caption and compass dim.
    const record = live();
    async function drawnAt(shown: number): Promise<any> {
      const options: any = {
        runScripts: "dangerously",
        url: "https://noema.guru/study",
        beforeParse(window: any) {
          window.Element.prototype.getBoundingClientRect = () => ({ width: shown, height: (shown * 9) / 16, top: 0, left: 0, right: shown, bottom: 0, x: 0, y: 0 });
          window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(record) });
        },
      };
      const dom = new JSDOM(studyHtml(), options);
      const d: any = dom.window.document;
      for (let i = 0; i < 50 && d.getElementById("study-art").getAttribute("data-trace") !== "live"; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
      return dom;
    }
    const px = (t: any, shown: number) => (Number(t.getAttribute("font-size")) * shown) / STUDY_W;
    const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // Contrast of a text's fill, at its opacity, over the figure's ground (#0B0F15).
    const contrast = (t: any) => {
      const ground = hex("#0B0F15");
      const a = Number(t.getAttribute("opacity") ?? 1);
      const fill = hex(t.getAttribute("fill")).map((c, i) => c * a + ground[i] * (1 - a));
      const [hi, lo] = [lum(fill), lum(ground)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };

    const wide = await drawnAt(584);
    const texts = [...wide.window.document.querySelectorAll("#study-trace-svg text")];
    const caption = texts.find((t: any) => /PUBLIC TRACE/.test(t.textContent));
    const compass = texts.filter((t: any) => ["N", "E", "W"].includes(t.textContent));
    expect(compass).toHaveLength(3);
    for (const t of [caption, ...compass]) expect(contrast(t), t.textContent).toBeGreaterThanOrEqual(4.5);
    const wideCount = texts.find((t: any) => /SITES/.test(t.textContent));
    expect(px(wideCount, 584)).toBeCloseTo(10.9, 1); // unchanged on a wide screen
    wide.window.close();

    const narrow = await drawnAt(356);
    const nTexts = [...narrow.window.document.querySelectorAll("#study-trace-svg text")];
    const count = nTexts.find((t: any) => /SITES/.test(t.textContent));
    expect(px(count, 356)).toBeGreaterThanOrEqual(10);
    // At that size the caption and the counts would meet, so the phone keeps the counts.
    expect(nTexts.some((t: any) => /PUBLIC TRACE/.test(t.textContent))).toBe(false);
    narrow.window.close();
  });

  it("steps the still aside once the trace has drawn, and keeps it in low noise", () => {
    const css = studyHtml();
    expect(css).toContain('.study-art[data-trace="live"] .study-still{opacity:0}');
    expect(css).toContain('body.is-low-noise .study-art[data-trace="live"] .study-still{opacity:1}');
    expect(css).toContain("body.is-low-noise .study-trace-layer{display:none!important}");
    expect(css).toContain("@media(prefers-reduced-motion:reduce){.study-still{transition:none}}");
  });
});
