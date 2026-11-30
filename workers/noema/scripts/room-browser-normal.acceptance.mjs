// Full local browser CLI acceptance, including source/run/version binding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('..', import.meta.url));
function run(script, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'test', script)], {cwd:root, env:{...process.env, ...env}, stdio:['ignore','pipe','pipe']});
    let out='', err='';
    child.stdout.on('data', b=>out+=b); child.stderr.on('data', b=>err+=b);
    child.on('error', reject);
    child.on('exit', code=>resolve({code,out,err}));
  });
}
for(const [script, key] of [['room-browser-qualification.mjs','ROOM_RECEIPT']]) {
  test(`${script}: real browser positive controls, fresh receipt binding, historical overwrite refusal`, {skip:!process.env.PLAYWRIGHT_MODULE || !process.env.CHROME_EXECUTABLE, timeout:120000}, async () => {
    const dir=await mkdtemp(join(tmpdir(),'noema-full-browser-probe-'));
    try {
      const result=await run(script,{JCODE_SCRATCH_DIR:dir, ROOM_RECEIPT:''});
      assert.equal(result.code,0,result.err);
      const summary=JSON.parse(result.out.trim().split('\n').at(-1));
      const original=await readFile(summary.receipt,'utf8');
      const receipt=JSON.parse(original);
      assert.match(receipt.run_id,/^[a-f0-9-]{36}$/);
      assert.equal(receipt.source_base,execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim());
      assert.equal(typeof receipt.source_tree_clean,'boolean');
      if(process.env.REQUIRE_CLEAN_HARNESS === '1') assert.equal(receipt.source_tree_clean,true);
      assert.equal(receipt.browser,summary.browser);
      assert(Number.isFinite(Date.parse(receipt.generated_at)));
      for(const [path, hash] of Object.entries(receipt.source_hashes)) assert.equal(hash,createHash('sha256').update(await readFile(join(root,path))).digest('hex'),path);
      assert(receipt.source_hashes['scripts/local-browser-run.mjs']);
      assert.equal(receipt.controls.outboundBrowserPositiveControl,true);
      assert.equal(receipt.controls.unexpectedOutboundBrowserRequests,0);
      assert.equal(receipt.controls.listenerClosed,true);
      assert.equal(receipt.controls.sourceHashesUnchanged,true);
      assert.equal(receipt.controls.outboundApplicationPositiveControl,true);
      assert.equal(receipt.controls.outboundApplicationFetches,0);
      assert.equal(receipt.controls.blockedExternalBrowserRequests,1);
      assert.equal(receipt.cases.length,12);
      for(const entry of receipt.cases) {
        assert(entry.screenshot.includes(receipt.run_id));
        assert.equal(entry.screenshot_sha256,createHash('sha256').update(await readFile(join(dir,entry.screenshot))).digest('hex'));
      }
      const before = (await readdir(dir)).sort();
      const retry=await run(script,{JCODE_SCRATCH_DIR:dir,[key]:summary.receipt});
      assert.notEqual(retry.code,0);
      assert.match(retry.err,/EEXIST/);
      assert.equal(await readFile(summary.receipt,'utf8'),original);
      assert.deepEqual((await readdir(dir)).sort(),before,'overwrite refusal leaves original screenshots and receipt only');
      for(const entry of receipt.cases) assert.equal(entry.screenshot_sha256,createHash('sha256').update(await readFile(join(dir,entry.screenshot))).digest('hex'));
      const fresh = await run(script,{JCODE_SCRATCH_DIR:dir,ROOM_RECEIPT:''});
      assert.equal(fresh.code,0,fresh.err);
      const freshReceipt = JSON.parse(await readFile(JSON.parse(fresh.out.trim().split('\n').at(-1)).receipt,'utf8'));
      assert.notEqual(freshReceipt.run_id,receipt.run_id);
      assert(freshReceipt.cases.every(c => !receipt.cases.some(old => old.screenshot === c.screenshot)));
      assert.equal(await readFile(summary.receipt,'utf8'),original);
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
}
