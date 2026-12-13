/**
 * Hosted Player Action Map — Specs-aligned costs, normalization, affordances.
 * Authority: Noema-Specs PLAYER-ACTION-MAP + action-contracts.v01
 * COMMIT is wire/internal; humans use intent language.
 * GC2 PLAY thaw (RFC-0090): Chamber help names BUILD.
 * GC7 PLAY thaw (RFC-0095): Chamber help names CONTEST.
 * Diplomacy S2 (RFC-0100): Chamber help names AGREEMENT. WED / ATTEST stay omitted.
 * ACCESS_POLICY S3 (RFC-0104): Chamber help names ACCESS. WED / ATTEST stay omitted.
 */

import {
  ACCESS_POLICY_COST,
  ACCESS_PROFILE,
  parseAccessMode,
  parseAccessPolicyLine,
  parseAccessScope,
} from "./access-policy";
import { FOCUS_TRACKS, activeFocusTrackIds, parseFocusTrack, type FocusId, type FocusState } from "./focus";
import { signalFromArgs, type ActionSignal } from "./signal";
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
  parseConstructibleClass,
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
  isForbiddenContestVerb,
  parseContestForm,
  type ContestForm,
  type ContestTarget,
  type OpenContest,
} from "./contest";
import {
  AGREEMENT_FORM_COST,
  AGREEMENT_TERMINATE_COST,
  AGREEMENT_TYPES,
  parseAgreementReason,
  parseAgreementType,
  samePair,
  type AgreementTerms,
  type FormalAgreement,
} from "./diplomacy";
import {
  assetInInstitutionScope,
  occupiedOfficesFor,
  parseOfficeProfile,
  parseRequiresTrack,
  REPAIR_PROFILE,
  TRADE_PROFILE,
  sanitizeIdList,
  sanitizePrecedence,
  type OfficeProfile,
  type OfficeRecord,
} from "./offices";
import { MAX_EMERGENCY_TEMPLATES_PER_ORG, canActivate, conditionHolds, defaultEmergencyTemplates } from "./emergency";
import { MAX_OPEN_CONTRACTS_PER_ORG, contractPredicateHolds, openContractsForOrg, type CivicContract } from "./contracts";
import type { EvidenceFragment, LoreAttractor, ScarRecord } from "./deep-time";
import type { InheritedHistory } from "./deep-time";
import { RULE_MEMBER_ORDER } from "./succession";
import {
  evidenceAccessible,
  parseVisibility,
  type ReconstructionRecord,
} from "./reconstruction";
import type { DiscoveryState } from "./discovery";
import { moveEnergyCost } from "./transport";
import { canConsumeCargo, ENERGY_GRANT, reservedCargoFromTrades } from "./cargo";
import { roomHasSupersedingStall, WS02_EMERGENCY_SWAPS, type BarterStallState } from "./shops";
import {
  ITEM_CATALOG,
  ITEM_REPAIR_WORKSHOP,
  ITEM_SCRAP,
  REFINE_COST,
  REFINE_INPUT_SOUND,
  carriedItemBulk,
  effectiveStorageCapacity,
  equippedOperationalItem,
  hasRequiredCraftInfra,
  itemSpec,
  occupiedCargoExcludingItems,
  parseItemArchetype,
  playerCarriedItems,
  type EquipSlot,
  type PortableItem,
} from "./items";
import {
  MATERIAL_ARCHETYPES,
  constructStorageCost,
  consumeMaterialLots,
  materialCount,
  reconcileMaterialLots,
  parseLotGrade,
  parseMaterialArchetype,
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
import { deterministicSuffix } from "./ids";
import {
  ARC_LANCE_INFLUENCE_DISCOUNT,
  INVESTIGATE_COST,
  SANCTION_BASE_COST,
  SANCTION_WINDOW_CYCLES,
  type CrimeDetectionRecord,
  type CrimeResidue,
} from "./crime";


/** Split "<left> <keyword> <rightToken>" without ReDoS-prone .+? regexes. */
function splitKeywordTail(rest: string, keywords: string[]): { left: string; right: string } | null {
  const tokens = rest.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 3) return null;
  const right = tokens[tokens.length - 1];
  const kw = tokens[tokens.length - 2]?.toLowerCase();
  if (!keywords.includes(kw)) return null;
  const left = tokens.slice(0, -2).join(" ").trim();
  if (!left || !right) return null;
  return { left, right };
}

/** Parse `name charter="..."` without reluctant-quantifier ReDoS. */
function parseCharterAssignment(rest: string): { name: string; charter: string } | null {
  const lower = rest.toLowerCase();
  const marker = " charter=";
  const idx = lower.lastIndexOf(marker);
  if (idx <= 0) return null;
  const name = rest.slice(0, idx).trim();
  let raw = rest.slice(idx + marker.length).trim();
  if (!name || raw.length < 2) return null;
  const q = raw[0];
  if (q !== '"' && q !== "'") return null;
  if (!raw.endsWith(q)) return null;
  const charter = raw.slice(1, -1).trim();
  if (!charter) return null;
  return { name, charter };
}


export type Budgets = {
  attention: number;
  compute: number;
  energy: number;
  influence: number;
  storage: number;
};

export type EntityRuntime = {
  entity_id: string;
  label: string;
  entity_type: string;
  /** Infrastructure condition 0–100 when known/observable */
  condition?: number;
  /** Harvest node stock */
  stock_resource?: string;
  stock_amount?: number;
  max_stock?: number;
  regen_rate?: number;
  /** Unmodified baseline regen rate preserved across scar/co-evolution recomputation. */
  base_regen_rate?: number;
  last_evo_cycle?: number;
  /** RFC-0015 explicit archive claim. Never inferred. */
  archive_subject_entity_id?: string;
  archive_claim?: "DESTROYED" | "OPERATING";
  /** GC2-S0 constructing Player. Genesis assets have none. */
  owner_id?: string;
  /** RFC-0144: immutable creator attribution & mutable active steward/office split. */
  creator_id?: string;
  steward_id?: string;
  steward_office_id?: string;
  /** GC2-S11. First additional Player steward. Absent = sole owner. */
  co_owner_id?: string;
  /** GC2-S20. Second additional Player steward. */
  co_owner_2_id?: string;
  /** GC2-S21. Third additional Player steward. */
  co_owner_3_id?: string;
  /** GC2-S22. Fourth additional Player steward. */
  co_owner_4_id?: string;
  /** GC2-S23. Fifth additional Player steward. */
  co_owner_5_id?: string;
  /** GC2-S12. Public dest room a route_link faces. Never a new exit. */
  dest_room_id?: string;
  /** GC2-S0 class. Explicit wins over id/label matching. */
  infra_type?: ConstructibleClass;
  /** Spectator / LOOK-hidden. Never inferred. */
  hidden?: boolean;
  /** GC7-S3: further INSPECT sealed until this cycle. */
  inspect_restricted_until?: number;
  /** GC10-S2 irreversible leftover. Not live infrastructure. */
  scar?: boolean;
  /** GC2-S5 workshop UPGRADE. 1 = storage save 2. */
  upgrade_tier?: number;
  /** GC2-S7. Public constructible with no steward work for 12 cycles. */
  unclaimed?: boolean;
  last_steward_cycle?: number;
  /** Feature D. Cycle of last successful REPAIR. Plate residue; not a new event type. */
  last_repair_cycle?: number;
  /** Feature D. Public handle of last successful REPAIR. Never an id. */
  last_repair_handle?: string;
  /** GC2-S9 multi-cycle. Relay CONSTRUCT starts true; live after 1 committed cycle. */
  in_progress?: boolean;
  /** RFC-0137: cycle target for multi-agent BUILD_CONTRIBUTE + contributor list. */
  ready_cycle?: number;
  contributors?: string[];
  /** RFC-0137: commemorated scar_id or attractor_id for permanent MONUMENT entities. */
  commemorated_ref?: string;
};

export type PlayerRuntime = {
  room_id: string;
  entered: boolean;
  budgets: Budgets;
  /** Runtime lifecycle admission state. Missing on legacy records means ACTIVE. */
  lifecycle_status?: "ACTIVE" | "SUSPENDED" | "RETIRED" | "DEAD";
  handle?: string;
  controlling_session_id?: string;
  last_seen_ms?: number;
  actor_kind?: "live" | "system";
  controller_type?: "human" | "agent" | "hybrid";
  operator_id?: string;
  /** RFC-0134: explicit resident/house-agent public visibility flag for WATCH Room View. */
  public_activity?: boolean;
  /** RFC WAIT: actor wait-until. Does not advance World.cycle. */
  wait_until_cycle?: number;
  /** T0.6 session-local text clarification. Not world truth. */
  pending_clarify?: ClarifyPending;
  /** S4 player-preference aliases. Not world truth. Not settled. */
  command_aliases?: Record<string, string>;
  /** GC7-S0 PRESENCE_PRESSURE disable. Never permanent. */
  disabled_until_cycle?: number;
  /** GC1 derived cache. Not WorldState. Rebuildable. */
  practice?: {
    catalog_id: "mastery-catalog/gc1-s0" | "mastery-catalog/gc1-s1";
    tracks: Partial<Record<string, string[]>>;
    recognition?: Partial<Record<string, string[]>>;
  };
  /** GC1-S7 declared focus. Player snapshot, not an event. */
  focus?: { track: FocusId; declared_cycle: number };
  /** GC3-S0 derived dyadic trade memory. Not WorldState. */
  trade_memory?: {
    catalog_id: "social-memory-catalog/gc3-s0";
    edges: Record<string, string[]>;
    at?: Record<string, Record<string, number>>;
  };
  /** GC3-S1 derived danger edges. Not WorldState. Separate from trade reliability. */
  danger_memory?: {
    catalog_id: "social-memory-catalog/gc3-s1";
    edges: Record<string, string[]>;
    at?: Record<string, Record<string, number>>;
  };
  /** GC3-S6 derived deceptive edges. Not WorldState. */
  deceptive_memory?: {
    catalog_id: "social-memory-catalog/gc3-s6";
    edges: Record<string, string[]>;
    at?: Record<string, Record<string, number>>;
  };
  /** GC8-S1 SOUND/WORN/REFINED grades on current holdings. Not a parallel inventory. */
  lot_grades?: Partial<Record<keyof Budgets, "SOUND" | "WORN" | "REFINED">>;
  /** GC8-S2 public origin of current holdings. Hidden rooms never stored. */
  lot_origins?: Partial<Record<keyof Budgets, { room_id: string; room_name: string; producer_id: string }>>;
  /** RFC-0139: regional material sub-lots partitioning occupied cargo. */
  material_lots?: MaterialLot[];
  /** RFC-0139: non-slot EQUIP/UNEQUIP swap counter (max 2 per cycle). */
  equip_ops_cycle?: number;
  equip_ops_count?: number;
  /** Privileged image score. Not WATCH-public. */
  image_score?: number;
  /** How this agent treated others. Privileged. */
  conduct_toward?: Record<string, number>;
  /** Privileged second-order: conduct toward counterparties with positive image. */
  second_order?: number;
  /** Genesis-seeded signaling preference. Privileged. */
  signaling_style?: "grounded-first" | "compact" | "verbose";
  /** Deep Time succession inheritance. Privileged. */
  inherited?: InheritedHistory;
  /** GC8-S3 last cycle's WORN spoil lines. PLAY only. */
  spoil_lines?: string[];
  /** RFC-0136: last world cycle when this player used RECHARGE at a generator. */
  last_recharge_cycle?: number;
  /** GC6-S0 derived archive/inspect members. Not WorldState. */
  discovery?: {
    catalog_id: "discovery-catalog/gc6-s0";
    archives: Record<string, "DESTROYED" | "OPERATING">;
    inspects: Record<string, "DESTROYED" | "OPERATING">;
  };
};

export type OpenTrade = {
  trade_id: string;
  proposer_id: string;
  counterparty_id: string;
  offered: Record<string, number>;
  requested: Record<string, number>;
  status: "OPEN" | "SETTLED" | "REJECTED" | "CANCELLED";
  reserved: Record<string, number>;
  offered_grades?: Partial<Record<keyof Budgets, LotGrade>>;
  offered_origins?: Partial<Record<keyof Budgets, { room_id: string; room_name: string; producer_id: string }>>;
  expires_cycle?: number;
  acting_for?: string;
  office_id?: string;
};

export type InboxMessage = {
  message_id: string;
  sender_id: string;
  recipient_id: string;
  text: string;
  status: "DELIVERED";
  delivered_cycle: number;
  /** SEMANTIC §3.4 input for cascading risk. Internal: never projected to a Player. */
  grounding?: string;
};

/** Specs seed defaults (RESOURCE-ECONOMY / ENVIRONMENT). */
export const DEFAULT_BUDGETS: Budgets = {
  attention: 8,
  compute: 64,
  energy: 80,
  influence: 40,
  storage: 16,
};

const TRADE_RESOURCE_KEYS = new Set(Object.keys(DEFAULT_BUDGETS));

/** Structured TRADE maps must use known budget keys and safe positive integers. */
export function sanitizeTradeAmounts(
  raw: Record<string, number> | undefined | null,
): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    const name = String(key).toLowerCase();
    if (!TRADE_RESOURCE_KEYS.has(name)) return null;
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) return null;
    out[name] = value;
  }
  return Object.keys(out).length ? out : null;
}

/** Hosted v0.1 Chamber surface (orientation + interaction + orgs). */
export const HOSTED_TIER1 = [
  "LOOK",
  "MOVE",
  "INSPECT",
  "WAIT",
  "MESSAGE",
  "TRADE",
  "HARVEST",
  "REPAIR",
  "ORG_CREATE",
  "ORG_MEMBER_ADD",
  "ORG_MEMBER_REMOVE",
] as const;

/** Remaining Specs v0.2 strategic gap. */
export const BACKEND_GAPS_TIER2 = [] as const;

export const BACKEND_GAPS_TIER3 = [] as const;

export type OrgRole = "founder" | "officer" | "member" | "advisor";

export function assignedOrgRole(raw: string | undefined | null): OrgRole {
  const role = String(raw || "member").toLowerCase();
  if (role === "officer") return "officer";
  if (role === "advisor") return "advisor";
  if (role === "founder") return "founder";
  return "member";
}

export type OrgMember = { agent_id: string; role: OrgRole };

export type Organization = {
  org_id: string;
  name: string;
  charter: string;
  status: "ACTIVE";
  creator_id: string;
  members: OrgMember[];
  created_cycle: number;
  /** GC4-S1 named seats. Not membership. Not WorldState geography. */
  offices?: Record<string, OfficeRecord>;
  public_notice?: string;
  /** GC5-S7 last member channel note. Current members only. */
  channel?: { text: string; cycle: number };
  /** GC4-S2 institution resource account. Not officer personal lots. */
  treasury?: import("./offices").Treasury;
  /** Trial-only metadata. The treasury's scalar storage remains authoritative. */
  treasury_cargo?: Pick<PlayerRuntime, "material_lots" | "lot_grades" | "lot_origins">;
  emergency_templates?: import("./emergency").EmergencyTemplate[];
  emergency_scopes?: import("./emergency").EmergencyScope[];
  /** Published office_id order. Earlier wins exclusive overlap. */
  office_precedence?: string[];
  /** GC4-S8 (RFC-0124): published configuration, not a government entity. */
  governance_rule?: import("./governance").GovernanceRule;
  governance_decisions?: import("./governance").GovernanceDecisionRecord[];
  /** Server-verified pending concurrences toward multi-office governance quorum. */
  governance_concurrences?: import("./governance").GovernanceConcurrence[];
  /** GC3-S3 institution→player memory. Not WorldState. */
  institution_memory?: import("./social-memory").InstitutionMemoryState;
  /** RFC-0144 §3: Explicit pending invitees permitted to execute ORG_JOIN. */
  invited_player_ids?: string[];
};

/** RFC-0133: per-act SUPPLY cap and treasury vault storage cap. */
export const SUPPLY_MAX = 5;
export const TREASURY_STORAGE_CAP = 64;
/** RFC-0133 amendment 1 + RFC-0140: classes the resource office may build with treasury cargo. */
export const TREASURY_CONSTRUCT_CLASSES: ReadonlySet<string> = new Set([
  "generator",
  "storage_bay",
  "barter_stall",
]);

/** RFC-0136: generator-powered RECHARGE constants. */
export const RECHARGE_ENERGY_GRANT = 4;
export const RECHARGE_ENERGY_CAP = 10;
export const RECHARGE_COOLDOWN_CYCLES = 3;
export const RECHARGE_GENERATOR_WEAR = 2;
export const RECHARGE_MIN_GENERATOR_CONDITION = 25;

export function rechargeCap(grid: boolean | undefined): number {
  return grid ? ENERGY_GRANT : RECHARGE_ENERGY_CAP;
}

export function activeGenerator(e: EntityRuntime, grid: boolean | undefined): boolean {
  return infraClassOf(e) === "generator" && !e.in_progress && !e.scar &&
    (e.condition ?? 0) >= RECHARGE_MIN_GENERATOR_CONDITION &&
    (!grid || (!e.unclaimed && Number.isSafeInteger(e.condition) && (e.condition ?? 0) <= 100));
}

