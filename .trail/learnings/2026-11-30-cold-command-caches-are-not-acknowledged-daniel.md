---
title: Cold command caches are not acknowledged canonical receipts
author: Daniel
date: 2026-11-30
branch: test/next40-settlement-20261130
id: l-497c2a80
scope: repo
status: active
src: agent
touches:
  - workers/noema/test/settlement-recovery-ambiguous-head.test.ts
  - workers/noema/test/settlement-recovery-http.test.ts
  - workers/noema/src/world-do.ts
---

## Decided
Qualify warm response-loss replay separately from cold exact-receipt recovery. The #988 acknowledgment Map is isolate-local. A successful canonical commit and successful DO world save do not make the persisted reducer cache an acknowledged receipt after a DO restart. Keep cold exact replay as an explicit owner-gated durability decision, not permission to trust historical reducer success.

## Tried and ruled out
The initial public HTTP test expected identical successful MOVE bytes after a restart. It passed while warm and failed cold with COMMAND_FAILED, without a second RPC or repeated energy charge. A two-Player/two-world test reproduced the same gap independently. Do not remove the unverified-history guard or introduce receipt keys/split storage merely to make that expectation green: both would require a selected authority and crash-ordering contract.

## In the code
workers/noema/src/world-do.ts committedActionOutcomes and applyCommandOnce.
workers/noema/test/settlement-next40-public-seams.test.ts characterizes warm exact replay, cold fail-closed behavior and scope isolation.
docs/SETTLEMENT-QUALIFICATION-SLICES07-15.md records the original failures and decision checklist.
