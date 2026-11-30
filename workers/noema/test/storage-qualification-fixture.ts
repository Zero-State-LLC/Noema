/** Bounded offline fleet, real Worker/DO admission and reducers, no production reads. */
import { expect } from "vitest";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

export const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

export async function storageFleet() {
  const initial = fixtureWorld();
  initial.world_name = "Bounded storage qualification";
  initial.rooms["room.a"].entities = Array.from({ length: 16 }, (_, i) => ({
    entity_id: `entity.fixture.${i}`, label: `Fixture site ${i}`, entity_type: "SITE", condition: 40,
  }));
  const h = harness(initial);
  const tokens: string[] = [];
  for (let i = 0; i < 6; i++) {
    const credential = await mintControllerToken(h.env, {
      handle: `storage-${i}`, playerId: `player.storage-${i}`, controllerType: "agent", issuedByAdmin: true,
    });
    tokens.push(credential.access_token);
    expect((await (await h.command(credential.access_token, "ENTER_WORLD")).json() as CommandResult).ok).toBe(true);
  }
  const world = (await h.persistedWorld())!;
  for (let i = 0; i < 6; i++) {
    const player = world.players[`player.storage-${i}`];
    player.budgets.energy = 30 + i;
    player.budgets.storage = 12;
    player.material_lots = [{ material: "FERROUS_ORE", amount: i + 1, grade: "SOUND", origin_room_id: "room.a" }];
    player.trade_memory = { catalog_id: "social-memory-catalog/gc3-s0", edges: { "player.storage-0": ["RELIABLE"] } };
  }
  world.players["player.idle"] = { ...structuredClone(world.players["player.storage-0"]), entered: false };
  world.trades = {
    "trade.fixture": { trade_id: "trade.fixture", proposer_id: "player.storage-0", counterparty_id: "player.storage-1",
      offered: { energy: 2 }, requested: { influence: 1 }, reserved: { energy: 2 }, status: "OPEN" },
  };
  world.messages = Array.from({ length: 25 }, (_, i) => ({
    message_id: `msg.${i}`, sender_id: "player.storage-0", recipient_id: "player.idle",
    text: i < 5 ? "bounded archive 🪨".repeat(1024) : `retained ${i}`,
    status: "DELIVERED" as const, delivered_cycle: 0,
  }));
  await h.seedWorld(world);
  const send = async (command: string, args = {}, extra = {}, token = tokens[0]) => {
    const response = await h.command(token, command, args, extra);
    return { status: response.status, result: await response.json() as CommandResult };
  };
  return { ...h, tokens, send };
}
