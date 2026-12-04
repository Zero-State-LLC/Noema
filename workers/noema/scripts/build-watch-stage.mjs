/**
 * WATCH Chamber stage split build pipeline (Noema-Specs specify/watch-single-3d-stage.md D5 + M4).
 * Builds four budgeted ES module chunks so Three.js is downloaded ONCE and shared
 * between the World Overview (watch-stage.js) and Full-Screen Place View (watch-room-stage.js),
 * while progressive non-3D Observatory views live in a zero-Three.js lazy chunk:
 *   1. public/assets/three-vendor.js       (<= 150 KiB gzip)
 *   2. public/assets/watch-stage.js        (<= 40 KiB gzip)
 *   3. public/assets/watch-room-stage.js   (<= 120 KiB gzip)
 *   4. public/assets/watch-observatory.js  (<= 24 KiB gzip, zero Three.js)
 * Three.js is the existing MIT devDependency; its license ships as public/assets/THREE-LICENSE.txt.
 */
import * as esbuild from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Exact tree-shaken Three.js exports shared by watch-stage-client.js & watch-room-stage-client.js.
const VENDOR_ENTRY = `
export {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Raycaster,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
export { OrbitControls } from "three/addons/controls/OrbitControls.js";
export { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
`;

// 1. Build shared Three.js vendor chunk (minified, tree-shaken, GLSL comment-stripped).
await esbuild.build({
  absWorkingDir: root,
  stdin: {
    contents: VENDOR_ENTRY,
    resolveDir: root,
    sourcefile: "three-vendor-entry.js",
    loader: "js",
  },
  outfile: "public/assets/three-vendor.js",
  bundle: true,
  format: "esm",
  minify: true,
  platform: "browser",
  target: "es2022",
  treeShaking: true,
  plugins: [{
    name: "three-single-source",
    setup(build) {
      // OrbitControls and CSS2DRenderer import "three"; resolve it to the same
      // source entry so the vendor chunk carries one copy of each class.
      build.onResolve({ filter: /^three$/ }, () => ({
        path: join(root, "node_modules/three/src/Three.js"),
      }));
      build.onLoad({ filter: /[\\/]three[\\/]src[\\/]renderers[\\/]shaders[\\/].*\.glsl\.js$/ }, async ({ path }) => {
        const src = await readFile(path, "utf8");
        // Strip comments, indentation, and blank lines inside GLSL template strings
        // while preserving newlines so preprocessor directives (#define, #include, #if) stay valid.
        const contents = src.replace(/`([\s\S]*?)`/g, (_, glsl) => {
          const compact = glsl
            .replace(/\/\*[\s\S]*?\*\//g, " ")
            .replace(/\/\/[^\n]*/g, "")
            .replace(/^[ \t]+|[ \t]+$/gm, "")
            .replace(/[ \t]{2,}/g, " ")
            .replace(/\n{2,}/g, "\n");
          return "`" + compact + "`";
        });
        return { contents, loader: "js" };
      });
    },
  }],
  banner: {
    js: "/*! NOEMA WATCH shared Three.js vendor chunk (MIT, Copyright 2010-2026 three.js authors); see /assets/THREE-LICENSE.txt */",
  },
  logLevel: "info",
  legalComments: "none",
});

const vendorBuf = await readFile(join(root, "public/assets/three-vendor.js"));
const vendorVersion = createHash("sha256").update(vendorBuf).digest("hex").slice(0, 12);
const vendorExternalPath = `./three-vendor.js?v=${vendorVersion}`;

function externalThreeVendorPlugin() {
  return {
    name: "external-three-vendor",
    setup(build) {
      build.onResolve(
        { filter: /^(?:three|three\/addons\/controls\/OrbitControls\.js|three\/addons\/renderers\/CSS2DRenderer\.js)$/ },
        () => ({ path: vendorExternalPath, external: true }),
      );
    },
  };
}

// Load parsing, decoding and skeletal animation only when an authored asset
// is requested. The lazy entry uses the same pinned Three.js revision and
// excludes renderer modules.
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/watch-gltf-client.js"],
  outfile: "public/assets/watch-gltf.js",
  bundle: true,
  format: "esm",
  minify: true,
  platform: "browser",
  target: "es2022",
  plugins: [{
    name: "lazy-three-core",
    setup(build) {
      build.onResolve({ filter: /^three$/ }, () => ({ path: "three-core-exports", namespace: "watch-gltf" }));
      build.onLoad({ filter: /.*/, namespace: "watch-gltf" }, async () => {
        const resolveDir = join(root, "node_modules/three/src");
        const core = await readFile(join(resolveDir, "Three.Core.js"), "utf8");
        return { resolveDir, contents: core.split("\n").filter(line => line.startsWith("export ")).join("\n") };
      });
    },
  }],
  legalComments: "none",
  banner: {
    js: "/*! NOEMA WATCH lazy glTF runtime (Three.js and meshoptimizer, MIT); see /assets/THREE-LICENSE.txt and /assets/MESHOPTIMIZER-LICENSE.txt */",
  },
});
const gltfBuf = await readFile(join(root, "public/assets/watch-gltf.js"));
const gltfVersion = createHash("sha256").update(gltfBuf).digest("hex").slice(0, 12);
const gltfUrl = `/assets/watch-gltf.js?v=${gltfVersion}`;

