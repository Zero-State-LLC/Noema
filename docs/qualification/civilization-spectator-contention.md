# Local spectator contention qualification

## Scope and actual interfaces

2026-11-30, local candidate based on `b9433d17`. Owned test:
`workers/noema/test/civilization-spectator-contention.test.ts`.

Anonymous `GET /v1/watch/live` goes through the actual Worker Gateway, then
`NoemaWorldDO.fetch` `/watch`, actual `buildWatchSnapshot` and `buildWatchLive`.
Agent token minting and authenticated `POST /v1/command` are actual application
handlers, including the actual command reducer. The shared HTTP fixture supplies
the isolated world, auth environment and non-target namespace fallback. A local
Map-backed storage/namespace seam replaces only the Cloudflare platform. External
fetch throws and is asserted unused. The build spy observes the original function,
not a replacement reducer or fabricated successful response.

## Deterministic campaign

One warm DO handles bounded bursts of **1, 8, 32** concurrent spectators. Each
burst is held at its first digest read. An event-loop continuation drain, not a
sleep or elapsed-time threshold, lets all ready spectators join. While that read
is held, the agent lawfully moves east and west. Every command must return HTTP
200, `ok: true`, the exact request identity and expected room. Each command is
replayed once with the same explicit idempotency key: response equality and
unchanged persisted world are required. There are six distinct successful MOVE
identities, six retained idempotency entries, strictly advancing write sequences,
and a final arrival-room position. No budget is edited during the campaign.

A genuine pre-write WATCH response is retained and consumed after the writes. Its
sequence must remain old. This is **not** an assertion that a newly requested
projection is stale. The blocked projection actually builds after the writes and
must reflect their persisted sequence. The subsequent separately requested WATCH
must independently read and build again at that same current sequence.

For each burst the assertions require exactly one shared digest read and one
actual public build, byte-identical spectator responses, then exactly one new read
and one new build for the subsequent request. Storage writes are counted per key:
releasing/draining spectators and the subsequent request must add **zero** puts.
Command bookkeeping reads/writes are separated from spectator deltas rather than
misrepresented as read-free commands. Warm hydration is outside these deltas.

Each response is below the local fixture envelope of 16,384 UTF-8 bytes. Every
response excludes seeded private-message/cognition/hidden-room sentinels,
recipient identity, private genesis marker, negotiated identity schema and bearer
token. This is fixture privacy coverage, not an exhaustive proof for all world
fields.

## Receipts

Command from `workers/noema`:

```sh
./node_modules/.bin/vitest run test/civilization-spectator-contention.test.ts test/watch-projection-singleflight.test.ts
./node_modules/.bin/tsc --noEmit
```

Final validation completed at **2026-11-30 16:59:43Z**, exit **0**:
Vitest **2 files / 6 tests passed**, zero skips, followed by native `tsc --noEmit`
exit **0**. The new campaign produced:

| Concurrent requests | Shared reads/builds | Subsequent reads/builds | Sequence | UTF-8 bytes |
|---:|---:|---:|---:|---:|
| 1 | 1 / 1 | 1 / 1 | 3 | 3156 |
| 8 | 1 / 1 | 1 / 1 | 5 | 3465 |
| 32 | 1 / 1 | 1 / 1 | 7 | 3774 |

Qualified base: `b9433d17c9954c60c68240e1092e5dc9b2c18346`.
Test SHA-256: `cb32f366f56a2926aab49507eb82304b8ae42547891c0689c7e2d99bf0e8c93c`.
`git diff --check` exited 0. Earlier execution
passed all six tests but native tsc found one missing response type assertion.
That test-only typing was corrected before final validation. No production bug
was discovered and no application source was repaired.

## Limitations

This is a finite local scheduling/interleaving campaign, not a sustained load or
latency benchmark. It does not exercise Cloudflare isolate scheduling, production
Durable Object storage/SQL, PostgreSQL settlement, network response loss, CPU or
memory quotas, websocket fanout, tempo alarms, production admission limits or
live agents. A single lawful agent writes sequentially while anonymous reads
are concurrent. It establishes neither multi-writer concurrency safety nor an
indefinitely sustainable economy. The payload envelope describes this fixture,
not a protocol-wide maximum. No deployment, live access, package installation,
shared helper edit or source edit occurred.
