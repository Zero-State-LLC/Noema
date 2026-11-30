// New gaps beyond sql-settlement-replay: distinct IDs, bootstrap and malformed legacy.
import assert from 'node:assert/strict';
import { candidate, disposablePostgres, rpcSql } from './sql-settlement-fixture.mjs';
const db = await disposablePostgres();
let checks = 0;
const pass = label => { checks++; console.log('PASS ' + label); };
const waitFor = async predicate => {
  const deadline = Date.now() + 10000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('SQL concurrency barrier timeout');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
};
const snapshot = () => db.sql(`SELECT jsonb_build_object('h',(SELECT jsonb_agg(t) FROM public.noema_world_heads t),'e',(SELECT jsonb_agg(t) FROM public.noema_settled_events t),'r',(SELECT jsonb_agg(t) FROM public.noema_canonical_settlements t));`);
try {
  for (const legacy of [false, true]) {
    db.reset();
    const body = candidate();
    db.rpc(body);
    if (legacy) db.sql('UPDATE public.noema_canonical_settlements SET request_binding_digest=NULL;');
    for (const [label, patch] of Object.entries({
      null_events: { p_events: null }, object_events: { p_events: {} },
      malformed_sequence: { p_events: [{ ...body.p_events[0], sequence: 'not-an-integer' }] },
      malformed_canonical: { p_canonical_state_json: '{' },
      null_state: { p_state_json: null },
    })) {
      const before = snapshot();
      assert.throws(() => db.rpc({ ...body, ...patch }));
      assert.equal(snapshot(), before);
      assert.equal(db.rpc(body).idempotent, true);
      pass(`${legacy ? 'legacy' : 'bound'} ${label} refuses without writes and permits later exact retry`);
    }
  }
  // Unlike same-ID advisory-lock coverage, these race different receipts on one head.
  for (const bootstrap of [false, true]) {
    db.reset();
    if (bootstrap) db.sql('TRUNCATE public.noema_world_heads;');
    const base = candidate({ p_allow_bootstrap: bootstrap });
    if (bootstrap) base.p_events[0].sequence = 0;
    const rival = { ...base, p_settlement_id: 'settlement.rival', p_events: [{ ...base.p_events[0], event_id: 'event.rival', player_id: 'player.rival' }] };
    const blocker = db.asyncSql('BEGIN; LOCK TABLE public.noema_world_heads IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(2); COMMIT;');
    await waitFor(() => db.sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep';") === '1');
    const pending = Promise.allSettled([base, rival].map(b => db.asyncSql('SET ROLE service_role; ' + rpcSql(b))));
    await waitFor(() => Number(db.sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock';")) >= 2);
    await blocker;
    const results = await pending;
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const loser = results.find(r => r.status === 'rejected');
    // Absent-row bootstrap has no head row to lock: unique-key refusal is also atomic.
    assert.match(loser.reason.message, bootstrap ? /STALE_HEAD|duplicate key/ : /STALE_HEAD/);
    assert.equal(db.sql('SELECT count(*) FROM public.noema_canonical_settlements;'), '1');
    assert.equal(db.sql('SELECT count(*) FROM public.noema_settled_events;'), '1');
    assert.equal(db.sql('SELECT revision FROM public.noema_world_heads;'), '1');
    const winner = results[0].status === 'fulfilled' ? base : rival;
    assert.equal(db.rpc(winner).idempotent, true);
    pass(`different-ID ${bootstrap ? 'bootstrap' : 'existing-head'} concurrency has one atomic winner`);
  }
  // Same receipt ID is globally unique even if both worlds are otherwise writable.
  db.reset();
  const a = candidate();
  db.rpc(a);
  const before = snapshot();
  assert.throws(() => db.rpc({ ...a, p_world_id: 'world.other', p_genesis_id: 'genesis.other', p_allow_bootstrap: true }), /DUPLICATE_EVENT_CONFLICT/);
  assert.equal(snapshot(), before);
  pass('same receipt ID across world/genesis cannot bootstrap another head');
  console.log(JSON.stringify({ checks, status: 'passed', engine: 'actual disposable PostgreSQL 17', scope: 'offline only' }));
} finally { db.cleanup(); }
