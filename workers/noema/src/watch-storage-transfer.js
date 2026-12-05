// Floor-height skidways use the same X/Z expansion as the authored hall.
// The two stock pads are staggered. Each line ends under its own hoist,
// leaving the north aisle and the dispatch counter clear.
export function storageTransfer() {
  const parts = [];
  const steel = 0x33373c, brass = 0xe2ae62, copper = 0xa9673d;
  const liftZ = -1.045 * 1.39;
  for (const side of [-1, 1]) {
    const liftX = side * 2.293 * 1.31;
    const stockZ = (side < 0 ? 1.24 : 2.32) * 1.39;
    const stockX = side * 4 * 1.31;
    const span = stockZ - liftZ;
    // A timber skid can be turned on either flush landing plate.
    for (const z of [liftZ, stockZ]) {
      parts.push([liftX, 0.006, z, 1.47, 0.026, 1.18, steel]);
      for (const end of [-1, 1]) {
        parts.push([liftX, 0.021, z + end*0.53, 1.4, 0.004, 0.063, brass]);
        parts.push([liftX + end*0.66, 0.021, z, 0.056, 0.004, 1, brass]);
      }
      for (let j = -2; j <= 2; j++) {
        parts.push([liftX, 0.021, z + j*0.17, 1.12, 0.004, 0.09, copper]);
      }
    }
    for (const offset of [-0.41, 0.41]) {
      const x = liftX + offset;
      const z = stockZ + offset;
      const run = span - 1.18;
      const feed = Math.abs(stockX - liftX) - 0.735;
      const mid = stockX - side*feed/2;
      parts.push([x, 0.006, liftZ + span/2, 0.145, 0.026, run, steel],
        [x, 0.021, liftZ + span/2, 0.069, 0.004, run, brass],
        [mid, 0.006, z, feed, 0.026, 0.145, steel],
        [mid, 0.021, z, feed, 0.004, 0.069, brass]);
    }
  }
  return parts;
}
