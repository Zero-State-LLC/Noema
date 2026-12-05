import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AnimationMixer, Group, PerspectiveCamera, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { plantRepairBoot, repairContact, repairLens, repairView } from "../src/watch-repair-contact.js";

// Keep the exact production vertices, skin, animation and transforms. Blank
// materials in-place to avoid requiring a browser image decoder in Node.
async function fixture(name) {
  const bytes = readFileSync(new URL("../public/assets/" + name + ".glb", import.meta.url));
  const json = bytes.subarray(20, 20 + bytes.readUInt32LE(12));
  const doc = JSON.parse(json.toString());
  doc.materials = doc.materials.map(() => ({}));
  json.fill(32);
  json.write(JSON.stringify(doc));
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "",
  );
}

it.each(["room", "inspection"])("keeps both %s spanner jaw rims on the work face during Rivet's stroke", async tier => {
  const room = (await fixture("world/foundry-corridor-room")).scene;
  room.scale.set(1.31, 1, 1.39);
  const pivot = room.getObjectByName("mechanismDynamo").getWorldPosition(new Vector3());
  const face = pivot.clone();
  face.z += 0.17 * room.scale.z;
  const { scene, animations } = await fixture("residents/rivet/" + tier);
  const rig = new Group();
  rig.position.set(pivot.x + 0.23, 0, pivot.z + 0.86);
  rig.rotation.y = Math.atan2(-0.23, -0.86);
  rig.add(scene);
  const mixer = new AnimationMixer(scene);
  const clip = animations.find(c => c.name === "repair");
  mixer.clipAction(clip).play();
  const socket = scene.getObjectByName("socket_tool_grip");
  const tool = (await fixture("props/spanner")).scene;
  socket.add(tool);
  const tips = [];
  tool.traverse(node => { if (node.isMesh && node.name.startsWith("tip")) tips.push(node); });
  expect(tips).toHaveLength(2);
  const foot = scene.getObjectByName("mixamorigRightFoot");
  const boot = [];
  scene.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const skin = node.geometry.attributes.skinIndex;
    for (let i = 0; i < skin.count; i++) {
      if (/RightToeBase|RightFoot/.test(node.skeleton.bones[skin.getX(i)].name)) boot.push([node, i]);
    }
  });
  expect(boot.length).toBeGreaterThan(0);
  // The production skeleton has a wrist but no individual digit joints.
  // Measure skinned pads on opposite sides of the actual 20 mm radius haft.
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true);
  const gripIndex = mesh.morphTargetDictionary.SpannerGrip;
  const delta = mesh.geometry.morphAttributes.position[gripIndex];
  const pads = [];
  for (let i = 0; i < delta.count; i++) {
    if (new Vector3().fromBufferAttribute(delta, i).lengthSq() > 0) pads.push(i);
  }
  expect(pads.length).toBeGreaterThan(250);
  const hands = [];
  const portrait = tier === "room";
  const view = repairView(pivot, portrait);
  const aspect = portrait ? 390 / 844 : 800 / 480;
  const camera = new PerspectiveCamera(repairLens(aspect), aspect, 0.1, 200);
  camera.position.copy(view.position);
  camera.lookAt(view.target);
  camera.updateMatrixWorld();
  for (let frame = 0; frame < 96; frame++) {
    const phase = frame / 96;
    mixer.setTime(clip.duration * phase);
    plantRepairBoot(foot, phase);
    if (frame === 0 || frame === 95) expect(mesh.morphTargetInfluences[gripIndex]).toBe(0);
    scene.updateMatrixWorld(true);
    let sole = Infinity;
    for (const [mesh, i] of boot) {
      sole = Math.min(sole, mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld).y);
    }
    expect(sole).toBeGreaterThan(-0.001);
    expect(sole).toBeLessThan(0.006);
    const point = repairContact(tool, pivot, room.scale.z, phase);
    // Check the actual silhouette at arrival, descent, contact and recovery.
    if ([0, 16, 48, 80, 95].includes(frame)) {
      rig.updateMatrixWorld(true);
      const vertex = new Vector3();
      let extent = 0;
      scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return;
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld).project(camera);
          extent = Math.max(extent, Math.abs(vertex.x), Math.abs(vertex.y));
        }
      });
      expect(extent, tier + " frame " + frame).toBeLessThan(1);
    }
    if (phase < 0.27 || phase > 0.73) {
      expect(point).toBeNull();
      continue;
    }
    hands.push(socket.getWorldPosition(new Vector3()));
    expect(mesh.morphTargetInfluences[gripIndex]).toBeCloseTo(1);
    rig.updateMatrixWorld(true);
    let nearestPad = Infinity;
    const touches = [];
    for (const i of pads) {
      const v = tool.worldToLocal(mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
      if (Math.abs(v.y) > 0.115) continue;
      const radius = Math.hypot(v.x, v.z);
      nearestPad = Math.min(nearestPad, radius);
      if (radius <= 0.021) touches.push(v.setY(0).normalize());
    }
    expect(nearestPad).toBeGreaterThan(0.0198);
    expect(touches.length).toBeGreaterThan(8);
    expect(touches.some(a => touches.some(b => a.dot(b) < -0.95))).toBe(true);
    expect(point).not.toBeNull();
    let nearest = Infinity;
    for (const tip of tips) {
      tip.updateWorldMatrix(true, false);
      let gap = Infinity;
      const vertices = tip.geometry.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        const v = new Vector3().fromBufferAttribute(vertices, i).applyMatrix4(tip.matrixWorld);
        gap = Math.min(gap, v.z - face.z);
        nearest = Math.min(nearest, point.distanceTo(v));
      }
      expect(Math.abs(gap)).toBeLessThan(0.001);
    }
    expect(nearest).toBeLessThan(0.001);
    expect(point.distanceTo(face)).toBeLessThan(0.06);
  }
  expect(hands).toHaveLength(45);
  expect(Math.max(...hands.map(p => p.distanceTo(hands[0])))).toBeGreaterThan(0.06);
  // A blocked service spot must not stretch the skeleton or emit a false hit.
  rig.position.z += 2;
  mixer.setTime(clip.duration / 2);
  const hand = socket.getWorldPosition(new Vector3());
  expect(repairContact(tool, pivot, room.scale.z, 0.5)).toBeNull();
  expect(socket.getWorldPosition(new Vector3()).distanceTo(hand)).toBeLessThan(1e-6);
});

