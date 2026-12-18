# Two residents under quorum and Player Tempo

**Decision for the current release.** Keep RFC-0019 quorum and the RFC-0136 three-cycle recharge cooldown. A shorter voting threshold changed both the stock recovered and the number of successful actions in this experiment. A live change needs independent review. [Quorum qualification #1160](https://github.com/Zero-State-LLC/Noema/issues/1160) · [Isolated comparison #1218](https://github.com/Zero-State-LLC/Noema/issues/1218)

## Scope and method

This experiment exercises the Worker HTTP handler, signed fixture Controllers, the World Durable Object, and its alarm handler. The clock and storage are local test doubles. A simulated delivery loss discards a result and recreates the object before the exact request is retried. Production, a hosted isolation service, PostgreSQL durability, the Orin scheduler, and physical network latency are outside this comparison.

The initial runs used Noema `4a2c38c12443f18c98c67f26f68ff73143ac36b4`, Node 26.13.1 and Vitest 5.0.5 on Windows. The [test](../../workers/noema/test/clock-study.test.ts) includes the entire input schedule. Use the locked dependencies in `workers/noema`, set `NOEMA_CLOCK_REPORT=1`, then run `npm test -- test/clock-study.test.ts --reporter=verbose`. The three JSON records expose the outcome sequences and each round's time, cycle, head sequence, generator condition, stock, cumulative charges, harvests, votes, refusals and batch delay.

The fixed seed is the transport fixture at cycle zero on 2026-12-17 00:00 UTC with an 80-condition generator, four units of salvage, a stock cap of 16, a one-cycle shout and two entered residents. Player A starts with two energy. The schedule uses no random sampling. Request keys derive from the time and actor slot. Signed token bytes are excluded from comparisons.

At 300-second intervals over two virtual hours, A and B alternate recharge and one-unit harvest attempts, beginning with A recharging. B misses the four rounds from 900 through 1,800 seconds. Both miss 3,000, 3,300 and 3,600 seconds. There are 38 work submissions per arm. The first harvest is retried after an uncertain acknowledgement. Idle probes must preserve cycle and sequence.

The quorum arms add at most one WAIT per observed cycle per resident after 900 or 300 seconds. The third arm pins `player-tempo/1.0` in `OBSERVED_LIVE` on an isolated test world. Both offers share a simulated instant. A pending action with no peer receives an alarm at 20 seconds. No WAIT is supplied to the tempo arm. Measurements use virtual time, including the idle interval.

## Results

| Measurement | Quorum 900 s | Quorum 300 s | Player Tempo |
| --- | ---: | ---: | ---: |
| Committed cycles | 5 | 16 | 21 |
| Median / longest interval between commits, seconds | 900 / 1,800 | 300 / 1,500 | 300 / 1,200 |
| First commit and shout expiry, seconds | 2,100 | 300 | 0 |
| Explicit WAIT receipts | 10 | 32 | 0 |
| Successful harvest / recharge | 10 / 2 | 19 / 3 | 19 / 6 |
| Work refusals | 26 | 16 | 13 |
| Successful work receipts per virtual hour | 6 | 11 | 12.5 |
| Successful offers by virtual settlement delay | 12 at 0 s | 22 at 0 s | 22 at 0 s, 3 at 20 s |
| Final stock | 1.0282 | 4.2194 | 7.4334 |
| Generator wear | 4 | 6 | 12 |
| Final sequence | 44 | 95 | 88 |

Intervals exclude the time to the first commit. With the 900-second threshold, stock reached zero at 900 seconds and recovered to 1.6548 when B returned at 2,100 seconds. More frequent cycles let the same workload harvest sooner. The tempo arm completed three more recharges than the shorter quorum arm, with twice the wear. The results describe the prescribed workload only.

Every successful work receipt identified one distinct transfer or recharge event in the applicable sequence range. Each refusal carried an error. Recovery preserved cycle, sequence and stock, and all three runs ended with zero unsettled work. Two executions matched on the reported round series, outcomes and delays. A separate regression keeps a silent participant in quorum at the inclusive 1,800-second boundary, retries a closing vote across recreation, and checks recharge refusal in cycles 0–2 followed by success at cycle 3.

The [archived seven-Controller telemetry](https://github.com/Zero-State-LLC/Noema/issues/1160#issuecomment-7606331093) reported a 993-second median, 94 commits and 101 accepted recharges in 24 hours. Its roster, connectivity and workload differ from these two-resident arms. The reproduced 900-second arm is the experimental baseline. A pinned hosted run with real elapsed timings and service interruption remains necessary for #1160.
