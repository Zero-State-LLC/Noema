#!/usr/bin/env node
/** Opt-in: node workers/noema/scripts/settlement-outcome-http.mjs --run-local
 * Add --legacy-red to run the unchanged safety assertion against old migrations.
 * Requires cached postgres:17 Docker image. No production URLs or credentials.
 * HTTP/RPC delivery overlaps, but SQL calls are deliberately serialized here.
 * Genuinely concurrent SQL coverage belongs to sql-settlement-replay.acceptance.mjs.
 */
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { disposablePostgres, quote, rpcSql, repo } from './sql-settlement-fixture.mjs';

const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const legacyRed = process.argv.includes('--legacy-red');
const WORLD = 'test.hosted-canonical.transport-boundary';
const SEAL = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

async function bounded(promise, ms = 15000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('local acceptance timeout')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function economic(world) {
  return {
    contracts: world.contracts,
    treasury: world.organizations['org.http-outcome'].treasury,
    players: Object.fromEntries(Object.entries(world.players).map(([id, player]) => [
      id, { budgets: player.budgets, lots: player.material_lots },
    ])),
  };
}

async function scenario(pg, script, mode, repair) {
  pg.sql('TRUNCATE noema_canonical_settlements,noema_settled_events,noema_world_heads;');
  const held = deferred();
  const release = deferred();
  const rpc = [];
  const timeline = [];
  const runtime = { disposed: false };
  const interruptPending = mode === 'pending-runtime-interruption';
  let interruptionStarted = false;
  let sqlExecutions = 0;
  const rpcResumed = deferred();
  const lostAcknowledgment = mode.startsWith('ack-loss-');
  const pendingReplay = mode.startsWith('pending-');
  const overlapping = mode.startsWith('overlap') || pendingReplay;
  let headUnavailable = false;
  let unavailableHeadReads = 0;
  const head = () => JSON.parse(pg.sql('SELECT row_to_json(t) FROM noema_world_heads t;'));

  // This adapter changes only transport. Delivered RPCs execute real SQL,
  // except the explicit pre-SQL interruption barrier, which never delivers one.
  const remote = async (input, init) => {
    const request = input?.url && typeof input.json === 'function'
      ? input : new Request(String(input), init);
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://settlement-http.invalid', 'external target forbidden');
    if (url.pathname === '/rest/v1/noema_world_heads') {
      if (headUnavailable) {
        unavailableHeadReads += 1;
        return Response.json({ message: 'injected local head outage' }, { status: 503 });
      }
      return Response.json([head()]);
    }
    assert.equal(url.pathname, '/rest/v1/rpc/noema_commit_canonical_settlement');
    const body = await request.json();
    const ordinal = rpc.length + 1;
    const entry = {
      ordinal,
      settlement_id: body.p_settlement_id,
      state_digest: body.p_state_digest,
      expected_revision: body.p_expected_revision,
      writer_generation: body.p_writer_generation,
      status: body.p_status,
      settlement_health: body.p_settlement_health,
      genesis_id: body.p_genesis_id,
    };
    rpc.push(entry);
    timeline.push(`rpc-enter-${ordinal}`);
    if (overlapping && ordinal === 1) {
      held.resolve();
      await release.promise;
      if (interruptPending && interruptionStarted) {
        timeline.push('pending-rpc-cancelled-before-sql');
        rpcResumed.resolve();
        return new Response('owned runtime interrupted before SQL execution', { status: 503 });
      }
    }
    try {
      sqlExecutions++;
      entry.response = JSON.parse(pg.sql('SET ROLE service_role; ' + rpcSql(body)));
    } catch (error) {
      // PostgREST exposes the exception text, not psql's ERROR/CONTEXT wrapper.
      const message = String(error.stderr || error.message).match(/ERROR:\s*([^\n]+)/)?.[1];
      if (!message) throw error;
      entry.response = { code: 'P0001', message };
      timeline.push(`sql-conflict-${ordinal}`);
      return Response.json(entry.response, { status: 409 });
    }
    timeline.push(`sql-complete-${ordinal}`);
    if (lostAcknowledgment && ordinal === 1) {
      assert.equal(entry.response.ok, true, 'ACK loss is injected only after actual SQL success');
      headUnavailable = mode.endsWith('unavailable');
      timeline.push('sql-ack-discarded');
      return new Response('canonical SQL committed, acknowledgment lost', { status: 520 });
    }
    return Response.json(entry.response);
  };

  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script,
    compatibilityDate: '2025-01-01',
    host: '127.0.0.1',
    port: 0,
    durableObjects: { WORLD_DO: 'SettlementOutcomeFixtureDO' },
    bindings: {
      NOEMA_ENV: 'test',
      NOEMA_PROTOCOL_VERSION: '1',
      DEFAULT_WORLD_ID: WORLD,
      TOKEN_SIGNING_SECRET: 'throwaway-local-http-outcome-only',
      SUPABASE_URL: 'https://settlement-http.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'inert-local-fixture',
    },
    outboundService: remote,
    telemetry: { enabled: false },
  }));
  const hit = (path, body, token, seal = SEAL) => bounded(mf.dispatchFetch('http://localhost' + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(seal ? { 'X-Noema-Seal': seal } : {}),
    },
    body: JSON.stringify(body),
  }));

  try {
    const actors = [];
    for (const handle of ['outcome-poster', 'outcome-a', 'outcome-b']) {
      const response = await hit('/v1/auth/dev-token', { handle, controller_type: 'agent' });
      assert.equal(response.status, 200);
      const token = await response.json();
      assert.ok(token.access_token);
      const claims = JSON.parse(Buffer.from(token.access_token.split('.')[1], 'base64url'));
      actors.push({ ...claims, session_id: claims.sid, token: token.access_token });
    }
    const seed = await (await hit('/__settlement_seed', actors.map(({ token, ...p }) => p))).json();
    pg.sql(`INSERT INTO noema_world_heads
      (world_id,sequence,cycle,status,settlement_health,state_json,revision,writer_generation)
      VALUES (${quote(WORLD)},${seed.sequence},20,'ACTIVE','HEALTHY',
      ${quote(JSON.stringify(seed))}::jsonb,0,'do.1');`);
    const [, a, b] = actors;
    const args = { operation: 'CONTRACT_FULFILL', contract_id: Object.keys(seed.contracts)[0] };
    const body = p => ({
      request_id: `${mode}.${p.player_id}`,
      idempotency_key: `${mode}.${p.player_id}`,
      command: 'COMMIT',
      arguments: args,
    });

    const unauth = await hit('/v1/command', body(a));
    assert.equal(unauth.status, 401);
    const forged = a.token.split('.');
    const forgedClaims = JSON.parse(Buffer.from(forged[1], 'base64url'));
    forged[1] = Buffer.from(JSON.stringify({ ...forgedClaims, player_id: 'player.forged' })).toString('base64url');
    const invalidSignature = await hit('/v1/command', body(a), forged.join('.'));
    assert.equal(invalidSignature.status, 401, 'signed Agent identity cannot be forged');
    const unsealed = await hit('/v1/command', body(a), a.token, '');
    const sealDenial = await unsealed.json();
    assert.equal(unsealed.status, 401);
    assert.equal(sealDenial.error?.code, 'SEAL_REQUIRED');
    assert.equal(rpc.length, 0, 'auth and live seal rejection precede SQL');

    const run = async (p, envelope = body(p)) => {
      timeline.push(`http-start-${p.player_id}`);
      const response = await hit('/v1/command', envelope, p.token);
      const result = await response.json();
      timeline.push(`http-end-${p.player_id}`);
      return { actor: p.player_id, status: response.status, ...result };
    };
    const order = mode === 'overlap-ba' ? [b, a] : [a, b];
    const first = run(order[0]);
    if (interruptPending) {
      // Attach rejection observation immediately. Runtime disposal interrupts a
      // real workerd request, not just a synthetic client response promise.
      let originalFinished = false;
      const observed = first.then(result => {
        originalFinished = true;
        return { kind: 'response', result };
      }, error => {
        originalFinished = true;
        return { kind: 'transport-error', message: String(error.message) };
      });
      await bounded(held.promise);
      assert.equal(rpc.length, 1);
      assert.equal(sqlExecutions, 0);
      assert.equal(originalFinished, false, 'original request remains pending at the RPC barrier');
      const canonicalBefore = head();
      interruptionStarted = true;
      timeline.push('runtime-dispose-start');
      // Keep RPC held until the actual owned workerd runtime is gone.
      await bounded(mf.dispose());
      runtime.disposed = true;
      timeline.push('runtime-dispose-complete');
      release.resolve();
      await bounded(rpcResumed.promise);
      const outcome = await bounded(observed);
      assert.equal(outcome.kind, 'transport-error', 'runtime interruption must not publish an action result');
      assert.notEqual(outcome.message, 'local acceptance timeout', 'a harness timeout is not runtime interruption evidence');
      assert.equal(sqlExecutions, 0);
      assert.deepEqual(head(), canonicalBefore);
      assert.equal(canonicalBefore.revision, 0);
      assert.equal(JSON.parse(pg.sql('SELECT count(*) FROM noema_settled_events;')), 0);
      assert.equal(JSON.parse(pg.sql('SELECT count(*) FROM noema_canonical_settlements;')), 0);
      assert.deepEqual(economic(head().state_json), economic(seed));
      assert.ok(timeline.indexOf('runtime-dispose-complete') < timeline.indexOf('pending-rpc-cancelled-before-sql'));
      return { runtime, mode, repair, original_pending_at_barrier: true, outcome,
        sql_executions: sqlExecutions, revision: canonicalBefore.revision, rpc, timeline };
    }
    if (lostAcknowledgment) {
      const original = await first;
      assert.equal(original.ok, false, 'lost SQL acknowledgment cannot fabricate public success');
      assert.equal(original.error?.code, headUnavailable ? 'HTTP_520' : 'SETTLEMENT_RETRY');
      const canonical = head();
      assert.equal(canonical.revision, 1);
      assert.equal(canonical.state_json.contracts[args.contract_id].fulfilled_by, a.player_id);
      assert.equal(canonical.state_json.organizations['org.http-outcome'].treasury.energy, 14);
      assert.equal(canonical.state_json.organizations['org.http-outcome'].treasury.storage, 62);
      assert.equal(canonical.state_json.players[a.player_id].budgets.energy, 16);
      const ledger = JSON.parse(pg.sql("SELECT coalesce(json_agg(t ORDER BY sequence),'[]'::json) FROM noema_settled_events t;"));
      assert.equal(ledger.length, 2, 'SQL commit happened before acknowledgment loss');
      assert.ok(ledger.every(event => event.player_id === a.player_id));
      assert.deepEqual(ledger.map(event => Number(event.sequence)), [seed.sequence + 1, seed.sequence + 2]);
      assert.equal(Number(canonical.sequence), Number(ledger.at(-1).sequence));
      const local = await (await bounded(mf.dispatchFetch('http://localhost/__settlement_snapshot'))).json();
      const meta = await (await bounded(mf.dispatchFetch('http://localhost/__settlement_meta'))).json();
      assert.equal(meta.status, headUnavailable ? 'INCIDENT' : 'ACTIVE');
      assert.equal(meta.settlement_health, headUnavailable ? 'BLOCKING' : 'HEALTHY');
      assert.deepEqual(economic(local), economic(headUnavailable ? seed : canonical.state_json));
      const retry = await run(a);
      assert.equal(retry.ok, false, 'unknown receipt must not become acknowledged success on retry');
      assert.equal(retry.error?.code, headUnavailable ? 'WORLD_INCIDENT' : 'NOT_FOUND');
      if (headUnavailable) assert.ok(unavailableHeadReads > 0, 'actual recovery encountered the head outage');
      assert.equal(rpc.length, 1, 'same-key retry must not repeat committed economics');
      assert.deepEqual(head(), canonical);
      assert.equal(JSON.parse(pg.sql("SELECT count(*) FROM noema_settled_events;")), 2);
      return { runtime, mode, repair, original, retry, revision: canonical.revision,
        sql_committed_before_ack_loss: true, unavailable_head_reads: unavailableHeadReads, rpc, timeline };
    }
    if (pendingReplay) {
      await bounded(held.promise);
      const reject = mode.includes('reject');
      // A real competing SQL commit rejects the held candidate, not a fabricated RPC error.
      const competitor = reject ? await bounded(run(b)) : undefined;
      if (competitor) assert.equal(competitor.ok, true);
      headUnavailable = true;
      let firstFinished = false;
      let retryFinished = false;
      first.then(() => { firstFinished = true; });
      const duplicateEnvelope = mode.includes('look') ? { ...body(a), command: 'LOOK', arguments: {} } : body(a);
      const duplicate = run(a, duplicateEnvelope).then(result => { retryFinished = true; return result; });
      // Give workerd time to route the duplicate while its SQL acknowledgement is held.
      await new Promise(resolve => setTimeout(resolve, 500));
      const escapedBeforeAcknowledgement = firstFinished || retryFinished;
      const rpcWhileHeld = rpc.length;
      release.resolve();
      const [original, replay] = await bounded(Promise.all([first, duplicate]));
      assert.equal(escapedBeforeAcknowledgement, false, 'neither HTTP request may finish before SQL acknowledgement');
      assert.equal(original.ok, !reject);
      assert.deepEqual(replay, original, 'same-key pending replay returns the acknowledged outcome');
      assert.equal(rpc.length, reject ? 2 : 1, 'pending duplicate must not dispatch another settlement RPC');
      assert.equal(rpc.length, rpcWhileHeld);
      if (reject) {
        assert.equal(original.error?.code, 'DUPLICATE_EVENT_CONFLICT');
        assert.equal(rpc[0].response.message, 'DUPLICATE_EVENT_CONFLICT');
        assert.ok(unavailableHeadReads > 0, 'rejection resync encounters the unavailable head');
      } else {
        assert.equal(rpc[0].response.ok, true);
      }
      const canonical = head();
      assert.equal(canonical.revision, 1);
      const ledger = JSON.parse(pg.sql("SELECT coalesce(json_agg(t),'[]'::json) FROM noema_settled_events t;"));
      assert.equal(ledger.length, 2, 'only one fulfillment pays');
      assert.equal(canonical.state_json.contracts[args.contract_id].fulfilled_by, reject ? b.player_id : a.player_id);
      assert.equal(canonical.state_json.organizations['org.http-outcome'].treasury.energy, 14);
      return { runtime, mode, repair, escaped_before_acknowledgement: escapedBeforeAcknowledgement,
        original, replay, competitor, unavailable_head_reads: unavailableHeadReads,
        revision: canonical.revision, rpc, timeline };
    }
    let results;
    if (overlapping) {
      await bounded(held.promise);
      const second = await bounded(run(order[1]));
      release.resolve();
      results = [await bounded(first), second];
    } else {
      results = [await first, await run(order[1])];
    }

    const canonical = head();
    const local = await (await bounded(mf.dispatchFetch('http://localhost/__settlement_snapshot'))).json();
    const ledger = JSON.parse(pg.sql("SELECT coalesce(json_agg(t),'[]'::json) FROM noema_settled_events t;"));
    const winner = canonical.state_json.contracts[args.contract_id].fulfilled_by;
    assert.equal(canonical.revision, 1);
    assert.equal(ledger.length, 2);
    assert.equal(canonical.state_json.organizations['org.http-outcome'].treasury.storage, 62);
    assert.equal(canonical.state_json.organizations['org.http-outcome'].treasury.energy, 14, 'one six-energy reward');
    assert.equal([a, b].filter(p => canonical.state_json.players[p.player_id].budgets.energy === 16).length, 1);
    assert.ok(ledger.every(event => event.player_id === winner), 'ledger payout actor matches canonical winner');
    const successes = results.filter(result => result.ok);
    if (repair || legacyRed) {
      assert.equal(successes.length, 1, 'exactly one truthful successful claimant');
      assert.equal(successes[0].actor, winner);
      assert.deepEqual(economic(local), economic(canonical.state_json));
    } else if (overlapping) {
      assert.equal(successes.length, 2, 'legacy regression reproduces double success');
    }

    const rpcBeforeRetries = rpc.length;
    const winnerActor = actors.find(p => p.player_id === winner);
    const retry = await run(winnerActor);
    let loserRetry;
    if (repair) {
      assert.equal(retry.ok, true, JSON.stringify({ mode, winner, retry, rpc }));
      const loser = [a, b].find(p => p.player_id !== winner);
      loserRetry = await run(loser);
      assert.equal(loserRetry.ok, false, 'a rejected candidate must not enter the committed-outcome cache');
      assert.equal(loserRetry.error?.code, 'NOT_FOUND');
      assert.equal(rpc.length, rpcBeforeRetries, 'neither exact winner retry nor closed-contract loser retry recommits');
      const meta = await (await bounded(mf.dispatchFetch('http://localhost/__settlement_meta'))).json();
      assert.equal(meta.status, 'ACTIVE');
      assert.equal(meta.settlement_health, 'HEALTHY');
    }
    assert.equal(head().revision, 1, 'exact request retry cannot pay again');
    assert.deepEqual(economic(head().state_json), economic(canonical.state_json));
    const localAfterRetry = await (await bounded(mf.dispatchFetch('http://localhost/__settlement_snapshot'))).json();
    if (repair) assert.deepEqual(economic(localAfterRetry), economic(canonical.state_json));
    if (overlapping) {
      assert.equal(rpc[0].settlement_id, rpc[1].settlement_id);
      assert.notEqual(rpc[0].state_digest, rpc[1].state_digest);
      assert.ok(timeline.indexOf('rpc-enter-2') < timeline.indexOf('sql-complete-2'));
      assert.equal(rpc[1].response.ok, true);
      if (repair) {
        assert.equal(rpc[0].response.message, 'DUPLICATE_EVENT_CONFLICT');
        assert.equal(results[0].error?.code, 'DUPLICATE_EVENT_CONFLICT');
      }
    }
    return {
      runtime,
      mode,
      repair,
      safety_contract_pass: successes.length === 1,
      legacy_double_success: !repair && successes.length === 2,
      results: results.map(result => ({ actor: result.actor, ok: result.ok, error: result.error })),
      winner,
      revision: canonical.revision,
      successes: successes.length,
      rpc,
      timeline,
      retry_ok: retry.ok,
      loser_retry_ok: loserRetry?.ok,
      semantic_convergence: isDeepStrictEqual(economic(local), economic(canonical.state_json)),
      retry_semantic_convergence: isDeepStrictEqual(economic(localAfterRetry), economic(canonical.state_json)),
    };
  } finally {
    release.resolve();
    if (!runtime.disposed) await bounded(mf.dispose());
    runtime.disposed = true;
  }
}

