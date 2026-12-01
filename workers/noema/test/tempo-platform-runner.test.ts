import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { buildSync } from "esbuild";
import { describe, expect, it } from "vitest";

describe("offline tempo platform fixture isolation (not hosted proof)", () => {
  it("requires explicit opt-in before creating any local runtime", () => {
    const output = execFileSync(process.execPath, [resolve("scripts/tempo-platform-local.mjs")], {
      encoding: "utf8", timeout: 10_000,
    });
    expect(output).toContain("Explicit opt-in required: --run-local");
    expect(output).not.toContain('"scenarios"');
  });

  it("keeps private seed/probe and alarm-receipt keys out of the production bundle", () => {
    const bundle = (entry: string) => buildSync({ entryPoints: [entry], bundle: true,
      write: false, format: "esm", platform: "browser", target: "es2022" }).outputFiles[0].text;
    const production = bundle("src/index.ts");
    const fixture = bundle("scripts/tempo-platform-fixture.ts");
    for (const marker of ["/__tempo_seed", "/__tempo_probe", "fixture_alarm_receipts"]) {
      expect(fixture).toContain(marker);
      expect(production).not.toContain(marker);
    }
  });
});
