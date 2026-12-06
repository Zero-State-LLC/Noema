# S8 round-1 fixes: 2026-12-06

Local Worker (`wrangler dev`) on branch `feat/s8-round1-fixes` over main `f2c59826`, headless Chrome. Study's request to
`/v1/watch/live` was answered with production's public WATCH record (10 sites).

| File | What it shows |
|---|---|
| `study-figure-1440.webp` | Study's live trace at 1440 px: site names at 11.5 px (6.6 px before). |
| `study-figure-390.webp` | The same at 390 px: dots, routes and counts, no names. |
| `whitepaper-1440-scrolled.webp` | The whitepaper 6,000 px down: the sections list stays beside the text. |
| `economy-1440-top.webp` | The economy note: its 3 sections and their subsections beside the text. |

| Check | Result |
|---|---|
| Study's site names, as drawn | 11.5 px at 1440 and 834 px (figure 582 and 774 px wide); left out at 390 px (figure 356 px) |
| Study's counts line | 10.9 px at 1440 and 834 px; 7.2 px at 390 px |
| Sections list shown | from 1200 px up, on both pages; hidden at 320, 390, 1024 and 1199 px; never printed |
| Sections list after scrolling 6,000 px | stays in view (sticky) |
| A sections link | lands with its heading 16 px below the top (its `scroll-margin-top`) |
| Footer link to `/whitepaper` | on Home, Manifesto, Connect, Study, Privacy, the whitepaper and the economy note |
| Sideways overflow, 320–2560 px | 0 on both whitepaper pages; 0 on Study at 390, 834 and 1440 px |
| axe-core 4.14.0, colour contrast on | 0 violations: Study, the whitepaper and the economy note at 390 and 1440 px |
| Console errors | none |

## Production (Worker `33e27b6f`, after the deploy)

Run 47705013774 deployed main `3b97beea` (#1133 and #1136) at 2026-12-06T21:39:34Z. Headless Chrome against
https://noema.guru with production's own WATCH record (no stub).

| Check | Result |
|---|---|
| `/version` and `/ready` | `33e27b6f-efde-4e59-bd01-441d38c3c5b5`; 200, ACTIVE, HEALTHY |
| Study's figure, served | the still route graph (`study-still`) with `data-sites`; no image in the figure |
| Study's site names, as drawn | 11.5 px at 1440 and 834 px; left out at 390 px. Counts line 10.9 px and 7.2 px ([1440 px](live-study-figure-1440.webp)) |
| Sections list shown | from 1200 px up on both whitepaper pages; hidden at 320, 390, 1024 and 1199 px |
| A sections link | lands with its heading 16 px below the top, on both pages |
| Footer link to `/whitepaper` | on all seven pages |
| Sideways overflow | 0 on every page and width checked |
| axe-core 4.14.0 | 0 violations: Study, the whitepaper and the economy note at 390 and 1440 px |
| Console errors | none |
| Lighthouse mobile, run 47705271529 (3 runs a page) | Study 98, LCP 2,074 ms (2,003 ms before), CLS 0.023, 133 KiB (138 KiB before: the picture is gone). Home 97, Manifesto 98, Connect 98, Privacy 99, LCP 1.9–2.2 s. No failures. The workflow does not cover the whitepaper pages until #1134 |
