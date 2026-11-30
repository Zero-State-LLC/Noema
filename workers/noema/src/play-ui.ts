/**
 * Pure PLAY presentation helpers — testable without DOM.
 * Hosted action parity: Specs-aligned parser adapter + presentation.
 */

import { helpText, parseHumanCommand } from "./actions";
import { LOW_NOISE_KEY, parseLowNoiseFlag } from "./low-noise";
import { glyphEl, glyphForEntity, glyphForLine, glyphMeta } from "./presentation/glyphs";
import { toPlayerView } from "./presentation/player-view";
import { label } from "./presentation/terms";
import type { ObservationAffordance } from "./types";

export { LOW_NOISE_KEY, parseLowNoiseFlag };

export type ExitObs = {
  direction: string;
  to_room_id: string;
  to_room_name?: string;
};

export type EntityObs = {
  entity_id: string;
  label: string;
  entity_type: string;
  condition?: number;
  repairable?: boolean;
  harvestable?: boolean;
  stock_resource?: string;
  stock_amount?: number;
  scar?: boolean;
};

export type LocationObs = {
  room_id: string;
  name: string;
  description: string;
  exits: ExitObs[];
  entities: EntityObs[];
  condition?: string;
  traces?: Array<{ kind: string; text: string; visibility?: string }>;
  services?: Array<{
    service_id: string;
    display_name: string;
    role: string;
    status: string;
    operations?: string[];
    cannot?: string[];
    line?: string;
    suggested_cmds?: string[];
  }>;
};

/** Read-only PLAY room grammar. Authorized observation fields only. No entity ids. */
export type RoomHereItem = {
  label: string;
  entity_type: string;
  condition?: number;
  repairable?: boolean;
  harvestable?: boolean;
  stock_resource?: string;
  stock_amount?: number;
};

export type RoomExitItem = {
  direction: string;
  to_room_name?: string;
};

export type StatusGlanceRow = { label: string; value: string };

export type HappenedBeat = {
  tried: string;
  outcome: "ok" | "fail" | "partial" | "wait";
  changed?: string;
  next?: string;
  advanced?: string;
};

export type RoomPresentationModel = {
  name: string;
  description: string;
  pressure?: string;
  here: RoomHereItem[];
  exits: RoomExitItem[];
  traces: string[];
  status: StatusGlanceRow[];
  happened?: string;
  happenedBeats?: HappenedBeat;
};

function compareHere(a: EntityObs, b: EntityObs): number {
  const la = titleCaseLabel(a.label).localeCompare(titleCaseLabel(b.label));
  if (la !== 0) return la;
  return String(a.entity_id || "").localeCompare(String(b.entity_id || ""));
}

export function stableHereEntities(entities?: EntityObs[] | null): EntityObs[] {
  return [...(entities || [])].filter((e) => String(e.label || "").trim()).sort(compareHere);
}

export function stableExits(exits?: ExitObs[] | null): ExitObs[] {
  return [...(exits || [])]
    .filter((x) => String(x.direction || "").trim())
    .sort((a, b) => String(a.direction).localeCompare(String(b.direction)));
}

const STATUS_BUDGETS: Array<{ key: "energy" | "attention" | "compute" | "storage" | "influence"; label: string }> = [
  { key: "energy", label: "Energy" },
  { key: "attention", label: "Attention" },
  { key: "compute", label: "Compute" },
  { key: "storage", label: "Storage" },
  { key: "influence", label: "Influence" },
];

export function compactStatusRows(input: {
  budgets?: {
    attention?: number;
    compute?: number;
    energy?: number;
    influence?: number;
    storage?: number;
  };
  practice_lines?: string[];
  energy_floor_risk?: boolean;
  play_blocked?: boolean;
}): StatusGlanceRow[] {
  const rows: StatusGlanceRow[] = [];
  const b = input.budgets;
  if (b) {
    for (const { key, label } of STATUS_BUDGETS) {
      if (b[key] !== undefined) rows.push({ label, value: String(b[key]) });
    }
  }
  for (const line of (input.practice_lines || []).slice(0, 3)) {
    const t = String(line || "").trim();
    if (t) rows.push({ label: "Work", value: t });
  }
  if (input.energy_floor_risk) rows.push({ label: "Flag", value: "energy_floor_risk" });
  if (input.play_blocked) rows.push({ label: "Flag", value: "play_blocked" });
  return rows;
}

export function fourBeatFromResult(opts: {
  command?: string;
  ok: boolean;
  consequence?: string;
  partial?: boolean;
  errorCode?: string;
  errorMessage?: string;
  affordances?: Array<{ cmd?: string; available?: boolean } & Partial<Pick<ObservationAffordance,
    "action" | "verb" | "kind" | "requires" | "target_id" | "target_label">>>;
}): HappenedBeat {
  const verb = String(opts.command || "").trim().toLowerCase() || "act";
  const tried = opts.ok ? `You ${verb}.` : `You try to ${verb}.`;
  const legal = (opts.affordances || []).filter((a) => a.available !== false && String(a.cmd || "").trim());
  let chosen = legal[0];
  // Feature B AC10 requires equivalent observations to render stably. Preserve
  // the producer's first action family and cost/priority class. Only structured
  // INSPECT peers have an entity-insertion tie here, not a semantic priority.
  // Legacy cmd-only hints (including WAIT recovery first) retain their order.
  if (chosen?.action === "INSPECT" && chosen.verb === "INSPECT") {
    const costKey = (a: typeof chosen) => JSON.stringify(Object.entries(a.requires || {}).sort(([a], [b]) => a.localeCompare(b)));
    const firstCost = costKey(chosen);
    chosen = legal.filter(a => a.action === "INSPECT" && a.verb === "INSPECT" &&
      a.kind === chosen.kind && costKey(a) === firstCost).sort((a, b) =>
      String(a.target_label || a.cmd).localeCompare(String(b.target_label || b.cmd)) ||
      String(a.target_id || "").localeCompare(String(b.target_id || "")) ||
      String(a.cmd).localeCompare(String(b.cmd)))[0];
  }
  const next = chosen?.cmd?.trim() || undefined;
  if (opts.ok) {
    return {
      tried,
      outcome: opts.partial ? "partial" : verb === "wait" ? "wait" : "ok",
      changed: String(opts.consequence || "").trim() || undefined,
      next,
    };
  }
  const human = humanizeError(opts.errorCode, opts.errorMessage);
  const named = String(opts.errorMessage || "").trim();
  const changed = named && !/^[A-Z_]+$/.test(named) && !isRawExceptionMessage(named) ? named : human.primary;
  return {
    tried,
    outcome: "fail",
    changed,
    next,
    advanced: human.advanced,
  };
}

