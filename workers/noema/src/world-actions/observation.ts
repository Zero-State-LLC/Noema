import { permitsServiceWork, permitsPower } from "../power-service";
import { destinationKind } from "../wayfinding";
import { serviceOffer } from "../field-service";
import { yardSite, yardProject, nextYard, yardGenerator, yardContact } from "../yard";
import { counterDetails, fieldParticipant, fieldOffer, fieldClaim } from "../participant";
import { personalDeliveries, attestationEntities, fieldRepairCargo, fieldToolCare, gridTrial, foundryTrial, cooperativeService } from "../world-actions/trials";
import { isIndustryTrial, nextAnnex, gantry, site, prices } from "../annex";
import { canPay } from "../actions";
import { canConsumeCargo } from "../cargo";
import { reservedCargoFor } from "../world-action-trade";
import { carriedItemBulk } from "../items";
import {
  cloneBudgets,
  deriveAffordances,
  isAdvisoryRuleDecisionAffordance,
  isHarvestable,
  isOrgMember,
  isOrgOfficer,
  isRepairable,
  type Organization,
} from "../actions";
import { hasPreferentialTrade } from "../diplomacy";
import {
  isArtificerMaintained,
  isTrackLatent,
  isTrackRecognized,
  practiceLines,
  publicTitleLines,
  ENGINEER_TRACK,
} from "../practice";
import { situationFromLive } from "../orientation";
import { semanticAttach } from "../reputation";
import {
  inheritedLines,
  orgCreateExtraInfluence,
  pathDependenceIndex,
  publicScarsForRoom,
} from "../deep-time";
import { activeFocusTrackIds, focusSelfLines, publicFocusLine } from "../focus";
import {
  institutionMemoryLines,
  liveHostileToward,
  liveReliableToward,
  socialMemoryLines,
  watchPublicDescriptorLines,
} from "../social-memory";
import { cultureLines } from "../culture";
import { discoveryLines } from "../discovery";
import {
  ACCESS_PROFILE,
  REPAIR_PROFILE,
  TRADE_PROFILE,
  ensureTreasury,
  occupiedOfficesFor,
  officeLines,
  precedenceLines,
  publicOffices,
} from "../offices";
import { governanceLines } from "../governance";
import { emergencyLines } from "../emergency";
import { reconstructionLines, visibleTo } from "../reconstruction";
import { rumorLines } from "../rumor";
import {
  STALL_MIN_OPERATIONAL_CONDITION,
  recentLocalClearingTape,
  roomHasSupersedingStall,
} from "../shops";
import { servicesAtRoom } from "../world-services";
import { lotLines } from "../lots";
import {
  effectiveStorageCapacity,
  equippedItemsMap,
  equippedOperationalItem,
  isItemOperational,
  projectEquipment,
  projectInventory,
} from "../items";
import { cargoLine } from "../transport";
import { infraClassOf, isHiddenRoom, readyClassInRoom } from "../construction";
import { publicContestProjection } from "../contest";
import { type Observation, type PlayerPrincipal } from "../types";
import { laterTraceInputs, projectRoomTraces, publicTraces, safePlateHandle } from "../play-traces";
import { publicOccupantLabel } from "../watch-live";
import { type WorldRuntime } from "./runtime";
import {
  resolvePlayRoom,
  roomEntities,
  publicExits,
  deriveRoomCondition,
  hasPublicReverse,
  isAccessDenied,
} from "./rooms";

export function emptyPlayObservation(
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
