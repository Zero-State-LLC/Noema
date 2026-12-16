import assert from 'node:assert/strict';

const room = 'room.anchor';
const recipe = 'power_cell';
const recognition = 'track.artificer.01';

function one(result, type) {
  const events = result.events.filter(event => event.event_type === type);
  assert.equal(events.length, 1, 'one Writer event of type ' + type);
  return events[0];
}

export async function establishArtificerPatrons(patrons, settled) {
  const connected = [];
  for (const [index, actor] of patrons.entries()) {
    const created = await settled(actor, 'ORG_CREATE', 'patron-org.' + index, {
      name: 'Workshop Customer ' + (index + 1), charter: 'Acquire power for local services.',
    });
    const organization = one(created, 'ORG_CREATE').payload;
    assert.equal(organization.creator_id, actor.player_id);
    connected.push({ actor, orgId: organization.org_id, stallId: 'entity.apprentice-stall.' + index });
  }
  assert.equal(new Set(connected.map(patron => patron.orgId)).size, 3);
  return connected;
}

export async function trainThroughArtificerOrders({
  patrons, maker, head, counts, cold, settled, verifySettlement, captureWatch, post, writerReads, scope, run,
}) {
  const contracts = new Map();
  const purchases = [];
  const trainedItems = [];

  async function choice(index, execute, witness) {
    const publicFrame = await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const reply = await run({ public_frame: publicFrame, execute, index, ...(witness ? { witness } : {}) });
    const operation = witness ? 'CONTRACT_FULFILL' : 'CRAFT';
    if (!execute) {
      assert.deepEqual(reply, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
      assert.deepEqual(await head(), before);
      assert.deepEqual(await counts(), beforeCounts);
      return;
    }
    const key = 'trial.order.' + index + (witness ? '.fulfill' : '.craft');
    const { envelope, ...decision } = reply;
    const selected = contracts.get(decision.contract_id);
    assert.ok(selected, 'chosen contract must be one of the signed open orders');
    assert.deepEqual(decision, { decision: 'executed', action: operation, contract_id: selected.id,
      org_id: selected.orgId, request_id: key, wire: ['DISCOVERY', 'OBSERVE', operation] });
    assert.equal(envelope.command, 'COMMIT');
    assert.equal(envelope.request_id, key);
    assert.equal(envelope.idempotency_key, key);
    assert.equal(envelope.world_id, scope.world_id);
    assert.ok(Number.isSafeInteger(envelope.client_action_sequence) && envelope.client_action_sequence > 0);
    assert.deepEqual(envelope.arguments, witness ? { operation, contract_id: witness.contract_id }
      : { operation, recipe_id: recipe, grade: 'SOUND' });
    return { selected, envelope, outcome: await verifySettlement(maker, key) };
  }

  await choice(1, false);
  for (const [index, patron] of patrons.entries()) {
    const prior = await head();
    const posted = await settled(patron.actor, 'CONTRACT_POST', 'power-order.' + index, {
      org_id: patron.orgId, contract_kind: 'CRAFT_ITEM', target_item_archetype: recipe,
      reward_resource: 'influence', reward_amount: 1,
    });
    const record = one(posted, 'ENTITY_CREATE').payload;
    assert.equal(record.operation, 'CONTRACT_POST');
    assert.equal(record.actor_id, patron.actor.player_id);
    assert.equal(record.org_id, patron.orgId);
    const next = await head();
    const order = next.state_json.contracts[record.entity_id];
    assert.equal(order.status, 'OPEN');
    assert.equal(order.target_item_archetype, recipe);
    assert.equal(order.reward_amount, 1);
    assert.equal(order.reward_resource, 'influence');
    const player = patron.actor.player_id;
    assert.equal(prior.state_json.players[player].budgets.influence - next.state_json.players[player].budgets.influence, 1);
    contracts.set(order.contract_id, { ...patron, id: order.contract_id });
  }
  assert.equal(contracts.size, 3);

  let deliveredEnergy = 0;
  for (let index = 1; index <= 3; index++) {
    const initial = await head();
    const craft = await choice(index, true);
    const created = one(craft.outcome, 'ENTITY_CREATE');
    const itemId = created.payload.entity_id;
    assert.equal(created.payload.properties.archetype, recipe);
    assert.equal(created.payload.properties.quality, 'STANDARD');
    assert.equal(created.payload.properties.creator_id, maker.player_id);
    assert.equal(created.payload.properties.origin_room_id, room);
    assert.deepEqual(one(craft.outcome, 'BUDGET_CONSUMED').payload,
      { player_id: maker.player_id, reason: 'CRAFT', cost_paid: { energy: 4, compute: 1 } });
    trainedItems.push(itemId);
    const stage = (await head()).state_json.players[maker.player_id];
    assert.deepEqual(stage.practice.recognition[recognition], trainedItems);

    const reads = writerReads();
    await cold();
    const delivery = await choice(index, true, { contract_id: craft.selected.id, event: created });
    assert.ok(writerReads() > reads, 'pending apprenticeship fulfillment recovered from the Writer');
    assert.equal(delivery.selected.id, craft.selected.id);
    const { actor, orgId, stallId } = delivery.selected;
    assert.deepEqual(one(delivery.outcome, 'ENTITY_UPDATE').payload, {
      entity_id: itemId,
      set: { owner_id: orgId, steward_id: orgId, location: { kind: 'CONTAINER', container_entity_id: stallId } },
      unset: [],
    });
    assert.deepEqual(one(delivery.outcome, 'RESOURCE_TRANSFER').payload, {
      transfer_id: 'contract.' + delivery.selected.id, from_id: orgId,
      to_id: maker.player_id, resource: 'influence', amount: 1,
    });
    const completed = (await head()).state_json;
    assert.equal(completed.contracts[delivery.selected.id].status, 'FULFILLED');
    assert.equal(completed.contracts[delivery.selected.id].fulfilled_by, maker.player_id);
    assert.deepEqual(completed.stalls[stallId].item_ids, [itemId]);
    assert.equal(completed.players[maker.player_id].budgets.influence - initial.state_json.players[maker.player_id].budgets.influence, 1);
    purchases.push(craft, delivery);
    contracts.delete(delivery.selected.id);

    const withdrawal = await settled(actor, 'TRADE', 'withdraw-power.' + index,
      { phase: 'withdraw', stall_id: stallId, asset: { kind: 'ITEM', item_id: itemId } });
    assert.deepEqual(one(withdrawal, 'ENTITY_UPDATE').payload, {
      entity_id: itemId, set: { owner_id: actor.player_id,
        location: { kind: 'CONTAINER', container_entity_id: actor.player_id } }, unset: [],
    });
    const beforeUse = (await head()).state_json.players[actor.player_id].budgets.energy;
    assert.equal(beforeUse, 40, 'patron must have room for the full energy grant');
    const used = await settled(actor, 'USE_ITEM', 'discharge-power.' + index, { item_id: itemId });
    const spent = one(used, 'ENTITY_UPDATE').payload;
    assert.equal(spent.entity_id, itemId);
    assert.equal(spent.set.archetype, 'depleted_cell');
    assert.equal(spent.set.condition, 0);
    const afterUse = (await head()).state_json.players[actor.player_id].budgets.energy;
    assert.equal(afterUse - beforeUse, 12);
    deliveredEnergy += afterUse - beforeUse;
  }
  assert.equal(contracts.size, 0);
  await choice(3, false);
  const last = await head();
  const lastCounts = await counts();
  await cold();
  for (const { envelope, outcome } of purchases) {
    assert.deepEqual(await post('/v1/command', envelope, maker.access_token), outcome);
  }
  assert.deepEqual(await head(), last);
  assert.deepEqual(await counts(), lastCounts);
  assert.equal(deliveredEnergy, 36);
  return {
    trainedItems,
    trainingCost: { energy: 12, compute: 3, soundSilica: 3, netSoundSalvage: 3 },
    service: { signedOrdersCompleted: 3, distinctPatrons: 3, makerInfluence: 3, patronEnergy: deliveredEnergy,
      pendingItemRecovered: true, exactCraftAndDeliveryReplay: true },
  };
}
