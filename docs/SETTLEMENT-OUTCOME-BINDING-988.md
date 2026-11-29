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

## Deployment boundary

The new migration is forward-only. Historical migration files remain unchanged. Preparing and testing it locally does not authorize applying it to any hosted database. Production migration and Worker deployment each require a separate owner approval under `AGENTS.md`. Related #984/#985 recovery work remains separate.
