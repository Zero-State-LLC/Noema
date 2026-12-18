#!/usr/bin/env node
/**
 * Local integration regression with both production rollout flags.
 * Use a fresh local PostgreSQL cluster, then run
 * node scripts/command-receipt-postgres-fixture.cjs 55442
 * to create the test database and seed the historical data before migration.
 * Requires NOEMA_VERIFY_PG_MODULE, an absolute path to the npm pg package.
 * Usage: node scripts/command-receipt-verification.mjs 54999 noema_receipt_test
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { verifyDelayedReceipt } from './delayed-receipt.mjs';
import { worldActionSources } from './world-action-sources.mjs';
import { Miniflare, convertV4MiniflareOptions, Response as AdapterResponse } from 'miniflare';

const [portText, database] = process.argv.slice(2);
const port = Number(portText);
const pgModule = process.env.NOEMA_VERIFY_PG_MODULE ?? '';
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'supply a local PostgreSQL port');
assert.match(database ?? '', /^noema_receipt_test(?:_[a-z0-9]+)?$/, 'requires a dedicated local test database');
assert.ok(isAbsolute(pgModule), 'set NOEMA_VERIFY_PG_MODULE to an absolute local path');
const { Pool } = createRequire(import.meta.url)(pgModule);
const root = fileURLToPath(new URL('../', import.meta.url));
const world = 'test.hosted-canonical.receipt-' + randomBytes(5).toString('hex');
const databaseOptions = {host:'127.0.0.1',port,database,user:'postgres',max:12,
  connectionTimeoutMillis:3000,statement_timeout:4000};
const pool = new Pool(databaseOptions);
const rpcPool = new Pool({...databaseOptions,options:'-c role=service_role'});
const tmp = await mkdtemp(join(tmpdir(),'noema-receipt-verification-'));
const bundle = join(tmp,'bench.mjs');
const phases = [];
const backendCalls = [];
let lostReplyCount = 0;
let loseNextCommitReply = false;
let withheldReceiptKey;
const supplyReceiptKey = 'supply-purchase';
let changeNextFence = false;
let fenceResponsesChanged = 0;
const changedWriterGeneration = 'fixture.changed-generation';
let runtime;

const jsonParams = new Set(['p_events','p_state_json','p_outcome']);
const rpcNames = new Set(['noema_commit_canonical_settlement','noema_commit_command_settlement','noema_get_command_settlement']);
const sqlNames = /^[a-z][a-z0-9_]+$/;
const seal = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';
const adapterTarget = 'noema-receipt-fixture.invalid';

function reply(value,status=200) {
  return new AdapterResponse(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
}

async function route(request) {
  const url = new URL(request.url);
  assert.equal(url.hostname,adapterTarget,'the runtime can only reach the local adapter');
  const method = request.method;
  if (method === 'GET' && url.pathname === '/rest/v1/noema_world_heads') {
    assert.equal(url.searchParams.get('world_id'),'eq.'+world);
    const select = url.searchParams.get('select');
    const skinnyColumns = 'revision,writer_generation,sequence,ledger_head_digest';
    // Explicit projections from settle.ts (WORLD_HEAD_META_SELECT / WORLD_HEAD_STATE_SELECT);
    // head reads never use select=*. Exact-match allowlist: `select` is interpolated below.
    const metaColumns = 'world_id,sequence,cycle,genesis_id,status,settlement_health,updated_at,revision,ledger_head_event_id,state_digest,writer_generation,ledger_head_digest';
    const stateColumns = metaColumns + ',state_json';
    assert.ok(select === stateColumns || select === metaColumns || select === skinnyColumns, 'unexpected canonical head projection');
    if (changeNextFence && select === skinnyColumns) {
      changeNextFence = false;
      const result = await pool.query(
        'update public.noema_world_heads set writer_generation=$2 where world_id=$1',[world,changedWriterGeneration]
      );
      assert.equal(result.rowCount,1);
      fenceResponsesChanged += 1;
    }
    const result = await pool.query(
      `select row_to_json(h) as head from (select ${select} from public.noema_world_heads where world_id=$1) h`,[world]
    );
    backendCalls.push({name:'head',projection:select === stateColumns ? 'full' : select === metaColumns ? 'meta' : 'fence',ok:true});
    return reply(result.rows.map(row=>row.head));
  }
  if (method !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return reply({code:'UNSUPPORTED_ROUTE'},404);
  const rpc = url.pathname.slice('/rest/v1/rpc/'.length);
  assert.ok(rpcNames.has(rpc),'unexpected settlement RPC');
  const body = await request.json();
  assert.equal(body.p_world_id,world);
  if (rpc === 'noema_get_command_settlement' && withheldReceiptKey !== undefined
      && body.p_idempotency_key === withheldReceiptKey) {
    backendCalls.push({name:rpc,ok:false,code:'FIXTURE_LOOKUP_UNAVAILABLE'});
    return reply({code:'SETTLEMENT_UNCERTAIN'},503);
  }
  const keys = Object.keys(body);
  assert.ok(keys.every(key => sqlNames.test(key)));
  const args = keys.map(key => jsonParams.has(key) ? JSON.stringify(body[key]) : body[key]);
  const named = keys.map((key,i)=>`${key} => $${i+1}`).join(',');
  let result;
  try {
    result = (await rpcPool.query(`select public.${rpc}(${named}) as result`,args)).rows[0].result;
  } catch(error) {
    backendCalls.push({name:rpc,ok:false,code:error.message});
    return reply({code:error.code,message:error.message},409);
  }
  if (rpc === 'noema_commit_command_settlement' && result?.ok) {
    if (result.idempotent) assert.equal(result.outcome?.ok,true);
    else assert.deepEqual(Object.keys(result).sort(),['idempotent','ok','revision','sequence']);
  }
  backendCalls.push({name:rpc,ok:true,revision:result?.revision ?? null});
  if (loseNextCommitReply && rpc.includes('commit') && result?.ok && !result.idempotent) {
    loseNextCommitReply = false;
    lostReplyCount += 1;
    if (body.p_idempotency_key === supplyReceiptKey) withheldReceiptKey = supplyReceiptKey;
    return reply({code:'SETTLEMENT_UNCERTAIN'},503);
  }
  return reply(result);
}

function assertSuccess(result,action) {
  assert.equal(result.ok,true,`${action}: ${JSON.stringify(result.error)}`);
  return result;
}

// Storage under test: "split" (NOEMA_BOUNDED_REPLAY_STORAGE=1) or "native", the production
// combination (receipts on, storage flag unset, main's native-tree-v1 writer).
const storageMode = process.env.NOEMA_VERIFY_STORAGE ?? 'split';
assert.ok(['split','native'].includes(storageMode),'NOEMA_VERIFY_STORAGE must be split or native');
const storageFlags = storageMode === 'split' ? {NOEMA_BOUNDED_REPLAY_STORAGE:'1'} : {};

async function sourceHashes() {
  const files = [
    'scripts/command-receipt-verification.mjs',
    'scripts/delayed-receipt.mjs',
    'src/index.ts',
    'src/mini-chamber.ts',
    'src/world-do.ts',
    'src/world-bootstrap.ts',
    'src/world-projections.ts',
    ...await worldActionSources(root),
    'src/player-tempo.ts',
    'src/settle.ts',
    'src/world-snapshot-storage.ts',
    'wrangler.toml',
    '../../supabase/migrations/20261130030000_noema_command_settlement.sql',
    '../../supabase/migrations/20261201010000_noema_settlement_found_handoff.sql'
  ];
  return Object.fromEntries(await Promise.all(files.map(async path => {
    const source = await readFile(join(root,path));
    return [path,createHash('sha256').update(source).digest('hex')];
  })));
}

async function main() {
  const provenance = await sourceHashes();
  const serverVersion = (await pool.query('show server_version')).rows[0].server_version;
  const entry = JSON.stringify(join(root,'src/index.ts'));
  // Increase the existing test cache from two units to six in this bundle only.
  // Signed commands still perform the harvest, build, sale, and payment.
  const fixtureStock = {
    name:'supply-fixture-stock',
    setup(context) {
      context.onLoad({filter:/mini-chamber\.ts$/}, async ({path}) => {
        const source = await readFile(path,'utf8');
        const original = 'stock_amount: 2,';
        assert.equal(source.split(original).length,2,'confirm the isolated cache seed');
        return {contents:source.replace(original,'stock_amount: 6,'),loader:'ts',resolveDir:join(root,'src')};
      });
    }
  };
  await build({plugins:[fixtureStock],stdin:{sourcefile:'receipt-measure.ts',resolveDir:root,loader:'ts',contents:`
    import worker, {NoemaWorldDO as World} from ${entry};
    export default worker;
    const storageMode = ${JSON.stringify(storageMode)};
    const isSnapshotKey = key => storageMode === 'split'
      ? key.startsWith('world.snapshot.')
      : key === 'world' || key.startsWith('__noema_world_chunk:');
    export class MeasuredWorld extends World {
      constructor(state,env) {
        const faults={save:false,failedSaves:0,stagedChunks:0};
        const raw=state.storage;
        const proxy=new Proxy(raw,{get(target,key) {
          const value=Reflect.get(target,key);
          if (key==='transaction') return callback => value.call(target, tx => callback(
            new Proxy(tx, {get(transaction,method) {
              const operation=Reflect.get(transaction,method);
              if(method==='put') return async (...args) => {
                const result=await operation.apply(transaction,args);
                const written=typeof args[0]==='string' ? [args[0]] : Object.keys(args[0] ?? {});
                const chunkKeys=written.filter(isSnapshotKey);
                if(faults.save && chunkKeys.length) {
                  faults.save=false;
                  faults.failedSaves++;
                  faults.stagedChunks+=chunkKeys.length;
                  throw new Error('TEST_LOCAL_CHUNK_TRANSACTION_FAILURE');
                }
                return result;
              };
              return typeof operation==='function' ? operation.bind(transaction) : operation;
            }})
          ));
          return typeof value==='function' ? value.bind(target) : value;
        }});
        super(new Proxy(state,{get(target,key) {
          if(key==='storage')return proxy;
          const value=Reflect.get(target,key);
          return typeof value==='function' ? value.bind(target) : value;
        }}),env);
        this.probeFaults=faults;
        this.probeStorage=raw;
      }
      async fetch(request) {
        const path=new URL(request.url).pathname;
        if(path==='/__verify/cache-loss') {
          await this.probeStorage.delete('world');
          return new Response(null,{status:204});
        }
        if(path==='/__verify/faults') return Response.json(this.probeFaults);
        if(path==='/__verify/root') {
          const world=await this.probeStorage.get('world');
          const meta=await this.probeStorage.get('world_meta');
          const split=await this.probeStorage.list({prefix:'world.snapshot.'});
          const native=await this.probeStorage.list({prefix:'__noema_world_chunk:'});
          return Response.json({format:world?.format,generation:world?.generation,metaRevision:meta?.revision,
            nativeTag:world?.__noema_world_snapshot__,root:JSON.stringify(world),
            chunkKeys:[...split.keys()].sort(),nativeKeys:[...native.keys()].sort()});
        }
        if(path==='/__verify/fail-save') {
          this.probeFaults.save=true;
          return new Response(null,{status:204});
        }
        return super.fetch(request);
      }
    }
  `},outfile:bundle,format:'esm',platform:'node',target:'es2022',bundle:true,external:['cloudflare:*']});
  runtime = new Miniflare(convertV4MiniflareOptions({
    name:'receipt-test',modules:true,rootPath:tmp,scriptPath:bundle,host:'127.0.0.1',port:0,cf:false,
    compatibilityDate:'2026-08-01',compatibilityFlags:['nodejs_compat'],
    durableObjects:{WORLD_DO:{className:'MeasuredWorld',useSQLite:true}},
    bindings:{DEFAULT_WORLD_ID:world,NOEMA_ENV:'local',NOEMA_PROTOCOL_VERSION:'1',
      TOKEN_SIGNING_SECRET:randomBytes(32).toString('hex'),NOEMA_COMMAND_RECEIPTS:'1',...storageFlags,
      SUPABASE_URL:'https://'+adapterTarget,SUPABASE_SERVICE_ROLE_KEY:'local-adapter',
      NOEMA_ALLOW_PROD_BOOTSTRAP:'1'},
    outboundService:route
  }));
  const url = await runtime.ready;
  const ns = await runtime.getDurableObjectNamespace('WORLD_DO');
  const probe = async name => {
    const res = await ns.get(ns.idFromName(world)).fetch('https://do/__verify/'+name,{method:'POST'});
    assert.equal(res.status,204);
  };
  const diagnostic = async kind=> {
    const res = await ns.get(ns.idFromName(world)).fetch('https://do/__verify/'+kind);
    assert.equal(res.status,200);
    return res.json();
  };
  const evict = ()=>runtime.unsafeEvictDurableObject('receipt-test','MeasuredWorld',{name:world,webSockets:'close'});
  async function post(path,body,token) {
    const result = await runtime.dispatchFetch(new URL(path,url),{method:'POST',headers:{
      'content-type':'application/json','x-noema-seal':seal,...(token ? {authorization:'Bearer '+token} : {})
    },body:JSON.stringify(body)});
    return result.json();
  }
  const tokens = await Promise.all(Array.from({length:6},async(_,i)=>{
    const token=await post('/v1/auth/dev-token',{handle:`receipt-${i}`,controller_type:'agent'});
    assert.equal(typeof token.access_token,'string');
    return token.access_token;
  }));
  const command = (i,command,key,args={},requestId=key)=>post('/v1/command',{
    request_id:requestId,idempotency_key:key,command,arguments:args
  },tokens[i]);
  async function head() {
    return (await pool.query('select sequence,revision from public.noema_world_heads where world_id=$1',[world])).rows[0];
  }
  async function counts(label) {
    const h = await head();
    const eventTotal = await pool.query('select count(*)::int n from public.noema_settled_events where world_id=$1',[world]);
    const receipts = await pool.query('select count(*)::int n from public.noema_command_settlements where world_id=$1',[world]);
    const record={label,sequence:h.sequence,revision:Number(h.revision),events:eventTotal.rows[0].n,receipts:receipts.rows[0].n};
    phases.push(record);
    return record;
  }
  function delta(before,after,expected) {
    assert.equal(after.events-before.events,expected);
    assert.equal(after.sequence-before.sequence,expected);
    assert.equal(after.revision-before.revision,expected);
    assert.equal(after.receipts-before.receipts,expected);
  }
  for (let i=0;i<tokens.length;i++) assertSuccess(await command(i,'ENTER_WORLD','enter'),'enter');
  const before = await counts('entered');
  const chunked = await diagnostic('root');
  if (storageMode === 'split') {
    assert.equal(chunked.format,'noema-world-chunks/1');
    assert.ok(chunked.chunkKeys.length > 1,'the real DO wrote multiple chunked storage values');
  } else {
    assert.equal(chunked.format,undefined,'flag unset keeps the native-tree-v1 or plain root');
    assert.deepEqual(chunked.chunkKeys,[],'flag unset writes no split chunks');
  }
  assert.deepEqual(await pool.query(
    'select sequence,revision::int from public.noema_world_heads where world_id=$1',
    ['test.hosted-canonical.receipt-history']
  ).then(result=>result.rows),[{sequence:0,revision:1}],'historical head survived migration');
  assert.deepEqual(await pool.query(
    'select request_fingerprint from public.noema_canonical_settlements where settlement_id=$1',
    ['fixture.history.settlement']
  ).then(result=>result.rows),[{request_fingerprint:null}],'older settlement did not gain an invented command fingerprint');
  const historicalEvents = await pool.query(
    'select event_id,sequence from public.noema_settled_events where world_id=$1',['test.hosted-canonical.receipt-history']
  );
  assert.deepEqual(historicalEvents.rows,[{event_id:'fixture.history.event',sequence:0}]);
  const historicalReceipts = await pool.query(
    'select count(*)::int n from public.noema_command_settlements where world_id=$1',['test.hosted-canonical.receipt-history']
  );
  assert.equal(historicalReceipts.rows[0].n,0);
  const wave = await Promise.all(tokens.map((_,i)=>command(i,'MOVE','outbound',{direction:'east'})));
  wave.forEach(result=>assertSuccess(result,'six-actor write'));
  assert.equal(new Set(wave.map(result=>result.observation.sequence)).size,6);
  const after = await counts('simultaneous writes');
  delta(before,after,6);
  const storedWave = (await pool.query(
    'select actor_id,outcome from public.noema_command_settlements where world_id=$1 and idempotency_key=$2 order by actor_id',[world,'outbound']
  )).rows;
  assert.deepEqual(storedWave.map(r=>r.actor_id),tokens.map((_,i)=>'player.receipt-'+i));
  assert.deepEqual(storedWave.map(r=>r.outcome),wave);

  const returns = await Promise.all(tokens.map((_,i)=>command(i,'MOVE','inbound',{direction:'west'})));
  returns.forEach(result=>assertSuccess(result,'later write'));
  const later = await counts('later commands');
  delta(after,later,6);
  const verifyRetry=async(i,label)=>{
    const saved=assertSuccess(await command(i,'MOVE','outbound',{direction:'east'},'retry-wire-'+i),'exact replay');
    assert.deepEqual(saved,wave[i]);
    delta(later,await counts(label),0);
  };
  await verifyRetry(0,'retry with hot object');
  await evict();
  await verifyRetry(1,'retry with cold object');
  await probe('cache-loss');
  await evict();
  await verifyRetry(2,'preexisting receipt with no World cache');

  loseNextCommitReply = true;
  const lost = await command(3,'MOVE','lost-reply',{direction:'east'});
  const afterLost = await counts('committed response dropped');
  delta(later,afterLost,1);
  assert.equal(lostReplyCount,1);
  await evict();
  const lostRetry=assertSuccess(await command(3,'MOVE','lost-reply',{direction:'east'}),'lost response retry');
  assert.equal(lostRetry.observation.sequence,afterLost.sequence);
  if(lost.ok) assert.deepEqual(lostRetry,lost);
  delta(afterLost,await counts('retry after lost response'),0);

  const preSaveRoot=await diagnostic('root');
  await probe('fail-save');
  const save = await command(4,'MOVE','save-failure',{direction:'east'});
  const failedChunkWrite=await diagnostic('faults');
  assert.equal(failedChunkWrite.failedSaves,1,'storage fault was consumed inside transaction');
  assert.ok(failedChunkWrite.stagedChunks>0,'transaction staged a real chunk before failure');
  assert.deepEqual(await diagnostic('root'),preSaveRoot,'rollback preserved World pointer, metadata, and chunk keys');
  const afterSave = await counts('committed despite World cache failure');
  delta(afterLost,afterSave,1);
  await evict();
  const saveRetry=assertSuccess(await command(4,'MOVE','save-failure',{direction:'east'}),'failed cache save retry');
  assert.equal(saveRetry.observation.sequence,afterSave.sequence);
  if(save.ok) assert.deepEqual(saveRetry,save);
  delta(afterSave,await counts('retry after cache failure'),0);
  const repairedRoot=await diagnostic('root');
  if (storageMode === 'split') {
    assert.equal(repairedRoot.format,'noema-world-chunks/1');
    assert.notEqual(repairedRoot.generation,preSaveRoot.generation);
  } else {
    assert.equal(repairedRoot.format,undefined);
    assert.deepEqual(repairedRoot.chunkKeys,[]);
    assert.notEqual(repairedRoot.root,preSaveRoot.root,'the retry rewrote the native root');
  }
  assert.equal(repairedRoot.metaRevision,afterSave.revision);
  const mismatch=await command(0,'MOVE','outbound',{direction:'west'},'changed-intent');
  assert.equal(mismatch.ok,false);
  assert.equal(mismatch.error?.code,'IDEMPOTENCY_CONFLICT');
  delta(afterSave,await counts('different intent rejected'),0);
  const currentWriter=await pool.query('select writer_generation from public.noema_world_heads where world_id=$1',[world]);
  const beforeFenceCommits=backendCalls.filter(call=>call.name==='noema_commit_command_settlement').length;
  changeNextFence=true;
  const fenced=await command(5,'MOVE','changed-fence',{direction:'east'});
  assert.equal(fenced.ok,false);
  assert.equal(fenced.error?.code,'SETTLEMENT_RESYNC');
  assert.equal(fenceResponsesChanged,1);
  assert.equal(backendCalls.filter(call=>call.name==='noema_commit_command_settlement').length,beforeFenceCommits);
  const restored=await pool.query(
    'update public.noema_world_heads set writer_generation=$2 where world_id=$1 and writer_generation=$3',
    [world,currentWriter.rows[0].writer_generation,changedWriterGeneration]
  );
  assert.equal(restored.rowCount,1);
  delta(afterSave,await counts('changed fence rejected'),0);
  const recovered = assertSuccess(await command(4,'MOVE','after-recovery',{direction:'west'}),'write after repair');
  assert.equal(recovered.observation.location.room_id,'room.anchor');
  delta(afterSave,await counts('new command after fault recovery'),1);

  const seller = 0;
  const buyer = 1;
  const sellerId = 'player.receipt-0';
  const buyerId = 'player.receipt-1';
  const harvested = assertSuccess(await command(seller,'HARVEST','supply-harvest',{
    entity_id:'entity.acceptance-source',amount:6,
  }),'harvest fixture cargo');
  assert.ok(harvested.observation.material_lots.some(
    lot=>lot.material==='SALVAGE_COMPOSITE' && lot.grade==='SOUND' && lot.amount===6
  ));
  const built = assertSuccess(await command(seller,'BUILD','supply-build',{
    operation:'CONSTRUCT',class:'barter_stall',
  }),'construct a barter stall');
  const stall = built.events.find(event=>event.event_type==='ENTITY_CREATE'
    && event.payload?.owner_id===sellerId)?.payload.entity_id;
  assert.equal(typeof stall,'string');
  // The seller's WAIT may use one of the two units left after construction as fuel.
  for (let i=0;i<tokens.length;i++) assertSuccess(await command(i,'WAIT','supply-commission'),'commissioning vote');
  const stock = {kind:'LOT',material:'SALVAGE_COMPOSITE',grade:'SOUND',amount:1};
  const energy = {kind:'RESOURCE',resource:'energy',amount:1};
  assertSuccess(await command(seller,'TRADE','supply-stock',{phase:'stock',stall_id:stall,asset:stock}),'stock one lot');
  const listed = assertSuccess(await command(seller,'TRADE','supply-list',{
    phase:'list',stall_id:stall,offer_asset:stock,ask_asset:energy,max_fills:1,
  }),'list one lot');
  const listing = listed.observation.shop_listings.find(row=>row.stall_id===stall && row.owner_id===sellerId);
  assert.ok(listing,'the commissioned stall lists a funded lot');
  const offered = assertSuccess(await command(buyer,'OBSERVE','supply-before-buy'),'observe the open sale');
  assert.ok(offered.observation.shop_listings.some(row=>row.listing_id===listing.listing_id));
  const beforePurchase = await counts('before supply purchase');
  const intent = {phase:'fulfill',listing_id:listing.listing_id};
  loseNextCommitReply = true;
  const lostPurchase = await command(buyer,'TRADE',supplyReceiptKey,intent);
  assert.equal(lostPurchase.ok,false);
  assert.equal(lostPurchase.error?.code,'SETTLEMENT_UNCERTAIN');
  assert.equal(withheldReceiptKey,supplyReceiptKey);
  const afterPurchase = await counts('supply purchase committed with reply lost');
  assert.equal(afterPurchase.revision,beforePurchase.revision+1);
  assert.equal(afterPurchase.receipts,beforePurchase.receipts+1);
  assert.ok(afterPurchase.events>beforePurchase.events);
  const purchaseReceipt = (await pool.query(
    'select outcome from public.noema_command_settlements where world_id=$1 and actor_id=$2 and idempotency_key=$3',
    [world,buyerId,supplyReceiptKey],
  )).rows[0].outcome;
  const accepted = purchaseReceipt.events.find(event=>event.event_type==='TRADE_ACCEPTED'
    && event.payload.accepted_by===buyerId);
  assert.ok(accepted);
  const legs = purchaseReceipt.events.filter(event=>event.event_type==='RESOURCE_TRANSFER'
    && event.payload.trade_id===accepted.payload.trade_id).map(event=>event.payload);
  assert.deepEqual(legs.map(leg=>[leg.from_id,leg.to_id,leg.resource,leg.amount]),
    [[buyerId,stall,'energy',1],[stall,buyerId,'storage',1]]);
  assert.equal(purchaseReceipt.observation.budgets.energy,offered.observation.budgets.energy-1);
  assert.ok(purchaseReceipt.observation.material_lots.some(
    lot=>lot.material==='SALVAGE_COMPOSITE' && lot.grade==='SOUND' && lot.amount===1
  ));

  const withdrawal = assertSuccess(await command(seller,'TRADE','supply-payment',{
    phase:'withdraw',stall_id:stall,asset:energy,
  }),'seller withdraws actual payment');
  assert.equal(withdrawal.observation.budgets.energy,listed.observation.budgets.energy+1);
  const afterWithdrawal = await counts('seller payment advanced the head');
  assert.equal(afterWithdrawal.revision,afterPurchase.revision+1);
  await probe('cache-loss');
  await evict();
  const stillUncertain = await command(buyer,'TRADE',supplyReceiptKey,intent);
  assert.equal(stillUncertain.ok,false);
  assert.equal(stillUncertain.error?.code,'SETTLEMENT_UNCERTAIN');
  delta(afterWithdrawal,await counts('supply receipt lookup still unavailable'),0);
  withheldReceiptKey = undefined;
  const recoveredPurchase = assertSuccess(await command(buyer,'TRADE',supplyReceiptKey,intent),'exact purchase recovery');
  assert.deepEqual(recoveredPurchase,purchaseReceipt);
  delta(afterWithdrawal,await counts('supply receipt replay after cache loss'),0);
  const latestBuyer = assertSuccess(await command(buyer,'OBSERVE','supply-after-replay'),'new observation after replay');
  assert.equal(latestBuyer.observation.sequence,afterWithdrawal.sequence);
  assert.equal(latestBuyer.observation.budgets.energy,purchaseReceipt.observation.budgets.energy);
  assert.deepEqual(latestBuyer.observation.material_lots,purchaseReceipt.observation.material_lots);
  console.log('SUPPLY_RECEIPT_OK '+storageMode);

  // Drop a post-commit RPC reply, let a different Player reuse the key, then
  // evict before retrying the first Player's intent with a fresh request ID.
  const sharedKey = 'delayed-shared';
  const actors = ['player.receipt-0', 'player.receipt-1'];
  const move = (slot, request_id, direction = 'east') => post('/v1/command', {
    command: 'MOVE', arguments: {direction}, client_action_sequence: 7,
    request_id, idempotency_key: sharedKey,
  }, tokens[slot]);
  async function capture(label) {
    const {sequence, revision, events, receipts} = await counts(label);
    const {rows:[state]} = await pool.query(
      `select state_digest, ledger_head_digest, ledger_head_event_id, state_json->'players' as players
         from public.noema_world_heads where world_id=$1 and revision=$2`, [world, revision]
    );
    assert.ok(state, 'head changed during capture');
    const {rows:moves} = await pool.query(
      `select c.actor_id, c.settlement_id, c.outcome, e.player_id, e.event_type, e.sequence, e.event_id, e.payload
         from public.noema_command_settlements c join public.noema_settled_events e using (world_id, settlement_id)
        where c.world_id=$1 and c.idempotency_key=$2 order by e.sequence`, [world, sharedKey]
    );
    return {sequence, revision, events, receipts, ...state, moves};
  }
  const initial = await capture('before delayed reply');
  const previousLosses = lostReplyCount;
  loseNextCommitReply = true;
  await move(0, 'delayed-original');
  const dropped = lostReplyCount - previousLosses;
  const first = await capture('original committed behind lost reply');
  const nextResult = await move(1, 'delayed-peer');
  const newer = await capture('peer committed under same key');
  const retryStart = backendCalls.length;
  await evict();
  const replay = await move(0, 'delayed-retry');
  const afterReplay = await capture('original replayed after eviction');
  const cacheRevision = (await diagnostic('root')).metaRevision;
  const changed = await move(0, 'delayed-conflict', 'west');
  const afterConflict = await capture('changed delayed intent refused');
  const retryWrites = backendCalls.slice(retryStart).filter(call => call.name.startsWith('noema_commit_')).length;
  const delayedRetry = verifyDelayedReceipt({
    actors, dropped, before:initial, first, newer, nextResult, replay, afterReplay,
    cacheRevision, changed, afterConflict, retryWrites,
  });

  assert.deepEqual(await sourceHashes(),provenance,'tested source changed during the probe');
  console.log(JSON.stringify({postgres:serverVersion,backend:'sqlite',controllers:tokens.length,source_sha256:provenance,
    storage:storageMode,flags:{NOEMA_COMMAND_RECEIPTS:'1',...storageFlags},
    faults:{lostResponse:lost.error?.code ?? 'recovered',chunkSave:save.error?.code ?? 'recovered',
      stagedChunks:failedChunkWrite.stagedChunks,chunkRollbackVerified:true,fence:fenced.error?.code},
    delayedRetry,phases,backendCalls},null,2));
}

try { await main(); }
finally {
  await runtime?.dispose();
  await Promise.all([pool.end(),rpcPool.end()]);
  await rm(tmp,{recursive:true,force:true});
}

// Run the guarded fixture once on the same disposable CI database.
if (storageMode === 'native') await import('./guarded-purchase-verification.mjs');
