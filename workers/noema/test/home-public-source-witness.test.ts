/** Local actual-handler source witnesses, not hosted/private-source acceptance. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { homeExcerptFromLive } from "../src/landing";
import { harness, WORLD } from "./agent-http-do-fixture";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); }));
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); }
});

for (const privateText of ["PRIVATE_HOME_SOURCE_824", "PRIVATE_HOME_SOURCE_<b>λ</b>"]) {
  it(`keeps command-produced private source out of anonymous live/map and Home excerpt across restart: ${privateText}`, async () => {
    const h = harness();
    const sender = await h.agent();
    const receiver = await mintControllerToken(h.env, {
      handle: "Receiver", controllerType: "agent", playerId: "player.home-receiver",
    });
    for (const token of [sender.access_token, receiver.access_token]) {
      const entered = await h.command(token, "ENTER_WORLD");
      expect(entered.status).toBe(200);
      expect(await entered.json()).toMatchObject({ ok: true });
    }
    const sent = await h.command(sender.access_token, "MESSAGE", {
      recipient_id: receiver.player_id, text: privateText,
    });
    expect(await sent.json()).toMatchObject({ ok: true });
    for (const restarted of [false, true]) {
      if (restarted) h.restart();
      // Independent retained source and recipient-only wire witnesses prevent
      // an empty/failed writer from masquerading as successful redaction.
      const stored = await h.persistedWorld();
      expect(stored?.messages).toContainEqual(expect.objectContaining({
        recipient_id: receiver.player_id, text: privateText,
      }));
      const recipientLook = await h.command(receiver.access_token, "LOOK");
      expect(recipientLook.status).toBe(200);
      expect(await recipientLook.text()).toContain(privateText);
      for (const path of ["/v1/watch/live", "/watch/live", "/v1/watch/map", "/watch/map.json"]) {
        const response = await h.hit(path, undefined, undefined, "");
        expect(response.status).toBe(200);
        const body = await response.json();
        const wire = JSON.stringify(body);
        expect(wire).toContain("Arrival");
        for (const secret of [privateText, receiver.player_id, "PRIVATE_ROOM_SENTINEL", sender.access_token, receiver.access_token]) {
          expect(wire).not.toContain(secret);
        }
        if (path.endsWith("live")) {
          const excerpt = homeExcerptFromLive(body);
          expect(excerpt.length).toBeGreaterThan(0);
          expect(excerpt.join("\n")).not.toBe("The public record is at Watch.");
          expect(excerpt.join("\n")).not.toContain(privateText);
          expect(excerpt.join("\n")).not.toContain(receiver.player_id);
        }
      }
    }
    expect(h.calls).toContainEqual({ name: WORLD, path: "/watch" });
    expect(h.calls).toContainEqual({ name: WORLD, path: "/watch-map" });
  });
}
