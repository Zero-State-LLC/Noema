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
