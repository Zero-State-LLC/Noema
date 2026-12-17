import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as AdapterResponse } from 'miniflare';
import { stageArtificerInputs, verifyArtificerPractice } from './artificer-practice-verification.mjs';
import { establishArtificerPatrons, trainThroughArtificerOrders, writerVerifiedArtificerStallMap }
  from './artificer-order-verification.mjs';
import { scopedReceiptGatewaySource } from './gateway-route.mjs';
import { verifyScopedGatewayReceipts } from './gateway-receipt-checks.mjs';
import { verifyHostedPreparedRunner } from './prepared-runner-verification.mjs';
import { verifyPreparedGenesisFence } from './prepared-genesis-verification.mjs';

const [portText, database, mode] = process.argv.slice(2);
const successionEnabled = mode === '--succession';
const runnerGenesisQualification = mode === '--artificer-runner-genesis';
const runnerQualification = mode === '--artificer-prepared-runner' || runnerGenesisQualification;
const scopedReceiptQualification = mode === '--artificer-scoped-receipts' || runnerQualification;
const orderedArtificer = mode === '--artificer-orders' || scopedReceiptQualification;
const artificerEnabled = mode === '--artificer-practice' || orderedArtificer;
const orinApplicationEnabled = mode === '--orin-application';
const orinStaffingEnabled = mode === '--orin-staffing' || orinApplicationEnabled;
const orinSupplyEnabled = mode === '--orin-contribution-supply' || orinStaffingEnabled;
const orinRechargeEnabled = mode === '--orin-recharge' || orinSupplyEnabled;
const orinCompletionEnabled = mode === '--orin-completion' || orinRechargeEnabled;
const orinServiceEnabled = mode === '--orin-service' || orinCompletionEnabled;
const orinDemandEnabled = mode === '--orin-demand' || orinServiceEnabled;
const activateWatchFixture = orinDemandEnabled || orderedArtificer;
assert.ok(mode === undefined || successionEnabled || artificerEnabled || orinDemandEnabled, 'unknown institution qualification mode');
const bundleOnly = portText === '--bundle-only';
const port = Number(portText);
const pgModule = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
if (!bundleOnly) {
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
  assert.match(database ?? '', /^noema_receipt_test(?:_[a-z0-9]+)?$/);
  assert.ok(isAbsolute(pgModule), 'set NOEMA_VERIFY_PG_MODULE to an absolute local path');
}
const root = process.env.NOEMA_FIXTURE_WORKER_ROOT ?? fileURLToPath(new URL('../', import.meta.url));
const world = 'test.hosted-canonical.receipt-' + randomBytes(5).toString('hex');
const genesis = artificerEnabled ? 'fixture.genesis.artificer-d' : 'fixture.genesis.institution-e';
const successorGenesis = 'fixture.genesis.artificer-successor';
const adapterTarget = 'noema-institution-writer.invalid';
const signingSecret = randomBytes(32).toString('hex');
const seal = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';
const entry = 'room.anchor';
const institution = 'Chargeworks';
const demandText = 'Please establish a public charging point here.';
const willingnessText = 'I can serve as Quartermaster.';

function rechargeRequest(observation, recipient) {
  if (!observation.in_world || observation.budgets.energy >= 7
      || observation.affordances.some(row => row.operation === 'RECHARGE')) return null;
  const localMessage = observation.affordances.some(row =>
    row.verb === 'MESSAGE' && row.target_id === recipient && row.available === true);
  return localMessage ? { recipient_id: recipient, text: demandText } : null;
}

function formationIntent(observation, frame) {
  if (!observation.in_world || frame.world_id !== observation.world_id || frame.sequence !== observation.sequence
      || frame.organizations.some(row => row.name === institution)
      || observation.affordances.some(row => row.operation === 'RECHARGE')
      || !observation.affordances.some(row => row.operation === 'ORG_CREATE' && row.available === true)) return null;
  const nearby = new Set(observation.affordances.filter(row => row.verb === 'MESSAGE').map(row => row.target_id));
  const requesters = new Set(observation.messages.filter(message =>
    nearby.has(message.sender_id) && message.delivered_cycle === observation.cycle && message.text === demandText)
    .map(message => message.sender_id));
  return requesters.size >= 2 ? { name: institution, charter: 'Provide public energy at the landing.' } : null;
}
const quarry = 'entity.acceptance-source';
const fixtureName = 'institution-service';
const objectClass = 'InstitutionFixtureWorld';
const cacheProbe = '/__verify/cache-loss';
const metaProbe = '/__verify/genesis';
const successorProbe = '/__verify/successor-genesis';
const activateProbe = '/__verify/activate-orin-fixture';
const stem = join(root, 'src');
const tmp = await mkdtemp(join(tmpdir(), 'noema-institution-'));
const bundle = join(tmp, 'institution.mjs');
const libraryBundle = join(tmp, 'canonical.mjs');
const options = { host: '127.0.0.1', port, database, user: 'postgres', connectionTimeoutMillis: 3000, statement_timeout: 5000 };
const Pool = bundleOnly ? null : createRequire(import.meta.url)(pgModule).Pool;
const pool = Pool ? new Pool(options) : null;
const writer = Pool ? new Pool({ ...options, options: '-c role=service_role' }) : null;
let runtime;
let stateReads = 0;
let receiptLookups = 0;
let scopedWrites = 0;
let writerSubmissions = 0;
let scopedMaker;
const runnerKeys = [];
const firstSendFences = new Map();
const fenceAttempts = [];

const jsonArgs = new Set(['p_events','p_state_json','p_outcome','p_delta_patch','p_peer_receipts']);
const readRpcs = new Set(['noema_get_command_settlement','noema_get_checkpoint_and_deltas','receipt_fixture_resolve']);
const rpcs = new Set(['noema_commit_canonical_settlement','noema_commit_command_settlement',
  'noema_get_command_settlement','noema_get_checkpoint_and_deltas']);
if (scopedReceiptQualification) rpcs.add('receipt_fixture_resolve');
const metaFields = 'world_id,sequence,cycle,genesis_id,status,settlement_health,updated_at,revision,ledger_head_event_id,state_digest,writer_generation,ledger_head_digest';
const stateFields = metaFields + ',state_json';
const projections = new Set([metaFields, stateFields, 'revision,writer_generation,sequence,ledger_head_digest']);
const reply = (value, status = 200) => new AdapterResponse(JSON.stringify(value),
  { status, headers: { 'content-type': 'application/json' } });
const digest = value => 'sha256:' + createHash('sha256').update(value).digest('hex');

function scopedFixtureCredential(actor, controller = actor.controller_id) {
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = encode({ typ: 'access', controller_type: 'agent', world_id: world,
    provenance: 'internal_test_world', player_id: actor.player_id, controller_id: controller,
    agent_id: actor.agent_id, sid: 'sess.' + randomBytes(6).toString('hex'),
    jti: randomBytes(8).toString('hex'), iat: now, exp: now + 600,
    scopes: ['noema.player.read', 'noema.world.observe', 'noema.action.submit'] });
  const payload = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + claims;
  return { ...actor, controller_id: controller,
    access_token: payload + '.' + createHmac('sha256', signingSecret).update(payload).digest('base64url') };
}

