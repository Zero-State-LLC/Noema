# Quiet-world and operator-incident qualification

Date: 2026-11-30. Local actual-handler campaigns, not hosted acceptance.

## Scope and isolation

Owned test: `workers/noema/test/civilization-quiet-incidents.test.ts`.
The shared `agent-http-do-fixture` supplies partial in-memory Cloudflare storage,
alarms, and DO namespace bindings. The application Gateway, authentication,
command routing, WorldDO, reducers, status projections, lifecycle handling and
alarm entrypoint are real. Tests forbid external network dispatch. The unavailable
backend case replaces only the HTTP platform boundary with a deterministic 503,
not a successful settlement or recovery result.

All Player commands use minted agent credentials through `/v1/command`.
Lifecycle changes use a separately minted operator session through
`/v1/admin/lifecycle`. A Player token is explicitly refused on that route.
Tempo is pinned through the existing internal `/admin-tempo` operator/test
interface. No operator is made a Player. No production/source/shared-helper
change, install, live access, machine transition, commit or push is performed by
this lane. There is no mid-campaign seeding, synthetic accepted action, budget
refill, manufactured successful transition or canonical commit response.

## Campaigns and assertions

1. **Quiet reads:** 32 negotiated authenticated OBSERVE requests interleaved with
   32 unauthenticated public WATCH polls, with a DO reconstruction halfway through.
   Each read has the authenticated retained world/Genesis/Player/Controller identity,
   no action events, unchanged cycle/sequence, budgets, location, unsettled events,
   messages and Player roster. WATCH excludes hidden-room, credential, Controller,
   material-lot, replay-cache and pending-command-envelope fields.
2. **Operator lifecycle and restart:** PAUSED and INCIDENT are entered legitimately,
   survive DO reconstruction, and remain visible through authenticated admin status.
   Each status admits eight OBSERVE/WATCH pairs, refuses Player MOVE without events,
   movement or budget charges, and exits by operator `resume` or `close`, respectively.
   Four more read pairs after each restart remain quiet. A subsequent actual MOVE
   succeeds. `close` is an existing healthy-incident lifecycle action, not a claim
   of canonical recovery.
3. **Unavailable canonical recovery:** after declaring INCIDENT, a reconstructed
   DO still returns its retained local observation. The configured canonical head
   service returns 503. Actual `recover` fails with SETTLEMENT_RESYNC, retains
   INCIDENT, cycle, sequence and budgets, and does not dispatch an adoption RPC.
   Local readability is not represented as canonical availability or a successful
   restore. This does not prove every Gateway public-read failure shape.
4. **Held identity and lawful resume:** two actual agents enter before pinning,
   so the first agent's real MOVE occupies a genuinely pending collect slot rather
   than immediately satisfying an all-participants-ready condition. The exact
   accepted Player, request ID, idempotency key and client sequence survive both
   PAUSED and INCIDENT, DO reconstruction, and eight read pairs in each status.
   After lawful lifecycle exits, the real deadline alarm settles one cycle and
   moves the Player. A warm exact-key replay does not charge or commit again.
5. **Archived overdue operator hold proposal, not accepted conformance:** separately test PAUSED and INCIDENT with a
   genuine pending MOVE, reconstruct the DO, advance only the clock beyond its
   existing collect deadline, and call the actual alarm. Assertions require the
   held cycle/sequence, accepted envelope, budgets and location to remain intact.

Read response caching is allowed: existing action receipts must remain identical,
and newly cached OBSERVE responses must contain no events and retain the same
sequence. A read cache entry is not called a new Player action. Initial test
construction errors around the overview wrapper, single-participant immediate
resolution, local-versus-canonical read independence and response caching were
corrected by inspecting the existing interfaces. These are not reported as
product regressions.

## Classification and canonical policy, owner decision Noema#1010

The default test file now registers only the four accepted read, denial, restart,
resume and idempotency campaigns above. The complete original six-case test file,
including all helpers and both failing overdue-hold expectations unchanged, is
preserved byte-for-byte at
`workers/noema/test/proposals/civilization-lifecycle-hold.ts.fixture`.
Its SHA-256 remains
`39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c`.
The `.ts.fixture` suffix deliberately does not register accepted conformance.
It is an unresolved policy proposal, not a skipped accepted requirement, source
repair, fixed defect, or claim that overdue hold is GREEN.

