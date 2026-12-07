import { Color, InstancedMesh, MeshStandardMaterial, Object3D } from "three";

const STEEL = 0x637887;
const IRON = 0x344455;
const COPPER = 0xae7946;

export const HEAD_FORMS = ["hooded", "visor", "lantern", "dish", "diadem", "cowl", "prism", "helm"];
export const MANTLE_FORMS = ["cloak", "pauldron", "apron", "frame", "sash", "coat"];
export const TRIM_MOTIFS = ["brass", "oxide", "chalk", "verdigris", "obsidian", "ochre"];
export const ACCENT_SLOTS = ["cyan", "amber", "mint", "violet", "rose", "sky", "ochre_light", "slate_glow"];
export const SIGIL_IDS = [
  "compass", "anvil", "quill", "scales", "prism_mark", "knot", "lantern_mark", "astrolabe",
  "key", "spire", "crest_arch", "ring_triple", "loom", "beacon", "cairn", "vane",
];
export const STANCE_CADENCES = ["calm", "measured", "brisk"];
export const STANCE_CURIOSITIES = ["low", "mid", "high"];

export const TRIM_HEX = {
  brass: 0xb69058, oxide: 0x8e5645, chalk: 0xd0ccc0,
  verdigris: 0x5c9a8b, obsidian: 0x262d36, ochre: 0xc2984b,
};

/** Bounded semantic-safe accent slots; never collides with critical (#FF4D2E) or warning (#FFB020). */
export const ACCENT_HEX = {
  cyan: 0x3ddcff, amber: 0xe69f38, mint: 0x45d6a6, violet: 0x9b7cff,
  rose: 0xe06c9f, sky: 0x62b4ff, ochre_light: 0xd9b36c, slate_glow: 0x9cb4c9,
};

function fnv1a32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Resolve an explicit RFC-0150 appearance/1 genome or synthesize a deterministic hash(handle) fallback. */
export function resolveAppearance(appearance, handle = "") {
  if (
    appearance && typeof appearance === "object" &&
    appearance.schema_version === "appearance/1" &&
    HEAD_FORMS.includes(appearance.head_form) &&
    MANTLE_FORMS.includes(appearance.mantle_form) &&
    TRIM_MOTIFS.includes(appearance.trim_motif) &&
    ACCENT_SLOTS.includes(appearance.accent_slot) &&
    SIGIL_IDS.includes(appearance.sigil_id) &&
    appearance.stance_band &&
    STANCE_CADENCES.includes(appearance.stance_band.cadence) &&
    STANCE_CURIOSITIES.includes(appearance.stance_band.curiosity) &&
    Number.isInteger(appearance.seed_u32) && appearance.seed_u32 >= 0 && appearance.seed_u32 <= 4294967295
  ) {
    return {
      schema_version: "appearance/1",
      head_form: appearance.head_form,
      mantle_form: appearance.mantle_form,
      trim_motif: appearance.trim_motif,
      accent_slot: appearance.accent_slot,
      sigil_id: appearance.sigil_id,
      stance_band: {
        cadence: appearance.stance_band.cadence,
        curiosity: appearance.stance_band.curiosity,
      },
      seed_u32: appearance.seed_u32,
    };
  }
  const h = fnv1a32(String(handle || ""));
  const h2 = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return {
    schema_version: "appearance/1",
    head_form: HEAD_FORMS[h & 7],
    mantle_form: MANTLE_FORMS[(h >>> 3) % MANTLE_FORMS.length],
    trim_motif: TRIM_MOTIFS[(h >>> 7) % TRIM_MOTIFS.length],
    accent_slot: ACCENT_SLOTS[(h >>> 11) & 7],
    sigil_id: SIGIL_IDS[(h >>> 14) & 15],
    stance_band: {
      cadence: STANCE_CADENCES[h2 % 3],
      curiosity: STANCE_CURIOSITIES[(h2 >>> 2) % 3],
    },
    seed_u32: h,
  };
}

export function appearanceAccentHex(genome) {
  return ACCENT_HEX[genome?.accent_slot] ?? ACCENT_HEX.cyan;
}

export function appearanceTrimHex(genome) {
  return TRIM_HEX[genome?.trim_motif] ?? TRIM_HEX.brass;
}

export function appearanceSignature(genome) {
  if (!genome) return "";
  return [
    genome.head_form, genome.mantle_form, genome.trim_motif, genome.accent_slot,
    genome.sigil_id, genome.stance_band?.cadence, genome.stance_band?.curiosity, genome.seed_u32,
  ].join("|");
}