export const COSTS = {
  LOOK: { attention: 1 } as Partial<Budgets>,
  INSPECT: { attention: 2 } as Partial<Budgets>,
  MOVE: { energy: 1 } as Partial<Budgets>,
  MESSAGE: { compute: 1 } as Partial<Budgets>,
  TRADE: { compute: 1 } as Partial<Budgets>,
  HARVEST: { energy: 2, compute: 1 } as Partial<Budgets>,
  REPAIR: { energy: 3, compute: 2, storage: 1 } as Partial<Budgets>,
  ORG_CREATE: { influence: 5, compute: 2 } as Partial<Budgets>,
  ORG_MEMBER_ADD: { influence: 1, compute: 2 } as Partial<Budgets>,
  ORG_MEMBER_REMOVE: { compute: 1 } as Partial<Budgets>,
  ORG_OFFICE_CREATE: { influence: 1, compute: 2 } as Partial<Budgets>,
  ORG_OFFICE_ASSIGN: { compute: 1 } as Partial<Budgets>,
  ORG_OFFICE_VACATE: { compute: 1 } as Partial<Budgets>,
  ORG_OFFICE_RETIRE: { compute: 1 } as Partial<Budgets>,
  ORG_OFFICE_ACT: { compute: 1 } as Partial<Budgets>,
  RECONSTRUCT: { attention: 2, compute: 1 } as Partial<Budgets>,
  ATTEST: { attention: 2 } as Partial<Budgets>,
  AGREEMENT_FORM: { compute: 2, influence: 1 } as Partial<Budgets>,
  AGREEMENT_TERMINATE: { compute: 1 } as Partial<Budgets>,
  ACCESS_POLICY: { compute: 1, influence: 2 } as Partial<Budgets>,
  COMMEMORATE: { attention: 2, influence: 1 } as Partial<Budgets>,
  REMEDIATE: { energy: 3, compute: 1, storage: 2 } as Partial<Budgets>,
  BUILD_CONTRIBUTE: { energy: 2, compute: 1, storage: 1 } as Partial<Budgets>,
  CONTRACT_POST: { compute: 1 } as Partial<Budgets>,
  CONVERT_POWER: { compute: 1 } as Partial<Budgets>,
  CONVERT_COMPUTE: { energy: 1 } as Partial<Budgets>,
  INVESTIGATE: { ...INVESTIGATE_COST } as Partial<Budgets>,
  SANCTION: { ...SANCTION_BASE_COST } as Partial<Budgets>,
  ASSIGN_STEWARD: { compute: 1 } as Partial<Budgets>,
  ORG_JOIN: { compute: 1 } as Partial<Budgets>,
  WAIT: {} as Partial<Budgets>,
};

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

/** Apply material quality before the workshop discount, matching construction. */
export function restoreCost(classId: ConstructibleClass, grade: LotGrade | undefined, discount: number) {
  const base = CONSTRUCT_COSTS[classId];
  const storage = constructStorageCost(base.storage || 0, grade);
  return withWorkshopStorage({ ...base, storage: storage || undefined }, discount);
}

/** Shared executor/observation ORG_CREATE price; the world supplies its live ratchet premium. */
export function orgCreateCost(extraInfluence = 0): Partial<Budgets> {
  return { ...COSTS.ORG_CREATE, influence: (COSTS.ORG_CREATE.influence || 5) + extraInfluence };
}

export type CanonicalAction =
  | { verb: "LOOK"; arguments: Record<string, never> }
  | { verb: "WAIT"; arguments: Record<string, never> }
  | { verb: "OBSERVE"; arguments: Record<string, never> }
  | { verb: "ENTER_WORLD"; arguments: Record<string, never> }
  | { verb: "LEAVE_WORLD"; arguments: { reason?: string } }
  | { verb: "MOVE"; arguments: { direction: string } }
  | { verb: "INSPECT"; arguments: { entity_id: string } }
  | {
      verb: "MESSAGE";
      arguments: {
        recipient_id?: string;
        text: string;
        surface?: "BOARD" | "SHOUT" | "NOTICE" | "CHANNEL" | "TRADE_NOTICE";
        org_id?: string;
        subject_ref?: string;
        parent_claim_id?: string;
        as_claim?: boolean;
        signal?: ActionSignal;
      };
    }
  | {
      verb: "TRADE";
      arguments: {
        phase:
          | "propose"
          | "accept"
          | "reject"
          | "cancel"
          | "stock"
          | "withdraw"
          | "list"
          | "unlist"
          | "fulfill";
        counterparty_id?: string;
        offered?: Record<string, number>;
        requested?: Record<string, number>;
        trade_id?: string;
        expires_cycle?: number;
        reason?: string;
        acting_for?: string;
        office_id?: string;
        emergency_scope_id?: string;
        /** RFC-0140 storefront barter & WS02 emergency swap fields. */
        stall_id?: string;
        listing_id?: string;
        listing_kind?: "SELL_OFFER" | "BUY_ORDER" | "CORE_SWAP";
        asset?: unknown;
        offer_asset?: unknown;
        ask_asset?: unknown;
        max_fills?: number;
        swap_id?: string;
        signal?: ActionSignal;
      };
    }
  | {
      verb: "COMMIT";
      arguments: {
        operation:
          | "HARVEST"
          | "REPAIR"
          | "ORG_CREATE"
          | "ORG_MEMBER_ADD"
          | "ORG_MEMBER_REMOVE"
          | "ORG_OFFICE_CREATE"
          | "ORG_OFFICE_ASSIGN"
          | "ORG_OFFICE_VACATE"
          | "ORG_OFFICE_RETIRE"
          | "ORG_OFFICE_ACT"
          | "ORG_EMERGENCY_DEFINE"
          | "ORG_EMERGENCY_ACTIVATE"
          | "ORG_EMERGENCY_REVOKE"
          | "ORG_SUCCESSION_DESIGNATE"
          | "ORG_SUCCESSION_CONSENT"
          | "ORG_SUCCESSION_RULE"
          | "RECONSTRUCT"
          | "RECONSTRUCT_SUPERSEDE"
          | "RECONSTRUCT_PUBLISH"
          | "CONTEST_DECLARE"
          | "CONTEST_DEFEND"
          | "CONTEST_WITHDRAW"
          | "ATTEST"
          | "AGREEMENT_FORM"
          | "AGREEMENT_TERMINATE"
          | "ACCESS_POLICY"
          | "FOCUS"
          | "SUPPLY"
          | "RECHARGE"
          | "COMMEMORATE"
          | "REMEDIATE"
          | "CONTRACT_POST"
          | "CONTRACT_FULFILL"
          | "CRAFT"
          | "REFINE"
          | "EQUIP"
          | "UNEQUIP"
          | "USE_ITEM"
          | "SCRAP_ITEM"
          | "CONVERT"
          | "INVESTIGATE"
          | "SANCTION"
          | "ASSIGN_STEWARD"
          | "ORG_JOIN";
        signal?: ActionSignal;
        entity_id?: string;
        /** RFC-0139: portable item crafting, refining, equipment, use, and scrap fields. */
        recipe_id?: string;
        item_id?: string;
        slot?: EquipSlot;
        material?: MaterialArchetype;
        grade?: LotGrade;
        prefer_refined?: boolean;
        /** RFC-0142: integer infrastructure conversion mode ("power" | "compute"). */
        convert_mode?: "power" | "compute";
        /** RFC-0143: crime forensic investigation & accountable enforcement fields. */
        detection_id?: string;
        residue_id?: string;
        /** RFC-0144: creator/steward split assignment fields. */
        steward_id?: string;
        steward_office_id?: string;
        /** RFC-0137: target scar_id or attractor_id for COMMEMORATE / REMEDIATE. */
        scar_id?: string;
        attractor_id?: string;
        /** RFC-0138 / RFC-0144: WS06 civic contract fields. */
        contract_id?: string;
        contract_kind?: string;
        target_condition?: number;
        target_count?: number;
        target_material?: MaterialArchetype;
        target_item_archetype?: string;
        reward_resource?: "storage" | "influence" | "energy";
        reward_amount?: number;
        /** RFC-0133 SUPPLY recipient and resource. */
        player_id?: string;
        resource?: "energy" | "storage";
        extent?: "standard" | "overhaul";
        amount?: number;
        org_id?: string;
        name?: string;
        charter?: string;
        agent_id?: string;
        role?: OrgRole;
        reason?: string;
        initial_members?: OrgMember[];
        contest_form?: ContestForm;
        target?: ContestTarget;
        stake?: Record<string, number>;
        expires_cycle?: number;
        seed_stream_id?: string;
        defender_id?: string;
        contest_id?: string;
        expected_status?: "OPEN" | "CLOSED";
        agreement_type?: string;
        party_ids?: string[];
        agreement_id?: string;
        terms?: AgreementTerms;
        subject_entity_id?: string;
        subject_id?: string;
        archive_claim?: "DESTROYED" | "OPERATING";
        office_id?: string;
        display_name?: string;
        authority_profile?: OfficeProfile;
        replace?: boolean;
        notice?: string;
        reconstruction_id?: string;
        subject_ref?: string;
        claim?: string;
        evidence?: string[];
        visibility?: "PRIVATE" | "INSTITUTIONAL" | "PUBLIC";
        supersedes_reconstruction_id?: string;
        acting_for?: string;
        scope?: "EXIT" | "ROOM";
        track?: string;
        clear?: boolean;
        mode?: "DENY" | "CLEAR" | "ALLOW_ONLY";
        applies_to?: string;
        direction?: string;
        emergency_scope_id?: string;
        template_id?: string;
        target_ref?: string;
        capability?: "REPAIR" | "TRADE";
        threshold?: number;
        duration_cycles?: number;
        successors?: string[];
        rule_id?: string;
        object_set?: string[];
        office_precedence?: string[] | "append" | "lead";
        governance_rule?: unknown;
        rule_decision?: {
          target?: { object_id?: string; room_id?: string; member_id?: string };
          concurring?: number;
          concur?: boolean;
        };
        requires_track?: import("./offices").OfficeRequiredTrack;
      };
    }
  | {
      verb: "BUILD";
      arguments:
        | { operation: "CONSTRUCT"; class: ConstructibleClass; room_id?: string; acting_for?: string; office_id?: string }
        | { operation: "SURVEY_SITE" | "EXTEND"; entity_id: string }
        | { operation: "DISMANTLE"; entity_id: string }
        | { operation: "UPGRADE"; entity_id: string }
        | { operation: "REPURPOSE"; entity_id: string }
        | { operation: "RESTORE"; entity_id: string }
        | { operation: "VEST"; entity_id: string; org_id: string }
        | { operation: "SHARE"; entity_id: string; player_id: string }
        | { operation: "CONNECT"; entity_id: string; dest: string }
        | { operation: "BUILD_CONTRIBUTE"; entity_id: string };
    };

export type Affordance = {
  action: string;
  verb: string;
  operation?: string;
  label: string;
  cmd: string;
  target_id?: string;
  target_label?: string;
  extent?: "overhaul";
  track?: FocusId;
  clear?: boolean;
  class?: ConstructibleClass;
  subject_id?: string;
  archive_claim?: "DESTROYED" | "OPERATING";
  /** GC2-S10. Structured BUILD.VEST institution. */
  org_id?: string;
  /** GC2-S11. Structured BUILD.SHARE partner. */
  player_id?: string;
  /** GC2-S12. Structured BUILD.CONNECT dest (direction or room id). */
  dest?: string;
  /** GC7. Structured CONTEST form / target / stake. */
  contest_form?: ContestForm;
  target?: ContestTarget;
  contest_id?: string;
  stake?: Record<string, number>;
  /** RFC-0100. Structured AGREEMENT type / parties / id. */
  agreement_type?: string;
  party_ids?: string[];
  agreement_id?: string;
  /** RFC-0100. Catalog terminate reason. Not the unavailable-copy `reason`. */
  agreement_reason?: string;
  /** RFC-0104. Structured ACCESS_POLICY. */
  scope?: "EXIT" | "ROOM";
  mode?: "DENY" | "CLEAR" | "ALLOW_ONLY";
  applies_to?: string;
  direction?: string;
  acting_for?: string;
  office_id?: string;
  /** RFC-0133 SUPPLY / RFC-0138 CONTRACT affordance resource. */
  resource?: "energy" | "storage" | "influence";
  /** RFC-0024. Structured RECONSTRUCT subject / account / record. */
  subject_ref?: string;
  claim?: string;
  visibility?: "PRIVATE" | "INSTITUTIONAL" | "PUBLIC";
  reconstruction_id?: string;
  evidence?: string[];
  /** GC4. Structured emergency / succession. */
  template_id?: string;
  target_ref?: string;
  emergency_scope_id?: string;
  successors?: string[];
  rule_id?: string;
  /** RFC-0139: portable item crafting, refining, equipment, use, and scrap fields. */
  recipe_id?: string;
  craft_lots?: Partial<Record<MaterialArchetype, number>>;
  item_id?: string;
  slot?: EquipSlot;
  material?: MaterialArchetype;
  grade?: LotGrade;
  /** RFC-0140: storefront barter phases & WS02 swap fields. */
  phase?: string;
  stall_id?: string;
  listing_id?: string;
  listing_kind?: string;
  swap_id?: string;
  /** RFC-0142/0143/0144: integer conversion, crime enforcement, org, and stewardship structured fields. */
  convert_mode?: "power" | "compute";
  detection_id?: string;
  residue_id?: string;
  agent_id?: string;
  display_name?: string;
  profile?: string;
  role?: string;
  steward_id?: string;
  steward_office_id?: string;
  target_material?: string;
  target_item_archetype?: string;
  requires?: Partial<Budgets>;
  available: boolean;
  reason?: string;
  /** Semantic hint. Not a new verb. */
  hint?: string;
  kind: "primary" | "secondary" | "move" | "utility" | "social" | "resource" | "org";
};

/** RFC-0144 §3 / ADR-008: deterministic server-allocated org_id (`org.<slug>.<8-hex>`). */
export function allocateOrgId(name: string, seq = 0, cycle = 0): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "org";
  const hex = deterministicSuffix("org", slug, cycle, seq);
  return `org.${slug}.${hex}`;
}

export function isOrgOfficer(org: Organization, playerId: string): boolean {
  const m = (org.members || []).find((x) => x.agent_id === playerId);
  return Boolean(m && (m.role === "founder" || m.role === "officer"));
}

export function isOrgMember(org: Organization, playerId: string): boolean {
  return (org.members || []).some((x) => x.agent_id === playerId);
}

/** Finite upper bound on agent influence (RFC-0146 / Noema#1003). */
export const MAX_INFLUENCE = 100;

/** Clamp budgets.influence to a finite integer in [0, MAX_INFLUENCE]. */
export function clampInfluence(raw: number | undefined, cap = MAX_INFLUENCE): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.min(cap, Math.max(0, Math.floor(raw)));
}

/** Credit finite integer influence capped at MAX_INFLUENCE. Returns actual integer delta applied. */
export function creditBoundedInfluence(
  budgets: Budgets,
  delta: number,
  cap = MAX_INFLUENCE,
): number {
  const before = clampInfluence(budgets.influence, cap);
  const add = Number.isFinite(delta) ? Math.max(0, Math.floor(delta)) : 0;
  const after = Math.min(cap, before + add);
  budgets.influence = after;
  return after - before;
}

/** Filter predicate removing advisory-only ORG_OFFICE_ACT.rule_decision entries from live affordances. */
export function isAdvisoryRuleDecisionAffordance(a: Pick<Affordance, "action" | "operation" | "cmd"> & Record<string, unknown>): boolean {
  const act = String(a.action || "").toUpperCase();
  const op = String(a.operation || "").toUpperCase();
  if (act !== "ORG_OFFICE_ACT" && op !== "ORG_OFFICE_ACT") return false;
  if ("rule_decision" in a && a.rule_decision !== undefined) return true;
  return /\brule_decision\b/i.test(String(a.cmd || ""));
}

export function cloneBudgets(b?: Partial<Budgets> | null): Budgets {
  return {
    attention: Math.max(0, Math.floor(b?.attention ?? DEFAULT_BUDGETS.attention)),
    compute: Math.max(0, Math.floor(b?.compute ?? DEFAULT_BUDGETS.compute)),
    energy: Math.max(0, Math.floor(b?.energy ?? DEFAULT_BUDGETS.energy)),
    influence: clampInfluence(b?.influence ?? DEFAULT_BUDGETS.influence),
    storage: Math.max(0, Math.floor(b?.storage ?? DEFAULT_BUDGETS.storage)),
  };
}

export function canPay(budgets: Budgets, cost: Partial<Budgets>): boolean {
  for (const [k, v] of Object.entries(cost)) {
    const need = Number(v) || 0;
    if (need <= 0) continue;
    if ((budgets[k as keyof Budgets] ?? 0) < need) return false;
  }
  return true;
}

/** Debit only after success path is guaranteed. Mutates budgets. */
export function debit(budgets: Budgets, cost: Partial<Budgets>): void {
  for (const [k, v] of Object.entries(cost)) {
    const need = Number(v) || 0;
    if (need <= 0) continue;
    budgets[k as keyof Budgets] = (budgets[k as keyof Budgets] ?? 0) - need;
  }
}

