/**
 * Home portrait: the place as it stands, below the world door.
 *
 * Authority: Noema-Specs docs/VISUAL-DESIGN.md §10.1.1 (owner decisions 2, 3, 10, 18 and 19 of
 * 2026-12-05). Only fields from the public /v1/watch/live projection are shown, and nothing is
 * estimated: a field the record does not carry leaves its slot out. The server renders the
 * portrait, so it reads the same without JavaScript; the inline script only refreshes it.
 */

/** A site of the world, from rooms[]. The slug is the one WATCH reads from ?place=. */
export interface PortraitSite {
  slug: string;
  name: string;
  active: boolean;
  states: string[];
  exits: string[];
}

/** A resident operated by Zero State, from agents[]. Never a Player and never counted as one. */
export interface PortraitResident {
  name: string;
  site: string;
  siteName: string;
  office: string;
  deed: string;
  at: number | null;
}

export interface PortraitOrg {
  name: string;
  charter: string;
  offices: string[];
}

export interface Portrait {
  sites: PortraitSite[];
  routes: Array<[string, string]>;
  residents: PortraitResident[];
  orgs: PortraitOrg[];
  cycle: number | null;
  sequence: number | null;
  live: boolean;
  status: "active" | "paused" | "incident" | "unknown";
}

const MAX_SITES = 24;
const MAX_RESIDENTS = 12;
const MAX_ORGS = 6;

/** Ids the public projection must never leak into copy. Matches homeExcerptFromLive. */
export const ID_LEAK = /\b(?:player|room|entity|ctrl|event|controller|org)\.[a-z0-9._-]+/i;
/**
 * HOSTED-FIRST-ENTRY's first-read ban covers all of `/`, the portrait included. Here it is
 * matched as whole words, so world words such as "contest" or "latest" stay; an office title
 * or charter that uses a banned word is withheld from Home (it stays visible on WATCH).
 */
export const FIRST_READ_BAN =
  /\b(?:apparatus|ledger|conformance|capability|evidence|humans\s*&\s*agents|stage\s*0|notice|test|capture|learn|research|experimental)\b/i;
/** Operational residue from gate runs in the world record (gate letters, issue numbers, cohorts). */
export const OPS_MARK = /\bgate\s+[a-f]\b|#\d|\bcohort\b|\bre-?capture\b|\bprojection\b/i;

function text(value: unknown, max = 160): string {
  const s = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!s || s.length > max || ID_LEAK.test(s)) return "";
  return s;
}

/** Copy that may appear on Home: no ids, no banned first-read words, no gate-run residue. */
function homeText(value: unknown, max = 160): string {
  const s = text(value, max);
  return s && !FIRST_READ_BAN.test(s) && !OPS_MARK.test(s) ? s : "";
}

