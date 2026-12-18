// Disposable Workerd + PostgreSQL qualification. Invoked by the existing native CI pass.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cp, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as AdapterResponse } from 'miniflare';
import { prepareSdkBridge, runSdkProbe, stagePreparedSdk } from './sdk-http-bridge.mjs';
import { verifyCollaboratorRecovery } from './annex-collaborator-recovery-verification.mjs';
import { verifyExecutionLease } from './annex-execution-lease-verification.mjs';
import { verifyRenewalOutbox } from './annex-renewal-outbox-verification.mjs';
import { verifyWorkshopCommission } from './annex-workshop-commission-verification.mjs';

const [portText, database, mode] = process.argv.slice(2);
const port = Number(portText);
const pgModule = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
const workshopOnly = mode === '--workshop-commission' || portText === '--bundle-workshop-only';
const bundleOnly = portText === '--bundle-only' || portText === '--bundle-workshop-only';
const recoveryOnly = mode === '--collaborator-recovery';
const leaseOnly = mode === '--execution-lease';
const renewalOnly = mode === '--renewal-outbox';
assert.ok(mode === undefined || recoveryOnly || leaseOnly || renewalOnly || workshopOnly);
if (!bundleOnly) {
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
  assert.match(database ?? '', /^noema_receipt_test(?:_[a-z0-9]+)?$/);
  assert.ok(isAbsolute(pgModule));
  if (workshopOnly) assert.equal(database, 'noema_receipt_test_workshop');
}
const Pool = bundleOnly ? null : createRequire(import.meta.url)(pgModule).Pool;
const root = process.env.NOEMA_FIXTURE_WORKER_ROOT ?? fileURLToPath(new URL('../', import.meta.url));
const world = workshopOnly ? 'test.hosted-canonical.fixture-commission-6e8f510ace'
  : 'test.hosted-canonical.fixture-commission-' + randomBytes(5).toString('hex');
const genesis = 'fixture.genesis.annex';
const workshopCacheLossPath = '/__verify/workshop-cache-loss';
let workshopStateReads = 0;
const adapterTarget = 'annex-fixture.invalid';
const seal = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';
const options = { host: '127.0.0.1', port, database, user: 'postgres', statement_timeout: 10000 };
const pool = Pool ? new Pool(options) : null;
const rpcPool = Pool ? new Pool({ ...options, options: '-c role=service_role' }) : null;
const tmp = await mkdtemp(join(tmpdir(), 'noema-annex-'));
const bundle = join(tmp, 'guarded.mjs');
const repairReplayBundle = join(tmp, 'gate-c-repair-replay.mjs');
const staged = join(tmp, 'workers/noema');
const projectId = 'project.test.1';
const parentId = 'room.origin';
const annexId = 'room.annex.1';
const outward = 'edge.origin.annex';
const inward = 'edge.annex.origin';
const sourceId = 'entity.acceptance-source';
const foundryId = 'room.foundry-corridor';
const oreSourceId = 'entity.fixture.annex-ferrous-source';
const rigOreSourceId = 'entity.fixture.annex-rig-ore-source';
const refineryId = 'entity.fixture.annex-refinery';
const refinedResource = 'resource.ferrous_ore.refined';
const refinedCostDigest = 'sha256:672f114e75ba1f6b10ca96decea718af92b3f7942afe4baa9330702873aeef52';
const ferrousLot = (grade, amount) => ({ material: 'FERROUS_ORE', grade, amount, origin_room_id: foundryId });
const fundingLot = ferrousLot('REFINED', 2);
const wornItemId = 'item.fixture.annex-service-welder';
const repairKey = 'annex.service-repair-once';
const sdkMoveKey = 'annex.sdk.prepared-move';
const fixtureOperator = randomBytes(32).toString('hex');
const fixtureSigning = randomBytes(32).toString('hex');
const jsonParams = new Set(['p_events', 'p_state_json', 'p_outcome', 'p_delta_patch', 'p_peer_receipts']);
const meta = 'world_id,sequence,cycle,genesis_id,status,settlement_health,updated_at,revision,ledger_head_event_id,state_digest,writer_generation,ledger_head_digest';
const projections = new Set([meta, meta + ',state_json', 'revision,writer_generation,sequence,ledger_head_digest']);
const legacy = new Set(['noema_commit_canonical_settlement', 'noema_commit_command_settlement',
  'noema_get_command_settlement', 'noema_get_checkpoint_and_deltas',
  'fixture_get_fulfillment_receipt', 'fixture_commit_fulfillment']);
const reply = (value, status = 200) =>
  new AdapterResponse(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
let runtime;
let writeFault = false;
let loseAck = false;
let ackDropped = false;
let rollbackObserved = false;
const commissionTrace = [];
let loseTaskAck = false;
let taskAckDropped = false;
let loseFundAck = false;
let fundAckDropped = false;
let repairAckDropped = false;
let repairLookupUnavailable = false;
let repairCommitAttempts = 0;
let initiativeReads = 0;
let procurementAckKey = null;
let procurementLookupUnavailable = false;
const procurementCommitAttempts = new Map();
let fulfillmentAckKey = null;
let fulfillmentLookupUnavailable = false;
const fulfillmentCommitAttempts = new Map();
let fulfillmentStaleKey = null;
let fulfillmentHeadSeen = null;
let fulfillmentFixtureScope = null;
let sdkMoveCommitAttempts = 0;
const renewalProbe = renewalOnly ? { fault: null, calls: [] } : null;

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
}
const digest = value => 'sha256:' + createHash('sha256').update(stableJson(value)).digest('hex');

async function fixtureWrite(body, lifecycle = false) {
  commissionTrace.push('adapter');
  const names = ['p_world', 'p_genesis', 'p_revision', 'p_sequence', 'p_project_revision',
    'p_topology_revision', 'p_actor', 'p_controller', 'p_key'];
  if (lifecycle) names.push('p_operation');
  const resolveOnly = body.p_resolve_only === true;
  if (resolveOnly) {
    assert.ok(lifecycle && body.p_operation === 'TASK_RENEW');
    names.push('p_resolve_only');
  }
  assert.deepEqual(Object.keys(body).sort(), [...names].sort());
  assert.equal(body.p_world, world);
  const call = renewalProbe && lifecycle && body.p_operation === 'TASK_RENEW'
    ? { kind: resolveOnly ? 'lookup' : 'submit', key: body.p_key,
        expectedRevision: body.p_revision, expectedSequence: body.p_sequence } : null;
  if (call) {
    renewalProbe.calls.push(call);
    if (!resolveOnly && renewalProbe.fault === 'before_writer') {
      renewalProbe.fault = null;
      call.result = 'unsent';
      return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
    }
  }
  const client = await rpcPool.connect();
  try {
    await client.query('BEGIN');
    if (!lifecycle && writeFault) await client.query("SET LOCAL fixture_commission.inject_failure = 'on'");
    const placeholders = names.map((_, i) => '$' + (i + 1)).join(',');
    const procedure = lifecycle ? 'apply_lifecycle' : 'commit_one';
    const { rows } = await client.query(`SELECT fixture_commission.${procedure}(${placeholders}) AS result`,
      names.map(name => body[name]));
    await client.query('COMMIT');
    const result = rows[0].result;
    if (call) {
      call.result = result?.idempotent === true ? 'replayed' : result?.ok === true ? 'committed'
        : result?.status === 'NOT_APPLIED' ? 'not_applied' : 'unresolved';
      if (!resolveOnly && renewalProbe.fault === 'after_commit' && call.result === 'committed') {
        renewalProbe.fault = null;
        call.result = 'ack_lost';
        return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
      }
    }
    if (lifecycle && loseFundAck && body.p_operation === 'PROJECT_FUND' && result.ok && !result.idempotent) {
      loseFundAck = false;
      fundAckDropped = true;
      return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
    }
    if (lifecycle && loseTaskAck && body.p_operation === 'TASK_COMPLETE' && result.ok && !result.idempotent) {
      loseTaskAck = false;
      taskAckDropped = true;
      return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
    }
    if (!lifecycle && loseAck && result.ok && !result.idempotent) {
      loseAck = false;
      ackDropped = true;
      return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
    }
    return reply(result);
  } catch (error) {
    await client.query('ROLLBACK');
    commissionTrace.push(/^[A-Z_]+$/.test(error.message) ? error.message : String(error.code ?? 'WRITER_ERROR'));
    if (error.message === 'INJECTED_POST_WRITER_FAILURE') rollbackObserved = true;
    return reply({ code: /^[A-Z_]+$/.test(error.message) ? error.message : 'FIXTURE_WRITE_REJECTED' }, 409);
  } finally {
    client.release();
  }
}

