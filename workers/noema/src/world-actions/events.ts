import { type PlayerRuntime } from "../actions";
import { isolatedLedgerEventId } from "../test-world";
import { type CommandResult, type PlayerPrincipal } from "../types";
import { type UnsettledEvent, type WorldRuntime } from "./runtime";

type CommandEvent = {
  event_id: string;
  event_type: string;
  sequence: number;
  payload: Record<string, unknown>;
};

export type SettleFn = (ev: CommandEvent) => Promise<boolean>;

export type SettleEv = (ev: CommandEvent) => Promise<boolean | void>;

export type PushEv = (
  event_type: string,
  payload: Record<string, unknown>,
  opts?: { ledger?: boolean },
) => CommandEvent;

export type CommandContext = {
  w: WorldRuntime;
  principal: PlayerPrincipal;
  request_id: string;
  idem: string;
  pl: PlayerRuntime;
  batch: ReturnType<typeof commandEvents>;
  envl: import("../types").CommandEnvelope;
};

const OBS_EVENT_TYPES = new Set(["LOOK", "OBSERVATION_GENERATED", "INSPECT", "WAIT"]);

export function appendCommittedEvent(
  w: Pick<WorldRuntime, "world_id" | "sequence">,
  events: NonNullable<CommandResult["events"]>,
  event_type: string,
  payload: Record<string, unknown>,
  opts?: { ledger?: boolean },
) {
  const ledger = opts?.ledger ?? !OBS_EVENT_TYPES.has(event_type);
  if (ledger) w.sequence += 1;
  const sequence = w.sequence;
  const event_id = ledger
    ? isolatedLedgerEventId(String(w.world_id || ""), sequence)
    : `evt.obs.${crypto.randomUUID()}`;
  const ev = { event_id, event_type, sequence, payload };
  events.push(ev);
  return ev;
}

// A successful callback acknowledges that event only. Later failures still queue.
function nextSettlement(
  settled: boolean,
  ok: boolean,
  pending: readonly UnsettledEvent[],
  eventId: string,
) {
  return { settled: ok || settled, enqueue: !ok && !pending.some(ev => ev.event_id === eventId) };
}

export function commandEvents(
  w: Pick<WorldRuntime, "world_id" | "sequence" | "cycle" | "unsettled">,
  principal: Pick<PlayerPrincipal, "player_id" | "controller_id" | "session_id">,
  settle: SettleFn,
) {
  const events: NonNullable<CommandResult["events"]> = [];
  let settled = false;
  let failed = false;
  const pushEvent: PushEv = (type, payload, opts) => {
    // Keep the callback's event object separate from the command result.
    return { ...appendCommittedEvent(w, events, type, payload, opts) };
  };
  const settleEv: SettleFn = async (ev) => {
    const ok = await settle(ev);
    if (!ok) failed = true;
    const next = nextSettlement(settled, ok, w.unsettled, ev.event_id);
    if (next.enqueue) {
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
    settled = next.settled;
    return ok;
  };
  return { events, pushEvent, settleEv, get settled() { return settled; }, get failed() { return failed; } };
}

/** A command receipt covers every attempted event. Keep individual callbacks
 * and the retry queue in commandEvents so later successes cannot hide a refusal. */
export function commandReceiptBatch(...args: Parameters<typeof commandEvents>): ReturnType<typeof commandEvents> {
  const attempts = commandEvents(...args);
  return {
    events: attempts.events,
    pushEvent: attempts.pushEvent,
    get failed() { return attempts.failed; },
    get settled() { return attempts.settled && !attempts.failed; },
    async settleEv(event) {
      const acknowledged = await attempts.settleEv(event);
      return acknowledged && !attempts.failed;
    },
  };
}
