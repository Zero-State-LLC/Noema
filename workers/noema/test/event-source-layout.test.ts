import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";

it("keeps action emitters in catalog scope and receipt provenance", async () => {
  const { worldActionSources } = await import("../scripts/world-action-sources.mjs");
  const sources = await worldActionSources(process.cwd());
  const emitters = (await readdir("src")).filter(name => /^world-action-.*\.ts$/.test(name));
  expect(emitters.length).toBeGreaterThan(0);
  for (const name of emitters) expect(sources).toContain(join("src", name));
  for (const file of sources) {
    if (file.split(/[\\/]/).length > 2) {
      expect(await readFile(file, "utf8"), file).not.toMatch(/\bpushEvent\s*\(/);
    }
  }
});
