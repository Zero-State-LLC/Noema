import { expirePower, powerDeadline } from "./power-service";
import { yardEnabled } from "./field-profile";
import { holdYardMaterial, yardSite, yardProject } from "./yard";
import { cloneWithReplay } from "./immutable-replay";
import { permitsCommandReceipt } from "./auth";
import { reconcileMaterialLots, totalMaterialLots } from "./lots";
import { spendPersonalCargoLots } from "./trade-materials";
import { isIndustryTrial, gantry } from "./annex";
import { counterOpen, fieldParticipant, fieldCommand, fieldClaim } from "./participant";
import { attestationEntities, fieldRepairCargo, fieldToolCare, gridTrial, foundryTrial, cooperativeService } from "./world-actions/trials";
export { installPaths, validatePaths } from "./paths";
export { installFoundry } from "./world-actions/trials";
/** Hosted command admission, tempo resolution and public world action API. */
import {
  DEFAULT_BUDGETS,
  MAX_TEXT_COMMAND_LENGTH,
  canPay,
  debit,
  deriveAffordances,
  hasPrototypePollutionKey,
  helpText,
  normalizeStructuredCommand,
  matchClarifyPick,
  observationFingerprint,
  parseHumanCommand,
  titleCaseLabel,
  type ParseResult,
} from "./actions";
import { fourBeatFromResult, playTextFromObservation } from "./play-ui";
import { isUsableLiveWorld } from "./ops";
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
import { applyLockoutRest } from "./resource-production";
import { inspectAttentionCost, lookAttentionCost } from "./practice";
import { orgCreateExtraInfluence } from "./deep-time";
import { activeFocusTrackIds } from "./focus";
import { applyInspectEvidence } from "./discovery";
import { consultLine, isServiceConsultLine, resolveService, servicesAtRoom } from "./world-services";
import {
  applyItemWear,
  carriedItemBulk,
  effectiveStorageCapacity,
  equippedOperationalItem,
  itemEntityUpdatePayload,
} from "./items";
import { moveEnergyCost } from "./transport";
import { occupiedHold, applyCargoFuel, ENERGY_GRANT } from "./cargo";
import { isHiddenRoom, readyClassInRoom, withAnnexAttention } from "./construction";
import { hasPrivateCognition } from "./cognition";
import {
  type CommandEnvelope,
  type CommandResult,
  type PlayerPrincipal,
  withoutReceiptBinding,
} from "./types";
import {
  applyAliasCommand,
  expandAliases,
  macroStepsFromLine,
  parseAliasCommand,
} from "./command-aliases";
import { rebindDeviceAgentOccupancy } from "./world-occupancy";
import {
  failPlay,
  failedMove,
  failedAction,
  fail,
  recordPractice,
  recordCulture,
  recordTradeMemory,
  success,
  unknownAction,
} from "./world-actions/results";
import { type WorldRuntime, PROTOCOL_VERBS, migrateWorldRuntime } from "./world-actions/runtime";
import {
  resolvePlayRoom,
  ensurePlayer,
  roomEntities,
  publicExits,
  findEntity,
  inspectDetail,
  hasPublicReverse,
  isAccessDenied,
} from "./world-actions/rooms";
import { emptyPlayObservation, buildObservation } from "./world-actions/observation";
import { reservedCargoFor, applyTrade } from "./world-action-trade";
import { runCommittedCycleWorldOps } from "./world-action-cycle";
import { applyMessage } from "./world-action-messages";
import {
  type SettleFn,
  type CommandContext,
  appendCommittedEvent,
  commandReceiptBatch,
} from "./world-actions/events";
import { applyCommit } from "./world-action-commit";
import { applyBuild } from "./world-action-build";

export { MAX_NODE_STOCK } from "./resource-production";
export { evictLeftoverHumanOccupancy, rebindDeviceAgentOccupancy, rekeyLivePlayerId } from "./world-occupancy";
export {
  createCheckpoint,
  ensureSuccessorMaterialsCache,
  migrateWorldRuntime,
  resumeFromCheckpoint,
  sanitizeCorruptedNodeStocks,
  type RoomState,
  type UnsettledEvent,
  type WorldRuntime,
} from "./world-actions/runtime";
export { resolvePlayRoom } from "./world-actions/rooms";
export { buildObservation } from "./world-actions/observation";
export { recordTradeMemory } from "./world-actions/results";
export { runCommittedCycleWorldOps } from "./world-action-cycle";

function isMessageIntent(line: string): boolean {
  const text = line.trim();
  return /^(?:(?:message|msg|tell|report|pass|repeat)(?:\s|$)|say\s+to(?:\s|$))/i.test(text)
    || /^share\s+\S+\s+\S+\s*$/i.test(text);
}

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
    const settleEv: SettleFn = async (ev) => {
      const ok = await settle(ev);
      if (!ok) {
        const err = new Error("TEMPO_SETTLEMENT_FAILED");
        (err as Error & { code?: string }).code = "TEMPO_SETTLEMENT_FAILED";
        throw err;
      }
      return true;
    };
    for (const slot of sortAcceptedActions(w.player_tempo?.accepted || [])) {
      const result = await applyWorldCommand(
        w,
        slot.principal,
        slot.envelope,
        settleEv,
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
  const batch = commandReceiptBatch(w, principal, settle);
  const { events, pushEvent, settleEv } = batch;
  const entry = w.entry_room_id || "room.relay-quarter";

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
      batch.settled,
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
    const result = success(w, principal, request_id, events, "You leave the world.", batch.settled);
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
      batch.settled,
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
        fuelSettled = batch.settled;
      }
    }
    if (deadline) {
      if (batch.failed || w.unsettled?.length)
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
      batch.settled,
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
      settled: batch.settled,
    };
    obs.play_text = playTextFromObservation(obs, fourBeatFromResult({
      command: "inspect", ok: true, consequence: detail, affordances: obs.affordances,
    }));
    w.seen_idempotency[idem] = result;
    return result;
  }

  const ctx: CommandContext = { w, principal, request_id, idem, pl, batch, envl };
  switch (action.verb) {
    case "MESSAGE": return applyMessage(ctx, action);
    case "TRADE": return applyTrade(ctx, action);
    case "COMMIT": return applyCommit(ctx, action);
    case "BUILD": return applyBuild(ctx, action);
    default: return unknownAction(request_id, action);
  }
}
