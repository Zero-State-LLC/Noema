/**
 * Wave 6 / S28 — #784 (R4 S6) & ADR-0012 WATCH UI parity tests.
 *
 * Exercises the real /watch HTML + inline client script inside JSDOM to prove:
 * - Explicit causal badges render on event rows only when explicit cause metadata is present;
 * - Compact public Organizations summary renders active public orgs + graceful empty state
 *   without leaking private fields (channel, treasury, org_id) or executing HTML;
 * - "Load earlier history" fetches GET /v1/watch/live?before_sequence=<N>&limit=8,
 *   appends deduplicated older events, advances cursor to next_before_sequence, and
 *   disables when has_more === false;
 * - Progressive raw-feed disclosure (<details id="watch-public-recent">) remains intact.
 */
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { watchHtml } from "../src/watch";

type FetchHandler = (url: string) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;

async function bootWatch(fetchHandler: FetchHandler) {
  const dom = new JSDOM(watchHtml({ mode: "text" }), {
    url: "https://noema.test/watch?mode=text",
    runScripts: "outside-only",
    ...{ pretendToBeVisual: true },
  });
  const w: any = dom.window;
  const requests: string[] = [];
  w.fetch = async (input: string | URL) => {
    const url = String(input);
    requests.push(url);
    return fetchHandler(url);
  };
  w.WebSocket = undefined;
  w.matchMedia = () => ({ matches: true });
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.setInterval = () => 0;
  w.CSS = { escape: (s: string) => s };
  const source = [...w.document.querySelectorAll("script")]
    .map((s: any) => s.textContent || "")
    .find((s: string) => s.includes("const POLL_MS"))!;
  w.eval(source);
  await new Promise((r) => setTimeout(r, 0));
  return { dom, w, requests };
}

