# Home's map hero: 2026-12-06

The owner said yes to the S8 round-2 owner questions 1 and 2 ([scorecard](../../../scorecard.md#after-round-2)):

1. "The Reach now", labelled and live, is Home's first screen, with the NOW card beside it. It replaces the faint constellation, and the email field moves below the lists.
2. On phones the whole map fits the screen's width, and the lists below it carry the names. This replaces the frame that scrolled sideways.

Home was rendered by `landingHtml()` from production's public WATCH record (10 sites, 6 residents, cycle 24,656). The local Worker (`wrangler dev`) on branch `feat/home-map-hero` served it, in headless Chrome. Page requests to `/v1/watch/live` got the same record. Raw results: [browser-check.json](browser-check.json).

| File | What it shows |
|---|---|
| `home-1440-top.webp` | 1440 px: the words and the NOW card on the left; the labelled map on the right, with its cycle, sequence and LIVE mark. |
| `home-1440-full.webp` | 1440 px, the whole page: the hero; the residents, sites and organisations; then "Sign in to watch" with the email field. |
| `home-1280-top.webp` | 1280 px, the narrowest two-column hero. |
| `home-834-top.webp` | 834 px: one column, with the map under the words and the NOW card after it. |
| `home-390-top.webp` | 390 px: the words, then the top of the map in the first screen. |
| `home-390-full.webp` | 390 px, the whole page: the map fits the width, with dots and routes and no names. The lists follow, then the email field. |
| `door-390-top.webp` | The door (no record at hand), unchanged: the painting, with the email field in the first screen. |

| Check | Result |
|---|---|
| Widths checked | 320, 390, 600, 601, 760, 834, 960, 961, 1024, 1279, 1280, 1440, 1920 and 2560 px |
| The map's place | Beside the words from 1280 px up: 776 px wide at 1440 px, from 269 to 703 px of a 900 px screen. From 961 to 1279 px it sits under the words and the NOW card (top 580–603 px). From 601 to 960 px it sits under the words (top 547–648 px), with the NOW card after it. |
| Site names, as drawn | 15.5 px at 1440 px and up, 14.1 px at 1280 px, 14.3–19.3 px from 961 to 1279 px, 12.3–17.0 px from 601 to 960 px. Left out at 600 px and below. |
| Resident names, as drawn | 12.0 px at 1440 px, 10.9 px at 1280 and 834 px, 11.6–15.7 px from 961 to 1279 px. Left out at 760 px and below, where the residents list follows the map. |
| Labels overlapping | None at any width. At 960 px three pairs of resident names touched until their size went from 15 to 14 units there. |
| Text cut off at the screen's edge | None |
| Site dots | 7 px at 320 px, 9 px at 390 px, 13 px at 600 px. Each site's link holds its dot and its name. |
| Sideways overflow | 0 at every width |
| The email field | Below the lists, under "Sign in to watch", at every width. The door keeps it in its first screen. |
| axe-core 4.14.0, colour contrast on | 0 violations on Home at 390 and 1440 px and on the door at 390 and 1440 px |
| Console errors | None |
| HTML size | 68,219 B with the record (72 KiB budget); the door 46,776 B (48 KiB budget) |

Not in this change: keeping the record copy for an hour, labelled stale, to make the door rarer. The owner has not answered that part of question 1. Home still shows the door when no record is at hand within 1.2 s and no copy is under 10 minutes old.

## Production, Worker `ef774dbb`, after the deploy

Checked on noema.guru at 2026-12-06T22:41Z in headless Chrome, with production's own WATCH record. Every width got the record's Home on the first request. The before column is Worker `33e27b6f`, measured the same way at 22:33Z. Raw results, with Connect and the round-2 fixes: [live-browser-check.json](live-browser-check.json).

| Check | Before (`33e27b6f`) | After (`ef774dbb`) |
|---|---|---|
| The map's top at 1440 px (900 px screen) | 1041 px, below the first screen | 259 px, in the first screen (`live-home-1440-top.webp`) |
| The map at 390 px | a 736 px frame scrolling sideways; 8 names cut off at the screen's edge | 358 px, the screen's width; no names cut off (`live-home-390-top.webp`) |
| The map at 320 px | 736 px; 10 names cut off | 288 px; none cut off |
| Labels overlapping | 4 pairs at 320 and 390 px | none at 320, 390, 834, 960, 1280, 1440 or 2560 px |
| The email field | in the first screen | below the lists at every width |
| Sideways overflow | 0 | 0 |
| axe-core 4.14.0 at 390 and 1440 px | 0 violations | 0 violations |
| Console errors | none | none |
| Home's HTML | 67,575 B | 68,526 B (72 KiB budget) |
