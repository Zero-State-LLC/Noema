// Display coordinates only. A public location does not establish a travel route.
const plaza = [
  [-2.8, 2.6], [2.8, 1.4], [0.2, 4.4], [-4.4, 4],
  [4.3, 3.8], [-4.7, -1.6], [3.4, -1.2], [0, 0.8],
];
for (const z of [5.4, 3.9, 2.4, 0.9, -0.6, -2.1, -3.6, -5.1]) {
  for (let x = -6; x <= 6; x += 1.5) {
    if (Math.hypot(x, z + 1.6) > 2.7) plaza.push([x, z]);
  }
}

export function roomPositions(entities = [], furniture = []) {
  const taken = Array.from(entities, entity => [entity.x, entity.z, entity]);
  const clear = ([x, z]) => furniture.every(p => Math.hypot(x - p.x, z - p.z) >= 1.85);
  const free = ([x, z]) => clear([x, z]) && taken.every(([a, b]) => Math.hypot(x - a, z - b) >= 1.2);
  return (target, previous) => {
    const choices = [];
    if (target?.serviceSpot) {
      const [x, z] = target.serviceSpot;
      if (clear([x, z]) && taken.every(([a, b, owner]) => owner === target || Math.hypot(x-a, z-b) >= 1.2)) {
        taken.push([x, z]);
        return [x, z];
      }
    }
    if (previous && previous.targetEnt?.x === target?.x && previous.targetEnt?.z === target?.z) {
      choices.push([previous.tx, previous.tz]);
    }
    if (target) {
      // Fan out around a shared workstation instead of alternating two points.
      for (const angle of [0.65, -0.65, 1.7, -1.7, 2.72, -2.72]) {
        choices.push([
          Math.max(-6.7, Math.min(6.7, target.x + Math.sin(angle) * 1.35)),
          Math.max(-5.7, Math.min(5.7, target.z + Math.cos(angle) * 1.35)),
        ]);
      }
    }
    const spot = choices.find(free) || plaza.find(free) || plaza[taken.length % plaza.length];
    taken.push(spot);
    return spot;
  };
}

export function arrivalPose(x, z, animate, rank) {
  if (!animate) return [x, z];
  // A short settling step keeps simultaneous arrivals in separate lanes.
  // With 1.2 units between targets, a common direction and a 0.38 cap
  // preserve at least 0.82 units even beside a stationary neighbor.
  return [x, Math.min(5.95, z + 0.26 + (rank % 3) * 0.06)];
}

// A standing neighbor can hide the work even when the architecture is clear.
export function blocksFollowView(subject, camera, neighbor) {
  const dx = camera.x - subject.x, dz = camera.z - subject.z;
  const x = neighbor.x - subject.x, z = neighbor.z - subject.z;
  const t = (x * dx + z * dz) / (dx * dx + dz * dz);
  return t > 0 && t < 1 && subject.y + t * (camera.y - subject.y) < 2.08 &&
    Math.hypot(x - t * dx, z - t * dz) < 0.83;
}

// GLTFLoader removes punctuation and substitutes underscores in Object3D.name.
// Preserve the authored anchor name for labels with spaces, punctuation or digits.
export function authoredStation(node) {
  const raw = node.userData?.name || node.name || "";
  return raw.trim().toLowerCase().replace(/^workstation:/, "workstation").replace(/^mechanism:/, "mechanism");
}

// The coach roof extends beyond the generic workstation radius. Use the platform.
export function boardingSpot(room, name, point) {
  if (room === "room.transit-ring" && name === "coach") return [point.x + 0.3, point.z - 2.35];
}