describe("#784 R4 S6 & ADR-0012 — WATCH causal badges, organizations, history pagination, and disclosure", () => {
  it("renders explicit causal badges only when present and rejects unsafe/internal cause values", async () => {
    const livePayload = {
      projection: "public",
      world_id: "world.s28",
      cycle: 12,
      sequence: 22,
      freshness: "live",
      players_present: 1,
      rooms: [{ room_id: "room.a", name: "Civic Exchange", entities: [], exits: [], public_player_labels: ["Nacre"] }],
      agents: [{ label: "Nacre", room_id: "room.a", room_name: "Civic Exchange", last_action: "REPAIR", active: true }],
      organizations: [],
      recent_events: [
        { sequence: 22, cycle: 12, tier: "NOTABLE", line: "Nacre repaired Relay Mast", room_id: "room.a", actor_label: "Nacre", caused_by: "event.20" },
        { sequence: 21, cycle: 12, tier: "NORMAL", line: "Nacre moved to Civic Exchange", room_id: "room.a", actor_label: "Nacre" },
        { sequence: 20, cycle: 12, tier: "NORMAL", line: "Relay Mast degraded", room_id: "room.a", cause_text: "storm overload" },
        { sequence: 19, cycle: 12, tier: "NORMAL", line: "Quiet maintenance note", room_id: "room.a", caused_by: "player.secret01" },
      ],
    };

    const { dom, w } = await bootWatch(async () => ({ ok: true, json: async () => livePayload }));
    try {
      const d = w.document;
      const rows = [...d.querySelectorAll("#watch-feed > li")];
      expect(rows).toHaveLength(4);

      // Row seq 22 carries explicit caused_by badge
      const badge22 = rows[0].querySelector(".watch-cause");
      expect(badge22?.textContent).toBe("Cause: event.20");
      expect(badge22?.getAttribute("data-cause")).toBe("event.20");

      // Row seq 21 has NO cause -> never fabricated from sequence adjacency
      expect(rows[1].querySelector(".watch-cause")).toBeNull();

      // Row seq 20 carries explicit cause_text badge
      expect(rows[2].querySelector(".watch-cause")?.textContent).toBe("Cause: storm overload");

      // Row seq 19 carries leaked internal player ID -> filtered out
      expect(rows[3].querySelector(".watch-cause")).toBeNull();
      expect(d.getElementById("watch-feed")?.textContent).not.toContain("player.secret01");
    } finally {
      dom.window.close();
    }
  });

  it("renders public Organizations summary with counts and bounded notice, plus graceful empty state", async () => {
    let payload: any = {
      projection: "public",
      world_id: "world.s28",
      cycle: 14,
      sequence: 30,
      freshness: "live",
      players_present: 0,
      rooms: [],
      agents: [],
      organizations: [
        {
          org_id: "org.civic-stewards",
          name: "Civic Stewards",
          office_count: 2,
          active_agreement_count: 1,
          public_notice: "Relay sweep at cycle 15 <img src=x onerror=alert(1)>",
          channel: "PRIVATE_CHANNEL_SECRET",
          treasury: { energy: 999 },
        },
        {
          org_id: "org.single-seat",
          name: "Harbor Guild",
          office_count: 1,
          active_agreement_count: 0,
        },
      ],
      recent_events: [],
    };

    const { dom, w } = await bootWatch(async () => ({ ok: true, json: async () => payload }));
    try {
      const d = w.document;
      const orgSection = d.getElementById("watch-orgs");
      expect(orgSection?.getAttribute("aria-labelledby")).toBe("watch-orgs-label");
      const orgRows = [...d.querySelectorAll("#watch-orgs-list li.watch-org-row")];
      expect(orgRows).toHaveLength(2);

      expect(orgRows[0].querySelector(".watch-org-name")?.textContent).toBe("Civic Stewards");
      expect(orgRows[0].querySelector(".watch-org-counts")?.textContent).toBe("2 offices · 1 active agreement");
      expect(orgRows[0].querySelector(".watch-org-notice")?.textContent).toContain("Relay sweep at cycle 15");
      // XSS neutralized & private fields never leak
      expect(d.querySelector("#watch-orgs-list img")).toBeNull();
      expect(orgSection?.textContent).not.toContain("PRIVATE_CHANNEL_SECRET");
      expect(orgSection?.textContent).not.toContain("org.civic-stewards");
      expect(orgSection?.textContent).not.toContain("999");

      expect(orgRows[1].querySelector(".watch-org-name")?.textContent).toBe("Harbor Guild");
      expect(orgRows[1].querySelector(".watch-org-counts")?.textContent).toBe("1 office · 0 active agreements");
      expect(orgRows[1].querySelector(".watch-org-notice")).toBeNull();

      // Graceful empty state when no active public organizations exist
      payload = { ...payload, organizations: [] };
      d.getElementById("watch-refresh")?.click();
      await new Promise((r) => setTimeout(r, 0));
      expect(d.querySelectorAll("#watch-orgs-list li.watch-org-row")).toHaveLength(0);
      expect(d.getElementById("watch-orgs-list")?.textContent).toContain("No active public organizations yet.");
    } finally {
      dom.window.close();
    }
  });

  it("wires Load earlier history to ?before_sequence=<cursor>&limit=8, deduplicates, disables when exhausted, and preserves raw disclosure", async () => {
    const livePayload = {
      projection: "public",
      world_id: "world.s28",
      cycle: 10,
      sequence: 20,
      freshness: "live",
      players_present: 1,
      rooms: [{ room_id: "room.a", name: "Hub", entities: [], exits: [] }],
      agents: [],
      organizations: [],
      recent_events: [
        { sequence: 20, cycle: 10, tier: "NORMAL", line: "Event twenty", room_id: "room.a" },
        { sequence: 18, cycle: 10, tier: "NORMAL", line: "Event eighteen", room_id: "room.a" },
      ],
    };

    const { dom, w, requests } = await bootWatch(async (url) => {
      if (url.includes("before_sequence=18")) {
        return {
          ok: true,
          json: async () => ({
            projection: "public",
            world_id: "world.s28",
            before_sequence: 18,
            limit: 8,
            has_more: true,
            next_before_sequence: 12,
            recent_events: [
              // Intentional duplicate seq 18 to verify client-side deduplication
              { sequence: 18, cycle: 10, tier: "NORMAL", line: "Duplicate eighteen", room_id: "room.a" },
              { sequence: 15, cycle: 9, tier: "NOTABLE", line: "Event fifteen", room_id: "room.a", caused_by: "event.12" },
              { sequence: 12, cycle: 9, tier: "NORMAL", line: "Event twelve", room_id: "room.a" },
            ],
          }),
        };
      }
      if (url.includes("before_sequence=12")) {
        return {
          ok: true,
          json: async () => ({
            projection: "public",
            world_id: "world.s28",
            before_sequence: 12,
            limit: 8,
            has_more: false,
            next_before_sequence: null,
            recent_events: [
              { sequence: 9, cycle: 8, tier: "NORMAL", line: "Event nine", room_id: "room.a" },
            ],
          }),
        };
      }
      return { ok: true, json: async () => livePayload };
    });

    try {
      const d = w.document;
      const btn = d.getElementById("watch-load-history") as { disabled: boolean; click: () => void; getAttribute: (name: string) => string | null };
      const status = d.getElementById("watch-history-status") as { textContent: string | null };
      const rawDisclosure = d.getElementById("watch-public-recent") as { tagName: string; open: boolean };

      // Progressive disclosure stays closed by default and intact
      expect(rawDisclosure.tagName).toBe("DETAILS");
      expect(rawDisclosure.open).toBe(false);
      expect(d.getElementById("watch-public-recent-summary")?.textContent).toBe("Recent public events");

      // Button enabled with initial cursor = min visible sequence (18)
      expect(btn.disabled).toBe(false);
      expect(btn.getAttribute("data-before-sequence")).toBe("18");

      // Page 1 click -> GET /v1/watch/live?before_sequence=18&limit=8
      btn.click();
      await new Promise((r) => setTimeout(r, 0));
      expect(requests).toContain("/v1/watch/live?before_sequence=18&limit=8");
      const seqsAfterPage1 = [...d.querySelectorAll("#watch-feed > li")].map((li: any) => Number(li.getAttribute("data-sequence")));
      expect(seqsAfterPage1).toEqual([20, 18, 15, 12]);
      expect(d.querySelector('#watch-feed > li[data-sequence="15"] .watch-cause')?.textContent).toBe("Cause: event.12");
      expect(btn.disabled).toBe(false);
      expect(btn.getAttribute("data-before-sequence")).toBe("12");
      expect(status.textContent).toContain("Loaded 2 earlier public events");

      // Page 2 click -> GET /v1/watch/live?before_sequence=12&limit=8 -> has_more: false disables button
      btn.click();
      await new Promise((r) => setTimeout(r, 0));
      expect(requests).toContain("/v1/watch/live?before_sequence=12&limit=8");
      const seqsAfterPage2 = [...d.querySelectorAll("#watch-feed > li")].map((li: any) => Number(li.getAttribute("data-sequence")));
      expect(seqsAfterPage2).toEqual([20, 18, 15, 12, 9]);
      expect(btn.disabled).toBe(true);
      expect(status.textContent).toContain("End of available public history.");
    } finally {
      dom.window.close();
    }
  });
});

