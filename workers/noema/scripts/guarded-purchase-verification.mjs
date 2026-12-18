// Disposable Workerd + PostgreSQL qualification. Invoked by the existing native CI pass.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cp, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as AdapterResponse } from 'miniflare';

const [portText, database] = process.argv.slice(2);
const port = Number(portText);
const pgModule = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
assert.match(database ?? '', /^noema_receipt_test(?:_[a-z0-9]+)?$/);
assert.ok(isAbsolute(pgModule));
const { Pool } = createRequire(import.meta.url)(pgModule);
const root = fileURLToPath(new URL('../', import.meta.url));
const world = 'test.hosted-canonical.fixture-genesis-' + randomBytes(5).toString('hex');
const genesis = 'fixture.genesis.a';
const alternate = 'fixture.genesis.b';
const adapterTarget = 'guarded-purchase-fixture.invalid';
const seal = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';
const options = { host: '127.0.0.1', port, database, user: 'postgres', statement_timeout: 10000 };
const pool = new Pool(options);
const rpcPool = new Pool({ ...options, options: '-c role=service_role' });
const tmp = await mkdtemp(join(tmpdir(), 'noema-guarded-purchase-'));
const bundle = join(tmp, 'guarded.mjs');
const guardedRpc = 'fixture_commit_guarded_purchase';
const batchRpc = 'fixture_commit_tempo_batch';
const lookupRpc = 'fixture_lookup_tempo_slot';
const ackRpc = 'fixture_lookup_tempo_batch_ack';
const recoveryRpc = 'fixture_lookup_tempo_batch_recovery';
const jsonParams = new Set(['p_events', 'p_state_json', 'p_outcome', 'p_delta_patch', 'p_peer_receipts', 'p_primary', 'p_peers', 'p_refusals']);
const rpcNames = new Set(['noema_commit_canonical_settlement', 'noema_commit_command_settlement',
  'noema_get_command_settlement', guardedRpc, batchRpc, lookupRpc, ackRpc, recoveryRpc]);
const guardedKeys = new Set(['p_settlement_id', 'p_world_id', 'p_expected_revision', 'p_expected_sequence',
  'p_writer_generation', 'p_genesis_id', 'p_state_json', 'p_canonical_state_json', 'p_state_digest', 'p_events',
  'p_actor_id', 'p_idempotency_key', 'p_intent_digest', 'p_outcome']);
const headMeta = 'world_id,sequence,cycle,genesis_id,status,settlement_health,updated_at,revision,ledger_head_event_id,state_digest,writer_generation,ledger_head_digest';
const projections = new Set([headMeta, headMeta + ',state_json', 'revision,writer_generation,sequence,ledger_head_digest']);
const phases = [];
const guardedTokens = new Set();
const compactSignedToken = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}/;
const fingerprint = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
let runtime;
let actualBlock = false;
let lostReply = false;
let lostLookup = false;
let droppedBatchFingerprint;
let batchCommitAttempts = 0;
let batchAckProbes = 0;
let outageBatchAttempts = 0;
let outageRecoveryReads = 0;
let outagePayloadHash;
let allowRecovery = false;

