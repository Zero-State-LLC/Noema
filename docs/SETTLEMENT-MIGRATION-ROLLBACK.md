# Wave 3 Settlement Migration Hygiene & Rollback Guide

This guide documents forward-only migration hygiene, index lifecycle, peer-receipt trust
assumptions, and rollback constraints for the Wave 3 settlement stack:

- `supabase/migrations/20261202010000_noema_delta_checkpoint_settlement.sql` (applied; do not edit)
- `supabase/migrations/20261202020000_noema_checkpoint_gate_retention.sql` (applied; do not edit)
- `supabase/migrations/20261202030000_noema_wave3_hygiene_and_peer_binding.sql` (forward hygiene + peer binding)

## 1. Index creation and cleanup

`20261202010000` introduced two B-tree indexes that duplicated existing constraints:

- `noema_canonical_settlements_world_rev_idx` on `(world_id, revision)` duplicated `UNIQUE (world_id, revision)` already created in `20260813233000_noema_atomic_canonical_settlement.sql`.
- `noema_world_checkpoints_world_rev_desc_idx` on `(world_id, revision DESC)` duplicated `PRIMARY KEY (world_id, revision)` on `noema_world_checkpoints`, which PostgreSQL scans backward for `ORDER BY revision DESC`.

`20261202030000` drops both redundant indexes using `DROP INDEX IF EXISTS` (bounded by `lock_timeout = '2s'`, `statement_timeout = '60s'`) while retaining `noema_command_settlements_settlement_id_idx` for non-unique lookup of co-resolved peer rows by `settlement_id`.

All functions in `20261202030000` use `CREATE OR REPLACE FUNCTION`, preserve the exact 20-argument signature and `v_ack` return keys of `public.noema_commit_command_settlement`, and leave the 12-argument `public.noema_commit_canonical_settlement` receipt wrapper untouched (verified by `tests/test_command_receipt_migration_order.py`).

## 2. Co-resolved peer receipt trust assumption and replay binding

- **Trust boundary:** The authenticated Cloudflare Worker Durable Object (`NoemaWorldDO`) is the sole authority computing co-resolved tempo peer receipts and calling `public.noema_commit_command_settlement` under the PostgreSQL `service_role` credential. Clients never submit `p_peer_receipts` directly.
- **Canonical binding:** Both the Worker (`peerReceiptsBindingDigest` / `settlementRequestBindingDigest` in `workers/noema/src/settle.ts`) and PostgreSQL (`public.noema_peer_receipts_binding_digest`) canonicalize co-resolved peer receipts by sorting UTF-8 hex tuples `(actor_id, idempotency_key, intent_digest)` under bytewise `COLLATE "C"` order and hashing with SHA-256.
- **Replay enforcement:** `public.noema_commit_command_settlement` stores `peer_receipts_digest` on `noema_canonical_settlements` and folds it into `request_binding_digest`. On replay, retrying the same command settlement with a different peer set raises `IDEMPOTENCY_CONFLICT` rather than returning an idempotent replay. Pre-`20261202030000` rows fall back to deriving the canonical digest from existing peer rows sharing the same `settlement_id`.

## 3. Irreversible constraint change & safe rollback procedure

`20261202010000` dropped `noema_command_settlements_settlement_id_key` (`UNIQUE (settlement_id)`) so multiple co-resolved tempo peer actors can atomically share one `settlement_id` while retaining unique `command_identity = sha256([world_id, actor_id, idempotency_key])`.

**Why this constraint drop cannot be reversed in-place:**
Once any multi-actor tempo batch commits peer receipts into `noema_command_settlements`, multiple rows legitimately share the same `settlement_id`. Re-adding `UNIQUE (settlement_id)` will fail with a uniqueness violation unless co-resolved peer receipts are deleted, which would destroy durable retry safety for those peer actors.

**Safe rollback procedure:**
1. **Fence live mutations** on the world before changing Worker versions or SQL functions.
2. **Never re-add `UNIQUE (settlement_id)`** while multi-actor rows exist in `noema_command_settlements` (`SELECT settlement_id FROM public.noema_command_settlements GROUP BY settlement_id HAVING count(*) > 1`).
3. **Disable delta-only mode safely without dropping schema:** Leave `NOEMA_CHECKPOINT_INTERVAL` unset (or `1`) so the Worker writes full snapshots to `noema_world_heads` while keeping `noema_world_checkpoints`, `delta_patch`, and peer receipt rows intact.
4. **Roll back Worker code only to a receipt-aware compatibility build** that still consults `noema_get_command_settlement` and `noema_commit_command_settlement`. Never roll SQL back to a pre-receipt snapshot and reopen on top of lost accepted commands.

## 4. Benchmark & soak test qualification (S14)

- The Wave 3 soak benchmark (`workers/noema/test/wave3-settlement-soak.test.ts` and `scripts/benchmark_settlement_wave3.mjs`) measures **outbound HTTP JSON request payload bytes** from `NoemaWorldDO` / `settle.ts` against a stubbed `fetch` transport (e.g., the ~84% wire payload reduction figure at `NOEMA_CHECKPOINT_INTERVAL = 25`), **not** PostgreSQL on-disk storage, WAL size, or TOAST compression.
- Peer-receipt checks in unit soak tests execute against the in-memory mock transport; real PostgreSQL schema, constraint, lock-timeout, and RPC verification runs in CI's `Command receipts on PostgreSQL and workerd` job (`supabase/tests/command_settlement.py`).
