---
title: Node acceptance probes must not match Vitest discovery
author: Daniel
date: 2026-11-30
branch: test/recovery40-ci-20261130
id: l-b9a4244c
scope: repo
status: active
src: agent
touches:
  - workers/noema/scripts/browser-harness-isolation.acceptance.mjs
  - workers/noema/scripts/local-browser-run.acceptance.mjs
  - workers/noema/scripts/browser-harness-normal.acceptance.mjs
---

Integrated npm test found three new node:test files named *.test.mjs and failed No test suite found even though all 3253 Vitest assertions passed. Issue997 records the failure. Rename Node-only probes to *.acceptance.mjs and retain explicit node --test execution: both full Vitest and eleven unchanged Node/browser probes pass. Do not hide failures with Vitest exclusions or remove assertions. Historical TAP source paths remain historical and must not be rewritten.
