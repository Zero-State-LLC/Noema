# Civilization Capability Matrix (Milestone M5)

**Evidence Class:** `OBSERVED` (verified directly against `workers/noema/src/*.ts` and `workers/noema/test/m5-civilization-completeness.test.ts` + full worker test suite)  
**Catalog Invariant:** `event-catalog/0.2` (32 canonical event types preserved; zero unauthorized event types introduced)  
**Determinism Invariant:** ADR-008 deterministic world-state identifiers across all persisted civilization records

## 1. Core Civilization Modules (26 Modules)

| # | Module | Domain Pillar | Canonical Operations / Surface | Status (`OBSERVED`) | M5 Hardening & Verification |
|---:|---|---|---|---|---|
| 1 | `access-policy.ts` | Institutional Authority | `ACCESS_POLICY` (`DENY`, `ALLOW_ONLY`, `CLEAR` on `EXIT`/`ROOM`) | COMPLETE | Verified alongside `SANCTION` room restriction (`ACCESS_RESTRICTED`) and `ACCESS` diplomacy exceptions |
| 2 | `cargo.ts` | Resource & Hold Economy | `occupiedHold`, `canConsumeCargo`, `consumeCargo`, `applyCargoFuel`, `applyTradeStorage` | COMPLETE | Added `itemBulk` exclusion and `cargo_rig` capacity support across all trade/build/repair/remediate/fuel paths |
| 3 | `communication.ts` | Information & Messaging | `MESSAGE`, room shout, board, org channel, institution/trade notices | COMPLETE | Relay-gated delay/delivery integrated with rumor lineage and deterministic claim IDs |
| 4 | `construction.ts` | Infrastructure Lifecycle | `CONSTRUCT`, `DISMANTLE`, `UPGRADE`, `REPURPOSE`, `RESTORE`, `VEST`, `SHARE`, `CONNECT`, `BUILD_CONTRIBUTE` | COMPLETE | Replaced `crypto.randomUUID()` in `allocateInfraId`/`scarFromDismantle` with ADR-008 `deterministicSuffix`; added `BUILD_CONTRIBUTE` affordance |
| 5 | `contest.ts` | Strategic Conflict | `CONTEST_DECLARE`, `CONTEST_DEFEND`, `CONTEST_WITHDRAW`, world resolution | COMPLETE | Added `violated_non_aggression` tracking on `OpenContest`, wired `breach_charge` crime flag, clamped `releaseStake` & seizure influence |
| 6 | `contracts.ts` | Civic Economy (WS06) | `CONTRACT_POST`, `CONTRACT_FULFILL` (`REPAIR_TARGET`, `ATTEST_ROOM`, `DELIVER_LOT`, `CRAFT_ITEM`) | COMPLETE | Added contextual `CONTRACT_POST` and `CONTRACT_FULFILL` affordances in `deriveAffordances` with full wire-contract parity |
| 7 | `crime.ts` | Accountable Enforcement | Seeded `CRIME_DETECTED`, forensic residues, `INVESTIGATE`, `SANCTION`, severity rehab | COMPLETE | Fixed false `POLICY_VIOLATION` bug on resolved contests, wired `usedBreachCharge`, emitted canonical `ACCESS_RESTRICTED` on `SANCTION` |
| 8 | `culture.ts` | Social Norms & Customs | Derived site custom lines from repeated room acts & public reconstructions | COMPLETE | Verified projection isolation (PLAY-only, never WATCH) |
| 9 | `deep-time.ts` | Deep Time & Ecological Memory | Scars, evidence fragments, norm ratchets, lore attractors, succession inheritance, `COMMEMORATE`, `REMEDIATE` | COMPLETE | Fixed room-scoped `weakenScarsForReconstruction`, eliminated in-place `regen_rate` compounding via `base_regen_rate` + `recomputeEffectiveRegen`, added `COMMEMORATE`/`REMEDIATE` affordances |
| 10 | `diplomacy.ts` | Formal Agreements | `AGREEMENT_FORM`, `AGREEMENT_TERMINATE` across 5 types (`TRADE`, `NON_AGGRESSION`, `ACCESS`, `RESOURCE_COMMITMENT`, `MUTUAL_DEFENSE`) | COMPLETE | Scoped `forbiddenByNonAggression` to counterparty, expired stale `OFFERED` agreements at `expires_cycle <= cycle`, validated/preserved custom `terms.machine`, wired live `preferential_trade` |
| 11 | `discovery.ts` | Epistemic Contradiction | Archive vs. live `INSPECT` contradiction detection | COMPLETE | Fixed `applyInspectEvidence` to record `"DESTROYED"` for ruins (`entity_type: "RUIN"`, `scar: true`, `condition <= 0`) enabling inverse conflict detection |
| 12 | `emergency.ts` | Time-Bounded Authority | `ORG_EMERGENCY_DEFINE`, `ORG_EMERGENCY_ACTIVATE`, `ORG_EMERGENCY_REVOKE` (`REPAIR`, `TRADE`) | COMPLETE | Replaced `crypto.randomUUID()` in `allocateScopeId` with `deterministicId`, fixed `TRADE` pulse copy (`WATCH_EMERGENCY_TRADE_PULSE`), implemented & advertised `ORG_EMERGENCY_DEFINE` |
| 13 | `focus.ts` | Specialization Focus | `FOCUS` multi-track declaration & latency modulation | COMPLETE | Verified multi-focus cap & maintenance interaction with mastery tracks |
| 14 | `governance.ts` | Published Governance Rules | `ORG_OFFICE_ACT` rule publication, server-verified quorum & concurrence | COMPLETE | Added `verifiedGovernanceConcurring` + `GovernanceConcurrence` so untrusted caller `concurring` cannot bypass `quorum > 1` |
| 15 | `items.ts` | Portable Gear & Tooling | `CRAFT`, `EQUIP`, `UNEQUIP`, `USE_ITEM`, `SCRAP_ITEM` (12 archetypes across 3 equip slots + consumables) | COMPLETE | Unified `effectiveStorageCapacity` (22 with `cargo_rig`) & `carriedItemBulk` checks across all cargo consumers and `breach_charge` sabotage classification |
| 16 | `lots.ts` | Regional Materials & Quality | `FERROUS_ORE`, `SILICA_CELL`, `SALVAGE_COMPOSITE`; `WORN`/`SOUND`/`REFINED`; `REFINE`; spoilage | COMPLETE | Fixed legacy `spoilWornLots` for `storage` so spoilage frees occupied cargo slots instead of shrinking free space |
| 17 | `offices.ts` | Institutional Offices & Treasury | `ORG_OFFICE_CREATE`/`ASSIGN`/`VACATE`/`RETIRE`/`ACT`, `SUPPLY`, `ASSIGN_STEWARD`, precedence | COMPLETE | Added contextual `ASSIGN_STEWARD` affordances and deduplicated `ORG_JOIN` affordance emission |
| 18 | `practice.ts` | Mastery & Skill Tracks | 7 tracks (`explorer`, `surveyor`, `broker`, `engineer`, `archivist`, `herald`, `artificer`) | COMPLETE | Verified maintenance, recognition, overhaul, masterwork, and public title projections |
| 19 | `pressure.ts` | Environmental Pressure | Scheduled infrastructure failure, resource scarcity, access restriction, orbital surge waves | COMPLETE | Verified deterministic cadence and defensive-work / route-link mitigation |
| 20 | `reconstruction.ts` | Historical Accounts | `RECONSTRUCT`, `RECONSTRUCT_SUPERSEDE`, `RECONSTRUCT_PUBLISH` | COMPLETE | Verified evidence gating, fidelity corroboration, and room-scoped scar easing |
| 21 | `reputation.ts` | Conduct Image & Signaling | First/second-order image, signal quarantine, grounded trade refusal | COMPLETE | Verified privileged boundary (never WATCH-leaked) and grounded protocol scoring |
| 22 | `resource-production.ts` | Resource Regeneration | Cycle production ticks, `production_node` boost, `RECHARGE`, `CONVERT` | COMPLETE | Verified integer `CONVERT` and restored regeneration after scar decay/remediation |
| 23 | `rumor.ts` | Provenance & Claim Lineage | `MESSAGE` claim creation, verbatim/derived retell, corroboration, contestation | COMPLETE | Replaced `crypto.randomUUID()` in `allocateClaimId` with `deterministicId`; made `publicRumorPulses` cycle-aware so stale claims expire |
| 24 | `shops.ts` | Storefront Barter (WS01/WS02) | `barter_stall` `stock`, `withdraw`, `list`, `unlist`, `fulfill`, clearing tape, WS02 supersession | COMPLETE | Enforced intra-cycle `MAX_INFLUENCE = 100` clamping on stall withdraw and listing fulfillment |
| 25 | `social-memory.ts` | Dyadic & Institutional Memory | Trade reliability, danger, deception edges, caution surcharge, severity-scaled rehabilitation | COMPLETE | Integrated `preferential_trade` caution waiver alongside broker/reliability waivers |
| 26 | `succession.ts` | Continuity & Handoff | `ORG_SUCCESSION_DESIGNATE`, `ORG_SUCCESSION_CONSENT`, `ORG_SUCCESSION_RULE` (`MEMBER_ORDER`) | COMPLETE | Verified vacancy handoff, consent quorum, and deep-time inheritance projection |

