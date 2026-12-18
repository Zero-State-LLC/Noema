import { type CanonicalAction } from "./model";

export const MAX_TEXT_COMMAND_LENGTH = 2048;

export const MAX_STRUCTURED_COMMAND_LENGTH = 128;

export const ASCII_CONTROL_RE = /[\u0000-\u001f\u007f]/;

export const PROTOTYPE_POLLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Detect own prototype-pollution keys anywhere in an untrusted command payload. */
export function hasPrototypePollutionKey(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== "object" || depth > 6) return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key.toLowerCase())) return true;
    if (hasPrototypePollutionKey(obj[key], depth + 1)) return true;
  }
  return false;
}

export type ParseShape = "resolved" | "ambiguous" | "unsupported" | "invalid";

export type ParseResult =
  | { ok: true; action: CanonicalAction; display: string }
  | { ok: false; error: string; code?: string; choices?: string[]; reason?: "MOVE_DIRECTION_REQUIRED" };

/** Per-call offline text-parser result; sourceInput is never retained in world state. */
export type HumanParseResult = ParseResult & { sourceInput: string };

/** Spec T0.2 mapping. Does not replace ParseResult.ok. */
export function classifyParseResult(r: ParseResult): ParseShape {
  if (r.ok) return "resolved";
  const c = String(r.code || "");
  if (c === "AMBIGUOUS_TARGET") return "ambiguous";
  if (
    c === "UNKNOWN_COMMAND" ||
    c === "NOT_IMPLEMENTED" ||
    c === "HELP" ||
    c === "SERVICE" ||
    c === "VERB_FORBIDDEN" ||
    c === "CLASS_FORBIDDEN"
  ) {
    return "unsupported";
  }
  return "invalid";
}

/** Compass aliases for the agent text-line adapter. Structured MOVE uses the same map. */
const DIRECTION_ALIASES: Record<string, string> = {
  n: "north",
  north: "north",
  s: "south",
  south: "south",
  e: "east",
  east: "east",
  w: "west",
  west: "west",
};

export function canonicalizeDirection(raw: string): string | null {
  const t = String(raw || "").trim().toLowerCase();
  if (!t) return null;
  return DIRECTION_ALIASES[t] ?? null;
}
