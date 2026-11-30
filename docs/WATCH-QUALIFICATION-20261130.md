# WATCH slices 31-35: local qualification

Date: 2026-11-30 UTC. Baseline product: `310b64084ccce97b446b1ae7a5f3b041541ee1b8`. This packet adds evidence without rewriting historical matrix states or closing issues #783/#784.

## 31: deterministic headline selection

Two permutation regressions exercise all six orderings of three candidates. Equal-sequence projection/line ties already select consistently. The ambient-to-concrete-deed fallback did not: it used the first incoming deed rather than the existing event rank. The new regression failed with `Older deed` instead of `Newer deed` before the one-line repair. The fallback now uses the same tier, sequence, projection and line ranking as the primary selection. No new causal rule or ranking policy was introduced. Both regressions pass. This does not assert arbitrary equal-sequence feed ordering or independently validate hosted transport.

## 32: supported-only causal presentation

The maintained WATCH suite verifies NOW/RECENTLY/WORLD without deriving causes from sequence adjacency, explicit-relation parsing, and conservative consequence wording. The consumer does not require a new positive causal-chain renderer. `explicitWatchCause` remains a helper, not proof of a rendered chain. No claims about motives, hidden relations or universal causal correctness are added.

## 33: bounded public disclosure

Existing H7 tests cover the closed, labeled native disclosure in text/pixel/map/3d modes, eight projected rows versus curated six, literal hostile text without HTML sinks, oversized/reordered transport caps, stable summary/open state, empty/recovered reads and private-field refusal. Existing hidden-room sweeps and entity-ID redaction checks pass. This is fixture-backed source/projection/consumer evidence, not a source-present/private-absent hosted endpoint sweep. It is a bounded public projection, not raw ledger access or complete history.

## 34: actual local browser observations

Chromium **159.0.8154.6**, Linux headless, **1440x900** and **375x812**, reduced motion enabled. Actual current `watchHtml` was bundled locally, with browser route interception supplying a synthetic quiet public frame and aborting all other network traffic. Native Enter opens/closes the public disclosure and retains summary focus at both viewports. Mobile first enters the visible Here sheet by keyboard and waits for its focus-management transition. Both viewports have one main landmark and no observed horizontal document overflow. These are automation-driven keyboard/reflow observations, not an unprimed human task, Chrome-branded desktop assessment, iPhone, screen reader, full no-canvas task matrix, or hosted deployment evidence. The fixture's incomplete envelope reports public events unavailable; this run therefore proves the disclosure interaction in that state, not populated-feed readback.

Initial harness attempts missed the asynchronous native toggle and mobile sheet focus transition. After waiting for those transitions, the unchanged product passed. A missing cached Python dependency was repaired with an isolated `uv run --with playwright` environment. These harness failures were not product regressions.

The Modern Web Guidance accessibility guide was read before assessment, especially native semantics, keyboard/focus and actual-screen-reader validation. No HTML/CSS/client-side JavaScript change was made.

## 35: actual assistive-technology gate remains open

**Zero actual AT assessments were executed.** Issue #783 requires competent testers on desktop Chrome keyboard-only, macOS Safari/VoiceOver, Windows Chrome/NVDA and iPhone Safari/VoiceOver with actual versions recorded. Linux headless Chromium, viewport emulation, existing static contrast tests and automated DOM assertions do not satisfy that matrix. Device/tester access and execution authorization remain prerequisites. No WCAG certification or closure is claimed.

## Validation

- Before repair: 204 existing selected tests passed. New permutation tests: one pass, one genuine failure.
- After repair: **206 tests in seven WATCH files passed**, tracked `tsc --noEmit` passed.
- Full Worker: **3,046 passed, 23 skipped**, 338 files total.
- Formal repository REVIEW gate: **612 Python passed, 46 skipped**. Optional integration skips are not acceptance.
- Read-only Supabase readiness gate: Automatic branching OFF and no preview branches before readiness completed and after it. No settings changed or resources created.

Reproduce the selector checks with `cd workers/noema && npx vitest run test/watch-selection-repeatability.test.ts test/watch-live.test.ts test/watch-spectator.test.ts test/watch-hidden-room-sweep.test.ts test/watch-entity-id-redaction.test.ts test/watch-live-region.test.ts test/watch-measured-a11y.test.ts`.
