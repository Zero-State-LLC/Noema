---
title: Admitted pause work may finish; generic incident needs explicit completion authority
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-6faeceb8
scope: repo
status: active
replaces: l-2298bc5e
src: agent
touches:
  - scripts/qualify-civilization.py
  - workers/noema/src/world-do.ts
---

## Decided
- Owner acceptance on 2026-11-30T17:27:18.861Z clarifies that pre-PAUSED COLLECT admission counts as in-flight and may complete deterministically under existing idempotency and canonical authority.
- Generic INCIDENT is fail closed: already-admitted completion needs explicit applicable incident policy and unambiguous canonical writer/head. Without both, hold original pending identities and rearm only through authenticated verified recovery/resume.
## Tried and ruled out
- A blanket PAUSED alarm freeze contradicts the accepted in-flight exception.
- Guarding the alarm alone still permits an overdue OBSERVE admission clock to settle held INCIDENT work. Read paths must not advance that clock either.
- Retrofitting the original two universal-hold assertions as passing tests would erase proposal provenance. Preserve their exact archived bytes and add separate accepted-policy conformance.
## In the code
- Specs RFC-0147-admitted-action-lifecycle.md and docs/integration/OWNER-DECISIONS-2026-11-30.md record authority, not deployment.
- workers/noema/src/world-do.ts guards generic INCIDENT alarm/scheduling and read-driven admission, retaining pending tempo and authenticated lifecycle rearm.
- workers/noema/test/civilization-lifecycle-policy.test.ts qualifies actual Gateway/DO/alarm paths. test/proposals/civilization-lifecycle-hold.ts.fixture remains unchanged.