The canonical `Noema-Specs/docs/WORLD-OPERATIONS.md:102-122` says PAUSED is an
intentional maintenance suspension. Its complete semantics block, including the
exception omitted by the initial universal-hold assumption, is:

```text
world canonical state preserved
new mutating Player actions rejected
already-accepted in-flight reductions complete or fail by existing idempotency rules
read-only inspection MAY continue
WATCH MAY continue with a maintenance marker
Admin Live remains available
new controlling sessions MUST NOT open for PLAY mutation
```

The same section says queued-for-later execution of newly submitted mutating
Player actions during PAUSED is not first-world policy: reject, do not silently
queue. This does not decide that previously accepted work must universally stop.

`PLAYER-TEMPO.md:21-33,49-64` separates COLLECT admission, frozen set, RESOLVE and
atomic commit. A COLLECT slot is an accepted mutating action, and exact retries
retain the acceptance/result. The runtime stores that pending acceptance in
`world-actions.ts:2316-2326`, before actual reducer execution in
`runPinnedTempoResolve` at `world-actions.ts:2185-2277`. Whether a COLLECT-admitted
but not-yet-reducing slot is covered by the PAUSED in-flight exception remains an
owner decision, not a conclusion this fixture may invent.

The INCIDENT case is not automatically equivalent to PAUSED.
`WORLD-OPERATIONS.md:134-147` requires new mutating PLAY to be rejected or
restricted by declared incident policy, writer fencing before further canonical
mutation, and canonical mutation blocked during recovery until one authoritative
head is re-established. `PLAYER-TEMPO.md:90-92` keeps incident containment immediate.
The current `/admin-lifecycle` request accepts action, reason and world ID, with
no explicit declared-incident-policy field (`world-do.ts:972-976`). These probes
use a healthy incident declared locally, not an actual split-authority recovery
or canonical PostgreSQL writer. They do not establish which declared incident
policy must govern an accepted pre-freeze slot, nor prove a fencing violation.

**Noema#1010 is the owner policy-clarification boundary.** No production lifecycle
or tempo source is changed. Original RED expectations and receipts remain intact.
AGENTS' no-test-weakening rule was surfaced to the coordinator before classifying:
no expectation was inverted to fit observed behavior, and green accepted tests
must never be cited as green universal-hold evidence. To reproduce the proposal,
restore the fixture bytes to the original `test/civilization-quiet-incidents.test.ts`
path in a disposable worktree and run that file. The original relative imports
are intentionally unchanged, so the archived file is not directly executable
from the proposals subdirectory.

## Historical RED receipt and owner handoff

At 17:01:40Z the six-case owned file reported **4 passed, 2 failed**. Both overdue
operator hold probes failed at the unchanged assertion: expected cycle 0, actual
cycle 1, after the actual alarm ran under durable PAUSED or INCIDENT. The four
other campaigns passed. The source `NoemaWorldDO.alarm()` at that time advanced
and resolved tempo without checking operator lifecycle status. These observations
are real, but the universal-hold expectation was not established by the complete
canonical policy. This is an unresolved policy classification, not a confirmed
runtime regression or a request to duplicate canonical recovery patches.

The assertion RED was sent immediately to the root coordinator at 17:01:54Z,
before any source repair by this lane. Assertions are not skipped, inverted or
weakened to turn that result green. Root owns policy clarification Noema#1010,
including the admitted-slot/in-flight-reduction boundary. No source repair was
made. Accepted read conformance and the preserved proposal have separate verdicts.

## Classified accepted-conformance receipt

At 17:11:50Z the accepted four-case file and the same ten inherited files passed
**140 tests across 11 files, zero failures and zero skips**. Native
`./node_modules/.bin/tsc --noEmit` then exited 0. Only the four accepted campaign
registrations ran from this lane. The original two proposal failures were not
rerun, suppressed inside a test, or reclassified as passing.

