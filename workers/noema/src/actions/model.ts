import { type FocusId } from "../focus";
import { type ActionSignal } from "../signal";
import { infraClassOf, type ConstructibleClass } from "../construction";
import { type ContestForm, type ContestTarget } from "../contest";
import { type AgreementTerms } from "../diplomacy";
import { type OfficeProfile, type OfficeRecord } from "../offices";
import { type InheritedHistory } from "../deep-time";
import { type EquipSlot } from "../items";
import { type LotGrade, type MaterialArchetype, type MaterialLot } from "../lots";
import { deterministicSuffix } from "../ids";
import { INVESTIGATE_COST, SANCTION_BASE_COST } from "../crime";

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
  treasury?: import("../offices").Treasury;
  /** Trial-only metadata. The treasury's scalar storage remains authoritative. */
  treasury_cargo?: Pick<PlayerRuntime, "material_lots" | "lot_grades" | "lot_origins">;
  emergency_templates?: import("../emergency").EmergencyTemplate[];
  emergency_scopes?: import("../emergency").EmergencyScope[];
  /** Published office_id order. Earlier wins exclusive overlap. */
  office_precedence?: string[];
  /** GC4-S8 (RFC-0124): published configuration, not a government entity. */
  governance_rule?: import("../governance").GovernanceRule;
  governance_decisions?: import("../governance").GovernanceDecisionRecord[];
  /** Server-verified pending concurrences toward multi-office governance quorum. */
  governance_concurrences?: import("../governance").GovernanceConcurrence[];
  /** GC3-S3 institution→player memory. Not WorldState. */
  institution_memory?: import("../social-memory").InstitutionMemoryState;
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
        requires_track?: import("../offices").OfficeRequiredTrack;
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

export function isHarvestable(e: Pick<EntityRuntime, "stock_amount" | "regen_rate" | "stock_resource">): boolean {
  // P0 improvement: advertise if current stock or regen potential (co-evolution)
  const hasStock = (e.stock_amount ?? 0) > 0;
  const canRegen = typeof e.regen_rate === "number" && e.regen_rate > 0;
  return Boolean(e.stock_resource && (hasStock || canRegen));
}

export type ClarifyPending = {
  fingerprint: string;
  verb: string;
  choices: string[];
  /** Session that was offered the choices; clarification is session-local (Specs MUD-NATIVE…:102, T0.6). */
  session_id?: string;
};
