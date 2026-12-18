/**
 * Noema Stage 0 Agent Gateway (Cloudflare Worker).
 * Spec: Noema-Specs docs/PLATFORM.md · AGENT-GATEWAY.md · GENESIS.md
 *
 * Product edge: auth → PlayerPrincipal → World Durable Object.
 * Operator plane: ADMIN session (separate principal) — admin ≠ player.
 * Static assets via ASSETS binding (public/).
 */

import { adminHtml, adminLoginHtml, adminCallbackHtml } from "./admin";
import { OFFICIAL_CLIENT, SPECS_GIT } from "./hosted-live-pins";
import { playReady } from "./ops";
import {
  adminTokenConfigured,
  consumeAdminMagicLink,
  mintAdminSession,
  requestAdminMagicLink,
  exchangeAdminAccess,
  resolveAdmin,
  resolveSignedAdminHeader,
  clientIp,
} from "./admin-auth";
import {
  enforcePrincipalWorldScope,
  err,
  json,
  mintControllerToken,
  mintDevControllerToken,
  requireScope,
  resolvePrincipal,
  requireAgentPlayer,
} from "./auth";
import { resolvePlayWorld } from "./command-world";
import { handleDonateRoute } from "./x402";
import { durableAppearanceStore, handlePutPlayerAppearance } from "./appearance";
import { connectHtml, enrollHtml } from "./connect";
import { applyCors } from "./cors";
import { durableRevocationStore, isControllerRevoked } from "./controller-revocation";
import { donateHtml } from "./donate";
import {
  approveDevice,
  approveDeviceReview,
  approveTestWorldDevice,
  reviewDevicePage,
  denyDevice,
  denyDeviceReview,
  deviceReviewEmailReady,
  durableDeviceStore,
  isTestWorldAutoApproveEnabled,
  pollDeviceToken,
  previewDevice,
  startDeviceEnrollment,
} from "./device-enrollment";
import {
  bootstrapHttpsOrigin,
  decideAgentEnrollment,
  discoveryDocument,
  durableEnrollmentStore,
  getBootstrapDocument,
  previewAgentEnrollment,
  requestAgentEnrollment,
} from "./enrollment";
import { catalog, GenesisError, previewGenesis, resolveAdminGenesisWorldId, resolveAdminOperatorWorldId } from "./genesis";
import { landingHtml, notFoundHtml } from "./landing";
import { manifestoHtml } from "./manifesto";
import { privacyHtml } from "./privacy";
import { whitepaperEconomyHtml, whitepaperHtml } from "./whitepaper";
import { consumePlayMagicLink, requestPlayMagicLink } from "./play-auth";
import { playCallbackHtml } from "./play-login-html";
import { canonicalConnectCode } from "./play-mail";
import { providerOverview, verifyResend, verifySupabase } from "./provider-management";
import { robotsTxt, sitemapXml } from "./seo";
import { studyHtml } from "./study";
import type { CommandEnvelope, Env } from "./types";
import { watchHtml } from "./watch";
import { parseWatchMode } from "./watch-mode";
import { admitTestWorldId, isolatedWatchWorldId, parseSeedAliases } from "./test-world";
import { hasAuthPrivateCognition, hasPrivateCognition } from "./cognition";
import { applyPlayerCommand, stripHumanPlayLine } from "./protocol-ws";
import { acceptProtocolWebSocket, protocolHello } from "./protocol-ws";
import {
  ATTESTATION_AMRS,
  OPERATOR_ATTESTATION_HEADER,
  checkLiveAgentSeal,
  hasSignedControllerAttestation,
  parseSeal,
  verifyOperatorAttestation,
} from "./seal";
import {
  ADMIN_SESSION_LIMIT,
  ADMIN_SESSION_WINDOW_MS,
  DEVICE_DECISION_LIMIT,
  DEVICE_DECISION_WINDOW_MS,
  DEVICE_TOKEN_LIMIT,
  DEVICE_TOKEN_WINDOW_MS,
  adminSessionThrottle,
  allowThrottled,
  commandThrottle,
  deviceDecisionThrottle,
  deviceThrottle,
  deviceTokenThrottle,
} from "./rate-limit";
import { getWorldHead, summarizeCanonicalHead } from "./settle";
import { NoemaWorldDO } from "./world-do";
import { StudyAdminDO } from "./study-admin-do";
import { handleStudyAdminUiRequest } from "./study-admin-ui";
import { buildVerifiedAdminRequest } from "./cf-access";

export { NoemaWorldDO, StudyAdminDO };

// The typography HOSTED-FIRST-ENTRY pins -- Syne for display, IBM Plex
// Sans/Mono for interface and machine text -- is served from this origin
// (public/assets/fonts/, @font-face in theme/font-faces.ts). Until 2026-12 it
// came from Google Fonts, which needed fonts.googleapis.com in style-src and
// fonts.gstatic.com in font-src; both hosts are gone. font-src stays declared
// as 'self' so the policy says where fonts may come from instead of
// inheriting it (before 2026-09-01 a missing font-src silently blocked every
// font file and the pages rendered in system fallback).
//
// Cloudflare Web Analytics is injected by the zone (automatic setup). Its
// beacon script loads from static.cloudflareinsights.com (script-src) and
// reports to this origin's /cdn-cgi/rum, which connect-src 'self' already
// covers. Without the script host the beacon was blocked on every page.
//
// Google Analytics was removed in 2026-12 (owner decision 3). No Google
// script, collect or image host is admitted; Cloudflare Web Analytics is the
// only analytics on these pages.
const HTML_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' wss: http://127.0.0.1:* http://localhost:*; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

// WATCH decodes same-origin glTF assets and their embedded textures in the browser.
const WATCH_HTML_CSP = HTML_CSP
  .replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
  .replace("img-src 'self' data:", "img-src 'self' data: blob:")
  .replace("connect-src 'self'", "connect-src 'self' blob:");

function html(body: string, status = 200, cache = "no-store", csp = HTML_CSP): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": csp,
      "strict-transport-security": "max-age=31536000; includeSubDomains",
    },
  });
}

function publicText(body: string, contentType: string, cache = "public, max-age=300"): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": contentType,
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "strict-transport-security": "max-age=31536000; includeSubDomains",
    },
  });
}

function wantsHtml(request: Request): boolean {
  const accept = request.headers.get("accept") || "";
  return accept.includes("text/html");
}

function assetRequest(origin: string, assetPath: string, method: string): Request {
  return new Request(new URL(assetPath, origin).toString(), { method: method === "HEAD" ? "HEAD" : "GET" });
}

/** Longest Home waits for the world record before it renders the door alone. */
const HOME_LIVE_TIMEOUT_MS = 1200;
/** Longest Home waits for the world when it holds a recent copy to show instead. */
const HOME_LIVE_COPY_WAIT_MS = 600;
/** A copy younger than this is shown as it is, without asking the world. */
const HOME_LIVE_FRESH_MS = 15_000;
/** A copy older than this is never shown. */
const HOME_LIVE_KEEP_MS = 600_000;

/**
 * The public WATCH record for Home's portrait (Noema-Specs VISUAL-DESIGN.md §10.1.1), read from
 * the same world and Durable Object route as GET /v1/watch/live.
 *
 * The world sometimes takes seconds to answer, so Home keeps its last good record in this data
 * centre's cache. A copy under 15 s old is shown as it is. An older one, up to 10 minutes old,
 * stands in when the world has not answered within 600 ms, and is labelled stale (§10.1.1's
 * Stale state). With no copy, Home waits up to 1.2 s and then renders the door alone. The
 * world's answer, however late, renews the copy. Null when there is no world binding, the world
 * is withheld, or nothing usable is at hand in time.
 */