function band(value: unknown): string {
  const s = typeof value === "string" ? value.trim().toLowerCase().replace(/_/g, " ") : "";
  return /^[a-z][a-z ]{0,23}$/.test(s) && !FIRST_READ_BAN.test(s) ? s : "";
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export const SLUG = /^room\.([a-z0-9][a-z0-9-]{0,63})$/;

/** The portrait from a /v1/watch/live body, or null when the record cannot carry one. */
export function portraitFromLive(live: unknown): Portrait | null {
  if (!live || typeof live !== "object") return null;
  const d = live as Record<string, unknown>;
  const rows = Array.isArray(d.rooms) ? d.rooms.slice(0, MAX_SITES) : [];
  const sites: PortraitSite[] = [];
  const byId = new Map<string, PortraitSite>();
  const byName = new Map<string, PortraitSite>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const slug = typeof r.room_id === "string" ? SLUG.exec(r.room_id)?.[1] : undefined;
    const name = homeText(r.name, 48);
    if (!slug || !name || byId.has(slug)) continue;
    const states: string[] = [];
    const market = band(r.market_band);
    if (market) states.push(`market ${market}`);
    const pressure = band(r.pressure_band);
    if (pressure) states.push(`pressure ${pressure}`);
    const scar = band(r.scar_band);
    if (scar) states.push(`scars ${scar}`);
    const crime = band(r.crime_band);
    if (crime) states.push(`crime ${crime}`);
    const tradition = band(r.tradition_status);
    if (tradition) states.push(`tradition ${tradition}`);
    const exits = (Array.isArray(r.exits) ? r.exits : [])
      .map((e) => (e && typeof e === "object" ? SLUG.exec(String((e as { to_room_id?: unknown }).to_room_id))?.[1] : undefined))
      .filter((s): s is string => Boolean(s));
    const site: PortraitSite = { slug, name, active: r.active === true, states, exits };
    sites.push(site);
    byId.set(slug, site);
    byName.set(name.toLowerCase(), site);
  }
  if (sites.length < 2) return null;
  sites.sort((a, b) => a.slug.localeCompare(b.slug));

  const seen = new Set<string>();
  const routes: Array<[string, string]> = [];
  for (const site of sites) {
    for (const to of site.exits) {
      if (!byId.has(to) || to === site.slug) continue;
      const [a, b] = site.slug < to ? [site.slug, to] : [to, site.slug];
      if (seen.has(`${a}|${b}`)) continue;
      seen.add(`${a}|${b}`);
      routes.push([a, b]);
    }
  }
  routes.sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));

  const residents: PortraitResident[] = [];
  for (const row of Array.isArray(d.agents) ? d.agents : []) {
    if (residents.length >= MAX_RESIDENTS) break;
    if (!row || typeof row !== "object") continue;
    const a = row as Record<string, unknown>;
    // agents[] also lists live Players; only a row with a public resident id is Zero State's.
    if (typeof a.resident_id !== "string" || !a.resident_id) continue;
    const name = homeText(a.label, 40);
    if (!name || residents.some((r) => r.name === name)) continue;
    const roomSlug = typeof a.room_id === "string" ? SLUG.exec(a.room_id)?.[1] : undefined;
    const site = (roomSlug && byId.get(roomSlug)) || byName.get(String(a.room_name || "").trim().toLowerCase());
    if (!site) continue;
    let deed = homeText(a.last_action, 120);
    if (deed.startsWith(`${name} `)) deed = deed.slice(name.length + 1);
    const at = typeof a.last_action_at === "number" && Number.isFinite(a.last_action_at) && a.last_action_at > 0 ? a.last_action_at : null;
    residents.push({ name, site: site.slug, siteName: site.name, office: homeText(a.office, 40), deed, at });
  }
  residents.sort((x, y) => x.name.localeCompare(y.name));

  const orgs: PortraitOrg[] = [];
  for (const row of Array.isArray(d.organizations) ? d.organizations : []) {
    if (!row || typeof row !== "object") continue;
    const o = row as Record<string, unknown>;
    const name = homeText(o.name, 60);
    const charter = homeText(o.charter, 140);
    if (!name) continue;
    const held = (Array.isArray(o.offices) ? o.offices : [])
      .filter((x) => x && typeof x === "object" && (x as { status?: unknown }).status === "OCCUPIED")
      .map((x) => homeText((x as { title?: unknown }).title, 40))
      .filter(Boolean);
    if (!held.length) continue;
    const same = orgs.find((g) => g.name === name);
    if (same) {
      for (const t of held) if (!same.offices.includes(t)) same.offices.push(t);
      if (!same.charter && charter) same.charter = charter;
      continue;
    }
    // A charter that fails the first-read rules hides the organisation rather than showing it bare.
    if (typeof o.charter === "string" && o.charter.trim() && !charter) continue;
    if (orgs.length >= MAX_ORGS) continue;
    orgs.push({ name, charter, offices: [...new Set(held)] });
  }

  const narrative = d.narrative && typeof d.narrative === "object" ? (d.narrative as Record<string, unknown>) : {};
  const now = narrative.now && typeof narrative.now === "object" ? (narrative.now as Record<string, unknown>) : {};
  const rawStatus = String(d.world_status || "").toUpperCase();
  const status = rawStatus === "ACTIVE" ? "active" : rawStatus === "PAUSED" ? "paused" : rawStatus === "INCIDENT" ? "incident" : "unknown";
  return {
    sites,
    routes,
    residents,
    orgs,
    cycle: count(d.cycle) ?? count(now.cycle),
    sequence: count(d.sequence) ?? count(now.sequence),
    live: d.freshness === "live" && status === "active",
    status,
  };
}

