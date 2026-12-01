# WATCH in-flight read coalescing qualification

Date: 2026-11-30. Source-only candidate. No production traffic, credentials, release, deployment, commits, push or shared-machine transitions.

## Exact change and API

Only `workers/noema/src/world-do.ts` changes product code:

- New private `watchSnapshotInFlight: Promise<ReturnType<typeof buildWatchLive>> | null`.
- Private `watchSnapshot()` returns an existing unfinished promise or starts `buildWatchSnapshot()` and clears the in-flight field in `finally` on success or failure. The identity comparison in cleanup prevents an old completion from clearing a different future flight.
- Private `buildWatchSnapshot()` contains the original `watchSnapshot` body unchanged, including existing load, digest read, public projection and presentation-only held-headline handling.

No public API or schema changes. No completed-snapshot cache, TTL, sequence-only cache key, invalidation mechanism, new store, authorization path, projection exposure or settlement behavior. The frozen authenticated observation publication seam remains unchanged.

Requests overlapping the same unfinished build share its public result. Requests arriving after completion build again, including when the sequence has not advanced. The change does not establish linearizable snapshot/head semantics. An already-running read may overlap a command; no new command lock or writer dependency is added.

## Actual assertion RED before implementation

At 07:38:58 PST, the new `test/watch-projection-singleflight.test.ts` executed eight anonymous `/watch` calls on an actual `NoemaWorldDO` instance. Counting/deferred platform storage held `digest_events` reads while all request continuations drained. Existing world hydration was warmed first. The assertion failed with **expected 1, received 8** digest reads. This was an application assertion failure, not an import failure or timeout.

After adding the in-flight wrapper, the same test passed with **8 requests, 1 digest read, 1 real `buildWatchLive` invocation**. A spy observes the real projection function rather than mocking its result. Each caller still receives its own HTTP response and JSON serialization.

The first concurrent-command test version delayed every digest read, including the command's pre-existing digest bookkeeping, and timed out. The platform fixture was corrected to hold only the already-started WATCH read while permitting independent later storage reads. No application behavior or legacy test was changed to resolve that fixture error.

## Local bounded measurements

The eight-request wave returns **1,403 UTF-8 bytes per response**, or **11,224 response bytes across eight callers**, with identical response text and no additional storage writes in the warmed fixture. Payload size is not reduced by coalescing. No protocol payload cap is claimed.

Observed local elapsed wave samples were **43.433 ms** on the initial GREEN, **2.826 ms** in a subsequent isolated run, and **1.020 ms** in the final focused cohort. These are small fake-platform measurements including scheduling and deliberate storage gating, not controlled latency benchmarks. They do not establish a speedup, production throughput, Cloudflare billing reduction, load capacity or a percentile SLO. No production load-impact claim is made.

Coalescing reduces duplicate digest reads and public projection builds only while they overlap in one object. It does not remove HTTP parsing, response serialization, per-request checks, existing world loading/hydration, command digest bookkeeping, settlement reads/writes or SQL cost. It does not imply zero settlement cost or a generally zero-write WATCH runtime path. Existing `load()` may perform normalization/presence maintenance.

## Five actual-DO cases

`workers/noema/test/watch-projection-singleflight.test.ts` owns only new tests and test-local platform plumbing. It reuses the existing mounted HTTP fixture for authentication and actual commands while anonymous WATCH invokes the real DO handler. There are no mocked successful reducers or projection responses.

1. Eight simultaneous anonymous requests: one blocked digest read, one public build, identical output, no warmed-fixture writes.
2. Completed result is not reused: a controlled eventless room-name update at the same sequence appears on the next read, and two sequential reads perform two digest reads/builds. The direct test-only state edit is a freshness probe, not a newly supported writer or product operation.
3. Five requests share one failing digest read, all reject, and a later request retries successfully with one fresh read/build. No rejected promise is retained as a cache.
4. Six concurrent public projections exclude private-message, hidden-room, private-cognition, genesis, observation-identity and private recipient sentinels. No new writes in the warmed fixture.
5. A real JWT-authenticated HTTP `MOVE` completes while an anonymous WATCH digest read remains deferred. The next WATCH independently rebuilds against the retained head. Another separately completed `MOVE` is also followed by a fresh build with the advanced sequence. Retained Player state is not overwritten by WATCH. The authenticated identity extension remains present only on the command response.

These tests use JavaScript handlers with fake platform storage/namespace transport. They are not workerd concurrency, live socket, eviction, production authorization, database settlement or sustained-load qualification.

## Reproduction and receipts

```sh
cd workers/noema
./node_modules/.bin/vitest run \
  test/watch-projection-singleflight.test.ts \
  test/observation-identity-runtime.test.ts \
  test/observation-identity-validation.test.ts \
  test/agent-http-do-projection.test.ts test/agent-http-do-boundary.test.ts \
  test/watch-live.test.ts test/watch-push.test.ts \
  test/agent-http-do-world-binding.test.ts
./node_modules/.bin/tsc --noEmit
```

Focused receipt at 07:40:57 PST: **8 files, 204 tests passed**, including all 5 new singleflight cases and all 46 frozen identity cases. Full native `tsc --noEmit` completed at 07:41:37 PST with **exit 0**, covering the combined current worktree. Dependency reuse is the existing untracked local `node_modules` symlink, with no package or lockfile edits.
