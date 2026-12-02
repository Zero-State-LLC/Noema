#!/usr/bin/env node
/**
 * Permanent NOEMA live consistency smoke check (Wave 6 / S30 — ADR-0012, #733, #775).
 *
 * Verifies read-only consistency across public Worker endpoints:
 *   1. GET /version reports worker_version_id, official_client, specs_git, world_id.
 *   2. GET /ready reports ready=true, status="ACTIVE", settlement_health="HEALTHY",
 *      and world_id matching /version.
 *   3. GET /v1/watch/live and GET /v1/watch/map agree on reconstruction_fidelity.
 *   4. GET /v1/watch/live agents[] excludes system actors (actor_kind="system" / reach-maint3),
 *      recent_events[].sequence has zero duplicates, and organizations is an array.
 *   5. GET /v1/watch/live?before_sequence=<seq>&limit=5 returns valid bounded paginated
 *      history and GET /v1/watch/live?before_sequence=invalid returns HTTP 400.
 *
 * Usage:
 *   node scripts/verify_live_consistency.mjs [baseUrl]
 *
 * Programmatic usage (with injectable fetchImpl for offline unit tests):
 *   import { verifyLiveConsistency } from "./scripts/verify_live_consistency.mjs";
 */

import { pathToFileURL } from "node:url";

const SYSTEM_HANDLE_RE = /(?:^|\.)reach-maint\d*$/i;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function readFidelityFromMap(mapPayload) {
  if (!mapPayload || typeof mapPayload !== "object") return undefined;
  if (mapPayload.health && typeof mapPayload.health === "object" && "reconstruction_fidelity" in mapPayload.health) {
    return mapPayload.health.reconstruction_fidelity;
  }
  return mapPayload.reconstruction_fidelity;
}

function readReadyWorldId(readyPayload) {
  if (!readyPayload || typeof readyPayload !== "object") return undefined;
  if (readyPayload.world && typeof readyPayload.world === "object" && isNonEmptyString(readyPayload.world.world_id)) {
    return readyPayload.world.world_id;
  }
  return readyPayload.world_id;
}

function findDuplicateSequences(events) {
  const seen = new Set();
  const duplicates = [];
  for (const ev of events) {
    const seq = ev && typeof ev === "object" ? ev.sequence : undefined;
    if (!Number.isSafeInteger(seq)) continue;
    if (seen.has(seq)) {
      duplicates.push(seq);
    } else {
      seen.add(seq);
    }
  }
  return duplicates;
}

function findLeakedSystemAgents(agents) {
  const leaked = [];
  for (const ag of agents) {
    if (!ag || typeof ag !== "object") continue;
    const actorKind = String(ag.actor_kind || "").toLowerCase();
    const label = String(ag.label || ag.handle || "").trim();
    const playerId = String(ag.player_id || "").trim();
    if (
      actorKind === "system" ||
      SYSTEM_HANDLE_RE.test(label) ||
      SYSTEM_HANDLE_RE.test(playerId)
    ) {
      leaked.push({ actor_kind: ag.actor_kind ?? null, label: label || null, player_id: playerId || null });
    }
  }
  return leaked;
}

async function fetchJson(fetchImpl, url, timeoutMs) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json" },
      ...(controller ? { signal: controller.signal } : {}),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json, raw: text };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Run all read-only live consistency checks against baseUrl.
 *
 * @param {object} [options]
 * @param {string} [options.baseUrl]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeoutMs]
 */