async function route(request) {
  const url = new URL(request.url);
  if (/\/fixture_(?:commit_annex_commission|apply_annex_lifecycle)$/.test(url.pathname)) {
    commissionTrace.push('request');
  }
  assert.equal(url.hostname, adapterTarget);
  if (request.method === 'GET' && url.pathname === '/rest/v1/noema_world_heads') {
    assert.equal(url.searchParams.get('world_id'), 'eq.' + world);
    const projection = url.searchParams.get('select');
    assert.ok(projections.has(projection));
    if (workshopOnly && projection === meta + ',state_json') workshopStateReads++;
    const { rows } = await pool.query(
      'SELECT row_to_json(h) AS head FROM (SELECT ' + projection + ' FROM public.noema_world_heads WHERE world_id=$1) h', [world],
    );
    return reply(rows.map(row => row.head));
  }
  if (request.method !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return reply({ code: 'UNSUPPORTED_ROUTE' }, 404);
  const rpc = url.pathname.slice('/rest/v1/rpc/'.length);
  if (rpc === 'fixture_commit_annex_commission' || rpc === 'fixture_apply_annex_lifecycle') {
    try {
      const body = JSON.parse(await request.text());
      return await fixtureWrite(body, rpc === 'fixture_apply_annex_lifecycle');
    } catch (error) {
      commissionTrace.push(error instanceof SyntaxError ? 'parse-rejected' : 'adapter-rejected');
      return reply({ code: 'FIXTURE_ADAPTER_REJECTED' }, 409);
    }
  }
  const body = JSON.parse(await request.text());
  if (rpc === 'fixture_read_annex_initiative') {
    initiativeReads += 1;
    assert.deepEqual(Object.keys(body).sort(), ['p_actor', 'p_controller', 'p_world']);
    assert.equal(body.p_world, world);
    const read = await rpcPool.query(
      'SELECT fixture_commission.read_initiative($1,$2,$3) AS observation',
      [body.p_world, body.p_actor, body.p_controller],
    );
    return reply(read.rows[0].observation);
  }
  assert.ok(legacy.has(rpc), 'Unexpected fixture Writer RPC: ' + rpc);
  assert.equal(body.p_world_id, world);
  if (repairLookupUnavailable && rpc === 'noema_get_command_settlement' && body.p_idempotency_key === repairKey) {
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (procurementLookupUnavailable && rpc === 'noema_get_command_settlement'
      && body.p_idempotency_key === procurementAckKey) {
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (fulfillmentLookupUnavailable && rpc === 'fixture_get_fulfillment_receipt'
      && body.p_idempotency_key === fulfillmentAckKey) {
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  const keys = Object.keys(body);
  assert.ok(keys.every(key => /^[a-z][a-z0-9_]*$/.test(key)));
  const args = keys.map(key => jsonParams.has(key) && body[key] !== null ? JSON.stringify(body[key]) : body[key]);
  const named = keys.map((key, index) => key + ' => $' + (index + 1)).join(',');
  const isRepairCommit = rpc === 'noema_commit_command_settlement' && body.p_idempotency_key === repairKey;
  if (isRepairCommit) repairCommitAttempts += 1;
  if (rpc === 'noema_commit_command_settlement' && body.p_idempotency_key === sdkMoveKey) sdkMoveCommitAttempts += 1;
  const isProcurement = rpc === 'noema_commit_command_settlement'
    && /^orin[.]annex[.]procure[.][a-f0-9]{32}$/.test(body.p_idempotency_key ?? '');
  if (isProcurement) {
    const key = body.p_idempotency_key;
    procurementCommitAttempts.set(key, (procurementCommitAttempts.get(key) ?? 0) + 1);
  }
  const isDelivery = rpc === 'fixture_commit_fulfillment';
  const isFulfillment = (rpc === 'noema_commit_command_settlement' || isDelivery)
    && /^orin[.]annex[.]fulfill[.][a-f0-9]{32}$/.test(body.p_idempotency_key ?? '');
  if (isDelivery) {
    assert.ok(isFulfillment);
    const head = await readHead();
    assert.equal(body.p_expected_revision, head.revision);
    assert.equal(body.p_expected_sequence, head.sequence);
    assert.equal(body.p_genesis_id, genesis);
    assert.equal(body.p_actor_id, fulfillmentFixtureScope.player_id);
    assert.equal(body.p_controller_id, fulfillmentFixtureScope.controller_id);
    if (fulfillmentStaleKey === null) {
      fulfillmentStaleKey = body.p_idempotency_key;
      await stageFixtureCheckpoint(head, structuredClone(head.state_json), body.p_actor_id, 'delivery-head-race');
    } else if (fulfillmentHeadSeen === null) {
      fulfillmentHeadSeen = { revision: body.p_expected_revision, sequence: body.p_expected_sequence };
    }
  }
  if (isFulfillment) {
    const deliveryTransfer = body.p_outcome.events?.some(event => event.event_type === 'RESOURCE_TRANSFER'
      && event.payload?.transfer_id?.startsWith('contract.') && event.payload.resource === 'influence');
    assert.equal(Boolean(deliveryTransfer), isDelivery, 'Autonomous contract delivery must use the guarded Writer');
    const key = body.p_idempotency_key;
    fulfillmentCommitAttempts.set(key, (fulfillmentCommitAttempts.get(key) ?? 0) + 1);
  }
  let rows;
  try {
    ({ rows } = await rpcPool.query('SELECT public.' + rpc + '(' + named + ') AS reply', args));
  } catch (error) {
    if ((isDelivery || rpc === 'fixture_get_fulfillment_receipt') && error.code === 'P0001'
        && ['FIXTURE_FULFILLMENT_HEAD_REFUSED', 'FIXTURE_FULFILLMENT_SCOPE_REFUSED', 'IDEMPOTENCY_CONFLICT'].includes(error.message)) {
      return reply({ code: error.message }, 409);
    }
    throw error;
  }
  if (isProcurement && procurementAckKey === null && rows[0].reply.ok && !rows[0].reply.idempotent
      && body.p_outcome.events?.some(event => event.event_type === 'BUDGET_CONSUMED' && event.payload?.reason === 'REFINE')) {
    procurementAckKey = body.p_idempotency_key;
    procurementLookupUnavailable = true;
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (isDelivery && fulfillmentAckKey === null && rows[0].reply.ok && !rows[0].reply.idempotent
      && body.p_outcome.events?.some(event => event.event_type === 'RESOURCE_TRANSFER'
        && event.payload?.transfer_id?.startsWith('contract.') && event.payload.resource === 'influence')) {
    fulfillmentAckKey = body.p_idempotency_key;
    fulfillmentLookupUnavailable = true;
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  if (isRepairCommit
      && rows[0].reply.ok && !rows[0].reply.idempotent) {
    assert.equal(repairAckDropped, false);
    repairAckDropped = true;
    repairLookupUnavailable = true;
    return reply({ code: 'SETTLEMENT_UNCERTAIN' }, 503);
  }
  return reply(rows[0].reply);
}

async function readHead() {
  const { rows } = await pool.query('SELECT state_json, genesis_id, revision::integer, checkpoint_revision::integer,'
    + ' sequence, ledger_head_digest, writer_generation, state_digest FROM public.noema_world_heads WHERE world_id=$1', [world]);
  assert.equal(rows.length, 1);
  return rows[0];
}

async function checkpointPreHead(owner, beneficiary) {
  const head = await readHead();
  assert.equal(head.genesis_id, genesis);
  const state = structuredClone(head.state_json);
  assert.equal(state.entry_room_id, 'room.anchor');
  state.rooms[parentId] = { ...state.rooms['room.anchor'], room_id: parentId };
  delete state.rooms['room.anchor'];
  state.entry_room_id = parentId;
  for (const room of Object.values(state.rooms)) {
    for (const exit of room.exits) if (exit.to_room_id === 'room.anchor') exit.to_room_id = parentId;
  }
  for (const player of Object.values(state.players)) {
    if (player.room_id === 'room.anchor') player.room_id = parentId;
  }
  const source = state.rooms[parentId].entities.find(entity => entity.entity_id === sourceId);
  assert.ok(source);
  Object.assign(source, { stock_amount: 10, max_stock: 10, regen_rate: 0 });
  assert.equal(state.rooms[foundryId], undefined);
  assert.ok(!state.rooms[parentId].exits.some(exit => exit.direction === 'north'));
  state.rooms[parentId].exits.push({ direction: 'north', to_room_id: foundryId });
  state.rooms[foundryId] = {
    room_id: foundryId, name: 'Foundry Corridor', description: 'An isolated source and refinery.',
    exits: [{ direction: 'south', to_room_id: parentId }],
    entities: [
      { entity_id: oreSourceId, label: 'Ferrous cache', entity_type: 'RESOURCE',
        stock_resource: 'materials', stock_amount: 4, max_stock: 4, regen_rate: 0, condition: 100 },
      { entity_id: rigOreSourceId, label: 'Ferrous seam', entity_type: 'RESOURCE',
        stock_resource: 'materials', stock_amount: 2, max_stock: 4, regen_rate: 4, condition: 100 },
      { entity_id: refineryId, label: 'Foundry Workshop', entity_type: 'INFRASTRUCTURE',
        infra_type: 'workshop', condition: 100 },
    ],
  };
  state.items = { ...state.items, [wornItemId]: {
    item_id: wornItemId, archetype: 'arc_welder', label: 'Arc Welder', category: 'TOOL', equip_slot: 'TOOL_SLOT',
    quality: 'STANDARD', condition: 60, max_condition: 100, bulk: 2, equipped_bulk: 1,
    location: { kind: 'CONTAINER', container_entity_id: beneficiary }, owner_id: beneficiary,
    creator_id: beneficiary, forged_cycle: state.cycle,
  } };
  assert.ok(state.players[beneficiary].budgets.storage >= 2);
  state.players[beneficiary].budgets.storage -= 2;
  state.topology_revision = 4;
  return stageFixtureCheckpoint(head, state, owner, 'prehead');
}

async function stageFixtureCheckpoint(head, state, actorId, action) {
  state.sequence = head.sequence + 1;
  const event = {
    event_id: world + '.fixture-' + action, world_id: world, sequence: state.sequence, cycle: state.cycle,
    event_type: 'ENTITY_UPDATE', previous_digest: head.ledger_head_digest,
    payload: { entity_id: 'entity.way-lamp', set: { label: 'way-lamp' }, unset: [] },
  };
  const commandKey = 'fixture-stage-' + action;
  const sql = 'SELECT public.noema_commit_command_settlement('
    + '$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'
    + ' p_allow_bootstrap := false, p_force_checkpoint := true, p_is_checkpoint := true) AS reply';
  const { rows } = await rpcPool.query(sql, [
    world + '.fixture-state-' + action, world, head.revision, head.writer_generation, genesis, 'ACTIVE', 'HEALTHY',
    JSON.stringify(state), stableJson(state), digest(state),
    JSON.stringify([{ ...event, digest: digest(event), player_id: 'system.fixture' }]),
    actorId, commandKey, digest({ world, commandKey }), JSON.stringify({ ok: true }),
  ]);
  assert.equal(rows[0].reply.ok, true);
  return readHead();
}

async function bootWorker() {
  const overlay = ['actions.ts', 'index.ts', 'settle.ts', 'types.ts', 'world-actions.ts', 'world-do.ts',
    'actions/model.ts', 'actions/structured.ts', 'world-actions/events.ts', 'world-actions/observation.ts', 'world-actions/rooms.ts', 'world-actions/runtime.ts', 'world-action-resources.ts'];
  if (workshopOnly) overlay.push('watch-live.ts');
  await mkdir(join(staged, 'src'), { recursive: true });
  await Promise.all(overlay.map(async file => {
    const target = join(staged, 'src', file);
    await mkdir(dirname(target), { recursive: true });
    await cp(join(root, 'src', file), target);
  }));
  await cp(fileURLToPath(new URL('./fixture-annex-commission.ts', import.meta.url)),
    join(staged, 'src', 'fixture-annex-commission.ts'));
  for (const [patch, cwd] of [['fixture-fulfillment-worker-overlay.patch', tmp],
    ['fixture-annex-navigation.patch', tmp], ['fixture-annex-route.patch', staged],
    ['fixture-gate-c-repair-worker-overlay.patch', tmp],
    ['fixture-signed-harvest-provenance-worker-overlay.patch', tmp],
    ['fixture-autonomous-maintenance-worker-overlay.patch', tmp],
    ['fixture-annex-warm-publication-overlay.patch', tmp],
    ['fixture-annex-watch-stream-overlay.patch', tmp],
    ['fixture-annex-warm-renewal-overlay.patch', tmp]]) {
    execFileSync('patch', ['-p1', '--batch', '--forward', '--fuzz=0', '-i', fileURLToPath(new URL('./' + patch, import.meta.url))],
      { cwd, stdio: 'inherit' });
  }
  if (workshopOnly) {
    execFileSync('patch', ['-p1', '--batch', '--forward', '--fuzz=0', '-i',
      fileURLToPath(new URL('./fixture-workshop-watch-facility-kind.patch', import.meta.url))],
    { cwd: staged, stdio: 'inherit' });
  }
  const original = 'this.meta = stored || { status: "DEMO_SEED", config_frozen: false };';
  const worldDo = await readFile(join(staged, 'src/world-do.ts'), 'utf8');
  assert.equal(worldDo.split(original).length, 2);
  const acceptedHead = 'if (head.revision! < current) return;';
  assert.equal(worldDo.split(acceptedHead).length, 2);
  let worldDoFixture = worldDo.replace(original, 'this.meta = stored || { status: "DEMO_SEED", config_frozen: false,'
    + ' ...(this.env.NOEMA_ENV === "local" && this.env.DEFAULT_WORLD_ID?.startsWith("test.hosted-canonical.fixture-commission-")'
    + ' ? { genesis_id: "fixture.genesis.annex" } : {}) };')
    .replace(acceptedHead, acceptedHead + '\n'
      + '    if (this.env.NOEMA_ENV === "local"\n'
      + '        && (this.env as Env & { FIXTURE_ANNEX_COMMISSION?: string }).FIXTURE_ANNEX_COMMISSION === "1"\n'
      + '        && /^test[.]hosted-canonical[.]fixture-commission-[0-9a-f]{10}$/.test(head.world_id)\n'
      + '        && head.world_id === this.env.DEFAULT_WORLD_ID && this.meta?.status === "DEMO_SEED"\n'
      + '        && head.status === "ACTIVE" && head.settlement_health === "HEALTHY"\n'
      + '        && head.genesis_id === "fixture.genesis.annex") {\n'
      + '      this.meta.status = "ACTIVE";\n'
      + '    }');
  if (workshopOnly) {
    const fetchStart = 'async fetch(request: Request): Promise<Response> {';
    assert.equal(worldDoFixture.split(fetchStart).length, 2);
    worldDoFixture = worldDoFixture.replace(fetchStart, fetchStart + `
      if (this.env.NOEMA_ENV === 'local' && this.env.DEFAULT_WORLD_ID === ${JSON.stringify(world)}
          && request.method === 'POST' && request.url === 'https://fixture-do.invalid${workshopCacheLossPath}') {
        const deleted = await this.state.storage.delete('world');
        return new Response(null, { status: deleted ? 204 : 409 });
      }
    `);
  }
  const overlays = [{ name: 'isolated-annex-overlay', setup(context) {
      context.onResolve({ filter: /^\.\/fixture-annex-commission$/ }, () =>
        ({ path: join(staged, 'src', 'fixture-annex-commission.ts') }));
      context.onResolve({ filter: /^\.\.?\/fixture-(?:fulfillment-head|pinned-repair|repair-provenance|repair-replay|harvest-provenance)$/ }, ({ path }) =>
        ({ path: join(staged, 'src', basename(path) + '.ts') }));
      context.onResolve({ filter: /^\.\/topology-functional-facility-candidate-1\.json$/ }, () =>
        ({ path: join(staged, 'src', 'topology-functional-facility-candidate-1.json') }));
      context.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        const file = relative(join(root, 'src'), path).split(sep).join('/');
        if (dirname(path) === join(staged, 'src') && basename(path).startsWith('fixture-')) {
          return { contents: await readFile(path, 'utf8'), loader: 'ts', resolveDir: join(root, 'src') };
        }
        if (!overlay.includes(file)) return undefined;
        return { contents: file === 'world-do.ts' ? worldDoFixture : await readFile(join(staged, 'src', file), 'utf8'),
          loader: 'ts', resolveDir: dirname(path) };
      });
  } }];
  const buildOptions = {
    format: 'esm', platform: 'node', target: 'es2022', bundle: true, external: ['cloudflare:*'],
    plugins: overlays,
  };
  await build({ ...buildOptions, entryPoints: [join(root, 'src/index.ts')], outfile: bundle });
  await build({
    ...buildOptions,
    outfile: repairReplayBundle,
    stdin: {
      resolveDir: join(root, 'src'),
      contents: `export { applyWorldCommand } from './world-actions';
        export { mintControllerToken } from './auth';
        export { effectiveStorageCapacity, carriedItemBulk } from './items';
        export { canonicalEventDigest } from './canonical-state';
        export { replayFixtureRepair } from './fixture-repair-replay';
        export { REPAIR_MATERIAL_EVENT } from './fixture-repair-provenance';
        export { HARVEST_PROVENANCE_EVENT } from './fixture-harvest-provenance';
        export { default as candidate } from './topology-functional-facility-candidate-1.json';`,
    },
  });
  if (bundleOnly) {
    const replay = await import(pathToFileURL(repairReplayBundle).href);
    assert.equal(typeof replay.replayFixtureRepair, 'function');
    assert.equal(replay.REPAIR_MATERIAL_EVENT, 'FIXTURE_REPAIR_MATERIAL_CONSUMED');
    assert.equal(replay.HARVEST_PROVENANCE_EVENT, 'FIXTURE_HARVEST_LOT_ACQUIRED');
    assert.equal(typeof replay.mintControllerToken, 'function');
    console.log('ANNEX_FULFILLMENT_FENCE_WORKER_BUNDLE_OK');
    console.log('ANNEX_GATE_C_REPAIR_REPLAY_MODULE_OK');
    console.log('ANNEX_GATE_C_HARVEST_PROVENANCE_BUNDLE_OK');
    if (workshopOnly) console.log('ANNEX_WORKSHOP_COMMISSION_WORKER_BUNDLE_OK');
    return null;
  }
  runtime = new Miniflare(convertV4MiniflareOptions({
    name: 'annex-fixture', modules: true, rootPath: tmp, scriptPath: bundle,
    host: '127.0.0.1', port: 0, cf: false, compatibilityDate: '2026-08-01',
    compatibilityFlags: ['nodejs_compat'], durableObjects: { WORLD_DO: { className: 'NoemaWorldDO', useSQLite: true } },
    bindings: {
      DEFAULT_WORLD_ID: world, NOEMA_ENV: 'local', NOEMA_PROTOCOL_VERSION: '1', NOEMA_COMMAND_RECEIPTS: '1',
      NOEMA_CHECKPOINT_INTERVAL: '1', FIXTURE_FULFILLMENT_HEAD_WORLD: world, FIXTURE_PINNED_REPAIR_WORLD: world,
      TOKEN_SIGNING_SECRET: fixtureSigning, FIXTURE_ANNEX_COMMISSION: '1',
      ADMIN_OPERATOR_TOKEN: fixtureOperator,
      SUPABASE_URL: 'https://' + adapterTarget, SUPABASE_SERVICE_ROLE_KEY: 'local-adapter', NOEMA_ALLOW_PROD_BOOTSTRAP: '1',
    },
    outboundService: route,
  }));
  return runtime.ready;
}

async function counts() {
  const { rows } = await pool.query(
    'SELECT (SELECT count(*)::integer FROM public.noema_settled_events WHERE world_id=$1) events,'
    + ' (SELECT count(*)::integer FROM public.noema_command_settlements WHERE world_id=$1) receipts,'
    + ' (SELECT count(*)::integer FROM fixture_commission.commission_proof WHERE world_id=$1) commissions', [world],
  );
  return rows[0];
}

async function verifyPinnedRepairProvenance({ actor, builder, act, command, evict, watch, before }) {
  assert.deepEqual(await readHead(), before);
  const library = await import(pathToFileURL(repairReplayBundle).href);
  const {
    applyWorldCommand, effectiveStorageCapacity, carriedItemBulk, canonicalEventDigest,
    replayFixtureRepair, REPAIR_MATERIAL_EVENT, candidate,
  } = library;
  const entered = await act(actor, 'MOVE', 'gate-c-visitor-enters-annex', { exit_id: outward });
  assert.equal(entered.observation?.location?.room_id, annexId);
  const head = await readHead();
  const scoped = structuredClone(head.state_json);
  const topology = scoped.topology;
  const placements = Object.values(topology.area_room_mappings).filter(mapping => mapping.room_id === annexId);
  assert.equal(placements.length, 1);
  const placement = placements[0];
  assert.equal(placement.world_id, world);
  assert.equal(placement.topology_revision, scoped.topology_revision);
  assert.equal(topology.areas[placement.area_id].state, 'COMMISSIONED');
  assert.equal(topology.areas[placement.area_id].access_policy_id, 'access.public');
  const facilities = Object.values(topology.facilities).filter(facility => facility.area_id === placement.area_id);
  assert.equal(facilities.length, 1);
  const facility = facilities[0];
  assert.equal(facility.state, 'COMMISSIONED');
  assert.equal(facility.capability_mode, 'NONFUNCTIONAL');
  const workshop = scoped.rooms[annexId].entities.find(entity => entity.infra_type === 'workshop' && !entity.in_progress);
  assert.ok(workshop, 'expected the preserved legacy Workshop');
  assert.notEqual(workshop.entity_id, facility.facility_id);

  const itemId = 'item.fixture.pinned-annex-arc-welder';
  const key = 'annex-repair-provenance';
  const source = { material: 'FERROUS_ORE', grade: 'SOUND', amount: 1, origin_room_id: foundryId };
  const otherSource = { ...source, origin_room_id: parentId };
  const salvage = { material: 'SALVAGE_COMPOSITE', grade: 'SOUND', amount: 1, origin_room_id: parentId };
  assert.notEqual(source.origin_room_id, otherSource.origin_room_id);
  assert.ok(source.origin_room_id < otherSource.origin_room_id);
  Object.assign(facility, {
    capability_mode: 'FUNCTIONAL', template_id: candidate.template.profile.template_id,
    template_version: candidate.template.profile.template_version, template_digest: candidate.template.digest,
    service_contract_id: candidate.service.definition.service_contract_id, service_contract_digest: candidate.service.digest,
  });
  scoped.rooms[annexId].entities.push({
    entity_id: facility.facility_id, entity_type: 'INFRASTRUCTURE', infra_type: 'workshop',
    label: 'Pinned Repair Workshop', condition: 100,
  });
  assert.equal(scoped.items?.[itemId], undefined);
  scoped.items = { ...scoped.items, [itemId]: {
    item_id: itemId, label: 'Arc Welder', archetype: 'arc_welder', category: 'TOOL', equip_slot: 'TOOL_SLOT',
    quality: 'STANDARD', condition: 60, max_condition: 100, bulk: 2, equipped_bulk: 1,
    location: { kind: 'CONTAINER', container_entity_id: actor.player_id }, owner_id: actor.player_id,
    creator_id: builder.player_id, forged_cycle: scoped.cycle,
  } };
  const resident = scoped.players[actor.player_id];
  // Controlled checkpoint inputs. Earlier procurement and legacy repair have already finished.
  resident.material_lots = [otherSource, source, salvage];
  resident.budgets.energy = Math.max(resident.budgets.energy, 8);
  resident.budgets.compute = Math.max(resident.budgets.compute, 8);
  resident.budgets.storage = effectiveStorageCapacity(scoped.items, actor.player_id)
    - carriedItemBulk(scoped.items, actor.player_id) - resident.material_lots.length;
  assert.ok(resident.budgets.storage >= 0);
  scoped.fixture_repair_qualification = 'private-repair-provenance/1';
  scoped.fixture_repair_grant = {
    world_id: world, player_id: actor.player_id, controller_id: actor.controller_id,
    facility_id: facility.facility_id, expires_cycle: scoped.cycle + 1,
  };
  const stagedHead = await stageFixtureCheckpoint(head, scoped, actor.player_id, 'private-repair-qualification');
  const stagedCounts = await counts();
  await evict();

  const args = { operation: 'REPAIR', entity_id: itemId };
  const repaired = await act(actor, 'COMMIT', key, args);
  assert.deepEqual(repaired.events.map(event => event.event_type),
    ['BUDGET_CONSUMED', 'ENTITY_UPDATE', REPAIR_MATERIAL_EVENT]);
  const after = await readHead();
  assert.equal(after.revision, stagedHead.revision + 1);
  assert.equal(after.sequence, stagedHead.sequence + 3);
  assert.equal(after.state_json.cycle, stagedHead.state_json.cycle);
  assert.deepEqual(await counts(), {
    events: stagedCounts.events + 3, receipts: stagedCounts.receipts + 1, commissions: stagedCounts.commissions,
  });
  assert.equal(after.state_json.items[itemId].condition, 95);
  assert.equal(after.state_json.items[itemId].owner_id, actor.player_id);
  const fundedActor = after.state_json.players[actor.player_id];
  assert.deepEqual(fundedActor.material_lots, [otherSource, salvage]);
  assert.equal(fundedActor.budgets.energy, resident.budgets.energy - 2);
  assert.equal(fundedActor.budgets.compute, resident.budgets.compute - 1);
  assert.equal(fundedActor.budgets.storage, resident.budgets.storage + 1);

  const { rows } = await pool.query(
    'SELECT e.event_id,e.event_type,e.sequence,e.cycle,e.world_id,e.player_id,e.controller_id,e.payload,'
    + ' e.previous_digest,e.canonical_digest AS digest'
    + ' FROM public.noema_command_settlements c JOIN public.noema_settled_events e USING (settlement_id)'
    + ' WHERE c.world_id=$1 AND c.actor_id=$2 AND c.idempotency_key=$3 ORDER BY e.sequence',
    [world, actor.player_id, key],
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[2].payload.lot, source);
  assert.equal(rows[2].payload.service_contract_digest, candidate.service.digest);
  assert.equal(rows[2].payload.template_digest, candidate.template.digest);

  // Read only the same authenticated receipt's role coordinates for the isolated legacy comparator.
  const principal = {
    ...repaired.provenance, controller_type: 'agent', kind: 'agent_player',
    protocol_version: '1', authentication_context: 'fixture_retained_signed_scope',
    scopes: ['noema.action.submit', 'noema.world.observe'],
  };
  const legacyState = structuredClone(stagedHead.state_json);
  const legacy = await applyWorldCommand(legacyState, principal, {
    world_id: world, protocol_version: '1', request_id: key, idempotency_key: key, command: 'COMMIT', arguments: args,
  }, async () => true, { admission: 'hosted' });
  assert.equal(legacy.ok, true, legacy.error?.code);
  assert.equal(legacy.events.length, 2);
  assert.notDeepEqual(legacyState.players[actor.player_id].material_lots, fundedActor.material_lots);
  for (const [index, event] of legacy.events.entries()) {
    const { player_id, controller_id, digest: recordedDigest, ...oldEnvelope } = rows[index];
    const candidateEnvelope = {
      world_id: world, cycle: stagedHead.state_json.cycle, sequence: event.sequence,
      event_id: event.event_id, event_type: event.event_type, payload: event.payload,
      previous_digest: index === 0 ? stagedHead.ledger_head_digest : rows[index - 1].digest,
    };
    assert.equal(stableJson(candidateEnvelope), stableJson(oldEnvelope));
    assert.equal(await canonicalEventDigest(candidateEnvelope), recordedDigest);
  }
  await assert.rejects(replayFixtureRepair(stagedHead.state_json, stagedHead, rows.slice(0, 2)),
    /REPAIR_PROVENANCE_MISSING_OR_OUT_OF_ORDER/);
  const replay = await replayFixtureRepair(stagedHead.state_json, stagedHead, rows);
  assert.deepEqual(replay, {
    sequence: after.sequence, player_id: actor.player_id, material_lots: fundedActor.material_lots,
    budgets: fundedActor.budgets, item: after.state_json.items[itemId],
  });
  const drifted = structuredClone(stagedHead.state_json);
  drifted.players[actor.player_id].material_lots[0].origin_room_id = 'room.synthetic-drift';
  await assert.rejects(replayFixtureRepair(drifted, stagedHead, rows), /REPAIR_PROVENANCE_PREDECESSOR_DRIFT/);

  const publicFrame = await watch();
  assert.equal(publicFrame.sequence, after.sequence);
  const publicBytes = stableJson(publicFrame);
  for (const privateValue of [REPAIR_MATERIAL_EVENT, rows[2].event_id,
    rows[2].payload.repair_state_before_digest, rows[2].payload.repair_state_after_digest]) {
    assert.ok(!publicBytes.includes(privateValue), 'private provenance entered WATCH');
  }
  const committedCounts = await counts();
  await evict();
  assert.deepEqual(await command(actor, 'COMMIT', key, args), repaired);
  assert.deepEqual(await readHead(), after);
  assert.deepEqual(await counts(), committedCounts);
  console.log('SIGNED_ANNEX_PINNED_REPAIR_PROVENANCE_OK', JSON.stringify({
    revision: after.revision, conditionBefore: 60, conditionAfter: 95, soundFerrousConsumed: 1,
    oldLegBytesMatch: true, privateWatchExcluded: true, exactTypedReplay: true, coldReceipt: true,
  }));
}

async function verifySignedHarvestProvenance({ actor, act, command, evict, watch }) {
  const library = await import(pathToFileURL(repairReplayBundle).href);
  const {
    canonicalEventDigest, effectiveStorageCapacity, carriedItemBulk,
    replayFixtureRepair, HARVEST_PROVENANCE_EVENT, REPAIR_MATERIAL_EVENT,
  } = library;
  const initial = await readHead();
  const stage = structuredClone(initial.state_json);
  assert.equal(stage.fixture_repair_qualification, 'private-repair-provenance/1');
  assert.equal(stage.fixture_harvest_qualification, undefined);
  assert.equal(stage.players[actor.player_id].room_id, annexId);
  const foundry = { room_id: foundryId, source_entity_id: 'entity.fixture.provenance-foundry' };
  const vault = { room_id: 'room.infrastructure-vault', source_entity_id: 'entity.fixture.provenance-vault' };
  assert.ok(foundry.room_id < vault.room_id);
  const itemId = 'item.fixture.harvest-provenance-welder';
  const vaultExit = 'edge.fixture.harvest-vault';
  const vaultReturn = 'edge.fixture.harvest-vault-return';
  const unlistedId = 'entity.fixture.provenance-unlisted';
  const stock = entityId => ({
    entity_id: entityId, label: 'Fixture ferrous ore', entity_type: 'RESOURCE', condition: 100,
    stock_resource: 'materials', stock_amount: 3, max_stock: 3, regen_rate: 0,
  });
  stage.rooms[foundry.room_id].entities.push(stock(foundry.source_entity_id), stock(unlistedId));
  stage.rooms[vault.room_id] ??= {
    room_id: vault.room_id, name: 'Infrastructure Vault', description: 'A public fixture source.',
    entities: [], exits: [],
  };
  assert.ok(!stage.rooms[vault.room_id].hidden);
  stage.rooms[vault.room_id].entities.push(stock(vault.source_entity_id));
  stage.rooms[parentId].exits.push({ direction: 'south', exit_id: vaultExit, to_room_id: vault.room_id });
  stage.rooms[vault.room_id].exits.push({ direction: 'north', exit_id: vaultReturn, to_room_id: parentId });
  assert.equal(stage.items?.[itemId], undefined);
  stage.items[itemId] = {
    item_id: itemId, label: 'Arc Welder', archetype: 'arc_welder', category: 'TOOL', equip_slot: 'TOOL_SLOT',
    quality: 'STANDARD', condition: 60, max_condition: 100, bulk: 2, equipped_bulk: 1,
    location: { kind: 'CONTAINER', container_entity_id: actor.player_id },
    owner_id: actor.player_id, creator_id: actor.player_id, forged_cycle: stage.cycle,
  };
  const player = stage.players[actor.player_id];
  player.material_lots = [];
  player.budgets.energy = Math.max(player.budgets.energy, 36);
  player.budgets.compute = Math.max(player.budgets.compute, 12);
  player.budgets.storage = effectiveStorageCapacity(stage.items, actor.player_id) -
    carriedItemBulk(stage.items, actor.player_id);
  assert.ok(player.budgets.storage >= 4);
  await stageFixtureCheckpoint(initial, stage, actor.player_id, 'signed-harvest-sources');
  await evict();

  const move = async (key, args, room) => {
    const result = await act(actor, 'MOVE', key, args);
    assert.equal(result.observation?.location?.room_id, room);
  };
  const harvestArgs = entityId => ({ operation: 'HARVEST', entity_id: entityId, amount: 1 });
  const harvest = (key, entityId) => act(actor, 'COMMIT', key, harvestArgs(entityId));
  const repairArgs = { operation: 'REPAIR', entity_id: itemId };
  const legacyTypes = ['BUDGET_CONSUMED', 'RESOURCE_TRANSFER', 'ENTITY_UPDATE'];
  const bucket = { material: 'FERROUS_ORE', grade: 'SOUND', amount: 2 };

  await move('harvest-provenance-depart-annex', { exit_id: inward }, parentId);
  await move('legacy-provenance-visit-foundry', { direction: 'north' }, foundry.room_id);
  assert.deepEqual((await harvest('legacy-provenance-foundry', foundry.source_entity_id)).events
    .map(event => event.event_type), legacyTypes);
  await move('legacy-provenance-leave-foundry', { direction: 'south' }, parentId);
  await move('legacy-provenance-visit-vault', { exit_id: vaultExit }, vault.room_id);
  assert.deepEqual((await harvest('legacy-provenance-vault', vault.source_entity_id)).events
    .map(event => event.event_type), legacyTypes);
  await move('legacy-provenance-leave-vault', { exit_id: vaultReturn }, parentId);

  const legacyHead = await readHead();
  assert.deepEqual(legacyHead.state_json.players[actor.player_id].material_lots, [bucket]);
  const qualified = structuredClone(legacyHead.state_json);
  const legacyLabeled = { ...bucket, origin_room_id: foundry.room_id };
  qualified.players[actor.player_id].material_lots = [legacyLabeled];
  qualified.fixture_harvest_qualification = 'signed-source-buckets/1';
  qualified.fixture_harvest_sources = [foundry, vault];
  await stageFixtureCheckpoint(legacyHead, qualified, actor.player_id, 'activate-signed-acquisition-policy');
  await evict();

  await move('provenance-negative-enter-annex', { exit_id: outward }, annexId);
  const beforeOldRefusal = await readHead();
  const oldCounts = await counts();
  const denied = await command(actor, 'COMMIT', 'provenance-unverified-repair-refused', repairArgs);
  assert.equal(denied.error?.code, 'FIXTURE_REPAIR_MATCHING_LOT_REQUIRED');
  assert.deepEqual(await readHead(), beforeOldRefusal);
  assert.deepEqual(await counts(), oldCounts);
  await move('provenance-negative-leave-annex', { exit_id: inward }, parentId);

  const storedEvents = async key => (await pool.query(
    'SELECT e.event_id,e.event_type,e.sequence,e.cycle,e.world_id,e.player_id,e.controller_id,'
    + 'e.payload,e.previous_digest,e.canonical_digest AS digest'
    + ' FROM public.noema_command_settlements c JOIN public.noema_settled_events e USING (settlement_id)'
    + ' WHERE c.world_id=$1 AND c.actor_id=$2 AND c.idempotency_key=$3 ORDER BY e.sequence',
    [world, actor.player_id, key],
  )).rows;
  const acquired = [];
  const acquisitionWitnesses = [];
  const collect = async (key, from) => {
    const before = await readHead();
    const result = await harvest(key, from.source_entity_id);
    assert.deepEqual(result.events.map(event => event.event_type), [...legacyTypes, HARVEST_PROVENANCE_EVENT]);
    assert.ok(!stableJson(result.observation.material_lots).includes('fixture_harvest'));
    const after = await readHead();
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.sequence, before.sequence + 4);
    const currentStock = after.state_json.rooms[from.room_id].entities.find(entity => entity.entity_id === from.source_entity_id);
    assert.equal(currentStock.stock_amount, 1);
    const events = await storedEvents(key);
    assert.deepEqual(events.map(event => event.event_type), [...legacyTypes, HARVEST_PROVENANCE_EVENT]);
    let previous = before.ledger_head_digest;
    for (const event of events) {
      assert.equal(event.world_id, world);
      assert.equal(event.player_id, actor.player_id);
      assert.equal(event.controller_id, actor.controller_id);
      assert.equal(event.previous_digest, previous);
      assert.equal(await canonicalEventDigest({
        world_id: event.world_id, sequence: event.sequence, cycle: event.cycle, event_id: event.event_id,
        event_type: event.event_type, payload: event.payload, previous_digest: previous,
      }), event.digest);
      previous = event.digest;
    }
    assert.equal(previous, after.ledger_head_digest);
    assert.deepEqual(events[3].payload, {
      schema_version: 'fixture-harvest-lot-acquisition/1',
      player_id: actor.player_id, controller_id: actor.controller_id,
      source_room_id: from.room_id, source_entity_id: from.source_entity_id,
      transfer_event_id: events[1].event_id, stock_event_id: events[2].event_id,
      material: 'FERROUS_ORE', grade: 'SOUND', amount: 1, stock_before: 2, stock_after: 1,
    });
    acquired.push({
      material: 'FERROUS_ORE', grade: 'SOUND', amount: 1, origin_room_id: from.room_id,
      fixture_harvest: { source_entity_id: from.source_entity_id, transfer_event_id: events[1].event_id },
    });
    assert.deepEqual(after.state_json.players[actor.player_id].material_lots, [legacyLabeled, ...acquired]);
    acquisitionWitnesses.push(events[3]);
    return result;
  };

  await move('qualified-provenance-visit-vault', { exit_id: vaultExit }, vault.room_id);
  const vaultReceipt = await collect('qualified-provenance-vault', vault);
  await move('qualified-provenance-leave-vault', { exit_id: vaultReturn }, parentId);
  await move('qualified-provenance-visit-foundry', { direction: 'north' }, foundry.room_id);
  const beforeUnlisted = await readHead();
  const beforeUnlistedCounts = await counts();
  const unlisted = await command(actor, 'COMMIT', 'provenance-unlisted-source', harvestArgs(unlistedId));
  assert.equal(unlisted.error?.code, 'FIXTURE_HARVEST_SOURCE_NOT_ADMITTED');
  assert.deepEqual(await readHead(), beforeUnlisted);
  assert.deepEqual(await counts(), beforeUnlistedCounts);
  await collect('qualified-provenance-foundry', foundry);
  await move('qualified-provenance-leave-foundry', { direction: 'south' }, parentId);
  await move('qualified-provenance-enter-annex', { exit_id: outward }, annexId);

  const beforeRepair = await readHead();
  const repaired = await act(actor, 'COMMIT', 'verified-acquisition-repair', repairArgs);
  assert.deepEqual(repaired.events.map(event => event.event_type),
    ['BUDGET_CONSUMED', 'ENTITY_UPDATE', REPAIR_MATERIAL_EVENT]);
  const after = await readHead();
  assert.equal(after.state_json.items[itemId].condition, 95);
  assert.equal(after.state_json.items[itemId].owner_id, actor.player_id);
  assert.deepEqual(after.state_json.players[actor.player_id].material_lots, [legacyLabeled, acquired[0]]);
  const repairRows = await storedEvents('verified-acquisition-repair');
  assert.deepEqual(repairRows[2].payload.lot, {
    material: 'FERROUS_ORE', grade: 'SOUND', amount: 1, origin_room_id: foundry.room_id,
  });
  const replay = await replayFixtureRepair(beforeRepair.state_json, beforeRepair, repairRows);
  assert.deepEqual(replay.material_lots, [legacyLabeled, acquired[0]]);
  assert.deepEqual(replay.item, after.state_json.items[itemId]);
  assert.deepEqual(replay.budgets, after.state_json.players[actor.player_id].budgets);
  const publicFrame = await watch();
  assert.equal(publicFrame.sequence, after.sequence);
  const publicBytes = stableJson(publicFrame);
  for (const privateValue of [HARVEST_PROVENANCE_EVENT, REPAIR_MATERIAL_EVENT,
    ...acquisitionWitnesses.map(event => event.event_id), repairRows[2].event_id]) {
    assert.ok(!publicBytes.includes(privateValue), 'private harvest or repair provenance entered WATCH');
  }
  const finalCounts = await counts();
  await evict();
  assert.deepEqual(await command(actor, 'COMMIT', 'qualified-provenance-vault', harvestArgs(vault.source_entity_id)), vaultReceipt);
  assert.deepEqual(await command(actor, 'COMMIT', 'verified-acquisition-repair', repairArgs), repaired);
  assert.deepEqual(await readHead(), after);
  assert.deepEqual(await counts(), finalCounts);
  console.log('SIGNED_ANNEX_HARVEST_PROVENANCE_REPAIR_OK', JSON.stringify({
    qualifiedSources: acquired.length, consumedKnownBuckets: 1, earlierUnknownUnitsRetained: legacyLabeled.amount,
    exactRepairReplay: true, coldAcquisitionAndRepairReceipts: true, watchPrivateEventsExcluded: true,
  }));
}

async function verifyAutonomousMaintenance({ actor, tick, evict, watch, workloadCondition }) {
  const library = await import(pathToFileURL(repairReplayBundle).href);
  const { effectiveStorageCapacity, carriedItemBulk, HARVEST_PROVENANCE_EVENT, REPAIR_MATERIAL_EVENT } = library;
  const initial = await readHead();
  const stage = structuredClone(initial.state_json);
  const itemId = 'item.fixture.harvest-provenance-welder';
  const player = stage.players[actor.player_id];
  assert.equal(player.room_id, annexId);
  let start = initial;
  if (workloadCondition === undefined) {
    assert.equal(stage.items[itemId].condition, 95);
    stage.items[itemId].condition = 55;
    player.material_lots = [];
    player.budgets.energy = Math.max(player.budgets.energy, 42);
    player.budgets.compute = Math.max(player.budgets.compute, 16);
    player.budgets.storage = effectiveStorageCapacity(stage.items, actor.player_id) -
      carriedItemBulk(stage.items, actor.player_id);
    assert.ok(player.budgets.storage >= 1);
    start = await stageFixtureCheckpoint(initial, stage, actor.player_id, 'autonomous-maintenance-start');
    await evict();
  } else {
    // Start from the last ordinary wear receipt with no intervening fixture write.
    assert.equal(stage.items[itemId].condition, workloadCondition);
    assert.deepEqual(player.material_lots, []);
  }

  const operations = [];
  const receipts = [];
  for (let turn = 0; turn < 14; turn += 1) {
    const result = await tick(actor);
    assert.ok(['accepted', 'completed'].includes(result.status), 'maintenance stopped: ' + result.status);
    operations.push(result.operation);
    receipts.push(result.request_id);
    if (result.status === 'completed') break;
  }
  assert.equal(operations.at(-1), 'repair');
  assert.deepEqual(operations.filter(operation => operation !== 'move'), ['harvest', 'repair']);
  assert.ok(operations.indexOf('harvest') >= 2 && operations.length - operations.indexOf('harvest') >= 4);
  assert.equal(new Set(receipts).size, receipts.length);
  const end = await readHead();
  const conditionBefore = workloadCondition ?? 55;
  const conditionAfter = conditionBefore + 35;
  assert.equal(end.state_json.items[itemId].condition, conditionAfter);
  assert.equal(end.state_json.players[actor.player_id].room_id, annexId);
  assert.deepEqual(end.state_json.players[actor.player_id].material_lots, []);
  assert.equal(end.revision, start.revision + operations.length);
  const events = (await pool.query(
    'SELECT e.event_type,e.player_id,e.controller_id,e.payload FROM public.noema_command_settlements c'
    + ' JOIN public.noema_settled_events e USING (settlement_id) WHERE c.world_id=$1 AND c.actor_id=$2'
    + ' AND c.idempotency_key=ANY($3) ORDER BY e.sequence',
    [world, actor.player_id, receipts],
  )).rows;
  assert.ok(events.every(event => event.player_id === actor.player_id && event.controller_id === actor.controller_id));
  const acquire = events.filter(event => event.event_type === HARVEST_PROVENANCE_EVENT);
  const use = events.filter(event => event.event_type === REPAIR_MATERIAL_EVENT);
  assert.equal(acquire.length, 1);
  assert.equal(use.length, 1);
  assert.equal(acquire[0].payload.source_room_id, use[0].payload.lot.origin_room_id);
  assert.equal(acquire[0].payload.amount, 1);
  assert.equal(use[0].payload.lot.amount, 1);
  const source = acquire[0].payload;
  assert.equal(end.state_json.rooms[source.source_room_id].entities.find(
    entity => entity.entity_id === source.source_entity_id).stock_amount, source.stock_before - 1);
  const frame = await watch();
  assert.equal(frame.sequence, end.sequence);
  assert.ok(!stableJson(frame).includes(HARVEST_PROVENANCE_EVENT));
  assert.ok(!stableJson(frame).includes(REPAIR_MATERIAL_EVENT));
  assert.ok(!stableJson(frame).includes('fixture_maintenance'));
  const settled = await counts();
  await evict();
  assert.deepEqual(await tick(actor), { status: 'completed' });
  assert.deepEqual(await readHead(), end);
  assert.deepEqual(await counts(), settled);
  console.log(workloadCondition === undefined ? 'AUTONOMOUS_ANNEX_MAINTENANCE_OK' : 'SIGNED_ANNEX_WORKLOAD_WEAR_REPAIRED_OK', JSON.stringify({
    operations, improvement: 35, provenSourceUnitsConsumed: 1, noRepeatAfterRestart: true,
    ...(workloadCondition === undefined ? {} : { conditionBefore, conditionAfter }),
  }));
  return receipts.at(-1);
}

async function verifyOrdinaryMaintenanceWear({ actor, act, tick, evict, watch }) {
  const itemId = 'item.fixture.harvest-provenance-welder';
  const initial = await readHead();
  const stage = structuredClone(initial.state_json);
  const player = stage.players[actor.player_id];
  assert.equal(player.room_id, annexId);
  assert.equal(stage.items[itemId].condition, 90);
  assert.deepEqual(player.material_lots, []);
  // Provision worn infrastructure and operating budgets. Leave tool wear and
  // source stock to the existing ordinary world actions.
  const targets = Array.from({ length: 7 }, (_, index) => 'entity.fixture.workload-relay-' + index);
  stage.rooms[annexId].entities.push(...targets.map(entityId => ({
    entity_id: entityId, entity_type: 'INFRASTRUCTURE', infra_type: 'relay', label: 'Workload relay',
    owner_id: actor.player_id, condition: 40,
  })));
  player.budgets.energy = Math.max(player.budgets.energy, 42);
  player.budgets.compute = Math.max(player.budgets.compute, 24);
  const staged = await stageFixtureCheckpoint(initial, stage, actor.player_id, 'workload-maintenance-targets');
  // The prior completed policy tick does no network I/O and leaves the DO
  // cold. Load the staged state through a passive read before forcing eviction.
  assert.equal((await watch()).sequence, staged.sequence);
  await evict();

  await act(actor, 'COMMIT', 'workload-equip-welder', { operation: 'EQUIP', entity_id: itemId });
  let head = await readHead();
  assert.equal(head.state_json.items[itemId].equipped_slot, 'TOOL_SLOT');
  assert.equal(head.state_json.items[itemId].condition, 90);
  for (const entityId of targets) {
    const conditionBefore = head.state_json.items[itemId].condition;
    const repaired = await act(actor, 'COMMIT', 'workload-repair-' + entityId, { operation: 'REPAIR', entity_id: entityId });
    const next = await readHead();
    const toolUpdate = repaired.events.find(event => event.event_type === 'ENTITY_UPDATE' &&
      event.payload?.entity_id === itemId);
    const targetUpdate = repaired.events.find(event => event.event_type === 'ENTITY_UPDATE' &&
      event.payload?.entity_id === entityId);
    assert.equal(toolUpdate?.payload?.set?.condition, conditionBefore - 4);
    assert.equal(next.state_json.items[itemId].condition, conditionBefore - 4);
    const target = next.state_json.rooms[annexId].entities.find(entity => entity.entity_id === entityId);
    assert.equal(targetUpdate?.payload?.from, 40);
    assert.equal(targetUpdate?.payload?.to, target.condition);
    assert.ok(target.condition > 40);
    assert.equal(next.revision, head.revision + 1);
    assert.deepEqual(next.state_json.players[actor.player_id].material_lots, []);
    head = next;
  }
  assert.equal(head.state_json.items[itemId].condition, 62);
  console.log('SIGNED_ANNEX_ARC_WELDER_WORKLOAD_WEAR_OK', JSON.stringify({
    initialCondition: 90, wornCondition: 62, infrastructureRepairs: targets.length, wearPerUse: 4,
  }));
  assert.equal((await watch()).sequence, head.sequence);
  await evict();
  await verifyAutonomousMaintenance({ actor, tick, evict, watch, workloadCondition: 62 });
}

async function installFixtureSchema() {
  const originalSql = new URL('./commission-hosted.sql', import.meta.url);
  if (workshopOnly) {
    const sqlDirectory = join(tmp, 'workshop-sql');
    await mkdir(sqlDirectory);
    await cp(fileURLToPath(originalSql), join(sqlDirectory, 'commission-hosted.sql'));
    execFileSync('patch', ['-p1', '--batch', '--forward', '--fuzz=0', '-i',
      fileURLToPath(new URL('./fixture-annex-workshop-commission-sql.patch', import.meta.url))],
    { cwd: sqlDirectory, stdio: 'inherit' });
    await pool.query(await readFile(join(sqlDirectory, 'commission-hosted.sql'), 'utf8'));
  } else {
    await pool.query(await readFile(originalSql, 'utf8'));
  }
  await pool.query(await readFile(new URL('./annex-demand.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('./annex-lifecycle.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('./annex-initiative-read.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('./fulfillment-fence.sql', import.meta.url), 'utf8'));
  await pool.query(`
    CREATE FUNCTION fixture_commission.fail_after_writer() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF current_setting('fixture_commission.inject_failure', true) = 'on' THEN
        IF NOT EXISTS (SELECT 1 FROM public.noema_command_settlements WHERE settlement_id = NEW.settlement_id)
          OR NOT EXISTS (SELECT 1 FROM public.noema_world_heads WHERE world_id = NEW.world_id
            AND state_json->'rooms' ? 'room.annex.1') THEN
          RAISE EXCEPTION 'WRITER_RECEIPT_OR_COMMISSION_NOT_STAGED';
        END IF;
        RAISE EXCEPTION 'INJECTED_POST_WRITER_FAILURE';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER fixture_commission_injected_failure BEFORE INSERT ON fixture_commission.commission_proof
      FOR EACH ROW EXECUTE FUNCTION fixture_commission.fail_after_writer();
  `);
}

async function main() {
  if (!recoveryOnly && !leaseOnly && !renewalOnly) await installFixtureSchema();
  const source = await readFile(new URL(workshopOnly
    ? './annex-workshop-successor-fixture.json' : './annex-refined-ferrous-fixture.json', import.meta.url));
  const expectedDigest = workshopOnly ? '611c98c3efb164356a53bf230428827edf0ed50c7400d71295ec949b21f301e4'
    : 'f5c86f905055dd9e42fe8cfd163da47ea7aecea605882c7a75ebc5629b5e4931';
  assert.equal(createHash('sha256').update(source).digest('hex'), expectedDigest);
  const retained = JSON.parse(source.toString('utf8'));
  const url = await bootWorker();
  async function runResidentTick(script, actor, interrupt) {
    const child = spawn('python3', [fileURLToPath(new URL('./orin_' + script + '_tick.py', import.meta.url))],
      { stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let diagnostics = '';
    let tooLarge = false;
    child.stdout.on('data', part => {
      if (output.length + part.length > 4096) {
        tooLarge = true;
        child.kill();
      } else {
        output += part.toString('utf8');
      }
    });
    child.stderr.on('data', part => { diagnostics = (diagnostics + part.toString('ascii').slice(0, 120)).slice(0, 120); });
    const result = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
      child.stdin.on('error', reject);
    });
    const timer = setTimeout(() => child.kill(), 12000);
    child.stdin.end(JSON.stringify({
      db: join(tmp, 'orin-' + script + '-' + actor.player_id + '.sqlite'), url: url.toString(),
      access_token: actor.access_token, seal, interrupt,
      expected_scope: { world_id: world, genesis_id: genesis, player_id: actor.player_id, controller_id: actor.controller_id },
    }));
    let code;
    try { code = await result; }
    finally { clearTimeout(timer); }
    assert.equal(tooLarge, false);
    assert.ok(!output.includes(seal) && !output.includes(actor.access_token));
    if (code === 82 && interrupt) {
      assert.equal(output, '');
      return { status: 'interrupted' };
    }
    const safe = /^[a-zA-Z_ ]{1,100}$/.test(diagnostics.trim()) ? diagnostics.trim() : '';
    assert.equal(code, 0, script + ' process failed ' + safe);
    return JSON.parse(output);
  }
  const tick = (actor, interrupt = false) => runResidentTick('initiative', actor, interrupt);
  const procure = (actor, interrupt = false) => runResidentTick('procurement', actor, interrupt);
  const fulfill = (actor, interrupt = false) => runResidentTick('fulfillment', actor, interrupt);
  const maintain = actor => runResidentTick('maintenance', actor, false);
  async function post(path, body, token, requestSeal = seal) {
    const response = await runtime.dispatchFetch(new URL(path, url), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-noema-seal': requestSeal,
        ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }
  const resident = async handle => {
    const { body } = await post('/v1/auth/dev-token', { handle, controller_type: 'agent' });
    assert.equal(typeof body.access_token, 'string');
    return body;
  };
  const owner = await resident('annex-owner');
  const visitor = await resident('annex-visitor');
  const beneficiary = await resident('annex-beneficiary');
  async function command(actor, verb, id, args = {}) {
    const { body } = await post('/v1/command', {
      world_id: world, request_id: id, idempotency_key: id, protocol_version: '1', command: verb, arguments: args,
    }, actor.access_token);
    return body;
  }
  const evict = () => runtime.unsafeEvictDurableObject('annex-fixture', 'NoemaWorldDO', { name: world, webSockets: 'close' });
  const openWatchStream = async () => {
    const reply = await runtime.dispatchFetch(new URL('/v1/watch/stream', url), { headers: { Upgrade: 'websocket' } });
    assert.equal(reply.status, 101);
    const socket = reply.webSocket;
    assert.ok(socket);
    const frames = [];
    let disconnected = false;
    socket.addEventListener('message', message => frames.push(String(message.data)));
    socket.addEventListener('close', () => { disconnected = true; });
    socket.accept();
    return {
      async next() {
        const deadline = performance.now() + 5000;
        while (frames.length === 0 && !disconnected && performance.now() < deadline) await delay(10);
        assert.ok(frames.length > 0, 'WATCH socket did not deliver the committed snapshot');
        return JSON.parse(frames.shift());
      },
      async assertQuiet() {
        // Observe one complete existing WATCH pacing window for duplicate delivery.
        await delay(2200);
        assert.equal(disconnected, false);
        assert.equal(frames.length, 0, 'exact Writer replay pushed a duplicate WATCH frame');
      },
      async waitForDisconnect() {
        const deadline = performance.now() + 5000;
        while (!disconnected && performance.now() < deadline) await delay(10);
        assert.equal(disconnected, true, 'evicted WATCH socket did not close');
      },
      close: () => {
        if (!disconnected) socket.close(1000, 'qualification complete');
      },
    };
  };
  const watchFrames = new Map();
  const watch = async (capture) => {
    const response = await runtime.dispatchFetch(new URL('/v1/watch/live', url));
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    const frame = JSON.parse(bytes.toString('utf8'));
    if (capture) {
      assert.equal(watchFrames.has(capture), false);
      assert.ok(bytes.length <= 64 * 1024, 'fixture WATCH capture exceeded the evidence budget');
      for (const credential of [seal, owner.access_token, visitor.access_token, beneficiary.access_token]) {
        assert.ok(!bytes.includes(credential), 'credential in fixture WATCH capture');
      }
      watchFrames.set(capture, {
        capture, sequence: frame.sequence, sha256: createHash('sha256').update(bytes).digest('hex'),
        bytes: bytes.length, body_base64: bytes.toString('base64'),
      });
    }
    return frame;
  };
  const enterOwner = await command(owner, 'ENTER_WORLD', 'owner-enter');
  const enterVisitor = await command(visitor, 'ENTER_WORLD', 'visitor-enter');
  const enterBeneficiary = await command(beneficiary, 'ENTER_WORLD', 'beneficiary-enter');
  assert.equal(enterOwner.ok, true, enterOwner.error?.code);
  assert.equal(enterVisitor.ok, true, enterVisitor.error?.code);
  assert.equal(enterBeneficiary.ok, true, enterBeneficiary.error?.code);

  if (workshopOnly) {
    const ns = await runtime.getDurableObjectNamespace('WORLD_DO', 'annex-fixture');
    const binding = ns.get(ns.idFromName(world));
    const dropLocalWorld = async () => {
      const response = await binding.fetch('https://fixture-do.invalid' + workshopCacheLossPath, { method: 'POST' });
      assert.equal(response.status, 204, 'expected disposable Workshop snapshot root');
      await evict();
    };
    await verifyWorkshopCommission({
      world, genesis, retained, owner, helper: visitor, beneficiary, itemId: wornItemId, evidencePlatform: 'WORKERD',
      post, command, evict, dropLocalWorld, readHead, checkpointPreHead, stageFixtureCheckpoint, counts, pool, watch, openWatchStream,
      stateReads: () => workshopStateReads, writerDiagnostic: () => commissionTrace.at(-1),
    });
    for (const frame of watchFrames.values()) {
      console.log('NOEMA_WORKSHOP_WATCH_FRAME', JSON.stringify(frame));
    }
    return;
  }
  const unplanned = await checkpointPreHead(owner.player_id, beneficiary.player_id);
  const ownerAt = head => head.state_json.players[owner.player_id];
  const ownerLots = head => ownerAt(head).material_lots ?? [];
  assert.equal(unplanned.revision, unplanned.checkpoint_revision);
  assert.equal(unplanned.state_json.projects?.[projectId], undefined);
  assert.deepEqual(ownerLots(unplanned), []);
  await pool.query('INSERT INTO fixture_commission.spec_bundle(world_id,genesis_id,actor_id,controller_id,body)'
    + ' VALUES ($1,$2,$3,$4,$5::jsonb)', [world, genesis, owner.player_id, owner.controller_id, JSON.stringify(retained)]);
  await pool.query('INSERT INTO fixture_commission.lifecycle_scope('
    + 'world_id,owner_actor_id,owner_controller_id,collaborator_actor_id,collaborator_controller_id)'
    + ' VALUES ($1,$2,$3,$4,$5)', [world, owner.player_id, owner.controller_id, visitor.player_id, visitor.controller_id]);
  await evict();
  if (recoveryOnly) {
    const namespace = await runtime.getDurableObjectNamespace('WORLD_DO', 'annex-fixture');
    const worldObject = namespace.get(namespace.idFromName(world));
    const probeInstance = async () => {
      const reply = await worldObject.fetch('https://do/isolated-instance/probe', {
        method: 'POST', headers: { 'x-noema-world-id': world },
      });
      assert.equal(reply.status, 200);
      const identity = await reply.json();
      assert.equal(identity.world_id, world);
      assert.match(identity.instance_id, /^[a-f0-9-]{36}$/);
      return identity.instance_id;
    };
    const { mintControllerToken } = await import(pathToFileURL(repairReplayBundle).href);
    const alternate = await mintControllerToken({ NOEMA_ENV: 'local', TOKEN_SIGNING_SECRET: fixtureSigning }, {
      handle: 'annex-visitor', controllerType: 'agent', playerId: visitor.player_id, controllerId: 'ctrl.agent.annex-alternate',
    });
    const inspect = async actor => {
      const response = await runtime.dispatchFetch(new URL('/v1/fixture/annex-initiative', url), {
        headers: { authorization: 'Bearer ' + actor.access_token, 'x-noema-seal': seal },
      });
      return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
    };
    await verifyCollaboratorRecovery({
      world, genesis, projectId, annexId, outward, fundingLot, retained, unplanned, owner,
      original: visitor, standby: beneficiary, alternate, pool, readHead, stageFixtureCheckpoint,
      tick, command, evict, watch, counts, inspect, post, probeInstance, openWatchStream,
    });
    for (const frame of watchFrames.values()) {
      assert.ok(!Buffer.from(frame.body_base64, 'base64').includes(alternate.access_token),
        'alternate credential in recovery WATCH capture');
      console.log('NOEMA_RECOVERY_WATCH_FRAME', JSON.stringify(frame));
    }
    return;
  }
  if (leaseOnly) {
    const inspect = async actor => {
      const response = await runtime.dispatchFetch(new URL('/v1/fixture/annex-initiative', url), {
        headers: { authorization: 'Bearer ' + actor.access_token, 'x-noema-seal': seal },
      });
      return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
    };
    await verifyExecutionLease({
      world, genesis, projectId, annexId, fundingLot, retained, unplanned, owner, original: visitor, standby: beneficiary,
      pool, readHead, stageFixtureCheckpoint, tick, command, evict, watch, counts, inspect, post,
    });
    return;
  }
  if (renewalOnly) {
    await verifyRenewalOutbox({
      world, projectId, annexId, fundingLot, retained, unplanned, owner, original: visitor,
      standby: beneficiary, pool, readHead, stageFixtureCheckpoint, tick, command, evict, watch, counts, renewalProbe,
    });
    return;
  }
  const sighting = await command(owner, 'OBSERVE', 'survey-existing-site', { observation_schema: 'noema.hosted-observation/1' });
  assert.equal(sighting.observation.location.room_id, parentId);
  assert.equal((await watch()).rooms.some(room => room.room_id === annexId), false);
  const blocked = await command(visitor, 'MOVE', 'before-commission', { exit_id: outward });
  assert.equal(blocked.error?.code, 'MOVE_REJECTED');
  assert.deepEqual(await readHead(), unplanned);

  const boundPacket = (head, key) => ({
    world_id: world, genesis_id: genesis, expected_revision: head.revision, expected_sequence: head.sequence,
    project_id: projectId, project_revision: head.state_json.projects?.[projectId]?.revision ?? 0,
    topology_revision: 4, idempotency_key: key,
  });
  const initialCounts = await counts();
  assert.deepEqual(await tick(visitor), { status: 'waiting', reason: 'waiting_for_eligible_proposer' });
  assert.deepEqual(await tick(owner), { status: 'waiting', reason: 'insufficient_observed_demand' });
  assert.deepEqual(await procure(owner), { status: 'waiting', reason: 'no_observed_annex_need' });
  assert.deepEqual(await readHead(), unplanned);
  assert.deepEqual(await counts(), initialCounts);
  const postDemand = async (actor, suffix, archetype) => {
    const organization = await command(actor, 'ORG_CREATE', 'annex-org-' + suffix, {
      name: 'Annex craft patron ' + suffix, charter: 'Acquire tools for work at the project site',
    });
    assert.equal(organization.ok, true, organization.error?.code);
    const created = organization.events.find(event => event.event_type === 'ORG_CREATE');
    assert.equal(created.payload.creator_id, actor.player_id);
    const orgId = created.payload.org_id;
    const before = await readHead();
    const key = 'annex-contract-' + suffix;
    const args = {
      org_id: orgId, contract_kind: 'CRAFT_ITEM', target_item_archetype: archetype,
      reward_resource: 'influence', reward_amount: 1,
    };
    const posted = await command(actor, 'CONTRACT_POST', key, args);
    assert.equal(posted.ok, true, posted.error?.code);
    const event = posted.events.find(candidate => candidate.event_type === 'ENTITY_CREATE'
      && candidate.payload.operation === 'CONTRACT_POST');
    assert.equal(event.payload.actor_id, actor.player_id);
    assert.equal(event.payload.org_id, orgId);
    assert.equal(event.payload.room_id, parentId);
    const after = await readHead();
    const contract = after.state_json.contracts[event.payload.entity_id];
    assert.equal(contract.status, 'OPEN');
    assert.equal(contract.target_item_archetype, archetype);
    assert.equal(contract.reward_amount, 1);
    assert.equal(contract.reward_resource, 'influence');
    assert.equal(after.state_json.players[actor.player_id].budgets.influence,
      before.state_json.players[actor.player_id].budgets.influence - 1);
    assert.deepEqual(await command(actor, 'CONTRACT_POST', key, args), posted);
    assert.deepEqual(await readHead(), after);
    return { id: contract.contract_id, event: event.event_id };
  };
  const firstDemand = await postDemand(visitor, 'welder', 'arc_welder');
  const oneOrder = await readHead();
  const oneOrderCounts = await counts();
  assert.deepEqual(await tick(owner), { status: 'waiting', reason: 'insufficient_observed_demand' });
  assert.deepEqual(await procure(owner), { status: 'waiting', reason: 'no_observed_annex_need' });
  assert.deepEqual(await readHead(), oneOrder);
  assert.deepEqual(await counts(), oneOrderCounts);
  const secondDemand = await postDemand(beneficiary, 'rig', 'cargo_rig');
  assert.notEqual(secondDemand.id, firstDemand.id);
  const emptyOpportunity = await readHead();
  const beforeEmptyTick = await counts();
  const emptyTick = await tick(owner);
  assert.deepEqual(emptyTick, { status: 'waiting', reason: 'unaffordable_refined_ferrous_quote' });
  assert.deepEqual(await readHead(), emptyOpportunity);
  assert.deepEqual(await counts(), beforeEmptyTick);

  // Exclusive fixture scheduling lets each observation-backed command settle
  // on its observed head. Only the resident process chooses the command.
  await evict();
  const procured = [];
  let readyToPropose = false;
  let procurementColdReplay = false;
  for (let turn = 0; turn < 8; turn++) {
    const before = await readHead();
    const oldCounts = await counts();
    let result = await procure(owner, true);
    if (result.status === 'waiting') {
      assert.equal(result.reason, 'ready_for_annex_proposal');
      assert.deepEqual(await readHead(), before);
      assert.deepEqual(await counts(), oldCounts);
      readyToPropose = true;
      break;
    }
    if (result.status === 'interrupted') {
      assert.ok(procurementAckKey, 'uncertain response must follow the injected Writer acknowledgment loss');
      assert.equal(procurementColdReplay, false);
      const afterLoss = await readHead();
      assert.equal(afterLoss.revision, before.revision + 1);
      const readsBeforeReplay = initiativeReads;
      await evict();
      procurementLookupUnavailable = false;
      result = await procure(owner);
      assert.equal(initiativeReads, readsBeforeReplay, 'restart must replay before fetching any new observation');
      assert.equal(result.operation, 'REFINE');
      assert.equal(result.idempotency_key, procurementAckKey);
      assert.deepEqual(await readHead(), afterLoss);
      procurementColdReplay = true;
    }
    assert.equal(result.status, 'settled', JSON.stringify(result));
    const after = await readHead();
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.sequence, result.sequence);
    assert.equal(procurementCommitAttempts.get(result.idempotency_key), 1);
    const { rows: [receipt] } = await pool.query(
      'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, owner.player_id, result.idempotency_key],
    );
    assert.equal(receipt.outcome.request_id, result.idempotency_key);
    const events = receipt.outcome.events;
    assert.deepEqual(await counts(), {
      events: oldCounts.events + events.length, receipts: oldCounts.receipts + 1, commissions: 0,
    });
    const priorBudget = ownerAt(before).budgets;
    const budget = ownerAt(after).budgets;
    if (result.operation === 'MOVE') {
      const outbound = ownerAt(before).room_id === parentId;
      assert.equal(ownerAt(after).room_id, outbound ? foundryId : parentId);
      assert.deepEqual(ownerLots(after), ownerLots(before));
    } else if (result.operation === 'HARVEST') {
      assert.deepEqual(events.map(event => event.event_type), ['BUDGET_CONSUMED', 'RESOURCE_TRANSFER', 'ENTITY_UPDATE']);
      assert.equal(events[1].payload.from_id, oreSourceId);
      assert.equal(events[1].payload.amount, 4);
      assert.equal(after.state_json.rooms[foundryId].entities.find(entity => entity.entity_id === oreSourceId).stock_amount, 0);
      assert.deepEqual(ownerLots(after), [ferrousLot('SOUND', 4)]);
      assert.equal(budget.storage, priorBudget.storage - 4);
    } else {
      assert.equal(result.operation, 'REFINE');
      assert.deepEqual(events.map(event => event.event_type), ['BUDGET_CONSUMED', 'ENTITY_UPDATE']);
      assert.equal(events[1].payload.entity_id, refineryId);
      assert.deepEqual(ownerLots(after), procured.includes('REFINE') ? [fundingLot] : [ferrousLot('REFINED', 1), ferrousLot('SOUND', 2)]);
      assert.equal(budget.storage, priorBudget.storage + 1);
    }
    procured.push(result.operation);
  }
  assert.equal(readyToPropose, true);
  assert.equal(procurementColdReplay, true);
  assert.deepEqual(procured, ['MOVE', 'HARVEST', 'REFINE', 'REFINE', 'MOVE']);
  const opportunity = await readHead();
  assert.equal(opportunity.revision, opportunity.checkpoint_revision);
  assert.equal(ownerAt(opportunity).room_id, parentId);
  assert.deepEqual(ownerLots(opportunity), [fundingLot]);
  const { rows: [readiness] } = await pool.query(
    "SELECT status, fixture_commission.ferrous_lots_available(state_json, $2) AS eligible,"
      + " fixture_commission.digest(state_json) = state_digest AS digest_matches"
      + " FROM public.noema_world_heads WHERE world_id=$1",
    [world, owner.player_id],
  );
  assert.equal(readiness.status, 'ACTIVE', 'Signed procurement must preserve ACTIVE fixture authority');
  assert.equal(readiness.digest_matches, true, 'Worker and fixture Writer disagree on acquired checkpoint digest');
  assert.equal(readiness.eligible, 2, JSON.stringify({
    storage: ownerAt(opportunity).budgets.storage, lots: ownerLots(opportunity),
    carriedItems: Object.values(opportunity.state_json.items ?? {})
      .filter(item => item.location?.container_entity_id === owner.player_id).length,
    tradeStateType: Array.isArray(opportunity.state_json.trades) ? 'array' : typeof opportunity.state_json.trades,
  }));
  for (const demand of [firstDemand, secondDemand]) {
    assert.equal(opportunity.state_json.contracts[demand.id]?.status, 'OPEN',
      'Signed procurement must preserve the commissioned opportunity');
  }
  console.log('ORIN_HOSTED_ANNEX_PROCUREMENT_OK', JSON.stringify({
    emptyRevision: emptyOpportunity.revision, readyRevision: opportunity.revision,
    operations: procured, coldReplay: procurementColdReplay, writerSubmissions: procurementCommitAttempts.size,
  }));
  const reservation = head => head.state_json.projects[projectId].reservations['reservation.annex.ferrous'];
  let progress = opportunity;
  const operations = [];
  loseFundAck = true;
  loseTaskAck = true;
  for (let turn = 0; turn < 24 && progress.state_json.projects?.[projectId]?.state !== 'VALIDATING'; turn++) {
    const actor = turn % 2 === 0 ? visitor : owner;
    const oldCounts = await counts();
    let result = await tick(actor, true);
    if (result.status === 'waiting') {
      assert.deepEqual(await readHead(), progress);
      assert.deepEqual(await counts(), oldCounts);
      if (actor === owner && operations.length === 0) {
        assert.fail('Eligible owner declined annex proposal: ' + result.reason);
      }
      continue;
    }
    if (result.status === 'interrupted') {
      const replayOperation = operations.includes('PROJECT_FUND') ? 'TASK_COMPLETE' : 'PROJECT_FUND';
      assert.equal(replayOperation === 'PROJECT_FUND' ? fundAckDropped : taskAckDropped, true, JSON.stringify(commissionTrace));
      const afterLoss = await readHead();
      assert.equal(afterLoss.revision, progress.revision + 1);
      const readsBeforeRetry = initiativeReads;
      result = await tick(actor);
      assert.equal(initiativeReads, readsBeforeRetry, 'pending write replay must precede any fresh observation');
      assert.equal(result.operation, replayOperation);
      assert.equal(result.idempotent, true);
      assert.deepEqual(await readHead(), afterLoss);
    } else {
      assert.equal(result.idempotent, false);
    }
    assert.equal(result.status, 'settled', JSON.stringify({ result, commissionTrace }));
    const after = await readHead();
    assert.equal(after.revision, progress.revision + 1, result.operation);
    assert.equal(after.checkpoint_revision, after.revision);
    assert.equal(after.sequence, progress.sequence + 1);
    assert.equal(after.state_json.topology_revision, 4);
    assert.equal(after.state_json.projects[projectId].revision, (progress.state_json.projects?.[projectId]?.revision ?? 0) + 1);
    assert.equal(after.state_json.rooms[annexId], undefined);
    assert.deepEqual(await counts(), { events: oldCounts.events + 1, receipts: oldCounts.receipts + 1, commissions: 0 });
    const { rows } = await pool.query(
      'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, actor.player_id, result.idempotency_key],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].outcome.operation, result.operation);
    if (result.operation === 'PROJECT_PROPOSE') {
      const proof = after.state_json.projects[projectId].demand_evidence;
      assert.equal(proof.schema, 'fixture.annex-contract-demand/v1');
      assert.equal(proof.writer_revision, progress.revision);
      assert.equal(proof.world_sequence, progress.sequence);
      assert.equal(proof.cycle, progress.state_json.cycle);
      assert.deepEqual(proof.contracts.map(contract => [contract.contract_id, contract.posted_event_id]),
        [firstDemand, secondDemand].map(demand => [demand.id, demand.event]));
      assert.deepEqual(proof.contracts.map(contract => contract.item_archetype), ['arc_welder', 'cargo_rig']);
      for (const contract of proof.contracts) {
        const { rows: [source] } = await pool.query(
          'SELECT canonical_digest, sequence, settlement_id FROM public.noema_settled_events WHERE world_id=$1 AND event_id=$2',
          [world, contract.posted_event_id],
        );
        assert.equal(contract.posted_event_digest, source.canonical_digest);
        assert.equal(contract.posted_sequence, source.sequence);
        assert.equal(contract.receipt_settlement_id, source.settlement_id);
      }
      assert.equal(rows[0].outcome.demand_evidence_digest, digest(proof));
      console.log('ORIN_HOSTED_SIGNED_CONTRACT_DEMAND_OK', JSON.stringify({
        zeroDemandRevision: unplanned.revision, oneDemandRevision: oneOrder.revision,
        twoDemandRevision: emptyOpportunity.revision, proposalRevision: after.revision,
        groundedContracts: proof.contracts.length, evidenceDigest: rows[0].outcome.demand_evidence_digest,
      }));
    }
    if (result.operation === 'PROJECT_FUND') {
      assert.deepEqual(ownerLots(progress), [fundingLot]);
      assert.deepEqual(ownerLots(after), []);
      assert.equal(ownerAt(after).budgets.storage, ownerAt(progress).budgets.storage + 2);
      assert.deepEqual(reservation(after), {
        resource_id: refinedResource, material: 'FERROUS_ORE', grade: 'REFINED',
        cost_profile_digest: refinedCostDigest,
        source_owner_player_id: owner.player_id, source_lots: [fundingLot], escrow_lots: [fundingLot],
        reserved: 2, consumed: 0, released: 0, remaining: 2,
      });
    }
    operations.push(result.operation);
    progress = after;
  }
  assert.deepEqual(operations, ['PROJECT_PROPOSE', 'PROJECT_AUTHORIZE', 'PROJECT_FUND', 'COLLABORATOR_JOIN',
    'TASK_ASSIGN', 'TASK_ACCEPT', 'TASK_PROGRESS', 'TASK_COMPLETE', 'PROJECT_VALIDATE']);
  assert.equal(fundAckDropped, true);
  assert.equal(taskAckDropped, true);
  const pre = progress;
  assert.deepEqual(reservation(pre), {
    resource_id: refinedResource, material: 'FERROUS_ORE', grade: 'REFINED',
    cost_profile_digest: refinedCostDigest,
    source_owner_player_id: owner.player_id, source_lots: [fundingLot], escrow_lots: [],
    reserved: 2, consumed: 2, released: 0, remaining: 0,
  });
  assert.equal(pre.state_json.projects[projectId].tasks['task.annex.assemble'].assignee_player_id, visitor.player_id);
  assert.equal(pre.state_json.projects[projectId].state, 'VALIDATING');
  assert.equal(pre.state_json.projects[projectId].validation.result, 'PASSED');
  assert.equal(pre.state_json.projects[projectId].revision, 9);
  // Lifecycle writes bypass the DO, which still holds the pre-project view.
  // Recreate it from the validated checkpoint before the commission trial.
  await evict();
  const waiting = await watch('before');
  assert.equal(waiting.sequence, pre.sequence);
  assert.equal(waiting.rooms.some(room => room.room_id === annexId), false);
  const projectRevision = pre.state_json.projects[projectId].revision;
  console.log('ORIN_HOSTED_ANNEX_INITIATIVE_LIFECYCLE_OK', JSON.stringify({
    noDemandRevision: unplanned.revision, proposalRevision: opportunity.revision + 1, validatedRevision: pre.revision,
    emptyDemandRevision: emptyOpportunity.revision, emptyFundingReason: emptyTick.reason,
    projectRevision, operations: operations.length, rawFerrousHarvested: 4, refinedFerrousReserved: 2,
    refinedFerrousConsumed: 2, fundAckDropped, taskAckDropped,
  }));
  const before = await counts();
  const packet = boundPacket(pre, 'fixture-commission-annex');
  const submit = (actor, body = packet, requestSeal = seal) =>
    post('/v1/fixture/annex-commission', body, actor.access_token, requestSeal);
  assert.ok((await submit(owner, packet, 'invalid')).status >= 400);
  assert.ok((await submit(owner, { ...packet, geometry: {} })).status >= 400);
  assert.ok((await submit(visitor)).status >= 400);
  assert.deepEqual(await counts(), before);

  writeFault = true;
  const failed = await tick(owner);
  writeFault = false;
  assert.equal(failed.status, 'unresolved');
  assert.equal(failed.operation, 'PROJECT_COMMISSION');
  assert.equal(rollbackObserved, true, JSON.stringify({ status: failed.status, commissionTrace }));
  assert.deepEqual(await readHead(), pre);
  assert.deepEqual(await counts(), before);

  loseAck = true;
  const readsBeforeCommissionRetry = initiativeReads;
  const uncertain = await tick(owner, true);
  assert.equal(uncertain.status, 'interrupted');
  assert.equal(ackDropped, true);
  const installed = await readHead();
  assert.equal(installed.revision, pre.revision + 1);
  assert.equal(installed.sequence, pre.sequence + 1);
  assert.equal(installed.state_json.topology_revision, 5);
  assert.equal(installed.state_json.projects[projectId].state, 'COMMISSIONED');
  assert.equal(installed.state_json.projects[projectId].revision, projectRevision + 1);
  assert.deepEqual(reservation(installed), reservation(pre));
  assert.deepEqual(ownerLots(installed), ownerLots(pre));
  assert.deepEqual(ownerAt(installed).budgets, ownerAt(pre).budgets);
  assert.deepEqual(await counts(), { events: before.events + 1, receipts: before.receipts + 1, commissions: 1 });
  await evict();
  const replay = await tick(owner);
  assert.equal(replay.status, 'settled');
  assert.equal(replay.operation, 'PROJECT_COMMISSION');
  assert.equal(replay.idempotent, true);
  assert.equal(replay.idempotency_key, failed.idempotency_key);
  assert.equal(replay.revision, installed.revision);
  assert.equal(initiativeReads, readsBeforeCommissionRetry, 'pending commission replay must precede any fresh observation');
  assert.ok((await submit(owner, { ...packet, idempotency_key: replay.idempotency_key,
    expected_sequence: packet.expected_sequence + 1 })).status >= 400);
  assert.deepEqual(await readHead(), installed);
  const commissionedCounts = await counts();
  assert.deepEqual(await tick(owner), { status: 'waiting', reason: 'commissioned' });
  assert.deepEqual(await tick(visitor), { status: 'waiting', reason: 'commissioned' });
  assert.deepEqual(await readHead(), installed);
  assert.deepEqual(await counts(), commissionedCounts);
  const { rows: [proof] } = await pool.query('SELECT source_envelope, topology_delta, replay_pair_digest'
    + ' FROM fixture_commission.commission_proof WHERE world_id=$1', [world]);
  assert.deepEqual(proof.source_envelope, retained.event);
  assert.deepEqual(proof.topology_delta, retained.topology_delta);
  assert.equal(proof.replay_pair_digest, digest({ event: retained.event, topology_delta: retained.topology_delta }));

  const projected = await watch('installed');
  assert.equal(projected.sequence, installed.sequence);
  const parent = projected.rooms.find(room => room.room_id === parentId);
  assert.deepEqual(parent.exits.filter(exit => exit.direction === 'east').map(exit => exit.to_room_id).sort(),
    [annexId, 'room.hall'].sort());
  assert.ok(process.env.RUNNER_TEMP && isAbsolute(process.env.RUNNER_TEMP));
  const sdk = await stagePreparedSdk({
    directory: join(tmp, 'sdk-prepared-source'),
    checkout: join(process.env.RUNNER_TEMP, 'noema-client'),
    specCompat: new URL('../../../spec-compat.json', import.meta.url),
  });
  const mintedAdmin = await post('/v1/admin/session', { admin_token: fixtureOperator });
  assert.equal(mintedAdmin.status, 200);
  const bridge = await prepareSdkBridge({
    dispatch: (...args) => runtime.dispatchFetch(...args), workerUrl: url,
    actor: visitor, admin: mintedAdmin.body.access_token, world, seal, key: sdkMoveKey,
  });
  const probe = {
    url: bridge.url, config: join(tmp, 'sdk-prepared-config'),
    destination: annexId, key: sdkMoveKey,
    admin: mintedAdmin.body.access_token, token: visitor.access_token,
    scope: { world_id: world, genesis_id: genesis, player_id: visitor.player_id, controller_id: visitor.controller_id },
  };
  let final;
  try {
    await runSdkProbe({ ...probe, mode: 'initial' }, sdk);
    assert.deepEqual(bridge.faults, []);
    assert.deepEqual(bridge.transcript.map(row => row.envelope.command), ['OBSERVE', 'MOVE']);
    const [observed, move] = bridge.transcript;
    assert.equal(observed.ackDropped, false);
    assert.equal(move.ackDropped, true);
    assert.equal(observed.envelope.client_action_sequence, 1);
    assert.equal(observed.outcome.observation.location.room_id, parentId);
    assert.ok(observed.outcome.observation.location.exits.some(route => route.exit_id === outward));
    assert.deepEqual(move.envelope.arguments, { exit_id: outward });
    assert.equal(move.envelope.client_action_sequence, 2);
    assert.equal(move.envelope.client.client_action_sequence, 2);
    assert.equal(move.outcome.observation.location.room_id, annexId);
    const enteredHead = await readHead();
    assert.equal(enteredHead.revision, installed.revision + 1);
    assert.equal(enteredHead.state_json.players[visitor.player_id].room_id, annexId);
    const { rows } = await pool.query(
      'SELECT intent_digest, outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, visitor.player_id, sdkMoveKey],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].intent_digest, digest({
      command: 'MOVE', arguments: { exit_id: outward }, client_action_sequence: 2, protocol_version: '1',
    }));
    assert.deepEqual(rows[0].outcome, move.outcome);
    await evict();
    const inside = await watch('annex-after-restart');
    assert.equal(inside.sequence, installed.sequence + 1);
    const returned = await command(visitor, 'MOVE', 'return-from-annex', { exit_id: inward });
    assert.equal(returned.ok, true, returned.error?.code);
    assert.equal(returned.observation.location.room_id, parentId);
    final = await readHead();
    assert.ok(final.revision > enteredHead.revision);
    const beforeColdReplay = await counts();
    await evict();
    await runSdkProbe({ ...probe, mode: 'replay' }, sdk);
    assert.deepEqual(bridge.faults, []);
    assert.deepEqual(bridge.transcript.map(row => row.envelope.command), ['OBSERVE', 'MOVE', 'MOVE']);
    const replay = bridge.transcript[2];
    assert.equal(replay.ackDropped, false);
    assert.deepEqual(replay.bytes, move.bytes);
    assert.deepEqual(replay.outcome, rows[0].outcome);
    assert.equal(sdkMoveCommitAttempts, 1);
    assert.deepEqual(await readHead(), final);
    assert.deepEqual(await counts(), beforeColdReplay);
    console.log('SDK_PREPARED_HTTP_EXACT_MOVE_RECEIPT_OK', JSON.stringify({
      originalRevision: enteredHead.revision, laterRevision: final.revision,
      actionSequence: 2, ackDropped: true, sameWire: true, sameCanonicalReceipt: true, writerCommits: sdkMoveCommitAttempts,
    }));
  } finally {
    await bridge.close();
  }
  assert.equal(final.sequence, installed.sequence + 2);
  assert.equal((await watch('returned')).sequence, final.sequence);
  assert.equal(final.state_json.players[visitor.player_id].budgets.energy,
    pre.state_json.players[visitor.player_id].budgets.energy - 2);
  assert.equal(final.state_json.rooms[annexId].entities.length, 0);
  assert.deepEqual(final.state_json.annex_materials, pre.state_json.annex_materials);
  assert.equal((await counts()).commissions, 1);
  console.log('SIGNED_ANNEX_WRITER_ROUND_TRIP_OK', JSON.stringify({
    preRevision: pre.revision, commissionRevision: installed.revision, finalSequence: final.sequence,
    rollbackObserved, ackDropped, exactReplay: replay.idempotent, visitorEnergySpent: 2,
  }));
  for (const frame of watchFrames.values()) {
    console.log('NOEMA_ANNEX_WATCH_FRAME', JSON.stringify(frame));
  }
  const act = async (actor, verb, key, args = {}) => {
    const result = await command(actor, verb, key, args);
    assert.equal(result.ok, true, JSON.stringify({ verb, key, error: result.error?.code }));
    return result;
  };
  const missingWorkshop = async key => {
    const head = await readHead();
    const before = await counts();
    const result = await command(beneficiary, 'COMMIT', key, { operation: 'REPAIR', entity_id: wornItemId });
    assert.equal(result.error?.code, 'FORBIDDEN');
    assert.equal(result.error?.message, 'Repairing portable items requires an operational workshop here.');
    assert.deepEqual(await readHead(), head);
    assert.deepEqual(await counts(), before);
  };
  const heldLots = actor => actor.material_lots ?? [];
  const repairArgs = { operation: 'REPAIR', entity_id: wornItemId };
  await act(owner, 'HARVEST', 'annex-workshop-salvage', { entity_id: sourceId, amount: 5 });
  await act(owner, 'MOVE', 'annex-builder-enter', { exit_id: outward });
  await act(beneficiary, 'MOVE', 'annex-beneficiary-enter', { exit_id: outward });
  await missingWorkshop('repair-in-empty-shell');
  const materialHead = await readHead();
  assert.equal(heldLots(materialHead.state_json.players[owner.player_id])
    .filter(lot => lot.material === 'SALVAGE_COMPOSITE').reduce((sum, lot) => sum + lot.amount, 0), 5);
  const built = await act(owner, 'BUILD', 'annex-workshop-build', { operation: 'CONSTRUCT', class: 'workshop' });
  assert.deepEqual(built.events.map(event => event.event_type), ['BUDGET_CONSUMED', 'ENTITY_CREATE']);
  const workshopId = built.events[1].payload.entity_id;
  const construction = await readHead();
  const workshop = head => head.state_json.rooms[annexId].entities.find(entity => entity.entity_id === workshopId);
  assert.equal(workshop(construction)?.infra_type, 'workshop');
  assert.equal(workshop(construction)?.owner_id, owner.player_id);
  assert.equal(workshop(construction)?.in_progress, true);
  assert.notEqual(workshopId, retained.facility.facility_id);
  assert.equal(heldLots(construction.state_json.players[owner.player_id]).length, 0);
  await missingWorkshop('repair-before-workshop-promotion');
  const quorum = [owner, beneficiary, visitor];
  for (const [i, actor] of quorum.entries()) {
    // LOOK refreshes actor presence on the live DO.
    // The fast read-only OBSERVE works on a clone.
    await act(actor, 'LOOK', 'workshop-quorum-presence-' + i);
  }
  const waitingHead = await readHead();
  const waits = [];
  for (const [i, actor] of quorum.entries()) {
    const waited = await act(actor, 'WAIT', 'annex-workshop-wait-' + i);
    waits.push(waited);
    const vote = waited.events.find(event => event.event_type === 'WAIT');
    assert.equal(vote?.payload.cycle_committed, i === quorum.length - 1);
    if (i < quorum.length - 1) assert.deepEqual(await readHead(), waitingHead);
  }
  const promotions = waits.flatMap(outcome => outcome.events ?? []).filter(event => event.event_type === 'ENTITY_UPDATE'
    && event.payload?.operation === 'PROMOTE' && event.payload?.entity_id === workshopId);
  assert.equal(promotions.length, 1);
  assert.equal(promotions[0].payload.set.in_progress, false);
  const ready = await readHead();
  assert.equal(ready.state_json.cycle, construction.state_json.cycle + 1);
  assert.ok(workshop(ready));
  assert.equal(workshop(ready).in_progress, undefined);
  assert.equal(ready.state_json.topology.facilities[retained.facility.facility_id].capability_mode, 'NONFUNCTIONAL');
  const available = await act(beneficiary, 'OBSERVE', 'annex-observe-ready-workshop');
  assert.ok(available.observation.affordances.some(affordance => affordance.operation === 'REPAIR'
    && affordance.target_id === wornItemId && affordance.available));
  assert.equal((await command(owner, 'COMMIT', 'annex-deny-foreign-repair', repairArgs)).error?.code, 'NOT_FOUND');
  assert.deepEqual(await readHead(), ready);

  await act(beneficiary, 'MOVE', 'annex-find-repair-material', { exit_id: inward });
  await act(beneficiary, 'HARVEST', 'annex-repair-material', { entity_id: sourceId, amount: 1 });
  await act(beneficiary, 'MOVE', 'annex-repair-return', { exit_id: outward });
  const beforeRepair = await readHead();
  const beforeBudget = beforeRepair.state_json.players[beneficiary.player_id].budgets;
  assert.deepEqual(heldLots(beforeRepair.state_json.players[beneficiary.player_id]).map(({ material, amount }) => [material, amount]),
    [['SALVAGE_COMPOSITE', 1]]);
  assert.equal(beforeRepair.state_json.items[wornItemId].condition, 60);
  const lostRepair = await command(beneficiary, 'COMMIT', repairKey, repairArgs);
  assert.equal(repairAckDropped, true, lostRepair.error?.code);
  assert.equal(lostRepair.error?.code, 'SETTLEMENT_UNCERTAIN');
  const afterRepair = await readHead();
  assert.equal(afterRepair.revision, beforeRepair.revision + 1);
  assert.equal(afterRepair.sequence, beforeRepair.sequence + 2);
  assert.equal(afterRepair.state_json.items[wornItemId].condition, 95);
  assert.equal(afterRepair.state_json.items[wornItemId].owner_id, beneficiary.player_id);
  const afterBudget = afterRepair.state_json.players[beneficiary.player_id].budgets;
  assert.equal(afterBudget.energy, beforeBudget.energy - 2);
  assert.equal(afterBudget.compute, beforeBudget.compute - 1);
  assert.equal(afterBudget.storage, beforeBudget.storage + 1);
  assert.equal(heldLots(afterRepair.state_json.players[beneficiary.player_id]).length, 0);
  const { rows: [repairReceipt] } = await pool.query(
    'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
    [world, beneficiary.player_id, repairKey],
  );
  assert.deepEqual(repairReceipt.outcome.events.map(event => event.event_type), ['BUDGET_CONSUMED', 'ENTITY_UPDATE']);
  assert.deepEqual(repairReceipt.outcome.events[0].payload.cost_paid, { energy: 2, compute: 1, storage: 1 });
  assert.equal(repairReceipt.outcome.events[1].payload.entity_id, wornItemId);
  assert.equal(repairReceipt.outcome.events[1].payload.set.condition, 95);
  await evict();
  repairLookupUnavailable = false;
  assert.deepEqual(await act(beneficiary, 'COMMIT', repairKey, repairArgs), repairReceipt.outcome);
  assert.equal(repairCommitAttempts, 1);
  assert.deepEqual(await readHead(), afterRepair);
  assert.equal((await command(beneficiary, 'COMMIT', 'annex-deny-empty-cargo', repairArgs)).error?.code, 'BUDGET_EXCEEDED');
  assert.deepEqual(await readHead(), afterRepair);
  const afterWatch = await watch();
  assert.ok(afterWatch.rooms.find(room => room.room_id === annexId)?.entities
    .some(entity => entity.entity_type === 'INFRASTRUCTURE' && /^workshop$/i.test(entity.label) && !entity.in_progress));
  console.log('SIGNED_ANNEX_LEGACY_WORKSHOP_REPAIR_OK', JSON.stringify({
    workshopCycle: ready.state_json.cycle, repairRevision: afterRepair.revision,
    conditionBefore: 60, conditionAfter: 95, energySpent: 2, computeSpent: 1, cargoSpent: 1, repairAckDropped,
  }));

  const maker = visitor;
  fulfillmentFixtureScope = { player_id: maker.player_id, controller_id: maker.controller_id };
  await pool.query('INSERT INTO fixture_fulfillment.scope(world_id,genesis_id,actor_id,controller_id) VALUES ($1,$2,$3,$4)',
    [world, genesis, maker.player_id, maker.controller_id]);
  const makerAt = head => head.state_json.players[maker.player_id];
  assert.equal(makerAt(afterRepair).room_id, parentId);
  const demand = afterRepair.state_json.contracts[secondDemand.id];
  assert.equal(demand.poster_id, beneficiary.player_id);
  assert.equal(demand.status, 'OPEN');

  await act(beneficiary, 'MOVE', 'annex-rig-patron-return', { exit_id: inward });
  const patronView = await act(beneficiary, 'OBSERVE', 'annex-rig-patron-view', {
    observation_schema: 'noema.hosted-observation/1',
  });
  assert.equal(patronView.observation.location.room_id, parentId);
  assert.ok(patronView.observation.open_contracts.some(order => order.contract_id === secondDemand.id));
  assert.ok(!patronView.observation.affordances.some(offer => offer.operation === 'CONTRACT_FULFILL'
    && offer.target_id === secondDemand.id));
  const beforeSelfCheck = await readHead();
  const beforeSelfOrder = await counts();
  const fencedSighting = await post('/v1/command', {
    world_id: world, request_id: 'annex-delivery-head', protocol_version: '1', command: 'OBSERVE',
    arguments: { observation_schema: 'noema.hosted-observation/1', fixture_fulfillment_observe: true },
  }, maker.access_token);
  assert.equal(fencedSighting.status, 200);
  assert.equal(fencedSighting.cache, 'private, no-store');
  assert.equal(fencedSighting.body.observation.sequence, beforeSelfCheck.sequence);
  const makerExpectedHead = fencedSighting.body.fixture_expected_head;
  assert.deepEqual(makerExpectedHead, { world_id: world, genesis_id: genesis, ...fulfillmentFixtureScope,
    revision: beforeSelfCheck.revision, sequence: beforeSelfCheck.sequence });
  const foreignHead = await command(beneficiary, 'COMMIT', 'annex-refused-foreign-maker-head', {
    operation: 'CONTRACT_FULFILL', contract_id: secondDemand.id, fixture_expected_head: makerExpectedHead,
  });
  assert.equal(foreignHead.error?.code, 'FIXTURE_FULFILLMENT_SCOPE_REFUSED');
  const selfOrder = await fulfill(beneficiary);
  assert.deepEqual(selfOrder, { status: 'waiting', reason: 'no_eligible_local_rig_order' });
  assert.deepEqual(await readHead(), beforeSelfCheck);
  assert.deepEqual(await counts(), beforeSelfOrder);

  const selected = [];
  const routes = [];
  const paid = [];
  let made = null;
  let delivery = null;
  let deliveryHead = null;
  let staleDelivery = false;
  let coldReplay = false;
  for (let turn = 0; turn < 14; turn++) {
    const before = await readHead();
    const previousCounts = await counts();
    let result = await fulfill(maker, true);
    let verifiedHead;
    let verifiedCounts;
    if (result.status === 'waiting') {
      if (!delivery) {
        const inspected = await act(maker, 'OBSERVE', 'annex-rig-inspect-wait-' + turn, {
          observation_schema: 'noema.hosted-observation/1',
        });
        const view = inspected.observation;
        console.log('ORIN_HOSTED_ANNEX_FULFILLMENT_WAIT', JSON.stringify({
          reason: result.reason, selected, sequence: view.sequence, room: view.location.room_id,
          materialLots: view.material_lots, budgets: view.budgets, exits: view.location.exits,
          offers: view.affordances.filter(offer => offer.action === 'MOVE' || offer.recipe_id === 'cargo_rig')
            .map(({ action, verb, operation, recipe_id, available, material_deficits, target_id, requires, reason }) =>
              ({ action, verb, operation, recipe_id, available, material_deficits, target_id, requires, reason })),
        }));
      }
      assert.ok(delivery, 'maker stopped before delivery: ' + result.reason);
      assert.equal(result.reason, 'fulfilled_contract');
      assert.deepEqual(await readHead(), deliveryHead);
      assert.deepEqual(await counts(), previousCounts);
      break;
    }
    if (result.status === 'stale_head') {
      assert.equal(staleDelivery, false);
      assert.equal(result.operation, 'CONTRACT_FULFILL');
      assert.equal(result.idempotency_key, fulfillmentStaleKey);
      assert.equal(fulfillmentCommitAttempts.get(fulfillmentStaleKey), 1);
      const advanced = await readHead();
      assert.equal(advanced.revision, before.revision + 1);
      assert.equal(advanced.sequence, before.sequence + 1);
      assert.deepEqual(advanced.state_json.items, before.state_json.items);
      assert.deepEqual(advanced.state_json.contracts, before.state_json.contracts);
      assert.deepEqual(makerAt(advanced).budgets, makerAt(before).budgets);
      assert.deepEqual(await counts(), {
        events: previousCounts.events + 1, receipts: previousCounts.receipts + 1, commissions: 1,
      });
      const missing = await pool.query(
        'SELECT 1 FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
        [world, maker.player_id, fulfillmentStaleKey],
      );
      assert.equal(missing.rowCount, 0);
      staleDelivery = true;
      continue;
    }
    if (result.status === 'interrupted') {
      assert.ok(fulfillmentAckKey, 'maker failed to validate a receipt before the injected delivery response loss');
      assert.equal(coldReplay, false);
      const afterLoss = await readHead();
      assert.equal(afterLoss.revision, before.revision + 1);
      assert.equal(afterLoss.state_json.contracts[secondDemand.id].status, 'FULFILLED');
      verifiedHead = afterLoss;
      verifiedCounts = await counts();
      await act(beneficiary, 'MOVE', 'annex-after-lost-delivery', { direction: 'north' });
      deliveryHead = await readHead();
      assert.equal(deliveryHead.revision, afterLoss.revision + 1);
      assert.equal(deliveryHead.sequence, afterLoss.sequence + 1);
      assert.deepEqual(deliveryHead.state_json.contracts[secondDemand.id], afterLoss.state_json.contracts[secondDemand.id]);
      assert.deepEqual(deliveryHead.state_json.items[made.id], afterLoss.state_json.items[made.id]);
      const afterInterveningCounts = await counts();
      await evict();
      fulfillmentLookupUnavailable = false;
      result = await fulfill(maker);
      assert.equal(result.operation, 'CONTRACT_FULFILL');
      assert.equal(result.idempotency_key, fulfillmentAckKey);
      assert.deepEqual(await readHead(), deliveryHead);
      assert.deepEqual(await counts(), afterInterveningCounts);
      coldReplay = true;
    }
    assert.equal(result.status, 'settled', JSON.stringify(result));
    assert.equal(fulfillmentCommitAttempts.get(result.idempotency_key), 1);
    const after = verifiedHead ?? await readHead();
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.sequence, result.sequence);
    const { rows: [receipt] } = await pool.query(
      'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, maker.player_id, result.idempotency_key],
    );
    assert.equal(receipt.outcome.request_id, result.idempotency_key);
    const events = receipt.outcome.events;
    assert.deepEqual(verifiedCounts ?? await counts(), {
      events: previousCounts.events + events.length, receipts: previousCounts.receipts + 1, commissions: 1,
    });
    switch (result.operation) {
      case 'MOVE': {
        const movement = events.find(event => event.event_type === 'MOVE').payload;
        assert.equal(movement.player_id, maker.player_id);
        assert.equal(movement.from, makerAt(before).room_id);
        assert.equal(movement.to, makerAt(after).room_id);
        routes.push([movement.from, movement.to]);
        break;
      }
      case 'HARVEST': {
        const transfer = events.find(event => event.event_type === 'RESOURCE_TRANSFER').payload;
        assert.equal(transfer.to_id, maker.player_id);
        assert.equal(transfer.amount, 2);
        assert.equal(transfer.grade, 'SOUND');
        paid.push(transfer.from_id);
        break;
      }
      case 'CRAFT': {
        assert.equal(made, null);
        assert.equal(makerAt(before).room_id, annexId);
        assert.deepEqual(heldLots(makerAt(before)).map(({ material, grade, amount }) => [material, grade, amount]).sort(),
          [['FERROUS_ORE', 'SOUND', 2], ['SALVAGE_COMPOSITE', 'SOUND', 2]]);
        assert.deepEqual(events.map(event => event.event_type), ['BUDGET_CONSUMED', 'ENTITY_CREATE']);
        assert.deepEqual(events[0].payload.cost_paid, { energy: 4, compute: 2 });
        const created = events[1].payload;
        assert.equal(created.properties.archetype, 'cargo_rig');
        assert.equal(created.properties.origin_room_id, annexId);
        assert.equal(created.properties.creator_id, maker.player_id);
        assert.deepEqual(heldLots(makerAt(after)), []);
        const item = after.state_json.items[created.entity_id];
        assert.equal(item.equipped_slot, 'RIG_SLOT');
        assert.equal(item.condition, 100);
        assert.equal(item.origin_room_id, annexId);
        made = { id: item.item_id, revision: after.revision };
        break;
      }
      case 'UNEQUIP':
        assert.ok(made);
        assert.equal(before.state_json.items[made.id].equipped_slot, 'RIG_SLOT');
        assert.equal(after.state_json.items[made.id].equipped_slot, undefined);
        break;
      case 'CONTRACT_FULFILL': {
        assert.ok(made);
        assert.equal(delivery, null);
        assert.ok(staleDelivery && coldReplay);
        assert.deepEqual(fulfillmentHeadSeen, { revision: before.revision, sequence: before.sequence });
        const { rows: [origin] } = await pool.query(
          'SELECT f.genesis_id, f.controller_id, f.expected_revision::integer AS revision, f.expected_sequence AS sequence, f.request_id '
          + 'FROM fixture_fulfillment.origin f JOIN public.noema_command_settlements c USING (settlement_id) '
          + 'WHERE c.world_id=$1 AND c.actor_id=$2 AND c.idempotency_key=$3',
          [world, maker.player_id, result.idempotency_key],
        );
        assert.deepEqual(origin, { genesis_id: genesis, controller_id: maker.controller_id,
          revision: before.revision, sequence: before.sequence, request_id: result.idempotency_key });
        assert.equal(makerAt(before).room_id, parentId);
        assert.deepEqual(events.map(event => event.event_type), ['ENTITY_UPDATE', 'RESOURCE_TRANSFER']);
        const destination = { kind: 'ROOM', room_id: parentId };
        assert.deepEqual(events[0].payload, {
          entity_id: made.id,
          set: { owner_id: demand.org_id, steward_id: demand.org_id, location: destination },
          unset: [],
        });
        assert.deepEqual(events[1].payload, {
          transfer_id: 'contract.' + secondDemand.id, from_id: demand.org_id, to_id: maker.player_id,
          resource: 'influence', amount: 1,
        });
        const order = after.state_json.contracts[secondDemand.id];
        const item = after.state_json.items[made.id];
        assert.equal(order.status, 'FULFILLED');
        assert.equal(order.fulfilled_by, maker.player_id);
        assert.equal(after.state_json.contracts[firstDemand.id].status, 'OPEN');
        assert.equal(item.owner_id, demand.org_id);
        assert.equal(item.steward_id, demand.org_id);
        assert.equal(item.origin_room_id, annexId);
        assert.deepEqual(item.location, destination);
        assert.equal(makerAt(after).budgets.storage, makerAt(before).budgets.storage + 2);
        assert.equal(makerAt(after).budgets.influence, makerAt(before).budgets.influence + 1);
        assert.deepEqual(after.state_json.projects[projectId].demand_evidence, pre.state_json.projects[projectId].demand_evidence);
        delivery = after;
        break;
      }
      default:
        assert.fail('unexpected fulfillment operation ' + result.operation);
    }
    selected.push(result.operation);
  }

  assert.ok(delivery && deliveryHead && coldReplay && staleDelivery);
  assert.deepEqual(paid.sort(), [sourceId, rigOreSourceId].sort());
  assert.deepEqual(routes, [[parentId, foundryId], [foundryId, parentId], [parentId, annexId], [annexId, parentId]]);
  assert.deepEqual(selected.sort(), ['MOVE', 'MOVE', 'MOVE', 'MOVE', 'HARVEST', 'HARVEST', 'CRAFT', 'UNEQUIP', 'CONTRACT_FULFILL'].sort());
  const noRepeat = await counts();
  const repeated = await command(maker, 'CONTRACT_FULFILL', 'annex-rig-delivered-fresh-key', { contract_id: secondDemand.id });
  assert.equal(repeated.error?.code, 'NOT_FOUND');
  assert.deepEqual(await readHead(), deliveryHead);
  assert.deepEqual(await counts(), noRepeat);
  console.log('ORIN_HOSTED_ANNEX_AUTONOMOUS_FULFILLMENT_OK', JSON.stringify({
    forgeRevision: made.revision, deliveryRevision: delivery.revision,
    craftOrigin: annexId, deliveredAt: parentId, influencePaid: 1,
    actions: selected.length, writerSubmissions: fulfillmentCommitAttempts.size, coldReplay, staleDelivery,
  }));

  // The same maker process resumes from the completed duty in its existing
  // outbox. Post a new order through the patron's normal signed command.
  assert.equal(deliveryHead.state_json.players[beneficiary.player_id].room_id, foundryId);
  const patronReturn = await act(beneficiary, 'MOVE', 'annex-repeat-patron-to-origin', { direction: 'south' });
  assert.equal(patronReturn.observation.location.room_id, parentId);
  const firstReceiptRows = await pool.query(
    'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
    [world, maker.player_id, fulfillmentAckKey],
  );
  assert.equal(firstReceiptRows.rowCount, 1);
  const beforeLaterPost = await readHead();
  assert.equal(beforeLaterPost.state_json.rooms[foundryId].entities
    .find(entity => entity.entity_id === rigOreSourceId).stock_amount, 2);
  assert.equal(beforeLaterPost.state_json.rooms[parentId].entities
    .find(entity => entity.entity_id === sourceId).stock_amount, 2);
  const postedAgain = await act(beneficiary, 'CONTRACT_POST', 'annex-repeat-post-rig', {
    org_id: demand.org_id, contract_kind: 'CRAFT_ITEM', target_item_archetype: 'cargo_rig',
    reward_resource: 'influence', reward_amount: 1,
  });
  const postEvent = postedAgain.events.find(event => event.payload.operation === 'CONTRACT_POST');
  const secondOrderId = postEvent?.payload.entity_id;
  assert.ok(secondOrderId);
  assert.notEqual(secondOrderId, secondDemand.id);
  const nextHead = await readHead();
  assert.equal(nextHead.state_json.contracts[secondOrderId].status, 'OPEN');
  assert.equal(nextHead.state_json.contracts[secondDemand.id].status, 'FULFILLED');
  assert.equal(nextHead.state_json.players[beneficiary.player_id].budgets.influence,
    beforeLaterPost.state_json.players[beneficiary.player_id].budgets.influence - 1);
  let laterRig = null;
  const laterKeys = new Set();
  const laterActions = [];
  let laterDelivery = null;
  for (let turn = 0; turn < 12; turn++) {
    const before = await readHead();
    const oldCounts = await counts();
    const result = await fulfill(maker);
    if (result.status === 'waiting') {
      assert.ok(laterDelivery, 'second order stopped before delivery: ' + result.reason);
      assert.equal(result.reason, 'fulfilled_contract');
      assert.deepEqual(await readHead(), laterDelivery);
      assert.deepEqual(await counts(), oldCounts);
      break;
    }
    assert.equal(result.status, 'settled', JSON.stringify(result));
    assert.ok(!laterKeys.has(result.idempotency_key));
    assert.equal(fulfillmentCommitAttempts.get(result.idempotency_key), 1);
    laterKeys.add(result.idempotency_key);
    const after = await readHead();
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.sequence, result.sequence);
    const { rows: [receipt] } = await pool.query(
      'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
      [world, maker.player_id, result.idempotency_key],
    );
    assert.equal(receipt.outcome.request_id, result.idempotency_key);
    const events = receipt.outcome.events;
    assert.deepEqual(await counts(), {
      events: oldCounts.events + events.length, receipts: oldCounts.receipts + 1, commissions: 1,
    });
    if (result.operation === 'CRAFT') {
      const creation = events.find(event => event.event_type === 'ENTITY_CREATE').payload;
      assert.equal(creation.properties.origin_room_id, annexId);
      assert.equal(creation.properties.creator_id, maker.player_id);
      assert.equal(creation.properties.archetype, 'cargo_rig');
      assert.notEqual(creation.entity_id, made.id);
      assert.equal(laterRig, null);
      laterRig = creation.entity_id;
    }
    if (result.operation === 'CONTRACT_FULFILL') {
      assert.ok(laterRig);
      assert.deepEqual(events.map(event => event.event_type), ['ENTITY_UPDATE', 'RESOURCE_TRANSFER']);
      assert.equal(events[0].payload.entity_id, laterRig);
      assert.equal(events[1].payload.transfer_id, 'contract.' + secondOrderId);
      assert.equal(events[1].payload.to_id, maker.player_id);
      assert.equal(events[1].payload.amount, 1);
      assert.equal(after.state_json.contracts[secondOrderId].status, 'FULFILLED');
      assert.equal(after.state_json.contracts[secondOrderId].fulfilled_by, maker.player_id);
      assert.equal(after.state_json.items[laterRig].owner_id, demand.org_id);
      assert.equal(after.state_json.items[laterRig].steward_id, demand.org_id);
      assert.deepEqual(after.state_json.items[laterRig].location, { kind: 'ROOM', room_id: parentId });
      assert.equal(after.state_json.items[laterRig].origin_room_id, annexId);
      assert.equal(makerAt(after).budgets.influence, makerAt(before).budgets.influence + 1);
      assert.equal(makerAt(after).budgets.storage, makerAt(before).budgets.storage + 2);
      assert.deepEqual(after.state_json.items[made.id], deliveryHead.state_json.items[made.id]);
      assert.deepEqual(after.state_json.contracts[secondDemand.id], deliveryHead.state_json.contracts[secondDemand.id]);
      laterDelivery = after;
    }
    laterActions.push(result.operation);
  }
  assert.ok(laterDelivery);
  assert.deepEqual(laterActions,
    ['HARVEST', 'MOVE', 'HARVEST', 'MOVE', 'MOVE', 'CRAFT', 'UNEQUIP', 'MOVE', 'CONTRACT_FULFILL']);
  const beforeOldReplay = await counts();
  await evict();
  const oldReplay = await act(maker, 'COMMIT', fulfillmentAckKey, {
    operation: 'CONTRACT_FULFILL', contract_id: secondDemand.id,
    fixture_expected_head: { world_id: world, genesis_id: genesis, ...fulfillmentFixtureScope, ...fulfillmentHeadSeen },
  });
  assert.deepEqual(oldReplay, firstReceiptRows.rows[0].outcome);
  assert.deepEqual(await readHead(), laterDelivery);
  assert.deepEqual(await counts(), beforeOldReplay);
  console.log('ORIN_HOSTED_ANNEX_REPEAT_DUTY_OK', JSON.stringify({
    controllerId: maker.controller_id, firstDeliveryRevision: delivery.revision,
    laterOrderRevision: nextHead.revision, laterDeliveryRevision: laterDelivery.revision,
    laterActions: laterActions.length, distinctItems: true, firstReceiptReplayed: true,
  }));

  await verifyPinnedRepairProvenance({ actor: beneficiary, builder: owner, act, command, evict, watch, before: laterDelivery });
  await verifySignedHarvestProvenance({ actor: beneficiary, act, command, evict, watch });
  const firstRepair = await verifyAutonomousMaintenance({ actor: beneficiary, tick: maintain, evict, watch });
  await verifyOrdinaryMaintenanceWear({ actor: beneficiary, act, tick: maintain, evict, watch });
  const completed = await readHead();
  const beforeReplayCounts = await counts();
  const oldRepair = (await pool.query(
    'SELECT outcome FROM public.noema_command_settlements WHERE world_id=$1 AND actor_id=$2 AND idempotency_key=$3',
    [world, beneficiary.player_id, firstRepair],
  )).rows;
  assert.equal(oldRepair.length, 1);
  assert.equal(oldRepair[0].outcome.events[1].payload.set.condition, 90);
  assert.equal((await watch()).sequence, completed.sequence);
  await evict();
  assert.deepEqual(await act(beneficiary, 'COMMIT', firstRepair, {
    operation: 'REPAIR', entity_id: 'item.fixture.harvest-provenance-welder',
  }), oldRepair[0].outcome);
  assert.deepEqual(await readHead(), completed);
  assert.deepEqual(await counts(), beforeReplayCounts);
  console.log('ORIN_ANNEX_MAINTENANCE_DUTY_RENEWED_OK', JSON.stringify({
    sameController: true, sameOutbox: true, priorReceiptReplayed: true, completedCondition: 97,
  }));
}

try {
  if (bundleOnly) await bootWorker();
  else await main();
} finally {
  await runtime?.dispose();
  await Promise.all([pool?.end(), rpcPool?.end()]);
  await rm(tmp, { recursive: true, force: true });
}
if (!bundleOnly && !recoveryOnly && !leaseOnly && !renewalOnly) {
  // Use the installed disposable schema with a fresh world and Workerd instance.
  // Existing probes finish and dispose their runtime before the recovery run.
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), portText, database, '--collaborator-recovery'], {
    stdio: 'inherit', timeout: 90_000,
  });
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), portText, database, '--execution-lease'], {
    stdio: 'inherit', timeout: 90_000,
  });
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), portText, database, '--renewal-outbox'], {
    stdio: 'inherit', timeout: 90_000,
  });
  execFileSync(process.execPath, [fileURLToPath(new URL('./institution-service-verification.mjs', import.meta.url)), portText, database], {
    stdio: 'inherit', timeout: 90_000,
  });
}
