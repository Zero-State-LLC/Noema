#!/usr/bin/env node
/**
 * PSR-2 Non-Mocked TypeScript Lab Counterfactual Ablation CLI & Bridge (Slice N07 / ADR-014).
 *
 * Compiles and executes the canonical Hosted TypeScript Counterfactual Lab engine
 * (`workers/noema/src/psr2-ts-lab-runner.ts` -> `workers/noema/src/research-lab.ts`)
 * directly in Node.js via the workspace `esbuild` toolchain, executing real
 * `baseline`, `sham_control`, `ablation`, and deterministic exact-replay arms
 * from an immutable `WorldRuntime` checkpoint.
 *
 * Emits schema-valid `lab-result/0.4` and hash-chained `lab-audit/0.4` artifacts,
 * preserves failed and absent controls honestly, and enforces a fail-closed
 * recursive zero-secret guard across all inputs, filenames, metadata, and outputs.
 *
 * CLI usage:
 *   node scripts/run_psr2_ts_lab_ablation.mjs \
 *     --input <ablation-spec.json> \
 *     [--dossier <observatory-dossier.json>] \
 *     [--seed <seed>] \
 *     [--output-dir <dir>] \
 *     [--out <bundle.json>]
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "..");
const WORKER_ROOT = join(REPO_ROOT, "workers", "noema");
const RUNNER_TS_ENTRY = join(WORKER_ROOT, "src", "psr2-ts-lab-runner.ts");

let cachedRunnerPromise = null;

/**
 * Compile and load the canonical TypeScript Lab runner (`workers/noema/src/psr2-ts-lab-runner.ts`)
 * using the workspace `esbuild` bundler so Node CLI invokes the exact authoritative TS engine.
 */
export async function loadCanonicalTsLabRunner() {
  if (cachedRunnerPromise) return cachedRunnerPromise;
  cachedRunnerPromise = (async () => {
    const req = createRequire(join(WORKER_ROOT, "package.json"));
    const esbuild = req("esbuild");
    const built = await esbuild.build({
      entryPoints: [RUNNER_TS_ENTRY],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      target: "node20",
    });
    const code = built.outputFiles[0].text;
    const tempDir = mkdtempSync(join(tmpdir(), "noema-psr2-ts-lab-"));
    const bundlePath = join(tempDir, "psr2-ts-lab-runner.mjs");
    try {
      writeFileSync(bundlePath, code, "utf8");
      const mod = await import(pathToFileURL(bundlePath).href);
      return mod;
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  })();
  try {
    return await cachedRunnerPromise;
  } catch (err) {
    cachedRunnerPromise = null;
    throw err;
  }
}

/**
 * Execute the genuinely non-mocked TypeScript Lab counterfactual ablation trial.
 *
 * @param {Record<string, unknown>} spec
 */
export async function runTsLabAblation(spec) {
  const runner = await loadCanonicalTsLabRunner();
  return runner.runPsr2TsLabAblation(spec);
}

/** Strict inline validator for `lab-result/0.4` via canonical TS runner. */
export async function validateLabResultRecord(obj) {
  const runner = await loadCanonicalTsLabRunner();
  return runner.validateLabResultRecord(obj);
}

/** Strict inline validator for `lab-audit/0.4` via canonical TS runner. */
export async function validateLabAuditRecord(obj) {
  const runner = await loadCanonicalTsLabRunner();
  return runner.validateLabAuditRecord(obj);
}

function parseCliArgs(argv) {
  const args = {
    input: null,
    dossier: null,
    seed: null,
    outputDir: null,
    out: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === "--input" && argv[i + 1]) {
      args.input = argv[++i];
    } else if (tok === "--dossier" && argv[i + 1]) {
      args.dossier = argv[++i];
    } else if (tok === "--seed" && argv[i + 1]) {
      args.seed = argv[++i];
    } else if ((tok === "--output-dir" || tok === "--out-dir") && argv[i + 1]) {
      args.outputDir = argv[++i];
    } else if (tok === "--out" && argv[i + 1]) {
      args.out = argv[++i];
    } else if (tok === "--help" || tok === "-h") {
      args.help = true;
    } else if (!tok.startsWith("--") && !args.input) {
      args.input = tok;
    }
  }
  return args;
}

export async function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help || !args.input) {
    console.error(
      "Usage: node scripts/run_psr2_ts_lab_ablation.mjs --input <ablation-spec.json> [--dossier <observatory-dossier.json>] [--seed <seed>] [--output-dir <dir>] [--out <bundle.json>]",
    );
    return args.help ? 0 : 2;
  }

  const runner = await loadCanonicalTsLabRunner();
  const sourceFilenames = [args.input, args.dossier, args.outputDir, args.out].filter(Boolean);
  for (const fp of sourceFilenames) {
    runner.assertSafeLabFilename(fp, "cli_path");
  }

  const spec = JSON.parse(readFileSync(args.input, "utf8"));
  if (args.seed) {
    spec.seed = args.seed;
  }
  if (args.dossier) {
    const dossier = JSON.parse(readFileSync(args.dossier, "utf8"));
    runner.assertZeroSecretsInLab(dossier, "linked_observatory_dossier");
    if (
      (!Array.isArray(spec.source_candidate_ids) || spec.source_candidate_ids.length === 0) &&
      Array.isArray(dossier.candidates) &&
      dossier.candidates.length > 0
    ) {
      spec.source_candidate_ids = dossier.candidates
        .map((c) => c?.candidate_id)
        .filter((id) => typeof id === "string" && id.length > 0);
    }
  }
  spec.source_filenames = sourceFilenames;

  const bundle = await runner.runPsr2TsLabAblation(spec);

  if (args.outputDir) {
    mkdirSync(args.outputDir, { recursive: true });
    writeFileSync(
      join(args.outputDir, "lab_result.json"),
      `${JSON.stringify(bundle.lab_result, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(args.outputDir, "lab_audit_record.json"),
      `${JSON.stringify(bundle.lab_audit_record, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(args.outputDir, "lab_audit_records.json"),
      `${JSON.stringify(bundle.lab_audit_records, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      join(args.outputDir, "ts_lab_ablation_bundle.json"),
      `${JSON.stringify(bundle, null, 2)}\n`,
      "utf8",
    );
  }
  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  }

  console.log(JSON.stringify(bundle, null, 2));
  return 0;
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runCli()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }, null, 2));
      process.exitCode = 2;
    });
}
