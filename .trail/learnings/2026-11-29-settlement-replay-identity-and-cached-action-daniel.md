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
  - supabase/migrations/20261129030000_noema_legacy_settlement_replay_index.sql
---

Settlement identifiers are sequence-derived, not sufficient candidate identity. The SQL RPC must bind the complete new request with a fixed-size digest and serialize same-ID transactions. Do not persist a full world snapshot per immutable receipt, and do not reject all historical exact retries merely because the new digest column is absent. Legacy immutable receipt metadata plus normalized ledger events preserve historical economic identity, but cannot recreate old genesis/status/health. In NoemaWorldDO.applyCommand, cached action outcomes must skip canonical recommit because rebuilding at the latest head changes revision and event lineage. worldFromHead removes optimistic idempotency caches, so only outcomes positively acknowledged by canonical SQL may be retained across in-process contention resync. The bounded committedActionOutcomes map is not durable post-crash recovery. Actual authenticated workerd plus SQL exposed permissive fake-RPC assumptions, so retain both public seams and semantic economic comparisons.

Copilot review exposed that `seen_idempotency` alone is not acknowledgement: reducer success can be visible while its RPC remains pending. Same-key canonical operations must join an in-flight result before executing reducers or head refresh, with bounded admission/waiting and cleanup. Only the positively acknowledged cache permits successful ledger-bearing replay bypass. Unverified historical reducer entries fail closed, not receipt fabrication. Hold actual SQL acknowledgements in HTTP tests and exercise rejection plus unavailable head reads. Legacy event-batch lookup also needs `(settlement_id, world_id, sequence)` indexing, tested with unrelated ledger rows and natural EXPLAIN plans. Index deployment locking is a separate production decision.
