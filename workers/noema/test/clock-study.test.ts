import { afterEach, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { mintControllerToken } from "../src/auth";
import { pinPlayerTempo } from "../src/player-tempo";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

// All times below are virtual seconds relative to this UTC epoch. No external dispatch.
const start = Date.UTC(2026, 11, 17);
const generator = "entity.generator.test1";
const cache = "entity.salvage-cache";
const ids = ["player.clock-a", "player.clock-b"];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function prepare(tempo: boolean) {
  const clock = vi.spyOn(Date, "now").mockReturnValue(start);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("External network forbidden");
    }),
  );
  const seed = fixtureWorld();
  seed.world_kind = "ISOLATED_TEST";
  seed.rooms["room.a"].entities = [
    enrichEntity({
      entity_id: generator,
      label: "Generator",
      entity_type: "INFRASTRUCTURE",
      infra_type: "generator",
      condition: 80,
    }),
    enrichEntity({
      entity_id: cache,
      label: "Cache",
      entity_type: "RESOURCE",
      condition: 100,
      stock_resource: "materials",
      stock_amount: 4,
      max_stock: 16,
      regen_rate: 1,
    }),
  ];
  const h = harness(seed);
  const tokens = await Promise.all(
    ids.map(
      async (playerId, i) =>
        (
          await mintControllerToken(h.env, {
            handle: "Clock" + i,
            controllerType: "agent",
            playerId,
            expiresIn: 18000,
          })
        ).access_token,
    ),
  );
  const state = async () => (await h.persistedWorld())!;
  const send = async (i: number, op: string, key: string) => {
    const cmd = op === "RECHARGE" ? "COMMIT" : op;
    const args =
      op === "RECHARGE"
        ? { operation: op, entity_id: generator }
        : op === "HARVEST"
          ? { entity_id: cache, amount: 1 }
          : {};
    const r = await h.command(tokens[i], cmd, args, { request_id: key, idempotency_key: key });
    return (await r.json()) as CommandResult;
  };
  for (const i of [0, 1]) expect((await send(i, "ENTER_WORLD", "enter." + i)).ok).toBe(true);
  const w = await state();
  w.players[ids[0]].budgets.energy = 2;
  w.rooms["room.a"].shout = { text: "Shift", cycle: w.cycle };
  if (tempo)
    expect(
      pinPlayerTempo(w, { mode: "OBSERVED_LIVE", now: start, reason: "Isolated cadence comparison" }).ok,
    ).toBe(true);
  await h.seedWorld(w);
  return { h, send, state, at: (s: number) => clock.mockReturnValue(start + s * 1000) };
}

it("holds quorum through the idle boundary and recovers the same signed vote after restart", async () => {
  const { h, send, state, at } = await prepare(false);
  const initial = await state();
  const recharge = await send(0, "RECHARGE", "initial.charge");
  expect(recharge.ok).toBe(true);
  const charged = await state();
  expect(charged.players[ids[0]].budgets.energy).toBe(6);
  expect(charged.rooms["room.a"].entities[0].condition).toBe(78);
  const votes: number[] = [];
  for (let cycle = 0; cycle < 3; cycle++) {
    const t = 1800 + cycle * 900;
    // The second resident is silent until the inclusive 30-minute presence boundary.
    at(t - 1);
    const failure = await send(0, "RECHARGE", "cooldown." + cycle);
    expect(failure.error?.code).toBe("FORBIDDEN");
    expect((await state()).players[ids[0]].last_recharge_cycle).toBe(0);
    at(t);
    const vote = await send(0, "WAIT", "vote.a." + cycle);
    expect(vote.ok).toBe(true);
    expect((await state()).cycle).toBe(cycle);
    expect(vote.events?.find((e) => e.event_type === "WAIT")?.payload?.cycle_committed).toBe(false);
    const key = "vote.b." + cycle;
    const committed = await send(1, "WAIT", key);
    const receipt = committed.events?.filter((e) => e.event_type === "WAIT");
    expect(receipt).toHaveLength(1);
    expect(receipt?.[0].payload).toMatchObject({ cycle_committed: true, world_cycle: cycle + 1 });
    const before = await state();
    expect(before.cycle).toBe(cycle + 1);
    votes.push(before.sequence);
    if (cycle === 0) {
      // Lose the acknowledgement after the boundary write, recreate the DO, retry the same key.
      h.restart();
      const recovered = await send(1, "WAIT", key);
      expect(recovered.events).toEqual(committed.events);
      expect(recovered.request_id).toBe(key);
      expect((await state()).sequence).toBe(before.sequence);
      expect((await state()).cycle).toBe(before.cycle);
    }
  }
  const last = await send(0, "RECHARGE", "final.charge");
  expect(last.ok).toBe(true);
  const result = await state();
  expect(result.players[ids[0]].last_recharge_cycle).toBe(initial.cycle + 3);
  expect(result.players[ids[0]].budgets.energy).toBe(10);
  expect(result.rooms["room.a"].entities[0].condition).toBe(76);
  expect(new Set(votes).size).toBe(3);
  expect(result.unsettled).toHaveLength(0);
});

