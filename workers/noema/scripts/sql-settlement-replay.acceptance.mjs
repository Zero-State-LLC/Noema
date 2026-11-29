// Opt-in: node workers/noema/scripts/sql-settlement-replay.acceptance.mjs
// Historical RPC: --baseline fails 'Missing expected exception'.
// TDD receipts (2026-11-29 UTC): baseline red 01:25:15, state green 01:25:55.
// Legacy retry red 01:27:10, digest + legacy matrix green 01:27:54.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { candidate, disposablePostgres, rpcSql } from './sql-settlement-fixture.mjs';

const db = await disposablePostgres({ repair: !process.argv.includes('--baseline') });
let checks = 0;
const check = (label, fn) => {
  fn();
  checks++;
  console.log('PASS ' + label);
};
const snapshot = () => db.sql(`
  SELECT jsonb_build_object(
    'heads', (SELECT jsonb_agg(t) FROM public.noema_world_heads t),
    'events', (SELECT jsonb_agg(t) FROM public.noema_settled_events t),
    'receipts', (SELECT jsonb_agg(t) FROM public.noema_canonical_settlements t));
`);
const waitFor = async (predicate) => {
  const deadline = Date.now() + 10000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('PostgreSQL lock barrier timeout');
    await new Promise((resolveWait) => setTimeout(resolveWait, 20));
  }
};

