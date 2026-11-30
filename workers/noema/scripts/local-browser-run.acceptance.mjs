import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localBrowserRun } from './local-browser-run.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));

test('fresh run identity, exclusive receipt creation and no historical overwrite', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'noema-receipt-probe-'));
  const one = await localBrowserRun(root, dir, 'one');
  const two = await localBrowserRun(root, dir, 'one');
  try {
    assert.notEqual(one.runId, two.runId);
    const receipt = { source_base: 'exact-source', source_hashes: { harness: 'hash' }, browser: 'version', generated_at: new Date().toISOString() };
    const output = await one.receipt(undefined, receipt);
    const bytes = await readFile(output, 'utf8');
    assert.deepEqual(JSON.parse(bytes), {...receipt, run_id: one.runId});
    await assert.rejects(two.receipt(output, receipt), { code: 'EEXIST' });
    assert.equal(await readFile(output, 'utf8'), bytes);
    const link = join(dir, 'historical-link.json');
    await symlink(output, link);
    await assert.rejects(two.receipt(link, receipt), { code: 'EEXIST' });
    assert.equal(await readFile(output, 'utf8'), bytes);
    const second = await two.receipt(undefined, receipt);
    assert.notEqual(second, output);
  } finally { await one.close(); await two.close(); await rm(dir, {recursive:true, force:true}); }
});

test('reject scratch and receipt locations inside checkout, including symlink aliases', async () => {
  await assert.rejects(localBrowserRun(root, root, 'forbidden'), /outside repository/);
  const dir = await mkdtemp(join(tmpdir(), 'noema-location-probe-'));
  const run = await localBrowserRun(root, dir, 'probe');
  try {
    await symlink(root, join(dir, 'alias'));
    await assert.rejects(localBrowserRun(root, join(dir, 'alias'), 'forbidden'), /outside repository/);
    await assert.rejects(run.receipt(join(dir, 'alias', 'never-created.json'), {}), /outside repository/);
  } finally { await run.close(); await rm(dir, {recursive:true, force:true}); }
});

test('cleanup attempts listener and bundle even if browser close fails and is idempotent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'noema-close-probe-'));
  const run = await localBrowserRun(root, dir, 'probe');
  const events = [];
  run.ownBrowser({ close: async () => { events.push('browser'); throw new Error('close fault'); } });
  run.ownServer({ closeAllConnections() { events.push('connections'); }, close(cb) { events.push('listener'); cb(); } });
  try {
    await assert.rejects(run.close(), /cleanup failed/);
    await assert.rejects(run.close(), /cleanup failed/);
    assert.deepEqual(events, ['browser', 'connections', 'listener']);
    assert.deepEqual(await readdir(dir), []);
  } finally { await rm(dir, {recursive:true, force:true}); }
});
