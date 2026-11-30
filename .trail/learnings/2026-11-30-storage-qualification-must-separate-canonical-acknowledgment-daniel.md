---
title: Storage qualification must separate canonical acknowledgment from local persistence
author: Daniel
date: 2026-11-30
branch: fix/storage-qualification-20261130
id: l-51fe1a47
scope: repo
status: active
src: agent
touches:
  - workers/noema/test/agent-http-do-fixture.ts
---

## Decided
Treat post-canonical-ACK local world-save failure as a separate characterization and owner decision, not as permission for economic rollback. A failed client reply is not proof the canonical action failed. Keep replay byte strategy blocked until exact retry compatibility is selected, because dropping observations changes stored replies and splitting keys requires atomicity/recovery design.

## In the code
`workers/noema/src/world-do.ts` commits canonical settlement before the final `save()`. `workers/noema/test/storage-post-ack-failure.test.ts` proves canonical revision and MOVE effects survive TOOBIG or storage-unavailable local failures, while a cold LOOK can still see old local state and the next mutation restores the canonical head. `workers/noema/scripts/measure-replay-cache.mjs` compares bounded offline options without applying any policy. Decision packet: `docs/STORAGE-QUALIFICATION-SLICES06-10.md`.

## Watch out
When comparing against a seeded real-handler control, use a fresh request/idempotency key. Reusing an initial ENTER key silently replays ENTER and hides LOOK's normal attention charge. Storage byte measurements are JSON UTF-8 proxies, not Cloudflare serialized-value capacity claims.
