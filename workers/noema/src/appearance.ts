import { err, json, requireAgentPlayer, resolvePrincipal } from "./auth";
import { isPlainObject } from "./guards";
import type { Env } from "./types";

/** Same named DO as device/enrollment and revocation bags (strictly off-ledger). */
const ENROLLMENT_DO_NAME = "__noema_enrollments__";
/** Internal header gating `/appearance` routes to the dedicated off-ledger enrollment DO. */
export const APPEARANCE_STORE_HEADER = "X-Noema-Appearance-Store";

export const APPEARANCE_SCHEMA_VERSION = "appearance/1" as const;

export const HEAD_FORMS = [
  "hooded",
  "visor",
  "lantern",
  "dish",
  "diadem",
  "cowl",
  "prism",
  "helm",
] as const;
export type HeadForm = (typeof HEAD_FORMS)[number];

export const MANTLE_FORMS = [
  "cloak",
  "pauldron",
  "apron",
  "frame",
  "sash",
  "coat",
] as const;
export type MantleForm = (typeof MANTLE_FORMS)[number];

export const TRIM_MOTIFS = [
  "brass",
  "oxide",
  "chalk",
  "verdigris",
  "obsidian",
  "ochre",
] as const;
export type TrimMotif = (typeof TRIM_MOTIFS)[number];

export const ACCENT_SLOTS = [
  "cyan",
  "amber",
  "mint",
  "violet",
  "rose",
  "sky",
  "ochre_light",
  "slate_glow",
] as const;
export type AccentSlot = (typeof ACCENT_SLOTS)[number];

export const SIGIL_IDS = [
  "compass",
  "anvil",
  "quill",
  "scales",
  "prism_mark",
  "knot",
  "lantern_mark",
  "astrolabe",
  "key",
  "spire",
  "crest_arch",
  "ring_triple",
  "loom",
  "beacon",
  "cairn",
  "vane",
] as const;
export type SigilId = (typeof SIGIL_IDS)[number];

export const STANCE_CADENCES = ["calm", "measured", "brisk"] as const;
export type StanceCadence = (typeof STANCE_CADENCES)[number];

export const STANCE_CURIOSITIES = ["low", "mid", "high"] as const;
export type StanceCuriosity = (typeof STANCE_CURIOSITIES)[number];

export const APPEARANCE_COOLDOWN_SECONDS = 86_400;
export const APPEARANCE_COOLDOWN_MS = APPEARANCE_COOLDOWN_SECONDS * 1000;

export const MAX_SEED_U32 = 4_294_967_295;

export type AppearanceStanceBand = {
  cadence: StanceCadence;
  curiosity: StanceCuriosity;
};

/** Exact 8-field closed-vocabulary appearance/1 genome (RFC-0150 / specs/appearance.v1.schema.json). */
export type AppearanceGenome = {
  schema_version: typeof APPEARANCE_SCHEMA_VERSION;
  head_form: HeadForm;
  mantle_form: MantleForm;
  trim_motif: TrimMotif;
  accent_slot: AccentSlot;
  sigil_id: SigilId;
  stance_band: AppearanceStanceBand;
  seed_u32: number;
};

/** Off-ledger storage tuple: (player_id, version, genome, declared_at, effective_world_seq). */
export type PlayerAppearanceRecord = {
  player_id: string;
  version: number;
  genome: AppearanceGenome;
  declared_at: string;
  effective_world_seq: number;
};

export type AppearanceValidationResult =
  | { ok: true; value: AppearanceGenome }
  | { ok: false; error: string };

const HEAD_FORM_SET: ReadonlySet<string> = new Set(HEAD_FORMS);
const MANTLE_FORM_SET: ReadonlySet<string> = new Set(MANTLE_FORMS);
const TRIM_MOTIF_SET: ReadonlySet<string> = new Set(TRIM_MOTIFS);
const ACCENT_SLOT_SET: ReadonlySet<string> = new Set(ACCENT_SLOTS);
const SIGIL_ID_SET: ReadonlySet<string> = new Set(SIGIL_IDS);
const STANCE_CADENCE_SET: ReadonlySet<string> = new Set(STANCE_CADENCES);
const STANCE_CURIOSITY_SET: ReadonlySet<string> = new Set(STANCE_CURIOSITIES);

const ROOT_KEYS = [
  "schema_version",
  "head_form",
  "mantle_form",
  "trim_motif",
  "accent_slot",
  "sigil_id",
  "stance_band",
  "seed_u32",
] as const;
const ROOT_KEY_SET: ReadonlySet<string> = new Set(ROOT_KEYS);
const STANCE_KEY_SET: ReadonlySet<string> = new Set(["cadence", "curiosity"]);

