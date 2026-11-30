# Next

## Independent WATCH-only source candidate (2026-11-30 16:34Z)

- Operator requested continued independent slices while broader cross-repository review/decisions wait. Branch `feat/watch-civilization-follow` is based on freshly fetched main `e02f49ef0700e9bb731f0e1cdc24d1ec424c9bbf`. Existing accepted WATCH ADR0012 and runtime issue1006 own this public-only scope. It has no Draft identity, SDK, world writer or new exposure dependency.
- Executable WATCH bytes match the independently cleared broader candidate repair9f1f2b9 exactly, proven by cmp. This candidate still receives its own exact-source native, owning-guard, browser and fresh independent review qualification. Detailed scope/landing/rollback: `docs/qualification/watch-civilization-landing.md`. Original tests-first RED and actual browser limits are preserved in the adjacent source/browser reports.
- Exact independent source c7294a8 qualified with full native3203pass/22conditional skips, native typecheck and preview self-check PASS, owning Python612pass/46conditional skips. Actual independent loopback Brave TEXT/reduced-motion follow receipt16:41:23Z is recorded in the landing document. Exact head ee0cdd5 has successful build/Worker CI and independent no-major-issues receipt7285156886. GitHub refuses the authorized normal auto-merge path because repository auto-merge is disabled; formal review remains REVIEW_REQUIRED. No settings/protection bypass or direct merge substituted. Source remains OPEN for eligible review/operator landing. Current continuation changes documentation only, preserving reviewed executable source.
- Do not claim deployment from a source merge. No production command, migration, release, installation, service change or canary is authorized. Normal branch protection applies, with no review/check bypass. Real assistive-technology acceptance783/784 remains separate.
- PR1008 continues negotiated identity, read coalescing and accepted-mechanics campaigns. If this independent UI candidate actually lands, reconcile current main into1008 and verify identical WATCH content rather than applying duplicate edits. Contract acceptance and recovery/rollout gates remain unchanged.

## Historical handoff follows

The current hand-off: latest review verdict and the next work order. Whoever finishes a slice or a review overwrites this file. Read it at the start of a session.

## Lossless world storage recovery (#986, 2026-11-30)

- Production Worker remains `ab2fa321-7f17-4d7d-893e-4c6a0e52a0de`, source `c8fe418`. The earlier explicit #984/#985 review bypass and deployment were consumed by those changes, not this fix.
- The separately approved Supabase Micro resize and equivalent `service_role.work_mem=8192` correction are complete. Canonical head reads work, but the world remains at revision 55841 / sequence 106984. A fresh runtime tail showed five `save TOOBIG; no safe compaction available` errors. No Player or receipt deletion was authorized or performed.
- This branch prepares a lossless native structured-value snapshot tree, atomic manifest publication and old-generation cleanup. All retained-world identity reads, normal saves and allowed reseeding understand the format. Small legacy snapshots remain unchanged. See `docs/ops/world-snapshot-storage.md`.
- Tests-first handler RED was captured against unchanged `world-do.ts`: native-size-limited LOOK failed instead of persisting. The new handler test now proves oversized replay preservation and exact MOVE replay after restart. Corrupt chunks fail closed without replacing state. Existing storage-preservation tests remain unchanged.
- Validation: the final focused helper and handler run passed 15 tests, and TypeScript passed against restored checked-in declarations. The full CI-mode Worker suite passed 3206 tests with 22 existing skips before the last three helper-only regressions were added, and generated-type typecheck passed. The real Miniflare/workerd acceptance passed in 23 seconds: native 16/32 MiB puts raised `SQLITE_TOOBIG`, a transaction recovered after that rejection, and three 12,763,726 to 17,779,324-byte world fixtures saved as nine chunks each with complete players/trades/replay preservation across three disk-backed cold restarts. Injected manifest publication failure rolled back all new chunks and retained the previous world after a fourth cold restart. Replacing with a small legacy snapshot cleaned every chunk. The local backend accepted 128/129/256 changed-key transactions and did not enforce the remote legacy 128 KiB value limit, which is covered separately by native-size-capped handler tests. CI now runs the real runtime acceptance.
- Production deployment and any live state repair remain separately gated. After a chunk manifest exists, rollback must retain the chunk-aware reader and writer. Do not deploy an older legacy-only build as a rollback.