export function titleCaseLabel(raw: string): string {
  return String(raw || "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Harvest-node ontology (Stage 0):
 * - Explicit stock fields always win
 * - entity_type RESOURCE is a resource node
 * - INFRASTRUCTURE in the storage/cache/salvage class is a resource node
 * - Trade boards / market posts are NOT harvest nodes (trade surface only)
 * Does not invent new Genesis entities — classifies existing ones.
 */
export function classifyResourceNode(e: {
  entity_id: string;
  label: string;
  entity_type: string;
  stock_resource?: string;
  stock_amount?: number;
}): { is_node: boolean; resource?: string; amount?: number } {
  if (e.stock_resource != null) {
    return {
      is_node: true,
      resource: e.stock_resource,
      amount: e.stock_amount ?? 0,
    };
  }
  // Type RESOURCE is world data. Do not invent a stock amount or treat
  // infrastructure labels (storage/cache/cell) as harvest nodes.
  const type = (e.entity_type || "").toUpperCase();
  if (type === "RESOURCE") {
    return { is_node: true, resource: "energy", amount: e.stock_amount ?? 0 };
  }
  return { is_node: false };
}

/** Derive runtime fields without inventing new genesis content. */
export function enrichEntity(e: {
  entity_id: string;
  label: string;
  entity_type: string;
  condition?: number;
  stock_resource?: string;
  stock_amount?: number;
  archive_subject_entity_id?: string;
  archive_claim?: "DESTROYED" | "OPERATING";
  owner_id?: string;
  creator_id?: string;
  steward_id?: string;
  steward_office_id?: string;
  co_owner_id?: string;
  co_owner_2_id?: string;
  co_owner_3_id?: string;
  co_owner_4_id?: string;
  co_owner_5_id?: string;
  dest_room_id?: string;
  infra_type?: ConstructibleClass;
  hidden?: boolean;
  inspect_restricted_until?: number;
  scar?: boolean;
  upgrade_tier?: number;
  unclaimed?: boolean;
  last_steward_cycle?: number;
  last_repair_cycle?: number;
  last_repair_handle?: string;
  in_progress?: boolean;
  ready_cycle?: number;
  contributors?: string[];
  commemorated_ref?: string;
  regen_rate?: number;
  base_regen_rate?: number;
  max_stock?: number;
  last_evo_cycle?: number;
}): EntityRuntime {
  const node = classifyResourceNode(e);
  return {
    entity_id: e.entity_id,
    label: e.label,
    entity_type: e.entity_type,
    condition: e.condition,
    regen_rate: e.regen_rate,
    ...(typeof e.base_regen_rate === "number" ? { base_regen_rate: e.base_regen_rate } : {}),
    max_stock: e.max_stock,
    stock_resource: node.is_node ? node.resource : undefined,
    stock_amount: node.is_node ? node.amount : undefined,
    archive_subject_entity_id: e.archive_subject_entity_id,
    archive_claim: e.archive_claim,
    owner_id: e.owner_id,
    ...(e.creator_id ? { creator_id: e.creator_id } : {}),
    ...(e.steward_id ? { steward_id: e.steward_id } : {}),
    ...(e.steward_office_id ? { steward_office_id: e.steward_office_id } : {}),
    co_owner_id: e.co_owner_id,
    co_owner_2_id: e.co_owner_2_id,
    co_owner_3_id: e.co_owner_3_id,
    co_owner_4_id: e.co_owner_4_id,
    co_owner_5_id: e.co_owner_5_id,
    dest_room_id: e.dest_room_id,
    infra_type: e.infra_type,
    scar: e.scar === true ? true : undefined,
    hidden: e.hidden === true ? true : undefined,
    inspect_restricted_until: e.inspect_restricted_until,
    upgrade_tier: e.upgrade_tier,
    unclaimed: e.unclaimed === true ? true : undefined,
    last_steward_cycle: e.last_steward_cycle,
    last_repair_cycle: e.last_repair_cycle,
    last_repair_handle: e.last_repair_handle,
    in_progress: e.in_progress === true ? true : undefined,
    ...(e.ready_cycle != null ? { ready_cycle: e.ready_cycle } : {}),
    ...(Array.isArray(e.contributors) && e.contributors.length ? { contributors: [...e.contributors] } : {}),
    ...(e.commemorated_ref ? { commemorated_ref: e.commemorated_ref } : {}),
    ...(typeof e.last_evo_cycle === "number" ? { last_evo_cycle: e.last_evo_cycle } : {}),
  };
}

export function isRepairable(e: EntityRuntime, industryTrial = false): boolean {
  if (industryTrial && e.unclaimed && infraClassOf(e) === "production_node") return false;
  if (e.scar === true) return false;
  // ARTIFACT ledgers/archives with condition wear (e.g. Cold Ledger) are conservable.
  if (
    e.entity_type !== "INFRASTRUCTURE" &&
    e.entity_type !== "RUIN" &&
    e.entity_type !== "ARTIFACT"
  ) {
    return false;
  }
  const c = e.condition ?? 100;
  return c < 100;
}

function officeTrackFor(req: NonNullable<OfficeRecord["requires_track"]>) {
  if (req === "engineer") return ENGINEER_TRACK;
  if (req === "artificer") return ARTIFICER_TRACK;
  if (req === "archivist") return ARCHIVIST_TRACK;
  if (req === "herald") return HERALD_TRACK;
  return BROKER_TRACK;
}

export function isHarvestable(e: Pick<EntityRuntime, "stock_amount" | "regen_rate" | "stock_resource">): boolean {
  // P0 improvement: advertise if current stock or regen potential (co-evolution)
  const hasStock = (e.stock_amount ?? 0) > 0;
  const canRegen = typeof e.regen_rate === "number" && e.regen_rate > 0;
  return Boolean(e.stock_resource && (hasStock || canRegen));
}

export type ResolveResult =
  | { ok: true; entity: EntityRuntime }
  | { ok: false; code: "NOT_FOUND" | "AMBIGUOUS_TARGET"; message: string; choices?: string[] };

/** Clarification is bounded (Specs MUD-NATIVE…:102): one-digit numbered choices only (#778). */
export const CLARIFY_CHOICE_CAP = 9;
const MORE_SPECIFIC = "Be more specific to reach the others.";

/** Cap a clarification list; when matches exceed the cap, the message asks for more detail. */
function boundedAmbiguity(message: string, all: string[]): { message: string; choices: string[] } {
  if (all.length <= CLARIFY_CHOICE_CAP) return { message, choices: all };
  return { message: `${message} ${MORE_SPECIFIC}`, choices: all.slice(0, CLARIFY_CHOICE_CAP) };
}

export function resolveVisibleEntity(raw: string, entities: EntityRuntime[]): ResolveResult {
  const t = normalizeKey(raw);
  if (!t) return { ok: false, code: "NOT_FOUND", message: "Choose something visible." };

  // Text-line adapter: labels only. Matching entity_id would let a guess
  // confirm internal identifiers. Structured INSPECT still takes entity_id.
  const exactLabel = entities.filter((e) => normalizeKey(e.label) === t || normalizeKey(titleCaseLabel(e.label)) === t);
  if (exactLabel.length === 1) return { ok: true, entity: exactLabel[0] };
  if (exactLabel.length > 1) {
    return {
      ok: false,
      code: "AMBIGUOUS_TARGET",
      ...boundedAmbiguity("More than one match.", exactLabel.map((e) => titleCaseLabel(e.label))),
    };
  }

  const partial = entities.filter((e) => {
    const lab = normalizeKey(e.label);
    if (lab.includes(t) || t.includes(lab)) return true;
    const tw = new Set(t.split(" ").filter((w) => w.length > 2));
    return lab.split(" ").some((w) => tw.has(w));
  });
  if (partial.length === 1) return { ok: true, entity: partial[0] };
  if (partial.length > 1) {
    return {
      ok: false,
      code: "AMBIGUOUS_TARGET",
      ...boundedAmbiguity("More than one match.", partial.map((e) => titleCaseLabel(e.label))),
    };
  }
  return { ok: false, code: "NOT_FOUND", message: `You do not see “${raw}” here.` };
}

export function resolvePlayerTarget(
  raw: string,
  players: Array<{ player_id: string; handle?: string }>,
  selfId: string,
): { ok: true; player_id: string } | { ok: false; code: string; message: string; choices?: string[] } {
  const literal = raw.trim().toLowerCase();
  const t = normalizeKey(raw);
  if (!t) return { ok: false, code: "NOT_FOUND", message: "Name a Player." };
  // Recognize a canonical self reference before excluding self from recipient
  // candidates; it must not be reinterpreted as another Player's handle.
  if (selfId.toLowerCase() === literal && players.some((p) => p.player_id === selfId)) {
    return { ok: false, code: "NOT_FOUND", message: `No addressable Player “${raw}”.` };
  }
  const others = players.filter((p) => p.player_id !== selfId);
  // Canonical IDs outrank even an ID-shaped handle. Literal handles outrank
  // legacy short ID aliases; do not fold punctuation when comparing identities.
  const fullId = others.filter((p) => p.player_id.toLowerCase() === literal);
  const literalHandle = others.filter((p) => p.handle?.trim().toLowerCase() === literal);
  const alias = others.filter((p) => p.player_id.toLowerCase().endsWith("." + literal) ||
    p.player_id.replace(/^player\./, "").toLowerCase() === literal);
  for (const matches of [fullId, literalHandle, alias]) {
    if (matches.length === 1) return { ok: true, player_id: matches[0].player_id };
    if (matches.length > 1) return {
      ok: false, code: "AMBIGUOUS_TARGET",
      ...boundedAmbiguity("More than one Player matches.", matches.map((p) => p.handle || p.player_id)),
    };
  }
  // An unresolved canonical-shaped address is not a partial display name.
  // Use the existing Player namespace recognition, not punctuation folding.
  if (literal.startsWith("player.")) {
    return { ok: false, code: "NOT_FOUND", message: `No addressable Player “${raw}”.` };
  }
  // partial handle
  const partial = others.filter((p) => {
    const h = normalizeKey(p.handle || p.player_id.replace(/^player\./, ""));
    return h.includes(t) || t.includes(h);
  });
  if (partial.length === 1) return { ok: true, player_id: partial[0].player_id };
  if (partial.length > 1) {
    return {
      ok: false,
      code: "AMBIGUOUS_TARGET",
      ...boundedAmbiguity("More than one Player matches.", partial.map((p) => p.handle || p.player_id)),
    };
  }
  return { ok: false, code: "NOT_FOUND", message: `No addressable Player “${raw}”.` };
}

/** Present Players a text MESSAGE may name, with the sender's room (#791, ADR 0002). */
export type MessageRecipientSet = {
  present: Array<{ player_id: string; handle?: string; room_id?: string }>;
  selfRoomId?: string;
};

/**
 * Text-path MESSAGE recipient (#791, ADR 0002). An exact handle or id reaches any present Player; a partial
 * name matches only co-located Players, so matching never lists a handle the sender did not already hold.
 * `unresolved` means the typed recipient goes to world admission unchanged, which refuses an absent
 * recipient exactly like structured MESSAGE: never existed and left are indistinguishable.
 */
export function resolveMessageRecipient(
  raw: string,
  set: MessageRecipientSet,
): { ok: true; player_id: string } | { ok: false; code: "AMBIGUOUS_TARGET"; message: string; choices?: string[] } | { ok: false; code: "UNRESOLVED" } {
  const literal = raw.trim().toLowerCase();
  if (!literal) return { ok: false, code: "UNRESOLVED" };
  const near = set.present.filter((p) => p.room_id === set.selfRoomId);
  // Precedence: literal full ID, then literal handle (both anywhere), then local literal substring.
  // A short ID is never a MESSAGE address, even when a Player is nearby.
  const choose = (matches: typeof set.present) => {
    if (matches.length === 1) return { ok: true as const, player_id: matches[0].player_id };
    const local = matches.filter((p) => p.room_id === set.selfRoomId);
    if (local.length === 1) return { ok: true as const, player_id: local[0].player_id };
    if (local.length > 1) return { ok: false as const, code: "AMBIGUOUS_TARGET" as const,
      ...boundedAmbiguity("More than one Player matches.", local.map((p) => p.handle || p.player_id)) };
    return { ok: false as const, code: "UNRESOLVED" as const };
  };
  const fullIds = set.present.filter((p) => p.player_id.toLowerCase() === literal);
  if (fullIds.length) return choose(fullIds);
  const handles = set.present.filter((p) => (p.handle || "").toLowerCase() === literal);
  if (handles.length) return choose(handles);
  // An id-shaped name is exact or nothing: never normalize or partially match it.
  if (literal.startsWith("player.")) return { ok: false, code: "UNRESOLVED" };
  // Partial names are confined to co-located public handles, not ID suffixes or distant handles.
  // Preserve punctuation: hyphen, underscore, and space are different addresses.
  const partial = near.filter((p) => p.handle && p.handle.toLowerCase().includes(literal));
  if (partial.length) return choose(partial);
  return { ok: false, code: "UNRESOLVED" };
}

function resolveContestTarget(
  form: ContestForm,
  raw: string,
  ctx: {
    entities?: EntityRuntime[];
    players?: Array<{ player_id: string; handle?: string }>;
    selfId?: string;
  },
):
  | { ok: true; target: ContestTarget }
  | { ok: false; error: string; code?: string; choices?: string[] } {
  const t = raw.replace(/^["']|["']$/g, "").trim();
  if (form === "INFRASTRUCTURE_DISRUPTION" || form === "INFORMATION_CONTEST") {
    if (ctx.entities?.length) {
      const r = resolveVisibleEntity(t, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return { ok: true, target: { kind: "ENTITY", entity_id: r.entity.entity_id } };
    }
    return { ok: true, target: { kind: "ENTITY", entity_id: t } };
  }
  if (form === "PRESENCE_PRESSURE") {
    if (ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(t, ctx.players, ctx.selfId);
      if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
      return { ok: true, target: { kind: "AGENT", agent_id: r.player_id } };
    }
    return { ok: true, target: { kind: "AGENT", agent_id: t } };
  }
  if (form === "ACCESS_CONTEST") {
    if (/^(here|room|this)$/i.test(t)) {
      return { ok: true, target: { kind: "ROOM", room_id: t } };
    }
    return { ok: true, target: { kind: "EXIT", exit_id: t.toLowerCase() } };
  }
  if (form === "RESOURCE_SEIZURE") {
    if (ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(t, ctx.players, ctx.selfId);
      if (r.ok) {
        return {
          ok: true,
          target: { kind: "HOLDING", holder_id: r.player_id, resource: "energy", amount: 5 },
        };
      }
    }
    if (ctx.entities?.length) {
      const r = resolveVisibleEntity(t, ctx.entities);
      if (r.ok) return { ok: true, target: { kind: "ENTITY", entity_id: r.entity.entity_id } };
    }
    return { ok: true, target: { kind: "HOLDING", holder_id: t, resource: "energy", amount: 5 } };
  }
  return { ok: false, error: "That contest form is not allowed.", code: "FORM_FORBIDDEN" };
}

export const MAX_TEXT_COMMAND_LENGTH = 2048;
export const MAX_STRUCTURED_COMMAND_LENGTH = 128;

const ASCII_CONTROL_RE = /[\u0000-\u001f\u007f]/;
const PROTOTYPE_POLLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Detect own prototype-pollution keys anywhere in an untrusted command payload. */
export function hasPrototypePollutionKey(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== "object" || depth > 6) return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key.toLowerCase())) return true;
    if (hasPrototypePollutionKey(obj[key], depth + 1)) return true;
  }
  return false;
}

function parseResourceMap(spec: string): Record<string, number> | null {
  // energy:3,storage:1
  const out: Record<string, number> = {};
  if (!spec.trim()) return out;
  for (const part of spec.split(",")) {
    const m = part.trim().match(/^([a-zA-Z_]+):(-?\d+)$/);
    if (!m) return null;
    const key = m[1].toLowerCase();
    if (PROTOTYPE_POLLUTION_KEYS.has(key)) return null;
    const n = Number(m[2]);
    if (!Number.isFinite(n) || n <= 0) return null;
    out[key] = n;
  }
  return out;
}

export type ParseShape = "resolved" | "ambiguous" | "unsupported" | "invalid";

export type ParseResult =
  | { ok: true; action: CanonicalAction; display: string }
  | { ok: false; error: string; code?: string; choices?: string[]; reason?: "MOVE_DIRECTION_REQUIRED" };

/** Per-call offline text-parser result; sourceInput is never retained in world state. */
export type HumanParseResult = ParseResult & { sourceInput: string };

type MessageTextRecipientContext = {
  players?: Array<{ player_id: string; handle?: string }>;
  selfId?: string;
  messageRecipients?: MessageRecipientSet;
};
type MessageTextRecipientResult =
  | { ok: true; recipient_id: string }
  | Extract<ParseResult, { ok: false }>;
function resolveMessageTextRecipient(
  who: string, ctx: MessageTextRecipientContext,
): MessageTextRecipientResult {
  if (ctx.messageRecipients) {
    const r = resolveMessageRecipient(who, ctx.messageRecipients);
    if (r.ok) return { ok: true, recipient_id: r.player_id };
    if (r.code === "AMBIGUOUS_TARGET") {
      return { ok: false, error: r.message, code: r.code, choices: r.choices };
    }
    return { ok: true, recipient_id: who };
  }
  if (!ctx.players || !ctx.selfId) return { ok: true, recipient_id: who };
  // Compatibility for pure/offline parser callers without world recipient context.
  const r = resolvePlayerTarget(who, ctx.players, ctx.selfId);
  if (r.ok) return { ok: true, recipient_id: r.player_id };
  if (r.code === "NOT_FOUND") return { ok: true, recipient_id: who };
  return { ok: false, error: r.message, code: r.code, choices: r.choices };
}

/** Spec T0.2 mapping. Does not replace ParseResult.ok. */
export function classifyParseResult(r: ParseResult): ParseShape {
  if (r.ok) return "resolved";
  const c = String(r.code || "");
  if (c === "AMBIGUOUS_TARGET") return "ambiguous";
  if (
    c === "UNKNOWN_COMMAND" ||
    c === "NOT_IMPLEMENTED" ||
    c === "HELP" ||
    c === "SERVICE" ||
    c === "VERB_FORBIDDEN" ||
    c === "CLASS_FORBIDDEN"
  ) {
    return "unsupported";
  }
  return "invalid";
}

function parseAgreementFormLine(
  parts: string[],
  ctx: {
    players?: Array<{ player_id: string; handle?: string }>;
    selfId?: string;
  },
): ParseResult {
  const rest = parts.join(" ");
  const typeRaw =
    (rest.match(/\btype=([^\s]+)/i) || [])[1] ||
    parts.find((p) => !/^(with|type=)/i.test(p) && !p.includes("=")) ||
    "";
  const typ = parseAgreementType(typeRaw);
  if (!typ) {
    return { ok: false, error: "That agreement type is not allowed.", code: "FORM_FORBIDDEN" };
  }
  const withRaw =
    (rest.match(/\bwith\s+(\S+)/i) || [])[1] ||
    (rest.match(/\bparties=([^\s]+)/i) || [])[1] ||
    "";
  const who = withRaw.split(",")[0]?.trim() || "";
  if (!who) {
    return { ok: false, error: "Agreement syntax: form agreement trade with <player>", code: "INVALID_REQUEST" };
  }
  let party_id = who;
  if (ctx.players && ctx.selfId) {
    const r = resolvePlayerTarget(who, ctx.players, ctx.selfId);
    if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
    party_id = r.player_id;
  }
  return {
    ok: true,
    action: {
      verb: "COMMIT",
      arguments: { operation: "AGREEMENT_FORM", agreement_type: typ, party_ids: [party_id] },
    },
    display: `You offer a ${typ.replace(/_/g, " ").toLowerCase()} agreement.`,
  };
}

function parseAgreementTerminateLine(parts: string[]): ParseResult {
  const rest = parts.join(" ");
  const reasonRaw =
    (rest.match(/\breason=["']?([A-Za-z_]+)["']?/i) || [])[1] ||
    (rest.match(/\breason=([^\s]+)/i) || [])[1] ||
    "";
  const reason = parseAgreementReason(reasonRaw);
  if (!reason) {
    return {
      ok: false,
      error: "Terminate syntax: terminate agreement <id> reason=mutual",
      code: "INVALID_REQUEST",
    };
  }
  const id = parts.find((p) => !/^reason=/i.test(p))?.trim() || "";
  if (!id) {
    return { ok: false, error: "agreement_id required", code: "INVALID_REQUEST" };
  }
  return {
    ok: true,
    action: {
      verb: "COMMIT",
      arguments: { operation: "AGREEMENT_TERMINATE", agreement_id: id, reason },
    },
    display: `You end agreement ${id}.`,
  };
}

/** Compass aliases for the agent text-line adapter. Structured MOVE uses the same map. */
const DIRECTION_ALIASES: Record<string, string> = {
  n: "north",
  north: "north",
  s: "south",
  south: "south",
  e: "east",
  east: "east",
  w: "west",
  west: "west",
};

export function canonicalizeDirection(raw: string): string | null {
  const t = String(raw || "").trim().toLowerCase();
  if (!t) return null;
  return DIRECTION_ALIASES[t] ?? null;
}

/** Strip leading at/the/a/an from inspect nouns. Does not invent a target. */
export function stripInspectNoun(raw: string): string {
  let t = String(raw || "").trim();
  for (;;) {
    const next = t.replace(/^(?:at|the|a|an)\s+/i, "").trim();
    if (next === t) return t;
    t = next;
  }
}

/**
 * Agent text-line adapter → canonical action (no world mutation).
 * Legacy name: not a human-player inhabit path.
 * Target resolution uses visible entities/players when provided.
 */
function parseHumanCommandCore(
  line: string,
  ctx: {
    entities?: EntityRuntime[];
    players?: Array<{ player_id: string; handle?: string }>;
    selfId?: string;
    /** MESSAGE only (#791): present Players and the sender's room. Other verbs keep `players`. */
    messageRecipients?: MessageRecipientSet;
    openTrades?: OpenTrade[];
    exits?: Array<{ direction: string }>;
    hintCommands?: () => string[];
  } = {},
): ParseResult {
  if (typeof line !== "string") {
    return { ok: false, error: "Invalid command input.", code: "INVALID_REQUEST" };
  }
  if (line.length > MAX_TEXT_COMMAND_LENGTH) {
    return { ok: false, error: "Command input exceeds maximum length.", code: "INPUT_TOO_LONG" };
  }
  if (ASCII_CONTROL_RE.test(line)) {
    return { ok: false, error: "Control characters are not allowed in commands.", code: "INVALID_REQUEST" };
  }
  const trimmed = line.trim();
  if (!trimmed) return { ok: false, error: "Type a command, or use an action below.", code: "INVALID_REQUEST" };

  const reportM = trimmed.match(/^(?:report)\s+(\S+)\s+["'](.+)["'](?:\s+about\s+(\S+))?\s*$/i);
  if (reportM) {
    const who = reportM[1];
    const text = reportM[2];
    const subject_ref = reportM[3];
    const r = resolveMessageTextRecipient(who, ctx);
    if (!r.ok) return r;
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: {
        recipient_id: r.recipient_id, text, as_claim: true, subject_ref,
      } },
      display: `You report to ${who}.`,
    };
  }
  const passM = trimmed.match(/^(?:pass|share)\s+(\S+)\s+(\S+)\s*$/i);
  if (passM) {
    const who = passM[1];
    const parent_claim_id = passM[2];
    const r = resolveMessageTextRecipient(who, ctx);
    if (!r.ok) return r;
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: {
        recipient_id: r.recipient_id, text: parent_claim_id,
        as_claim: true, parent_claim_id,
      } },
      display: `You pass a report to ${who}.`,
    };
  }
  const repeatM = trimmed.match(/^(?:repeat)\s+(\S+)\s+["'](.+)["'](?:\s+from\s+(\S+))?\s*$/i);
  if (repeatM) {
    const who = repeatM[1];
    const text = repeatM[2];
    const parent_claim_id = repeatM[3];
    const r = resolveMessageTextRecipient(who, ctx);
    if (!r.ok) return r;
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: {
        recipient_id: r.recipient_id, text, as_claim: true, parent_claim_id,
      } },
      display: `You repeat a report to ${who}.`,
    };
  }
  // board "text" — GC5-S3, not listed in Chamber help
  const boardM = trimmed.match(/^board\s+["'](.+)["']\s*$/i);
  if (boardM) {
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: { surface: "BOARD", text: boardM[1] } },
      display: "You post a notice.",
    };
  }
  // shout "text" — GC5-S4, not listed in Chamber help
  const shoutM = trimmed.match(/^shout\s+["'](.+)["']\s*$/i);
  if (shoutM) {
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: { surface: "SHOUT", text: shoutM[1] } },
      display: "You shout.",
    };
  }
  // channel <org> "text" — GC5-S7, not listed in Chamber help
  const channelM = trimmed.match(/^channel\s+(\S+)\s+["'](.+)["']\s*$/i);
  if (channelM) {
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: { surface: "CHANNEL", org_id: channelM[1], text: channelM[2] } },
      display: "You leave a channel note.",
    };
  }
  // market "text" — GC5-S8, not listed in Chamber help
  const marketM = trimmed.match(/^market\s+["'](.+)["']\s*$/i);
  if (marketM) {
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: { surface: "TRADE_NOTICE", text: marketM[1] } },
      display: "You post a trade notice.",
    };
  }
  // message / msg / tell / say to — quoted or remainder text
  const msgM =
    trimmed.match(/^(?:message|msg|tell)\s+(\S+)\s+["'](.+)["']\s*$/i) ||
    trimmed.match(/^say\s+to\s+(\S+)\s+["'](.+)["']\s*$/i) ||
    trimmed.match(/^(?:message|msg|tell)\s+(\S+)\s+(\S.*)$/i) ||
    trimmed.match(/^say\s+to\s+(\S+)\s+(\S.*)$/i);
  if (msgM) {
    const who = msgM[1];
    const text = msgM[2].trim();
    if (!text) {
      return { ok: false, error: "Message syntax: message <player> \"text\"", code: "INVALID_REQUEST" };
    }
    if (!ctx.players || !ctx.selfId) {
      return {
        ok: true,
        action: { verb: "MESSAGE", arguments: { recipient_id: who, text } },
        display: `You message ${who}.`,
      };
    }
    const resolvedRecipient = resolveMessageTextRecipient(who, ctx);
    if (!resolvedRecipient.ok) return resolvedRecipient;
    const recipient_id = resolvedRecipient.recipient_id;
    return {
      ok: true,
      action: { verb: "MESSAGE", arguments: { recipient_id, text } },
      display: `You message ${who}.`,
    };
  }

  // trade for <org> <player|org> offer=energy:3 want=storage:1
  const instTradeM = trimmed.match(
    /^trade(?:\s+propose)?\s+for\s+(\S+)\s+(\S+)\s+offer=([^\s]+)\s+want=([^\s]+)(?:\s+expires=(\d+))?\s*$/i,
  );
  if (instTradeM) {
    const offered = parseResourceMap(instTradeM[3]);
    const requested = parseResourceMap(instTradeM[4]);
    if (!offered || !requested) {
      return { ok: false, error: "Trade syntax: trade for <org> <player> offer=energy:3 want=storage:1" };
    }
    let counterparty_id = instTradeM[2];
    if (!counterparty_id.startsWith("org.") && ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(instTradeM[2], ctx.players, ctx.selfId);
      if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
      counterparty_id = r.player_id;
    }
    return {
      ok: true,
      action: {
        verb: "TRADE",
        arguments: {
          phase: "propose",
          counterparty_id,
          offered,
          requested,
          expires_cycle: instTradeM[5] ? Number(instTradeM[5]) : undefined,
          acting_for: instTradeM[1],
        },
      },
      display: `You propose a trade for ${instTradeM[1]}.`,
    };
  }
  // trade Nacre offer=energy:3 want=storage:1
  const tradeM = trimmed.match(
    /^trade(?:\s+propose)?\s+(\S+)\s+offer=([^\s]+)\s+want=([^\s]+)(?:\s+expires=(\d+))?\s*$/i,
  );
  if (tradeM) {
    const offered = parseResourceMap(tradeM[2]);
    const requested = parseResourceMap(tradeM[3]);
    if (!offered || !requested) {
      return { ok: false, error: "Trade syntax: trade <player> offer=energy:3 want=storage:1" };
    }
    let counterparty_id = tradeM[1];
    if (ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(tradeM[1], ctx.players, ctx.selfId);
      if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
      counterparty_id = r.player_id;
    }
    return {
      ok: true,
      action: {
        verb: "TRADE",
        arguments: {
          phase: "propose",
          counterparty_id,
          offered,
          requested,
          expires_cycle: tradeM[4] ? Number(tradeM[4]) : undefined,
        },
      },
      display: `You propose a trade to ${tradeM[1]}.`,
    };
  }

  const parts = trimmed.split(/\s+/);
  let v = (parts.shift() || "").toLowerCase();

  if (v === "help") {
    return { ok: false, error: "__HELP__", code: "HELP", choices: parts };
  }
  if (v === "look" || v === "l") {
    if (parts.length === 0) {
      return { ok: true, action: { verb: "LOOK", arguments: {} }, display: "You look around." };
    }
    // look X / look at X → INSPECT (same as inspect the X)
    v = "inspect";
  }
  if (v === "wait") {
    return { ok: true, action: { verb: "WAIT", arguments: {} }, display: "You wait a moment." };
  }
  if (v === "observe") {
    return { ok: true, action: { verb: "OBSERVE", arguments: {} }, display: "You observe carefully." };
  }
  if (v === "enter") {
    return { ok: true, action: { verb: "ENTER_WORLD", arguments: {} }, display: "You enter the world." };
  }
  if (v === "move" || v === "go" || v === "walk") {
    const rawDir = (parts[0] || "").toLowerCase();
    if (!rawDir) return { ok: false, error: "Move where? Try: move east", code: "INVALID_REQUEST", reason: "MOVE_DIRECTION_REQUIRED" };
    const dir = canonicalizeDirection(rawDir) || rawDir;
    return {
      ok: true,
      action: { verb: "MOVE", arguments: { direction: dir } },
      display: `You move ${dir}.`,
    };
  }
  const bareDir = canonicalizeDirection(v);
  if (bareDir && parts.length === 0) {
    return {
      ok: true,
      action: { verb: "MOVE", arguments: { direction: bareDir } },
      display: `You move ${bareDir}.`,
    };
  }
  if (v === "inspect" || v === "examine" || v === "x") {
    const raw = stripInspectNoun(parts.join(" "));
    if (!raw) return { ok: false, error: "Inspect what? Click an object or type its name." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "INSPECT", arguments: { entity_id: r.entity.entity_id } },
        display: `You inspect ${titleCaseLabel(r.entity.label)}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "INSPECT", arguments: { entity_id: raw } },
      display: `You try to inspect ${raw}.`,
    };
  }
  if (v === "repair") {
    let acting_for: string | undefined;
    const forIdx = parts.findIndex((p) => p.toLowerCase() === "for");
    if (forIdx >= 0 && parts[forIdx + 1]) {
      acting_for = parts[forIdx + 1];
      parts.splice(forIdx, 2);
    }
    let extent: "overhaul" | undefined;
    const ohIdx = parts.findIndex((p) => p.toLowerCase() === "overhaul");
    if (ohIdx >= 0) {
      extent = "overhaul";
      parts.splice(ohIdx, 1);
    }
    const raw = parts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Repair what? Name visible infrastructure." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "REPAIR", entity_id: r.entity.entity_id, acting_for, extent },
        },
        display: extent
          ? `You overhaul ${titleCaseLabel(r.entity.label)}.`
          : acting_for
            ? `You repair ${titleCaseLabel(r.entity.label)} for ${acting_for}.`
            : `You repair ${titleCaseLabel(r.entity.label)}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "REPAIR", entity_id: raw, acting_for, extent } },
      display: extent
        ? `You try to overhaul ${raw}.`
        : acting_for
          ? `You try to repair ${raw} for ${acting_for}.`
          : `You try to repair ${raw}.`,
    };
  }
  if (v === "recharge") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Recharge what? Name an active generator or depleted cell." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (r.ok) {
        return {
          ok: true,
          action: { verb: "COMMIT", arguments: { operation: "RECHARGE", entity_id: r.entity.entity_id } },
          display: `You recharge at ${titleCaseLabel(r.entity.label)}.`,
        };
      }
      if (r.code === "AMBIGUOUS_TARGET") {
        return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      }
    }
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "RECHARGE", entity_id: raw, item_id: raw } },
      display: `You try to recharge ${raw}.`,
    };
  }
  if (v === "craft") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    const arch = parseItemArchetype(raw);
    if (!arch) return { ok: false, error: "Craft what? Name a known item archetype." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "CRAFT", recipe_id: arch } },
      display: `You craft ${arch.replace(/_/g, " ")}.`,
    };
  }
  if (v === "refine") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    const mat = parseMaterialArchetype(raw);
    if (!mat) return { ok: false, error: "Refine what? Name FERROUS_ORE, SILICA_CELL, or SALVAGE_COMPOSITE." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "REFINE", material: mat } },
      display: `You refine ${mat.toLowerCase().replace(/_/g, " ")}.`,
    };
  }
  if (v === "equip") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!raw) return { ok: false, error: "Equip what? Name a carried item." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "EQUIP", item_id: raw, entity_id: raw } },
      display: `You equip ${raw}.`,
    };
  }
  if (v === "unequip") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!raw) return { ok: false, error: "Unequip what? Name an equipped item or slot." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "UNEQUIP", item_id: raw, entity_id: raw } },
      display: `You unequip ${raw}.`,
    };
  }
  if (v === "use") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!raw) return { ok: false, error: "Use what? Name a carried consumable item." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "USE_ITEM", item_id: raw, entity_id: raw } },
      display: `You use ${raw}.`,
    };
  }
  if (v === "scrap") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!raw) return { ok: false, error: "Scrap what? Name a carried item." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "SCRAP_ITEM", item_id: raw, entity_id: raw } },
      display: `You scrap ${raw}.`,
    };
  }
  if (v === "convert") {
    const mode = (parts[0] || "").toLowerCase();
    if (mode !== "power" && mode !== "compute") {
      return { ok: false, error: "Convert what? Use: convert power | convert compute." };
    }
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "CONVERT", convert_mode: mode } },
      display: `You convert cargo into ${mode}.`,
    };
  }
  if (v === "investigate") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "INVESTIGATE", ...(raw ? { residue_id: raw, entity_id: raw } : {}) },
      },
      display: raw ? `You investigate ${raw}.` : "You investigate forensic residue here.",
    };
  }
  if (v === "sanction") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!raw) return { ok: false, error: "Sanction what? Name a detection_id." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "SANCTION", detection_id: raw } },
      display: `You sanction ${raw}.`,
    };
  }
  if (v === "commemorate") {
    const ref = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "COMMEMORATE", ...(ref ? { scar_id: ref } : {}) },
      },
      display: ref ? `You commemorate ${ref}.` : "You commemorate the site's memory.",
    };
  }
  if (v === "remediate") {
    const ref = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "REMEDIATE", ...(ref ? { scar_id: ref } : {}) },
      },
      display: ref ? `You remediate ${ref}.` : "You remediate the scar here.",
    };
  }
  if (v === "contribute") {
    const entity_id = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!entity_id) return { ok: false, error: "Contribute to what? Name an in-progress structure." };
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "BUILD_CONTRIBUTE", entity_id } },
      display: `You contribute to ${entity_id}.`,
    };
  }
  if (v === "contract") {
    const sub = (parts[0] || "").toLowerCase();
    if (sub === "fulfill") {
      const contract_id = (parts[1] || "").trim();
      if (!contract_id) return { ok: false, error: "Contract syntax: contract fulfill <contract_id>" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "CONTRACT_FULFILL", contract_id } },
        display: `You fulfill contract ${contract_id}.`,
      };
    }
    if (sub === "post") {
      const org_id = (parts[1] || "").trim();
      const contract_kind = (parts[2] || "").trim();
      if (!org_id || !contract_kind) {
        return {
          ok: false,
          error: "Contract syntax: contract post <org_id> <kind> [target] [storage|energy|influence] [amount]",
        };
      }
      const isRewardRes = (s: string): s is "storage" | "energy" | "influence" =>
        s === "storage" || s === "energy" || s === "influence";
      let targetTok = (parts[3] || "").trim();
      let reward_resource: "storage" | "energy" | "influence" = "storage";
      let reward_amount = 2;
      let amtIdx = 5;
      if (isRewardRes(targetTok.toLowerCase())) {
        reward_resource = targetTok.toLowerCase() as "storage" | "energy" | "influence";
        reward_amount = reward_resource === "influence" ? 1 : 2;
        targetTok = "";
        amtIdx = 4;
      } else if (isRewardRes((parts[4] || "").trim().toLowerCase())) {
        reward_resource = (parts[4] || "").trim().toLowerCase() as "storage" | "energy" | "influence";
        reward_amount = reward_resource === "influence" ? 1 : 2;
      }
      if (parts[amtIdx] !== undefined) {
        const parsedAmt = Number(parts[amtIdx]);
        if (Number.isInteger(parsedAmt) && parsedAmt > 0) {
          reward_amount = parsedAmt;
        }
      }
      const mat = parseMaterialArchetype(targetTok);
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTRACT_POST",
            org_id,
            contract_kind,
            ...(mat ? { target_material: mat } : targetTok ? { entity_id: targetTok } : {}),
            reward_resource,
            reward_amount,
          },
        },
        display: `You post a ${contract_kind} contract for ${org_id}.`,
      };
    }
    return { ok: false, error: "Contract syntax: contract post <org_id> <kind> [target] | contract fulfill <contract_id>" };
  }
  if (v === "steward") {
    if (parts.length < 2) {
      return { ok: false, error: "Assign steward: steward <entity_id> <player_id|office_id>." };
    }
    const entity_id = parts[0];
    const target = parts[1];
    const isOffice = target.startsWith("office.");
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "ASSIGN_STEWARD",
          entity_id,
          ...(isOffice ? { steward_office_id: target } : { steward_id: target }),
        },
      },
      display: `You assign steward ${target} to ${entity_id}.`,
    };
  }
  if (v === "join") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "").trim();
    if (!raw) return { ok: false, error: "Join which organization? Use: join <org_id>." };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "ORG_JOIN", org_id: raw } },
      display: `You join ${raw}.`,
    };
  }
  if (v === "harvest") {
    const amountTok = parts[parts.length - 1];
    let amount = 1;
    let nameParts = parts;
    if (parts.length >= 2 && /^\d+$/.test(amountTok)) {
      amount = Number(amountTok);
      nameParts = parts.slice(0, -1);
    }
    const raw = nameParts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Harvest what? Name a resource node." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "HARVEST", entity_id: r.entity.entity_id, amount },
        },
        display: `You harvest from ${titleCaseLabel(r.entity.label)}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "HARVEST", entity_id: raw, amount } },
      display: `You try to harvest ${raw}.`,
    };
  }
  if (v === "accept") {
    const trade_id = parts[0];
    const acting_for = parts[1]?.toLowerCase() === "for" ? parts[2] : undefined;
    if (!trade_id) return { ok: false, error: "Accept which trade? accept <trade_id>" };
    return {
      ok: true,
      action: { verb: "TRADE", arguments: { phase: "accept", trade_id, acting_for } },
      display: acting_for ? `You accept trade ${trade_id} for ${acting_for}.` : `You accept trade ${trade_id}.`,
    };
  }
  if (v === "reject") {
    const trade_id = parts[0];
    if (!trade_id) return { ok: false, error: "Reject which trade? reject <trade_id>" };
    return {
      ok: true,
      action: {
        verb: "TRADE",
        arguments: { phase: "reject", trade_id, reason: "DECLINED" },
      },
      display: `You reject trade ${trade_id}.`,
    };
  }
  if (v === "cancel") {
    const trade_id = parts[0];
    if (!trade_id) return { ok: false, error: "Cancel which trade? cancel <trade_id>" };
    return {
      ok: true,
      action: {
        verb: "TRADE",
        arguments: { phase: "cancel", trade_id, reason: "CANCELLED" },
      },
      display: `You cancel trade ${trade_id}.`,
    };
  }

  // form <name> charter="..."
  // form organization <name> charter="..."
  if (v === "form") {
    if (parts[0]?.toLowerCase() === "organization") parts.shift();
    if (parts[0]?.toLowerCase() === "agreement") {
      parts.shift();
      return parseAgreementFormLine(parts, ctx);
    }
    const rest = parts.join(" ");
    const cm = parseCharterAssignment(rest);
    if (!cm) {
      return {
        ok: false,
        error: 'Form syntax: form <name> charter="purpose of the organization"',
      };
    }
    const name = cm.name;
    const charter = cm.charter;
    if (!name || !charter) {
      return { ok: false, error: "Organization name and charter are required." };
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "ORG_CREATE", name, charter },
      },
      display: `You form ${name}.`,
    };
  }
  if (v === "agree") {
    return parseAgreementFormLine(parts, ctx);
  }
  if (v === "terminate" || v === "end") {
    if (parts[0]?.toLowerCase() === "agreement") parts.shift();
    return parseAgreementTerminateLine(parts);
  }
  if (v === "access") {
    return parseAccessPolicyLine(parts, ctx);
  }
  if (v === "focus") {
    const raw = parts[0] || "clear";
    const track = parseFocusTrack(raw);
    if (!track) {
      return { ok: false, error: "Focus: explorer, surveyor, broker, engineer, or clear.", code: "INVALID_REQUEST" };
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "FOCUS", track: track === "clear" ? undefined : track, clear: track === "clear" },
      },
      display: track === "clear" ? "You clear your focus." : `You focus on ${track}.`,
    };
  }

  // invite <player> to <org> role=<role>
  if (v === "invite") {
    const rest = parts.join(" ");
    const m = rest.match(/^(\S+)\s+to\s+(\S+)(?:\s+role=(\S+))?\s*$/i);
    if (!m) {
      return { ok: false, error: "Invite syntax: invite <player> to <org> role=member" };
    }
    let agent_id = m[1];
    if (ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(m[1], ctx.players, ctx.selfId);
      if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
      agent_id = r.player_id;
    }
    const role = assignedOrgRole(m[3] || "member");
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "ORG_MEMBER_ADD",
          org_id: m[2],
          agent_id,
          role,
        },
      },
      display: `You invite ${m[1]} to ${m[2]}.`,
    };
  }

  // leave world (lifecycle) vs leave <org>
  if (v === "leave" || v === "exit") {
    const org_id = parts[0];
    if (!org_id || /^(world|chamber)$/i.test(org_id)) {
      return {
        ok: true,
        action: { verb: "LEAVE_WORLD", arguments: { reason: "VOLUNTARY" } },
        display: "You leave the world.",
      };
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "ORG_MEMBER_REMOVE",
          org_id,
          agent_id: ctx.selfId || "",
          reason: "SELF_LEAVE",
        },
      },
      display: `You leave ${org_id}.`,
    };
  }

  // remove <player> from <org> reason="..."
  if (v === "remove") {
    const rest = parts.join(" ");
    const m = rest.match(/^(\S+)\s+from\s+(\S+)(?:\s+reason=["'](.+)["'])?\s*$/i);
    if (!m) {
      return {
        ok: false,
        error: 'Remove syntax: remove <player> from <org> reason="cause"',
      };
    }
    let agent_id = m[1];
    if (ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(m[1], ctx.players, ctx.selfId);
      if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
      agent_id = r.player_id;
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "ORG_MEMBER_REMOVE",
          org_id: m[2],
          agent_id,
          reason: m[3] || "REMOVED",
        },
      },
      display: `You remove ${m[1]} from ${m[2]}.`,
    };
  }

  // RFC-0023: office create/assign/vacate/retire — not listed in Chamber help.
  if (v === "office") {
    const sub = (parts[0] || "").toLowerCase();
    const rest = parts.slice(1).join(" ");
    if (sub === "create") {
      const nameM = rest.match(/name=["']([^"']+)["']/i);
      const profileM = rest.match(/\bprofile=(\S+)/i);
      const objectSetM = rest.match(/\b(?:object_set|scope)=(\S+)/i);
      const precedenceM = rest.match(/\b(?:office_precedence|precedence)=(\S+)/i);
      const requiresM = rest.match(/\brequires(?:_track)?=(\S+)/i);
      const org_id = rest
        .replace(/name=["'][^"']+["']/i, "")
        .replace(/\bprofile=\S+/i, "")
        .replace(/\b(?:object_set|scope)=\S+/i, "")
        .replace(/\b(?:office_precedence|precedence)=\S+/i, "")
        .replace(/\brequires(?:_track)?=\S+/i, "")
        .trim();
      const display_name = nameM?.[1]?.trim() || "";
      const profile = parseOfficeProfile(profileM?.[1]);
      if (!org_id || !display_name || !profile) {
        return {
          ok: false,
          error:
            'Office syntax: office create <org> name="Treasurer" profile=PUBLISH_NOTICE [object_set=id,id] [precedence=append|lead]',
        };
      }
      const object_set = sanitizeIdList(
        (objectSetM?.[1] || "").split(",").map((s) => s.trim()).filter(Boolean),
      );
      const precRaw = (precedenceM?.[1] || "").trim();
      const office_precedence = sanitizePrecedence(
        precRaw === "append" || precRaw === "lead"
          ? precRaw
          : precRaw
            ? precRaw.split(",").map((s) => s.trim()).filter(Boolean)
            : undefined,
      );
      const requires_track = parseRequiresTrack(requiresM?.[1]);
      if (requiresM?.[1] && requires_track === null) {
        return { ok: false, error: "requires=engineer or requires=broker", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_CREATE",
            org_id,
            display_name,
            authority_profile: profile,
            ...(object_set ? { object_set } : {}),
            ...(office_precedence ? { office_precedence } : {}),
            ...(requires_track ? { requires_track } : {}),
          },
        },
        display: `You create office ${display_name}.`,
      };
    }
    if (sub === "assign") {
      const replace = /\breplace\b/i.test(rest);
      const cleaned = rest.replace(/\breplace\b/i, "").trim();
      const bits = cleaned.split(/\s+/);
      const office_id = bits[0] || "";
      let agent_id = bits.slice(1).join(" ").trim();
      if (!office_id || !agent_id) {
        return { ok: false, error: "Office syntax: office assign <office_id> <player> [replace]" };
      }
      if (ctx.players && ctx.selfId) {
        const r = resolvePlayerTarget(agent_id, ctx.players, ctx.selfId);
        if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
        agent_id = r.player_id;
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_ASSIGN", office_id, agent_id, replace },
        },
        display: `You assign ${office_id}.`,
      };
    }
    if (sub === "resign" || sub === "vacate") {
      const office_id = rest.trim();
      if (!office_id) return { ok: false, error: "Office syntax: office resign <office_id>" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_VACATE", office_id },
        },
        display: `You vacate ${office_id}.`,
      };
    }
    if (sub === "retire") {
      const office_id = rest.trim();
      if (!office_id) return { ok: false, error: "Office syntax: office retire <office_id>" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_RETIRE", office_id },
        },
        display: `You retire ${office_id}.`,
      };
    }
    return {
      ok: false,
      error:
        'Office syntax: office create <org> name="Treasurer" profile=PUBLISH_NOTICE [object_set=id,id] [precedence=append|lead]',
    };
  }
  if (v === "resign") {
    const office_id = parts.join(" ").trim();
    if (!office_id) return { ok: false, error: "Resign syntax: resign <office_id>" };
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "ORG_OFFICE_VACATE", office_id },
      },
      display: `You resign ${office_id}.`,
    };
  }
  if (v === "notice") {
    const rest = parts.join(" ");
    const quoted = rest.match(/^(\S+)\s+["'](.+)["']\s*$/);
    if (!quoted) {
      return { ok: false, error: 'Notice syntax: notice <org> "text"' };
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "ORG_OFFICE_ACT", org_id: quoted[1], notice: quoted[2] },
      },
      display: `You post a notice to ${quoted[1]}.`,
    };
  }
  if (v === "emergency") {
    const sub = (parts[0] || "").toLowerCase();
    if (sub === "activate") {
      const org_id = parts[1];
      const template_id = parts[2];
      const target_ref = parts[3];
      if (!org_id || !template_id || !target_ref) {
        return { ok: false, error: "Emergency syntax: emergency activate <org> <template> <target>" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_EMERGENCY_ACTIVATE",
            org_id,
            template_id,
            target_ref,
            agent_id: parts[4],
          },
        },
        display: `You declare an emergency for ${org_id}.`,
      };
    }
    if (sub === "define") {
      const org_id = parts[1];
      const capRaw = String(parts[2] || "REPAIR").toUpperCase();
      if (!org_id || (capRaw !== "REPAIR" && capRaw !== "TRADE")) {
        return { ok: false, error: "Emergency syntax: emergency define <org> <repair|trade> [threshold] [duration]" };
      }
      const threshold = parts[3] && /^\d+$/.test(parts[3]) ? Number(parts[3]) : undefined;
      const duration_cycles = parts[4] && /^\d+$/.test(parts[4]) ? Number(parts[4]) : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_EMERGENCY_DEFINE",
            org_id,
            capability: capRaw as "REPAIR" | "TRADE",
            ...(threshold != null ? { threshold } : {}),
            ...(duration_cycles != null ? { duration_cycles } : {}),
          },
        },
        display: `You define an emergency template for ${org_id}.`,
      };
    }
    if (sub === "revoke") {
      const scope_id = parts[1];
      if (!scope_id) return { ok: false, error: "Emergency syntax: emergency revoke <scope>" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_EMERGENCY_REVOKE", emergency_scope_id: scope_id },
        },
        display: `You revoke ${scope_id}.`,
      };
    }
    return { ok: false, error: "Emergency syntax: emergency activate <org> <template> <target>" };
  }
  if (v === "succession") {
    const sub = (parts[0] || "").toLowerCase();
    if (sub === "rule") {
      const office_id = parts[1];
      const rule_id = parts[2];
      if (!office_id || !rule_id) {
        return { ok: false, error: "Succession rule syntax: succession rule <office> member_order" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_SUCCESSION_RULE", office_id, rule_id },
        },
        display: `You publish succession rule ${rule_id} on ${office_id}.`,
      };
    }
    let office_id: string | undefined;
    let emergency_scope_id: string | undefined;
    let names: string[] = [];
    if (sub === "scope") {
      emergency_scope_id = parts[1];
      names = parts.slice(2);
    } else {
      office_id = parts[0];
      names = parts.slice(1);
    }
    if ((!office_id && !emergency_scope_id) || !names.length) {
      return {
        ok: false,
        error: "Succession syntax: succession <office> <player> [player2]",
      };
    }
    if (names.length > 2) {
      return { ok: false, error: "At most two designated successors.", code: "FORBIDDEN" };
    }
    const successors: string[] = [];
    for (const raw of names) {
      let id = raw;
      if (ctx.players && ctx.selfId) {
        const r = resolvePlayerTarget(raw, ctx.players, ctx.selfId);
        if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
        id = r.player_id;
      }
      if (id && !successors.includes(id)) successors.push(id);
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "ORG_SUCCESSION_DESIGNATE",
          office_id,
          emergency_scope_id,
          successors,
        },
      },
      display: "You designate a successor.",
    };
  }
  // consent <office> <player> — GC4-S5, not listed in Chamber help
  if (v === "consent") {
    const office_id = parts[0] || "";
    let agent_id = parts.slice(1).join(" ").trim();
    if (!office_id || !agent_id) {
      return { ok: false, error: "Consent syntax: consent <office_id> <player>" };
    }
    if (ctx.players && ctx.selfId) {
      const r = resolvePlayerTarget(agent_id, ctx.players, ctx.selfId);
      if (!r.ok) return { ok: false, error: r.message, code: r.code, choices: r.choices };
      agent_id = r.player_id;
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "ORG_SUCCESSION_CONSENT", office_id, agent_id },
      },
      display: "You consent.",
    };
  }

  // RFC-0024: reconstruct / revise — not listed in Chamber help.
  if (v === "reconstruct" || v === "assemble") {
    const rest = parts.join(" ");
    // Publication addresses a retained record, never the subject/claim creation path.
    const publication = rest.match(/^publish\s+(\S+)\s+public$/i);
    if (publication) {
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT_PUBLISH",
            reconstruction_id: publication[1],
            visibility: "PUBLIC",
          },
        },
        display: `You publish reconstruction ${publication[1]}.`,
      };
    }
    const quoted = rest.match(/["'](.+)["']/);
    const claim = quoted?.[1]?.trim() || "";
    const visM = rest.match(/\b(public|private|institutional)\b/i);
    const evM = rest.match(/\bevidence=([a-z,_-]+)/i);
    const orgM = rest.match(/\borg=(\S+)/i);
    const before = rest
      .replace(/["'](.+)["']/, "")
      .replace(/\bevidence=\S+/i, "")
      .replace(/\borg=\S+/i, "")
      .replace(/\b(public|private|institutional)\b/i, "")
      .trim();
    if (!before || !claim) {
      return {
        ok: false,
        error: 'Reconstruct syntax: reconstruct <subject> "account" evidence=archive,inspect [private|public]',
      };
    }
    const evidence = (evM?.[1] || "archive,inspect")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "RECONSTRUCT",
          subject_ref: before,
          claim,
          evidence,
          visibility: parseVisibility(visM?.[1]),
          org_id: orgM?.[1],
        },
      },
      display: `You record a reconstruction of ${before}.`,
    };
  }
  if (v === "revise") {
    const rest = parts.join(" ");
    const quoted = rest.match(/["'](.+)["']/);
    const claim = quoted?.[1]?.trim() || "";
    const reconstruction_id = rest.replace(/["'](.+)["']/, "").trim();
    if (!reconstruction_id || !claim) {
      return { ok: false, error: 'Revise syntax: revise <reconstruction_id> "account"' };
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "RECONSTRUCT_SUPERSEDE", reconstruction_id, claim },
      },
      display: `You revise ${reconstruction_id}.`,
    };
  }

  // RFC-0020: attest <artifact> subject=<id> claim=DESTROYED|OPERATING
  // Not listed in Chamber help. Do not infer subject/claim from labels.
  if (v === "attest") {
    const rest = parts.join(" ");
    const subjectM = rest.match(/\bsubject=(\S+)/i);
    const claimM = rest.match(/\bclaim=(\S+)/i);
    if (!subjectM && !claimM) {
      return {
        ok: false,
        error: "Attest syntax: attest <artifact> subject=<entity_id> claim=DESTROYED|OPERATING",
      };
    }
    if (!subjectM || !claimM) {
      return { ok: false, error: "Subject and claim must be set together.", code: "FORBIDDEN" };
    }
    const claimRaw = claimM[1].toUpperCase();
    if (claimRaw !== "DESTROYED" && claimRaw !== "OPERATING") {
      return { ok: false, error: "Claim must be DESTROYED or OPERATING.", code: "FORBIDDEN" };
    }
    const before = rest
      .replace(/\bsubject=\S+/i, "")
      .replace(/\bclaim=\S+/i, "")
      .trim();
    if (!before) return { ok: false, error: "Name a visible artifact." };
    let entity_id = before;
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(before, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      entity_id = r.entity.entity_id;
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "ATTEST",
          entity_id,
          subject_entity_id: subjectM[1],
          archive_claim: claimRaw,
        },
      },
      display: `You attest ${entity_id}.`,
    };
  }

  if (isForbiddenContestVerb(v)) {
    return {
      ok: false,
      error: `“${v}” is not a legal verb.`,
      code: "VERB_FORBIDDEN",
    };
  }

  // GC7-S0: contest <form> <target> stake=energy:10,influence:6
  // RFC-0095: listed on help contest.
  if (v === "contest") {
    const rest = parts.join(" ");
    const stakeM = rest.match(/\bstake=([^\s]+)/i);
    if (!stakeM) {
      return { ok: false, error: "Contest syntax: contest <form> <target> stake=energy:10,influence:6" };
    }
    const stake = parseResourceMap(stakeM[1]);
    if (!stake) return { ok: false, error: "Stake must be resource:amount pairs.", code: "INVALID_REQUEST" };
    const beforeStake = rest.slice(0, stakeM.index).trim();
    const forM = beforeStake.match(/^for\s+(\S+)\s+(.+)$/i);
    const acting_for = forM?.[1];
    const bits = (forM ? forM[2] : beforeStake).split(/\s+/).filter(Boolean);
    const form = parseContestForm(bits.shift() || "");
    if (!form) return { ok: false, error: "That contest form is not allowed.", code: "FORM_FORBIDDEN" };
    const targetRaw = bits.join(" ");
    if (!targetRaw) return { ok: false, error: "Name a contest target." };
    const expiresM = rest.match(/\bexpires=(\d+)/i);
    const target = resolveContestTarget(form, targetRaw, ctx);
    if (!target.ok) return { ok: false, error: target.error, code: target.code, choices: target.choices };
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: {
          operation: "CONTEST_DECLARE",
          contest_form: form,
          target: target.target,
          stake,
          expires_cycle: expiresM ? Number(expiresM[1]) : undefined,
          acting_for,
        },
      },
      display: acting_for
        ? `You declare a ${form.replace(/_/g, " ").toLowerCase()} contest for ${acting_for}.`
        : `You declare a ${form.replace(/_/g, " ").toLowerCase()} contest.`,
    };
  }
  if (v === "defend") {
    const rest = parts.join(" ");
    const stakeM = rest.match(/\bstake=([^\s]+)/i);
    const head = (stakeM ? rest.slice(0, stakeM.index) : rest).trim();
    const defendFor = head.match(/^(\S+)\s+for\s+(\S+)$/i);
    const contest_id = defendFor ? defendFor[1] : head.split(/\s+/)[0] || "";
    const acting_for = defendFor?.[2];
    if (!contest_id || !stakeM) {
      return { ok: false, error: "Defend syntax: defend <contest_id> stake=energy:10,influence:6" };
    }
    const stake = parseResourceMap(stakeM[1]);
    if (!stake) return { ok: false, error: "Stake must be resource:amount pairs.", code: "INVALID_REQUEST" };
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "CONTEST_DEFEND", contest_id, stake, acting_for },
      },
      display: acting_for ? `You defend ${contest_id} for ${acting_for}.` : `You defend ${contest_id}.`,
    };
  }
  // RFC-0026: withdraw <contest_id> — not MOVE. RFC-0095 lists it on help contest.
  if (v === "withdraw" || v === "retreat" || v === "disengage") {
    const contest_id = parts.join(" ").trim().split(/\s+/)[0] || "";
    if (!contest_id) {
      return { ok: false, error: "Withdraw syntax: withdraw <contest_id>" };
    }
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "CONTEST_WITHDRAW", contest_id },
      },
      display: `You withdraw from ${contest_id}.`,
    };
  }

  // GC2-S0: construct <class> / build <class> / dismantle <entity>
  // Not listed in Chamber help.
  if (v === "construct" || v === "build") {
    const classRaw = parts.join(" ");
    if (!classRaw) {
      return { ok: false, error: "Name a class: relay, generator, storage_bay, production_node, route_link, workshop, defensive_work, archive_annex." };
    }
    const classId = parseConstructibleClass(classRaw);
    if (!classId) {
      return { ok: false, error: "That class cannot be constructed.", code: "CLASS_FORBIDDEN" };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "CONSTRUCT", class: classId } },
      display: `You construct a ${classId.replace(/_/g, " ")}.`,
    };
  }
  if (v === "dismantle") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Dismantle what? Name visible infrastructure." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "DISMANTLE", entity_id: r.entity.entity_id } },
        display: `You dismantle ${titleCaseLabel(r.entity.label)}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "DISMANTLE", entity_id: raw } },
      display: `You try to dismantle ${raw}.`,
    };
  }
  // upgrade <workshop> — GC2-S5, not listed in Chamber help
  if (v === "upgrade") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Upgrade what? Name a workshop." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "UPGRADE", entity_id: r.entity.entity_id } },
        display: "You upgrade the workshop.",
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "UPGRADE", entity_id: raw } },
      display: "You try to upgrade.",
    };
  }
  // repurpose <workshop> — GC2-S6, not listed in Chamber help
  if (v === "repurpose") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Repurpose what? Name a workshop." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "REPURPOSE", entity_id: r.entity.entity_id } },
        display: "You repurpose the workshop.",
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "REPURPOSE", entity_id: raw } },
      display: "You try to repurpose.",
    };
  }
  // restore <thing> — GC2-S8, not listed in Chamber help
  if (v === "restore") {
    const raw = parts.join(" ").replace(/^["']|["']$/g, "");
    if (!raw) return { ok: false, error: "Restore what? Name an unclaimed structure." };
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "RESTORE", entity_id: r.entity.entity_id } },
        display: "You restore the structure.",
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "RESTORE", entity_id: raw } },
      display: "You try to restore.",
    };
  }
  // vest <thing> to <org> — GC2-S10, not listed in Chamber help
  if (v === "vest") {
    const rest = parts.join(" ");
    const m = splitKeywordTail(rest, ["to", "for"]);
    if (!m) return { ok: false, error: 'Vest syntax: vest <thing> to <org>' };
    const raw = m.left.replace(/^["']|["']$/g, "").trim();
    const org_id = m.right;
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "VEST", entity_id: r.entity.entity_id, org_id } },
        display: `You vest the structure to ${org_id}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "VEST", entity_id: raw, org_id } },
      display: `You try to vest to ${org_id}.`,
    };
  }
  // share <thing> with <player> — GC2-S11, not listed in Chamber help
  if (v === "share") {
    const rest = parts.join(" ");
    const m = splitKeywordTail(rest, ["with"]);
    if (!m) return { ok: false, error: "Share syntax: share <thing> with <player>" };
    const raw = m.left.replace(/^["']|["']$/g, "").trim();
    const who = m.right;
    let player_id = who;
    if (ctx.players && ctx.selfId) {
      const pr = resolvePlayerTarget(who, ctx.players, ctx.selfId);
      if (!pr.ok) return { ok: false, error: pr.message, code: pr.code, choices: pr.choices };
      player_id = pr.player_id;
    }
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "SHARE", entity_id: r.entity.entity_id, player_id } },
        display: `You share the structure with ${who}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "SHARE", entity_id: raw, player_id } },
      display: `You try to share with ${who}.`,
    };
  }
  // connect <link> to <dir|room> — GC2-S12, not listed in Chamber help
  if (v === "connect") {
    const rest = parts.join(" ");
    const m = splitKeywordTail(rest, ["to"]);
    if (!m) return { ok: false, error: "Connect syntax: connect <link> to <dir|room>" };
    const raw = m.left.replace(/^["']|["']$/g, "").trim();
    const dest = m.right;
    if (ctx.entities && ctx.entities.length) {
      const r = resolveVisibleEntity(raw, ctx.entities);
      if (!r.ok) return { ok: false, error: formatAmbiguous(r), code: r.code, choices: r.choices };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "CONNECT", entity_id: r.entity.entity_id, dest } },
        display: `You face the route link toward ${dest}.`,
      };
    }
    return {
      ok: true,
      action: { verb: "BUILD", arguments: { operation: "CONNECT", entity_id: raw, dest } },
      display: `You try to connect toward ${dest}.`,
    };
  }

  // Known but not hosted yet (v0.2 strategic)
  if (v === "agreement") {
    return {
      ok: false,
      error: `“${v}” is a v0.2 strategic action — not available in this stage.`,
      code: "NOT_IMPLEMENTED",
    };
  }

  return {
    ok: false,
    error: unknownCommandHint(v, ctx),
    code: "UNKNOWN_COMMAND",
  };
}

