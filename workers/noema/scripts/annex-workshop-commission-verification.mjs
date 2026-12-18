// Disposable hosted witness for an admitted-only-in-fixture Workshop successor.
import assert from 'node:assert/strict';

const room = 'room.origin';
const annex = 'room.annex.1';
const foundry = 'room.foundry-corridor';
const exitId = 'edge.origin.annex';
const fundingLot = { material: 'FERROUS_ORE', grade: 'REFINED', amount: 2, origin_room_id: foundry };
const repairLot = { material: 'FERROUS_ORE', grade: 'SOUND', amount: 1, origin_room_id: foundry };

export async function verifyWorkshopCommission({
  world, genesis, retained, owner, helper, beneficiary, itemId, post, command, evict, dropLocalWorld, evidencePlatform,
  readHead, checkpointPreHead, stageFixtureCheckpoint, counts, pool, watch, openWatchStream, stateReads, writerDiagnostic,
}) {
  assert.equal(world, 'test.hosted-canonical.fixture-commission-6e8f510ace');
  assert.ok(['WORKERD', 'NATIVE_PG_DO_DOUBLE'].includes(evidencePlatform));
  assert.equal(retained.private_workshop_successor.status, 'DRAFT_UNACCEPTED');
  const projectId = retained.project.project_id;
  const facilityId = retained.facility.facility_id;
  const pins = {
    schema: retained.commission_record.schema_digest,
    project: retained.project.template_digest,
    facility: retained.facility.template_digest,
    service: retained.facility.service_contract_digest,
  };
  const evidence = await checkpointPreHead(owner.player_id, beneficiary.player_id);
  const start = structuredClone(evidence.state_json);
  assert.equal(start.topology_revision, 4);
  assert.ok(!start.rooms[annex] && !start.topology?.facilities?.[facilityId]);
  assert.equal(start.items[itemId].condition, 60);
  start.projects = { [projectId]: {
    ...retained.project, world_id: world, owner_player_id: owner.player_id, state: 'AUTHORIZED',
    revision: 2, expected_topology_revision: 4, collaborators: {}, tasks: {}, reservations: {},
  } };
  assert.equal(start.players[owner.player_id].budgets.storage, 16);
  start.players[owner.player_id].budgets.storage -= 2;
  start.players[owner.player_id].material_lots = [fundingLot];
  assert.equal(start.players[beneficiary.player_id].budgets.storage, 14);
  start.players[beneficiary.player_id].budgets.storage -= 1;
  start.players[beneficiary.player_id].material_lots = [repairLot];
  start.fixture_repair_grant = { world_id: world, facility_id: facilityId, player_id: beneficiary.player_id,
    controller_id: beneficiary.controller_id, expires_cycle: start.cycle + 2 };
  const setup = await stageFixtureCheckpoint(evidence, start, owner.player_id, 'workshop-authorized-inputs');
  assert.equal(setup.state_json.fixture_repair_qualification, undefined);
  await pool.query(
    'INSERT INTO fixture_commission.spec_bundle(world_id,genesis_id,actor_id,controller_id,body)'
      + ' VALUES ($1,$2,$3,$4,$5::jsonb)',
    [world, genesis, owner.player_id, owner.controller_id, JSON.stringify(retained)]);
  await pool.query(
    'INSERT INTO fixture_commission.lifecycle_scope('
      + 'world_id,owner_actor_id,owner_controller_id,collaborator_actor_id,collaborator_controller_id)'
      + ' VALUES ($1,$2,$3,$4,$5)',
    [world, owner.player_id, owner.controller_id, helper.player_id, helper.controller_id]);
  await dropLocalWorld();
  const beforeCommission = await watch('before-commission');
  assert.equal(beforeCommission.sequence, setup.sequence);
  assert.ok(!beforeCommission.rooms.some(row => row.room_id === annex));
  assert.deepEqual(await readHead(), setup);

  const makePacket = (head, key, operation) => ({
    world_id: world, genesis_id: genesis, project_id: projectId, expected_revision: head.revision,
    expected_sequence: head.sequence, topology_revision: 4, project_revision: head.state_json.projects[projectId].revision,
    idempotency_key: key, ...(operation ? { operation } : {}),
  });
  async function step(actor, operation) {
    const prior = await readHead();
    const response = await post('/v1/fixture/annex-lifecycle',
      makePacket(prior, 'workshop.' + operation.toLowerCase(), operation), actor.access_token);
    assert.equal(response.status, 200, operation + ': ' + JSON.stringify(response.body));
    assert.equal(response.cache, 'private, no-store');
    assert.equal(response.body.idempotent, false);
    assert.equal(response.body.outcome.operation, operation);
    assert.equal(response.body.revision, prior.revision + 1);
  }
  const repairArgs = { operation: 'REPAIR', entity_id: itemId };
  assert.equal((await command(beneficiary, 'COMMIT', 'repair-before-commission', repairArgs)).ok, false);
  assert.equal((await readHead()).state_json.items[itemId].condition, 60);
  for (const [actor, action] of [
    [owner,'PROJECT_FUND'], [helper,'COLLABORATOR_JOIN'], [owner,'TASK_ASSIGN'], [helper,'TASK_ACCEPT'],
    [helper,'TASK_PROGRESS'], [helper,'TASK_COMPLETE'], [owner,'PROJECT_VALIDATE'],
  ]) await step(actor, action);
  const before = await readHead();
  const project = before.state_json.projects[projectId];
  assert.equal(project.state, 'VALIDATING');
  const reservation = project.reservations['reservation.annex.ferrous'];
  assert.deepEqual([reservation.reserved, reservation.consumed, reservation.remaining, reservation.released], [2, 2, 0, 0]);
  assert.deepEqual(before.state_json.players[owner.player_id].material_lots, []);
  assert.deepEqual(before.state_json.players[beneficiary.player_id].material_lots, [repairLot]);
  assert.ok(!before.state_json.rooms[annex]);

  const original = makePacket(before, 'workshop.commission');
  const originalCounts = await counts();
  async function refuse(actor, diagnostic) {
    const denied = await post('/v1/fixture/annex-commission', original, actor.access_token);
    assert.ok(denied.status >= 400, JSON.stringify(denied.body));
    assert.equal(denied.cache, 'private, no-store');
    assert.equal(writerDiagnostic(), diagnostic);
    assert.deepEqual(await readHead(), before);
    assert.deepEqual(await counts(), originalCounts);
  }
  async function admit(service, rollback) {
    await pool.query('INSERT INTO fixture_commission.workshop_admission VALUES ($1,$2,$3,$4,$5,$6)'
      + ' ON CONFLICT (world_id) DO UPDATE SET service_contract_digest=excluded.service_contract_digest,'
      + ' force_rollback=excluded.force_rollback',
    [world, pins.schema, pins.project, pins.facility, service, rollback]);
  }
  await refuse(owner, 'WORKSHOP_SYNTHETIC_ADMISSION_REFUSED');
  await admit(pins.facility, false);
  await refuse(owner, 'WORKSHOP_SYNTHETIC_ADMISSION_REFUSED');
  await admit(pins.service, true);
  await refuse(owner, 'FORCED_WORKSHOP_FIXTURE_ROLLBACK');
  await admit(pins.service, false);
  await refuse(beneficiary, 'INVALID_COMMISSION_SCOPE');

  const commit = await post('/v1/fixture/annex-commission', original, owner.access_token);
  assert.equal(commit.status, 200, JSON.stringify(commit.body));
  assert.equal(commit.cache, 'private, no-store');
  assert.equal(commit.body.idempotent, false);
  const commissioned = await readHead();
  assert.equal(commissioned.revision, before.revision + 1);
  assert.equal(commissioned.sequence, before.sequence + 1);
  assert.equal(commissioned.checkpoint_revision, commissioned.revision);
  assert.equal(commissioned.state_json.projects[projectId].state, 'COMMISSIONED');
  assert.equal(commissioned.state_json.fixture_repair_qualification, 'private-repair-provenance/1');
  assert.deepEqual(commissioned.state_json.topology.facilities[facilityId], retained.facility);
  const buildings = commissioned.state_json.rooms[annex].entities;
  assert.equal(buildings.length, 1);
  assert.equal(buildings[0].entity_id, facilityId);
  assert.equal(buildings[0].infra_type, 'workshop');
  assert.equal(buildings[0].condition, 100);
  const proof = await pool.query(
    "SELECT commission_record->>'schema_digest' AS schema, commission_record->>'template_digest' AS project,"
    + " topology_delta #>> '{facilities,0,template_digest}' AS facility,"
    + " topology_delta #>> '{facilities,0,service_contract_digest}' AS service"
    + ' FROM fixture_commission.commission_proof WHERE world_id=$1', [world]);
  assert.deepEqual(proof.rows, [pins]);

  const firstCold = stateReads();
  await dropLocalWorld();
  const observation = await command(beneficiary, 'OBSERVE', 'workshop-observe-exit',
    { observation_schema: 'noema.hosted-observation/1' });
  assert.equal(observation.ok, true);
  assert.equal(observation.observation.world_id, world);
  assert.equal(observation.observation.genesis_id, genesis);
  assert.equal(observation.observation.player_id, beneficiary.player_id);
  assert.equal(observation.observation.controller_id, beneficiary.controller_id);
  assert.equal(observation.observation.location.room_id, room);
  const selected = observation.observation.location.exits.find(exit => exit.to_room_id === annex);
  assert.equal(selected?.exit_id, exitId);
  assert.deepEqual(await readHead(), commissioned);
  const visibleWorkshop = frame => frame.rooms.find(row => row.room_id === annex)
    ?.entities.find(entity => entity.entity_type === 'INFRASTRUCTURE' && entity.label === 'Commissioned Workshop');
  const commissionedFrame = await watch('workshop-commissioned');
  assert.equal(commissionedFrame.projection, 'public');
  assert.equal(commissionedFrame.sequence, commissioned.sequence);
  assert.ok(commissionedFrame.rooms.find(row => row.room_id === room)
    ?.exits.some(row => row.to_room_id === annex));
  assert.deepEqual(visibleWorkshop(commissionedFrame), {
    entity_type: 'INFRASTRUCTURE', label: 'Commissioned Workshop', glyph: 'infra',
    condition_band: 'ok', facility_kind: 'workshop',
  });
  assert.ok(!visibleWorkshop(commissionedFrame)?.in_progress);
  assert.deepEqual(await readHead(), commissioned);
  const wrongSite = await command(beneficiary, 'COMMIT', 'workshop-repair-wrong-site', repairArgs);
  assert.equal(wrongSite.ok, false);
  assert.ok(['FIXTURE_REPAIR_NOT_AVAILABLE', 'SETTLEMENT_UNCERTAIN'].includes(wrongSite.error?.code));
  const wrongSiteReceipt = await pool.query(
    'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
    [world, beneficiary.player_id, 'workshop-repair-wrong-site']);
  assert.deepEqual(wrongSiteReceipt.rows, []);
  assert.deepEqual(await readHead(), commissioned);
  const stream = await openWatchStream();
  let entered;
  try {
    assert.deepEqual(await stream.next(), commissionedFrame);
    const moved = await command(beneficiary, 'MOVE', 'workshop-visitor-enters', { exit_id: selected.exit_id });
    assert.equal(moved.ok, true, moved.error?.code);
    assert.equal(moved.observation.location.room_id, annex);
    entered = await readHead();
    assert.equal(entered.revision, commissioned.revision + 1);
    assert.ok(stateReads() > firstCold);
    const enteredFrame = await watch('visitor-entered');
    assert.equal(enteredFrame.sequence, entered.sequence);
    assert.deepEqual(visibleWorkshop(enteredFrame), visibleWorkshop(commissionedFrame));
    assert.ok(enteredFrame.rooms.find(row => row.room_id === annex)?.players_present > 0);
    assert.deepEqual(await stream.next(), enteredFrame);
    assert.deepEqual(await readHead(), entered);
  } finally {
    stream.close();
  }

  const ledger = async (from, to) => (await pool.query(
    'SELECT event_type,player_id,controller_id,payload,sequence::integer FROM public.noema_settled_events'
      + ' WHERE world_id=$1 AND sequence>$2::integer AND sequence<=$3::integer ORDER BY sequence', [world, from, to])).rows;
  assert.deepEqual((await ledger(commissioned.sequence, entered.sequence)).map(row => row.event_type), ['MOVE']);
  assert.equal((await ledger(before.sequence, commissioned.sequence))[0].payload.properties.infra_type, 'workshop');
  const secondCold = stateReads();
  await dropLocalWorld();
  const paid = await command(beneficiary, 'COMMIT', 'workshop-service-paid', repairArgs);
  assert.equal(paid.ok, true, paid.error?.code);
  assert.equal(paid.settled, true);
  assert.ok(stateReads() > secondCold);
  const restored = await readHead();
  assert.equal(restored.revision, entered.revision + 1);
  assert.equal(restored.state_json.items[itemId].condition, 95);
  const oldBudget = entered.state_json.players[beneficiary.player_id].budgets;
  const newBudget = restored.state_json.players[beneficiary.player_id].budgets;
  assert.deepEqual([oldBudget.energy - newBudget.energy, oldBudget.compute - newBudget.compute,
    newBudget.storage - oldBudget.storage], [2,1,1]);
  assert.deepEqual(restored.state_json.players[beneficiary.player_id].material_lots, []);
  const rows = await ledger(entered.sequence, restored.sequence);
  assert.deepEqual(rows.map(row => row.event_type), ['BUDGET_CONSUMED','ENTITY_UPDATE','FIXTURE_REPAIR_MATERIAL_CONSUMED']);
  const typed = rows[2];
  assert.equal(typed.player_id, beneficiary.player_id);
  assert.equal(typed.controller_id, beneficiary.controller_id);
  assert.deepEqual(typed.payload.lot, repairLot);
  assert.equal(typed.payload.facility_id, facilityId);
  assert.equal(typed.payload.template_digest, pins.facility);
  assert.equal(typed.payload.service_contract_digest, pins.service);
  const exactRepair = (await pool.query(
    'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
    [world, beneficiary.player_id, 'workshop-service-paid'])).rows;
  assert.deepEqual(exactRepair, [{ outcome: paid }]);
  const totals = await counts();
  await evict();
  const replay = await post('/v1/fixture/annex-commission', original, owner.access_token);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.idempotent, true);
  assert.equal(replay.body.revision, commissioned.revision);
  assert.deepEqual(await command(beneficiary, 'COMMIT', 'workshop-service-paid', repairArgs), paid);
  assert.deepEqual(await counts(), totals);
  assert.deepEqual(await readHead(), restored);
  const observed = await watch('repair-settled');
  assert.equal(observed.sequence, restored.sequence);
  assert.ok(!JSON.stringify(observed).includes('FIXTURE_REPAIR_MATERIAL_CONSUMED'));
  assert.deepEqual(visibleWorkshop(observed), visibleWorkshop(commissionedFrame));
  const reconnected = await openWatchStream();
  try {
    assert.deepEqual(await reconnected.next(), observed);
  } finally {
    reconnected.close();
  }
  console.log('NOEMA_WORKSHOP_FACILITY_KIND_OK', JSON.stringify({
    http: true, activeStream: true, reconnect: true, noRawFacilityFields: true,
    commissionSequence: commissioned.sequence, entrySequence: entered.sequence, repairSequence: restored.sequence,
  }));
  assert.deepEqual(await counts(), totals);
  assert.deepEqual(await readHead(), restored);
  console.log('SIGNED_ANNEX_FUNCTIONAL_WORKSHOP_COLD_REPAIR_OK', JSON.stringify({
    evidencePlatform, pins, commissionRevision: commissioned.revision, commissionSequence: commissioned.sequence,
    repairRevision: restored.revision, repairSequence: restored.sequence, conditionBefore: 60, conditionAfter: 95,
    repairAmount: 1, repairMaterial: repairLot.material, repairGrade: repairLot.grade,
    wrongSiteResult: wrongSite.error.code, wrongSiteNoReceipt: true, writerRecovery: true, postWriterRollback: true,
    exactHistoricalReplay: true, privateWatchExcluded: true,
  }));
}
