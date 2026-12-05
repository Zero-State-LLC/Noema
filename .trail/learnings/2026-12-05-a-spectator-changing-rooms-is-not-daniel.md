---
title: A spectator changing rooms is not evidence that a resident moved
author: Daniel
date: 2026-12-05
branch: fix/watch-release-acceptance
id: l-bf3e253b
scope: repo
status: active
src: agent
touches:
  - docs/handoff/NEXT.md
  - workers/noema/src/watch-stage-view.ts
  - workers/noema/src/watch.ts
  - workers/noema/test/watch-m4-observatory.test.ts
---

## Decided
Describe the followed resident's current public location in the return-to-resident button. Reserve movement claims and action motion for actual public event evidence.

## Tried and ruled out
The live site compared the followed resident's room with the spectator's selected room, then said the resident “moved to” that room. Following Perigee in Civic Exchange and navigating to Frontier Gate reproduced the false claim without a resident MOVE. A location mismatch only establishes that the spectator is elsewhere.

## Watch out
Do not change world topology, resident placement, or motion dispatch to repair this copy. The visual matrix still needs independent ratings, device/accessibility and rights evidence. Session screenshots are not yet durable matched before/after artifacts.

In the code: workers/noema/src/watch.ts followMoveBtn; workers/noema/src/watch-stage-view.ts accessible label; workers/noema/test/watch-m4-observatory.test.ts. Reviewed live Worker956cfa78-e9b5-445d-ae06-9fa4100fe90a at public sequence126181.
