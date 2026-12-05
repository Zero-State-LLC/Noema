/**
 * WATCH Chamber stage markup and styles (Noema-Specs specify/watch-single-3d-stage.md).
 * The renderer is fetched lazily from STAGE_SRC.
 * The canvas and labels are aria-hidden: the Places list beside the stage is
 * the accessible authority and carries every fact the stage draws (WS3-07, WS3-11).
 */

import { OBSERVATORY_VERSION, ROOM_STAGE_VERSION, STAGE_VERSION, VENDOR_VERSION } from "./watch-stage-version";

/**
 * Shared Three.js vendor chunk URL (D5). Cached and reused by both the
 * World Overview and Full-Screen Place View so Three.js downloads once.
 */
export const VENDOR_SRC = "/assets/three-vendor.js?v=" + VENDOR_VERSION;

/**
 * Stage chunk URL. Assets are cached for an hour; the content-hash version
 * makes each deploy's page load exactly its own chunk. Kept out of the stage
 * model, which is bundled into the chunk itself.
 */
export const STAGE_SRC = "/assets/watch-stage.js?v=" + STAGE_VERSION;

/**
 * Full-Screen Place View chunk URL (D5/D7). Lazy-loaded only when a spectator
 * opens a specific Place view.
 */
export const ROOM_STAGE_SRC = "/assets/watch-room-stage.js?v=" + ROOM_STAGE_VERSION;

/**
 * Civilization Observatory chunk URL (M4, zero Three.js). Lazy-loaded on demand
 * for 2D SVG topology fallback, Institutions graph, and Consequential History timeline.
 */
export const OBSERVATORY_SRC = "/assets/watch-observatory.js?v=" + OBSERVATORY_VERSION;

/** Plain-language key for every mark the stage draws (WS3-06). HTML text, not canvas. */
export const STAGE_KEY: Array<[string, string]> = [
  ["site", "Site: a public place, labelled with its full name"],
  ["active", "Active site: cyan edge"],
  ["selected", "Selected site: bright edge, raised"],
  ["followed", "Followed site: cyan ring"],
  ["major", "MAJOR event: amber ring"],
  ["moment", "Moment: a MAJOR event holds its site for a few seconds; the camera may cut to NOTABLE and MAJOR sites unless you move it"],
  ["pressure", "Pressure band: the plate warms toward amber, low to high"],
  ["scar", "Scar residue band: dashed violet outline, faint to deep"],
  ["infra", "Infrastructure alert: amber (degraded) or crimson (failed) corner pip"],
  ["market", "Market activity: lime-green corner pip where public barter stalls are stocked"],
  ["glow", "Glow: a soft halo under sites where agents are present; amber for MAJOR, cyan when followed"],
  ["agent", "Agent: one token per agent; named tokens carry their public handle"],
  ["nameplate", "Nameplate: a public agent handle above its token"],
  ["trace", "Trace: a small mark on the site"],
  ["route", "Route: solid line"],
  ["uncertain", "Uncertain route: dashed line"],
  ["oneway", "One-way route: arrow toward its destination"],
  ["lit", "Lit route: cyan for agent movement, lime-green for economic/resource flows, crimson/amber for disruptions"],
  ["economic", "Economic pulse: lime-green ring for public trade, harvest, or production"],
  ["disruption", "Disruption pulse: crimson or amber ring for contests, shortages, or infrastructure disruption"],
  ["travel", "Travel: an agent token moving along a drawn public route"],
  ["speech", "Speech pip (···): recent public dialogue at a site"],
  ["caption", "Caption: what just happened at a site, same words as Recently"],
  ["layers", "Layer toggles: toggle Activity, Flows, Bands, and Labels independently"],
];

export function placeSelectHtml(): string {
  return `
        <div class="watch-place-bar">
          <label class="watch-place-label" for="watch-place-select">Places</label>
          <select id="watch-place-select" class="watch-place-select" aria-label="Enter a Place view">
            <option value="">Overview — Perihelion Reach</option>
          </select>
        </div>`;
}

export function roomOverlayHtml(): string {
  return `
  <div id="watch-room-overlay" class="room-overlay" role="dialog" aria-modal="true" aria-labelledby="watch-room-title" hidden>
    <header class="room-bar">
      <div class="room-bar-left">
        <button type="button" class="btn quiet room-back-btn" id="watch-room-back">← Back to World</button>
        <label class="sr" for="watch-room-select">Switch place</label>
        <select id="watch-room-select" class="watch-place-select room-place-select" aria-label="Switch Place view">
          <option value="">Overview — Perihelion Reach</option>
        </select>
      </div>
      <div class="room-bar-center">
        <h2 id="watch-room-title" class="room-title">Place</h2>
        <div id="watch-room-bands" class="room-bands" hidden></div>
        <nav id="watch-room-exits" class="room-exits" aria-label="Room exits"></nav>
      </div>
      <div class="room-bar-right">
        <button type="button" class="btn quiet room-follow-move" id="watch-room-follow-move" aria-label="Go to followed resident's site" hidden></button>
        <button type="button" class="btn quiet room-follow-chip" id="watch-room-follow-chip" aria-label="Clear followed resident" hidden></button>
        <button type="button" class="btn quiet room-ctrl-btn" id="watch-room-reset">Reset view</button>
        <button type="button" class="btn quiet room-ctrl-btn" id="watch-room-drawer-btn" aria-expanded="true" aria-controls="watch-room-drawer">Activity</button>
      </div>
    </header>
    <div class="room-body">
      <div class="room-frame" id="watch-room-frame" data-label-mode="focus" tabindex="0" role="region"
        aria-label="3D Place view. Drag to orbit, scroll to zoom, 1/2/3 camera, L labels, Esc to return to World Overview.">
        <canvas id="watch-room-gl" aria-hidden="true"></canvas>
        <div class="room3d-labels" id="watch-room-labels"></div>
        <p class="room3d-help" id="watch-room-help" aria-hidden="true">Drag to turn · scroll to zoom · 1/2/3 camera · L labels · Esc to exit</p>
        <div class="room-stage-ctrls" id="watch-room-stage-ctrls" role="toolbar" aria-label="Room view display controls">
          <div class="room-stage-group" role="group" aria-label="Room labels">
            <button type="button" class="room-stage-pill" data-label-mode="focus" aria-pressed="true" title="Agents, active works, and compact markers (L)">Focus</button>
            <button type="button" class="room-stage-pill" data-label-mode="all" aria-pressed="false" title="Show every room label (L)">All</button>
            <button type="button" class="room-stage-pill" data-label-mode="clean" aria-pressed="false" title="Minimal diorama view (L)">Clean</button>
          </div>
          <div class="room-stage-group" role="group" aria-label="Camera angle">
            <button type="button" class="room-stage-pill" data-cam-preset="1" aria-pressed="true" title="Classic isometric view (1)">1 Iso</button>
            <button type="button" class="room-stage-pill" data-cam-preset="2" aria-pressed="false" title="Low tabletop view (2)">2 Low</button>
            <button type="button" class="room-stage-pill" data-cam-preset="3" aria-pressed="false" title="Overhead tactical view (3)">3 Top</button>
          </div>
        </div>
        <div class="room-text-fallback" id="watch-room-text" hidden></div>
      </div>
      <aside class="room-drawer" id="watch-room-drawer" aria-label="Room activity and details">
        <div class="room-drawer-inner">
          <div id="watch-room-focus-log" hidden></div>
          <p class="room-drawer-desc" id="watch-room-desc"></p>
          <section class="room-drawer-sec" aria-labelledby="watch-room-agents-label">
            <h3 id="watch-room-agents-label">Present here</h3>
            <div class="room-agents-list" id="watch-room-agents"></div>
          </section>
          <section class="room-drawer-sec" aria-labelledby="watch-room-activity-label">
            <h3 id="watch-room-activity-label">Room activity &amp; dialogue</h3>
            <ol class="room-activity-list" id="watch-room-activity"></ol>
          </section>
          <section class="room-drawer-sec" aria-labelledby="watch-room-works-label">
            <h3 id="watch-room-works-label">Works &amp; traces</h3>
            <div class="room-works-list" id="watch-room-works"></div>
          </section>
        </div>
      </aside>
    </div>
  </div>`;
}

