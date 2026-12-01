# Settlement outcome binding (#988)

## Existing contract and observed defect

Accepted Noema-Specs RFC-0138 requires atomic escrow release and an idempotent `OPEN -> FULFILLED | EXPIRED` transition. `docs/ACTION-CONTRACTS.md` requires duplicate mutations to return their original outcome without double charging or appending events. This repair enforces those existing contracts, not new gameplay intent. The accepted intent is `Noema-Specs/intent/2026-11-26-deeptime-verbs-and-ws06-contracts.md`.

ROOT-010's preserved audit (`185640b`, `audit/gameplay-2026-11-28`) found that competing fulfillment candidates can share sequence-derived settlement and event identifiers. PostgreSQL committed one candidate, but the original RPC returned `ok: true, idempotent: true` for the other candidate solely because its settlement identifier matched. Two successful claimant responses did not establish two canonical payouts.

The replay equivalence boundary is the PostgreSQL RPC, not string insertion order in JSON observations. An identical committed candidate may receive its original acknowledgement. A different candidate must not receive that acknowledgement. The existing `DUPLICATE_EVENT_CONFLICT` classification rejects the losing action and restores the durable head without entering INCIDENT merely for losing contention.

The forward migration stores a fixed-size SHA-256 binding for new RPC requests rather than retaining a full world snapshot per receipt. Same-ID calls are serialized with a transaction-scoped advisory lock before replay lookup, so exact concurrent retries can wait for and reuse the committed receipt. Distinct settlement IDs still pass the existing revision and writer fences.

Historical receipts have no request-binding digest. Their compatibility path compares immutable world, writer, revision and state digest plus the complete historical event batch, including actor/controller/session identity. It checks that supplied state JSON matches the digest-bearing canonical JSON. Historical genesis/status/health values were not stored with receipts, so the fallback cannot independently establish those old values and does not fabricate them. New receipts bind those fields as well.

The Worker also avoids rebuilding a canonical settlement from an already-cached action outcome. Rebuilding it with the current head revision would create a different RPC request, not an identical settlement retry. Cached replay returns the existing action outcome and does not append events or debit again. A separate isolate-local cache retains at most 200 positively acknowledged canonical outcomes, scoped to world, genesis, Player and idempotency key, so a contention head restore cannot discard the winner's original response. Optimistic candidates never enter that cache. This is bounded in-process retention, not durable retry recovery after process loss.

## Local acceptance boundaries

The opt-in runners use an already-installed `postgres:17` Docker image with `--pull=never`, no container network, no published ports and disposable tmpfs storage. No configured Supabase URL, hosted token, production world, migration push or deployment is used. Local workerd bundles the actual Worker and Durable Object with test-only seed/readback routes. Synthetic fixture construction is not evidence of full gameplay setup or a production-ready hosted release.

The SQL seam checks committed replay identity and transaction behavior. The HTTP seam must authenticate Agent tokens and pass the live seal through the shipped `/v1/command` route. Seed/readback hooks are fixture-only and must not be accepted as substitutes for the authenticated command path.

Overlapping HTTP/RPC delivery is distinct from simultaneous PostgreSQL transactions. Test receipts and PR notes must state which was exercised. Economic projection convergence is distinct from complete runtime-state equality. This work does not claim platform crash safety, ROOT-009 post-commit local-save recovery, or hosted qualification.

## Validation and review (November 29, 2026 UTC)

- `npm test`: 337 files passed, 3,065 tests passed, one pre-existing skip.
- `tsc --noEmit` against the committed Worker declarations: passed.
- `npm run acceptance:settlement:sql`: 48 real PostgreSQL checks passed, including exact/distinct simultaneous transactions, legacy receipts, event order and privileged RPC grants.
- `npm run acceptance:settlement:http`: six baseline/migrated scenarios passed. Migrated sequential and overlapping AB/BA deliveries each yield one truthful winner, one canonical payout, a successful exact winner retry, rejected loser retry, no extra retry RPC, HEALTHY/ACTIVE metadata and economic convergence before and after retries.
- The unchanged single-truthful-claimant assertion fails against historical SQL (`--legacy-red`), reproducing two successful responses. The pre-fix strict SQL replay assertion also failed before implementation.
- Formal machine transition to REVIEW passed AGENTS/machine checks and the complete Python suite: 627 passed, 31 optional/environment-dependent skips, two existing warnings. Optional pinned official-client tests were not enabled in this checkout. This does not qualify those skipped paths.
- Document-machine and whitespace checks passed. Disposable container inventory was empty after the acceptance runs.

### Standards self-review

Reviewed against `AGENTS.md`, `CONTRIBUTING.md`, the domain ADRs and the Pocock smell baseline. Historical migrations, production settings, authentication, role restrictions and separate runtimes remain intact. Test-only synthetic routes are bundled only by the opt-in runner. One old resync mock expected a rebuilt third RPC to deduplicate despite changed request identity. That contradicted real PostgreSQL evidence, so its outcome/budget/event assertions were preserved and its permissive mock strengthened to reject recommit. No documented-standard violations remain known. This is self-review, not eligible independent code-owner approval.

