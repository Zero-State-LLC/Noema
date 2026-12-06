#!/usr/bin/env node
// Lighthouse mobile medians for the public noema.guru pages (owner decision 22, 2026-12-05).
//
// Records only: every Lighthouse failure is written down and the script still exits 0, so it
// can never fail a build.
//
//   node scripts/lighthouse_medians.mjs run --base https://noema.guru --runs 3 --out lighthouse-out
//   node scripts/lighthouse_medians.mjs summarize lighthouse-out
//
// `run` interleaves the pages round by round, so a slow moment on the runner is spread across
// pages instead of landing on one. Set LIGHTHOUSE_BIN to use a local Lighthouse instead of npx.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const LIGHTHOUSE_VERSION = "12.8.2";

// WATCH is out of scope for the site upgrade, so it is not measured here. The whitepaper pages
// joined on 2026-12-06, when they went live, so the S8 review has their numbers too.
export const PAGES = [
  ["home", "/"],
  ["manifesto", "/manifesto"],
  ["connect", "/connect"],
  ["study", "/study"],
  ["privacy", "/privacy"],
  ["whitepaper", "/whitepaper"],
  ["whitepaper-economy", "/whitepaper/economy"],
];

const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];
const AUDITS = [
  "first-contentful-paint",
  "largest-contentful-paint",
  "total-blocking-time",
  "cumulative-layout-shift",
  "speed-index",
  "total-byte-weight",
];

export function median(values) {
  const sorted = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// One Lighthouse JSON report reduced to the numbers this workflow records.
export function extract(report) {
  const row = {};
  for (const id of CATEGORIES) {
    const score = report?.categories?.[id]?.score;
    row[id] = typeof score === "number" ? Math.round(score * 100) : null;
  }
  for (const id of AUDITS) {
    const value = report?.audits?.[id]?.numericValue;
    row[id] = typeof value === "number" ? value : null;
  }
  row.benchmarkIndex = report?.environment?.benchmarkIndex ?? null;
  row.lighthouseVersion = report?.lighthouseVersion ?? null;
  return row;
}

// <page>-<run>.json, where a page name may itself hold hyphens (whitepaper-economy).
const REPORT_FILE = /^[a-z]+(?:-[a-z]+)*-\d+\.json$/;
const isReportOf = (name, f) => REPORT_FILE.test(f) && f.slice(0, f.lastIndexOf("-")) === name;
const OWNED_FILES = ["failures.json", "medians.json", "medians.md"];

// Each `run` starts clean, so a reused folder never mixes in reports from an earlier
// run, another origin or another run count. Only this script's own files are removed.
export function clearOwnedFiles(dir) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    if (REPORT_FILE.test(f) || OWNED_FILES.includes(f)) rmSync(join(dir, f), { force: true });
  }
}

