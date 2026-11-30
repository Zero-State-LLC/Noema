import { afterEach, expect, it, vi } from "vitest";
import { harness } from "./agent-http-do-fixture";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each(["HTTP_520", "HTTP_503", "57014"])("adopts a moved readable head after ambiguous %s without inventing a successful action receipt", async code => {
  const h = harness();
  const token = (await h.agent()).access_token;
  await h.command(token, "ENTER_WORLD");
  const before = (await h.persistedWorld())!;
  const canonical = structuredClone(before);
  canonical.sequence += 1;
  canonical.players["player.boundary"].room_id = "room.b";
  canonical.players["player.boundary"].budgets.energy -= 2;
  canonical.seen_idempotency = {};
  let failed = false;
  let readsAfterFailure = 0;
  h.env.SUPABASE_URL = "https://recovery.invalid";
  h.env.SUPABASE_SERVICE_ROLE_KEY = "inert-fixture";
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://recovery.invalid");
    if (url.pathname === "/rest/v1/noema_world_heads") {
      if (failed) readsAfterFailure++;
      return Response.json([{ world_id: before.world_id, revision: failed ? 9 : 0,
        sequence: failed ? canonical.sequence : before.sequence, cycle: before.cycle,
        status: "ACTIVE", settlement_health: "HEALTHY", state_json: failed ? canonical : before }]);
    }
    expect(url.pathname).toBe("/rest/v1/rpc/noema_commit_canonical_settlement");
    failed = true;
    return code.startsWith("HTTP_") ? new Response("gateway response lost after possible commit", { status: Number(code.slice(5)) })
      : Response.json({ code: "57014", message: "canceling statement due to statement timeout" }, { status: 500 });
  }));
  const result = await (await h.command(token, "MOVE", { target_id: "east" }, { idempotency_key: "ambiguous" })).json();
  expect(result).toMatchObject({ ok: false, error: { code: "SETTLEMENT_RETRY" } });
  expect(readsAfterFailure).toBe(1);
  expect((await h.persistedMeta())!).toMatchObject({ status: "ACTIVE", settlement_health: "HEALTHY", revision: 9 });
  const after = (await h.persistedWorld())!;
  expect(after.sequence).toBe(canonical.sequence);
  expect(after.players["player.boundary"].room_id).toBe("room.b");
  expect(after.players["player.boundary"].budgets.energy).toBe(canonical.players["player.boundary"].budgets.energy);
  expect(after.seen_idempotency["player.boundary::ambiguous"]).toBeUndefined();
});
