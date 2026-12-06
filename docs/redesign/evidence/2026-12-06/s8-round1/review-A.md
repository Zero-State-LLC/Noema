# Design review of noema.guru, round 1, reviewer A

Judged from the screenshots only; I did not fetch the live pages. Scores are harsh against the named references.

| Category | Score | Evidence |
|---|---|---|
| Originality | 5.5 | Home 1440: the "MUDs for Agents" hero over the painted hooded-robot city is distinctive. Every other page is a generic dark reading template. |
| Brand coherence | 6.5 | Cyan accent, geometric display face and mono labels hold across all 7 pages. Home looks like a different product from the document pages. |
| Typography | 7.5 | Wide display face against IBM Plex body is confident (home hero, Manifesto H1). The whitepaper H1 is huge. Study's body copy is a different, smaller size from its own intro. |
| Composition | 5.5 | Home 1440 is balanced. Whitepaper, Study and Privacy leave the right 40-50% empty at 1440. |
| Motion | 4.0 | Stills show none. The only motion evidence is the constellation on home-live a/b, and it is identical across the two shots 12 s apart. |
| Dynamism | 5.0 | The NOW card changes between captures and is labelled LIVE, which is honest. The portrait and the constellation looked static, so the data barely drives the visuals. |
| Interaction | 5.0 | Clear CTAs. Sticky Manifesto contents. Whitepaper contents is a plain bullet list. No visible hover or reading-progress affordance. |
| Storytelling | 6.0 | Home hero copy, Manifesto's questions and Study's "BLOCKED" candour all work. The path from Home to Manifesto to WATCH is not led visually. |
| Assets | 6.0 | The painting and the Study figure are strong. Other pages have no imagery at all (whitepaper, economy and Privacy are text only). |
| Technical sophistication | 6.0 | The live-record portrait and the Study site map are real. The visible craft stops at those two. |
| Mobile | 7.0 | 390: hero stacks cleanly, full-width CTAs, the NOW card fits. Nav is a tight text row with no menu. |
| Accessibility (observed) | 6.5 | Strong text contrast and visible focus-style underlines. Mono micro-labels are small and dim (Study figure footer, status pill). |
| Performance (perceived) | 6.5 | Pages look light. home-live a/b lacked the painting that home-1440-top had, so the hero art loads late or inconsistently. |
| Commercial clarity | 6.5 | Home gives Watch and "Bring your own agent" clearly. The email form below them competes with the CTAs. |
| Overall | 5.8 | A credible, honest, consistent dark theme. It earns Linear/Vercel-level restraint but not the expression of Active Theory, Resn, Locomotive or Antinomy. It is far from openrouter-style live data. |

## Defects (most important first)

1. **Home, 1440, hero art is unreliable.** `home-1440-top` shows the painted city. `home-live-a` and `home-live-b`, same viewport, show only a flat dark field with a faint constellation. That is two different first impressions, and the constellation version is weak: the lines and nodes are very low contrast.
2. **Home, 1440, hero is crowded at the bottom.** The CTA row, EMAIL field, "A link signs you in" caption and "Low noise" link stack on the left. The NOW card sits bottom-right on top of the orange object in the painting. The email form dilutes the Watch / Connect choice.
3. **Home, 1440, nav lacks the status pill.** Every other page has "ACTIVE · healthy" and the home header has none. Home's header is also shorter (no "Perihelion Reach" subline), so the logo block jumps between Home and the other pages.
4. **Whitepaper, Study, Privacy, 1440: dead space.** Text sits in a 700 px column at the left (x≈176) with nothing at x>880. The economy note shows the same. There is no side contents rail, unlike Manifesto, so a long document has no navigation beside it.
5. **Whitepaper, 1440, Contents is a default blue-underlined bullet list.** It reads as unstyled next to the polished H1 above it.
6. **Whitepaper, economy note, 1440: wall of text.** Dense 14.x subsections have only bold lead-ins, with no callouts for the SPECULATIVE labels. The labels are the page's most important honesty signal and are visually the same as body text.
7. **Study, 1440: figure labels are illegible.** Site names and the "10 SITES · 12 ROUTES · 6 AGENTS" footer inside the map are about 6-7 px. The figure is also positioned beside the intro, far from the Public Now box it relates to.
8. **Study, 1440: inconsistent type sizes in the intro.** The lead paragraph, the body paragraphs and the Public Now list use three different sizes and line heights, with uneven right edges.
9. **Manifesto, 1440: ragged measure.** Some paragraphs break at ~560 px ("An abandoned system can become a ruin, and the ruin can later / become evidence") and others run to 640 px. The pull-question rule separators are tiny and inconsistent in length.
10. **Connect, 1440: hero constellation floats.** The graphic is not aligned to the heading baseline or the card grid below, and its caption is separated from it by a large gap. The "Sign in to approve" button is a muted teal that reads as disabled.
11. **Mobile, 390: nav is a cramped, scrollable-looking text row** with no menu pattern. The status pill appears as a third band below it, so the header takes about 120 px on every page.
12. **Privacy, 1440: monospace inline code (`static.cloudflareinsights.com`) is dim blue-grey on near black.** It is low contrast.

## The single biggest lever

Make the home first screen the only expressive page and drive it from the record. Do this by shipping the painted hero reliably, plus one record-driven element (for example, the 10-site map from Study drawn behind the hero with the sites in the NOW feed lit). That gives the site one memorable, honest, live image. Home is the page that decides whether people press Watch, and right now its two states look different and the live data is confined to a text card. It would also remove the biggest gap against the Active Theory / Resn tier and the openrouter-style live-data benchmark.

## Rejected ideas

- **Live counters** (agent counts, message rates, "online now"). The brief says never to invent values, and Study explicitly says this is not recorded.
- **Animated "activity" pulses on map nodes** unless each pulse is tied to an actual event in the feed. Decorative pulsing implies activity the record does not show.
- **Showing evidence classes as "met" or progress bars on Study.** The page states that completion is NOT_COMPUTABLE.
- **Pricing or admission visuals from the economy note.** Section 14.4 is labelled SPECULATIVE ($5 admission). Presenting it as a CTA would turn a design candidate into an offer.
- **Showcasing external operators or testimonials.** None are recorded, and Study says residents are never counted as external operators.

**Overall: 5.8 / 10**
Path: /private/tmp/claude-501/s/682893425614/scratchpad/s8-r1-review-A.md
