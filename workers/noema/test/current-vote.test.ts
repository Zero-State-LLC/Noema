import { pinPlayerTempo } from "../src/player-tempo";
import { commandReceiptBinding } from "../src/settle";
import { expect, it } from "vitest";
import { normalizeStructuredCommand } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import type { CommandResult } from "../src/types";
import { harness } from "./agent-http-do-fixture";

const guard = "WAIT_IF_CURRENT";
const id = "player.boundary";

async function setup() {
  const h = harness();
  const a = (await h.agent()).access_token;
  const b = (await mintControllerToken(h.env, {
    handle: "Second", controllerType: "agent", playerId: "player.second",
  })).access_token;
  for (const token of [a, b]) {
    expect(await (await h.command(token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
  }
  const world = (await h.persistedWorld())!;
  const actor = world.players[id];
  actor.budgets.energy = 60;
  actor.budgets.storage -= 3;
  actor.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: 3 }];
  await h.seedWorld(world);
  const send = async (token: string, key: string, cycle: number) => {
    const r = await h.command(token, guard, { expected_cycle: cycle }, { request_id: key, idempotency_key: key });
    expect(r.status).toBe(200);
    return r.json() as Promise<CommandResult>;
  };
  return { h, a, b, send, actor, world };
}

it("requires exactly a safe cycle, without coercion or silently dropping a guard", () => {
  for (const args of [{}, { expected_cycle: 0, cycles: 2 }, ...[-1, 0.2, NaN, Infinity,
    Number.MAX_SAFE_INTEGER + 1, null, "0", true].map(expected_cycle => ({ expected_cycle }))]) {
    expect(normalizeStructuredCommand(guard, args)).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
  }
  expect(normalizeStructuredCommand(guard, { expected_cycle: 0 })).toMatchObject({ ok: true });
});

it("spends once, rejects a new duplicate, and replays the closing vote after restart", async () => {
  const { h, a, b, actor, send } = await setup();
  const vote = await send(a, "partial", 0);
  expect(vote).toMatchObject({ ok: true, observation: { cycle: 0 } });
  const partial = (await h.persistedWorld())!.players[id];
  expect(partial.wait_until_cycle).toBe(1);
  expect(partial.budgets.storage).toBe(actor.budgets.storage + 1);
  h.restart();
  expect(await send(a, "partial", 0)).toEqual(vote);
  expect(await send(a, "another", 0)).toMatchObject({ ok: false, error: { code: "STALE_HEAD" } });
  const closing = await send(b, "closing", 0);
  expect(closing).toMatchObject({ ok: true, observation: { cycle: 1 } });
  h.restart();
  expect(await send(b, "closing", 0)).toEqual(closing);
  for (const stale of [0, 2]) {
    expect(await send(a, "late." + stale, stale)).toMatchObject({ ok: false, error: { code: "STALE_HEAD" } });
  }
  const current = (await h.persistedWorld())!;
  expect(current.cycle).toBe(1);
  expect(current.players[id].budgets).toEqual(partial.budgets);
  expect(current.players[id].material_lots).toEqual(partial.material_lots);
  expect(await send(a, "next", 1)).toMatchObject({ ok: true });
});

it("respects a carried wait horizon and preserves legacy behavior", async () => {
  const { h, a, b, send, actor, world } = await setup();
  actor.wait_until_cycle = 3;
  await h.seedWorld(world);
  expect(await send(a, "carried", 0)).toMatchObject({ ok: false, error: { code: "STALE_HEAD" } });
  expect(await (await h.command(b, "WAIT")).json()).toMatchObject({ ok: true, observation: { cycle: 1 } });
});

it("rejects the guarded command before consuming a tempo slot", async () => {
  const { h, a, send, world } = await setup();
  expect(pinPlayerTempo(world, { mode: "OBSERVED_LIVE", now: Date.now(), reason: "vote regression" }).ok).toBe(true);
  await h.seedWorld(world);
  expect(await send(a, "guard.tempo", 0)).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  expect((await h.persistedWorld())!.player_tempo).toEqual(world.player_tempo);
});

it("binds both command and cycle in the canonical receipt intent", async () => {
  const bind = (command: string, args: Record<string, unknown>) =>
    commandReceiptBinding("test.vote", id, { request_id: "same", command, arguments: args });
  const votes = await Promise.all([bind(guard, { expected_cycle: 0 }),
    bind(guard, { expected_cycle: 1 }), bind("WAIT", {})]);
  expect(new Set(votes.map(v => v.intent_digest)).size).toBe(3);
});

it("does not count a delayed envelope after another participant closes the cycle", async () => {
  const { h, a, b, send, actor, world } = await setup();
  actor.last_seen_ms = Date.now() - 31 * 60_000;
  await h.seedWorld(world);
  expect(await send(b, "advance", 0)).toMatchObject({ ok: true, observation: { cycle: 1 } });
  h.restart();
  const before = (await h.persistedWorld())!;
  expect(await send(a, "from.offline", 0)).toMatchObject({ ok: false, error: { code: "STALE_HEAD" } });
  const after = (await h.persistedWorld())!;
  expect(after.cycle).toBe(1);
  expect(after.sequence).toBe(before.sequence);
  expect(after.players[id].wait_until_cycle).toEqual(before.players[id].wait_until_cycle);
  expect(after.players[id].budgets).toEqual(before.players[id].budgets);
  expect(after.players[id].material_lots).toEqual(before.players[id].material_lots);
});

for (const command of [guard, "WAIT"]) {
  for (const [energy, cargo, reserved, spent] of [
    [60, 3, 0, 1], [60, 3, 3, 0], [60, 3, 2, 1], [80, 3, 0, 0],
    [0, 16, 16, 0], [0, 16, 0, 1],
  ]) {
    it(`${command} fuel at energy ${energy}, hold ${cargo}, protected ${reserved}`, async () => {
      const { h, a, world, actor } = await setup();
      actor.budgets.energy = energy;
      actor.budgets.storage = 16 - cargo;
      actor.material_lots = [{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: cargo }];
      if (reserved) world.trades.offer = {
        trade_id: "offer", proposer_id: id, counterparty_id: "player.second", offered: { storage: reserved },
        requested: { compute: 1 }, reserved: { storage: reserved }, status: "OPEN",
      };
      await h.seedWorld(world);
      const result = await h.command(a, command, command === guard ? { expected_cycle: 0 } : {});
      expect(await result.json()).toMatchObject({ ok: true });
      h.restart();
      const after = (await h.persistedWorld())!.players[id];
      expect(after.budgets.storage).toBe(16 - cargo + spent);
      expect(after.material_lots).toEqual([{ material: "SALVAGE_COMPOSITE", grade: "SOUND", amount: cargo - spent }]);
      expect(after.budgets.energy).toBe(energy === 0 ? 2 : energy + 2 * spent);
    });
  }
}
