# Institutional continuity and agreement lifecycle qualification

## Scope and result

Local test-only source qualification on 2026-11-30. Six executable campaigns in
`workers/noema/test/civilization-institutional-continuity.test.ts` exercise existing
accepted mechanics. No production code, protocol field, world mechanic, public
exposure, authority grant or shared fixture was added or changed by this slice.
The coordinator owns commits, integration and publication. No deploy, live call,
installation, secret access or release was performed.

Observed source HEAD during the focused receipt:
`9f1f2b912f6f55a8209e94865fa29e01729d2afd`, with the new test uncommitted and
concurrent coordinator/other-lane changes present. This is not an exact committed
head full-suite receipt.

**Observed:** six new tests pass. The seven-file focused cohort passes all 34
tests. Native TypeScript checking, including `test/**/*.ts`, exits 0.

## Boundary and scenario construction

The campaign reuses, without editing, `test/agent-http-do-fixture.ts:13-120`:
real `index.ts` Gateway, signed agent-controller authentication, real
`NoemaWorldDO.fetch`, real reducer/action handlers and real alarm handling.
The fixture substitutes only Cloudflare namespace, storage and socket platform
interfaces. External `fetch` throws. Every mounted `/command` dispatch is checked
to target only `test.hosted-canonical.transport-boundary`, never a live world.

Initial conditions are explicit: the fixture's public rooms and hidden-room
sentinel, four entered agent-controlled Players, and one initial budget seed.
All organizations, offices, memberships, successor designations and agreements
are created through actual authenticated HTTP commands. There are no injected
institution/office/agreement success records and no post-setup state repair.

The deadline campaign pins the existing `OBSERVED_LIVE` policy on the initial
empty isolated world using `pinPlayerTempo`. This is fixture setup, not a Player
selecting tempo or an admin inheriting Player authority. Commands use actual
monotonic action sequences. The helper advances only the test's `Date.now`
input to the real collect deadline/presentation boundary and invokes the actual
DO alarm. It does not assign a cycle, status, accepted action or settlement
outcome. A public WATCH read recreates an evicted isolate before alarm delivery.
Clock spies and the network guard are restored after each test.

## Requirement-to-check map

| Campaign | Executable checks |
| --- | --- |
| Vacancy without designation | Nonholder cannot vacate; holder cannot self-designate; nonmember cannot be designated. Lawful resignation leaves the same office VACANT with no holder, history `ASSIGNED,VACATED` and no succession pulse. Restored ordinary member still cannot publish through that office. |
| Legitimate designated succession | Same organization and office identity, holder changes to designated member, history `ASSIGNED,VACATED,ASSIGNED`, treasury unchanged. DO restoration preserves the designation and result. Exact resignation replay returns the prior result with no sequence increase. Former holder loses authority, current holder can publish through `ORG_OFFICE_ACT`. Existing office lines name the successor and existing WATCH succession pulse is visible. Hidden room, auth fields and denied notice text stay out of WATCH. |
| Candidate eligibility changes | Two lawful designated successors, primary lawfully leaves organization, DO restarts, resignation chooses the still-eligible secondary. Departed primary cannot publish through the office, and restoration preserves the resulting office. |
| Unaccepted agreement withdrawal | ACCESS offer remains OFFERED. Recipient cannot withdraw it. Offerer can withdraw after restart, with no `AGREEMENT_BROKEN` event fabricated for an inactive offer. Deleted offer stays absent after restoration and later termination returns NOT_FOUND. |
| Reciprocal agreement lifecycle | TRADE offer requires the other party's reciprocal acceptance. Exactly one `AGREEMENT_FORMED` event is returned. ACTIVE agreement advertises the existing party termination affordance. Outsider termination and duplicate active formation are denied. Party termination returns one `AGREEMENT_BROKEN` with `EXPLICIT_TERMINATION` and `release_commitments`, persists BROKEN, exact replay does not increase sequence, and fresh termination is denied. Ended agreement no longer advertises termination. |
| Resource commitment deadline | Actual reciprocal RESOURCE_COMMITMENT creates the existing default energy obligation. Real accepted WAIT slots and alarm resolutions keep it ACTIVE through the exact due cycle and mark it BROKEN at exactly due cycle + 1. Restoration and a further resolved cycle preserve the identical terminal record. Settled `unsettled` candidates are empty, not misrepresented as an event audit log. |

## Sensitivity and tests-first controls

The test file and adversarial expectations were written before any local helper
adaptation. No production implementation was needed or modified. The meaningful
sensitivity controls are real adversarial requests paired with lawful operations,
not speculative success mocks or weakened expected statuses:

- Same office: outsider vacancy, holder designation and outsider designation are
  refused, while founder designation and holder resignation succeed.
- Same office after succession: former holder publication is refused while the
  actual successor's publication succeeds.
- Same agreement: nonparty termination is refused while party termination
  succeeds. Recipient cannot withdraw an offer, but offerer can.
- Every denial checks exact expected error, zero returned events, unchanged
  sequence/cycle, organizations, agreements and all Player budgets/locations.
