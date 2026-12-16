import assert from 'node:assert/strict';

export async function verifyCollaboratorRecovery({
  world, genesis, projectId, annexId, outward, fundingLot, retained, unplanned, owner,
  original, standby, alternate, pool, readHead, stageFixtureCheckpoint,
  tick, command, evict, watch, counts, inspect, post, probeInstance, openWatchStream,
}) {
  assert.equal(alternate.player_id, original.player_id);
  assert.notEqual(alternate.controller_id, original.controller_id);
  assert.equal(new Set([owner.player_id, original.player_id, standby.player_id]).size, 3);
  assert.equal(new Set([owner.controller_id, original.controller_id, standby.controller_id]).size, 3);
  await pool.query('INSERT INTO fixture_commission.recovery_scope VALUES ($1,$2,$3)',
    [world, standby.player_id, standby.controller_id]);
  const taskId = 'task.annex.assemble';
  const escrowId = 'reservation.annex.ferrous';
  const project = head => head.state_json.projects[projectId];
  const task = head => project(head).tasks[taskId];
  const reservation = head => project(head).reservations[escrowId];
  const privateEvidence = new Set([taskId, escrowId,
    ...[owner, original, standby, alternate].flatMap(actor => [actor.player_id, actor.controller_id])]);
  const capture = async (label, head, annexVisible, originalRoom) => {
    const before = await counts();
    const frame = await watch(label);
    assert.equal(frame.world_id, world);
    assert.equal(frame.projection, 'public');
    assert.equal(frame.sequence, head.sequence);
    assert.equal(frame.rooms.some(room => room.room_id === annexId), annexVisible);
    if (originalRoom !== undefined) {
      const visibleOriginal = frame.agents.filter(agent => agent.label === 'annex-visitor');
      assert.deepEqual(visibleOriginal.map(agent => agent.room_id), originalRoom ? [originalRoom] : []);
    }
    const body = JSON.stringify(frame);
    assert.ok(!/"(?:execution_lease|assignments?|assignee_player_id|controlling_session_id|controller_id|player_id|source_lots|escrow_lots|material_lots|prompt|private_prompt)"\s*:/.test(body),
      'private field in recovery WATCH capture');
    for (const value of privateEvidence) {
      assert.ok(!body.includes(value), 'private authority or receipt ID in recovery WATCH capture');
    }
    assert.deepEqual(await readHead(), head);
    assert.deepEqual(await counts(), before);
    return frame;
  };
  const stage = structuredClone(unplanned.state_json);
  assert.equal(stage.players[owner.player_id].budgets.storage, 16);
  stage.players[owner.player_id].material_lots = [fundingLot];
  stage.players[owner.player_id].budgets.storage -= fundingLot.amount;
  stage.projects = { ...stage.projects, [projectId]: {
    ...retained.project, world_id: world, owner_player_id: owner.player_id, state: 'AUTHORIZED',
    revision: 2, expected_topology_revision: 4, collaborators: {}, tasks: {}, reservations: {},
  } };
  const staged = await stageFixtureCheckpoint(unplanned, stage, owner.player_id, 'recovery-authorized-project');
  assert.equal((await watch()).sequence, staged.sequence);
  await evict();

  const write = async (actor, packet) => {
    const route = Object.hasOwn(packet, 'operation') ? '/v1/fixture/annex-lifecycle' : '/v1/fixture/annex-commission';
    const reply = await post(route, packet, actor.access_token);
    assert.equal(reply.cache, 'private, no-store');
    return reply;
  };
  const packet = (head, operation, key) => ({
    world_id: world, genesis_id: genesis, expected_revision: head.revision, expected_sequence: head.sequence,
    project_id: projectId, project_revision: project(head).revision, topology_revision: 4,
    idempotency_key: key, ...(operation === 'PROJECT_COMMISSION' ? {} : { operation }),
  });
  const acts = [];
  const act = async (actor, operation) => {
    const before = await readHead();
    const result = await tick(actor);
    assert.equal(result.status, 'settled', operation + ': ' + (result.reason ?? result.status));
    assert.equal(result.operation, operation);
    assert.equal(result.idempotent, false);
    const after = await readHead();
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.sequence, before.sequence + 1);
    assert.equal(project(after).revision, project(before).revision + 1);
    assert.match(result.idempotency_key, /^orin\.annex\.[a-f0-9]{40}$/);
    const stored = (await pool.query(
      'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, actor.player_id, result.idempotency_key],
    )).rows;
    assert.equal(stored.length, 1);
    assert.ok(stored[0].outcome.event_id);
    privateEvidence.add(stored[0].outcome.event_id);
    acts.push(operation);
    return { after, outcome: stored[0].outcome, packet: packet(before, operation, result.idempotency_key) };
  };
  const view = async actor => {
    const result = await inspect(actor);
    assert.equal(result.cache, 'private, no-store');
    assert.equal(result.status, 200);
    for (const [field, value] of Object.entries({
      world_id: world, genesis_id: genesis, player_id: actor.player_id, controller_id: actor.controller_id,
    })) assert.equal(result.body[field], value);
    return result.body;
  };
  const refuse = async (actor, body) => {
    const rejected = await write(actor, body);
    assert.equal(rejected.status, 409);
    assert.equal(rejected.body.error?.code, 'FIXTURE_ANNEX_WRITER_REFUSED');
  };
  const changePresence = async (actor, verb, key) => {
    const result = await command(actor, verb, key);
    assert.equal(result.ok, true, result.error?.code);
    assert.equal(result.settled, true);
    assert.equal(result.observation?.in_world, verb === 'ENTER_WORLD');
    const kind = verb === 'ENTER_WORLD' ? 'AGENT_ENTERED_WORLD' : 'AGENT_LEFT_WORLD';
    const event = result.events.find(row => row.event_type === kind);
    assert.ok(event);
    const { rows } = await pool.query(
      'SELECT e.player_id,e.controller_id,e.event_id,e.sequence,r.outcome FROM public.noema_settled_events e'
      + ' JOIN public.noema_command_settlements r USING (settlement_id)'
      + ' WHERE e.world_id=$1 AND r.actor_id=$2 AND r.idempotency_key=$3 AND e.event_id=$4',
      [world, actor.player_id, key, event.event_id],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].player_id, actor.player_id);
    assert.equal(rows[0].controller_id, actor.controller_id);
    assert.equal(rows[0].outcome.ok, true);
    assert.equal(rows[0].outcome.observation.in_world, result.observation.in_world);
    assert.deepEqual(rows[0].outcome.events, result.events);
    return event;
  };

  const fund = await act(owner, 'PROJECT_FUND');
  const escrow = reservation(fund.after);
  assert.equal(fund.after.state_json.players[owner.player_id].budgets.storage, 16);
  assert.deepEqual(fund.after.state_json.players[owner.player_id].material_lots, []);
  assert.deepEqual(escrow.source_lots, [fundingLot]);
  assert.deepEqual(escrow.escrow_lots, [fundingLot]);
  assert.equal(escrow.reserved, 2);
  assert.equal(escrow.consumed, 0);
  await act(original, 'COLLABORATOR_JOIN');
  await act(standby, 'COLLABORATOR_JOIN');
  const assignment = await act(owner, 'TASK_ASSIGN');
  await act(original, 'TASK_ACCEPT');
  const progress = await act(original, 'TASK_PROGRESS');
  assert.equal(task(progress.after).assignee_player_id, original.player_id);
  assert.equal(task(progress.after).state, 'IN_PROGRESS');

  const stillPresent = await view(owner);
  assert.equal(stillPresent.project.recovery, undefined);
  assert.ok(!stillPresent.capabilities.includes('TASK_REASSIGN'));
  assert.deepEqual(await tick(owner), { status: 'waiting', reason: 'waiting_for_authorized_work' });
  await refuse(owner, packet(progress.after, 'TASK_REASSIGN', 'active-assignee-control'));
  assert.deepEqual(await readHead(), progress.after);

  // The fixture task write is private. An ordinary signed LOOK witnesses public presence.
  const survey = await command(original, 'LOOK', 'before-departure-site-look');
  assert.equal(survey.ok, true, survey.error?.code);
  assert.equal(survey.settled, true);
  assert.equal(survey.observation?.in_world, true);
  const surveyed = await readHead();
  assert.deepEqual(task(surveyed), task(progress.after));
  await capture('original-present', surveyed, false, survey.observation.location.room_id);

  await changePresence(alternate, 'LEAVE_WORLD', 'departure-from-alternate-controller');
  const falseWitness = await readHead();
  assert.equal(falseWitness.state_json.players[original.player_id].entered, false);
  assert.equal((await view(owner)).project.recovery, undefined);
  await refuse(owner, packet(falseWitness, 'TASK_REASSIGN', 'alternate-departure-control'));
  assert.deepEqual(await readHead(), falseWitness);
  await changePresence(original, 'ENTER_WORLD', 'reenter-after-alternate');

  const firstDeparture = await changePresence(original, 'LEAVE_WORLD', 'first-original-departure');
  const firstHead = await readHead();
  const firstObservation = await view(owner);
  assert.deepEqual(firstObservation.project.recovery, {
    status: 'COLLABORATOR_DEPARTED', event_id: firstDeparture.event_id, sequence: firstDeparture.sequence,
  });
  assert.ok(!JSON.stringify(firstObservation).includes(standby.controller_id));
  assert.equal((await inspect(original)).status, 404);
  assert.equal((await inspect(alternate)).status, 404);
  await refuse(standby, packet(firstHead, 'TASK_REASSIGN', 'standby-cannot-self-appoint'));
  assert.deepEqual(await readHead(), firstHead);
  const stale = packet(firstHead, 'TASK_REASSIGN', 'reentry-stale-observation-control');
  await changePresence(original, 'ENTER_WORLD', 'reenter-before-owner-can-reassign');
  const returned = await readHead();
  await refuse(owner, stale);
  assert.equal((await view(owner)).project.recovery, undefined);
  assert.deepEqual(await readHead(), returned);
  assert.deepEqual(await tick(owner), { status: 'waiting', reason: 'waiting_for_authorized_work' });

  const departure = await changePresence(original, 'LEAVE_WORLD', 'fresh-original-departure');
  await capture('original-departed', await readHead(), false, null);
  const observed = await view(owner);
  assert.equal(observed.project.recovery.event_id, departure.event_id);
  assert.ok(observed.capabilities.includes('TASK_REASSIGN'));
  const warmReassignInstance = await probeInstance();
  const recovery = await act(owner, 'TASK_REASSIGN');
  assert.equal(project(recovery.after).state, 'IN_PROGRESS');
  assert.equal(task(recovery.after).state, 'ASSIGNED');
  assert.equal(task(recovery.after).assignee_player_id, standby.player_id);
  assert.deepEqual(Object.keys(project(recovery.after).tasks), [taskId]);
  assert.deepEqual(reservation(recovery.after), escrow);
  assert.equal(recovery.outcome.recovery.event_id, departure.event_id);
  assert.equal(recovery.outcome.recovery.progress_event_id, progress.outcome.event_id);
  assert.equal(recovery.outcome.recovery.original_assignment_event_id, assignment.outcome.event_id);
  await capture(null, recovery.after, false, null);
  assert.equal(await probeInstance(), warmReassignInstance);
  await evict();
  await capture('standby-assigned-cold', recovery.after, false, null);
  await changePresence(original, 'ENTER_WORLD', 'former-assignee-returns');
  const noReclaim = await readHead();
  await refuse(original, packet(noReclaim, 'TASK_ACCEPT', 'former-assignee-cannot-reclaim'));
  await refuse(owner, packet(noReclaim, 'TASK_REASSIGN', 'second-reassignment-refused'));
  assert.deepEqual(await readHead(), noReclaim);

  const assigned = await view(standby);
  assert.deepEqual(assigned.project.task, {
    task_id: taskId, state: 'ASSIGNED', assigned_to_self: true, recovered_assignment: true,
  });
  await act(standby, 'TASK_ACCEPT');
  await act(standby, 'TASK_PROGRESS');
  const completed = await act(standby, 'TASK_COMPLETE');
  assert.deepEqual(reservation(completed.after), { ...escrow, consumed: 2, remaining: 0, escrow_lots: [] });
  await refuse(standby, packet(completed.after, 'TASK_COMPLETE', 'extra-material-consumption-refused'));
  assert.deepEqual(await readHead(), completed.after);
  await capture(null, completed.after, false);
  const warmValidationInstance = await probeInstance();
  const validation = await act(owner, 'PROJECT_VALIDATE');
  const validated = validation.after;
  await capture(null, validated, false);
  assert.equal(await probeInstance(), warmValidationInstance);
  await evict();
  await capture('annex-validated-cold', validated, false);
  const warmCommissionInstance = await probeInstance();
  const initialCounts = await counts();
  const stream = await openWatchStream();
  let finished;
  try {
    const initialFrame = await stream.next();
    assert.equal(initialFrame.sequence, validated.sequence);
    assert.deepEqual(initialFrame, await capture(null, validated, false));
    assert.deepEqual(await readHead(), validated);
    assert.deepEqual(await counts(), initialCounts);

    const commissioned = await act(owner, 'PROJECT_COMMISSION');
    finished = commissioned.after;
    const pushed = await stream.next();
    assert.equal(pushed.sequence, finished.sequence);
    assert.ok(pushed.rooms.some(room => room.room_id === annexId));
    assert.deepEqual(pushed, await capture(null, finished, true));

    const afterPush = await counts();
    const replay = await write(owner, commissioned.packet);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotent, true);
    assert.deepEqual(replay.body.outcome, commissioned.outcome);
    await stream.assertQuiet();
    assert.deepEqual(await readHead(), finished);
    assert.deepEqual(await counts(), afterPush);
    console.log('NOEMA_RECOVERY_WATCH_STREAM_OK', JSON.stringify({
      initialSequence: validated.sequence, pushedSequence: finished.sequence,
      publicGetMatched: true, passiveSocket: true, exactReplayQuiet: true,
    }));
  } finally {
    stream.close();
  }
  assert.equal(project(finished).state, 'COMMISSIONED');
  assert.equal(finished.state_json.rooms[annexId]?.room_id, annexId);
  assert.equal(finished.state_json.players[owner.player_id].budgets.storage, 16);
  assert.deepEqual(finished.state_json.players[owner.player_id].material_lots, []);
  assert.deepEqual(acts, ['PROJECT_FUND', 'COLLABORATOR_JOIN', 'COLLABORATOR_JOIN', 'TASK_ASSIGN',
    'TASK_ACCEPT', 'TASK_PROGRESS', 'TASK_REASSIGN', 'TASK_ACCEPT', 'TASK_PROGRESS', 'TASK_COMPLETE',
    'PROJECT_VALIDATE', 'PROJECT_COMMISSION']);

  const committedCounts = await counts();
  assert.equal(committedCounts.commissions, 1);
  await capture(null, finished, true);
  assert.equal(await probeInstance(), warmCommissionInstance);
  console.log('NOEMA_RECOVERY_WARM_WATCH_OK', JSON.stringify({
    reassignmentSequence: recovery.after.sequence,
    validationSequence: validated.sequence,
    commissionSequence: finished.sequence,
    warmSameInstance: true, noSignedInterveningCommand: true, readOnly: true,
  }));
  const priorConnection = await openWatchStream();
  try {
    assert.deepEqual(await priorConnection.next(), await capture(null, finished, true));
    await evict();
    await priorConnection.waitForDisconnect();
  } finally {
    priorConnection.close();
  }
  const reconnected = await openWatchStream();
  try {
    const resumeFrame = await reconnected.next();
    assert.deepEqual(resumeFrame, await capture(null, finished, true));
    assert.notEqual(await probeInstance(), warmCommissionInstance);
    assert.deepEqual(await counts(), committedCounts);
    for (const [actor, action] of [[owner, recovery], [standby, completed]]) {
      const repeated = await write(actor, action.packet);
      assert.equal(repeated.status, 200);
      assert.equal(repeated.body.idempotent, true);
      assert.deepEqual(repeated.body.outcome, action.outcome);
    }
    await refuse(owner, { ...recovery.packet, expected_revision: finished.revision });
    await capture('annex-commissioned-cold', finished, true);
    assert.deepEqual(await counts(), committedCounts);
    const move = await command(original, 'MOVE', 'former-collaborator-uses-annex', { exit_id: outward });
    assert.equal(move.ok, true, move.error?.code);
    assert.equal(move.observation?.location?.room_id, annexId);
    const arrival = await readHead();
    const pushed = await reconnected.next();
    assert.deepEqual(pushed, await capture('former-assignee-visits', arrival, true, annexId));
    console.log('NOEMA_RECOVERY_WATCH_RECONNECT_OK', JSON.stringify({
      evictedSocketClosed: true, recreatedInstance: true, initialSequence: resumeFrame.sequence,
      passiveMoveSequence: pushed.sequence, sameCanonicalWorld: true, replayReadOnly: true,
    }));
  } finally {
    reconnected.close();
  }
  console.log('ORIN_SIGNED_ANNEX_COLLABORATOR_RECOVERY_OK', JSON.stringify({
    signedDeparture: true, declinedAlternateController: true, declinedStaleDepartureAfterReentry: true,
    priorAssigneeCannotReclaim: true, policyOperations: acts.length, consumedRefinedFerrous: 2,
    completedAndCommissioned: true, replayAndWatchReadOnly: true,
  }));
}