// Reports are named <page>-<run>.json. Failures are listed in failures.json by `run`.
export function summarize(dir) {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => REPORT_FILE.test(f)) : [];
  const failures = existsSync(join(dir, "failures.json")) ? JSON.parse(readFileSync(join(dir, "failures.json"), "utf8")) : [];
  const pages = [];
  for (const [name, path] of PAGES) {
    const rows = files
      .filter((f) => isReportOf(name, f))
      .sort()
      .map((f) => {
        try {
          return extract(JSON.parse(readFileSync(join(dir, f), "utf8")));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const medians = {};
    for (const key of [...CATEGORIES, ...AUDITS, "benchmarkIndex"]) medians[key] = median(rows.map((r) => r[key]));
    pages.push({ name, path, runs: rows.length, failed: failures.filter((f) => f.page === name).length, medians, all: rows });
  }
  const versions = [...new Set(pages.flatMap((p) => p.all.map((r) => r.lighthouseVersion)).filter(Boolean))];
  return { lighthouseVersions: versions, formFactor: "mobile", pages, failures };
}

const ms = (v) => (v == null ? "–" : `${Math.round(v)} ms`);
const num = (v) => (v == null ? "–" : String(Math.round(v)));

export function markdown(summary, meta = {}) {
  const lines = [
    "## Lighthouse mobile medians",
    "",
    `Base: ${meta.base ?? "?"} · runs per page: ${meta.runs ?? "?"} · Lighthouse ${summary.lighthouseVersions.join(", ") || "?"} · records only, never fails a build.`,
    "",
    "| Page | Runs | Perf | A11y | BP | SEO | FCP | LCP | TBT | CLS | SI | Weight | Bench |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const p of summary.pages) {
    const m = p.medians;
    const runs = p.failed ? `${p.runs} (${p.failed} failed)` : String(p.runs);
    lines.push(
      `| ${p.path} | ${runs} | ${num(m.performance)} | ${num(m.accessibility)} | ${num(m["best-practices"])} | ${num(m.seo)} | ${ms(m["first-contentful-paint"])} | ${ms(m["largest-contentful-paint"])} | ${ms(m["total-blocking-time"])} | ${m["cumulative-layout-shift"] == null ? "–" : m["cumulative-layout-shift"].toFixed(3)} | ${ms(m["speed-index"])} | ${m["total-byte-weight"] == null ? "–" : `${Math.round(m["total-byte-weight"] / 1024)} KiB`} | ${num(m.benchmarkIndex)} |`,
    );
  }
  if (summary.failures.length) {
    lines.push("", "Failed runs:");
    for (const f of summary.failures) lines.push(`- ${f.page} run ${f.run}: ${f.reason}`);
  }
  return lines.join("\n") + "\n";
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--")) throw new Error(`unexpected argument ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

function lighthouseCommand() {
  if (process.env.LIGHTHOUSE_BIN) return [process.env.LIGHTHOUSE_BIN, []];
  return ["npx", ["--yes", `lighthouse@${LIGHTHOUSE_VERSION}`]];
}

function run({ base, runs, out }) {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`--base must be an https origin such as https://noema.guru, not ${base}`);
  }
  const count = Number(runs);
  if (!Number.isInteger(count) || count < 1 || count > 9) throw new Error(`--runs must be 1–9, not ${runs}`);
  mkdirSync(out, { recursive: true });
  clearOwnedFiles(out);
  const [bin, prefix] = lighthouseCommand();
  // GitHub's Ubuntu runners restrict unprivileged user namespaces, which Chrome's sandbox needs.
  const chromeFlags = process.platform === "linux" ? "--headless=new --no-sandbox" : "--headless=new";
  const failures = [];
  for (let i = 1; i <= count; i += 1) {
    for (const [name, path] of PAGES) {
      const target = new URL(path, url.origin).href;
      const output = join(out, `${name}-${i}.json`);
      const result = spawnSync(
        bin,
        [...prefix, target, "--quiet", "--output=json", `--output-path=${output}`, `--chrome-flags=${chromeFlags}`, `--only-categories=${CATEGORIES.join(",")}`],
        { encoding: "utf8", timeout: 180_000 },
      );
      const ok = result.status === 0 && existsSync(output);
      if (!ok) {
        const reason = (result.error?.message || result.stderr || `exit ${result.status}`).trim().split("\n").slice(-1)[0].slice(0, 200);
        failures.push({ page: name, run: i, reason });
      }
      console.log(`${name} run ${i}: ${ok ? "ok" : "FAILED"}`);
    }
  }
  writeFileSync(join(out, "failures.json"), JSON.stringify(failures, null, 2) + "\n");
  report(out, { base: url.origin, runs: count });
}

function report(out, meta) {
  const summary = summarize(out);
  writeFileSync(join(out, "medians.json"), JSON.stringify({ ...meta, ...summary }, null, 2) + "\n");
  const md = markdown(summary, meta);
  writeFileSync(join(out, "medians.md"), md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  process.stdout.write(md);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === "run") {
      const args = parseArgs(rest);
      run({ base: args.base ?? "https://noema.guru", runs: args.runs ?? "3", out: args.out ?? "lighthouse-out" });
    } else if (command === "summarize" && rest[0]) {
      report(rest[0], {});
    } else {
      console.error("usage: lighthouse_medians.mjs run [--base URL] [--runs N] [--out DIR] | summarize DIR");
      process.exitCode = 2;
    }
  } catch (error) {
    // A bad argument is the caller's mistake, so it is reported, but the workflow step still
    // records it and the job stays green: this workflow never fails a build.
    console.error(String(error?.message ?? error));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Lighthouse did not run: ${error?.message ?? error}\n`);
  }
}
