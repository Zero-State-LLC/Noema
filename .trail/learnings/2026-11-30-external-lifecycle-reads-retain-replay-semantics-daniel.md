---
title: External lifecycle reads retain replay semantics and rearmed alarms
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-9a16c5f0
scope: repo
status: active
src: agent
touches:
  - workers/noema/src/world-do.ts
  - workers/noema/src/world-actions.ts
  - workers/noema/test/agent-http-do-fixture.ts
---

Keep tempoResolve restricted to internal admitted-envelope RESOLVE replay. INCIDENT external reads use holdTempoAdmission so idempotency cache lookup remains active. Preserve an existing overdue COLLECT/PRESENT alarm across cached reads without postponing it or replacing explicit canonical-head retry backoff. Using tempoResolve for external INCIDENT reads reran LOOK and spent attention twice. Deleting an overdue alarm after cached OBSERVE stranded admitted work. The local Gateway/DO fake getAlarm returned null even after setAlarm; defect1011 records correction to latest same-DO set/delete state, not weakened assertions. Actual-interface RED four failed/two passed preceded source repair. Root109 tests across8files and typecheck passed after repair. These are local platform evidence, not hosted alarm proof.
