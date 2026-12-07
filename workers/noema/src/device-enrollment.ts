import { loginRedirectOrigin, resolveAdmin } from "./admin-auth";
import {
  invalidateWorldWatchAppearanceCache,
  readWorldSequence,
  sanitizePublicAppearance,
  validateAppearanceGenome,
  type AppearanceGenome,
  type AppearanceStore,
} from "./appearance";
import { err, INTERNAL_TEST_WORLD_PROVENANCE, json, mintControllerToken, resolvePrincipal } from "./auth";
import { hasTransactionalProvider, sendTransactionalEmail } from "./email-provider";
import { isHumanPrincipal } from "./types";
import type { AdminPrincipal, Env, HumanPrincipal, Principal } from "./types";

export { INTERNAL_TEST_WORLD_PROVENANCE };

/** Observed label when an Admin Bearer session approves or denies a device code. */
export const ADMIN_SESSION_APPROVER = "admin_session";

/** Observed label when the isolated test-world harness approves a device code (ADR-015). */
export const TEST_HARNESS_APPROVER_ID = "test-harness";

/** Header carrying the dedicated secret for isolated test-world device auto-approval. */
export const TEST_APPROVER_SECRET_HEADER = "X-Noema-Test-Approver-Secret";

export const GAME_SCOPES = [
  "noema.player.read",
  "noema.world.observe",
  "noema.action.submit",
] as const;

// Async human approval is the normal case: an operator is rarely at the keyboard
// at the instant an agent mints a code. Ten minutes was too short to be workable
// and produced repeated expired-unapproved enrollments. Thirty minutes matches
// common device-flow TTLs and keeps the phishing window bounded.
export const DEVICE_TTL_MS = 30 * 60 * 1000;
export const DEVICE_TTL_SECONDS = Math.floor(DEVICE_TTL_MS / 1000);
export const DEVICE_POLL_INTERVAL_SECONDS = 5;
/** Grace window after `expires_at` before expired device records are pruned on subsequent writes. */
export const DEVICE_PRUNE_GRACE_MS = 60 * 60 * 1000;

export type DeviceStatus = "pending" | "approved" | "denied" | "expired" | "redeemed";

export type DeviceRecord = {
  /** SHA-256 hex digest of the issued raw device_code. Raw device_code is never persisted. */
  device_code_hash: string;
  user_code: string;
  scopes: string[];
  runtime: string;
  status: DeviceStatus;
  player_id: string | null;
  controller_id: string | null;
  approver_id?: string;
  /** Observed authentication method of the approver (`email_magic_link`, `admin_session`, `internal_test_world`, …). */
  approver_amr?: string;
  /** Optional world scope when approved for an isolated `test.*` world (ADR-015). */
  approved_world_id?: string;
  /** Optional provenance claim recorded by test-harness approval (`internal_test_world`). */
  provenance?: string;
  owner_email?: string;
  review_token_hash?: string;
  review_token_expires_at?: string;
  review_world_id?: string;
  review_runtime?: string;
  review_scopes?: string[];
  review_owner_email?: string;
  /** Non-secret evidence created only after explicit human approval. */
  approval_receipt?: string;
  /** Non-secret evidence that this Controller had an independent enrollment. */
  independent_control_receipt?: string;
  /** Digest binding the evidence to this opaque Controller id. */
  controller_binding_digest?: string;
  /** Optional validated RFC-0150 appearance/1 genome staged until human approval. */
  appearance?: AppearanceGenome;
  approved_at?: string;
  issued_at: string;
  expires_at: string;
};

export type DeviceRedeemResult =
  | { outcome: "not_found" }
  | { outcome: "pending"; record: DeviceRecord }
  | { outcome: "expired"; record: DeviceRecord }
  | { outcome: "denied"; record: DeviceRecord }
  | { outcome: "already_redeemed"; record: DeviceRecord }
  | { outcome: "missing_binding"; record: DeviceRecord }
  | { outcome: "redeemed"; record: DeviceRecord };

export interface DeviceStore {
  put(rec: DeviceRecord, opts?: { now?: number }): Promise<void>;
  getByDeviceCode(deviceCode: string): Promise<DeviceRecord | null>;
  getByUserCode(userCode: string): Promise<DeviceRecord | null>;
  getByReviewTokenHash?(hash: string): Promise<DeviceRecord | null>;
  redeemByDeviceCode?(deviceCode: string, now?: number): Promise<DeviceRedeemResult>;
}

/** Raised when a write attempts to overwrite a non-pending (approved/denied/expired/redeemed) device record. */
export class DeviceStateConflictError extends Error {
  readonly code = "INVALID_STATE";
  readonly status = 409;
  readonly existingStatus: DeviceStatus;
  constructor(existingStatus: DeviceStatus) {
    super(`device enrollment is ${existingStatus}`);
    this.name = "DeviceStateConflictError";
    this.existingStatus = existingStatus;
  }
}

async function putDeviceOrConflict(
  store: DeviceStore,
  rec: DeviceRecord,
  opts?: { now?: number },
): Promise<Response | null> {
  try {
    await store.put(rec, opts);
    return null;
  } catch (e) {
    if (e instanceof DeviceStateConflictError) {
      return err("NOT_AUTHORIZED", e.message, 409);
    }
    throw e;
  }
}

/** Strip raw secrets (`device_code`, `access_token`) so they are never persisted or echoed from storage. */
export function sanitizeDeviceRecord(rec: DeviceRecord): DeviceRecord {
  const copy = { ...rec } as DeviceRecord & { device_code?: unknown; access_token?: unknown };
  delete copy.device_code;
  delete copy.access_token;
  return copy;
}

