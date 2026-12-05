// SPDX-License-Identifier: LicenseRef-Zero-State-Proprietary-1.0
// Offline WATCH production audit. All writes go to --out. The checkout remains untouched.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { strict as assert } from 'node:assert';

const { values: args } = parseArgs({options: {
  root: { type: 'string', default: '.' }, out: { type: 'string' },
  sources: { type: 'string' }, pack: { type: 'string', multiple: true },
  stage: { type: 'boolean' }, 'require-sources': { type: 'boolean' },
}});
assert(args.out, 'Usage: node watch-asset-audit.mjs --root CHECKOUT --out RESULTS [--stage] [--sources ART_ROOT] [--pack PATH ...]');
const worker = resolve(args.root, 'workers/noema');
const pub = join(worker, 'public');
const assets = join(pub, 'assets');
const out = resolve(args.out);
assert(out !== pub && !out.startsWith(pub + sep), 'Use a staging directory outside public/');
const req = createRequire(join(worker, 'package.json'));
const local = path => import(pathToFileURL(path).href);
const sharp = req('sharp');
const { Box3, Vector3 } = await local(join(dirname(req.resolve('three')), 'three.module.js'));
// Run the checkout's own bindings and TS graph under the same bundler as WATCH.
// This also supports Node versions without native TS stripping.
async function checkoutModule(path) {
  const { outputFiles } = await req('esbuild').build({
    entryPoints:[path],bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const { GLTFLoader } = await local(req.resolve('three/addons/loaders/GLTFLoader.js'));
const { MeshoptDecoder } = await local(req.resolve('three/addons/libs/meshopt_decoder.module.js'));
const { residentAsset, districtAsset, propForClip } = await checkoutModule(join(worker, 'src/watch-asset-contract.js'));
const graph = join(worker, 'src/chamber-map-graph.ts');
const rooms = (await checkoutModule(graph)).chamberMapRooms();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = p => JSON.parse(readFileSync(p, 'utf8'));
const hashFile = p => existsSync(p) ? sha(readFileSync(p)) : null;
const round = n => +n.toFixed(6);
const strings = values => [...values].sort();
const save = (path, data) => {
  const file = join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
};
const bindings = json(join(worker, 'src/watch-asset-manifest.json'));
const aggregate = json(join(assets,'manifest.json'));
const world = json(join(assets,'world/manifest.json'));
const registry = new Map(world.assets.map(item => [item.id, item]));
const residents = new Map(bindings.residents.map(id => [id, json(join(assets, 'residents', id, 'manifest.json'))]));
const expected = new Map(), errors = [], stale = [], models = [], hashes = new Map();
const register = (url, meta) => {
  assert(url.startsWith('/assets/') && /[?]v=[a-z0-9._-]+$/i.test(url) && !url.endsWith('=undefined'), 'Invalid bound URL '+url);
  const path = url.split('?')[0].slice(1);
  assert(!expected.has(path), 'Duplicate binding: ' + path);
  expected.set(path, { ...meta, url });
};
assert.deepEqual(strings(Object.keys(rooms)),strings(bindings.districts.map(slug => 'room.' + slug)));
assert.equal(registry.size, world.assets.length, 'Duplicate world IDs');
assert.equal(residents.size, bindings.residents.length, 'Duplicate resident IDs');
for (const district of Object.keys(rooms)) {
  for (const tier of ['overview','room']) register(districtAsset(district,tier), {district,tier,category:'district'});
}
for (const [resident, metadata] of residents) {
  assert.equal(metadata.resident, resident);
  for (const tier of ['overview','room','inspection']) register(residentAsset(resident,tier), {resident,tier,category:'resident'});
  const prop = propForClip(metadata.signature);
  assert(prop, 'No tool for ' + metadata.signature);
  register(prop.url, {resident, category:'prop', clip:metadata.signature, socket:prop.socket});
}
const sourceRoot = args.sources && resolve(args.sources);
assert(!args['require-sources'] || sourceRoot, '--require-sources requires --sources');
const packs = [...(args.pack ?? []).map(p => resolve(p))];
if (sourceRoot) for (const p of ['MotionKit','Production/props','Hall10','WorldKit']) packs.push(join(sourceRoot, p));
const receipts = sourceRoot && join(sourceRoot,'Production/receipt.json');
const receipt = receipts && existsSync(receipts) ? json(receipts) : undefined;
const production = sourceRoot && join(sourceRoot,'Production/Provenance.md');
const notes = production && existsSync(production) ? readFileSync(production,'utf8') : '';
const residentReference = id => id === 'rivet' ? notes.match(/Rivet used ([\w-]+\.png)/)?.[1]
  : receipt?.records.find(r=>r.resident===id)?.tasks.find(t=>t.stage==='image_to_3d')?.parameters.reference;

function matchSource(meta, name, hash) {
  for (const base of packs) {
    const isResident = meta.category==='resident', isProp = meta.category==='prop';
    const glbs = isResident ? [meta.resident + '/' + name] : isProp ? [name] : ['optimized/'+name,'runtime/'+name];
    for (const exportFile of glbs) {
      if (hashFile(join(base,exportFile)) !== hash) continue;
      const source = isResident ? meta.resident+'/motion.blend' : (isProp ? '' : 'source/')+name.replace(/\.glb$/,'.blend');
      const pipeline = isResident ? 'build_motion.py' : isProp ? 'props.py' : 'build.py';
      const sourceSha256 = hashFile(join(base,source)), pipelineSha256 = hashFile(join(base,pipeline));
      if (!sourceSha256 || !pipelineSha256) continue;
      return {pack:basename(base), exportFile, source, sourceSha256, pipeline, pipelineSha256,
        generatorInputs:Object.fromEntries(['districts.py','topology.ts','optimize.py','workshops.py','fittings.py','bake-grip.mjs']
          .filter(file => existsSync(join(base,file))).map(file=>[file,hashFile(join(base,file))]))};
    }
  }
  return null;
}

// Decode all embedded images with sharp. Three requests ImageBitmaps, but only size
// metadata is required for CPU geometry and bounds. No renderer or network access.
globalThis.self = globalThis;
const images = new Map();
globalThis.createImageBitmap = async blob => {
  const image = images.get(sha(Buffer.from(await blob.arrayBuffer())));
  assert(image, 'Image does not match an embedded buffer view');
  return { width:image.width,height:image.height,close(){} };
};
async function decode(file) {
  const raw = readFileSync(file);
  assert(raw.toString('ascii',0,4)==='glTF' && raw.readUInt32LE(4)===2 && raw.readUInt32LE(8)===raw.length, 'Invalid GLB header');
  const end = 20 + raw.readUInt32LE(12);
  assert(raw.toString('ascii',16,20)==='JSON' && raw.toString('ascii',end+4,end+8)==='BIN\0' && end+8+raw.readUInt32LE(end)===raw.length, 'Invalid GLB chunks');
  const doc = JSON.parse(raw.toString('utf8',20,end));
  assert(doc.asset.version==='2.0' && doc.scenes.length && doc.meshes.length,'Missing scene or meshes');
  assert(![...doc.buffers,...(doc.images??[])].some(x=>x.uri!==undefined),'External resources are not allowed');
  const bin = raw.subarray(end+8);
  assert(doc.buffers[0].byteLength<=bin.length,'Truncated binary');
  for (const view of doc.bufferViews) {
    const ext = view.extensions?.EXT_meshopt_compression;
    assert((view.byteOffset??0)>=0 && view.byteLength>0 && (view.byteOffset??0)+view.byteLength<=doc.buffers[view.buffer].byteLength,'Invalid buffer view');
    if (ext) assert(ext.buffer===0 && (ext.byteOffset??0)+ext.byteLength<=bin.length && ext.byteStride*ext.count===view.byteLength,'Invalid meshopt range');
  }
  const textures = [];
  for (const [i,im] of (doc.images??[]).entries()) {
    const view = doc.bufferViews[im.bufferView], start = view.byteOffset??0;
    assert.equal(view.buffer,0,'Expected embedded image');
    const bytes = bin.subarray(start,start+view.byteLength), hash=sha(bytes);
    if (!images.has(hash)) {
      const {info} = await sharp(bytes,{limitInputPixels:4096*4096}).raw().toBuffer({resolveWithObject:true});
      const {width,height} = info;
      let gpuBytes = 0;
      for (let w=width,h=height;;w=Math.max(1,w>>1),h=Math.max(1,h>>1)) {
        gpuBytes+=4*w*h;
        if (w===1 && h===1) break;
      }
      images.set(hash,{width,height,gpuBytes});
    }
    textures.push({index:i,name:im.name??String(i),format:im.mimeType,bytes:view.byteLength,sha256:hash,...images.get(hash)});
  }
  const imageForTexture = (doc.textures??[]).map(t=>t.extensions?.EXT_texture_webp?.source??t.source);
  for (const idx of imageForTexture) assert(textures[idx],'Missing image');
  const materials = (doc.materials??[]).map((m,i)=>{
    const maps = {};
    for (const [slot,entry] of Object.entries({...m,...m.pbrMetallicRoughness})) if (slot.endsWith('Texture')) {
      assert(Number.isInteger(entry.index) && imageForTexture[entry.index]!==undefined,'Missing material texture');
      maps[slot]=imageForTexture[entry.index];
    }
    return {index:i,name:m.name??String(i),maps};
  });
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf=await loader.parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),'');
  gltf.scene.updateMatrixWorld(true);
  const buffers=new Set(), jointNames=[], anchors=[];
  let triangles=0, primitives=0;
  gltf.scene.traverse(node=>{
    assert(node.matrixWorld.elements.every(Number.isFinite) && Math.abs(node.matrixWorld.determinant())>1e-20,'Invalid transform: '+node.name);
    const index = gltf.parser.associations.get(node)?.nodes;
    const source = doc.nodes[index];
    if (source?.extras?.semantic || source?.name?.startsWith('socket_')) {
      anchors.push({name:source.name,position:node.getWorldPosition(new Vector3()).toArray().map(round),...source.extras});
    }
    if (!node.isMesh) return;
    const {attributes,index:indices}=node.geometry;
    const count = indices?.count??attributes.position.count;
    assert(count>0 && count%3===0,'Invalid triangle count');
    primitives++;
    triangles+=count/3;
    if (indices) {
      for (const value of indices.array) assert(value<attributes.position.count,'Index exceeds vertex count');
      buffers.add(indices.array);
    }
    for (const attribute of Object.values(attributes)) {
      assert.equal(attribute.count,attributes.position.count,'Mismatched vertex attribute count');
      buffers.add(attribute.array);
      if (attribute.array instanceof Float32Array) assert(attribute.array.every(Number.isFinite),'Invalid attribute');
    }
    if (node.isSkinnedMesh) jointNames.push(node.skeleton.bones.map(b=>b.name));
  });
  assert(primitives>0 && triangles>0,'Empty geometry');
  const bounds=new Box3().setFromObject(gltf.scene,true);
  assert(!bounds.isEmpty() && bounds.getSize(new Vector3()).toArray().every(Number.isFinite),'Invalid bounds');
  const animations=gltf.animations.map(a=>{
    assert(a.name && a.duration>0 && Number.isFinite(a.duration) && a.tracks.length,'Invalid animation');
    for (const t of a.tracks) {
      assert(t.times.every((n,i)=>Number.isFinite(n) && (i===0||n>t.times[i-1])) && t.values.every(Number.isFinite),'Invalid track '+t.name);
    }
    return {name:a.name,seconds:round(a.duration),tracks:a.tracks.length};
  });
  assert.equal(new Set(animations.map(a=>a.name.toLowerCase())).size, animations.length,'Duplicate animation');
  const geometryBytes=[...buffers].reduce((sum,b)=>sum+b.byteLength,0);
  const textureBytes=textures.reduce((sum,t)=>sum+t.gpuBytes,0);
  return {sha256:sha(raw),bytes:raw.length,triangles,primitives,meshCount:doc.meshes.length,
    generator:doc.asset.generator,extensions:doc.extensionsRequired??[],materials,textures,
    restBounds:[bounds.min.toArray().map(round),bounds.max.toArray().map(round)],
    anchors,animations,jointNames,geometryBytes,textureBytes,estimatedGpuBytes:geometryBytes+textureBytes};
}

const aggregateRows=[],modelsByPath = new Map(aggregate.assets.map(a=>[a.path,a]));
assert.equal(modelsByPath.size,aggregate.assets.length,'Duplicate root inventory paths');
const files = readdirSync(assets,{recursive:true}).filter(f=>f.endsWith('.glb')).map(f=>'assets/'+f.split(sep).join('/')).sort();
const observed = new Set(files);
for (const path of new Set([...modelsByPath.keys(),...expected.keys(),...world.assets.map(r=>'assets/world/'+r.id+'.glb')])) {
  if (!observed.has(path)) errors.push('Missing '+path);
}
const overviewSource = readFileSync(join(worker,'src/watch-stage-client.js'),'utf8');
const mapSamplesIdle = /visual\.play\(["']idle["']\)/.test(overviewSource);
for (const path of files) {
  try {
    const name=basename(path), slug=basename(name,'.glb');
    const registration=path.startsWith('assets/world/') ? registry.get(slug) : undefined;
    if (path.startsWith('assets/world/')) assert(registration,'Unregistered world model');
    const meta=expected.get(path)??{category:registration?.classification??'unknown'};
    assert(meta.category!=='unknown','GLB has no registered category');
    const id=path.slice('assets/'.length,-4).replaceAll('/','.');
    const m=await decode(join(pub,path));
    assert(!hashes.has(m.sha256),'Duplicate GLB of '+hashes.get(m.sha256));
    hashes.set(m.sha256,path);
    const clips=m.animations.map(a=>a.name);
    const row={path,sha256:m.sha256,bytes:m.bytes,triangles:m.triangles,meshes:m.meshCount,materials:m.materials.length,
      images:m.textures.length,clips,bones:m.jointNames.map(j=>j.length),extensions:m.extensions,review:'pending'};
    const previous = modelsByPath.get(path);
    if (previous?.sha256===m.sha256) row.review=previous.review;
    if (!isDeepStrictEqual(row,previous)) stale.push('assets/manifest.json: '+path);
    aggregateRows.push(row);
    const defects=[], source=matchSource(meta,name,m.sha256);
    if (packs.length && !source) {
      defects.push('No corresponding editable source paired to matching export');
      if (args['require-sources']) errors.push(path+': no corresponding source');
    }
    const resident = residents.get(meta.resident);
    let role, reference, license;
    if (meta.category==='resident') {
      role=resident.id+' '+meta.resident+' '+meta.tier;
      reference=residentReference(meta.resident)??null;
      license='Meshy derivative. Subscription and reference rights require confirmation before publication.';
      const old=resident.tiers[meta.tier];
      assert(m.jointNames.length===1 && m.jointNames[0].length>0,'No single resident rig');
      const names=new Set(m.anchors.map(a=>a.name));
      for (const key of Object.keys(resident.sockets)) assert(names.has('socket_'+key),'Missing socket '+key);
      for (const clip of new Set([...Object.keys(old.clips),'idle','walk',resident.signature])) assert(clips.includes(clip),'Missing clip '+clip);
      const tier={...old,file:name,triangles:m.triangles,meshPrimitives:m.primitives,bytes:m.bytes,joints:m.jointNames[0].length,
        sha256:m.sha256,clips:Object.fromEntries(m.animations.map(a=>[a.name,+a.seconds.toFixed(3)]))};
      if (!isDeepStrictEqual(tier,old)) stale.push('Resident tier: '+path);
      resident.tiers[meta.tier]=tier;
      if (meta.tier==='overview' && !mapSamplesIdle) defects.push('No explicit overview idle pose initialization detected');
    } else {
      role=meta.category==='prop' ? meta.clip+' on '+meta.socket : slug;
      reference=registration?.reference??'Brass Automatons in the Foundry-2.webp';
      license=registration?.license??'Procedural Blender prop. See LICENSE_POLICY.md for original work.';
    }
    if (registration) {
      if (meta.category==='district') {
        assert.equal(registration.roomId,meta.district,'Wrong district ID');
        assert.equal(registration.classification,meta.tier,'Wrong tier');
        const keys=rooms[meta.district].exits.map(e=>e.direction+'='+e.to_room_id).sort();
        assert.deepEqual(Object.entries(registration.exits).map(([k,v])=>k.split(':')[0]+'='+v).sort(),keys,'Stale public exit metadata');
        if (meta.tier==='room') {
          const exits=m.anchors.filter(a=>a.semantic==='public exit').map(a=>a.direction+'='+a.targetRoomId).sort();
          assert.deepEqual(exits,keys,'GLB exit anchors differ from public topology');
        }
      }
      const anchors=new Set(m.anchors.map(a=>a.name));
      for (const a of registration.anchors) assert(anchors.has(a.name),'Missing anchor '+a.name);
      for (const a of registration.animations) assert(clips.includes(a),'Missing animation '+a);
      const samePosition = (a,b) => a?.length===3 && a.every((v,i)=>Math.abs(v-b[i])<0.001);
      const changed = registration.anchors.length!==m.anchors.length ||
        registration.anchors.some(a=>!m.anchors.some(n=>n.name===a.name && n.semantic===a.semantic &&
          n.targetRoomId===a.targetRoomId && n.direction===a.direction && samePosition(a.position,n.position))) ||
        !samePosition(registration.bounds?.[0],m.restBounds[0]) || !samePosition(registration.bounds?.[1],m.restBounds[1]) ||
        !isDeepStrictEqual(strings(registration.materials),strings(m.materials.map(mat=>mat.name))) ||
        !isDeepStrictEqual(strings(registration.animations),strings(clips));
      if (changed || registration.sha256!==m.sha256 || registration.bytes!==m.bytes ||
          registration.triangles!==m.triangles || registration.drawPrimitives!==m.primitives) {
        stale.push('assets/world/manifest.json: '+path);
        Object.assign(registration,{bytes:m.bytes,sha256:m.sha256,triangles:m.triangles,drawPrimitives:m.primitives,
          bounds:m.restBounds,anchors:m.anchors,animations:clips,materials:m.materials.map(mat=>mat.name),review:'EXPORTED'});
      }
    }
    if (!meta.url) defects.push('No direct loader binding. Library or unused export.');
    const referenceSha256=sourceRoot && reference ? hashFile(join(sourceRoot,meta.category==='resident'?'generated_images':'Production/source',basename(reference))) : null;
    if (args['require-sources'] && !referenceSha256) errors.push('Missing reference for '+path);
    const input = receipt?.records.find(r=>r.resident===meta.resident)?.tasks.find(t=>t.stage==='image_to_3d');
    if (meta.category==='resident' && input && referenceSha256!==input.parameters.sha256) errors.push('Reference hash differs: '+path);
    const group=meta.category==='resident' ? 'residents.'+meta.resident : meta.district??id;
    const evidence=[path, ...(registration?['assets/world/manifest.json']:[]),...(resident?['assets/residents/'+meta.resident+'/manifest.json']:[])];
    if (meta.url) evidence.push('src/watch-asset-contract.js','src/watch-asset-manifest.json');
    models.push({id,group,...meta,role,path,reference,referenceSha256,source,license,usage:meta.url?'contract-bound':'library',
      stage:meta.url?'integrated':'generated',visualAcceptance:'pending',defects,evidence,...m});
  } catch (e) { errors.push(path+': '+e.message); }
}
for (const [resident,details] of residents) {
  const tiers=models.filter(m=>m.category==='resident' && m.resident===resident);
  if (tiers.length!==3) errors.push('Missing level of detail: '+resident);
  for (const m of tiers.slice(1)) {
    if (!isDeepStrictEqual(m.jointNames,tiers[0].jointNames)) errors.push('Joint mismatch: '+resident);
    if (!isDeepStrictEqual(m.animations,tiers[0].animations)) errors.push('Clip mismatch: '+resident);
  }
  if (!(details.tiers.overview.triangles<details.tiers.room.triangles && details.tiers.room.triangles<details.tiers.inspection.triangles)) errors.push('Nonascending LOD: '+resident);
  if (sourceRoot && hashFile(join(sourceRoot,details.source))!==details.sourceSha256) errors.push('Rig input missing or changed: '+resident);
}
const totals=rows=>({files:rows.length,...Object.fromEntries(['bytes','triangles','primitives','geometryBytes','textureBytes','estimatedGpuBytes'].map(k=>[k,rows.reduce((s,r)=>s+r[k],0)]))});
const topologySha256=hashFile(graph);
if (world.topologySha256!==topologySha256) stale.push('World topology digest differs');
const summary={all:totals(models),bound:totals(models.filter(m=>m.url)),library:totals(models.filter(m=>!m.url)),
  sourceMatched:models.filter(m=>m.source).length,exitAnchors:models.flatMap(m=>m.anchors).filter(a=>a.semantic==='public exit').length,
  materialSlots:models.reduce((s,m)=>s+m.materials.length,0),clipInstances:models.reduce((s,m)=>s+m.animations.length,0),
  staleRecords:stale.length,errors:errors.length};
const parts=new Map();
for (const model of models) {
  const siblings=models.filter(other=>other.group===model.group);
  model.tiers=siblings.map(m=>m.tier).filter(Boolean).sort();
  model.lod = model.category==='resident' ? 'resident-detail-tiers' : model.category==='district' ? 'separate-exterior-and-interior' : 'single';
  for (const clip of model.animations) {
    const known = model.category==='resident' ? (model.tier==='overview' ?
      (mapSamplesIdle ? ['idle'] : []) : ['idle','walk','observe','point',residents.get(model.resident).signature]) :
      (model.district==='room.foundry-corridor' && model.tier==='room' ? ['operate dynamo'] : []);
    clip.usage=known.includes(clip.name.toLowerCase()) ? 'runtime-candidate' : 'embedded-only';
  }
  for (const [kind,items] of [['material',model.materials],['clip',model.animations]]) {
    for (const [i,item] of items.entries()) {
      item.id=model.id+'#'+kind+'.'+encodeURIComponent(item.name);
      if (parts.has(item.id)) item.id+='.'+i;
      parts.set(item.id,model.id);
    }
  }
}
const audit={schemaVersion:1,units:'metres, +Y up',topologySha256,bindings,
  assetSetSha256:sha(JSON.stringify(models.map(m=>[m.path,m.sha256]))),
  byCategory:Object.fromEntries(strings(new Set(models.map(m=>[m.category,m.tier].filter(Boolean).join('.'))))
    .map(key=>[key,totals(models.filter(m=>[m.category,m.tier].filter(Boolean).join('.')===key))])),
  estimates:'Per-file decoded geometry arrays plus RGBA8 with complete mip chains per embedded image. Excludes runtime duplication, driver overhead, shader and render targets. Totals cover all tiers rather than a concurrent frame.',
  bounds:'Transformed mesh vertices at GLB rest pose, before runtime scale, camera, placement or animation.',
  evidence:'Loader and contract audit only. Independent runtime acceptance remains separate. Material and animation entries inherit owning file metadata.',
  credits:receipt?{ceiling:receipt.ceiling,submitted:receipt.submitted_cost,scope:'Historical receipt. Excludes prior Rivet generation. No live balance inference.',receiptSha256:hashFile(receipts),provenanceSha256:hashFile(production)}:null,
  summary,errors,stale,models};
save('watch-production-manifest.json',audit);
save('audit-summary.json',{summary,errors,stale});
if (args.stage && !errors.length) {
  save('assets/manifest.json',{...aggregate,assets:aggregateRows});
  save('assets/world/manifest.json',{...world,topologySha256});
  for (const [id,meta] of residents) save('assets/residents/'+id+'/manifest.json',meta);
}
console.log(JSON.stringify({summary,errors,stale},null,2));
if (errors.length || (stale.length && !args.stage)) process.exitCode=1;
