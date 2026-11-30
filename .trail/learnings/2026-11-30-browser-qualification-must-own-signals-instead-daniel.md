---
title: Browser qualification must own signals instead of competing with Playwright exits
author: Daniel
date: 2026-11-30
branch: test/recovery40-harness-20261130
id: l-c483d20d
scope: repo
status: active
src: agent
touches:
  - workers/noema/scripts/public-handler-browser-qualification.mjs
  - workers/noema/scripts/trace-browser-qualification.mjs
---

## Decided
- The two local browser qualification CLIs own SIGINT/SIGTERM cleanup and launch Playwright with handleSIGINT/handleSIGTERM disabled. Default Playwright SIGINT handling exits the process before the harness finally block removes its generated executable bundle.
- Keep browser launch promises owned before awaiting them, attempt browser/listener/temp cleanup independently, and create receipts exclusively outside the checkout with a fresh run ID. Existing historical receipts must fail EEXIST rather than be overwritten.
## Tried and ruled out
- Adding process signal listeners without disabling Playwright signal handling: actual Chromium SIGTERM cleanup passed but both SIGINT probes still left temporary bundles behind.
## Watch out
- Real CLI probes in workers/noema/scripts/browser-harness-isolation.acceptance.mjs cover post-launch assertion, SIGINT and SIGTERM. They do not establish SIGKILL or power-loss cleanup, provider controls, or hosted acceptance.
In the code: workers/noema/scripts/local-browser-run.mjs, workers/noema/scripts/trace-browser-qualification.mjs, workers/noema/scripts/public-handler-browser-qualification.mjs.
