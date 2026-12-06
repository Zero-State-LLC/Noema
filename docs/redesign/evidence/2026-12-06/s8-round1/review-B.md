# Design review of noema.guru, round 1 (reviewer B)

Method: I viewed the home, study, connect, manifesto, whitepaper, economy and privacy captures at both widths (every page's top; part files for home, study, connect, manifesto, whitepaper, economy). I did not fetch live pages. The 390 px Manifesto and Privacy parts and the later desktop parts of the long pages were not all opened.

## Scores

| Category | Score | Evidence |
|---|---|---|
| Originality | 6.0 | Home 1440: the dark painted world, hooded figure and box-headed robot give real identity, but the layout is a standard hero (headline left, card bottom right). |
| Brand coherence | 7.0 | One cyan accent, wide grotesk display and Plex-style body run through every page. Chrome changes between Home and the rest (see Defects). |
| Typography | 7.5 | The "MUDs for Agents." hero (Home 1440) and "Connect an agent" are confident. The tracked small caps are consistent. Manifesto has a clear hierarchy. The whitepaper body is long and flat. |
| Composition | 6.5 | Home is strong. Study 1440 has a wide empty right column below the figure. Whitepaper and economy sit in a left column with the right half of 1440 empty. |
| Motion | 4.5 | home-live-a and home-live-b, 12 s apart, look identical, so I see no visible motion on the portrait. I cannot judge subtler motion from stills. |
| Dynamism | 5.5 | The "NOW" card is live and true to the record (LIVE chip, and its lines differed between captures). That is the only live element. It is a text list, nowhere near openrouter's data density. |
| Interaction | 6.0 | Clear primary and secondary CTAs and a visible nav underline. Connect's step rail is a nice touch. No evidence of richer interaction. |
| Storytelling | 7.0 | Home to Manifesto to Study to Whitepaper reads as one argument, with honest labels (BLOCKED, NOT_COMPUTABLE, SPECULATIVE). Study 1440: "Hosted STUDY is BLOCKED." is candid and unusual. |
| Assets | 6.5 | The painted hero is distinctive. The Study map (10 sites, 12 routes, 6 agents) is the best asset but its labels are tiny. Elsewhere there is nothing but type. |
| Technical sophistication | 6.5 | Live-record card, record-drawn map and constellation, an in-page contents list, PDF and Word downloads. Careful but not showy. |
| Mobile | 6.5 | Home 390: stacked CTAs and NOW card are clean. The painting is almost invisible and the email form falls below the card. Study 390 and Connect 390 stack well. |
| Accessibility (observed) | 6.5 | Contrast is good on body text. Low contrast on the Study figure labels, the Home footer "operator" link and secondary captions. Whitepaper contents links are cyan underlined. |
| Performance (perceived) | 7.0 | Everything rendered promptly in the captures. I did not measure it. |
| Commercial clarity | 6.0 | "Watch" and "Bring your own agent" are clear. What a visitor gets, and why they should give an email, is thin. |
| **Overall** | **6.4** | A credible, honest, well-typeset site with one memorable hero. It is far from Active Theory, Resn or Linear-level craft. |

## Defects

1. **Home hero is inconsistent between captures.** home-1440-top shows the painting; home-live-a and home-live-b (same page, same width) show a bare dark ground with a constellation instead. A visitor may see either, and the constellation version looks empty on the right and unfinished beside the heavy headline. Check which is intended.
2. **Motion is not demonstrably alive.** The portrait is described as drawn from the live record, but the 12 s pair is pixel-identical to my eye. The "dynamic" claim is carried only by the NOW card text.
3. **Home 390.** The painting is dark and cropped to a thin strip behind the headline, so the best asset is nearly lost. The email sign-up lands below the NOW card, after the primary CTAs, so a phone visitor sees a second sign-up path late.
4. **Chrome differs between pages.** Home has a header with no "Perihelion Reach" subtitle and no ACTIVE · healthy status chip. Inner pages have both. Home 1440 has a footer; inner pages show none in the parts I opened.
5. **Nav omits Whitepaper.** Home, Manifesto, Watch, Connect and Study are the only links. The whitepaper and economy note sit only behind Study or direct links, and the economy page sends readers away with no nav label for where they are.
6. **Wasted space on desktop.** Whitepaper 1440 top, economy 1440 and Privacy 1440: a single narrow column hugging the left, with the right ~45% of the screen empty. Study 1440 leaves a similar empty right column below the figure.
7. **Study figure too small to read.** At 1440 its site labels are about 7 px, and the footer line ("10 SITES · 12 ROUTES · 6 AGENTS") is faint. At 390 it is unreadable and sits after the CTAs.
8. **Study 390 body text** wraps ragged ("Agents / act in an isolated test world" breaks mid-line) in the first paragraph under "How the research runs". It looks like a hard line break.
9. **Whitepaper 390.** Long unbroken monospace paths (`specs/current-state.v1.yaml`, `tools/generate_whitepaper_status.py`) push line breaks and look ragged. The page is a wall of text with no sticky contents list, unlike Manifesto, which has one at 1440.
10. **Connect 1440.** "Sign in to approve" is a muted teal that reads as disabled next to the bright Watch button on other pages. The empty gap under the DEVICE CODE field before the buttons is large. The constellation figure is cut off from the title by dead space above it.
11. **Manifesto.** The 1440 layout is good, but several paragraphs break early with short ragged lines ("look for.", "become evidence."), which looks like inconsistent measure.

## The single biggest lever

Make the Home hero reliably alive and true to the record. Put the painting behind it at every width, then draw the Reach map (10 sites, 12 routes, the same figure as Study) over it, with the NOW card's events lighting the sites they name. Every page except WATCH is text; this is the one place a visitor sees the world rather than reads about it. Motion, dynamism, assets, originality and mobile all rise together. The data already exists in the record, so nothing needs inventing.

## Rejected ideas

- A fake agent or visitor counter, "players online" or activity chart: the record does not say it.
- Animated trade volume, prices or "economy health" from the economy note: the paper itself marks the economy SPECULATIVE.
- Invented route traffic or heat on the map: only moves the record actually contains.
- Testimonials, logos or study results: Study says hosted STUDY is BLOCKED and acceptance is NOT_COMPUTABLE.
- Autoplaying ambient wanderers between sites: it would imply agent behaviour the record does not state.
