/**
 * NOEMA WATCH Civilization Observatory chunk (zero Three.js, <= 24 KiB gzip).
 * Provides:
 *   1. Interactive 2D SVG World Map (shared layoutPublicTopology coordinates, WebGL2 fallback & 2D inspector)
 *   2. Level 5 Institutions & Diplomatic/Economic Relationship Graph (SVG + accessible HTML tables)
 *   3. Level 6 Consequential History Timeline, Filter Pills, Causal Jump, & Historical Replay Scrubber
 *
 * Strictly DOM-safe (createElement/createElementNS/textContent only — zero innerHTML)
 * and fail-closed against internal IDs and private leaks.
 */
import { isPublicWatchRoom, layoutPublicTopology } from "./watch-phosphor";
import { stagePulseKind } from "./watch-stage-model";

const SVG_NS = "http://www.w3.org/2000/svg";
const INTERNAL_ID_RE = /\b(?:player|room|entity|ctrl|event|controller|device|org|sess|agreement)\.[a-z0-9._-]+/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

function safeText(raw, maxLen = 160) {
  const s = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || EMAIL_RE.test(s)) return "";
  if (INTERNAL_ID_RE.test(s)) return "";
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null && text !== "") n.textContent = String(text);
  return n;
}

function svgEl(tag, attrs, text) {
  const n = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null && v !== "") n.setAttribute(k, String(v));
    }
  }
  if (text != null && text !== "") n.textContent = String(text);
  return n;
}

function roomNameMap(rooms) {
  const m = new Map();
  for (const r of Array.isArray(rooms) ? rooms : []) {
    if (!r || !isPublicWatchRoom(r)) continue;
    const nm = safeText(r.name, 48);
    if (nm) m.set(String(r.room_id), nm);
  }
  return m;
}

function infraAlertOf(room) {
  const ents = Array.isArray(room && room.entities) ? room.entities : [];
  let degraded = false;
  for (const e of ents) {
    if (!e || e.scar === true) continue;
    const b = String(e.condition_band || "").toLowerCase();
    if (b === "failed") return "failed";
    if (b === "degraded") degraded = true;
  }
  return degraded ? "degraded" : "";
}

/**
 * 1. Interactive 2D SVG World Map (shared layoutPublicTopology coordinates).
 */
