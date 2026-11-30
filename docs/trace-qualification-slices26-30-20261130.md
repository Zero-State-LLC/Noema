# Local trace qualification, slices 26–30

Date: 2026-11-30 UTC. Scope: #781 and #779, local branch `test/trace-qualification-20261130`, starting runtime base `310b64084ccce97b446b1ae7a5f3b041541ee1b8`.

This is a bounded qualification of existing public interfaces, not full S3, T3.5, S1, R4 or RFC acceptance. Humans WATCH. No human inhabit UI, command admission, Genesis, settlement, event catalog, hosted state or production configuration is changed. No production calls, pushes or PRs were made.

## Authority and historical evidence

Read AGENTS, trail, current issue bodies #781/#779, and the accepted Native Interaction tasks/presence/craft texts. The local Specs checkout was `6d1545db86ab25bfa6c83b47b7f0e1ee72e0f9b1`. A read-only GitHub check found current Specs main `966a689c20f38b04b7ec6a4429275fbc450532fb`; the three relevant documents fetched at that exact SHA were byte-identical to the local copies. No Specs checkout or pin was edited. Relevant requirements: tasks T3.1–T3.6 and runtime mapping, T1.2/T1.4/T1.5, presence AC16/17 and security requirements, and the owner-adopted WAIT compatibility in #779. Accepted complete WAIT is internally `wait` and publicly `ok`. Rejection precedes partial, which precedes complete WAIT.

Historical [781-local-trace-coverage.md](781-local-trace-coverage.md), [its original browser receipt](781-local-browser-trace-receipt.json), [781-remaining-after-856.md](781-remaining-after-856.md), the R4 matrix and frozen S2 assertion map remain unchanged. Their original source pins, counts, limits and states are not replaced by this run. In particular, source clearing in an old packet is not retrospectively called elapsed-time expiry. Existing newer supported-writer/committed-cycle tests are qualified separately below.

## Per-slice outcomes

| Slice | Bounded outcome | Executable evidence | Still outside this packet |
|---|---|---|---|
| 26 provenance families | All current source shapes have an isolated positive and source-removal negative control, exact internal field reference and public allowlist | `trace-family-qualification.test.ts`, 19 cases, plus existing org/mounted/supported lifecycle tests | All-family hosted SQL persistence, unique canonical event references for every field, independent hosted participant |
| 27 invalidation/expiry | Read-time invalidation for all source shapes; existing command-written notice updates survive fixture reconstruction and disappear at the next committed cycle | Existing `mud-trace-lifecycle.test.ts` and `mud-trace-supported-lifecycle.test.ts`, rerun unchanged | Wall-clock TTL, live scheduler, genuine hosted eviction, all-family canonical database readback |
| 28 authored public text | Shipped WATCH renderer inserts allowed authored-looking trace values as literal native text nodes on startup and manual Refresh at two CSS viewports; excluded notices and hidden source controls stay absent | Local Chrome, 16 WATCH cases, generated-HTML fault detection and clean restoration | Source-authoring authorization for synthetic values, production-wide XSS/security, Home parity, all payload classes |
| 29 stable ordering | Two insertion-order defects confirmed RED then fixed; five focused permutations and two browser-rendered synthetic comparisons pass | `trace-room-order-qualification.test.ts`, browser receipt `ordering` | Cross-locale collation, every equivalent observation, production client/page qualification |
| 30 consequences/viewports | Seven internal/public consequence classifications, two CSS viewports, with fixture room/status/action/consequence text and no synthetic rail or horizontal clipping | `trace-consequence-qualification.test.ts`, eight cases, browser receipt `consequences`, 14 rows | Official-client layout, real device, AT, user comprehension, hosted budget/settlement behavior |

## 26–27: trace-family provenance and invalidation/expiry matrix

New controls use one source at a time, below the cap. A required positive prevents an empty projector or cap suppression from masquerading as privacy success. Every row also tests a hidden room, exact public keys (`kind`, `text`, `visibility`), output length at most 160, source non-mutation, disappearance on intervention and restoration from a fresh copy. Entity rows additionally require visible/hidden/removed twins. `projectRoomTraces` and `publicTraces` remain the actual interfaces under test.

