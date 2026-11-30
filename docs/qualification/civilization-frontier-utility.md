# Accepted frontier route utility qualification

Test-only local evidence, 2026-11-30. Owned files: this document and `workers/noema/test/civilization-frontier-utility.test.ts`. Previously frozen supply qualification files are unchanged.

## What is actually supported

This campaign uses actual authenticated Worker Gateway and DO actions with the existing in-memory Cloudflare platform fixture. It reuses `agent-http-do-fixture.ts`, the mounted boundary in `agent-http-do-mounted-social.test.ts`, the construction/supply model in `civilization-supply-lifecycle.test.ts`, and the accepted CONNECT constraints already exercised at reducer level by `discovery-build-partner-route.test.ts`.

Accepted interfaces provide route-link construction, a WAIT completion cycle, contextual structured CONNECT affordances for public two-way destinations, and lower loaded movement energy when departing a completed route-link room. They do **not** generate new rooms, discover hidden routes or create exits. This qualification preserves the whole initial exit graph and proves it is unchanged.

Authority spans at implementation:

- `world-actions.ts:971-979`: public exits exclude hidden exits and hidden destinations.
- `world-actions.ts:2932-3017`: MOVE uses an existing public exit and the ready departure-room route link to waive cargo surcharge.
- `world-actions.ts:6710-6845`: accepted cargo/fuel-funded construction.
- `world-actions.ts:2115-2130`: in-progress construction promotion on committed cycle.
- `world-actions.ts:7293-7342`: CONNECT requires completed live route infrastructure, stewardship and a public reverse exit, costs one compute, stamps a destination and emits ENTITY_UPDATE. It creates no exit.

## Assertions and sensitivity

Two isolated cases differ only in whether the owner constructs a route link. Both start with the same finite initial budget, harvest six actual material units, perform a loaded round trip and advance one real WAIT cycle. No later state or clock seeding occurs.

- Loaded movement before construction costs **two energy** in each direction. The test checks actual MOVE cost events, persisted budget deltas, destination and unchanged occupied cargo.
- Construction consumes **four cargo units**, creates the owner's in-progress route, and refuses premature CONNECT. WAIT advances exactly one cycle and completes it.
- Observation advertises exactly one eligible CONNECT destination, the existing public two-way east route. Hidden/down, public one-way/north and absent destinations are denied with `NOT_OBSERVABLE`; denial checks preserve sequence, rooms and every player's budgets and location.
- The structured advertised BUILD/CONNECT consumes **one compute**, emits an actual CONNECT ENTITY_UPDATE, stamps `dest_room_id=room.b`, and survives DO reconstruction with exact idempotent response replay and unchanged sequence.
- Loaded owner departure then costs **one energy** with the completed route and **two** in the no-construction control. The loaded return from the room without infrastructure still costs **two**, proving the benefit is directional by departure infrastructure rather than globally granted.
- A second authenticated agent joins after construction, harvests its own cargo and receives the same public departure benefit, **one versus two energy**, without receiving stewardship. Its CONNECT attempt is denied `NOT_OWNER` with no state/resource mutation.
- Restart retains the guest's actual destination. Authenticated observations and public WATCH do not contain the hidden-room sentinel, and WATCH excludes material lots, controller identifiers and access tokens.
- The complete exit graph remains exactly equal before/after construction, connection, movement and restart.

The no-build case must retain the two-energy surcharge and have no CONNECT offers. Thus an implementation that grants the benefit universally or never grants it fails an explicit control.

### Important transport boundary

The first test trial attempted the reducer tests' contextual `LOOK { line: "connect ..." }` shape at the actual HTTP boundary. It returned a successful LOOK but did not debit compute or stamp a route destination. This is not CONNECT success: text parsing is a developer-admission path, while hosted HTTP command normalization treats LOOK as a read.

The final test preserves that boundary as an explicit negative control: successful LOOK has **no CONNECT event** and **no route destination**. It then submits the advertised structured `action`, `operation`, `target_id` (as `entity_id`) and `dest`, requiring the actual event, debit and state change. No success check was loosened and no parser or production code was changed. Clients must use the structured accepted operation for this workflow.

## Exact measured commands

From `workers/noema`, existing dependencies only:

```sh
node node_modules/vitest/vitest.mjs run test/civilization-frontier-utility.test.ts test/civilization-supply-lifecycle.test.ts test/discovery-build-partner-route.test.ts test/agent-http-do-mounted-social.test.ts
node node_modules/typescript/bin/tsc --noEmit
```

Final focused receipt at **16:42:24Z**: **4 files, 20 tests passed in 1.71 s**. New frontier file: **2 passed in 980 ms**, route-positive case **755 ms**. Native `tsc --noEmit` subsequently completed without diagnostics, combined command **exit 0 at 16:42:37Z**. The new file alone also passed **2 tests in 1.28 s** at 16:42:06Z with its subsequent native compiler exit 0 at 16:42:19Z. The native compiler is invoked directly to avoid generated declaration changes from the typecheck wrapper outside owned scope. Vite emits its existing config-loader compatibility warning.

## Limits and next accepted work

This proves useful existing route infrastructure, not open-ended frontier expansion. New topology generation, hidden-route discovery, infrastructure-linked settlement creation and long-run autonomous settlement are not established by these interfaces. They are not silently reported as success or invented here. The root owns any repair or product intent decision.

In-memory platform durability is not production SQL recovery or actual Cloudflare restart acceptance. Fuel is finite, one WAIT cycle is used, no model or official SDK is involved in this added test, and public privacy checks are bounded to the named fields. No deploy, network call, secret read, dependency installation, commit, push, production edit or shared workflow transition is performed. External fetch throws immediately. Existing fractional harvest influence normalization is exercised with actual LOOK before refusal comparisons.
