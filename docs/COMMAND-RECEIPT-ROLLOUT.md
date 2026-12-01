# Hosted command receipt rollout

The gateway must return the outcome of the authenticated actor’s logical action. A retry uses the same idempotency key and client action sequence. A committed retry must not spend again, append another event or replace the current head with an older receipt. This repairs the existing [Controller contract](https://github.com/Zero-State-LLC/Noema-Specs/blob/966a689c20f38b04b7ec6a4429275fbc450532fb/docs/AGENT-HARNESS.md#L425-L436).

## Before release

1. Record the active Worker version, world and genesis, fence, revision, sequence, state digest and ledger head digest. Preserve the SQL and DO recovery points for the same quiet interval. Check actual namespace backing and storage lineage in the provider inventory.
2. Use a disposable database and an isolated world to rehearse the migration and failure tests. Include at least two actors submitting concurrent different intents, one re-used key with a changed payload, a lost post-commit response and loss of the local world value. Compare each accepted command with its actor-scoped SQL receipt and actual committed effect. Test replay after a later actor has advanced the world.
3. Reconcile the six November 29 UTC compactions against the best retained pre/post snapshots and event history. Record where actor holdings, replay records or trades cannot be reconstructed. A log count alone does not authorize reconstruction.
4. Review retention of exact command outcomes with the same access restrictions as private player observations. Plan for growth using **actual result bytes per accepted command**. Include the new command settlement table in consistent backups alongside canonical settlements, heads and events. Preserve local control and revocation data independently. Periodically restore all four SQL tables and replay a committed command as its original actor.
5. Drain or fence live mutations for the migration and Worker transition. The legacy RPC will refuse old receipts without a matching fingerprint, and an unmodified Worker can interpret that refusal as an incident. Apply the SQL migration before a Worker release that requires its RPCs. This is a separately approved production operation. Let PostgREST refresh its schema cache, then run `node scripts/inspect-settlement.mjs --require-command-receipts` from workers/noema with the approved operator environment. The probe uses read-only OpenAPI discovery and never submits a command. A missing or stale RPC schema must block release.

## Apply the migration

Applying the receipt migrations is a separately approved production operation. They are never applied by merging. Apply them in this order, each in its own transaction:

1. `20261129010000_noema_settlement_replay_binding.sql` (#989, already on main).
2. `20261130030000_noema_command_settlement.sql` (the receipt wrapper and command receipt table).
3. `20261201010000_noema_settlement_found_handoff.sql` (hands an existing same-world settlement back to #989's body).

Apply 2 and 3 together in the same fenced window. Between them, a replay of an existing settlement is refused with `SETTLEMENT_CONFLICT`, which an unmodified Worker treats as an incident. After 3, a lost race on the same slot keeps #989's `DUPLICATE_EVENT_CONFLICT` (the Worker resyncs and stays out of INCIDENT), an exact replay of a settlement created before the wrapper is idempotent, and `SETTLEMENT_CONFLICT` is reserved for a settlement id that belongs to another world.

1. Fence live mutations first and confirm no settlement is in flight. The fence is still required with the timeouts below.
2. Each receipt migration sets `lock_timeout = '2s'` and `statement_timeout = '60s'` and resets both at the end. `ADD COLUMN` needs an ACCESS EXCLUSIVE lock on `noema_canonical_settlements`; without a bound it can queue behind a slow settlement and then block every later reader and writer of that table. Do not raise these values to get the migration through. A timeout means the fence is incomplete.
3. Apply the file in one transaction (the migration runner does this; a hand run must wrap it in `BEGIN`/`COMMIT`). On a lock or statement timeout the whole transaction rolls back and the identical file can be retried after the fence is confirmed. The file is intentionally not idempotent; never re-run parts of it by hand.
4. Do not apply it while the database is degraded (statement timeouts or Data API 5xx on world head reads).
5. Ordering: after these files the 12-argument `noema_commit_canonical_settlement` is the receipt wrapper and the original body is `noema_commit_canonical_settlement_internal`. Never apply an older-timestamp migration that replaces the 12-argument function after this one (for example with `supabase db push --include-all`), and never ship a later one that does not delegate to `_internal`. Either silently removes the wrapper. `tests/test_command_receipt_migration_order.py` fails CI on such a file.

## Roll forward and recover

Release through the repository's dispatch-only deployment workflow. Record the returned version and pin evidence. Check a read-only production sample for receipt errors, stale-head resync, oversized saves, canonical lag and WATCH freshness. Compare per-stage elapsed time and response bytes with the same isolated baseline. The extra durable receipt lookup is an additional round trip. The skinny second head read reduces bytes; neither observation establishes a net production latency improvement.

The command receipt table starts empty. Historical canonical settlements created before this migration have no authoritative actor/key/intent/outcome mapping. Never manufacture one from an event slot. A database backup restored without the command receipt table cannot guarantee safe retry of post-release commands.

Once the new path accepts traffic, retain all new SQL receipts and ordered events. A prior Worker that cannot consult these receipts cannot safely handle retries of those commands. If rollback is necessary, fence mutations and use a receipt-aware compatibility build. Restore or rebuild the world working copy against the latest verified canonical head; compare actor outcomes, state digest, sequence and ledger digest. Resume only after an original post-release client key returns the exact durable outcome without moving the head. Never roll SQL back to a pre-release snapshot and reopen on top of missing accepted commands.

For a converted local replay store, use code that understands its persisted format on recovery and rollback. Switching off new conversions is different from reverting the format of a world that has already converted. Preserve the manifest, stored results, recent local-only observations and the corresponding world value at the same checkpoint.

The local format keeps up to the latest 200 JSON replay results in actor/key insertion order. A versioned World pointer, local replay chunks, world state and any supplied metadata update in one Durable Object storage transaction. The combined payload cap is 16 MiB and 512 chunks, with at most 96 KiB per chunk. A rejected write leaves the previous pointer, bytes and replay window in place. A normal OBSERVE can refresh `last_seen_ms` and add a replay entry. Session binding `controlling_session_id` shares the separate presence component. The semantic world component is reused when its bytes match, including during replay-only and presence-only changes.

Use a format-aware build for World export and recovery. The `world` key keeps the world identity for direct binding checks. After conversion it is a manifest, so restoring that key alone is incomplete. Restore its referenced chunks and `world_meta` from the same storage checkpoint, or restore the semantic world from the canonical SQL head with the SQL receipts. Recovery from SQL alone cannot reconstruct the previous local-only replay and presence window. Setting `NOEMA_BOUNDED_REPLAY_STORAGE` off stops new conversions. Already-converted worlds retain the versioned format.

## World snapshot formats

Two formats can be stored under the `world` key. `WorldSnapshotStorage` (workers/noema/src/world-snapshot-storage.ts) detects which one is present on every read, and an ambiguous or malformed root fails closed.

| Root | Written when | Reader |
| --- | --- | --- |
| absent or a whole world value (plain) | the world fits in one value | both |
| `native-tree-v1` manifest (#1004) | default, flag off, world too large for one value | main's `loadWorldSnapshot` |
| `noema-world-chunks/1` pointer | only with `NOEMA_BOUNDED_REPLAY_STORAGE=1` | the split store |

- **Default.** native-tree-v1 is the default and the production format. When the flag is off and the root is not split, saves go through main's `saveWorldSnapshot` unchanged. `deploy-stage0.sh` enables command receipts only and does not set the storage flag.
- **Fail-closed checks.** Main's `loadWorldSnapshot` and `saveWorldSnapshot` refuse a split root rather than read or overwrite it. Identity checks read through the same detector.
- **Forward conversion.** With the flag on, the next save converts a plain or native-tree-v1 world to the split store. The native chunks are deleted in the same transaction.
- **Turning the flag off.** This does not convert a split world back implicitly. The world stays readable and writable in its split format.
- **Explicit migration.** `migrate("native-tree-v1")` and `migrate("noema-world-chunks/1")` convert the stored world in one transaction and delete the other format's chunks. Each is idempotent, so a second call reports `changed: false`. Each is fenced against a concurrent writer and leaves the previous rows intact on failure. Converting to the split store keeps the newest 200 replay receipts, the same bound as the live command path. Older receipts are dropped: `migrate()` returns `dropped_receipts` and logs a `world_snapshot_migration_dropped_replay` line with the count, and a retry of a dropped key falls back to the durable SQL receipt. No endpoint invokes migration. Running it against hosted storage is a separately approved operation.
- **Corrupt roots.** A root that is not an object, or that carries an unknown `format` marker or native tag, is refused on read and write. It is never treated as a plain world.
- **Rolling back below this release.** A build without `WorldSnapshotStorage` cannot read a split root. Before rolling back, run `migrate("native-tree-v1")` for every converted world (a separately approved operation), then confirm `format()` reports `native-tree-v1` or `plain`.