export function stageViewHtml(): string {
  const key = STAGE_KEY.map(([k, text]) => `<li data-mark="${k}">${text}</li>`).join("");
  return `
      <div id="watch-stage3d" hidden>
        <div class="stage3d-frame" id="watch-stage3d-frame" tabindex="0" role="region"
          aria-label="3D public map. Arrow keys pan, Shift with arrow keys turns. Every site is also in the Places list.">
          <canvas id="watch-stage3d-gl" aria-hidden="true"></canvas>
          <div class="stage3d-labels" id="watch-stage3d-labels" aria-hidden="true"></div>
          <button type="button" class="btn stage3d-reset" id="watch-stage3d-reset">Reset view</button>
          <div class="stage3d-layers" id="watch-stage3d-layers" role="toolbar" aria-label="Stage layers">
            <button type="button" class="stage3d-layer-btn" data-layer="activity" aria-pressed="true">Activity</button>
            <button type="button" class="stage3d-layer-btn" data-layer="flows" aria-pressed="true">Flows</button>
            <button type="button" class="stage3d-layer-btn" data-layer="bands" aria-pressed="true">Bands</button>
            <button type="button" class="stage3d-layer-btn" data-layer="labels" aria-pressed="true">Labels</button>
          </div>
          <p class="stage3d-help" aria-hidden="true">Drag to turn · scroll to zoom · double-click site to enter</p>
        </div>
        <dl class="stage3d-health" id="watch-stage3d-health" aria-label="World health"></dl>
        <p class="map-parity" id="watch-stage3d-parity" role="status" hidden></p>
        <details class="stage3d-key">
          <summary>Map key</summary>
          <ul>${key}</ul>
        </details>
        <p class="stage3d-caption">A public sketch, not the world. North is up the screen in the default view.</p>
      </div>
      <div id="watch-svg-map" class="obs-svg-wrap" hidden></div>
      <p class="map-parity" id="watch-stage3d-fallback" role="status" hidden></p>`;
}

