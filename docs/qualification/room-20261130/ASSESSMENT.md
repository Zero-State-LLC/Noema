# Room grammar slices 16-25: local execution evidence

Date: 2026-11-30 UTC. Base: `49a580b0fbc6254a1b6302abd2b46a88d2e15f26`.
Scope: server presentation/conformance only. No first-party client, canonical
verb, policy, Specs, world-do, public projection or shared fixture changes.
No push, PR, provider dispatch, hosted action or production operation.

## Authority and TRACES decision before changes

Read local AGENTS, trail context, and issue #779 through read-only `gh issue view`.
Read the exact runtime Specs pin `5ac5a5c431c889b2dd9785e37fa877e3b4992ed7`,
not the newer HEAD of another Specs checkout:

- `docs/MUD-NATIVE-INTERACTION-AND-WORLD-PRESENCE.md:117-174,356-360`:
  Feature B's room order, Feature C's action-family preference order, and AC10's
  requirement that equivalent observations render stable ordering.
- `docs/MUD-PLAY-CRAFT.md:83-117,177-228`: WHAT NEXT comes from current
  affordances only, with honest partial outcomes and observable budget deltas.
- Pinned Feature B lists STATUS then HAPPENED and does not specify a separate
  TRACES layer. The shipped runtime and existing tests put TRACES between them.

**Authority blocker, not pass:** no authority was found that reconciles separate
TRACES placement with the pinned grammar. Preserve the shipped additive
`STATUS -> TRACES -> HAPPENED` behavior. Do not relocate it, remove residue,
rewrite the pin, or declare the normative placement question resolved. This
was reported to the coordinator before implementation. The placement question
remains open under #779 even though compatibility tests pass.

## Per-slice disposition

The table follows the requirement order in the assigned slices 16-25 prompt.
“Covered” means the named local boundary only, not aggregate #779 acceptance.

| Slice | Requirement | Disposition and exact evidence |
| --- | --- | --- |
| 16 | Adopted internal WAIT / public ok below caps | **Covered, reused.** `test/happened-outcomes.test.ts:15-37,106-135`: normalization, internal `wait`, public `ok`, authenticated HTTP/DO WAIT, Attention +2 / Compute +4 below caps, exact persisted/observed parity, no cycle change. |
| 17 | WAIT at caps, truthful zero rest | **Covered, reused.** Same parameterized authenticated test: +0/+0 at caps, public `ok`, WAIT event, no unrelated regen attributed to rest. |
| 18 | Rejected/partial precedence | **Covered, reused.** `test/happened-outcomes.test.ts:39-49,67-104`: fail beats partial and WAIT, accepted partial beats WAIT, real delayed MESSAGE yields partial and pending delivery rather than invented success. |
| 19 | MOVE energy plus a second budget | **Covered, reused.** `test/mud-room-contract.test.ts:169-191` checks all five rendered budgets against observation and exact canonical energy -1 with all other budgets unchanged, no LOOK debit/event, replay after restart. `test/s-mark-10.test.ts:118-134` independently checks Energy plus Storage/Compute. |
| 20 | Shipped room-text permutation | **Bug fixed with TDD.** Existing LOOK permutation coverage reused at `test/mud-room-contract.test.ts:134-167`. New actual authenticated WAIT browser comparison found a different final hint after reversing equivalent entity insertion. Narrow play-ui tie fix, unit regression, real browser RED/GREEN/reversal evidence below. |
| 21 | Pinned TRACES placement | **Authority-blocked, not pass.** Exact pin and shipped order reconciled only as an explicit unresolved discrepancy. Existing `test/trace-room-order-qualification.test.ts:25-37` and room contract assert current compatibility, not normative resolution. No placement change. |
| 22 | Representative seed/projection comparison | **Covered at two distinct local boundaries.** Reused `tests/test_mud_projection_examples.py`: **12 passed**, exact pinned C1 Civic/Relay/Foundry documents compared with their linked Chamber seed, not golden reducer prose. Added generated EWM Civic/Relay/Archive seed -> real authenticated Worker/DO observation comparisons at `test/mud-room-contract.test.ts:103-131`, including source immutability and budget parity. These are independent runtimes, not a claim that their seeds are interchangeable. |
| 23 | Authenticated S-MARK observer / post-LEAVE | **Added local conformance.** `test/mud-room-contract.test.ts:64-101`: authenticated ENTER/LOOK/INSPECT/REPAIR within four acts, then LEAVE, DO restart, independent authenticated observer ENTER/LOOK sees the exact repaired condition and named maintenance plate. Setup explicitly supplies local materials. Not earned-cargo gameplay or hosted SQL ledger readback. |
| 24 | Actual local Chromium 375x812 | **Executed, bounded pass.** Chromium `159.0.8154.6`, six actual authenticated LOOK/WAIT/MOVE frames including reversed entity order. Literal text parity, no horizontal overflow, legal exit visible, no dashboard rail, identical fixed permutation text. Screenshot inspected for mobile WAIT. LOOK does not emit a full command hint, recorded as absent rather than a pass for that extra criterion. |
| 25 | Actual local Chromium desktop | **Executed, bounded pass.** Same six frames at 1365x900, with the same checks. Desktop MOVE screenshot inspected. Wrapper is local read-only conformance markup, not a shipped client, human inhabit UI, physical-device, screen-reader or human-comprehension test. |