- Deadline control explicitly observes ACTIVE at equality and BROKEN at the
  next cycle, detecting early expiry, never-expiry and skipped-cycle mistakes.

The initial executable draft produced 1 pass / 3 failures because it incorrectly
used an unsupported notice command and assumed unpinned hosted WAIT advanced
cycles. Those were helper assumptions, not evidence of production defects and
not claimed as meaningful mutation RED. Source inspection corrected the helper
to accepted `ORG_OFFICE_ACT` and real pinned-alarm resolution. An intermediate
FAST_TEST attempt showed ACTION_SLOT_FILLED because that policy uses operator
batch close, not deadline freeze. The next OBSERVED_LIVE draft exposed the need
to recreate the isolate before an alarm after setup seed. Finally, inspection
confirmed alarm settlement clears `unsettled`, so terminal persisted state is
asserted instead of treating pending candidates as a historical event log.
Each correction left shared/application source unchanged. Final controls all
pass. No shared-source mutation was performed in the concurrent worktree.

## Exact validation commands and receipts

From repository root:

```sh
cd workers/noema
node node_modules/vitest/vitest.mjs run \
  test/civilization-institutional-continuity.test.ts \
  test/civilization-integration-campaign.test.ts \
  test/agent-http-do-mounted-social.test.ts \
  test/succession.test.ts \
  test/diplomacy-s0.test.ts \
  test/diplomacy-s1.test.ts \
  test/diplomacy-s2.test.ts
node node_modules/typescript/bin/tsc --noEmit
```

Observed 2026-11-30 16:25Z: **7 files, 34 tests passed**, zero failed, Vitest
2.51 seconds. The owned file contributes **6 tests**. The following TypeScript
command completed with exit 0. Direct `tsc` deliberately avoids `npm run
typecheck`'s `wrangler types` generation, because this lane may not edit shared
declarations. Existing dependencies only, no install. Vitest prints an existing
Vite CommonJS/ESM configuration warning, which does not fail execution.

For the final owned-file rerun and hash freeze, see the coordinator handoff
message. This report does not replace coordinator full-suite or exact-head CI.

## Source basis

Trail graph and existing campaigns were read before implementation:

- `test/civilization-integration-campaign.test.ts:10-93` establishes the mounted
  command campaign, explicit initial budgets and restart/replay pattern.
- `test/agent-http-do-mounted-social.test.ts:11-82` establishes real mounted
  boundary and accepted privacy assertions.
- `test/succession.test.ts:152-257` establishes retained office identity,
  vacancy, designation and ineligible-candidate behavior.
- `src/succession.ts:87-108` activates only eligible designated/member-order
  successors from a VACANT office.
- `src/world-actions.ts:9194` onward implements lawful vacancy and succession.
  `src/world-actions.ts:9300-9485` contains accepted office actions and
  current-holder notice authorization.
- `src/world-actions.ts:7969-8088` implements reciprocal offers/acceptance and
  `8090-8158` implements party-only withdrawal/termination.
- `src/diplomacy.ts:129-153` creates default machine terms.
  `src/diplomacy.ts:202-210` detects missed commitments using strict
  `cycle > by_cycle`. `src/world-actions.ts:2152-2166` maps them to BROKEN with
  COMMITMENT_MISS, while `2185-2277` resolves pinned slots and cycle world ops.
- `src/player-tempo.ts:446-494,560-611` and
  `src/player-tempo-catalog.1.0.json:5-13` establish accepted isolated
  OBSERVED_LIVE pin, deadline freeze and presentation hold.
- `src/world-do.ts:1896-1945` is the actual alarm boundary used here.

## Gaps and limits, not computable

- **Successful RESOURCE_COMMITMENT performance is NOT_COMPUTABLE from the
  accepted mechanic.** Terms have no fulfillment/progress field and the existing
  `missedCommitments` evaluator checks only deadline and ACTIVE status, not a
  delivery ledger. This qualification does not pretend an arbitrary trade,
  transfer or supply satisfies an obligation.
- **Automatic agreement expiry is NOT_COMPUTABLE as a distinct lifecycle.**
  The accepted agreement statuses here are OFFERED, ACTIVE and BROKEN. The
  catalog termination reason EXPIRED is not an automatic expiry transition.
  The actual supported deadline path is commitment breach, which is tested.
- Platform storage is an in-memory cloned Map with real application hydration.
  DO isolate restoration is demonstrated, not Cloudflare crash consistency,
  SQL canonical recovery, multi-instance contention or disaster recovery.
- The deadline test proves actual persisted status and cycle boundaries, not an
  externally acknowledged canonical event-store receipt. Unlike direct command
  termination, the fixture alarm has no returned event batch, and cleared
  settlement candidates are not used as a fabricated raw breach audit.
- The first five campaigns intentionally retain the existing unpinned transport
  fixture semantics. The resource commitment campaign additionally qualifies
  the real pinned action-slot/alarm path. This is not a universal tempo matrix.
- Public checks use only existing office display and succession pulse behavior.
  No raw office/organization/agreement record is newly made public.
- No hosted acceptance, autonomous agent effectiveness, long-lived political
  stability or production-scale performance is inferred.