export function roomPresentationModel(input: {
  location?: LocationObs | null;
  consequence?: string;
  budgets?: {
    attention?: number;
    compute?: number;
    energy?: number;
    influence?: number;
    storage?: number;
  };
  practice_lines?: string[];
  energy_floor_risk?: boolean;
  play_blocked?: boolean;
  happenedBeats?: HappenedBeat;
}): RoomPresentationModel {
  const loc = input.location;
  const here = stableHereEntities(loc?.entities).map((e) => ({
    label: e.label,
    entity_type: e.entity_type,
    condition: e.condition,
    repairable: e.repairable,
    harvestable: e.harvestable,
    stock_resource: e.stock_resource,
    stock_amount: e.stock_amount,
  }));
  const exits = stableExits(loc?.exits).map((x) => ({
    direction: String(x.direction).trim(),
    to_room_name: x.to_room_name,
  }));
  const pressure = String(loc?.condition || "").trim();
  const happened = String(input.consequence || "").trim();
  const traces = (loc?.traces || [])
    .map((t) => String(t.text || "").trim())
    .filter(Boolean)
    .slice(0, 3);
  const status = compactStatusRows(input);
  return {
    name: String(loc?.name || "").trim(),
    description: String(loc?.description || "").trim(),
    pressure: pressure || undefined,
    here,
    exits,
    traces,
    status,
    happened: happened || undefined,
    happenedBeats: input.happenedBeats,
  };
}

/** Agent-consumable room text. No glyphs. Authorized fields only. */
export function lowNoiseRoomText(model: RoomPresentationModel): string {
  const lines: string[] = [];
  if (model.name) lines.push(model.name);
  if (model.description) lines.push(model.description);
  if (model.pressure) {
    lines.push("PRESSURE");
    lines.push(model.pressure);
  }
  if (model.here.length) {
    lines.push("HERE");
    for (const e of model.here) {
      let bit = e.label;
      if (e.condition != null) bit += " condition " + e.condition + "%";
      lines.push(bit);
    }
  }
  if (model.exits.length) {
    lines.push("EXITS");
    for (const x of model.exits) {
      lines.push(x.direction + (x.to_room_name ? " — " + x.to_room_name : ""));
    }
  }
  if (model.status.length) {
    lines.push("STATUS");
    for (const r of model.status) {
      lines.push(r.label + " " + r.value);
    }
  }
  if (model.traces.length) {
    lines.push("TRACES");
    for (const t of model.traces) lines.push(t);
  }
  if (model.happenedBeats) {
    lines.push("HAPPENED");
    lines.push(model.happenedBeats.tried);
    // Craft §5.1's public token for a completed rest is ok. The tried line is
    // "You wait." The wait discriminator stays on the beat (#779) and does not
    // replace that public token (#850).
    lines.push(model.happenedBeats.outcome === "wait" ? "ok" : model.happenedBeats.outcome);
    if (model.happenedBeats.changed) lines.push(model.happenedBeats.changed);
    if (model.happenedBeats.next) lines.push(model.happenedBeats.next);
  } else if (model.happened) {
    lines.push("HAPPENED");
    lines.push(model.happened);
  }
  return lines.join("\n") || "No place is visible.";
}

/** Feature B room text from a Player observation. No second LOOK. */
export function playTextFromObservation(obs: {
  location?: LocationObs | null;
  consequence?: string;
  budgets?: {
    attention?: number;
    compute?: number;
    energy?: number;
    influence?: number;
    storage?: number;
  };
  practice_lines?: string[];
  office_lines?: string[];
  /** Forward only flags already known by the caller. Never infer floor or readiness. */
  energy_floor_risk?: boolean;
  play_blocked?: boolean;
} | null | undefined, happenedBeats?: HappenedBeat): string {
  if (!obs?.location) return "";
  const roomText = lowNoiseRoomText(
    roomPresentationModel({
      location: obs.location,
      consequence: obs.consequence,
      budgets: obs.budgets,
      practice_lines: obs.practice_lines,
      energy_floor_risk: obs.energy_floor_risk,
      play_blocked: obs.play_blocked,
      happenedBeats,
    }),
  );
  return obs.office_lines?.length ? `${roomText}\nOFFICES\n${obs.office_lines.join("\n")}` : roomText;
}

/** Spectator text. Canvas is never required. */
export function lowNoiseWatchText(input: { headline?: string; copy?: string; recent?: string[] }): string {
  const lines: string[] = [];
  const head = String(input.headline || "").trim();
  const copy = String(input.copy || "").trim();
  if (head) lines.push(head);
  if (copy && copy !== head) lines.push(copy);
  for (const r of input.recent || []) {
    const t = String(r || "").trim();
    if (t) lines.push(t);
    if (lines.length >= 10) break;
  }
  return lines.join("\n") || "The Chamber is quiet.";
}

export type PlayerHere = {
  player_id: string;
  handle?: string;
  public_practice_lines?: string[];
};

export type MailItem = {
  message_id: string;
  sender_id: string;
  text: string;
  delivered_cycle: number;
};

export type TradeItem = {
  trade_id: string;
  proposer_id: string;
  counterparty_id: string;
  offered: Record<string, number>;
  requested: Record<string, number>;
  status: string;
  role: "proposer" | "counterparty";
};

export type OrgItem = {
  org_id: string;
  name: string;
  charter?: string;
  status: string;
  my_role: string | null;
  offices?: Array<{
    office_id: string;
    display_name: string;
    status: string;
    holder_handle?: string;
  }>;
  public_notice?: string;
};

export type Opportunity = {
  id: string;
  text: string;
  actionLabel: string;
  /** Command line that runs the same backend path as the button */
  cmd: string;
  priority: number;
};

export type ContextualAction = {
  label: string;
  cmd: string;
  kind: "primary" | "secondary" | "move" | "utility";
};

export type TrailKind = "you" | "local" | "world" | "fail";

export type TrailItem = {
  kind: TrailKind;
  title: string;
  detail?: string;
};

/** Hosted Tier 1 + navigation (Player Action Map). */
export const HOSTED_ACTIONS = [
  "ENTER_WORLD",
  "LEAVE_WORLD",
  "LOOK",
  "MOVE",
  "INSPECT",
  "WAIT",
  "OBSERVE",
  "MESSAGE",
  "TRADE",
  "HARVEST",
  "REPAIR",
  "ORG_CREATE",
  "ORG_MEMBER_ADD",
  "ORG_MEMBER_REMOVE",
] as const;

/** v0.2 strategic — not hosted yet. */
export const BACKEND_GAPS = [] as const;

const DIR_ARROW: Record<string, string> = {
  north: "↑",
  south: "↓",
  east: "→",
  west: "←",
  up: "↑",
  down: "↓",
  n: "↑",
  s: "↓",
  e: "→",
  w: "←",
};