## PR985 local main integration (2026-11-30)

- Assigned worktree `noema-settle-timeout`, branch `fix/983-settle-transient-store`. Initial tracked state clean, pre-existing untracked `workers/noema/node_modules` preserved.
- Merged fetched `origin/main` `1d8b3f6` without rewriting history. One content conflict: `workers/noema/src/world-do.ts`, player-action failed-settlement recovery block.
- Resolution retains PR985's transient timeout/bodyless HTTP 5xx classifier and `SETTLEMENT_RETRY` response, while adopting main's `readWorldHead(..., { mode: "state" })` and explicit failed-read rollback/resync return. Failed reads are not treated as absent durable heads. Main's unrelated hydration, backoff, storage and materials changes are retained.
- Validation: targeted Vitest, eight files, 60 tests passed (transient-store, world-head-hydrate, settle-head, settlement-chain, storage-post-ack-failure, storage-resume-identity, storage-size-preservation, compaction-player-preservation-986). `npm run typecheck` passed. Generated declarations restored rather than committing tool-version churn.
- Local preparation was delegated without push or production authority. The root coordinator owns subsequent CI and the explicitly authorized review-bypass merge.
## Settlement recovery integration (2026-11-30)

- Operator explicitly authorized bypassing outstanding reviews on #984 and #985 at 08:15Z on 2026-11-30. This is a review bypass only, not permission to skip failing required checks or deploy production.
- #984 merged at 08:21:28Z as `fd4189a`, after both required checks passed on `38707a2`. Its command-side tempo failure path preserves #1001's `SETTLEMENT_RESYNC` HTTP 200 response and head-read retry alarm, alongside the contention batch rearm.
- #985 follows after #984. Production remains the separately gated 11-27 build until an explicit deploy instruction.

## Current state (2026-11-27)

- **Live production (`world.perihelion-reach-3`):** Worker `0d3f69a5-fb18-4062-93ed-5661e9f50427` (`deployed_at: 2026-11-27T14:25:29.225Z`, source `c13d58064a1ff0c1204984a094b6b9107369aab1`), verified live on `/version`, `/watch` (`watch-stage.js?v=3e1f1981119f`, `watch-room-stage.js?v=4163a1542398`, `three-vendor.js?v=73691b7e9de9`, 0 console/WebGL errors).
  - Pinned in `Noema#981` (`d643ece`, `spec-compat.json` `hosted_live.worker_version_id`) and synced in `Noema-Specs` `specs/current-state.v1.yaml`.
  - Official client pin remains `noema-client==0.1.24` (locked by PSR-1 criteria in `Noema-Specs#383`).
- **Recently shipped to `main` and live:**
  - `#980` (`c13d580`): WATCH Pass 5B — zero-rebuild incremental Overview reconciliation (`topoSig` vs `syncSiteDynamic` / `syncSiteTokens`) and macro activity cues (newest-first deed verb rings + `···` speech pips documented in `STAGE_KEY`).
  - `#979` (`76b5d76`): WATCH Pass 5A — Room View `Focus / All / Clean` label hierarchy (`L` shortcut + `44px` controls, `visibility:hidden` in Clean mode), clickable `1 Iso / 2 Low / 3 Top` camera pills, turned `LatheGeometry` hero silhouettes, and chiaroscuro hearth modulation (`0` vendor bytes added).
  - `#975` (`1249c0b`) & `#977` (`96a1cb6`): WATCH Pass 4A–4D (`Noema-Specs#477` D8) — procedural PMREM nocturnal IBL, Sobel normal/roughness PBR across 5 district presets, Fresnel rim hooks, instanced geometry, draped `TubeGeometry` cables, 6 role-matched articulated automaton rigs, Overview→Room `diveTo()`, SVG speech leader stems, tapered volumetric shafts, edge-clamped labels, and compact medium-viewport Room bar.
  - `#938` (`01520f6`): WATCH optional local-only spectator predictions (D6 item 9), preserving selected site across polls and ignoring retained `public_pulses`.
  - `#972` (`7766771`): Code mode (`codemode/`) and agent workflow/triage/ADRs/runbooks as checked state machines (`.agents/machine.py` + `.agents/docs.py`, synced byte-identical across all 4 repos: `Noema`, `Noema-Specs`, `Noema-Orin`, `noema-client`).
