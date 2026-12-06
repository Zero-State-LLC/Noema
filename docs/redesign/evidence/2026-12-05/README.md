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

## Home portrait (S3/S4), before deploy

`home-portrait-1440.webp`, `-834.webp` and `-390.webp` are full-page shots of `landingHtml()` rendered with the
public `/v1/watch/live` record of 2026-12-05 (`workers/noema/test/fixtures/watch-live-public-2026-12-05.json`),
opened as a local file in headless Chrome 158 with the self-hosted fonts (WebP q70). The live script's fetch is
blocked in this setup, so the Now card shows its pointer text.

| Check | Result |
|---|---|
| axe-core 4.14.0 in Chrome, tags `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`, colour contrast on, at 390 and 1440 px | 0 violations |
| Horizontal page overflow at 390 and 1440 px | 0 |
| Route graph at 390 px | 736 px wide, scrolls sideways inside its 390 px frame; site names about 13 px |
| HTML weight | 65,078 B with the portrait; 46,269 B for the door alone |

Lab performance, door against portrait (Lighthouse 12.8.2, mobile defaults, 3 runs each, medians; pages served by a
local static server with the self-hosted fonts and art, so no Cloudflare beacon and no live record):

| Page | Performance | LCP | TBT | CLS | Transfer |
|---|---|---|---|---|---|
| Door (photograph, no record) | 97 | 2,403 ms | 68 ms | 0 | 221 KiB |
| Portrait (2026-12-05 record) | 99 | 1,953 ms | 91 ms | 0 | 159 KiB |

The route-graph still removes the hero photograph, which was the largest paint; the portrait adds about 23 ms of
blocking time. Production numbers come from the Lighthouse workflow after the deploy.

