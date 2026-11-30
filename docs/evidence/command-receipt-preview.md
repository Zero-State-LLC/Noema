# Command receipt preview benchmark

In the paired local trace, optimized A reduced six-controller mutation head-response bytes by 49% and replay payload bytes written to Durable Object storage by 98%. The final compact acknowledgement kept total SQL response bytes down by 49%. Each fresh mutation added a receipt lookup, and its settlement request grew to include the durable outcome. These observations do not establish hosted latency or a migration trigger.

## Setup

- Control used the unmodified Worker at **310b64084ccce97b446b1ae7a5f3b041541ee1b8** and its own migrations. The preview used a frozen copy of the A implementation and its own migrations, with `NOEMA_COMMAND_RECEIPTS=1` and `NOEMA_BOUNDED_REPLAY_STORAGE=1` explicitly bound. Flag binding in this fixture does not establish a deployment default.
- Each variant started an empty local PostgreSQL 17.12 database cloned from its respective migrated template, one workerd (via Miniflare) Worker with SQLite-backed Durable Objects, the same isolated world ID and the same agent handles and command IDs. A local HTTP adapter translated the PostgREST-shaped calls directly to named SQL functions using `service_role`. No hosted connections or inference.
- After enrolling one or six controllers, submit 12 sequential rounds of east/west moves by each actor. In round 10, follow each move with an observation and a same-key retry. In round 11, evict the world object before retrying each move. The mutation subtotal excludes setup, observations and retries. All writes are serial in the latency trace. Compare with the joined local conformance run for concurrent and fault-injection behavior.
- Time is dispatch through complete response body receipt, including the loopback adapter and its real database calls. Reported p50 and p95 use nearest rank. Byte counts sum JSON bodies, with no HTTP, compression or physical storage overhead. Storage counters wrap actual direct and transactional DO puts, and classify replay value bytes by the baseline world value’s replay map or optimized pointer references. These are application payload bytes, not physical SQLite page writes or billable usage. Counters are collected after each timed request.

## Results

| Controllers | Path | Samples per variant | Baseline p50 / p95 (ms) | Optimized A p50 / p95 (ms) |
|---:|---|---:|---:|---:|
| 1 | Mutation | 12 | 22.11 / 36.53 | 19.21 / 25.15 |
| 1 | Observation | 1 | 9.60 / 9.60 | 6.51 / 6.51 |
| 1 | Hot retry | 1 | 20.81 / 20.81 | 10.92 / 10.92 |
| 1 | Evicted retry | 1 | 19.85 / 19.85 | 8.45 / 8.45 |
| 6 | Mutation | 72 | 40.92 / 59.02 | 22.24 / 38.16 |
| 6 | Observation | 6 | 35.74 / 44.07 | 11.74 / 22.81 |
| 6 | Hot retry | 6 | 35.75 / 49.58 | 8.73 / 10.85 |
| 6 | Evicted retry | 6 | 40.75 / 46.88 | 14.61 / 15.18 |

| Mutation subtotal | One baseline | One optimized | Six baseline | Six optimized |
|---|---:|---:|---:|---:|
| Full / fence head GETs | 24 / 0 | 12 / 12 | 144 / 0 | 72 / 72 |
| Head response bytes | 150,318 | 76,975 | 1,855,068 | 938,542 |
| Receipt lookup POSTs | 0 | 12 | 0 | 72 |
| Receipt lookup POST body bytes | 0 | 2,522 | 0 | 15,132 |
| Settlement POST body bytes | 80,244 | 188,020 | 953,984 | 1,986,930 |
| Settlement POST response bytes | 679 | 679 | 4,169 | 4,169 |
| Total SQL response bytes | 150,997 | 77,702 | 1,859,237 | 942,999 |
| Controller response body bytes | 105,410 | 105,410 | 1,018,750 | 1,018,750 |
| Outcome JSON submitted for durable receipt | 0 | 105,410 | 0 | 1,018,750 |
| Replay payload bytes written to world DO | 824,226 | 105,772 | 44,731,294 | 1,020,922 |
| All instrumented world DO put payload bytes | 887,401 | 181,195 | 46,145,409 | 2,744,445 |

All 84 timed mutations were accepted in each variant. Final canonical sequence and revision matched per pair (12/13 for one controller and 77/78 for six). All seven hot and seven evicted retries in each variant returned a JSON value equal to the original outcome in this trace. Optimized retries used one receipt lookup and one full head, with zero settlement POSTs and zero instrumented world DO puts. Baseline retried with two full heads, one canonical POST that took the idempotent path, and a local world write. The matched baseline here is the intact replay-cache case and does not cover historical receipts after local state loss.

The first preview echoed the full outcome even after a fresh success. On that separate six-controller pair, it cut head egress by roughly half while total SQL response bytes increased from 1,859,225 to 1,962,537 (+5.6%). That result motivated the compact acknowledgement. In the final run, the fresh SQL response contained a compact acknowledgement, cached exact lookup and duplicate-commit paths retained the stored outcome, and the controller wire totals matched the control. The final six-controller mutation pair reduced total SQL response bytes from 1,859,237 to 942,999. It increased settle-or-lookup request bytes from 953,984 to 2,002,062. An additional cross-provider bridge round trip per fresh mutation may dominate elsewhere. The six-controller p95 retry statistic is the maximum of six results.

## Limits and next comparison

The samples are one paired pass per controller count, with baseline first, on one local host. No regional RTT, real PostgREST overhead, concurrent load, inference, WATCH fan-out or day-scale soak. No latency SLO, recovery objective or budget has been set. Use an agreed target and host-representative measurements of the cross-provider contribution before considering a B trial. Preserve canonical history, Controller identity, receipt replay and rollback invariants in that comparison.

Optimized source fingerprints (SHA-256 prefixes, same in both fixture runs): world DO `7a2447895bc1`, settlement `5025e9077bcd`, snapshot storage `7dd290267219`, environment types `e0a56a86b8b7`, command settlement migration `402ea6c0a6be`.
