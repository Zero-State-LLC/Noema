# Public projection qualification: assigned slices 26-33

Date: November 30, 2026 UTC. Integrated starting point: `49a580b`.
Qualification implementation: `dba2dbd`.

This is a new bounded local packet. It does not replace or widen earlier receipts.
The slice numbers below follow this assignment's eight requested boundaries, not
an assertion that old trace-family or Home packet numbering changed.

## Slice ledger

| Slice | Assigned boundary | Executed evidence | Outcome and limit |
| --- | --- | --- | --- |
| 26 | Persisted private inputs actually consumed by public projection | New `public-projection-qualification.test.ts` retains PRIVATE, INSTITUTIONAL and PUBLIC reconstruction/rumor records through the actual Worker and DO handlers. Public fidelity 0.25 and Controller adapter count 2 win over private 0.91/91 and institutional 0.83/83. Changing private content, subject, root and metrics leaves all four anonymous bodies unchanged. Publishing a second rumor root changes the room trace; deleting public records removes it and resets fidelity. | Passed locally. Synthetic retained records, not a new producer API or hosted storage proof. Reused producer tests independently cover command-created MESSAGE and reconstruction privacy. |
| 27 | Anonymous live/map aliases with visitor world inputs | `/v1/watch/live`, `/watch/live`, `/v1/watch/map`, `/watch/map.json`, no token/seal, with query-selected worlds, research/private modes, Player id and both world-selection headers. Exact response equality to public baseline, retained state and write count unchanged. | Passed locally. No request quota policy or authentication scope was invented. |
| 28 | Authored text, full handler to shipped renderer | Hostile-looking authored scar label reaches actual Worker/DO JSON, then shipped Home and WATCH text-mode HTML in real Chromium at 375x812 and 1365x900. Exact literal text is required, injected images and execution flag absent. Reused trace browser harness exercises eight trace source families and a generated-output unsafe-sink positive control. | Passed locally. The new handler path covers scar authorship. Other family browser checks retain their existing builder-fixture scope. No production CSP or all-XSS claim. |
| 29 | Source replacement/removal after restart | New handler test recreates the DO from retained fixture storage after replacement and removal. New browser run observes revision-one scar replaced by revision two and then removed at revision three, while independent public rumor trace remains present. | Passed locally. Fixture reconstruction is not hosted eviction, database recovery or a TTL claim. |
| 30 | Deterministic cap ties | Four same-label repair sources, canonical ids a-d, cap three, both insertion orders and restart select exact A/B/C plates through actual handlers. Existing five ordering tests retain org/office duplicate-name provenance and room section ordering coverage. | Passed locally. Existing live first-public reconstruction selection and map public average remain intentionally distinct. |
| 31 | Hidden and isolated exclusions | Positive visible scar/room controls, retained hidden entity and hidden room sentinels absent from every alias. Configured isolated target has a visible room twin while the default world's sentinel is absent, before and after restart. All world handler calls target configured world. | Passed locally. Control-plane auth/rate-limit DO calls are separately counted, not confused with world routing. |
| 32 | Actual handler response Home/WATCH feed | New loopback browser script serves shipped HTML and actual Worker/DO responses, rather than separately assembled JSON. A signed Agent ENTER command supplies a required nonempty recent-public-events row. Retained private rumor content and private reconstruction metrics are independently required to exist. | Passed in real Chromium 159.0.8154.6 at both viewports. No browser inhabit interface, human PLAY or new client feature. Platform storage is an in-memory fixture, not workerd or SQL. |
| 33 | Failure/recovery, focus and disclosure | Home 503 yields pointer fallback, no live badge and cleared busy state, then recovers on fresh navigation. WATCH background poll 503 clears previously nonempty disclosure rows without closing disclosure or moving focused summary; successful poll after source replacement preserves focus/open state. Mobile Here sheet is opened and closed using shipped controls, with focus return checked before manual refresh removal. | Passed locally. Failure is injected by loopback fixture server. Home recovery is navigation because shipped Home fetches once, not an invented refresh feature. No actual assistive technology or physical-device claim. |

## Contract distinctions preserved

`laterTraceInputs` requires PUBLIC room rumor evidence. `publicRumorPulses`
intentionally accepts PUBLIC and INSTITUTIONAL records for generic aggregate
pulses. This packet checks raw private/institutional content never appears and
that only PUBLIC records select reconstruction metrics and room rumor traces.
It does **not** claim institutional records cannot affect the permitted generic
aggregate pulse. PRIVATE counterfactual changes do not affect any public body.