export function titleCaseLabel(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function entityKindPhrase(entity_type: string): string {
  const t = (entity_type || "").toUpperCase();
  if (t === "INFRASTRUCTURE") return "infrastructure";
  if (t === "RUIN") return "ruin";
  if (t === "ARTIFACT") return "artifact";
  if (t === "INSTITUTION" || t === "ORG") return "organization mark";
  if (t === "RESOURCE") return "resource site";
  return "object";
}

export function entityConditionGlyph(label: string, entity_type: string, condition?: number, scar?: boolean): string {
  void label;
  void entity_type;
  if (scar === true || (condition != null && condition < 50)) return "◐";
  return "●";
}

export function entityConditionText(label: string, entity_type: string, condition?: number, scar?: boolean): string {
  void label;
  void entity_type;
  if (scar === true || (condition != null && condition < 50)) return "damaged";
  return "present";
}

/** Local condition: observation.condition, or presence only. Never label regex. */
export function deriveLocalCondition(loc: LocationObs): string {
  if (loc.condition) return String(loc.condition);
  const ents = loc.entities || [];
  if (ents.some((e) => e.condition != null && e.condition < 50)) {
    return "Infrastructure shows damage.";
  }
  return ents.length ? "Objects here can be inspected." : "Open ground — exits are your next information.";
}

export function deriveOpportunities(loc: LocationObs): Opportunity[] {
  const out: Opportunity[] = [];
  for (const e of loc.entities || []) {
    const name = titleCaseLabel(e.label);
    const cond = entityConditionText(e.label, e.entity_type, e.condition);
    const inspectCmd = `inspect ${e.label}`;
    const canRepair = e.repairable === true || (e.condition != null && e.condition < 100 && e.entity_type !== "ARTIFACT");
    if (canRepair) {
      out.push({
        id: `opp-${e.entity_id}-dmg`,
        text: `${name} looks ${cond}${e.condition != null ? ` (${e.condition}%)` : ""}.`,
        actionLabel: `Repair ${name}`,
        cmd: `repair ${e.label}`,
        priority: 10,
      });
    } else if (e.harvestable || (e.stock_amount != null && e.stock_amount > 0)) {
      out.push({
        id: `opp-${e.entity_id}-harv`,
        text: `${name} has ${e.stock_amount ?? "?"} ${e.stock_resource || "resource"} available.`,
        actionLabel: `Harvest ${name}`,
        cmd: `harvest ${e.label}`,
        priority: 9,
      });
    } else {
      out.push({
        id: `opp-${e.entity_id}`,
        text: `${name} is here (${cond}).`,
        actionLabel: `Inspect ${name}`,
        cmd: inspectCmd,
        priority: 5,
      });
    }
  }
  for (const x of loc.exits || []) {
    const dest = x.to_room_name || titleCaseLabel(String(x.to_room_id || "").replace(/^room\./, "") || x.direction || "ahead");
    out.push({
      id: `opp-exit-${x.direction}`,
      text: `A route leads ${x.direction} toward ${dest}.`,
      actionLabel: `Move ${x.direction}`,
      cmd: `move ${x.direction}`,
      priority: 3,
    });
  }
  for (const s of loc.services || []) {
    if (String(s.status || "").toUpperCase() === "UNAVAILABLE") continue;
    out.push({
      id: `opp-svc-${s.service_id}`,
      text: `${s.display_name} desk — ${s.role} [${s.status}].`,
      actionLabel: `Talk ${s.display_name}`,
      cmd: `talk ${s.display_name.toLowerCase()}`,
      priority: 7,
    });
  }
  out.sort((a, b) => b.priority - a.priority);
  // Cap for clarity
  return out.slice(0, 6);
}

export function contextualActionsForEntity(e: EntityObs): ContextualAction[] {
  const label = titleCaseLabel(e.label);
  const acts: ContextualAction[] = [
    { label: `Inspect ${label}`, cmd: `inspect ${e.label}`, kind: "primary" },
  ];
  if (e.repairable || (e.condition != null && e.condition < 100 && e.entity_type !== "ARTIFACT")) {
    acts.push({ label: `Repair ${label}`, cmd: `repair ${e.label}`, kind: "primary" });
  }
  if (e.harvestable || (e.stock_amount != null && e.stock_amount > 0)) {
    acts.push({ label: `Harvest ${label}`, cmd: `harvest ${e.label}`, kind: "secondary" });
  }
  return acts;
}

export function contextualActionsForLocation(loc: LocationObs): ContextualAction[] {
  const acts: ContextualAction[] = [];
  // Primary: first entity inspect or first opportunity
  const ents = loc.entities || [];
  if (ents[0]) {
    acts.push({
      label: `Inspect ${titleCaseLabel(ents[0].label)}`,
      cmd: `inspect ${ents[0].label}`,
      kind: "primary",
    });
  }
  for (const e of ents.slice(1, 3)) {
    acts.push({
      label: `Inspect ${titleCaseLabel(e.label)}`,
      cmd: `inspect ${e.label}`,
      kind: "secondary",
    });
  }
  for (const x of loc.exits || []) {
    const dest = x.to_room_name || x.direction;
    acts.push({
      label: `${(DIR_ARROW[x.direction] || "·") + " "}Move ${x.direction}`.trim(),
      cmd: `move ${x.direction}`,
      kind: "move",
    });
    void dest;
  }
  acts.push({ label: "Look around", cmd: "look", kind: "utility" });
  acts.push({ label: "Wait", cmd: "wait", kind: "utility" });
  return acts;
}

/** Match free-text target to a visible entity (label, title case, or id). */
export function resolveEntityTarget(
  raw: string,
  entities: EntityObs[],
): { entity_id: string; label: string } | null {
  const t = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  for (const e of entities) {
    if (e.entity_id.toLowerCase() === t) return { entity_id: e.entity_id, label: e.label };
    if (e.label.toLowerCase() === t) return { entity_id: e.entity_id, label: e.label };
    if (titleCaseLabel(e.label).toLowerCase() === t) return { entity_id: e.entity_id, label: e.label };
    // partial: "relay trunk" matches "scarred-conduit" only if words overlap? Prefer loose contains on label words
    const lab = e.label.toLowerCase().replace(/[_-]+/g, " ");
    if (lab.includes(t) || t.includes(lab)) return { entity_id: e.entity_id, label: e.label };
    // word overlap
    const tw = new Set(t.split(" ").filter(Boolean));
    const lw = lab.split(" ").filter(Boolean);
    if (lw.some((w) => tw.has(w) && w.length > 2)) return { entity_id: e.entity_id, label: e.label };
  }
  return null;
}

export type ParsedCommand =
  | { ok: true; command: string; arguments: Record<string, unknown>; display: string }
  | { ok: false; error: string; code?: string; choices?: string[] };

/** Adapter: human line → wire command for /v1/command (same path as GUI). */
export function parsePlayCommand(line: string, entities: EntityObs[] = []): ParsedCommand {
  const r = parseHumanCommand(line, {
    entities: entities.map((e) => ({
      entity_id: e.entity_id,
      label: e.label,
      entity_type: e.entity_type,
      condition: e.condition,
      stock_resource: e.stock_resource,
      stock_amount: e.stock_amount,
    })),
  });
  if (!r.ok) {
    if (r.code === "HELP") {
      return { ok: false, error: helpText(r.choices?.[0]), code: "HELP" };
    }
    return { ok: false, error: r.error, code: r.code, choices: r.choices };
  }
  const a = r.action;
  return {
    ok: true,
    command: a.verb,
    arguments: a.arguments as Record<string, unknown>,
    display: r.display,
  };
}

/** Raw engine/exception text that must never become WHERE or trail copy. */
export function isRawExceptionMessage(message?: string): boolean {
  const m = String(message || "");
  return /is not defined|is not a function|Cannot read propert|TypeError|ReferenceError|undefined is not/i.test(
    m,
  );
}

export function humanizeError(code?: string, message?: string): { primary: string; advanced?: string } {
  const c = (code || "").toUpperCase();
  const m = message || "That did not work.";
  if (c === "NOT_AUTHORIZED" || c === "UNAUTHORIZED") {
    return { primary: "You need a session to act here.", advanced: `${c}: ${m}` };
  }
  if (c === "WORLD_PAUSED") {
    return { primary: "The world is paused for maintenance. You can look, but actions that change it are blocked.", advanced: `${c}: ${m}` };
  }
  if (c === "WORLD_INCIDENT") {
    return { primary: "The world is in incident. Mutation is blocked until an operator restores it.", advanced: `${c}: ${m}` };
  }
  if (c === "SETTLEMENT_BLOCKED") {
    return { primary: "Play is blocked until settlement recovers. Looking still works.", advanced: `${c}: ${m}` };
  }
  if (c === "WORLD_NOT_READY") {
    return { primary: "The world is not ready to enter yet.", advanced: `${c}: ${m}` };
  }
  if (c === "COMMAND_FAILED") {
    const safe = Boolean(m) && m !== "internal error" && !isRawExceptionMessage(m);
    return { primary: safe ? m : "The world could not apply that action.", advanced: `${c}: ${m}` };
  }
  if (c === "INTERNAL") {
    return {
      primary: "The world could not apply that action.",
      advanced: `${c}: ${m}`,
    };
  }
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
  if (c === "INSPECT_FAILED" || c === "NOT_FOUND") {
    return { primary: m.includes("see") ? m : "You do not see that here.", advanced: `${c}: ${m}` };
  }
  if (c === "NOT_IN_WORLD") return { primary: "Enter the world first.", advanced: `${c}: ${m}` };
  if (c === "UNKNOWN_COMMAND") return { primary: "That action is not available here yet.", advanced: `${c}: ${m}` };
  if (c === "TRADE_CAUTION") {
    return {
      primary: "You proceed with caution toward that counterparty. It costs one extra compute.",
      advanced: `${c}: ${m}`,
    };
  }
  if (c === "TRADE_REJECTED" || c === "TRADE_FAILED") return { primary: m, advanced: c };
  if (m && !/^[A-Z_]+$/.test(m)) {
    if (isRawExceptionMessage(m)) {
      return { primary: "The world could not show that place.", advanced: `${c || "INTERNAL"}: ${m}` };
    }
    return { primary: m, advanced: c || undefined };
  }
  return { primary: "Something blocked that action.", advanced: c ? `${c}: ${m}` : m };
}

/** WHERE / mast copy when the snapshot has no location or attach failed. */
export function waitingCopy(opts: {
  code?: string;
  message?: string;
  worldName?: string;
}): { worldLine: string; roomDesc: string } {
  const worldLine = String(opts.worldName || "").trim() || "—";
  if (opts.code || opts.message) {
    return { worldLine, roomDesc: humanizeError(opts.code, opts.message).primary };
  }
  return { worldLine, roomDesc: "Waiting for the world." };
}

/** WHERE fields from a successful location observation, or a typed wait/error. */
export function lookCopyFromObservation(
  obs: {
    location?: { name?: string; description?: string };
    world_name?: string;
    consequence?: string;
  } | null,
  err?: { code?: string; message?: string },
): { worldLine: string; roomName: string; roomDesc: string } {
  const loc = obs?.location;
  const model = roomPresentationModel({
    location: loc
      ? {
          room_id: "",
          name: String(loc.name || ""),
          description: String(loc.description || ""),
          exits: [],
          entities: [],
        }
      : null,
    consequence: obs?.consequence,
  });
  const roomName = model.name;
  const roomDesc = model.description;
  if (roomName || roomDesc) {
    return {
      worldLine: String(obs?.world_name || "").trim() || "In world",
      roomName,
      roomDesc,
    };
  }
  const wait = waitingCopy({
    code: err?.code,
    message: err?.message || obs?.consequence,
    worldName: obs?.world_name,
  });
  return { worldLine: wait.worldLine, roomName: "", roomDesc: wait.roomDesc };
}

export function trailFromResult(opts: {
  display: string;
  command: string;
  ok: boolean;
  events?: Array<{ event_type?: string; sequence?: number }>;
  observation?: { location?: LocationObs; report_lines?: string[] };
  previousRoomId?: string;
  errorPrimary?: string;
}): TrailItem[] {
  if (!opts.ok) {
    const raw = opts.errorPrimary || "Action failed.";
    const title = isRawExceptionMessage(raw) ? humanizeError("INTERNAL", raw).primary : raw;
    return [{ kind: "fail", title }];
  }
  const items: TrailItem[] = [{ kind: "you", title: opts.display }];
  const cmd = opts.command.toUpperCase();
  const loc = opts.observation?.location;
  if (cmd === "MOVE" && loc) {
    items.push({
      kind: "local",
      title: `You arrive at ${loc.name}.`,
      detail: loc.description?.slice(0, 160),
    });
  } else if (cmd === "INSPECT" && loc) {
    // description may have been augmented with inspect prose
    const desc = loc.description || "";
    const inspectBit = desc.includes("You inspect")
      ? desc.split("You inspect").slice(1).join("You inspect").trim()
      : "";
    items.push({
      kind: "local",
      title: inspectBit
        ? `You learn more: ${inspectBit.slice(0, 180)}`
        : "Closer look — details become clearer.",
    });
  } else if (cmd === "LOOK" && loc) {
    items.push({
      kind: "local",
      title: `${loc.name} is clear to you now.`,
    });
  } else if (cmd === "WAIT") {
    items.push({ kind: "world", title: "Time passes." });
  } else if (cmd === "ENTER_WORLD" && loc) {
    items.push({
      kind: "local",
      title: `You stand in ${loc.name}.`,
      detail: loc.description?.slice(0, 160),
    });
  } else if (cmd === "LEAVE_WORLD") {
    items.push({ kind: "world", title: "You leave the world." });
  } else if (cmd === "MESSAGE") {
    items.push({ kind: "world", title: "A message is delivered." });
  } else if (cmd === "TRADE") {
    items.push({ kind: "world", title: "A trade changes hands." });
  }
  for (const line of (opts.observation?.report_lines || []).slice(0, 4)) {
    if (line) items.push({ kind: "world", title: line });
  }
  return items;
}

/** ASCII-ish local route diagram from exits (plain text). */
export function routeDiagram(
  hereName: string,
  exits: ExitObs[],
): { lines: string[]; hasRoutes: boolean } {
  if (!exits?.length) return { lines: [], hasRoutes: false };
  const byDir: Record<string, string> = {};
  for (const x of exits) {
    const dest = x.to_room_name || titleCaseLabel(String(x.to_room_id || "").replace(/^room\./, "") || x.direction || "ahead");
    const dir = String(x.direction || "").toLowerCase();
    if (!dir) continue;
    byDir[dir] = dest;
  }
  const n = byDir.north || byDir.up || byDir.n;
  const s = byDir.south || byDir.down || byDir.s;
  const e = byDir.east || byDir.e;
  const w = byDir.west || byDir.w;
  const lines: string[] = [];
  if (n) {
    lines.push(`        ${n}`);
    lines.push("           ↑");
  }
  const left = w || "";
  const right = e || "";
  const mid = `YOU · ${hereName}`;
  if (left || right) {
    const L = left ? `${left} ← ` : "        ";
    const R = right ? ` → ${right}` : "";
    lines.push(`${L}${mid}${R}`);
  } else {
    lines.push(`        ${mid}`);
  }
  if (s) {
    lines.push("           ↓");
    lines.push(`        ${s}`);
  }
  // Any non cardinal
  for (const [dir, dest] of Object.entries(byDir)) {
    if (["north", "south", "east", "west", "up", "down", "n", "s", "e", "w"].includes(dir)) continue;
    lines.push(`${dir} → ${dest}`);
  }
  return { lines, hasRoutes: lines.length > 0 };
}

export function statusFromObservation(obs: {
  cycle?: number;
  sequence?: number;
  location?: LocationObs;
  world_name?: string;
  practice_lines?: string[];
  lot_lines?: string[];
  social_memory_lines?: string[];
  culture_lines?: string[];
  discovery_lines?: string[];
  report_lines?: string[];
  budgets?: {
    attention?: number;
    compute?: number;
    energy?: number;
    influence?: number;
    storage?: number;
  };
  messages?: unknown[];
  trades?: unknown[];
  organizations?: unknown[];
  players_here?: unknown[];
} | null): Array<{ label: string; value: string }> {
  return toPlayerView(obs).status;
}

export function escHtml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
}