/** Quantized posture/motion temperament; returns zero motion under prefers-reduced-motion: reduce. */
export function stanceMotion(stanceBand, reducedMotion = false) {
  if (reducedMotion) return { freq: 0, scan: 0, bob: 0 };
  const c = stanceBand?.cadence;
  const q = stanceBand?.curiosity;
  return {
    freq: c === "calm" ? 0.55 : c === "brisk" ? 1.45 : 0.9,
    scan: q === "low" ? 0.16 : q === "high" ? 0.52 : 0.32,
    bob: c === "calm" ? 0.004 : c === "brisk" ? 0.014 : 0.008,
  };
}

// Cladding ignores picks by default. One draw per assembly, regardless of rib count.
// The stage owns the shared unit cube. Individual assemblies own their buffers.
export function ironwork(cube, parts, pickable = false) {
  const mesh = new InstancedMesh(cube, new MeshStandardMaterial({
    roughness: 0.53, metalness: 0.54,
  }), parts.length);
  const transform = new Object3D();
  const tint = new Color();
  parts.forEach(([x, y, z, w, h, d, color, tilt = 0], i) => {
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.z = tilt;
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    mesh.setColorAt(i, tint.setHex(color));
  });
  mesh.receiveShadow = true;
  if (!pickable) mesh.raycast = () => {};
  return mesh;
}

// Leave a continuous open channel for the canonical solid or dashed route core.
export function conduitRails(length) {
  const parts = [];
  const bays = Math.min(32, Math.max(1, Math.floor(length / 0.48)));
  const pitch = length / bays;
  for (const side of [-1, 1]) {
    parts.push([side * 0.162, -0.001, 0, 0.034, 0.052, length, STEEL]);
    for (let i = 0; i < bays; i++) {
      const z = (i + 0.5) * pitch - length / 2;
      parts.push([side * 0.132, -0.002, z, 0.138, 0.074, Math.min(0.075, pitch / 2),
        i % 4 === 0 ? COPPER : IRON]);
    }
  }
  return parts;
}

export function generatorFins() {
  const parts = [];
  for (const side of [-1, 1]) {
    const x = side * 0.742;
    parts.push([x, 0.085, -0.56, 0.37, 0.17, 0.8, IRON]);
    for (let i = 0; i < 7; i++) {
      const height = 0.31 + 0.36 * (1 - i / 6);
      parts.push([x, 0.17 + height / 2, -0.892 + i * 0.11, 0.265, height, 0.054,
        i === 0 || i === 6 ? COPPER : STEEL, -side * 0.13]);
    }
    parts.push([side * 0.91, 0.29, -0.56, 0.045, 0.048, 0.8, COPPER]);
  }
  return parts;
}

export function relayTruss() {
  const parts = [];
  for (const side of [-1, 1]) {
    parts.push([0.5 + side * 0.16, 0.61, -0.52, 0.045, 0.89, 0.045, STEEL]);
    for (let i = 0; i < 3; i++) {
      parts.push([0.5, 0.318 + i * 0.282, -0.49, 0.034, 0.43, 0.037, STEEL, side * 0.85]);
    }
    parts.push([-0.58 + side * 0.142, 0.26, -0.74, 0.046, 0.58, 0.05, COPPER, side * 0.49]);
  }
  // Receiver cabinet and front louvers beside the secondary mast.
  parts.push([-0.28, 0.174, -0.51, 0.54, 0.348, 0.395, IRON]);
  for (let i = 0; i < 4; i++) {
    parts.push([-0.28, 0.06 + i * 0.075, -0.3, 0.47, 0.03, 0.058, STEEL]);
  }
  return parts;
}

