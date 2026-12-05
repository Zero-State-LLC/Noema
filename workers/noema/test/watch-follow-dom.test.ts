import { describe, it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { watchHtml } from "../src/watch";

const frame = () => ({ projection: "public", world_id: "world.local", cycle: 1, sequence: 4, freshness: "live", players_present: 1,
  rooms: [{ room_id: "room.a", name: "Hall", public_player_labels: ["Rivet"], entities: [], exits: [] }],
  agents: [{ label: "Rivet", room_id: "room.a", room_name: "Hall", last_action: "REPAIR", active: true }],
  recent_events: [{ sequence: 4, actor_label: "Rivet", room_id: "room.a", line: "Rivet repaired <img src=x onerror=alert(1)>", verb: "REPAIR", consequence: "&lt;script&gt; remains literal" }],
});
async function boot() {
  const dom = new JSDOM(watchHtml({ mode: "text" }), { url: "https://noema.test/watch?mode=text", runScripts: "outside-only", ...{ pretendToBeVisual: true } });
  // This test needs a larger DOM surface than the repo's deliberately minimal jsdom shim.
  const w: any = dom.window;
  let data: any = frame();
  let requests = 0;
  let now = 100000;
  let pending = false;
  const intervals: Array<{ run: () => void; ms: number }> = [];
  w.Date.now = () => now;
  (w as any).fetch = async () => { requests++; if (pending) return new Promise(() => {}); return { ok: true, json: async () => data }; };
  (w as any).WebSocket = undefined;
  (w as any).matchMedia = () => ({ matches: true });
  (w as any).HTMLCanvasElement.prototype.getContext = () => null;
  (w as any).setInterval = (run: () => void, ms: number) => intervals.push({ run, ms });
  (w as any).CSS = { escape: (s: string) => s };
  const source = [...w.document.querySelectorAll("script")].map((s: any) => s.textContent || "").find((s: string) => s.includes("const POLL_MS"))!;
  w.eval(source);
  await new Promise(r => setTimeout(r, 0));
  return { dom, w, get requests() { return requests; }, setPending(value = true) { pending = value; },
    advance(ms: number) {
      const end = now + ms;
      for (; now + 1000 <= end;) {
        now += 1000;
        for (const timer of intervals) if ((now - 100000) % timer.ms === 0) timer.run();
      }
      now = end;
    }, setData(next: any) { data = next; }, async refresh() {
    w.document.getElementById("watch-refresh")?.click();
    await new Promise(r => setTimeout(r, 0));
  } };
}
describe("WATCH follow in unsupported WebGL TEXT", () => {
  it("shows public resident occupancy in both place selectors without changing the Player census", async () => {
    const c = await boot();
    try {
      const d = c.w.document;
      const resident = { label: "Tallow", resident_id: "tallow", active: true, public_activity: true };
      const censusResident = { label: "Rivet", resident_id: "rivet", active: true, public_activity: true };
      const data = { ...frame(),
        rooms: [
          { ...frame().rooms[0], players_present: 1, occupants: [censusResident, resident] },
          { room_id: "room.b", name: "Yard", players_present: 0, occupants: [] },
        ],
        agents: [{ ...censusResident, room_id: "room.a" }, { ...resident, room_id: "room.a" }],
      };
      const labels = (room: string) => ["watch-place-select", "watch-room-select"]
        .map(id => d.getElementById(id).querySelector(`option[value="${room}"]`).textContent);
      c.setData(data); await c.refresh();
      expect(labels("room.a")).toEqual(["Hall (1 Player, 1 resident)", "Hall (1 Player, 1 resident)"]);
      expect(d.getElementById("watch-players").textContent).toBe("Agents in public sites: 1");
      c.setData({ ...data, rooms: [
        { ...data.rooms[0], occupants: [censusResident] },
        { ...data.rooms[1], occupants: [resident] },
      ], agents: [data.agents[0], { ...data.agents[1], room_id: "room.b" }] });
      await c.refresh();
      expect(labels("room.a")).toEqual(["Hall (1 Player)", "Hall (1 Player)"]);
      expect(labels("room.b")).toEqual(["Yard (1 resident)", "Yard (1 resident)"]);
      c.setData({ ...data, freshness: "stale" }); await c.refresh();
      expect(labels("room.a")).toEqual(["Hall", "Hall"]);
      expect(labels("room.b")).toEqual(["Yard", "Yard"]);
    } finally { c.dom.window.close(); }
  }, 20000);

  it("ages retained evidence while paused and while transport is pending without repainting public content", async () => {
    const c = await boot();
    try {
      const d = c.w.document;
      c.setData({ ...frame(), sequence: 5 }); await c.refresh();
      expect(d.getElementById("watch-updated").textContent).toContain("progress observed 0s ago");
      d.querySelector("#watch-live-agents button").click();
      const actor = d.querySelector("#watch-live-agents button");
      actor.focus();
      const history = d.getElementById("watch-public-recent-list").firstChild;
      d.getElementById("watch-pause").click();
      const before = c.requests;
      c.advance(60000);
      expect(d.getElementById("watch-updated").textContent).toBe("refreshed 60s ago · progress observed 60s ago");
      expect(c.requests).toBe(before);
      expect(d.querySelector("#watch-live-agents button")).toBe(actor);
      expect(d.activeElement).toBe(actor);
      expect(d.getElementById("watch-public-recent-list").firstChild).toBe(history);
      c.setPending();
      d.getElementById("watch-pause").click();
      const pendingRequests = c.requests;
      c.advance(60000);
      expect(d.getElementById("watch-updated").textContent).toBe("refreshed 120s ago · progress observed 120s ago");
      expect(c.requests).toBe(pendingRequests);
      expect(d.querySelector("#watch-public-recent-list img")).toBeNull();
    } finally { c.dom.window.close(); }
  }, 20000);
  it("resets arrival age only on successful reads and progress age only on an advanced public head", async () => {
    const c = await boot();
    try {
      const d = c.w.document;
      c.setData({ ...frame(), sequence: 5 }); await c.refresh();
      d.getElementById("watch-pause").click();
      c.advance(10000);
      d.getElementById("watch-pause").click();
      await c.refresh();
      d.getElementById("watch-pause").click();
      expect(d.getElementById("watch-updated").textContent).toBe("refreshed 0s ago · progress observed 10s ago · unchanged public head");
      c.advance(10000);
      expect(d.getElementById("watch-updated").textContent).toBe("refreshed 10s ago · progress observed 20s ago · unchanged public head");
      c.setData({ ...frame(), sequence: 6 });
      d.getElementById("watch-pause").click();
      await c.refresh();
      expect(d.getElementById("watch-updated").textContent).toBe("refreshed 0s ago · progress observed 0s ago");
    } finally { c.dom.window.close(); }
  }, 20000);

  it("uses native keyboard controls, bounded literal details and no interaction fetch", async () => {
    const c = await boot();
    try {
      const d = c.w.document;
      const actor = d.querySelector("#watch-live-agents button")!;
      expect(actor).not.toBeNull();
      expect(actor.type).toBe("button");
      expect(actor.getAttribute("aria-label")).toBe("Follow Rivet");
      actor.focus(); expect(d.activeElement).toBe(actor);
      const before = c.requests;
      // Native button activation is delegated to the browser, not a pointer-only listener.
      actor.click();
      expect(c.requests).toBe(before);
      expect(d.activeElement?.getAttribute("data-agent-handle")).toBe("Rivet");
      expect(d.querySelector("#watch-live-agents button")?.getAttribute("aria-pressed")).toBe("true");
      expect(d.getElementById("watch-history-scope").value).toBe("followed");
      expect(d.querySelectorAll("#watch-public-recent-list li")).toHaveLength(1);
      const summary = d.querySelector("#watch-public-recent-list summary")!;
      expect(summary.textContent).toContain("<img src=x onerror=alert(1)>");
      expect(d.querySelector("#watch-public-recent-list img")).toBeNull();
      expect(d.querySelector("#watch-public-recent-list p")?.textContent).toContain("&lt;script&gt;");
      expect(d.getElementById("watch-updated")?.textContent).toContain("progress age unknown");
      d.getElementById("watch-follow-clear")!.click();
      expect(d.getElementById("watch-public-recent-status")?.textContent).toContain("Select a public inhabitant");
    } finally { c.dom.window.close(); }
  }, 20000);
  it("clears removed, duplicated and stale inhabitants without inferring a historical location", async () => {
    const c = await boot();
    try {
      const d = c.w.document;
      d.querySelector("#watch-live-agents button").click();
      await c.refresh();
      expect(d.getElementById("watch-updated").textContent).toContain("unchanged public head");
      expect(d.getElementById("watch-updated").textContent).not.toMatch(/quiescent|healthy/i);
      expect(d.getElementById("watch-updated").textContent).toContain("progress age unknown");
      c.setData({ ...frame(), cycle: 0, sequence: 3 }); await c.refresh();
      expect(d.getElementById("watch-updated").textContent).toContain("public head ordering unknown");
      c.setData(frame()); await c.refresh();
      expect(d.getElementById("watch-updated").textContent).toContain("progress age unknown");
      for (const next of [
        { ...frame(), agents: [] },
        { ...frame(), agents: [...frame().agents, ...frame().agents] },
        { ...frame(), rooms: [{ ...frame().rooms[0], hidden: true }] },
        { ...frame(), freshness: "stale" },
      ]) {
        c.setData(next); await c.refresh();
        expect(d.querySelectorAll("#watch-live-agents button")).toHaveLength(0);
        expect(d.querySelectorAll("#watch-public-recent-list li")).toHaveLength(0);
        expect(d.getElementById("watch-public-recent-status").textContent).toMatch(/unavailable|absent/);
      }
      c.setData(frame()); await c.refresh();
      expect(d.querySelectorAll("#watch-live-agents button")).toHaveLength(1);
      d.body.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(d.getElementById("watch-following").hidden).toBe(true);
    } finally { c.dom.window.close(); }
  }, 20000);
});

it("shows the followed resident's three latest public room entries including replies in text mode", async () => {
  const c = await boot();
  try {
    const d = c.w.document;
    const room_activity = [
      { sequence: 2, actor_label: "Rivet", line: "Older entry" },
      { sequence: 4, actor_label: "Rivet", line: "Fixed the pump" },
      { sequence: 6, actor_label: "Sage", line: "Other activity" },
      { sequence: 5, actor_label: "Sage", listener_label: "Rivet", kind: "speech", speech: "Thank you", occurred_at: 100000 },
      { sequence: 3, actor_label: "Rivet", line: "Inspected the pump" },
    ];
    const update = async (items: any[], sequence: number) => {
      c.setData({ ...frame(), sequence, rooms: [{ ...frame().rooms[0], room_activity: items }] });
      await c.refresh();
    };
    await update(room_activity, 6);
    d.querySelector("#watch-live-agents button").click();
    const select = d.getElementById("watch-place-select");
    select.value = "room.a";
    select.dispatchEvent(new c.w.Event("change"));
    const log = () => d.querySelector("#watch-room-text .room-focus-log");
    expect(log().querySelectorAll("li")).toHaveLength(3);
    expect(log().textContent).toContain("00:01:40 UTC");
    expect(log().textContent).toMatch(/Thank you.*Fixed the pump.*Inspected the pump/);
    expect(log().textContent).not.toMatch(/Other activity|Older entry/);
    expect(d.querySelector("#watch-room-text").textContent).toContain("Other activity");
    await update(room_activity.map(a => ({ ...a, actor_label: "Sage", listener_label: "" })), 7);
    expect(log().textContent).toContain("No recent public activity for Rivet");
    d.getElementById("watch-room-follow-chip").click();
    expect(log()).toBeNull();
  } finally { c.dom.window.close(); }
}, 20000);

it("applies camera resize immediately to the room label viewport", () => {
  const dom = new JSDOM(watchHtml({ mode: "text" }));
  try {
    const w: any = dom.window;
    const labels = w.document.getElementById("watch-room-labels")!;
    expect(w.getComputedStyle(labels).transitionProperty).toBe("none");
  } finally { dom.window.close(); }
});
