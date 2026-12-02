/**
 * Feature-flagged RFC-0131 Study Admin service (v1 single-role `study-admin`).
 *
 * Implements Noema-Specs:
 * - specify/study-admin-ui/contracts-draft/api-proposal/INVITE-LIFECYCLE-CONTRACT.md
 * - specify/study-admin-ui/contracts-draft/api-proposal/WIRE-STORAGE-SECURITY-CONTRACT.md
 *
 * Default disabled (`STUDY_ADMIN_UI_ENABLED !== "true"`). Grants are strictly
 * study-scoped and never confer global Admin privileges.
 */

export type StudyAdminRole = "study-admin";
export type StudyWorldType = "PLAY" | "STUDY";
export type InviteStatus = "pending" | "accepted" | "revoked" | "superseded" | "expired";
export type GrantStatus = "active" | "revoked";
export type AuditEventType =
  | "invite_issued"
  | "invite_superseded"
  | "invite_accepted"
  | "invite_revoked"
  | "grant_revoked"
  | "study_world_bound"
  | "study.world_unbound"
  | "consent_receipt_registered"
  | "world_metadata_registered";

export interface StudyConsentReceipt {
  consent_receipt_id: string;
  study_id: string;
  world_id: string;
  steward_id: string;
  issued_at: string;
  auth_event_id: string;
}

export interface StudyWorldMetadata {
  world_id: string;
  world_type: StudyWorldType;
  registered_by: string;
  registered_at: string;
}

export interface StudyAdminInvite {
  invite_id: string;
  study_id: string;
  human_principal_id: string;
  role: StudyAdminRole;
  status: InviteStatus;
  issued_by_auth_event_id: string;
  created_at_ms: number;
  expires_at_ms: number;
  resolved_at_ms: number | null;
}

export interface StudyAdminGrant {
  study_id: string;
  human_principal_id: string;
  role: StudyAdminRole;
  status: GrantStatus;
  granted_at_ms: number;
  revoked_at_ms: number | null;
}

export interface StudyAdminAuditEvent {
  event_id: string;
  event_type: AuditEventType;
  actor_id: string;
  study_id: string;
  target_human_principal_id: string;
  auth_event_id: string;
  occurred_at_ms: number;
  /** Set on `study_world_bound` / `study.world_unbound` events: the world bound or unbound. */
  world_id?: string;
  /** Set on `study_world_bound` events when binding a live PLAY world with explicit consent. */
  consent_receipt_id?: string;
  /** Set on `study.world_unbound` events: audited operator reason for unbinding. */
  reason?: string;
}

export interface StudyAdminError {
  ok: false;
  status: number;
  code:
    | "FEATURE_DISABLED"
    | "INVALID_REQUEST"
    | "INVALID_WORLD_SCOPE"
    | "CONSENT_RECEIPT_INVALID"
    | "WORLD_ALREADY_BOUND"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "INVITE_EXPIRED"
    | "INVITE_REVOKED";
  message: string;
}

export type StudyAdminResult<T> = ({ ok: true; status: number } & T) | StudyAdminError;

const DAY_MS = 24 * 60 * 60 * 1000;

/** World ids are short identifiers; reject anything else before it can scope an export. */
export const STUDY_WORLD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/** Default study-eligible world prefixes (study or isolated test worlds). */
export const STUDY_ISOLATED_WORLD_PREFIXES = ["study.", "test."] as const;

/** True when a world_id belongs to a study or isolated test namespace eligible for default binding. */
export function isStudyEligibleWorldId(worldId: string): boolean {
  return STUDY_ISOLATED_WORLD_PREFIXES.some((prefix) => worldId.startsWith(prefix));
}

export function isStudyAdminEnabled(envFlag: string | undefined): boolean {
  return envFlag === "true";
}

export interface StudyAdminSnapshot {
  invites: [string, StudyAdminInvite][];
  grants: [string, StudyAdminGrant][];
  audit: StudyAdminAuditEvent[];
  seq: number;
  accept_attempts?: [string, number][];
  /** study_id -> bound world_id (STUDY export scope). */
  study_worlds?: [string, string][];
  /** consent_receipt_id -> Steward-registered durable PLAY-world consent record. */
  consent_receipts?: [string, StudyConsentReceipt][];
  /** world_id -> authoritative registered world metadata (`PLAY` vs `STUDY`). */
  world_metadata?: [string, StudyWorldMetadata][];
}

