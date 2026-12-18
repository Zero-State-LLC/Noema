import { parseAccessPolicyLine } from "../access-policy";
import { parseFocusTrack } from "../focus";
import { parseConstructibleClass } from "../construction";
import {
  isForbiddenContestVerb,
  parseContestForm,
  type ContestForm,
  type ContestTarget,
} from "../contest";
import { parseAgreementReason, parseAgreementType } from "../diplomacy";
import { parseOfficeProfile, parseRequiresTrack, sanitizeIdList, sanitizePrecedence } from "../offices";
import { parseVisibility } from "../reconstruction";
import { parseItemArchetype } from "../items";
import { parseMaterialArchetype } from "../lots";
import {
  type Budgets,
  type EntityRuntime,
  type OpenTrade,
  assignedOrgRole,
  titleCaseLabel,
  normalizeKey,
  isHarvestable,
  type ClarifyPending,
} from "./model";
import {
  MAX_TEXT_COMMAND_LENGTH,
  ASCII_CONTROL_RE,
  PROTOTYPE_POLLUTION_KEYS,
  type ParseResult,
  type HumanParseResult,
  canonicalizeDirection,
} from "./parse";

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
