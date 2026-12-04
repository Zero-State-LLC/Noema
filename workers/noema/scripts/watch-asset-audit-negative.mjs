// SPDX-License-Identifier: LicenseRef-Zero-State-Proprietary-1.0
// Run explicitly with Node. Uses a private temporary fixture, never the original files.
import { strict as assert } from 'node:assert';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const worker = resolve(process.argv[2] || '.', 'workers/noema');
const audit = fileURLToPath(new URL('./watch-asset-audit.mjs', import.meta.url));
const fixture = mkdtempSync(join(tmpdir(), 'watch-assets-'));
const fake = join(fixture, 'workers/noema');
const out = join(fixture, 'report');
const path = name => join(fake, 'public/assets', name);
try {
  mkdirSync(join(fake,'src'), {recursive:true});
  for (const file of ['package.json','src/chamber-map-graph.ts','src/watch-asset-contract.js',
    'src/watch-asset-manifest.json','src/watch-stage-client.js','public/assets']) {
    cpSync(join(worker,file), join(fake,file), {recursive:true});
  }
  symlinkSync(join(worker,'node_modules'),join(fake,'node_modules'),'junction');
  const replace = (name,from,to) => {
    const file = path(name);
    const data = readFileSync(file);
    const i = data.indexOf(from);
    assert(i>=0 && from.length===to.length, 'Mutation precondition failed for '+name);
    data.write(to,i);
    writeFileSync(file,data);
  };
  replace('world/foundry-corridor-room.glb','room.transit-ring','room.transit-xxxx');
  replace('residents/rivet/inspection.glb','socket_tool_grip','socket_tool_fake');
  replace('props/spanner.glb','glTF','NOPE');
  rmSync(path('props/cargo.glb'));
  cpSync(path('props/charter.glb'),path('props/ledger.glb'));
  const run=spawnSync(process.execPath,[audit,'--root',fixture,'--out',out,'--stage'],{encoding:'utf8'});
  assert.equal(run.status,1,run.stdout+run.stderr);
  const {errors}=JSON.parse(readFileSync(join(out,'audit-summary.json'),'utf8'));
  for (const message of ['exit anchors differ','Missing socket tool_grip',
    'Invalid GLB header','Missing assets/props/cargo.glb','Duplicate GLB']) {
    assert(errors.some(e=>e.includes(message)), 'Uncaught mutation: '+message+'\n'+errors.join('\n'));
  }
  assert(!existsSync(join(out,'assets')), 'Invalid input must not produce replacement manifests');
  console.log('PASS: corrupt file, missing model, duplicate model, wrong public destination and missing tool socket rejected.');
} finally {
  rmSync(fixture, {recursive:true,force:true});
}