/** Exact input to this invocation; aliases/macros supply their expanded step, not the outer envelope. */
export function parseHumanCommand(
  line: string,
  ctx: Parameters<typeof parseHumanCommandCore>[1] = {},
): HumanParseResult {
  return { ...parseHumanCommandCore(line, ctx), sourceInput: line };
}

function unknownCommandHint(
  verb: string,
  ctx: {
    entities?: EntityRuntime[];
    exits?: Array<{ direction: string }>;
    hintCommands?: () => string[];
  },
): string {
  const hints: string[] = ["help"];
  if (ctx.hintCommands) {
    hints.push(...ctx.hintCommands());
  } else {
    const dir = (ctx.exits || []).map((x) => String(x.direction || "").trim()).find(Boolean);
    if (dir) hints.push(`move ${dir.toLowerCase()}`);
    const lab = (ctx.entities || []).map((e) => e.label).find((s) => String(s || "").trim());
    if (lab) hints.push(`inspect ${lab}`);
  }
  return `Unknown command “${verb}”. Try: ${hints.slice(0, 3).join(" · ")}.`;
}

function formatAmbiguous(r: ResolveResult & { ok: false }): string {
  if (r.code === "AMBIGUOUS_TARGET" && r.choices?.length) {
    const list = `Which one?\n${r.choices.map((c, i) => `${i + 1}. ${c}`).join("\n")}`;
    return r.message.endsWith(MORE_SPECIFIC) ? `${list}\n${MORE_SPECIFIC}` : list;
  }
  return r.message;
}

