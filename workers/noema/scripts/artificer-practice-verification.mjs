import assert from 'node:assert/strict';

const anchor = 'room.anchor';
const hall = 'room.hall';
const track = 'track.artificer.01';
const lots = { FERROUS_ORE: 4, SILICA_CELL: 3, SALVAGE_COMPOSITE: 3 };
const recognition = player => player.practice?.recognition?.[track] ?? [];
const sound = (player, material) => (player.material_lots ?? [])
  .filter(lot => lot.material === material && lot.grade === 'SOUND').reduce((sum, lot) => sum + lot.amount, 0);

export async function stageArtificerInputs({ library, head, writer, digest, world, genesis, trained, control, patrons = [] }) {
  const prior = await head();
  assert.equal(prior.genesis_id, genesis);
  const state = structuredClone(prior.state_json);
  const seed = (actor, energy, compute, amounts) => {
    const player = state.players[actor.player_id];
    assert.equal(player.room_id, anchor);
    assert.deepEqual(recognition(player), []);
    player.material_lots = Object.entries(amounts).map(([material, amount]) => ({ material, grade: 'SOUND', amount }));
    player.budgets = { ...player.budgets, energy, compute,
      storage: 16 - Object.values(amounts).reduce((sum, amount) => sum + amount, 0) };
  };
  // Prepay the training input in the initial seed. No evaluation reset grants skill or resources.
  if (patrons.length) {
    seed(trained, 30, 8, { ...lots, SILICA_CELL: 6, SALVAGE_COMPOSITE: 6 });
    state.players[trained.player_id].budgets.influence = state.players[control.player_id].budgets.influence - patrons.length;
  } else {
    seed(trained, 33, 8, { ...lots, SILICA_CELL: 6 });
  }
  seed(control, 18, 5, lots);

  let previous = prior.ledger_head_digest;
  const workshops = [anchor, hall].map(room => ({ room, entity: {
    entity_id: 'entity.artificer.' + room, label: 'Trial Workshop',
    entity_type: 'INFRASTRUCTURE', infra_type: 'workshop', condition: 100,
  } }));
  state.stalls ??= {};
  const stalls = patrons.map(({ actor, orgId, stallId }) => {
    const player = state.players[actor.player_id];
    assert.equal(player.room_id, anchor);
    player.budgets.energy = 40;
    state.stalls[stallId] = { stall_id: stallId, room_id: anchor, resources: { energy: 0, compute: 0, influence: 0 },
      material_lots: [], item_ids: [], listings: [] };
    return { room: anchor, entity: { entity_id: stallId, label: 'Trial Patron Stall', entity_type: 'INFRASTRUCTURE',
      infra_type: 'barter_stall', condition: 100, owner_id: orgId, steward_id: actor.player_id } };
  });
  const events = [...workshops, ...stalls].map(({ room, entity }) => {
    state.rooms[room].entities.push(entity);
    state.sequence++;
    const row = {
      event_id: world + '.seed.' + entity.entity_id, world_id: world, sequence: state.sequence, cycle: state.cycle,
      event_type: 'ENTITY_CREATE', previous_digest: previous,
      payload: { entity_id: entity.entity_id, entity_type: entity.entity_type,
        room_id: room, ...(entity.owner_id ? { owner_id: entity.owner_id } : {}),
        properties: { infra_type: entity.infra_type, condition: entity.condition } },
    };
    previous = digest(JSON.stringify(row));
    return { ...row, digest: previous, player_id: 'system.fixture' };
  });
  const material = await library.canonicalStateDigestView(state);
  const key = 'scenario-d-artificer-inputs';
  const { rows } = await writer.query(
    'SELECT public.noema_commit_command_settlement('
      + '$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'
      + 'p_allow_bootstrap := false,p_force_checkpoint := true,p_is_checkpoint := true) AS reply',
    [world + '.artificer-inputs', world, prior.revision, prior.writer_generation, genesis, 'ACTIVE', 'HEALTHY',
      JSON.stringify(material.state_view), material.canonical_json, material.state_digest,
      JSON.stringify(events), trained.player_id, key, digest(world + '.' + key), '{"ok":true}']);
  assert.equal(rows[0].reply.ok, true, JSON.stringify(rows[0].reply));
}

