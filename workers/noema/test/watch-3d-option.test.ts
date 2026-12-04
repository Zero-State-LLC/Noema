/**
 * WATCH Chamber stage as the default view (Noema-Specs specify/watch-single-3d-stage.md).
 * D1: the stage is the default and the TEXT / PIXEL / MAP rail is retired.
 * D2: failure, no WebGL2, and Low noise show the text map. D3: old links resolve.
 */
import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { WATCH_LIVE_PIN } from "../src/watch-live";
import { watchHtml } from "../src/watch";
import { createHash } from "node:crypto";
import {
  STAGE_FALLBACK_LINE,
  STAGE_GZIP_BUDGET,
  STAGE_LOW_NOISE_LINE,
  STAGE_OVERVIEW_GZIP_BUDGET,
  STAGE_ROOM_GZIP_BUDGET,
  STAGE_VENDOR_GZIP_BUDGET,
} from "../src/watch-stage-model";
import { ROOM_STAGE_SRC, STAGE_SRC, VENDOR_SRC } from "../src/watch-stage-view";
import { ROOM_STAGE_VERSION, STAGE_VERSION, VENDOR_VERSION } from "../src/watch-stage-version";
import { parseWatchMode, watchModeInlineSource } from "../src/watch-mode";
import type { Env } from "../src/types";

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(HERE, "../public/assets");

type Node = {
  tagName: string;
  attrs: Record<string, string>;
  handlers: Record<string, Array<(ev?: unknown) => void>>;
  children: Node[];
  className: string;
  textContent: string;
  hidden: boolean;
  open: boolean;
  type?: string;
  src?: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  classList: { add(c: string): void; remove(c: string): void; toggle(c: string, on?: boolean): boolean; contains(c: string): boolean };
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  addEventListener(t: string, fn: (ev?: unknown) => void): void;
  removeEventListener(): void;
  append(...kids: Array<Node | string>): void;
  appendChild(kid: Node): Node;
  replaceChildren(...kids: Node[]): void;
  querySelector(): Node | null;
  querySelectorAll(): Node[];
  getContext?: (id: string) => unknown;
  focus(): void;
  scrollIntoView(): void;
  fire(type: string, ev?: unknown): void;
};

