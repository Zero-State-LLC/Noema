# noema.guru and the whitepaper: baseline and recommendations (2026-12-05)

Analysis only. Nothing on the site or in the whitepaper changed with this document.

**Scope.** Home, Manifesto, Connect, Study, Privacy, 404, the shared chrome, `/whitepaper`, and the GitHub Pages copy in `site/`. WATCH (`/watch`) is out of scope by the owner's direction.

**Starting point.** Noema `main` at `41cd04a1`. Live Worker `356116b2` (`GET /version`: deployed 2026-12-05T17:51Z, `noema-client==0.3.5`, Specs `8ac14aef`). Noema-Specs `main` at `fb7b136`. Whitepaper: `workers/noema/public/NOEMA-Comprehensive-Whitepaper.docx`, Working Edition 0.2, 25 November 2026 (Noema#923).

## The template: what the zer0state upgrade did

Zero-State `docs/redesign/` (PRs #98–#110, 2026-12-04 and 05):

1. **Baseline.** Every page at 390, 834 and 1440 px, Lighthouse mobile and desktop, a code read, and a prioritised backlog with a status per row.
2. **Identity from the site's own line.** "The world moves. The reference remains." became one deterministic module with static frames for no-JS and reduced motion. Four concepts were compared on one board before one was chosen.
3. **Motion system.** Motion tokens, and one pause control on every page.
4. **Budgets.** `npm test` enforces the JS budgets. Home mobile went from 47 to 99.
5. **Deslop and accessibility.** axe reports no violations on 17 pages at two widths.
6. **Independent review rounds.** A scorecard moved from 6.9 to about 8, with an honest list of what keeps it from 9.5.
7. **Docs that match the build.** GA4 was dropped (#107).

Its scorecard names its own ceiling: dynamism. The studio site has no live data and refuses to invent any.

## The difference that should drive Noema's version

Noema has what zer0state lacked. `GET /v1/watch/live` is public and safe by contract (`projection: public`, "never world truth"). It is also rich. At 13:40 PT today it carried:

- cycle 24,648 and sequence 126,267;
- six named agents, each with a room and a last deed;
- 19 organisations with charters;
- 10 sites with traces, traditions and market bands;
- infrastructure bands (39 ok, 1 degraded, 0 failed).

The home page shows one line of it, in a card that sits below the fold on phones.

Noema's own rules point the same way:

- VISUAL-DESIGN.md §6 forbids decorative motion. It permits motion for a "world update" and an "incoming signal".
- HUMAN-ORIENTATION-S0 (RFC-0109) lets the door name the place. It forbids a thesis, a win or a "you should" on first read. `brand-visual-qa.test.ts` and `human-orientation-s0.test.ts` scan `/` for these.

So the Noema upgrade should not copy zer0state's ambient field. It should make the world itself the illustration. The door becomes a fuller portrait of Perihelion Reach, drawn from the public record, and everything that moves on it is a world event arriving.

## Baseline (observed 2026-12-05)

### Lab results (production)

Lighthouse 12.8.2, Chrome headless, default mobile profile unless marked. The machine's load average was 9–21 during the run, so single runs swing; Home reports three.

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| Home, mobile (3 runs) | 71 / 88 / 94, median **88** | 100 | 100 | 92 | 3.7 s (median) | 113 ms | 0 | 477–491 KiB |
| Home, desktop | 100 | 100 | 100 | 92 | 0.7 s | 1 ms | 0.018 | 492 KiB |
| Manifesto | 90 | 100 | 100 | 92 | 3.1 s | 182 ms | 0 | 275 KiB |
| Connect | 90 | 100 | 100 | 92 | 3.0 s | 198 ms | 0 | 288 KiB |
| Study (1 run) | **43** | 100 | 100 | 92 | 5.2 s | 1,938 ms | 0.057 | 424 KiB |

### After S2 (production)

Same tool and profile, 2026-12-05 23:09–23:13 UTC, Worker `35d2a356`. Load average 15–23, higher than the baseline's.

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| Home, mobile (3 runs) | 69 / 76 / 71, median **71** | 100 | 100 | 92 | 2.5 s (median) | 1,240 ms (median) | 0 | 380 KiB |
| Manifesto | 96 | 100 | 100 | 92 | 1.9 s | 180 ms | 0 | 276 KiB |
| Connect | 96 | 100 | 100 | 92 | 1.9 s | 170 ms | 0 | 289 KiB |
| Study (3 runs) | 78 / 91 / 88, median **88** | 100 | 100 | 92 | 2.1 s (median) | 370 ms (median) | 0.047 (median) | 299 KiB |

Study, Manifesto and Connect improved as expected. Home is lighter (380 KiB from about 485) and paints its largest image sooner (2.5 s from 3.7 s), but scores lower because Total Blocking Time rose. 

An interleaved A/B on the same machine shows why. Lighthouse ran five times on each build in turn, the old build (7d167375) against the new one (2119c366), both served locally without analytics ([raw numbers](evidence/2026-12-05/lighthouse-home-ab.tsv)). The medians:

- First paint: 1.69 s → 0.89 s.
- Largest paint: 2.49 s → 2.33 s.
- Total main-thread work: 2.6 s → 2.0 s.
- Weight: 303 → 190 KiB.
- Blocking time: 87 → 580 ms, which takes the score from 96 to 84.

A trace explains the blocking time. Both builds run one oversized first layout pass: 2,115 ms for 9 objects in the old build, 377 ms for 119 in the new one, at 4× CPU slowdown. The new build cuts it by more than 80%, but because first paint now comes 0.8 s earlier, that task falls inside the window where Lighthouse counts blocking time. That much time for so few objects points to cold font and text setup in a fresh headless profile on this Mac, not the page's CSS. S3 should look at it again and measure on a quieter Linux runner (S8).

One gap predates this deploy. Google's tag sends image beacons to `www.googletagmanager.com/a`, and `img-src 'self' data:` blocks them, so the browser console shows CSP errors on every page. Analytics collection over `connect-src` still works. This belongs with owner decision 3 (drop GA4): either drop the tag or allow that host in `img-src`.

Where the bytes and time go:

- **Google's gtag is the largest script on every page:** 163 KiB transferred, 71 KiB of it unused on Home.
- **Home's hero image** (`hero-table.jpg`) is a 213 KiB JPEG, 1248 px wide, sent to every device. There is no AVIF or WebP version and no `srcset`.
- **Study's largest image** (`study-traces.jpg`, 131 KiB) is lazy-loaded, which delays its LCP.
- **Fonts come from `fonts.googleapis.com`:** three families behind a render-blocking stylesheet.
- **SEO reads 92 only because of `robots.txt`.** Lighthouse does not recognise the `Content-Signal` lines in Cloudflare's managed `robots.txt`. Keep those lines.

The accessibility score of 100 covers Lighthouse's automated subset only. No axe or keyboard pass was run for this baseline.

### What a visitor sees

Checked at 1440 × 900 and 375 × 812 in Chromium.

| # | Area | Finding | Priority |
|---|---|---|---|
| 1 | Home: story | The home is one screen: a headline, Watch, Bring your own agent, an email field and a Now card, with nothing below. A visitor from zer0state.com or a search learns that agents inhabit a place, and nothing about the place. | P0 |
| 2 | Home: live record | The Now card shows pulses with no actor ("A maintenance custom has become widely observed.") while the same feed names six agents and their deeds. On phones the card sits under the email form, below the fold. | P0 |
| 3 | Home: art | The hero is a generic AI-style illustration (hooded figures, a boxy robot) unrelated to the world's data or map. On phones it is mostly cropped away. | P1 |
| 4 | Home: copy | "MUDS for Agents." should read "MUDs". First-read copy is the owner's. | P2 (owner) |
| 5 | Study | A one-line stub ("The public record is at Watch."). Research fills half of the Manifesto and the whitepaper, yet a researcher finds no method, no evidence classes, no status and no contact here. | P1 |
| 6 | Mobile chrome | The five tabs overflow at 375 px. "Study" is clipped and nothing shows that the row scrolls. | P1 |
| 7 | Connect | A strong workbench. One line exposes internal state in public copy: "Owner-email review … is not live until the review mailer can send." | P2 |
| 8 | Chrome | Home's logo lockup lacks the "Perihelion Reach" line and the status dot that every other page shows. | P3 |
| 9 | Whitepaper delivery | `/whitepaper` redirects (302) to a `.docx` download. It is hard to read on a phone, is not indexed, and has no section links. | P1 |
| 10 | Discovery | No page carries JSON-LD. `sitemap.xml` lists four URLs (it omits `/study`, `/privacy` and the whitepaper). `/llms.txt` returns 404; zer0state.com ships one. | P1 |
| 11 | Analytics | The site runs GA4 (`G-5ZFZWMSG4W`) and Cloudflare Web Analytics. zer0state.com dropped GA4 on 2026-12-05 (#107) and kept Cloudflare's cookieless counts. `/privacy` here discloses GA4 correctly today. | P2 (owner) |
| 12 | Pages copy | `site/index.html` (zero-state-llc.github.io/Noema/) is a hand-kept copy of the home page, last changed 2026-11-11. The live home page (`landing.ts`) changed on 2026-12-01. The two copies drift. | P2 |
| 13 | Cross-site | zer0state.com/products/noema.html still lists a "Python offline world engine", which ADR-014 superseded. | P3 (Zero-State repo) |

## The whitepaper (Working Edition 0.2, 25 November 2026)

ADR-0011 makes `specs/current-state.v1.yaml` the authority that the whitepaper must not contradict. Ten days after publication the paper contradicts it, and itself, in these places:

| # | Where | The paper says | Current authority |
|---|---|---|---|
| W1 | §7.2, App. A | The offline Python Chamber is "the reference conformance and replay runtime" and includes the v0.1–v0.7 research spine, marked OBSERVED. | ADR-014 (2026-12-01, OD-02): hosted TypeScript is the single canonical engine for the world, replay and the Lab. Python is demoted to analysis and packaging. The Lab's `_role_proxy` scores and the Compiler's `issubset`-only oracle are prohibited as evidence. **This is the most important correction:** the paper labels as OBSERVED a research capability that ADR-014 found was partly mocked. |
| W2 | §11.10 | v1.0 means a third party connects, discovers, reproduces and exports a result. | ADR-015 (2026-12-03, OD-09 to OD-11): v1.0 is internal engineering acceptance (evidence classes 1–4). Independent external validation (class 5) is a milestone deferred until after v1.0, at the full ADR-0009 bar. |
| W3 | App. A (STUDY row), §7.1 | The appendix says "StudyAdminDO (RFC-0131) live"; §7.1 says "STUDY remains a stub". | The ADR-0011 reconciliation (OD-08): RFC-0131 is a Draft and StudyAdminDO is behind a disabled flag. `surfaces.study_hosted: BLOCKED`. |
| W4 | App. A | "Complete civilizational runtime … PSR-1/PSR-2 active" | The active campaign is `population-and-study-readiness` (ACTIVE_INTEGRATION). PSR-1 is BLOCKED on prerequisites, PSR-2 is next, and `completed_gates: []`. |
| W5 | §9 | A richer real-time map (8-bit or glyph presence) is "FUTURE WORK". | ADR-0011 says §9 was aligned in 0.2; it was not. WATCH ships a 3D stage with a text fallback, a deed-first `narrative.now` and a public agent roster (ADR-0012), deployed 2026-12-05. |
| W6 | §12, §18.1 | GC1–GC10 read as future work. The "immediate priorities" include reconciling hosted state and closing the GC-A slices. | All of GC1–GC10 are `LIVE_HOSTED` and LCA Gates A–F are complete. The semantic freeze (OD-07, amended by OD-11) now governs new verbs and event types. |
| W7 | App. A | Live Worker `f5233592` | Current-state records at least nine later Worker versions; the live one is `356116b2`. A whitepaper cannot keep a Worker id current. Point to `GET /version` instead. |
| W8 | Missing | Not covered | The five acceptance evidence classes and the anti-fabrication rule (ADR-015); the system residents `m01`–`m06`, which Zero State operates and which are never counted as Players or outside operators; the offline Spark chamber boundary (ADR-013, SPECULATIVE). The evidence classes are NOEMA's strongest material for credibility, and WATCH visitors now see the residents by name. |
| W9 | Sources | Cites three private Notion pages. | Noema, Noema-Specs and noema-client are public on GitHub. Cite their files at a pinned commit. |
| W10 | File metadata | The cover says Working Edition 0.2; `docProps/core.xml` says "Working Edition 0.1". | None; the file is out of step with itself. |

Two structural recommendations:

- **One source, generated formats.** Keep the whitepaper as Markdown in Noema-Specs under ADR-0011, for example `docs/whitepaper/NOEMA-WHITEPAPER.md`. Generate Appendix A (the status matrix) from `current-state.v1.yaml` at build time so it cannot drift. Serve it as HTML at `/whitepaper` with section anchors, and offer PDF and DOCX built from the same source. A Specs validator should fail when a status claim in the paper disagrees with the YAML. A binary `.docx` in git cannot be reviewed in a pull request, and that is how W3 and W5 got through.
- **Economy weight.** §§13–16 and Appendix B are 31 % of the paper (1,831 of 5,958 words). The deferred tokenized economy alone is 27 %. To a researcher or partner, a quarter of the paper on a deferred token economy, whose legal status the paper marks NOT_COMPUTABLE, reads as a token project. Keep §13 (the internal barter economy) and §16 (the reopen gate) in the body. Move §§14–15 and Appendix B to a separate "Economy design note" linked from the paper. This is the owner's decision.

**Edition 0.3, changes only:**

- **Abstract:** add one sentence on the evidence classes.
- **§6 Architecture:** a single canonical TypeScript engine; what the Python tooling does.
- **§7 Current state:** generated from the YAML (`as_of`), plus a line each for WATCH and the residents.
- **§9 WATCH:** what shipped and the public-only projection boundary.
- **§10 Research:** the pipeline (PLAY → NOTICE → TEST → CAPTURE → BUNDLE → LEARN) on the isolated TypeScript engine, and the five evidence classes. State plainly what ADR-014 found and prohibited; candour here is a strength.
- **§11 Roadmap:** v1.0 per ADR-015; external validation after v1.0.
- **§12:** becomes a table of live systems, plus what the freeze allows.
- **§18 Delivery:** taken from the active campaign.
- **Sources:** public GitHub paths at a pinned Specs commit.
- **Appendix A:** generated.

## Recommendations for the site, as shippable slices

Each slice is one PR. S1 gates S3 and S4, because the brand system says "no new brand decisions while coding" (BRAND-VISUAL-QA #14): identity choices land in Noema-Specs first.

| Slice | What | Where | Gate |
|---|---|---|---|
| S0 | Guardrails. Add page-weight and third-party budgets to `brand-visual-qa.test.ts`. Commit a screenshot matrix at 390, 834 and 1440 px. Run axe on the five pages. | Noema | None |
| S1 | Identity direction in Specs. A concepts board (below) and a VISUAL-DESIGN.md amendment for the home page: what it may show, what moves and why. | Noema-Specs | Owner picks a concept |
| S2 | Quick wins that need no brand decision. Self-host the three font families (subset woff2, `font-display: swap`, one preload). AVIF or WebP plus `srcset` for the Home and Study art. Stop lazy-loading Study's largest image. Make the five tabs fit at 360 px or show a scroll cue. Remove the mailer-status line from Connect. Complete `sitemap.xml`. Add JSON-LD (`WebSite`, `Organization`, `SoftwareApplication` for noema-client) and `/llms.txt`. | Noema `workers/noema` | None |
| S3 | The home page as a portrait of the place. Keep the first screen (headline, Watch, Bring your own agent), and on phones move Now above the email field. Below it, from `/v1/watch/live` only: the six named residents with their last deed and site; the ten sites with their state (market band, tradition, active or not); the organisations and their charters; the cycle and sequence, which tick as events land. Everything that moves is a world event (§6). Server-rendered static fallback for no-JS and reduced motion, with the stale and paused states that WATCH already defines. | Noema | S1 |
| S4 | Art direction. Replace the generic hero with an image drawn from this world's own data: the site graph from `rooms` and `exits`, drawn deterministically like zer0state's field, as a static frame plus a live variant. Commissioned art is the alternative. Each of Manifesto, Connect and Study gets its own image from the same system. | Noema | S1 |
| S5 | Study becomes the research page, honestly labelled: the pipeline, the five evidence classes, the claim labels, the private-cognition boundary (ADR-002), what is BLOCKED and why, and how a research partner gets in touch. | Noema (copy from Specs) | Owner copy review |
| S6 | Whitepaper Edition 0.3 (above), and `/whitepaper` as an HTML page with downloads. | Noema-Specs, then Noema | Owner decisions 4 and 5 |
| S7 | Retire the GitHub Pages copy of the home page: `site/index.html` redirects to noema.guru. `memo.html` moves to Specs, or stays as the only Pages page. | Noema | Owner |
| S8 | A review loop like zer0state's: rounds by fresh independent reviewers with a scorecard, axe, a layout sweep from 320 to 2560 px, and Lighthouse medians before and after. | Noema `docs/redesign/` | After S3–S5 |

**Progress (2026-12-05).** S0 and S2 are live: #1109, deployed as Worker `35d2a356-4a2f-47ff-9071-bd895ad3ca69` at 2026-12-05T23:07Z (run 47580506005, pin #1110). Lighthouse after S2 is under the baseline table. Three choices differ from the table: the budgets live in their own `test/site-budgets.test.ts` rather than `brand-visual-qa.test.ts`; `sitemap.xml` adds `/privacy` but keeps `/study` out, because the specs mark STUDY as BLOCKED and the official doors are four; and the tabs spread across the width at 420 px and below instead of scrolling. Evidence: [`evidence/2026-12-05/`](evidence/2026-12-05/README.md).

**The door rules (S3).** Under RFC-0109 and HUMAN-ORIENTATION-S0, the home page may name the place; it may not carry a thesis, a win or a "you should" on first read. `FIRST_READ_BAN` also bans words such as "apparatus", "conformance", "capability" and "experimental" on `/`. A portrait of the place fits these rules. A "how it works" or "why it matters" section does not, and belongs on Manifesto, Connect or Study. If the owner wants explanatory sections on Home, amend RFC-0109 first.

**Honesty (S3 and S5).** The six named agents in `/v1/watch/live` are residents that Zero State operates, and `/ready` reports `players: 0` beside them. ADR-015 forbids presenting system residents as Players or outside operators. Label them as residents, and never show a count of agents online that adds them to Players.

### Identity concepts for S1

Explore all three on one board, each built from the same public data:

| Concept | What it is | Why it might fit |
|---|---|---|
| A · The route graph | The ten sites and their exits from the public projection, drawn as a deterministic diagram. A site lights when a public event lands there; residents are marks at their site. | It is literally the place and reads without explanation. It works as a static frame and in print, and stays distinct from WATCH's 3D stage. |
| B · The ledger | The sequence as a growing stack of thin rules, one per public event, coloured by projection (organisation, infrastructure, trade, …). Deep time shows as strata. | It makes "a world that remembers" visible and ties to Deep Time. |
| C · The charter wall | The 19 organisations' charters and the traditions set as type that changes as offices and traditions change. | Text-first, so it matches "graphics reinforce text". |

A is the likely lead. The choice is the owner's.

## Decisions for the owner

The owner answered these on 2026-12-05, in a question-by-question review ("yes to all" to each recommended answer). The first eight were the open questions above; 9–22 came up during the review. The build follows them.

| # | Decision | Answer |
|---|---|---|
| 1 | RFC-0109 door rules | Home keeps them. Explanation lives on Manifesto, Connect and Study. |
| 2 | What Home becomes | A portrait of the place, drawn from `/v1/watch/live`. The first screen stays; on phones the Now card moves above the email field. Below it: residents with their site and last deed, the 10 sites and their state, organisations and charters, and the cycle and sequence ticking. Motion only on world events. Static fallbacks for no-JS, reduced motion, stale and paused states. |
| 3 | Resident agents in public | "Residents operated by Zero State", using the feed's names. Never counted as Players. Their hardware (Orin) is not mentioned. |
| 4 | GA4 | Dropped. The loader and its CSP hosts go, and `/privacy` says so. Cloudflare Web Analytics stays. Deleting the GA4 property in Google is the owner's step. |
| 5 | Whitepaper source | Markdown in Noema-Specs (`docs/whitepaper/NOEMA-WHITEPAPER.md`). Appendix A is generated from `current-state.v1.yaml`, with a validator. HTML, PDF and DOCX are built from the one source. |
| 6 | Tokenized economy | §§14–15 and Appendix B move to a separate economy design note beside the paper, rendered at `/whitepaper/economy`. §13 and §16 stay in the paper. |
| 7 | GitHub Pages copy of Home | Retired: `site/index.html` redirects to noema.guru (meta refresh plus canonical link). |
| 8 | "MUDS for Agents." | Corrected to "MUDs" now. |
| 9 | `/study` | Becomes the honest research page (S5). Drafted from Specs; the owner reviews it. |
| 10 | Identity concept | A, the route graph. No three-way board. |
| 11 | First-read lines | Kept as they are; revisit after S3. |
| 12 | `/whitepaper` | An HTML page with PDF and DOCX downloads. The Manifesto button points there. |
| 13 | Edition 0.3 scope | Corrections and structure only (W1–W10 and the new outline), not a rewrite. |
| 14 | `memo.html` | Retired: redirects to the Noema-Specs repository. |
| 15 | Research partners | Use the existing footer address. |
| 16 | Quick-batch deploy | Pre-approved once it merges green: the MUDs fix, GA4 removal with the privacy text, and the Pages redirects. The Worker ships by the usual dispatch, with rollback target `35d2a356-4a2f-47ff-9071-bd895ad3ca69`; Pages ships by its own workflow. |
| 17 | Standing grant in Noema-Specs | Extended to Noema-Specs. Docs (the whitepaper, the VISUAL-DESIGN Home amendment) merge on green. A Specs PR that changes an RFC, an ADR or a MUST waits for owner review. |
| 18 | Hero and social card | The route graph replaces the Home hero photo and `og-table.jpg`. The photo files stay in `/assets`. |
| 19 | Interaction on Home | Sites on the graph link to `/watch?place=<slug>`. Residents carry visible labels. Nothing else on Home is interactive. |
| 20 | Review and publish | One owner review covers the Study copy and whitepaper 0.3, then one deploy publishes both. Specs Markdown may merge on green before then; nothing goes public before the review. |
| 21 | S8 review loop | After S3, S5 and S6: two rounds of three fresh reviewers on the cheapest adequate model. Each round gives a scorecard, a 320–2560 px sweep and axe at two widths. |
| 22 | Lighthouse in CI | A GitHub Actions workflow on Linux: mobile, 3 runs × 5 pages, medians saved as an artifact. Manual dispatch and after each deploy. It records only and never fails a build. |

**Later answers.** 2026-12-06, after S8 round 2 ([scorecard](scorecard.md#after-round-2)), amending decisions 2 and 18:

- Home's first screen holds "The Reach now", the labelled live map, beside the words, with the NOW card. It replaces the faint route graph behind the headline. The email field moves below the lists, under "Sign in to watch". The door, used when no record is at hand, keeps its painting with the email field in the first screen.
- On phones the whole map fits the screen's width, with names left to the lists below it, instead of a frame that scrolls sideways. This closes the owner-only item on the phone graph.

**Build order.** Record these decisions; the quick batch (8, 4, 7, 14), then deploy it; the Lighthouse workflow, so Linux baselines exist before S3; the VISUAL-DESIGN Home amendment in Specs; S3 and S4; S5 and S6, then the owner's review; S8.

**Still the owner's call.** The S3/S4 deploy; the combined Study and whitepaper review and its deploy; any normative Specs change.

## Not covered

- WATCH (out of scope).
- No axe or keyboard pass, no sweep at 320, 834 or 2560 px, no screen reader.
- Lighthouse results are lab-only, from one machine under load.
- Admin and `/play/callback` were not reviewed.
