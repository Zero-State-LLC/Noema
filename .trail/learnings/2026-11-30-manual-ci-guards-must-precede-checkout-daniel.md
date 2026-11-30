---
title: Manual CI guards must precede checkout from workspace
author: Daniel
date: 2026-11-30
branch: test/recovery40-ci-20261130
id: l-94d6e230
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/ci.yml"
  - tests/test_ci_manual_dispatch.py
  - tests/test_runtime_ci_workflow.py
---

The Worker job has a job-level workers/noema cwd, which does not exist before actions/checkout. Actual manual run46334552515 failed before its source guard shell started while build passed. Pre-checkout guards must explicitly use github.workspace. Give the guard an id and keep failure-aware typecheck conditional on guard success plus !cancelled(), so tests failing still produce independent type diagnostics but rejected/unavailable source never runs npm. Actual stale-SHA negative dispatch is expected failure, not evidence the candidate suite failed. Exact-source successful dispatch remains separate from local literal-shell tests. Do not disable existing push/PR tests or dispatch production workflow to obtain branch CI.