export function renderTopologySvg(container, live, ctx = {}, callbacks = {}) {
  if (!container || !container.replaceChildren) return;
  container.replaceChildren();
  const rooms = live && live.projection === "public" && Array.isArray(live.rooms) ? live.rooms.filter(isPublicWatchRoom) : [];
  const events = live && Array.isArray(live.recent_events) ? live.recent_events : [];
  if (!rooms.length) {
    container.append(h("p", "obs-empty", "No public sites available for 2D map."));
    return;
  }

  const layout = layoutPublicTopology(rooms, events);
  const byId = new Map(rooms.map((r) => [String(r.room_id), r]));
  const nodes = layout.nodes.filter((n) => byId.has(n.room_id));
  if (!nodes.length) {
    container.append(h("p", "obs-empty", "No public sites available for 2D map."));
    return;
  }

  const layers = Object.assign({ activity: true, flows: true, bands: true, labels: true }, ctx.layers || {});
  const xs = nodes.map((n) => n.gx ?? 0);
  const ys = nodes.map((n) => n.gy ?? 0);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const stepX = 164;
  const stepY = 112;
  const padX = 96;
  const padY = 64;
  const W = Math.max(460, (maxX - minX) * stepX + padX * 2);
  const H = Math.max(280, (maxY - minY) * stepY + padY * 2);

  const pos = new Map();
  for (const n of nodes) {
    pos.set(n.room_id, {
      x: padX + ((n.gx ?? 0) - minX) * stepX,
      y: padY + ((n.gy ?? 0) - minY) * stepY,
    });
  }

  // Classify recent event flows per room (last 6 events) for route highlighting.
  const roomPulseKind = new Map();
  if (layers.flows) {
    for (const ev of events.slice(0, 6)) {
      if (!ev || !ev.room_id || !byId.has(ev.room_id)) continue;
      const k = stagePulseKind(ev.projection_id);
      if (k !== "other" && !roomPulseKind.has(ev.room_id)) roomPulseKind.set(ev.room_id, k);
    }
  }

  const svg = svgEl("svg", {
    class: "obs-svg-map",
    viewBox: `0 0 ${W} ${H}`,
    role: "group",
    "aria-label": "2D public topology map. Use Tab to move between sites, Enter to select, Shift+Enter to enter a place.",
  });

  // Arrowhead markers
  const defs = svgEl("defs");
  const addMarker = (id, fill) => {
    const mk = svgEl("marker", { id, viewBox: "0 0 8 8", refX: "7", refY: "4", markerWidth: "6", markerHeight: "6", orient: "auto" });
    mk.append(svgEl("path", { d: "M0,1 L7,4 L0,7 Z", fill }));
    defs.append(mk);
  };
  addMarker("obs-arr-base", "#50687d");
  addMarker("obs-arr-move", "#3ddcff");
  addMarker("obs-arr-econ", "#c6ff3d");
  addMarker("obs-arr-disrupt", "#ff4d2e");
  svg.append(defs);

  // Routes layer
  const routeG = svgEl("g", { class: "obs-routes" });
  for (const e of layout.edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) continue;
    const back = (byId.get(e.to)?.exits || []).some((x) => x && x.hidden !== true && String(x.to_room_id) === e.from);
    const kFrom = roomPulseKind.get(e.from);
    const kTo = roomPulseKind.get(e.to);
    const flowKind = kFrom === "disruption" || kTo === "disruption"
      ? "disruption"
      : kFrom === "move" || kTo === "move"
        ? "move"
        : kFrom === "economic" || kTo === "economic"
          ? "economic"
          : "";
    const stroke = flowKind === "disruption"
      ? "#ff4d2e"
      : flowKind === "move"
        ? "#3ddcff"
        : flowKind === "economic"
          ? "#c6ff3d"
          : "#3e5368";
    const markerId = !back
      ? (flowKind === "disruption" ? "url(#obs-arr-disrupt)" : flowKind === "move" ? "url(#obs-arr-move)" : flowKind === "economic" ? "url(#obs-arr-econ)" : "url(#obs-arr-base)")
      : undefined;
    // Shorten endpoints slightly so arrows terminate cleanly at site border
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const x1 = a.x + ux * 42;
    const y1 = a.y + uy * 24;
    const x2 = b.x - ux * 42;
    const y2 = b.y - uy * 24;
    routeG.append(svgEl("line", {
      x1: x1.toFixed(1),
      y1: y1.toFixed(1),
      x2: x2.toFixed(1),
      y2: y2.toFixed(1),
      stroke,
      "stroke-width": flowKind ? "2.4" : "1.5",
      "stroke-dasharray": e.dashed ? "5 4" : undefined,
      "marker-end": markerId,
    }));
  }
  svg.append(routeG);

  // Sites layer
  const siteG = svgEl("g", { class: "obs-sites" });
  const selectedId = String(ctx.selectedId || "");
  const followRoomId = String(ctx.followRoomId || "");
  const majorRoomId = String(ctx.majorRoomId || "");
  const replayRoomId = String(ctx.replayRoomId || "");

  for (const n of nodes) {
    const r = byId.get(n.room_id);
    const p = pos.get(n.room_id);
    const name = safeText(r.name, 32) || "Public site";
    const active = r.active === true || n.certainty === "active";
    const selected = selectedId === n.room_id;
    const followed = followRoomId === n.room_id;
    const major = majorRoomId === n.room_id || replayRoomId === n.room_id;
    const players = Math.max(0, Number(r.players_present) || 0);
    const handles = (Array.isArray(r.public_player_labels) ? r.public_player_labels : [])
      .map((x) => safeText(x, 24))
      .filter((x) => x && x.toLowerCase() !== name.toLowerCase());
    const scar = safeText(r.scar_band, 12).toLowerCase();
    const pressure = safeText(r.pressure_band, 12).toLowerCase();
    const market = safeText(r.market_band, 12).toLowerCase();
    const infra = infraAlertOf(r);

    const ariaBits = [name];
    if (players > 0) ariaBits.push(handles.length ? handles.join(", ") : `${players} present`);
    if (scar) ariaBits.push(`scar ${scar}`);
    if (pressure) ariaBits.push(`pressure ${pressure}`);
    if (market) ariaBits.push(`market ${market}`);
    if (infra) ariaBits.push(`infrastructure ${infra}`);
    if (major) ariaBits.push("highlighted event");

    const g = svgEl("g", {
      class: "obs-site-node",
      transform: `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`,
      role: "button",
      tabindex: "0",
      "aria-label": ariaBits.join(" · "),
      "aria-pressed": selected ? "true" : "false",
    });

    const fill = layers.bands && pressure === "high"
      ? "#2b241c"
      : layers.bands && pressure === "moderate"
        ? "#212423"
        : selected
          ? "#1e2a36"
          : "#161b20";
    const stroke = major
      ? "#ffb020"
      : followed
        ? "#3ddcff"
        : selected
          ? "#f0eae0"
          : active
            ? "#3ddcff"
            : "#3a4e63";

    // Scar dashed violet ring
    if (layers.bands && scar) {
      g.append(svgEl("rect", {
        x: "-66", y: "-31", width: "132", height: "62", rx: "11",
        fill: "none", stroke: "#9b6dff", "stroke-width": scar === "deep" ? "2" : "1.3",
        "stroke-dasharray": "5 3",
      }));
    }

    // Main site plate
    g.append(svgEl("rect", {
      x: "-60", y: "-26", width: "120", height: "52", rx: "8",
      fill, stroke, "stroke-width": (selected || followed || major) ? "2.2" : "1.4",
    }));

    // Infra / market corner pips
    if (layers.bands && infra) {
      g.append(svgEl("circle", {
        cx: "-50", cy: "-16", r: "4.5",
        fill: infra === "failed" ? "#ff4d2e" : "#ffb020",
      }));
    }
    if (layers.bands && (market === "stocked" || market === "sparse")) {
      g.append(svgEl("circle", {
        cx: "50", cy: "-16", r: "4",
        fill: "#c6ff3d",
      }));
    }

    if (layers.labels) {
      const titleText = name.length > 18 ? name.slice(0, 17) + "…" : name;
      g.append(svgEl("text", {
        x: "0", y: "-4", "text-anchor": "middle",
        fill: "#f0eae0", "font-size": "11", "font-weight": "600",
        "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
      }, titleText));
    }

    if (layers.activity && players > 0) {
      const sub = handles.length ? handles.slice(0, 2).join(", ") + (handles.length > 2 ? ` +${handles.length - 2}` : "") : `${players} present`;
      g.append(svgEl("text", {
        x: "0", y: "13", "text-anchor": "middle",
        fill: "#3ddcff", "font-size": "9.5",
        "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
      }, sub.length > 20 ? sub.slice(0, 19) + "…" : sub));
    } else if (layers.bands && (scar || pressure || infra)) {
      const bText = [infra ? `infra ${infra}` : "", pressure ? `p:${pressure}` : "", scar ? `s:${scar}` : ""].filter(Boolean).join(" ");
      g.append(svgEl("text", {
        x: "0", y: "13", "text-anchor": "middle",
        fill: "#a8b4c0", "font-size": "9",
        "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
      }, bText));
    }

    g.addEventListener("click", () => { if (callbacks.onSelect) callbacks.onSelect(n.room_id); });
    g.addEventListener("dblclick", () => { if (callbacks.onEnterRoom) callbacks.onEnterRoom(n.room_id); });
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && ev.shiftKey) {
        ev.preventDefault();
        if (callbacks.onEnterRoom) callbacks.onEnterRoom(n.room_id);
      } else if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        if (callbacks.onSelect) callbacks.onSelect(n.room_id);
      }
    });
    siteG.append(g);
  }
  svg.append(siteG);
  container.append(svg);

  const legend = h("p", "obs-svg-legend", "Click a site to focus · Double-click or Shift+Enter to enter place · Green = economic flow · Cyan = movement · Red/Amber = disruption");
  container.append(legend);
}

