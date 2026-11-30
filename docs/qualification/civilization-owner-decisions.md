# Accepted civilization decisions and lifecycle source qualification

Recorded 2026-11-30. Operator accepted the four presented recommendations at **2026-11-30T17:27:18.861Z**. This source record implements only those decisions, not a release or deployment.

## Authority and boundaries

Canonical Specs source **41f73d986f259af8184a134db10b9434572b89cb**, PR483, records:

- Accepted RFC0145: request-local `OBSERVE` selector `noema.hosted-observation/1` and authenticated identity `noema.observation-identity/1`, preserving generic/default representations. Contract acceptance is not deployed support or a released client.
- Accepted RFC0147: already-admitted COLLECT actions count as in-flight for deterministic PAUSED completion under existing authority/idempotency. INCIDENT completion requires explicit applicable policy and unambiguous canonical writer/head authority, otherwise fail closed.
- Draft RFC0146: evidenced agreement performance and expiry. Authorized for separately reviewed proposal only, not a new accepted mechanic. Its wire/version/lifecycle/bounds/storage decisions and future executable qualification remain open.
- Protected source review/landing remains normal. Deployment, migration, client release and fleet installation/activation retain separate occurrence-specific approval.

See Specs `docs/integration/OWNER-DECISIONS-2026-11-30.md` for exact scope. Historical receipts and Draft fixture provenance remain unchanged. No new public field, permission, policy carrier, service or datastore is created.

## Source repair

`workers/noema/src/world-do.ts` now preserves generic INCIDENT pending tempo and identities without advancing the admission clock, including alarm-driven and read-driven paths. No existing explicit qualified generic completion policy exists, so this does not add an allow-completion switch. Already-admitted PAUSED work still completes deterministically. New mutations remain denied by the existing operational gate.

Held INCIDENT alarms are deleted rather than spun. Successful authenticated close/resume rearms overdue retained COLLECT/PRESENT work; failed or unauthorized lifecycle calls do not rearm it. Canonical read/commit, writer-fence and recovery/backoff functions remain authoritative and unchanged. An unavailable canonical head still prevents settlement. Authentication of close/resume is not itself a claim that production authority/recovery is qualified.

`workers/noema/test/civilization-lifecycle-policy.test.ts` adds separate accepted-policy conformance. The complete original universal-hold proposal is unchanged at `workers/noema/test/proposals/civilization-lifecycle-hold.ts.fixture`, SHA256 `39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c`. Its historical two RED assertions are not relabeled passing. The PAUSED universal-hold hypothesis was not selected by the owner.

## Tests-first receipts

- Worker assertion RED reported at 17:29:47Z, before application edits: accepted PAUSED completion passed, generic INCIDENT advanced cycle 0 to 1 instead of holding. An alarm-only repair still exposed read-driven completion, so the repair covers both paths. Original failures and refinement are documented in `civilization-lifecycle-policy.md`.
- Root provenance assertion RED at 17:35:04Z: runner schema metadata hardcoded `proposed candidate` despite selected Specs authority being independent of shape. The runner now states that contract acceptance and deployment are not inferred from schema; it does not claim Accepted for arbitrary selected checkouts.
- Root fresh focused qualification at 17:35Z: **103 native tests across 7 files passed**, zero skips; native TypeScript exit0. **17 Python runner/provenance tests passed**. These overlap their owning full suites and must not be added as distinct totals.

Exact full-source/native/cross-repository/owning-REVIEW results and independent review are published separately after this source commit. Earlier `civilization-resilience-receipt.json` remains exact evidence for its older revision, not this changed application source.

## Verification commands

```bash
cd workers/noema
npx vitest run test/civilization-lifecycle-policy.test.ts test/civilization-quiet-incidents.test.ts test/tempo-commit-contention-983.test.ts test/settle-transient-store-983.test.ts test/incident-recover.test.ts test/player-tempo.test.ts test/isolated-tempo-pin-777.test.ts
npx tsc --noEmit
```

```bash
python -m pytest -q tests/test_civilization_runner.py tests/test_civilization_authority_metadata.py
python scripts/qualify-civilization.py --client-path ../noema-civilization-client --orin-path ../noema-civilization-orin --specs-path ../noema-civilization-specs --validation-python ../civilization-sdk-venv/bin/python
```

Use an existing interpreter containing the owning repository's test dependencies. The acceptance runner never installs packages or contacts production and now automatically includes the added lifecycle campaign through its bounded local test selection.

## Evidence limits and rollback

**OBSERVED:** actual authenticated Gateway/DO/reducer/alarm source interfaces with substituted local platform storage and unavailable-head failure injection. **INFERRED:** expected hosted containment benefit. **NOT_COMPUTABLE:** deployed alarm delivery, real SQL CAS/cold receipt recovery, sustained hosted settlement impact or live fleet effectiveness.

Preserve admitted identity, ledger history and settled effects on rollback. Do not return to unconditional generic INCIDENT completion merely to restore scheduling, erase held work or infer success from transport. A local configuration rollback cannot reverse settled world consequences. Independent recovery work remains separately owned and must be integrated/qualified before rollout.

## Remaining continuation

1. Finish full exact-source validation and independent review of this runtime repair and the accepted/Draft Specs package.
2. Obtain eligible protected review and normal landing, not a direct/admin substitute for disabled auto-merge.
3. Review Draft0146's explicit attribution, action-slot/deadline trade-off, terminal mapping, opt-in versioning and finite persistence design before any mechanic acceptance or implementation.
4. Separately authorize/qualify recovery deployment ordering, release, migration and canary/fleet installation. Accessibility783/784, new exposure and research promotion remain open.
