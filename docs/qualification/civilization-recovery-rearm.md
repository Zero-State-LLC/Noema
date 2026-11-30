# Lifecycle recovery rearm regression

## Scope and ownership

2026-11-30, implementation-test lane for Codex finding4743313102 / review6117634079. This lane owns only this document and `workers/noema/test/civilization-recovery-rearm.test.ts`. The coordinator owns all application source and shared fixtures. No existing assertion, application source, shared fixture, workflow state, live resource, commit or remote branch was changed by this lane.

Trail orientation located `runIncidentRecover` in `workers/noema/src/incident-recover.ts`, the recover lifecycle handler at `workers/noema/src/world-do.ts:978-1027`, and the scheduler at `workers/noema/src/world-do.ts:1825-1856`. Successful recovery saves ACTIVE metadata and calls the scheduler without the held-work rearm option used by close/resume. Ordinary overdue COLLECT adoption deliberately retains accepted MOVE identity and its original deadline. That is not a failed RESOLVE discard case.

## Actual-interface regression

The new unconditional six-case suite uses the existing platform harness and real Gateway authentication, lifecycle route, WorldDO handler, `runIncidentRecover`, player-tempo transitions, scheduler, storage saves, command replay and alarm handler. Only canonical `getWorldHead` and `commitAdoptedLiveHead` dependencies are substituted. The adoption substitute records a cloned canonical head and makes it readable on verification. Scheduler success is not mocked. External network access throws.

Coverage:

- Successful live adoption preserves overdue COLLECT tempo (including accepted identities and deadline), idempotency cache, player, cycle and sequence, and must schedule exactly `now + 1`.
- The admitted MOVE completes once after that wakeup, both ACTIVE and with a subsequent PAUSED lifecycle transition. Cached command replay and repeated alarm do not complete it twice.
- Failed adoption (`SETTLEMENT_UNCERTAIN`) and ambiguous adoption (write reports success but verification head remains absent, `HEAD_PRESENT_FALSE`) remain INCIDENT with no wakeup or completion.
- Existing failed RESOLVE recovery still discards failed accepted work, releases idempotency and client sequence, and opens a future COLLECT without moving the player or manufacturing completion.
- Recovery of an already-completed overdue PRESENT rearms presentation only, opens empty COLLECT, and never repeats MOVE or cycle economics.

## Assertion RED before coordinator repair

Source HEAD: `d408f75bdb30c9495b1f4630d8344e0917dd8ccb`.

Frozen SHA256 fingerprints:

| File | SHA256 |
| --- | --- |
| `workers/noema/src/world-do.ts` | `5e8457a606496697aa556f415256d574c8f58cc5a6618a57b2e016e4161ce684` |
| `workers/noema/src/incident-recover.ts` | `2ce1e60e8fb10f09e4848e672a73e1896c8571ca6c3611f34d4c6c741d074f4a` |
| `workers/noema/src/player-tempo.ts` | `19b6f9c1fa8a1b123cb4c35bc49381bd8f1107e51d2c06351f432e3aa31b8879` |
| `workers/noema/test/agent-http-do-fixture.ts` | `dcc3040b77383adc5b48e422a00c787a1da4ef219156a93ddac9fbf8ceaa731a` |

Command from `workers/noema`: `npx vitest run test/civilization-recovery-rearm.test.ts --maxWorkers=1`.

- Initial five-case run at 18:03:03Z: **3 assertion failures, 2 passing controls**, exit 1. Both COLLECT cases fail at line78 because wakeup is null rather than `now + 1`; PRESENT fails for the same reason at then-line113. Earlier success/adoption/preservation assertions pass.
- Initial test SHA256 `017baf71704565c32aec1c0cd89aac630a96633aef23acd80ad619733e75c5bd`; raw log `/Users/appliedalchemylabs/.jcode/scratch/recovery-rearm/red.log`, SHA256 `b49b4b8a40e62b4b9cbf635e6d82cc3f308ae1b0bc4ffdbc40346f0194505a70`.
- Added an independent failed RESOLVE semantics control without altering earlier assertions. Complete six-case run at18:03:32Z on the unchanged world-do fingerprint: **3 assertion failures, 3 passing controls**, exit1. Same COLLECT line78 and PRESENT now-line134 failures. Raw log `/Users/appliedalchemylabs/.jcode/scratch/recovery-rearm/red-complete.log`, SHA256 `a83a5f39927871f05ac11da1cae25f4851f237249e25c452cb7741a6796e1f65`.
- Exact RED details and fingerprints were sent to the coordinator before source repair.

## Post-repair verification

The coordinator cancelled its superseded frozen-source full retry before mutation, then changed only the successful recovery scheduler call to `{ rearmHeld: true }` plus an explanatory comment. Failed recovery returns are untouched. Repaired `world-do.ts` SHA256: `f42d47ff8f509ca21d5a49ce5fdeea68ad2e85c3a12298d0748eec4b6c7dae11`. All other source/shared-fixture hashes above remain unchanged.

The first repaired focused run produced70 PASS /1 failure because this new test attempted mutating MOVE replay while still PAUSED. The recovery wakeup and actual PAUSED completion assertions already passed. Gateway correctly rejects mutations while PAUSED. The test now explicitly checks PAUSED metadata after completion, resumes through authenticated lifecycle, then executes the unchanged replay assertions. No original rearm assertion was removed or inverted. This intermediate raw log is `green-focused.log`, SHA256 `ab5695c14dd5c7498450a00a7da6e0c65f09879e04c5d0f0572f9623c5577dbc`.

Final command from `workers/noema`:

```text
npx vitest run test/civilization-recovery-rearm.test.ts test/civilization-lifecycle-policy.test.ts test/civilization-lifecycle-replay.test.ts test/incident-recover.test.ts test/player-tempo.test.ts test/settle-head.test.ts test/world-head-hydrate.test.ts --maxWorkers=1
```

At18:05:16Z: **86 passed,7 files passed, zero skips, exit0**. The new recovery suite passes all6 cases. Raw log `/Users/appliedalchemylabs/.jcode/scratch/recovery-rearm/green-final.log`, SHA256 `b95e9793621d8389ac02c71bd2d6a829b2adee95d7122b1d88d68780be0ed483`. This lane did not start a heavy full suite.

`npx tsc --noEmit` passed exit0 on both initial repaired bytes and final test bytes (final repeat completed18:06:15Z). Raw logs `typecheck.log` and `typecheck-final.log` are empty, each SHA256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`. Final frozen test SHA256: `d687a9ec9f4e581ebe379742eded06c323db12ea1a78a95d2cefb54b3fa9cea5`. Source and shared-fixture fingerprints were rechecked before the final compiler repeat and match the GREEN fingerprints above. Owned test and document are frozen for coordinator integration.

## Bounded evidence

The harness is a partial Cloudflare platform substitute, not a deployed Durable Object. Canonical recovery dependencies are deterministic substitutes, not PostgreSQL durability, network partition, or production recovery qualification. These tests establish lifecycle/scheduler integration and identity semantics for the seeded local world only. Existing canonical recovery suites remain necessary. No deployment, migration, data load, live command or acceptance promotion is implied.
