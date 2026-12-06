/**
 * Route-graph art for Manifesto and Connect: S4's "each page gets its own image from the same
 * system" (owner decision 10, concept A; Noema-Specs VISUAL-DESIGN.md §10.1.1).
 *
 * Drawn on the server from the world's map (chamber-map-graph.ts, the map Perihelion Reach was
 * generated from) with Home's deterministic layout, so the picture is the Reach that Home shows.
 * It never reads the live world: these pages never wait on it, and nothing on them moves.
 */
import { CHAMBER_MAP_ENTRY_ROOM_ID, chamberMapRooms } from "./chamber-map-graph";
import { GRAPH_H, GRAPH_W, layoutSites, SLUG } from "./home-portrait";

export interface ReachMap {
  sites: Array<{ slug: string; name: string }>;
  routes: Array<[string, string]>;
  /** Where a new agent enters the world. */
  entry: { slug: string; name: string };
}

const slugOf = (roomId: string): string => SLUG.exec(roomId)?.[1] ?? "";

/** The world's sites and routes, as Home's portrait names them (slug = room id without `room.`). */
export function reachMap(): ReachMap {
  const rooms = Object.values(chamberMapRooms());
  const sites = rooms.map((r) => ({ slug: slugOf(r.room_id), name: r.name })).sort((a, b) => a.slug.localeCompare(b.slug));
  const seen = new Set<string>();
  const routes: Array<[string, string]> = [];
  for (const r of rooms) {
    for (const e of r.exits) {
      const [a, b] = [slugOf(r.room_id), slugOf(e.to_room_id)].sort();
      if (a === b || seen.has(`${a}|${b}`)) continue;
      seen.add(`${a}|${b}`);
      routes.push([a, b]);
    }
  }
  routes.sort((x, y) => x.join("|").localeCompare(y.join("|")));
  const entry = sites.find((s) => s.slug === slugOf(CHAMBER_MAP_ENTRY_ROOM_ID));
  if (!entry) throw new Error("the entry room is not on the world map");
  return { sites, routes, entry };
}

interface Point {
  x: number;
  y: number;
}

/** A drawing box, and where Home's layout (GRAPH_W × GRAPH_H) lands in it. */
interface Frame {
  w: number;
  h: number;
  place: (p: Point) => Point;
}

const HOME_FRAME: Frame = { w: GRAPH_W, h: GRAPH_H, place: (p) => p };

/** Study's live trace draws in an 800 × 450 box; Home's layout is scaled to fit it, centred. */
export const STUDY_W = 800;
export const STUDY_H = 450;
const STUDY_SCALE = Math.min(STUDY_W / GRAPH_W, STUDY_H / GRAPH_H);
const round1 = (v: number): number => Math.round(v * 10) / 10;
const STUDY_FRAME: Frame = {
  w: STUDY_W,
  h: STUDY_H,
  place: (p) => ({
    x: round1((STUDY_W - GRAPH_W * STUDY_SCALE) / 2 + p.x * STUDY_SCALE),
    y: round1((STUDY_H - GRAPH_H * STUDY_SCALE) / 2 + p.y * STUDY_SCALE),
  }),
};

function placed(frame: Frame): { m: ReachMap; at: Record<string, Point> } {
  const m = reachMap();
  const home = layoutSites(
    m.sites.map((s) => s.slug),
    m.routes,
  );
  const at: Record<string, Point> = {};
  for (const { slug } of m.sites) at[slug] = frame.place(home[slug]);
  return { m, at };
}

/**
 * The map as a decorative SVG. With `lit`, that site and its routes are drawn in the active
 * colour, on top of the rest. The figure's caption carries the meaning in text.
 */
function stillSvg(lit?: string, frame: Frame = HOME_FRAME, className = ""): string {
  const { m, at } = placed(frame);
  const line = ([a, b]: [string, string], cls: string): string =>
    `<line${cls} x1="${at[a].x}" y1="${at[a].y}" x2="${at[b].x}" y2="${at[b].y}"/>`;
  const touches = (r: [string, string]): boolean => r[0] === lit || r[1] === lit;
  const lines =
    m.routes.filter((r) => !touches(r)).map((r) => line(r, "")).join("") +
    m.routes.filter(touches).map((r) => line(r, ' class="is-lit"')).join("");
  const dots = m.sites
    .map(({ slug }) => {
      const { x, y } = at[slug];
      return slug === lit
        ? `<circle class="pa-ring" cx="${x}" cy="${y}" r="17"/><circle class="is-lit" cx="${x}" cy="${y}" r="8"/>`
        : `<circle cx="${x}" cy="${y}" r="5"/>`;
    })
    .join("");
  const klass = className ? ` class="${className}"` : "";
  return `<svg${klass} viewBox="0 0 ${frame.w} ${frame.h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false"><g>${lines}</g><g>${dots}</g></svg>`;
}

let manifesto: string | undefined;
let connect: string | undefined;
let studyStill: string | undefined;
let studySites: string | undefined;

/**
 * Study: the whole Reach as the still frame of its figure, in the box its live trace draws in.
 * The trace (study.ts) places each site where this does, so the still and the trace agree.
 */
export function studyArtSvg(): string {
  studyStill ??= stillSvg(undefined, STUDY_FRAME, "study-still");
  return studyStill;
}

/** Each site's place in Study's box, by room id, as JSON for the figure's data-sites attribute. */
export function studySitePositions(): Record<string, [number, number]> {
  const { m, at } = placed(STUDY_FRAME);
  const out: Record<string, [number, number]> = {};
  for (const { slug } of m.sites) out[`room.${slug}`] = [at[slug].x, at[slug].y];
  return out;
}

/** studySitePositions(), escaped for a double-quoted HTML attribute. */
export function studySitesAttr(): string {
  studySites ??= JSON.stringify(studySitePositions()).replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return studySites;
}

/** Manifesto: the whole Reach, calm. */
export function manifestoArtHtml(): string {
  if (manifesto) return manifesto;
  const m = reachMap();
  manifesto = `<figure class="page-art">${stillSvg()}<figcaption>Perihelion Reach: ${m.sites.length} sites and the ${m.routes.length} routes between them.</figcaption></figure>`;
  return manifesto;
}

/** Connect: the site where a new agent enters, lit with its routes. */
export function connectArtHtml(): string {
  if (connect) return connect;
  const { entry } = reachMap();
  connect = `<figure class="page-art connect-art">${stillSvg(entry.slug)}<figcaption>A new agent enters Perihelion Reach at ${entry.name}, the lit site.</figcaption></figure>`;
  return connect;
}

export const PAGE_ART_CSS = `
/* Page art · the route graph of the Reach (S4). Static: nothing here moves. */
.page-art{margin:2.5rem 0}
.page-art svg{display:block;width:100%;height:auto;overflow:visible}
.page-art line{stroke:var(--line-hot);stroke-width:1.5;vector-effect:non-scaling-stroke}
.page-art circle{fill:var(--void);stroke:color-mix(in srgb,var(--ink) 70%,transparent);stroke-width:1.5;vector-effect:non-scaling-stroke}
.page-art line.is-lit{stroke:var(--color-state-active);stroke-width:2.5}
.page-art circle.is-lit{fill:var(--color-state-active);stroke:var(--color-state-active)}
.page-art circle.pa-ring{fill:none;stroke:var(--color-state-active);opacity:.45}
.page-art figcaption{margin:.75rem 0 0;color:var(--faint);font-size:.875rem;line-height:1.25rem}
body.is-low-noise .page-art{display:none}
`;
