/**
 * Feature-flagged HTTP router for RFC-0131 Study Admin UI (ADR-0004).
 *
 * All routes return 404 FEATURE_DISABLED unless `envFlag === "true"`.
 * Enforces same-origin CSRF checks, fresh Admin-auth event derivatives,
 * and fail-closed redacted STUDY bundle verification (`ADR-014` / `#362`).
 */

import { isStudyAdminEnabled, StudyAdminStore, type StudyWorldType } from "./study-admin";
import {
  buildRedactedStudyBundle,
  loadStudyWorldEvidence,
  validateStudyRedaction,
  type RedactedStudyBundle,
  type StudyExportBlocker,
  type StudyExportEnv,
  type StudyRedactionViolation,
  type StudyWorldEvidenceProvider,
} from "./study-export";

export type StudyWorldMetadataProvider = (
  worldId: string,
) => Promise<{ world_type: StudyWorldType | null; exists?: boolean } | null>;

export interface StudyAdminHttpContext {
  store: StudyAdminStore;
  envFlag: string | undefined;
  nowMs?: () => number;
  acceptAttempts?: Map<string, number>;
  /** Optional Worker env bindings (WORLD_DO / SUPABASE_*) for canonical STUDY export. */
  env?: StudyExportEnv;
  /** Optional injectable canonical world evidence loader for deterministic tests. */
  worldEvidenceProvider?: StudyWorldEvidenceProvider;
  /** Optional authoritative world metadata resolver (WORLD_DO / test stub) for PLAY vs STUDY lookup. */
  worldMetadataProvider?: StudyWorldMetadataProvider;
}

const MAX_ACCEPT_ATTEMPTS_PER_INVITE = 10;

function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(extraHeaders || {}),
    },
  });
}

function checkSameOriginCsrf(req: Request, url: URL): Response | null {
  const origin = req.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return jsonResponse(403, { ok: false, code: "CSRF_ORIGIN_MISMATCH", message: "Cross-origin request rejected." });
  }
  return null;
}

async function parseRequestBody(
  req: Request,
): Promise<{ ok: true; data: Record<string, unknown>; isForm: boolean } | { ok: false }> {
  const ct = (req.headers.get("Content-Type") || "").toLowerCase();
  if (ct.includes("application/x-www-form-urlencoded")) {
    try {
      const text = await req.text();
      const params = new URLSearchParams(text);
      const data: Record<string, unknown> = {};
      for (const [k, v] of params.entries()) {
        data[k] = v;
      }
      return { ok: true, data, isForm: true };
    } catch {
      return { ok: false };
    }
  }
  try {
    const parsed = (await req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, data: parsed as Record<string, unknown>, isForm: false };
  } catch {
    return { ok: false };
  }
}

