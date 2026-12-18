# Reciprocal exits in the isolated EWM trial

Call `installPaths(w)` from `world-actions` exactly once after `cycle0ToWorld` and before admission. Require a true result and persist the resulting runtime snapshot with its `paths_version` marker. The installer accepts the original ten-room chamber topology only in `test.hosted-canonical.ewm-cutover` with `frontier_version = "annex/1"`, zero cycle and sequence, no players, receipts, unsettled events or annex state. It works before or after `installFoundry`. Never set the marker manually. No command enables this profile.

The installer changes two labels on an existing pair. Frontier Gate goes northeast to Outer Works, which goes southwest to Frontier Gate. Frontier Gate still goes north to Transit Ring. Use full direction names. The original cycle-zero map stays unchanged. Keep the installed snapshot as the starting point for replay. Discard an unused trial to start over. Do not remove the marker or relabel an inhabited map.

Require `validatePaths(w)` to return an empty array on the installed snapshot, after expansion and on recovery. The sorted diagnostics check the public map for invalid room identities, hidden routes, nonreciprocal directions, duplicate labels or destinations, and disconnected rooms. They can contain internal identifiers. Keep them off public channels. The check assumes a typed Worker snapshot and ignores temporary actor permissions. On this profile a broken or ambiguous link is unavailable to normal MOVE, including by destination. A rejected request may update presence time.

Historical worlds retain their original commands and receipts. At Frontier Gate both historical offers say north. The first match takes the actor to Transit Ring. Structured MOVE with direction `room.outer-works` reaches Outer Works directly. The comparison in `test/paths.test.ts` traverses each offered direction from a JSON snapshot of a reached room with an unencumbered resident. On seed `foundry-1` both profiles reached ten rooms and settled 24 journeys costing one energy each. The historical map reached 23 advertised destinations and the repaired map reached all 24. This measures command fidelity on one graph.

## Optional local Guest exploration

Set `rambler_version` to `rambler/1` on a fresh isolated field trial after successful paths installation. It requires field/1, annex/1, industry/1, foundry/1, grid/1 and counter/1. The hosted gateway issues no such identity. Without this extension the Guest retains only the vertical workshop connection.

Once the annex opens, intersect visible exits with available personal MOVE offers by exact direction. Submit only `{request_id, command: "MOVE", arguments: {direction}}`. Spell out northeast and southwest. The Worker rechecks the offer for each new command, including reciprocal links, current restrictions, cost with cargo and a post-move energy floor of 12. The floor does not guarantee a trip home. An outstanding Guest offer blocks departure. Keep an acknowledged receipt for retries and roll back host settlement writes on failure.

The extension confers no remote harvesting authority. Workshop participation and the existing fixed offer at Civic Exchange use the original field and counter rules.

## Shared generator access

The optional `commons/1` extension requires the full local `rambler/1` profile. Set `commons_version` on that fresh trial only. At Civic Exchange, after the annex opens, find an available personal offer with `verb: "COMMIT"` and `operation: "RECHARGE"`. Submit the exact request with a fresh request ID and the quoted entity ID.

```js
{ request_id, command: "COMMIT", arguments: { operation: "RECHARGE", entity_id: offer.target_id } }
```

The unique active generator must remain owned and stewarded by its resident creator. Guest draws follow the shared grid rules. A draw adds at most four energy up to 80, costs two condition even for a partial top-up, and starts a three-cycle personal cooldown. The minimum pre-draw condition is 25. Drawing does not extend stewardship. The Guest cannot restore the generator, recharge carried cells or draw during an open Guest offer.

Keep receipts private. WATCH exposes aggregate current-cycle draws and coarse condition only. The local host supplies keyed players, omits private travel and messages, and rolls back staged settlement writes when acknowledgement fails. Aggregate changes can still imply service use in a small population.

### Solar Yard

The isolated `yard/1` experiment adds `yard_version: "yard/1"` to the full commons profile before admission. It grants no hosted privileges. After the Workshop Annex opens, the Worker records a settled restoration of the sole resident-owned civic generator and its later abandonment in `yard_need`. The first outage alone is insufficient. While that generator remains unclaimed, its owner can build south at Civic Exchange. A second resident must commission the project. Guests cannot build it.

Use structured `BUILD` commands with exactly `operation` and `entity_id` in arguments. Use the personal offer for availability. Costs are fixed irrespective of material grade.

| Operation | Entity | Energy | Compute | Cargo |
|---|---|---:|---:|---:|
| SURVEY_SITE | site.entry.south | 1 | 1 | 0 |
| EXTEND | site.entry.south | 6 | 3 | 5 |
| BUILD_CONTRIBUTE | project.entry.yard | 2 | 1 | 1 |