async function outbound(request) {
  const url = new URL(request.url);
  assert.equal(url.origin, 'https://' + adapterTarget);
  if (request.method === 'GET' && url.pathname === '/rest/v1/noema_world_heads') {
    assert.equal(url.searchParams.get('world_id'), 'eq.' + world);
    const projection = url.searchParams.get('select');
    assert.ok(projections.has(projection), 'unexpected canonical head projection');
    if (projection === stateFields) stateReads++;
    const { rows } = await pool.query(
      'SELECT row_to_json(h) head FROM (SELECT ' + projection + ' FROM public.noema_world_heads WHERE world_id=$1) h',
      [world]);
    return reply(rows.map(row => row.head));
  }
  // Count every non-read Writer request before any assertion can reject it.
  const requested = url.pathname.startsWith('/rest/v1/rpc/') ? url.pathname.slice('/rest/v1/rpc/'.length) : null;
  if (!readRpcs.has(requested)) writerSubmissions++;
  assert.equal(request.method, 'POST');
  assert.ok(url.pathname.startsWith('/rest/v1/rpc/'));
  let rpc = url.pathname.slice('/rest/v1/rpc/'.length);
  assert.ok(rpcs.has(rpc), 'unexpected Writer RPC');
  const body = JSON.parse(await request.text());
  assert.equal(body.p_world_id, world);
  if (rpc === 'receipt_fixture_resolve') receiptLookups++;
  let fenceAttempt;
  const fixtureKey = runnerQualification ? /^req\.[0-9a-f]{32}$/ : /^trial\.order\.[1-3]\.(craft|fulfill)$/;
  if (scopedReceiptQualification && rpc === 'noema_commit_command_settlement'
      && fixtureKey.test(body.p_idempotency_key ?? '')) {
    assert.equal(body.p_actor_id, scopedMaker.player_id);
    assert.equal(body.p_genesis_id, runnerGenesisQualification ? successorGenesis : genesis);
    assert.equal(body.p_outcome.provenance.player_id, scopedMaker.player_id);
    assert.equal(body.p_outcome.provenance.controller_id, scopedMaker.controller_id);
    assert.equal((body.p_peer_receipts ?? []).length, 0);
    body.p_force_checkpoint ??= false;
    body.p_is_checkpoint ??= null;
    body.p_delta_patch ??= null;
    body.p_peer_receipts ??= [];
    body.p_scope_controller_id = scopedMaker.controller_id;
    rpc = 'receipt_fixture_commit_primary';
    if (runnerGenesisQualification) {
      const fence = firstSendFences.get(body.p_idempotency_key);
      assert.ok(fence, 'Writer candidate must match a frozen preparation');
      assert.equal(body.p_actor_id, fence.actor);
      assert.equal(body.p_scope_controller_id, fence.controller);
      assert.equal(body.p_intent_digest, fence.intentDigest);
      body.p_expected_prepared_genesis_id = fence.genesis;
      rpc = 'receipt_fixture_commit_prepared';
      fenceAttempt = { key: body.p_idempotency_key, candidate: body.p_genesis_id, expected: fence.genesis };
      fenceAttempts.push(fenceAttempt);
    }
    scopedWrites++;
    if (runnerQualification) runnerKeys.push(body.p_idempotency_key);
  }
  const keys = Object.keys(body);
  assert.ok(keys.every(key => /^p_[a-z_]+$/.test(key)));
  const named = keys.map((key, index) => key + ' => $' + (index + 1)).join(',');
  const args = keys.map(key => jsonArgs.has(key) && body[key] !== null ? JSON.stringify(body[key]) : body[key]);
  try {
    const { rows } = await writer.query('SELECT public.' + rpc + '(' + named + ') AS reply', args);
    if (fenceAttempt) fenceAttempt.committed = rows[0].reply.ok === true && rows[0].reply.idempotent === false;
    if (rpc === 'receipt_fixture_resolve' && receiptLookups === 1 && rows[0].reply?.status !== 'COMMITTED') {
      const expected = await pool.query(
        'SELECT r.intent_digest = $4 AS intent_matches, s.controller_id = $5 AS controller_matches,'
        + ' s.genesis_id = $6 AS origin_genesis_matches, h.genesis_id = $6 AS head_genesis_matches,'
        + ' r.outcome->\'settled\' = \'true\'::jsonb AS outcome_settled,'
        + ' r.outcome->\'provenance\'->>\'controller_id\' = $5 AS outcome_controller_matches,'
        + ' r.outcome->\'provenance\'->>\'player_id\' = $2 AS outcome_player_matches,'
        + ' c.world_id = $1 AS settlement_world_matches'
        + ' FROM public.noema_command_settlements r'
        + ' LEFT JOIN public.receipt_fixture_scope s USING (command_identity)'
        + ' LEFT JOIN public.noema_world_heads h ON h.world_id = r.world_id'
        + ' LEFT JOIN public.noema_canonical_settlements c ON c.settlement_id = r.settlement_id'
        + ' WHERE r.world_id = $1 AND r.actor_id = $2 AND r.idempotency_key = $3',
        [body.p_world_id, body.p_actor_id, body.p_idempotency_key, body.p_intent_digest,
          body.p_controller_id, body.p_genesis_id]);
      console.error('Scoped fixture first Writer lookup unresolved ' + JSON.stringify(expected.rows[0] ?? {}));
    }
    return reply(rows[0].reply);
  } catch (error) {
    const code = /^[A-Z_]+$/.test(error.message) ? error.message : error.code;
    if (fenceAttempt) fenceAttempt.failure = code;
    if (rpc === 'receipt_fixture_commit_primary' || rpc === 'receipt_fixture_resolve') {
      console.error('Scoped fixture Writer rejected ' + rpc + ' (' + code + ')');
    }
    return reply({ code }, 409);
  }
}

async function buildRuntime() {
  const options = { format: 'esm', platform: 'node', target: 'es2022', bundle: true, external: ['cloudflare:*'] };
  await build({ ...options, outfile: bundle, stdin: { resolveDir: stem, loader: 'ts', sourcefile: 'institution-fixture.ts',
    contents: `
      import worker, { NoemaWorldDO as World } from './index';
      import { readWorldHead } from './settle';
      ${scopedReceiptQualification ? scopedReceiptGatewaySource({ runner: runnerQualification }) : ''}
      ${scopedReceiptQualification ? `export default { async fetch(request, env, ctx) {
        return (await scopedReceiptGateway(request, env, ${JSON.stringify(world)})) ?? worker.fetch(request, env, ctx);
      } };` : 'export default worker;'}
      export class ${objectClass} extends World {
        private stores: DurableObjectStorage;
        private scope: string | undefined;
        private fixtureEnv: Env;
        constructor(state, env) {
          super(state, env);
          this.stores = state.storage;
          this.fixtureEnv = env;
          this.scope = env.NOEMA_ENV === 'local' ? env.DEFAULT_WORLD_ID : undefined;
        }
        async fetch(request) {
          const url = new URL(request.url);
          if (url.origin === 'https://fixture-do.invalid' && request.method === 'POST' &&
              this.scope === ${JSON.stringify(world)}) {
            if (url.pathname === ${JSON.stringify(metaProbe)}) {
              if (await this.stores.get('world_meta')) return new Response(null, { status: 409 });
              await this.stores.put('world_meta', { status: 'DEMO_SEED', settlement_health: 'HEALTHY',
                config_frozen: false, genesis_id: ${JSON.stringify(genesis)} });
              return new Response(null, { status: 204 });
            }
            if (${activateWatchFixture} && url.pathname === ${JSON.stringify(activateProbe)}) {
              const before = await this.stores.get('world_meta');
              const response = await readWorldHead(this.fixtureEnv, this.scope, { mode: 'meta', strict: true });
              const head = response.ok ? response.head : null;
              if (before?.status !== 'DEMO_SEED' || before.genesis_id !== ${JSON.stringify(genesis)}
                  || head?.world_id !== this.scope || head.genesis_id !== before.genesis_id
                  || head.status !== 'ACTIVE' || head.settlement_health !== 'HEALTHY') {
                return new Response(null, { status: 409 });
              }
              await this.stores.put('world_meta', { ...before, status: head.status });
              return new Response(null, { status: 204 });
            }
            if (url.pathname === ${JSON.stringify(cacheProbe)}) {
              return new Response(null, { status: await this.stores.delete('world') ? 204 : 409 });
            }
            if (${runnerGenesisQualification} && url.pathname === ${JSON.stringify(successorProbe)}) {
              const before = await this.stores.get('world_meta');
              const response = await readWorldHead(this.fixtureEnv, this.scope, { mode: 'meta', strict: true });
              const head = response.ok ? response.head : null;
              if (before?.genesis_id !== ${JSON.stringify(genesis)}
                  || head?.genesis_id !== ${JSON.stringify(successorGenesis)}
                  || head.world_id !== this.scope || head.status !== 'ACTIVE' || head.settlement_health !== 'HEALTHY') {
                return new Response(null, { status: 409 });
              }
              await this.stores.put('world_meta', { ...before, genesis_id: head.genesis_id, status: head.status });
              await this.stores.delete('world');
              return new Response(null, { status: 204 });
            }
          }
          return super.fetch(request);
        }
      }
    ` } });
  await build({ ...options, outfile: libraryBundle, stdin: { resolveDir: stem, contents:
    "export { canonicalStateDigestView } from './canonical-state'; export { commandReceiptBinding } from './settle';" } });
}

async function head() {
  const { rows } = await pool.query(
    'SELECT world_id,revision::integer,sequence,state_json,state_digest,genesis_id,writer_generation,status,settlement_health,'
      + 'ledger_head_digest FROM public.noema_world_heads WHERE world_id=$1', [world]);
  assert.equal(rows.length, 1);
  return rows[0];
}

async function counts() {
  const { rows } = await pool.query(
    'SELECT (SELECT count(*)::integer FROM public.noema_settled_events WHERE world_id=$1) AS events,'
      + ' (SELECT count(*)::integer FROM public.noema_command_settlements WHERE world_id=$1) AS receipts', [world]);
  return rows[0];
}

