import { Color, InstancedMesh, MeshStandardMaterial, Object3D } from "three";

const STEEL = 0x637887;
const IRON = 0x344455;
const COPPER = 0xae7946;

// Cladding ignores picks by default. One draw per assembly, regardless of rib count.
// The stage owns the shared unit cube. Individual assemblies own their buffers.
export function ironwork(cube, parts, pickable = false) {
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
  if (!pickable) mesh.raycast = () => {};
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

/** Use the same public handle cues in both views. */
export function overviewRoleKind(handle) {
  const s = String(handle || "").toLowerCase();
  if (s.includes("archivist")) return "archivist";
  if (s.includes("custodian") || s.includes("maint")) return "custodian";
  if (s.includes("surveyor")) return "surveyor";
  if (s.includes("quartermaster")) return "quartermaster";
  if (s.includes("founder") || s.includes("speaker")) return "civic";
  return "operator";
}

/** Single static chassis draw. The head scans independently; limbs stay planted.
 * Offset boots along Z to preserve the stride even from high camera angles.
 * These are structural parts only. The ring and visor own the public cues.
 */
export function automatonFrame(roleKind, articulated = false) {
  const steel = 0x798e9a, joint = 0x28313a, ceramic = 0xc8c3ad, brass = 0xae7746;
  const parts = [
    [0, 0.297, 0, 0.197, 0.071, 0.139, joint],
    [0, 0.453, -0.089, 0.156, 0.217, 0.074, steel],
    [0, 0.55, 0, 0.109, 0.104, 0.096, joint],
    [0, 0.426, 0.088, 0.109, 0.043, 0.022, ceramic],
  ];
  for (const side of [-1, 1]) {
    const step = side * 0.038;
    parts.push(
      [side * 0.091, 0.036, step + 0.022, 0.108, 0.066, 0.165, joint],
      [side * 0.091, 0.064, step + 0.046, 0.098, 0.034, 0.104, steel],
      [side * 0.087, 0.131, step, 0.074, 0.149, 0.081, steel, side * 0.055],
      [side * 0.081, 0.182, step + 0.041, 0.079, 0.064, 0.055, brass],
      [side * 0.07, 0.233, step * 0.53, 0.089, 0.115, 0.092, joint, side * 0.19],
      [side * 0.159, 0.489, 0, 0.108, 0.103, 0.164, ceramic, -side * 0.15],
    );
    if (articulated && side === 1) continue; // Room gestures own the right forearm.
    parts.push(
      [side * 0.174, 0.413, 0, 0.063, 0.127, 0.074, joint, side * 0.16],
      [side * 0.188, 0.337, 0.023, 0.079, 0.105, 0.102, steel, -side * 0.1],
      [side * 0.182, 0.271, 0.051, 0.059, 0.057, 0.069, joint],
    );
  }
  if (!articulated && roleKind === "quartermaster") {
    parts.push([0, 0.45, -0.137, 0.25, 0.249, 0.114, brass]);
  }
  return parts;
}