## Product defect and TDD evidence

The new browser harness consumes **actual authenticated** responses from the
Worker gateway and real NoemaWorldDO handlers via the existing local platform
fixture. It does not manufacture the consequence text from helper examples.
Only the HTML wrapper is synthetic, and there are no action controls.

1. Initial browser RED: reverse insertion of Box/Amber, then WAIT. Room layers
   and rest deltas match, but WHAT NEXT changed from `inspect Box` to
   `inspect Amber`. The strict full-text permutation assertion failed.
2. Added unit RED in `test/happened-outcomes.test.ts:51-65`: expected
   `inspect Amber`, received `inspect Box`.
3. Read pinned AC10 / Feature C / craft 5.1 and existing first-affordance tests.
   Coordinator authorized only an equal-priority presentation tie-break.
4. Fix in `src/play-ui.ts:143-170`: retain the first legal action family.
   Only equal-cost, same-kind structured INSPECT candidates tie-break on
   target label, target id, then command. Do not sort the supplied array,
   change budgets/actions/caps, reprioritize MOVE/WAIT, or sort cmd-only hints.
5. Focused GREEN: 68 passed across the five room/presentation suites.
6. Actual Chromium GREEN: all 12 viewport/frame cases pass the original
   strict full-text oracle.
7. Temporarily disable only the product tie-break, without changing the
   browser oracle: browser RED returns exit 1 again. Restore the product
   implementation: GREEN, exit 0. No reversal remains in the tree.

`evidence.json` records source hashes, exact text/screenshot hashes, 12-case
coverage and reversal log hashes. Raw logs, complete receipts and screenshots
remain under `$JCODE_SCRATCH_DIR`. Identical entity-permutation screenshots
have identical hashes at each viewport. LOOK has a visible legal route but
no full-command WHAT NEXT hint, so `full_legal_hint_present` is **8/12**, not
12/12. This existing #779 gap was reported, not disguised by new client UI.

The existing `scripts/trace-browser-qualification.mjs` was also actually run:
16 shipped WATCH cases, two synthetic helper ordering cases, 14 synthetic
helper consequence cases. Those helper frames are not substituted for the
new authenticated-response evidence and do not establish hosted acceptance.

## Gates and reproducibility

- Focused: `npx vitest run test/happened-outcomes.test.ts test/mud-room-contract.test.ts test/play-ui.test.ts test/s-mark-10.test.ts test/trace-room-order-qualification.test.ts`: **68 passed**.
- Final full Worker: `npm test`: **3232 passed, 1 skipped**, 356 files passed.
  The skipped local-zombie cleanup test is not counted as acceptance.
- `npm run typecheck`: generated types and TypeScript passed. Tool-version
  generated `worker-configuration.d.ts` drift was restored, then
  `npx tsc --noEmit` passed against the committed types too.
- Formal state-machine `go REVIEW` ran AGENTS check, machine check, and
  `python -m pytest -q -ra`: **627 passed, 31 skipped, 2 warnings**.
  Used `PATH=/home/myslef/projects/noema-audit/.audit-venv/bin:$PATH`.
  Official-client and Postgres prerequisites remain skipped, not pass.
- Exact pinned projection examples: `python -m pytest -q tests/test_mud_projection_examples.py`: **12 passed**.
- `git diff --check` and evidence source-hash checks passed.

The initial unprepared Python run had no pytest on system Python. A scratch
Python environment then yielded 612 passed / 46 skipped before the exact
pinned Specs checkout was available. Those earlier partial runs are not the
final formal result. The final sibling Specs checkout was clean at exact pin
`5ac5a5c431c889b2dd9785e37fa877e3b4992ed7`; no Specs edits were made.

Browser reproduction from repository root:

```sh
PLAYWRIGHT_MODULE=/home/myslef/suas/node_modules/playwright/index.mjs \
CHROME_EXECUTABLE=/home/myslef/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome \
ROOM_RECEIPT="$JCODE_SCRATCH_DIR/room-authenticated-browser-final.json" \
node workers/noema/test/room-browser-qualification.mjs
```

Requires existing esbuild, local Playwright/Chromium, and `JCODE_SCRATCH_DIR`.
The script binds a random localhost port, blocks external requests, temporarily
blocks provider fetch while producing frames, closes browser/listener, and
removes its generated executable bundle. Screenshots and the explicit receipt
remain as local evidence. The owned temporary node_modules symlink is removed
before final delivery. There was no project dependency install or shared fixture change.

## Modern Web Guidance

I searched status-message and preformatted-text guidance before browser markup.
I applied `accessibility` to the conformance wrapper: one main landmark, one
real h1, document language/title, no fake interactive roles or tabindex.
This follows “Use one `<main>` landmark per page” and avoids making the test
wrapper look like a new product client. These choices do not claim an actual
screen-reader test or a human Player surface.

## Remaining acceptance limits

- Normative TRACES placement needs an authority decision, not a local policy edit.
- Hosted durable canonical SQL mark readback remains unexecuted.
- The local browser wrapper does not establish official-client UX, human
  comprehension or assistive-technology acceptance.
- No new full-command section was added to LOOK. Structured agents already
  receive affordances separately and do not parse human room text.
- Existing #779 / matrix states were not promoted or closed by this campaign.