export class StudyAdminStore {
  private invites = new Map<string, StudyAdminInvite>();
  private grants = new Map<string, StudyAdminGrant>();
  private audit: StudyAdminAuditEvent[] = [];
  private studyWorlds = new Map<string, string>();
  private consentReceipts = new Map<string, StudyConsentReceipt>();
  private worldMetadata = new Map<string, StudyWorldMetadata>();
  private seq = 0;
  readonly acceptAttempts = new Map<string, number>();

  serialize(): StudyAdminSnapshot {
    return {
      invites: Array.from(this.invites.entries()),
      grants: Array.from(this.grants.entries()),
      audit: [...this.audit],
      seq: this.seq,
      accept_attempts: Array.from(this.acceptAttempts.entries()),
      study_worlds: Array.from(this.studyWorlds.entries()),
      consent_receipts: Array.from(this.consentReceipts.entries()),
      world_metadata: Array.from(this.worldMetadata.entries()),
    };
  }

  hydrate(snapshot: StudyAdminSnapshot | undefined): void {
    if (!snapshot) return;
    this.invites = new Map(snapshot.invites ?? []);
    this.grants = new Map(snapshot.grants ?? []);
    this.audit = [...(snapshot.audit ?? [])];
    this.seq = typeof snapshot.seq === "number" ? snapshot.seq : 0;
    this.studyWorlds = new Map(
      (snapshot.study_worlds ?? []).filter(
        (entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string",
      ),
    );
    this.consentReceipts = new Map(
      (snapshot.consent_receipts ?? []).filter(
        (entry): entry is [string, StudyConsentReceipt] =>
          typeof entry[0] === "string" && Boolean(entry[1]) && typeof entry[1].consent_receipt_id === "string",
      ),
    );
    this.worldMetadata = new Map(
      (snapshot.world_metadata ?? []).filter(
        (entry): entry is [string, StudyWorldMetadata] =>
          typeof entry[0] === "string" &&
          Boolean(entry[1]) &&
          (entry[1].world_type === "PLAY" || entry[1].world_type === "STUDY"),
      ),
    );
    this.acceptAttempts.clear();
    for (const [k, v] of snapshot.accept_attempts ?? []) {
      if (typeof k === "string" && typeof v === "number") {
        this.acceptAttempts.set(k, v);
      }
    }
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  private grantKey(studyId: string, principalId: string): string {
    return `${studyId}::${principalId}`;
  }

  private recordAudit(
    eventType: AuditEventType,
    actorId: string,
    studyId: string,
    targetPrincipalId: string,
    authEventId: string,
    nowMs: number,
    extra?: { worldId?: string; consentReceiptId?: string; reason?: string },
  ): void {
    this.audit.push({
      event_id: this.nextId("evt"),
      event_type: eventType,
      actor_id: actorId,
      study_id: studyId,
      target_human_principal_id: targetPrincipalId,
      auth_event_id: authEventId,
      occurred_at_ms: nowMs,
      ...(extra?.worldId ? { world_id: extra.worldId } : {}),
      ...(extra?.consentReceiptId ? { consent_receipt_id: extra.consentReceiptId } : {}),
      ...(extra?.reason ? { reason: extra.reason } : {}),
    });
  }

  getAuditLog(): readonly StudyAdminAuditEvent[] {
    return this.audit;
  }

  getGrant(studyId: string, principalId: string): StudyAdminGrant | undefined {
    return this.grants.get(this.grantKey(studyId, principalId));
  }

  issueInvite(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    studyId: string;
    humanPrincipalId: string;
    ttlDays?: number;
    nowMs: number;
  }): StudyAdminResult<{ code: "CREATED" | "ALREADY_ACTIVE"; invite?: StudyAdminInvite; grant?: StudyAdminGrant }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    if (!params.authEventId || !params.studyId || !params.humanPrincipalId) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "Missing required fields." };
    }
    const ttlDays = params.ttlDays ?? 7;
    if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 14) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "ttl_days must be an integer 1..14." };
    }

    const existingGrant = this.grants.get(this.grantKey(params.studyId, params.humanPrincipalId));
    if (existingGrant && existingGrant.status === "active") {
      return { ok: true, status: 200, code: "ALREADY_ACTIVE", grant: existingGrant };
    }

    for (const inv of this.invites.values()) {
      if (
        inv.study_id === params.studyId &&
        inv.human_principal_id === params.humanPrincipalId &&
        inv.status === "pending"
      ) {
        inv.status = "superseded";
        inv.resolved_at_ms = params.nowMs;
        this.recordAudit(
          "invite_superseded",
          params.actorId,
          params.studyId,
          params.humanPrincipalId,
          params.authEventId,
          params.nowMs,
        );
      }
    }

    const invite: StudyAdminInvite = {
      invite_id: this.nextId("inv"),
      study_id: params.studyId,
      human_principal_id: params.humanPrincipalId,
      role: "study-admin",
      status: "pending",
      issued_by_auth_event_id: params.authEventId,
      created_at_ms: params.nowMs,
      expires_at_ms: params.nowMs + ttlDays * DAY_MS,
      resolved_at_ms: null,
    };
    this.invites.set(invite.invite_id, invite);
    this.recordAudit(
      "invite_issued",
      params.actorId,
      params.studyId,
      params.humanPrincipalId,
      params.authEventId,
      params.nowMs,
    );
    return { ok: true, status: 201, code: "CREATED", invite };
  }

  acceptInvite(params: {
    enabled: boolean;
    inviteId: string;
    humanPrincipalId: string;
    authEventId: string;
    nowMs: number;
  }): StudyAdminResult<{ grant: StudyAdminGrant }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const inv = this.invites.get(params.inviteId);
    if (!inv) {
      return { ok: false, status: 404, code: "NOT_FOUND", message: "Invite not found." };
    }
    if (inv.human_principal_id !== params.humanPrincipalId) {
      return { ok: false, status: 403, code: "FORBIDDEN", message: "Principal mismatch." };
    }
    if (inv.status === "revoked" || inv.status === "superseded" || inv.status === "accepted") {
      return { ok: false, status: 410, code: "INVITE_REVOKED", message: `Invite is ${inv.status}.` };
    }
    if (params.nowMs >= inv.expires_at_ms) {
      inv.status = "expired";
      inv.resolved_at_ms = params.nowMs;
      return { ok: false, status: 410, code: "INVITE_EXPIRED", message: "Invite has expired." };
    }

    inv.status = "accepted";
    inv.resolved_at_ms = params.nowMs;
    const grant: StudyAdminGrant = {
      study_id: inv.study_id,
      human_principal_id: inv.human_principal_id,
      role: "study-admin",
      status: "active",
      granted_at_ms: params.nowMs,
      revoked_at_ms: null,
    };
    this.grants.set(this.grantKey(inv.study_id, inv.human_principal_id), grant);
    this.recordAudit(
      "invite_accepted",
      params.humanPrincipalId,
      inv.study_id,
      inv.human_principal_id,
      params.authEventId,
      params.nowMs,
    );
    return { ok: true, status: 200, grant };
  }

  revokeInvite(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    studyId: string;
    inviteId: string;
    nowMs: number;
  }): StudyAdminResult<{ invite: StudyAdminInvite }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const inv = this.invites.get(params.inviteId);
    if (!inv || inv.study_id !== params.studyId) {
      return { ok: false, status: 404, code: "NOT_FOUND", message: "Invite not found." };
    }
    inv.status = "revoked";
    inv.resolved_at_ms = params.nowMs;
    this.recordAudit(
      "invite_revoked",
      params.actorId,
      inv.study_id,
      inv.human_principal_id,
      params.authEventId,
      params.nowMs,
    );
    return { ok: true, status: 200, invite: inv };
  }

  revokeGrant(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    studyId: string;
    humanPrincipalId: string;
    nowMs: number;
  }): StudyAdminResult<{ grant: StudyAdminGrant }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const grant = this.grants.get(this.grantKey(params.studyId, params.humanPrincipalId));
    if (!grant) {
      return { ok: false, status: 404, code: "NOT_FOUND", message: "Grant not found." };
    }
    grant.status = "revoked";
    grant.revoked_at_ms = params.nowMs;
    this.recordAudit(
      "grant_revoked",
      params.actorId,
      params.studyId,
      params.humanPrincipalId,
      params.authEventId,
      params.nowMs,
    );
    return { ok: true, status: 200, grant };
  }

  /** The world a study's STUDY export is bound to, if an operator has bound one. */
  getStudyWorld(studyId: string): string | undefined {
    return this.studyWorlds.get(studyId);
  }

  getWorldMetadata(worldId: string): StudyWorldMetadata | undefined {
    return this.worldMetadata.get(worldId);
  }

  getConsentReceipt(consentReceiptId: string): StudyConsentReceipt | undefined {
    return this.consentReceipts.get(consentReceiptId);
  }

  /**
   * Register authoritative world metadata (`PLAY` vs `STUDY`) in StudyAdminDO.
   * World classification is NEVER inferred from `world_id` string prefixes.
   */
  registerWorldMetadata(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    worldId: string;
    worldType: string;
    nowMs: number;
  }): StudyAdminResult<{ code: "REGISTERED" | "UPDATED"; metadata: StudyWorldMetadata }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const worldId = params.worldId.trim();
    const rawType = params.worldType.trim().toUpperCase();
    if (!params.actorId || !params.authEventId || !STUDY_WORLD_ID_RE.test(worldId)) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "Valid world_id and admin auth required." };
    }
    if (rawType !== "PLAY" && rawType !== "STUDY") {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: 'world_type must be "PLAY" or "STUDY".' };
    }
    const existed = this.worldMetadata.has(worldId);
    const metadata: StudyWorldMetadata = {
      world_id: worldId,
      world_type: rawType,
      registered_by: params.actorId,
      registered_at: new Date(params.nowMs).toISOString(),
    };
    this.worldMetadata.set(worldId, metadata);
    this.recordAudit("world_metadata_registered", params.actorId, "", "", params.authEventId, params.nowMs, {
      worldId,
      reason: `world_type=${rawType}`,
    });
    return { ok: true, status: existed ? 200 : 201, code: existed ? "UPDATED" : "REGISTERED", metadata };
  }

  /**
   * Register a Steward-issued durable consent record authorizing a specific study
   * to bind a specific PLAY world (#1032 / Q14). Arbitrary self-asserted strings
   * are rejected at bind time.
   */
  registerConsentReceipt(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    consentReceiptId: string;
    studyId: string;
    worldId: string;
    nowMs: number;
  }): StudyAdminResult<{ code: "REGISTERED" | "ALREADY_REGISTERED"; receipt: StudyConsentReceipt }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const consentReceiptId = params.consentReceiptId.trim();
    const studyId = params.studyId.trim();
    const worldId = params.worldId.trim();
    if (
      !params.actorId ||
      !params.authEventId ||
      !consentReceiptId ||
      consentReceiptId.length > 256 ||
      !studyId ||
      !STUDY_WORLD_ID_RE.test(worldId)
    ) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        message: "Valid consent_receipt_id, study_id, world_id, and Steward auth are required.",
      };
    }
    const existing = this.consentReceipts.get(consentReceiptId);
    if (existing) {
      if (existing.study_id === studyId && existing.world_id === worldId) {
        return { ok: true, status: 200, code: "ALREADY_REGISTERED", receipt: existing };
      }
      return {
        ok: false,
        status: 409,
        code: "CONFLICT",
        message: "consent_receipt_id is already registered for a different study or world.",
      };
    }
    const receipt: StudyConsentReceipt = {
      consent_receipt_id: consentReceiptId,
      study_id: studyId,
      world_id: worldId,
      steward_id: params.actorId,
      issued_at: new Date(params.nowMs).toISOString(),
      auth_event_id: params.authEventId,
    };
    this.consentReceipts.set(consentReceiptId, receipt);
    this.recordAudit("consent_receipt_registered", params.actorId, studyId, "", params.authEventId, params.nowMs, {
      worldId,
      consentReceiptId,
    });
    return { ok: true, status: 201, code: "REGISTERED", receipt };
  }

  /**
   * Bind a study to exactly one world for STUDY export (#1028, #1032).
   * - Derives world type (`PLAY` vs `STUDY`) strictly from authoritative world metadata
   *   (caller-resolved DO metadata or registered metadata; defaults fail-closed to `PLAY`,
   *   NEVER inferred from `world_id` string prefixes).
   * - Accepts `STUDY` worlds by default.
   * - Refuses `PLAY` worlds unless `allowPlayWorldConsent: true` AND a matching
   *   Steward-registered durable consent record (`consent_receipt_id`, `study_id`, `world_id`)
   *   exists in StudyAdminDO storage.
   * - Enforces 1:1 active world-to-study uniqueness (`409 WORLD_ALREADY_BOUND`).
   * - Idempotent for the same study + world; a different world for an already-bound study
   *   is rejected (`409 CONFLICT`, no silent rebind).
   */
  bindStudyWorld(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    studyId: string;
    worldId: string;
    worldType?: StudyWorldType | null;
    allowPlayWorldConsent?: boolean;
    consentReceiptId?: string;
    nowMs: number;
  }): StudyAdminResult<{
    code: "BOUND" | "ALREADY_BOUND";
    study_id: string;
    world_id: string;
    world_type: StudyWorldType;
    consent_receipt_id?: string;
  }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const worldId = params.worldId.trim();
    if (!params.authEventId || !params.studyId || !STUDY_WORLD_ID_RE.test(worldId)) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "Valid study_id and world_id required." };
    }
    const resolvedWorldType: StudyWorldType =
      params.worldType === "STUDY" || params.worldType === "PLAY"
        ? params.worldType
        : (this.worldMetadata.get(worldId)?.world_type ?? "PLAY");
    const isPlayWorld = resolvedWorldType !== "STUDY";
    const consentReceiptId = typeof params.consentReceiptId === "string" ? params.consentReceiptId.trim() : "";
    if (isPlayWorld) {
      if (params.allowPlayWorldConsent !== true || !consentReceiptId || consentReceiptId.length > 256) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_WORLD_SCOPE",
          message:
            "Binding a PLAY world (or world without authoritative STUDY metadata) requires allow_play_world_consent: true and a Steward-registered consent_receipt_id.",
        };
      }
      const storedConsent = this.consentReceipts.get(consentReceiptId);
      if (
        !storedConsent ||
        storedConsent.study_id !== params.studyId ||
        storedConsent.world_id !== worldId
      ) {
        return {
          ok: false,
          status: 403,
          code: "CONSENT_RECEIPT_INVALID",
          message:
            "Consent receipt is missing or does not match a Steward-registered record for this study_id and world_id.",
        };
      }
    }
    const existing = this.studyWorlds.get(params.studyId);
    if (existing !== undefined) {
      if (existing === worldId) {
        return {
          ok: true,
          status: 200,
          code: "ALREADY_BOUND",
          study_id: params.studyId,
          world_id: existing,
          world_type: resolvedWorldType,
          ...(isPlayWorld ? { consent_receipt_id: consentReceiptId } : {}),
        };
      }
      return { ok: false, status: 409, code: "CONFLICT", message: "Study is already bound to a different world." };
    }
    for (const [otherStudyId, boundWorld] of this.studyWorlds.entries()) {
      if (boundWorld === worldId && otherStudyId !== params.studyId) {
        return {
          ok: false,
          status: 409,
          code: "WORLD_ALREADY_BOUND",
          message: "World is already bound to another active study.",
        };
      }
    }
    this.studyWorlds.set(params.studyId, worldId);
    this.recordAudit("study_world_bound", params.actorId, params.studyId, "", params.authEventId, params.nowMs, {
      worldId,
      ...(isPlayWorld ? { consentReceiptId } : {}),
    });
    return {
      ok: true,
      status: 201,
      code: "BOUND",
      study_id: params.studyId,
      world_id: worldId,
      world_type: resolvedWorldType,
      ...(isPlayWorld ? { consent_receipt_id: consentReceiptId } : {}),
    };
  }

  /**
   * Audited operator unbind of a study's bound world (#1028).
   * Emits an immutable `study.world_unbound` audit event and releases the 1:1 binding
   * so the study or world may be cleanly rebound afterward.
   */
  unbindStudyWorld(params: {
    enabled: boolean;
    actorId: string;
    authEventId: string;
    studyId: string;
    reason: string;
    nowMs: number;
  }): StudyAdminResult<{ code: "UNBOUND"; study_id: string; world_id: string; reason: string }> {
    if (!params.enabled) {
      return { ok: false, status: 404, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." };
    }
    const reason = params.reason.trim();
    if (!params.authEventId || !params.studyId || !reason || reason.length > 512) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        message: "Valid study_id and non-empty reason are required to unbind a study world.",
      };
    }
    const existing = this.studyWorlds.get(params.studyId);
    if (existing === undefined) {
      return { ok: false, status: 404, code: "NOT_FOUND", message: "No world is bound to this study." };
    }
    this.studyWorlds.delete(params.studyId);
    this.recordAudit("study.world_unbound", params.actorId, params.studyId, "", params.authEventId, params.nowMs, {
      worldId: existing,
      reason,
    });
    return { ok: true, status: 200, code: "UNBOUND", study_id: params.studyId, world_id: existing, reason };
  }

  /** Sweep pending invites whose TTL has elapsed, marking them expired cleanly. */
  sweepExpiredInvites(nowMs: number): number {
    let swept = 0;
    for (const inv of this.invites.values()) {
      if (inv.status === "pending" && inv.expires_at_ms <= nowMs) {
        inv.status = "expired";
        inv.resolved_at_ms = nowMs;
        swept += 1;
      }
    }
    return swept;
  }

  /** Check whether a HumanPrincipal holds an active study-scoped StudyAdmin grant. */
  hasActiveGrant(studyId: string, humanPrincipalId: string): boolean {
    const grant = this.grants.get(this.grantKey(studyId, humanPrincipalId));
    return grant?.status === "active";
  }
}
