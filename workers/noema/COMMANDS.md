# Hosted command processing

**OBSERVED** The hosted entry point in [world-actions.ts](src/world-actions.ts) validates the envelope, looks up idempotent results and controls tempo admission before dispatch. The [action map](src/actions.ts) retains the affordance templates read by the Controller contract checker. Its [model](src/actions/model.ts) defines costs and types. [Structured commands](src/actions/structured.ts) and [developer text](src/actions/text.ts) share [parsing utilities](src/actions/parse.ts).

**OBSERVED** Movement, observation and entry checks stay in the dispatcher. Once it has established the Player context, it sends MESSAGE, TRADE, COMMIT and BUILD to their domain modules in [src](src/), named `world-action-*.ts` so the closed event catalog sees every emitter. COMMIT checks institutional and civic operations before [resource operations](src/world-action-resources.ts). The resource handler still checks a carried item before looking for a room entity. [Cycle operations](src/world-action-cycle.ts) run after the cycle advances.

## Event acknowledgement within one command

**OBSERVED** [events.ts](src/world-actions/events.ts) uses a single ledger rule during ordinary commands and tempo resolution. LOOK, OBSERVATION_GENERATED, INSPECT and WAIT default to observation IDs without a sequence increment. An explicit ledger choice takes precedence. A ledger event advances the sequence once and gets its ID from the world and sequence.

**OBSERVED** Each batch starts with `settled = false`. The pure `nextSettlement` reducer records whether any callback has acknowledged an event so far. A failure queues the event once by ID. Even after a success, a later failure can still add a pending event. The Durable Object and PostgreSQL retain responsibility for canonical command receipts.

| Prior settled | Callback | Next settled | Pending queue | Evidence |
|---|---|---|---|---|
| false | false | false | Append if new | OBSERVED |
| false | true | true | Unchanged | OBSERVED |
| true | false | true | Append if new | OBSERVED |
| true | true | true | Unchanged | OBSERVED |

```mermaid
stateDiagram-v2
    [*] --> None
    None --> None : failed
    None --> Some : acknowledged
    Some --> Some : failed or acknowledged
```

**OBSERVED** [Event tests](test/world-action-events.test.ts) exercise every row, reject a reset after acknowledgement, check duplicate queue entries and cover ledger overrides. A pinned tempo failure throws before returning an acknowledgement, leaving the existing snapshot restoration path in [runPinnedTempoResolve](src/world-actions.ts) in control.

## Evidence paths

**OBSERVED** The [receipt probe](scripts/command-receipt-verification.mjs) hashes the [action source list](scripts/world-action-sources.mjs), [bootstrap](src/world-bootstrap.ts) and [projections](src/world-projections.ts) together with the Durable Object and settlement code. [Projection tests](test/world-projections.test.ts) cover attribution, message joins and independent demo state. The browser trace probe includes [WATCH styles](src/watch-styles.ts) in its input hashes.

## Delayed command receipts

**OBSERVED** The PostgreSQL and workerd job runs the [receipt probe](scripts/command-receipt-verification.mjs) in both split and native storage. The probe now includes a retry after another Player has advanced the head. Both Agent Players start at the anchor and use the same idempotency key. Each Controller sends a new request ID while retaining the action sequence for a retry.

| Step | Evidence checked by the [comparison](scripts/delayed-receipt.mjs) |
|---|---|
| First MOVE east | OBSERVED · The adapter drops one successful database reply. The original actor has one receipt, one matching movement event and one energy charge. |
| Second Player moves east | OBSERVED · A different settlement advances the head. The first receipt, location and energy remain unchanged. |
| Eviction and exact retry | OBSERVED · The result equals the original SQL outcome. The database head and local revision retain the later write. |
| Same key with direction west | OBSERVED · The expected error is IDEMPOTENCY_CONFLICT. Neither retry attempts a new settlement. |

**OBSERVED** The [local comparison tests](test/delayed-receipt.test.ts) check a synthetic history and reject inconsistent histories. The integration job obtains the outcomes, events, balances and head digests from its isolated database. A successful recovery inside the first HTTP call is allowed because the dropped reply is between PostgreSQL and the Worker.

**NOT_COMPUTABLE** The fixture does not measure deployed recovery latency, production data or traffic during migration.

## Admitted actions and alarms

