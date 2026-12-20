# Worker verification handoff · 2026-12-12

**OBSERVED** · The [hosted command map](../../workers/noema/COMMANDS.md) describes the action handlers and acknowledgement reducer. The [compatibility manifest](../../spec-compat.json) distinguishes deployed pins from CI inputs. Earlier release receipts below describe their dated environments only.

## WATCH ordering and access

The public reader uses the same cycle and sequence comparison for HTTP and streaming updates. A response behind either counter in the same world makes the current projection unavailable until a comparable snapshot arrives. A repeated head may refresh presence. A live head with valid counters starts a separate history when the world changes. Until reload, replies from previously viewed worlds are ignored. A non-public frame clears the display without rendering its fields.

The unranked compatibility feed shows newer events first. Repeated copies of the same public event appear once. Ambient pulses use their own IDs even when they share a sequence with a world event. The curated narrative keeps its supplied ranking. The Recently list supports keyboard scrolling, and each Follow button includes its visible site and deed in its native accessible name. The action is described separately. Banner text stays opaque throughout the border transition. Run the WATCH DOM and stream checks from `workers/noema` with `npx vitest run test/watch-follow-dom.test.ts test/watch-live.test.ts`. A local browser run does not publish the Worker.

## Isolated Worker results

**OBSERVED** · Run `python scripts/chamber_summary.py` to compare the [matrix](../../workers/noema/test/conformance/hosted-matrix.json) with the compatibility manifest. For a reviewed change, `--write` regenerates counts, owners and reasons from the matrix. To check an executed Worker suite, set `NOEMA_VITEST_JUNIT` to an absolute path for Vitest and run `python scripts/chamber_summary.py --junit "$NOEMA_VITEST_JUNIT"` from the repository root.

**OBSERVED** · [Worker CI](../../.github/workflows/ci.yml) uses the same report for the expected-skip check and [behavioral evidence](../../scripts/chamber_summary.py). A declared pass needs at least one distinct result from its named file. Unnumbered setup checks contribute no behavioral IDs. A pending or excluded ID cannot supply a passing result. The [offline cases](../../tests/test_c14_c16_c17.py) cover Compose deployment, backup and restore, and upgrade pins. The hosted matrix retains those exclusions.

## Recovery and replay


