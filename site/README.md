# NOEMA GitHub Pages (retired)

The GitHub Pages copy of the home page was retired on 2026-12-05 (owner decision 7 and 14 in
[`docs/redesign/baseline-and-recommendations.md`](../docs/redesign/baseline-and-recommendations.md)).
It drifted from the live home page, so this folder now holds only redirects.

| Page | Redirects to |
|---|---|
| `index.html` | https://noema.guru/ |
| `memo.html` | https://github.com/Zero-State-LLC/Noema-Specs |

Each page uses a meta refresh and a canonical link, plus a plain link for readers whose browser
does not follow the refresh. `.github/workflows/pages.yml` still publishes this folder on push
to `main`.

The product is Worker-rendered at https://noema.guru: `workers/noema/src/landing.ts` owns `/`;
`/manifesto`, `/watch`, `/study` and `/connect` are routed in `workers/noema/src/index.ts`.

`design.md` keeps the surface tokens that Hallmark reviews read.

> **2027-01-02:** `noema.guru` hosting is transitioning from `noema-gateway` to **Los Agentles** (`Zero-State-LLC/los-agentles`). See [`docs/NOEMA-GURU-RETIREMENT.md`](../docs/NOEMA-GURU-RETIREMENT.md) for the Worker unbind checklist and `Zero-State-LLC/los-agentles/docs/NOEMA_GURU_CUTOVER.md` for DNS/Pages cutover and rollback steps.