async function stageFixtureStartingConditions(library, founder, first, second) {
  const before = await head();
  const state = structuredClone(before.state_json);
  assert.equal(before.genesis_id, genesis);
  assert.equal(state.entry_room_id, entry);
  assert.deepEqual(state.organizations, {});
  const here = state.rooms[entry].entities;
  assert.ok(here.every(entity => entity.infra_type !== 'generator'));
  const source = here.find(e => e.entity_id === quarry);
  assert.ok(source);
  Object.assign(source, { stock_amount: 12, max_stock: 12, regen_rate: 0 });
  state.players[first.player_id].budgets.energy = 3;
  state.players[second.player_id].budgets.energy = 5;
  state.sequence = before.sequence + 1;
  const material = await library.canonicalStateDigestView(state);
  const event = {
    event_id: world + '.controlled-fixture-conditions', world_id: world, sequence: state.sequence, cycle: state.cycle,
    event_type: 'ENTITY_UPDATE', previous_digest: before.ledger_head_digest,
    payload: { entity_id: quarry, set: { stock_amount: 12 }, unset: [] },
  };
  const key = 'scenario-e-fixture-start';
  const { rows } = await writer.query(
    'SELECT public.noema_commit_command_settlement('
      + '$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'
      + 'p_allow_bootstrap := false,p_force_checkpoint := true,p_is_checkpoint := true) AS reply',
    [world + '.controlled-start', world, before.revision, before.writer_generation, genesis, 'ACTIVE', 'HEALTHY',
      JSON.stringify(material.state_view), material.canonical_json, material.state_digest,
      JSON.stringify([{ ...event, digest: digest(JSON.stringify(event)), player_id: 'system.fixture' }]),
      founder.player_id, key, digest(world + '.' + key), '{"ok":true}']);
  assert.equal(rows[0].reply.ok, true);
}

function success(result, label) {
  assert.equal(result.ok, true, label + ': ' + String(result.error?.code ?? 'unknown'));
  return result;
}

async function transferQuartermaster({
  founder, operator, actors, enroll, command, settled, commit, observe, org, office,
  organization, generator, stock, head, counts, coldRestart, writerStateReads, captureWatch,
}) {
  const successor = await enroll('successor');
  assert.ok(actors.every(actor => actor.player_id !== successor.player_id
    && actor.controller_id !== successor.controller_id), 'succession requires a distinct signed identity');
  actors.push(successor);
  success(await command(successor, 'ENTER_WORLD', 'enter.successor'), 'successor enters');
  const designation = { office_id: office, successors: [successor.player_id] };
  const vacancy = { office_id: office };

  async function refuses(actor, operation, key, args) {
    const before = await head();
    const beforeCounts = await counts();
    const refusal = await commit(actor, operation, key, args);
    assert.equal(refusal.ok, false);
    assert.equal(refusal.error?.code, 'FORBIDDEN');
    assert.deepEqual(refusal.events ?? [], []);
    assert.deepEqual(await head(), before);
    assert.deepEqual(await counts(), beforeCounts);
  }
  await refuses(founder, 'ORG_SUCCESSION_DESIGNATE', 'nonmember-cannot-succeed', designation);
  assert.equal((await organization()).governance_rule.admission_mode, 'INVITE_ONLY');
  const joined = await settled(founder, 'ORG_MEMBER_ADD', 'admit-successor', {
    org_id: org, agent_id: successor.player_id, role: 'member',
  });
  const membership = joined.events.find(event => event.event_type === 'ORG_MEMBER_ADD');
  assert.equal(membership.payload.agent_id, successor.player_id);
  assert.equal(membership.payload.role, 'member');
  await refuses(operator, 'ORG_SUCCESSION_DESIGNATE', 'incumbent-cannot-designate', designation);
  await refuses(successor, 'ORG_OFFICE_VACATE', 'candidate-cannot-vacate', vacancy);
  const designated = await settled(founder, 'ORG_SUCCESSION_DESIGNATE', 'designate-successor', designation);
  const decision = designated.events.find(event => event.event_type === 'ENTITY_UPDATE');
  assert.equal(decision.payload.entity_id, office);
  assert.deepEqual(decision.payload.set.successors, [successor.player_id]);
  assert.equal(decision.payload.set.designated_by, founder.player_id);

  const priorOrganization = await organization();
  const priorGenerator = await generator();
  const priorStock = await stock();
  assert.equal(priorOrganization.offices[office].holder_player_id, operator.player_id);
  const designationReads = writerStateReads();
  await coldRestart();
  const incumbentView = await observe(operator, 'observe-retained-designation');
  const ownsHarvest = observation => observation.affordances.find(action => action.operation === 'HARVEST'
    && action.acting_for === org && action.office_id === office && action.target_id === quarry && action.available);
  assert.ok(ownsHarvest(incumbentView), 'the original quartermaster could not exercise the retained treasury grant');
  assert.ok(writerStateReads() > designationReads, 'designation recovery did not read the Writer');
  assert.deepEqual((await organization()).offices[office].succession.successors, [successor.player_id]);
  const retired = await settled(operator, 'ORG_OFFICE_VACATE', 'vacate-quartermaster', vacancy);
  assert.deepEqual(retired.events.map(event => event.event_type), ['BUDGET_CONSUMED', 'ENTITY_UPDATE', 'ENTITY_UPDATE']);
  assert.equal(retired.events[1].payload.entity_id, office);
  assert.equal(retired.events[1].payload.set.office_status, 'VACANT');
  assert.deepEqual(retired.events[1].payload.unset, ['holder_player_id']);
  assert.equal(retired.events[2].payload.entity_id, office);
  assert.equal(retired.events[2].payload.set.office_status, 'OCCUPIED');
  assert.equal(retired.events[2].payload.set.succession_from, operator.player_id);
  assert.equal(retired.events[2].payload.set.succession_to, successor.player_id);
  const inherited = await organization();
  const role = inherited.offices[office];
  assert.deepEqual(Object.keys(inherited.offices), [office]);
  assert.equal(role.status, 'OCCUPIED');
  assert.equal(role.holder_player_id, successor.player_id);
  assert.equal(role.authority_profile, 'OPERATE_RESOURCE_ACCOUNT');
  assert.deepEqual(role.history.map(row => [row.kind, row.holder_player_id]), [
    ['ASSIGNED', operator.player_id], ['VACATED', operator.player_id], ['ASSIGNED', successor.player_id],
  ]);
  assert.deepEqual(inherited.members, priorOrganization.members);
  assert.deepEqual(inherited.governance_rule, priorOrganization.governance_rule);
  assert.deepEqual(inherited.treasury, priorOrganization.treasury);
  assert.deepEqual(await generator(), priorGenerator);
  assert.ok(inherited.members.some(member => member.agent_id === operator.player_id && member.role === 'member'));

  const successionReads = writerStateReads();
  await coldRestart();
  const successorOffer = ownsHarvest(await observe(successor, 'observe-successor-cold'));
  assert.ok(successorOffer, 'cold successor had no scoped treasury affordance');
  assert.ok(writerStateReads() > successionReads, 'successor recovery did not read the Writer');
  const formerOffer = ownsHarvest(await observe(operator, 'observe-former-cold'));
  assert.equal(formerOffer, undefined);
  const harvest = { entity_id: successorOffer.target_id, amount: 1, acting_for: successorOffer.acting_for,
    office_id: successorOffer.office_id };
  await refuses(operator, 'HARVEST', 'former-quartermaster-no-debit', harvest);
  assert.equal(await stock(), priorStock);
  const successorHold = (await head()).state_json.players[successor.player_id].budgets.storage;
  const paid = await settled(successor, 'HARVEST', 'successor-treasury-harvest', harvest);
  assert.deepEqual(paid.events.find(event => event.event_type === 'RESOURCE_TRANSFER').payload,
    { kind: 'harvest', from_id: quarry, to_id: org, resource: 'storage', amount: 1 });
  assert.equal(await stock(), priorStock - 1);
  assert.equal((await organization()).treasury.storage, priorOrganization.treasury.storage + 1);
  assert.equal((await head()).state_json.players[successor.player_id].budgets.storage, successorHold);
  assert.deepEqual(await generator(), priorGenerator);

  const publicAfter = await captureWatch(null);
  assert.deepEqual(publicAfter.organizations.find(row => row.org_id === org).offices,
    [{ title: 'Quartermaster', status: 'OCCUPIED', holder_label: 'successor' }]);
  assert.ok(JSON.stringify(publicAfter).includes('A designated successor has taken an institution office.'));
  return { vacancy, retired, successor, vacancySequence: retired.events.at(-1).sequence,
    treasuryDutySequence: paid.events.at(-1).sequence };
}

