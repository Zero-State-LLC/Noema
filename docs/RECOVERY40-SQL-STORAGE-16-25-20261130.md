# Recovery forty: SQL identity and storage, items 16-25

Date: November 30, 2026 UTC. Baseline: `2133e17`. This is an offline
qualification and decision packet, not a hosted rollout, new retention policy,
or proof of platform crash atomicity. No runtime, SQL migration, Specs pin,
shared fixture, provider configuration or production data changed.

## Requirement to evidence map

| Item | New evidence and distinction from prior packet | Boundary |
| --- | --- | --- |
| 16 | `storage-identity-boundaries.test.ts`: two authenticated Players use the same MOVE key and both advance independently. Same Player renews Controller credentials, then retries with changed direction after reconstruction and gets the original result with no additional debit. | Public HTTP/real reducers, memory storage, no canonical SQL. Prior matrix already covered canonical Player/world isolation. This extends Controller and payload behavior, not a new identity policy. |
| 17 | `sql-identity-storage.acceptance.mjs`: same settlement ID with changed world/genesis and bootstrap enabled refuses with unchanged heads/events/receipts. | Actual PostgreSQL. Prior matrix already covered individual world and genesis mutations. No new claim that a genesis can be reset in-place or old caches migrated safely. |
| 18 | Bound and legacy receipts each refuse null events, object events, malformed event sequence, malformed canonical text, and null state. Entire database snapshot remains unchanged, then exact retry still succeeds. | Ten actual PostgreSQL cases. Malformed canonical text is refused by digest validation, not claimed as exercising JSON parsing. Legacy malformed event sequence exercises the historical normalization path. |
| 19 | Distinct settlement IDs race at one existing head and at an absent bootstrap head. Both callers are observed waiting on PostgreSQL locks before release. Exactly one receipt/event/head update wins, and its exact retry succeeds. | Two actual PostgreSQL concurrency cases, unlike prior same-ID advisory-lock races. Bootstrap loser may be stale-head or unique-key refusal. No generalized fairness/throughput claim. |
| 20 | `storage-write-cut-boundaries.test.ts`: canonical ACK followed by failed `world_meta` write leaves old meta and old world. | Real DO route and explicit fake ACK, not a real database or process kill. Canonical effect is not rolled back. |
| 21 | Same test separately cuts the world write after successful meta write, then reconstructs DO. Cold LOOK reads local stale state. Next mutation fences from canonical state, commits revision 2 and retains holdings. | Distinct write boundaries, value-isolated synthetic storage. Reuses prior post-ACK world-failure conclusion and adds meta-first boundary, not relabelled new durability. |
| 22 | Three cold TOOBIG attempts produce six failed world writes with message tail still oversized. Every durable snapshot remains byte-for-structure equal, including acknowledged replay cache and all Players/holdings/trades. Removing cap allows original MOVE replay without debit. | Extends single pressure attempts to repeated reconstruction. Not real SQLite serialization or platform eviction. |
| 23 | Large-room real-handler measurement: retained Unicode description, 80 sites, six distinct Player budgets/holdings, 18 LOOK replies and six MOVE replies generated independently. | 24 real handler results, not round-robin expansion of three samples. Bounded synthetic workload, not production telemetry. |
| 24 | Checked-in `storage-mixed-player-report.json` is reproduced exactly by the test with a fixed clock. | UTF-8 JSON proxy only: 1,812,748 total bytes, 41,185 base-world bytes, 1,771,563 incremental cache bytes, 94,618 largest reply. Illustrative 128 KiB budget exceeded by 1,681,676 bytes. No platform limit asserted. |
| 25 | Compatible atomicity and retention choices below. | Decision-ready alternatives, not implemented policy. |

The historical `sql-settlement-replay.acceptance.mjs`,
`settlement-next40-public-seams.test.ts`, `storage-post-ack-failure.test.ts`,
`storage-size-preservation.test.ts` and `storage-replay-measurement.test.ts`
remain the source of prior claims. Rerunning them is compatibility checking,
not new-gap execution credit.

## Identity contract distinction