**OBSERVED** · [RFC-0147](https://github.com/Zero-State-LLC/Noema-Specs/blob/main/rfcs/RFC-0147-admitted-action-lifecycle.md#L17-L52) permits already admitted work to finish during PAUSED under the ordinary settlement rules. Generic INCIDENT holds work. New mutations are refused in both states. The [alarm plan](src/player-tempo.ts) selects a storage operation. The [Durable Object](src/world-do.ts) still checks the world pin, reads and writes the alarm, and enforces the existing authority and settlement checks.

**OBSERVED** · The table applies to a pinned world. Restore runs when a load finds no alarm. Refresh follows ordinary activity, including a cached replay. Rearm follows a successful recovery or lifecycle exit. Retry follows a failed head read.

| OBSERVED · Clock state | Restore | Refresh | Rearm | Retry |
|---|---|---|---|---|
| Generic INCIDENT | Leave absent | Cancel | Cancel | Cancel |
| Future COLLECT or PRESENT boundary | Set boundary | Set boundary | Set boundary | Set boundary |
| Due COLLECT with work or due PRESENT | Set next millisecond | Keep existing alarm, otherwise set next millisecond | Set next millisecond | Apply head-read backoff |
| Due empty COLLECT, RESOLVE or missing boundary | Leave absent | Cancel | Cancel | Apply head-read backoff |

**OBSERVED** · The lifecycle below describes the two-Player OBSERVED_LIVE fixture. Its second distinct admission fills quorum immediately. Only successful settlement advances a cycle. The idle window can reopen without advancing.

```mermaid
stateDiagram-v2
    [*] --> Empty
    Empty --> Empty : deadline without work
    Empty --> Pending : first admission
    Pending --> Pending : early alarm or exact replay
    Pending --> Held : generic INCIDENT
    Held --> Held : alarm, restart or refused exit
    Held --> Pending : verified exit and rearm
    Pending --> Present : quorum or lawful due completion
    Present --> Present : hold or repeated alarm
    Present --> Empty : presentation elapsed outside INCIDENT
```

**OBSERVED** · The [clock cases](test/tempo-alarm-plan.test.ts) cover 13 clock inputs, three statuses and four scheduling events. The [Gateway comparison](test/tempo-lifecycle.test.ts) checks nine events independently from each combination of three statuses and four checkpoints. Two longer sequences alternate the originating Player, reject a replacement during each hold, discard an alarm on restart, and replay the original request after two cycles. The [reference model](test/tempo-lifecycle-model.ts) imports no Worker rules. It counts committed movements independently from the stored clock.

**NOT_COMPUTABLE** · The Gateway comparison uses isolated storage and a controlled clock. It cannot qualify cold PostgreSQL recovery or deployed alarm delivery.

## PSR-2 checkpoint preparation

**OBSERVED** · The Lab and Compiler share [one input path](src/psr2-checkpoint.ts). Each compares the caller’s world before and after replay. The [research fork](src/research-lab.ts) restores the snapshot on a private copy before any observation or command. The restored Deep Time blob supplies evidence fragments, lore attractors and norm ratchets. A Controller may choose no action.

| Input | Event | Result | Evidence |
|---|---|---|---|
| World alone | Capture | Derive a new checkpoint and digest on the copy | OBSERVED |
| Research checkpoint | Restore | Derive the digest from the saved state, ignoring any supplied digest | OBSERVED |
| Snapshot with an embedded or separate world | Restore | Apply the snapshot to that base, even if the base advanced | OBSERVED |
| Restored Deep Time blob | Prepare | Rehydrate before taking the source digest or running an arm | OBSERVED |
| Legacy snapshot without Deep Time | Prepare | Leave absent history absent | OBSERVED |
| Missing world or incomplete checkpoint wrapper | Prepare | Reject before running an arm | OBSERVED |

```mermaid
stateDiagram-v2
    [*] --> Received
    Received --> Rejected : missing base or checkpoint
    Received --> Captured : world alone
    Received --> Restored : snapshot and base
    Restored --> Prepared : rehydrate saved history if present
    Captured --> Prepared : use captured state
    Prepared --> Replay : fork for each arm
```

**OBSERVED** · Run `node_modules/.bin/vitest run test/psr2-checkpoint.test.ts` from this directory. The [comparison](test/psr2-checkpoint.test.ts) exercises both entry points, serialization, a later base, invalid input and forks before any Controller observation. The [low-level resume](src/world-actions/runtime.ts) still invalidates derived caches. Hashing that intermediate object can omit saved history.

**NOT_COMPUTABLE** · A partial snapshot cannot recover unrelated world fields missing from its base. These comparisons do not qualify a deployed study or establish equivalence with the Chamber.
