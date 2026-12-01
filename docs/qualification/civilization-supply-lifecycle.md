# Bounded supply and infrastructure lifecycle qualification

Local test-only evidence, 2026-11-30. No product mechanics or production files changed.

## Scope and existing authorities

`workers/noema/test/civilization-supply-lifecycle.test.ts` uses the real Worker Gateway, agent token authentication, Durable Object handler and accepted reducer actions through `agent-http-do-fixture.ts`. This extends the existing `civilization-integration-campaign.test.ts` resource/repair campaign and shares the actual mounted boundary used by `agent-http-do-mounted-social.test.ts` and `agent-http-do-materials.test.ts`. No SDK or model is involved in this additional lane.

Existing mechanics, not new promises:

- `world-actions.ts:6491-6625`: HARVEST stock depletion, budget debit, typed material acquisition and transfer/update events.
- `world-actions.ts:6710-6845`: BUILD/CONSTRUCT cargo/fuel payment, single infrastructure slot and in-progress production node.
- `world-actions.ts:2050-2130`: committed cycle production and infrastructure promotion.
- `world-actions.ts:10004-10035` and `resource-production.ts`: bounded stock regeneration and infrastructure production modifier.
- `construction.ts:35-45`: production-node cost is energy 7, compute 3, occupied storage 4.

## Requirement-to-check map

Each of two isolated runs begins with a four-unit material node and an empty hold. Only the initial scenario endowment is seeded after real ENTER_WORLD. No state, stock, clock, outcome or budget is patched after the campaign begins.

1. BUILD with no cargo is denied with `BUDGET_EXCEEDED`, without sequence, room or budget mutation.
2. Actual HARVEST consumes four node units, costs two energy, fills four hold units and returns SALVAGE_COMPOSITE lots and a RESOURCE_TRANSFER event.
3. Exhausted HARVEST is denied with `FORBIDDEN` and no resource debit.
4. BUILD consumes the acquired occupied cargo, costs seven energy and creates an owned in-progress production node. Restart followed by the identical idempotent request returns the exact prior response without another sequence increment or build.
5. Exactly three real WAIT commands advance exactly three committed cycles, promote construction, regenerate within the four-unit cap and permit repeated integer harvests. Each recovery has an actual PRODUCTION ENTITY_UPDATE event. Every cycle then rejects an above-stock request.
6. Restart after each cycle preserves rooms, infrastructure, budgets, material lots and cycle. OBSERVE reacquires application state after reconstruction.
7. A second production-node build is denied with `SLOT_OCCUPIED`. The completed asset is present in the authenticated observation. Public WATCH returns HTTP 200 without hidden-room sentinel, material lots, token or controller identity fields.

The second run is a safe isolated initial-condition negative control: the identical workflow has zero initial regeneration. It still builds and advances three cycles, but stock stays zero, no PRODUCTION event appears, no subsequent harvest succeeds and total recovered material remains zero. Positive recovery must be greater than zero. An unsupported regeneration path cannot silently count as success.

The first trial exposed existing integer budget normalization: HARVEST stores a fractional influence increment, and the next command floors it. The test now performs an actual LOOK before taking each refusal snapshot, so normalization is not mistaken for denial spending. This does not patch application state or waive budget equality.

## Commands and measured results

Run from `workers/noema` using existing dependencies only:

```sh
node node_modules/vitest/vitest.mjs run test/civilization-supply-lifecycle.test.ts test/civilization-integration-campaign.test.ts test/agent-http-do-materials.test.ts test/agent-http-do-mounted-social.test.ts
node node_modules/typescript/bin/tsc --noEmit
```

Final receipt at 2026-11-30 16:21:35Z: **4 files, 20 tests passed**, Vitest duration **2.02 seconds**. The new two-case lifecycle file passed in **1,149 ms** (positive **792 ms**, zero-regeneration control **356 ms**). Native `tsc --noEmit` then completed with **exit 0**, and the combined command completed at 16:21:49Z with **exit 0**. An earlier compiler run correctly found an optional event-payload access in this new test, repaired with optional chaining before this final rerun. Vite reports its existing config-loader compatibility warning.

The native compiler is invoked directly to avoid the `npm run typecheck` wrapper's generated declaration writes outside this lane's owned files. No installation, remote request, secret read, commit, push, deploy or shared workflow transition is performed. Tests explicitly throw on any external `fetch`.

## Constraints and gaps

- This is a three-cycle bounded workflow with a finite initial fuel endowment, not proof of indefinite economic self-sufficiency, live fleet behavior or production balance.
- Regeneration and construction are supported by accepted interfaces, so neither is marked unsupported or replaced with invented success.
- Construction consumes the existing occupied-cargo ledger. This lane does not claim construction reconciles exact typed-lot provenance. Existing material-specific consumption is separately covered by the adjacent REFINE/CONVERT suite.
- Cloudflare storage is an in-memory platform substitute. Reconstructing the DO proves this fixture's persisted-state behavior, not PostgreSQL recovery, hosted failover or actual Cloudflare alarm delivery.
- One agent drives the real existing WAIT quorum. No arbitrary disasters, demand, admin privileges, new mechanics, wall-clock sleeps or settlement-success mocks are introduced.
- Public privacy checks establish absence of the named private fields and hidden sentinel. They are not exhaustive privacy review, accessibility testing or public economic storytelling acceptance.
