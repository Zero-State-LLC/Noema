---
title: MOVE availability must share the executor access check
author: Daniel
date: 2026-12-05
branch: fix/watch-release-acceptance
id: l-2b5f195e
scope: repo
status: active
src: agent
touches:
  - workers/noema/src/world-actions.ts
  - workers/noema/test/access-policy-s0.test.ts
  - workers/noema/test/diplomacy-s2.test.ts
---

deriveAffordances computes MOVE affordability but does not enforce access policy. Perigee received available exits that the executor refused as restricted. buildObservation must retain the visible route while using isAccessDenied for the observing Player, so expiry, player-specific DENY, ALLOW_ONLY and ACCESS agreements stay identical to execution. Preserve an existing insufficient-energy reason by checking only affordable moves; never expose restriction IDs, parties or agreement details. Synthetic tests reproduced three false available cases before the fix. Contextual help already filters denied routes. Do not duplicate policy logic in the client or relax world restrictions to prove movement.
