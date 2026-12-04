// Screen coordinates are local to the room frame. Stop at the nearest edge
// of the rounded nameplate, leaving its text and the resident's face clear.
export function residentStem(x, y, box, width, height) {
  if (![x, y, width, height, box.left, box.top, box.right, box.bottom].every(Number.isFinite) ||
      x < 0 || y < 0 || x > width || y > height) return null;
  const radius = Math.min(10, (box.bottom - box.top) / 2, (box.right - box.left) / 2);
  if (radius <= 0) return null;
  const bx = Math.max(box.left + radius, Math.min(box.right - radius, x));
  const by = Math.max(box.top + radius, Math.min(box.bottom - radius, y));
  const distance = Math.hypot(bx - x, by - y);
  if (distance < radius + 8) return null;
  const dx = (bx - x) / distance;
  const dy = (by - y) / distance;
  return [x + dx * 3, y + dy * 3, bx - dx * radius, by - dy * radius];
}

// Clip the segment against both screen axes. A connector passing underneath
// a different nameplate makes the identity of both residents ambiguous.
export function crossesLabel(x, y, endX, endY, box) {
  let enter = 0, exit = 1;
  for (const [origin, delta, lo, hi] of [
    [x, endX - x, box.left, box.right],
    [y, endY - y, box.top, box.bottom],
  ]) {
    if (delta === 0) {
      if (origin < lo || origin > hi) return false;
      continue;
    }
    const a = (lo - origin) / delta, b = (hi - origin) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  return true;
}

// A proper intersection swaps the apparent order of two names. Collinear
// or touching endpoints do not count as a crossing.
export function crossesStem(ax, ay, bx, by, cx, cy, dx, dy) {
  const side = (x, y, u, v, p, q) => (u - x) * (q - y) - (v - y) * (p - x);
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 &&
    side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

// Use the same eight-pixel gutter as the nameplate layout around controls.
export function coveredByControls(x, y, rect) {
  return !!rect && x >= rect.left - 8 && x < rect.right + 8 && y >= rect.top - 8 && y < rect.bottom + 8;
}