async function homeLive(env: Env, ctx?: ExecutionContext, origin = "https://noema.guru"): Promise<unknown | null> {
  if (!env.WORLD_DO) return null;
  const configured = env.ISOLATED_WATCH_WORLD_ID;
  const world = configured === undefined
    ? (env.DEFAULT_WORLD_ID || "world-01")
    : isolatedWatchWorldId(env.NOEMA_ENV, configured, env.DEFAULT_WORLD_ID);
  if (!world) return null;

  const cache = (globalThis as { caches?: CacheStorage }).caches?.default;
  const key = new Request(`${origin}/__home/live/${encodeURIComponent(world)}`);
  let copy: { at: number; body: Record<string, unknown> } | null = null;
  if (cache) {
    try {
      const hit = await cache.match(key);
      const at = Number(hit?.headers.get("x-home-live-at"));
      const body: unknown = hit ? await hit.json() : null;
      if (body && typeof body === "object" && Number.isFinite(at) && Date.now() - at < HOME_LIVE_KEEP_MS) {
        copy = { at, body: body as Record<string, unknown> };
      }
    } catch {
      copy = null;
    }
  }
  if (copy && Date.now() - copy.at < HOME_LIVE_FRESH_MS) return copy.body;

  const answer = (async (): Promise<unknown | null> => {
    const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(world));
    const res = await stub.fetch("https://do/watch", { headers: { "x-noema-world-id": world } });
    return res.ok ? await res.json() : null;
  })().catch(() => null);
  if (cache) {
    const keep = answer
      .then(async (body) => {
        if (!body || typeof body !== "object") return;
        await cache.put(
          key,
          new Response(JSON.stringify(body), {
            headers: {
              "content-type": "application/json",
              "cache-control": `max-age=${HOME_LIVE_KEEP_MS / 1000}`,
              "x-home-live-at": String(Date.now()),
            },
          }),
        );
      })
      .catch(() => {});
    ctx?.waitUntil(keep);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), copy ? HOME_LIVE_COPY_WAIT_MS : HOME_LIVE_TIMEOUT_MS);
  });
  try {
    const body = await Promise.race([answer, late]);
    if (body) return body;
  } finally {
    if (timer) clearTimeout(timer);
  }
  return copy ? { ...copy.body, freshness: "stale" } : null;
}

async function serveStatic(request: Request, env: Env, path: string): Promise<Response> {
  const origin = new URL(request.url).origin;
  const method = request.method;

  // Explicit path map — avoid Assets clean-URL redirect loops
  const candidates: string[] = [];
  if (path === "/" || path === "/index.html" || path === "/memo" || path === "/memo.html") {
    // World door is landingHtml(), never the marketing splash
    return html(landingHtml(), 200, "public, max-age=30");
  } else if (path === "/404" || path === "/404.html") {
    return html(notFoundHtml(), 404, "no-store");
  } else {
    candidates.push(path);
    // try .html for extensionless marketing pages
    if (!path.includes(".") && !path.startsWith("/assets/")) {
      candidates.push(`${path}.html`);
    }
  }

  if (env.ASSETS) {
    for (const assetPath of candidates) {
      const res = await env.ASSETS.fetch(assetRequest(origin, assetPath, method));
      if (res.status === 200) {
        const h = new Headers(res.headers);
        if (assetPath.startsWith("/assets/fonts/") && assetPath.endsWith(".woff2")) {
          // Versioned file names (public/assets/fonts/README.md): a new
          // upstream version is a new URL, so the bytes at one never change.
          h.set("cache-control", "public, max-age=31536000, immutable");
        } else if (assetPath.startsWith("/assets/")) {
          h.set("cache-control", "public, max-age=3600");
        } else {
          h.set("cache-control", "public, max-age=60");
        }
        h.set("x-content-type-options", "nosniff");
        h.set("x-frame-options", "DENY");
        h.set("referrer-policy", "no-referrer");
        h.set("strict-transport-security", "max-age=31536000; includeSubDomains");
        const ctype = h.get("content-type") || "";
        if (ctype.includes("text/html") && !h.has("content-security-policy")) {
          h.set(
            "content-security-policy",
            HTML_CSP,
          );
        }
        return new Response(res.body, { status: 200, headers: h });
      }
    }
  }

  // API callers get a JSON error; people (and anything else) get the branded page.
  const apiPath = /^\/(?:v1|protocol)(?:\/|$)/.test(path);
  if (apiPath && !wantsHtml(request)) {
    return applyCors(err("NOT_FOUND", path, 404), request, env);
  }
  return html(notFoundHtml(), 404, "no-store");
}

