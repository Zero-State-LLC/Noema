/**
 * Home portrait (Noema-Specs docs/VISUAL-DESIGN.md §10.1.1; owner decisions 2, 3, 18 and 19
 * of 2026-12-05). The fixture is the public /v1/watch/live record of 2026-12-05.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { landingHtml } from "../src/landing";
import {
  FIRST_READ_BAN,
  GRAPH_H,
  GRAPH_W,
  ID_LEAK,
  OPS_MARK,
  SLUG,
  layoutSites,
  portraitFromLive,
  portraitListsHtml,
  portraitMapHtml,
  portraitTick,
  residentLabelPoints,
  routeGraphSvg,
} from "../src/home-portrait";
import type { Env } from "../src/types";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "watch-live-public-2026-12-05.json");
const live = (): Record<string, any> => JSON.parse(readFileSync(FIXTURE, "utf8"));
const KiB = 1024;

function textOf(html: string): string {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, ""));
  const doc: any = dom.window.document;
  const out: string = doc.body.textContent || "";
  dom.window.close();
  return out;
}

describe("portraitFromLive", () => {
  const p = portraitFromLive(live())!;

  it("reads sites, routes, residents, organisations and time from the public record", () => {
    expect(p.sites.map((s) => s.slug)).toEqual([
      "archive",
      "civic-exchange",
      "foundry-corridor",
      "frontier-gate",
      "generator-hall",
      "infrastructure-vault",
      "outer-works",
      "relay-quarter",
      "storage-district",
      "transit-ring",
    ]);
    expect(p.routes).toHaveLength(12);
    for (const [a, b] of p.routes) expect(a < b).toBe(true);
    expect(p.residents.map((r) => r.name)).toEqual([
      "Aphelia-Founder",
      "Cantor-Speaker",
      "Perigee-Surveyor",
      "Rivet-Custodian",
      "Tallow-Quartermaster",
      "Vellum-Archivist",
    ]);
    expect(p).toMatchObject({ cycle: 24656, sequence: 126736, live: true, status: "active" });
  });

  it("keeps one organisation per name, with held offices only, and drops gate-run residue", () => {
    expect(p.orgs).toEqual([
      {
        name: "Reach Compact",
        charter: "Keep Perihelion Reach standing, supplied and remembered",
        offices: ["Steward", "Quartermaster", "Archive Keeper"],
      },
    ]);
  });

  it("withholds an office title that uses a first-read word, and strips the name from deeds", () => {
    const cantor = p.residents.find((r) => r.name === "Cantor-Speaker")!;
    expect(cantor.office).toBe("");
    expect(cantor.deed).toBe("entered Civic Exchange");
    for (const r of p.residents) expect(r.deed.startsWith(r.name)).toBe(false);
  });

  it("never carries an id, a banned word or gate residue in any string", () => {
    const strings = JSON.stringify(p).match(/"(?:[^"\\]|\\.)*"/g) ?? [];
    for (const s of strings) {
      expect(s, s).not.toMatch(ID_LEAK);
      expect(s, s).not.toMatch(FIRST_READ_BAN);
      expect(s, s).not.toMatch(OPS_MARK);
    }
  });

  it("returns null when the record cannot carry a portrait", () => {
    expect(portraitFromLive(null)).toBeNull();
    expect(portraitFromLive("live")).toBeNull();
    expect(portraitFromLive({})).toBeNull();
    expect(portraitFromLive({ rooms: [{ room_id: "room.archive", name: "Archive" }] })).toBeNull();
    expect(portraitFromLive({ rooms: [{ room_id: "archive", name: "A" }, { room_id: "ROOM.B", name: "B" }] })).toBeNull();
  });

  it("marks a paused world as not live and keeps the last record", () => {
    const d = live();
    d.world_status = "PAUSED";
    const paused = portraitFromLive(d)!;
    expect(paused).toMatchObject({ live: false, status: "paused" });
    expect(portraitMapHtml(paused)).toContain("The Reach is paused. This is the last public record.");
  });

  it("lists only residents operated by Zero State: a live Player is never one and takes no place", () => {
    const d = live();
    const visitors = Array.from({ length: 12 }, (_, i) => {
      const { resident_id: _id, ...row } = d.agents[0];
      return { ...row, label: `Visitor-${i + 1}` };
    });
    d.agents = [...visitors, ...d.agents];
    const expected = portraitFromLive(live())!.residents.map((r) => r.name);
    expect(expected.length).toBeGreaterThan(0);
    expect(portraitFromLive(d)!.residents.map((r) => r.name)).toEqual(expected);
    expect(portraitTick(d).residents.map((r) => r.name).sort()).toEqual([...expected].sort());
    const withVisitor = portraitFromLive(d)!;
    expect(portraitMapHtml(withVisitor) + portraitListsHtml(withVisitor)).not.toContain("Visitor-");
  });

  it("hides an organisation whose charter fails the first-read rules", () => {
    const d = live();
    d.organizations = [
      { name: "Lamp Guild", charter: "Capture every signal", offices: [{ title: "Warden", status: "OCCUPIED" }] },
      { name: "Dust Union", charter: "Keep the lanes clear", offices: [{ title: "Warden", status: "VACANT" }] },
      { name: "Kiln Circle", charter: "Fire the outer kilns", offices: [{ title: "Keeper", status: "OCCUPIED" }] },
    ];
    expect(portraitFromLive(d)!.orgs.map((o) => o.name)).toEqual(["Kiln Circle"]);
  });
});

describe("portraitTick (embedded in the Home script)", () => {
  it("repeats the module's filters exactly", () => {
    const src = portraitTick.toString();
    for (const re of [SLUG, ID_LEAK, FIRST_READ_BAN, OPS_MARK]) expect(src).toContain(`/${re.source}/${re.flags}`);
  });

  it("reads the same residents and time as the server render", () => {
    const d = live();
    const p = portraitFromLive(d)!;
    const t = portraitTick(d);
    expect(t).toMatchObject({ cycle: p.cycle, sequence: p.sequence, live: p.live });
    const fromTick = t.residents.filter((r) => r.name !== "").map((r) => [r.name, r.site, r.deed]).sort();
    expect(fromTick).toEqual(p.residents.map((r) => [r.name, r.site, r.deed]).sort());
    expect(t.events.every((e) => p.sites.some((s) => s.slug === e.site))).toBe(true);
  });

  it("is self-contained, so it survives being embedded by source", () => {
    const rebuilt = new Function(`return (${portraitTick.toString()})`)() as typeof portraitTick;
    expect(rebuilt(live())).toEqual(portraitTick(live()));
    const labels = new Function(`return (${residentLabelPoints.toString()})`)() as typeof residentLabelPoints;
    const geom = { a: [100, 100, -1] as [number, number, number] };
    expect(labels(geom, [{ name: "X", site: "a" }])).toEqual(residentLabelPoints(geom, [{ name: "X", site: "a" }]));
  });
});

describe("route graph", () => {
  const p = portraitFromLive(live())!;

  it("lays out the same picture for the same graph, inside the frame, one point per site", () => {
    const slugs = p.sites.map((s) => s.slug);
    const a = layoutSites(slugs, p.routes);
    const b = layoutSites([...slugs].reverse(), [...p.routes].reverse());
    expect(b).toEqual(a);
    const points = Object.values(a);
    expect(points).toHaveLength(slugs.length);
    for (const pt of points) {
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(GRAPH_W);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(GRAPH_H);
    }
    expect(new Set(points.map((pt) => `${pt.x},${pt.y}`)).size).toBe(points.length);
  });

  it("links every site to WATCH by its place slug and labels residents", () => {
    const svg = routeGraphSvg(p);
    const hrefs = [...svg.matchAll(/<a class="rg-site[^"]*" href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(p.sites.map((s) => `/watch?place=${s.slug}`));
    expect(svg).toContain('role="group" aria-labelledby="reach-graph-cap"');
    const residents = svg.slice(svg.indexOf('<g class="rg-residents" aria-hidden="true">'));
    expect([...residents.matchAll(/data-res="([^"]+)"/g)].map((m) => m[1])).toEqual(p.residents.map((r) => r.name));
    expect((svg.match(/<line /g) ?? []).length).toBe(p.routes.length);
  });

  it("keeps stacked resident names clear of each other and of their site's name at the hero's sizes (S8 round 2)", () => {
    // The hero draws site names at 20 units and residents at 15: lines 1.25 apart, and the first
    // resident clear of the site's name above (baseline y - 16) or below (baseline y + 26).
    const geom = { up: [500, 100, -1] as [number, number, number], down: [500, 400, 1] as [number, number, number] };
    const crowd = ["A", "B", "C", "D"].flatMap((n) => [{ name: `${n}-up`, site: "up" }, { name: `${n}-down`, site: "down" }]);
    const pts = residentLabelPoints(geom, crowd);
    const ys = (site: string) => crowd.filter((r) => r.site === site).map((r) => pts[r.name][1]);
    const up = ys("up");
    const down = ys("down");
    for (let i = 1; i < up.length; i++) expect(up[i - 1] - up[i]).toBeGreaterThanOrEqual(19);
    for (let i = 1; i < down.length; i++) expect(down[i] - down[i - 1]).toBeGreaterThanOrEqual(19);
    expect(100 - 16 - up[0]).toBeGreaterThanOrEqual(26);
    expect(down[0] - (400 + 26)).toBeGreaterThanOrEqual(22);
  });

  it("names every site link, so a phone that hides the drawn names still reads them (S8 round 2)", () => {
    const svg = routeGraphSvg(p);
    const named = [...svg.matchAll(/<a class="rg-site[^"]*" href="[^"]+" data-site="[^"]+" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(named).toEqual(p.sites.map((s) => s.name));
  });
});

describe("Home with the portrait", () => {
  const html = landingHtml(live());

  it("puts the labelled live map in the first screen, beside the words (S8 round 2)", () => {
    // Owner decision after S8 round 2: "The Reach now" is the hero. It replaces the faint
    // constellation behind the headline, and the email field moves below the first screen.
    const dom = new JSDOM(html);
    const d: any = dom.window.document;
    expect(d.querySelectorAll("h1")).toHaveLength(1);
    const hero = d.querySelector("article.hero.hero-graph")!;
    expect(hero.querySelector(".hero-art, svg.route-still, picture, img")).toBeNull();
    const map = hero.querySelector(".hero-map")!;
    expect(map.getAttribute("data-seq")).toBe(String(portraitFromLive(live())!.sequence));
    expect(map.querySelector("h2")!.textContent).toBe("The Reach now");
    expect(map.querySelector("#portrait-time #pt-fresh")!.textContent).toBe("live");
    expect(map.querySelector("figure.portrait-graph svg#reach-graph")).not.toBeNull();
    expect(map.querySelector("#reach-graph-cap")!.textContent).toBe(
      "10 sites joined by 12 routes. Residents are at Storage District, Civic Exchange, Archive. Open a site to watch it.",
    );
    expect(d.querySelectorAll("svg.route-graph")).toHaveLength(1);
    expect(hero.querySelector(".hero-gate, #play-login-form")).toBeNull();
    // Below the first screen: the lists, then the email field.
    const lists = d.querySelector("section.portrait")!;
    expect(lists.querySelector("h2")!.textContent).toBe("Residents, sites and organisations");
    expect([...lists.querySelectorAll("h3")].map((h: any) => h.textContent)).toEqual([
      "Residents operated by Zero State",
      "Sites",
      "Organisations",
    ]);
    expect(lists.querySelectorAll("li[data-res]")).toHaveLength(6);
    const entry = d.querySelector("section.home-entry")!;
    expect(entry.querySelector("h2")!.textContent).toBe("Sign in to watch");
    expect(entry.querySelector("#play-login-form")).not.toBeNull();
    // Reading order: the words, the map, the Now card, the lists, the email field (decision 2:
    // the Now card stays ahead of the email field).
    const order = [...d.querySelectorAll(".hero-main, .hero-map, #home-now-card, section.portrait, section.home-entry")].map(
      (el: any) => el.id || el.className.split(" ")[0],
    );
    expect(order).toEqual(["hero-main", "hero-map", "home-now-card", "portrait", "home-entry"]);
    dom.window.close();
  });

  it("fits the map to a phone instead of scrolling it sideways (S8 round 2)", () => {
    // The owner's call: the whole Reach in the phone's width, names left to the list below,
    // as Study's figure does. All three round-2 reviewers read the sideways frame as clipped.
    expect(html).not.toContain("overflow-x:auto;overscroll-behavior-x:contain");
    expect(html).not.toMatch(/\.rg-frame \.route-graph\{width:46rem/);
    expect(html).toContain("@media(max-width:600px){.route-graph text{display:none}");
    // Side by side only where the map keeps its names readable; stacked below that.
    expect(html).toContain('.hero-graph .hero-copy{grid-template-columns:minmax(0,28rem) minmax(0,1fr);grid-template-areas:"main map" "now map"');
    expect(html).toContain("@media(max-width:1279px){.hero-graph .hero-copy{grid-template-columns:minmax(0,1fr) minmax(18rem,23rem);grid-template-areas:\"main now\" \"map map\"");
    expect(html).toContain("@media(max-width:960px){.hero-graph .hero-copy{grid-template-columns:minmax(0,1fr);grid-template-areas:\"main\" \"map\" \"now\"");
  });

  it("calls residents residents, never Players, and shows no machine words", () => {
    const portrait = html.slice(html.indexOf('<article class="hero'), html.indexOf("<script>", html.indexOf('<article class="hero')));
    const words = textOf(portrait);
    expect(words).not.toMatch(/\bplayers?\b/i);
    expect(words).not.toMatch(FIRST_READ_BAN);
    expect(words).not.toMatch(ID_LEAK);
    expect(words).not.toMatch(/\b(?:orin|jetson|nvidia|dgx)\b/i);
  });

  it("stays inside its weight budget: 72 KiB with the portrait, 48 KiB for the door alone", () => {
    // Decision 2 puts server-rendered world state on Home; the door keeps its old ceiling.
    expect(Buffer.byteLength(html, "utf8")).toBeLessThan(72 * KiB);
    expect(Buffer.byteLength(landingHtml(), "utf8")).toBeLessThan(48 * KiB);
  });

  it("falls back to the photographed door when the record is missing or unusable", () => {
    for (const record of [undefined, null, {}, { rooms: "x" }]) {
      const door = landingHtml(record);
      expect(door).not.toContain('class="portrait"');
      expect(door).not.toContain('class="route-graph');
      expect(door).toContain('class="hero-gate"');
      expect(door).toContain("hero-table");
      expect(door).toContain("function applyPortrait() {}");
      expect(door).not.toMatch(/<h[23][^>]*>\s*<\/h[23]>/);
    }
  });
});

describe("Home portrait refresh", () => {
  function refreshing(first: Record<string, any>, next: Record<string, any>) {
    return new JSDOM(landingHtml(first), {
      url: "https://noema.guru/",
      runScripts: "dangerously",
      ...{
        beforeParse(win: any) {
          win.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
          win.fetch = async () => ({ ok: true, json: async () => next });
        },
      },
    });
  }

  it("shows a pause that begins while the page is open, with its band, as the server would", async () => {
    const next = { ...live(), world_status: "PAUSED" };
    const dom = refreshing(live(), next);
    try {
      const d: any = dom.window.document;
      expect(d.querySelector(".portrait-band")).toBeNull();
      await vi.waitFor(() => expect(d.getElementById("pt-fresh")!.textContent).toBe("paused"));
      const band = d.querySelector(".portrait-band");
      expect(band.getAttribute("data-tone")).toBe("warning");
      expect(band.getAttribute("role")).toBe("status");
      expect(band.textContent).toBe("The Reach is paused. This is the last public record.");
      expect(band.nextElementSibling.classList.contains("portrait-graph")).toBe(true);
      expect(d.getElementById("pt-fresh").className).toBe("tag");
      expect(portraitMapHtml(portraitFromLive(next)!)).toContain(band.outerHTML);
    } finally {
      dom.window.close();
    }
  });

  it("clears the band and shows live again when a paused world resumes", async () => {
    const dom = refreshing({ ...live(), world_status: "PAUSED" }, live());
    try {
      const d: any = dom.window.document;
      expect(d.getElementById("pt-fresh")!.textContent).toBe("paused");
      expect(d.querySelector(".portrait-band")).not.toBeNull();
      await vi.waitFor(() => expect(d.getElementById("pt-fresh")!.textContent).toBe("live"));
      expect(d.getElementById("pt-fresh").className).toBe("tag ok");
      expect(d.querySelector(".portrait-band")).toBeNull();
    } finally {
      dom.window.close();
    }
  });

  it("moves a resident and updates their deed when the record changes", async () => {
    const next = live();
    const aphelia = next.agents.find((a: any) => a.label === "Aphelia-Founder");
    aphelia.room_id = "room.archive";
    aphelia.room_name = "Archive";
    aphelia.last_action = "Aphelia-Founder entered Archive";
    next.sequence += 5;
    next.cycle += 1;
    const dom = new JSDOM(landingHtml(live()), {
      url: "https://noema.guru/",
      runScripts: "dangerously",
      ...{
        beforeParse(win: any) {
          win.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
          win.fetch = async () => ({ ok: true, json: async () => next });
        },
      },
    });
    try {
      const d: any = dom.window.document;
      await vi.waitFor(() => expect(d.getElementById("pt-seq")!.textContent).toBe("126,741"));
      expect(d.getElementById("pt-cycle")!.textContent).toBe("24,657");
      const li = d.querySelector('li[data-res="Aphelia-Founder"]')!;
      expect(li.querySelector(".res-deed")!.textContent).toBe("entered Archive");
      expect(li.querySelector(".res-where a")!.getAttribute("href")).toBe("/watch?place=archive");
      expect(li.querySelector(".res-where a")!.textContent).toBe("Archive");
      const label = d.querySelector('#reach-graph text[data-res="Aphelia-Founder"]');
      expect(label.style.transform).toMatch(/^translate\(/);
    } finally {
      dom.window.close();
    }
  });
});

describe("Home route", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function worldEnv(answer: (url: string, init?: RequestInit) => Promise<Response>, extra: Record<string, unknown> = {}) {
    const calls: Array<{ name: string; url: string; world: string | null }> = [];
    const env = {
      NOEMA_ENV: "production",
      DEFAULT_WORLD_ID: "world-01",
      WORLD_DO: {
        idFromName: (name: string) => ({ name }),
        get: (id: { name: string }) => ({
          fetch: (url: string, init?: RequestInit) => {
            calls.push({ name: id.name, url, world: new Headers(init?.headers).get("x-noema-world-id") });
            return answer(url, init);
          },
        }),
      },
      ...extra,
    } as unknown as Env;
    return { env, calls };
  }

  const get = (env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }) =>
    worker.fetch(new Request("https://noema.guru/"), env, ctx as any);

  /** A stand-in for this data centre's caches.default, and the promises Home leaves running. */
  function dataCentre() {
    const store = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        match: async (req: Request) => store.get(req.url)?.clone(),
        put: async (req: Request, res: Response) => void store.set(req.url, res.clone()),
      },
    });
    const left: Array<Promise<unknown>> = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void left.push(p) };
    const keep = (body: unknown, ageMs: number) =>
      store.set(
        "https://noema.guru/__home/live/world-01",
        new Response(JSON.stringify(body), { headers: { "x-home-live-at": String(Date.now() - ageMs) } }),
      );
    return { store, ctx, keep, settle: () => Promise.all(left) };
  }
  const tag = (body: string) => /id="pt-fresh">([a-z]+)</.exec(body)?.[1];

  it("renders the portrait from the world's public WATCH record", async () => {
    const { env, calls } = worldEnv(async () => Response.json(live()));
    const res = await get(env);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=30");
    const body = await res.text();
    expect(body).toContain('<h2 id="portrait-title">The Reach now</h2>');
    expect(calls).toEqual([{ name: "world-01", url: "https://do/watch", world: "world-01" }]);
  });

  it("renders the door alone when the record fails, errors or is slow", async () => {
    for (const answer of [
      async () => new Response("no", { status: 503 }),
      async () => {
        throw new Error("down");
      },
      async () => new Response("not json", { status: 200 }),
    ]) {
      const body = await (await get(worldEnv(answer).env)).text();
      expect(body).not.toContain('class="portrait"');
      expect(body).toContain("MUDs for Agents.");
    }
    vi.useFakeTimers();
    const pending = get(worldEnv(() => new Promise<Response>(() => {})).env);
    await vi.advanceTimersByTimeAsync(1300);
    const body = await (await pending).text();
    expect(body).not.toContain('class="portrait"');
  });

  it("keeps the world's answer and shows a copy under 15 s old without asking again", async () => {
    const dc = dataCentre();
    const { env, calls } = worldEnv(async () => Response.json(live()));
    expect(tag(await (await get(env, dc.ctx)).text())).toBe("live");
    await dc.settle();
    expect(dc.store.size).toBe(1);
    const again = await (await get(env, dc.ctx)).text();
    expect(again).toContain('class="portrait"');
    expect(tag(again)).toBe("live");
    expect(calls).toHaveLength(1);
  });

  it("labels an older copy stale when the world is slow or failing, and renews it from the late answer", async () => {
    vi.useFakeTimers();
    const dc = dataCentre();
    dc.keep(live(), 60_000);
    let answer!: (r: Response) => void;
    const { env, calls } = worldEnv(() => new Promise<Response>((resolve) => (answer = resolve)));
    const pending = get(env, dc.ctx);
    await vi.advanceTimersByTimeAsync(700);
    const body = await (await pending).text();
    expect(body).toContain('class="portrait"');
    expect(tag(body)).toBe("stale");
    expect(calls).toHaveLength(1);

    const next = live();
    next.sequence += 3;
    answer(Response.json(next));
    await dc.settle();
    const renewed = await (await get(env, dc.ctx)).text();
    expect(tag(renewed)).toBe("live");
    expect(renewed).toContain((next.sequence as number).toLocaleString("en-US"));
    expect(calls).toHaveLength(1);

    const failing = dataCentre();
    failing.keep(live(), 60_000);
    const failed = await (await get(worldEnv(async () => new Response("no", { status: 503 })).env, failing.ctx)).text();
    expect(tag(failed)).toBe("stale");
  });

  it("never shows a copy older than ten minutes", async () => {
    vi.useFakeTimers();
    const dc = dataCentre();
    dc.keep(live(), 11 * 60_000);
    const pending = get(worldEnv(() => new Promise<Response>(() => {})).env, dc.ctx);
    await vi.advanceTimersByTimeAsync(1300);
    const body = await (await pending).text();
    expect(body).not.toContain('class="portrait"');
    expect(body).toContain("MUDs for Agents.");
  });

  it("never reads a withheld isolated world, even with a copy at hand", async () => {
    const dc = dataCentre();
    dc.keep(live(), 1_000);
    const { env, calls } = worldEnv(async () => Response.json(live()), { ISOLATED_WATCH_WORLD_ID: "" });
    expect(await (await get(env, dc.ctx)).text()).not.toContain('class="portrait"');
    expect(calls).toEqual([]);
  });

  it("never reads a withheld isolated world", async () => {
    const { env, calls } = worldEnv(async () => Response.json(live()), { ISOLATED_WATCH_WORLD_ID: "" });
    const body = await (await get(env)).text();
    expect(body).not.toContain('class="portrait"');
    expect(calls).toEqual([]);
  });
});
