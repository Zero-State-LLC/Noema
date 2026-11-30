# WATCH civilization source qualification

Date: 2026-11-30. Source-only lane on `feat/civilization-observation`. No production change, deploy, service, database, projection change, commit or push performed by this lane.

## Authority and surface

- Accepted Noema-Specs ADR-0012 permits the existing public `agents` roster and public projected event evidence. Candidate integration specification and plan: `../noema-civilization-specs/specify/persistent-civilization-integration.md` and `../noema-civilization-specs/plan/persistent-civilization-integration.md` (Specs #481).
- Existing `watch.ts` remains the single planetary stage door with its complete TEXT fallback. Existing tokens, fonts, layout and progressive disclosures are preserved. Hallmark component-scope, atmospheric / existing Map-Diagram system. No new app or duplicate history panel.
- Files owned here: `workers/noema/src/watch.ts`, new `workers/noema/src/watch-follow.ts`, new `workers/noema/test/watch-follow-civilization.test.ts`, new `workers/noema/test/watch-follow-dom.test.ts`, this document. No `watch-live.ts`, public projection, camera helper, types or world runtime edits.

## Interaction and public-only behavior

Live Agents rows are native buttons with `aria-label`, `aria-pressed`, visible focus and 44px minimum height. Selecting an inhabitant follows that public label and selects **Followed inhabitant** in the existing **Recent public events** disclosure. The select can return to **All inhabitants** without clearing camera follow. Clear follow and existing page-level Escape remain available. No request is made by selection, clearing, history filtering or opening deed details.

Selected history uses native `details` / `summary` elements. A deed shows its projected line plus public sequence, actor label, verb, public site name and consequence when present. These are facts from the projection, not motives, identity authentication or causal links. HTML and already-escaped entity text are assigned through the existing textContent helper, never unescaped or assigned through innerHTML. All-inhabitant history retains the existing simple lines and exact populated/empty status contract.

Follow resolves only when a single current public roster row and exactly one visible room occupancy agree on a label/location. Duplicate roster labels, labels present in multiple public rooms, unknown/hidden rooms, absent roster rows and stale/incident/unavailable evidence have no followed location or selected history. A historical MOVE cannot resurrect a location. Existing `mapFollowedRoomId` and `mapCameraTarget` remain untouched; the WATCH call site gates the current followed room and disables their historical MOVE fallback for agent follow. Room-local selection is subject to the same public gate. A world change clears follow preference. A refresh failure clears new follow evidence and marks retained snapshot evidence stale.

This is bounded public-label navigation, not a portable identity binding. It does not fetch a raw ledger or reach past the already projected recent window. Removed actors may reappear only when a subsequent current public projection again supports the label unambiguously.

## Bounds and clocks

- At most 128 roster entries and 256 rooms are accepted for the new follow model. Oversized inputs fail closed. Room tag arrays over 64 and occupant-label arrays over 128 are excluded rather than silently truncated past a possible conflict.
- New history scans at most the first 64 transport event candidates, deduplicates by public sequence, sorts newest-first and renders at most eight entries. The selected summary uses at most three entries. No cumulative history buffer is retained.
- New detail strings are capped: line/consequence 640 characters, actor 64, deed/office 80, roster action 240. DOM updates are bounded by these roster/event budgets. Open deed states and focus are preserved for still-visible deed sequences, and roster-button focus survives refresh.
- Existing 10-second visibility/pause-aware live polling and optional stream are reused without adding fetches or timers.
- **Refreshed** is the successful public snapshot arrival age. **Progress observed** is the age of an actually increased public sequence in the same world with non-regressing cycle, observed by this page. First sample progress age is **unknown**. Repeated identical heads do not reset it and are labeled only **unchanged public head**, never healthy or quiescent by inference. Regressed, incomparable and malformed same-world heads retain the last comparable cycle/sequence high-water and progress timestamp, with **public head ordering unknown**. A later catch-up to that high-water is not new progress. This describes only observed public evidence, not a claim that the world has no private activity. Explicit projected freshness/status remains separately displayed. Stale evidence is labeled stale and cannot advance the progress clock.

## Test evidence

Assertion RED, 2026-11-30 15:24Z:

```sh
cd workers/noema
npx vitest run test/watch-follow-civilization.test.ts
```

The minimal behavior stub produced three actual assertion failures: missing unique public room resolution, missing bounded public deed result and refresh incorrectly resetting progress time. This was not an import or compilation failure. A later explicit MESSAGE sentinel also produced an assertion RED before its private-type guard was added.

Focused GREEN, 15:28Z: same behavior suite plus generated-HTML jsdom suite, 2 files / 5 assertions passed. Subsequent additions include keepNames serialization safety and stale progress assertions.

Final regression command:

```sh
cd workers/noema
npx vitest run test/watch*.test.ts --maxWorkers=4
npx tsc --noEmit
```

Final WATCH result at 15:30Z: **36 test files passed, 536 tests passed, 2 pre-existing tests skipped**, exit 0. `tsc` is deliberately invoked without `npm run types`, avoiding unrelated generated declaration changes. The first two typecheck attempts reached only the concurrently owned runtime test defect: `test/observation-identity-validation.test.ts:12` missing `available_actions`; its owner was notified. No baseline fixture or existing assertion was changed to obtain green. A 36-worker run passed all existing WATCH suites but a new DOM test exceeded its 5-second startup budget under resource contention; the new DOM suite now has a 20-second per-test budget, and the final suite uses four workers.

Follow-up assertion RED, 15:33Z: the new high-water test showed `(5,12)` incorrectly falling back to `(4,8)` after a regressed same-world read. At 15:34Z the new DOM assertion separately rejected the old inferred `(quiescent)` text on an identical public head. The repaired tracker holds the last comparable tuple through regression/incomparability/malformed coordinates, preserves its progress timestamp on catch-up, and reports ordering uncertainty without inventing health. Final follow-up regression at 15:35Z: `npx vitest run test/watch*.test.ts --maxWorkers=4` exited 0, **36 files passed, 537 tests passed, 2 pre-existing skipped**.

## Test-only loopback preview

Root-requested fixture: `workers/noema/test/watch-follow-preview.mjs`. It bundles the **actual current** `src/watch.ts` and dependencies in memory with esbuild, calls real `watchHtml`, and serves the repository's actual `public/assets/watch-stage.js`, `watch-room-stage.js` and `three-vendor.js`. It does not imitate the UI or contact a production backend. No production source, package command or generated bundle is changed by the preview script. The additional visible synthetic-fixture note is test chrome only.

```sh
# From the repository root, self-check routes/assets/fixture bounds:
cd workers/noema
node test/watch-follow-preview.mjs --check
# Start the preview, bound exclusively to IPv4 loopback:
node test/watch-follow-preview.mjs
# Optional port override:
WATCH_PREVIEW_PORT=8799 node test/watch-follow-preview.mjs
```

Validation at 15:39Z: `node test/watch-follow-preview.mjs --check` passed real candidate HTML, all three real JS assets, all 13 bounded scenarios, hidden-site omission, event/head consistency, HTTP failure and mutation refusal. `npx tsc --noEmit` completed with **no diagnostics, exit 0**, after using `URL` from `node:url` in the owned test. Assertions were preserved.

Default candidate page: `http://127.0.0.1:8798/watch/world?public=1`. This requested preview-only route aliases the actual `/watch` HTML, not a new production route or protocol. TEXT: append `&mode=text`. The bounded fixtures are `/v1/watch/live` and `/v1/watch/map`. Header `X-Noema-Preview: synthetic-test-only`, `world.synthetic-watch-preview`, explicit `TEST FIXTURE ONLY` world status and a visible bottom note distinguish every preview from a real live world. A static `freshness: live` value tests the existing presentation branch only, not backend liveness.

Change the **test fixture only**, without reloading the page, then activate its existing Refresh control:

```sh
curl 'http://127.0.0.1:8798/_fixture?case=duplicate'
```

Cases: `normal`, `duplicate`, `removed`, `hidden`, `stale`, `incident`, `quiet`, `advance`, `regress`, `catchup`, `incomparable`, `hostile`, `fail`. `normal`/`catchup` head is `(cycle=5, sequence=12)`, `advance` is `(5,13)`, `regress` is `(4,8)`, `incomparable` is `(6,11)`. `hidden` omits the hidden site's room, roster, events and outgoing references from remaining rooms. `hostile` provides literal markup and escaped entity sentinels. `fail` returns HTTP 503. The fixture has at most two rooms, three roster rows and two public events, no real credentials or private state. All non-GET requests return 405. No mutation backend or proxy exists. WebSocket upgrade intentionally closes so the actual candidate uses its existing HTTP fallback; browser qualification should record that expected local socket refusal separately from runtime page errors. External font requests from the unchanged real shell are not proxied.

### Explicit test-only environment flags

To qualify the real full-page fallback without `about:srcdoc` or altered product I/O, open:

`http://127.0.0.1:8798/watch/world?public=1&preview_no_webgl=1&preview_reduce_motion=1`

The preview inserts `#watch-preview-environment` at the start of `<head>`, before the actual product scripts. Only flags with value `1` enable an override. `preview_no_webgl=1` returns null for canvas `webgl`, `webgl2` and `experimental-webgl` contexts while preserving native 2D contexts. `preview_reduce_motion=1` makes the exact `(prefers-reduced-motion: reduce)` media query match, preserving the native media-query object/method binding and every other media query. Either flag can be used independently. Without the flags, no environment script is inserted. The visible synthetic marker remains.

No product code, location, fetch, WebSocket or public fixture response is overridden by these environment flags. The native route therefore keeps its normal public polling. Reset the test data to `/_fixture?case=normal` before qualification if a previous case left it unavailable. An already-running preview process must be restarted to load the changed fixture file. Root owns actual browser fallback/reduced-motion acceptance. The self-check covers all four flag combinations, native 2D and non-motion media-query preservation, pre-product insertion, and absence of I/O/location overrides. Assertion RED at 15:49Z rejected the missing explicit environment script before implementation. `node test/watch-follow-preview.mjs --check` then passed at 15:50Z, including the new environment checks and all existing assets/scenarios.

## Evidence-age repaint repair (independent finding 4742002824)

On 2026-11-30 at 16:16:51Z the actual embedded WATCH script failed a new DOM fake-clock assertion before the production edit: after pausing for 60 seconds the retained arrival/progress labels still read `0s ago`, rather than `60s ago`. Root authorized IMPLEMENT before the repair. The repair adds one bounded one-second timer that invokes only `renderProgress()` while the document is visible. It is independent of pause and pending transport. It does not fetch, advance `refreshedAt` or `progressAt`, rebuild the public roster/history/scene, or change poll/stream/privacy semantics.

At 16:17:58Z, `npx vitest run test/watch-follow-dom.test.ts test/watch-follow-civilization.test.ts` passed **9 tests across 2 files**, and chained `npx tsc --noEmit` exited 0 without diagnostics. Actual embedded-script checks verify paused 60-second ages, a further 60 seconds with pending transport and no extra requests, retained focused roster/history nodes, literal hostile markup, unchanged-head successful arrival resetting only arrival age, and advanced-head arrival resetting both ages. Existing removed/duplicate/hidden/stale public-inhabitant checks remain green. Broader regression at 16:18:15Z: `npx vitest run test/watch` passed **37 files, 544 tests, 2 existing skipped**, exit 0. Browser acceptance and fullguard remain root-owned.

## Browser handoff to root

Actual browser verification is owned by the root integrator and is not claimed by jsdom checks. Use current local candidate HTML, not production HTML, and fixture only the existing public endpoints:

- `/v1/watch/live`: `projection: "public"`, `world_id`, `cycle`, `sequence`, `freshness`, existing `rooms[]` with `room_id`, `name`, `public_player_labels`, and `agents[]` with `label`, `room_id`, `room_name`, `office`, `last_action`, `last_action_at`, `active`; `recent_events[]` with `sequence`, `actor_label`, `room_id`, `line`, `verb`, `consequence`.
- `/v1/watch/map`: existing map schema, unchanged. No new endpoint exists.
- Selectors: `#watch-live-agents button`, `#watch-follow-clear`, `#watch-following`, `#watch-summary`, `#watch-public-recent`, `#watch-history-scope`, `#watch-public-recent-list`, `#watch-public-recent-status`, `#watch-updated`.
- Desktop and 320 / 375 / 414 / 768px: Tab to an inhabitant, Enter and Space activate native button, select All/Followed with keyboard, open a deed with Enter/Space, refresh while its summary is focused, clear with Escape outside an open disclosure. Ensure no horizontal overflow and no extra interaction request.
- Reduced motion and WebGL failure: force canvas WebGL2 context unavailable and confirm TEXT has the same roster selection, history scope, detail semantics and clocks. No new spatial animation was introduced.
- Feed duplicate actors, hidden/removed actors, stale/incident and rejected HTTP reads. Expect no followed-location inference, stale history or private sentinel. Feed unchanged heads twice, then a higher sequence, then unchanged again. Arrival age must not be described as progress age.
- DOM automation verifies native semantics and focus but does not prove actual keyboard activation, screen-reader announcements, visual contrast, mobile layout or assistive-technology qualification.

Hallmark restrained component self-assessment: Philosophy 5, Hierarchy 4, Execution 4, Specificity 5, Restraint 5, Variety 4. Existing design system retained. Actual mobile/layout and AT acceptance remains with browser qualification, not a fabricated pass stamp.
