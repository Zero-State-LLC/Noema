import { expect, it } from "vitest";

const actors = ["player.receipt-0", "player.receipt-1"];
const verifier = new URL("../scripts/delayed-receipt.mjs", import.meta.url).href;

function snapshot(step: number) {
  const players = Object.fromEntries(actors.map((id, i) => [id, {
    room_id: i < step ? "room.hall" : "room.anchor",
    budgets: { energy: i < step ? 8 : 9 },
  }]));
  const moves = actors.slice(0, step).map((id, i) => ({
    actor_id: id, player_id: id, event_type: "MOVE", sequence: 11 + i,
    event_id: "move." + i, settlement_id: "settlement." + i,
    payload: { from: "room.anchor", to: "room.hall", direction: "east", cost_paid: { energy: 1 } },
    outcome: { ok: true, observation: { sequence: 11 + i, location: { room_id: "room.hall" } } },
  }));
  return {
    sequence: 10 + step, revision: 9 + step, events: 10 + step, receipts: 8 + step,
    ledger_head_event_id: moves.at(-1)?.event_id ?? "enter", state_digest: "state." + step,
    ledger_head_digest: "ledger." + step, players, moves,
  };
}

function trace() {
  const first = snapshot(1);
  const newer = snapshot(2);
  return {
    actors, dropped: 1, retryWrites: 0, before: snapshot(0), first, newer,
    nextResult: structuredClone(newer.moves[1].outcome),
    replay: structuredClone(first.moves[0].outcome),
    afterReplay: snapshot(2), cacheRevision: newer.revision,
    changed: { ok: false, error: { code: "IDEMPOTENCY_CONFLICT" } },
    afterConflict: snapshot(2),
  };
}

it("accepts an older exact outcome while retaining the newer head", async () => {
  const { verifyDelayedReceipt } = await import(/* @vite-ignore */ verifier);
  expect(verifyDelayedReceipt(trace())).toMatchObject({ dropped: 1, appends: 2, retryWrites: 0 });
});

type Change = (t: ReturnType<typeof trace>) => void;
const mutations: [string, Change][] = [
  ["missing dropped response", t => { t.dropped = 0; }],
  ["no intervening revision", t => { t.newer.revision--; }],
  ["duplicate event", t => { t.first.events++; }],
  ["missing receipt", t => { t.newer.receipts--; }],
  ["skipped sequence", t => { t.first.sequence++; }],
  ["event attributed to another Player", t => { t.first.moves[0].player_id = actors[1]; }],
  ["same settlement for both actors", t => { t.newer.moves[1].settlement_id = "settlement.0"; }],
  ["same actor behind both receipts", t => { t.newer.moves[1].actor_id = actors[0]; }],
  ["first receipt overwritten", t => { t.newer.moves[0].outcome.ok = false; }],
  ["missing spend", t => { t.first.players[actors[0]].budgets.energy++; }],
  ["second spend for original actor", t => { t.newer.players[actors[0]].budgets.energy--; }],
  ["effect without movement", t => { t.newer.players[actors[1]].room_id = "room.anchor"; }],
  ["wrong intervening result", t => { t.nextResult = t.replay; }],
  ["other actor's outcome on retry", t => { t.replay = t.nextResult; }],
  ["head digest rolled back", t => { t.afterReplay.state_digest = t.first.state_digest; }],
  ["ledger digest replaced", t => { t.afterReplay.ledger_head_digest = "other"; }],
  ["stale local revision", t => { t.cacheRevision--; }],
  ["new commit attempt on retry", t => { t.retryWrites++; }],
  ["changed intent accepted", t => { t.changed.ok = true; }],
  ["unrelated refusal", t => { t.changed.error.code = "MOVE_REJECTED"; }],
  ["changed intent wrote an event", t => { t.afterConflict.events++; }],
];
it.each(mutations)("rejects %s", async (_name, mutate) => {
  const { verifyDelayedReceipt } = await import(/* @vite-ignore */ verifier);
  const input = trace();
  mutate(input);
  expect(() => verifyDelayedReceipt(input)).toThrow();
});
