# Lifecycle replay regression qualification

## Scope and boundaries

Assigned regression-only slice, 2026-11-30. Owned files are this document and `workers/noema/test/civilization-lifecycle-replay.test.ts`. The coordinator owns production repairs, shared fixture changes, workflow, commits and publication. No production, database, shared workflow-state transition, commit or push is performed by this slice.

The six unconditional Vitest cases use the real Gateway, authenticated controller/admin handling, real Durable Object application handlers and real `alarm()` via the existing local `agent-http-do-fixture.ts`. Cloudflare storage and token secrets are local platform fixtures. External fetch throws. These are bounded local conformance results, not hosted acceptance, canonical-store recovery qualification, sustained-load evidence or production deployment evidence.

## Assertions

- INCIDENT LOOK and OBSERVE, each on pinned and unpinned worlds: an identical request/idempotency identity returns the same full JSON response, spends no further attention and preserves sequence, cycle and pending tempo.
- An admitted MOVE remains held during INCIDENT. Authenticated close schedules an immediate wakeup. A cached OBSERVE before that wakeup must not delete or postpone it.
- The same alarm preservation is checked after close, pause and authenticated resume.
- Actual `runAlarm()` then completes the admitted MOVE once. Repeated MOVE replay returns identical completed output, and a repeated alarm does not advance sequence/cycle again.
- Once PRESENT exits to COLLECT, a new request/idempotency identity reusing the consumed client action sequence returns CONFLICT without changing budgets, pending tempo or sequence. This is the existing sequence conflict contract, not a newly invented payload-binding rule for read idempotency keys.

## Captured RED before source repair

At 2026-11-30 17:47Z, source HEAD was `b76f37f44dd120368598f8586c6c1b715eb5bcb7`. Command, from repository root:

```sh
cd workers/noema && npx vitest run test/civilization-lifecycle-replay.test.ts --reporter=verbose
```

Result: **4 failed, 2 passed, zero skipped**, exit 1. Both pinned/unpinned LOOK retries spent attention from 7 to 6 and regenerated response event IDs. Both exit-alarm assertions failed with `cached OBSERVE must not delete the lifecycle exit alarm: expected null to be <now+1>`. The two OBSERVE replay cases passed. The coordinator was immediately notified before final conflict assertions were appended.

Baseline production SHA256:

- `workers/noema/src/world-do.ts`: `5a5b56f088355e8bd0c594c7792addd933d86dfdd26f67918727c53ae60d6090`
- `workers/noema/src/world-actions.ts`: `ed20aa2b6881a70c30e83eec41760ef3378be33335160e86ba36ba6f9258f76a`

Local raw RED log: `$JCODE_SCRATCH_DIR/lifecycle-replay-red.log`, SHA256 `953ef3498520ba324385705646cb208be3cfa8832d2f95f29fbb2b6c55aa221e`. Final test bytes after adding consumed-sequence conflict assertions: SHA256 `4c079fad2b586490a70a9cfb53d477e0c6fb50130106ea5f6743c88934a23196`.

## GREEN and final fingerprints

At 2026-11-30 17:49Z, coordinator-owned source repairs plus the shared platform-fixture correction passed:

```sh
cd workers/noema && npx vitest run test/civilization-lifecycle-replay.test.ts test/civilization-lifecycle-policy.test.ts --reporter=verbose
cd workers/noema && npx tsc --noEmit
git diff --check
```

Result: **2 files, 10 passed, zero failed, zero skipped**, exit 0. This includes all six new cases and all four unchanged policy cases. Final TypeScript and whitespace checks both exited 0. Test assertions were not changed after the captured RED, except appending the consumed-sequence CONFLICT assertions described above. No skips, quarantine or conditional bypasses were introduced.

The coordinator corrected the shared platform fake's `getAlarm()` from unconditional null to the latest recorded alarm for the same DO name. This models existing set/delete alarm behavior rather than changing expected application outcomes. The real-source repair preserves ordinary idempotency lookup for external INCIDENT reads independently from held tempo admission, and retains an existing overdue wakeup on cached replay. This slice did not edit those source or shared-fixture files.

HEAD remained `b76f37f44dd120368598f8586c6c1b715eb5bcb7` with coordinator-owned working-tree changes. Exact passing byte SHA256 fingerprints:

- `workers/noema/src/world-do.ts`: `5e8457a606496697aa556f415256d574c8f58cc5a6618a57b2e016e4161ce684`
- `workers/noema/src/world-actions.ts`: `200b88a5a91a01953d7d1207e487fdf4c05b8275cc4cb55c00a15a606e2f95a9`
- `workers/noema/test/agent-http-do-fixture.ts`: `dcc3040b77383adc5b48e422a00c787a1da4ef219156a93ddac9fbf8ceaa731a`
- `workers/noema/test/civilization-lifecycle-replay.test.ts`: `4c079fad2b586490a70a9cfb53d477e0c6fb50130106ea5f6743c88934a23196`
- `$JCODE_SCRATCH_DIR/lifecycle-replay-green.log`: `ecc5a368125ea82df41aded06ada6430027d4b20619aa0cbffd9516d468db17f`

Owned test/document frozen after this record. Commit, broader suite, CI, independent review and publication remain coordinator-owned. No claim is made that this local result proves production alarm delivery or external canonical settlement.
