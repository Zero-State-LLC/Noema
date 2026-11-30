# Civilization lifecycle policy qualification

Recorded 2026-11-30, owner acceptance at 17:27:18.861Z, existing owner issue Noema#1010. This is local qualification, not a production durability claim. Canonical Specs acceptance and integration belong to the coordinator.

## Accepted boundary and implementation

- PAUSED does not universally freeze alarms. Already-admitted COLLECT work completes deterministically at its deadline under existing idempotency and canonical settlement rules. New mutations remain denied.
- Existing `ops.ts` lifecycle transitions, `WorldMeta`, and command options provide no explicit qualified generic INCIDENT completion policy. No policy wire fields, configuration permissions, or new completion authority were invented. Generic INCIDENT therefore holds the exact pending tempo state and identities, including PRESENT, without clock advance/reset. Its alarm is deleted rather than spun.
- INCIDENT nonmutating reads bypass the admission clock through the existing `tempoResolve` option. This is required because the ordinary OBSERVE admission path can resolve an overdue batch before producing the read. Mutations are still denied by the existing operational gate before this option is reached.
- A successful authenticated close/resume schedules an overdue nonempty COLLECT or PRESENT for `now + 1`. Future clocks retain their existing deadlines. Empty COLLECT does not get a new overdue retry loop. Failed/unauthorized lifecycle calls cannot rearm. Existing explicit recover continues to use its existing recovery mechanism.
- Canonical commit, authority fencing, recovery and backoff functions are unchanged. The actual alarm test with an unavailable canonical read retains cycle, sequence, pending identities and budgets, performs no settlement RPC, and keeps future retry backoff. This is failure injection, not a mocked successful settlement.

## Tests first: observed RED

Before any application source edit:

```text
cd workers/noema
npx vitest run test/civilization-lifecycle-policy.test.ts
1 failed, 1 passed
PAUSED admitted completion: PASS
INCIDENT: AssertionError at line 61
  generic INCIDENT has no qualified completion policy
  expected cycle 0, received 1
```

The assertion RED was reported to the coordinator at 17:29:47Z. The first alarm-only implementation still exposed read-driven completion in the same assertion, leading to the nonmutating INCIDENT admission-clock bypass. No existing test or preserved proposal was modified and no expectation was inverted.

## Final observed validation

At 17:31:57Z, on the final application/test source:

```text
cd workers/noema
npx vitest run \
  test/civilization-lifecycle-policy.test.ts \
  test/civilization-quiet-incidents.test.ts \
  test/tempo-commit-contention-983.test.ts \
  test/settle-transient-store-983.test.ts \
  test/incident-recover.test.ts \
  test/player-tempo.test.ts \
  test/isolated-tempo-pin-777.test.ts
# 7 files passed, 103 tests passed, zero skipped, 2.32s
npx tsc --noEmit
# exit 0
```

The new four-case campaign invokes actual Gateway, WorldDO and alarm handlers using the existing local platform fixture. It verifies wrong-time PAUSED alarms, deadline completion, replay idempotency, INCIDENT quiet repeated alarms and reads, storage-backed fixture restart, identity/budget/location retention, denied Player close, wrong-state resume, authenticated close rearm, PRESENT hold/rearm, empty-cycle quiet behavior and unavailable canonical read/backoff. Fixture storage/alarm recording is partial Cloudflare emulation. It does not prove workerd hibernation, deployed alarm delivery, real database CAS, production crash durability, or end-to-end recovery after a remote successful commit.

Source SHA256:

- `workers/noema/src/world-do.ts`: `5a5b56f088355e8bd0c594c7792addd933d86dfdd26f67918727c53ae60d6090`
- `workers/noema/test/civilization-lifecycle-policy.test.ts`: `beabe52c7f5a95596f5aa1f6e97ef5de8995e2434725cd44e53b2ef0d2e2f07f`
- Unchanged archived proposal: `39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c`

Only the assigned application file, new test and this new qualification document were edited. No commit, push, workflow/machine transition, deployment or network-world action was performed. Full integration guards remain the coordinator's responsibility. Files are frozen after this qualification.
