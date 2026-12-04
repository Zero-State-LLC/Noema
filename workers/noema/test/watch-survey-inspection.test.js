import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AnimationMixer, Group, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { roomPositions } from "../src/watch-room-blocking.js";
import { inspectionFace, surveyInspection } from "../src/watch-room-stage-client.js";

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

it.each(["room", "inspection"])("places Aphelia's %s fingertips on the real Survey dial and releases the pose", async tier => {
  const room = (await fixture("world/outer-works-room")).scene;
  room.scale.set(1.31, 1, 1.39);
  room.updateMatrixWorld(true);
  const anchor = room.getObjectByName("workstationsurvey").getWorldPosition(new Vector3());
  const face = inspectionFace("room.outer-works", "survey", room.scale);
  const station = { x: anchor.x, z: anchor.z, inspectionFace: face };
  const { scene, animations } = await fixture("residents/aphelia/" + tier);
  const rig = new Group();
  rig.add(scene);
  rig.position.set(anchor.x - 0.21, 0, anchor.z - 0.13);
  rig.rotation.y = Math.PI;
  const mixer = new AnimationMixer(scene);
  const clip = animations.find(c => c.name === "observe");
  mixer.clipAction(clip).play();
  const hand = scene.getObjectByName("mixamorigRightHand");
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true);
  const fingers = [];
  const skin = mesh.geometry.attributes.skinIndex;
  for (let i = 0; i < skin.count; i++) {
    const bone = mesh.skeleton.bones[skin.getX(i)];
    if (bone === hand || bone.parent === hand) fingers.push(i);
  }
  const head = scene.getObjectByName("mixamorigHead");
  const stroke = [];
  for (let i = 0; i <= 50; i++) {
    const phase = i / 50;
    mixer.setTime(phase * clip.duration);
    const idle = hand.getWorldPosition(new Vector3());
    const restingHead = head.quaternion.clone();
    const pose = surveyInspection(scene, station, phase);
    expect(!!pose?.contact).toBe(i >= 16 && i <= 36);
    if (pose?.contact) {
      expect(head.quaternion.angleTo(restingHead)).toBeGreaterThan(0.3);
      rig.updateMatrixWorld(true);
      const points = fingers.map(index => mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld));
      const tip = points.sort((a, b) => a.z - b.z)[0];
      const hit = new Raycaster(tip.clone().add(new Vector3(0, 0, 0.05)), new Vector3(0, 0, -1), 0, 0.1).intersectObject(room, true)[0];
      expect(hit?.object.name).toContain("Ivory");
      expect(Math.abs(hit.point.z - tip.z)).toBeLessThan(0.001);
      stroke.push(tip.x);
    }
    pose?.restore();
    expect(head.quaternion.equals(restingHead)).toBe(true);
    expect(hand.getWorldPosition(new Vector3()).distanceTo(idle)).toBeLessThan(1e-6);
  }
  expect(stroke.at(-1) - stroke[0]).toBeGreaterThan(0.03);
  rig.position.x += 2;
  const idle = hand.getWorldPosition(new Vector3());
  expect(surveyInspection(scene, station, 0.5)).toBeNull();
  expect(hand.getWorldPosition(new Vector3()).distanceTo(idle)).toBeLessThan(1e-6);
});

it("only reserves the survey dial once and never treats a plans desk as the instrument", () => {
  const scale = { x: 1.31, z: 1.39 };
  const survey = { x: 4.61, z: 4.36, serviceSpot: [4.4, 4.23] };
  const reserve = roomPositions([survey]);
  expect(reserve(survey)).toEqual(survey.serviceSpot);
  expect(reserve(survey)).not.toEqual(survey.serviceSpot);
  expect(inspectionFace("room.outer-works", "survey plans", scale)).toBeNull();
  expect(inspectionFace("room.archive", "survey", scale)).toBeNull();
  expect(surveyInspection(new Group(), { inspectionFace: inspectionFace("room.outer-works", "survey", scale) }, 0.5)).toBeNull();
});
