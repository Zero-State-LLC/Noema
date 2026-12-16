import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, open, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function stagePreparedSdk({ directory, checkout, specCompat }) {
  assert.ok(isAbsolute(directory) && isAbsolute(checkout));
  const pin = JSON.parse(await readFile(specCompat, 'utf8')).client_ci_pin.commit;
  assert.match(pin, /^[0-9a-f]{40}$/);
  await mkdir(directory, { mode: 0o700 });
  const checkedPin = join(directory, '.fixture-head');
  const archive = join(directory, '.fixture-sdk.tar');
  const receipt = await open(checkedPin, 'wx', 0o600);
  try {
    execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { stdio: ['ignore', receipt.fd, 'inherit'] });
  } finally {
    await receipt.close();
  }
  assert.equal((await readFile(checkedPin, 'utf8')).trim(), pin);
  await rm(checkedPin);
  execFileSync('git', ['-C', checkout, 'archive', '--format=tar', '--output=' + archive, pin], { stdio: 'inherit' });
  execFileSync('tar', ['-xf', archive, '-C', directory], { stdio: 'inherit' });
  await rm(archive);
  for (const name of ['sdk-exact-move-exit.patch', 'sdk-prepared-http-action.patch']) {
    const overlay = fileURLToPath(new URL('./' + name, import.meta.url));
    execFileSync('git', ['apply', '--check', overlay], { cwd: directory, stdio: 'inherit' });
    execFileSync('git', ['apply', overlay], { cwd: directory, stdio: 'inherit' });
  }
  return join(directory, 'src');
}

// The existing runner's disposable world is the Worker's configured default.
// Keep the SDK's operator endpoint and credentials intact at this loopback
// boundary, then forward the exact envelope to the fixture's default-world
// Agent endpoint under the fixture seal.
export async function prepareSdkBridge({ dispatch, workerUrl, actor, admin, world, seal, key }) {
  const transcript = [];
  const faults = [];
  let moveAckDropped = false;
  assert.equal(workerUrl.hostname, '127.0.0.1');
  const server = createServer(async (request, response) => {
    try {
      assert.equal(request.socket.remoteAddress, '127.0.0.1');
      if (request.method === 'GET' && request.url === '/.well-known/noema-agent.json') {
        const discovery = await dispatch(new URL(request.url, workerUrl));
        response.writeHead(discovery.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(Buffer.from(await discovery.arrayBuffer()));
        return;
      }
      assert.equal(request.method, 'POST');
      assert.equal(request.url, '/v1/operator/test-world/command');
      assert.equal(request.headers.authorization, 'Bearer ' + actor.access_token);
      assert.equal(request.headers['x-noema-admin-token'], admin);
      let size = 0;
      const chunks = [];
      for await (const part of request) {
        size += part.length;
        assert.ok(size < 16_384);
        chunks.push(part);
      }
      const bytes = Buffer.concat(chunks);
      const envelope = JSON.parse(bytes.toString('utf8'));
      assert.equal(envelope.world_id, world);
      if (envelope.command === 'OBSERVE') {
        assert.deepEqual(envelope.arguments, { observation_schema: 'noema.hosted-observation/1' });
      } else {
        assert.equal(envelope.command, 'MOVE');
        assert.deepEqual(Object.keys(envelope.arguments), ['exit_id']);
        assert.equal(envelope.request_id, key);
        assert.equal(envelope.idempotency_key, key);
      }
      const worker = await dispatch(new URL('/v1/command', workerUrl), {
        method: 'POST', headers: { authorization: request.headers.authorization,
          'content-type': 'application/json', 'x-noema-seal': seal },
        body: bytes,
      });
      const output = Buffer.from(await worker.arrayBuffer());
      const outcome = JSON.parse(output.toString('utf8'));
      const ackDropped = envelope.command === 'MOVE' && !moveAckDropped;
      if (ackDropped) {
        assert.equal(worker.status, 200);
        assert.equal(outcome.ok, true);
        assert.equal(response.headersSent, false);
        moveAckDropped = true;
      }
      transcript.push({ bytes, envelope, outcome, ackDropped });
      if (ackDropped) {
        response.destroy();
        return;
      }
      response.writeHead(worker.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(output);
    } catch (error) {
      faults.push(error?.code ?? 'BRIDGE_REQUEST_FAILED');
      response.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end('{"ok":false,"error":{"code":"BRIDGE_REQUEST_FAILED"}}');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    transcript,
    faults,
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

export async function runSdkProbe(packet, sdk) {
  assert.ok(isAbsolute(sdk));
  const child = spawn('python3', ['-B', '-s', fileURLToPath(new URL('./sdk_prepared_move.py', import.meta.url))], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NOEMA_PREPARED_SDK_SRC: sdk, PYTHONPATH: sdk,
      NOEMA_TOKEN: '', NOEMA_WORLD_ID: '', no_proxy: '127.0.0.1' },
  });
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
  child.stderr.on('data', part => { diagnostics = (diagnostics + part.toString('ascii')).slice(0, 120); });
  const status = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
    child.stdin.on('error', reject);
  });
  const timer = setTimeout(() => child.kill(), 12000);
  child.stdin.end(JSON.stringify(packet));
  let code;
  try {
    code = await status;
  } finally {
    clearTimeout(timer);
  }
  assert.equal(tooLarge, false);
  const safe = /^[a-zA-Z_]{1,60}$/.test(diagnostics.trim()) ? diagnostics.trim() : '';
  assert.equal(code, 0, 'SDK Python process failed ' + safe);
  const result = JSON.parse(output);
  assert.ok(!output.includes(packet.token) && !output.includes(packet.admin));
  const expected = packet.mode === 'initial'
    ? { ok: false, request_id: packet.key, failure: 'RETRYABLE_TRANSPORT' }
    : { ok: true, request_id: packet.key };
  assert.deepEqual(result, expected);
}