/** One refresh of the portrait, for the Home script. */
export interface PortraitTick {
  cycle: number | null;
  sequence: number | null;
  live: boolean;
  status: Portrait["status"];
  residents: Array<{ name: string; site: string; deed: string; at: number | null }>;
  events: Array<{ site: string; sequence: number }>;
}

/**
 * The parts of the portrait that change between refreshes. Self-contained (the Home script
 * embeds its source), so it repeats the filters above; a test holds them equal.
 */
export function portraitTick(data: unknown): PortraitTick {
  const SLUG_RE = /^room\.([a-z0-9][a-z0-9-]{0,63})$/;
  const ID_RE = /\b(?:player|room|entity|ctrl|event|controller|org)\.[a-z0-9._-]+/i;
  const BAN_RE =
    /\b(?:apparatus|ledger|conformance|capability|evidence|humans\s*&\s*agents|stage\s*0|notice|test|capture|learn|research|experimental)\b/i;
  const OPS_RE = /\bgate\s+[a-f]\b|#\d|\bcohort\b|\bre-?capture\b|\bprojection\b/i;
  const clean = (v: unknown, max: number): string => {
    const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
    return s && s.length <= max && !ID_RE.test(s) && !BAN_RE.test(s) && !OPS_RE.test(s) ? s : "";
  };
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const slugOf = (v: unknown): string => {
    const m = SLUG_RE.exec(typeof v === "string" ? v : "");
    return m ? m[1] : "";
  };
  const d = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const residents: PortraitTick["residents"] = [];
  for (const row of Array.isArray(d.agents) ? d.agents : []) {
    if (residents.length >= 12) break;
    if (!row || typeof row !== "object") continue;
    const a = row as Record<string, unknown>;
    if (typeof a.resident_id !== "string" || !a.resident_id) continue;
    const name = clean(a.label, 40);
    const site = slugOf(a.room_id);
    if (!name || !site) continue;
    let deed = clean(a.last_action, 120);
    if (deed.startsWith(name + " ")) deed = deed.slice(name.length + 1);
    const at = typeof a.last_action_at === "number" && Number.isFinite(a.last_action_at) && a.last_action_at > 0 ? a.last_action_at : null;
    residents.push({ name, site, deed, at });
  }
  const narrative = d.narrative && typeof d.narrative === "object" ? (d.narrative as Record<string, unknown>) : {};
  const rows = [narrative.now, ...(Array.isArray(narrative.recently) ? narrative.recently : []), ...(Array.isArray(d.recent_events) ? d.recent_events : [])];
  const events: PortraitTick["events"] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const e = row as Record<string, unknown>;
    const site = slugOf(e.room_id);
    const sequence = num(e.sequence);
    if (site && sequence !== null && !events.some((x) => x.sequence === sequence)) events.push({ site, sequence });
  }
  const rawStatus = String(d.world_status || "").toUpperCase();
  const status = rawStatus === "ACTIVE" ? "active" : rawStatus === "PAUSED" ? "paused" : rawStatus === "INCIDENT" ? "incident" : "unknown";
  return {
    cycle: num(d.cycle),
    sequence: num(d.sequence),
    live: d.freshness === "live" && status === "active",
    status,
    residents,
    events,
  };
}

// ——— Route graph layout ——————————————————————————————————————————————————————

