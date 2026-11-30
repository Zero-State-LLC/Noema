// Resource ownership for local-only qualification CLIs. No target configuration.
import assert from 'node:assert/strict';
import { realpath, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export async function localBrowserRun(root, scratch, prefix) {
  assert(scratch, 'Set JCODE_SCRATCH_DIR to an outside-repository scratch directory');
  const repository = await realpath(resolve(root, '../..'));
  const directory = await realpath(scratch);
  const rel = relative(repository, directory);
  assert(rel === '..' || rel.startsWith('../') || isAbsolute(rel), 'Scratch must be outside repository');
  const temp = await mkdtemp(join(directory, prefix + '-'));
  const runId = randomUUID();
  let browser, server, cleaning;
  let interrupted = false;
  const cleanup = () => cleaning ||= (async () => {
    const errors = [];
    // Attempt every resource even if one close fails.
    try { if (browser) await (await browser).close(); } catch (error) { errors.push(error); }
    try {
      if (server) {
        server.closeAllConnections();
        await new Promise((done, reject) => server.close(error => error && error.code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : done()));
      }
    } catch (error) { errors.push(error); }
    try { await rm(temp, { recursive: true, force: true }); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError(errors, 'Local browser cleanup failed');
  })();
  const handlers = new Map(['SIGINT', 'SIGTERM'].map((signal, i) => [signal, async () => {
    if (interrupted) return;
    interrupted = true;
    try { await cleanup(); process.exit(130 + i * 13); }
    catch (error) { console.error(error); process.exit(1); }
  }]));
  for (const [signal, handler] of handlers) process.on(signal, handler);
  return {
    temp, runId,
    ownBrowser(value) { browser = value; return value; },
    ownServer(value) { server = value; return value; },
    async close() {
      try { await cleanup(); }
      finally { for (const [signal, handler] of handlers) process.off(signal, handler); }
    },
    async receipt(requested, receipt) {
      assert(!interrupted, 'Interrupted runs cannot publish receipts');
      const output = requested || join(directory, `${prefix}-${runId}-receipt.json`);
      const parent = await realpath(resolve(output, '..'));
      const location = relative(repository, parent);
      assert(location === '..' || location.startsWith('../') || isAbsolute(location), 'Receipt must be outside repository');
      // Exclusive creation also rejects existing symlinks and historical receipts.
      await writeFile(output, JSON.stringify({ ...receipt, run_id: runId }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      return output;
    },
  };
}
