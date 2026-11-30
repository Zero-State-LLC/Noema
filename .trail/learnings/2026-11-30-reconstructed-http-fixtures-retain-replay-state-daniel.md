---
title: Reconstructed HTTP fixtures retain replay state but reset request counters
author: Daniel
date: 2026-11-30
branch: fix/material-affordances-987
id: l-f342169e
scope: repo
status: active
src: agent
touches:
  - workers/noema/src/world-actions.ts
  - workers/noema/test/agent-http-do-materials.test.ts
  - workers/noema/worker-configuration.d.ts
  - workers/noema/test/agent-http-do-fixture.ts
---

## Decided
- When reseeding the shared HTTP/DO harness from its persisted world, give the initial ENTER_WORLD a distinct explicit request_id. The new harness restarts its auto counter at http.1, so otherwise LOOK replays the earlier ENTER response instead of observing the seeded holdings.
## In the code
- workers/noema/test/agent-http-do-materials.test.ts materialHarness uses seed.enter before reconstructing harness(seeded).
- workers/noema/test/agent-http-do-fixture.ts command counter is local to each harness. Retained world replay state intentionally survives reconstruction.