| Family/source variant | Internal `source_state_ref` | Positive | Deterministic negative/update | Expiry evidence and limit |
|---|---|---|---|---|
| Scar flag | entity ID, `scar` | `scar=true` | unset flag, hide/remove entity | No projector TTL |
| Genesis RUIN | entity ID, `scar` | `entity_type=RUIN` | change to non-RUIN, hide/remove | Same scar family, not a new event or reseed |
| Repair plate | entity ID, `last_repair` | cycle **0** and safe handle | remove cycle, hide/remove source | No invented repair TTL; existing repair/leave coverage remains separate |
| Unfinished work | entity ID, `in_progress` | true flag | false flag, hide/remove | Existing supported BUILD/WAIT promotion exercised in lifecycle rig |
| Unclaimed work | entity ID, `unclaimed` | true flag on non-scar | false flag, hide/remove | No new abandonment duration or writer |
| Board | room field `board` | current last entry | clear source; existing writer updates old→current | Existing MESSAGE→LOOK→fixture restart→WAIT→LOOK test verifies one committed-cycle boundary |
| Shout | room field `shout` | retained text | clear/update source | Same supported writer/committed-cycle control |
| Institution notice | room field `institution_notice` | retained text | clear/update source | Same control, with existing office authority setup |
| Trade notice | room field `trade_notice` | retained text | clear/update source | Same control; no trade completion claim inferred from MESSAGE surface |
| Public rumor/report and contested companion | room field `rumor` | PUBLIC room/visible-entity claims; two roots contest | one root removes contested line; PRIVATE/off-site removes report | Existing source-mutation coverage only; no invented claim publisher or rumor TTL |
| Organization insignia | organization ID, `insignia` | visible owned work | existing ownership removal/org deletion/hidden-work controls | Existing supported VEST, MOVE away/back and DISMANTLE cases rerun |
| Vacant-office memorial | organization ID, `memorial` | VACANT named office anchored by visible owned work | existing reassignment/office deletion/last-work removal | Existing supported VACATE/ASSIGN and fixture reconstruction rerun |

Room references are deliberately the current field-level shape. They do not include a new room ID or invented claim/event ID. Rumor's two generic lines reference the same room rumor field and do not publish claim bodies. Organization references resolve in the existing org provenance tests, but a memorial reference is not a unique office event reference. These limits are not repaired by a passing shape assertion.

The projector has no clock parameter. A retained source with `cycle` 0, 1 or 1,000,000 still projects. Expiry is performed by existing `runCommittedCycleWorldOps`, using the four notice constants in `communication.ts`, currently **one committed cycle**, not one second or one HTTP read. Existing mounted tests prove the source remains through a fresh LOOK/reconstruction before WAIT, then both source and trace disappear after the observed cycle advances by one. Fixture retained KV and local settlement callbacks are not production SQL or actual hosted eviction.

## 28: authored public text and actual renderer

[Machine-readable local browser receipt](trace-qualification-browser-receipt-20261130.json) pins committed source candidate `b0b879ee83867be9001e1facfc488bd9da66c0fa` and SHA-256 of the modified projector, WATCH projector/renderer, room helper, browser fixture and runner. That candidate includes local ordering-repair commit `9056f4b1d2abb8b8b88a7f30d964b5c6764b2162`. The branch started at `310b640`, but this receipt is **not** relabeled as a run on clean `310b640` or as deployed code.

Actual available headless Chrome **159.0.8154.6** ran at **375×812** and **1365×900**. Eight isolated cases per viewport:

