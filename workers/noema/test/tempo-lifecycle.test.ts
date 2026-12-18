import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintAdminSession } from "../src/admin-auth";
import { mintControllerToken } from "../src/auth";
import { harness, WORLD } from "./agent-http-do-fixture";
import type { Event, Frame } from "./tempo-lifecycle-model";

beforeEach(() => vi.stubGlobal("fetch", () => { throw new Error("No external transport"); }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const checkpoints = ["empty", "a", "b", "present"] as const;
const statuses = ["ACTIVE", "PAUSED", "INCIDENT"] as const;
const choices = ["pause", "incident", "resume", "close", "a", "b", "early", "due", "restart"] as const;
const actors = ["a", "b"] as const;

async function scene() {
  const h = harness();
  const operator = crypto.randomUUID();
  const admin = await mintAdminSession({ ...h.env, ADMIN_OPERATOR_TOKEN: operator }, operator);
  if (admin instanceof Response) throw new Error("Operator setup failed");
  const agents = {
    a: await h.agent(),
    b: await mintControllerToken(h.env, { handle: "Peer", controllerType: "agent", playerId: "player.peer" }),
  };
  for (const p of Object.values(agents)) {
    const entry = await (await h.command(p.access_token, "ENTER_WORLD")).json() as { ok: boolean };
    expect(entry.ok).toBe(true);
  }
  const world = () => h.env.WORLD_DO.get(h.env.WORLD_DO.idFromName(WORLD));
  const headers = { "content-type": "application/json", "x-noema-world-id": WORLD };
  const pin = await world().fetch(new Request("https://do/admin-tempo", {
    method: "POST", headers,
    body: JSON.stringify({ action: "pin", mode: "OBSERVED_LIVE", reason: "isolated comparison" }),
  }));
  expect(pin.status).toBe(200);
  const initial = (await h.persistedWorld())!;
  const genesis = (await h.persistedMeta())!.genesis_id;
  const alarm = () => h.alarms.filter(row => row.name === WORLD).at(-1)?.at ?? null;
  const move = async (actor: "a" | "b", index: number) => {
    const request = "move." + actor + "." + index;
    const direction = index === 1 ? "east" : "west";
    const response = await h.command(agents[actor].access_token, "MOVE", { direction }, {
      request_id: request, idempotency_key: request, client_action_sequence: index,
    });
    const body = await response.json() as { ok?: boolean; error?: { code: string } };
    return body.ok ? "ok" : body.error?.code;
  };

  return async (prior: Frame, event: Event, next: Frame, result: string, step: string) => {
    const before = (await h.persistedWorld())!;
    const tempo = before.player_tempo!;
    const deadline = tempo.phase === "PRESENT" ? tempo.presentation_not_before_ms! : tempo.collect_deadline_ms!;
    if (event === "a" || event === "b") {
      // A second intent in an occupied slot is distinct from exact replay.
      const index = prior[event] + (prior.slot === event ? 2 : 1);
      expect(await move(event, index), step).toBe(result);
    } else if (event === "replay-a" || event === "replay-b") {
      expect(await move(event === "replay-a" ? "a" : "b", 1), step).toBe("ok");
    } else if (event === "early" || event === "due" || event === "repeat") {
      if (event === "early") vi.setSystemTime(deadline - 1);
      if (event === "due") vi.setSystemTime(Math.max(deadline, alarm() ?? deadline));
      await h.runAlarm();
    } else if (event === "restart") {
      h.restart();
      h.alarms.push({ name: WORLD, at: null }); // Simulate eviction with a dropped alarm.
      expect((await world().fetch(new Request("https://do/health", { headers }))).status, step).toBe(200);
    } else {
      const denied = event === "denied";
      const response = await h.hit("/v1/admin/lifecycle", {
        action: denied ? "close" : event, reason: "isolated comparison",
      }, denied ? agents.a.access_token : admin.access_token);
      expect(String(response.status), step).toBe(result);
    }
    const w = (await h.persistedWorld())!;
    const meta = (await h.persistedMeta())!;
    const clock = w.player_tempo!;
    expect(w.world_id, step).toBe(WORLD);
    expect(meta.genesis_id, step).toBe(genesis);
    expect(meta.status, step).toBe(next.status);
    expect(w.cycle, step).toBe(initial.cycle + next.cycle);
    expect(clock.phase, step).toBe(next.slot === "present" ? "PRESENT" : "COLLECT");
    if (next.slot === "a" || next.slot === "b") {
      expect(clock.accepted.length, step).toBe(1);
      const pending = clock.accepted[0];
      const number = next[next.slot] + 1;
      const request = "move." + next.slot + "." + number;
      expect(pending.player_id, step).toBe(agents[next.slot].player_id);
      expect(pending.principal.player_id, step).toBe(pending.player_id);
      expect(pending.envelope.request_id, step).toBe(request);
      expect(pending.idempotency_key, step).toBe(request);
      expect(pending.client_action_sequence, step).toBe(number);
      expect(pending.verb, step).toBe("MOVE");
      expect(pending.envelope.arguments?.direction, step).toBe(number === 1 ? "east" : "west");
    } else {
      expect(clock.accepted.length, step).toBe(0);
    }
    if (prior.cycle === next.cycle) {
      expect(w.sequence, step).toBe(before.sequence);
      if (tempo.accepted.length) {
        expect(isDeepStrictEqual(clock.accepted, tempo.accepted), step + " retained identity").toBe(true);
        expect(isDeepStrictEqual(w.seen_idempotency, before.seen_idempotency), step + " retained outcome").toBe(true);
      }
    } else {
      expect(w.sequence, step).toBeGreaterThan(before.sequence);
    }
    for (const actor of actors) {
      const id = agents[actor].player_id;
      expect(w.players[id].room_id, step).toBe(next[actor] % 2 ? "room.b" : "room.a");
      expect(w.players[id].budgets.energy, step).toBe(initial.players[id].budgets.energy - next[actor]);
    }
    const boundary = clock.phase === "PRESENT" ? clock.presentation_not_before_ms! : clock.collect_deadline_ms!;
    if (next.status === "INCIDENT") {
      expect(alarm(), step).toBeNull();
      expect(isDeepStrictEqual(clock, tempo), step + " incident hold").toBe(true);
    } else {
      expect(alarm(), step).toBe(Math.max(Date.now() + 1, boundary));
    }
  };
}

async function compare(events: readonly Event[]) {
  const { start, transition } = await import("./tempo-lifecycle-model");
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
  const drive = await scene();
  let current = start;
  const prefix: string[] = [];
  for (const event of events) {
    prefix.push(event);
    const { next, result } = transition(current, event);
    await drive(current, event, next, result, prefix.join(" → "));
    current = next;
  }
}

describe("RFC-0147 isolated lifecycle model", () => {
  for (const status of statuses) {
    for (const checkpoint of checkpoints) {
      it(`checks all nine events from ${status} / ${checkpoint}`, async () => {
        const prefix: Event[] = checkpoint === "empty" ? [] : checkpoint === "present" ? ["a", "b"] : [checkpoint];
        if (status !== "ACTIVE") prefix.push(status === "PAUSED" ? "pause" : "incident");
        for (const event of choices) await compare([...prefix, event]);
      });
    }
  }

  it.each(actors)("retains %s through two held deadlines and settles only once per admission", async actor => {
    const other = actor === "a" ? "b" : "a";
    const replay = actor === "a" ? "replay-a" : "replay-b";
    await compare([
      actor, replay, "incident", other, "restart", "due", "repeat", "denied", "resume", "close",
      "restart", "due", "repeat", replay, "incident", "due", "restart", "close", "due",
      actor, "pause", other, "early", "restart", "due", "repeat", "resume", "restart", replay,
    ]);
  });
});