export const GRAPH_W = 1000;
export const GRAPH_H = 560;
const PAD_X = 120;
const PAD_Y = 90;

export interface SitePoint {
  x: number;
  y: number;
  /** -1 when labels go above the node, 1 when they go below: away from the centre. */
  dir: -1 | 1;
}

const layoutCache = new Map<string, Record<string, SitePoint>>();

/**
 * A deterministic drawing of the site graph: stress majorization on hop distances, rotated to
 * its long axis and fitted to the frame. The same sites and routes always give the same picture.
 */
export function layoutSites(slugs: string[], routes: Array<[string, string]>): Record<string, SitePoint> {
  const ids = [...new Set(slugs)].sort();
  const key = `${ids.join(",")}|${routes.map((r) => r.join("-")).join(",")}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const n = ids.length;
  const at = new Map(ids.map((id, i) => [id, i]));
  const adj = ids.map(() => new Set<number>());
  for (const [a, b] of routes) {
    const i = at.get(a);
    const j = at.get(b);
    if (i === undefined || j === undefined || i === j) continue;
    adj[i].add(j);
    adj[j].add(i);
  }
  const D = ids.map((_, s) => {
    const dist = new Array<number>(n).fill(Infinity);
    dist[s] = 0;
    const queue = [s];
    for (let q = 0; q < queue.length; q++) {
      for (const v of adj[queue[q]]) {
        if (dist[v] === Infinity) {
          dist[v] = dist[queue[q]] + 1;
          queue.push(v);
        }
      }
    }
    return dist;
  });
  const finite = D.flat().filter(Number.isFinite);
  const far = (finite.length ? Math.max(...finite) : 1) + 1;
  for (const row of D) for (let j = 0; j < n; j++) if (!Number.isFinite(row[j])) row[j] = far;

  const hub = [...ids.keys()].sort((a, b) => adj[b].size - adj[a].size || a - b)[0] ?? 0;
  const order = [...ids.keys()].sort((a, b) => D[hub][a] - D[hub][b] || a - b);
  let X = new Array<number>(n).fill(0);
  let Y = new Array<number>(n).fill(0);
  order.forEach((v, k) => {
    X[v] = Math.cos((2 * Math.PI * k) / n);
    Y[v] = Math.sin((2 * Math.PI * k) / n);
  });
  for (let it = 0; it < 240; it++) {
    const nx = new Array<number>(n).fill(0);
    const ny = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let sw = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const w = 1 / (D[i][j] * D[i][j]);
        const dx = X[i] - X[j];
        const dy = Y[i] - Y[j];
        const dist = Math.hypot(dx, dy) || 1e-9;
        nx[i] += w * (X[j] + (D[i][j] * dx) / dist);
        ny[i] += w * (Y[j] + (D[i][j] * dy) / dist);
        sw += w;
      }
      nx[i] = sw ? nx[i] / sw : X[i];
      ny[i] = sw ? ny[i] / sw : Y[i];
    }
    X = nx;
    Y = ny;
  }
  const cx = X.reduce((s, v) => s + v, 0) / n;
  const cy = Y.reduce((s, v) => s + v, 0) / n;
  X = X.map((v) => v - cx);
  Y = Y.map((v) => v - cy);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += X[i] * X[i];
    syy += Y[i] * Y[i];
    sxy += X[i] * Y[i];
  }
  const th = -0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(th);
  const s = Math.sin(th);
  const RX = X.map((x, i) => x * c - Y[i] * s);
  const RY = X.map((x, i) => x * s + Y[i] * c);
  // Fixed orientation so the picture does not flip between renders: hub left, first site up.
  const fx = RX[hub] > 0 ? -1 : 1;
  const fy = RY[0] > 0 ? -1 : 1;
  const PX = RX.map((v) => v * fx);
  const PY = RY.map((v) => v * fy);
  const minX = Math.min(...PX);
  const maxX = Math.max(...PX);
  const minY = Math.min(...PY);
  const maxY = Math.max(...PY);
  let kx = (GRAPH_W - 2 * PAD_X) / (maxX - minX || 1);
  let ky = (GRAPH_H - 2 * PAD_Y) / (maxY - minY || 1);
  // Fill the wide frame, but never stretch one axis more than 1.6x the other.
  if (kx > ky * 1.6) kx = ky * 1.6;
  if (ky > kx * 1.6) ky = kx * 1.6;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const out: Record<string, SitePoint> = {};
  ids.forEach((id, i) => {
    const y = Math.round(GRAPH_H / 2 + (PY[i] - midY) * ky);
    out[id] = { x: Math.round(GRAPH_W / 2 + (PX[i] - midX) * kx), y, dir: y < GRAPH_H / 2 ? -1 : 1 };
  });
  layoutCache.set(key, out);
  return out;
}

/**
 * Where each resident's label sits: stacked away from the centre beyond the site's name, with
 * room for the hero's 20-unit site names and 15-unit resident lines.
 * Self-contained, because the Home script reuses it to move a resident who changes site.
 */
export function residentLabelPoints(
  geom: Record<string, [number, number, number]>,
  residents: Array<{ name: string; site: string }>,
): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const stack: Record<string, number> = {};
  for (const r of residents) {
    const g = geom[r.site];
    if (!g) continue;
    const k = stack[r.site] || 0;
    stack[r.site] = k + 1;
    out[r.name] = g[2] < 0 ? [g[0], g[1] - 42 - k * 19] : [g[0], g[1] + 48 + k * 19];
  }
  return out;
}

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function siteGeom(p: Portrait): Record<string, [number, number, number]> {
  const pts = layoutSites(
    p.sites.map((s) => s.slug),
    p.routes,
  );
  const geom: Record<string, [number, number, number]> = {};
  for (const [slug, pt] of Object.entries(pts)) geom[slug] = [pt.x, pt.y, pt.dir];
  return geom;
}

function anchor(x: number): string {
  return x < PAD_X + 30 ? "start" : x > GRAPH_W - PAD_X - 30 ? "end" : "middle";
}

/**
 * The route graph as inline SVG: Home's first screen (owner decision after S8 round 2). Sites
 * link to WATCH and carry their names, so a phone that hides the drawn names still reads them.
 */
export function routeGraphSvg(p: Portrait): string {
  const geom = siteGeom(p);
  const lines = p.routes
    .map(([a, b]) => `<line x1="${geom[a][0]}" y1="${geom[a][1]}" x2="${geom[b][0]}" y2="${geom[b][1]}"/>`)
    .join("");
  const here = new Set(p.residents.map((r) => r.site));
  const nodes = p.sites
    .map((s) => {
      const [x, y, dir] = geom[s.slug];
      const cls = `rg-site${s.active ? " is-active" : ""}${here.has(s.slug) ? " is-held" : ""}`;
      const dot = `<circle cx="${x}" cy="${y}" r="${s.active ? 7 : 5}"/>`;
      const label = `<text x="${x}" y="${dir < 0 ? y - 16 : y + 26}" text-anchor="${anchor(x)}">${esc(s.name)}</text>`;
      return `<a class="${cls}" href="/watch?place=${s.slug}" data-site="${s.slug}" aria-label="${esc(s.name)}">${dot}${label}</a>`;
    })
    .join("");
  const labels = residentLabelPoints(geom, p.residents);
  const residents = p.residents
    .map((r) => {
      const [x, y] = labels[r.name];
      return `<text class="rg-res" data-res="${esc(r.name)}" x="${x}" y="${y}" text-anchor="${anchor(x)}">${esc(r.name)}</text>`;
    })
    .join("");
  return `<svg class="route-graph" id="reach-graph" role="group" aria-labelledby="reach-graph-cap" data-geom='${JSON.stringify(geom)}' viewBox="0 0 ${GRAPH_W} ${GRAPH_H}" preserveAspectRatio="xMidYMid meet"><g class="rg-routes">${lines}</g><g class="rg-sites">${nodes}</g>${residents ? `<g class="rg-residents" aria-hidden="true">${residents}</g>` : ""}</svg>`;
}

function fmt(n: number | null): string {
  return n === null ? "" : n.toLocaleString("en-US");
}

function clock(ms: number | null): string {
  if (ms === null) return "";
  const iso = new Date(ms).toISOString();
  return `<time datetime="${iso}">${iso.slice(11, 16)} UTC</time>`;
}

/**
 * The freshness tag and warning band for a world status. Self-contained: the Home script
 * embeds its source, so a refresh shows exactly what the server render would.
 */
export function portraitStatusView(status: string, live: boolean): { tag: string; tone: string; band: string } {
  if (status === "paused") return { tag: "paused", tone: "warning", band: "The Reach is paused. This is the last public record." };
  if (status === "incident") return { tag: "incident", tone: "critical", band: "The Reach is in an incident. This is the last public record." };
  return { tag: live ? "live" : "stale", tone: "", band: "" };
}

/** The map in Home's first screen: its time, a pause or incident band, and the route graph. */
export function portraitMapHtml(p: Portrait): string {
  const view = portraitStatusView(p.status, p.live);
  const time =
    p.cycle === null
      ? ""
      : `<p class="portrait-time" id="portrait-time"><span>Cycle <b id="pt-cycle">${fmt(p.cycle)}</b></span>${
          p.sequence === null ? "" : `<span>Sequence <b id="pt-seq">${fmt(p.sequence)}</b></span>`
        }<span class="tag${p.live ? " ok" : ""}" id="pt-fresh">${view.tag}</span></p>`;
  const band = view.band ? `<p class="portrait-band" data-tone="${view.tone}" role="status">${view.band}</p>` : "";
  const where = p.residents.length
    ? ` Residents are at ${[...new Set(p.residents.map((r) => r.siteName))].join(", ")}.`
    : "";
  return `
      <div class="hero-map" data-seq="${p.sequence ?? 0}">
        <div class="portrait-head">
          <h2 id="portrait-title">The Reach now</h2>
          ${time}
        </div>
        ${band}
        <figure class="portrait-graph">
          <div class="rg-frame">${routeGraphSvg(p)}</div>
          <figcaption id="reach-graph-cap">${p.sites.length} sites joined by ${p.routes.length} routes.${esc(where)} Open a site to watch it.</figcaption>
        </figure>
      </div>`;
}

/** Below the first screen: who and what the record names. Lists with nothing to show are left out. */
export function portraitListsHtml(p: Portrait): string {
  const residents = p.residents.length
    ? `<section class="portrait-part" aria-labelledby="res-title"><h3 id="res-title">Residents operated by Zero State</h3><ul class="portrait-list residents">${p.residents
        .map(
          (r) =>
            `<li data-res="${esc(r.name)}"><span class="res-name">${esc(r.name)}</span>${r.office ? ` <span class="res-office">${esc(r.office)}</span>` : ""}<span class="res-deed">${esc(r.deed || `at ${r.siteName}`)}</span><span class="res-where"><a href="/watch?place=${r.site}">${esc(r.siteName)}</a>${r.at ? ` · ${clock(r.at)}` : ""}</span></li>`,
        )
        .join("")}</ul></section>`
    : "";
  const sites = `<section class="portrait-part" aria-labelledby="sites-title"><h3 id="sites-title">Sites</h3><ul class="portrait-list sites">${p.sites
    .map(
      (s) =>
        `<li><a href="/watch?place=${s.slug}">${esc(s.name)}</a><span class="site-state">${esc([s.active ? "active" : "quiet", ...s.states].join(" · "))}</span></li>`,
    )
    .join("")}</ul></section>`;
  const orgs = p.orgs.length
    ? `<section class="portrait-part" aria-labelledby="orgs-title"><h3 id="orgs-title">Organisations</h3><ul class="portrait-list orgs">${p.orgs
        .map(
          (o) =>
            `<li><span class="org-name">${esc(o.name)}</span>${o.charter ? `<span class="org-charter">${esc(o.charter)}</span>` : ""}<span class="org-offices">Offices held: ${esc(o.offices.join(", "))}</span></li>`,
        )
        .join("")}</ul></section>`
    : "";
  return `
  <section class="portrait" aria-labelledby="portrait-lists-title">
    <div class="portrait-head"><h2 id="portrait-lists-title">Residents, sites and organisations</h2></div>
    <div class="portrait-cols">${residents}${sites}${orgs}</div>
  </section>`;
}

export const PORTRAIT_CSS = `
/* Home portrait · Noema-Specs VISUAL-DESIGN.md §10.1.1. Motion only on world events (§6). */
.route-graph{display:block;width:100%;height:auto;overflow:visible}
.route-graph .rg-routes line{stroke:var(--line-hot);stroke-width:1.5;vector-effect:non-scaling-stroke}
.route-graph .rg-site circle{fill:var(--void);stroke:color-mix(in srgb,var(--ink) 70%,transparent);stroke-width:1.5}
.route-graph .rg-site.is-active circle{fill:var(--color-state-active);stroke:var(--color-state-active)}
.route-graph text{fill:var(--ink);font:500 15px/1 var(--font-interface);paint-order:stroke;stroke:var(--void);stroke-width:6px;stroke-linejoin:round}
.route-graph .rg-res{fill:var(--muted);font:400 12.5px/1 var(--font-interface);transition:transform .6s var(--ease)}
.route-graph a.rg-site{cursor:pointer}
.route-graph a.rg-site:hover text,.route-graph a.rg-site:focus-visible text{fill:var(--color-state-active);text-decoration:underline}
.route-graph a.rg-site:focus-visible{outline:none}
.route-graph a.rg-site:focus-visible circle{stroke:var(--color-state-active);stroke-width:4}
.route-graph .rg-site.is-signal circle{animation:rg-signal 1.6s var(--ease) 1 both}
@keyframes rg-signal{0%{r:7}18%{r:13;stroke:var(--color-state-active);stroke-width:3}100%{r:7}}
/* The map is Home's first screen (owner decision after S8 round 2): words left, map right, the
 * Now card under the words. Stacked where the map would be too narrow for its names. */
.hero-graph{min-height:0;justify-content:flex-start}
.hero-graph::after{display:none}
.hero-graph .hero-copy::before{display:none}
.hero-graph .hero-copy{grid-template-columns:minmax(0,28rem) minmax(0,1fr);grid-template-areas:"main map" "now map";gap:2.5rem 3.5rem;align-items:start;padding:7.5rem 0 4.5rem}
.hero-graph .hero-lines{font-size:clamp(2.5rem,1.2rem + 2.6vw,3.25rem)}
.hero-graph .hero-cta{margin:0 0 1.25rem}
.hero-graph .hero-quiet{margin:0}
.hero-graph .home-now-card{align-self:start}
.hero-map{grid-area:map;min-width:0;align-self:center}
.hero-map .portrait-head{margin:0 0 .75rem}
.hero-map .portrait-head h2{color:var(--ink);font:600 .75rem/1rem var(--font-display);letter-spacing:.24em;text-transform:uppercase}
.hero-map .portrait-graph{margin:0}
.hero-map .route-graph text{font-size:20px}
.hero-map .route-graph .rg-res{font-size:15.5px}
.home-entry{width:min(80rem,calc(100% - 2*var(--pad)));margin:0 auto;padding:3.5rem 0 7rem;border-top:1px solid var(--line)}
.home-entry h2{margin:0 0 1.25rem;font:600 clamp(1.25rem,1rem + .8vw,1.5rem)/1.2 var(--font-display);letter-spacing:-.01em}
@media(max-width:1279px){.hero-graph .hero-copy{grid-template-columns:minmax(0,1fr) minmax(18rem,23rem);grid-template-areas:"main now" "map map";gap:2.5rem 4rem;align-items:end}
  .hero-map{margin-top:1rem}
  .hero-map .route-graph text{font-size:16px}
  .hero-map .route-graph .rg-res{font-size:13px}
}
@media(max-width:960px){.hero-graph .hero-copy{grid-template-columns:minmax(0,1fr);grid-template-areas:"main" "map" "now";gap:2rem;padding:6.25rem 0 3rem}
  .hero-graph .home-now-card{margin:0}
  .hero-map .route-graph text{font-size:19px}
  .hero-map .route-graph .rg-res{font-size:14px}
}
@media(max-width:760px){
  .hero-graph .hero-copy{padding:2rem 0 2.5rem}
  .hero-map .route-graph text{font-size:22px}
  .hero-map .rg-residents{display:none}
}
.portrait{width:min(80rem,calc(100% - 2*var(--pad)));margin:0 auto;padding:4.5rem 0 5rem;border-top:1px solid var(--line)}
.portrait-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:.75rem 2rem;margin:0 0 1.5rem}
.portrait-head h2{margin:0;font:600 clamp(1.75rem,1.2rem + 1.6vw,2.5rem)/1.1 var(--font-display);letter-spacing:-.02em}
.portrait-time{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1.25rem;margin:0;color:var(--muted);font:400 .875rem/1.25rem var(--font-machine)}
.portrait-time b{color:var(--ink);font-weight:500;font-variant-numeric:tabular-nums}
.portrait-band{margin:0 0 1.5rem;padding:.75rem 1rem;border:1px solid var(--color-state-warning);border-radius:var(--r-md);color:var(--ink)}
.portrait-band[data-tone=critical]{border-color:var(--color-state-critical)}
.portrait-graph{margin:0 0 3rem}
.portrait-graph figcaption{margin:.75rem 0 0;color:var(--faint);font-size:.875rem;line-height:1.25rem}
.portrait-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(16rem,1fr));gap:2.5rem 3rem}
.portrait-part h3{margin:0 0 1rem;color:var(--ink);font:600 .75rem/1rem var(--font-display);letter-spacing:.2em;text-transform:uppercase}
.portrait-list{margin:0;padding:0;list-style:none}
.portrait-list li{display:flex;flex-direction:column;gap:.125rem;padding:.75rem 0;border-top:1px solid var(--line)}
.portrait-list li:first-child{border-top:0;padding-top:0}
.res-name,.org-name{color:var(--ink);font-weight:500}
.res-office{color:var(--faint);font-size:.8125rem}
.res-deed,.org-charter{color:var(--muted)}
.res-where,.site-state,.org-offices{color:var(--faint);font-size:.8125rem;line-height:1.25rem}
.res-where time{font-family:var(--font-machine)}
.portrait-list li.is-signal{animation:now-signal 1.6s var(--ease) 1 both;border-top-color:var(--color-state-active)}
body.is-low-noise .route-graph .rg-site.is-signal circle,body.is-low-noise .portrait-list li.is-signal{animation:none}
@media(max-width:760px){
  .portrait{padding:3rem 0 3.5rem}
  .home-entry{padding:2.5rem 0 3rem}
}
/* Too narrow for readable names: the whole Reach fits the width, and the names are in the
 * Sites list below, as on Study. Each site link keeps its name for assistive technology. */
@media(max-width:600px){.route-graph text{display:none}
  .route-graph .rg-site circle{r:12}
  .route-graph .rg-site.is-active circle{r:15}
}
@media(prefers-reduced-motion:reduce){
  .route-graph .rg-res{transition:none}
  .route-graph .rg-site.is-signal circle,.portrait-list li.is-signal{animation:none}
}
`;
