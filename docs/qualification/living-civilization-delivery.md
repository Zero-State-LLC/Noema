# Living civilization integration: delivery and operator decisions

## Current owner acceptance, 2026-11-30 17:27Z

The owner accepted the explicit opt-in authenticated observation contract and admitted-action lifecycle clarification. Specs reviewed source `41f73d986f259af8184a134db10b9434572b89cb` records Accepted RFC0145 and RFC0147. PR483 normally merged at 2026-11-30T17:55:00Z as `abb7d18795299a4e22595678a4a88bce2007f198`, after fresh independent no-major-issues receipt7287009947 and successful required build. RFC0146 for evidenced agreement performance remains Draft only. WATCH PR1009 independently landed as main `56b7d874dda23eeb4b61dd7de3b1f949e0c15037`; runtime integration `d408f75bdb30c9495b1f4630d8344e0917dd8ccb` preserves those five executable/test/preview files byte-for-byte. Neither source merge is a release or deployment. See `civilization-owner-decisions.md` for current source verification and preserved proposal evidence. This supersedes earlier requests for those identity and lifecycle decisions, not their historical qualification receipts. Protected review, deployment, release and fleet gates remain separate.

## Historical implementation and qualification packet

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
| Runtime product source | `732d3b089fe164393bb59a9bb9cbe5c469f93b79`, WATCH clock repair `9f1f2b912f6f55a8209e94865fa29e01729d2afd` | Negotiated publication, WATCH UI/follow, singleflight and independently aging evidence labels |
| Draft complete contract | Specs PR483 `25ee4ae5599539817df26639b230fefd2054222e` | Explicit `observation_schema=noema.hosted-observation/1`; generic schema remains unchanged |
| Candidate SDK | PR64 repair source `5ee1dc4cc59243e6dc50f4ce21d0c1e759bf3bd6` | Unreleased. Retry-binding finding4741806257 repaired tests-first, 331-test owning guard passed, fresh independent no-major-issues receipt7284318287 |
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

The independent Specs P1 correctly identified unconditional additive fields as incompatible with the closed generic contract. Repair introduced explicit negotiation, retained generic/default bytes, full hosted schema and full-wire fixtures. The schema is shape validation, not proof of authenticated provenance. Independent SDK P1 correctly identified lazy WebSocket AUTH_ACK rollback losing identity constraints. The repair preserves and independently compares socket identity across rejected observations, while allowing corrected observations on the same authorized socket. Three assertion failures preceded the repair, 163 targeted tests and the full 331-test SDK guard passed, and fresh independent source review reported no major issues. This is source clearance, not a released client or accepted RFC.

### Existing civilization mechanics

The reproducible runner is:

```bash
python3 scripts/qualify-civilization.py \
  --client-path ../noema-civilization-client \
  --orin-path ../noema-civilization-orin \
  --specs-path ../noema-civilization-specs
```

Observed initial campaign: seven files / 29 tests, with no skips in the selected vertical configuration. It covers actual authorization and reducer paths for organization membership/offices, treasury denial and legitimate holder use, typed material supply, escrowed repair contracts and self-fulfillment rejection, actual repair condition change/material consumption, contract fulfillment, restart/idempotency and privacy projection. Exact initial scenario boundaries and source fingerprints are in [campaign evidence](civilization-campaign.md).

The independent continuation adds17 actual Gateway/DO tests in four files, each with explicit refusal, restart and negative-control boundaries:

| Shipped slice | Source | Established bounded result | Important nonclaim |
| --- | --- | --- | --- |
| [Supply lifecycle](civilization-supply-lifecycle.md) | `40fa4b9f18a0a2dad414a7fa3ffaacbf195950d5` | Actual harvest, consumed cargo construction, three committed regeneration/harvest cycles, exhaustion and zero-regeneration control | Finite fuel and three cycles do not establish an indefinitely sustainable economy |
| [Institutional continuity](civilization-institutional-continuity.md) | `14f55a3c51565bdb08c4379bf8c4929036ae9b34` | Lawful vacancy, designated and eligibility-loss succession, authority transfer, agreement withdrawal/termination and real deadline breach | Successful resource-commitment performance and automatic expiry remain NOT_COMPUTABLE |
| [Historical reconstruction](civilization-historical-reconstruction.md) | `c6476f8a30b2173b6141f2618b2e15d3ce16913c` | Earned contextual evidence, private contradiction/reconstruction, legitimate publication, supersession and replay | No research claim, arbitrary artifact provenance or positive institutional publication claim |
| [Frontier utility](civilization-frontier-utility.md) | `97bfa32ca10dae2b832317bfa4e6423d8476e94d` | Cargo-funded completed route, structured CONNECT and measured one-versus-two energy loaded public travel for owner and guest against no-build control | Existing exit topology remains unchanged, no new-room or hidden-route discovery claim |

