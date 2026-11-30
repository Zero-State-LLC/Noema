# Lossless oversized world snapshots (#986)

## Scope

`NoemaWorldDO` can exhaust the storage backend's per-value limit even when its message tail is already bounded. The production runtime reported `save TOOBIG; no safe compaction available` while canonical head reads were healthy and sequence 106984 remained fixed on 2026-11-30. This change prepares a persistence fix. It is not a production deployment or a claim that the live world has recovered.

No Player, trade, budget, material lot, message or replay receipt is removed to make a normal save fit. No Supabase schema, Durable Object migration declaration, authorization rule or world mechanic changes.

## Storage contract

- A small snapshot keeps the existing native `world` value. Legacy snapshots remain readable.
- If the backend rejects a value as `TOOBIG`, `SQLITE_TOOBIG`, or the documented native value-size `RangeError`, the writer splits the value into a native structured-value tree.
- `world` becomes a versioned `native-tree-v1` manifest with a generation, root node and node count. Nodes are stored as `__noema_world_chunk:<generation>:<id>`.
- Object groups, array ranges and strings split adaptively until each native value fits. There is no JSON serialization or Worker `node:v8` dependency. Values such as `undefined`, non-finite numbers and Unicode remain values rather than being converted through JSON.
- Publishing a new manifest, its nodes and removal of the prior generation happen in one storage transaction. Any failure rolls the transaction back. Reads use a transaction so cleanup cannot race a reader of the prior generation.
- Missing nodes, malformed metadata, cycles requiring tree splitting and unsupported oversized native shapes fail closed. They do not bootstrap a replacement world. Acyclic aliases preserve value equality, not cross-node reference identity.
- Allowed administrative reseeding retains its existing admission checks and publishes snapshot plus metadata atomically. Frozen active worlds remain protected.
- The old bounded-message fallback remains only when the lossless save itself cannot complete. Existing no-transaction failure fixtures still exercise that compatibility path. A storage error is never treated as authorization to remove Players, trades or replay receipts.

## Validation

Run from `workers/noema`:

```sh
npx vitest run test/world-storage.test.ts test/world-storage-integration-986.test.ts test/storage-size-preservation.test.ts
node scripts/world-storage-acceptance.mjs
npm test
npm run typecheck
```

The handler regression enforces a native serialized-size cap on every value, not just the `world` key. It exercises oversized replay receipts, a successful real-handler save, cold reconstruction, exact MOVE replay without an additional sequence advance, and a missing published chunk that leaves stored state unchanged.

The local runtime acceptance uses Miniflare/workerd with a persistent local Durable Object namespace. The verified run raised real `SQLITE_TOOBIG` errors for 16/32 MiB values and recovered within the transaction. Three complete world fixtures of 12,763,726, 15,271,522 and 17,779,324 JSON bytes each used nine native chunks and survived replacement and three disk-backed cold restarts. An injected failure after chunk writes but before manifest publication rolled back all new keys and retained the prior world across a fourth cold restart. A final small snapshot removed all chunks. The installed local runtime accepted 128/129/256 changed-key transactions.

The local runtime did **not** enforce the remote legacy 128 KiB value limit. That boundary is covered by native-size-capped helper and handler tests, not claimed as a real local platform result. The real runtime test instead proves the actual backend rejection, chunk-publication and rollback paths with the installed workerd version. The existing Worker regression CI job runs this acceptance too.

## Production gate and rollback

Production deployment remains a separate operator decision. Before deployment, record the exact approved head, green CI, the canonical revision and sequence, and the absence of unsettled work. After deployment, verify advancing canonical sequence and accepted player actions, not just `/ready` reporting ACTIVE.

**Do not roll back to a build that only understands the legacy `world` value after a chunk manifest has been published.** Such a build cannot decode the new format. Any rollback build must retain this reader and writer. Converting back to a legacy value is possible only when the complete snapshot fits, with a tested atomic conversion and separate approval for any live repair. Never delete chunks or discard replay receipts as a rollback shortcut.

No live repair or migration is performed by the local acceptance command.