try {
  db.reset();
  const body = candidate();
  assert.equal(db.rpc(body).idempotent, false);
  check('mismatched-state replay rejected', () => assert.throws(
    () => db.rpc({ ...body, p_state_json: { ...body.p_state_json, winner: 'b' } }),
    /DUPLICATE_EVENT_CONFLICT/,
  ));
  const stored = snapshot();
  check('identical retry returns original receipt', () => assert.deepEqual(
    db.rpc(body), { ok: true, idempotent: true, revision: 1, sequence: 1 },
  ));
  const changedState = { ...body.p_state_json, winner: 'b' };
  const canonical = JSON.stringify(changedState);
  const changedDigest = 'sha256:' + createHash('sha256').update(canonical).digest('hex');
  const mutations = {
    world: { p_world_id: 'world.other' },
    writer: { p_writer_generation: 'writer.b' },
    revision: { p_expected_revision: 1 },
    state: {
      p_state_json: changedState,
      p_canonical_state_json: canonical,
      p_state_digest: changedDigest,
    },
    canonical_text: { p_canonical_state_json: canonical, p_state_digest: changedDigest },
    genesis: { p_genesis_id: 'genesis.other' },
    status: { p_status: 'OTHER' },
    health: { p_settlement_health: 'OTHER' },
    event_count: { p_events: [...body.p_events, { ...body.p_events[0], event_id: 'extra' }] },
    event_empty: { p_events: [] },
  };
  for (const key of [
    'event_id', 'event_type', 'sequence', 'cycle', 'player_id',
    'controller_id', 'session_id', 'payload', 'digest', 'previous_digest',
  ]) {
    const events = structuredClone(body.p_events);
    events[0][key] = key === 'payload' ? { winner: 'b' }
      : typeof events[0][key] === 'number' ? 2 : 'different';
    mutations['event_' + key] = { p_events: events };
  }
  for (const [label, change] of Object.entries(mutations)) {
    check(label + ' replay refused without writes', () => {
      assert.throws(() => db.rpc({ ...body, ...change }), /DUPLICATE_EVENT_CONFLICT/);
      assert.equal(snapshot(), stored);
    });
  }

  // Receipt identity is independent of the mutable current world head.
  const next = candidate({
    p_settlement_id: 'next',
    p_expected_revision: 1,
    p_events: [{
      ...body.p_events[0], event_id: 'event.next', sequence: 2,
      previous_digest: 'sha256:event.a', digest: 'sha256:event.next',
    }],
  });
  db.rpc(next);
  check('older identical receipt survives later head', () => assert.equal(db.rpc(body).revision, 1));
  db.sql('UPDATE public.noema_canonical_settlements SET request_binding_digest = NULL;');
  check('legacy exact retry survives later head', () => assert.equal(db.rpc(body).idempotent, true));
  const legacyStored = snapshot();
  // These three metadata fields were not retained by historical receipts.
  const legacyMutations = Object.entries(mutations).filter(
    ([label]) => !['genesis', 'status', 'health'].includes(label),
  );
  for (const [label, change] of legacyMutations) {
    check('legacy ' + label + ' replay refused without writes', () => {
      assert.throws(() => db.rpc({ ...body, ...change }), /DUPLICATE_EVENT_CONFLICT/);
      assert.equal(snapshot(), legacyStored);
    });
  }
  check('public anon cannot invoke privileged RPC', () => assert.throws(
    () => db.sql('SET ROLE anon; ' + rpcSql(body)), /permission denied/,
  ));
  check('authenticated cannot invoke privileged RPC', () => assert.throws(
    () => db.sql('SET ROLE authenticated; ' + rpcSql(body)), /permission denied/,
  ));

  for (const distinct of [false, true]) {
    db.reset();
    const blocker = db.asyncSql(`
      BEGIN;
      SELECT 1 FROM public.noema_world_heads WHERE world_id='world.sql-binding' FOR UPDATE;
      SELECT pg_sleep(1.5);
      COMMIT;
    `);
    await waitFor(() => db.sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep';") === '1');
    const first = db.asyncSql('SET ROLE service_role; ' + rpcSql(body));
    await waitFor(() => Number(db.sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock';")) >= 1);
    const rival = distinct
      ? { ...body, p_events: [{ ...body.p_events[0], player_id: 'player.b' }] }
      : body;
    const second = db.asyncSql('SET ROLE service_role; ' + rpcSql(rival));
    // Attach rejection handlers before awaiting either concurrent request.
    const outcomes = Promise.allSettled([first, second]);
    await blocker;
    const [a, b] = await outcomes;
    check((distinct ? 'distinct' : 'identical') + ' concurrent replay after head-lock wait', () => {
      assert.equal(a.status, 'fulfilled');
      assert.equal(JSON.parse(a.value).idempotent, false);
      if (distinct) {
        assert.equal(b.status, 'rejected');
        assert.match(b.reason.message, /DUPLICATE_EVENT_CONFLICT/);
      } else {
        assert.equal(b.status, 'fulfilled');
        assert.equal(JSON.parse(b.value).idempotent, true);
      }
      assert.equal(db.sql('SELECT revision FROM public.noema_world_heads;'), '1');
      assert.equal(db.sql('SELECT count(*) FROM public.noema_settled_events;'), '1');
      assert.equal(db.sql('SELECT count(*) FROM public.noema_canonical_settlements;'), '1');
    });
  }

  // Array order is outcome identity, not merely an event set.
  db.reset();
  const batch = candidate({
    p_events: [body.p_events[0], {
      ...body.p_events[0], event_id: 'event.second', sequence: 2,
      previous_digest: 'sha256:event.a', digest: 'sha256:event.second',
    }],
  });
  db.rpc(batch);
  check('new two-event batch order bound', () => assert.throws(
    () => db.rpc({ ...batch, p_events: [...batch.p_events].reverse() }),
    /DUPLICATE_EVENT_CONFLICT/,
  ));
  db.sql('UPDATE public.noema_canonical_settlements SET request_binding_digest=NULL;');
  check('legacy two-event exact retry', () => assert.equal(db.rpc(batch).idempotent, true));
  check('legacy two-event batch order bound', () => assert.throws(
    () => db.rpc({ ...batch, p_events: [...batch.p_events].reverse() }),
    /DUPLICATE_EVENT_CONFLICT/,
  ));
  console.log(JSON.stringify({
    checks, status: 'passed', database: 'disposable postgres:17',
    transport: 'public RPC as service_role',
  }));
} finally {
  db.cleanup();
  console.log('Disposable PostgreSQL removed (no network, ports or persistent volume).');
}