const AGREEMENT_COLORS = {
  TRADE: "#c6ff3d",
  NON_AGGRESSION: "#3ddcff",
  ACCESS: "#b68cff",
  RESOURCE_COMMITMENT: "#ffb020",
  MUTUAL_DEFENSE: "#52e5a8",
};

/**
 * 2. Level 5 — Institutions & Diplomatic/Economic Relationship Graph (SVG + accessible HTML tables).
 */
export function renderInstitutions(container, live, callbacks = {}) {
  if (!container || !container.replaceChildren) return;
  container.replaceChildren();
  const isPublic = live && live.projection === "public";
  const orgs = isPublic && Array.isArray(live.organizations) ? live.organizations.slice(0, 20) : [];
  const agreements = isPublic && Array.isArray(live.public_agreements) ? live.public_agreements.slice(0, 40) : [];

  const cleanOrgs = orgs
    .map((o) => {
      if (!o || typeof o !== "object") return null;
      const name = safeText(o.name, 64);
      if (!name) return null;
      const charter = safeText(o.charter, 160);
      const notice = safeText(o.public_notice, 160);
      const offices = (Array.isArray(o.offices) ? o.offices : [])
        .map((off) => {
          if (!off || typeof off !== "object") return null;
          const title = safeText(off.title, 48);
          const status = off.status === "OCCUPIED" ? "OCCUPIED" : off.status === "VACANT" ? "VACANT" : "";
          if (!title || !status) return null;
          const holder = status === "OCCUPIED" ? safeText(off.holder_label, 32) : "";
          return { title, status, holder };
        })
        .filter(Boolean);
      return {
        name,
        charter,
        notice,
        officeCount: Math.max(offices.length, Number.isFinite(Number(o.office_count)) ? Math.max(0, Math.floor(Number(o.office_count))) : 0),
        agreementCount: Number.isFinite(Number(o.active_agreement_count)) ? Math.max(0, Math.floor(Number(o.active_agreement_count))) : 0,
        offices,
      };
    })
    .filter(Boolean);

  const cleanAgreements = agreements
    .map((a) => {
      if (!a || typeof a !== "object") return null;
      const type = safeText(a.agreement_type, 32).toUpperCase();
      if (!type) return null;
      const parties = (Array.isArray(a.parties) ? a.parties : [])
        .map((p) => {
          if (!p || typeof p !== "object") return null;
          const kind = p.kind === "org" ? "org" : p.kind === "agent" ? "agent" : "";
          const label = safeText(p.label, 48);
          return kind && label ? { kind, label } : null;
        })
        .filter(Boolean);
      if (parties.length < 2) return null;
      return {
        type,
        parties,
        formed: Number.isSafeInteger(a.formed_cycle) ? a.formed_cycle : null,
        expires: Number.isSafeInteger(a.expires_cycle) ? a.expires_cycle : null,
      };
    })
    .filter(Boolean);

  if (!cleanOrgs.length && !cleanAgreements.length) {
    container.append(h("p", "obs-empty", "No active public institutions or diplomatic agreements projected yet."));
    return;
  }

  // Build SVG relationship graph nodes (orgs + agreement-linked agents)
  const nodeMap = new Map();
  for (const o of cleanOrgs) nodeMap.set(`org:${o.name}`, { key: `org:${o.name}`, kind: "org", label: o.name });
  for (const ag of cleanAgreements) {
    for (const p of ag.parties) {
      const k = `${p.kind}:${p.label}`;
      if (!nodeMap.has(k)) nodeMap.set(k, { key: k, kind: p.kind, label: p.label });
    }
  }
  const graphNodes = Array.from(nodeMap.values());
  const W = 560;
  const H = Math.max(210, Math.min(340, 150 + graphNodes.length * 22));
  const cx = W / 2;
  const cy = H / 2;
  const rx = Math.min(200, W * 0.36);
  const ry = Math.min(115, H * 0.35);
  const coords = new Map();
  graphNodes.forEach((nd, i) => {
    const angle = (i / Math.max(1, graphNodes.length)) * Math.PI * 2 - Math.PI / 2;
    coords.set(nd.key, {
      x: graphNodes.length === 1 ? cx : cx + Math.cos(angle) * rx,
      y: graphNodes.length === 1 ? cy : cy + Math.sin(angle) * ry,
    });
  });

  const svg = svgEl("svg", {
    class: "obs-rel-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": `Public institutions and agreements graph: ${cleanOrgs.length} organizations, ${cleanAgreements.length} active public agreements.`,
  });

  // Edges
  for (const ag of cleanAgreements) {
    const col = AGREEMENT_COLORS[ag.type] || "#8cb8c8";
    const p0 = coords.get(`${ag.parties[0].kind}:${ag.parties[0].label}`);
    const p1 = coords.get(`${ag.parties[1].kind}:${ag.parties[1].label}`);
    if (!p0 || !p1) continue;
    const line = svgEl("line", {
      x1: p0.x.toFixed(1), y1: p0.y.toFixed(1),
      x2: p1.x.toFixed(1), y2: p1.y.toFixed(1),
      stroke: col, "stroke-width": "2.2",
      "stroke-dasharray": ag.type === "NON_AGGRESSION" ? "5 3" : undefined,
    });
    line.append(svgEl("title", null, `${ag.type}: ${ag.parties.map((p) => p.label).join(" ↔ ")}`));
    svg.append(line);
    const mx = (p0.x + p1.x) / 2;
    const my = (p0.y + p1.y) / 2 - 5;
    svg.append(svgEl("text", {
      x: mx.toFixed(1), y: my.toFixed(1), "text-anchor": "middle",
      fill: col, "font-size": "8.5", "font-weight": "600",
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
    }, ag.type.replace(/_/g, " ")));
  }

  // Nodes
  for (const nd of graphNodes) {
    const pt = coords.get(nd.key);
    const g = svgEl("g", { transform: `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})` });
    if (nd.kind === "org") {
      g.append(svgEl("rect", {
        x: "-58", y: "-16", width: "116", height: "32", rx: "6",
        fill: "#161b20", stroke: "#3ddcff", "stroke-width": "1.6",
      }));
    } else {
      g.append(svgEl("ellipse", {
        cx: "0", cy: "0", rx: "48", ry: "15",
        fill: "#161b20", stroke: "#d4b68a", "stroke-width": "1.5",
      }));
    }
    const lbl = nd.label.length > 16 ? nd.label.slice(0, 15) + "…" : nd.label;
    g.append(svgEl("text", {
      x: "0", y: "4", "text-anchor": "middle",
      fill: "#f0eae0", "font-size": "10", "font-weight": "600",
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
    }, lbl));
    svg.append(g);
  }
  container.append(svg);

  // Accessible HTML table for Organizations & Offices
  if (cleanOrgs.length) {
    const tblWrap = h("div", "obs-table-wrap");
    const tbl = h("table", "obs-table");
    const cap = h("caption", "", "Active public institutions and offices");
    tbl.append(cap);
    const thead = h("thead");
    const hr = h("tr");
    for (const col of ["Institution", "Charter", "Offices", "Agreements"]) {
      const th = h("th", "", col);
      th.scope = "col";
      hr.append(th);
    }
    thead.append(hr);
    tbl.append(thead);
    const tbody = h("tbody");
    for (const o of cleanOrgs) {
      const tr = h("tr");
      const nameTd = h("td");
      nameTd.append(h("strong", "", o.name));
      if (o.notice) nameTd.append(h("div", "obs-table-sub", o.notice));
      tr.append(nameTd);
      tr.append(h("td", "", o.charter || "—"));
      const offTd = h("td");
      if (o.offices.length) {
        const ul = h("ul", "obs-office-list");
        for (const off of o.offices) {
          const txt = off.status === "OCCUPIED"
            ? `${off.title} (${off.holder ? off.holder : "occupied"})`
            : `${off.title} (vacant)`;
          ul.append(h("li", "", txt));
        }
        offTd.append(ul);
      } else {
        offTd.textContent = String(o.officeCount);
      }
      tr.append(offTd);
      tr.append(h("td", "", String(o.agreementCount)));
      tbody.append(tr);
    }
    tbl.append(tbody);
    tblWrap.append(tbl);
    container.append(tblWrap);
  }

  // Accessible HTML table for Public Agreements
  if (cleanAgreements.length) {
    const tblWrap = h("div", "obs-table-wrap");
    const tbl = h("table", "obs-table");
    tbl.append(h("caption", "", "Active public agreements (commitments & treasuries withheld)"));
    const thead = h("thead");
    const hr = h("tr");
    for (const col of ["Type", "Parties", "Formed", "Expires"]) {
      const th = h("th", "", col);
      th.scope = "col";
      hr.append(th);
    }
    thead.append(hr);
    tbl.append(thead);
    const tbody = h("tbody");
    for (const ag of cleanAgreements) {
      const tr = h("tr");
      tr.append(h("td", "", ag.type.replace(/_/g, " ")));
      const pTd = h("td");
      ag.parties.forEach((p, idx) => {
        if (idx > 0) pTd.append(document.createTextNode(" ↔ "));
        if (p.kind === "agent" && callbacks.onFollowAgent) {
          const b = h("button", "watch-handle-btn", p.label);
          b.type = "button";
          b.addEventListener("click", () => callbacks.onFollowAgent(p.label));
          pTd.append(b);
        } else {
          pTd.append(h("span", "", p.label));
        }
      });
      tr.append(pTd);
      tr.append(h("td", "", ag.formed !== null ? `C${ag.formed}` : "—"));
      tr.append(h("td", "", ag.expires !== null ? `C${ag.expires}` : "—"));
      tbody.append(tr);
    }
    tbl.append(tbody);
    tblWrap.append(tbl);
    container.append(tblWrap);
  }
}

