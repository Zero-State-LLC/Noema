# Self-hosted typefaces

The fonts that HOSTED-FIRST-ENTRY pins (Syne for display, IBM Plex Sans for interface text, IBM Plex Mono for machine text), served from noema.guru instead of Google Fonts.

- **Source.** Byte-for-byte the woff2 files Google Fonts served for the site's previous stylesheet request (`IBM Plex Mono` 400 and 500, `IBM Plex Sans` 400–600, `Syne` 500–800), retrieved 2026-12-05 from `fonts.gstatic.com`: IBM Plex Mono and IBM Plex Sans `v23`, Syne `v24`. Syne and IBM Plex Sans are variable fonts, so one file covers every weight of a subset.
- **Subsets.** Each family keeps Google's per-script subsets (`latin`, `latin-ext`, `cyrillic`, `greek`, `vietnamese`, `symbols2` where Google ships them) with the same `unicode-range`, so a browser fetches only the subsets a page's text needs. The `@font-face` rules live in `src/theme/tokens.ts` (`FONT_FACE_CSS`).
- **Names.** `<family>-<weight or var>-<subset>-<version>.woff2`. A new upstream version gets new file names, which is why these files are served with a one-year immutable cache.
- **Licence.** SIL Open Font License 1.1: [`OFL.txt`](OFL.txt). The fonts are not Zero State materials and are not covered by ZSPL-1.0.