export const STAGE_VIEW_CSS = `
.watch-stage[data-mode="3d"]{grid-template-columns:minmax(0,1fr) minmax(18.5rem,22.5rem);align-items:start}
body:has(.watch-stage[data-mode="3d"]) .wrap{width:min(88rem,calc(100% - 2*var(--pad)))}
#watch-stage3d[hidden],#watch-stage3d [hidden]{display:none!important}
body.is-low-noise #watch-stage3d{display:none!important}
.stage3d-frame{
  position:relative;height:clamp(420px,calc(100vh - 304px),780px);overflow:hidden;
  background:var(--void);
  border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));
  border-radius:var(--r-lg,12px);
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 7%,transparent),inset 0 0 0 1px color-mix(in srgb,var(--void) 76%,transparent),0 24px 60px -28px rgb(0 0 0/.88);
}
.stage3d-frame::after{
  content:"";position:absolute;inset:0;z-index:1;pointer-events:none;border-radius:inherit;
  background:radial-gradient(ellipse at center,transparent 58%,rgba(7,10,16,.55) 100%);
  box-shadow:inset 0 0 38px color-mix(in srgb,var(--void) 68%,transparent);
}
.stage3d-frame:focus-visible{outline:2px solid var(--color-border-focus);outline-offset:2px}
.stage3d-frame canvas{position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none}
.stage3d-labels{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden}
.stage3d-label{
  pointer-events:auto;cursor:pointer;max-width:10.5rem;padding:3px 9px;
  border:1px solid color-mix(in srgb,var(--line-hot) 55%,var(--line));border-radius:999px;
  background:color-mix(in srgb,var(--void) 88%,transparent);backdrop-filter:blur(6px);
  box-shadow:0 4px 14px -4px rgb(0 0 0/.76),inset 0 1px 0 color-mix(in srgb,var(--ink) 6%,transparent);
  color:var(--ink);font:500 .6875rem/1.2 var(--font-interface);letter-spacing:.01em;text-align:center;white-space:nowrap;
  transition:border-color .15s var(--ease),background .15s var(--ease),border-radius .15s var(--ease),box-shadow .15s var(--ease);
}
.stage3d-label:hover,.stage3d-label[data-state~="selected"],.stage3d-label[data-state~="followed"]{
  max-width:13.5rem;padding:5px 10px;border-radius:8px;
  border-color:var(--line-hot);background:rgba(11,15,21,.94);
  box-shadow:0 10px 26px -8px rgb(0 0 0/.88),inset 0 1px 0 color-mix(in srgb,var(--ink) 9%,transparent);
  z-index:3;
}
.stage3d-label .stage3d-handles,.stage3d-label .stage3d-lines,.stage3d-label .stage3d-bands,.stage3d-label .stage3d-state{display:none}
.stage3d-label:hover .stage3d-handles,.stage3d-label[data-state~="selected"] .stage3d-handles,.stage3d-label[data-state~="followed"] .stage3d-handles{
  display:block;margin-top:2px;color:var(--color-state-social);font:400 .66rem/1.2 var(--font-mono);overflow:hidden;text-overflow:ellipsis;
}
.stage3d-label:hover .stage3d-lines,.stage3d-label[data-state~="selected"] .stage3d-lines{
  display:block;margin-top:2px;color:var(--ink);font:400 .64rem/1.25 var(--font-interface);white-space:normal;
}
.stage3d-label:hover .stage3d-bands,.stage3d-label[data-state~="selected"] .stage3d-bands{
  display:block;margin-top:2px;color:var(--muted);font:400 .62rem/1.2 var(--font-interface);
}
.stage3d-label:hover .stage3d-state,.stage3d-label[data-state~="selected"] .stage3d-state{
  display:block;margin-top:2px;color:var(--faint);font:600 .6rem/1.2 var(--font-interface);letter-spacing:.12em;text-transform:uppercase;
}
.stage3d-health{
  display:flex;flex-wrap:wrap;gap:.35rem 1.5rem;align-items:center;
  margin:.5rem 0 0;padding:.4rem .75rem;
  border:1px solid color-mix(in srgb,var(--line) 82%,transparent);border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 76%,var(--panel));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 5%,transparent);
  color:var(--muted);font:.75rem/1.35 var(--font-interface);
}
.stage3d-health:empty{display:none}
.stage3d-health div{display:flex;gap:.45rem;align-items:baseline}
.stage3d-health dt{color:var(--faint);text-transform:uppercase;letter-spacing:.1em;font:600 .65rem/1 var(--font-mono)}
.stage3d-health dd{margin:0;color:var(--ink);font:500 .76rem/1.2 var(--font-mono)}
.stage3d-label[data-state~="active"]{
  border-color:color-mix(in srgb,var(--color-state-active) 40%,var(--line));
  box-shadow:0 4px 14px -4px rgb(0 0 0/.78),inset 0 1px 0 color-mix(in srgb,var(--color-state-active) 12%,transparent);
}
.stage3d-label[data-state~="followed"]{
  border-color:var(--color-state-active);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--color-state-active) 32%,transparent),0 8px 22px -8px rgb(0 0 0/.85);
}
.stage3d-label[data-state~="selected"]{border-color:var(--ink)}
.stage3d-label[data-state~="major"]{
  border-color:var(--color-state-warning);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--color-state-warning) 30%,transparent),0 8px 22px -8px rgb(0 0 0/.85);
}
.stage3d-speech-pip{
  display:inline-block;margin-left:5px;padding:0 4px;border-radius:999px;vertical-align:middle;
  border:1px solid color-mix(in srgb,var(--color-state-social) 55%,var(--line));
  background:color-mix(in srgb,var(--color-state-social) 18%,var(--void));
  color:var(--color-state-social);font:700 .62rem/1.2 var(--font-mono);letter-spacing:.04em;
}
.stage3d-label.is-moment{outline:2px solid var(--color-state-warning);outline-offset:1px;box-shadow:0 0 0 4px color-mix(in srgb,var(--color-state-warning) 32%,transparent)}
.stage3d-label[data-state~="partial"]{border-style:dashed;color:var(--muted)}
.stage3d-label.is-tucked{max-width:.75rem;max-height:.75rem;padding:0;overflow:hidden;color:transparent;border-radius:999px;background:var(--line-hot);box-shadow:none}
.stage3d-label.is-tucked>*{visibility:hidden}
.stage3d-label.is-tucked:hover>*{visibility:visible}
.stage3d-label.is-tucked:hover{max-width:12rem;max-height:none;padding:.25rem .55rem;color:var(--ink);border-radius:6px;background:color-mix(in srgb,var(--panel) 96%,transparent);z-index:3}
/* Text straight over the canvas sits on the labels' --void chip: the camera can put any plate behind it (#783). */
.stage3d-compass{
  padding:.18rem .35rem .18rem calc(.35rem + .2em);
  border:1px solid color-mix(in srgb,var(--line-hot) 55%,var(--line));border-radius:999px;
  background:color-mix(in srgb,var(--void) 88%,transparent);backdrop-filter:blur(4px);
  box-shadow:0 4px 12px rgb(0 0 0/.6);
  color:var(--faint);font:600 .6875rem/1 var(--font-interface);letter-spacing:.2em;
}
.stage3d-reset{
  position:absolute;top:.6rem;right:.6rem;z-index:3;min-height:44px;padding:.45rem .85rem;
  border:1px solid color-mix(in srgb,var(--ink) 16%,var(--line));border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 84%,transparent);backdrop-filter:blur(8px);
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 8%,transparent),0 10px 24px -12px rgb(0 0 0/.88);
  color:var(--ink);font:600 .75rem/1 var(--font-interface);letter-spacing:.04em;
  transition:border-color .15s var(--ease),color .15s var(--ease),background .15s var(--ease);
}
.stage3d-reset:hover{
  border-color:var(--color-state-active);color:var(--color-state-active);
  background:color-mix(in srgb,var(--panel) 92%,transparent);
}
.stage3d-help{
  position:absolute;left:.6rem;bottom:.6rem;z-index:3;margin:0;padding:.24rem .55rem;
  border:1px solid color-mix(in srgb,var(--line) 78%,transparent);border-radius:999px;
  background:color-mix(in srgb,var(--void) 88%,transparent);backdrop-filter:blur(6px);
  color:var(--faint);font:500 .68rem/1.35 var(--font-interface);letter-spacing:.01em;pointer-events:none;
}
.stage3d-key{margin:.45rem 0 0}
.stage3d-key summary{
  cursor:pointer;display:inline-flex;align-items:center;gap:.4rem;padding:.15rem 0;
  color:var(--muted);font:600 .72rem/1.4 var(--font-interface);letter-spacing:.1em;text-transform:uppercase;
  transition:color .15s var(--ease);
}
.stage3d-key summary:hover{color:var(--ink)}
.stage3d-key ul{
  display:grid;row-gap:.45rem;column-gap:2rem;
  margin:.5rem 0 .25rem;padding:.65rem .85rem .65rem 1.65rem;
  border:1px solid color-mix(in srgb,var(--line) 78%,transparent);border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 76%,var(--panel));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 5%,transparent);
  color:var(--muted);font:.8rem/1.45 var(--font-interface);
}
@media(min-width:720px){.stage3d-key ul{grid-template-columns:1fr 1fr}}
.stage3d-caption{margin:.4rem 0 .6rem;color:var(--faint);font:.74rem/1.4 var(--font-interface)}
.stage3d-says{position:relative;width:12.5rem;height:0;pointer-events:none}
.stage3d-says-list{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;gap:.25rem}
.stage3d-say{
  pointer-events:none;max-width:12.5rem;padding:4px 8px;
  border:1px solid color-mix(in srgb,var(--color-state-active) 55%,var(--line));
  border-left:2px solid var(--color-state-active);
  border-radius:6px;background:rgba(11,15,21,.9);backdrop-filter:blur(6px);
  box-shadow:0 8px 20px -6px rgb(0 0 0/.84),inset 0 1px 0 color-mix(in srgb,var(--ink) 6%,transparent);
  color:var(--ink);font:500 .66rem/1.28 var(--font-interface);
  text-align:left;white-space:normal;
}
.stage3d-say.is-major{border-color:var(--color-state-warning);border-left-color:var(--color-state-warning)}
.stage3d-say .stage3d-say-consequence{display:block;margin-top:2px;color:var(--muted);font-size:.6rem}
.stage3d-nameplate{
  pointer-events:none;display:inline-flex;align-items:center;padding:2px 7px 2px 6px;
  border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));
  border-radius:999px;background:rgba(11,15,21,.84);backdrop-filter:blur(5px);
  box-shadow:0 3px 10px rgb(0 0 0/.72),0 0 0 1px rgba(7,10,16,.65),inset 0 1px 0 color-mix(in srgb,var(--ink) 7%,transparent);
  color:var(--ink);font:500 .61rem/1.15 var(--font-mono);letter-spacing:.01em;white-space:nowrap;
}
.stage3d-dot{
  display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:5px;vertical-align:middle;flex:0 0 auto;
  box-shadow:0 0 0 1px rgba(7,10,16,.7);
}
.stage3d-nameplate.is-tucked{display:none}
.stage3d-lines{display:block;max-width:14rem;white-space:nowrap;margin-top:.125rem;color:var(--muted);font:400 .66rem/1.2 var(--font-interface);overflow:hidden;text-overflow:ellipsis}
.stage3d-more{
  pointer-events:none;padding:1px 5px;border:1px solid var(--line);border-radius:999px;background:rgba(11,15,21,.9);
  color:var(--faint);font:600 .62rem/1.2 var(--font-mono);
}
@media(max-width:860px){
  .watch-stage[data-mode="3d"]{grid-template-columns:1fr}
  body:has(.watch-stage[data-mode="3d"]) .wrap{width:min(var(--max),calc(100% - 2*var(--pad)))}
  .stage3d-frame{height:52vh;min-height:320px}
  .stage3d-help{display:none}
}
/* D7 Places dropdown, collapsed text index drawer, and Full-Screen Place View overlay */
.watch-place-bar{
  display:inline-flex;align-items:center;gap:.5rem;flex:0 0 auto;max-width:100%;
}
.watch-place-label{
  margin:0;line-height:1;color:var(--faint);font:600 .66rem/1 var(--font-mono);letter-spacing:.12em;text-transform:uppercase;white-space:nowrap;
}
.watch-place-select{
  width:auto;min-height:40px;height:auto;max-width:100%;padding:.52rem 2rem .52rem .7rem;
  border:1px solid color-mix(in srgb,var(--line-hot) 65%,var(--line));border-radius:var(--r-md,8px);
  background-color:color-mix(in srgb,var(--void) 86%,var(--panel));
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.25L6 7.75L9.5 4.25' fill='none' stroke='%233ddcff' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-position:right .6rem center;
  background-size:12px 12px;background-repeat:no-repeat;
  appearance:none!important;-webkit-appearance:none!important;-moz-appearance:none!important;
  box-sizing:border-box;vertical-align:middle;
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 7%,transparent),0 8px 20px -12px rgb(0 0 0/.82);
  color:var(--ink);font:500 .78rem/1.25 var(--font-interface);letter-spacing:.01em;cursor:pointer;
  transition:border-color .15s var(--ease),box-shadow .15s var(--ease),background-color .15s var(--ease);
}
.watch-place-select::-ms-expand{display:none!important}
.watch-place-select::picker-icon{display:none!important}
.watch-place-select:hover{
  border-color:color-mix(in srgb,var(--color-state-active) 68%,var(--line));
  background-color:color-mix(in srgb,var(--panel) 84%,var(--void));
}
.watch-place-select:focus-visible{
  outline:2px solid var(--color-border-focus,var(--color-state-active));outline-offset:2px;
  border-color:var(--color-state-active);
}
.watch-place-select option{background:#0b0f15;color:#e8e4dc}
.watch-places-drawer{
  margin:.65rem 0 0;border:1px solid color-mix(in srgb,var(--line) 82%,transparent);
  border-radius:var(--r-md,8px);background:color-mix(in srgb,var(--void) 76%,var(--panel));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 5%,transparent);
}
.watch-places-drawer > summary{
  cursor:pointer;list-style:none;display:flex;align-items:center;gap:.45rem;
  padding:.5rem .75rem;color:var(--muted);
  font:600 .72rem/1.3 var(--font-mono);letter-spacing:.1em;text-transform:uppercase;
  transition:color .15s var(--ease);
}
.watch-places-drawer > summary::-webkit-details-marker{display:none}
.watch-places-drawer > summary::before{
  content:"▸";color:var(--color-state-active);font-size:.82rem;line-height:1;
}
.watch-places-drawer[open] > summary::before{content:"▾"}
.watch-places-drawer > summary:hover{color:var(--ink)}
.watch-places-drawer > summary:focus-visible{outline:2px solid var(--color-state-active);outline-offset:2px;border-radius:var(--r-md,8px)}
.watch-places-drawer #watch-stage-places{
  margin:0;padding:.25rem .75rem .75rem;border-top:1px solid color-mix(in srgb,var(--line) 75%,transparent);
}
.watch-enter-room-btn{
  border-color:color-mix(in srgb,var(--color-state-active) 48%,var(--line))!important;
  color:var(--color-state-active)!important;
}
.watch-enter-room-btn:hover{
  background:color-mix(in srgb,var(--color-state-active) 14%,var(--void))!important;
}
body.is-room-open{overflow:hidden}
#watch-room-overlay[hidden],#watch-room-overlay [hidden]{display:none!important}
.room-overlay{
  position:fixed;inset:0;z-index:40;background:var(--void);
  display:flex;flex-direction:column;overflow:hidden;
}
.room-bar{
  flex:0 0 auto;min-height:54px;height:auto;z-index:4;
  display:flex;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:.55rem;
  padding:0 .65rem;
  background:color-mix(in srgb,var(--void) 92%,var(--panel));
  backdrop-filter:blur(10px);
  border-bottom:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));
  box-shadow:0 12px 32px -18px rgb(0 0 0/.9);
}
.room-bar-left,.room-bar-right{
  flex:0 0 auto;display:flex;flex-wrap:nowrap;align-items:center;gap:.38rem;min-width:0;
}
.room-bar-center{
  flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:flex-start;gap:.4rem;
  flex-wrap:wrap;padding-block:.3rem;
}
.room-back-btn,.room-ctrl-btn,.room-follow-chip{
  min-height:44px;padding:.35rem .68rem;white-space:nowrap;flex:0 0 auto;
  border:1px solid color-mix(in srgb,var(--line-hot) 58%,var(--line));border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 84%,var(--panel));
  color:var(--ink);font:600 .73rem/1 var(--font-interface);letter-spacing:.03em;
  transition:border-color .15s var(--ease),color .15s var(--ease),background .15s var(--ease);
}
.room-back-btn:hover,.room-ctrl-btn:hover{
  border-color:var(--color-state-active);color:var(--color-state-active);
  background:color-mix(in srgb,var(--panel) 90%,var(--void));
}
.room-ctrl-btn[aria-expanded="true"]{
  border-color:color-mix(in srgb,var(--color-state-active) 55%,var(--line));
  color:var(--color-state-active);
}
.room-follow-chip{
  border-color:var(--color-state-active);color:var(--color-state-active);
  background:color-mix(in srgb,var(--color-state-active) 12%,var(--void));
}
.room-place-select{min-height:38px;height:38px;flex:0 1 12rem;max-width:12.5rem;padding:0 1.9rem 0 .6rem;font-size:.74rem;line-height:1.25;box-sizing:border-box}
.room-title{
  margin:0;flex:0 0 auto;color:var(--ink);font:600 .95rem/1.15 var(--font-display);letter-spacing:.01em;white-space:nowrap;
}
.room-bands{flex:0 0 auto;display:inline-flex;flex-wrap:nowrap;align-items:center;gap:.25rem}
.room-band-chip{
  display:inline-flex;align-items:center;padding:2px 6px;border-radius:999px;white-space:nowrap;
  border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));
  background:color-mix(in srgb,var(--void) 88%,var(--panel));
  color:var(--muted);font:600 .6rem/1.2 var(--font-mono);letter-spacing:.05em;text-transform:uppercase;
}
.room-band-chip.is-pressure{
  border-color:color-mix(in srgb,var(--color-state-warning) 56%,var(--line));
  color:var(--color-state-warning);
}
.room-band-chip.is-scar{
  border-color:color-mix(in srgb,#9b6dff 56%,var(--line));
  color:#c5a8ff;
}
.room-exits{flex:0 1 auto;max-width:100%;min-width:0;display:inline-flex;flex-wrap:wrap;align-items:center;gap:.25rem}
.room-exit-pill{
  max-width:100%;overflow:hidden;text-overflow:ellipsis;cursor:pointer;flex:0 0 auto;min-height:30px;padding:.18rem .52rem;
  border:1px solid color-mix(in srgb,var(--color-state-active) 40%,var(--line));border-radius:999px;
  background:color-mix(in srgb,var(--void) 86%,var(--panel));
  color:var(--ink);font:500 .66rem/1.2 var(--font-mono);white-space:nowrap;
  transition:border-color .15s var(--ease),color .15s var(--ease),background .15s var(--ease);
}
.room-exit-pill:hover,.room-exit-pill:focus-visible{
  border-color:var(--color-state-active);color:var(--color-state-active);
  background:color-mix(in srgb,var(--color-state-active) 12%,var(--void));
}
.room-body{
  flex:1;position:relative;display:flex;min-height:0;min-width:0;overflow:hidden;
}
.room-frame{
  flex:1;position:relative;min-height:0;min-width:0;overflow:hidden;background:var(--void);
}
.room-frame:focus-visible{outline:2px solid var(--color-border-focus,var(--color-state-active));outline-offset:-2px}
.room-frame canvas{position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none}
.room3d-labels{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden}
/* CSS2D sets the overlay size in pixels. Never interpolate that size against
   the new SVG viewBox, even for the shell's short reduced-motion transition. */
.room3d-labels{transition-property:none}
.room3d-leaders{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.room3d-help{
  position:absolute;left:.75rem;bottom:.75rem;z-index:3;margin:0;padding:.24rem .6rem;
  border:1px solid color-mix(in srgb,var(--line) 78%,transparent);border-radius:999px;
  background:color-mix(in srgb,var(--void) 88%,transparent);backdrop-filter:blur(6px);
  color:var(--faint);font:500 .68rem/1.35 var(--font-interface);pointer-events:none;
}
.room-stage-ctrls{
  position:absolute;right:.75rem;bottom:.75rem;z-index:3;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.38rem;
}
.room-stage-group{
  display:inline-flex;align-items:center;overflow:hidden;
  border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 88%,var(--panel));backdrop-filter:blur(8px);
  box-shadow:0 8px 22px -10px rgb(0 0 0/.88),inset 0 1px 0 color-mix(in srgb,var(--ink) 6%,transparent);
}
.room-stage-pill{
  cursor:pointer;min-height:44px;padding:.25rem .58rem;border:0;background:transparent;
  color:var(--muted);font:600 .66rem/1 var(--font-mono);letter-spacing:.04em;white-space:nowrap;
  transition:color .15s var(--ease),background .15s var(--ease);
}
.room-stage-pill + .room-stage-pill{border-left:1px solid color-mix(in srgb,var(--line) 78%,transparent)}
.room-stage-pill:hover{color:var(--ink);background:color-mix(in srgb,var(--panel) 65%,transparent)}
.room-stage-pill[aria-pressed="true"]{
  color:var(--color-state-active);background:color-mix(in srgb,var(--color-state-active) 14%,transparent);
}
.room-stage-pill:focus-visible{outline:2px solid var(--color-state-active);outline-offset:-2px}
/* Room View 3D DOM chips (CSS2DRenderer overlays) */
.room3d-portal{
  pointer-events:auto;cursor:pointer;display:inline-flex;align-items:center;gap:.3rem;
  padding:4px 10px;border:1px solid color-mix(in srgb,var(--color-state-active) 50%,var(--line));
  border-radius:999px;background:color-mix(in srgb,var(--void) 88%,transparent);backdrop-filter:blur(6px);
  box-shadow:0 6px 18px -4px rgb(0 0 0/.84),inset 0 1px 0 color-mix(in srgb,var(--color-state-active) 14%,transparent);
  color:var(--ink);font:600 .68rem/1.2 var(--font-mono);letter-spacing:.02em;white-space:nowrap;
  transition:border-color .15s var(--ease),color .15s var(--ease),box-shadow .15s var(--ease),opacity .15s var(--ease);
}
.room3d-portal-dir{color:var(--color-state-active)}
.room3d-portal:hover,.room3d-portal:focus-visible{
  border-color:var(--color-state-active);color:var(--color-state-active);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--color-state-active) 40%,transparent),0 8px 22px -6px rgb(0 0 0/.92);
}
.room3d-entity{
  pointer-events:auto;cursor:pointer;max-width:11.5rem;padding:2px 8px;
  border:1px solid color-mix(in srgb,var(--line-hot) 60%,var(--line));border-radius:6px;
  background:color-mix(in srgb,var(--void) 86%,var(--panel));backdrop-filter:blur(5px);
  box-shadow:0 4px 12px -4px rgb(0 0 0/.8);opacity:.82;
  color:var(--muted);font:500 .64rem/1.2 var(--font-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  transition:border-color .15s var(--ease),color .15s var(--ease),opacity .15s var(--ease);
}
.room3d-entity:hover,.room3d-entity.is-selected,.room3d-entity.is-active{
  border-color:var(--color-state-active);color:var(--ink);opacity:1;
}
.room3d-trace{
  pointer-events:auto;cursor:pointer;max-width:13rem;padding:3px 8px;
  border:1px solid color-mix(in srgb,#d9c7a3 36%,var(--line));
  border-left:2px solid color-mix(in srgb,#d9c7a3 76%,var(--color-state-warning));
  border-radius:5px;background:color-mix(in srgb,var(--void) 88%,#231d14);backdrop-filter:blur(5px);
  box-shadow:0 5px 14px -4px rgb(0 0 0/.82);opacity:.78;
  color:#e7dcc6;font:400 .63rem/1.28 var(--font-interface);text-align:left;white-space:normal;
  transition:opacity .15s var(--ease);
}
.room3d-trace:hover{opacity:1}
/* Pass 5A Focus / Clean label hierarchy: keep agents & active speech legible while letting the diorama breathe */
.room-frame[data-label-mode="focus"] .room3d-entity:not(.is-selected):not(.is-active):not(:hover):not(:focus-visible){
  width:10px;height:10px;min-width:10px;min-height:10px;padding:0;border-radius:999px;
  font-size:0;line-height:0;color:transparent;opacity:.76;
  border-color:color-mix(in srgb,var(--color-state-active) 72%,var(--line));
  background:color-mix(in srgb,var(--color-state-active) 32%,var(--void));
  box-shadow:0 0 0 2px rgba(7,10,16,.76),0 0 10px rgba(61,220,255,.32);
}
.room-frame[data-label-mode="focus"] .room3d-trace:not(:hover):not(:focus-visible){
  width:10px;height:10px;min-width:10px;min-height:10px;padding:0;border-radius:3px;
  font-size:0;line-height:0;color:transparent;overflow:hidden;opacity:.78;
  border:1px solid color-mix(in srgb,#d9c7a3 82%,var(--color-state-warning));
  background:color-mix(in srgb,#d9c7a3 34%,var(--void));
  box-shadow:0 0 0 2px rgba(7,10,16,.76);
}
.room-frame[data-label-mode="focus"] .room3d-trace.is-scar:not(:hover):not(:focus-visible){
  border-color:#b68cff;background:color-mix(in srgb,#9b6dff 40%,var(--void));
}
.room-frame[data-label-mode="focus"] .room3d-portal{
  padding:2px 7px;min-height:24px;min-width:24px;justify-content:center;
}
.room-frame[data-label-mode="focus"] .room3d-portal:not(:hover):not(:focus-visible){
  opacity:.78;border-color:color-mix(in srgb,var(--color-state-active) 36%,var(--line));
}
.room-frame[data-label-mode="focus"] .room3d-portal:is(:hover,:focus-visible){z-index:2147483647!important}
.room-frame[data-label-mode="focus"] .room3d-portal-dest{
  position:absolute;bottom:calc(100% + 4px);left:0;pointer-events:none;
  width:max-content;max-width:min(12rem,42vw);white-space:normal;overflow-wrap:anywhere;
  padding:4px 8px;background:var(--void);border:1px solid var(--color-state-active);border-radius:6px;
}
.room-frame[data-label-mode="focus"] .room3d-portal.align-end .room3d-portal-dest{left:auto;right:0}
.room-frame[data-label-mode="focus"] .room3d-portal.below .room3d-portal-dest{bottom:auto;top:calc(100% + 4px)}
.room-frame[data-label-mode="focus"] .room3d-portal:not(:hover):not(:focus-visible) .room3d-portal-dest{
  display:none;
}
.room-frame[data-label-mode="clean"] .room3d-entity,
.room-frame[data-label-mode="clean"] .room3d-trace,
.room-frame[data-label-mode="clean"] .room3d-portal,
.room-frame[data-label-mode="clean"] .room3d-agent-label{
  opacity:0;visibility:hidden;pointer-events:none;
}
.room3d-agent-label{
  pointer-events:auto;cursor:pointer;display:inline-flex;align-items:center;gap:5px;
  padding:3px 9px 3px 7px;border:1px solid color-mix(in srgb,var(--line-hot) 64%,var(--line));
  border-radius:999px;background:var(--void);
  box-shadow:0 5px 14px -4px rgb(0 0 0/.84),inset 0 1px 0 color-mix(in srgb,var(--ink) 8%,transparent);
  color:var(--ink);font:600 .68rem/1.15 var(--font-mono);white-space:nowrap;
  transition:border-color .15s var(--ease),box-shadow .15s var(--ease);
}
.room3d-agent-label:focus-visible{outline:2px solid #fff;outline-offset:2px}
.room3d-agent-label:hover,.room3d-agent-label.is-followed{
  border-color:var(--color-state-active);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--color-state-active) 36%,transparent),0 8px 20px -6px rgb(0 0 0/.9);
}
.room3d-dot{
  display:inline-block;width:7px;height:7px;border-radius:50%;flex:0 0 auto;
  box-shadow:0 0 0 1px rgba(7,10,16,.75);
}
.room3d-verb{
  white-space:pre;text-align:left;font:500 .625rem/1.25 var(--font-mono);
  color:var(--ink);padding-left:6px;border-left:1px solid var(--line-hot);
}
.room3d-speech{
  position:relative;pointer-events:none;max-width:14rem;padding:5px 9px;
  border:1px solid color-mix(in srgb,var(--speech-accent,var(--color-state-active)) 56%,var(--line));
  border-left:2.5px solid var(--speech-accent,var(--color-state-active));
  border-radius:9px;background:color-mix(in srgb,var(--void) 92%,var(--panel));backdrop-filter:blur(8px);
  box-shadow:0 10px 26px -6px rgb(0 0 0/.9),inset 0 1px 0 color-mix(in srgb,var(--ink) 8%,transparent);
  color:var(--ink);font:500 .68rem/1.32 var(--font-interface);text-align:left;white-space:normal;
}
.room3d-speech::after{
  content:"";position:absolute;left:50%;bottom:-5px;width:8px;height:8px;margin-left:-4px;
  transform:rotate(45deg);background:color-mix(in srgb,var(--void) 92%,var(--panel));
  border-right:1px solid color-mix(in srgb,var(--speech-accent,var(--color-state-active)) 56%,var(--line));
  border-bottom:1px solid color-mix(in srgb,var(--speech-accent,var(--color-state-active)) 56%,var(--line));
}
.room3d-speech-meta{
  display:block;margin-bottom:2px;color:var(--muted);font:600 .6rem/1.2 var(--font-mono);letter-spacing:.03em;
}
/* Reserve space for Activity so it never covers the followed resident. */
.room-drawer{
  position:static;flex:0 0 21rem;width:21rem;height:100%;z-index:3;
  display:flex;flex-direction:column;
  border-left:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));
  background:color-mix(in srgb,var(--void) 90%,var(--panel));
  box-shadow:inset 1px 0 0 color-mix(in srgb,var(--ink) 5%,transparent);
  overflow:hidden;
}
.room-drawer-inner{
  flex:1;min-height:0;overflow-y:auto;padding:.8rem .9rem;
  display:flex;flex-direction:column;gap:.85rem;
  scrollbar-width:thin;scrollbar-color:var(--line-hot) transparent;
}
.room-drawer-desc{margin:0;color:var(--muted);font:.78rem/1.45 var(--font-body)}
.room-drawer-desc:empty{display:none}
.room-drawer-sec h3{
  margin:0 0 .4rem;color:var(--faint);font:600 .64rem/1.2 var(--font-mono);
  letter-spacing:.12em;text-transform:uppercase;
}
.room-focus-log{padding:.65rem;border-radius:10px;border:1px solid var(--line-hot);background:var(--panel)}
.room-focus-log h3{color:var(--ink);overflow-wrap:anywhere}
.room-focus-log li,.room-focus-log .room-activity-meta span{overflow-wrap:anywhere;min-width:0}
.room-agents-list{display:flex;flex-direction:column;gap:.35rem}
.room-agent-card{
  width:100%;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:.18rem;
  padding:.48rem .65rem;border:1px solid color-mix(in srgb,var(--line) 82%,transparent);
  border-left:2.5px solid var(--agent-accent,var(--line-hot));border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 76%,var(--panel));color:var(--ink);
  font:.74rem/1.3 var(--font-interface);
  transition:border-color .15s var(--ease),background .15s var(--ease);
}
.room-agent-card:hover,.room-agent-card.is-followed{
  border-color:var(--agent-accent,var(--color-state-active));
  background:color-mix(in srgb,var(--panel-2) 66%,var(--void));
}
.room-agent-card-head{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}
.room-agent-card-head strong{font-weight:600;color:var(--ink)}
.room-resident-badge{
  padding:1px 6px;border-radius:999px;
  border:1px solid color-mix(in srgb,var(--color-state-active) 50%,var(--line));
  background:color-mix(in srgb,var(--color-state-active) 12%,var(--void));
  color:var(--color-state-active);font:600 .58rem/1.25 var(--font-mono);letter-spacing:.08em;text-transform:uppercase;
}
.room-verb-tag{
  padding:1px 6px;border-radius:4px;border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));
  background:color-mix(in srgb,var(--void) 82%,var(--panel));
  color:var(--muted);font:600 .6rem/1.25 var(--font-mono);letter-spacing:.04em;
}
.room-agent-card-sub{color:var(--muted);font:.68rem/1.3 var(--font-mono);padding-left:.85rem}
.room-activity-list{
  margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:.4rem;
}
.room-activity-item{
  padding:.48rem .6rem;border:1px solid color-mix(in srgb,var(--line) 80%,transparent);
  border-radius:var(--r-md,8px);background:color-mix(in srgb,var(--void) 78%,var(--panel));
  font:.74rem/1.36 var(--font-interface);color:var(--ink);
}
.room-activity-item.is-speech{
  border-color:color-mix(in srgb,var(--speech-accent,var(--color-state-active)) 44%,var(--line));
  border-left:2.5px solid var(--speech-accent,var(--color-state-active));
  background:color-mix(in srgb,var(--panel) 72%,var(--void));
}
.room-activity-item.is-posture{
  border-style:dashed;color:var(--muted);font-size:.7rem;
}
.room-activity-meta{
  display:flex;flex-wrap:wrap;align-items:center;gap:.3rem .45rem;margin-bottom:.2rem;
  color:var(--muted);font:600 .64rem/1.2 var(--font-mono);
}
.room-activity-speech{margin:.12rem 0 0;color:var(--ink);font:.76rem/1.38 var(--font-body)}
.room-activity-line{margin:0;color:inherit;overflow-wrap:anywhere}
.room-target-chip{
  display:inline-block;padding:1px 5px;border-radius:4px;
  border:1px solid color-mix(in srgb,var(--line-hot) 52%,var(--line));
  color:var(--color-state-social);font:500 .62rem/1.2 var(--font-mono);
}
.room-works-list{display:flex;flex-direction:column;gap:.45rem}
.room-works-entities{display:flex;flex-wrap:wrap;gap:.35rem}
.room-work-chip{
  display:inline-flex;align-items:center;gap:.28rem;padding:.24rem .55rem;
  border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));border-radius:6px;
  background:color-mix(in srgb,var(--void) 82%,var(--panel));
  color:var(--ink);font:500 .68rem/1.2 var(--font-mono);
}
.room-work-chip.is-selected{border-color:var(--color-state-active);color:var(--color-state-active)}
.room-trace-item{
  margin:0;padding:.4rem .58rem;
  border:1px solid color-mix(in srgb,#d9c7a3 32%,var(--line));
  border-left:2px solid color-mix(in srgb,#d9c7a3 72%,var(--color-state-warning));
  border-radius:6px;background:color-mix(in srgb,var(--void) 86%,#231d14);
  color:#e7dcc6;font:.72rem/1.38 var(--font-interface);
}
.room-empty-note{margin:0;color:var(--faint);font:.72rem/1.35 var(--font-mono)}
.room-text-fallback{
  position:absolute;inset:0;z-index:3;overflow-y:auto;padding:1.1rem clamp(.85rem,3vw,2rem) 2rem;
  background:var(--void);color:var(--ink);
}
.room-text-inner{max-width:52rem;margin:0 auto;display:flex;flex-direction:column;gap:1rem}
.room-text-note{margin:0;color:var(--faint);font:.74rem/1.4 var(--font-mono)}
@media(max-width:1099px){
  .room-bar{height:auto;flex-wrap:wrap;padding:.35rem .6rem;gap:.35rem .55rem}
  .room-bar-center{flex:1 1 100%;order:3;flex-wrap:wrap;overflow-x:visible}
  .room-bands,.room-exits{flex-wrap:wrap}
}
@media(max-width:1023px) and (orientation:landscape){
  .room-drawer{flex-basis:min(40%,21rem);width:min(40%,21rem);min-width:0}
  .room3d-help{display:none}
}
@media(max-width:1023px) and (orientation:portrait){
  .room-body{flex-direction:column}
  .room-drawer{flex:0 0 46%;width:100%;height:auto;min-height:0;border-left:0;border-top:1px solid var(--line)}
}
@media(max-width:860px){
  .room-bar{padding:.35rem .5rem;gap:.35rem .45rem}
  .room-bar-left{flex:1 1 auto;min-width:0}
  .room-bar-center{width:100%;justify-content:flex-start}
  .room-bar-right{flex:0 0 auto;justify-content:flex-end}
  .room-place-select{flex:0 1 11.5rem;max-width:12rem;min-width:8.5rem}
  .room3d-help{display:none}
}
@media(min-width:561px) and (max-width:666px) and (orientation:landscape){
  .room-bar-left{flex-basis:14rem}
  .room-place-select{min-width:0}
  .room-bar .btn{padding-inline:.45rem}
  .room-drawer-inner{padding:.5rem}
}
@media(max-width:560px){
  .room-bar-left{width:100%;justify-content:space-between}
  .room-bar-right{width:100%;justify-content:flex-end}
  .room-place-select{flex:1 1 auto;max-width:none;min-width:0}
  .room-stage-ctrls{left:.5rem;right:.5rem;bottom:.5rem;justify-content:center}
  .room-stage-pill{padding:.22rem .48rem;font-size:.62rem}
}
/* Share the portrait command row with the district heading. Keep the full
   follow strip when either resident action is present. */
@media(max-width:560px) and (orientation:portrait){
  .room-bar-right{flex-wrap:wrap;max-width:100%}
  .room-title{max-width:100%;white-space:normal;overflow-wrap:anywhere}
  .room-bar:has(.room-follow-chip[hidden]):has(.room-follow-move[hidden]){
    display:grid;grid-template-columns:minmax(0,1fr) auto;
    grid-template-areas:"place place" "title commands" "bands bands" "exits exits";
    row-gap:.3rem;
  }
  .room-bar-left{grid-area:place}
  .room-bar:has(.room-follow-chip[hidden]):has(.room-follow-move[hidden]) .room-bar-center{display:contents}
  .room-bar-right{grid-area:commands;gap:.15rem}
  .room-bar-right .room-ctrl-btn{padding-inline:.4rem}
  /* Keep both commands on one row. Long identities can use the height
     of their touch target without pushing Activity onto a separate line. */
  .room-bar-right:has(.room-follow-chip:not([hidden])){
    display:grid;grid-template-columns:minmax(0,1fr) auto auto;
  }
  .room-bar-right .room-follow-chip{
    min-width:0;white-space:normal;overflow-wrap:anywhere;text-wrap:balance;
    line-height:1.2;padding-inline:.25rem;
  }
  .room-bar-right .room-follow-move{
    grid-column:1/-1;max-width:100%;white-space:normal;overflow-wrap:anywhere;
  }
  .room-title{grid-area:title}
  .room-bands{grid-area:bands;max-width:100%;padding-bottom:.3rem}
  .room-exits{grid-area:exits}
}
/* M4 Stage Layer Toggles, Follow-Move Chip, Entity Condition Chips & Observatory Panels */
.stage3d-layers{
  position:absolute;top:.6rem;left:.6rem;z-index:3;display:inline-flex;flex-wrap:wrap;
  border:1px solid color-mix(in srgb,var(--line-hot) 56%,var(--line));border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 86%,var(--panel));backdrop-filter:blur(8px);overflow:hidden;
}
@media(max-width:700px){
  .stage3d-layers{top:auto;bottom:.6rem;left:.6rem;right:.6rem;justify-content:space-between}
  .stage3d-help{display:none}
}
.stage3d-layer-btn{
  cursor:pointer;min-height:44px;padding:.3rem .62rem;border:0;background:transparent;
  color:#b6c2cf;font:600 .68rem/1 var(--font-mono);letter-spacing:.04em;white-space:nowrap;
}
.stage3d-layer-btn + .stage3d-layer-btn{border-left:1px solid color-mix(in srgb,var(--line) 78%,transparent)}
.stage3d-layer-btn:hover{color:#f0eae0;background:color-mix(in srgb,var(--panel) 72%,transparent)}
.stage3d-layer-btn[aria-pressed="true"]{color:#3ddcff;background:color-mix(in srgb,#3ddcff 14%,transparent)}
.stage3d-layer-btn:focus-visible{outline:2px solid var(--color-state-active);outline-offset:-2px}
.room-follow-move{
  min-height:44px;padding:.35rem .72rem;white-space:nowrap;flex:0 0 auto;
  border:1px solid #ffb020;border-radius:var(--r-md,8px);
  background:color-mix(in srgb,#ffb020 14%,#0e1114);color:#ffd27a;
  font:600 .73rem/1 var(--font-interface);
}
.room-follow-move:hover,.room-follow-move:focus-visible{
  background:color-mix(in srgb,#ffb020 24%,#0e1114);color:#fff2d6;
}
.room-entity-band{
  display:inline-block;margin-left:.3rem;padding:1px 5px;border-radius:4px;
  font:600 .6rem/1.2 var(--font-mono);text-transform:uppercase;letter-spacing:.04em;
}
.room-entity-band.is-ok{border:1px solid #3c8c6c;color:#8be9c2;background:#10241d}
.room-entity-band.is-degraded{border:1px solid #b57a1c;color:#ffd073;background:#241b0e}
.room-entity-band.is-failed{border:1px solid #b83a27;color:#ff9b8a;background:#2a1210}
.room-entity-band.is-progress{border:1px solid #3a7ca5;color:#8ee4ff;background:#0e202b}
.room-entity-band.is-scar{border:1px solid #7f59c4;color:#d2bcff;background:#1d152b}
.room-entity-band.is-unclaimed{border:1px solid #596978;color:#c2cdd8;background:#161b20}
.room3d-entity.is-failed{border-color:#ff4d2e;color:#ff9b8a}
.room3d-entity.is-degraded{border-color:#ffb020;color:#ffd073}
.room3d-entity.is-scar{border-color:#9b6dff;color:#d2bcff}
.obs-svg-wrap{
  margin:.5rem 0 .25rem;padding:.5rem;border:1px solid var(--line);border-radius:var(--r-md,8px);
  background:#0e1114;
}
.obs-svg-map,.obs-rel-svg{display:block;width:100%;height:auto;max-height:26rem;background:#0e1114;border-radius:6px}
.obs-site-node{cursor:pointer}
.obs-site-node:focus-visible rect{stroke:#3ddcff;stroke-width:2.8}
.obs-svg-legend,.obs-empty{margin:.4rem 0 0;color:#b2beca;font:.72rem/1.4 var(--font-mono)}
.obs-table-wrap{margin:.65rem 0 0;overflow-x:auto}
.obs-table{width:100%;border-collapse:collapse;font:.74rem/1.4 var(--font-mono);color:#e8e4dc}
.obs-table caption{text-align:left;margin:0 0 .35rem;color:#b2beca;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em}
.obs-table th,.obs-table td{padding:.4rem .5rem;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
.obs-table th{color:#b2beca;font-weight:600;background:#161b20}
.obs-table-sub{margin-top:.2rem;color:#b2beca;font-size:.7rem}
.obs-office-list{margin:0;padding-left:1rem}
#watch-institutions-panel{container-type:inline-size;overflow-wrap:anywhere}
.obs-party-picker{width:100%;min-width:0;min-height:44px;color:#ebf2f6;background:#10171d;border:1px solid #476574;border-radius:.4rem;padding:.4rem;font:inherit}
.obs-pact-graph{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.75rem;max-height:26rem;overflow:auto}
.obs-pact{min-width:0;padding:.6rem;background:#10161b;border-top:2px solid var(--pact-color);font:.8rem/1.4 var(--font-body,sans-serif)}
.obs-pact>strong{color:var(--pact-color);letter-spacing:.06em}
.obs-pact-dates{display:block;color:#bdcbd5;font:.72rem/1.5 var(--font-mono)}
.obs-pact-parties{list-style:none;margin:.45rem 0 0;padding:0}
.obs-pact-party{display:grid;grid-template-columns:2rem 5.2rem minmax(0,1fr);min-height:2.5rem;align-items:center}
.obs-pact-party .obs-rel-svg{width:100%;height:100%;align-self:stretch;color:var(--pact-color);background:none}
.obs-party-kind{color:#bccad3;font:.69rem var(--font-mono)}
.obs-table .watch-handle-btn{min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere}
.obs-table tr[hidden]{display:none}
@container (max-width:34rem){
  .obs-table,.obs-table tbody,.obs-table caption,.obs-table tr{display:block}
  .obs-table thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .obs-table tr{padding:.4rem 0;border-top:1px solid var(--line)}
  .obs-table td{display:grid;grid-template-columns:5.4rem minmax(0,1fr);padding:.22rem 0;border:0;align-items:baseline}
  .obs-table td::before{content:attr(data-column);color:#a3b8c5;font-size:.69rem}
  .obs-table td>*{grid-column:2}
  .obs-table .obs-office-list{padding:0;list-style:none}
}

.obs-filter-bar{display:flex;flex-wrap:wrap;gap:.35rem;margin:.35rem 0 .5rem}
.obs-pill{
  cursor:pointer;min-height:44px;padding:.35rem .72rem;border:1px solid var(--line);border-radius:var(--r-md,8px);
  background:#161b20;color:#d8dfe6;font:600 .72rem/1 var(--font-mono);
}
.obs-pill:hover{border-color:#3ddcff;color:#f0eae0}
.obs-pill[aria-pressed="true"]{border-color:#3ddcff;background:#102530;color:#8ee9ff}
.obs-pill-action{border-color:#50687d;color:#c6ff3d}
.obs-scrubber{margin:.4rem 0 .6rem;padding:.55rem .65rem;border:1px solid var(--line);border-radius:var(--r-md,8px);background:#161b20}
.obs-scrubber-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.4rem;margin-bottom:.4rem}
.obs-scrubber-meta{color:#b8c4d0;font:.72rem/1.35 var(--font-mono)}
.obs-return-live{min-height:44px;border-color:#3ddcff;color:#8ee9ff;background:#102530}
.obs-scrubber-ctrls{display:flex;align-items:center;gap:.5rem}
.obs-range{flex:1;min-height:44px;accent-color:#3ddcff}
.obs-replay-card{margin-top:.45rem;padding:.45rem .6rem;border-left:3px solid #ffb020;background:#0e1114;color:#f0eae0;font:.76rem/1.4 var(--font-mono)}
.obs-replay-card{overflow-wrap:anywhere}
.obs-linked-steps{list-style:none;margin:.5rem 0;padding:0 0 0 .7rem;border-left:2px solid #61778b;color:#c0cbd5}
.obs-linked-steps li+li{margin-top:.35rem}
.obs-linked-steps strong{color:#85dcf2}
.obs-selected-event{font:600 .9rem/1.4 var(--font-body, sans-serif)}
.obs-outcome{color:#8de4d0}
.obs-replay-card p{margin:.2rem 0 0}
.obs-replay-facts{color:#b8c4d0;font-size:.72rem}
.obs-timeline-list{margin:0;padding:0;list-style:none;display:grid;gap:.45rem}
.obs-tl-row{padding:.5rem .6rem;border:1px solid var(--line);border-radius:var(--r-md,8px);background:#161b20;color:#e8e4dc;font:.76rem/1.4 var(--font-mono)}
.obs-tl-row.is-major{border-left:3px solid #ffb020}
.obs-tl-row.is-notable{border-left:3px solid #3ddcff}
.obs-tl-row.is-highlight{outline:2px solid #c6ff3d;outline-offset:1px}
.obs-tl-meta{display:flex;flex-wrap:wrap;gap:.35rem .55rem;color:#b8c4d0;font-size:.68rem;margin-bottom:.2rem}
.obs-tier-badge{padding:1px 5px;border-radius:4px;font-weight:700;font-size:.62rem}
.obs-tier-badge.is-major{background:#2d1f0b;color:#ffd073;border:1px solid #b57a1c}
.obs-tier-badge.is-notable{background:#0f2630;color:#8ee9ff;border:1px solid #338da8}
.obs-tier-badge.is-normal{background:#1b222a;color:#c2cdd8;border:1px solid #485869}
.obs-tl-line{margin:0;color:#f0eae0}
.obs-tl-conseq{margin:.2rem 0 0;color:#8ee9ff;font-size:.72rem}
.obs-cause-btn{cursor:pointer;min-height:36px;background:#0e1114;color:#c8d3de}
.obs-cause-btn:hover,.obs-cause-btn:focus-visible{border-color:#3ddcff;color:#f0eae0}
`;
