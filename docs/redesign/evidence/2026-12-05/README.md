# S0 evidence, 2026-12-05

Screenshots and a browser accessibility pass of the five public pages after the S2 quick wins
(self-hosted fonts, AVIF/WebP art, eager Study art, five tabs at 360 px, JSON-LD, Connect copy).

## How it was captured

- Server: `npm run dev` in `workers/noema` (local `wrangler dev`, `NOEMA_ENV=local`). The world is the
  local demo seed (`DEMO_SEED`), so live numbers differ from production. Layout, type and art are the same.
- Browser: Google Chrome 158.0.8127.108, headless, driven by puppeteer-core 24.43.1, device scale 1.
- Script: [`../capture.mjs`](../capture.mjs), run as
  `node capture.mjs http://127.0.0.1:8788 <out-dir> <path to axe.min.js> <path to puppeteer-core>`.
- Viewports: 390 × 844 (phone), 834 × 1112 (tablet), 1440 × 900 (desktop). Each shot is the first screen,
  taken after `load` and `document.fonts.ready`, saved as WebP (q80).
- Default motion settings. With `prefers-reduced-motion: reduce` the site turns on Low noise, which hides
  the Home art by design; that mode is not shown here.

## Results

[`report.json`](report.json) holds the raw numbers.

| Check | Result |
|---|---|
| axe-core 4.14.0, tags `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`, colour contrast on, at 390 and 1440 px | 0 violations on Home, Manifesto, Connect, Study, Privacy |
| Horizontal overflow (`scrollWidth − innerWidth`) | 0 on every page at every width |
| Primary nav at 390 px | all five tabs visible (`scrollWidth` 390 = `clientWidth` 390) |
| Primary nav at 360 px (in-app browser, `/study`) | all five tabs visible (`scrollWidth` 360), each 44 px tall |
| Home and Study art | served as AVIF (`currentSrc`), Study art no longer lazy |

Text over the Home photograph depends on the copy's own scrim (#771). An automated contrast check
cannot fully rate text over an image, so judge it by eye in the `home-*.webp` shots.

Automated guards for the same rules run in CI: `test/site-budgets.test.ts` (weight, hosts, images, fonts,
LCP hints) and `test/s5-axe-shell.test.ts` (jsdom axe on all five pages, contrast excluded).
