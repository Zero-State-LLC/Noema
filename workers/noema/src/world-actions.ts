import { powerDeadline, expirePower, openPower, permitsPower, permitsServiceWork, notePower, type PowerService } from "./power-service";
import { destinationKind } from "./wayfinding";
import { serviceOffer, noteGuestCharge, noteFieldLapse, type FieldService } from "./field-service";
import { cloneWithReplay } from "./immutable-replay";
import { holdYardMaterial, yardContact, yardGenerator, commissionYard, exactYardBuild, nextYard, noteCivicService, yardProject, yardSite, type YardNeed } from "./yard";
import { yardEnabled } from "./field-profile";
import { usablePath } from "./paths";
export { installPaths, validatePaths } from "./paths";
import { permitsCommandReceipt } from "./auth";
import { counterDetails, counterOpen, fieldClaim, fieldCommand, fieldOffer, fieldParticipant } from "./participant";
import { annexIndustry, isIndustryTrial, commissionAnnex, gantry, nextAnnex, prices, site, type Annex } from "./annex";
/**
 * Hosted world command application — Tier 1 Player Action Map.
 * Same semantics for human text, GUI, and agent structured commands.
 */

import {
  COSTS,
  DEFAULT_BUDGETS,
  MAX_INFLUENCE,
  MAX_TEXT_COMMAND_LENGTH,
  allocateOrgId,
  assignedOrgRole,
  canPay,
  clampInfluence,
  cloneBudgets,
  creditBoundedInfluence,
  debit,
  deriveAffordances,
  enrichEntity,
  hasPrototypePollutionKey,
  helpText,
  isAdvisoryRuleDecisionAffordance,
  isHarvestable,
  isOrgMember,
  isOrgOfficer,
  isRepairable,
  normalizeStructuredCommand,
  orgCreateCost,
  personalHarvestQuote,
  restoreCost,
  matchClarifyPick,
  observationFingerprint,
  parseHumanCommand,
  sanitizeTradeAmounts,
  SUPPLY_MAX,
  TREASURY_STORAGE_CAP,
  TREASURY_CONSTRUCT_CLASSES,
  RECHARGE_ENERGY_GRANT,
  activeGenerator,
  rechargeCap,
  RECHARGE_COOLDOWN_CYCLES,
  RECHARGE_GENERATOR_WEAR,
  RECHARGE_MIN_GENERATOR_CONDITION,
  titleCaseLabel,
  type Budgets,
  type CanonicalAction,
  type EntityRuntime,
  type InboxMessage,
  type OpenTrade,
  type ParseResult,
  type Organization,
  type OrgRole,
  type PlayerRuntime,
} from "./actions";
import {
  CONTRACT_CATALOG_ID,
  DEFAULT_CONTRACT_DURATION,
  MAX_OPEN_CONTRACTS_PER_ORG,
  allocateContractId,
  applyContractPayout,
  clampContractReward,
  contractPredicateHolds,
  expireDueContracts,
  openContractsForOrg,
  parseContractKind,
  type CivicContract,
} from "./contracts";
import { deterministicId } from "./ids";
import { SUCCESSOR_WORLD_ID } from "./genesis";
import { fourBeatFromResult, playTextFromObservation } from "./play-ui";
import {
  AGREEMENT_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_FORM_COST,
  AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY,
  AGREEMENT_TERMINATE_COST,
  accessException,
  agreementBrokenLine,
  agreementExpiresCycle,
  agreementTermsEqual,
  agreementWithdrawLine,
  allocateAgreementId,
  buildAgreementBrokenPayload,
  creditCommitmentDelivery,
  defaultTerms,
  defenseSupportFor,
  expiredAgreements,
  firstMissedCommitmentClause,
  forbiddenByNonAggression,
  hasPreferentialTrade,
  missedCommitments,
  normalizeAgreementTermsAndExpiry,
  parseAgreementReason,
  parseAgreementType,
  samePair,
  type AgreementReason,
  type FormalAgreement,
} from "./diplomacy";
import {
  ACCESS_POLICY_COST,
  ACCESS_POLICY_DEFAULT_DURATION,
  parseAccessMode,
  parseAccessScope,
} from "./access-policy";
import { actorKindFromPrincipal, isUsableLiveWorld } from "./ops";
import { isolatedLedgerEventId } from "./test-world";
import { commitCycleIfReady } from "./world-time";
import {
  admitTempoAction,
  advanceTempoAdmissionClock,
  fillsActionSlot,
  isPlayerTempoPinned,
  loadPlayerTempoCatalog,
  markTempoPresent,
  markTempoResolveOpen,
  markTempoSettlementFailed,
  paceLimitedError,
  shouldFreezeTempo,
  sortAcceptedActions,
  type TempoErrorDetail,
} from "./player-tempo";
import { commandReceiptBinding, HEAD_READ_RESYNC_MESSAGE } from "./settle";
import {
  ACCESS_CLASS,
  ACCESS_DURATION_CYCLES,
  LAST_WINDOW_CYCLE,
  RESOURCE_CLASS,
  STOCK_DELTA,
  WATCH_ACCESS_PULSE,
  WATCH_INFRA_PULSE,
  WATCH_ORBITAL_SURGE_PULSE,
  WATCH_RESOURCE_PULSE,
  classDue,
  collectHarvestNodes,
  collectLiveRelaysWithRoom,
  collectPublicExits,
  effectiveInfraDelta,
  emptyPressure,
  orbitalWaveBounds,
  ensurePressure,
  notePulse,
  previewAfter,
  previewStockAfter,
  selectScheduleExit,
  selectScheduleNode,
  selectScheduleRelay,
} from "./pressure";
import {
  applyLockoutRest,
  isAuthorizedHarvestNode,
  MAX_NODE_STOCK,
  NODE_STOCK_CAPACITY,
  previewStockRegen,
  productionModifier,
} from "./resource-production";
export { MAX_NODE_STOCK };
import {
  applyPracticeCredits,
  archivistAttentionDiscount,
  artificerRefineComputeDiscount,
  brokerWaivesCaution,
  creditMaintenanceOnly,
  creditsFromEvent,
  heraldComputeDiscount,
  inspectAttentionCost,
  isArtificerMaintained,
  isTrackLatent,
  isTrackRecognized,
  lookAttentionCost,
  practiceLines,
  publicTitleLines,
  repairConditionDelta,
  canOverhaul,
  ARTIFICER_TRACK,
  BROKER_TRACK,
  ENGINEER_TRACK,
  PRACTICED_REPAIR_LINE,
  OVERHAUL_CONDITION_EXTRA,
  OVERHAUL_ENERGY_EXTRA,
  OVERHAUL_LINE,
  type PracticeCredit,
  type PracticeEvent,
} from "./practice";
import {
  ARC_LANCE_INFLUENCE_DISCOUNT,
  SANCTION_BASE_COST,
  SANCTION_ROOM_RESTRICTION_CYCLES,
  SANCTION_WINDOW_CYCLES,
  buildCrimeDetectedPayload,
  evaluateContestCrime,
  evaluateInvestigation,
  pruneExpiredResidues,
  sanctionInfluenceDebit,
  type CrimeDetectionRecord,
  type CrimeResidue,
} from "./crime";

import { situationFromLive } from "./orientation";
import { mutationGroundingOk } from "./signal";
import {
  attestOntologyError,
  bumpImage,
  ensureCoevo,
  justifiedPunish,
  markQuarantine,
  noteConduct,
  noteGroundedProtocol,
  refreshSecondOrder,
  semanticAttach,
  signalQuarantineMessage,
} from "./reputation";
import {
  captureBaseRegenRates,
  deepTimeCoEvolve,
  ensureDeepTime,
  inheritAtSuccession,
  inheritedLines,
  noteHarvestTrajectory,
  orgCreateExtraInfluence,
  pathDependenceIndex,
  persistDeepTime,
  publicScarsForRoom,
  pushEvidenceFragment,
  ratchetOnAttest,
  ratchetOnOrgCreate,
  recomputeEffectiveRegen,
  reconstructionFidelity,
  weakenScarsForReconstruction,
  type EvidenceFragment,
  type LoreAttractor,
  type NormRatchet,
  type ScarRecord,
  type TrajectoryDigest,
} from "./deep-time";
import {
  activeFocusTrackIds,
  declareFocusTrack,
  focusSelfLine,
  focusSelfLines,
  publicFocusLine,
  parseFocusTrack,
  type FocusId,
} from "./focus";
import {
  creditAcceptedTrade,
  creditDangerEvidence,
  creditDeceptiveEvidence,
  creditInstitutionDanger,
  creditInstitutionMember,
  creditInstitutionTrade,
  creditsFromDangerEvent,
  creditsFromDeceptiveEvent,
  creditsFromTradeAccepted,
  institutionMemoryLines,
  liveHostileToward,
  liveInstitutionHostileToward,
  liveInstitutionReliableToward,
  liveReliableToward,
  socialMemoryLines,
  tradeCautionCost,
  watchPublicDescriptorLines,
  type SocialEvent,
} from "./social-memory";
import { applyCultureEvents, cultureLines, emptyCulture, type CultureEvent } from "./culture";
import { applyInspectEvidence, discoveryLines, ensureDiscovery } from "./discovery";
import {
  HOSTED_ACT_PROFILES,
  ACCESS_PROFILE,
  REPAIR_PROFILE,
  TRADE_PROFILE,
  allocateOfficeId,
  assetInInstitutionScope,
  emptyTreasury,
  ensureTreasury,
  occupiedOfficesFor,
  findOffice,
  officeLines,
  parseOfficeProfile,
  parseRequiresTrack,
  precedenceLines,
  publicOffices,
  applyPublishedPrecedence,
  resolveInstitutionGrant,
  resolveOfficeConflict,
  sanitizeIdList,
  vacateHolderOffices,
  type OfficeRecord,
} from "./offices";
import {
  evaluateGovernanceDecision,
  governanceLines,
  governanceTargetKey,
  parseGovernanceRule,
  verifiedGovernanceConcurring,
  type GovernanceDecisionRecord,
} from "./governance";
import {
  EMERGENCY_DURATION,
  MAX_EMERGENCY_TEMPLATES_PER_ORG,
  REPAIR_CONDITION_THRESHOLD,
  TRADE_MAX_ENERGY,
  TRADE_TREASURY_THRESHOLD,
  WATCH_EMERGENCY_PULSE,
  WATCH_EMERGENCY_TRADE_PULSE,
  allocateScopeId,
  canActivate,
  conditionHolds,
  defaultEmergencyTemplates,
  emergencyLines,
  expireDueScopes,
  findDuplicate,
  findEmergencyScope,
  publicEmergencyPulses,
  resolveEmergencyFor,
  type EmergencyScope,
  type EmergencyTemplate,
} from "./emergency";
import {
  activateEmergencySuccession,
  activateOfficeSuccession,
  parseSuccessorList,
  parseSuccessionRuleId,
  WATCH_SUCCESSION_PULSE,
  consentWinner,
  recordConsent,
} from "./succession";
import {
  allocateReconstructionId,
  epistemicFromEvidence,
  evidenceAccessible,
  parseEvidenceKind,
  parseVisibility,
  reconstructionLines,
  visibleTo,
  type ReconstructionEvidence,
  type ReconstructionRecord,
} from "./reconstruction";
import {
  allocateClaimId,
  emptyRumor,
  ensureRumor,
  latestTransmissionTo,
  normalizeClaimText,
  publicRumorPulses,
  recordTransmission,
  rememberClaim,
  resolveRetell,
  rumorLines,
  type ClaimPayload,
  type ClaimRecord,
} from "./rumor";
import {
  DELAY_CYCLES,
  DELAYED_MESSAGE,
  BOARD_EXPIRE_AFTER_CYCLES,
  CHANNEL_EXPIRE_AFTER_CYCLES,
  NOTICE_EXPIRE_AFTER_CYCLES,
  SHOUT_EXPIRE_AFTER_CYCLES,
  TRADE_NOTICE_EXPIRE_AFTER_CYCLES,
  UNREACHABLE_MESSAGE,
  UNREACHABLE_REASON,
  bestLiveRelayCondition,
  collectLiveRelays,
  longRangeBand,
  type PendingMessage,
} from "./communication";
import {
  STALL_DISCRETE_ITEMS_CAP,
  STALL_MAX_FILLS_PER_LISTING,
  STALL_MAX_OPEN_LISTINGS,
  STALL_MIN_OPERATIONAL_CONDITION,
  STALL_PER_RESOURCE_CAP,
  STALL_TOTAL_LOTS_CAP,
  WS02_EMERGENCY_SWAPS,
  allocateListingId,
  depositLotIntoStall,
  emptyStallState,
  recentLocalClearingTape,
  roomHasSupersedingStall,
  sanitizeBarterAsset,
  selectMatchingItem,
  selectPlayerItemForAsset,
  stallEscrowedItems,
  stallHasFullReserve,
  summarizeAsset,
  withdrawLotFromStall,
  type BarterAssetSpec,
  type BarterStallState,
  type ClearingTapeEntry,
  type ShopListing,
} from "./shops";
import { creditPersonalCargoLot, planPersonalCargoTrade, refreshCargoSummary, spendPersonalCargoLots } from "./trade-materials";
import { consultLine, isServiceConsultLine, resolveService, servicesAtRoom } from "./world-services";
import { publicReportLines, shouldWriteWorldReport } from "./world-reports";
import {
  constructStorageCost,
  consumeGenericCargoLots,
  consumeMaterialLots,
  creditLot,
  creditMaterialLot,
  creditOrigin,
  harvestGrade,
  lotLines,
  publicHarvestOrigin,
  reconcileMaterialLots,
  roomMaterialArchetype,
  spendLot,
  spendOrigin,
  spoilPersonalMaterialLots,
  spoilWornLots,
  stabilizeWornLots,
  totalMaterialLots,
} from "./lots";
import {
  CARGO_RIG_CAPACITY_BONUS,
  DEPLETED_CELL_SPEC,
  EQUIP_PREP_MAX_SWAPS_PER_CYCLE,
  FAILED_CONTEST_DOUBLE_WEAR_SCORE,
  ITEM_REPAIR_WORKSHOP,
  ITEM_SCRAP,
  REFINE_COST,
  REFINE_INPUT_SOUND,
  REFINE_OUTPUT,
  applyItemWear,
  autoEquipIfSlotEmpty,
  carriedItemBulk,
  computeContestEquipment,
  createCraftedItem,
  effectiveStorageCapacity,
  equippedItemsMap,
  equippedOperationalItem,
  hasRequiredCraftInfra,
  isItemOperational,
  itemBulk,
  itemEntityCreatePayload,
  itemEntityUpdatePayload,
  itemSpec,
  occupiedCargoExcludingItems,
  parseItemArchetype,
  playerCarriedItems,
  projectEquipment,
  projectInventory,
  resolveCarriedItem,
  selectSeizableUnequippedItem,
  type ContestEquipmentEffects,
  type PortableItem,
} from "./items";
import { cargoLine, moveEnergyCost } from "./transport";
import {
  applyCargoFuel,
  applyTradeStorage,
  canConsumeCargo,
  consumeCargo,
  ENERGY_GRANT,
  occupiedHold,
  reservedCargoFromTrades,
} from "./cargo";
import {
  CONSTRUCT_COSTS,
  DISMANTLE_COST,
  SALVAGE_STORAGE,
  UPGRADE_COST,
  REPURPOSE_COST,
  REPURPOSE_FROM_CLASS,
  REPURPOSE_TO_CLASS,
  shouldAbandon,
  RESTORE_CONDITION_CAP,
  MULTI_CYCLE_CLASS,
  isMultiCycleClass,
  VEST_COST,
  SHARE_COST,
  CONNECT_COST,
  isInProgress,
  allocateInfraId,
  clampSalvage,
  constructLabel,
  infraClassOf,
  isHiddenEntity,
  isHiddenRoom,
  liveClassInRoom,
  readyClassInRoom,
  scarFromDismantle,
  withAnnexAttention,
  withWorkshopStorage,
  workshopStorageDiscount,
} from "./construction";
import { hasPrivateCognition } from "./cognition";
import { playerIdFromDeviceController } from "./device-enrollment";
import {
  DECLARE_COST,
  DEFEND_COST,
  FORM_SPECS,
  contestOfficeProfile,
  MAX_OPEN_PER_AGENT,
  MAX_OPEN_PER_ROOM,
  defaultExpiresCycle,
  disruptionAfter,
  maxExpiresCycle,
  meetsMinimumStake,
  outcomeFromScore,
  publicContestProjection,
  resolutionDigest,
  sanitizeStake,
  scoreContest,
  seedPerturbation,
  seizureAmount,
  targetKindAllowed,
  type ContestForm,
  type ContestOutcome,
  type ContestTarget,
  type OpenContest,
  type StakeMap,
} from "./contest";
import type { Checkpoint, CommandEnvelope, CommandResult, Observation, PlayerPrincipal, TradeDelivery } from "./types";
import { withoutReceiptBinding } from "./types";
import { laterTraceInputs, projectRoomTraces, publicTraces, safePlateHandle } from "./play-traces";
import { publicOccupantLabel } from "./watch-live";
import {
  applyAliasCommand,
  expandAliases,
  macroStepsFromLine,
  parseAliasCommand,
} from "./command-aliases";

// === P1 Co-evolution (2026-08-21) ===
// Explicit hook after successful actions.
// Agents (player beliefs) and environment (stock regen, opportunities) adapt based on play.
// This implements the co-evolving environment layer from EWM/Eco3S research.
async function coevolveAfterAction(w: WorldRuntime, principal: PlayerPrincipal, verb: string, result: CommandResult) {
  const co = ensureCoevo(w);
  if (!w.genesis_evolutions) {
    w.genesis_evolutions = [];
  }
  const room = w.rooms[ (w.players[principal.player_id] || {} as any).room_id ];
  const roomId = room?.room_id || "unknown";

  // Track harvest pressure (activity drives env change)
  if (verb === "HARVEST") {
    co.harvest_pressure[roomId] = (co.harvest_pressure[roomId] || 0) + 1;
  }

  // Co-evolve regen rates: heavy harvesting in a room slows recovery (resource depletion feedback)
  if (verb === "HARVEST" && room) {
    captureBaseRegenRates(w, roomId);
    for (const e of room.entities || []) {
      if (e.stock_resource && typeof e.regen_rate === "number" && e.regen_rate > 0) {
        const key = e.entity_id;
        if (!co.regen_mod[key]) co.regen_mod[key] = 1.0;
        co.regen_mod[key] = Math.max(0.3, co.regen_mod[key] * 0.95);  // ratchet down
      }
    }
    recomputeEffectiveRegen(w, roomId);
  }

  // P1 Living Genesis: micro-genesis events triggered by sustained pressure
  const cycle = w.cycle || 0;
  const pressure = co.harvest_pressure[roomId] || 0;
  if (pressure > 4 && room && cycle % 3 === 0 && co.last_evo_cycle !== cycle) {
    // Adaptation: increase max_stock on harvestables once per cycle up to MAX_NODE_STOCK (#1003).
    let evolved = false;
    for (const e of room.entities || []) {
      if (e.stock_resource && typeof e.max_stock === "number" && Number.isFinite(e.max_stock) && e.max_stock > 0) {
        if (e.last_evo_cycle === cycle || e.max_stock >= MAX_NODE_STOCK) continue;
        const before = e.max_stock;
        const grown = Math.min(MAX_NODE_STOCK, Math.floor(before * 1.15));
        if (grown <= before) continue;
        captureBaseRegenRates(w, roomId);
        e.max_stock = grown;  // micro-evolution: capacity grows with demand/pressure
        e.last_evo_cycle = cycle;
        if (!co.regen_mod[e.entity_id]) co.regen_mod[e.entity_id] = 1.0;
        // Slight regen boost as "learned" recovery applied to base_regen_rate (capped cleanly)
        if (typeof e.base_regen_rate === "number" && Number.isFinite(e.base_regen_rate) && e.base_regen_rate > 0) {
          e.base_regen_rate = Math.min(MAX_NODE_STOCK, Math.round(e.base_regen_rate * 1.05 * 10000) / 10000);
          recomputeEffectiveRegen(w, roomId);
        } else if (typeof e.regen_rate === "number" && Number.isFinite(e.regen_rate)) {
          e.regen_rate = Math.min(MAX_NODE_STOCK, e.regen_rate * 1.05);
        }
        const lineage_id = `lineage.${e.entity_id}`;
        const parent_kind =
          [...w.genesis_evolutions].reverse().find((ev) => ev.lineage_id === lineage_id)?.kind || "genesis";
        w.genesis_evolutions.push({
          cycle,
          kind: "MICRO_GENESIS_CAPACITY",
          details: `max_stock ${before} -> ${e.max_stock} on ${e.label} (pressure adaptation)`,
          room_id: roomId,
          lineage_id,
          parent_kind,
        });
        evolved = true;
        break; // one per trigger
      }
    }
    if (evolved) {
      // Also record as co-evo signal
      co.last_evo_cycle = cycle;
    }
  }

  // Slow natural recovery of pressure over cycles (co-evolution can rebound)
  if ((w.cycle || 0) % 5 === 0) {
    captureBaseRegenRates(w);
    for (const rid of Object.keys(co.harvest_pressure)) {
      co.harvest_pressure[rid] = Math.max(0, (co.harvest_pressure[rid] || 0) * 0.8);
    }
    // Gradual regen mod recovery (effective regen_rate recomputed cleanly in deepTimeCoEvolve below)
    for (const k of Object.keys(co.regen_mod)) {
      co.regen_mod[k] = Math.min(1.0, (co.regen_mod[k] || 1.0) + 0.02);
    }
  }

  if ((w.cycle || 0) % 5 === 0) {
    deepTimeCoEvolve(w);
  }

  if (process.env.NOEMA_DEBUG_COEVO) {
    console.log("[COEVO]", verb, "room=", roomId, "pressure=", co.harvest_pressure[roomId], "cycle=", w.cycle);
  }
}

/** P2: Checkpoint API - lightweight snapshot for causal experiments / SAR.
 *  Captures sufficient state to resume with interventions (modified params, injected events).
 */
export function createCheckpoint(w: WorldRuntime, note?: string): Checkpoint {
  const room_stocks: Record<string, Record<string, number>> = {};
  for (const [roomId, room] of Object.entries(w.rooms || {})) {
    room_stocks[roomId] = {};
    for (const e of room.entities || []) {
      if (e.stock_resource && typeof e.stock_amount === "number") {
        room_stocks[roomId][e.entity_id] = e.stock_amount;
      }
    }
  }
  const player_budgets: Record<string, Record<string, number>> = {};
  for (const [pid, p] of Object.entries(w.players || {})) {
    if (p.budgets) player_budgets[pid] = { ...p.budgets };
  }
  return {
    checkpoint_id: `cp.${w.world_id || "world"}.${w.cycle || 0}.${Date.now()}`,
    cycle: w.cycle || 0,
    sequence: w.sequence || 0,
    world_name: w.world_name || "unknown",
    world_seed: w.world_seed,
    snapshot: {
      room_stocks,
      player_budgets,
      co_evolution: w.co_evolution ? JSON.parse(JSON.stringify(w.co_evolution)) : undefined,
      genesis_evolutions: w.genesis_evolutions ? [...(w.genesis_evolutions)] : undefined,
      scars: w.scars ? JSON.parse(JSON.stringify(w.scars)) : undefined,
      trajectory_digest: w.trajectory_digest ? JSON.parse(JSON.stringify(w.trajectory_digest)) : undefined,
    },
    created_at: Date.now(),
    note,
  };
}

/** Apply checkpoint snapshot back into world (for resume-with-modification experiments).
 *  Supports param overrides via intervention patch object.
 */
export function resumeFromCheckpoint(w: WorldRuntime, cp: Checkpoint, intervention?: { regen_multiplier?: number; influence_threshold_patch?: number }) {
  if (!cp.snapshot) return;
  // Restore stocks
  for (const [roomId, stocks] of Object.entries(cp.snapshot.room_stocks || {})) {
    const room = w.rooms?.[roomId];
    if (!room) continue;
    for (const e of room.entities || []) {
      if (e.entity_id in stocks) {
        e.stock_amount = stocks[e.entity_id];
      }
    }
  }
  // Restore budgets
  for (const [pid, budgets] of Object.entries(cp.snapshot.player_budgets || {})) {
    if (w.players?.[pid]) {
      w.players[pid].budgets = { attention: 0, compute: 0, energy: 0, influence: 0, storage: 0, ...budgets };
    }
  }
  // Restore co-evo state
  if (cp.snapshot.co_evolution) w.co_evolution = JSON.parse(JSON.stringify(cp.snapshot.co_evolution));
  if (cp.snapshot.genesis_evolutions) w.genesis_evolutions = [...cp.snapshot.genesis_evolutions];
  // Restore Deep Time trajectory state alongside co_evolution. ensureDeepTime
  // only rehydrates empty caches, so without this reset, post-checkpoint scars
  // and digests survived the resume and then overwrote the restored blob via
  // persistDeepTime — counterfactual runs silently kept the wrong history.
  w.scars = cp.snapshot.scars ? JSON.parse(JSON.stringify(cp.snapshot.scars)) : undefined;
  w.trajectory_digest = cp.snapshot.trajectory_digest
    ? JSON.parse(JSON.stringify(cp.snapshot.trajectory_digest))
    : undefined;
  // Derived caches not snapshotted directly follow the restored blob.
  w.evidence_fragments = undefined;
  w.norm_ratchets = undefined;
  w.lore_attractors = undefined;

  // Apply intervention patch for counterfactuals
  if (intervention) {
    if (typeof intervention.regen_multiplier === "number") {
      for (const room of Object.values(w.rooms || {})) {
        for (const e of room.entities || []) {
          if (typeof e.regen_rate === "number") {
            e.regen_rate = e.regen_rate * intervention.regen_multiplier;
          }
        }
      }
    }
    // Example: could patch global thresholds here
  }
  w.cycle = cp.cycle;
  w.sequence = cp.sequence;
  console.log(`[CHECKPOINT] Resumed from ${cp.checkpoint_id} at cycle ${cp.cycle}${intervention ? " with intervention" : ""}`);
}


export type UnsettledEvent = {
  event_id: string;
  payload: Record<string, unknown>;
  event_type?: string;
  sequence?: number;
  cycle?: number;
  player_id?: string;
  controller_id?: string;
  session_id?: string;
};

export type RoomState = {
  room_id: string;
  name: string;
  description: string;
  exits: Array<{ direction: string; to_room_id: string; hidden?: boolean }>;
  entities: EntityRuntime[];
  /** GC2-S0: hidden rooms are not construct targets. */
  hidden?: boolean;
  tags?: string[];
  /** GC5-S5 public board notices. Last 5. Never on hidden rooms. */
  board?: Array<{ text: string; cycle: number }>;
  /** GC5-S4 last public shout. Never on hidden rooms. */
  shout?: { text: string; cycle: number };
  /** GC5-S6 last institution notice. Never on hidden rooms. */
  institution_notice?: { text: string; cycle: number; org_id: string; org_name: string };
  /** GC5-S8 last public trade notice. Never on hidden rooms. */
  trade_notice?: { text: string; cycle: number };
};

export type WorldRuntime = {
  relay_version?: "relay/1";
  industry_version?: "industry/1";
  foundry_version?: "foundry/1";
  grid_version?: "grid/1";
  paths_version?: "paths/1";
  rambler_version?: "rambler/1";
  commons_version?: "commons/1";
  yard_version?: "yard/1";
  yard_contact_version?: "yard-contact/1";
  yard_upkeep_version?: "yard-upkeep/1";
  repair_credit_version?: "repair-credit/1";
  trade_delivery_version?: "trade-delivery/1";
  trade_deliveries?: Record<string, TradeDelivery[]>;
  handover_version?: "handover/1";
  field_service?: FieldService;
  power_version?: "reserve/1";
  power_service?: PowerService;
  power_restores?: number[];
  yard_need?: YardNeed;
  yard?: Omit<Annex, "industry_cycle">;
  counter_version?: "counter/1";
  service_version?: "coop/1";
  participation_version?: "field/1";
  frontier_version?: "annex/1";
  annex?: Annex;
  world_id: string;
  world_name?: string;
  world_seed?: string;
  cycle: number;
  sequence: number;
  /** Hosted world kind for player-tempo mode containment. Unset worlds infer it. */
  world_kind?: import("./player-tempo").WorldKind;
  /** Unset keeps RFC-0019 WAIT quorum. Pin is `player-tempo/1.0`. */
  player_tempo_policy_version?: string;
  player_tempo_mode?: import("./player-tempo").TempoMode;
  player_tempo?: import("./player-tempo").PlayerTempoState;
  /** WR-S0 last public report. Projection only. Never on WATCH. */
  last_report?: { cycle: number; lines: string[] };
  entry_room_id: string;
  rooms: Record<string, RoomState>;
  players: Record<string, PlayerRuntime>;
  trades: Record<string, OpenTrade>;
  messages: InboxMessage[];
  pending_messages?: PendingMessage[];
  organizations: Record<string, Organization>;
  reconstructions?: Record<string, ReconstructionRecord>;
  agreements?: Record<string, FormalAgreement>;
  /** RFC-0138: WS06 bounded, escrowed civic contracts. */
  contracts?: Record<string, CivicContract>;
  /** RFC-0139: portable items (OBJECT entities in player/stall/room containers). */
  items?: Record<string, PortableItem>;
  /** RFC-0140: full-reserve barter_stall storefronts & local WS01 clearing tape. */
  stalls?: Record<string, BarterStallState>;
  clearing_tape?: ClearingTapeEntry[];
  /** RFC-0143: forensic crime residues and seeded crime detections. */
  crime_residues?: CrimeResidue[];
  crime_detections?: CrimeDetectionRecord[];
  contests?: Record<string, OpenContest>;
  access_restrictions?: Array<{
    restriction_id: string;
    scope: "EXIT" | "ROOM";
    mode: "DENY" | "ALLOW_ONLY";
    applies_to: string;
    room_id?: string;
    exit_id?: string;
    expires_cycle: number;
  }>;
  seen_idempotency: Record<string, CommandResult>;
  unsettled: UnsettledEvent[];
  /** GC9-S0 derived site custom cache. Not WorldState. */
  culture?: import("./culture").CultureState;
  /** GC10-S0 schedule activation count. Not a PLAY label. */
  pressure?: import("./pressure").PressureState;
  /** GC5-S2 claim/transmission cache. Projection of MESSAGE, not truth. */
  rumor?: import("./rumor").RumorState;
  /** Public institution consequence pulses. No balances. */
  institution_pulses?: string[];
  /** Public room_id for a stored institution pulse text. Hidden rooms are never stored. */
  institution_pulse_sites?: Record<string, string>;
  /** GC3-S2 public social events for WATCH/PLAY bands. Derived cache. */
  public_social_events?: import("./social-memory").SocialEvent[];
  /** P1 Co-evolution state: tracks activity pressure for env/agent adaptation. */
  co_evolution?: {
    harvest_pressure: Record<string, number>;  // room_id -> cumulative harvests
    regen_mod: Record<string, number>;         // entity_id -> multiplier on regen (default 1.0)
    protocol_strength?: Record<string, number>;
    protocol_tokens?: Record<string, string[]>;
    last_evo_cycle?: number;
    last_quarantine_cycle?: number;
    /** Compressed Deep Time blob. Survives settlement with harvest_pressure. */
    deep_time?: import("./deep-time").DeepTimeBlob;
    genesis_seeds?: { initial_beliefs?: Record<string, number>; signaling_styles?: Record<string, string> };
  };
  /** P1 Living Genesis: micro-evolution events applied at runtime (would feed future genesis reseed). */
  genesis_evolutions?: Array<{
    cycle: number;
    kind: string;
    details: string;
    room_id?: string;
    lineage_id?: string;
    parent_kind?: string;
  }>;
  /** Deep Time compressed scars. Derived from harvest/attest trajectories. Not a second ledger. */
  scars?: ScarRecord[];
  evidence_fragments?: EvidenceFragment[];
  /** Canonical observation evidence metadata; retained in semantic state. */
  observation_digests?: Record<string, unknown>;
  trajectory_digest?: Record<string, TrajectoryDigest>;
  norm_ratchets?: Record<string, NormRatchet>;
  lore_attractors?: LoreAttractor[];
};

function handleFromPrincipal(principal: PlayerPrincipal): string {
  const agent = String(principal.agent_id || "").replace(/^agent\./, "");
  if (agent && agent.length >= 2 && !/^player\./i.test(agent) && !/^[0-9a-f]{12}$/i.test(agent)) {
    return agent.slice(0, 32);
  }
  const raw = principal.player_id.replace(/^player\./, "").slice(0, 32);
  return raw || "player";
}

/** First playable room: requested id, then entry, then any intact room. */
export function resolvePlayRoom(w: WorldRuntime, roomId?: string | null): RoomState | null {
  const rooms = w?.rooms;
  if (!rooms || typeof rooms !== "object") return null;
  const wanted = String(roomId || w.entry_room_id || "").trim();
  const hit = wanted ? rooms[wanted] : undefined;
  if (hit && typeof hit === "object" && hit.room_id) return hit;
  for (const room of Object.values(rooms)) {
    if (room && typeof room === "object" && room.room_id) return room;
  }
  return null;
}

function emptyPlayObservation(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  consequence?: string,
): Observation {
  return {
    cycle: Number.isFinite(w.cycle) ? w.cycle : 0,
    sequence: Number.isFinite(w.sequence) ? w.sequence : 0,
    world_name: w.world_name,
    player_id: principal.player_id,
    in_world: false,
    available_actions: [],
    consequence: consequence || "The world has no playable location yet.",
  };
}

function failPlay(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  code: string,
  message: string,
  choices?: string[],
): CommandResult {
  const result = fail(request_id, code, message, choices);
  try {
    result.observation = {
      ...buildObservation(w, principal, message),
      in_world: false,
      consequence: message,
    };
  } catch {
    result.observation = emptyPlayObservation(w, principal, message);
  }
  return result;
}

function failedMove(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  code: string,
  message: string,
  direction?: string,
): CommandResult {
  const result = fail(request_id, code, message);
  // The requested direction may be arbitrary client text, not a public room label.
  const publicDirection = /^(north|south|east|west|up|down|northeast|northwest|southeast|southwest)$/.test(direction || "")
    ? direction
    : undefined;
  const shown = code === "INVALID_REQUEST" && message === "direction required"
    ? "Choose a direction to move."
    : code === "MOVE_REJECTED" && message.startsWith("There is no exit ") && !publicDirection
      ? "That route is unavailable."
      : message;
  try {
    const current = buildObservation(w, principal, shown);
    const observation: Observation = {
      ...emptyPlayObservation(w, principal, shown),
      in_world: current.in_world,
      location: current.location,
      budgets: current.budgets,
      available_actions: current.available_actions,
      affordances: current.affordances,
    };
    observation.play_text = playTextFromObservation(observation, fourBeatFromResult({
      command: publicDirection ? `move ${publicDirection}` : "move",
      ok: false,
      errorCode: code,
      errorMessage: `${shown} Nothing moves.`,
      affordances: current.affordances,
    }));
    result.observation = observation;
  } catch {
    // A broken room projection must not turn a rejected action into a success.
  }
  return result;
}

function isMessageIntent(line: string): boolean {
  const text = line.trim();
  return /^(?:(?:message|msg|tell|report|pass|repeat)(?:\s|$)|say\s+to(?:\s|$))/i.test(text)
    || /^share\s+\S+\s+\S+\s*$/i.test(text);
}

function failedAction(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  code: string,
  original: string,
  shown: string,
  attempted: string,
): CommandResult {
  const result = fail(request_id, code, original);
  try {
    const current = buildObservation(w, principal, shown);
    const observation: Observation = {
      ...emptyPlayObservation(w, principal, shown),
      in_world: current.in_world,
      location: current.location,
      budgets: current.budgets,
      // A refusal changes no holdings. Reuse the existing self-only projection.
      inventory: current.inventory,
      equipment: current.equipment,
      material_lots: current.material_lots,
      lot_lines: current.lot_lines,
      available_actions: current.available_actions,
      affordances: current.affordances,
    };
    observation.play_text = playTextFromObservation(observation, fourBeatFromResult({
      command: attempted,
      ok: false,
      errorCode: code,
      errorMessage: `${shown} Nothing changes.`,
      affordances: current.affordances,
    }));
    result.observation = observation;
  } catch {
    // A broken room projection must not turn a rejected action into success.
  }
  return result;
}

function ensurePlayer(w: WorldRuntime, principal: PlayerPrincipal, room_id: string): PlayerRuntime {
  if (!w.players || typeof w.players !== "object") w.players = {};
  const actorKind = actorKindFromPrincipal(principal);
  let p = w.players[principal.player_id];
  if (!p) {
    p = {
      room_id,
      entered: false,
      budgets: cloneBudgets(null),
      handle: handleFromPrincipal(principal),
      actor_kind: actorKind,
      lifecycle_status: "ACTIVE",
      controlling_session_id: principal.session_id,
    };
    w.players[principal.player_id] = p;
  } else if (!p.budgets) {
    p.budgets = cloneBudgets(null);
  } else {
    p.budgets = cloneBudgets(p.budgets);
  }
  if (!p.handle) p.handle = handleFromPrincipal(principal);
  // Do not manufacture physical presence for an already-entered Player.
  if (!p.room_id && !p.entered) p.room_id = room_id;
  p.actor_kind = actorKind;
  p.last_seen_ms = Date.now();
  if (principal.controller_type) p.controller_type = principal.controller_type;
  if (principal.operator_id) p.operator_id = principal.operator_id;
  return p;
}

function roomEntities(room: RoomState | null | undefined): EntityRuntime[] {
  if (!room || typeof room !== "object") return [];
  const raw = Array.isArray(room.entities) ? room.entities : [];
  room.entities = raw
    .filter((e): e is NonNullable<typeof e> => Boolean(e && typeof e === "object"))
    .map((e) => enrichEntity(e));
  return room.entities.filter((e) => !isHiddenEntity(e));
}

// Entity normalization rewrites the room and discards tag-only visibility.
// In the contact study, a remote lookup must preserve that boundary.
function attestationEntities(w: WorldRuntime, r: RoomState) {
  if (w.yard_contact_version !== "yard-contact/1") return roomEntities(r);
  return roomEntities({ ...r, entities: r.entities.filter(e => !isHiddenEntity(e)) });
}

function publicExits(
  w: WorldRuntime,
  room: RoomState | undefined,
): Array<{ direction: string; to_room_id: string }> {
  return (room?.exits || []).filter((exit) => {
    if (w.paths_version === "paths/1" && w.frontier_version === "annex/1" &&
        w.world_id === "test.hosted-canonical.ewm-cutover") return usablePath(w, room!, exit);
    if (exit.hidden === true) return false;
    return !isHiddenRoom(w.rooms[exit.to_room_id]);
  });
}

function findEntity(room: RoomState, idOrLabel: string): EntityRuntime | null {
  const ents = roomEntities(room);
  const t = idOrLabel.toLowerCase();
  return (
    ents.find((e) => e.entity_id.toLowerCase() === t || e.label.toLowerCase() === t) ||
    null
  );
}

function deriveRoomCondition(room: RoomState): string {
  const ents = roomEntities(room);
  const bits: string[] = [];
  if (ents.some((e) => e.condition != null && e.condition < 50)) {
    bits.push("Infrastructure shows damage.");
  }
  if (ents.some(isHarvestable)) bits.push("A resource node can be worked.");
  if (!bits.length) {
    bits.push(ents.length ? "Objects here can be examined." : "Open ground — routes lead outward.");
  }
  return bits.slice(0, 2).join(" ");
}

function inspectDetail(entity: EntityRuntime): string {
  const label = titleCaseLabel(entity.label);
  if (entity.condition != null && entity.condition < 100) {
    return `${label} condition ${entity.condition}%.`;
  }
  if (isHarvestable(entity)) {
    return `${label} holds ${entity.stock_amount} ${entity.stock_resource} available to harvest.`;
  }
  return `${label} is here.`;
}

// Personal REPAIR and RESTORE have already checked reservations and capacity.
function consumeMaintenanceCargo(w: WorldRuntime, id: string, pl: PlayerRuntime, units: number, cap: number) {
  if (units > 0) {
    const occupied = occupiedCargoExcludingItems(pl.budgets.storage, w.items, id);
    if (isIndustryTrial(w)) {
      spendPersonalCargoLots(pl, occupied, units);
    } else {
      const lots = reconcileMaterialLots(pl.material_lots, occupied, pl.lot_grades?.storage || "SOUND");
      pl.material_lots = consumeGenericCargoLots(lots, units).lots;
    }
  }
  consumeCargo(pl.budgets, units, cap);
  if (!isIndustryTrial(w) || !units) {
    const remaining = occupiedCargoExcludingItems(pl.budgets.storage, w.items, id);
    pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
    pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
  }
}

function fieldToolCare(w: WorldRuntime) {
  return w.participation_version === "field/1" && foundryTrial(w);
}

// In this trial typed lots already exist. Never turn untracked occupancy
// (or a worn tool's own bulk) into a repair payment via legacy reconciliation.
function fieldRepairCargo(w: WorldRuntime, id: string) {
  const actor = w.players[id];
  if (!actor?.entered || (actor.disabled_until_cycle ?? 0) > w.cycle || !actor.room_id ||
      w.rooms[actor.room_id]?.room_id !== actor.room_id ||
      ![actor.budgets.storage, actor.budgets.compute, actor.budgets.energy].every(n => Number.isSafeInteger(n) && n >= 0))
    return false;
  const units = occupiedCargoExcludingItems(actor.budgets.storage, w.items, id);
  return totalMaterialLots(actor.material_lots) === units &&
    units - reservedCargoFor(w, id) >= ITEM_REPAIR_WORKSHOP.lot_cost;
}

function gridTrial(w: WorldRuntime) {
  return foundryTrial(w) && w.grid_version === "grid/1";
}

function foundryTrial(w: WorldRuntime) {
  return isIndustryTrial(w) && w.foundry_version === "foundry/1";
}

/** Fresh isolated genesis extension, never an action, migration or stock refill. */
export function installFoundry(w: WorldRuntime): boolean {
  if (!foundryTrial(w) || w.cycle !== 0 || w.sequence !== 0 || Object.keys(w.players).length ||
      w.entry_room_id !== "room.civic-exchange") return false;
  const entry = w.rooms[w.entry_room_id];
  const transit = w.rooms["room.transit-ring"];
  const foundry = w.rooms["room.foundry-corridor"];
  const connects = (room: RoomState, direction: string, destination: RoomState) => {
    const matches = room.exits.filter(e => e.direction.toLowerCase() === direction);
    return matches.length === 1 && !matches[0].hidden && matches[0].direction === direction &&
      matches[0].to_room_id === destination.room_id;
  };
  if (!entry || !transit || !foundry || entry.room_id !== w.entry_room_id ||
      transit.room_id !== "room.transit-ring" || foundry.room_id !== "room.foundry-corridor" ||
      [entry, transit, foundry].some(isHiddenRoom) || !connects(entry, "east", transit) ||
      !connects(transit, "west", entry) || !connects(transit, "north", foundry) ||
      !connects(foundry, "south", transit) || foundry.entities.some(e => e.stock_resource) ||
      Object.values(w.rooms).some(r => r.entities.some(e => e.entity_id === "entity.foundry-ore"))) return false;
  foundry.entities.push({
    entity_id: "entity.foundry-ore", entity_type: "NODE", label: "ferrous seam", condition: 100,
    stock_resource: "materials", stock_amount: 6, max_stock: 6, regen_rate: 1,
  });
  return true;
}

function cooperativeService(w: WorldRuntime): boolean {
  return w.world_id === "test.hosted-canonical.ewm-cutover" && w.service_version === "coop/1";
}

const DELIVERY_LIMIT = 8;

function recordPersonalDelivery(w: WorldRuntime, t: OpenTrade, sequence: number) {
  if (w.trade_delivery_version !== "trade-delivery/1" || w.unsettled.length ||
      t.status !== "SETTLED" || t.acting_for || t.office_id || t.proposer_id === t.counterparty_id ||
      sequence !== w.sequence) return;
  const history = w.trade_deliveries ??= {};
  for (const id of [t.proposer_id, t.counterparty_id]) {
    const prior = history[id] ?? [];
    history[id] = [...prior.slice(1 - DELIVERY_LIMIT), {
      trade_id: t.trade_id, proposer_id: t.proposer_id, counterparty_id: t.counterparty_id,
      offered: { ...t.offered }, requested: { ...t.requested }, sequence, cycle: w.cycle,
    }];
  }
}

function personalDeliveries(w: WorldRuntime, principal: PlayerPrincipal): TradeDelivery[] {
  const id = principal.player_id;
  const owner = w.players[id];
  if (!owner?.entered || owner.lifecycle_status !== "ACTIVE" ||
      owner.controller_type !== principal.controller_type ||
      !principal.scopes?.includes("noema.world.observe") ||
      (principal.world_id !== undefined && principal.world_id !== w.world_id)) return [];
  const records = w.trade_deliveries?.[id] ?? [];
  return records.slice(-DELIVERY_LIMIT).filter(r =>
    (r.proposer_id === id || r.counterparty_id === id) &&
    r.sequence <= w.sequence && r.cycle <= w.cycle
  ).map(({trade_id, proposer_id, counterparty_id, offered, requested, sequence, cycle}) => ({
    trade_id, proposer_id, counterparty_id, offered: { ...offered }, requested: { ...requested }, sequence, cycle,
  }));
}

export function buildObservation(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  consequence?: string,
): Observation {
  const existing = w.players?.[principal.player_id];
  const room = resolvePlayRoom(w, existing?.entered ? existing.room_id : w.entry_room_id);
  if (!room) return emptyPlayObservation(w, principal, consequence);
  // Observations, including admission failures, must not create occupancy.
  const pl = existing || {
    room_id: room.room_id,
    entered: false,
    budgets: cloneBudgets(null),
  };
  const entities = roomEntities(room);
  const wayfinding = cooperativeService(w) && foundryTrial(w) && w.paths_version === "paths/1" &&
    w.entry_room_id === "room.civic-exchange";
  const exits = publicExits(w, room).map((e) => ({
    direction: e.direction,
    to_room_id: e.to_room_id,
    to_room_name: w.rooms[e.to_room_id]?.name,
    two_way: hasPublicReverse(w.rooms[e.to_room_id], room.room_id),
  }));
  const otherPlayers = Object.entries(w.players)
    .filter(([, p]) => p.entered)
    .map(([id, p]) => ({
      player_id: id,
      handle: p.handle,
      room_id: p.room_id,
      practice: p.practice,
    }));
  const openTrades = Object.values(w.trades || {}).filter(
    (t) =>
      t.status === "OPEN" &&
      (t.proposer_id === principal.player_id || t.counterparty_id === principal.player_id),
  );
  const orgs = Object.values(w.organizations || {}).filter((o) => o.status === "ACTIVE");
  const roomRefs = Object.values(w.rooms);
  // Office labels have a stricter publication boundary than WATCH labels.
  // Compare canonical spellings on BOTH sides without changing room state or
  // the original, permitted handle that is ultimately displayed.
  const officeComparison = (value: string) => value.normalize("NFKC").trim().toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*([._-])\s*/g, "$1")
    .replace(/[._-]+/g, (separators) => separators.includes(".") ? "." : "-");
  const comparisonRooms = roomRefs.map(({ name, room_id }) => ({
    name: officeComparison(name || ""), room_id: officeComparison(room_id || ""),
  }));
  const playerNames = Object.fromEntries(Object.entries(w.players).map(([id, p]) => {
    const raw = p.entered ? p.handle : undefined;
    // The raw spelling must pass the existing public policy; the canonical
    // spelling must pass that policy and every canonical room name/id/slug.
    const comparison = raw && officeComparison(raw);
    const safe = raw && comparison
      && safePlateHandle(raw) === raw.trim()
      && safePlateHandle(comparison) === comparison.trim()
      && publicOccupantLabel({ handle: raw, player_id: id }, roomRefs)
      && publicOccupantLabel({ handle: comparison, player_id: id }, comparisonRooms)
      ? raw.trim()
      : null;
    return [id, safe || undefined];
  }));
  const officesForObserver = (org: Organization) => {
    const offices = publicOffices(org.offices, playerNames);
    if (isOrgMember(org, principal.player_id)) return offices;
    // Entered Players can see published holder handles, never raw holder IDs or
    // unverified successor identities. Do not turn an ID-derived fallback into a name.
    return offices.map(({ office_id, display_name, status, authority_profile, holder_player_id }) => {
      const safe = holder_player_id ? playerNames[holder_player_id] : undefined;
      return { office_id, display_name, status, authority_profile, ...(status === "OCCUPIED" && safe ? { holder_handle: safe } : {}) };
    });
  };
  const cautionToward: Record<string, boolean> = {};
  for (const p of otherPlayers) {
    const hostile = liveHostileToward(
      pl.danger_memory,
      pl.deceptive_memory,
      pl.trade_memory,
      p.player_id,
      w.cycle,
    );
    const preferred = liveReliableToward(pl.trade_memory, p.player_id, w.cycle);
    const prefTrade = hasPreferentialTrade(w.agreements, principal.player_id, p.player_id);
    cautionToward[p.player_id] = hostile && !preferred && !prefTrade;
  }
  // Display fallback does not establish retained physical co-location.
  const observerRoomId = existing?.entered && existing.room_id && w.rooms[existing.room_id]?.room_id === existing.room_id
      ? existing.room_id : undefined;
  const rawAffordances = deriveAffordances({
    entities,
    exits,
    budgets: pl.budgets,
    otherPlayers,
    openTrades,
    organizations: orgs,
    cooperativeService: cooperativeService(w),
    industryTrial: isIndustryTrial(w),
    foundryTrial: foundryTrial(w),
    gridTrial: gridTrial(w),
    fieldRepairCargo: fieldToolCare(w) ? fieldRepairCargo(w, principal.player_id) : undefined,
    orgCreateExtraInfluence: orgCreateExtraInfluence(w),
    selfId: principal.player_id,
    cautionToward,
    practice: pl.practice,
    cycle: w.cycle,
    last_recharge_cycle: pl.last_recharge_cycle,
    focus: pl.focus,
    hiddenRoom: isHiddenRoom(room),
    roomId: room.room_id,
    // The displayed room may be a fallback; only retained, valid occupancy grants presence.
    observerRoomId,
    openContests: Object.values(w.contests || {}).filter((c) => c.status === "OPEN"),
    agreements: Object.values(w.agreements || {}).filter((a) => a.status === "OFFERED" || a.status === "ACTIVE"),
    accessRestrictions: w.access_restrictions || [],
    discovery: pl.discovery,
    reconstructions: Object.values(w.reconstructions || {}).filter((r) => r.status === "RECORDED"),
    attestSubjects: Object.values(w.rooms || {})
      .filter((r) => !isHiddenRoom(r))
      .flatMap((r) => attestationEntities(w, r))
      .filter((e) => (e.entity_type || "").toUpperCase() === "INFRASTRUCTURE"),
    proposerImage: Object.fromEntries(
      Object.entries(w.players).map(([id, p]) => [id, p.image_score || 0]),
    ),
    harvestPressure: w.co_evolution?.harvest_pressure?.[room.room_id] || 0,
    hearsayBlockedThisCycle: (w.co_evolution?.last_quarantine_cycle || -1) === w.cycle,
    items: w.items,
    materialLots: pl.material_lots,
    legacyMaterialGrade: pl.lot_grades?.storage,
    stalls: w.stalls || {},
    crimeResidues: w.crime_residues,
    crimeDetections: w.crime_detections,
    openContracts: Object.values(w.contracts || {}).filter((c) => c.status === "OPEN"),
    scars: w.scars,
    loreAttractors: w.lore_attractors,
    evidenceFragments: w.evidence_fragments,
  });
  const step = nextAnnex(w, principal);
  const yardStep = nextYard(w, principal);
  const buildStep = yardStep ?? step;
  if (buildStep === "SURVEY_SITE" || buildStep === "EXTEND") {
    const step = buildStep;
    const target = yardStep ? yardSite : site;
    const { energy, compute, storage } = prices[step];
    const available = canPay(pl.budgets, { energy, compute }) && (!storage ||
      canConsumeCargo(pl.budgets.storage ?? 0, storage, reservedCargoFor(w, principal.player_id),
        effectiveStorageCapacity(w.items, principal.player_id), carriedItemBulk(w.items, principal.player_id)));
    rawAffordances.push({
      verb: "BUILD", action: "BUILD", operation: step, target_id: target, target_label: yardStep ? "Solar Yard" : "Workshop Annex",
      label: yardStep ? (step === "EXTEND" ? "Build solar gantry" : "Survey solar site")
        : step === "EXTEND" ? "Build annex gantry" : "Survey workshop site",
      cmd: `BUILD.${step} ${target}`, direction: yardStep ? "south" : "up", kind: "utility", available,
      requires: storage ? { ...prices[step] } : { energy, compute },
    });
  }
  const field = fieldClaim(w, principal);
  const participant = field && fieldParticipant(w, principal);
  const affordances = rawAffordances
    .filter(a => w.power_service === undefined || permitsServiceWork(w,principal.player_id,a.operation,a.target_id,
      !!(a.acting_for || a.office_id),a.convert_mode))
    .filter(a => a.operation !== "RECHARGE" || permitsPower(w,principal.player_id,!!a.item_id))
    .filter(a => !field || (participant && fieldOffer(w, a, gantry, playerNames[a.target_id || ""])))
    .filter(a => a.target_id !== gantry || step === "BUILD_CONTRIBUTE" && a.operation === step)
    .map(a => a.target_id === gantry ? { ...a, direction: "up", player_id: w.annex?.surveyor_id } : a)
    .filter(a => !w.yard || a.target_id !== yardProject || yardStep === "BUILD_CONTRIBUTE" && a.operation === yardStep)
    .map(a => w.yard && a.target_id === yardProject ? { ...a, direction: "south", player_id: w.yard?.surveyor_id } : a)
    .filter((a) => !isAdvisoryRuleDecisionAffordance(a))
    .map((a) => {
      // Keep visible routes discoverable, but use the executor's access decision
      // for this Player. Never project policy records, parties or exceptions.
      if (a.verb === "MOVE" && a.available &&
          isAccessDenied(w, principal.player_id, room.room_id, a.target_id)) {
        return { ...a, available: false, reason: "That route is restricted." };
      }
      return a;
    });
  const request = participant && w.power_version === undefined && w.power_service === undefined && serviceOffer(w);
  if (request) affordances.push(request);
  const contact = yardContact(w, principal);
  if (contact && !isAccessDenied(w, principal.player_id, room.room_id, "south") &&
      !isAccessDenied(w, contact, room.room_id, "south")) {
    const offers = affordances.filter(a => a.verb === "MESSAGE" && a.target_id === contact);
    const offer = offers[0];
    if (offers.length === 1 && offer.available === true && offer.action === "MESSAGE" &&
        offer.acting_for === undefined && offer.office_id === undefined && offer.subject_id === undefined) {
      offer.subject_id = yardGenerator;
    }
  }
  const available_actions = [
    ...new Set(
      affordances.filter((a) => a.available).map((a) => a.operation || a.verb),
    ),
  ];
  const inbox = (w.messages || [])
    .filter((m) => m.recipient_id === principal.player_id)
    .slice(-20)
    .map((m) => ({
      message_id: m.message_id,
      sender_id: m.sender_id,
      text: m.text,
      delivered_cycle: m.delivered_cycle,
    }));
  const roomCondition = deriveRoomCondition(room);

  return {
    cycle: w.cycle,
    sequence: w.sequence,
    world_name: w.world_name,
    location: {
      room_id: room.room_id,
      name: room.name,
      description: room.description,
      condition: roomCondition,
      exits: wayfinding ? exits.map(e => ({ ...e, destination_kind: destinationKind(w, room.room_id, e) })) : exits,
      entities: entities.map((e) => ({
        entity_id: e.entity_id,
        label: e.label,
        entity_type: e.entity_type,
        condition: e.condition,
        stock_resource: e.stock_resource,
        stock_amount: e.stock_amount,
        repairable: isRepairable(e, isIndustryTrial(w)),
        harvestable: isHarvestable(e),
        scar: e.scar === true ? true : undefined,
      })),
      traces: publicTraces(
        projectRoomTraces({
          hidden: room.hidden,
          entities,
          board: room.board,
          shout: room.shout,
          institution_notice: room.institution_notice,
          trade_notice: room.trade_notice,
          ...laterTraceInputs({
            room_id: room.room_id,
            entities,
            rumor: w.rumor,
            orgs: Object.values(w.organizations || {}).map((o) => ({
              org_id: o.org_id,
              name: o.name,
              offices: o.offices,
            })),
          }),
        }),
      ),
      co_evolution: w.co_evolution
        ? {
            harvest_pressure: w.co_evolution.harvest_pressure?.[room.room_id] || 0,
            regen_mod: Object.keys(w.co_evolution.regen_mod || {}).length,
            protocol_strength: w.co_evolution.protocol_strength?.[room.room_id] || 0,
          }
        : undefined,
      genesis_evolutions: (w.genesis_evolutions || []).slice(-3).map((ev) => ({
        cycle: ev.cycle,
        kind: ev.kind,
        details: ev.details,
        lineage_id: ev.lineage_id,
        parent_kind: ev.parent_kind,
      })),
    },
    situation: situationFromLive({
      name: room.name,
      condition: roomCondition,
      entities,
      report_lines: w.last_report?.lines,
    }),
    pressure: roomCondition,
    player_id: principal.player_id,
    budgets: { ...pl.budgets },
    messages: inbox,
    ...(w.trade_delivery_version === "trade-delivery/1" ? { trade_deliveries: personalDeliveries(w, principal) } : {}),
    trades: openTrades.map((t) => ({
      trade_id: t.trade_id,
      proposer_id: t.proposer_id,
      counterparty_id: t.counterparty_id,
      offered: t.offered,
      requested: t.requested,
      status: t.status,
      role: t.proposer_id === principal.player_id ? ("proposer" as const) : ("counterparty" as const),
    })),
    organizations: orgs
      .map((o) => ({
        org_id: o.org_id,
        name: o.name,
        charter: o.charter,
        status: o.status,
        ...(isOrgMember(o, principal.player_id) ? { creator_id: o.creator_id } : {}),
        members: isOrgMember(o, principal.player_id)
          ? (o.members || []).map((m) => ({ agent_id: m.agent_id, role: m.role }))
          : [],
        my_role: (o.members || []).find((m) => m.agent_id === principal.player_id)?.role || null,
        created_cycle: o.created_cycle,
        offices: officesForObserver(o),
        public_notice: o.public_notice,
        treasury: occupiedOfficesFor(o, principal.player_id, TRADE_PROFILE).length
          ? { ...ensureTreasury(o) }
          : undefined,
      }))
      // Prefer memberships first, then newest — avoids stale org[0] selection in clients
      .sort((a, b) => {
        const am = a.my_role ? 0 : 1;
        const bm = b.my_role ? 0 : 1;
        if (am !== bm) return am - bm;
        return (b.created_cycle || 0) - (a.created_cycle || 0);
      }),
    ...semanticAttach(w, principal.player_id, room.room_id),
    scars: publicScarsForRoom(w.scars, room.room_id).map((s) => ({
      scar_id: s.scar_id,
      domain: s.domain,
      strength: s.strength,
      reconstruction_confidence: s.reconstruction_confidence,
      visibility: s.visibility,
    })),
    historical_context: {
      fragments: (w.evidence_fragments || []).length,
      reconstruction_confidence:
        publicScarsForRoom(w.scars, room.room_id)[0]?.reconstruction_confidence ||
        ((w.evidence_fragments || []).length ? 0.3 : 0),
    },
    path_dependence_index: pathDependenceIndex(w.scars, w.norm_ratchets),
    lore_attractors: (w.lore_attractors || [])
      .filter((a) => !a.room_id || a.room_id === room.room_id)
      .map((a) => ({ attractor_id: a.attractor_id, label: a.label, weight: a.weight, basin: a.basin })),
    in_world: pl.entered,
    players_here: otherPlayers
      .filter(
        (p) =>
          p.player_id !== principal.player_id &&
          w.players[p.player_id]?.entered &&
          observerRoomId !== undefined && w.players[p.player_id]?.room_id === observerRoomId,
      )
      .map((p) => {
        const other = w.players[p.player_id];
        const titles = isHiddenRoom(room)
          ? []
          : publicTitleLines(other?.handle || p.handle, other?.practice, w.cycle, p.player_id);
        const focus = isHiddenRoom(room)
          ? undefined
          : publicFocusLine(other?.handle || p.handle, other?.focus, other?.practice, w.cycle, p.player_id);
        const row: {
          player_id: string;
          handle?: string;
          public_practice_lines?: string[];
          public_focus_lines?: string[];
        } = { player_id: p.player_id, handle: p.handle };
        if (titles.length) row.public_practice_lines = titles;
        if (focus) row.public_focus_lines = [focus];
        return row;
      }),
    services: servicesAtRoom({
      room_id: room.room_id,
      name: room.name,
      description: room.description,
      entities: entities.map((e) => ({
        label: e.label,
        entity_type: e.entity_type,
        infra_type: infraClassOf(e) || undefined,
        condition: e.condition,
        harvestable: isHarvestable(e),
        stock_amount: e.stock_amount,
        repairable: isRepairable(e, isIndustryTrial(w)),
      })),
      has_stocked_barter_stall: roomHasSupersedingStall(w.stalls, entities),
      local_clearing_tape: recentLocalClearingTape(w.clearing_tape, room.room_id, w.cycle),
      active_org_count: orgs.length,
      open_contract_count: Object.values(w.contracts || {}).filter(
        (c) => c.status === "OPEN" && c.room_id === room.room_id,
      ).length,
    }).map((s) => ({
      service_id: s.service_id,
      display_name: s.display_name,
      role: s.role,
      status: s.status,
      operations: s.operations,
      cannot: s.cannot,
      suggested_cmds: s.suggested_cmds,
      line: s.line,
      ...(s.local_clearing_tape?.length ? { local_clearing_tape: s.local_clearing_tape } : {}),
    })),
    available_actions,
    affordances: affordances.map((a) => ({
      action: a.action,
      verb: a.verb,
      operation: a.operation,
      label: a.label,
      cmd: a.cmd,
      target_id: a.target_id,
      target_label: a.target_label,
      extent: a.extent,
      track: a.track,
      clear: a.clear,
      class: a.class,
      subject_id: a.subject_id,
      archive_claim: a.archive_claim,
      org_id: a.org_id,
      player_id: a.player_id,
      dest: a.dest,
      contest_form: a.contest_form,
      target: a.target,
      contest_id: a.contest_id,
      stake: a.stake,
      agreement_type: a.agreement_type,
      party_ids: a.party_ids,
      agreement_id: a.agreement_id,
      agreement_reason: a.agreement_reason,
      scope: a.scope,
      mode: a.mode,
      applies_to: a.applies_to,
      direction: a.direction,
      acting_for: a.acting_for,
      office_id: a.office_id,
      resource: a.resource,
      subject_ref: a.subject_ref,
      claim: a.claim,
      visibility: a.visibility,
      reconstruction_id: a.reconstruction_id,
      evidence: a.evidence,
      template_id: a.template_id,
      target_ref: a.target_ref,
      emergency_scope_id: a.emergency_scope_id,
      successors: a.successors,
      rule_id: a.rule_id,
      recipe_id: a.recipe_id,
      ...(a.craft_lots && { craft_lots: { ...a.craft_lots } }),
      item_id: a.item_id,
      slot: a.slot,
      material: a.material,
      grade: a.grade,
      phase: a.phase,
      ...(participant && a.verb === "TRADE" && counterDetails(w, a)),
      stall_id: a.stall_id,
      listing_id: a.listing_id,
      listing_kind: a.listing_kind,
      swap_id: a.swap_id,
      convert_mode: a.convert_mode,
      residue_id: a.residue_id,
      detection_id: a.detection_id,
      agent_id: a.agent_id,
      display_name: a.display_name,
      profile: a.profile,
      role: a.role,
      steward_id: a.steward_id,
      steward_office_id: a.steward_office_id,
      target_material: a.target_material,
      target_item_archetype: a.target_item_archetype,
      requires: a.requires as Record<string, number> | undefined,
      available: a.available,
      reason: a.reason,
      hint: a.hint,
      kind: a.kind,
    })),
    consequence,
    practice_lines: practiceLines(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)),
    // DEEP-TIME §3.4: succession inheritance was written to player state and
    // never read. The successor can now observe what came with the office.
    inherited_lines: inheritedLines(pl.inherited),
    focus_lines: focusSelfLines(pl.focus),
    lot_lines: lotLines(pl.lot_grades, pl.lot_origins, pl.spoil_lines).concat(
      cargoLine(
        pl.budgets.storage ?? 0,
        effectiveStorageCapacity(w.items, principal.player_id),
        readyClassInRoom(roomEntities(room), "route_link") ||
          Boolean(equippedOperationalItem(w.items, principal.player_id, "cargo_rig")),
      ) || [],
    ),
    inventory: projectInventory(w.items, principal.player_id),
    equipment: projectEquipment(w.items, principal.player_id),
    material_lots: (pl.material_lots || []).map((l) => ({ ...l })),
    shop_listings: entities
      .filter((e) => infraClassOf(e) === "barter_stall" && !e.in_progress && !e.scar && (e.condition ?? 0) >= STALL_MIN_OPERATIONAL_CONDITION)
      .flatMap((e) => (w.stalls?.[e.entity_id]?.listings || []).filter((l) => l.status === "OPEN" && l.fills_remaining > 0))
      .map((l) => ({
        listing_id: l.listing_id,
        stall_id: l.stall_id,
        owner_id: l.owner_id,
        listing_kind: l.listing_kind,
        offer_asset: l.offer_asset,
        ask_asset: l.ask_asset,
        fills_remaining: l.fills_remaining,
        max_fills: l.max_fills,
      })),
    open_contracts: Object.values(w.contracts || {})
      .filter((c) => c.status === "OPEN" && c.room_id === room.room_id)
      .map((c) => ({
        contract_id: c.contract_id,
        org_id: c.org_id,
        room_id: c.room_id,
        kind: c.kind,
        ...(c.target_entity_id ? { target_entity_id: c.target_entity_id } : {}),
        ...(c.target_condition != null ? { target_condition: c.target_condition } : {}),
        ...(c.target_count != null ? { target_count: c.target_count } : {}),
        ...(c.target_material ? { target_material: c.target_material } : {}),
        ...(c.target_item_archetype ? { target_item_archetype: c.target_item_archetype } : {}),
        reward_resource: c.reward_resource,
        reward_amount: c.reward_amount,
        expires_cycle: c.expires_cycle,
      })),
    unlocked_affordances: (() => {
      const unlocks: Array<{ operation: string; unlocked_by: string }> = [];
      const eq = equippedItemsMap(w.items, principal.player_id);
      if (eq.TOOL_SLOT && isItemOperational(eq.TOOL_SLOT)) {
        if (eq.TOOL_SLOT.archetype === "arc_welder") unlocks.push({ operation: "REPAIR", unlocked_by: "item:arc_welder" });
        if (eq.TOOL_SLOT.archetype === "plasma_cutter") unlocks.push({ operation: "HARVEST", unlocked_by: "item:plasma_cutter" });
        if (eq.TOOL_SLOT.archetype === "chrono_lens") unlocks.push({ operation: "INVESTIGATE", unlocked_by: "item:chrono_lens" });
      }
      if (eq.WEAPON_SLOT && isItemOperational(eq.WEAPON_SLOT) && eq.WEAPON_SLOT.archetype === "arc_lance") {
        unlocks.push({ operation: "SANCTION", unlocked_by: "item:arc_lance" });
      }
      if (eq.RIG_SLOT && isItemOperational(eq.RIG_SLOT) && eq.RIG_SLOT.archetype === "cargo_rig") {
        unlocks.push({ operation: "STORAGE_CAPACITY", unlocked_by: "item:cargo_rig" });
      }
      const focusTracks = activeFocusTrackIds(pl.focus);
      if (isTrackRecognized(pl.practice, ENGINEER_TRACK) && !isTrackLatent(pl.practice, ENGINEER_TRACK, w.cycle, focusTracks)) {
        unlocks.push({ operation: "REPAIR:overhaul", unlocked_by: "mastery:engineer" });
      }
      if (isArtificerMaintained(pl.practice, w.cycle, focusTracks)) {
        unlocks.push({ operation: "CRAFT:masterwork", unlocked_by: "mastery:artificer" });
      }
      for (const o of orgs) {
        if (occupiedOfficesFor(o, principal.player_id, TRADE_PROFILE).length) {
          unlocks.push({ operation: "SUPPLY", unlocked_by: "office:OPERATE_RESOURCE_ACCOUNT" });
        }
        if (occupiedOfficesFor(o, principal.player_id, ACCESS_PROFILE).length) {
          unlocks.push({ operation: "ACCESS_POLICY", unlocked_by: "office:GRANT_ACCESS" });
        }
        if (occupiedOfficesFor(o, principal.player_id, REPAIR_PROFILE).length) {
          unlocks.push({ operation: "ASSIGN_STEWARD", unlocked_by: "office:OPERATE_NAMED_ASSET" });
        }
      }
      if (!isHiddenRoom(room)) {
        if (readyClassInRoom(entities, "workshop")) unlocks.push({ operation: "CRAFT", unlocked_by: "infra:workshop" });
        if (readyClassInRoom(entities, "generator")) {
          unlocks.push({ operation: "RECHARGE", unlocked_by: "infra:generator" });
          unlocks.push({ operation: "CONVERT", unlocked_by: "infra:generator" });
        }
        if (readyClassInRoom(entities, "archive_annex")) {
          unlocks.push({ operation: "CONVERT", unlocked_by: "infra:archive_annex" });
        }
        if (entities.some((e) => infraClassOf(e) === "barter_stall" && !e.in_progress && !e.scar && (e.condition ?? 0) >= STALL_MIN_OPERATIONAL_CONDITION)) {
          unlocks.push({ operation: "TRADE:fulfill", unlocked_by: "infra:barter_stall" });
        }
      }
      const seen = new Set<string>();
      return unlocks.filter((u) => {
        const k = `${u.operation}|${u.unlocked_by}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    })(),
    social_memory_lines: socialMemoryLines(
      pl.trade_memory,
      Object.fromEntries(
        Object.entries(w.players).map(([id, p]) => [id, p.handle]),
      ),
      pl.danger_memory,
      {
        asOfCycle: w.cycle,
        deceptive: pl.deceptive_memory,
        institutionLines: orgs.flatMap((o) =>
          institutionMemoryLines(
            o.institution_memory,
            o.name,
            isOrgOfficer(o, principal.player_id) ? "officer" : isOrgMember(o, principal.player_id) ? "member" : "other",
            principal.player_id,
            Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, p.handle])),
            w.cycle,
          ),
        ),
        publicLines: watchPublicDescriptorLines(
          w.public_social_events || [],
          Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, p.handle])),
        ),
      },
    ),
    culture_lines: cultureLines(
      w.culture,
      entities.map((e) => e.entity_id),
      principal.player_id,
      w.cycle,
      Object.values(w.reconstructions || {}).map((r) => ({
        subject_ref: r.subject_ref,
        visibility: r.visibility,
        claim: r.claim,
        epistemic: r.epistemic,
        author_id: r.author_player_id,
      })),
    ),
    discovery_lines: discoveryLines(pl.discovery),
    office_lines: orgs.flatMap((o) => {
      const pub = officesForObserver(o);
      const base = officeLines(pub).map((line) => `${o.name}: ${line}`);
      // INSTITUTIONAL-AUTHORITY "Evidence": the published order that decides
      // AUTHORITY_CONFLICT shows on the same PLAY surface as the offices.
      base.push(...precedenceLines(pub, o.office_precedence).map((line) => `${o.name}: ${line}`));
      // GC4-S8: members see that a rule exists, who decides, and how much it
      // covers — never rule text, votes, or quorum counts. Nothing to WATCH.
      const isMember = (o.members || []).some((m) => m.agent_id === principal.player_id);
      base.push(...governanceLines(o.governance_rule, pub, isMember).map((line) => `${o.name}: ${line}`));
      if (occupiedOfficesFor(o, principal.player_id, TRADE_PROFILE).length) {
        base.push(`You may trade from ${o.name} treasury.`);
      }
      if (occupiedOfficesFor(o, principal.player_id, REPAIR_PROFILE).length) {
        base.push(`You may repair local infrastructure for ${o.name}.`);
      }
      base.push(...emergencyLines(o.emergency_scopes, principal.player_id, w.cycle));
      return base;
    }),
    rumor_lines: rumorLines(
      w.rumor,
      principal.player_id,
      w.cycle,
      Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, p.handle])),
    ),
    board_lines: isHiddenRoom(room)
      ? []
      : (room.board || []).map((n) => `A notice on the board: ${n.text}`),
    shout_lines: isHiddenRoom(room) || !room.shout ? [] : [`A shout: ${room.shout.text}`],
    notice_lines:
      isHiddenRoom(room) || !room.institution_notice
        ? []
        : [`A notice from ${room.institution_notice.org_name}: ${room.institution_notice.text}`],
    channel_lines: isHiddenRoom(room)
      ? []
      : Object.values(w.organizations)
          .filter((o) => o.status === "ACTIVE" && o.channel && isOrgMember(o, principal.player_id))
          .map((o) => `A channel note in ${o.name}: ${o.channel!.text}`),
    trade_notice_lines:
      isHiddenRoom(room) || !room.trade_notice ? [] : [`A trade notice: ${room.trade_notice.text}`],
    report_lines: w.last_report?.lines || [],
    unclaimed_lines: isHiddenRoom(room)
      ? []
      : roomEntities(room)
          .filter((e) => e.unclaimed)
          .map((e) => `The ${e.label.replace(/-/g, " ")} is unclaimed.`),
    reconstruction_lines: reconstructionLines(
      Object.values(w.reconstructions || {}).filter((rec) => {
        const org = rec.org_id ? w.organizations[rec.org_id] : undefined;
        const role = (org?.members || []).find((m) => m.agent_id === principal.player_id)?.role || null;
        const held = Object.values(org?.offices || {}).some(
          (o) => o.holder_player_id === principal.player_id && o.status === "OCCUPIED",
        );
        return visibleTo(rec, principal.player_id, role || (held ? "member" : null));
      }),
      Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, p.handle])),
    ),
    contests: Object.values(w.contests || {})
      .filter((c) => c.status === "OPEN")
      .map((c) => publicContestProjection(c)),
  };
}

function fail(
  request_id: string,
  code: string,
  message: string,
  choices?: string[],
): CommandResult {
  return { ok: false, request_id, error: { code, message, choices } };
}

function reservedCargoFor(w: WorldRuntime, playerId: string): number {
  return reservedCargoFromTrades(Object.values(w.trades || {}), playerId);
}

function tradeStorageFail(
  request_id: string,
  result: { ok: false; code: "GIVER_NOT_CARRYING" | "RECEIVER_FULL" },
): CommandResult {
  return fail(
    request_id,
    "BUDGET_EXCEEDED",
    result.code === "GIVER_NOT_CARRYING"
      ? "You are not carrying that."
      : "They do not have enough free storage.",
  );
}

/** Player packs use cargo occupancy; institution treasuries are vault integers. */
function moveTradeStorage(
  giver: { storage?: number },
  receiver: { storage?: number },
  n: number,
  giverIsPack: boolean,
  receiverIsPack: boolean,
  giverCap?: number,
  giverItemBulk = 0,
): { ok: true } | { ok: false; code: "GIVER_NOT_CARRYING" | "RECEIVER_FULL" } {
  const amt = Math.max(0, Math.floor(n));
  if (amt <= 0) return { ok: true };
  if (giverIsPack && receiverIsPack) return applyTradeStorage(giver, receiver, amt, giverCap, giverItemBulk);
  if (giverIsPack) {
    if (!canConsumeCargo(giver.storage ?? 0, amt, 0, giverCap, giverItemBulk)) {
      return { ok: false, code: "GIVER_NOT_CARRYING" };
    }
    consumeCargo(giver, amt, giverCap);
    receiver.storage = Math.max(0, Math.floor(receiver.storage ?? 0)) + amt;
    return { ok: true };
  }
  const gs = Math.max(0, Math.floor(giver.storage ?? 0));
  if (gs < amt) return { ok: false, code: "GIVER_NOT_CARRYING" };
  if (receiverIsPack) {
    const rs = Math.max(0, Math.floor(receiver.storage ?? 0));
    if (rs < amt) return { ok: false, code: "RECEIVER_FULL" };
    giver.storage = gs - amt;
    receiver.storage = rs - amt;
    return { ok: true };
  }
  giver.storage = gs - amt;
  receiver.storage = Math.max(0, Math.floor(receiver.storage ?? 0)) + amt;
  return { ok: true };
}

function creditTradeStorage(
  receiver: { storage?: number },
  n: number,
  receiverIsPack: boolean,
): { ok: true } | { ok: false; code: "RECEIVER_FULL" } {
  const amt = Math.max(0, Math.floor(n));
  if (amt <= 0) return { ok: true };
  if (receiverIsPack) {
    const rs = Math.max(0, Math.floor(receiver.storage ?? 0));
    if (rs < amt) return { ok: false, code: "RECEIVER_FULL" };
    receiver.storage = rs - amt;
    return { ok: true };
  }
  receiver.storage = Math.max(0, Math.floor(receiver.storage ?? 0)) + amt;
  return { ok: true };
}

function holdsNamedAssetOffice(w: WorldRuntime, playerId: string, orgId: string): boolean {
  const org = w.organizations[orgId];
  if (!org || org.status !== "ACTIVE") return false;
  return occupiedOfficesFor(org, playerId, REPAIR_PROFILE).length > 0;
}

function publicExitDest(room: RoomState, raw: string): string | null {
  const t = String(raw || "").trim();
  if (!t) return null;
  const exits = room.exits || [];
  const byDir = exits.find((e) => !e.hidden && e.direction.toLowerCase() === t.toLowerCase());
  if (byDir) return byDir.to_room_id;
  const byId = exits.find((e) => !e.hidden && e.to_room_id === t);
  return byId ? byId.to_room_id : null;
}

function hasPublicReverse(room: RoomState | undefined, fromRoomId: string): boolean {
  if (!room || isHiddenRoom(room)) return false;
  return (room.exits || []).some((e) => !e.hidden && e.to_room_id === fromRoomId);
}

function isConstructSteward(
  w: WorldRuntime,
  entity: {
    owner_id?: string;
    steward_id?: string;
    steward_office_id?: string;
    co_owner_id?: string;
    co_owner_2_id?: string;
    co_owner_3_id?: string;
    co_owner_4_id?: string;
    co_owner_5_id?: string;
  },
  playerId: string,
): boolean {
  if (
    entity.owner_id === playerId ||
    entity.steward_id === playerId ||
    entity.co_owner_id === playerId ||
    entity.co_owner_2_id === playerId ||
    entity.co_owner_3_id === playerId ||
    entity.co_owner_4_id === playerId ||
    entity.co_owner_5_id === playerId
  ) {
    return true;
  }
  if (entity.steward_office_id) {
    for (const org of Object.values(w.organizations || {})) {
      if (org.status !== "ACTIVE") continue;
      const off = org.offices?.[entity.steward_office_id];
      if (off && off.status === "OCCUPIED" && off.holder_player_id === playerId) {
        return true;
      }
    }
  }
  const orgId = entity.owner_id;
  if (orgId && w.organizations[orgId]) return holdsNamedAssetOffice(w, playerId, orgId);
  return false;
}

function recordPractice(
  w: WorldRuntime,
  actingPlayerId: string,
  events: NonNullable<CommandResult["events"]> | undefined,
  extraTrades?: Record<string, { proposer_id: string; counterparty_id: string }>,
): void {
  if (!events?.length) return;
  const trades: Record<string, { proposer_id: string; counterparty_id: string }> = {};
  for (const [id, trade] of Object.entries(w.trades || {})) {
    trades[id] = { proposer_id: trade.proposer_id, counterparty_id: trade.counterparty_id };
  }
  if (extraTrades) {
    for (const [id, trade] of Object.entries(extraTrades)) {
      trades[id] = trade;
    }
  }
  const byPlayer = new Map<string, PracticeCredit[]>();
  for (const ev of events) {
    for (const credit of creditsFromEvent(ev as PracticeEvent, {
      actingPlayerId, trades, repairCreditVersion: w.repair_credit_version,
    })) {
      const list = byPlayer.get(credit.player_id) || [];
      list.push({
        track_id: credit.track_id,
        unit: credit.unit,
        recognition_unit: credit.recognition_unit,
        party_id: credit.party_id,
      });
      byPlayer.set(credit.player_id, list);
    }
  }
  for (const [playerId, credits] of byPlayer) {
    const player = w.players[playerId];
    if (!player) continue;
    player.practice = applyPracticeCredits(player.practice, credits, w.cycle);
  }
}

function recordCulture(
  w: WorldRuntime,
  actingPlayerId: string,
  events: NonNullable<CommandResult["events"]> | undefined,
): void {
  if (!events?.length) return;
  w.culture = applyCultureEvents(w.culture, events as CultureEvent[], actingPlayerId, w.cycle);
}

/** Exported as a test seam for RFC-0129 conformance item 3. Behavior unchanged. */
export function recordTradeMemory(
  w: WorldRuntime,
  events: NonNullable<CommandResult["events"]> | undefined,
): void {
  if (!events?.length) return;
  const trades: Record<string, { proposer_id: string; counterparty_id: string; acting_for?: string }> = {};
  for (const [id, trade] of Object.entries(w.trades || {})) {
    trades[id] = {
      proposer_id: trade.proposer_id,
      counterparty_id: trade.counterparty_id,
      acting_for: trade.acting_for,
    };
  }
  w.public_social_events = w.public_social_events || [];
  const socialEvents: SocialEvent[] = events.map((ev) => {
    if (ev.event_type === "ENTITY_UPDATE" && ev.payload?.operation === "ATTEST") {
      return {
        event_id: ev.event_id,
        event_type: "ATTEST",
        payload: {
          ...ev.payload,
          attester_id: ev.payload.attester_id,
          visibility: ev.payload.visibility || "PUBLIC",
          subject_entity_id: ev.payload.subject_entity_id || (ev.payload.set as { archive_subject_entity_id?: string } | undefined)?.archive_subject_entity_id,
          archive_claim: ev.payload.archive_claim || (ev.payload.set as { archive_claim?: string } | undefined)?.archive_claim,
        },
      };
    }
    return ev as SocialEvent;
  });
  for (const ev of socialEvents) {
    const et = ev.event_type;
    if (
      et === "CONTEST_RESOLVED" ||
      (et === "AGREEMENT_BROKEN" && ev.payload?.visibility === "PUBLIC") ||
      (et === "CRIME_DETECTED" && ev.payload?.visibility === "PUBLIC") ||
      (et === "ATTEST" && (!ev.payload?.visibility || ev.payload.visibility === "PUBLIC"))
    ) {
      w.public_social_events.push(ev);
    }
    for (const credit of creditsFromTradeAccepted(ev, trades)) {
      const player = w.players[credit.player_id];
      if (!player) continue;
      player.trade_memory = creditAcceptedTrade(
        player.trade_memory,
        credit.other_id,
        credit.trade_id,
        w.cycle,
      );
    }
    if (et === "TRADE_ACCEPTED") {
      const tradeId = ev.payload?.trade_id;
      const trade = typeof tradeId === "string" ? trades[tradeId] : undefined;
      if (trade?.acting_for && w.organizations[trade.acting_for]) {
        const org = w.organizations[trade.acting_for];
        org.institution_memory = creditInstitutionTrade(
          org.institution_memory,
          trade.counterparty_id,
          typeof tradeId === "string" ? tradeId : ev.event_id,
          w.cycle,
        );
      }
    }
    if (et === "ORG_MEMBER_ADD" || et === "ORG_MEMBER_REMOVE") {
      const orgId = ev.payload?.org_id;
      const agentId = ev.payload?.agent_id;
      if (typeof orgId === "string" && typeof agentId === "string" && w.organizations[orgId]) {
        w.organizations[orgId].institution_memory = creditInstitutionMember(
          w.organizations[orgId].institution_memory,
          agentId,
          et === "ORG_MEMBER_ADD" ? "member" : "removed",
        );
      }
    }
    const evSeverity =
      et === "CRIME_DETECTED" &&
      (ev.payload?.severity === "MINOR" || ev.payload?.severity === "MODERATE" || ev.payload?.severity === "MAJOR")
        ? (ev.payload.severity as "MINOR" | "MODERATE" | "MAJOR")
        : undefined;
    for (const credit of creditsFromDangerEvent(ev)) {
      const player = w.players[credit.player_id];
      if (player) {
        player.danger_memory = creditDangerEvidence(
          player.danger_memory,
          credit.other_id,
          credit.evidence_id,
          w.cycle,
          evSeverity,
        );
      }
      if (credit.player_id.startsWith("org.") && w.organizations[credit.player_id]) {
        w.organizations[credit.player_id].institution_memory = creditInstitutionDanger(
          w.organizations[credit.player_id].institution_memory,
          credit.other_id,
          credit.evidence_id,
          w.cycle,
        );
      }
    }
    for (const credit of creditsFromDeceptiveEvent(ev, [...(w.public_social_events || []), ...socialEvents])) {
      const targets =
        credit.player_id === "*"
          ? Object.values(w.players)
          : w.players[credit.player_id]
            ? [w.players[credit.player_id]]
            : [];
      for (const player of targets) {
        player.deceptive_memory = creditDeceptiveEvidence(
          player.deceptive_memory,
          credit.other_id,
          credit.evidence_id,
          w.cycle,
        );
      }
    }
  }
}

function success(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  events: CommandResult["events"],
  consequence: string,
  settled: boolean,
  attempted?: string,
  presentedChange?: string,
): CommandResult {
  recordPractice(w, principal.player_id, events);
  recordTradeMemory(w, events);
  recordCulture(w, principal.player_id, events);
  let observation: Observation;
  try {
    observation = buildObservation(w, principal, consequence);
  } catch {
    observation = {
      ...emptyPlayObservation(w, principal, consequence),
      in_world: Boolean(w.players?.[principal.player_id]?.entered),
    };
  }
  observation.play_text = playTextFromObservation(
    observation,
    attempted ? fourBeatFromResult({
      command: attempted,
      ok: true,
      consequence: presentedChange || consequence,
      affordances: observation.affordances,
    }) : undefined,
  );
  return {
    ok: true,
    request_id,
    observation,
    events,
    provenance: {
      player_id: principal.player_id,
      controller_id: principal.controller_id,
      session_id: principal.session_id,
      agent_id: principal.agent_id,
    },
    settled,
  };
}

const PROTOCOL_VERBS = new Set([
  "LOOK",
  "MOVE",
  "INSPECT",
  "WAIT",
  "MESSAGE",
  "TRADE",
  "COMMIT",
  "HARVEST",
  "REPAIR",
  "ORG_CREATE",
  "ORG_MEMBER_ADD",
  "ORG_MEMBER_REMOVE",
  "ORG_OFFICE_CREATE",
  "ORG_OFFICE_ASSIGN",
  "ORG_OFFICE_VACATE",
  "ORG_OFFICE_RETIRE",
  "ORG_OFFICE_ACT",
  "ORG_EMERGENCY_ACTIVATE",
  "ORG_EMERGENCY_REVOKE",
  "ORG_SUCCESSION_DESIGNATE",
  "ORG_SUCCESSION_CONSENT",
  "ORG_SUCCESSION_RULE",
  "RECONSTRUCT",
  "RECONSTRUCT_SUPERSEDE",
  "RECONSTRUCT_PUBLISH",
  "ENTER_WORLD",
  "LEAVE_WORLD",
  "JOIN",
  "OBSERVE",
  "TALK",
  "USE",
  "CONSULT",
  "SERVICE",
  "BUILD",
  "CONTEST_DECLARE",
  "CONTEST_DEFEND",
  "CONTEST_WITHDRAW",
  "ATTEST",
  "AGREEMENT_FORM",
  "AGREEMENT_TERMINATE",
  "FOCUS",
]);

/** Admission mode (see GLOSSARY.md). "hosted" is the default; only "developer" enables developer text tooling. */
export type AdmissionMode = "hosted" | "developer";

export type ResolvedTempoOutcome = {
  player_id: string;
  idempotency_key: string;
  receipt_intent_digest?: string;
  envelope?: CommandEnvelope;
  result: CommandResult;
};

export type ApplyWorldCommandOptions = {
  /** Candidate outcomes only, not proof of durable acknowledgement. */
  onTempoResolved?: (outcomes: ResolvedTempoOutcome[], events: NonNullable<CommandResult["events"]>) => void;
  /** Replay an admitted envelope during RESOLVE. Skip admission and apply verb effects. */
  tempoResolve?: boolean;
  /** Internal lifecycle hold for external reads. Preserve normal idempotent replay. */
  holdTempoAdmission?: boolean;
  /** Admission clock only. Never a reducer input. */
  now?: number;
  worldPaused?: boolean;
  receiptIntentDigest?: string;
  /**
   * Admission mode (see GLOSSARY.md). Absent means "hosted": hosted structured
   * dispatch never reinterprets a command as text. Developer text tooling
   * (aliases, macros, numeric clarify picks, free-text fallback) runs only when
   * this is "developer".
   */
  admission?: AdmissionMode;
};

type SettleFn = (ev: {
  event_id: string;
  event_type: string;
  sequence: number;
  payload: Record<string, unknown>;
}) => Promise<boolean>;

function tempoErrorResult(request_id: string, error: TempoErrorDetail): CommandResult {
  return {
    ok: false,
    request_id,
    error: {
      code: error.code,
      message: error.message,
      cycle: error.cycle,
      phase: error.phase,
      retry_after_ms: error.retry_after_ms,
    },
  };
}

function restoreWorldRuntime(target: WorldRuntime, snapshot: WorldRuntime): void {
  for (const key of Object.keys(target)) {
    delete (target as Record<string, unknown>)[key];
  }
  Object.assign(target, snapshot);
}

function appendCommittedEvent(
  w: WorldRuntime,
  events: NonNullable<CommandResult["events"]>,
  event_type: string,
  payload: Record<string, unknown>,
  opts?: { ledger?: boolean },
) {
  const skipLedger = new Set(["LOOK", "OBSERVATION_GENERATED", "INSPECT", "WAIT"]);
  const ledger = opts?.ledger ?? !skipLedger.has(event_type);
  if (ledger) w.sequence += 1;
  const sequence = w.sequence;
  const event_id = ledger
    ? isolatedLedgerEventId(String(w.world_id || ""), sequence)
    : `evt.obs.${crypto.randomUUID()}`;
  const ev = { event_id, event_type, sequence, payload };
  events.push(ev);
  return ev;
}

/** Cycle increment aftermath. Callers increment World.cycle before this, or via commitCycleIfReady. */
function recordTradeCommitmentLegs(
  w: WorldRuntime,
  fromId: string,
  toId: string,
  evId: string,
  amounts: Record<string, number>,
): void {
  const entries = Object.entries(amounts).filter(([, amt]) => typeof amt === "number" && amt > 0);
  for (const [res, amt] of entries) {
    const sourceId = entries.length > 1 ? `${evId}:${res}` : evId;
    creditCommitmentDelivery(w.agreements, {
      source_id: sourceId,
      from_id: fromId,
      to_id: toId,
      resource: res,
      amount: amt,
      cycle: w.cycle,
      kind: "TRADE",
    });
  }
}

async function emitAgreementBroken(
  w: WorldRuntime,
  agr: FormalAgreement,
  brokenBy: string,
  reason: AgreementReason,
  breachType: "COMMITMENT_MISS" | "EXPLICIT_TERMINATION" | "CONTEST_VIOLATION",
  penalty: number,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  agr.status = "BROKEN";
  agr.closed_cycle = w.cycle;
  agr.outcome_reason = breachType === "EXPLICIT_TERMINATION" ? reason : breachType;
  const breacher = w.players[brokenBy];
  if (breacher) {
    breacher.budgets.influence = Math.max(0, clampInfluence(breacher.budgets.influence, MAX_INFLUENCE) - penalty);
  }
  const ev = pushEvent(
    "AGREEMENT_BROKEN",
    buildAgreementBrokenPayload({
      sequence: w.sequence,
      cycle: w.cycle,
      agreement: agr,
      broken_by: brokenBy,
      reason,
      breach_type: breachType,
      penalty,
    }),
  );
  await settleEv(ev);
}

export async function runCommittedCycleWorldOps(
  w: WorldRuntime,
  pushEvent: (
    event_type: string,
    payload: Record<string, unknown>,
    opts?: { ledger?: boolean },
  ) => { event_id: string; event_type: string; sequence: number; payload: Record<string, unknown> },
  settleEv: SettleEv,
): Promise<void> {
  for (const [pid, player] of Object.entries(w.players)) {
    player.budgets.influence = clampInfluence(player.budgets.influence, MAX_INFLUENCE);
    const hasWornMaterialLots = (player.material_lots || []).some((l) => l.grade === "WORN" && l.amount > 0);
    const gradesForLegacy = hasWornMaterialLots
      ? { ...(player.lot_grades || {}), storage: undefined }
      : player.lot_grades;
    const cap = effectiveStorageCapacity(w.items, pid);
    const pItemBulk = carriedItemBulk(w.items, pid);
    const spoiled = spoilWornLots(gradesForLegacy, player.budgets, player.lot_origins, cap, pItemBulk);
    player.lot_grades = spoiled.grades;
    player.lot_origins = spoiled.origins;
    const extraSpoilLines: string[] = [...spoiled.lines];
    if (hasWornMaterialLots) {
      const matSpoil = spoilPersonalMaterialLots(player.material_lots, player.budgets, cap, false);
      player.material_lots = matSpoil.lots;
      // Legacy spoilage temporarily suppresses the storage grade to avoid a duplicate debit.
      if (isIndustryTrial(w)) refreshCargoSummary(player);
      extraSpoilLines.push(...matSpoil.lines);
      if (matSpoil.spoiledUnits > 0) {
        const spoilEv = pushEvent("BUDGET_CONSUMED", {
          player_id: pid,
          cost_paid: { storage: matSpoil.spoiledUnits },
          reason: "SPOILAGE",
        });
        await settleEv(spoilEv);
      }
    }
    player.spoil_lines = extraSpoilLines;
    for (const loss of spoiled.losses) {
      const spoilEv = pushEvent("BUDGET_CONSUMED", {
        player_id: pid,
        cost_paid: { [loss.resource]: loss.amount },
        reason: "SPOILAGE",
      });
      await settleEv(spoilEv);
    }
  }
  await resolveDueContests(w, pushEvent, settleEv);
  await applyScheduledPressure(w, pushEvent, settleEv);
  await applyResourceProduction(w, pushEvent, settleEv);
  await deliverDelayedMessages(w, pushEvent, settleEv);
  await expireInstitutionEmergencies(w, pushEvent, settleEv);
  for (const room of Object.values(w.rooms)) {
    if (isHiddenRoom(room)) continue;
    for (const ent of roomEntities(room)) {
      if (!shouldAbandon(ent, w.cycle)) continue;
      ent.unclaimed = true;
      const idx = room.entities.findIndex((e) => e.entity_id === ent.entity_id);
      if (idx >= 0) room.entities[idx] = ent;
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: ent.entity_id,
        set: { unclaimed: true },
        unset: [],
        operation: "ABANDON",
      });
      const acknowledged = await settleEv(ev);
      if (acknowledged && yardEnabled(w) && !w.unsettled.length) {
        noteCivicService(w, ent.entity_id, "ABANDON");
        notePower(w,ent.entity_id,"","ABANDON",ev.sequence);
        if (w.field_service) noteFieldLapse(w, ent.entity_id, ev.sequence);
      }
    }
  }
  for (const room of Object.values(w.rooms)) {
    if (isHiddenRoom(room)) continue;
    for (const ent of roomEntities(room)) {
      const classId = infraClassOf(ent);
      if (!isInProgress(ent) || !isMultiCycleClass(classId)) continue;
      ent.in_progress = undefined;
      ent.last_steward_cycle = w.cycle;
      const idx = room.entities.findIndex((e) => e.entity_id === ent.entity_id);
      if (idx >= 0) room.entities[idx] = ent;
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: ent.entity_id,
        set: { in_progress: false, last_steward_cycle: w.cycle, infra_type: classId },
        unset: ["in_progress"],
        operation: "PROMOTE",
      });
      await settleEv(ev);
    }
  }
  for (const room of Object.values(w.rooms)) {
    if (isHiddenRoom(room)) continue;
    if (room.shout && w.cycle - room.shout.cycle >= SHOUT_EXPIRE_AFTER_CYCLES) {
      room.shout = undefined;
    }
    if (room.board?.length) {
      room.board = room.board.filter((n) => w.cycle - n.cycle < BOARD_EXPIRE_AFTER_CYCLES);
      if (!room.board.length) room.board = undefined;
    }
    if (room.institution_notice && w.cycle - room.institution_notice.cycle >= NOTICE_EXPIRE_AFTER_CYCLES) {
      room.institution_notice = undefined;
    }
    if (room.trade_notice && w.cycle - room.trade_notice.cycle >= TRADE_NOTICE_EXPIRE_AFTER_CYCLES) {
      room.trade_notice = undefined;
    }
  }
  for (const org of Object.values(w.organizations)) {
    if (org.channel && w.cycle - org.channel.cycle >= CHANNEL_EXPIRE_AFTER_CYCLES) {
      org.channel = undefined;
    }
  }
  for (const agr of missedCommitments(w.agreements, w.cycle)) {
    const missed = firstMissedCommitmentClause(agr, w.cycle);
    const fromId = missed?.clause.from_id || agr.party_ids[0];
    await emitAgreementBroken(
      w,
      agr,
      fromId,
      "VIOLATION",
      "COMMITMENT_MISS",
      AGREEMENT_BREACH_INFLUENCE_PENALTY,
      pushEvent,
      settleEv,
    );
  }
  for (const agr of expiredAgreements(w.agreements, w.cycle)) {
    agr.status = "EXPIRED";
    agr.closed_cycle = w.cycle;
    agr.outcome_reason = "EXPIRED";
  }
  expireDueContracts(w.contracts, w.organizations, w.players, w.cycle);
  if (shouldWriteWorldReport(w.cycle)) {
    w.last_report = {
      cycle: w.cycle,
      lines: publicReportLines(
        w.rooms,
        w.organizations,
        w.contests,
        w.access_restrictions,
        w.cycle,
        w.public_social_events,
        Object.values(w.reconstructions || {}),
        Object.values(w.agreements || {}),
      ),
    };
  }
}

export async function runPinnedTempoResolve(
  w: WorldRuntime,
  settle: SettleFn,
  now: number,
  commit?: (events: NonNullable<CommandResult["events"]>, outcomes: ResolvedTempoOutcome[]) => Promise<boolean | "SETTLEMENT_RESYNC">,
  /** Admission mode forwarded to every replayed command. Absent means "hosted". */
  opts: Pick<ApplyWorldCommandOptions, "admission" | "onTempoResolved"> = {},
): Promise<{ ok: true; events: NonNullable<CommandResult["events"]> } | { ok: false; result: CommandResult }> {
  const outcomes: ResolvedTempoOutcome[] = [];
  const snapshot = structuredClone(w);
  markTempoResolveOpen(w, now, "freeze");
  const allEvents: NonNullable<CommandResult["events"]> = [];
  const failClosed = (message: string): { ok: false; result: CommandResult } => {
    restoreWorldRuntime(w, snapshot);
    markTempoSettlementFailed(w);
    return {
      ok: false,
      result: {
        ok: false,
        request_id: "tempo.resolve",
        error: { code: "SETTLEMENT_FAILED", message, cycle: w.cycle, phase: "RESOLVE" },
      },
    };
  };
  try {
    for (const slot of sortAcceptedActions(w.player_tempo?.accepted || [])) {
      const result = await applyWorldCommand(
        w,
        slot.principal,
        slot.envelope,
        async (ev) => {
          const ok = await settle(ev);
          if (!ok) {
            const err = new Error("TEMPO_SETTLEMENT_FAILED");
            (err as Error & { code?: string }).code = "TEMPO_SETTLEMENT_FAILED";
            throw err;
          }
          return true;
        },
        { tempoResolve: true, now, admission: opts.admission ?? "hosted" },
      );
      allEvents.push(...(result.events || []));
      const idem = `${slot.principal.player_id}::${slot.idempotency_key}`;
      w.seen_idempotency[idem] = result;
      outcomes.push({
        player_id: slot.principal.player_id,
        idempotency_key: slot.idempotency_key,
        ...(slot.receipt_intent_digest ? { receipt_intent_digest: slot.receipt_intent_digest } : {}),
        envelope: structuredClone(slot.envelope),
        result: structuredClone(result),
      });
    }
    w.cycle += 1;
    const settleEv = async (ev: {
      event_id: string;
      event_type: string;
      sequence: number;
      payload: Record<string, unknown>;
    }) => {
      const ok = await settle(ev);
      if (!ok) {
        const err = new Error("TEMPO_SETTLEMENT_FAILED");
        (err as Error & { code?: string }).code = "TEMPO_SETTLEMENT_FAILED";
        throw err;
      }
      return true;
    };
    const cycleOpsEvents: NonNullable<CommandResult["events"]> = [];
    await runCommittedCycleWorldOps(
      w,
      (event_type, payload, opts) => {
        const ev = appendCommittedEvent(w, allEvents, event_type, payload, opts);
        cycleOpsEvents.push(ev);
        return ev;
      },
      settleEv,
    );
    recordTradeMemory(w, cycleOpsEvents);
    markTempoPresent(w, now);
    if (commit) {
      let committed: boolean | "SETTLEMENT_RESYNC" = false;
      try {
        committed = await commit(allEvents, outcomes);
      } catch {
        committed = false;
      }
      if (committed === "SETTLEMENT_RESYNC") {
        restoreWorldRuntime(w, snapshot);
        return {
          ok: false,
          result: {
            ok: false,
            request_id: "tempo.resolve",
            error: { code: "SETTLEMENT_RESYNC", message: HEAD_READ_RESYNC_MESSAGE },
          },
        };
      }
      if (!committed) return failClosed("Cycle settlement failed; the cycle is uncommitted.");
    }
    opts.onTempoResolved?.(outcomes, allEvents);
    return { ok: true, events: allEvents };
  } catch (e) {
    const code = e instanceof Error ? (e as Error & { code?: string }).code : "";
    if (code === "TEMPO_SETTLEMENT_FAILED") {
      return failClosed("Cycle settlement failed; the cycle is uncommitted.");
    }
    throw e;
  }
}

async function admitPinnedTempoIfNeeded(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  envl: CommandEnvelope,
  verb: string,
  settle: SettleFn,
  request_id: string,
  idem: string,
  opts: ApplyWorldCommandOptions,
): Promise<CommandResult | null> {
  const loaded = loadPlayerTempoCatalog();
  if (!loaded.ok) {
    return tempoErrorResult(request_id, {
      code: loaded.code,
      message: loaded.message,
      cycle: w.cycle,
    });
  }
  if (!w.player_tempo) {
    return tempoErrorResult(request_id, {
      code: "TEMPO_POLICY_UNAVAILABLE",
      message: "Pinned player-tempo state is missing.",
      cycle: w.cycle,
    });
  }
  const now = opts.now ?? Date.now();
  let adv = advanceTempoAdmissionClock(w, now);
  if (adv.should_resolve) {
    const resolved = await runPinnedTempoResolve(w, settle, now, undefined, { admission: opts.admission, onTempoResolved: opts.onTempoResolved });
    if (!resolved.ok) return resolved.result;
    adv = advanceTempoAdmissionClock(w, now);
  }
  const tempoOp = String(envl.arguments?.operation || envl.command || "").trim().toUpperCase();
  if (!fillsActionSlot(verb, tempoOp)) return null;
  if (opts.worldPaused) {
    return tempoErrorResult(request_id, paceLimitedError(w, now, "The world is paused."));
  }
  const admitted = admitTempoAction(w, {
    principal,
    envelope: envl,
    verb,
    now,
    worldPaused: opts.worldPaused,
    receiptIntentDigest: opts.receiptIntentDigest,
  });
  if (!admitted.ok) return tempoErrorResult(request_id, admitted.error);
  const pending = success(w, principal, request_id, [], "Action accepted for this cycle.", false);
  w.seen_idempotency[idem] = pending;
  if (!shouldFreezeTempo(w, now)) return pending;
  const resolved = await runPinnedTempoResolve(w, settle, now, undefined, { admission: opts.admission, onTempoResolved: opts.onTempoResolved });
  if (!resolved.ok) return resolved.result;
  const applied = w.seen_idempotency[idem] || pending;
  return { ...applied, events: resolved.events };
}

export async function applyWorldCommand(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  envl: CommandEnvelope,
  settle: SettleFn,
  opts?: ApplyWorldCommandOptions,
): Promise<CommandResult> {
  if (fieldClaim(w, principal)) {
    const deny = () => fail(typeof envl?.request_id === "string" ? envl.request_id : "", "FORBIDDEN", "Field action denied.");
    if (opts !== undefined || !fieldParticipant(w, principal) || !fieldCommand(w, envl, gantry)) return deny();

    const handover = envl.command === "BUILD" && envl.arguments?.entity_id === yardProject;
    if (handover && isPlayerTempoPinned(w)) return deny();
    // Test harness serializes actions. Isolate incidental observation, migration and presence writes on failures.
    principal = structuredClone(principal);
    envl = structuredClone(envl);
    const key = principal.player_id + "::" + envl.request_id;
    const binding = await commandReceiptBinding(w.world_id, principal.player_id, envl);
    const cached = w.seen_idempotency?.[key];
    if (cached) return cached.receipt_intent_digest === binding.intent_digest ? withoutReceiptBinding(cached) : deny();

    const entered = w.players?.[principal.player_id]?.entered;
    if (envl.command === "ENTER_WORLD" ? entered : !entered) return deny();
    if (envl.command === "LEAVE_WORLD" && counterOpen(w)) return deny();
    const candidate = cloneWithReplay(w);
    let requestedGenerator: string | undefined;
    if (envl.command !== "ENTER_WORLD" && envl.command !== "LEAVE_WORLD") {
      const args = envl.arguments;
      const target = args?.direction ?? args?.entity_id ?? args?.counterparty_id ?? args?.trade_id ?? args?.recipient_id;
      const offered = buildObservation(candidate, principal).affordances?.find(a =>
        a.available && a.verb === envl.command && a.operation === envl.arguments?.operation &&
        (a.verb === "WAIT" || a.target_id === target) &&
        (a.verb !== "MESSAGE" || (a.subject_id && a.cmd === "MESSAGE " + target + " " + args?.text)) &&
        (a.verb !== "TRADE" || (a.phase === args?.phase && a.expires_cycle === args?.expires_cycle)));
      if (!offered) return deny();
      if (envl.command === "MESSAGE") requestedGenerator = offered.subject_id;
    }
    const result = await applyWorldCommandOnce(candidate, principal, envl, settle);
    if (envl.command === "MESSAGE" && result.ok) {
      const [sent, delivered] = result.events ?? [];
      if (!result.settled || !candidate.field_service || !requestedGenerator || sent?.event_type !== "MESSAGE" ||
          sent.payload?.sender_id !== principal.player_id || sent.payload.recipient_id !== envl.arguments?.recipient_id ||
          sent.payload.text !== envl.arguments?.text || delivered?.event_type !== "MESSAGE_DELIVERED" ||
          delivered.payload?.message_id !== sent.payload.message_id || delivered.sequence !== candidate.sequence)
        return fail(envl.request_id, "SETTLEMENT_FAILED", "Service request was not delivered.");
      const service = candidate.field_service;
      service.visits++;
      service.generator_id = requestedGenerator;
      service.requested = candidate.sequence;
      delete service.charged;
      delete service.lapsed;
    }
    if (handover && result.ok && !result.settled) {
      return fail(envl.request_id, "SETTLEMENT_FAILED", "Yard work was not committed.");
    }
    if (envl.command === "COMMIT" && envl.arguments?.operation === "RECHARGE" && result.ok && !result.settled) {
      return fail(envl.request_id, "SETTLEMENT_FAILED", "Field recharge was not committed.");
    }
    if (envl.command === "MOVE" && w.rambler_version === "rambler/1" && result.ok && !result.settled) {
      return fail(envl.request_id, "SETTLEMENT_FAILED", "Field travel was not committed.");
    }
    if (envl.command === "TRADE" && result.ok && !result.settled) {
      return fail(envl.request_id, "SETTLEMENT_FAILED", "Field trade was not committed.");
    }
    if (result.ok) {
      candidate.seen_idempotency[key] = { ...result, receipt_intent_digest: binding.intent_digest };
      Object.assign(w, candidate);
    }
    return result;
  }
  // A site is a single atomic write. The host stages the matching settlement
  // rows in the same transaction and rolls them back on a refused receipt.
  if ((w.yard_version || w.yard || w.yard_need) && envl.command === "BUILD" &&
      (envl.arguments?.entity_id === yardSite || envl.arguments?.entity_id === yardProject ||
       envl.arguments?.entity_id === "solar gantry")) {
    if (!yardEnabled(w) || !permitsCommandReceipt(principal, w.world_id, envl) || !envl.request_id || isPlayerTempoPinned(w))
      return fail(envl.request_id, "FORBIDDEN", "Yard admission denied.");
    const key = principal.player_id + "::" + (envl.idempotency_key || envl.request_id);
    const binding = await commandReceiptBinding(w.world_id, principal.player_id, envl);
    const previous = w.seen_idempotency[key];
    if (previous) return previous.receipt_intent_digest === binding.intent_digest
      ? withoutReceiptBinding(previous) : fail(envl.request_id, "FORBIDDEN", "Conflicting yard request.");
    const candidate = cloneWithReplay(w);
    const result = await applyWorldCommandOnce(candidate, principal, envl, settle, opts);
    if (!result.ok) return result;
    if (!result.settled) return fail(envl.request_id, "SETTLEMENT_FAILED", "Yard work was not committed.");
    candidate.seen_idempotency[key] = { ...result, receipt_intent_digest: binding.intent_digest };
    Object.assign(w, candidate);
    return result;
  }
  const resolvedEvents: NonNullable<CommandResult["events"]> = [];
  // As in the field participant path, stage the deadline WAIT so a refused
  // cycle effect cannot consume the last chance to commit this transition.
  const candidate = envl.command === "WAIT" && powerDeadline(w) ? cloneWithReplay(w) : w;
  const result = await applyWorldCommandOnce(candidate, principal, envl, settle, {
    ...opts,
    onTempoResolved: (outcomes, events) => {
      resolvedEvents.push(...events);
      opts?.onTempoResolved?.(outcomes, events);
    },
  });
  if (candidate !== w) {
    if (!result.ok) return result;
    Object.assign(w, candidate);
  }
  // Non-service treasury paths (trade, construction) move scalar units only.
  // Consume typed units on debit. New untyped cargo cannot inherit a known source.
  if (cooperativeService(w)) {
    for (const org of Object.values(w.organizations || {})) {
      const cargo = org.treasury_cargo;
      if (!cargo) continue;
      const tracked = totalMaterialLots(cargo.material_lots);
      const actual = org.treasury?.storage ?? 0;
      if (tracked > actual) spendPersonalCargoLots(cargo, tracked, tracked - actual);
      if (tracked < actual) {
        org.treasury_cargo = {
          material_lots: reconcileMaterialLots(cargo.material_lots, actual)
            .map(({ material, grade, amount }) => ({ material, grade, amount })),
        };
      }
    }
  }
  // Overdue resolution precedes admission of the triggering command. Its events
  // belong to this candidate even if the new command waits, reads, or fails.
  if (!resolvedEvents.length) return result;
  const seen = new Set<string>();
  const events = [...resolvedEvents, ...(result.events || [])].filter((event) => {
    if (seen.has(event.event_id)) return false;
    seen.add(event.event_id);
    return true;
  });
  return { ...result, events };
}

async function applyWorldCommandOnce(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  envl: CommandEnvelope,
  settle: SettleFn,
  opts?: ApplyWorldCommandOptions,
): Promise<CommandResult> {
  const request_id = envl.request_id || crypto.randomUUID();
  if (hasPrototypePollutionKey(envl) || hasPrototypePollutionKey(envl.arguments)) {
    return fail(request_id, "INVALID_REQUEST", "prototype-pollution keys are not accepted");
  }
  if (
    typeof envl.command !== "string" ||
    envl.command.length > MAX_TEXT_COMMAND_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(envl.command)
  ) {
    return fail(request_id, "INVALID_REQUEST", "invalid command syntax");
  }
  migrateWorldRuntime(w);
  if (!w.seen_idempotency || typeof w.seen_idempotency !== "object") w.seen_idempotency = {};
  if (!Array.isArray(w.unsettled)) w.unsettled = [];
  if (!w.players || typeof w.players !== "object") w.players = {};
  if (w.players[principal.player_id]) principal = rebindDeviceAgentOccupancy(w, principal);
  const idem = `${principal.player_id}::${envl.idempotency_key || request_id}`;
  const previous = w.seen_idempotency[idem];
  if (!opts?.tempoResolve && previous) {
    // Hosted admission is agent-only. Direct historical simulation can also
    // replay its own legacy controller type, never downgrade an Agent receipt.
    const controller = w.players[principal.player_id]?.controller_type ?? "agent";
    if ((previous.receipt_intent_digest && previous.events?.some(e => e.payload?.site_id === yardSite || e.payload?.entity_id === yardProject)) ||
        principal.controller_type !== controller ||
        !permitsCommandReceipt(principal, w.world_id, envl, previous)) {
      return fail(request_id, "FORBIDDEN", "Current authority does not permit this receipt.");
    }
    return withoutReceiptBinding(previous);
  }

  if (hasPrivateCognition(envl)) {
    return fail(request_id, "INVALID_REQUEST", "private cognition fields are not accepted");
  }

  if (envl.player_id && envl.player_id !== principal.player_id) {
    return fail(request_id, "FORBIDDEN", "player_id does not match principal");
  }


  if (!isUsableLiveWorld(w) || !resolvePlayRoom(w)) {
    return failPlay(
      w,
      principal,
      request_id,
      "WORLD_NOT_READY",
      "The world has no playable location yet.",
    );
  }

  const rawLine =
    typeof (envl.arguments || {}).line === "string"
      ? String((envl.arguments as { line?: string }).line)
      : envl.command;
  let textLine = rawLine;
  // A clarification lives for exactly one command (#778; Inform's "which do you mean" convention): any
  // command that is not a pick of the pending choices, including free ones (HELP, WAIT, unknown text),
  // drops it before anything else runs.
  const plPending = w.players[principal.player_id];
  if (plPending?.pending_clarify && !(opts?.admission === "developer" && matchClarifyPick(rawLine, plPending.pending_clarify))) {
    delete plPending.pending_clarify;
  }
  if (opts?.admission === "developer") {
    const aliasCmd = parseAliasCommand(textLine);
    if (aliasCmd) {
      const plA = ensurePlayer(w, principal, w.entry_room_id);
      if (!plA.command_aliases) plA.command_aliases = {};
      const applied = applyAliasCommand(plA.command_aliases, aliasCmd);
      plA.command_aliases = applied.aliases;
      const result = success(w, principal, request_id, [], applied.text, false);
      result.observation = { ...buildObservation(w, principal, applied.text), consequence: applied.text };
      w.seen_idempotency[idem] = result;
      return result;
    }
    const expanded = expandAliases(textLine, w.players[principal.player_id]?.command_aliases || {});
    if (expanded.error) {
      return fail(request_id, "ALIAS_DEPTH", expanded.error);
    }
    textLine = expanded.line;
    const macro = macroStepsFromLine(textLine);
    if (macro.error) {
      return fail(request_id, "MACRO_REJECTED", macro.error);
    }
    const macroFlag = Boolean((envl.arguments || {} as { _macro_step?: boolean })._macro_step);
    if (macro.steps.length > 1) {
      if (macroFlag) return fail(request_id, "MACRO_REJECTED", "Macros cannot nest.");
      if (isPlayerTempoPinned(w) && !opts?.tempoResolve) {
        return fail(request_id, "MACRO_REJECTED", "Pinned player-tempo admits one action per cycle.");
      }
      let last: CommandResult | undefined;
      for (let i = 0; i < macro.steps.length; i++) {
        last = await applyWorldCommand(
          w,
          principal,
          {
            request_id: `${request_id}.m${i}`,
            idempotency_key: `${envl.idempotency_key || request_id}.m${i}`,
            command: "LOOK",
            arguments: { line: macro.steps[i], _macro_step: true },
          },
          settle,
          opts,
        );
        if (!last.ok) return last;
      }
      const done = last || fail(request_id, "MACRO_REJECTED", "Empty macro.");
      w.seen_idempotency[idem] = done;
      return done;
    }
    if (macro.steps.length === 1) textLine = macro.steps[0];
    const askLine = textLine.trim();
    const askVerb = ["ask", "talk", "use", "consult", "service"].find((v) => {
      const low = askLine.toLowerCase();
      return low === v || low.startsWith(v + " ");
    });
    const askRest = askVerb ? askLine.slice(askVerb.length).trim() : "";
    const askM = askVerb && askRest ? ([askVerb, askRest] as const) : null;
    if (askM && (isServiceConsultLine(textLine) || /^ask\b/i.test(textLine))) {
      const pl0 = w.players[principal.player_id];
      const room0 = w.rooms[pl0?.room_id || w.entry_room_id];
      const present0 = servicesAtRoom({
        room_id: room0?.room_id || "",
        name: room0?.name || "",
        description: room0?.description || "",
        entities: room0 ? roomEntities(room0) : [],
      });
      const svc0 = resolveService(askM[1].replace(/^["']|["']$/g, ""), present0);
      if (svc0 || isServiceConsultLine(rawLine)) {
        const text = svc0
          ? consultLine(svc0)
          : present0.length
            ? `Desks here: ${present0.map((s) => s.display_name).join(", ")}.`
            : "No World Service desk is reachable here.";
        const result = success(w, principal, request_id, [], text, false);
        result.observation = { ...buildObservation(w, principal, text), consequence: text };
        w.seen_idempotency[idem] = result;
        return result;
      }
    }
  }

  // Client may send human line or structured command
  const rawArgs = (envl.arguments || {}) as Record<string, unknown>;
  const playRoom = resolvePlayRoom(w, w.players[principal.player_id]?.room_id || w.entry_room_id);
  // Contextual HELP and unknown-command recovery must share the same MOVE/INSPECT
  // text round-trip and executor gates. Other affordance families retain their policy.
  const executableSuggestion = (aff: Pick<ReturnType<typeof deriveAffordances>[number], "available" | "action" | "cmd" | "target_id">): boolean => {
    if (!aff.available) return false;
    if (aff.action === "MOVE") {
      const presenceDisabled = w.players[principal.player_id]?.disabled_until_cycle;
      if (!aff.cmd || !aff.target_id || !playRoom ||
          (presenceDisabled != null && w.cycle < presenceDisabled) ||
          isAccessDenied(w, principal.player_id, playRoom.room_id, aff.target_id)) return false;
      const parsedHint = parseHumanCommand(aff.cmd, { exits: parseCtx.exits });
      if (!parsedHint.ok || parsedHint.action.verb !== "MOVE") return false;
      const direction = parsedHint.action.arguments.direction;
      return direction === aff.target_id && parseCtx.exits.some((exit) => exit.direction === direction);
    }
    if (aff.action === "INSPECT") {
      if (!aff.cmd || !aff.target_id) return false;
      const entity = parseCtx.entities.find((e) => e.entity_id === aff.target_id);
      if (!entity || (entity.inspect_restricted_until != null && w.cycle < entity.inspect_restricted_until)) return false;
      const parsedHint = parseHumanCommand(aff.cmd, { entities: parseCtx.entities });
      return parsedHint.ok && parsedHint.action.verb === "INSPECT" &&
        parsedHint.action.arguments.entity_id === aff.target_id;
    }
    return true;
  };
  const parseCtx = {
    entities: roomEntities(playRoom),
    players: Object.entries(w.players).map(([id, p]) => ({
      player_id: id,
      handle: p.handle,
    })),
    selfId: principal.player_id,
    // #791 / ADR 0002: MESSAGE names only present Players; partial names only co-located ones.
    messageRecipients: {
      present: Object.entries(w.players)
        .filter(([, p]) => p.entered)
        .map(([id, p]) => ({ player_id: id, handle: p.handle, room_id: p.room_id })),
      selfRoomId: w.players[principal.player_id]?.room_id,
    },
    openTrades: Object.values(w.trades || {}),
    exits: playRoom ? publicExits(w, playRoom) : [],
    hintCommands: () => {
      const available = (buildObservation(w, principal).affordances || []).filter(executableSuggestion);
      const move = available.find((aff) => aff.action === "MOVE");
      const inspect = available.find((aff) => aff.action === "INSPECT");
      return [move?.cmd, inspect?.cmd].filter((cmd): cmd is string => Boolean(cmd));
    },
  };
  const fp = observationFingerprint(
    playRoom?.room_id || "",
    parseCtx.entities,
    parseCtx.exits.map((exit) => ({
      direction: exit.direction,
      to_room_id: exit.to_room_id,
      to_room_name: w.rooms[exit.to_room_id]?.name,
      two_way: hasPublicReverse(w.rooms[exit.to_room_id], playRoom?.room_id || ""),
    })),
    playRoom ? {
      name: playRoom.name,
      description: playRoom.description,
      harvest_pressure: w.co_evolution?.harvest_pressure?.[playRoom.room_id] || 0,
    } : undefined,
    w.players[principal.player_id]?.budgets,
  );
  const plClarify = w.players[principal.player_id];
  const pickLabel = opts?.admission === "developer" ? matchClarifyPick(rawLine, plClarify?.pending_clarify) : null;
  let parsed: ParseResult;
  // Raw-envelope fallback is only for a failed structured attempt, never an expanded text parse.
  let parsedFromText = false;
  if (pickLabel && plClarify?.pending_clarify) {
    if (plClarify.pending_clarify.fingerprint !== fp || plClarify.pending_clarify.session_id !== principal.session_id) {
      delete plClarify.pending_clarify;
      return fail(request_id, "STALE_CLARIFICATION", "That choice is no longer valid here.");
    }
    const verb = plClarify.pending_clarify.verb;
    delete plClarify.pending_clarify;
    // A MESSAGE clarification cannot replay a private body that was never retained.
    if (isMessageIntent(verb) || verb === "say") {
      const prompt = "Write the message again to the chosen Player.";
      const result = fail(request_id, "INVALID_REQUEST", prompt);
      const current = buildObservation(w, principal, prompt);
      result.observation = {
        ...emptyPlayObservation(w, principal, prompt),
        in_world: current.in_world,
        location: current.location,
        budgets: current.budgets,
        available_actions: current.available_actions,
        affordances: current.affordances,
        play_text: prompt,
      };
      return result;
    }
    parsed = parseHumanCommand(`${verb} ${pickLabel}`, parseCtx);
    parsedFromText = true;
  } else if (opts?.admission === "developer" && (typeof rawArgs.line === "string" || textLine !== rawLine)) {
    parsed = parseHumanCommand(textLine, parseCtx);
    parsedFromText = true;
  } else {
    parsed = normalizeStructuredCommand(envl.command, rawArgs);
  }

  // Text-line fallback applies only when the first attempt was structured (T0.8).
  // Expanded aliases and clarification picks already have their semantic text result.
  const protocolCmd = String(envl.command || "").toUpperCase();
  const looksLikeTextLine = /\s/.test(String(envl.command || "")) || !PROTOCOL_VERBS.has(protocolCmd);
  if (opts?.admission === "developer" && !parsedFromText && !parsed.ok && envl.command && looksLikeTextLine && typeof rawArgs.line !== "string") {
    parsed = parseHumanCommand(envl.command, parseCtx);
  }

  if (!parsed.ok) {
    if (parsed.code === "SERVICE") {
      const pl = ensurePlayer(w, principal, w.entry_room_id);
      const room = w.rooms[pl.room_id || w.entry_room_id];
      const present = servicesAtRoom({
        room_id: room?.room_id || "",
        name: room?.name || "",
        description: room?.description || "",
        entities: room ? roomEntities(room) : [],
      });
      const raw = (parsed.choices || []).join(" ");
      const svc = resolveService(raw, present);
      const text = svc
        ? consultLine(svc)
        : present.length
          ? `Desks here: ${present.map((s) => s.display_name).join(", ")}. Try: talk ${present[0].display_name.toLowerCase()}`
          : "No World Service desk is reachable here. Canonical commands still work.";
      const result = success(w, principal, request_id, [], text, false);
      result.observation = { ...buildObservation(w, principal, text), consequence: text };
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (parsed.code === "AMBIGUOUS_TARGET" && parsed.choices?.length) {
      const pl = ensurePlayer(w, principal, w.entry_room_id);
      // Preserve MESSAGE intent for claim-share without treating BUILD share as a private message.
      const verb = isMessageIntent(textLine) ? "message" : (textLine.trim().split(/\s+/)[0] || "inspect").toLowerCase();
      pl.pending_clarify = { fingerprint: fp, verb, choices: parsed.choices, session_id: principal.session_id };
      return fail(request_id, parsed.code, parsed.error, parsed.choices);
    }
    if (parsed.code === "HELP") {
      const topic = parsed.choices?.[0];
      const pl = ensurePlayer(w, principal, w.entry_room_id);
      const room = w.rooms[pl.room_id || w.entry_room_id];
      const aff = deriveAffordances({
        entities: room ? roomEntities(room) : [],
        exits: publicExits(w, room).map((e) => ({
          direction: e.direction,
          to_room_id: e.to_room_id,
          to_room_name: w.rooms[e.to_room_id]?.name,
          two_way: hasPublicReverse(w.rooms[e.to_room_id], room?.room_id || ""),
        })),
        budgets: pl.budgets,
        otherPlayers: Object.entries(w.players).filter(([, p]) => p.entered).map(([id, p]) => ({
          player_id: id,
          handle: p.handle,
          room_id: p.room_id,
          practice: p.practice,
        })),
        openTrades: Object.values(w.trades || {}).filter((t) => t.status === "OPEN"),
        organizations: Object.values(w.organizations || {}).filter((o) => o.status === "ACTIVE"),
        cooperativeService: cooperativeService(w),
        industryTrial: isIndustryTrial(w),
        foundryTrial: foundryTrial(w),
        gridTrial: gridTrial(w),
        fieldRepairCargo: fieldToolCare(w) ? fieldRepairCargo(w, principal.player_id) : undefined,
        last_recharge_cycle: gridTrial(w) ? pl.last_recharge_cycle : undefined,
        ...(foundryTrial(w) && { items: w.items, materialLots: pl.material_lots }),
        legacyMaterialGrade: isIndustryTrial(w) ? pl.lot_grades?.storage : undefined,
        orgCreateExtraInfluence: orgCreateExtraInfluence(w),
        selfId: principal.player_id,
        practice: pl.practice,
        cycle: w.cycle,
        focus: pl.focus,
        hiddenRoom: room ? isHiddenRoom(room) : false,
        roomId: room?.room_id,
        observerRoomId: pl.entered && pl.room_id && w.rooms[pl.room_id]?.room_id === pl.room_id
          ? pl.room_id : undefined,
        openContests: Object.values(w.contests || {}).filter((c) => c.status === "OPEN"),
        agreements: Object.values(w.agreements || {}).filter((a) => a.status === "OFFERED" || a.status === "ACTIVE"),
        accessRestrictions: w.access_restrictions || [],
        discovery: pl.discovery,
        reconstructions: Object.values(w.reconstructions || {}).filter((r) => r.status === "RECORDED"),
        attestSubjects: Object.values(w.rooms || {})
          .filter((r) => !isHiddenRoom(r))
          .flatMap((r) => attestationEntities(w, r))
          .filter((e) => (e.entity_type || "").toUpperCase() === "INFRASTRUCTURE"),
      });
      const text = helpText(topic, aff.filter(executableSuggestion));
      const result = success(w, principal, request_id, [], text, false);
      // HELP does not mutate — still return ok observation
      result.observation = {
        ...buildObservation(w, principal, text),
        consequence: text,
      };
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (protocolCmd === "MOVE" && parsed.code === "INVALID_REQUEST" && parsed.error === "direction required") {
      return failedMove(w, principal, request_id, "INVALID_REQUEST", parsed.error);
    }
    if (parsed.reason === "MOVE_DIRECTION_REQUIRED") {
      return failedMove(w, principal, request_id, "INVALID_REQUEST", "direction required");
    }
    if (isMessageIntent(textLine) && (typeof rawArgs.line === "string" || looksLikeTextLine)
      && (parsed.code === "UNKNOWN_COMMAND" || parsed.code === "NOT_FOUND"
        || parsed.code === "INVALID_REQUEST")) {
      const shown = parsed.code === "NOT_FOUND"
        ? "Recipient is not addressable in this world."
        : "Write a message to a Player.";
      return failedAction(w, principal, request_id, parsed.code, shown, shown, "message");
    }
    if (protocolCmd === "MESSAGE" && typeof rawArgs.line !== "string"
      && parsed.code === "INVALID_REQUEST") {
      const shown = parsed.error === "recipient_id and text required"
        ? "Name a recipient and write a message."
        : parsed.error === "text required"
          ? "Write a message."
          : parsed.error === "org_id required"
            ? "Name a channel institution."
            : parsed.error === "signal must be an object" || parsed.error.startsWith("signal.")
              ? "Check the message signal."
              : undefined;
      if (shown) return failedAction(w, principal, request_id, "INVALID_REQUEST", parsed.error, shown, "message");
    }
    if (parsed.code === "NOT_FOUND" && /^(?:harvest|repair)(?:\s|$)/i.test(textLine.trim())
      && (typeof rawArgs.line === "string" || looksLikeTextLine)) {
      const attempted = /^harvest(?:\s|$)/i.test(textLine.trim()) ? "harvest" : "repair";
      return failedAction(w, principal, request_id, "NOT_FOUND",
        "You do not see that here.", "You do not see that here.", attempted);
    }
    if (protocolCmd === "COMMIT" && typeof rawArgs.line !== "string"
      && parsed.code === "INVALID_REQUEST" && parsed.error === "entity_id required"
      && (String(rawArgs.operation || "").toUpperCase() === "HARVEST"
        || String(rawArgs.operation || "").toUpperCase() === "REPAIR")) {
      const attempted = String(rawArgs.operation).toUpperCase() === "HARVEST" ? "harvest" : "repair";
      return failedAction(w, principal, request_id, "INVALID_REQUEST", parsed.error,
        `Name what you want to ${attempted}.`, attempted);
    }
    return fail(request_id, parsed.code || "INVALID_REQUEST", parsed.error, parsed.choices);
  }

  const action = parsed.action;
  if (!opts?.tempoResolve && !opts?.holdTempoAdmission && isPlayerTempoPinned(w)) {
    const gated = await admitPinnedTempoIfNeeded(
      w,
      principal,
      envl,
      action.verb,
      settle,
      request_id,
      idem,
      opts || {},
    );
    if (gated) return gated;
  }
  const events: NonNullable<CommandResult["events"]> = [];
  let settled = false;
  let settlementFailed = false;
  const entry = w.entry_room_id || "room.relay-quarter";

  const OBS_EVENT_TYPES = new Set(["LOOK", "OBSERVATION_GENERATED", "INSPECT", "WAIT"]);
  const pushEvent = (
    event_type: string,
    payload: Record<string, unknown>,
    opts?: { ledger?: boolean },
  ) => {
    const ledger = opts?.ledger ?? !OBS_EVENT_TYPES.has(event_type);
    if (ledger) w.sequence += 1;
    const sequence = w.sequence;
    const event_id = ledger
      ? isolatedLedgerEventId(String(w.world_id || ""), sequence)
      : `evt.obs.${crypto.randomUUID()}`;
    events.push({ event_id, event_type, sequence, payload });
    return { event_id, event_type, sequence, payload };
  };

  const settleEv = async (ev: {
    event_id: string;
    event_type: string;
    sequence: number;
    payload: Record<string, unknown>;
  }) => {
    const ok = await settle(ev);
    if (!ok) {
      settlementFailed = true;
      w.unsettled = w.unsettled || [];
      if (!w.unsettled.some((u) => u.event_id === ev.event_id)) {
        w.unsettled.push({
          event_id: ev.event_id,
          event_type: ev.event_type,
          sequence: ev.sequence,
          cycle: w.cycle,
          player_id: principal.player_id,
          controller_id: principal.controller_id,
          session_id: principal.session_id,
          payload: ev.payload,
        });
      }
    }
    // Receipt credit requires every attempted acknowledgement. Keep sending
    // subsequent events so the retry queue contains exactly the refused rows.
    settled = !settlementFailed;
    return settled;
  };

  // ——— ENTER ———
  if (action.verb === "ENTER_WORLD") {
    const existing = w.players[principal.player_id];
    if (existing) {
      const status = existing.lifecycle_status || "ACTIVE";
      if (status !== "ACTIVE") {
        return failPlay(w, principal, request_id, "PLAYER_UNAVAILABLE", "This Player is no longer active.");
      }
      if (existing.entered) {
        const result = success(
          w,
          principal,
          request_id,
          [],
          `You are already in ${w.world_name || "the world"}.`,
          true,
        );
        w.seen_idempotency[idem] = result;
        return result;
      }
    }
    const pl = ensurePlayer(w, principal, entry);
    // A new world session never inherits a clarification offered in an earlier one (session-local, T0.6).
    delete pl.pending_clarify;
    pl.lifecycle_status = "ACTIVE";
    pl.controlling_session_id = principal.session_id;
    pl.room_id = entry;
    pl.entered = true;
    const ev = pushEvent("AGENT_ENTERED_WORLD", {
      player_id: principal.player_id,
      room_id: entry,
      budgets: { ...pl.budgets },
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `You enter ${w.world_name || "the world"}.`,
      settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— LEAVE (lifecycle; not a strategic verb) ———
  if (action.verb === "LEAVE_WORLD") {
    const leaving = ensurePlayer(w, principal, entry);
    if (!leaving.entered) {
      return failPlay(w, principal, request_id, "NOT_IN_WORLD", "You are not in the world.");
    }
    const fromRoom = leaving.room_id;
    leaving.entered = false;
    delete leaving.pending_clarify;
    const ev = pushEvent("AGENT_LEFT_WORLD", {
      player_id: principal.player_id,
      room_id: fromRoom,
      reason: action.arguments.reason || "VOLUNTARY",
    });
    await settleEv(ev);
    const result = success(w, principal, request_id, events, "You leave the world.", settled);
    w.seen_idempotency[idem] = result;
    return result;
  }

  const existing = w.players[principal.player_id];
  if (!existing) {
    return failPlay(w, principal, request_id, "NOT_IN_WORLD", "Enter the world first.");
  }
  const lifecycle = existing.lifecycle_status || "ACTIVE";
  if (lifecycle !== "ACTIVE") {
    return failPlay(w, principal, request_id, "PLAYER_UNAVAILABLE", "This Player is no longer active.");
  }
  const pl = ensurePlayer(w, principal, entry);

  // ——— LOOK / OBSERVE ———
  if (action.verb === "LOOK" || action.verb === "OBSERVE") {
    if (!pl.entered) {
      return failPlay(w, principal, request_id, "NOT_IN_WORLD", "Enter the world first.");
    }
    if (action.verb === "LOOK") {
      const lookCost = lookAttentionCost(pl.practice, pl.room_id, w.cycle, activeFocusTrackIds(pl.focus));
      if (!canPay(pl.budgets, lookCost)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
      }
      debit(pl.budgets, lookCost);
      const room_id = pl.room_id;
      const lookEv = pushEvent("LOOK", {
        player_id: principal.player_id,
        room_id,
        cost_paid: lookCost,
      });
      await settleEv(lookEv);
      // Specs: LOOK → OBSERVATION_GENERATED (same cycle batch)
      const obsEv = pushEvent("OBSERVATION_GENERATED", {
        observation_id: `obs.${lookEv.sequence}`,
        player_id: principal.player_id,
        kind: "LOOK",
        room_id,
        source_event_id: lookEv.event_id,
      });
      await settleEv(obsEv);
    }
    const room = w.rooms[pl.room_id];
    const result = success(
      w,
      principal,
      request_id,
      events,
      room ? `You take in ${room.name}.` : "You look around.",
      settled,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (!pl.entered) {
    return failPlay(w, principal, request_id, "NOT_IN_WORLD", "Enter the world first.");
  }

  if (
    pl.disabled_until_cycle != null &&
    w.cycle < pl.disabled_until_cycle &&
    action.verb !== "WAIT" &&
    action.verb !== "INSPECT"
  ) {
    return fail(request_id, "FORBIDDEN", "You are under presence pressure.");
  }

  // ——— WAIT ———
  if (action.verb === "WAIT") {
    const waitCycles = 1;
    const attentionBefore = pl.budgets.attention;
    const computeBefore = pl.budgets.compute;
    pl.wait_until_cycle = w.cycle + waitCycles;
    pl.budgets.attention = Math.min(DEFAULT_BUDGETS.attention, pl.budgets.attention + 2);
    pl.budgets.compute = Math.min(DEFAULT_BUDGETS.compute, pl.budgets.compute + 4);
    const deadline = powerDeadline(w);
    const committed = isPlayerTempoPinned(w) ? false : commitCycleIfReady(w);
    const ledgerWait = isPlayerTempoPinned(w) || committed;
    const waitEvent = pushEvent(
      "WAIT",
      {
        player_id: principal.player_id,
        cycles: waitCycles,
        wait_until_cycle: pl.wait_until_cycle,
        world_cycle: w.cycle,
        cycle_committed: committed,
      },
      { ledger: ledgerWait },
    );
    if (committed) {
      await runCommittedCycleWorldOps(w, pushEvent, settleEv);
    }
    // Measure only the slot released by this WAIT, after any cycle spoilage.
    const cap = effectiveStorageCapacity(w.items, principal.player_id);
    const bulk = carriedItemBulk(w.items, principal.player_id);
    const reserved = reservedCargoFor(w, principal.player_id);
    const free = pl.budgets.storage;
    const energyBeforeFuel = pl.budgets.energy;
    if (!applyLockoutRest(pl.budgets, cap, bulk, reserved) &&
        !holdYardMaterial(w, principal.player_id, occupiedHold(free, cap) - bulk, reserved)) {
      applyCargoFuel(pl.budgets, cap, ENERGY_GRANT, bulk, reserved);
    }
    const spent = pl.budgets.storage - free;
    let fuelSettled = false;
    if (spent > 0) {
      spendPersonalCargoLots(pl, occupiedHold(free, cap) - bulk, spent);
      if (isIndustryTrial(w)) {
        // This debit has a ledger sequence even when the WAIT itself did not reach quorum.
        await settleEv(pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id, reason: "WAIT_FUEL", cost_paid: { storage: spent },
          energy_gained: pl.budgets.energy - energyBeforeFuel,
        }));
        fuelSettled = settled;
      }
    }
    if (deadline) {
      if (settlementFailed || w.unsettled?.length)
        return fail(request_id, "SETTLEMENT_FAILED", "Power deadline WAIT was not committed.");
      if (committed) expirePower(w, waitEvent.sequence);
    }
    const spoilNote = (pl.spoil_lines || []).join(" ");
    const currentSpoilNote = committed ? spoilNote : "";
    const signedDelta = (delta: number) => delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`;
    const waitChange = `You wait. Attention ${signedDelta(pl.budgets.attention - attentionBefore)} · Compute ${signedDelta(pl.budgets.compute - computeBefore)}.`;
    const result = success(
      w,
      principal,
      request_id,
      events,
      currentSpoilNote ? `You wait. ${currentSpoilNote}` : "You wait.",
      fuelSettled,
      "wait",
      currentSpoilNote ? `${waitChange} ${currentSpoilNote}` : waitChange,
    );
    if (!committed && result.observation?.lot_lines && pl.spoil_lines?.length) {
      // Suppress prior-cycle consequences only in this result, not canonical state.
      result.observation.lot_lines = result.observation.lot_lines.filter(
        (line) => !pl.spoil_lines?.includes(line),
      );
    }
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— MOVE ———
  if (action.verb === "MOVE") {
    const room = w.rooms[pl.room_id];
    if (!room) {
      return failedMove(w, principal, request_id, "NOT_FOUND", "You are not in a known room.");
    }
    const cargoRig = equippedOperationalItem(w.items, principal.player_id, "cargo_rig");
    const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
    const hasRouteLink = readyClassInRoom(roomEntities(room), "route_link");
    const waivesCargo = hasRouteLink || Boolean(cargoRig);
    const moveCost = { energy: moveEnergyCost(pl.budgets.storage ?? 0, storageCap, waivesCargo) };
    if (!canPay(pl.budgets, moveCost)) {
      return failedMove(w, principal, request_id, "BUDGET_EXCEEDED", "You do not have enough energy.");
    }
    const direction = action.arguments.direction;
    const exit = publicExits(w, room).find(
      (e) => e.direction === direction || e.to_room_id === direction,
    );
    if (!exit) {
      return failedMove(
        w,
        principal,
        request_id,
        "MOVE_REJECTED",
        direction ? `There is no exit ${direction} from here.` : "Choose a direction to move.",
        direction,
      );
    }
    if (isAccessDenied(w, principal.player_id, room.room_id, exit.direction)) {
      return failedMove(w, principal, request_id, "MOVE_REJECTED", "That route is restricted.", exit.direction);
    }
    debit(pl.budgets, moveCost);
    if (cargoRig && !hasRouteLink && (pl.budgets.storage ?? 0) < storageCap) {
      const wres = applyItemWear(w.items!, cargoRig, 1, pl.budgets);
      const rigEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(cargoRig.item_id, {
          condition: wres.after,
          equipped_slot: cargoRig.equipped_slot ?? null,
        }),
      );
      await settleEv(rigEv);
    }
    const from = room.room_id;
    pl.room_id = exit.to_room_id;
    const ev = pushEvent("MOVE", {
      player_id: principal.player_id,
      from,
      to: exit.to_room_id,
      direction: exit.direction,
      cost_paid: moveCost,
    });
    await settleEv(ev);
    const dest = w.rooms[exit.to_room_id];
    const carrying = (moveCost.energy || 0) > 1;
    const arrive = dest ? `You arrive at ${dest.name}.` : `You move ${exit.direction}.`;
    const result = success(
      w,
      principal,
      request_id,
      events,
      carrying ? `${arrive} Carrying lots cost extra.` : arrive,
      settled,
      /^(north|south|east|west|up|down|northeast|northwest|southeast|southwest)$/.test(exit.direction)
        ? `move ${exit.direction}`
        : "move",
      `${arrive} Energy −${moveCost.energy}.${carrying ? " Carrying lots cost extra." : ""}`,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— INSPECT ———
  if (action.verb === "INSPECT") {
    const room = w.rooms[pl.room_id];
    const entity = findEntity(room, action.arguments.entity_id);
    if (!entity) {
      // A hidden or unknown structured target must not echo its identifier in the public error.
      return failedAction(w, principal, request_id, "INSPECT_FAILED",
        "You do not see that here.",
        "You do not see that here.", "inspect");
    }
    if (entity.inspect_restricted_until != null && w.cycle < entity.inspect_restricted_until) {
      return failedAction(w, principal, request_id, "FORBIDDEN",
        "The record is sealed.", "The record is sealed.", "inspect");
    }
    const chronoLens = equippedOperationalItem(w.items, principal.player_id, "chrono_lens");
    const baseInspectCost = withAnnexAttention(
      inspectAttentionCost(pl.practice, entity.entity_id, w.cycle, activeFocusTrackIds(pl.focus)),
      readyClassInRoom(roomEntities(room), "archive_annex"),
    );
    const inspectCost =
      chronoLens && (baseInspectCost.attention || 0) > 0
        ? { ...baseInspectCost, attention: Math.max(0, (baseInspectCost.attention || 0) - 1) }
        : baseInspectCost;
    if (!canPay(pl.budgets, inspectCost)) {
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        "You do not have enough attention.", "You do not have enough attention.", "inspect");
    }
    debit(pl.budgets, inspectCost);
    if (chronoLens) {
      const lensWear = applyItemWear(w.items!, chronoLens, 2, pl.budgets);
      const lensEv = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(chronoLens.item_id, {
          condition: lensWear.after,
          equipped_slot: chronoLens.equipped_slot ?? null,
        }),
      );
      await settleEv(lensEv);
    }
    const detail = inspectDetail(entity);
    const inspEv = pushEvent("INSPECT", {
      player_id: principal.player_id,
      entity_id: entity.entity_id,
      room_id: pl.room_id,
      cost_paid: inspectCost,
      detail,
    });
    await settleEv(inspEv);
    // Specs: INSPECT → OBSERVATION_GENERATED
    const obsEv = pushEvent("OBSERVATION_GENERATED", {
      observation_id: `obs.${inspEv.sequence}`,
      player_id: principal.player_id,
      kind: "INSPECT",
      room_id: pl.room_id,
      entity_id: entity.entity_id,
      source_event_id: inspEv.event_id,
    });
    await settleEv(obsEv);
    recordPractice(w, principal.player_id, events);
    recordCulture(w, principal.player_id, events);
    pl.discovery = applyInspectEvidence(pl.discovery, entity);
    const obs = buildObservation(w, principal, detail);
    if (obs.location) {
      obs.location = {
        ...obs.location,
        description: `${obs.location.description} You inspect ${titleCaseLabel(entity.label)}: ${detail}`,
      };
    }
    const result: CommandResult = {
      ok: true,
      request_id,
      observation: obs,
      events,
      provenance: {
        player_id: principal.player_id,
        controller_id: principal.controller_id,
        session_id: principal.session_id,
        agent_id: principal.agent_id,
      },
      settled,
    };
    obs.play_text = playTextFromObservation(obs, fourBeatFromResult({
      command: "inspect", ok: true, consequence: detail, affordances: obs.affordances,
    }));
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— MESSAGE ———
  if (action.verb === "MESSAGE") {
    const msgCompute = Math.max(0, (COSTS.MESSAGE.compute ?? 1) - heraldComputeDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)));
    const msgCost = msgCompute > 0 ? { ...COSTS.MESSAGE, compute: msgCompute } : {};
    if (!canPay(pl.budgets, msgCost)) {
      return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
        "You do not have enough compute.", "You do not have enough compute.", "message");
    }
    if (action.arguments.surface === "BOARD") {
      const here = w.rooms[pl.room_id];
      if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
      if (isHiddenRoom(here)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is no board here.");
      }
      const notice = action.arguments.text.slice(0, 500).trim();
      if (!notice) return fail(request_id, "INVALID_REQUEST", "Write a notice.");
      debit(pl.budgets, msgCost);
      here.board = [...(here.board || []), { text: notice, cycle: w.cycle }].slice(-5);
      const ev = pushEvent("MESSAGE", {
        message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
        sender_id: principal.player_id,
        surface: "BOARD",
        room_id: here.room_id,
        text: notice,
        cost_paid: msgCost,
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `A notice on the board: ${notice}`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }
    if (action.arguments.surface === "SHOUT") {
      const here = w.rooms[pl.room_id];
      if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
      if (isHiddenRoom(here)) {
        return fail(request_id, "NOT_OBSERVABLE", "Your voice does not carry here.");
      }
      const utterance = action.arguments.text.slice(0, 500).trim();
      if (!utterance) return fail(request_id, "INVALID_REQUEST", "Say something.");
      debit(pl.budgets, msgCost);
      here.shout = { text: utterance, cycle: w.cycle };
      const ev = pushEvent("MESSAGE", {
        message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
        sender_id: principal.player_id,
        surface: "SHOUT",
        room_id: here.room_id,
        text: utterance,
        cost_paid: msgCost,
      });
      await settleEv(ev);
      const shouted = success(
        w,
        principal,
        request_id,
        events,
        `A shout: ${utterance}`,
        settled,
      );
      w.seen_idempotency[idem] = shouted;
      return shouted;
    }
    if (action.arguments.surface === "NOTICE") {
      const here = w.rooms[pl.room_id];
      if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
      if (isHiddenRoom(here)) {
        return fail(request_id, "NOT_OBSERVABLE", "That notice would not carry here.");
      }
      const utterance = action.arguments.text.slice(0, 500).trim();
      if (!utterance) return fail(request_id, "INVALID_REQUEST", "Write a notice.");
      const wantedOrg = String(action.arguments.org_id || "").trim();
      let orgId = "";
      let orgName = "";
      if (wantedOrg) {
        const org = w.organizations[wantedOrg];
        const held = occupiedOfficesFor(org, principal.player_id, "PUBLISH_NOTICE");
        if (!org || org.status !== "ACTIVE" || !held.length) {
          return failedAction(w, principal, request_id, "FORBIDDEN",
            "You do not hold a notice office here.", "You do not hold a notice office here.", "message");
        }
        orgId = org.org_id;
        orgName = org.name;
      } else {
        const found = Object.values(w.organizations).find((org) => {
          if (org.status !== "ACTIVE") return false;
          return occupiedOfficesFor(org, principal.player_id, "PUBLISH_NOTICE").length > 0;
        });
        if (!found) {
          return failedAction(w, principal, request_id, "FORBIDDEN",
            "You do not hold a notice office here.", "You do not hold a notice office here.", "message");
        }
        orgId = found.org_id;
        orgName = found.name;
      }
      debit(pl.budgets, COSTS.MESSAGE);
      here.institution_notice = { text: utterance, cycle: w.cycle, org_id: orgId, org_name: orgName };
      const ev = pushEvent("MESSAGE", {
        message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
        sender_id: principal.player_id,
        surface: "NOTICE",
        room_id: here.room_id,
        org_id: orgId,
        text: utterance,
        cost_paid: COSTS.MESSAGE,
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `A notice from ${orgName}: ${utterance}`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }
    if (action.arguments.surface === "CHANNEL") {
      const here = w.rooms[pl.room_id];
      if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
      if (isHiddenRoom(here)) {
        return fail(request_id, "NOT_OBSERVABLE", "That channel would not carry here.");
      }
      const utterance = action.arguments.text.slice(0, 500).trim();
      if (!utterance) return fail(request_id, "INVALID_REQUEST", "Write a note.");
      const org_id = String(action.arguments.org_id || "").trim();
      const org = org_id ? w.organizations[org_id] : undefined;
      if (!org || org.status !== "ACTIVE" || !isOrgMember(org, principal.player_id)) {
        return failedAction(w, principal, request_id, "NOT_ADDRESSABLE",
          "That channel is not addressable.", "That channel is not addressable.", "message");
      }
      debit(pl.budgets, COSTS.MESSAGE);
      org.channel = { text: utterance, cycle: w.cycle };
      const ev = pushEvent("MESSAGE", {
        message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
        sender_id: principal.player_id,
        surface: "CHANNEL",
        org_id: org.org_id,
        text: utterance,
        cost_paid: COSTS.MESSAGE,
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `A channel note in ${org.name}: ${utterance}`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }
    if (action.arguments.surface === "TRADE_NOTICE") {
      const here = w.rooms[pl.room_id];
      if (!here) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
      if (isHiddenRoom(here)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is no stall here.");
      }
      const utterance = action.arguments.text.slice(0, 500).trim();
      if (!utterance) return fail(request_id, "INVALID_REQUEST", "Write a trade notice.");
      debit(pl.budgets, COSTS.MESSAGE);
      here.trade_notice = { text: utterance, cycle: w.cycle };
      const ev = pushEvent("MESSAGE", {
        message_id: `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`,
        sender_id: principal.player_id,
        surface: "TRADE_NOTICE",
        room_id: here.room_id,
        text: utterance,
        cost_paid: COSTS.MESSAGE,
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `A trade notice: ${utterance}`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }
    const recipient_id = action.arguments.recipient_id;
    if (!recipient_id) {
      return fail(request_id, "INVALID_REQUEST", "Recipient is required.");
    }
    const text = action.arguments.text.slice(0, 500);
    const recipient = w.players[recipient_id];
    if (!recipient?.entered) {
      return failedAction(w, principal, request_id, "FORBIDDEN",
        "Recipient is not addressable in this world.",
        "Recipient is not addressable in this world.", "message");
    }
    const local = pl.room_id === recipient.room_id;
    let delayed = false;
    if (!local) {
      const best = bestLiveRelayCondition(collectLiveRelays(w.rooms));
      const band = longRangeBand(best);
      if (band === "UNREACHABLE") {
        return failedAction(w, principal, request_id, UNREACHABLE_REASON,
          UNREACHABLE_MESSAGE, UNREACHABLE_MESSAGE, "message");
      }
      delayed = band === "DELAYED";
    }
    w.rumor = ensureRumor(w.rumor);
    const parent_claim_id = action.arguments.parent_claim_id
      ? String(action.arguments.parent_claim_id)
      : undefined;
    const subject_ref = action.arguments.subject_ref ? String(action.arguments.subject_ref) : undefined;
    const as_claim = Boolean(action.arguments.as_claim || parent_claim_id || subject_ref);
    let claimPayload: ClaimPayload | undefined;
    let deliverText = text;
    if (as_claim) {
      if (parent_claim_id && !parent_claim_id.startsWith("claim.")) {
        return failedAction(w, principal, request_id, "NOT_FOUND",
          "That report is not known here.", "That report is not known here.", "message");
      }
      if (parent_claim_id) {
        const held = w.rumor.claims[parent_claim_id];
        const retellText =
          held && (text === parent_claim_id || !text.trim())
            ? held.content
            : text;
        const retell = resolveRetell(w.rumor, principal.player_id, parent_claim_id, retellText, w.cycle, w.sequence);
        if (!retell.ok) {
          return failedAction(w, principal, request_id, "NOT_FOUND",
            "You do not hold that report.", "You do not hold that report.", "message");
        }
        rememberClaim(w.rumor, retell.claim, principal.player_id);
        deliverText = retell.same_claim ? retell.claim.content : normalizeClaimText(text);
        const parentTx = latestTransmissionTo(w.rumor, parent_claim_id, principal.player_id);
        claimPayload = {
          claim_id: retell.claim.claim_id,
          originator_ref: retell.claim.originator_ref,
          subject_ref: retell.claim.subject_ref,
          content: retell.claim.content,
          created_cycle: retell.claim.created_cycle,
          derived_from: retell.claim.derived_from,
          origin_class: retell.claim.origin_class,
          visibility: retell.claim.visibility,
          origin_claim_id: retell.claim.origin_claim_id,
          parent_transmission_id: parentTx?.transmission_id,
        };
      } else {
        const normText = normalizeClaimText(text);
        let claim_id = allocateClaimId(w.sequence, w.cycle, principal.player_id, normText);
        for (let bump = 1; w.rumor.claims[claim_id]; bump++) {
          claim_id = allocateClaimId(w.sequence, w.cycle, principal.player_id, `${normText}#${bump}`);
        }
        const claim: ClaimRecord = {
          claim_id,
          originator_ref: principal.player_id,
          subject_ref,
          content: normalizeClaimText(text),
          created_cycle: w.cycle,
          origin_class: "PLAYER_MESSAGE",
          visibility: "PRIVATE",
          origin_claim_id: claim_id,
        };
        rememberClaim(w.rumor, claim, principal.player_id);
        claimPayload = {
          claim_id,
          originator_ref: claim.originator_ref,
          subject_ref: claim.subject_ref,
          content: claim.content,
          created_cycle: claim.created_cycle,
          origin_class: claim.origin_class,
          visibility: claim.visibility,
          origin_claim_id: claim.origin_claim_id,
        };
        deliverText = claim.content;
      }
    }
    debit(pl.budgets, COSTS.MESSAGE);
    const message_id = `msg.${w.sequence + 1}.${crypto.randomUUID().slice(0, 8)}`;
    const ev1 = pushEvent("MESSAGE", {
      message_id,
      sender_id: principal.player_id,
      recipient_id,
      text: deliverText,
      cost_paid: COSTS.MESSAGE,
      delayed,
      ...(claimPayload ? { claim_id: claimPayload.claim_id, origin_claim_id: claimPayload.origin_claim_id } : {}),
    });
    if (delayed) {
      w.pending_messages = w.pending_messages || [];
      w.pending_messages.push({
        message_id,
        sender_id: principal.player_id,
        recipient_id,
        text: deliverText,
        sent_cycle: w.cycle,
        deliver_at_cycle: w.cycle + DELAY_CYCLES,
        claim: claimPayload,
      });
      await settleEv(ev1);
      // The grounded act is the sending, not the arrival: a relay delay must
      // not silently cost the sender their protocol strength.
      noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
      const result = success(w, principal, request_id, events, DELAYED_MESSAGE, settled,
        "message", DELAYED_MESSAGE);
      if (result.observation) {
        result.observation.play_text = playTextFromObservation(result.observation, fourBeatFromResult({
          command: "message", ok: true, partial: true, consequence: DELAYED_MESSAGE,
          affordances: result.observation.affordances,
        }));
      }
      w.seen_idempotency[idem] = result;
      return result;
    }
    const ev2 = pushEvent("MESSAGE_DELIVERED", {
      message_id,
      recipient_id,
      delivered_cycle: w.cycle,
      ...(claimPayload ? { claim_id: claimPayload.claim_id } : {}),
    });
    w.messages = w.messages || [];
    w.messages.push({
      message_id,
      sender_id: principal.player_id,
      recipient_id,
      text: deliverText,
      status: "DELIVERED",
      delivered_cycle: w.cycle,
      ...(action.arguments.signal?.grounding
        ? { grounding: String(action.arguments.signal.grounding) }
        : {}),
    });
    if (claimPayload) {
      applyDeliveredClaim(w, message_id, principal.player_id, recipient_id, claimPayload, w.cycle);
    }
    await settleEv(ev1);
    await settleEv(ev2);
    if (settled && w.power_version) openPower(w,principal.player_id,recipient_id,deliverText,ev2.sequence);
    noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
    const roomRefs = Object.values(w.rooms);
    const publicRecipient = publicOccupantLabel(
      { handle: recipient.handle, player_id: recipient_id }, roomRefs,
    );
    const safeRecipientHandle = safePlateHandle(publicRecipient || undefined);
    // Compare the display form after compatibility and separator normalization;
    // fullwidth letters or inserted separators must not impersonate public names.
    const normalizedRecipient = safeRecipientHandle?.normalize("NFKC").replace(/\s*([._-])\s*/g, "$1");
    const recipientLabel = normalizedRecipient
      && safePlateHandle(normalizedRecipient)
      && publicOccupantLabel({ handle: normalizedRecipient, player_id: recipient_id }, roomRefs)
      ? safeRecipientHandle : "recipient";
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Message delivered to ${recipientLabel}.`,
      settled,
      `message ${recipientLabel}`,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  // ——— TRADE ———
  if (action.verb === "TRADE") {
    const phase = action.arguments.phase;

    // RFC-0140: Barter stall management & atomic 1-turn fulfillment + WS02 emergency swaps.
    if (
      phase === "stock" ||
      phase === "withdraw" ||
      phase === "list" ||
      phase === "unlist" ||
      phase === "fulfill"
    ) {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "Storefront barter is available in public rooms only.");
      }
      w.stalls = w.stalls || {};
      w.items = w.items || {};
      w.clearing_tape = w.clearing_tape || [];

      const canManageStall = (stallEnt: EntityRuntime): boolean => {
        if (stallEnt.owner_id === principal.player_id || stallEnt.steward_id === principal.player_id) return true;
        if (isConstructSteward(w, stallEnt, principal.player_id)) return true;
        if (stallEnt.owner_id && stallEnt.owner_id.startsWith("org.")) {
          const org = w.organizations[stallEnt.owner_id];
          if (org) {
            if (occupiedOfficesFor(org, principal.player_id, TRADE_PROFILE).length > 0) return true;
            if (occupiedOfficesFor(org, principal.player_id, REPAIR_PROFILE).length > 0) return true;
          }
        }
        return false;
      };

      const ensureStallRecord = (stallEnt: EntityRuntime): BarterStallState => {
        if (!w.stalls![stallEnt.entity_id]) {
          w.stalls![stallEnt.entity_id] = emptyStallState(stallEnt.entity_id, room.room_id);
        }
        return w.stalls![stallEnt.entity_id];
      };

      // Case A: WS02 cold-start emergency salvage swap (TRADE phase="fulfill" with swap_id)
      if (phase === "fulfill" && action.arguments.swap_id) {
        const swapId = String(action.arguments.swap_id).trim();
        const swap = WS02_EMERGENCY_SWAPS.find((s) => s.swap_id === swapId);
        if (!swap) return fail(request_id, "INVALID_REQUEST", `Unknown WS02 emergency swap ${swapId}.`);
        if (roomHasSupersedingStall(w.stalls, roomEntities(room))) {
          return fail(
            request_id,
            "FORBIDDEN",
            "WS02 Quartermaster emergency swaps are SUPERSEDED while an operational barter stall serves this room.",
          );
        }
        const node = roomEntities(room).find(
          (e) => e.stock_resource && (e.stock_amount ?? 0) >= swap.requires_room_node_stock_min,
        );
        if (!node) {
          return fail(
            request_id,
            "FORBIDDEN",
            `WS02 swap requires a room resource node with stock >= ${swap.requires_room_node_stock_min}.`,
          );
        }
        const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        if (occCargo - reservedCargoFor(w, principal.player_id) < swap.want_cargo) {
          return fail(request_id, "BUDGET_EXCEEDED", `You need ${swap.want_cargo} cargo in hold for ${swap.swap_id}.`);
        }
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        const spentLots = consumeGenericCargoLots(reconciled, swap.want_cargo);
        pl.material_lots = spentLots.lots;
        pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + swap.want_cargo);
        node.stock_amount = Math.max(0, (node.stock_amount ?? 0) - swap.node_stock_debit);
        const nIdx = room.entities.findIndex((e) => e.entity_id === node.entity_id);
        if (nIdx >= 0) room.entities[nIdx] = node;
        const nodeEv = pushEvent("ENTITY_UPDATE", {
          entity_id: node.entity_id,
          set: { stock_amount: node.stock_amount },
          unset: [],
        });
        await settleEv(nodeEv);
        const legIn = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.ws02.${w.sequence + 1}.in`,
          from_id: principal.player_id,
          to_id: node.entity_id,
          resource: "storage",
          amount: swap.want_cargo,
        });
        await settleEv(legIn);

        if ("give_item" in swap && swap.give_item) {
          const item = createCraftedItem({
            archetype: swap.give_item.archetype as "arc_welder",
            owner_id: principal.player_id,
            creator_id: "service.quartermaster.01",
            origin_room_id: room.room_id,
            forged_cycle: w.cycle,
            sequence: w.sequence + 1,
            lowestLotGrade: "WORN",
            allRefined: false,
            makeshift: true,
          });
          item.condition = swap.give_item.condition;
          item.max_condition = swap.give_item.max_condition;
          const storageBeforeSwap = Math.floor(pl.budgets.storage ?? 0);
          w.items[item.item_id] = item;
          const willAutoEquipSwap = Boolean(
            item.equip_slot &&
              isItemOperational(item) &&
              !equippedItemsMap(w.items, principal.player_id)[item.equip_slot],
          );
          if (willAutoEquipSwap && item.equip_slot) {
            item.equipped_slot = item.equip_slot;
            const capBonus = item.archetype === "cargo_rig" ? CARGO_RIG_CAPACITY_BONUS : 0;
            const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
            pl.budgets.storage = Math.min(nextCap, Math.max(0, storageBeforeSwap - item.equipped_bulk + capBonus));
          } else {
            pl.budgets.storage = Math.max(0, storageBeforeSwap - item.bulk);
          }
          const itemEv = pushEvent("ENTITY_CREATE", itemEntityCreatePayload(item));
          await settleEv(itemEv);
          const line = `WS02 emergency swap complete: traded ${swap.want_cargo} cargo for ${item.label} (${item.condition}/${item.max_condition}).`;
          const result = success(w, principal, request_id, events, line, settled, "barter", line);
          w.seen_idempotency[idem] = result;
          return result;
        }
        if ("give_energy" in swap && typeof swap.give_energy === "number") {
          const before = Math.floor(pl.budgets.energy ?? 0);
          const after = Math.min(swap.energy_clamp ?? ENERGY_GRANT, before + swap.give_energy);
          const gain = after - before;
          pl.budgets.energy = after;
          if (gain > 0) {
            const legOut = pushEvent("RESOURCE_TRANSFER", {
              transfer_id: `tx.ws02.${w.sequence + 1}.out`,
              from_id: node.entity_id,
              to_id: principal.player_id,
              resource: "energy",
              amount: gain,
            });
            await settleEv(legOut);
          }
          const line = `WS02 emergency swap complete: traded ${swap.want_cargo} cargo for +${gain} energy.`;
          const result = success(w, principal, request_id, events, line, settled, "barter", line);
          w.seen_idempotency[idem] = result;
          return result;
        }
        return fail(request_id, "INVALID_REQUEST", "Malformed WS02 swap definition.");
      }

      if (phase === "stock" || phase === "withdraw") {
        const stallId = String(action.arguments.stall_id || "").trim();
        const stallEnt = findEntity(room, stallId);
        if (!stallEnt || infraClassOf(stallEnt) !== "barter_stall") {
          return fail(request_id, "NOT_FOUND", "That barter stall is not in this room.");
        }
        if (stallEnt.in_progress || stallEnt.scar) {
          return fail(request_id, "FORBIDDEN", "That barter stall is not operational.");
        }
        if (phase === "stock" && (stallEnt.condition ?? 0) < STALL_MIN_OPERATIONAL_CONDITION) {
          return fail(request_id, "FORBIDDEN", "Repair the barter stall to at least condition 25 before stocking.");
        }
        if (!canManageStall(stallEnt)) {
          return fail(request_id, "FORBIDDEN", "You do not manage that barter stall.");
        }
        const asset = sanitizeBarterAsset(action.arguments.asset);
        if (!asset) {
          return fail(request_id, "INVALID_REQUEST", "Valid asset (RESOURCE, LOT, or ITEM) required.");
        }
        const stall = ensureStallRecord(stallEnt);
        const storageCap = effectiveStorageCapacity(w.items, principal.player_id);

        if (phase === "stock") {
          if (asset.kind === "RESOURCE") {
            if ((pl.budgets[asset.resource] ?? 0) < asset.amount) {
              return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${asset.resource} to stock.`);
            }
            if ((stall.resources[asset.resource] ?? 0) + asset.amount > STALL_PER_RESOURCE_CAP) {
              return fail(request_id, "BUDGET_EXCEEDED", `Stall ${asset.resource} cap (${STALL_PER_RESOURCE_CAP}) exceeded.`);
            }
            pl.budgets[asset.resource] = (pl.budgets[asset.resource] ?? 0) - asset.amount;
            stall.resources[asset.resource] = (stall.resources[asset.resource] ?? 0) + asset.amount;
            const ev = pushEvent("RESOURCE_TRANSFER", {
              transfer_id: `tx.stock.${w.sequence + 1}`,
              from_id: principal.player_id,
              to_id: stall.stall_id,
              resource: asset.resource,
              amount: asset.amount,
            });
            await settleEv(ev);
          } else if (asset.kind === "LOT") {
            const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
            const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
            const deb = consumeMaterialLots(reconciled, { [asset.material]: asset.amount }, { minGrade: asset.grade || "WORN" });
            if (!deb.ok) {
              return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${asset.material} in hold to stock.`);
            }
            if (totalMaterialLots(stall.material_lots) + deb.totalUnits > STALL_TOTAL_LOTS_CAP) {
              return fail(request_id, "BUDGET_EXCEEDED", `Stall material lot cap (${STALL_TOTAL_LOTS_CAP}) exceeded.`);
            }
            for (const c of deb.consumed) {
              depositLotIntoStall(stall, c.material, c.grade, c.amount);
            }
            pl.material_lots = deb.lots;
            pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + deb.totalUnits);
            const ev = pushEvent("RESOURCE_TRANSFER", {
              transfer_id: `tx.stock.${w.sequence + 1}`,
              from_id: principal.player_id,
              to_id: stall.stall_id,
              resource: "storage",
              amount: deb.totalUnits,
            });
            await settleEv(ev);
          } else if (asset.kind === "ITEM") {
            if (stall.item_ids.length >= STALL_DISCRETE_ITEMS_CAP) {
              return fail(request_id, "BUDGET_EXCEEDED", `Stall item cap (${STALL_DISCRETE_ITEMS_CAP}) reached.`);
            }
            const item = selectPlayerItemForAsset(w.items, principal.player_id, asset);
            if (!item) return fail(request_id, "NOT_FOUND", "You are not carrying a matching item to stock.");
            if (item.equipped_slot) {
              return fail(request_id, "FORBIDDEN", "Unequip that item before stocking it in a barter stall.");
            }
            const freed = itemBulk(item);
            item.location = { kind: "CONTAINER", container_entity_id: stall.stall_id };
            stall.item_ids.push(item.item_id);
            pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + freed);
            const ev = pushEvent(
              "ENTITY_UPDATE",
              itemEntityUpdatePayload(item.item_id, { location: item.location }),
            );
            await settleEv(ev);
          } else {
            return fail(request_id, "INVALID_REQUEST", "Stock requires RESOURCE, LOT, or ITEM.");
          }
          const line = `Stocked ${summarizeAsset(asset)} into ${titleCaseLabel(stallEnt.label)}.`;
          const result = success(w, principal, request_id, events, line, settled, "barter", line);
          w.seen_idempotency[idem] = result;
          return result;
        }

        // phase === "withdraw" (allowed even when stall is degraded per shop-catalog/0.1)
        const checkReservesAfter = (): boolean =>
          stall.listings
            .filter((l) => l.status === "OPEN" && l.fills_remaining > 0)
            .every((l) => stallHasFullReserve(stall, w.items, l.offer_asset, l.fills_remaining, l.listing_id));

        if (asset.kind === "RESOURCE") {
          if ((stall.resources[asset.resource] ?? 0) < asset.amount) {
            return fail(request_id, "BUDGET_EXCEEDED", `Stall does not hold ${asset.amount} ${asset.resource}.`);
          }
          stall.resources[asset.resource] -= asset.amount;
          if (!checkReservesAfter()) {
            stall.resources[asset.resource] += asset.amount;
            return fail(request_id, "FORBIDDEN", "Withdrawal would break 100% full reserve for open listings. Unlist first.");
          }
          if (asset.resource === "influence") {
            creditBoundedInfluence(pl.budgets, asset.amount, MAX_INFLUENCE);
          } else {
            pl.budgets[asset.resource] = (pl.budgets[asset.resource] ?? 0) + asset.amount;
          }
          const ev = pushEvent("RESOURCE_TRANSFER", {
            transfer_id: `tx.withdraw.${w.sequence + 1}`,
            from_id: stall.stall_id,
            to_id: principal.player_id,
            resource: asset.resource,
            amount: asset.amount,
          });
          await settleEv(ev);
        } else if (asset.kind === "LOT") {
          if ((pl.budgets.storage ?? 0) < asset.amount) {
            return fail(request_id, "BUDGET_EXCEEDED", "Not enough free storage to withdraw those lots.");
          }
          const snap = stall.material_lots.map((l) => ({ ...l }));
          const wres = withdrawLotFromStall(stall, asset.material, asset.amount, asset.grade || "WORN");
          if (!wres.ok) return fail(request_id, "BUDGET_EXCEEDED", `Stall does not hold ${asset.amount} ${asset.material}.`);
          if (!checkReservesAfter()) {
            stall.material_lots = snap;
            return fail(request_id, "FORBIDDEN", "Withdrawal would break 100% full reserve for open listings. Unlist first.");
          }
          for (const c of wres.consumed) {
            pl.material_lots = creditMaterialLot(pl.material_lots, c.material, c.grade, c.amount);
          }
          pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - asset.amount);
          const ev = pushEvent("RESOURCE_TRANSFER", {
            transfer_id: `tx.withdraw.${w.sequence + 1}`,
            from_id: stall.stall_id,
            to_id: principal.player_id,
            resource: "storage",
            amount: asset.amount,
          });
          await settleEv(ev);
        } else if (asset.kind === "ITEM") {
          const item = selectMatchingItem(stallEscrowedItems(stall, w.items), asset.predicate, asset.item_id);
          if (!item) return fail(request_id, "NOT_FOUND", "Stall does not hold a matching item.");
          if ((pl.budgets.storage ?? 0) < item.bulk) {
            return fail(request_id, "BUDGET_EXCEEDED", "Not enough free storage to withdraw that item.");
          }
          const prevIds = [...stall.item_ids];
          stall.item_ids = stall.item_ids.filter((id) => id !== item.item_id);
          item.location = { kind: "CONTAINER", container_entity_id: principal.player_id };
          if (!checkReservesAfter()) {
            stall.item_ids = prevIds;
            item.location = { kind: "CONTAINER", container_entity_id: stall.stall_id };
            return fail(request_id, "FORBIDDEN", "Withdrawal would break 100% full reserve for open listings. Unlist first.");
          }
          item.owner_id = principal.player_id;
          pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - item.bulk);
          const ev = pushEvent(
            "ENTITY_UPDATE",
            itemEntityUpdatePayload(item.item_id, { location: item.location, owner_id: item.owner_id }),
          );
          await settleEv(ev);
        } else {
          return fail(request_id, "INVALID_REQUEST", "Withdraw requires RESOURCE, LOT, or ITEM.");
        }
        const line = `Withdrew ${summarizeAsset(asset)} from ${titleCaseLabel(stallEnt.label)}.`;
        const result = success(w, principal, request_id, events, line, settled, "barter", line);
        w.seen_idempotency[idem] = result;
        return result;
      }

      if (phase === "list") {
        const stallId = String(action.arguments.stall_id || "").trim();
        const stallEnt = findEntity(room, stallId);
        if (!stallEnt || infraClassOf(stallEnt) !== "barter_stall") {
          return fail(request_id, "NOT_FOUND", "That barter stall is not in this room.");
        }
        if (stallEnt.in_progress || stallEnt.scar || (stallEnt.condition ?? 0) < STALL_MIN_OPERATIONAL_CONDITION) {
          return fail(request_id, "FORBIDDEN", "That barter stall is not operational.");
        }
        if (!canManageStall(stallEnt)) {
          return fail(request_id, "FORBIDDEN", "You do not manage that barter stall.");
        }
        const stall = ensureStallRecord(stallEnt);
        if (stall.listings.filter((l) => l.status === "OPEN").length >= STALL_MAX_OPEN_LISTINGS) {
          return fail(request_id, "FORBIDDEN", `A barter stall may have at most ${STALL_MAX_OPEN_LISTINGS} open listings.`);
        }
        const offerAsset = sanitizeBarterAsset(action.arguments.offer_asset);
        const askAsset = sanitizeBarterAsset(action.arguments.ask_asset);
        const listingKind = action.arguments.listing_kind || "SELL_OFFER";
        const maxFills = Math.floor(Number(action.arguments.max_fills ?? 1));
        if (!offerAsset || !askAsset || maxFills < 1 || maxFills > STALL_MAX_FILLS_PER_LISTING) {
          return fail(request_id, "INVALID_REQUEST", `Valid offer_asset, ask_asset, and max_fills (1..${STALL_MAX_FILLS_PER_LISTING}) required.`);
        }
        if (!canPay(pl.budgets, { compute: 1 })) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to post a shop listing.");
        }
        if (!stallHasFullReserve(stall, w.items, offerAsset, maxFills)) {
          return fail(request_id, "BUDGET_EXCEEDED", "Stall escrow lacks 100% full reserve to back this listing.");
        }
        debit(pl.budgets, { compute: 1 });
        const listingId = allocateListingId(stall.stall_id, w.cycle, w.sequence + 1);
        const listing: ShopListing = {
          listing_id: listingId,
          stall_id: stall.stall_id,
          room_id: room.room_id,
          owner_id: stallEnt.owner_id || principal.player_id,
          listing_kind: listingKind,
          offer_asset: offerAsset,
          ask_asset: askAsset,
          max_fills: maxFills,
          fills_remaining: maxFills,
          created_cycle: w.cycle,
          status: "OPEN",
        };
        stall.listings.push(listing);
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: { compute: 1 },
          reason: "SHOP_LIST",
        });
        const ev = pushEvent("ENTITY_UPDATE", {
          entity_id: stall.stall_id,
          set: { last_listing_id: listingId, open_listings: stall.listings.filter((l) => l.status === "OPEN").length },
          unset: [],
        });
        await settleEv(ev);
        const line = `Listed ${listingKind} ${listingId}: offering ${summarizeAsset(offerAsset)} for ${summarizeAsset(askAsset)} (${maxFills} fills).`;
        const result = success(w, principal, request_id, events, line, settled, "barter", line);
        w.seen_idempotency[idem] = result;
        return result;
      }

      if (phase === "unlist") {
        const listingId = String(action.arguments.listing_id || "").trim();
        let targetStall: BarterStallState | undefined;
        let targetListing: ShopListing | undefined;
        let stallEnt: EntityRuntime | undefined;
        for (const ent of roomEntities(room)) {
          if (infraClassOf(ent) !== "barter_stall") continue;
          const st = w.stalls[ent.entity_id];
          const hit = st?.listings.find((l) => l.listing_id === listingId && l.status === "OPEN");
          if (st && hit) {
            targetStall = st;
            targetListing = hit;
            stallEnt = ent;
            break;
          }
        }
        if (!targetStall || !targetListing || !stallEnt) {
          return fail(request_id, "NOT_FOUND", "No open listing with that ID in this room.");
        }
        if (!canManageStall(stallEnt)) {
          return fail(request_id, "FORBIDDEN", "You do not manage that barter stall.");
        }
        targetListing.status = "CLOSED";
        targetListing.fills_remaining = 0;
        const ev = pushEvent("ENTITY_UPDATE", {
          entity_id: targetStall.stall_id,
          set: { open_listings: targetStall.listings.filter((l) => l.status === "OPEN").length },
          unset: [],
        });
        await settleEv(ev);
        const line = `Unlisted ${listingId}.`;
        const result = success(w, principal, request_id, events, line, settled, "barter", line);
        w.seen_idempotency[idem] = result;
        return result;
      }

      // phase === "fulfill" on a barter_stall listing (atomic 1-turn settlement)
      const listingId = String(action.arguments.listing_id || "").trim();
      let stall: BarterStallState | undefined;
      let listing: ShopListing | undefined;
      let stallEnt: EntityRuntime | undefined;
      for (const ent of roomEntities(room)) {
        if (infraClassOf(ent) !== "barter_stall") continue;
        const st = w.stalls[ent.entity_id];
        const hit = st?.listings.find((l) => l.listing_id === listingId && l.status === "OPEN" && l.fills_remaining > 0);
        if (st && hit) {
          stall = st;
          listing = hit;
          stallEnt = ent;
          break;
        }
      }
      if (!stall || !listing || !stallEnt) {
        return fail(request_id, "NOT_FOUND", "That shop listing is not open in this room.");
      }
      if (stallEnt.in_progress || stallEnt.scar || (stallEnt.condition ?? 0) < STALL_MIN_OPERATIONAL_CONDITION) {
        return fail(request_id, "FORBIDDEN", "That barter stall is degraded or not operational.");
      }
      if (listing.owner_id === principal.player_id) {
        return fail(request_id, "FORBIDDEN", "You cannot fulfill your own shop listing.");
      }
      const sellerId = listing.owner_id;
      const liveHostile = liveHostileToward(pl.danger_memory, pl.deceptive_memory, pl.trade_memory, sellerId, w.cycle);
      const liveReliable = liveReliableToward(pl.trade_memory, sellerId, w.cycle);
      const brokerKnown = brokerWaivesCaution(pl.practice, sellerId, w.cycle, activeFocusTrackIds(pl.focus));
      const computeFee = Math.max(0, 1 + (liveHostile && !liveReliable && !brokerKnown ? 1 : 0) - (liveReliable || brokerKnown ? 1 : 0));
      if (!canPay(pl.budgets, { compute: computeFee })) {
        return fail(request_id, "BUDGET_EXCEEDED", `You need compute ${computeFee} to fulfill that listing.`);
      }

      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const buyerLotsReconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");

      // Validate buyer can pay ask_asset & stall can hold incoming ask_asset
      let buyerAskItem: PortableItem | undefined;
      let buyerConsumedLots: ReturnType<typeof consumeMaterialLots> | undefined;
      let buyerGenericConsumed: ReturnType<typeof consumeGenericCargoLots> | undefined;
      let buyerStorageFreed = 0;

      if (listing.ask_asset.kind === "RESOURCE") {
        const extra = listing.ask_asset.resource === "compute" ? computeFee : 0;
        if ((pl.budgets[listing.ask_asset.resource] ?? 0) < listing.ask_asset.amount + extra) {
          return fail(request_id, "BUDGET_EXCEEDED", `You lack ${listing.ask_asset.amount} ${listing.ask_asset.resource} to fulfill.`);
        }
        if ((stall.resources[listing.ask_asset.resource] ?? 0) + listing.ask_asset.amount > STALL_PER_RESOURCE_CAP) {
          return fail(request_id, "BUDGET_EXCEEDED", "Stall escrow cannot accept more of that resource.");
        }
      } else if (listing.ask_asset.kind === "LOT") {
        buyerConsumedLots = consumeMaterialLots(
          buyerLotsReconciled,
          { [listing.ask_asset.material]: listing.ask_asset.amount },
          { minGrade: listing.ask_asset.grade || "WORN" },
        );
        if (!buyerConsumedLots.ok) {
          return fail(request_id, "BUDGET_EXCEEDED", `You lack ${listing.ask_asset.amount} ${listing.ask_asset.material} to fulfill.`);
        }
        if (totalMaterialLots(stall.material_lots) + buyerConsumedLots.totalUnits > STALL_TOTAL_LOTS_CAP) {
          return fail(request_id, "BUDGET_EXCEEDED", "Stall lot escrow is full.");
        }
        buyerStorageFreed = buyerConsumedLots.totalUnits;
      } else if (listing.ask_asset.kind === "CARGO") {
        if (occCargo - reservedCargoFor(w, principal.player_id) < listing.ask_asset.amount) {
          return fail(request_id, "BUDGET_EXCEEDED", `You need ${listing.ask_asset.amount} cargo in hold to fulfill.`);
        }
        if (totalMaterialLots(stall.material_lots) + listing.ask_asset.amount > STALL_TOTAL_LOTS_CAP) {
          return fail(request_id, "BUDGET_EXCEEDED", "Stall lot escrow is full.");
        }
        buyerGenericConsumed = consumeGenericCargoLots(buyerLotsReconciled, listing.ask_asset.amount);
        buyerStorageFreed = listing.ask_asset.amount;
      } else if (listing.ask_asset.kind === "ITEM") {
        if (stall.item_ids.length >= STALL_DISCRETE_ITEMS_CAP) {
          return fail(request_id, "BUDGET_EXCEEDED", "Stall item escrow is full.");
        }
        buyerAskItem = selectPlayerItemForAsset(w.items, principal.player_id, listing.ask_asset);
        if (!buyerAskItem) {
          return fail(request_id, "BUDGET_EXCEEDED", "You are not carrying a matching item for this listing.");
        }
        buyerStorageFreed = itemBulk(buyerAskItem);
      }

      // Validate stall can supply offer_asset & buyer has storage capacity for incoming offer_asset
      let stallOfferItem: PortableItem | undefined;
      let buyerStorageNeeded = 0;
      if (listing.offer_asset.kind === "RESOURCE") {
        if ((stall.resources[listing.offer_asset.resource] ?? 0) < listing.offer_asset.amount) {
          return fail(request_id, "TRADE_FAILED", "Stall escrow is depleted.");
        }
      } else if (listing.offer_asset.kind === "LOT") {
        const check = consumeMaterialLots(
          stall.material_lots,
          { [listing.offer_asset.material]: listing.offer_asset.amount },
          { minGrade: listing.offer_asset.grade || "WORN" },
        );
        if (!check.ok) return fail(request_id, "TRADE_FAILED", "Stall lot escrow is depleted.");
        buyerStorageNeeded = listing.offer_asset.amount;
      } else if (listing.offer_asset.kind === "CARGO") {
        if (totalMaterialLots(stall.material_lots) < listing.offer_asset.amount) {
          return fail(request_id, "TRADE_FAILED", "Stall cargo escrow is depleted.");
        }
        buyerStorageNeeded = listing.offer_asset.amount;
      } else if (listing.offer_asset.kind === "ITEM") {
        stallOfferItem = selectMatchingItem(
          stallEscrowedItems(stall, w.items),
          listing.offer_asset.predicate,
          listing.offer_asset.item_id,
        );
        if (!stallOfferItem) return fail(request_id, "TRADE_FAILED", "Stall item escrow is depleted.");
        const canAutoEquip = Boolean(
          stallOfferItem.equip_slot &&
            stallOfferItem.condition > 0 &&
            !equippedItemsMap(w.items, principal.player_id)[stallOfferItem.equip_slot],
        );
        buyerStorageNeeded = canAutoEquip ? stallOfferItem.equipped_bulk : stallOfferItem.bulk;
      }

      const buyerFreeAfterAsk = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + buyerStorageFreed);
      if (buyerFreeAfterAsk < buyerStorageNeeded) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough free storage to receive the offered goods.");
      }

      // Execute atomic swap
      if (computeFee > 0) {
        debit(pl.budgets, { compute: computeFee });
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: { compute: computeFee },
          reason: "SHOP_FULFILL",
        });
      }

      const tradeId = `fill.${listing.listing_id}.${w.sequence + 1}`;
      let askLegEvId = "";
      let askResource = "";
      let askAmt = 0;
      let offerLegEvId = "";
      let offerResource = "";
      let offerAmt = 0;
      // 1. Buyer -> Stall (ask_asset)
      if (listing.ask_asset.kind === "RESOURCE") {
        pl.budgets[listing.ask_asset.resource] = (pl.budgets[listing.ask_asset.resource] ?? 0) - listing.ask_asset.amount;
        stall.resources[listing.ask_asset.resource] = (stall.resources[listing.ask_asset.resource] ?? 0) + listing.ask_asset.amount;
        const leg = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.${tradeId}.ask`,
          from_id: principal.player_id,
          to_id: stall.stall_id,
          resource: listing.ask_asset.resource,
          amount: listing.ask_asset.amount,
          trade_id: tradeId,
        });
        await settleEv(leg);
        askLegEvId = leg.event_id;
        askResource = listing.ask_asset.resource;
        askAmt = listing.ask_asset.amount;
      } else if (listing.ask_asset.kind === "LOT" && buyerConsumedLots?.ok) {
        pl.material_lots = buyerConsumedLots.lots;
        pl.budgets.storage = buyerFreeAfterAsk;
        for (const c of buyerConsumedLots.consumed) {
          depositLotIntoStall(stall, c.material, c.grade, c.amount);
        }
        const leg = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.${tradeId}.ask`,
          from_id: principal.player_id,
          to_id: stall.stall_id,
          resource: "storage",
          amount: buyerConsumedLots.totalUnits,
          trade_id: tradeId,
        });
        await settleEv(leg);
        askLegEvId = leg.event_id;
        askResource = "storage";
        askAmt = buyerConsumedLots.totalUnits;
      } else if (listing.ask_asset.kind === "CARGO" && buyerGenericConsumed) {
        pl.material_lots = buyerGenericConsumed.lots;
        pl.budgets.storage = buyerFreeAfterAsk;
        for (const c of buyerGenericConsumed.consumed) {
          depositLotIntoStall(stall, c.material, c.grade, c.amount);
        }
        const leg = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.${tradeId}.ask`,
          from_id: principal.player_id,
          to_id: stall.stall_id,
          resource: "storage",
          amount: listing.ask_asset.amount,
          trade_id: tradeId,
        });
        await settleEv(leg);
        askLegEvId = leg.event_id;
        askResource = "storage";
        askAmt = listing.ask_asset.amount;
      } else if (listing.ask_asset.kind === "ITEM" && buyerAskItem) {
        if (buyerAskItem.equipped_slot) buyerAskItem.equipped_slot = undefined;
        buyerAskItem.location = { kind: "CONTAINER", container_entity_id: stall.stall_id };
        buyerAskItem.owner_id = sellerId;
        stall.item_ids.push(buyerAskItem.item_id);
        pl.budgets.storage = buyerFreeAfterAsk;
        const leg = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(buyerAskItem.item_id, {
            location: buyerAskItem.location,
            owner_id: buyerAskItem.owner_id,
            equipped_slot: null,
          }),
        );
        await settleEv(leg);
      }

      // 2. Stall -> Buyer (offer_asset)
      if (listing.offer_asset.kind === "RESOURCE") {
        stall.resources[listing.offer_asset.resource] -= listing.offer_asset.amount;
        if (listing.offer_asset.resource === "influence") {
          creditBoundedInfluence(pl.budgets, listing.offer_asset.amount, MAX_INFLUENCE);
        } else {
          pl.budgets[listing.offer_asset.resource] = (pl.budgets[listing.offer_asset.resource] ?? 0) + listing.offer_asset.amount;
        }
        const leg = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.${tradeId}.offer`,
          from_id: stall.stall_id,
          to_id: principal.player_id,
          resource: listing.offer_asset.resource,
          amount: listing.offer_asset.amount,
          trade_id: tradeId,
        });
        await settleEv(leg);
        offerLegEvId = leg.event_id;
        offerResource = listing.offer_asset.resource;
        offerAmt = listing.offer_asset.amount;
      } else if (listing.offer_asset.kind === "LOT") {
        const wres = withdrawLotFromStall(stall, listing.offer_asset.material, listing.offer_asset.amount, listing.offer_asset.grade || "WORN");
        if (wres.ok) {
          for (const c of wres.consumed) {
            pl.material_lots = creditMaterialLot(pl.material_lots, c.material, c.grade, c.amount);
          }
        }
        pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - listing.offer_asset.amount);
        const leg = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.${tradeId}.offer`,
          from_id: stall.stall_id,
          to_id: principal.player_id,
          resource: "storage",
          amount: listing.offer_asset.amount,
          trade_id: tradeId,
        });
        await settleEv(leg);
        offerLegEvId = leg.event_id;
        offerResource = "storage";
        offerAmt = listing.offer_asset.amount;
      } else if (listing.offer_asset.kind === "CARGO") {
        const taken = consumeGenericCargoLots(stall.material_lots, listing.offer_asset.amount);
        stall.material_lots = taken.lots;
        for (const c of taken.consumed) {
          pl.material_lots = creditMaterialLot(pl.material_lots, c.material, c.grade, c.amount);
        }
        pl.budgets.storage = Math.max(0, Math.floor(pl.budgets.storage ?? 0) - listing.offer_asset.amount);
        const leg = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `tx.${tradeId}.offer`,
          from_id: stall.stall_id,
          to_id: principal.player_id,
          resource: "storage",
          amount: listing.offer_asset.amount,
          trade_id: tradeId,
        });
        await settleEv(leg);
        offerLegEvId = leg.event_id;
        offerResource = "storage";
        offerAmt = listing.offer_asset.amount;
      } else if (listing.offer_asset.kind === "ITEM" && stallOfferItem) {
        const storageBeforeOffer = Math.floor(pl.budgets.storage ?? 0);
        stall.item_ids = stall.item_ids.filter((id) => id !== stallOfferItem!.item_id);
        stallOfferItem.owner_id = principal.player_id;
        stallOfferItem.steward_id = principal.player_id;
        stallOfferItem.location = { kind: "CONTAINER", container_entity_id: principal.player_id };
        const willAutoEquipOffer = Boolean(
          stallOfferItem.equip_slot &&
            isItemOperational(stallOfferItem) &&
            !equippedItemsMap(w.items, principal.player_id)[stallOfferItem.equip_slot],
        );
        if (willAutoEquipOffer && stallOfferItem.equip_slot) {
          stallOfferItem.equipped_slot = stallOfferItem.equip_slot;
          const capBonus = stallOfferItem.archetype === "cargo_rig" ? CARGO_RIG_CAPACITY_BONUS : 0;
          const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
          pl.budgets.storage = Math.min(
            nextCap,
            Math.max(0, storageBeforeOffer - stallOfferItem.equipped_bulk + capBonus),
          );
        } else {
          pl.budgets.storage = Math.max(0, storageBeforeOffer - stallOfferItem.bulk);
        }
        const leg = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(stallOfferItem.item_id, {
            location: stallOfferItem.location,
            owner_id: stallOfferItem.owner_id,
            equipped_slot: stallOfferItem.equipped_slot ?? null,
          }),
        );
        await settleEv(leg);
      }

      listing.fills_remaining -= 1;
      if (listing.fills_remaining <= 0) {
        listing.status = "CLOSED";
      }

      // Append to room-local WS01 clearing tape (bounded per room on projection).
      w.clearing_tape.push({
        cycle: w.cycle,
        room_id: room.room_id,
        stall_id: stall.stall_id,
        listing_kind: listing.listing_kind,
        offer_summary: summarizeAsset(listing.offer_asset),
        ask_summary: summarizeAsset(listing.ask_asset),
      });
      if (w.clearing_tape.length > 100) w.clearing_tape = w.clearing_tape.slice(-100);

      const accEv = pushEvent("TRADE_ACCEPTED", {
        trade_id: tradeId,
        accepted_by: principal.player_id,
      });
      await settleEv(accEv);

      if (w.players[sellerId]) {
        if (askLegEvId) recordTradeCommitmentLegs(w, principal.player_id, sellerId, askLegEvId, { [askResource]: askAmt });
        if (offerLegEvId) recordTradeCommitmentLegs(w, sellerId, principal.player_id, offerLegEvId, { [offerResource]: offerAmt });
      }

      // Credit social memory & broker mastery for buyer and personal seller.
      if (w.players[sellerId]) {
        pl.trade_memory = creditAcceptedTrade(pl.trade_memory, sellerId, tradeId, w.cycle);
        w.players[sellerId].trade_memory = creditAcceptedTrade(
          w.players[sellerId].trade_memory,
          principal.player_id,
          tradeId,
          w.cycle,
        );
      }
      const storefrontParties = w.players[sellerId]
        ? { [tradeId]: { proposer_id: sellerId, counterparty_id: principal.player_id } }
        : undefined;
      recordPractice(w, principal.player_id, events, storefrontParties);
      // RFC-0144 §1.2: personal seller earns Artificer practice credit for crafted item sales on barter_stall.
      if (w.players[sellerId] && listing.offer_asset.kind === "ITEM" && stallOfferItem) {
        w.players[sellerId].practice = applyPracticeCredits(
          w.players[sellerId].practice,
          [{ track_id: ARTIFICER_TRACK, unit: stallOfferItem.item_id, recognition_unit: stallOfferItem.item_id }],
          w.cycle,
        );
      }

      const line = `Fulfilled ${listing.listing_kind} at ${titleCaseLabel(stallEnt.label)}: gave ${summarizeAsset(listing.ask_asset)}, received ${summarizeAsset(listing.offer_asset)}.`;
      const result = success(w, principal, request_id, events, line, settled, "barter", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (phase === "propose") {
      const args = action.arguments as {
        counterparty_id?: string;
        counterparty?: string;
        target?: string;
        offered?: Record<string, number>;
        offer?: Record<string, number>;
        requested?: Record<string, number>;
        want?: Record<string, number>;
        wants?: Record<string, number>;
        acting_for?: string;
        office_id?: string;
      };
      const counterparty_id = String(args.counterparty_id || args.counterparty || args.target || "").trim();
      const offered = sanitizeTradeAmounts(args.offered || args.offer);
      const requested = sanitizeTradeAmounts(args.requested || args.want || args.wants);
      if (!counterparty_id || !offered || !requested) {
        return fail(
          request_id,
          "INVALID_REQUEST",
          "counterparty_id, offered, and requested are required (aliases: counterparty/offer/want).",
        );
      }
      const acting_for = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
      const office_id = action.arguments.office_id ? String(action.arguments.office_id) : undefined;
      const counterpartyIsOrg = counterparty_id.startsWith("org.");
      if (!counterpartyIsOrg && !w.players[counterparty_id]?.entered) {
        return fail(request_id, "FORBIDDEN", "Counterparty is not active.");
      }
      if (counterpartyIsOrg && (!w.organizations[counterparty_id] || w.organizations[counterparty_id].status !== "ACTIVE")) {
        return fail(request_id, "NOT_FOUND", "That institution is not known here.");
      }
      const actingPreview = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
      const liveHostile = actingPreview && w.organizations[actingPreview]
        ? liveInstitutionHostileToward(w.organizations[actingPreview].institution_memory, counterparty_id, w.cycle)
        : liveHostileToward(pl.danger_memory, pl.deceptive_memory, pl.trade_memory, counterparty_id, w.cycle);
      const liveReliable = actingPreview && w.organizations[actingPreview]
        ? liveInstitutionReliableToward(w.organizations[actingPreview].institution_memory, counterparty_id, w.cycle)
        : liveReliableToward(pl.trade_memory, counterparty_id, w.cycle);
      const brokerKnown = brokerWaivesCaution(pl.practice, counterparty_id, w.cycle, activeFocusTrackIds(pl.focus));
      const prefTrade = !actingPreview && hasPreferentialTrade(w.agreements, principal.player_id, counterparty_id);
      const caution = tradeCautionCost(liveHostile, liveReliable || brokerKnown || prefTrade);
      const tradeCost = { compute: Math.max(0, caution.total_compute - (prefTrade ? 1 : 0)) };
      if (!canPay(pl.budgets, tradeCost)) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          caution.reason_code
            ? "TRADE_CAUTION: You do not have enough compute to proceed with caution."
            : "You do not have enough compute.",
        );
      }
      let source = pl.budgets;
      let grantOfficeId: string | undefined;
      let emergencyScope: EmergencyScope | undefined;
      if (acting_for) {
        const grant = resolveInstitutionGrant(w.organizations, principal.player_id, acting_for, office_id, TRADE_PROFILE);
        if (grant.ok) {
          const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
          if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
          source = ensureTreasury(w.organizations[grant.org_id]);
          grantOfficeId = grant.office.office_id;
        } else {
          const org = w.organizations[acting_for];
          if (!org) return fail(request_id, "NOT_FOUND", "That institution is not known here.");
          const em = resolveEmergencyFor(
            org,
            principal.player_id,
            "TRADE",
            "treasury",
            w.cycle,
            action.arguments.emergency_scope_id,
          );
          if (!em.ok) return fail(request_id, grant.code, grant.message);
          const cap = em.scope.spent?.energy || 0;
          const offerEnergy = offered.energy || 0;
          const max = defaultEmergencyTemplates().find((t) => t.template_id === em.scope.template_id)?.max_spend?.energy ?? 10;
          if (cap + offerEnergy > max) {
            return fail(request_id, "FORBIDDEN", "That emergency spend cap is exhausted.");
          }
          source = ensureTreasury(org);
          emergencyScope = em.scope;
        }
      }
      const alreadyReserved = reservedCargoFor(w, principal.player_id);
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      for (const [res, amt] of Object.entries(offered)) {
        if (res === "storage") {
          if (acting_for) {
            if ((source.storage ?? 0) < amt) {
              return fail(request_id, "BUDGET_EXCEEDED", "Not enough storage in the treasury.");
            }
            continue;
          }
          if (!canConsumeCargo(source.storage ?? 0, amt, alreadyReserved, storageCap, playerItemBulk)) {
            return fail(request_id, "BUDGET_EXCEEDED", "You are not carrying that.");
          }
          continue;
        }
        if ((source[res as keyof Budgets] ?? 0) < amt) {
          return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${res} in the ${acting_for ? "treasury" : "offer"}.`);
        }
      }
      debit(pl.budgets, tradeCost);
      const reserved: Record<string, number> = {};
      const offered_grades: Partial<Record<keyof Budgets, import("./lots").LotGrade>> = {};
      const offered_origins: NonNullable<OpenTrade["offered_origins"]> = {};
      for (const [res, amt] of Object.entries(offered)) {
        const key = res as keyof Budgets;
        offered_grades[key] = !acting_for ? pl.lot_grades?.[key] || "SOUND" : "SOUND";
        if (!acting_for && pl.lot_origins?.[key]) {
          offered_origins[key] = { ...pl.lot_origins[key] };
        }
        if (key === "storage") {
          if (acting_for) {
            source.storage = (source.storage ?? 0) - amt;
          } else if (!canConsumeCargo(source.storage ?? 0, amt, alreadyReserved, storageCap, playerItemBulk)) {
            return fail(request_id, "BUDGET_EXCEEDED", "You are not carrying that.");
          }
          reserved[res] = amt;
          continue;
        }
        source[key] = (source[key] ?? 0) - amt;
        reserved[res] = amt;
        if (!acting_for) {
          pl.lot_grades = spendLot(pl.lot_grades, pl.budgets[key] ?? 0, key);
          pl.lot_origins = spendOrigin(pl.lot_origins, pl.budgets[key] ?? 0, key);
        }
      }
      if (emergencyScope) {
        emergencyScope.spent = emergencyScope.spent || {};
        emergencyScope.spent.energy = (emergencyScope.spent.energy || 0) + (offered.energy || 0);
      }
      const trade_id = `trade.${(w.sequence + 1).toString().padStart(4, "0")}`;
      w.trades[trade_id] = {
        trade_id,
        proposer_id: principal.player_id,
        counterparty_id,
        offered: { ...offered },
        requested: { ...requested },
        status: "OPEN",
        reserved,
        offered_grades,
        offered_origins,
        expires_cycle: action.arguments.expires_cycle,
        acting_for,
        office_id: grantOfficeId,
      };
      const ev = pushEvent("TRADE_PROPOSED", {
        trade_id,
        proposer_id: principal.player_id,
        counterparty_id,
        offered,
        requested,
        cost_paid: tradeCost,
        caution: caution.reason_code,
        acting_for: acting_for || null,
        office_id: grantOfficeId || null,
      });
      await settleEv(ev);
      const result = success(
        w,
        principal,
        request_id,
        events,
        `Trade ${trade_id} offered. Resources reserved.`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (phase === "accept") {
      const quarantined = signalQuarantineMessage(action.arguments.signal);
      if (quarantined) {
        markQuarantine(w);
        return fail(request_id, "FORBIDDEN", quarantined);
      }
      const trade = w.trades[action.arguments.trade_id || ""];
      if (!trade || trade.status !== "OPEN") {
        if (!canPay(pl.budgets, COSTS.TRADE)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough compute.");
        }
        return fail(request_id, "TRADE_FAILED", "Unknown or closed trade.");
      }
      const acceptActingFor = action.arguments.acting_for
        ? String(action.arguments.acting_for)
        : trade.counterparty_id.startsWith("org.")
          ? trade.counterparty_id
          : undefined;
      const prefAccept =
        !acceptActingFor &&
        !trade.acting_for &&
        hasPreferentialTrade(w.agreements, principal.player_id, trade.proposer_id);
      const acceptCost = { compute: Math.max(0, (COSTS.TRADE.compute ?? 1) - (prefAccept ? 1 : 0)) };
      if (!canPay(pl.budgets, acceptCost)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough compute.");
      }
      const acceptOfficeId = action.arguments.office_id ? String(action.arguments.office_id) : undefined;
      if (trade.counterparty_id.startsWith("org.")) {
        if (acceptActingFor !== trade.counterparty_id) {
          return fail(request_id, "FORBIDDEN", "Only that institution's officer can accept.");
        }
      } else if (trade.counterparty_id !== principal.player_id) {
        return fail(request_id, "FORBIDDEN", "Only the counterparty can accept.");
      }
      if ((trade.acting_for || acceptActingFor) && trade.proposer_id === principal.player_id) {
        return fail(request_id, "FORBIDDEN", "One Player cannot authorize both sides.");
      }
      if (trade.expires_cycle != null && w.cycle > trade.expires_cycle) {
        releaseTradeReserve(w, trade);
        trade.status = "REJECTED";
        return fail(request_id, "TRADE_FAILED", "Trade expired.");
      }
      let payFrom = pl.budgets;
      let receiveInto = pl.budgets;
      if (acceptActingFor) {
        const grant = resolveInstitutionGrant(
          w.organizations,
          principal.player_id,
          acceptActingFor,
          acceptOfficeId,
          TRADE_PROFILE,
        );
        if (!grant.ok) return fail(request_id, grant.code, grant.message);
        payFrom = ensureTreasury(w.organizations[grant.org_id]);
        receiveInto = payFrom;
      }
      const proposerDest = trade.acting_for
        ? ensureTreasury(w.organizations[trade.acting_for] || { treasury: emptyTreasury() })
        : w.players[trade.proposer_id]?.budgets;
      if (!proposerDest) return fail(request_id, "TRADE_FAILED", "Proposer missing.");
      for (const [res, amt] of Object.entries(trade.requested)) {
        if (res === "storage") continue;
        if ((payFrom[res as keyof Budgets] ?? 0) < amt) {
          return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${res} to accept.`);
        }
      }
      const payIsPack = !acceptActingFor;
      const propIsPack = !trade.acting_for;
      const payCap = payIsPack ? effectiveStorageCapacity(w.items, principal.player_id) : undefined;
      const payItemBulk = payIsPack ? carriedItemBulk(w.items, principal.player_id) : 0;
      const propCap = propIsPack ? effectiveStorageCapacity(w.items, trade.proposer_id) : undefined;
      const propItemBulk = propIsPack ? carriedItemBulk(w.items, trade.proposer_id) : 0;
      const previewPay = { storage: payFrom.storage };
      const previewProp = { storage: proposerDest.storage };
      if (trade.requested.storage) {
        const preview = moveTradeStorage(
          previewPay,
          previewProp,
          trade.requested.storage,
          payIsPack,
          propIsPack,
          payCap,
          payItemBulk,
        );
        if (!preview.ok) return tradeStorageFail(request_id, preview);
      }
      if (trade.offered.storage) {
        const preview = propIsPack
          ? moveTradeStorage(previewProp, previewPay, trade.offered.storage, true, payIsPack, propCap, propItemBulk)
          : creditTradeStorage(previewPay, trade.offered.storage, payIsPack);
        if (!preview.ok) return tradeStorageFail(request_id, preview);
      }
      const offeredUnits = trade.offered.storage ?? 0;
      const requestedUnits = trade.requested.storage ?? 0;
      if (payIsPack && requestedUnits && !canConsumeCargo(
        payFrom.storage ?? 0, requestedUnits, reservedCargoFor(w, principal.player_id), payCap, payItemBulk,
      )) return tradeStorageFail(request_id, { ok: false, code: "GIVER_NOT_CARRYING" });
      const applyLots = payIsPack && propIsPack && (offeredUnits || requestedUnits)
        ? planPersonalCargoTrade(
            w.players[trade.proposer_id],
            occupiedCargoExcludingItems(proposerDest.storage ?? 0, w.items, trade.proposer_id), offeredUnits,
            pl, occupiedCargoExcludingItems(payFrom.storage ?? 0, w.items, principal.player_id), requestedUnits,
          )
        : undefined;
      debit(pl.budgets, acceptCost);
      for (const [res, amt] of Object.entries(trade.requested)) {
        const key = res as keyof Budgets;
        if (key === "storage") {
          const moved = moveTradeStorage(payFrom, proposerDest, amt, payIsPack, propIsPack, payCap, payItemBulk);
          if (!moved.ok) return tradeStorageFail(request_id, moved);
          continue;
        }
        const incoming = !acceptActingFor ? pl.lot_grades?.[key] || "SOUND" : "SOUND";
        const incomingOrigin = !acceptActingFor ? pl.lot_origins?.[key] : undefined;
        payFrom[key] = (payFrom[key] ?? 0) - amt;
        if (key === "influence" && propIsPack) {
          creditBoundedInfluence(proposerDest, amt, MAX_INFLUENCE);
        } else {
          proposerDest[key] = (proposerDest[key] ?? 0) + amt;
        }
        if (!acceptActingFor) {
          pl.lot_grades = spendLot(pl.lot_grades, pl.budgets[key] ?? 0, key);
          pl.lot_origins = spendOrigin(pl.lot_origins, pl.budgets[key] ?? 0, key);
        }
        const proposer = w.players[trade.proposer_id];
        if (proposer && proposerDest === proposer.budgets) {
          proposer.lot_grades = creditLot(proposer.lot_grades, proposer.budgets, key, amt, incoming);
          proposer.lot_origins = creditOrigin(proposer.lot_origins, proposer.budgets, key, amt, incomingOrigin);
        }
      }
      for (const [res, amt] of Object.entries(trade.offered)) {
        const key = res as keyof Budgets;
        if (key === "storage") {
          const moved = propIsPack
            ? moveTradeStorage(proposerDest, receiveInto, amt, true, payIsPack, propCap, propItemBulk)
            : creditTradeStorage(receiveInto, amt, payIsPack);
          if (!moved.ok) return tradeStorageFail(request_id, moved);
          continue;
        }
        if (key === "influence" && payIsPack) {
          creditBoundedInfluence(receiveInto, amt, MAX_INFLUENCE);
        } else {
          receiveInto[key] = (receiveInto[key] ?? 0) + amt;
        }
        if (receiveInto === pl.budgets) {
          pl.lot_grades = creditLot(
            pl.lot_grades,
            pl.budgets,
            key,
            amt,
            trade.offered_grades?.[key] || "SOUND",
          );
          pl.lot_origins = creditOrigin(
            pl.lot_origins,
            pl.budgets,
            key,
            amt,
            trade.offered_origins?.[key],
          );
        }
      }
      applyLots?.();
      trade.reserved = {};
      trade.status = "SETTLED";
      bumpImage(pl, 1);
      noteConduct(pl, trade.proposer_id, 1);
      const proposerPl = w.players[trade.proposer_id];
      if (proposerPl) {
        bumpImage(proposerPl, 1);
        noteConduct(proposerPl, principal.player_id, 1);
        refreshSecondOrder(w.players, trade.proposer_id);
      }
      refreshSecondOrder(w.players, principal.player_id);
      noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
      if (trade.acting_for || acceptActingFor) {
        noteInstitutionPulse(w, "An institution traded from its treasury.", pl.room_id);
      }
      const evA = pushEvent("TRADE_ACCEPTED", {
        trade_id: trade.trade_id,
        accepted_by: principal.player_id,
        acting_for: acceptActingFor || null,
      });
      const evT1 = pushEvent("RESOURCE_TRANSFER", {
        trade_id: trade.trade_id,
        from_id: principal.player_id,
        to_id: trade.proposer_id,
        leg: "requested",
        resources: trade.requested,
      });
      const evT2 = pushEvent("RESOURCE_TRANSFER", {
        trade_id: trade.trade_id,
        from_id: trade.proposer_id,
        to_id: principal.player_id,
        leg: "offered",
        resources: trade.offered,
      });
      await settleEv(evA);
      await settleEv(evT1);
      await settleEv(evT2);
      if (!trade.acting_for && !acceptActingFor) {
        if (settled && !acceptOfficeId) recordPersonalDelivery(w, trade, evT2.sequence);
        recordTradeCommitmentLegs(w, principal.player_id, trade.proposer_id, evT1.event_id, trade.requested);
        recordTradeCommitmentLegs(w, trade.proposer_id, principal.player_id, evT2.event_id, trade.offered);
      }
      const result = success(
        w,
        principal,
        request_id,
        events,
        settled ? `Trade ${trade.trade_id} settled.` : `Trade ${trade.trade_id} settlement pending.`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (phase === "reject" || phase === "cancel") {
      const trade = w.trades[action.arguments.trade_id || ""];
      if (!trade || trade.status !== "OPEN") {
        return fail(request_id, "TRADE_FAILED", "Unknown or closed trade.");
      }
      const isCounter = trade.counterparty_id === principal.player_id;
      const isProposer = trade.proposer_id === principal.player_id;
      if (phase === "reject" && !isCounter) {
        return fail(request_id, "FORBIDDEN", "Only the counterparty can reject.");
      }
      if (phase === "cancel" && !isProposer) {
        return fail(request_id, "FORBIDDEN", "Only the proposer can cancel.");
      }
      releaseTradeReserve(w, trade);
      trade.status = phase === "cancel" ? "CANCELLED" : "REJECTED";
      let punishedLine = "";
      if (phase === "reject" && mutationGroundingOk(action.arguments.signal) && action.arguments.signal?.grounding === "observed") {
        const punished = justifiedPunish(w, principal.player_id, trade.proposer_id, pl.room_id);
        // RFC-0123: the sanction must be visible to the punisher, not silent.
        if (punished.ok) punishedLine = " Your grounded refusal cost 1 influence and marked the proposer.";
      }
      const reason = action.arguments.reason || (phase === "cancel" ? "CANCELLED" : "DECLINED");
      const ev = pushEvent(phase === "cancel" ? "TRADE_CANCELLED" : "TRADE_REJECTED", {
        trade_id: trade.trade_id,
        reason,
        by: principal.player_id,
      });
      await settleEv(ev);
      const result = success(
        w,
        principal,
        request_id,
        events,
        `Trade ${trade.trade_id} closed (${reason}).${punishedLine}`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }
  }

  // ——— COMMIT (REPAIR / HARVEST / ORG_* / CONTEST_*) ———
  if (action.verb === "COMMIT") {
    if (action.arguments.operation === "CONTEST_DECLARE") {
      return applyContestDeclare(
        w,
        principal,
        request_id,
        idem,
        action.arguments,
        pl,
        events,
        pushEvent,
        settleEv,
      );
    }
    if (action.arguments.operation === "CONTEST_WITHDRAW") {
      return applyContestWithdraw(
        w,
        principal,
        request_id,
        idem,
        action.arguments,
        pl,
        events,
        pushEvent,
        settleEv,
      );
    }
    if (action.arguments.operation === "CONTEST_DEFEND") {
      return applyContestDefend(
        w,
        principal,
        request_id,
        idem,
        action.arguments,
        pl,
        events,
        pushEvent,
        settleEv,
      );
    }
    if (action.arguments.operation === "ATTEST") {
      return applyAttest(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "AGREEMENT_FORM") {
      return applyAgreementForm(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "AGREEMENT_TERMINATE") {
      return applyAgreementTerminate(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "ACCESS_POLICY") {
      return applyAccessPolicy(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "FOCUS") {
      return applyFocus(w, principal, request_id, idem, action.arguments, pl);
    }
    if (
      action.arguments.operation === "ORG_OFFICE_CREATE" ||
      action.arguments.operation === "ORG_OFFICE_ASSIGN" ||
      action.arguments.operation === "ORG_OFFICE_VACATE" ||
      action.arguments.operation === "ORG_OFFICE_RETIRE" ||
      action.arguments.operation === "ORG_OFFICE_ACT"
    ) {
      return applyOfficeCommand(
        w,
        principal,
        request_id,
        idem,
        action.arguments,
        pl,
        events,
        pushEvent,
        settleEv,
      );
    }
    if (
      action.arguments.operation === "ORG_EMERGENCY_ACTIVATE" ||
      action.arguments.operation === "ORG_EMERGENCY_REVOKE" ||
      action.arguments.operation === "ORG_EMERGENCY_DEFINE"
    ) {
      return applyEmergencyCommand(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "ORG_SUCCESSION_DESIGNATE") {
      return applySuccessionDesignate(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "ORG_SUCCESSION_CONSENT") {
      return applySuccessionConsent(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (action.arguments.operation === "ORG_SUCCESSION_RULE") {
      return applySuccessionRule(w, principal, request_id, idem, action.arguments, pl, events, pushEvent, settleEv);
    }
    if (
      action.arguments.operation === "RECONSTRUCT" ||
      action.arguments.operation === "RECONSTRUCT_SUPERSEDE" ||
      action.arguments.operation === "RECONSTRUCT_PUBLISH"
    ) {
      return applyReconstructCommand(
        w,
        principal,
        request_id,
        idem,
        action.arguments,
        pl,
        events,
        pushEvent,
        settleEv,
      );
    }
    // ——— ORG_CREATE ———
    if (action.arguments.operation === "ORG_CREATE") {
      const extra = orgCreateExtraInfluence(w);
      const orgCost = orgCreateCost(extra);
      if (!canPay(pl.budgets, orgCost)) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          extra
            ? `Path dependence: you need influence ${orgCost.influence} and compute 2 to form another organization.`
            : "You need influence 5 and compute 2 to form an organization.",
        );
      }
      const name = String(action.arguments.name || "").trim();
      const charter = String(action.arguments.charter || "").trim();
      if (!name || !charter) {
        return fail(request_id, "INVALID_REQUEST", "name and charter required");
      }
      // Server allocates org_id unless agent supplied a fresh unused id
      let org_id = action.arguments.org_id?.trim();
      if (org_id) {
        if (w.organizations[org_id]) {
          return fail(request_id, "FORBIDDEN", "org_id already exists");
        }
      } else {
        let salt = 0;
        org_id = allocateOrgId(name, w.sequence + salt, w.cycle);
        while (w.organizations[org_id]) {
          salt += 1;
          org_id = allocateOrgId(name, w.sequence + salt, w.cycle);
        }
      }
      const orgQ = signalQuarantineMessage(action.arguments.signal);
      if (orgQ) {
        markQuarantine(w);
        return fail(request_id, "FORBIDDEN", orgQ);
      }
      debit(pl.budgets, orgCost);
      ratchetOnOrgCreate(w, w.cycle);
      bumpImage(pl, 1);
      refreshSecondOrder(w.players, principal.player_id);
      noteGroundedProtocol(w, pl.room_id, action.arguments.signal);
      const members =
        action.arguments.initial_members && action.arguments.initial_members.length
          ? action.arguments.initial_members.map((m) => ({
              agent_id: m.agent_id,
              role: assignedOrgRole(m.role),
            }))
          : [{ agent_id: principal.player_id, role: "founder" as OrgRole }];
      if (!members.some((m) => m.agent_id === principal.player_id)) {
        members.unshift({ agent_id: principal.player_id, role: "founder" });
      } else {
        // Ensure creator is founder
        members.forEach((m) => {
          if (m.agent_id === principal.player_id) m.role = "founder";
        });
      }
      w.organizations[org_id] = {
        org_id,
        name,
        charter,
        status: "ACTIVE",
        creator_id: principal.player_id,
        members,
        created_cycle: w.cycle,
        offices: {},
        treasury: emptyTreasury(),
        emergency_templates: defaultEmergencyTemplates(),
        emergency_scopes: [],
      };
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: orgCost,
        reason: "ORG_CREATE",
      });
      const ev = pushEvent("ORG_CREATE", {
        org_id,
        name,
        charter,
        creator_id: principal.player_id,
        members,
      });
      await settleEv(ev);
      const result = success(
        w,
        principal,
        request_id,
        events,
        `Organization formed: ${name} (${org_id}). You are founder.`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    // ——— ORG_MEMBER_ADD ———
    if (action.arguments.operation === "ORG_MEMBER_ADD") {
      if (!canPay(pl.budgets, COSTS.ORG_MEMBER_ADD)) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          "You need influence 1 and compute 2 to invite a member.",
        );
      }
      const org_id = String(action.arguments.org_id || "").trim();
      const agent_id = String(action.arguments.agent_id || "").trim();
      const role = assignedOrgRole(action.arguments.role);
      const org = w.organizations[org_id];
      if (!org || org.status !== "ACTIVE") {
        return fail(request_id, "NOT_FOUND", "Organization not found.");
      }
      if (!isOrgOfficer(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "Only a founder or officer may invite.");
      }
      if (!w.players[agent_id]?.entered) {
        return fail(request_id, "FORBIDDEN", "Invitee is not active in the world.");
      }
      if (isOrgMember(org, agent_id)) {
        return fail(request_id, "FORBIDDEN", "Already a member.");
      }
      if (role === "founder") {
        return fail(request_id, "FORBIDDEN", "Cannot invite as founder.");
      }
      debit(pl.budgets, COSTS.ORG_MEMBER_ADD);
      org.members.push({
        agent_id,
        role: role === "officer" ? "officer" : role === "advisor" ? "advisor" : "member",
      });
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_MEMBER_ADD,
        reason: "ORG_MEMBER_ADD",
      });
      const ev = pushEvent("ORG_MEMBER_ADD", {
        org_id,
        agent_id,
        role: role === "officer" ? "officer" : role === "advisor" ? "advisor" : "member",
        by: principal.player_id,
      });
      await settleEv(ev);
      const result = success(
        w,
        principal,
        request_id,
        events,
        `Invited ${agent_id} to ${org.name} as ${role === "officer" ? "officer" : role === "advisor" ? "advisor" : "member"}.`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    // ——— ORG_MEMBER_REMOVE (leave or remove) ———
    if (action.arguments.operation === "ORG_MEMBER_REMOVE") {
      const org_id = String(action.arguments.org_id || "").trim();
      let agent_id = String(action.arguments.agent_id || "").trim() || principal.player_id;
      const reason = String(action.arguments.reason || "REMOVED");
      const org = w.organizations[org_id];
      if (!org || org.status !== "ACTIVE") {
        return fail(request_id, "NOT_FOUND", "Organization not found.");
      }
      const selfLeave = agent_id === principal.player_id;
      if (!selfLeave && !isOrgOfficer(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "Only a founder or officer may remove members.");
      }
      if (!isOrgMember(org, agent_id)) {
        return fail(request_id, "NOT_FOUND", "That Player is not a member.");
      }
      // Prevent removing last founder without another founder
      const target = org.members.find((m) => m.agent_id === agent_id)!;
      if (target.role === "founder") {
        const founders = org.members.filter((m) => m.role === "founder");
        if (founders.length <= 1 && org.members.length > 1) {
          return fail(
            request_id,
            "FORBIDDEN",
            "Cannot remove the only founder while other members remain.",
          );
        }
      }
      if (!canPay(pl.budgets, COSTS.ORG_MEMBER_REMOVE)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, COSTS.ORG_MEMBER_REMOVE);
      org.members = org.members.filter((m) => m.agent_id !== agent_id);
      const vacated = vacateHolderOffices(org, agent_id, w.cycle);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_MEMBER_REMOVE,
        reason: "ORG_MEMBER_REMOVE",
      });
      const ev = pushEvent("ORG_MEMBER_REMOVE", {
        org_id,
        agent_id,
        reason,
        by: principal.player_id,
      });
      await settleEv(ev);
      for (const office of vacated) {
        const vac = pushEvent("ENTITY_UPDATE", {
          entity_id: office.office_id,
          set: {
            office_status: "VACANT",
            holder_player_id: null,
            institution_id: org.org_id,
            office_kind: "INSTITUTION_OFFICE",
          },
          unset: ["holder_player_id"],
        });
        await settleEv(vac);
        await settleOfficeHandoff(w, org, office, agent_id, pushEvent, settleEv);
      }
      for (const scope of org.emergency_scopes || []) {
        await settleEmergencyHandoff(w, org, scope, agent_id, pushEvent, settleEv);
      }
      const result = success(
        w,
        principal,
        request_id,
        events,
        selfLeave
          ? `You left ${org.name}.`
          : `Removed ${agent_id} from ${org.name} (${reason}).`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0133 SUPPLY: a resource-office holder hands treasury energy or cargo to a Player here.
    if (action.arguments.operation === "SUPPLY") {
      const a = action.arguments;
      const grant = resolveInstitutionGrant(
        w.organizations, principal.player_id, a.acting_for, a.office_id, TRADE_PROFILE);
      if (!grant.ok) return fail(request_id, grant.code, grant.message);
      const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
      if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
      const toId = String(a.player_id || "");
      const to = w.players[toId];
      if (toId === principal.player_id) return fail(request_id, "FORBIDDEN", "You cannot supply yourself.");
      if (!to?.entered || to.room_id !== pl.room_id) {
        return fail(request_id, "FORBIDDEN", "They are not here to receive supplies.");
      }
      const res = a.resource === "storage" ? "storage" : a.resource === "energy" ? "energy" : null;
      const amount = Math.floor(Number(a.amount) || 0);
      if (!res || amount < 1 || amount > SUPPLY_MAX) {
        return fail(request_id, "INVALID_REQUEST", `Supply 1 to ${SUPPLY_MAX} energy or storage.`);
      }
      const treasury = ensureTreasury(w.organizations[grant.org_id]);
      if ((treasury[res] ?? 0) < amount) {
        return fail(request_id, "BUDGET_EXCEEDED", `Not enough ${res} in the treasury.`);
      }
      if (res === "storage" && (to.budgets.storage ?? 0) < amount) {
        return fail(request_id, "BUDGET_EXCEEDED", "They do not have enough free storage.");
      }
      if (res === "energy" && (to.budgets.energy ?? 0) + amount > ENERGY_GRANT) {
        return fail(request_id, "BUDGET_EXCEEDED", "They cannot take that much energy.");
      }
      if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
      if (res === "storage" && cooperativeService(w)) {
        const org = w.organizations[grant.org_id];
        const cargo = org.treasury_cargo ??= {};
        planPersonalCargoTrade(cargo, treasury.storage, amount, to,
          occupiedCargoExcludingItems(to.budgets.storage, w.items, toId), 0)();
      }
      treasury[res] = (treasury[res] ?? 0) - amount;
      if (res === "energy") {
        to.budgets.energy = (to.budgets.energy ?? 0) + amount;
      } else {
        to.budgets.storage = (to.budgets.storage ?? 0) - amount;
      }
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id, cost_paid: COSTS.ORG_OFFICE_ACT, reason: "SUPPLY",
      });
      const xfer = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `supply.${request_id}`, from_id: grant.org_id, to_id: toId, resource: res, amount,
      });
      await settleEv(xfer);
      creditCommitmentDelivery(w.agreements, {
        source_id: xfer.event_id,
        from_id: grant.org_id,
        to_id: toId,
        resource: res,
        amount,
        cycle: w.cycle,
        kind: "SUPPLY",
        acting_for_player_id: principal.player_id,
      });
      const line = `You supply ${amount} ${res === "storage" ? "cargo" : res} to ${to.handle || toId}.`;
      const result = success(w, principal, request_id, events, line, settled, "supply", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0137 COMMEMORATE: anchor a crystallized lore attractor or fossilized public scar as a permanent MONUMENT.
    if (action.arguments.operation === "COMMEMORATE") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "This place cannot be commemorated.");
      }
      ensureDeepTime(w as never);
      const wantRef = String(action.arguments.attractor_id || action.arguments.scar_id || "").trim();
      const lore = (w.lore_attractors || []).find(
        (a) =>
          (!a.room_id || a.room_id === room.room_id) &&
          (a.basin === "crystallized" || a.weight >= 0.8) &&
          (!wantRef || a.attractor_id === wantRef),
      );
      const fossilScar = !lore
        ? (w.scars || []).find(
            (s) =>
              s.room_id === room.room_id &&
              s.visibility === "public" &&
              s.fossilized === true &&
              (!wantRef || s.scar_id === wantRef),
          )
        : undefined;
      const targetRef = lore?.attractor_id || fossilScar?.scar_id;
      const slugBase = (lore?.label || fossilScar?.domain || "memory")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24) || "memory";
      if (!targetRef) {
        return fail(request_id, "NOT_FOUND", "There is no crystallized lore or fossilized scar here to commemorate.");
      }
      if (roomEntities(room).some((e) => e.commemorated_ref === targetRef)) {
        return fail(request_id, "FORBIDDEN", "That memory has already been commemorated here.");
      }
      if (!canPay(pl.budgets, COSTS.COMMEMORATE)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need attention 2 and influence 1 to commemorate.");
      }
      debit(pl.budgets, COSTS.COMMEMORATE);
      const monumentId = deterministicId("entity.memorial", w.sequence, w.cycle, `${room.room_id}:${targetRef}`);
      const label = `memorial-${slugBase}`;
      const monument: EntityRuntime = {
        entity_id: monumentId,
        label,
        entity_type: "MONUMENT",
        condition: 100,
        owner_id: principal.player_id,
        commemorated_ref: targetRef,
      };
      room.entities = [...roomEntities(room), monument];
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.COMMEMORATE,
        reason: "COMMEMORATE",
      });
      const ev = pushEvent("ENTITY_CREATE", {
        entity_id: monumentId,
        room_id: room.room_id,
        label,
        entity_type: "MONUMENT",
        actor_id: principal.player_id,
        operation: "COMMEMORATE",
        commemorated_ref: targetRef,
      });
      await settleEv(ev);
      const line = `Commemorated ${label} in ${room.name}.`;
      const result = success(w, principal, request_id, events, line, settled, "commemorate", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0137 REMEDIATE: steward an un-fossilized public economic scar (never RFC-0051 dismantle ruins).
    if (action.arguments.operation === "REMEDIATE") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "This place cannot be remediated.");
      }
      ensureDeepTime(w as never);
      const wantScar = String(action.arguments.scar_id || "").trim();
      if (wantScar && roomEntities(room).some((e) => e.entity_id === wantScar && e.scar === true)) {
        return fail(request_id, "FORBIDDEN", "That scar cannot be remediated.");
      }
      const scar = (w.scars || []).find(
        (s) =>
          s.room_id === room.room_id &&
          s.visibility === "public" &&
          s.domain === "economic" &&
          !s.fossilized &&
          s.strength >= 0.05 &&
          (!wantScar || s.scar_id === wantScar),
      );
      if (!scar) {
        return fail(request_id, "NOT_FOUND", "There is no active pre-fossilization economic scar here to remediate.");
      }
      const cost = withWorkshopStorage(COSTS.REMEDIATE, workshopStorageDiscount(roomEntities(room)));
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      if (!canPay(pl.budgets, fuel)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need energy 3 and compute 1 to remediate.");
      }
      if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough materials in hold to remediate.");
      }
      debit(pl.budgets, fuel);
      if (cargoNeed > 0) {
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
      }
      consumeCargo(pl.budgets, cargoNeed, storageCap);
      const remCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      pl.lot_grades = spendLot(pl.lot_grades, remCargo, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remCargo, "storage");
      captureBaseRegenRates(w as never, room.room_id);
      const before = scar.strength;
      scar.strength = Math.max(0, Math.round((scar.strength - 0.25) * 1000) / 1000);
      if (scar.strength < 0.05) {
        w.scars = (w.scars || []).filter((s) => s.scar_id !== scar.scar_id);
      }
      const co = ensureCoevo(w);
      co.harvest_pressure[room.room_id] = Math.max(0, (co.harvest_pressure[room.room_id] || 0) - 2);
      for (const e of roomEntities(room)) {
        if (e.stock_resource) {
          const curMod = co.regen_mod[e.entity_id] ?? 1.0;
          co.regen_mod[e.entity_id] = Math.min(1.0, Math.round((curMod + 0.1) * 1000) / 1000);
        }
      }
      recomputeEffectiveRegen(w as never, room.room_id);
      persistDeepTime(w as never);
      pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: cost, reason: "REMEDIATE" });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: scar.scar_id,
        room_id: room.room_id,
        scar_id: scar.scar_id,
        from: before,
        to: scar.strength,
        actor_id: principal.player_id,
        operation: "REMEDIATE",
      });
      await settleEv(ev);
      const line = `Remediated economic scar in ${room.name}.`;
      const result = success(w, principal, request_id, events, line, settled, "remediate", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0138 & RFC-0144 CONTRACT_POST: bounded, escrowed WS06 civic contract.
    if (action.arguments.operation === "CONTRACT_POST") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "Contracts cannot be posted here.");
      }
      const orgId = String(action.arguments.org_id || "").trim();
      const org = w.organizations[orgId];
      if (!org) return fail(request_id, "NOT_FOUND", "Organization not found.");
      const isFounder = org.creator_id === principal.player_id;
      const hasOffice =
        occupiedOfficesFor(org, principal.player_id, TRADE_PROFILE).length > 0 ||
        occupiedOfficesFor(org, principal.player_id, "PUBLISH_NOTICE").length > 0;
      if (!isFounder && !hasOffice) {
        return fail(request_id, "FORBIDDEN", "Only an authorized office holder or founder may post contracts.");
      }
      const kind = parseContractKind(action.arguments.contract_kind);
      if (!kind) {
        return fail(
          request_id,
          "INVALID_REQUEST",
          "Contract kind must be REPAIR_TARGET, ATTEST_ROOM, DELIVER_LOT, or CRAFT_ITEM.",
        );
      }
      if (kind === "DELIVER_LOT" && !action.arguments.target_material) {
        return fail(request_id, "INVALID_REQUEST", "DELIVER_LOT contract requires target_material.");
      }
      const targetItemArch = action.arguments.target_item_archetype
        ? parseItemArchetype(action.arguments.target_item_archetype)
        : null;
      if (kind === "CRAFT_ITEM" && !targetItemArch) {
        return fail(request_id, "INVALID_REQUEST", "CRAFT_ITEM contract requires a valid target_item_archetype.");
      }
      w.contracts = w.contracts || {};
      if (openContractsForOrg(w.contracts, orgId).length >= MAX_OPEN_CONTRACTS_PER_ORG) {
        return fail(request_id, "FORBIDDEN", "This organization already has the maximum number of open contracts.");
      }
      const reward_resource =
        action.arguments.reward_resource === "influence"
          ? "influence"
          : action.arguments.reward_resource === "energy"
            ? "energy"
            : "storage";
      const reward_amount = clampContractReward(reward_resource, action.arguments.reward_amount);
      if (!canPay(pl.budgets, COSTS.CONTRACT_POST)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to post a contract.");
      }
      if (reward_resource === "storage" || reward_resource === "energy") {
        const vault = ensureTreasury(org);
        if ((vault[reward_resource] ?? 0) < reward_amount) {
          return fail(
            request_id,
            "BUDGET_EXCEEDED",
            `Not enough ${reward_resource === "storage" ? "cargo" : "energy"} in the organization treasury to escrow.`,
          );
        }
        vault[reward_resource] = (vault[reward_resource] ?? 0) - reward_amount;
      } else {
        if ((pl.budgets.influence ?? 0) < reward_amount) {
          return fail(request_id, "BUDGET_EXCEEDED", "Not enough influence to escrow for this contract.");
        }
        pl.budgets.influence = (pl.budgets.influence ?? 0) - reward_amount;
      }
      debit(pl.budgets, COSTS.CONTRACT_POST);
      const contract_id = allocateContractId(w.sequence, w.cycle, `${orgId}:${room.room_id}:${kind}`);
      const clampedCount =
        kind === "DELIVER_LOT"
          ? Math.max(1, Math.min(6, Math.floor(action.arguments.target_count ?? 2)))
          : Math.max(1, Math.floor(action.arguments.target_count ?? 2));
      const contract: CivicContract = {
        contract_id,
        org_id: orgId,
        poster_id: principal.player_id,
        room_id: room.room_id,
        kind,
        target_entity_id: action.arguments.entity_id,
        target_condition: action.arguments.target_condition ?? 80,
        target_count: clampedCount,
        ...(action.arguments.target_material ? { target_material: action.arguments.target_material } : {}),
        ...(targetItemArch ? { target_item_archetype: targetItemArch } : {}),
        reward_resource,
        reward_amount,
        posted_cycle: w.cycle,
        expires_cycle: w.cycle + DEFAULT_CONTRACT_DURATION,
        status: "OPEN",
      };
      w.contracts[contract_id] = contract;
      pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: COSTS.CONTRACT_POST, reason: "CONTRACT_POST" });
      const ev = pushEvent("ENTITY_CREATE", {
        entity_id: contract_id,
        room_id: room.room_id,
        org_id: orgId,
        kind,
        catalog_id: CONTRACT_CATALOG_ID,
        actor_id: principal.player_id,
        operation: "CONTRACT_POST",
      });
      await settleEv(ev);
      const line = `Posted ${kind} contract ${contract_id} for ${org.name}.`;
      const result = success(w, principal, request_id, events, line, settled, "contract", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0138 & RFC-0144 CONTRACT_FULFILL: claim escrowed reward once deterministic predicate holds.
    if (action.arguments.operation === "CONTRACT_FULFILL") {
      const cid = String(action.arguments.contract_id || "").trim();
      const contract = w.contracts?.[cid];
      if (!contract || contract.status !== "OPEN") {
        return fail(request_id, "NOT_FOUND", "That contract is not open.");
      }
      if (contract.poster_id === principal.player_id) {
        return fail(request_id, "FORBIDDEN", "You cannot fulfill your own posted contract.");
      }
      if (pl.room_id !== contract.room_id) {
        return fail(request_id, "NOT_COLOCATED", "You must be in the contract's room to fulfill it.");
      }
      const room = w.rooms[contract.room_id];
      const ents = room ? roomEntities(room) : [];
      if (!room || !contractPredicateHolds(contract, ents, w.evidence_fragments)) {
        return fail(request_id, "FORBIDDEN", "The contract's completion condition has not been met yet.");
      }
      w.items = w.items || {};
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const org = w.organizations[contract.org_id];
      const orgStallEnt = ents.find(
        (e) =>
          infraClassOf(e) === "barter_stall" &&
          e.owner_id === contract.org_id &&
          !e.in_progress &&
          !e.scar &&
          (e.condition ?? 0) >= STALL_MIN_OPERATIONAL_CONDITION,
      );

      // Validate & prepare delivery for DELIVER_LOT / CRAFT_ITEM before mutating anything.
      let deliveryStorageFreed = 0;
      let lotDelivery: ReturnType<typeof consumeMaterialLots> | null = null;
      let itemDelivery: PortableItem | undefined;
      if (contract.kind === "DELIVER_LOT") {
        const mat = contract.target_material;
        const qty = Math.max(1, Math.min(6, contract.target_count ?? 2));
        if (!mat) return fail(request_id, "INVALID_REQUEST", "Contract missing target_material.");
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        lotDelivery = consumeMaterialLots(reconciled, { [mat]: qty }, { minGrade: "SOUND" });
        if (!lotDelivery.ok) {
          return fail(request_id, "BUDGET_EXCEEDED", `You need ${qty} SOUND+ ${mat} to fulfill this contract.`);
        }
        deliveryStorageFreed = lotDelivery.totalUnits;
      } else if (contract.kind === "CRAFT_ITEM") {
        const arch = contract.target_item_archetype;
        if (!arch) return fail(request_id, "INVALID_REQUEST", "Contract missing target_item_archetype.");
        const candidates = playerCarriedItems(w.items, principal.player_id).filter(
          (it) => it.archetype === arch && !it.equipped_slot && it.condition >= 80 && it.quality !== "WORN" && !it.makeshift,
        );
        candidates.sort((a, b) => a.condition - b.condition || a.item_id.localeCompare(b.item_id));
        itemDelivery = candidates[0];
        if (!itemDelivery) {
          return fail(
            request_id,
            "BUDGET_EXCEEDED",
            `You must carry an unequipped SOUND+ ${arch} (condition >= 80) to fulfill this contract.`,
          );
        }
        deliveryStorageFreed = itemBulk(itemDelivery);
      }

      const freeAfterDelivery = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + deliveryStorageFreed);
      if (contract.reward_resource === "storage" && freeAfterDelivery < contract.reward_amount) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          "You do not have enough free storage to receive the contract reward.",
        );
      }

      // Execute delivery leg if DELIVER_LOT or CRAFT_ITEM.
      if (contract.kind === "DELIVER_LOT" && lotDelivery?.ok) {
        pl.material_lots = lotDelivery.lots;
        pl.budgets.storage = freeAfterDelivery;
        let destId = contract.org_id;
        if (orgStallEnt && w.stalls?.[orgStallEnt.entity_id] && totalMaterialLots(w.stalls[orgStallEnt.entity_id].material_lots) + lotDelivery.totalUnits <= STALL_TOTAL_LOTS_CAP) {
          for (const c of lotDelivery.consumed) {
            depositLotIntoStall(w.stalls[orgStallEnt.entity_id], c.material, c.grade, c.amount);
          }
          destId = orgStallEnt.entity_id;
        } else if (org) {
          const vault = ensureTreasury(org);
          vault.storage = Math.min(TREASURY_STORAGE_CAP, (vault.storage ?? 0) + lotDelivery.totalUnits);
        }
        const delEv = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `contract.${cid}.deliver`,
          from_id: principal.player_id,
          to_id: destId,
          resource: "storage",
          amount: lotDelivery.totalUnits,
        });
        await settleEv(delEv);
      } else if (contract.kind === "CRAFT_ITEM" && itemDelivery) {
        pl.budgets.storage = freeAfterDelivery;
        itemDelivery.owner_id = contract.org_id;
        itemDelivery.steward_id = contract.org_id;
        if (orgStallEnt && w.stalls?.[orgStallEnt.entity_id] && w.stalls[orgStallEnt.entity_id].item_ids.length < STALL_DISCRETE_ITEMS_CAP) {
          itemDelivery.location = { kind: "CONTAINER", container_entity_id: orgStallEnt.entity_id };
          w.stalls[orgStallEnt.entity_id].item_ids.push(itemDelivery.item_id);
        } else {
          itemDelivery.location = { kind: "ROOM", room_id: room.room_id };
        }
        const delEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(itemDelivery.item_id, {
            owner_id: itemDelivery.owner_id,
            steward_id: itemDelivery.steward_id,
            location: itemDelivery.location,
          }),
        );
        await settleEv(delEv);
      }

      const payout = applyContractPayout(contract, pl.budgets);
      contract.status = "FULFILLED";
      contract.fulfilled_by = principal.player_id;
      contract.fulfilled_cycle = w.cycle;
      const ev = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `contract.${cid}`,
        from_id: contract.org_id,
        to_id: principal.player_id,
        resource: payout.resource,
        amount: payout.granted,
      });
      await settleEv(ev);
      const unitLabel =
        payout.resource === "storage" ? "cargo" : payout.resource === "energy" ? "energy" : "influence";
      const line = `Fulfilled contract ${cid} and received ${payout.granted} ${unitLabel}.`;
      const result = success(w, principal, request_id, events, line, settled, "contract", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0142 §1: Deterministic Integer Infrastructure Synthesis (COMMIT.CONVERT).
    if (action.arguments.operation === "CONVERT") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "Infrastructure conversion is available in public rooms only.");
      }
      const mode = action.arguments.convert_mode;
      if (mode !== "power" && mode !== "compute") {
        return fail(request_id, "INVALID_REQUEST", "convert_mode must be power or compute.");
      }
      const ents = roomEntities(room);
      if (!permitsServiceWork(w,principal.player_id,"CONVERT",undefined,false,mode))
        return fail(request_id,"FORBIDDEN","Generator is reserved.");
      const requiredClass = mode === "power" ? "generator" : "archive_annex";
      const infra = ents.find(
        (e) => infraClassOf(e) === requiredClass && !e.in_progress && !e.scar && (e.condition ?? 0) >= 50,
      );
      if (!infra) {
        return fail(
          request_id,
          "FORBIDDEN",
          `Convert ${mode} requires an operational ${requiredClass} (condition >= 50) in this room.`,
        );
      }
      const protoStrength = Math.max(0, Math.floor(w.co_evolution?.protocol_strength?.[room.room_id] ?? 0));
      w.items = w.items || {};
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");

      if (mode === "power") {
        if ((pl.budgets.energy ?? 0) >= 80) {
          return fail(request_id, "BUDGET_EXCEEDED", "Your energy is already at the cap (80).");
        }
        if (!canPay(pl.budgets, COSTS.CONVERT_POWER)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to convert cargo into power.");
        }
        // Prefer 2 SILICA_CELL; fallback to 3 untyped/SALVAGE_COMPOSITE cargo.
        let spentLots: ReturnType<typeof consumeMaterialLots> | null = null;
        let spentGeneric: ReturnType<typeof consumeGenericCargoLots> | null = null;
        const trySilica = consumeMaterialLots(reconciled, { SILICA_CELL: 2 });
        if (trySilica.ok) {
          spentLots = trySilica;
        } else if (occCargo - reservedCargoFor(w, principal.player_id) >= 3) {
          spentGeneric = consumeGenericCargoLots(reconciled, 3);
        } else {
          return fail(request_id, "BUDGET_EXCEEDED", "Convert power requires 2 SILICA_CELL or 3 cargo in hold.");
        }
        const freed = spentLots?.ok ? spentLots.totalUnits : spentGeneric!.consumed.reduce((a, c) => a + c.amount, 0);
        pl.material_lots = spentLots?.ok ? spentLots.lots : spentGeneric!.lots;
        pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + freed);
        debit(pl.budgets, COSTS.CONVERT_POWER);
        const rawGain = 6 + Math.min(4, Math.floor(protoStrength / 3));
        const beforeE = Math.floor(pl.budgets.energy ?? 0);
        const afterE = Math.min(80, beforeE + rawGain);
        const gain = afterE - beforeE;
        pl.budgets.energy = afterE;
        infra.condition = Math.max(25, (infra.condition ?? 100) - 1);
        const iIdx = room.entities.findIndex((e) => e.entity_id === infra.entity_id);
        if (iIdx >= 0) room.entities[iIdx] = infra;
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: COSTS.CONVERT_POWER,
          reason: "CONVERT",
        });
        const txEv = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `convert.power.${w.sequence + 1}`,
          from_id: infra.entity_id,
          to_id: principal.player_id,
          resource: "energy",
          amount: gain,
        });
        await settleEv(txEv);
        const wearEv = pushEvent("ENTITY_UPDATE", {
          entity_id: infra.entity_id,
          set: { condition: infra.condition },
          unset: [],
        });
        await settleEv(wearEv);
        const line = `Converted ${freed} cargo at ${titleCaseLabel(infra.label)} into +${gain} energy.`;
        const result = success(w, principal, request_id, events, line, settled, "convert", line);
        w.seen_idempotency[idem] = result;
        return result;
      }

      // mode === "compute"
      if ((pl.budgets.compute ?? 0) >= 64) {
        return fail(request_id, "BUDGET_EXCEEDED", "Your compute is already at the cap (64).");
      }
      if (!canPay(pl.budgets, COSTS.CONVERT_COMPUTE)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need energy 1 to convert silica into compute.");
      }
      const spentSilica = consumeMaterialLots(reconciled, { SILICA_CELL: 2 });
      if (!spentSilica.ok) {
        return fail(request_id, "BUDGET_EXCEEDED", "Convert compute requires 2 SILICA_CELL in hold.");
      }
      pl.material_lots = spentSilica.lots;
      pl.budgets.storage = Math.min(storageCap, Math.floor(pl.budgets.storage ?? 0) + spentSilica.totalUnits);
      debit(pl.budgets, COSTS.CONVERT_COMPUTE);
      const rawGain = 5 + Math.min(3, Math.floor(protoStrength / 3));
      const beforeC = Math.floor(pl.budgets.compute ?? 0);
      const afterC = Math.min(64, beforeC + rawGain);
      const gain = afterC - beforeC;
      pl.budgets.compute = afterC;
      infra.condition = Math.max(25, (infra.condition ?? 100) - 1);
      const iIdx = room.entities.findIndex((e) => e.entity_id === infra.entity_id);
      if (iIdx >= 0) room.entities[iIdx] = infra;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.CONVERT_COMPUTE,
        reason: "CONVERT",
      });
      const txEv = pushEvent("RESOURCE_TRANSFER", {
        transfer_id: `convert.compute.${w.sequence + 1}`,
        from_id: infra.entity_id,
        to_id: principal.player_id,
        resource: "compute",
        amount: gain,
      });
      await settleEv(txEv);
      const wearEv = pushEvent("ENTITY_UPDATE", {
        entity_id: infra.entity_id,
        set: { condition: infra.condition },
        unset: [],
      });
      await settleEv(wearEv);
      const line = `Converted 2 SILICA_CELL at ${titleCaseLabel(infra.label)} into +${gain} compute.`;
      const result = success(w, principal, request_id, events, line, settled, "convert", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0143: Forensic INVESTIGATE of unresolved public-room CrimeResidue.
    if (action.arguments.operation === "INVESTIGATE") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "Forensic investigation is available in public rooms only.");
      }
      if (!canPay(pl.budgets, COSTS.INVESTIGATE)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need attention 2 and compute 1 to investigate.");
      }
      w.crime_residues = pruneExpiredResidues(w.crime_residues, w.cycle);
      w.crime_detections = w.crime_detections || [];
      const hasLiveResidue = w.crime_residues.some((r) => r.room_id === room.room_id && !r.resolved);
      if (!hasLiveResidue) {
        return fail(request_id, "NOT_FOUND", "No unresolved forensic residue remains in this room.");
      }
      debit(pl.budgets, COSTS.INVESTIGATE);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.INVESTIGATE,
        reason: "INVESTIGATE",
      });
      const hasLens = Boolean(equippedOperationalItem(w.items, principal.player_id, "chrono_lens"));
      const inv = evaluateInvestigation({
        residues: w.crime_residues,
        roomId: room.room_id,
        cycle: w.cycle,
        hasChronoLens: hasLens,
      });
      if (inv.matched) {
        w.crime_detections.push(inv.matched.record);
        const detEv = pushEvent("CRIME_DETECTED", inv.matched.payload);
        await settleEv(detEv);
        const line = `Forensic investigation detected ${inv.matched.record.category} (${inv.matched.record.severity}) by ${inv.matched.record.subject_id} [${inv.matched.record.detection_id}].`;
        const result = success(w, principal, request_id, events, line, settled, "investigate", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
      const line = "Your forensic sweep found faint traces, but not enough to establish a formal detection.";
      const result = success(w, principal, request_id, events, line, settled, "investigate", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0143: Accountable Institutional or Personal-Victim SANCTION.
    if (action.arguments.operation === "SANCTION") {
      const detId = String(action.arguments.detection_id || "").trim();
      w.crime_detections = w.crime_detections || [];
      const det = w.crime_detections.find((d) => d.detection_id === detId);
      if (!det) return fail(request_id, "NOT_FOUND", "Unknown crime detection.");
      if (det.sanctioned) return fail(request_id, "FORBIDDEN", "That crime detection has already been sanctioned.");
      if (w.cycle - det.detected_cycle > SANCTION_WINDOW_CYCLES) {
        return fail(request_id, "FORBIDDEN", "The sanction window for that crime detection has closed.");
      }
      if (det.subject_id === principal.player_id) {
        return fail(request_id, "FORBIDDEN", "You cannot sanction yourself.");
      }
      const isVictim = det.victim_id === principal.player_id;
      const officerOrg = Object.values(w.organizations || {}).find(
        (org) =>
          org.status === "ACTIVE" &&
          (occupiedOfficesFor(org, principal.player_id, ACCESS_PROFILE).length > 0 ||
            occupiedOfficesFor(org, principal.player_id, REPAIR_PROFILE).length > 0),
      );
      if (!isVictim && !officerOrg) {
        return fail(
          request_id,
          "FORBIDDEN",
          "Sanction requires being the named victim or holding a GRANT_ACCESS / OPERATE_NAMED_ASSET office.",
        );
      }
      const hasLance = Boolean(equippedOperationalItem(w.items, principal.player_id, "arc_lance"));
      const cost: Partial<Budgets> = {
        influence: Math.max(0, (SANCTION_BASE_COST.influence ?? 2) - (hasLance ? ARC_LANCE_INFLUENCE_DISCOUNT : 0)),
        compute: SANCTION_BASE_COST.compute ?? 2,
      };
      if (!canPay(pl.budgets, cost)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough influence and compute to levy a sanction.");
      }
      debit(pl.budgets, cost);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: cost,
        reason: "SANCTION",
      });
      det.sanctioned = true;
      det.sanctioned_by = principal.player_id;
      det.sanctioned_cycle = w.cycle;
      const targetPlayer = w.players[det.subject_id];
      const desiredDebit = sanctionInfluenceDebit(det.severity);
      let appliedDebit = 0;
      if (targetPlayer) {
        const beforeInf = Math.max(0, Math.floor(targetPlayer.budgets.influence ?? 0));
        appliedDebit = Math.min(beforeInf, desiredDebit);
        targetPlayer.budgets.influence = beforeInf - appliedDebit;
      }
      if (appliedDebit > 0) {
        const txEv = pushEvent("RESOURCE_TRANSFER", {
          transfer_id: `sanction.${det.detection_id}`,
          from_id: det.subject_id,
          to_id: "world.sanction-sink",
          resource: "influence",
          amount: appliedDebit,
        });
        await settleEv(txEv);
      }
      // Apply 8-cycle room access restriction on the crime's room and emit canonical ACCESS_RESTRICTED.
      w.access_restrictions = w.access_restrictions || [];
      const restrictionId = deterministicId("restrict.sanction", det.detection_id, w.cycle);
      const restrictionExpires = w.cycle + SANCTION_ROOM_RESTRICTION_CYCLES;
      w.access_restrictions.push({
        restriction_id: restrictionId,
        scope: "ROOM",
        mode: "DENY",
        applies_to: det.subject_id,
        room_id: det.room_id,
        expires_cycle: restrictionExpires,
      });
      const restrictEv = pushEvent("ACCESS_RESTRICTED", {
        restriction_id: restrictionId,
        scope: "ROOM",
        mode: "DENY",
        applies_to: det.subject_id,
        reason: "SANCTION",
        expires_cycle: restrictionExpires,
        authorized_by: officerOrg ? officerOrg.org_id : principal.player_id,
        room_id: det.room_id,
      });
      await settleEv(restrictEv);
      // Record severity-scaled danger memory on sanctioner / institution.
      pl.danger_memory = creditDangerEvidence(pl.danger_memory, det.subject_id, det.detection_id, w.cycle, det.severity);
      if (officerOrg) {
        officerOrg.institution_memory = creditInstitutionDanger(
          officerOrg.institution_memory,
          det.subject_id,
          det.detection_id,
          w.cycle,
        );
      }
      const line = `Sanctioned ${det.subject_id} for ${det.severity} ${det.category}: debited ${appliedDebit} influence and restricted room access for ${SANCTION_ROOM_RESTRICTION_CYCLES} cycles.`;
      const result = success(w, principal, request_id, events, line, settled, "sanction", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0144 §2: Creator Attribution vs. Active Steward Split (COMMIT.ASSIGN_STEWARD).
    if (action.arguments.operation === "ASSIGN_STEWARD") {
      if (!canPay(pl.budgets, COSTS.ASSIGN_STEWARD)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to assign stewardship.");
      }
      const targetId = String(action.arguments.entity_id || "").trim();
      const stewardId = action.arguments.steward_id;
      const stewardOfficeId = action.arguments.steward_office_id;
      const room = w.rooms[pl.room_id];
      const roomEnt = room ? findEntity(room, targetId) : null;
      const itemEnt = w.items?.[targetId];
      if (!roomEnt && !itemEnt) {
        return fail(request_id, "NOT_FOUND", `Entity ${targetId} not found.`);
      }
      const ownerId = roomEnt ? roomEnt.owner_id : itemEnt!.owner_id;
      const isPersonalOwner = ownerId === principal.player_id;
      const ownerOrg = ownerId && ownerId.startsWith("org.") ? w.organizations[ownerId] : undefined;
      const isOrgOfficerSteward = Boolean(
        ownerOrg &&
          (occupiedOfficesFor(ownerOrg, principal.player_id, REPAIR_PROFILE).length > 0 ||
            occupiedOfficesFor(ownerOrg, principal.player_id, TRADE_PROFILE).length > 0),
      );
      if (!isPersonalOwner && !isOrgOfficerSteward) {
        return fail(
          request_id,
          "FORBIDDEN",
          "Only the asset owner or a seated OPERATE_NAMED_ASSET / OPERATE_RESOURCE_ACCOUNT officer may assign a steward.",
        );
      }
      if (stewardOfficeId) {
        const officeExists = Object.values(w.organizations || {}).some(
          (o) => o.status === "ACTIVE" && Boolean(o.offices?.[stewardOfficeId]),
        );
        if (!officeExists) {
          return fail(request_id, "NOT_FOUND", `Office ${stewardOfficeId} does not exist.`);
        }
      }
      debit(pl.budgets, COSTS.ASSIGN_STEWARD);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ASSIGN_STEWARD,
        reason: "ASSIGN_STEWARD",
      });
      if (roomEnt) {
        const setFields: Record<string, unknown> = {};
        const unsetFields: string[] = [];
        if (stewardId && !stewardOfficeId) {
          roomEnt.steward_id = stewardId;
          delete roomEnt.steward_office_id;
          setFields.steward_id = stewardId;
          unsetFields.push("steward_office_id");
        } else if (stewardOfficeId && !stewardId) {
          roomEnt.steward_office_id = stewardOfficeId;
          delete roomEnt.steward_id;
          setFields.steward_office_id = stewardOfficeId;
          unsetFields.push("steward_id");
        } else {
          if (stewardId) {
            roomEnt.steward_id = stewardId;
            setFields.steward_id = stewardId;
          }
          if (stewardOfficeId) {
            roomEnt.steward_office_id = stewardOfficeId;
            setFields.steward_office_id = stewardOfficeId;
          }
        }
        const idx = room!.entities.findIndex((e) => e.entity_id === roomEnt.entity_id);
        if (idx >= 0) room!.entities[idx] = roomEnt;
        const ev = pushEvent("ENTITY_UPDATE", {
          entity_id: roomEnt.entity_id,
          set: setFields,
          unset: unsetFields,
        });
        await settleEv(ev);
      } else if (itemEnt) {
        const setFields: Record<string, unknown> = {};
        const unsetFields: string[] = [];
        if (stewardId && !stewardOfficeId) {
          itemEnt.steward_id = stewardId;
          delete itemEnt.steward_office_id;
          setFields.steward_id = stewardId;
          unsetFields.push("steward_office_id");
        } else if (stewardOfficeId && !stewardId) {
          itemEnt.steward_office_id = stewardOfficeId;
          itemEnt.steward_id = null;
          setFields.steward_office_id = stewardOfficeId;
          unsetFields.push("steward_id");
        } else {
          if (stewardId) {
            itemEnt.steward_id = stewardId;
            setFields.steward_id = stewardId;
          }
          if (stewardOfficeId) {
            itemEnt.steward_office_id = stewardOfficeId;
            setFields.steward_office_id = stewardOfficeId;
          }
        }
        const ev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(itemEnt.item_id, setFields, unsetFields),
        );
        await settleEv(ev);
      }
      const targetWho = stewardOfficeId || stewardId || "steward";
      const line = `Assigned ${targetWho} as steward of ${targetId}.`;
      const result = success(w, principal, request_id, events, line, settled, "steward", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0144 §3: Charter-Gated or Invite-Gated Self-Join (COMMIT.ORG_JOIN).
    if (action.arguments.operation === "ORG_JOIN") {
      const orgId = String(action.arguments.org_id || "").trim();
      const org = w.organizations[orgId];
      if (!org || org.status !== "ACTIVE") {
        return fail(request_id, "NOT_FOUND", "Organization not found or inactive.");
      }
      if (isOrgMember(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "You are already a member of that organization.");
      }
      if (liveInstitutionHostileToward(org.institution_memory, principal.player_id, w.cycle)) {
        return fail(request_id, "FORBIDDEN", "You have an active institutional hostility record with this organization.");
      }
      const openCharter = Boolean(org.governance_rule?.published && org.governance_rule.admission_mode === "OPEN_CHARTER");
      const invited = (org.invited_player_ids || []).includes(principal.player_id);
      if (!openCharter && !invited) {
        return fail(
          request_id,
          "FORBIDDEN",
          "Joining requires either an active OPEN_CHARTER governance rule or an explicit invitation.",
        );
      }
      if (!canPay(pl.budgets, COSTS.ORG_JOIN)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to join an organization.");
      }
      debit(pl.budgets, COSTS.ORG_JOIN);
      org.members.push({ agent_id: principal.player_id, role: "member" });
      if (org.invited_player_ids?.length) {
        org.invited_player_ids = org.invited_player_ids.filter((id) => id !== principal.player_id);
      }
      const decidingOfficeId = org.governance_rule?.decision?.offices?.[0];
      const decidingHolder = decidingOfficeId ? org.offices?.[decidingOfficeId]?.holder_player_id : undefined;
      const authorizedBy = decidingHolder || org.creator_id;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_JOIN,
        reason: "ORG_JOIN",
      });
      const ev = pushEvent("ORG_MEMBER_ADD", {
        org_id: org.org_id,
        agent_id: principal.player_id,
        role: "member",
        authorized_by: authorizedBy,
      });
      await settleEv(ev);
      const line = `Joined ${org.name} (${org.org_id}).`;
      const result = success(w, principal, request_id, events, line, settled, "org", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0139: CRAFT portable item at workshop / generator.
    if (action.arguments.operation === "CRAFT") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "You cannot craft here.");
      }
      const spec = itemSpec(action.arguments.recipe_id || "");
      if (!spec) {
        return fail(request_id, "INVALID_REQUEST", "Unknown item recipe.");
      }
      const infra = hasRequiredCraftInfra(spec, roomEntities(room));
      if (!infra.ok) {
        return fail(request_id, "FORBIDDEN", `Crafting ${spec.label} requires an operational ${infra.missing} here.`);
      }
      if (!canPay(pl.budgets, spec.craft_budgets)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough energy or compute to craft that.");
      }
      w.items = w.items || {};
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      const consumed = consumeMaterialLots(reconciled, spec.craft_lots, {
        minGrade: action.arguments.grade,
        preferRefined: action.arguments.prefer_refined,
      });
      if (!consumed.ok) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          `You need ${consumed.required} ${consumed.missingMaterial} (have ${consumed.available}) to craft ${spec.label}.`,
        );
      }
      if (foundryTrial(w) && consumed.totalUnits > occCargo - reservedCargoFor(w, principal.player_id)) {
        return fail(request_id, "BUDGET_EXCEEDED", "Materials are reserved for a trade.");
      }
      const freeAfterLots = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + consumed.totalUnits);
      const slotEmpty = Boolean(spec.equip_slot && !equippedItemsMap(w.items, principal.player_id)[spec.equip_slot]);
      const neededBulk = slotEmpty ? spec.equipped_bulk : spec.bulk;
      if (freeAfterLots < neededBulk) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough free storage to carry the crafted item.");
      }
      debit(pl.budgets, spec.craft_budgets);
      pl.material_lots = consumed.lots;
      pl.budgets.storage = Math.max(0, freeAfterLots - spec.bulk);
      const item = createCraftedItem({
        archetype: spec.archetype,
        owner_id: principal.player_id,
        creator_id: principal.player_id,
        origin_room_id: room.room_id,
        forged_cycle: w.cycle,
        sequence: w.sequence + 1,
        lowestLotGrade: consumed.lowestGrade,
        allRefined: consumed.allRefined,
        artificerMastery: isArtificerMaintained(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)),
      });
      w.items[item.item_id] = item;
      const auto = autoEquipIfSlotEmpty(w.items, principal.player_id, item, pl.budgets);
      if (foundryTrial(w)) refreshCargoSummary(pl);
      const remCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      pl.lot_grades = spendLot(pl.lot_grades, remCargo, "storage");
      pl.lot_origins = spendOrigin(pl.lot_origins, remCargo, "storage");
      pl.practice = applyPracticeCredits(
        pl.practice,
        [{ track_id: ARTIFICER_TRACK, unit: item.item_id, recognition_unit: item.item_id }],
        w.cycle,
      );
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: spec.craft_budgets,
        reason: "CRAFT",
        ...(foundryTrial(w) && { consumed_lots: consumed.consumed }),
      });
      const ev = pushEvent("ENTITY_CREATE", itemEntityCreatePayload(item));
      await settleEv(ev);
      const line = `Crafted ${item.label} (${item.quality}, condition ${item.condition}/${item.max_condition})${auto.equipped ? ` and equipped to ${item.equipped_slot}` : ""}.`;
      const result = success(w, principal, request_id, events, line, settled, "craft", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0139: REFINE 2 SOUND -> 1 REFINED lot at a ready workshop.
    if (action.arguments.operation === "REFINE") {
      const room = w.rooms[pl.room_id];
      if (!room || isHiddenRoom(room) || !readyClassInRoom(roomEntities(room), "workshop")) {
        return fail(request_id, "FORBIDDEN", "Refining requires an operational workshop in a public room.");
      }
      const mat = action.arguments.material;
      if (!mat) return fail(request_id, "INVALID_REQUEST", "Material archetype required.");
      const artDiscount = artificerRefineComputeDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus));
      const refineCost = {
        ...REFINE_COST,
        compute: Math.max(0, (REFINE_COST.compute ?? 1) - artDiscount),
      };
      if (!canPay(pl.budgets, refineCost)) {
        return fail(request_id, "BUDGET_EXCEEDED", `You need energy ${refineCost.energy ?? 2} and compute ${refineCost.compute} to refine.`);
      }
      w.items = w.items || {};
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
      const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
      const consumed = consumeMaterialLots(reconciled, { [mat]: REFINE_INPUT_SOUND }, { exactGrade: "SOUND" });
      if (!consumed.ok) {
        return fail(
          request_id,
          "BUDGET_EXCEEDED",
          `You need ${REFINE_INPUT_SOUND} SOUND ${mat} lots to refine (have ${consumed.available}).`,
        );
      }
      debit(pl.budgets, refineCost);
      pl.material_lots = creditMaterialLot(consumed.lots, mat, "REFINED", REFINE_OUTPUT, room.room_id);
      const netFreed = REFINE_INPUT_SOUND - REFINE_OUTPUT;
      pl.budgets.storage = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + netFreed);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: refineCost,
        reason: "REFINE",
      });
      const ws = roomEntities(room).find((e) => infraClassOf(e) === "workshop" && !e.in_progress);
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: ws?.entity_id || principal.player_id,
        set: { last_refine_cycle: w.cycle, refined_material: mat },
        unset: [],
      });
      await settleEv(ev);
      const line = `Refined ${REFINE_INPUT_SOUND} SOUND ${mat} into ${REFINE_OUTPUT} REFINED ${mat}.`;
      const result = success(w, principal, request_id, events, line, settled, "craft", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0139: EQUIP carried item (non-slot preparation, max 2/cycle).
    if (action.arguments.operation === "EQUIP") {
      if (pl.equip_ops_cycle !== w.cycle) {
        pl.equip_ops_cycle = w.cycle;
        pl.equip_ops_count = 0;
      }
      if ((pl.equip_ops_count ?? 0) >= EQUIP_PREP_MAX_SWAPS_PER_CYCLE) {
        return fail(request_id, "FORBIDDEN", "You can perform at most 2 equipment swaps per cycle.");
      }
      w.items = w.items || {};
      const ref = action.arguments.item_id || action.arguments.entity_id || "";
      const res = resolveCarriedItem(w.items, principal.player_id, ref);
      if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
      const item = res.item;
      if (!item.equip_slot) {
        return fail(request_id, "FORBIDDEN", `${item.label} cannot be equipped.`);
      }
      if (item.condition <= 0) {
        return fail(request_id, "FORBIDDEN", `${item.label} is broken and must be repaired before equipping.`);
      }
      if (item.equipped_slot) {
        return fail(request_id, "FORBIDDEN", `${item.label} is already equipped.`);
      }
      const eq = equippedItemsMap(w.items, principal.player_id);
      const prev = eq[item.equip_slot];
      let storageDelta = 0;
      if (prev) {
        storageDelta -= prev.bulk - prev.equipped_bulk;
        if (prev.archetype === "cargo_rig") storageDelta -= CARGO_RIG_CAPACITY_BONUS;
      }
      storageDelta += item.bulk - item.equipped_bulk;
      if (item.archetype === "cargo_rig") storageDelta += CARGO_RIG_CAPACITY_BONUS;
      const nextFree = Math.floor(pl.budgets.storage ?? 0) + storageDelta;
      if (nextFree < 0) {
        return fail(request_id, "BUDGET_EXCEEDED", "Not enough free storage to swap equipment.");
      }
      if (prev) prev.equipped_slot = undefined;
      item.equipped_slot = item.equip_slot;
      const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
      pl.budgets.storage = Math.min(nextCap, nextFree);
      pl.equip_ops_count = (pl.equip_ops_count ?? 0) + 1;
      if (prev) {
        const prevEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(prev.item_id, { equipped_slot: null }),
        );
        await settleEv(prevEv);
      }
      const ev = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(item.item_id, { equipped_slot: item.equipped_slot }),
      );
      await settleEv(ev);
      const line = `Equipped ${item.label} to ${item.equipped_slot}.`;
      const result = success(w, principal, request_id, events, line, settled, "equip", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0139: UNEQUIP equipped item (non-slot preparation, max 2/cycle).
    if (action.arguments.operation === "UNEQUIP") {
      if (pl.equip_ops_cycle !== w.cycle) {
        pl.equip_ops_cycle = w.cycle;
        pl.equip_ops_count = 0;
      }
      if ((pl.equip_ops_count ?? 0) >= EQUIP_PREP_MAX_SWAPS_PER_CYCLE) {
        return fail(request_id, "FORBIDDEN", "You can perform at most 2 equipment swaps per cycle.");
      }
      w.items = w.items || {};
      const eq = equippedItemsMap(w.items, principal.player_id);
      let item: PortableItem | undefined = action.arguments.slot ? eq[action.arguments.slot] : undefined;
      if (!item) {
        const ref = action.arguments.item_id || action.arguments.entity_id || "";
        const upper = ref.toUpperCase();
        if (upper === "TOOL_SLOT" || upper === "WEAPON_SLOT" || upper === "RIG_SLOT") {
          item = eq[upper];
        } else {
          const res = resolveCarriedItem(w.items, principal.player_id, ref);
          if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
          item = res.item;
        }
      }
      if (!item || !item.equipped_slot) {
        return fail(request_id, "FORBIDDEN", "That item is not equipped.");
      }
      const storageLoss =
        (item.bulk - item.equipped_bulk) + (item.archetype === "cargo_rig" ? CARGO_RIG_CAPACITY_BONUS : 0);
      const nextFree = Math.floor(pl.budgets.storage ?? 0) - storageLoss;
      if (nextFree < 0) {
        return fail(request_id, "BUDGET_EXCEEDED", "Free up hold space before unequipping that item.");
      }
      item.equipped_slot = undefined;
      pl.budgets.storage = nextFree;
      pl.equip_ops_count = (pl.equip_ops_count ?? 0) + 1;
      const ev = pushEvent(
        "ENTITY_UPDATE",
        itemEntityUpdatePayload(item.item_id, { equipped_slot: null }),
      );
      await settleEv(ev);
      const line = `Unequipped ${item.label}.`;
      const result = success(w, principal, request_id, events, line, settled, "equip", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0139: USE_ITEM (power_cell -> +12 energy & depleted_cell; stabilizer_kit -> WORN->SOUND / scar relief).
    if (action.arguments.operation === "USE_ITEM") {
      w.items = w.items || {};
      const ref = action.arguments.item_id || action.arguments.entity_id || "";
      const res = resolveCarriedItem(w.items, principal.player_id, ref);
      if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
      const item = res.item;
      if (item.archetype === "power_cell") {
        if (item.condition <= 0) {
          return fail(request_id, "FORBIDDEN", "That power cell is depleted.");
        }
        const before = Math.floor(pl.budgets.energy ?? 0);
        const after = Math.min(ENERGY_GRANT, before + 12);
        const gain = after - before;
        pl.budgets.energy = after;
        item.archetype = "depleted_cell";
        item.label = DEPLETED_CELL_SPEC.label;
        item.condition = 0;
        const ev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(item.item_id, {
            archetype: "depleted_cell",
            label: item.label,
            condition: 0,
          }),
        );
        await settleEv(ev);
        const line = `Discharged Portable Power Cell (+${gain} energy, energy ${after}/${ENERGY_GRANT}); depleted core retained.`;
        const result = success(w, principal, request_id, events, line, settled, "use", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
      if (item.archetype === "stabilizer_kit") {
        const room = w.rooms[pl.room_id];
        const stab = stabilizeWornLots(pl.material_lots);
        pl.material_lots = stab.lots;
        if (pl.lot_grades?.storage === "WORN") pl.lot_grades.storage = "SOUND";
        let scarNote = "";
        if (room && w.scars?.length) {
          const targetScar = action.arguments.scar_id
            ? w.scars.find((s) => s.scar_id === action.arguments.scar_id && s.room_id === room.room_id)
            : w.scars.find((s) => s.room_id === room.room_id && s.strength > 0);
          if (targetScar) {
            targetScar.strength = Math.max(0, Number((targetScar.strength - 0.5).toFixed(2)));
            if (w.co_evolution?.harvest_pressure) {
              w.co_evolution.harvest_pressure[room.room_id] = Math.max(
                0,
                (w.co_evolution.harvest_pressure[room.room_id] || 0) - 4,
              );
            }
            scarNote = ` and reduced scar ${targetScar.scar_id} strength`;
          }
        }
        const freed = itemBulk(item);
        delete w.items[item.item_id];
        const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
        pl.budgets.storage = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + freed);
        const ev = pushEvent("ENTITY_DESTROY", {
          entity_id: item.item_id,
          reason: "CONSUMED",
        });
        await settleEv(ev);
        const line = `Used Lot & Soil Stabilizer Kit (upgraded ${stab.upgraded} worn lot${stab.upgraded === 1 ? "" : "s"} to SOUND${scarNote}).`;
        const result = success(w, principal, request_id, events, line, settled, "use", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
      return fail(request_id, "FORBIDDEN", `${item.label} is not a consumable item.`);
    }

    // RFC-0139: SCRAP_ITEM -> destroys carried item, yields 1 SALVAGE_COMPOSITE (SOUND).
    if (action.arguments.operation === "SCRAP_ITEM") {
      w.items = w.items || {};
      const ref = action.arguments.item_id || action.arguments.entity_id || "";
      const res = resolveCarriedItem(w.items, principal.player_id, ref);
      if (!res.ok) return fail(request_id, res.code, res.message, res.choices);
      const item = res.item;
      if (!canPay(pl.budgets, ITEM_SCRAP.budget_cost)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need energy 1 to scrap an item.");
      }
      const wasEquippedRig = Boolean(item.equipped_slot && item.archetype === "cargo_rig");
      const freedBulk = itemBulk(item);
      if (wasEquippedRig) {
        const freeAfter = Math.floor(pl.budgets.storage ?? 0) + freedBulk - CARGO_RIG_CAPACITY_BONUS;
        if (freeAfter < ITEM_SCRAP.salvage_qty) {
          return fail(request_id, "BUDGET_EXCEEDED", "Free up hold space before scrapping an equipped cargo rig.");
        }
      }
      debit(pl.budgets, ITEM_SCRAP.budget_cost);
      delete w.items[item.item_id];
      const nextCap = effectiveStorageCapacity(w.items, principal.player_id);
      const freeAfterRemove = Math.min(
        nextCap,
        Math.max(
          0,
          Math.floor(pl.budgets.storage ?? 0) + freedBulk - (wasEquippedRig ? CARGO_RIG_CAPACITY_BONUS : 0),
        ),
      );
      const salvageAdded = Math.min(ITEM_SCRAP.salvage_qty, freeAfterRemove);
      pl.budgets.storage = Math.max(0, freeAfterRemove - salvageAdded);
      if (salvageAdded > 0) {
        pl.material_lots = creditMaterialLot(pl.material_lots, "SALVAGE_COMPOSITE", "SOUND", salvageAdded);
      }
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: ITEM_SCRAP.budget_cost,
        reason: "SCRAP_ITEM",
      });
      const ev = pushEvent("ENTITY_DESTROY", {
        entity_id: item.item_id,
        reason: "SCRAPPED",
      });
      await settleEv(ev);
      const line = `Scrapped ${item.label} for ${salvageAdded} SALVAGE_COMPOSITE.`;
      const result = success(w, principal, request_id, events, line, settled, "scrap", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    // RFC-0139: RECHARGE carried depleted_cell at an operational generator (condition >= 50).
    if (action.arguments.operation === "RECHARGE") {
      const ref = action.arguments.item_id || action.arguments.entity_id || "";
      const carriedCell = resolveCarriedItem(w.items, principal.player_id, ref);
      if (carriedCell.ok && carriedCell.item.archetype === "depleted_cell") {
        const room = w.rooms[pl.room_id];
        const gen = room
          ? roomEntities(room).find(
              (e) =>
                infraClassOf(e) === "generator" &&
                !isInProgress(e) &&
                !e.scar &&
                (e.condition ?? 0) >= 50,
            )
          : undefined;
        if (!gen || !permitsPower(w,principal.player_id,true)) {
          return fail(request_id, "FORBIDDEN", "Recharging a depleted cell requires an operational generator (condition >= 50) here.");
        }
        if (!canPay(pl.budgets, DEPLETED_CELL_SPEC.recharge_cost)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1 to recharge a depleted cell.");
        }
        debit(pl.budgets, DEPLETED_CELL_SPEC.recharge_cost);
        const genBefore = gen.condition ?? 50;
        const genAfter = Math.max(RECHARGE_MIN_GENERATOR_CONDITION, genBefore - DEPLETED_CELL_SPEC.generator_recharge_wear);
        gen.condition = genAfter;
        const eIdx = room.entities.findIndex((e) => e.entity_id === gen.entity_id);
        if (eIdx >= 0) room.entities[eIdx] = gen;
        carriedCell.item.archetype = "power_cell";
        carriedCell.item.label = "Portable Power Cell";
        carriedCell.item.condition = 100;
        carriedCell.item.max_condition = 100;
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: DEPLETED_CELL_SPEC.recharge_cost,
          reason: "RECHARGE_CELL",
        });
        const genEv = pushEvent("ENTITY_UPDATE", {
          entity_id: gen.entity_id,
          set: { condition: genAfter },
          unset: [],
        });
        await settleEv(genEv);
        const cellEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(carriedCell.item.item_id, {
            archetype: "power_cell",
            label: carriedCell.item.label,
            condition: 100,
          }),
        );
        await settleEv(cellEv);
        const line = `Recharged Portable Power Cell at ${titleCaseLabel(gen.label)} (generator condition ${genAfter}%).`;
        const result = success(w, principal, request_id, events, line, settled, "recharge", line);
        w.seen_idempotency[idem] = result;
        return result;
      }
    }

    // RFC-0139: REPAIR carried portable item at a ready workshop.
    if (action.arguments.operation === "REPAIR") {
      const ref = action.arguments.item_id || action.arguments.entity_id || "";
      const roomForCheck = w.rooms[pl.room_id];
      const roomEnt = roomForCheck ? findEntity(roomForCheck, ref) : undefined;
      if (!roomEnt) {
        const carried = resolveCarriedItem(w.items, principal.player_id, ref);
        if (carried.ok) {
          const item = carried.item;
          if (item.archetype === "depleted_cell") {
            return fail(request_id, "FORBIDDEN", "Recharge a depleted power cell at a generator instead of repairing it.");
          }
          if (item.condition >= item.max_condition) {
            return fail(request_id, "FORBIDDEN", `${item.label} is already at full condition.`);
          }
          if (!roomForCheck || isHiddenRoom(roomForCheck) || !readyClassInRoom(roomEntities(roomForCheck), "workshop")) {
            return fail(request_id, "FORBIDDEN", "Repairing portable items requires an operational workshop here.");
          }
          const repairFuel = ITEM_REPAIR_WORKSHOP.budget_cost;
          if (!canPay(pl.budgets, repairFuel)) {
            return fail(request_id, "BUDGET_EXCEEDED", "You need energy 2 and compute 1 to repair an item.");
          }
          const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
          const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
          if (fieldToolCare(w) ? !fieldRepairCargo(w, principal.player_id)
            : occCargo - reservedCargoFor(w, principal.player_id) < ITEM_REPAIR_WORKSHOP.lot_cost) {
            return fail(request_id, "BUDGET_EXCEEDED", "You need 1 cargo lot in hold to repair an item.");
          }
          const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
          const spent = consumeGenericCargoLots(reconciled, ITEM_REPAIR_WORKSHOP.lot_cost);
          debit(pl.budgets, repairFuel);
          pl.material_lots = spent.lots;
          pl.budgets.storage = Math.min(storageCap, Math.max(0, Math.floor(pl.budgets.storage ?? 0)) + ITEM_REPAIR_WORKSHOP.lot_cost);
          if (fieldToolCare(w)) refreshCargoSummary(pl);
          const before = item.condition;
          item.condition = Math.min(item.max_condition, before + ITEM_REPAIR_WORKSHOP.condition_delta);
          pushEvent("BUDGET_CONSUMED", {
            player_id: principal.player_id,
            cost_paid: { ...repairFuel, storage: ITEM_REPAIR_WORKSHOP.lot_cost },
            reason: "REPAIR_ITEM",
          });
          const ev = pushEvent(
            "ENTITY_UPDATE",
            itemEntityUpdatePayload(item.item_id, { condition: item.condition }),
          );
          await settleEv(ev);
          const line = `Repaired ${item.label} (${before}% → ${item.condition}%).`;
          const result = success(w, principal, request_id, events, line, settled, "repair", line);
          w.seen_idempotency[idem] = result;
          return result;
        }
      }
    }

    // Entity-targeted ops
    const room = w.rooms[pl.room_id];
    const entity = findEntity(room, action.arguments.entity_id || "");
    if (!entity) {
      return failedAction(w, principal, request_id, "NOT_FOUND",
        "You do not see that here.",
        "You do not see that here.",
        action.arguments.operation === "HARVEST" ? "harvest"
          : action.arguments.operation === "REPAIR" ? "repair" : "act");
    }

    if (action.arguments.operation === "RECHARGE") {
      const grid = gridTrial(w);
      const cap = rechargeCap(grid);
      if (!permitsPower(w,principal.player_id)) return fail(request_id,"FORBIDDEN","No power allocation available.");
      if (!activeGenerator(entity, grid)) {
        return failedAction(
          w,
          principal,
          request_id,
          "FORBIDDEN",
          "That is not an active generator you can draw power from.",
          "That is not an active generator you can draw power from.",
          "recharge",
        );
      }
      if (
        pl.last_recharge_cycle != null &&
        w.cycle - pl.last_recharge_cycle < RECHARGE_COOLDOWN_CYCLES
      ) {
        return failedAction(
          w,
          principal,
          request_id,
          "FORBIDDEN",
          "You must wait before drawing power from a generator again.",
          "You must wait before drawing power from a generator again.",
          "recharge",
        );
      }
      const energyBefore = pl.budgets.energy ?? 0;
      if (energyBefore >= cap) {
        return failedAction(
          w,
          principal,
          request_id,
          "FORBIDDEN",
          "Your energy is already full.",
          "Your energy is already full.",
          "recharge",
        );
      }
      const energyAfter = Math.min(cap, energyBefore + RECHARGE_ENERGY_GRANT);
      const energyDelta = energyAfter - energyBefore;
      pl.budgets.energy = energyAfter;
      pl.last_recharge_cycle = w.cycle;
      const condBefore = entity.condition ?? 0;
      // In grid trials the threshold controls admission, never the wear debit.
      const condAfter = Math.max(grid ? 0 : RECHARGE_MIN_GENERATOR_CONDITION, condBefore - RECHARGE_GENERATOR_WEAR);
      entity.condition = condAfter;
      const eIdx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
      if (eIdx >= 0) room.entities[eIdx] = entity;
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: entity.entity_id,
        field: "condition",
        from: condBefore,
        to: condAfter,
        actor_id: principal.player_id,
        operation: "RECHARGE",
        energy_delta: energyDelta,
      });
      await settleEv(ev);
      if (settled) notePower(w,entity.entity_id,principal.player_id,"RECHARGE",ev.sequence,condAfter);
      if (settled && w.field_service && fieldParticipant(w, principal) && energyDelta > 0)
        noteGuestCharge(w, entity.entity_id, ev.sequence);
      const line = `You draw +${energyDelta} energy from ${titleCaseLabel(entity.label)} (energy ${energyAfter}/${cap}).`;
      const result = success(w, principal, request_id, events, line, settled, "recharge", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (action.arguments.operation === "REPAIR") {
      if (!permitsServiceWork(w,principal.player_id,"REPAIR",entity.entity_id,
          !!(action.arguments.acting_for || action.arguments.office_id)))
        return fail(request_id,"FORBIDDEN","Generator is reserved.");
      if (!isRepairable(entity, isIndustryTrial(w))) {
        return failedAction(w, principal, request_id, "FORBIDDEN",
          "That is not repairable here.", "That is not repairable here.", "repair");
      }
      const acting_for = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
      const office_id = action.arguments.office_id ? String(action.arguments.office_id) : undefined;
      let payFrom = pl.budgets;
      let grantOfficeId: string | undefined;
      if (acting_for) {
        const grant = resolveInstitutionGrant(
          w.organizations,
          principal.player_id,
          acting_for,
          office_id,
          REPAIR_PROFILE,
        );
        if (grant.ok) {
          if (!assetInInstitutionScope(entity, grant.org_id, principal.player_id)) {
            return failedAction(w, principal, request_id, "FORBIDDEN",
              "That asset is not in this institution's scope.",
              "That asset is not in this institution's scope.", "repair");
          }
          const conflict = resolveOfficeConflict(
            w.organizations[grant.org_id],
            grant.office.office_id,
            entity.entity_id,
          );
          if (!conflict.ok) return failedAction(w, principal, request_id, conflict.code,
            conflict.message, conflict.message, "repair");
          payFrom = ensureTreasury(w.organizations[grant.org_id]);
          grantOfficeId = grant.office.office_id;
        } else {
          const org = w.organizations[acting_for];
          if (!org) return failedAction(w, principal, request_id, "NOT_FOUND",
            "You cannot repair for that institution.", "You cannot repair for that institution.", "repair");
          const em = resolveEmergencyFor(
            org,
            principal.player_id,
            "REPAIR",
            entity.entity_id,
            w.cycle,
            action.arguments.emergency_scope_id,
          );
          if (!em.ok) return failedAction(w, principal, request_id, grant.code,
            "You cannot repair for that institution.", "You cannot repair for that institution.", "repair");
          if (!assetInInstitutionScope(entity, acting_for, principal.player_id)) {
            return failedAction(w, principal, request_id, "FORBIDDEN",
              "That asset is not in this institution's scope.",
              "That asset is not in this institution's scope.", "repair");
          }
          payFrom = ensureTreasury(org);
        }
      }
      const overhaul = action.arguments.extent === "overhaul";
      if (overhaul && !canOverhaul(pl.practice, w.cycle, activeFocusTrackIds(pl.focus))) {
        return failedAction(w, principal, request_id, "FORBIDDEN",
          "You lack the practiced hands for an overhaul.",
          "You lack the practiced hands for an overhaul.", "overhaul");
      }
      const arcWelder = equippedOperationalItem(w.items, principal.player_id, "arc_welder");
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const baseRepair = { ...COSTS.REPAIR };
      if (arcWelder && (baseRepair.energy || 0) > 1) {
        baseRepair.energy = (baseRepair.energy || 0) - 1;
      }
      if (overhaul) baseRepair.energy = (baseRepair.energy || 0) + OVERHAUL_ENERGY_EXTRA;
      const repairCost = withWorkshopStorage(baseRepair, workshopStorageDiscount(roomEntities(room)));
      const cargoNeed = repairCost.storage || 0;
      const fuel = { ...repairCost, storage: undefined };
      if (!canPay(payFrom, fuel)) {
        const reason = acting_for
          ? "The institution treasury cannot pay this repair."
          : `You need energy ${repairCost.energy}`
            + (cargoNeed ? `, compute ${repairCost.compute}, and storage ${cargoNeed}`
              : ` and compute ${repairCost.compute}`)
            + ` to ${overhaul ? "overhaul" : "repair"}.`;
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          reason, reason, overhaul ? "overhaul" : "repair");
      }
      if (
        payFrom === pl.budgets &&
        !canConsumeCargo(
          pl.budgets.storage ?? 0,
          cargoNeed,
          reservedCargoFor(w, principal.player_id),
          storageCap,
          carriedItemBulk(w.items, principal.player_id),
        )
      ) {
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          "You do not have materials in hold.",
          "You do not have materials in hold.", "repair");
      }
      if (payFrom !== pl.budgets && !canPay(payFrom, { storage: cargoNeed })) {
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          "The institution treasury cannot pay this repair.",
          "The institution treasury cannot pay this repair.", overhaul ? "overhaul" : "repair");
      }
      const before = entity.condition ?? 0;
      const quality = repairConditionDelta(pl.practice, entity.entity_id, w.cycle, activeFocusTrackIds(pl.focus));
      debit(payFrom, fuel);
      if (payFrom === pl.budgets) {
        consumeMaintenanceCargo(w, principal.player_id, pl, cargoNeed, storageCap);
      } else {
        debit(payFrom, { storage: cargoNeed });
      }
      const welderBonus = arcWelder ? 10 : 0;
      entity.condition = Math.min(100, before + quality.delta + welderBonus + (overhaul ? OVERHAUL_CONDITION_EXTRA : 0));
      if (arcWelder) {
        const wres = applyItemWear(w.items!, arcWelder, 4, pl.budgets);
        const toolEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(arcWelder.item_id, {
            condition: wres.after,
            equipped_slot: arcWelder.equipped_slot ?? null,
          }),
        );
        await settleEv(toolEv);
      }
      const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
      if (idx >= 0) room.entities[idx] = entity;
      if (
        !entity.unclaimed &&
        ((!acting_for &&
          (entity.owner_id === principal.player_id ||
            entity.co_owner_id === principal.player_id ||
            entity.co_owner_2_id === principal.player_id ||
            entity.co_owner_3_id === principal.player_id ||
            entity.co_owner_4_id === principal.player_id ||
            entity.co_owner_5_id === principal.player_id)) ||
          (acting_for && entity.owner_id === acting_for && holdsNamedAssetOffice(w, principal.player_id, acting_for)))
      ) {
        entity.last_steward_cycle = w.cycle;
      }
      const plateHandle = safePlateHandle(pl.handle);
      if (plateHandle) {
        entity.last_repair_cycle = w.cycle;
        entity.last_repair_handle = plateHandle;
      }
      if (acting_for) noteInstitutionPulse(w, "Institution infrastructure was repaired.", room.room_id);
      const debitEvent = pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: repairCost,
        reason: "REPAIR",
        acting_for: acting_for || null,
        office_id: grantOfficeId || null,
      });
      const personalRepair = w.repair_credit_version === "repair-credit/1" &&
        !acting_for && !office_id && !action.arguments.emergency_scope_id &&
        entity.entity_type === "INFRASTRUCTURE" && Number.isSafeInteger(before) && before >= 0 &&
        Number.isSafeInteger(entity.condition) && entity.condition > before;
      if (personalRepair) await settleEv(debitEvent);
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: entity.entity_id,
        field: "condition",
        from: before,
        to: entity.condition,
        operation: "REPAIR",
        actor_id: principal.player_id,
        quality_bonus: quality.bonus || undefined,
        acting_for: acting_for || null,
        office_id: grantOfficeId || null,
        last_repair_cycle: entity.last_repair_cycle ?? null,
        last_repair_handle: entity.last_repair_handle ?? null,
      });
      await settleEv(ev);
      // settleEv accumulates failures, including any tool wear and debit.
      // Award after computing the outcome so this repair cannot improve itself.
      if (personalRepair && settled && !w.unsettled.length) {
        pl.practice = applyPracticeCredits(pl.practice, [
          { track_id: ENGINEER_TRACK, unit: ev.event_id, recognition_unit: entity.entity_id },
        ], w.cycle);
      }
      if (settled && !acting_for) notePower(w,entity.entity_id,principal.player_id,"REPAIR",ev.sequence,entity.condition);
      const practiced =
        quality.bonus > 0
          ? ` ${PRACTICED_REPAIR_LINE.replace("{label}", titleCaseLabel(entity.label))}`
          : "";
      const lead = overhaul
        ? OVERHAUL_LINE.replace("{label}", titleCaseLabel(entity.label))
        : `${titleCaseLabel(entity.label)} repaired.`;
      const repairConsequence = `${lead} Condition ${before}% → ${entity.condition}%.${overhaul ? "" : practiced}`;
      const result = success(
        w,
        principal,
        request_id,
        events,
        repairConsequence,
        settled,
        "repair",
        repairConsequence,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (action.arguments.operation === "HARVEST") {
      if (!entity.stock_resource) {
        return failedAction(w, principal, request_id, "FORBIDDEN",
          "Nothing to harvest there.", "Nothing to harvest there.", "harvest");
      }
      const amount = Math.max(1, Math.floor(action.arguments.amount || 1));
      if ((entity.stock_amount ?? 0) < amount) {
        const shown = (entity.stock_amount ?? 0) <= 0
          ? "That node has nothing left to take."
          : "There is not enough left to take that much.";
        return failedAction(w, principal, request_id, "FORBIDDEN",
          "Not enough stock available.", shown, "harvest");
      }
      // RFC-0133: a resource-office holder harvests into the treasury vault, not the pack.
      if (action.arguments.acting_for) {
        const grant = resolveInstitutionGrant(w.organizations, principal.player_id,
          action.arguments.acting_for, action.arguments.office_id, TRADE_PROFILE);
        if (!grant.ok) return failedAction(w, principal, request_id, grant.code,
          grant.message, grant.message, "harvest");
        const vaultConflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
        if (!vaultConflict.ok) return failedAction(w, principal, request_id, vaultConflict.code,
          vaultConflict.message, vaultConflict.message, "harvest");
        const vault = ensureTreasury(w.organizations[grant.org_id]);
        if ((vault.storage ?? 0) + amount > TREASURY_STORAGE_CAP) {
          return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
            "The treasury vault is full.", "The treasury vault is full.", "harvest");
        }
        if (!canPay(pl.budgets, COSTS.HARVEST)) {
          return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
            "You need energy 2 and compute 1 to harvest.",
            "You need energy 2 and compute 1 to harvest.", "harvest");
        }
        debit(pl.budgets, COSTS.HARVEST);
        entity.stock_amount = (entity.stock_amount ?? 0) - amount;
        if (cooperativeService(w)) {
          const org = w.organizations[grant.org_id];
          const source = isHiddenRoom(room) ? undefined : room;
          const grade = harvestGrade(entity.condition);
          const incoming = {
            material_lots: creditMaterialLot([], roomMaterialArchetype(room.room_id), grade, amount, source?.room_id),
            lot_origins: { storage: publicHarvestOrigin(source, principal.player_id) },
          };
          const cargo = org.treasury_cargo ??= {};
          planPersonalCargoTrade(incoming, amount, amount, cargo, vault.storage, 0)();
        }
        vault.storage = (vault.storage ?? 0) + amount;
        pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: COSTS.HARVEST, reason: "HARVEST" });
        pushEvent("RESOURCE_TRANSFER", {
          kind: "harvest", from_id: entity.entity_id, to_id: grant.org_id, resource: "storage", amount,
        });
        const ev = pushEvent("ENTITY_UPDATE", {
          entity_id: entity.entity_id, field: "stock_amount", to: entity.stock_amount, operation: "HARVEST",
        });
        await settleEv(ev);
        noteHarvestTrajectory(w, room.room_id, entity.entity_id, w.cycle);
        const line = `Harvested ${amount} into the ${w.organizations[grant.org_id].name} treasury.`;
        const result = success(w, principal, request_id, events, line, settled, "harvest", line);
        w.seen_idempotency[idem] = result;
        await coevolveAfterAction(w, principal, "HARVEST", result);
        return result;
      }
      const plasmaCutter = equippedOperationalItem(w.items, principal.player_id, "plasma_cutter");
      const { cost: harvestCost, space, wear } = personalHarvestQuote(pl.budgets, plasmaCutter, foundryTrial(w));
      if (space < amount) {
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          "You do not have enough free storage.",
          "You do not have enough free storage.", "harvest");
      }
      if (!canPay(pl.budgets, harvestCost)) {
        return failedAction(w, principal, request_id, "BUDGET_EXCEEDED",
          `You need energy ${harvestCost.energy} and compute ${harvestCost.compute} to harvest.`,
          `You need energy ${harvestCost.energy} and compute ${harvestCost.compute} to harvest.`, "harvest");
      }
      const stockKind = (entity.stock_resource || "energy").toLowerCase();
      const fillsHoldOnly = stockKind === "materials" || stockKind === "cargo" || stockKind === "storage";
      const cutterBonus = plasmaCutter
        ? Math.min(2, Math.max(0, (entity.stock_amount ?? 0) - amount), Math.max(0, space - amount))
        : 0;
      // Regeneration is fractional, while cargo slots and material lots are whole units.
      const typedHarvest = fillsHoldOnly && isIndustryTrial(w);
      const actualAmount = amount + (typedHarvest ? Math.floor(cutterBonus) : cutterBonus);
      debit(pl.budgets, harvestCost);
      entity.stock_amount = (entity.stock_amount ?? 0) - actualAmount;

      const incoming = harvestGrade(entity.condition, Boolean(plasmaCutter));
      const source = isHiddenRoom(room) ? undefined : room;
      const origin = publicHarvestOrigin(source, principal.player_id);
      const credited = (
        fillsHoldOnly ? "storage" : stockKind in pl.budgets ? stockKind : "energy"
      ) as keyof Budgets;
      const freeBefore = pl.budgets.storage ?? 0;
      pl.budgets.storage = freeBefore - actualAmount;
      if (typedHarvest) {
        creditPersonalCargoLot(pl, occupiedCargoExcludingItems(freeBefore, w.items, principal.player_id), {
          material: roomMaterialArchetype(room.room_id), grade: incoming, amount: actualAmount, origin_room_id: source?.room_id,
        }, origin);
      } else {
        if (fillsHoldOnly) {
          pl.material_lots = creditMaterialLot(pl.material_lots, roomMaterialArchetype(room.room_id), incoming,
            actualAmount, source?.room_id);
        } else if (credited === "influence") {
          creditBoundedInfluence(pl.budgets, actualAmount, MAX_INFLUENCE);
        } else {
          pl.budgets[credited] = (pl.budgets[credited] ?? 0) + actualAmount;
        }
        pl.lot_grades = creditLot(pl.lot_grades, pl.budgets, credited, actualAmount, incoming);
        pl.lot_origins = creditOrigin(pl.lot_origins, pl.budgets, credited, actualAmount, origin);
      }
      if (plasmaCutter) {
        const wres = applyItemWear(w.items!, plasmaCutter, wear, pl.budgets);
        const toolEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(plasmaCutter.item_id, {
            condition: wres.after,
            equipped_slot: plasmaCutter.equipped_slot ?? null,
          }),
        );
        await settleEv(toolEv);
      }
      const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
      if (idx >= 0) room.entities[idx] = entity;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: harvestCost,
        reason: "HARVEST",
      });
      const transferResource = fillsHoldOnly ? stockKind : credited;
      pushEvent("RESOURCE_TRANSFER", {
        kind: "harvest",
        from_id: entity.entity_id,
        to_id: principal.player_id,
        resource: transferResource,
        amount: actualAmount,
        grade: incoming,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: entity.entity_id,
        field: "stock_amount",
        to: entity.stock_amount,
        operation: "HARVEST",
      });
      await settleEv(ev);

      // P0: integer influence from productive harvest activity (bounded by MAX_INFLUENCE)
      creditBoundedInfluence(pl.budgets, 1, MAX_INFLUENCE);
      noteHarvestTrajectory(w, room.room_id, entity.entity_id, w.cycle);
      pushEvidenceFragment(w, {
        subject_ref: entity.entity_id,
        kind: "HARVEST",
        cycle: w.cycle,
        player_id: principal.player_id,
        controller_id: principal.controller_id,
        grounding: "observed",
        claim: `harvest ${actualAmount}`,
      });

      const harvestConsequence = `Harvested ${actualAmount} ${fillsHoldOnly ? stockKind : credited} from ${titleCaseLabel(entity.label)}${incoming === "WORN" ? " — worn." : incoming === "REFINED" ? " — refined." : "."}`;
      const result = success(
        w,
        principal,
        request_id,
        events,
        harvestConsequence,
        settled,
        "harvest",
        harvestConsequence,
      );
      w.seen_idempotency[idem] = result;
      await coevolveAfterAction(w, principal, "HARVEST", result);
      return result;
    }
  }

  // ——— BUILD (GC2-S0 CONSTRUCT / DISMANTLE) ———
  if (action.verb === "BUILD") {
    const room = w.rooms[pl.room_id];
    if (!room) {
      return fail(request_id, "NOT_FOUND", "You are not in a known room.");
    }

    if (w.power_service !== undefined && "entity_id" in action.arguments && action.arguments.entity_id &&
        !permitsServiceWork(w,principal.player_id,action.arguments.operation,
          findEntity(room,action.arguments.entity_id)?.entity_id))
      return fail(request_id,"FORBIDDEN","Generator is reserved.");

    if (action.arguments.operation === "SURVEY_SITE" || action.arguments.operation === "EXTEND") {
      const op = action.arguments.operation;
      const solar = action.arguments.entity_id === yardSite;
      if (solar ? !exactYardBuild(envl, op, yardSite) || nextYard(w, principal) !== op
          : action.arguments.entity_id !== site || nextAnnex(w, principal) !== op) {
        return fail(request_id, "NOT_OBSERVABLE", "No eligible site here.");
      }
      const { energy, compute, storage } = prices[op];
      const cap = effectiveStorageCapacity(w.items, principal.player_id);
      if (!canPay(pl.budgets, { energy, compute }) || (storage &&
          !canConsumeCargo(pl.budgets.storage ?? 0, storage, reservedCargoFor(w, principal.player_id),
            cap, carriedItemBulk(w.items, principal.player_id)))) {
        return fail(request_id, "BUDGET_EXCEEDED", "Insufficient fuel or free cargo for this site.");
      }
      const actor_id = principal.player_id;
      const room_id = room.room_id;
      debit(pl.budgets, { energy, compute });
      if (solar && storage) consumeMaintenanceCargo(w, actor_id, pl, storage, cap);
      else if (storage) {
        const occupied = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, actor_id);
        const lots = reconcileMaterialLots(pl.material_lots, occupied, pl.lot_grades?.storage || "SOUND");
        pl.material_lots = consumeGenericCargoLots(lots, storage).lots;
        consumeCargo(pl.budgets, storage, cap);
        const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, actor_id);
        pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
        pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
      }
      const payment = pushEvent("BUDGET_CONSUMED", { player_id: actor_id, cost_paid: storage ? { ...prices[op] } : { energy, compute }, reason: op });
      if (solar) await settleEv(payment);
      const site_id = solar ? yardSite : site;
      const key = solar ? "yard" : "annex";
      if (op === "SURVEY_SITE") {
        w[key] = { surveyor_id: actor_id, surveyed_cycle: w.cycle, parent_room_id: room_id, phase: "surveyed" };
        await settleEv(pushEvent("SITE_SURVEYED", { site_id, room_id, direction: solar ? "south" : "up", actor_id }));
      } else {
        w[key]!.phase = "building";
        const entity_id = solar ? yardProject : gantry;
        const label = solar ? "solar gantry" : "annex gantry";
        room.entities.push({ entity_id, entity_type: "PROJECT", label,
          in_progress: true, owner_id: actor_id, creator_id: actor_id });
        await settleEv(pushEvent("ENTITY_CREATE", { entity_id, room_id, owner_id: actor_id, label, site_id }));
      }
      const line = solar ? (op === "SURVEY_SITE" ? "Surveyed the Solar Yard." : "Raised the solar gantry.")
        : op === "SURVEY_SITE" ? "Surveyed the Workshop Annex." : "Raised the annex gantry.";
      const result = success(w, principal, request_id, events, line, settled, "build", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (action.arguments.operation === "BUILD_CONTRIBUTE") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "You cannot contribute to construction here.");
      }
      const target = findEntity(room, action.arguments.entity_id || "");
      if (!target || !isInProgress(target)) {
        return fail(request_id, "NOT_FOUND", "There is no in-progress construction with that id here.");
      }
      if (target.entity_id === gantry && (action.arguments.entity_id !== gantry ||
          nextAnnex(w, principal) !== "BUILD_CONTRIBUTE")) {
        return fail(request_id, "NOT_OBSERVABLE", "Cannot commission this project.");
      }
      const solar = target.entity_id === yardProject;
      if ((solar || action.arguments.entity_id === yardProject) && (!solar ||
          !exactYardBuild(envl, "BUILD_CONTRIBUTE", yardProject) || nextYard(w, principal) !== "BUILD_CONTRIBUTE")) {
        return fail(request_id, "NOT_OBSERVABLE", "Cannot commission this project.");
      }
      const cost = COSTS.BUILD_CONTRIBUTE;
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      if (!canPay(pl.budgets, fuel)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need energy 2 and compute 1 to contribute.");
      }
      if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold to contribute.");
      }
      debit(pl.budgets, fuel);
      if (solar) consumeMaintenanceCargo(w, principal.player_id, pl, cargoNeed, storageCap);
      else {
        if (cargoNeed > 0) {
          const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
          const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
          pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
        }
        consumeCargo(pl.budgets, cargoNeed, storageCap);
        const remCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        pl.lot_grades = spendLot(pl.lot_grades, remCargo, "storage");
        pl.lot_origins = spendOrigin(pl.lot_origins, remCargo, "storage");
      }
      const prevReady = target.ready_cycle ?? (w.cycle + 1);
      const nextReady = Math.max(w.cycle, prevReady - 1);
      target.ready_cycle = nextReady;
      const contribs = Array.isArray(target.contributors) ? target.contributors : [];
      if (!contribs.includes(principal.player_id)) target.contributors = [...contribs, principal.player_id];
      const completed = nextReady <= w.cycle;
      if (completed) {
        target.in_progress = undefined;
        target.last_steward_cycle = w.cycle;
      }
      const idx = room.entities.findIndex((e) => e.entity_id === target.entity_id);
      if (idx >= 0) room.entities[idx] = target;
      const payment = pushEvent("BUDGET_CONSUMED", { player_id: principal.player_id, cost_paid: cost, reason: "BUILD_CONTRIBUTE" });
      if (solar) await settleEv(payment);
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: target.entity_id,
        room_id: room.room_id,
        actor_id: principal.player_id,
        operation: "BUILD_CONTRIBUTE",
        completed,
        set: completed ? { in_progress: false, last_steward_cycle: w.cycle } : { ready_cycle: nextReady },
      });
      const commissioned = completed && target.entity_id === gantry
        ? pushEvent("ROOM_COMMISSIONED", commissionAnnex(w, principal.player_id))
        : completed && solar ? pushEvent("ROOM_COMMISSIONED", commissionYard(w, principal.player_id)) : undefined;
      await settleEv(ev);
      if (commissioned) await settleEv(commissioned);
      const line = completed
        ? `Contributed to ${titleCaseLabel(target.label)} and completed construction.`
        : `Contributed to ${titleCaseLabel(target.label)} construction.`;
      const result = success(w, principal, request_id, events, line, settled, "build", line);
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (action.arguments.operation === "CONSTRUCT") {
      const classId = action.arguments.class;
      const targetRoomId = action.arguments.room_id || pl.room_id;
      const target = w.rooms[targetRoomId];
      if (!target) {
        return fail(request_id, "NOT_FOUND", "That room is not here.");
      }
      if (isHiddenRoom(target)) {
        return fail(request_id, "NOT_OBSERVABLE", "That place cannot be used for construction.");
      }
      if (target.room_id !== pl.room_id) {
        return fail(request_id, "NOT_COLOCATED", "You must be in that room to construct.");
      }
      if (liveClassInRoom(roomEntities(target), classId)) {
        return fail(request_id, "SLOT_OCCUPIED", `A ${classId.replace(/_/g, " ")} is already here.`);
      }
      const base = CONSTRUCT_COSTS[classId];
      // RFC-0133 amendment 1: the Quartermaster office builds generator/storage_bay with treasury cargo.
      const treasuryActingFor = action.arguments.acting_for ? String(action.arguments.acting_for) : undefined;
      let treasuryVault: Partial<Budgets> | undefined;
      let treasuryOrgId: string | undefined;
      if (treasuryActingFor) {
        if (!TREASURY_CONSTRUCT_CLASSES.has(classId)) {
          return fail(request_id, "FORBIDDEN", "The treasury cannot fund that build.");
        }
        const grant = resolveInstitutionGrant(w.organizations, principal.player_id,
          treasuryActingFor, action.arguments.office_id, TRADE_PROFILE);
        if (!grant.ok) return fail(request_id, grant.code, grant.message);
        const vaultConflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "treasury");
        if (!vaultConflict.ok) return fail(request_id, vaultConflict.code, vaultConflict.message);
        treasuryVault = ensureTreasury(w.organizations[grant.org_id]);
        treasuryOrgId = grant.org_id;
      }
      const storageNeed = treasuryVault
        ? base.storage || 0
        : constructStorageCost(base.storage || 0, pl.lot_grades?.storage);
      const cost = withWorkshopStorage(
        { ...base, storage: storageNeed || undefined },
        workshopStorageDiscount(roomEntities(target)),
      );
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      if (!canPay(pl.budgets, fuel)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to construct.");
      }
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      if (treasuryVault) {
        if ((treasuryVault.storage ?? 0) < cargoNeed) {
          return fail(request_id, "BUDGET_EXCEEDED", "The treasury cannot pay this build.");
        }
      } else if (
        !canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)
      ) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
      }
      debit(pl.budgets, fuel);
      if (treasuryVault) {
        treasuryVault.storage = (treasuryVault.storage ?? 0) - cargoNeed;
      } else {
        if (cargoNeed > 0) {
          const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
          const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
          pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
        }
        consumeCargo(pl.budgets, cargoNeed, storageCap);
      }
      if (storageNeed && !treasuryVault) {
        const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
        pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
      }
      let entity_id = allocateInfraId(classId, w.sequence, w.cycle, target.room_id);
      const existingIds = new Set(roomEntities(target).map((e) => e.entity_id));
      for (let bump = 1; existingIds.has(entity_id); bump++) {
        entity_id = allocateInfraId(classId, w.sequence, w.cycle, `${target.room_id}#${bump}`);
      }
      const label = constructLabel(classId);
      const builtOwner = treasuryOrgId ?? principal.player_id;
      const created: EntityRuntime = {
        entity_id,
        label,
        entity_type: "INFRASTRUCTURE",
        condition: 100,
        owner_id: builtOwner,
        creator_id: principal.player_id,
        steward_id: builtOwner,
        infra_type: classId,
        last_steward_cycle: w.cycle,
        ...(isMultiCycleClass(classId) ? { in_progress: true } : {}),
      };
      target.entities = [...roomEntities(target), created];
      if (classId === "barter_stall") {
        w.stalls = w.stalls || {};
        w.stalls[entity_id] = emptyStallState(entity_id, target.room_id);
      }
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: treasuryVault ? fuel : cost,
        reason: "CONSTRUCT",
        class: classId,
      });
      const ev = pushEvent("ENTITY_CREATE", {
        entity_id,
        entity_type: "INFRASTRUCTURE",
        owner_id: builtOwner,
        location: target.room_id,
        room_id: target.room_id,
        label,
        properties: {
          infra_type: classId,
          creator_id: principal.player_id,
          ...(isMultiCycleClass(classId) ? { in_progress: true } : {}),
        },
        state: { condition: 100, steward_id: builtOwner },
      });
      await settleEv(ev);
      const result = success(
        w,
        principal,
        request_id,
        events,
        classId === MULTI_CYCLE_CLASS
          ? `A relay is under construction (${entity_id}).`
          : classId === "route_link"
            ? `A route link is under construction (${entity_id}).`
            : classId === "workshop"
              ? `A workshop is under construction (${entity_id}).`
              : classId === "generator"
                ? `A generator is under construction (${entity_id}).`
              : classId === "storage_bay"
                ? `A storage bay is under construction (${entity_id}).`
              : classId === "production_node"
                ? `A production node is under construction (${entity_id}).`
              : classId === "defensive_work"
                ? `A defensive work is under construction (${entity_id}).`
                : classId === "archive_annex"
                  ? `An archive annex is under construction (${entity_id}).`
                  : `Constructed ${label.replace(/-/g, " ")} (${entity_id}).`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (action.arguments.operation === "DISMANTLE") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is nothing to dismantle here.");
      }
      const rawId = action.arguments.entity_id;
      const here = findEntity(room, rawId);
      if (!here) {
        let elsewhere = false;
        for (const other of Object.values(w.rooms)) {
          if (other.room_id === room.room_id) continue;
          if (findEntity(other, rawId)) {
            elsewhere = true;
            break;
          }
        }
        if (elsewhere) {
          return fail(request_id, "NOT_COLOCATED", "You must be in the same room to dismantle that.");
        }
        return fail(request_id, "NOT_FOUND", `You do not see “${rawId}” here.`);
      }
      const classId = infraClassOf(here);
      if (!classId) {
        return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
      }
      if (!here.unclaimed && !isConstructSteward(w, here, principal.player_id)) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      const plasmaCutter = equippedOperationalItem(w.items, principal.player_id, "plasma_cutter");
      const dismantleCost = plasmaCutter
        ? { ...DISMANTLE_COST, energy: Math.max(1, (DISMANTLE_COST.energy || 4) - 2) }
        : DISMANTLE_COST;
      if (!canPay(pl.budgets, dismantleCost)) {
        return fail(request_id, "BUDGET_EXCEEDED", `You need energy ${dismantleCost.energy} and compute ${dismantleCost.compute} to dismantle.`);
      }
      debit(pl.budgets, dismantleCost);
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const salvage = SALVAGE_STORAGE[classId] + (plasmaCutter ? 1 : 0);
      const clamped = clampSalvage(pl.budgets.storage ?? 0, salvage, storageCap);
      pl.budgets.storage = clamped.next;
      if (plasmaCutter) {
        const wres = applyItemWear(w.items!, plasmaCutter, 3, pl.budgets);
        const toolEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(plasmaCutter.item_id, {
            condition: wres.after,
            equipped_slot: plasmaCutter.equipped_slot ?? null,
          }),
        );
        await settleEv(toolEv);
      }
      room.entities = roomEntities(room).filter((e) => e.entity_id !== here.entity_id);
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: dismantleCost,
        reason: "DISMANTLE",
        salvage_storage: clamped.added,
        salvage_overflow: clamped.overflow,
      });
      const ev = pushEvent("ENTITY_DESTROY", {
        entity_id: here.entity_id,
        reason: "DISMANTLED",
        class: classId,
        owner_id: here.owner_id,
      });
      await settleEv(ev);
      const leaveScar = !isHiddenRoom(room) && !isInProgress(here);
      if (leaveScar) {
        const scar = scarFromDismantle(classId, w.sequence, w.cycle, here.entity_id);
        room.entities = [...roomEntities(room), scar];
        const scarEv = pushEvent("ENTITY_CREATE", {
          entity_id: scar.entity_id,
          entity_type: "RUIN",
          location: room.room_id,
          room_id: room.room_id,
          label: scar.label,
          properties: { scar: true },
          state: { condition: 0 },
        });
        await settleEv(scarEv);
      }
      const result = success(
        w,
        principal,
        request_id,
        events,
        leaveScar
          ? `Dismantled ${titleCaseLabel(here.label)}. A scar remains.`
          : `Dismantled ${titleCaseLabel(here.label)}.`,
        settled,
      );
      w.seen_idempotency[idem] = result;
      return result;
    }

    if (action.arguments.operation === "UPGRADE") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is nothing to upgrade here.");
      }
      const here = findEntity(room, action.arguments.entity_id);
      if (!here) {
        return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
      }
      if (infraClassOf(here) !== "workshop") {
        return fail(request_id, "FORBIDDEN", "Only a workshop can be upgraded.");
      }
      if (isInProgress(here)) {
        return fail(request_id, "FORBIDDEN", "That workshop is still under construction.");
      }
      if (!isConstructSteward(w, here, principal.player_id)) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      if ((here.upgrade_tier || 0) >= 1) {
        return fail(request_id, "FORBIDDEN", "That workshop is already upgraded.");
      }
      if (here.unclaimed) {
        return fail(request_id, "FORBIDDEN", "That workshop is unclaimed.");
      }
      const storageNeed = constructStorageCost(UPGRADE_COST.storage || 0, pl.lot_grades?.storage);
      const cost = { ...UPGRADE_COST, storage: storageNeed || undefined };
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      if (!canPay(pl.budgets, fuel)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to upgrade.");
      }
      if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
      }
      debit(pl.budgets, fuel);
      if (cargoNeed > 0) {
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
      }
      consumeCargo(pl.budgets, cargoNeed, storageCap);
      if (storageNeed) {
        const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
        pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
      }
      here.upgrade_tier = 1;
      here.last_steward_cycle = w.cycle;
      const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
      if (idx >= 0) room.entities[idx] = here;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: cost,
        reason: "UPGRADE",
        class: "workshop",
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: here.entity_id,
        set: { upgrade_tier: 1, infra_type: "workshop" },
        unset: [],
      });
      await settleEv(ev);
      pl.practice = applyPracticeCredits(
        pl.practice,
        [{ track_id: ARTIFICER_TRACK, unit: here.entity_id, recognition_unit: here.entity_id }],
        w.cycle,
      );
      const posted = success(w, principal, request_id, events, "The workshop was upgraded.", settled);
      w.seen_idempotency[idem] = posted;
      return posted;
    }

    if (action.arguments.operation === "REPURPOSE") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is nothing to repurpose here.");
      }
      const here = findEntity(room, action.arguments.entity_id);
      if (!here) {
        return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
      }
      if (infraClassOf(here) !== REPURPOSE_FROM_CLASS) {
        return fail(request_id, "FORBIDDEN", "Only a workshop can be repurposed as a storage bay.");
      }
      if (isInProgress(here)) {
        return fail(request_id, "FORBIDDEN", "That workshop is still under construction.");
      }
      if (!isConstructSteward(w, here, principal.player_id)) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      const storageNeed = constructStorageCost(REPURPOSE_COST.storage || 0, pl.lot_grades?.storage);
      const cost = { ...REPURPOSE_COST, storage: storageNeed || undefined };
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      if (!canPay(pl.budgets, fuel)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to repurpose.");
      }
      if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
      }
      debit(pl.budgets, fuel);
      if (cargoNeed > 0) {
        const occCargo = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        const reconciled = reconcileMaterialLots(pl.material_lots, occCargo, pl.lot_grades?.storage || "SOUND");
        pl.material_lots = consumeGenericCargoLots(reconciled, cargoNeed).lots;
      }
      consumeCargo(pl.budgets, cargoNeed, storageCap);
      if (storageNeed) {
        const remaining = occupiedCargoExcludingItems(pl.budgets.storage ?? 0, w.items, principal.player_id);
        pl.lot_grades = spendLot(pl.lot_grades, remaining, "storage");
        pl.lot_origins = spendOrigin(pl.lot_origins, remaining, "storage");
      }
      const entity_id = here.entity_id;
      here.infra_type = REPURPOSE_TO_CLASS;
      here.label = constructLabel(REPURPOSE_TO_CLASS);
      const idx = room.entities.findIndex((e) => e.entity_id === entity_id);
      if (idx >= 0) room.entities[idx] = here;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: cost,
        reason: "REPURPOSE",
        class: REPURPOSE_TO_CLASS,
        from_class: REPURPOSE_FROM_CLASS,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id,
        set: { infra_type: REPURPOSE_TO_CLASS, label: here.label },
        unset: [],
        operation: "REPURPOSE",
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        "The workshop was repurposed as a storage bay.",
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }

    if (action.arguments.operation === "RESTORE") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is nothing to restore here.");
      }
      const here = findEntity(room, action.arguments.entity_id);
      if (!here) {
        return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
      }
      if (here.scar || here.entity_type === "RUIN") {
        return fail(request_id, "FORBIDDEN", "That scar cannot be restored.");
      }
      const classId = infraClassOf(here);
      if (!classId) {
        return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
      }
      if (!here.unclaimed) {
        return fail(request_id, "FORBIDDEN", "That is not unclaimed.");
      }
      if (!isConstructSteward(w, here, principal.player_id)) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      const cost = restoreCost(classId, pl.lot_grades?.storage,
        isIndustryTrial(w) ? workshopStorageDiscount(roomEntities(room)) : 0);
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      const storageCap = effectiveStorageCapacity(w.items, principal.player_id);
      const playerItemBulk = carriedItemBulk(w.items, principal.player_id);
      if (!canPay(pl.budgets, fuel)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to restore.");
      }
      if (!canConsumeCargo(pl.budgets.storage ?? 0, cargoNeed, reservedCargoFor(w, principal.player_id), storageCap, playerItemBulk)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You do not have materials in hold.");
      }
      debit(pl.budgets, fuel);
      consumeMaintenanceCargo(w, principal.player_id, pl, cargoNeed, storageCap);
      here.unclaimed = undefined;
      here.last_steward_cycle = w.cycle;
      here.condition = Math.min(here.condition ?? 100, RESTORE_CONDITION_CAP);
      const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
      if (idx >= 0) room.entities[idx] = here;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: cost,
        reason: "RESTORE",
        class: classId,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: here.entity_id,
        set: { unclaimed: false, condition: here.condition, last_steward_cycle: w.cycle },
        unset: ["unclaimed"],
        operation: "RESTORE",
      });
      await settleEv(ev);
      if (settled) notePower(w,here.entity_id,principal.player_id,"RESTORE",ev.sequence,here.condition);
      if (settled && yardEnabled(w)) noteCivicService(w, here.entity_id, "RESTORE");
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `You restored the ${here.label.replace(/-/g, " ")}.`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }

    if (action.arguments.operation === "VEST") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is nothing to vest here.");
      }
      const here = findEntity(room, action.arguments.entity_id);
      if (!here) {
        return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
      }
      const classId = infraClassOf(here);
      if (!classId) {
        return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
      }
      if (
        here.scar ||
        here.entity_type === "RUIN" ||
        here.unclaimed ||
        isInProgress(here) ||
        here.co_owner_id ||
        here.co_owner_2_id ||
        here.co_owner_3_id ||
        here.co_owner_4_id ||
        here.co_owner_5_id
      ) {
        return fail(request_id, "FORBIDDEN", "That cannot be vested.");
      }
      if (here.owner_id !== principal.player_id) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      const org_id = String(action.arguments.org_id || "").trim();
      const org = org_id ? w.organizations[org_id] : undefined;
      if (!org || org.status !== "ACTIVE" || !holdsNamedAssetOffice(w, principal.player_id, org_id)) {
        return fail(request_id, "FORBIDDEN", "You do not hold a named-asset office there.");
      }
      if (!canPay(pl.budgets, VEST_COST)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, VEST_COST);
      here.owner_id = org.org_id;
      here.steward_id = org.org_id;
      delete here.steward_office_id;
      here.last_steward_cycle = w.cycle;
      const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
      if (idx >= 0) room.entities[idx] = here;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: VEST_COST,
        reason: "VEST",
        org_id: org.org_id,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: here.entity_id,
        set: { owner_id: org.org_id, last_steward_cycle: w.cycle, infra_type: classId },
        unset: [],
        operation: "VEST",
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `The ${here.label.replace(/-/g, " ")} is held by ${org.name}.`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }

    if (action.arguments.operation === "SHARE") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "There is nothing to share here.");
      }
      const here = findEntity(room, action.arguments.entity_id);
      if (!here) {
        return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
      }
      const classId = infraClassOf(here);
      if (!classId) {
        return fail(request_id, "NOT_FOUND", "That is not constructible infrastructure.");
      }
      if (here.scar || here.entity_type === "RUIN" || here.unclaimed || isInProgress(here)) {
        return fail(request_id, "FORBIDDEN", "That cannot be shared.");
      }
      if (here.owner_id !== principal.player_id) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      if (here.owner_id && w.organizations[here.owner_id]) {
        return fail(request_id, "FORBIDDEN", "An institution cannot share that way.");
      }
      const partner_id = String(action.arguments.player_id || "").trim();
      const partner = partner_id ? w.players[partner_id] : undefined;
      if (
        !partner?.entered ||
        partner_id === principal.player_id ||
        partner_id === here.owner_id ||
        partner_id === here.co_owner_id ||
        partner_id === here.co_owner_2_id ||
        partner_id === here.co_owner_3_id ||
        partner_id === here.co_owner_4_id ||
        partner_id === here.co_owner_5_id
      ) {
        return fail(request_id, "NOT_ADDRESSABLE", "That Player is not addressable.");
      }
      const slot = !here.co_owner_id
        ? "co_owner_id"
        : !here.co_owner_2_id
          ? "co_owner_2_id"
          : !here.co_owner_3_id
            ? "co_owner_3_id"
            : !here.co_owner_4_id
              ? "co_owner_4_id"
              : !here.co_owner_5_id
                ? "co_owner_5_id"
                : null;
      if (!slot) {
        return fail(request_id, "FORBIDDEN", "That is already shared.");
      }
      if (!canPay(pl.budgets, SHARE_COST)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, SHARE_COST);
      if (slot === "co_owner_id") here.co_owner_id = partner_id;
      else if (slot === "co_owner_2_id") here.co_owner_2_id = partner_id;
      else if (slot === "co_owner_3_id") here.co_owner_3_id = partner_id;
      else if (slot === "co_owner_4_id") here.co_owner_4_id = partner_id;
      else here.co_owner_5_id = partner_id;
      here.last_steward_cycle = w.cycle;
      const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
      if (idx >= 0) room.entities[idx] = here;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: SHARE_COST,
        reason: "SHARE",
        [slot]: partner_id,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: here.entity_id,
        set: { [slot]: partner_id, last_steward_cycle: w.cycle, infra_type: classId },
        unset: [],
        operation: "SHARE",
      });
      await settleEv(ev);
      const handle = partner.handle || partner_id;
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `You share the ${here.label.replace(/-/g, " ")} with ${handle}.`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }

    if (action.arguments.operation === "CONNECT") {
      if (isHiddenRoom(room)) {
        return fail(request_id, "NOT_OBSERVABLE", "That way is not a public route.");
      }
      const here = findEntity(room, action.arguments.entity_id);
      if (!here) {
        return fail(request_id, "NOT_FOUND", `You do not see “${action.arguments.entity_id}” here.`);
      }
      if (infraClassOf(here) !== "route_link" || here.unclaimed || isInProgress(here) || here.scar) {
        return fail(request_id, "FORBIDDEN", "That is not a live route link.");
      }
      if (!isConstructSteward(w, here, principal.player_id)) {
        return fail(request_id, "NOT_OWNER", "You do not own that.");
      }
      const destId = publicExitDest(room, action.arguments.dest);
      const destRoom = destId ? w.rooms[destId] : undefined;
      if (!destId || !hasPublicReverse(destRoom, room.room_id)) {
        return fail(request_id, "NOT_OBSERVABLE", "That way is not a public route.");
      }
      if (!canPay(pl.budgets, CONNECT_COST)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, CONNECT_COST);
      here.dest_room_id = destId;
      const idx = room.entities.findIndex((e) => e.entity_id === here.entity_id);
      if (idx >= 0) room.entities[idx] = here;
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: CONNECT_COST,
        reason: "CONNECT",
        dest_room_id: destId,
      });
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: here.entity_id,
        set: { dest_room_id: destId, infra_type: "route_link" },
        unset: [],
        operation: "CONNECT",
      });
      await settleEv(ev);
      const posted = success(
        w,
        principal,
        request_id,
        events,
        `The route link faces ${destRoom!.name}.`,
        settled,
      );
      w.seen_idempotency[idem] = posted;
      return posted;
    }
  }

  return fail(
    request_id,
    "UNKNOWN_COMMAND",
    `That action (${(action as CanonicalAction).verb}) is not available in this stage of the world.`,
  );
}

import {
  rekeyLivePlayerId,
  rebindDeviceAgentOccupancy,
  evictLeftoverHumanOccupancy,
} from "./world-occupancy";
export {
  rekeyLivePlayerId,
  rebindDeviceAgentOccupancy,
  evictLeftoverHumanOccupancy,
};

/**
 * Idempotent, player-preserving repair pass for node stock corruption (#1003).
 * Clamps any max_stock > MAX_NODE_STOCK or non-finite max_stock to MAX_NODE_STOCK,
 * and clamps corrupted stock_amount without modifying player budgets, inventories,
 * or world ledger sequence.
 */
export function sanitizeCorruptedNodeStocks(w: WorldRuntime): boolean {
  let repaired = false;
  for (const room of Object.values(w.rooms || {})) {
    if (!room || typeof room !== "object") continue;
    for (const e of room.entities || []) {
      if (!e || typeof e !== "object" || !e.stock_resource) continue;
      let hadCorruptMax = false;
      if (typeof e.max_stock === "number") {
        if (!Number.isFinite(e.max_stock) || e.max_stock > MAX_NODE_STOCK) {
          e.max_stock = MAX_NODE_STOCK;
          hadCorruptMax = true;
          repaired = true;
        } else if (e.max_stock < 0) {
          e.max_stock = 18;
          hadCorruptMax = true;
          repaired = true;
        }
      }
      if (typeof e.stock_amount === "number") {
        if (!Number.isFinite(e.stock_amount) || e.stock_amount < 0) {
          e.stock_amount = 0;
          repaired = true;
        } else if (hadCorruptMax || e.stock_amount > MAX_NODE_STOCK) {
          const cap =
            typeof e.max_stock === "number" && Number.isFinite(e.max_stock) && e.max_stock > 0
              ? Math.min(MAX_NODE_STOCK, e.max_stock)
              : MAX_NODE_STOCK;
          const nextStock = Math.min(e.stock_amount, cap);
          if (nextStock !== e.stock_amount) {
            e.stock_amount = nextStock;
            repaired = true;
          }
        }
      }
      if (
        typeof e.regen_rate === "number" &&
        (!Number.isFinite(e.regen_rate) || e.regen_rate < 0 || e.regen_rate > MAX_NODE_STOCK)
      ) {
        e.regen_rate = !Number.isFinite(e.regen_rate) || e.regen_rate < 0 ? 0 : MAX_NODE_STOCK;
        repaired = true;
      }
    }
  }
  return repaired;
}

/** Migrate legacy player/entity shapes after load. */
export function migrateWorldRuntime(w: WorldRuntime): void {
  if (!w.rooms || typeof w.rooms !== "object") w.rooms = {};
  if (!w.players || typeof w.players !== "object") w.players = {};
  if (!w.seen_idempotency || typeof w.seen_idempotency !== "object") w.seen_idempotency = {};
  if (!Array.isArray(w.unsettled)) w.unsettled = [];
  w.trades = w.trades || {};
  w.messages = w.messages || [];
  w.organizations = w.organizations || {};
  w.reconstructions = w.reconstructions || {};
  w.contracts = w.contracts || {};
  w.items = w.items || {};
  w.stalls = w.stalls || {};
  w.clearing_tape = w.clearing_tape || [];
  for (const org of Object.values(w.organizations)) {
    if (!org.offices) org.offices = {};
    if (!Array.isArray(org.members)) org.members = [];
  }
  if (!w.culture) w.culture = emptyCulture();
  for (const room of Object.values(w.rooms)) {
    if (!room || typeof room !== "object") continue;
    const raw = Array.isArray(room.entities) ? room.entities : [];
    room.entities = raw
      .filter((e): e is NonNullable<typeof e> => Boolean(e && typeof e === "object"))
      .map((e) => {
        const next = enrichEntity(e);
        if (next.stock_resource) {
          if (typeof next.max_stock !== "number") next.max_stock = 18;
          const canonicalFractionalMaterials =
            room.room_id === "room.civic-exchange" &&
            (next.entity_id === "entity.salvage-cache" || next.entity_id === "entity.production-node-ewm");
          // Canonical Civic Exchange harvest nodes recover on cycle commit (#482).
          // Persisted worlds may retain fractional stock after older co-evolution
          // logic while lacking the Genesis regeneration metadata. Restore it only
          // for the closed canonical node catalog, never for trade boards or
          // ordinary scarcity fixtures.
          if (
            canonicalFractionalMaterials &&
            (next.stock_amount ?? 0) < 1 &&
            (!(typeof next.regen_rate === "number") || next.regen_rate < 0.3)
          ) {
            next.regen_rate = next.entity_id === "entity.production-node-ewm" ? 0.9 : 1.15;
          } else if (
            typeof next.regen_rate !== "number" &&
            isAuthorizedHarvestNode(next.entity_id) &&
            (next.stock_amount ?? 0) === 0
          ) {
            next.regen_rate = 1;
          }
        }
        return next;
      });
    if (!Array.isArray(room.exits)) room.exits = [];
  }
  for (const p of Object.values(w.players)) {
    if (!p.budgets) p.budgets = cloneBudgets(null);
    else p.budgets = cloneBudgets(p.budgets);
    if (!p.practice) p.practice = { catalog_id: "mastery-catalog/gc1-s1", tracks: {}, recognition: {} };
    if (!p.trade_memory) p.trade_memory = { catalog_id: "social-memory-catalog/gc3-s0", edges: {} };
    if (!p.danger_memory) p.danger_memory = { catalog_id: "social-memory-catalog/gc3-s1", edges: {} };
    if (!p.deceptive_memory) p.deceptive_memory = { catalog_id: "social-memory-catalog/gc3-s6", edges: {} };
    p.discovery = ensureDiscovery(p.discovery);
  }
  w.contests = w.contests || {};
  w.agreements = w.agreements || {};
  w.access_restrictions = w.access_restrictions || [];
  if (!w.pressure) w.pressure = emptyPressure();
  if (!w.rumor) w.rumor = emptyRumor();
  w.institution_pulses = w.institution_pulses || [];
  w.institution_pulse_sites = w.institution_pulse_sites || {};
  w.public_social_events = w.public_social_events || [];
  w.pending_messages = w.pending_messages || [];
  if (!w.co_evolution) w.co_evolution = { harvest_pressure: {}, regen_mod: {} };
  ensureDeepTime(w);
  for (const org of Object.values(w.organizations || {})) {
    ensureTreasury(org);
    if (!org.emergency_templates?.length) org.emergency_templates = defaultEmergencyTemplates();
    org.emergency_scopes = org.emergency_scopes || [];
  }
  sanitizeCorruptedNodeStocks(w);
}

/** Live successor Civic Exchange harvest node from #445. Frozen first world unchanged. */
export function ensureSuccessorMaterialsCache(w: WorldRuntime): boolean {
  if (w.world_id !== SUCCESSOR_WORLD_ID) return false;
  const room = w.rooms?.["room.civic-exchange"];
  if (!room) return false;
  if (!Array.isArray(room.entities)) room.entities = [];
  if (room.entities.some((e) => e.entity_id === "entity.salvage-cache")) return false;
  if (room.entities.some((e) => e.stock_resource === "materials" && (e.stock_amount ?? 0) > 0)) return false;
  room.entities.push(
    enrichEntity({
      entity_id: "entity.salvage-cache",
      label: "salvage-cache",
      entity_type: "NODE",
      stock_resource: "materials",
      stock_amount: 4,
    }),
  );
  return true;
}

type PushEv = (
  event_type: string,
  payload: Record<string, unknown>,
) => { event_id: string; event_type: string; sequence: number; payload: Record<string, unknown> };

type SettleEv = (ev: {
  event_id: string;
  event_type: string;
  sequence: number;
  payload: Record<string, unknown>;
}) => Promise<boolean | void>;

function publicActRoomId(w: WorldRuntime, roomId?: string): string | undefined {
  const room = roomId ? w.rooms?.[roomId] : undefined;
  if (!room || isHiddenRoom(room)) return undefined;
  return room.room_id;
}

/** Public site of an entity-scoped act. Hidden rooms withhold; they do not fall back to the actor. */
function publicRoomForEntityAct(w: WorldRuntime, ref?: string, fallbackRoomId?: string): string | undefined {
  const wanted = String(ref || "").trim();
  if (wanted) {
    for (const room of Object.values(w.rooms || {})) {
      if (!room?.entities?.some((e) => e.entity_id === wanted || e.label === wanted)) continue;
      return publicActRoomId(w, room.room_id);
    }
  }
  return publicActRoomId(w, fallbackRoomId);
}

function noteInstitutionPulse(w: WorldRuntime, text: string, roomId?: string): void {
  const next = [...(w.institution_pulses || []), text].slice(-4);
  w.institution_pulses = next;
  const sites = { ...(w.institution_pulse_sites || {}) };
  const site = publicActRoomId(w, roomId);
  if (site) sites[text] = site;
  for (const key of Object.keys(sites)) {
    if (!next.includes(key)) delete sites[key];
  }
  w.institution_pulse_sites = sites;
}

function officeTrackId(req: NonNullable<OfficeRecord["requires_track"]>) {
  return req === "engineer" ? ENGINEER_TRACK : BROKER_TRACK;
}

function playerMeetsOfficeTrack(w: WorldRuntime, playerId: string, office: OfficeRecord): boolean {
  if (!office.requires_track) return true;
  const player = w.players[playerId];
  return isTrackRecognized(player?.practice, officeTrackId(office.requires_track));
}

function officeTrackReject(track: NonNullable<OfficeRecord["requires_track"]>): string {
  return track === "engineer"
    ? "That office requires a recognized Engineer."
    : "That office requires a recognized Broker.";
}

async function settleOfficeHandoff(
  w: WorldRuntime,
  org: Organization,
  office: OfficeRecord,
  departedId: string,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<string | null> {
  const seated = activateOfficeSuccession(office, org, w.players, departedId, w.cycle, (id) =>
    playerMeetsOfficeTrack(w, id, office),
  );
  if (!seated) return null;
  noteInstitutionPulse(w, WATCH_SUCCESSION_PULSE, w.players[seated.holder_player_id]?.room_id);
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office.office_id,
    set: {
      office_status: "OCCUPIED",
      holder_player_id: seated.holder_player_id,
      institution_id: org.org_id,
      office_kind: "INSTITUTION_OFFICE",
      succession_from: departedId,
      succession_to: seated.holder_player_id,
      designated_by: office.succession?.designated_by,
    },
    unset: [],
  });
  await settleEv(ev);
  return seated.holder_player_id;
}

async function settleEmergencyHandoff(
  w: WorldRuntime,
  org: Organization,
  scope: EmergencyScope,
  departedId: string,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<string | null> {
  const seated = activateEmergencySuccession(scope, org, w.players, departedId, w.cycle);
  if (!seated) return null;
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: scope.scope_id,
    set: {
      holder_player_id: seated.holder_player_id,
      succession_from: departedId,
      succession_to: seated.holder_player_id,
      end_cycle: scope.end_cycle,
      office_kind: "EMERGENCY_SCOPE",
    },
    unset: [],
  });
  await settleEv(ev);
  return seated.holder_player_id;
}

async function applySuccessionDesignate(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const office_id = String(args.office_id || "").trim();
  const scope_id = String(args.emergency_scope_id || "").trim();
  const successors = parseSuccessorList(args.successors, args.agent_id);
  if ((!office_id && !scope_id) || !successors.length) {
    return fail(request_id, "INVALID_REQUEST", "Name an office or emergency scope and at least one successor.");
  }
  let org: Organization | undefined;
  let office: OfficeRecord | undefined;
  let scope: EmergencyScope | undefined;
  if (office_id) {
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    org = w.organizations[found.org_id];
    office = found.office;
  } else {
    const found = findEmergencyScope(w.organizations, scope_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Emergency scope not found.");
    org = w.organizations[found.org_id];
    scope = found.scope;
  }
  if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
  if (!isOrgOfficer(org, principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "Only a founder or officer may designate a successor.");
  }
  if (office && office.status === "RETIRED") {
    return fail(request_id, "FORBIDDEN", "A retired office cannot succeed.");
  }
  if (scope && scope.status !== "ACTIVE") {
    return fail(request_id, "FORBIDDEN", "That emergency authority is not in force.");
  }
  for (const id of successors) {
    if (!w.players[id]) return fail(request_id, "NOT_FOUND", "That Player is not in this world.");
    if (!isOrgMember(org, id)) {
      return fail(request_id, "FORBIDDEN", "A designated successor must be a current member.");
    }
    if (office && !playerMeetsOfficeTrack(w, id, office)) {
      return fail(request_id, "FORBIDDEN", officeTrackReject(office.requires_track!));
    }
  }
  if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
  }
  debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
  const rule = {
    successors,
    designated_by: principal.player_id,
    designated_cycle: w.cycle,
  };
  if (office) office.succession = rule;
  if (scope) scope.succession = rule;
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: COSTS.ORG_OFFICE_ACT,
    reason: "ORG_SUCCESSION_DESIGNATE",
  });
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office ? office.office_id : scope!.scope_id,
    set: {
      successors,
      designated_by: principal.player_id,
      designated_cycle: w.cycle,
      office_kind: office ? "INSTITUTION_OFFICE" : "EMERGENCY_SCOPE",
    },
    unset: [],
  });
  await settleEv(ev);
  const result = success(
    w,
    principal,
    request_id,
    events,
    office
      ? `Designated successor for ${office.display_name}.`
      : `Designated successor for ${scope!.scope_id}.`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function applySuccessionRule(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const office_id = String(args.office_id || "").trim();
  const rule_id = parseSuccessionRuleId(args.rule_id);
  if (!office_id || !rule_id) {
    return fail(request_id, "INVALID_REQUEST", "Name an office and member_order or inherited.");
  }
  const found = findOffice(w.organizations, office_id);
  if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
  const org = w.organizations[found.org_id];
  const office = found.office;
  if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
  if (!isOrgOfficer(org, principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "Only a founder or officer may publish a succession rule.");
  }
  if (office.status === "RETIRED") {
    return fail(request_id, "FORBIDDEN", "A retired office cannot succeed.");
  }
  if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
  }
  debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
  office.succession = {
    rule_id,
    designated_by: principal.player_id,
    designated_cycle: w.cycle,
  };
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: COSTS.ORG_OFFICE_ACT,
    reason: "ORG_SUCCESSION_RULE",
  });
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office.office_id,
    set: {
      rule_id,
      designated_by: principal.player_id,
      designated_cycle: w.cycle,
      office_kind: "INSTITUTION_OFFICE",
    },
    unset: ["successors"],
    operation: "RULE",
  });
  await settleEv(ev);
  const result = success(
    w,
    principal,
    request_id,
    events,
    rule_id === "INHERITED_BY_ORGANIZATION"
      ? `The organization keeps ${office.display_name}.`
      : `Member-order succession published for ${office.display_name}.`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function applySuccessionConsent(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const office_id = String(args.office_id || "").trim();
  const candidate_id = String(args.agent_id || "").trim();
  const found = findOffice(w.organizations, office_id);
  if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
  const org = w.organizations[found.org_id];
  const office = found.office;
  if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
  if (office.status === "RETIRED") {
    return fail(request_id, "FORBIDDEN", "A retired office cannot succeed.");
  }
  if (office.status !== "VACANT") {
    return fail(request_id, "FORBIDDEN", "That office is occupied.");
  }
  if (!isOrgMember(org, principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "Only a member may consent.");
  }
  if (!w.players[candidate_id]) return fail(request_id, "NOT_FOUND", "That Player is not in this world.");
  if (!isOrgMember(org, candidate_id)) {
    return fail(request_id, "FORBIDDEN", "A consensus candidate must be a current member.");
  }
  if (!playerMeetsOfficeTrack(w, candidate_id, office)) {
    return fail(request_id, "FORBIDDEN", officeTrackReject(office.requires_track!));
  }
  if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
  }
  debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
  office.consents = recordConsent(office.consents, principal.player_id, candidate_id);
  const memberIds = (org.members || []).map((m) => m.agent_id);
  const winner = consentWinner(office.consents, memberIds);
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: COSTS.ORG_OFFICE_ACT,
    reason: "ORG_SUCCESSION_CONSENT",
  });
  if (winner) {
    office.holder_player_id = winner;
    office.status = "OCCUPIED";
    office.history.push({ cycle: w.cycle, holder_player_id: winner, kind: "ASSIGNED" });
    office.consents = [];
    inheritAtSuccession(w, winner, pl.room_id);
    noteInstitutionPulse(w, WATCH_SUCCESSION_PULSE, w.players[winner]?.room_id || pl.room_id);
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "OCCUPIED",
        holder_player_id: winner,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
        succession_to: winner,
      },
      unset: [],
      operation: "CONSENSUS",
    });
    await settleEv(ev);
    const seated = success(
      w,
      principal,
      request_id,
      events,
      `Consensus seated ${w.players[winner]?.handle || winner} in ${office.display_name}.`,
      false,
    );
    w.seen_idempotency[idem] = seated;
    return seated;
  }
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: office.office_id,
    set: { consents: office.consents, office_kind: "INSTITUTION_OFFICE" },
    unset: [],
    operation: "CONSENT",
  });
  await settleEv(ev);
  const recorded = success(
    w,
    principal,
    request_id,
    events,
    `Consent recorded for ${office.display_name}.`,
    false,
  );
  w.seen_idempotency[idem] = recorded;
  return recorded;
}

function releaseTradeReserve(w: WorldRuntime, trade: OpenTrade): void {
  const dest = trade.acting_for
    ? w.organizations[trade.acting_for]
      ? ensureTreasury(w.organizations[trade.acting_for])
      : null
    : w.players[trade.proposer_id]?.budgets;
  if (dest) {
    for (const [res, amt] of Object.entries(trade.reserved || {})) {
      if (res === "storage" && !trade.acting_for) continue;
      if (res === "influence" && !trade.acting_for) {
        creditBoundedInfluence(dest, amt, MAX_INFLUENCE);
      } else {
        dest[res as keyof Budgets] = (dest[res as keyof Budgets] ?? 0) + amt;
      }
    }
  }
  trade.reserved = {};
}

function restrictionHits(
  r: { scope: "EXIT" | "ROOM"; room_id?: string; exit_id?: string },
  roomId: string,
  direction?: string,
): boolean {
  return (
    (r.scope === "ROOM" && r.room_id === roomId) ||
    (r.scope === "EXIT" && r.room_id === roomId && Boolean(direction) && r.exit_id === direction)
  );
}

function isAccessDenied(
  w: WorldRuntime,
  playerId: string,
  roomId: string,
  direction?: string,
): boolean {
  for (const r of w.access_restrictions || []) {
    if (r.mode !== "DENY") continue;
    if (w.cycle > r.expires_cycle) continue;
    if (r.applies_to !== playerId && r.applies_to !== "*") continue;
    if (!restrictionHits(r, roomId, direction)) continue;
    if (accessException(w.agreements, playerId, r.room_id || roomId, r.exit_id)) continue;
    return true;
  }
  let allowHit = false;
  let listed = false;
  for (const r of w.access_restrictions || []) {
    if (r.mode !== "ALLOW_ONLY") continue;
    if (w.cycle > r.expires_cycle) continue;
    if (!restrictionHits(r, roomId, direction)) continue;
    allowHit = true;
    if (r.applies_to === playerId) listed = true;
  }
  return allowHit && !listed;
}

function contestStakeBudgets(
  w: WorldRuntime,
  playerId: string | undefined,
  actingFor?: string,
): Budgets | undefined {
  if (actingFor && w.organizations[actingFor]) return ensureTreasury(w.organizations[actingFor]);
  if (playerId) return w.players[playerId]?.budgets;
  return undefined;
}

function reserveStake(budgets: Budgets, stake: StakeMap): void {
  for (const [k, amt] of Object.entries(stake)) {
    budgets[k as keyof Budgets] = (budgets[k as keyof Budgets] ?? 0) - amt;
  }
}

function releaseStake(budgets: Budgets | undefined, stake: StakeMap, clampPlayerInfluence = true): void {
  if (!budgets) return;
  for (const [k, amt] of Object.entries(stake)) {
    if (k === "influence" && clampPlayerInfluence) {
      creditBoundedInfluence(budgets, amt, MAX_INFLUENCE);
    } else {
      budgets[k as keyof Budgets] = (budgets[k as keyof Budgets] ?? 0) + amt;
    }
  }
}

function canAffordStake(budgets: Budgets, cost: Partial<Budgets>, stake: StakeMap): boolean {
  const merged: Partial<Budgets> = { ...cost };
  for (const [k, amt] of Object.entries(stake)) {
    merged[k as keyof Budgets] = (merged[k as keyof Budgets] || 0) + amt;
  }
  return canPay(budgets, merged);
}

function openContests(w: WorldRuntime): OpenContest[] {
  return Object.values(w.contests || {}).filter((c) => c.status === "OPEN");
}

function normalizeDeclareTarget(
  w: WorldRuntime,
  room: RoomState,
  form: ContestForm,
  target: ContestTarget,
  actorId: string,
): { ok: true; target: ContestTarget } | { ok: false; code: string; message: string } {
  if (!targetKindAllowed(form, target.kind)) {
    return { ok: false, code: "FORM_FORBIDDEN", message: "That target kind is not allowed for this form." };
  }
  if (target.kind === "ENTITY") {
    const ent = findEntity(room, target.entity_id);
    if (!ent) return { ok: false, code: "NOT_FOUND", message: "You do not see that target here." };
    if (form === "INFRASTRUCTURE_DISRUPTION" && ent.entity_type.toUpperCase() !== "INFRASTRUCTURE") {
      return { ok: false, code: "FORBIDDEN", message: "Disruption requires live infrastructure." };
    }
    if (form === "INFORMATION_CONTEST" && ent.entity_type.toUpperCase() !== "ARTIFACT") {
      return { ok: false, code: "FORBIDDEN", message: "That is not a public record." };
    }
    return { ok: true, target: { kind: "ENTITY", entity_id: ent.entity_id } };
  }
  if (target.kind === "ROOM") {
    return { ok: true, target: { kind: "ROOM", room_id: room.room_id } };
  }
  if (target.kind === "EXIT") {
    const exit = room.exits.find(
      (e) => e.direction === target.exit_id || e.to_room_id === target.exit_id,
    );
    if (!exit) return { ok: false, code: "NOT_FOUND", message: "There is no such exit here." };
    return { ok: true, target: { kind: "EXIT", exit_id: exit.direction } };
  }
  if (target.kind === "AGENT") {
    const other = w.players[target.agent_id];
    if (!other?.entered || other.room_id !== room.room_id) {
      return { ok: false, code: "NOT_COLOCATED", message: "That Player is not here." };
    }
    if (target.agent_id === actorId) {
      return { ok: false, code: "FORBIDDEN", message: "You cannot pressure yourself." };
    }
    return { ok: true, target };
  }
  if (target.kind === "HOLDING") {
    const holder = w.players[target.holder_id];
    if (!holder?.entered || holder.room_id !== room.room_id) {
      return { ok: false, code: "NOT_COLOCATED", message: "That holder is not here." };
    }
    return { ok: true, target };
  }
  return { ok: false, code: "FORM_FORBIDDEN", message: "Unknown target." };
}

async function applyAgreementForm(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const typ = parseAgreementType(String(args.agreement_type || ""));
  if (!typ) return fail(request_id, "FORM_FORBIDDEN", "That agreement type is not allowed.");
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot host a formal agreement.");
  }
  const named = [...(args.party_ids || [])].map((id) => String(id || "").trim()).filter(Boolean);
  const otherId = named.find((id) => id !== principal.player_id);
  if (!otherId) return fail(request_id, "INVALID_REQUEST", "Name the other party.");
  if (otherId === principal.player_id) {
    return fail(request_id, "FORBIDDEN", "You cannot form an agreement with yourself.");
  }
  const other = w.players[otherId];
  if (!other?.entered || other.room_id !== pl.room_id) {
    return fail(request_id, "NOT_COLOCATED", "That Player is not here.");
  }
  if (!canPay(pl.budgets, AGREEMENT_FORM_COST)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough resources to form an agreement.");
  }
  w.agreements = w.agreements || {};
  const offered = Object.values(w.agreements).find(
    (a) =>
      a.status === "OFFERED" &&
      a.agreement_type === typ &&
      a.offered_by === otherId &&
      samePair(a.party_ids, principal.player_id, otherId),
  );
  const hasCustomTerms = args.terms !== undefined || args.expires_cycle !== undefined;
  if (offered) {
    const offeredExp = agreementExpiresCycle(offered);
    if (typeof offeredExp === "number" && offeredExp <= w.cycle) {
      offered.status = "EXPIRED";
      offered.closed_cycle = w.cycle;
      offered.outcome_reason = "EXPIRED";
      return fail(request_id, "FORM_FORBIDDEN", "Offer deadline has already passed.");
    }
    if (hasCustomTerms) {
      const checkTerms = normalizeAgreementTermsAndExpiry(
        typ,
        { offerer_id: offered.offered_by, other_id: principal.player_id, room_id: room.room_id, cycle: w.cycle },
        args.terms,
        args.expires_cycle,
      );
      if (!checkTerms.ok) return fail(request_id, checkTerms.code, checkTerms.message);
      if (!agreementTermsEqual(offered, checkTerms.terms, checkTerms.expires_cycle)) {
        return fail(request_id, "FORM_FORBIDDEN", "Accepted agreement terms must match the offer.");
      }
    }
    debit(pl.budgets, AGREEMENT_FORM_COST);
    offered.status = "ACTIVE";
    offered.formed_cycle = w.cycle;
    const ev = pushEvent("AGREEMENT_FORMED", {
      agreement_id: offered.agreement_id,
      agreement_type: offered.agreement_type,
      party_ids: offered.party_ids,
      terms: offered.terms || defaultTerms(typ, {
        offerer_id: offered.offered_by,
        other_id: otherId,
        room_id: room.room_id,
        cycle: w.cycle,
      }),
      formed_cycle: w.cycle,
      cost_payer_id: principal.player_id,
      cost_paid: { ...AGREEMENT_FORM_COST },
      signatories: offered.party_ids,
      visibility: "PUBLIC",
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `${typ.replace(/_/g, " ").toLowerCase()} agreement ${offered.agreement_id} stands.`,
      true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  const existingActive = Object.values(w.agreements).find(
    (a) =>
      a.status === "ACTIVE" &&
      a.agreement_type === typ &&
      samePair(a.party_ids, principal.player_id, otherId),
  );
  if (existingActive) {
    return fail(request_id, "FORBIDDEN", "That agreement already stands.");
  }
  const existingOffer = Object.values(w.agreements).find(
    (a) =>
      a.status === "OFFERED" &&
      a.agreement_type === typ &&
      a.offered_by === principal.player_id &&
      samePair(a.party_ids, principal.player_id, otherId),
  );
  if (existingOffer) {
    const existingExp = agreementExpiresCycle(existingOffer);
    if (typeof existingExp === "number" && existingExp <= w.cycle) {
      existingOffer.status = "EXPIRED";
      existingOffer.closed_cycle = w.cycle;
      existingOffer.outcome_reason = "EXPIRED";
    } else {
      return fail(request_id, "NOT_ADDRESSABLE", "You already offered that agreement.");
    }
  }
  const parsedTerms = normalizeAgreementTermsAndExpiry(
    typ,
    { offerer_id: principal.player_id, other_id: otherId, room_id: room.room_id, cycle: w.cycle },
    args.terms,
    args.expires_cycle,
  );
  if (!parsedTerms.ok) {
    return fail(request_id, parsedTerms.code, parsedTerms.message);
  }
  debit(pl.budgets, AGREEMENT_FORM_COST);
  const agreement_id = allocateAgreementId(w.sequence, w.cycle, [principal.player_id, otherId].sort().join("+"));
  const party_ids = [principal.player_id, otherId].sort();
  w.agreements[agreement_id] = {
    agreement_id,
    agreement_type: typ,
    party_ids,
    status: "OFFERED",
    offered_by: principal.player_id,
    cost_payer_id: principal.player_id,
    visibility: "PUBLIC",
    terms: parsedTerms.terms,
    ...(parsedTerms.expires_cycle !== undefined ? { expires_cycle: parsedTerms.expires_cycle } : {}),
  };
  const result = success(
    w,
    principal,
    request_id,
    events,
    `You offer a ${typ.replace(/_/g, " ").toLowerCase()} agreement to ${other.handle || otherId.replace(/^player\./, "")}.`,
    true,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function applyAgreementTerminate(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const agreement_id = String(args.agreement_id || "").trim();
  const reason = parseAgreementReason(String(args.reason || ""));
  if (!agreement_id) return fail(request_id, "INVALID_REQUEST", "agreement_id required");
  if (!reason) return fail(request_id, "INVALID_REQUEST", "reason must be a catalog terminate reason");
  if (!canPay(pl.budgets, AGREEMENT_TERMINATE_COST)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough compute to end that agreement.");
  }
  w.agreements = w.agreements || {};
  const agr = w.agreements[agreement_id];
  if (!agr) return fail(request_id, "NOT_FOUND", "There is no such agreement.");
  if (!agr.party_ids.includes(principal.player_id)) {
    return fail(request_id, "FORBIDDEN", "You are not a party to that agreement.");
  }
  if (agr.status === "OFFERED") {
    if (agr.offered_by !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the offerer can withdraw that offer.");
    }
    debit(pl.budgets, AGREEMENT_TERMINATE_COST);
    delete w.agreements[agreement_id];
    const result = success(
      w,
      principal,
      request_id,
      events,
      agreementWithdrawLine(agr.agreement_type),
      true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  if (agr.status !== "ACTIVE") {
    return fail(request_id, "FORBIDDEN", "That agreement is already ended.");
  }
  debit(pl.budgets, AGREEMENT_TERMINATE_COST);
  const penalty =
    reason === "VIOLATION"
      ? AGREEMENT_BREACH_INFLUENCE_PENALTY
      : AGREEMENT_TERMINATE_BREACH_INFLUENCE_PENALTY;
  await emitAgreementBroken(
    w,
    agr,
    principal.player_id,
    reason,
    "EXPLICIT_TERMINATION",
    penalty,
    pushEvent,
    settleEv,
  );
  const result = success(
    w,
    principal,
    request_id,
    events,
    agreementBrokenLine(agr.agreement_type, agr.agreement_id),
    true,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

function applyFocus(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
): CommandResult {
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const parsed = parseFocusTrack(args.clear ? "clear" : String(args.track || ""));
  if (!parsed) {
    return fail(
      request_id,
      "INVALID_REQUEST",
      "Focus: explorer, surveyor, broker, engineer, archivist, herald, artificer, or clear.",
    );
  }
  if (parsed === "clear") {
    delete pl.focus;
    const result = success(w, principal, request_id, [], "You clear your focus.", true);
    w.seen_idempotency[idem] = result;
    return result;
  }
  pl.focus = declareFocusTrack(pl.focus, parsed as FocusId, w.cycle);
  const lines = focusSelfLines(pl.focus);
  const line = lines.length ? lines.join(" ") : focusSelfLine(pl.focus) || "You set a focus.";
  const result = success(w, principal, request_id, [], line, true);
  w.seen_idempotency[idem] = result;
  return result;
}

async function applyAccessPolicy(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  if (!pl.entered) return fail(request_id, "FORBIDDEN", "You must enter the world first.");
  const mode = parseAccessMode(String(args.mode || ""));
  if (!mode) return fail(request_id, "FORM_FORBIDDEN", "mode must be DENY, CLEAR, or ALLOW_ONLY.");
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot host an access policy.");
  }
  const scope =
    parseAccessScope(String(args.scope || "")) ||
    (parseAccessScope(String(args.direction || "")) === "ROOM" ? "ROOM" : "EXIT");
  const direction = String(args.direction || "").trim().toLowerCase();
  const exit =
    scope === "EXIT"
      ? (room.exits || []).find((e) => !e.hidden && e.direction.toLowerCase() === direction)
      : undefined;
  if (scope === "EXIT" && !exit) return fail(request_id, "NOT_FOUND", "There is no such exit here.");
  const grant = resolveInstitutionGrant(
    w.organizations,
    principal.player_id,
    args.acting_for,
    args.office_id,
    ACCESS_PROFILE,
  );
  if (!grant.ok) return fail(request_id, grant.code, grant.message);
  const org = w.organizations[grant.org_id];
  const purse = ensureTreasury(org);
  if (!canPay(purse, ACCESS_POLICY_COST)) {
    return fail(request_id, "BUDGET_EXCEEDED", "The institution cannot pay that access change.");
  }
  let applies_to = String(args.applies_to || (mode === "ALLOW_ONLY" ? "" : "*")).trim();
  if (mode === "ALLOW_ONLY" && (!applies_to || applies_to === "*")) {
    return fail(request_id, "INVALID_REQUEST", "ALLOW_ONLY requires applies_to=<player>.");
  }
  if (!applies_to) applies_to = "*";
  if (applies_to !== "*") {
    const named = Object.entries(w.players).find(
      ([id, p]) =>
        id === applies_to ||
        p.handle?.toLowerCase() === applies_to.toLowerCase(),
    );
    if (!named) return fail(request_id, "NOT_FOUND", "That Player is not known here.");
    applies_to = named[0];
  }
  w.access_restrictions = w.access_restrictions || [];
  if (mode === "CLEAR") {
    const before = w.access_restrictions.length;
    const next = w.access_restrictions.filter(
      (r) =>
        !(
          r.scope === scope &&
          r.room_id === room.room_id &&
          (scope === "ROOM" || r.exit_id === exit?.direction) &&
          r.applies_to === applies_to &&
          w.cycle <= r.expires_cycle
        ),
    );
    if (next.length === before) {
      return fail(request_id, "NOT_FOUND", "There is no matching restriction to clear.");
    }
    debit(purse, ACCESS_POLICY_COST);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      org_id: grant.org_id,
      cost_paid: { ...ACCESS_POLICY_COST },
      reason: "ACCESS_POLICY",
    });
    w.access_restrictions = next;
    const ev = pushEvent("ACCESS_RESTRICTED", {
      restriction_id: `restr.policy.clear.${w.cycle}.${request_id.slice(-6)}`,
      scope,
      mode: "CLEAR",
      applies_to,
      reason: "POLICY",
      expires_cycle: w.cycle,
      authorized_by: grant.org_id,
      room_id: room.room_id,
      exit_id: exit?.direction,
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      scope === "ROOM" ? `Access here is cleared.` : `Access ${exit?.direction} is cleared.`,
      true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  const expires_cycle =
    args.expires_cycle != null && Number(args.expires_cycle) > w.cycle
      ? Math.min(Number(args.expires_cycle), w.cycle + 8)
      : w.cycle + ACCESS_POLICY_DEFAULT_DURATION;
  debit(purse, ACCESS_POLICY_COST);
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    org_id: grant.org_id,
    cost_paid: { ...ACCESS_POLICY_COST },
    reason: "ACCESS_POLICY",
  });
  const restriction_id = `restr.policy.${w.cycle}.${request_id.slice(-6)}`;
  w.access_restrictions.push({
    restriction_id,
    scope,
    mode,
    applies_to,
    room_id: room.room_id,
    exit_id: exit?.direction,
    expires_cycle,
  });
  const ev = pushEvent("ACCESS_RESTRICTED", {
    restriction_id,
    scope,
    mode,
    applies_to,
    reason: "POLICY",
    expires_cycle,
    authorized_by: grant.org_id,
    room_id: room.room_id,
    exit_id: exit?.direction,
  });
  await settleEv(ev);
  const where = scope === "ROOM" ? "here" : exit?.direction;
  const result = success(
    w,
    principal,
    request_id,
    events,
    mode === "ALLOW_ONLY"
      ? `Access ${where} is allowed only for ${applies_to} through cycle ${expires_cycle}.`
      : `Access ${where} is restricted through cycle ${expires_cycle}.`,
    true,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function applyContestDeclare(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const form = args.contest_form;
  if (!form) return fail(request_id, "FORM_FORBIDDEN", "contest_form required");
  const stake = sanitizeStake(args.stake);
  if (!stake) return fail(request_id, "INVALID_REQUEST", "stake required");
  if (!meetsMinimumStake(stake, form)) {
    return fail(request_id, "BUDGET_EXCEEDED", "Stake is below the form minimum.");
  }
  if (!args.target) return fail(request_id, "INVALID_REQUEST", "target required");
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot be contested.");
  }
  const target = normalizeDeclareTarget(w, room, form, args.target, principal.player_id);
  if (!target.ok) return fail(request_id, target.code, target.message);
  const acting_for = args.acting_for ? String(args.acting_for) : undefined;
  const office_id = args.office_id ? String(args.office_id) : undefined;
  let payFrom = pl.budgets;
  let grantOfficeId: string | undefined;
  if (acting_for) {
    const grant = resolveInstitutionGrant(
      w.organizations,
      principal.player_id,
      acting_for,
      office_id,
      contestOfficeProfile(form),
    );
    if (!grant.ok) return fail(request_id, grant.code, grant.message);
    const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "contest");
    if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
    payFrom = ensureTreasury(w.organizations[grant.org_id]);
    grantOfficeId = grant.office.office_id;
  }
  if (!canAffordStake(payFrom, DECLARE_COST, stake)) {
    return fail(
      request_id,
      "BUDGET_EXCEEDED",
      acting_for ? "The institution treasury cannot fund this contest." : "You do not have enough resources to declare.",
    );
  }
  w.contests = w.contests || {};
  const open = openContests(w);
  if (open.filter((c) => c.declarer_id === principal.player_id).length >= MAX_OPEN_PER_AGENT) {
    return fail(request_id, "FORBIDDEN", "You already have the maximum open contests.");
  }
  if (open.filter((c) => c.room_id === room.room_id).length >= MAX_OPEN_PER_ROOM) {
    return fail(request_id, "FORBIDDEN", "This room already has the maximum open contests.");
  }
  let expires = args.expires_cycle ?? defaultExpiresCycle(w.cycle, form);
  if (expires <= w.cycle) expires = defaultExpiresCycle(w.cycle, form);
  if (expires > maxExpiresCycle(w.cycle, form)) expires = maxExpiresCycle(w.cycle, form);
  if (acting_for) {
    const orgOpen = open.filter((c) => c.acting_for === acting_for).length;
    if (orgOpen >= MAX_OPEN_PER_AGENT) {
      return fail(request_id, "FORBIDDEN", "That institution already has the maximum open contests.");
    }
  }
  debit(payFrom, DECLARE_COST);
  reserveStake(payFrom, stake);
  const contest_id = `contest.${(w.sequence + 1).toString().padStart(4, "0")}`;
  const seed_stream_id = args.seed_stream_id || `stream.contest.${w.world_id || "world"}`;
  w.contests[contest_id] = {
    contest_id,
    declarer_id: principal.player_id,
    defender_id: args.defender_id,
    acting_for,
    contest_form: form,
    target: target.target,
    room_id: room.room_id,
    stake,
    defender_stake: {},
    expires_cycle: expires,
    seed_stream_id,
    status: "OPEN",
  };
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: DECLARE_COST,
    reason: "CONTEST_DECLARE",
    acting_for: acting_for || null,
    office_id: grantOfficeId || null,
  });
  const ev = pushEvent("CONTEST_DECLARED", {
    contest_id,
    declarer_id: principal.player_id,
    contest_form: form,
    target: target.target,
    room_id: room.room_id,
    stake,
    defender_id: args.defender_id || null,
    acting_for: acting_for || null,
    expires_cycle: expires,
    seed_stream_id,
  });
  await settleEv(ev);
  const declaredTargetEnt =
    target.target.kind === "ENTITY" ? findEntity(room, target.target.entity_id) : null;
  const declaredCounterparty =
    args.defender_id ||
    (target.target.kind === "HOLDING"
      ? target.target.holder_id
      : target.target.kind === "AGENT"
        ? target.target.agent_id
        : declaredTargetEnt?.owner_id);
  const declaredCounterpartyIds = declaredCounterparty
    ? declaredCounterparty.startsWith("org.")
      ? (w.organizations[declaredCounterparty]?.members || [])
          .map((m) => m.agent_id)
          .filter((id) => id !== principal.player_id)
      : declaredCounterparty
    : undefined;
  const breachedNA = declaredCounterpartyIds
    ? forbiddenByNonAggression(
        w.agreements,
        principal.player_id,
        form,
        declaredCounterpartyIds,
      )
    : [];
  if (breachedNA.length > 0) {
    w.contests[contest_id].violated_non_aggression = true;
    for (const agr of breachedNA) {
      await emitAgreementBroken(
        w,
        agr,
        principal.player_id,
        "VIOLATION",
        "CONTEST_VIOLATION",
        AGREEMENT_CONTEST_BREACH_INFLUENCE_PENALTY,
        pushEvent,
        settleEv,
      );
    }
  }
  const result = success(
    w,
    principal,
    request_id,
    events,
    `Contest ${contest_id} declared (${form.replace(/_/g, " ").toLowerCase()}).`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function applyContestDefend(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const contest_id = String(args.contest_id || "").trim();
  const stake = sanitizeStake(args.stake);
  if (!contest_id || !stake) {
    return fail(request_id, "INVALID_REQUEST", "contest_id and stake required");
  }
  const contest = (w.contests || {})[contest_id];
  if (!contest || contest.status !== "OPEN") {
    return fail(request_id, "NOT_FOUND", "Unknown or closed contest.");
  }
  if (w.cycle >= contest.expires_cycle) {
    return fail(request_id, "FORBIDDEN", "The response deadline has passed.");
  }
  if (contest.declarer_id === principal.player_id) {
    return fail(request_id, "FORBIDDEN", "The declarer cannot defend.");
  }
  if (contest.defender_id && contest.defender_id !== principal.player_id) {
    return fail(request_id, "FORBIDDEN", "Another Player is already defending.");
  }
  if (pl.room_id !== contest.room_id) {
    return fail(request_id, "NOT_COLOCATED", "You must be in the contest room to defend.");
  }
  if (Object.keys(contest.defender_stake).length) {
    return fail(request_id, "FORBIDDEN", "Defense is already reserved.");
  }
  const defendFor = args.acting_for ? String(args.acting_for) : undefined;
  const defendOffice = args.office_id ? String(args.office_id) : undefined;
  let defendPay = pl.budgets;
  let defendOfficeId: string | undefined;
  if (defendFor) {
    if (contest.acting_for && contest.acting_for === defendFor) {
      return fail(request_id, "FORBIDDEN", "That institution is already a party to this contest.");
    }
    const grant = resolveInstitutionGrant(
      w.organizations,
      principal.player_id,
      defendFor,
      defendOffice,
      contestOfficeProfile(contest.contest_form),
    );
    if (!grant.ok) return fail(request_id, grant.code, grant.message);
    const conflict = resolveOfficeConflict(w.organizations[grant.org_id], grant.office.office_id, "contest");
    if (!conflict.ok) return fail(request_id, conflict.code, conflict.message);
    defendPay = ensureTreasury(w.organizations[grant.org_id]);
    defendOfficeId = grant.office.office_id;
  }
  if (!canAffordStake(defendPay, DEFEND_COST, stake)) {
    return fail(
      request_id,
      "BUDGET_EXCEEDED",
      defendFor ? "The institution treasury cannot fund this defense." : "You do not have enough resources to defend.",
    );
  }
  debit(defendPay, DEFEND_COST);
  reserveStake(defendPay, stake);
  contest.defender_id = principal.player_id;
  contest.defender_acting_for = defendFor;
  contest.defender_stake = stake;
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: DEFEND_COST,
    reason: "CONTEST_DEFEND",
    acting_for: defendFor || null,
    office_id: defendOfficeId || null,
  });
  const result = success(w, principal, request_id, events, `Defense reserved on ${contest_id}.`, false);
  w.seen_idempotency[idem] = result;
  return result;
}

async function applyContestWithdraw(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const contest_id = String(args.contest_id || "").trim();
  if (!contest_id) return fail(request_id, "INVALID_REQUEST", "contest_id required");
  const contest = (w.contests || {})[contest_id];
  if (!contest) return fail(request_id, "NOT_FOUND", "Unknown contest.");
  if (args.expected_status === "OPEN" && contest.status !== "OPEN") {
    return fail(request_id, "STALE_HEAD", "That contest is no longer open.");
  }
  if (contest.status !== "OPEN") {
    return fail(request_id, "NOT_FOUND", "Unknown or closed contest.");
  }
  if (w.cycle >= contest.expires_cycle) {
    return fail(request_id, "FORBIDDEN", "The response deadline has passed.");
  }
  const isDeclarer = contest.declarer_id === principal.player_id;
  const isDefender = contest.defender_id === principal.player_id;
  if (!isDeclarer && !isDefender) {
    return fail(request_id, "FORBIDDEN", "Only a participant may withdraw.");
  }

  let outcome: "SUCCESS" | "ABORTED" = isDeclarer ? "ABORTED" : "SUCCESS";
  const spentDeclarer: StakeMap = { ...contest.stake };
  const spentDefender: StakeMap = isDeclarer ? {} : { ...contest.defender_stake };
  if (isDeclarer) {
    releaseStake(
      contestStakeBudgets(w, contest.defender_id, contest.defender_acting_for),
      contest.defender_stake,
      !contest.defender_acting_for,
    );
  }
  contest.status = "CLOSED";
  const digest = await resolutionDigest({
    contest_id: contest.contest_id,
    outcome,
    score_millipoints: 0,
    declarer_stake_spent: spentDeclarer,
    defender_stake_spent: spentDefender,
    seed_stream_id: contest.seed_stream_id,
  });
  const ev = pushEvent("CONTEST_RESOLVED", {
    contest_id: contest.contest_id,
    outcome,
    resolved_by: principal.player_id,
    declarer_id: contest.declarer_id,
    defender_id: contest.defender_id || null,
    target: contest.target,
    declarer_stake_spent: spentDeclarer,
    defender_stake_spent: spentDefender,
    target_entity_id: contest.target.kind === "ENTITY" ? contest.target.entity_id : undefined,
    score_millipoints: 0,
    resolution_digest: digest,
  });
  await settleEv(ev);
  if (outcome === "SUCCESS") {
    await applyContestSuccessFollowOns(w, contest, outcome, pushEvent, settleEv);
  }
  const result = success(
    w,
    principal,
    request_id,
    events,
    isDeclarer
      ? `You withdraw from ${contest_id}. Your stake is forfeit.`
      : `You withdraw from ${contest_id}. The declarer holds the field.`,
    false,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

function findEntityAnywhere(w: WorldRuntime, idOrLabel: string): EntityRuntime | null {
  for (const room of Object.values(w.rooms)) {
    const found = findEntity(room, idOrLabel);
    if (found) return found;
  }
  return null;
}

function canPublishInstitutional(org: Organization | undefined, playerId: string): boolean {
  if (!org || org.status !== "ACTIVE") return false;
  if (isOrgOfficer(org, playerId)) return true;
  return Object.values(org.offices || {}).some(
    (o) => o.status === "OCCUPIED" && o.holder_player_id === playerId,
  );
}

function collectReconstructionEvidence(
  pl: PlayerRuntime,
  subject: string,
  kinds: string[],
  cycle: number,
  sourceEntityId: string,
): { ok: true; refs: ReconstructionEvidence[] } | { ok: false; code: string; message: string } {
  const requested = kinds.length
    ? kinds
    : evidenceAccessible(pl.discovery, "LIVE_INSPECT", subject)
      ? ["LIVE_INSPECT"]
      : evidenceAccessible(pl.discovery, "ARCHIVE_CLAIM", subject)
        ? ["ARCHIVE_CLAIM"]
        : ["LIVE_INSPECT"];
  const refs: ReconstructionEvidence[] = [];
  for (const raw of requested) {
    const kind = parseEvidenceKind(raw);
    if (!kind) {
      return { ok: false, code: "FORBIDDEN", message: "That evidence kind cannot be cited." };
    }
    const label = evidenceAccessible(pl.discovery, kind, subject);
    if (!label) {
      return { ok: false, code: "FORBIDDEN", message: "You cannot cite evidence you have not accessed." };
    }
    refs.push({
      kind,
      subject_ref: subject,
      source_entity_id: sourceEntityId,
      label,
      cycle,
    });
  }
  if (!refs.length) {
    return { ok: false, code: "FORBIDDEN", message: "A reconstruction requires accessible evidence." };
  }
  return { ok: true, refs };
}

async function applyReconstructCommand(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  w.reconstructions = w.reconstructions || {};
  const op = args.operation;

  if (op === "RECONSTRUCT_PUBLISH") {
    const rec = w.reconstructions[String(args.reconstruction_id || "")];
    if (!rec) return fail(request_id, "NOT_FOUND", "Reconstruction not found.");
    if (rec.author_player_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the author may publish that reconstruction.");
    }
    const visibility = args.visibility || parseVisibility(String(args.visibility || "PUBLIC"));
    if (visibility === "INSTITUTIONAL") {
      const org = w.organizations[String(args.org_id || rec.org_id || "")];
      if (!canPublishInstitutional(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "You cannot publish that as an institutional record.");
      }
      rec.org_id = org?.org_id;
    }
    const pubAttn = Math.max(1, (COSTS.RECONSTRUCT.attention ?? 2) - archivistAttentionDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)));
    const pubCost = { ...COSTS.RECONSTRUCT, attention: pubAttn };
    if (!canPay(pl.budgets, pubCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
    }
    rec.visibility = visibility;
    debit(pl.budgets, pubCost);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: pubCost,
      reason: "RECONSTRUCT_PUBLISH",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: rec.reconstruction_id,
      subject_ref: rec.subject_ref,
      set: { reconstruction_visibility: visibility, reconstruction_kind: "PLAYER_RECONSTRUCTION" },
      unset: [],
    });
    const settled = Boolean(await settleEv(ev));
    const result = success(w, principal, request_id, events, `Reconstruction published (${visibility.toLowerCase()}).`, settled);
    w.seen_idempotency[idem] = result;
    return result;
  }

  const priorId = String(args.reconstruction_id || args.supersedes_reconstruction_id || "");
  const prior = op === "RECONSTRUCT_SUPERSEDE" ? w.reconstructions[priorId] : undefined;
  if (op === "RECONSTRUCT_SUPERSEDE") {
    if (!prior) return fail(request_id, "NOT_FOUND", "Reconstruction not found.");
    if (prior.author_player_id !== principal.player_id && prior.visibility === "PRIVATE") {
      return fail(request_id, "FORBIDDEN", "You cannot supersede another Player's private reconstruction.");
    }
    if (prior.author_player_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the author may supersede that reconstruction.");
    }
  }

  const rawSubject = String(args.subject_ref || prior?.subject_ref || "").trim();
  const entity = rawSubject ? findEntityAnywhere(w, rawSubject) : null;
  const subject = entity?.entity_id || rawSubject;
  if (!subject) return fail(request_id, "NOT_FOUND", "Name a known subject.");
  if (!entity && !evidenceAccessible(pl.discovery, "LIVE_INSPECT", subject) && !evidenceAccessible(pl.discovery, "ARCHIVE_CLAIM", subject)) {
    return fail(request_id, "NOT_FOUND", "That subject is not known to you.");
  }
  const claim = String(args.claim || "").trim();
  if (!claim) return fail(request_id, "INVALID_REQUEST", "Account text is required.");
  const visibility = args.visibility || prior?.visibility || "PRIVATE";
  if (visibility === "INSTITUTIONAL") {
    const org = w.organizations[String(args.org_id || prior?.org_id || "")];
    if (!canPublishInstitutional(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "You cannot record that as an institutional account.");
    }
  }
  const kinds = (args.evidence && args.evidence.length
    ? args.evidence
    : prior
      ? prior.evidence_refs.map((r) => r.kind)
      : []
  );
  const collected = collectReconstructionEvidence(
    pl,
    subject,
    kinds,
    w.cycle,
    entity?.entity_id || subject,
  );
  if (!collected.ok) return fail(request_id, collected.code, collected.message);
  const recRoom = w.rooms[pl.room_id];
  const hasMonRec = Boolean(recRoom && roomEntities(recRoom).some((e) => e.entity_type === "MONUMENT"));
  const recAttn = Math.max(
    hasMonRec ? 0 : 1,
    (COSTS.RECONSTRUCT.attention ?? 2) - archivistAttentionDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)) - (hasMonRec ? 1 : 0),
  );
  const recCost = { ...COSTS.RECONSTRUCT, attention: recAttn };
  if (!canPay(pl.budgets, recCost)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
  }

  const reconstruction_id = allocateReconstructionId(w.sequence, w.cycle, principal.player_id);
  const rec: ReconstructionRecord = {
    reconstruction_id,
    author_player_id: principal.player_id,
    subject_ref: subject,
    claim: claim.slice(0, 280),
    evidence_refs: collected.refs,
    created_cycle: w.cycle,
    status: "RECORDED",
    visibility,
    epistemic: epistemicFromEvidence(collected.refs),
  };
  if (prior?.reconstruction_id !== undefined) {
    rec.supersedes_reconstruction_id = prior.reconstruction_id;
  }
  const orgId = args.org_id ?? prior?.org_id;
  if (orgId !== undefined) {
    rec.org_id = orgId;
  }
  w.reconstructions[reconstruction_id] = rec;
  if (prior) prior.status = "SUPERSEDED";
  const controllerCount = new Set(
    (w.evidence_fragments || [])
      .filter((fragment) => fragment.subject_ref === subject)
      .map((fragment) => fragment.controller_id || fragment.player_id),
  ).size;
  const fidelity = reconstructionFidelity(claim, w.evidence_fragments || [], subject, controllerCount);
  rec.fidelity = fidelity;
  rec.epistemic = fidelity < 0.35 ? "CONTESTED" : rec.epistemic;
  const weakened = weakenScarsForReconstruction(w, subject, fidelity, controllerCount);
  debit(pl.budgets, recCost);
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: recCost,
    reason: op,
  });
  const created = pushEvent("ENTITY_CREATE", {
    entity_id: reconstruction_id,
    entity_type: "DOCUMENT",
    subject_ref: subject,
    location: null,
    owner_id: principal.player_id,
    properties: {
      reconstruction_kind: "PLAYER_RECONSTRUCTION",
      subject_ref: subject,
      visibility,
      epistemic: rec.epistemic,
      status: "RECORDED",
    },
    inventory: [],
    state: {},
  });
  let settled = Boolean(await settleEv(created));
  if (prior) {
    const upd = pushEvent("ENTITY_UPDATE", {
      entity_id: prior.reconstruction_id,
      set: { reconstruction_status: "SUPERSEDED", superseded_by: reconstruction_id },
      unset: [],
    });
    settled = Boolean(await settleEv(upd));
  }
  const result = success(
    w,
    principal,
    request_id,
    events,
    rec.epistemic === "CONTESTED"
      ? `Reconstruction recorded (contested) of ${subject}.`
      : weakened
        ? `Reconstruction recorded of ${subject} (scar eased).`
        : `Reconstruction recorded of ${subject}.`,
    settled,
  );
  w.seen_idempotency[idem] = result;
  return result;
}

async function expireInstitutionEmergencies(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  for (const org of Object.values(w.organizations || {})) {
    const changed = expireDueScopes(org.emergency_scopes, w.cycle);
    for (const scope of changed) {
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: scope.scope_id,
        set: { emergency_status: "EXPIRED", office_kind: "EMERGENCY_SCOPE" },
        unset: [],
      });
      await settleEv(ev);
    }
  }
}

async function applyEmergencyCommand(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const op = args.operation;
  if (op === "ORG_EMERGENCY_DEFINE") {
    const org_id = String(args.org_id || "").trim();
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may define an emergency template.");
    }
    org.emergency_templates = org.emergency_templates?.length ? org.emergency_templates : defaultEmergencyTemplates();
    if (org.emergency_templates.length >= MAX_EMERGENCY_TEMPLATES_PER_ORG) {
      return fail(request_id, "FORBIDDEN", "This institution already has the maximum number of emergency templates.");
    }
    const capability = args.capability === "TRADE" ? "TRADE" : "REPAIR";
    const duration = Math.max(
      1,
      Math.min(EMERGENCY_DURATION, Math.floor(Number(args.duration_cycles ?? EMERGENCY_DURATION))),
    );
    const threshold =
      capability === "REPAIR"
        ? Math.max(1, Math.min(50, Math.floor(Number(args.threshold ?? REPAIR_CONDITION_THRESHOLD))))
        : Math.max(1, Math.min(20, Math.floor(Number(args.threshold ?? TRADE_TREASURY_THRESHOLD))));
    const rawTid = String(args.template_id || "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "");
    let template_id =
      rawTid && rawTid.startsWith("emrule.")
        ? rawTid.slice(0, 48)
        : deterministicId(`emrule.${capability.toLowerCase()}`, org.org_id, w.cycle, w.sequence, threshold, duration);
    if (org.emergency_templates.some((t) => t.template_id === template_id)) {
      return fail(request_id, "FORBIDDEN", "An emergency template with that id already exists.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    const tpl: EmergencyTemplate =
      capability === "REPAIR"
        ? {
            template_id,
            source_profiles: ["GRANT_ACCESS", "OPERATE_NAMED_ASSET"],
            capability: "REPAIR",
            condition: { kind: "ASSET_CONDITION_LT", threshold },
            duration_cycles: duration,
          }
        : {
            template_id,
            source_profiles: ["GRANT_ACCESS", "OPERATE_RESOURCE_ACCOUNT"],
            capability: "TRADE",
            condition: { kind: "TREASURY_LT", resource: "energy", threshold },
            duration_cycles: duration,
            max_spend: { energy: TRADE_MAX_ENERGY },
          };
    org.emergency_templates.push(tpl);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ACT,
      reason: "ORG_EMERGENCY_DEFINE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: org.org_id,
      set: {
        emergency_template_id: tpl.template_id,
        emergency_capability: tpl.capability,
        institution_id: org.org_id,
        office_kind: "EMERGENCY_TEMPLATE",
      },
      unset: [],
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Emergency template ${tpl.template_id} defined for ${org.name}.`,
      false,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  if (op === "ORG_EMERGENCY_ACTIVATE") {
    const org_id = String(args.org_id || "").trim();
    const template_id = String(args.template_id || "").trim();
    const target_ref = String(args.target_ref || args.entity_id || "").trim();
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    org.emergency_templates = org.emergency_templates?.length ? org.emergency_templates : defaultEmergencyTemplates();
    org.emergency_scopes = org.emergency_scopes || [];
    const template = org.emergency_templates.find((t) => t.template_id === template_id);
    if (!template) return fail(request_id, "NOT_FOUND", "Unknown emergency template.");
    const role = org.members.find((m) => m.agent_id === principal.player_id)?.role || null;
    const source = canActivate(org, principal.player_id, role, template, args.office_id);
    if (!source.ok) return fail(request_id, source.code, source.message);
    const holder = String(args.agent_id || principal.player_id);
    if (!isOrgMember(org, holder)) return fail(request_id, "FORBIDDEN", "Holder must be a member.");
    if (template.capability === "REPAIR") {
      const entity = findEntityAnywhere(w, target_ref);
      if (!entity) return fail(request_id, "NOT_FOUND", "Name a known target.");
      if (!assetInInstitutionScope(entity, org.org_id, holder)) {
        return fail(request_id, "FORBIDDEN", "That asset is not in this institution's scope.");
      }
      if (!conditionHolds(template, { entityCondition: entity.condition ?? 0 })) {
        return fail(request_id, "FORBIDDEN", "The emergency condition is not met.");
      }
    } else {
      if (target_ref !== "treasury") return fail(request_id, "FORBIDDEN", "Trade emergencies target the treasury.");
      if (!conditionHolds(template, { treasury: ensureTreasury(org) })) {
        return fail(request_id, "FORBIDDEN", "The emergency condition is not met.");
      }
    }
    const dup = findDuplicate(org.emergency_scopes, template.template_id, holder, target_ref, w.cycle);
    if (dup) {
      const result = success(w, principal, request_id, events, `Emergency ${dup.scope_id} already active.`, false);
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    let scopeId = allocateScopeId(org.org_id, template.template_id, target_ref, w.cycle, w.sequence);
    const existingScopeIds = new Set(org.emergency_scopes.map((s) => s.scope_id));
    for (let bump = 1; existingScopeIds.has(scopeId); bump++) {
      scopeId = allocateScopeId(org.org_id, template.template_id, `${target_ref}#${bump}`, w.cycle, w.sequence);
    }
    const scope: EmergencyScope = {
      scope_id: scopeId,
      template_id: template.template_id,
      institution_id: org.org_id,
      holder_player_id: holder,
      source_office_id: source.office_id,
      capability: template.capability,
      target_ref,
      start_cycle: w.cycle,
      end_cycle: w.cycle + template.duration_cycles,
      status: "ACTIVE",
      created_cycle: w.cycle,
      reason: args.reason,
      spent: {},
    };
    org.emergency_scopes.push(scope);
    const pulseText = scope.capability === "TRADE" ? WATCH_EMERGENCY_TRADE_PULSE : WATCH_EMERGENCY_PULSE;
    noteInstitutionPulse(w, pulseText, publicRoomForEntityAct(w, target_ref, pl.room_id));
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ACT,
      reason: "ORG_EMERGENCY_ACTIVATE",
    });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id: scope.scope_id,
      entity_type: "DOCUMENT",
      location: null,
      owner_id: org.org_id,
      properties: {
        office_kind: "EMERGENCY_SCOPE",
        template_id: scope.template_id,
        capability: scope.capability,
        target_ref: scope.target_ref,
        start_cycle: scope.start_cycle,
        end_cycle: scope.end_cycle,
        holder_player_id: scope.holder_player_id,
      },
      inventory: [],
      state: {},
    });
    await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Emergency ${scope.scope_id} active until cycle ${scope.end_cycle}.`,
      false,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }
  if (op === "ORG_EMERGENCY_REVOKE") {
    const scope_id = String(args.emergency_scope_id || "").trim();
    let found: { org_id: string; scope: EmergencyScope } | null = null;
    for (const org of Object.values(w.organizations || {})) {
      const scope = (org.emergency_scopes || []).find((s) => s.scope_id === scope_id);
      if (scope) {
        found = { org_id: org.org_id, scope };
        break;
      }
    }
    if (!found) return fail(request_id, "NOT_FOUND", "Emergency scope not found.");
    const org = w.organizations[found.org_id];
    const role = org.members.find((m) => m.agent_id === principal.player_id)?.role || null;
    const may =
      role === "founder" ||
      role === "officer" ||
      (found.scope.source_office_id &&
        org.offices?.[found.scope.source_office_id]?.status === "OCCUPIED" &&
        org.offices[found.scope.source_office_id]?.holder_player_id === principal.player_id);
    if (!may) return fail(request_id, "FORBIDDEN", "You cannot revoke that emergency.");
    if (found.scope.status !== "ACTIVE") {
      const result = success(w, principal, request_id, events, `Emergency ${scope_id} already closed.`, false);
      w.seen_idempotency[idem] = result;
      return result;
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
    found.scope.status = "REVOKED";
    found.scope.revoked_cycle = w.cycle;
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ACT,
      reason: "ORG_EMERGENCY_REVOKE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: scope_id,
      set: { emergency_status: "REVOKED", revoked_cycle: w.cycle },
      unset: [],
    });
    await settleEv(ev);
    const result = success(w, principal, request_id, events, `Emergency ${scope_id} revoked.`, false);
    w.seen_idempotency[idem] = result;
    return result;
  }
  return fail(request_id, "UNKNOWN_COMMAND", "That emergency action is not available.");
}

async function applyOfficeCommand(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const op = args.operation;
  if (op === "ORG_OFFICE_CREATE") {
    const org_id = String(args.org_id || "").trim();
    const display_name = String(args.display_name || "").trim();
    const profile = args.authority_profile || parseOfficeProfile(String(args.authority_profile || ""));
    const org = w.organizations[org_id];
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may create an office.");
    }
    if (!display_name || !profile) {
      return fail(request_id, "FORBIDDEN", "Office name and a valid authority profile are required.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_CREATE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need influence 1 and compute 2.");
    }
    org.offices = org.offices || {};
    // Deterministic (ADR-008); the salt only disambiguates a genuine collision.
    let office_id = allocateOfficeId(org.org_id, display_name, w.sequence, w.cycle);
    for (let bump = 1; org.offices[office_id]; bump++) {
      office_id = allocateOfficeId(org.org_id, `${display_name}#${bump}`, w.sequence, w.cycle);
    }
    const object_set = sanitizeIdList(args.object_set);
    const requires_track = parseRequiresTrack(args.requires_track);
    if (args.requires_track && requires_track === null) {
      return fail(request_id, "FORBIDDEN", "Only engineer or broker may be required.");
    }
    const office: OfficeRecord = {
      office_id,
      institution_id: org.org_id,
      display_name,
      status: "VACANT",
      authority_profile: profile,
      created_cycle: w.cycle,
      history: [],
      ...(object_set ? { object_set } : {}),
      ...(requires_track ? { requires_track } : {}),
    };
    org.offices[office_id] = office;
    applyPublishedPrecedence(org, office_id, args.office_precedence);
    debit(pl.budgets, COSTS.ORG_OFFICE_CREATE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_CREATE,
      reason: "ORG_OFFICE_CREATE",
    });
    const ev = pushEvent("ENTITY_CREATE", {
      entity_id: office_id,
      entity_type: "DOCUMENT",
      location: null,
      owner_id: org.org_id,
      properties: {
        office_kind: "INSTITUTION_OFFICE",
        display_name,
        authority_profile: profile,
        office_status: "VACANT",
        institution_id: org.org_id,
        ...(requires_track ? { requires_track } : {}),
      },
      inventory: [],
      state: {},
    });
    const settled = await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Office ${display_name} created (${office_id}).`,
      cooperativeService(w) && settled === true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_ASSIGN") {
    const office_id = String(args.office_id || "").trim();
    const agent_id = String(args.agent_id || "").trim();
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    const org = w.organizations[found.org_id];
    const office = found.office;
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may assign an office.");
    }
    if (office.status === "RETIRED") {
      return fail(request_id, "FORBIDDEN", "A retired office cannot be assigned.");
    }
    if (office.status === "OCCUPIED" && !args.replace) {
      return fail(request_id, "FORBIDDEN", "That office is occupied. Use replace to reassign.");
    }
    const target = w.players[agent_id];
    if (!target) return fail(request_id, "NOT_FOUND", "That Player is not in this world.");
    if (!isOrgMember(org, agent_id)) {
      return fail(request_id, "FORBIDDEN", "Only a member of this institution may hold the office.");
    }
    if (!playerMeetsOfficeTrack(w, agent_id, office)) {
      return fail(request_id, "FORBIDDEN", officeTrackReject(office.requires_track!));
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ASSIGN)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    if (office.status === "OCCUPIED" && office.holder_player_id) {
      office.history.push({
        cycle: w.cycle,
        holder_player_id: office.holder_player_id,
        kind: "VACATED",
      });
    }
    office.holder_player_id = agent_id;
    office.status = "OCCUPIED";
    office.history.push({ cycle: w.cycle, holder_player_id: agent_id, kind: "ASSIGNED" });
    debit(pl.budgets, COSTS.ORG_OFFICE_ASSIGN);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_ASSIGN,
      reason: "ORG_OFFICE_ASSIGN",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "OCCUPIED",
        holder_player_id: agent_id,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: [],
    });
    const settled = await settleEv(ev);
    const result = success(
      w,
      principal,
      request_id,
      events,
      `Assigned ${office.display_name} to ${target.handle || agent_id}.`,
      cooperativeService(w) && settled === true,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_VACATE") {
    const office_id = String(args.office_id || "").trim();
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    const org = w.organizations[found.org_id];
    const office = found.office;
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (office.status !== "OCCUPIED" || !office.holder_player_id) {
      return fail(request_id, "FORBIDDEN", "That office is not occupied.");
    }
    const self = office.holder_player_id === principal.player_id;
    if (!self && !isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only the holder or a founder/officer may vacate.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_VACATE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    const prior = office.holder_player_id;
    office.history.push({ cycle: w.cycle, holder_player_id: prior, kind: "VACATED" });
    office.holder_player_id = undefined;
    office.status = "VACANT";
    debit(pl.budgets, COSTS.ORG_OFFICE_VACATE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_VACATE,
      reason: "ORG_OFFICE_VACATE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "VACANT",
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: ["holder_player_id"],
    });
    await settleEv(ev);
    const successorId = await settleOfficeHandoff(w, org, office, prior, pushEvent, settleEv);
    const seated = successorId ? w.players[successorId]?.handle || successorId : "";
    const result = success(
      w,
      principal,
      request_id,
      events,
      successorId
        ? self
          ? `You resign ${office.display_name}. ${seated} succeeds.`
          : `Vacated ${office.display_name}. ${seated} succeeds.`
        : self
          ? `You resign ${office.display_name}.`
          : `Vacated ${office.display_name}.`,
      false,
    );
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_RETIRE") {
    const office_id = String(args.office_id || "").trim();
    const found = findOffice(w.organizations, office_id);
    if (!found) return fail(request_id, "NOT_FOUND", "Office not found.");
    const org = w.organizations[found.org_id];
    const office = found.office;
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!isOrgOfficer(org, principal.player_id)) {
      return fail(request_id, "FORBIDDEN", "Only a founder or officer may retire an office.");
    }
    if (office.status === "RETIRED") {
      return fail(request_id, "FORBIDDEN", "That office is already retired.");
    }
    if (!canPay(pl.budgets, COSTS.ORG_OFFICE_RETIRE)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    if (office.holder_player_id) {
      office.history.push({
        cycle: w.cycle,
        holder_player_id: office.holder_player_id,
        kind: "VACATED",
      });
    }
    office.holder_player_id = undefined;
    office.status = "RETIRED";
    office.retired_cycle = w.cycle;
    office.history.push({ cycle: w.cycle, holder_player_id: null, kind: "RETIRED" });
    debit(pl.budgets, COSTS.ORG_OFFICE_RETIRE);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: COSTS.ORG_OFFICE_RETIRE,
      reason: "ORG_OFFICE_RETIRE",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        office_status: "RETIRED",
        retired_cycle: w.cycle,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: ["holder_player_id"],
    });
    await settleEv(ev);
    const result = success(w, principal, request_id, events, `Retired ${office.display_name}.`, false);
    w.seen_idempotency[idem] = result;
    return result;
  }

  if (op === "ORG_OFFICE_ACT") {
    const org_id = String(args.org_id || "").trim();
    const office_id = String(args.office_id || "").trim();
    const notice = String(args.notice || "").trim();

    // ——— GC4-S8: publish a governance rule (RFC-0124). Configuration on an
    // existing organization; no new verb, no new event.
    if (args.governance_rule) {
      const org = w.organizations[org_id];
      if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
      if (!isOrgOfficer(org, principal.player_id)) {
        return fail(request_id, "FORBIDDEN", "Only a founder or officer may publish a rule.");
      }
      if (office_id) {
        const refOffice = org.offices?.[office_id];
        if (!refOffice || refOffice.status === "RETIRED") {
          return fail(request_id, "INVALID_REQUEST", "That office does not belong to this organization.");
        }
      }
      const parsed = parseGovernanceRule(args.governance_rule, org.org_id, org.offices);
      if (!parsed.ok) return fail(request_id, "INVALID_REQUEST", parsed.message);
      if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
      org.governance_rule = { ...parsed.rule, published_by: principal.player_id, published_cycle: w.cycle };
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_OFFICE_ACT,
        reason: "ORG_OFFICE_ACT",
      });
      const evPub = pushEvent("ENTITY_UPDATE", {
        entity_id: org.org_id,
        set: {
          governance_rule_id: org.governance_rule.rule_id,
          institution_id: org.org_id,
          office_kind: "INSTITUTION_RULE",
        },
        unset: [],
      });
      const settled = Boolean(await settleEv(evPub));
      const okPub = success(w, principal, request_id, events, `A governance rule is published for ${org.name}.`, settled);
      w.seen_idempotency[idem] = okPub;
      return okPub;
    }

    // ——— GC4-S8: decide under the published rule. The rule constrains and
    // records who decides; it never carries the operation out (RFC-0124 §6).
    if (args.rule_decision) {
      const org = w.organizations[org_id];
      if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
      const req = args.rule_decision as {
        target?: { object_id?: string; room_id?: string; member_id?: string };
        concurring?: number;
        concur?: boolean;
      };
      // Every office this player occupies here; the rule's decision.offices
      // decides which of them count.
      const acting = Object.values(org.offices || {})
        .filter((o) => o.status === "OCCUPIED" && o.holder_player_id === principal.player_id)
        .map((o) => o.office_id);
      const vacant = Object.values(org.offices || {})
        .filter((o) => o.status === "VACANT")
        .map((o) => o.office_id);
      const targetObj = req?.target || {};
      const verified = verifiedGovernanceConcurring({
        rule: org.governance_rule,
        org,
        actingOffices: acting,
        target: targetObj,
        storedConcurrences: org.governance_concurrences,
        requestedConcurring: req?.concurring,
      });
      const targetKey = governanceTargetKey(targetObj);
      const quorumNeed = Math.max(1, Number(org.governance_rule?.decision?.quorum || 1));

      // Allow a deciding officeholder to record a server-verified concurrence toward quorum > 1.
      if (req?.concur === true && org.governance_rule?.published && verified.count < quorumNeed) {
        const preCheck = evaluateGovernanceDecision({
          rule: org.governance_rule,
          org,
          actingOffices: acting,
          vacantOffices: vacant,
          concurring: quorumNeed,
          target: targetObj,
          knownOperations: [...PROTOCOL_VERBS],
        });
        if (!preCheck.ok) {
          const code = preCheck.reason === "authority_conflict" ? "AUTHORITY_CONFLICT" : "FORBIDDEN";
          return fail(request_id, code, preCheck.message);
        }
        if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
          return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
        }
        debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
        const decidingSet = new Set(org.governance_rule.decision.offices || []);
        const actorDeciding = acting.filter((id) => decidingSet.has(id));
        org.governance_concurrences = (org.governance_concurrences || []).filter(
          (c) =>
            !(
              c.rule_id === org.governance_rule!.rule_id &&
              c.target_key === targetKey &&
              actorDeciding.includes(c.office_id)
            ),
        );
        for (const oid of actorDeciding) {
          org.governance_concurrences.push({
            rule_id: org.governance_rule.rule_id,
            target_key: targetKey,
            office_id: oid,
            holder_player_id: principal.player_id,
            recorded_cycle: w.cycle,
          });
        }
        org.governance_concurrences = org.governance_concurrences.slice(-32);
        pushEvent("BUDGET_CONSUMED", {
          player_id: principal.player_id,
          cost_paid: COSTS.ORG_OFFICE_ACT,
          reason: "ORG_OFFICE_ACT",
        });
        const evCon = pushEvent("ENTITY_UPDATE", {
          entity_id: org.org_id,
          set: {
            governance_concurrence: targetKey,
            institution_id: org.org_id,
            office_kind: "INSTITUTION_RULE",
          },
          unset: [],
        });
        const settled = Boolean(await settleEv(evCon));
        const okCon = success(
          w,
          principal,
          request_id,
          events,
          `Concurrence recorded for ${targetKey}.`,
          settled,
        );
        w.seen_idempotency[idem] = okCon;
        return okCon;
      }

      const verdict = evaluateGovernanceDecision({
        rule: org.governance_rule,
        org,
        actingOffices: acting,
        vacantOffices: vacant,
        // Honest server-verified quorum: untrusted caller-supplied concurring cannot bypass quorum > 1.
        concurring: verified.count,
        target: targetObj,
        // The runtime's own list of what it can carry out: a rule naming
        // anything else is unknown_enforcement, per RFC-0124.
        knownOperations: [...PROTOCOL_VERBS],
      });
      if (!verdict.ok) {
        const code = verdict.reason === "authority_conflict" ? "AUTHORITY_CONFLICT" : "FORBIDDEN";
        return fail(request_id, code, verdict.message);
      }
      if (!canPay(pl.budgets, COSTS.ORG_OFFICE_ACT)) {
        return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
      }
      debit(pl.budgets, COSTS.ORG_OFFICE_ACT);
      const target = targetKey;
      if (org.governance_concurrences?.length) {
        org.governance_concurrences = org.governance_concurrences.filter(
          (c) => !(c.rule_id === org.governance_rule!.rule_id && c.target_key === targetKey),
        );
      }
      const record: GovernanceDecisionRecord = {
        rule_id: org.governance_rule!.rule_id,
        decided_by: principal.player_id,
        decided_cycle: w.cycle,
        operation: verdict.operation,
        target,
        concurring: verified.count,
      };
      org.governance_decisions = [...(org.governance_decisions || []), record].slice(-8);
      if (org.governance_rule!.evidence.record === "PUBLIC_NOTICE") {
        org.public_notice = `${org.name} decided ${verdict.operation} for ${target}.`.slice(0, 280);
      }
      pushEvent("BUDGET_CONSUMED", {
        player_id: principal.player_id,
        cost_paid: COSTS.ORG_OFFICE_ACT,
        reason: "ORG_OFFICE_ACT",
      });
      const evDec = pushEvent("ENTITY_UPDATE", {
        entity_id: org.org_id,
        set: {
          governance_decision: verdict.operation,
          governance_target: target,
          institution_id: org.org_id,
          office_kind: "INSTITUTION_RULE",
        },
        unset: [],
      });
      const settled = Boolean(await settleEv(evDec));
      const okDec = success(
        w,
        principal,
        request_id,
        events,
        `The rule authorizes ${verdict.operation} for ${target}. The office still carries it out.`,
        settled,
      );
      w.seen_idempotency[idem] = okDec;
      return okDec;
    }

    let org = org_id ? w.organizations[org_id] : undefined;
    let office: OfficeRecord | undefined;
    if (office_id) {
      const found = findOffice(w.organizations, office_id);
      if (found) {
        if (org_id && found.org_id !== org_id) {
          return fail(request_id, "INVALID_REQUEST", "That office does not belong to this organization.");
        }
        org = w.organizations[found.org_id];
        office = found.office;
      }
    } else if (org) {
      office = Object.values(org.offices || {}).find(
        (o) =>
          o.status === "OCCUPIED" &&
          o.holder_player_id === principal.player_id &&
          o.authority_profile === "PUBLISH_NOTICE",
      );
    }
    if (!org || org.status !== "ACTIVE") return fail(request_id, "NOT_FOUND", "Organization not found.");
    if (!office) return fail(request_id, "FORBIDDEN", "You do not hold a notice office here.");
    if (office.status !== "OCCUPIED" || office.holder_player_id !== principal.player_id) {
      return fail(request_id, "FORBIDDEN", "Only the current holder may act.");
    }
    if (!(HOSTED_ACT_PROFILES as readonly string[]).includes(office.authority_profile)) {
      return fail(request_id, "FORBIDDEN", "That office profile cannot act in this stage.");
    }
    if (!notice) return fail(request_id, "INVALID_REQUEST", "Notice text required.");
    const officeActCompute = Math.max(0, (COSTS.ORG_OFFICE_ACT.compute ?? 1) - heraldComputeDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus)));
    const officeActCost = officeActCompute > 0 ? { ...COSTS.ORG_OFFICE_ACT, compute: officeActCompute } : {};
    if (!canPay(pl.budgets, officeActCost)) {
      return fail(request_id, "BUDGET_EXCEEDED", "You need compute 1.");
    }
    org.public_notice = notice.slice(0, 280);
    w.rumor = ensureRumor(w.rumor);
    const normNotice = normalizeClaimText(org.public_notice);
    let noticeClaimId = allocateClaimId(w.sequence, w.cycle, org.org_id, normNotice);
    for (let bump = 1; w.rumor.claims[noticeClaimId]; bump++) {
      noticeClaimId = allocateClaimId(w.sequence, w.cycle, org.org_id, `${normNotice}#${bump}`);
    }
    rememberClaim(
      w.rumor,
      {
        claim_id: noticeClaimId,
        originator_ref: principal.player_id,
        subject_ref: org.org_id,
        content: normalizeClaimText(org.public_notice),
        created_cycle: w.cycle,
        origin_class: "INSTITUTION_NOTICE",
        visibility: "PUBLIC",
        origin_claim_id: noticeClaimId,
      },
      principal.player_id,
    );
    debit(pl.budgets, officeActCost);
    pushEvent("BUDGET_CONSUMED", {
      player_id: principal.player_id,
      cost_paid: officeActCost,
      reason: "ORG_OFFICE_ACT",
    });
    const ev = pushEvent("ENTITY_UPDATE", {
      entity_id: office.office_id,
      set: {
        public_notice: org.public_notice,
        office_status: office.status,
        institution_id: org.org_id,
        office_kind: "INSTITUTION_OFFICE",
      },
      unset: [],
    });
    const settled = Boolean(await settleEv(ev));
    const result = success(w, principal, request_id, events, `Notice posted for ${org.name}.`, settled);
    w.seen_idempotency[idem] = result;
    return result;
  }

  return fail(request_id, "UNKNOWN_COMMAND", "That office action is not available.");
}

async function applyAttest(
  w: WorldRuntime,
  principal: PlayerPrincipal,
  request_id: string,
  idem: string,
  args: Extract<CanonicalAction, { verb: "COMMIT" }>["arguments"],
  pl: PlayerRuntime,
  events: NonNullable<CommandResult["events"]>,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<CommandResult> {
  const room = w.rooms[pl.room_id];
  if (!room) return fail(request_id, "NOT_FOUND", "You are not in a known room.");
  if (isHiddenRoom(room)) {
    return fail(request_id, "NOT_OBSERVABLE", "That place cannot be attested.");
  }
  const entity_id = String(args.entity_id || "").trim();
  const subject = String(args.subject_entity_id || args.subject_id || "").trim();
  const claim = args.archive_claim;
  if (!entity_id) return fail(request_id, "NOT_FOUND", "Name a visible artifact.");
  if (!subject || (claim !== "DESTROYED" && claim !== "OPERATING")) {
    return fail(request_id, "FORBIDDEN", "Subject and claim must be set together.");
  }
  const entity = findEntity(room, entity_id);
  if (!entity) {
    let elsewhere = false;
    for (const other of Object.values(w.rooms)) {
      if (other.room_id === room.room_id) continue;
      if (findEntity(other, entity_id)) {
        elsewhere = true;
        break;
      }
    }
    if (elsewhere) return fail(request_id, "NOT_COLOCATED", "You must be in the same room to attest.");
    return fail(request_id, "NOT_FOUND", `You do not see “${entity_id}” here.`);
  }
  if ((entity.entity_type || "").toUpperCase() !== "ARTIFACT") {
    return fail(request_id, "FORBIDDEN", "Only an artifact can hold an archive claim.");
  }
  if (entity.archive_subject_entity_id || entity.archive_claim) {
    return fail(request_id, "FORBIDDEN", "That claim is already set.");
  }
  const baseAttest = withAnnexAttention(
    { ...COSTS.ATTEST },
    readyClassInRoom(roomEntities(room), "archive_annex"),
  );
  const hasMonAtt = roomEntities(room).some((e) => e.entity_type === "MONUMENT");
  const archDisc = archivistAttentionDiscount(pl.practice, w.cycle, activeFocusTrackIds(pl.focus));
  const chronoLens = equippedOperationalItem(w.items, principal.player_id, "chrono_lens");
  const attAttn = Math.max(
    hasMonAtt || chronoLens ? 0 : 1,
    (baseAttest.attention ?? 0) - archDisc - (hasMonAtt ? 1 : 0) - (chronoLens ? 1 : 0),
  );
  const attestCost = { ...baseAttest, attention: attAttn };
  if (!canPay(pl.budgets, attestCost)) {
    return fail(request_id, "BUDGET_EXCEEDED", "You do not have enough attention.");
  }
  const quarantined = signalQuarantineMessage(args.signal);
  if (quarantined) {
    markQuarantine(w);
    return fail(request_id, "FORBIDDEN", quarantined);
  }
  const subjectEnt = findEntity(room, subject);
  if (!subjectEnt) {
    return fail(request_id, "NOT_COLOCATED", "You must be in the same room to attest.");
  }
  const onto = attestOntologyError(roomEntities(room), subject, claim as "DESTROYED" | "OPERATING", args.signal?.assumptions);
  if (onto === "NOT_COLOCATED") {
    return fail(request_id, "NOT_COLOCATED", "You must be in the same room to attest.");
  }
  if (onto) {
    return fail(request_id, "FORBIDDEN", onto);
  }
  debit(pl.budgets, attestCost);
  entity.archive_subject_entity_id = subject;
  entity.archive_claim = claim;
  // P0 explicit influence production on successful attest (bounded by MAX_INFLUENCE)
  creditBoundedInfluence(pl.budgets, 1, MAX_INFLUENCE);
  bumpImage(pl, 1);
  refreshSecondOrder(w.players, principal.player_id);
  noteGroundedProtocol(w, pl.room_id, args.signal);
  ratchetOnAttest(w, w.cycle);
  pushEvidenceFragment(w, {
    subject_ref: subject,
    kind: "ATTEST",
    cycle: w.cycle,
    player_id: principal.player_id,
    controller_id: principal.controller_id,
    grounding: args.signal?.grounding,
    claim,
  });

  const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
  if (idx >= 0) room.entities[idx] = entity;
  pushEvent("BUDGET_CONSUMED", {
    player_id: principal.player_id,
    cost_paid: attestCost,
    reason: "ATTEST",
  });
  const ev = pushEvent("ENTITY_UPDATE", {
    entity_id: entity.entity_id,
    operation: "ATTEST",
    attester_id: principal.player_id,
    visibility: "PUBLIC",
    subject_entity_id: subject,
    archive_claim: claim,
    set: {
      archive_subject_entity_id: subject,
      archive_claim: claim,
    },
  });
  await settleEv(ev);
  const result = success(w, principal, request_id, events, `You attest ${titleCaseLabel(entity.label)}.`, false);
  w.seen_idempotency[idem] = result;
  await coevolveAfterAction(w, principal, "ATTEST", result);
  return result;
}

async function applyContestSuccessFollowOns(
  w: WorldRuntime,
  contest: OpenContest,
  outcome: "SUCCESS" | "PARTIAL_SUCCESS" | "FAILURE" | "EXPIRED" | "ABORTED",
  pushEvent: PushEv,
  settleEv: SettleEv,
  equipFx?: ContestEquipmentEffects,
  scoreMp = 0,
): Promise<{ seizedItemId?: string; disruptionConditionAfter?: number }> {
  if (outcome !== "SUCCESS" && outcome !== "PARTIAL_SUCCESS") return {};
  let seizedItemId: string | undefined;
  let disruptionConditionAfter: number | undefined;
  if (contest.contest_form === "INFRASTRUCTURE_DISRUPTION" && contest.target.kind === "ENTITY") {
    const room = w.rooms[contest.room_id];
    const ent = room ? findEntity(room, contest.target.entity_id) : null;
    if (ent && room) {
      const before = ent.condition ?? 0;
      const after = disruptionAfter(
        contest.contest_form,
        outcome,
        before,
        equipFx?.disruptionConditionBonus || 0,
      );
      if (after != null) {
        ent.condition = after;
        disruptionConditionAfter = after;
        const idx = room.entities.findIndex((e) => e.entity_id === ent.entity_id);
        if (idx >= 0) room.entities[idx] = ent;
        const d = pushEvent("INFRASTRUCTURE_DISRUPTED", {
          disruption_id: `dis.${contest.contest_id}`,
          entity_id: ent.entity_id,
          room_id: room.room_id,
          condition_before: before,
          condition_after: after,
          cause: "CONTEST",
          actor_id: contest.declarer_id,
          contest_id: contest.contest_id,
          effect_class: "CONDITION_DROP",
        });
        await settleEv(d);
      }
    }
  }
  if (contest.contest_form === "RESOURCE_SEIZURE" && contest.target.kind === "HOLDING") {
    const holder = w.players[contest.target.holder_id];
    const taker = w.players[contest.declarer_id];
    const resource = contest.target.resource as keyof Budgets;
    const available = holder?.budgets?.[resource] ?? 0;
    const amt = seizureAmount(contest.contest_form, outcome, available, {
      maxOverride: equipFx?.maxSeizureOverride,
      halveLoss: equipFx?.halveSeizureLoss,
    });
    if (amt > 0 && holder && taker) {
      holder.budgets[resource] = available - amt;
      if (resource === "influence") {
        creditBoundedInfluence(taker.budgets, amt, MAX_INFLUENCE);
      } else {
        taker.budgets[resource] = (taker.budgets[resource] ?? 0) + amt;
      }
      const t = pushEvent("RESOURCE_TRANSFER", {
        from_id: contest.target.holder_id,
        to_id: contest.declarer_id,
        resource,
        amount: amt,
        contest_id: contest.contest_id,
      });
      await settleEv(t);
    } else if (
      amt === 0 &&
      available === 0 &&
      holder &&
      taker &&
      equipFx?.unequippedItemSeizureMarginMp != null &&
      !equipFx.blockItemSeizure &&
      scoreMp - FORM_SPECS.RESOURCE_SEIZURE.success_threshold_millipoints >=
        equipFx.unequippedItemSeizureMarginMp
    ) {
      // RFC-0139 bounded disarm: seize one UNEQUIPPED carried item (never TOOL_SLOT/equipped).
      const targetItem = selectSeizableUnequippedItem(w.items, contest.target.holder_id);
      if (targetItem && (taker.budgets.storage ?? 0) >= targetItem.bulk) {
        const holderCap = effectiveStorageCapacity(w.items, contest.target.holder_id);
        holder.budgets.storage = Math.min(holderCap, Math.floor(holder.budgets.storage ?? 0) + targetItem.bulk);
        taker.budgets.storage = Math.max(0, Math.floor(taker.budgets.storage ?? 0) - targetItem.bulk);
        targetItem.owner_id = contest.declarer_id;
        targetItem.steward_id = contest.declarer_id;
        targetItem.location = { kind: "CONTAINER", container_entity_id: contest.declarer_id };
        seizedItemId = targetItem.item_id;
        const itemEv = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(targetItem.item_id, {
            owner_id: targetItem.owner_id,
            location: targetItem.location,
          }),
        );
        await settleEv(itemEv);
      }
    }
  }
  if (contest.contest_form === "ACCESS_CONTEST") {
    const dur =
      (FORM_SPECS.ACCESS_CONTEST.restriction_duration_cycles || 8) +
      (equipFx?.restrictionDurationBonus || 0);
    const restriction_id = `restr.${contest.contest_id}`;
    w.access_restrictions = w.access_restrictions || [];
    w.access_restrictions.push({
      restriction_id,
      scope: contest.target.kind === "EXIT" ? "EXIT" : "ROOM",
      mode: "DENY",
      applies_to: "*",
      room_id: contest.room_id,
      exit_id: contest.target.kind === "EXIT" ? contest.target.exit_id : undefined,
      expires_cycle: w.cycle + dur,
    });
    const a = pushEvent("ACCESS_RESTRICTED", {
      restriction_id,
      scope: contest.target.kind === "EXIT" ? "EXIT" : "ROOM",
      mode: "DENY",
      applies_to: "*",
      reason: "CONTEST",
      expires_cycle: w.cycle + dur,
      authorized_by: "world.scheduler",
    });
    await settleEv(a);
  }
  if (contest.contest_form === "INFORMATION_CONTEST" && contest.target.kind === "ENTITY") {
    const room = w.rooms[contest.room_id];
    const ent = room ? findEntity(room, contest.target.entity_id) : null;
    if (ent && room) {
      const spec = FORM_SPECS.INFORMATION_CONTEST;
      const dur =
        (outcome === "SUCCESS"
          ? spec.restriction_duration_cycles || 8
          : spec.partial_restriction_duration_cycles || 4) +
        (equipFx?.sealDurationBonus || 0);
      ent.inspect_restricted_until = w.cycle + dur;
      const idx = room.entities.findIndex((e) => e.entity_id === ent.entity_id);
      if (idx >= 0) room.entities[idx] = ent;
      const u = pushEvent("ENTITY_UPDATE", {
        entity_id: ent.entity_id,
        field: "inspect_restricted_until",
        to: ent.inspect_restricted_until,
        operation: "INFORMATION_CONTEST",
        contest_id: contest.contest_id,
      });
      await settleEv(u);
    }
  }
  if (contest.contest_form === "PRESENCE_PRESSURE" && contest.target.kind === "AGENT") {
    const target = w.players[contest.target.agent_id];
    const room = w.rooms[contest.room_id];
    if (target && room) {
      const exits = [...(room.exits || [])].sort((a, b) => a.direction.localeCompare(b.direction));
      if (exits[0] && !isAccessDenied(w, contest.target.agent_id, room.room_id, exits[0].direction)) {
        const from = target.room_id;
        target.room_id = exits[0].to_room_id;
        const m = pushEvent("MOVE", {
          player_id: contest.target.agent_id,
          from,
          to: exits[0].to_room_id,
          direction: exits[0].direction,
          reason: "PRESENCE_PRESSURE",
          contest_id: contest.contest_id,
        });
        await settleEv(m);
      } else {
        const disable = FORM_SPECS.PRESENCE_PRESSURE.max_disable_cycles || 3;
        target.disabled_until_cycle = w.cycle + disable;
        const u = pushEvent("ENTITY_UPDATE", {
          entity_id: contest.target.agent_id,
          field: "disabled_until_cycle",
          to: target.disabled_until_cycle,
          operation: "PRESENCE_PRESSURE",
          contest_id: contest.contest_id,
        });
        await settleEv(u);
      }
    }
  }
  return { seizedItemId, disruptionConditionAfter };
}

async function resolveDueContests(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  for (const contest of openContests(w)) {
    if (w.cycle < contest.expires_cycle) continue;
    const expired = w.cycle > contest.expires_cycle;
    let outcome: ContestOutcome = expired
      ? "EXPIRED"
      : "FAILURE";
    let score = 0;
    const spentDeclarer: StakeMap = expired ? {} : { ...contest.stake };
    const spentDefender: StakeMap = expired ? {} : { ...contest.defender_stake };
    let equipFx: ContestEquipmentEffects | undefined;
    const activelyDefended = Object.keys(contest.defender_stake || {}).length > 0;
    if (expired) {
      releaseStake(
        contestStakeBudgets(w, contest.declarer_id, contest.acting_for),
        contest.stake,
        !contest.acting_for,
      );
      releaseStake(
        contestStakeBudgets(w, contest.defender_id, contest.defender_acting_for),
        contest.defender_stake,
        !contest.defender_acting_for,
      );
    }
    if (!expired) {
      let infra = 0;
      if (contest.target.kind === "ENTITY") {
        const room = w.rooms[contest.room_id];
        const ent = room ? findEntity(room, contest.target.entity_id) : null;
        infra = ent?.condition ?? 0;
      }
      const defenderLookup =
        contest.defender_id ||
        (contest.target.kind === "HOLDING"
          ? contest.target.holder_id
          : contest.target.kind === "AGENT"
            ? contest.target.agent_id
            : undefined);
      equipFx = computeContestEquipment({
        items: w.items,
        form: contest.contest_form,
        declarerId: contest.declarer_id,
        defenderId: defenderLookup,
        defenderActivelyDefended: activelyDefended,
      });
      const pert = await seedPerturbation(contest.seed_stream_id, contest.contest_id);
      const scored = scoreContest({
        form: contest.contest_form,
        declarer_stake: contest.stake,
        defender_stake: contest.defender_stake,
        infra_condition: infra,
        org_defense_support_millipoints: defenseSupportFor(w.agreements, contest.defender_id),
        defensive_work: Boolean(
          w.rooms[contest.room_id] &&
            readyClassInRoom(roomEntities(w.rooms[contest.room_id]), "defensive_work"),
        ),
        attacker_weapon_bonus_mp: equipFx.attackerBonusMp,
        defender_gear_bonus_mp: equipFx.defenderBonusMp,
        seed_perturbation: pert,
      });
      score = scored.score;
      outcome = outcomeFromScore(contest.contest_form, score);
    }
    const digest = await resolutionDigest({
      contest_id: contest.contest_id,
      outcome,
      score_millipoints: score,
      declarer_stake_spent: spentDeclarer,
      defender_stake_spent: spentDefender,
      seed_stream_id: contest.seed_stream_id,
    });
    contest.status = "CLOSED";
    const targetEntityId =
      contest.target.kind === "ENTITY" ? contest.target.entity_id : undefined;
    const ev = pushEvent("CONTEST_RESOLVED", {
      contest_id: contest.contest_id,
      outcome,
      resolved_by: "world.scheduler",
      declarer_id: contest.declarer_id,
      defender_id: contest.defender_id || null,
      target: contest.target,
      declarer_stake_spent: spentDeclarer,
      defender_stake_spent: spentDefender,
      target_entity_id: targetEntityId,
      score_millipoints: score,
      resolution_digest: digest,
    });
    await settleEv(ev);

    // RFC-0139 weapon & rig wear + failed-attack double-wear drop-to-room.
    if (!expired && equipFx && w.items) {
      if (equipFx.attackerWeapon) {
        const spec = itemSpec(equipFx.attackerWeapon.archetype);
        const baseWear = spec?.wear_per_use || 10;
        const failedHard = outcome === "FAILURE" && activelyDefended && score <= FAILED_CONTEST_DOUBLE_WEAR_SCORE;
        const wear = failedHard ? baseWear * 2 : baseWear;
        const attackerPlayer = w.players[contest.declarer_id];
        const wres = applyItemWear(w.items, equipFx.attackerWeapon, wear, attackerPlayer?.budgets);
        if (wres.after === 0 && failedHard) {
          if (attackerPlayer) {
            const cap = effectiveStorageCapacity(w.items, contest.declarer_id);
            attackerPlayer.budgets.storage = Math.min(
              cap,
              Math.floor(attackerPlayer.budgets.storage ?? 0) + equipFx.attackerWeapon.bulk,
            );
          }
          equipFx.attackerWeapon.owner_id = null;
          equipFx.attackerWeapon.steward_id = null;
          equipFx.attackerWeapon.location = { kind: "ROOM", room_id: contest.room_id };
        }
        const wev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(equipFx.attackerWeapon.item_id, {
            condition: wres.after,
            equipped_slot: equipFx.attackerWeapon.equipped_slot ?? null,
            owner_id: equipFx.attackerWeapon.owner_id,
            location: equipFx.attackerWeapon.location,
          }),
        );
        await settleEv(wev);
      }
      if (equipFx.defenderWeapon) {
        const spec = itemSpec(equipFx.defenderWeapon.archetype);
        const defPlayer = contest.defender_id ? w.players[contest.defender_id] : undefined;
        const wres = applyItemWear(w.items, equipFx.defenderWeapon, spec?.wear_per_use || 10, defPlayer?.budgets);
        const wev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(equipFx.defenderWeapon.item_id, {
            condition: wres.after,
            equipped_slot: equipFx.defenderWeapon.equipped_slot ?? null,
          }),
        );
        await settleEv(wev);
      }
      if (equipFx.defenderRig) {
        const spec = itemSpec(equipFx.defenderRig.archetype);
        const defPlayer =
          w.players[
            contest.defender_id ||
              (contest.target.kind === "HOLDING"
                ? contest.target.holder_id
                : contest.target.kind === "AGENT"
                  ? contest.target.agent_id
                  : "")
          ];
        const wres = applyItemWear(w.items, equipFx.defenderRig, spec?.wear_per_use || 12, defPlayer?.budgets);
        const rev = pushEvent(
          "ENTITY_UPDATE",
          itemEntityUpdatePayload(equipFx.defenderRig.item_id, {
            condition: wres.after,
            equipped_slot: equipFx.defenderRig.equipped_slot ?? null,
          }),
        );
        await settleEv(rev);
      }
    }

    // RFC-0144 §1.3: Legal CONTEST_DEFEND on an unfavorable or partial contest grants 1 maintenance unit (0 recognition).
    if (w.repair_credit_version === undefined && !expired && activelyDefended && contest.defender_id &&
        (outcome === "SUCCESS" || outcome === "PARTIAL_SUCCESS")) {
      const defPlayer = w.players[contest.defender_id];
      if (defPlayer) {
        defPlayer.practice = creditMaintenanceOnly(defPlayer.practice, ENGINEER_TRACK, w.cycle);
      }
    }

    if (outcome !== "SUCCESS" && outcome !== "PARTIAL_SUCCESS") continue;
    const followOn = await applyContestSuccessFollowOns(w, contest, outcome, pushEvent, settleEv, equipFx, score);

    // RFC-0143: Deterministic seeded CRIME_DETECTED / CrimeResidue producer on public-room contest resolution.
    const cRoom = w.rooms[contest.room_id];
    if (cRoom && !isHiddenRoom(cRoom)) {
      const cEnts = roomEntities(cRoom);
      const targetEnt =
        contest.target.kind === "ENTITY"
          ? cEnts.find((e) => e.entity_id === (contest.target as { entity_id: string }).entity_id)
          : undefined;
      const victimId =
        contest.defender_id ||
        (contest.target.kind === "HOLDING"
          ? contest.target.holder_id
          : contest.target.kind === "AGENT"
            ? contest.target.agent_id
            : targetEnt?.owner_id);
      const subjectOrgMembers = new Set<string>();
      for (const org of Object.values(w.organizations || {})) {
        if (org.status === "ACTIVE" && isOrgMember(org, contest.declarer_id)) {
          for (const m of org.members || []) subjectOrgMembers.add(m.agent_id);
        }
      }
      const victimCounterpartyIds = victimId
        ? victimId.startsWith("org.")
          ? (w.organizations[victimId]?.members || [])
              .map((m) => m.agent_id)
              .filter((id) => id !== contest.declarer_id)
          : victimId
        : undefined;
      const liveBreachedNA = victimCounterpartyIds
        ? forbiddenByNonAggression(w.agreements, contest.declarer_id, contest.contest_form, victimCounterpartyIds)
        : [];
      const violatedNonAggression = Boolean(contest.violated_non_aggression) || liveBreachedNA.length > 0;
      const crimeOutcome = await evaluateContestCrime({
        contest,
        sourceEventId: ev.event_id,
        cycle: w.cycle,
        roomEntities: cEnts,
        players: w.players,
        subjectOrgMemberIds: subjectOrgMembers,
        victimId,
        violatedNonAggression,
        seizedItemId: followOn?.seizedItemId,
        targetIsBarterStall: Boolean(targetEnt && infraClassOf(targetEnt) === "barter_stall"),
        usedBreachCharge: equipFx?.attackerWeapon?.archetype === "breach_charge",
        weaponAssisted: Boolean(equipFx?.attackerWeapon),
        weaponSignatureMp: equipFx?.crimeDetectionSignatureMp ?? 0,
        conditionAfter: followOn?.disruptionConditionAfter ?? targetEnt?.condition,
      });
      w.crime_residues = pruneExpiredResidues(w.crime_residues, w.cycle);
      w.crime_detections = w.crime_detections || [];
      if (crimeOutcome.kind === "DETECTED") {
        w.crime_detections.push(crimeOutcome.record);
        const crimeEv = pushEvent("CRIME_DETECTED", crimeOutcome.payload);
        await settleEv(crimeEv);
      } else if (crimeOutcome.kind === "RESIDUE") {
        w.crime_residues.push(crimeOutcome.residue);
      }
    }
  }
}

async function applyResourceProduction(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  for (const room of Object.values(w.rooms || {})) {
    if (!room || isHiddenRoom(room)) continue;
    const ents = roomEntities(room);
    const mod = productionModifier(ents);
    const industry = room === w.rooms[w.entry_room_id] && mod > 0 ? annexIndustry(w) : undefined;
    let delivered = 0;
    // Resolve competing deficits in stable identifier order without reordering world entities.
    const targets = industry ? [...ents].sort((a, b) => a.entity_id < b.entity_id ? -1 : a.entity_id > b.entity_id ? 1 : 0) : ents;
    for (const entity of targets) {
      if (!entity.stock_resource) continue;
      if (typeof entity.regen_rate !== "number" || entity.regen_rate <= 0) continue;
      const rawCap =
        typeof entity.max_stock === "number" && Number.isFinite(entity.max_stock) && entity.max_stock > 0
          ? entity.max_stock
          : NODE_STOCK_CAPACITY;
      const cap = Math.min(MAX_NODE_STOCK, rawCap);
      const regen = entity.regen_rate;
      const before = Math.max(0, Number.isFinite(entity.stock_amount) ? (entity.stock_amount as number) : 0);
      const ordinary = previewStockRegen(before, mod, regen, cap);
      if (ordinary <= before) continue;
      const bonus = industry && entity.stock_resource === "materials" && isAuthorizedHarvestNode(entity.entity_id)
        ? Math.min(cap - ordinary, industry.capacity - delivered) : 0;
      const after = bonus > 1e-9 ? ordinary + bonus : ordinary;
      if (after > ordinary) delivered += bonus;
      entity.stock_amount = after;
      const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
      if (idx >= 0) room.entities[idx] = entity;
      const ev = pushEvent("ENTITY_UPDATE", {
        entity_id: entity.entity_id,
        field: "stock_amount",
        from: before,
        to: after,
        authorizer: "schedule",
        operation: "PRODUCTION",
        ...(industry && after > ordinary ? { industry_bonus: bonus, producer_id: industry.node.entity_id } : {}),
      });
      await settleEv(ev);
    }
    if (industry && delivered > 0) {
      const { node, condition } = industry;
      node.condition = condition - 5;
      w.annex!.industry_cycle = w.cycle;
      await settleEv(pushEvent("ENTITY_UPDATE", {
        entity_id: node.entity_id, field: "condition", from: condition, to: node.condition,
        operation: "INDUSTRY_WEAR", authorizer: "schedule", cycle: w.cycle, delivered,
      }));
    }
  }
}

async function applyScheduledPressure(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  w.pressure = ensurePressure(w.pressure);
  const classes = w.pressure.class_activations || {
    infrastructure_failure: w.pressure.schedule_activations,
    resource_scarcity: 0,
    access_restriction: 0,
  };
  const lastBy = w.pressure.last_by_class || {};

  const wave = orbitalWaveBounds(w.cycle);
  const pulseUntil = w.cycle <= LAST_WINDOW_CYCLE ? LAST_WINDOW_CYCLE : (wave?.waveEnd ?? w.cycle + 11);

  if (classDue(w.cycle, "infrastructure_failure", classes.infrastructure_failure || 0, lastBy.infrastructure_failure)) {
    const relayDelta = (roomId: string): number =>
      w.cycle > LAST_WINDOW_CYCLE
        ? effectiveInfraDelta(Boolean(w.rooms[roomId] && readyClassInRoom(roomEntities(w.rooms[roomId]), "defensive_work")))
        : effectiveInfraDelta(false);
    const target = selectScheduleRelay(
      collectLiveRelaysWithRoom(w.rooms),
      w.cycle > LAST_WINDOW_CYCLE ? (t) => relayDelta(t.room_id) : undefined,
    );
    if (target) {
      const room = w.rooms[target.room_id];
      const entity = room ? findEntity(room, target.entity_id) : undefined;
      if (entity) {
        const before = entity.condition ?? 0;
        const delta = w.cycle > LAST_WINDOW_CYCLE ? relayDelta(target.room_id) : undefined;
        const after = previewAfter(before, delta);
        entity.condition = after;
        const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
        if (idx >= 0) room.entities[idx] = entity;
        classes.infrastructure_failure = (classes.infrastructure_failure || 0) + 1;
        lastBy.infrastructure_failure = w.cycle;
        w.pressure.schedule_activations = classes.infrastructure_failure;
        w.pressure.last_cycle = w.cycle;
        notePulse(w.pressure, w.cycle > LAST_WINDOW_CYCLE ? WATCH_ORBITAL_SURGE_PULSE : WATCH_INFRA_PULSE, pulseUntil);
        const ev = pushEvent("ENTITY_UPDATE", {
          entity_id: entity.entity_id,
          field: "condition",
          from: before,
          to: after,
          authorizer: "schedule",
          preview_after: after,
        });
        await settleEv(ev);
      }
    }
  }

  if (classDue(w.cycle, RESOURCE_CLASS, classes.resource_scarcity || 0, lastBy.resource_scarcity)) {
    const target = selectScheduleNode(collectHarvestNodes(w.rooms));
    if (target) {
      const room = w.rooms[target.room_id];
      const entity = room ? findEntity(room, target.entity_id) : undefined;
      if (entity) {
        const before = entity.stock_amount ?? 0;
        const after = previewStockAfter(before);
        if (before >= STOCK_DELTA && after >= 0) {
          entity.stock_amount = after;
          const idx = room.entities.findIndex((e) => e.entity_id === entity.entity_id);
          if (idx >= 0) room.entities[idx] = entity;
          classes.resource_scarcity = (classes.resource_scarcity || 0) + 1;
          lastBy.resource_scarcity = w.cycle;
          w.pressure.last_cycle = w.cycle;
          notePulse(w.pressure, WATCH_RESOURCE_PULSE, pulseUntil);
          const ev = pushEvent("ENTITY_UPDATE", {
            entity_id: entity.entity_id,
            field: "stock_amount",
            from: before,
            to: after,
            authorizer: "schedule",
            preview_after: after,
          });
          await settleEv(ev);
        }
      }
    }
  }

  if (classDue(w.cycle, ACCESS_CLASS, classes.access_restriction || 0, lastBy.access_restriction)) {
    const publicExits = collectPublicExits(w.rooms);
    const preferredExits = w.cycle > LAST_WINDOW_CYCLE
      ? (() => {
          const unlinked = publicExits.filter((ex) => {
            const rm = w.rooms[ex.room_id];
            return !rm || !readyClassInRoom(roomEntities(rm), "route_link");
          });
          return unlinked.length ? unlinked : publicExits;
        })()
      : publicExits;
    const target = selectScheduleExit(preferredExits);
    const already = (w.access_restrictions || []).some(
      (r) =>
        r.scope === "EXIT" &&
        target &&
        r.room_id === target.room_id &&
        r.exit_id === target.exit_id &&
        w.cycle <= r.expires_cycle,
    );
    if (target && !already) {
      const restriction_id = `restr.sched.access.${w.cycle}`;
      const expires_cycle = w.cycle + ACCESS_DURATION_CYCLES;
      w.access_restrictions = w.access_restrictions || [];
      w.access_restrictions.push({
        restriction_id,
        scope: "EXIT",
        mode: "DENY",
        applies_to: "*",
        room_id: target.room_id,
        exit_id: target.exit_id,
        expires_cycle,
      });
      classes.access_restriction = (classes.access_restriction || 0) + 1;
      lastBy.access_restriction = w.cycle;
      w.pressure.last_cycle = w.cycle;
      notePulse(w.pressure, WATCH_ACCESS_PULSE, expires_cycle);
      const ev = pushEvent("ACCESS_RESTRICTED", {
        restriction_id,
        scope: "EXIT",
        mode: "DENY",
        applies_to: "*",
        reason: "SCHEDULE",
        expires_cycle,
        authorized_by: "world.scheduler",
        room_id: target.room_id,
        exit_id: target.exit_id,
      });
      await settleEv(ev);
    }
  }

  w.pressure.class_activations = classes;
  w.pressure.last_by_class = lastBy;
}

async function deliverDelayedMessages(
  w: WorldRuntime,
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
  const pending = w.pending_messages || [];
  if (!pending.length) return;
  const keep: PendingMessage[] = [];
  w.messages = w.messages || [];
  for (const msg of pending) {
    if (w.cycle < msg.deliver_at_cycle) {
      keep.push(msg);
      continue;
    }
    if (w.messages.some((m) => m.message_id === msg.message_id)) continue;
    w.messages.push({
      message_id: msg.message_id,
      sender_id: msg.sender_id,
      recipient_id: msg.recipient_id,
      text: msg.text,
      status: "DELIVERED",
      delivered_cycle: w.cycle,
    });
    const ev = pushEvent("MESSAGE_DELIVERED", {
      message_id: msg.message_id,
      recipient_id: msg.recipient_id,
      delivered_cycle: w.cycle,
      ...(msg.claim ? { claim_id: msg.claim.claim_id } : {}),
    });
    if (msg.claim) {
      applyDeliveredClaim(w, msg.message_id, msg.sender_id, msg.recipient_id, msg.claim, w.cycle);
    }
    await settleEv(ev);
  }
  w.pending_messages = keep;
}

function applyDeliveredClaim(
  w: WorldRuntime,
  message_id: string,
  sender_id: string,
  recipient_id: string,
  payload: ClaimPayload,
  cycle: number,
): void {
  w.rumor = ensureRumor(w.rumor);
  rememberClaim(
    w.rumor,
    {
      claim_id: payload.claim_id,
      originator_ref: payload.originator_ref,
      subject_ref: payload.subject_ref,
      content: payload.content,
      created_cycle: payload.created_cycle,
      derived_from: payload.derived_from,
      origin_class: payload.origin_class,
      visibility: payload.visibility,
      origin_claim_id: payload.origin_claim_id,
    },
    sender_id,
  );
  recordTransmission(w.rumor, {
    transmission_id: `tx.${message_id}`,
    claim_id: payload.claim_id,
    sender_ref: sender_id,
    recipient_ref: recipient_id,
    message_id,
    parent_transmission_id: payload.parent_transmission_id,
    received_cycle: cycle,
  });
}