Reconstruction Controller counts are optional stored adapter metadata. Existing
command producers do not persist a count, and this packet does not invent a
census. Missing public reconstruction evidence preserves existing live defaults
0/1 and map fidelity 0.

## Reuse, not duplicated coverage

The focused set is eight files and **83 passed**:

- New `public-projection-qualification.test.ts`: six tests.
- Existing `home-public-source-witness.test.ts`: two command-produced private
  MESSAGE tests with retained-source and recipient-only positive witnesses.
- Existing `agent-http-do-projection.test.ts`: nine reconstruction/map/anonymous
  tests, including command-produced records and restart.
- Existing `agent-http-do-repair-trace.test.ts`: eight real command/repair and
  isolated-target tests.
- Existing `watch-reconstruction-projection.test.ts`: 26 projection/producer tests.
- Existing `trace-family-qualification.test.ts`: 19 provenance/invalidation tests.
- Existing `trace-room-order-qualification.test.ts`: five ordering tests.
- Existing `trace-consequence-qualification.test.ts`: eight consequence tests.

New actual-handler receipt: `actual-handler-browser.json`, two viewport cases,
ten actual browser feed responses, zero outbound application fetches, zero
external browser requests, 13 configured-world handler calls and eight local
control-plane calls, closed listener and unchanged source hashes.

Reused browser receipt: `reused-trace-browser.json`, 16 WATCH family cases,
two ordering cases and 14 consequence cases. Ordering/consequence layouts in
that reused script remain explicitly synthetic markup, **not** actual-handler
client or browser inhabit proof. Its deliberately unsafe generated HTML sink
was detected and the clean shipped sink restored. Production source hashes
were unchanged and the loopback listener closed.

## Validation

- Final `npm test` on `dba2dbd`: normal shipped watch-stage build, **357 files
  passed; 3,233 tests passed, one skipped**. The remaining skip is the Darwin-only
  held-zombie cleanup case on this Linux host. An earlier run passed 3,211 with
  23 skipped, before the shared sibling Specs checkout became available. No
  skip condition or fixture was changed by this lane to enable those tests.
- `npm run typecheck`: Wrangler type generation plus TypeScript passed. Generated
  declaration drift from the local newer tool version was restored, then
  `npx tsc --noEmit` passed against the committed declaration.
- Final formal `.agents/machine.py go REVIEW` from VERIFY: AGENTS checker,
  machine checker and Python suite passed, **627 passed, 31 skipped, two
  warnings**. Official-client E2E and optional PostgreSQL checks remain skipped,
  not integration passes. The earlier formal run was 612 passed, 46 skipped,
  four warnings before sibling Specs artifacts became available.
- `git diff --check` passed. No product source fixes were necessary.

Driver development is not evidence of a product defect: the first browser trial
correctly stopped because mobile Recently is behind Here, and the next stopped
because an open Here backdrop obscured Refresh. The final driver uses actual
Here open/close controls, without forced clicks, un-hiding DOM, or UI source
changes. Test adapter narrowing was corrected after TypeScript rejected generic
`Record<string, unknown>` builder fields. No existing assertion/fixture or skip
condition was weakened.

## Reproduction and boundary

From `workers/noema`, with an external scratch directory and locally installed
Playwright/Chromium:

```sh
JCODE_SCRATCH_DIR=/outside/repo/scratch \
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
CHROME_EXECUTABLE=/absolute/path/to/chrome \
PUBLIC_HANDLER_RECEIPT=/outside/repo/new-public-handler-receipt.json \
node scripts/public-handler-browser-qualification.mjs
```

The new script has no hosted target option. Application `fetch` fails closed for
outbound calls and browser routing aborts any non-loopback origin. Its containment
CSP is a fixture header, not production-header verification. Only its own unique
generated bundle directory is removed. The temporary dependency symlink is
removed after validation. Historical artifacts, shared fixture, `world-do.ts`
and `play-ui.ts` are unchanged. No push, PR, provider call, hosted call or
production operation was performed.

### Modern Web Guidance

I checked the `html` guide for native details/summary and focus behavior. Browser
assertions retain the shipped native disclosure and check that background
updates do not move focus, following “rather than for background or live-region
updates”. No new web UI or compatibility feature was introduced.