async function parseOptionalRequestBody(
  req: Request,
): Promise<{ ok: true; data: Record<string, unknown> | null } | { ok: false }> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false };
  }
  if (!text.trim()) {
    return { ok: true, data: null };
  }
  const ct = (req.headers.get("Content-Type") || "").toLowerCase();
  if (ct.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(text);
    const data: Record<string, unknown> = {};
    for (const [k, v] of params.entries()) {
      data[k] = v;
    }
    return { ok: true, data };
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

interface StudyExportEvaluation {
  export_ready: boolean;
  redaction_verified: boolean;
  blockers: StudyExportBlocker[];
  world_id: string | null;
  sequence: number | null;
  event_count: number;
  bundle_digest: string | null;
  violations?: StudyRedactionViolation[];
  bundle?: RedactedStudyBundle;
}

async function evaluateStudyExport(
  studyId: string,
  boundWorldId: string,
  ctx: StudyAdminHttpContext,
): Promise<StudyExportEvaluation> {
  const evidence = ctx.worldEvidenceProvider
    ? await ctx.worldEvidenceProvider(studyId, boundWorldId)
    : ctx.env
      ? await loadStudyWorldEvidence(ctx.env, boundWorldId)
      : {
          ok: false as const,
          blockers: ["NO_CANONICAL_EVIDENCE" as const],
          message: "No canonical world evidence source configured.",
          world_id: null,
          sequence: null,
          event_count: 0,
        };

  // Whatever the source returns must be the study's own world; never certify another world.
  if (evidence.ok && evidence.source.world_id !== boundWorldId) {
    return {
      export_ready: false,
      redaction_verified: false,
      blockers: ["WORLD_MISMATCH"],
      world_id: boundWorldId,
      sequence: null,
      event_count: 0,
      bundle_digest: null,
    };
  }

  if (!evidence.ok) {
    return {
      export_ready: false,
      redaction_verified: false,
      blockers: evidence.blockers.length ? evidence.blockers : ["NO_CANONICAL_EVIDENCE"],
      world_id: evidence.world_id ?? null,
      sequence: evidence.sequence ?? null,
      event_count: evidence.event_count ?? 0,
      bundle_digest: null,
    };
  }

  const bundle = await buildRedactedStudyBundle(studyId, evidence.source);
  const redaction = validateStudyRedaction(bundle);
  const exportReady = redaction.ok;
  if (!exportReady) {
    return {
      export_ready: false,
      redaction_verified: false,
      blockers: ["REDACTION_VIOLATION"],
      world_id: bundle.world_id || null,
      sequence: Number.isFinite(bundle.sequence) ? bundle.sequence : null,
      event_count: bundle.event_count,
      bundle_digest: null,
      violations: redaction.violations,
    };
  }

  bundle.redaction_verified = exportReady;
  return {
    export_ready: exportReady,
    redaction_verified: exportReady,
    blockers: [],
    world_id: bundle.world_id,
    sequence: bundle.sequence,
    event_count: bundle.event_count,
    bundle_digest: bundle.bundle_digest,
    bundle,
  };
}

/**
 * Resolve the world a study export is scoped to. The world is the study's bound world;
 * an optional `?world_id=` must equal it. There is no default-world fallback.
 */
function resolveStudyExportWorld(
  url: URL,
  studyId: string,
  ctx: StudyAdminHttpContext,
): { ok: true; worldId: string } | { ok: false; response: Response } {
  const bound = ctx.store.getStudyWorld(studyId);
  if (!bound) {
    return {
      ok: false,
      response: jsonResponse(
        409,
        {
          ok: false,
          code: "WORLD_NOT_BOUND",
          study_id: studyId,
          message: "No world is bound to this study. An operator must bind one before export.",
        },
        { "Cache-Control": "no-store" },
      ),
    };
  }
  const requested = url.searchParams.get("world_id");
  if (requested !== null && requested.trim() !== bound) {
    return {
      ok: false,
      response: jsonResponse(
        403,
        {
          ok: false,
          code: "WORLD_MISMATCH",
          study_id: studyId,
          message: "world_id does not match the world bound to this study.",
        },
        { "Cache-Control": "no-store" },
      ),
    };
  }
  return { ok: true, worldId: bound };
}

function requireActiveStudyAdminGrant(
  req: Request,
  studyId: string,
  ctx: StudyAdminHttpContext,
): Response | null {
  const principalId = req.headers.get("X-Noema-Human-Principal") || "";
  if (!principalId || !ctx.store.hasActiveGrant(studyId, principalId)) {
    return jsonResponse(403, {
      ok: false,
      code: "FORBIDDEN",
      message: "Active study-scoped StudyAdmin grant required.",
    });
  }
  return null;
}

export async function handleStudyAdminRequest(req: Request, ctx: StudyAdminHttpContext): Promise<Response | null> {
  const url = new URL(req.url);
  const path = url.pathname;
  const isStudyAdminPath =
    path.startsWith("/api/admin/studies/") ||
    path.startsWith("/api/admin/worlds/") ||
    path === "/api/admin/consent-receipts" ||
    path === "/study-admin/consent-receipts" ||
    path.startsWith("/api/study-admin/invites/") ||
    path.startsWith("/api/study-admin/studies/");
  if (!isStudyAdminPath) return null;

  const enabled = isStudyAdminEnabled(ctx.envFlag);
  if (!enabled) {
    return jsonResponse(404, { ok: false, code: "FEATURE_DISABLED", message: "Study admin UI is disabled." });
  }

  const nowMs = ctx.nowMs ? ctx.nowMs() : Date.now();
  ctx.store.sweepExpiredInvites(nowMs);

  // Study-scoped export readiness check (requires active StudyAdmin grant + verified canonical redacted evidence)
  const exportReadyMatch = path.match(/^\/api\/study-admin\/studies\/([^/]+)\/export-ready$/);
  if (exportReadyMatch && req.method === "GET") {
    const studyId = decodeURIComponent(exportReadyMatch[1]);
    const forbidden = requireActiveStudyAdminGrant(req, studyId, ctx);
    if (forbidden) return forbidden;
    const scope = resolveStudyExportWorld(url, studyId, ctx);
    if (!scope.ok) return scope.response;
    const evaluation = await evaluateStudyExport(studyId, scope.worldId, ctx);
    return jsonResponse(
      200,
      {
        ok: true,
        study_id: studyId,
        role: "study-admin",
        export_ready: evaluation.export_ready,
        redaction_verified: evaluation.redaction_verified,
        blockers: evaluation.blockers,
        world_id: evaluation.world_id,
        sequence: evaluation.sequence,
        event_count: evaluation.event_count,
        bundle_digest: evaluation.bundle_digest,
        ...(evaluation.violations ? { violations: evaluation.violations } : {}),
      },
      { "Cache-Control": "no-store" },
    );
  }

  // Authenticated redacted STUDY export bundle download (fail-closed 409 when !export_ready)
  const exportBundleMatch = path.match(/^\/api\/study-admin\/studies\/([^/]+)\/export$/);
  if (exportBundleMatch && req.method === "GET") {
    const studyId = decodeURIComponent(exportBundleMatch[1]);
    const forbidden = requireActiveStudyAdminGrant(req, studyId, ctx);
    if (forbidden) return forbidden;
    const scope = resolveStudyExportWorld(url, studyId, ctx);
    if (!scope.ok) return scope.response;
    const evaluation = await evaluateStudyExport(studyId, scope.worldId, ctx);
    if (!evaluation.export_ready || !evaluation.bundle) {
      return jsonResponse(
        409,
        {
          ok: false,
          code: "EXPORT_NOT_READY",
          study_id: studyId,
          role: "study-admin",
          export_ready: false,
          redaction_verified: false,
          blockers: evaluation.blockers,
          ...(evaluation.violations ? { violations: evaluation.violations } : {}),
          message: "Study export is blocked until canonical evidence passes privacy redaction.",
        },
        { "Cache-Control": "no-store" },
      );
    }
    return jsonResponse(
      200,
      {
        ok: true,
        ...evaluation.bundle,
      },
      { "Cache-Control": "no-store" },
    );
  }

  // Read-only audit log inspection (supports pagination & CSV/JSON export)
  const auditMatch = path.match(/^\/api\/admin\/studies\/([^/]+)\/audit$/);
  if (auditMatch && req.method === "GET") {
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Admin auth event required." });
    }
    const studyId = decodeURIComponent(auditMatch[1]);
    const allEvents = ctx.store.getAuditLog().filter((e) => e.study_id === studyId);
    const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") || "0", 10) || 0);
    const rawLimit = Number.parseInt(url.searchParams.get("limit") || "100", 10);
    const limit = Math.min(500, Math.max(1, Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 100));
    const events = allEvents.slice(offset, offset + limit);

    if (url.searchParams.get("format") === "csv") {
      const header = "event_id,event_type,actor_id,study_id,target_human_principal_id,auth_event_id,occurred_at_ms";
      const neutralizeCsv = (v: unknown): string => {
        const s = String(v);
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const rows = events.map((e) =>
        [e.event_id, e.event_type, e.actor_id, e.study_id, e.target_human_principal_id, e.auth_event_id, e.occurred_at_ms]
          .map(neutralizeCsv)
          .join(","),
      );
      return new Response([header, ...rows].join("\n") + "\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    return jsonResponse(200, {
      ok: true,
      study_id: studyId,
      total: allEvents.length,
      offset,
      limit,
      events,
    });
  }

  if (req.method !== "POST" && req.method !== "DELETE") {
    return jsonResponse(405, { ok: false, code: "METHOD_NOT_ALLOWED", message: "POST or DELETE required." });
  }

  const csrfErr = checkSameOriginCsrf(req, url);
  if (csrfErr) return csrfErr;

  // POST /api/admin/studies/:studyId/world   (binds the study's export scope; #1028)
  // DELETE /api/admin/studies/:studyId/world (audited operator unbind; #1028)
  const bindWorldMatch = path.match(/^\/api\/admin\/studies\/([^/]+)\/world$/);
  if (bindWorldMatch) {
    const actorId = req.headers.get("X-Noema-Admin-Actor") || "";
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!actorId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Admin auth event required." });
    }
    const studyId = decodeURIComponent(bindWorldMatch[1]);
    if (req.method === "DELETE") {
      const parsed = await parseOptionalRequestBody(req);
      if (!parsed.ok) {
        return jsonResponse(400, { ok: false, code: "INVALID_REQUEST", message: "Invalid JSON or form body." });
      }
      const bodyReason = parsed.data && typeof parsed.data.reason === "string" ? parsed.data.reason : "";
      const queryReason = url.searchParams.get("reason") || "";
      const reason = bodyReason.trim() ? bodyReason : queryReason;
      const res = ctx.store.unbindStudyWorld({
        enabled,
        actorId,
        authEventId,
        studyId,
        reason,
        nowMs,
      });
      return jsonResponse(res.status, res);
    }
    const parsed = await parseRequestBody(req);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, code: "INVALID_REQUEST", message: "Invalid JSON or form body." });
    }
    const worldId = typeof parsed.data.world_id === "string" ? parsed.data.world_id.trim() : "";
    let authoritativeWorldType: StudyWorldType | null = null;
    let metadataLookupFailed = false;
    if (worldId && ctx.worldMetadataProvider) {
      try {
        const meta = await ctx.worldMetadataProvider(worldId);
        if (meta && (meta.world_type === "PLAY" || meta.world_type === "STUDY")) {
          // Explicit WORLD_DO classification is authoritative and cannot be overridden by StudyAdminStore.
          authoritativeWorldType = meta.world_type;
        }
      } catch {
        // Fail closed on DO lookup error so StudyAdminStore can never downgrade an unreadable PLAY world.
        metadataLookupFailed = true;
        authoritativeWorldType = "PLAY";
      }
    }
    if (!authoritativeWorldType && !metadataLookupFailed && worldId) {
      // WORLD_DO reported unclassified (`world_type: null`) or no DO provider is wired:
      // consult Steward-registered metadata in StudyAdminStore (still fails closed to PLAY if absent).
      authoritativeWorldType = ctx.store.getWorldMetadata(worldId)?.world_type ?? null;
    }
    const rawConsent = parsed.data.allow_play_world_consent;
    const allowPlayWorldConsent =
      rawConsent === true || (parsed.isForm && rawConsent === "true");
    const consentReceiptId =
      typeof parsed.data.consent_receipt_id === "string" ? parsed.data.consent_receipt_id : undefined;
    const res = ctx.store.bindStudyWorld({
      enabled,
      actorId,
      authEventId,
      studyId,
      worldId,
      worldType: authoritativeWorldType,
      allowPlayWorldConsent,
      consentReceiptId,
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  if (req.method !== "POST") {
    return jsonResponse(405, { ok: false, code: "METHOD_NOT_ALLOWED", message: "POST required." });
  }

  // POST /api/admin/studies/:studyId/consent-receipts
  // POST /api/admin/consent-receipts
  // POST /study-admin/consent-receipts
  // Steward-authenticated durable consent receipt registration (#1032 / Q14).
  const studyConsentMatch = path.match(/^\/api\/admin\/studies\/([^/]+)\/consent-receipts$/);
  if (studyConsentMatch || path === "/api/admin/consent-receipts" || path === "/study-admin/consent-receipts") {
    const actorId = req.headers.get("X-Noema-Admin-Actor") || "";
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!actorId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Steward/Admin auth event required." });
    }
    const parsed = await parseRequestBody(req);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, code: "INVALID_REQUEST", message: "Invalid JSON or form body." });
    }
    const studyId = studyConsentMatch
      ? decodeURIComponent(studyConsentMatch[1])
      : typeof parsed.data.study_id === "string"
        ? parsed.data.study_id
        : "";
    const res = ctx.store.registerConsentReceipt({
      enabled,
      actorId,
      authEventId,
      consentReceiptId: typeof parsed.data.consent_receipt_id === "string" ? parsed.data.consent_receipt_id : "",
      studyId,
      worldId: typeof parsed.data.world_id === "string" ? parsed.data.world_id : "",
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  // POST /api/admin/worlds/:worldId/metadata (authoritative PLAY vs STUDY registration)
  const worldMetaMatch = path.match(/^\/api\/admin\/worlds\/([^/]+)\/metadata$/);
  if (worldMetaMatch) {
    const actorId = req.headers.get("X-Noema-Admin-Actor") || "";
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!actorId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Admin auth event required." });
    }
    const parsed = await parseRequestBody(req);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, code: "INVALID_REQUEST", message: "Invalid JSON or form body." });
    }
    const res = ctx.store.registerWorldMetadata({
      enabled,
      actorId,
      authEventId,
      worldId: decodeURIComponent(worldMetaMatch[1]),
      worldType: typeof parsed.data.world_type === "string" ? parsed.data.world_type : "",
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  // POST /api/admin/studies/:studyId/invites
  const issueMatch = path.match(/^\/api\/admin\/studies\/([^/]+)\/invites$/);
  if (issueMatch) {
    const actorId = req.headers.get("X-Noema-Admin-Actor") || "";
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!actorId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Admin auth event required." });
    }
    const parsed = await parseRequestBody(req);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, code: "INVALID_REQUEST", message: "Invalid JSON or form body." });
    }
    const rawTtl = parsed.data.ttl_days;
    const ttlDays =
      typeof rawTtl === "number"
        ? rawTtl
        : typeof rawTtl === "string" && rawTtl.trim() !== ""
          ? Number(rawTtl)
          : undefined;
    const res = ctx.store.issueInvite({
      enabled,
      actorId,
      authEventId,
      studyId: decodeURIComponent(issueMatch[1]),
      humanPrincipalId: typeof parsed.data.human_principal_id === "string" ? parsed.data.human_principal_id : "",
      ttlDays: Number.isFinite(ttlDays) ? ttlDays : undefined,
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  // POST /api/study-admin/invites/:inviteId/accept
  const acceptMatch = path.match(/^\/api\/study-admin\/invites\/([^/]+)\/accept$/);
  if (acceptMatch) {
    const inviteId = decodeURIComponent(acceptMatch[1]);
    if (ctx.acceptAttempts) {
      const prev = ctx.acceptAttempts.get(inviteId) ?? 0;
      if (prev >= MAX_ACCEPT_ATTEMPTS_PER_INVITE) {
        return jsonResponse(429, {
          ok: false,
          code: "RATE_LIMITED",
          message: "Too many accept attempts for this invite.",
        });
      }
      ctx.acceptAttempts.set(inviteId, prev + 1);
    }
    const principalId = req.headers.get("X-Noema-Human-Principal") || "";
    const authEventId = req.headers.get("X-Noema-Auth-Event") || "";
    if (!principalId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "HumanPrincipal auth required." });
    }
    const res = ctx.store.acceptInvite({
      enabled,
      inviteId: decodeURIComponent(acceptMatch[1]),
      humanPrincipalId: principalId,
      authEventId,
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  // POST /api/admin/studies/:studyId/invites/:inviteId/revoke
  const revokeInviteMatch = path.match(/^\/api\/admin\/studies\/([^/]+)\/invites\/([^/]+)\/revoke$/);
  if (revokeInviteMatch) {
    const actorId = req.headers.get("X-Noema-Admin-Actor") || "";
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!actorId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Admin auth event required." });
    }
    const res = ctx.store.revokeInvite({
      enabled,
      actorId,
      authEventId,
      studyId: decodeURIComponent(revokeInviteMatch[1]),
      inviteId: decodeURIComponent(revokeInviteMatch[2]),
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  // POST /api/admin/studies/:studyId/grants/:principalId/revoke
  const revokeGrantMatch = path.match(/^\/api\/admin\/studies\/([^/]+)\/grants\/([^/]+)\/revoke$/);
  if (revokeGrantMatch) {
    const actorId = req.headers.get("X-Noema-Admin-Actor") || "";
    const authEventId = req.headers.get("X-Noema-Admin-Auth-Event") || "";
    if (!actorId || !authEventId) {
      return jsonResponse(401, { ok: false, code: "UNAUTHORIZED", message: "Fresh Admin auth event required." });
    }
    const res = ctx.store.revokeGrant({
      enabled,
      actorId,
      authEventId,
      studyId: decodeURIComponent(revokeGrantMatch[1]),
      humanPrincipalId: decodeURIComponent(revokeGrantMatch[2]),
      nowMs,
    });
    return jsonResponse(res.status, res);
  }

  return jsonResponse(404, { ok: false, code: "NOT_FOUND", message: "Unknown study-admin route." });
}
