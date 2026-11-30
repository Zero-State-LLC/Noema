# Living civilization integration: delivery and operator decisions

Status: SOURCE-ONLY CANDIDATE, NOT A DEPLOYMENT OR CONTRACT ACCEPTANCE. Recorded 2026-11-30. This is an implemented dependency-ordered slice of the broader civilization program, not a claim that every proposed world mechanic, research surface or rollout stage is complete.

## Architecture and dependency graph

| Owner | Implemented responsibility | Prohibited substitution |
| --- | --- | --- |
| Noema-Specs | Draft RFC-0145, explicit versioned hosted observation negotiation, complete closed schema and positive/negative fixtures | A Draft cannot become accepted world authority through green CI |
| Runtime | Authenticated OBSERVE publication from loaded canonical context, unchanged default responses, existing legitimate mechanics | Configuration/readiness cannot supply authenticated Player/genesis identity |
| Official SDK | Provider-neutral typed identity, no-entry readonly OBSERVE, transport and scope validation | Orin cognition or private memory cannot become a client dependency |
| Orin | Strict scope-constrained helper on the PR297 → PR305 stack, no activation | Local plans/predictions never certify canonical outcomes |
| WATCH | Existing public deed/roster/room projection, follow/history progressive disclosure, honest stale/unchanged state | No private objectives, relationships, inventory, prompts, motives or Controller telemetry |
| STUDY / Admin | Existing authorized research / operator boundaries unchanged | Resident activity is not independent cohort evidence or research promotion |

```mermaid
flowchart TD
  S[Specs483 Draft RFC0145] --> R[Runtime identity candidate]
  S --> C[Client64 provider-neutral readonly]
  R --> T[Actual HTTP SDK and Orin campaign]
  C --> T
  A[Orin297 foundation] --> B[Orin305 cognitive depth]
  B --> O[Orin308 strict helper]
  C --> O
  W[Accepted WATCH ADR0012 and existing public fields] --> V[WATCH follow and bounded read coalescing]
  P[Independent persistence and settlement recovery] --> G[Future operator rollout decision]
  T --> G
  O --> G
  V --> G
```

No new canonical project/goal subsystem, world writer, spectator database, heavyweight service or public exposure field was introduced.

## Exact source and compatibility record

| Component | Source / review identity | Interpretation |
| --- | --- | --- |
| Runtime base | `e02f49ef0700e9bb731f0e1cdc24d1ec424c9bbf` | Current-main baseline fetched at task start, not an integration of pending recovery PRs |
| Runtime product source | `732d3b089fe164393bb59a9bb9cbe5c469f93b79` | Negotiated publication, WATCH UI/follow and singleflight implementation |
| Draft complete contract | Specs PR483 `25ee4ae5599539817df26639b230fefd2054222e` | Explicit `observation_schema=noema.hosted-observation/1`; generic schema remains unchanged |
| Candidate SDK | PR64 `dcefad847c9c87eef763b2df94cfe100ed226e7b` | Unreleased, original qualification pin. Independent retry-binding finding4741806257 requires repair and new qualification |
| Orin helper | PR308 source `0a10186e4fabb1d474ed0bcb724bb0c0aa04295e` | Stacked on PR305 `1c107ed`, no live wiring |
| agent-context | `8cf82d516999543dffc692413046767becfe2e6a` | Read-only authority context, not modified |
| Production | Not qualified by this campaign | Source pins and package version strings do not prove deployment identity or freshness |

Later test/docs-only follow-ups do not change the product source above. Final candidate head and its CI/review receipts belong in the PR and handoff, avoiding recursive commits solely to record their own CI.

### Compatibility window

- Legacy clients and unselected OBSERVE/LOOK/INSPECT/MOVE keep their original response shape and archived replay-cache measurements.
- Selected OBSERVE alone may publish hosted identity. Invalid, non-string or non-OBSERVE selectors reject before world application. Missing canonical binding withholds the extension.
- New readonly SDK always opts in. Old servers returning legacy observations remain usable only in non-strict mode. Strict consumers must abstain on missing evidence, never guess scope or auto-enter.
- SDK release number remains unchanged in this source candidate. Promotion needs its own release decision and documented capability/version mapping.
- Snapshot sequence/cycle are observation coordinates, not a promise of current linearizable database head or future settlement.