Production baseline before the portrait: the first run of the Lighthouse workflow
([run 47589144612](https://github.com/Zero-State-LLC/Noema/actions/runs/47589144612), GitHub runner, mobile, 3 runs,
medians, Worker `810796f6`):

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| / | 96 | 100 | 100 | 92 | 2,603 ms | 0 ms | 0 | 216 KiB |
| /manifesto | 97 | 100 | 100 | 92 | 2,351 ms | 0 ms | 0 | 112 KiB |
| /connect | 98 | 100 | 100 | 92 | 2,058 ms | 0 ms | 0 | 125 KiB |
| /study | 98 | 100 | 100 | 92 | 2,200 ms | 0 ms | 0.047 | 136 KiB |
| /privacy | 99 | 100 | 100 | 92 | 1,857 ms | 0 ms | 0 | 109 KiB |

SEO 92 on every page comes from the Cloudflare-managed `robots.txt` line (`Content-Signal`), a zone setting.

Production after the portrait: the Lighthouse workflow after the deploy
([run 47617168417](https://github.com/Zero-State-LLC/Noema/actions/runs/47617168417), GitHub runner, mobile, 3 runs,
medians, Worker `9a015692`):

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| / | 97 | 100 | 100 | 92 | 2,355 ms | 0 ms | 0.020 | 131 KiB |
| /manifesto | 98 | 100 | 100 | 92 | 1,958 ms | 0 ms | 0 | 112 KiB |
| /connect | 98 | 100 | 100 | 92 | 2,037 ms | 0 ms | 0 | 125 KiB |
| /study | 98 | 100 | 100 | 92 | 2,149 ms | 0 ms | 0.047 | 136 KiB |
| /privacy | 99 | 100 | 100 | 92 | 1,897 ms | 0 ms | 0 | 109 KiB |

Home's weight fell from 216 KiB to 131 KiB: the median run loaded no hero photograph, so it rendered the portrait.
A request that waits past 1.2 s for the world still gets the door; `fix/home-live-copy` addresses that.

Production after the kept copy (#1120): the Lighthouse workflow after the deploy
([run 47650863397](https://github.com/Zero-State-LLC/Noema/actions/runs/47650863397), GitHub runner, mobile, 3 runs,
medians, Worker `83f0b85c`):

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| / | 98 | 100 | 100 | 92 | 2,122 ms | 0 ms | 0 | 131 KiB |
| /manifesto | 98 | 100 | 100 | 92 | 2,026 ms | 0 ms | 0 | 112 KiB |
| /connect | 98 | 100 | 100 | 92 | 2,037 ms | 0 ms | 0 | 125 KiB |
| /study | 98 | 100 | 100 | 92 | 2,189 ms | 0 ms | 0.047 | 135 KiB |
| /privacy | 99 | 100 | 100 | 92 | 1,876 ms | 0 ms | 0 | 109 KiB |

Home requests from one client in San Jose after the deploy: 50 of 50 got the portrait (before: 3 of 10 got the door).
47 were labelled "live" and 3 "stale". Home's server time (end of TLS to first byte) over 20 requests 2 s apart:
median 94 ms, maximum 723 ms. The stale answers took 0.6–0.7 s: the copy was older than 15 s and the world had not
answered within 600 ms.

Production after the page art for Manifesto and Connect (#1123): the Lighthouse workflow after the deploy
([run 47695418640](https://github.com/Zero-State-LLC/Noema/actions/runs/47695418640), GitHub runner, mobile, 3 runs,
medians, Worker `d1536731`):

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| / | 98 | 100 | 100 | 92 | 1,935 ms | 0 ms | 0 | 131 KiB |
| /manifesto | 97 | 100 | 100 | 92 | 2,382 ms | 0 ms | 0 | 113 KiB |
| /connect | 98 | 100 | 100 | 92 | 2,066 ms | 0 ms | 0 | 126 KiB |
| /study | 98 | 100 | 100 | 92 | 2,067 ms | 0 ms | 0.047 | 136 KiB |
| /privacy | 99 | 100 | 100 | 92 | 1,878 ms | 0 ms | 0 | 109 KiB |

Manifesto's median LCP rose from 2,026 to 2,382 ms, but its range did not move. The LCP element is still the opening
text (`p.lede`), not the art, and first paint is unchanged at about 1,700 ms. The three runs before the deploy were
1,890, 2,370 and 2,025 ms; after, 2,399, 2,381 and 1,873 ms. That is runner variance in where the median lands, not
a cost of the art. The art added 1 KiB to each page's weight.

Production after Study (#1116) and the whitepaper route (#1118): the Lighthouse workflow after the deploy
([run 47698978328](https://github.com/Zero-State-LLC/Noema/actions/runs/47698978328), GitHub runner, mobile, 3 runs,
medians, Worker `c1af2239`):

| Page | Perf | A11y | BP | SEO | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| / | 98 | 100 | 100 | 92 | 2,151 ms | 0 ms | 0.020 | 131 KiB |
| /manifesto | 97 | 100 | 100 | 92 | 2,359 ms | 0 ms | 0 | 113 KiB |
| /connect | 98 | 100 | 100 | 92 | 2,015 ms | 0 ms | 0 | 126 KiB |
| /study | 98 | 100 | 100 | 92 | 2,003 ms | 0 ms | 0.023 | 138 KiB |
| /privacy | 99 | 100 | 100 | 92 | 1,859 ms | 0 ms | 0 | 109 KiB |

Study's new copy adds 2 KiB and its CLS halves. The workflow does not cover `/whitepaper` yet.

## Whitepaper pages (S6), before the owner's review

`whitepaper-1440.webp`, `whitepaper-390.webp` and `whitepaper-econ-1440.webp` are the first screens of
`/whitepaper` and `/whitepaper/economy`. `whitepaper-table-390.webp` shows a status table at 390 px. The table
keeps readable columns and scrolls sideways inside its frame. Rendered from Noema-Specs `1a827d6` as local files in
headless Chrome 158.

| Check | Result |
|---|---|
| axe-core 4.14.0 in Chrome, WCAG 2.2 AA tags, colour contrast on, at 390 and 1440 px, both pages | 0 violations |
| Horizontal page overflow at 390 and 1440 px | 0 |
| HTML weight | whitepaper 118,185 B; economy note 46,520 B |
| `NOEMA-Whitepaper-0.3.pdf` | 38 pages, A4, printed by Chrome from the page's print stylesheet |
| `NOEMA-Whitepaper-0.3.docx` | pandoc 3 (pypandoc_binary 1.15); 27 section headings, 12 tables, absolute links; title, author and date set from the edition |

Production after the deploy (Worker `c1af2239`, 2026-12-06T20:39Z, pin #1128):

| Check | Result |
|---|---|
| `GET /whitepaper` | 200, `public, max-age=300`, 118,291 B, one h1, Working Edition 0.3 from Noema-Specs `1a827d6` |
| `GET /whitepaper/economy` | 200, 46,626 B, one h1 |
| PDF and Word copies served | byte-identical to the repo (SHA-256 `35101d07…`, `42ce85f3…`); the PDF's links are all `https://` |
| `/NOEMA-Comprehensive-Whitepaper.docx` | 301 to `/whitepaper` |
| Sitemap and `/llms.txt` | both list `/whitepaper` and `/whitepaper/economy` |