if (!process.argv.includes('--run-local')) {
  console.log('Explicit opt-in required: --run-local (disposable local Docker PostgreSQL + workerd only)');
} else {
  const bundle = await build({
    entryPoints: [repo + '/workers/noema/scripts/settlement-outcome-http-fixture.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
  });
  const evidence = {
    schema: 'settlement-outcome-http/v1',
    setup: 'synthetic economic state, not full gameplay',
    sql_concurrency: 'serialized SQL with overlapping HTTP/RPC delivery',
    fixtures: [],
    scenarios: [],
  };
  for (const repair of (legacyRed ? [false] : [false, true])) {
    const pg = await disposablePostgres({ repair });
    const fixture = { container: pg.name, disposed: false };
    evidence.fixtures.push(fixture);
    try {
      for (const mode of ['sequential-ab', 'overlap-ab', 'overlap-ba',
        ...(repair ? ['pending-accept-head-unavailable', 'pending-reject-head-unavailable',
          'pending-look-accept-head-unavailable', 'pending-look-reject-head-unavailable',
          'ack-loss-readable', 'ack-loss-unavailable', 'pending-runtime-interruption'] : [])]) {
        evidence.scenarios.push(await scenario(pg, bundle.outputFiles[0].text, mode, repair));
      }
    } finally {
      pg.cleanup();
      fixture.disposed = true;
    }
  }
  console.log(JSON.stringify(evidence, null, 2));
}