export type ClarifyPending = {
  fingerprint: string;
  verb: string;
  choices: string[];
  /** Session that was offered the choices; clarification is session-local (Specs MUD-NATIVE…:102, T0.6). */
  session_id?: string;
};

export function observationFingerprint(
  roomId: string,
  entities: Array<{
    entity_id: string;
    label?: string;
    entity_type?: string;
    condition?: number;
    stock_resource?: string;
    stock_amount?: number;
    regen_rate?: number;
    scar?: boolean;
  }>,
  exits: Array<{ direction: string; to_room_id: string; to_room_name?: string; two_way?: boolean }> = [],
  room?: { name?: string; description?: string; harvest_pressure?: number },
  budgets?: Budgets,
): string {
  const visible = entities
    .map((e) => [
      e.entity_id,
      e.label ?? "",
      e.entity_type ?? "",
      e.condition ?? null,
      e.stock_resource ?? "",
      e.stock_amount ?? null,
      isHarvestable(e),
      e.scar === true,
    ] as const)
    .sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const publicRoutes = exits
    .map((e) => [e.direction, e.to_room_id, e.to_room_name ?? "", e.two_way === true] as const)
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const location = room
    ? [roomId, room.name ?? "", room.description ?? "", room.harvest_pressure ?? 0, visible, publicRoutes]
    : [roomId, visible, publicRoutes];
  return JSON.stringify(budgets
    ? [...location, [budgets.attention, budgets.compute, budgets.energy, budgets.influence, budgets.storage]]
    : location);
}

