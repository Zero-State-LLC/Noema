import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const digest = fields => createHash('sha256').update(JSON.stringify(fields)).digest('hex');

function one(outcome, type) {
  const matches = outcome.events.filter(event => event.event_type === type);
  assert.equal(matches.length, 1, type);
  return matches[0].payload;
}

function assertNewSettlement(before, after) {
  assert.deepEqual(after, { events: before.events + 2, receipts: before.receipts + 1, scopes: before.scopes + 1 });
}

export async function verifyHostedPreparedRunner({
  maker, patron, world, genesis, seal, url, temporaryRoot, runOrinChoice, head, scopedCounts,
  settled, verifySettlement, cold, runnerKeys, reads, scopedFixtureCredential,
}) {
  const order = await settled(patron.actor, 'CONTRACT_POST', 'runner-power-order', {
    org_id: patron.orgId, contract_kind: 'CRAFT_ITEM', target_item_archetype: 'power_cell',
    reward_resource: 'influence', reward_amount: 1,
  });
  const contract = one(order, 'ENTITY_CREATE').entity_id;
  assert.equal((await head()).state_json.contracts[contract].status, 'OPEN');
  const journalRoot = await mkdtemp(join(temporaryRoot, 'prepared-runner-'));
  const scope = {
    world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
    controller_id: maker.controller_id, player_id: maker.player_id,
  };
  const ns = ['noema.persistence.v1', world, genesis, scope.profile, scope.protocol];
  const journalFile = join(journalRoot, 'scoped', 'v1', digest(ns), 'private',
    digest([...ns, scope.controller_id, scope.player_id]), 'outcome-journal.json');
  const lockRoot = join(journalRoot, 'controller-journal-locks');
  const readJournal = async () => JSON.parse(await readFile(journalFile, 'utf8'));
  const run = (mode, exit = null) => runOrinChoice({
    mode, url, token: scopedFixtureCredential(maker).access_token, seal,
    scope, journal_root: journalRoot, contract,
  }, './orin_prepared_runner_probe.py', exit);

  const baseline = await scopedCounts();
  const initialReads = reads();
  await run('interrupt_craft', 73);
  assert.equal(reads(), initialReads);
  assertNewSettlement(baseline, await scopedCounts());
  assert.equal(runnerKeys.length, 1);
  const interrupted = await readJournal();
  assert.equal(interrupted.pending.length, 1);
  const original = interrupted.pending[0];
  assert.equal(original.status, 'unknown');
  const staged = JSON.parse(original.prepared_action).envelope;
  assert.equal(staged.request_id, runnerKeys[0]);
  assert.equal(staged.idempotency_key, runnerKeys[0]);
  assert.equal(staged.command, 'COMMIT');
  assert.equal(staged.world_id, world);
  assert.equal(staged.client.runtime, 'noema-client');
  assert.equal(staged.client.client_version, '0.3.7');
  assert.equal(staged.client.type, 'agent');
  assert.equal(staged.client.client_action_sequence, staged.client_action_sequence);
  assert.deepEqual(staged.arguments, { operation: 'CRAFT', recipe_id: 'power_cell', grade: 'SOUND' });
  const marker = join(lockRoot, digest([world, maker.controller_id]) + '.pending.json');
  const origin = JSON.parse(await readFile(marker, 'utf8'));
  assert.equal(origin.attempt, original.id);
  assert.equal(origin.request_id, staged.request_id);
  assert.deepEqual(origin.scope, scope);
  assert.equal(origin.prepared_digest, digest(original.prepared_action));
  const craft = await verifySettlement(maker, staged.request_id);
  const item = one(craft, 'ENTITY_CREATE');
  assert.deepEqual(one(craft, 'BUDGET_CONSUMED'),
    { player_id: maker.player_id, reason: 'CRAFT', cost_paid: { energy: 4, compute: 1 } });
  assert.equal(item.owner_id, maker.player_id);
  assert.equal(item.properties.creator_id, maker.player_id);
  assert.equal(item.properties.archetype, 'power_cell');
  assert.equal(item.properties.origin_room_id, 'room.anchor');

  const committedHead = await head();
  const committedCounts = await scopedCounts();
  await cold();
  const recovered = await run('recover');
  assert.deepEqual(recovered.trace, ['DISCOVERY', 'OBSERVE', 'LOOKUP']);
  assert.equal(recovered.receipt.id, original.id);
  assert.equal(recovered.receipt.revision, committedHead.revision);
  assert.equal(recovered.receipt.sequence, committedHead.sequence);
  assert.equal(reads(), initialReads + 1);
  assert.equal(runnerKeys.length, 1);
  assert.deepEqual(await head(), committedHead);
  assert.deepEqual(await scopedCounts(), committedCounts);
  const afterRecovery = await readJournal();
  assert.equal(afterRecovery.pending[0].status, 'accepted');
  assert.equal(afterRecovery.pending[0].prepared_action, undefined);
  assert.deepEqual(afterRecovery.recovered_receipts, [recovered.receipt]);
  assert.ok(!(await readdir(lockRoot)).some(name => name.endsWith('.pending.json')));

  const delivery = await run('deliver');
  assert.deepEqual(delivery.trace, ['DISCOVERY', 'OBSERVE', 'COMMIT', 'OBSERVE', 'LOOKUP']);
  assert.equal(reads(), initialReads + 2);
  assert.equal(runnerKeys.length, 2);
  assert.equal(delivery.key, runnerKeys[1]);
  assert.notEqual(delivery.key, staged.request_id);
  assert.notEqual(delivery.attempt, original.id);
  assertNewSettlement(committedCounts, await scopedCounts());
  const outcome = await verifySettlement(maker, delivery.key);
  const filled = one(outcome, 'ENTITY_UPDATE');
  assert.equal(filled.entity_id, item.entity_id);
  assert.equal(filled.set.owner_id, patron.orgId);
  assert.equal(filled.set.location.container_entity_id, patron.stallId);
  const delivered = await head();
  assert.equal(delivered.state_json.contracts[contract].status, 'FULFILLED');
  assert.deepEqual(delivered.state_json.stalls[patron.stallId].item_ids, [item.entity_id]);
  assert.equal(delivered.state_json.players[maker.player_id].budgets.influence,
    committedHead.state_json.players[maker.player_id].budgets.influence + 1);
  const finalJournal = await readJournal();
  assert.equal(finalJournal.pending[0].id, delivery.attempt);
  assert.equal(finalJournal.pending[0].status, 'accepted');
  assert.deepEqual(finalJournal.recovered_receipts.map(row => row.id), [original.id, delivery.attempt]);

  await settled(patron.actor, 'TRADE', 'runner-power-withdraw', {
    phase: 'withdraw', stall_id: patron.stallId, asset: { kind: 'ITEM', item_id: item.entity_id },
  });
  const beforeUse = (await head()).state_json.players[patron.actor.player_id].budgets.energy;
  await settled(patron.actor, 'USE_ITEM', 'runner-power-use', { item_id: item.entity_id });
  const energyGain = (await head()).state_json.players[patron.actor.player_id].budgets.energy - beforeUse;
  assert.equal(energyGain, 12);
  console.log('PREPARED_RUNNER_HOSTED_OK', JSON.stringify({
    recoveredCraftReceipts: 1, distinctRunnerSettlements: 2, readOnlyRestart: true,
    originalAttemptPreserved: true, recoveredItemDelivered: true, patronEnergy: energyGain,
  }));
}
