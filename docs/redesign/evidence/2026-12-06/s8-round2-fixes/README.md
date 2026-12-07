# S8 round-2 fixes: 2026-12-06

Local Worker (`wrangler dev`) on branch `fix/s8-round2` over main `d8af90d4`, headless Chrome. Study's request to
`/v1/watch/live` was answered with production's public WATCH record (10 sites). Raw results: [browser-check.json](browser-check.json).

| File | What it shows |
|---|---|
| `economy-390-eyebrow.webp` | The economy note's eyebrow at 390 px: two lines that wrap as text (three ragged columns before). |
| `whitepaper-1440-top.webp` | The whitepaper at 1440 px: no in-text Contents beside the sections list; the list's last entry fades at its foot. |
| `study-figure-390.webp` | Study's figure at 390 px: the counts line at 10.5 px, no caption. |
| `study-figure-1440.webp` | Study's figure at 1440 px: the caption and compass in the lighter brass. |

| Check | Result |
|---|---|
| Economy note's eyebrow | 1 line at 1440 px, 2 at 390 px, 3 at 320 px, each wrapping as text |
| Whitepaper's in-text Contents | hidden at 1200, 1440 and 2560 px, where the sections list shows; shown at 390 and 1199 px and in print |
| The sections list | scrolls at 1200 px and up; its foot fades over 40 px; scrolled to its end, its last entry sits above the fade |
| Study's counts line, as drawn | 10.9 px at 1440 and 834 px (unchanged); 10.5 px at 390 and 320 px (7.2 px before) |
| Study's caption | 10.9 px at 1440 and 834 px, 79 units clear of the counts at 1440 px; left out below 520 px |
| Caption and compass contrast | 6.2:1 on the figure's ground (3.5:1 and 2.0:1 before), checked in `page-art.test.ts` |
| Sideways overflow | 0 on every page and width checked |
| axe-core 4.14.0, colour contrast on | 0 violations: the economy note, the whitepaper and Study at 390 and 1440 px |
| Console errors | none |

## Production, Worker `ef774dbb`, after the deploy

Deployed with the owner's OK by run 47711287122 at 2026-12-06T22:39:42Z. Checked on noema.guru at 22:41Z in headless Chrome. The before column is Worker `33e27b6f`, measured the same way at 22:35Z. Raw results: [../home-map-hero/live-browser-check.json](../home-map-hero/live-browser-check.json).

| Check | Before (`33e27b6f`) | After (`ef774dbb`) |
|---|---|---|
| Economy note's eyebrow | 4 lines at 320 px, 3 at 390 px | 3 at 320 px, 2 at 390 px, wrapping as text |
| Whitepaper's in-text Contents beside the sections list (1200, 1440, 2560 px) | shown | hidden; still shown at 390 and 1199 px and in print |
| The sections list's last entry, scrolled to the end at 1440 px | its bottom at 901 px, on the list's bottom edge, with no fade | its bottom at 861 px, above the 40 px fade |
| Study's counts line | 7.2 px at 390 px, 5.8 px at 320 px | 10.5 px at both; the caption left out there |
| axe-core 4.14.0 at 390 and 1440 px | 0 violations | 0 violations |
| Sideways overflow, console errors | 0, none | 0, none |
