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
  // The dispatch canopy crosses the aisle just west of the front view.
  // Ease over it, returning to the original pitch before the default heading.
  let rise = lift*rear;
  if (room === "room.storage-district") {
    const offset = (Math.atan2(x,z)*180/Math.PI + 12) / 40;
    if (Math.abs(offset) < 1) rise += 10 * (1 - offset*offset)**2;
  }
  const pitch = (22 + rise) * Math.PI/180;
  if (!rise || Math.atan2(y,horizontal) >= pitch) return false;
  const radius = Math.hypot(y,horizontal);
  const scale = radius*Math.cos(pitch)/horizontal;
  out.set(target.x+x*scale, target.y+radius*Math.sin(pitch), target.z+z*scale);
  return true;
}