export async function verifyLiveConsistency(options = {}) {
  const baseUrl = String(options.baseUrl || "https://noema.guru").replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Number(options.timeoutMs) : 10000;

  if (typeof fetchImpl !== "function") {
    throw new Error("fetch implementation is required");
  }

  /** @type {string[]} */
  const errors = [];
  /** @type {Record<string, { ok: boolean; detail: string }>} */
  const checks = {};

  const record = (name, pass, detail) => {
    checks[name] = { ok: pass, detail };
    if (!pass) errors.push(`${name}: ${detail}`);
  };

  // 1. GET /version
  const ver = await fetchJson(fetchImpl, `${baseUrl}/version`, timeoutMs);
  const v = ver.json && typeof ver.json === "object" ? ver.json : {};
  const hasPins =
    ver.status === 200 &&
    isNonEmptyString(v.worker_version_id) &&
    isNonEmptyString(v.official_client) &&
    isNonEmptyString(v.specs_git) &&
    isNonEmptyString(v.world_id);
  record(
    "version",
    hasPins,
    hasPins
      ? `world_id=${v.world_id} worker_version_id=${v.worker_version_id}`
      : `status=${ver.status} missing required pins (worker_version_id=${String(v.worker_version_id ?? "")}, official_client=${String(v.official_client ?? "")}, specs_git=${String(v.specs_git ?? "")}, world_id=${String(v.world_id ?? "")})`,
  );

  // 2. GET /ready
  const readyRes = await fetchJson(fetchImpl, `${baseUrl}/ready`, timeoutMs);
  const r = readyRes.json && typeof readyRes.json === "object" ? readyRes.json : {};
  const readyWorldId = readReadyWorldId(r);
  const readyOk =
    readyRes.status === 200 &&
    r.ready === true &&
    r.status === "ACTIVE" &&
    r.settlement_health === "HEALTHY" &&
    isNonEmptyString(readyWorldId) &&
    (!isNonEmptyString(v.world_id) || readyWorldId === v.world_id);
  record(
    "ready",
    readyOk,
    readyOk
      ? `ready=true status=${r.status} settlement_health=${r.settlement_health} world_id=${readyWorldId}`
      : `status=${readyRes.status} ready=${String(r.ready)} world_status=${String(r.status)} settlement_health=${String(r.settlement_health)} ready_world_id=${String(readyWorldId ?? "")} version_world_id=${String(v.world_id ?? "")}`,
  );

  // 3. GET /v1/watch/live & GET /v1/watch/map
  const liveRes = await fetchJson(fetchImpl, `${baseUrl}/v1/watch/live`, timeoutMs);
  const mapRes = await fetchJson(fetchImpl, `${baseUrl}/v1/watch/map`, timeoutMs);
  const live = liveRes.json && typeof liveRes.json === "object" ? liveRes.json : {};
  const map = mapRes.json && typeof mapRes.json === "object" ? mapRes.json : {};

  const liveFidelity = live.reconstruction_fidelity;
  const mapFidelity = readFidelityFromMap(map);
  const fidelityOk =
    liveRes.status === 200 &&
    mapRes.status === 200 &&
    typeof liveFidelity === "number" &&
    Number.isFinite(liveFidelity) &&
    typeof mapFidelity === "number" &&
    Number.isFinite(mapFidelity) &&
    liveFidelity === mapFidelity;
  record(
    "fidelity_agreement",
    fidelityOk,
    fidelityOk
      ? `live=${liveFidelity} map=${mapFidelity}`
      : `live_status=${liveRes.status} map_status=${mapRes.status} live_fidelity=${String(liveFidelity)} map_fidelity=${String(mapFidelity)}`,
  );

  // 4. /v1/watch/live agents, duplicate sequence check, organizations array
  const agentsArr = Array.isArray(live.agents) ? live.agents : null;
  const leakedSystem = agentsArr ? findLeakedSystemAgents(agentsArr) : [];
  record(
    "agents_no_system_actors",
    liveRes.status === 200 && agentsArr !== null && leakedSystem.length === 0,
    agentsArr === null
      ? "live.agents is not an array"
      : leakedSystem.length === 0
        ? `checked ${agentsArr.length} public agents`
        : `leaked system actors: ${JSON.stringify(leakedSystem)}`,
  );

  const recentArr = Array.isArray(live.recent_events) ? live.recent_events : null;
  const dupSeqs = recentArr ? findDuplicateSequences(recentArr) : [];
  record(
    "recent_events_unique_sequences",
    liveRes.status === 200 && recentArr !== null && dupSeqs.length === 0,
    recentArr === null
      ? "live.recent_events is not an array"
      : dupSeqs.length === 0
        ? `checked ${recentArr.length} recent events`
        : `duplicate sequences: ${dupSeqs.join(",")}`,
  );

  const orgsOk = liveRes.status === 200 && Array.isArray(live.organizations);
  record(
    "organizations_array",
    orgsOk,
    orgsOk ? `count=${live.organizations.length}` : `live.organizations is ${typeof live.organizations}`,
  );

  // 5. History pagination: valid ?before_sequence=<seq>&limit=5 and invalid ?before_sequence=invalid
  const seqCandidates = (recentArr || [])
    .map((e) => (e && typeof e === "object" ? e.sequence : undefined))
    .filter((s) => Number.isSafeInteger(s) && s > 0);
  const cursorSeq = seqCandidates.length
    ? Math.max(...seqCandidates)
    : Number.isSafeInteger(live.sequence) && live.sequence > 0
      ? live.sequence + 1
      : 1;

  const histRes = await fetchJson(
    fetchImpl,
    `${baseUrl}/v1/watch/live?before_sequence=${encodeURIComponent(String(cursorSeq))}&limit=5`,
    timeoutMs,
  );
  const hist = histRes.json && typeof histRes.json === "object" ? histRes.json : {};
  const histEvents = Array.isArray(hist.recent_events) ? hist.recent_events : null;
  const histDups = histEvents ? findDuplicateSequences(histEvents) : [];
  const histStrictlyOlder = histEvents
    ? histEvents.every((e) => e && Number.isSafeInteger(e.sequence) && e.sequence < cursorSeq)
    : false;
  const histOk =
    histRes.status === 200 &&
    hist.projection === "public" &&
    histEvents !== null &&
    histEvents.length <= 5 &&
    typeof hist.has_more === "boolean" &&
    histDups.length === 0 &&
    histStrictlyOlder;
  record(
    "history_pagination",
    histOk,
    histOk
      ? `before_sequence=${cursorSeq} returned=${histEvents.length} has_more=${hist.has_more}`
      : `status=${histRes.status} before_sequence=${cursorSeq} count=${histEvents ? histEvents.length : "non-array"} has_more=${String(hist.has_more)} dups=${histDups.join(",")} strictly_older=${histStrictlyOlder}`,
  );

  const badHistRes = await fetchJson(
    fetchImpl,
    `${baseUrl}/v1/watch/live?before_sequence=invalid`,
    timeoutMs,
  );
  const badHistOk = badHistRes.status === 400;
  record(
    "history_invalid_before_sequence_400",
    badHistOk,
    `status=${badHistRes.status}`,
  );

  return {
    ok: errors.length === 0,
    baseUrl,
    checks,
    errors,
  };
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const target = process.argv[2] || process.env.NOEMA_BASE_URL || "https://noema.guru";
  verifyLiveConsistency({ baseUrl: target })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 1;
    })
    .catch((err) => {
      console.error(JSON.stringify({ ok: false, baseUrl: target, error: String(err?.message || err) }, null, 2));
      process.exitCode = 1;
    });
}
