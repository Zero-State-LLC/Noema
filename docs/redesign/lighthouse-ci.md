# Lighthouse on GitHub Actions

Owner decision 22 (2026-12-05): measure the public pages on a clean Linux runner instead of a busy laptop, and keep the numbers. The workflow records only; it never fails a build and is not a required check.

- **Workflow.** [`.github/workflows/lighthouse.yml`](../../.github/workflows/lighthouse.yml).
- **Script.** [`scripts/lighthouse_medians.mjs`](../../scripts/lighthouse_medians.mjs).
- **Tests.** [`tests/test_lighthouse_workflow.py`](../../tests/test_lighthouse_workflow.py) checks that the workflow cannot gate, runs after the deploy workflow, is read-only and keeps its inputs out of the shell, and checks the median arithmetic on fixture reports.

## What it measures

- Lighthouse 12.8.2, the version behind the recorded baseline, mobile profile (its default). Bumping the version is a deliberate change: scores move between major versions.
- Seven pages: `/`, `/manifesto`, `/connect`, `/study`, `/privacy`, `/whitepaper` and `/whitepaper/economy`. The whitepaper pages joined on 2026-12-06, when they went live. WATCH is out of scope for the site upgrade.
- 3 runs per page, interleaved round by round, so a slow moment on the runner is spread across pages.
- Categories: performance, accessibility, best practices and SEO.
- Metrics: FCP, LCP, TBT, CLS, Speed Index, total byte weight, and the runner's benchmark index.
- Each value is the median of that metric across the page's runs.

## When it runs

- **By hand:** Actions → "Lighthouse (records only)" → Run workflow. `base_url` defaults to `https://noema.guru`; `runs` defaults to 3.
- **After every successful deploy:** it triggers on "Deploy Worker and open pin PR" completing with success, and waits 60 seconds first.

From a terminal:

```bash
gh workflow run lighthouse.yml --ref main
```

## Reading the results

- The job summary shows the medians table.
- The artifact `lighthouse-<run id>` (kept 90 days) holds every raw report, plus `medians.json`, `medians.md` and `failures.json`.
- A page with a failed run shows "(n failed)" in its row, and the reason is listed under the table.

To summarize reports you already have:

```bash
node scripts/lighthouse_medians.mjs summarize <dir>
```

To run it locally with your own Lighthouse:

```bash
LIGHTHOUSE_BIN=$(which lighthouse) node scripts/lighthouse_medians.mjs run --runs 1 --out lighthouse-out
```

## Known

- **SEO 92 on every page.** Lighthouse flags robots.txt line 31, `Content-Signal: search=yes,ai-train=no,use=reference`, as an unknown directive. Cloudflare adds that line through its managed robots.txt (content signals). It is a zone setting that says AI training is not allowed, so it stays unless the owner decides otherwise.
- **First local run (2026-12-05, Lighthouse 12.8.2, one round, a Mac under load; not the Linux baseline).** Perf: Home 89, Manifesto 93, Connect 85, Study 91, Privacy 96. Accessibility and best practices 100 on all five. The first Actions run replaces these as the baseline.