/** Remove device entries whose `expires_at + graceMs <= now` so the store cannot grow unbounded. */
export function pruneExpiredDeviceRecords(
  bag: Record<string, DeviceRecord>,
  now: number,
  graceMs = DEVICE_PRUNE_GRACE_MS,
  preserveKey?: string,
): number {
  let pruned = 0;
  for (const [key, rec] of Object.entries(bag)) {
    if (preserveKey && key === preserveKey) continue;
    const exp = Date.parse(rec?.expires_at || "");
    if (Number.isFinite(exp) && exp + graceMs <= now) {
      delete bag[key];
      pruned += 1;
    }
  }
  return pruned;
}

export function memoryDeviceStore(seed: DeviceRecord[] = []): DeviceStore {
  const byHash = new Map(seed.map((r) => [r.device_code_hash, sanitizeDeviceRecord(r)]));
  const pruneMap = (now: number, preserveHash?: string) => {
    for (const [hash, rec] of byHash.entries()) {
      if (preserveHash && hash === preserveHash) continue;
      const exp = Date.parse(rec.expires_at);
      if (Number.isFinite(exp) && exp + DEVICE_PRUNE_GRACE_MS <= now) {
        byHash.delete(hash);
      }
    }
  };
  return {
    async put(rec, opts) {
      const clean = sanitizeDeviceRecord(rec);
      const existing = byHash.get(clean.device_code_hash);
      if (existing && existing.status !== "pending") {
        throw new DeviceStateConflictError(existing.status);
      }
      const now = opts?.now ?? Date.now();
      pruneMap(now, clean.device_code_hash);
      byHash.set(clean.device_code_hash, clean);
    },
    async getByDeviceCode(code) {
      if (!code) return null;
      const hash = await hashDeviceSecret(code);
      const rec = byHash.get(hash);
      return rec ? { ...rec } : null;
    },
    async getByUserCode(userCode) {
      const norm = normalizeUserCode(userCode);
      for (const rec of byHash.values()) {
        if (rec.user_code === norm) return { ...rec };
      }
      return null;
    },
    async getByReviewTokenHash(hash) {
      for (const rec of byHash.values()) {
        if (rec.review_token_hash === hash) return { ...rec };
      }
      return null;
    },
    async redeemByDeviceCode(code, now = Date.now()) {
      if (!code) return { outcome: "not_found" };
      const hash = await hashDeviceSecret(code);
      // Synchronous check-and-transition below prevents concurrent double-redemption.
      const rec = byHash.get(hash);
      if (!rec) return { outcome: "not_found" };
      const expired = Number.isFinite(Date.parse(rec.expires_at)) && Date.parse(rec.expires_at) <= now;
      if (rec.status === "pending") {
        if (expired) {
          const next = sanitizeDeviceRecord({ ...rec, status: "expired" });
          pruneMap(now, hash);
          byHash.set(hash, next);
          return { outcome: "expired", record: { ...next } };
        }
        return { outcome: "pending", record: { ...rec } };
      }
      if (rec.status === "expired") {
        return { outcome: "expired", record: { ...rec } };
      }
      if (rec.status === "denied") {
        return { outcome: "denied", record: { ...rec } };
      }
      if (rec.status === "redeemed") {
        return { outcome: "already_redeemed", record: { ...rec } };
      }
      if (rec.status === "approved") {
        if (expired) {
          const next = sanitizeDeviceRecord({ ...rec, status: "expired" });
          pruneMap(now, hash);
          byHash.set(hash, next);
          return { outcome: "expired", record: { ...next } };
        }
        if (!rec.player_id || !rec.controller_id) {
          return { outcome: "missing_binding", record: { ...rec } };
        }
        const redeemed = sanitizeDeviceRecord({ ...rec, status: "redeemed" });
        pruneMap(now, hash);
        byHash.set(hash, redeemed);
        return { outcome: "redeemed", record: { ...redeemed } };
      }
      return { outcome: "already_redeemed", record: { ...rec } };
    },
  };
}

/** Accept DO JSON only when it looks like a single DeviceRecord (not a list bag). */
export function parseDeviceRecord(data: unknown): DeviceRecord | null {
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  if (Array.isArray(o.records)) return null;
  if (typeof o.device_code_hash !== "string" || !o.device_code_hash) return null;
  if (typeof o.user_code !== "string") return null;
  if (typeof o.status !== "string") return null;
  return sanitizeDeviceRecord(o as unknown as DeviceRecord);
}