### Spec self-review

Issue #988's SQL replay and authenticated HTTP seams are exercised. The original single-payout property remains intact while acknowledgements are bound to actual candidates. Cached retries and in-process contention restore are covered. Historical metadata limitations and lack of durable post-crash action-result recovery remain explicit, not silently promoted to acceptance. Related #984/#985 recovery work remains separate.

## PR #989 review follow-up

Copilot identified that reducer `seen_idempotency` entries can be optimistic while the original settlement RPC is pending. Such entries are not canonical receipts. Same-key canonical mutations now join a world/genesis/player/key-scoped in-flight promise registered before reducer execution. Only positively acknowledged outcomes permit canonical replay bypass. A historical successful ledger-bearing cache entry without local acknowledgement fails closed rather than inventing a receipt. Durable post-crash result lookup remains outside this repair.

The in-flight map admits at most 200 distinct operations. Duplicate waiting is bounded to ten seconds, after which it returns `COMMAND_FAILED` with an explicit retry message without cancelling, forgetting, or resubmitting the original operation. Settlement completion or failure removes the original in-flight entry, and each duplicate clears its timer. Different keys are not globally serialized.

Deferred-RPC HTTP regressions cover acceptance, rejection during unavailable head reads, and duplicate-wait expiry followed by successful original completion and retry. The initial red run dispatched two RPCs for one pending key. Actual authenticated workerd acceptance additionally holds a real PostgreSQL acknowledgement and tests both acceptance and rejection caused by a genuinely competing SQL commit, with no early success and no duplicate RPC.

A second forward migration adds the non-unique `(settlement_id, world_id, sequence)` index for the legacy batch lookup. Isolated PostgreSQL acceptance checks its definition, safe reapplication without ledger writes, and natural index use with 10,000 unrelated rows. This is a lookup optimization, not evidence that it resolves the production Disk IO warning. Ordinary `CREATE INDEX` can block writes while building, so any hosted application needs separately approved deployment timing and assessment of ledger size and locking. No hosted migration was applied.

Review follow-up validation: six focused replay cases pass, the integrated full Worker suite passes 337 files and 3,069 tests with one pre-existing skip, SQL acceptance has 51 checks, and actual HTTP acceptance has eight scenarios. TypeScript checks and repository REVIEW gates pass, including 627 Python tests with 31 existing optional/environment skips. Copilot review is partner-agent input per owner direction, not a reason to bypass GitHub's applicable approval requirements.

## Second review follow-up: keyed reads and tempo batches

Validation: 338 Worker test files passed (3,076 tests passed, one skipped), TypeScript passed, and the formal repository REVIEW gate passed. The local authenticated workerd/PostgreSQL runner passed all ten scenarios. These are isolated local checks, not production acceptance.

The idempotency namespace is shared across commands. Therefore every keyed canonical request, including `LOOK`, participates in pending-operation lookup and acknowledgement checks. Restricting coordination to mutating verbs allowed a keyed read to return another command's optimistic success. Both MOVE/LOOK acceptance and rejection regressions reproduced that escape before the fix. Actual authenticated workerd acceptance now also covers keyed LOOK against pending fulfillment, with real PostgreSQL acceptance and competing-commit rejection.

Tempo resolution produces outcomes for every resolved slot, not just the command that triggers a batch. Candidate slot outcomes are captured explicitly during resolution and enter the bounded acknowledged cache only after the batch's canonical SQL acknowledgement. Alarm/operator resolution passes outcomes through its commit callback, and command-triggered resolution collects them for the enclosing canonical commit. No pending admission or rejected batch is promoted into an acknowledged outcome. Failed slot results in an accepted batch are retained too, preserving their original outcome after head resync.

## Third review follow-up: failed triggers and overdue resolution

Local regression qualification on November 30, 2026 UTC reproduced two missing-commit paths. A failed final command slot skipped the enclosing batch commit even when another slot moved successfully. An overdue cycle resolved before a new command was admitted, but its events disappeared from the returned candidate. Both acceptance and rejection tests observed zero settlement RPCs before repair. A read-only LOOK triggering overdue resolution reproduced the same gate failure.

Resolved events now survive every continuation of the triggering command, with event-ID deduplication when normal immediate resolution already returns the batch. The DO treats a resolved tempo batch as a canonical candidate independently of whether the triggering command mutates or succeeds. Slot outcomes remain unacknowledged until SQL accepts the candidate. Rejected batches restore/resync without promoting optimistic success. Exact slot retries after simulated canonical-head resync are covered.

Validation: 20 focused authenticated Worker/DO tests passed, the complete Worker suite passed 339 files and 3,086 tests with one pre-existing skip, and TypeScript passed. These tests use actual application handlers with synthetic platform/storage and REST responses. They do not independently establish actual PostgreSQL behavior, workerd alarm delivery, hosted acceptance, or post-process-loss receipt recovery.

## Deployment boundary

The new migration is forward-only. Historical migration files remain unchanged. Preparing and testing it locally does not authorize applying it to any hosted database. Production migration and Worker deployment each require a separate owner approval under `AGENTS.md`. Related #984/#985 recovery work remains separate.
