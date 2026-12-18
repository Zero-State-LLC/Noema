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

export async function writerVerifiedArtificerStallMap(patrons, head, anchor, genesis) {
  const snapshot = await head();
  const state = snapshot.state_json;
  const roomEntities = state.rooms?.[anchor]?.entities;
  assert.equal(snapshot.genesis_id, genesis);
  assert.equal(snapshot.status, 'ACTIVE');
  assert.equal(snapshot.settlement_health, 'HEALTHY');
  assert.ok(Array.isArray(roomEntities));
  const mapping = {};
  for (const { actor, orgId, stallId } of patrons) {
    const organization = state.organizations?.[orgId];
    assert.ok(organization, 'patron organization must exist in canonical Writer state');
    assert.equal(organization.creator_id, actor.player_id);
    const matches = roomEntities.filter(entity => entity.entity_id === stallId);
    assert.equal(matches.length, 1, 'one canonical stall entity in the anchor room');
    const [entity] = matches;
    assert.equal(entity.infra_type, 'barter_stall');
    assert.equal(entity.owner_id, orgId);
    assert.equal(entity.in_progress ?? false, false);
    assert.equal(entity.scar ?? false, false);
    assert.ok((entity.condition ?? 0) >= 25, 'stall meets Worker operational threshold');
    const stall = state.stalls?.[stallId];
    assert.ok(stall, 'canonical stall storage is initialized');
    assert.equal(stall.stall_id, stallId);
    assert.equal(stall.room_id, anchor);
    assert.ok(Array.isArray(stall.item_ids));
    assert.ok(stall.item_ids.length < 8, 'stall has discrete item capacity');
    mapping[orgId] = stallId;
  }
  assert.equal(Object.keys(mapping).length, patrons.length);
  assert.equal(new Set(Object.values(mapping)).size, patrons.length);
  return mapping;
}

export async function trainThroughArtificerOrders({
  patrons, maker, head, counts, cold, settled, verifySettlement, captureWatch, post, writerReads, scope, run,
  readOnlyQualification = null,
}) {
  const contracts = new Map();
  const purchases = [];
  const trainedItems = [];

  function validateWire(envelope, key, args) {
    assert.equal(envelope.command, 'COMMIT');
    assert.equal(envelope.request_id, key);
    assert.equal(envelope.idempotency_key, key);
    assert.equal(envelope.world_id, scope.world_id);
    assert.ok(Number.isSafeInteger(envelope.client_action_sequence) && envelope.client_action_sequence > 0);
    assert.deepEqual(envelope.arguments, args);
  }

  async function choice(index, execute, custodyMode) {
    const publicFrame = custodyMode === 'recover_delivery' ? null : await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const reply = await run({ public_frame: publicFrame, execute, index }, custodyMode);
    if (!execute) {
      assert.deepEqual(reply, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
      assert.deepEqual(await head(), before);
      assert.deepEqual(await counts(), beforeCounts);
      return;
    }
    const craftKey = 'trial.order.' + index + '.craft';
    const deliveryKey = 'trial.order.' + index + '.fulfill';
    if (custodyMode === 'interrupt_craft' || custodyMode === 'interrupt_delivery') {
      assert.equal(reply, undefined);
      const outline = await counts();
      assert.deepEqual(outline, { events: beforeCounts.events + 2, receipts: beforeCounts.receipts + 1 });
      return verifySettlement(maker, custodyMode === 'interrupt_craft' ? craftKey : deliveryKey);
    }
    assert.equal(custodyMode, 'recover_delivery');
    const { envelope, recovered_craft_envelope: craftEnvelope, ...decision } = reply;
    const selected = contracts.get(decision.contract_id);
    assert.ok(selected, 'chosen contract must be one of the signed open orders');
    assert.deepEqual(decision, { decision: 'recovered', action: 'CONTRACT_FULFILL', contract_id: selected.id,
      org_id: selected.orgId, request_id: deliveryKey, wire: [readOnlyQualification ? 'SCOPED_RECEIPT_LOOKUP' : 'CONTRACT_FULFILL'] });
    validateWire(craftEnvelope, craftKey, { operation: 'CRAFT', recipe_id: recipe, grade: 'SOUND' });
    validateWire(envelope, deliveryKey, { operation: 'CONTRACT_FULFILL', contract_id: selected.id });
    assert.deepEqual(await head(), before, 'the restarted process adds no canonical effects');
    assert.deepEqual(await counts(), beforeCounts, 'delivery replay adds no events or receipt');
    return { selected, envelope, craftEnvelope, outcome: await verifySettlement(maker, deliveryKey) };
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
    const craft = await choice(index, true, 'interrupt_craft');
    const created = one(craft, 'ENTITY_CREATE');
    const itemId = created.payload.entity_id;
    assert.equal(created.payload.properties.archetype, recipe);
    assert.equal(created.payload.properties.quality, 'STANDARD');
    assert.equal(created.payload.properties.creator_id, maker.player_id);
    assert.equal(created.payload.properties.origin_room_id, room);
    assert.deepEqual(one(craft, 'BUDGET_CONSUMED').payload,
      { player_id: maker.player_id, reason: 'CRAFT', cost_paid: { energy: 4, compute: 1 } });
    trainedItems.push(itemId);
    const stage = (await head()).state_json.players[maker.player_id];
    assert.deepEqual(stage.practice.recognition[recognition], trainedItems);

    const reads = writerReads();
    await cold();
    const committedDelivery = await choice(index, true, 'interrupt_delivery');
    assert.ok(writerReads() > reads, 'pending apprenticeship fulfillment recovered from the Writer');
    await cold();
    const delivery = await choice(index, true, 'recover_delivery');
    assert.deepEqual(delivery.outcome, committedDelivery);
    if (index === 1 && readOnlyQualification) {
      await readOnlyQualification.verify(delivery.envelope, delivery.outcome);
    }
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
    purchases.push({ envelope: delivery.craftEnvelope, outcome: craft }, delivery);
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
  const privateCounts = readOnlyQualification ? await readOnlyQualification.counts() : null;
  await cold();
  for (const { envelope, outcome } of purchases) {
    if (readOnlyQualification) {
      await readOnlyQualification.read(envelope, outcome);
    } else {
      assert.deepEqual(await post('/v1/command', envelope, maker.access_token), outcome);
    }
  }
  assert.deepEqual(await head(), last);
  assert.deepEqual(await counts(), lastCounts);
  if (readOnlyQualification) {
    assert.equal(privateCounts.scopes, 6, 'each accepted primary command has one private Writer scope row');
    assert.deepEqual(await readOnlyQualification.counts(), privateCounts);
  }
  assert.equal(deliveredEnergy, 36);
  return {
    trainedItems,
    trainingCost: { energy: 12, compute: 3, soundSilica: 3, netSoundSalvage: 3 },
    service: { signedOrdersCompleted: 3, distinctPatrons: 3, makerInfluence: 3, patronEnergy: deliveredEnergy,
      pendingItemRecovered: true, controllerCraftInterruptionsRecovered: 3,
      controllerDeliveryInterruptionsRecovered: 3,
      ...(readOnlyQualification
        ? { signedReadOnlyReceiptsRecovered: purchases.length, gatewayScopeControlsPassed: true }
        : { exactCraftAndDeliveryReplay: true }) },
  };
}
