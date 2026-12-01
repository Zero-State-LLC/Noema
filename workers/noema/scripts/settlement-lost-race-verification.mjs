#!/usr/bin/env node
/**
 * #999 review F1: a lost settlement race on real PostgreSQL leaves the world ACTIVE.
 * A rival writer commits the same settlement slot with different content just before
 * the Worker's own commit, on the legacy command path and on the tempo alarm path.
 * The receipt wrapper must hand the same-world replay to #989's body, so the Worker
 * sees DUPLICATE_EVENT_CONFLICT, resyncs, and never enters INCIDENT.
 * Uses the database prepared by command-receipt-postgres-fixture.cjs.
 * Usage: NOEMA_VERIFY_PG_MODULE=/abs/node_modules/pg node scripts/settlement-lost-race-verification.mjs 5432 noema_receipt_test
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as AdapterResponse } from 'miniflare';

const [portText, database] = process.argv.slice(2);
const port = Number(portText);
const pgModule = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'supply a local PostgreSQL port');
assert.match(database ?? '', /^noema_receipt_test(?:_[a-z0-9]+)?$/, 'requires a dedicated local test database');
assert.ok(isAbsolute(pgModule), 'set NOEMA_VERIFY_PG_MODULE to an absolute local path');
const { Pool } = createRequire(import.meta.url)(pgModule);
const root = fileURLToPath(new URL('../', import.meta.url));
const adapterTarget = 'noema-lost-race-fixture.invalid';
const seal = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';
const options = {host:'127.0.0.1',port,database,user:'postgres',max:6,connectionTimeoutMillis:3000,statement_timeout:4000};
const pool = new Pool(options);
const rpcPool = new Pool({...options,options:'-c role=service_role'});
const tmp = await mkdtemp(join(tmpdir(),'noema-lost-race-'));
const bundle = join(tmp,'race.mjs');
const jsonParams = new Set(['p_events','p_state_json']);
const sha = text => 'sha256:' + createHash('sha256').update(text).digest('hex');
let world = '';
let rivalNext = false;
const calls = [];
let runtime;

const reply = (value,status=200) => new AdapterResponse(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});

async function callRpc(name, body) {
  const keys = Object.keys(body);
  assert.ok(keys.every(key => /^[a-z][a-z0-9_]+$/.test(key)));
  const args = keys.map(key => jsonParams.has(key) ? JSON.stringify(body[key]) : body[key]);
  const named = keys.map((key,i)=>`${key} => $${i+1}`).join(',');
  return (await rpcPool.query(`select public.${name}(${named}) as result`,args)).rows[0].result;
}

async function route(request) {
  const url = new URL(request.url);
  assert.equal(url.hostname,adapterTarget,'the runtime can only reach the local adapter');
  if (request.method === 'GET' && url.pathname === '/rest/v1/noema_world_heads') {
    assert.equal(url.searchParams.get('world_id'),'eq.'+world);
    const select = url.searchParams.get('select');
    assert.match(select ?? '', /^[a-z_]+(,[a-z_]+)*$/, 'explicit head projection');
    const result = await pool.query(`select row_to_json(h) as head from (select ${select} from public.noema_world_heads where world_id=$1) h`,[world]);
    return reply(result.rows.map(row=>row.head));
  }
  assert.equal(request.method,'POST');
  const name = url.pathname.slice('/rest/v1/rpc/'.length);
  assert.equal(name,'noema_commit_canonical_settlement','legacy settlement path only');
  const body = await request.json();
  assert.equal(body.p_world_id,world);
  if (rivalNext) {
    rivalNext = false;
    // Another writer wins the same slot (same settlement and event IDs) with different content.
    const rivalState = {...body.p_state_json, rival_marker:'lost-race'};
    const text = JSON.stringify(rivalState);
    const rival = await callRpc(name,{...body,p_state_json:rivalState,p_canonical_state_json:text,p_state_digest:sha(text)});
    assert.equal(rival.ok,true);
    assert.equal(rival.idempotent,false);
    calls.push({name:'rival',ok:true,revision:rival.revision});
  }
  try {
    const result = await callRpc(name,body);
    calls.push({name,ok:true,idempotent:result.idempotent});
    return reply(result);
  } catch (error) {
    calls.push({name,ok:false,code:error.message});
    return reply({code:error.code,message:error.message},409);
  }
}

async function main() {
  const entry = JSON.stringify(join(root,'src/index.ts'));
  await build({stdin:{sourcefile:'lost-race.ts',resolveDir:root,loader:'ts',contents:`
    import worker, {NoemaWorldDO as World} from ${entry};
    export default worker;
    const realNow = Date.now.bind(Date);
    let offset = 0;
    Date.now = () => realNow() + offset;
    export class RaceWorld extends World {
      constructor(state, env) { super(state, env); this.probeStorage = state.storage; }
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === '/__verify/meta') return Response.json(await this.probeStorage.get('world_meta'));
        if (path === '/__verify/clock') { offset += Number(new URL(request.url).searchParams.get('ms')); return new Response(null,{status:204}); }
        if (path === '/__verify/alarm') { await this.alarm(); return new Response(null,{status:204}); }
        return super.fetch(request);
      }
    }
  `},outfile:bundle,format:'esm',platform:'node',target:'es2022',bundle:true,external:['cloudflare:*']});

  const results = {};
  for (const path of ['legacy-command','tempo-alarm']) {
    world = 'test.hosted-canonical.lost-race-' + randomBytes(5).toString('hex');
    calls.length = 0;
    runtime = new Miniflare(convertV4MiniflareOptions({
      name:'lost-race',modules:true,rootPath:tmp,scriptPath:bundle,host:'127.0.0.1',port:0,cf:false,
      compatibilityDate:'2026-08-01',compatibilityFlags:['nodejs_compat'],
      durableObjects:{WORLD_DO:{className:'RaceWorld',useSQLite:true}},
      // Production storage combination: receipts off for the legacy path, native-tree-v1 storage.
      bindings:{DEFAULT_WORLD_ID:world,NOEMA_ENV:'local',NOEMA_PROTOCOL_VERSION:'1',
        TOKEN_SIGNING_SECRET:randomBytes(32).toString('hex'),
        SUPABASE_URL:'https://'+adapterTarget,SUPABASE_SERVICE_ROLE_KEY:'local-adapter',NOEMA_ALLOW_PROD_BOOTSTRAP:'1'},
      outboundService:route,
    }));
    const url = await runtime.ready;
    const ns = await runtime.getDurableObjectNamespace('WORLD_DO');
    const object = () => ns.get(ns.idFromName(world));
    const post = async (target,body,token) => (await runtime.dispatchFetch(new URL(target,url),{method:'POST',headers:{
      'content-type':'application/json','x-noema-seal':seal,...(token ? {authorization:'Bearer '+token} : {})},body:JSON.stringify(body)})).json();
    const meta = async () => (await object().fetch('https://do/__verify/meta')).json();
    const tokens = [];
    for (let i = 0; i < 2; i++) tokens.push((await post('/v1/auth/dev-token',{handle:`race-${i}`,controller_type:'agent'})).access_token);
    for (let i = 0; i < 2; i++) assert.equal((await post('/v1/command',{request_id:`enter-${i}`,idempotency_key:`enter-${i}`,command:'ENTER_WORLD',arguments:{}},tokens[i])).ok,true);
    const before = await meta();
    assert.notEqual(before.status,'INCIDENT');
    calls.length = 0;

    let outcome;
    if (path === 'legacy-command') {
      rivalNext = true;
      outcome = await post('/v1/command',{request_id:'race-move',idempotency_key:'race-move',command:'MOVE',arguments:{direction:'east'}},tokens[0]);
      assert.equal(outcome.ok,false,'the losing candidate is not acknowledged');
    } else {
      const pinned = await object().fetch('https://do/admin-tempo',{method:'POST',headers:{'content-type':'application/json','x-noema-world-id':world},
        body:JSON.stringify({action:'pin',mode:'OBSERVED_LIVE',reason:'lost race verification'})});
      assert.equal(pinned.status,200);
      const held = await post('/v1/command',{request_id:'tempo-move',idempotency_key:'tempo-move',command:'MOVE',arguments:{direction:'east'}},tokens[0]);
      assert.equal(held.ok,true);
      assert.equal(calls.length,0,'the accepted slot waits for the batch');
      assert.equal((await object().fetch('https://do/__verify/clock?ms=25000',{method:'POST'})).status,204);
      rivalNext = true;
      assert.equal((await object().fetch('https://do/__verify/alarm',{method:'POST'})).status,204);
    }
    const lost = calls.find(call => call.name === 'noema_commit_canonical_settlement');
    assert.deepEqual(calls.map(call=>call.name).slice(0,2),['rival','noema_commit_canonical_settlement']);
    assert.equal(lost.ok,false);
    assert.match(lost.code,/DUPLICATE_EVENT_CONFLICT/,'a same-world lost race keeps the #989 contention code');
    const after = await meta();
    assert.notEqual(after.status,'INCIDENT','a lost race must not enter INCIDENT');
    assert.notEqual(after.settlement_health,'BLOCKING');
    const head = (await pool.query("select revision::int, state_json->>'rival_marker' as marker from public.noema_world_heads where world_id=$1",[world])).rows[0];
    assert.equal(head.marker,'lost-race','the rival head is canonical');
    assert.equal(after.revision,head.revision,'the Worker adopted the winning revision');
    results[path] = {before:before.status,status:after.status,health:after.settlement_health ?? null,code:lost.code,worker:outcome?.error?.code ?? null,revision:after.revision};
    await runtime.dispose();
    runtime = undefined;
  }
  console.log(JSON.stringify({schema:'settlement-lost-race/v1',results},null,2));
}

try { await main(); }
finally {
  await runtime?.dispose();
  await Promise.all([pool.end(),rpcPool.end()]);
  await rm(tmp,{recursive:true,force:true});
}
