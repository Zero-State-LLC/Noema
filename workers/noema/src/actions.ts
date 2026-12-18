/**
 * Hosted Player Action Map — Specs-aligned costs, normalization, affordances.
 * Authority: Noema-Specs PLAYER-ACTION-MAP + action-contracts.v01
 * COMMIT is wire/internal; humans use intent language.
 * GC2 PLAY thaw (RFC-0090): Chamber help names BUILD.
 * GC7 PLAY thaw (RFC-0095): Chamber help names CONTEST.
 * Diplomacy S2 (RFC-0100): Chamber help names AGREEMENT. WED / ATTEST stay omitted.
 * ACCESS_POLICY S3 (RFC-0104): Chamber help names ACCESS. WED / ATTEST stay omitted.
 */

import { ACCESS_POLICY_COST, ACCESS_PROFILE } from "./access-policy";
import { FOCUS_TRACKS, activeFocusTrackIds, type FocusState } from "./focus";
import {
  CONSTRUCTIBLE_CLASSES,
  CONSTRUCT_COSTS,
  CONNECT_COST,
  DISMANTLE_COST,
  REPURPOSE_COST,
  REPURPOSE_FROM_CLASS,
  SHARE_COST,
  SHARE_MAX_CO_OWNERS,
  UPGRADE_COST,
  VEST_COST,
  infraClassOf,
  isInProgress,
  liveClassInRoom,
  readyClassInRoom,
  withAnnexAttention,
  withWorkshopStorage,
  workshopStorageDiscount,
  type ConstructibleClass,
} from "./construction";
import {
  DECLARE_COST,
  DEFEND_COST,
  FORM_SPECS,
  MAX_OPEN_PER_AGENT,
  MAX_OPEN_PER_ROOM,
  type ContestForm,
  type ContestTarget,
  type OpenContest,
} from "./contest";
import {
  AGREEMENT_FORM_COST,
  AGREEMENT_TERMINATE_COST,
  AGREEMENT_TYPES,
  samePair,
  type FormalAgreement,
} from "./diplomacy";
import {
  assetInInstitutionScope,
  occupiedOfficesFor,
  REPAIR_PROFILE,
  TRADE_PROFILE,
  type OfficeRecord,
} from "./offices";
import {
  MAX_EMERGENCY_TEMPLATES_PER_ORG,
  canActivate,
  conditionHolds,
  defaultEmergencyTemplates,
} from "./emergency";
import {
  MAX_OPEN_CONTRACTS_PER_ORG,
  contractPredicateHolds,
  openContractsForOrg,
  type CivicContract,
} from "./contracts";
import { type EvidenceFragment, type LoreAttractor, type ScarRecord } from "./deep-time";
import { RULE_MEMBER_ORDER } from "./succession";
import { evidenceAccessible, type ReconstructionRecord } from "./reconstruction";
import { type DiscoveryState } from "./discovery";
import { moveEnergyCost } from "./transport";
import { ENERGY_GRANT, canConsumeCargo, reservedCargoFromTrades } from "./cargo";
import { roomHasSupersedingStall, WS02_EMERGENCY_SWAPS, type BarterStallState } from "./shops";
import {
  itemSpec,
  ITEM_CATALOG,
  ITEM_REPAIR_WORKSHOP,
  ITEM_SCRAP,
  REFINE_INPUT_SOUND,
  carriedItemBulk,
  effectiveStorageCapacity,
  equippedOperationalItem,
  hasRequiredCraftInfra,
  occupiedCargoExcludingItems,
  playerCarriedItems,
  refineCostForPractice,
  type PortableItem,
} from "./items";
import {
  constructStorageCost,
  MATERIAL_ARCHETYPES,
  consumeMaterialLots,
  materialCount,
  reconcileMaterialLots,
  type LotGrade,
  type MaterialArchetype,
  type MaterialLot,
} from "./lots";
import {
  ARCHIVIST_TRACK,
  ARTIFICER_TRACK,
  BROKER_TRACK,
  ENGINEER_TRACK,
  HERALD_TRACK,
  canOverhaul,
  isTrackRecognized,
  OVERHAUL_ENERGY_EXTRA,
  type PracticeState,
} from "./practice";
import {
  ARC_LANCE_INFLUENCE_DISCOUNT,
  SANCTION_BASE_COST,
  SANCTION_WINDOW_CYCLES,
  type CrimeDetectionRecord,
  type CrimeResidue,
} from "./crime";
import {
  type Budgets,
  type EntityRuntime,
  type OpenTrade,
  type Organization,
  TREASURY_STORAGE_CAP,
  TREASURY_CONSTRUCT_CLASSES,
  RECHARGE_ENERGY_CAP,
  RECHARGE_COOLDOWN_CYCLES,
  RECHARGE_MIN_GENERATOR_CONDITION,
  COSTS,
  orgCreateCost,
  type Affordance,
  isOrgOfficer,
  isOrgMember,
  isAdvisoryRuleDecisionAffordance,
  canPay,
  titleCaseLabel,
  isRepairable,
} from "./actions/model";

export {
  type Budgets,
  type EntityRuntime,
  type PlayerRuntime,
  type OpenTrade,
  type InboxMessage,
  DEFAULT_BUDGETS,
  sanitizeTradeAmounts,
  HOSTED_TIER1,
  BACKEND_GAPS_TIER2,
  BACKEND_GAPS_TIER3,
  type OrgRole,
  assignedOrgRole,
  type OrgMember,
  type Organization,
  SUPPLY_MAX,
  TREASURY_STORAGE_CAP,
  TREASURY_CONSTRUCT_CLASSES,
  RECHARGE_ENERGY_GRANT,
  RECHARGE_ENERGY_CAP,
  RECHARGE_COOLDOWN_CYCLES,
  RECHARGE_GENERATOR_WEAR,
  RECHARGE_MIN_GENERATOR_CONDITION,
  COSTS,
  orgCreateCost,
  type CanonicalAction,
  type Affordance,
  allocateOrgId,
  isOrgOfficer,
  isOrgMember,
  MAX_INFLUENCE,
  clampInfluence,
  creditBoundedInfluence,
  isAdvisoryRuleDecisionAffordance,
  cloneBudgets,
  canPay,
  debit,
  titleCaseLabel,
  normalizeKey,
  classifyResourceNode,
  enrichEntity,
  isRepairable,
  isHarvestable,
  type ClarifyPending,
} from "./actions/model";

export {
  type ResolveResult,
  CLARIFY_CHOICE_CAP,
  resolveVisibleEntity,
  resolvePlayerTarget,
  type MessageRecipientSet,
  resolveMessageRecipient,
  stripInspectNoun,
  parseHumanCommand,
  observationFingerprint,
  matchClarifyPick,
} from "./actions/text";

export {
  MAX_TEXT_COMMAND_LENGTH,
  MAX_STRUCTURED_COMMAND_LENGTH,
  hasPrototypePollutionKey,
  type ParseShape,
  type ParseResult,
  type HumanParseResult,
  classifyParseResult,
  canonicalizeDirection,
} from "./actions/parse";

export {
  normalizeStructuredCommand,
} from "./actions/structured";

function officeTrackFor(req: NonNullable<OfficeRecord["requires_track"]>) {
  if (req === "engineer") return ENGINEER_TRACK;
  if (req === "artificer") return ARTIFICER_TRACK;
  if (req === "archivist") return ARCHIVIST_TRACK;
  if (req === "herald") return HERALD_TRACK;
  return BROKER_TRACK;
}

/** Apply material quality before the workshop discount, matching construction. */
export function restoreCost(classId: ConstructibleClass, grade: LotGrade | undefined, discount: number) {
  const base = CONSTRUCT_COSTS[classId];
  const storage = constructStorageCost(base.storage || 0, grade);
  return withWorkshopStorage({ ...base, storage: storage || undefined }, discount);
}

/** A tool which breaks during harvest occupies its full carried bulk. */
export function personalHarvestQuote(budgets: Budgets, cutter: PortableItem | undefined, foundry = false) {
  const cost = cutter
    ? { ...COSTS.HARVEST, energy: Math.max(1, (COSTS.HARVEST.energy || 2) - 1) }
    : COSTS.HARVEST;
  const wear = foundry && cutter ? itemSpec("plasma_cutter")!.wear_per_use : 3;
  const extraBulk = foundry && cutter && cutter.condition <= wear
    ? Math.max(0, cutter.bulk - cutter.equipped_bulk) : 0;
  return { cost, wear, space: Math.max(0, (budgets.storage ?? 0) - extraBulk) };
}

export function rechargeCap(grid: boolean | undefined): number {
  return grid ? ENERGY_GRANT : RECHARGE_ENERGY_CAP;
}

export function activeGenerator(e: EntityRuntime, grid: boolean | undefined): boolean {
  return infraClassOf(e) === "generator" && !e.in_progress && !e.scar &&
    (e.condition ?? 0) >= RECHARGE_MIN_GENERATOR_CONDITION &&
    (!grid || (!e.unclaimed && Number.isSafeInteger(e.condition) && (e.condition ?? 0) <= 100));
}

