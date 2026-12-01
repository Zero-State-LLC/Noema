# Settlement recovery integration and replay qualification

Date: November 30, 2026 UTC. Branch: `fix/recovery-integration-20261130`.
Baseline: `c37943e`, including the failed triggering-slot and overdue-cycle repairs.
Scope: assigned settlement tasks 04 and 05. All changes and tests are local.

## Existing behavior integrated with attribution

The existing recovery work was integrated using non-destructive `git cherry-pick -x`, retaining Daniel Meyer's authorship and original commit references:

| Existing PR | Original commit | Integration commit | Behavior |
| --- | --- | --- | --- |
| #984 | `b121ef5` | `1259754` | Tempo-alarm contention failure plan |
| #984 | `eac6f10` | `46f470b` | Reopen a failed RESOLVE as schedulable COLLECT while keeping accepted slots |
| #985 | `33f8810` | `32d3638` | Statement timeout classification and player retry path |
| #985 | `d1f98b9` | `013f41c` | Exact bodyless `HTTP_5xx` classification |

The only cherry-pick conflict was the `world-do.ts` import. Resolution kept both the current tempo failure plan and the incoming transient-store classification. No root failed-slot, overdue-event, keyed-request coordination or positively acknowledged outcome-cache protection was removed.

## Integration corrections and handler-level evidence

`settlement-recovery-http.test.ts` drives the shipped authenticated Worker route and actual `NoemaWorldDO.alarm()` method. Storage/platform and REST are synthetic, not workerd or PostgreSQL in this particular test.

- Alarm contention adopts a competing head at revision 7 with a distinguishable room marker and advanced sequence. After the reducer's fail-closed rollback, the DO rebases onto that snapshot, preserves the complete accepted slot envelopes and client-sequence map, reopens COLLECT and schedules a future alarm. That alarm commits against revision 7 with contiguous event sequence. A repeated slot returns acknowledged success without a third RPC.
- Recovery uses one authoritative head read for both revision and snapshot. Reinstating the original PR's second recovery read makes this regression fail with `expected 2 to be 1`. The single-read implementation passes.
- Alarm contention with an unavailable head and `STATE_DIGEST_MISMATCH` remain INCIDENT with the failed RESOLVE boundary intact. Alarm rebasing additionally requires head `state_json`, not just a revision number.
- Player `HTTP_520`, `HTTP_503` and SQLSTATE `57014` with an unavailable post-failure head remain INCIDENT/BLOCKING, restore the pre-command runtime, and do not create an action receipt. Reinstating the original fallback produces three failures: actual ACTIVE/HEALTHY instead of expected INCIDENT/BLOCKING.
- The integrated #985 HTTP tests cover readable-head timeout, HTML 520/503 recovery, and continued INCIDENT for digest mismatch and HTML 404. Lookalike strings do not expand the transient classification.
- `settlement-recovery-ambiguous-head.test.ts` simulates a moved readable canonical head after a bodyless 520. The DO follows that head's revision, sequence, position and budget while returning `SETTLEMENT_RETRY`, not a fabricated successful action receipt. A gateway 5xx is not proof that the RPC rolled back.

### Empty-outcome batch investigation

No speculative change to `resolvedTempoOutcomes.length` was retained. A normal empty COLLECT deadline deliberately takes `empty-window-held` and does not run cycle world-ops. LOOK fills an action slot, so a LOOK-triggered resolution is not an empty-outcome reproduction. OBSERVE is not accepted by the hosted command schema. The supported non-slot COMMIT EQUIP path is covered by `settlement-empty-tempo-batch.test.ts`: an overdue empty window with spoilable energy preserves cycle, sequence, energy and the empty accepted set, and emits zero settlement RPCs. If a future path actually produces cycle ledger events with zero outcomes, that callback must signal batch resolution independently of outcome count and needs its own focused regression.

## Replay migration qualification

No migration file was changed during this integration. Existing forward migrations were applied only to disposable PostgreSQL fixtures by the existing acceptance runners.

- `node workers/noema/scripts/sql-settlement-replay.acceptance.mjs`: **51 checks passed** against disposable `postgres:17`, through the public RPC as `service_role`. Covers complete new request binding, exact and distinct simultaneous SQL transactions, legacy exact replay compatibility, event ordering, denied unprivileged RPC access, and no writes for refused replay. Also verifies the non-unique legacy index key order, rerunnable forward index migration without ledger writes, and natural EXPLAIN index use with 10,000 unrelated rows.
- `node workers/noema/scripts/settlement-outcome-http.mjs --run-local`: **10 scenarios completed** using actual authenticated workerd HTTP/DO and real disposable PostgreSQL. Historical SQL sequential AB is truthful, historical overlapping AB/BA reproduce the expected two-success defect. Migrated sequential AB and overlapping AB/BA each preserve the single-truthful-winner contract and economic convergence through retries. Four migrated pending-ack scenarios cover accepted/rejected writes with unavailable head reads and both keyed mutation and keyed LOOK duplicates. The runner asserts no optimistic early success or extra duplicate RPC.
- HTTP/RPC delivery overlaps, but SQL execution in the HTTP runner is serialized. Actual concurrent SQL transactions are exercised separately by the SQL acceptance runner. Synthetic economic fixture setup is not full gameplay acceptance.
- Both HTTP database fixtures and every workerd runtime report disposal. The SQL runner also disposes its own database fixture.

## Verification

- Focused recovery, imported PR and tempo outcome tests: **33 passed across 6 files**.
- `npm test` in `workers/noema`: **342 files passed, 2 files skipped; 3,085 tests passed, 23 skipped**, 3,108 total. Existing environment/catalog-dependent skips remain explicit, not qualified by this result.
- `npm run typecheck`: passed Wrangler type generation and TypeScript. Unrelated generated declaration drift from the shared installed Wrangler version was restored, not committed.
- `npx tsc --noEmit` against the committed declarations: passed.
- Formal repository REVIEW gates: `check_agents_md.py`, agent-machine validation, and complete Python suite passed: **612 passed, 46 skipped**, 2 warnings. Optional official-client, pinned Specs artifact and Python PostgreSQL paths were not enabled in this checkout. This is not acceptance of those skipped paths.
- Whitespace and `trail check --base c37943e` passed. Trail reported nine non-blocking heuristic overlaps with the new learning, all reviewed: they describe the rejected double-read/ACTIVE fallback and its regression tests, not a reintroduction. The dependency symlink is removed before handoff.

## Remaining policy holds

1. No hosted calls, production migration, deployment, push or PR creation/update was performed. Integration commits remain local for the coordinator.
2. Applying either forward migration or publishing the Worker still requires the owner's explicit approval under `AGENTS.md`. Ordinary CREATE INDEX can block writes during build. Ledger size, deployment timing and locking remain production decisions. These checks do not resolve the production Disk IO warning.
3. A readable head after an ambiguous gateway failure establishes canonical state, not which response should be reconstructed for a lost request. The bounded acknowledged cache and pending-operation map remain in-process only. No durable post-crash action-result lookup or fabricated settlement receipt was added.
4. These results do not establish hosted alarm delivery, real platform crash/restart safety, post-commit local-save recovery, full gameplay setup, or eligible independent code-owner approval. Related storage and agent-boundary qualification remain separate coordinator lanes.
5. Historical receipts cannot establish historical genesis/status/health values that were never stored. Existing legacy economic-identity checks and new full binding remain unchanged.