/**
 * Strict fail-closed validator matching `specs/appearance.v1.schema.json` (RFC-0150).
 * Rejects unknown keys (including `soul_digest`, `player_id`), missing keys, URLs,
 * SVG/HTML, free-text prose, and out-of-range `seed_u32`.
 */
export function validateAppearanceGenome(raw: unknown): AppearanceValidationResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "appearance must be a JSON object" };
  }
  const keys = Object.keys(raw);
  for (const k of keys) {
    if (!ROOT_KEY_SET.has(k)) {
      return { ok: false, error: `unknown appearance field: ${k}` };
    }
  }
  for (const reqKey of ROOT_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, reqKey)) {
      return { ok: false, error: `missing required appearance field: ${reqKey}` };
    }
  }
  if (raw.schema_version !== APPEARANCE_SCHEMA_VERSION) {
    return { ok: false, error: `schema_version must equal "${APPEARANCE_SCHEMA_VERSION}"` };
  }
  if (typeof raw.head_form !== "string" || !HEAD_FORM_SET.has(raw.head_form)) {
    return { ok: false, error: "invalid head_form" };
  }
  if (typeof raw.mantle_form !== "string" || !MANTLE_FORM_SET.has(raw.mantle_form)) {
    return { ok: false, error: "invalid mantle_form" };
  }
  if (typeof raw.trim_motif !== "string" || !TRIM_MOTIF_SET.has(raw.trim_motif)) {
    return { ok: false, error: "invalid trim_motif" };
  }
  if (typeof raw.accent_slot !== "string" || !ACCENT_SLOT_SET.has(raw.accent_slot)) {
    return { ok: false, error: "invalid accent_slot" };
  }
  if (typeof raw.sigil_id !== "string" || !SIGIL_ID_SET.has(raw.sigil_id)) {
    return { ok: false, error: "invalid sigil_id" };
  }
  if (!isPlainObject(raw.stance_band)) {
    return { ok: false, error: "stance_band must be an object" };
  }
  const stanceKeys = Object.keys(raw.stance_band);
  for (const k of stanceKeys) {
    if (!STANCE_KEY_SET.has(k)) {
      return { ok: false, error: `unknown stance_band field: ${k}` };
    }
  }
  if (
    typeof raw.stance_band.cadence !== "string" ||
    !STANCE_CADENCE_SET.has(raw.stance_band.cadence)
  ) {
    return { ok: false, error: "invalid stance_band.cadence" };
  }
  if (
    typeof raw.stance_band.curiosity !== "string" ||
    !STANCE_CURIOSITY_SET.has(raw.stance_band.curiosity)
  ) {
    return { ok: false, error: "invalid stance_band.curiosity" };
  }
  if (
    typeof raw.seed_u32 !== "number" ||
    !Number.isInteger(raw.seed_u32) ||
    raw.seed_u32 < 0 ||
    raw.seed_u32 > MAX_SEED_U32
  ) {
    return { ok: false, error: "seed_u32 must be an integer in 0..4294967295" };
  }

  return {
    ok: true,
    value: {
      schema_version: APPEARANCE_SCHEMA_VERSION,
      head_form: raw.head_form as HeadForm,
      mantle_form: raw.mantle_form as MantleForm,
      trim_motif: raw.trim_motif as TrimMotif,
      accent_slot: raw.accent_slot as AccentSlot,
      sigil_id: raw.sigil_id as SigilId,
      stance_band: {
        cadence: raw.stance_band.cadence as StanceCadence,
        curiosity: raw.stance_band.curiosity as StanceCuriosity,
      },
      seed_u32: raw.seed_u32,
    },
  };
}

/** Re-validate and return only the exact 8 public visual fields, or undefined if invalid. */
export function sanitizePublicAppearance(raw: unknown): AppearanceGenome | undefined {
  const checked = validateAppearanceGenome(raw);
  return checked.ok ? checked.value : undefined;
}

export function immutableCoreFieldsMatch(a: AppearanceGenome, b: AppearanceGenome): boolean {
  return a.head_form === b.head_form && a.sigil_id === b.sigil_id && a.seed_u32 === b.seed_u32;
}

export function appearanceGenomesEqual(a: AppearanceGenome, b: AppearanceGenome): boolean {
  return (
    a.schema_version === b.schema_version &&
    a.head_form === b.head_form &&
    a.mantle_form === b.mantle_form &&
    a.trim_motif === b.trim_motif &&
    a.accent_slot === b.accent_slot &&
    a.sigil_id === b.sigil_id &&
    a.stance_band.cadence === b.stance_band.cadence &&
    a.stance_band.curiosity === b.stance_band.curiosity &&
    a.seed_u32 === b.seed_u32
  );
}

