import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Cross-repo guard: skip locally, fail loudly in CI or when `NOEMA_REQUIRE_SPECS=1`.
 *
 * Several suites read fixtures from Noema-Specs checked out beside this repo
 * and guard themselves with `skipIf(!have)` so a bare clone still runs. That is
 * right locally and wrong in CI or release qualification (`NOEMA_REQUIRE_SPECS=1`),
 * where the artifact is supposed to be there: a missing one turns the suite green
 * while checking nothing.
 *
 * This is not hypothetical. Noema CI clones Noema-Specs pinned to
 * `spec-compat.json` `specs.commit`, not main. When RFC-0129 landed in Specs,
 * that pin still named a commit from before it, so the RFC-0129 conformance
 * fixtures did not exist in the CI checkout and its whole suite would have
 * skipped — passing while proving nothing (Noema #608). The same trap is open
 * to every cross-repo suite whenever the pin lags an artifact it needs.
 *
 * In CI or when `NOEMA_REQUIRE_SPECS=1` is set, a missing artifact now names
 * itself and the likely cause. Locally (without `CI` or `NOEMA_REQUIRE_SPECS=1`)
 * the skip is preserved, so a bare clone still runs the suite.
 */
export function isSpecsRequired(): boolean {
  return Boolean(process.env.CI || process.env.NOEMA_REQUIRE_SPECS === "1");
}

/**
 * Resolve the local Noema-Specs repository root, honoring `NOEMA_SPECS_DIR`
 * before falling back to a sibling `../Noema-Specs` checkout.
 */
export function resolveSpecsRepo(repoRoot: string): string {
  const override = process.env.NOEMA_SPECS_DIR?.trim();
  if (override) return resolve(override);
  return resolve(repoRoot, "../Noema-Specs");
}

/**
 * Locate the `specs/` directory inside a local Noema-Specs checkout (honoring
 * `NOEMA_SPECS_DIR` as either the repo root or the `specs/` directory itself,
 * then falling back to `../Noema-Specs/specs`).
 */
export function locateSpecsSchemasDir(
  repoRoot: string,
  requiredFiles: readonly string[] = [],
): string | null {
  const override = process.env.NOEMA_SPECS_DIR?.trim();
  const candidates = [
    ...(override ? [resolve(override, "specs"), resolve(override)] : []),
    resolve(repoRoot, "../Noema-Specs/specs"),
  ];
  for (const dir of candidates) {
    if (existsSync(dir) && requiredFiles.every((file) => existsSync(join(dir, file)))) {
      return dir;
    }
  }
  return null;
}

export function haveSpecsArtifacts(...paths: string[]): boolean {
  const missing = paths.filter((p) => !existsSync(p));
  if (missing.length === 0) return true;
  if (isSpecsRequired()) {
    const context = process.env.CI ? "in CI" : "(NOEMA_REQUIRE_SPECS=1)";
    throw new Error(
      [
        `Noema-Specs artifact missing ${context}: ${missing.join(", ")}.`,
        "CI clones Noema-Specs at spec-compat.json `specs.commit`, not main.",
        "If the artifact landed in Specs after that commit, advance the pin;",
        "otherwise fix the path. Skipping here would pass while checking nothing.",
      ].join(" "),
    );
  }
  return false;
}
