# Study as the research page (S5, #1116): 2026-12-06

Local Worker (`wrangler dev`) with #1116 and #1118 merged on main `8a9bcdb8`, Chrome headless, device scale 1,
full page. The status badge reads DEMO because the local Worker runs a demo world.

| File | What it shows |
|---|---|
| `study-1440.webp` | The whole page at 1440 px (3,865 px tall). |
| `study-390.webp` | The whole page at 390 px (5,658 px tall). |

| Check | 390 px | 1440 px |
|---|---|---|
| axe-core 4.14.0 in Chrome, WCAG 2.2 AA tags, colour contrast on | 0 violations | 0 violations |
| Sideways overflow | 0 | 0 |
| Console errors | none | none |

Every factual line comes from Noema-Specs (whitepaper 0.3, `specs/current-state.v1.yaml`, ADR-002, ADR-013,
ADR-014, ADR-015). Specs `main` is still `1a827d6`, and none of those sources changed after `4eca64e`, the commit the
copy was drafted from.