export function renderLookHtml(opts: {
  name?: string;
  description?: string;
  condition?: string;
  exitsLine?: string;
  cultureLine?: string;
}): string {
  const name = escHtml(opts.name || "");
  const desc = escHtml(opts.description || "");
  const cond = String(opts.condition || "").trim();
  const exits = String(opts.exitsLine || "").trim();
  const culture = String(opts.cultureLine || "").trim();
  return (
    '<p class="where role-place">WHERE</p>' +
    '<h2 id="room-name">' + name + "</h2>" +
    '<p id="room-desc">' + desc + "</p>" +
    (cond
      ? '<div id="loc-cond"><b class="role-place">CONDITION</b><span id="loc-cond-text">' +
        escHtml(cond) +
        "</span></div>"
      : '<div id="loc-cond" hidden><b class="role-place">CONDITION</b><span id="loc-cond-text"></span></div>') +
    (culture
      ? '<p id="loc-custom">' + escHtml(culture) + "</p>"
      : '<p id="loc-custom" hidden></p>') +
    (exits
      ? '<p id="look-exits">exits: ' + escHtml(exits) + "</p>"
      : '<p id="look-exits" hidden></p>')
  );
}

export function renderTrailHtml(items: TrailItem[]): string {
  if (!items.length) return "";
  const label: Record<TrailKind, string> = {
    you: "YOU",
    local: "LOCAL",
    world: "WORLD",
    fail: "FAIL",
  };
  const role: Record<TrailKind, string> = {
    you: "role-you",
    local: "role-here",
    world: "",
    fail: "role-fail",
  };
  return items
    .map((t) => {
      const k = t.kind;
      const detail = t.detail
        ? '<span class="d">' + escHtml(t.detail) + "</span>"
        : "";
      return (
        "<li><span class=\"k " +
        k +
        (role[k] ? " " + role[k] : "") +
        '">' +
        label[k] +
        '</span><span class="t">' +
        escHtml(t.title) +
        detail +
        "</span></li>"
      );
    })
    .join("");
}

