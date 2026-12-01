---
title: Settlement recovery needs one readable canonical snapshot
author: Daniel
date: 2026-11-30
branch: fix/recovery-integration-20261130
id: l-0bd08407
scope: repo
status: active
src: agent
touches:
  - workers/noema/src/world-do.ts
  - workers/noema/src/player-tempo.ts
---

## Decided
Recovery after a lost tempo commit must carry one head read through revision adoption and post-failClosed world rebasing. A second head read can disagree with the revision already adopted or disappear, leaving the batch frozen. Player gateway HTTP_5xx is retryable only after a readable canonical snapshot is available. A gateway error does not prove the SQL transaction rolled back, and an unavailable recovery head remains INCIDENT rather than healthy local truth.

## Tried and ruled out
Original PR984 read the recovery head twice. The actual DO alarm handler regression detects two reads, verifies the competing head's marker and sequence, preserves the pending slot, then retries against the adopted revision. Original PR985 retained ACTIVE when the recovery head disappeared. HTTP/DO tests for 520, 503 and 57014 reject that fallback. A readable moved head after 520 is adopted, but the failed response is not converted into a successful action receipt.

## Watch out
An empty COLLECT is deliberately held at its deadline and does not run cycle economics. LOOK fills an action slot. OBSERVE is not accepted by the hosted command schema. A supported non-slot COMMIT EQUIP with no accepted slots verifies the empty-window hold and unchanged energy instead of inventing a public empty-batch settlement reproduction. No speculative outcomes-length gate change was retained.

In the code: workers/noema/src/world-do.ts, workers/noema/src/player-tempo.ts, workers/noema/test/settlement-recovery-http.test.ts, workers/noema/test/settlement-recovery-ambiguous-head.test.ts, workers/noema/test/settlement-empty-tempo-batch.test.ts.