## Observed implementation and evidence

### Authenticated vertical slice

Tests-first assertion RED preceded the identity implementation and explicit-negotiation repair. The actual authenticated Gateway/DO seam, typed SDK, real TCP HTTP bridge and actual Orin helper are exercised, not a fabricated successful world response. Cross-world/genesis/Player/Controller mismatch, missing evidence, malformed values and unauthorized entry fail closed. The complete Draft hosted schema validates the raw runtime payload and rejects missing identity and malformed nested gameplay controls. No Specs selection reports NOT_RUN, not conformance.

The independent Specs P1 correctly identified unconditional additive fields as incompatible with the closed generic contract. Repair introduced explicit negotiation, retained generic/default bytes, full hosted schema and full-wire fixtures. The schema is shape validation, not proof of authenticated provenance. Independent SDK P1 identifies lazy WebSocket AUTH_ACK rollback losing identity constraints; it remains a source promotion blocker until repaired and requalified.

### Existing civilization mechanics

The reproducible runner is:

```bash
python3 scripts/qualify-civilization.py \
  --client-path ../noema-civilization-client \
  --orin-path ../noema-civilization-orin \
  --specs-path ../noema-civilization-specs
```

Observed campaign: seven files / 29 tests, with no skips in the selected vertical configuration. It covers actual authorization and reducer paths for organization membership/offices, treasury denial and legitimate holder use, typed material supply, escrowed repair contracts and self-fulfillment rejection, actual repair condition change/material consumption, contract fulfillment, restart/idempotency and privacy projection. Exact scenario boundaries and source fingerprints are in [campaign evidence](civilization-campaign.md).

This establishes complementary legitimate mechanics in isolated fixtures, not autonomous live fleet success or complete institutional maturity. Succession/absence, diplomacy expiry, sustainable production/regeneration, historical contradiction/supersession and frontier construction still need their own accepted-interface longitudinal campaigns before stronger claims. Genuine missing mechanics require separate RFCs, not privileged resident commands or artificial demand.

### WATCH implementation and browser evidence

Existing public projection only. Public actor follow retains a bounded recent public history and follows only currently visible evidence. Removed/ambiguous identities, hidden sites, stale or unavailable data clear unsupported current-location claims. Same public head is described as unchanged, not inferred healthy/quiescent. High-water progression cannot be reset by regressed or incomparable reads.

Only concurrent in-flight WATCH projections share a promise. No TTL/result cache is retained, failures release the promise, eventless sequential reads rebuild and independently authorized commands are not put behind a spectator mutation lock. Eight concurrent actual-DO requests shared one digest read and one projection build. This is a bounded concurrency result, not a production latency or zero-cost claim. Each response still transmits its bytes. See [read performance](watch-read-performance.md).

Actual candidate HTML and 3D bundles were inspected in a browser with explicitly synthetic loopback fixtures. Desktop follow/history, removed/hidden actors, stale/unavailable states, hostile labels, 320/375/414/768 responsive layouts and no-WebGL/reduced-motion TEXT fallback were exercised. No public-world state was used as a conformance target. [Browser receipts](watch-civilization-browser.md) distinguish actual observations from driver limitations. Keyboard-only activation and real assistive-technology acceptance remain unqualified; #783/#784 remain open. Physical mobile and sustained spectator load are NOT_COMPUTABLE here.

### Source qualification

- Owning runtime Python REVIEW guard at product source732d3b0: **612 passed, 46 skipped**, 82.12 s. AGENTS and agent-machine checks passed.
- Complete native qualification at test follow-up `ec1f6c751e86c2ade71eff1ffcea3fe8e3c0bee2`: **3272 passed,23 conditional skips**,115.17 s. Full native TypeScript check passed. The explicit selected vertical campaign separately runs the optional SDK/Orin/Specs path with29 passes and no skips.
- Specs complete validation: **38 tests passed**, validator, internal links, direction/freshness and67 traceability rows passed. Pinned graft rebuild and stale-graph check passed.
- Initial candidate SDK owning guard: **328 tests passed**, 47.00 s. This predates the independent retry-binding repair and is historical evidence for its exact pin only.
- Archived Orin helper and original candidate SDK: **892 tests passed on the physical Orin, zero skips**, 134.815 s, no install. Foundation48/PhaseII13 evaluator scenarios pass on both hosts. See Orin PR308 delivery for exact pins and resource limitations.