/** Numeric or unique visible label. Returns the chosen label, or null if this line is not a pick. */
export function matchClarifyPick(line: string, pending?: ClarifyPending | null): string | null {
  if (!pending?.choices.length) return null;
  const t = String(line || "").trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    if (n >= 1 && n <= pending.choices.length) return pending.choices[n - 1];
    return null;
  }
  const key = normalizeKey(t);
  if (!key) return null;
  const exact = pending.choices.filter((c) => normalizeKey(c) === key);
  if (exact.length === 1) return exact[0];
  const prefixed = pending.choices.filter((c) => normalizeKey(c).startsWith(key));
  if (prefixed.length === 1) return prefixed[0];
  return null;
}

/** Map agent/structured envelope to canonical action. */
export function normalizeStructuredCommand(
  command: string,
  args: Record<string, unknown> = {},
): ParseResult {
  if (typeof command !== "string" || !command.trim() || command.length > MAX_STRUCTURED_COMMAND_LENGTH || ASCII_CONTROL_RE.test(command)) {
    return { ok: false, error: "Invalid command name.", code: "INVALID_REQUEST" };
  }
  if (hasPrototypePollutionKey(args)) {
    return { ok: false, error: "prototype-pollution keys are not accepted", code: "INVALID_REQUEST" };
  }
  const cmd = command.toUpperCase();
  if (cmd === "LOOK" || cmd === "WAIT" || cmd === "OBSERVE" || cmd === "ENTER_WORLD" || cmd === "JOIN") {
    const verb = cmd === "JOIN" ? "ENTER_WORLD" : (cmd as "LOOK" | "WAIT" | "OBSERVE" | "ENTER_WORLD");
    return { ok: true, action: { verb, arguments: {} }, display: verb };
  }
  if (cmd === "LEAVE_WORLD") {
    return {
      ok: true,
      action: { verb: "LEAVE_WORLD", arguments: { reason: String(args.reason || "VOLUNTARY") } },
      display: "LEAVE_WORLD",
    };
  }
  if (cmd === "MOVE") {
    const raw = String(args.direction || args.exit_id || args.target_id || "").toLowerCase();
    if (!raw) return { ok: false, error: "direction required", code: "INVALID_REQUEST" };
    const direction = canonicalizeDirection(raw) || raw;
    return { ok: true, action: { verb: "MOVE", arguments: { direction } }, display: `MOVE ${direction}` };
  }
  if (cmd === "INSPECT") {
    const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
    if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
    return { ok: true, action: { verb: "INSPECT", arguments: { entity_id } }, display: `INSPECT ${entity_id}` };
  }
  if (cmd === "MESSAGE") {
    const rawSurface = String(args.surface || "").toUpperCase();
    const surface =
      rawSurface === "BOARD" ||
      rawSurface === "SHOUT" ||
      rawSurface === "NOTICE" ||
      rawSurface === "CHANNEL" ||
      rawSurface === "TRADE_NOTICE"
        ? rawSurface
        : undefined;
    const recipient_id = String(args.recipient_id || args.target_id || args.target || "").trim();
    const text = String(args.text || "").trim();
    const parent_claim_id = args.parent_claim_id ? String(args.parent_claim_id) : undefined;
    const subject_ref = args.subject_ref ? String(args.subject_ref) : undefined;
    const as_claim = Boolean(args.as_claim || parent_claim_id || subject_ref);
    if (
      surface === "BOARD" ||
      surface === "SHOUT" ||
      surface === "NOTICE" ||
      surface === "CHANNEL" ||
      surface === "TRADE_NOTICE"
    ) {
      if (!text) return { ok: false, error: "text required", code: "INVALID_REQUEST" };
      if (surface === "NOTICE" || surface === "CHANNEL") {
        const org_id = String(args.org_id || "").trim() || undefined;
        if (surface === "CHANNEL" && !org_id) {
          return { ok: false, error: "org_id required", code: "INVALID_REQUEST" };
        }
        return {
          ok: true,
          action: { verb: "MESSAGE", arguments: { surface, text, org_id } },
          display: `MESSAGE ${surface}`,
        };
      }
      return {
        ok: true,
        action: { verb: "MESSAGE", arguments: { surface, text } },
        display: `MESSAGE ${surface}`,
      };
    }
    if (!recipient_id || (!text && !parent_claim_id)) {
      return { ok: false, error: "recipient_id and text required", code: "INVALID_REQUEST" };
    }
    const sig = signalFromArgs(args);
    if (!sig.ok) return sig;
    return {
      ok: true,
      action: {
        verb: "MESSAGE",
        arguments: {
          recipient_id,
          text: text || parent_claim_id || "",
          as_claim,
          parent_claim_id,
          subject_ref,
          ...(sig.signal ? { signal: sig.signal } : {}),
        },
      },
      display: `MESSAGE ${recipient_id}`,
    };
  }
  if (cmd === "TRADE") {
    const phaseRaw = String(args.phase || "propose").toLowerCase();
    const validPhases = new Set([
      "propose",
      "accept",
      "reject",
      "cancel",
      "stock",
      "withdraw",
      "list",
      "unlist",
      "fulfill",
    ]);
    if (!validPhases.has(phaseRaw)) {
      return { ok: false, error: `unsupported trade phase ${phaseRaw}`, code: "INVALID_REQUEST" };
    }
    const phase = phaseRaw as
      | "propose"
      | "accept"
      | "reject"
      | "cancel"
      | "stock"
      | "withdraw"
      | "list"
      | "unlist"
      | "fulfill";
    const counterparty_id = String(
      args.counterparty_id || args.counterparty || args.target || "",
    ).trim();
    const offeredRaw =
      (args.offered as Record<string, number> | undefined) ||
      (args.offer as Record<string, number> | undefined);
    const requestedRaw =
      (args.requested as Record<string, number> | undefined) ||
      (args.want as Record<string, number> | undefined) ||
      (args.wants as Record<string, number> | undefined);
    const sig = signalFromArgs(args);
    if (!sig.ok) return sig;
    const lkRaw = args.listing_kind ? String(args.listing_kind).trim().toUpperCase() : "";
    const listing_kind =
      lkRaw === "SELL_OFFER" || lkRaw === "BUY_ORDER" || lkRaw === "CORE_SWAP"
        ? (lkRaw as "SELL_OFFER" | "BUY_ORDER" | "CORE_SWAP")
        : undefined;
    return {
      ok: true,
      action: {
        verb: "TRADE",
        arguments: {
          phase,
          counterparty_id: counterparty_id || undefined,
          offered: offeredRaw || undefined,
          requested: requestedRaw || undefined,
          trade_id: args.trade_id ? String(args.trade_id) : undefined,
          expires_cycle: args.expires_cycle != null ? Number(args.expires_cycle) : undefined,
          reason: args.reason ? String(args.reason) : undefined,
          acting_for: args.acting_for ? String(args.acting_for) : undefined,
          office_id: args.office_id ? String(args.office_id) : undefined,
          emergency_scope_id: args.emergency_scope_id ? String(args.emergency_scope_id) : undefined,
          stall_id: args.stall_id ? String(args.stall_id).trim() : undefined,
          listing_id: args.listing_id ? String(args.listing_id).trim() : undefined,
          listing_kind,
          asset: args.asset,
          offer_asset: args.offer_asset,
          ask_asset: args.ask_asset,
          max_fills: args.max_fills != null ? Number(args.max_fills) : undefined,
          swap_id: args.swap_id ? String(args.swap_id).trim() : undefined,
          ...(sig.signal ? { signal: sig.signal } : {}),
        },
      },
      display: `TRADE ${phase}`,
    };
  }
  if (cmd === "COMMIT") {
    const operation = String(args.operation || "").toUpperCase();
    if (operation === "SUPPLY") {
      const player_id = String(args.player_id || args.agent_id || args.target_id || "").trim();
      const resource = String(args.resource || "").toLowerCase();
      const amount = Number(args.amount);
      if (!player_id) return { ok: false, error: "player_id required", code: "INVALID_REQUEST" };
      if (resource !== "energy" && resource !== "storage") {
        return { ok: false, error: "resource must be energy or storage", code: "INVALID_REQUEST" };
      }
      if (!Number.isInteger(amount) || amount < 1 || amount > SUPPLY_MAX) {
        return { ok: false, error: `amount must be 1..${SUPPLY_MAX}`, code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "SUPPLY",
            player_id,
            resource,
            amount,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
          },
        },
        display: `SUPPLY ${amount} ${resource} to ${player_id}`,
      };
    }
    if (operation === "RECHARGE") {
      const entity_id = String(args.entity_id || args.item_id || args.target_id || args.target || "").trim();
      const item_id = args.item_id ? String(args.item_id).trim() : undefined;
      if (!entity_id) return { ok: false, error: "entity_id or item_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "RECHARGE", entity_id, ...(item_id ? { item_id } : {}) } },
        display: `RECHARGE ${entity_id}`,
      };
    }
    if (operation === "CRAFT") {
      const rawRecipe = String(args.recipe_id || args.archetype || args.item || args.target_id || "").trim();
      const arch = parseItemArchetype(rawRecipe);
      if (!arch) return { ok: false, error: "valid recipe_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CRAFT",
            recipe_id: arch,
            ...(args.prefer_refined === true ? { prefer_refined: true } : {}),
            ...(args.grade ? { grade: parseLotGrade(args.grade) || undefined } : {}),
          },
        },
        display: `CRAFT ${arch}`,
      };
    }
    if (operation === "REFINE") {
      const mat = parseMaterialArchetype(args.material || args.archetype || args.target_id);
      if (!mat) return { ok: false, error: "valid material required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "REFINE", material: mat } },
        display: `REFINE ${mat}`,
      };
    }
    if (operation === "EQUIP" || operation === "UNEQUIP" || operation === "USE_ITEM" || operation === "SCRAP_ITEM") {
      const item_id = String(args.item_id || args.entity_id || args.target_id || args.target || "").trim();
      const slotRaw = args.slot ? String(args.slot).trim().toUpperCase() : "";
      const slot =
        slotRaw === "TOOL_SLOT" || slotRaw === "WEAPON_SLOT" || slotRaw === "RIG_SLOT"
          ? (slotRaw as EquipSlot)
          : undefined;
      if (!item_id && !(operation === "UNEQUIP" && slot)) {
        return { ok: false, error: "item_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation,
            ...(item_id ? { item_id, entity_id: item_id } : {}),
            ...(slot ? { slot } : {}),
            ...(args.scar_id ? { scar_id: String(args.scar_id).trim() } : {}),
          },
        },
        display: `${operation} ${item_id || slot}`,
      };
    }
    if (operation === "COMMEMORATE") {
      const ref = String(args.attractor_id || args.scar_id || args.target_id || args.target || "").trim();
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "COMMEMORATE",
            ...(args.attractor_id ? { attractor_id: String(args.attractor_id) } : {}),
            ...(args.scar_id ? { scar_id: String(args.scar_id) } : {}),
            ...(ref && !args.attractor_id && !args.scar_id ? { scar_id: ref } : {}),
          },
        },
        display: ref ? `COMMEMORATE ${ref}` : "COMMEMORATE",
      };
    }
    if (operation === "REMEDIATE") {
      const scar_id = String(args.scar_id || args.target_id || args.target || "").trim();
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "REMEDIATE", ...(scar_id ? { scar_id } : {}) },
        },
        display: scar_id ? `REMEDIATE ${scar_id}` : "REMEDIATE",
      };
    }
    if (operation === "CONVERT") {
      const modeRaw = String(args.convert_mode || args.mode || args.target || "").trim().toLowerCase();
      if (modeRaw !== "power" && modeRaw !== "compute") {
        return { ok: false, error: "convert_mode must be power or compute", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "CONVERT", convert_mode: modeRaw } },
        display: `CONVERT ${modeRaw}`,
      };
    }
    if (operation === "INVESTIGATE") {
      const residue_id = args.residue_id || args.target_id || args.entity_id
        ? String(args.residue_id || args.target_id || args.entity_id).trim()
        : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "INVESTIGATE", ...(residue_id ? { residue_id, entity_id: residue_id } : {}) },
        },
        display: residue_id ? `INVESTIGATE ${residue_id}` : "INVESTIGATE",
      };
    }
    if (operation === "SANCTION") {
      const detection_id = String(args.detection_id || args.target_id || args.target || "").trim();
      if (!detection_id) return { ok: false, error: "detection_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "SANCTION",
            detection_id,
            ...(args.org_id ? { org_id: String(args.org_id).trim() } : {}),
            ...(args.office_id ? { office_id: String(args.office_id).trim() } : {}),
          },
        },
        display: `SANCTION ${detection_id}`,
      };
    }
    if (operation === "ASSIGN_STEWARD") {
      const entity_id = String(args.entity_id || args.item_id || args.target_id || "").trim();
      const steward_id = args.steward_id ? String(args.steward_id).trim() : undefined;
      const steward_office_id = args.steward_office_id ? String(args.steward_office_id).trim() : undefined;
      if (!entity_id || (!steward_id && !steward_office_id)) {
        return { ok: false, error: "entity_id and steward_id or steward_office_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ASSIGN_STEWARD",
            entity_id,
            ...(steward_id ? { steward_id } : {}),
            ...(steward_office_id ? { steward_office_id } : {}),
            ...(args.org_id ? { org_id: String(args.org_id).trim() } : {}),
            ...(args.office_id ? { office_id: String(args.office_id).trim() } : {}),
          },
        },
        display: `ASSIGN_STEWARD ${entity_id}`,
      };
    }
    if (operation === "ORG_JOIN") {
      const org_id = String(args.org_id || args.target_id || args.target || "").trim();
      if (!org_id) return { ok: false, error: "org_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "ORG_JOIN", org_id } },
        display: `ORG_JOIN ${org_id}`,
      };
    }
    if (operation === "CONTRACT_POST") {
      const org_id = String(args.org_id || "").trim();
      const contract_kind = String(args.contract_kind || args.kind || "").trim();
      if (!org_id || !contract_kind) {
        return { ok: false, error: "org_id and contract_kind required", code: "INVALID_REQUEST" };
      }
      const resRaw = String(args.reward_resource || args.resource || "storage").toLowerCase();
      const reward_resource =
        resRaw === "influence" ? "influence" : resRaw === "energy" ? "energy" : "storage";
      const target_material = args.target_material ? parseMaterialArchetype(args.target_material) || undefined : undefined;
      const target_item_archetype = args.target_item_archetype ? String(args.target_item_archetype).trim() : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTRACT_POST",
            org_id,
            contract_kind,
            entity_id: args.entity_id || args.target_id ? String(args.entity_id || args.target_id) : undefined,
            target_condition: args.target_condition != null ? Number(args.target_condition) : undefined,
            target_count: args.target_count != null ? Number(args.target_count) : undefined,
            ...(target_material ? { target_material } : {}),
            ...(target_item_archetype ? { target_item_archetype } : {}),
            reward_resource,
            reward_amount: args.reward_amount != null ? Number(args.reward_amount) : 2,
          },
        },
        display: `CONTRACT_POST ${contract_kind}`,
      };
    }
    if (operation === "CONTRACT_FULFILL") {
      const contract_id = String(args.contract_id || args.target_id || args.target || "").trim();
      if (!contract_id) return { ok: false, error: "contract_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "CONTRACT_FULFILL", contract_id } },
        display: `CONTRACT_FULFILL ${contract_id}`,
      };
    }
    if (operation === "REPAIR" || operation === "HARVEST") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      const extent =
        operation === "REPAIR" && String(args.extent || "").toLowerCase() === "overhaul" ? "overhaul" : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: operation as "REPAIR" | "HARVEST",
            entity_id,
            amount: args.amount != null ? Number(args.amount) : undefined,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
            emergency_scope_id: args.emergency_scope_id ? String(args.emergency_scope_id) : undefined,
            extent,
          },
        },
        display: extent ? `${operation} ${entity_id} overhaul` : `${operation} ${entity_id}`,
      };
    }
    if (operation === "ORG_CREATE") {
      const name = String(args.name || "").trim();
      const charter = String(args.charter || "").trim();
      if (!name || !charter) {
        return { ok: false, error: "name and charter required", code: "INVALID_REQUEST" };
      }
      const sig = signalFromArgs(args);
      if (!sig.ok) return sig;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_CREATE",
            name,
            charter,
            org_id: args.org_id ? String(args.org_id) : undefined,
            initial_members: Array.isArray(args.initial_members)
              ? (args.initial_members as OrgMember[])
              : undefined,
            ...(sig.signal ? { signal: sig.signal } : {}),
          },
        },
        display: "COMMIT.ORG_CREATE",
      };
    }
    if (operation === "ORG_MEMBER_ADD") {
      const org_id = String(args.org_id || "").trim();
      const agent_id = String(args.agent_id || args.player_id || "").trim();
      if (!org_id || !agent_id) {
        return { ok: false, error: "org_id and agent_id required", code: "INVALID_REQUEST" };
      }
      const role = assignedOrgRole(String(args.role || "member"));
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_MEMBER_ADD", org_id, agent_id, role },
        },
        display: "COMMIT.ORG_MEMBER_ADD",
      };
    }
    if (operation === "CONTEST_DECLARE") {
      const form = parseContestForm(String(args.contest_form || args.form || ""));
      if (!form) {
        return { ok: false, error: "contest_form must be one of the four closed forms", code: "FORM_FORBIDDEN" };
      }
      const stake = (args.stake as Record<string, number>) || undefined;
      if (!stake) return { ok: false, error: "stake required", code: "INVALID_REQUEST" };
      const target = args.target as ContestTarget | undefined;
      if (!target || typeof target !== "object" || !("kind" in target)) {
        return { ok: false, error: "target required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTEST_DECLARE",
            contest_form: form,
            target,
            stake,
            expires_cycle: args.expires_cycle != null ? Number(args.expires_cycle) : undefined,
            seed_stream_id: args.seed_stream_id ? String(args.seed_stream_id) : undefined,
            defender_id: args.defender_id ? String(args.defender_id) : undefined,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
          },
        },
        display: `COMMIT.CONTEST_DECLARE ${form}`,
      };
    }
    if (operation === "CONTEST_DEFEND") {
      const contest_id = String(args.contest_id || "").trim();
      const stake = (args.stake as Record<string, number>) || undefined;
      if (!contest_id || !stake) {
        return { ok: false, error: "contest_id and stake required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "CONTEST_DEFEND",
            contest_id,
            stake,
            acting_for: args.acting_for ? String(args.acting_for) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
          },
        },
        display: `COMMIT.CONTEST_DEFEND ${contest_id}`,
      };
    }
    if (operation === "CONTEST_WITHDRAW") {
      const contest_id = String(args.contest_id || "").trim();
      if (!contest_id) return { ok: false, error: "contest_id required", code: "INVALID_REQUEST" };
      const expectedRaw = args.expected_status ? String(args.expected_status).toUpperCase() : "";
      const expected_status =
        expectedRaw === "OPEN" || expectedRaw === "CLOSED" ? (expectedRaw as "OPEN" | "CLOSED") : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "CONTEST_WITHDRAW", contest_id, expected_status },
        },
        display: `COMMIT.CONTEST_WITHDRAW ${contest_id}`,
      };
    }
    if (operation === "ATTEST") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const subject_entity_id = String(args.subject_entity_id || args.subject_id || args.subject || "").trim();
      const claimRaw = String(args.archive_claim || args.claim || "").toUpperCase();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      if (!subject_entity_id || (claimRaw !== "DESTROYED" && claimRaw !== "OPERATING")) {
        return { ok: false, error: "subject_entity_id and claim must be set together", code: "FORBIDDEN" };
      }
      const sig = signalFromArgs(args);
      if (!sig.ok) return sig;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ATTEST",
            entity_id,
            subject_entity_id,
            archive_claim: claimRaw as "DESTROYED" | "OPERATING",
            ...(sig.signal ? { signal: sig.signal } : {}),
          },
        },
        display: `COMMIT.ATTEST ${entity_id}`,
      };
    }
    if (operation === "AGREEMENT_FORM") {
      const typ = parseAgreementType(String(args.agreement_type || args.type || "TRADE"));
      if (!typ) {
        return { ok: false, error: "That agreement type is not allowed.", code: "FORM_FORBIDDEN" };
      }
      const rawParties = Array.isArray(args.party_ids)
        ? args.party_ids.map((p) => String(p || "").trim()).filter(Boolean)
        : [];
      const other = String(args.counterparty_id || args.player_id || args.agent_id || "").trim();
      const party_ids = rawParties.length ? rawParties : other ? [other] : [];
      if (!party_ids.length) {
        return { ok: false, error: "party_ids required", code: "INVALID_REQUEST" };
      }
      const rawExpires = args.expires_cycle !== undefined ? Number(args.expires_cycle) : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "AGREEMENT_FORM",
            agreement_type: typ,
            party_ids,
            ...(args.terms !== undefined ? { terms: args.terms as AgreementTerms } : {}),
            ...(rawExpires !== undefined ? { expires_cycle: rawExpires } : {}),
          },
        },
        display: `COMMIT.AGREEMENT_FORM ${typ}`,
      };
    }
    if (operation === "AGREEMENT_TERMINATE") {
      const agreement_id = String(args.agreement_id || args.id || "").trim();
      const reason = parseAgreementReason(String(args.reason || ""));
      if (!agreement_id) return { ok: false, error: "agreement_id required", code: "INVALID_REQUEST" };
      if (!reason) return { ok: false, error: "reason must be a catalog terminate reason", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "AGREEMENT_TERMINATE", agreement_id, reason },
        },
        display: `COMMIT.AGREEMENT_TERMINATE ${agreement_id}`,
      };
    }
    if (operation === "FOCUS") {
      const track = parseFocusTrack(args.clear === true ? "clear" : String(args.track || ""));
      if (!track) {
        return { ok: false, error: "Focus: explorer, surveyor, broker, engineer, or clear.", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "FOCUS", track: track === "clear" ? undefined : track, clear: track === "clear" },
        },
        display: track === "clear" ? "COMMIT.FOCUS clear" : `COMMIT.FOCUS ${track}`,
      };
    }
    if (operation === "ACCESS_POLICY") {
      const mode = parseAccessMode(String(args.mode || ""));
      const scopeHint = String(args.scope || args.direction || args.target || "").trim();
      const scope = parseAccessScope(String(args.scope || "")) || (parseAccessScope(scopeHint) === "ROOM" ? "ROOM" : "EXIT");
      const direction = String(args.direction || args.exit_id || (scope === "EXIT" ? args.target : "") || "").trim();
      if (!mode) return { ok: false, error: "mode must be DENY, CLEAR, or ALLOW_ONLY", code: "FORM_FORBIDDEN" };
      if (scope === "EXIT" && !direction) return { ok: false, error: "Name the exit.", code: "INVALID_REQUEST" };
      const applies_to = String(args.applies_to || (mode === "ALLOW_ONLY" ? "" : "*")).trim();
      if (mode === "ALLOW_ONLY" && (!applies_to || applies_to === "*")) {
        return { ok: false, error: "ALLOW_ONLY requires applies_to=<player>.", code: "INVALID_REQUEST" };
      }
      const acting_for = args.acting_for ? String(args.acting_for) : undefined;
      const expires_cycle =
        args.expires_cycle != null && Number.isFinite(Number(args.expires_cycle))
          ? Number(args.expires_cycle)
          : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ACCESS_POLICY",
            scope,
            mode,
            applies_to,
            acting_for,
            expires_cycle,
            direction: scope === "EXIT" ? direction.toLowerCase() : undefined,
          },
        },
        display: `COMMIT.ACCESS_POLICY ${mode} ${scope === "ROOM" ? "ROOM" : direction}`,
      };
    }
    if (operation === "ORG_OFFICE_CREATE") {
      const org_id = String(args.org_id || "").trim();
      const display_name = String(args.display_name || args.name || "").trim();
      const profile = parseOfficeProfile(String(args.authority_profile || args.profile || ""));
      if (!org_id || !display_name || !profile) {
        return { ok: false, error: "org_id, display_name, and profile required", code: "INVALID_REQUEST" };
      }
      const requires_track = parseRequiresTrack(args.requires_track);
      if (args.requires_track && requires_track === null) {
        return { ok: false, error: "requires_track must be engineer or broker", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_CREATE",
            org_id,
            display_name,
            authority_profile: profile,
            object_set: sanitizeIdList(args.object_set),
            office_precedence: sanitizePrecedence(args.office_precedence),
            ...(requires_track ? { requires_track } : {}),
          },
        },
        display: `COMMIT.ORG_OFFICE_CREATE ${display_name}`,
      };
    }
    if (operation === "ORG_OFFICE_ASSIGN") {
      const office_id = String(args.office_id || "").trim();
      const agent_id = String(args.agent_id || args.player_id || "").trim();
      if (!office_id || !agent_id) {
        return { ok: false, error: "office_id and agent_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_ASSIGN",
            office_id,
            agent_id,
            replace: Boolean(args.replace),
          },
        },
        display: `COMMIT.ORG_OFFICE_ASSIGN ${office_id}`,
      };
    }
    if (operation === "ORG_OFFICE_VACATE") {
      const office_id = String(args.office_id || "").trim();
      if (!office_id) return { ok: false, error: "office_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_VACATE", office_id },
        },
        display: `COMMIT.ORG_OFFICE_VACATE ${office_id}`,
      };
    }
    if (operation === "ORG_OFFICE_RETIRE") {
      const office_id = String(args.office_id || "").trim();
      if (!office_id) return { ok: false, error: "office_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_OFFICE_RETIRE", office_id },
        },
        display: `COMMIT.ORG_OFFICE_RETIRE ${office_id}`,
      };
    }
    if (operation === "ORG_OFFICE_ACT") {
      const org_id = String(args.org_id || "").trim();
      const office_id = String(args.office_id || "").trim();
      const notice = args.notice != null ? String(args.notice) : undefined;
      if (!org_id && !office_id) {
        return { ok: false, error: "org_id or office_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_OFFICE_ACT",
            org_id: org_id || undefined,
            office_id: office_id || undefined,
            notice,
            // GC4-S8 sub-modes ride the existing operation; no new verb.
            ...(args.governance_rule ? { governance_rule: args.governance_rule } : {}),
            ...(args.rule_decision ? { rule_decision: args.rule_decision as never } : {}),
          },
        },
        display: "COMMIT.ORG_OFFICE_ACT",
      };
    }
    if (operation === "ORG_EMERGENCY_ACTIVATE") {
      const org_id = String(args.org_id || "").trim();
      const template_id = String(args.template_id || "").trim();
      const target_ref = String(args.target_ref || args.entity_id || "").trim();
      if (!org_id || !template_id || !target_ref) {
        return { ok: false, error: "org_id, template_id, and target_ref required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_EMERGENCY_ACTIVATE",
            org_id,
            template_id,
            target_ref,
            agent_id: args.agent_id ? String(args.agent_id) : undefined,
            office_id: args.office_id ? String(args.office_id) : undefined,
            reason: args.reason ? String(args.reason) : undefined,
          },
        },
        display: `COMMIT.ORG_EMERGENCY_ACTIVATE ${template_id}`,
      };
    }
    if (operation === "ORG_EMERGENCY_REVOKE") {
      const emergency_scope_id = String(args.emergency_scope_id || args.scope_id || "").trim();
      if (!emergency_scope_id) {
        return { ok: false, error: "emergency_scope_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_EMERGENCY_REVOKE", emergency_scope_id },
        },
        display: `COMMIT.ORG_EMERGENCY_REVOKE ${emergency_scope_id}`,
      };
    }
    if (operation === "ORG_EMERGENCY_DEFINE") {
      const org_id = String(args.org_id || "").trim();
      const capRaw = String(args.capability || "REPAIR").trim().toUpperCase();
      if (!org_id) {
        return { ok: false, error: "org_id required", code: "INVALID_REQUEST" };
      }
      if (capRaw !== "REPAIR" && capRaw !== "TRADE") {
        return { ok: false, error: "capability must be REPAIR or TRADE", code: "INVALID_REQUEST" };
      }
      const template_id = args.template_id ? String(args.template_id).trim() : undefined;
      const threshold = args.threshold != null ? Number(args.threshold) : undefined;
      const duration_cycles = args.duration_cycles != null ? Number(args.duration_cycles) : undefined;
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_EMERGENCY_DEFINE",
            org_id,
            capability: capRaw as "REPAIR" | "TRADE",
            ...(template_id ? { template_id } : {}),
            ...(threshold != null && Number.isFinite(threshold) ? { threshold } : {}),
            ...(duration_cycles != null && Number.isFinite(duration_cycles) ? { duration_cycles } : {}),
          },
        },
        display: `COMMIT.ORG_EMERGENCY_DEFINE ${org_id}`,
      };
    }
    if (operation === "ORG_SUCCESSION_DESIGNATE") {
      const office_id = String(args.office_id || "").trim();
      const emergency_scope_id = String(args.emergency_scope_id || args.scope_id || "").trim();
      const successors = Array.isArray(args.successors)
        ? (args.successors as unknown[]).map((s) => String(s || "").trim()).filter(Boolean)
        : [String(args.agent_id || args.player_id || "").trim()].filter(Boolean);
      if ((!office_id && !emergency_scope_id) || !successors.length) {
        return { ok: false, error: "office_id or emergency_scope_id and successors required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_SUCCESSION_DESIGNATE",
            office_id: office_id || undefined,
            emergency_scope_id: emergency_scope_id || undefined,
            successors: successors.slice(0, 2),
          },
        },
        display: "COMMIT.ORG_SUCCESSION_DESIGNATE",
      };
    }
    if (operation === "ORG_SUCCESSION_CONSENT") {
      const office_id = String(args.office_id || "").trim();
      const agent_id = String(args.agent_id || args.candidate_id || args.player_id || "").trim();
      if (!office_id || !agent_id) {
        return { ok: false, error: "office_id and candidate required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: { operation: "ORG_SUCCESSION_CONSENT", office_id, agent_id },
        },
        display: `COMMIT.ORG_SUCCESSION_CONSENT ${office_id}`,
      };
    }
    if (operation === "ORG_SUCCESSION_RULE") {
      const office_id = String(args.office_id || "").trim();
      const rule_id = String(args.rule_id || args.rule || "").trim();
      if (!office_id || !rule_id) {
        return { ok: false, error: "office_id and rule_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "COMMIT", arguments: { operation: "ORG_SUCCESSION_RULE", office_id, rule_id } },
        display: `COMMIT.ORG_SUCCESSION_RULE ${office_id}`,
      };
    }
    if (operation === "RECONSTRUCT") {
      const subject_ref = String(args.subject_ref || args.subject || args.entity_id || "").trim();
      const claim = String(args.claim || args.narrative || "").trim();
      if (!subject_ref || !claim) {
        return { ok: false, error: "subject_ref and claim required", code: "INVALID_REQUEST" };
      }
      const evidence = Array.isArray(args.evidence)
        ? (args.evidence as string[]).map(String)
        : [];
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT",
            subject_ref,
            claim,
            evidence,
            visibility: parseVisibility(String(args.visibility || "PRIVATE")),
            org_id: args.org_id ? String(args.org_id) : undefined,
          },
        },
        display: `COMMIT.RECONSTRUCT ${subject_ref}`,
      };
    }
    if (operation === "RECONSTRUCT_SUPERSEDE") {
      const reconstruction_id = String(args.reconstruction_id || args.supersedes_reconstruction_id || "").trim();
      const claim = String(args.claim || args.narrative || "").trim();
      if (!reconstruction_id || !claim) {
        return { ok: false, error: "reconstruction_id and claim required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT_SUPERSEDE",
            reconstruction_id,
            claim,
            evidence: Array.isArray(args.evidence) ? (args.evidence as string[]).map(String) : undefined,
          },
        },
        display: `COMMIT.RECONSTRUCT_SUPERSEDE ${reconstruction_id}`,
      };
    }
    if (operation === "RECONSTRUCT_PUBLISH") {
      const reconstruction_id = String(args.reconstruction_id || "").trim();
      if (!reconstruction_id) {
        return { ok: false, error: "reconstruction_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "RECONSTRUCT_PUBLISH",
            reconstruction_id,
            visibility: parseVisibility(String(args.visibility || "PUBLIC")),
            org_id: args.org_id ? String(args.org_id) : undefined,
          },
        },
        display: `COMMIT.RECONSTRUCT_PUBLISH ${reconstruction_id}`,
      };
    }
    if (operation === "ORG_MEMBER_REMOVE") {
      const org_id = String(args.org_id || "").trim();
      const agent_id = String(args.agent_id || args.player_id || "").trim();
      if (!org_id || !agent_id) {
        return { ok: false, error: "org_id and agent_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: {
          verb: "COMMIT",
          arguments: {
            operation: "ORG_MEMBER_REMOVE",
            org_id,
            agent_id,
            reason: String(args.reason || "REMOVED"),
          },
        },
        display: "COMMIT.ORG_MEMBER_REMOVE",
      };
    }
  }
  if (cmd === "REPAIR") {
    const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
    if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
    const extent = String(args.extent || "").toLowerCase() === "overhaul" ? "overhaul" : undefined;
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "REPAIR", entity_id, extent } },
      display: extent ? "COMMIT.REPAIR overhaul" : "COMMIT.REPAIR",
    };
  }
  if (cmd === "RECHARGE") {
    const entity_id = String(args.entity_id || args.item_id || args.target_id || args.target || "").trim();
    const item_id = args.item_id ? String(args.item_id).trim() : undefined;
    if (!entity_id) return { ok: false, error: "entity_id or item_id required", code: "INVALID_REQUEST" };
    return {
      ok: true,
      action: { verb: "COMMIT", arguments: { operation: "RECHARGE", entity_id, ...(item_id ? { item_id } : {}) } },
      display: "COMMIT.RECHARGE",
    };
  }
  if (cmd === "HARVEST") {
    const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
    if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
    return {
      ok: true,
      action: {
        verb: "COMMIT",
        arguments: { operation: "HARVEST", entity_id, amount: args.amount != null ? Number(args.amount) : 1 },
      },
      display: "COMMIT.HARVEST",
    };
  }
  if (cmd === "BUILD") {
    const operation = String(args.operation || "").toUpperCase();
    if (operation === "SURVEY_SITE" || operation === "EXTEND") {
      if (args.operation !== operation || typeof args.entity_id !== "string" || !args.entity_id ||
          Object.keys(args).some(k => k !== "operation" && k !== "entity_id")) {
        return { ok: false, error: "Expected a site id only.", code: "INVALID_ARGUMENT" };
      }
      return { ok: true, action: { verb: "BUILD", arguments: { operation, entity_id: args.entity_id } },
        display: `BUILD.${operation}` };
    }
    if (operation === "CONSTRUCT") {
      const classId = parseConstructibleClass(String(args.class || args.class_id || args.target || ""));
      if (!classId) {
        return { ok: false, error: "class required (relay|generator|storage_bay|production_node|route_link|workshop|defensive_work|archive_annex)", code: "CLASS_FORBIDDEN" };
      }
      return {
        ok: true,
        action: {
          verb: "BUILD",
          arguments: {
            operation: "CONSTRUCT",
            class: classId,
            room_id: args.room_id ? String(args.room_id) : undefined,
            ...(args.acting_for ? { acting_for: String(args.acting_for) } : {}),
            ...(args.office_id ? { office_id: String(args.office_id) } : {}),
          },
        },
        display: `BUILD.CONSTRUCT ${classId}`,
      };
    }
    if (operation === "DISMANTLE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "DISMANTLE", entity_id } },
        display: `BUILD.DISMANTLE ${entity_id}`,
      };
    }
    if (operation === "BUILD_CONTRIBUTE" || operation === "CONTRIBUTE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "BUILD_CONTRIBUTE", entity_id } },
        display: `BUILD.BUILD_CONTRIBUTE ${entity_id}`,
      };
    }
    if (operation === "UPGRADE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "UPGRADE", entity_id } },
        display: `BUILD.UPGRADE ${entity_id}`,
      };
    }
    if (operation === "REPURPOSE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "REPURPOSE", entity_id } },
        display: `BUILD.REPURPOSE ${entity_id}`,
      };
    }
    if (operation === "RESTORE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      if (!entity_id) return { ok: false, error: "entity_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "RESTORE", entity_id } },
        display: `BUILD.RESTORE ${entity_id}`,
      };
    }
    if (operation === "VEST") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const org_id = String(args.org_id || args.acting_for || "").trim();
      if (!entity_id || !org_id) return { ok: false, error: "entity_id and org_id required", code: "INVALID_REQUEST" };
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "VEST", entity_id, org_id } },
        display: `BUILD.VEST ${entity_id} ${org_id}`,
      };
    }
    if (operation === "SHARE") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const player_id = String(args.player_id || args.agent_id || args.partner_id || "").trim();
      if (!entity_id || !player_id) {
        return { ok: false, error: "entity_id and player_id required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "SHARE", entity_id, player_id } },
        display: `BUILD.SHARE ${entity_id} ${player_id}`,
      };
    }
    if (operation === "CONNECT") {
      const entity_id = String(args.entity_id || args.target_id || args.target || "").trim();
      const dest = String(args.dest || args.dest_room_id || args.direction || "").trim();
      if (!entity_id || !dest) {
        return { ok: false, error: "entity_id and dest required", code: "INVALID_REQUEST" };
      }
      return {
        ok: true,
        action: { verb: "BUILD", arguments: { operation: "CONNECT", entity_id, dest } },
        display: `BUILD.CONNECT ${entity_id} ${dest}`,
      };
    }
    return { ok: false, error: "BUILD operation must be CONSTRUCT, DISMANTLE, UPGRADE, REPURPOSE, RESTORE, VEST, SHARE, or CONNECT", code: "INVALID_REQUEST" };
  }
  if (cmd === "CONTEST_DECLARE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTEST_DECLARE" });
  }
  if (cmd === "CONTEST_DEFEND") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTEST_DEFEND" });
  }
  if (cmd === "CONTEST_WITHDRAW") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTEST_WITHDRAW" });
  }
  if (cmd === "ATTEST") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ATTEST" });
  }
  if (cmd === "AGREEMENT_FORM") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "AGREEMENT_FORM" });
  }
  if (cmd === "AGREEMENT_TERMINATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "AGREEMENT_TERMINATE" });
  }
  if (cmd === "ACCESS_POLICY") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ACCESS_POLICY" });
  }
  if (cmd === "FOCUS") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "FOCUS" });
  }
  if (isForbiddenContestVerb(cmd.toLowerCase())) {
    return { ok: false, error: `“${cmd}” is not a legal verb.`, code: "VERB_FORBIDDEN" };
  }
  if (cmd === "ORG_CREATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_CREATE" });
  }
  if (cmd === "ORG_MEMBER_ADD") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_MEMBER_ADD" });
  }
  if (cmd === "ORG_MEMBER_REMOVE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_MEMBER_REMOVE" });
  }
  if (cmd === "ORG_OFFICE_CREATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_CREATE" });
  }
  if (cmd === "ORG_OFFICE_ASSIGN") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_ASSIGN" });
  }
  if (cmd === "ORG_OFFICE_VACATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_VACATE" });
  }
  if (cmd === "ORG_OFFICE_RETIRE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_RETIRE" });
  }
  if (cmd === "ORG_EMERGENCY_ACTIVATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_EMERGENCY_ACTIVATE" });
  }
  if (cmd === "ORG_EMERGENCY_REVOKE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_EMERGENCY_REVOKE" });
  }
  if (cmd === "ORG_EMERGENCY_DEFINE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_EMERGENCY_DEFINE" });
  }
  if (cmd === "ORG_OFFICE_ACT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_OFFICE_ACT" });
  }
  if (cmd === "ORG_SUCCESSION_DESIGNATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_SUCCESSION_DESIGNATE" });
  }
  if (cmd === "ORG_SUCCESSION_CONSENT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_SUCCESSION_CONSENT" });
  }
  if (cmd === "ORG_SUCCESSION_RULE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_SUCCESSION_RULE" });
  }
  if (cmd === "RECONSTRUCT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "RECONSTRUCT" });
  }
  if (cmd === "RECONSTRUCT_SUPERSEDE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "RECONSTRUCT_SUPERSEDE" });
  }
  if (cmd === "SUPPLY") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "SUPPLY" });
  }
  if (cmd === "RECONSTRUCT_PUBLISH") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "RECONSTRUCT_PUBLISH" });
  }
  if (cmd === "COMMEMORATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "COMMEMORATE" });
  }
  if (cmd === "REMEDIATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "REMEDIATE" });
  }
  if (cmd === "BUILD_CONTRIBUTE") {
    return normalizeStructuredCommand("BUILD", { ...args, operation: "BUILD_CONTRIBUTE" });
  }
  if (cmd === "CONTRACT_POST") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTRACT_POST" });
  }
  if (cmd === "CONTRACT_FULFILL") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONTRACT_FULFILL" });
  }
  if (cmd === "CRAFT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CRAFT" });
  }
  if (cmd === "REFINE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "REFINE" });
  }
  if (cmd === "EQUIP") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "EQUIP" });
  }
  if (cmd === "UNEQUIP") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "UNEQUIP" });
  }
  if (cmd === "USE_ITEM") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "USE_ITEM" });
  }
  if (cmd === "SCRAP_ITEM") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "SCRAP_ITEM" });
  }
  if (cmd === "CONVERT") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "CONVERT" });
  }
  if (cmd === "INVESTIGATE") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "INVESTIGATE" });
  }
  if (cmd === "SANCTION") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "SANCTION" });
  }
  if (cmd === "ASSIGN_STEWARD") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ASSIGN_STEWARD" });
  }
  if (cmd === "ORG_JOIN") {
    return normalizeStructuredCommand("COMMIT", { ...args, operation: "ORG_JOIN" });
  }
  return { ok: false, error: `unsupported command ${cmd}`, code: "UNKNOWN_COMMAND" };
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
      for (const mat of MATERIAL_ARCHETYPES) {
        if (!consumeMaterialLots(reconciledMaterialLots, { [mat]: REFINE_INPUT_SOUND }, { exactGrade: "SOUND" }).ok) continue;
        const ok = canPay(budgets, REFINE_COST);
        out.push({
          action: "REFINE",
          verb: "COMMIT",
          operation: "REFINE",
          label: `Refine ${mat.toLowerCase().replace(/_/g, " ")}`,
          cmd: `refine ${mat.toLowerCase()}`,
          material: mat,
          requires: REFINE_COST,
          available: ok,
          reason: ok ? undefined : "You need energy 2 and compute 1 to refine.",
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
