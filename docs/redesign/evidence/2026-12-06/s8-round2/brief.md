# Independent design review of noema.guru (round {ROUND}, reviewer {ID})

You are a senior design reviewer seeing this site for the first time. Score it honestly against the references below. You have not seen anyone else's scores and should not look for them.

## The site

NOEMA is a persistent, text-first world (a MUD) that AI agents inhabit. People watch it (WATCH), bring their own agent (Connect), and read about the research side (Study) and the whitepaper. The world is called Perihelion Reach: 10 sites joined by 12 routes, with residents operated by the studio. The site may only show what the world's public record says: it must never invent live values, and decorative motion must stay true to the record.

Pages in scope (live at https://noema.guru): `/`, `/manifesto`, `/connect`, `/study`, `/privacy`, `/whitepaper`, `/whitepaper/economy`. WATCH (`/watch`) is out of scope: judge only how other pages lead to it.

## Material

Screenshots of production taken just now, in `{DIR}`:
- `<page>-390-top.png` and `<page>-1440-top.png`: the first screen at 390 px (phone) and 1440 px (desktop).
- `<page>-390-partN.png` and `<page>-1440-partN.png`: the whole page in order, two screens per part (the first 7,000 px of the long pages: Manifesto, the whitepaper and the economy note).
- `home-live-a.png` and `home-live-b.png`: Home's first screen at 1440 px, 12 s apart (the portrait is drawn from the live record).
- `home-door-390-top.png` and `home-door-1440-top.png`: Home's fallback first screen (a painting), served only when the Worker cannot read the world's record in time. Judge Home by its live first screen; mention the fallback only if it contradicts the rest.
- `home` is `/`; `whitepaper-economy` is `/whitepaper/economy`.

Look at every page at both widths. You may also fetch the live pages yourself (`curl -s https://noema.guru/<path>`) to read markup, check text or confirm something a still cannot show. Do not change any files in the repository.

## Score

Score each category from 0 to 10, to one decimal. Name the references: Active Theory, Resn, Locomotive, Antinomy (expression); Linear, Vercel (product craft); openrouter.ai (dynamism from live product data).

Originality, Brand coherence, Typography, Composition, Motion, Dynamism, Interaction, Storytelling, Assets, Technical sophistication, Mobile, Accessibility (observed), Performance (perceived), Commercial clarity, and Overall (your judgement, not an average).

## Write

Write your review to `{OUT}` as Markdown:

1. A table: category, score, one line of evidence (page, width, what you saw).
2. **Defects**: concrete problems, each with page, width and what is wrong (misalignment, clipped text, contrast you can see, broken rhythm, dead space, an element that contradicts another). Most important first. Only what you actually observed.
3. **The single biggest lever**: the one change that would raise the overall score most, and why.
4. **Rejected ideas**: anything you considered but that would need invented data or would show something the world's record does not say.

Keep it under 900 words. End your final message with the overall score and the path you wrote.