// Compact geometric chest sigil bars [x, yOff, w, h, tilt] placed on front chest plate (z = 0.105).
const SIGIL_BARS = {
  compass: [[0, 0, 0.018, 0.082, 0], [0, 0, 0.082, 0.018, 0]],
  anvil: [[0, 0.02, 0.088, 0.024, 0], [0, -0.018, 0.052, 0.036, 0]],
  quill: [[0, 0, 0.022, 0.086, 0.55], [0.018, 0.016, 0.038, 0.018, 0.55]],
  scales: [[0, 0.022, 0.092, 0.016, 0], [-0.036, -0.012, 0.024, 0.032, 0], [0.036, -0.012, 0.024, 0.032, 0]],
  prism_mark: [[0, 0.008, 0.068, 0.068, 0.785]],
  knot: [[0, 0, 0.082, 0.02, 0.65], [0, 0, 0.082, 0.02, -0.65]],
  lantern_mark: [[0, 0, 0.044, 0.068, 0], [0, 0.038, 0.068, 0.014, 0], [0, -0.038, 0.068, 0.014, 0]],
  astrolabe: [[0, 0, 0.078, 0.016, 0.42], [0, 0, 0.078, 0.016, -0.42], [0, 0, 0.034, 0.034, 0]],
  key: [[0, 0.022, 0.044, 0.036, 0], [0, -0.018, 0.018, 0.046, 0], [0.022, -0.028, 0.026, 0.014, 0]],
  spire: [[0, 0, 0.024, 0.09, 0], [0, -0.028, 0.074, 0.02, 0]],
  crest_arch: [[-0.03, 0, 0.02, 0.068, 0], [0.03, 0, 0.02, 0.068, 0], [0, 0.032, 0.08, 0.02, 0]],
  ring_triple: [[0, 0.026, 0.076, 0.015, 0], [0, 0, 0.056, 0.015, 0], [0, -0.026, 0.076, 0.015, 0]],
  loom: [[-0.026, 0, 0.014, 0.076, 0], [0.026, 0, 0.014, 0.076, 0], [0, 0.014, 0.076, 0.014, 0], [0, -0.014, 0.076, 0.014, 0]],
  beacon: [[0, 0.028, 0.034, 0.034, 0.785], [0, -0.014, 0.036, 0.048, 0]],
  cairn: [[0, 0.03, 0.034, 0.02, 0], [0, 0.004, 0.058, 0.022, 0], [0, -0.024, 0.084, 0.024, 0]],
  vane: [[0, 0, 0.018, 0.084, 0], [0.024, 0.016, 0.056, 0.024, -0.22]],
};

/** Modular mantle silhouette parts parameterized by mantle_form, trim, and seed micro-variation. */
function mantleParts(mantleForm, trim, shell, mu) {
  if (mantleForm === "cloak") {
    return [
      [0, 0.34 + mu, -0.112, 0.24, 0.33, 0.052, shell],
      [0, 0.505, -0.04, 0.25, 0.048, 0.14, trim],
    ];
  }
  if (mantleForm === "pauldron") {
    return [
      [-0.19, 0.525 + mu, 0, 0.11, 0.095, 0.17, trim, 0.24],
      [0.19, 0.525 + mu, 0, 0.11, 0.095, 0.17, trim, -0.24],
    ];
  }
  if (mantleForm === "apron") {
    return [
      [0, 0.26 + mu, 0.094, 0.175, 0.23, 0.032, trim],
      [0, 0.45, -0.118, 0.19, 0.17, 0.068, shell],
    ];
  }
  if (mantleForm === "frame") {
    return [
      [-0.12, 0.49 + mu, -0.115, 0.042, 0.26, 0.048, trim],
      [0.12, 0.49 + mu, -0.115, 0.042, 0.26, 0.048, trim],
      [0, 0.57 + mu, -0.115, 0.26, 0.038, 0.048, shell],
    ];
  }
  if (mantleForm === "sash") {
    return [
      [0, 0.42 + mu, 0.098, 0.23, 0.046, 0.026, trim, 0.62],
      [0, 0.42 + mu, -0.11, 0.23, 0.046, 0.026, trim, -0.62],
    ];
  }
  // "coat"
  return [
    [0, 0.33 + mu, -0.095, 0.215, 0.25, 0.072, shell],
    [0, 0.315, 0.078, 0.195, 0.14, 0.046, trim],
  ];
}