function reply(value, status = 200) {
  return new AdapterResponse(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

async function race(query, params) {
  const replacing = await pool.connect();
  const buyer = await rpcPool.connect();
  let pending;
  try {
    await replacing.query('BEGIN');
    const updated = await replacing.query('UPDATE public.noema_world_heads SET genesis_id=$2 WHERE world_id=$1',
      [world, alternate]);
    assert.equal(updated.rowCount, 1);
    pending = buyer.query(query, params).then(result => ({ result }), error => ({ error }));
    for (let i = 0; i < 100; i++) {
      const check = await pool.query('SELECT pg_blocking_pids($1) AS blockers', [buyer.processID]);
      if (check.rows[0].blockers.includes(replacing.processID)) {
        actualBlock = true;
        break;
      }
      await delay(20);
    }
    assert.equal(actualBlock, true, 'the purchase must wait on the replacing PostgreSQL session');
    await replacing.query('COMMIT');
    const { result, error } = await pending;
    if (error) throw error;
    return result;
  } finally {
    await replacing.query('ROLLBACK');
    await pending;
    buyer.release();
    replacing.release();
  }
}

async function route(request) {
  const url = new URL(request.url);
  assert.equal(url.hostname, adapterTarget);
  if (request.method === 'GET' && url.pathname === '/rest/v1/noema_world_heads') {
    assert.equal(url.searchParams.get('world_id'), 'eq.' + world);
    const projection = url.searchParams.get('select');
    assert.ok(projections.has(projection));
    const heads = await pool.query(
      `SELECT row_to_json(h) AS head FROM (SELECT ${projection} FROM public.noema_world_heads WHERE world_id=$1) h`, [world],
    );
    return reply(heads.rows.map(row => row.head));
  }
  if (request.method !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return reply({ code: 'UNSUPPORTED_ROUTE' }, 404);
  const rpc = url.pathname.slice('/rest/v1/rpc/'.length);
  assert.ok(rpcNames.has(rpc));
  const raw = await request.text();
  const body = JSON.parse(raw);
  const alarmBatch = body.p_primary?.idempotency_key === 'tempo-alarm-fill';
  const outageBatch = body.p_primary?.idempotency_key === 'tempo-proof-outage';
  if (outageBatch && rpc === batchRpc) outageBatchAttempts += 1;
  if (outageBatch && rpc === ackRpc) return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  if (outageBatch && rpc === recoveryRpc) {
    outageRecoveryReads += 1;
    assert.equal(fingerprint(raw), outagePayloadHash, 'recovery changed original batch input');
    if (!allowRecovery) return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (alarmBatch && rpc === batchRpc) batchCommitAttempts += 1;
  if (alarmBatch && rpc === ackRpc) {
    batchAckProbes += 1;
    assert.equal(fingerprint(raw), droppedBatchFingerprint, 'batch ACK probe changed original request bytes');
  }
  assert.equal(body.p_world_id, world);
  if (rpc === batchRpc) {
    const payload = JSON.stringify(body);
    assert.ok(!compactSignedToken.test(payload) && [...guardedTokens].every(token => !payload.includes(token)),
      'batch escaped private quote storage');
  }
  if (rpc === 'noema_get_command_settlement' && lostLookup && body.p_idempotency_key === 'guarded-buy') {
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  const guarded = rpc === guardedRpc;
  const keys = Object.keys(body).filter(key => !guarded || guardedKeys.has(key));
  if (guarded) {
    assert.deepEqual(new Set(keys), guardedKeys);
    assert.equal(body.p_force_checkpoint, true);
    assert.equal(body.p_allow_bootstrap, false);
  }
  assert.ok(keys.every(key => /^[a-z][a-z0-9_]+$/.test(key)));
  const args = keys.map(key => jsonParams.has(key) && body[key] !== null ? JSON.stringify(body[key]) : body[key]);
  const named = keys.map((key, index) => `${key} => $${index + 1}`).join(',');
  const target = guarded ? 'fixture_purchase.commit_guarded'
    : rpc === batchRpc ? 'fixture_tempo.commit_tempo_batch'
      : rpc === lookupRpc ? 'fixture_tempo.lookup_tempo_slot'
        : rpc === ackRpc ? 'fixture_tempo.lookup_tempo_batch_ack'
          : rpc === recoveryRpc ? 'fixture_tempo.lookup_tempo_batch_recovery' : 'public.' + rpc;
  const sql = `SELECT ${target}(${named}) AS reply`;
  let result;
  try {
    const batchRace = rpc === batchRpc && body.p_primary?.idempotency_key === 'tempo-race';
    result = (guarded && body.p_idempotency_key === 'guarded-race') || batchRace
      ? await race(sql, args)
      : await rpcPool.query(sql, args);
  } catch (error) {
    phases.push({ rpc, key: body.p_primary?.idempotency_key ?? body.p_idempotency_key, error: error.message });
    return reply({ code: error.code, message: error.message }, 409);
  }
  const outcome = result.rows[0].reply;
  if (outageBatch && rpc === batchRpc && outcome.ok && !outcome.idempotent) {
    assert.equal(outageBatchAttempts, 1);
    outagePayloadHash = fingerprint(raw);
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (alarmBatch && rpc === batchRpc && outcome.ok && !outcome.idempotent) {
    assert.equal(batchCommitAttempts, 1);
    droppedBatchFingerprint = fingerprint(raw);
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (guarded && body.p_idempotency_key === 'guarded-buy' && outcome.ok && !outcome.idempotent) {
    lostReply = true;
    lostLookup = true;
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  return reply(outcome);
}

async function main() {
  for (const sql of ['guarded_purchase.sql', 'tempo_batch.sql']) {
    await pool.query(await readFile(new URL('../../../supabase/tests/guarded_purchase/' + sql, import.meta.url), 'utf8'));
  }
  const overlay = ['actions.ts', 'mini-chamber.ts', 'world-do.ts', 'world-actions.ts', 'settle.ts', 'types.ts', 'index.ts',
    'actions/model.ts', 'world-actions/events.ts', 'world-actions/observation.ts', 'world-action-trade.ts'];
  await mkdir(join(tmp, 'src'));
  await Promise.all(overlay.map(async file => {
    const target = join(tmp, 'src', file);
    await mkdir(dirname(target), { recursive: true });
    await cp(join(root, 'src', file), target);
  }));
  execFileSync('patch', ['-p1', '--batch', '--forward', '--fuzz=0', '-i', fileURLToPath(new URL('./guarded-purchase-overlay.patch', import.meta.url))],
    { cwd: tmp, stdio: 'pipe' });
  await build({
    entryPoints: [join(root, 'src/index.ts')], outfile: bundle, format: 'esm', platform: 'node',
    target: 'es2022', bundle: true, external: ['cloudflare:*'],
    plugins: [{ name: 'isolated-guard-overlay', setup(context) {
      context.onResolve({ filter: /^\.\/fixture-(?:purchase-quote|tempo-receipt)$/ }, ({ path }) =>
        ({ path: join(tmp, 'src', path.slice(2) + '.ts') }));
      context.onLoad({ filter: /player-tempo-catalog\.1\.0\.json$/ }, async ({ path }) => {
        assert.equal(dirname(path), join(root, 'src'));
        const catalog = JSON.parse(await readFile(path, 'utf8'));
        const observed = catalog.modes.find(mode => mode.mode === 'OBSERVED_LIVE');
        observed.collect_window_ms = 4000;
        observed.presentation_hold_ms = 200;
        return { contents: JSON.stringify(catalog), loader: 'json', resolveDir: dirname(path) };
      });
      context.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        const file = relative(join(root, 'src'), path).split(sep).join('/');
        if (dirname(path) === join(tmp, 'src') && basename(path).startsWith('fixture-')) {
          return { contents: await readFile(path, 'utf8'), loader: 'ts', resolveDir: join(root, 'src') };
        }
        if (overlay.includes(file)) {
          return { contents: await readFile(join(tmp, 'src', file), 'utf8'), loader: 'ts', resolveDir: dirname(path) };
        }
        return undefined;
      });
    } }],
  });
  runtime = new Miniflare(convertV4MiniflareOptions({
    name: 'guarded-purchase', modules: true, rootPath: tmp, scriptPath: bundle, host: '127.0.0.1', port: 0, cf: false,
    compatibilityDate: '2026-08-01', compatibilityFlags: ['nodejs_compat'],
    durableObjects: { WORLD_DO: { className: 'NoemaWorldDO', useSQLite: true } },
    bindings: {
      DEFAULT_WORLD_ID: world, NOEMA_ENV: 'local', NOEMA_PROTOCOL_VERSION: '1',
      TOKEN_SIGNING_SECRET: randomBytes(32).toString('hex'), NOEMA_COMMAND_RECEIPTS: '1',
      FIXTURE_PURCHASE_QUOTE_SECRET: randomBytes(32).toString('hex'),
      SUPABASE_URL: 'https://' + adapterTarget, SUPABASE_SERVICE_ROLE_KEY: 'local-adapter',
      NOEMA_ALLOW_PROD_BOOTSTRAP: '1',
    },
    outboundService: route,
  }));
  const url = await runtime.ready;
  async function post(path, body, token) {
    const response = await runtime.dispatchFetch(new URL(path, url), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-noema-seal': seal,
        ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    if (path === '/v1/command' && body.arguments?.fixture_quote_request !== undefined) {
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    return response.json();
  }
  const credentials = await Promise.all(Array.from({ length: 6 }, async (_, i) => {
    const handle = i === 5 ? 'receipt-0-rival' : 'receipt-' + i;
    const token = await post('/v1/auth/dev-token', { handle, controller_type: 'agent' });
    assert.equal(typeof token.access_token, 'string');
    return token;
  }));
  const tokens = credentials.map(credential => credential.access_token);
  const send = (i, command, key, args = {}) => post('/v1/command',
    { request_id: key, idempotency_key: key, command, arguments: args }, tokens[i]);
  const accept = async (...params) => {
    const result = await send(...params);
    assert.equal(result.ok, true, `${params[2]}: ${JSON.stringify(result.error)}`);
    return result;
  };
  const head = async () => (await pool.query(
    'SELECT genesis_id, revision::integer, sequence, state_json FROM public.noema_world_heads WHERE world_id=$1', [world],
  )).rows[0];

  for (let i = 0; i < tokens.length; i++) await accept(i, 'ENTER_WORLD', 'enter');
  const seller = 0;
  const buyer = 1;
  const sellerId = 'player.receipt-0';
  const buyerId = 'player.receipt-1';
  await accept(seller, 'HARVEST', 'harvest', { entity_id: 'entity.acceptance-source', amount: 6 });
  const construction = await accept(seller, 'BUILD', 'build', { operation: 'CONSTRUCT', class: 'barter_stall' });
  const stall = construction.events.find(event => event.event_type === 'ENTITY_CREATE' && event.payload.owner_id === sellerId)?.payload.entity_id;
  assert.equal(typeof stall, 'string');
  for (let i = 0; i < tokens.length; i++) await accept(i, 'WAIT', 'commission');
  const asset = { kind: 'LOT', material: 'SALVAGE_COMPOSITE', grade: 'SOUND', amount: 1 };
  const price = { kind: 'RESOURCE', resource: 'energy', amount: 1 };
  await accept(seller, 'TRADE', 'stock', { phase: 'stock', stall_id: stall, asset });
  const listing = (await accept(seller, 'TRADE', 'list', {
    phase: 'list', stall_id: stall, offer_asset: asset, ask_asset: price, max_fills: 1,
  })).observation.shop_listings.find(row => row.stall_id === stall);
  assert.ok(listing);
  const observed = (await accept(buyer, 'OBSERVE', 'quote')).observation;
  const before = await head();
  assert.equal(before.genesis_id, genesis);
  assert.equal(observed.sequence, before.sequence);
  const quote = async (purchaseKey) => {
    const response = await accept(buyer, 'OBSERVE', 'quote-authenticated', {
      observation_schema: 'noema.hosted-observation/1',
      fixture_quote_request: {
        listing_id: listing.listing_id, purchase_key: purchaseKey,
        energy_floor: observed.budgets.energy - 1, compute_floor: 0,
      },
    });
    assert.equal(response.observation.sequence, before.sequence);
    assert.equal(typeof response.fixture_purchase_quote, 'string');
    return { phase: 'fulfill', listing_id: listing.listing_id, fixture_purchase_guard: response.fixture_purchase_quote };
  };
  const raceIntent = await quote('guarded-race');
  const forged = await send(buyer, 'TRADE', 'different-key', raceIntent);
  assert.equal(forged.error?.code, 'FIXTURE_PURCHASE_QUOTE_INVALID');
  const counts = async () => (await pool.query(
    'SELECT (SELECT count(*)::integer FROM public.noema_settled_events WHERE world_id=$1) AS events,'
    + ' (SELECT count(*)::integer FROM public.noema_command_settlements WHERE world_id=$1) AS receipts,'
    + ' (SELECT count(*)::integer FROM fixture_purchase.origins WHERE settlement_id IN'
    + ' (SELECT settlement_id FROM public.noema_command_settlements WHERE world_id=$1)) AS origins', [world],
  )).rows[0];
  const beforeRace = await counts();
  const raced = await send(buyer, 'TRADE', 'guarded-race', raceIntent);
  assert.equal(raced.error?.code, 'STALE_GENESIS', JSON.stringify({ raced, phases }));
  assert.equal(actualBlock, true);
  assert.deepEqual(await head(), { ...before, genesis_id: alternate });
  const afterRace = await counts();
  assert.deepEqual(afterRace, beforeRace);
  assert.equal(afterRace.origins, 0);
  assert.equal((await pool.query('SELECT 1 FROM public.noema_command_settlements WHERE world_id=$1 AND idempotency_key=$2',
    [world, 'guarded-race'])).rowCount, 0);
  await pool.query('UPDATE public.noema_world_heads SET genesis_id=$2 WHERE world_id=$1', [world, genesis]);

  const intent = await quote('guarded-buy');
  const first = await send(buyer, 'TRADE', 'guarded-buy', intent);
  assert.equal(first.error?.code, 'SETTLEMENT_UNCERTAIN', JSON.stringify({ first, phases }));
  assert.equal(lostReply, true);
  const afterBuy = await counts();
  assert.equal(afterBuy.receipts, afterRace.receipts + 1);
  assert.ok(afterBuy.events > afterRace.events);
  assert.equal(afterBuy.origins, 1);
  const committed = (await pool.query('SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND idempotency_key=$2',
    [world, 'guarded-buy'])).rows[0].outcome;
  assert.deepEqual(committed.events.filter(event => event.event_type === 'RESOURCE_TRANSFER')
    .map(({ payload }) => [payload.from_id, payload.to_id, payload.resource, payload.amount]),
  [[buyerId, stall, 'energy', 1], [stall, buyerId, 'storage', 1]]);
  await accept(seller, 'TRADE', 'withdraw', { phase: 'withdraw', stall_id: stall, asset: price });
  const afterWithdrawal = await head();
  const countsAfterWithdrawal = await counts();
  await runtime.unsafeEvictDurableObject('guarded-purchase', 'NoemaWorldDO', { name: world, webSockets: 'close' });
  assert.equal((await send(buyer, 'TRADE', 'guarded-buy', intent)).error?.code, 'SETTLEMENT_UNCERTAIN');
  lostLookup = false;
  assert.deepEqual(await accept(buyer, 'TRADE', 'guarded-buy', intent), committed);
  assert.deepEqual(await head(), afterWithdrawal);
  assert.deepEqual(await counts(), countsAfterWithdrawal);
  console.log('SIGNED_QUOTED_PURCHASE_POSTGRES_OK', JSON.stringify({
    beforeRevision: before.revision, afterWithdrawalRevision: afterWithdrawal.revision, afterRace, afterBuy, countsAfterWithdrawal,
  }));
  // Prepare two distinct fills before pinning. The ordinary signed MOVE
  // below checkpoints the pin through normal settlement.
  await accept(seller, 'HARVEST', 'tempo-stock-source', { entity_id: 'entity.acceptance-source', amount: 4 });
  await accept(seller, 'TRADE', 'tempo-stock', { phase: 'stock', stall_id: stall, asset: { ...asset, amount: 4 } });
  const tempoListing = async key => (await accept(seller, 'TRADE', key, {
    phase: 'list', stall_id: stall, offer_asset: asset, ask_asset: price, max_fills: 1,
  })).observation.shop_listings;
  const [one] = await tempoListing('tempo-list-one');
  const two = (await tempoListing('tempo-list-two')).find(listing => listing.listing_id !== one.listing_id);
  assert.ok(two);
  const three = (await tempoListing('tempo-list-three')).find(listing =>
    listing.listing_id !== one.listing_id && listing.listing_id !== two.listing_id);
  assert.ok(three);
  const four = (await tempoListing('tempo-list-four')).find(listing =>
    ![one, two, three].some(previous => listing.listing_id === previous.listing_id));
  assert.ok(four);
  const silica = { ...asset, material: 'SILICA_CELL' };
  await accept(2, 'HARVEST', 'orin-craft-salvage', { entity_id: 'entity.acceptance-source', amount: 1 });
  for (let i = 0; i < 2; i++) {
    await accept(2, 'MOVE', 'orin-survey-east-' + i, { direction: 'east' });
    await accept(2, 'MOVE', 'orin-survey-west-' + i, { direction: 'west' });
  }
  for (const actor of [3, 4, 5]) await accept(actor, 'MOVE', 'market-arrival', { direction: 'north' });
  const suppliers = [];
  for (const [actor, suffix] of [[3, 'a'], [4, 'b']]) {
    const id = 'entity.fixture-silica-stall-' + suffix;
    await accept(actor, 'HARVEST', 'silica-stock', { entity_id: 'entity.fixture-silica-source', amount: 1 });
    await accept(actor, 'TRADE', 'supplier-stock', { phase: 'stock', stall_id: id, asset: silica });
    const response = await accept(actor, 'TRADE', 'supplier-listing', {
      phase: 'list', stall_id: id, offer_asset: silica, ask_asset: price, max_fills: 1,
    });
    const offer = response.observation.shop_listings.find(row => row.stall_id === id);
    assert.equal(offer?.owner_id, credentials[actor].player_id);
    suppliers.push(offer);
  }
  const namespace = await runtime.getDurableObjectNamespace('WORLD_DO', 'guarded-purchase');
  const operator = async (args) => {
    const response = await namespace.get(namespace.idFromName(world)).fetch('https://do/admin-tempo', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args),
    });
    return response.json();
  };
  const evictGuardedWorld = () => runtime.unsafeEvictDurableObject(
    'guarded-purchase', 'NoemaWorldDO', { name: world, webSockets: 'close' },
  );
  const pinned = await operator({ action: 'pin', mode: 'STEP_TEST', reason: 'disposable guarded batch fixture' });
  assert.equal(pinned.ok, true, JSON.stringify(pinned));
  await accept(seller, 'MOVE', 'tempo-checkpoint-pin', { direction: 'east' });
  const checkpoint = await operator({ action: 'step' });
  assert.equal(checkpoint.ok, true, JSON.stringify(checkpoint));
  await evictGuardedWorld();
  const batchBefore = await head();
  assert.equal(batchBefore.state_json.player_tempo.mode, 'STEP_TEST');
  assert.deepEqual(batchBefore.state_json.player_tempo.accepted, []);

  async function queuedQuote(actor, listing, key) {
    const reported = await accept(actor, 'OBSERVE', 'observe-' + key, {
      observation_schema: 'noema.hosted-observation/1',
      fixture_quote_request: {
        listing_id: listing.listing_id, purchase_key: key, energy_floor: 0, compute_floor: 0,
      },
    });
    assert.equal(typeof reported.fixture_purchase_quote, 'string');
    guardedTokens.add(reported.fixture_purchase_quote);
    return {
      world_id: world, protocol_version: '1', command: 'TRADE', request_id: key, idempotency_key: key,
      arguments: {
        phase: 'fulfill', listing_id: listing.listing_id, fixture_purchase_guard: reported.fixture_purchase_quote,
      },
    };
  }
  const queue = (actor, envelope) => post('/v1/command', envelope, tokens[actor]);
  const slot = (actor, envelope) => post('/v1/fixture/tempo-receipt', { genesis_id: genesis, original: envelope }, tokens[actor]);
  const readyOne = await queuedQuote(buyer, one, 'tempo-fills');
  const readyTwo = await queuedQuote(2, one, 'tempo-refused');
  assert.equal((await queue(buyer, readyOne)).settled, false);
  await evictGuardedWorld();
  assert.equal((await queue(2, readyTwo)).settled, false);
  assert.equal((await slot(2, readyTwo)).status, 'unresolved');
  const orinDb = join(tmp, 'orin-refused.sqlite');
  const orinReceipt = (operation, purchaseKey) => new Promise((resolve, reject) => {
    // Keep the Node event loop serving the Writer adapter during Python HTTP.
    const child = spawn('python3', [fileURLToPath(new URL('./orin-refusal/tempo-orin-refusal.py', import.meta.url)), operation],
      { stdio: ['pipe', 'pipe', 'pipe'] });
    const output = [];
    let outputBytes = 0;
    let diagnostic = '';
    child.stdout.on('data', part => {
      outputBytes += part.length;
      if (outputBytes > 4096) {
        child.kill();
        reject(new Error('Python terminal receipt exceeded its output limit'));
        return;
      }
      output.push(part);
    });
    child.stderr.on('data', part => {
      diagnostic = (diagnostic + part.toString('ascii').slice(0, 200)).slice(0, 200);
    });
    const timer = setTimeout(() => child.kill(), 12_000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        const reason = diagnostic.trim();
        const detail = /^[A-Za-z][A-Za-z ]{0,130}$/.test(reason) ? `: ${reason}` : '';
        return reject(new Error(`Python terminal receipt step ${operation} exited ${code}${detail}`));
      }
      const raw = Buffer.concat(output).toString();
      if ([seal, ...tokens, ...guardedTokens].some(secret => secret && raw.includes(secret))
          || compactSignedToken.test(raw)) {
        return reject(new Error('Python terminal receipt output contains private transport material'));
      }
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error('Python terminal receipt returned invalid JSON')); }
    });
    child.stdin.on('error', error => { clearTimeout(timer); reject(error); });
    child.stdin.end(JSON.stringify({
      db: orinDb, url: url.toString(), access_token: tokens[2], seal,
      expected_scope: {
        player_id: credentials[2].player_id, controller_id: credentials[2].controller_id,
        world_id: world, genesis_id: genesis,
      },
      purchase_key: purchaseKey, foreign_access_token: tokens[buyer],
    }) + '\n');
  });
  const closed = await operator({ action: 'step' });
  assert.equal(closed.ok, true, JSON.stringify({ closed, phases }));
  const batchAfter = await head();
  assert.equal(batchAfter.revision, batchBefore.revision + 1);
  assert.equal(batchAfter.state_json.stalls[stall].listings.find(listing => listing.listing_id === one.listing_id).fills_remaining, 0);
  assert.ok([...guardedTokens].every(token => !JSON.stringify(batchAfter.state_json).includes(token)), 'persisted state includes a quote');
  await evictGuardedWorld();
  const acceptedSlot = await slot(buyer, readyOne);
  assert.equal(acceptedSlot.status, 'found');
  assert.equal(acceptedSlot.outcome.events.filter(event => event.event_type === 'RESOURCE_TRANSFER').length, 2);
  const refusedSlot = await slot(2, readyTwo);
  assert.deepEqual(refusedSlot, {
    status: 'refused', reason: 'NOT_FOUND', revision: batchAfter.revision, sequence: batchAfter.sequence,
  });
  assert.deepEqual(await slot(buyer, readyTwo), { status: 'unresolved' });
  assert.equal((await pool.query(
    'SELECT 1 FROM public.noema_command_settlements WHERE world_id=$1 AND idempotency_key=$2', [world, 'tempo-refused'],
  )).rowCount, 0);
  assert.equal(fingerprint(await head()), fingerprint(batchAfter));
  await accept(2, 'MOVE', 'orin-market-arrival', { direction: 'north' });
  assert.equal((await operator({ action: 'step' })).ok, true);
  const firstPlan = await orinReceipt('prepare');
  const firstSupplier = suppliers.find(supplier => supplier.listing_id === firstPlan.listing_id);
  assert.ok(firstSupplier);
  assert.ok(credentials[5].agent_id < credentials[2].agent_id, 'rival must precede Orin in the canonical tempo order');
  const competing = await queuedQuote(5, firstSupplier, 'tempo-orin-rival');
  assert.equal((await queue(5, competing)).settled, false);
  assert.deepEqual(await orinReceipt('submit', firstPlan.purchase_key), { state: 'unresolved', witness: null });
  assert.equal((await operator({ action: 'step' })).ok, true);
  const refusedHead = await head();
  await evictGuardedWorld();
  const terminal = { state: 'refused', reason: 'NOT_FOUND', revision: refusedHead.revision, sequence: refusedHead.sequence };
  assert.deepEqual(await orinReceipt('foreign', firstPlan.purchase_key), { status: 'unresolved' });
  assert.deepEqual(await orinReceipt('recover', firstPlan.purchase_key), terminal);
  assert.deepEqual(await orinReceipt('cold', firstPlan.purchase_key), { ...terminal, purchase_key: firstPlan.purchase_key });
  assert.equal((await slot(5, competing)).status, 'found');
  assert.equal((await pool.query(
    'SELECT 1 FROM public.noema_command_settlements WHERE world_id=$1 AND idempotency_key=$2', [world, firstPlan.purchase_key],
  )).rowCount, 0);
  assert.equal(fingerprint(await head()), fingerprint(refusedHead));
  console.log('ORIN_HOSTED_TERMINAL_REFUSAL_OK', JSON.stringify({
    revision: terminal.revision, sequence: terminal.sequence,
  }));
  const secondPlan = await orinReceipt('replan', firstPlan.purchase_key);
  const secondSupplier = suppliers.find(supplier => supplier.listing_id === secondPlan.listing_id);
  assert.ok(secondSupplier);
  assert.notEqual(secondPlan.purchase_key, firstPlan.purchase_key);
  assert.notEqual(secondSupplier.stall_id, firstSupplier.stall_id);
  assert.notEqual(secondSupplier.owner_id, firstSupplier.owner_id);
  assert.deepEqual(await orinReceipt('submit', secondPlan.purchase_key), { state: 'unresolved', witness: null });
  assert.equal((await operator({ action: 'step' })).ok, true);
  const replannedHead = await head();
  assert.equal(replannedHead.revision, refusedHead.revision + 1);
  await evictGuardedWorld();
  const replanned = await orinReceipt('prove', secondPlan.purchase_key);
  assert.equal(replanned.state, 'settled');
  const { outcome } = (await pool.query(
    'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND idempotency_key=$2',
    [world, secondPlan.purchase_key],
  )).rows[0];
  assert.deepEqual(outcome.events.filter(event => event.event_type === 'RESOURCE_TRANSFER')
    .map(({ payload }) => [payload.from_id, payload.to_id, payload.resource, payload.amount]),
  [[credentials[2].player_id, secondSupplier.stall_id, 'energy', 1],
    [secondSupplier.stall_id, credentials[2].player_id, 'storage', 1]]);
  assert.equal(fingerprint(await head()), fingerprint(replannedHead));
  console.log('ORIN_HOSTED_AUTONOMOUS_SUPPLIER_RECOVERY_OK', JSON.stringify({
    refusedRevision: terminal.revision, settledRevision: replannedHead.revision, distinctSuppliers: 2,
  }));
  const orinPlayer = credentials[2].player_id;
  const ordinaryReceipt = async key => {
    const { rows } = await pool.query(
      'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, orinPlayer, key],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].outcome?.ok, true);
    assert.equal(rows[0].outcome?.settled, true);
    return rows[0].outcome;
  };
  const { craft_key: craftKey } = await orinReceipt('craft', secondPlan.purchase_key);
  assert.equal((await operator({ action: 'step' })).ok, true);
  const craftedHead = await head();
  assert.equal(craftedHead.revision, replannedHead.revision + 1);
  const craftReceipt = await ordinaryReceipt(craftKey);
  const crafted = craftReceipt.events.filter(event => event.event_type === 'ENTITY_CREATE'
    && event.payload.properties?.archetype === 'power_cell');
  assert.equal(crafted.length, 1);
  const cellId = crafted[0].payload.entity_id;
  assert.equal(craftedHead.state_json.items[cellId].archetype, 'power_cell');
  assert.equal(craftedHead.state_json.items[cellId].owner_id, orinPlayer);
  const debit = craftReceipt.events.find(event => event.event_type === 'BUDGET_CONSUMED'
    && event.payload.reason === 'CRAFT');
  assert.equal(debit?.payload.cost_paid.energy, 4);
  assert.equal(debit?.payload.cost_paid.compute, 1);
  const chargedEnergy = craftedHead.state_json.players[orinPlayer].budgets.energy;
  assert.equal(chargedEnergy, replannedHead.state_json.players[orinPlayer].budgets.energy - 4);
  assert.ok(chargedEnergy <= 68, 'full discharge must fit under the canonical cap');
  await evictGuardedWorld();
  assert.deepEqual(await orinReceipt('check-craft-closed', secondPlan.purchase_key), { ready: false });
  const exactCommit = (key, args) => ({
    world_id: world, protocol_version: '1', command: 'COMMIT',
    request_id: key, idempotency_key: key, arguments: args,
  });
  const craftWire = exactCommit(craftKey, { operation: 'CRAFT', recipe_id: 'power_cell' });
  assert.deepEqual(await queue(2, craftWire), craftReceipt);
  assert.equal(fingerprint(await head()), fingerprint(craftedHead));
  const useWire = exactCommit('tempo-orin-discharge', { operation: 'USE_ITEM', item_id: cellId });
  assert.equal((await queue(2, useWire)).settled, false);
  assert.equal((await operator({ action: 'step' })).ok, true);
  const dischargeHead = await head();
  assert.equal(dischargeHead.revision, craftedHead.revision + 1);
  const dischargeReceipt = await ordinaryReceipt(useWire.idempotency_key);
  const depleted = dischargeReceipt.events.filter(event => event.event_type === 'ENTITY_UPDATE'
    && event.payload.entity_id === cellId);
  assert.equal(depleted.length, 1);
  assert.equal(depleted[0].payload.set.archetype, 'depleted_cell');
  assert.equal(depleted[0].payload.set.condition, 0);
  assert.equal(dischargeHead.state_json.items[cellId].archetype, 'depleted_cell');
  assert.equal(dischargeHead.state_json.items[cellId].owner_id, orinPlayer);
  const energyGain = dischargeHead.state_json.players[orinPlayer].budgets.energy - chargedEnergy;
  assert.equal(energyGain, 12);
  await evictGuardedWorld();
  assert.deepEqual(await queue(2, useWire), dischargeReceipt);
  assert.deepEqual(await orinReceipt('check-craft-closed', secondPlan.purchase_key), { ready: false });
  assert.equal(fingerprint(await head()), fingerprint(dischargeHead));
  console.log('ORIN_HOSTED_POWER_CELL_PRODUCTION_OK', JSON.stringify({
    craftRevision: craftedHead.revision, dischargeRevision: dischargeHead.revision, energyGain,
  }));

  const expiring = await queuedQuote(buyer, two, 'tempo-expiring');
  assert.equal((await queue(buyer, expiring)).settled, false);
  const afterQuoteDeadline = Date.now() + 16_000;
  const expiredBatch = await operator({ action: 'step', now: afterQuoteDeadline });
  assert.equal(expiredBatch.ok, true, JSON.stringify({ expiredBatch, phases }));
  const closedExpiry = await head();
  assert.equal(closedExpiry.revision, dischargeHead.revision + 1);
  assert.equal(closedExpiry.sequence, dischargeHead.sequence + 1);
  assert.equal(closedExpiry.state_json.players[buyerId].budgets.energy, dischargeHead.state_json.players[buyerId].budgets.energy);
  assert.deepEqual(await slot(buyer, expiring), {
    status: 'refused', reason: 'FIXTURE_PURCHASE_RESOLVE_REFUSED', revision: closedExpiry.revision, sequence: closedExpiry.sequence,
  });
  assert.equal((await pool.query(
    'SELECT 1 FROM public.noema_command_settlements WHERE world_id=$1 AND idempotency_key=$2', [world, 'tempo-expiring'],
  )).rowCount, 0);
  await delay(Math.max(0, afterQuoteDeadline - Date.now()) + 20);
  await evictGuardedWorld();
  async function awaitSignal(label, condition) {
    const deadline = Date.now() + 12_000;
    while (!await condition()) {
      assert.ok(Date.now() < deadline, `timed out waiting for ${label}`);
      await delay(50);
    }
  }
  const live = await operator({ action: 'mode', mode: 'OBSERVED_LIVE', reason: 'disposable real alarm fixture' });
  assert.equal(live.ok, true, JSON.stringify(live));
  await accept(seller, 'MOVE', 'checkpoint-observed-mode', { direction: 'west' });
  await awaitSignal('ordinary mode checkpoint', async () => (await head()).revision === closedExpiry.revision + 1);
  const beforeAlarmBatch = await head();
  assert.equal(beforeAlarmBatch.state_json.player_tempo.mode, 'OBSERVED_LIVE');
  await delay(Math.max(0, beforeAlarmBatch.state_json.player_tempo.presentation_not_before_ms - Date.now()) + 20);
  const alarmPurchase = await queuedQuote(buyer, two, 'tempo-alarm-fill');
  const pending = await queue(buyer, alarmPurchase);
  assert.equal(pending.settled, false, JSON.stringify(pending.error));
  assert.equal((await head()).revision, beforeAlarmBatch.revision);
  // No DO or gateway requests can help freeze the batch. Poll PG only.
  await awaitSignal('alarm batch plus read-only ACK proof', async () =>
    batchAckProbes === 1 && (await head()).revision === beforeAlarmBatch.revision + 1);
  const alarmHead = await head();
  assert.equal(batchCommitAttempts, 1);
  const alarmReceipt = await slot(buyer, alarmPurchase);
  assert.equal(alarmReceipt.status, 'found');
  assert.equal(alarmReceipt.outcome.events.filter(event => event.event_type === 'RESOURCE_TRANSFER').length, 2);
  assert.equal(alarmHead.state_json.players[buyerId].budgets.energy, beforeAlarmBatch.state_json.players[buyerId].budgets.energy - 1);
  const afterAlarm = await accept(buyer, 'OBSERVE', 'after-alarm');
  assert.equal(afterAlarm.observation.sequence, alarmHead.sequence);
  await evictGuardedWorld();
  assert.deepEqual(await slot(buyer, alarmPurchase), alarmReceipt);
  assert.equal(fingerprint(await head()), fingerprint(alarmHead));
  assert.equal(batchCommitAttempts, 1);

  await delay(Math.max(0, alarmHead.state_json.player_tempo.presentation_not_before_ms - Date.now()) + 20);
  const outagePurchase = await queuedQuote(buyer, three, 'tempo-proof-outage');
  assert.equal((await queue(buyer, outagePurchase)).settled, false);
  await awaitSignal('lost batch ACK and first unavailable recovery probe', () => outageRecoveryReads >= 1);
  const outageHead = await head();
  assert.equal(outageHead.revision, alarmHead.revision + 1);
  assert.equal(outageBatchAttempts, 1);
  const recoveryState = async () => (await namespace.get(namespace.idFromName(world))
    .fetch('https://do/__fixture/recovery-state')).json();
  assert.equal((await recoveryState()).pending, true);
  const priorReads = outageRecoveryReads;
  await evictGuardedWorld();
  await awaitSignal('recovered journal after eviction while proof is unavailable', () => outageRecoveryReads > priorReads);
  assert.equal((await recoveryState()).pending, true);
  const held = await queue(buyer, outagePurchase);
  assert.equal(held.error?.code, 'SETTLEMENT_UNCERTAIN');
  const heldProjection = await namespace.get(namespace.idFromName(world)).fetch('https://do/watch');
  assert.equal(heldProjection.status, 503);
  assert.equal(outageBatchAttempts, 1);
  assert.equal(fingerprint(await head()), fingerprint(outageHead));

  // Commit a harmless world-name edit as a separate Writer transaction while
  // the Durable Object is held. Its event is linked to the purchased batch.
  const parent = (await pool.query(
    'SELECT writer_generation, state_digest, ledger_head_digest FROM public.noema_world_heads WHERE world_id=$1', [world],
  )).rows[0];
  const newWorldName = 'Fixture head after proof outage';
  const advancedState = { ...outageHead.state_json, sequence: outageHead.sequence + 1, world_name: newWorldName };
  const canonicalJson = value => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  };
  const digest = value => 'sha256:' + createHash('sha256').update(canonicalJson(value)).digest('hex');
  const externalEvent = {
    world_id: world, cycle: advancedState.cycle, sequence: advancedState.sequence,
    event_id: world + '.newer-fixture-head', event_type: 'FIXTURE_WORLD_NAME', payload: { world_name: newWorldName },
    previous_digest: parent.ledger_head_digest,
  };
  const advancedDigest = digest(advancedState);
  const advancedLedger = digest(externalEvent);
  const newer = await rpcPool.query(
    'SELECT public.noema_commit_canonical_settlement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS reply', [
      world + '.newer-fixture-head', world, outageHead.revision, parent.writer_generation, genesis, 'ACTIVE', 'HEALTHY',
      JSON.stringify(advancedState), null, advancedDigest,
      JSON.stringify([{ ...externalEvent, player_id: 'system.fixture', digest: advancedLedger }]), false,
    ],
  );
  assert.equal(newer.rows[0].reply.ok, true);
  allowRecovery = true;
  // Inspect DO storage directly. No command can repair or advance it first.
  await awaitSignal('read-only adoption of a proven newer head', async () => {
    const recovered = await recoveryState();
    return !recovered.pending && recovered.revision === outageHead.revision + 1;
  });
  const recovered = await recoveryState();
  assert.equal(recovered.ledger_head_digest, advancedLedger);
  assert.equal(recovered.state_digest, advancedDigest);
  assert.equal(recovered.world_name, newWorldName);
  assert.equal(recovered.sequence, advancedState.sequence);
  assert.equal(outageBatchAttempts, 1);
  assert.equal((await slot(buyer, outagePurchase)).status, 'found');
  console.log('DURABLE_TEMPO_PROOF_RECOVERY_OK', JSON.stringify({
    purchaseRevision: outageHead.revision, adoptedRevision: recovered.revision,
    purchaseAttempts: outageBatchAttempts, recoveryReads: outageRecoveryReads,
  }));

  const stale = await queuedQuote(buyer, four, 'tempo-race');
  assert.equal((await queue(buyer, stale)).settled, false);
  const beforeBatchRace = await head();
  actualBlock = false;
  await awaitSignal('alarm genesis contention', () =>
    phases.some(phase => phase.rpc === batchRpc && phase.key === 'tempo-race' && phase.error === 'STALE_GENESIS'));
  assert.equal(actualBlock, true);
  assert.equal(fingerprint(await head()), fingerprint({ ...beforeBatchRace, genesis_id: alternate }));
  assert.deepEqual(await slot(2, readyTwo), refusedSlot);
  assert.deepEqual(await slot(buyer, stale), { status: 'unresolved' });
  console.log('SIGNED_TEMPO_ALARM_ACK_POSTGRES_OK', JSON.stringify({
    priorRevision: beforeAlarmBatch.revision, alarmRevision: alarmHead.revision,
    alarmSequence: alarmHead.sequence, batchCommitAttempts, batchAckProbes, staleGenesisBlocked: actualBlock,
  }));
  console.log('SIGNED_TEMPO_BATCH_POSTGRES_OK', JSON.stringify({
    pinnedRevision: batchBefore.revision, purchaseRevision: batchAfter.revision, purchaseSequence: batchAfter.sequence,
    refusedStatus: refusedSlot.status, allRefusalRevision: closedExpiry.revision, staleGenesisBlocked: actualBlock,
  }));
}

try {
  await main();
} finally {
  await runtime?.dispose();
  await Promise.all([pool.end(), rpcPool.end()]);
  await rm(tmp, { recursive: true, force: true });
}

execFileSync(process.execPath, [fileURLToPath(new URL('./annex-commission-verification.mjs', import.meta.url)), portText, database],
  { stdio: 'inherit' });
