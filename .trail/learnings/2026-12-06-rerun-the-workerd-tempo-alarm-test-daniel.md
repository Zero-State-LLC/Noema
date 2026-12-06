---
title: "Rerun the workerd tempo-alarm test once when it misses its window by tens of milliseconds on CI; don't loosen it"
author: Daniel
date: 2026-12-06
branch: docs/deploy-map-hero-connect
id: l-59a3f2f1
scope: repo
status: active
src: agent
touches:
  - spec-compat.json
  - workers/noema/test/workerd-tempo-hibernation-777.test.ts
---

## Decided
When test 1 of the #777 workerd tempo-alarm suite fails on a loaded CI runner by tens of milliseconds, rerun the failed job. Don't change the test or the alarm code. On 2026-12-06 it failed once on pin PR #1144, which changed only `spec-compat.json`. The same commit had passed the full suite twice before: in #1142's CI and in the deploy run's pre-deploy tests.

## Watch out
The test sleeps until the collect deadline plus 450 ms, then asserts the alarm had finished before it woke. A busy runner can fire the alarm late, and this time it finished 57 ms after the window. A failure much larger than that, or one that repeats, is worth investigating.

In the code: workers/noema/test/workerd-tempo-hibernation-777.test.ts:355 (`expect(after.alarms[0].finished).toBeLessThanOrEqual(idleEnd)`); the failing run was 47711458803; rerun with `gh run rerun <id> --failed`.