- **Closed / deferred PRs:**
  - `#937` (draft x402 monetization plan): archived/closed with deferral comment (`external_crypto_economy: DEFERRED`, post-PSR-1).
- **Known minor UI observation:**
  - `#watch-room-select` still shows a native triangle beside the custom cyan chevron in Linux Chromium webviews (cosmetic only; functionality unaffected).
- **Human-gated items (cannot be closed by automation alone):**
  - **PSR-1 / PSR-2 (`Noema-Specs#383`, `#421`–`#423`):** Tier-3 external operator enrollment receipt + Steward sign-off on redacted study pack.
  - **R4 (`#733`, `#775`, `#777`–`#785`):** Real assistive technology checks (Safari + VoiceOver, Windows + NVDA, iPhone + VoiceOver) and isolated hosted acceptance remain open.

## Current #881 integration work order (2026-11-12)

- Owner approved only current-main integration/readiness under conditional previews-OFF plus fresh pre/post inventory assurance. It supersedes #881's older absolute no-create readiness condition, not other holds or provider/resource/deploy/acceptance gates.
- Owned integration branch `integrate/881-main-20261112`: merge d7473e0a5879cd92eaed7b1d35becfb042ead0b2 combines cleared b95cbff with main a3ff91eed600f176baf5b7a23601cb299f22b6cb without conflicts. Product source and seven-case probe bytes remain exactly cleared. Seven fallback cases and native typecheck passed on d7473e0; declarations restored.
- Complete combined-head Worker validation, deterministic graph, independent Standards/Spec reviews and exact-head GitHub CI must be verified before readiness. Follow PR #881's exact-head ledger for current results; do not carry old full-suite counts as a new run. Publication remains conditional on fresh OFF/inventory checks, with stop/report on drift. This assurance is not exhaustive backend proof.
- Normal protected landing needs eligible independent current-head approval and required green checks. No admin bypass or setting change is authorized. Queueing remains disabled; immediate all-green protected merge is a separate capability.
- Preserve #733 OPEN, #851 draft, #882 unmerged and #777 frozen/source0. No new semantics, hosted campaign, provider resources, deployment or acceptance promotion.

## WATCH slice (2026-11-13): measured accessibility fixes, refs #783

- **Measured:** axe-core 4.14.0, the version `main` pins, ran in Chrome 157 headless against live `/watch` (Worker `cf01c793`) at 1440×900 and 375×812, with the 3D stage mounted and 10 labels.
- **Found:** `button-name` ×2. The follow buttons are `[hidden]` but rendered, because `.btn` display beat `hidden`. Live lacks #863's labels.
- **Found:** `color-contrast` ×8 on desktop. Older Recently rows used `opacity:.58`: facts 4.12:1, meta 3.29:1.
- **Found:** `label-content-name-mismatch` ×1. The brand's name "NOEMA home" left out the visible "Perihelion Reach".
- **Found (needs review):** an `aria-label` on the role-less World plate.
- **Fix:**
  - a global `[hidden]{display:none!important}`;
  - quiet rows dim by text colour (`--muted` / `--faint`, both at least 4.5:1 on the world surface);
  - the brand label is "NOEMA Perihelion Reach, home";
  - the World plate is `role="group"`.
- **Checks:**
  - The new tests in `watch-measured-a11y.test.ts` fail before the fix.
  - The full suite passes.
  - The live page re-audited with the patch injected shows 0 violations at both sizes.
- **Live:** merged as #885 and deployed from `main` at `f98145e` as Worker `9b1a46e0-afbc-494e-ad4d-5d8743aa935c`, pinned by #886.
  - Checked after the deploy on 2026-11-13: axe reports 0 violations at 1440×900 and 375×812, with the stage mounted and 10 labels.
  - A plain page load logs no console errors.
