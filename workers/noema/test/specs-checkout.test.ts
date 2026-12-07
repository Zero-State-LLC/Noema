/**
 * The cross-repo guard has to be guarded too: its whole value is that it
 * behaves differently in CI, and that difference is exactly what a green local
 * run cannot show.
 */
import { afterEach, describe, expect, it } from "vitest";
import { haveSpecsArtifacts } from "./specs-checkout";

const CI = process.env.CI;
const REQUIRE_SPECS = process.env.NOEMA_REQUIRE_SPECS;
afterEach(() => {
  if (CI === undefined) delete process.env.CI;
  else process.env.CI = CI;
  if (REQUIRE_SPECS === undefined) delete process.env.NOEMA_REQUIRE_SPECS;
  else process.env.NOEMA_REQUIRE_SPECS = REQUIRE_SPECS;
});

describe("cross-repo artifact guard", () => {
  it("reports present artifacts either way", () => {
    process.env.CI = "true";
    expect(haveSpecsArtifacts(__filename)).toBe(true);
    delete process.env.CI;
    delete process.env.NOEMA_REQUIRE_SPECS;
    expect(haveSpecsArtifacts(__filename)).toBe(true);
  });

  it("skips locally when an artifact is missing", () => {
    delete process.env.CI;
    delete process.env.NOEMA_REQUIRE_SPECS;
    expect(haveSpecsArtifacts("/nonexistent/noema-specs/fixture.json")).toBe(false);
  });

  it("fails in CI instead of skipping, and names the artifact and the likely cause", () => {
    process.env.CI = "true";
    expect(() => haveSpecsArtifacts("/nonexistent/noema-specs/fixture.json")).toThrow(
      /artifact missing in CI: \/nonexistent\/noema-specs\/fixture\.json/,
    );
    expect(() => haveSpecsArtifacts("/nonexistent/x.json")).toThrow(/advance the pin/);
  });

  it("fails when NOEMA_REQUIRE_SPECS=1 is set even outside CI", () => {
    delete process.env.CI;
    process.env.NOEMA_REQUIRE_SPECS = "1";
    expect(() => haveSpecsArtifacts("/nonexistent/noema-specs/fixture.json")).toThrow(
      /NOEMA_REQUIRE_SPECS=1/,
    );
  });

  it("names every missing artifact, not just the first", () => {
    process.env.CI = "true";
    expect(() => haveSpecsArtifacts("/nonexistent/a.json", "/nonexistent/b.json")).toThrow(
      /a\.json, \/nonexistent\/b\.json/,
    );
  });
});