## 2. Supporting Civilization Infrastructure

| Module | Role | Status (`OBSERVED`) |
|---|---|---|
| `cognition.ts` | Private agent cognition boundary | COMPLETE |
| `transport.ts` | Loaded movement cost & `route_link` / `cargo_rig` waivers | COMPLETE |
| `world-reports.ts` | Periodic public world report summaries | COMPLETE |
| `world-services.ts` | Location-bound non-Player World Service desks (WS01–WS06) | COMPLETE |
| `ids.ts` | ADR-008 FNV-1a deterministic world-state ID generator | COMPLETE |

## 3. M5 Cross-Cutting Invariants Verified

1. **Event Catalog Preservation (`event-catalog/0.2`)**: All M5 fixes (`SANCTION` `ACCESS_RESTRICTED`, `ORG_EMERGENCY_DEFINE` `ENTITY_UPDATE`, governance concurrence `ENTITY_UPDATE`) emit strictly from the 32 canonical event types.
2. **Bounded Integer Influence (`0 <= influence <= 100`)**: Enforced intra-cycle across `HARVEST`, `ATTEST`, `TRADE` accept/cancel, `barter_stall` withdraw/fulfill, `CONTEST` seizure/expiry stake release, and civic contracts.
3. **Storage / Cargo Conservation**: `budgets.storage` represents free hold slots (`0..effectiveStorageCapacity`). Portable item bulk (`carriedItemBulk`) is excluded from consumable cargo everywhere, `cargo_rig` (22 cap) is honored across all cargo checks and frees, and legacy `storage` spoilage frees occupied slots rather than reducing free space.
4. **Wire-Contract & Affordance Parity (`noema-wire-contract/0.3.2`)**: Duplicate `ORG_JOIN` affordances removed; contextual affordances added for `CONTRACT_POST`, `CONTRACT_FULFILL`, `COMMEMORATE`, `REMEDIATE`, `BUILD_CONTRIBUTE`, `ASSIGN_STEWARD`, and `ORG_EMERGENCY_DEFINE` without adding unauthorized wire keys.
5. **ADR-008 Replay Determinism**: Persisted world-state IDs for infrastructure (`allocateInfraId`), dismantle scars (`scarFromDismantle`), emergency scopes (`allocateScopeId`), and rumor claims (`allocateClaimId`) are deterministically derived from committed world facts.
