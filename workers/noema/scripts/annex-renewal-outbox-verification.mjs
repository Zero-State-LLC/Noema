import assert from 'node:assert/strict';

export async function verifyRenewalOutbox({
  world, projectId, annexId, fundingLot, retained, unplanned, owner, original, standby,
  pool, readHead, stageFixtureCheckpoint, tick, command, evict, watch, counts, renewalProbe,
}) {
  const project = head => head.state_json.projects[projectId];
  const task = head => project(head).tasks['task.annex.assemble'];
  const escrow = head => project(head).reservations['reservation.annex.ferrous'];
  await pool.query('INSERT INTO fixture_commission.recovery_scope '
    + '(world_id,standby_actor_id,standby_controller_id,lease_duration_cycles) VALUES ($1,$2,$3,$4)',
    [world, standby.player_id, standby.controller_id, 2]);

  const stage = structuredClone(unplanned.state_json);
  assert.equal(stage.players[owner.player_id].budgets.storage, 16);
  stage.players[owner.player_id].material_lots = [fundingLot];
  stage.players[owner.player_id].budgets.storage -= fundingLot.amount;
  stage.projects = { ...stage.projects, [projectId]: {
    ...retained.project, world_id: world, owner_player_id: owner.player_id, state: 'AUTHORIZED',
    revision: 2, expected_topology_revision: 4, collaborators: {}, tasks: {}, reservations: {},
  } };
  const staged = await stageFixtureCheckpoint(unplanned, stage, owner.player_id, 'renewal-outbox-authorized');
  assert.equal((await watch()).sequence, staged.sequence);
  await evict();

  const act = async (actor, operation) => {
    const prior = await readHead();
    const result = await tick(actor);
    assert.equal(result.status, 'settled', operation + ': ' + (result.reason ?? result.status));
    assert.equal(result.operation, operation);
    const after = await readHead();
    assert.equal(after.revision, prior.revision + 1);
    assert.equal(after.sequence, prior.sequence + 1);
    return after;
  };
  const nextCycle = async (actors, label) => {
    const before = (await readHead()).state_json.cycle;
    for (const [index, actor] of actors.entries()) {
      const result = await command(actor, 'WAIT', label + '-' + index);
      assert.equal(result.ok, true, result.error?.code);
      const after = await readHead();
      if (after.state_json.cycle === before + 1) {
        const marker = result.events.find(row => row.event_type === 'WAIT' && row.payload?.cycle_committed === true);
        assert.ok(marker, 'expiry clock must be backed by the signed WAIT');
        return { settled: after, event: marker };
      }
      assert.equal(after.state_json.cycle, before);
    }
    assert.fail('signed WAITs did not advance the current World cycle');
  };

  const funded = await act(owner, 'PROJECT_FUND');
  const initialEscrow = escrow(funded);
  await act(original, 'COLLABORATOR_JOIN');
  await act(owner, 'TASK_ASSIGN');
  await act(original, 'TASK_ACCEPT');
  const progress = await act(original, 'TASK_PROGRESS');
  const cycle = progress.state_json.cycle;
  const firstLease = task(progress).execution_lease;
  assert.equal(firstLease.expires_cycle, cycle + 2);
  assert.equal(firstLease.renewals, 0);
  await nextCycle([owner, standby, original], 'renewal-initial-cycle');
  const due = await readHead();
  const dueCounts = await counts();
  assert.equal(due.state_json.cycle, cycle + 1);

  renewalProbe.fault = 'before_writer';
  const unsent = await tick(original);
  assert.equal(unsent.status, 'unresolved');
  assert.equal(unsent.operation, 'TASK_RENEW');
  assert.deepEqual(renewalProbe.calls, [{
    kind: 'submit', key: unsent.idempotency_key, expectedRevision: due.revision,
    expectedSequence: due.sequence, result: 'unsent',
  }]);
  assert.deepEqual(await readHead(), due);
  const missing = await tick(original);
  assert.deepEqual(missing, unsent);
  assert.equal(renewalProbe.calls.at(-1).kind, 'lookup');
  assert.equal(renewalProbe.calls.at(-1).result, 'unresolved');
  assert.equal(renewalProbe.calls.length, 2);
  assert.deepEqual(await counts(), dueCounts);

  // LOOK and a non-quorum WAIT are useful negative controls for Writer-head authority.
  for (const [index, actor] of [owner, original, standby].entries()) {
    const looked = await command(actor, 'LOOK', 'renewal-live-look-' + index);
    assert.equal(looked.ok, true, looked.error?.code);
    assert.ok(looked.events.some(event => event.event_type === 'LOOK'));
  }
  assert.deepEqual(await readHead(), due);
  const nonQuorum = await command(standby, 'WAIT', 'renewal-live-wait-without-quorum');
  assert.equal(nonQuorum.ok, true, nonQuorum.error?.code);
  assert.ok(nonQuorum.events.some(event => event.event_type === 'WAIT' && event.payload?.cycle_committed === false));
  assert.deepEqual(await readHead(), due);
  assert.deepEqual(await counts(), dueCounts);
  const moved = await command(standby, 'MOVE', 'renewal-unrelated-live-move', { direction: 'north' });
  assert.equal(moved.ok, true, moved.error?.code);
  assert.equal(moved.observation?.location?.room_id, fundingLot.origin_room_id);
  const newer = await readHead();
  assert.equal(newer.revision, due.revision + 1);
  assert.equal(newer.sequence, due.sequence + 1);
  assert.equal(newer.state_json.cycle, due.state_json.cycle);
  assert.deepEqual(task(newer).execution_lease, firstLease);
  const movedCounts = await counts();
  assert.deepEqual(movedCounts, { ...dueCounts, events: dueCounts.events + 1, receipts: dueCounts.receipts + 1 });
  const released = await tick(original);
  assert.deepEqual(released, { status: 'superseded', reason: 'stale_writer_head', operation: 'TASK_RENEW',
    idempotency_key: unsent.idempotency_key, revision: newer.revision, sequence: newer.sequence });
  assert.equal(renewalProbe.calls.at(-1).kind, 'lookup');
  assert.equal(renewalProbe.calls.at(-1).result, 'not_applied');
  assert.equal(renewalProbe.calls.length, 3);
  assert.deepEqual(await readHead(), newer);
  assert.deepEqual(await counts(), movedCounts);

  renewalProbe.fault = 'after_commit';
  const ambiguous = await tick(original);
  assert.equal(ambiguous.status, 'unresolved');
  assert.equal(ambiguous.operation, 'TASK_RENEW');
  assert.notEqual(ambiguous.idempotency_key, unsent.idempotency_key);
  assert.equal(renewalProbe.calls.length, 4);
  assert.equal(renewalProbe.calls.at(-1).result, 'ack_lost');
  const renewed = await readHead();
  assert.equal(renewed.revision, newer.revision + 1);
  assert.equal(renewed.sequence, newer.sequence + 1);
  assert.equal(task(renewed).execution_lease.renewals, 1);
  assert.equal(task(renewed).execution_lease.expires_cycle, cycle + 3);
  assert.deepEqual(escrow(renewed), initialEscrow);
  assert.deepEqual(await counts(), { ...movedCounts, events: movedCounts.events + 1, receipts: movedCounts.receipts + 1 });
  const { settled: later } = await nextCycle([owner, standby, original], 'renewal-post-commit-cycle');
  assert.ok(later.revision > renewed.revision);
  assert.equal(later.state_json.cycle, cycle + 2);
  const laterCounts = await counts();
  assert.equal((await watch()).sequence, later.sequence);

  const resolved = await tick(original);
  assert.deepEqual(resolved, { status: 'settled', operation: 'TASK_RENEW', idempotent: true,
    idempotency_key: ambiguous.idempotency_key, revision: renewed.revision, sequence: renewed.sequence });
  assert.deepEqual(await readHead(), later);
  assert.deepEqual(await counts(), laterCounts);
  assert.equal((await watch()).sequence, later.sequence);
  assert.deepEqual(renewalProbe.calls.map(({ kind, result }) => [kind, result]), [
    ['submit', 'unsent'], ['lookup', 'unresolved'], ['lookup', 'not_applied'],
    ['submit', 'ack_lost'], ['lookup', 'replayed'],
  ]);
  const receipts = (await pool.query(
    'SELECT idempotency_key,outcome FROM public.noema_command_settlements '
    + 'WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=ANY($3)',
    [world, original.player_id, [unsent.idempotency_key, ambiguous.idempotency_key]],
  )).rows;
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].idempotency_key, ambiguous.idempotency_key);
  assert.equal(receipts[0].outcome.operation, 'TASK_RENEW');
  assert.equal(receipts[0].outcome.event_id, task(renewed).execution_lease.grant_event_id);

  const completed = await act(original, 'TASK_COMPLETE');
  assert.deepEqual(escrow(completed), { ...initialEscrow, consumed: 2, remaining: 0, escrow_lots: [] });
  await act(owner, 'PROJECT_VALIDATE');
  const commissioned = await act(owner, 'PROJECT_COMMISSION');
  assert.equal(project(commissioned).state, 'COMMISSIONED');
  assert.equal(commissioned.state_json.rooms[annexId].room_id, annexId);
  assert.equal((await counts()).commissions, 1);
  console.log('ORIN_SIGNED_ANNEX_RENEWAL_OUTBOX_RECOVERY_OK', JSON.stringify({
    liveLookAndNonQuorumWaitDidNotCloseIntent: true, sameCycleMoveFencedUnsentIntent: true,
    laterQuorumWait: true, pendingReadOnlyProbes: 3, firstEffectReceipts: receipts.length,
    lostCommitAckRecoveredAfterNewerHead: true, escrowConsumedOnce: escrow(completed).consumed,
  }));
}
