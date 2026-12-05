// Cosmetic idle motion only. Never start an activity or steer the root.
// Period, phase offset, yaw and pitch in seconds and radians.
const timing = {
  aphelia: [6.8, 0, 0.23, -0.07],
  cantor: [8.4, 4.1, -0.15, 0.08],
  perigee: [5.7, 3.1, -0.26, -0.09],
  rivet: [7.3, 3.4, 0.19, 0.06],
  tallow: [8.9, 6.8, -0.17, 0.09],
  vellum: [7.9, 2.2, 0.14, 0.11],
};

export function idleGlance(root, id) {
  const head = root.getObjectByName("mixamorigHead");
  if (!head?.isBone || !Object.hasOwn(timing, id)) return null;
  const [period, offset, yaw, pitch] = timing[id];
  const base = head.quaternion.clone();
  let applied = false;
  function restore() {
    if (applied) head.quaternion.copy(base);
    applied = false;
  }
  return {
    restore,
    sample(seconds) {
      restore();
      const t = (seconds + offset) % period;
      if (t >= 2.2) return;
      // Ease into a short hold, then settle more slowly than the initial turn.
      const u = Math.min(1, t / 0.62, (2.2 - t) / 0.95);
      const weight = u * u * (3 - 2 * u);
      base.copy(head.quaternion);
      head.rotateY(yaw * weight).rotateX(pitch * weight);
      applied = true;
    },
  };
}
