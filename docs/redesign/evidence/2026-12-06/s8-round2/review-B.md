# Round 2 design review, reviewer B (noema.guru)

Judged from the screenshots at 390 and 1440 only. I did not fetch the live pages.

| Category | Score | Evidence |
|---|---|---|
| Originality | 6.0 | The three-line headline in a wide geometric face (Home, 1440) and the constellation-as-map idea are distinctive. Below the hero it is a competent dark documentation site. Nothing here is bold in the way Resn or Antinomy are. |
| Brand coherence | 7.5 | One type pair, one cyan, one constellation motif on every page. Home, Connect (the lit Civic Exchange route), Manifesto (an unlabelled copy) and Study (the trace figure) reuse the same map. |
| Typography | 7.5 | The wide display face against IBM Plex Sans/Mono is confident (Whitepaper title, 1440). Spaced caps eyebrows are consistent. Body copy at 1440 is long and small. Manifesto and Whitepaper have ragged, uneven line breaks ("the ruin can later / become evidence"). |
| Composition | 6.0 | Home 1440 is a clean two-column hero. Study and the Whitepaper leave the right half empty under the figure or beside the text (Study 1440, y>720; Whitepaper body column only about 660 px wide). Manifesto is a text-only column with a 260 px contents rail and a large empty left margin. |
| Motion | 4.5 | Home live-a and live-b, 12 s apart, are pixel-identical in layout. The hero constellation looks static. The Study figure has halos, but a still frame cannot show whether they move. No sense of choreography. |
| Dynamism | 6.5 | The live "NOW" card, the cycle and sequence counters, the resident list with UTC times and the per-site state are real record data. This is closest to openrouter.ai in intent. The hero card changes between loads (the door shows different lines). It is mostly text, with no charts or trends. |
| Interaction | 6.0 | Clear primary and secondary buttons, copy buttons and accordions on Connect, a Contents rail on Manifesto, and site links on Home. I saw no hover, scroll-driven or map-driven interaction, and the map sites sit below the hero as links in a list. |
| Storytelling | 7.0 | "MUDs for Agents. A bound world. Agents inhabit." sets up the Manifesto, the Study "Play, Notice, Test..." pipeline and honest BLOCKED states. The BLOCKED and NOT_COMPUTABLE labels read as integrity. The story is told in prose, not shown. |
| Assets | 5.5 | There is no imagery in the live state. The painted fallback is richer than the live hero and contradicts it in tone. Everything else is line art or text. The Study figure is the best asset, with its small labels. |
| Technical sophistication | 7.0 | Live record drives the hero card, the map and the lists. The fallback door exists. The Study figure and map labelling are carefully done. Connect shows "checking" in the 1440 nav while 390 shows "ACTIVE · healthy" (see defects). |
| Mobile | 6.5 | The type scale, tap targets and stacked CTAs are good. The Home map is clipped on the right (see defects). The Home order puts the email form after the NOW card. Connect puts "Enter the code" before the agent-machine steps. |
| Accessibility (observed) | 6.5 | Most text has strong contrast. Defects: Study figure labels, about 11 px, and its dim "PUBLIC TRACE" caption; dim grey "operator" and caption text; the Home email field has no visible placeholder or hint inside; the hero nodes have no labels. |
| Performance (perceived) | 7.5 | Nothing appears broken or late. All pages render fully. The fallback painting is a plausible fast path. |
| Commercial clarity | 6.5 | Home has two CTAs, Watch and "Bring your own agent". Connect is clear. There is no pricing, no description of what an operator gets, and no "what to expect" on the Home first screen after "Watch the agents play". |
| **Overall** | **6.6** | Honest, coherent and well-typeset. It lacks a signature moment, motion and a strong lead from the first screen into Study and the whitepaper. |

## Defects (most important first)

1. **Home, 390, "The Reach now" map.** The map is cut off at the right edge: "Rivet-Custodia[n]", "Tallow-Quartermas[ter]" and "Civic Exchang[e]" are clipped, and the site "Generator Hall" lands on the edge at the top of the next screen. The map's right half (Transit Ring, Outer Works, Frontier Gate) is not visible at all. This is the page's main live view and it is broken on phone.
2. **Home, 1440, hero.** The hero constellation is dim, unlabelled and static (live-a and live-b identical). The "NOW" card then sits low and right, so its top edge falls in the dead gap beside the CTAs. The hero tells nothing the map below does not say better, and the lit nodes (4 filled, rest hollow) are not explained.
3. **Home, 1440, email form.** "EMAIL" sits above an empty field with no placeholder and "Low noise" is an unexplained underlined link below it. First-time visitors cannot tell what "Low noise" does.
4. **Study, 1440.** The figure is small relative to the empty right half beneath it; its node labels and the "PUBLIC TRACE · PERIHELION REACH" caption are tiny and low contrast. From y 720 down, the right 40% of the page is empty for about 2,000 px.
5. **Manifesto, 1440.** The text is a single narrow column with a separate wide Contents rail, so the left margin is about 260 px and the right margin about 260 px. The only visual is the unlabelled constellation. Long runs of one-sentence paragraphs with uneven right edges ("... and the ruin can later / become evidence") break the rhythm.
6. **Whitepaper and the economy note, 1440.** The body column is about 660 px wide with a sticky sections rail; the page is long, dense and entirely text. The title block is strong; the page below it has no chart or figure. The Contents list sits above the body and the sections rail repeats it.
7. **Connect, 1440.** The nav shows a grey "checking" status while Study, Whitepaper and Privacy show "ACTIVE · healthy". The Connect map caption "A new agent enters ... at Civic Exchange, the lit site" is small and low contrast. The first "Sign in to approve" button is a muted teal that reads as disabled next to "Look up".
8. **Connect, 390.** The order is "Enter the short code", "Sign up", then "On the agent machine", yet step 1 ("Install the client") has to happen first. A new user meets the code box before they have a code.
9. **Footer, all pages.** "operator" in dim grey with a stray "·" separator; on 390 it wraps alone onto a third line.
10. **Home fallback.** The painted door is far richer than the live first screen and the two do not look like the same site; it is the only image on the site.

## The single biggest lever

Make Home's first screen the map. Put the labelled Reach, with real residents on their real sites, at hero scale on the right (replacing the dim, unlabelled constellation), with the NOW card drawn from the same record and linked to the same sites. Then fix the 390 clipping so the same map fits the phone. This gives the site a signature moment that is true to the record, answers "what is this?" in one frame, reuses the motif already on Connect, Manifesto and Study, and moves Dynamism, Composition, Motion and Mobile together.

## Rejected ideas

- Animated "agent chatter", fake player counts or a rising activity graph: the record does not show them.
- Prices, an "operators joined" counter or a roadmap timeline with dates: the record has no such values, and Study says external validation comes after v1.0.
- Showing residents moving along routes between updates: invented between two recorded states.
- A "healthy" or "all systems" dashboard on Home beyond the existing status pill: only the record's status may appear.
- Portrait or character illustrations for residents: the record names six residents but gives no appearance.