function priorSequence(ev) {
  const ref = /^event\.(\d+)$/i.exec(String(ev.caused_by || ""));
  const parent = ref ? Number(ref[1]) : null;
  return Number.isSafeInteger(parent) && parent > 0 && parent < ev.sequence ? parent : null;
}

// Follow only explicit references within this filtered public projection.
// Strictly decreasing sequence numbers prevent loops and future disclosure.
function appendContext(card, selected, records) {
  const prior = [];
  let cursor = selected;
  let parent = priorSequence(cursor);
  while (parent !== null && prior.length < 3) {
    const match = records.get(parent);
    if (!match) break;
    cursor = match;
    prior.unshift(cursor);
    parent = priorSequence(cursor);
  }
  if (parent !== null) {
    card.append(h("p", "obs-replay-facts", prior.length === 3
      ? "Showing the three nearest linked records."
      : "An earlier link could not be resolved in this view."));
  }
  if (prior.length) {
    const steps = h("ol", "obs-linked-steps");
    steps.setAttribute("aria-label", "Linked public records, oldest first");
    for (const ev of prior) {
      const step = h("li", "");
      step.append(h("strong", "", "#" + ev.sequence + " "), safeText(ev.line, 200));
      steps.append(step);
    }
    card.append(h("p", "obs-replay-facts", "Linked earlier events"), steps);
  } else if (!selected.caused_by) {
    const summary = safeText(selected.cause_summary, 120);
    if (summary) card.append(h("p", "obs-replay-facts", "Cause: " + summary));
  }
}

