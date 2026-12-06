# Study's route-graph art (S4, the last page): 2026-12-06

Local Worker (`wrangler dev`) on branch `feat/study-art` over main `f5ac6517`, headless Chrome, device scale 1. The
page's request to `/v1/watch/live` was answered with production's public WATCH record of 2026-12-06 (10 sites), held
back 3 s so the still frame could be captured first. The local demo world has only 3 rooms, one with a different id,
so without that record the trace falls back to its own layout (as designed).

| File | What it shows |
|---|---|
| `study-art-1440.webp` | The figure at 1440 px: the still frame before the record arrives, the live trace after, and low noise. |
| `study-art-390.webp` | The same three frames at 390 px. |
| `study-top-1440.webp`, `study-top-390.webp` | The viewport around the figure with the live trace drawn. |

| Check | 390 px | 1440 px |
|---|---|---|
| Live trace circles exactly on the still's dots (`page-art.test.ts` checks every site's node) | 29 of 38 | 29 of 38 |
| Still frame after the trace draws | hidden (opacity 0) | hidden (opacity 0) |
| Low noise | trace hidden, still shown | trace hidden, still shown |
| Image requests | none (one inline `data:` icon) | none |
| Largest paint | text (`p`) | text (`p`) |
| axe-core 4.14.0 in Chrome, WCAG 2.2 AA tags, colour contrast on | 0 violations | 0 violations |
| Sideways overflow | 0 | 0 |
| Console errors | none | none |

Study's HTML as rendered: 62,862 B (main: 64,232 B; ceiling 64 KiB). The still adds about 1.5 KB; dropping the inline
script's indentation saves about 3.5 KB.
