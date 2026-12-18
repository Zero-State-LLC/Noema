import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function singleEvent(result, type) {
  const matches = result.events.filter(row => row.event_type === type);
  assert.equal(matches.length, 1);
  return matches[0].payload;
}

// Every column of the world head row, including the ones head() does not project.
async function fullHead(pool, world) {
  const { rows } = await pool.query(
    'SELECT to_jsonb(h) AS head FROM public.noema_world_heads h WHERE h.world_id=$1', [world]);
  assert.equal(rows.length, 1);
  return rows[0].head;
}

// Row identity, not only counts, for every canonical table a command commit can touch:
// the head upsert, settlement insert and fingerprint update, events, command receipts,
// checkpoint insert and prune, and the fixture's scope rows.
async function canonicalRows(pool, world) {
  const { rows } = await pool.query(
    'WITH captured AS ('
      + " SELECT 'head' AS name, to_jsonb(h)::text AS row FROM public.noema_world_heads h WHERE h.world_id=$1"
      + " UNION ALL SELECT 'settlements', to_jsonb(c)::text FROM public.noema_canonical_settlements c WHERE c.world_id=$1"
      + " UNION ALL SELECT 'events', to_jsonb(e)::text FROM public.noema_settled_events e WHERE e.world_id=$1"
      + " UNION ALL SELECT 'receipts', to_jsonb(r)::text FROM public.noema_command_settlements r WHERE r.world_id=$1"
      + " UNION ALL SELECT 'checkpoints', to_jsonb(k)::text FROM public.noema_world_checkpoints k WHERE k.world_id=$1"
      + " UNION ALL SELECT 'scopes', to_jsonb(s)::text FROM public.receipt_fixture_scope s"
      + '   JOIN public.noema_command_settlements o USING (command_identity) WHERE o.world_id=$1)'
      + ' SELECT n.name, count(c.row)::integer AS rows,'
      + " encode(sha256(convert_to(coalesce(string_agg(c.row, E'\\n' ORDER BY c.row), ''), 'UTF8')), 'hex') AS sha256"
      + " FROM unnest(ARRAY['head','settlements','events','receipts','checkpoints','scopes']) AS n(name)"
      + ' LEFT JOIN captured c ON c.name = n.name GROUP BY n.name ORDER BY n.name',
    [world]);
  assert.equal(rows.length, 6);
  return Object.fromEntries(rows.map(row => [row.name, { rows: row.rows, sha256: row.sha256 }]));
}

