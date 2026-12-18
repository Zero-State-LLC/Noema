import { RECHARGE_COOLDOWN_CYCLES, RECHARGE_ENERGY_GRANT, RECHARGE_GENERATOR_WEAR, rechargeCap } from "./actions";
import { ABANDON_AFTER_CYCLES } from "./construction";
import { guest } from "./field-profile";
import { currentService } from "./field-service";
import type { WorldRuntime } from "./world-actions";

// A bounded record of one service, retained beyond the replay cache.
// All references are ordered Worker event sequences, never client counters.
export type PowerService = {
  generator: string; request: number; cycle: number; founder: string; operator: string;
  restore?: number; repairs: number[]; condition: number;
  founder_draws: number[]; operator_draws: number[]; visitor_draw?: number; closed?: number; expired?: number;
};
const quota = 4;
const floor = 35;
const valid = (n: unknown): n is number => Number.isSafeInteger(n);
const prefix = "Maintenance power request for ";

function earned(w: WorldRuntime, grant: number, until: number) {
  const rows = w.power_restores;
  return Array.isArray(rows) && rows.length === 6 && Array.from(rows).every((n,i) =>
    valid(n) && n > (i ? rows[i-1] : grant) && n < until);
}

function assignment(w: WorldRuntime) {
  if (w.power_version !== "reserve/1") return;
  const service = currentService(w);
  if (!service || service.s.visits !== 0) return;
  const { s, g } = service;
  if (![s.founder, s.operator].every(id => {
    const p = w.players[id];
    return p?.entered && p.controller_type === "agent" && p.room_id === w.entry_room_id;
  })) return;
  return { s, g };
}

export function openPower(w: WorldRuntime, sender: string, recipient: string, text: string, sequence: number) {
  if (w.power_service !== undefined || !text.startsWith(prefix)) return;
  const service = assignment(w);
  if (!service) return;
  const { s, g } = service;
  const energy = w.players[s.founder].budgets.energy;
  if (sender !== s.founder || recipient !== s.operator || text !== prefix + g.entity_id ||
      !g.unclaimed || !valid(g.condition) || !valid(energy) || energy < 12 || energy > 40 ||
      w.players[s.founder].material_lots?.length || sequence !== w.sequence || !earned(w,s.sequence,sequence)) return;
  w.power_service = { generator:g.entity_id, request:sequence, cycle:w.cycle,
    founder:sender, operator:recipient, repairs:[], condition:g.condition, founder_draws:[], operator_draws:[] };
}

function ordered(values: number[], min: number, limit: number) {
  return Array.isArray(values) && values.length <= quota && Array.from(values).every((v,i) => valid(v) && v <= limit && v > (i ? values[i-1] : min));
}

const windowCycles = 4;

// The service outlives both command replay and later personal maintenance.
// Only a live service tracks today's generator condition.
function phase(w: WorldRuntime, p: PowerService) {
  const service = currentService(w);
  if (w.power_version !== "reserve/1" || !service || service.s.visits !== 0 ||
      !valid(w.cycle) || !valid(w.sequence)) return;
  const { g, s } = service;
  if (!valid(p.request) || !earned(w,s.sequence,p.request) || p.request > w.sequence ||
      p.generator !== g.entity_id || p.founder !== s.founder || p.operator !== s.operator ||
      w.players[s.founder]?.controller_type !== "agent" ||
      !valid(p.cycle) || p.cycle < 0 || p.cycle > w.cycle ||
      !valid(p.condition) || p.condition < 0 || p.condition > 100 ||
      !valid(g.condition) || g.condition < 0 || g.condition > 100) return;
  if (p.restore === undefined) {
    if (p.closed !== undefined || p.visitor_draw !== undefined ||
        ![p.repairs,p.founder_draws,p.operator_draws].every(a => Array.isArray(a) && a.length === 0)) return;
    if (p.expired !== undefined) {
      if (valid(p.expired) && p.expired >= p.request + windowCycles && p.expired <= w.sequence &&
          w.cycle >= p.cycle + windowCycles) return "released";
    } else if (g.unclaimed === true && g.condition === p.condition) return "pending";
    return;
  }
  if (p.expired !== undefined || !ordered([p.restore],p.request,w.sequence)) return;
  if (p.closed !== undefined && (!valid(p.closed) || p.closed > w.sequence || p.closed <= p.restore + ABANDON_AFTER_CYCLES ||
      w.cycle < p.cycle + ABANDON_AFTER_CYCLES)) return;
  const last = p.closed !== undefined ? p.closed - 1 : w.sequence;
  if (!ordered(p.repairs,p.restore,last) || p.repairs.length > 2) return;
  for (const draws of [p.founder_draws,p.operator_draws])
    if (!ordered(draws,p.repairs[1],last) || (draws.length && p.repairs.length !== 2)) return;
  const spent = [...p.founder_draws,...p.operator_draws];
  if (p.visitor_draw !== undefined) {
    if (!p.founder_draws.length || !p.operator_draws.length || !ordered([p.visitor_draw],
        Math.max(p.founder_draws[0],p.operator_draws[0]),last)) return;
    spent.push(p.visitor_draw);
  }
  if (new Set(spent).size !== spent.length) return;
  if (p.closed !== undefined) return "released";
  if (g.unclaimed || p.condition !== g.condition ||
      !valid(g.last_steward_cycle) || g.last_steward_cycle < p.cycle ||
      g.last_steward_cycle >= p.cycle + windowCycles || w.cycle < g.last_steward_cycle ||
      w.cycle >= g.last_steward_cycle + ABANDON_AFTER_CYCLES) return;
  if (p.repairs.length < 2) return "repairing";
  if (valid(g.last_repair_cycle) && g.last_repair_cycle >= g.last_steward_cycle &&
      g.last_repair_cycle < p.cycle + windowCycles && g.last_repair_cycle <= w.cycle) return "active";
}

