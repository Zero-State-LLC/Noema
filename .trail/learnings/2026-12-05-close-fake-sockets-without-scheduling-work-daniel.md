---
title: Close fake sockets without scheduling work after fixture teardown
author: Daniel
date: 2026-12-05
branch: fix/watch-mobile-first-view
id: l-7ef2b926
scope: repo
status: active
src: agent
touches:
  - docs/WATCH-DISTRICT-PRODUCTION.md
  - docs/handoff/NEXT.md
  - workers/noema/src/watch.ts
  - workers/noema/test/watch-live.test.ts
---

## Decided
Detach the fake WebSocket close callback before closing it during H7 fixture teardown. Preserve every stream assertion and the real reconnect behavior during the test.
## Tried and ruled out
The unchanged base passed all 128 WATCH assertions but later failed on a reconnect timer reading document.hidden after the fixture restored globals. Broadening a deadline cannot fix a callback that outlives its fake document. DOM timeouts under concurrent browser work were a separate symptom; an isolated unchanged M4 run passed.
## Watch out
Do not suppress uncaught errors or change production reconnect policy to accommodate a fixture. Browser and test contention is plausible, but a passing retry does not prove its sole cause.
In the code: workers/noema/test/watch-live.test.ts H7 stream test finally block; bootWatchClient.restore; Noema issue1104.
