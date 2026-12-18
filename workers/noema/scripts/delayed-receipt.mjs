import assert from 'node:assert/strict';
import { isDeepStrictEqual as equal } from 'node:util';

// The fixture starts both Players at the anchor without cargo. Use the actual
// event charge and committed balances, independently of the HTTP response.
function checkAppend(before, after, actor, peer) {
  for (const key of ['events', 'receipts', 'sequence', 'revision']) {
    assert.equal(after[key], before[key] + 1, 'expected one increment in ' + key);
  }
  assert.equal(after.moves.length, before.moves.length + 1);
  assert.ok(equal(after.moves.slice(0, -1), before.moves), 'an earlier settlement changed');
  const row = after.moves.at(-1);
  assert.equal(row.actor_id, actor);
  assert.equal(row.player_id, actor);
  assert.equal(row.event_type, 'MOVE');
  assert.equal(row.sequence, after.sequence);
  assert.equal(row.event_id, after.ledger_head_event_id);
  assert.equal(row.payload.direction, 'east');
  assert.equal(row.payload.from, before.players[actor].room_id);
  assert.equal(row.payload.to, after.players[actor].room_id);
  assert.notEqual(row.payload.from, row.payload.to);
  const spent = before.players[actor].budgets.energy - after.players[actor].budgets.energy;
  assert.ok(spent > 0 && spent === row.payload.cost_paid.energy, 'expected one MOVE charge');
  assert.equal(after.players[peer].budgets.energy, before.players[peer].budgets.energy);
  assert.equal(after.players[peer].room_id, before.players[peer].room_id);
  assert.equal(row.outcome.ok, true);
  assert.equal(row.outcome.observation.sequence, after.sequence);
  assert.equal(row.outcome.observation.location.room_id, row.payload.to);
  return spent;
}

/** Check the SQL history independently of the potentially lost first reply. */
export function verifyDelayedReceipt(trace) {
  const { actors: [a, b], before, first, newer, dropped, retryWrites } = trace;
  assert.notEqual(a, b);
  assert.equal(dropped, 1);
  assert.equal(before.moves.length, 0);
  const originalSpend = checkAppend(before, first, a, b);
  const peerSpend = checkAppend(first, newer, b, a);
  const [original, peer] = newer.moves;
  assert.notEqual(original.settlement_id, peer.settlement_id);
  assert.ok(equal(trace.nextResult, peer.outcome), 'peer response differs from its receipt');
  assert.ok(equal(trace.replay, original.outcome), 'retry did not return the original SQL outcome');
  assert.ok(equal(trace.afterReplay, newer), 'retry altered the newer SQL head or effects');
  assert.equal(trace.cacheRevision, newer.revision, 'cold object retained an obsolete revision');
  assert.equal(trace.changed.ok, false);
  assert.equal(trace.changed.error?.code, 'IDEMPOTENCY_CONFLICT');
  assert.ok(equal(trace.afterConflict, newer), 'changed intent altered the SQL head or effects');
  assert.equal(retryWrites, 0);
  return { dropped, appends: newer.events - before.events, originalSpend, peerSpend, retryWrites,
    receiptSequence: original.sequence, retainedSequence: newer.sequence, revision: newer.revision,
    cacheRevision: trace.cacheRevision, conflict: trace.changed.error.code };
}
