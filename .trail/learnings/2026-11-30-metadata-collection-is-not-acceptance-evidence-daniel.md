---
title: Metadata collection is not acceptance evidence
author: Daniel
date: 2026-11-30
branch: test/next40-integration-20261130
id: l-c0a64ed8
scope: repo
status: active
src: agent
touches:
  - scripts/collect_isolated_r4_receipt.py
---

## Decided
- A local metadata collector must not claim AC17, C9, G5 or R4 suites passed when it never executed or consumed their evidence. Its redaction subprocess exit must propagate to the operator.
- Offline receipt checking binds independently chosen run/source/version/world and named checks. It reports consistency only, never authenticity or hosted acceptance.
## In the code:
- scripts/collect_isolated_r4_receipt.py and scripts/verify_qualification_receipt.py, with actual CLI regressions in tests/test_collect_isolated_r4_receipt.py and tests/test_verify_qualification_receipt.py.
## Tried and ruled out
- Returning zero after a privacy validator rejection silently made unsafe publication automation appear successful. Four failing CLI cases reproduced this before repair.
