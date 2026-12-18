import { notePower } from "./power-service";
import { noteFieldLapse } from "./field-service";
import { yardEnabled } from "./field-profile";
import { noteCivicService } from "./yard";
import { refreshCargoSummary } from "./trade-materials";
import { annexIndustry, isIndustryTrial } from "./annex";
import { MAX_INFLUENCE, clampInfluence } from "./actions";
import { expireDueContracts } from "./contracts";
import {
  AGREEMENT_BREACH_INFLUENCE_PENALTY,
  expiredAgreements,
  firstMissedCommitmentClause,
  missedCommitments,
} from "./diplomacy";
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
  isAuthorizedHarvestNode,
  MAX_NODE_STOCK,
  NODE_STOCK_CAPACITY,
  previewStockRegen,
  productionModifier,
} from "./resource-production";
import {
  BOARD_EXPIRE_AFTER_CYCLES,
  CHANNEL_EXPIRE_AFTER_CYCLES,
  NOTICE_EXPIRE_AFTER_CYCLES,
  SHOUT_EXPIRE_AFTER_CYCLES,
  TRADE_NOTICE_EXPIRE_AFTER_CYCLES,
} from "./communication";
import { publicReportLines, shouldWriteWorldReport } from "./world-reports";
import { spoilPersonalMaterialLots, spoilWornLots } from "./lots";
import { carriedItemBulk, effectiveStorageCapacity } from "./items";
import {
  shouldAbandon,
  isMultiCycleClass,
  isInProgress,
  infraClassOf,
  isHiddenRoom,
  readyClassInRoom,
} from "./construction";
import { type EntityRuntime } from "./actions";
import { type RoomState, type WorldRuntime } from "./world-actions/runtime";
import { roomEntities, findEntity } from "./world-actions/rooms";
import { emitAgreementBroken } from "./world-action-agreements";
import { expireInstitutionEmergencies } from "./world-action-institutions";
import { resolveDueContests } from "./world-action-contests";
import { deliverDelayedMessages } from "./world-action-messages";
import { type SettleEv, type PushEv } from "./world-actions/events";

/** Cycle aftermath runs once after World.cycle advances. */
export async function runCommittedCycleWorldOps(
  w: WorldRuntime,
  pushEvent: PushEv,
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
  // Defer stock changes only where a facility can become active during this cycle.
  const commissioningRooms: RoomState[] = [];
  for (const room of Object.values(w.rooms)) {
    if (isHiddenRoom(room)) continue;
    const entities = roomEntities(room);
    if (entities.some(entity => {
      const type = entity.infra_type;
      return (type === "generator" || type === "production_node") &&
        isInProgress(entity) && infraClassOf(entity) === type;
    })) {
      commissioningRooms.push(room);
    } else {
      await applyResourceProduction(w, room, entities, pushEvent, settleEv);
    }
  }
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
  for (const room of commissioningRooms) {
    await applyResourceProduction(w, room, roomEntities(room), pushEvent, settleEv);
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

async function applyResourceProduction(
  w: WorldRuntime,
  room: RoomState,
  ents: EntityRuntime[],
  pushEvent: PushEv,
  settleEv: SettleEv,
): Promise<void> {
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