export function deriveAffordances(input: {
  entities: EntityRuntime[];
  exits: Array<{ direction: string; to_room_name?: string; to_room_id?: string; two_way?: boolean }>;
  budgets: Budgets;
  otherPlayers: Array<{
    player_id: string;
    handle?: string;
    room_id?: string;
    /** GC1-S5: needed to tell whether a consent candidate meets requires_track. */
    practice?: PracticeState | null;
  }>;
  openTrades: OpenTrade[];
  organizations?: Organization[];
  cooperativeService?: boolean;
  industryTrial?: boolean;
  foundryTrial?: boolean;
  gridTrial?: boolean;
  /** Only the local field trial quotes a paid unreserved material lot. */
  fieldRepairCargo?: boolean;
  selfId: string;
  cautionToward?: Record<string, boolean>;
  practice?: PracticeState | null;
  cycle?: number;
  last_recharge_cycle?: number;
  focus?: FocusState | null;
  hiddenRoom?: boolean;
  roomId?: string;
  /** Retained occupancy, never a display-room fallback. */
  observerRoomId?: string;
  openContests?: OpenContest[];
  agreements?: FormalAgreement[];
  accessRestrictions?: Array<{
    scope: "EXIT" | "ROOM";
    mode: "DENY" | "ALLOW_ONLY";
    applies_to: string;
    room_id?: string;
    exit_id?: string;
    expires_cycle: number;
  }>;
  discovery?: DiscoveryState;
  reconstructions?: ReconstructionRecord[];
  /** Public infrastructure that may be named as an ATTEST subject even if not in this room. */
  attestSubjects?: EntityRuntime[];
  proposerImage?: Record<string, number>;
  harvestPressure?: number;
  hearsayBlockedThisCycle?: boolean;
  /** Current world ratchet premium; omitted by standalone callers for an unratcheted world. */
  orgCreateExtraInfluence?: number;
  /** RFC-0139: portable items & material lots for contextual tool/craft affordances. */
  items?: Record<string, PortableItem>;
  materialLots?: MaterialLot[];
  /** Grade used to reconcile legacy untyped occupied cargo, as in command execution. */
  legacyMaterialGrade?: LotGrade;
  /** RFC-0140: room barter stalls for contextual TRADE fulfill affordances. */
  stalls?: Record<string, BarterStallState>;
  /** RFC-0143: active forensic crime residues & recent detections for INVESTIGATE / SANCTION. */
  crimeResidues?: CrimeResidue[];
  crimeDetections?: CrimeDetectionRecord[];
  /** RFC-0137 / RFC-0138 / RFC-0144: contextual affordances for contracts, commemoration, remediation. */
  openContracts?: CivicContract[];
  scars?: ScarRecord[];
  loreAttractors?: LoreAttractor[];
  evidenceFragments?: EvidenceFragment[];
}): Affordance[] {
  const out: Affordance[] = [];
  const { entities, exits, budgets, otherPlayers, openTrades, organizations = [], selfId } = input;
  // Only unsolicited organization/share candidates use roster entitlement; MESSAGE
  // and TRADE retain their stricter current-room rule and explicit actions are unchanged.
  const suggestionTarget = (p: (typeof otherPlayers)[number]) =>
    (Boolean(input.observerRoomId) && p.room_id === input.observerRoomId) ||
    organizations.some((org) => org.status === "ACTIVE" && isOrgMember(org, selfId) && isOrgMember(org, p.player_id));

  const hasWelder = Boolean(equippedOperationalItem(input.items, selfId, "arc_welder"));
  const cutter = equippedOperationalItem(input.items, selfId, "plasma_cutter");
  const harvest = personalHarvestQuote(budgets, cutter, input.foundryTrial);
  const hasLens = Boolean(equippedOperationalItem(input.items, selfId, "chrono_lens"));
  const hasRig = Boolean(equippedOperationalItem(input.items, selfId, "cargo_rig"));
  const storageCap = effectiveStorageCapacity(input.items, selfId);
  const playerItemBulk = carriedItemBulk(input.items, selfId);
  // Match command execution without mutating the observed holdings. Item bulk
  // and equipped cargo-rig capacity must not be mistaken for material units.
  const reconciledMaterialLots = reconcileMaterialLots(
    input.materialLots,
    occupiedCargoExcludingItems(budgets.storage ?? 0, input.items, selfId),
    input.legacyMaterialGrade || "SOUND",
  );

  for (const e of entities) {
    const name = titleCaseLabel(e.label);
    const baseInspect = withAnnexAttention({ ...COSTS.INSPECT }, readyClassInRoom(entities, "archive_annex"));
    const inspectCost = hasLens && (baseInspect.attention || 0) > 0
      ? { ...baseInspect, attention: Math.max(0, (baseInspect.attention || 0) - 1) }
      : baseInspect;
    out.push({
      action: "INSPECT",
      verb: "INSPECT",
      label: `Inspect ${name}`,
      cmd: `inspect ${e.label}`,
      target_id: e.entity_id,
      target_label: e.label,
      requires: inspectCost,
      available: canPay(budgets, inspectCost),
      reason: canPay(budgets, inspectCost) ? undefined : "You do not have enough attention.",
      kind: "primary",
    });
    if (isRepairable(e, input.industryTrial)) {
      const baseRepair = { ...COSTS.REPAIR };
      if (hasWelder && (baseRepair.energy || 0) > 1) baseRepair.energy = (baseRepair.energy || 0) - 1;
      const repairCost = withWorkshopStorage(baseRepair, workshopStorageDiscount(entities));
      const fuel = { ...repairCost, storage: undefined };
      const cargoNeed = repairCost.storage || 0;
      const hasCargo = canConsumeCargo(
        budgets.storage ?? 0,
        cargoNeed,
        reservedCargoFromTrades(openTrades, selfId),
        storageCap,
        playerItemBulk,
      );
      const ok = canPay(budgets, fuel) && hasCargo;
      out.push({
        action: "REPAIR",
        verb: "COMMIT",
        operation: "REPAIR",
        label: `Repair ${name}`,
        cmd: `repair ${e.label}`,
        target_id: e.entity_id,
        target_label: e.label,
        requires: repairCost,
        available: ok,
        reason: ok ? undefined : !hasCargo ? "You do not have materials in hold." : "You do not have enough energy or compute.",
        kind: "primary",
      });
      if (canOverhaul(input.practice, input.cycle || 0, activeFocusTrackIds(input.focus))) {
        const overhaulCost = {
          ...repairCost,
          energy: (repairCost.energy || 0) + OVERHAUL_ENERGY_EXTRA,
        };
        const overhaulFuel = { ...overhaulCost, storage: undefined };
        const overhaulOk = canPay(budgets, overhaulFuel) && hasCargo;
        out.push({
          action: "REPAIR",
          verb: "COMMIT",
          operation: "REPAIR",
          label: `Overhaul ${name}`,
          cmd: `repair ${e.label} overhaul`,
          target_id: e.entity_id,
          target_label: e.label,
          extent: "overhaul",
          requires: overhaulCost,
          available: overhaulOk,
          reason: overhaulOk
            ? undefined
            : !hasCargo
              ? "You do not have materials in hold."
              : "You do not have enough energy or compute.",
          kind: "primary",
        });
      }
    }
    if (activeGenerator(e, input.gridTrial)) {
      const nowCycle = input.cycle ?? 0;
      const onCooldown =
        input.last_recharge_cycle != null && nowCycle - input.last_recharge_cycle < RECHARGE_COOLDOWN_CYCLES;
      const atCap = (budgets.energy ?? 0) >= rechargeCap(input.gridTrial);
      const ok = !onCooldown && !atCap;
      out.push({
        action: "RECHARGE",
        verb: "COMMIT",
        operation: "RECHARGE",
        label: `Recharge at ${name}`,
        cmd: `recharge ${e.label}`,
        target_id: e.entity_id,
        target_label: e.label,
        available: ok,
        reason: ok
          ? undefined
          : onCooldown
            ? "You must wait before drawing power from a generator again."
            : "Your energy is already full.",
        kind: "primary",
      });
    }
    if (e.stock_resource) {
      const hasStock = (e.stock_amount ?? 0) >= 1;
      const hasStorage = harvest.space >= 1;
      const canFuel = canPay(budgets, harvest.cost);
      const ok = hasStock && hasStorage && canFuel;
      const reason = ok
        ? undefined
        : !hasStock
          ? "Not enough stock available."
          : !hasStorage
            ? "You do not have enough free storage."
            : `You need energy ${input.foundryTrial ? harvest.cost.energy : 2} and compute 1 to harvest.`;
      out.push({
        action: "HARVEST",
        verb: "COMMIT",
        operation: "HARVEST",
        label: `Harvest ${name}`,
        cmd: `harvest ${e.label} 1`,
        target_id: e.entity_id,
        target_label: e.label,
        requires: input.foundryTrial ? harvest.cost : COSTS.HARVEST,
        available: ok,
        reason,
        hint: (input.harvestPressure || 0) > 4 ? "compact grounded signal preferred" : undefined,
        kind: "resource",
      });
    }
  }

  for (const x of exits) {
    const moveCost = {
      energy: moveEnergyCost(budgets.storage ?? 0, storageCap, readyClassInRoom(entities, "route_link") || hasRig),
    };
    const ok = canPay(budgets, moveCost);
    out.push({
      action: "MOVE",
      verb: "MOVE",
      label: `Move ${x.direction}${x.to_room_name ? " · " + x.to_room_name : ""}`,
      cmd: `move ${x.direction}`,
      target_id: x.direction,
      requires: moveCost,
      available: ok,
      reason: ok ? undefined : "You do not have enough energy.",
      kind: "move",
    });
  }

  for (const p of otherPlayers) {
    if (!input.observerRoomId || p.room_id !== input.observerRoomId || p.player_id === selfId) continue;
    const handle = p.handle || p.player_id.replace(/^player\./, "");
    const msgOk = canPay(budgets, COSTS.MESSAGE);
    out.push({
      action: "MESSAGE",
      verb: "MESSAGE",
      label: `Message ${handle}`,
      cmd: `message ${handle} "hello"`,
      target_id: p.player_id,
      target_label: handle,
      requires: COSTS.MESSAGE,
      available: msgOk,
      reason: msgOk ? undefined : "You do not have enough compute.",
      kind: "social",
    });
    const caution = input.cautionToward?.[p.player_id];
    const tradeCost = { compute: (COSTS.TRADE.compute || 1) + (caution ? 1 : 0) };
    const tradeOk = canPay(budgets, tradeCost);
    out.push({
      action: "TRADE",
      verb: "TRADE",
      label: `Trade with ${handle}`,
      cmd: `trade ${handle} offer=energy:1 want=energy:1`,
      target_id: p.player_id,
      target_label: handle,
      requires: tradeCost,
      available: true,  // P0: advertise even if tight budget
      reason: tradeOk ? undefined : caution ? "TRADE_CAUTION: You do not have enough compute." : "You do not have enough compute.",
      kind: "social",
    });
  }

  for (const t of openTrades) {
    if (t.status !== "OPEN") continue;
    if (t.counterparty_id === selfId) {
      const img = input.proposerImage?.[t.proposer_id] ?? 0;
      out.push({
        action: "TRADE_ACCEPT",
        verb: "TRADE",
        label: `Accept ${t.trade_id}`,
        cmd: `accept ${t.trade_id}`,
        target_id: t.trade_id,
        requires: COSTS.TRADE,
        available: canPay(budgets, COSTS.TRADE),
        hint: img <= 0 ? "standing is weak" : "trustworthy",
        kind: "social",
      });
      out.push({
        action: "TRADE_REJECT",
        verb: "TRADE",
        label: `Reject ${t.trade_id}`,
        cmd: `reject ${t.trade_id}`,
        target_id: t.trade_id,
        available: true,
        kind: "social",
      });
    }
    if (t.proposer_id === selfId) {
      out.push({
        action: "TRADE_CANCEL",
        verb: "TRADE",
        label: `Cancel ${t.trade_id}`,
        cmd: `cancel ${t.trade_id}`,
        target_id: t.trade_id,
        available: true,
        kind: "social",
      });
    }
  }

  // Organization affordances (role-gated; never a permanent global panel)
  const formCost = orgCreateCost(input.orgCreateExtraInfluence);
  const formOk = canPay(budgets, formCost);
  out.push({
    action: "ORG_CREATE",
    verb: "COMMIT",
    operation: "ORG_CREATE",
    label: "Form organization",
    cmd: 'form My Compact charter="local coordination"',
    requires: formCost,
    available: formOk,
    reason: formOk ? undefined : `You need influence ${formCost.influence} and compute ${formCost.compute} to form an organization.`,
    kind: "org",
  });
  for (const org of organizations) {
    if (org.status !== "ACTIVE") continue;
    const mine = isOrgMember(org, selfId);
    const officer = isOrgOfficer(org, selfId);
    if (mine) {
      out.push({
        action: "ORG_LEAVE",
        verb: "COMMIT",
        operation: "ORG_MEMBER_REMOVE",
        label: `Leave ${org.name}`,
        cmd: `leave ${org.org_id}`,
        target_id: org.org_id,
        target_label: org.name,
        requires: COSTS.ORG_MEMBER_REMOVE,
        available: canPay(budgets, COSTS.ORG_MEMBER_REMOVE),
        kind: "org",
      });
    }
    if (officer) {
      for (const p of otherPlayers) {
        if (p.player_id === selfId || isOrgMember(org, p.player_id) || !suggestionTarget(p)) continue;
        const handle = p.handle || p.player_id.replace(/^player\./, "");
        const invOk = canPay(budgets, COSTS.ORG_MEMBER_ADD);
        out.push({
          action: "ORG_INVITE",
          verb: "COMMIT",
          operation: "ORG_MEMBER_ADD",
          label: `Invite ${handle} to ${org.name}`,
          cmd: `invite ${handle} to ${org.org_id} role=member`,
          org_id: org.org_id,
          agent_id: p.player_id,
          role: "member",
          target_id: org.org_id,
          target_label: handle,
          requires: COSTS.ORG_MEMBER_ADD,
          available: invOk,
          reason: invOk ? undefined : "You need influence 1 and compute 2 to invite.",
          kind: "org",
        });
      }
      const createOk = canPay(budgets, COSTS.ORG_OFFICE_CREATE);
      const options = [{ display_name: "Notice", profile: "PUBLISH_NOTICE" }];
      if (input.cooperativeService && !Object.values(org.offices || {}).some(o =>
          o.status !== "RETIRED" && o.authority_profile === "OPERATE_RESOURCE_ACCOUNT")) {
        options.push({ display_name: "Works", profile: "OPERATE_RESOURCE_ACCOUNT" });
      }
      for (const { display_name, profile } of options) {
        out.push({
          action: "ORG_OFFICE_CREATE",
          verb: "COMMIT",
          operation: "ORG_OFFICE_CREATE",
          label: `Create ${display_name.toLowerCase()} office in ${org.name}`,
          cmd: `office create ${org.org_id} name="${display_name}" profile=${profile}`,
          org_id: org.org_id,
          display_name,
          profile,
          target_id: org.org_id,
          requires: COSTS.ORG_OFFICE_CREATE,
          available: createOk,
          kind: "org",
        });
      }
    }
    for (const office of Object.values(org.offices || {})) {
      if (office.status === "RETIRED") continue;
      if (officer && office.status === "VACANT") {
        for (const p of otherPlayers) {
          if (p.player_id === selfId || !isOrgMember(org, p.player_id)) continue;
          const handle = p.handle || p.player_id.replace(/^player\./, "");
          out.push({
            action: "ORG_OFFICE_ASSIGN",
            verb: "COMMIT",
            operation: "ORG_OFFICE_ASSIGN",
            label: `Assign ${office.display_name} to ${handle}`,
            cmd: `office assign ${office.office_id} ${handle}`,
            office_id: office.office_id,
            agent_id: p.player_id,
            target_id: office.office_id,
            target_label: handle,
            requires: COSTS.ORG_OFFICE_ASSIGN,
            available: canPay(budgets, COSTS.ORG_OFFICE_ASSIGN),
            kind: "org",
          });
        }
      }
      if (office.status === "OCCUPIED" && office.holder_player_id === selfId) {
        out.push({
          action: "ORG_OFFICE_VACATE",
          verb: "COMMIT",
          operation: "ORG_OFFICE_VACATE",
          label: `Resign ${office.display_name}`,
          cmd: `resign ${office.office_id}`,
          target_id: office.office_id,
          requires: COSTS.ORG_OFFICE_VACATE,
          available: canPay(budgets, COSTS.ORG_OFFICE_VACATE),
          kind: "org",
        });
        if (office.authority_profile === "OPERATE_RESOURCE_ACCOUNT") {
          // RFC-0133: treasury harvest per visible node, SUPPLY per Player present.
          const vault = org.treasury || { energy: 0, storage: 0 };
          for (const e of entities) {
            if (!e.stock_resource || (e.stock_amount ?? 0) < 1) continue;
            const room = TREASURY_STORAGE_CAP - (vault.storage ?? 0);
            out.push({
              action: "HARVEST",
              verb: "COMMIT",
              operation: "HARVEST",
              label: `Harvest ${titleCaseLabel(e.label)} for ${org.name}`,
              cmd: `harvest ${e.label} 1`,
              target_id: e.entity_id,
              target_label: e.label,
              acting_for: org.org_id,
              office_id: office.office_id,
              requires: COSTS.HARVEST,
              available: room >= 1 && canPay(budgets, COSTS.HARVEST),
              reason: room >= 1 ? undefined : "The treasury vault is full.",
              kind: "resource",
            });
          }
          for (const classId of TREASURY_CONSTRUCT_CLASSES) {
            // RFC-0133 amendment 1: treasury-funded generator / storage bay, owned by the organization.
            const cls = classId as ConstructibleClass;
            if (liveClassInRoom(entities, cls)) continue;
            const base = CONSTRUCT_COSTS[cls];
            const cargo = withWorkshopStorage({ ...base }, workshopStorageDiscount(entities)).storage || 0;
            const fuel = { ...base, storage: undefined };
            const vaultOk = (vault.storage ?? 0) >= cargo;
            const fuelOk = canPay(budgets, fuel);
            out.push({
              action: "BUILD",
              verb: "BUILD",
              operation: "CONSTRUCT",
              label: `Build a ${classId.replace(/_/g, " ")} for ${org.name}`,
              cmd: `build ${classId} for ${org.org_id}`,
              class: cls,
              acting_for: org.org_id,
              office_id: office.office_id,
              requires: fuel,
              available: vaultOk && fuelOk,
              reason: vaultOk ? (fuelOk ? undefined : "You do not have enough resources to construct.")
                : "The treasury cannot pay this build.",
              kind: "resource",
            });
          }
          for (const p of otherPlayers) {
            if (!input.observerRoomId || p.room_id !== input.observerRoomId || p.player_id === selfId) continue;
            for (const res of ["energy", "storage"] as const) {
              const have = vault[res] ?? 0;
              out.push({
                action: "SUPPLY",
                verb: "COMMIT",
                operation: "SUPPLY",
                label: `Supply ${res === "storage" ? "cargo" : res} to ${p.handle || p.player_id}`,
                cmd: `supply ${p.player_id} ${res}`,
                target_id: p.player_id,
                target_label: p.handle,
                player_id: p.player_id,
                acting_for: org.org_id,
                office_id: office.office_id,
                resource: res,
                requires: COSTS.ORG_OFFICE_ACT,
                available: have >= 1 && canPay(budgets, COSTS.ORG_OFFICE_ACT),
                reason: have >= 1 ? undefined : `Not enough ${res} in the treasury.`,
                kind: "org",
              });
            }
          }
        }
        if (office.authority_profile === "PUBLISH_NOTICE") {
          const noticeOk = canPay(budgets, COSTS.ORG_OFFICE_ACT);
          out.push({
            action: "ORG_OFFICE_ACT",
            verb: "COMMIT",
            operation: "ORG_OFFICE_ACT",
            label: `Post notice for ${org.name}`,
            cmd: `notice ${org.org_id} "posted"`,
            org_id: org.org_id,
            office_id: office.office_id,
            target_id: org.org_id,
            requires: COSTS.ORG_OFFICE_ACT,
            available: noticeOk,
            reason: noticeOk ? undefined : "You need compute 1.",
            kind: "org",
          });
        }
      }
      if (officer) {
        const retireOk = canPay(budgets, COSTS.ORG_OFFICE_RETIRE);
        out.push({
          action: "ORG_OFFICE_RETIRE",
          verb: "COMMIT",
          operation: "ORG_OFFICE_RETIRE",
          label: `Retire ${office.display_name}`,
          cmd: `office retire ${office.office_id}`,
          target_id: office.office_id,
          office_id: office.office_id,
          org_id: org.org_id,
          requires: COSTS.ORG_OFFICE_RETIRE,
          available: retireOk,
          reason: retireOk ? undefined : "You need compute 1.",
          kind: "org",
        });
        const ruleOk = canPay(budgets, COSTS.ORG_OFFICE_ACT);
        out.push({
          action: "ORG_SUCCESSION_RULE",
          verb: "COMMIT",
          operation: "ORG_SUCCESSION_RULE",
          label: `Publish member-order succession for ${office.display_name}`,
          cmd: `succession rule ${office.office_id} member_order`,
          target_id: office.office_id,
          office_id: office.office_id,
          rule_id: RULE_MEMBER_ORDER,
          requires: COSTS.ORG_OFFICE_ACT,
          available: ruleOk,
          reason: ruleOk ? undefined : "You need compute 1.",
          kind: "org",
        });
        const heir = otherPlayers.find((p) => p.player_id !== selfId && isOrgMember(org, p.player_id));
        if (heir) {
          const handle = heir.handle || heir.player_id.replace(/^player\./, "");
          out.push({
            action: "ORG_SUCCESSION_DESIGNATE",
            verb: "COMMIT",
            operation: "ORG_SUCCESSION_DESIGNATE",
            label: `Designate ${handle} for ${office.display_name}`,
            cmd: `succession ${office.office_id} ${handle}`,
            target_id: office.office_id,
            office_id: office.office_id,
            agent_id: heir.player_id,
            player_id: heir.player_id,
            successors: [heir.player_id],
            requires: COSTS.ORG_OFFICE_ACT,
            available: ruleOk,
            reason: ruleOk ? undefined : "You need compute 1.",
            kind: "org",
          });
        }
      }
      if (office.status === "VACANT" && mine) {
        // RFC-0060: any member may consent any member onto a vacant office, and
        // the named player is the candidate, not the consenting actor. Advertise
        // every eligible candidate — offering only the first made the rest
        // unreachable — and honour requires_track so `available` stays truthful.
        const trackId = office.requires_track ? officeTrackFor(office.requires_track) : null;
        const candidates = otherPlayers.filter(
          (p) =>
            p.player_id !== selfId &&
            isOrgMember(org, p.player_id) &&
            (!trackId || isTrackRecognized(p.practice, trackId)),
        );
        const ok = canPay(budgets, COSTS.ORG_OFFICE_ACT);
        for (const candidate of candidates) {
          const handle = candidate.handle || candidate.player_id.replace(/^player\./, "");
          out.push({
            action: "ORG_SUCCESSION_CONSENT",
            verb: "COMMIT",
            operation: "ORG_SUCCESSION_CONSENT",
            label: `Consent to ${handle} for ${office.display_name}`,
            cmd: `consent ${office.office_id} ${handle}`,
            target_id: office.office_id,
            office_id: office.office_id,
            agent_id: candidate.player_id,
            player_id: candidate.player_id,
            requires: COSTS.ORG_OFFICE_ACT,
            available: ok,
            reason: ok ? undefined : "You need compute 1.",
            kind: "org",
          });
        }
      }
    }
    const role = org.members.find((m) => m.agent_id === selfId)?.role || null;
    const templates = org.emergency_templates?.length ? org.emergency_templates : defaultEmergencyTemplates();
    let emN = 0;
    const actOk = canPay(budgets, COSTS.ORG_OFFICE_ACT);
    for (const template of templates) {
      if (emN >= 4) break;
      const source = canActivate(org, selfId, role, template);
      if (!source.ok) continue;
      if (template.capability === "REPAIR") {
        for (const e of entities) {
          if (emN >= 4) break;
          if (!assetInInstitutionScope(e, org.org_id, selfId)) continue;
          if (!conditionHolds(template, { entityCondition: e.condition ?? 0 })) continue;
          out.push({
            action: "ORG_EMERGENCY_ACTIVATE",
            verb: "COMMIT",
            operation: "ORG_EMERGENCY_ACTIVATE",
            label: `Declare repair emergency on ${titleCaseLabel(e.label)}`,
            cmd: `emergency activate ${org.org_id} ${template.template_id} ${e.entity_id}`,
            org_id: org.org_id,
            office_id: source.office_id,
            template_id: template.template_id,
            target_ref: e.entity_id,
            requires: COSTS.ORG_OFFICE_ACT,
            available: actOk,
            reason: actOk ? undefined : "You need compute 1.",
            kind: "org",
          });
          emN += 1;
        }
      } else if (conditionHolds(template, { treasury: org.treasury })) {
        out.push({
          action: "ORG_EMERGENCY_ACTIVATE",
          verb: "COMMIT",
          operation: "ORG_EMERGENCY_ACTIVATE",
          label: `Declare trade emergency for ${org.name}`,
          cmd: `emergency activate ${org.org_id} ${template.template_id} treasury`,
          org_id: org.org_id,
          office_id: source.office_id,
          template_id: template.template_id,
          target_ref: "treasury",
          requires: COSTS.ORG_OFFICE_ACT,
          available: actOk,
          reason: actOk ? undefined : "You need compute 1.",
          kind: "org",
        });
        emN += 1;
      }
    }
    for (const scope of org.emergency_scopes || []) {
      if (scope.status !== "ACTIVE") continue;
      const may =
        role === "founder" ||
        role === "officer" ||
        Boolean(
          scope.source_office_id &&
            org.offices?.[scope.source_office_id]?.status === "OCCUPIED" &&
            org.offices[scope.source_office_id]?.holder_player_id === selfId,
        );
      if (!may) continue;
      out.push({
        action: "ORG_EMERGENCY_REVOKE",
        verb: "COMMIT",
        operation: "ORG_EMERGENCY_REVOKE",
        label: `Revoke emergency ${scope.scope_id}`,
        cmd: `emergency revoke ${scope.scope_id}`,
        org_id: org.org_id,
        emergency_scope_id: scope.scope_id,
        template_id: scope.template_id,
        requires: COSTS.ORG_OFFICE_ACT,
        available: actOk,
        reason: actOk ? undefined : "You need compute 1.",
        kind: "org",
      });
    }
    if (!input.hiddenRoom && (role === "founder" || role === "officer") && templates.length < MAX_EMERGENCY_TEMPLATES_PER_ORG) {
      out.push({
        action: "ORG_EMERGENCY_DEFINE",
        verb: "COMMIT",
        operation: "ORG_EMERGENCY_DEFINE",
        label: `Define emergency template for ${org.name}`,
        cmd: `emergency define ${org.org_id} repair`,
        org_id: org.org_id,
        requires: COSTS.ORG_OFFICE_ACT,
        available: actOk,
        reason: actOk ? undefined : "You need compute 1.",
        kind: "org",
      });
    }
  }

  out.push({
    action: "LOOK",
    verb: "LOOK",
    label: "Look around",
    cmd: "look",
    requires: COSTS.LOOK,
    available: canPay(budgets, COSTS.LOOK),
    kind: "utility",
  });
  out.push({
    action: "WAIT",
    verb: "WAIT",
    label: "Wait",
    cmd: "wait",
    available: true,
    kind: "utility",
  });

  const current = input.focus?.track;
  for (const spec of FOCUS_TRACKS) {
    if (current === spec.id) continue;
    out.push({
      action: "FOCUS",
      verb: "COMMIT",
      operation: "FOCUS",
      label: spec.self.replace(/^You are focusing/, "Focus"),
      cmd: `focus ${spec.id}`,
      track: spec.id,
      available: true,
      kind: "utility",
    });
  }
  if (current) {
    out.push({
      action: "FOCUS",
      verb: "COMMIT",
      operation: "FOCUS",
      label: "Clear focus",
      cmd: "focus clear",
      clear: true,
      available: true,
      kind: "utility",
    });
  }

  const agreements = input.agreements || [];
  const agrFormOk = canPay(budgets, AGREEMENT_FORM_COST);
  const agrTermOk = canPay(budgets, AGREEMENT_TERMINATE_COST);
  for (const agr of agreements) {
    if (!agr.party_ids.includes(selfId)) continue;
    if (agr.status !== "OFFERED" && agr.status !== "ACTIVE") continue;
    if (agr.status === "OFFERED" && agr.offered_by !== selfId) continue;
    const otherId = agr.party_ids.find((id) => id !== selfId) || agr.party_ids[0];
    const other = otherPlayers.find((p) => p.player_id === otherId);
    const handle = other?.handle || String(otherId || "").replace(/^player\./, "") || agr.agreement_id;
    const pretty = agr.agreement_type.replace(/_/g, " ").toLowerCase();
    const withdrawing = agr.status === "OFFERED";
    out.push({
      action: "AGREEMENT_TERMINATE",
      verb: "COMMIT",
      operation: "AGREEMENT_TERMINATE",
      label: withdrawing ? `Withdraw ${pretty} offer with ${handle}` : `End ${pretty} with ${handle}`,
      cmd: `terminate agreement ${agr.agreement_id} reason=mutual`,
      target_id: agr.agreement_id,
      agreement_id: agr.agreement_id,
      agreement_type: agr.agreement_type,
      party_ids: agr.party_ids,
      agreement_reason: "MUTUAL",
      requires: AGREEMENT_TERMINATE_COST,
      available: agrTermOk,
      reason: agrTermOk ? undefined : "You need compute 1 to end that agreement.",
      kind: "social",
    });
  }

  const roomId = input.roomId;
  const nowCycle = input.cycle || 0;
  const mergeCost = (cost: Partial<Budgets>, stake: Record<string, number>): Partial<Budgets> => {
    const merged: Partial<Budgets> = { ...cost };
    for (const [k, amt] of Object.entries(stake)) {
      merged[k as keyof Budgets] = (merged[k as keyof Budgets] || 0) + amt;
    }
    return merged;
  };
  const payStake = (cost: Partial<Budgets>, stake: Record<string, number>) => canPay(budgets, mergeCost(cost, stake));
  const hereContests = (input.openContests || []).filter(
    (c) => c.status === "OPEN" && (!roomId || c.room_id === roomId),
  );
  if (!input.hiddenRoom && roomId) {
    for (const c of hereContests) {
      const expired = nowCycle >= c.expires_cycle;
      const participant = c.declarer_id === selfId || c.defender_id === selfId;
      if (participant && !expired) {
        out.push({
          action: "CONTEST_WITHDRAW",
          verb: "COMMIT",
          operation: "CONTEST_WITHDRAW",
          label: `Withdraw from ${c.contest_id}`,
          cmd: `withdraw ${c.contest_id}`,
          contest_id: c.contest_id,
          contest_form: c.contest_form,
          available: true,
          kind: "social",
        });
      }
      const canDefend =
        !expired &&
        c.declarer_id !== selfId &&
        (!c.defender_id || c.defender_id === selfId) &&
        Object.keys(c.defender_stake || {}).length === 0;
      if (canDefend) {
        const stake = { ...FORM_SPECS[c.contest_form].minimum_stake };
        const ok = payStake(DEFEND_COST, stake);
        out.push({
          action: "CONTEST_DEFEND",
          verb: "COMMIT",
          operation: "CONTEST_DEFEND",
          label: `Defend ${c.contest_id}`,
          cmd: `defend ${c.contest_id} stake=${contestStakeLine(stake)}`,
          contest_id: c.contest_id,
          contest_form: c.contest_form,
          stake,
          requires: mergeCost(DEFEND_COST, stake),
          available: ok,
          reason: ok ? undefined : "You do not have enough resources to defend.",
          kind: "social",
        });
      }
    }
    const ownOpen = (input.openContests || []).filter(
      (c) => c.status === "OPEN" && c.declarer_id === selfId,
    ).length;
    const roomOpen = hereContests.length;
    if (ownOpen < MAX_OPEN_PER_AGENT && roomOpen < MAX_OPEN_PER_ROOM) {
      const declareRows: Affordance[] = [];
      const pushDeclare = (
        form: ContestForm,
        target: ContestTarget,
        label: string,
        cmdTarget: string,
        target_id?: string,
      ) => {
        if (declareRows.length >= 8) return;
        const stake = { ...FORM_SPECS[form].minimum_stake };
        const ok = payStake(DECLARE_COST, stake);
        const pretty = form.replace(/_/g, " ").toLowerCase();
        const formCmd =
          form === "INFRASTRUCTURE_DISRUPTION"
            ? "disruption"
            : form === "RESOURCE_SEIZURE"
              ? "seizure"
              : form === "ACCESS_CONTEST"
                ? "access"
                : form === "PRESENCE_PRESSURE"
                  ? "presence"
                  : "information";
        declareRows.push({
          action: "CONTEST_DECLARE",
          verb: "COMMIT",
          operation: "CONTEST_DECLARE",
          label: `Contest ${pretty} · ${label}`,
          cmd: `contest ${formCmd} ${cmdTarget} stake=${contestStakeLine(stake)}`,
          target_id,
          target_label: label,
          contest_form: form,
          target,
          stake,
          requires: mergeCost(DECLARE_COST, stake),
          available: ok,
          reason: ok ? undefined : "You do not have enough resources to declare.",
          kind: "social",
        });
      };
      for (const e of entities) {
        const type = (e.entity_type || "").toUpperCase();
        if (type === "INFRASTRUCTURE") {
          pushDeclare(
            "INFRASTRUCTURE_DISRUPTION",
            { kind: "ENTITY", entity_id: e.entity_id },
            titleCaseLabel(e.label),
            e.label,
            e.entity_id,
          );
        } else if (type === "ARTIFACT") {
          pushDeclare(
            "INFORMATION_CONTEST",
            { kind: "ENTITY", entity_id: e.entity_id },
            titleCaseLabel(e.label),
            e.label,
            e.entity_id,
          );
        }
      }
      pushDeclare("ACCESS_CONTEST", { kind: "ROOM", room_id: roomId }, "this room", "here", roomId);
      for (const x of exits) {
        pushDeclare(
          "ACCESS_CONTEST",
          { kind: "EXIT", exit_id: x.direction },
          x.to_room_name || x.direction,
          x.direction,
          x.direction,
        );
      }
      for (const p of otherPlayers) {
        if (p.player_id === selfId) continue;
        if (p.room_id && p.room_id !== roomId) continue;
        if (!p.room_id) continue;
        const handle = p.handle || p.player_id.replace(/^player\./, "");
        pushDeclare(
          "PRESENCE_PRESSURE",
          { kind: "AGENT", agent_id: p.player_id },
          handle,
          handle,
          p.player_id,
        );
      }
      for (const e of entities) {
        if ((e.entity_type || "").toUpperCase() !== "INFRASTRUCTURE") continue;
        pushDeclare(
          "RESOURCE_SEIZURE",
          { kind: "ENTITY", entity_id: e.entity_id },
          titleCaseLabel(e.label),
          e.label,
          e.entity_id,
        );
      }
      out.push(...declareRows);
    }

    let formN = 0;
    const hereOthers = otherPlayers.filter((p) => p.player_id !== selfId && p.room_id === roomId);
    for (const p of hereOthers) {
      if (formN >= 10) break;
      const handle = p.handle || p.player_id.replace(/^player\./, "");
      for (const typ of AGREEMENT_TYPES) {
        if (formN >= 10) break;
        if (
          agreements.some(
            (a) => a.status === "ACTIVE" && a.agreement_type === typ && samePair(a.party_ids, selfId, p.player_id),
          )
        ) {
          continue;
        }
        if (
          agreements.some(
            (a) =>
              a.status === "OFFERED" &&
              a.agreement_type === typ &&
              a.offered_by === selfId &&
              samePair(a.party_ids, selfId, p.player_id),
          )
        ) {
          continue;
        }
        const incoming = agreements.some(
          (a) =>
            a.status === "OFFERED" &&
            a.agreement_type === typ &&
            a.offered_by === p.player_id &&
            samePair(a.party_ids, selfId, p.player_id),
        );
        const pretty = typ.replace(/_/g, " ").toLowerCase();
        const typeCmd =
          typ === "NON_AGGRESSION"
            ? "non_aggression"
            : typ === "RESOURCE_COMMITMENT"
              ? "commitment"
              : typ === "MUTUAL_DEFENSE"
                ? "defense"
                : typ.toLowerCase();
        out.push({
          action: "AGREEMENT_FORM",
          verb: "COMMIT",
          operation: "AGREEMENT_FORM",
          label: incoming ? `Accept ${pretty} with ${handle}` : `Offer ${pretty} to ${handle}`,
          cmd: `form agreement ${typeCmd} with ${handle}`,
          target_id: p.player_id,
          target_label: handle,
          player_id: p.player_id,
          agreement_type: typ,
          party_ids: [p.player_id],
          requires: AGREEMENT_FORM_COST,
          available: agrFormOk,
          reason: agrFormOk ? undefined : "You do not have enough resources to form an agreement.",
          kind: "social",
        });
        formN += 1;
      }
    }

    const liveRestrictions = (input.accessRestrictions || []).filter(
      (r) => r.room_id === roomId && nowCycle <= r.expires_cycle,
    );
    const herePeople = otherPlayers.filter((p) => p.player_id !== selfId && p.room_id === roomId);
    let accessN = 0;
    for (const org of organizations) {
      if (accessN >= 8) break;
      const seats = occupiedOfficesFor(org, selfId, ACCESS_PROFILE);
      if (!seats.length) continue;
      const office_id = seats.length > 1 ? seats[0].office_id : undefined;
      const purse = org.treasury || { attention: 0, compute: 0, energy: 0, influence: 0, storage: 0 };
      const ok = canPay(purse, ACCESS_POLICY_COST);
      const pushAccess = (
        scope: "EXIT" | "ROOM",
        mode: "DENY" | "CLEAR" | "ALLOW_ONLY",
        applies_to: string,
        direction?: string,
        label?: string,
      ) => {
        if (accessN >= 8) return;
        const where = scope === "ROOM" ? "here" : direction || "";
        const modeCmd = mode === "ALLOW_ONLY" ? "allow" : mode.toLowerCase();
        const appliesCmd = mode === "ALLOW_ONLY" ? ` applies_to=${applies_to}` : "";
        out.push({
          action: "ACCESS_POLICY",
          verb: "COMMIT",
          operation: "ACCESS_POLICY",
          label: label || `${mode === "ALLOW_ONLY" ? "Allow" : mode === "CLEAR" ? "Clear" : "Deny"} access ${where}`,
          cmd: `access ${where} ${modeCmd} for ${org.org_id}${appliesCmd}`,
          org_id: org.org_id,
          acting_for: org.org_id,
          office_id,
          scope,
          mode,
          applies_to,
          direction: scope === "EXIT" ? direction : undefined,
          requires: ACCESS_POLICY_COST,
          available: ok,
          reason: ok ? undefined : "The institution cannot pay that access change.",
          kind: "org",
        });
        accessN += 1;
      };
      for (const x of exits) {
        pushAccess("EXIT", "DENY", "*", x.direction);
      }
      pushAccess("ROOM", "DENY", "*");
      for (const r of liveRestrictions) {
        const dir = r.scope === "EXIT" ? r.exit_id : undefined;
        if (r.scope === "EXIT" && !dir) continue;
        pushAccess(
          r.scope,
          "CLEAR",
          r.applies_to,
          dir,
          r.scope === "ROOM" ? "Clear access here" : `Clear access ${dir}`,
        );
      }
      for (const p of herePeople) {
        const handle = p.handle || p.player_id.replace(/^player\./, "");
        for (const x of exits) {
          pushAccess("EXIT", "ALLOW_ONLY", p.player_id, x.direction, `Allow ${handle} ${x.direction}`);
        }
      }
    }
    // RFC-0144 §3: contextual ORG_JOIN for OPEN_CHARTER or explicitly invited non-members.
    for (const org of organizations) {
      if (org.status !== "ACTIVE" || isOrgMember(org, selfId)) continue;
      const openCharter = Boolean(org.governance_rule?.published && org.governance_rule.admission_mode === "OPEN_CHARTER");
      const invited = (org.invited_player_ids || []).includes(selfId);
      if (!openCharter && !invited) continue;
      const ok = canPay(budgets, COSTS.ORG_JOIN);
      out.push({
        action: "ORG_JOIN",
        verb: "COMMIT",
        operation: "ORG_JOIN",
        org_id: org.org_id,
        target_id: org.org_id,
        label: `Join ${org.name}`,
        cmd: `join ${org.org_id}`,
        requires: COSTS.ORG_JOIN,
        available: ok,
        reason: ok ? undefined : "Requires compute 1 to join.",
        kind: "org",
      });
    }
  }

  if (!input.hiddenRoom) {
    for (const classId of CONSTRUCTIBLE_CLASSES) {
      if (liveClassInRoom(entities, classId)) continue;
      const base = CONSTRUCT_COSTS[classId];
      const discount = workshopStorageDiscount(entities);
      const cost = input.gridTrial && classId === "generator"
        ? restoreCost(classId, input.legacyMaterialGrade, discount)
        : withWorkshopStorage({ ...base }, discount);
      const cargoNeed = cost.storage || 0;
      const fuel = { ...cost, storage: undefined };
      const hasCargo = canConsumeCargo(
        budgets.storage ?? 0,
        cargoNeed,
        reservedCargoFromTrades(openTrades, selfId),
        storageCap,
        playerItemBulk,
      );
      const ok = canPay(budgets, fuel) && hasCargo;
      const pretty = classId.replace(/_/g, " ");
      out.push({
        action: "BUILD",
        verb: "BUILD",
        operation: "CONSTRUCT",
        label: `Construct ${pretty}`,
        cmd: `construct ${pretty}`,
        class: classId,
        requires: cost,
        available: ok,
        reason: ok
          ? undefined
          : !hasCargo
            ? "You do not have materials in hold."
            : "You do not have enough resources to construct.",
        hint: (input.harvestPressure || 0) > 4 ? "compact grounded signal preferred" : undefined,
        kind: "utility",
      });
    }

    const artifacts = entities.filter(
      (e) => (e.entity_type || "").toUpperCase() === "ARTIFACT" && !e.archive_claim && !e.archive_subject_entity_id,
    );
    const localInfra = entities.filter((e) => (e.entity_type || "").toUpperCase() === "INFRASTRUCTURE");
    const extraInfra = (input.attestSubjects || []).filter(
      (e) => (e.entity_type || "").toUpperCase() === "INFRASTRUCTURE",
    );
    const subjects = [...localInfra];
    for (const sub of extraInfra) {
      if (!subjects.some((s) => s.entity_id === sub.entity_id)) subjects.push(sub);
    }
    let attestN = 0;
    for (const art of artifacts) {
      for (const sub of subjects) {
        if (attestN >= 6) break;
        for (const claim of ["OPERATING", "DESTROYED"] as const) {
          if (attestN >= 6) break;
          const attestCost = withAnnexAttention({ ...COSTS.ATTEST }, readyClassInRoom(entities, "archive_annex"));
          // Public distant subjects remain discoverable, but the executor requires co-location.
          const subjectIsLocal = localInfra.some((e) => e.entity_id === sub.entity_id);
          const ok = subjectIsLocal && canPay(budgets, attestCost);
          out.push({
            action: "ATTEST",
            verb: "COMMIT",
            operation: "ATTEST",
            label: `Attest ${titleCaseLabel(art.label)} — ${titleCaseLabel(sub.label)} ${claim.toLowerCase()}`,
            cmd: `attest ${art.label} subject=${sub.entity_id} claim=${claim}`,
            target_id: art.entity_id,
            target_label: art.label,
            subject_id: sub.entity_id,
            archive_claim: claim,
            requires: attestCost,
            available: ok,
            reason: !subjectIsLocal ? "You must be in the same room to attest."
              : ok ? undefined : "You do not have enough attention.",
            hint: input.hearsayBlockedThisCycle ? "ungrounded claims will not land" : undefined,
            kind: "utility",
          });
          attestN += 1;
        }
      }
    }

    const holdsNamed = (orgId?: string) =>
      Boolean(
        orgId &&
          organizations.some(
            (o) => o.org_id === orgId && occupiedOfficesFor(o, selfId, REPAIR_PROFILE).length > 0,
          ),
      );
    const stewardOf = (e: EntityRuntime) =>
      e.owner_id === selfId ||
      e.co_owner_id === selfId ||
      e.co_owner_2_id === selfId ||
      e.co_owner_3_id === selfId ||
      e.co_owner_4_id === selfId ||
      e.co_owner_5_id === selfId ||
      holdsNamed(e.owner_id);
    const coOwnersOf = (e: EntityRuntime) =>
      [e.co_owner_id, e.co_owner_2_id, e.co_owner_3_id, e.co_owner_4_id, e.co_owner_5_id].filter(
        (id): id is string => Boolean(id),
      );
    const cargoOk = (need: number) =>
      canConsumeCargo(
        budgets.storage ?? 0,
        need,
        reservedCargoFromTrades(openTrades, selfId),
        storageCap,
        playerItemBulk,
      );
    let stewardAffN = 0;
    for (const e of entities) {
      const classId = infraClassOf(e);
      const name = titleCaseLabel(e.label);
      if (isInProgress(e)) {
        const cost = COSTS.BUILD_CONTRIBUTE;
        const need = cost.storage || 0;
        const fuel = { ...cost, storage: undefined };
        const ok = canPay(budgets, fuel) && cargoOk(need);
        out.push({
          action: "BUILD",
          verb: "BUILD",
          operation: "BUILD_CONTRIBUTE",
          label: `Contribute to ${name}`,
          cmd: `contribute ${e.entity_id}`,
          target_id: e.entity_id,
          target_label: e.label,
          requires: cost,
          available: ok,
          reason: ok
            ? undefined
            : !cargoOk(need)
              ? "You do not have materials in hold."
              : "You need energy 2 and compute 1 to contribute.",
          kind: "utility",
        });
      }
      if (classId && (e.unclaimed || stewardOf(e))) {
        const ok = canPay(budgets, DISMANTLE_COST);
        out.push({
          action: "BUILD",
          verb: "BUILD",
          operation: "DISMANTLE",
          label: `Dismantle ${name}`,
          cmd: `dismantle ${e.label}`,
          target_id: e.entity_id,
          target_label: e.label,
          requires: DISMANTLE_COST,
          available: ok,
          reason: ok ? undefined : "You need energy 4 and compute 2 to dismantle.",
          kind: "utility",
        });
      }
      if (classId === "workshop" && stewardOf(e) && !isInProgress(e)) {
        if (!e.unclaimed && (e.upgrade_tier || 0) < 1) {
          const cost = withWorkshopStorage({ ...UPGRADE_COST }, workshopStorageDiscount(entities));
          const need = cost.storage || 0;
          const fuel = { ...cost, storage: undefined };
          const ok = canPay(budgets, fuel) && cargoOk(need);
          out.push({
            action: "BUILD",
            verb: "BUILD",
            operation: "UPGRADE",
            label: `Upgrade ${name}`,
            cmd: `upgrade ${e.label}`,
            target_id: e.entity_id,
            target_label: e.label,
            requires: cost,
            available: ok,
            reason: ok
              ? undefined
              : !cargoOk(need)
                ? "You do not have materials in hold."
                : "You do not have enough resources to upgrade.",
            kind: "utility",
          });
        }
        if (classId === REPURPOSE_FROM_CLASS) {
          const cost = withWorkshopStorage({ ...REPURPOSE_COST }, workshopStorageDiscount(entities));
          const need = cost.storage || 0;
          const fuel = { ...cost, storage: undefined };
          const ok = canPay(budgets, fuel) && cargoOk(need);
          out.push({
            action: "BUILD",
            verb: "BUILD",
            operation: "REPURPOSE",
            label: `Repurpose ${name} as a storage bay`,
            cmd: `repurpose ${e.label}`,
            target_id: e.entity_id,
            target_label: e.label,
            requires: cost,
            available: ok,
            reason: ok
              ? undefined
              : !cargoOk(need)
                ? "You do not have materials in hold."
                : "You do not have enough resources to repurpose.",
            kind: "utility",
          });
        }
      }
      if (
        classId &&
        e.unclaimed &&
        stewardOf(e) &&
        !e.scar &&
        (e.entity_type || "").toUpperCase() !== "RUIN"
      ) {
        const cost = restoreCost(classId, input.industryTrial ? input.legacyMaterialGrade : undefined,
          workshopStorageDiscount(entities));
        const need = cost.storage || 0;
        const fuel = { ...cost, storage: undefined };
        const ok = canPay(budgets, fuel) && cargoOk(need);
        out.push({
          action: "BUILD",
          verb: "BUILD",
          operation: "RESTORE",
          label: `Restore ${name}`,
          cmd: `restore ${e.label}`,
          target_id: e.entity_id,
          target_label: e.label,
          requires: cost,
          available: ok,
          reason: ok
            ? undefined
            : !cargoOk(need)
              ? "You do not have materials in hold."
              : "You do not have enough resources to restore.",
          kind: "utility",
        });
      }
      const ruin = Boolean(e.scar) || (e.entity_type || "").toUpperCase() === "RUIN";
      const frozen = ruin || Boolean(e.unclaimed) || isInProgress(e);
      const orgOwned = Boolean(e.owner_id && organizations.some((o) => o.org_id === e.owner_id));
      const partners = coOwnersOf(e);
      if (classId && !frozen && e.owner_id === selfId && !orgOwned && partners.length === 0) {
        for (const org of organizations) {
          if (org.status !== "ACTIVE") continue;
          if (!occupiedOfficesFor(org, selfId, REPAIR_PROFILE).length) continue;
          const ok = canPay(budgets, VEST_COST);
          out.push({
            action: "BUILD",
            verb: "BUILD",
            operation: "VEST",
            label: `Vest ${name} to ${org.name}`,
            cmd: `vest ${e.label} to ${org.org_id}`,
            target_id: e.entity_id,
            target_label: e.label,
            org_id: org.org_id,
            requires: VEST_COST,
            available: ok,
            reason: ok ? undefined : "You need compute 1 to vest.",
            kind: "utility",
          });
        }
      }
      if (
        classId &&
        !frozen &&
        e.owner_id === selfId &&
        !orgOwned &&
        partners.length < SHARE_MAX_CO_OWNERS
      ) {
        for (const p of otherPlayers) {
          if (p.player_id === selfId || p.player_id === e.owner_id || partners.includes(p.player_id) || !suggestionTarget(p)) continue;
          const handle = p.handle || p.player_id.replace(/^player\./, "");
          const ok = canPay(budgets, SHARE_COST);
          out.push({
            action: "BUILD",
            verb: "BUILD",
            operation: "SHARE",
            label: `Share ${name} with ${handle}`,
            cmd: `share ${e.label} with ${handle}`,
            target_id: e.entity_id,
            target_label: e.label,
            player_id: p.player_id,
            requires: SHARE_COST,
            available: ok,
            reason: ok ? undefined : "You need compute 1 to share.",
            kind: "utility",
          });
        }
      }
      if (classId === "route_link" && !frozen && stewardOf(e)) {
        for (const x of exits) {
          if (!x.two_way) continue;
          const dest = x.direction;
          const ok = canPay(budgets, CONNECT_COST);
          const toward = x.to_room_name || dest;
          out.push({
            action: "BUILD",
            verb: "BUILD",
            operation: "CONNECT",
            label: `Connect ${name} toward ${toward}`,
            cmd: `connect ${e.label} to ${dest}`,
            target_id: e.entity_id,
            target_label: e.label,
            dest,
            requires: CONNECT_COST,
            available: ok,
            reason: ok ? undefined : "You need compute 1 to connect.",
            kind: "utility",
          });
        }
      }
      // RFC-0144 §2: contextual ASSIGN_STEWARD for assets owned by self or actor's authorized org office.
      if (!frozen && stewardAffN < 4) {
        const ownerOrg = e.owner_id
          ? organizations.find(
              (o) =>
                o.status === "ACTIVE" &&
                o.org_id === e.owner_id &&
                (occupiedOfficesFor(o, selfId, REPAIR_PROFILE).length > 0 ||
                  occupiedOfficesFor(o, selfId, TRADE_PROFILE).length > 0),
            )
          : undefined;
        const canAssignSteward = e.owner_id === selfId || Boolean(ownerOrg);
        if (canAssignSteward) {
          const ok = canPay(budgets, COSTS.ASSIGN_STEWARD);
          const candPlayer = otherPlayers.find(
            (p) => p.player_id !== selfId && p.player_id !== e.steward_id && suggestionTarget(p),
          );
          const candOffice = ownerOrg
            ? Object.values(ownerOrg.offices || {}).find(
                (o) => o.status !== "RETIRED" && o.office_id !== e.steward_office_id,
              )
            : undefined;
          if (candPlayer) {
            const handle = candPlayer.handle || candPlayer.player_id.replace(/^player\./, "");
            out.push({
              action: "ASSIGN_STEWARD",
              verb: "COMMIT",
              operation: "ASSIGN_STEWARD",
              label: `Assign ${handle} as steward of ${name}`,
              cmd: `steward ${e.entity_id} ${candPlayer.player_id}`,
              target_id: e.entity_id,
              target_label: e.label,
              steward_id: candPlayer.player_id,
              player_id: candPlayer.player_id,
              requires: COSTS.ASSIGN_STEWARD,
              available: ok,
              reason: ok ? undefined : "You need compute 1 to assign stewardship.",
              kind: "org",
            });
            stewardAffN += 1;
          } else if (candOffice) {
            out.push({
              action: "ASSIGN_STEWARD",
              verb: "COMMIT",
              operation: "ASSIGN_STEWARD",
              label: `Assign ${candOffice.display_name} as steward of ${name}`,
              cmd: `steward ${e.entity_id} ${candOffice.office_id}`,
              target_id: e.entity_id,
              target_label: e.label,
              steward_office_id: candOffice.office_id,
              office_id: candOffice.office_id,
              org_id: ownerOrg!.org_id,
              requires: COSTS.ASSIGN_STEWARD,
              available: ok,
              reason: ok ? undefined : "You need compute 1 to assign stewardship.",
              kind: "org",
            });
            stewardAffN += 1;
          }
        }
      }
    }
    // RFC-0137: contextual COMMEMORATE for crystallized lore or fossilized public scars not yet commemorated.
    const commemoratedRefs = new Set(
      entities.map((e) => e.commemorated_ref).filter((r): r is string => Boolean(r)),
    );
    let commN = 0;
    const commOk = canPay(budgets, COSTS.COMMEMORATE);
    for (const lore of input.loreAttractors || []) {
      if (commN >= 2) break;
      if (lore.room_id && input.roomId && lore.room_id !== input.roomId) continue;
      if (lore.basin !== "crystallized" && lore.weight < 0.8) continue;
      if (commemoratedRefs.has(lore.attractor_id)) continue;
      out.push({
        action: "COMMEMORATE",
        verb: "COMMIT",
        operation: "COMMEMORATE",
        label: `Commemorate ${lore.label}`,
        cmd: `commemorate ${lore.attractor_id}`,
        target_id: lore.attractor_id,
        target_label: lore.label,
        requires: COSTS.COMMEMORATE,
        available: commOk,
        reason: commOk ? undefined : "You need attention 2 and influence 1 to commemorate.",
        kind: "utility",
      });
      commN += 1;
    }
    for (const scar of input.scars || []) {
      if (commN >= 2) break;
      if (scar.room_id !== input.roomId || scar.visibility !== "public" || !scar.fossilized) continue;
      if (commemoratedRefs.has(scar.scar_id)) continue;
      out.push({
        action: "COMMEMORATE",
        verb: "COMMIT",
        operation: "COMMEMORATE",
        label: `Commemorate ${scar.domain} scar`,
        cmd: `commemorate ${scar.scar_id}`,
        target_id: scar.scar_id,
        requires: COSTS.COMMEMORATE,
        available: commOk,
        reason: commOk ? undefined : "You need attention 2 and influence 1 to commemorate.",
        kind: "utility",
      });
      commN += 1;
    }
    // RFC-0137: contextual REMEDIATE for active pre-fossilization public economic scars in this room.
    const remCost = withWorkshopStorage(COSTS.REMEDIATE, workshopStorageDiscount(entities));
    const remCargoNeed = remCost.storage || 0;
    const remFuel = { ...remCost, storage: undefined };
    const remOk = canPay(budgets, remFuel) && cargoOk(remCargoNeed);
    let remN = 0;
    for (const scar of input.scars || []) {
      if (remN >= 2) break;
      if (
        scar.room_id !== input.roomId ||
        scar.visibility !== "public" ||
        scar.domain !== "economic" ||
        scar.fossilized ||
        scar.strength < 0.05
      ) {
        continue;
      }
      out.push({
        action: "REMEDIATE",
        verb: "COMMIT",
        operation: "REMEDIATE",
        label: "Remediate economic scar",
        cmd: `remediate ${scar.scar_id}`,
        target_id: scar.scar_id,
        requires: remCost,
        available: remOk,
        reason: remOk
          ? undefined
          : !cargoOk(remCargoNeed)
            ? "You do not have enough materials in hold to remediate."
            : "You need energy 3 and compute 1 to remediate.",
        kind: "utility",
      });
      remN += 1;
    }
    // RFC-0138 / RFC-0144: contextual CONTRACT_POST for authorized org founders/officers.
    const allOpenContracts = input.openContracts || [];
    const contractMap = Object.fromEntries(allOpenContracts.map((c) => [c.contract_id, c]));
    let postN = 0;
    for (const org of organizations) {
      if (postN >= 2) break;
      if (org.status !== "ACTIVE") continue;
      const canPost =
        org.creator_id === selfId ||
        occupiedOfficesFor(org, selfId, TRADE_PROFILE).length > 0 ||
        occupiedOfficesFor(org, selfId, "PUBLISH_NOTICE").length > 0;
      if (!canPost) continue;
      if (openContractsForOrg(contractMap, org.org_id).length >= MAX_OPEN_CONTRACTS_PER_ORG) continue;
      const damaged = entities.find(
        (e) =>
          (e.entity_type || "").toUpperCase() === "INFRASTRUCTURE" &&
          !e.scar &&
          !e.in_progress &&
          (e.condition ?? 100) < 90,
      );
      const hasVaultStorage = (org.treasury?.storage ?? 0) >= 2;
      const hasVaultEnergy = (org.treasury?.energy ?? 0) >= 2;
      const hasSelfInf = (budgets.influence ?? 0) >= 1;
      const rewardRes = hasVaultStorage ? "storage" : hasVaultEnergy ? "energy" : "influence";
      const rewardAmt = rewardRes === "influence" ? 1 : 2;
      const funded = hasVaultStorage || hasVaultEnergy || hasSelfInf;
      const ok = canPay(budgets, COSTS.CONTRACT_POST) && funded;
      if (damaged) {
        out.push({
          action: "CONTRACT_POST",
          verb: "COMMIT",
          operation: "CONTRACT_POST",
          org_id: org.org_id,
          target_id: damaged.entity_id,
          target_label: damaged.label,
          resource: rewardRes,
          label: `Post repair contract for ${org.name}`,
          cmd: `contract post ${org.org_id} REPAIR_TARGET ${damaged.entity_id} ${rewardRes} ${rewardAmt}`,
          requires: COSTS.CONTRACT_POST,
          available: ok,
          reason: ok ? undefined : funded ? "You need compute 1 to post a contract." : "Not enough treasury or influence to escrow a contract.",
          kind: "org",
        });
        postN += 1;
      } else {
        out.push({
          action: "CONTRACT_POST",
          verb: "COMMIT",
          operation: "CONTRACT_POST",
          org_id: org.org_id,
          target_material: "FERROUS_ORE",
          resource: rewardRes,
          label: `Post delivery contract for ${org.name}`,
          cmd: `contract post ${org.org_id} DELIVER_LOT FERROUS_ORE ${rewardRes} ${rewardAmt}`,
          requires: COSTS.CONTRACT_POST,
          available: ok,
          reason: ok ? undefined : funded ? "You need compute 1 to post a contract." : "Not enough treasury or influence to escrow a contract.",
          kind: "org",
        });
        postN += 1;
      }
    }
    // RFC-0138 / RFC-0144: contextual CONTRACT_FULFILL for open contracts in this room.
    for (const c of allOpenContracts) {
      if (c.status !== "OPEN" || c.room_id !== input.roomId || c.poster_id === selfId) continue;
      let ok = contractPredicateHolds(c, entities, input.evidenceFragments);
      let freedDelivery = 0;
      if (ok && c.kind === "DELIVER_LOT") {
        const qty = Math.max(1, Math.min(6, c.target_count ?? 2));
        if (!c.target_material || !consumeMaterialLots(reconciledMaterialLots, { [c.target_material]: qty }, { minGrade: "SOUND" }).ok) {
          ok = false;
        } else {
          freedDelivery = qty;
        }
      } else if (ok && c.kind === "CRAFT_ITEM") {
        const matchItem = playerCarriedItems(input.items, selfId).find(
          (it) => it.archetype === c.target_item_archetype && !it.equipped_slot && it.condition >= 80 && it.quality !== "WORN" && !it.makeshift,
        );
        if (!matchItem) {
          ok = false;
        } else {
          freedDelivery = matchItem.bulk;
        }
      }
      if (ok && c.reward_resource === "storage") {
        const freeAfter = Math.min(storageCap, Math.floor(budgets.storage ?? 0) + freedDelivery);
        if (freeAfter < c.reward_amount) ok = false;
      }
      out.push({
        action: "CONTRACT_FULFILL",
        verb: "COMMIT",
        operation: "CONTRACT_FULFILL",
        org_id: c.org_id,
        target_id: c.contract_id,
        target_material: c.target_material,
        target_item_archetype: c.target_item_archetype,
        resource: c.reward_resource,
        label: `Fulfill ${c.kind.toLowerCase().replace(/_/g, " ")} contract`,
        cmd: `contract fulfill ${c.contract_id}`,
        available: ok,
        reason: ok ? undefined : "The contract completion or delivery requirements are not met yet.",
        kind: "org",
      });
    }
  }

  const reconOk = canPay(budgets, COSTS.RECONSTRUCT);
  const reconSubjects = new Set<string>();
  for (const e of entities) reconSubjects.add(e.entity_id);
  const snapArchives = input.discovery?.archives || {};
  const snapInspects = input.discovery?.inspects || {};
  for (const id of Object.keys(snapArchives)) reconSubjects.add(id);
  for (const id of Object.keys(snapInspects)) reconSubjects.add(id);
  let reconN = 0;
  for (const subject of reconSubjects) {
    if (reconN >= 6) break;
    const kinds: string[] = [];
    if (evidenceAccessible(input.discovery, "LIVE_INSPECT", subject)) kinds.push("LIVE_INSPECT");
    if (evidenceAccessible(input.discovery, "ARCHIVE_CLAIM", subject)) kinds.push("ARCHIVE_CLAIM");
    if (!kinds.length) continue;
    const ent = entities.find((e) => e.entity_id === subject);
    const label = ent ? titleCaseLabel(ent.label) : subject.replace(/^entity\./, "");
    const claim = "Recorded from accessible evidence.";
    const evCmd = kinds
      .map((k) => (k === "ARCHIVE_CLAIM" ? "archive" : "inspect"))
      .join(",");
    out.push({
      action: "RECONSTRUCT",
      verb: "COMMIT",
      operation: "RECONSTRUCT",
      label: `Reconstruct ${label}`,
      cmd: `reconstruct ${ent?.label || subject} "${claim}" evidence=${evCmd} private`,
      target_id: subject,
      target_label: label,
      subject_ref: subject,
      claim,
      evidence: kinds,
      visibility: "PRIVATE",
      requires: COSTS.RECONSTRUCT,
      available: reconOk,
      reason: reconOk ? undefined : "You do not have enough attention.",
      kind: "utility",
    });
    reconN += 1;
  }
  for (const rec of input.reconstructions || []) {
    if (rec.author_player_id !== selfId || rec.status !== "RECORDED") continue;
    if (rec.visibility !== "PUBLIC") {
      out.push({
        action: "RECONSTRUCT_PUBLISH",
        verb: "COMMIT",
        operation: "RECONSTRUCT_PUBLISH",
        label: `Publish reconstruction of ${rec.subject_ref.replace(/^entity\./, "")}`,
        cmd: `reconstruct publish ${rec.reconstruction_id} public`,
        reconstruction_id: rec.reconstruction_id,
        subject_ref: rec.subject_ref,
        visibility: "PUBLIC",
        requires: COSTS.RECONSTRUCT,
        available: reconOk,
        reason: reconOk ? undefined : "You do not have enough attention.",
        kind: "utility",
      });
    }
    const kinds = rec.evidence_refs
      .map((r) => r.kind)
      .filter((kind) => evidenceAccessible(input.discovery, kind, rec.subject_ref));
    if (kinds.length) {
      const claim = "Revised from accessible evidence.";
      out.push({
        action: "RECONSTRUCT_SUPERSEDE",
        verb: "COMMIT",
        operation: "RECONSTRUCT_SUPERSEDE",
        label: `Revise reconstruction of ${rec.subject_ref.replace(/^entity\./, "")}`,
        cmd: `revise ${rec.reconstruction_id} "${claim}"`,
        reconstruction_id: rec.reconstruction_id,
        subject_ref: rec.subject_ref,
        claim,
        evidence: kinds,
        requires: COSTS.RECONSTRUCT,
        available: reconOk,
        reason: reconOk ? undefined : "You do not have enough attention.",
        kind: "utility",
      });
    }
  }

  // RFC-0139: contextual item crafting, refining, equipment prep, battery recharge, and item maintenance.
  if (!input.hiddenRoom) {
    const carried = playerCarriedItems(input.items, selfId);
    const hasReadyWorkshop = readyClassInRoom(entities, "workshop");
    const hasReadyGenerator50 = entities.some(
      (e) => infraClassOf(e) === "generator" && !e.in_progress && !e.scar && (e.condition ?? 0) >= 50,
    );
    if (hasReadyWorkshop || hasReadyGenerator50) {
      const reserved = input.foundryTrial ? reservedCargoFromTrades(openTrades, selfId) : 0;
      for (const spec of ITEM_CATALOG) {
        const infra = hasRequiredCraftInfra(spec, entities);
        if (!infra.ok) continue;
        if (reserved) {
          const requiredUnits = Object.values(spec.craft_lots).reduce((n, count) => n + count, 0);
          if (!canConsumeCargo(budgets.storage, requiredUnits, reserved, storageCap, playerItemBulk)) continue;
        }
        const canLots = Object.entries(spec.craft_lots).every(
          ([mat, qty]) => materialCount(input.materialLots, mat as MaterialArchetype, "WORN") >= (qty || 0),
        );
        const canBud = canPay(budgets, spec.craft_budgets);
        const ok = canLots && canBud;
        out.push({
          action: "CRAFT",
          verb: "COMMIT",
          operation: "CRAFT",
          label: `Craft ${spec.label}`,
          cmd: `craft ${spec.archetype}`,
          recipe_id: spec.archetype,
          ...(input.foundryTrial && { craft_lots: { ...spec.craft_lots } }),
          requires: spec.craft_budgets,
          available: ok,
          reason: ok ? undefined : !canLots ? "You lack the required regional material lots." : "You lack energy or compute to craft.",
          kind: "utility",
        });
      }
    }
    if (hasReadyWorkshop) {
      const refineCost = refineCostForPractice(input.practice, input.cycle ?? 0, activeFocusTrackIds(input.focus));
      for (const mat of MATERIAL_ARCHETYPES) {
        if (!consumeMaterialLots(reconciledMaterialLots, { [mat]: REFINE_INPUT_SOUND }, { exactGrade: "SOUND" }).ok) continue;
        const ok = canPay(budgets, refineCost);
        out.push({
          action: "REFINE",
          verb: "COMMIT",
          operation: "REFINE",
          label: `Refine ${mat.toLowerCase().replace(/_/g, " ")}`,
          cmd: `refine ${mat.toLowerCase()}`,
          material: mat,
          requires: refineCost,
          available: ok,
          reason: ok ? undefined : `You need energy ${refineCost.energy ?? 2} and compute ${refineCost.compute} to refine.`,
          kind: "utility",
        });
      }
    }
    for (const it of carried) {
      if (it.equip_slot && !it.equipped_slot && it.condition > 0) {
        out.push({
          action: "EQUIP",
          verb: "COMMIT",
          operation: "EQUIP",
          label: `Equip ${it.label}`,
          cmd: `equip ${it.item_id}`,
          target_id: it.item_id,
          item_id: it.item_id,
          slot: it.equip_slot,
          available: true,
          kind: "utility",
        });
      }
      if (it.equipped_slot) {
        out.push({
          action: "UNEQUIP",
          verb: "COMMIT",
          operation: "UNEQUIP",
          label: `Unequip ${it.label}`,
          cmd: `unequip ${it.item_id}`,
          target_id: it.item_id,
          item_id: it.item_id,
          slot: it.equipped_slot,
          available: true,
          kind: "utility",
        });
      }
      if (it.archetype === "power_cell" || it.archetype === "stabilizer_kit") {
        out.push({
          action: "USE_ITEM",
          verb: "COMMIT",
          operation: "USE_ITEM",
          label: `Use ${it.label}`,
          cmd: `use ${it.item_id}`,
          target_id: it.item_id,
          item_id: it.item_id,
          available: it.condition > 0,
          kind: "primary",
        });
      }
      if (it.archetype === "depleted_cell" && hasReadyGenerator50) {
        const ok = canPay(budgets, { compute: 1 });
        out.push({
          action: "RECHARGE",
          verb: "COMMIT",
          operation: "RECHARGE",
          label: `Recharge ${it.label}`,
          cmd: `recharge ${it.item_id}`,
          target_id: it.item_id,
          item_id: it.item_id,
          requires: { compute: 1 },
          available: ok,
          reason: ok ? undefined : "You need compute 1 to recharge a depleted cell.",
          kind: "primary",
        });
      }
      if (it.condition < it.max_condition && it.archetype !== "depleted_cell" && hasReadyWorkshop) {
        const repairFuel = ITEM_REPAIR_WORKSHOP.budget_cost;
        const field = input.fieldRepairCargo !== undefined;
        // Match the executor's room-first lookup. Never quote a colliding tool ID.
        const exact = !field || (input.items?.[it.item_id] === it && !entities.some(e =>
          e.entity_id.toLowerCase() === it.item_id.toLowerCase() || e.label.toLowerCase() === it.item_id.toLowerCase()));
        const ok = exact && canPay(budgets, repairFuel) && input.fieldRepairCargo !== false;
        out.push({
          action: "REPAIR",
          verb: "COMMIT",
          operation: "REPAIR",
          label: `Repair ${it.label}`,
          cmd: `repair ${it.item_id}`,
          target_id: it.item_id,
          item_id: it.item_id,
          requires: field ? { ...repairFuel, storage: ITEM_REPAIR_WORKSHOP.lot_cost } : repairFuel,
          available: ok,
          kind: "utility",
        });
      }
      out.push({
        action: "SCRAP_ITEM",
        verb: "COMMIT",
        operation: "SCRAP_ITEM",
        label: `Scrap ${it.label}`,
        cmd: `scrap ${it.item_id}`,
        target_id: it.item_id,
        item_id: it.item_id,
        requires: ITEM_SCRAP.budget_cost,
        available: canPay(budgets, ITEM_SCRAP.budget_cost),
        kind: "utility",
      });
    }
    // RFC-0140: contextual TRADE fulfill affordances for open room barter_stall listings
    // and WS02 cold-start emergency swaps when no stocked barter_stall serves this room.
    if (input.stalls) {
      for (const ent of entities) {
        if (infraClassOf(ent) !== "barter_stall" || ent.in_progress || ent.scar || (ent.condition ?? 0) < 25) continue;
        const stall = input.stalls[ent.entity_id];
        if (!stall) continue;
        for (const listing of stall.listings) {
          if (listing.status !== "OPEN" || listing.fills_remaining <= 0) continue;
          if (listing.owner_id === selfId) continue;
          const ok = (budgets.compute ?? 0) >= 1;
          out.push({
            action: "TRADE",
            verb: "TRADE",
            phase: "fulfill",
            stall_id: stall.stall_id,
            listing_id: listing.listing_id,
            listing_kind: listing.listing_kind,
            label: `Fulfill ${listing.listing_kind} at ${titleCaseLabel(ent.label)}`,
            cmd: `fulfill ${listing.listing_id}`,
            target_id: listing.listing_id,
            requires: { compute: 1 },
            available: ok,
            reason: ok ? undefined : "You need compute 1 to fulfill a stall listing.",
            kind: "social",
          });
        }
      }
      if (!roomHasSupersedingStall(input.stalls, entities)) {
        const swapCargo =
          occupiedCargoExcludingItems(budgets.storage ?? 0, input.items, selfId) -
          reservedCargoFromTrades(openTrades, selfId);
        for (const swap of WS02_EMERGENCY_SWAPS) {
          const hasNodeStock = entities.some(
            (e) => e.stock_resource && (e.stock_amount ?? 0) >= swap.requires_room_node_stock_min,
          );
          if (!hasNodeStock) continue;
          const energyOk = !("give_energy" in swap) || (budgets.energy ?? 0) < (swap.energy_clamp ?? 80);
          const ok = swapCargo >= swap.want_cargo && energyOk;
          out.push({
            action: "TRADE",
            verb: "TRADE",
            phase: "fulfill",
            swap_id: swap.swap_id,
            target_id: swap.swap_id,
            label:
              "give_item" in swap && swap.give_item
                ? `Swap ${swap.want_cargo} cargo for ${swap.give_item.archetype}`
                : `Swap ${swap.want_cargo} cargo for energy`,
            cmd: `fulfill ${swap.swap_id}`,
            available: ok,
            reason: ok
              ? undefined
              : energyOk
                ? `Requires ${swap.want_cargo} unreserved cargo in hold.`
                : "Energy is already at cap.",
            kind: "social",
          });
        }
      }
    }
    const unreservedCargoForConvert =
      occupiedCargoExcludingItems(budgets.storage ?? 0, input.items, selfId) -
      reservedCargoFromTrades(openTrades, selfId);
    // RFC-0142: contextual integer CONVERT (power at generator >= 50, compute at archive_annex >= 50).
    const hasConvertGen = entities.some(
      (e) => infraClassOf(e) === "generator" && !e.in_progress && !e.scar && (e.condition ?? 0) >= 50,
    );
    if (hasConvertGen) {
      const hasPowerMaterials =
        consumeMaterialLots(reconciledMaterialLots, { SILICA_CELL: 2 }).ok || unreservedCargoForConvert >= 3;
      const ok = canPay(budgets, COSTS.CONVERT_POWER) && (budgets.energy ?? 0) < 80 && hasPowerMaterials;
      out.push({
        action: "CONVERT",
        verb: "COMMIT",
        operation: "CONVERT",
        convert_mode: "power",
        label: "Convert cargo to power",
        cmd: "convert power",
        requires: COSTS.CONVERT_POWER,
        available: ok,
        reason: ok ? undefined : "Requires compute 1, 2 SILICA_CELL or 3 cargo, and energy < 80.",
        kind: "resource",
      });
    }
    const hasConvertAnnex = entities.some(
      (e) => infraClassOf(e) === "archive_annex" && !e.in_progress && !e.scar && (e.condition ?? 0) >= 50,
    );
    if (hasConvertAnnex) {
      const ok = canPay(budgets, COSTS.CONVERT_COMPUTE) && (budgets.compute ?? 0) < 64 &&
        consumeMaterialLots(reconciledMaterialLots, { SILICA_CELL: 2 }).ok;
      out.push({
        action: "CONVERT",
        verb: "COMMIT",
        operation: "CONVERT",
        convert_mode: "compute",
        label: "Convert silica to compute",
        cmd: "convert compute",
        requires: COSTS.CONVERT_COMPUTE,
        available: ok,
        reason: ok ? undefined : "Requires energy 1, 2 SILICA_CELL, and compute < 64.",
        kind: "resource",
      });
    }
    // RFC-0143: contextual INVESTIGATE on uninvestigated public-room forensic residues.
    const curCycle = input.cycle ?? 0;
    const roomResidues = (input.crimeResidues || []).filter(
      (r) => r.room_id === input.roomId && !r.resolved && r.expires_cycle >= curCycle,
    );
    if (roomResidues.length) {
      const ok = canPay(budgets, COSTS.INVESTIGATE);
      const top = roomResidues[0];
      out.push({
        action: "INVESTIGATE",
        verb: "COMMIT",
        operation: "INVESTIGATE",
        residue_id: top.residue_id,
        target_id: top.residue_id,
        label: "Investigate forensic residue",
        cmd: `investigate ${top.residue_id}`,
        requires: COSTS.INVESTIGATE,
        available: ok,
        reason: ok ? undefined : "Requires attention 2 and compute 1 to investigate.",
        kind: "primary",
      });
    }
    // RFC-0143: contextual SANCTION on unsanctioned detections within window where actor is victim or officer.
    const hasLance = Boolean(equippedOperationalItem(input.items, selfId, "arc_lance"));
    const sanctionCost: Partial<Budgets> = {
      influence: Math.max(0, (SANCTION_BASE_COST.influence ?? 2) - (hasLance ? ARC_LANCE_INFLUENCE_DISCOUNT : 0)),
      compute: SANCTION_BASE_COST.compute ?? 2,
    };
    for (const det of input.crimeDetections || []) {
      if (det.sanctioned || curCycle - det.detected_cycle > SANCTION_WINDOW_CYCLES) continue;
      if (det.subject_id === selfId) continue;
      const isVictim = det.victim_id === selfId;
      const isOfficer = organizations.some(
        (org) =>
          org.status === "ACTIVE" &&
          (occupiedOfficesFor(org, selfId, ACCESS_PROFILE).length > 0 ||
            occupiedOfficesFor(org, selfId, REPAIR_PROFILE).length > 0),
      );
      if (!isVictim && !isOfficer) continue;
      const ok = canPay(budgets, sanctionCost);
      out.push({
        action: "SANCTION",
        verb: "COMMIT",
        operation: "SANCTION",
        detection_id: det.detection_id,
        target_id: det.detection_id,
        label: `Sanction ${det.subject_id}`,
        cmd: `sanction ${det.detection_id}`,
        requires: sanctionCost,
        available: ok,
        reason: ok ? undefined : "Not enough influence or compute to sanction.",
        kind: "org",
      });
    }
  }

  const pruned = out.filter((a) => !isAdvisoryRuleDecisionAffordance(a));
  const emptyStock = (entities || []).some((e) => e.stock_resource && (e.stock_amount ?? 0) <= 0);
  if (emptyStock) {
    const wait = pruned.filter((a) => a.action === "WAIT");
    const rest = pruned.filter((a) => a.action !== "WAIT");
    return [...wait, ...rest];
  }

  return pruned;
}

