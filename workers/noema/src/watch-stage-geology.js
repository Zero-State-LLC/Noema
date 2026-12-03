/**
 * Presentation-only rock strata. No clock, world data or additional render pass.
 * Keep the centre dark under public marks.
 */
export function paintMineralFans(albedo, relief, random) {
  for (let fan = 0; fan < 48; fan++) {
    const angle = random() * Math.PI * 2;
    const start = 98 + 91 * random();
    const reach = (start - 26) * (0.42 + 0.58 * random());
    const bend = (random() - 0.5) * 1.12;
    const iron = random() < 0.55;
    for (let strand = 0; strand < 19; strand++) {
      const spread = random() - 0.5;
      const length = reach * (0.55 + random() * 0.45);
      albedo.strokeStyle = iron ? "rgba(191,114,61,.095)" : "rgba(88,124,151,.075)";
      relief.strokeStyle = strand % 3 ? "rgba(164,164,164,.18)" : "rgba(66,66,66,.22)";
      albedo.lineWidth = relief.lineWidth = 0.4 + random() * 1.35;
      albedo.beginPath();
      relief.beginPath();
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const radius = start - length * t;
        const a = angle + bend * t * t + spread * (0.21 + 0.35 * t) + random() * 0.052;
        const x = 256 + radius * Math.cos(a);
        const y = 256 + radius * Math.sin(a);
        for (const ctx of [albedo, relief]) {
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      albedo.stroke();
      relief.stroke();
    }
  }
  // Broken shale collects along the fans. Each angular facet has a dark lee
  // edge and a paler crest baked into the same atlas, with no runtime meshes.
  for (let i = 0; i < 1850; i++) {
    const angle = random() * Math.PI * 2;
    const radius = 26 + 170 * random();
    const x = 256 + radius * Math.cos(angle);
    const y = 256 + radius * Math.sin(angle);
    const size = 0.3 + 3.7 * random() ** 4;
    const iron = Math.sin(angle * 5 + radius * 0.03) > 0.26;
    albedo.strokeStyle = "rgba(3,7,12,.52)";
    relief.strokeStyle = "rgba(62,62,62,.44)";
    albedo.lineWidth = relief.lineWidth = size;
    for (const ctx of [albedo, relief]) {
      ctx.beginPath();
      ctx.moveTo(x - size, y + size * 0.4);
      ctx.lineTo(x, y);
      ctx.lineTo(x + size * 0.6, y + size * 0.15);
      ctx.stroke();
    }
    albedo.strokeStyle = iron ? "rgba(179,120,79,.31)" : "rgba(105,122,145,.27)";
    relief.strokeStyle = "rgba(173,173,173,.54)";
    albedo.lineWidth = relief.lineWidth = size * 0.46;
    for (const ctx of [albedo, relief]) {
      ctx.beginPath();
      ctx.moveTo(x - size, y);
      ctx.lineTo(x, y - size * 0.45);
      ctx.stroke();
    }
  }
}

// Both ends of the angular sweep must meet, including their mineral bands.
export function cliffProfile(th, rIn, rOut, hBase, hVar, seed) {
  const wave = 0.5 + 0.25 * Math.sin(th * 3 + seed)
    + 0.15 * Math.cos(th * 5 - seed * 1.3) + 0.08 * Math.sin(th * 8 + seed * 0.7);
  const shear = Math.sin(th * 23 + seed) * 0.21 + Math.cos(th * 41 - seed) * 0.13;
  const height = hBase + wave * hVar + shear;
  const foot = rIn + (wave - 0.5) * 1.3 + shear;
  const back = rOut + (wave - 0.5) * 1.6;
  // radius, elevation, sRGB tint. Dark undercuts separate wind-scoured caprock.
  return [
    [foot, -0.24, 0x151920],
    [foot + 0.59, height * 0.34, 0x514239],
    [foot + 0.75, height * 0.59, 0x252431],
    [foot + 0.69, height * 0.66, 0x966543],
    [foot + 0.94, height * 0.74, 0x56433b],
    [foot + 1.14, height, wave > 0.52 ? 0x896447 : 0x475060],
    [back - 1.2, height * 0.88, 0x343948],
    [back + 0.9, -0.24, 0x171e29],
  ];
}

// Give the central 16 units more than half the atlas while mapping the entire
// 128-unit plane exactly once. Smooth radial compression keeps contours round.
export function basinUvScale(radius) {
  return 0.5 * Math.hypot(64, 12) / (64 * Math.hypot(radius, 12));
}
