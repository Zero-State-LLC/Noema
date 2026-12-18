import { type CanonicalAction } from "../actions";
import { fourBeatFromResult, playTextFromObservation } from "../play-ui";
import { MAX_NODE_STOCK } from "../resource-production";
import {
  applyPracticeCredits,
  creditsFromEvent,
  type PracticeCredit,
  type PracticeEvent,
} from "../practice";
import { ensureCoevo } from "../reputation";
import { captureBaseRegenRates, deepTimeCoEvolve, recomputeEffectiveRegen } from "../deep-time";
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
  type SocialEvent,
} from "../social-memory";
import { applyCultureEvents, type CultureEvent } from "../culture";
import { type CommandResult, type Observation, type PlayerPrincipal } from "../types";
import { type WorldRuntime } from "./runtime";
import { emptyPlayObservation, buildObservation } from "./observation";

// === P1 Co-evolution (2026-08-21) ===
// Explicit hook after successful actions.
// Agents (player beliefs) and environment (stock regen, opportunities) adapt based on play.
// This implements the co-evolving environment layer from EWM/Eco3S research.
export async function coevolveAfterAction(w: WorldRuntime, principal: PlayerPrincipal, verb: string, result: CommandResult) {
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

export function failPlay(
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

export function failedMove(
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

export function failedAction(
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

export function fail(
  request_id: string,
  code: string,
  message: string,
  choices?: string[],
): CommandResult {
  return { ok: false, request_id, error: { code, message, choices } };
}

export function recordPractice(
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

export function recordCulture(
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

export function success(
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

export function unknownAction(request_id: string, action: CanonicalAction): CommandResult {
  return fail(
    request_id,
    "UNKNOWN_COMMAND",
    `That action (${action.verb}) is not available in this stage of the world.`,
  );
}
