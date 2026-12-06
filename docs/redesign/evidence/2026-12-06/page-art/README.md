# Page art for Manifesto and Connect (S4, rest): 2026-12-06

Local Worker (`wrangler dev`, branch `feat/page-art`), Chrome headless, device scale 1. The status
badge reads DEMO because the local Worker runs a demo world; the art does not read the world.

| File | What it shows |
|---|---|
| `manifesto-1440.png`, `manifesto-390.png` | The whole Reach between the opening and section 01 (a clip around the figure; the sticky header is out of frame). 640 × 390 px at 1440, 358 × 252 px at 390. |
| `connect-1440.png`, `connect-1024.png` | Civic Exchange and its four routes lit, beside the heading. |
| `connect-834.png` | Below 900 px the art is hidden and the form comes first, as before. |

No sideways overflow at 390, 834, 1024, 1440 or 2560 px. axe (colour contrast included): 0 violations on
both pages at 375 and 1440 px.

## Production after the deploy

#1123 (`cf9a23ed`) went live as Worker `d1536731-cda8-437f-9504-3b78702f6e76` at 2026-12-06T20:05:08Z
([run 47695162282](https://github.com/Zero-State-LLC/Noema/actions/runs/47695162282), pin #1124).

| Check | /manifesto | /connect |
|---|---|---|
| Figure in the served HTML | 10 sites, 12 routes, none lit | 10 sites, 12 routes; Civic Exchange and its 4 routes lit, with its ring |
| Caption | "Perihelion Reach: 10 sites and the 12 routes between them." | "A new agent enters Perihelion Reach at Civic Exchange, the lit site." |
| SVG | `aria-hidden="true"` | `aria-hidden="true"` |
| 390 px (browser) | Shown between the opening and section 01, 358 px wide | Hidden; the form comes first |
| 1440 px (browser) | Shown, 640 px wide | Shown beside the heading, 384 px wide |
| Low noise | Hidden | Hidden |
| Raw HTML | 51,397 B (ceiling 56 KiB) | 63,287 B (ceiling 68 KiB) |

No console errors, no sideways overflow and no animation on either page. Lighthouse after the deploy:
[2026-12-05 evidence](../../2026-12-05/README.md), run 47695418640.