for (const policy of [900, 300, "tempo"] as const)
  it(
    "accounts for signed work, late votes and idle recovery under " + policy,
    async () => {
      const tempo = policy === "tempo";
      const { h, send, state, at } = await prepare(tempo);
      const points = [];
      const outcomes = new Set<number>();
      const refusals: Record<string, number> = {};
      const commits: number[] = [];
      const latencies: number[] = [];
      const attempted = new Set<string>();
      let charges = 0,
        harvests = 0,
        votes = 0,
        failures = 0,
        replay = 0;
      let firstExpiry: number | null = null;
      const observed = [0, 0];
      const seen = [0, 0];
      let prev = 0;
      for (let t = 0; t < 7200; t += 300) {
        // B stops after 10 min and returns at minute 35. Everyone is idle at minutes 50–65.
        const idle = t >= 3000 && t < 3900;
        const active = idle ? [] : t >= 900 && t < 2100 ? [0] : [0, 1];
        const round = await state();
        const beforeCycle = round.cycle;
        const beforeSeq = round.sequence;
        const submitted = [];
        at(t);
        for (const i of active) {
          const op = (t / 300 + i) % 2 === 0 ? "RECHARGE" : "HARVEST";
          const key = "work." + t + "." + i;
          const response = await send(i, op, key);
          submitted.push({ i, op, key, response });
        }
        let delay = 0;
        if (tempo && (await state()).player_tempo?.accepted.length) {
          delay = 20;
          at(t + delay);
          await h.runAlarm();
        }
        if (tempo && idle) await h.runAlarm();
        const after = await state();
        if (idle) {
          expect(after.cycle).toBe(beforeCycle);
          expect(after.sequence).toBe(beforeSeq);
        }
        expect(after.player_tempo?.accepted ?? []).toHaveLength(0);
        for (const { i, op, key, response } of submitted) {
          let receipt = response;
          if (t === 0 && i === 1) {
            // Discard the first delivery, evict and replay the original command.
            h.restart();
            receipt = await send(i, op, key);
            expect(receipt.ok).toBe(true);
            expect((await state()).sequence).toBe(after.sequence);
            expect((await state()).cycle).toBe(after.cycle);
            expect((await state()).rooms["room.a"].entities).toEqual(after.rooms["room.a"].entities);
            replay++;
          } else if (tempo && response.ok && !response.events?.length) {
            receipt = await send(i, op, key);
            expect((await state()).sequence).toBe(after.sequence);
            expect((await state()).cycle).toBe(after.cycle);
          }
          expect((receipt.events || []).filter((e) => e.event_type === "WAIT")).toHaveLength(0);
          if (receipt.ok) {
            const matches = receipt.events?.filter((e) =>
              op === "HARVEST"
                ? e.event_type === "RESOURCE_TRANSFER" && e.payload?.from_id === cache
                : e.event_type === "ENTITY_UPDATE" &&
                  e.payload?.operation === "RECHARGE" &&
                  e.payload.actor_id === ids[i],
            );
            expect(
              matches,
              JSON.stringify({
                policy,
                t,
                i,
                op,
                events: receipt.events?.map((e) => [e.event_type, e.payload?.operation, e.payload?.from_id]),
              }),
            ).toHaveLength(1);
            const seq = matches![0].sequence;
            expect(seq).toBeGreaterThan(beforeSeq);
            expect(seq).toBeLessThanOrEqual(after.sequence);
            expect(outcomes.has(seq)).toBe(false);
            outcomes.add(seq);
            if (op === "RECHARGE") charges++;
            else harvests++;
            latencies.push(delay);
          } else {
            expect(receipt.error?.code).toBeTruthy();
            const reason = receipt.error!.code;
            refusals[reason] = (refusals[reason] ?? 0) + 1;
            failures++;
          }
        }
        if (!tempo) {
          const voters = active.filter((i) => {
            if (observed[i] !== beforeCycle) {
              observed[i] = beforeCycle;
              seen[i] = t;
            }
            return t - seen[i] >= Number(policy) && !attempted.has(i + "." + beforeCycle);
          });
          for (const i of voters) {
            const key = i + "." + beforeCycle;
            expect(attempted.has(key)).toBe(false);
            attempted.add(key);
            const vote = await send(i, "WAIT", "wait." + key);
            expect(vote.ok).toBe(true);
            expect(vote.events?.filter((e) => e.event_type === "WAIT")).toHaveLength(1);
            votes++;
          }
        }
        const end = await state();
        expect([0, 1]).toContain(end.cycle - beforeCycle);
        expect(end.sequence).toBeGreaterThanOrEqual(beforeSeq);
        if (end.cycle !== beforeCycle) {
          commits.push(t + delay - prev);
          prev = t + delay;
          for (const i of active) {
            seen[i] = t;
            observed[i] = end.cycle;
          }
        }
        if (!end.rooms["room.a"].shout && firstExpiry == null) firstExpiry = t + delay;
        const [g, c] = end.rooms["room.a"].entities;
        points.push([
          t,
          end.cycle,
          end.sequence,
          g.condition,
          c.stock_amount,
          charges,
          harvests,
          votes,
          failures,
          delay,
        ]);
      }
      expect(charges + harvests + failures).toBe(38);
      expect(replay).toBe(1);
      expect((await state()).unsettled).toHaveLength(0);
      expect(outcomes.size).toBe(charges + harvests);
      expect(firstExpiry).toBe(commits[0]);
      expect(commits.length).toBe((await state()).cycle);
      expect(votes).toBe(tempo ? 0 : 2 * commits.length);
      if (process.env.NOEMA_CLOCK_REPORT === "1") {
        console.log(
          "study " +
            JSON.stringify({
              policy,
              commits,
              latencies,
              charges,
              harvests,
              votes,
              failures,
              refusals,
              replay,
              firstExpiry,
              points,
              outcomeSequences: [...outcomes],
            }),
        );
      }
    },
    30000,
  );