export function durableDeviceStore(env: Env): DeviceStore {
  const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName("__noema_enrollments__"));
  return {
    async put(rec, opts) {
      const clean = sanitizeDeviceRecord(rec);
      const query =
        typeof opts?.now === "number" && Number.isFinite(opts.now) ? `?now=${encodeURIComponent(String(opts.now))}` : "";
      const res = await stub.fetch(`https://do/device${query}`, { method: "PUT", body: JSON.stringify(clean) });
      if (res.status === 409) {
        const body = (await res.json().catch(() => ({}))) as { status?: DeviceStatus };
        throw new DeviceStateConflictError(body.status || "redeemed");
      }
      if (!res.ok) throw new Error("device persist failed");
    },
    async getByDeviceCode(deviceCode) {
      if (!deviceCode) return null;
      const hash = await hashDeviceSecret(deviceCode);
      const res = await stub.fetch(`https://do/device?device_code_hash=${encodeURIComponent(hash)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("device load failed");
      return parseDeviceRecord(await res.json());
    },
    async getByUserCode(userCode) {
      const res = await stub.fetch(`https://do/device?user_code=${encodeURIComponent(userCode)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("device load failed");
      return parseDeviceRecord(await res.json());
    },
    async getByReviewTokenHash(hash) {
      const res = await stub.fetch(`https://do/device?review_token_hash=${encodeURIComponent(hash)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("device load failed");
      return parseDeviceRecord(await res.json());
    },
    async redeemByDeviceCode(deviceCode, now = Date.now()) {
      if (!deviceCode) return { outcome: "not_found" };
      const hash = await hashDeviceSecret(deviceCode);
      const res = await stub.fetch("https://do/device/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ device_code_hash: hash, now }),
      });
      if (res.status === 404) return { outcome: "not_found" };
      if (!res.ok && res.status !== 409) throw new Error("device redeem failed");
      const data = (await res.json().catch(() => null)) as { outcome?: string; record?: unknown } | null;
      if (!data || data.outcome === "not_found") return { outcome: "not_found" };
      const record = parseDeviceRecord(data.record);
      if (!record) return { outcome: "not_found" };
      switch (data.outcome) {
        case "pending":
        case "expired":
        case "denied":
        case "already_redeemed":
        case "missing_binding":
        case "redeemed":
          return { outcome: data.outcome, record };
        default:
          throw new Error("device redeem invalid outcome");
      }
    },
  };
}

export function normalizeOwnerEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function normalizeUserCode(raw: string): string {
  const hex = raw.replace(/[^a-fA-F0-9]/g, "").toUpperCase();
  if (hex.length !== 8) return raw.trim().toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

/** Drop unknown/admin scopes from requests; always persist the full default set. */
export function filterGameScopes(_input?: string[]): string[] {
  // Consent echo and JWT mint both use all GAME_SCOPES; never store a subset.
  return [...GAME_SCOPES];
}

export async function hashDeviceSecret(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomUserCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

function randomDeviceCode(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomReviewToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function reviewSecret(env: Env): string | null {
  return String((env as unknown as { DEVICE_REVIEW_TOKEN_SECRET?: string }).DEVICE_REVIEW_TOKEN_SECRET || "").trim() || null;
}

/** Review mail can `sent` only when both the HMAC secret and Resend are present. */
export function deviceReviewEmailReady(env: Env): boolean {
  return Boolean(reviewSecret(env) && hasTransactionalProvider(env));
}

async function hashReviewToken(env: Env, token: string): Promise<string | null> {
  const secret = reviewSecret(env);
  if (!secret) return null;
  return hashDeviceSecret(`${secret}:${token}`);
}

export function verificationUri(env: Env, req: Request): string {
  if ((env.NOEMA_ENV || "").toLowerCase() === "production") return "https://noema.guru/connect";
  return `${loginRedirectOrigin(env, req).replace(/\/$/, "")}/connect`;
}

export function allocateDeviceControllerId(): string {
  return `ctrl.device.${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/** Canonical Agent Player id for a CONNECT device Controller. */
export function playerIdFromDeviceController(controllerId: string): string | null {
  if (!/^ctrl\.device\./i.test(controllerId)) return null;
  const slug = controllerId.replace(/^ctrl\./i, "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
  return slug ? `player.${slug}` : null;
}

// ---------------------------------------------------------------------------
// Gate B: multi-controller enrollment support (3+ independent external controllers)
// ---------------------------------------------------------------------------

export type AgentEnrollmentRequest = {
  label: string;
  runtime?: string;
  scopes?: string[];
  owner_email?: string;
};

export type AgentEnrollmentReceipt = {
  label: string;
  controller_id: string;
  player_id: string | null;
  /** Opaque binding digest for Gate B evidence. sha256 of controller_id. */
  controller_binding_digest: string;
  status: "PENDING" | "DUPLICATE" | "CONTENTION";
};

export type DeviceApprovalReceipt = {
  /** Device-flow acknowledgment fields; the cohort runner owns its full run receipt. */
  approved: true;
  enrollment_status: "COMPLETE";
  controller_id: string;
  player_id: string;
  approval_receipt: string;
  independent_control_receipt: string;
  controller_binding_digest: string;
};

export type BatchEnrollmentResult = {
  receipts: AgentEnrollmentReceipt[];
  /** Controllers that share a controller_id (should never happen; fail-closed). */
  contention: string[];
};

/**
 * Gate B: allocate enrollment receipts for a batch of three independent external
 * Agent Controllers. Each controller must have a distinct label and receives a
 * distinct controller_id + player_id. Duplicate labels or colliding controller
 * ids are flagged as CONTENTION (fail-closed: the batch is still returned so
 * the caller can inspect and reject).
 *
 * This does NOT start device-flow or write to a store — use startDeviceEnrollment
 * for each receipt after human approval.
 */
export async function requestAgentEnrollment(
  requests: AgentEnrollmentRequest[],
): Promise<BatchEnrollmentResult> {
  const receipts: AgentEnrollmentReceipt[] = [];
  const contention: string[] = [];
  const seenLabels = new Set<string>();
  const seenControllerIds = new Set<string>();

  for (const req of requests) {
    const label = String(req.label || "").trim();
    const isDuplicateLabel = seenLabels.has(label);
    seenLabels.add(label);

    const controller_id = allocateDeviceControllerId();
    const isDuplicateController = seenControllerIds.has(controller_id);
    seenControllerIds.add(controller_id);

    const player_id = playerIdFromDeviceController(controller_id);
    const controller_binding_digest = await sha256Hex(controller_id);

    let status: AgentEnrollmentReceipt["status"] = "PENDING";
    if (isDuplicateLabel || isDuplicateController) {
      status = isDuplicateLabel ? "DUPLICATE" : "CONTENTION";
      contention.push(controller_id);
    }

    receipts.push({ label, controller_id, player_id, controller_binding_digest, status });
  }

  return { receipts, contention };
}

/** Verify that a batch enrollment result satisfies Gate B independence requirements:
 *  - exactly `count` receipts (default 3)
 *  - all PENDING (no DUPLICATE or CONTENTION)
 *  - all controller_ids, player_ids, and labels are distinct
 */
export function verifyEnrollmentIndependence(
  result: BatchEnrollmentResult,
  count = 3,
): { ok: boolean; reason?: string } {
  if (!Number.isInteger(count) || count <= 0) {
    return { ok: false, reason: "required receipt count must be a positive integer" };
  }
  if (result.receipts.length !== count) {
    return { ok: false, reason: `need exactly ${count} receipts, got ${result.receipts.length}` };
  }
  if (result.contention.length > 0) {
    return { ok: false, reason: `contention detected: ${result.contention.join(", ")}` };
  }
  const labels = result.receipts.map((r) => r.label);
  const controllerIds = result.receipts.map((r) => r.controller_id);
  const playerIds = result.receipts.map((r) => r.player_id);
  if (labels.some((value) => !value)) return { ok: false, reason: "empty label" };
  if (controllerIds.some((value) => typeof value !== "string" || !value)) {
    return { ok: false, reason: "missing controller_id" };
  }
  if (playerIds.some((value) => typeof value !== "string" || !value)) {
    return { ok: false, reason: "missing player_id" };
  }
  if (new Set(labels).size !== labels.length) return { ok: false, reason: "duplicate labels" };
  if (new Set(controllerIds).size !== controllerIds.length) return { ok: false, reason: "duplicate controller_ids" };
  if (new Set(playerIds).size !== playerIds.length) return { ok: false, reason: "duplicate player_ids" };
  if (result.receipts.some((r) => r.status !== "PENDING")) {
    return { ok: false, reason: "non-pending receipt in batch" };
  }
  return { ok: true };
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomOpaqueReceipt(prefix: string): string {
  return `${prefix}.${randomReviewToken()}`;
}

function approvalReceiptFor(
  rec: DeviceRecord,
  controller_id: string,
  player_id: string,
): DeviceApprovalReceipt {
  return {
    approved: true,
    enrollment_status: "COMPLETE",
    controller_id,
    player_id,
    approval_receipt: rec.approval_receipt || randomOpaqueReceipt("approval"),
    independent_control_receipt: rec.independent_control_receipt || randomOpaqueReceipt("receipt"),
    controller_binding_digest: rec.controller_binding_digest || "",
  };
}

function approvalFields(receipt: DeviceApprovalReceipt, approved_at: string): Pick<
  DeviceRecord,
  "approval_receipt" | "independent_control_receipt" | "controller_binding_digest" | "approved_at"
> {
  return {
    approval_receipt: receipt.approval_receipt,
    independent_control_receipt: receipt.independent_control_receipt,
    controller_binding_digest: receipt.controller_binding_digest,
    approved_at,
  };
}

/**
 * Verify the evidence produced by three completed device enrollments.
 * Approved and redeemed records are complete; pending, denied, and expired
 * records cannot establish Gate B enrollment. This is evidence-only and does
 * not mutate a store or grant authority.
 */
export async function verifyApprovedDeviceEnrollments(
  records: readonly DeviceRecord[],
  count = 3,
): Promise<{ ok: boolean; reason?: string }> {
  if (!Number.isInteger(count) || count <= 0) {
    return { ok: false, reason: "required enrollment count must be a positive integer" };
  }
  if (records.length !== count) {
    return { ok: false, reason: `need exactly ${count} enrollments, got ${records.length}` };
  }
  const controllerIds = records.map((record) => record.controller_id);
  const playerIds = records.map((record) => record.player_id);
  const approvalReceipts = records.map((record) => record.approval_receipt);
  const independenceReceipts = records.map((record) => record.independent_control_receipt);
  if (records.some((record) => record.status !== "approved" && record.status !== "redeemed")) {
    return { ok: false, reason: "all enrollments must be approved or redeemed" };
  }
  if (controllerIds.some((value) => typeof value !== "string" || !value)) {
    return { ok: false, reason: "controller binding missing" };
  }
  if (playerIds.some((value) => typeof value !== "string" || !value)) {
    return { ok: false, reason: "player binding missing" };
  }
  if (approvalReceipts.some((value) => typeof value !== "string" || !value)) {
    return { ok: false, reason: "human approval receipt missing" };
  }
  if (independenceReceipts.some((value) => typeof value !== "string" || !value)) {
    return { ok: false, reason: "independence receipt missing" };
  }
  if (new Set(controllerIds).size !== records.length) {
    return { ok: false, reason: "contention detected: duplicate controller_ids" };
  }
  if (new Set(playerIds).size !== records.length) {
    return { ok: false, reason: "contention detected: duplicate player_ids" };
  }
  if (new Set(approvalReceipts).size !== records.length) {
    return { ok: false, reason: "duplicate human approval receipts" };
  }
  if (new Set(independenceReceipts).size !== records.length) {
    return { ok: false, reason: "duplicate independence receipts" };
  }
  for (const record of records) {
    if (record.player_id !== playerIdFromDeviceController(record.controller_id!)) {
      return { ok: false, reason: "player/controller binding mismatch" };
    }
    if (record.controller_binding_digest !== await sha256Hex(record.controller_id!)) {
      return { ok: false, reason: "controller binding digest mismatch" };
    }
  }
  return { ok: true };
}

export async function startDeviceEnrollment(
  env: Env,
  req: Request,
  body: { metadata?: { runtime?: string; appearance?: unknown }; scopes?: string[]; owner_email?: string },
  opts?: { store?: DeviceStore; now?: number; fetchImpl?: typeof fetch },
): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  let appearance: AppearanceGenome | undefined;
  if (
    body.metadata &&
    typeof body.metadata === "object" &&
    Object.prototype.hasOwnProperty.call(body.metadata, "appearance") &&
    body.metadata.appearance !== undefined
  ) {
    const validated = validateAppearanceGenome(body.metadata.appearance);
    if (!validated.ok) {
      return err("INVALID_APPEARANCE", validated.error, 400);
    }
    appearance = validated.value;
  }
  const now = opts?.now ?? Date.now();
  const device_code = randomDeviceCode();
  const owner_email = normalizeOwnerEmail(body.owner_email);
  const runtime = String(body.metadata?.runtime || "external").slice(0, 64);
  const scopes = filterGameScopes(body.scopes);
  const world = String(env.DEFAULT_WORLD_ID || "world-01");
  const rec: DeviceRecord = {
    device_code_hash: await hashDeviceSecret(device_code),
    user_code: randomUserCode(),
    scopes,
    runtime,
    status: "pending",
    player_id: null,
    controller_id: allocateDeviceControllerId(),
    ...(appearance ? { appearance } : {}),
    issued_at: new Date(now).toISOString(),
    expires_at: new Date(now + DEVICE_TTL_MS).toISOString(),
  };
  let review_token: string | null = null;
  if (owner_email) {
    review_token = randomReviewToken();
    const review_token_hash = await hashReviewToken(env, review_token);
    if (review_token_hash) {
      rec.owner_email = owner_email;
      rec.review_token_hash = review_token_hash;
      rec.review_token_expires_at = rec.expires_at;
      rec.review_world_id = world;
      rec.review_runtime = runtime;
      rec.review_scopes = [...scopes];
      rec.review_owner_email = owner_email;
    }
  }
  await store.put(rec, { now });
  let review_delivery: "not_requested" | "sent" | "failed" | "unconfigured" = owner_email ? "unconfigured" : "not_requested";
  if (owner_email && review_token && rec.review_token_hash) {
    const base = verificationUri(env, req).replace(/\/connect$/, "");
    const review = `${base}/v1/auth/device/review?token=${encodeURIComponent(review_token)}`;
    try {
      const sent = await sendTransactionalEmail(env, {
        from: "Noema <no-reply@noema.guru>",
        to: owner_email,
        subject: `Review Noema Controller connection for ${runtime}`,
        text: `Review: ${review}\n\nOne human click opens a review page. It does not approve until you press Approve on that page. Deny is available there too.\nWorld: ${world}\nRuntime: ${runtime}\nScopes: ${scopes.join(", ")}`,
        html: `<p>A Controller is requesting access to <strong>${world}</strong>.</p><p>Runtime: ${runtime}</p><p><a href="${review}">Review request</a></p><p>Opening the link only renders a review page; explicit Approve or Deny is required.</p>`,
        tag: "device-enrollment-review",
      }, opts?.fetchImpl || fetch);
      review_delivery = "sent";
      console.info("device_enrollment_review_email_sent", { provider: sent.provider, message_id: sent.messageId, world, runtime });
    } catch (e) {
      review_delivery = "failed";
      console.warn("device_enrollment_review_email_failed", { world, runtime, reason: e instanceof Error ? e.message : "error" });
    }
  } else if (owner_email && !reviewSecret(env)) {
    console.warn("device_enrollment_review_secret_absent", { world, runtime });
  }
  return json({
    device_code,
    user_code: rec.user_code,
    controller_id: rec.controller_id,
    verification_uri: verificationUri(env, req),
    expires_in: DEVICE_TTL_SECONDS,
    interval: DEVICE_POLL_INTERVAL_SECONDS,
    scopes: rec.scopes,
    review_delivery,
  });
}

async function reviewRecord(env: Env, store: DeviceStore, token?: string): Promise<DeviceRecord | Response> {
  const hash = token ? await hashReviewToken(env, token) : null;
  if (!hash || !store.getByReviewTokenHash) return err("NOT_AUTHORIZED", "invalid or expired review token", 401);
  const rec = await store.getByReviewTokenHash(hash);
  if (!rec) return err("NOT_AUTHORIZED", "invalid or expired review token", 401);
  const exact = rec.review_world_id === String(env.DEFAULT_WORLD_ID || "world-01") && rec.review_runtime === rec.runtime && JSON.stringify(rec.review_scopes || []) === JSON.stringify(rec.scopes || []) && Boolean(rec.owner_email) && rec.review_owner_email === rec.owner_email;
  if (!exact) return err("NOT_AUTHORIZED", "invalid or expired review token", 401);
  return rec;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c] || c);
}

export async function reviewDevicePage(env: Env, req: Request, opts?: { store?: DeviceStore; now?: number }): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const token = new URL(req.url).searchParams.get("token") || "";
  const rec = await reviewRecord(env, store, token || undefined);
  if (rec instanceof Response) return rec;
  const status = await effectiveDeviceStatus(rec, opts?.now ?? Date.now());
  const disabled = status === "pending" ? "" : " disabled";
  const body = `<!doctype html><html><head><meta charset="utf-8"><title>Review Noema agent connection</title></head><body>
    <main>
      <h1>Review agent connection</h1>
      <p>Opening this link does not approve or deny anything. Email scanners and previews only see this page.</p>
      <p>Humans approve; agents inhabit after approval. If approved, the agent automatically receives credentials through device polling. Credentials never appear in this email or browser page.</p>
      <dl>
        <dt>World</dt><dd>${escapeHtml(rec.review_world_id || "world-01")}</dd>
        <dt>Runtime</dt><dd>${escapeHtml(rec.runtime)}</dd>
        <dt>Status</dt><dd>${escapeHtml(status)}</dd>
        <dt>Expires</dt><dd>${escapeHtml(rec.expires_at)}</dd>
      </dl>
      <form method="post" action="/v1/auth/device/review/approve"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit"${disabled}>Approve</button></form>
      <form method="post" action="/v1/auth/device/review/deny"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit"${disabled}>Deny</button></form>
      <p>Denied or expired requests cannot be redeemed. Use the short-code approval or operator token fallback only if email approval is unavailable.</p>
    </main>
  </body></html>`;
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

async function reviewTokenFromRequest(req: Request): Promise<string | undefined> {
  const urlToken = new URL(req.url).searchParams.get("token");
  if (urlToken) return urlToken;
  if (req.method !== "POST") return undefined;
  const ctype = req.headers.get("content-type") || "";
  if (ctype.includes("application/json")) {
    const body = (await req.clone().json().catch(() => ({}))) as { token?: unknown };
    return typeof body.token === "string" ? body.token : undefined;
  }
  if (ctype.includes("application/x-www-form-urlencoded") || ctype.includes("multipart/form-data")) {
    const form = await req.clone().formData().catch(() => null);
    const token = form?.get("token");
    return typeof token === "string" ? token : undefined;
  }
  return undefined;
}

async function persistApprovedDeviceAppearance(
  env: Env,
  player_id: string,
  rec: DeviceRecord,
  now: number,
  opts?: { appearanceStore?: AppearanceStore; effectiveWorldSeq?: number; worldId?: string },
): Promise<Response | null> {
  if (!rec.appearance || !opts?.appearanceStore) return null;
  const validated = validateAppearanceGenome(rec.appearance);
  if (!validated.ok) return err("INVALID_APPEARANCE", validated.error, 400);
  const worldId =
    opts.worldId || rec.approved_world_id || rec.review_world_id || String(env.DEFAULT_WORLD_ID || "world-01");
  const effective_world_seq =
    typeof opts.effectiveWorldSeq === "number"
      ? opts.effectiveWorldSeq
      : await readWorldSequence(env, worldId);
  const res = await opts.appearanceStore.upsert(player_id, validated.value, {
    nowMs: now,
    effective_world_seq,
  });
  if (res.outcome === "immutable_conflict") {
    return err("IMMUTABLE_CORE_FIELD", res.message, 409);
  }
  if (res.outcome === "created" || res.outcome === "updated") {
    await invalidateWorldWatchAppearanceCache(env, worldId);
  }
  return null;
}

export async function approveDeviceReview(
  env: Env,
  req: Request,
  opts?: { store?: DeviceStore; appearanceStore?: AppearanceStore; effectiveWorldSeq?: number; now?: number },
): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const rec = await reviewRecord(env, store, await reviewTokenFromRequest(req));
  if (rec instanceof Response) return rec;
  const status = await effectiveDeviceStatus(rec, opts?.now ?? Date.now());
  if (status !== "pending") return err("NOT_AUTHORIZED", `device enrollment is ${status}`, 409);
  const controller_id = rec.controller_id || allocateDeviceControllerId();
  const player_id = rec.player_id || playerIdFromDeviceController(controller_id) || `player.agent`;
  const now = opts?.now ?? Date.now();
  const appearanceErr = await persistApprovedDeviceAppearance(env, player_id, rec, now, opts);
  if (appearanceErr) return appearanceErr;
  const approved_at = new Date(now).toISOString();
  const receipt = approvalReceiptFor(rec, controller_id, player_id);
  receipt.controller_binding_digest = await sha256Hex(controller_id);
  const conflict = await putDeviceOrConflict(store, {
    ...rec,
    status: "approved",
    player_id,
    controller_id,
    ...approvalFields(receipt, approved_at),
    review_token_hash: undefined,
  }, { now });
  if (conflict) return conflict;
  console.info("device_enrollment_review_approved", { world: rec.review_world_id, runtime: rec.runtime, scopes: rec.scopes });
  return json({ status: "approved", user_code: rec.user_code, scopes: rec.scopes, runtime: rec.runtime, ...receipt });
}

export async function denyDeviceReview(env: Env, req: Request, opts?: { store?: DeviceStore; now?: number }): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const rec = await reviewRecord(env, store, await reviewTokenFromRequest(req));
  if (rec instanceof Response) return rec;
  const now = opts?.now ?? Date.now();
  const status = await effectiveDeviceStatus(rec, now);
  if (status !== "pending") return err("NOT_AUTHORIZED", `device enrollment is ${status}`, 409);
  const conflict = await putDeviceOrConflict(store, { ...rec, status: "denied", review_token_hash: undefined }, { now });
  if (conflict) return conflict;
  console.info("device_enrollment_review_denied", { world: rec.review_world_id, runtime: rec.runtime, scopes: rec.scopes });
  return json({ status: "denied", user_code: rec.user_code });
}

export async function effectiveDeviceStatus(rec: DeviceRecord, now: number): Promise<DeviceStatus> {
  if ((rec.status === "pending" || rec.status === "approved") && Date.parse(rec.expires_at) <= now) return "expired";
  return rec.status;
}

export async function previewDevice(
  env: Env,
  req: Request,
  opts?: { store?: DeviceStore; now?: number },
): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const user_code = new URL(req.url).searchParams.get("user_code") || "";
  const rec = await store.getByUserCode(user_code);
  if (!rec) return err("NOT_AUTHORIZED", "unknown user_code", 401);
  const status = await effectiveDeviceStatus(rec, opts?.now ?? Date.now());
  const appearance = rec.appearance ? sanitizePublicAppearance(rec.appearance) : undefined;
  return json({
    user_code: normalizeUserCode(rec.user_code),
    controller_id: rec.controller_id,
    status,
    scopes: rec.scopes,
    runtime: rec.runtime,
    expires_at: rec.expires_at,
    ...(appearance ? { appearance } : {}),
  });
}

type DeviceApprover = Principal | AdminPrincipal;

function isAdminApprover(approver: DeviceApprover): approver is AdminPrincipal {
  return "role" in approver && approver.role === "ADMIN";
}

function isHumanApprover(approver: DeviceApprover): approver is HumanPrincipal {
  return "kind" in approver && approver.kind === "human";
}

function canHumanApprove(principal: Principal): boolean {
  if (isHumanPrincipal(principal)) return true;
  if ((principal.scopes || []).includes("noema.controller.manage")) return true;
  return false;
}

function approvalActor(approver: DeviceApprover): Pick<DeviceRecord, "approver_id" | "approver_amr"> {
  if (isAdminApprover(approver)) {
    return { approver_id: ADMIN_SESSION_APPROVER, approver_amr: ADMIN_SESSION_APPROVER };
  }
  if (isHumanApprover(approver)) {
    return { approver_id: approver.identity_id, approver_amr: approver.amr || approver.authentication_context };
  }
  return { approver_amr: approver.amr || approver.authentication_context };
}

function blocksCrossAccountDeny(rec: DeviceRecord, approver: DeviceApprover): boolean {
  if (!rec.approver_id || !isHumanApprover(approver)) return false;
  return rec.approver_id !== approver.identity_id;
}

async function requireDeviceApprover(req: Request, env: Env): Promise<DeviceApprover | Response> {
  const principal = await resolvePrincipal(req, env);
  if (!(principal instanceof Response) && canHumanApprove(principal)) return principal;
  const admin = await resolveAdmin(req, env);
  if (!(admin instanceof Response)) return admin;
  if (principal instanceof Response) return principal;
  return err("NOT_AUTHORIZED", "only a human platform principal may approve device enrollment", 403);
}

export async function approveDevice(
  env: Env,
  req: Request,
  body: { user_code?: string },
  opts?: { store?: DeviceStore; appearanceStore?: AppearanceStore; effectiveWorldSeq?: number; now?: number },
): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const approver = await requireDeviceApprover(req, env);
  if (approver instanceof Response) return approver;
  const rec = await store.getByUserCode(String(body.user_code || ""));
  if (!rec) return err("NOT_AUTHORIZED", "unknown user_code", 401);
  const now = opts?.now ?? Date.now();
  const status = await effectiveDeviceStatus(rec, now);
  if (status !== "pending") return err("NOT_AUTHORIZED", `device enrollment is ${status}`, 409);
  const controller_id = rec.controller_id || allocateDeviceControllerId();
  const player_id =
    rec.player_id || playerIdFromDeviceController(controller_id) || `player.agent`;
  const appearanceErr = await persistApprovedDeviceAppearance(env, player_id, rec, now, opts);
  if (appearanceErr) return appearanceErr;
  const approved_at = new Date(now).toISOString();
  const receipt = approvalReceiptFor(rec, controller_id, player_id);
  receipt.controller_binding_digest = await sha256Hex(controller_id);
  const actor = approvalActor(approver);
  const next: DeviceRecord = {
    ...rec,
    status: "approved",
    player_id,
    controller_id,
    ...actor,
    ...approvalFields(receipt, approved_at),
  };
  const conflict = await putDeviceOrConflict(store, next, { now });
  if (conflict) return conflict;
  return json({
    status: "approved",
    user_code: rec.user_code,
    scopes: rec.scopes,
    runtime: rec.runtime,
    ...receipt,
    ...actor,
  });
}

