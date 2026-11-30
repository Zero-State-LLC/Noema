// Opt-in local lifecycle acceptance. Uses only the fixture's owned disposable DB.
import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { disposablePostgres } from './sql-settlement-fixture.mjs';

const mode = process.argv[2];
if (process.argv[2] === '--fixture-child') {
  const behavior = process.argv[3];
  const pg = await disposablePostgres();
  process.send({ ready: true, name: pg.name });
  if (behavior === 'SIGINT' || behavior === 'SIGTERM') {
    // Keep the actual fixture alive until its parent's signal reaches its handlers.
    setInterval(() => {}, 1000);
  } else {
    try {
      if (behavior === 'failure') throw new Error('synthetic lifecycle failure');
      if (behavior === 'timeout') {
        const start = Date.now();
        await assert.rejects(pg.asyncSql('SELECT pg_sleep(60);'), /statement timeout|deadline/);
        assert(Date.now() - start < 20000, 'SQL timeout is bounded');
      } else assert.equal(pg.sql('SELECT 1;'), '1');
    } catch (error) {
      if (behavior !== 'failure' || error.message !== 'synthetic lifecycle failure') throw error;
    } finally {
      pg.cleanup();
      pg.cleanup(); // Idempotence is part of the local fixture contract.
    }
    process.disconnect();
  }
} else {
  assert.equal(mode, undefined, 'No targets or database URLs are accepted');
  const results = [];
  for (const behavior of ['normal', 'failure', 'timeout', 'SIGINT', 'SIGTERM']) {
    const child = fork(fileURLToPath(import.meta.url), ['--fixture-child', behavior], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let name;
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdout.resume();
    const start = Date.now();
    try {
      const code = await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error('fixture lifecycle exceeded 60 seconds')), 60000);
        child.on('message', (message) => {
          if (!message?.ready) return;
          name = message.name;
          assert.match(name, /^noema-sql-binding-[0-9a-f-]+$/);
          if (behavior === 'SIGINT' || behavior === 'SIGTERM') child.kill(behavior);
        });
        child.once('error', (error) => { clearTimeout(deadline); reject(error); });
        child.once('close', (exitCode) => { clearTimeout(deadline); resolve(exitCode); });
      });
      assert.equal(code, behavior === 'SIGINT' ? 130 : behavior === 'SIGTERM' ? 143 : 0,
        `fixture exit mismatch for ${behavior}: ${stderr}`);
      assert(name, 'actual fixture readiness observed');
      const inspect = spawnSync('docker', ['inspect', name], { encoding: 'utf8', timeout: 10000 });
      assert.notEqual(inspect.status, 0, 'owned fixture container must be removed');
      assert.match(inspect.stderr, /No such (object|container)/i, 'Docker failure must be absence, not an unavailable daemon');
      results.push({ behavior, exit_code: code, removed: true, elapsed_ms: Date.now() - start });
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
  }
  console.log(JSON.stringify({ claim: 'actual disposable PostgreSQL fixture lifecycle only', results }, null, 2));
}