async function routeToWorld(
  env: Env,
  worldId: string,
  principal: unknown,
  envelope: CommandEnvelope,
  opts?: { allow_bootstrap?: boolean },
): Promise<Response> {
  const id = env.WORLD_DO.idFromName(worldId);
  const stub = env.WORLD_DO.get(id);
  return stub.fetch("https://do/command", {
    method: "POST",
    headers: { "content-type": "application/json", "x-noema-world-id": worldId },
    body: JSON.stringify({
      principal,
      envelope,
      world_id: worldId,
      allow_bootstrap: opts?.allow_bootstrap === true,
    }),
  });
}

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
    const stub = env.WORLD_DO.get(id);
    await stub.fetch("https://do/digest-tick", { method: "POST" });
  },

  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const cors = (res: Response) => applyCors(res, request, env);
    if (request.method === "OPTIONS") {
      return cors(new Response(null, { status: 204 }));
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (
      url.hostname === "www.noema.guru" &&
      request.method === "GET" &&
      wantsHtml(request)
    ) {
      url.hostname = "noema.guru";
      return Response.redirect(url.toString(), 308);
    }

    try {
      if (path === "/admin/studies" || path.startsWith("/study-admin/invites/")) {
        const uiRes = handleStudyAdminUiRequest(request, env.STUDY_ADMIN_UI_ENABLED);
        if (uiRes) {
          if (uiRes.status === 200) {
            // Fail closed (#1032 / Q8): whenever STUDY_ADMIN_UI_ENABLED is enabled,
            // Cloudflare Access (CF_ACCESS_TEAM_DOMAIN + CF_ACCESS_AUD) MUST be configured.
            if (!env.CF_ACCESS_TEAM_DOMAIN?.trim() || !env.CF_ACCESS_AUD?.trim()) {
              return cors(
                new Response(
                  JSON.stringify({
                    ok: false,
                    code: "CF_ACCESS_NOT_CONFIGURED",
                    message: "Study Admin UI requires Cloudflare Access (CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD).",
                  }),
                  { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } },
                ),
              );
            }
            if (path === "/admin/studies") {
              const verified = await buildVerifiedAdminRequest(request, env);
              if (!verified.ok) return cors(verified.response);
            }
          }
          return cors(uiRes);
        }
      }

      if (
        path.startsWith("/api/admin/studies/") ||
        path.startsWith("/api/admin/worlds/") ||
        path === "/api/admin/consent-receipts" ||
        path === "/study-admin/consent-receipts" ||
        path.startsWith("/api/study-admin/invites/") ||
        path.startsWith("/api/study-admin/studies/")
      ) {
        if (env.STUDY_ADMIN_UI_ENABLED !== "true" || !env.STUDY_ADMIN_DO) {
          return cors(
            new Response(
              JSON.stringify({
                ok: false,
                code: "FEATURE_DISABLED",
                message: "Study Admin UI is disabled.",
              }),
              { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" } },
            ),
          );
        }
        // Fail closed (#1032 / Q8): whenever STUDY_ADMIN_UI_ENABLED is enabled,
        // Cloudflare Access MUST be fully configured before admitting any Study Admin route.
        if (!env.CF_ACCESS_TEAM_DOMAIN?.trim() || !env.CF_ACCESS_AUD?.trim()) {
          return cors(
            new Response(
              JSON.stringify({
                ok: false,
                code: "CF_ACCESS_NOT_CONFIGURED",
                message: "Study Admin UI requires Cloudflare Access (CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD).",
              }),
              { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } },
            ),
          );
        }
        let forwardReq = request;
        if (
          path.startsWith("/api/admin/studies/") ||
          path.startsWith("/api/admin/worlds/") ||
          path === "/api/admin/consent-receipts" ||
          path === "/study-admin/consent-receipts"
        ) {
          const verified = await buildVerifiedAdminRequest(request, env);
          if (!verified.ok) return cors(verified.response);
          forwardReq = verified.request;
        }
        if (
          path.startsWith("/api/study-admin/") &&
          (request.headers.has("Authorization") ||
            request.headers.has("X-Noema-Access-Token") ||
            env.NOEMA_ENV === "production")
        ) {
          const resolved = await resolvePrincipal(request, env);
          if (resolved instanceof Response) return cors(resolved);
          if (resolved.kind !== "human") {
            return cors(err("FORBIDDEN", "HumanPrincipal required for StudyAdmin routes.", 403));
          }
          const headers = new Headers(forwardReq.headers);
          headers.delete("X-Noema-Human-Principal");
          headers.set("X-Noema-Human-Principal", resolved.identity_id);
          if (!headers.get("X-Noema-Auth-Event")) {
            headers.set("X-Noema-Auth-Event", `jwt:${resolved.session_id}`);
          }
          forwardReq = new Request(forwardReq, { headers });
        }
        const stub = env.STUDY_ADMIN_DO.get(env.STUDY_ADMIN_DO.idFromName("study-admin-v1"));
        return cors(await stub.fetch(forwardReq));
      }

      // Product entry (Specs EXPERIENCE): landing + manifesto + PLAY / WATCH / STUDY / CONNECT
      if (
        request.method === "GET" &&
        (path === "/" || path === "/index.html" || path === "/memo" || path === "/memo.html")
      ) {
        return html(landingHtml(await homeLive(env, ctx, new URL(request.url).origin)), 200, "public, max-age=30");
      }
      if (request.method === "GET" && path === "/manifesto") {
        return html(manifestoHtml(), 200, "public, max-age=30");
      }
      if ((request.method === "GET" || request.method === "HEAD") && (path === "/whitepaper" || path === "/whitepaper/economy")) {
        // Owner decision 12: the whitepaper is a page, built from the Noema-Specs Markdown.
        const page = html(path === "/whitepaper" ? whitepaperHtml() : whitepaperEconomyHtml(), 200, "public, max-age=300");
        return request.method === "HEAD" ? new Response(null, { status: 200, headers: page.headers }) : page;
      }
      if ((request.method === "GET" || request.method === "HEAD") && path === "/NOEMA-Comprehensive-Whitepaper.docx") {
        // Working Edition 0.2 contradicts the current-state record; links to it land on the current edition.
        return new Response(null, {
          status: 301,
          headers: { Location: new URL("/whitepaper", url).toString(), "Cache-Control": "public, max-age=3600" },
        });
      }
      if (request.method === "GET" && path === "/privacy") {
        return html(privacyHtml(), 200, "public, max-age=300");
      }
      if ((request.method === "GET" || request.method === "HEAD") && path === "/donate") {
        // Static collection surface: no facilitator call, no flag. It must keep
        // working when X402_ENABLED is off (plan step 0 ships first, on purpose).
        const page = html(donateHtml(env), 200, "public, max-age=300");
        return request.method === "HEAD" ? new Response(null, { status: 200, headers: page.headers }) : page;
      }
      if ((request.method === "GET" || request.method === "HEAD") && path === "/robots.txt") {
        return publicText(robotsTxt(), "text/plain; charset=utf-8");
      }
      if ((request.method === "GET" || request.method === "HEAD") && path === "/sitemap.xml") {
        return publicText(sitemapXml(), "application/xml; charset=utf-8");
      }
      if ((request.method === "GET" || request.method === "HEAD") && path === "/play") {
        const dest = new URL("/connect", url);
        dest.search = url.search;
        return Response.redirect(dest.toString(), 308);
      }
      if (request.method === "GET" && path === "/play/callback") {
        return html(playCallbackHtml());
      }
      if (request.method === "GET" && path === "/watch") {
        return html(watchHtml({ mode: parseWatchMode(url.search, "", "") }), 200, "no-store", WATCH_HTML_CSP);
      }
      if (request.method === "GET" && path === "/watch/map") {
        const dest = new URL("/watch", url);
        dest.search = url.search;
        dest.searchParams.set("mode", "map");
        return new Response(null, {
          status: 302,
          headers: {
            location: dest.toString(),
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
          },
        });
      }
      if (request.method === "GET" && path === "/study") {
        return html(studyHtml());
      }
      if (request.method === "GET" && path === "/connect") {
        const pending = canonicalConnectCode(url.searchParams.get("connect_code") || url.searchParams.get("code"));
        return html(connectHtml(env.NOEMA_ENV === "production", pending, {
          reviewEmailReady: deviceReviewEmailReady(env),
        }));
      }
      if (request.method === "GET" && path === "/connect/enroll") {
        return html(enrollHtml());
      }
      // Machine donation (x402). Deliberately ahead of the command path: a
      // donation is not a Player verb, and an unauthenticated or unclassifiable
      // caller must reach the free branch rather than a 401. When X402_ENABLED is
      // off this returns null and the path keeps answering 404 NOT_FOUND below.
      if (path === "/v1/donate") {
        const donated = await handleDonateRoute(request, env);
        if (donated) return cors(donated);
      }

      if (request.method === "GET" && path === "/.well-known/noema-agent.json") {
        return cors(json(discoveryDocument(bootstrapHttpsOrigin(env, request)), 200));
      }

      // Operator plane — NOT in product primary nav (admin ≠ player)
      const accessAdmin = env.NOEMA_ENV === "production" && url.origin === "https://noema.guru";
      if (request.method === "POST" && path === "/admin/access-session") {
        return exchangeAdminAccess(request, env);
      }
      if (request.method === "GET" && path === "/admin/login") {
        if (accessAdmin) return Response.redirect(url.origin + "/admin", 302);
        return html(adminLoginHtml());
      }
      if (request.method === "GET" && path === "/admin/callback") {
        return html(adminCallbackHtml());
      }
      if (request.method === "GET" && path === "/admin") {
        return html(adminHtml(accessAdmin));
      }

      if (request.method === "GET" && path === "/health") {
        return cors(
          json({
            status: "ok",
            service: "noema-gateway",
            stage: "0",
            env: env.NOEMA_ENV || "local",
            protocol_version: env.NOEMA_PROTOCOL_VERSION || "1",
            world_id: env.DEFAULT_WORLD_ID || "world-01",
          }),
        );
      }

      // OPERATIONS.md "Health surfaces": /health is process up, /ready is
      // world loadable, /version is product/spec/protocol/world pins plus
      // the running build id, official_client, and specs_git. The running
      // build id belongs here, not on /health.
      if (request.method === "GET" && path === "/version") {
        return cors(
          json({
            product: "noema",
            stage: "0",
            env: env.NOEMA_ENV || "local",
            protocol_version: env.NOEMA_PROTOCOL_VERSION || "1",
            world_id: env.DEFAULT_WORLD_ID || "world-01",
            // Cloudflare stamps these; absent locally, and omitted rather
            // than guessed so a missing binding never reads as a real pin.
            worker_version_id: env.CF_VERSION?.id,
            deployed_at: env.CF_VERSION?.timestamp,
            // Baked from spec-compat.json hosted_live at build time so the
            // live Worker reports the client and Specs pins it was built
            // with. Omitted when missing, never guessed.
            official_client: OFFICIAL_CLIENT,
            specs_git: SPECS_GIT,
          }),
        );
      }

      if (request.method === "GET" && path === "/ready") {
        // Typed play_blocked even when the DO is unreachable. PLAY reads this
        // field; a 500 INTERNAL would skip the fail-closed banner.
        const blocked = (world: unknown = {}) => {
          const pr = playReady("NOT_ACTIVE", "HEALTHY");
          return cors(
            json({
              ready: false,
              play_blocked: true,
              code: "WORLD_NOT_READY",
              status: pr.status,
              settlement_health: pr.settlement_health,
              world,
            }),
          );
        };
        try {
          const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
          const stub = env.WORLD_DO.get(id);
          const h = await stub.fetch("https://do/health");
          const body = (await h.json().catch(() => ({}))) as {
            ok?: boolean;
            status?: string;
            settlement_health?: string;
            playable?: boolean;
          };
          if (!h.ok) return blocked(body);
          const pr = playReady(body.status, body.settlement_health, body.playable !== false);
          return cors(
            json({
              ready: pr.ready,
              play_blocked: pr.play_blocked,
              code: pr.code,
              status: pr.status,
              settlement_health: pr.settlement_health,
              world: body,
            }),
          );
        } catch {
          return blocked({ ok: false });
        }
      }

      // Public WATCH projection (no auth — spectator). The visitor's world header is never forwarded.
      const configuredWatch = env.ISOLATED_WATCH_WORLD_ID;
      const watchWorld = configuredWatch === undefined
        ? (env.DEFAULT_WORLD_ID || "world-01")
        : isolatedWatchWorldId(env.NOEMA_ENV, configuredWatch, env.DEFAULT_WORLD_ID);
      const watchPath = ["/v1/watch/live", "/watch/live", "/v1/watch/map", "/watch/map.json", "/v1/watch/stream", "/watch/stream"].includes(path);
      if (watchPath && configuredWatch !== undefined && !watchWorld) {
        return cors(err("WORLD_FORBIDDEN", "isolated WATCH target unavailable", 503));
      }
      if (request.method === "GET" && (path === "/v1/watch/live" || path === "/watch/live")) {
        const reqUrl = new URL(request.url);
        const beforeSeq = reqUrl.searchParams.get("before_sequence");
        const limit = reqUrl.searchParams.get("limit");
        const tier = reqUrl.searchParams.get("tier");
        const roomId = reqUrl.searchParams.get("room_id");
        const cycle = reqUrl.searchParams.get("cycle");
        const doUrl = new URL("https://do/watch");
        if (beforeSeq !== null) {
          if (!/^\d+$/.test(beforeSeq) || !Number.isSafeInteger(Number(beforeSeq))) {
            return cors(err("INVALID_REQUEST", "before_sequence must be a non-negative safe integer", 400));
          }
          doUrl.searchParams.set("before_sequence", beforeSeq);
          if (limit !== null) doUrl.searchParams.set("limit", limit);
          if (tier !== null && tier !== "") doUrl.searchParams.set("tier", tier);
          if (roomId !== null && roomId !== "") doUrl.searchParams.set("room_id", roomId);
          if (cycle !== null && cycle !== "") doUrl.searchParams.set("cycle", cycle);
        }
        const id = env.WORLD_DO.idFromName(watchWorld!);
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch(doUrl.toString(), { headers: { "x-noema-world-id": watchWorld! } });
        const body = await res.json();
        return cors(json(body, res.status));
      }
      if (request.method === "GET" && (path === "/v1/watch/map" || path === "/watch/map.json")) {
        const id = env.WORLD_DO.idFromName(watchWorld!);
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/watch-map", { headers: { "x-noema-world-id": watchWorld! } });
        const body = await res.json();
        return cors(json(body, res.status));
      }
      if (path === "/v1/watch/stream" || path === "/watch/stream") {
        const id = env.WORLD_DO.idFromName(watchWorld!);
        const stub = env.WORLD_DO.get(id);
        const streamRequest = new Request("https://do/watch-stream", request);
        streamRequest.headers.set("x-noema-world-id", watchWorld!);
        return stub.fetch(streamRequest);
      }

      // ——— ADMIN API (operator token → admin-access JWT; never player tokens) ———
      if (request.method === "POST" && path === "/v1/admin/session") {
        const body = (await request.json().catch(() => ({}))) as { admin_token?: string };
        if (!body.admin_token) return cors(err("INVALID_REQUEST", "admin_token required", 400));
        if (
          !(await allowThrottled(
            adminSessionThrottle,
            env,
            `admin-session-ip:${clientIp(request)}`,
            ADMIN_SESSION_LIMIT,
            ADMIN_SESSION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many admin session requests", 429, true));
        }
        const minted = await mintAdminSession(env, body.admin_token);
        if (minted instanceof Response) return cors(minted);
        return cors(json({ ...minted, token_type: "bearer" }));
      }
      if (request.method === "POST" && path === "/v1/admin/login/request") {
        const body = (await request.json().catch(() => ({}))) as { email?: string };
        return cors(await requestAdminMagicLink(env, request, body));
      }
      if (request.method === "POST" && path === "/v1/admin/login/consume") {
        const body = (await request.json().catch(() => ({}))) as {
          token_hash?: string;
          type?: string;
          code?: string;
        };
        const minted = await consumeAdminMagicLink(env, body);
        if (minted instanceof Response) return cors(minted);
        return cors(json({ ...minted, token_type: "bearer" }));
      }

      // Public WATCH/CONNECT email login (HumanPrincipal; never inhabit)
      if (request.method === "POST" && path === "/v1/play/login/request") {
        const body = (await request.json().catch(() => ({}))) as { email?: string; next?: string; code?: string; connect_code?: string; auth_flow?: string };
        return cors(await requestPlayMagicLink(env, request, body));
      }
      if (request.method === "POST" && path === "/v1/play/login/consume") {
        const body = (await request.json().catch(() => ({}))) as {
          token_hash?: string;
          type?: string;
          code?: string;
        };
        const minted = await consumePlayMagicLink(env, body);
        if (minted instanceof Response) return cors(minted);
        return cors(json({ ...minted, token_type: "bearer" }));
      }

      if (request.method === "POST" && path === "/v1/auth/device") {
        if (!(await allowThrottled(deviceThrottle, env, `ip:${clientIp(request)}`, 20, 3_600_000))) {
          return cors(err("RATE_LIMITED", "too many device enrollments", 429, true));
        }
        const body = (await request.json().catch(() => ({}))) as {
          metadata?: { runtime?: string; appearance?: unknown };
          scopes?: string[];
          owner_email?: string;
        };
        return cors(await startDeviceEnrollment(env, request, body, { store: durableDeviceStore(env) }));
      }
      if (request.method === "GET" && path === "/v1/auth/device/review") {
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `device-review-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device review requests", 429, true));
        }
        return cors(await reviewDevicePage(env, request, { store: durableDeviceStore(env) }));
      }
      if (request.method === "POST" && path === "/v1/auth/device/review/approve") {
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `device-review-approve-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device approval requests", 429, true));
        }
        return cors(
          await approveDeviceReview(env, request, {
            store: durableDeviceStore(env),
            appearanceStore: durableAppearanceStore(env),
          }),
        );
      }
      if (request.method === "POST" && path === "/v1/auth/device/review/deny") {
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `device-review-deny-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device deny requests", 429, true));
        }
        return cors(await denyDeviceReview(env, request, { store: durableDeviceStore(env) }));
      }
      if (request.method === "GET" && path === "/v1/auth/device/preview") {
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `device-preview-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device preview requests", 429, true));
        }
        return cors(await previewDevice(env, request, { store: durableDeviceStore(env) }));
      }
      if (request.method === "POST" && path === "/v1/auth/device/approve") {
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `device-approve-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device approval requests", 429, true));
        }
        const body = (await request.json().catch(() => ({}))) as { user_code?: string };
        return cors(
          await approveDevice(env, request, body, {
            store: durableDeviceStore(env),
            appearanceStore: durableAppearanceStore(env),
          }),
        );
      }
      if (request.method === "POST" && path === "/v1/auth/device/deny") {
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `device-deny-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device deny requests", 429, true));
        }
        const body = (await request.json().catch(() => ({}))) as { user_code?: string };
        return cors(await denyDevice(env, request, body, { store: durableDeviceStore(env) }));
      }
      if (request.method === "POST" && path === "/v1/auth/device/token") {
        if (
          !(await allowThrottled(
            deviceTokenThrottle,
            env,
            `device-token-ip:${clientIp(request)}`,
            DEVICE_TOKEN_LIMIT,
            DEVICE_TOKEN_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device token polls", 429, true));
        }
        const body = (await request.json().catch(() => ({}))) as { device_code?: string };
        return cors(await pollDeviceToken(env, request, body, { store: durableDeviceStore(env) }));
      }
      if (request.method === "POST" && path === "/v1/test/device/approve") {
        if (!isTestWorldAutoApproveEnabled(env)) {
          return cors(err("NOT_FOUND", "not found", 404));
        }
        if (
          !(await allowThrottled(
            deviceDecisionThrottle,
            env,
            `test-device-approve-ip:${clientIp(request)}`,
            DEVICE_DECISION_LIMIT,
            DEVICE_DECISION_WINDOW_MS,
          ))
        ) {
          return cors(err("RATE_LIMITED", "too many device approval requests", 429, true));
        }
        const body = (await request.json().catch(() => ({}))) as { user_code?: string; world_id?: string };
        return cors(
          await approveTestWorldDevice(env, request, body, {
            store: durableDeviceStore(env),
            appearanceStore: durableAppearanceStore(env),
          }),
        );
      }
      if (request.method === "PUT" && path === "/v1/player/appearance") {
        return cors(await handlePutPlayerAppearance(env, request));
      }
      if (request.method === "POST" && path === "/v1/auth/controller/revoke") {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const body = (await request.json().catch(() => ({}))) as { controller_id?: string };
        const controller_id = String(body.controller_id || agent.controller_id);
        if (controller_id !== agent.controller_id) {
          return cors(err("NOT_AUTHORIZED", "cannot revoke another Controller", 403));
        }
        const store = durableRevocationStore(env);
        const now = new Date().toISOString();
        await store.put({
          kind: "controller",
          id: controller_id,
          controller_id,
          revoked_at: now,
          revoked_by: agent.controller_id,
        });
        if (agent.jti) {
          await store.put({
            kind: "jti",
            id: agent.jti,
            controller_id,
            revoked_at: now,
            revoked_by: agent.controller_id,
          });
        }
        return cors(json({ revoked: true, controller_id }));
      }
      if (request.method === "POST" && path === "/v1/auth/controller/rotate") {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const store = durableRevocationStore(env);
        if (await isControllerRevoked(store, agent.controller_id, agent.jti)) {
          return cors(err("NOT_AUTHORIZED", "controller revoked", 401));
        }
        if (agent.jti) {
          await store.put({
            kind: "jti",
            id: agent.jti,
            controller_id: agent.controller_id,
            revoked_at: new Date().toISOString(),
            revoked_by: agent.controller_id,
          });
        }
        const handle = agent.player_id.replace(/^player\./, "").slice(0, 32) || "player";
        const minted = await mintControllerToken(env, {
          handle,
          controllerType: "agent",
          playerId: agent.player_id,
          controllerId: agent.controller_id,
          issuedByAdmin: agent.issued_by === "admin",
          operatorId: agent.operator_id,
          amr: agent.amr && ATTESTATION_AMRS.has(agent.amr) ? agent.amr : "rotate",
          ...(agent.world_id ? { worldId: agent.world_id } : {}),
          ...(agent.provenance ? { provenance: agent.provenance } : {}),
        });
        return cors(json({ ...minted, rotated: true }));
      }

      /**
       * Operator-minted Player controller tokens (production-safe entry).
       * ADMIN only. Never open public mint. Does not re-enable dev-token.
       */
      if (request.method === "POST" && path === "/v1/admin/controller-token") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as {
          handle?: string;
          controller_type?: "human" | "agent" | "hybrid";
          expires_in?: number;
        };
        const handle = (body.handle || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
        if (!handle || handle.length < 2) {
          return cors(err("INVALID_REQUEST", "handle required (2–32 chars [A-Za-z0-9_-])", 400));
        }
        if (body.controller_type === "human" || body.controller_type === "hybrid") {
          return cors(err("NOT_AUTHORIZED", "live Controller issuance is agent-only", 403));
        }
        const minted = await mintControllerToken(env, {
          handle,
          controllerType: "agent",
          expiresIn: body.expires_in,
          issuedByAdmin: true,
          operatorId: admin.operator_id,
        });
        return cors(
          json({
            ...minted,
            issued_by: "admin",
            admin_session_id: admin.session_id,
            note:
              "Controller token for a Player. Paste into PLAY session card → Access token or use as Bearer for agents. Not an ADMIN session.",
          }),
        );
      }

      if (request.method === "POST" && path === "/v1/admin/agent/enroll") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as { email?: string; handle?: string };
        return cors(
          await requestAgentEnrollment(env, request, body, {
            store: durableEnrollmentStore(env),
            operatorId: admin.operator_id,
          }),
        );
      }
      if (request.method === "GET" && path === "/v1/agent/enroll/preview") {
        return cors(await previewAgentEnrollment(env, request, { store: durableEnrollmentStore(env) }));
      }
      if (request.method === "POST" && path === "/v1/admin/agent/enroll/decide") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as {
          enrollment_id?: string;
          token?: string;
          decision?: string;
        };
        return cors(
          await decideAgentEnrollment(env, request, body, {
            store: durableEnrollmentStore(env),
            operatorId: admin.operator_id,
          }),
        );
      }
      if (request.method === "GET" && path.startsWith("/v1/agent/bootstrap/")) {
        const enrollmentId = path.slice("/v1/agent/bootstrap/".length);
        return cors(await getBootstrapDocument(env, request, enrollmentId, { store: durableEnrollmentStore(env) }));
      }

      if (request.method === "GET" && path === "/v1/admin/watch") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch(
          `https://do/admin-watch?operator_id=${encodeURIComponent(admin.operator_id)}`,
        );
        const body = await res.json();
        return cors(json(body, res.status));
      }

      if (request.method === "GET" && path === "/v1/admin/overview") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const requested = new URL(request.url).searchParams.get("world_id") || undefined;
        const target = resolveAdminOperatorWorldId(requested, env);
        if (!target.ok) return cors(err(target.code, target.message, 400));

        const health = {
          status: "ok",
          service: "noema-gateway",
          stage: "0",
          env: env.NOEMA_ENV || "local",
          protocol_version: env.NOEMA_PROTOCOL_VERSION || "1",
          world_id: target.do_name,
        };
        const id = env.WORLD_DO.idFromName(target.do_name);
        const stub = env.WORLD_DO.get(id);
        const worldRes = await stub.fetch("https://do/admin-status");
        const world = (await worldRes.json()) as Record<string, unknown>;
        const meta = (world.meta || {}) as Record<string, unknown>;
        const worldId = String(world.world_id || env.DEFAULT_WORLD_ID || "world-01");
        const head = await getWorldHead(env, worldId);
        const canonical_head = summarizeCanonicalHead(head, {
          sequence: typeof world.sequence === "number" ? world.sequence : undefined,
          cycle: typeof world.cycle === "number" ? world.cycle : undefined,
          revision: typeof meta.revision === "number" ? meta.revision : null,
        });
        const attention: Array<{ message: string; level: string }> = [];
        if (!adminTokenConfigured(env)) {
          attention.push({ message: "ADMIN_OPERATOR_TOKEN not configured.", level: "attention" });
        }
        if (canonical_head.mismatch) {
          attention.push({ message: canonical_head.mismatch, level: "attention" });
        }
        if (meta.status === "ACTIVE") {
          attention.push({ message: "WORLD ACTIVE — Genesis configuration is frozen.", level: "ok" });
          if (meta.settlement_ok === false) {
            attention.push({
              message: "Settlement soft-failed or unset; verify SUPABASE_* and digest.",
              level: "attention",
            });
          }
        } else if (meta.status === "PAUSED") {
          attention.push({ message: "WORLD PAUSED — mutating PLAY rejected; WATCH may continue.", level: "attention" });
        } else if (meta.status === "INCIDENT") {
          attention.push({ message: "WORLD INCIDENT — mutation fail-closed until recovery.", level: "attention" });
        } else if (meta.status === "DEMO_SEED") {
          attention.push({
            message: "Demo chamber seed live. Run Genesis preview → activate for first real world.",
            level: "info",
          });
        }

        return cors(
          json({
            admin_plane: "hosted-genesis",
            ready: true,
            health,
            world,
            canonical_head,
            genesis: {
              status: meta.status,
              genesis_id: meta.genesis_id,
              profile_id: meta.profile_id,
              story_seed_ids: meta.story_seed_ids,
              world_seed: meta.world_seed,
              cycle0_digest: meta.cycle0_digest,
              config_frozen: meta.config_frozen,
              activated_at: meta.activated_at,
              settlement_id: meta.settlement_id,
              settlement_ok: meta.settlement_ok,
              do_digest: meta.do_digest,
              catalog: catalog(),
            },
            admin: {
              session_id: admin.session_id,
              role: admin.role,
              scopes: admin.scopes,
            },
            attention,
            boundaries: {
              player_sessions_cannot_promote: true,
              genesis_player_surface: false,
              service_role_to_clients: false,
              production_reseed_forbidden: true,
            },
          }),
        );
      }

      if (request.method === "GET" && path === "/v1/admin/providers") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        return cors(json(await providerOverview(env)));
      }

      if (request.method === "POST" && path === "/v1/admin/providers/verify") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as { provider?: string };
        if (body.provider === "supabase") return cors(json(await verifySupabase(env)));
        if (body.provider === "resend") return cors(json(await verifyResend(env)));
        return cors(err("INVALID_REQUEST", "provider must be supabase or resend", 400));
      }

      if (request.method === "GET" && path === "/v1/admin/genesis/catalog") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        return cors(json(catalog()));
      }

      // Preview — pure generate + store in DO; live world unchanged
      if (request.method === "POST" && path === "/v1/admin/genesis/preview") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        try {
          const body = (await request.json()) as {
            world_name?: string;
            world_seed?: string;
            profile_id?: string;
            story_seed_ids?: string[];
            world_id?: string;
          };
          const target = resolveAdminGenesisWorldId(body.world_id, env);
          if (!target.ok) {
            return cors(err(target.code, target.message, target.code === "POLICY_DENIED" ? 403 : 400));
          }
          const genesisInput = {
            world_name: body.world_name || "Perihelion Reach",
            world_seed: body.world_seed || "",
            profile_id: body.profile_id || "FRACTURED_OLD_WORLD",
            story_seed_ids: body.story_seed_ids,
            ...(String(body.world_id || "").trim() ? { world_id: target.world_id } : {}),
          };
          const result = await previewGenesis(genesisInput);
          const id = env.WORLD_DO.idFromName(target.world_id);
          const stub = env.WORLD_DO.get(id);
          const worldHeaders = { "content-type": "application/json", "x-noema-world-id": target.world_id };
          // Capture live sequence before store
          const before = (await (await stub.fetch("https://do/health", { headers: worldHeaders })).json()) as {
            sequence?: number;
          };
          await stub.fetch("https://do/genesis-preview-store", {
            method: "POST",
            headers: worldHeaders,
            body: JSON.stringify({ result }),
          });
          const after = (await (await stub.fetch("https://do/health", { headers: worldHeaders })).json()) as {
            sequence?: number;
          };
          // Determinism self-check: re-preview same inputs
          const again = await previewGenesis(genesisInput);
          const deterministic =
            again.genesis_id === result.genesis_id && again.cycle0_digest === result.cycle0_digest;

          return cors(
            json({
              result,
              determinism: {
                ok: deterministic,
                genesis_id_match: again.genesis_id === result.genesis_id,
                cycle0_digest_match: again.cycle0_digest === result.cycle0_digest,
              },
              live_world_unchanged: {
                ok: before.sequence === after.sequence,
                sequence_before: before.sequence,
                sequence_after: after.sequence,
              },
              admin_session_id: admin.session_id,
            }),
          );
        } catch (e) {
          if (e instanceof GenesisError) return cors(err(e.code, e.message, 400));
          throw e;
        }
      }

      if (request.method === "POST" && path === "/v1/admin/genesis/activate") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as {
          genesis_id?: string;
          confirm?: boolean;
          force?: boolean;
          world_id?: string;
        };
        if (!body.genesis_id) return cors(err("INVALID_REQUEST", "genesis_id required", 400));
        if (!body.confirm) {
          return cors(err("CONFIRMATION_REQUIRED", "confirm: true required for activation", 400));
        }
        const envName = (env.NOEMA_ENV || "local").toLowerCase();
        if (body.force && envName === "production") {
          return cors(err("POLICY_DENIED", "force supersede forbidden in production", 403));
        }
        const target = resolveAdminGenesisWorldId(body.world_id, env);
        if (!target.ok) {
          return cors(err(target.code, target.message, target.code === "POLICY_DENIED" ? 403 : 400));
        }
        const id = env.WORLD_DO.idFromName(target.world_id);
        const stub = env.WORLD_DO.get(id);
        const worldHeaders = { "content-type": "application/json", "x-noema-world-id": target.world_id };
        const res = await stub.fetch("https://do/genesis-activate", {
          method: "POST",
          headers: worldHeaders,
          body: JSON.stringify({
            genesis_id: body.genesis_id,
            admin_session_id: admin.session_id,
            force: Boolean(body.force),
            ...(String(body.world_id || "").trim() ? { world_id: target.world_id } : {}),
          }),
        });
        const data = await res.json();
        return cors(json(data, res.status));
      }

      if (request.method === "GET" && path === "/v1/admin/digests") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/digests");
        return cors(json(await res.json(), res.status));
      }

      if (request.method === "POST" && path === "/v1/admin/digest-config") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = await request.json().catch(() => ({}));
        const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/digest-config", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return cors(json(await res.json(), res.status));
      }

      if (request.method === "POST" && path === "/v1/admin/digest-tick") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/digest-tick", { method: "POST" });
        return cors(json(await res.json(), res.status));
      }

      if (request.method === "POST" && path === "/v1/admin/tempo") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as {
          action?: string;
          mode?: string;
          reason?: string;
          world_id?: string;
          now?: number;
        };
        const target = resolveAdminOperatorWorldId(body.world_id, env);
        if (!target.ok) return cors(err(target.code, target.message, 400));
        const id = env.WORLD_DO.idFromName(target.do_name);
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/admin-tempo", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: body.action,
            mode: body.mode,
            reason: body.reason,
            now: body.now,
          }),
        });
        return cors(json(await res.json(), res.status));
      }

      if (request.method === "POST" && path === "/v1/admin/lifecycle") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as { action?: string; reason?: string; world_id?: string };
        const target = resolveAdminOperatorWorldId(body.world_id, env);
        if (!target.ok) return cors(err(target.code, target.message, 400));
        const id = env.WORLD_DO.idFromName(target.do_name);
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/admin-lifecycle", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: body.action, reason: body.reason, admin_session_id: admin.session_id }),
        });
        const payload = (await res.json()) as Record<string, unknown>;
        return cors(json({ ...payload, operator_session: admin.session_id }, res.status));
      }

      if (request.method === "POST" && path === "/v1/admin/reseed") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const envName = (env.NOEMA_ENV || "local").toLowerCase();
        if (envName === "production") {
          return cors(err("POLICY_DENIED", "reseed disabled in production", 403));
        }
        const id = env.WORLD_DO.idFromName(env.DEFAULT_WORLD_ID || "world-01");
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/admin-reseed", { method: "POST" });
        const body = (await res.json()) as Record<string, unknown>;
        return cors(json({ ...body, operator_session: admin.session_id }, res.status));
      }

      // Explicit local/test/dev only: mint controller token for human or agent demos.
      // Missing, preview, and production modes fail closed.
      if (request.method === "POST" && path === "/v1/auth/dev-token") {
        const envName = (env.NOEMA_ENV || "").toLowerCase();
        if (!new Set(["local", "test", "dev"]).has(envName)) {
          return cors(err("NOT_AUTHORIZED", "dev-token disabled outside explicit local development", 403));
        }
        const body = (await request.json().catch(() => ({}))) as {
          handle?: string;
          controller_type?: "human" | "agent";
        };
        const handle = (body.handle || "demo").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "demo";
        if (body.controller_type === "human") {
          return cors(err("NOT_AUTHORIZED", "dev-token inhabit mint is agent-only", 403));
        }
        const minted = await mintDevControllerToken(env, handle, "agent");
        return cors(json({ ...minted, token_type: "bearer" }));
      }

      // Who am I
      if (request.method === "GET" && path === "/v1/me") {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        return cors(json({ principal }));
      }

      // Command path (HTTP). Agents inhabit. Humans watch.
      if (request.method === "POST" && (path === "/v1/command" || path === "/protocol/v1/command")) {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const throttleKey = "player_id" in principal && principal.player_id
          ? `player:${principal.player_id}`
          : `human:${"identity_id" in principal ? principal.identity_id : "anon"}`;
        if (!(await allowThrottled(commandThrottle, env, throttleKey, 120, 60_000))) {
          return cors(err("RATE_LIMITED", "too many commands", 429, true));
        }

        const envelope = (await request.json()) as CommandEnvelope;
        const doRes = await applyPlayerCommand(env, request, principal, envelope, routeToWorld);
        const data = await doRes.json();
        return cors(json(data, doRes.status));
      }

      if (request.method === "POST" && path === "/v1/operator/player/public-activity") {
        const admin = await resolveAdmin(request, env);
        if (admin instanceof Response) return cors(admin);
        const body = (await request.json().catch(() => ({}))) as {
          player_id?: unknown;
          public_activity?: unknown;
          resident_id?: unknown;
          world_id?: string;
        };
        const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
        if (!playerId || typeof body.public_activity !== "boolean") {
          return cors(err("INVALID_REQUEST", "player_id and boolean public_activity required", 400));
        }
        const isolated = isolatedWatchWorldId(env.NOEMA_ENV, env.ISOLATED_WATCH_WORLD_ID, env.DEFAULT_WORLD_ID);
        const target = isolated && body.world_id === isolated
          ? { ok: true as const, do_name: isolated }
          : resolveAdminOperatorWorldId(body.world_id, env);
        if (!target.ok) return cors(err(target.code, target.message, 400));
        const id = env.WORLD_DO.idFromName(target.do_name);
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/operator/player/public-activity", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": target.do_name },
          body: JSON.stringify({
            player_id: playerId,
            public_activity: body.public_activity,
            resident_id: body.resident_id,
            admin_session_id: admin.session_id,
          }),
        });
        const payload = (await res.json()) as Record<string, unknown>;
        return cors(json({ ...payload, operator_session: admin.session_id }, res.status));
      }

      // Isolated hosted canonical verification. Not a PLAY command path.
      if (request.method === "POST" && path === "/v1/operator/test-world/command") {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const admin = await resolveSignedAdminHeader(request, env);
        if (admin instanceof Response) return cors(admin);
        const denied = requireScope(agent, "noema.action.submit");
        if (denied) return cors(denied);

        const body = (await request.json().catch(() => ({}))) as CommandEnvelope & { world_id?: string };
        const admitted = admitTestWorldId(body.world_id, env.DEFAULT_WORLD_ID);
        if (!admitted.ok) return cors(err(admitted.code, admitted.message, 403));
        const scopeDenied = enforcePrincipalWorldScope(agent, admitted.world_id, body.world_id);
        if (scopeDenied) return cors(scopeDenied);
        if (!body.command || !body.request_id) {
          return cors(err("INVALID_REQUEST", "command and request_id required", 400));
        }
        if (hasPrivateCognition(body)) {
          return cors(err("INVALID_REQUEST", "private cognition fields are not accepted", 400));
        }

        const envelope: CommandEnvelope = stripHumanPlayLine({
          request_id: body.request_id,
          command: body.command,
          arguments: body.arguments,
          idempotency_key: body.idempotency_key,
          player_id: body.player_id,
        });
        const doRes = await routeToWorld(env, admitted.world_id, agent, envelope, { allow_bootstrap: true });
        const data = await doRes.json();
        return cors(json(data, doRes.status));
      }

      // Isolated recover/pause for test.hosted-canonical.* only.
      // Never use /v1/admin/lifecycle here — that path is DEFAULT_WORLD_ID (Perihelion).
      if (request.method === "POST" && path === "/v1/operator/test-world/lifecycle") {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const admin = await resolveSignedAdminHeader(request, env);
        if (admin instanceof Response) return cors(admin);
        const denied = requireScope(agent, "noema.action.submit");
        if (denied) return cors(denied);

        const body = (await request.json().catch(() => ({}))) as { world_id?: string; action?: string; reason?: string };
        const admitted = admitTestWorldId(body.world_id, env.DEFAULT_WORLD_ID);
        if (!admitted.ok) return cors(err(admitted.code, admitted.message, 403));
        const scopeDenied = enforcePrincipalWorldScope(agent, admitted.world_id, body.world_id);
        if (scopeDenied) return cors(scopeDenied);
        const action = String(body.action || "").toLowerCase();
        if (action !== "recover") {
          return cors(err("INVALID_REQUEST", "action must be recover", 400));
        }
        const id = env.WORLD_DO.idFromName(admitted.world_id);
        const stub = env.WORLD_DO.get(id);
        const res = await stub.fetch("https://do/admin-lifecycle", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": admitted.world_id },
          body: JSON.stringify({
            action: "recover",
            reason: body.reason || "isolated test-world recover",
            admin_session_id: admin.session_id,
            world_id: admitted.world_id,
          }),
        });
        const payload = (await res.json()) as Record<string, unknown>;
        return cors(json({ ...payload, world_id: admitted.world_id }, res.status));
      }

      // Isolated instance verification is operator-only; never a public WATCH or PLAY command.
      if (request.method === "POST" && path === "/v1/operator/test-world/instance") {
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const admin = await resolveSignedAdminHeader(request, env);
        if (admin instanceof Response) return cors(admin);
        const denied = requireScope(agent, "noema.action.submit");
        if (denied) return cors(denied);
        const body = (await request.json().catch(() => ({}))) as { world_id?: string; action?: string };
        const worldId = isolatedWatchWorldId(env.NOEMA_ENV, body.world_id, env.DEFAULT_WORLD_ID);
        if (!worldId || worldId !== env.ISOLATED_WATCH_WORLD_ID) {
          return cors(err("WORLD_FORBIDDEN", "test world not configured", 403));
        }
        const scopeDenied = enforcePrincipalWorldScope(agent, worldId, body.world_id);
        if (scopeDenied) return cors(scopeDenied);
        if (body.action !== "probe" && body.action !== "evict") {
          return cors(err("INVALID_REQUEST", "action must be probe or evict", 400));
        }
        const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(worldId));
        const res = await stub.fetch(`https://do/isolated-instance/${body.action}`, {
          method: "POST", headers: { "x-noema-world-id": worldId },
        });
        return cors(json(await res.json(), res.status));
      }

      // Test-only: seed the calling Agent's retained command_aliases in an isolated test world.
      if (request.method === "POST" && path === "/v1/operator/test-world/tempo-pin") {
        if (env.NOEMA_ENV !== "test") return cors(err("NOT_FOUND", "not found", 404));
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const admin = await resolveSignedAdminHeader(request, env);
        if (admin instanceof Response) return cors(admin);
        const denied = requireScope(agent, "noema.action.submit");
        if (denied) return cors(denied);
        const body: unknown = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            Object.keys(body).some((key) => key !== "world_id")) {
          return cors(err("INVALID_REQUEST", "only world_id is permitted", 400));
        }
        const raw = (body as { world_id?: unknown }).world_id;
        if (typeof raw !== "string") return cors(err("WORLD_FORBIDDEN", "world_id must be a string", 403));
        const admitted = admitTestWorldId(raw, env.DEFAULT_WORLD_ID);
        if (!admitted.ok) return cors(err(admitted.code, admitted.message, 403));
        const scopeDenied = enforcePrincipalWorldScope(agent, admitted.world_id, raw);
        if (scopeDenied) return cors(scopeDenied);
        if (admitted.world_id !== env.ISOLATED_WATCH_WORLD_ID) {
          return cors(err("WORLD_FORBIDDEN", "test world not configured", 403));
        }
        const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(admitted.world_id));
        const res = await stub.fetch("https://do/isolated-tempo/pin", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": admitted.world_id },
          body: JSON.stringify({ world_id: admitted.world_id }),
        });
        return cors(json(await res.json(), res.status));
      }

      if (request.method === "POST" && path === "/v1/operator/test-world/seed") {
        if (env.NOEMA_ENV !== "test") return cors(err("NOT_FOUND", "not found", 404));
        const principal = await resolvePrincipal(request, env);
        if (principal instanceof Response) return cors(principal);
        const agent = requireAgentPlayer(principal);
        if (agent instanceof Response) return cors(agent);
        const admin = await resolveSignedAdminHeader(request, env);
        if (admin instanceof Response) return cors(admin);
        const denied = requireScope(agent, "noema.action.submit");
        if (denied) return cors(denied);
        const body = (await request.json().catch(() => ({}))) as { world_id?: string; aliases?: Record<string, string> };
        const admitted = admitTestWorldId(body.world_id, env.DEFAULT_WORLD_ID);
        if (!admitted.ok) return cors(err(admitted.code, admitted.message, 403));
        const scopeDenied = enforcePrincipalWorldScope(agent, admitted.world_id, body.world_id);
        if (scopeDenied) return cors(scopeDenied);
        if (admitted.world_id !== env.ISOLATED_WATCH_WORLD_ID) {
          return cors(err("WORLD_FORBIDDEN", "test world not configured", 403));
        }
        const aliases = parseSeedAliases(body.aliases);
        if (!aliases) return cors(err("INVALID_REQUEST", "aliases must be 1-8 valid name/value entries", 400));
        const stub = env.WORLD_DO.get(env.WORLD_DO.idFromName(admitted.world_id));
        const res = await stub.fetch("https://do/admin-seed-aliases", {
          method: "POST",
          headers: { "content-type": "application/json", "x-noema-world-id": admitted.world_id },
          body: JSON.stringify({ world_id: admitted.world_id, player_id: agent.player_id, aliases }),
        });
        return cors(json(await res.json(), res.status));
      }

      // Minimal agent-protocol-shaped AUTH for adapters
      if (request.method === "POST" && path === "/protocol/v1") {
        const body = (await request.json()) as {
          type?: string;
          request_id?: string;
          world_id?: string;
          body?: { access_token?: string; token?: string; world_id?: string };
        };
        if (body.type === "HELLO") {
          const hello = protocolHello(body as { type?: string; request_id?: string; body?: Record<string, unknown> }, env);
          const status = hello.type === "ERROR" ? 400 : 200;
          return cors(json(hello, status));
        }
        if (body.type === "AUTH") {
          if (hasAuthPrivateCognition(body)) {
            return cors(err("INVALID_REQUEST", "private cognition fields are not accepted", 400));
          }
          const token = body.body?.access_token || body.body?.token;
          if (!token) return cors(err("NOT_AUTHORIZED", "access_token required"));
          const fake = new Request(request.url, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const principal = await resolvePrincipal(fake, env);
          if (principal instanceof Response) return cors(principal);
          const agent = requireAgentPlayer(principal);
          if (agent instanceof Response) return cors(agent);
          const requestedWorldId = String(body.world_id || body.body?.world_id || "");
          const targetWorld = resolvePlayWorld(requestedWorldId, env.DEFAULT_WORLD_ID);
          if (targetWorld.kind === "deny") return cors(err(targetWorld.code, targetWorld.message, 403));
          const worldScopeDenied = enforcePrincipalWorldScope(agent, targetWorld.world_id, requestedWorldId);
          if (worldScopeDenied) return cors(worldScopeDenied);
          const rawAttestation =
            typeof (body.body as { operator_attestation?: unknown } | undefined)?.operator_attestation === "string"
              ? String((body.body as { operator_attestation?: string }).operator_attestation).trim()
              : request.headers.get(OPERATOR_ATTESTATION_HEADER)?.trim() || "";
          let attested = hasSignedControllerAttestation(agent);
          let attestPromptHash: string | null = null;
          if (rawAttestation) {
            const verified = await verifyOperatorAttestation(env, rawAttestation, agent);
            if (!verified.ok) return cors(err("NOT_AUTHORIZED", verified.message, 401));
            attested = true;
            attestPromptHash = verified.prompt_version_hash;
          }
          const rawSeal = (body.body as { prompt_version_hash?: unknown; prompt_version?: unknown } | undefined);
          const sealRawStr = rawSeal?.prompt_version_hash ?? rawSeal?.prompt_version;
          const sealed = checkLiveAgentSeal({
            controllerType: agent.controller_type,
            worldKind: targetWorld.kind,
            rawPresented: sealRawStr == null ? null : String(sealRawStr),
            presented: parseSeal(sealRawStr) || attestPromptHash,
            attested,
          });
          if (!sealed.ok) return cors(err(sealed.code, sealed.message, 401));
          return cors(
            json({
              protocol: "agent-protocol/v1",
              type: "AUTH_ACK",
              request_id: body.request_id,
              agent_id: agent.agent_id,
              body: {
                session_id: agent.session_id,
                player_id: agent.player_id,
                controller_id: agent.controller_id,
                agent_id: agent.agent_id,
                scopes: agent.scopes,
                ...(sealed.seal ? { prompt_version_hash: sealed.seal } : {}),
                ...(sealed.attested ? { attested: true } : {}),
              },
            }),
          );
        }
        return cors(err("INVALID_REQUEST", "use POST /v1/command or GET /protocol/v1/ws for ACT after AUTH", 400));
      }

      if (path === "/protocol/v1/ws") {
        return acceptProtocolWebSocket(request, env, routeToWorld);
      }

      // Static assets (/assets/*, 404). Product home aliases are landingHtml().
      if (request.method === "GET" || request.method === "HEAD") {
        return serveStatic(request, env, path);
      }

      return cors(err("NOT_FOUND", path, 404));
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      return cors(json({ error: { code: "INTERNAL", message: "internal error" } }, 500));
    }
  },
} satisfies ExportedHandler<Env>;
