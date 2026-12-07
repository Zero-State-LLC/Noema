import { describe, expect, it } from "vitest";
import {
  HEAD_FORMS,
  MANTLE_FORMS,
  SIGIL_IDS,
  automatonFrame,
  automatonHeadParts,
  ironwork,
  resolveAppearance,
} from "../src/watch-stage-ironwork.js";

describe("WATCH field automata (RFC-0150 modular procedural rig)", () => {
  it("keeps the room chassis available for follow clicks", () => {
    const frame = ironwork(undefined, automatonFrame("Wren", true), true);
    expect(frame.raycast).toBe(Object.getPrototypeOf(frame).raycast);
    frame.dispose();
    frame.material.dispose();
    frame.geometry.dispose();
  });

  it("keeps all six mantle forms inside their slots and both boots grounded", () => {
    for (const mantle_form of MANTLE_FORMS) {
      const genome = {
        schema_version: "appearance/1",
        head_form: "visor",
        mantle_form,
        trim_motif: "brass",
        accent_slot: "cyan",
        sigil_id: "compass",
        stance_band: { cadence: "measured", curiosity: "mid" },
        seed_u32: 42,
      };
      const parts = automatonFrame(genome);
      expect(parts).toEqual(automatonFrame(genome));
      expect(parts.length).toBeLessThanOrEqual(28);
      expect(parts.filter(([, y, , , h]) => y - h / 2 < 0.01)).toHaveLength(2);
      for (const [x, y, z, w, h, d, , angle = 0] of parts) {
        expect(y - h / 2 - Math.abs(Math.sin(angle)) * w / 2).toBeGreaterThanOrEqual(0);
        expect((Math.abs(x) + (w + h * Math.abs(Math.sin(angle))) / 2) * 1.14).toBeLessThan(0.36);
        expect((Math.abs(z) + d / 2) * 1.14).toBeLessThan(0.25);
      }
      const batch = ironwork(undefined, parts);
      expect(batch.count).toBe(parts.length);
      expect(Array.from(batch.instanceMatrix.array).every(Number.isFinite)).toBe(true);
      batch.dispose();
      batch.material.dispose();
      batch.geometry.dispose();
    }
  });

  it("produces distinct silhouettes across all 8 head_forms and 16 sigil_ids", () => {
    const headSigs = new Set(
      HEAD_FORMS.map((head_form) =>
        JSON.stringify(
          automatonHeadParts({
            schema_version: "appearance/1",
            head_form,
            mantle_form: "cloak",
            trim_motif: "brass",
            accent_slot: "cyan",
            sigil_id: "compass",
            stance_band: { cadence: "calm", curiosity: "low" },
            seed_u32: 0,
          }),
        ),
      ),
    );
    expect(headSigs.size).toBe(HEAD_FORMS.length);

    const sigilSigs = new Set(
      SIGIL_IDS.map((sigil_id) =>
        JSON.stringify(
          automatonFrame({
            schema_version: "appearance/1",
            head_form: "helm",
            mantle_form: "coat",
            trim_motif: "chalk",
            accent_slot: "mint",
            sigil_id,
            stance_band: { cadence: "measured", curiosity: "mid" },
            seed_u32: 0,
          }),
        ),
      ),
    );
    expect(sigilSigs.size).toBe(SIGIL_IDS.length);
  });
});

it("resolves handles deterministically across scales and reserves the gesture arm for animation", () => {
  for (const handle of ["Rivet", "Wren", "MAINT", "Archivist", "Surveyor", "Quartermaster", "Founder", "Speaker"]) {
    const genome = resolveAppearance(null, handle);
    expect(genome).toEqual(resolveAppearance(null, handle));
    const full = automatonFrame(genome);
    const room = automatonFrame(genome, true);
    expect(room.length).toBe(full.length - 3);
    expect(room.filter(([, y, , , h]) => y - h / 2 < 0.01)).toHaveLength(2);
    expect(room.every((part) => full.some((other) => other.join() === part.join()))).toBe(true);
  }
});