```text
1af125e0ddbc83315b2f563f40815ddd61497792ec7f30cc4a36df92c4d9193a  workers/noema/test/civilization-quiet-incidents.test.ts
39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c  workers/noema/test/proposals/civilization-lifecycle-hold.ts.fixture
9edb51a70d4565acc7c295c6a0f9fc23f2c45d857fe9883514a8abca34f709ce  workers/noema/src/world-do.ts
```

The runtime source pin is identical to the historical proposal RED source.
Before removing the proposal registrations from the default test file, `cmp`
proved the archived artifact identical to the complete original, including every
failing assertion and the original relative imports. Accepted four-case bodies
and helpers are unchanged apart from a classification comment and removing the
archived two-case registration. No universal-hold source behavior was repaired.

## Inherited checks

At 17:02:17Z the following unchanged inherited files passed **136 tests across
10 files**, zero skips, with Vitest 5.0.5. Native `./node_modules/.bin/tsc --noEmit`
then exited 0 without generating declarations.

```text
ops.test.ts                              43
incident-recover.test.ts                  7
storage-resume-identity.test.ts           3
settle-head.test.ts                      15
world-head-hydrate.test.ts               20
settlement-chain.test.ts                  4
settle-transient-store-983.test.ts         8
storage-post-ack-failure.test.ts           2
player-tempo.test.ts                     28
admin-frozen-world-allowlist.test.ts       6
```

The storage-post-ACK tests intentionally emitted their known TOOBIG/storage
unavailable diagnostics while passing. Vite's existing CommonJS config warning
is unrelated. These inherited tests do not cover the newly exposed overdue
operator hold assertion.

Commands, from `workers/noema`:

```sh
./node_modules/.bin/vitest run test/civilization-quiet-incidents.test.ts
./node_modules/.bin/vitest run test/ops.test.ts test/incident-recover.test.ts test/storage-resume-identity.test.ts test/settle-head.test.ts test/world-head-hydrate.test.ts test/settlement-chain.test.ts test/settle-transient-store-983.test.ts test/storage-post-ack-failure.test.ts test/player-tempo.test.ts test/admin-frozen-world-allowlist.test.ts
./node_modules/.bin/tsc --noEmit
```

## Exact pre-repair pins

The strengthened six-case rerun at 17:02:35Z again reported 4 passed / 2 failed,
with the same overdue hold RED. Worktree HEAD was
`a75c1c67f75f2ff9390c621c1a52c594ada0fe7f` (coordinator-managed shared history).
SHA-256 pins captured immediately before that run:

```text
39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c  workers/noema/test/civilization-quiet-incidents.test.ts
9edb51a70d4565acc7c295c6a0f9fc23f2c45d857fe9883514a8abca34f709ce  workers/noema/src/world-do.ts
19b6f9c1fa8a1b123cb4c35bc49381bd8f1107e51d2c06351f432e3aa31b8879  workers/noema/src/player-tempo.ts
d13556255722b29c4d076c38630f95e24b4efc222f559531884253748d9cb1ec  workers/noema/src/index.ts
```

The original six-case proposal file is frozen at this pin for owner policy
clarification, not source repair. Accepted four-case conformance has a separate
file/hash. The document's final hash is delivered separately so it does not include
a self-referential digest.

## Explicit unsupported claims

- **Cold canonical exact-receipt recovery: NOT_COMPUTABLE in this campaign.** A
  restarted in-memory DO storage fixture is not a cold canonical receipt store.
  The observed replay above is deliberately warm after local settlement. The
  previously learned cold-cache limitation remains a known characterization.
- Recovery PRs 989/999/1000/1004 remain externally owned and active per assignment.
  No patch is copied, source edited, external PR status asserted from a live query,
  or missing mainline receipt feature claimed here.
- No production PostgreSQL transaction, Cloudflare alarm delivery, eviction race,
  multiregion concurrency, client release or live fleet behavior is qualified.
- No uptime, sustained civilization economics, autonomous effectiveness, topology
  expansion, indefinite quiet-time stability or hosted acceptance is inferred from
  bounded local polls. Clock movement in the overdue probes is not fabricated
  Player behavior or a budget refill.
