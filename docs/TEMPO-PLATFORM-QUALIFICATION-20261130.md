# Tempo platform qualification, slices 21-25

Date: 2026-11-30 UTC. Local branch `test/tempo-platform-20261130`, parent `c37943e`.
Initial implementation: `28f6319`. The followthrough below merges root recovery
`a576a1c` and repairs default-target candidate preservation under explicit coordinator
authorization. No push, PR, provider call, deployment, production route, database
container, or external request was performed.

## Evidence levels

| Slice | Result | Exact evidence boundary |
|---|---|---|
| 21 | Repository evidence reconciled | Read AGENTS, trail, `docs/G5-PROBE-REVIEW-FIX.md`, `docs/777-hosted-g5-evidence-template.md`, actual alarm and protocol implementations. The old two tests check catalog behavior and JSON only. Their assertions are unchanged, their misleading proof labels are corrected. Live issue #777 was not refreshed because this lane forbids external network. Coordinator owns that readback. |
| 22 | **PASS, local real workerd delivery** | Public HTTP authenticates Agents, private bundle seeds/pins OBSERVED_LIVE, public `/v1/command` accepts one MOVE with another participant idle. No request/poll/direct alarm call occurs during 20,835 ms idle. Actual workerd storage-alarm dispatch invokes fixture wrapper `alarm()`, which awaits `NoemaWorldDO.alarm()` and writes a bounded receipt. Snapshot and receipt show cycle 0 to 1, sequence 2 to 3, exactly one MOVE, unchanged idle actor location, no WAIT, contiguous events, HEALTHY metadata, empty unsettled list and preserved accepted actor identity. Synthetic REST acknowledges the settlement. |
| 23 | **PASS, local real WebSocket handlers** | Actual upgrade, unauthenticated ACT/forged AUTH refusal, default-world seal-negative, successful Agent AUTH and new-socket HELLO resume. On isolated target, resumed Agent reaches the existing signed-admin gate, proving identity restoration without incorrectly restoring admin authority. Explicit AUTH restores dual authorization. Later AUTH selects the other actual principal. Public Controller rotation retires old HTTP credentials, retained resumed socket ACT and new-socket stale resume; fresh rotated AUTH succeeds. Human inhabit credential issuance is refused. This is not a hibernation test. |
| 24 | **PASS, local default and admitted isolated targets** | Both HTTP-first/WS-duplicate and WS-first/HTTP-duplicate delivery traverse real application handlers. Neither receipt escapes while the single synthetic REST acknowledgement is held. Both return identical acknowledged bodies, one cycle commits with exactly two distinct-actor MOVE events, retry does not recommit, another principal cannot borrow the receipt, accepted identity set is unchanged. Strict entire canonical semantic snapshot and revision equality against the acknowledged head pass in both orders for both targets after the TDD repair below. |
| 25 | **BLOCKED, separate hosted-target authorization required** | No hosted G5 proof attempted. No hosted target or credentials authorized. Alarm after eviction and hibernation remain not_run/not_observed. Concrete bounded handoff below. |

The receipt in `docs/evidence/tempo-platform-local-20261130.json` records the final
three-scenario run: **22,617 ms**, all owned Miniflare instances disposed. Every
scenario explicitly labels synthetic REST and `hosted_G5: not_run`. This does not
validate SQL arbitration, production persistence/recovery, network reliability,
Cloudflare eviction, retained-socket wake-up, or hosted G5 acceptance.

## Reproduce locally

With the installed Worker dependencies, from the repository root:

```sh
node workers/noema/scripts/tempo-platform-local.mjs
# opt-in notice only, no runtime
node workers/noema/scripts/tempo-platform-local.mjs --run-local
# or: cd workers/noema && npm run acceptance:tempo:local
node workers/noema/scripts/tempo-platform-local.mjs --run-local --overlap-only
```