- **#881 is live too.** It was on `main`, and the owner explicitly chose to deploy it with this slice (2026-11-13), overriding the "no deployment" line in the #881 work order above. Its Agent observation change (`players_here` only from a valid retained room) was not exercised on the hosted site.
- **Canvas contrast, measured (2026-11-13):** axe marks stage text "needs review" (`imgNode`) because it can't sample WebGL.
  - **Method:** in headless Chrome against live `/watch`, hide the overlays, photograph the canvas, and composite each text run's own backgrounds over every pixel behind it.
  - **Labels pass everywhere:** 11.8:1 or better at 1440×900 and 375×812. Their 88% `--void` chip (#773) holds 8.1:1 even over the brightest pixel the scene draws.
  - **Compass "N" and help line failed:** they had no chip. They passed only over the empty void (7.55:1). With the camera panned so the active plate sits behind the help line, it fell to 2.95:1 (10th percentile), 1.02:1 at worst.
  - **Fix:** both get the same chip. With the patch injected into the same panned view, the help line measures 7.03:1 (10th percentile) and 5.98:1 at worst. Tests require every canvas overlay to carry the chip, with ink, muted, faint and social text at 4.5:1 or better even over a white pixel.
- **Mobile nav, found in the same audit:**
  - **Defect:** at 375px, on every page, the nav was 399px wide and never scrolled. `.top` wrapped, and a multi-line flex line takes its widest item's size. "Study" ran 8px past the screen under the fade.
  - **Fix:**
    - `.top` is single-line on mobile;
    - the fade sits only in the end padding.
  - **Measured with the patch:** the nav is exactly the screen width at 320, 375, 414 and 700px, it scrolls where needed, and "Study" is fully opaque once scrolled to.
- **Live:** both fixes merged as #888 and deployed from `main` at `06069b9` as Worker `b91f4468-d5a7-4956-b118-31ac70f47c07`, pinned by #889.
  - **Stage, checked live after the deploy (2026-11-14), nothing injected:**
    - the same pan puts the help line at 7.03:1 (10th percentile) and 5.98:1 at worst;
    - labels are at 12.87:1 or better;
    - axe reports 0 violations at 1440×900 and 375×812.
  - **Mobile nav:** fixed on `/manifesto`, `/watch`, `/connect`, `/study`, `/privacy` and the 404 page.
  - **Not on the home page:** its `hero-bleed` header re-wraps at ≤760px with a more specific selector (`body.hero-bleed .top`), so the nav stayed 399px wide.
  - **Home page fix:** a ≤700px rule after that block keeps it single-line. Wrapping still applies at 701–760px, where the header is a row.
  - **Home page fix, measured with the patch:** the nav is the screen width at 320 to 700px, and the 740px header stays one row.
  - **Home page fix, live:** merged as #890 and deployed from `main` at `bf6b12c` as Worker `5205b357-0836-46f9-995f-dfd69fcc6587`, pinned by #891.
    - Checked after the deploy (2026-11-14), with nothing injected, on `/`, `/manifesto`, `/watch`, `/connect`, `/study`, `/privacy` and the 404 page, at 320 and 375px.
    - On every one, the nav is the screen width and the page does not overflow. "Study" is fully opaque once scrolled to.
    - At 740px the home header still wraps as one row.
- **Still open:** real assistive technology, namely Safari with VoiceOver, NVDA and iPhone.

## Historical local slice (2026-11-11): #793 fallback-presence repair

- Branch: `fix/793-fallback-presence-20261111`. Initial reviewed base `88e111c5d9fc83203a7f414b0af2dade07cf2bec` and candidate `60f3dca`; current base after external #863 is `c2ce9d08650b37cb6ee62f45279aa56eb999261c`, clean local integration `2fa72dc00616abae4e2de874cd38bad1066bc20f`. Product source/test blobs remain exactly reviewed; graph/docs are refreshed for the new base.
- Scope and requirement-to-assertion map: [PRESENCE-FALLBACK-793-LOCAL-REPAIR.md](../PRESENCE-FALLBACK-793-LOCAL-REPAIR.md). The owner authorized this local repair and validation, not a hosted campaign or review-rule bypass.
- Product delta: reuse the existing valid retained observer-room predicate for `players_here`, preserving useful fallback display and independent own-roster/office/action entitlements.
- Verified local evidence: actual RED1pass/6intendedfailures, GREEN7pass, exact-source reversal1pass/6failures, restoredGREEN7pass; affected60pass/0fail/0pending with all53inherited cases preserved.
- Complete local validation: built-asset Worker2,811pass/0fail/0pending across302files; generated declarations typecheck0, exact committed declaration restoration and separate tsc0; wiring-only graph build/check and repeat hash equality; all11new-test incident edges audited and38other graph-delta source paths proven unchanged/already absent at base; post-graph affected60pass. Full execution preserved every earlier2,797registration; seven cases were added by already-landed concurrent work and seven by this repair. Raw receipts are local operator evidence, not hosted acceptance.
- Current-base combined checks after #863: owned new-lockfile npm-ci cohort; built-asset Worker2,813pass/303files/0failed/pending, all2,811prior identities retained; generated/committed types0; wiring repeat/freshness0 with11incidentedges and40other source paths audited; post-graph affected60pass. Earlier2811run and CI at60f3dca are historical for base sync, not refreshed-head CI.
- Publication/landing gates: independent Standards and Spec integration follow-through, exact committed-byte rechecks, exact-head GitHub CI and eligible code-owner approval. Runtime repository auto-merge is disabled and was not changed. This local source snapshot is unmerged, and #793/#733 remain OPEN. Never infer GitHub approval from local review or owner implementation approval. No deployment or settings change is authorized.

## Previous slice (2026-11-11): WATCH is one 3D Chamber stage, live

- **Spec:** Noema-Specs [`specify/watch-single-3d-stage.md`](https://github.com/Zero-State-LLC/Noema-Specs/blob/main/specify/watch-single-3d-stage.md), decisions D1–D5 (Specs #392). D3 was amended at implementation (Specs #393): the view choice lasts for one visit; public `/watch` neither reads nor writes `noema.watch.mode`; Low noise is the lasting text-only preference.
- **Runtime:**
  - #867: the stage behind `?mode=3d`.
  - #869: map bands and world health on the stage.
  - #872: the stage is the default, and the TEXT / PIXEL / MAP rail and the MAP WebGL chunk are retired.
  - #876: the chunk URL carries a content-hash version (`/assets/watch-stage.js?v=<sha256[0:12]>`, written by `npm run build:watch-stage`).
  - #875: the public text-only Phosphor bootstrap neither reads nor writes `noema.watch.mode`, which now belongs only to Admin Watch's TEXT / PIXEL choice. The privacy notice says so, effective 2026-11-11. The owner delegated the review and the date.
- **Live:** Worker `cf01c793-5e9e-433f-bd05-a4ed9f4ead45`, pinned on `main` by #879. Checked on 2026-11-11:
  - `/privacy` shows "Effective date: 2026-11-11" and the new `noema.watch.mode` line.
  - `/watch` requests `watch-stage.js?v=b6f0ac8221af`, and the served file hashes to the same value.
  - In a browser with `noema.watch.mode` preset to `pixel`, running `/watch`'s inline scripts made no read or write of the key.
  - The stage mounts with 10 site labels, and the console shows no errors.

**Verdict:** shipped. Every runtime PR merged with green `build` and `Worker regression`. #855, #875, #876, #877, #878 and #879 were admin-merged at the owner's explicit instruction. The merged WATCH branches are deleted.

## Next work order

1. **Not verified:** the stage under Safari with VoiceOver, Windows with NVDA, and iPhone with VoiceOver. Only desktop Chromium was checked.
2. **CI note:** during the 2026-11-11 GitHub Actions outage, runs queued between 20:25 and 20:41 UTC were orphaned and never started. If a PR's checks stay "expected" after an outage, close and reopen it to start a fresh run.
3. **Other lane, do not touch:** the MUD next-ten work in [`docs/MUD-NEXT-TEN-EXECUTION-20261111.md`](../MUD-NEXT-TEN-EXECUTION-20261111.md) has its own coordinator and owned files.
