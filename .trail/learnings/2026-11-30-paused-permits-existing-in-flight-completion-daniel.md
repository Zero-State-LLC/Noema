---
title: "PAUSED permits existing in-flight completion, not a universal alarm freeze"
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-2298bc5e
scope: repo
status: active
src: agent
touches:
  - workers/noema/src/world-do.ts
---

## Decided
Do not infer that PAUSED universally forbids canonical settlement. Noema-Specs/docs/WORLD-OPERATIONS.md explicitly allows already-accepted in-flight reductions to complete or fail under existing idempotency rules. Whether a COLLECT-admitted tempo action qualifies as in-flight, and which INCIDENT policy permits completion, requires the owner decision in Noema#1010.
## Tried and ruled out
The overdue-alarm campaign initially expected cycle 0 to remain held after PAUSED or INCIDENT. The actual WorldDO alarm advanced it to 1. Reading the complete canonical exception ruled out silently adding a blanket lifecycle guard to WorldDO.alarm. No such source patch was made. Proposed failing hold assertions must remain preserved and labeled unaccepted policy, not fixed regressions.
## In the code
workers/noema/src/world-do.ts: alarm and scheduleTempoAlarm process admitted actions. The quiet/incident qualification distinguishes accepted read, denial, identity retention and lawful resume paths from the proposed universal hold policy. Noema-Specs/docs/SECURITY-SEQUENCES.md further conditions incident completion on declared policy.
