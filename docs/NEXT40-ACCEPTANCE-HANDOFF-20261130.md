# Next forty: acceptance tools and external handoffs

## Status and limits

This packet prepares slices 34–39. It is not authorization to deploy or contact
providers, recruit participants, send email or run a hosted campaign. No historical
receipt or matrix verdict is upgraded. External execution remains `not_run`.

## 34–35: runnable offline receipt checks

```sh
python3 scripts/collect_isolated_r4_receipt.py --pack-dir LOCAL_PACK
python3 scripts/verify_qualification_receipt.py LOCAL_RECEIPT.json INDEPENDENT_MANIFEST.json
```

The collector only gathers local metadata. It does not run AC17, C9, G5 or an R4
suite. The receipt now says `local_metadata_only`, `acceptance_verified: false`
and `not_run_by_collector`, instead of unconditional verified claims. The CLI
propagates the redaction validator's failure/error exit code. Four actual CLI
regressions reproduced the original defects before the repair. A clean pack
means only that the configured redaction patterns found nothing.

The new verifier is read-only and offline, caps each JSON input at 2 MiB, returns
0 for consistent recorded claims, 1 for rejected claims and 2 for invalid input.
It checks source/run/Worker-version/world equality against an **independently
prepared** manifest, explicit required phases and named checks, complete G3
boolean fields, clean source/no production routes, matching production-version
controls and recorded teardown. Output contains rule identifiers, never rejected
values or private bodies. It does not authenticate, sign or prove observations.
A matching forged manifest/receipt can pass. It does not recover missing
per-phase provenance or validate browser pixel measurements. It never contacts
production to turn a missing control into a positive control.

Manifest shape (placeholders deliberately do not constitute valid evidence):

```json
{
  "schema": "noema-qualification-manifest/1",
  "run_id": "REQUIRED_ACTUAL_RUN",
  "source_commit": "REQUIRED_REVIEWED_40_CHARACTER_SHA",
  "worker": "REQUIRED_ISOLATED_WORKER",
  "worker_version": "REQUIRED_OBSERVED_VERSION",
  "target_world": "REQUIRED_ISOLATED_WORLD",
  "configured_default_world": "REQUIRED_DISTINCT_ISOLATED_DEFAULT_WORLD",
  "required_checks": {
    "g1": ["COPY_APPROVED_CHECK_NAMES_FROM_RUNNER_NOT_RESULT"],
    "g2": ["COPY_APPROVED_CHECK_NAMES_FROM_RUNNER_NOT_RESULT"],
    "r0": ["COPY_APPROVED_CHECK_NAMES_FROM_RUNNER_NOT_RESULT"],
    "ac17": ["COPY_APPROVED_CHECK_NAMES_FROM_RUNNER_NOT_RESULT"]
  }
}
```

Prepare required names from the reviewed runner contract before examining the
result. Do not lower the list to match an incomplete receipt. Stale means a
source/version/run binding mismatch, not an invented wall-clock expiration.
The scanner retains the existing STUDY rules. This is not universal secret
recognition or a substitute for independent privacy review.

## 36: actual local fixture cleanup

```sh
node workers/noema/scripts/sql-fixture-lifecycle.acceptance.mjs
```

Opt-in, installed Docker and cached `postgres:17` required. No image pull, network,
port publishing or persistent volume. Five child runs exercise normal completion,
synthetic failure, a real `pg_sleep` statement timeout, SIGINT and SIGTERM. Each
must observe actual fixture readiness and confirm its exact owned container is
absent afterward. Cleanup is called twice on ordinary paths to test idempotence.
Expected signal exits are 130/143. The outer probe has a per-child deadline and
forwards TERM on its failure. This qualifies the SQL fixture's supported teardown,
not SIGKILL/power-loss recovery, every browser runner or a hosted environment.

## 37: hosted campaign manifest, execution gated

Before any hosted step, obtain explicit target/campaign authorization and fill:

- Operator and authorization reference, purpose, approved source SHA and expected
  Worker version, isolated no-route Worker name and admitted isolated world IDs.
- Separate acceptance database reference and credential **locations**, never
  secret values. Production and Perihelion are forbidden mutation targets.
- Proposed bounds for owner approval: one Worker, one acceptance database, one
  campaign, at most 30 minutes, no automatic retries of a failed campaign. Agent
  identities and act counts must be itemized per phase before execution. Existing
  C9 retains its at-most-10-act bound. These proposed ceilings are not a spend grant.
- Read-only production-version and provider inventory controls before and after;
  Automatic branching OFF/no-preview gate before publication. Do not toggle it.
- Stop immediately on target/version mismatch, unexpected route, rejected source
  precondition, private-data exposure, unknown acknowledgement or exceeded bound.
- Preserve failed results. Teardown only owned resources, verify Worker deletion
  and acceptance database pause, scrub local credentials. An interrupted cleanup
  is an explicit unresolved resource incident, never a passed teardown.
- One run/source/version/world for required gates. Local workerd and synthetic
  REST observations remain separately labeled. Hibernation is observational.

## 38: actual browser/assistive-technology packet, execution gated

Assign competent testers and actual devices for desktop Chrome keyboard-only,
macOS Safari/VoiceOver, Windows Chrome/NVDA and iPhone Safari/VoiceOver. Record
actual OS/browser/AT versions, source/version, tester, date and tested surface.

For Home and WATCH: reach main content; navigate headings and controls; open and
close the public feed; pause/resume refresh; observe bounded announcements; retain
focus through refresh and feed failure/recovery; inspect authored text and narrow
layout without losing legal controls. Record each task as pass/fail/not-run with
expected and actual behavior, focus location, announcement transcript and safe
screenshots. Keep defects and interruptions. Agent room text remains server
conformance, not a resurrected human Player UI. Headless Chrome, DOM audits and
agent answers do not fill these actual AT rows.

## 39: independent comprehension/admission packet, execution gated

Three independent first-read participants receive the same pinned Home stimulus
without coaching or prior walkthrough. Capture consent and privacy-safe IDs
outside the public repo. Ask each to explain who inhabits, what a human can do,
what the live excerpt evidences and where to go next. Record verbatim answers in
restricted storage, predeclared rubric scores and disagreements. Missing responses
remain missing, not failed synthetic participants or inferred success. Report
actual n/3 and method limits. WATCH agent-cohort proxies must stay explicitly
separate from this human Home study and historical human-evidence fields.

Independent provider/email admission review needs its own authorization, reviewer,
identity/consent boundaries, exact flow/build and non-production destinations.
Do not send email as part of this local packet. A prepared rubric is not a
completed review, a paid-service authorization or acceptance evidence.