it("keeps a clear desktop and portrait service view through the Foundry arcade", async () => {
  const room = (await fixture("world/foundry-corridor-room")).scene;
  room.scale.set(1.31, 1, 1.39);
  room.updateMatrixWorld(true);
  const pivot = room.getObjectByName("mechanismDynamo").getWorldPosition(new Vector3());
  const face = pivot.clone().add(new Vector3(0, 0, 0.17 * room.scale.z + 0.012));
  const grip = face.clone().add(new Vector3(0.10, -0.10, 0.16));
  const subject = new Vector3(pivot.x + 0.23, 1.16, pivot.z + 0.86);
  const boot = subject.clone().add(new Vector3(0, -0.93, 0.52));
  const brow = subject.clone().add(new Vector3(0, 0.16, -0.28));
  for (const aspect of [800 / 480, 390 / 844]) {
    const { target, position } = repairView(pivot, aspect < 1);
    const camera = new PerspectiveCamera(repairLens(aspect), aspect, 0.1, 200);
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    if (aspect < 1) {
      // The back of the housing disappeared even when the contact point passed.
      const casing = pivot.clone().add(new Vector3(0, 0, -0.52));
      expect(Math.abs(casing.project(camera).x)).toBeLessThan(0.9);
    }
    expect(position.distanceTo(target)).toBeGreaterThan(2.45);
    expect(position.x).toBeGreaterThan(subject.x + 2);
    for (const point of [subject, target, face, grip, boot, brow]) {
      const ray = point.clone().sub(position);
      const far = ray.length();
      const hits = new Raycaster(position, ray.normalize(), 0, far).intersectObject(room, true);
      expect(hits.map(hit => hit.object.name)).toEqual([]);
      const projected = point.clone().project(camera);
      expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(0.96);
    }
    expect(Math.abs(face.clone().project(camera).x - brow.clone().project(camera).x)).toBeGreaterThan(0.12);
  }
});

it.each([
  ["relay-quarter", "field encoder"],
  ["generator-hall", "turbine 01"],
  ["storage-district", "delivery cart"],
  ["archive", "gallery steps"],
  ["outer-works", "survey plans"],
])("matches public names against the unsanitized %s anchor", async (room, name) => {
  const { authoredStation } = await import("../src/watch-room-blocking.js");
  const { scene } = await fixture("world/" + room + "-room");
  const hits = [];
  scene.traverse(node => {
    if (authoredStation(node) === "workstation" + name) hits.push(node);
  });
  expect(hits).toHaveLength(1);
  expect(hits[0].name).not.toContain(" ");
});
it("retains the wide fallback desktop and portrait service view through the Foundry arcade", async () => {
  const room = (await fixture("world/foundry-corridor-room")).scene;
  room.scale.set(1.31, 1, 1.39);
  room.updateMatrixWorld(true);
  const pivot = room.getObjectByName("mechanismDynamo").getWorldPosition(new Vector3());
  const face = pivot.clone().add(new Vector3(0, 0, 0.17 * room.scale.z + 0.012));
  const grip = face.clone().add(new Vector3(0.10, -0.10, 0.16));
  const subject = new Vector3(pivot.x + 0.23, 1.16, pivot.z + 0.86);
  const target = subject.clone().lerp(new Vector3(pivot.x, 0.9, pivot.z), 0.24);
  const yaw = Math.atan2(-0.23, -0.86) - 2.55;
  for (const offset of [new Vector3(0, 2.75, 5.8), new Vector3(0, 4.2, 7.1)]) {
    const camera = offset.applyAxisAngle(new Vector3(0, 1, 0), yaw).add(target);
    for (const point of [subject, target, face, grip]) {
      const ray = point.clone().sub(camera);
      const far = ray.length();
      const hits = new Raycaster(camera, ray.normalize(), 0, far).intersectObject(room, true);
      expect(hits.map(hit => hit.object.name)).toEqual([]);
    }
  }
});
