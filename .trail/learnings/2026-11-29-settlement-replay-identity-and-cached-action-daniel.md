---
title: Settlement replay identity and cached action outcomes
author: Daniel
date: 2026-11-29
branch: fix/settlement-outcome-binding
id: l-8d17c089
scope: repo
status: active
src: agent
touches:
  - workers/noema/src/world-do.ts
  - supabase/migrations/20261129010000_noema_settlement_replay_binding.sql
---

Settlement identifiers are sequence-derived, not sufficient candidate identity. The SQL RPC must bind the complete new request with a fixed-size digest and serialize same-ID transactions. Do not persist a full world snapshot per immutable receipt, and do not reject all historical exact retries merely because the new digest column is absent. Legacy immutable receipt metadata plus normalized ledger events preserve historical economic identity, but cannot recreate old genesis/status/health. In NoemaWorldDO.applyCommand, cached action outcomes must skip canonical recommit because rebuilding at the latest head changes revision and event lineage. worldFromHead removes optimistic idempotency caches, so only outcomes positively acknowledged by canonical SQL may be retained across in-process contention resync. The bounded committedActionOutcomes map is not durable post-crash recovery. Actual authenticated workerd plus SQL exposed permissive fake-RPC assumptions, so retain both public seams and semantic economic comparisons.