No URL, credentials or clock overrides are accepted. The runner creates only
loopback Miniflare/workerd instances, uses inert throwaway local signing/admin
values, disables telemetry, and routes all Worker outbound fetches to a synthetic
REST adapter that asserts the exact `.invalid` origin and two allowed paths.
No Docker/PostgreSQL resource is created. Normal requests and socket replies have
seven-second bounds, ordinary cleanup is in `finally`, and the 55-second watchdog
attempts runtime disposal before a three-second emergency exit bound.

The fixture is an independent esbuild entrypoint, never a production route.
`TempoPlatformFixtureDO` delegates real DO fetch and alarm handling. Seed, probe,
and alarm receipts exist only in this bundle. Maintained tests bundle the actual
production entrypoint and assert that these fixture markers are absent, while
present in the private fixture bundle. No manual `alarm()` invocation, fake timer,
storage API alarm trigger or eviction operation is used by the runner.

**Existing identity and pacing policy is preserved.** LOOK fills a tempo slot in
this source, so passive OBSERVE is used for the resume read. Isolated AUTH does
not invent a seal requirement. The seal-negative explicitly selects the local
default-world auth context. Resume tokens carry Agent identity and seal, not
isolated admin authority. AUTH after resume is explicit where dual auth is needed.

## Retained default-target RED and authorized TDD repair

```sh
node workers/noema/scripts/tempo-platform-local.mjs --run-local --overlap-only --default-target
```

At `c37943e`/`28f6319`, this fails with:

```text
AssertionError: snapshot cycle 0 must converge with acknowledged head cycle 1
0 !== 1
```

This is a real application-boundary failure under a synthetic REST acknowledgement,
not a PostgreSQL result. The HTTP and WebSocket bodies agree and the synthetic
head advances, but local storage retains cycle 0. Source attribution:
`workers/noema/src/world-do.ts:1322-1325` resets `this.world` and `this.meta` for
`!admitted.ok`, which includes the default target. A duplicate entering `fetch`
during the held settlement reloads the pre-commit snapshot before joining the
pending keyed outcome in `applyCommand`. The original operation retains its
candidate reference, but later `save()` writes the replaced `this.world`.

After coordinator authorization, this lane merged root recovery commit `a576a1c`
and reproduced that same strict actual default-target RED. Two new maintained
public authenticated HTTP regressions reproduced local cycle 0 versus acknowledged
head cycle 1 for both ordinary default identity and a stored legacy successor.
Neither original nor duplicate response may complete before the held commit.

The minimal repair (`3d5b67b`) retains the default binding's live candidate for repeated
commands. It records the previous explicit requested binding so an actual
successor-health-bind to default transition still reloads, as required by the
unchanged `enter-command-do.test.ts` regression. Explicit isolated targets retain
their pre-load stored-identity and post-load identity checks. No identity or tempo
policy changes were introduced. The new tests assert persistent cycle, sequence,
actor locations, one commit, identical retry and correct read after restart.

The actual local runner now compares the entire canonical semantic snapshot and
revision, not only cycle or matching transport responses. Both HTTP/WS orders pass
for default and admitted isolated targets. Final default receipts are retained in
`docs/evidence/tempo-default-binding-local-20261130.json`. Synthetic REST remains
explicitly labeled. This fixes the retained local defect, not SQL arbitration,
hosted G5, eviction or hibernation, and grants no publication/deployment permission.

## Checks and limitations

- Followthrough actual local acceptance: default-target HTTP/WS both orders pass
  in **1,360 ms** with exact retained receipt, isolated-target both orders pass,
  and the full alarm plus two overlap scenarios pass in **22,431 ms**. Each run
  reports owned runtime disposal. Hibernation remains not_observed.
