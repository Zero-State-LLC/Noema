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
  (w as any).fetch = async () => { requests++; return { ok: true, json: async () => data }; };
  (w as any).WebSocket = undefined;
  (w as any).matchMedia = () => ({ matches: true });
  (w as any).HTMLCanvasElement.prototype.getContext = () => null;
  (w as any).setInterval = () => 0;
  (w as any).CSS = { escape: (s: string) => s };
  const source = [...w.document.querySelectorAll("script")].map((s: any) => s.textContent || "").find((s: string) => s.includes("const POLL_MS"))!;
  w.eval(source);
  await new Promise(r => setTimeout(r, 0));
  return { dom, w, get requests() { return requests; }, setData(next: any) { data = next; }, async refresh() {
    w.document.getElementById("watch-refresh")?.click();
    await new Promise(r => setTimeout(r, 0));
  } };
}
describe("WATCH follow in unsupported WebGL TEXT", () => {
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