describe("WATCH public inspection boundaries", () => {
  it.each(["wrong world", "stalled cursor"])("handles %s without replaying invalid history", async (kind) => {
    const live = {
      projection: "public", world_id: "world.test", cycle: 3, sequence: 12, freshness: "live",
      rooms: [{ room_id: "room.a", name: "Hub", entities: [], exits: [
        { direction: "east", to_room_id: "room.b" }, { direction: "north", to_room_id: "room.unknown" },
      ] }, { room_id: "room.b", name: "Relay", entities: [], exits: [] }],
      agents: [], organizations: [], recent_events: [{ sequence: 12, cycle: 3, tier: "NORMAL", line: "Current deed" }],
    };
    const { dom, w } = await bootWatch(async url => ({ ok: true, json: async () => url.includes("before_sequence") ? {
      projection: "public", world_id: kind === "wrong world" ? "world.other" : live.world_id,
      before_sequence: 12, has_more: true, next_before_sequence: 12,
      recent_events: [{ sequence: 10, cycle: 2, tier: "NORMAL", line: "Earlier deed" }],
    } : live }));
    try {
      const d = w.document;
      expect(d.querySelector(".watch-exits").textContent).toContain("east → Relay");
      expect(d.querySelector(".watch-exits").textContent).not.toContain("room.");
      const btn = d.getElementById("watch-load-history");
      btn.click();
      await new Promise(resolve => setTimeout(resolve, 0));
      const feed = d.getElementById("watch-feed").textContent;
      if (kind === "wrong world") expect(feed).not.toContain("Earlier deed");
      else {
        expect(feed).toContain("Earlier deed");
        expect(btn.disabled).toBe(true);
      }
    } finally { dom.window.close(); }
  });
});

