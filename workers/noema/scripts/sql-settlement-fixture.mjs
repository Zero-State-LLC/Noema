// Local-only PostgreSQL fixture. Never connects to a configured or hosted database.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const repo = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
export const quote = (value) => "'" + String(value).replaceAll("'", "''") + "'";

export function rpcSql(body) {
  const values = Object.entries(body).map(([key, value]) => {
    if (!/^p_[a-z_]+$/.test(key)) throw new Error('Invalid SQL RPC parameter name');
    let literal;
    if (value === null) literal = 'NULL';
    else if (typeof value === 'number' || typeof value === 'boolean') literal = String(value);
    else if (typeof value === 'object') literal = quote(JSON.stringify(value)) + '::jsonb';
    else literal = quote(value);
    return `${key} => ${literal}`;
  });
  return 'SELECT public.noema_commit_canonical_settlement(' + values.join(',') + ');';
}

export function candidate(overrides = {}) {
  const state = { world_id: 'world.sql-binding', sequence: 1, winner: 'a' };
  const canonical = JSON.stringify(state);
  return {
    p_settlement_id: 'settlement.sql-binding',
    p_world_id: state.world_id,
    p_expected_revision: 0,
    p_writer_generation: 'writer.a',
    p_genesis_id: null,
    p_status: 'ACTIVE',
    p_settlement_health: 'HEALTHY',
    p_state_json: state,
    p_canonical_state_json: canonical,
    p_state_digest: 'sha256:' + createHash('sha256').update(canonical).digest('hex'),
    p_events: [{
      event_id: 'event.sql-binding',
      event_type: 'TEST',
      sequence: 1,
      cycle: 1,
      player_id: 'player.a',
      controller_id: 'controller.a',
      session_id: 'session.a',
      payload: { winner: 'a' },
      previous_digest: null,
      digest: 'sha256:event.a',
    }],
    p_allow_bootstrap: false,
    ...overrides,
  };
}

export async function disposablePostgres({ repair = true } = {}) {
  const name = 'noema-sql-binding-' + randomUUID();
  const children = new Set();
  let disposed = false;
  const docker = (args, input) => execFileSync('docker', args, {
    input,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 16 * 1024 * 1024,
    // Expected SQL refusals belong to the returned error, not ambient logs.
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
  const psqlArgs = [
    'exec', '-i', '-e', 'PGOPTIONS=-c statement_timeout=10000 -c lock_timeout=8000',
    name, 'psql', '-q', '-U', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1',
  ];
  const ensureLive = () => {
    if (disposed) throw new Error('Disposable PostgreSQL fixture already cleaned up');
  };
  const sql = (text) => {
    ensureLive();
    return docker(psqlArgs, text);
  };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    for (const child of children) child.kill('SIGKILL');
    try {
      docker(['rm', '-f', name]);
    } finally {
      process.removeListener('exit', onExit);
      process.removeListener('SIGINT', onInterrupt);
      process.removeListener('SIGTERM', onTerminate);
    }
  };
  const onExit = () => {
    try { cleanup(); } catch { /* Best effort during process teardown. */ }
  };
  const onInterrupt = () => {
    onExit();
    process.exit(130);
  };
  const onTerminate = () => {
    onExit();
    process.exit(143);
  };

  docker(['image', 'inspect', 'postgres:17']);
  process.once('exit', onExit);
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onTerminate);
  try {
    docker([
      'run', '--pull=never', '-d', '--rm', '--name', name,
      '--network', 'none', '--memory', '512m', '--cpus', '1',
      '--tmpfs', '/var/lib/postgresql/data:rw,size=256m',
      '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17',
    ]);
    let ready = false;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']);
        sql('SELECT 1;');
        ready = true;
        break;
      } catch {
        await new Promise((resolveReady) => setTimeout(resolveReady, 100));
      }
    }
    if (!ready) throw new Error('Disposable PostgreSQL startup exhausted its 30-second deadline');
    sql('CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
    const migrations = [
      '20260812195616_noema_settled_events.sql',
      '20260813210000_noema_world_heads.sql',
      '20260813223000_noema_world_head_fence.sql',
      '20260813233000_noema_atomic_canonical_settlement.sql',
    ];
    if (repair) migrations.push(
      '20261129010000_noema_settlement_replay_binding.sql',
      '20261129030000_noema_legacy_settlement_replay_index.sql',
    );
    for (const file of migrations) sql(readFileSync(resolve(repo, 'supabase/migrations', file), 'utf8'));
    const reset = () => sql("TRUNCATE public.noema_canonical_settlements,public.noema_settled_events,public.noema_world_heads; INSERT INTO public.noema_world_heads(world_id,sequence,revision,writer_generation) VALUES ('world.sql-binding',0,0,'writer.a');");
    const rpc = (body) => JSON.parse(sql('SET ROLE service_role; ' + rpcSql(body)));
    const asyncSql = (text) => new Promise((resolveSql, rejectSql) => {
      ensureLive();
      const child = spawn('docker', psqlArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
      children.add(child);
      let out = '';
      let err = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
        rejectSql(new Error('Disposable PostgreSQL async SQL exceeded 15-second deadline'));
      }, 15000);
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.stderr.on('data', (chunk) => { err += chunk; });
      child.once('error', (error) => {
        clearTimeout(timer);
        children.delete(child);
        rejectSql(error);
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        children.delete(child);
        if (timedOut) rejectSql(new Error('Disposable PostgreSQL async SQL exceeded 15-second deadline'));
        else if (code !== 0) rejectSql(Object.assign(new Error(err || `psql exited with ${code}`), { stderr: err, stdout: out }));
        else resolveSql(out.trim());
      });
      child.stdin.on('error', (error) => {
        // A closed server/client may reject its input before close settles.
        if (error.code !== 'EPIPE') rejectSql(error);
      });
      child.stdin.end(text);
    });
    return { name, sql, rpc, reset, cleanup, asyncSql };
  } catch (error) {
    try { cleanup(); } catch { /* Preserve the initialization failure. */ }
    throw error;
  }
}
