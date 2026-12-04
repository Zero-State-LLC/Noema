import { describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import { watchHtml } from "../src/watch";
import { PRESENCE_IDLE_MS } from "../src/ops";
import { publicFollowModel } from "../src/watch-follow";
import { buildStageModel } from "../src/watch-stage-model";
import { harness, WORLD } from "./agent-http-do-fixture";

const handles = ["Foundry-Aster", "Foundry-Briar", "Foundry-Cairn",
  "Foundry-Dune", "Foundry-Ember", "Foundry-Fern"];

describe("WATCH resident qualification through the local command boundary", () => {
  it("projects six independent Controllers and follows room membership across idle expiry and recovery", async () => {
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const h = harness();
      h.env.NOEMA_ENV = "test";
      const snapshot = async () => {
        const response = await h.hit("/v1/watch/live");
        expect(response.status).toBe(200);
        return response.json() as Promise<any>;
      };
      const tokens = [];
      for (const handle of handles) {
        const response = await h.hit("/v1/auth/dev-token", { handle, controller_type: "agent" });
        expect(response.status).toBe(200);
        const identity = await response.json() as { access_token: string; player_id: string; controller_id: string };
        const me = await h.hit("/v1/me", undefined, identity.access_token);
        expect(await me.json()).toMatchObject({ principal: { controller_id: identity.controller_id, player_id: identity.player_id } });
        tokens.push(identity);
      }
      expect(new Set(tokens.map(({ controller_id }) => controller_id)).size).toBe(6);
      expect(await snapshot()).toMatchObject({ world_id: WORLD, players_present: 0, agents: [] });

      for (const { access_token } of tokens) {
        const entered = await h.command(access_token, "ENTER_WORLD");
        expect(await entered.json()).toMatchObject({ ok: true, observation: { location: { room_id: "room.a" } } });
      }
      const first = await snapshot();
      const dom = new JSDOM(watchHtml({ mode: "text" }), {
        url: "https://noema.invalid/watch?mode=text&place=a",
        runScripts: "outside-only",
        ...{ pretendToBeVisual: true },
      });
      try {
        // Use the real jsdom surface beyond the narrow shared test shim.
        const browser: any = dom.window;
        browser.fetch = async () => Response.json(first);
        browser.WebSocket = undefined;
        browser.matchMedia = () => ({ matches: true });
        browser.HTMLCanvasElement.prototype.getContext = () => null;
        const script = Array.from(browser.document.scripts).find((node: any) => node.textContent?.includes("const POLL_MS"));
        expect(script).toBeDefined();
        browser.eval((script as { textContent: string }).textContent);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const select = browser.document.querySelector("#watch-place-select")!;
        select.value = "room.a";
        select.dispatchEvent(new browser.Event("change"));
        const overview = browser.document.querySelectorAll("#watch-live-agents [data-agent-handle]");
        expect(Array.from(overview, (row: any) => row.getAttribute("data-agent-handle"))).toEqual(handles);
        const roomCards = browser.document.querySelectorAll("#watch-room-agents button");
        expect(Array.from(roomCards, (row: any) => row.getAttribute("data-handle"))).toEqual(handles);
        roomCards[0].click();
        expect(browser.document.querySelector("#watch-room-agents button")?.getAttribute("aria-pressed")).toBe("true");
      } finally {
        dom.window.close();
      }
      expect(first.players_present).toBe(6);
      expect(first.agents.map((agent: { label: string }) => agent.label)).toEqual(handles);
      expect(first.rooms.find((r: { room_id: string }) => r.room_id === "room.a").public_player_labels).toEqual(handles);
      expect(buildStageModel(first).sites.find((site) => site.id === "room.a")?.tokens.map((t) => t.handle)).toEqual(handles);
      expect(publicFollowModel(first, handles[0]).roomId).toBe("room.a");
      for (const { controller_id, player_id } of tokens) {
        expect(JSON.stringify(first)).not.toContain(controller_id);
        expect(JSON.stringify(first)).not.toContain(player_id);
      }

      now += 1000;
      const moved = await h.command(tokens[0].access_token, "MOVE", { target_id: "east" });
      expect(await moved.json()).toMatchObject({ ok: true, observation: { location: { room_id: "room.b" } } });
      const second = await snapshot();
      expect(publicFollowModel(second, handles[0]).roomId).toBe("room.b");
      expect(publicFollowModel(second, handles[0]).events).toEqual(expect.arrayContaining([
        expect.objectContaining({ actor_label: handles[0], projection_id: "agent_move" }),
      ]));

      now += PRESENCE_IDLE_MS - 1000;
      expect((await snapshot()).players_present).toBe(6);
      now += 1;
      const expired = await snapshot();
      expect(expired.sequence).toBe(second.sequence);
      expect(expired.players_present).toBe(1);
      expect(publicFollowModel(expired, handles[1]).roomId).toBe("");
      expect(publicFollowModel(expired, handles[0]).roomId).toBe("room.b");
      const map = await h.hit("/v1/watch/map");
      expect(await map.json()).toMatchObject({ health: { players_present: 1 } });
      expect(h.liveWorld()?.players[tokens[1].player_id]?.entered).toBe(true);

      const looks = await h.command(tokens[1].access_token, "LOOK");
      expect(await looks.json()).toMatchObject({ ok: true, observation: { location: { room_id: "room.a" } } });
      const returned = await snapshot();
      expect(returned.players_present).toBe(2);
      expect(publicFollowModel(returned, handles[1]).roomId).toBe("room.a");
    } finally {
      clock.mockRestore();
    }
  });
});
