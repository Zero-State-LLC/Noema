import { unnamedPlayers } from "./watch-follow.ts";
import { hallView } from "./watch-hall-view.js";
import { hallCrest } from "./watch-hall-crests.js";
import { freightPorch } from "./watch-freight.js";
import { workstationLight } from "./watch-workstation-light.js";
import { idleGlance } from "./watch-idle-glance.js";
import { workshopArcade } from "./watch-workshop-arcade.js";
import { roomResolution } from "./watch-room-resolution.js";
import { dressFrontierRoad } from "./watch-frontier-road.js";
import { hoodBounce } from "./watch-hood-bounce.js";
import { canyonRidge, dispatchApron, rimHeight, serviceGalleries } from "./watch-room-foundations.js";
import { plantRepairBoot, repairContact, repairLens, repairView, reach } from "./watch-repair-contact.js";
import { clipForEvent, currentResidents, districtAsset, propForClip, residentAsset, roomEventCursor } from "./watch-asset-contract.js";
import { assetSlots } from "./watch-asset-slots.js";
import { coveredByControls, crossesLabel, crossesStem, residentStem } from "./watch-room-leaders.js";
import { craneTruss, gateApproach, markerHeight } from "./watch-edge-architecture.js";
import { storageTransfer } from "./watch-storage-transfer.js";
import { movePulse, replayClock } from "./watch-room-replay.js";
import { idleFollowOffset, arrivalPose, authoredStation, boardingSpot, gateWaypoint, gateHeight, blocksFollowView, roomPositions } from "./watch-room-blocking.js";
/**
 * WATCH Full-Screen Cutaway 3D Room Diorama Renderer (Noema-Specs specify/watch-single-3d-stage.md D7).
 * Lazy-loaded as /assets/watch-room-stage.js (sharing /assets/three-vendor.js) ONLY when a spectator
 * enters a Place view. Renders all 10 Perihelion Reach cutaway room sets in Nocturnal Obsidian-Basalt,
 * bespoke architecture, clickable cardinal exit portals, physical entity workstations, architectural
 * wall trace plaques, hero-table.jpg-inspired automaton rigs, verb VFX, resident speech bubbles,
 * and smooth close-up Agent-Follow camera.
 */