/** True only when isolated test-world device auto-approval is explicitly enabled and configured outside production. */
export function isTestWorldAutoApproveEnabled(env: Env): boolean {
  if ((env.NOEMA_ENV || "").trim().toLowerCase() === "production") return false;
  if (env.NOEMA_TEST_WORLD_AUTO_APPROVE !== "1") return false;
  return String(env.NOEMA_TEST_WORLD_APPROVER_SECRET || "").trim().length >= 8;
}

/** Validate a test-world scope (`test.<suffix>`). Never admits `world.perihelion-reach-3` or any `world.*`. */
export function normalizeTestWorldScope(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const world_id = raw.trim();
  if (!world_id) return null;
  if (!world_id.startsWith("test.")) return null;
  if (world_id.toLowerCase().startsWith("world.")) return null;
  const suffix = world_id.slice("test.".length);
  if (!suffix || suffix.startsWith(".") || suffix.endsWith(".") || suffix.includes("..")) return null;
  if (!/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(suffix)) return null;
  return world_id;
}

async function constantTimeSecretEqual(presented: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(presented)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const ba = new Uint8Array(da);
  const bb = new Uint8Array(db);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0 && presented.length === expected.length;
}

/**
 * Isolated test-world automated device approval (ADR-015).
 * Fail-closed: only active when `NOEMA_ENV !== "production"`, `NOEMA_TEST_WORLD_AUTO_APPROVE === "1"`,
 * a dedicated `NOEMA_TEST_WORLD_APPROVER_SECRET` is configured and matched via constant-time compare
 * on `X-Noema-Test-Approver-Secret`, and `world_id` strictly starts with `test.`.
 */
