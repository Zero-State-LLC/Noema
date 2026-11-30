# Perihelion compaction reconciliation, 2026-11-29 UTC

**OBSERVED:** Six oversize compactions ran on the same `NoemaWorldDO` object in the `noema-gateway` service. The matching invocation for each compaction was a DO `POST /command` that returned HTTP 200. All six compaction records identify Worker version `0d3f69a5-fb18-4062-93ed-5661e9f50427`, which the deployment evidence maps to source `c13d58064a1ff0c1204984a094b6b9107369aab1`. Other logs from the same DO name `world.perihelion-reach-3` explicitly.

| Compaction UTC | Local time PT | System actor records dropped | Reported size | Same-invocation HTTP status and delay | Nearest same-object soft restore | Persisted save and canonical receipt |
| --- | --- | ---: | ---: | --- | --- | --- |
| 04:53:07.772 | Nov 28 20:53:07.772 | 6 | 1,717,638 | 200 at +429 ms | 8m 42s before | Unverified |
| 06:31:28.170 | Nov 28 22:31:28.170 | 5 | 1,733,241 | 200 at +250 ms | 8m 58s after | Unverified |
| 12:20:41.026 | Nov 29 04:20:41.026 | 6 | 1,796,793 | 200 at +248 ms | 10m 10s after | Unverified |
| 15:11:32.013 | Nov 29 07:11:32.013 | 5 | 1,839,470 | 200 at +315 ms | 11m 04s before | Unverified |
| 15:21:12.167 | Nov 29 07:21:12.167 | 5 | 1,842,994 | 200 at +296 ms | 18m 44s after | Unverified |
| 16:13:11.998 | Nov 29 08:13:11.998 | 6 | 1,849,972 | 200 at +240 ms | 15m 28s before | Unverified |

The size is measured **after** compaction. Although the log labels it as bytes, the code measures `JSON.stringify(world).length`, or UTF-16 code units. The 33 reported drops count actor-record removals across invocations and may include the same actor more than once. The deployed code also unconditionally empties the in-memory trade map and replay cache before retrying the storage write. It trims messages to the latest 20 when there are more than 20. The prior map sizes, actual durable contents, and any resulting user impact remain unverified. [Deployed compaction](https://github.com/Zero-State-LLC/Noema/blob/c13d58064a1ff0c1204984a094b6b9107369aab1/workers/noema/src/world-do.ts#L1411-L1448)

**OBSERVED within telemetry:** Queries found zero second `TOOBIG` markers, sequence-clamp messages, settlement-receipt messages, or literal `COMMAND_FAILED` messages for the UTC day. They returned 94 `settlement_soft_restore` markers on the same DO, all naming the same world, with zero within two minutes of a compaction. The nearest soft restores are listed for context. Their timings do not establish causal links. The exact request-ID join established the six internal HTTP responses. Those responses did not expose a body or a DO write or Postgres receipt. The source can serialize a failed command in a default HTTP 200 response. Its compaction marker runs before the retrying write, and successful canonical settlement for an eligible command can precede that write. [Deployed response](https://github.com/Zero-State-LLC/Noema/blob/c13d58064a1ff0c1204984a094b6b9107369aab1/workers/noema/src/world-do.ts#L1344-L1353) · [Commit and save order](https://github.com/Zero-State-LLC/Noema/blob/c13d58064a1ff0c1204984a094b6b9107369aab1/workers/noema/src/world-do.ts#L1556-L1582)

## Sources and open checks

- Cloudflare Workers Observability query used the exact service `$metadata.service = noema-gateway`, UTC interval `[2026-11-29T00:00:00Z, 2026-11-30T00:00:00Z)`, and dry event queries. Exact source-marker searches used `$metadata.message` substring filters. All six compaction events were joined to invocation events by request ID within the service and compared to restore events by DO identity. The evidence retains only the timestamps, aggregate or per-event counts, reported sizes, and response/marker classifications.
- The connected Supabase project list exposed no Noema project. The accessible workspace has the production schema and local test fixtures. No Noema production Postgres read session, historical checkpoint, or backup inventory was available here. `noema_canonical_settlements` stores historical revision/sequence and digests at `committed_at`. `noema_settled_events` stores history at `settled_at`. `noema_world_heads` is one current row per world and cannot by itself reconstruct prior state. The deployed receipt schema lacks a direct command request-ID join. [Settlements](https://github.com/Zero-State-LLC/Noema/blob/c13d58064a1ff0c1204984a094b6b9107369aab1/supabase/migrations/20260813233000_noema_atomic_canonical_settlement.sql#L18-L29) · [Events](https://github.com/Zero-State-LLC/Noema/blob/c13d58064a1ff0c1204984a094b6b9107369aab1/supabase/migrations/20260812195616_noema_settled_events.sql#L1-L13) · [Head](https://github.com/Zero-State-LLC/Noema/blob/c13d58064a1ff0c1204984a094b6b9107369aab1/supabase/migrations/20260813210000_noema_world_heads.sql#L1-L13)

## Remaining reconciliation

1. With authorized Noema read access, bracket each compaction by settlement revisions and event sequences for this world. Record per-window counts, continuity, and digest comparisons. Treat a time-near receipt as a candidate until an event, sequence, or request-specific trace links it to the invocation.
2. Inventory retained checkpoint or backup coverage read-only. If existing historical snapshots are available, compare revisions and state digests before and after each window, then compare actor and trade counts, message retention and replay protection. Keep object contents and identifiers out of the evidence note. Treat checkpoint recovery for forensic comparison as a separate approved action in an isolated destination.
3. Close each window only when the corresponding canonical receipt and state continuity are established. Record each unresolved item explicitly where no retained source can prove it.

Queries were read-only. No deployment, recovery, replay, or production write was performed.
