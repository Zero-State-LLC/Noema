import { describe, expect, it } from "vitest";
import type { CommandResult, Env, PlayerPrincipal } from "../src/types";
import type { WorldRuntime } from "../src/world-actions";
import { NoemaWorldDO } from "../src/world-do";

const worldId = "test.compaction-986";
const admin: PlayerPrincipal = {
  player_id: "player.Tallow-Quartermaster", agent_id: "agent.tallow", session_id: "sess.tallow",
  controller_id: "ctrl.tallow", controller_type: "agent", issued_by: "admin",
  authentication_context: "controller_token",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"], protocol_version: "1",
};
const resumed: PlayerPrincipal = {
  ...admin, player_id: "player.Aphelia-Founder", agent_id: "agent.aphelia",
  controller_id: "ctrl.aphelia", session_id: "sess.aphelia", issued_by: undefined,
  authentication_context: "resume",
};

function harness() {
  const initial = {
    world_id: worldId, world_name: "Compaction regression", cycle: 10, sequence: 100,
    entry_room_id: "room.a",
    rooms: {
      "room.a": { room_id: "room.a", name: "A", description: "A.", exits: [{ direction: "east", to_room_id: "room.b" }], entities: [] },
      "room.b": { room_id: "room.b", name: "B", description: "B.", exits: [{ direction: "west", to_room_id: "room.a" }], entities: [] },
    },
    players: {}, trades: {}, messages: [], organizations: {}, seen_idempotency: {}, unsettled: [],
  } as unknown as WorldRuntime;
  const bag = new Map<string, unknown>([
    ["world", initial],
    ["world_meta", { status: "ACTIVE", genesis_id: "genesis.compaction", config_frozen: true, settlement_health: "HEALTHY" }],
  ]);
  let failures = 0;
  let worldPuts = 0;
  const state = {
    storage: {
      async get(key: string) { return structuredClone(bag.get(key)); },
      async put(keyOrEntries: string | Record<string, unknown>, value?: unknown) {
        if (typeof keyOrEntries === "string") {
          if (keyOrEntries === "world") {
            worldPuts++;
            if (failures > 0) { failures--; throw new Error("string or blob too big: SQLITE_TOOBIG"); }
          }
          bag.set(keyOrEntries, structuredClone(value));
          return;
        }
        if ("world" in keyOrEntries) {
          worldPuts++;
          if (failures > 0) { failures--; throw new Error("string or blob too big: SQLITE_TOOBIG"); }
        }
        for (const [k, v] of Object.entries(keyOrEntries)) {
          bag.set(k, structuredClone(v));
        }
      },
      async setAlarm() {}, async deleteAlarm() {}, async getAlarm() { return null; },
    },
  } as unknown as DurableObjectState;
  const env = { TOKEN_SIGNING_SECRET: "test-compaction-secret", NOEMA_ENV: "production", DEFAULT_WORLD_ID: worldId } as Env;
  let instance = new NoemaWorldDO(state, env);
  let n = 0;
  const send = async (principal: PlayerPrincipal, command: string, args = {}, idempotencyKey?: string) => {
    const response = await instance.fetch(new Request("https://do/command", {
      method: "POST", headers: { "content-type": "application/json", "x-noema-world-id": worldId },
      body: JSON.stringify({ principal, envelope: { request_id: `r${++n}`, command, arguments: args, idempotency_key: idempotencyKey }, world_id: worldId }),
    }));
    return await response.json() as CommandResult;
  };
  return {
    send, bag, world: () => structuredClone(bag.get("world")) as WorldRuntime,
    fail: (count: number) => { failures = count; worldPuts = 0; }, puts: () => worldPuts,
    restart: () => { instance = new NoemaWorldDO(state, env); },
  };
}