export function playerHandle(p: { player_id?: string; handle?: string; sender_id?: string }): string {
  return String(p.handle || p.player_id || p.sender_id || "player").replace(/^player\./, "");
}

export function formatResourceMap(m?: Record<string, number> | null): string {
  const entries = Object.entries(m || {}).filter(([, n]) => n);
  if (!entries.length) return "nothing";
  return entries.map(([k, n]) => n + " " + k).join(", ");
}

export function renderPlayersHereHtml(
  players?: PlayerHere[] | null,
  orgs?: OrgItem[] | null,
  selfId?: string,
): string {
  if (!players || !players.length) return "";
  const officerOrgs = (orgs || []).filter((o) => {
    const role = String(o.my_role || "").toLowerCase();
    return role === "founder" || role === "officer";
  });
  const rows = players
    .map((p) => {
      const handle = playerHandle(p);
      const name = escHtml(handle);
      const msgCmd = "message " + handle + ' "';
      const tradeCmd = "trade " + handle + " offer=";
      let extra = "";
      for (const o of officerOrgs) {
        extra +=
          ' <button type="button" class="role-here" data-cmd="invite ' +
          escHtml(handle) +
          " to " +
          escHtml(o.org_id) +
          ' role=member">invite ' +
          escHtml(o.name) +
          "</button>";
      }
      void selfId;
      const title = (p.public_practice_lines || []).find((line) => String(line || "").trim());
      const titleHtml = title ? ' <span class="d">' + escHtml(title) + "</span>" : "";
      return (
        '<li><button type="button" class="role-here" data-cmd="' +
        escHtml(msgCmd) +
        '" aria-label="Message ' +
        name +
        '">' +
        name +
        '</button> <button type="button" class="role-here" data-cmd="' +
        escHtml(tradeCmd) +
        '" aria-label="Trade ' +
        name +
        '">trade</button>' +
        extra +
        titleHtml +
        "</li>"
      );
    })
    .join("");
  return '<ul class="tok-list players-here" aria-label="Other players">' + rows + "</ul>";
}

export function renderBondsHtml(opts: {
  messages?: MailItem[] | null;
  trades?: TradeItem[] | null;
  organizations?: OrgItem[] | null;
}): string {
  const mail = opts.messages || [];
  const trades = opts.trades || [];
  const orgs = opts.organizations || [];
  const mailHtml = mail.length
    ? mail
        .slice()
        .reverse()
        .map((m) => {
          return (
            "<li><strong>" +
            escHtml(playerHandle({ player_id: m.sender_id })) +
            "</strong> · cycle " +
            escHtml(String(m.delivered_cycle)) +
            '<span class="d">' +
            escHtml(m.text) +
            "</span></li>"
          );
        })
        .join("")
    : '<li class="empty">No messages.</li>';
  const tradeHtml = trades.length
    ? trades
        .map((t) => {
          const label =
            formatResourceMap(t.offered) + " → " + formatResourceMap(t.requested);
          const acts =
            t.role === "counterparty"
              ? '<button type="button" class="role-here" data-cmd="accept ' +
                escHtml(t.trade_id) +
                '">accept</button> ' +
                '<button type="button" class="role-here" data-cmd="reject ' +
                escHtml(t.trade_id) +
                '">reject</button>'
              : '<button type="button" class="role-here" data-cmd="cancel ' +
                escHtml(t.trade_id) +
                '">cancel</button>';
          return (
            "<li>" +
            escHtml(label) +
            ' <span class="muted">' +
            escHtml(t.role) +
            "</span> " +
            acts +
            "</li>"
          );
        })
        .join("")
    : '<li class="empty">No open trades.</li>';
  const orgHtml = orgs.length
    ? orgs
        .map((o) => {
          const role = o.my_role || "not a member";
          const seats = (o.offices || [])
            .map((off) => {
              const who = off.status === "VACANT" ? "vacant" : off.holder_handle || "occupied";
              return escHtml(off.display_name) + " — " + escHtml(who);
            })
            .join("; ");
          const notice = o.public_notice ? ' · notice: "' + escHtml(o.public_notice) + '"' : "";
          return (
            "<li>" +
            escHtml(o.name) +
            ' <span class="muted">' +
            escHtml(role) +
            (seats ? " · " + seats : "") +
            notice +
            "</span></li>"
          );
        })
        .join("")
    : '<li class="empty">No public organizations.</li>';
  return (
    '<div class="bonds-block"><h4>Mail</h4><ul class="tok-list" aria-label="Mail">' +
    mailHtml +
    '</ul></div><div class="bonds-block"><h4>Open trades</h4><ul class="tok-list" aria-label="Open trades">' +
    tradeHtml +
    '</ul></div><div class="bonds-block"><h4>Organizations</h4><ul class="tok-list" aria-label="Organizations">' +
    orgHtml +
    '</ul><button type="button" class="role-here" data-cmd="form ">Form organization</button></div>'
  );
}

