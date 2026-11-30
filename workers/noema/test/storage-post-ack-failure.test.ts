/** Characterization, not approval of post-ACK error semantics or economic rollback. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorldHead } from "../src/settle";
import type { WorldRuntime } from "../src/world-actions";
import { WORLD } from "./agent-http-do-fixture";
import { storageFleet } from "./storage-qualification-fixture";

afterEach(() => vi.unstubAllGlobals());

describe("slice09 canonical ACK followed by local world-save failure", () => {
  it.each(["TOOBIG", "storage unavailable"])("records canonical advancement without claiming rollback (%s)", async fault => {
    const h = await storageFleet();
    const before = (await h.persistedWorld())!;
    let head: WorldHead = {
      world_id: WORLD, revision: 0, sequence: before.sequence, cycle: before.cycle,
      status: "ACTIVE", settlement_health: "HEALTHY", state_json: structuredClone(before),
      ledger_head_digest: "sha256:fixture-before", writer_generation: "do.1",
    };
    const commits: Array<{ p_expected_revision: number; p_state_json: WorldRuntime; p_events: Array<{ sequence: number }> }> = [];
    const order: string[] = [];
    h.env.SUPABASE_URL = "https://settlement.invalid";
    h.env.SUPABASE_SERVICE_ROLE_KEY = "offline-fixture-only-not-a-service-key";
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== "https://settlement.invalid") throw new Error("External network forbidden");
      if (url.pathname === "/rest/v1/noema_world_heads") return Response.json([structuredClone(head)]);
      if (url.pathname !== "/rest/v1/rpc/noema_commit_canonical_settlement") throw new Error("Unexpected fake settlement route");
      const body = JSON.parse(String(init?.body)) as typeof commits[number];
      expect(body.p_expected_revision).toBe(head.revision);
      expect(body.p_events[0].sequence).toBe(head.sequence + 1);
      commits.push(body);
      head = { ...head, revision: (head.revision ?? 0) + 1, sequence: body.p_state_json.sequence,
        cycle: body.p_state_json.cycle, state_json: structuredClone(body.p_state_json) };
      order.push("canonical-ack");
      // Arm only after the real settlement code receives a successful fake RPC.
      if (commits.length === 1) h.setWorldWriteError(fault);
      return Response.json({ ok: true, revision: head.revision, sequence: head.sequence, idempotent: false });
    }));
    const failed = await h.send("MOVE", { direction: "east" }, { idempotency_key: "post-ack.move" });
    order.push("command-returned");
    expect(failed.status).toBe(200);
    expect(failed.result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(order).toEqual(["canonical-ack", "command-returned"]);
    expect(commits).toHaveLength(1);
    expect(h.worldWriteBytes).toHaveLength(fault === "TOOBIG" ? 2 : 1);
    expect(await h.persistedWorld()).toEqual(before);
    expect(await h.persistedMeta()).toMatchObject({ revision: 1, settlement_ok: true, settlement_health: "HEALTHY" });
    expect(head.state_json.players["player.storage-0"].room_id).toBe("room.b");
    expect(head.state_json.players["player.storage-0"].budgets.energy).toBeLessThan(before.players["player.storage-0"].budgets.energy);

    // Cold read sees the old local snapshot. A new mutation restores the canonical
    // head through the existing pre-command fence, then commits from that head.
    h.setWorldWriteError();
    h.restart();
    const coldRead = await h.send("LOOK");
    expect(coldRead.result.ok).toBe(true);
    expect(coldRead.result.observation?.location?.room_id).toBe("room.a");
    expect(commits).toHaveLength(1);
    const recovered = await h.send("MOVE", { direction: "west" }, { idempotency_key: "post-ack.return" });
    expect(recovered.result.ok).toBe(true);
    expect(commits).toHaveLength(2);
    expect(head.revision).toBe(2);
    expect((await h.persistedWorld())!.players["player.storage-0"].room_id).toBe("room.a");
    expect(head.state_json.players["player.storage-0"].material_lots).toEqual(before.players["player.storage-0"].material_lots);
  });
});
