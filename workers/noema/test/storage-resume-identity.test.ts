import { describe, expect, it } from "vitest";
import { mintControllerToken, mintHumanPlatformToken } from "../src/auth";
import { mintHs256 } from "../src/jwt";
import { handleProtocolFrame, principalFromResume, type ProtocolState } from "../src/protocol-ws";
import { ACCEPTED_SEALS } from "../src/seal";
import type { CommandResult } from "../src/types";
import { harness, WORLD } from "./agent-http-do-fixture";

const blank = (): ProtocolState => ({ principal: null, adminToken: "" });
const request = new Request("https://noema.invalid/protocol/v1/ws");
const act = (request_id: string, verb = "LOOK", parameters = {}) => ({
  type: "ACT", request_id, body: { action: { verb, parameters } },
});
function wsRoute(h: ReturnType<typeof harness>): Parameters<typeof handleProtocolFrame>[4] {
  return async (_env, world, principal, envelope) => h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName(world)).fetch(
    new Request("https://do/command", { method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": world },
      body: JSON.stringify({ principal, envelope, world_id: world }) }),
  );
}

describe("slice10 accepted RFC0120 HTTP / WS AUTH / HELLO resume identity", () => {
  it.each([false, true])("keeps the same Player, Controller, session, jti and holdings across transports (admin=%s)", async issuedByAdmin => {
    const h = harness();
    const credential = await mintControllerToken(h.env, { handle: "parity", controllerType: "agent", issuedByAdmin });
    const enter = await h.command(credential.access_token, "ENTER_WORLD");
    expect((await enter.json() as CommandResult).ok).toBe(true);
    const seeded = (await h.persistedWorld())!;
    seeded.players[credential.player_id].budgets.energy = 37;
    seeded.players[credential.player_id].material_lots = [{ material: "FERROUS_ORE", amount: 3, grade: "SOUND", origin_room_id: "room.a" }];
    await h.seedWorld(seeded);
    const route = wsRoute(h);
    const auth = await handleProtocolFrame(h.env, request, blank(), {
      type: "AUTH", request_id: "auth", body: { access_token: credential.access_token, prompt_version_hash: ACCEPTED_SEALS[0] },
    }, route);
    expect(auth.reply.type).toBe("AUTH_ACK");
    const resume_token = (auth.reply.body as { resume_token: string }).resume_token;
    const hello = await handleProtocolFrame(h.env, request, blank(), {
      type: "HELLO", request_id: "hello", body: { resume_token, supported_protocols: ["agent-protocol/v1"] },
    }, route);
    expect(hello.reply.type).toBe("HELLO_ACK");
    for (const key of ["player_id", "controller_id", "session_id", "jti", "controller_type", "agent_id"] as const) {
      expect(hello.state.principal?.[key]).toBe(auth.state.principal?.[key]);
    }
    expect(hello.state.seal).toBe(auth.state.seal);
    expect(hello.state.principal?.scopes).toEqual(auth.state.principal?.scopes);
    for (const state of [auth.state, hello.state]) {
      const out = await handleProtocolFrame(h.env, request, state, act(`look.${state.principal?.authentication_context}`), route);
      expect(out.reply.type).toBe("ACT_RESULT");
      expect((out.reply.body as CommandResult).observation?.player_id).toBe(credential.player_id);
      expect((out.reply.body as CommandResult).observation?.in_world).toBe(true);
    }
    h.restart();
    const http = await h.command(credential.access_token, "LOOK");
    expect((await http.json() as CommandResult).observation?.player_id).toBe(credential.player_id);
    const after = (await h.persistedWorld())!;
    expect(Object.keys(after.players)).toEqual([credential.player_id]);
    expect(after.players[credential.player_id].budgets.energy).toBe(37);
    expect(after.players[credential.player_id].material_lots).toEqual(seeded.players[credential.player_id].material_lots);
  });

  it("rejects human platform credentials on both transports and legacy non-agent resume claims", async () => {
    const h = harness();
    const human = await mintHumanPlatformToken(h.env, { identityId: "id.watcher", handle: "watcher" });
    expect((await h.command(human.access_token, "ENTER_WORLD")).status).toBe(403);
    const auth = await handleProtocolFrame(h.env, request, blank(), {
      type: "AUTH", request_id: "human", body: { access_token: human.access_token },
    }, wsRoute(h));
    expect(auth.reply.type).toBe("ERROR");
    expect(auth.state.principal).toBeNull();
    const now = Math.floor(Date.now() / 1000);
    for (const controller_type of ["human", "hybrid", "", undefined]) {
      const token = await mintHs256({ typ: "resume", player_id: "player.legacy", controller_id: "ctrl.legacy",
        controller_type, iat: now, exp: now + 60 }, h.env.TOKEN_SIGNING_SECRET!);
      expect(await principalFromResume(h.env, token)).toBeNull();
      const hello = await handleProtocolFrame(h.env, request, blank(), {
        type: "HELLO", body: { resume_token: token },
      }, wsRoute(h));
      expect(hello.state.principal).toBeNull();
      const denied = await handleProtocolFrame(h.env, request, hello.state, act("legacy"), wsRoute(h));
      expect(denied.reply.type).toBe("ERROR");
    }
    expect(h.calls.filter(call => call.name === WORLD && call.path === "/command")).toHaveLength(0);
  });
});