import { automatonFrame, ironwork, overviewRoleKind } from "./watch-stage-ironwork";
import {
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
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PCFShadowMap,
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
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import {
  applyRimGlow,
  buildNocturnalEnvMap,
  makeCanvas,
  makeCutawayWallPbr,
  makeDistrictFloorPbr,
  mulberry32,
} from "./watch-stage-craft";

const ROOM_W = 16.0;
const ROOM_D = 14.0;
const HALF_W = ROOM_W * 0.5;
const HALF_D = ROOM_D * 0.5;
const WALL_H = 4.6;
const WALL_T = 0.42;

const AGENT_COLORS = [0x3ddcff, 0xffb020, 0x52e5a8, 0xb68cff, 0xff6b8b, 0x70b8ff];

function hashHandle(handle) {
  let h = 0;
  const s = String(handle || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function agentAccent(handle) {
  if (!handle) return 0xc9ac82;
  return AGENT_COLORS[hashHandle(handle) % AGENT_COLORS.length];
}

function hexCss(n) {
  return "#" + (n >>> 0).toString(16).padStart(6, "0");
}

function normKey(s) {
  return String(s || "").trim().toLowerCase();
}

// Bake the cornice spill into wall UVs. Both walls share one map and need
// no extra lights or transparent planes. The cove sits 0.34 m below the cap.
function makeCoveSpill() {
  const c = makeCanvas(1, 128);
  if (!c) return null;
  const { canvas, ctx2d: ctx } = c;
  const source = 0.34 / WALL_H;
  const wash = ctx.createLinearGradient(0, 0, 0, canvas.height);
  wash.addColorStop(0, "#17100a");
  wash.addColorStop(source, "#ae8455");
  wash.addColorStop(source + 0.07, "#705137");
  wash.addColorStop(0.4, "#33251b");
  wash.addColorStop(0.85, "#000000");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Velvety multi-stop radial glow halo texture for ground rings, lanterns, and beams. */
function makeHaloTexture() {
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const { canvas, ctx2d } = c;
  const g = ctx2d.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.18, "rgba(255,255,255,0.85)");
  g.addColorStop(0.4, "rgba(255,255,255,0.38)");
  g.addColorStop(0.7, "rgba(255,255,255,0.10)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx2d.fillStyle = g;
  ctx2d.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

/** Nocturnal midnight-slate backdrop sky cylinder with crisp pinprick stars. */
// A brass inlay below the walkable surface. It carries no activity data.
function makeInlay(survey = false) {
  const c = makeCanvas(512,512);
  if (!c) return null;
  const {canvas,ctx2d: pen} = c;
  pen.translate(256,256);
  pen.fillStyle = "#142e34";
  pen.beginPath(); pen.arc(0,0,245,0,Math.PI*2); pen.fill();
  pen.strokeStyle = "#d8aa68";
  for (const radius of [243,232,197,188,68,56]) {
    pen.lineWidth = radius === 232 ? 7 : 3;
    pen.beginPath(); pen.arc(0,0,radius,0,Math.PI*2); pen.stroke();
  }
  for (let i=0; i<64; i++) {
    pen.rotate(Math.PI/32);
    pen.fillStyle = i%4 ? "#aa824e" : "#f5d292";
    pen.fillRect(-2,202,4,i%4 ? 10 : 23);
    if (survey) {
      if (i % 8) continue;
      const tip = i % 16 ? 110 : 182;
      for (const side of [-1, 1]) {
        pen.fillStyle = side < 0 ? "#bd793b" : "#ffe2a0";
        pen.beginPath(); pen.moveTo(0, 26); pen.lineTo(side * 24, 66);
        pen.lineTo(0, tip); pen.closePath(); pen.fill();
      }
      continue;
    }
    if (i%4) continue;
    pen.beginPath(); pen.moveTo(-19,69); pen.lineTo(0,i%8 ? 123 : 179);
    pen.lineTo(19,69); pen.closePath(); pen.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function makeSkyTexture() {
  const c = makeCanvas(2048, 512);
  if (!c) return null;
  const { canvas, ctx2d: pen } = c;
  const wash = pen.createLinearGradient(0, 0, 0, 512);
  for (const [y, tint] of [[0,"#070f22"],[0.38,"#203857"],[0.54,"#945c49"],[0.74,"#172539"],[1,"#111a28"]]) {
    wash.addColorStop(y, tint);
  }
  pen.fillStyle = wash;
  pen.fillRect(0, 0, 2048, 512);
  const rand = mulberry32(7331);
  for (let i = 0; i < 920; i++) {
    pen.fillStyle = "rgba(236,230,213," + (0.18 + rand() * 0.62) + ")";
    pen.fillRect(rand()*2048, rand()*225, 1.15, 1.15);
  }
  // Wrap continuous, layered mesa profiles around the room. Keep distant
  // details in this one texture so the horizon adds no geometry or draws.
  for (let tier = 0; tier < 4; tier++) {
    const base = 259 + tier * 31;
    const rim = new Float32Array(2049);
    let x = 0;
    while (x < 2048) {
      const span = Math.min(2048 - x, 42 + Math.floor(rand() * 112));
      const height = 12 + rand() * 42;
      const pitch = 0.12 + rand() * 0.24;
      const shelf = 0.56 + rand() * 0.29;
      for (let i = 0; i < span; i++) {
        const t = i / span;
        const grade = Math.min(1, t / pitch, (1 - t) / (1 - shelf));
        const strata = Math.floor(grade * 5) * 0.16 + grade * 0.2;
        rim[x+i] = base - height * strata - (i ? rand() * 1.8 : 0);
      }
      x += span;
    }
    rim[2048] = rim[0];
    pen.save();
    pen.beginPath();
    for (let i = 0; i <= 2048; i++) pen.lineTo(i, rim[i]);
    pen.lineTo(2048,512); pen.lineTo(0,512); pen.closePath(); pen.clip();
    const haze = pen.createLinearGradient(0, base - 42, 0, base + 21);
    haze.addColorStop(0, ["#58485a","#41394d","#313249","#232a3f"][tier]);
    haze.addColorStop(1, ["#424762","#353b56","#282f47","#182338"][tier]);
    pen.fillStyle = haze;
    pen.fillRect(0, base - 60, 2048, 320);
    // Vertical fissures terminate at the ledges. A narrow warm edge on
    // the sunward side keeps the relief legible through the blue haze.
    for (let i = 0; i < 2048;) {
      const w = 1 + Math.floor(rand() * 8);
      const y = rim[i], length = 5 + rand() * 40;
      pen.fillStyle = "rgba(7,13,32," + (0.06 + rand() * 0.21) + ")";
      pen.fillRect(i,y,w,length);
      pen.fillStyle = "rgba(239,150,103," + (0.035 + rand() * 0.095) + ")";
      pen.fillRect(i,y,0.9,length * 0.63);
      pen.fillRect(i,y,w,1.1);
      i += w;
    }
    for (let i = 0; i < 540; i++) {
      const left = Math.floor(rand() * 2048);
      pen.fillStyle = i%3 ? "rgba(9,19,38,.17)" : "rgba(255,186,132,.13)";
      pen.fillRect(left,rim[left] + rand()*30,2+rand()*12,0.65);
    }
    pen.restore();
    // Small settlements follow broad, level rims. No moving silhouettes,
    // route markers or simulated events are painted into the landscape.
    for (let i = 13; i < 2030; i += 17) {
      if (Math.abs(rim[i+6] - rim[i-6]) > 3 || rand() > 0.48) continue;
      const y = Math.ceil(rim[i]);
      pen.fillStyle = "#192338";
      pen.fillRect(i-6,y-3,13,5);
      if (rand() < 0.38) {
        pen.fillRect(i-2,y-10,4,10);
        pen.fillRect(i-3,y-9,6,1);
        pen.fillRect(i,y-14,0.7,5);
        pen.fillStyle = "#e9a165";
        pen.fillRect(i-1,y-8,2,2);
      }
      for (let j = -5; j < 6; j+=2) {
        pen.fillStyle = "rgba(255,193,113," + (0.26+rand()*0.68) + ")";
        pen.fillRect(i+j,y-2,1,1.35);
      }
    }
  }
  // Low terraces in the basin come into view below the cutaway horizon.
  for (const [row, base] of [356,397,449].entries()) {
    const haze = pen.createLinearGradient(0,base-44,0,base+18);
    haze.addColorStop(0,"rgba(171,104,79,0)");
    haze.addColorStop(1,"rgba(171,104,79,0.27)");
    pen.fillStyle = haze;
    pen.fillRect(0,base-44,2048,62);
    for (let x=0; x<2048;) {
      const w=8+Math.floor(rand()*36), top=base-Math.floor(rand()*23);
      pen.fillStyle=["#212d42","#182339","#111b2b"][row];
      pen.fillRect(x,top,w+1,512-top);
      pen.fillRect(x+2,top-3,w-4,4);
      if (rand()<0.43) {
        pen.fillRect(x+3,top-11,3,10);
        pen.fillStyle="rgba(255,181,99,0.62)";
        pen.fillRect(x+4,top-12,1,1);
        for(let k=3;k<w-1;k+=4) if(rand()<0.7) pen.fillRect(x+k,top+2,1.5,2);
      }
      x+=w;
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Soft volumetric light-shaft texture tapered smoothly to 0 alpha at both ends (zero hard cylinder rim). */
function makeShaftTexture() {
  const c = makeCanvas(64, 128);
  if (!c) return null;
  const { canvas, ctx2d } = c;
  const g = ctx2d.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.16, "rgba(255,255,255,0.28)");
  g.addColorStop(0.45, "rgba(255,255,255,0.52)");
  g.addColorStop(0.78, "rgba(255,255,255,0.22)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx2d.fillStyle = g;
  ctx2d.fillRect(0, 0, 64, 128);
  return new CanvasTexture(canvas);
}

/** Room palette, district PBR materiality & atmosphere profile per Perihelion Reach district. */
function roomTheme(roomId) {
  const s = normKey(roomId);
  if (s.includes("generator")) return { kind: "generator", matKind: "hexgrate", accent: 0xffa832, sec: 0x3ddcff, hearthHex: 0xff9a28, hearthInt: 4.1, floorTint: 0x2e3f52, wallTint: 0x253445 };
  if (s.includes("relay")) return { kind: "relay", matKind: "hexgrate", accent: 0x3ddcff, sec: 0xffb020, hearthHex: 0x48d8ff, hearthInt: 3.2, floorTint: 0x283a4d, wallTint: 0x223143 };
  if (s.includes("archive")) return { kind: "archive", matKind: "flagstone", accent: 0x4ad8f8, sec: 0x9b6dff, hearthHex: 0x56cef4, hearthInt: 3.3, floorTint: 0x263547, wallTint: 0x1f2d3e };
  if (s.includes("civic")) return { kind: "civic", matKind: "flagstone", accent: 0xffb84d, sec: 0x3ddcff, hearthHex: 0xffb858, hearthInt: 3.8, floorTint: 0x303f52, wallTint: 0x273648 };
  if (s.includes("transit")) return { kind: "transit", matKind: "apron", accent: 0x3ddcff, sec: 0x52e5a8, hearthHex: 0x4ed6f6, hearthInt: 3.1, floorTint: 0x2a3b4e, wallTint: 0x233344 };
  if (s.includes("foundry")) return { kind: "foundry", matKind: "diamond", accent: 0xff8c24, sec: 0xffcc66, hearthHex: 0xff8224, hearthInt: 4.3, floorTint: 0x2f3946, wallTint: 0x25303e };
  if (s.includes("storage")) return { kind: "storage", matKind: "apron", accent: 0xd4a65a, sec: 0x3ddcff, hearthHex: 0xe8b25e, hearthInt: 3.3, floorTint: 0x2d3c4d, wallTint: 0x243344 };
  if (s.includes("vault")) return { kind: "vault", matKind: "diamond", accent: 0x3ddcff, sec: 0xff9e30, hearthHex: 0x52c8ea, hearthInt: 3.1, floorTint: 0x263546, wallTint: 0x202d3c };
  if (s.includes("outer")) return { kind: "outer", matKind: "basalt", accent: 0x9b6dff, sec: 0xffb020, hearthHex: 0xffae48, hearthInt: 3.4, floorTint: 0x293748, wallTint: 0x223040 };
  return { kind: "frontier", matKind: "basalt", accent: 0x3ddcff, sec: 0x9b6dff, hearthHex: 0xffb450, hearthInt: 3.4, floorTint: 0x2a394b, wallTint: 0x233242 };
}

// Static architectural cut profiles, never occupancy, capacity or activity. The
// repeated perimeter section identifies a district even in a close side view.
const CORNICE = {
  generator: [1.3, 1.3, 0.36, 1.3, 1.3, 0.36, 1.3, 1.3], // paired cooling fins
  relay: [0.28, 0.62, 1.1, 1.86, 1.1, 0.62, 0.28], // aerial comb
  archive: [0.72, 1.12, 1.12, 0.72, 0.72, 1.12, 1.12, 0.72], // codex banks
  civic: [0.32, 0.58, 0.82, 1, 1.1, 1, 0.82, 0.58, 0.32], // pediment
  transit: [0.92, 0.26, 0.26, 0.26, 0.92], // rail supports
  foundry: [1.72, 1.72, 0.38, 0.38, 1.22, 1.22], // staggered flues
  storage: [0.9, 0.9, 0.9, 0.38, 0.9, 0.9, 0.9], // paired bays
  vault: [0.5, 0.5, 0.62, 0.62, 0.5, 0.5], // armored parapet
  outer: [0.35, 0.66, 0.98, 1.3, 1.62], // sawtooth works
  frontier: [1.6, 0.92, 0.44, 0.44, 0.92, 1.6], // gate posts
};

export function districtCornice(kind, unitBox, steel, trim) {
  const profile = CORNICE[kind];
  const count = 4 * profile.length;
  const ribs = new InstancedMesh(unitBox, steel, count);
  const crowns = new InstancedMesh(unitBox, trim, count);
  const pose = new Object3D();
  let index = 0;
  for (const west of [false, true]) {
    for (const side of [-1, 1]) {
      const step = (west ? 2.48 : 2.94) / profile.length;
      for (const [i, height] of profile.entries()) {
        const along = side * ((west ? 4.3 : 5.1) + (i - (profile.length - 1) / 2) * step);
        pose.position.set(west ? -HALF_W - WALL_T / 2 : along, WALL_H + height / 2,
          west ? along : -HALF_D - WALL_T / 2);
        pose.rotation.y = west ? Math.PI / 2 : 0;
        pose.scale.set(step * 0.76, height, 0.46);
        pose.updateMatrix();
        ribs.setMatrixAt(index, pose.matrix);
        pose.position.y = WALL_H + height;
        pose.scale.set(step * 0.9, 0.065, 0.54);
        pose.updateMatrix();
        crowns.setMatrixAt(index++, pose.matrix);
      }
    }
  }
  ribs.raycast = crowns.raycast = () => {};
  return [ribs, crowns];
}

// Structural parts only. The projecting knees, wall bays and girder ends are
// outside the central portal spans. They do not participate in picking or status.
export function districtFrame(kind, box) {
  const parts = [];
  const profile = CORNICE[kind];
  const rand = mulberry32(hashHandle(kind) ^ 0x94821);
  const steel = 0x536477, iron = 0x293745, bronze = 0xbd8451;
  for (const west of [false, true]) {
    const extent = west ? HALF_D : HALF_W;
    const put = (u, y, offset, w, h, d, tint, lean = 0) =>
      parts.push([west ? -HALF_W + offset : u, y, west ? u : -HALF_D + offset,
        w, h, d, tint, west ? -Math.PI / 2 : 0, lean]);
    for (const sign of [-1, 1]) {
      for (const fraction of [0.4, 0.84]) {
        const at = sign * extent * fraction;
        // Stepped iron haunches and their bolted brass shoes.
        for (let i = 0; i < 5; i++) {
          put(at, 3.27 + i * 0.25, 0.23 + i * 0.105, 0.32, 0.25, 0.46 + i * 0.21,
            i === 3 ? bronze : steel);
        }
        put(at, 4.57, 0.89, 0.45, 0.14, 1.84, iron);
        put(at, 4.45, 1.63, 0.31, 0.16, 0.17, bronze);
        put(at, 0.54, 0.23, 0.57, 1.08, 0.49, iron);
        put(at, 1.08, 0.23, 0.61, 0.095, 0.52, steel);
      }
      // Recessed screens inherit the district's roof rhythm. Keep the
      // profiles below the cove and clear of the pressure vent band.
      const mid = sign * extent * 0.62;
      const width = extent * 0.35;
      for (let i = 0; i < profile.length; i++) {
        const t = (i + 0.5) / profile.length - 0.5;
        const h = 0.42 + profile[i] * 0.58;
        put(mid + t * width, 3.78 - h / 2, 0.08, width / profile.length * 0.62, h, 0.14,
          i % 3 === 1 ? steel : iron);
      }
      for (const s of [-1, 1]) {
        put(mid + s * width * 0.25, 3.28, 0.19, Math.hypot(width / 2, 1.11),
          0.085, 0.11, bronze, s * Math.atan2(1.11, width / 2));
      }
      put(mid, 3.9, 0.31, width + 0.52, 0.115, 0.62, steel);
    }
    // Sectioned sill plating along the cut edges. A few oxidized fasteners
    // catch the warm key. Varying the tint by seed keeps it stable on reload.
    for (let i = 0; i < 16; i++) {
      const u = (i - 7.5) * extent / 8;
      const face = (west ? ROOM_W : ROOM_D) + 0.5;
      put(u, -0.56, face, extent / 8 - 0.04, 0.42, 0.12, rand() < 0.4 ? steel : iron);
      put(u, -0.56, face + 0.08, extent / 8 - 0.19, 0.20, 0.07, iron);
      put(u - 0.25, -0.56, face + 0.14, 0.088, 0.11, 0.08, rand() < 0.8 ? bronze : steel);
    }
  }
  const batch = new InstancedMesh(box, new MeshStandardMaterial({
    color: 0xffffff, roughness: 0.58, metalness: 0.39,
  }), parts.length);
  const pose = new Object3D();
  parts.forEach(([x, y, z, w, h, d, tint, yaw, lean], i) => {
    pose.position.set(x, y, z);
    pose.rotation.set(0, yaw, lean);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    batch.setMatrixAt(i, pose.matrix);
    batch.setColorAt(i, new Color(tint).multiplyScalar(0.72 + 0.48 * rand()));
  });
  batch.raycast = () => {};
  batch.receiveShadow = batch.castShadow = true;
  return batch;
}

// An untiled, transparent layer breaks up repetition in the shared deck PBR.
// Paint stationary contact shade under the walls and the central plinth only.
function makeDeckWear(hasPlinth) {
  const c = makeCanvas(512, 448);
  if (!c) return null;
  const { canvas, ctx2d: ctx } = c;
  const rand = mulberry32(0xcb12);
  for (const [u, v] of [[0, 68], [68, 0]]) {
    const shade = ctx.createLinearGradient(0, 0, u, v);
    shade.addColorStop(0, "rgba(3,5,8,.92)");
    shade.addColorStop(0.32, "rgba(3,5,8,.44)");
    shade.addColorStop(1, "rgba(3,5,8,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 512, 448);
  }
  if (hasPlinth) {
    const recess = ctx.createRadialGradient(246, 173, 33, 246, 173, 114);
    recess.addColorStop(0, "rgba(4,5,8,.91)");
    recess.addColorStop(1, "rgba(4,5,8,0)");
    ctx.fillStyle = recess;
    ctx.fillRect(0, 0, 512, 448);
    for (let i = 0; i < 220; i++) {
      const a = rand() * Math.PI * 2;
      const r = 68 + rand() * 8;
      ctx.strokeStyle = i % 5 === 0 ? "rgba(255,209,134,.36)" : "rgba(155,114,63,.36)";
      ctx.lineWidth = 0.6 + rand() * 2;
      ctx.beginPath();
      ctx.arc(246, 173, r, a, a + rand() * 0.23);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 512, y = rand() * 448;
    ctx.fillStyle = i % 4 ? "rgba(8,9,13,.23)" : "rgba(223,183,126,.23)";
    ctx.fillRect(x, y, rand() ** 3 * 16 + 1, rand() * 1.6);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

// Sheared, eroded column profile. Split triangles keep the faces sharp.
// Each instance shares this small mesh. Its base is buried beneath the shelf.
export function basaltOutcrop() {
  const vertices = [];
  const colors = [];
  const bands = [[-0.72, 0.66], [0.08, 0.51], [0.18, 0.38], [0.22, 0.42], [0.42, 0.34], [0.53, 0.18]];
  const ring = (i, layer) => {
    const a = (i % 7) * Math.PI * 2 / 7;
    const [y, r] = bands[layer];
    const radius = r * (1 + 0.16 * Math.cos(a * 3 + 0.4));
    return [radius * Math.cos(a) + 0.17 * y, y + 0.09 * Math.sin(a + 1) + 0.042 * Math.sin(a * 3),
      radius * Math.sin(a)];
  };
  for (let i = 0; i < 7; i++) {
    for (let j = 0; j < bands.length - 1; j++) {
      const a = ring(i, j), b = ring(i + 1, j), c = ring(i, j + 1), d = ring(i + 1, j + 1);
      vertices.push(...a, ...c, ...b, ...b, ...c, ...d);
      const tint = [0.46, 0.8, 0.23, 0.64, 0.9][j];
      for (let n = 0; n < 6; n++) colors.push(tint, tint, tint);
    }
    vertices.push(...ring(i, 5), 0.04, 0.58, 0, ...ring(i + 1, 5));
    for (let n = 0; n < 3; n++) colors.push(0.92, 0.87, 0.76);
  }
  const rock = new BufferGeometry();
  rock.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
  rock.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  rock.computeVertexNormals();
  return rock;
}

function verbLabel(verb) {
  switch (normKey(verb)) {
    case "harvest": return "harvesting";
    case "commit_supply": return "supplying";
    case "build": return "building";
    case "repair": return "repairing";
    case "recharge": return "recharging";
    case "commemorate": return "commemorating";
    case "remediate": return "remediating";
    case "contract": return "fulfilling";
    case "restore": return "restoring";
    case "repurpose": return "repurposing";
    case "promote": return "completing";
    case "abandon": return "vacating";
    case "contest": return "contesting";
    case "vest": return "vesting";
    case "trade": return "trading";
    case "org": return "chartering";
    case "inspect": return "inspecting";
    case "look": return "surveying";
    case "observe": return "observing";
    case "wait": return "holding";
    case "message": return "speaking";
    case "move": return "moved";
    case "production": return "producing";
    default: return verb ? String(verb).slice(0, 14) : "";
  }
}

// The unit resident ring is scaled per actor. Reserve a strip of floor
// between the two markers even at a clamped approach near the room edge.
export function inspectionRadius(worker, target, actorRadius) {
  const distance = Math.hypot(worker.x - target.x, worker.z - target.z);
  return Math.max(0, Math.min(0.76, distance - actorRadius - 0.14));
}

// Offsets in the authored room, converted from Blender to the stage axes.
// Only the public inspection cue moves. The parked coach and reels stay still.
export function inspectionFace(room, name, scale) {
  if (room === "room.outer-works" && name === "survey") {
    const dialZ = (2.47 + 0.172 - 3.14) * scale.z;
    return { survey: true, x: 0, y: 1.25, z: dialZ + 0.004, dialZ, yaw: 0, radius: 0.115 };
  }
  if (room === "room.relay-quarter" && name === "field encoder") {
    return { x: -0.48 * scale.x, y: 1.608, z: 0.513 * scale.z, yaw: 0, radius: 0.238 };
  }
  if (room === "room.transit-ring" && name === "coach") {
    const a = Math.PI / 4 + (0.235 - 0.269) / 2;
    const nx = Math.cos(a), nz = -Math.sin(a);
    return { x: nx * 0.57 * scale.x, y: 1.539, z: nz * 0.57 * scale.z,
      yaw: Math.atan2(nx / scale.x, nz / scale.z), radius: 0.186 };
  }
  return null;
}

// Open the near booking hall first, then the central shed, then the far hall.
// Use an angular dead band so small pointer reversals do not flicker the roofs.
const stationBays = new Map([
  ["cutaway_station_west", -1], ["cutaway_station_shed", 0], ["cutaway_station_east", 1],
]);
// Place a lone idle name just ahead of the exit chips (32). Otherwise the
// full-width name can jump between opposite sides of the same doorway.
export function stationLabelPriority(room, count, target, followed) {
  if (followed) return "38";
  return room === "room.transit-ring" && count === 1 && !target ? "33" : "28";
}

export function stationSpanBlocked(camera, gate, resident, open) {
  if (camera.x >= gate.x || resident.x <= gate.x) return false;
  const t = (gate.x - camera.x) / (resident.x - camera.x);
  const height = camera.y + t * (resident.y - camera.y);
  const across = camera.z + t * (resident.z - camera.z) - gate.z;
  const pad = open ? 0.15 : 0;
  return Math.abs(across) < 1.38 + pad && height < gate.y + 2.52 + pad &&
    height + 2.25 * t > gate.y + 2.0 - pad;
}

export function stationBayVisible(name, direction, visible) {
  const side = stationBays.get(name);
  if (side === undefined) return visible;
  const margin = visible ? 0.035 : -0.035;
  const behind = -direction.z + side * direction.x * 0.23;
  return direction.y > 0.79 + margin || behind < 0.31 + margin;
}


// Aphelia inspects the lower half of the fixed theodolite dial. The room
// anchor marks standing space, not the front of the instrument.
export function surveyInspection(root, station, phase) {
  const face = station?.inspectionFace;
  if (!face?.survey || !(phase > 0 && phase < 1)) return null;
  const hand = root?.getObjectByName("mixamorigRightHand");
  const head = root?.getObjectByName("mixamorigHead");
  if (!hand?.parent?.parent?.isBone || !head?.isBone) return null;
  const bones = [hand.parent.parent, hand.parent, hand, head];
  const original = bones.map(b => b.quaternion.clone());
  const restore = () => bones.forEach((b, i) => b.quaternion.copy(original[i]));
  const ramp = Math.min(1, phase / 0.32, (1 - phase) / 0.28);
  const amount = ramp * ramp * (3 - 2 * ramp);
  const sweep = Math.max(0, Math.min(1, (phase - 0.32) / 0.40));
  // The longest skinned digit projects 204.4–204.5 mm along wrist +Y.
  const wrist = new Vector3(station.x - 0.018 * Math.cos(sweep * Math.PI),
    face.y - 0.033, station.z + face.dialZ + 0.2045);
  if (!reach(hand, wrist, hand.parent)) return null;
  const finger = new Vector3(0, 1, 0);
  const forward = hand.worldToLocal(wrist.clone().add(new Vector3(0, 0, -1))).normalize();
  hand.quaternion.multiply(hand.quaternion.clone().setFromUnitVectors(finger, forward));
  // Turn toward the dial, which is 21 cm to the right of the service spot.
  head.rotateY(-0.34).rotateX(0.22);
  bones.forEach((bone, i) => bone.quaternion.slerp(original[i], 1 - amount));
  return { restore, contact: ramp === 1, sweep };
}

export function inspectionAngle(worker, target) {
  if (worker.pendingAction || !(worker.actionRemaining > 0)) return null;
  return Math.atan2(worker.x - target.x, worker.z - target.z)
    + (worker.clipDuration - worker.actionRemaining) * 0.55;
}

function verbCategory(verb) {
  const v = normKey(verb);
  if (v === "harvest" || v === "commit_supply" || v === "production" || v === "recharge") return "harvest";
  if (v === "build" || v === "repair" || v === "restore" || v === "repurpose" || v === "promote" || v === "remediate") return "weld";
  if (v === "contest" || v === "vest" || v === "trade" || v === "org" || v === "commemorate" || v === "contract") return "charter";
  if (v === "inspect" || v === "look" || v === "observe" || v === "wait") return "scan";
  if (v === "message") return "message";
  return "";
}

function dirShort(dir) {
  const d = normKey(dir);
  if (d === "north" || d === "n") return "N";
  if (d === "south" || d === "s") return "S";
  if (d === "east" || d === "e") return "E";
  if (d === "west" || d === "w") return "W";
  if (d === "up") return "Up";
  if (d === "down") return "Down";
  return String(dir || "").slice(0, 4).toUpperCase();
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function mount(frame, opts) {
  const canvas = opts.canvas;
  const labelRoot = opts.labels;
  const reduce = !!opts.reduce;
  const onNavigateRoom = typeof opts.onNavigateRoom === "function" ? opts.onNavigateRoom : () => {};
  const onFollowAgent = typeof opts.onFollowAgent === "function" ? opts.onFollowAgent : () => {};
  const onSelectEntity = typeof opts.onSelectEntity === "function" ? opts.onSelectEntity : () => {};
  const onLabelModeChange = typeof opts.onLabelModeChange === "function" ? opts.onLabelModeChange : () => {};
  const onCameraPresetChange = typeof opts.onCameraPresetChange === "function" ? opts.onCameraPresetChange : () => {};
  const onLost = typeof opts.onLost === "function" ? opts.onLost : () => {};
  let labelMode = (opts.labelMode === "all" || opts.labelMode === "clean") ? opts.labelMode : "focus";
  let cameraPreset = (opts.cameraPreset === 2 || opts.cameraPreset === 3) ? opts.cameraPreset : 1;
  if (frame && frame.dataset) frame.dataset.labelMode = labelMode;

  const haloTexture = makeHaloTexture();
  const shaftTexture = makeShaftTexture();
  const skyTexture = makeSkyTexture();
  const floorPbrCache = new Map();
  const getFloorPbr = (kind) => {
    const k = kind || "flagstone";
    if (!floorPbrCache.has(k)) floorPbrCache.set(k, makeDistrictFloorPbr(k));
    return floorPbrCache.get(k);
  };
  const wallTex = makeCutawayWallPbr();
  const coveSpill = makeCoveSpill();
  const wearCache = new Map();

  // Reset WebGL2 unpack flags on mount so remounted canvases never warn.
  try {
    const prevGl = typeof canvas.getContext === "function"
      ? (canvas.getContext("webgl2") || canvas.getContext("webgl"))
      : null;
    if (prevGl && typeof prevGl.pixelStorei === "function") {
      prevGl.pixelStorei(prevGl.UNPACK_FLIP_Y_WEBGL, false);
      prevGl.pixelStorei(prevGl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
  } catch (e) {}

  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  const resolution = roomResolution(window.devicePixelRatio);
  renderer.setPixelRatio(resolution.ratio);
  renderer.setClearColor(0x0b0f15, 1);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.32;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const labels = new CSS2DRenderer({ element: labelRoot });
  const scene = new Scene();
  const envRig = buildNocturnalEnvMap(renderer);
  if (envRig) {
    scene.environment = envRig.envMap;
    scene.environmentIntensity = 0.96;
  }
  scene.fog = new FogExp2(0x0b0f15, 0.011);

  // Nocturnal void backdrop + ambient drifting starlight motes
  const envGroup = new Group();
  let skyWall;
  if (skyTexture) {
    const sky = new Mesh(
      new CylinderGeometry(82, 82, 112, 64, 1, true),
      new MeshBasicMaterial({ map: skyTexture, side: BackSide, fog: false, depthWrite: false }),
    );
    skyWall = sky;
    sky.position.y = 0;
    sky.raycast = () => {};
    envGroup.add(sky);
  }
  {
    const moteCount = 96;
    const pos = new Float32Array(moteCount * 3);
    const rand = mulberry32(4242);
    for (let i = 0; i < moteCount; i++) {
      const th = rand() * Math.PI * 2;
      const r = 7 + rand() * 18;
      pos[i * 3] = Math.cos(th) * r;
      pos[i * 3 + 1] = 0.5 + rand() * 7.5;
      pos[i * 3 + 2] = Math.sin(th) * r;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    const motes = new Points(
      geo,
      new PointsMaterial({
        color: 0xa4c8e8,
        map: haloTexture || null,
        size: haloTexture ? 0.24 : 0.1,
        transparent: true,
        opacity: 0.28,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    motes.raycast = () => {};
    envGroup.add(motes);
  }
  let innerMotes = null;
  {
    const innerCount = 48;
    const pos = new Float32Array(innerCount * 3);
    const rand = mulberry32(9077);
    for (let i = 0; i < innerCount; i++) {
      const th = rand() * Math.PI * 2;
      const r = 1.2 + rand() * 5.6;
      pos[i * 3] = Math.cos(th) * r;
      pos[i * 3 + 1] = 0.45 + rand() * 3.4;
      pos[i * 3 + 2] = Math.sin(th) * r;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    innerMotes = new Points(
      geo,
      new PointsMaterial({
        color: 0xffd28a,
        map: haloTexture || null,
        size: haloTexture ? 0.16 : 0.08,
        transparent: true,
        opacity: 0.34,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    innerMotes.raycast = () => {};
    envGroup.add(innerMotes);
  }
  scene.add(envGroup);

  // Atmospheric Chiaroscuro Lighting Rig (hero-table.jpg contrast: cool nocturnal slate vs warm hearth core)
  const hemi = new HemisphereLight(0x9abae0, 0x152030, 0.98);
  scene.add(hemi);

  const sun = new DirectionalLight(0xffcd91, 2.75);
  sun.position.set(13, 11, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 2.6;
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 48;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.024;
  scene.add(sun);

  const rim = new DirectionalLight(0x65cdf4, 0.87);
  rim.position.set(-12, 5, -8);
  scene.add(rim);

  const hearth = new PointLight(0xffb044, 3.85, 25, 1.24);
  hearth.position.set(0, 3.4, -1.6);
  scene.add(hearth);
  let baseHearthInt = 3.85;

  const fillLight = new PointLight(0x3ddcff, 3.35, 22, 1.45);
  fillLight.position.set(4.5, 2.8, 3.5);
  scene.add(fillLight);

  const coveBounce = new PointLight(0xffbe68, 5.4, 18, 1.4);
  coveBounce.position.set(-5.4, 3.6, -4.8);
  scene.add(coveBounce);

  const camera = new PerspectiveCamera(36, 1, 0.1, 200);
  const lifted = camera.clone();
  let viewCamera = camera;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minPolarAngle = (18 * Math.PI) / 180;
  controls.maxPolarAngle = (68 * Math.PI) / 180;
  controls.minDistance = 3.8;
  controls.maxDistance = 46;
  controls.maxTargetRadius = 8.5;
  controls.listenToKeyEvents(frame);

  // Shared primitive geometry pool (reused across rooms, entities, agents, VFX)
  // Includes turned LatheGeometry architectural silhouettes (zero extra vendor bytes, D8)
  const shared = {
    unitBox: new BoxGeometry(1, 1, 1),
    cyl: new CylinderGeometry(0.5, 0.5, 1, 16),
    cylOct: new CylinderGeometry(0.5, 0.5, 1, 8),
    cylTaper: new CylinderGeometry(0.32, 0.5, 1, 12),
    cone: new ConeGeometry(0.5, 1, 14),
    dish: new ConeGeometry(0.85, 0.42, 18, 1, true),
    oct: new OctahedronGeometry(0.5, 0),
    sphere: new SphereGeometry(0.5, 14, 10),
    torus: new TorusGeometry(1, 0.08, 10, 32),
    torusThin: new TorusGeometry(1, 0.036, 8, 32),
    residentRing: new RingGeometry(0.937, 1.0, 56),
    ring: new RingGeometry(0.76, 1.0, 28),
    plane: new PlaneGeometry(1, 1),
    scanArc: new RingGeometry(0.94, 1, 32, 0, Math.PI * 0.68),
    scanCone: new ConeGeometry(1.15, 2.5, 16, 1, true),
    brazierBowl: new LatheGeometry([
      new Vector2(0.06, 0.0), new Vector2(0.16, 0.05), new Vector2(0.24, 0.14),
      new Vector2(0.32, 0.24), new Vector2(0.34, 0.28), new Vector2(0.27, 0.28),
    ], 16),
    reactorBell: new LatheGeometry([
      new Vector2(0.95, 0.0), new Vector2(0.86, 0.18), new Vector2(0.68, 0.48),
      new Vector2(0.56, 0.82), new Vector2(0.62, 1.0),
    ], 16),
    lanternDome: new LatheGeometry([
      new Vector2(0.42, 0.0), new Vector2(0.38, 0.14), new Vector2(0.26, 0.28),
      new Vector2(0.12, 0.36), new Vector2(0.02, 0.42),
    ], 14),
    daisPedestal: new LatheGeometry([
      new Vector2(0.96, 0.0), new Vector2(0.92, 0.14), new Vector2(0.74, 0.28),
      new Vector2(0.72, 0.78), new Vector2(0.92, 0.92), new Vector2(1.06, 1.0),
    ], 12),
    parabolicDish: new LatheGeometry([
      new Vector2(0.04, 0.0), new Vector2(0.24, 0.04), new Vector2(0.48, 0.14),
      new Vector2(0.74, 0.30), new Vector2(0.92, 0.48),
    ], 20),
  };
  const sharedGeos = new Set(Object.values(shared));

  let roomGroup = new Group();
  scene.add(roomGroup);
  let dynamicGroup = new Group();
  scene.add(dynamicGroup);

  let currentRoomId = "";
  let currentRoomSig = "";
  let lastLive = null;
  let lastCtx = {};
  let followHandle = "";
  let selectedEntity = "";
  let paused = false;
  let disposed = false;
  let contextLost = false;
  let contextTimeout = 0;
  const assetModels = assetSlots(() => { shadowsDirty = true; request(); }, () => import(WATCH_GLTF_URL));
  const observeEvents = roomEventCursor();
  let authoredRoom = null;
  let authoredShell = null;
  let roomVisual = null;
  const furniture = [];
  const portals = [];
  const cutaways = [];
  const sight = new Raycaster();
  const look = new Vector3();

  function updateCutaways() {
    // The rear windows are attached to the gallery, outside the exported GLB.
    // Hide them on the approach from behind, with a small hysteresis band.
    if (generatorWindows) {
      generatorWindows.visible = camera.position.z > (generatorWindows.visible ? -6.05 : -5.75);
    }
    for (const {batch, bare, full} of crestBatches) {
      batch.count = camera.position.z < (batch.count === full ? -6.12 : -5.86) ? bare : full;
    }
    for (const side of workshopSides) {
      side.visible = !!followHandle && side.position.dot(camera.position) < 94;
    }
    if (!cutaways.length) return;
    const followed = agentStates.get(followHandle);
    const direction = look.subVectors(camera.position, controls.target).normalize();
    for (const part of cutaways) {
      if (part.name === "cutaway_station_span") {
        const west = portals.find(p => p.edge === "west");
        let blocked = false;
        if (west) {
          const near = Math.min(1, Math.max(0, (0.12 - direction.x) / 0.46));
          const mix = near * near * (3 - 2 * near);
          for (const child of west.group.children) if (child.isCSS2DObject) {
            child.position.set(0, 2.65 - 2.33 * mix, 0.25 * (1 - mix));
          }
        }
        if (west) for (const st of agentStates.values()) {
          if (st.root.visible && stationSpanBlocked(camera.position, west.group.position, st.root.position, !part.visible)) {
            blocked = true;
            break;
          }
        }
        part.visible = !blocked;
        continue;
      }
      if (stationBays.has(part.name)) {
        part.visible = stationBayVisible(part.name, direction, part.visible);
        continue;
      }
      // A narrow service view can see the mechanic through the arch while
      // the post and riser still mask the machine at the edge of the frame.
      const serviceView = followed?.repairBoot && followed.targetEnt?.face &&
        !spectatorMoved && camera.aspect < 1 && camera.position.distanceTo(controls.target) < 6;
      let blocked = !!serviceView;
      if (!blocked && followed && !spectatorMoved && followed.targetEnt) {
        // Probe the full working envelope, including the side of the tool hand.
        for (const dx of [-0.5, 0, 0.5]) {
          look.set(followed.x + dx, 1, followed.z).sub(camera.position);
          sight.far = look.length();
          sight.set(camera.position, look.normalize());
          if (sight.intersectObject(part, true).length) { blocked = true; break; }
        }
      }
      part.visible = !blocked;
    }
  }
  // Low cutaway rails leave the foreground readable from the isometric camera.
  // Only disclosed exits get an opening on a cutaway edge.
  const crestBatches = [];
  function dressBalcony(parent, tint, exits, kind) {
    const metal = kind === "storage" ? storageTransfer() : [], glass = [];
    metal.push(...freightPorch(kind));
    const iron = 0x344052, brass = 0xe2a75b, bronze = 0x965629;
    for (const east of [false, true]) {
      const edge = (east ? ROOM_W : ROOM_D) / 2 - 0.19;
      const end = (east ? ROOM_D : ROOM_W) / 2 - 0.19;
      const part = (along, y, length, height, depth, color, light = false) => {
        const x = east ? edge : along, z = east ? along : edge;
        (light ? glass : metal).push([x, y, z, east ? depth : length, height, east ? length : depth, color]);
      };
      part(0, -0.28, end * 2, 0.38, 0.55, iron);
      for (const y of [-0.12, -0.45]) part(0, y, end * 2, 0.045, 0.59, brass);
      const hasExit = exits.some(exit => {
        const dir = normKey(exit?.direction);
        return exit?.to_room_id && (east ? dir === "east" || dir === "e" : dir === "south" || dir === "s");
      });
      const dock = !east && kind === "storage" && !hasExit;
      const start = hasExit ? 1.68 : dock ? 2.60 : 0;
      if (dock) metal.push(...dispatchApron(edge, start, iron, brass, bronze));
      for (const sign of [-1, 1]) {
        const mid = sign * (start + end) / 2;
        for (const y of [0.32, 0.68]) {
          part(mid, y, end - start, 0.055, 0.065, y > 0.5 ? brass : bronze);
        }
        for (let i = 0; i <= 4; i++) {
          if (!start && sign === 1 && !i) continue;
          if (east && sign === 1 && i === 4) continue; // shared corner
          const at = sign * (start + (end - start) * i / 4);
          const lamp = i % 2 === 0 && !(dock && i === 0);
          part(at, 0.36, 0.11, 0.76, 0.11, iron);
          part(at, 0.09, 0.21, 0.18, 0.21, bronze);
          part(at, 0.73, 0.19, 0.09, 0.19, brass);
          if (!lamp) continue;
          part(at, 0.91, 0.155, 0.27, 0.155, tint, true);
          part(at, 1.07, 0.24, 0.055, 0.24, bronze);
          part(at, 1.13, 0.12, 0.075, 0.12, brass);
        }
      }
    }
    // Append the crest last so the rear cutaway needs no separate draw.
    const counts = [metal.length, glass.length];
    hallCrest(kind, metal, glass);
    galleryBatches(parent, metal, glass, counts);
  }

  function galleryBatches(parent, metal, glass, counts) {
    const transform = new Object3D();
    for (const parts of [metal, glass]) {
      const material = parts === glass ? new MeshBasicMaterial({ toneMapped: false })
        : new MeshStandardMaterial({ roughness: 0.42, metalness: 0.46 });
      const batch = new InstancedMesh(shared.unitBox, material, parts.length);
      parts.forEach(([x, y, z, w, h, d, color, angle = 0], i) => {
        transform.position.set(x, y, z);
        transform.scale.set(w, h, d);
        transform.rotation.z = angle;
        transform.updateMatrix();
        batch.setMatrixAt(i, transform.matrix);
        batch.setColorAt(i, new Color(color));
      });
      batch.raycast = () => {};
      const bare = counts?.[parts === metal ? 0 : 1];
      if (bare < parts.length) {
        batch.computeBoundingSphere();
        crestBatches.push({batch, bare, full: parts.length});
      }
      parent.add(batch);
    }
  }

  // Separate the two banks of cooling fins from the distant skyline. These
  // clerestories occupy the back sill only, clear of the central switchboard.
  let generatorWindows;
  function dressGeneratorWindows(parent) {
    const frame = [], glass = [];
    const enamel = 0x275259, brass = 0xd28a44, iron = 0x283541;
    for (const side of [-1, 1]) {
      const x = side * 5.06;
      for (const dx of [-2.17, 2.17]) {
        frame.push([x+dx, 2.36, -6.22, 0.31, 4.72, 0.44, enamel]);
        for (const y of [0.18, 2.64, 4.61]) {
          frame.push([x+dx, y, -6.22, 0.42, 0.18, 0.54, brass]);
        }
      }
      // Warm cores fade to smoked amber at the edges of each cooling bank.
      const panes = [
        [0xb25628, 0xffbd58, 0xffdc8a, 0xef9b42],
        [0x964624, 0xe99239, 0xffbc61, 0xcc7635],
        [0x713822, 0xb7632a, 0xe89140, 0x994d29],
      ];
      for (let i = -4; i <= 4; i++) {
        const lane = x + i * 0.46;
        const h = 1.62 + 1.06 * Math.sqrt(1 - (i/4.5)**2);
        frame.push([lane, 2.72 + h/2, -6.22, 0.46, h, 0.23, iron]);
        frame.push([lane, 2.72 + h, -6.22, 0.46, 0.13, 0.43, brass]);
        const pitch = h / 4;
        for (let j = 0; j < 4; j++) {
          glass.push([lane, 2.72 + pitch*(j+0.5), -6.09, 0.38, pitch-0.10, 0.04,
            panes[Math.floor(Math.abs(i)/2)][j]]);
        }
      }
      frame.push([x, 2.70, -6.22, 4.43, 0.22, 0.51, enamel]);
      frame.push([x, 2.84, -6.22, 4.43, 0.06, 0.53, brass]);
    }
    // Brass rays above the central flywheel share the window cutaway.
    for (let i = -14; i <= 14; i++) {
      const angle = i * Math.PI / 28;
      frame.push([-Math.sin(angle)*2, 2.82+Math.cos(angle)*2, -6.22,
        .25, .32, .28, enamel, angle]);
      frame.push([-Math.sin(angle)*2.13, 2.82+Math.cos(angle)*2.13, -6.06,
        .26, .075, .08, brass, angle]);
    }
    for (let i = -5; i <= 5; i++) {
      const angle = i * Math.PI / 14;
      const length = i % 2 ? 0.48 : 0.86;
      const r = 2.13 + length / 2;
      frame.push([-Math.sin(angle)*r, 2.82+Math.cos(angle)*r, -6.18,
        .13, length, .16, brass, angle]);
      glass.push([-Math.sin(angle)*r, 2.82+Math.cos(angle)*r, -6.08,
        .055, length*.84, .035, 0xffda85, angle]);
    }
    galleryBatches(parent, frame, glass);
  }

  let deckFinish;
  function makeDeckFinish() {
    const surface = makeCanvas(256, 256);
    if (!surface) return null;
    const { canvas, ctx2d: ctx } = surface;
    const rand = mulberry32(1729);
    const wash = ctx.createLinearGradient(0, 0, 198, 256);
    for (const [stop, color] of [[0,"#a69787"],[0.36,"#dad3c7"],[0.7,"#c7bdb2"],[1,"#928579"]]) {
      wash.addColorStop(stop, color);
    }
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 256, 256);
    // Brushing and short scuffs break up highlights without a repeating grid of marks.
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = rand() < 0.5 ? "rgba(42,30,23,0.08)" : "rgba(255,242,210,0.14)";
      ctx.fillRect(rand()*280-24, rand()*256, rand()*46, 0.65);
    }
    ctx.strokeStyle = "#766454";
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.strokeStyle = "#e6c899";
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, 248, 248);
    for (const x of [13,243]) for (const y of [13,243]) {
      for (const [radius, color] of [[5,"#47372a"],[3.8,"#d19a53"],[2.4,"#f4cf91"]]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI*2);
        ctx.fill();
      }
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }

  function dressDeck(parent) {
    deckFinish ??= makeDeckFinish();
    if (!deckFinish) return;
    // Follow the exported bay pitch and leave the cast drains and raised fillets exposed.
    const plates = new InstancedMesh(shared.plane, new MeshStandardMaterial({
      map: deckFinish, metalness: 0.41, roughness: 0.61,
    }), 80);
    const pose = new Object3D();
    const rand = mulberry32(775);
    for (let i = 0; i < 10; i++) for (let j = 0; j < 8; j++) {
      pose.position.set((i-4.5)*1.17*1.31, 0.002, (j-3.5)*1.18*1.39);
      const turn = Math.floor(rand()*4);
      pose.rotation.set(-Math.PI/2, 0, turn*Math.PI/2);
      pose.scale.set(1.13*1.31, 1.14*1.39, 1);
      if (turn % 2) pose.scale.set(1.14*1.39, 1.13*1.31, 1);
      pose.updateMatrix();
      const index = i*8+j;
      plates.setMatrixAt(index, pose.matrix);
      const tint = i === 4 || i === 5 ? 0x897f79 : 0x666f7b;
      plates.setColorAt(index, new Color(tint).multiplyScalar(0.83+rand()*0.29));
    }
    plates.receiveShadow = true;
    plates.raycast = () => {};
    parent.add(plates);
    // Recessed transfer rails beneath the crane. Stop at the south aisle
    // and leave a brass wear strip with a buffed edge along the casting bay.
    const rails = [];
    for (const x of [-3.06, 3.06]) {
      rails.push([x, 0.008, 0, 0.25, 0.014, 9.74, 0x282522]);
      for (const dx of [-0.088, 0.088]) {
        rails.push([x+dx, 0.017, 0, 0.042, 0.009, 9.74, 0xd69248]);
      }
      for (let j = -12; j <= 12; j++) {
        rails.push([x, 0.017, j*0.39, 0.128, 0.009, 0.095, 0x937960]);
      }
      for (const z of [-4.83, 4.83]) {
        rails.push([x, 0.018, z, 0.37, 0.015, 0.16, 0xb17d47]);
      }
    }
    // Scuffed crosshatching marks the open mouth of the casting channel.
    for (let i = 0; i < 12; i++) {
      rails.push([-3.42, 0.010, 1.38-i*0.34, 0.37, 0.015, 0.133, 0xe4aa54, 0.51]);
    }
    const apron = new InstancedMesh(shared.unitBox, new MeshStandardMaterial({
      metalness: 0.58, roughness: 0.40,
    }), rails.length);
    rails.forEach(([x,y,z,w,h,d,tint,angle], i) => {
      pose.position.set(x,y,z);
      pose.scale.set(w,h,d);
      pose.rotation.set(0, angle || 0, 0);
      pose.updateMatrix();
      apron.setMatrixAt(i, pose.matrix);
      apron.setColorAt(i, new Color(tint));
    });
    apron.receiveShadow = true;
    apron.raycast = () => {};
    parent.add(apron);
    const reflection = addHalo(parent, -3.94, 0.031, -0.55, 5.6, 0xff7326, 0.38);
    if (reflection) reflection.scale.x = 3.35;
    // Pendant shades hang from the lower flange of the travelling bridge.
    const shade = new LatheGeometry([
      [0.36, 0], [0.36, 0.04], [0.31, 0.06], [0.23, 0.16],
      [0.13, 0.21], [0.085, 0.23], [0.085, 0.32], [0, 0.32],
    ].map(([r,y]) => new Vector2(r,y)), 20);
    const copper = new MeshStandardMaterial({ color: 0xc88947, roughness: 0.34, metalness: 0.55, side: DoubleSide });
    const glow = new MeshBasicMaterial({ color: 0xffde99, toneMapped: false });
    for (const x of [-2.6, 2.6]) {
      const hood = new Mesh(shade, copper);
      hood.position.set(x, 2.84, -3.43);
      const stem = makeCyl(0.028, 0.028, 0.26, copper, true, false);
      stem.position.set(x, 3.27, -3.43);
      const bulb = new Mesh(shared.sphere, glow);
      bulb.scale.set(0.64, 0.22, 0.64);
      bulb.position.set(x, 2.84, -3.43);
      parent.add(hood, stem, bulb);
      const flare = addHalo(parent, x, 2.78, -3.36, 1.48, 0xffac49, 0.56);
      if (flare) flare.rotation.x = 0;
      addHalo(parent, x, 0.027, -3.43, 4.65, 0xffad4e, 0.32);
    }

  }

  let inlayTexture, surveyTexture, gallery;
  const workshopSides = [];
  function dressGallery(parent, kind, exits) {
    if (kind === "frontier") dressFrontierRoad(parent, exits);
    for (const x of [-6.4,6.4]) {
      addHalo(parent,x,0.047,-5.02,3.65,0xffab44,0.49);
      addLightShaft(parent,x,1.09,-5.02,0.09,1.33,2.16,0xffb550,0.11);
    }
    const warm = ["foundry","generator","storage","archive","civic"].includes(kind);
    const tint = warm ? 0xffa044 : 0x70c8ed;
    dressBalcony(parent, warm ? 0xffdc93 : 0xbdeeff, exits, kind);
    if (kind === "generator") {
      generatorWindows = new Group();
      parent.add(generatorWindows);
      dressGeneratorWindows(generatorWindows);
    }
    for (const x of [-5,5]) {
      const open = kind === "outer" || kind === "transit";
      const height = ["foundry","vault","frontier"].includes(kind) ? 3.15 : 2.59;
      if (!open) {
        const bloom = addHalo(parent,x,height+0.82,-5.73,5.4,tint,0.30);
        if (bloom) bloom.rotation.x = 0;
        const spill = addHalo(parent,x,0.039,-4.46,5.5,tint,0.26);
        if (spill) spill.scale.x = 2.9;
      }
    }
    workshopSides.length = 0;
    if (kind === "foundry") {
      const { iron, lamps } = workshopArcade();
      for (let i=0;i<4;i++) {
        const side = new Group();
        const lights = ironwork(shared.unitBox, lamps);
        lights.material.emissive.setHex(0xff9c39);
        lights.material.emissiveIntensity = 1.8;
        side.add(ironwork(shared.unitBox, iron), lights);
        side.rotation.y = i * Math.PI / 2;
        side.position.set(Math.sin(side.rotation.y)*10, 0, Math.cos(side.rotation.y)*10);
        side.visible = false;
        parent.add(side);
        workshopSides.push(side);
      }
      dressDeck(parent);
      const furnace = addHalo(parent,-5.04,0.84,-2.51,3.6,0xff631a,0.61);
      if (furnace) furnace.rotation.x = 0;
      const trough = addHalo(parent,-5.04,0.42,-0.78,4.7,0xff812d,0.41);
      if (trough) trough.scale.x = 1.34;
    }
    const survey = kind === "outer";
    if (!survey && !["civic","archive","transit"].includes(kind)) return;
    const map = survey ? (surveyTexture ??= makeInlay(true)) : (inlayTexture ??= makeInlay());
    if (!map) return;
    const inlay = new Mesh(shared.plane, new MeshStandardMaterial({
      map, roughness: 0.52, metalness: 0.35, alphaTest: 0.5,
    }));
    const size = kind === "civic" ? 4.8 : 3.55;
    inlay.scale.set(size,size,1);
    inlay.rotation.x = -Math.PI/2;
    inlay.position.set(0, survey ? 0.035 : 0.024, 0.47);
    inlay.receiveShadow = true;
    inlay.raycast = () => {};
    parent.add(inlay);
  }
  let dirty = false;
  let shadowsDirty = true;
  let declutterDirty = true;
  let frameId = 0;
  let framed = false;
  let tween = null;
  let spectatorMoved = false;

  // Live animation collections
  let roomAnimProps = [];
  let entityPositions = new Map();
  const agentStates = new Map(); // handle -> { root, x, z, tx, tz, yaw, tyaw, rig, labelObj, speechObj, vfx, accent }
  let activeVfx = [];
  let unnamedRigs = [];

  function makeBox(sx, sy, sz, mat, shadow) {
    const m = new Mesh(shared.unitBox, mat);
    m.scale.set(sx, sy, sz);
    if (shadow !== false) { m.castShadow = true; m.receiveShadow = true; }
    return m;
  }

  function makeCyl(rTop, rBot, h, mat, oct, shadow) {
    const m = new Mesh(oct ? shared.cylOct : shared.cyl, mat);
    const r = (rTop + rBot) * 0.5;
    m.scale.set(r * 2, h, r * 2);
    if (shadow !== false) { m.castShadow = true; m.receiveShadow = true; }
    return m;
  }

  function addHalo(parent, x, y, z, size, colorHex, opacity) {
    if (!haloTexture) return null;
    const m = new Mesh(shared.plane, new MeshBasicMaterial({
      map: haloTexture,
      color: colorHex,
      transparent: true,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.scale.set(size, size, 1);
    m.raycast = () => {};
    parent.add(m);
    return m;
  }

  /** Soft additive volumetric light-shaft cylinder/cone (zero post-processing, D6 §8 compliant). */
  function addLightShaft(parent, x, y, z, rTop, rBot, height, colorHex, opacity) {
    if (!shaftTexture) return null;
    const geo = new CylinderGeometry(rTop, rBot, height, 16, 1, true);
    const mat = new MeshBasicMaterial({
      map: shaftTexture,
      color: colorHex,
      transparent: true,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.raycast = () => {};
    parent.add(m);
    return m;
  }

  /** Draped industrial cable/conduit span using CatmullRomCurve3 + TubeGeometry. */
  function addCableSpan(parent, p0, p1, sag, radius, mat) {
    const mid = new Vector3(
      (p0.x + p1.x) * 0.5,
      Math.min(p0.y, p1.y) - sag,
      (p0.z + p1.z) * 0.5,
    );
    const curve = new CatmullRomCurve3([p0, mid, p1]);
    const geo = new TubeGeometry(curve, 14, radius, 6, false);
    const mesh = new Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.raycast = () => {};
    parent.add(mesh);
    return mesh;
  }

  /** Instanced architectural fasteners & wall coping rivets (1 draw call for tactile diorama craft). */
  function addInstancedHardware(g, mat) {
    const pts = [];
    // Conduit trench flange bolts
    for (const cz of [-4.1, 3.9]) {
      for (let gx = -6.0; gx <= 6.0; gx += 1.5) {
        pts.push([gx, 0.032, cz - 0.14], [gx, 0.032, cz + 0.14]);
      }
    }
    // Buttress wall base brackets
    for (const bx of [-6.8, -3.4, 3.4, 6.8]) {
      pts.push([bx - 0.14, 0.28, -HALF_D + 0.3], [bx + 0.14, 0.28, -HALF_D + 0.3]);
    }
    for (const bz of [-5.8, -2.8, 2.8, 5.8]) {
      pts.push([-HALF_W + 0.3, 0.28, bz - 0.14], [-HALF_W + 0.3, 0.28, bz + 0.14]);
    }
    const inst = new InstancedMesh(shared.unitBox, mat, pts.length);
    const dummy = new Object3D();
    for (let i = 0; i < pts.length; i++) {
      dummy.position.set(pts[i][0], pts[i][1], pts[i][2]);
      dummy.scale.set(0.065, 0.04, 0.065);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.raycast = () => {};
    g.add(inst);
  }

  /**
   * Compass-aligned distant obsidian basin crags & exterior foundation shelf outside the cutaway.
   * Anchors every room in Perihelion Reach's dark volcanic basin without ever implying unpublished rooms.
   */
  let updateRim;
  function buildExteriorContext(g, theme) {
    const shelfMat = new MeshStandardMaterial({ color: 0x283245, roughness: 0.9, metalness: 0.16 });
    const rimRockMat = applyRimGlow(new MeshStandardMaterial({
      color: 0x384559, vertexColors: true,
      roughness: 0.86,
      metalness: 0.18,
    }), theme.accent, 0.18, 3.4);

    // The ledge and outer rock columns support the cutaway without covering exits.
    const ledge = makeBox(ROOM_W + 0.24, 1.8, ROOM_D + 0.24, shelfMat, false);
    ledge.position.set(0, -1.37, 0);
    ledge.raycast = () => {};
    g.add(ledge);

    const { stone, lamps } = serviceGalleries(theme.kind);
    const lowerWindows = ironwork(shared.unitBox, lamps);
    lowerWindows.material.emissive.setHex(0xffa04a);
    lowerWindows.material.emissiveIntensity = theme.kind === "vault" ? 0.26 : 0.48;
    g.add(ironwork(shared.unitBox, stone), lowerWindows);

    // One instanced batch for the canyon and foundation.
    const buried = theme.kind === "vault" || theme.kind === "archive";
    const cragCount = buried ? 240 : 176;
    const crags = new InstancedMesh(basaltOutcrop(), rimRockMat, cragCount);
    const dummy = new Object3D();
    const rand = mulberry32(hashHandle(theme.kind) ^ 0x51a7);
    const rim = [];
    const spur = hashHandle(theme.kind) % 4;
    for (let i = 0; i < cragCount; i++) {
      const side = i % 2 === 0;
      const rx = side ? (-12.5 + rand() * 25) : (-12.5 - rand() * 5.2);
      const rz = side ? (-11.2 - rand() * 4.8) : (-10.5 + rand() * 21);
      const sx = 1.2 + rand() * 2.4;
      const sy = 1.2 + rand() * 2.5 + (side ? -rz - 11 : -rx - 12) * 0.98;
      const sz = 1.2 + rand() * 2.2;
      // Keep even the tallest outcrop below the deck on a reverse orbit.
      dummy.position.set(rx, -0.55 - sy * (0.75 + rand()*0.48), rz);
      const foundation = i >= 112;
      const ridge = !buried && canyonRidge(theme.kind, i);
      if (ridge) {
        const { x, z, h, top, width } = ridge;
        rim.push({ i, x, z, h, top });
        dummy.scale.set(width, h, width);
        dummy.position.set(x, top - h * 0.68, z);
      } else if (i >= 176) {
        // A ring of rock outside the playable room. Keep the camera-facing
        // half below the deck so it cannot obscure the cutaway.
        const a=(i-176)*Math.PI/32;
        const radius=18+rand()*4;
        const x=radius*Math.cos(a), z=radius*Math.sin(a);
        const h=8+rand()*6;
        const top=4+rand()*5;
        rim.push({i,x,z,h,top});
        dummy.scale.set(5,h,5);
        dummy.position.set(x,top-h*0.68,z);
      } else if (foundation) {
        const edge = Math.floor((i-112)/16), along = ((i-112)%16-7.5);
        // Anchor irregular shoulders into a continuous, darker rock shelf.
        // The top remains below the playable lip even at maximum height.
        const height = 5.6 + rand()*4.5;
        const shoulder = Math.cos(along*0.83 + edge) * 0.55 + rand()*0.44;
        // A projecting spur interrupts the square foundation. Its descending
        // ends remain below the arcade and leave the playable lip intact.
        const toe = !buried && (edge === spur || edge === (spur+1)%4)
          ? Math.max(0, 1 - Math.abs(along - (edge === spur ? 3 : -4)) / 5) : 0;
        const reach = 0.5 + shoulder + toe * 2.25;
        const ledgeTop = -0.55 - (1-shoulder)*1.15;
        dummy.position.set(edge%2 ? (edge===1 ? -1 : 1)*(8.04+reach) : along*0.99,
          ledgeTop-height*0.67, edge%2 ? along*0.87 : (edge===0 ? -1 : 1)*(7.04+reach));
        dummy.scale.set(3.2+shoulder+toe*3,height,3.1+shoulder+toe*3);
      } else dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(0, rand()*Math.PI*2, 0);
      dummy.updateMatrix();
      crags.setMatrixAt(i, dummy.matrix);
      const tint = new Color(rand() > 0.45 ? 0xcddfff : 0xffc49b).multiplyScalar(0.48 + rand() * 1.48);
      if (ridge) tint.lerp(new Color(0x98b8ff).multiplyScalar(2.1), 0.77);
      crags.setColorAt(i, tint);
    }
    crags.instanceMatrix.needsUpdate = true;
    if (rim.length) {
      let lastAngle = NaN;
      // Reuse the instance storage. No per-frame geometry or new draw call.
      crags.computeBoundingSphere();
      crags.boundingSphere.radius += 10;
      updateRim = () => {
        const dx=camera.position.x-controls.target.x, dz=camera.position.z-controls.target.z;
        const angle=Math.atan2(dz,dx);
        if (Math.abs(angle-lastAngle)<0.002) return;
        lastAngle = angle;
        for (const {i,x,z,h,top} of rim) {
          crags.getMatrixAt(i,dummy.matrix);
          dummy.matrix.setPosition(x,rimHeight(x,z,dx,dz,top)-h*0.68,z);
          crags.setMatrixAt(i,dummy.matrix);
        }
        crags.instanceMatrix.needsUpdate=true;
      };
    }
    crags.raycast = () => {};
    g.add(crags);
  }

  function disposeGroup(grp) {
    assetModels.clear(grp);
    const mats = new Set();
    grp.traverse((o) => {
      if (o.isCSS2DObject && o.element && o.element.parentNode) o.element.remove();
      if (o.isLight && typeof o.dispose === "function") o.dispose();
      if (o.isInstancedMesh) o.dispose(); // Release per-instance buffers, including shared-geometry batches.
      if (o.geometry && !sharedGeos.has(o.geometry)) o.geometry.dispose();
      if (o.material && !mats.has(o.material)) {
        mats.add(o.material);
        o.material.dispose();
      }
    });
  }

  function clearRoomShell() {
    crestBatches.length = 0;
    generatorWindows = null;
    updateRim = null;
    disposeGroup(roomGroup);
    scene.remove(roomGroup);
    roomGroup = new Group();
    scene.add(roomGroup);
    roomAnimProps = [];
    entityPositions.clear();
  }

  function clearDynamic() {
    disposeGroup(dynamicGroup);
    scene.remove(dynamicGroup);
    dynamicGroup = new Group();
    scene.add(dynamicGroup);
    agentStates.clear();
    activeVfx = [];
    unnamedRigs = [];
  }

  /** Architectural Cutaway Shell (district PBR deck + fluted cutaway North/West walls + conduits + band effects). */
  function buildCutawayShell(g, theme, bands) {
    const fTex = getFloorPbr(theme.matKind);
    const deckMat = new MeshStandardMaterial({
      color: theme.floorTint,
      map: fTex ? fTex.map : null,
      normalMap: fTex ? fTex.normalMap : null,
      normalScale: new Vector2(0.29, 0.29),
      roughnessMap: fTex ? fTex.roughnessMap : null,
      roughness: 0.93,
      metalness: 0.23,
    });
    const wallMat = applyRimGlow(new MeshStandardMaterial({
      color: theme.wallTint,
      emissive: coveSpill ? 0xffffff : 0x000000,
      emissiveMap: coveSpill,
      emissiveIntensity: 0.42,
      map: wallTex ? wallTex.map : null,
      normalMap: wallTex ? wallTex.normalMap : null,
      normalScale: new Vector2(0.75, 0.75),
      roughnessMap: wallTex ? wallTex.roughnessMap : null,
      roughness: 0.74,
      metalness: 0.36,
    }), theme.accent, 0.2, 3.2);
    const darkBasalt = new MeshStandardMaterial({ color: 0x172130, roughness: 0.76, metalness: 0.38 });
    const collarSteel = applyRimGlow(new MeshStandardMaterial({ color: 0x314358, roughness: 0.38, metalness: 0.7 }), 0x52c8ec, 0.2, 3.2);
    const buttressMat = applyRimGlow(new MeshStandardMaterial({ color: 0x384d64, roughness: 0.38, metalness: 0.62 }), 0x5acaf0, 0.24, 3.0);
    const brassMat = new MeshStandardMaterial({ color: 0xb6925e, roughness: 0.34, metalness: 0.74 });
    const cutCapMat = new MeshStandardMaterial({ color: 0x223042, roughness: 0.5, metalness: 0.48 });
    const coveWarm = new MeshStandardMaterial({
      color: 0xffd898, emissive: 0xffac42, emissiveIntensity: 1.45, roughness: 0.22,
    });
    const conduitCoreColor = new Color(theme.accent).multiplyScalar(0.58);
    const conduitGlow = new MeshStandardMaterial({
      color: conduitCoreColor, emissive: theme.accent, emissiveIntensity: 0.32, roughness: 0.28,
    });
    const grateMat = new MeshStandardMaterial({ color: 0x233142, roughness: 0.48, metalness: 0.68 });

    // Occlude the shelf with normal alpha blending. An additive black halo cannot darken it.
    if (haloTexture) {
      const shadow = new Mesh(shared.plane, new MeshBasicMaterial({
        map: haloTexture, color: 0x000000, transparent: true, opacity: 0.95, depthWrite: false,
      }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = -0.93;
      shadow.scale.set(34, 32, 1);
      shadow.raycast = () => {};
      g.add(shadow);
    }

    // Tier 1: stepped obsidian sub-foundation skirt
    const subSlab = makeBox(ROOM_W + 1.0, 0.54, ROOM_D + 1.0, darkBasalt, false);
    subSlab.position.set(0, -0.58, 0);
    subSlab.receiveShadow = true;
    g.add(subSlab);

    // Tier 2: beveled machined-steel structural collar
    const collar = makeBox(ROOM_W + 0.42, 0.2, ROOM_D + 0.42, collarSteel, true);
    collar.position.set(0, -0.22, 0);
    g.add(collar);

    // Tier 3: brushed obsidian-basalt architectural deck floor (top surface at y = 0)
    const floor = makeBox(ROOM_W, 0.24, ROOM_D, deckMat, true);
    floor.position.set(0, -0.12, 0);
    g.add(floor);
    const hasPlinth = ["generator", "relay", "civic", "archive"].includes(theme.kind);
    if (!wearCache.has(hasPlinth)) wearCache.set(hasPlinth, makeDeckWear(hasPlinth));
    const wear = wearCache.get(hasPlinth);
    if (wear) {
      const scuffs = new Mesh(shared.plane, new MeshBasicMaterial({
        map: wear, transparent: true, depthWrite: false,
      }));
      scuffs.scale.set(ROOM_W, ROOM_D, 1);
      scuffs.rotation.x = -Math.PI / 2;
      scuffs.position.y = 0.004;
      scuffs.raycast = () => {};
      g.add(scuffs);
    }
    g.add(districtFrame(theme.kind, shared.unitBox));

    // Recessed under-floor illuminated conduit channels with machined steel cross-grates
    for (const cz of [-4.1, 3.9]) {
      const trench = makeBox(ROOM_W - 1.4, 0.022, 0.32, darkBasalt, false);
      trench.position.set(0, 0.008, cz);
      g.add(trench);
      const core = makeBox(ROOM_W - 1.6, 0.016, 0.055, conduitGlow, false);
      core.position.set(0, 0.014, cz);
      g.add(core);
      for (let gx = -6.0; gx <= 6.0; gx += 1.5) {
        const rib = makeBox(0.14, 0.022, 0.3, grateMat, false);
        rib.position.set(gx, 0.017, cz);
        g.add(rib);
      }
    }
    for (const cx of [-4.6, 4.6]) {
      const trench = makeBox(0.32, 0.022, ROOM_D - 1.4, darkBasalt, false);
      trench.position.set(cx, 0.008, 0);
      g.add(trench);
      const core = makeBox(0.055, 0.016, ROOM_D - 1.6, conduitGlow, false);
      core.position.set(cx, 0.014, 0);
      g.add(core);
      for (let gz = -5.2; gz <= 5.2; gz += 1.3) {
        const rib = makeBox(0.3, 0.022, 0.14, grateMat, false);
        rib.position.set(cx, 0.017, gz);
        g.add(rib);
      }
    }

    // Open South & East machined perimeter curbs + low corner bollards
    const sCurb = makeBox(ROOM_W + 0.08, 0.12, 0.14, collarSteel, true);
    sCurb.position.set(0, 0.06, HALF_D - 0.07);
    g.add(sCurb);
    const eCurb = makeBox(0.14, 0.12, ROOM_D + 0.08, collarSteel, true);
    eCurb.position.set(HALF_W - 0.07, 0.06, 0);
    g.add(eCurb);

    // Cutaway North Wall (z = -HALF_D)
    const nWall = makeBox(ROOM_W + WALL_T, WALL_H, WALL_T, wallMat, true);
    nWall.position.set(-WALL_T * 0.5, WALL_H * 0.5, -HALF_D - WALL_T * 0.5);
    g.add(nWall);

    // Cutaway West Wall (x = -HALF_W)
    const wWall = makeBox(WALL_T, WALL_H, ROOM_D + WALL_T, wallMat, true);
    wWall.position.set(-HALF_W - WALL_T * 0.5, WALL_H * 0.5, -WALL_T * 0.5);
    g.add(wWall);

    // Top cornice & clean cutaway cross-section bevel caps
    const nTop = makeBox(ROOM_W + WALL_T + 0.12, 0.18, WALL_T + 0.14, collarSteel, true);
    nTop.position.set(-WALL_T * 0.5, WALL_H + 0.09, -HALF_D - WALL_T * 0.5);
    g.add(nTop);
    const wTop = makeBox(WALL_T + 0.14, 0.18, ROOM_D + WALL_T + 0.12, collarSteel, true);
    wTop.position.set(-HALF_W - WALL_T * 0.5, WALL_H + 0.09, -WALL_T * 0.5);
    g.add(wTop);

    // Cutaway end-caps (East end of North wall, South end of West wall)
    const nEnd = makeBox(0.12, WALL_H + 0.18, WALL_T + 0.16, cutCapMat, false);
    nEnd.position.set(HALF_W + 0.04, WALL_H * 0.5, -HALF_D - WALL_T * 0.5);
    g.add(nEnd);
    const wEnd = makeBox(WALL_T + 0.16, WALL_H + 0.18, 0.12, cutCapMat, false);
    wEnd.position.set(-HALF_W - WALL_T * 0.5, WALL_H * 0.5, HALF_D + 0.04);
    g.add(wEnd);

    // Recessed warm architectural cornice light coves + dark skirting boards
    const nCove = makeBox(ROOM_W - 0.5, 0.075, 0.08, coveWarm, false);
    nCove.position.set(0, WALL_H - 0.34, -HALF_D + 0.04);
    g.add(nCove);
    const wCove = makeBox(0.08, 0.075, ROOM_D - 0.5, coveWarm, false);
    wCove.position.set(-HALF_W + 0.04, WALL_H - 0.34, 0);
    g.add(wCove);

    const nSkirt = makeBox(ROOM_W, 0.24, 0.12, darkBasalt, false);
    nSkirt.position.set(0, 0.12, -HALF_D + 0.06);
    g.add(nSkirt);
    const wSkirt = makeBox(0.12, 0.24, ROOM_D, darkBasalt, false);
    wSkirt.position.set(-HALF_W + 0.06, 0.12, 0);
    g.add(wSkirt);

    // Structural vertical wall buttresses with brass trim flanges
    for (const bx of [-6.8, -3.4, 0, 3.4, 6.8]) {
      if (Math.abs(bx) < 0.2) continue; // Keep North center clear for centerpieces / portals
      const rib = makeBox(0.36, WALL_H - 0.1, 0.32, buttressMat, true);
      rib.position.set(bx, WALL_H * 0.5, -HALF_D + 0.14);
      g.add(rib);
      const cap = makeBox(0.42, 0.12, 0.38, brassMat, false);
      cap.position.set(bx, WALL_H - 0.52, -HALF_D + 0.15);
      g.add(cap);
    }
    for (const bz of [-5.8, -2.8, 2.8, 5.8]) {
      const rib = makeBox(0.32, WALL_H - 0.1, 0.36, buttressMat, true);
      rib.position.set(-HALF_W + 0.14, WALL_H * 0.5, bz);
      g.add(rib);
      const cap = makeBox(0.38, 0.12, 0.42, brassMat, false);
      cap.position.set(-HALF_W + 0.15, WALL_H - 0.52, bz);
      g.add(cap);
    }

    // Corner illuminated accent bollards (South-East, North-East, South-West)
    for (const [cx, cz] of [[HALF_W - 0.35, HALF_D - 0.35], [HALF_W - 0.35, -HALF_D + 0.35], [-HALF_W + 0.35, HALF_D - 0.35]]) {
      const post = makeBox(0.24, 0.62, 0.24, collarSteel, true);
      post.position.set(cx, 0.31, cz);
      g.add(post);
      const lamp = makeBox(0.26, 0.09, 0.26, coveWarm, false);
      lamp.position.set(cx, 0.66, cz);
      g.add(lamp);
    }

    // Instanced recessed wall console indicator strips along North/West alcoves (1 draw call)
    {
      const strips = [
        [-5.1, 1.55, -HALF_D + 0.06, 0.9, 0.055, 0.04],
        [-5.1, 1.38, -HALF_D + 0.06, 0.62, 0.04, 0.04],
        [5.1, 1.55, -HALF_D + 0.06, 0.9, 0.055, 0.04],
        [5.1, 1.38, -HALF_D + 0.06, 0.62, 0.04, 0.04],
        [-HALF_W + 0.06, 1.55, -4.3, 0.04, 0.055, 0.9],
        [-HALF_W + 0.06, 1.38, -4.3, 0.04, 0.04, 0.62],
        [-HALF_W + 0.06, 1.55, 4.3, 0.04, 0.055, 0.9],
        [-HALF_W + 0.06, 1.38, 4.3, 0.04, 0.04, 0.62],
      ];
      const stripInst = new InstancedMesh(shared.unitBox, conduitGlow, strips.length);
      const dummy = new Object3D();
      for (let i = 0; i < strips.length; i++) {
        dummy.position.set(strips[i][0], strips[i][1], strips[i][2]);
        dummy.scale.set(strips[i][3], strips[i][4], strips[i][5]);
        dummy.updateMatrix();
        stripInst.setMatrixAt(i, dummy.matrix);
      }
      stripInst.instanceMatrix.needsUpdate = true;
      stripInst.raycast = () => {};
      g.add(stripInst);
    }

    // Instanced structural fasteners & grounded exterior basalt horizon context (Pass 4B)
    addInstancedHardware(g, brassMat);

    g.add(...districtCornice(theme.kind, shared.unitBox, buttressMat, conduitGlow));

    // State-reactive Pressure Band: glowing amber recessed wall heat vents & floor warning louvers
    if (bands.pressure) {
      const lvl = bands.pressure === "high" ? 3 : bands.pressure === "moderate" ? 2 : 1;
      const ventMat = new MeshStandardMaterial({
        color: 0xffd480,
        emissive: 0xff9418,
        emissiveIntensity: lvl === 3 ? 2.2 : lvl === 2 ? 1.5 : 0.95,
        roughness: 0.2,
      });
      const frameMat = new MeshStandardMaterial({ color: 0x1c242e, roughness: 0.5, metalness: 0.7 });
      const nSlots = lvl === 3 ? [-5.2, -1.7, 1.7, 5.2] : lvl === 2 ? [-5.2, 5.2] : [-5.2];
      for (const vx of nSlots) {
        const box = makeBox(1.1, 0.58, 0.12, frameMat, false);
        box.position.set(vx, 0.72, -HALF_D + 0.08);
        g.add(box);
        for (let s = 0; s < 3; s++) {
          const slit = makeBox(0.86, 0.075, 0.14, ventMat, false);
          slit.position.set(vx, 0.56 + s * 0.16, -HALF_D + 0.09);
          g.add(slit);
        }
        addHalo(g, vx, 0.03, -HALF_D + 0.7, 2.4, 0xff9a20, lvl === 3 ? 0.36 : 0.2);
      }
      if (lvl >= 2) {
        for (const vz of [-4.2, 4.2]) {
          const box = makeBox(0.12, 0.58, 1.1, frameMat, false);
          box.position.set(-HALF_W + 0.08, 0.72, vz);
          g.add(box);
          for (let s = 0; s < 3; s++) {
            const slit = makeBox(0.14, 0.075, 0.86, ventMat, false);
            slit.position.set(-HALF_W + 0.09, 0.56 + s * 0.16, vz);
            g.add(slit);
          }
          addHalo(g, -HALF_W + 0.7, 0.03, vz, 2.2, 0xff9a20, lvl === 3 ? 0.32 : 0.18);
        }
      }
    }

    // State-reactive Scar Band: luminous violet crystalline fracture veins along floor edges & corners
    if (bands.scar) {
      const lvl = bands.scar === "deep" ? 3 : bands.scar === "marked" ? 2 : 1;
      const veinMat = new MeshStandardMaterial({
        color: 0xd9c2ff,
        emissive: 0x9b6dff,
        emissiveIntensity: lvl === 3 ? 2.0 : lvl === 2 ? 1.4 : 0.9,
        roughness: 0.18,
        metalness: 0.3,
      });
      const clusters = [
        [-HALF_W + 1.05, -HALF_D + 1.05, 0.4],
        [HALF_W - 1.15, HALF_D - 1.15, 2.2],
        [-HALF_W + 1.2, HALF_D - 1.35, -0.7],
        [HALF_W - 1.3, -HALF_D + 1.25, 1.4],
      ].slice(0, lvl + 1);
      for (const [cx, cz, ang] of clusters) {
        // Glowing fissure fracture lines along floor
        const crackA = makeBox(1.8 + lvl * 0.4, 0.024, 0.07, veinMat, false);
        crackA.position.set(cx, 0.015, cz);
        crackA.rotation.y = ang;
        g.add(crackA);
        const crackB = makeBox(1.1 + lvl * 0.25, 0.024, 0.055, veinMat, false);
        crackB.position.set(cx + Math.cos(ang) * 0.3, 0.015, cz - Math.sin(ang) * 0.3);
        crackB.rotation.y = ang + 0.68;
        g.add(crackB);
        // Faceted violet crystal shards jutting out of the scar
        for (let k = 0; k < lvl + 1; k++) {
          const shard = new Mesh(shared.oct, veinMat);
          const sc = 0.26 + k * 0.14;
          shard.scale.set(sc * 0.42, sc * 1.55, sc * 0.42);
          shard.position.set(cx + (k - 1) * 0.34, sc * 0.65, cz + ((k % 2) - 0.5) * 0.32);
          shard.rotation.set(0.2 * (k - 1), ang + k, -0.22 * (k % 2 ? 1 : -1));
          shard.castShadow = true;
          g.add(shard);
        }
        addHalo(g, cx, 0.025, cz, 2.6 + lvl * 0.6, 0x9b6dff, lvl === 3 ? 0.42 : 0.26);
      }
    }
  }

  // Static heat exchanger. Keep risers outside the center exit, wall plaque
  // and pressure-vent bays. Both headers and every coupling share one draw.
  function addHeatExchanger(g) {
    const parts = [];
    const pipe = 0x7594af;
    const brass = 0xd19853;
    for (const y of [0.3, 3.68]) {
      parts.push([4.1, y, 4.94, 0.32, pipe, true]);
      for (const x of [1.74, 3.4, 4.76, 6.46]) parts.push([x, y, 0.12, 0.44, brass, true]);
    }
    for (const x of [1.95, 2.39, 2.83, 3.98, 4.42]) {
      parts.push([x, 1.99, 3.38, 0.26, pipe, false]);
      for (const y of [0.6, 1.17, 2.9, 3.4]) parts.push([x, y, 0.105, 0.36, brass, false]);
      for (let n = 0; n < 7; n++) parts.push([x, 1.46 + n * 0.2, 0.068, 0.4, 0x4d6982, false]);
    }
    const bank = new InstancedMesh(shared.cyl, new MeshStandardMaterial({ metalness: 0.58, roughness: 0.36 }), parts.length);
    const pose = new Object3D();
    parts.forEach(([x, y, length, diameter, tint, horizontal], i) => {
      pose.position.set(x, y, -HALF_D + 0.56);
      pose.rotation.z = horizontal ? Math.PI / 2 : 0;
      pose.scale.set(diameter, length, diameter);
      pose.updateMatrix();
      bank.setMatrixAt(i, pose.matrix);
      bank.setColorAt(i, new Color(tint));
    });
    bank.raycast = () => {};
    g.add(bank);
  }

  /** Bespoke Architectural Centerpieces for ALL 10 Perihelion Reach Districts. */
  function buildRoomCenterpiece(g, theme) {
    const darkMetal = new MeshStandardMaterial({ color: 0x1d2734, roughness: 0.48, metalness: 0.64 });
    const steel = new MeshStandardMaterial({ color: 0x4b6076, roughness: 0.36, metalness: 0.66 });
    const slate = new MeshStandardMaterial({ color: 0x263444, roughness: 0.56, metalness: 0.42 });
    const brass = new MeshStandardMaterial({ color: 0xb5905a, roughness: 0.34, metalness: 0.74 });
    const cyanGlow = new MeshStandardMaterial({ color: 0xaef4ff, emissive: 0x3ddcff, emissiveIntensity: 1.65, roughness: 0.18 });
    const amberGlow = new MeshStandardMaterial({ color: 0xffe09c, emissive: 0xffa024, emissiveIntensity: 1.75, roughness: 0.18 });
    const violetGlow = new MeshStandardMaterial({ color: 0xdcc4ff, emissive: 0x9b6dff, emissiveIntensity: 1.55, roughness: 0.2 });

    const cx = -0.3;
    const cz = -1.6;

    if (theme.kind === "civic") {
      // Civic Exchange: tiered circular trade amphitheater + illuminated obsidian ledger dais + warm braziers + vaulted gallery ribs + charter notice wall
      for (let i = 0; i < 3; i++) {
        const r = 3.2 - i * 0.78;
        const step = makeCyl(r, r + 0.08, 0.18, i % 2 === 0 ? slate : darkMetal, true, true);
        step.position.set(cx, 0.09 + i * 0.18, cz);
        g.add(step);
        const rimRing = new Mesh(shared.torusThin, i === 2 ? amberGlow : brass);
        rimRing.rotation.x = Math.PI / 2;
        rimRing.scale.setScalar(r);
        rimRing.position.set(cx, 0.18 + i * 0.18, cz);
        g.add(rimRing);
      }
      // Central sculpted LatheGeometry obsidian ledger dais & floating golden-amber charter prism
      const plinth = new Mesh(shared.daisPedestal, darkMetal);
      plinth.scale.set(0.95, 0.96, 0.95);
      plinth.position.set(cx, 0.52, cz);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      g.add(plinth);
      const tableCap = makeCyl(1.12, 1.0, 0.12, brass, true, true);
      tableCap.position.set(cx, 1.52, cz);
      g.add(tableCap);
      const prism = new Mesh(shared.oct, amberGlow);
      prism.scale.set(0.75, 1.05, 0.75);
      prism.position.set(cx, 2.28, cz);
      prism.userData.spin = 0.65;
      prism.userData.bobY = 2.28;
      g.add(prism);
      roomAnimProps.push(prism);
      const haloRing = new Mesh(shared.torusThin, cyanGlow);
      haloRing.rotation.x = Math.PI / 2;
      haloRing.scale.setScalar(1.15);
      haloRing.position.set(cx, 2.25, cz);
      haloRing.userData.spin = -0.5;
      g.add(haloRing);
      roomAnimProps.push(haloRing);
      // 4 warm amber sculpted brazier pylons (LatheGeometry chalices + warm tabletop floor pools)
      for (const [bx, bz] of [[-2.4, -2.2], [2.4, -2.2], [-2.4, 2.2], [2.4, 2.2]]) {
        const py = makeBox(0.32, 1.85, 0.32, steel, true);
        py.position.set(cx + bx, 0.925, cz + bz);
        g.add(py);
        const bowl = new Mesh(shared.brazierBowl, brass);
        bowl.position.set(cx + bx, 1.82, cz + bz);
        bowl.castShadow = true;
        g.add(bowl);
        const flame = new Mesh(shared.oct, amberGlow);
        flame.scale.set(0.28, 0.42, 0.28);
        flame.position.set(cx + bx, 2.24, cz + bz);
        g.add(flame);
        addLightShaft(g, cx + bx, 3.05, cz + bz, 0.62, 0.22, 1.65, 0xffaa38, 0.26);
        addHalo(g, cx + bx, 0.04, cz + bz, 3.1, 0xffa62e, 0.34);
      }
      // Vaulted gallery overhead ribs curving gracefully from North wall (TubeGeometry)
      for (const rx of [-4.2, -1.4, 1.4, 4.2]) {
        const col = makeBox(0.22, 3.8, 0.26, steel, true);
        col.position.set(rx, 1.9, -HALF_D + 0.42);
        g.add(col);
        const archCurve = new CatmullRomCurve3([
          new Vector3(rx, 3.45, -HALF_D + 0.42),
          new Vector3(rx, 4.35, -HALF_D + 1.95),
          new Vector3(rx, 4.02, -HALF_D + 3.45),
        ]);
        const archRib = new Mesh(new TubeGeometry(archCurve, 14, 0.095, 6, false), brass);
        archRib.castShadow = true;
        g.add(archRib);
      }
      // Public Charter Notice Wall on North wall
      const board = makeBox(2.5, 1.25, 0.14, darkMetal, true);
      board.position.set(3.2, 2.55, -HALF_D + 0.14);
      g.add(board);
      const boardRim = makeBox(2.62, 1.36, 0.08, brass, false);
      boardRim.position.set(3.2, 2.55, -HALF_D + 0.1);
      g.add(boardRim);
      for (let i = 0; i < 3; i++) {
        const line = makeBox(1.95 - i * 0.3, 0.09, 0.16, i === 0 ? amberGlow : cyanGlow, false);
        line.position.set(3.2 - i * 0.12, 2.84 - i * 0.28, -HALF_D + 0.16);
        g.add(line);
      }
      addHalo(g, cx, 0.57, cz, 5.2, 0xffa832, 0.32);
    } else if (theme.kind === "generator") {
      addHeatExchanger(g);
      // Generator Hall: massive vertical glowing amber plasma turbine + dual counter-rotating cyan magnetic rings + steel catwalk gantry + coolant pipes
      const base = makeCyl(2.2, 2.5, 0.46, darkMetal, true, true);
      base.position.set(cx, 0.23, cz);
      g.add(base);
      const coreCol = makeCyl(0.76, 0.84, 3.95, amberGlow, false, false);
      coreCol.position.set(cx, 2.25, cz);
      g.add(coreCol);
      // Armored structural collars + flared LatheGeometry containment shrouds around plasma column
      for (const cy of [0.7, 1.65, 2.85, 3.95]) {
        const col = makeCyl(1.18, 1.18, 0.24, steel, true, true);
        col.position.set(cx, cy, cz);
        g.add(col);
      }
      const lowerBell = new Mesh(shared.reactorBell, darkMetal);
      lowerBell.scale.set(1.65, 0.85, 1.65);
      lowerBell.position.set(cx, 0.42, cz);
      lowerBell.castShadow = true;
      g.add(lowerBell);
      const upperBell = new Mesh(shared.reactorBell, brass);
      upperBell.scale.set(1.38, -0.68, 1.38);
      upperBell.position.set(cx, 4.35, cz);
      g.add(upperBell);
      // 4 armored radiator fins
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const fin = makeBox(0.28, 3.1, 1.05, steel, true);
        fin.position.set(cx + Math.cos(a) * 1.48, 1.85, cz + Math.sin(a) * 1.48);
        fin.rotation.y = -a + Math.PI / 2;
        g.add(fin);
        const tip = makeBox(0.32, 0.16, 0.9, brass, false);
        tip.position.set(cx + Math.cos(a) * 1.48, 3.44, cz + Math.sin(a) * 1.48);
        tip.rotation.y = -a + Math.PI / 2;
        g.add(tip);
      }
      // Dual counter-rotating cyan magnetic containment rings
      const ringA = new Mesh(shared.torus, cyanGlow);
      ringA.scale.setScalar(1.88);
      ringA.position.set(cx, 2.25, cz);
      ringA.rotation.x = Math.PI / 3;
      ringA.userData.spin = 0.85;
      g.add(ringA);
      roomAnimProps.push(ringA);
      const ringB = new Mesh(shared.torus, cyanGlow);
      ringB.scale.setScalar(1.48);
      ringB.position.set(cx, 2.25, cz);
      ringB.rotation.set(-Math.PI / 3.2, 0.5, Math.PI / 4);
      ringB.userData.spin = -1.1;
      g.add(ringB);
      roomAnimProps.push(ringB);
      // Elevated steel catwalk gantry along West-North rear
      const catwalk = makeBox(5.2, 0.16, 1.55, slate, true);
      catwalk.position.set(-4.2, 2.1, -4.5);
      g.add(catwalk);
      const rail = makeBox(5.2, 0.08, 0.08, brass, false);
      rail.position.set(-4.2, 2.82, -3.76);
      g.add(rail);
      for (const sx of [-6.5, -4.2, -1.9]) {
        const leg = makeBox(0.2, 2.1, 0.2, steel, true);
        leg.position.set(sx, 1.05, -3.85);
        g.add(leg);
      }
      // Coolant manifold pipes + draped heavy power feeder cables from West catwalk to turbine
      for (const pz of [-2.4, -0.8]) {
        const pipe = makeCyl(0.18, 0.18, 6.4, brass, false, true);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(-4.4, 0.95, pz);
        g.add(pipe);
      }
      addCableSpan(g, new Vector3(-HALF_W + 0.3, 3.7, -3.2), new Vector3(cx - 0.9, 3.2, cz - 0.4), 0.72, 0.08, darkMetal);
      addCableSpan(g, new Vector3(-HALF_W + 0.3, 3.4, -1.1), new Vector3(cx - 0.9, 2.5, cz + 0.3), 0.65, 0.07, brass);
      addLightShaft(g, cx, 2.5, cz, 1.65, 1.05, 4.4, 0xffa024, 0.22);
      addHalo(g, cx, 0.04, cz, 6.2, 0xff9a20, 0.44);
    } else if (theme.kind === "relay") {
      // Relay Quarter: sunken comms pit + rising transceiver spire + rotating dish + signal matrix wall
      const pit = makeCyl(2.5, 2.7, 0.28, darkMetal, true, true);
      pit.position.set(cx, 0.14, cz);
      g.add(pit);
      const pitRing = new Mesh(shared.torusThin, cyanGlow);
      pitRing.rotation.x = Math.PI / 2;
      pitRing.scale.setScalar(2.45);
      pitRing.position.set(cx, 0.3, cz);
      g.add(pitRing);
      // Rising central lattice transceiver spire
      const spire = makeBox(0.54, 4.6, 0.54, steel, true);
      spire.position.set(cx, 2.3, cz);
      g.add(spire);
      for (const sy of [1.2, 2.1, 3.0, 3.85]) {
        const rib = makeBox(0.92, 0.12, 0.92, brass, true);
        rib.position.set(cx, sy, cz);
        g.add(rib);
      }
      // Rotating smooth LatheGeometry parabolic dish assembly
      const dishPivot = new Group();
      dishPivot.position.set(cx, 4.7, cz);
      dishPivot.userData.spin = 0.6;
      const dish = new Mesh(shared.parabolicDish, new MeshStandardMaterial({
        color: 0xa4c0d2, emissive: 0x3ddcff, emissiveIntensity: 0.28, roughness: 0.28, metalness: 0.68, side: DoubleSide,
      }));
      dish.scale.setScalar(1.35);
      dish.rotation.z = 0.72;
      dish.castShadow = true;
      dishPivot.add(dish);
      const horn = new Mesh(shared.oct, cyanGlow);
      horn.scale.setScalar(0.32);
      horn.position.set(-0.62, 0.48, 0);
      dishPivot.add(horn);
      g.add(dishPivot);
      roomAnimProps.push(dishPivot);
      // 3 angled operator comms consoles circling the spire
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.55;
        const cg = new Group();
        cg.position.set(cx + Math.cos(a) * 1.9, 0.3, cz + Math.sin(a) * 1.9);
        cg.rotation.y = -a + Math.PI / 2;
        const desk = makeBox(1.15, 0.78, 0.52, slate, true);
        desk.position.y = 0.39;
        cg.add(desk);
        const scr = makeBox(0.95, 0.42, 0.06, cyanGlow, false);
        scr.position.set(0, 0.95, -0.14);
        scr.rotation.x = -0.25;
        cg.add(scr);
        g.add(cg);
      }
      // Illuminated Signal Matrix Wall on North wall
      const matrixBg = makeBox(4.2, 2.0, 0.16, darkMetal, true);
      matrixBg.position.set(3.6, 2.4, -HALF_D + 0.16);
      g.add(matrixBg);
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 7; col++) {
          const lit = (row + col) % 3 !== 0;
          const pip = makeBox(0.36, 0.24, 0.18, lit ? (col % 4 === 0 ? amberGlow : cyanGlow) : slate, false);
          pip.position.set(1.92 + col * 0.56, 1.85 + row * 0.38, -HALF_D + 0.2);
          g.add(pip);
        }
      }
      // Draped coaxial signal cables linking consoles & North matrix wall to transceiver spire
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.55;
        addCableSpan(
          g,
          new Vector3(cx + Math.cos(a) * 1.8, 0.72, cz + Math.sin(a) * 1.8),
          new Vector3(cx + Math.cos(a) * 0.3, 1.45, cz + Math.sin(a) * 0.3),
          0.32,
          0.055,
          darkMetal,
        );
      }
      addCableSpan(g, new Vector3(3.4, 3.1, -HALF_D + 0.25), new Vector3(cx + 0.28, 3.6, cz - 0.15), 0.65, 0.065, brass);
      addLightShaft(g, cx, 3.6, cz, 1.55, 0.52, 3.6, 0x3ddcff, 0.18);
      addHalo(g, cx, 0.04, cz, 5.4, 0x3ddcff, 0.34);
    } else if (theme.kind === "archive") {
      // Archive: subterranean sunken obsidian vault + towering cyan-etched codex stacks + floating record prism + reading alcoves
      const sanctum = makeCyl(2.6, 2.8, 0.24, darkMetal, true, true);
      sanctum.position.set(cx, 0.12, cz);
      g.add(sanctum);
      // 6 towering luminous cyan-etched codex monolith stacks in a grand arc
      const stackSpecs = [
        [-4.2, -4.4, 0.35, 3.8], [-2.1, -5.0, 0.16, 4.15], [0.1, -5.2, 0, 4.35],
        [2.3, -5.0, -0.16, 4.1], [4.3, -4.3, -0.36, 3.7], [-5.6, -1.8, 1.25, 3.6],
      ];
      for (const [mx, mz, rot, h] of stackSpecs) {
        const mono = makeBox(1.05, h, 0.46, darkMetal, true);
        mono.position.set(mx, h * 0.5, mz);
        mono.rotation.y = rot;
        g.add(mono);
        const trim = makeBox(0.1, h * 0.78, 0.5, cyanGlow, false);
        trim.position.set(mx, h * 0.52, mz);
        trim.rotation.y = rot;
        g.add(trim);
        const cap = makeBox(1.16, 0.12, 0.56, brass, false);
        cap.position.set(mx, h + 0.06, mz);
        cap.rotation.y = rot;
        g.add(cap);
      }
      // Central floating holographic record prism inside gyroscopic rings atop LatheGeometry lectern
      const lectern = new Mesh(shared.daisPedestal, slate);
      lectern.scale.set(0.78, 1.05, 0.78);
      lectern.position.set(cx, 0.16, cz);
      lectern.castShadow = true;
      lectern.receiveShadow = true;
      g.add(lectern);
      const prism = new Mesh(shared.oct, cyanGlow);
      prism.scale.set(0.68, 1.12, 0.68);
      prism.position.set(cx, 2.25, cz);
      prism.userData.spin = 0.72;
      prism.userData.bobY = 2.25;
      g.add(prism);
      roomAnimProps.push(prism);
      const gyro = new Mesh(shared.torusThin, violetGlow);
      gyro.scale.setScalar(1.25);
      gyro.position.set(cx, 2.25, cz);
      gyro.rotation.set(0.7, 0.4, 0);
      gyro.userData.spin = -0.6;
      g.add(gyro);
      roomAnimProps.push(gyro);
      // Cantilevered West reading alcove with sculpted brass lantern dome
      const alcove = makeBox(1.5, 0.2, 3.4, slate, true);
      alcove.position.set(-HALF_W + 0.9, 2.4, 2.2);
      g.add(alcove);
      const lampCap = new Mesh(shared.lanternDome, brass);
      lampCap.position.set(-HALF_W + 1.1, 2.94, 2.2);
      g.add(lampCap);
      const lamp = new Mesh(shared.oct, amberGlow);
      lamp.scale.setScalar(0.26);
      lamp.position.set(-HALF_W + 1.1, 2.82, 2.2);
      g.add(lamp);
      addHalo(g, -HALF_W + 1.1, 0.04, 2.2, 3.0, 0xffaa38, 0.26);
      // Draped luminous data conduits from outer codex monoliths to lectern + zenith skylight shaft
      for (const [mx, mz] of [[-2.1, -5.0], [0.1, -5.2], [2.3, -5.0]]) {
        addCableSpan(g, new Vector3(mx, 3.3, mz + 0.2), new Vector3(cx, 1.35, cz), 0.78, 0.045, darkMetal);
      }
      addLightShaft(g, cx, 2.7, cz, 1.35, 0.78, 4.6, 0x4ad8f8, 0.2);
      addHalo(g, cx, 0.04, cz, 5.4, 0x3ddcff, 0.34);
    } else if (theme.kind === "transit") {
      // Transit Ring: twin sweeping illuminated mag-rail gantry arches + recessed track bed + dispatch kiosk
      const trackBed = makeBox(13.6, 0.06, 2.4, darkMetal, false);
      trackBed.position.set(0, 0.03, cz);
      g.add(trackBed);
      for (const rz of [-0.72, 0.72]) {
        const rail = makeBox(13.4, 0.09, 0.14, steel, true);
        rail.position.set(0, 0.08, cz + rz);
        g.add(rail);
        const strip = makeBox(13.2, 0.035, 0.06, cyanGlow, false);
        strip.position.set(0, 0.13, cz + rz);
        g.add(strip);
      }
      // Twin illuminated gantry arches spanning the track
      for (const gx of [-3.2, 2.8]) {
        for (const gz of [-1.85, 1.85]) {
          const pier = makeBox(0.46, 3.3, 0.46, steel, true);
          pier.position.set(gx, 1.65, cz + gz);
          g.add(pier);
        }
        const span = makeBox(0.52, 0.42, 4.3, darkMetal, true);
        span.position.set(gx, 3.42, cz);
        g.add(span);
        const glowBar = makeBox(0.56, 0.1, 3.9, cyanGlow, false);
        glowBar.position.set(gx, 3.22, cz);
        g.add(glowBar);
      }
      // Dispatch kiosk near North wall
      const kiosk = makeBox(2.2, 1.45, 0.9, slate, true);
      kiosk.position.set(2.8, 0.725, -5.2);
      g.add(kiosk);
      const board = makeBox(1.85, 0.65, 0.08, cyanGlow, false);
      board.position.set(2.8, 1.85, -5.2);
      g.add(board);
      addHalo(g, cx, 0.06, cz, 5.2, 0x3ddcff, 0.3);
    } else if (theme.kind === "foundry") {
      // Foundry Corridor: recessed molten-amber smelter channel + industrial furnace hood + overhead traveling crane + blast baffles
      const channel = makeBox(8.8, 0.12, 1.65, darkMetal, true);
      channel.position.set(cx, 0.06, cz);
      g.add(channel);
      amberGlow.color.setHex(0x9e2806);
      amberGlow.emissive.setHex(0xff4204);
      amberGlow.emissiveIntensity = 1.2;
      const molten = makeBox(8.2, 0.06, 1.05, amberGlow, false);
      molten.position.set(cx, 0.13, cz);
      g.add(molten);
      // Steel walkway bridge crossing molten channel
      const bridge = makeBox(1.6, 0.18, 2.3, steel, true);
      bridge.position.set(cx + 0.6, 0.24, cz);
      g.add(bridge);
      // Massive flared LatheGeometry industrial furnace hood at North-West
      const hood = new Mesh(shared.reactorBell, darkMetal);
      hood.scale.set(1.95, 2.55, 1.95);
      hood.position.set(-4.2, 1.48, -3.4);
      hood.castShadow = true;
      hood.receiveShadow = true;
      g.add(hood);
      const hearthBox = makeBox(2.8, 1.5, 2.1, slate, true);
      hearthBox.position.set(-4.2, 0.75, -3.4);
      g.add(hearthBox);
      const furnaceCore = makeBox(1.8, 0.75, 0.25, amberGlow, false);
      furnaceCore.position.set(-4.2, 0.68, -2.32);
      g.add(furnaceCore);
      // A brass pressure door frames the hot opening. Keep the apron clear.
      for (const radius of [0.81, 0.92]) {
        const rim = new Mesh(shared.torus, brass);
        rim.scale.set(radius, 0.62 * radius, radius);
        rim.position.set(-4.2, 0.68, -2.15);
        g.add(rim);
      }
      for (const side of [-1, 1]) {
        const pipeX = -4.2 + side * 1.17;
        const riser = makeCyl(0.12, 0.12, 2.4, brass, false, true);
        riser.position.set(pipeX, 1.2, -2.28);
        g.add(riser);
        for (const y of [0.2, 1.34, 2.32]) {
          const flange = makeCyl(0.18, 0.18, 0.1, steel, false, true);
          flange.position.set(pipeX, y, -2.28);
          g.add(flange);
        }
        // Guard the long edges while leaving both approaches open.
        const x = cx + 0.6 + side * 0.76;
        for (const dz of [-0.98, 0.98]) {
          const post = makeCyl(0.038, 0.055, 0.72, steel, false, true);
          post.position.set(x, 0.69, cz + dz);
          g.add(post);
        }
        const rail = makeCyl(0.045, 0.045, 2.05, brass, false, true);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(x, 1.05, cz);
        g.add(rail);
      }
      // Overhead traveling gantry crane beam
      const craneRail = makeBox(13.2, 0.28, 0.36, brass, true);
      craneRail.position.set(0, 3.85, cz);
      g.add(craneRail);
      const trolley = makeBox(1.1, 0.45, 0.8, steel, true);
      trolley.position.set(1.2, 3.55, cz);
      g.add(trolley);
      const cable = makeCyl(0.04, 0.04, 1.2, steel, false, false);
      cable.position.set(1.2, 2.8, cz);
      g.add(cable);
      // Heavy blast baffles + draped furnace feeder cables + warm furnace glow shaft
      for (const bx of [1.2, 2.8, 4.4]) {
        const baf = makeBox(0.32, 2.2, 1.25, steel, true);
        baf.position.set(bx, 1.1, -4.6);
        baf.rotation.x = 0.16;
        g.add(baf);
      }
      addCableSpan(g, new Vector3(-HALF_W + 0.3, 3.5, -3.4), new Vector3(-4.2, 2.9, -3.4), 0.45, 0.09, brass);
      addLightShaft(g, -4.2, 1.55, -2.1, 0.85, 1.45, 2.6, 0xff8820, 0.24);
      addHalo(g, cx, 0.16, cz, 7.2, 0xff8820, 0.44);
    } else if (theme.kind === "storage") {
      // Storage District: ribbed pressurized vertical cargo silos + stacked crate bays + overhead loading hoist
      const siloSpecs = [[-5.2, -4.2, 3.9], [-2.8, -4.5, 3.45], [-0.4, -4.4, 3.7], [-5.4, -1.2, 3.15]];
      for (const [sx, sz, sh] of siloSpecs) {
        const silo = makeCyl(0.92, 0.96, sh, steel, false, true);
        silo.position.set(sx, sh * 0.5, sz);
        g.add(silo);
        for (const frac of [0.28, 0.58, 0.86]) {
          const band = new Mesh(shared.torus, darkMetal);
          band.rotation.x = Math.PI / 2;
          band.scale.setScalar(0.98);
          band.position.set(sx, sh * frac, sz);
          g.add(band);
        }
        const cap = new Mesh(shared.oct, amberGlow);
        cap.scale.setScalar(0.24);
        cap.position.set(sx, sh + 0.16, sz);
        g.add(cap);
      }
      // Stacked cargo crate bay with glowing manifest strips
      const crateMat = new MeshStandardMaterial({ color: 0x6e5940, roughness: 0.62, metalness: 0.28 });
      const crates = [[2.8, 0.45, -3.6, 1.5, 0.9, 1.1], [4.5, 0.45, -3.4, 1.3, 0.9, 1.1], [3.5, 1.35, -3.55, 1.4, 0.85, 1.0]];
      for (const [x, y, z, w, h, d] of crates) {
        const c = makeBox(w, h, d, crateMat, true);
        c.position.set(x, y, z);
        g.add(c);
        const strip = makeBox(w * 0.6, 0.08, 0.04, cyanGlow, false);
        strip.position.set(x, y + 0.1, z + d * 0.51);
        g.add(strip);
      }
      // Overhead loading hoist gantry
      for (const hx of [1.6, 5.4]) {
        const post = makeBox(0.26, 3.4, 0.26, brass, true);
        post.position.set(hx, 1.7, -3.5);
        g.add(post);
      }
      const beam = makeBox(4.3, 0.28, 0.42, brass, true);
      beam.position.set(3.5, 3.45, -3.5);
      g.add(beam);
      addHalo(g, 0, 0.03, -2.5, 5.5, 0xe6ad58, 0.24);
    } else if (theme.kind === "vault") {
      // Infrastructure Vault: heavy subterranean blast-door bulkhead + armored conduit manifolds + glowing maintenance pit
      const bulkhead = makeBox(5.2, 3.8, 0.72, darkMetal, true);
      bulkhead.position.set(cx, 1.9, -HALF_D + 0.46);
      g.add(bulkhead);
      const doorDisk = makeCyl(1.42, 1.48, 0.34, steel, false, true);
      doorDisk.rotation.x = Math.PI / 2;
      doorDisk.position.set(cx, 1.9, -HALF_D + 0.86);
      g.add(doorDisk);
      const lockWheel = new Mesh(shared.torus, brass);
      lockWheel.scale.setScalar(0.82);
      lockWheel.position.set(cx, 1.9, -HALF_D + 1.08);
      lockWheel.userData.spinZ = 0.25;
      g.add(lockWheel);
      // Armored West wall coolant/power conduit manifolds
      for (let i = 0; i < 3; i++) {
        const pipe = makeCyl(0.22, 0.22, 8.8, i === 1 ? brass : steel, false, true);
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(-HALF_W + 0.58, 1.15 + i * 0.72, -1.2);
        g.add(pipe);
      }
      // Central recessed maintenance pit with glowing grates
      const pitFrame = makeBox(3.8, 0.12, 2.8, steel, true);
      pitFrame.position.set(cx, 0.06, -0.8);
      g.add(pitFrame);
      for (let i = -2; i <= 2; i++) {
        const bar = makeBox(3.2, 0.04, 0.2, cyanGlow, false);
        bar.position.set(cx, 0.13, -0.8 + i * 0.48);
        g.add(bar);
      }
      addHalo(g, cx, 0.04, -0.8, 5.2, 0x3ddcff, 0.34);
    } else if (theme.kind === "outer") {
      // Outer Works: exposed frontier landing apron + tall articulated derrick crane boom + floodlight stanchions + survey beacon
      const padRing = new Mesh(shared.torusThin, amberGlow);
      padRing.rotation.x = Math.PI / 2;
      padRing.scale.setScalar(2.9);
      padRing.position.set(cx + 0.8, 0.04, cz + 0.8);
      g.add(padRing);
      // Articulated frontier derrick crane
      const mast = makeBox(0.68, 4.1, 0.68, steel, true);
      mast.position.set(-4.5, 2.05, -3.6);
      g.add(mast);
      // Pivot the complete truss about the mast. The spreader hangs over the pad.
      const boom = ironwork(shared.unitBox, craneTruss());
      boom.position.set(-4.5, 0, -3.6);
      boom.rotation.y = -Math.atan2(2.8, 5);
      boom.castShadow = true;
      g.add(boom);
      for (const [radius, y, material] of [[2.72, 0.032, steel], [2.48, 0.058, darkMetal], [1.36, 0.084, slate]]) {
        const plate = makeCyl(radius, radius, 0.04, material, false, true);
        plate.position.set(cx + 0.8, y, cz + 0.8);
        plate.raycast = () => {};
        g.add(plate);
      }
      const indexRing = new Mesh(shared.torusThin, brass);
      indexRing.rotation.x = Math.PI / 2;
      indexRing.scale.setScalar(1.45);
      indexRing.position.set(cx + 0.8, 0.09, cz + 0.8);
      indexRing.raycast = () => {};
      g.add(indexRing);
      const beacon = new Mesh(shared.oct, violetGlow);
      beacon.scale.setScalar(0.46);
      beacon.position.set(-4.5, 4.45, -3.6);
      beacon.userData.spin = 1.15;
      g.add(beacon);
      roomAnimProps.push(beacon);
      // Twin floodlight stanchions
      for (const [fx, fz] of [[4.2, -4.8], [-5.2, 3.2]]) {
        const pole = makeBox(0.22, 3.4, 0.22, darkMetal, true);
        pole.position.set(fx, 1.7, fz);
        g.add(pole);
        const head = makeBox(0.68, 0.28, 0.34, amberGlow, false);
        head.position.set(fx, 3.48, fz);
        head.rotation.x = 0.38;
        g.add(head);
        addHalo(g, fx * 0.65, 0.04, fz * 0.65, 4.2, 0xffaa44, 0.24);
      }
    } else {
      const approach = ironwork(shared.unitBox, gateApproach());
      approach.position.set(cx, 0, -HALF_D);
      g.add(approach);
      // Frontier Gate: monumental twin threshold pylons + illuminated portal lintel opening onto starlit frontier ridges + sensor bollards
      for (const gx of [-2.4, 2.4]) {
        const pylon = makeBox(1.05, 4.35, 1.15, darkMetal, true);
        pylon.position.set(cx + gx, 2.175, -HALF_D + 0.95);
        g.add(pylon);
        const strip = makeBox(0.14, 3.4, 0.22, cyanGlow, false);
        strip.position.set(cx + gx * 0.78, 2.15, -HALF_D + 1.48);
        g.add(strip);
      }
      const lintel = makeBox(6.2, 0.62, 1.25, steel, true);
      lintel.position.set(cx, 4.28, -HALF_D + 0.95);
      g.add(lintel);
      const crest = makeBox(4.4, 0.14, 0.28, amberGlow, false);
      crest.position.set(cx, 4.64, -HALF_D + 1.4);
      g.add(crest);
      // Threshold energy boundary slit
      const slit = makeBox(3.7, 0.05, 0.22, violetGlow, false);
      slit.position.set(cx, 0.04, -HALF_D + 1.05);
      g.add(slit);
      // Distant dark frontier monolith ridge silhouettes outside the North gate
      for (const [rx, rh, rz] of [[-2.0, 2.6, -9.8], [0.2, 3.4, -10.8], [2.4, 2.2, -9.5]]) {
        const ridge = new Mesh(shared.cone, new MeshStandardMaterial({ color: 0x101824, roughness: 0.9, metalness: 0.12 }));
        ridge.scale.set(2.4, rh, 2.0);
        ridge.position.set(rx, rh * 0.35 - 0.6, rz);
        ridge.raycast = () => {};
        g.add(ridge);
      }
      // Approach perimeter sensor bollards
      for (const [bx, bz] of [[-2.6, -2.2], [2.0, -2.2], [-2.6, 0.8], [2.0, 0.8]]) {
        const b = makeBox(0.24, 0.82, 0.24, steel, true);
        b.position.set(bx, 0.41, bz);
        g.add(b);
        const tip = new Mesh(shared.oct, cyanGlow);
        tip.scale.setScalar(0.16);
        tip.position.set(bx, 0.92, bz);
        g.add(tip);
      }
      addCableSpan(g, new Vector3(cx + 2.2, 4.1, -HALF_D + 1.0), new Vector3(5.6, 0.3, -1.6), 0.18, 0.04, steel);
      addCableSpan(g, new Vector3(cx - 2.2, 4.1, -HALF_D + 1.0), new Vector3(-5.8, 0.3, -1.6), 0.18, 0.04, steel);
      addLightShaft(g, cx, 2.1, -HALF_D + 1.05, 1.65, 1.85, 4.0, 0x9b6dff, 0.18);
      addHalo(g, cx, 0.05, -HALF_D + 1.4, 5.4, 0x9b6dff, 0.34);
    }
  }

  /** Clickable Cardinal Exit Portals (`room.exits[]`) placed along matching architectural edges. */
  function buildExitPortals(g, exits) {
    portals.length = 0;
    const byEdge = new Map();
    for (const ex of exits || []) {
      if (!ex || !ex.to_room_id) continue;
      const d = normKey(ex.direction);
      const edge = d === "n" || d === "north" ? "north"
        : d === "s" || d === "south" ? "south"
        : d === "e" || d === "east" ? "east"
        : d === "w" || d === "west" ? "west"
        : d === "down" ? "down"
        : d === "up" ? "up"
        : "east";
      const list = byEdge.get(edge) || [];
      list.push(ex);
      byEdge.set(edge, list);
    }

    const frameMat = new MeshStandardMaterial({ color: 0x263546, roughness: 0.42, metalness: 0.68 });
    const glowMat = new MeshStandardMaterial({ color: 0x9ef2ff, emissive: 0x3ddcff, emissiveIntensity: 1.55, roughness: 0.18 });
    const voidMat = new MeshBasicMaterial({ color: 0x05080f });
    const liftAmber = new MeshStandardMaterial({ color: 0xffd68a, emissive: 0xffa82e, emissiveIntensity: 1.45, roughness: 0.2 });

    for (const [edge, list] of byEdge) {
      list.forEach((ex, idx) => {
        const spread = (idx - (list.length - 1) * 0.5) * 3.4;
        const pg = new Group();
        let px = 0;
        let pz = 0;
        let rotY = 0;
        let chipY = 2.65;
        const isVert = edge === "down" || edge === "up";

        if (edge === "north") {
          px = spread;
          pz = -HALF_D + 0.16;
          rotY = 0;
        } else if (edge === "west") {
          px = -HALF_W + 0.16;
          pz = spread;
          rotY = Math.PI / 2;
        } else if (edge === "south") {
          px = spread;
          pz = HALF_D - 0.52;
          rotY = Math.PI;
          chipY = 1.45;
        } else if (edge === "east") {
          px = HALF_W - 0.52;
          pz = spread;
          rotY = -Math.PI / 2;
          chipY = 1.45;
        } else if (edge === "down") {
          px = 5.45 - idx * 2.4;
          pz = -4.55;
          chipY = 1.65;
        } else {
          px = -5.45 + idx * 2.4;
          pz = 4.55;
          chipY = 2.15;
        }

        pg.position.set(px, 0, pz);
        pg.rotation.y = rotY;
        const markPick = (m) => { m.userData.exitRoomId = ex.to_room_id; return m; };

        if (isVert) {
          // Sculpted subterranean/ascent lift shaft pad
          const pad = markPick(makeCyl(1.02, 1.12, 0.16, frameMat, true, true));
          pad.position.y = 0.08;
          pg.add(pad);
          const ring = markPick(new Mesh(shared.torusThin, edge === "down" ? glowMat : liftAmber));
          ring.rotation.x = Math.PI / 2;
          ring.scale.setScalar(0.95);
          ring.position.y = 0.19;
          pg.add(ring);
          for (const sx of [-0.88, 0.88]) {
            const rail = markPick(makeBox(0.12, edge === "up" ? 1.85 : 1.05, 0.12, frameMat, true));
            rail.position.set(sx, edge === "up" ? 0.92 : 0.52, -0.45);
            pg.add(rail);
          }
          addHalo(pg, 0, 0.04, 0, 2.8, edge === "down" ? 0x3ddcff : 0xffa82e, 0.36);
        } else if (edge === "north" || edge === "west") {
          // Recessed cutaway wall archway portal
          const back = markPick(makeBox(1.52, 2.35, 0.12, voidMat, false));
          back.position.set(0, 1.18, 0.02);
          pg.add(back);
          for (const sx of [-0.86, 0.86]) {
            const jamb = markPick(makeBox(0.24, 2.52, 0.32, frameMat, true));
            jamb.position.set(sx, 1.26, 0.12);
            pg.add(jamb);
            const strip = markPick(makeBox(0.06, 2.26, 0.08, glowMat, false));
            strip.position.set(sx * 0.86, 1.18, 0.28);
            pg.add(strip);
          }
          const top = markPick(makeBox(1.98, 0.24, 0.36, frameMat, true));
          top.position.set(0, 2.52, 0.14);
          pg.add(top);
          const sill = markPick(makeBox(1.65, 0.04, 0.52, glowMat, false));
          sill.position.set(0, 0.025, 0.42);
          pg.add(sill);
          addHalo(pg, 0, 0.03, 0.65, 2.6, 0x3ddcff, 0.32);
        } else {
          // Open cutaway deck edge threshold bollards + glowing chevron pad
          for (const sx of [-0.95, 0.95]) {
            const bol = markPick(makeBox(0.22, 0.96, 0.22, frameMat, true));
            bol.position.set(sx, 0.48, 0);
            pg.add(bol);
            const cap = markPick(makeBox(0.24, 0.1, 0.24, glowMat, false));
            cap.position.set(sx, 1.0, 0);
            pg.add(cap);
          }
          const pad = markPick(makeBox(1.75, 0.05, 0.68, frameMat, false));
          pad.position.set(0, 0.025, 0);
          pg.add(pad);
          const strip = markPick(makeBox(1.48, 0.04, 0.12, glowMat, false));
          strip.position.set(0, 0.055, 0.18);
          pg.add(strip);
          addHalo(pg, 0, 0.03, 0, 2.5, 0x3ddcff, 0.28);
        }

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "room3d-portal";
        // Reserve navigation before ordinary names (28), after the followed resident (38).
        btn.dataset.priority = "32";
        btn.dataset.exitRoomId = ex.to_room_id;
        const dirSpan = document.createElement("span");
        dirSpan.className = "room3d-portal-dir";
        const direction = dirShort(ex.direction);
        const destination = ex.to_room_name || ex.to_room_id;
        dirSpan.textContent = list.length > 1
          ? direction + " · " + destination.split(" ")[0] : direction;
        const destSpan = document.createElement("span");
        destSpan.className = "room3d-portal-dest";
        destSpan.textContent = ` → ${ex.to_room_name || ex.to_room_id}`;
        btn.append(dirSpan, destSpan);
        btn.title = `Step ${ex.direction} into ${ex.to_room_name || ex.to_room_id}`;
        btn.setAttribute("aria-label", direction + destSpan.textContent);
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onNavigateRoom(ex.to_room_id);
        });
        const chip = new CSS2DObject(btn);
        chip.position.set(0, chipY, isVert ? 0 : 0.25);
        pg.add(chip);
        portals.push({ group: pg, edge, destination: ex.to_room_id });

        g.add(pg);
      });
    }
  }

  /** Physical Entity Workstations (`room.entities[]`) with type-specific 3D silhouettes. */
  function buildEntities(g, entities) {
    entityPositions.clear();
    if (!Array.isArray(entities) || !entities.length) return;

    // Curated spacious floor slots around the cutaway deck (clear of centerpiece & portals)
    const slots = [
      [-4.6, 2.2], [4.4, 2.0], [-4.8, -1.6], [4.6, -1.6],
      [-2.0, 4.4], [2.4, 4.3], [5.4, 4.0], [-5.2, 4.5],
      [2.6, -4.4], [-3.2, -4.4],
    ];

    const darkMetal = new MeshStandardMaterial({ color: 0x1f2a37, roughness: 0.48, metalness: 0.62 });
    const steel = new MeshStandardMaterial({ color: 0x4e647a, roughness: 0.36, metalness: 0.64 });
    const brass = new MeshStandardMaterial({ color: 0xb6915c, roughness: 0.35, metalness: 0.72 });
    const cyanGlow = new MeshStandardMaterial({ color: 0xaef4ff, emissive: 0x3ddcff, emissiveIntensity: 1.5, roughness: 0.18 });
    const amberGlow = new MeshStandardMaterial({ color: 0xffdf99, emissive: 0xffa024, emissiveIntensity: 1.55, roughness: 0.18 });
    const violetGlow = new MeshStandardMaterial({ color: 0xdcc4ff, emissive: 0x9b6dff, emissiveIntensity: 1.45, roughness: 0.2 });

    entities.forEach((ent, idx) => {
      if (!ent || !ent.label) return;
      const baseSlot = slots[idx % slots.length];
      const ringShift = Math.floor(idx / slots.length) * 1.1;
      const ex = baseSlot[0] + (ringShift ? Math.cos(idx) * ringShift : 0);
      const ez = baseSlot[1] + (ringShift ? Math.sin(idx) * ringShift : 0);

      const eg = new Group();
      eg.position.set(ex, 0, ez);
      const isSel = selectedEntity && normKey(selectedEntity) === normKey(ent.label);
      const condBand = typeof ent.condition_band === "string" ? ent.condition_band.toLowerCase() : "";
      const isFailed = condBand === "failed";
      const isDegraded = condBand === "degraded";
      const isInProgress = ent.in_progress === true;
      const isUnclaimed = ent.unclaimed === true;
      const isScar = ent.scar === true;
      const pick = (m) => { m.userData.entityLabel = ent.label; return m; };

      // Stepped workstation floor pad
      const pad = pick(makeBox(1.56, 0.1, 1.36, darkMetal, true));
      pad.position.y = 0.05;
      eg.add(pad);
      const trimHex = isSel
        ? 0xffb020
        : isScar
          ? 0x9b6dff
          : isFailed
            ? 0xff4d2e
            : isDegraded || isInProgress
              ? 0xffb020
              : isUnclaimed
                ? 0x6b7c8f
                : 0x3ddcff;
      const trim = pick(new Mesh(shared.ring, new MeshBasicMaterial({
        color: trimHex,
        transparent: true,
        opacity: isSel ? 0.88 : (isFailed || isDegraded || isScar) ? 0.68 : 0.36,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      })));
      trim.rotation.x = -Math.PI / 2;
      trim.position.y = 0.11;
      trim.scale.setScalar(0.86);
      eg.add(trim);

      const etype = normKey(ent.entity_type);
      const elabel = normKey(ent.label);
      let labelY = 1.58;

      if (elabel.includes("cache") || elabel.includes("salvage") || elabel.includes("node") || etype === "node") {
        // Salvage Cache / Mineral Node: rugged crate pallet + luminous crystalline cluster
        const pallet = pick(makeBox(1.12, 0.26, 0.92, brass, true));
        pallet.position.y = 0.23;
        eg.add(pallet);
        for (const [cx, cy, cz, sc, rx, rz] of [[-0.22, 0.62, 0.06, 0.42, 0.2, -0.24], [0.16, 0.72, -0.08, 0.52, -0.18, 0.18], [0.02, 0.56, 0.24, 0.34, 0.32, 0.1]]) {
          const cry = pick(new Mesh(shared.oct, cyanGlow));
          cry.scale.set(sc * 0.58, sc * 1.45, sc * 0.58);
          cry.position.set(cx, cy, cz);
          cry.rotation.set(rx, cx * 2, rz);
          cry.castShadow = true;
          eg.add(cry);
        }
        addHalo(eg, 0, 0.12, 0, 2.2, 0x3ddcff, 0.3);
      } else if (elabel.includes("generator") || elabel.includes("turbine") || elabel.includes("power") || elabel.includes("furnace")) {
        // Auxiliary Generator / Power Rig
        const tank = pick(makeCyl(0.46, 0.5, 1.05, steel, true, true));
        tank.position.y = 0.62;
        eg.add(tank);
        const coil = pick(new Mesh(shared.torus, amberGlow));
        coil.rotation.x = Math.PI / 2;
        coil.scale.setScalar(0.56);
        coil.position.y = 0.76;
        eg.add(coil);
        const cap = pick(makeCyl(0.32, 0.42, 0.28, darkMetal, true, true));
        cap.position.y = 1.24;
        eg.add(cap);
        labelY = 1.75;
        addHalo(eg, 0, 0.12, 0, 2.2, 0xffa024, 0.32);
      } else if (elabel.includes("relay") || elabel.includes("comm") || elabel.includes("beacon") || elabel.includes("antenna")) {
        // Relay Transceiver Console
        const body = pick(makeBox(0.82, 0.88, 0.64, steel, true));
        body.position.y = 0.54;
        eg.add(body);
        const mast = pick(makeCyl(0.06, 0.08, 0.82, brass, false, true));
        mast.position.set(0, 1.32, -0.1);
        eg.add(mast);
        const dish = pick(new Mesh(shared.dish, cyanGlow));
        dish.scale.setScalar(0.42);
        dish.position.set(0, 1.72, -0.1);
        dish.rotation.z = 0.55;
        dish.userData.spin = 0.85;
        eg.add(dish);
        roomAnimProps.push(dish);
        labelY = 2.05;
      } else if (etype === "monument" || elabel.includes("memorial")) {
        // RFC-0137: Permanent Civic Commemorative Stele
        const base = pick(makeCyl(0.48, 0.62, 0.36, darkMetal, true, true));
        base.position.y = 0.24;
        eg.add(base);
        const stele = pick(makeBox(0.56, 1.56, 0.28, brass, true));
        stele.position.y = 1.18;
        eg.add(stele);
        const crest = pick(new Mesh(shared.oct, amberGlow));
        crest.scale.set(0.24, 0.42, 0.24);
        crest.position.y = 2.18;
        crest.userData.spin = 0.6;
        eg.add(crest);
        roomAnimProps.push(crest);
        labelY = 2.52;
        addHalo(eg, 0, 0.12, 0, 2.5, 0xffc44d, 0.38);
      } else if (elabel.includes("codex") || elabel.includes("ruin") || elabel.includes("obelisk") || etype === "ruin") {
        // Ruin / Codex Monolith Stack
        const slab = pick(makeBox(0.76, 1.48, 0.36, darkMetal, true));
        slab.position.y = 0.84;
        slab.rotation.z = elabel.includes("ruin") ? 0.12 : 0;
        eg.add(slab);
        const rune = pick(makeBox(0.09, 1.05, 0.4, elabel.includes("ruin") ? violetGlow : cyanGlow, false));
        rune.position.y = 0.86;
        rune.rotation.z = slab.rotation.z;
        eg.add(rune);
        labelY = 1.92;
      } else if (elabel.includes("storage") || elabel.includes("crate") || elabel.includes("bay") || elabel.includes("depot")) {
        // Pressurized Storage Locker
        const c1 = pick(makeBox(0.92, 0.62, 0.72, steel, true));
        c1.position.set(-0.1, 0.41, 0);
        eg.add(c1);
        const c2 = pick(makeBox(0.68, 0.46, 0.58, brass, true));
        c2.position.set(0.06, 0.95, -0.02);
        c2.rotation.y = 0.15;
        eg.add(c2);
        const tag = pick(makeBox(0.45, 0.08, 0.04, cyanGlow, false));
        tag.position.set(-0.1, 0.52, 0.37);
        eg.add(tag);
      } else if (etype === "workshop" || elabel.includes("workshop") || elabel.includes("bench")) {
        // Artisan Workbench + Anvil + Back Tool Rack + Task Lamp Light Cone
        const bench = pick(makeBox(1.24, 0.66, 0.7, darkMetal, true));
        bench.position.y = 0.43;
        eg.add(bench);
        const topRim = pick(makeBox(1.28, 0.06, 0.74, brass, false));
        topRim.position.y = 0.78;
        eg.add(topRim);
        const anvil = pick(makeBox(0.38, 0.22, 0.24, steel, true));
        anvil.position.set(0.24, 0.92, 0.04);
        eg.add(anvil);
        const rack = pick(makeBox(0.92, 0.52, 0.06, steel, true));
        rack.position.set(0.06, 1.08, -0.32);
        eg.add(rack);
        const arm = pick(makeBox(0.08, 0.74, 0.08, brass, true));
        arm.position.set(-0.48, 1.08, -0.22);
        eg.add(arm);
        const lamp = pick(makeBox(0.36, 0.08, 0.18, amberGlow, false));
        lamp.position.set(-0.28, 1.42, -0.14);
        eg.add(lamp);
        addLightShaft(eg, -0.22, 1.04, -0.08, 0.14, 0.46, 0.74, 0xffb038, 0.24);
      } else if (etype === "barter_stall" || elabel.includes("barter") || elabel.includes("stall")) {
        // Stocked Obsidian-Amber Barter Kiosk (RFC-0140 / RFC-0144) with goods canisters & acid-lime trade holo
        const counter = pick(makeBox(1.36, 0.72, 0.78, darkMetal, true));
        counter.position.y = 0.46;
        eg.add(counter);
        const trim = pick(makeBox(1.4, 0.08, 0.82, brass, false));
        trim.position.y = 0.84;
        eg.add(trim);
        // Stocked goods: twin power-cell canisters + ore crate + emerald-lime open-trade ledger holo
        for (const cx0 of [-0.42, -0.22]) {
          const cell = pick(makeCyl(0.075, 0.075, 0.24, cyanGlow, false, false));
          cell.position.set(cx0, 1.0, 0.12);
          eg.add(cell);
        }
        const crate = pick(makeBox(0.32, 0.2, 0.24, steel, true));
        crate.position.set(0.36, 0.98, 0.1);
        eg.add(crate);
        const tradeMat = new MeshStandardMaterial({ color: 0xe6ff99, emissive: 0xc6ff3d, emissiveIntensity: 1.5, roughness: 0.18 });
        const ledger = pick(new Mesh(shared.oct, tradeMat));
        ledger.scale.set(0.16, 0.24, 0.16);
        ledger.position.set(0.02, 1.18, 0.02);
        ledger.userData.spin = 0.8;
        eg.add(ledger);
        roomAnimProps.push(ledger);
        const postL = pick(makeBox(0.08, 0.98, 0.08, brass, true));
        postL.position.set(-0.58, 1.33, -0.28);
        eg.add(postL);
        const postR = pick(makeBox(0.08, 0.98, 0.08, brass, true));
        postR.position.set(0.58, 1.33, -0.28);
        eg.add(postR);
        const canopy = pick(makeBox(1.42, 0.12, 0.78, amberGlow, false));
        canopy.position.set(0, 1.84, -0.02);
        canopy.rotation.x = 0.12;
        eg.add(canopy);
        addHalo(eg, 0, 0.12, 0.08, 2.4, 0xc6ff3d, 0.2);
      } else {
        // Default Infrastructure / Annex / Charter Plinth
        const col = pick(makeBox(0.76, 0.96, 0.64, steel, true));
        col.position.y = 0.58;
        eg.add(col);
        const screen = pick(makeBox(0.64, 0.36, 0.08, cyanGlow, false));
        screen.position.set(0, 1.18, 0.05);
        screen.rotation.x = -0.26;
        eg.add(screen);
      }

      // M4: Band-redacted public state indicators on workstation (condition_band, in_progress, scar, unclaimed).
      if (isFailed) {
        eg.rotation.z = 0.07;
        const failBeacon = pick(new Mesh(shared.oct, new MeshStandardMaterial({
          color: 0xffa694, emissive: 0xff4d2e, emissiveIntensity: 1.8, roughness: 0.2,
        })));
        failBeacon.scale.set(0.16, 0.28, 0.16);
        failBeacon.position.set(0.54, 1.15, 0.42);
        eg.add(failBeacon);
        addHalo(eg, 0, 0.13, 0, 2.2, 0xff4d2e, 0.34);
      } else if (isDegraded) {
        const warnBeacon = pick(new Mesh(shared.oct, amberGlow));
        warnBeacon.scale.set(0.14, 0.22, 0.14);
        warnBeacon.position.set(0.54, 1.1, 0.42);
        eg.add(warnBeacon);
      }
      if (isInProgress) {
        // Lightweight construction scaffold frame around in-progress works
        const scaffMat = new MeshStandardMaterial({ color: 0xffc864, emissive: 0xffb020, emissiveIntensity: 0.45, roughness: 0.45 });
        for (const [sx, sz] of [[-0.68, -0.58], [0.68, -0.58], [-0.68, 0.58], [0.68, 0.58]]) {
          const post = pick(makeBox(0.05, 1.38, 0.05, scaffMat, false));
          post.position.set(sx, 0.74, sz);
          eg.add(post);
        }
      }
      if (isScar) {
        eg.rotation.z = -0.09;
        addHalo(eg, 0, 0.13, 0, 2.3, 0x9b6dff, 0.34);
      }

      const statusBits = [];
      if (condBand === "ok" || condBand === "degraded" || condBand === "failed") statusBits.push(condBand);
      if (isInProgress) statusBits.push("in progress");
      if (isUnclaimed) statusBits.push("unclaimed");
      if (isScar) statusBits.push("scar");

      const tagEl = document.createElement("button");
      tagEl.type = "button";
      tagEl.className = "room3d-entity"
        + (isSel ? " is-selected" : "")
        + (isFailed ? " is-failed" : isDegraded ? " is-degraded" : "")
        + (isScar ? " is-scar" : "");
      tagEl.dataset.priority = isSel ? "24" : (isFailed || isDegraded || isInProgress ? "14" : "10");
      tagEl.dataset.entityLabel = ent.label;
      const caption = ent.displayCount > 1 ? `${ent.label} × ${ent.displayCount}` : ent.label;
      tagEl.textContent = statusBits.length ? `${caption} [${statusBits.join(" · ")}]` : caption;
      tagEl.title = statusBits.length
        ? `${ent.label} (${ent.entity_type || "workstation"} · ${statusBits.join(", ")})`
        : `${ent.label} (${ent.entity_type || "workstation"})`;
      tagEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onSelectEntity(ent.label);
      });
      const obj = new CSS2DObject(tagEl);
      obj.position.set(0, labelY, 0);
      eg.add(obj);

      g.add(eg);
      entityPositions.set(normKey(ent.label), { x: ex, z: ez, label: ent.label, group: eg, labelObject: obj, trimMat: trim.material, isSel, tagEl });
    });
  }

  function alignAuthoredWorkstations() {
    furniture.length = 0;
    if (!roomVisual) return;
    authoredRoom.updateMatrixWorld(true);
    // A model can position a disclosed route, but cannot create one.
    const anchors = [];
    roomVisual.root.traverse(node => {
      if (node.userData.semantic === "public exit") anchors.push(node);
    });
    for (const { group, edge, destination } of portals) {
      const matching = anchors.filter(node => node.userData.direction === edge &&
        node.userData.targetRoomId === destination);
      if (matching.length !== 1) continue;
      matching[0].getWorldPosition(group.position);
      if (currentRoomId === "room.transit-ring" && edge === "west") {
        for (const child of group.children) if (child.isCSS2DObject) child.position.set(0, 0.32, 0);
      }
      // Retain our public chip and hit targets. The GLB supplies the doorway.
      for (const child of group.children) child.visible = !!child.isCSS2DObject;
      if (edge === "up" || edge === "down") furniture.push(group.position.clone());
    }
    // Furniture exists even when the public snapshot omits its interactive entity.
    const active = new Set(Array.from(entityPositions.values(), e => normKey(e.label)));
    roomVisual.root.traverse(node => {
      const key = authoredStation(node);
      if (currentRoomId === "room.relay-quarter" && key === "workstationfield encoder") {
        const bench = node.getWorldPosition(new Vector3());
        furniture.push({ x: bench.x - 0.92, z: bench.z + 0.62, clearance: 1.19 });
      }
      if (currentRoomId === "room.storage-district" && key === "workstationdispatch") {
        const bench = node.getWorldPosition(new Vector3());
        furniture.push({ x: bench.x, z: bench.z - 1.06, clearance: 1.4 });
      }
      if (key.startsWith("workstation") && !active.has(key.slice("workstation".length))) {
        furniture.push(node.getWorldPosition(new Vector3()));
      }
    });
    for (const entity of entityPositions.values()) {
      const name = normKey(entity.label);
      let anchor;
      roomVisual.root.traverse(node => {
        const key = authoredStation(node);
        if (key === `workstation${name}`) anchor = node;
        if (currentRoomId === "room.foundry-corridor" && name === "dynamo" && key === "mechanismdynamo") {
          entity.face = node.getWorldPosition(new Vector3());
        }
      });
      if (!anchor) continue;
      entity.inspectionFace = inspectionFace(currentRoomId, name, roomVisual.root.scale);
      const point = anchor.getWorldPosition(new Vector3());
      entity.x = entity.face?.x ?? point.x;
      entity.z = entity.face?.z ?? point.z;
      if (entity.face) entity.serviceSpot = [entity.x + 0.23, entity.z + 0.86];
      else if (entity.inspectionFace?.survey) entity.serviceSpot = [point.x - 0.21, point.z - 0.13];
      else entity.serviceSpot = boardingSpot(currentRoomId, name, point);
      entity.group.position.set(point.x, point.y, point.z);
      for (const child of entity.group.children) child.visible = child === entity.labelObject;
    }
  }

  /** Architectural Wall Trace Plaques (`room.traces[]`, up to 4) mounted along North & West cutaway walls. */
  function buildTracePlaques(g, traces) {
    if (!Array.isArray(traces) || !traces.length) return;
    const plaqueSlots = [
      { x: -5.1, y: 2.65, z: -HALF_D + 0.16, rotY: 0 },
      { x: -HALF_W + 0.16, y: 2.65, z: -3.6, rotY: Math.PI / 2 },
      { x: 5.9, y: 2.65, z: -HALF_D + 0.16, rotY: 0 },
      { x: -HALF_W + 0.16, y: 2.65, z: 3.4, rotY: Math.PI / 2 },
    ];
    const plateMat = new MeshStandardMaterial({ color: 0x1a232e, roughness: 0.42, metalness: 0.66 });

    traces.slice(0, 4).forEach((raw, idx) => {
      const text = typeof raw === "string" ? raw : String(raw && (raw.text || raw.line || raw.summary) || "").trim();
      if (!text) return;
      const kind = typeof raw === "object" && raw && raw.kind ? String(raw.kind) : "notice";
      const slot = plaqueSlots[idx % plaqueSlots.length];
      const trimHex = kind === "scar" ? 0x9b6dff : kind === "construction" ? 0xffb020 : 0xd4b68a;
      const trimMat = new MeshStandardMaterial({
        color: trimHex, emissive: trimHex, emissiveIntensity: 0.95, roughness: 0.24,
      });

      const pg = new Group();
      pg.position.set(slot.x, slot.y, slot.z);
      pg.rotation.y = slot.rotY;

      const backing = makeBox(1.86, 0.92, 0.1, plateMat, true);
      pg.add(backing);
      const border = makeBox(1.94, 0.98, 0.06, trimMat, false);
      border.position.z = -0.02;
      pg.add(border);
      // Etched luminous inscription bars on the 3D plaque
      for (let i = 0; i < 3; i++) {
        const line = makeBox(1.38 - i * 0.24, 0.06, 0.12, trimMat, false);
        line.position.set(-i * 0.1, 0.2 - i * 0.2, 0.02);
        pg.add(line);
      }

      const chip = document.createElement("div");
      chip.className = "room3d-trace";
      chip.dataset.kind = kind;
      chip.dataset.priority = "6";
      chip.title = text;
      chip.textContent = text.length > 56 ? text.slice(0, 54).trimEnd() + "…" : text;
      const obj = new CSS2DObject(chip);
      obj.position.set(0, 0.72, 0.12);
      pg.add(obj);

      g.add(pg);
    });
  }

  /**
   * RFC-0136: Band-redacted Deep Time & Culture architectural markers inside the 3D Room Cutaway.
   * Renders physical floor scar fissures (obsidian-violet when fossilized), hovering lore obelisk,
   * and warm maintenance tradition hearth rings (split gold/violet on schism).
   */
  function buildDeepTimeProps(g, room, bands) {
    // 1. Scar fissures on floor deck when room bears a public scar band
    if (bands.scar) {
      const fossil = room && room.scar_fossilized === true;
      const crackHex = fossil ? 0x9b6dff : bands.scar === "deep" ? 0xff5a2a : 0xff9a34;
      const crackMat = new MeshStandardMaterial({
        color: crackHex,
        emissive: crackHex,
        emissiveIntensity: bands.scar === "deep" ? 1.5 : bands.scar === "marked" ? 1.05 : 0.65,
        roughness: 0.25,
        metalness: 0.3,
      });
      const count = bands.scar === "deep" ? 4 : bands.scar === "marked" ? 3 : 2;
      const fissures = [
        [-3.4, 0.03, 3.6, 1.9, 0.12, 0.42],
        [-2.7, 0.03, 3.9, 1.25, 0.09, -0.55],
        [3.1, 0.03, 3.5, 1.65, 0.11, -0.35],
        [2.4, 0.03, 3.8, 1.1, 0.08, 0.62],
      ];
      for (let i = 0; i < count; i++) {
        const [fx, fy, fz, len, wid, rot] = fissures[i];
        const seg = makeBox(len, 0.035, wid, crackMat, false);
        seg.position.set(fx, fy, fz);
        seg.rotation.y = rot;
        g.add(seg);
        if (fossil) {
          const shard = new Mesh(shared.oct, crackMat);
          shard.scale.set(0.14, 0.38, 0.14);
          shard.position.set(fx, 0.2, fz);
          shard.rotation.z = rot * 0.4;
          g.add(shard);
        }
      }
      addHalo(g, -3.0, 0.04, 3.75, 2.5, crackHex, bands.scar === "deep" ? 0.34 : 0.22);
    }

    // 2. Lore Attractor Resonator Obelisk (forming vs crystallized)
    if (room && room.lore_state) {
      const crystal = room.lore_state === "crystallized";
      const loreHex = crystal ? 0x56f0ff : 0xb18cff;
      const lg = new Group();
      lg.position.set(5.4, 0, -4.4);
      const plinth = makeCyl(0.42, 0.56, 0.42, new MeshStandardMaterial({ color: 0x1c2633, roughness: 0.4, metalness: 0.68 }), true, true);
      plinth.position.y = 0.21;
      lg.add(plinth);
      const crystalMat = new MeshStandardMaterial({
        color: 0xeaf8ff,
        emissive: loreHex,
        emissiveIntensity: crystal ? 1.85 : 1.1,
        roughness: 0.16,
        metalness: 0.35,
      });
      const obelisk = new Mesh(shared.oct, crystalMat);
      obelisk.scale.set(0.32, crystal ? 0.88 : 0.62, 0.32);
      obelisk.position.y = 1.28;
      obelisk.userData.spin = crystal ? 0.85 : 0.42;
      obelisk.userData.bobY = 1.28;
      lg.add(obelisk);
      roomAnimProps.push(obelisk);
      const orbitRing = new Mesh(shared.torusThin, crystalMat);
      orbitRing.scale.setScalar(0.68);
      orbitRing.position.y = 1.28;
      orbitRing.rotation.set(0.85, 0.3, 0);
      orbitRing.userData.spin = -0.65;
      lg.add(orbitRing);
      roomAnimProps.push(orbitRing);
      addHalo(lg, 0, 0.05, 0, 2.4, loreHex, crystal ? 0.36 : 0.22);
      if (room.lore_label) {
        const chip = document.createElement("div");
        chip.className = "room3d-trace is-scar";
        chip.dataset.priority = "6";
        chip.textContent = `${crystal ? "Lore: " : "Forming lore: "}${String(room.lore_label).slice(0, 32)}`;
        const obj = new CSS2DObject(chip);
        obj.position.set(0, 2.15, 0);
        lg.add(obj);
      }
      g.add(lg);
    }

    // 3. Maintenance Tradition Hearth Ring (split gold + violet on schism)
    if (room && room.tradition_status && room.tradition_status !== "DORMANT") {
      const tradHex = room.tradition_inherited ? 0xffd268 : 0xffaa38;
      const tradRing = new Mesh(
        shared.ring,
        new MeshBasicMaterial({
          color: tradHex,
          transparent: true,
          opacity: room.tradition_status === "CUSTOM" ? 0.24 : 0.42,
          blending: AdditiveBlending,
          depthWrite: false,
          side: DoubleSide,
        }),
      );
      tradRing.rotation.x = -Math.PI / 2;
      tradRing.position.set(0, 0.032, -0.4);
      tradRing.scale.setScalar(3.35);
      tradRing.raycast = () => {};
      g.add(tradRing);
      if (room.tradition_schism) {
        const schismRing = new Mesh(
          shared.ring,
          new MeshBasicMaterial({
            color: 0x9b6dff,
            transparent: true,
            opacity: 0.36,
            blending: AdditiveBlending,
            depthWrite: false,
            side: DoubleSide,
          }),
        );
        schismRing.rotation.x = -Math.PI / 2;
        schismRing.position.set(0, 0.036, -0.4);
        schismRing.scale.setScalar(3.62);
        schismRing.raycast = () => {};
        g.add(schismRing);
      }
    }
  }

  /**
   * Expressive hero-table.jpg-inspired miniature automaton rigs (6 role-matched archetypes).
   *   0: Hooded Archivist (tapered cloak + deep cowl + twin glowing eyes + floating ledger tablet)
   *   1: CRT-Headed Operator (layered industrial coat + glowing CRT monitor head + shoulder lamp)
   *   2: Lantern Custodian (armored tunic + visored helm + warm glowing lantern staff)
   *   3: Relay Surveyor (sleek recon chassis + domed optical head + dual antenna fins)
   *   4: Civic Envoy / Founder-Speaker (ceremonial brass mantle + radiant crest halo + charter scroll)
   *   5: Quartermaster Factor (strapped cargo harness + brass balance-lantern + rugged visored helm)
   */
  function roleArchetype(kind) {
    // The civic profile covers founder and speaker handles in both views.
    return { archivist: 0, operator: 1, custodian: 2, surveyor: 3, civic: 4, quartermaster: 5 }[kind];
  }

  function buildAutomatonRig(handle, isFollowed) {
    const accent = agentAccent(handle);
    const kind = overviewRoleKind(handle);
    const arch = roleArchetype(kind);
    const root = new Group();
    const cloakColor = new Color(0x1e2834).lerp(new Color(accent), 0.36);

    const pick = (m) => { if (handle) m.userData.agentHandle = handle; return m; };

    // Glowing ground accent halo ring
    const ringMat = new MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: isFollowed ? 0.86 : 0.62,
      toneMapped: false,
      depthWrite: false,
      side: DoubleSide,
    });
    const groundRing = new Mesh(shared.residentRing, ringMat);
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.y = markerHeight(roomTheme(currentRoomId).kind);
    groundRing.scale.setScalar(isFollowed ? 0.66 : 0.54);
    groundRing.raycast = () => {};
    root.add(groundRing);

    // Anchor the shared boot and shoulder assembly independently of torso motion.
    const frame = pick(ironwork(shared.unitBox, automatonFrame(kind, true), true));
    frame.scale.setScalar(1.68);
    frame.castShadow = true;
    root.add(frame);

    const bodyGroup = new Group();
    bodyGroup.position.y = 0.09;
    root.add(bodyGroup);

    const cloakMat = applyRimGlow(new MeshStandardMaterial({
      color: cloakColor,
      emissive: accent,
      emissiveIntensity: isFollowed ? 0.3 : 0.14,
      roughness: 0.4,
      metalness: 0.4,
    }), accent, isFollowed ? 0.48 : 0.32, 2.6);
    const trimMat = new MeshStandardMaterial({ color: 0x4b5f74, roughness: 0.38, metalness: 0.66 });
    const brassMat = new MeshStandardMaterial({ color: 0xb69058, roughness: 0.34, metalness: 0.74 });
    const glowMat = new MeshStandardMaterial({
      color: 0xf4fbff,
      emissive: accent,
      emissiveIntensity: isFollowed ? 2.1 : 1.55,
      roughness: 0.14,
      metalness: 0.25,
    });
    const darkVisor = new MeshStandardMaterial({ color: 0x0b1118, roughness: 0.22, metalness: 0.75 });

    const headGroup = new Group();
    let floatProp = null;

    if (arch === 0) {
      // Archetype 0: Hooded Archivist
      const robe = pick(new Mesh(shared.cylTaper, cloakMat));
      robe.scale.set(0.57, 0.43, 0.55);
      robe.position.y = 0.61;
      robe.castShadow = true;
      robe.receiveShadow = true;
      bodyGroup.add(robe);

      const shawl = pick(makeCyl(0.32, 0.42, 0.24, trimMat, true, true));
      shawl.position.y = 0.82;
      bodyGroup.add(shawl);

      headGroup.position.y = 1.06;
      const cowl = pick(new Mesh(shared.cone, cloakMat));
      cowl.scale.set(0.56, 0.52, 0.58);
      cowl.position.set(0, 0.14, -0.02);
      cowl.castShadow = true;
      headGroup.add(cowl);
      const faceShadow = pick(makeBox(0.24, 0.22, 0.2, darkVisor, false));
      faceShadow.position.set(0, 0.04, 0.08);
      headGroup.add(faceShadow);
      for (const ex of [-0.06, 0.06]) {
        const eye = new Mesh(shared.sphere, glowMat);
        eye.scale.setScalar(0.055);
        eye.position.set(ex, 0.05, 0.19);
        headGroup.add(eye);
      }
      bodyGroup.add(headGroup);

      // Floating holographic ledger tablet
      floatProp = new Group();
      floatProp.position.set(0.38, 0.82, 0.26);
      floatProp.userData.baseY = 0.82;
      const tab = makeBox(0.28, 0.34, 0.04, glowMat, false);
      tab.rotation.set(-0.22, -0.35, 0.08);
      floatProp.add(tab);
      bodyGroup.add(floatProp);
    } else if (arch === 1) {
      // Archetype 1: CRT-Headed Operator (direct hero-table.jpg homage!)
      const coat = pick(makeBox(0.41, 0.36, 0.31, cloakMat, true));
      coat.position.y = 0.61;
      bodyGroup.add(coat);
      const pack = pick(makeBox(0.38, 0.48, 0.22, trimMat, true));
      pack.position.set(0, 0.56, -0.26);
      bodyGroup.add(pack);
      // Warm amber shoulder work-lamp
      const lamp = new Mesh(shared.sphere, new MeshStandardMaterial({
        color: 0xffe4a0, emissive: 0xffa82e, emissiveIntensity: 1.9, roughness: 0.18,
      }));
      lamp.scale.setScalar(0.14);
      lamp.position.set(0.32, 0.88, 0.08);
      bodyGroup.add(lamp);

      // Boxy CRT monitor head with glowing screen face
      headGroup.position.y = 1.06;
      const casing = pick(makeBox(0.48, 0.4, 0.42, trimMat, true));
      casing.position.y = 0.04;
      headGroup.add(casing);
      const bezel = pick(makeBox(0.4, 0.31, 0.06, darkVisor, false));
      bezel.position.set(0, 0.04, 0.2);
      headGroup.add(bezel);
      const screen = pick(makeBox(0.34, 0.24, 0.04, glowMat, false));
      screen.position.set(0, 0.04, 0.22);
      headGroup.add(screen);
      for (const ex of [-0.075, 0.075]) {
        const mark = makeBox(0.045, 0.065, 0.02, darkVisor, false);
        mark.position.set(ex, 0.06, 0.242);
        headGroup.add(mark);
      }
      const ant = makeCyl(0.018, 0.025, 0.28, brassMat, false, false);
      ant.position.set(-0.18, 0.34, -0.04);
      ant.rotation.z = 0.18;
      headGroup.add(ant);
      bodyGroup.add(headGroup);
    } else if (arch === 2) {
      // Archetype 2: Lantern Custodian
      const tunic = pick(new Mesh(shared.cylTaper, cloakMat));
      tunic.scale.set(0.54, 0.39, 0.48);
      tunic.position.y = 0.61;
      tunic.castShadow = true;
      bodyGroup.add(tunic);
      for (const sx of [-0.34, 0.34]) {
        const paul = pick(makeBox(0.18, 0.16, 0.28, brassMat, true));
        paul.position.set(sx, 0.8, 0);
        bodyGroup.add(paul);
      }
      headGroup.position.y = 1.06;
      const helm = pick(makeCyl(0.21, 0.23, 0.36, trimMat, false, true));
      helm.position.y = 0.04;
      headGroup.add(helm);
      const visor = pick(makeBox(0.32, 0.09, 0.14, glowMat, false));
      visor.position.set(0, 0.06, 0.16);
      headGroup.add(visor);
      bodyGroup.add(headGroup);

      // Tall brass custodian lantern staff
      floatProp = new Group();
      floatProp.position.set(0.44, 0, 0.16);
      floatProp.userData.baseY = 0;
      const staff = makeCyl(0.032, 0.036, 1.56, brassMat, false, true);
      staff.position.y = 0.78;
      floatProp.add(staff);
      const lantern = new Mesh(shared.oct, new MeshStandardMaterial({
        color: 0xffe49c, emissive: 0xffa62e, emissiveIntensity: 2.0, roughness: 0.15,
      }));
      lantern.scale.set(0.18, 0.26, 0.18);
      lantern.position.set(0, 1.52, 0.08);
      floatProp.add(lantern);
      bodyGroup.add(floatProp);
    } else if (arch === 3) {
      // Archetype 3: Relay Surveyor
      const chassis = pick(new Mesh(shared.cylTaper, cloakMat));
      chassis.scale.set(0.51, 0.39, 0.48);
      chassis.position.y = 0.61;
      chassis.castShadow = true;
      bodyGroup.add(chassis);
      const core = new Mesh(shared.oct, glowMat);
      core.scale.set(0.16, 0.22, 0.12);
      core.position.set(0, 0.62, 0.24);
      bodyGroup.add(core);
      const pack = makeBox(0.34, 0.44, 0.22, trimMat, true);
      pack.position.set(0, 0.58, -0.24);
      bodyGroup.add(pack);

      headGroup.position.y = 1.04;
      const dome = pick(new Mesh(shared.sphere, trimMat));
      dome.scale.set(0.4, 0.38, 0.42);
      dome.position.y = 0.05;
      dome.castShadow = true;
      headGroup.add(dome);
      const lens = new Mesh(shared.sphere, glowMat);
      lens.scale.set(0.16, 0.14, 0.12);
      lens.position.set(0, 0.05, 0.18);
      headGroup.add(lens);
      // Dual swept sensor antenna fins
      for (const sx of [-0.18, 0.18]) {
        const fin = makeBox(0.04, 0.34, 0.12, brassMat, false);
        fin.position.set(sx, 0.24, -0.1);
        fin.rotation.set(-0.42, 0, sx < 0 ? 0.24 : -0.24);
        headGroup.add(fin);
      }
      bodyGroup.add(headGroup);
    } else if (arch === 4) {
      // Archetype 4: Civic Envoy (Founder / Speaker) — ceremonial brass mantle + radiant crest + charter scroll
      const robe = pick(new Mesh(shared.cylTaper, cloakMat));
      robe.scale.set(0.59, 0.44, 0.54);
      robe.position.y = 0.61;
      robe.castShadow = true;
      bodyGroup.add(robe);
      const mantle = pick(new Mesh(shared.torus, brassMat));
      mantle.rotation.x = Math.PI / 2;
      mantle.scale.setScalar(0.36);
      mantle.position.y = 0.86;
      bodyGroup.add(mantle);
      const sash = makeBox(0.14, 0.62, 0.04, brassMat, false);
      sash.position.set(0, 0.48, 0.29);
      bodyGroup.add(sash);

      headGroup.position.y = 1.08;
      const helm = pick(new Mesh(shared.sphere, trimMat));
      helm.scale.set(0.38, 0.42, 0.38);
      helm.position.y = 0.05;
      helm.castShadow = true;
      headGroup.add(helm);
      const brow = makeBox(0.3, 0.08, 0.12, glowMat, false);
      brow.position.set(0, 0.08, 0.16);
      headGroup.add(brow);
      const crest = new Mesh(shared.torusThin, brassMat);
      crest.scale.setScalar(0.3);
      crest.position.set(0, 0.14, -0.06);
      headGroup.add(crest);
      bodyGroup.add(headGroup);

      // Orbiting luminous charter scroll
      floatProp = new Group();
      floatProp.position.set(-0.4, 0.84, 0.22);
      floatProp.userData.baseY = 0.84;
      const scroll = makeCyl(0.055, 0.055, 0.36, glowMat, false, false);
      scroll.rotation.z = 0.38;
      floatProp.add(scroll);
      bodyGroup.add(floatProp);
    } else {
      // Archetype 5: Quartermaster Factor — strapped cargo rig + warm headlamp + supply canister pack
      const coat = pick(makeBox(0.42, 0.38, 0.32, cloakMat, true));
      coat.position.y = 0.61;
      bodyGroup.add(coat);
      const cargoPack = pick(makeBox(0.46, 0.56, 0.28, brassMat, true));
      cargoPack.position.set(0, 0.58, -0.32);
      bodyGroup.add(cargoPack);
      const cell = makeCyl(0.06, 0.06, 0.32, glowMat, false, false);
      cell.position.set(0.18, 0.86, -0.32);
      bodyGroup.add(cell);

      headGroup.position.y = 1.06;
      const hood = pick(makeCyl(0.24, 0.28, 0.36, trimMat, true, true));
      hood.position.y = 0.04;
      headGroup.add(hood);
      const goggle = pick(makeBox(0.34, 0.12, 0.14, glowMat, false));
      goggle.position.set(0, 0.05, 0.16);
      headGroup.add(goggle);
      bodyGroup.add(headGroup);

      // Hanging trade balance-lantern
      floatProp = new Group();
      floatProp.position.set(0.42, 0.72, 0.2);
      floatProp.userData.baseY = 0.72;
      const bar = makeBox(0.26, 0.035, 0.035, brassMat, false);
      floatProp.add(bar);
      const orb = new Mesh(shared.oct, new MeshStandardMaterial({
        color: 0xe6ff99, emissive: 0xc6ff3d, emissiveIntensity: 1.65, roughness: 0.16,
      }));
      orb.scale.setScalar(0.13);
      orb.position.set(0.11, -0.14, 0);
      floatProp.add(orb);
      bodyGroup.add(floatProp);
    }

    // Articulated right gesture/tool arm pivot (animates during walking & active verbs)
    const armGroup = new Group();
    armGroup.position.set(0.32, 0.74, 0.04);
    const upperArm = makeBox(0.11, 0.36, 0.11, trimMat, true);
    upperArm.position.set(0, -0.15, 0.06);
    upperArm.rotation.x = -0.35;
    armGroup.add(upperArm);
    const gauntlet = makeBox(0.09, 0.1, 0.12, brassMat, false);
    gauntlet.position.set(0, -0.3, 0.15);
    armGroup.add(gauntlet);
    bodyGroup.add(armGroup);

    // RFC-0144 §5: subtle category-only equipment silhouettes (tool / weapon / rig).
    const equipGroup = new Group();
    const toolProp = new Group();
    const toolShaft = makeCyl(0.025, 0.03, 0.42, brassMat, false);
    toolShaft.rotation.x = Math.PI * 0.34;
    toolShaft.position.set(0.32, 0.68, 0.16);
    const toolTip = new Mesh(shared.oct, glowMat);
    toolTip.scale.set(0.06, 0.08, 0.06);
    toolTip.position.set(0.32, 0.8, 0.32);
    toolProp.add(toolShaft, toolTip);
    toolProp.visible = false;

    const weaponProp = new Group();
    const lanceMat = new MeshStandardMaterial({ color: 0x3b2a34, emissive: 0xe07050, emissiveIntensity: 0.45, roughness: 0.3, metalness: 0.78 });
    const lance = makeCyl(0.02, 0.032, 0.96, lanceMat, false);
    lance.rotation.z = 0.14;
    lance.position.set(-0.34, 0.78, -0.06);
    weaponProp.add(lance);
    weaponProp.visible = false;

    const rigProp = new Group();
    const rigFrame = makeBox(0.42, 0.38, 0.2, brassMat, false);
    rigFrame.position.set(0, 0.62, -0.28);
    rigProp.add(rigFrame);
    rigProp.visible = false;

    equipGroup.add(toolProp, weaponProp, rigProp);
    bodyGroup.add(equipGroup);

    return { root, bodyGroup, mechanicalFrame: frame, headGroup, armGroup, floatProp, ringMat, groundRing, accent, equipProps: { tool: toolProp, weapon: weaponProp, rig: rigProp } };
  }

  /** Build diegetic verb VFX for an acting agent (beams, weld sparks, charter sigils, scanner cones, speech arcs). */
  function buildVerbVfx(state, act, targetPos, listenerState) {
    const cat = verbCategory(act && act.verb);
    if (!cat) return null;
    const vg = new Group();
    const entry = { group: vg, kind: cat, parts: [] };

    if (cat === "harvest" && targetPos) {
      // Dual-layer luminous cyan extraction/transfer beam + orbiting energy motes + target ring
      const dx = targetPos.x - state.x;
      const dz = targetPos.z - state.z;
      const dist = Math.max(0.4, Math.hypot(dx, dz));
      const yaw = Math.atan2(dx, dz);
      const midX = (state.x + targetPos.x) * 0.5;
      const midZ = (state.z + targetPos.z) * 0.5;

      const coreMat = new MeshBasicMaterial({
        color: 0xd8fbff, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false,
      });
      const coreBeam = new Mesh(shared.cyl, coreMat);
      coreBeam.scale.set(0.065, dist, 0.065);
      coreBeam.position.set(midX, 0.94, midZ);
      coreBeam.rotation.order = "YXZ";
      coreBeam.rotation.y = yaw;
      coreBeam.rotation.x = Math.PI / 2;
      coreBeam.raycast = () => {};
      vg.add(coreBeam);

      const sheathMat = new MeshBasicMaterial({
        color: 0x3ddcff, transparent: true, opacity: 0.34, blending: AdditiveBlending, depthWrite: false,
      });
      const sheath = new Mesh(shared.cyl, sheathMat);
      sheath.scale.set(0.18, dist, 0.18);
      sheath.position.set(midX, 0.94, midZ);
      sheath.rotation.order = "YXZ";
      sheath.rotation.y = yaw;
      sheath.rotation.x = Math.PI / 2;
      sheath.raycast = () => {};
      vg.add(sheath);

      const tRing = new Mesh(shared.ring, new MeshBasicMaterial({
        color: 0x3ddcff, transparent: true, opacity: 0.65, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
      }));
      tRing.rotation.x = -Math.PI / 2;
      tRing.scale.setScalar(1.02);
      tRing.position.set(targetPos.x, 0.14, targetPos.z);
      tRing.raycast = () => {};
      vg.add(tRing);

      const moteMat = new MeshBasicMaterial({
        color: 0xc2f8ff, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false,
      });
      for (let i = 0; i < 6; i++) {
        const mote = new Mesh(shared.oct, moteMat);
        mote.scale.setScalar(0.125);
        mote.raycast = () => {};
        vg.add(mote);
        entry.parts.push({ mesh: mote, t0: i / 6, ax: state.x, az: state.z, bx: targetPos.x, bz: targetPos.z });
      }
    } else if (cat === "weld") {
      if (state.residentId === "rivet" && act.verb === "repair" &&
          currentRoomId === "room.foundry-corridor" && normKey(act.target_label) === "dynamo") {
        // Keep the entire effect local to the jaw. Hide it during travel,
        // tool loading, preparation, release and out-of-reach approaches.
        entry.worker = state;
        vg.visible = false;
      }
      // Bright amber welding-arc beam + localized warm weld PointLight + rising spark shower
      const wx = targetPos ? targetPos.x : state.x + Math.sin(state.yaw) * 1.1;
      const wz = targetPos ? targetPos.z : state.z + Math.cos(state.yaw) * 1.1;
      const dx = wx - state.x;
      const dz = wz - state.z;
      const dist = Math.max(0.35, Math.hypot(dx, dz));
      const arcBeam = new Mesh(shared.cyl, new MeshBasicMaterial({
        color: 0xffe49c, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false,
      }));
      arcBeam.scale.set(0.055, dist, 0.055);
      arcBeam.position.set((state.x + wx) * 0.5, 0.92, (state.z + wz) * 0.5);
      arcBeam.rotation.order = "YXZ";
      arcBeam.rotation.y = Math.atan2(dx, dz);
      arcBeam.rotation.x = Math.PI / 2;
      arcBeam.raycast = () => {};
      arcBeam.visible = !entry.worker && !targetPos?.face;
      vg.add(arcBeam);

      const weldLight = new PointLight(0xffaa30, 3.2, 7.5, 1.5);
      if (entry.worker) weldLight.position.set(0, 0, 0.068);
      else weldLight.position.set(wx, 1.15, wz);
      vg.add(weldLight);

      const flash = new Mesh(shared.oct, new MeshBasicMaterial({
        color: 0xfff0c0, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false,
      }));
      flash.scale.setScalar(0.24);
      if (!entry.worker) flash.position.set(wx, 0.9, wz);
      flash.raycast = () => {};
      vg.add(flash);

      if (entry.worker) {
        const glint = addHalo(vg, 0, 0, 0.012, 0.55, 0xffb243, 0.76);
        if (glint) glint.rotation.x = 0;
      } else addHalo(vg, wx, 0.16, wz, 3.0, 0xffa62e, 0.58);
      const sparkMat = new MeshBasicMaterial({
        color: 0xffe28a, transparent: true, opacity: 0.96, blending: AdditiveBlending, depthWrite: false,
      });
      for (let i = 0; i < 10; i++) {
        const sp = new Mesh(shared.oct, sparkMat);
        sp.scale.setScalar(0.095);
        sp.raycast = () => {};
        vg.add(sp);
        entry.parts.push({ mesh: sp, wx, wz, phase: i * 0.63, ang: (i / 10) * Math.PI * 2 });
      }
      entry.flash = flash;
      entry.weldLight = weldLight;
    } else if (cat === "charter") {
      // Rotating golden charter sigil ring on the deck around the acting agent
      const sigilMat = new MeshBasicMaterial({
        color: 0xffc048, transparent: true, opacity: 0.84, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
      });
      const outer = new Mesh(shared.torusThin, sigilMat);
      outer.rotation.x = Math.PI / 2;
      outer.scale.setScalar(1.12);
      outer.position.set(state.x, 0.06, state.z);
      outer.raycast = () => {};
      vg.add(outer);
      const inner = new Mesh(shared.ring, sigilMat);
      inner.rotation.x = -Math.PI / 2;
      inner.scale.setScalar(0.86);
      inner.position.set(state.x, 0.05, state.z);
      inner.raycast = () => {};
      vg.add(inner);
      entry.parts.push({ mesh: outer, spin: 0.9 }, { mesh: inner, spin: -0.65 });
    } else if (cat === "scan" && targetPos && state.residentId) {
      // A bound inspection starts after the walk. Keep the cue on the
      // instrument and leave the line of sight to the resident clear.
      entry.kind = "inspection";
      entry.worker = state;
      vg.visible = false;
      vg.position.set(targetPos.x, (targetPos.group?.position.y ?? 0) + 0.07, targetPos.z);
      const face = targetPos.inspectionFace;
      if (face) {
        entry.face = face;
        vg.position.set(targetPos.x + face.x, face.y, targetPos.z + face.z);
        vg.rotation.y = face.yaw;
        vg.scale.setScalar(face.radius);
      }
      const material = new MeshBasicMaterial({
        color: 0xffca74, transparent: true, opacity: face ? 0.93 : 0.58, depthWrite: false,
      });
      for (const side of [0, Math.PI]) {
        const arc = new Mesh(shared.scanArc, material);
        arc.rotation.set(face ? 0 : -Math.PI / 2, 0, side);
        arc.raycast = () => {};
        vg.add(arc);
      }
    } else if (cat === "scan") {
      // Crisp translucent cyan fan scanner cone + glowing target floor scan ring + telemetry pips
      const coneMat = new MeshBasicMaterial({
        color: 0x3ddcff, transparent: true, opacity: 0.28, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
      });
      const rimMat = new MeshBasicMaterial({
        color: 0x9ef4ff, transparent: true, opacity: 0.72, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
      });
      const pivot = new Group();
      pivot.position.set(state.x, 1.04, state.z);
      pivot.rotation.y = state.yaw;
      const cone = new Mesh(shared.scanCone, coneMat);
      cone.scale.set(1.22, 1.12, 1.22);
      cone.rotation.x = -Math.PI / 2 + 0.16;
      cone.position.set(0, -0.18, 1.48);
      cone.raycast = () => {};
      pivot.add(cone);

      const scanRim = new Mesh(shared.torusThin, rimMat);
      scanRim.scale.setScalar(1.25);
      scanRim.position.set(0, -0.44, 2.75);
      scanRim.raycast = () => {};
      pivot.add(scanRim);
      vg.add(pivot);

      const sx = targetPos ? targetPos.x : state.x + Math.sin(state.yaw) * 2.1;
      const sz = targetPos ? targetPos.z : state.z + Math.cos(state.yaw) * 2.1;
      const floorScan = new Mesh(shared.ring, rimMat);
      floorScan.rotation.x = -Math.PI / 2;
      floorScan.scale.setScalar(1.18);
      floorScan.position.set(sx, 0.13, sz);
      floorScan.raycast = () => {};
      vg.add(floorScan);
      addHalo(vg, sx, 0.08, sz, 2.8, 0x3ddcff, 0.34);

      entry.parts.push({ mesh: pivot, baseYaw: state.yaw, floorScan });
    } else if (cat === "message" && listenerState) {
      // Soft curved luminous conversational arc floating between speaker and listener
      const pts = [];
      const steps = 18;
      const ax = state.x; const az = state.z;
      const bx = listenerState.x; const bz = listenerState.z;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const arcH = 2.08 + Math.min(0.95, Math.hypot(bx - ax, bz - az) * 0.16);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const inv = 1 - t;
        const x = inv * inv * ax + 2 * inv * t * mx + t * t * bx;
        const y = inv * inv * 1.44 + 2 * inv * t * arcH + t * t * 1.44;
        const z = inv * inv * az + 2 * inv * t * mz + t * t * bz;
        pts.push(new Vector3(x, y, z));
      }
      const lineGeo = new BufferGeometry().setFromPoints(pts);
      const lineMat = new LineBasicMaterial({
        color: state.accent, transparent: true, opacity: 0.82, blending: AdditiveBlending, depthWrite: false,
      });
      const arc = new Line(lineGeo, lineMat);
      arc.raycast = () => {};
      vg.add(arc);

      const midDot = new Mesh(shared.oct, new MeshBasicMaterial({
        color: state.accent, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false,
      }));
      midDot.scale.setScalar(0.11);
      midDot.position.set(mx, arcH * 0.5 + 0.72, mz);
      midDot.raycast = () => {};
      vg.add(midDot);
    }

    dynamicGroup.add(vg);
    return entry;
  }

  /** Sync live agents, smooth walking targets, nameplates, speech bubbles, and verb VFX. */
  function syncAgentsAndActivity(live, room, animateArrivals = false) {
    // Dispose transient VFX from previous update; preserve persistent agent positions for smooth walking!
    for (const v of activeVfx) {
      disposeGroup(v.group);
      dynamicGroup.remove(v.group);
    }
    activeVfx = [];

    const roomId = room.room_id;
    const roomAgents = Array.isArray(live && live.agents)
      ? live.agents.filter((a) => a && a.room_id === roomId && a.label && a.active !== false)
      : [];
    const byHandle = new Map();
    for (const a of roomAgents) byHandle.set(a.label, a);
    for (const h of Array.isArray(room.public_player_labels) ? room.public_player_labels : []) {
      if (h && !byHandle.has(h)) byHandle.set(h, { label: h, room_id: roomId });
    }

    // Collect latest room_activity per actor (preferring room.room_activity[], falling back to recent_events)
    const rawActivity = Array.isArray(room.room_activity) && room.room_activity.length
      ? room.room_activity
      : (Array.isArray(live && live.recent_events)
          ? live.recent_events.filter((e) => e && e.room_id === roomId)
          : []);
    const residents = currentResidents(live.agents);
    const freshActs = new Map();
    for (const event of observeEvents(roomId, live.freshness, rawActivity, Date.now())) {
      const resident = residents.get(event.actor_label);
      if (resident?.room_id === roomId && resident.resident_id === event.resident_id && clipForEvent(event)) {
        freshActs.set(event.actor_label, event);
      }
    }
    const sortedActs = [...rawActivity].sort((a, b) => (b.sequence || 0) - (a.sequence || 0));
    const latestActByActor = new Map();
    const latestSpeechByActor = new Map();
    // Only illustrate recent, timestamped public deeds. Older records stay in the log.
    const observedAt = Date.now();
    for (const act of sortedActs) {
      if (!act || !act.actor_label) continue;
      const age = observedAt - act.occurred_at;
      if (!Number.isFinite(act.occurred_at) || age < 0 || age > 60000 ||
          byHandle.get(act.actor_label)?.active === false || live?.freshness !== "live") continue;
      if (!latestActByActor.has(act.actor_label)) latestActByActor.set(act.actor_label, act);
      if (act.speech && !latestSpeechByActor.has(act.actor_label)) latestSpeechByActor.set(act.actor_label, act);
    }

    const activeHandles = Array.from(byHandle.keys());
    const activeSet = new Set(activeHandles);

    // Remove agents who left the room
    for (const [h, st] of agentStates) {
      if (!activeSet.has(h)) {
        disposeGroup(st.root);
        dynamicGroup.remove(st.root);
        agentStates.delete(h);
      }
    }

    const reserve = roomPositions(entityPositions.values(), furniture, currentRoomId);
    const ordered = [...agentStates.keys(), ...activeHandles.filter(h => !agentStates.has(h))];
    let arrivalRank = 0;
    let speechRank = 0;

    // First pass: resolve target positions & build/update rigs
    ordered.forEach((handle, idx) => {
      const info = byHandle.get(handle) || {};
      const candidate = residents.get(handle);
      const residentId = candidate?.room_id === roomId ? candidate.resident_id : "";
      const nextAct = (residentId ? freshActs : latestActByActor).get(handle) || null;
      const previous = agentStates.get(handle);
      const ongoing = residentId && previous?.residentId === residentId && live.freshness === "live"
        && (previous.pendingAction || previous.actionRemaining > 0) && observedAt - previous.effAct?.occurred_at < 15000;
      const act = nextAct || (ongoing ? previous.effAct : null);
      const speechAct = residentId ? (act?.speech ? act : null) : latestSpeechByActor.get(handle) || null;
      const effVerb = (act && act.verb) || (speechAct ? "message" : "");
      const effTargetLabel = (act && act.target_label) || "";
      const targetEnt = effTargetLabel ? entityPositions.get(normKey(effTargetLabel)) : null;

      let st = agentStates.get(handle);
      const [tx, tz] = reserve(targetEnt, st);
      const atGauge = targetEnt?.inspectionFace?.survey &&
        tx === targetEnt.serviceSpot?.[0] && tz === targetEnt.serviceSpot?.[1];
      const atDial = atGauge && residentId === "aphelia" && act?.verb === "inspect";
      const lookX = atGauge ? tx : targetEnt ? targetEnt.x : 0;
      const lookZ = atGauge ? tz - 1 : targetEnt ? targetEnt.z : -1.6;
      const isFollowed = !!followHandle && followHandle === handle;
      const eqCats = Array.isArray(info.equipped_categories) ? info.equipped_categories : [];
      if (!st) {
        const rig = buildAutomatonRig(handle, isFollowed);
        if (haloTexture) {
          const contact = new Mesh(shared.plane, new MeshBasicMaterial({
            map: haloTexture, color: 0x100d09, transparent: true, opacity: 0.86, depthWrite: false,
          }));
          contact.scale.set(1.24, 0.94, 1);
          contact.rotation.x = -Math.PI/2;
          contact.position.y = 0.009;
          contact.raycast = () => {};
          rig.root.add(contact);
        }
        if (rig.equipProps) {
          rig.equipProps.tool.visible = eqCats.includes("tool");
          rig.equipProps.weapon.visible = eqCats.includes("weapon");
          rig.equipProps.rig.visible = eqCats.includes("rig");
        }
        const [sx, sz] = arrivalPose(tx, tz, animateArrivals, arrivalRank++);
        rig.root.position.set(sx, gateHeight(roomId, sx, sz), sz);
        dynamicGroup.add(rig.root);

        // Nameplate DOM chip
        const lbl = document.createElement("button");
        lbl.type = "button";
        lbl.className = "room3d-agent-label";
        lbl.dataset.handle = handle;
        lbl.setAttribute("aria-label", "Follow " + handle);
        const dot = document.createElement("span");
        dot.className = "room3d-dot";
        dot.style.background = hexCss(rig.accent);
        const nameSpan = document.createElement("span");
        nameSpan.className = "room3d-agent-name";
        nameSpan.textContent = handle;
        const verbSpan = document.createElement("span");
        verbSpan.className = "room3d-verb";
        lbl.append(dot, nameSpan, verbSpan);
        lbl.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onFollowAgent(followHandle === handle ? "" : handle);
        });
        const labelObj = new CSS2DObject(lbl);
        labelObj.position.set(0, 1.98, 0);
        rig.root.add(labelObj);

        st = {
          handle,
          root: rig.root,
          rig,
          x: sx,
          z: sz,
          tx,
          tz,
          yaw: Math.atan2(lookX - sx, lookZ - sz),
          tyaw: Math.atan2(lookX - tx, lookZ - tz),
          accent: rig.accent,
          labelEl: lbl,
          nameSpan,
          verbSpan,
          labelObj,
          speechObj: null,
          phase: idx * 1.37,
          effAct: act || (effVerb ? { verb: effVerb, target_label: effTargetLabel } : null),
          speechAct,
          targetEnt,
        };
        agentStates.set(handle, st);
      } else {
        st.tx = tx;
        st.tz = tz;
        st.tyaw = Math.atan2(lookX - tx, lookZ - tz);
        st.effAct = act || (effVerb ? { verb: effVerb, target_label: effTargetLabel } : null);
        st.speechAct = speechAct;
        st.targetEnt = targetEnt;
        if (st.rig && st.rig.equipProps) {
          st.rig.equipProps.tool.visible = eqCats.includes("tool");
          st.rig.equipProps.weapon.visible = eqCats.includes("weapon");
          st.rig.equipProps.rig.visible = eqCats.includes("rig");
        }
        if (reduce) { st.x = tx; st.z = tz; st.yaw = st.tyaw; st.root.position.set(tx, gateHeight(roomId, tx, tz), tz); }
      }

      st.atDial = atDial;
      const tier = isFollowed && frame.clientWidth >= 760 ? "inspection" : "room";
      const modelUrl = residentAsset(residentId, tier);
      if (!residentId || st.residentId !== residentId || live.freshness !== "live") {
        st.surveyPose?.restore();
        st.surveyPose = null;
        st.glance?.restore();
        st.idleSeconds = 0;
        st.visual?.reset();
        if (st.visual) { st.visual.play("idle"); st.visual.update(0); }
        if (st.propSocket) assetModels.clear(st.propSocket);
        st.pendingAction = null;
        st.actionRemaining = 0;
        st.completedRepair = false;
      }
      st.residentId = residentId;
      if (!reduce && !paused && nextAct && residentId) {
        st.pendingAction = { event: nextAct, clip: clipForEvent(nextAct) };
      }
      assetModels.set(st.root, modelUrl, visual => {
        st.hood?.dispose();
        st.hood = null;
        st.rig.bodyGroup.visible = !visual;
        st.rig.mechanicalFrame.visible = !visual;
        st.surveyPose = null;
        st.glance?.restore();
        st.glance = visual ? idleGlance(visual.root, residentId) : null;
        st.visual = visual;
        st.propSocket = null;
        st.repairBoot = null;
        st.actionRemaining = 0;
        st.completedRepair = false;
        if (!visual) return;
        visual.root.userData.watchResident = residentId;
        visual.root.traverse(node => {
          if (!node.isMesh) return;
          node.castShadow = true;
          node.receiveShadow = true;
          node.userData.agentHandle = handle;
          if (residentId === "vellum" && node.isSkinnedMesh && !st.hood) {
            st.hood = hoodBounce(node, () => followHandle === handle && !st.targetEnt);
          }
        });
        // Take the first frame immediately so reduced-motion views render the resting pose.
        visual.play("idle");
        visual.update(0);
      });

      // Update nameplate visual state & verb micro-tag
      st.labelEl.classList.toggle("is-followed", isFollowed);
      st.labelEl.setAttribute("aria-pressed", String(isFollowed));
      st.labelEl.dataset.priority = stationLabelPriority(currentRoomId, ordered.length, targetEnt, isFollowed);
      st.rig.ringMat.opacity = isFollowed ? 0.96 : 0.62;
      const vText = verbLabel(effVerb);
      const clock = replayClock(act?.occurred_at);
      const detail = vText ? [residentId ? vText : `Replay: ${vText}`, clock].filter(Boolean).join("\n") : "";
      st.verbSpan.textContent = detail;
      if (detail) st.labelEl.setAttribute("aria-description", detail.replace("\n", " at "));
      else st.labelEl.removeAttribute("aria-description");
      st.rig.groundRing.scale.setScalar(isFollowed ? 0.66 : 0.54);
      st.verbSpan.style.display = vText ? "" : "none";

      // Diegetic resident speech bubble (.room3d-speech)
      if (st.speechObj) {
        if (st.speechObj.element && st.speechObj.element.parentNode) st.speechObj.element.remove();
        st.root.remove(st.speechObj);
        st.speechObj = null;
      }
      if (speechAct && speechAct.speech) {
        const bubble = document.createElement("div");
        bubble.className = "room3d-speech";
        bubble.dataset.priority = String(48 - Math.min(4, speechRank));
        bubble.style.setProperty("--speech-accent", hexCss(st.accent));
        bubble.style.maxWidth = frame.clientWidth > 0 && frame.clientWidth < 520 ? "185px" : "225px";
        if (speechAct.listener_label) {
          const to = document.createElement("span");
          to.className = "room3d-speech-meta";
          to.textContent = `${handle} → ${speechAct.listener_label}`;
          bubble.append(to);
        }
        const body = document.createElement("span");
        body.className = "room3d-speech-text";
        const rawText = String(speechAct.speech);
        body.textContent = `“${rawText.length > 105 ? rawText.slice(0, 103).trimEnd() + "…" : rawText}”`;
        bubble.append(body);
        const sObj = new CSS2DObject(bubble);
        // Stagger vertical height across simultaneous speakers so bubbles separate into clean tiers
        sObj.position.set(0, speechRank % 2 === 0 ? 2.65 : 3.55, 0);
        speechRank += 1;
        st.root.add(sObj);
        st.speechObj = sObj;
      }
    });

    // Second pass: orient conversational pairs toward each other, highlight active workstations & spawn verb VFX
    const activeTargets = new Set();
    for (const st of agentStates.values()) {
      if (st.targetEnt && st.targetEnt.label) activeTargets.add(normKey(st.targetEnt.label));
    }
    for (const [key, ent] of entityPositions) {
      const busy = activeTargets.has(key);
      if (ent.tagEl) ent.tagEl.classList.toggle("is-active", busy);
      if (!ent.trimMat) continue;
      ent.trimMat.color.setHex(ent.isSel ? 0xffb020 : busy ? 0x52f2ff : 0x3ddcff);
      ent.trimMat.opacity = ent.isSel ? 0.92 : busy ? 0.78 : 0.34;
    }
    for (const st of agentStates.values()) {
      const listener = st.speechAct && st.speechAct.listener_label
        ? agentStates.get(st.speechAct.listener_label)
        : null;
      if (listener) {
        st.tyaw = Math.atan2(listener.tx - st.tx, listener.tz - st.tz);
        if (reduce) st.yaw = st.tyaw;
      }
      st.root.rotation.y = st.yaw;
      const vfxAct = st.effAct || st.speechAct;
      if (vfxAct) {
        const v = buildVerbVfx(st, vfxAct, st.targetEnt, listener);
        if (v) activeVfx.push(v);
      }
      // If speaking AND also has another deed, still draw the subtle conversation arc
      if (st.speechAct && st.effAct && st.speechAct !== st.effAct && listener) {
        const arcVfx = buildVerbVfx(st, { verb: "message" }, null, listener);
        if (arcVfx) activeVfx.push(arcVfx);
      }
    }

    // Reconcile unnamed agents (counted in players_present without public handles)
    for (const prevRoot of unnamedRigs) {
      disposeGroup(prevRoot);
      dynamicGroup.remove(prevRoot);
    }
    unnamedRigs = [];
    const unnamed = unnamedPlayers(room);
    for (let u = 0; u < Math.min(unnamed, 4); u++) {
      const sp = reserve(null, null);
      const rig = buildAutomatonRig("", false);
      rig.root.position.set(sp[0], 0, sp[1]);
      rig.root.rotation.y = Math.atan2(-sp[0], -1.6 - sp[1]);
      dynamicGroup.add(rig.root);
      unnamedRigs.push(rig.root);
    }
  }

  function presetView(preset) {
    const aspect = Math.max(0.42, camera.aspect || 1.6);
    const distScale = aspect < 0.85 ? Math.min(2.15, 1.38 / aspect) : aspect < 1.15 ? 1.18 : 1.02;
    const target = new Vector3(-0.2, 1.02, -0.35);
    let offset;
    if (preset === 2) offset = new Vector3(11.4, 5.8, 12.2).multiplyScalar(distScale); // Low dramatic tabletop
    else if (preset === 3) offset = new Vector3(4.2, 20.5, 6.4).multiplyScalar(distScale); // High tactical
    else {
      // Center the projected cutaway, including the near deck lip and highest aerial.
      // At 36° vertical FOV its 22-unit diagonal needs ~36 units at square aspect.
      target.set(1.1, 1.02, 1.03);
      // Tilt up toward a plan view on tall screens to separate the near and far rows.
      const portrait = Math.max(0, Math.min(1, (1 - aspect) / 0.4));
      offset = new Vector3(13.2, 11 + 6 * portrait, 14).setLength(
        Math.max(27.5, (36 - 5.5 * portrait) / aspect),
      );
    }
    return { target, position: target.clone().add(offset) };
  }

  function defaultView() {
    return presetView(cameraPreset);
  }

  function setLabelMode(nextMode) {
    if (disposed) return;
    const m = (nextMode === "all" || nextMode === "clean") ? nextMode : "focus";
    if (m === labelMode) return;
    labelMode = m;
    if (frame && frame.dataset) frame.dataset.labelMode = labelMode;
    declutterDirty = true;
    onLabelModeChange(labelMode);
    request();
  }

  function setCameraPreset(nextPreset) {
    if (disposed) return;
    const p = (nextPreset === 2 || nextPreset === 3) ? nextPreset : 1;
    cameraPreset = p;
    spectatorMoved = false;
    const v = presetView(p);
    easeTo(v.target, v.position, 460);
    onCameraPresetChange(p);
  }

  // OrbitControls clamps on its first update, including zero-duration cuts.
  // Choose the limit before every resize, room change or focus transition.
  function updateOrbit() {
    const mechanic = agentStates.get(followHandle);
    // Preserve the low eye line of idle portraits and the checked Survey shot.
    // On manual takeover keep the current elevation until the viewer orbits up.
    const surveyView = mechanic?.atDial && camera.aspect < 1 && !spectatorMoved;
    const normalLimit = 68 * Math.PI / 180;
    controls.maxPolarAngle = surveyView ? 84 * Math.PI / 180
      : mechanic && !mechanic.targetEnt && !spectatorMoved ? (mechanic.residentId === "aphelia" ? 85 : 77) * Math.PI / 180
      : spectatorMoved ? Math.max(normalLimit, controls.getPolarAngle()) : normalLimit;
    controls.update();
  }

  function agentFocusView(st) {
    const subject = new Vector3(st.tx, 1.16 + gateHeight(currentRoomId, st.tx, st.tz), st.tz);
    const target = subject.clone();
    const portrait = camera.aspect < 1;
    // Keep the work surface in action shots and bring idle faces above the brim line.
    const offset = st.targetEnt
      ? new Vector3(0, portrait ? 4.2 : 2.75, portrait ? 6.2 : 5.35)
      : new Vector3(...idleFollowOffset(portrait, st.residentId));
    if (roomVisual) {
      const workstation = st.targetEnt ? new Vector3(st.targetEnt.x, 0.9 + (st.targetEnt.group?.position.y ?? 0), st.targetEnt.z) : null;
      if (workstation) {
        const coach = currentRoomId === "room.transit-ring" && normKey(st.targetEnt.label) === "coach";
        target.lerp(workstation, portrait && coach ? 0.36 : 0.24);
        if (portrait && coach) offset.z += 2.75;
        offset.z += portrait ? 0.9 : 0.45;
      }
      authoredRoom.updateMatrixWorld(true);
      const cameraRay = new Raycaster();
      const up = new Vector3(0, 1, 0);
      const visibleFrom = (point, pos) => {
        const ray = point.clone().sub(pos);
        cameraRay.far = ray.length();
        cameraRay.set(pos, ray.normalize());
        return cameraRay.intersectObject(authoredRoom, true).length === 0;
      };
      // The camera target is between resident and workstation. An arcade
      // can clear both the target and torso but conceal the active jaw.
      const face = st.targetEnt?.face?.clone();
      if (face) face.z += 0.17 * roomVisual.root.scale.z + 0.012;
      const grip = face?.clone().add(new Vector3(0.10, -0.10, 0.16));
      let fallback;
      const neighbors = [...agentStates.values()].filter(other => other !== st);
      if (face && st.repairBoot && st.actionRemaining > 0) {
        const shot = repairView(st.targetEnt.face, portrait);
        if ([subject, shot.target, face, grip].every(point => visibleFrom(point, shot.position)) &&
          !neighbors.some(other => blocksFollowView(subject, shot.position, other) ||
            blocksFollowView(grip, shot.position, other))) return shot;
      }
      if (st.atDial) {
        const dial = new Vector3(st.targetEnt.x, 1.25, st.targetEnt.z + st.targetEnt.inspectionFace.z);
        const aim = subject.clone().lerp(dial, 0.55);
        aim.y = 1.03;
        if (portrait) aim.z -= 0.08;
        const position = aim.clone().add(portrait
          ? new Vector3(4.25, 0.54, 1.12).multiplyScalar(1.28)
          : new Vector3(3.54, 1.58, 1.12));
        if ([subject, dial].every(point => visibleFrom(point, position)) &&
          !neighbors.some(other => blocksFollowView(subject, position, other))) return { target: aim, position };
      }
      if (workstation) {
        const label = normKey(st.targetEnt.label);
        const viewOffset = currentRoomId === "room.civic-exchange" && label === "exchange" ? [2.55, 1.55, 4.6]
          : currentRoomId === "room.storage-district" && label === "dispatch" ? [2.35, 3.95, 3.15]
          : currentRoomId === "room.relay-quarter" && label === "field encoder" ? (portrait ? [0.65, 1.95, 5.35] : [1.15, 1.95, 5.35])
          : portrait && currentRoomId === "room.outer-works" && label === "survey" ? [0.3, 2.1, 5.15]
          : portrait && currentRoomId === "room.generator-hall" && label === "turbine 01" ? [0.3, 2.15, 6.1]
          : currentRoomId === "room.frontier-gate" && label === "boundary" ? [0.25, 1.38, 4.8] : null;
        if (viewOffset) {
          // Frame the work surface as well as the actor on narrow screens.
          const aim = portrait ? subject.clone().lerp(workstation, 0.5) : target;
          if (portrait && label === "field encoder") aim.x -= 0.24;
          if (portrait && label === "turbine 01") aim.x -= 0.32;
          if (portrait && label === "exchange") aim.z -= 0.34;
          const position = aim.clone().add(new Vector3(...viewOffset).multiplyScalar(portrait ? 1.72 : 1));
          if ([subject, aim, subject.clone().add(new Vector3(0, 0.68, 0))].every(point => visibleFrom(point, position))
            && !neighbors.some(other => blocksFollowView(subject, position, other))) return { target: aim, position };
        }
      }
      // A rail can clear the chest but cover the eyes at a shallow angle.
      const eyes = workstation ? null : subject.clone().add(new Vector3(0, 0.68, 0));
      for (const yaw of workstation ? [1.72, 2.1, 2.42, -2.1, -2.55, -2.42, -1.72, 1.3, -1.3] : [0.53, -0.53, 0.95, -0.95, 1.5, -1.5, 2.1, -2.1]) {
        const candidate = offset.clone().applyAxisAngle(up, st.tyaw + yaw);
        const position = target.clone().add(candidate);
        if (!visibleFrom(subject, position) || (eyes && !visibleFrom(eyes, position))) continue;
        if (workstation && !visibleFrom(target, position)) continue;
        if (face && (!visibleFrom(face, position) || !visibleFrom(grip, position))) continue;
        fallback ??= position;
        if (!neighbors.some(other => blocksFollowView(subject, position, other) ||
          (workstation && blocksFollowView(target, position, other)))) return { target, position };
      }
      if (fallback) return { target, position: fallback };
      offset.y += 3.0;
    }
    return { target, position: target.clone().add(offset) };
  }

  function easeTo(toTarget, toPos, ms) {
    tween = {
      start: performance.now(),
      ms: reduce ? 0 : (ms || 560),
      fromTarget: controls.target.clone(),
      toTarget,
      fromPos: camera.position.clone(),
      toPos,
    };
    request();
  }

  function followAgent(handle) {
    if (disposed) return;
    followHandle = String(handle || "");
    spectatorMoved = false;
    if (lastLive && currentRoomId) {
      const room = (lastLive.rooms || []).find((r) => r.room_id === currentRoomId);
      if (room) syncAgentsAndActivity(lastLive, room);
    }
    const st = followHandle ? agentStates.get(followHandle) : null;
    if (st) {
      const v = agentFocusView(st);
      easeTo(v.target, v.position, 520);
    } else {
      const v = defaultView();
      easeTo(v.target, v.position, 520);
    }
    request();
  }

  function reset() {
    if (disposed) return;
    cameraPreset = 1;
    spectatorMoved = false;
    onCameraPresetChange(1);
    const v = defaultView();
    easeTo(v.target, v.position, 520);
  }

  function pause(on) {
    resolution.reset();
    paused = !!on;
    if (!paused) {
      lastFrameAt = 0;
      request();
    }
  }

  let lastWidth = 0, lastHeight = 0;
  function size() {
    if (disposed) return;
    const w = Math.max(1, frame.clientWidth);
    const h = Math.max(1, frame.clientHeight);
    if (w === lastWidth && h === lastHeight) return;
    resolution.reset();
    lastWidth = w;
    lastHeight = h;
    renderer.setSize(w, h, false);
    labels.setSize(w, h);
    const rotated = (camera.aspect < 1) !== (w < h);
    camera.aspect = w / h;
    controls.maxDistance = Math.max(46, 36 / Math.max(0.42, camera.aspect));
    camera.updateProjectionMatrix();
    const followed = followHandle && agentStates.get(followHandle);
    if (framed && !spectatorMoved && (followed ? rotated : !tween && !followHandle)) {
      // A pending landscape destination would overwrite the new portrait framing.
      tween = null;
      const v = followed ? agentFocusView(followed) : defaultView();
      controls.target.copy(v.target);
      camera.position.copy(v.position);
      updateOrbit();
    }
    declutterDirty = true;
    // Resizing clears WebGL. Repaint the scene and labels before the browser
    // composites the resized canvas, even when reduced motion stops the loop.
    if (framed && !document.hidden) {
      if (frameId) cancelAnimationFrame(frameId);
      draw(performance.now());
    } else request();
  }

  function request() {
    if (disposed || contextLost || frameId) return;
    if (document.hidden) { dirty = true; return; }
    frameId = requestAnimationFrame(draw);
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const leaderSvg = typeof document.createElementNS === "function" ? document.createElementNS(SVG_NS, "svg") : null;
  if (leaderSvg) {
    leaderSvg.setAttribute("class", "room3d-leaders");
    leaderSvg.setAttribute("aria-hidden", "true");
    labelRoot.appendChild(leaderSvg);
  }

  /** Resolve nameplates and speech against their projected room positions. */
  function declutter() {
    if (leaderSvg) while (leaderSvg.firstChild) leaderSvg.removeChild(leaderSvg.firstChild);
    const els = Array.from(
      labelRoot.querySelectorAll(".room3d-speech, .room3d-agent-label, .room3d-portal, .room3d-entity, .room3d-trace"),
    );
    els.sort((a, b) => Number(b.dataset.priority || 0) - Number(a.dataset.priority || 0));
    const fr = frame.getBoundingClientRect();
    const compactFoundry = currentRoomId === "room.foundry-corridor" && fr.width < 520 &&
      fr.height > fr.width && labelMode === "focus" && !followHandle;
    const toolbar = frame.querySelector(".room-stage-ctrls")?.getBoundingClientRect();
    const labelBottom = toolbar?.height && fr.height > toolbar.height + 90
      ? Math.min(fr.bottom, toolbar.top) : fr.bottom;
    if (leaderSvg && fr.width > 10 && fr.height > 10) {
      leaderSvg.setAttribute("viewBox", `0 0 ${Math.round(fr.width)} ${Math.round(fr.height)}`);
    }
    const placed = [];
    const anchors = new Map();
    const stems = [];
    if (labelMode !== "clean") {
      for (const st of agentStates.values()) {
        // End close-up leaders above the head instead of drawing through the face.
        const focused = st.handle === followHandle;
        // Use the cast's given names in the crowded portrait overview. The
        // button keeps its full Follow name and restores the full visible handle
        // in All mode and close-up.
        const compact = compactFoundry && st.residentId;
        const name = compact ? st.residentId[0].toUpperCase() + st.residentId.slice(1) : st.handle;
        if (st.nameSpan.textContent !== name) st.nameSpan.textContent = name;
        const minHeight = compact ? "24px" : "";
        if (st.labelEl.style.minHeight !== minHeight) st.labelEl.style.minHeight = minHeight;
        // Protect hats and goggles in the wide view as well as the close-up.
        const head = new Vector3(0, 1.93, 0).applyMatrix4(st.root.matrixWorld).project(viewCamera);
        const outside = Math.abs(head.z) > 1 || Math.abs(head.x) > 1 || Math.abs(head.y) > 1;
        // In close-up, avoid clamping unseen neighbors into a stack of edge labels.
        const x = (head.x + 1) * fr.width / 2;
        const y = (1 - head.y) * fr.height / 2;
        const isNeighbor = st.handle !== followHandle;
        const nearEdge = fr.width < 520 && (x < 30 || x > fr.width - 30);
        const clipped = !!followHandle && labelMode === "focus" &&
          (outside || (isNeighbor && (nearEdge || coveredByControls(fr.left + x, fr.top + y, toolbar))));
        st.labelEl.inert = clipped;
        st.labelEl.style.opacity = clipped ? "0" : "";
        if (outside || clipped) continue;
        anchors.set(st.labelEl, { x, y, accent: hexCss(st.accent) });
        // Reserve the projected silhouette before placing any names. In the
        // overhead view a name's default position falls across its own head.
        const foot = new Vector3().setFromMatrixPosition(st.root.matrixWorld).project(viewCamera);
        const floorX = (foot.x + 1) * fr.width / 2;
        const floorY = (1 - foot.y) * fr.height / 2;
        const halfWidth = focused ? Math.max(3, Math.abs(floorY - y) * 0.23) : 3;
        placed.push({
          left: fr.left + Math.min(x, floorX) - halfWidth, right: fr.left + Math.max(x, floorX) + halfWidth,
          top: fr.top + Math.min(y, floorY) - 1, bottom: fr.top + Math.max(y, floorY) + 1,
          resident: true, owner: st.labelEl,
        });
      }
    }
    const padX = 10;
    const padY = 8;
    const overlaps = (a, b) => b.resident
      ? a.left < b.right + 4 && a.right > b.left - 4 && a.top < b.bottom + 3 && a.bottom > b.top - 3
      : a.left < b.right + padX && a.right > b.left - padX && a.top < b.bottom + padY && a.bottom > b.top - padY;
    const overlapArea = (a, b) => {
      if (b.resident && !overlaps(a, b)) return 0;
      const ox = Math.min(a.right + padX, b.right + padX) - Math.max(a.left - padX, b.left - padX);
      const oy = Math.min(a.bottom + padY, b.bottom + padY) - Math.max(a.top - padY, b.top - padY);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    };
    const clamp = (base, ox, oy, maxShift) => {
      const mag = Math.hypot(ox, oy);
      if (mag > maxShift) { ox = (ox / mag) * maxShift; oy = (oy / mag) * maxShift; }
      if (fr.width > 60 && fr.height > 60) {
        const minOx = (fr.left + 8) - base.left;
        const maxOx = (fr.right - 8) - base.right;
        const minOy = (fr.top + 8) - base.top;
        const maxOy = (labelBottom - 8) - base.bottom;
        if (minOx <= maxOx) ox = Math.max(minOx, Math.min(maxOx, ox));
        if (minOy <= maxOy) oy = Math.max(minOy, Math.min(maxOy, oy));
      }
      return [ox, oy];
    };
    const offsets = [
      [0, 0], [0, -34], [0, 34], [-54, 0], [54, 0], [-54, -26], [54, -26], [0, -68], [0, 68],
      [-92, -36], [92, -36], [-115, 0], [115, 0], [0, -104], [-96, -78], [96, -78],
      [-145, -48], [145, -48], [0, 102], [-150, 26], [150, 26],
      [-54, 48], [54, 48], [-64, 84], [64, 84], [-32, -102], [32, -102],
      [-32, 102], [32, 102], [0, -130], [0, 130],
      [-80, 98], [80, 98], [-50, 126], [50, 126], [-98, 68], [98, 68],
      [-122, 45], [122, 45], [-72, 115], [72, 115], [-24, 135], [24, 135],
    ];

    for (const el of els) {
      el.style.marginLeft = "";
      el.style.marginTop = "";
      const isSpeech = el.classList.contains("room3d-speech");
      if (el.inert) continue;
      if (labelMode === "clean" && !isSpeech) continue;
      const base = el.getBoundingClientRect();
      if (base.width <= 0 || base.height <= 0) continue;
      // Compact anchor dots in Focus mode stay pinned right on their 3D prop without pushing agent labels away
      if (labelMode === "focus" && base.width <= 14 && base.height <= 14) continue;
      const maxShift = isSpeech ? 220 : 140;
      let [ox, oy] = clamp(base, 0, 0, maxShift);
      let box = { left: base.left + ox, right: base.right + ox, top: base.top + oy, bottom: base.bottom + oy };
      const anchor = anchors.get(el);
      const obstructed = (candidate) => {
        if (stems.some(([x, y, x2, y2]) => crossesLabel(x, y, x2, y2, candidate))) return true;
        if (!anchor) return false;
        const x = fr.left + anchor.x, y = fr.top + anchor.y;
        // The capsule edge can be far from the center of a long nameplate.
        // Check the segment that will actually be drawn.
        const line = residentStem(x, y, candidate, fr.right, fr.bottom);
        if (!line) return false;
        // The station gates can push a plaque below its own resident.
        // Prefer an upward leader to drawing through the coat and boots.
        if (!followHandle && currentRoomId === "room.transit-ring" && line[3] > y) return true;
        if (placed.some(p => (!p.resident || (followHandle && p.owner !== el)) && crossesLabel(...line, p))) return true;
        return stems.some(([a, b, c, d]) => crossesStem(...line, a, b, c, d));
      };
      const distant = followHandle && anchor && Math.abs(fr.top + anchor.y - (box.top + box.bottom) / 2) > 75;
      let clear = !distant && !placed.some((p) => overlaps(box, p)) && !obstructed(box);
      let bestOx = ox;
      let bestOy = oy;
      let bestBox = box;
      let bestScore = Infinity;

      if (!clear) {
        const headY = anchor ? fr.top + anchor.y - base.top : 0;
        const candidates = followHandle && anchor
          ? [
              [-64, headY + 10], [64, headY + 10],
              [-58, headY - base.height / 2], [58, headY - base.height / 2],
              [-74, headY - base.height], ...offsets,
            ]
          : anchor && currentRoomId === "room.transit-ring"
            ? [[0, headY - base.height - 6], [0, headY - base.height - 36],
                [-64, headY - base.height - 12], [64, headY - base.height - 12], ...offsets]
            : anchor ? [[0, headY - base.height - 6], ...offsets]
            : currentRoomId === "room.transit-ring" && el.classList.contains("room3d-portal")
              ? [[0, -6], [0, -12], [0, -18], [0, -24], [0, -30], ...offsets]
              : offsets;
        for (const [cx0, cy0] of candidates) {
          const [tx, ty] = clamp(base, cx0, cy0, maxShift);
          const tb = { left: base.left + tx, right: base.right + tx, top: base.top + ty, bottom: base.bottom + ty };
          let area = 0;
          for (const p of placed) area += overlapArea(tb, p);
          if (!area && obstructed(tb)) area = 1;
          const score = area * 120 + Math.hypot(tx, ty);
          if (area === 0) {
            ox = tx; oy = ty; box = tb; clear = true; break;
          }
          if (score < bestScore) { bestScore = score; bestOx = tx; bestOy = ty; bestBox = tb; }
        }
      }
      if (!clear) {
        // Keep the lowest-overlap fallback when space is exhausted.
        ox = bestOx; oy = bestOy; box = bestBox;
        for (let iter = 0; iter < 10; iter++) {
          let dx = 0; let dy = 0; let hits = 0;
          for (const p of placed) {
            if (!overlaps(box, p)) continue;
            hits++;
            const ovX = Math.min(box.right + padX - p.left, p.right + padX - box.left);
            const ovY = Math.min(box.bottom + padY - p.top, p.bottom + padY - box.top);
            const cx = (box.left + box.right) * 0.5 - (p.left + p.right) * 0.5;
            const cy = (box.top + box.bottom) * 0.5 - (p.top + p.bottom) * 0.5;
            if (ovY <= ovX * 1.15) dy += (cy === 0 ? -1 : Math.sign(cy)) * (ovY + 4);
            else dx += (cx === 0 ? 1 : Math.sign(cx)) * (ovX + 6);
          }
          if (!hits) { clear = true; break; }
          [ox, oy] = clamp(base, ox + dx, oy + dy, maxShift);
          box = { left: base.left + ox, right: base.right + ox, top: base.top + oy, bottom: base.bottom + oy };
          let area = 0;
          for (const p of placed) area += overlapArea(box, p);
          const score = area * 120 + Math.hypot(ox, oy);
          if (area === 0) { clear = true; break; }
          if (score < bestScore) { bestScore = score; bestOx = ox; bestOy = oy; bestBox = box; }
        }
      }
      const fx = clear ? ox : bestOx;
      const fy = clear ? oy : bestOy;
      const fbox = clear ? box : bestBox;
      if (Math.abs(fx) >= 1) el.style.marginLeft = Math.round(fx) + "px";
      if (Math.abs(fy) >= 1) el.style.marginTop = Math.round(fy) + "px";
      if (el.classList.contains("room3d-portal")) {
        // Expand toward the interior without moving the pointer target.
        el.classList.toggle("align-end", fbox.left + fbox.right > fr.left + fr.right);
        el.classList.toggle("below", fbox.top < fr.top + 48);
      }
      const stem = anchor && residentStem(anchor.x, anchor.y, {
        left: fbox.left - fr.left, right: fbox.right - fr.left,
        top: fbox.top - fr.top, bottom: fbox.bottom - fr.top,
      }, fr.width, fr.height);
      if (leaderSvg && fr.width > 10 && (stem || (isSpeech && Math.hypot(fx, fy) > 28))) {
        const [ax, ay, bx, by] = stem || [
          (base.left + base.right) * 0.5 - fr.left, base.bottom - fr.top,
          (fbox.left + fbox.right) * 0.5 - fr.left, fbox.bottom - fr.top,
        ];
        if (stem) stems.push([ax + fr.left, ay + fr.top, bx + fr.left, by + fr.top]);
        const accent = anchor?.accent || el.style.getPropertyValue("--speech-accent") || "#3ddcff";
        const ln = document.createElementNS(SVG_NS, "line");
        ln.setAttribute("x1", ax.toFixed(1));
        ln.setAttribute("y1", ay.toFixed(1));
        ln.setAttribute("x2", bx.toFixed(1));
        ln.setAttribute("y2", by.toFixed(1));
        ln.setAttribute("stroke", accent);
        ln.setAttribute("stroke-opacity", stem ? "0.9" : "0.52");
        ln.setAttribute("stroke-width", "1.2");
        if (!stem) ln.setAttribute("stroke-dasharray", "3 3");
        else ln.setAttribute("class", "room3d-resident-stem");
        const dot = document.createElementNS(SVG_NS, "circle");
        dot.setAttribute("cx", ax.toFixed(1));
        dot.setAttribute("cy", ay.toFixed(1));
        dot.setAttribute("r", stem ? "1.9" : "2.6");
        dot.setAttribute("fill", accent);
        dot.setAttribute("fill-opacity", "0.8");
        leaderSvg.append(ln, dot);
      }
      placed.push(fbox);
    }
  }

  let lastFrameAt = 0;

  function draw(now) {
    frameId = 0;
    if (disposed) return;
    const dt = lastFrameAt ? Math.min(0.25, (now - lastFrameAt) * 0.001) : 0.016;
    lastFrameAt = now;
    const sec = now * 0.001;
    let busy = false;

    if (tween) {
      const t = tween.ms > 0 ? Math.min(1, (now - tween.start) / tween.ms) : 1;
      const k = easeOut(t);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
      camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
      updateOrbit();
      if (t >= 1) tween = null;
      else busy = true;
    }

    if (!reduce && !paused) {
      // Gentle warm hearth flicker & interior tabletop dust drift (hero-table.jpg atmosphere)
      hearth.intensity = baseHearthInt * (1 + Math.sin(sec * 2.15) * 0.055 + Math.sin(sec * 5.3) * 0.025);
      if (innerMotes) {
        innerMotes.rotation.y = sec * 0.024;
        innerMotes.position.y = Math.sin(sec * 0.55) * 0.14;
      }

      // Animate room centerpiece machinery (rotating turbine rings, dishes, floating codex/ledger prisms)
      for (const prop of roomAnimProps) {
        if (prop.userData.spin) prop.rotation.y = sec * prop.userData.spin;
        if (prop.userData.bobY !== undefined) {
          prop.position.y = prop.userData.bobY + Math.sin(sec * 1.9) * 0.09;
        }
      }

      // Smooth agent walking, turning, breathing & floating props
      const eventNow = Date.now();
      let anyWalking = false;
      for (const st of agentStates.values()) {
        if (st.effAct?.verb === "move") {
          const pulse = movePulse(st.effAct.occurred_at, eventNow);
          const following = followHandle === st.handle;
          st.rig.groundRing.scale.setScalar((following ? 0.66 : 0.54) + 0.52 * pulse);
          st.rig.ringMat.opacity = following ? 0.96 : 0.62 + 0.35 * pulse;
        }
        const approach = gateWaypoint(currentRoomId, st.x, st.z, st.tx, st.tz);
        const dx = (approach ? approach[0] : st.tx) - st.x;
        const dz = (approach ? approach[1] : st.tz) - st.z;
        const dist = Math.hypot(dx, dz);
        let walking = false;
        if (dist > 0.0001) {
          walking = true;
          anyWalking = true;
          const step = Math.min(dist, dt * Math.min(2.6, 0.48 + dist * 3.6));
          st.x += (dx / dist) * step;
          st.z += (dz / dist) * step;
          st.root.position.set(st.x, gateHeight(currentRoomId, st.x, st.z), st.z);
          const walkYaw = Math.atan2(dx, dz);
          st.yaw += Math.atan2(Math.sin(walkYaw - st.yaw), Math.cos(walkYaw - st.yaw)) * Math.min(1, dt * 8);
        } else {
          st.yaw += Math.atan2(Math.sin(st.tyaw - st.yaw), Math.cos(st.tyaw - st.yaw)) * Math.min(1, dt * 5);
        }
        st.root.rotation.y = st.yaw;
        if (st.surveyPose) {
          st.surveyPose.restore();
          st.surveyPose = null;
        }
        st.glance?.restore();
        if (st.visual && lastLive?.freshness === "live") {
          if (st.actionRemaining > 0) {
            st.actionRemaining -= dt;
            if (st.actionRemaining <= 0) {
              if (st.propSocket) assetModels.clear(st.propSocket);
              if (st.completedRepair) roomVisual?.play("operate dynamo");
              st.propSocket = null;
              st.completedRepair = false;
            }
          }
          if (st.pendingAction && eventNow - st.pendingAction.event.occurred_at > 15000) st.pendingAction = null;
          if (!walking && st.pendingAction && !(st.actionRemaining > 0)) {
            const { clip, event } = st.pendingAction;
            st.pendingAction = null;
            st.actionRemaining = st.visual.play(clip, true) || 0;
            st.clipDuration = st.actionRemaining;
            st.firstActionStep = dt;
            st.repairBoot = clip === "repair" ? st.visual.root.getObjectByName("mixamorigRightFoot") : null;
            if (st.targetEnt && followHandle === st.handle && !spectatorMoved) {
              const view = agentFocusView(st);
              if (st.atDial || (clip === "repair" && st.targetEnt.face)) {
                // Cut on arrival to keep the initial reach in view.
                tween = null;
                controls.target.copy(view.target);
                camera.position.copy(view.position);
                declutterDirty = true;
              } else easeTo(view.target, view.position, 420);
            }
            const prop = propForClip(clip);
            st.propSocket = prop && st.visual.root.getObjectByName(prop.socket);
            if (st.actionRemaining && st.propSocket) {
              assetModels.set(st.propSocket, prop.url, tool => {
                st.spanner = clip === "repair" ? tool?.root : null;
              });
            }
            st.completedRepair = st.actionRemaining > 0 && clip === "repair" &&
              event.repair_outcome === "fully_recovered" &&
              currentRoomId === "room.foundry-corridor" &&
              normKey(event.target_label) === "dynamo";
          }
          st.visual.play(walking ? "walk" : "idle");
          st.visual.update(dt);
          if (!walking && !st.targetEnt && !st.pendingAction && !(st.actionRemaining > 0)) {
            st.idleSeconds = (st.idleSeconds || 0) + dt;
            st.glance?.sample(st.idleSeconds);
          } else st.idleSeconds = 0;
          st.contact = null;
          if ((st.atDial || st.repairBoot || st.spanner?.parent) && st.actionRemaining > 0) {
            // Use the mixer time advanced on this frame, including the first tick.
            const phase = (st.clipDuration - st.actionRemaining + st.firstActionStep) / st.clipDuration;
            if (st.atDial) st.surveyPose = surveyInspection(st.visual.root, st.targetEnt, phase);
            plantRepairBoot(st.repairBoot, phase);
            if (st.spanner?.parent && st.targetEnt?.face && roomVisual) {
              st.contact = repairContact(st.spanner, st.targetEnt.face, roomVisual.root.scale.z, phase);
            }
          }
        }
        // Stride bob + subtle forward lean & lateral roll when walking; gentle breathing + working sway when idle
        st.rig.bodyGroup.position.y = 0.09 + (walking
          ? Math.abs(Math.sin(sec * 9.5 + st.phase)) * 0.035
          : Math.sin(sec * 2.1 + st.phase) * 0.024);
        st.rig.bodyGroup.rotation.x = walking
          ? 0.09
          : (st.effAct ? Math.sin(sec * 3.8 + st.phase) * 0.04 : 0);
        st.rig.bodyGroup.rotation.z = walking ? Math.sin(sec * 9.5 + st.phase) * 0.055 : 0;
        if (st.rig.headGroup) {
          st.rig.headGroup.rotation.y = walking ? 0 : Math.sin(sec * 1.15 + st.phase) * 0.14;
        }
        if (st.rig.armGroup) {
          st.rig.armGroup.rotation.x = walking
            ? Math.sin(sec * 9.5 + st.phase) * 0.42
            : (st.effAct ? -0.45 + Math.sin(sec * 5.2 + st.phase) * 0.24 : Math.sin(sec * 1.6 + st.phase) * 0.08);
        }
        if (st.rig.floatProp && st.rig.floatProp.userData.baseY !== undefined) {
          st.rig.floatProp.position.y = st.rig.floatProp.userData.baseY
            + Math.sin(sec * 2.8 + st.phase) * 0.025;
        }
        if (followHandle === st.handle && !spectatorMoved && !tween && walking) {
          controls.target.lerp(new Vector3(st.x, 1.25 + st.root.position.y, st.z), Math.min(1, dt * 4));
        }
      }
      roomVisual?.update(dt);
      if (anyWalking) {
        shadowsDirty = true;
        declutterDirty = true;
      }

      // Animate verb VFX (harvest beam motes, weld sparks, charter sigil rotation, scanner sweep)
      for (const v of activeVfx) {
        if (v.kind === "harvest") {
          for (const p of v.parts) {
            const t = (sec * 0.72 + p.t0) % 1;
            p.mesh.position.set(
              p.bx + (p.ax - p.bx) * t,
              0.92 + Math.sin(t * Math.PI * 3) * 0.14,
              p.bz + (p.az - p.bz) * t,
            );
          }
        } else if (v.kind === "weld" && v.worker) {
          const point = v.worker.contact;
          v.group.visible = !!point;
          if (!point) continue;
          v.group.position.copy(point);
          const elapsed = v.worker.clipDuration - v.worker.actionRemaining + v.worker.firstActionStep;
          const pulse = Math.sin(elapsed * 22) ** 2;
          v.flash.scale.setScalar(0.035 + 0.03 * pulse);
          v.weldLight.intensity = 0.14 + 0.15 * pulse;
          for (const p of v.parts) {
            const t = (elapsed * 3.2 + p.phase) % 1;
            p.mesh.position.set(Math.cos(p.ang) * 0.19 * t,
              t * (0.24 + 0.13 * Math.sin(p.ang) - 0.54 * t), 0.21 * t);
            p.mesh.scale.setScalar(0.022 * (1 - t));
          }
        } else if (v.kind === "weld") {
          for (const p of v.parts) {
            const t = (sec * 1.95 + p.phase) % 1;
            const r = 0.14 + t * 0.72;
            p.mesh.position.set(
              p.wx + Math.cos(p.ang + sec * 2.4) * r,
              0.8 + t * 1.05 - t * t * 0.55,
              p.wz + Math.sin(p.ang + sec * 2.4) * r,
            );
            p.mesh.scale.setScalar(0.11 * (1 - t * 0.72));
          }
          if (v.flash) v.flash.scale.setScalar(0.2 + Math.abs(Math.sin(sec * 18)) * 0.14);
          if (v.weldLight) v.weldLight.intensity = 2.6 + Math.abs(Math.sin(sec * 16)) * 1.4;
        } else if (v.kind === "charter") {
          for (const p of v.parts) p.mesh.rotation.z = sec * p.spin;
        } else if (v.kind === "inspection") {
          const angle = inspectionAngle(v.worker, v.group.position);
          v.group.visible = angle !== null;
          if (v.worker.atDial && v.face?.survey) {
            // This is a transient inspection highlight, never a changed dial reading.
            v.group.visible = angle !== null && !!v.worker.surveyPose?.contact;
            if (v.group.visible) v.group.rotation.z = v.worker.surveyPose.sweep * Math.PI;
          } else if (angle !== null && v.face) {
            v.group.rotation.z = angle;
          } else if (angle !== null) {
            v.group.rotation.y = angle;
            v.group.scale.setScalar(inspectionRadius(v.worker, v.group.position, v.worker.rig.groundRing.scale.x));
          }
        } else if (v.kind === "scan") {
          for (const p of v.parts) {
            p.mesh.rotation.y = p.baseYaw + Math.sin(sec * 1.45) * 0.5;
            if (p.floorScan) p.floorScan.scale.setScalar(1.08 + Math.sin(sec * 3.0) * 0.12);
          }
        }
      }

      if (!document.hidden) busy = true;
    }

    const mechanic = agentStates.get(followHandle);
    // The arcade leaves no room to dolly back. Widen the portrait lens
    // through the repair instead, keeping the tool and the endplate in view.
    const working = mechanic?.repairBoot && mechanic.targetEnt?.face && !spectatorMoved;
    const lens = working ? repairLens(camera.aspect) : 36;
    if (camera.fov !== lens) {
      camera.fov = reduce || Math.abs(lens - camera.fov) < 0.04
        ? lens : camera.fov + (lens - camera.fov) * (1 - Math.exp(-dt * 10));
      camera.updateProjectionMatrix();
      declutterDirty = true;
      if (camera.fov !== lens) busy = true;
    }
    if (mechanic?.repairBoot) mechanic.rig.ringMat.opacity = working && mechanic.actionRemaining > 0 ? 0.32 : 0.96;
    if (mechanic?.atDial) mechanic.rig.ringMat.opacity = !spectatorMoved && mechanic.actionRemaining > 0 ? 0.32 : 0.96;
    controls.minDistance = mechanic?.repairBoot && mechanic.targetEnt?.face ? 2.45 : 3.8;
    if (controls.enableDamping) updateOrbit();
    if (shadowsDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowsDirty = false;
    }
    // Portrait framing moves the camera back. Keep the same optical depth at the deck.
    scene.fog.density = (currentRoomId === "room.foundry-corridor" ? 0.014 : 0.011) * Math.min(1, 28 / camera.position.distanceTo(controls.target));
    updateCutaways();
    updateRim?.();
    if (!reduce && !paused && !document.hidden && resolution.sample(now)) {
      renderer.setPixelRatio(resolution.ratio);
    }
    viewCamera = camera;
    if (cameraPreset === 2 && !followHandle && agentStates.size &&
        hallView(camera.position, controls.target, currentRoomId, lifted.position)) {
      lifted.projectionMatrix.copy(camera.projectionMatrix);
      lifted.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      lifted.lookAt(controls.target);
      viewCamera = lifted;
    }
    renderer.render(scene, viewCamera);
    labels.render(scene, viewCamera);
    if (declutterDirty || tween) {
      declutter();
      declutterDirty = false;
    }
    if (busy) request();
  }

  function update(live, roomId, nextCtx) {
    if (disposed || !live || !roomId) return;
    lastLive = live;
    if (live.freshness !== "live") roomVisual?.reset();
    lastCtx = nextCtx || {};
    const prevRoomId = currentRoomId;
    const prevFollow = followHandle;
    if (typeof lastCtx.followHandle === "string") followHandle = lastCtx.followHandle;
    if (typeof lastCtx.selectedEntity === "string") selectedEntity = lastCtx.selectedEntity;

    const room = (live.rooms || []).find((r) => r && r.room_id === roomId);
    if (!room) return;

    const mapRoom = (lastCtx.map && lastCtx.map.base && Array.isArray(lastCtx.map.base.rooms))
      ? lastCtx.map.base.rooms.find((r) => r && r.room_id === roomId)
      : null;
    const bands = {
      pressure: room.pressure_band
        ? String(room.pressure_band)
        : (mapRoom && mapRoom.pressure_band ? String(mapRoom.pressure_band) : ""),
      scar: room.scar_band
        ? String(room.scar_band)
        : (mapRoom && mapRoom.scar_band ? String(mapRoom.scar_band) : ""),
    };

    const sig = JSON.stringify({
      roomId,
      bands,
      fossil: Boolean(room.scar_fossilized),
      lore: room.lore_state ? `${room.lore_state}:${room.lore_label || ""}` : "",
      tradition: room.tradition_status ? `${room.tradition_status}:${Boolean(room.tradition_inherited)}:${Boolean(room.tradition_schism)}` : "",
      selectedEntity,
      exits: (room.exits || []).map((x) => `${x.direction}:${x.to_room_id}:${x.to_room_name}`),
      entities: (room.entities || []).map((e) => `${e.label}:${e.displayCount || 1}:${e.entity_type}:${e.condition_band || ""}:${Boolean(e.in_progress)}:${Boolean(e.unclaimed)}:${Boolean(e.scar)}`),
      traces: (room.traces || []).slice(0, 4).map((t) => (typeof t === "string" ? t : `${t.kind}:${t.text}`)),
    });

    const roomChanged = roomId !== prevRoomId;
    if (roomChanged) {
      currentRoomId = roomId;
      clearDynamic();
    }

    if (sig !== currentRoomSig) {
      currentRoomSig = sig;
      clearRoomShell();
      const theme = roomTheme(roomId);
      hearth.color.setHex(bands.pressure === "high" ? 0xff8818 : theme.hearthHex);
      baseHearthInt = theme.hearthInt + 0.35 + (bands.pressure === "high" ? 1.2 : bands.pressure === "moderate" ? 0.6 : 0);
      hearth.intensity = baseHearthInt;
      fillLight.color.setHex(bands.scar === "deep" ? 0x9b6dff : theme.accent);

      // Reuse the existing light budget. Reset all overrides when leaving the Foundry.
      const forge = roomId === "room.foundry-corridor";
      sun.intensity = forge ? 1.08 : 2.75;
      hemi.intensity = forge ? 1.12 : 1.03;
      rim.intensity = forge ? 1.68 : 1.06;

      hearth.position.set(...(forge ? [-5.04, 1.18, -2.48] : [0, 3.4, -1.6]));
      coveBounce.position.set(...(forge ? [3.08, 3.75, 0.2] : [-5.4, 3.6, -4.8]));
      coveBounce.intensity = forge ? 7.3 : 7.8;
      fillLight.position.set(...(forge ? [-1.1, 3.6, 2.2] : [4.5, 2.8, 3.5]));
      fillLight.intensity = forge ? 6.6 : 3.35;
      if (forge) {
        if (bands.scar !== "deep") fillLight.color.setHex(0xffcb91);
        hearth.color.setHex(bands.pressure === "high" ? 0xff5814 : 0xff862e);
        baseHearthInt += 14;
        hearth.intensity = baseHearthInt;
      }
      // The two lower districts sit inside excavated shafts. Suppress the
      // open horizon and put the light on the work surface below the rim.
      const buried = theme.kind === "vault" || theme.kind === "archive";
      if (skyWall) skyWall.visible = !buried;
      if (buried) {
        sun.intensity = 0.54;
        hemi.intensity = 0.69;
        rim.intensity = 1.48;
        coveBounce.intensity = 12;
        coveBounce.position.set(-3.8, 3.25, -3.15);
        fillLight.position.set(3.4, 2.65, 2.65);
        fillLight.intensity = 7.8;
        hearth.position.set(0, 3.15, -3.1);
        baseHearthInt += 6.2;
        hearth.intensity = baseHearthInt;
      }
      const pools = workstationLight(theme.kind);
      if (pools) {
        const { task, bounce, fill, sun: daylight } = pools;
        sun.intensity = daylight;
        rim.intensity = 1.52;
        hearth.position.set(task[0], task[1], task[2]);
        baseHearthInt += task[3];
        hearth.intensity = baseHearthInt;
        coveBounce.position.set(bounce[0], bounce[1], bounce[2]);
        coveBounce.intensity = bounce[3];
        fillLight.position.set(fill[0], fill[1], fill[2]);
        fillLight.intensity = fill[3];
      }
      const fallbackShell = new Group();
      roomGroup.add(fallbackShell);
      buildExteriorContext(roomGroup, theme);
      buildCutawayShell(fallbackShell, theme, bands);
      buildRoomCenterpiece(fallbackShell, theme);
      authoredShell = fallbackShell;
      if (!authoredRoom) {
        authoredRoom = new Group();
        scene.add(authoredRoom);
      }
      gallery = new Group();
      roomGroup.add(gallery);
      gallery.visible = !!roomVisual;
      dressGallery(gallery, theme.kind, room.exits || []);
      if (roomVisual) authoredShell.visible = false;
      assetModels.set(authoredRoom, districtAsset(roomId, "room"), visual => {
        cutaways.length = 0;
        roomVisual = visual;
        gallery.visible = !!visual;
        authoredShell.visible = !visual;
        if (!visual) return;
        visual.root.userData.watchDistrict = roomId;
        visual.root.scale.set(1.31, 1, 1.39);
        visual.root.traverse(node => {
          if (node.userData.cutaway === true && (
            ["cutaway_east_post", "cutaway_dynamo_pipe"].includes(node.name) ||
            (roomId === "room.transit-ring" && (stationBays.has(node.name) || node.name === "cutaway_station_span")))) {
            cutaways.push(node);
          }
          if (node.isMesh) node.receiveShadow = true;
        });
        alignAuthoredWorkstations();
        // Resolve idle placements on async load without consuming any activity.
        declutterDirty = true;
        const reserve = roomPositions([...entityPositions.values(), ...Array.from(agentStates.values())
          .filter(st => st.targetEnt).map(st => ({ x: st.tx, z: st.tz }))], furniture, currentRoomId);
        for (const st of agentStates.values()) {
          if (st.targetEnt) continue;
          const [x, z] = reserve(null, st);
          if (x === st.tx && z === st.tz) continue;
          st.x = st.tx = x;
          st.z = st.tz = z;
          st.root.position.set(x, gateHeight(currentRoomId, x, z), z);
          st.root.rotation.y = st.yaw = st.tyaw = Math.atan2(-x, -1.6 - z);
        }
        const followed = agentStates.get(followHandle);
        if (followed && !spectatorMoved) {
          const view = agentFocusView(followed);
          easeTo(view.target, view.position, 360);
        }
      });
      buildExitPortals(roomGroup, room.exits || []);
      buildEntities(roomGroup, room.entities || []);
      alignAuthoredWorkstations();
      buildTracePlaques(roomGroup, room.traces || []);
      buildDeepTimeProps(roomGroup, room, bands);
      shadowsDirty = true;
    }

    syncAgentsAndActivity(live, room, framed && !roomChanged && !reduce && !paused && live?.freshness === "live");
    shadowsDirty = true;
    declutterDirty = true;

    if (!framed || roomChanged) {
      framed = true;
      spectatorMoved = false;
      const st = followHandle ? agentStates.get(followHandle) : null;
      const v = st ? agentFocusView(st) : defaultView();
      if (roomChanged && prevRoomId && !reduce) {
        easeTo(v.target, v.position, 480);
      } else {
        controls.target.copy(v.target);
        camera.position.copy(v.position);
        updateOrbit();
      }
    } else if (followHandle !== prevFollow) {
      spectatorMoved = false;
      const st = followHandle ? agentStates.get(followHandle) : null;
      const v = st ? agentFocusView(st) : defaultView();
      easeTo(v.target, v.position, 520);
    }

    request();
  }

  // Raycast picking on canvas: click portals -> navigate, click agents -> follow, click entities -> select
  const ray = new Raycaster();
  const ndc = new Vector2();
  let down = null;
  const onDown = (ev) => { down = { x: ev.clientX, y: ev.clientY }; };
  const onUp = (ev) => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) { down = null; return; }
    down = null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, viewCamera);
    const hits = ray.intersectObjects([dynamicGroup, roomGroup], true);
    for (const h of hits) {
      const ud = h.object && h.object.userData;
      if (!ud) continue;
      if (ud.agentHandle) { onFollowAgent(followHandle === ud.agentHandle ? "" : ud.agentHandle); return; }
      if (ud.exitRoomId) { onNavigateRoom(ud.exitRoomId); return; }
      if (ud.entityLabel) { onSelectEntity(ud.entityLabel); return; }
    }
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  controls.addEventListener("start", () => { spectatorMoved = true; tween = null; });
  controls.addEventListener("change", () => { declutterDirty = true; request(); });

  const onKeyPreset = (ev) => {
    const tag = ev.target && ev.target.tagName ? String(ev.target.tagName).toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (ev.key === "1" || ev.key === "2" || ev.key === "3") {
      setCameraPreset(Number(ev.key));
    } else if (ev.key === "l" || ev.key === "L") {
      const next = labelMode === "focus" ? "all" : labelMode === "all" ? "clean" : "focus";
      setLabelMode(next);
    }
  };
  frame.addEventListener("keydown", onKeyPreset);

  const resetBtn = opts.reset;
  const onReset = () => reset();
  if (resetBtn) resetBtn.addEventListener("click", onReset);

  const onVisible = () => { resolution.reset(); if (!document.hidden && dirty) { dirty = false; request(); } };
  document.addEventListener("visibilitychange", onVisible);

  const onContextLost = (ev) => {
    ev.preventDefault();
    contextLost = true;
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    clearTimeout(contextTimeout);
    contextTimeout = setTimeout(onLost, 3000);
  };
  const onContextRestored = () => {
    clearTimeout(contextTimeout);
    resolution.reset();
    contextLost = false;
    lastFrameAt = 0;
    shadowsDirty = true;
    declutterDirty = true;
    request();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(size) : null;
  if (ro) ro.observe(frame);
  else window.addEventListener("resize", size);
  size();

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frameId) cancelAnimationFrame(frameId);
    assetModels.close();
    clearDynamic();
    clearRoomShell();
    if (authoredRoom) scene.remove(authoredRoom);
    disposeGroup(envGroup);
    if (sun.shadow && typeof sun.shadow.dispose === "function") sun.shadow.dispose();
    if (typeof hemi.dispose === "function") hemi.dispose();
    if (typeof sun.dispose === "function") sun.dispose();
    if (typeof rim.dispose === "function") rim.dispose();
    if (typeof hearth.dispose === "function") hearth.dispose();
    if (typeof fillLight.dispose === "function") fillLight.dispose();
    if (typeof coveBounce.dispose === "function") coveBounce.dispose();
    for (const geo of Object.values(shared)) geo.dispose();
    deckFinish?.dispose();
    inlayTexture?.dispose();
    surveyTexture?.dispose();
    if (haloTexture) haloTexture.dispose();
    if (shaftTexture) shaftTexture.dispose();
    if (skyTexture) skyTexture.dispose();
    for (const pbr of floorPbrCache.values()) if (pbr) pbr.dispose();
    floorPbrCache.clear();
    if (wallTex) wallTex.dispose();
    if (coveSpill) coveSpill.dispose();
    for (const texture of wearCache.values()) texture?.dispose();
    wearCache.clear();
    if (envRig) envRig.dispose();
    controls.dispose();
    controls.stopListenToKeyEvents();
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointerup", onUp);
    frame.removeEventListener("keydown", onKeyPreset);
    clearTimeout(contextTimeout);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    document.removeEventListener("visibilitychange", onVisible);
    if (resetBtn) resetBtn.removeEventListener("click", onReset);
    if (ro) ro.disconnect();
    else window.removeEventListener("resize", size);
    labelRoot.replaceChildren();
    try {
      const gl = renderer.getContext();
      if (gl && typeof gl.pixelStorei === "function") {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
    } catch (e) {}
    renderer.dispose();
  }

  return { update, followAgent, reset, setLabelMode, setCameraPreset, dispose, pause };
}

if (typeof window !== "undefined") window.NoemaWatchRoomStage = { mount };