it("retires public location marks on 503 and restores only the next snapshot", async () => {
  let failed = false;
  const { dom, w } = await bootWatch(async () => ({
    ok: !failed,
    json: async () => failed ? {} : {
      projection: "public", world_id: "world.test", sequence: 10, cycle: 3, freshness: "live",
      rooms: [{ room_id: "room.a", name: "Hub", entities: [], exits: [], players_present: 1 }],
      players_present: 1, agents: [], organizations: [], recent_events: [],
    },
  }));
  try {
    const byId = (id: string) => w.document.getElementById("watch-" + id);
    const refresh = async () => {
      byId("refresh").click();
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    expect(byId("place-select").textContent).toContain("Hub");
    byId("svg-map").hidden = false;
    byId("svg-map").textContent = "Prior location";
    byId("banner").hidden = false;
    failed = true;
    await refresh();
    expect(byId("svg-map").hidden).toBe(true);
    expect(byId("svg-map").textContent).toBe("");
    expect(byId("banner").hidden).toBe(true);
    expect(byId("players").textContent).toContain("unknown");
    expect(byId("place-select").textContent).not.toContain("Hub");
    failed = false;
    await refresh();
    expect(byId("place-select").textContent).toContain("Hub");
    expect(byId("players").textContent).not.toContain("unknown");
  } finally { dom.window.close(); }
});

it("discards a late history page after resuming the same world", async () => {
  let resolve!: (page: unknown) => void;
  const delayed = new Promise<unknown>(done => { resolve = done; });
  const live = {
    projection: "public", world_id: "world.test", sequence: 12, cycle: 3, freshness: "live",
    rooms: [], players_present: 0, agents: [], organizations: [],
    recent_events: [{ sequence: 12, cycle: 3, tier: "NORMAL", line: "Current deed" }],
  };
  const { dom, w, requests } = await bootWatch(async url => ({
    ok: true, json: async () => url.includes("before_sequence") ? delayed : live,
  }));
  try {
    const byId = (id: string) => w.document.getElementById("watch-" + id);
    byId("pause").click();
    byId("load-history").click();
    expect(requests.some(url => url.includes("before_sequence=12"))).toBe(true);
    byId("pause").click();
    resolve({ ...live, before_sequence: 12, has_more: false,
      recent_events: [{ sequence: 9, cycle: 2, tier: "NORMAL", line: "Late page" }] });
    await new Promise(done => setTimeout(done, 0));
    expect(byId("feed").textContent).not.toContain("Late page");
    expect(byId("load-history").disabled).toBe(false);
  } finally { dom.window.close(); }
});

it("uses a distinct version-preserving module URL on each explicit inspection retry", async () => {
  const { dom, w } = await bootWatch(async () => ({
    ok: true, json: async () => ({
      projection: "public", world_id: "world.test", sequence: 12, cycle: 3, freshness: "live",
      rooms: [], players_present: 0, agents: [], organizations: [], recent_events: [],
    }),
  }));
  try {
    const d = w.document;
    const drawer = d.getElementById("watch-timeline-drawer");
    drawer.open = true;
    drawer.dispatchEvent(new w.Event("toggle"));
    const scripts = () => d.querySelectorAll('script[src*="watch-observatory.js"]');
    const original = scripts()[0].src;
    expect(original).toMatch(/watch-observatory\.js\?v=[a-f0-9]+$/);
    for (let i = 1; i <= 2; i++) {
      scripts()[i-1].dispatchEvent(new w.Event("error"));
      expect(d.getElementById("watch-inspection-error").hidden).toBe(false);
      d.getElementById("watch-retry-tools").click();
      expect(scripts()[i].src).toBe(original + "&retry=" + i);
      expect(d.getElementById("watch-inspection-error").hidden).toBe(true);
    }
    w.NoemaWatchObservatory = { renderTimeline: (host: { textContent: string | null }) => { host.textContent = "Recovered"; } };
    scripts()[2].dispatchEvent(new w.Event("load"));
    expect(d.getElementById("watch-timeline-panel").textContent).toBe("Recovered");
  } finally { dom.window.close(); }
});

it("passes deeds through the page inspector without letting a pulse or conflicting record win", async () => {
  const deed = { sequence: 12, cycle: 3, tier: "NORMAL", line: "Crew arrived" };
  const { dom, w } = await bootWatch(async () => ({
    ok: true, json: async () => ({
      projection: "public", world_id: "world.test", sequence: 12, cycle: 3, freshness: "live",
      rooms: [], players_present: 0, agents: [], organizations: [],
      recent_events: [
        { ...deed, event_source: "pulse", line: "Nightfall" }, deed, { ...deed },
        { ...deed, sequence: 11 }, { ...deed, sequence: 11, line: "Conflicting record" },
      ],
    }),
  }));
  try {
    const drawer = w.document.getElementById("watch-timeline-drawer");
    drawer.open = true;
    drawer.dispatchEvent(new w.Event("toggle"));
    let received: unknown;
    w.NoemaWatchObservatory = { renderTimeline: (_host: unknown, opts: { events: unknown }) => { received = opts.events; } };
    w.document.querySelector('script[src*="watch-observatory.js"]').dispatchEvent(new w.Event("load"));
    expect(received).toEqual([deed]);
  } finally { dom.window.close(); }
});

it("withholds a disputed replay record after a filtered page overlaps live history", async () => {
  const live = { projection: "public", world_id: "world.test", sequence: 12, cycle: 3, freshness: "live",
    rooms: [], players_present: 0, agents: [], organizations: [],
    recent_events: [{ sequence: 12, cycle: 3, tier: "NORMAL", line: "Crew arrived" }] };
  const { dom, w } = await bootWatch(async (url: string) => ({
    ok: true, json: async () => String(url).includes("before_sequence=13")
      ? { ...live, before_sequence: 13, has_more: false, recent_events: [{ ...live.recent_events[0], line: "Crew departed" }] }
      : live,
  }));
  try {
    const drawer = w.document.getElementById("watch-timeline-drawer");
    drawer.open = true;
    drawer.dispatchEvent(new w.Event("toggle"));
    let received: unknown;
    let load!: (key: string) => void;
    w.NoemaWatchObservatory = { renderTimeline: (_host: unknown, opts: { events: unknown }, callbacks: { onLoadFiltered: typeof load }) => {
      received = opts.events;
      load = callbacks.onLoadFiltered;
    } };
    w.document.querySelector('script[src*="watch-observatory.js"]').dispatchEvent(new w.Event("load"));
    expect(received).toEqual(live.recent_events);
    load("all");
    await new Promise(done => setTimeout(done, 0));
    expect(received).toEqual([]);
  } finally { dom.window.close(); }
});
