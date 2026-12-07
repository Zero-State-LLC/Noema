import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACCENT_SLOTS,
  APPEARANCE_SCHEMA_VERSION,
  HEAD_FORMS,
  MANTLE_FORMS,
  MAX_SEED_U32,
  SIGIL_IDS,
  STANCE_CADENCES,
  STANCE_CURIOSITIES,
  TRIM_MOTIFS,
  validateAppearanceGenome,
} from "../src/appearance";
import { haveSpecsArtifacts, resolveSpecsRepo } from "./specs-checkout";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../..");
const SPECS_REPO = resolveSpecsRepo(REPO_ROOT);
const APPEARANCE_SCHEMA_PATH = join(SPECS_REPO, "specs", "appearance.v1.schema.json");

type AppearanceSchema = {
  type: string;
  additionalProperties: boolean;
  required: string[];
  properties: {
    schema_version: { const: string };
    head_form: { type: string; enum: string[] };
    mantle_form: { type: string; enum: string[] };
    trim_motif: { type: string; enum: string[] };
    accent_slot: { type: string; enum: string[] };
    sigil_id: { type: string; enum: string[] };
    stance_band: {
      type: string;
      additionalProperties: boolean;
      required: string[];
      properties: {
        cadence: { type: string; enum: string[] };
        curiosity: { type: string; enum: string[] };
      };
    };
    seed_u32: { type: string; minimum: number; maximum: number };
  };
};

describe("RFC-0150 appearance/1 schema parity with Noema-Specs", () => {
  const have = haveSpecsArtifacts(APPEARANCE_SCHEMA_PATH);

  it.skipIf(!have)(
    "matches specs/appearance.v1.schema.json closed 8-field visual contract and enums",
    () => {
      const schema = JSON.parse(readFileSync(APPEARANCE_SCHEMA_PATH, "utf8")) as AppearanceSchema;

      expect(schema.type).toBe("object");
      expect(schema.additionalProperties).toBe(false);

      const expectedRootFields = [
        "schema_version",
        "head_form",
        "mantle_form",
        "trim_motif",
        "accent_slot",
        "sigil_id",
        "stance_band",
        "seed_u32",
      ];
      expect(schema.required).toEqual(expectedRootFields);
      expect(Object.keys(schema.properties)).toEqual(expectedRootFields);

      expect(schema.properties.schema_version.const).toBe(APPEARANCE_SCHEMA_VERSION);
      expect(schema.properties.head_form.enum).toEqual([...HEAD_FORMS]);
      expect(schema.properties.mantle_form.enum).toEqual([...MANTLE_FORMS]);
      expect(schema.properties.trim_motif.enum).toEqual([...TRIM_MOTIFS]);
      expect(schema.properties.accent_slot.enum).toEqual([...ACCENT_SLOTS]);
      expect(schema.properties.sigil_id.enum).toEqual([...SIGIL_IDS]);

      expect(schema.properties.stance_band.type).toBe("object");
      expect(schema.properties.stance_band.additionalProperties).toBe(false);
      expect(schema.properties.stance_band.required).toEqual(["cadence", "curiosity"]);
      expect(Object.keys(schema.properties.stance_band.properties)).toEqual(["cadence", "curiosity"]);
      expect(schema.properties.stance_band.properties.cadence.enum).toEqual([...STANCE_CADENCES]);
      expect(schema.properties.stance_band.properties.curiosity.enum).toEqual([...STANCE_CURIOSITIES]);

      expect(schema.properties.seed_u32.type).toBe("integer");
      expect(schema.properties.seed_u32.minimum).toBe(0);
      expect(schema.properties.seed_u32.maximum).toBe(MAX_SEED_U32);

      const validSample = {
        schema_version: schema.properties.schema_version.const,
        head_form: schema.properties.head_form.enum[0],
        mantle_form: schema.properties.mantle_form.enum[0],
        trim_motif: schema.properties.trim_motif.enum[0],
        accent_slot: schema.properties.accent_slot.enum[0],
        sigil_id: schema.properties.sigil_id.enum[0],
        stance_band: {
          cadence: schema.properties.stance_band.properties.cadence.enum[0],
          curiosity: schema.properties.stance_band.properties.curiosity.enum[0],
        },
        seed_u32: schema.properties.seed_u32.maximum,
      };
      expect(validateAppearanceGenome(validSample).ok).toBe(true);
      expect(validateAppearanceGenome({ ...validSample, soul_digest: "forbidden" }).ok).toBe(false);
    },
  );
});