SQL receipt identity binds a complete candidate, including world, genesis,
actors, events and canonical state. New receipts retain a fixed-size digest.
Legacy receipts have no historical genesis/status/health evidence and cannot
reconstruct it from the current head. No historical metadata was fabricated.

Reducer replay identity is Player plus request/idempotency key within the loaded
world, not Controller plus payload. The acknowledged in-process cache additionally
includes world and genesis. A changed payload under the same Player/key therefore
returns the first cached result in this noncanonical fixture. This packet does
not promote that characterization into a new public payload-conflict contract.
Same-key canonical cold success remains separately owner-gated, as documented in
the prior settlement packet. A public retry identity policy must specify world,
genesis, Player, key and payload treatment together before any change.

## Decision record: preserve compatibility while decisions remain open

Current execution choice: retain shipped exact results and existing message-tail
compaction. Do not add expiry, further eviction, reply slimming, storage splitting
or a new public retry promise. Safety refusal under capacity is not availability.

1. **Durable exact replay with atomic canonical effect and result.** Store an
   immutable command-result receipt in the same canonical transaction as its
   economic event batch, bound to explicit identity and candidate digest. This
   best preserves exact reply semantics, but requires owner-approved schema,
   privilege, canonical serialization, migration and recovery design. A second
   independently committed result store cannot provide this atomicity by itself.
2. **Local world/meta atomic write.** A platform transaction or multi-key put may
   remove the local split between meta and world if validated on the actual
   platform. It cannot atomically couple a remote SQL ACK with local persistence,
   so it does not alone solve canonical-success/local-error or cold exact replay.
3. **Bounded result retention.** Expiry or admission limits need an explicit retry
   horizon, old-key behavior, per-Player fairness, migration and user-visible
   availability policy. Silently deleting evidence or re-executing old successful
   mutations is incompatible with exact replay. No new retention applied here.
4. **Split exact-result storage.** Preserves reply bodies only if publication,
   read-after-restart identity and canonical ACK binding are designed together.
   The measured cache alone is 1,771,565 JSON bytes, so moving it into one other
   value is not a sufficient capacity design. Per-result storage must account
   for largest-result size, key overhead, crash cuts and garbage collection.
5. **Slim replies.** Removing observations would reduce this workload to a
   hypothetical 56,312-byte world, but changes cached output. This is a byte
   counterfactual, not authorization to change the exact-result contract.

Needed next: owner selects a canonical receipt/publication and retention contract,
then validates actual workerd/storage crash cuts and PostgreSQL together. Real
platform serialization limits, cold exact response delivery, long-run pressure,
bootstrapping error normalization and in-place genesis migration remain unproved.

## Executed results

- New actual-PostgreSQL script: **13 checks passed**, including both observed
  two-caller lock barriers. Owned containers absent after both runs.
- Focused Worker matrix: **12 tests passed in four files**, comprising five new
  tests and seven unchanged compatibility cases. The byte report reproduced
  without the update flag. `npx tsc --noEmit` passed after tuple typing repair.
- Strengthening economic checks initially exposed an incorrect test assumption:
  cargo-bearing MOVE cost was not the empty-cargo one-energy debit. Final tests
  compare every budget against an independent no-write-failure two-MOVE control,
  rather than weakening the check or changing reducer behavior.
- `git diff --check` passed. `trail check --base 2133e17` reported no conflicts,
  with eight lexical worth-a-look notices that do not identify source conflicts.
  No canonical cold exact-success or duplicate head-read behavior was restored.

## Reproduction

```sh
cd workers/noema
npx vitest run test/storage-identity-boundaries.test.ts test/storage-write-cut-boundaries.test.ts test/storage-post-ack-failure.test.ts test/storage-size-preservation.test.ts
node scripts/sql-identity-storage.acceptance.mjs
npx tsc --noEmit
```

The new PostgreSQL script creates an owned disposable PostgreSQL 17 container
with no network or published ports and removes it in `finally`. It never reads
a configured database URL. The Worker tests use reserved `.invalid` destinations
and fake canonical ACKs only. No hosted/provider/billing/review operations ran.