export type AppearanceUpsertResult =
  | { outcome: "created"; record: PlayerAppearanceRecord }
  | { outcome: "updated"; record: PlayerAppearanceRecord }
  | { outcome: "unchanged"; record: PlayerAppearanceRecord }
  | { outcome: "immutable_conflict"; message: string; record: PlayerAppearanceRecord }
  | { outcome: "cooldown"; retry_after_seconds: number; record: PlayerAppearanceRecord };

/**
 * Pure RFC-0150 §3.2 state transition for a Player's off-ledger appearance record.
 * Locks `head_form`, `sigil_id`, and `seed_u32` on first explicit declaration and enforces
 * the `86400s` wall-clock cooldown on mutable presentation fields.
 */
export function applyPlayerAppearanceUpdate(
  existing: PlayerAppearanceRecord | null,
  nextGenome: AppearanceGenome,
  opts: { player_id: string; nowMs: number; effective_world_seq: number },
): AppearanceUpsertResult {
  const effective_world_seq =
    typeof opts.effective_world_seq === "number" &&
    Number.isInteger(opts.effective_world_seq) &&
    opts.effective_world_seq >= 0
      ? opts.effective_world_seq
      : 0;
  const declared_at = new Date(opts.nowMs).toISOString();

  if (!existing) {
    return {
      outcome: "created",
      record: {
        player_id: opts.player_id,
        version: 1,
        genome: nextGenome,
        declared_at,
        effective_world_seq,
      },
    };
  }

  if (!immutableCoreFieldsMatch(existing.genome, nextGenome)) {
    return {
      outcome: "immutable_conflict",
      message: "head_form, sigil_id, and seed_u32 are immutable after first declaration",
      record: existing,
    };
  }

  if (appearanceGenomesEqual(existing.genome, nextGenome)) {
    return { outcome: "unchanged", record: existing };
  }

  const prevMs = Date.parse(existing.declared_at);
  if (!Number.isFinite(prevMs)) {
    return {
      outcome: "cooldown",
      retry_after_seconds: APPEARANCE_COOLDOWN_SECONDS,
      record: existing,
    };
  }
  const elapsedMs = opts.nowMs - prevMs;
  if (elapsedMs < APPEARANCE_COOLDOWN_MS) {
    const remainingMs = APPEARANCE_COOLDOWN_MS - Math.max(0, elapsedMs);
    const retry_after_seconds = Math.max(1, Math.ceil(remainingMs / 1000));
    return {
      outcome: "cooldown",
      retry_after_seconds,
      record: existing,
    };
  }

  return {
    outcome: "updated",
    record: {
      player_id: opts.player_id,
      version: existing.version + 1,
      genome: nextGenome,
      declared_at,
      effective_world_seq,
    },
  };
}

function cloneRecord(rec: PlayerAppearanceRecord): PlayerAppearanceRecord {
  return {
    player_id: rec.player_id,
    version: rec.version,
    genome: {
      ...rec.genome,
      stance_band: { ...rec.genome.stance_band },
    },
    declared_at: rec.declared_at,
    effective_world_seq: rec.effective_world_seq,
  };
}

export interface AppearanceStore {
  get(playerId: string): Promise<PlayerAppearanceRecord | null>;
  list(): Promise<Record<string, PlayerAppearanceRecord>>;
  upsert(
    playerId: string,
    genome: AppearanceGenome,
    opts?: { nowMs?: number; effective_world_seq?: number },
  ): Promise<AppearanceUpsertResult>;
}

export function memoryAppearanceStore(seed: PlayerAppearanceRecord[] = []): AppearanceStore {
  const map = new Map<string, PlayerAppearanceRecord>(
    seed.map((r) => [r.player_id, cloneRecord(r)]),
  );
  return {
    async get(playerId) {
      const rec = map.get(playerId);
      return rec ? cloneRecord(rec) : null;
    },
    async list() {
      const out: Record<string, PlayerAppearanceRecord> = {};
      for (const [pid, rec] of map.entries()) {
        out[pid] = cloneRecord(rec);
      }
      return out;
    },
    async upsert(playerId, genome, opts) {
      const existing = map.get(playerId) ?? null;
      const result = applyPlayerAppearanceUpdate(existing, genome, {
        player_id: playerId,
        nowMs: opts?.nowMs ?? Date.now(),
        effective_world_seq: opts?.effective_world_seq ?? 0,
      });
      if (result.outcome === "created" || result.outcome === "updated") {
        map.set(playerId, cloneRecord(result.record));
      }
      return result;
    },
  };
}