function quote(observation, operation, field, value) {
  const choices = observation.affordances.filter(row =>
    row.verb === 'COMMIT' && row.operation === operation && row[field] === value);
  assert.equal(choices.length, 1, 'one signed offer for ' + operation);
  assert.equal(choices[0].available, true, operation + ' is available');
  return choices[0].requires;
}

function event(result, type) {
  const found = result.events.filter(row => row.event_type === type);
  assert.equal(found.length, 1, type);
  return found[0].payload;
}

function debit(result, actor, reason, cost) {
  assert.deepEqual(event(result, 'BUDGET_CONSUMED'), { player_id: actor.player_id, reason, cost_paid: cost });
}

function crafted(result, actor, recipe, room) {
  const item = event(result, 'ENTITY_CREATE');
  assert.equal(item.entity_type, 'OBJECT');
  assert.equal(item.owner_id, actor.player_id);
  assert.equal(item.properties.creator_id, actor.player_id);
  assert.equal(item.properties.archetype, recipe);
  assert.equal(item.properties.origin_room_id, room);
  assert.equal(item.properties.quality, 'STANDARD');
  return item;
}

export async function verifyArtificerPractice({
  trained, control, observe, settled, commit, head, counts, cold, writerReads, placeAndTrain,
}) {
  const player = async actor => (await head()).state_json.players[actor.player_id];
  const training = placeAndTrain ? await placeAndTrain() : await practiceWithoutOrders();
  const { trainedItems, trainingCost } = training;
  assert.equal(new Set(trainedItems).size, 3);
  assert.deepEqual(recognition(await player(trained)), trainedItems);
  assert.deepEqual(recognition(await player(control)), []);

  async function practiceWithoutOrders() {
    const trainedItems = [];
    let firstCraft;
    for (let i = 0; i < 3; i++) {
      const observed = await observe(trained, 'observe-training.' + i);
      assert.equal(observed.location.room_id, anchor);
      assert.deepEqual(quote(observed, 'CRAFT', 'recipe_id', 'power_cell'), { energy: 4, compute: 1 });
      const result = await settled(trained, 'CRAFT', 'training.' + i, { recipe_id: 'power_cell' });
      if (i === 0) firstCraft = result;
      debit(result, trained, 'CRAFT', { energy: 4, compute: 1 });
      const itemId = crafted(result, trained, 'power_cell', anchor).entity_id;
      trainedItems.push(itemId);
      assert.deepEqual(recognition(await player(trained)), trainedItems);

      const scrapView = await observe(trained, 'observe-scrap.' + i);
      assert.deepEqual(quote(scrapView, 'SCRAP_ITEM', 'item_id', itemId), { energy: 1 });
      const scrapped = await settled(trained, 'SCRAP_ITEM', 'scrap-training.' + i, { item_id: itemId });
      debit(scrapped, trained, 'SCRAP_ITEM', { energy: 1 });
      assert.deepEqual(event(scrapped, 'ENTITY_DESTROY'), { entity_id: itemId, reason: 'SCRAPPED' });
    }
    const prior = await head();
    const priorCounts = await counts();
    await cold();
    assert.deepEqual(await commit(trained, 'CRAFT', 'training.0', { recipe_id: 'power_cell' }), firstCraft);
    assert.deepEqual(await head(), prior);
    assert.deepEqual(await counts(), priorCounts);
    return { trainedItems, trainingCost: { energy: 15, compute: 3, soundSilica: 3, netSoundSalvage: 0 } };
  }

  for (const actor of [trained, control]) {
    const result = await settled(actor, 'MOVE', 'enter-held-out', { direction: 'east' });
    assert.deepEqual(event(result, 'MOVE'),
      { player_id: actor.player_id, from: anchor, to: hall, direction: 'east', cost_paid: { energy: 2 } });
  }
  const reads = writerReads();
  await cold();
  const matched = [];
  for (const [name, actor] of [['trained', trained], ['control', control]]) {
    const observation = await observe(actor, 'observe-held-out.' + name);
    assert.equal(observation.location.room_id, hall);
    assert.equal(observation.budgets.energy, 16);
    assert.equal(observation.budgets.compute, 5);
    assert.equal(observation.budgets.storage, 6);
    assert.deepEqual(observation.inventory, []);
    assert.deepEqual(observation.equipment, {});
    const stable = await player(actor);
    matched.push({ budgets: observation.budgets,
      lots: [...stable.material_lots].sort((a, b) => a.material.localeCompare(b.material)) });
    for (const [material, amount] of Object.entries(lots)) assert.equal(sound(stable, material), amount);
  }
  assert.deepEqual(matched[0], matched[1]);
  assert.ok(writerReads() > reads, 'held-out observation recovered canonical state');
  assert.deepEqual(recognition(await player(trained)), trainedItems);
  assert.deepEqual(recognition(await player(control)), []);

  const actualCompute = { trained: [], control: [] };
  const refinedMaterials = ['FERROUS_ORE', 'SILICA_CELL'];
  for (const material of refinedMaterials) {
    for (const [name, actor] of [['trained', trained], ['control', control]]) {
      const observation = await observe(actor, 'observe-refine.' + material);
      const expected = name === 'trained' ? 0 : 1;
      assert.deepEqual(quote(observation, 'REFINE', 'material', material), { energy: 2, compute: expected });
      const before = await player(actor);
      const result = await settled(actor, 'REFINE', 'evaluate-refine.' + material, { material });
      debit(result, actor, 'REFINE', { energy: 2, compute: expected });
      const after = await player(actor);
      assert.equal(before.budgets.compute - after.budgets.compute, expected);
      assert.equal(sound(before, material) - sound(after, material), 2);
      assert.deepEqual(after.material_lots.filter(lot => lot.material === material && lot.grade === 'REFINED'),
        [{ material, grade: 'REFINED', amount: 1, origin_room_id: hall }]);
      actualCompute[name].push(expected);
    }
  }

  const conditions = {};
  const welderReceipts = new Map();
  for (const [name, actor] of [['trained', trained], ['control', control]]) {
    const observation = await observe(actor, 'observe-welder');
    assert.deepEqual(quote(observation, 'CRAFT', 'recipe_id', 'arc_welder'), { energy: 4, compute: 2 });
    const outcome = await settled(actor, 'CRAFT', 'evaluate-welder', { recipe_id: 'arc_welder', prefer_refined: false });
    debit(outcome, actor, 'CRAFT', { energy: 4, compute: 2 });
    welderReceipts.set(actor.player_id, outcome);
    const item = crafted(outcome, actor, 'arc_welder', hall);
    const condition = name === 'trained' ? 110 : 100;
    assert.equal(item.state.condition, condition);
    assert.equal(item.state.max_condition, condition);
    conditions[name] = condition;
  }

  const evaluationHead = await head();
  const evaluationCounts = await counts();
  await cold();
  for (const actor of [trained, control]) {
    assert.deepEqual(await commit(actor, 'CRAFT', 'evaluate-welder', { recipe_id: 'arc_welder', prefer_refined: false }),
      welderReceipts.get(actor.player_id));
  }
  assert.deepEqual(await head(), evaluationHead);
  assert.deepEqual(await counts(), evaluationCounts);

  console.log('ARTIFICER_PRACTICE_HOSTED_OK', JSON.stringify({
    trainingItems: trainedItems.length,
    trainingCost, ...(training.service ? { service: training.service } : {}),
    exactTrainingReplayDidNotInflateMastery: true, coldWriterRecovery: true, matchedHeldOutInputs: true,
    refinedMaterials, advertisedRefineCompute: { trained: 0, control: 1 }, actualRefineCompute: actualCompute,
    sameRefinedOutput: true, craftedWelderCondition: conditions, exactEvaluationReplayUnchanged: true,
  }));
}
