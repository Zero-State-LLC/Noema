// Actual CLI/browser lifecycle regression probes. No hosted targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const driver = process.env.PLAYWRIGHT_MODULE;
const chrome = process.env.CHROME_EXECUTABLE;
const identity = pid => { try { return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ')[19]; } catch { return undefined; } };
const alive = pid => identity(pid) !== undefined;
const scripts = ['trace-browser-qualification.mjs', 'public-handler-browser-qualification.mjs'];
for (const script of scripts) for (const mode of ['assertion', 'SIGINT', 'SIGTERM']) {
  test(`${script}: ${mode} closes actual launched browser, listener and owned bundle`, { skip: process.platform !== 'linux' || !driver || !chrome, timeout: 60000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'noema-harness-probe-'));
    const state = join(dir, 'state.json');
    const wrapper = join(dir, 'driver.mjs');
    await writeFile(wrapper, `import { chromium as real } from ${JSON.stringify(driver)};
import { writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
export const chromium = { async launch(options) {
 const browser = await real.launch(options);
 const rows = execFileSync('ps', ['-eo', 'pid=,ppid='], {encoding:'utf8'}).trim().split('\\n').map(l=>l.trim().split(/\\s+/).map(Number));
 const descendants = new Set([process.pid]);
 for(let i=0;i<10;i++) for(const [pid,parent] of rows) if(descendants.has(parent)) descendants.add(pid);
 descendants.delete(process.pid);
 const listener = process._getActiveHandles().find(h=>h.constructor.name==='Server');
 const identities = Object.fromEntries([...descendants].flatMap(pid => { try { return [[pid, readFileSync('/proc/'+pid+'/stat','utf8').split(') ').at(-1).split(' ')[19]]]; } catch { return []; } }));
 writeFileSync(${JSON.stringify(state)}, JSON.stringify({pids:Object.keys(identities).map(Number),identities,port:listener.address().port}));
 browser.newContext = async () => { ${mode === 'assertion' ? "throw new Error('deliberate post-launch assertion failure');" : 'await new Promise(()=>{});'} };
 return browser;
}};`);
    const child = spawn(process.execPath, [join(root, 'scripts', script)], { cwd: root, env: { ...process.env, PLAYWRIGHT_MODULE: wrapper, JCODE_SCRATCH_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', b => output += b); child.stderr.on('data', b => output += b);
    const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({code, signal})));
    let owner;
    try {
      for (let i=0;i<400;i++) { try { owner=JSON.parse(await readFile(state, 'utf8')); break; } catch {} if(child.exitCode !== null || child.signalCode !== null) break; await delay(50); }
      assert(owner, `browser launched and attested: ${output}`);
      if(mode !== 'assertion') child.kill(mode);
      const result = await Promise.race([exited, delay(10000, undefined, {ref:false}).then(()=>{ throw new Error('harness failed to exit'); })]);
      assert.notEqual(result.code, 0);
      for(let i=0;i<100 && owner.pids.some(alive);i++) await delay(50);
      assert.deepEqual(owner.pids.filter(alive), [], 'all observed owned browser child PIDs stopped');
      await assert.rejects(fetch(`http://127.0.0.1:${owner.port}/ready`));
      assert.deepEqual((await readdir(dir)).filter(n => n.startsWith('trace-browser-') || n.startsWith('public-handler-browser-')), [], 'temporary executable bundle removed');
      assert(!(await readdir(dir)).some(n => n.endsWith('receipt.json')), 'failure never writes success receipt');
      if(mode === 'assertion') assert.match(output, /deliberate post-launch assertion failure/);
      else assert.equal(result.code, mode === 'SIGINT' ? 130 : 143);
    } finally {
      if(child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      for(const pid of owner?.pids || []) { if(identity(pid) === owner.identities[pid]) { try { process.kill(pid, 'SIGKILL'); } catch {} } }
      await rm(dir, {recursive:true, force:true});
    }
  });
}
