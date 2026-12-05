// Raise the Low view smoothly over tall rear walls. Leave OrbitControls'
// underlying orbit untouched so the front view returns at its original pitch.
const liftDegrees = new Map([
  ["room.archive", 36],
  ["room.civic-exchange", 30],
  ["room.relay-quarter", 36],
  ["room.generator-hall", 24],
  ["room.foundry-corridor", 42],
  ["room.outer-works", 24],
  ["room.frontier-gate", 14],
  ["room.storage-district", 30],
  ["room.infrastructure-vault", 38],
]);

export function hallView(eye, target, room, out) {
  const lift = liftDegrees.get(room);
  if (!lift) return false;
  const x = eye.x-target.x, z = eye.z-target.z, y = eye.y-target.y;
  const horizontal = Math.hypot(x,z);
  if (horizontal < 0.01) return false;
  const t = Math.max(0, Math.min(1, (0.60 - z / horizontal) / 1.14));
  const rear = t*t*(3-2*t);
  const pitch = (22 + lift*rear) * Math.PI/180;
  if (!rear || Math.atan2(y,horizontal) >= pitch) return false;
  const radius = Math.hypot(y,horizontal);
  const scale = radius*Math.cos(pitch)/horizontal;
  out.set(target.x+x*scale, target.y+radius*Math.sin(pitch), target.z+z*scale);
  return true;
}