async function entered() {
  const h = harness();
  expect((await h.send(admin, "ENTER_WORLD")).ok).toBe(true);
  expect((await h.send(resumed, "ENTER_WORLD")).ok).toBe(true);
  const w = h.world();
  expect(w.players[admin.player_id].actor_kind).toBe("system");
  expect(w.players[resumed.player_id].actor_kind).toBe("live");
  // Persist representative holdings and private memory before loading a new DO.
  w.players[admin.player_id].budgets.energy = 37;
  w.players[admin.player_id].budgets.storage = 13;
  w.players[admin.player_id].material_lots = [{ material: "FERROUS_ORE", amount: 3, grade: "SOUND", origin_room_id: "room.a" }];
  w.players[admin.player_id].trade_memory = {
    catalog_id: "social-memory-catalog/gc3-s0", edges: { [resumed.player_id]: ["RELIABLE"] },
  };
  // A non-entered system actor is not proof of disposability either.
  w.players["player.idle"] = { ...structuredClone(w.players[admin.player_id]), entered: false };
  w.trades = {
    "trade.keep": {
      trade_id: "trade.keep", proposer_id: admin.player_id, counterparty_id: resumed.player_id,
      offered: { energy: 2 }, requested: { influence: 1 }, reserved: { energy: 2 }, status: "OPEN",
    },
  };
  w.messages = Array.from({ length: 25 }, (_, i) => ({
    message_id: `message.${i}`, sender_id: admin.player_id, recipient_id: resumed.player_id,
    text: `message ${i}`, status: "DELIVERED", delivered_cycle: 10,
  }));
  h.bag.set("world", w);
  h.restart();
  return h;
}

describe("TOOBIG compaction preserves Players and economic/replay state (#986)", () => {
  it("preserves entered admin-minted Players, holdings, memory, trades and exact replay after a successful compact save", async () => {
    const h = await entered();
    const before = h.world();
    const replay = await h.send(resumed, "MOVE", { direction: "east" }, "move-once");
    expect(replay.ok).toBe(true);
    const cacheBefore = h.world().seen_idempotency;
    h.fail(1);
    expect((await h.send(resumed, "LOOK")).ok).toBe(true);
    expect(h.puts()).toBe(2);
    const after = h.world();
    expect(after.players[admin.player_id]).toEqual(before.players[admin.player_id]);
    expect(after.players["player.idle"]).toEqual(before.players["player.idle"]);
    expect(after.trades).toEqual(before.trades);
    for (const [key, value] of Object.entries(cacheBefore)) expect(after.seen_idempotency[key]).toEqual(value);
    expect(after.messages).toEqual(before.messages.slice(-20));
    expect((await h.send(admin, "LOOK")).ok).toBe(true);
    h.restart();
    const sequence = h.world().sequence;
    expect(await h.send(resumed, "MOVE", { direction: "east" }, "move-once")).toEqual(replay);
    expect(h.world().sequence).toBe(sequence);
  });

  it("does not mutate the live or persisted world destructively when the compact retry also fails", async () => {
    const h = await entered();
    const before = h.world();
    h.fail(2);
    const result = await h.send(resumed, "MOVE", { direction: "east" });
    expect(result).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(h.puts()).toBe(2);
    expect(h.world()).toEqual(before);
    // A subsequent successful save exposes any destructive in-memory cleanup.
    expect((await h.send(resumed, "LOOK")).ok).toBe(true);
    const after = h.world();
    expect(after.players[admin.player_id].budgets).toEqual(before.players[admin.player_id].budgets);
    expect(after.players[admin.player_id].material_lots).toEqual(before.players[admin.player_id].material_lots);
    expect(after.players[admin.player_id].trade_memory).toEqual(before.players[admin.player_id].trade_memory);
    expect(after.trades).toEqual(before.trades);
    expect(after.messages).toEqual(before.messages);
    for (const [key, value] of Object.entries(before.seen_idempotency)) expect(after.seen_idempotency[key]).toEqual(value);
  });

  it("fails closed without retrying when no safe message-tail reduction is available", async () => {
    const h = harness();
    expect((await h.send(admin, "ENTER_WORLD")).ok).toBe(true);
    const before = h.world();
    h.fail(10);
    expect(await h.send(admin, "LOOK")).toMatchObject({ ok: false, error: { code: "COMMAND_FAILED" } });
    expect(h.puts()).toBe(1);
    expect(h.world()).toEqual(before);
  });
});
