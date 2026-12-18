import { guest, handoverEnabled } from "./field-profile";
import { civicGenerator } from "./yard";
import { isPlayerTempoPinned } from "./player-tempo";
import type { WorldRuntime } from "./world-actions";
import type { CommandResult } from "./types";
import type { Affordance } from "./actions";

// Private local checkpoint. The command replay window expires, this grant does not.
export type FieldService = {
  org_id: string; founder: string; operator: string; sequence: number;
  visits: number; generator_id?: string; requested?: number; charged?: number; lapsed?: number;
};

function validCharter(w: WorldRuntime, s: FieldService) {
  const selected = Object.values(w.organizations).filter(o => o.name === "Maintenance Mutual");
  const org = selected[0];
  if (selected.length !== 1 || org.org_id !== s.org_id || w.organizations[s.org_id] !== org ||
      org.creator_id !== s.founder || s.operator === s.founder || org.status !== "ACTIVE" ||
      org.charter !== "Supply three materials to the founder for maintenance fuel." ||
      !org.members?.some(m => m.agent_id === s.founder && m.role === "founder") ||
      !org.members.some(m => m.agent_id === s.operator && m.role === "member")) return false;
  const offices = Object.values(org.offices ?? {});
  const office = offices[0];
  return offices.length === 1 && office.institution_id === s.org_id && office.status === "OCCUPIED" &&
    office.display_name === "Works" && office.holder_player_id === s.operator &&
    office.authority_profile === "OPERATE_RESOURCE_ACCOUNT";
}

// Called only by the local DO inside the transaction publishing a fresh result.
// Never infer a delivery from a treasury balance or user-provided message.
export function noteFieldDelivery(w: WorldRuntime, result: CommandResult) {
  if (!handoverEnabled(w) || w.service_version !== "coop/1" || w.field_service !== undefined ||
      !result.ok || result.settled !== true || w.unsettled?.length || result.events?.length !== 2) return;
  const [payment, delivery] = result.events;
  const transfer = delivery.payload;
  const operator = result.provenance?.player_id;
  if (!operator || payment.event_type !== "BUDGET_CONSUMED" || payment.payload?.reason !== "SUPPLY" ||
      payment.payload.player_id !== operator || payment.sequence !== w.sequence - 1 ||
      delivery.event_type !== "RESOURCE_TRANSFER" || delivery.sequence !== w.sequence ||
      transfer?.transfer_id !== "supply." + result.request_id || transfer.resource !== "storage" ||
      transfer.amount !== 3 || typeof transfer.from_id !== "string" || typeof transfer.to_id !== "string" ||
      result.observation?.location?.room_id !== w.entry_room_id) return;
  const grant = { org_id: transfer.from_id, founder: transfer.to_id, operator, sequence: w.sequence, visits: 0 };
  if (validCharter(w, grant)) w.field_service = grant;
}

const requestText = (id: string, visits: number) =>
  "Request generator service for " + id + (visits === 0 ? "" : " visit " + (visits + 1));

// Each new visit consumes a distinct receipt chain. Never upgrade an earlier
// one-shot checkpoint or infer a draw from energy or an absent machine.
export function currentService(w: WorldRuntime) {
  const s = w.field_service;
  if (!handoverEnabled(w) || w.service_version !== "coop/1" || isPlayerTempoPinned(w) ||
      !s || !Number.isSafeInteger(s.visits) || s.visits < 0 || s.visits > 3 ||
      !Number.isSafeInteger(s.sequence) || s.sequence < 2 || s.sequence > w.sequence ||
      w.unsettled?.length || !validCharter(w, s)) return;
  const g = civicGenerator(w);
  if (!g || g.owner_id !== s.operator || !/^entity\.generator\.[0-9a-f]{8}$/.test(g.entity_id)) return;
  const after = (n: number, previous: number) => Number.isSafeInteger(n) && n > previous && n <= w.sequence;
  if (s.visits === 0) {
    if (s.generator_id !== undefined || s.requested !== undefined || s.charged !== undefined ||
        s.lapsed !== undefined || w.messages?.some(m => m.sender_id === guest.player_id)) return;
  } else if (s.generator_id !== g.entity_id || s.requested === undefined || !after(s.requested, s.sequence) ||
      (s.charged !== undefined && !after(s.charged, s.requested)) ||
      (s.lapsed !== undefined && (s.charged === undefined || !after(s.lapsed, s.charged)))) return;
  return { s, g };
}

// Called only in the settled personal RECHARGE branch. Replaying a receipt
// bypasses the reducer and cannot qualify another visit.
export function noteGuestCharge(w: WorldRuntime, id: string, sequence: number) {
  const current = currentService(w);
  if (!current || current.s.requested === undefined || current.g.unclaimed || current.g.entity_id !== id ||
      current.s.charged !== undefined || sequence !== w.sequence || sequence <= current.s.requested) return;
  current.s.charged = sequence;
}

export function noteFieldLapse(w: WorldRuntime, id: string, sequence: number) {
  const current = currentService(w);
  if (!current || current.g.unclaimed !== true || current.g.entity_id !== id ||
      current.s.charged === undefined || current.s.lapsed !== undefined ||
      sequence !== w.sequence || sequence <= current.s.charged) return;
  current.s.lapsed = sequence;
}

export function serviceOffer(w: WorldRuntime): Affordance | undefined {
  const current = currentService(w);
  if (!current) return;
  const { s, g } = current;
  if (g.unclaimed !== true || s.visits >= 3 || (s.visits > 0 && s.lapsed === undefined)) return;
  // success() projects a personal view before the caller seals the receipt.
  // Never show a just-delivered request as executable in its own observation.
  const text = requestText(g.entity_id, s.visits);
  if (w.messages?.some(m => m.sender_id === guest.player_id && m.text === text)) return;
  const owner = w.players[s.operator];
  const human = w.players[guest.player_id];
  if (owner?.actor_kind !== "live" || ![owner, human].every(p => p?.entered &&
      p.room_id === w.entry_room_id && p.lifecycle_status === "ACTIVE" && (p.disabled_until_cycle ?? 0) <= w.cycle) ||
      !Number.isSafeInteger(human.budgets.energy) || human.budgets.energy < 0 || human.budgets.energy > 76 ||
      !Number.isSafeInteger(human.budgets.compute) || human.budgets.compute < 1 ||
      Object.values(w.trades).some(t => t.status === "OPEN" &&
        [t.proposer_id, t.counterparty_id].includes(guest.player_id))) return;
  return { action: "MESSAGE", verb: "MESSAGE", target_id: s.operator, target_label: "generator",
    subject_id: g.entity_id, available: true, requires: { compute: 1 }, kind: "utility",
    label: "Request generator service", cmd: "MESSAGE " + s.operator + " " + text };
}
