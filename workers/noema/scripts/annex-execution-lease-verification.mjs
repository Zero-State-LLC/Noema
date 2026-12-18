import assert from 'node:assert/strict';

export async function verifyExecutionLease({
  world, genesis, projectId, annexId, fundingLot, retained, unplanned, owner, original, standby,
  pool, readHead, stageFixtureCheckpoint, tick, command, evict, watch, counts, inspect, post,
}) {
  const duration = 2;
  const taskId = 'task.annex.assemble';
  const escrowId = 'reservation.annex.ferrous';
  const project = head => head.state_json.projects[projectId];
  const task = head => project(head).tasks[taskId];
  const reservation = head => project(head).reservations[escrowId];
  assert.notEqual(owner.player_id, original.player_id);
  assert.notEqual(original.player_id, standby.player_id);
  assert.notEqual(original.controller_id, standby.controller_id);
  await pool.query('INSERT INTO fixture_commission.recovery_scope '
    + '(world_id,standby_actor_id,standby_controller_id,lease_duration_cycles) VALUES ($1,$2,$3,$4)',
    [world, standby.player_id, standby.controller_id, duration]);

  const stage = structuredClone(unplanned.state_json);
  assert.equal(stage.players[owner.player_id].budgets.storage, 16);
  stage.players[owner.player_id].material_lots = [fundingLot];
  stage.players[owner.player_id].budgets.storage -= fundingLot.amount;
  stage.projects = { ...stage.projects, [projectId]: {
    ...retained.project, world_id: world, owner_player_id: owner.player_id, state: 'AUTHORIZED',
    revision: 2, expected_topology_revision: 4, collaborators: {}, tasks: {}, reservations: {},
  } };
  const staged = await stageFixtureCheckpoint(unplanned, stage, owner.player_id, 'lease-authorized-project');
  const capture = async (label, expected = null) => {
    if (expected === null) expected = await readHead();
    const before = await counts();
    const current = await watch();
    if (current.sequence !== expected.sequence) await evict();
    const frame = await watch(label);
    assert.equal(frame.sequence, expected.sequence);
    assert.deepEqual(await readHead(), expected);
    assert.deepEqual(await counts(), before);
  };
  await capture('lease-authorized');
  await evict();

  const write = async (actor, head, operation, key) => {
    const packet = {
      world_id: world, genesis_id: genesis, expected_revision: head.revision, expected_sequence: head.sequence,
      project_id: projectId, project_revision: project(head).revision, topology_revision: 4,
      idempotency_key: key, operation,
    };
    const reply = await post('/v1/fixture/annex-lifecycle', packet, actor.access_token);
    assert.equal(reply.cache, 'private, no-store');
    return { packet, reply };
  };
  const act = async (actor, operation) => {
    const before = await readHead();
    const result = await tick(actor);
    assert.equal(result.status, 'settled', operation + ': ' + (result.reason ?? result.status));
    assert.equal(result.operation, operation);
    const after = await readHead();
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.sequence, before.sequence + 1);
    assert.equal(project(after).revision, project(before).revision + 1);
    return after;
  };
  const nextCycle = async actors => {
    const before = (await readHead()).state_json.cycle;
    for (const [i, actor] of actors.entries()) {
      const result = await command(actor, 'WAIT', 'lease-wait-' + before + '-' + i);
      assert.equal(result.ok, true, result.error?.code);
      const after = await readHead();
      if (after.state_json.cycle === before + 1) {
        const event = result.events.find(row => row.event_type === 'WAIT' && row.payload?.cycle_committed === true);
        assert.ok(event, 'cycle advance must be a real settled WAIT');
        return event;
      }
      assert.equal(after.state_json.cycle, before);
    }
    throw new Error('signed WAITs did not advance the fixture cycle');
  };
  const view = async actor => {
    const result = await inspect(actor);
    assert.equal(result.status, 200);
    assert.equal(result.cache, 'private, no-store');
    assert.equal(result.body.world_id, world);
    assert.equal(result.body.genesis_id, genesis);
    assert.equal(result.body.player_id, actor.player_id);
    assert.equal(result.body.controller_id, actor.controller_id);
    return result.body;
  };

  let head = await act(owner, 'PROJECT_FUND');
  await act(original, 'COLLABORATOR_JOIN');
  await act(standby, 'COLLABORATOR_JOIN');
  await act(owner, 'TASK_ASSIGN');
  await act(original, 'TASK_ACCEPT');
  head = await act(original, 'TASK_PROGRESS');
  const initialCycle = head.state_json.cycle;
  assert.deepEqual(task(head).execution_lease, {
    schema: 'annex-task-execution-lease/1', actor_id: original.player_id,
    controller_id: original.controller_id, assignment_event_id: task(head).assignment_event_id,
    grant_event_id: task(head).execution_lease.grant_event_id,
    granted_cycle: initialCycle, expires_cycle: initialCycle + duration, renewals: 0,
  });
  assert.equal(reservation(head).consumed, 0);
  const working = await view(original);
  assert.equal(working.project.task.lease_status, 'ACTIVE');
  assert.ok(working.capabilities.includes('TASK_COMPLETE'));
  await capture('lease-original-working', head);

  // Elapsed service time and passive WATCH do not advance the authoritative clock or expire work.
  const beforeQuiet = await readHead();
  await capture('lease-no-cycle-no-expiry', beforeQuiet);
  assert.equal((await view(owner)).project.recovery, undefined);
  assert.deepEqual(await readHead(), beforeQuiet);

  await nextCycle([owner, standby, original]);
  head = await readHead();
  assert.equal(head.state_json.cycle, initialCycle + 1);
  const renewalKey = 'fixture-lease-renew-' + original.player_id;
  const renewal = await write(original, head, 'TASK_RENEW', renewalKey);
  assert.equal(renewal.reply.status, 200);
  assert.equal(renewal.reply.body.ok, true, renewal.reply.body.error?.code);
  assert.equal(renewal.reply.body.idempotent, false);
  head = await readHead();
  assert.deepEqual(task(head).execution_lease, {
    schema: 'annex-task-execution-lease/1', actor_id: original.player_id,
    controller_id: original.controller_id, assignment_event_id: task(head).assignment_event_id,
    grant_event_id: renewal.reply.body.outcome.event_id,
    granted_cycle: initialCycle + 1, expires_cycle: initialCycle + 1 + duration, renewals: 1,
  });
  await capture('lease-renewed', head);

  await nextCycle([owner, standby]);
  head = await readHead();
  assert.equal(head.state_json.cycle, initialCycle + 2);
  assert.equal((await view(owner)).project.recovery, undefined);
  const hypothetical = await pool.query(
    "SELECT fixture_commission.annex_task_lease_expiry(world_id, "
      + "state_json #> '{projects,project.test.1,tasks,task.annex.assemble}', $2,$3,sequence,cycle + 1) AS expiry "
      + 'FROM public.noema_world_heads WHERE world_id=$1',
    [world, original.player_id, original.controller_id]);
  assert.deepEqual(hypothetical.rows, [{ expiry: null }]);
  const expiry = await nextCycle([owner, standby]);
  head = await readHead();
  assert.equal(head.state_json.cycle, initialCycle + 3);
  assert.equal(head.state_json.players[original.player_id].entered, true);
  const expiredHead = head;
  const expired = await view(original);
  assert.equal(expired.project.task.lease_status, 'EXPIRED');
  // The original collaborator loses completion without losing unrelated capabilities.
  assert.deepEqual(expired.capabilities, ['COLLABORATOR_JOIN', 'TASK_ACCEPT', 'TASK_PROGRESS']);
  assert.ok((await view(standby)).capabilities.includes('TASK_READY'));
  assert.deepEqual(await readHead(), expiredHead);
  const late = await write(original, expiredHead, 'TASK_COMPLETE', 'late-first-completion');
  assert.equal(late.reply.status, 409);
  assert.deepEqual(await readHead(), expiredHead);
  const lateRenewal = await write(original, expiredHead, 'TASK_RENEW', 'late-first-renewal');
  assert.equal(lateRenewal.reply.status, 409);
  assert.deepEqual(await readHead(), expiredHead);
  const replay = await post('/v1/fixture/annex-lifecycle', renewal.packet, original.access_token);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.idempotent, true);
  assert.deepEqual(replay.body.outcome, renewal.reply.body.outcome);
  assert.deepEqual(await readHead(), expiredHead);
  await capture('lease-expired-original-still-present', expiredHead);

  const available = await view(owner);
  assert.deepEqual(available.project.recovery, {
    status: 'ASSIGNMENT_LEASE_EXPIRED', event_id: expiry.event_id, sequence: expiry.sequence,
  });
  const refusedWithoutReadiness = await write(owner, expiredHead, 'TASK_REASSIGN', 'lease-reassign-without-readiness');
  assert.equal(refusedWithoutReadiness.reply.status, 409);
  const refusedFormerAssigneeReady = await write(original, expiredHead, 'TASK_READY', 'former-assignee-cannot-be-standby');
  assert.equal(refusedFormerAssigneeReady.reply.status, 409);
  assert.deepEqual(await readHead(), expiredHead);
  const readyBefore = await readHead();
  const ready = await tick(standby);
  assert.equal(ready.status, 'settled');
  assert.equal(ready.operation, 'TASK_READY');
  const readyHead = await readHead();
  assert.equal(readyHead.revision, readyBefore.revision + 1);
  await nextCycle([owner, standby, original]);
  const staleReadyHead = await readHead();
  const staleReady = await write(owner, staleReadyHead, 'TASK_REASSIGN', 'lease-reassign-after-stale-readiness');
  assert.equal(staleReady.reply.status, 409);
  assert.deepEqual(await readHead(), staleReadyHead);
  const renewedReadiness = await tick(standby);
  assert.equal(renewedReadiness.status, 'settled');
  assert.equal(renewedReadiness.operation, 'TASK_READY');
  const recovery = await act(owner, 'TASK_REASSIGN');
  assert.equal(task(recovery).assignee_player_id, standby.player_id);
  assert.equal(task(recovery).state, 'ASSIGNED');
  assert.equal(task(recovery).execution_lease, undefined);
  assert.equal(reservation(recovery).consumed, 0);
  await capture('lease-standby-assigned', recovery);
  await evict();
  await act(standby, 'TASK_ACCEPT');
  await act(standby, 'TASK_PROGRESS');
  const completed = await act(standby, 'TASK_COMPLETE');
  assert.deepEqual(reservation(completed), { ...reservation(completed), consumed: 2, remaining: 0, escrow_lots: [] });
  assert.equal(reservation(completed).reserved, 2);
  assert.deepEqual(await readHead(), completed);
  assert.equal((await counts()).commissions, 0);
  await capture('lease-task-completed', completed);
  await act(owner, 'PROJECT_VALIDATE');
  const commissioned = await act(owner, 'PROJECT_COMMISSION');
  assert.equal(project(commissioned).state, 'COMMISSIONED');
  assert.equal(commissioned.state_json.rooms[annexId]?.room_id, annexId);
  await capture('lease-annex-commissioned', commissioned);
  console.log('ORIN_SIGNED_ANNEX_EXECUTION_LEASE_OK', JSON.stringify({
    canonicalCycleExpiry: true, renewedByExactController: true, wallTimeAndNoCycleHaveNoEffect: true,
    lateOriginalFenced: true, exactRenewalReplay: true, standbyReadyAndTookOver: true,
    escrowConsumedOnce: reservation(completed).consumed, annexCommissioned: true,
  }));
}
