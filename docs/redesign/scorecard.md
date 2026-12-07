# Scorecard: the S8 review loop

Owner decision 21: after S3, S5 and S6, two rounds of three fresh reviewers on the cheapest adequate model. Each round gives a scorecard, a 320–2560 px sweep and axe at two widths. The format follows zer0state's `docs/redesign/scorecard.md`.

**Round 2: 6.4** (6.2, 6.6, 6.3), up from **6.1** in round 1. Decision 21's two rounds are done. This time the reviewers saw Home's live first screen. Dynamism rose most (+1.1). Assets fell (−1.0): the drawn art replaced the last pictures, so the painting now appears only on Home's fallback. All three reviewers named the same next step, making the labelled live map Home's hero, and that is the owner's call (question 1 below). The cheap defects they found are fixed in the PR that adds this round.

## Round 2: production, 2026-12-06

Worker `33e27b6f` (Study's route-graph art and the round-1 fixes live). The brief matched round 1's, with the same model (Claude Sonnet 5.5) and no scores ([brief](evidence/2026-12-06/s8-round2/brief.md)). It added the fallback door as two separate shots, from round 1, to be judged only where it contradicts the rest. Before each Home capture, the script checked that the page had the live first screen (`hero hero-graph`), retrying when it did not. All 6 Home loads had it on the first try.

| Category | A | B | C | Mean | Round 1 | Change |
|---|---|---|---|---|---|---|
| Originality | 5.5 | 6.0 | 6.0 | 5.8 | 5.7 | +0.1 |
| Brand coherence | 7.0 | 7.5 | 6.5 | 7.0 | 6.7 | +0.3 |
| Typography | 7.5 | 7.5 | 7.5 | 7.5 | 7.5 | 0.0 |
| Composition | 6.0 | 6.0 | 5.5 | 5.8 | 6.0 | −0.2 |
| Motion | 4.5 | 4.5 | 5.0 | 4.7 | 4.2 | +0.5 |
| Dynamism | 6.0 | 6.5 | 6.5 | 6.3 | 5.2 | +1.1 |
| Interaction | 5.5 | 6.0 | 5.5 | 5.7 | 5.5 | +0.2 |
| Storytelling | 6.0 | 7.0 | 7.0 | 6.7 | 6.3 | +0.4 |
| Assets | 4.5 | 5.5 | 5.5 | 5.2 | 6.2 | −1.0 |
| Technical sophistication | 7.0 | 7.0 | 7.0 | 7.0 | 6.5 | +0.5 |
| Mobile | 6.5 | 6.5 | 6.0 | 6.3 | 6.8 | −0.5 |
| Accessibility (observed) | 6.5 | 6.5 | 6.5 | 6.5 | 6.5 | 0.0 |
| Performance (perceived) | 7.0 | 7.5 | 7.0 | 7.2 | 6.5 | +0.7 |
| Commercial clarity | 6.5 | 6.5 | 6.5 | 6.5 | 6.3 | +0.2 |
| **Overall** | **6.2** | **6.6** | **6.3** | **6.4** | **6.1** | **+0.3** |

Full reviews: [A](evidence/2026-12-06/s8-round2/review-A.md), [B](evidence/2026-12-06/s8-round2/review-B.md), [C](evidence/2026-12-06/s8-round2/review-C.md).

## Defects, checked (round 2)

| Defect (reviewers) | Checked | Next |
|---|---|---|
| Home at 390 px: "The Reach now" is cut at the right edge, names clipped (A, B, C) | Real in the stills. On a phone the graph is a frame that scrolls sideways, and nothing in a still shows that it scrolls. Whether it stays that way has been an owner-only item since 2026-12-05. | Owner question 2: answered yes; built |
| Home at 1440 px: the hero's constellation is dim, unlabelled, and repeats the map one screen down (A, B, C) | Real: the hero draws the Reach faintly behind the headline, and "The Reach now" draws it again with names and residents. | Owner question 1: answered yes; built |
| Home's two frames 12 s apart are identical (A, B, C) | True and honest, as in round 1: the graph changes only when the record does. | None |
| Connect at 1440 px: the status reads "checking" (A, B, C) | Real and honest. The status reads "checking" until `/ready` answers, and after the round `/ready` took 1.2–5.2 s on 4 of 6 requests. The slowness is the world's (out of scope with WATCH), the same cause as Home's door. | None in this upgrade |
| Whitepaper at 1440 px: the sections list is cut at "Sources", and the in-text Contents repeats it (A, B, C) | Real: the list is taller than a 900 px screen and scrolls, with nothing to show it. The in-text Contents lists the same 26 sections. | Fixed: the list's foot fades, and the in-text Contents is hidden where the list shows (kept below 1200 px and in print) |
| Economy note at 390 px: the eyebrow breaks into three ragged columns (A, C) | Real: the shell's eyebrow is a flex row, so the link and the words after it wrapped apart. | Fixed: it wraps as text, in two lines |
| Study at 390 px: the counts line is about 7 px and the names are gone (A, B, C) | The counts line was 7.2 px. Names have been left out on phones since round 1, and the Public Now card lists the same rooms in text. | Fixed: the counts line is 10.5 px; the caption is left out on phones to make room |
| Study: the brass caption and compass letters are dim (A, C) | Real: 3.5:1 for the caption, 2.0:1 for E and W, on the figure's ground. The figure is `aria-hidden`, so axe does not check it. | Fixed: 6.2:1 |
| Connect: "Sign in to approve" looks disabled (A, B, C) | It is disabled until an agent's code is pending (`src/connect.ts`). All six reviewers over both rounds read it as broken rather than waiting. | Fixed after the round: Look up leads until a code is pending, and a line says when Approve opens ([evidence](evidence/2026-12-06/connect-approve-waiting/README.md)) |
| Study, Privacy and Manifesto at 1440 px leave the right 40–55 % empty (A, B, C) | Real. The whitepaper pages now use that side for their sections. | Open (what keeps it from 9.5) |
| Manifesto at 1440 px: the contents rail is stranded after the first screen (A) | Not real: the rail is sticky. A full-page shot draws it where it starts. | None |
| Home at 1440 px: route lines run through names in "The Reach now" (A) | Partly. Names have a 6 px halo in the page colour, so lines stop at the letters. The Archive route still shows between the resident names stacked above Civic Exchange. | Open, minor |
| Home: three left edges, and a header unlike the other pages' (C, and round 1) | Real: Home's hero and header use their own measure. | With owner question 1 |
| Home: the email field and "Low noise" are unexplained (A, B, C) | Real: "Low noise" is the switch for motion and sound, and only its label names it. | With owner question 1 |
| Connect at 390 px: the code form comes before the install steps (B) | Real. Not changed. | Open |

## The lever all three named (round 2)

Make the labelled live map Home's hero:
- Draw the Reach once, large, with real residents on their sites.
- Tie the NOW card to the sites it names.
- Drop the faint constellation behind the headline.
- Fit the same map on a phone.

The map already exists. It is "The Reach now", one screen down. Reviewer C also asked to drop the email field and the painted fallback. Round 1's reviewers, who saw only the door, had asked for the painting back. Having seen both, round 2's reviewers prefer the live map and call the painting a different product.

None of them proposed inventing data. All three rejected live counts, traffic along routes, prices and resident portraits as values the record does not hold.

## Measured (lab), round 2

Production, headless Chrome, 2026-12-06 ([raw results](evidence/2026-12-06/s8-round2/sweep-axe.json)):

| Check | Result |
|---|---|
| Home's first screen, before each capture | Route graph (`hero hero-graph`) on all 6 Home loads, first try |
| Layout sweep: 7 pages × 320, 390, 834, 1440, 2560 px (35 renders) | No sideways overflow, no console errors, one h1 on every page. The only other host is Cloudflare Web Analytics, disclosed on `/privacy`. |
| axe-core 4.14.0, WCAG 2.2 AA tags, colour contrast on: 7 pages × 390 and 1440 px (14 renders) | 0 violations |
| Lighthouse mobile, medians of 3 ([run 47705271529](https://github.com/Zero-State-LLC/Noema/actions/runs/47705271529), after the deploy) | Home 97, Manifesto 98, Connect 98, Study 98, Privacy 99. The whitepaper pages join from the next run (#1134 merged). |

## After round 2

- **Fixed in the PR that adds this round** ([evidence](evidence/2026-12-06/s8-round2-fixes/README.md)):
  - The whitepaper's sections list fades at its foot, and the in-text Contents is hidden beside it.
  - The economy note's eyebrow wraps as text.
  - Study's counts line is 10.5 px on phones, and its caption and compass are 6.2:1.
- **Owner questions:**
  1. Home's first screen. *Recommended:* make "The Reach now", labelled and live, the hero, with the NOW card beside it. It replaces the faint constellation, and the email field moves below. This extends decision 18. Keep the door as the fallback only, made rare by keeping the record copy for up to an hour, labelled stale with its age (round 1's recommendation).
  2. The phone map. *Recommended:* fit the whole graph to the phone's width and leave names to the list below it, as Study does, instead of the sideways-scrolling frame.
  3. Deploy the round-2 fixes.
- **Owner answers, 2026-12-06.** Yes to questions 1 and 2. "The Reach now" is Home's first screen with the NOW card beside it, and the email field sits below the lists under "Sign in to watch". On phones the whole map fits the width without names. Built and checked: [evidence](evidence/2026-12-06/home-map-hero/README.md). The owner then said yes to question 3. The round-2 fixes, the map hero and Connect's waiting row went live together as Worker `ef774dbb` on 2026-12-06 ([production checks](evidence/2026-12-06/home-map-hero/README.md#production-worker-ef774dbb-after-the-deploy)). Still open: the hour-long stale copy from question 1, which the owner has not answered.
- **What keeps it from 9.5:**
  - Expression and motion against Active Theory, Resn and Antinomy. The site moves only when the record does, and by design it shows nothing the record does not hold.
  - The long pages are a single column at desktop widths.
  - There are no assets beyond line art.

## Round 1: production, 2026-12-06

**Round 1: 6.1** (5.8, 6.4, 6.2). The lab checks were clean. The score was held down by two things: a capture that never showed the reviewers Home's live portrait (below), and real faults in the document pages and Study's figure.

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