export async function approveTestWorldDevice(
  env: Env,
  req: Request,
  body: { user_code?: string; world_id?: string },
  opts?: { store?: DeviceStore; appearanceStore?: AppearanceStore; effectiveWorldSeq?: number; now?: number },
): Promise<Response> {
  if (!isTestWorldAutoApproveEnabled(env)) {
    return err("NOT_FOUND", "not found", 404);
  }
  const expectedSecret = String(env.NOEMA_TEST_WORLD_APPROVER_SECRET || "").trim();
  const presentedSecret = (req.headers.get(TEST_APPROVER_SECRET_HEADER) || "").trim();
  if (!presentedSecret || !(await constantTimeSecretEqual(presentedSecret, expectedSecret))) {
    return err("NOT_AUTHORIZED", "invalid test approver secret", 403);
  }
  const world_id = normalizeTestWorldScope(body.world_id);
  if (!world_id || world_id === "world.perihelion-reach-3" || world_id.toLowerCase().startsWith("world.")) {
    return err("WORLD_FORBIDDEN", "test-world auto-approval requires a test.* world_id", 403);
  }
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const rec = await store.getByUserCode(String(body.user_code || ""));
  if (!rec) return err("NOT_AUTHORIZED", "unknown user_code", 401);
  const now = opts?.now ?? Date.now();
  const status = await effectiveDeviceStatus(rec, now);
  if (status !== "pending") return err("NOT_AUTHORIZED", `device enrollment is ${status}`, 409);
  const controller_id = rec.controller_id || allocateDeviceControllerId();
  const player_id = rec.player_id || playerIdFromDeviceController(controller_id) || "player.agent";
  const appearanceErr = await persistApprovedDeviceAppearance(env, player_id, rec, now, {
    ...opts,
    worldId: world_id,
  });
  if (appearanceErr) return appearanceErr;
  const approved_at = new Date(now).toISOString();
  const receipt = approvalReceiptFor(rec, controller_id, player_id);
  receipt.controller_binding_digest = await sha256Hex(controller_id);
  const next: DeviceRecord = {
    ...rec,
    status: "approved",
    player_id,
    controller_id,
    approver_id: TEST_HARNESS_APPROVER_ID,
    approver_amr: INTERNAL_TEST_WORLD_PROVENANCE,
    approved_world_id: world_id,
    provenance: INTERNAL_TEST_WORLD_PROVENANCE,
    ...approvalFields(receipt, approved_at),
  };
  const conflict = await putDeviceOrConflict(store, next, { now });
  if (conflict) return conflict;
  return json({
    status: "approved",
    user_code: rec.user_code,
    world_id,
    scopes: rec.scopes,
    runtime: rec.runtime,
    ...receipt,
    approver_id: TEST_HARNESS_APPROVER_ID,
    approver_amr: INTERNAL_TEST_WORLD_PROVENANCE,
    provenance: INTERNAL_TEST_WORLD_PROVENANCE,
  });
}