## Recovery dependencies and genuine gaps

Recovery heads fetched 15:28Z remain independent work: #1004 `fb8cd15` OPEN/REVIEW_REQUIRED, #999 `c1d4d56` approved but conflicting with main, #1000 `2c91920` stacked on999, #989 `24a8721` conflicting/review-required, #995 `2133e17` and #998 `cf2da51` on a separate qualification stack. These are historical status observations requiring fresh verification before integration. This branch does not merge stale stacks or claim persistence/SQL recovery qualification from in-memory fixtures.

NOT_COMPUTABLE: production database efficiency, cold PostgreSQL recovery, storage failure under actual hosted load, sustained spectator impact on settlement, GPU/fleet cost, live institutional effectiveness, independent cohort research readiness and PSR promotion. New public institutional/economy/history fields need exposure decisions. This source slice does not silently authorize them.

## Staged rollout and rollback, preparation only

| Stage | Entry and success criteria | Stop / rollback | Required authorization |
| --- | --- | --- | --- |
| 0 Source review | Exact candidate tests/CI, compatible contracts and independent source findings repaired | Keep candidates isolated on any failing/missing proof | Source work only |
| 1 Contract/release | RFC accepted, supported runtime/SDK feature window and exact artifact provenance | Hold release on schema or transport mismatch | Contract owner and client release owner |
| 2 Recovery qualification | Separately qualified persistence/settlement, canonical progress and health at exact deployment | Stop on ambiguous/missing outcomes or frozen head; use approved recovery runbook, never delete Player/history | Recovery owner and deployment operator |
| 3 Runtime deployment | Approved exact artifact, baseline inventory, migration impact and retained prior artifact | Revert approved Worker artifact if safe; preserve settled history and pending request identity | Explicit production deployment authorization |
| 4 Authenticated shadow | Same authenticated Player/world/genesis/protocol, no-entry reads and no gameplay change | Disable shadow consumer on scope/freshness failure | Explicit operator observation/shadow approval |
| 5 Fleet installation | Exact released SDK/Orin compatibility, service/stop validation, preserved identity/history | Stop selected service and restore prior software/config, not world effects | Separate installation authorization |
| 6 Named canary | Healthy progressing world, opt-in approved charter, bounded time/actions/resource budget | Stop on scope/settlement/privacy/resource/stop-control regression; preserve receipts and already settled consequences | Explicit named canary authorization |
| 7 Widen and evaluate | Observed useful outcomes and cost, non-starvation, independent operator review | Pause widening on unproven benefit or regression | Separate widening and research-promotion decisions |

At every stage collect exact source/deployment/client/schema identities, timestamps, approved actions, success thresholds and rollback evidence before proceeding. No stage is executed by this document. Configuration rollback never reverses already settled world consequences.

## Consolidated decisions for owners

1. Accept or revise RFC0145's negotiated hosted identity contract, not an unconditional generic extension.
2. Resolve independent source reviews and compatible dependency landing order. No review/protection bypass is requested or inferred.
3. Select the separately qualified recovery integration, rather than merging conflicting old PRs for convenience.
4. Authorize any new public institutions/economy/history projection only after field-level privacy contracts. Existing WATCH improvements need no new private data path.
5. Separately authorize release, deployment, migration, installation, named canary and any later research promotion. Paid infrastructure/generation remains outside this source grant.

OBSERVED means bounded command/browser evidence above. INFERRED means a design judgment, not a settled fact. SPECULATIVE covers future product/research benefit. Live and causal effectiveness remain NOT_COMPUTABLE. Next work is exact-head review/repair and gated owner decisions, not uncontrolled production experimentation.