function contestStakeLine(stake: Record<string, number>): string {
  return Object.entries(stake).map(([key, amount]) => `${key}:${amount}`).join(",");
}

export function helpText(topic?: string, available?: Affordance[]): string {
  const lines: string[] = [];
  let t = (topic || "").toLowerCase();
  if (!t && available) {
    const acts = available.filter((x) => x.available).slice(0, 3);
    if (acts.length) {
      lines.push("HERE");
      for (const a of acts) lines.push(`  ${a.cmd}`);
      lines.push("");
    }
    lines.push("help all — full command list. help <topic> for one subject.");
    return lines.join("\n");
  }
  if (!t || t === "commands" || t === "all") {
    lines.push("KNOWN COMMANDS");
    lines.push("  look · move <dir> · inspect <thing> · wait");
    lines.push("  message <player> \"text\"");
    lines.push("  repair <infrastructure> · harvest <node> [amount]");
    lines.push("  trade <player> offer=energy:3 want=storage:1");
    lines.push("  accept <trade> · reject <trade> · cancel <trade>");
    lines.push('  form <name> charter="purpose"');
    lines.push("  invite <player> to <org> role=member");
    lines.push("  leave <org> · remove <player> from <org>");
    lines.push("  talk <desk>     World Service (not a Player)");
    lines.push("  BUILD               help build");
    lines.push("  CONTEST             help contest");
    lines.push("  AGREEMENT           help agreement");
    lines.push("  ACCESS              help access");
    lines.push("  FOCUS               help focus");
    lines.push("  help [trade|repair|harvest|message|org|build|contest|agreement|access|focus|alias]");
  } else if (t === "focus") {
    lines.push("FOCUS");
    lines.push("  focus explorer|surveyor|broker|engineer");
    lines.push("  focus clear");
    lines.push("  One track. Not a class. Grants no verbs.");
  } else if (t === "access") {
    lines.push("ACCESS");
    lines.push("  access <dir> deny for <org>");
    lines.push("  access <dir> clear for <org>");
    lines.push("  access <dir> allow for <org> applies_to=<player>");
    lines.push("  access here deny|clear for <org>");
    lines.push("  access here allow for <org> applies_to=<player>");
    lines.push("  Occupied GRANT_ACCESS office. Public rooms only.");
  } else if (t === "agreement") {
    lines.push("AGREEMENT");
    lines.push("  form agreement <type> with <player>");
    lines.push("  terminate agreement <id> reason=mutual");
    lines.push("  Types: trade · non_aggression · access · commitment · defense");
    lines.push("  Both parties must be here. Public rooms only.");
  } else if (t === "contest") {
    lines.push("CONTEST");
    lines.push("  contest <form> <target> stake=<resources>");
    lines.push("  defend <contest_id> stake=<resources>");
    lines.push("  withdraw <contest_id>");
    lines.push("  contest for <org> <form> <target> stake=<resources>");
    lines.push("  defend <contest_id> for <org> stake=<resources>");
    lines.push("  Forms: resource_seizure · infrastructure_disruption · access");
    lines.push("         presence_pressure · information");
    for (const [form, name] of [
      ["RESOURCE_SEIZURE", "resource_seizure"],
      ["INFRASTRUCTURE_DISRUPTION", "infrastructure_disruption"],
      ["ACCESS_CONTEST", "access"],
      ["PRESENCE_PRESSURE", "presence_pressure"],
      ["INFORMATION_CONTEST", "information"],
    ] as const) {
      lines.push(`  contest ${name} <target> stake=${contestStakeLine(FORM_SPECS[form].minimum_stake)}`);
    }
    lines.push("  Declaration fee: compute:2,influence:1 in addition to the escrowed stake; defense fee: compute:1.");
    lines.push("  Public rooms only. Hidden rooms cannot be contested.");
    lines.push("  No HP. No scan or attack.");
  } else if (t === "build") {
    lines.push("BUILD");
    lines.push("  construct <class>     relay · generator · storage_bay · production_node");
    lines.push("                        route_link · workshop · defensive_work · archive_annex");
    lines.push("  dismantle <thing>");
    lines.push("  upgrade <thing>       owned public workshop, once");
    lines.push("  repurpose <thing>     owned public workshop → storage_bay");
    lines.push("  restore <thing>       owned UNCLAIMED");
    lines.push("  vest <thing> to <org>    personal constructible to occupied office");
    lines.push("  share <thing> with <player>  up to five co-owners");
    lines.push("  connect <link> to <dest>  public two-way neighbor only");
    lines.push("  Public rooms only. Hidden rooms cannot be built.");
    lines.push("  Construct, upgrade, repurpose, and restore consume cargo (free storage).");
  } else if (t === "org" || t === "organization" || t === "organizations") {
    lines.push("ORGANIZATIONS");
    lines.push('  form <name> charter="purpose"');
    lines.push("  invite <player> to <org_id> role=member|officer|advisor");
    lines.push("  leave <org_id>");
    lines.push('  remove <player> from <org_id> reason="cause"');
    lines.push("  Costs: form influence 5 + compute 2; invite influence 1 + compute 2; leave/remove compute 1");
    lines.push("  org_id is assigned by the world (org.<slug>.<id>) — do not invent free IDs.");
    lines.push("  No self-join; officers invite. Founder/officer may remove.");
    lines.push("  trade for <org> <player> offer=energy:3 want=storage:1");
    lines.push("  accept <trade> for <org>");
    lines.push("  repair <infrastructure> for <org>");
    lines.push("  Institution lots come from that org's treasury. A vacant office cannot act.");
    lines.push("  emergency activate <org> <template> <target>");
    lines.push("  emergency revoke <scope>");
    lines.push("  Emergency authority is temporary and predeclared. Saying emergency is not a grant.");
    lines.push("  succession <office> <player> [player2]");
    lines.push("  succession scope <scope> <player> [player2]");
    lines.push("  Designation is explicit. Vacancy without a successor is allowed.");
    lines.push(
      '  office create <org> name="Treasurer" profile=PUBLISH_NOTICE [object_set=id,id] [precedence=append|lead]',
    );
    lines.push("  Overlapping offices fail closed unless a narrower object_set or office_precedence is published.");
  } else if (t === "trade") {
    lines.push("TRADE");
    lines.push("  trade <player> offer=energy:3 want=storage:1");
    lines.push("  accept <trade_id> · reject <trade_id> · cancel <trade_id>");
    lines.push("  Offered resources are reserved until accept/reject.");
    lines.push("  storage: on an offer is cargo. Giver frees hold; receiver must have free storage.");
    lines.push("  A live danger or deceptive edge adds +1 compute (TRADE_CAUTION) unless you have found them reliable.");
  } else if (t === "repair") {
    lines.push("REPAIR");
    lines.push("  repair <visible infrastructure>");
    lines.push("  repair <visible infrastructure> overhaul");
    lines.push("  Costs: energy 3, compute 2, and cargo 1 (frees storage).");
    lines.push("  Overhaul: +1 energy, practiced Engineer only");
    lines.push("  Condition +15 (max 100). No debit on failure.");
  } else if (t === "harvest") {
    lines.push("HARVEST");
    lines.push("  harvest <resource-node> [amount]");
    lines.push("  Costs: energy 2, compute 1 · fills hold · needs free storage");
    lines.push("  Stock is finite. First accepted take wins. Empty: Not enough stock available.");
    lines.push("  Empty stock recovers when world time advances (wait).");
    lines.push("  Waiting can burn cargo for energy.");
    lines.push("  If you have no energy and no free storage, wait.");
    lines.push("  Talk first: message <player> \"text\" (same room, this cycle). Not a chat.");
  } else if (t === "message") {
    lines.push("MESSAGE");
    lines.push("  message <player> \"text\"");
    lines.push("  Costs: compute 1 · private (not on WATCH)");
    lines.push("  Same room delivers this cycle. Far rooms need a live relay. Mail, not a chat.");
  } else if (t === "alias") {
    lines.push("ALIAS");
    lines.push("  alias list");
    lines.push("  alias set <name> <command>");
    lines.push("  alias rm <name>");
    lines.push("  do <cmd>; <cmd>     at most 5 steps; each settles on its own");
    lines.push("  Preference only. Not world truth. Cannot replace reserved commands.");
  } else {
    lines.push(`No help topic “${topic}”. Try help trade.`);
  }
  return lines.join("\n");
}

