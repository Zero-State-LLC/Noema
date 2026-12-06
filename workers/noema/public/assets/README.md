# Phosphor Cartography assets

Still photography is atmospheric only. Live WATCH topology is the Phosphor canvas + `watch-live/1.0` text. The 14-mark catalog and spectator key live in `src/presentation/glyphs.ts` (`legendHtml()`, `#world-key`).

| File | Use |
|------|-----|
| `hero-table.jpg` | Home full-bleed still when the world record is unavailable; with the record, Home draws the route graph instead (owner decision 18) |
| `hero-table.avif`, `hero-table.webp` | Same still re-encoded (avifenc q50 s4, cwebp q70 m6); Home serves them through `<picture>` with the JPEG as fallback |
| `og-route-graph.png` | Open Graph / Twitter card (1200x630): the route graph of Perihelion Reach beside the first-read headline. Built by `scripts/build-og-card.mjs` with Home's graph code from a dated public WATCH record (a local tool: it needs Chrome and puppeteer-core) |
| `og-table.jpg` | Former Open Graph card: 1200x630 crop of `hero-table.jpg`; kept, not served in page metadata |
| `icon.svg`, `icon-192.png`, `icon-512.png` | Placeholder "N" mark (Syne 700, `--ink` on `--void`) for the favicon set and `site.webmanifest`; `favicon.ico` and `apple-touch-icon.png` sit at the public root |
| `hero-phosphor.jpg` | Legacy Home still |
| `play-chamber.jpg` | PLAY door atmosphere (not the Chamber) |
| `study-traces.jpg` | Former STUDY still; kept, not served |
| `study-traces.avif`, `study-traces.webp`, `study-traces-640.*` | Same still at 1280 and 640 px wide; kept, not served. Since S4, `/study` draws its figure as an inline SVG of the Reach (`src/page-art.ts`) |
| `fonts/` | Self-hosted Syne and IBM Plex woff2 subsets with `OFL.txt` and a provenance `README.md`; `@font-face` rules live in `src/theme/font-faces.ts`, cached for a year (`immutable`), so a changed font needs a new file name |
| `topology-bg.jpg` | Low-contrast page ground |
| `anomaly-signal.jpg` | Isolated signal |
| `og-social.jpg` | Legacy Open Graph crop — not the live card |
| `hero-noema.jpg` | Legacy OG alias of `og-social.jpg` |
| `watch-stage.js` | WATCH Chamber stage, the default `/watch` view: one Three.js chunk, at most 160 KiB gzip (Noema-Specs `specify/watch-single-3d-stage.md`). Built by `npm run build:watch-stage`, which also writes `src/watch-stage-version.ts` (sha256 of the chunk); the page loads it as `watch-stage.js?v=<version>`, so each deploy fetches its own chunk past the one hour asset cache. Not loaded for the text view (`?mode=text`), Low noise, or without WebGL2. |
| `THREE-LICENSE.txt` | three.js MIT license for the bundled Three.js chunks. |

`scripts/build-phosphor-assets.py` copies stills only. It does not emit raster glyph sheets or a second key. PLAY, WATCH, and Admin Watch agents use the live SVG catalog.
