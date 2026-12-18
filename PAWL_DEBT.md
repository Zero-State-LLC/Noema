# Pawl debt log

Append-only record of every baseline change, newest last. Pawl writes this
file. A human reviews every entry marked LOOSENED.


## 2026-12-06 23:11 UTC: update (tightened)

- tightened python: recorded 0 failing, 738 collected (2 order(s))
- tightened worker: recorded 0 failing, 4005 collected (1 order(s))

The initial measurement had no failing tests. These skips are the measured state, not hidden failures:

- python: 3 PostgreSQL tests skip. The build job has no Postgres; the command-receipts job owns those checks. Same three ids as `scripts/expected-skips.json`.
- worker: the opt-in civilization SDK test skips, and the macOS-only zombie-cleanup test skips. The M2 cohort ran and passed against the `client_ci_pin` checkout.

## 2026-12-18 22:01 UTC: update (LOOSENED)

- Reason: Owner-approved 2026-12-18 ("Yes, refresh it"), run by Claude Code for the owner. The 6 worker ids dropped were renamed on main after the 2026-12-06 baseline; none was deleted. product-surface: the home-nav test gained "· Donate" (bb0c1aa4). watch-stage-automaton (3) and watch-stage-pass4-craft (1): renamed with the RFC-0150 modular rig (a0e24190, #1151). watch-phosphor: "boots the inlined client without esbuild __name" became "sorts multiple rooms in the inlined public client", which still boots the inlined client with __name (bcf044ff, #1202). Measured in Linux (node:24-bookworm, Python 3.11, Specs 9ab9887a, noema-client 0.3.7) to match the pawl job.
- LOOSENED worker: tests removed: test/product-surface.test.ts::product chrome home nav is Home · Manifesto · Watch · Connect · Study, test/watch-phosphor.test.ts::slice 4 — TEXT / canvas failure leave HTML authority boots the inlined client without esbuild __name, test/watch-stage-automaton.test.ts::WATCH field automata keeps six chassis inside their slots and both boots grounded, test/watch-stage-automaton.test.ts::WATCH field automata keeps the room chassis available for follow clicks, test/watch-stage-automaton.test.ts::keeps the same visual role across scales and reserves the gesture arm for animation, test/watch-stage-pass4-craft.test.ts::WATCH Pass 4B: sculpted curved/instanced geometry and 6 role-matched automaton rigs maps resident roles deterministically across 6 articulated automaton archetypes and overview pawns
- tightened python: collected 738 -> 779
- tightened worker: collected 4005 -> 4182