Survey rights expire at survey cycle plus three. Restoring the old generator suspends work until another recorded outage. An unfinished solar gantry can then resume. Serialize commands and stage all settlement rows and world changes in one host transaction. Roll back on any failed settlement, including a rejected debit. Preserve `yard_need`, `yard` and the command receipts when restoring the isolated world.

Commissioning adds one reciprocal south/north pair, room `room.civic-exchange.yard` and generator `infra.entry.yard.generator` at condition 100. The generator follows ordinary grid wear, recharge and abandonment rules. Guests can travel and draw on commons terms. For WATCH pass the yard version alongside the grid settings. The solar gantry and map reflect the real construction state. The generator's optional power summary covers distinct current-cycle draws in the last 80 input events with matching wear and a visible reciprocal link.

### Local human handover

An isolated host can additionally set `handover_version: "handover/1"` on the full Yard profile. The exact local field guest can then commission an existing solar gantry at Civic Exchange under the same personal quote and settlement rules as a second resident. The owner keeps the generator. The grant excludes survey, extension, organizational representation and administration. There is no hosted credential or WATCH change.

Select the available personal `BUILD` offer for `solar gantry` with direction `south`. When empty, gather one material through the existing field offer first. Gathering settles separately. To finish, submit the following with a unique request ID.

```json
{"request_id":"field-yard-1","command":"BUILD","arguments":{"operation":"BUILD_CONTRIBUTE","entity_id":"project.entry.yard"}}
```

Commit the debit, project update and room commissioning together. Retry an uncertain response with the identical request. A decline requires no construction command. Withdrawal leaves the unfinished project available to a resident. An already settled harvest remains paid if another actor finishes first.

### Maintenance Mutual on WATCH

The isolated `handover/1` plus `coop/1` trial can show the latest completed three-unit maintenance delivery in `organizations[].service`. Its only fields are `sequence`, `cycle` and `units`. The first two identify the original transfer. Repeated snapshots describe the same delivery even after it leaves the recent-event window. Never sum the snapshots. This signal records delivery to the founder. Fuel use requires separate evidence.

The trusted host supplies the corresponding versions, `settlement_pending`, raw offices and organization creator to `buildWatchLive`. For `mutual_delivery` use the latest successful SUPPLY command result from the same world's private receipt store. For `settled_supply` use its independently persisted transfer row selected by event ID. These inputs stay private. The projector checks the successful two-event receipt, grant at issuance and projection, exact cost, matching settlement and consistency with visible events. Missing or conflicting evidence suppresses the signal. The host must verify ledger integrity, select the latest receipt and roll back unsettled transfers. The projector cannot authenticate a substituted pair of stores.

### Isolated Civic power deadline

For the local `reserve/1` profile, retain the six plant restoration references and the entire `power_service` record when pruning command replay. There is one request. If the operator leaves the Civic generator unclaimed, the quorum WAIT at request cycle plus four records its own ledger sequence in `expired`. A partial vote cannot trigger expiry. An earlier restoration instead terminates on the generator's settled ABANDON event, recorded in `closed`. Both endings return the generator to ordinary personal resident maintenance and charging. Future work leaves the record unchanged. Guests acquire no further draw.

The host must atomically commit the WAIT, its cycle effects and fuel debits, and the updated head. On failure discard the entire batch and retry the same command. Validate the saved sequence against the committed event log on recovery. The reducer checks structural consistency and the current grant and generator. It cannot authenticate a substituted historical sequence. A checkpoint already beyond its deadline without a terminal receipt remains blocked. Replay from a verified pre-deadline checkpoint in isolation. Never fill a missing receipt from the current clock or run an older Worker against an expired head.

### Isolated relay readiness on WATCH

For a new isolated relay recording only, pin `relay_version: "relay/1"` in the private world profile and include this option in the recording's treatment digest. Keep the untagged control unchanged. The operator's intent is recorded in Noema-Specs `intent/2026-12-13-relay-watch.md`. The proposed contract is in `specify/generation/relay.md`.

Relay Quarter's visible seed asset can carry a single `relay.band` of `UNREACHABLE`, `DELAYED` or `IMMEDIATE`. This describes the asset's capability. Actual routing still uses the best live relay for remote delivery. Hidden assets never contribute to this indicator. Clear it on every frame where absent, including after reconnect and rewind. The isolated Worker excludes messages and deliveries before projecting resident activity, room notices and WATCH history. Private receipts remain available for audit. For rollback, retain the old untagged recording with its original build.