export function powerDeadline(w: WorldRuntime) {
  const p = w.power_service;
  return w.power_version === "reserve/1" && !!p && p.restore === undefined &&
    p.expired === undefined && valid(p.cycle) && w.cycle + 1 === p.cycle + windowCycles;
}

// The committed WAIT is a ledger event. Use its sequence even if the same
// batch adds later events. Presence of either party is irrelevant to expiry.
export function expirePower(w: WorldRuntime, waitSequence: number) {
  const p = w.power_service;
  if (p && w.cycle === p.cycle + windowCycles && phase(w,p) === "pending" &&
      valid(waitSequence) && waitSequence >= p.request + windowCycles && waitSequence <= w.sequence)
    p.expired = waitSequence;
}

// Apply to both personal observation and the resolved generator at execution.
// The Yard and the earlier resident construction phase keep their usual rules.
export function permitsPower(w: WorldRuntime, actor: string, cell = false) {
  if (w.power_version === undefined && w.power_service === undefined) return true;
  const player = w.players[actor];
  if (!player || player.room_id !== w.entry_room_id) return true;
  if (w.power_version !== "reserve/1") return false;
  const p = w.power_service;
  if (p === undefined) return actor !== guest.player_id;
  const state = p && phase(w,p);
  if (state === "released") return actor !== guest.player_id;
  if (!p || cell || state !== "active" || !assignment(w) || !player.entered || !valid(player.budgets.energy) ||
      player.budgets.energy < 0 || player.budgets.energy > rechargeCap(true)-RECHARGE_ENERGY_GRANT ||
      (player.last_recharge_cycle !== undefined &&
        (!valid(player.last_recharge_cycle) || player.last_recharge_cycle < 0 ||
          w.cycle-player.last_recharge_cycle < RECHARGE_COOLDOWN_CYCLES)))
    return false;
  if (actor === p.founder) return p.founder_draws.length < quota;
  if (actor === p.operator) return p.operator_draws.length < quota;
  const remaining = 2 * quota - p.operator_draws.length - p.founder_draws.length;
  return actor === guest.player_id && p.visitor_draw === undefined &&
    p.founder_draws.length > 0 && p.operator_draws.length > 0 &&
    p.condition - RECHARGE_GENERATOR_WEAR * (remaining+1) >= floor;
}

export function notePower(w: WorldRuntime, id: string, actor: string, step: "RESTORE"|"REPAIR"|"RECHARGE"|"ABANDON",
                          sequence: number, condition?: number) {
  const p = w.power_service;
  if (w.power_version !== "reserve/1" || sequence !== w.sequence || w.unsettled?.length) return;
  if (!p && step === "RESTORE" && actor === w.field_service?.founder) {
    const plants = w.rooms[w.entry_room_id+".annex"]?.entities.filter(e => e.infra_type === "production_node");
    if (plants?.length === 1 && plants[0].entity_id === id) {
      const records = w.power_restores ??= [];
      if (records.length < 6 && sequence > (records.at(-1) ?? w.field_service.sequence)) records.push(sequence);
    }
  }
  if (!p || p.closed !== undefined || p.expired !== undefined || p.generator !== id) return;
  if (step === "ABANDON") {
    const g = currentService(w)?.g;
    if (g?.unclaimed === true && g.condition === p.condition &&
        valid(g.last_steward_cycle) && g.last_steward_cycle >= p.cycle &&
        g.last_steward_cycle < p.cycle + windowCycles &&
        w.cycle === g.last_steward_cycle + ABANDON_AFTER_CYCLES &&
        phase(w,{...p,closed:sequence}) === "released") p.closed = sequence;
    return;
  }
  if (!valid(condition)) return;
  if (step === "RESTORE") {
    if (actor !== p.operator || p.restore !== undefined || w.cycle >= p.cycle + windowCycles) return;
    p.restore = sequence;
  } else if (step === "REPAIR") {
    if (actor !== p.operator || !p.restore || p.repairs.length >= 2 || w.cycle >= p.cycle + windowCycles ||
        ![15,20].includes(condition-p.condition)) return;
    p.repairs.push(sequence);
  } else if (actor === p.founder) p.founder_draws.push(sequence);
  else if (actor === p.operator) p.operator_draws.push(sequence);
  else if (actor === guest.player_id) p.visitor_draw = sequence;
  p.condition = condition;
}

// Other generator operations can also change the wear balance or steward.
// During the short service only the assigned personal restoration and repairs
// may change the protected asset, apart from individually authorized draws.
export function permitsServiceWork(w: WorldRuntime, actor: string, operation?: string, target?: string,
                                   represented?: boolean, conversion?: string) {
  const p = w.power_service;
  if (p === undefined || w.players[actor]?.room_id !== w.entry_room_id) return true;
  if (!(operation === "CONVERT" && conversion === "power") &&
      !["RESTORE","REPAIR","SHARE","DISMANTLE","VEST","UPGRADE","REPURPOSE","CONNECT"].includes(operation ?? "")) return true;
  const state = p && phase(w,p);
  if (!state) return false;
  if (operation !== "CONVERT" && target !== p.generator) return true;
  if (state === "released") return actor !== guest.player_id && !represented;
  if (operation === "CONVERT") return false;
  if (operation === "RESTORE" || operation === "REPAIR") {
    if (represented || actor !== p.operator || !valid(p.cycle) || w.cycle < p.cycle ||
        w.cycle >= p.cycle + windowCycles || assignment(w)?.g.entity_id !== target) return false;
    return operation === "RESTORE" ? state === "pending" : state === "repairing";
  }
  return false;
}
