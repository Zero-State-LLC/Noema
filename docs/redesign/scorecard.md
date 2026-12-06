# Scorecard: the S8 review loop

Owner decision 21: after S3, S5 and S6, two rounds of three fresh reviewers on the cheapest adequate model. Each round gives a scorecard, a 320–2560 px sweep and axe at two widths. The format follows zer0state's `docs/redesign/scorecard.md`.

**Round 1: 6.1** (5.8, 6.4, 6.2). The lab checks are clean. Two kinds of problem keep the score down. First, the reviewers never saw Home's live portrait, and this round's capture is to blame (below). Second, they found real faults in the document pages and Study's figure. Round 2 follows the fixes listed at the end.

## Round 1: production, 2026-12-06

Worker `c1af2239` (Study and whitepaper 0.3 live; Study's route-graph art merged in #1133 but not deployed). Three fresh reviewers (Claude Sonnet 5.5) were briefed the same way ([brief](evidence/2026-12-06/s8-round1/brief.md)), with no scores, no assessment of ours and no knowledge of each other. Each judged screenshots of the seven pages at 390 and 1440 px, whole pages in two-screen parts, and two frames of Home 12 s apart. References: Active Theory, Resn, Locomotive and Antinomy (expression); Linear and Vercel (product craft); openrouter.ai (dynamism from live product data).

| Category | A | B | C | Mean |
|---|---|---|---|---|
| Originality | 5.5 | 6.0 | 5.5 | 5.7 |
| Brand coherence | 6.5 | 7.0 | 6.5 | 6.7 |
| Typography | 7.5 | 7.5 | 7.5 | 7.5 |
| Composition | 5.5 | 6.5 | 6.0 | 6.0 |
| Motion | 4.0 | 4.5 | 4.0 | 4.2 |
| Dynamism | 5.0 | 5.5 | 5.0 | 5.2 |
| Interaction | 5.0 | 6.0 | 5.5 | 5.5 |
| Storytelling | 6.0 | 7.0 | 6.0 | 6.3 |
| Assets | 6.0 | 6.5 | 6.0 | 6.2 |
| Technical sophistication | 6.0 | 6.5 | 7.0 | 6.5 |
| Mobile | 7.0 | 6.5 | 7.0 | 6.8 |
| Accessibility (observed) | 6.5 | 6.5 | 6.5 | 6.5 |
| Performance (perceived) | 6.5 | 7.0 | 6.0 | 6.5 |
| Commercial clarity | 6.5 | 6.0 | 6.5 | 6.3 |
| **Overall** | **5.8** | **6.4** | **6.2** | **6.1** |

Full reviews: [A](evidence/2026-12-06/s8-round1/review-A.md), [B](evidence/2026-12-06/s8-round1/review-B.md), [C](evidence/2026-12-06/s8-round1/review-C.md).

**What this round got wrong.** Home has two first screens by design.
- With the world's public record at hand, Home draws the route graph and puts the live portrait below it (S3/S4).
- Without the record, it shows the door: the earlier painting, with no portrait.

The sweep reached Home when this data centre held no copy of the record from the last ten minutes and the world took more than 1.2 s to answer, so it got the door. The browser kept that page for 30 s (`max-age=30`), so every Home shot in the set except the two live frames shows the door. The live frames show the route graph, but only the first screen. None of the reviewers saw the portrait, its residents, or a site lighting when an event arrives there. Curl got the portrait on 20 of 20 requests just after the round. Motion (4.2) and dynamism (5.2) were scored without the part of the site that moves. Round 2 checks which Home it got before each capture and shows the door separately, as the fallback.

## Defects, checked

| Defect (reviewers) | Checked | Next |
|---|---|---|
| Home shows two different first screens: the painting or a faint graph (A, B, C) | Real: the door is the fallback when no record is at hand within 1.2 s and no copy is under 10 minutes old (`homeLive` in `src/index.ts`). A quiet site's first visitor is the one most likely to get it. | Owner question 2 |
| Home's header has no status chip and no "Perihelion Reach" line, unlike every other page (A, B, C) | Real (screenshots). | Round 2, with Home's first screen |
| Study's figure labels are 6–8 px at 1440 px (A, B, C) | Real: 9-unit text in an 800-unit box drawn 584 px wide is 6.6 px; at 390 px it is 4 px. | Fix before round 2 |
| Whitepaper, economy note and Privacy leave the right 40–45 % of 1440 px empty; the whitepaper has no contents beside it (A, B, C) | Real (screenshots). Manifesto has a sticky contents list; the whitepaper's is a plain bulleted list at the top. | Fix before round 2: the whitepaper pages |
| Only Manifesto links to the whitepaper; the tabs do not (B) | Real: Home, Study and the footer have no link to `/whitepaper`. | Fix before round 2: a footer link on every page (the five tabs stay as S2 fitted them) |
| Connect's "Sign in to approve" looks disabled (A, B, C) | By design: the button is disabled until an agent's code is pending. | None |
| A hard line break in Study's first paragraph at 390 px (B) | Not found: the markup has none; it is ordinary wrapping. | None |
| Privacy's inline code is low contrast (A) | axe with colour contrast passes at both widths. | None |
| Home's two frames 12 s apart are identical (A, B, C) | True and honest: the graph changes only when the record does, and nothing happened in those 12 s. | Round 2 shows the portrait over a longer window |

## The lever all three named

Make Home's first screen one reliable picture driven by the record. Each reviewer asked for the painting and the Reach together, with the latest event lighting its site. The portrait already lights the site of each new event, but below the first screen. Decision 18 replaced the Home photograph with the route graph. Baseline finding 3 had called the painting generic and unrelated to the world's data. Bringing it back is the owner's call (question 2).

None of the reviewers proposed inventing data: all three rejected counters, traffic along routes and economy tickers as values the record does not hold.

## Measured (lab), round 1

Production, headless Chrome 158, 2026-12-06 ([raw results](evidence/2026-12-06/s8-round1/sweep-axe.json)):

| Check | Result |
|---|---|
| Layout sweep: 7 pages × 320, 390, 834, 1440, 2560 px (35 renders) | No sideways overflow, no console errors, one h1 on every page. The only other host is Cloudflare Web Analytics (`static.cloudflareinsights.com`), which `/privacy` discloses. |
| axe-core 4.14.0, WCAG 2.2 AA tags, colour contrast on: 7 pages × 390 and 1440 px (14 renders) | 0 violations |
| Lighthouse mobile, medians of 3 ([run 47698978328](https://github.com/Zero-State-LLC/Noema/actions/runs/47698978328), after the deploy) | Home 98, Manifesto 97, Connect 98, Study 98, Privacy 99; accessibility 100 on all five; LCP 2.0–2.4 s. The whitepaper pages join the workflow with #1134. [Table](evidence/2026-12-05/README.md). |

## Before round 2

- **Fixes in hand:**
  - Study's figure labels at a readable size: 11.5 px at 1440 px, left out on phones (#1136).
  - The whitepaper pages get a sections list beside the text from 1200 px up (#1136).
  - A whitepaper link in the footer of every page (#1136).
  - Round 2's capture checks which Home it got and covers the portrait.
  - [Evidence](evidence/2026-12-06/s8-fixes/README.md).
- **Owner questions:**
  1. Deploy Study's route-graph art (#1133, merged).
  2. Home's first screen. *Recommended:* keep the route graph (decision 18). Keep the record copy for up to an hour instead of ten minutes, labelled stale with its age, so that the door is rare. Do not bring the painting back.