**OBSERVED** · The [delayed receipt comparison](../../workers/noema/COMMANDS.md#delayed-command-receipts) follows a lost commit reply, a second Player’s write and object eviction. The PostgreSQL and workerd CI job reports `delayedRetry` for each storage mode. From workers/noema, run `node_modules/.bin/vitest run test/delayed-receipt.test.ts` for the local comparison tests. The isolated database job supplies the integration evidence.

**OBSERVED** · The [alarm transition table](../../workers/noema/COMMANDS.md#admitted-actions-and-alarms) covers loading an empty alarm slot, ordinary activity, verified recovery and head-read retry. From workers/noema, run `node_modules/.bin/vitest run test/tempo-alarm-plan.test.ts test/tempo-lifecycle.test.ts test/civilization-lifecycle-policy.test.ts` to check the clock, the two-Player model and the existing failure cases. The new tests use the isolated Gateway and controlled storage. The original hold proposal remains historical.

**OBSERVED** · The [PSR-2 checkpoint table](../../workers/noema/COMMANDS.md#psr-2-checkpoint-preparation) describes how the Lab and Compiler derive the same source digest before replay. From workers/noema, run `node_modules/.bin/vitest run test/psr2-checkpoint.test.ts` to compare fresh and supplied checkpoints, including Deep Time and a later base world. No production world is required.

## Historical handoffs

## NEXT: Packaged V1 RC deployed (af32ebd8) & live specs_git alignment — 2026-12-06

Packaged V1 RC (#1154, `69022ed9`) was deployed via `deploy-worker-pin-pr.yml` (run `47751979462`) as live Worker `af32ebd8-7b13-4a88-8b5a-807c33fb0673` on `world.perihelion-reach-3` (`ACTIVE`/`HEALTHY`, zero reset). Pin PR #1155 (`8fadb0f2`) is merged, and `Noema-Specs#523` (`9ab9887`) is synced.

- **Specs alignment (this PR).** Advances both `spec-compat.json` `hosted_live.specs_git` and `specs.commit` to `9ab9887a3732b7d7ae6dc6d298787ed7575b44bf` (which includes `RFC-0150` and `specs/appearance.v1.schema.json`) so the next `deploy-worker-pin-pr.yml` dispatch bakes `SPECS_GIT=9ab9887a3732b7d7ae6dc6d298787ed7575b44bf` into live `GET /version`. `hosted_live.worker_version_id` stays `af32ebd8-7b13-4a88-8b5a-807c33fb0673`.
- **Residual items.**
  - `#1153`: awaiting 1 GitHub UI approval click.
  - Physical Orin `0.3.5 → 0.3.6`: queued after `#355` 24h soak (`2026-12-07 17:06 PST`).
  - External validation `#421–#423`: `BLOCKED`.

---

# NEXT: Home's map hero, the round-2 fixes and Connect's waiting row live — 2026-12-06

The owner said yes to deploying three PRs together: #1140 (`e6de51bf`), #1142 (`79cc8a1b`) and #1143 (`24982b65`). Run 47711287122 deployed them as Worker `ef774dbb-3b51-4ed2-b62f-b6946c81bf67` at 2026-12-06T22:39:42Z. `/ready` reports ACTIVE/HEALTHY. The pin is #1144 (`bc143441`). Rollback target: Worker `33e27b6f-efde-4e59-bd01-441d38c3c5b5`.

- **Live checks** (production, in headless Chrome, with its own WATCH record; before means Worker `33e27b6f`, measured the same way):
  - **Home.** "The Reach now" was in the first screen at all 7 widths checked: its top is at 259 px at 1440 px, where it was at 1041 px. On a 390 px phone the whole map fits (358 px); before, a 736 px frame cut 8 names off at the screen's edge. No labels overlap at any width checked. The email field sits below the lists. [Evidence](../redesign/evidence/2026-12-06/home-map-hero/README.md#production-worker-ef774dbb-after-the-deploy).
  - **Connect.** With no code pending, Look up is the primary button and a line says when Approve opens. A pending code makes Approve primary. [Evidence](../redesign/evidence/2026-12-06/connect-approve-waiting/README.md#production-worker-ef774dbb-after-the-deploy).
  - **Round-2 fixes.** [Evidence](../redesign/evidence/2026-12-06/s8-round2-fixes/README.md#production-worker-ef774dbb-after-the-deploy).
    - The economy note's eyebrow takes 2 lines at 390 px, where it took 3.
    - The whitepaper hides its in-text Contents beside the sections list, and the list's last entry clears the fade.
    - Study's counts line is 10.5 px on phones, where it was 7.2 px.
  - axe 0 violations at 390 and 1440 px on Home, Connect, the whitepaper, the economy note and Study. No sideways overflow, no console errors.
- **Lighthouse after the deploy** (run 47711465692):
  - Home 98, LCP 2,055 ms, CLS 0, 131 KiB (97 and 2,211 ms before).
  - Home's first run got the door, with the painting as its LCP element (2,734 ms). The runner's Cloudflare data centre held no copy of the record under 10 minutes old, and the world did not answer within 1.2 s, so Home served the door. Runs 2 and 3 got the map hero, with the hero's words as the LCP element. This is the case the unanswered hour-long copy would make rarer.
  - The other six pages score 98–99, with no failures. The whitepaper is 98 (133 KiB) and the economy note 98 (114 KiB), the first time either has been measured.
- **Open.**
  - Specs #514 (Home's first paint) waits for the owner's review.
  - The hour-long stale copy, which would make the door rarer, is unanswered.
  - The owner-only items are unchanged.

---

# NEXT: Home's map hero built — 2026-12-06

Branch `feat/home-map-hero`. The owner said yes to S8 round 2's questions 1 and 2 ([scorecard](../redesign/scorecard.md#after-round-2)). Not deployed yet: the owner said yes to deploying it with #1140 and #1143.

- **Home's first screen.** "The Reach now", the labelled live map, sits beside the words, with the NOW card under them. It replaces the faint graph behind the headline, and is drawn once instead of twice. Its head carries the cycle, the sequence and the LIVE mark. The residents, sites and organisations follow. The email field comes last, under "Sign in to watch". The door (no record at hand) is unchanged.
- **Widths.** Two columns from 1280 px up. From 961 to 1279 px the map sits under the words and the NOW card. At 960 px and below there is one column: words, map, NOW card.
- **Phones.** The whole map fits the width, which replaces the frame that scrolled sideways. Resident names are left off the map at 760 px and below, and site names at 600 px and below; the lists below carry both.
- **Checks.**
  - The new tests in `home-portrait.test.ts` failed first. They cover the hero's order, no gate in the hero, the stacked resident names' spacing, the named site links and the phone CSS.
  - The full Worker suite: 4,007 passed, 3 skipped, 1 failed. The failure was the PSR-1 dry-run test, which timed out at its own 30 s under load; it passes alone in 16 s.
  - Typecheck is clean, and the ADR-014 guard has no findings.
  - In Chrome from 320 to 2560 px, rendered from production's record: no overflow, no overlapping or cut-off labels, axe 0 violations, no console errors.
  - [Evidence](../redesign/evidence/2026-12-06/home-map-hero/README.md).
- **Specs.** HOSTED-FIRST-ENTRY lists the email form in the door's required first paint. The Noema-Specs amendment to it and to VISUAL-DESIGN §10.1.1 changes a requirement, so it waits for the owner's review before merging.
- **Open.**
  - The hour-long stale copy that would make the door rarer: the owner has not answered it.
  - The owner-only items are unchanged.

---

# NEXT: Connect's approve row reads as waiting — 2026-12-06

Branch `fix/connect-approve-waiting`. This is the S8 round-2 defect that all six reviewers named: Connect's disabled "Sign in to approve" looked broken ([scorecard](../redesign/scorecard.md#defects-checked-round-2)). Not deployed; it goes with the next deploy the owner approves.

- **Before a looked-up code is pending,** Look up is the primary button. A line under the row says "Look up the code first. Approve opens while its status is pending." Approve stays in the page, disabled, as the honesty tests require.
- **Once the code is pending,** Approve becomes the primary button and the line goes away.
- **A race, fixed.** Typing the code's eighth character and then clicking Look up started two lookups, which listed the code's details twice. Now only the latest lookup renders.
- **Checks.**
  - Two new tests in `connect-approve-status.test.ts` failed first.
  - All 23 test files that render Connect pass, 416 tests.
  - In Chrome at 390 and 1440 px: axe 0 violations, no overflow, no console errors.
  - [Evidence](../redesign/evidence/2026-12-06/connect-approve-waiting/README.md).

---

# NEXT: S8 round 2 scored 6.4; its fixes ready — 2026-12-06

Branch `fix/s8-round2`. [Scorecard](../redesign/scorecard.md). Three fresh reviewers (Claude Sonnet 5.5) scored production (Worker `33e27b6f`) 6.2, 6.6 and 6.3, up from 6.1. Decision 21's two rounds are done. Home served its live first screen on all 6 captures. The lab checks are clean: 35 renders from 320 to 2560 px with no overflow or console errors, and axe 0 violations in 14 renders.

- **What moved.** Dynamism +1.1, since the reviewers saw the live record this time. Assets −1.0, since drawn art replaced the last pictures. Mobile −0.5, since the phone map reads as clipped.
- **Fixed on this branch** (not deployed; deploying needs the owner's OK):
  - The whitepaper's sections list fades at its foot. The in-text Contents, the same 26 sections, is hidden beside it, and kept below 1200 px and in print.
  - The economy note's eyebrow wraps as text: two lines at 390 px, where it had broken into three columns.
  - Study's counts line is 10.5 px on phones (7.2 px before). The caption is left out there to make room. The caption and compass are 6.2:1 (3.5:1 and 2.0:1 before).
- **Checks.** New tests in `whitepaper.test.ts` and `page-art.test.ts` failed first. The full Worker suite: 4,005 passed, 3 skipped, 1 failed. The failure was the PSR-2 dry-run test, whose `spawnSync python3` timed out under load; it passes alone. Typecheck is clean, and the ADR-014 guard has no findings. In Chrome: no overflow, axe 0 violations, no console errors. [Evidence](../redesign/evidence/2026-12-06/s8-round2-fixes/README.md).
- **Owner questions** (the scorecard has the detail):
  1. Home's first screen. *Recommended:* make "The Reach now", labelled and live, the hero, with the NOW card beside it. It replaces the faint constellation, which is the lever all three reviewers named. Keep the door rare with an hour's labelled-stale copy.
  2. The phone map. *Recommended:* fit it to the phone's width instead of the sideways-scrolling frame.
  3. Deploy these fixes.
- **Open.** The owner-only items are unchanged.

---

# NEXT: Study's art and the S8 round-1 fixes live — 2026-12-06

#1133 (`50a2b191`) and #1136 (`3b97beea`) were deployed together with the owner's OK by run 47705013774 as Worker `33e27b6f-efde-4e59-bd01-441d38c3c5b5` at 2026-12-06T21:39:34Z. `/ready` reports ACTIVE/HEALTHY. Pin #1137 (`fb3787bc`). Rollback target: Worker `c1af2239-0886-447c-bfae-e5b3fd1e5993`.

- **Live checks (production, in Chrome, with its own WATCH record).**
  - Study's figure is the still route graph with `data-sites`, and no image. Its site names are drawn at 11.5 px at 1440 and 834 px and left out at 390 px.
  - Both whitepaper pages show the sections list from 1200 px up. It stays in view as the page scrolls. Its links land 16 px below the top.
  - All seven pages link to `/whitepaper` from the footer.
  - No sideways overflow, no console errors. axe 0 violations on Study, the whitepaper and the economy note at 390 and 1440 px.
  - [Evidence](../redesign/evidence/2026-12-06/s8-fixes/README.md#production-worker-33e27b6f-after-the-deploy).
- **Lighthouse after the deploy** (run 47705271529):
  - Study 98, LCP 2,074 ms, CLS 0.023, 133 KiB (138 KiB before).
  - The other four pages 97–99. No failures.
- **Open.**
  - S8 round 2 on this Worker, with Home's live first screen checked before capture.
  - #1134 (the whitepaper pages in Lighthouse).
  - The owner's question on Home's first screen ([scorecard](../redesign/scorecard.md)).
  - The owner-only items are unchanged.

---

# NEXT: S8 round-1 fixes ready — 2026-12-06

Branch `feat/s8-round1-fixes`. Not deployed: deploying it, and #1133 with it, needs the owner's OK.

- **Study's figure.** The live trace sizes its text for the width the figure is shown at: site names 11.5 px at 1440 px (6.6 px in round 1). Below 520 px the names are left out, since nothing that fits is readable there and the Public Now card says the same in text. The trace redraws when the figure's width changes by more than 40 px.
- **The whitepaper pages.** A sticky sections list beside the text from 1200 px up, filling the empty right side round 1 found. The economy note, with only 3 sections, lists its subsections too. The in-page contents list loses its bullets and runs in two columns. The list is never printed, so the PDF is unchanged.
- **Footer.** Every page links to `/whitepaper`. Only Manifesto did before; the five tabs stay.
- **Checks.** New tests in `page-art.test.ts` and `whitepaper.test.ts` failed first. The full Worker suite: 4,003 passed, 3 skipped, 1 failed. The failure was the PSR-1 dry-run test, timing out at load average about 100; it passes alone. Typecheck is clean; the ADR-014 guard has no findings. In Chrome from 320 to 2560 px: no overflow, axe 0 violations, no console errors. [Evidence](../redesign/evidence/2026-12-06/s8-fixes/README.md).
- **Open.**
  - The owner's OK to deploy this together with #1133, then S8 round 2.
  - The owner's question on Home's first screen ([scorecard](../redesign/scorecard.md)).

---

# NEXT: S8 round 1 scored 6.1; fixes before round 2 — 2026-12-06

[Scorecard](../redesign/scorecard.md). Three fresh reviewers (Claude Sonnet 5.5) scored production (Worker `c1af2239`) 5.8, 6.4 and 6.2. The lab checks are clean: 35 renders from 320 to 2560 px with no overflow or console errors, axe 0 violations in 14 renders, Lighthouse 97–99.

- **This round's capture was flawed.** The sweep got Home's door (the fallback without a world record), so no reviewer saw the live portrait. Round 2 checks which Home it got before capturing.
- **Study's route-graph art** (#1133) is merged as `50a2b191`. It is not deployed: deploying it needs the owner's OK.
- **Fixes before round 2:**
  - Study's figure labels are 6.6 px at 1440 px; make them readable.
  - Contents beside the whitepaper pages at wide widths.
  - A whitepaper link in the footer.
  - #1134 adds the whitepaper pages to the Lighthouse workflow.
- **Owner questions:**
  1. Deploy #1133.
  2. Home's first screen. *Recommended:* keep the route graph (decision 18) and keep the record copy for up to an hour, labelled stale, so the door is rare. Do not bring back the painting the reviewers asked for.
- **Open.** Round 2 after the fixes deploy. The owner-only items are unchanged.

---

# NEXT: Study's route-graph art (S4, last page) ready — 2026-12-06

Branch `feat/study-art`. The owner approved this slice in the combined review (question 5). Not deployed: deploying it needs the owner's OK.

- **What changed.** Study's figure was a raster picture (`study-traces`, its page's largest paint) under the live trace. Its still frame is now the Reach's route graph, drawn on the server by `src/page-art.ts` with Home's layout scaled into the trace's 800 × 450 box. The figure carries each site's place (`data-sites`), and the live trace uses those places when it knows every room in the record, so the still and the trace agree and the crossfade keeps every dot in place. When the record has rooms the map does not know, the trace keeps its own layout. Low noise hides the trace and keeps the still.
- **Budget.** The page stays under its 64 KiB ceiling: 62,862 B (64,232 B on main). The still adds about 1.5 KB; the inline script is sent without its indentation (about 3.5 KB saved). `site-budgets.test.ts` no longer lists Study among the pages whose largest paint is an image, since it has none. The `study-traces` files stay in `public/assets/`, unserved.
- **Checks.** `test/page-art.test.ts` (4 new tests, including a JSDOM run of the real script that fails if the trace ignores the still's places). 16 test files that render Study or share its shell: all pass (two needed `--testTimeout=60000` at load average 90–120). Typecheck is clean; the ADR-014 guard has no findings. In Chrome at 390 and 1440 px with production's WATCH record: 29 of the trace's 38 circles sit on the still's dots, axe 0 violations, no overflow, no console errors, no image requests. [Evidence](../redesign/evidence/2026-12-06/study-art/README.md).
- **Open.** The owner's OK to merge and deploy. Then S8. The owner-only items are unchanged.

---

# NEXT: Study and whitepaper 0.3 live — 2026-12-06

#1116 (`50c17461`) and #1118 (`e1777700`) were deployed together with the owner's OK (question 6 of the combined review) by run 47698752656 as Worker `c1af2239-0886-447c-bfae-e5b3fd1e5993` at 2026-12-06T20:39:09Z. `/ready` reports ACTIVE/HEALTHY. Pin #1128 (`f32393fb`). Rollback target: Worker `d1536731-cda8-437f-9504-3b78702f6e76`.

- **Before the merge.** Codex found the PDF's links pointed at the temporary file Chrome printed from (`file:///…`). Fixed in #1118 before the merge (`d6e3fea0`): the build rewrites links to `https://noema.guru`, and a test reads every link in the PDF (more than 10, all `https://`). The PDF was rebuilt (38 pages).
- **Live checks (production, after the deploy).**
  - `/study`: 200, 64,872 B, one h1. It carries "Hosted STUDY is BLOCKED", "Completed gates in this campaign: none", the ADR-014 finding, and the research contact. The live trace draws in the browser.
  - `/whitepaper`: 200, 118,291 B, Working Edition 0.3 from Noema-Specs `1a827d6`, 27 sections, 12 tables, no broken anchors. `/whitepaper/economy`: 200, 46,626 B, links back.
  - The PDF (834,268 B) and the Word file (46,478 B) served match the repo byte for byte (SHA-256 `35101d07…` and `42ce85f3…`).
  - `/NOEMA-Comprehensive-Whitepaper.docx` returns 301 to `/whitepaper`. Manifesto's whitepaper button goes to `/whitepaper`.
  - The sitemap lists both whitepaper pages and still leaves `/study` out (the choice of 2026-12-05: STUDY is BLOCKED). `/llms.txt` lists both pages.
  - In the browser at 390 and 1440 px: no sideways overflow and no console errors.
  - Lighthouse after the deploy (run 47698978328): Study 98 (98 before), LCP 2,003 ms (2,067 ms), CLS 0.023 (0.047), 138 KiB (136 KiB). The other pages are 97–99 with LCP 2.0–2.4 s, as before. No failures. The workflow does not cover `/whitepaper` yet.
- **Open.** Study's route-graph art (question 5), as its own slice and PR. Then S8. The owner-only items are unchanged.

---

# NEXT: combined owner review of Study (#1116) and whitepaper 0.3 (#1118): approved — 2026-12-06

**Verdict: the owner accepted all six recommendations below on 2026-12-06.** Both PRs leave draft, merge once their required checks are green, and deploy once; Study's route-graph art follows as its own slice.

Decision 20: one owner review covers both, then one deploy publishes both. Both drafts are rebased on main `8a9bcdb8` and pass their checks: Study 14 test files (414 tests) and whitepaper 8 files (163 tests); typecheck clean; ADR-014 guard 0 findings. Noema-Specs `main` is still `1a827d6`, the commit both were built from.

- **What to read.**
  - Study: [full-page screenshots](../redesign/evidence/2026-12-06/study/README.md) at 390 and 1440 px. Browser axe with contrast: 0 violations at both widths; no overflow; no console errors.
  - Whitepaper 0.3: the PDF in #1118 (`workers/noema/public/NOEMA-Whitepaper-0.3.pdf`, 38 pages), or the Markdown at Noema-Specs `1a827d6` (`docs/whitepaper/NOEMA-WHITEPAPER.md`). Its "About this edition" lists what changed from 0.2.
- **Questions for the owner**, each with the recommended answer:
  1. Publish the Study copy as written, including "Hosted STUDY is BLOCKED", "Completed gates in this campaign: none", the ADR-014 finding that parts of the old Python research spine were mocked, and the existing footer address as the research contact. *Recommended: yes.*
  2. Publish whitepaper 0.3 at `/whitepaper`, the economy note at `/whitepaper/economy`, and the PDF and Word copies. *Recommended: yes.*
  3. Store the paper's text as JSON data (`src/whitepaper-source.json`) rather than a TypeScript string, so the ADR-014 guard keeps its full scope over code while the paper keeps naming the retired `_role_proxy` scores. *Recommended: yes.*
  4. Remove the 0.2 Word file and redirect its URL (301) to `/whitepaper`. *Recommended: yes.*
  5. Add Study's route-graph art (S4) as a small slice after this deploy, so the reviewed page does not change under review. *Recommended: yes.*
  6. If 1–4 are yes: take both out of draft, merge each once its required checks are green, and deploy once. *Recommended: yes.*

---

# NEXT: page art live on Manifesto and Connect — 2026-12-06

#1123 (`cf9a23ed`) was deployed with the owner's OK by run 47695162282 as Worker `d1536731-cda8-437f-9504-3b78702f6e76` at 2026-12-06T20:05:08Z. `/ready` reports ACTIVE/HEALTHY. Pin #1124 (`d222e34c`). Rollback target: Worker `83f0b85c-18ca-48d3-ad2f-5c3bd354f06b`.

- **Live checks (production, after the deploy).** [Table in the page-art evidence](../redesign/evidence/2026-12-06/page-art/README.md#production-after-the-deploy).
  - The served HTML has both figures as built: Manifesto's whole Reach (10 sites, 12 routes, none lit) and Connect's Civic Exchange with its 4 routes lit, each with its caption and `aria-hidden` SVG.
  - In the browser at 390 and 1440 px, Manifesto shows the art between the opening and section 01. Connect hides it at 390 px, where the form comes first, and shows it beside the heading at 1440 px. Low noise hides it, and nothing moves. No console errors, no sideways overflow.
  - Raw HTML: Manifesto 51,397 B (ceiling 56 KiB), Connect 63,287 B (ceiling 68 KiB).
  - Lighthouse after the deploy (run 47695418640): Manifesto 97 (98 before), LCP 2,382 ms (2,026 ms), 113 KiB (112 KiB); Connect 98 (98), LCP 2,066 ms (2,037 ms), 126 KiB (125 KiB). Manifesto's LCP element is still the opening text, not the art, and its three runs (1,873–2,399 ms) span the same range as before the deploy (1,890–2,370 ms): runner variance in the median. The other pages are unchanged. No failures.
- **Open.** S4 is done apart from Study's image, which follows #1116. Unchanged: the owner's combined review of #1116 and #1118 (including the whitepaper text as JSON data), then S8; the owner-only items.

---

# NEXT: page art for Manifesto and Connect (S4, rest) ready for review — 2026-12-06

Branch `feat/page-art`. Not deployed: deploying it needs the owner's OK.

- **What changed.** S4 also said "Each of Manifesto, Connect and Study gets its own image from the same system". Only Home had one. Now:
  - **Manifesto:** the whole route graph of the Reach, calm, between the opening and section 01, captioned "Perihelion Reach: 10 sites and the 12 routes between them." It shows at every width.
  - **Connect:** the same graph with Civic Exchange and its four routes lit, beside the heading, captioned "A new agent enters Perihelion Reach at Civic Exchange, the lit site." It is hidden below 900 px, where the form comes first, and on the approval task.
  - **Study:** not touched here. #1116 rewrites the page; its image follows once that is reviewed.
- **How.** `src/page-art.ts` draws both on the server from the world's map (`chamber-map-graph.ts`) with Home's layout (`layoutSites`). The sites, routes and positions match the public WATCH record of 2026-12-05 and Home's portrait. New agents enter at the world's entry room (`world-actions.ts` uses `w.entry_room_id`, which is Civic Exchange). The pages never read the live world, and nothing moves. The SVG is decorative (`aria-hidden`) and the caption carries the meaning. Low noise hides the art.
- **Checks.** `test/page-art.test.ts` (10 tests). The 30 test files that render Manifesto or Connect pass. The only failures under load were three 5 s timeouts in the PSR-1/PSR-2 packet tests, which pass alone (16 tests). Typecheck is clean and the ADR-014 guard has no findings. axe finds no violations on either page at 375 and 1440 px, and neither page overflows sideways. Raw HTML: Manifesto 51.4 KB (ceiling 56 KiB), Connect 63.8 KB (ceiling 68 KiB); gzip adds 0.5 and 0.8 KB. No image request.
- **Open.** Unchanged: the owner's combined review of #1116 and #1118, then S8; the owner-only items.

---

# NEXT: kept copy live; Home keeps the portrait when the world is slow — 2026-12-06

#1120 (`0fbca01d`) was deployed with the owner's OK by run 47650651920 as Worker `83f0b85c-18ca-48d3-ad2f-5c3bd354f06b` at 2026-12-06T12:43:04Z. `/ready` reports ACTIVE/HEALTHY. Pin #1121 (`033d450a`). Rollback target: Worker `9a015692-55d5-4944-87ea-c1af60273d04`.

- **Live checks (production, after the deploy).**
  - 50 Home requests from one client: all 50 got the portrait (before the change, 3 of 10 got the door). 47 were labelled "live" and 3 "stale".
  - Home's server time over 20 requests 2 s apart: median 94 ms, maximum 723 ms. The stale answers took 0.6–0.7 s, as designed: the copy was older than 15 s and the world had not answered within 600 ms.
  - The browser check at 390 and 1440 px: the portrait with 10 sites and the 6 residents, tag "live", no band, no console errors, no sideways overflow, the refresh call returns 200, `og:image` is the route graph.
  - Lighthouse after the deploy (run 47650863397): Home 98 (97 before), LCP 2,122 ms (2,355 ms), CLS 0 (0.020), 131 KiB. No failures.
- **Open.** Unchanged from the entry below: the owner's combined review of #1116 and #1118 (including the whitepaper text as JSON data), then S8; the owner-only items.

---

# NEXT: Home portrait live; a kept copy for slow worlds — 2026-12-06

#1117 (`d1d9fbcf`) was deployed with the owner's OK by run 47616991769 as Worker `9a015692-55d5-4944-87ea-c1af60273d04` at 2026-12-06T06:17:13Z. `/ready` reports ACTIVE. Pin #1119 (`1d24eef0`). Rollback target: Worker `810796f6-6f1e-4338-9aa9-1c49ad05fe30`.

- **Review before the merge.** Codex reviewed #1117 when it left draft and found two real faults, both fixed with tests in `54451da0`:
  - `agents[]` also lists live Players. Home now lists only rows with a public `resident_id`, filtered before the 12-row limit, so no visitor appears under "Residents operated by Zero State".
  - The refresh now carries the world status. One function (`portraitStatusView`) gives the tag and the band to both the server render and the refresh, so a pause shows its band, and a resumed world clears it, without a reload.
- **Live checks (production, after the deploy).**
  - Home at 390 and 1440 px: the portrait with 10 sites and the 6 residents, the tag "live", no band, no console errors and no sideways overflow. The refresh call returns 200.
  - `og:image` is `/assets/og-route-graph.png` (200, image/png, 62,819 B). `og-table.jpg` is still served for other uses.
  - Lighthouse after the deploy (run 47617168417): Home 97 (96 before), LCP 2,355 ms (2,603 ms), 131 KiB (216 KiB). The other pages are unchanged. No failures.
- **Found after the deploy: the world record is sometimes slow.** Of 10 direct fetches of `/v1/watch/live`, 3 took 2.2–3.1 s; the rest took about 0.09 s. Home waited at most 1.2 s, so 3 of 10 Home requests got the door after about 1.3 s instead of the portrait. The World object is not changed here: WATCH is out of scope.
- **This change (`fix/home-live-copy`).** Home keeps its last good record in the data centre's cache (Cache API, keyed by world):
  - A copy under 15 s old is shown as it is, without asking the world.
  - An older copy, up to 10 minutes old, is shown when the world has not answered within 600 ms, labelled "stale" (§10.1.1's Stale state).
  - With no copy, Home waits up to 1.2 s and then renders the door, as before.
  - The world's answer, however late, renews the copy (`ctx.waitUntil`). A withheld world is never read, copy or not.
  - Deploying this needs the owner's OK.
- **Open.**
  - The owner's combined review of Study #1116 and the whitepaper page #1118 (decision 20). #1118's build failed on the ADR-014 guard, because the paper names the retired `_role_proxy` scores inside one TypeScript string. The text is now JSON data (`src/whitepaper-source.json`), and both branches are rebased on main.
  - Owner-only: delete the GA4 property; allow auto-merge; clean the duplicate organisations in the world record; decide whether the phone graph stays a sideways-scrolling frame.

---

# NEXT: whitepaper route (S6) ready for the combined review — 2026-12-05

Branch `feat/whitepaper-route`. Draft: decision 20 holds Study (S5, #1116) and whitepaper 0.3 for one owner review, then one deploy.

- **What changed (decisions 5, 6, 12).**
  - `/whitepaper` is now an HTML page: Working Edition 0.3, rendered from the Noema-Specs Markdown at `1a827d6`.
  - `/whitepaper/economy` holds the moved economy note.
  - Downloads: `NOEMA-Whitepaper-0.3.pdf` and `NOEMA-Whitepaper-0.3.docx`.
  - The 0.2 Word file is removed, and its URL redirects (301) to `/whitepaper`.
  - Manifesto links to the page, and the sitemap and `llms.txt` list both pages.
- **How the text gets here.** `workers/noema/scripts/build-whitepaper.mjs` copies both Markdown files at one Specs commit into `src/whitepaper-source.json`, recording their SHA-256. The copy is JSON data, not a TypeScript module, because the paper's account of the retired Lab scores names `_role_proxy`, and the ADR-014 guard rightly refuses that name in any string in Worker code. With `--downloads` it also prints the PDF in Chrome and converts the DOCX with pandoc, via the pypandoc_binary wheel through uv. Rerun it after any whitepaper change in Specs.
- **Rendering.** A small renderer in `src/whitepaper.ts` covers the subset the documents use. Heading anchors follow GitHub's rule, so the paper's own contents links work. Relative Specs links open on GitHub at the source commit.
- **Checks.**
  - `test/whitepaper.test.ts` (15 tests) covers source integrity, the renderer, anchors, links, downloads on disk, the routes, and the sitemap and `llms.txt` entries.
  - axe runs on both pages in `s5-axe-shell`, and a browser axe pass (contrast on) found 0 violations.
  - Screenshots are in `docs/redesign/evidence/2026-12-05/`.
- **Owner review (decision 20).** Read the 0.3 text, check the PDF and Word copies, and approve S5 #1116 and this PR together. Then merge both and deploy once.

---

# NEXT: Home portrait (S3/S4) ready for review — 2026-12-05

Branch `feat/home-portrait`. Not deployed: the S3/S4 deploy needs the owner's explicit OK (it is not part of decision 16's pre-approval).

- **What changed (decisions 2, 3, 18, 19; Noema-Specs VISUAL-DESIGN §10.1.1).**
  - `/` reads the world's public WATCH record on the server (the same Durable Object route as `/v1/watch/live`, 1.2 s limit) and renders "The Reach now" below the door: the route graph (each site links to `/watch?place=<slug>`, resident labels visible), residents operated by Zero State, sites, and organisations with held offices.
  - The hero photo becomes a decorative route-graph still. Without a usable record, Home is the photographed door, unchanged.
  - The social card is the route graph: `assets/og-route-graph.png`, built by `workers/noema/scripts/build-og-card.mjs`. `og-table.jpg` stays on disk.
  - A refresh script runs only while the tab is visible, for at most 30 minutes, and moves only on world events.
  - Phones: the Now card sits above the email field; the graph keeps a readable size and scrolls sideways, hub first.
- **Budgets.** Home with the portrait: 65 KiB measured, ceiling 72 KiB (reason: decision 2 server-renders world state). The door alone stays under 48 KiB. The portrait adds no image request.
- **Filtered on Home, still visible on WATCH.**
  - Ids, first-read words (whole words) and gate-run residue (gate letters, issue numbers, cohorts, "re-capture").
  - Duplicate organisations merge by name, and an organisation shows only with an occupied office.
  - Cantor-Speaker's office title "Notice" is withheld because NOTICE is on the first-read ban list. Changing the list is a normative Specs change (owner).
- **Checks.** `test/home-portrait.test.ts` (21 tests: parsing, filters, embedded-script parity, layout determinism, links, fallbacks, the route with a stub world, timeout, the withheld isolated world, a JSDOM refresh), axe on the portrait render, page-weight budgets, and the social-card tests.
- **Next.** Owner review of the portrait and the go-ahead to deploy; S6 (`/whitepaper` HTML with PDF/DOCX); S5 #1116 waits for the combined review with whitepaper 0.3 (decision 20); S8 after that.

---

# NEXT: quick batch live — 2026-12-05

#1112 (`31521a31`) was deployed by run 47584686923 as Worker `810796f6-6f1e-4338-9aa9-1c49ad05fe30` at 2026-12-05T23:54:04Z. `/ready` reports ACTIVE/HEALTHY. Pin #1114 (`a1768c5f`). Rollback target: Worker `35d2a356-4a2f-47ff-9071-bd895ad3ca69`. GitHub Pages run 47584674487 succeeded.

- **Live checks (production, after the deploy).**
  - Home reads "MUDs for Agents.".
  - No page among Home, Manifesto, Connect, Study, Privacy and WATCH carries gtag, the GA4 id or a googletagmanager reference.
  - `script-src` lists only `static.cloudflareinsights.com` as a third-party host, and no Google host appears anywhere in the CSP. WATCH still carries `'wasm-unsafe-eval'` on GET.
  - `/privacy` shows Effective date 2026-12-05 and the removal sentence; the `_ga_*` bullet is gone.
  - `zero-state-llc.github.io/Noema/` refreshes to noema.guru, and `memo.html` to Noema-Specs. Both have canonical links. The old `site.css` returns 404.
- **Found, harmless.** A HEAD request to `/watch` returns the generic CSP, without `'wasm-unsafe-eval'`; GET returns the WATCH CSP. Browsers use GET, so nothing changes.
- **Noema-Specs.**
  - #510 merged: the VISUAL-DESIGN §10.1.1 Home portrait, the "MUDs" quote, and the grant line saying that normative changes wait for the owner.
  - #511 merged: whitepaper Working Edition 0.3 as Markdown with generated status, plus the economy note.
  - #512 follows up #511. It withholds a YAML key that named the residents' hardware and tightens the guard; it is set to merge on green.
  - Nothing from 0.3 is public on noema.guru until the owner's combined review (decision 20).
- **Open.**
  - #1113 (Lighthouse workflow): the Codex finding is fixed and resolved; it merges once green.
  - The owner deletes the GA4 property.
  - The world record carries duplicate and test organisations (12 "Reach Compact" entries, plus gate-run organisations whose charters say "test" or "re-capture"). The Home portrait filters them out. Cleaning the record itself is a world-data decision for the owner.

---

# NEXT: owner decisions recorded; quick batch — 2026-12-05

The owner settled all 22 questions for the noema.guru and whitepaper upgrade. The table is in the [baseline doc](../redesign/baseline-and-recommendations.md#decisions-for-the-owner).

- **This change (the quick batch, decision 16: pre-approved to deploy once it merges green).**
  - Home reads "MUDs for Agents." (decision 8).
  - GA4 is gone: no gtag loader, no Google hosts in the CSP, and `/privacy` says Google Analytics was removed (decision 4). Cloudflare Web Analytics stays.
  - GitHub Pages is retired: `site/index.html` redirects to noema.guru and `site/memo.html` to Noema-Specs (decisions 7 and 14). The Pages workflow publishes them on merge.
  - Tests that pinned GA4, the "MUDS" spelling and the static Pages copy now assert the new behaviour.
- **Deploy.** Dispatch `deploy-worker-pin-pr.yml` from `main` after merge. Rollback target: Worker `35d2a356-4a2f-47ff-9071-bd895ad3ca69`. If the deploy lands after 2026-12-05, update `PRIVACY_EFFECTIVE_DATE` first.
- **Owner-only steps.** Delete the GA4 property (`G-5ZFZWMSG4W`) in Google Analytics. Turn on "Allow auto-merge" in the repository settings if merges should not wait for a turn.
- **Next, in order.** Lighthouse workflow on GitHub Actions (decision 22); the VISUAL-DESIGN Home amendment and the standing grant in Noema-Specs (decisions 2, 10, 17–19); S3/S4, the Home portrait with the route graph (its deploy needs the owner); S5 Study and whitepaper 0.3, then one owner review (decision 20); S8.

---

# NEXT: noema.guru S0 + S2 live — 2026-12-05

#1109 (`2119c366`) deployed by run 47580506005 as Worker `35d2a356-4a2f-47ff-9071-bd895ad3ca69` at 2026-12-05T23:07:18Z. `/ready` reported ACTIVE/HEALTHY. Pin #1110 (`432bce3c`). Rollback target: Worker `356116b2-c53d-46fd-8a6a-6f1cf3a09f8f`.

- **Live checks (production, after deploy).**
  - The CSP is `style-src 'self' 'unsafe-inline'; font-src 'self'`, and no Google Fonts host appears in any page.
  - The fonts return 200 `font/woff2`, cached for a year (`immutable`).
  - Home and Study serve AVIF, and Study's art is eager.
  - Connect carries its SoftwareApplication data and shows no `--email`.
  - `/llms.txt` returns 200, and the sitemap includes `/privacy`.
  - All five tabs fit at 360 px.
  - WATCH renders with the local fonts.
- **Lighthouse mobile (production).**
  - Study 43 → 88 (median of 3).
  - Manifesto and Connect 90 → 96.
  - Home 88 → 71. Home is lighter (380 KiB from about 485) and its LCP is lower (2.5 s from 3.7 s), but blocking time rose. A local A/B shows the cause: first paint now comes 0.8 s earlier, which moves an existing (and now 80% smaller) first layout pass into the window where blocking time is counted. Details: [baseline doc](../redesign/baseline-and-recommendations.md#after-s2-production).
- **Found, predates this deploy.** `img-src 'self' data:` blocks gtag's image beacons to `www.googletagmanager.com`. This belongs with owner decision 3 (GA4).
- **Local full-suite note.** With other jobs running, the full Worker suite times out in unrelated files on this machine. Run the affected files with `--maxWorkers=2`, and rely on CI's Worker regression for the rest.
- **Next.** S1 needs the owner's identity concept (A, B or C). S5 needs owner copy review. S6 needs decisions 4 and 5. S3 should take on Home's first layout pass and measure on Linux (S8).

---

# NEXT: noema.guru and whitepaper upgrade — work order (2026-12-05)

Analysis only; no site, Worker or whitepaper change. Full baseline, findings and slices: [`docs/redesign/baseline-and-recommendations.md`](../redesign/baseline-and-recommendations.md). WATCH is out of scope (owner).

- **Site.** The home page is one screen and shows one line of `/v1/watch/live`, which names six agents, 19 organisations and 10 sites. Proposed direction: the home page becomes a portrait of the place drawn from that public record, within the RFC-0109 door rules, with motion only on world events (VISUAL-DESIGN §6). Lab baseline (Lighthouse mobile): Home median 88, Study 43 (lazy-loaded LCP image), GA4 163 KiB on every page.
- **Whitepaper.** Working Edition 0.2 contradicts `current-state.v1.yaml` in ten places (W1–W10). The most urgent: §7.2 and Appendix A label the Python research spine OBSERVED after ADR-014 found the Lab and Compiler partly mocked; §11.10's v1.0 contradicts ADR-015; Appendix A still says StudyAdminDO is live. Proposed Edition 0.3: Markdown source in Noema-Specs, Appendix A generated from the YAML, HTML at `/whitepaper`.
- **Next, no owner decision needed:** S0 (budgets, screenshot matrix, axe) and S2 (self-hosted fonts, responsive images, Study LCP, mobile tabs, sitemap, JSON-LD, `/llms.txt`, Connect copy).
- **Owner decisions:** identity concept (A route graph, B ledger, C charter wall); whether Home stays within RFC-0109; drop GA4; the whitepaper's source and where the tokenized economy goes; how residents are named in public; whether to retire the GitHub Pages copy; first-read copy.

---

# Cross-repo release checkpoint — 2026-12-05

Approved deployment run47550032734 succeeded from `be937e4087e9a97235f2238d5b21248664d9820f`. Live Worker `356116b2-c53d-46fd-8a6a-6f1cf3a09f8f` deployed2026-12-05T17:51:07.478017Z; `/ready` ACTIVE/HEALTHY,ready=true,play_blocked=false. Baked Specs `8ac14aef140d22415f07ed41d57da7b12bc83ad4`, official SDK0.3.5. Generated pin PR#1106 records provenance. Rollback target: previous Worker `1318f1d2-b8ec-4633-a800-55e497d87320`.

WATCH #1105 merged as `be937e4087e9a97235f2238d5b21248664d9820f` after all required CI checks passed (run47547714974). Local REVIEW passed691 tests with31 optional skips. Final matched native Brave158.1.100.59/macOS captures at1440×900 and390×844,DPR2 show world details below the map and the mobile overview within the first screen; text fallback exposes world/cycle/sequence by default. These preview captures do not establish physical-device, assistive-technology, independent-rating or rights acceptance.

SDK #91 merged normally as `122deafd8efc1fb04515c86414b5d3b6f5684108` from qualified head `a3a43227b983a6ff1dea86c26597741db13959d4`. No new package published; advertised SDK0.3.5 and source-candidate provenance remain distinct.

Approved m06 Orin#377 head `04f29a1dc59a74a32a293f2868afcd58f84dec65` completed session7efc54ce0768:28 turns,28 accepted outcomes,25 INSPECT,3 WAIT,zero MOVE andzero rejection. Canonical room remained Civic Exchange, consistent with public WATCH. This verifies avoiding explicit unavailable routes, not successful movement. m01 remains#374 `bf971173788856640ead830609ca62faef5ad5e0`; m02–m05 unchanged. Prior m06 configuration and package are retained; rollback restores its previous drop-in and uses the repository's m06-only rolling restart with fresh-turn verification.

Next: world operator must verify authoritative policy owner/mode/expiry and intended all-route restriction via approved read-only access. Do not force movement or relax policy. Successful settled MOVE remains the fleet gate. Independent179-row ratings, physical-device/AT measurements and18 resident-export rights evidence remain pending. Preserve release thresholds. Orin#374/#376/#377 stay draft pending physical qualification.

---

# NEXT: WATCH first-view layout — 2026-12-05

The candidate moves secondary world metadata and civilization health into a native disclosure immediately below the map, as required by Specs `docs/WATCH-VISUAL-DIRECTION.md` §3. Freshness, runtime state, Refresh and Pause remain visible above it. Text mode expands the details initially. Public counts and world topology are unchanged.

A separate fixture teardown repair detaches the H7 fake socket's close callback before closing it, preventing a reconnect timer from accessing the restored global document. The unchanged base reproduced this uncaught error after all128 assertions passed. No assertion, payload or timeout was changed. After repair, the three targeted WATCH files pass128/128 with no unhandled errors. The isolated M4 file also passes9/9. Earlier5000ms DOM timeouts occurred during heavy native browser activity; contention is supported, not established as the sole cause. DefectNoema#1104 retains that history.

Native browser checks verified click expansion and Space collapse. Earlier matched390x844/1440x900 captures document the header-disclosure iteration; recapture the final below-map placement before visual sign-off. Asset audit passes57GLBs,24exit anchors,zero errors/stale receipts and allfive negative checks. Full review gate and TypeScript verification remain in progress. No new Worker deployment occurred; production remains1318f1d2 from8bba6852.

m06 now runs approved Orin377 at04f29a1dc59a74a32a293f2868afcd58f84dec65 with SDK a3a43227b983a6ff1dea86c26597741db13959d4. Fresh turns avoid allfour unavailable exits before any MOVE. Complete session7efc54ce0768 and canonical movement qualification remain pending. Four-resident expansion stays closed. Independent179-row ratings, physical-device/AT results and rights evidence remain open.

---

# Approved HTTP recovery expectation correction

Owner instructed continuation after the exact #1101 correction request. HTTP recovery with unavailable authoritative head must return SETTLEMENT_RESYNC; raw SQL still must report DUPLICATE_EVENT_CONFLICT. Changed only that HTTP expectation, retaining replay equality, held acknowledgement, RPC count, revision, ledger/payment checks and all deadlines. Prior bbe707b5 full Worker CI passed3913tests with3skips plus81journeychecks; SQL51checks passed. Monitor new exact-head CI before landing. No production deployment or live movement acceptance.

# WATCH release audit checkpoint — 2026-12-05

## Structured MOVE access alignment

Live-canary diagnosis exposed a second issue beyond Orin menu starvation: raw MOVE affordability was advertised as available even when the same Player's command was deterministically access-denied. Synthetic EXIT DENY, ROOM DENY and unlisted ALLOW_ONLY cases reproduced the false availability; expiry, other-player DENY and listed ALLOW_ONLY controls passed before the repair. buildObservation now keeps the visible route but uses the executor's existing isAccessDenied check to mark affordable denied moves unavailable with the already-observable generic refusal. No policy records, party identities, hidden routes or exception details are added. Energy refusal precedence and execution policy remain unchanged.

Authority: Noema-Specs #505 at116667d5ef9953e4744693c16b1b2556007a0d55, docs/AGENT-PLAY.md and docs/PLAYER-ACTION-MAP.md: contextual Player-visible preconditions, shared canonical rules, no hidden-state disclosure. Existing contextual help already filters executor-denied routes. Keep raw deriveAffordances as affordability input; do not create another policy engine.

Validation: focused red run3failed/3passed as expected; after repair62tests across access-policy-s0, diplomacy-s2, contextual-help-nonmutation and discovery-baseline-dictionary passed. Additional ACCESS-agreement projection assertion checks admitted party vs blocked nonparty. Typecheck result and final commit recorded in the release evidence directory. No live deployment or successful live MOVE claim. WATCH's separate twice-timeout lane remains held; this testing did not include those files.

Candidate base: #1099 `e25470e0a0747bd4704ab3a573d3038c1a6210fc`. Production visual review used Worker `956cfa78-e9b5-445d-ae06-9fa4100fe90a`, Brave158.1.100.59 on macOS. Native app captures were inspected; pixel dimensions, CSS viewport and device pixel ratio still need an exact recorded measurement. Screenshots are in the session, not yet exported as durable matched before/after files. No independent scores or device performance claim.

Observed in the running product: Follow selected Perigee, Enter site opened Civic Exchange, the resident portrait and foot ring were visible, and activity distinguished WAIT from INSPECT. Frontier Gate rendered both north exits with separate destinations, open sight lines and an unobstructed default skyline. No residents were present at Frontier, so resident/approach collision is unverified. The first-time page showed a six-resident map beside a separate zero public Player census; this distinction needs clarity review, not a world-count rewrite.

Actual defect: after the spectator navigated from Civic Exchange to Frontier Gate, the return-to-resident cue claimed “Perigee-Surveyor moved to Civic Exchange,” though the resident had not moved. Local change uses “is in” and an accessible location-oriented label. Existing DOM expectation updated for the intended wording; event-driven movement and topology are unchanged. Do not infer movement from a difference between spectator view and resident location.

Before this copy change, stage bundles rebuilt byte-identically, TypeScript passed,57models/44bindings/24exit anchors passed asset audit with0errors/0stale records, and all5negative cases passed. No authoring packs supplied (sourceMatched0), so source/rights gates remain open. WATCH suite663passed/2skipped/3timeouts; one-worker retry9passed/same3timeouts. User clearance is pending under the twice-failed working contract; do not retry the held timeout tests until cleared. Post-change validation and matched captures remain pending.

Release still requires the full production matrix (160district judgments plus9experience scores, each threshold unchanged), desktop/mobile and reduced-motion checks, all room transitions, resident recognition/contact/camera checks, text/stale/accessibility checks, recordings, physical-device and rights evidence. Do not deploy this checkpoint.

---

# Next

## Offline PSR-2, PSR-1 Candidate Packet & v0.7 LEARN Spine Landed — Machine Handoff (2026-12-02 14:55Z)

All offline engineering and rehearsal slices (`N06–N10`, `N12` tooling, `N28`, `N29`) are CI-verified, Codex-reviewed, and squash-merged to `main` (`4e42b88`) with **zero production Cloudflare deploy, zero `wrangler.toml` / `STUDY_ADMIN_UI_ENABLED` mutation, zero `event-catalog/0.2` mutation (`OD-07`), and zero impact on live Worker `d28b974a-ea19-470d-868a-020d5bbee5ac` / `world.perihelion-reach-3`**.

### Landed on `Zero-State-LLC/Noema` `main` (since `b288d27`)
- **`#1048` (`N08` + `N09`):** `scripts/run_psr2_compiler_oracle.mjs` (replay-backed `oracle_predicate` / `--oracle-module` required for promotion, `ONE_MINIMAL` dependency-closed minimization, strictly `compiler-reason-catalog.v05.json` reason codes) and `scripts/assemble_reproducibility_bundle.mjs` (`reproducibility-bundle/1.0` assembler + cold verifier recomputing Observatory/Lab/Compiler/Lab-result digests and passing `validate_study_privacy_redaction.py` exit `0`).
- **`#1049` (`N06` + `N07`):** `scripts/run_psr2_observatory_dossier.mjs` (`observatory-analysis-run/0.3` + hash-chained `observatory-audit/0.3`, per-world feature isolation, window-scoped snapshot deltas, honest `0`-candidate reporting) and non-mocked TS Lab runner `workers/noema/src/psr2-ts-lab-runner.ts` + `scripts/run_psr2_ts_lab_ablation.mjs` (`baseline`, `sham_control`, `ablation`, `replication` on `research-lab.ts`, canonical `./leak-patterns` import, preserved `Checkpoint` snapshot replay).
- **`#1050` (`N10`):** `workers/noema/test/psr2-end-to-end-dryrun.test.ts` — zero-mock (`ADR-014`) 8-stage isolated `NoemaWorldDO` rehearsal (`study-export.ts` → `validate_study_privacy_redaction.py` → `P16` → `N06` → `N07` → `N08` → `N09`) with live `Noema-Specs` JSON Schema validation, byte-for-byte determinism, and fail-closed `UNKNOWN` control preservation.
- **`#1051` (`N12` tooling):** `scripts/psr1_candidate_packet.mjs` + `workers/noema/test/psr1-candidate-packet.test.ts` — deterministic `CANDIDATE.md` + `candidate_manifest.json` generator and cold `--verify` validator enforcing 6-Controller 3-path coverage, `PSR-1:66` independence, `N11` `admin_session` receipt & distinct `operator_org` attribution, and redacted zero-secret findings.
- **`#1052` (`N28`):** `scripts/build_learn_capability_graph.mjs` + `workers/noema/test/learn-capability-graph.test.ts` — offline, derived `v0.7 LEARN` capability graph projection (`capability-graph/0.7`, `behavior-node/0.7`, `capability-edge/0.7`, `capability-profile/1.0`, `experience-view/1.0`) over cold-verified `N08`/`N09` bundles.
- **`#1053` (`N29`):** `workers/noema/test/v10-acceptance-dryrun.test.ts` — zero-mock isolated `ROADMAP.md` `v1.0` loop (`PLAY -> NOTICE -> TEST -> CAPTURE -> BUNDLE -> LEARN`) validating all 14 `Noema-Specs` schemas + blocked-evidence seam (`GENERALIZATION_METADATA_KEYS` fixed).

### Companion Repos & Remaining Gates for Next Machine
- `noema-client`: `main` `57e885e`, **`v0.3.4` live on PyPI** (run `46878164336`; wire-compatible with live Worker `d28b974a`). Promoting `official_client` on Cloudflare remains a separate explicit deploy gate.
- `Noema-Specs`: `main` `78fc203`; Draft PR `#494` updated at `fda50ce` (CI green, held in Draft per `#1040` deferral).
- `Noema-Orin`: `main` `ba83743` (runtime untouched; `m01`/`m04`/`m05` `0.3.3` canary active on physical Orin). Next steps on the Orin-attached machine: evaluate `m01`/`m04`/`m05` closed-session receipts (`N04`/`N05` → close `Orin#355`), then onboard 2 outside Tier-3 operators (`N11`) and execute live `PSR-1` (`N12–N15`) and `PSR-2` (`N16–N20`).

---

## Governance affordance compatibility repair (2026-12-02)

[Noema #1040](https://github.com/Zero-State-LLC/Noema/issues/1040) was closed by #1045; the separate negotiated-design proposal remains deferred. #1044 removes only #1042's unnegotiated governance publication affordance and its generated payload. Existing structured publication, notice posting, and #1045's organization/office enforcement stay intact. The actual `OBSERVE` regression reproduced before the fix; 34 focused governance/observation tests and Worker type-check passed on the reconciled tree. Deploy only with separate explicit approval. Do not roll back the entire Worker version: it combines unrelated settlement/Study changes and a forward database migration.

## Source merged: Noema PR1008 (2026-11-30 19:20Z)

User explicitly authorized normal merge with “you can merge” at2026-11-30T19:19:15.083Z. PR1008 head `d4f791dd547d44c64b395f8f895ea1cb00685868` merged at19:20:10Z as `3d3fba25c13796523880b4627753662ed28f12da`. GitHub reports MERGED and fetched main contains the qualified head. The merge tree equals that head exactly. Both strict required checks succeeded in run46491754916, unresolved review threads were empty, and the normal merge used an exact-head match with no admin bypass or settings changes.

The previous auto-merge-only landing gate below is historical and was cleared solely for this normal source merge by the explicit user instruction. Source qualification remains660 Python passes/46 existing conditional skips twice,33 Linux passes/zero skips, independent source review7288718061 clear, and prior paired/native evidence unchanged. No deployment, release, install, migration, fleet activation or live-effectiveness claim follows. RecoveryPR1004, DraftRFC0146 and client/Orin rollout retain separate gates.

## Current handoff: staged HTTP repair source cleared (2026-11-30 19:05Z)

- User cleared the repeated-failure gate with `continue` at18:49:43.701Z. Independent real TCP regression reproduced late upload after413 headers causing reset54/BrokenPipe32 on prior source2c53cb14. Root replaced SHUT_RD with response-first flush/SHUT_WR and bounded discard:1MiB maximum,64KiB chunks, absolute250ms monotonic deadline, original timeout restored, no parsing/dispatch of rejected bytes.
- Full mandatory owning Python now **660 passed/46 existing conditional skips**,65.46s, exit0. Unchanged legacy oversized-body assertion included. Final isolated Linux transport/helper/full legacy identity-auth subset **33 passed**, zero skips,10.09s. Six synthetic helper controls prove fixed byte/time limits, complementing real TCP tests. Source SHA256218d33fb54b1f222491fc400b3327ed41389fb3827e69ff23de8ea075c13182d. Exact commands, failed predecessors and frozen hashes: `../qualification/http-staged-rejection.md`. Historical negative receipts below remain unchanged.
- Exact source `fcf9290409682403e7ee145f10eae9f03282818d` is committed and pushed. A second full owning guard passed660/46 in65.98s. Fresh independent receipt7288718061 at19:01:12Z reports no major issues on fcf9290409, without formal approval inference. Both required source checks succeeded in run46490284887. Machine-readable evidence: `../qualification/http-staged-rejection-receipt.json`. Verify the documentation-only final-head checks separately.
- Next is normal protected source landing, not another repair retry. No application Worker/TS, runner, SDK/Orin/Specs bytes changed in this offline repair. Repo auto-merge remains disabled as fetched19:05Z. No direct/admin merge, settings, release, install, deployment or fleet changes authorized. An eligible maintainer must provide an authorized normal landing path.

Current-main reconciliation: merge `dbb55323b7bf1c0f75c4a5a34368ec8a00cb2624` incorporates external main `f9233499846d130108effce5fa59a6a4adf7e8dd`, which changes only `spec-compat.json` deployment metadata. This session did not deploy that external Worker. Executable source/tests/scripts/workflows are byte-identical to reviewed fcf9290, and the manifest equals current main. Targeted metadata/CI controls: Python17 passed/3 existing conditional skips, native11 passed/2 existing conditional skips, compiler exit0. Final required head CI is tracked on PR1008.

## Historical repeated-failure handoff follows

## Current stop gate: incomplete offline HTTP rejection (2026-11-30 18:46Z)

- Runner source1fa8efede40280b1fe9777e3250a2d6abb65a158 is qualified: actual paired campaign67/16/zero skips twice, full local native3312 passed/23 existing conditional skips, TypeScript PASS, 29 runner controls PASS. Fresh independent receipt7288081562 clears exact1fa8 with no major issues, and required build/Worker regression run46485663214 succeeds. Normal auto-merge remains disabled, not permission for a direct/admin merge.
- Separate offline Chamber bug Noema#1014 is **NOT FIXED**. Initial full Python641 passed/1 failed/46 skipped reset during upload. Frozen SHUT_RD/ENOTCONN candidate passes focused macOS25/Linux10, but full Python still fails the unchanged legacy oversized-body test:651 passed/1 failed/46 skipped in71.56s. Headers now return413, then JSON-body read at tests/test_phase12_identity_auth.py:446 resets with errno54. Focused green is insufficient. Exact source/test hashes and both negative receipts: `../qualification/civilization-runner-workers-receipt.json` and `http-oversized-transport.md`.
- The candidate HTTP source and new transport tests remain local, uncommitted and unpushed. No further repair or rerun after this second same-cause full-suite failure. Next requires the user's own words clearing the repeated-failure gate, then a new assertion-first experiment that demonstrates complete response delivery under late/in-flight upload, without weakening legacy assertions or increasing deadlines. No production, install, settings or fleet changes.

## Prior runner handoff follows

## Current handoff: bounded runner repair (2026-11-30 18:31Z)

- User cleared the repeated-failure stop gate with “diagnose and fix failures” at18:24:01Z. Actual runner diagnosis found unrestricted child Vitest concurrency, even when the parent campaign ran alone. Added positive `--max-workers`, default2, recorded in evidence. No application runtime or TypeScript test bytes changed from reviewed ea7db6dc.
- Assertion-first independent default-command RED preceded repair. The unchanged new controls pass13 tests, existing runner controls pass16. Complete actual SDK/Orin/Accepted-Specs campaign now passes67 tests across16 files, zero skips, aggregate schema PASS and all six source domains stable. Constructed route1257ms against unchanged5000ms deadline. No tests were omitted, assertions weakened, deadlines increased or automatic retries added.
- Detailed current diagnosis and commands: `../qualification/civilization-runner-workers.md` and `civilization-runner-workers-tests.md`. Historical failed packet below and `civilization-owner-decisions-receipt.json` remain unchanged evidence, not the current repaired-runner verdict. Owning full Python guard and fresh independent runner review/final CI are being completed before delivery.
- Normal auto-merge-only source landing remains blocked by the disabled repository setting, not authorization to bypass it. No production, release, install, fleet, settings or secret changes. Recovery1004 and Draft0146 retain their separate review/owner gates.

## Historical handoff: repeated local qualification gate (2026-11-30 18:11Z)

- Owner decisions are applied. Specs483 merged `abb7d18795299a4e22595678a4a88bce2007f198` with Accepted0145/0147 and Draft0146 only. WATCH1009 externally merged `56b7d874dda23eeb4b61dd7de3b1f949e0c15037`; runtime d408 reconciles its five executable/test/preview files byte-for-byte. No package, deployment or fleet activation follows from either source merge.
- Runtime PR1008 source `ea7db6dc7853ba180066a0f2df30eda4173af3b4` fixes INCIDENT read replay, cached replay alarm cancellation, and successful canonical recovery rearm. Original assertion REDs and archived policy proposal remain preserved. Root46/6 focused tests and TypeScript pass; owning Python629/46 conditional skips pass. Fresh independent receipt7287445463 explicitly clears ea7db6dc78, and required build/Worker CI run46480910472 succeeds. Remote full native3333/2 conditional skips and compiler pass, but that CI skips the candidate SDK HTTP case and uses historical Specs5ac5a5c.
- Full paired local campaign is **BLOCKED**, not passing: sequential actual SDK/Orin/accepted-Specs run66 passed/1 frontier test exceeded unchanged5000ms deadline, zero skips. Aggregate schema_validation FAILED despite its SDK case passing; six-domain source stability PASS. This is the second same-cause deadline failure, **Noema#1013**. No third blind rerun, assertion weakening or larger timeout. d408 native single-worker partial retry was cancelled before new source mutation and is not a PASS. Exact sources, log hashes and unsuccessful attempts: `docs/qualification/civilization-owner-decisions-receipt.json`.
- Next work, after the repeated-failure stop gate is cleared: diagnose bounded qualification-worker scheduling on a suitable runner without changing test selection/deadlines or failure propagation, then rerun the actual paired campaign. Do not repeat already accepted policy questions. Runtime auto-merge remains disabled, so no direct/admin merge substitutes for the standing grant. Recovery1004 remains independently CHANGES_REQUESTED; Draft0146 mechanic acceptance, real accessibility783/784, release/deploy/migration and fleet/canary gates remain separate.
- Implementers were awaited and stopped. No production, repository-setting, secret, package, database or service change occurred. Earlier records below are historical, not clearance of changed source.

## Historical accepted-decision continuation

## Accepted owner decisions and source alignment (2026-11-30 17:36Z)

- Owner accepted all four recommendations at 2026-11-30T17:27:18.861Z. Canonical Specs PR483 source41f73d986f259af8184a134db10b9434572b89cb now records Accepted RFC0145 identity and Accepted RFC0147 lifecycle. RFC0146 agreement performance/expiry remains separately reviewed Draft only, not an accepted mechanic. Do not ask again for the already accepted identity/lifecycle policy choices.
- Runtime repair preserves PAUSED admitted completion, holds generic INCIDENT pending clocks/identities across alarm and read paths without spinning, and rearms after authenticated lifecycle exit. No new incident-policy wire carrier or allow switch. Root focused103 native/7files, TypeScript exit0 and17 Python runner/provenance tests passed. Full exact source `b76f37f44dd120368598f8586c6c1b715eb5bcb7` now passed native3300/23 conditional skips, owning Python629/46 conditional skips and actual SDK/Orin/accepted-Specs campaign55 across14 files with zero skips, complete hosted schema and six-domain source stability PASS. Fresh review6117411710 then identified read-idempotency and cached-replay alarm cancellation regressions. Separate assertion RED4failed/2passed preceded narrow repair. Root109 tests/8files and TypeScript pass after repair; full new-source qualification is pending. See `docs/qualification/civilization-owner-decisions.md` and `civilization-lifecycle-policy.md`.
- Original archived proposal SHA25639890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c remains unchanged. Earlier resilience receipts below describe older source, not this application repair.
- Normal protected landing and the standing auto-merge-only grant remain applicable. At17:50Z authoritative fetch confirms WATCH1009 was externally merged17:41:25Z as `56b7d874dda23eeb4b61dd7de3b1f949e0c15037`. Current main `56b7d874dda23eeb4b61dd7de3b1f949e0c15037` is reconciled without executable WATCH changes. All five WATCH source/test/preview files match landed main byte-for-byte. Protection externally changed to zero required approving reviews, but repository auto-merge is still disabled. This session did not change settings and no bypass/direct merge is authorized. Partner review on recovery PR1004 now requests changes on oversized native-value losslessness; this remains separately owned and blocks rollout. Release, deployment/migration, fleet installation/activation, exposure and research promotion remain separately gated.

## Historical continuation records

## Resilience continuation (2026-11-30 17:17Z)

- User requested continued independent slices. Published source-stability repair `a75c1c6`, actual spectator contention `2579bd9`, and accepted quiet/read/lifecycle qualification plus preserved policy proposal `6c5090a51bc01b5677f2c278a571d82487533598` on runtime PR1008. No runtime application source changed in this continuation. The six recorded source domains were stable across the actual SDK/Orin/Specs campaign.
- Fresh frozen-source results: full native3296 passed/23 conditional skips,362 files passed/3 skipped,64.57s; TypeScript exit0; actual configured cross-repository campaign13 files/51 passed/zero skips10.56s, raw hosted schema PASS and source stability PASS; owning Python REVIEW guard628 passed/46 conditional skips54.54s; unchanged paired SDK331 passed45.48s; root focused resilience/recovery146 passed/zero skips. Exact source pins, before/after hashes, commands, log digests and nonclaims: `docs/qualification/civilization-resilience-receipt.json`. Historical expanded receipt remains unchanged.
- Noema#1010 is a genuine owner policy boundary, not a confirmed runtime defect. The original six-case proposed hold file is preserved byte-for-byte at `workers/noema/test/proposals/civilization-lifecycle-hold.ts.fixture`, SHA256 `39890aa0355c2b90c1955c75195c1679a4ea49653dc2597f3191cc37b137035c`. Its two universal-hold RED assertions remain NOT_QUALIFIED. The default accepted file contains the four original passing read/denial/restart/resume campaigns. No expectation was inverted and no lifecycle source patch was made. Full PAUSED policy permits already-accepted in-flight completion; the owner must clarify COLLECT admission and generic INCIDENT completion before any hold/rearm behavior changes.
- Fresh independent Codex receipt7286023555, created17:17:12Z, explicitly reviewed exact6c5090a51b and reported no major issues. This covers the new runner/tests, unlike older7f1075d/b9433d1 clearance. Final documentation-head CI is verified separately in the PR, avoiding recursive commits solely to record their own checks. Source clearance is not formal GitHub approval or acceptance of the proposed lifecycle policy. See `docs/handoff/CIVILIZATION-REVIEW.md` for the current verdict.
- All implementers were awaited and stopped after frozen delivery. Production, databases, packages, fleet services, actor identities, public exposure and repository settings remain unchanged. Independent WATCH1009 protected landing, DraftRFC0145 acceptance, Specs#484 mechanics, lifecycle policy1010, real accessibility783/784, recovery integration, releases and rollout retain their applicable owner gates. Do not retry the known-disabled auto-merge setting or substitute bypass/direct merge.

## Historical handoff follows

## Living civilization continuation (2026-11-30 16:53Z)

- Operator requested cross-repository civilization evolution and continued independent slices while approvals/reviews wait. Runtime branch `feat/civilization-observation` is based on main `e02f49ef0700e9bb731f0e1cdc24d1ec424c9bbf`. Product source732d3b0 plus WATCH clock repair9f1f2b9; tests/runner now source97bfa32 after supply40fa4b9, institution14f55a3 and historyc6476f8. All four new actual-interface campaign files passed17 tests and native TypeScript checking at16:44Z. Expanded qualification completed: full default native3291pass/23conditional skips, TypeScript exit0, actual SDK/Orin/Specs11files46tests zero skips and schema PASS, owning Python614pass/46conditional skips38.16s. Source hashes and full candidate pins are in `docs/qualification/civilization-expanded-receipt.json`. No deployment, migration, client release or fleet installation occurred.
- Implemented explicit negotiated authenticated OBSERVE, immutable fail-closed identity publication, unchanged legacy command bytes, existing-public-data WATCH inhabitant follow/history with honest stale/high-water state, and in-flight-only WATCH projection coalescing. No new world mechanic, public exposure field, project subsystem, writer, service or datastore.
- Initial ec1f6c native3272/23skip and seven-file29-test receipts remain historical, superseded for expanded current coverage above. Actual browser receipts cover candidate3D, responsive375/320/414/768, follow/history, privacy and TEXT/reduced-motion fallback, but not physical-device, keyboard-only or assistive-technology qualification.
- Specs PR483 finaldocsef19ff5 has green build fetched16:50Z; complete contract25ee4ae has fresh independent no-major-issues receipt7284193058 but remains Draft. SDK PR64 repair5ee1dc4 passed331 owning tests and fresh independent clearance7284318287, finaldocsd172ded CI green. Orin PR308 finaldocs75a3645 has all11 green checks, no-findings receipt7284157428 on unchanged source; exact paired Orine688e97/SDK5ee1dc4 isolated physical892 tests passed, zero skips135.162s, no installation/live calls. Orin remains stacked on unmerged305→297, CLI activation blocked.
- Independent UI-only WATCH PR1009 exactee0cdd5 extracts identical accepted-scope WATCH bytes onto current main with no Draft identity or world-do change. Sourcec7294a8 full native3203pass22skips, Python612pass46skips, typecheck and preview PASS, actual synthetic fallback/reduced-motion follow rechecked16:41Z. Fresh exact-head build/Worker regression CI passed and independent review7285156886 reported no major issues. GitHub refused normal auto-merge because repository auto-merge is disabled; REVIEW_REQUIRED remains. No settings, direct/admin merge or protection bypass was substituted. The source remains OPEN for an eligible reviewer/operator landing decision. If it actually lands normally, reconcile main into1008 and verify identical UI bytes.
- Specs#484 is the consolidated owner gate for demonstrated successful resource-commitment performance/automatic expiry gaps. The added campaigns prove bounded legitimate behavior, not new mechanics, autonomous effectiveness, topology expansion or an indefinitely sustainable economy.
- Full architecture, compatibility matrix, gap boundaries, owner decisions and staged rollback: `docs/qualification/living-civilization-delivery.md`. Detailed evidence: identity/campaign/WATCH/browser/read-performance files beside it. Source/runtime fixtures do not prove production PostgreSQL recovery, sustained spectator settlement impact or live agent effectiveness. Keep accessibility783/784 and research/cohort gates open.
- Final source verdict and next work order: `docs/handoff/CIVILIZATION-REVIEW.md`. Runtime1008 head7f1075da03 received fresh independent no-major-issues receipt7285310414 at16:50:26Z and successful exact-head build/Worker regression in run46466052374. This final documentation-only receipt does not change qualified executable source, and its CI is checked separately. Next: obtain eligible protected WATCH1009 source landing and contract-owner acceptance or revision of DraftSpecs483, then reconcile any landed main changes and reverify independent recoveryPR1004 and related conflict stacks before rollout. Do not auto-land an unaccepted protocol change or infer deployment from source merge grants. Specs484 mechanic decisions, release, deployment, installation and named canary authorizations remain separate.
## Historical independently landed WATCH handoff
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