Root independently reran all four campaign files:17 tests passed, followed by full native TypeScript checking exit0 on 2026-11-30 at16:44Z. Runner discovery now includes every `civilization-*.test.ts` plus four existing actual-interface suites and records the test-source fingerprint. Two runner-selection regressions captured assertion RED before integration, then passed.

This establishes complementary legitimate mechanics in isolated fixtures, not autonomous live fleet success or complete institutional maturity. Successful agreement performance and expiry are demonstrated gaps collected in owner decision Specs#484, a child of#481. No new mechanic is accepted or implemented by that packet. Genuine missing mechanics require separate RFCs, not privileged resident commands or artificial demand.

### WATCH implementation and browser evidence

Existing public projection only. Independent UI-only PR1009, based on freshly fetched main `e02f49e`, extracts five executable files byte-identical to the independently cleared clock source9f1f2b9. It deliberately excludes the Draft identity contract, world-do read coalescing and other runtime changes, so accepted WATCH scope can receive its own protected review without waiting for new protocol acceptance. Independent sourcec7294a8 passed3203 native tests/22 conditional skips, Python612/46 conditional skips, typecheck and preview self-check. Actual Brave synthetic TEXT/reduced-motion follow was rechecked16:41Z. Fresh exact-head CI and source review are still required. No source merge is a deployment.

Public actor follow retains a bounded recent public history and follows only currently visible evidence. Removed/ambiguous identities, hidden sites, stale or unavailable data clear unsupported current-location claims. Same public head is described as unchanged, not inferred healthy/quiescent. High-water progression cannot be reset by regressed or incomparable reads.

Fresh independent source review on WATCH PR1009 exactee0cdd5 reported no major issues (receipt7285156886); build and Worker regression checks passed. The normal authorized `--auto --squash --match-head-commit` path was attempted16:45Z and GitHub refused because repository auto-merge is disabled, while reviewDecision remains REVIEW_REQUIRED. No setting was changed, no direct/admin merge was substituted, and the source remains OPEN. This is an operator/eligible-reviewer landing gate, not a source failure.

Only concurrent in-flight WATCH projections share a promise. No TTL/result cache is retained, failures release the promise, eventless sequential reads rebuild and independently authorized commands are not put behind a spectator mutation lock. Eight concurrent actual-DO requests shared one digest read and one projection build. This is a bounded concurrency result, not a production latency or zero-cost claim. Each response still transmits its bytes. See [read performance](watch-read-performance.md).

Actual candidate HTML and 3D bundles were inspected in a browser with explicitly synthetic loopback fixtures. Desktop follow/history, removed/hidden actors, stale/unavailable states, hostile labels, 320/375/414/768 responsive layouts and no-WebGL/reduced-motion TEXT fallback were exercised. No public-world state was used as a conformance target. [Browser receipts](watch-civilization-browser.md) distinguish actual observations from driver limitations. Keyboard-only activation and real assistive-technology acceptance remain unqualified; #783/#784 remain open. Physical mobile and sustained spectator load are NOT_COMPUTABLE here.

### Resilience continuation and lifecycle policy boundary

The 2026-11-30 continuation adds [mixed-source receipt rejection](civilization-source-stability.md) and [bounded spectator contention](civilization-spectator-contention.md). Source-stability assertions captured RED before repair and now cover before/after changes or unreadable inputs across six source domains. This is not hermetic execution or detection of a transient edit restored before the final digest. Actual Gateway/DO spectator bursts of 1, 8 and 32 requests preserve lawful writes, replay identities and privacy while sharing one concurrent digest read and projection build. These bounded platform-fixture counters do not establish production latency or sustained load capacity.

