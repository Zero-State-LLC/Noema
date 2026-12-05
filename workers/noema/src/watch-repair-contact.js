import { Matrix4, Vector3 } from "three";

// The exported spanner ends at local +Y 0.22. Its two jaws are at X ±0.042.
// The flywheel projects 0.17 along the room's local Z from mechanism:Dynamo.
const gripToJaws = 0.22;
// The rolled jaw rim protrudes 7.88 mm beyond the centerline endpoint
// at the authored working tilt. Tests measure the exported mesh vertices.
const jawRimOffset = 0.00788;
const up = new Vector3(0, 1, 0);
const faceNormal = new Vector3(0, 0, 1);
const position = node => node.getWorldPosition(new Vector3());
const smooth = t => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

function aimBone(bone, end, goal) {
  const from = bone.worldToLocal(position(end)).normalize();
  const to = bone.worldToLocal(goal.clone()).normalize();
  bone.quaternion.multiply(bone.quaternion.clone().setFromUnitVectors(from, to));
}

// Preserve the clip's elbow plane and wrist pose. Bend only shoulder and elbow,
// treating the forearm and the authored wrist-to-socket offset as one segment.
export function reach(socket, goal, elbow = socket.parent?.parent) {
  const shoulder = elbow?.parent;
  if (!elbow?.isBone || !shoulder?.isBone) return false;
  const start = position(shoulder);
  const bend = position(elbow);
  const upper = start.distanceTo(bend);
  const lower = bend.distanceTo(position(socket));
  const axis = goal.clone().sub(start);
  const distance = axis.length();
  if (distance < 1e-6 || distance > upper + lower || distance < Math.abs(upper - lower)) return false;
  axis.normalize();
  const pole = bend.sub(start);
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 1e-10) return false;
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upper * upper - along * along));
  const elbowGoal = start.addScaledVector(axis, along).addScaledVector(pole.normalize(), height);
  aimBone(shoulder, elbow, elbowGoal);
  aimBone(elbow, socket, goal);
  return true;
}

// Rivet's trailing boot pitches through the deck by up to 24 mm as the
// knee bends. Follow the two authored blend ramps and preserve sole pitch.
export function plantRepairBoot(foot, phase) {
  if (!foot?.parent?.isBone || !(phase > 0 && phase < 1)) return;
  const k = smooth(phase / 0.28) * smooth((1 - phase) / 0.27);
  const lift = 0.026 * 4 * k * (1 - k) * (0.72 + 0.44 * k);
  if (lift <= 0) return;
  const rotation = foot.getWorldQuaternion(foot.quaternion.clone());
  if (reach(foot, position(foot).addScaledVector(up, lift), foot.parent)) {
    foot.quaternion.copy(foot.parent.getWorldQuaternion(foot.quaternion.clone()).invert()).multiply(rotation);
  }
}

export function repairContact(tool, pivot, roomScaleZ, phase) {
  const socket = tool?.parent;
  if (!socket || !pivot || !Number.isFinite(phase) || phase < 0 || phase > 1) return null;
  const hub = pivot.clone().addScaledVector(faceNormal, 0.17 * roomScaleZ + jawRimOffset);
  // Follow the signaturePhases of the authored repair clip. Ease into the
  // fixture, turn twice during the working interval, then release the grip.
  const weight = smooth((phase - 0.13) / 0.14) * smooth((0.87 - phase) / 0.14);
  const active = phase >= 0.27 && phase <= 0.73;
  const t = Math.max(0, Math.min(1, (phase - 0.27) / 0.46));
  const angle = -0.78 + 0.29 * Math.cos(4 * Math.PI * t);
  const grip = new Vector3(Math.cos(angle), Math.sin(angle), 1.05)
    .setLength(gripToJaws).add(hub);
  const goal = position(socket).lerp(grip, weight);
  const reached = weight > 0 && reach(socket, goal);
  const direction = hub.clone().sub(position(socket));
  const length = direction.length();
  if (length < 1e-6) return null;
  // Tool X is tangent to the flywheel. Both real jaw ends meet the same
  // plane. A shortest-arc +Y rotation alone leaves an unconstrained roll.
  const y = direction.normalize();
  const x = new Vector3().crossVectors(y, faceNormal);
  if (x.lengthSq() < 1e-8) x.crossVectors(y, up);
  x.normalize();
  const basis = new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y));
  const world = tool.quaternion.clone().setFromRotationMatrix(basis);
  tool.quaternion.copy(socket.getWorldQuaternion(tool.quaternion.clone()).invert()).multiply(world);
  if (!active || !reached || Math.abs(length - gripToJaws) > 0.002) return null;
  return tool.localToWorld(new Vector3(0.042, 0.217774, -0.013763));
}

// Look across the tool arm from inside the east arcade. The portrait
// position sits farther back in the narrow gap between the pipe and post.
export function repairView(pivot, portrait) {
  const target = pivot.clone().add(new Vector3(0.18, portrait ? -0.30 : -0.12, portrait ? 0.41 : 0.70));
  const offset = portrait ? new Vector3(4.36, 1.82, 0.20) : new Vector3(2.86, 1.28, 0.03);
  return { target, position: target.clone().add(offset) };
}

// Hold the wheel housing and the trailing boot inside the portrait frame.
export function repairLens(aspect) {
  return 36 + 21 * Math.min(1, Math.max(0, (1 - aspect) * 2));
}
