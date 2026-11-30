# Settlement and persistence qualification, slices 07-15

Date: 2026-11-30 UTC. Isolated baseline: `49a580b`.
Scope: server/protocol conformance tests and evidence only. No hosted access,
provider action, deploy, push, PR, storage-layout change or economic rollback.
The independent Chamber runtime is not the hosted Worker.

## Evidence classes and reproducible commands

Run from `workers/noema`, using the repository's normal Node dependencies:

```sh
npx vitest run test/settlement-next40-public-seams.test.ts test/settlement-recovery-http.test.ts test/settlement-recovery-ambiguous-head.test.ts test/agent-http-settlement-replay-988.test.ts test/agent-http-tempo-outcomes.test.ts test/storage-post-ack-failure.test.ts test/settlement-empty-tempo-batch.test.ts test/agent-http-do-resync.test.ts
node scripts/sql-settlement-replay.acceptance.mjs
node scripts/settlement-outcome-http.mjs --run-local
npm test
npm run typecheck
```

The SQL runner creates and removes its own Docker PostgreSQL 17 fixture. The
HTTP runner creates disposable PostgreSQL fixtures and actual local workerd
instances, then disposes both. No existing database or hosted endpoint is used.
Mounted Vitest tests use real Worker ingress, authentication, protocol frame and
DO command/alarm handlers but fake value-isolated storage, timers and RPC.
Their economics are bounded synthetic state, not a live gameplay export.
Workerd scenarios also use synthetic economic setup. Their SQL operations are
serialized while HTTP/RPC delivery overlaps. They are not evidence of simultaneous
SQL transactions, hosted availability, platform storage capacity or production
alarm delivery. A manually invoked mounted alarm is not a platform-fired alarm.

## Slice map and exact checks

| Slice | Checked evidence and result | Boundary |
| --- | --- | --- |
| 07 ACK then response loss | New `settlement-next40-public-seams.test.ts` captures a successful MOVE wire reply, discards it as the simulated client, then retries the same request/key. Warm retry returns identical response bytes, one RPC, revision 1 and no second energy charge. | Cold exact receipt replay exposes the unresolved durability gap below. Do not conflate downstream response loss with a lost canonical RPC ACK. |
| 08 ACK then local save failure/restart | Reuse `storage-post-ack-failure.test.ts`, both TOOBIG and unrelated storage-unavailable cases. It checks successful canonical advancement and energy/room effects, failed local world write, healthy revision metadata, HTTP 200/COMMAND_FAILED, stale cold LOOK and new mutation recovery to revision 2. | Existing behavior is characterization, not approval of the post-ACK response or fresh-read contract. No new recovery/publication policy is implemented. |
| 09 ambiguous timeout, readable/unavailable head | Expanded `settlement-recovery-ambiguous-head.test.ts` covers HTTP 520, HTTP 503 and SQL 57014 with one readable moved-head read, adoption of revision 9, exact canonical energy/position, SETTLEMENT_RETRY and no forged success cache. Reuse unavailable-head cases in `settlement-recovery-http.test.ts` for the same three codes. | Unavailable recovery head remains INCIDENT/BLOCKING. A timeout or gateway response never proves rollback. |
| 10 pending same-key HTTP/WS rejection | New cross-transport test starts public HTTP MOVE, authenticates WS, submits same-key ACT while RPC is held and head is unavailable. Duplicate cannot finish early, then both return the same rejected outcome with one RPC, unchanged complete normalized Player records/sequence and no success cache. Existing #988 HTTP same/cross-command accept/reject/timeout matrix and actual workerd pending scenarios remain reused. | Protocol frame handler + actual DO dispatch in Vitest, not a real WebSocket transport. Actual workerd pending scenarios use authenticated HTTP only. |
| 11 alarm/player contention economics | Strengthened actual DO alarm-handler regression preserves two publicly admitted MOVE slots plus an idle actor across STALE_HEAD recovery. Uses energy 37, a real material lot and an open reserved trade. Recovery keeps accepted slots and per-player sequence use. A no-failed-attempt reducer control compares all Players, trades, organizations, rooms, cycle and sequence after the retry, not just the winner's room. Canonical Player projection matches committed state; same-key replay leaves the entire canonical projection unchanged. Absolute budget checks additionally require all three Players' pre-retry budgets/lots and open reservations to match the adopted head, then energy 37 to 36 exactly once for the primary MOVE. | Control shares the reducer and is synthetic equivalence evidence, not an independent economic implementation. Local session rebinding is not an economic effect. |
| 12 principal/world retry isolation | New public HTTP test uses identical request/key for two authenticated Players in two admitted test worlds. Four distinct commits and per-world revision 2 establish that keys are not global. Receipt ownership and unchanged state on warm retries are checked. | Cold retries safely refuse unverified stored outcomes rather than replaying another principal/world's success. Durable exact replay remains gated. |
| 13 multi-event batch/revision | Strengthened alarm test submits two MOVE slots, requires a batch length greater than one, every event sequence contiguous from canonical head+1, final state sequence equal to last event, and one revision transition 7 to 8 for the whole batch. SQL51 independently covers exact two-event retries, order binding, binding changes and legacy fallback/index behavior. | Sequence advancement counts events. Revision advancement counts canonical settlements. They are not interchangeable. Empty-window economic hold stays covered by the existing empty-tempo test. |
| 14 compare witnesses | Fresh SQL51 and workerd10 results below separate repair-negative controls from fixed acceptance and mounted synthetic handlers. | No platform or production claim is inferred from a green fake RPC. |
| 15 exact-replay contract | Owner-ready choices below specify ACK authority, cold lookup, error/freshness handling and capacity ownership without selecting new policy. | No eviction, reply slimming, new expiry or split storage without an owner decision. |