Owner decision **Noema#1010** records an unresolved lifecycle boundary, not a confirmed runtime defect. Proposed overdue-alarm hold assertions observed completion of an already-admitted action after PAUSED or INCIDENT. The complete existing WORLD-OPERATIONS contract explicitly permits already-accepted in-flight reductions to complete or fail. Whether COLLECT admission qualifies, and which generic incident policy permits completion, requires owner clarification. No blanket alarm guard or other lifecycle source change was made. Proposed hold assertions must remain identifiable as unaccepted policy evidence, never reported as repaired or qualified behavior.

### Source qualification

- Latest resilience candidate `6c5090a51bc01b5677f2c278a571d82487533598`: full default native **3296 passed,23 conditional skips**,362 files passed/3 files skipped,64.57s; native TypeScript exit0. Actual configured SDK/Orin/Specs campaign: **13 files /51 tests, zero skips**,10.56s, raw hosted schema PASS and before/after source stability PASS across all six recorded domains. Owning runtime REVIEW guard: **628 passed,46 conditional skips**,54.54s. Paired unchanged SDK guard: **331 passed**,45.48s. Root focused resilience/recovery guard: **146 passed across13 files**,zero skips. Exact source, artifact and log fingerprints are in the separate [resilience receipt](civilization-resilience-receipt.json). The original two universal-hold proposal failures are preserved and **NOT_QUALIFIED**, not included as passing conformance. Historical receipts below are unchanged.
- Historical expanded owning runtime Python REVIEW guard at source97bfa32: **614 passed,46 conditional skips**,38.16s at16:46:07Z. AGENTS and agent-machine checks passed. The two additional passes are runner-selection regressions, not extra gameplay scenarios. Exact source hashes and compatible candidate identities are preserved in [expanded receipt](civilization-expanded-receipt.json).
- Historical complete native qualification at expanded campaign source `97bfa32ca10dae2b832317bfa4e6423d8476e94d`: **3291 passed,23 conditional skips**, full default selection, with full native TypeScript checking exit0. The selected actual SDK/Orin/Specs campaign passed **11 files /46 tests**, zero skips, with raw hosted schema validation PASS. This supersedes the narrower initial seven-file29-test count for current coverage. SDK revisiond172ded, Orin75a3645 and Specs9d96a49 identify the paired source checkouts; all are candidates, not releases/deployments.
- Specs complete validation: **38 tests passed**, validator, internal links, direction/freshness and67 traceability rows passed. Pinned graft rebuild and stale-graph check passed.
- Initial candidate SDK owning guard: **328 tests passed**, 47.00 s. This is historical evidence for its exact pin only. Repaired SDK `5ee1dc4` owning guard: **331 passed**,50.19 s, with fresh independent source clearance. Final docs-only `d172ded` CI test passed on 2026-11-30 at16:15:36Z.
- Archived Orin helper and original candidate SDK: **892 tests passed on the physical Orin, zero skips**,134.815 s. Repeated with Orin `e688e9734776664707da256dbb85d89c8ad3eaa1` and repaired SDK `5ee1dc4cc59243e6dc50f4ce21d0c1e759bf3bd6`: **892 passed,zero skips**,135.162 s, process maximum RSS56200KiB. No install or live-world calls. Foundation48/PhaseII13 evaluator digests remained unchanged. Orin final docs-only `75a3645` has all11 CI checks green, fetched16:19Z.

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
2. Resolve independent source reviews and compatible dependency landing order. Independent public-only WATCH PR1009 does not depend on accepting RFC0145. No review/protection bypass is requested or inferred.
3. Decide Specs#484's evidenced resource-commitment performance/expiry gap before any new canonical implementation. Existing limited behavior may instead be retained and documented.
4. Clarify Noema#1010's lifecycle treatment of COLLECT-admitted actions and incident completion policy before requiring a universal hold or changing alarm/resume semantics. Source qualification does not accept that proposed policy.
5. Select the separately qualified recovery integration, rather than merging conflicting old PRs for convenience.
6. Authorize any new public institutions/economy/history projection only after field-level privacy contracts. Existing WATCH improvements need no new private data path.
7. Separately authorize release, deployment, migration, installation, named canary and any later research promotion. Paid infrastructure/generation remains outside this source grant.

OBSERVED means bounded command/browser evidence above. INFERRED means a design judgment, not a settled fact. SPECULATIVE covers future product/research benefit. Live and causal effectiveness remain NOT_COMPUTABLE. Next work is exact-head review/repair and gated owner decisions, not uncontrolled production experimentation.