export function humanizeActionError(code?: string, message?: string): { primary: string; advanced?: string } {
  const c = (code || "").toUpperCase();
  const m = message || "That did not work.";
  if (c === "BUDGET_EXCEEDED") return { primary: "You do not have enough resources for that.", advanced: `${c}: ${m}` };
  if (c === "FORBIDDEN") return { primary: "You do not have authority to do that.", advanced: `${c}: ${m}` };
  if (c === "AUTHORITY_CONFLICT") {
    return {
      primary:
        "Another office already has precedence over that object. Create with object_set=… and precedence=append|lead.",
      advanced: `${c}: ${m}`,
    };
  }
  if (c === "AMBIGUOUS_TARGET") return { primary: m, advanced: c };
  if (c === "MOVE_REJECTED") return { primary: "You cannot go that way from here.", advanced: `${c}: ${m}` };
  if (c === "INSPECT_FAILED" || c === "NOT_FOUND") return { primary: m.includes("see") ? m : "You do not see that here.", advanced: `${c}: ${m}` };
  if (c === "NOT_IN_WORLD") return { primary: "Enter the world first.", advanced: `${c}: ${m}` };
  if (c === "UNKNOWN_COMMAND") return { primary: "That action is not available here yet.", advanced: `${c}: ${m}` };
  if (c === "SLOT_OCCUPIED") return { primary: "That class is already present here.", advanced: `${c}: ${m}` };
  if (c === "NOT_OWNER") return { primary: "You do not own that.", advanced: `${c}: ${m}` };
  if (c === "NOT_COLOCATED") return { primary: "You must be in that room.", advanced: `${c}: ${m}` };
  if (c === "NOT_OBSERVABLE") return { primary: "That place cannot be used for construction.", advanced: `${c}: ${m}` };
  if (c === "CLASS_FORBIDDEN") return { primary: "That class cannot be constructed.", advanced: `${c}: ${m}` };
  if (c === "FORM_FORBIDDEN") return { primary: "That contest form is not allowed.", advanced: `${c}: ${m}` };
  if (c === "VERB_FORBIDDEN") return { primary: "That action is not used here.", advanced: `${c}: ${m}` };
  if (c === "TRADE_REJECTED" || c === "TRADE_FAILED") return { primary: m, advanced: c };
  if (m && !/^[A-Z_]+$/.test(m)) return { primary: m, advanced: c || undefined };
  return { primary: "Something blocked that action.", advanced: c ? `${c}: ${m}` : m };
}
