/** Read-only PLAY traces from existing world residue. No new events. */

import { MAX_LEAK_CHECK_LENGTH, hasSecretOrEmail, normalizeForLeakCheck } from "./leak-patterns";
import type { ObservationTrace } from "./types";

export type PlayTraceKind = "scar" | "construction" | "notice";

export type PlayTrace = {
  kind: PlayTraceKind;
  text: string;
  visibility: "public";
};

export type TraceSourceRef =
  | { kind: "entity"; entity_id: string; field: "scar" | "in_progress" | "last_repair" | "unclaimed" }
  | { kind: "room"; room_id?: string; field: "board" | "shout" | "institution_notice" | "trade_notice" | "rumor" }
  | { kind: "org"; org_id: string; field: "insignia" | "memorial" };

export type LaterTraceRumorClaim = {
  visibility?: string;
  subject_ref?: string;
  origin_claim_id?: string;
};

export type LaterTraceRumor = {
  claims?: Record<string, LaterTraceRumorClaim>;
};

export type LaterTraceOrg = {
  org_id: string;
  name: string;
  offices?: Record<string, { status?: string; display_name?: string }>;
};

export type LaterTraceInput = {
  room_id: string;
  entities?: Array<{ entity_id?: string; owner_id?: string; hidden?: boolean }>;
  rumor?: LaterTraceRumor | null;
  orgs?: LaterTraceOrg[];
};

export type ProjectedTrace = PlayTrace & {
  source_state_ref: TraceSourceRef;
};

export type TraceRoom = {
  hidden?: boolean;
  entities?: Array<{
    entity_id?: string;
    label?: string;
    entity_type?: string;
    scar?: boolean;
    hidden?: boolean;
    in_progress?: boolean;
    unclaimed?: boolean;
    last_repair_cycle?: number;
    last_repair_handle?: string;
    owner_id?: string;
  }>;
  board?: Array<{ text: string; cycle: number }>;
  shout?: { text: string; cycle: number };
  institution_notice?: { text: string; cycle: number; org_name?: string };
  trade_notice?: { text: string; cycle: number };
  public_rumor?: { contested?: boolean };
  org_marks?: Array<{ org_id: string; name: string }>;
  vacant_offices?: Array<{ org_id: string; org_name: string; office_name: string }>;
};

const MAX_TRACES = 3;

function sanitizeInlineText(raw: string): string {
  return String(raw || "")
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "")
    .trim();
}

