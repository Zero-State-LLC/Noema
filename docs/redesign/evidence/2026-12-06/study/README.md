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

## Production after the deploy

Deployed with the whitepaper route (#1118) as Worker `c1af2239-0886-447c-bfae-e5b3fd1e5993` at 2026-12-06T20:39Z
(run 47698752656, pin #1128).

| Check | Result |
|---|---|
| `GET /study` | 200, `text/html`, `no-store`, 64,872 B, one h1 |
| Key lines in the served HTML | "Hosted STUDY is BLOCKED", "Completed gates in this campaign: none", the ADR-014 finding, "Research partners" |
| Browser at 390 and 1440 px | live trace drawn; no sideways overflow; no console errors |
| Lighthouse after the deploy ([run 47698978328](https://github.com/Zero-State-LLC/Noema/actions/runs/47698978328), mobile, median of 3) | Perf 98, A11y 100, BP 100, SEO 92, LCP 2,003 ms, TBT 0 ms, CLS 0.023, 138 KiB |