export async function verifyPreparedGenesisFence({
  maker, patron, world, genesis, successorGenesis, seal, url, temporaryRoot, runOrinChoice, head,
  scopedCounts, settled, verifySettlement, observe, commandReceiptBinding, requestScopedReceipt,
  post, pool, installSuccessor, firstSendFences, fenceAttempts, scopedFixtureCredential, commitRequests,
}) {
  assert.equal(typeof commitRequests, 'function');
  const order = await settled(patron.actor, 'CONTRACT_POST', 'genesis-fence-order', {
    org_id: patron.orgId, contract_kind: 'CRAFT_ITEM', target_item_archetype: 'power_cell',
    reward_resource: 'influence', reward_amount: 1,
  });
  const contract = singleEvent(order, 'ENTITY_CREATE').entity_id;
  const actor = () => scopedFixtureCredential(maker);

  async function prepare(expected, label) {
    const root = await mkdtemp(join(temporaryRoot, 'prepared-fence-'));
    const scope = {
      world_id: world, genesis_id: expected, profile: 'hosted', protocol: 'agent-protocol/v1',
      controller_id: maker.controller_id, player_id: maker.player_id,
    };
    const beforeHead = await head();
    const beforeCounts = await scopedCounts();
    const beforeRows = await canonicalRows(pool, world);
    const beforeAttempts = fenceAttempts.length;
    const beforeCommits = commitRequests();
    const observation = await observe(actor(), 'verify-prepare.' + label, expected);
    assert.equal(observation.sequence, beforeHead.sequence);
    await runOrinChoice({
      mode: 'prepare_craft', url, token: actor().access_token, seal, scope, journal_root: root, contract,
    }, './orin_prepared_runner_probe.py', 74);
    assert.deepEqual(await head(), beforeHead);
    assert.deepEqual(await scopedCounts(), beforeCounts);
    assert.deepEqual(await canonicalRows(pool, world), beforeRows, 'preparation wrote no canonical row');
    assert.equal(fenceAttempts.length, beforeAttempts);
    // Counted at the Writer transport before any fixture assertion, so an early send cannot hide.
    assert.equal(commitRequests(), beforeCommits, 'the prepared command never reached the Writer transport');

    const ns = ['noema.persistence.v1', world, expected, scope.profile, scope.protocol];
    const journalPath = join(root, 'scoped', 'v1', digest(ns), 'private',
      digest([...ns, scope.controller_id, scope.player_id]), 'outcome-journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    assert.equal(journal.pending.length, 1);
    const pending = journal.pending[0];
    assert.equal(pending.status, 'unknown');
    assert.equal(pending.before.world_id, world);
    assert.equal(pending.before.genesis_id, expected);
    assert.equal(pending.before.sequence, observation.sequence);
    assert.equal(pending.before.self, maker.player_id);
    assert.equal(pending.before.controller_id, maker.controller_id);
    const prepared = JSON.parse(pending.prepared_action);
    assert.equal(prepared.player_id, maker.player_id);
    assert.equal(prepared.controller_id, maker.controller_id);
    const envelope = prepared.envelope;
    assert.equal(envelope.world_id, world);
    assert.equal(envelope.command, 'COMMIT');
    assert.match(envelope.request_id, /^req\.[0-9a-f]{32}$/);
    assert.equal(envelope.request_id, envelope.idempotency_key);
    assert.equal(envelope.client.type, 'agent');
    assert.equal(envelope.client.runtime, 'noema-client');
    assert.equal(envelope.client.client_version, '0.3.7');
    assert.equal(envelope.client.client_action_sequence, envelope.client_action_sequence);
    assert.deepEqual(envelope.arguments, { operation: 'CRAFT', recipe_id: 'power_cell', grade: 'SOUND' });
    const key = envelope.idempotency_key;
    const origin = JSON.parse(await readFile(join(root, 'controller-journal-locks',
      digest([world, maker.controller_id]) + '.pending.json'), 'utf8'));
    assert.equal(origin.attempt, pending.id);
    assert.equal(origin.request_id, key);
    assert.equal(origin.prepared_digest, digest(pending.prepared_action));
    assert.deepEqual(origin.scope, scope);
    assert.ok(!firstSendFences.has(key));
    const found = await pool.query(
      'SELECT 1 FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, maker.player_id, key]);
    assert.equal(found.rowCount, 0, 'prepared key has never reached canonical settlement');
    const binding = await commandReceiptBinding(world, maker.player_id, envelope);
    firstSendFences.set(key, { actor: maker.player_id, controller: maker.controller_id,
      genesis: expected, intentDigest: binding.intent_digest });
    // Carry the count verified at probe exit, so the counter is never re-baselined before first send.
    assert.equal(commitRequests(), beforeCommits, 'nothing reached the Writer transport during preparation');
    return { envelope, key, commits: beforeCommits };
  }

  const stale = await prepare(genesis, 'origin');
  const originalHead = await head();
  const originalFullHead = await fullHead(pool, world);
  const originalCounts = await scopedCounts();
  const originalRows = await canonicalRows(pool, world);

  // This disposable pointer transition is a controlled fixture stimulus.
  const successor = await pool.connect();
  try {
    await successor.query('BEGIN');
    await successor.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 713249))', [world]);
    const result = await successor.query(
      'UPDATE public.noema_world_heads SET genesis_id=$2'
        + ' WHERE world_id=$1 AND genesis_id=$3 AND revision=$4 AND writer_generation=$5 AND ledger_head_digest=$6',
      [world, successorGenesis, genesis, originalHead.revision, originalHead.writer_generation,
        originalHead.ledger_head_digest]);
    assert.equal(result.rowCount, 1);
    await successor.query('COMMIT');
  } catch (error) {
    await successor.query('ROLLBACK');
    throw error;
  } finally {
    successor.release();
  }
  const successorHead = await head();
  assert.deepEqual(successorHead, { ...originalHead, genesis_id: successorGenesis });
  await installSuccessor();
  const verifiedSuccessor = await observe(actor(), 'verify-successor-cold', successorGenesis);
  assert.equal(verifiedSuccessor.sequence, successorHead.sequence);
  // The pointer switch changes only the head's genesis; every other column and row is untouched.
  assert.deepEqual(await fullHead(pool, world), { ...originalFullHead, genesis_id: successorGenesis });
  const successorRows = await canonicalRows(pool, world);
  const { head: originalHeadDigest, ...originalTables } = originalRows;
  const { head: successorHeadDigest, ...successorTables } = successorRows;
  assert.notDeepEqual(successorHeadDigest, originalHeadDigest);
  assert.deepEqual(successorTables, originalTables);

  const commitsBeforeStale = commitRequests();
  assert.equal(commitsBeforeStale, stale.commits, 'nothing reached the Writer transport after preparation');
  const staleResult = await post('/v1/command', stale.envelope, actor().access_token);
  assert.equal(staleResult.ok, false);
  assert.deepEqual(fenceAttempts, [{
    key: stale.key, candidate: successorGenesis, expected: genesis, failure: 'FIXTURE_PREPARED_GENESIS_MISMATCH',
  }]);
  assert.equal(commitRequests(), commitsBeforeStale + 1, 'the stale first send made exactly one Writer attempt');
  assert.deepEqual(await head(), successorHead);
  assert.deepEqual(await scopedCounts(), originalCounts);
  assert.deepEqual(await canonicalRows(pool, world), successorRows, 'refusal preserved every successor row');
  const staleRead = await requestScopedReceipt({ world_id: world, genesis_id: genesis, envelope: stale.envelope },
    actor().access_token);
  assert.equal(staleRead.status, 200);
  assert.equal(staleRead.cacheControl, 'private, no-store');
  assert.deepEqual(staleRead.body, { status: 'UNRESOLVED' });
  assert.deepEqual(await head(), successorHead);
  assert.deepEqual(await canonicalRows(pool, world), successorRows, 'the stale receipt read wrote nothing');

  // A separate disposable journal root tests a fresh command with the same actor and affordance.
  const fresh = await prepare(successorGenesis, 'successor');
  assert.notEqual(fresh.key, stale.key);
  assert.deepEqual(fresh.envelope.arguments, stale.envelope.arguments);
  assert.equal(commitRequests(), fresh.commits, 'the successor command was unsent until its explicit post');
  const result = await post('/v1/command', fresh.envelope, actor().access_token);
  assert.equal(result.ok, true);
  assert.deepEqual(fenceAttempts[1], {
    key: fresh.key, candidate: successorGenesis, expected: successorGenesis, committed: true,
  });
  const receipt = await verifySettlement(maker, fresh.key, result);
  assert.deepEqual(singleEvent(receipt, 'BUDGET_CONSUMED'), {
    player_id: maker.player_id, reason: 'CRAFT', cost_paid: { energy: 4, compute: 1 },
  });
  assert.equal(singleEvent(receipt, 'ENTITY_CREATE').properties.archetype, 'power_cell');
  const finalHead = await head();
  const finalCounts = await scopedCounts();
  assert.equal(finalHead.genesis_id, successorGenesis);
  assert.deepEqual(finalCounts, {
    events: originalCounts.events + 2, receipts: originalCounts.receipts + 1, scopes: originalCounts.scopes + 1,
  });
  const freshRead = await requestScopedReceipt({
    world_id: world, genesis_id: successorGenesis, envelope: fresh.envelope,
  }, actor().access_token);
  assert.equal(freshRead.status, 200);
  assert.equal(freshRead.cacheControl, 'private, no-store');
  assert.deepEqual(freshRead.body, {
    status: 'COMMITTED', genesis_id: successorGenesis, revision: finalHead.revision, sequence: finalHead.sequence,
    outcome: receipt,
  });
  assert.deepEqual(await head(), finalHead);
  assert.deepEqual(await scopedCounts(), finalCounts);
  console.log('PREPARED_FIRST_SEND_GENESIS_HOSTED_OK', JSON.stringify({
    oldPreparationStayedUnsent: true, successorCandidateReachedWriter: true, refusedUnderWriterLock: true,
    preservedSuccessorState: true, freshSuccessorSettlement: true, canonicalFreshEffects: 2,
    identicalSuccessorRows: true,
  }));
}