function publicOrgName(raw: string, allowOrgIdPrefix = false): string {
  const rawStr = String(raw || "");
  if (!rawStr.trim()) return "";
  // Raw-text-first check BEFORE stripping `org.`, replacing `[_-]+` with spaces,
  // or slicing to 48 chars so tokens like `sk-proj-...` or `nma_...` cannot evade detection.
  if (hasSecretOrEmail(rawStr)) return "";
  const rawForId = allowOrgIdPrefix ? rawStr.replace(/^\s*org\./i, "") : rawStr;
  if (containsSensitiveTraceLeak(rawForId)) return "";
  const sanitized = sanitizeInlineText(rawStr);
  if (!sanitized || hasSecretOrEmail(sanitized)) return "";
  const sanitizedForId = allowOrgIdPrefix ? sanitized.replace(/^org\./i, "") : sanitized;
  if (containsSensitiveTraceLeak(sanitizedForId)) return "";
  const cleaned = sanitized
    .replace(/^org\./i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
  return !cleaned || containsSensitiveTraceLeak(cleaned) ? "" : cleaned;
}

/** Bind later Feature D families (rumor / insignia / memorial) to a room from canonical state. */
export function laterTraceInputs(input: LaterTraceInput): Pick<
  TraceRoom,
  "public_rumor" | "org_marks" | "vacant_offices"
> {
  const roomId = String(input.room_id || "");
  const ents = (input.entities || []).filter((e) => !e.hidden);
  const subjects = new Set(
    [roomId, ...ents.map((e) => String(e.entity_id || "")).filter(Boolean)].filter(Boolean),
  );
  const claims = Object.values(input.rumor?.claims || {}).filter(
    (c) => String(c.visibility || "").toUpperCase() === "PUBLIC" && c.subject_ref && subjects.has(c.subject_ref),
  );
  let public_rumor: { contested?: boolean } | undefined;
  if (claims.length) {
    const roots = new Set(claims.map((c) => c.origin_claim_id || "").filter(Boolean));
    public_rumor = { contested: roots.size >= 2 };
  }
  const orgIds = new Set(ents.map((e) => e.owner_id).filter((id): id is string => Boolean(id)));
  const org_marks: NonNullable<TraceRoom["org_marks"]> = [];
  const vacant_offices: NonNullable<TraceRoom["vacant_offices"]> = [];
  // Canonical records may be reconstructed in a different insertion order.
  // Sort before display-name deduplication so its provenance is stable too.
  const orgDisplay = (org: LaterTraceOrg) =>
    org.name ? publicOrgName(org.name) : publicOrgName(org.org_id, true);
  const orgs = [...(input.orgs || [])].sort((a, b) =>
    orgDisplay(a).localeCompare(orgDisplay(b)) ||
    a.org_id.localeCompare(b.org_id));
  for (const org of orgs) {
    if (!orgIds.has(org.org_id)) continue;
    const name = orgDisplay(org);
    if (!name) continue;
    if (!org_marks.some((m) => m.name === name)) org_marks.push({ org_id: org.org_id, name });
    for (const office of Object.values(org.offices || {}).sort((a, b) =>
      sanitizeInlineText(a.display_name || "").localeCompare(sanitizeInlineText(b.display_name || "")))) {
      if (String(office.status || "").toUpperCase() !== "VACANT") continue;
      const rawOffice = String(office.display_name || "");
      if (containsSensitiveTraceLeak(rawOffice)) continue;
      const fullOffice = sanitizeInlineText(rawOffice);
      if (!fullOffice || containsSensitiveTraceLeak(fullOffice)) continue;
      const office_name = fullOffice.slice(0, 48);
      if (!office_name || containsSensitiveTraceLeak(office_name)) continue;
      vacant_offices.push({ org_id: org.org_id, org_name: name, office_name });
    }
  }
  return {
    ...(public_rumor ? { public_rumor } : {}),
    ...(org_marks.length ? { org_marks } : {}),
    ...(vacant_offices.length ? { vacant_offices } : {}),
  };
}

const PUBLIC_TRACE_INTERNAL_ID_RE =
  /\b(?:player|room|entity|ctrl|controller|device|sess|event|org)\.[a-z0-9._-]+/i;

export function containsSensitiveTraceLeak(raw: string | undefined | null): boolean {
  if (!raw) return false;
  if (raw.length > MAX_LEAK_CHECK_LENGTH) return true;
  if (hasSecretOrEmail(raw)) return true;
  const normalized = normalizeForLeakCheck(raw);
  if (normalized.length > MAX_LEAK_CHECK_LENGTH) return true;
  return PUBLIC_TRACE_INTERNAL_ID_RE.test(normalized);
}

function publicText(raw: string): string {
  // Check the raw string BEFORE any rewriting, ANSI stripping, or clipping.
  if (!raw || containsSensitiveTraceLeak(raw)) return "";
  const full = sanitizeInlineText(raw);
  // Check the whole sanitized string BEFORE slicing at 160 so a cut cannot hide a token.
  if (!full || containsSensitiveTraceLeak(full)) return "";
  const cleaned = full.slice(0, 160);
  return containsSensitiveTraceLeak(cleaned) ? "" : cleaned;
}

export function safePlateHandle(raw: string | undefined): string | null {
  const rawStr = String(raw || "");
  if (!rawStr.trim() || containsSensitiveTraceLeak(rawStr)) return null;
  const full = sanitizeInlineText(rawStr);
  if (!full || /(?:player|entity|ctrl)\./i.test(full) || containsSensitiveTraceLeak(full)) return null;
  const h = full.slice(0, 32);
  if (!h || /(?:player|entity|ctrl)\./i.test(h) || containsSensitiveTraceLeak(h)) return null;
  return h;
}

/** Strip internal provenance. Public Observation.location.traces shape. */
export function publicTraces(traces: ProjectedTrace[]): ObservationTrace[] {
  return traces.map(({ kind, text, visibility }) => ({ kind, text, visibility }));
}

/** Project current public residue. Stale when source state is gone. */
export function projectRoomTraces(room: TraceRoom | null | undefined): ProjectedTrace[] {
  if (!room || room.hidden) return [];
  const out: ProjectedTrace[] = [];
  const seen = new Set<string>();
  const add = (kind: PlayTraceKind, text: string, source_state_ref: TraceSourceRef) => {
    const t = publicText(text);
    if (!t || seen.has(t) || out.length >= MAX_TRACES) return;
    seen.add(t);
    out.push({ kind, text: t, visibility: "public", source_state_ref });
  };

  const ents = (room.entities || []).filter((e) => !e.hidden && String(e.label || "").trim());
  const byEntity = (a: (typeof ents)[number], b: (typeof ents)[number]) =>
    String(a.label).localeCompare(String(b.label)) ||
    String(a.entity_id || "").localeCompare(String(b.entity_id || ""));
  const isScar = (e: (typeof ents)[number]) =>
    e.scar === true || String(e.entity_type || "").toUpperCase() === "RUIN";
  const scars = ents
    .filter(isScar)
    .sort(byEntity);
  for (const e of scars) {
    if (containsSensitiveTraceLeak(e.label)) continue;
    add("scar", `A scar remains (${e.label}).`, {
      kind: "entity",
      entity_id: String(e.entity_id || ""),
      field: "scar",
    });
  }

  const plates = ents
    .filter((e) => e.last_repair_cycle != null && safePlateHandle(e.last_repair_handle) && e.entity_id)
    .sort(byEntity);
  for (const e of plates) {
    const handle = safePlateHandle(e.last_repair_handle);
    if (!handle) continue;
    add("construction", `A maintenance plate names ${handle} as the last repairer.`, {
      kind: "entity",
      entity_id: String(e.entity_id),
      field: "last_repair",
    });
  }

  const works = ents
    .filter((e) => e.in_progress === true)
    .sort(byEntity);
  for (const e of works) {
    if (containsSensitiveTraceLeak(e.label)) continue;
    add("construction", `Work is unfinished (${e.label}).`, {
      kind: "entity",
      entity_id: String(e.entity_id || ""),
      field: "in_progress",
    });
  }

  const abandoned = ents
    .filter((e) => e.unclaimed === true && !isScar(e))
    .sort(byEntity);
  for (const e of abandoned) {
    // Raw-text-first check BEFORE replacing `-` with spaces so hyphenated keys
    // such as `sk-proj-...` cannot evade leak detection.
    if (containsSensitiveTraceLeak(e.label)) continue;
    add("construction", `The ${String(e.label).replace(/-/g, " ")} is unclaimed.`, {
      kind: "entity",
      entity_id: String(e.entity_id || ""),
      field: "unclaimed",
    });
  }

  const board = room.board && room.board.length ? room.board[room.board.length - 1] : undefined;
  if (board?.text) add("notice", board.text, { kind: "room", field: "board" });
  if (room.shout?.text) add("notice", room.shout.text, { kind: "room", field: "shout" });
  if (room.institution_notice?.text) {
    add("notice", room.institution_notice.text, { kind: "room", field: "institution_notice" });
  }
  if (room.trade_notice?.text) add("notice", room.trade_notice.text, { kind: "room", field: "trade_notice" });

  if (room.public_rumor) {
    add("notice", "A public report concerns this site.", { kind: "room", field: "rumor" });
    if (room.public_rumor.contested) {
      add("notice", "Accounts of this differ.", { kind: "room", field: "rumor" });
    }
  }
  for (const mark of [...(room.org_marks || [])].sort((a, b) =>
    publicOrgName(a.name).localeCompare(publicOrgName(b.name)) || a.org_id.localeCompare(b.org_id))) {
    const name = publicOrgName(mark.name);
    if (!name) continue;
    add("notice", `Marks of ${name} remain here.`, { kind: "org", org_id: mark.org_id, field: "insignia" });
  }
  for (const seat of [...(room.vacant_offices || [])].sort((a, b) =>
    publicOrgName(a.org_name).localeCompare(publicOrgName(b.org_name)) ||
    a.org_id.localeCompare(b.org_id) ||
    sanitizeInlineText(a.office_name).localeCompare(sanitizeInlineText(b.office_name)))) {
    const org_name = publicOrgName(seat.org_name);
    const rawOffice = String(seat.office_name || "");
    if (!org_name || containsSensitiveTraceLeak(rawOffice)) continue;
    const fullOffice = sanitizeInlineText(rawOffice);
    if (!fullOffice || containsSensitiveTraceLeak(fullOffice)) continue;
    const office_name = fullOffice.slice(0, 48);
    if (!office_name || containsSensitiveTraceLeak(office_name)) continue;
    add("notice", `${office_name} of ${org_name} stands vacant.`, {
      kind: "org",
      org_id: seat.org_id,
      field: "memorial",
    });
  }

  return out;
}
