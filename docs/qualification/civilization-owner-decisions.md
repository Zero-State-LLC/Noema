# Accepted civilization decisions and lifecycle source qualification

Recorded 2026-11-30. Operator accepted the four presented recommendations at **2026-11-30T17:27:18.861Z**. This source record implements only those decisions, not a release or deployment.

## Current verdict, 2026-11-30 18:11Z

Runtime source `ea7db6dc7853ba180066a0f2df30eda4173af3b4` repairs all three reproduced review findings. Fresh independent Codex receipt7287445463 at18:10:00Z explicitly reviewed ea7db6dc78 and found no major issues. Required build and Worker regression succeeded in run46480910472. Remote full native **3333 passed / 2 conditional skips**,367 files passed/1 skipped,92.24s, and native typecheck passed. CI uses historical Specs pin5ac5a5c and skips the candidate SDK HTTP case, so it does not replace the paired local qualification.

Root focused **46 tests / 6 files** and TypeScript pass; owning Python **629 passed / 46 conditional skips**,69.42s. These focused totals overlap full suites. The sequential actual SDK/Orin/accepted-Specs campaign still hit the unchanged frontier constructed-route5000ms deadline: **66 passed / 1 timed out**,16 files, zero skips,17.15s. Its SDK/schema case passed, but aggregate `schema_validation` correctly remains FAILED; six-domain source stability PASS is not aggregate success. This is the second same-cause local deadline failure, recorded as **Noema#1013**. No third blind retry, deadline increase, skipped assertion or dependency installation was substituted. Full paired qualification remains **BLOCKED** pending a suitable runner and bounded concurrency diagnosis. Source/log fingerprints and every failed/partial attempt are in `civilization-owner-decisions-receipt.json`.

## Authority and boundaries

Canonical Specs source **41f73d986f259af8184a134db10b9434572b89cb**, PR483, records:

- Accepted RFC0145: request-local `OBSERVE` selector `noema.hosted-observation/1` and authenticated identity `noema.observation-identity/1`, preserving generic/default representations. Contract acceptance is not deployed support or a released client.
- Accepted RFC0147: already-admitted COLLECT actions count as in-flight for deterministic PAUSED completion under existing authority/idempotency. INCIDENT completion requires explicit applicable policy and unambiguous canonical writer/head authority, otherwise fail closed.
- Draft RFC0146: evidenced agreement performance and expiry. Authorized for separately reviewed proposal only, not a new accepted mechanic. Its wire/version/lifecycle/bounds/storage decisions and future executable qualification remain open.
- Protected source review/landing remains normal. Deployment, migration, client release and fleet installation/activation retain separate occurrence-specific approval.

See Specs `docs/integration/OWNER-DECISIONS-2026-11-30.md` for exact scope. Historical receipts and Draft fixture provenance remain unchanged. No new public field, permission, policy carrier, service or datastore is created.

## Source repair

`workers/noema/src/world-do.ts` now preserves generic INCIDENT pending tempo and identities without advancing the admission clock, including alarm-driven and read-driven paths. No existing explicit qualified generic completion policy exists, so this does not add an allow-completion switch. Already-admitted PAUSED work still completes deterministically. New mutations remain denied by the existing operational gate.

Held INCIDENT alarms are deleted rather than spun. Successful authenticated close/resume and successful canonical recovery rearms overdue retained COLLECT/PRESENT work; failed or unauthorized lifecycle calls do not rearm it. Canonical read/commit, writer-fence and recovery/backoff functions remain authoritative and unchanged. An unavailable canonical head still prevents settlement. Authentication of close/resume is not itself a claim that production authority/recovery is qualified.

`workers/noema/test/civilization-lifecycle-policy.test.ts` adds separate accepted-policy conformance. The complete original universal-hold proposal is unchanged at `workers/noema/test/proposals/civilization-lifecycle-hold.ts.fixture`, SHA256 `39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c`. Its historical two RED assertions are not relabeled passing. The PAUSED universal-hold hypothesis was not selected by the owner.

## Tests-first receipts

- Worker assertion RED reported at 17:29:47Z, before application edits: accepted PAUSED completion passed, generic INCIDENT advanced cycle 0 to 1 instead of holding. An alarm-only repair still exposed read-driven completion, so the repair covers both paths. Original failures and refinement are documented in `civilization-lifecycle-policy.md`.
- Root provenance assertion RED at 17:35:04Z: runner schema metadata hardcoded `proposed candidate` despite selected Specs authority being independent of shape. The runner now states that contract acceptance and deployment are not inferred from schema; it does not claim Accepted for arbitrary selected checkouts.
- Root fresh focused qualification at 17:35Z: **103 native tests across 7 files passed**, zero skips; native TypeScript exit0. **17 Python runner/provenance tests passed**. These overlap their owning full suites and must not be added as distinct totals.

## Full exact-source qualification

OBSERVED runtime source `b76f37f44dd120368598f8586c6c1b715eb5bcb7`, paired with Specs `41f73d986f259af8184a134db10b9434572b89cb`, official SDK `d172ded94e3fd67229ccb97b8a386a8a15b878be` and Orin `75a3645ebfbd9329f4e173732893554f5e372d42`:

- Full default native: **3300 passed, 23 conditional skips**, 363 files passed and 3 skipped, 72.03s. Native TypeScript exit0.
- Owning Python REVIEW: **629 passed, 46 conditional skips**, 59.91s. Required machine and repository checks passed.
- Actual SDK/Orin/accepted-Specs/Gateway/DO campaign: **55 passed across 14 files**, zero skips, 12.57s. Complete raw hosted schema PASS. All six before/after source domains match with no changed or unreadable source.
- `civilization-owner-decisions-receipt.json` records exact source identities, source fingerprints, log hashes and limits. Focused totals overlap full suites.

Fresh Codex review6117411710 on exact `b76f37f44dd120368598f8586c6c1b715eb5bcb7` reported two actionable findings at17:45Z: external INCIDENT reads used internal `tempoResolve` and bypassed read idempotency (4743127946), and cached OBSERVE could delete a rearmed lifecycle alarm (4743127956). The test totals above are observed passing tests, not independent clearance.

A separate six-case actual-interface regression captured **4 failed / 2 passed** before source repair, with unchanged production bytes. The correction introduces internal `holdTempoAdmission` to skip only the pinned admission clock, preserving normal read replay. Existing alarm timestamps are retained across cached reads without postponing them or overriding explicit canonical-head retry backoff. Defect1011 records correcting the platform fake `getAlarm` from constant null to its existing same-DO set/delete bookkeeping; no assertion was weakened. Root independently reran **109 tests across 8 files**, zero skips, and native TypeScript exit0 after repair. Full new-source qualification and fresh review follow integration with newly landed WATCH. See `civilization-lifecycle-replay.md`.

Earlier `civilization-resilience-receipt.json` remains exact evidence for its older revision, not this changed application source.

## Newly observed independent recovery blocker

On 2026-11-30 at17:41Z, fetched partner review `prabu-openclaw` on Noema PR1004 exact `fb8cd1567347fd365d2a2e50e01809256e6fac02`, submitted17:36:24Z, is **CHANGES_REQUESTED**. It reports unsupported oversized native structured-clone values and an unpersisted in-memory mutation failure risk. That separately owned recovery source is not cleared or integrated by this lifecycle candidate. No rollout may treat green storage CI as resolution. Do not duplicate the claimed repair or erase the review.

Runtime repository protection was externally changed by17:41Z to zero required approving reviews. This session did not change settings. A later authoritative fetch at17:50Z confirms WATCH PR1009 was externally merged at17:41:25Z by `scrimshawlife-ctrl`, merge commit `56b7d874dda23eeb4b61dd7de3b1f949e0c15037`, from reviewed documentation head `ddb57808919fdb6f7c201111c54dd343ca3fa2c7`. This session did not merge it. The later documentation-only `f27b7a3` push is outside that merged PR and is not claimed landed. Runtime integration must reconcile current main and verify identical executable WATCH bytes. Repository auto-merge remains disabled, so this session does not substitute a direct/admin merge for its standing auto-merge-only grant.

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

## Verified canonical source landing

Specs PR483 normally merged at 2026-11-30T17:55:00Z as `abb7d18795299a4e22595678a4a88bce2007f198`. Independent receipt7287009947 at17:53:49Z explicitly cleared reviewed source `41f73d986f259af8184a134db10b9434572b89cb`; its required build succeeded. Accepted0145/0147 and Draft0146 now have merged canonical source, not a deployment. Specs child482 is closed, while broader program481 and mechanic decision484 remain open.

Runtime integration `d408f75bdb30c9495b1f4630d8344e0917dd8ccb` reconciles landed WATCH main56b7d87. Required build and Worker regression succeeded in run46478926920, fetched18:00Z. The first simultaneous local full-native/vertical qualification hit unchanged test/process deadlines under contention: native3303 passed/3 timed out/23 skipped; vertical54 passed/7 timed out, with six-domain source stability PASS. Those failures remain preserved, not silently relabeled or removed. A sequential unchanged-source retry follows without raising timeouts or weakening assertions. Owning Python REVIEW on integrated d408 passed629/46 conditional skips in115.13s. The first fresh review is actionable, not clearance: Codex review6117634079 on exactd408 at18:00:26Z reports finding4743313102, successful canonical recovery can preserve overdue ordinary COLLECT work but return before close/resume rearm. An independent actual-interface regression captured three assertion failures and two passing refusal controls on unchanged d408 before source repair. Root then changed only the successful recovered/save path to use the existing `rearmHeld` option; failed recovery returns before scheduling. Defect1012 owns this correction. The single-worker d408 retry was cancelled before source mutation and its partial log is retained without a PASS claim. Full new-source validation and another exact-source review must follow the correction.

## Remaining continuation

1. Respect the repeated-failure stop gate: Noema#1013 needs a suitable qualification runner and bounded worker diagnosis before another paired campaign. Preserve all selected assertions, original deadlines and source-failure propagation. Runtime source has fresh independent clearance and required CI success, but the failed local aggregate remains BLOCKED. The accepted/Draft Specs package is already merged and independently cleared.
2. Obtain eligible protected review and normal landing, not a direct/admin substitute for disabled auto-merge.
3. Review Draft0146's explicit attribution, action-slot/deadline trade-off, terminal mapping, opt-in versioning and finite persistence design before any mechanic acceptance or implementation.
4. Separately authorize/qualify recovery deployment ordering, release, migration and canary/fleet installation. Accessibility783/784, new exposure and research promotion remain open.
