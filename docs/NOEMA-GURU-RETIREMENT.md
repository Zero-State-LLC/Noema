# `noema.guru` Retirement & Cutover to Los Agentles

**Date:** 2027-01-02  
**Status:** Transitioning `noema.guru` hosting from `Zero-State-LLC/Noema` (`noema-gateway`) to `Zero-State-LLC/los-agentles`.

## Summary

The canonical public domain **`https://noema.guru`** is transitioning to host **Los Agentles** (`Zero-State-LLC/los-agentles` + `Zero-State-LLC/orin-infer`), including:

- `/` — Flagship Los Agentles portal (`site-web/`)
- `/watch/` — Read-only `WATCH v2` 3D WebGL2 diorama (`watch-web/`)
- `/study/` — Read-only `STUDY v2` wind-tunnel (`study-web/`)
- `/whitepaper/` — Los Agentles Working Edition 1.0 whitepaper (web, Markdown, PDF)
- `/connect/` — External Newcomer SDK workbench
- `api.noema.guru` — Strictly read-only Cloudflare Workers VPC proxy (`los-agentles-api`)

Legacy URLs (`/manifesto`, `/whitepaper/economy`, `/NOEMA-Whitepaper-0.3.pdf`, `/play`, `/watch/map`, `/memo`) are mapped via Cloudflare Pages `_redirects` in `Zero-State-LLC/los-agentles/deploy/edge/_redirects`.

## Cloudflare Unbind Checklist (`noema-gateway`)

Do **not** delete Durable Object namespaces (`NoemaWorldDO`, `StudyAdminDO`) until any historical records are archived. Follow the full runbook in `Zero-State-LLC/los-agentles/docs/NOEMA_GURU_CUTOVER.md`:

1. Record the current `noema-gateway` Worker version ID and custom domain bindings (enables `< 60 s` rollback).
2. In **Cloudflare Dashboard → Workers & Pages → `noema-gateway` → Settings → Domains & Routes**, remove `noema.guru` and `www.noema.guru`.
3. In **Triggers → Cron Triggers**, remove `*/15 * * * *` so the retired Worker stops firing operator digest ticks.
4. Bind `noema.guru` to Cloudflare Pages project `los-agentles-watch` (and add a `www.noema.guru` → `https://noema.guru` 301 Redirect Rule).
5. Verify with `python3 scripts/check_edge_live.py --pages-base https://noema.guru --api-base https://api.noema.guru` from `Zero-State-LLC/los-agentles`.

## Archive Preservation

The `workers/noema/` source tree, `site/index.html`, and test fixtures remain intact in this repository so historical Noema builds and tests stay reproducible.
