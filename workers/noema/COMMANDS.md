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