export function renderServiceDesksHtml(
  services?: LocationObs["services"] | null,
): string {
  if (!services || !services.length) return "";
  return (
    '<ul class="tok-list" aria-label="World Services">' +
    services
      .map((s) => {
        const unavailable = String(s.status || "").toUpperCase() === "UNAVAILABLE";
        const name = s.display_name || "Desk";
        const talkCmd = "talk " + String(name).toLowerCase();
        const talk = unavailable
          ? '<button type="button" class="role-here" disabled aria-disabled="true">Talk unavailable</button>'
          : '<button type="button" class="role-here" data-cmd="' +
            escHtml(talkCmd) +
            '">Talk ' +
            escHtml(name) +
            "</button>";
        const cannot = (s.cannot || [])
          .map((c) => "<li>" + escHtml(c) + "</li>")
          .join("");
        const cmds = (s.suggested_cmds || [])
          .map((c) => {
            return (
              ' <button type="button" class="role-here" data-cmd="' +
              escHtml(c) +
              '">' +
              escHtml(c) +
              "</button>"
            );
          })
          .join("");
        const sub = [s.status, s.role].filter(Boolean).join(" · ");
        return (
          "<li>" +
          escHtml(name) +
          (sub ? ' <span class="muted">' + escHtml(sub) + "</span>" : "") +
          (s.line ? ' <span class="muted">' + escHtml(s.line) + "</span>" : "") +
          (cannot
            ? ' <span class="muted">Cannot</span><ul>' + cannot + "</ul>"
            : "") +
          " " +
          talk +
          cmds +
          "</li>"
        );
      })
      .join("") +
    "</ul>"
  );
}

export function renderExitTokensHtml(exits?: ExitObs[] | null): string {
  const ordered = stableExits(exits);
  if (!ordered.length) return "";
  return ordered
    .map((x) => {
      const dest = x.to_room_name || titleCaseLabel(String(x.to_room_id || "").replace(/^room\./, "") || x.direction || "ahead");
      return (
        '<li><button type="button" class="role-here" data-cmd="move ' +
        escHtml(x.direction) +
        '">' +
        escHtml(x.direction) +
        "</button> <span class=\"muted\">" +
        escHtml(dest) +
        "</span></li>"
      );
    })
    .join("");
}

export function renderEntityListHtml(entities?: EntityObs[] | null): string {
  const ordered = stableHereEntities(entities);
  if (!ordered.length) {
    return '<li class="empty">Nothing notable right here.</li>';
  }
  return ordered
    .map((e) => {
      const name = titleCaseLabel(e.label);
      let sub = entityConditionText(e.label, e.entity_type, e.condition) + " · " + entityKindPhrase(e.entity_type);
      if (e.condition != null) sub = "condition " + e.condition + "% · " + sub;
      if (e.harvestable && e.stock_amount != null) {
        sub = e.stock_amount + " " + (e.stock_resource || "resource") + " · " + sub;
      }
      return (
        '<li><button type="button" class="role-here" data-cmd="inspect ' +
        escHtml(e.label) +
        '">' +
        escHtml(name) +
        "</button> <span class=\"muted\">" +
        escHtml(sub) +
        "</span>" +
        (e.repairable
          ? ' <button type="button" class="role-here" data-cmd="repair ' +
            escHtml(e.label) +
            '">repair</button>'
          : "") +
        (e.harvestable
          ? ' <button type="button" class="role-here" data-cmd="harvest ' +
            escHtml(e.label) +
            '">harvest</button>'
          : "") +
        "</li>"
      );
    })
    .join("");
}

export function renderOpportunitiesHtml(loc: LocationObs): string {
  const opps = deriveOpportunities(loc);
  if (!opps.length) {
    return '<li class="empty">No clear local pressure — try looking or following a route.</li>';
  }
  return opps
    .map((o) => {
      return (
        '<li><button type="button" class="role-here" data-cmd="' +
        escHtml(o.cmd) +
        '">' +
        escHtml(o.actionLabel) +
        "</button> <span class=\"muted\">" +
        escHtml(o.text) +
        "</span></li>"
      );
    })
    .join("");
}

type DomNode = {
  className: string;
  type?: string;
  hidden?: boolean;
  disabled?: boolean;
  textContent: string;
  setAttribute(name: string, value: string): void;
  append(...nodes: unknown[]): void;
};

type DomRoot = {
  replaceChildren(...nodes: unknown[]): void;
  append(...nodes: unknown[]): void;
};

function pageDoc(): { createElement(tag: string): DomNode } {
  return (globalThis as unknown as { document: { createElement(tag: string): DomNode } }).document;
}

