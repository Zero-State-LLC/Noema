import { Color, InstancedMesh, MeshStandardMaterial, Object3D } from "three";

const STEEL = 0x637887;
const IRON = 0x344455;
const COPPER = 0xae7946;

// Static, non-pickable cladding. One draw per assembly, regardless of rib count.
// The stage owns the shared unit cube. Individual assemblies own their buffers.
export function ironwork(cube, parts) {
  const mesh = new InstancedMesh(cube, new MeshStandardMaterial({
    roughness: 0.53, metalness: 0.54,
  }), parts.length);
  const transform = new Object3D();
  const tint = new Color();
  parts.forEach(([x, y, z, w, h, d, color, tilt = 0], i) => {
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.z = tilt;
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    mesh.setColorAt(i, tint.setHex(color));
  });
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  return mesh;
}

// Leave a continuous open channel for the canonical solid or dashed route core.
export function conduitRails(length) {
  const parts = [];
  const bays = Math.min(32, Math.max(1, Math.floor(length / 0.48)));
  const pitch = length / bays;
  for (const side of [-1, 1]) {
    parts.push([side * 0.162, -0.001, 0, 0.034, 0.052, length, STEEL]);
    for (let i = 0; i < bays; i++) {
      const z = (i + 0.5) * pitch - length / 2;
      parts.push([side * 0.132, -0.002, z, 0.138, 0.074, Math.min(0.075, pitch / 2),
        i % 4 === 0 ? COPPER : IRON]);
    }
  }
  return parts;
}

export function generatorFins() {
  const parts = [];
  for (const side of [-1, 1]) {
    const x = side * 0.742;
    parts.push([x, 0.085, -0.56, 0.37, 0.17, 0.8, IRON]);
    for (let i = 0; i < 7; i++) {
      const height = 0.31 + 0.36 * (1 - i / 6);
      parts.push([x, 0.17 + height / 2, -0.892 + i * 0.11, 0.265, height, 0.054,
        i === 0 || i === 6 ? COPPER : STEEL, -side * 0.13]);
    }
    parts.push([side * 0.91, 0.29, -0.56, 0.045, 0.048, 0.8, COPPER]);
  }
  return parts;
}

export function relayTruss() {
  const parts = [];
  for (const side of [-1, 1]) {
    parts.push([0.5 + side * 0.16, 0.61, -0.52, 0.045, 0.89, 0.045, STEEL]);
    for (let i = 0; i < 3; i++) {
      parts.push([0.5, 0.318 + i * 0.282, -0.49, 0.034, 0.43, 0.037, STEEL, side * 0.85]);
    }
    parts.push([-0.58 + side * 0.142, 0.26, -0.74, 0.046, 0.58, 0.05, COPPER, side * 0.49]);
  }
  // Receiver cabinet and front louvers beside the secondary mast.
  parts.push([-0.28, 0.174, -0.51, 0.54, 0.348, 0.395, IRON]);
  for (let i = 0; i < 4; i++) {
    parts.push([-0.28, 0.06 + i * 0.075, -0.3, 0.47, 0.03, 0.058, STEEL]);
  }
  return parts;
}
