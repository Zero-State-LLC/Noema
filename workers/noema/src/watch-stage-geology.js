/**
 * Presentation-only rock strata. No clock, world data or additional render pass.
 * Keep the centre dark under public marks.
 */
export function paintMineralFans(albedo, relief, random) {
  // Broken shale collects on the basin floor. Each angular facet has a dark lee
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

// Bake one wind-folded basalt field at mount. Pigment, relief and roughness
// share the same erosion bands. No world state is encoded in this texture.
export function sedimentAtlas(size, random) {
  const grid = Float32Array.from({length: 65536}, () => random() - 0.5);
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    let u = x - i, v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    const a = (j & 255) << 8, b = ((j + 1) & 255) << 8;
    const l = i & 255, r = (i + 1) & 255;
    return (1-v) * (grid[a+l]*(1-u) + grid[a+r]*u) + v * (grid[b+l]*(1-u) + grid[b+r]*u);
  }
  const pigment = new Uint8ClampedArray(size * size * 4);
  const relief = new Uint8ClampedArray(pigment.length);
  const matte = new Uint8ClampedArray(pigment.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4;
    const u = (x + y * .42) * 16 / size, v = (y - x * .42) * 16 / size;
    const broad = noise(u*.52,v*.72);
    const grit = noise(u*7,v*9);
    const warp = v + broad*1.8 + noise(u*1.4,v*1.6)*.45 + grit*.09;
    const fold = noise(u*.82,warp*2.3);
    const ridge = Math.abs(fold + broad*.48);
    const vein = Math.max(0,1-ridge*16);
    const dust = Math.min(1, Math.max(0,.35 + broad*2.6 + fold*.74));
    const broken = noise(u*3.5,warp*6.5);
    const shade = 26 + 22*ridge + 15*broken + 13*grit + (random()-.5)*8;
    pigment[k] = shade + dust*54 + vein*20;
    pigment[k+1] = shade + 7 + dust*15 + vein*11;
    pigment[k+2] = shade + 18 - dust*13 + vein*4;
    relief.fill(120 + ridge*68 - vein*22 + broken*18 + grit*9,k,k+3);
    matte.fill(196 + dust*41 + grit*18,k,k+3);
    pigment[k+3] = relief[k+3] = matte[k+3] = 255;
  }
  return [pigment, relief, matte];
}

// Preserve the entire span, including the approaches to sunken decks.
export function clearOfRoutes(x, z, clearance, spans) {
  return spans.every(([a, b]) => {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x-a.x)*dx + (z-a.z)*dz) / (dx*dx + dz*dz || 1)));
    return (x-a.x-t*dx)**2 + (z-a.z-t*dz)**2 > clearance**2;
  });
}

// Irregular hexagonal columns retain the lower district walls. Leave a
// continuous half-unit corridor along each cardinal approach.
export function vaultColumns(random) {
  const columns = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (const swap of [false, true]) for (let i = 0; i < 3; i++) {
      const along = 0.71 + i * 0.296;
      for (let tier = 0; tier < 2; tier++) {
        const outer = 1.571 + tier * 0.244 + random() * 0.053;
        const radius = 0.173 + random() * 0.034;
        const height = 0.82 - 0.33 * tier + random() * 0.23;
        columns.push({ x: sx * (swap ? along : outer), z: sz * (swap ? outer : along),
          radius, height, yaw: random() * Math.PI / 3, shade: Math.floor(random() * 4) });
      }
    }
  }
  return columns;
}

// One cylindrical wrap for every district foundation. Fold the strata around
// the column and cut them with steep joints. Matching edges hide the UV seam.
export function escarpmentAtlas(size, random) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const t = y / (size - 1);
    for (let x = 0; x < size - 1; x++) {
      const a = x * Math.PI * 2 / (size - 1);
      const joint = Math.sin(5*a + 1.6*Math.sin(3*a + t) + t*.9);
      const bed = t + .023*Math.sin(2*a + t*4) + .009*Math.cos(7*a - t*3) + .012*Math.sign(joint);
      const rust = Math.max(0, 1 - Math.abs(bed - .19)*21)
        + .8*Math.max(0, 1 - Math.abs(bed - .48)*15);
      const ledge = Math.sin(bed*56 + Math.cos(bed*25));
      const shade = 211 + 15*ledge + 38*(random()-.5)
        - (Math.abs(joint)<.16 ? 64 : 0) - (ledge<-.8 ? 38 : 0);
      const i = (y*size+x)*4;
      pixels[i] = shade + 56*rust;
      pixels[i+1] = shade - 20*rust;
      pixels[i+2] = shade - 48*rust;
      pixels[i+3] = 255;
    }
    const start = y*size*4;
    pixels.copyWithin(start + (size-1)*4, start, start+4);
  }
  return pixels;
}