- Scar label, repair handle, organization name and vacant-office/org name supplied authored-looking markup. The permitted trace(s) had exactly one child of native node type 3, exact projected literal text, no trace `img`/`script`/`b`/`em`, and no benign control execution.
- Board, shout, institution and trade notice each had an isolated forbidden sentinel plus a required permitted scar. Each exclusion was below the cap. Hidden entity text was absent from traces in all eight cases.
- Manual Refresh changed the permitted projected value, created a fresh trace node and made a new local HTTP read. Native details ancestors were explicitly opened through their DOM `open` property and the trace checked visible. This does not assert initial-default visibility or legibility of the entire WATCH page.
- A private generated-HTML copy changed exactly one trace text-node sink to an HTML sink. It produced one image and executed a benign boolean handler under the same local CSP/network policy. The original generated output then again rendered literal text with no image or handler execution. No production source was mutated for this control.

The four forbidden notice sources are **not** made spectator-public to test their HTML rendering. Existing mounted `s3-authored-text-boundaries.test.ts` independently checks their literal bounded/normalized JSON wire copy. Literal JSON is not browser escaping. The actual WATCH checks cover its permitted subset and exclusions, not an official agent client's eventual rendering of Agent LOOK notice text.

The server was loopback-only, external page requests were blocked, fonts were not fetched, WebSocket upgrade was closed locally and the checks used HTTP fallback. Only WATCH's 10-second poll was suppressed to isolate startup/manual Refresh. A minimal synthetic `/ready` response is harness setup, not a readiness verdict. Browser/context and owned server were closed, the listener rejected a new request and all pinned file hashes were unchanged by the probe. Chrome OS PID exit was not independently inspected.

Two initial harness failures are not product defects: missing charset on synthetic consequence HTML caused mojibake, then a final restoration check incorrectly waited for visibility inside closed native details. The harness now declares UTF-8 and explicitly opens native details. Neither failed setup run is credited as the final browser receipt.

## 29: confirmed ordering defects and focused repair

The first new cohort reported three failures. One was a new test scaffold mistake: a broad `room\.` regex matched ordinary prose ending “room.” That sentinel was narrowed to the actual fixture identifier. The unchanged source then produced **two failures and one pass**, confirming:

1. Equivalent org/office insertion orders changed the order and even the **selected memorial** under cap 3.
2. Equal entity labels with distinct repair handles retained input insertion order, changing the public plate order.

The only runtime change is in `play-traces.ts`. It sorts copied org inputs before display-name deduplication, orders copied org/office projector arrays, and breaks entity-label ties with canonical entity ID. Source collections are not mutated. Family priority, exact-text deduplication, bounds, provenance shape and all authority/writer/expiry rules are preserved. Stable duplicate display-name provenance now selects the same organization ID under permutation. No fixture or existing test was relaxed to accommodate a changed contract.

Five persistent cases cover unchanged section ordering, org/office cap selection, duplicate-name provenance, direct arrays/non-mutation and repair-label ties. Two actual-browser comparisons render equivalent shuffled observations through `playTextFromObservation` into **synthetic** text markup. Both produce identical native text at the two viewports. The existing section order remains room/description/optional pressure/HERE/EXITS/STATUS/**TRACES**/HAPPENED. This packet does not adjudicate the historical matrix's TRACES-placement mismatch or manufacture a command UI.

## 30: consequence viewport matrix

| Case | Existing helper internal classification | Public token | Supplied fixture consequence |
|---|---|---|---|
| Success | `ok` | `ok` | relay repaired |
| Failure | `fail` | `fail` | resource failure humanized without raw code |
| Accepted partial | `partial` | `partial` | message delayed |
| Complete WAIT | `wait` | `ok` | Energy +1 |
| Complete WAIT at cap | `wait` | `ok` | Energy +0 |
| Rejected WAIT with partial flag | `fail` | `fail` | paused-world reason, rejection precedence |
| Accepted partial WAIT | `partial` | `partial` | partial rest, partial precedence |

Each row is rendered at both CSS viewports using existing `fourBeatFromResult` and `playTextFromObservation` outputs. Exact text, public token, energy plus attention and a fixture-declared available `INSPECT relay` next action are present. An additional persistent negative control checks an unavailable suggestion is skipped, raw exception is not public copy, and debug retains `INTERNAL`.