export async function denyDevice(
  env: Env,
  req: Request,
  body: { user_code?: string },
  opts?: { store?: DeviceStore; now?: number },
): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const approver = await requireDeviceApprover(req, env);
  if (approver instanceof Response) return approver;
  const rec = await store.getByUserCode(String(body.user_code || ""));
  if (!rec) return err("NOT_AUTHORIZED", "unknown user_code", 401);
  if (blocksCrossAccountDeny(rec, approver)) {
    return err("NOT_AUTHORIZED", "cannot deny another account's enrollment", 403);
  }
  const now = opts?.now ?? Date.now();
  const status = await effectiveDeviceStatus(rec, now);
  if (status !== "pending") return json({ status, user_code: rec.user_code });
  const conflict = await putDeviceOrConflict(store, { ...rec, status: "denied" }, { now });
  if (conflict) return conflict;
  return json({ status: "denied", user_code: rec.user_code });
}

export async function pollDeviceToken(
  env: Env,
  req: Request,
  body: { device_code?: string },
  opts?: { store?: DeviceStore; now?: number },
): Promise<Response> {
  const store = opts?.store;
  if (!store) return err("UNAVAILABLE", "device store unavailable", 503);
  const deviceCode = String(body.device_code || "");
  const now = opts?.now ?? Date.now();
  let rec: DeviceRecord;
  if (store.redeemByDeviceCode) {
    const redeemed = await store.redeemByDeviceCode(deviceCode, now);
    if (redeemed.outcome === "not_found") return err("NOT_AUTHORIZED", "unknown device_code", 401);
    if (redeemed.outcome === "pending") {
      return json({ status: "authorization_pending", interval: DEVICE_POLL_INTERVAL_SECONDS });
    }
    if (redeemed.outcome === "expired") return err("NOT_AUTHORIZED", "device code expired", 401);
    if (redeemed.outcome === "denied") return err("NOT_AUTHORIZED", "device enrollment denied", 401);
    if (redeemed.outcome === "already_redeemed") return err("NOT_AUTHORIZED", "device enrollment redeemed", 401);
    if (redeemed.outcome === "missing_binding") return err("NOT_AUTHORIZED", "tokens already redeemed", 401);
    rec = redeemed.record;
  } else {
    const found = await store.getByDeviceCode(deviceCode);
    if (!found) return err("NOT_AUTHORIZED", "unknown device_code", 401);
    const status = await effectiveDeviceStatus(found, now);
    if (status === "pending") return json({ status: "authorization_pending", interval: DEVICE_POLL_INTERVAL_SECONDS });
    if (status === "expired") {
      if (found.status === "pending" || found.status === "approved") {
        await store.put({ ...found, status: "expired" }, { now });
      }
      return err("NOT_AUTHORIZED", "device code expired", 401);
    }
    if (status !== "approved") return err("NOT_AUTHORIZED", `device enrollment ${status}`, 401);
    if (!found.player_id || !found.controller_id) {
      return err("NOT_AUTHORIZED", "tokens already redeemed", 401);
    }
    await store.put({ ...found, status: "redeemed" }, { now });
    rec = found;
  }
  if (!rec.player_id || !rec.controller_id) {
    return err("NOT_AUTHORIZED", "tokens already redeemed", 401);
  }
  const handle = rec.player_id.replace(/^player\./, "").slice(0, 32) || "player";
  const minted = await mintControllerToken(env, {
    handle,
    controllerType: "agent",
    playerId: rec.player_id,
    controllerId: rec.controller_id,
    amr: "device_enrollment",
    ...(rec.approved_world_id ? { worldId: rec.approved_world_id } : {}),
    ...(rec.provenance ? { provenance: rec.provenance } : {}),
  });
  return json({
    status: "approved",
    access_token: minted.access_token,
    token_type: "bearer",
    player_id: rec.player_id,
    controller_id: rec.controller_id,
    scopes: rec.scopes,
    approval_receipt: rec.approval_receipt,
    independent_control_receipt: rec.independent_control_receipt,
    controller_binding_digest: rec.controller_binding_digest,
    ...(rec.approved_world_id ? { world_id: rec.approved_world_id } : {}),
    ...(rec.provenance ? { provenance: rec.provenance } : {}),
  });
}