## Fresh actual SQL and workerd results

`sql-settlement-replay.acceptance.mjs`: **51 checks passed**, actual disposable
PostgreSQL 17, executing the public RPC as `service_role`. The legacy replay query
uses the `(settlement_id, world_id, sequence)` index with unrelated ledger rows.
This verifies SQL binding/idempotence, not exact public command response recovery.

`settlement-outcome-http.mjs --run-local`: **10 scenarios completed**. Both
PostgreSQL fixtures and all ten local runtimes reported disposed.

| SQL variant / scenario | Client successes | Canonical revision | Safety and comparison |
| --- | ---: | ---: | --- |
| Original, sequential-ab | 1 | 1 | Safety passes, economic convergence before/after retry. |
| Original, overlap-ab | **2** | 1 | **Deliberate negative control reproduces double-success. Safety fails.** Economic convergence alone would have missed this. |
| Original, overlap-ba | **2** | 1 | **Deliberate negative control reproduces double-success. Safety fails.** |
| Repaired, sequential-ab | 1 | 1 | Safety and both economic convergence checks pass. |
| Repaired, overlap-ab | 1 | 1 | Safety and both economic convergence checks pass. Two delivered RPC candidates do not imply two committed actions. |
| Repaired, overlap-ba | 1 | 1 | Safety and both economic convergence checks pass. |
| Repaired, pending-accept-head-unavailable | original/replay true | 1 | No reply escaped before acknowledgment. One RPC. |
| Repaired, pending-reject-head-unavailable | original/replay false | 1 | No reply escaped before acknowledgment. Two RPCs include the competing canonical winner, not duplicate success. |
| Repaired, pending-look-accept-head-unavailable | original/replay true | 1 | Cross-command same-key duplicate held. One RPC. |
| Repaired, pending-look-reject-head-unavailable | original/replay false | 1 | Cross-command same-key duplicate held. Two RPCs include the competing winner. |

The runner succeeding does **not** mean its original-SQL negative control passed
safety. It asserts the historical defect is reproduced and repaired behavior is
safe. Likewise SQL exact candidate replay is not proof that a cold DO has a durable
acknowledged CommandResult receipt.

## Original failures and durability gate

The first new focused run had three failures:

1. Warm response-loss replay succeeded byte-for-byte, but exact replay after
   `h.restart()` returned `COMMAND_FAILED`: `The prior action is not acknowledged
   locally. Retry after canonical resync.`
2. Two-Player/two-world first execution succeeded independently, but the same cold
   exact-replay expectation failed for the same reason.
3. Pending HTTP/WS rollback comparison saw additional empty practice/discovery/
   social-memory migration fields because the original snapshot preceded a load.
   Persisting a normal public LOOK before taking the baseline corrected that
   fixture oracle. Strict complete Player equality remains checked after rejection.

Full-suite reproduction was run with the original cold exact expectations still
present: **3,208 passed, 2 failed, 23 skipped**. The two failures were precisely
those newly proposed cold exact-replay expectations. They were not an approved
external contract, and source inspection confirmed the existing intentional
unverified-history guard. The final new tests therefore separately qualify warm
exact replay and strictly characterize cold COMMAND_FAILED with unchanged state
and no additional canonical RPC. No xfail or skip was added, and no existing test
was loosened. This is not a fix or acceptance of cold exact replay. No
storage/runtime fix was silently introduced. `world-do.ts` declares
`committedActionOutcomes` as an isolate-local Map and intentionally rejects cached reducer successes without acknowledged
canonical evidence. Local `seen_idempotency` is not a durable acknowledgment
receipt. The observed cold refusal does not repeat MOVE economics, but it does
not deliver exact cold replay either. Root coordination was requested before any
world-do or storage-policy change.

During later warm-isolation assertions, the second newly entered Player also
needed the normal load-time field migration before whole-world equality could
be meaningful. Fresh public LOOKs now establish the normalized baseline in each
world and additionally prove exact replay returns the original observation even
after a newer observation exists. An intermediate full run reported 3,209 passed,
1 failed and 23 skipped for this fixture-only mismatch. No economic assertion was
removed to handle migration.