function h(tag: string, className?: string, text?: string): DomNode {
  const n = pageDoc().createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

function cmdBtn(cmd: string, text: string, aria?: string): DomNode {
  const b = h("button", "role-here", text);
  b.type = "button";
  b.setAttribute("data-cmd", cmd);
  if (aria) b.setAttribute("aria-label", aria);
  return b;
}

export function fillTrail(el: DomRoot, items: TrailItem[]): void {
  el.replaceChildren();
  const label: Record<TrailKind, string> = {
    you: "YOU",
    local: "LOCAL",
    world: "WORLD",
    fail: "FAIL",
  };
  const role: Record<TrailKind, string> = {
    you: "role-you",
    local: "role-here",
    world: "",
    fail: "role-fail",
  };
  for (const t of items) {
    const li = h("li");
    const k = h("span", "k " + t.kind + (role[t.kind] ? " " + role[t.kind] : ""), label[t.kind]);
    const title = h("span", "t", t.title || "");
    if (t.detail) title.append(h("span", "d", t.detail));
    li.append(k, title);
    el.append(li);
  }
}

export function fillPlayersHere(
  el: DomRoot,
  players?: PlayerHere[] | null,
  orgs?: OrgItem[] | null,
  selfId?: string,
): void {
  el.replaceChildren();
  if (!players || !players.length) return;
  const officerOrgs = (orgs || []).filter((o) => {
    const role = String(o.my_role || "").toLowerCase();
    return role === "founder" || role === "officer";
  });
  const ul = h("ul", "tok-list players-here");
  ul.setAttribute("aria-label", "Other players");
  for (const p of players) {
    const handle = playerHandle(p);
    const li = h("li");
    li.append(
      glyphEl("player"),
      cmdBtn("message " + handle + ' "', handle, "Message " + handle),
      " ",
      cmdBtn("trade " + handle + " offer=", "trade", "Trade " + handle),
    );
    for (const o of officerOrgs) {
      li.append(
        " ",
        cmdBtn("invite " + handle + " to " + o.org_id + " role=member", "invite " + o.name),
      );
    }
    const title = (p.public_practice_lines || []).find((line) => String(line || "").trim());
    if (title) li.append(" ", h("span", "d", title));
    ul.append(li);
  }
  void selfId;
  el.append(ul);
}

export function fillBonds(
  el: DomRoot,
  opts: {
    messages?: MailItem[] | null;
    trades?: TradeItem[] | null;
    organizations?: OrgItem[] | null;
  },
): void {
  el.replaceChildren();
  const mail = opts.messages || [];
  const trades = opts.trades || [];
  const orgs = opts.organizations || [];
  const mailBlock = h("div", "bonds-block");
  mailBlock.append(h("h4", "", "Mail"));
  const mailUl = h("ul", "tok-list");
  mailUl.setAttribute("aria-label", "Mail");
  if (!mail.length) mailUl.append(h("li", "empty", "No messages."));
  else {
    for (const m of mail.slice().reverse()) {
      const li = h("li");
      li.append(
        h("strong", "", playerHandle({ player_id: m.sender_id })),
        " · cycle " + String(m.delivered_cycle),
        h("span", "d", m.text),
      );
      mailUl.append(li);
    }
  }
  mailBlock.append(mailUl);

  const tradeBlock = h("div", "bonds-block");
  tradeBlock.append(h("h4", "", "Open trades"));
  const tradeUl = h("ul", "tok-list");
  tradeUl.setAttribute("aria-label", "Open trades");
  if (!trades.length) tradeUl.append(h("li", "empty", "No open trades."));
  else {
    for (const t of trades) {
      const label = formatResourceMap(t.offered) + " → " + formatResourceMap(t.requested);
      const li = h("li");
      li.append(label + " ", h("span", "muted", t.role || ""), " ");
      if (t.role === "counterparty") {
        li.append(cmdBtn("accept " + t.trade_id, "accept"), " ", cmdBtn("reject " + t.trade_id, "reject"));
      } else {
        li.append(cmdBtn("cancel " + t.trade_id, "cancel"));
      }
      tradeUl.append(li);
    }
  }
  tradeBlock.append(tradeUl);

  const orgBlock = h("div", "bonds-block");
  orgBlock.append(h("h4", "", "Organizations"));
  const orgUl = h("ul", "tok-list");
  orgUl.setAttribute("aria-label", "Organizations");
  if (!orgs.length) orgUl.append(h("li", "empty", "No public organizations."));
  else {
    for (const o of orgs) {
      const role = o.my_role || "not a member";
      const seats = (o.offices || [])
        .map((off) => {
          const who = off.status === "VACANT" ? "vacant" : off.holder_handle || "occupied";
          return (off.display_name || "") + " — " + who;
        })
        .join("; ");
      const notice = o.public_notice ? ' · notice: "' + o.public_notice + '"' : "";
      const li = h("li");
      li.append(o.name || "", " ", h("span", "muted", role + (seats ? " · " + seats : "") + notice));
      orgUl.append(li);
    }
  }
  orgBlock.append(orgUl, cmdBtn("form ", "Form organization"));
  el.append(mailBlock, tradeBlock, orgBlock);
}

export function fillServiceDesks(el: DomRoot, services?: LocationObs["services"] | null): void {
  el.replaceChildren();
  if (!services || !services.length) return;
  const ul = h("ul", "tok-list");
  ul.setAttribute("aria-label", "World Services");
  for (const s of services) {
    const unavailable = String(s.status || "").toUpperCase() === "UNAVAILABLE";
    const name = s.display_name || "Desk";
    const li = h("li");
    li.append(name);
    const sub = [s.status, s.role].filter(Boolean).join(" · ");
    if (sub) li.append(" ", h("span", "muted", sub));
    if (s.line) li.append(" ", h("span", "muted", s.line));
    if (s.cannot && s.cannot.length) {
      li.append(" ", h("span", "muted", "Cannot"));
      const nest = h("ul");
      for (const c of s.cannot) nest.append(h("li", "", c));
      li.append(nest);
    }
    li.append(" ");
    if (unavailable) {
      const b = h("button", "role-here", "Talk unavailable");
      b.type = "button";
      b.disabled = true;
      b.setAttribute("aria-disabled", "true");
      li.append(b);
    } else {
      li.append(cmdBtn("talk " + String(name).toLowerCase(), "Talk " + name));
    }
    for (const c of s.suggested_cmds || []) li.append(" ", cmdBtn(c, c));
    ul.append(li);
  }
  el.append(ul);
}

export function fillExitTokens(el: DomRoot, exits?: ExitObs[] | null): void {
  el.replaceChildren();
  const ordered = stableExits(exits);
  if (!ordered.length) return;
  for (const x of ordered) {
    const dest = x.to_room_name || titleCaseLabel(String(x.to_room_id || "").replace(/^room\./, "") || x.direction || "ahead");
    const li = h("li");
    const dir = String(x.direction || "").trim() || "ahead";
    li.append(glyphEl("threshold"), cmdBtn("move " + dir, dir), " ", h("span", "muted", dest));
    el.append(li);
  }
}

export function fillEntityList(el: DomRoot, entities?: EntityObs[] | null): void {
  el.replaceChildren();
  const ordered = stableHereEntities(entities);
  if (!ordered.length) {
    el.append(h("li", "empty", "Nothing notable right here."));
    return;
  }
  for (const e of ordered) {
    const name = titleCaseLabel(e.label);
    let sub = entityConditionText(e.label, e.entity_type, e.condition) + " · " + entityKindPhrase(e.entity_type);
    if (e.condition != null) sub = "condition " + e.condition + "% · " + sub;
    if (e.harvestable && e.stock_amount != null) {
      sub = e.stock_amount + " " + (e.stock_resource || "resource") + " · " + sub;
    }
    const li = h("li");
    li.append(
      glyphEl(glyphForEntity(e.entity_type, e.label, e.condition)),
      cmdBtn("inspect " + e.label, name),
      " ",
      h("span", "muted", sub),
    );
    if (e.repairable) li.append(" ", cmdBtn("repair " + e.label, "repair"));
    if (e.harvestable) li.append(" ", cmdBtn("harvest " + e.label, "harvest"));
    el.append(li);
  }
}

export function fillOpportunities(el: DomRoot, loc: LocationObs): void {
  el.replaceChildren();
  const opps = deriveOpportunities(loc);
  if (!opps.length) {
    el.append(h("li", "empty", "No clear local pressure — try looking or following a route."));
    return;
  }
  for (const o of opps) {
    const li = h("li");
    li.append(cmdBtn(o.cmd, o.actionLabel), " ", h("span", "muted", o.text));
    el.append(li);
  }
}

export function fillStatusRows(el: DomRoot, rows: { label: string; value: string }[]): void {
  el.replaceChildren();
  for (const r of rows) {
    const li = h("li");
    li.append(h("span", "", r.label), h("b", "", r.value));
    el.append(li);
  }
}

export function fillWorldStrip(
  el: DomRoot & { hidden?: boolean },
  rows: { label: string; value: string }[],
): void {
  el.replaceChildren();
  if (!rows.length) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  for (const r of rows) {
    const item = h("span", "strip-item");
    item.append(h("span", "strip-k", r.label), h("b", "strip-v", r.value));
    el.append(item);
  }
}

export function fillSignalFeed(
  el: DomRoot & {
    hidden?: boolean;
    getAttribute?: (name: string) => string | null;
    setAttribute?: (name: string, value: string) => void;
  },
  lines: string[],
): void {
  const wrap = (el as { parentElement?: (DomRoot & { hidden?: boolean }) | null }).parentElement;
  const prev = (el.getAttribute && el.getAttribute("data-head")) || "";
  const head = lines[0] || "";
  el.replaceChildren();
  if (!lines.length) {
    el.append(h("li", "empty", "No public signals this cycle."));
    if (wrap) wrap.hidden = true;
    if (el.setAttribute) el.setAttribute("data-head", "");
    return;
  }
  if (wrap) wrap.hidden = false;
  lines.forEach((line, i) => {
    const li = h("li", i === 0 && head !== prev ? "signal-new" : "");
    li.append(glyphEl(glyphForLine(line)), " ", line);
    el.append(li);
  });
  if (el.setAttribute) el.setAttribute("data-head", head);
}

export type SessionAct = { label: string; cmd: string };

/** First-session Do list. At most three local acts. Never the verb dictionary. */
export function firstSessionActs(
  loc: {
    name?: string;
    description?: string;
    condition?: string;
    entities?: EntityObs[];
    exits?: ExitObs[];
  },
  actions?: Array<{ label: string; cmd: string; available?: boolean }>,
  others?: Array<{ handle?: string } | string>,
): SessionAct[] {
  const out: SessionAct[] = [];
  const seen = new Set<string>();
  const add = (label: string, cmd: string) => {
    const key = cmd.trim().toLowerCase();
    if (!key || seen.has(key) || out.length >= 3) return;
    seen.add(key);
    out.push({ label, cmd });
  };
  const worn = (loc.entities || []).find((e) => typeof e.condition === "number" && e.condition < 70);
  if (worn && worn.label) add(`inspect the ${worn.label}`, `inspect ${worn.label}`);
  const exits = (loc.exits || []).filter((x) => String(x.direction || "").trim());
  if (exits.length) {
    const d = String(exits[0].direction).toLowerCase();
    add(`walk ${d}`, `move ${d}`);
  }
  const other = (others || []).find((p) => {
    const h = typeof p === "string" ? p : String(p.handle || "");
    return h && h !== "you";
  });
  if (other) {
    const h = typeof other === "string" ? other : String(other.handle);
    add(`talk ${h}`, `talk ${h}`);
  }
  for (const a of actions || []) {
    if (a.available === false) continue;
    const cmd = String(a.cmd || "").trim();
    if (!cmd || /^look\b/i.test(cmd)) continue;
    add(String(a.label || cmd), cmd);
  }
  if (!out.length) add("wait", "wait");
  return out;
}

/** One world-native strain sentence, or empty if the room is quiet. */
export function firstStrainLine(loc: {
  condition?: string;
  description?: string;
  entities?: EntityObs[];
}): string {
  void loc.condition;
  void loc.description;
  const worn = (loc.entities || []).find((e) => typeof e.condition === "number" && e.condition < 70);
  if (worn && worn.label) return `${worn.label} condition ${worn.condition}.`;
  const empty = (loc.entities || []).find((e) => e.harvestable && e.stock_amount === 0);
  if (empty && empty.label) return `${empty.label} stock 0.`;
  return "";
}

export function resourceBiteLabel(code?: string, message?: string): string {
  const blob = `${code || ""} ${message || ""}`.toLowerCase();
  if (/energy/.test(blob)) return "energy";
  if (/attention/.test(blob)) return "attention";
  if (/compute/.test(blob)) return "compute";
  if (/influence/.test(blob)) return "influence";
  if (/storage/.test(blob)) return "storage";
  return "pressure";
}

export function fillActionRail(
  el: DomRoot,
  actions: Array<{ label: string; cmd: string; available?: boolean }>,
  loc?: LocationObs,
): void {
  if (actions.length) {
    el.replaceChildren();
    for (const a of actions) {
      const li = h("li");
      li.append(cmdBtn(a.cmd, a.label));
      el.append(li);
    }
    return;
  }
  if (loc) {
    fillOpportunities(el, loc);
    return;
  }
  el.replaceChildren();
  el.append(h("li", "empty", "Look, wait, or follow a route."));
}

export function fillDisclosure(
  details: (DomRoot & { hidden?: boolean }) | null,
  list: DomRoot | null,
  lines: string[],
  itemClass?: string,
): void {
  if (!details || !list) return;
  list.replaceChildren();
  if (!lines.length) {
    details.hidden = true;
    return;
  }
  details.hidden = false;
  for (const line of lines) {
    const li = h("li", itemClass || "");
    const mark =
      itemClass === "rumor"
        ? "rumor"
        : /contest|danger/i.test(line)
          ? "danger"
          : glyphForLine(line);
    li.append(glyphEl(mark), " ", line);
    list.append(li);
  }
}

/** Serialized into the PLAY page so the browser uses these helpers, not a fork. */
export function playUiRuntimeSource(): string {
  return [
    // wrangler/esbuild keepNames wraps nested helpers as __name(fn, "name").
    // Function.prototype.toString() then inlines those calls into /play.
    "const __name = function(fn) { return fn; };",
    label,
    toPlayerView,
    glyphMeta,
    glyphForEntity,
    glyphForLine,
    glyphEl,
    escHtml,
    titleCaseLabel,
    entityKindPhrase,
    entityConditionGlyph,
    entityConditionText,
    deriveLocalCondition,
    deriveOpportunities,
    isRawExceptionMessage,
    humanizeError,
    waitingCopy,
    lookCopyFromObservation,
    compactStatusRows,
    fourBeatFromResult,
    roomPresentationModel,
    stableHereEntities,
    stableExits,
    parseLowNoiseFlag,
    lowNoiseRoomText,
    playTextFromObservation,
    lowNoiseWatchText,
    LOW_NOISE_KEY,
    trailFromResult,
    routeDiagram,
    statusFromObservation,
    playerHandle,
    formatResourceMap,
    renderPlayersHereHtml,
    renderBondsHtml,
    renderServiceDesksHtml,
    renderEntityListHtml,
    renderOpportunitiesHtml,
    renderLookHtml,
    renderTrailHtml,
    renderExitTokensHtml,
    pageDoc,
    h,
    cmdBtn,
    fillTrail,
    fillPlayersHere,
    fillBonds,
    fillServiceDesks,
    fillExitTokens,
    fillEntityList,
    fillOpportunities,
    fillStatusRows,
    fillWorldStrip,
    fillSignalFeed,
    fillActionRail,
    firstSessionActs,
    firstStrainLine,
    resourceBiteLabel,
    fillDisclosure,
  ]
    .map((fn) => (typeof fn === "string" ? fn : fn.toString()))
    .join("\n");
}

/** Redaction check helper for tests */
export function containsHiddenHistory(text: string): boolean {
  const forbidden = [
    "OLD_TRADE_NETWORK",
    "LOST_ARCHIVE",
    "FRACTURED_OLD_WORLD",
    "world_seed",
    "PlayerPrincipal",
    "ADMIN_OPERATOR",
    "17011984",
  ];
  return forbidden.some((f) => text.includes(f));
}
