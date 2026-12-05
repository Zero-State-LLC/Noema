import { AnimationMixer, LoopOnce } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export const load = (url) => loader.loadAsync(url);

export function instantiate(asset) {
  const root = clone(asset.scene);
  const mixer = asset.animations.length ? new AnimationMixer(root) : null;
  const clips = new Map(asset.animations.map(clip => [clip.name.toLowerCase(), clip]));
  let current;
  let once = false;
  if (mixer) mixer.addEventListener("finished", (event) => {
    if (event.action === current) once = false;
  });
  return {
    root,
    play(name, single = false) {
      if (once && !single) return;
      const clip = clips.get(name);
      if (!clip) return;
      const action = mixer.clipAction(clip);
      if (!single && current === action) return;
      // LoopOnce otherwise restores the bind pose for the frame between the
      // finished event and the next idle request. Release the held final pose
      // before the replacement action samples so it cannot dilute the new pose.
      if (current?.paused && current !== action) current.stop();
      // A static view samples time zero only. Blend only from an existing pose.
      const blend = current && current !== action && current.isRunning();
      if (blend) current.fadeOut(0.18);
      current = action.reset().setEffectiveWeight(1);
      once = single;
      current.clampWhenFinished = single;
      if (single) current.setLoop(LoopOnce, 1);
      if (blend) current.fadeIn(0.18);
      current.play();
      return clip.duration;
    },
    update(dt) { mixer?.update(dt); },
    reset() {
      mixer?.stopAllAction();
      current = null;
      once = false;
    },
    dispose() {
      mixer?.stopAllAction();
      mixer?.uncacheRoot(root);
      root.traverse(node => { if (node.isSkinnedMesh) node.skeleton.dispose(); });
    },
  };
}

export function dispose(asset) {
  const geometries = new Set(), materials = new Set(), textures = new Set(), images = new Set();
  asset.scene.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    if (node.isSkinnedMesh) node.skeleton.dispose();
    for (const material of [node.material].flat()) {
      if (material) materials.add(material);
    }
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    if (texture.image?.close) images.add(texture.image);
    texture.dispose();
  }
  for (const image of images) image.close();
  for (const geometry of geometries) geometry.dispose();
}