During stronger alarm-test construction, a supposed multi-event case initially
had only one slot. Its new batch-length assertion correctly rejected that fixture.
The final fixture uses two public MOVE admissions and a third idle participant.
A direct whole-Player comparison with canonical state also exposed intentionally
excluded controlling-session/last-seen metadata. The final checks retain complete
Player equality against the same-reducer local reference and compare the complete
canonical projection across canonical storage and replay. These are test oracle
corrections, not production behavior changes.

## Owner-ready exact-replay and publication decision

This is a **proposal for a decision**, not a newly accepted external protocol or
storage contract. Existing accepted identity/admission authority remains intact.

1. **Success authority:** a successful canonical acknowledgment may publish an
   action receipt. Optimistic reducer caches, timeout status and an unavailable
   head cannot establish acknowledgment. Preserve event identity, economics and
   the Player/world scope. Do not compensate a known committed action locally.
2. **Replay compatibility:** choose whether exact means the original entire
   CommandResult (including original observation, request ID, provenance and
   settled flag), or an explicitly specified alternative. Warm tests currently
   demonstrate byte-identical HTTP response replay for the same request/key.
   Rebuilding a fresh observation or stripping it is not automatically compatible.
3. **Durable evidence:** select where acknowledged receipts survive restart, how
   world + genesis + authenticated Player + key are bound, and how canonical
   acknowledgment is distinguished from persisted optimistic success. A reducer
   snapshot is insufficient under the current #988 guard. Decide how a successful
   SQL exact retry establishes a receipt without rebuilding a different candidate.
4. **Post-ACK/local-save failure:** choose a client-visible committed/degraded,
   retry/resync or other explicit result and a read freshness gate. Existing
   COMMAND_FAILED plus stale cold LOOK is documented, not endorsed. Canonical
   commitment must remain authoritative even if local publication fails.
5. **Crash ordering and recovery:** specify receipt publication relative to
   canonical ACK, local world/meta persistence, handler reply and restart. Cover
   crash/response loss at every seam and decide behavior when receipt durability
   cannot be established. Never convert uncertain history to a fabricated success.
6. **Capacity and lifetime:** select byte budget, existing count-window semantics,
   single-oversize-result behavior, expiry behavior, principal fairness and
   migration/deletion ownership. No new expiry, byte eviction, read-cache
   exemption, observation slimming or split storage is implied by this work.
7. **Atomicity if splitting is chosen:** require a design for atomic world/receipt
   updates or explicit recovery markers and reconciliation. Merely moving cache
   keys is not an approved policy and can produce acknowledged-but-unreplayable
   actions or unacknowledged successes.

Acceptance after a decision: repeat exact-key tests warm/cold, after compaction,
head movement, response loss, post-ACK save failure, pending cross-transport
accept/reject, multiactor batch contention, world/genesis/Player separation and
owner-selected lifetime/capacity limits. Require no repeated budgets, material
transfers, production/recharge, reservations or ledger append. Keep negative
controls and distinguish mounted fakes from actual platform witnesses.

## Final local verification

- New/enhanced seams: **12 passed** across three files. Five net-new tests are
  added (three new public-interface cases plus two readable-head timeout cases),
  while the existing alarm recovery cases gain stronger economic/batch assertions.
- Focused persistence/settlement matrix: **58 passed**, 12 files. This includes
  unchanged ACK/local-save failure, storage preservation, identity/resume,
  transient store, pending outcome and empty-window checks.
- Final full Worker suite: **3,232 passed, 1 skipped**, 357 files. The one skip is
  the pre-existing optional real-zombie cleanup opt-in. Compared with the first
  full run, 22 optional Specs checks became available when the sibling
  `../Noema-Specs` checkout appeared. That change in environment coverage is not
  attributed to these test additions.
- Official `npm run typecheck`: passed. Generated `worker-configuration.d.ts`
  churn was restored. Tracked declaration `npx tsc --noEmit` also passed.
- Complete Python suite and formal repository VERIFY to REVIEW gate:
  **612 passed, 46 skipped**. `check_agents_md.py` and agent-machine checks passed.
  Optional Python PostgreSQL, official-client E2E and default-path Specs artifact
  cases remain unavailable. This is not acceptance of those skipped workflows.
- Actual PostgreSQL RPC: **51 checks passed**. Actual local authenticated
  workerd/PostgreSQL: **10 scenarios**, with the two historical overlap negative
  controls failing safety exactly as expected, and repaired safety checks passing.
- `git diff --check` passed. Trail check is run before the local commit. No runtime
  source, SQL migration, external response contract, cache lifetime, storage policy
  or fixture expectation from an existing test was weakened.

Python's first available interpreter had no pytest and no `python` alias, so a
disposable scratch uv virtual environment was used without changing repository
dependencies. The owned Node dependency symlink is removed after verification.
No secret, host database or provider configuration was used. No push, PR or
production action is part of this packet. Cold exact-replay durability and
post-ACK publication semantics remain owner decisions, not completed fixes.