/** Modular head silhouette parts (head-local coordinates) for all 8 head_form values. */
export function automatonHeadParts(appearanceOrHandle) {
  const g = resolveAppearance(
    typeof appearanceOrHandle === "object" ? appearanceOrHandle : null,
    typeof appearanceOrHandle === "string" ? appearanceOrHandle : "",
  );
  const trim = appearanceTrimHex(g);
  const accent = appearanceAccentHex(g);
  const dark = 0x161f29;
  const shell = 0x3b4c5e;
  const mu = ((g.seed_u32 & 7) - 3.5) * 0.0025;
  switch (g.head_form) {
    case "hooded":
      return [
        [0, 0.025 + mu, -0.015, 0.205, 0.195, 0.205, shell],
        [0, 0.118 + mu, -0.03, 0.14, 0.065, 0.16, trim],
        [0, 0.01, 0.078, 0.13, 0.09, 0.045, dark],
        [0, 0.015, 0.102, 0.095, 0.026, 0.018, accent],
      ];
    case "visor":
      return [
        [0, 0.01 + mu, 0, 0.205, 0.168, 0.176, shell],
        [0, 0.072 + mu, 0.018, 0.226, 0.034, 0.192, trim],
        [0, 0.008, 0.088, 0.176, 0.052, 0.028, accent],
      ];
    case "lantern":
      return [
        [0, 0.02 + mu, 0, 0.155, 0.195, 0.155, accent],
        [0, 0.125 + mu, 0, 0.195, 0.032, 0.195, trim],
        [0, -0.075, 0, 0.18, 0.028, 0.18, trim],
        [-0.076, 0.02 + mu, 0.076, 0.022, 0.185, 0.022, dark],
        [0.076, 0.02 + mu, 0.076, 0.022, 0.185, 0.022, dark],
      ];
    case "dish":
      return [
        [0, 0.005 + mu, -0.02, 0.16, 0.14, 0.14, shell],
        [0, 0.045 + mu, 0.068, 0.23, 0.16, 0.032, trim],
        [0, 0.045 + mu, 0.092, 0.065, 0.065, 0.035, accent],
      ];
    case "diadem":
      return [
        [0, 0.005 + mu, 0, 0.17, 0.155, 0.165, shell],
        [0, 0.105 + mu, 0.01, 0.235, 0.044, 0.048, trim],
        [0, 0.142 + mu, 0.015, 0.072, 0.058, 0.042, accent],
        [0, 0.01, 0.084, 0.11, 0.032, 0.022, dark],
      ];
    case "cowl":
      return [
        [0, 0.015 + mu, -0.02, 0.19, 0.17, 0.19, dark],
        [-0.098, 0.035 + mu, 0.01, 0.045, 0.19, 0.16, trim, -0.18],
        [0.098, 0.035 + mu, 0.01, 0.045, 0.19, 0.16, trim, 0.18],
        [0, 0.015, 0.088, 0.085, 0.034, 0.022, accent],
      ];
    case "prism":
      return [
        [0, 0.03 + mu, 0, 0.165, 0.165, 0.165, shell, 0.785],
        [0, 0.03 + mu, 0.075, 0.088, 0.088, 0.035, accent, 0.785],
        [0, 0.13 + mu, 0, 0.042, 0.072, 0.042, trim],
      ];
    default: // "helm"
      return [
        [0, 0.018 + mu, 0, 0.195, 0.185, 0.19, shell],
        [0, 0.12 + mu, -0.01, 0.044, 0.075, 0.195, trim],
        [0, 0.012, 0.096, 0.145, 0.032, 0.022, accent],
      ];
  }
}

/** Single static chassis draw parameterized by RFC-0150 appearance/1 genome.
 * Boots stay grounded; right forearm is reserved when articulated=true (Room View gestures).
 */
export function automatonFrame(appearanceOrHandle, articulated = false) {
  const g = resolveAppearance(
    typeof appearanceOrHandle === "object" ? appearanceOrHandle : null,
    typeof appearanceOrHandle === "string" ? appearanceOrHandle : "",
  );
  const trim = appearanceTrimHex(g);
  const accent = appearanceAccentHex(g);
  const steel = 0x798e9a, joint = 0x28313a, ceramic = 0xc8c3ad;
  const mu = ((g.seed_u32 & 7) - 3.5) * 0.002;
  const parts = [
    [0, 0.297, 0, 0.197, 0.071, 0.139, joint],
    [0, 0.453, -0.089, 0.156, 0.217, 0.074, steel],
    [0, 0.55, 0, 0.109, 0.104, 0.096, joint],
    [0, 0.426, 0.088, 0.109, 0.043, 0.022, ceramic],
  ];
  for (const side of [-1, 1]) {
    const step = side * 0.038;
    parts.push(
      [side * 0.091, 0.036, step + 0.022, 0.108, 0.066, 0.165, joint],
      [side * 0.091, 0.064, step + 0.046, 0.098, 0.034, 0.104, steel],
      [side * 0.087, 0.131, step, 0.074, 0.149, 0.081, steel, side * 0.055],
      [side * 0.081, 0.182, step + 0.041, 0.079, 0.064, 0.055, trim],
      [side * 0.07, 0.233, step * 0.53, 0.089, 0.115, 0.092, joint, side * 0.19],
      [side * 0.159, 0.489, 0, 0.108, 0.103, 0.164, ceramic, -side * 0.15],
    );
    if (articulated && side === 1) continue; // Room gestures own the right forearm.
    parts.push(
      [side * 0.174, 0.413, 0, 0.063, 0.127, 0.074, joint, side * 0.16],
      [side * 0.188, 0.337, 0.023, 0.079, 0.105, 0.102, steel, -side * 0.1],
      [side * 0.182, 0.271, 0.051, 0.059, 0.057, 0.069, joint],
    );
  }
  parts.push(...mantleParts(g.mantle_form, trim, steel, mu));
  const bars = SIGIL_BARS[g.sigil_id] || SIGIL_BARS.compass;
  for (const [bx, by, bw, bh, bt] of bars) {
    parts.push([bx, 0.43 + by, 0.108, bw, bh, 0.018, accent, bt]);
  }
  return parts;
}