The new page is **synthetic markup**, served only by the qualification runner. It is not a product client, server route or restored human PLAY. Its `<pre>` receives text via `textContent`, with wrapping, rem font size, unitless line height and no fixed content height. The metrics record no horizontal overflow or clipping. Content heights were 456–504 CSS pixels in these finite fixtures. This proves fit in that synthetic wrapper, not that any official client uses these styles. No dashboard rail is present in that fixture. The declared available action is not independently re-authorized by a live backend. The +1/+0 sentences are supplied inputs, not a new proof of budget calculation. No physical mobile device, zoom/text-spacing audit, screen reader or comprehension participant was used.

## Reproduction and verification

From `workers/noema`, focused cohort:

```sh
npx vitest run test/trace-family-qualification.test.ts test/trace-room-order-qualification.test.ts test/trace-consequence-qualification.test.ts test/mud-trace-lifecycle.test.ts test/mud-trace-supported-lifecycle.test.ts test/org-trace-provenance-781.test.ts test/s3-authored-text-boundaries.test.ts
```

Result: **56 passed, 0 failed**. Newly registered tests: **32** (19 family + 5 ordering + 8 consequence). Existing tests were rerun, not counted as new implementation.

Browser runner, from repository root, requires an existing Playwright installation and executable Chrome. It has no production target option and binds a random loopback port:

```sh
JCODE_SCRATCH_DIR=/your/outside-repo/scratch \
PLAYWRIGHT_MODULE=/your/installed/playwright/index.mjs \
CHROME_EXECUTABLE=/your/chrome \
TRACE_RECEIPT=/your/outside-repo/receipt.json \
node workers/noema/scripts/trace-browser-qualification.mjs
```

Browser result: **16 WATCH cases, 2 synthetic ordering comparisons, 14 synthetic consequence cases**, plus the generated-output sink control, clean restoration, listener closure and unchanged hash controls. Full final gates are recorded in the completion supplement below.

## Completion supplement: final local gates

- Full Worker `npm test`: **3076 passed, 23 skipped, 0 failed**, 338 passed files and 2 skipped files. Skips remain skips, not acceptance. The earlier 3066-test run preceded the last 10 registered cases and is not substituted for this final total.
- Full Worker `npm run typecheck`: passed, including generated types. Wrangler's environment-dependent `worker-configuration.d.ts` output was reverted, then `tsc --noEmit` passed against the tracked declarations. No generated environment-type churn is committed.
- Full offline Python: **612 passed, 46 skipped, 0 failed**, independently repeated by the prescribed `go REVIEW` gate. Python **3.11.18** came from an isolated uv environment and `noema.__file__` resolved to this worktree's `src/noema`. The system Python initially lacked pytest, which was environment setup, not a product defect. Skips include optional official-client/E2E inputs, missing sibling-path Specs artifacts and PostgreSQL. No missing-service result is upgraded to exercised coverage.
- `check_agents_md.py`, agent-machine check, `git diff --check`, local evidence/link checks and `trail check --base 310b640` passed. Machine state reached local REVIEW after its required gates. That generic state does not imply a PR exists, CI was run or a merge occurred.
- Node **22.22.1**, Vitest **5.0.5**, actual Chrome **159.0.8154.6**. This is not a claim of matching CI's Node 24 environment.
- The owned `workers/noema/node_modules` symlink was removed after qualification. No dependencies, shared worktree edits, historical receipt rewrites, production requests, pushes or PRs are part of these local commits.

### Modern Web Guidance

- `security`: I kept plain text out of HTML sinks and used an intentionally faulty **generated copy**, not a source repair, to check the browser instrument (“Prefer `textContent` or `innerText` over `innerHTML`”). No production CSP rollout follows from a localhost probe.
- `typography`: I used a wrapping synthetic `<pre>`, rem font size, unitless line height and no fixed text height (“Let the content set the height”). These are harness styles only, not a claim about the official client.