// 2. Build World Overview stage chunk referencing the shared vendor chunk.
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/watch-stage-client.js"],
  outfile: "public/assets/watch-stage.js",
  bundle: true,
  format: "esm",
  minify: true,
  platform: "browser",
  target: "es2022",
  treeShaking: true,
  plugins: [externalThreeVendorPlugin()],
  external: ["/assets/watch-gltf.js*"],
  define: { WATCH_GLTF_URL: JSON.stringify(gltfUrl) },
  banner: {
    js: "/*! NOEMA WATCH Chamber stage. Bundles three.js (MIT, Copyright 2010-2026 three.js authors); see /assets/THREE-LICENSE.txt */",
  },
  logLevel: "info",
  legalComments: "none",
});

// 3. Build Full-Screen Place View cutaway room diorama chunk referencing the shared vendor chunk.
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/watch-room-stage-client.js"],
  outfile: "public/assets/watch-room-stage.js",
  bundle: true,
  format: "esm",
  minify: true,
  platform: "browser",
  target: "es2022",
  treeShaking: true,
  plugins: [externalThreeVendorPlugin()],
  external: ["/assets/watch-gltf.js*"],
  define: { WATCH_GLTF_URL: JSON.stringify(gltfUrl) },
  banner: {
    js: "/*! NOEMA WATCH Room stage. Uses three-vendor.js (MIT, Copyright 2010-2026 three.js authors); see /assets/THREE-LICENSE.txt */",
  },
  logLevel: "info",
  legalComments: "none",
});

// 4. Build zero-Three.js Civilization Observatory chunk (2D SVG topology, Institutions graph, History timeline).
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/watch-observatory-client.js"],
  outfile: "public/assets/watch-observatory.js",
  bundle: true,
  format: "esm",
  minify: true,
  platform: "browser",
  target: "es2022",
  treeShaking: true,
  plugins: [{
    name: "forbid-three-in-observatory",
    setup(build) {
      build.onResolve({ filter: /^three(?:\/|$)/ }, ({ path }) => {
        throw new Error(`watch-observatory.js must stay zero-Three.js; forbidden import: ${path}`);
      });
    },
  }],
  banner: {
    js: "/*! NOEMA WATCH Civilization Observatory (zero-Three.js lazy chunk) */",
  },
  logLevel: "info",
  legalComments: "none",
});

const stageBuf = await readFile(join(root, "public/assets/watch-stage.js"));
const stageVersion = createHash("sha256").update(stageBuf).digest("hex").slice(0, 12);

const roomBuf = await readFile(join(root, "public/assets/watch-room-stage.js"));
const roomVersion = createHash("sha256").update(roomBuf).digest("hex").slice(0, 12);

const obsBuf = await readFile(join(root, "public/assets/watch-observatory.js"));
const obsVersion = createHash("sha256").update(obsBuf).digest("hex").slice(0, 12);

// 5. Write deterministic content-hash version manifest.
await writeFile(
  join(root, "src/watch-stage-version.ts"),
  `/** Generated by scripts/build-watch-stage.mjs: sha256 content hashes of public/assets/*.js. Do not edit. */\n`
    + `export const VENDOR_VERSION = "${vendorVersion}";\n`
    + `export const STAGE_VERSION = "${stageVersion}";\n`
    + `export const ROOM_STAGE_VERSION = "${roomVersion}";\n`
    + `export const OBSERVATORY_VERSION = "${obsVersion}";\n`,
);

const gltfGz = gzipSync(gltfBuf, { level: 9 }).length;
const vendorGz = gzipSync(vendorBuf, { level: 9 }).length;
const stageGz = gzipSync(stageBuf, { level: 9 }).length;
const roomGz = gzipSync(roomBuf, { level: 9 }).length;
const obsGz = gzipSync(obsBuf, { level: 9 }).length;

console.log(`three-vendor.js      v=${vendorVersion} raw=${vendorBuf.length} gzip9=${vendorGz} (budget <= 153600)`);
console.log(`watch-gltf.js        v=${gltfVersion} raw=${gltfBuf.length} gzip9=${gltfGz} (lazy budget <= 98304)`);
console.log(`watch-stage.js       v=${stageVersion} raw=${stageBuf.length} gzip9=${stageGz} (budget <= 40960)`);
console.log(`watch-room-stage.js  v=${roomVersion} raw=${roomBuf.length} gzip9=${roomGz} (budget <= 122880)`);
console.log(`watch-observatory.js v=${obsVersion} raw=${obsBuf.length} gzip9=${obsGz} (budget <= 24576)`);

if (vendorGz > 153600) throw new Error(`three-vendor.js gzip budget exceeded: ${vendorGz} > 153600`);
if (gltfGz > 98304) throw new Error(`watch-gltf.js gzip budget exceeded: ${gltfGz} > 98304`);
if (stageGz > 40960) throw new Error(`watch-stage.js gzip budget exceeded: ${stageGz} > 40960`);
if (roomGz > 122880) throw new Error(`watch-room-stage.js gzip budget exceeded: ${roomGz} > 122880`);
if (obsGz > 24576) throw new Error(`watch-observatory.js gzip budget exceeded: ${obsGz} > 24576`);