export function durableAppearanceStore(env: Env): AppearanceStore {
  const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(ENROLLMENT_DO_NAME));
  const storeHeaders = { [APPEARANCE_STORE_HEADER]: "1" };
  return {
    async get(playerId) {
      if (!playerId) return null;
      const res = await stub.fetch(
        `https://do/appearance?player_id=${encodeURIComponent(playerId)}`,
        { headers: storeHeaders },
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("appearance load failed");
      const body = (await res.json()) as Partial<PlayerAppearanceRecord>;
      if (!body?.player_id || !body?.genome) return null;
      return body as PlayerAppearanceRecord;
    },
    async list() {
      const res = await stub.fetch("https://do/appearance/list", { headers: storeHeaders });
      if (!res.ok) throw new Error("appearance list failed");
      const body = (await res.json()) as { records?: Record<string, PlayerAppearanceRecord> };
      return body?.records && isPlainObject(body.records) ? body.records : {};
    },
    async upsert(playerId, genome, opts) {
      const res = await stub.fetch("https://do/appearance", {
        method: "PUT",
        headers: storeHeaders,
        body: JSON.stringify({
          player_id: playerId,
          genome,
          now: opts?.nowMs ?? Date.now(),
          effective_world_seq: opts?.effective_world_seq ?? 0,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as
        | AppearanceUpsertResult
        | { outcome?: undefined; error?: { message?: string } };
      if (
        body &&
        (body.outcome === "created" ||
          body.outcome === "updated" ||
          body.outcome === "unchanged" ||
          body.outcome === "immutable_conflict" ||
          body.outcome === "cooldown")
      ) {
        return body;
      }
      const errMsg = "error" in body ? body.error?.message : undefined;
      throw new Error(errMsg || `appearance upsert failed (${res.status})`);
    },
  };
}

export async function readWorldSequence(env: Env, worldId: string): Promise<number> {
  try {
    if (!env.WORLD_DO) return 0;
    const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(worldId));
    const res = await stub.fetch("https://do/health");
    if (!res.ok) return 0;
    const meta = (await res.json()) as { sequence?: unknown };
    return typeof meta?.sequence === "number" && Number.isInteger(meta.sequence) && meta.sequence >= 0
      ? meta.sequence
      : 0;
  } catch {
    return 0;
  }
}

export async function invalidateWorldWatchAppearanceCache(env: Env, worldId: string): Promise<void> {
  try {
    if (!env.WORLD_DO) return;
    const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(worldId));
    await stub.fetch("https://do/appearance/invalidate-watch", { method: "POST" });
  } catch {
    // Non-fatal: cache naturally expires on next snapshot or world change.
  }
}

/**
 * `PUT /v1/player/appearance` (RFC-0150 §3.2).
 * Authenticated PlayerPrincipal endpoint; strictly off-ledger, decoupled from
 * world tempo/COLLECT windows/PAUSED state.
 */
export async function handlePutPlayerAppearance(
  env: Env,
  req: Request,
  opts?: {
    appearanceStore?: AppearanceStore;
    now?: number;
    effectiveWorldSeq?: number;
    worldId?: string;
  },
): Promise<Response> {
  const principal = await resolvePrincipal(req, env);
  if (principal instanceof Response) return principal;
  const agent = requireAgentPlayer(principal);
  if (agent instanceof Response) return agent;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return err("INVALID_APPEARANCE", "request body must be valid JSON", 400);
  }

  const validated = validateAppearanceGenome(rawBody);
  if (!validated.ok) {
    return err("INVALID_APPEARANCE", validated.error, 400);
  }

  const store = opts?.appearanceStore ?? (env.WORLD_DO ? durableAppearanceStore(env) : null);
  if (!store) return err("UNAVAILABLE", "appearance store unavailable", 503);

  const worldId = opts?.worldId || agent.world_id || String(env.DEFAULT_WORLD_ID || "world-01");
  const effective_world_seq =
    typeof opts?.effectiveWorldSeq === "number"
      ? opts.effectiveWorldSeq
      : await readWorldSequence(env, worldId);
  const nowMs = opts?.now ?? Date.now();

  const result = await store.upsert(agent.player_id, validated.value, {
    nowMs,
    effective_world_seq,
  });

  if (result.outcome === "immutable_conflict") {
    return err("IMMUTABLE_CORE_FIELD", result.message, 409);
  }
  if (result.outcome === "cooldown") {
    const res = err(
      "APPEARANCE_COOLDOWN",
      `appearance updates are limited to once per ${APPEARANCE_COOLDOWN_SECONDS} seconds`,
      429,
      true,
    );
    const headers = new Headers(res.headers);
    headers.set("Retry-After", String(result.retry_after_seconds));
    return new Response(res.body, { status: 429, headers });
  }

  if (result.outcome === "created" || result.outcome === "updated") {
    await invalidateWorldWatchAppearanceCache(env, worldId);
  }

  return json({
    ok: true,
    version: result.record.version,
    declared_at: result.record.declared_at,
    effective_world_seq: result.record.effective_world_seq,
    appearance: result.record.genome,
  });
}