function makeNode(tag: string, webgl2: boolean): Node {
  const n: Node = {
    tagName: tag.toLowerCase(),
    attrs: {},
    handlers: {},
    children: [],
    className: "",
    textContent: "",
    hidden: false,
    open: false,
    style: {},
    dataset: {},
    classList: {
      add(c) { if (!n.classList.contains(c)) n.className = (n.className + " " + c).trim(); },
      remove(c) { n.className = n.className.split(/\s+/).filter((x) => x && x !== c).join(" "); },
      toggle(c, on) {
        const want = on === undefined ? !n.classList.contains(c) : Boolean(on);
        if (want) n.classList.add(c); else n.classList.remove(c);
        return want;
      },
      contains(c) { return n.className.split(/\s+/).includes(c); },
    },
    setAttribute(k, v) { n.attrs[k] = String(v); },
    getAttribute(k) { return k in n.attrs ? n.attrs[k] : null; },
    addEventListener(t, fn) { (n.handlers[t] = n.handlers[t] || []).push(fn); },
    removeEventListener() {},
    append(...kids) { for (const k of kids) if (typeof k !== "string") n.children.push(k); },
    appendChild(kid) { n.children.push(kid); return kid; },
    replaceChildren(...kids) { n.children = kids.slice(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    scrollIntoView() {},
    fire(type, ev) { for (const fn of n.handlers[type] || []) fn(ev); },
  };
  if (n.tagName === "canvas") n.getContext = (id: string) => (id === "webgl2" && webgl2 ? {} : null);
  return n;
}

type StageCall = { kind: string; arg?: unknown };

function snapshot(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    watch_live: WATCH_LIVE_PIN,
    projection: "public",
    world_id: "world.test",
    cycle: 4,
    sequence: 20,
    players_present: 1,
    world_status: "ACTIVE",
    freshness: "live",
    rooms: [{ room_id: "room.market", name: "Chamber Market", description: "Open stalls.", players_present: 1, active: true, exits: [], entities: [] }],
    recent_events: [
      { sequence: 20, cycle: 4, tier: "NORMAL", projection_id: "agent_move", line: "A player entered Chamber Market", room_id: "room.market" },
    ],
    notable_event: { sequence: 20, cycle: 4, tier: "NORMAL", projection_id: "agent_move", line: "A player entered Chamber Market", room_id: "room.market" },
    ...over,
  };
}

async function boot(opts: { search?: string; stored?: string | null; webgl2?: boolean; html?: string; frame?: Record<string, unknown>; wide?: boolean; map?: Record<string, unknown>; reduce?: boolean } = {}) {
  const webgl2 = opts.webgl2 !== false;
  let probes = 0;
  const byId = new Map<string, Node>();
  const head = makeNode("head", webgl2);
  const stage = makeNode("section", webgl2);
  const doc = {
    hidden: false,
    head,
    body: makeNode("body", webgl2),
    activeElement: null,
    fonts: { ready: Promise.resolve() },
    getElementById(id: string) {
      if (!byId.has(id)) {
        const n = makeNode(id.includes("canvas") || id === "watch-map-gl" ? "canvas" : "div", webgl2);
        n.attrs.id = id;
        byId.set(id, n);
      }
      return byId.get(id)!;
    },
    createElement: (tag: string) => {
      const node = makeNode(tag, webgl2);
      const context = node.getContext;
      if (context) node.getContext = (kind) => {
        if (kind === "webgl2") probes++;
        return context(kind);
      };
      return node;
    },
    createElementNS: (_ns: string, tag: string) => makeNode(tag, webgl2),
    createTextNode: (s: string) => { const t = makeNode("#text", webgl2); t.textContent = s; return t; },
    querySelector: (sel: string) => (sel === ".watch-stage" ? stage : null),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const store = new Map<string, string>();
  if (opts.stored != null) store.set("noema.watch.mode", opts.stored);
  const urls: string[] = [];
  const winHandlers: Record<string, Array<(ev?: unknown) => void>> = {};
  const win: Record<string, unknown> = {
    matchMedia: (q: string) => ({
      matches: (!!opts.wide && String(q).includes("min-width")) || (!!opts.reduce && String(q).includes("reduced-motion")),
      addEventListener() {}, removeEventListener() {},
    }),
    addEventListener(t: string, fn: (ev?: unknown) => void) { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    dispatchEvent(ev: { type: string }) { for (const fn of winHandlers[ev.type] || []) fn(ev); return true; },
  };
  const search = opts.search || "";
  const g = globalThis as Record<string, unknown>;
  const keys = ["document", "window", "location", "localStorage", "fetch", "setInterval", "CSS", "history"];
  const saved = Object.fromEntries(keys.map((k) => [k, g[k]]));
  g.document = doc;
  g.window = win;
  g.location = { search, hash: "", protocol: "https:", host: "noema.test", href: "https://noema.test/watch" + search };
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  g.history = { replaceState: (_s: unknown, _t: string, url: string) => void urls.push(url) };
  const fetched: string[] = [];
  g.fetch = async (url: string) => {
    fetched.push(String(url));
    const isMap = String(url).includes("/v1/watch/map");
    return { ok: true, statusText: "", json: async () => (isMap && opts.map ? opts.map : opts.frame || snapshot()) };
  };
  g.setInterval = () => 0;
  g.CSS = { escape: (s: string) => s };
  const restore = () => { for (const k of keys) g[k] = saved[k]; };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const html = opts.html || watchHtml();
  const main = html.split("<script>").map((s) => s.split("</script>")[0]).find((s) => s.includes("POLL_MS"));
  expect(main).toBeTruthy();
  try {
    (0, eval)(main as string);
    await flush();
  } catch (e) {
    restore();
    throw e;
  }
  const stageCalls: StageCall[] = [];
  let lost: (() => void) | null = null;
  let select: ((id: string) => void) | null = null;
  return {
    $: (id: string) => doc.getElementById(id),
    head,
    stage,
    store,
    urls,
    win,
    body: doc.body,
    fetched,
    probeCount: () => probes,
    stageScripts: () => head.children.filter((c) => c.tagName === "script" && String(c.src || "").includes("watch-stage")),
    async click(id: string) {
      doc.getElementById(id).fire("click");
      await new Promise((r) => setTimeout(r, 5));
      await flush();
    },
    installStage(failMount = false) {
      win.NoemaWatchStage = {
        mount(frame: Node, options: { canvas: Node; labels: Node; reset: Node; reduce: boolean; onLost: () => void; onSelect: (id: string) => void }) {
          if (failMount) throw new Error("no module");
          lost = options.onLost;
          select = options.onSelect;
          stageCalls.push({ kind: "mount", arg: { frame: frame.attrs.id, canvas: options.canvas.attrs.id, labels: options.labels.attrs.id, reset: options.reset.attrs.id } });
          return {
            update(s: Record<string, unknown>, ctx: Record<string, unknown>) { stageCalls.push({ kind: "update", arg: { projection: s.projection, ctx } }); },
            dispose() { stageCalls.push({ kind: "dispose" }); },
          };
        },
      };
    },
    stageCalls,
    stageLost() { lost?.(); },
    stageSelect(id: string) { select?.(id); },
    flush,
    restore,
  };
}

describe("the 3D stage is the WATCH default (D1, D3)", () => {
  it("resolves old links: text is the text map; pixel, map and 3d open the stage; default is the stage", () => {
    expect(parseWatchMode("", "", null)).toBe("3d");
    expect(parseWatchMode("?mode=text", "", "")).toBe("text");
    for (const m of ["pixel", "map", "3d", "3D", "three"]) expect(parseWatchMode(`?mode=${m}`, "", ""), m).toBe("3d");
    expect(parseWatchMode("", "#text", "")).toBe("text");
    expect(parseWatchMode("", "#map", "")).toBe("3d");
    expect(parseWatchMode("?mode=text", "#3d", "")).toBe("text");
    // Stored legacy modes no longer decide the view; Low noise is the lasting text preference.
    expect(parseWatchMode("", "", "text")).toBe("3d");
    expect(watchModeInlineSource()).not.toContain("__name");
  });

  it("server-renders the stage by default with no mode rail, no PIXEL canvas, and no MAP stage", () => {
    const html = watchHtml();
    expect(html).toContain('data-mode="3d"');
    expect(html).not.toMatch(/id="watch-mode-(text|pixel|map|3d)"/);
    expect(html).not.toContain('id="watch-phosphor"');
    expect(html).not.toContain('id="watch-stage-map"');
    expect(html).toMatch(/id="watch-stage3d" hidden/);
    expect(html).not.toMatch(/id="watch-stage-places"[^>]*hidden/);
    expect(html).toContain('id="watch-low-noise-btn"');
    expect(html).not.toMatch(/<script[^>]*watch-stage/);
    expect(watchHtml({ mode: "text" })).toContain('data-mode="text"');
    for (const mode of ["pixel", "map", "3d"]) expect(watchHtml({ mode })).toContain('data-mode="3d"');
  });

  it("server-renders /watch and old ?mode= links through the Worker", async () => {
    const env = { NOEMA_ENV: "production" } as unknown as Env;
    for (const [search, mode] of [["", "3d"], ["?mode=map", "3d"], ["?mode=pixel", "3d"], ["?mode=text", "text"]]) {
      const res = await worker.fetch(new Request(`https://noema.guru/watch${search}`), env);
      expect(res.status, search).toBe(200);
      const html = await res.text();
      expect(html, search).toContain(`data-mode="${mode}"`);
      expect(html, search).toContain('id="watch-stage3d-reset"');
      expect(html, search).toContain("Map key");
    }
  });
});

describe("driven WATCH client with the 3D stage", () => {
  it("?mode=text never requests the stage chunk and keeps the text map", async () => {
    const c = await boot({ search: "?mode=text" });
    try {
      expect(c.stage.getAttribute("data-mode")).toBe("text");
      expect(c.stageScripts()).toHaveLength(0);
      expect(c.$("watch-stage3d").hidden).toBe(true);
      expect(c.$("watch-stage-places").hidden).toBe(false);
      // The text view stays shareable in the URL.
      expect(c.urls.at(-1) ?? "").toContain("mode=text");
    } finally {
      c.restore();
    }
  });

  it("default boot lazily loads the chunk once and mounts the stage beside Places", async () => {
    const c = await boot();
    try {
      expect(c.stage.getAttribute("data-mode")).toBe("3d");
      expect(c.$("watch-stage-places").hidden).toBe(false);
      const scripts = c.stageScripts();
      expect(scripts).toHaveLength(1);
      expect(scripts[0].type).toBe("module");
      expect(scripts[0].src).toBe(STAGE_SRC);
      // The stage view is per visit: no stored mode and no mode in the URL.
      expect(c.store.has("noema.watch.mode")).toBe(false);
      expect(c.urls.at(-1) ?? "").not.toContain("mode=");

      c.installStage();
      scripts[0].fire("load");
      await c.flush();
      expect(c.stageCalls[0]).toEqual({ kind: "mount", arg: { frame: "watch-stage3d-frame", canvas: "watch-stage3d-gl", labels: "watch-stage3d-labels", reset: "watch-stage3d-reset" } });
      const updates = c.stageCalls.filter((x) => x.kind === "update");
      expect(updates.length).toBeGreaterThan(0);
      expect(updates.every((x) => (x.arg as { projection: string }).projection === "public")).toBe(true);
      expect(c.$("watch-stage3d").hidden).toBe(false);
    } finally {
      c.restore();
    }
  });

  it("a reduced-motion visitor's first load does not throw and shows the text map", async () => {
    const c = await boot({ reduce: true });
    try {
      // Reduced motion seeds Low noise (S5), which unmounts the stage (D2).
      expect(c.body.classList.contains("is-low-noise")).toBe(true);
      expect(c.stage.getAttribute("data-mode")).toBe("3d");
      expect(c.stageScripts()).toHaveLength(0);
      expect(c.$("watch-stage3d").hidden).toBe(true);
      expect(c.$("watch-stage3d-fallback").textContent).toBe(STAGE_LOW_NOISE_LINE);
    } finally {
      c.restore();
    }
  });

  it("a site picked on the stage becomes the selected site in its next update", async () => {
    const c = await boot({ search: "?mode=3d" });
    try {
      c.installStage();
      c.stageScripts()[0].fire("load");
      await c.flush();
      c.stageSelect("room.market");
      await c.flush();
      const last = c.stageCalls.filter((x) => x.kind === "update").at(-1)!;
      expect((last.arg as { ctx: { selectedId: string } }).ctx.selectedId).toBe("room.market");
    } finally {
      c.restore();
    }
  });

  it("fetches map bands in 3D, hands them to the stage, and shows world health", async () => {
    const map = {
      projection: "public", world_id: "world.test", cycle: 4, sequence: 20, freshness: "live",
      base: { rooms: [{ room_id: "room.market", scar_band: "deep", pressure_band: "high", protocol_band: "low" }] },
      health: { scar_band: "deep", reconstruction_fidelity: 0.8, players_present: 1 },
    };
    const c = await boot({ search: "?mode=3d", map });
    try {
      c.installStage();
      c.stageScripts()[0].fire("load");
      await c.flush();
      expect(c.fetched.some((u) => u.includes("/v1/watch/map"))).toBe(true);
      const last = c.stageCalls.filter((x) => x.kind === "update").at(-1)!;
      const ctx = (last.arg as { ctx: { map: typeof map } }).ctx;
      expect(ctx.map.base.rooms[0].pressure_band).toBe("high");
      const health = c.$("watch-stage3d-health");
      expect(health.children).toHaveLength(3);
      const pairs = health.children.map((row) => row.children.map((n) => n.textContent));
      expect(pairs).toEqual([["Scars", "deep"], ["Reconstruction", "0.8"], ["Players", "1"]]);
    } finally {
      c.restore();
    }
  });

  it("the text view never fetches map bands", async () => {
    const c = await boot({ search: "?mode=text" });
    try {
      expect(c.fetched.some((u) => u.includes("/v1/watch/map"))).toBe(false);
    } finally {
      c.restore();
    }
  });

  it("never hands a non-public last frame to the stage when it mounts", async () => {
    const frame = snapshot();
    const c = await boot({ frame });
    try {
      // The held frame turns non-public before the chunk arrives.
      frame.projection = "private";
      const [script] = c.stageScripts();
      expect(script).toBeTruthy();
      c.installStage();
      script.fire("load");
      await c.flush();
      expect(c.stageCalls.some((call) => call.kind === "update")).toBe(false);
    } finally { c.restore(); }
  });

  it("ignores a stored mode key and leaves it for Admin Watch", async () => {
    const c = await boot({ stored: "text" });
    try {
      expect(c.stage.getAttribute("data-mode")).toBe("3d");
      expect(c.stageScripts()).toHaveLength(1);
      expect(c.store.get("noema.watch.mode")).toBe("text");
    } finally {
      c.restore();
    }
  });

  it("Low noise never mounts the stage and keeps the text map", async () => {
    const c = await boot({ search: "?mode=3d&low_noise=1" });
    try {
      expect(c.body.classList.contains("is-low-noise")).toBe(true);
      expect(c.stage.getAttribute("data-mode")).toBe("3d");
      expect(c.stageScripts()).toHaveLength(0);
      expect(c.$("watch-stage3d").hidden).toBe(true);
      expect(c.$("watch-stage-places").hidden).toBe(false);
      expect(c.$("watch-stage3d-fallback").textContent).toBe(STAGE_LOW_NOISE_LINE);
    } finally {
      c.restore();
    }
  });

  it("shares one successful WebGL capability check across stage changes", async () => {
    const c = await boot({ search: "?mode=3d", wide: true });
    try {
      c.installStage();
      c.stageScripts()[0].fire("load");
      await c.flush();
      for (let i = 0; i < 3; i++) {
        await c.click("watch-low-noise-btn");
        await c.click("watch-low-noise-btn");
      }
      expect(c.stageCalls.filter(x => x.kind === "mount")).toHaveLength(4);
      expect(c.probeCount()).toBe(1);
    } finally {
      c.restore();
    }
  });

  it("turning Low noise on over a mounted stage shows the text map at once, and off remounts it", async () => {
    const c = await boot({ search: "?mode=3d", wide: true });
    try {
      c.installStage();
      c.stageScripts()[0].fire("load");
      await c.flush();
      expect(c.stageCalls.filter((x) => x.kind === "mount")).toHaveLength(1);
      // While the stage is the map, the ASCII cartogram stays off (one map at a time).
      expect(c.$("watch-pre").hidden).toBe(true);

      await c.click("watch-low-noise-btn");
      expect(c.body.classList.contains("is-low-noise")).toBe(true);
      expect(c.stageCalls.at(-1)?.kind).toBe("dispose");
      expect(c.$("watch-stage3d").hidden).toBe(true);
      expect(c.$("watch-stage-places").hidden).toBe(false);
      expect(c.$("watch-stage3d-fallback").hidden).toBe(false);
      expect(c.$("watch-stage3d-fallback").textContent).toBe(STAGE_LOW_NOISE_LINE);
      // Painted by the toggle itself, not by a later poll.
      expect(c.$("watch-pre").hidden).toBe(false);
      expect(c.$("watch-pre").textContent).toContain("Chamber Market");

      await c.click("watch-low-noise-btn");
      expect(c.body.classList.contains("is-low-noise")).toBe(false);
      expect(c.stageCalls.filter((x) => x.kind === "mount")).toHaveLength(2);
      expect(c.$("watch-stage3d").hidden).toBe(false);
      expect(c.$("watch-stage3d-fallback").hidden).toBe(true);
      expect(c.$("watch-pre").hidden).toBe(true);
    } finally {
      c.restore();
    }
  });

  it("falls back to TEXT when the stage chunk fails to load", async () => {
    const c = await boot({ search: "?mode=3d" });
    try {
      const [script] = c.stageScripts();
      expect(script).toBeTruthy();
      script.fire("error");
      await c.flush();
      expect(c.stage.getAttribute("data-mode")).toBe("text");
      expect(c.$("watch-stage-places").hidden).toBe(false);
      expect(c.$("watch-stage3d").hidden).toBe(true);
      expect(c.$("watch-stage3d-fallback").hidden).toBe(false);
      expect(c.$("watch-stage3d-fallback").textContent).toBe(STAGE_FALLBACK_LINE);
      // Fallback is per visit: nothing is stored.
      expect(c.store.has("noema.watch.mode")).toBe(false);
    } finally {
      c.restore();
    }
  });

  it("falls back to TEXT on a mount error or a lost WebGL context", async () => {
    const bad = await boot({ search: "?mode=3d" });
    try {
      bad.installStage(true);
      bad.stageScripts()[0].fire("load");
      await bad.flush();
      expect(bad.stage.getAttribute("data-mode")).toBe("text");
      expect(bad.$("watch-stage3d").hidden).toBe(true);
    } finally {
      bad.restore();
    }

    const lost = await boot({ search: "?mode=3d" });
    try {
      lost.installStage();
      lost.stageScripts()[0].fire("load");
      await lost.flush();
      expect(lost.stage.getAttribute("data-mode")).toBe("3d");
      lost.stageLost();
      await lost.flush();
      expect(lost.stage.getAttribute("data-mode")).toBe("text");
      expect(lost.stageCalls.at(-1)?.kind).toBe("dispose");
      expect(lost.$("watch-stage3d-fallback").hidden).toBe(false);
    } finally {
      lost.restore();
    }
  });

  it("without WebGL2 never downloads the chunk and shows TEXT", async () => {
    const c = await boot({ search: "?mode=3d", webgl2: false });
    try {
      expect(c.stageScripts()).toHaveLength(0);
      expect(c.stage.getAttribute("data-mode")).toBe("text");
      expect(c.$("watch-stage3d-fallback").textContent).toBe(STAGE_FALLBACK_LINE);
      expect(c.$("watch-stage3d-fallback").hidden).toBe(false);
    } finally {
      c.restore();
    }
  });
});

describe("the stage chunks are built from source, budgeted, and ship the Three.js license", () => {
  it("keeps all three D5 chunks within gzip budgets with the MIT license and notice banners", () => {
    for (const f of ["three-vendor.js", "watch-stage.js", "watch-room-stage.js", "THREE-LICENSE.txt"]) {
      expect(existsSync(join(ASSETS, f)), f).toBe(true);
    }
    for (const gone of ["watch-fluid.js", "watch-fluid-map.js"]) {
      expect(existsSync(join(ASSETS, gone)), gone).toBe(false);
    }
    expect(readFileSync(join(ASSETS, "THREE-LICENSE.txt"), "utf8")).toContain("The MIT License");
    const vendor = readFileSync(join(ASSETS, "three-vendor.js"));
    const chunk = readFileSync(join(ASSETS, "watch-stage.js"));
    const room = readFileSync(join(ASSETS, "watch-room-stage.js"));
    expect(chunk.toString("utf8").startsWith("/*! NOEMA WATCH Chamber stage. Bundles three.js (MIT")).toBe(true);
    expect(chunk.toString("utf8")).toContain("NoemaWatchStage");
    expect(room.toString("utf8")).toContain("NoemaWatchRoomStage");
    expect(gzipSync(vendor, { level: 9 }).length).toBeLessThanOrEqual(STAGE_VENDOR_GZIP_BUDGET);
    expect(gzipSync(chunk, { level: 9 }).length).toBeLessThanOrEqual(STAGE_OVERVIEW_GZIP_BUDGET);
    expect(gzipSync(room, { level: 9 }).length).toBeLessThanOrEqual(STAGE_ROOM_GZIP_BUDGET);
    expect(STAGE_GZIP_BUDGET).toBe(160 * 1024);
  });

  it("loads each chunk by its content-hash version, so a deploy never serves a stale chunk", () => {
    const vendorHash = createHash("sha256").update(readFileSync(join(ASSETS, "three-vendor.js"))).digest("hex").slice(0, 12);
    const stageHash = createHash("sha256").update(readFileSync(join(ASSETS, "watch-stage.js"))).digest("hex").slice(0, 12);
    const roomHash = createHash("sha256").update(readFileSync(join(ASSETS, "watch-room-stage.js"))).digest("hex").slice(0, 12);
    expect(VENDOR_VERSION).toBe(vendorHash);
    expect(STAGE_VERSION).toBe(stageHash);
    expect(ROOM_STAGE_VERSION).toBe(roomHash);
    expect(VENDOR_SRC).toBe(`/assets/three-vendor.js?v=${vendorHash}`);
    expect(STAGE_SRC).toBe(`/assets/watch-stage.js?v=${stageHash}`);
    expect(ROOM_STAGE_SRC).toBe(`/assets/watch-room-stage.js?v=${roomHash}`);
    const html = watchHtml();
    expect(html).toContain(JSON.stringify(STAGE_SRC));
    expect(html).toContain(JSON.stringify(ROOM_STAGE_SRC));
  });
});
