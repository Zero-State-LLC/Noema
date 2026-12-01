#!/usr/bin/env node
/** Opt-in offline workerd acceptance. Synthetic REST settlement, not PostgreSQL or hosted G5. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const defaultTarget = process.argv.includes('--default-target');
const WORLD = 'test.hosted-canonical.transport-boundary';
const SEAL = 'sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395';
const activeRuntimes = new Set();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
async function bounded(promise, ms = 7000, label = 'operation') {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(`offline acceptance deadline exceeded: ${label}`)), ms);
  })]); } finally { clearTimeout(timer); }
}

async function scenario(script, mode) {
  let head;
  const commits = [];
  const held = deferred();
  const release = deferred();
  const sockets = [];
  let requests = 0;
  let adminToken;
  const remote = async request => {
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://tempo-fixture.invalid', 'external network forbidden');
    if (url.pathname === '/rest/v1/noema_world_heads') return Response.json(head ? [head] : []);
    assert.equal(url.pathname, '/rest/v1/rpc/noema_commit_canonical_settlement');
    const body = await request.json();
    commits.push(body);
    if (mode !== 'alarm' && commits.length === 1) { held.resolve(); await release.promise; }
    // Explicit synthetic REST acknowledgement. This does not validate SQL arbitration.
    head = { ...head, state_json: body.p_state_json, cycle: body.p_state_json.cycle,
      sequence: body.p_state_json.sequence, revision: (head?.revision || 0) + 1 };
    return Response.json({ ok: true, idempotent: false, revision: head.revision, sequence: head.sequence });
  };
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, compatibilityDate: '2025-01-01', host: '127.0.0.1', port: 0,
    durableObjects: { WORLD_DO: 'TempoPlatformFixtureDO' },
    bindings: { NOEMA_ENV: 'test', NOEMA_PROTOCOL_VERSION: '1', DEFAULT_WORLD_ID: defaultTarget ? WORLD : 'world.offline-tempo-control',
      ADMIN_OPERATOR_TOKEN: 'throwaway-offline-tempo-admin',
      TOKEN_SIGNING_SECRET: 'throwaway-offline-tempo-only', SUPABASE_URL: 'https://tempo-fixture.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'inert-fixture' },
    outboundService: remote, telemetry: { enabled: false },
  }));
  activeRuntimes.add(mf);
  const hit = (path, body, token) => {
    requests++;
    return bounded(mf.dispatchFetch('http://localhost' + path, {
      method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json',
        'X-Noema-Seal': SEAL, ...(adminToken ? { 'X-Noema-Admin-Token': adminToken } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
  };
  const probe = async () => (await hit('/__tempo_probe')).json();
  const command = (actor, envelope) => hit('/v1/command', envelope, actor.token).then(async r => ({ status: r.status, body: await r.json() }));
  const open = async () => {
    const response = await bounded(mf.dispatchFetch('http://localhost/protocol/v1/ws', { headers: { Upgrade: 'websocket' } }));
    assert.equal(response.status, 101);
    const ws = response.webSocket;
    assert.ok(ws);
    const pending = new Map();
    ws.addEventListener('message', event => {
      const frame = JSON.parse(String(event.data));
      pending.get(frame.request_id)?.(frame);
      pending.delete(frame.request_id);
    });
    ws.accept(); sockets.push(ws);
    return { ws, send(frame) {
      const promise = new Promise(resolve => pending.set(frame.request_id, resolve));
      ws.send(JSON.stringify({ protocol: 'agent-protocol/v1', world_id: WORLD, ...frame }));
      return bounded(promise, 7000, `WS ${frame.type} ${frame.request_id}`);
    } };
  };
  try {
    const admin = await hit('/v1/admin/session', { admin_token: 'throwaway-offline-tempo-admin' });
    assert.equal(admin.status, 200);
    adminToken = (await admin.json()).access_token;
    assert.ok(adminToken);
    const actors = [];
    for (const handle of ['tempo-a', 'tempo-b']) {
      const r = await hit('/v1/auth/dev-token', { handle, controller_type: 'agent' });
      assert.equal(r.status, 200);
      const { access_token: token } = await r.json();
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
      actors.push({ ...claims, session_id: claims.sid, token });
    }
    const seed = await (await hit('/__tempo_seed', actors.map(({ token, ...p }) => p))).json();
    head = { world_id: WORLD, state_json: seed, revision: 0, writer_generation: 'do.1',
      sequence: seed.sequence, cycle: seed.cycle, status: 'ACTIVE', settlement_health: 'HEALTHY' };
    const [a, b] = actors;
    const action = { world_id: WORLD, request_id: 'move.a', idempotency_key: 'move.a', command: 'MOVE', arguments: { target_id: 'east' } };
    assert.equal((await hit('/v1/command', action)).status, 401);
    const first = await command(a, action);
    assert.equal(first.status, 200); assert.equal(first.body.ok, true);
    const before = await probe();
    assert.equal(before.world.player_tempo.accepted.length, 1);
    assert.equal(before.world.cycle, seed.cycle);
    assert.ok(before.next_alarm > Date.now());
    if (mode === 'alarm') {
      const requestCount = requests;
      const idleStart = Date.now();
      // No poll, command, watch, explicit alarm(), getStorage(), or eviction during this interval.
      await sleep(Math.max(0, before.world.player_tempo.collect_deadline_ms - Date.now()) + 900);
      const idleEnd = Date.now();
      assert.equal(requests, requestCount);
      const after = await probe();
      assert.equal(after.alarms.length, 1, 'workerd delivered the storage alarm');
      const receipt = after.alarms[0];
      assert.ok(receipt.started >= idleStart && receipt.finished <= idleEnd);
      assert.equal(receipt.before_cycle, seed.cycle);
      assert.equal(receipt.after_cycle, seed.cycle + 1);
      assert.equal(after.world.cycle, seed.cycle + 1);
      assert.equal(after.world.players[a.player_id].room_id, 'room.b');
      assert.equal(after.world.players[b.player_id].room_id, 'room.a', 'missing action is not WAIT or MOVE');
      assert.equal(commits.length, 1);
      const moves = commits[0].p_events.filter(e => e.event_type === 'MOVE');
      assert.equal(moves.length, 1); assert.equal(moves[0].payload.player_id, a.player_id);
      assert.equal(after.world.unsettled.length, 0);
      assert.equal(after.world.player_tempo.phase, 'PRESENT');
      assert.deepEqual(after.world.player_tempo.last_accepted_snapshot.map(slot => slot.player_id), [a.player_id]);
      assert.deepEqual(commits[0].p_events.map(e => e.sequence),
        Array.from({ length: commits[0].p_events.length }, (_, i) => seed.sequence + 1 + i));
      assert.equal(commits[0].p_events.some(e => e.event_type === 'WAIT'), false);
      assert.equal(after.world.sequence, commits[0].p_events.at(-1).sequence);
      assert.equal(after.meta.settlement_health, 'HEALTHY');
      return { mode, evidence: 'local-real-workerd-storage-alarm', synthetic_rest: true,
        no_request_idle_ms: idleEnd - idleStart, receipt, cycle_delta: 1, move_events: moves.length,
        hibernation: 'not_observed', hosted_G5: 'not_run' };
    }
    const client = await open();
    assert.equal((await client.send({ type: 'ACT', request_id: 'no-auth', body: { command: 'LOOK' } })).type, 'ERROR');
    assert.equal((await client.send({ type: 'AUTH', request_id: 'bad-auth', body: { access_token: 'forged' } })).type, 'ERROR');
    const humanResponse = await hit('/v1/auth/dev-token', { handle: 'tempo-human', controller_type: 'human' });
    assert.equal(humanResponse.status, 403, 'public dev mint refuses human inhabit credentials');
    const unsealed = await client.send({ type: 'AUTH', world_id: defaultTarget ? WORLD : 'world.offline-tempo-control', request_id: 'unsealed-auth', body: { access_token: b.token } });
    assert.equal(unsealed.type, 'ERROR');
    const auth = await client.send({ type: 'AUTH', request_id: 'auth', body: { access_token: b.token, prompt_version_hash: SEAL, admin_token: adminToken } });
    assert.equal(auth.type, 'AUTH_ACK'); assert.equal(auth.body.player_id, b.player_id);
    client.ws.close();
    const resumed = await open();
    assert.equal((await resumed.send({ type: 'HELLO', request_id: 'resume', body: { resume_token: auth.body.resume_token } })).type, 'HELLO_ACK');
    // HELLO restores Agent identity and seal, but intentionally does not restore admin authority.
    if (!defaultTarget) {
      const denied = await resumed.send({ type: 'ACT', request_id: 'resume-without-admin', body: { command: 'OBSERVE' } });
      assert.equal(denied.type, 'ERROR');
      assert.equal(denied.error.message, 'X-Noema-Admin-Token required', 'resume restored Agent but not admin authority');
      const reauth = await resumed.send({ type: 'AUTH', request_id: 'resume-admin-auth', body: { access_token: b.token, prompt_version_hash: SEAL, admin_token: adminToken } });
      assert.equal(reauth.type, 'AUTH_ACK');
    }
    const look = await resumed.send({ type: 'ACT', request_id: 'resume-observe', body: { command: 'OBSERVE' } });
    assert.equal(look.type, 'ACT_RESULT'); assert.equal(look.body.ok, true);
    const second = { ...action, request_id: 'move.b', idempotency_key: 'move.b' };
    let httpDone = false; let wsDone = false;
    const socketCommand = () => resumed.send({ type: 'ACT', request_id: second.request_id,
      idempotency_key: second.idempotency_key, body: { command: 'MOVE', arguments: second.arguments } })
      .then(r => { wsDone = true; return r; });
    const httpCommand = () => command(b, second).then(r => { httpDone = true; return r; });
    const wsFirst = mode === 'overlap-ws-first';
    const leading = wsFirst ? socketCommand() : httpCommand();
    await bounded(held.promise, 7000, 'settlement gate');
    const trailing = wsFirst ? httpCommand() : socketCommand();
    await sleep(250);
    assert.equal(httpDone, false); assert.equal(wsDone, false);
    assert.equal(commits.length, 1);
    release.resolve();
    const receipts = await bounded(Promise.all([leading, trailing]));
    const [httpReceipt, wsReceipt] = wsFirst ? receipts.reverse() : receipts;
    assert.equal(httpReceipt.status, 200); assert.equal(wsReceipt.type, 'ACT_RESULT');
    assert.deepEqual(wsReceipt.body, httpReceipt.body);
    assert.equal(httpReceipt.body.ok, true);
    const after = await probe();
    assert.equal(after.world.cycle, seed.cycle + 1,
      `snapshot cycle ${after.world.cycle} must converge with acknowledged head cycle ${head.cycle}`);
    assert.deepEqual(after.canonical, head.state_json, 'entire canonical semantic snapshot converges after acknowledgement');
    assert.equal(after.meta.revision, head.revision);
    assert.equal(commits.length, 1);
    const moveEvents = commits[0].p_events.filter(e => e.event_type === 'MOVE');
    assert.equal(moveEvents.length, 2);
    assert.equal(new Set(moveEvents.map(e => e.payload.player_id)).size, 2);
    assert.deepEqual(after.world.player_tempo.last_accepted_snapshot.map(slot => slot.player_id).sort(), actors.map(actor => actor.player_id).sort());
    assert.equal(after.world.sequence, commits[0].p_events.at(-1).sequence);
    assert.equal(after.meta.settlement_health, 'HEALTHY');
    assert.equal(after.world.unsettled.length, 0);
    const retry = await command(b, second);
    assert.deepEqual(retry, httpReceipt); assert.equal(commits.length, 1);
    const otherPrincipal = await command(a, second);
    assert.notDeepEqual(otherPrincipal.body, httpReceipt.body, 'same key from another principal cannot borrow receipt');
    const invalidResume = await open();
    await invalidResume.send({ type: 'HELLO', request_id: 'bad-resume', body: { resume_token: auth.body.resume_token + 'x' } });
    assert.equal((await invalidResume.send({ type: 'ACT', request_id: 'bad-resume-act', body: { command: 'LOOK' } })).type, 'ERROR');
    const rebound = await resumed.send({ type: 'AUTH', request_id: 'rebind-a', body: { access_token: a.token, prompt_version_hash: SEAL, admin_token: adminToken } });
    assert.equal(rebound.type, 'AUTH_ACK'); assert.equal(rebound.body.player_id, a.player_id);
    const reboundAction = await resumed.send({ type: 'ACT', request_id: 'rebound-observe', body: { command: 'OBSERVE' } });
    assert.equal(reboundAction.body.observation.player_id, a.player_id, 'later AUTH selects its real principal');
    const stale = await open();
    await stale.send({ type: 'HELLO', request_id: 'pre-rotation-resume', body: { resume_token: auth.body.resume_token } });
    const rotation = await hit('/v1/auth/controller/rotate', {}, b.token);
    assert.equal(rotation.status, 200);
    const rotated = await rotation.json();
    assert.ok(rotated.access_token);
    assert.equal((await command(b, second)).status, 401, 'rotated access token is retired');
    const staleAct = await stale.send({ type: 'ACT', request_id: 'stale-retained', body: { command: 'OBSERVE' } });
    assert.equal(staleAct.type, 'ERROR'); assert.equal(staleAct.error.code, 'NOT_AUTHORIZED');
    assert.equal(staleAct.error.message, 'controller revoked', 'retained resumed identity rechecks canonical revocation');
    const staleResume = await open();
    await staleResume.send({ type: 'HELLO', request_id: 'stale-resume', body: { resume_token: auth.body.resume_token } });
    assert.equal((await staleResume.send({ type: 'ACT', request_id: 'stale-resume-act', body: { command: 'OBSERVE' } })).type, 'ERROR');
    const fresh = await staleResume.send({ type: 'AUTH', request_id: 'rotated-auth', body: { access_token: rotated.access_token, prompt_version_hash: SEAL, admin_token: adminToken } });
    assert.equal(fresh.type, 'AUTH_ACK'); assert.equal(fresh.body.player_id, b.player_id);
    const unchanged = await probe();
    assert.equal(unchanged.world.cycle, after.world.cycle);
    assert.equal(commits.length, 1, 'negative identity controls do not settle anything');
    return { mode, evidence: 'local-real-workerd-HTTP-WebSocket', synthetic_rest: true,
      auth_resume: 'observed', keyed_overlap: 'one-settlement-identical-receipts',
      canonical_snapshot_convergence: true,
      principal_separation: 'observed', invalid_resume: 'refused', human_inhabit_issuance: 'refused',
      stale_access_retained_and_resume: 'refused-after-rotation', later_AUTH_principal: 'observed', move_events: moveEvents.length,
      hibernation: 'not_observed', hosted_G5: 'not_run' };
  } finally {
    release.resolve();
    for (const ws of sockets) { try { ws.close(); } catch {} }
    await bounded(mf.dispose());
    activeRuntimes.delete(mf);
  }
}

if (!process.argv.includes('--run-local')) {
  console.log('Explicit opt-in required: --run-local. Offline Miniflare/workerd only, synthetic REST, no hosted G5.');
} else {
  const started = Date.now();
  const watchdog = setTimeout(async () => {
    console.error('offline acceptance exceeded 55 seconds, disposing owned runtimes');
    const forceExit = setTimeout(() => process.exit(1), 3000);
    try { await Promise.allSettled([...activeRuntimes].map(mf => mf.dispose())); }
    finally { clearTimeout(forceExit); process.exit(1); }
  }, 55000);
  try {
    const bundle = await build({ entryPoints: [fileURLToPath(new URL('./tempo-platform-fixture.ts', import.meta.url))],
      bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' });
    const scenarios = [];
    const modes = ['overlap-http-first', 'overlap-ws-first'];
    if (!process.argv.includes('--overlap-only')) modes.unshift('alarm');
    for (const mode of modes) scenarios.push(await scenario(bundle.outputFiles[0].text, mode));
    console.log(JSON.stringify({ schema: 'tempo-platform-local/v1', target_kind: defaultTarget ? 'default' : 'admitted-isolated', scenarios,
      duration_ms: Date.now() - started, runtime_disposed: true, hosted_G5: 'not_run' }, null, 2));
  } finally { clearTimeout(watchdog); }
}
