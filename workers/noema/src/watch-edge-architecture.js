// Static scenic assemblies. Coordinates are local to the mast or threshold.
// The shared ironwork renderer batches each assembly and ignores pointer hits.
const steel = 0x8295a4, iron = 0x364658, brass = 0xd19955, pale = 0xd9d0ad;

export function craneTruss() {
  const parts = [
    [0, 0.22, 0, 1.46, 0.44, 1.46, iron],
    [0, 3.82, 0, 1.12, 0.76, 1.12, steel],
    [-1.18, 3.78, 0, 1, 0.86, 1.05, iron],
    [5.72, 3.82, 0, 0.52, 0.72, 0.72, brass],
  ];
  for (let i = 0; i < 5; i++) parts.push([0, 0.56 + i * 0.68, 0, 0.86, 0.11, 0.86, brass]);
  for (const side of [-1, 1]) {
    for (const y of [3.54, 4.1]) parts.push([2.2, y, side * 0.28, 7.24, 0.12, 0.12, brass]);
    for (let i = 0; i < 8; i++) {
      parts.push([0.35 + 0.7 * i, 3.82, side * 0.28, 0.9, 0.09, 0.1, steel, (i % 2 ? -1 : 1) * 0.675]);
    }
    parts.push([5.72, 2.93, side * 0.18, 0.035, 1.36, 0.035, pale]);
    parts.push([5.72, 2.12, side * 0.37, 0.16, 0.32, 0.14, brass]);
  }
  parts.push([5.72, 2.24, 0, 0.24, 0.14, 0.9, steel]);
  return parts;
}

export function gateApproach() {
  const parts = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = side * (2.52 + i * 0.25);
      const h = 3.96 - i * 0.46;
      parts.push([x, h / 2, 1.64 + i * 0.18, 0.23, h, 0.32, i === 1 ? brass : steel]);
    }
    for (let i = 0; i < 4; i++) {
      parts.push([side * 2.4, 0.45 + i * 0.96, 1.52, 1.17, 0.15, 0.26, brass]);
    }
    parts.push([side * 1.61, 3.61, 1.56, 1.05, 0.24, 0.24, steel, -side * Math.PI / 4]);
    parts.push([side * 1.84, 0.026, 4.9, 0.12, 0.048, 6.8, brass]);
    for (let i = 0; i < 12; i++) {
      parts.push([side * 1.52, 0.031, 1.95 + i * 0.54, i % 3 ? 0.22 : 0.49, 0.04, 0.075, pale]);
    }
  }
  for (let i = 0; i < 9; i++) {
    parts.push([0, 0.018, 1.96 + i * 0.74, 2.46, 0.035, 0.68, i % 2 ? iron : 0x485e70]);
  }
  for (let i = -4; i <= 4; i++) {
    parts.push([i * 0.47, 4.3, 1.62, 0.27, 0.89 - Math.abs(i) * 0.1, 0.21, i === 0 ? brass : steel]);
  }
  return parts;
}

// Keep the selection marker above the highest walkable trim, including
// the outer pad's torus (0.04 + 2.9 × 0.036). Depth testing stays enabled.
export function markerHeight(kind) {
  return kind === "outer" ? 0.16 : kind === "frontier" ? 0.065 : 0.025;
}
