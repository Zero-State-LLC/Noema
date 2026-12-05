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

export function roomPositions(entities = [], furniture = [], room) {
  const taken = Array.from(entities, entity => [entity.x, entity.z, entity]);
  const clear = ([x, z]) => furniture.every(p => Math.hypot(x - p.x, z - p.z) >= (p.clearance ?? 1.85));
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
    // Keep idle arrivals on the concourse, clear of the parked coach. Prior spots win.
    if (!target && room === "room.transit-ring") choices.push([1.45, -0.65]);
    // Keep arrivals on the public medallion, away from the market cart canopy.
    if (!target && room === "room.civic-exchange") choices.push([0, 0.65]);
    // Keep the first idle arrival in the aisle between the hoists, beyond the desk canopy.
    if (!target && room === "room.storage-district") choices.push([0.2, 0.8]);
    if (!target && room === "room.infrastructure-vault") choices.push([0.1, 0.55]);
    if (!target && room === "room.relay-quarter") choices.push([1.4, -0.45], [-0.6, 0.45]);
    // Keep the idle position clear of the striped canopy in the west orbit.
    if (!target && room === "room.outer-works") choices.push([1.4, 0.45]);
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

// For a 1.16 m aim point, keep the lens just above a 1.84 m eye line.
// Preserve distance so that boots, hats and the selection ring stay in frame.
export function idleFollowOffset(portrait, resident) {
  // Aphelia's broad, sloping hat needs a nearly horizontal sightline.
  if (resident === "aphelia") return portrait ? [0, 0.61, 5.61] : [0, 0.61, 4.28];
  return portrait ? [0, 1.48, 5.46] : [0, 1.1, 4.18];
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
  if (room === "room.frontier-gate" && name === "boundary") return [point.x + 0.9, point.z + 0.53];
  if (room === "room.civic-exchange" && name === "exchange") return [point.x - 0.54, point.z + 1.27];
  if (room === "room.relay-quarter" && name === "field encoder") return [point.x + 1.21, point.z + 1.08];
  if (room === "room.transit-ring" && name === "coach") return [point.x + 0.3, point.z - 2.35];
}

// Frontier observation decks and five treads in the exported room's X/Z scale.
export function gateHeight(room, x, z) {
  if (room !== "room.frontier-gate") return 0;
  const lateral = Math.abs(Math.abs(x) / 1.31 - 3.86);
  const depth = -z / 1.39;
  if (lateral <= 1.175 && depth >= 1.41 && depth <= 3.83) return 0.84;
  if (lateral > 0.81 || depth < 0.325 || depth >= 1.41) return 0;
  const tread = Math.min(4, Math.floor((depth - 0.325) / 0.23));
  return 0.129 + 0.134 * tread;
}

// Enter and leave the raised inspection station from the foot of its stairs.
export function gateWaypoint(room, x, z, tx, tz) {
  if (room !== "room.frontier-gate") return null;
  const center = 3.86 * 1.31;
  const onStairs = (a, b) => Math.abs(a - center) <= 0.95 && b <= 0.05;
  const atStation = (a, b) => Math.abs(a - center) <= 0.95 && b < -1.95;
  if ((atStation(tx, tz) && !onStairs(x, z)) || (onStairs(x, z) && !onStairs(tx, tz) && z < -0.01)) {
    return [center, 0];
  }
  return null;
}
