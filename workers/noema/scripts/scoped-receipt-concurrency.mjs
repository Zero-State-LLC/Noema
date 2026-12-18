/** Disposable Writer qualification over two real PostgreSQL connections. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { isAbsolute } from 'node:path';

const modulePath = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
assert.ok(isAbsolute(modulePath), 'expected isolated pg module path');
const { Client } = createRequire(import.meta.url)(modulePath);
const options = { host: '127.0.0.1', port: 5432, user: 'postgres', database: 'noema_receipt_test_scope',
  connectionTimeoutMillis: 3000, statement_timeout: 4000 };
const world = 'test.hosted-canonical.fixture-receipt-integration';
const genesis = 'genesis.receipt-integration';
const actor = 'player.fixture.maker';
const controller = 'ctrl.fixture.maker';
const writer = new Client(options);
const reader = new Client(options);
const unresolved = { status: 'UNRESOLVED' };

function intentDigest(step) {
  const canonical = JSON.stringify({ arguments: { destination: 'room.step.' + step },
    client_action_sequence: step, command: 'MOVE', protocol_version: '1' });
  return 'sha256:' + createHash('sha256').update(canonical).digest('hex');
}

async function resolve(client, key, step, who = controller) {
  const { rows } = await client.query(
    'SELECT public.receipt_fixture_resolve($1,$2,$3,$4,$5,$6) AS receipt',
    [world, genesis, actor, who, key, intentDigest(step)]);
  assert.equal(rows.length, 1);
  return rows[0].receipt;
}

async function state(client) {
  const { rows } = await client.query('SELECT writer_harness.snapshot() AS snapshot');
  return rows[0].snapshot;
}

async function beginWriter(key, step, before) {
  await writer.query('BEGIN');
  await writer.query('SET LOCAL ROLE service_role');
  const { rows } = await writer.query('SELECT writer_harness.apply($1,$2,$3,true) AS ack',
    [key, step, before.head.ledger_head_digest]);
  assert.equal(rows[0].ack.ok, true);
  assert.equal(rows[0].ack.idempotent, false);
  assert.equal(rows[0].ack.revision, Number(before.head.revision) + 1);
  return rows[0].ack;
}

async function beginReader() {
  await reader.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');
  await reader.query('SET LOCAL ROLE service_role');
  await reader.query("SET LOCAL statement_timeout = '1500ms'");
}

try {
  await writer.connect();
  await reader.connect();
  const before = await state(reader);
  assert.equal(before.head.sequence, 2);
  const committed = await beginWriter('visibility-commit', 3, before);

  // The original write transaction remains open while the reader completes.
  // A recovery path that waits for the Writer lock would time out here.
  await beginReader();
  assert.deepEqual(await resolve(reader, 'visibility-commit', 3), unresolved);
  assert.deepEqual(await resolve(reader, 'visibility-commit', 3, 'ctrl.fixture.other'), unresolved);
  await writer.query('COMMIT');
  const receipt = await resolve(reader, 'visibility-commit', 3);
  assert.deepEqual({ status: receipt.status, genesis_id: receipt.genesis_id, revision: receipt.revision,
    sequence: receipt.sequence, request: receipt.outcome.request_id },
  { status: 'COMMITTED', genesis_id: genesis, revision: committed.revision,
    sequence: committed.sequence, request: 'request.visibility-commit' });
  assert.deepEqual(await resolve(reader, 'visibility-commit', 3, 'ctrl.fixture.other'), unresolved);
  await reader.query('COMMIT');
  const after = await state(reader);
  assert.equal(after.head.sequence, before.head.sequence + 1);
  for (const name of ['events', 'settlements', 'receipts', 'origins']) {
    assert.equal(after[name].length, before[name].length + 1, name + ' changes only from the original commit');
  }
  assert.deepEqual(receipt.outcome, after.receipts.find(row => row.idempotency_key === 'visibility-commit').outcome);

  await beginWriter('visibility-rollback', 4, after);
  await beginReader();
  assert.deepEqual(await resolve(reader, 'visibility-rollback', 4), unresolved);
  await writer.query('ROLLBACK');
  assert.deepEqual(await resolve(reader, 'visibility-rollback', 4), unresolved);
  assert.deepEqual(await resolve(reader, 'visibility-commit', 3), receipt);
  await reader.query('COMMIT');
  assert.deepEqual(await state(reader), after, 'rollback and repeated reads leave the entire Writer snapshot fixed');

  console.log('SCOPED_PRIMARY_VISIBILITY_HOSTED_OK ' + JSON.stringify({
    readBeforeCommit: 'UNRESOLVED', readAfterCommit: 'COMMITTED', foreignController: 'UNRESOLVED',
    readAfterRollback: 'UNRESOLVED', canonicalEffects: 1, canonicalReceipts: 1, originRows: 1,
  }));
} finally {
  await Promise.allSettled([reader.end(), writer.end()]);
}
