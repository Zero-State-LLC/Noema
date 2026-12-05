/**
 * Milestone M4 — WATCH Civilization Observatory verification suite.
 * Covers P0 (provenance, civ health, WS backpressure/pause/throttle, modal focus trap, pause gate),
 * P1 (entity condition_band, agent office/title/focus, text-mode room bands, unified follow/dossier),
 * P2 (StageSite bands, pulse classification, 4th zero-Three.js watch-observatory.js chunk <= 24 KiB gzip,
 *     2D SVG topology, Institutions graph/table, Timeline & Replay Scrubber),
 * P3 & P4 (organizations charter/offices, public_agreements redaction, filtered history fail-closed & cause_summary).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildWatchLive,
  projectPublicWatchHistory,
  type WatchPlayerIn,
  type WatchRoomIn,
  type WatchSourceEvent,
} from "../src/watch-live";
import { MAX_WATCH_SOCKETS, NoemaWorldDO } from "../src/world-do";
import { watchHtml } from "../src/watch";
import {
  STAGE_OBSERVATORY_GZIP_BUDGET,
  buildStageModel,
  stagePulseKind,
} from "../src/watch-stage-model";
import { OBSERVATORY_SRC } from "../src/watch-stage-view";
import { OBSERVATORY_VERSION } from "../src/watch-stage-version";
import type { Env } from "../src/types";

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(HERE, "../public/assets");
const NOW = 1_700_000_000_000;

afterEach(() => vi.unstubAllGlobals());

function sampleRooms(): Record<string, WatchRoomIn> {
  return {
    "room.hub": {
      room_id: "room.hub",
      name: "Civic Exchange",
      description: "Central trading hub.",
      exits: [
        { direction: "east", to_room_id: "room.relay" },
        { direction: "down", to_room_id: "room.vault", hidden: true },
      ],
      entities: [
        { entity_id: "entity.gen1", label: "Main Generator", entity_type: "INFRASTRUCTURE", condition: 88 },
        { entity_id: "entity.relay1", label: "East Relay", entity_type: "INFRASTRUCTURE", condition: 42 },
        { entity_id: "entity.pump1", label: "Coolant Pump", entity_type: "INFRASTRUCTURE", condition: 12, in_progress: true },
        { entity_id: "entity.ruin1", label: "Cracked Conduit", entity_type: "INFRASTRUCTURE", scar: true, unclaimed: true },
        { entity_id: "entity.secret", label: "Ghost Coil", entity_type: "INFRASTRUCTURE", condition: 5, hidden: true },
      ],
    },
    "room.relay": {
      room_id: "room.relay",
      name: "Relay Deck",
      description: "High communications deck.",
      exits: [{ direction: "west", to_room_id: "room.hub" }],
      entities: [],
    },
    "room.vault": {
      room_id: "room.vault",
      name: "Sealed Vault",
      description: "Private room.",
      hidden: true,
      exits: [],
      entities: [{ entity_id: "entity.core", label: "Vault Core", entity_type: "INFRASTRUCTURE", condition: 10 }],
    },
  };
}

function samplePlayers(): WatchPlayerIn[] {
  return [
    {
      player_id: "player.aaaaaaaaaaaa",
      handle: "Nacre",
      room_id: "room.hub",
      entered: true,
      last_seen_ms: NOW,
      actor_kind: "live",
      public_activity: true,
    },
    {
      player_id: "player.bbbbbbbbbbbb",
      handle: "Tallow",
      room_id: "room.relay",
      entered: true,
      last_seen_ms: NOW,
      actor_kind: "live",
      public_activity: true,
    },
    {
      player_id: "player.cccccccccccc",
      handle: "smoke-bot",
      room_id: "room.hub",
      entered: true,
      last_seen_ms: NOW,
      actor_kind: "live",
    },
  ];
}

function sampleEvents(): WatchSourceEvent[] {
  return [
    {
      event_type: "INFRASTRUCTURE_DISRUPTED",
      sequence: 10,
      cycle: 4,
      at: NOW - 40_000,
      payload: { entity_id: "entity.relay1", condition_before: 82, condition_after: 42, room_id: "room.hub" },
    },
    {
      event_type: "ENTITY_UPDATE",
      sequence: 12,
      cycle: 5,
      handle: "Nacre",
      player_id: "player.aaaaaaaaaaaa",
      at: NOW - 20_000,
      payload: {
        entity_id: "entity.relay1",
        field: "condition",
        from: 42,
        to: 80,
        operation: "REPAIR",
        last_repair_handle: "Nacre",
        caused_by: "event.10",
      },
    },
    {
      event_type: "MOVE",
      sequence: 14,
      cycle: 5,
      handle: "Tallow",
      player_id: "player.bbbbbbbbbbbb",
      at: NOW - 5_000,
      payload: { to: "room.relay" },
    },
    {
      event_type: "MOVE",
      sequence: 15,
      cycle: 5,
      handle: "Nacre",
      player_id: "player.aaaaaaaaaaaa",
      at: NOW - 2_000,
      payload: { to: "room.vault" },
    },
  ];
}

describe("M4 Backend Projections (P0/P1/P3/P4)", () => {
  it("emits world_mode, civilization_health, history_span, protocol_band, and band-redacted entity states without leaks", () => {
    const simulated = buildWatchLive({
      world_id: "world.sim",
      world_status: "DEMO_SEED",
      cycle: 5,
      sequence: 15,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      protocol_strength: { "room.hub": 12, "room.vault": 99 },
      harvest_pressure: { "room.hub": 18, "room.vault": 99 },
      scars: [
        { room_id: "room.hub", strength: 0.35, visibility: "public", domain: "infra" },
        { room_id: "room.vault", strength: 0.9, visibility: "public", domain: "infra" },
      ],
      organizations: [
        {
          org_id: "org.stewards",
          name: "Civic Stewards",
          status: "ACTIVE",
          charter: "Maintain public relays across the Reach.",
          public_notice: "Cycle 6 relay inspection.",
          offices: {
            "office.warden": { display_name: "Grid Warden", status: "OCCUPIED", holder_player_id: "player.aaaaaaaaaaaa" },
            "office.clerk": { display_name: "Archive Clerk", status: "VACANT" },
            "office.old": { display_name: "Old Seat", status: "RETIRED", holder_player_id: "player.bbbbbbbbbbbb" },
          },
        },
      ],
      agreements: [
        {
          status: "ACTIVE",
          visibility: "PUBLIC",
          agreement_type: "TRADE",
          party_ids: ["org.stewards", "player.bbbbbbbbbbbb"],
          formed_cycle: 3,
          expires_cycle: 15,
        },
        {
          status: "ACTIVE",
          visibility: "PRIVATE",
          agreement_type: "MUTUAL_DEFENSE",
          party_ids: ["org.stewards", "player.aaaaaaaaaaaa"],
        },
        {
          status: "BROKEN",
          visibility: "PUBLIC",
          agreement_type: "NON_AGGRESSION",
          party_ids: ["org.stewards", "player.bbbbbbbbbbbb"],
        },
      ],
      now: NOW,
    });

    expect(simulated.world_mode).toBe("simulated");
    const liveMode = buildWatchLive({
      world_id: "world.live",
      world_status: "ACTIVE",
      cycle: 5,
      sequence: 15,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      now: NOW,
    });
    expect(liveMode.world_mode).toBe("live");

    // Civilization health is band-redacted and excludes hidden rooms/entities
    expect(simulated.civilization_health).toEqual({
      public_sites_count: 2,
      active_sites_count: 2,
      organizations_count: 1,
      active_agreement_count: 1,
      infra_bands: { ok: 1, degraded: 1, failed: 1 },
      scar_band: "marked",
      traditions_active_count: 0,
    });
    expect(simulated.history_span).toEqual({
      min_sequence: 10,
      max_sequence: 14,
      min_cycle: 4,
      max_cycle: 5,
    });

    // Room bands + entity condition_band without raw condition integers or entity_id
    const rooms = simulated.rooms as Array<Record<string, unknown>>;
    const hub = rooms.find((r) => r.room_id === "room.hub")!;
    expect(hub.protocol_band).toBe("moderate");
    expect(hub.pressure_band).toBe("high");
    expect(hub.scar_band).toBe("marked");
    const ents = hub.entities as Array<Record<string, unknown>>;
    expect(ents.find((e) => e.label === "Main Generator")).toMatchObject({ condition_band: "ok" });
    expect(ents.find((e) => e.label === "East Relay")).toMatchObject({ condition_band: "degraded" });
    expect(ents.find((e) => e.label === "Coolant Pump")).toMatchObject({ condition_band: "failed", in_progress: true });
    expect(ents.find((e) => e.label === "Cracked Conduit")).toMatchObject({ scar: true, unclaimed: true });
    expect(ents.find((e) => e.label === "Ghost Coil")).toBeUndefined();
    for (const e of ents) {
      expect(e).not.toHaveProperty("condition");
      expect(e).not.toHaveProperty("entity_id");
    }

    // Agents carry public occupied office without raw office_id/player_id
    const agents = simulated.agents as Array<Record<string, unknown>>;
    expect(agents.find((a) => a.label === "Nacre")?.office).toBe("Grid Warden");
    expect(agents.find((a) => a.label === "Tallow")?.office).toBeUndefined();

    // Organizations preserve existing keys + add sanitized charter & OCCUPIED/VACANT offices only
    const orgs = simulated.organizations as Array<Record<string, unknown>>;
    expect(orgs).toEqual([
      {
        org_id: "org.stewards",
        name: "Civic Stewards",
        office_count: 3,
        active_agreement_count: 1,
        public_notice: "Cycle 6 relay inspection.",
        charter: "Maintain public relays across the Reach.",
        offices: [
          { title: "Grid Warden", status: "OCCUPIED", holder_label: "Nacre" },
          { title: "Archive Clerk", status: "VACANT" },
        ],
      },
    ]);

    // Public agreements strictly ACTIVE & PUBLIC with public labels only (no raw IDs)
    expect(simulated.public_agreements).toEqual([
      {
        agreement_type: "TRADE",
        parties: [
          { kind: "org", label: "Civic Stewards" },
          { kind: "agent", label: "Tallow" },
        ],
        formed_cycle: 3,
        expires_cycle: 15,
      },
    ]);

    // Explicit cause_summary resolved from public causal parent
    const recent = simulated.recent_events as Array<Record<string, unknown>>;
    const repair = recent.find((e) => e.sequence === 12);
    expect(repair?.caused_by).toBe("event.10");
    expect(repair?.cause_summary).toBe("East Relay was disrupted at Civic Exchange");

    // Zero private leaks in wire payload
    const wire = JSON.stringify(simulated);
    expect(wire).not.toContain("player.aaaaaaaaaaaa");
    expect(wire).not.toContain("player.bbbbbbbbbbbb");
    expect(wire).not.toContain("office.warden");
    expect(wire).not.toContain("MUTUAL_DEFENSE");
    expect(wire).not.toContain("Sealed Vault");
    expect(wire).not.toContain("room.vault");
    expect(wire).not.toContain("entity.gen1");
  });

  it("filters history by tier, room_id, cycle, resolves cause_summary, and fails closed on hidden rooms", () => {
    const notable = projectPublicWatchHistory({
      world_id: "world.h",
      cycle: 5,
      sequence: 20,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      before_sequence: 20,
      tier: "NOTABLE",
      now: NOW,
    });
    expect(notable.recent_events.map((e) => e.sequence)).toEqual([10]);

    const cycle5 = projectPublicWatchHistory({
      world_id: "world.h",
      cycle: 5,
      sequence: 20,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      before_sequence: 20,
      filter_cycle: 5,
      now: NOW,
    });
    expect(cycle5.recent_events.map((e) => e.sequence)).toEqual([14, 12]);
    expect(cycle5.recent_events.find((e) => e.sequence === 12)?.cause_summary).toBe("East Relay was disrupted at Civic Exchange");

    const hubOnly = projectPublicWatchHistory({
      world_id: "world.h",
      cycle: 5,
      sequence: 20,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      before_sequence: 20,
      room_id: "room.hub",
      now: NOW,
    });
    expect(hubOnly.recent_events.map((e) => e.sequence)).toEqual([12, 10]);

    // Hidden room fails closed with empty array and has_more: false
    const hiddenRoom = projectPublicWatchHistory({
      world_id: "world.h",
      cycle: 5,
      sequence: 20,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      before_sequence: 20,
      room_id: "room.vault",
      now: NOW,
    });
    expect(hiddenRoom.recent_events).toEqual([]);
    expect(hiddenRoom.has_more).toBe(false);
    expect(hiddenRoom.next_before_sequence).toBeNull();
  });
});

describe("M4 WebSocket Backpressure, Pause/Resume & Poll Hygiene", () => {
  it("caps active WATCH sockets at MAX_WATCH_SOCKETS (200) with 503", async () => {
    expect(MAX_WATCH_SOCKETS).toBe(200);
    const sockets = Array.from({ length: MAX_WATCH_SOCKETS }, () => ({}));
    const state = {
      storage: { async get() { return undefined; }, async put() {} },
      getWebSockets: () => sockets,
      acceptWebSocket() {},
    } as unknown as DurableObjectState;
    const obj = new NoemaWorldDO(state, { NOEMA_ENV: "test", DEFAULT_WORLD_ID: "world.cap" } as Env);
    const res = await obj.fetch(new Request("https://do/watch-stream", { headers: { Upgrade: "websocket" } }));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("WATCH_CAPACITY");
  });

  it("honors pause/resume frames, throttles rapid poll frames >= 2s, and closes dead sockets on send failure", async () => {
    let attachment: unknown = undefined;
    const sent: unknown[] = [];
    let closed = false;
    const ws = {
      deserializeAttachment: () => attachment,
      serializeAttachment: (v: unknown) => { attachment = v; },
      send: (msg: string) => sent.push(JSON.parse(msg)),
      close: () => { closed = true; },
    } as unknown as WebSocket;
    let deadClosed = false;
    const deadWs = {
      deserializeAttachment: () => undefined,
      send: () => { throw new Error("broken pipe"); },
      close: () => { deadClosed = true; },
    } as unknown as WebSocket;

    const state = {
      storage: { async get() { return undefined; }, async put() {} },
      getWebSockets: () => [ws, deadWs],
    } as unknown as DurableObjectState;
    const obj = new NoemaWorldDO(state, { NOEMA_ENV: "test", DEFAULT_WORLD_ID: "world.ws" } as Env);

    // Rapid poll throttling: first poll sends, immediate second poll is throttled
    await obj.webSocketMessage(ws, "poll");
    expect(sent).toHaveLength(1);
    await obj.webSocketMessage(ws, "poll");
    expect(sent).toHaveLength(1);

    // Pause marks attachment paused and skips broadcasts; resume sends immediately
    await obj.webSocketMessage(ws, "pause");
    expect((attachment as { paused?: boolean })?.paused).toBe(true);
    await (obj as unknown as { pushWatchSnapshot: () => Promise<void> }).pushWatchSnapshot();
    expect(sent).toHaveLength(1);
    expect(deadClosed).toBe(true);

    await obj.webSocketMessage(ws, "resume");
    expect((attachment as { paused?: boolean })?.paused).toBe(false);
    expect(sent).toHaveLength(2);

    // webSocketClose and webSocketError clean up safely
    obj.webSocketClose(ws, 1000, "bye", true);
    expect(closed).toBe(false);
    obj.webSocketError(ws, new Error("boom"));
    expect(closed).toBe(true);
  });
});

describe("M4 Stage Model, 4th Observatory Chunk & Forbidden-String Guards", () => {
  it("enriches StageSite with marketBand, crimeBand, traditionStatus, loreState, scarFossilized, infraAlert and classifies pulses", () => {
    const model = buildStageModel({
      projection: "public",
      sequence: 20,
      rooms: [
        {
          room_id: "room.hub",
          name: "Civic Exchange",
          exits: [],
          players_present: 1,
          active: true,
          scar_band: "marked",
          scar_fossilized: true,
          pressure_band: "high",
          protocol_band: "low",
          market_band: "stocked",
          crime_band: "trace",
          tradition_status: "TRADITION",
          lore_state: "crystallized",
          entities: [{ condition_band: "degraded" }, { condition_band: "failed" }],
        },
      ],
      recent_events: [],
    });
    expect(model.sites[0]).toMatchObject({
      marketBand: "stocked",
      crimeBand: "trace",
      traditionStatus: "TRADITION",
      loreState: "crystallized",
      scarFossilized: true,
      infraAlert: "failed",
      bands: { scar: "marked", pressure: "high", protocol: "low" },
    });
    expect(stagePulseKind("trade")).toBe("economic");
    expect(stagePulseKind("harvest")).toBe("economic");
    expect(stagePulseKind("production")).toBe("economic");
    expect(stagePulseKind("resource_change")).toBe("economic");
    expect(stagePulseKind("infrastructure_disrupted")).toBe("disruption");
    expect(stagePulseKind("contest_declared")).toBe("disruption");
    expect(stagePulseKind("agent_move")).toBe("move");
  });

  it("keeps watch-observatory.js <= 24 KiB gzip, zero Three.js, content-hashed, and enforces all watchHtml guards", () => {
    const obsPath = join(ASSETS, "watch-observatory.js");
    expect(existsSync(obsPath)).toBe(true);
    const buf = readFileSync(obsPath);
    const gz = gzipSync(buf, { level: 9 }).length;
    expect(gz).toBeLessThanOrEqual(STAGE_OBSERVATORY_GZIP_BUDGET);
    const src = buf.toString("utf8");
    expect(src).toContain("NoemaWatchObservatory");
    expect(src).not.toMatch(/three-vendor|WebGLRenderer|OrbitControls/i);
    expect(src).not.toMatch(/\.innerHTML\s*=/);
    const hash = createHash("sha256").update(buf).digest("hex").slice(0, 12);
    expect(OBSERVATORY_VERSION).toBe(hash);
    expect(OBSERVATORY_SRC).toBe(`/assets/watch-observatory.js?v=${hash}`);

    // Verify watch-stage-client.js pause gate on ambient animation loop
    const stageSrc = readFileSync(join(HERE, "../src/watch-stage-client.js"), "utf8");
    expect(stageSrc).toContain("if (!reduce && !playbackPaused)");

    // Verify all forbidden-string and DOM-safety guards in watchHtml()
    const html = watchHtml();
    expect(html).not.toMatch(/\.innerHTML\s*=/);
    expect(html).not.toMatch(/sparkline/i);
    expect(html).not.toContain("Public projection");
    expect(html).not.toMatch(/\bledger\b/i);
    expect(html).not.toContain("Watch the world move");
    expect(html).not.toContain("refreshing");
    expect(html).not.toMatch(/animation:[^;]*infinite/i);
    expect(html).not.toContain('id="watch-phosphor"');
    expect(html).not.toContain("/assets/watch-map-gl.js");
  });
});

describe("M4 DOM Verification (Provenance, Civ Health, Modal Focus Trap, Unified Follow & Observatory Views)", () => {
  async function bootM4(payload: Record<string, unknown>) {
    const dom = new JSDOM(watchHtml({ mode: "text" }), {
      url: "https://noema.test/watch?mode=text",
      runScripts: "outside-only",
      ...{ pretendToBeVisual: true },
    });
    const w: any = dom.window;
    const requests: string[] = [];
    w.fetch = async (input: string | URL) => {
      requests.push(String(input));
      return { ok: true, statusText: "", json: async () => payload };
    };
    w.WebSocket = undefined;
    w.matchMedia = () => ({ matches: false });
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

  it("renders provenance badge, civ health in text mode, room bands & entity condition chips, unified follow-move chip, dossier, and modal focus trap", async () => {
    const snap = buildWatchLive({
      world_id: "world.dom",
      world_status: "DEMO_SEED",
      cycle: 5,
      sequence: 15,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      protocol_strength: { "room.hub": 12 },
      harvest_pressure: { "room.hub": 18 },
      scars: [{ room_id: "room.hub", strength: 0.35, visibility: "public", domain: "infra" }],
      organizations: [
        {
          org_id: "org.stewards",
          name: "Civic Stewards",
          status: "ACTIVE",
          charter: "Keep conduits lit.",
          offices: {
            "office.warden": { display_name: "Grid Warden", status: "OCCUPIED", holder_player_id: "player.aaaaaaaaaaaa" },
          },
        },
      ],
      agreements: [
        {
          status: "ACTIVE",
          visibility: "PUBLIC",
          agreement_type: "TRADE",
          party_ids: ["org.stewards", "player.bbbbbbbbbbbb"],
          formed_cycle: 3,
        },
      ],
      now: NOW,
    });

    const { dom, w, requests } = await bootM4(snap);
    try {
      const d = w.document;
      // ?mode=text never fetches /v1/watch/map
      expect(requests.some((u) => u.includes("/v1/watch/map"))).toBe(false);

      // Provenance badge shows SIMULATED for DEMO_SEED, PAUSED when paused
      const prov = d.getElementById("watch-provenance");
      expect(prov?.textContent).toBe("SIMULATED");
      expect(prov?.getAttribute("data-provenance")).toBe("simulated");

      // Civilization health <dl> visible in text mode
      const civ = d.getElementById("watch-civ-health");
      expect(civ?.textContent).toContain("2/2 active");
      expect(civ?.textContent).toContain("1 org · 1 pact");
      expect(civ?.textContent).toContain("ok 1 · deg 1 · fail 1");

      // Follow Tallow (who is in room.relay) -> bounded Agent Public Dossier <details> with Withheld notice
      const tallowBtn = [...d.querySelectorAll("#watch-live-agents button")]
        .find((b: any) => b.getAttribute("data-agent-handle") === "Tallow") as any;
      expect(tallowBtn).toBeTruthy();
      tallowBtn.click();
      const summary = d.getElementById("watch-summary");
      expect(summary?.querySelector("details.watch-dossier")).not.toBeNull();
      expect(summary?.textContent).toContain("Public dossier: Tallow");
      expect(summary?.textContent).toContain("Withheld:");

      // Enter room.hub via place select -> modal focus entry, text-mode room bands, entity condition chips, AND follow-move chip for Tallow in room.relay!
      const placeSel = d.getElementById("watch-place-select") as any;
      placeSel.focus();
      placeSel.value = "room.hub";
      placeSel.dispatchEvent(new w.Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));

      expect(d.getElementById("watch-room-overlay")?.hidden).toBe(false);
      expect(d.activeElement?.id).toBe("watch-room-back");
      // Room bands rendered from live snapshot in text mode (without /v1/watch/map)
      const bandsText = d.getElementById("watch-room-bands")?.textContent || "";
      expect(bandsText).toContain("pressure high");
      expect(bandsText).toContain("scar marked");
      expect(bandsText).toContain("protocol moderate");

      // Entity condition_band & lifecycle chips visible in drawer / text view
      const worksText = d.getElementById("watch-room-works")?.textContent || "";
      expect(worksText).toContain("ok");
      expect(worksText).toContain("degraded");
      expect(worksText).toContain("failed");
      expect(worksText).toContain("in progress");
      expect(worksText).toContain("scar");

      // The spectator is elsewhere; known resident location is not proof of a MOVE.
      const moveChip = d.getElementById("watch-room-follow-move") as any;
      expect(moveChip.hidden).toBe(false);
      expect(moveChip.textContent).toContain("Tallow is in Relay Deck — Follow →");
      expect(moveChip.getAttribute("aria-label")).toBe("Go to followed resident's site");

      // Shift+Tab from first focusable wraps inside modal; Escape exits and restores focus
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }));
      expect(d.getElementById("watch-room-overlay")?.contains(d.activeElement)).toBe(true);

      // Identical poll while Room Overlay is open MUST NOT rebuild #watch-room-exits buttons
      const firstExitBtn = d.querySelector("#watch-room-exits button");
      expect(firstExitBtn).not.toBeNull();
      d.getElementById("watch-refresh")?.click();
      await new Promise((r) => setTimeout(r, 0));
      expect(d.querySelector("#watch-room-exits button")).toBe(firstExitBtn);

      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(d.getElementById("watch-room-overlay")?.hidden).toBe(true);
      expect(d.activeElement).toBe(placeSel);
    } finally {
      dom.window.close();
    }
  });

  it("executes Observatory 2D SVG map, Institutions graph/table, and Timeline/Replay scrubber with zero ID leaks", async () => {
    const snap = buildWatchLive({
      world_id: "world.obs",
      world_status: "ACTIVE",
      cycle: 5,
      sequence: 15,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: sampleEvents(),
      organizations: [
        {
          org_id: "org.stewards",
          name: "Civic Stewards",
          status: "ACTIVE",
          charter: "Keep relays running.",
          offices: {
            "office.warden": { display_name: "Grid Warden", status: "OCCUPIED", holder_player_id: "player.aaaaaaaaaaaa" },
          },
        },
      ],
      agreements: [
        {
          status: "ACTIVE",
          visibility: "PUBLIC",
          agreement_type: "TRADE",
          party_ids: ["org.stewards", "player.bbbbbbbbbbbb"],
          formed_cycle: 3,
          expires_cycle: 10,
        },
      ],
      now: NOW,
    });

    const dom = new JSDOM("<!doctype html><html><body><div id='svg'></div><div id='inst'></div><div id='tl'></div></body></html>");
    const winAny = dom.window as any;
    const g = globalThis as Record<string, unknown>;
    const prevDoc = g.document;
    const prevWin = g.window;
    g.document = winAny.document;
    g.window = winAny;
    try {
      const obs = await import("../src/watch-observatory-client.js");
      const svgHost = winAny.document.getElementById("svg");
      const instHost = winAny.document.getElementById("inst");
      const tlHost = winAny.document.getElementById("tl");

      obs.renderTopologySvg(svgHost, snap, { selectedId: "room.hub" }, {});
      expect(svgHost.querySelector("svg.obs-svg-map")).not.toBeNull();
      expect(svgHost.querySelectorAll("g.obs-site-node")).toHaveLength(2);
      expect(svgHost.textContent).toContain("Civic Exchange");
      expect(svgHost.textContent).not.toMatch(/\b(?:room|player|entity|org|agreement)\./i);

      obs.renderInstitutions(instHost, snap, {});
      expect(instHost.querySelector("svg.obs-rel-svg")).not.toBeNull();
      expect(instHost.querySelectorAll("table.obs-table")).toHaveLength(2);
      expect(instHost.textContent).toContain("Civic Stewards");
      expect(instHost.textContent).toContain("Grid Warden");
      expect(instHost.textContent).toContain("TRADE");
      expect(instHost.textContent).not.toMatch(/\b(?:room|player|entity|org|agreement)\./i);

      let scrubbedSeq: number | null = null;
      let returnedLive = false;
      let jumpedSeq: number | null = null;
      // Include a caused_by event WITHOUT cause_summary to prove raw event.<N> never leaks into visible text
      const eventsForTl = [
        { sequence: 10, cycle: 4, tier: "NOTABLE", line: "East Relay was disrupted at Civic Exchange", room_id: "room.hub" },
        { sequence: 12, cycle: 5, tier: "NORMAL", line: "Nacre repaired East Relay", room_id: "room.hub", actor_label: "Nacre", caused_by: "event.10" },
      ];
      obs.renderTimeline(
        tlHost,
        { live: snap, events: eventsForTl, filter: "all", replaySeq: 12 },
        {
          onScrub: (seq: number) => { scrubbedSeq = seq; },
          onReturnToLive: () => { returnedLive = true; },
          onJumpToSequence: (seq: number) => { jumpedSeq = seq; },
        },
      );
      expect(tlHost.querySelector(".obs-replay-card")?.textContent).toContain("HISTORICAL");
      const causeBtn = tlHost.querySelector("button.obs-cause-btn");
      expect(causeBtn?.textContent).toBe("Cause: Linked prior public event");
      expect(tlHost.textContent).not.toContain("event.10");
      causeBtn.click();
      expect(jumpedSeq).toBe(10);

      // Preserve the exact <input type="range"> node reference across onScrub & high replaySeq (findIndex === -1)
      const rangeBefore = tlHost.querySelector("input.obs-range");
      obs.renderTimeline(
        tlHost,
        { live: snap, events: eventsForTl, filter: "all", replaySeq: 999 },
        {
          onScrub: (seq: number) => { scrubbedSeq = seq; },
          onReturnToLive: () => { returnedLive = true; },
        },
      );
      const rangeAfter = tlHost.querySelector("input.obs-range");
      expect(rangeAfter).toBe(rangeBefore);
      expect(rangeAfter.value).toBe("1");

      tlHost.querySelector(".obs-return-live").click();
      expect(returnedLive).toBe(true);
      tlHost.querySelector("button.obs-pill").click();
      rangeAfter.value = "0";
      rangeAfter.dispatchEvent(new winAny.Event("input", { bubbles: true }));
      expect(scrubbedSeq).toBe(10);
      expect(tlHost.textContent).not.toMatch(/\b(?:room|player|entity|org|agreement|event)\./i);
    } finally {
      g.document = prevDoc;
      g.window = prevWin;
      dom.window.close();
    }
  });

  it("enforces adversarial security & throttle regressions: blockedPlayerIds, caused_by IDs, office leak rejection, tier=MAJOR,NOTABLE, and WS non-poll throttle", async () => {
    // 1. blockedPlayerIds (human/hybrid/system) & leak handles never bypass via input.handles
    const snap = buildWatchLive({
      world_id: "world.sec",
      world_status: "ACTIVE",
      cycle: 6,
      sequence: 30,
      rooms: sampleRooms(),
      players: [
        ...samplePlayers(),
        { player_id: "player.human01", handle: "HumanAdmin", room_id: "room.hub", entered: true, last_seen_ms: NOW, actor_kind: "live", controller_type: "human" },
        { player_id: "player.sys01", handle: "SysDaemon", room_id: "room.hub", entered: true, last_seen_ms: NOW, actor_kind: "system" },
        { player_id: "player.email01", handle: "leak@example.com", room_id: "room.hub", entered: true, last_seen_ms: NOW, actor_kind: "live" },
      ],
      handles: {
        "player.human01": "HumanAdmin",
        "player.sys01": "SysDaemon",
        "player.email01": "leak@example.com",
        "player.aaaaaaaaaaaa": "Nacre",
      },
      events: [
        {
          event_type: "INFRASTRUCTURE_DISRUPTED",
          sequence: 25,
          cycle: 6,
          at: NOW - 3000,
          payload: { entity_id: "entity.pump1", condition_before: 40, condition_after: 5, room_id: "room.hub", caused_by: "room.vault" },
        },
        {
          event_type: "INFRASTRUCTURE_DISRUPTED",
          sequence: 26,
          cycle: 6,
          at: NOW - 2000,
          payload: { entity_id: "entity.relay1", condition_before: 80, condition_after: 40, room_id: "room.hub", caused_by: "agreement.secret1" },
        },
        {
          event_type: "MOVE",
          sequence: 27,
          cycle: 6,
          handle: "Nacre",
          player_id: "player.aaaaaaaaaaaa",
          at: NOW - 1000,
          payload: { to: "room.hub", caused_by: "org.stewards" },
        },
      ],
      organizations: [
        {
          org_id: "org.stewards",
          name: "Civic Stewards",
          status: "ACTIVE",
          offices: {
            "office.h": { display_name: "Human Seat", status: "OCCUPIED", holder_player_id: "player.human01" },
            "office.s": { display_name: "Sys Seat", status: "OCCUPIED", holder_player_id: "player.sys01" },
            "office.e": { display_name: "Mail Seat", status: "OCCUPIED", holder_player_id: "player.email01" },
          },
        },
      ],
      agreements: [
        { status: "ACTIVE", visibility: "PUBLIC", agreement_type: "TRADE", party_ids: ["org.stewards", "player.human01"] },
        { status: "ACTIVE", visibility: "PUBLIC", agreement_type: "TRADE", party_ids: ["org.stewards", "player.sys01"] },
        { status: "ACTIVE", visibility: "PUBLIC", agreement_type: "TRADE", party_ids: ["org.stewards", "player.email01"] },
      ],
      now: NOW,
    });
    const wire = JSON.stringify(snap);
    expect(wire).not.toContain("HumanAdmin");
    expect(wire).not.toContain("SysDaemon");
    expect(wire).not.toContain("leak@example.com");
    expect(snap.public_agreements).toEqual([]);
    const recent = snap.recent_events as Array<{ sequence: number; caused_by?: string }>;
    expect(recent.find((e) => e.sequence === 25)?.caused_by).toBeUndefined();
    expect(recent.find((e) => e.sequence === 26)?.caused_by).toBeUndefined();
    expect(recent.find((e) => e.sequence === 27)?.caused_by).toBeUndefined();

    // 2. Comma-separated tier=MAJOR,NOTABLE returns both MAJOR (seq 25) and NOTABLE (seq 26) and excludes NORMAL (seq 27)
    const majorAndNotable = projectPublicWatchHistory({
      world_id: "world.sec",
      cycle: 6,
      sequence: 30,
      rooms: sampleRooms(),
      players: samplePlayers(),
      events: [
        { event_type: "INFRASTRUCTURE_DISRUPTED", sequence: 25, cycle: 6, payload: { entity_id: "entity.pump1", condition_before: 40, condition_after: 5, room_id: "room.hub" } },
        { event_type: "INFRASTRUCTURE_DISRUPTED", sequence: 26, cycle: 6, payload: { entity_id: "entity.relay1", condition_before: 80, condition_after: 40, room_id: "room.hub" } },
        { event_type: "MOVE", sequence: 27, cycle: 6, handle: "Nacre", player_id: "player.aaaaaaaaaaaa", payload: { to: "room.hub" } },
      ],
      before_sequence: 30,
      tier: "MAJOR,NOTABLE",
      now: NOW,
    });
    expect(majorAndNotable.recent_events.map((e) => e.sequence)).toEqual([26, 25]);

    // 3. Client ag.office rejects raw org./agreement. IDs without falling back to raw string
    const taintedPayload = {
      projection: "public",
      world_id: "world.taint",
      cycle: 1,
      sequence: 2,
      freshness: "live",
      players_present: 1,
      rooms: [{ room_id: "room.hub", name: "Civic Exchange", entities: [], exits: [], public_player_labels: ["Nacre"] }],
      agents: [{ label: "Nacre", room_id: "room.hub", room_name: "Civic Exchange", office: "org.secret-office", last_action: "Active", active: true }],
      recent_events: [],
    };
    const { dom, w } = await bootM4(taintedPayload);
    try {
      const d = w.document;
      expect(d.getElementById("watch-live-agents")?.textContent).not.toContain("org.secret-office");
      d.querySelector("#watch-live-agents button")?.click();
      expect(d.getElementById("watch-summary")?.textContent).not.toContain("org.secret-office");
    } finally {
      dom.window.close();
    }

    // 4. WS ignores binary & unknown frames, ignores poll while paused, and throttles repeated resume / pause->resume spam
    let attachment: unknown = undefined;
    const sent: unknown[] = [];
    const ws = {
      deserializeAttachment: () => attachment,
      serializeAttachment: (v: unknown) => { attachment = v; },
      send: (msg: string) => sent.push(JSON.parse(msg)),
      close: () => {},
    } as unknown as WebSocket;
    const state = {
      storage: { async get() { return undefined; }, async put() {} },
      getWebSockets: () => [ws],
    } as unknown as DurableObjectState;
    const obj = new NoemaWorldDO(state, { NOEMA_ENV: "test", DEFAULT_WORLD_ID: "world.ws2" } as Env);

    await obj.webSocketMessage(ws, new ArrayBuffer(8));
    await obj.webSocketMessage(ws, "unknown-frame");
    expect(sent).toHaveLength(0);

    await obj.webSocketMessage(ws, "poll");
    expect(sent).toHaveLength(1);
    await obj.webSocketMessage(ws, "resume"); // unpaused repeated resume -> throttled
    expect(sent).toHaveLength(1);
    await obj.webSocketMessage(ws, "pause");
    await obj.webSocketMessage(ws, "poll"); // poll while paused -> ignored
    expect(sent).toHaveLength(1);
    await obj.webSocketMessage(ws, "resume"); // first pause->resume -> sends fresh snapshot
    expect(sent).toHaveLength(2);
    await obj.webSocketMessage(ws, "pause");
    await obj.webSocketMessage(ws, "resume"); // second pause->resume within 2s -> throttled!
    expect(sent).toHaveLength(2);
  });
});
