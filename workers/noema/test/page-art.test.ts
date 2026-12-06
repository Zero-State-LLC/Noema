/**
 * S4 page art: Manifesto and Connect each carry their own still of the Reach's route graph,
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
import { layoutSites, portraitFromLive } from "../src/home-portrait";
import { manifestoHtml } from "../src/manifesto";
import { connectArtHtml, manifestoArtHtml, PAGE_ART_CSS, reachMap } from "../src/page-art";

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
