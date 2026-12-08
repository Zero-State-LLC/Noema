# Pawl debt log

Append-only record of every baseline change, newest last. Pawl writes this
file. A human reviews every entry marked LOOSENED.


## 2026-12-06 23:11 UTC: update (tightened)

- tightened python: recorded 0 failing, 738 collected (2 order(s))
- tightened worker: recorded 0 failing, 4005 collected (1 order(s))

The initial measurement had no failing tests. These skips are the measured state, not hidden failures:

- python: 3 PostgreSQL tests skip. The build job has no Postgres; the command-receipts job owns those checks. Same three ids as `scripts/expected-skips.json`.
- worker: the opt-in civilization SDK test skips, and the macOS-only zombie-cleanup test skips. The M2 cohort ran and passed against the `client_ci_pin` checkout.