async function runOrinChoice(packet, script = './orin_institution_probe.py', interruptExit = null) {
  const child = spawn('python3', ['-B', '-s', fileURLToPath(new URL(script, import.meta.url))], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, TMPDIR: tmp },
  });
  let output = Buffer.alloc(0);
  let diagnostic = '';
  child.stdout.on('data', chunk => {
    if (output.length + chunk.length > 4096) {
      child.kill();
      return;
    }
    output = Buffer.concat([output, chunk]);
  });
  child.stderr.on('data', chunk => {
    diagnostic = (diagnostic + chunk.toString('ascii')).slice(0, 120);
  });
  const completion = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
    child.stdin.on('error', () => child.kill());
  });
  const timer = setTimeout(() => child.kill(), 20_000);
  child.stdin.end(JSON.stringify(packet));
  try {
    const status = await completion;
    const safeDiagnostic = /^[a-zA-Z_]{1,80}$/.test(diagnostic.trim()) ? diagnostic.trim() : '';
    if (interruptExit !== null) {
      assert.equal(status, interruptExit, 'fixture Orin process must exit immediately after settlement ' + safeDiagnostic);
      assert.equal(output.length, 0, 'interrupted process must not return a receipt or order witness');
      return;
    }
    assert.equal(status, 0, 'fixture Orin probe failed ' + safeDiagnostic);
    assert.ok(!output.includes(packet.token), 'fixture token must not enter probe output');
    return JSON.parse(output.toString('utf8'));
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const provenancePaths = ['index.ts','world-do.ts','world-actions.ts','actions.ts','offices.ts','settle.ts','mini-chamber.ts','items.ts','practice.ts'];
  const provenance = Object.fromEntries(await Promise.all(provenancePaths.map(async name => [name,
    digest(await readFile(join(stem, name)))])));
  await buildRuntime();
  const library = await import(pathToFileURL(libraryBundle).href);
  assert.equal(typeof library.canonicalStateDigestView, 'function');
  if (bundleOnly) {
    console.log('INSTITUTION_SERVICE_WORKER_BUNDLE_OK', JSON.stringify(provenance));
    return;
  }
  runtime = new Miniflare(convertV4MiniflareOptions({
    name: fixtureName, modules: true, rootPath: tmp, scriptPath: bundle, host: '127.0.0.1', port: 0, cf: false,
    compatibilityDate: '2026-08-01', compatibilityFlags: ['nodejs_compat'],
    durableObjects: { WORLD_DO: { className: objectClass, useSQLite: true } },
    bindings: { DEFAULT_WORLD_ID: world, NOEMA_ENV: 'local', NOEMA_PROTOCOL_VERSION: '1',
      TOKEN_SIGNING_SECRET: signingSecret, NOEMA_COMMAND_RECEIPTS: '1', NOEMA_CHECKPOINT_INTERVAL: '1',
      SUPABASE_URL: 'https://' + adapterTarget, SUPABASE_SERVICE_ROLE_KEY: 'local-adapter', NOEMA_ALLOW_PROD_BOOTSTRAP: '1' },
    outboundService: outbound,
    ...(scopedReceiptQualification ? { serviceBindings: { SCOPED_RECEIPT_WRITER: request => {
      assert.equal(request.method, 'POST');
      assert.equal(new URL(request.url).pathname, '/rest/v1/rpc/receipt_fixture_resolve');
      return outbound(request);
    } } } : {}),
  }));
  const url = await runtime.ready;
  assert.equal(url.hostname, '127.0.0.1');
  const namespace = await runtime.getDurableObjectNamespace('WORLD_DO', fixtureName);
  const object = namespace.get(namespace.idFromName(world));
  const evict = () => runtime.unsafeEvictDurableObject(fixtureName, objectClass, { name: world, webSockets: 'close' });
  async function direct(path) {
    const out = await object.fetch('https://fixture-do.invalid' + path, { method: 'POST' });
    assert.equal(out.status, 204, path);
  }
  async function post(path, body, token) {
    const response = await runtime.dispatchFetch(new URL(path, url), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-noema-seal': seal,
        ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    return response.json();
  }
  async function requestScopedReceipt(body, token) {
    const response = await runtime.dispatchFetch(new URL('/__verify/scoped-receipt', url), {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    return { status: response.status, cacheControl: response.headers.get('Cache-Control'), body: await response.json() };
  }
  async function scopedCounts() {
    const { rows } = await pool.query(
      'SELECT count(*)::integer AS scopes FROM public.receipt_fixture_scope AS s '
      + 'JOIN public.noema_command_settlements AS r USING (command_identity) WHERE r.world_id=$1', [world]);
    return { ...(await counts()), scopes: rows[0].scopes };
  }
  async function enroll(handle) {
    const actor = await post('/v1/auth/dev-token', { handle, controller_type: 'agent' });
    assert.equal(typeof actor.access_token, 'string');
    assert.match(actor.player_id, /^player[.]/);
    assert.match(actor.controller_id, /^ctrl[.]/);
    return actor;
  }
  await direct(metaProbe);
  const [founder, operator, first, second] = await Promise.all(['founder','operator','first','second'].map(enroll));
  if (scopedReceiptQualification) scopedMaker = scopedFixtureCredential(first);
  const patrons = orderedArtificer ? [founder, operator, await enroll('third-patron')] : [];
  const actors = orderedArtificer ? [...patrons, first, second] : [founder, operator, first, second];
  assert.equal(new Set(actors.map(actor => actor.controller_id)).size, actors.length);
  assert.equal(new Set(actors.map(actor => actor.player_id)).size, actors.length);
  const command = (actor, verb, key, args = {}) => post('/v1/command', { request_id: key,
    idempotency_key: key, world_id: world, protocol_version: '1', command: verb, arguments: args }, actor.access_token);
  const commit = (actor, operation, key, args) => command(actor,
    ['CONSTRUCT','BUILD_CONTRIBUTE'].includes(operation) ? 'BUILD' : 'COMMIT', key, { operation, ...args });
  const observe = async (actor, key, expectedGenesis = genesis) => {
    const result = success(await command(actor, 'OBSERVE', key,
      { observation_schema: 'noema.hosted-observation/1' }), key);
    for (const [field, value] of Object.entries({
      identity_schema: 'noema.observation-identity/1', player_id: actor.player_id, controller_id: actor.controller_id,
      world_id: world, genesis_id: expectedGenesis,
    })) assert.equal(result.observation[field], value, field);
    return result.observation;
  };
  for (const actor of actors) {
    success(await command(actor, 'ENTER_WORLD', 'enter.' + actor.player_id), 'enter');
  }
  const patronsWithStalls = orderedArtificer ? await establishArtificerPatrons(patrons, settled) : [];
  if (artificerEnabled) {
    await stageArtificerInputs({
      library, head, writer, digest, world, genesis, trained: first, control: second, patrons: patronsWithStalls,
    });
  } else {
    await stageFixtureStartingConditions(library, founder, first, second);
  }
  const writerVerifiedStallMap = orderedArtificer
    ? await writerVerifiedArtificerStallMap(patronsWithStalls, head, entry, genesis) : null;
  if (activateWatchFixture) {
    const activatedHead = await head();
    const activatedCounts = await counts();
    await direct(activateProbe);
    assert.deepEqual(await head(), activatedHead);
    assert.deepEqual(await counts(), activatedCounts);
  }
  await direct(cacheProbe);
  await evict();

  const watchCaptures = [];
  async function captureWatch(name) {
    const before = await head();
    const beforeCounts = await counts();
    const response = await runtime.dispatchFetch(new URL('/v1/watch/live', url));
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.length <= 64 * 1024, 'scenario WATCH capture exceeded evidence budget');
    const body = bytes.toString('utf8');
    assert.ok(!/"(?:holder_player_id|authority_profile|ledger_head_digest|controller_id|player_id|treasury|succession_from|succession_to|successors|designated_by)"\s*:/.test(body));
    assert.ok(!body.includes(demandText) && !body.includes(willingnessText),
      'private institutional communication entered public WATCH');
    for (const actor of actors) {
      for (const value of [actor.access_token, actor.controller_id, actor.player_id]) {
        assert.ok(!body.includes(value), 'private authority in institution WATCH capture');
      }
    }
    const frame = JSON.parse(body);
    assert.equal(frame.world_id, world);
    assert.equal(frame.projection, 'public');
    assert.equal(frame.sequence, before.sequence);
    if (orderedArtificer) {
      assert.equal(frame.watch_live, 'watch-live/1.0');
      assert.equal(frame.world_status, 'ACTIVE');
      assert.equal(frame.freshness, 'live');
    }
    assert.deepEqual(await head(), before);
    assert.deepEqual(await counts(), beforeCounts);
    if (name) watchCaptures.push({ capture: name, sequence: frame.sequence,
      sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, body_base64: bytes.toString('base64') });
    return frame;
  }

  async function verifySettlement(actor, key, suppliedResult) {
    const { rows } = await pool.query(
      'SELECT e.event_id,e.event_type,e.sequence::integer,e.payload,e.player_id,e.controller_id,r.outcome '
        + 'FROM public.noema_settled_events e JOIN public.noema_command_settlements r USING (settlement_id) '
        + 'WHERE r.world_id=$1 AND r.actor_id=$2 AND r.idempotency_key=$3 ORDER BY e.sequence', [world, actor.player_id, key]);
    assert.ok(rows.length > 0);
    const result = success(suppliedResult ?? rows[0].outcome, key);
    assert.equal(rows.length, result.events.length);
    for (const [index, row] of rows.entries()) {
      const event = result.events[index];
      assert.equal(row.player_id, actor.player_id);
      assert.equal(row.controller_id, actor.controller_id);
      assert.equal(row.event_id, event.event_id);
      assert.equal(row.event_type, event.event_type);
      assert.equal(row.sequence, event.sequence);
      assert.deepEqual(row.payload, event.payload);
      assert.deepEqual(row.outcome, result);
    }
    return result;
  }

  async function settled(actor, operation, key, args) {
    const result = success(await (['MESSAGE', 'MOVE', 'TRADE'].includes(operation) ? command(actor, operation, key, args)
      : commit(actor, operation, key, args)), operation);
    return verifySettlement(actor, key, result);
  }

  if (artificerEnabled) {
    const cold = async () => { await direct(cacheProbe); await evict(); };
    if (runnerGenesisQualification) {
      await verifyPreparedGenesisFence({
        maker: first, patron: patronsWithStalls[0], world, genesis, successorGenesis, seal,
        url: url.origin, temporaryRoot: tmp, runOrinChoice, head, scopedCounts, settled, verifySettlement,
        observe, commandReceiptBinding: library.commandReceiptBinding, requestScopedReceipt,
        post, pool, installSuccessor: async () => { await direct(successorProbe); await evict(); },
        firstSendFences, fenceAttempts, scopedFixtureCredential, commitRequests: () => writerSubmissions,
      });
      return;
    }
    if (runnerQualification) {
      await verifyHostedPreparedRunner({
        maker: first, patron: patronsWithStalls[0], world, genesis, seal,
        url: url.origin, temporaryRoot: tmp, runOrinChoice, head, scopedCounts, settled,
        verifySettlement, cold, runnerKeys, reads: () => receiptLookups, scopedFixtureCredential,
      });
      return;
    }
    const custodyPath = orderedArtificer ? join(await mkdtemp(join(tmp, 'artificer-controller-')), 'orders.sqlite') : null;
    const orderScope = { world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
      controller_id: first.controller_id, player_id: first.player_id };
    const readOnlyQualification = scopedReceiptQualification ? {
      verify: (envelope, original) => verifyScopedGatewayReceipts({
        request: requestScopedReceipt, world, genesis, head, counts: scopedCounts, envelope, original,
        maker: scopedFixtureCredential(first), other: scopedFixtureCredential(second),
        alternate: scopedFixtureCredential(first, 'ctrl.fixture.alternate'), unscoped: first,
      }),
      read: async (envelope, original) => {
        const recovered = await requestScopedReceipt({ world_id: world, genesis_id: genesis, envelope },
          scopedFixtureCredential(first).access_token);
        assert.equal(recovered.status, 200);
        assert.equal(recovered.cacheControl, 'private, no-store');
        assert.equal(recovered.body.status, 'COMMITTED');
        assert.equal(recovered.body.genesis_id, genesis);
        assert.deepEqual(recovered.body.outcome, original);
      },
      counts: scopedCounts,
    } : null;
    const placeAndTrain = orderedArtificer ? () => trainThroughArtificerOrders({
      patrons: patronsWithStalls, maker: first, head, counts, cold, settled, verifySettlement, captureWatch, post,
      writerReads: () => stateReads, scope: orderScope, readOnlyQualification,
      run: async (packet, custodyMode) => {
        const before = { receiptLookups, scopedWrites, stateReads };
        const token = scopedReceiptQualification && custodyMode ? scopedFixtureCredential(first).access_token
          : first.access_token;
        const result = await runOrinChoice({
          ...packet, url: url.origin, token, seal, scope: orderScope,
          ...(custodyMode === 'interrupt_delivery' ? { stall_map: writerVerifiedStallMap } : {}),
          ...(custodyMode ? { custody: { mode: custodyMode, path: custodyPath },
            receipt_lookup: scopedReceiptQualification } : {}),
        }, './orin_artificer_orders_probe.py', custodyMode === 'interrupt_craft' ? 73 :
          custodyMode === 'interrupt_delivery' ? 74 : null);
        if (scopedReceiptQualification && custodyMode === 'recover_delivery') {
          assert.deepEqual({ receiptLookups, scopedWrites, stateReads },
            { ...before, receiptLookups: before.receiptLookups + 1 },
            'terminal recovery calls only the scoped read RPC');
        } else if (scopedReceiptQualification && custodyMode === 'interrupt_delivery') {
          assert.equal(receiptLookups, before.receiptLookups + 1, 'craft is recovered through the signed read path');
          assert.equal(scopedWrites, before.scopedWrites + 1, 'only delivery writes after craft recovery');
        } else if (scopedReceiptQualification && custodyMode === 'interrupt_craft') {
          assert.equal(receiptLookups, before.receiptLookups);
          assert.equal(scopedWrites, before.scopedWrites + 1);
        }
        return result;
      },
    }) : undefined;
    await verifyArtificerPractice({
      trained: first, control: second, observe, settled, commit, head, counts, cold, placeAndTrain,
      writerReads: () => stateReads,
    });
    return;
  }

  const before = await observe(first, 'observe-before-service');
  assert.equal(before.budgets.energy, 3);
  assert.ok(!before.affordances.some(a => a.operation === 'RECHARGE' && a.available));
  const beforeOrganization = await captureWatch('before-formation');
  assert.ok(!beforeOrganization.organizations.some(item => item.name === institution));
  const planned = async (phase, execute = false) => {
    if (!orinDemandEnabled) return formationIntent(await observe(founder, `observe-demand.${phase}`), await captureWatch(null));
    const publicFrame = await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const choice = await runOrinChoice({
      url: url.origin, token: founder.access_token, seal, execute, public_frame: publicFrame,
      scope: { world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
        controller_id: founder.controller_id, player_id: founder.player_id },
    });
    if (execute) {
      assert.deepEqual(choice, { decision: 'formed', request_id: 'form', wire: ['DISCOVERY', 'OBSERVE', 'ORG_CREATE'] });
      return verifySettlement(founder, 'form');
    }
    assert.deepEqual(choice, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
    assert.deepEqual(await head(), before);
    assert.deepEqual(await counts(), beforeCounts);
    return null;
  };
  assert.equal(await planned('none'), null);
  const request = async (actor, key) => {
    const args = rechargeRequest(await observe(actor, 'observe-request.' + key), founder.player_id);
    assert.ok(args, 'requester lacks a current signed local message offer or does not need recharge');
    const sent = await settled(actor, 'MESSAGE', key, args);
    const message = sent.events.find(event => event.event_type === 'MESSAGE');
    const delivered = sent.events.find(event => event.event_type === 'MESSAGE_DELIVERED');
    assert.equal(message.payload.sender_id, actor.player_id);
    assert.equal(delivered.payload.recipient_id, founder.player_id);
    assert.equal(delivered.payload.message_id, message.payload.message_id);
  };
  await request(first, 'request-first');
  assert.equal(await planned('one'), null);
  await request(first, 'duplicate-request-sender');
  assert.equal(await planned('duplicate'), null);
  await request(second, 'request-second');
  const plan = await planned('two', orinDemandEnabled);
  assert.ok(plan, 'two distinct signed requests did not establish an eligible formation intent');
  const formation = orinDemandEnabled ? plan : await settled(founder, 'ORG_CREATE', 'form', plan);
  const org = formation.events.find(e => e.event_type === 'ORG_CREATE').payload.org_id;
  const organization = async () => (await head()).state_json.organizations[org];
  assert.equal((await organization()).treasury.storage, 0);
  const designation = await settled(founder, 'ORG_OFFICE_CREATE', 'office', {
    org_id: org, display_name: 'Quartermaster', authority_profile: 'OPERATE_RESOURCE_ACCOUNT',
  });
  const office = designation.events.find(e => e.event_type === 'ENTITY_CREATE').payload.entity_id;
  const joinArgs = { org_id: org };
  const assignArgs = { office_id: office, agent_id: operator.player_id };
  const staffingEnvelopes = new Map();
  async function plannedStaffing(actor, operation, args, execute) {
    const publicFrame = await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const choice = await runOrinChoice({
      url: url.origin, token: actor.access_token, seal, public_frame: publicFrame, execute,
      scope: { world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
        controller_id: actor.controller_id, player_id: actor.player_id },
      staffing: { arguments: { operation, ...args } },
    });
    if (!execute) {
      assert.deepEqual(choice, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
      assert.deepEqual(await head(), before);
      assert.deepEqual(await counts(), beforeCounts);
      return;
    }
    const key = operation === 'ORG_JOIN' ? 'voluntary-join' : 'grant';
    const { staffing_envelope: envelope, ...decision } = choice;
    assert.deepEqual(decision, {
      decision: operation === 'ORG_OFFICE_ASSIGN' ? 'acknowledged' : 'executed',
      action: operation, request_id: key, wire: ['DISCOVERY', 'OBSERVE', operation],
    });
    assert.equal(envelope.command, 'COMMIT');
    assert.equal(envelope.request_id, key);
    assert.equal(envelope.idempotency_key, key);
    assert.equal(envelope.world_id, world);
    assert.deepEqual(envelope.arguments, { operation, ...args });
    assert.ok(Number.isSafeInteger(envelope.client_action_sequence) && envelope.client_action_sequence > 0);
    const receipt = await verifySettlement(actor, key);
    if (operation === 'ORG_OFFICE_ASSIGN') assert.equal(receipt.settled, false);
    staffingEnvelopes.set(key, envelope);
    return receipt;
  }
  const canJoin = observation => observation.affordances.some(row =>
    row.operation === 'ORG_JOIN' && row.org_id === org && row.available === true);
  assert.equal(canJoin(await observe(operator, 'observe-charter-unpublished')), false);
  if (orinStaffingEnabled) await plannedStaffing(operator, 'ORG_JOIN', joinArgs, false);
  assert.equal((await commit(operator, 'ORG_JOIN', 'join-before-charter', joinArgs)).error?.code, 'FORBIDDEN');
  const publication = {
    org_id: org,
    governance_rule: {
      decision: { offices: [office], quorum: 1 },
      appointment: { mechanism: 'DESIGNATED' },
      jurisdiction: { rooms: [entry] },
      enforcement: { operation: 'ORG_JOIN' },
      failure: { on_vacancy: 'REFUSE', on_deadlock: 'REFUSE' },
      evidence: { record: 'PUBLIC_NOTICE' },
      admission_mode: 'OPEN_CHARTER',
    },
  };
  assert.equal((await commit(first, 'ORG_OFFICE_ACT', 'outsider-publish', publication)).error?.code, 'FORBIDDEN');
  const charter = await settled(founder, 'ORG_OFFICE_ACT', 'publish-charter', publication);
  assert.equal((await organization()).governance_rule.admission_mode, 'OPEN_CHARTER');
  assert.deepEqual((await organization()).members, [{ agent_id: founder.player_id, role: 'founder' }]);
  const offer = await observe(operator, 'observe-join-offer');
  assert.equal(canJoin(offer), true);
  if (orinStaffingEnabled) assert.ok(!(await organization()).invited_player_ids?.includes(operator.player_id));
  const joined = orinStaffingEnabled ? await plannedStaffing(operator, 'ORG_JOIN', joinArgs, true)
    : await settled(operator, 'ORG_JOIN', 'voluntary-join', joinArgs);
  const joining = joined.events.find(event => event.event_type === 'ORG_MEMBER_ADD');
  assert.equal(joining.payload.agent_id, operator.player_id);
  assert.equal(joining.payload.authorized_by, founder.player_id);
  const assigned = { org_id: org, ...assignArgs };
  let grant;
  let applicationEnvelope;
  let applicationReceipt;
  async function plannedApplication(witness, execute) {
    const publicFrame = await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const choice = await runOrinChoice({
      url: url.origin, token: operator.access_token, seal, public_frame: publicFrame, execute,
      scope: { world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
        controller_id: operator.controller_id, player_id: operator.player_id },
      application: { membership_event: witness },
    });
    if (!execute) {
      assert.deepEqual(choice, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
      assert.deepEqual(await head(), before);
      assert.deepEqual(await counts(), beforeCounts);
      return;
    }
    const { application_envelope: envelope, ...decision } = choice;
    assert.deepEqual(decision, {
      decision: 'executed', action: 'MESSAGE', request_id: 'offer-willingness', wire: ['DISCOVERY', 'OBSERVE', 'MESSAGE'],
    });
    assert.equal(envelope.command, 'MESSAGE');
    assert.equal(envelope.request_id, 'offer-willingness');
    assert.equal(envelope.idempotency_key, 'offer-willingness');
    assert.equal(envelope.world_id, world);
    assert.deepEqual(envelope.arguments, { recipient_id: founder.player_id, text: willingnessText });
    assert.ok(Number.isSafeInteger(envelope.client_action_sequence) && envelope.client_action_sequence > 0);
    applicationReceipt = await verifySettlement(operator, 'offer-willingness');
    applicationEnvelope = envelope;
    return applicationReceipt;
  }
  if (orinStaffingEnabled) {
    await plannedStaffing(operator, 'ORG_JOIN', joinArgs, false);
    await plannedStaffing(founder, 'ORG_OFFICE_ASSIGN', assignArgs, false);
    let volunteered;
    if (orinApplicationEnabled) {
      assert.equal(joining.sequence, (await head()).sequence);
      const readsBefore = stateReads;
      await direct(cacheProbe);
      await evict();
      volunteered = await plannedApplication(joining, true);
      assert.ok(stateReads > readsBefore, 'application must follow cold Writer recovery of the joined world');
      await plannedApplication(joining, false);
    } else {
      volunteered = await settled(operator, 'MESSAGE', 'offer-willingness', {
        recipient_id: founder.player_id, text: willingnessText,
      });
    }
    const message = volunteered.events.find(event => event.event_type === 'MESSAGE');
    const delivered = volunteered.events.find(event => event.event_type === 'MESSAGE_DELIVERED');
    assert.equal(message.payload.sender_id, operator.player_id);
    assert.equal(delivered.payload.recipient_id, founder.player_id);
    assert.equal(delivered.payload.message_id, message.payload.message_id);
    assert.equal((await organization()).offices[office].requires_track, undefined);
    grant = await plannedStaffing(founder, 'ORG_OFFICE_ASSIGN', assignArgs, true);
    assert.deepEqual(grant.events.find(event => event.event_type === 'ENTITY_UPDATE').payload.set, {
      office_status: 'OCCUPIED', holder_player_id: operator.player_id, institution_id: org, office_kind: 'INSTITUTION_OFFICE',
    });
    await plannedStaffing(founder, 'ORG_OFFICE_ASSIGN', assignArgs, false);
  } else {
    grant = await settled(founder, 'ORG_OFFICE_ASSIGN', 'grant', assigned);
  }
  await settled(founder, 'ORG_OFFICE_ACT', 'close-charter', {
    ...publication, governance_rule: { ...publication.governance_rule, admission_mode: 'INVITE_ONLY' },
  });
  for (const actor of [first, second]) {
    assert.equal(canJoin(await observe(actor, 'observe-charter-closed.' + actor.player_id)), false);
  }
  assert.equal((await commit(first, 'ORG_JOIN', 'join-after-closure', joinArgs)).error?.code, 'FORBIDDEN');
  assert.equal((await organization()).governance_rule.admission_mode, 'INVITE_ONLY');
  await evict();
  assert.deepEqual((await organization()).members, [
    { agent_id: founder.player_id, role: 'founder' }, { agent_id: operator.player_id, role: 'member' },
  ]);
  const role = (await organization()).offices[office];
  assert.equal(role.status, 'OCCUPIED');
  assert.equal(role.holder_player_id, operator.player_id);
  assert.equal(role.authority_profile, 'OPERATE_RESOURCE_ACCOUNT');
  const formed = await captureWatch('office-occupied');
  assert.deepEqual(formed.organizations.find(item => item.org_id === org).offices,
    [{ title: 'Quartermaster', status: 'OCCUPIED', holder_label: 'operator' }]);

  const harvest = { entity_id: quarry, amount: 5, acting_for: org, office_id: office };
  assert.equal((await commit(first, 'HARVEST', 'unauthorized', harvest)).error?.code, 'FORBIDDEN');
  const stock = async () => (await head()).state_json.rooms[entry].entities.find(e => e.entity_id === quarry).stock_amount;
  assert.equal(await stock(), 12);
  assert.equal((await organization()).treasury.storage, 0);

  let completionEnvelope;
  let supplyEnvelope;
  async function plannedService(action, key, constructionEvent, personalSupply = false) {
    const publicFrame = await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const choice = await runOrinChoice({
      url: url.origin, token: operator.access_token, seal, public_frame: publicFrame, execute: Boolean(action),
      scope: { world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
        controller_id: operator.controller_id, player_id: operator.player_id },
      service: { org_id: org, office_id: office,
        ...(constructionEvent ? { construction_event: constructionEvent } : {}),
        ...(personalSupply ? { contribution_supply: true } : {}) },
    });
    if (action) {
      const { completion_envelope: envelope, supply_envelope: supply, ...decision } = choice;
      assert.deepEqual(decision, { decision: 'executed', action, request_id: key, wire: ['DISCOVERY', 'OBSERVE', action] });
      if (action === 'BUILD_CONTRIBUTE') {
        assert.equal(envelope.command, 'BUILD');
        assert.equal(envelope.request_id, key);
        assert.equal(envelope.idempotency_key, key);
        assert.equal(envelope.world_id, world);
        assert.deepEqual(envelope.arguments, { operation: action, entity_id: constructionEvent.payload.entity_id });
        assert.ok(Number.isSafeInteger(envelope.client_action_sequence) && envelope.client_action_sequence > 0);
        completionEnvelope = envelope;
      } else {
        assert.equal(envelope, undefined);
      }
      if (personalSupply) {
        assert.equal(supply.command, 'COMMIT');
        assert.equal(supply.request_id, key);
        assert.equal(supply.idempotency_key, key);
        assert.equal(supply.world_id, world);
        assert.deepEqual(supply.arguments, { operation: 'HARVEST', entity_id: quarry, amount: 1 });
        assert.ok(Number.isSafeInteger(supply.client_action_sequence) && supply.client_action_sequence > 0);
        supplyEnvelope = supply;
      } else {
        assert.equal(supply, undefined);
      }
      return verifySettlement(operator, key);
    }
    assert.deepEqual(choice, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
    assert.deepEqual(await head(), before);
    assert.deepEqual(await counts(), beforeCounts);
    return null;
  }

  const funded = orinServiceEnabled ? await plannedService('HARVEST', 'fund')
    : await settled(operator, 'HARVEST', 'fund', harvest);
  assert.deepEqual(funded.events.find(e => e.event_type === 'RESOURCE_TRANSFER').payload,
    { kind: 'harvest', from_id: quarry, to_id: org, resource: 'storage', amount: 5 });
  assert.equal(await stock(), 7);
  assert.equal((await organization()).treasury.storage, 5);
  const built = orinServiceEnabled ? await plannedService('CONSTRUCT', 'build')
    : await settled(operator, 'CONSTRUCT', 'build', { class: 'generator', acting_for: org, office_id: office });
  const constructionEvent = built.events.find(e => e.event_type === 'ENTITY_CREATE');
  const id = constructionEvent.payload.entity_id;
  const generator = async () => (await head()).state_json.rooms[entry].entities.find(e => e.entity_id === id);
  assert.equal((await organization()).treasury.storage, 0);
  assert.equal((await generator()).owner_id, org);
  assert.equal((await generator()).steward_id, org);
  assert.equal((await generator()).condition, 100);
  assert.equal((await generator()).in_progress, true);
  if (orinServiceEnabled) await plannedService(null);
  const label = (await generator()).label;
  const developing = await captureWatch('generator-under-construction');
  assert.equal(developing.rooms.find(room => room.room_id === entry).entities.find(entity => entity.label === label).in_progress, true);
  const args = { entity_id: id };
  const rechargeEnvelopes = new Map();
  async function plannedRecharge(actor, key, execute) {
    const publicFrame = await captureWatch(null);
    const before = await head();
    const beforeCounts = await counts();
    const choice = await runOrinChoice({
      url: url.origin, token: actor.access_token, seal, public_frame: publicFrame, execute,
      scope: { world_id: world, genesis_id: genesis, profile: 'hosted', protocol: 'agent-protocol/v1',
        controller_id: actor.controller_id, player_id: actor.player_id },
      beneficiary: { entity_id: id, request_id: key },
    });
    if (!execute) {
      assert.deepEqual(choice, { decision: 'abstain', wire: ['DISCOVERY', 'OBSERVE'] });
      assert.deepEqual(await head(), before);
      assert.deepEqual(await counts(), beforeCounts);
      return;
    }
    const { recharge_envelope: envelope, ...decision } = choice;
    assert.deepEqual(decision, {
      decision: 'executed', action: 'RECHARGE', request_id: key, wire: ['DISCOVERY', 'OBSERVE', 'RECHARGE'],
    });
    assert.equal(envelope.command, 'RECHARGE');
    assert.equal(envelope.request_id, key);
    assert.equal(envelope.idempotency_key, key);
    assert.equal(envelope.world_id, world);
    assert.deepEqual(envelope.arguments, args);
    assert.ok(Number.isSafeInteger(envelope.client_action_sequence) && envelope.client_action_sequence > 0);
    rechargeEnvelopes.set(key, envelope);
    return verifySettlement(actor, key);
  }
  if (orinRechargeEnabled) await plannedRecharge(first, 'first-service', false);
  assert.equal((await commit(first, 'RECHARGE', 'too-early', args)).error?.code, 'FORBIDDEN');
  assert.equal((await observe(first, 'observe-no-service')).budgets.energy, 3);
  const scaffoldHead = await head();
  const witnessFile = join(tmp, 'chargeworks-construction-event.json');
  if (orinCompletionEnabled) {
    assert.equal(constructionEvent.sequence, scaffoldHead.sequence);
    assert.equal(constructionEvent.payload.room_id, entry);
    assert.equal(constructionEvent.payload.owner_id, org);
    assert.deepEqual(constructionEvent.payload.properties,
      { infra_type: 'generator', creator_id: operator.player_id, in_progress: true });
    await writeFile(witnessFile, JSON.stringify(constructionEvent), { mode: 0o600, flag: 'wx' });
  }
  const reserve = async () => (await head()).state_json.players[operator.player_id];
  const lotUnits = player => (player.material_lots ?? []).reduce((sum, lot) => sum + lot.amount, 0);
  let personalSupply;
  let startingFreeStorage;
  if (orinSupplyEnabled) {
    const before = await reserve();
    startingFreeStorage = before.budgets.storage;
    assert.equal(lotUnits(before), 0);
    assert.equal((await organization()).treasury.storage, 0);
    personalSupply = await plannedService('HARVEST', 'contribution-material', constructionEvent, true);
    const resource = personalSupply.events.find(event => event.event_type === 'RESOURCE_TRANSFER').payload;
    assert.deepEqual(resource, {
      kind: 'harvest', from_id: quarry, to_id: operator.player_id, resource: 'materials', amount: 1, grade: 'SOUND',
    });
    const after = await reserve();
    assert.equal(after.budgets.storage, startingFreeStorage - 1);
    assert.equal(lotUnits(after), 1);
    assert.equal((await organization()).treasury.storage, 0);
  } else {
    await settled(operator, 'HARVEST', 'contribution-material', { entity_id: quarry, amount: 1 });
  }
  let activated;
  if (orinCompletionEnabled) {
    const afterHarvest = await head();
    assert.equal(afterHarvest.revision, scaffoldHead.revision + 1);
    assert.deepEqual(await generator(), scaffoldHead.state_json.rooms[entry].entities.find(e => e.entity_id === id));
    const readsBefore = stateReads;
    await direct(cacheProbe);
    await evict();
    const witness = JSON.parse(await readFile(witnessFile, 'utf8'));
    assert.deepEqual(witness, constructionEvent);
    activated = await plannedService('BUILD_CONTRIBUTE', 'commission', witness);
    assert.ok(stateReads > readsBefore, 'scaffold continuation must read canonical state after eviction');
  } else {
    activated = await settled(operator, 'BUILD_CONTRIBUTE', 'commission', args);
  }
  assert.equal(activated.events.find(e => e.event_type === 'ENTITY_UPDATE').payload.completed, true);
  assert.equal((await generator()).in_progress, undefined);
  if (orinCompletionEnabled) await plannedService(null, null, constructionEvent);
  if (orinSupplyEnabled) {
    const after = await reserve();
    assert.equal(after.budgets.storage, startingFreeStorage);
    assert.equal(lotUnits(after), 0);
    await plannedService(null, null, constructionEvent, true);
  }
  assert.equal(await stock(), 6);

  async function recharge(actor, label, energy, condition) {
    const observation = await observe(actor, 'observe.' + label);
    assert.equal(observation.budgets.energy, energy);
    const offer = observation.affordances.find(row => row.operation === 'RECHARGE' && row.available && row.target_id === id);
    assert.ok(offer, 'the resident did not receive the authorized current RECHARGE affordance');
    const result = orinRechargeEnabled ? await plannedRecharge(actor, label, true)
      : await settled(actor, offer.operation, label, { entity_id: offer.target_id });
    const paid = result.events.find(e => e.event_type === 'ENTITY_UPDATE').payload;
    assert.deepEqual(paid, { entity_id: id, field: 'condition', from: condition, to: condition - 2,
      actor_id: actor.player_id, operation: 'RECHARGE', energy_delta: 4 });
    const current = (await head()).state_json;
    assert.equal(current.players[actor.player_id].budgets.energy, energy + 4);
    assert.equal((await generator()).condition, condition - 2);
    return result;
  }
  const firstService = await recharge(first, 'first-service', 3, 100);
  if (orinRechargeEnabled) await plannedRecharge(first, 'first-service', false);
  const coldRestart = async () => {
    await direct(cacheProbe);
    await evict();
  };
  let succession;
  if (successionEnabled) {
    await captureWatch('generator-in-service');
    succession = await transferQuartermaster({
      founder, operator, actors, enroll, command, settled, commit, observe, org, office, organization,
      generator, stock, head, counts, coldRestart, writerStateReads: () => stateReads, captureWatch,
    });
  }
  const reads = stateReads;
  await coldRestart();
  const secondService = await recharge(second, 'second-service', 5, 98);
  assert.ok(stateReads > reads, 'the second service required canonical Writer recovery');
  assert.equal(rechargeRequest(await observe(first, 'request-after-benefit'), founder.player_id), null);
  assert.equal(await planned('served-after-recovery'), null);
  const latest = await head();
  const totals = await counts();
  await evict();
  if (orinRechargeEnabled) {
    assert.deepEqual(await post('/v1/command', rechargeEnvelopes.get('first-service'), first.access_token), firstService);
    assert.deepEqual(await post('/v1/command', rechargeEnvelopes.get('second-service'), second.access_token), secondService);
  } else {
    assert.deepEqual(await commit(first, 'RECHARGE', 'first-service', args), firstService);
  }
  if (orinCompletionEnabled) {
    assert.deepEqual(await post('/v1/command', completionEnvelope, operator.access_token), activated);
  }
  if (orinSupplyEnabled) {
    assert.deepEqual(await post('/v1/command', supplyEnvelope, operator.access_token), personalSupply);
  }
  if (orinStaffingEnabled) {
    assert.deepEqual(await post('/v1/command', staffingEnvelopes.get('grant'), founder.access_token), grant);
    assert.deepEqual(await post('/v1/command', staffingEnvelopes.get('voluntary-join'), operator.access_token), joined);
  } else {
    assert.deepEqual(await commit(founder, 'ORG_OFFICE_ASSIGN', 'grant', assigned), grant);
    assert.deepEqual(await commit(operator, 'ORG_JOIN', 'voluntary-join', joinArgs), joined);
  }
  if (orinApplicationEnabled) {
    assert.deepEqual(await post('/v1/command', applicationEnvelope, operator.access_token), applicationReceipt);
  }
  assert.deepEqual(await commit(founder, 'ORG_OFFICE_ACT', 'publish-charter', publication), charter);
  if (succession) {
    const replay = await commit(operator, 'ORG_OFFICE_VACATE', 'vacate-quartermaster', succession.vacancy);
    assert.deepEqual(replay, succession.retired);
    assert.equal((await organization()).offices[office].holder_player_id, succession.successor.player_id);
    assert.equal((await organization()).offices[office].history.length, 3);
    for (const visitor of [first, second]) {
      assert.ok(!(await organization()).members.some(member => member.agent_id === visitor.player_id));
    }
  }
  assert.equal((await organization()).governance_rule.admission_mode, 'INVITE_ONLY');
  assert.deepEqual(await head(), latest);
  assert.deepEqual(await counts(), totals);

  const frame = await captureWatch(succession ? 'office-succession-in-service' : 'generator-in-service');
  assert.equal(frame.sequence, latest.sequence);
  assert.deepEqual(frame.organizations.find(item => item.org_id === org).offices,
    [{ title: 'Quartermaster', status: 'OCCUPIED', holder_label: succession ? 'successor' : 'operator' }]);
  const retainedGenerator = await generator();
  const provenPublicGenerator = frame.rooms.find(room => room.room_id === entry).entities
    .find(entity => entity.label === retainedGenerator.label);
  assert.equal(provenPublicGenerator?.entity_type, 'INFRASTRUCTURE');
  assert.equal(provenPublicGenerator?.condition_band, 'ok');
  assert.equal(provenPublicGenerator?.in_progress, undefined);
  for (const capture of watchCaptures) console.log('NOEMA_INSTITUTION_WATCH_FRAME', JSON.stringify(capture));
  console.log('INSTITUTION_DEMAND_FORMATION_HOSTED_OK', JSON.stringify({
    waitedWithoutDemand: true, waitedWithOneReporter: true, duplicateSenderIgnored: true,
    distinctSignedReporters: 2, formationSelectedFromCurrentObservation: true,
    demandTextExcludedFromWatch: true, servedResidentsDidNotRequestAgain: true,
  }));
  console.log('INSTITUTION_CHARTER_HOSTED_OK', JSON.stringify({
    signedSelfJoin: true, openCharterRequired: true, publicationAuthorityChecked: true,
    closedToLaterJoiners: true, priorPublicationReplayDidNotReopen: true,
    retainedOfficeHolder: true, rechargedNonmembers: 2,
  }));
  const serverVersion = (await pool.query('SHOW server_version')).rows[0].server_version;
  console.log('INSTITUTION_SERVICE_HOSTED_OK', JSON.stringify({ postgres: serverVersion, actors: actors.length, events: totals.events,
    receipts: totals.receipts, serviceEnergy: [4,4], generatorCondition: [100,98,96], treasuryBuildUnits: 5,
    coldWriterRecovery: true, exactReplayUnchanged: true, publicProjection: true, provenance }));
  if (orinDemandEnabled) {
    console.log('ORIN_INSTITUTION_DEMAND_HOSTED_OK', JSON.stringify({
      officialSdkNegotiatedReads: true, noDemandAbstained: true, oneSenderAbstained: true,
      duplicateSenderAbstained: true, distinctSenders: 2, formationSettledByWriter: true,
      servedAbstained: true, publicDemandTextExcluded: true,
    }));
  }
  if (orinServiceEnabled) {
    console.log('ORIN_INSTITUTION_SERVICE_HOSTED_OK', JSON.stringify({
      fundedFromObservedDeficit: 5, scopedTreasuryDebit: 5, authorizedOffice: true,
      formationFundAndBuildSettledByWriter: true, abstainedWithExistingScaffold: true,
      contributedViaSignedFixture: !orinCompletionEnabled, serviceEnergyDelivered: [4, 4],
    }));
  }
  if (orinCompletionEnabled) {
    console.log('ORIN_INSTITUTION_COMPLETION_HOSTED_OK', JSON.stringify({
      constructionReceiptWriterVerified: true, scaffoldScopeBound: true,
      coldWriterRecovery: true, completedByExactSdkAffordance: true,
      contributionReplayLeftHeadUnchanged: true, serviceEnergyDelivered: [4, 4],
      contributedMaterialViaSignedFixture: !orinSupplyEnabled,
    }));
  }
  if (orinRechargeEnabled) {
    console.log('ORIN_INSTITUTION_RECHARGE_HOSTED_OK', JSON.stringify({
      exactAvailableOfferSelected: true, beforeCommissionAbstained: true, repeatAfterBenefitAbstained: true,
      beneficiaries: rechargeEnvelopes.size, energyBefore: [3, 5], energyAfter: [7, 9],
      generatorCondition: [100, 98, 96], exactWriterReplayLeftHeadUnchanged: true,
    }));
  }
  if (orinSupplyEnabled) {
    console.log('ORIN_INSTITUTION_CONTRIBUTION_SUPPLY_HOSTED_OK', JSON.stringify({
      onePersonalUnitAcquiredAndConsumed: true, treasuryUnaffected: true,
      acquisitionAndCompletionSettledByWriter: true, exactSupplyReplayLeftHeadUnchanged: true,
      stoppedAcquiringAfterCommission: true,
    }));
  }
  if (orinStaffingEnabled) {
    console.log('ORIN_INSTITUTION_STAFFING_HOSTED_OK', JSON.stringify({
      noOfferAbstained: true, exactVoluntaryMembership: true, missingWillingnessAbstained: true,
      exactWillingMemberAssigned: true, occupiedOfficeAbstained: true,
      exactReplayLeftHeadUnchanged: true, scriptedOfficeAndCharter: true,
    }));
  }
  if (orinApplicationEnabled) {
    console.log('ORIN_INSTITUTION_APPLICATION_HOSTED_OK', JSON.stringify({
      applicationSelectedAfterVerifiedJoin: true, coldWriterRecovery: true,
      directedPrivateMessageWriterVerified: true, advancedHeadAbstained: true,
      exactApplicationReplayLeftHeadUnchanged: true, retainedApplicantAssignment: true,
    }));
  }
  if (succession) {
    console.log('INSTITUTION_SUCCESSION_HOSTED_OK', JSON.stringify({
      designatedEligibleMember: true, vacancySequence: succession.vacancySequence,
      treasuryDutySequence: succession.treasuryDutySequence, officeAndGeneratorPreserved: true,
      formerGrantRefused: true, independentColdSuccessor: true, creditedTreasuryUnits: 1,
      nonmemberRechargeBeforeAndAfter: [4, 4], historicalVacancyReplayUnchanged: true,
      publicAuthorityIdentifiersExcluded: true,
    }));
  }
}

try {
  await main();
} finally {
  await runtime?.dispose();
  if (pool && writer) await Promise.all([pool.end(), writer.end()]);
  await rm(tmp, { recursive: true, force: true });
}