- Followthrough full Worker `npm test`: **344 files passed, 2 skipped; 3,089 tests
  passed, 23 skipped** after merging root recovery and adding the two persistent
  HTTP regressions. Project committed/generated declaration checks and the private
  fixture compiler check passed. Existing runner admission negatives are unchanged.
  Followthrough Python: **612 passed, 46 skipped, 2 warnings** with the same explicit
  unavailable-Specs/optional-PostgreSQL limits below.
- Initial local real acceptance: 3 scenarios pass, 22,617 ms.
- Full Worker `npm test`: **338 files passed, 2 skipped; 3,066 tests passed, 23 skipped**.
  This includes unchanged hosted-G5 admission/negative controls plus two new
  opt-in/production-bundle isolation controls. The opt-in acceptance is separate
  from the ordinary unit suite.
- `npm run typecheck`: passed with generated runtime declarations. Private fixture
  separately checked with `tsc --noEmit --target ES2022 --module ES2022
  --moduleResolution Bundler --lib ES2022 --types node --strict --skipLibCheck
  --resolveJsonModule scripts/tempo-platform-fixture.ts worker-configuration.d.ts`.
  Generated declaration changes were then restored, not committed.
- Committed-declaration `tsc --noEmit`: **passed**, as did the unmodified
  `git archive c37943e` baseline. Both diagnostic logs are empty. The initial
  standalone fixture command omitted the repository's `--lib ES2022` setting,
  accidentally loaded DOM types, and produced three crypto BufferSource
  diagnostics in imported `cf-access.ts`/`jwt.ts`. Correcting only the fixture
  command to match repository compiler settings passes. No casts or source fixes
  were needed. An early attribution of those errors to project `tsc` was corrected
  after running project and fixture checks separately.
- Python: **612 passed, 46 skipped, 4 warnings** using the existing compaction
  virtualenv with this checkout's `PYTHONPATH=src`. Bare system Python lacks
  pytest. Skips include unavailable sibling pinned Specs artifacts and optional
  PostgreSQL, not successful checks of those paths.
- `scripts/check_agents_md.py`, `.agents/machine.py check`, `git diff --check`, and
  `node --check` passed. No test/fixture was edited to force a failing check green.
- Owned runtimes are disposed and sockets closed in both success and assertion
  failure paths. Temporary dependency symlinks and generated declarations are
  removed/restored. No provider or database container cleanup was required.

## Slice 25 bounded hosted handoff, not permission to execute

Keep #777 open and hosted acceptance **BLOCKED**. Before any provider call or
mutation, the operator must separately authorize one isolated campaign naming:

1. Explicit isolated Worker origin and disposable `test.hosted-canonical.<suffix>`
   world distinct from its default world. Never production doors or `world-01`.
2. Exact deployed source/version, authorized one-time deployment path if necessary,
   current pin, starting sequence/cycle, deadline and expected cost ceiling.
3. Where scoped Agent, signed-admin and seal credentials are stored, without
   placing values in chat, code, receipts or logs. Admin is never a Player.
4. Allowed mutations, trace/alarm receipt source, whether controlled eviction is
   permitted, rollback target, cleanup owner and stop conditions. None is granted
   by this local fixture or the pre-existing raw observation runner.

Then prepare and review a hosted-specific plan before execution: cap campaign at
60 seconds, preserve all current runner admission negatives, perform a fresh
same-world WATCH read, require successful dual-authorized pin and action admission,
wait without client traffic, and correlate actual platform alarm delivery with
settlement/event and cycle invariants. WATCH growth alone is insufficient. Do not
upload private fixture seed/probe routes to production.

For hibernation, require actual retained socket, explicit allowed eviction,
changed instance evidence and a correct post-idle socket response before claiming
wake-up. Protocol sockets currently use ordinary `server.accept()`; observing
AUTH/resume on a newly opened socket is not hibernation. If the bounded authorized
campaign cannot establish those facts, report not_observed/not_run and stop.
The current `hosted-g5-probe.mjs` must continue refusing unsupported WS/hibernation
options until that complete protocol is separately implemented and reviewed.