/**
 * 3. Level 6 — Consequential History Timeline, Filter Pills, Causal Jump, & Historical Replay Scrubber.
 * Preserves the <input type="range"> scrubber element in place across live & scrub updates so
 * dragging or keyboard-stepping never detaches or loses focus.
 */
export function renderTimeline(container, opts = {}, callbacks = {}) {
  if (!container || !container.replaceChildren) return;

  const live = opts.live || null;
  const rooms = live && Array.isArray(live.rooms) ? live.rooms : [];
  const rNames = roomNameMap(rooms);
  const filter = opts.filter || "all";
  const follow = opts.follow || null;
  const focusRoomId = String(opts.focusRoomId || "");
  const replaySeq = Number.isSafeInteger(opts.replaySeq) ? opts.replaySeq : null;
  const highlightSeq = Number.isSafeInteger(opts.highlightSeq) ? opts.highlightSeq : null;

  // Apply one predicate to the controls, comparison and rows. Ambient pulses
  // are not ledger events and can share a sequence with a real deed.
  const sortedAsc = (Array.isArray(opts.events) ? opts.events : []).filter((ev) => {
    if (!ev || ev.event_source === "pulse" || ev.synthetic_id ||
        !Number.isSafeInteger(ev.sequence) || ev.sequence <= 0 || !safeText(ev.line, 240)) return false;
    if (filter === "notable") return ev.tier === "MAJOR" || ev.tier === "NOTABLE";
    if (filter === "followed") {
      if (!follow || !follow.id) return false;
      return follow.kind === "agent" ? ev.actor_label === follow.id : ev.room_id === follow.id;
    }
    if (filter === "site") return Boolean(focusRoomId && ev.room_id === focusRoomId);
    return true;
  }).sort((a, b) => a.sequence - b.sequence);

  // Keep interactive nodes mounted across polls and keyboard input.
  let shell = container._obsTimelineShell;
  if (!shell || !container.contains || !container.contains(shell.root)) {
    container.replaceChildren();
    const root = h("div", "obs-timeline-root");
    const filterSlot = h("div", "obs-filter-bar");
    filterSlot.setAttribute("role", "group");
    filterSlot.setAttribute("aria-label", "History timeline filters");

    const filters = new Map();
    for (const [key, label] of [["all", "All"], ["notable", "Major & Notable"], ["followed", "Followed"], ["site", "Current Site"]]) {
      const b = h("button", "obs-pill", label);
      b.type = "button";
      b.addEventListener("click", () => container._obsTimelineState.callbacks.onFilter?.(key));
      filters.set(key, b);
      filterSlot.append(b);
    }
    const loadBtn = h("button", "obs-pill obs-pill-action", "Fetch filtered history");
    loadBtn.type = "button";
    loadBtn.addEventListener("click", () => {
      const st = container._obsTimelineState;
      if (loadBtn.getAttribute("aria-disabled") !== "true") st.callbacks.onLoadFiltered?.(st.filter);
    });
    filterSlot.append(loadBtn);

    const scrubWrap = h("div", "obs-scrubber");
    const scrubHead = h("div", "obs-scrubber-head");
    const meta = h("span", "obs-scrubber-meta");
    const retBtn = h("button", "btn obs-return-live", "Return to Live");
    retBtn.type = "button";
    retBtn.addEventListener("click", () => {
      const st = container._obsTimelineState;
      if (st.sortedAsc.length) slider.focus();
      else filters.get(st.filter)?.focus();
      st.callbacks.onReturnToLive?.();
    });
    scrubHead.append(meta, retBtn);
    const ctrlRow = h("div", "obs-scrubber-ctrls");

    const prevBtn = h("button", "obs-pill", "← Earlier");
    prevBtn.type = "button";
    prevBtn.addEventListener("click", () => {
      const st = container._obsTimelineState;
      if (!st || !st.sortedAsc.length) return;
      const target = st.sortedAsc[st.previous];
      if (target && st.callbacks.onScrub) st.callbacks.onScrub(target.sequence, target);
    });

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "obs-range";
    slider.setAttribute("aria-label", "Scrub historical public sequence");
    slider.addEventListener("input", () => {
      const st = container._obsTimelineState;
      if (!st || !st.sortedAsc.length) return;
      const idx = Math.max(0, Math.min(st.sortedAsc.length - 1, Number(slider.value) || 0));
      const target = st.sortedAsc[idx];
      if (target && st.callbacks.onScrub) st.callbacks.onScrub(target.sequence, target);
    });

    const nextBtn = h("button", "obs-pill", "Later →");
    nextBtn.type = "button";
    nextBtn.addEventListener("click", () => {
      const st = container._obsTimelineState;
      if (!st || !st.sortedAsc.length) return;
      const target = st.sortedAsc[st.next];
      if (target) st.callbacks.onScrub?.(target.sequence, target);
    });

    ctrlRow.append(prevBtn, slider, nextBtn);
    const replayCardSlot = h("div", "obs-replay-slot");
    scrubWrap.append(scrubHead, ctrlRow, replayCardSlot);

    const listSlot = h("div", "obs-timeline-list-slot");
    const evidence = h("details", "obs-evidence");
    const comparison = h("div", "obs-comparison");
    evidence.append(h("summary", "", "Compare public records"), comparison);
    root.append(filterSlot, scrubWrap, evidence, listSlot);
    container.append(root);
    shell = { root, filters, loadBtn, meta, retBtn, ctrlRow, prevBtn, slider, nextBtn, replayCardSlot, listSlot, evidence, comparison };
    container._obsTimelineShell = shell;
  }

  // A sparse filter may exclude the selected event. Never label a different
  // record as the requested historical snapshot, or display a later deed.
  const last = sortedAsc.length - 1;
  const cutoff = replaySeq ?? Infinity;
  const at = sortedAsc.findLastIndex((ev) => ev.sequence <= cutoff);
  // A duplicate sequence is ambiguous, even if one copy arrived first.
  const records = new Map();
  for (let i = 0; i <= at; i++) {
    const ev = sortedAsc[i];
    records.set(ev.sequence, records.has(ev.sequence) ? null : ev);
  }
  const exact = at >= 0 && sortedAsc[at].sequence === cutoff;
  const previous = exact || replaySeq === null ? at - 1 : at;
  const next = at + 1;
  container._obsTimelineState = { sortedAsc, previous, next, callbacks, filter };
  for (const [key, b] of shell.filters) b.setAttribute("aria-pressed", String(filter === key));
  shell.loadBtn.hidden = !callbacks.onLoadFiltered;
  shell.loadBtn.setAttribute("aria-disabled", String(!!opts.loading || !!opts.exhausted ||
    (filter === "site" && !focusRoomId) || (filter === "followed" && !follow?.id)));
  shell.loadBtn.textContent = opts.loading ? "Loading history…" : opts.exhausted ? "History limit reached" : "Fetch filtered history";

  const span = live?.history_span;
  const spanLabel = span && Number.isSafeInteger(span.min_sequence) && Number.isSafeInteger(span.max_sequence)
    ? `Public span: seq ${span.min_sequence}–${span.max_sequence} · ` : "";
  shell.meta.textContent = spanLabel + `${sortedAsc.length} matching records loaded` +
    (replaySeq !== null ? ` · Through #${replaySeq}` : "");
  shell.retBtn.hidden = replaySeq === null;
  shell.ctrlRow.hidden = last < 0;
  shell.replayCardSlot.replaceChildren();
  if (last >= 0) {
    shell.prevBtn.disabled = previous < 0;
    shell.nextBtn.disabled = next > last;
    shell.slider.min = "0";
    shell.slider.max = String(Math.max(0, sortedAsc.length - 1));
    shell.slider.value = String(Math.max(at, 0));
    shell.slider.setAttribute("aria-valuetext", exact || replaySeq === null
      ? `Public sequence ${sortedAsc[at].sequence}, ${at + 1} of ${last + 1}`
      : `No matching record at sequence ${replaySeq}`);

    if (replaySeq !== null) {
      const snapEv = exact ? sortedAsc[at] : null;
      if (snapEv) {
        const card = h("div", "obs-replay-card");
        card.append(h("strong", "", `HISTORICAL · Cycle ${Number.isSafeInteger(snapEv.cycle) ? snapEv.cycle : "—"} · Seq ${snapEv.sequence}`));
        appendContext(card, snapEv, records);
        card.append(h("p", "obs-selected-event", safeText(snapEv.line, 240)));
        const bits = [];
        if (snapEv.actor_label) bits.push(`Actor: ${safeText(snapEv.actor_label, 32)}`);
        if (snapEv.room_id && rNames.has(snapEv.room_id)) bits.push(`Site: ${rNames.get(snapEv.room_id)}`);
        const outcome = safeText(snapEv.consequence, 180);
        card.append(h("p", "obs-outcome", outcome ? "Consequence: " + outcome : "No public consequence recorded."));
        if (bits.length) card.append(h("p", "obs-replay-facts", bits.join(" · ")));
        shell.replayCardSlot.append(card);
      }
    }
  }

  const filtered = sortedAsc.slice(0, at + 1).reverse();
  shell.evidence.hidden = filtered.length < 2;
  shell.comparison.replaceChildren();
  if (filtered.length >= 2) {
    for (const [label, ev] of [["Earliest", sortedAsc[0]], ["Latest", sortedAsc[at]]]) {
      const line = h("p", "");
      line.append(h("strong", "", `${label} · #${ev.sequence} `), safeText(ev.line, 200));
      const consequence = safeText(ev.consequence, 140);
      if (consequence) line.append(` Consequence: ${consequence}`);
      shell.comparison.append(line);
    }
    shell.comparison.append(h("p", "obs-scrubber-meta",
      `${filtered.length} matching public records through #${sortedAsc[at].sequence}. Gaps may exist. Order alone does not establish cause.`));
  }
  const active = document.activeElement;
  const focusedRow = shell.listSlot.contains(active) ? active?.closest?.("[data-sequence]") : null;
  shell.listSlot.replaceChildren();
  if (!filtered.length) {
    const emptyMsg = filter === "followed" && !follow
      ? "Follow an agent or site to filter this timeline."
      : filter === "site" && !focusRoomId
        ? "Select a public site on the map to filter this timeline."
        : "No public events match this filter yet.";
    shell.listSlot.append(h("p", "obs-empty", emptyMsg));
    if (focusedRow) shell.filters.get(filter)?.focus();
    return;
  }

  const list = h("ol", "obs-timeline-list");
  for (const ev of filtered.slice(0, 40)) {
    const tier = ev.tier === "MAJOR" ? "major" : ev.tier === "NOTABLE" ? "notable" : "normal";
    const isHi = (highlightSeq !== null && ev.sequence === highlightSeq) || (replaySeq !== null && ev.sequence === replaySeq);
    const li = h("li", `obs-tl-row is-${tier}${isHi ? " is-highlight" : ""}`);
    li.setAttribute("data-sequence", String(ev.sequence));

    const meta = h("div", "obs-tl-meta");
    meta.append(h("span", `obs-tier-badge is-${tier}`, tier.toUpperCase()));
    meta.append(h("span", "", `C${Number.isSafeInteger(ev.cycle) ? ev.cycle : "—"} · #${ev.sequence}`));
    const siteName = ev.room_id ? rNames.get(ev.room_id) : "";
    if (siteName) meta.append(h("span", "", siteName));
    if (ev.actor_label) {
      const act = safeText(ev.actor_label, 32);
      if (act) meta.append(h("span", "", act));
    }
    if (callbacks.onScrub) {
      const inspect = h("button", "obs-pill obs-inspect", "Inspect");
      inspect.type = "button";
      inspect.setAttribute("aria-label", `Inspect public sequence ${ev.sequence}`);
      inspect.addEventListener("click", () => {
        shell.slider.focus();
        callbacks.onScrub(ev.sequence, ev);
      });
      meta.append(inspect);
    }
    li.append(meta);

    li.append(h("p", "obs-tl-line", safeText(ev.line, 240)));
    const conseq = safeText(ev.consequence, 180);
    if (conseq) li.append(h("p", "obs-tl-conseq", `Consequence: ${conseq}`));

    // Only an explicit prior ledger reference supports a jump. Display
    // other public descriptions as text, without inert buttons or raw IDs.
    const parent = priorSequence(ev);
    const summary = !ev.caused_by || records.get(parent) ? safeText(ev.cause_summary, 120) : "";
    if (records.get(parent) && callbacks.onJumpToSequence) {
      const causeBtn = h("button", "watch-cause obs-cause-btn", `Cause: ${summary || "Linked prior public event"}`);
      causeBtn.type = "button";
      causeBtn.addEventListener("click", () => callbacks.onJumpToSequence(parent));
      li.append(causeBtn);
    } else if (parent !== null && !records.get(parent)) {
      li.append(h("p", "obs-tl-conseq", "Earlier link unavailable in this view."));
    } else {
      const description = summary || safeText(ev.caused_by || ev.cause_text || ev.cause, 80);
      if (description) li.append(h("p", "obs-tl-conseq", `Cause: ${description}`));
    }

    list.append(li);
  }
  shell.listSlot.append(list);
  if (focusedRow) {
    const seq = focusedRow.getAttribute("data-sequence");
    const selector = active.classList.contains("obs-inspect") ? ".obs-inspect" : ".obs-cause-btn";
    const replacement = list.querySelector(`[data-sequence="${seq}"] ${selector}`);
    (replacement || shell.slider).focus({ preventScroll: true });
  }
}

window.NoemaWatchObservatory = {
  renderTopologySvg,
  renderInstitutions,
  renderTimeline,
};
