/** Public WATCH — Lightweight Spectator Upgrade (watch-live/1.0). */

import { leakGuardInlineSource } from "./leak-patterns";
import { LOW_NOISE_KEY, parseLowNoiseFlag } from "./low-noise";
import { watchFollowInlineSource } from "./watch-follow";
import { glyphCatalog, legendHtml } from "./presentation/glyphs";
import { productShell } from "./shell";
import { MAP_PARITY_HOLD_LINE, MAP_PARITY_LINE, watchMapGlInlineSource } from "./watch-map-gl";
import { watchMapInlineSource } from "./watch-map-page";
import { parseWatchMode, watchModeInlineSource, type WatchMode } from "./watch-mode";
import { phosphorInlineScript } from "./watch-phosphor";
import { PREDICT_KEY, predictInlineSource } from "./watch-predict";
import { STAGE_FALLBACK_LINE, STAGE_LOW_NOISE_LINE } from "./watch-stage-model";
import { OBSERVATORY_SRC, ROOM_STAGE_SRC, STAGE_SRC, STAGE_VIEW_CSS, placeSelectHtml, roomOverlayHtml, stageViewHtml } from "./watch-stage-view";
import {
  NOT_PROJECTED_PUBLICLY,
  WITHHELD_LEDE,
  WITHHELD_NONE,
  agentsInPublicSitesCaption,
  namedListLine,
  watchTheaterInlineSource,
} from "./watch-theater";

const EXTRA = `
/* Hallmark · genre: atmospheric · macrostructure: Map-Diagram · design-system: site/design.md */
body:has(.watch-stage) .top{padding:.65rem var(--pad)}
body:has(.watch-stage) .wrap{width:min(88rem,calc(100% - 2*var(--pad)));padding-top:.75rem;padding-bottom:2rem}
.watch-head{margin:0 0 .5rem}
.watch-world-details{grid-column:1 / -1;margin:.15rem 0 0}
.watch-world-details > summary{cursor:pointer;min-height:44px;box-sizing:border-box;padding:.65rem 0;color:var(--muted);font:.78rem/1.3 var(--font-interface)}
.watch-world-details > summary:focus-visible{outline:2px solid var(--color-state-active);outline-offset:2px}
.watch-head h1{
  margin:0 0 .15rem;max-width:none;
  font:550 clamp(1.2rem,2.2vw,1.5rem)/1.1 var(--font-display);
  letter-spacing:.01em;
}
.watch-head .muted{max-width:46rem;margin:.12rem 0 0;color:var(--muted);font:.8rem/1.4 var(--font-body)}
.watch-meta{
  display:flex;flex-wrap:wrap;gap:.35rem .55rem;align-items:center;
  margin-top:.45rem;color:var(--faint);font:var(--text-meta)/1.3 var(--font-mono);
}
.watch-meta .tag{margin:0}
#watch-state[data-redundant="true"]{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden;padding:0;border:0}
.watch-provenance{
  display:inline-flex;align-items:center;padding:.18rem .5rem;border-radius:999px;
  font:700 .66rem/1.2 var(--font-mono);letter-spacing:.09em;text-transform:uppercase;
  border:1px solid #3c8c6c;background:#10241d;color:#8be9c2;
}
.watch-provenance[data-provenance="simulated"]{border-color:#6e52b5;background:#1d152e;color:#d6c2ff}
.watch-provenance[data-provenance="historical"]{border-color:#3a7ca5;background:#0f2430;color:#8ee9ff}
.watch-provenance[data-provenance="paused"]{border-color:#b57a1c;background:#261d0e;color:#ffd27a}
.watch-provenance[data-provenance="unavailable"],.watch-provenance[data-provenance="pending"],.watch-provenance[data-provenance="stale"],.watch-provenance[data-provenance="maintenance"]{border-color:#b57a1c;background:#261d0e;color:#ffd27a}
.watch-provenance[data-provenance="incident"]{border-color:#b83a27;background:#2a1210;color:#ff9b8a}
.watch-age{color:#b6c2cf;font:500 .7rem/1.2 var(--font-mono);white-space:nowrap}
.watch-civ-health{
  display:flex;flex-wrap:wrap;gap:.3rem 1.15rem;align-items:baseline;
  margin:.35rem 0 0;padding:.35rem .6rem;
  border:1px solid var(--line);border-radius:var(--r-md,8px);
  background:#161b20;color:#c8d3de;font:.74rem/1.35 var(--font-mono);
}
.watch-civ-health:empty{display:none}
.watch-civ-health div{display:flex;gap:.38rem;align-items:baseline}
.watch-civ-health dt{color:#a8b5c2;font:600 .62rem/1 var(--font-mono);letter-spacing:.1em;text-transform:uppercase}
.watch-civ-health dd{margin:0;color:#f0eae0;font:600 .74rem/1.2 var(--font-mono)}
.watch-dossier{margin:0}
.watch-dossier > summary{
  cursor:pointer;font:600 .72rem/1.35 var(--font-mono);color:#8ee9ff;
  letter-spacing:.06em;text-transform:uppercase;
}
.watch-dossier-body{margin-top:.35rem;display:grid;gap:.2rem}
.watch-dossier-withheld{margin-top:.25rem;padding-top:.25rem;border-top:1px solid var(--line);color:#b2beca;font-size:.68rem}
.watch-obs-drawer .watch-obs-body{padding:.55rem .75rem .75rem;border-top:1px solid color-mix(in srgb,var(--line) 75%,transparent)}
.watch-feed li.is-cause-target{outline:2px solid #c6ff3d;outline-offset:1px;border-radius:4px}
.watch-state-plate{
  display:flex;flex-wrap:wrap;gap:.3rem 1.25rem;align-items:baseline;
  margin:.4rem 0 0;padding:.35rem 0 0;border-top:1px solid var(--line);
}
.watch-state-plate .k{
  display:inline;margin-right:.4rem;color:var(--faint);font:.62rem/1.2 var(--font-mono);
  letter-spacing:.12em;text-transform:uppercase;
}
.watch-state-plate .v{display:inline;margin:0;color:var(--ink);font:550 .8rem/1.3 var(--font-mono)}
.watch-standing{margin:.65rem 0 0;max-width:36rem}
.watch-standing[hidden]{display:none}
.watch-standing h2{margin:0 0 .3rem;color:var(--faint);font:550 .62rem/1.2 var(--font-mono);letter-spacing:.12em;text-transform:uppercase}
.watch-standing ul{margin:0;padding:0;list-style:none}
.watch-standing li{margin:.12rem 0;color:var(--ink);font:.8rem/1.4 var(--font-mono)}
.now-k{
  margin:0 0 .32rem;color:var(--faint);font:600 .62rem/1.2 var(--font-mono);
  letter-spacing:.14em;text-transform:uppercase;
}
.watch-hero{
  min-height:0;padding:.75rem .9rem;
  border:1px solid color-mix(in srgb,var(--color-state-active) 32%,var(--line));
  border-left:3px solid var(--color-state-active);
  border-radius:var(--r-xl,16px);
  background:color-mix(in srgb,var(--panel) 84%,var(--void));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 7%,transparent),0 18px 40px -26px rgb(0 0 0/.8);
}
.watch-hero.major{
  border-color:color-mix(in srgb,var(--color-state-warning) 55%, var(--line));
  border-left-color:var(--color-state-warning);
  animation:threshold-in 240ms var(--ease) 1 both;
}
@keyframes threshold-in{
  from{box-shadow:inset 0 -2px 0 var(--color-state-warning);background:color-mix(in srgb,var(--color-state-warning) 14%,transparent)}
  to{box-shadow:none;background:transparent}
}
.watch-col h2{margin:0 0 .32rem;font:550 1.02rem/1.2 var(--font-display)}
.watch-col .lede{margin:0 0 .65rem;color:var(--faint);font:.74rem/1.4 var(--font-mono)}
.watch-line{
  display:flex;gap:.45rem;align-items:flex-start;
  margin:0;font:550 clamp(1.02rem,1.9vw,1.28rem)/1.22 var(--font-display);
}
.watch-line .mark{flex:0 0 auto;color:var(--color-state-active);font:550 1.05em var(--font-mono);line-height:1.2}
.watch-hero.major .watch-line .mark{color:var(--color-state-warning)}
.watch-hero .sub{margin:.2rem 0 0;color:var(--muted);font:.74rem/1.35 var(--font-mono)}
.watch-hero .sub:empty{display:none}
.watch-line .mark.flash{animation:mark-flash 400ms var(--ease) 1 both}
@keyframes mark-flash{from{filter:brightness(2.4)}to{filter:none}}
.watch-banner{display:none}
.watch-banner.on{
  display:block;margin:.4rem 0 0;padding:.3rem .5rem;
  border:1px solid color-mix(in srgb,var(--color-state-warning) 55%,var(--line));
  color:var(--color-state-warning);font:550 .74rem/1.4 var(--font-mono);
  letter-spacing:.1em;text-transform:uppercase;
  animation:banner-in 240ms var(--ease) 1 both;
}
@keyframes banner-in{from{opacity:0}to{opacity:1}}
.watch-stage{display:grid;grid-template-columns:minmax(0,2.15fr) minmax(19rem,24rem);gap:.85rem 1.25rem;margin-top:.55rem;align-items:start}
.watch-stage[data-mode="map"]{grid-template-columns:minmax(0,2.15fr) minmax(19rem,24rem);align-items:start}
.watch-col{
  padding:.7rem .85rem .8rem;border:1px solid color-mix(in srgb,var(--line-hot) 45%,var(--line));
  border-radius:var(--r-xl,16px);background:color-mix(in srgb,var(--panel) 80%,var(--void));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 6%,transparent),0 18px 40px -28px rgb(0 0 0/.78);
}
.watch-feed{
  max-height:20rem;overflow-y:auto;padding-right:.3rem;
  scrollbar-width:thin;scrollbar-color:var(--line-hot) transparent;
}
.watch-feed::-webkit-scrollbar{width:6px}
.watch-feed::-webkit-scrollbar-track{background:transparent}
.watch-feed::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--line-hot) 70%,transparent);border-radius:999px}
#watch-live-agents{display:flex;flex-direction:column;gap:.35rem;margin-top:.65rem;padding-top:.55rem;border-top:1px solid color-mix(in srgb,var(--line) 75%,transparent)}
#watch-live-agents:empty{display:none}
.watch-agent-row{
  width:100%;min-height:44px;text-align:left;cursor:pointer;color:var(--ink);overflow-wrap:anywhere;
  display:flex;flex-direction:column;gap:2px;padding:.42rem .62rem;
  border:1px solid color-mix(in srgb,var(--line) 80%,transparent);
  border-left:2px solid color-mix(in srgb,var(--agent-accent,var(--line-hot)) 45%,var(--line));
  border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--void) 76%,var(--panel));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 5%,transparent);
  font:.74rem/1.3 var(--font-interface);
  transition:border-color .15s var(--ease),background .15s var(--ease),box-shadow .15s var(--ease);
}
.watch-agent-row:hover{
  border-color:color-mix(in srgb,var(--agent-accent,var(--color-state-active)) 48%,var(--line));
  border-left-color:var(--agent-accent,var(--color-state-active));
  background:color-mix(in srgb,var(--panel-2) 64%,var(--void));
  box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 8%,transparent),0 6px 16px -10px rgb(0 0 0/.78);
}
.watch-agent-row:focus-visible{outline:2px solid var(--color-state-active);outline-offset:2px}
.watch-agent-row[aria-pressed="true"]{border-color:var(--color-state-active)}
#watch-history-scope{max-width:100%;min-height:44px}
.watch-agent-row strong{display:flex;align-items:center;gap:.42rem;color:var(--ink);font-weight:600;letter-spacing:.01em}
.watch-agent-dot{
  display:inline-block;width:7px;height:7px;border-radius:50%;flex:0 0 auto;
  background:var(--agent-accent,var(--color-state-social));
  box-shadow:0 0 0 1px rgba(7,10,16,.65);
}
.watch-agent-row > span{color:var(--muted);font:.68rem/1.28 var(--font-mono);padding-left:.86rem}
@media(max-width:700px){
  body:has(.watch-head) .top{display:grid;grid-template-columns:1fr auto;gap:0;align-items:center;padding-block:.35rem 0}
  body:has(.watch-head) .runtime{grid-column:2;grid-row:1}
  body:has(.watch-head) .nav{grid-column:1/-1;justify-content:space-between;gap:.4rem;mask-image:none;flex-wrap:wrap}
  body:has(.watch-head) .nav a{font-size:clamp(.63rem,2.9vw,.8rem);letter-spacing:.07em}
  .watch-head .watch-meta{margin-top:.15rem;gap:0 .5rem}
  .watch-head .watch-meta .btn{min-height:44px;padding:.2rem .42rem;font-size:.8rem}
  .watch-head .watch-state-plate{margin:0;padding:.2rem 0;gap:.1rem .75rem;overflow-wrap:anywhere}
  .watch-head .watch-state-plate .v{font-size:.72rem}
  .watch-head .watch-age{flex:1 1 auto}
  .watch-head .watch-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));row-gap:.1rem}
  .watch-head .watch-meta .btn{grid-row:2;min-width:0;padding-inline:.15rem}
  .watch-head .watch-age{grid-column:3;grid-row:1;text-align:right;overflow-wrap:anywhere}
  .watch-head .watch-meta .tag{justify-self:start;max-width:100%;overflow-wrap:anywhere}
  .watch-head .watch-meta #watch-state{grid-column:2;grid-row:1}
  .watch-head .watch-meta #watch-provenance{grid-column:1;grid-row:1}
  @media(max-width:360px){.watch-head .watch-meta .tag{letter-spacing:0;padding-inline:.2rem;font-size:.625rem}}
  .watch-head .watch-civ-health:empty{display:none}
  .watch-now-strip#watch-now-strip{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .6rem;padding:.26rem .5rem;margin:.28rem 0;overflow-wrap:anywhere}
  #watch-now-strip h2{margin:0}
  .watch-map-col .watch-stage-story{gap:.25rem}
  .watch-stage-story .watch-place-bar{min-width:0;max-width:100%;width:100%}
  @media(max-width:360px){
    .watch-stage-story .watch-place-label{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
    .stage3d-layers .stage3d-layer-btn{padding-inline:.24rem;flex:1 0 auto;min-width:44px}
  }
  .watch-stage-story #watch-place-select{flex:1;min-width:0;max-width:100%;min-height:44px}
  .watch-map-col .watch-stage-story-main{flex-basis:100%}
}
.watch-map-col{min-width:0}
.obs-notice:not([hidden]){display:flex;flex-wrap:wrap;gap:.4rem .8rem;align-items:center;justify-content:space-between;padding:.5rem .75rem;margin:.5rem 0;background:#211c16;border-left:3px solid #e4a354;color:#ffe2b5;font:.82rem/1.45 var(--font-mono)}
.obs-notice span{flex:1 1 15rem}
.obs-evidence summary,.watch-map-col .watch-obs-drawer>summary{min-height:44px;cursor:pointer;line-height:1.5;padding-block:.75rem;box-sizing:border-box}
.obs-evidence p{margin:.4rem 0;overflow-wrap:anywhere;font:.82rem/1.5 var(--font-mono)}
.obs-tl-meta .obs-inspect{min-height:44px;padding:.3rem .6rem;font-size:.78rem}
.watch-obs-body .obs-range{min-width:0;width:100%}
.watch-obs-body .obs-scrubber-ctrls{flex-wrap:wrap}
@media(max-width:480px){
  .watch-obs-body .obs-range{order:-1;flex-basis:100%}
  .watch-obs-body .obs-scrubber-ctrls{justify-content:space-between}
}
.watch-stage-story{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.45rem .85rem;margin:0 0 .5rem}
.watch-stage-story-main{min-width:0;flex:1 1 16rem}
.watch-stage-line{
  margin:0;color:var(--ink);font:550 clamp(1.02rem,1.7vw,1.3rem)/1.2 var(--font-display);
}
.watch-stage-honest{margin:.16rem 0 0;color:var(--faint);font:.72rem/1.35 var(--font-mono)}
.watch-stage[data-mode="3d"] #watch-stage-places{margin-top:0;padding-top:.45rem;border-top:0}
.watch-side{display:grid;align-content:start;gap:.85rem;min-width:0}
@media(min-width:1024px){
  .watch-head{
    display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;
    gap:.22rem 1rem;margin:0 0 .35rem;
  }
  .watch-head h1{grid-column:1;grid-row:1;margin:0;white-space:nowrap}
  .watch-head .watch-meta{grid-column:2;grid-row:1;margin:0;justify-content:flex-end}
  .watch-head .watch-meta .btn{min-height:2rem;padding:.26rem .58rem;font-size:.76rem}
  .watch-head .muted{grid-column:1 / -1;grid-row:2;margin:0;max-width:none;white-space:normal;overflow:visible}
  .watch-head .watch-state-plate{grid-column:1 / -1;grid-row:3;margin:.12rem 0 0;padding:.28rem 0 0}
  .watch-head .watch-civ-health{grid-column:1 / -1;grid-row:4}
  .watch-head .watch-standing{
    grid-column:1 / -1;grid-row:5;display:flex;flex-wrap:wrap;align-items:baseline;
    gap:.15rem .75rem;max-width:none;margin:.18rem 0 0;
  }
  .watch-head .watch-standing h2{margin:0;flex:0 0 auto}
  .watch-head .watch-standing ul{display:flex;flex-wrap:wrap;gap:.1rem .75rem}
  .watch-head .watch-standing li{margin:0;font-size:.74rem;line-height:1.35;color:var(--muted)}
  .watch-head .watch-standing li+li::before{content:"·";margin-right:.75rem;color:var(--faint)}
  .watch-stage-story{display:flex;align-items:center;justify-content:space-between;gap:.45rem 1rem;margin:0 0 .45rem}
  .watch-stage-line{font-size:clamp(.98rem,1.32vw,1.16rem)}
  .watch-stage-honest{margin:.12rem 0 0;white-space:nowrap}
}
@media(max-width:860px){
  .watch-stage{grid-template-columns:1fr;gap:1.25rem}
  .watch-stage[data-mode="map"]{grid-template-columns:1fr}
  body:has(.watch-stage[data-mode="map"]) .wrap{width:min(var(--max),calc(100% - 2*var(--pad)))}
  #watch-here-open{display:block;width:100%;min-height:44px;margin:.65rem 0 0}
  .watch-here-head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin:0 0 .65rem}
  .watch-here-head strong{font:500 .78rem/1.3 var(--font-interface,var(--font-mono));letter-spacing:.06em;text-transform:uppercase}
  #watch-here-close{min-height:44px;min-width:44px}
  .watch-here-backdrop{display:none;position:fixed;inset:0;z-index:5;background:rgba(8,10,12,.5)}
  .watch-here-backdrop.is-open{display:block}
  #watch-here-sheet{
    position:fixed;left:0;right:0;bottom:0;z-index:6;margin:0;
    height:min(78dvh,36rem);max-height:78dvh;overflow:auto;
    padding:.85rem 1rem 1.25rem;border-top:1px solid var(--line);
    background:var(--color-surface-raised,#161B20);
    transform:translateY(110%);visibility:hidden;pointer-events:none;
    transition:transform 180ms var(--ease),visibility 0s linear 180ms;
  }
  #watch-here-sheet.is-open{transform:none;visibility:visible;pointer-events:auto;transition:transform 180ms var(--ease)}
}
@media(min-width:861px){
  #watch-here-open,.watch-here-head,.watch-here-backdrop{display:none}
}
@media(prefers-reduced-motion:reduce){
  #watch-here-sheet{transition:opacity 150ms var(--ease);transform:none}
  #watch-here-sheet:not(.is-open){opacity:0}
  #watch-here-sheet.is-open{opacity:1}
}
.watch-phos{
  margin:.5rem 0 0;padding:.5rem 0 0;border-top:1px solid var(--line);background:transparent;
}
.watch-graph{margin:0;padding:0;list-style:none;display:grid;gap:.35rem;min-height:11rem}
.watch-site{padding:.45rem .35rem .55rem;border-bottom:1px solid var(--line);border-radius:var(--r);font:500 .86rem/1.45 var(--font-mono);transition:background .15s var(--ease),border-color .15s var(--ease)}
.watch-site:hover{background:color-mix(in srgb,var(--panel-2) 52%,var(--void));border-bottom-color:color-mix(in srgb,var(--color-state-active) 38%,var(--line))}
.watch-site.active{color:var(--ink)}
.watch-site.picked{border-color:var(--color-state-active);color:var(--color-state-active)}
.watch-site-row{display:flex;flex-wrap:wrap;gap:.35rem .55rem;align-items:center}
.watch-site-name{color:var(--ink)}
.watch-site summary{
  cursor:pointer;list-style:none;margin-top:.2rem;
  color:var(--faint);font:.7rem/1.3 var(--font-mono);
}
.watch-site summary::-webkit-details-marker{display:none}
.watch-site summary:focus-visible{outline:2px solid var(--color-state-active);outline-offset:3px}
.watch-mark{color:var(--color-state-active)}
.watch-count{display:inline-flex;align-items:center;gap:.2rem;color:var(--muted)}
.watch-exits{display:flex;flex-wrap:wrap;gap:.25rem .7rem;margin:.2rem 0 0;color:var(--faint);font:.78rem/1.4 var(--font-mono)}
.watch-exit{display:inline-flex;align-items:center;gap:.2rem}
.watch-inspect{margin:.45rem 0 .15rem;color:var(--ink);font:.78rem/1.45 var(--font-mono)}
.watch-inspect p{margin:.2rem 0;display:flex;flex-wrap:wrap;gap:.3rem .55rem;align-items:center}
.watch-ents{display:flex;flex-wrap:wrap;gap:.35rem .65rem;align-items:center}
.watch-pre{
  margin:.7rem 0 0;padding:0;border:0;background:transparent;
  color:var(--faint);font:.72rem/1.45 var(--font-mono);white-space:pre;overflow:auto;
}
@media(max-width:860px){.watch-pre{display:none}}
.watch-feed{display:grid;gap:.35rem;margin:0;padding:0;list-style:none;min-height:13rem}
.watch-feed li{
  display:grid;grid-template-columns:.9rem 1.1rem 1fr;gap:.1rem .45rem;align-items:start;
  padding:.4rem 0;border-bottom:1px solid var(--line);
  color:var(--ink);font:.86rem/1.4 var(--font-mono);
}
.watch-feed li .glyph{width:.9rem;height:.9rem;margin-right:0}
/* Older rows dim by text colour, not opacity: opacity took facts to 4.1:1 and meta to 3.3:1. */
.watch-feed li.quiet .line{color:var(--muted)}
.watch-feed li.quiet .facts{color:var(--faint)}
.watch-feed .mark{color:var(--faint);text-align:center}
.watch-feed li.notable .mark{color:var(--color-state-active);font-weight:550}
.watch-feed li.notable .line{color:var(--ink);font-weight:550}
.watch-feed li.major .mark{color:var(--color-state-warning);font-weight:700}
.watch-feed li.major .line{color:var(--ink);font-weight:650}
.watch-feed li.fresh{animation:feed-settle 900ms var(--ease) 1 both}
@keyframes feed-settle{
  from{background:color-mix(in srgb,var(--color-state-active) 12%,transparent)}
  to{background:transparent}
}
.watch-feed .line{overflow-wrap:anywhere}
.watch-feed .line{display:block}
.watch-feed .sr{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.watch-feed .facts{display:block;margin-top:.2rem;color:var(--muted);font:.74rem/1.4 var(--font-mono)}
.watch-feed .watch-cause{
  display:inline-block;margin-top:.22rem;padding:.12rem .42rem;
  border:1px solid var(--line-hot);border-radius:var(--r);
  color:var(--muted);font:.7rem/1.35 var(--font-mono);overflow-wrap:anywhere;
}
.watch-feed .meta{display:block;margin-top:.12rem;color:var(--faint);font:.7rem}
.watch-history-bar{display:flex;flex-wrap:wrap;gap:.45rem .65rem;align-items:center;margin:.55rem 0 .25rem}
.watch-history-bar .btn{min-height:2.2rem;padding:.35rem .7rem;font-size:.76rem}
.watch-history-status{color:var(--faint);font:.72rem/1.4 var(--font-mono)}
.watch-orgs{margin:.75rem 0 0;padding:.6rem 0 0;border-top:1px solid var(--line)}
.watch-orgs-list{display:grid;gap:.4rem;margin:.35rem 0 0;padding:0;list-style:none}
.watch-orgs-list li.watch-org-row{
  padding:.45rem .55rem;border:1px solid var(--line);border-radius:var(--r);background:var(--panel);
}
.watch-org-head{display:flex;flex-wrap:wrap;gap:.35rem .65rem;align-items:baseline;justify-content:space-between}
.watch-org-name{color:var(--ink);font:600 .82rem/1.35 var(--font-body)}
.watch-org-counts{color:var(--faint);font:.7rem/1.35 var(--font-mono)}
.watch-org-notice{margin:.22rem 0 0;color:var(--muted);font:.74rem/1.4 var(--font-mono);overflow-wrap:anywhere}
.watch-empty{
  display:block;color:var(--muted);font:var(--text-body)/1.45 var(--font-mono);
  padding:.75rem .7rem;border-left:2px solid var(--line);background:var(--panel);
}
.watch-feed li.watch-empty{display:block;grid-column:1 / -1;border-bottom:0}
.watch-foot-meta{margin:1.35rem 0 0;padding-top:.85rem;border-top:1px solid var(--line)}
.watch-note{margin:.45rem 0 0;color:var(--faint);font:.72rem/1.45 var(--font-mono)}
.watch-stage{position:relative}
.watch-col{position:relative;z-index:1}
@media(prefers-reduced-motion:reduce){
  .watch-feed li,.watch-hero,.watch-hero.major,.watch-line .mark.flash,.watch-banner.on{
    transition:none!important;animation:none!important;
  }
}
body.is-low-noise .watch-phos,body.is-low-noise .glyph{display:none!important}
body.is-low-noise #watch-low-noise{display:block}
#watch-low-noise{
  display:none;margin:.85rem 0 0;white-space:pre-wrap;
  color:var(--ink);font:400 .92rem/1.45 var(--font-mono);
}
.watch-phos[hidden]{display:none}
.watch-phos-bar{
  display:flex;flex-wrap:wrap;gap:.35rem .55rem;align-items:center;
  margin:0 0 .4rem;color:var(--faint);font:.75rem/1.2 var(--font-body);
}
.watch-phos-key{
  margin:.3rem 0 .15rem;color:var(--faint);font:.68rem/1.6 var(--font-mono);
  max-width:36rem;
}
.watch-phos-key .km{color:var(--color-state-active)}
.watch-phos-key .km.major{color:var(--color-state-warning)}
.watch-phos-bar .btn{padding:.15rem .45rem;font-size:.62rem}
.watch-phos-bar .btn[aria-pressed="true"]{border-color:var(--color-state-active);color:var(--color-state-active)}
.watch-phosphor{
  display:block;width:100%;max-width:36rem;height:auto;aspect-ratio:16/9;
  background:var(--void);image-rendering:pixelated;image-rendering:crisp-edges;
  border:1px solid var(--line-hot);cursor:pointer;
}
.watch-now-strip{
  margin:.35rem 0 0;padding:.35rem .65rem;
  border:1px solid color-mix(in srgb,var(--line) 85%,transparent);border-radius:var(--r-md,8px);
  background:color-mix(in srgb,var(--panel) 62%,var(--void));max-width:none;
}
.watch-now-strip h2{
  margin:0 0 .12rem;color:var(--muted);font:600 .66rem/1.2 var(--font-mono);
  letter-spacing:.14em;text-transform:uppercase;
}
.watch-now-strip p{margin:.06rem 0;color:var(--ink);font:.75rem/1.35 var(--font-mono)}
.watch-now-caption{color:var(--faint)!important;font:.72rem/1.35 var(--font-mono)!important}
@media(min-width:1024px){
  .watch-now-strip{display:flex;flex-wrap:wrap;align-items:baseline;gap:.16rem 1rem;padding:.3rem .7rem}
  .watch-now-strip h2{margin:0;flex:0 0 auto;color:var(--color-state-active)}
  .watch-now-strip p{margin:0;font-size:.72rem}
  .watch-now-caption{margin-left:auto!important;flex:0 0 auto}
}
.watch-hero-fact,.watch-conseq{display:block;margin:.12rem 0 0;color:var(--ink);font:.74rem/1.3 var(--font-mono)}
.watch-hero-fact .k,.watch-conseq .k{
  display:inline-block;min-width:6.4rem;margin-right:.35rem;
  color:var(--faint);font:.62rem/1.3 var(--font-mono);letter-spacing:.1em;text-transform:uppercase;
}
.watch-hero-fact .v{color:var(--ink)}
.watch-conseq .v{color:var(--color-state-active);font-weight:550}
.watch-withheld{
  margin:.85rem 0 0;padding:.45rem 0 .15rem .75rem;
  border-left:2px solid var(--color-state-unknown);
  background:color-mix(in srgb,var(--color-state-unknown) 7%,transparent);
}
.watch-withheld h2{
  margin:0 0 .35rem;color:var(--color-state-unknown);font:550 var(--text-meta)/1.2 var(--font-mono);
  letter-spacing:.12em;text-transform:uppercase;
}
.watch-withheld ul{margin:0;padding:0;list-style:none}
.watch-withheld li{margin:.15rem 0;color:var(--ink);font:var(--text-body)/1.45 var(--font-mono)}
.watch-follow-bar{display:flex;flex-wrap:wrap;gap:.3rem .45rem;align-items:center;margin:.4rem 0 0}
.watch-follow-bar .btn{
  min-height:2rem;padding:.35rem .7rem;font-size:var(--text-kicker);
  border-color:var(--line);background:var(--panel);
}
.watch-follow-bar .btn:hover{border-color:var(--color-state-active);color:var(--color-state-active)}
.watch-following{
  display:inline-flex;align-items:center;gap:.4rem;
  color:var(--color-state-active);font:550 var(--text-kicker)/1.3 var(--font-mono);
  letter-spacing:.1em;text-transform:uppercase;
}
.watch-following::before{
  content:"";width:.42rem;height:.42rem;border-radius:50%;background:var(--color-state-active);
}
.watch-summary{
  margin:.4rem 0 0;padding:.35rem .5rem;border:1px solid var(--line);
  color:var(--ink);font:.74rem/1.4 var(--font-mono);max-width:none;
}
.watch-summary .k{color:var(--faint);font-size:.62rem;letter-spacing:.12em;text-transform:uppercase;margin-right:.45rem}
.watch-summary p{margin:.1rem 0}
.watch-feed li.follow-hit{box-shadow:inset 2px 0 0 var(--color-state-active)}
.watch-site.followed{border-color:var(--color-state-active)}
.watch-site.followed .watch-site-name{color:var(--color-state-active)}
.watch-follow-tag{color:var(--color-state-active);font:550 .62rem/1.2 var(--font-mono);letter-spacing:.1em;text-transform:uppercase}
.watch-handle-btn{
  background:none;border:0;padding:0;cursor:pointer;
  color:inherit;font:inherit;text-decoration:underline;text-underline-offset:2px;text-decoration-color:var(--faint);
}
.watch-handle-btn:hover,.watch-handle-btn:focus-visible{color:var(--color-state-active)}
.watch-handle-btn:focus-visible{outline:2px solid var(--color-state-active);outline-offset:2px}
.watch-modes{
  display:inline-flex;flex-wrap:wrap;gap:0;align-items:stretch;
  border:1px solid var(--line);border-radius:var(--r);background:var(--void);padding:2px;
}
.watch-modes .btn,.watch-modes .btn.quiet{
  min-height:2rem;padding:.3rem .7rem;border:0;border-radius:1px;background:transparent;
  letter-spacing:.1em;font:600 var(--text-kicker)/1 var(--font-interface);
}
.watch-modes .btn.quiet:hover{color:var(--ink);background:var(--panel);border-color:transparent}
.watch-modes .btn[aria-pressed="true"],.watch-modes .btn.quiet[aria-pressed="true"]{
  background:var(--color-state-active);color:var(--color-text-inverse);border-color:transparent;
}
.watch-predict{margin:.7rem 0 0;padding:.5rem 0 .15rem;border-top:1px solid var(--line)}
.watch-predict summary{
  cursor:pointer;color:var(--faint);font:550 .68rem/1.3 var(--font-mono);
  letter-spacing:.12em;text-transform:uppercase;
}
.watch-predict summary::-webkit-details-marker{display:none}
.watch-predict summary:focus-visible{outline:2px solid var(--color-state-active);outline-offset:3px}
.watch-predict .lede{margin:.35rem 0;color:var(--faint);font:.72rem/1.4 var(--font-mono)}
.watch-predict label{display:block;margin:.3rem 0;color:var(--ink);font:.78rem/1.4 var(--font-mono)}
.watch-predict select{
  margin:.2rem .35rem .2rem 0;max-width:11rem;background:var(--void);color:var(--ink);
  border:1px solid var(--line);font:.78rem/1.3 var(--font-mono);
}
.watch-predict .btn{min-height:1.8rem;padding:.25rem .6rem;font-size:var(--text-kicker)}
.watch-predict p{margin:.25rem 0;color:var(--muted);font:.74rem/1.4 var(--font-mono)}
#watch-predict-body[hidden]{display:none}
${STAGE_VIEW_CSS}
`;

// Only collapse indistinguishable public monuments. Keep the source snapshot
// and original labels intact for selection, activity matching and replay.
export function displayWorks(entities: Record<string, unknown>[]) {
  const seen = new Map<string, Record<string, unknown>>();
  const result: Record<string, unknown>[] = [];
  for (const entity of entities) {
    if (entity?.entity_type !== "MONUMENT" || !entity.label) {
      result.push(entity);
      continue;
    }
    const key = JSON.stringify(entity);
    const prior = seen.get(key);
    if (prior) {
      prior.displayCount = Number(prior.displayCount || 1) + 1;
    } else {
      const copy = { ...entity };
      seen.set(key, copy);
      result.push(copy);
    }
  }
  return result;
}

export function watchHtml(opts?: { mode?: string }): string {
  const mode: WatchMode = parseWatchMode(opts?.mode ? "?mode=" + opts.mode : "", "", "");
  const body = `
  <header class="watch-head">
    <h1>The Chamber</h1>
    <p class="muted">Watch the agents play. Humans watch.</p>
    <div class="watch-meta">
      <span class="tag watch-provenance" id="watch-provenance" data-provenance="pending">WAITING</span>
      <span class="tag" id="watch-state" aria-live="polite">connecting</span>
      <span class="watch-age" id="watch-age"></span>
      <span id="watch-fresh" class="sr">freshness —</span>
      <span id="watch-updated" class="sr">waiting</span>
      <button type="button" class="btn quiet" id="watch-refresh">Refresh</button>
      <button type="button" class="btn quiet" id="watch-pause" aria-pressed="false">Pause</button>
      <button type="button" class="btn quiet" id="watch-low-noise-btn" aria-pressed="false">Low noise</button>
    </div>
  </header>

  <section class="watch-now-strip" id="watch-now-strip" aria-labelledby="watch-now-strip-label">
    <h2 id="watch-now-strip-label">Public now</h2>
    <p id="watch-now-actors">${namedListLine("Actors", [])}</p>
    <p id="watch-now-sites">${namedListLine("Sites", [])}</p>
    <p class="watch-now-caption" id="watch-players">${agentsInPublicSitesCaption(0)}</p>
  </section>

  <section class="watch-stage" data-mode="${mode}">
    <section class="watch-col watch-map-col" aria-label="Center stage">
      <div class="watch-stage-story" id="watch-stage-story">
        <div class="watch-stage-story-main">
          <p class="watch-stage-line" id="watch-stage-line">Connecting…</p>
          <p class="watch-stage-honest">A public sketch — not the world.</p>
        </div>
        ${placeSelectHtml()}
      </div>
      <div id="watch-replay-notice" class="obs-notice" hidden>
        <span id="watch-replay-caption"></span>
        <button type="button" class="btn quiet" id="watch-return">Resume updates</button>
      </div>
      ${stageViewHtml()}
    <details class="watch-world-details"${mode === "text" ? " open" : ""}>
    <summary>World details &amp; civilization health</summary>
    <div class="watch-state-plate" role="group" aria-label="World">
      <div><span class="k">World</span><span class="v" id="watch-world">—</span></div>
      <div><span class="k">Cycle</span><span class="v" id="watch-cycle">—</span></div>
      <div><span class="k">Sequence</span><span class="v" id="watch-seq">—</span></div>
    </div>
    <dl class="watch-civ-health" id="watch-civ-health" aria-label="Civilization health"></dl>
    <section class="watch-standing" id="watch-standing" aria-labelledby="watch-standing-label" hidden>
      <h2 id="watch-standing-label">Public</h2>
      <ul id="watch-standing-list"></ul>
    </section>
    </details>
      <div id="watch-inspection-error" class="obs-notice" role="status" hidden>
        <span>Inspection tools could not load. Places and recent public events remain available.</span>
        <button type="button" class="btn quiet" id="watch-retry-tools">Retry</button>
      </div>
      <details class="watch-places-drawer" id="watch-places-drawer"${mode === "text" ? " open" : ""}>
        <summary>All places (text index)</summary>
        <div id="watch-stage-places">
        <h2 id="watch-graph-label">Places</h2>
        <p class="lede">Public sites. Glyphs mark rooms, Players, exits, and visible works.</p>
        <pre class="watch-pre" id="watch-pre" aria-hidden="true" hidden></pre>
        <nav aria-label="Public sites">
          <ul class="watch-graph" id="watch-map"></ul>
        </nav>
        </div>
      </details>
      <details class="watch-places-drawer watch-obs-drawer" id="watch-institutions-drawer">
        <summary>Institutions &amp; agreements graph</summary>
        <div id="watch-institutions-panel" class="watch-obs-body">
          <p class="obs-empty">Open to load public institutions and diplomatic agreements.</p>
        </div>
      </details>
      <details class="watch-places-drawer watch-obs-drawer" id="watch-timeline-drawer">
        <summary>Consequential history timeline &amp; replay</summary>
        <div id="watch-timeline-panel" class="watch-obs-body">
          <p class="obs-empty">Open to inspect consequential public history and historical replay.</p>
        </div>
      </details>
    </section>
    <aside class="watch-side" aria-label="Current and recent public activity">
      <article class="watch-hero" id="watch-hero">
        <p class="now-k">Now</p>
        <h2 class="watch-line"><span class="mark" id="watch-mark">&gt;</span><span id="watch-headline" aria-live="polite">Connecting…</span></h2>
        <p class="sub" id="watch-copy"></p>
        <p class="watch-hero-fact" id="watch-hero-who"><span class="k">Who</span> <span class="v">${NOT_PROJECTED_PUBLICLY}</span></p>
        <p class="watch-hero-fact" id="watch-hero-where"><span class="k">Where</span> <span class="v">${NOT_PROJECTED_PUBLICLY}</span></p>
        <p class="watch-conseq" id="watch-conseq"><span class="k">Consequence</span> <span class="v">${NOT_PROJECTED_PUBLICLY}</span></p>
        <div class="watch-banner" id="watch-banner" hidden></div>
        <div class="watch-follow-bar" id="watch-follow-bar">
          <span class="watch-following" id="watch-following" hidden></span>
          <button type="button" class="btn quiet" id="watch-follow-actor" hidden aria-label="Follow this actor"></button>
          <button type="button" class="btn quiet" id="watch-follow-site" hidden aria-label="Follow this site"></button>
          <button type="button" class="btn quiet" id="watch-follow-clear" hidden>Clear follow</button>
        </div>
        <section id="watch-live-agents" aria-label="Active agents"></section>
        <div class="watch-summary" id="watch-summary" hidden></div>
        <pre id="watch-low-noise" hidden></pre>
      </article>
      <section class="watch-col" id="watch-here-sheet" aria-labelledby="watch-feed-label">
        <div class="watch-here-head">
          <strong>Recently</strong>
          <button class="btn quiet" id="watch-here-close" type="button" aria-label="Close">×</button>
        </div>
        <h2 id="watch-feed-label">Recently</h2>
        <p class="lede">Public movement and change. Private LOOK and MESSAGE stay off this window.</p>
        <ol class="watch-feed" id="watch-feed"></ol>
        <div class="watch-history-bar">
          <button type="button" class="btn quiet" id="watch-load-history" aria-label="Load earlier public history" disabled>Load earlier public history</button>
          <span class="watch-history-status" id="watch-history-status" aria-live="polite"></span>
        </div>
        <details id="watch-public-recent" aria-live="off">
          <summary id="watch-public-recent-summary">Recent public events</summary>
          <p class="lede">Bounded public projection, not world truth or complete history.</p>
          <label for="watch-history-scope">Public deeds</label>
          <select id="watch-history-scope"><option value="all">All inhabitants</option><option value="followed">Followed inhabitant</option></select>
          <p id="watch-public-recent-status" role="status">Public events unavailable.</p>
          <ol class="watch-feed" id="watch-public-recent-list"></ol>
        </details>
        <details id="watch-predict" class="watch-predict">
          <summary>Guess the next site</summary>
          <p class="lede">Just for fun, off by default. Your guesses and score stay in this browser; nothing is sent anywhere and agents never see them.</p>
          <label><input type="checkbox" id="watch-predict-on"> Play along</label>
          <div id="watch-predict-body" hidden>
            <label for="watch-predict-site">Next public event at</label>
            <select id="watch-predict-site"></select>
            <button type="button" class="btn quiet" id="watch-predict-go">Guess</button>
            <p id="watch-predict-status" aria-live="polite"></p>
            <p id="watch-predict-score"></p>
            <button type="button" class="btn quiet" id="watch-predict-clear">Clear score</button>
          </div>
        </details>
        <section class="watch-orgs" id="watch-orgs" aria-labelledby="watch-orgs-label">
          <h2 id="watch-orgs-label">Organizations</h2>
          <p class="lede">Active public organizations. Private channels and treasuries stay off this window.</p>
          <ul class="watch-orgs-list" id="watch-orgs-list"><li class="watch-empty">No active public organizations yet.</li></ul>
        </section>
        <section class="watch-withheld" id="watch-withheld" aria-labelledby="watch-withheld-label">
          <h2 id="watch-withheld-label">Withheld</h2>
          <p class="lede">${WITHHELD_LEDE}</p>
          <ul id="watch-withheld-list"><li>${WITHHELD_NONE}</li></ul>
        </section>
      </section>
    </aside>
  </section>
  <button class="btn quiet" id="watch-here-open" type="button" aria-expanded="false" aria-controls="watch-here-sheet">Here</button>
  <div class="watch-here-backdrop" id="watch-here-backdrop" hidden></div>
  ${roomOverlayHtml()}

  <div class="watch-foot-meta">
    ${legendHtml()}
    <p class="watch-note">This window is a projection, not the world.</p>
  </div>

  <script>
  (() => {
    const POLL_MS = 10000;
    const TIER_RANK = { NORMAL: 1, NOTABLE: 2, MAJOR: 3 };
    const GLYPHS = ${JSON.stringify(glyphCatalog())};
    const state = { paused: false, busy: false, held: null, majorLeft: 0, reduce: false, sock: null, focusRoomId: "", last: null, prevTopSeq: 0, headKey: "", follow: null, mode: "3d", mapBusy: false, mapLast: null, mapCoords: [], mapCamId: "", mapFollowId: "", mapLastFetchedAt: 0, mapLastSeq: -1, mapLastPresence: "", wsBackoffMs: 1000, wsReconnectTimer: 0, activePlaceId: "", pendingPlaceSlug: "", roomFollowHandle: "", roomDrawerOpen: true, roomSelectedEntity: "", roomLabelMode: "focus", roomCameraPreset: 1, roomPrevFocus: null, roomRenderSig: "", stageLayers: { activity: true, flows: true, bands: true, labels: true }, replaySeq: null, replayRoomId: "", timelineFilter: "all", timelineHighlightSeq: null, historyEvents: [], historyBeforeSeq: null, historyHasMore: true, historyLoading: false, historyWorldId: "" };
    const $ = id => document.getElementById(id);

    try {
      state.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) { state.reduce = false; }
    const LOW_NOISE_KEY = ${JSON.stringify(LOW_NOISE_KEY)};
    const parseLowNoiseFlag = ${parseLowNoiseFlag.toString()};
    function syncPlacesDrawer() {
      const drawer = $("watch-places-drawer");
      if (!drawer) return;
      const expand = document.body.classList.contains("is-low-noise") || state.mode === "text" || (typeof stage3d !== "undefined" && stage3d.failed);
      drawer.open = !!expand;
    }
    function applyLowNoise(on) {
      document.body.classList.toggle("is-low-noise", !!on);
      const btn = $("watch-low-noise-btn");
      if (btn) btn.setAttribute("aria-pressed", on ? "true" : "false");
      const ln = $("watch-low-noise");
      if (ln) ln.hidden = !on;
      try { localStorage.setItem(LOW_NOISE_KEY, on ? "1" : "0"); } catch (e) {}
      // D2: Low noise unmounts the 3D stage; the text map carries the page.
      // Repaint now so the cartogram replaces the stage without waiting for a poll.
      // At boot this runs before the stage code initializes; mode apply handles it then.
      if (state.stageReady) {
        syncPlacesDrawer();
        if (state.activePlaceId) {
          if (on) disposeRoomStage();
          else tryRoomStage();
          renderRoomOverlay();
        }
      }
      if (state.mode === "3d" && state.stageReady) {
        tryStage();
        if (state.last) render(state.last);
      }
    }
    (function bootLowNoise() {
      let stored = null;
      try { stored = localStorage.getItem(LOW_NOISE_KEY); } catch (e) {}
      applyLowNoise(parseLowNoiseFlag(stored, location.search || "", state.reduce));
      const btn = $("watch-low-noise-btn");
      if (btn) btn.addEventListener("click", () => applyLowNoise(!document.body.classList.contains("is-low-noise")));
    })();

    // D6 item 9 — local predictions. Optional, off by default, spectator-only:
    // guesses and score stay in this browser and never leave it (RFC-0120).
    const PREDICT_KEY = ${JSON.stringify(PREDICT_KEY)};
    ${predictInlineSource()}
    let predict = parsePredictState(null);
    try { predict = parsePredictState(localStorage.getItem(PREDICT_KEY)); } catch (e) { predict = parsePredictState(null); }
    let predictNote = null;
    function savePredict() {
      try { localStorage.setItem(PREDICT_KEY, JSON.stringify(predict)); } catch (e) {}
    }
    function publicPredictRoomIds(data) {
      const rooms = data && Array.isArray(data.rooms) ? data.rooms : [];
      const ids = [];
      for (let i = 0; i < rooms.length; i++) {
        const r = rooms[i];
        if (r && typeof r.room_id === "string" && r.room_id) ids.push(r.room_id);
      }
      return ids;
    }
    function latestPublicSequence(data) {
      let max = 0;
      if (data && typeof data.sequence === "number" && isFinite(data.sequence) && data.sequence > max) max = data.sequence;
      const events = data && Array.isArray(data.recent_events) ? data.recent_events : [];
      for (let i = 0; i < events.length; i++) {
        const seq = Number(events[i] && events[i].sequence);
        if (isFinite(seq) && seq > max) max = seq;
      }
      return max;
    }
    function renderPredict(data) {
      const body = $("watch-predict-body");
      const sel = $("watch-predict-site");
      const status = $("watch-predict-status");
      const score = $("watch-predict-score");
      if (!body || !sel || !status || !score) return;
      body.hidden = predict.on !== true;
      const rooms = data && Array.isArray(data.rooms) ? data.rooms : [];
      const prevSelected = String(sel.value || "");
      sel.replaceChildren();
      let hasPrev = false;
      let hasGuess = false;
      for (let i = 0; i < rooms.length; i++) {
        const r = rooms[i];
        if (!r || !r.room_id || !r.name) continue;
        const opt = document.createElement("option");
        const val = String(r.room_id);
        opt.value = val;
        opt.textContent = String(r.name);
        sel.append(opt);
        if (val === prevSelected) hasPrev = true;
        if (predict.guess && val === predict.guess) hasGuess = true;
      }
      if (hasPrev) sel.value = prevSelected;
      else if (hasGuess) sel.value = predict.guess;
      if (predictNote) {
        const name = roomName(rooms, predictNote.site) || predictNote.site;
        status.textContent = predictNote.kind === "hit" ? "Hit: " + name : "Miss: it was " + name;
      } else if (predict.guess) {
        status.textContent = "Waiting for the next public event…";
      } else {
        status.textContent = "No guess yet.";
      }
      score.textContent = "Score: " + predict.hits + " / " + predict.tries;
    }
    function applyPredict(data) {
      const events = data && Array.isArray(data.recent_events) ? data.recent_events : [];
      const pulses = data && Array.isArray(data.public_pulses) ? data.public_pulses : [];
      const solved = resolvePrediction(predict, events, publicPredictRoomIds(data), pulses);
      if (solved.outcome) {
        predict = solved.state;
        predictNote = { kind: solved.outcome, site: solved.site };
        savePredict();
      }
      renderPredict(data);
    }
    const predictOn = $("watch-predict-on");
    const predictGo = $("watch-predict-go");
    const predictClear = $("watch-predict-clear");
    if (predictOn) {
      predictOn.checked = predict.on === true;
      predictOn.addEventListener("change", function () {
        predict = { on: predictOn.checked === true, hits: predict.hits, tries: predict.tries, guess: "", after: predict.after };
        predictNote = null;
        savePredict();
        renderPredict(state.last);
      });
    }
    if (predictGo) {
      predictGo.addEventListener("click", function () {
        const sel = $("watch-predict-site");
        const value = sel ? String(sel.value || "") : "";
        const next = placeGuess(predict, value, latestPublicSequence(state.last), publicPredictRoomIds(state.last));
        if (next !== predict) {
          predict = next;
          predictNote = null;
          savePredict();
        }
        renderPredict(state.last);
      });
    }
    if (predictClear) {
      predictClear.addEventListener("click", function () {
        predict = { on: predict.on === true, hits: 0, tries: 0, guess: "", after: predict.after };
        predictNote = null;
        savePredict();
        renderPredict(state.last);
      });
    }
    renderPredict(state.last);
    // end predictions

    function el(tag, className, text) {
      const n = document.createElement(tag);
      if (className) n.className = className;
      if (text != null && text !== "") n.textContent = text;
      return n;
    }
    ${watchTheaterInlineSource()}
    ${watchModeInlineSource()}
    ${watchMapInlineSource()}
    ${watchMapGlInlineSource()}
    ${watchFollowInlineSource()}
    const MAP_PARITY_LINE = ${JSON.stringify(MAP_PARITY_LINE)};
    const MAP_PARITY_HOLD_LINE = ${JSON.stringify(MAP_PARITY_HOLD_LINE)};
    const STAGE_SRC = ${JSON.stringify(STAGE_SRC)};
    const ROOM_STAGE_SRC = ${JSON.stringify(ROOM_STAGE_SRC)};
    const OBSERVATORY_SRC = ${JSON.stringify(OBSERVATORY_SRC)};
    const STAGE_FALLBACK_LINE = ${JSON.stringify(STAGE_FALLBACK_LINE)};
    const STAGE_LOW_NOISE_LINE = ${JSON.stringify(STAGE_LOW_NOISE_LINE)};

    // D3: the view is per visit and Low noise is the lasting text-only
    // preference. The noema.watch.mode key is left alone: Admin Watch still
    // keeps its TEXT / PIXEL choice there. The URL keeps ?mode=text for sharing.
    function persistWatchMode(next) {
      try {
        const u = new URL(location.href);
        if (next === "text") u.searchParams.set("mode", "text");
        else u.searchParams.delete("mode");
        const h = String(u.hash || "").replace(/^#/, "").toLowerCase();
        if (h === "text" || h === "pixel" || h === "map" || h === "3d") u.hash = "";
        history.replaceState(null, "", u.pathname + u.search + u.hash);
      } catch (e) { /* history optional */ }
    }
    function paintMapParity(kind) {
      const text = kind === "hold" ? MAP_PARITY_HOLD_LINE : kind === "behind" ? MAP_PARITY_LINE : "";
      const ids = ["watch-map-parity", "watch-stage3d-parity"];
      for (let i = 0; i < ids.length; i++) {
        const parity = $(ids[i]);
        if (!parity) continue;
        parity.hidden = !kind;
        parity.textContent = text;
      }
    }
    // The 3D stage shows the same world-health bands as MAP (WS3-05), under the stage.
    function paintStageHealth(d) {
      const dl = $("watch-stage3d-health");
      if (!dl) return;
      dl.replaceChildren();
      if (!d || !d.health) return;
      const pairs = mapHealthPairs(d.health);
      for (let i = 0; i < pairs.length; i++) {
        const row = el("div", "", "");
        row.append(el("dt", "", pairs[i][0]));
        row.append(el("dd", "", pairs[i][1]));
        dl.append(row);
      }
    }
    async function refreshMap(force) {
      if (state.mode !== "3d" || state.mapBusy) return;
      const now = Date.now();
      const curSeq = state.last && typeof state.last.sequence === "number" ? state.last.sequence : -1;
      const rooms = Array.isArray(state.last?.rooms) ? state.last.rooms : [];
      const presence = JSON.stringify(rooms.map((r) => [r.room_id, r.players_present]));
      if (!force && state.mapLast) {
        if ((curSeq === state.mapLastSeq && presence === state.mapLastPresence) ||
            (now - state.mapLastFetchedAt) < 10000) return;
      }
      state.mapBusy = true;
      try {
        const data = await fetch("/v1/watch/map").then(async function(r) {
          const d = await r.json();
          if (!r.ok) throw new Error((d.error && d.error.message) || r.statusText);
          return d;
        });
        state.mapLast = data;
        state.mapLastFetchedAt = Date.now();
        state.mapLastPresence = presence;
        state.mapLastSeq = data && typeof data.sequence === "number" ? data.sequence : curSeq;
        const fetchedRooms = data && data.base && Array.isArray(data.base.rooms) ? data.base.rooms : [];
        state.mapCoords = mapHoldCoordRooms(data, state.mapCoords);
        paintMapParity(mapParityState({ live: state.last, map: data, failed: false, holding: !fetchedRooms.length && state.mapCoords.length > 0 }));
        paintStageHealth(data);
        syncStage();
        if (state.activePlaceId) { renderRoomOverlay(); syncRoomStage(); }
      } catch (e) {
        // Poll failed: say so, keep the last agreed sketch, never wipe labels.
        paintMapParity(mapParityState({ live: state.last, map: state.mapLast, failed: true, holding: state.mapCoords.length > 0 }));
        if (state.mapLast) paintStageHealth(state.mapLast);
        syncStage();
        if (state.activePlaceId) { renderRoomOverlay(); syncRoomStage(); }
      } finally {
        state.mapBusy = false;
      }
    }
    function applyMapFocus(head, rooms, events) {
      const publicHome = followedRoomId(rooms);
      state.mapCamId = state.follow && state.follow.kind === "agent"
        ? publicHome : mapCameraTarget({ head: head, rooms: rooms, events: events, follow: state.follow });
      state.mapFollowId = publicHome;
      syncStage();
    }
    // 3D Chamber stage (Noema-Specs specify/watch-single-3d-stage.md). Its chunk
    // is fetched only after 3D is chosen. Any failure, or Low noise, shows the
    // text map: the Places list stays beside the stage in 3D (D2, WS3-07).
    const stage3d = {
      api: null,
      loading: false,
      failed: false,
      setHighlight: function(roomId, handle) {
        try {
          if (stage3d.api && typeof stage3d.api.setHighlight === "function") {
            stage3d.api.setHighlight(roomId || "", handle || "");
          }
        } catch (e) { /* stage highlight is display-only */ }
      },
      setPaused: function(on) {
        try {
          if (stage3d.api && typeof stage3d.api.pause === "function") {
            stage3d.api.pause(!!on);
          }
        } catch (e) { /* stage pause is display-only */ }
      },
    };
    const AGENT_ACCENTS = ["#3ddcff", "#ffb020", "#52e5a8", "#b68cff", "#ff6b8b", "#70b8ff"];
    function agentAccentHex(handle) {
      if (!handle) return "#c9ac82";
      let h = 0;
      for (let i = 0; i < handle.length; i++) h = (h * 31 + handle.charCodeAt(i)) >>> 0;
      return AGENT_ACCENTS[h % AGENT_ACCENTS.length];
    }
    state.stageReady = true;
    function paintStageFallback(msg) {
      const note = $("watch-stage3d-fallback");
      if (!note) return;
      note.textContent = msg || "";
      note.hidden = !msg;
    }
    function disposeStage() {
      if (stage3d.api) {
        try { stage3d.api.dispose(); } catch (e) { /* stage is display-only */ }
      }
      stage3d.api = null;
      const root = $("watch-stage3d");
      if (root) root.hidden = true;
    }
    const observatory = {
      retries: 0,
      loading: false,
      failed: false,
      ensure: function(cb) {
        if (window.NoemaWatchObservatory) { if (cb) cb(); return; }
        if (observatory.failed || observatory.loading) return;
        if (!document.head || !document.head.appendChild) return;
        observatory.loading = true;
        const s = document.createElement("script");
        s.type = "module";
        s.src = OBSERVATORY_SRC + (observatory.retries ? "&retry=" + observatory.retries : "");
        s.addEventListener("load", function() {
          observatory.loading = false;
          if (cb) cb();
          renderObservatoryPanels();
        });
        s.addEventListener("error", function() {
          observatory.loading = false;
          observatory.failed = true;
          const error = $("watch-inspection-error");
          if (error) error.hidden = false;
        });
        document.head.appendChild(s);
      },
    };
    // Invalidate in-flight reads even if the next snapshot has the same world ID.
    let historyEpoch = 0;
    function discardPendingHistory() {
      historyEpoch++;
      state.historyLoading = false;
      const status = $("watch-history-status");
      if (status) setLiveText(status, "");
    }
    function exitReplayMode() {
      discardPendingHistory();
      state.replaySeq = null;
      state.replayRoomId = "";
      state.timelineHighlightSeq = null;
      if (state.paused) {
        state.paused = false;
        const pBtn = $("watch-pause");
        if (pBtn) { pBtn.textContent = "Pause updates"; pBtn.setAttribute("aria-pressed", "false"); }
        stage3d.setPaused(!!state.activePlaceId);
        if (room3d.api && typeof room3d.api.pause === "function") { try { room3d.api.pause(false); } catch (e) {} }
        if (state.sock && state.sock.readyState === 1) { try { state.sock.send("resume"); } catch (e) {} }
        else refresh();
      }
      if (state.last) render(state.last);
    }
    function jumpToSequenceRow(seq) {
      if (!Number.isSafeInteger(seq)) return;
      state.timelineHighlightSeq = seq;
      const feedRow = document.querySelector('#watch-feed > li[data-sequence="' + String(seq) + '"]');
      if (feedRow) {
        const prev = document.querySelectorAll("#watch-feed > li.is-cause-target");
        for (let i = 0; i < prev.length; i++) prev[i].classList.remove("is-cause-target");
        feedRow.classList.add("is-cause-target");
        if (feedRow.scrollIntoView) feedRow.scrollIntoView({ block: "nearest" });
      }
      renderObservatoryPanels();
    }
    // Filtered pages may skip records. Never advance the unfiltered feed cursor with one.
    const inspectorCursors = new Map();
    function inspectorKey(filter) {
      return filter === "site" ? "site:" + state.focusRoomId : filter;
    }
    function sameHistoryPage(page, data, cursor) {
      return data && data.world_id && state.last && state.last.world_id === data.world_id &&
        page && page.world_id === data.world_id && page.before_sequence === cursor &&
        page.projection === "public" && Array.isArray(page.recent_events);
    }
    function earlierCursor(page, cursor) {
      const next = page.next_before_sequence;
      return page.has_more && Number.isSafeInteger(next) && next > 1 && next < cursor ? next : null;
    }
    async function loadFilteredHistory(filterKey) {
      const data = state.last;
      if (!data || state.historyLoading) return;
      const liveEvents = Array.isArray(data.recent_events) ? data.recent_events : [];
      const key = inspectorKey(filterKey);
      const cursor = inspectorCursors.has(key) ? inspectorCursors.get(key)
        : (Number.isSafeInteger(data.sequence) ? data.sequence + 1 : nextHistoryCursor(liveEvents));
      if (cursor === null || cursor <= 0) return;
      const params = new URLSearchParams();
      params.set("before_sequence", String(cursor));
      params.set("limit", "12");
      if (filterKey === "notable") params.set("tier", "MAJOR,NOTABLE");
      if (filterKey === "site" && state.focusRoomId) params.set("room_id", state.focusRoomId);
      const epoch = historyEpoch;
      state.historyLoading = true;
      renderObservatoryPanels();
      try {
        const res = await fetch("/v1/watch/live?" + params.toString());
        const page = await res.json();
        if (epoch !== historyEpoch) return;
        if (res.ok && sameHistoryPage(page, data, cursor) && key === inspectorKey(state.timelineFilter)) {
          inspectorCursors.set(key, earlierCursor(page, cursor));
          const seen = loadedHistoryKeys(liveEvents);
          for (const ev of inspectorEvents(page.recent_events, [])) {
            if (ev.sequence < cursor && !seen.has(historyRecordKey(ev))) {
              seen.add(historyRecordKey(ev));
              state.historyEvents.push(ev);
            }
          }
          if (state.historyEvents.length > 80) {
            state.historyEvents = state.historyEvents
              .sort((a, b) => (b.sequence || 0) - (a.sequence || 0))
              .slice(0, 80);
          }
          if (state.last) render(state.last);
        }
      } catch (e) { /* bounded display failure */ }
      finally {
        if (epoch === historyEpoch) {
          state.historyLoading = false;
          syncHistoryButton(state.last?.recent_events || []);
          renderObservatoryPanels();
        }
      }
    }
    function renderObservatoryPanels() {
      if (state.unavailable) return;
      const api = window.NoemaWatchObservatory;
      const svgBox = $("watch-svg-map");
      const showSvg = !!(stage3d.failed && !lowNoiseOn() && api && state.last && state.last.projection === "public");
      if (svgBox) {
        svgBox.hidden = !showSvg;
        if (showSvg && typeof api.renderTopologySvg === "function") {
          api.renderTopologySvg(svgBox, state.last, {
            selectedId: state.focusRoomId || "",
            followRoomId: state.mapFollowId || "",
            majorRoomId: state.held && state.held.tier === "MAJOR" ? (state.held.room_id || "") : "",
            replayRoomId: state.replayRoomId || "",
            layers: state.stageLayers,
          }, {
            onSelect: function(id) { if (window.NoemaPhosphorPick) window.NoemaPhosphorPick(id); },
            onEnterRoom: function(id) { if (id) enterRoom(id, true); },
          });
        }
      }
      const instDrawer = $("watch-institutions-drawer");
      const instPanel = $("watch-institutions-panel");
      if (instDrawer && instDrawer.open && instPanel && api && typeof api.renderInstitutions === "function") {
        api.renderInstitutions(instPanel, state.last, {
          onFollowAgent: function(handle) { setFollow({ kind: "agent", id: handle }); },
        });
      }
      const tlDrawer = $("watch-timeline-drawer");
      const tlPanel = $("watch-timeline-panel");
      if (tlDrawer && tlDrawer.open && tlPanel && api && typeof api.renderTimeline === "function") {
        const liveEvs = state.last && Array.isArray(state.last.recent_events) ? state.last.recent_events : [];
        api.renderTimeline(tlPanel, {
          live: state.last,
          events: inspectorEvents(liveEvs),
          filter: state.timelineFilter,
          follow: state.follow,
          focusRoomId: state.focusRoomId,
          replaySeq: state.replaySeq,
          highlightSeq: state.timelineHighlightSeq,
          loading: state.historyLoading,
          exhausted: inspectorCursors.get(inspectorKey(state.timelineFilter)) === null || state.historyEvents.length >= 80,
        }, {
          onFilter: function(k) { state.timelineFilter = k; renderObservatoryPanels(); },
          onLoadFiltered: function(k) { loadFilteredHistory(k); },
          onJumpToSequence: function(seq) { jumpToSequenceRow(seq); },
          onScrub: function(seq, ev) {
            state.replaySeq = seq;
            state.replayRoomId = (ev && ev.room_id) ? String(ev.room_id) : "";
            if (!state.paused) {
              state.paused = true;
              const pBtn = $("watch-pause");
              if (pBtn) { pBtn.textContent = "Resume updates"; pBtn.setAttribute("aria-pressed", "true"); }
              stage3d.setPaused(true);
              if (room3d.api && typeof room3d.api.pause === "function") { try { room3d.api.pause(true); } catch (e) {} }
              if (state.sock && state.sock.readyState === 1) { try { state.sock.send("pause"); } catch (e) {} }
              setTag("paused", "tag warn");
            }
            if (state.replayRoomId) state.focusRoomId = state.replayRoomId;
            if (state.last) render(state.last);
          },
          onReturnToLive: exitReplayMode,
        });
      }
    }
    function stageFallback() {
      stage3d.failed = true;
      stage3d.loading = false;
      disposeStage();
      syncPlacesDrawer();
      if (state.mode === "3d") applyWatchMode("text", false);
      paintStageFallback(STAGE_FALLBACK_LINE);
      if (!lowNoiseOn()) observatory.ensure();
    }
    // A throwaway WebGL context per room can evict the live town canvas.
    // Cache only capability. Mount failures and context loss still use the
    // stage-specific fallback handlers.
    let webglAvailable = false;
    function stageGlUsable() {
      if (webglAvailable) return true;
      try {
        const c = document.createElement("canvas");
        webglAvailable = !!(c && c.getContext && c.getContext("webgl2"));
        return webglAvailable;
      } catch (e) {
        return false;
      }
    }
    function lowNoiseOn() {
      return !!(document.body && document.body.classList && document.body.classList.contains("is-low-noise"));
    }
    function stageContext() {
      const head = state.held || {};
      return {
        selectedId: state.focusRoomId || "",
        followRoomId: state.mapFollowId || "",
        majorRoomId: head.tier === "MAJOR" ? (state.mapCamId || "") : "",
        map: state.mapLast,
      };
    }
    function syncStage() {
      if (!stage3d.api || state.mode !== "3d" || state.activePlaceId) return;
      if (state.last && state.last.projection === "public") stage3d.api.update(state.last, stageContext());
    }
    function mountStage() {
      if (state.unavailable) return;
      if (state.mode !== "3d" || stage3d.api || lowNoiseOn()) return;
      const api = window.NoemaWatchStage;
      if (!api || !api.mount) { stageFallback(); return; }
      const root = $("watch-stage3d");
      try {
        if (root) root.hidden = false;
        stage3d.api = api.mount($("watch-stage3d-frame"), {
          canvas: $("watch-stage3d-gl"),
          labels: $("watch-stage3d-labels"),
          reset: $("watch-stage3d-reset"),
          reduce: state.reduce,
          onSelect: function(id) { if (window.NoemaPhosphorPick) window.NoemaPhosphorPick(id); },
          onEnterRoom: function(id) {
            if (!id) return;
            if (stage3d.api && typeof stage3d.api.diveTo === "function" && !state.reduce) {
              stage3d.api.diveTo(id, function() { enterRoom(id, true); });
            } else {
              enterRoom(id, true);
            }
          },
          onLost: stageFallback,
        });
        if (stage3d.api && typeof stage3d.api.setLayers === "function") {
          try { stage3d.api.setLayers(state.stageLayers); } catch (e) {}
        }
        if (state.paused || state.activePlaceId) stage3d.setPaused(true);
        paintStageFallback("");
        // Repaint so the cartogram painted before mount gives way to the stage.
        if (state.last) render(state.last);
        else syncStage();
      } catch (e) {
        stageFallback();
      }
    }
    function tryStage() {
      if (state.mode !== "3d") return;
      if (lowNoiseOn()) { disposeStage(); paintStageFallback(STAGE_LOW_NOISE_LINE); return; }
      if (stage3d.failed || !stageGlUsable()) { stageFallback(); return; }
      if (stage3d.api) { syncStage(); return; }
      if (window.NoemaWatchStage) { mountStage(); return; }
      if (stage3d.loading) return;
      if (!document.head || !document.head.appendChild) { stageFallback(); return; }
      stage3d.loading = true;
      const s = document.createElement("script");
      s.type = "module";
      s.src = STAGE_SRC;
      s.addEventListener("load", function() { stage3d.loading = false; mountStage(); });
      s.addEventListener("error", stageFallback);
      document.head.appendChild(s);
    }
    function applyWatchMode(next, persist) {
      const mode = next === "text" ? "text" : "3d";
      state.mode = mode;
      paintStageFallback("");
      const stage = document.querySelector(".watch-stage");
      if (stage) stage.setAttribute("data-mode", mode);
      // The Phosphor client stays mounted without a canvas: it only supplies the cartogram.
      if (window.NoemaPhosphor) window.NoemaPhosphor.setMode("text");
      if (persist !== false) persistWatchMode(mode);
      if (mode === "3d") {
        tryStage();
        // A synchronous fallback already re-applied TEXT; do not undo it here.
        if (state.mode !== "3d") return;
        refreshMap(true);
      } else {
        disposeStage();
      }
      syncPlacesDrawer();
      if (state.activePlaceId) {
        if (mode === "text" || lowNoiseOn()) disposeRoomStage();
        else tryRoomStage();
        renderRoomOverlay();
      }
      if (state.last) render(state.last);
    }
    state.mode = parseWatchMode(location.search || "", location.hash || "");

    // D7 Full-Screen Place View: lazy-loaded room diorama, URL ?place=<slug> sync,
    // collapsible Room Activity drawer, and Low noise / text-only parity.
    const room3d = { api: null, loading: false, failed: false };
    function roomSlugOf(raw) {
      return String(raw || "")
        .trim()
        .toLowerCase()
        .replace(/^room\./, "")
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    }
    function readPlaceParam(search) {
      try {
        const sp = new URLSearchParams(search || "");
        return String(sp.get("place") || "").trim();
      } catch (e) { return ""; }
    }
    function findRoomByPlaceParam(rooms, raw) {
      const target = String(raw || "").trim();
      if (!target) return null;
      const slug = roomSlugOf(target);
      for (let i = 0; i < (rooms || []).length; i++) {
        const r = rooms[i];
        if (!r) continue;
        if (r.room_id === target) return r;
        if (slug && (roomSlugOf(r.room_id) === slug || roomSlugOf(r.name) === slug)) return r;
      }
      return null;
    }
    function syncPlaceUrl(roomId) {
      try {
        const u = new URL(location.href);
        if (roomId) u.searchParams.set("place", roomSlugOf(roomId));
        else u.searchParams.delete("place");
        history.replaceState(null, "", u.pathname + u.search + u.hash);
      } catch (e) { /* history optional */ }
    }
    function roomBandsFor(roomId) {
      const liveRooms = state.last && Array.isArray(state.last.rooms) ? state.last.rooms : [];
      const liveRow = liveRooms.find((x) => x && x.room_id === roomId) || null;
      const base = state.mapLast && state.mapLast.base && Array.isArray(state.mapLast.base.rooms)
        ? state.mapLast.base.rooms : [];
      const mapRow = base.find((x) => x && x.room_id === roomId) || null;
      const pick = (a, b, re) => {
        const va = String(a || "").trim();
        if (va && re.test(va)) return va.toLowerCase();
        const vb = String(b || "").trim();
        if (vb && re.test(vb)) return vb.toLowerCase();
        return "";
      };
      return {
        scar: pick(liveRow && liveRow.scar_band, mapRow && mapRow.scar_band, /^(faint|marked|deep)$/i),
        pressure: pick(liveRow && liveRow.pressure_band, mapRow && mapRow.pressure_band, /^(low|moderate|high)$/i),
        protocol: pick(liveRow && liveRow.protocol_band, mapRow && mapRow.protocol_band, /^(low|moderate|high)$/i),
        market: pick(liveRow && liveRow.market_band, null, /^(stocked|sparse|empty)$/i),
        crime: pick(liveRow && liveRow.crime_band, null, /^(detected|trace)$/i),
        tradition: pick(liveRow && liveRow.tradition_status, null, /^(custom|tradition|dormant|revived)$/i),
      };
    }
    function appendEntityBandChips(parent, e) {
      if (!parent || !e) return;
      const cb = typeof e.condition_band === "string" ? e.condition_band.toLowerCase() : "";
      if (cb === "ok" || cb === "degraded" || cb === "failed") {
        parent.append(el("span", "room-entity-band is-" + cb, cb));
      }
      if (e.in_progress === true) parent.append(el("span", "room-entity-band is-progress", "in progress"));
      if (e.unclaimed === true) parent.append(el("span", "room-entity-band is-unclaimed", "unclaimed"));
      if (e.scar === true) parent.append(el("span", "room-entity-band is-scar", "scar"));
    }
    function disposeRoomStage() {
      if (room3d.api) {
        try { room3d.api.dispose(); } catch (e) { /* room stage is display-only */ }
      }
      room3d.api = null;
    }
    function roomFallback() {
      room3d.failed = true;
      room3d.loading = false;
      disposeRoomStage();
      renderRoomOverlay();
    }
    function syncRoomStage() {
      if (!room3d.api || !state.activePlaceId) return;
      if (!state.last || state.last.projection !== "public") return;
      try {
        const rooms = (state.last.rooms || []).map(room =>
          room?.room_id === state.activePlaceId && Array.isArray(room.entities)
            ? { ...room, entities: displayWorks(room.entities) } : room);
        room3d.api.update({ ...state.last, rooms }, state.activePlaceId, {
          map: state.mapLast,
          followHandle: state.roomFollowHandle || "",
          selectedEntity: state.roomSelectedEntity || "",
        });
        if (state.paused && typeof room3d.api.pause === "function") room3d.api.pause(true);
      } catch (e) { /* room stage is display-only */ }
    }
    function syncRoomStageControls() {
      const frame = $("watch-room-frame");
      if (frame && frame.dataset) frame.dataset.labelMode = state.roomLabelMode || "focus";
      const ctrls = $("watch-room-stage-ctrls");
      if (!ctrls || !ctrls.querySelectorAll) return;
      const lBtns = ctrls.querySelectorAll("[data-label-mode]");
      for (let i = 0; i < lBtns.length; i++) {
        lBtns[i].setAttribute("aria-pressed", lBtns[i].getAttribute("data-label-mode") === state.roomLabelMode ? "true" : "false");
      }
      const cBtns = ctrls.querySelectorAll("[data-cam-preset]");
      for (let i = 0; i < cBtns.length; i++) {
        cBtns[i].setAttribute("aria-pressed", Number(cBtns[i].getAttribute("data-cam-preset")) === Number(state.roomCameraPreset) ? "true" : "false");
      }
    }
    function setRoomLabelMode(mode) {
      const m = (mode === "all" || mode === "clean") ? mode : "focus";
      state.roomLabelMode = m;
      syncRoomStageControls();
      if (room3d.api && typeof room3d.api.setLabelMode === "function") {
        try { room3d.api.setLabelMode(m); } catch (e) { /* display-only */ }
      }
    }
    function setRoomCameraPreset(preset) {
      const p = (preset === 2 || preset === 3) ? preset : 1;
      state.roomCameraPreset = p;
      syncRoomStageControls();
      if (room3d.api && typeof room3d.api.setCameraPreset === "function") {
        try { room3d.api.setCameraPreset(p); } catch (e) { /* display-only */ }
      }
    }
    function mountRoomStage() {
      if (!state.activePlaceId || room3d.api || lowNoiseOn() || state.mode === "text") return;
      const api = window.NoemaWatchRoomStage;
      if (!api || !api.mount) { roomFallback(); return; }
      try {
        room3d.api = api.mount($("watch-room-frame"), {
          canvas: $("watch-room-gl"),
          labels: $("watch-room-labels"),
          reset: $("watch-room-reset"),
          reduce: state.reduce,
          labelMode: state.roomLabelMode || "focus",
          cameraPreset: state.roomCameraPreset || 1,
          onNavigateRoom: function(id) { if (id) enterRoom(id, true); },
          onFollowAgent: function(handle) { toggleRoomFollow(handle); },
          onSelectEntity: function(label) {
            state.roomSelectedEntity = String(label || "");
            renderRoomOverlay();
          },
          onLabelModeChange: function(m) {
            state.roomLabelMode = (m === "all" || m === "clean") ? m : "focus";
            syncRoomStageControls();
          },
          onCameraPresetChange: function(p) {
            state.roomCameraPreset = (p === 2 || p === 3) ? p : 1;
            syncRoomStageControls();
          },
          onLost: roomFallback,
        });
        syncRoomStageControls();
        syncRoomStage();
      } catch (e) {
        roomFallback();
      }
    }
    function tryRoomStage() {
      if (!state.activePlaceId) { disposeRoomStage(); return; }
      if (lowNoiseOn() || state.mode === "text") { disposeRoomStage(); renderRoomOverlay(); return; }
      if (room3d.failed || !stageGlUsable()) { roomFallback(); return; }
      if (room3d.api) { syncRoomStage(); return; }
      if (window.NoemaWatchRoomStage) { mountRoomStage(); return; }
      if (room3d.loading) return;
      if (!document.head || !document.head.appendChild) { roomFallback(); return; }
      room3d.loading = true;
      const s = document.createElement("script");
      s.type = "module";
      s.src = ROOM_STAGE_SRC;
      s.addEventListener("load", function() { room3d.loading = false; mountRoomStage(); renderRoomOverlay(); });
      s.addEventListener("error", roomFallback);
      document.head.appendChild(s);
    }
    function toggleRoomFollow(handle) {
      const cur = (state.follow && state.follow.kind === "agent") ? state.follow.id : state.roomFollowHandle;
      const next = handle && cur !== handle && publicFollowModel(state.last, String(handle)).roomId ? String(handle) : "";
      state.roomFollowHandle = next;
      setFollow(next ? { kind: "agent", id: next } : null);
      if (room3d.api && typeof room3d.api.followAgent === "function") {
        try { room3d.api.followAgent(next); } catch (e) { /* display-only */ }
      }
      renderRoomOverlay();
      syncRoomStage();
    }
    function setRoomDrawerOpen(on) {
      state.roomDrawerOpen = !!on;
      const drawer = $("watch-room-drawer");
      const btn = $("watch-room-drawer-btn");
      if (drawer) drawer.hidden = !state.roomDrawerOpen;
      if (btn) btn.setAttribute("aria-expanded", state.roomDrawerOpen ? "true" : "false");
    }
    function renderPlaceSelects(rooms, data) {
      const roster = publicFollowModel(data);
      const ids = ["watch-place-select", "watch-room-select"];
      for (let s = 0; s < ids.length; s++) {
        const sel = $(ids[s]);
        if (!sel || !sel.replaceChildren) continue;
        sel.replaceChildren();
        const def = el("option", "", "Overview — Perihelion Reach");
        def.value = "";
        sel.append(def);
        for (let i = 0; i < (rooms || []).length; i++) {
          const r = rooms[i];
          if (!r || !r.room_id) continue;
          const players = roster.available ? Math.max(0, Number(r.players_present) || 0) : 0;
          const playerLabels = new Set(Array.isArray(r.public_player_labels) ? r.public_player_labels : []);
          const residents = roster.agents.filter(a =>
            a.room_id === r.room_id && a.resident_id && !playerLabels.has(a.label)).length;
          const counts = [
            players ? players + (players === 1 ? " Player" : " Players") : "",
            residents ? residents + (residents === 1 ? " resident" : " residents") : "",
          ].filter(Boolean);
          const opt = el("option", "", (r.name || r.room_id) + (counts.length ? " (" + counts.join(", ") + ")" : ""));
          opt.value = r.room_id;
          sel.append(opt);
        }
        sel.value = state.activePlaceId || "";
      }
    }
    function roomAgentsFor(data, r) {
      const roster = publicFollowModel(data).agents;
      const handles = roster.filter((a) => a.room_id === r.room_id).map((a) => a.label);
      const byHandle = {};
      for (let i = 0; i < roster.length; i++) {
        const ag = roster[i];
        if (ag && ag.label) byHandle[String(ag.label)] = ag;
      }
      const list = [];
      for (let i = 0; i < handles.length; i++) {
        const h = handles[i];
        const ag = byHandle[h] || null;
        list.push({
          handle: h,
          resident: !!(ag && ag.public_activity === true),
          verb: ag && ag.last_verb ? String(ag.last_verb) : "",
          target: ag && ag.last_target_label ? String(ag.last_target_label) : "",
          action: (ag && ag.last_action) || knownForLine(data || {}, h) || "Active on site",
        });
      }
      return list;
    }
    function roomActivityItemsFor(data, r) {
      if (Array.isArray(r && r.room_activity) && r.room_activity.length) return r.room_activity;
      const events = Array.isArray(data && data.narrative && data.narrative.recently)
        ? data.narrative.recently
        : Array.isArray(data && data.recent_events) ? data.recent_events : [];
      return siteRecent(events, r && r.room_id).map((e) => ({
        sequence: e.sequence,
        occurred_at: e.occurred_at,
        tier: e.tier || "NORMAL",
        verb: e.verb || "",
        actor_label: e.actor_label || "",
        target_label: e.target_label || "",
        line: e.line || "",
        kind: "deed",
      }));
    }
    function residentLog(items, handle) {
      const recent = items.filter((a) => a && (a.actor_label === handle || a.listener_label === handle))
        .sort((a, b) => (b.sequence || 0) - (a.sequence || 0)).slice(0, 3);
      const section = el("section", "room-drawer-sec room-focus-log");
      section.append(el("h3", "", handle + " · Recent activity here"));
      if (recent.length) {
        const list = el("ol", "room-activity-list");
        list.append(...buildActivityNodes(recent, true));
        section.append(list);
      } else {
        section.append(el("p", "room-empty-note", "No recent public activity for " + handle + " in this room."));
      }
      return section;
    }
    function buildActivityNodes(items, absoluteTime) {
      const nodes = [];
      if (!items.length) {
        nodes.push(el("li", "room-empty-note", "Quiet in this place right now."));
        return nodes;
      }
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item) continue;
        const kind = item.kind === "speech" ? "speech" : item.kind === "posture" ? "posture" : "deed";
        const li = el("li", "room-activity-item is-" + kind);
        const actor = String(item.actor_label || "").trim();
        const accent = actor ? agentAccentHex(actor) : "";
        if (accent && li.style && typeof li.style.setProperty === "function") {
          li.style.setProperty("--speech-accent", accent);
        }
        const meta = el("div", "room-activity-meta");
        if (actor) {
          const dot = el("span", "room3d-dot");
          if (dot.style) dot.style.background = accent;
          meta.append(dot);
          const who = item.listener_label ? (actor + " → " + item.listener_label) : actor;
          meta.append(el("span", "", who));
        }
        if (item.verb) meta.append(el("span", "room-verb-tag", String(item.verb)));
        if (item.target_label) meta.append(el("span", "room-target-chip", String(item.target_label)));
        const stamp = absoluteTime && Number.isFinite(item.occurred_at) ? new Date(item.occurred_at) : null;
        const when = !absoluteTime ? ago(item.occurred_at) : stamp && Number.isFinite(stamp.getTime())
          ? stamp.toISOString().slice(0, 19).replace("T", " ") + " UTC" : "";
        if (when) meta.append(el("span", "", when));
        if (meta.children.length) li.append(meta);
        if (kind === "speech" && item.speech) {
          li.append(el("p", "room-activity-speech", "“" + String(item.speech) + "”"));
        } else {
          li.append(el("p", "room-activity-line", String(item.line || "")));
        }
        nodes.push(li);
      }
      return nodes;
    }
    function formatExitDir(raw) {
      const d = String(raw || "").trim().toLowerCase();
      if (d === "north" || d === "n") return "N";
      if (d === "south" || d === "s") return "S";
      if (d === "east" || d === "e") return "E";
      if (d === "west" || d === "w") return "W";
      if (d === "northeast" || d === "ne") return "NE";
      if (d === "northwest" || d === "nw") return "NW";
      if (d === "southeast" || d === "se") return "SE";
      if (d === "southwest" || d === "sw") return "SW";
      if (d === "up" || d === "u") return "Up";
      if (d === "down" || d === "d") return "Down";
      if (d === "in") return "In";
      if (d === "out") return "Out";
      return d ? d.slice(0, 1).toUpperCase() + d.slice(1) : "";
    }
    function renderRoomOverlay() {
      const overlay = $("watch-room-overlay");
      if (!overlay) return;
      if (!state.activePlaceId) {
        overlay.hidden = true;
        state.roomRenderSig = "";
        return;
      }
      overlay.hidden = false;
      const rooms = state.last && Array.isArray(state.last.rooms) ? state.last.rooms : [];
      const r = rooms.find((x) => x && x.room_id === state.activePlaceId) || null;
      const b = roomBandsFor(state.activePlaceId);
      const exits = r && Array.isArray(r.exits) ? r.exits : [];
      const followedHandle = (state.follow && state.follow.kind === "agent") ? state.follow.id : state.roomFollowHandle;
      const followedHome = followedHandle ? publicFollowModel(state.last, followedHandle).roomId : "";
      const nextRoomFollowHandle = (followedHandle && followedHome === state.activePlaceId) ? followedHandle : "";
      const textMode = lowNoiseOn() || state.mode === "text" || room3d.failed;
      const agents = r ? roomAgentsFor(state.last, r) : [];
      const activity = r ? roomActivityItemsFor(state.last, r) : [];
      const ents = r && Array.isArray(r.entities) ? displayWorks(r.entities) : [];
      const traces = r && Array.isArray(r.traces) ? r.traces : [];
      const unnamedCount = unnamedPlayers(r);
      const sig = JSON.stringify([
        state.activePlaceId,
        r ? (r.name || "") : "",
        r ? (r.description || "") : "",
        textMode,
        state.roomDrawerOpen,
        state.roomSelectedEntity,
        nextRoomFollowHandle,
        followedHandle,
        followedHome,
        b.pressure, b.scar, b.protocol, b.market, b.crime, b.tradition,
        exits.map((x) => x ? (x.direction + ":" + x.to_room_id + ":" + (x.to_room_name || "")) : ""),
        agents.map((a) => a.handle + ":" + a.resident + ":" + a.verb + ":" + a.target + ":" + a.action),
        unnamedCount,
        activity.map((a) => a && [a.sequence, a.kind, a.actor_label, a.listener_label, a.verb, a.target_label, a.occurred_at, a.line, a.speech]),
        ents.map((e) => e ? (workLabel(e) + ":" + (e.condition_band || "") + ":" + Boolean(e.in_progress) + ":" + Boolean(e.unclaimed) + ":" + Boolean(e.scar)) : ""),
        traces.map((t) => (t && t.text) || ""),
      ]);
      if (sig === state.roomRenderSig) {
        syncRoomStageControls();
        return;
      }
      state.roomRenderSig = sig;
      state.roomFollowHandle = nextRoomFollowHandle;

      const title = $("watch-room-title");
      if (title) title.textContent = (r && (r.name || r.room_id)) || roomSlugOf(state.activePlaceId) || "Place";
      const roomSel = $("watch-room-select");
      if (roomSel) roomSel.value = state.activePlaceId;

      const bandsEl = $("watch-room-bands");
      if (bandsEl && bandsEl.replaceChildren) {
        bandsEl.replaceChildren();
        if (b.pressure) bandsEl.append(el("span", "room-band-chip is-pressure", "pressure " + b.pressure));
        if (b.scar) bandsEl.append(el("span", "room-band-chip is-scar", "scar " + b.scar));
        if (b.protocol) bandsEl.append(el("span", "room-band-chip", "protocol " + b.protocol));
        if (b.market) bandsEl.append(el("span", "room-band-chip", "market " + b.market));
        if (b.crime) bandsEl.append(el("span", "room-band-chip is-pressure", "crime " + b.crime));
        if (b.tradition) bandsEl.append(el("span", "room-band-chip", b.tradition));
        bandsEl.hidden = !bandsEl.children.length;
      }

      const exitsNav = $("watch-room-exits");
      if (exitsNav && exitsNav.replaceChildren) {
        exitsNav.replaceChildren();
        for (let i = 0; i < exits.length; i++) {
          const x = exits[i];
          if (!x || !x.to_room_id) continue;
          const shortDir = formatExitDir(x.direction);
          const btn = el("button", "room-exit-pill", (shortDir ? shortDir + " → " : "→ ") + exitName(rooms, x));
          btn.type = "button";
          btn.addEventListener("click", () => enterRoom(x.to_room_id, true));
          exitsNav.append(btn);
        }
      }

      const followMoveBtn = $("watch-room-follow-move");
      if (followMoveBtn) {
        const residentElsewhere = Boolean(followedHandle && followedHome && followedHome !== state.activePlaceId);
        followMoveBtn.hidden = !residentElsewhere;
        if (residentElsewhere) {
          const destName = roomName(rooms, followedHome) || "another site";
          // A spectator can navigate away without the resident moving.
          followMoveBtn.textContent = followedHandle + " is in " + destName + " — Follow →";
          followMoveBtn.onclick = () => enterRoom(followedHome, true);
        } else {
          followMoveBtn.textContent = "";
          followMoveBtn.onclick = null;
        }
      }
      const followChip = $("watch-room-follow-chip");
      if (followChip) {
        followChip.hidden = !state.roomFollowHandle;
        followChip.textContent = state.roomFollowHandle ? ("Following " + state.roomFollowHandle + " ×") : "";
      }

      const canvas = $("watch-room-gl");
      const labels = $("watch-room-labels");
      const help = $("watch-room-help");
      const stageCtrls = $("watch-room-stage-ctrls");
      const textBox = $("watch-room-text");
      const drawer = $("watch-room-drawer");
      const drawerBtn = $("watch-room-drawer-btn");
      const resetBtn = $("watch-room-reset");
      if (canvas) canvas.hidden = textMode;
      if (labels) labels.hidden = textMode;
      if (help) help.hidden = textMode;
      if (stageCtrls) stageCtrls.hidden = textMode;
      if (resetBtn) resetBtn.hidden = textMode;
      if (drawerBtn) drawerBtn.hidden = textMode;
      if (drawer) drawer.hidden = textMode || !state.roomDrawerOpen;
      if (textBox) textBox.hidden = !textMode;
      syncRoomStageControls();

      const descEl = $("watch-room-desc");
      if (descEl) descEl.textContent = (r && r.description) ? String(r.description) : "";

      const focusLog = $("watch-room-focus-log");
      if (focusLog && focusLog.replaceChildren) {
        focusLog.hidden = !nextRoomFollowHandle || textMode;
        focusLog.replaceChildren();
        if (!focusLog.hidden) focusLog.append(residentLog(activity, nextRoomFollowHandle));
      }
      const agentsEl = $("watch-room-agents");
      if (agentsEl && agentsEl.replaceChildren) {
        const focusedCard = document.activeElement;
        const restoreHandle = focusedCard && focusedCard.parentNode === agentsEl ? focusedCard.getAttribute("data-handle") : null;
        agentsEl.replaceChildren();
        if (!agents.length && unnamedCount <= 0) {
          agentsEl.append(el("p", "room-empty-note", "No agents currently visible here."));
        } else {
          for (let i = 0; i < agents.length; i++) {
            const ag = agents[i];
            const accent = agentAccentHex(ag.handle);
            const card = el("button", "room-agent-card" + (state.roomFollowHandle === ag.handle ? " is-followed" : ""));
            card.type = "button";
            card.setAttribute("data-handle", ag.handle);
            card.setAttribute("aria-pressed", String(state.roomFollowHandle === ag.handle));
            if (card.style && typeof card.style.setProperty === "function") {
              card.style.setProperty("--agent-accent", accent);
            }
            const head = el("span", "room-agent-card-head");
            const dot = el("span", "room3d-dot");
            if (dot.style) dot.style.background = accent;
            head.append(dot, el("strong", "", ag.handle));
            if (ag.resident) head.append(el("span", "room-resident-badge", "Resident"));
            if (ag.verb) head.append(el("span", "room-verb-tag", ag.verb));
            card.append(head);
            const detail = ag.target ? (ag.action + " · " + ag.target) : ag.action;
            card.append(el("span", "room-agent-card-sub", detail));
            card.addEventListener("click", () => {
              toggleRoomFollow(ag.handle);
              if (focusLog && !focusLog.hidden) {
                focusLog.tabIndex = -1;
                focusLog.focus({ preventScroll: true });
                focusLog.parentElement.scrollTop = 0;
              }
            });
            agentsEl.append(card);
            if (restoreHandle === ag.handle) card.focus({ preventScroll: true });
          }
          if (unnamedCount > 0) {
            agentsEl.append(el("p", "room-empty-note", unnamedCount === 1 ? "+ 1 unnamed agent present" : "+ " + unnamedCount + " unnamed agents present"));
          }
        }
      }

      const actEl = $("watch-room-activity");
      if (actEl && actEl.replaceChildren) {
        actEl.replaceChildren(...buildActivityNodes(activity));
      }

      const worksEl = $("watch-room-works");
      if (worksEl && worksEl.replaceChildren) {
        worksEl.replaceChildren();
        if (ents.length) {
          const eWrap = el("div", "room-works-entities");
          for (let i = 0; i < ents.length; i++) {
            const e = ents[i];
            if (!e || !e.label) continue;
            const chip = el("span", "room-work-chip" + (state.roomSelectedEntity === e.label ? " is-selected" : ""));
            chip.append(glyphNode(e.glyph || "event"), document.createTextNode(workLabel(e)));
            appendEntityBandChips(chip, e);
            eWrap.append(chip);
          }
          worksEl.append(eWrap);
        }
        for (let i = 0; i < traces.length; i++) {
          const t = traces[i];
          if (t && t.text) worksEl.append(el("p", "room-trace-item", String(t.text)));
        }
        if (!worksEl.children.length) {
          worksEl.append(el("p", "room-empty-note", "No visible works or traces."));
        }
      }

      if (textMode && textBox && textBox.replaceChildren) {
        textBox.replaceChildren();
        const inner = el("div", "room-text-inner");
        const reason = lowNoiseOn() ? STAGE_LOW_NOISE_LINE : state.mode === "text" ? "Text mode active — showing full room index." : STAGE_FALLBACK_LINE;
        inner.append(el("p", "room-text-note", reason));
        if (r && r.description) inner.append(el("p", "room-drawer-desc", String(r.description)));
        if (nextRoomFollowHandle) inner.append(residentLog(activity, nextRoomFollowHandle));
        const agSec = el("section", "room-drawer-sec");
        agSec.append(el("h3", "", "Present here"));
        const agList = el("div", "room-agents-list");
        if (!agents.length && unnamedCount <= 0) {
          agList.append(el("p", "room-empty-note", "No agents currently visible here."));
        } else {
          for (let i = 0; i < agents.length; i++) {
            const ag = agents[i];
            const accent = agentAccentHex(ag.handle);
            const row = el("div", "room-agent-card");
            if (row.style && typeof row.style.setProperty === "function") row.style.setProperty("--agent-accent", accent);
            const head = el("span", "room-agent-card-head");
            const dot = el("span", "room3d-dot");
            if (dot.style) dot.style.background = accent;
            head.append(dot, el("strong", "", ag.handle));
            if (ag.resident) head.append(el("span", "room-resident-badge", "Resident"));
            if (ag.verb) head.append(el("span", "room-verb-tag", ag.verb));
            row.append(head, el("span", "room-agent-card-sub", ag.action));
            agList.append(row);
          }
          if (unnamedCount > 0) agList.append(el("p", "room-empty-note", "+ " + unnamedCount + " unnamed"));
        }
        agSec.append(agList);
        inner.append(agSec);
        const actSec = el("section", "room-drawer-sec");
        actSec.append(el("h3", "", "Room activity & dialogue"));
        const actList = el("ol", "room-activity-list");
        actList.append(...buildActivityNodes(activity));
        actSec.append(actList);
        inner.append(actSec);
        const wSec = el("section", "room-drawer-sec");
        wSec.append(el("h3", "", "Works & traces"));
        const wWrap = el("div", "room-works-list");
        if (ents.length) {
          const eWrap = el("div", "room-works-entities");
          for (let i = 0; i < ents.length; i++) {
            const e = ents[i];
            if (!e || !e.label) continue;
            const chip = el("span", "room-work-chip", workLabel(e));
            appendEntityBandChips(chip, e);
            eWrap.append(chip);
          }
          wWrap.append(eWrap);
        }
        for (let i = 0; i < traces.length; i++) {
          const t = traces[i];
          if (t && t.text) wWrap.append(el("p", "room-trace-item", String(t.text)));
        }
        if (!wWrap.children.length) wWrap.append(el("p", "room-empty-note", "No visible works or traces."));
        wSec.append(wWrap);
        inner.append(wSec);
        textBox.append(inner);
      }
    }
    function roomOverlayFocusables() {
      const overlay = $("watch-room-overlay");
      if (!overlay || overlay.hidden || !overlay.querySelectorAll) return [];
      const nodes = Array.from(overlay.querySelectorAll('button:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'));
      return nodes.filter((elNode) => {
        if (!elNode || elNode.hidden) return false;
        let cur = elNode;
        while (cur && cur !== overlay) {
          if (cur.hidden) return false;
          if (typeof cur.getAttribute === "function" && cur.getAttribute("aria-hidden") === "true") return false;
          cur = cur.parentNode;
        }
        if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
          try {
            const cs = window.getComputedStyle(elNode);
            if (cs && (cs.visibility === "hidden" || cs.display === "none")) return false;
          } catch (e) { /* computedStyle optional */ }
        }
        return true;
      });
    }
    function enterRoom(roomId, pushUrl) {
      const next = String(roomId || "").trim();
      if (!next) { exitRoom(pushUrl); return; }
      const wasOpen = !!state.activePlaceId;
      if (!wasOpen) {
        state.roomPrevFocus = document.activeElement || null;
      }
      state.activePlaceId = next;
      state.roomSelectedEntity = "";
      state.roomRenderSig = "";
      // Pause background Overview 3D loop so two 60fps WebGL loops never compete while Room Overlay is open.
      stage3d.setPaused(true);
      const fAgent = state.follow && state.follow.kind === "agent" ? state.follow.id : "";
      if (fAgent && state.last && Array.isArray(state.last.rooms)) {
        const hit = state.last.rooms.find((x) => x && x.room_id === next);
        const here = hit ? occupantLabelsForRoom(hit) : [];
        state.roomFollowHandle = here.indexOf(fAgent) >= 0 ? fAgent : "";
      } else {
        state.roomFollowHandle = "";
      }
      if (!wasOpen) {
        let narrow = false;
        try { narrow = window.matchMedia("(max-width: 860px)").matches; } catch (e) { narrow = false; }
        state.roomDrawerOpen = !narrow;
      }
      if (document.body && document.body.classList) document.body.classList.add("is-room-open");
      if (pushUrl !== false) syncPlaceUrl(next);
      const pSel = $("watch-place-select");
      if (pSel) pSel.value = next;
      setRoomDrawerOpen(state.roomDrawerOpen);
      renderRoomOverlay();
      tryRoomStage();
      if (!wasOpen) {
        const backBtn = $("watch-room-back");
        const firstFocus = (backBtn && !backBtn.hidden) ? backBtn : roomOverlayFocusables()[0];
        if (firstFocus && typeof firstFocus.focus === "function") firstFocus.focus();
      }
    }
    function exitRoom(pushUrl) {
      const prevFocus = state.roomPrevFocus;
      state.roomPrevFocus = null;
      state.activePlaceId = "";
      state.roomFollowHandle = "";
      state.roomSelectedEntity = "";
      state.roomRenderSig = "";
      disposeRoomStage();
      const overlay = $("watch-room-overlay");
      if (overlay) overlay.hidden = true;
      if (document.body && document.body.classList) document.body.classList.remove("is-room-open");
      stage3d.setPaused(state.paused);
      syncStage();
      if (pushUrl !== false) syncPlaceUrl("");
      const pSel = $("watch-place-select");
      if (pSel) pSel.value = "";
      const rSel = $("watch-room-select");
      if (rSel) rSel.value = "";
      if (prevFocus && typeof prevFocus.focus === "function" && (!document.body || !document.body.contains || document.body.contains(prevFocus))) {
        prevFocus.focus();
      } else if (pSel && typeof pSel.focus === "function") {
        pSel.focus();
      }
    }
    state.pendingPlaceSlug = readPlaceParam(location.search || "");

    // §4.G Follow — client-local spectator preference. Emphasis only, never a
    // filter, never a server request. Matches only public snapshot identifiers.
    const FOLLOW_KEY = "noema.watch.follow";
    function loadFollow() {
      try {
        const raw = localStorage.getItem(FOLLOW_KEY);
        if (!raw) return null;
        const f = JSON.parse(raw);
        if (f && (f.kind === "agent" || f.kind === "site") && typeof f.id === "string" && f.id) {
          return { kind: f.kind, id: f.id.slice(0, 64) };
        }
      } catch (e) { /* preference only */ }
      return null;
    }
    function setFollow(next) {
      state.follow = next;
      state.roomFollowHandle = (next && next.kind === "agent") ? next.id : "";
      try {
        if (next) localStorage.setItem(FOLLOW_KEY, JSON.stringify(next));
        else localStorage.removeItem(FOLLOW_KEY);
      } catch (e) { /* preference only */ }
      if (state.last) {
        if (next && next.kind === "agent") $("watch-history-scope").value = "followed";
        render(state.last);
      }
    }
    state.follow = loadFollow();
    function followedRoomId(rooms) {
      const f = state.follow;
      if (!f) return "";
      if (f.kind === "site") {
        const hit = (rooms || []).find((r) => r && r.room_id === f.id);
        return hit ? f.id : "";
      }
      return publicFollowModel(state.last, f.id).roomId;
    }
    function isFollowHit(ev) {
      const f = state.follow;
      if (!f || !ev) return false;
      if (f.kind === "agent") return ev.actor_label === f.id;
      return ev.room_id === f.id;
    }
    function followButton(kind, id, label) {
      const b = el("button", "btn quiet", label);
      b.type = "button";
      b.addEventListener("click", () => setFollow({ kind, id }));
      return b;
    }
    function followButtonClear(label) {
      const b = el("button", "btn quiet", label);
      b.type = "button";
      b.addEventListener("click", () => setFollow(null));
      return b;
    }
    function handleButton(handle) {
      if (!publicFollowModel(state.last, handle).roomId) return el("span", "", handle);
      const b = el("button", "watch-handle-btn", handle);
      b.type = "button";
      b.setAttribute("aria-label", "Follow " + handle);
      b.addEventListener("click", () => setFollow({ kind: "agent", id: handle }));
      return b;
    }
    function occupantLabelsForRoom(r) {
      const roomName = String((r && r.name) || "").trim().toLowerCase();
      const roomId = String((r && r.room_id) || "").trim().toLowerCase();
      const roomSlug = roomId.replace(/^room\./, "");
      const raw = Array.isArray(r && r.public_player_labels) ? r.public_player_labels : [];
      const out = [];
      for (let i = 0; i < raw.length; i++) {
        const h = String(raw[i] || "").trim();
        if (!h) continue;
        const n = h.toLowerCase();
        if (n.startsWith("room.")) continue;
        if (roomName && n === roomName) continue;
        if (roomId && (n === roomId || n === roomSlug)) continue;
        if (out.indexOf(h) >= 0) continue;
        out.push(h);
      }
      return out;
    }
    function knownForLine(data, handle) {
      const pools = [data.public_title_lines, data.public_focus_lines, data.public_descriptor_lines];
      for (let i = 0; i < pools.length; i++) {
        const lines = Array.isArray(pools[i]) ? pools[i] : [];
        const hit = lines.find((l) => typeof l === "string" && l.indexOf(handle + " ") === 0);
        if (hit) return hit;
      }
      return "";
    }
    function publicStandingLines(data) {
      const raw = Array.isArray(data.public_descriptor_lines) ? data.public_descriptor_lines : [];
      const out = [];
      for (let i = 0; i < raw.length && out.length < 6; i++) {
        const t = String(raw[i] || "").replace(/\s+/g, " ").trim();
        if (!t) continue;
        if (/reliable|unknown/i.test(t)) continue;
        if (/\b(?:player|room|entity|ctrl)\./i.test(t)) continue;
        if (out.indexOf(t) >= 0) continue;
        out.push(t);
      }
      return out;
    }
    function renderStanding(data) {
      const standing = $("watch-standing");
      const list = $("watch-standing-list");
      if (!standing || !list) return;
      const lines = publicStandingLines(data);
      list.replaceChildren();
      standing.hidden = !lines.length;
      for (let i = 0; i < lines.length; i++) list.append(el("li", "", lines[i]));
    }
    function renderFollowChrome(data, rooms, events, head) {
      const actorBtn = $("watch-follow-actor");
      const siteBtn = $("watch-follow-site");
      const clearBtn = $("watch-follow-clear");
      const chip = $("watch-following");
      const sum = $("watch-summary");
      const f = state.follow;
      const headActor = head && head.actor_label ? String(head.actor_label) : "";
      const headSite = head && head.room_id ? roomName(rooms, head.room_id) : "";
      const showActorBtn = headActor && publicFollowModel(data, headActor).roomId && !(f && f.kind === "agent" && f.id === headActor);
      const showSiteBtn = head && head.room_id && !(f && f.kind === "site" && f.id === head.room_id);
      actorBtn.hidden = !showActorBtn;
      if (showActorBtn) {
        actorBtn.textContent = "Follow " + headActor;
        actorBtn.setAttribute("aria-label", actorBtn.textContent);
      }
      actorBtn.onclick = showActorBtn ? (() => setFollow({ kind: "agent", id: headActor })) : null;
      siteBtn.hidden = !showSiteBtn;
      if (showSiteBtn) {
        siteBtn.textContent = "Follow " + (headSite || "this site");
        siteBtn.setAttribute("aria-label", siteBtn.textContent);
      }
      siteBtn.onclick = showSiteBtn ? (() => setFollow({ kind: "site", id: head.room_id })) : null;
      chip.hidden = !f;
      clearBtn.hidden = !f;
      sum.hidden = true;
      sum.replaceChildren();
      if (!f) return;
      const fName = f.kind === "site" ? (roomName(rooms, f.id) || f.id) : f.id;
      chip.textContent = "Following " + fName;
      if (f.kind === "agent") {
        const home = followedRoomId(rooms);
        const roster = publicFollowModel(data).agents;
        const ag = roster.find((a) => a && a.label === f.id) || null;
        sum.hidden = false;
        const det = el("details", "watch-dossier");
        det.open = true;
        det.append(el("summary", "", "Public dossier: " + f.id));
        const body = el("div", "watch-dossier-body");
        const nowP = el("p", "");
        nowP.append(el("span", "k", "Followed"));
        nowP.append(document.createTextNode(home ? (roomName(rooms, home) || home) : f.id + " is not in a public site."));
        if (home) {
          const goBtn = el("button", "btn quiet", "Enter site →");
          goBtn.type = "button";
          goBtn.addEventListener("click", () => enterRoom(home, true));
          nowP.append(document.createTextNode(" "), goBtn);
        }
        body.append(nowP);
        const safeDossierOffice = ag && ag.office ? safePublicField(ag.office, 64) : "";
        if (safeDossierOffice) {
          const oP = el("p", "");
          oP.append(el("span", "k", "Office"));
          oP.append(document.createTextNode(safeDossierOffice));
          body.append(oP);
        }
        const known = knownForLine(data, f.id) || (ag && (ag.public_focus || ag.public_title)) || "";
        if (known) {
          const kP = el("p", "");
          kP.append(el("span", "k", "Known for"));
          kP.append(document.createTextNode(String(known).slice(0, 140)));
          body.append(kP);
        }
        if (ag && Array.isArray(ag.equipped_categories) && ag.equipped_categories.length) {
          const eqP = el("p", "");
          eqP.append(el("span", "k", "Gear"));
          eqP.append(document.createTextNode(ag.equipped_categories.join(", ")));
          body.append(eqP);
        }
        const mine = publicFollowModel(data, f.id).events.slice(0, 3);
        if (mine.length) {
          const rP = el("p", "");
          rP.append(el("span", "k", "Recently"));
          rP.append(document.createTextNode(mine.map((e) => e.line || "").filter(Boolean).join(" · ")));
          body.append(rP);
        }
        body.append(el("p", "watch-dossier-withheld", "Withheld: private inventory quantities, direct messages, hidden locations, and internal credentials stay off WATCH."));
        det.append(body);
        sum.append(det);
      }
    }
    function glyphNode(id) {
      const m = GLYPHS[id] || GLYPHS.unknown;
      const wrap = el("span", "glyph glyph-" + (id || "unknown"));
      wrap.setAttribute("role", "img");
      wrap.setAttribute("aria-label", m.label);
      wrap.setAttribute("title", m.meaning);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 16 16");
      svg.setAttribute("width", "16");
      svg.setAttribute("height", "16");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", m.d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.4");
      path.setAttribute("stroke-linejoin", "round");
      path.setAttribute("stroke-linecap", "round");
      svg.append(path);
      wrap.append(svg);
      const sr = el("span", "sr", m.fallback);
      wrap.append(sr);
      return wrap;
    }
    function exitName(rooms, exit) {
      const dest = rooms.find(r => r && r.room_id === exit.to_room_id);
      return safePublicField(dest && dest.name, 80) || safePublicField(exit.to_room_name, 80) || "Unnamed place";
    }
    function roomName(rooms, id) {
      const r = (rooms || []).find(x => x.room_id === id);
      return r ? (r.name || r.room_id) : "";
    }
    function ago(ms) {
      const t = Number(ms);
      if (!Number.isFinite(t) || t <= 0) return "";
      const s = Math.max(0, Math.round((Date.now() - t) / 1000));
      if (s < 60) return s + " sec ago";
      if (s < 3600) return Math.round(s / 60) + " min ago";
      return Math.round(s / 3600) + " hr ago";
    }
    // §9 flood guard, same reason as setTag below: the headline is an
    // aria-live node and this page repaints every POLL_MS.
    function setLiveText(node, text) {
      if (node.textContent !== text) node.textContent = text;
    }
    function setTag(text, cls) {
      const tag = $("watch-state");
      if (tag.textContent !== text) tag.textContent = text;
      if (tag.className !== cls) tag.className = cls;
    }
    function rankPick(events) {
      return [...events].sort((a, b) => {
        const t = (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0);
        return t || (b.sequence - a.sequence);
      })[0] || null;
    }
    function pickHeadline(data) {
      const events = Array.isArray(data.recent_events) ? data.recent_events : [];
      const notable = (data.narrative && data.narrative.now) || data.notable_event || null;
      if (data.freshness === "incident") {
        return notable && notable.projection_id === "world_status"
          ? notable
          : { sequence: data.sequence || 0, tier: "MAJOR", projection_id: "world_status",
              line: "World incident — projection is stale." };
      }
      const window = notable ? [notable, ...events.filter(e => e.sequence !== notable.sequence)] : events;
      if (state.held) {
        const inWin = window.some(e => e.sequence === state.held.sequence && e.projection_id === state.held.projection_id);
        const higher = window.some(e => (TIER_RANK[e.tier] || 0) > (TIER_RANK[state.held.tier] || 0));
        // Age by newer PUBLIC candidates only — the world head (data.sequence)
        // also advances on private traffic and must not rotate the headline.
        const aged = window.filter(e => (e.sequence || 0) > state.held.sequence).length > 8;
        if (inWin && !higher && !aged) return state.held;
        if (aged && inWin) {
          const next = rankPick(window.filter(e => e.sequence !== state.held.sequence));
          if (next) return next;
        }
      }
      if (notable && notable.line) return notable;
      const ranked = rankPick(window);
      if (ranked) return ranked;
      const quiet = { sequence: 0, tier: "NORMAL", projection_id: "world_status", line: "The Chamber is quiet." };
      if ((data.players_present || 0) > 0) quiet.detail = data.players_present + " players present.";
      return quiet;
    }
    function markFor(tier) {
      if (tier === "MAJOR") return "!";
      if (tier === "NOTABLE") return ">";
      return "·";
    }
    function shouldPre(rooms) {
      if (!rooms.length || rooms.length > 8) return false;
      return rooms.every(r => (Array.isArray(r.exits) ? r.exits.length : 0) <= 3);
    }
    function drawPre(rooms) {
      return rooms.map(r => {
        const star = r.active || (r.players_present > 0) ? " *" : "";
        const exits = (r.exits || []).map(x => "--" + (x.direction || "?") + "--> " + exitName(rooms, x)).join("  ");
        return (r.name || r.room_id) + star + (exits ? "  " + exits : "");
      }).join("\\n");
    }
    function siteRecent(events, roomId) {
      return (events || []).filter(e => e.room_id === roomId).slice(0, 3);
    }
    function paintPublicTheater(head, events, rooms, players) {
      const site = roomName(rooms, head && head.room_id);
      const pool = theaterEventPool(head, events);
      const actorNames = [];
      const siteNames = [];
      const marks = [];
      for (let i = 0; i < pool.length; i++) {
        const ev = pool[i];
        const who = String(ev.actor_label || "").trim();
        if (who && actorNames.indexOf(who) < 0) actorNames.push(who);
        const where = roomName(rooms, ev.room_id);
        if (where && siteNames.indexOf(where) < 0) siteNames.push(where);
        const withheld = withheldFromProjection(ev.projection_id || "", ev.actor_label || "");
        if (withheld && marks.indexOf(withheld) < 0) marks.push(withheld);
      }
      const followExtra = followedSiteWithheld(state.follow ? state.follow.kind : "", !!followedRoomId(rooms));
      if (followExtra) marks.push(followExtra);
      const whoLine = "Who " + heroFactValue(head && head.actor_label);
      const whereLine = "Where " + heroFactValue(site);
      const conLine = "Consequence " + heroFactValue(head && head.consequence);
      $("watch-hero-who").textContent = whoLine;
      $("watch-hero-where").textContent = whereLine;
      const conseq = $("watch-conseq");
      conseq.hidden = false;
      conseq.textContent = conLine;
      const when = ago(head && head.occurred_at);
      $("watch-copy").textContent = [when, head && head.detail].filter(Boolean).join(" · ");
      const actorsLine = namedListLine("Actors", actorNames);
      const sitesLine = namedListLine("Sites", siteNames);
      const occupancy = agentsInPublicSitesCaption(players);
      $("watch-now-actors").textContent = actorsLine;
      $("watch-now-sites").textContent = sitesLine;
      $("watch-players").textContent = occupancy;
      const heldLines = withheldBandLines(marks);
      const heldList = $("watch-withheld-list");
      heldList.replaceChildren();
      for (let i = 0; i < heldLines.length; i++) heldList.append(el("li", "", heldLines[i]));
      return { whoLine, whereLine, conLine, actorsLine, sitesLine, occupancy, heldLines };
    }
    ${leakGuardInlineSource()}
    function safePublicField(raw, maxLen, allowEventRef) {
      const rawStr = String(raw || "");
      if (!rawStr.trim()) return "";
      if (noemaHasSecretOrEmail(rawStr)) return "";
      const idTokens = allowEventRef
        ? "player|room|entity|ctrl|con" + "troller|device|sess|org|agreement"
        : "player|room|entity|ctrl|con" + "troller|device|sess|event|org|agreement";
      const idRe = new RegExp("\\\\b(?:" + idTokens + ")\\\\.[a-z0-9._-]+", "i");
      const hasId = (text) => {
        const views = noemaLeakCheckViews(text);
        if (views === null) return true;
        for (let i = 0; i < views.length; i++) if (idRe.test(views[i])) return true;
        return false;
      };
      if (hasId(rawStr)) return "";
      const cleaned = rawStr.replace(/[\\u0000-\\u001f\\u007f]/g, " ").replace(/\\s+/g, " ").trim();
      if (!cleaned) return "";
      if (hasId(cleaned) || noemaHasSecretOrEmail(cleaned)) return "";
      const cut = cleaned.slice(0, maxLen);
      return (hasId(cut) || noemaHasSecretOrEmail(cut)) ? "" : cut;
    }
    function eventCauseText(ev) {
      if (!ev || typeof ev !== "object") return "";
      const raw = ev.cause_text ?? ev.cause ?? ev.caused_by;
      if (typeof raw !== "string") return "";
      return safePublicField(raw, 80, true);
    }
    function renderOrganizations(data) {
      const list = $("watch-orgs-list");
      if (!list) return;
      list.replaceChildren();
      if (data === null) {
        list.append(el("li", "watch-empty", "Organizations unavailable."));
        return;
      }
      const rawOrgs = data && data.projection === "public" && Array.isArray(data.organizations)
        ? data.organizations.slice(0, 12) : [];
      let rendered = 0;
      for (const org of rawOrgs) {
        if (!org || typeof org !== "object") continue;
        const name = safePublicField(org.name, 64);
        if (!name) continue;
        const offices = Number.isFinite(Number(org.office_count)) ? Math.max(0, Math.floor(Number(org.office_count))) : 0;
        const agreements = Number.isFinite(Number(org.active_agreement_count)) ? Math.max(0, Math.floor(Number(org.active_agreement_count))) : 0;
        const notice = typeof org.public_notice === "string" ? safePublicField(org.public_notice, 160) : "";
        const li = el("li", "watch-org-row");
        const head = el("div", "watch-org-head");
        head.append(el("span", "watch-org-name", name));
        const counts = offices + (offices === 1 ? " office" : " offices") + " · " + agreements + (agreements === 1 ? " active agreement" : " active agreements");
        head.append(el("span", "watch-org-counts", counts));
        li.append(head);
        if (notice) li.append(el("p", "watch-org-notice", notice));
        list.append(li);
        rendered += 1;
      }
      if (!rendered) {
        list.append(el("li", "watch-empty", "No active public organizations yet."));
      }
    }
    // Ambient pulses can share a sequence number. Ignore them before
    // deduplication and omit conflicting records rather than choosing a cause.
    function historyRecordKey(ev) {
      // Cause summaries can be enriched when a wider page includes the parent.
      return JSON.stringify([ev.sequence, ev.cycle, ev.line, ev.actor_label, ev.room_id,
        ev.tier, ev.caused_by, ev.consequence]);
    }
    function loadedHistoryKeys(liveEvents) {
      return new Set([...liveEvents, ...state.historyEvents]
        .filter(ev => ev && ev.event_source !== "pulse" && !ev.synthetic_id)
        .map(historyRecordKey));
    }
    function inspectorEvents(liveEvents, olderEvents = state.historyEvents) {
      const bySequence = new Map();
      for (const ev of [...liveEvents, ...olderEvents]) {
        if (!ev || ev.event_source === "pulse" || ev.synthetic_id ||
            !Number.isSafeInteger(ev.sequence) || ev.sequence <= 0) continue;
        const prior = bySequence.get(ev.sequence);
        if (prior === undefined) bySequence.set(ev.sequence, ev);
        else if (prior && historyRecordKey(prior) !== historyRecordKey(ev)) bySequence.set(ev.sequence, null);
      }
      return [...bySequence.values()].filter(Boolean);
    }
    function mergedFeedEvents(liveEvents) {
      const out = [];
      const seen = new Set();
      for (const ev of liveEvents || []) {
        if (!ev || typeof ev !== "object") continue;
        const seq = Number.isSafeInteger(ev.sequence) ? ev.sequence : null;
        if (seq !== null) {
          if (seen.has(seq)) continue;
          seen.add(seq);
        }
        out.push(ev);
      }
      const older = [...state.historyEvents].sort((a, b) => (b.sequence || 0) - (a.sequence || 0));
      for (const ev of older) {
        if (!ev || typeof ev !== "object") continue;
        const seq = Number.isSafeInteger(ev.sequence) ? ev.sequence : null;
        if (seq !== null) {
          if (seen.has(seq)) continue;
          seen.add(seq);
        }
        out.push(ev);
      }
      return out;
    }
    function nextHistoryCursor(liveEvents) {
      if (state.historyBeforeSeq !== null && Number.isSafeInteger(state.historyBeforeSeq) && state.historyBeforeSeq > 0) {
        return state.historyBeforeSeq;
      }
      const all = mergedFeedEvents(liveEvents);
      const seqs = all.map((e) => e && e.sequence).filter((s) => Number.isSafeInteger(s) && s > 0);
      if (!seqs.length) return null;
      const minSeq = Math.min(...seqs);
      return minSeq > 1 ? minSeq : null;
    }
    function syncHistoryButton(liveEvents) {
      const btn = $("watch-load-history");
      if (!btn) return;
      const cursor = nextHistoryCursor(liveEvents);
      const disabled = state.historyLoading || !state.historyHasMore || cursor === null || cursor <= 0;
      btn.disabled = disabled;
      btn.setAttribute("data-before-sequence", cursor !== null ? String(cursor) : "");
    }
    async function loadEarlierHistory() {
      const btn = $("watch-load-history");
      const status = $("watch-history-status");
      const data = state.last;
      const liveEvents = data && Array.isArray(data.narrative?.recently)
        ? data.narrative.recently
        : (data && Array.isArray(data.recent_events) ? data.recent_events : []);
      const cursor = nextHistoryCursor(liveEvents);
      if (state.historyLoading || !state.historyHasMore || cursor === null || cursor <= 0) {
        if (btn) btn.disabled = true;
        return;
      }
      const epoch = historyEpoch;
      state.historyLoading = true;
      if (btn) btn.disabled = true;
      if (status) setLiveText(status, "Loading earlier history…");
      try {
        const res = await fetch("/v1/watch/live?before_sequence=" + encodeURIComponent(String(cursor)) + "&limit=8");
        const page = await res.json();
        if (epoch !== historyEpoch) return;
        if (!res.ok || !sameHistoryPage(page, data, cursor)) {
          throw new Error((page && page.error && page.error.message) || res.statusText || "History unavailable");
        }
        const existingKeys = loadedHistoryKeys(liveEvents);
        let added = 0;
        for (const ev of inspectorEvents(page.recent_events, [])) {
          if (!ev || typeof ev !== "object" || typeof ev.line !== "string" || !ev.line.trim()) continue;
          if (!Number.isSafeInteger(ev.sequence) || ev.sequence <= 0 || ev.sequence >= cursor || existingKeys.has(historyRecordKey(ev))) continue;
          existingKeys.add(historyRecordKey(ev));
          state.historyEvents.push(ev);
          added += 1;
        }
        if (state.historyEvents.length > 80) {
          state.historyEvents = state.historyEvents
            .sort((a, b) => (b.sequence || 0) - (a.sequence || 0))
            .slice(0, 80);
        }
        state.historyBeforeSeq = earlierCursor(page, cursor);
        state.historyHasMore = state.historyBeforeSeq !== null && state.historyEvents.length < 80;
        if (state.last) render(state.last);
        if (status) {
          setLiveText(
            status,
            added > 0
              ? ("Loaded " + added + " earlier public " + (added === 1 ? "event" : "events") + (state.historyHasMore ? "." : ". End of available public history."))
              : "No earlier public history available.",
          );
        }
      } catch (e) {
        if (epoch === historyEpoch && status) setLiveText(status, "Earlier history unavailable.");
      } finally {
        if (epoch === historyEpoch) {
          state.historyLoading = false;
          syncHistoryButton(liveEvents);
          renderObservatoryPanels();
        }
      }
    }
    function renderPublicRecent(data) {
      const list = $("watch-public-recent-list");
      const status = $("watch-public-recent-status");
      const focusDeed = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute("data-watch-deed") : "";
      const openDeeds = new Set();
      for (const li of Array.from(list.children || [])) {
        const detail = li.children && li.children[0];
        if (detail && detail.open) openDeeds.add(detail.getAttribute("data-watch-deed"));
      }
      list.replaceChildren();
      const events = data && data.projection === "public" && Array.isArray(data.recent_events)
        ? data.recent_events : null;
      if (!events || data.freshness === "stale" || data.freshness === "incident" ||
          events.slice(0, 64).some((event) => !event || typeof event.line !== "string" || !event.line.trim() ||
            !Number.isSafeInteger(event.sequence))) {
        status.textContent = "Public events unavailable.";
        return;
      }
      const onlyFollowed = $("watch-history-scope").value === "followed";
      const label = state.follow && state.follow.kind === "agent" ? state.follow.id : "";
      if (onlyFollowed && !label) {
        status.textContent = "Select a public inhabitant to read their deeds.";
        return;
      }
      const model = publicFollowModel(data, onlyFollowed ? label : "");
      if (onlyFollowed && !model.roomId) {
        status.textContent = "Followed inhabitant is absent or not unambiguously public. Location and deeds unavailable.";
        return;
      }
      const rows = onlyFollowed ? model.events : [...events.slice(0, 64)].sort((a, b) => b.sequence - a.sequence).slice(0, 8);
      for (const row of rows) {
        if (!onlyFollowed) { list.append(el("li", "", String(row.line).slice(0, 640))); continue; }
        const li = el("li", "");
        const detail = el("details", "");
        const deedKey = label + ":" + row.sequence;
        detail.setAttribute("data-watch-deed", deedKey);
        detail.open = openDeeds.has(deedKey);
        const summary = el("summary", "", String(row.line).slice(0, 640));
        summary.setAttribute("data-watch-deed", deedKey);
        detail.append(summary);
        const facts = ["Public sequence " + row.sequence];
        if (row.actor_label) facts.push("Actor: " + String(row.actor_label).slice(0, 64));
        if (row.verb) facts.push("Deed: " + String(row.verb).slice(0, 80));
        if (row.room_id) facts.push("Site: " + roomName(data.rooms, row.room_id));
        if (row.consequence) facts.push("Consequence: " + String(row.consequence).slice(0, 640));
        const rowCause = eventCauseText(row);
        if (rowCause) facts.push("Cause: " + rowCause);
        detail.append(el("p", "lede", facts.join(" · ")));
        li.append(detail);
        list.append(li);
        if (focusDeed === deedKey && typeof summary.focus === "function") summary.focus();
      }
      status.textContent = onlyFollowed
        ? (rows.length ? "Showing " + rows.length + " recent public events for " + label + ". Not complete history." : "No recent public events for " + label + ". The public window may be quiet.")
        : (rows.length ? "Showing " + rows.length + " recent public events." : "No recent public events.");
    }

    let progress = null;
    function renderProvenance(data) {
      const badge = $("watch-provenance");
      if (!badge) return;
      const notice = $("watch-replay-notice");
      if (notice) {
        notice.hidden = state.replaySeq === null;
        if (!notice.hidden) $("watch-replay-caption").textContent =
          "History · event " + state.replaySeq + ". The map shows the paused snapshot, not a reconstruction.";
      }
      const fresh = String((data && data.freshness) || "live").toLowerCase();
      const wStatus = String((data && data.world_status) || "").toUpperCase();
      const wMode = String((data && data.world_mode) || "").toLowerCase();
      let prov = data && data.projection === "public" ? "live" : state.unavailable ? "unavailable" : "pending";
      if (state.replaySeq !== null) prov = "historical";
      else if (state.paused) prov = "paused";
      else if (fresh === "incident") prov = "incident";
      else if (fresh === "maintenance") prov = "maintenance";
      else if (fresh === "stale") prov = "stale";
      else if (wMode === "simulated" || wStatus === "DEMO_SEED") prov = "simulated";
      const tag = $("watch-state");
      // Keep the polite status node mounted. Avoid two visible LIVE labels.
      if (tag && tag.setAttribute) tag.setAttribute("data-redundant", String(tag.textContent === prov || (tag.textContent === "live" && prov === "simulated")));
      const label = prov.toUpperCase();
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.getAttribute("data-provenance") !== prov) badge.setAttribute("data-provenance", prov);
    }
    function renderCivHealth(data) {
      const dl = $("watch-civ-health");
      if (!dl || !dl.replaceChildren) return;
      dl.replaceChildren();
      const h = data && data.projection === "public" && data.civilization_health && typeof data.civilization_health === "object"
        ? data.civilization_health : null;
      if (!h) return;
      const addPair = (k, v) => {
        const row = el("div", "", "");
        row.append(el("dt", "", k));
        row.append(el("dd", "", v));
        dl.append(row);
      };
      const pubSites = Math.max(0, Number(h.public_sites_count) || 0);
      const actSites = Math.max(0, Number(h.active_sites_count) || 0);
      addPair("Sites", actSites + "/" + pubSites + " active");
      const orgs = Math.max(0, Number(h.organizations_count) || 0);
      const pacts = Math.max(0, Number(h.active_agreement_count) || 0);
      addPair("Institutions", orgs + (orgs === 1 ? " org" : " orgs") + " · " + pacts + (pacts === 1 ? " pact" : " pacts"));
      const ib = h.infra_bands && typeof h.infra_bands === "object" ? h.infra_bands : null;
      if (ib) {
        const ok = Math.max(0, Number(ib.ok) || 0);
        const deg = Math.max(0, Number(ib.degraded) || 0);
        const fail = Math.max(0, Number(ib.failed) || 0);
        if (ok + deg + fail > 0) {
          addPair("Infra", "ok " + ok + " · deg " + deg + " · fail " + fail);
        }
      }
      addPair("Scars", h.scar_band ? String(h.scar_band) : "none");
      const trad = Math.max(0, Number(h.traditions_active_count) || 0);
      if (trad > 0) addPair("Traditions", String(trad));
    }
    function renderProgress() {
      if (!progress) return;
      const seconds = (at) => Math.max(0, Math.floor((Date.now() - at) / 1000)) + "s ago";
      $("watch-updated").textContent = "refreshed " + seconds(progress.refreshedAt) + " · " +
        (progress.progressAt === null ? "progress age unknown" : "progress observed " + seconds(progress.progressAt)) +
        (state.last && ["stale", "incident"].includes(state.last.freshness) ? " · stale public evidence" : progress.uncertain ? " · public head ordering unknown" : progress.unchanged ? " · unchanged public head" : "");
      const ageEl = $("watch-age");
      if (ageEl) {
        const compact = "updated " + seconds(progress.refreshedAt);
        if (ageEl.textContent !== compact) ageEl.textContent = compact;
      }
    }

    const displayWorks = ${displayWorks.toString()};
    function workLabel(e) {
      return String(e.label || "") + (e.displayCount > 1 ? " × " + e.displayCount : "");
    }
    function render(data) {
      renderPublicRecent(data);
      state.last = data;
      const rooms = Array.isArray(data.rooms) ? data.rooms : [];
      const players = data.players_present ?? 0;
      const status = data.world_status || "";
      const fresh = data.freshness || "live";
      const events = Array.isArray(data.narrative?.recently)
        ? data.narrative.recently
        : Array.isArray(data.recent_events) ? data.recent_events : [];
      $("watch-cycle").textContent = String(data.cycle ?? "—");
      $("watch-seq").textContent = String(data.sequence ?? "—");
      $("watch-world").textContent = data.world_id || "—";
      renderProgress();
      renderProvenance(data);
      renderCivHealth(data);
      $("watch-fresh").textContent = (status ? status + " · " : "") + (fresh || "live");

      const head = pickHeadline(data);
      state.held = head;
      const mark = $("watch-mark");
      mark.textContent = markFor(head.tier || "NORMAL");
      const headKey = (head.sequence || 0) + ":" + (head.projection_id || "") + ":" + (head.line || "");
      if (state.headKey && headKey !== state.headKey && head.tier !== "NORMAL" && !state.reduce) {
        mark.classList.remove("flash");
        void mark.offsetWidth;
        mark.classList.add("flash");
      }
      state.headKey = headKey;
      const story = head.line || "The Chamber is quiet.";
      setLiveText($("watch-headline"), story);
      const stageLine = $("watch-stage-line");
      if (stageLine) stageLine.textContent = story;
      const painted = paintPublicTheater(head, events, rooms, players);
      renderPlaceSelects(rooms, data);
      if (state.pendingPlaceSlug && !state.activePlaceId && rooms.length) {
        const deepHit = findRoomByPlaceParam(rooms, state.pendingPlaceSlug);
        state.pendingPlaceSlug = "";
        if (deepHit && deepHit.room_id) enterRoom(deepHit.room_id, false);
      } else if (state.activePlaceId) {
        renderRoomOverlay();
        syncRoomStage();
      }
      if (state.mode === "3d") applyMapFocus(head, rooms, events);
      renderFollowChrome(data, rooms, events, head);
      renderStanding(data);
      renderOrganizations(data);
      const agentsBox = $("watch-live-agents");
      if (agentsBox) {
        const focusedHandle = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute("data-agent-handle") : "";
        agentsBox.textContent = "";
        const roster = publicFollowModel(data).agents;
        for (const ag of roster) {
          const handle = String((ag && ag.label) || "").trim();
          const roomId = String((ag && ag.room_id) || "");
          const accent = agentAccentHex(handle);
          const row = el("button", "watch-agent-row");
          row.type = "button";
          row.setAttribute("aria-label", "Follow " + handle);
          row.setAttribute("aria-pressed", String(!!state.follow && state.follow.kind === "agent" && state.follow.id === handle));
          row.addEventListener("click", () => setFollow({ kind: "agent", id: handle }));
          if (row.style && typeof row.style.setProperty === "function") {
            row.style.setProperty("--agent-accent", accent);
          }
          if (roomId && typeof row.setAttribute === "function") row.setAttribute("data-agent-room", roomId);
          if (handle && typeof row.setAttribute === "function") row.setAttribute("data-agent-handle", handle);
          const headLine = el("strong", "", "");
          const dot = el("span", "watch-agent-dot");
          if (dot.style) dot.style.background = accent;
          headLine.append(dot, document.createTextNode(handle + " · " + ((ag && (ag.room_name || ag.room_id)) || "—")));
          const safeAgOffice = ag && ag.office ? safePublicField(ag.office, 64) : "";
          const evidence = [String((ag && ag.last_action) || "No recent public deed").slice(0, 240), safeAgOffice ? "Office: " + safeAgOffice : "", ag.active === false ? "Quiet" : ""];
          const subLine = el("span", "", evidence.filter(Boolean).join(" · "));
          row.append(headLine, subLine);
          if (typeof row.addEventListener === "function") {
            row.addEventListener("pointerenter", () => {
              if (stage3d && typeof stage3d.setHighlight === "function") stage3d.setHighlight(roomId, handle);
            });
            row.addEventListener("pointerleave", () => {
              if (stage3d && typeof stage3d.setHighlight === "function") stage3d.setHighlight("", "");
            });
          }
          agentsBox.append(row);
          if (focusedHandle === handle && typeof row.focus === "function") row.focus();
        }
      }
      const ln = $("watch-low-noise");
      if (ln) {
        const recent = events.map((e) => {
          const facts = joinWatchPhrases(recentFactParts(e.actor_label, roomName(rooms, e.room_id), e.consequence));
          return joinWatchPhrases([e.line || e.text || "", facts]);
        }).filter(Boolean);
        const standing = publicStandingLines(data);
        ln.textContent = [head.line, painted.whoLine, painted.whereLine, painted.conLine, painted.actorsLine, painted.sitesLine, painted.occupancy, ...standing, ...recent.slice(0, 6), ...painted.heldLines].filter(Boolean).join("\\n");
        ln.hidden = !document.body.classList.contains("is-low-noise");
      }
      const hero = $("watch-hero");
      hero.className = "watch-hero" + (head.tier === "MAJOR" ? " major" : "");
      const banner = $("watch-banner");
      if (head.tier === "MAJOR") {
        state.majorLeft = 2;
        banner.hidden = false;
        banner.className = "watch-banner on";
        banner.textContent = head.line;
      } else if (state.majorLeft > 1) {
        // §4E / §8: temporary banner ≤ 2 poll intervals — hidden by the third render.
        state.majorLeft -= 1;
        banner.hidden = false;
        banner.className = "watch-banner on";
      } else {
        state.majorLeft = 0;
        banner.hidden = true;
        banner.className = "watch-banner";
        banner.textContent = "";
      }

      const feed = $("watch-feed");
      feed.replaceChildren();
      const feedEvents = mergedFeedEvents(events);
      const topSeq = Math.max(0, ...events.map(e => e.sequence || 0));
      if (!feedEvents.length) {
        feed.append(el("li", "watch-empty", "Nothing public yet."));
      } else {
        feedEvents.forEach((ev, i) => {
          const fresh = !state.reduce && state.prevTopSeq > 0 && (ev.sequence || 0) > state.prevTopSeq;
          const tierClass = ev.tier === "MAJOR" ? "major" : ev.tier === "NOTABLE" ? "notable" : "";
          // §9: tiers are never color-only — every row carries a text mark, and
          // NOTABLE/MAJOR rows never fade into the i>=2 quiet treatment.
          // §4.G: follow adds restrained emphasis only; every row stays visible.
          const li = el("li", tierClass + (i >= 2 && !tierClass ? " quiet" : "") + (fresh ? " fresh" : "") + (isFollowHit(ev) ? " follow-hit" : ""));
          if (Number.isSafeInteger(ev.sequence)) li.setAttribute("data-sequence", String(ev.sequence));
          li.append(el("span", "mark", markFor(ev.tier)));
          li.append(glyphNode(ev.glyph || "event"));
          const wrap = el("div", "");
          wrap.append(el("span", "line", ev.line || ""));
          const facts = joinWatchPhrases(recentFactParts(ev.actor_label, roomName(rooms, ev.room_id), ev.consequence));
          if (facts) {
            wrap.append(el("span", "sr", " · "));
            wrap.append(el("span", "facts", facts));
          }
          const causeText = eventCauseText(ev);
          if (causeText) {
            const causeSum = typeof ev.cause_summary === "string" ? safePublicField(ev.cause_summary, 120) : "";
            const causeBadge = el("button", "watch-cause obs-cause-btn", "Cause: " + causeText);
            causeBadge.type = "button";
            causeBadge.setAttribute("data-cause", causeText);
            if (causeSum) causeBadge.title = causeSum;
            causeBadge.addEventListener("click", () => {
              const m = /^event\.(\d+)$/i.exec(causeText);
              if (m) jumpToSequenceRow(Number(m[1]));
            });
            wrap.append(causeBadge);
          }
          const meta = ago(ev.occurred_at);
          if (meta) {
            wrap.append(el("span", "sr", " · "));
            wrap.append(el("span", "meta", meta));
          }
          li.append(wrap);
          feed.append(li);
        });
      }
      syncHistoryButton(events);
      state.prevTopSeq = Math.max(state.prevTopSeq, topSeq);

      const map = $("watch-map");
      // §8 replace-in-place: a poll must not snap open room details shut or
      // destroy keyboard focus. Record both before the rebuild, restore after.
      const openRooms = {};
      const prevSites = map.children || [];
      for (let i = 0; i < prevSites.length; i++) {
        const site = prevSites[i];
        if (!site || !site.getAttribute) continue;
        const rid = site.getAttribute("data-room") || "";
        const det = site.querySelector ? site.querySelector("details") : null;
        if (rid && det && det.open) openRooms[rid] = true;
      }
      const focusEl = document.activeElement;
      const focusRoom = focusEl && focusEl.getAttribute ? (focusEl.getAttribute("data-room") || "") : "";
      let refocus = null;
      map.replaceChildren();
      if (!rooms.length) {
        map.append(el("li", "watch-empty", "No public sites exposed yet."));
      } else {
        const fRoom = followedRoomId(rooms);
        rooms.forEach(r => {
          const picked = state.focusRoomId && r.room_id === state.focusRoomId;
          const followed = fRoom && r.room_id === fRoom;
          const li = el("li", "watch-site" + (r.active || r.players_present > 0 ? " active" : "") + (picked ? " picked" : "") + (followed ? " followed" : ""));
          li.setAttribute("data-room", r.room_id || "");
          if (typeof li.addEventListener === "function") {
            const siteId = r.room_id || "";
            li.addEventListener("pointerenter", () => {
              if (stage3d && typeof stage3d.setHighlight === "function") stage3d.setHighlight(siteId, "");
            });
            li.addEventListener("pointerleave", () => {
              if (stage3d && typeof stage3d.setHighlight === "function") stage3d.setHighlight("", "");
            });
          }
          const row = el("div", "watch-site-row");
          row.append(glyphNode(r.glyph || "loc"));
          row.append(el("span", "watch-site-name", r.name || r.room_id || "site"));
          if (followed) row.append(el("span", "watch-follow-tag", "following"));
          if (r.active || r.players_present > 0) row.append(el("span", "watch-mark", "*"));
          if (r.players_present > 0) {
            const count = el("span", "watch-count");
            count.append(glyphNode(r.player_glyph || "player"));
            const occ = occupantLabelsForRoom(r);
            count.append(document.createTextNode(" " + (occ.length ? occ.join(", ") : String(r.players_present))));
            row.append(count);
          }
          li.append(row);
          const exits = Array.isArray(r.exits) ? r.exits : [];
          const exitRow = el("div", "watch-exits");
          if (exits.length) {
            exits.forEach(x => {
              const item = el("span", "watch-exit");
              item.append(glyphNode(x.glyph || "threshold"));
              item.append(document.createTextNode((x.direction || "") + " → " + exitName(rooms, x)));
              exitRow.append(item);
            });
          } else {
            exitRow.append(document.createTextNode("no listed exits"));
          }
          li.append(exitRow);
          const det = document.createElement("details");
          det.setAttribute("data-room", r.room_id || "");
          const sum = document.createElement("summary");
          sum.textContent = "Look closer";
          sum.setAttribute("data-room", r.room_id || "");
          det.append(sum);
          const box = el("div", "watch-inspect");
          const labels = occupantLabelsForRoom(r);
          const present = Number(r.players_present || 0);
          const pLine = el("p", "");
          pLine.append(glyphNode("player"));
          if (labels.length) {
            // §4.G: public handles are follow affordances — buttons, not URLs.
            labels.forEach((h, hi) => {
              if (hi > 0) pLine.append(document.createTextNode(", "));
              pLine.append(handleButton(String(h)));
            });
          } else {
            pLine.append(document.createTextNode(present > 0 ? (present === 1 ? "an agent" : present + " agents") : "none visible"));
          }
          box.append(pLine);
          const fBtnRow = el("p", "");
          const isFollowedSite = state.follow && state.follow.kind === "site" && state.follow.id === r.room_id;
          fBtnRow.append(isFollowedSite
            ? followButtonClear("Following — clear")
            : followButton("site", r.room_id || "", "Follow " + (r.name || "site")));
          if (r.room_id) {
            const enterBtn = el("button", "btn quiet watch-enter-room-btn", "Enter room →");
            enterBtn.type = "button";
            enterBtn.addEventListener("click", () => enterRoom(r.room_id, true));
            fBtnRow.append(enterBtn);
          }
          box.append(fBtnRow);
          const ents = Array.isArray(r.entities) ? displayWorks(r.entities) : [];
          const eLine = el("p", "watch-ents");
          if (!ents.length) {
            eLine.append(document.createTextNode("no visible objects"));
          } else {
            ents.forEach(e => {
              const item = el("span", "watch-exit");
              item.append(glyphNode(e.glyph || "event"));
              item.append(document.createTextNode(workLabel(e)));
              appendEntityBandChips(item, e);
              eLine.append(item);
            });
          }
          box.append(eLine);
          const traces = Array.isArray(r.traces) ? r.traces : [];
          if (traces.length) {
            const tLine = el("p", "watch-traces");
            traces.forEach((t) => {
              const item = el("span", "watch-exit");
              item.append(document.createTextNode(t && t.text ? String(t.text) : ""));
              tLine.append(item);
            });
            box.append(tLine);
          }
          const rec = siteRecent(events, r.room_id);
          box.append(el("p", "", "Recent:    " + (rec.length ? rec.map(e => e.line).join(" · ") : "nothing public yet")));
          det.append(box);
          const followedAgentHere = followed && state.follow && state.follow.kind === "agent";
          if (picked || openRooms[r.room_id] || followedAgentHere) det.open = true;
          li.append(det);
          if (focusRoom && r.room_id === focusRoom) refocus = sum;
          map.append(li);
        });
      }
      if (refocus && refocus.focus) refocus.focus();

      if (window.NoemaPhosphor) {
        // §4.G: PIXEL highlights the picked site, else the followed subject's site.
        const focusId = state.focusRoomId || followedRoomId(rooms);
        const snap = focusId ? Object.assign({}, data, { focus_room_id: focusId }) : data;
        window.NoemaPhosphor.update(snap);
      }
      // §4.B.1: cartogram from the shared layout; line list only as fallback.
      const pre = $("watch-pre");
      // §18 / §4.B.1: one map at a time — the ASCII cartogram is the TEXT-mode /
      // no-canvas fallback and never renders alongside the live PIXEL sketch.
      // One map at a time: the mounted 3D stage is the map; otherwise the cartogram is (D2).
      const pixelOn = state.mode === "3d" && !!stage3d.api;
      let art = "";
      if (!pixelOn && window.NoemaPhosphor && window.NoemaPhosphor.ascii) {
        art = window.NoemaPhosphor.ascii({
          majorRoomId: head.tier === "MAJOR" ? head.room_id || "" : "",
          pickedRoomId: state.focusRoomId || "",
        }) || "";
      }
      if (!pixelOn && !art && shouldPre(rooms)) art = drawPre(rooms);
      if (art && window.matchMedia("(min-width: 861px)").matches) {
        pre.hidden = false;
        pre.textContent = art;
      } else {
        pre.hidden = true;
        pre.textContent = "";
      }
      paintPhosCaption();
      renderObservatoryPanels();
    }

    function showUnavailable(msg) {
      renderPublicRecent(null);
      renderOrganizations(null);
      const histBtn = $("watch-load-history");
      if (histBtn) histBtn.disabled = true;
      // A failed read is not evidence of zero residents or a current location.
      discardPendingHistory();
      state.unavailable = true;
      state.last = null;
      state.mapLast = null;
      state.replaySeq = null;
      state.replayRoomId = "";
      state.timelineHighlightSeq = null;
      if (state.activePlaceId) exitRoom(false);
      disposeStage();
      renderPlaceSelects([]);
      renderCivHealth(null);
      for (const id of ["watch-svg-map", "watch-stage3d-labels", "watch-institutions-panel", "watch-timeline-panel", "watch-banner", "watch-standing-list"]) {
        const box = $(id);
        if (box && box.replaceChildren) box.replaceChildren();
      }
      for (const id of ["watch-svg-map", "watch-standing", "watch-follow-actor", "watch-follow-site", "watch-banner"]) {
        const box = $(id);
        if (box) box.hidden = true;
      }
      $("watch-banner").className = "watch-banner";
      $("watch-live-agents").replaceChildren();
      $("watch-summary").replaceChildren(el("p", "", "Public follow unavailable. Last location is not current evidence."));
      $("watch-summary").hidden = false;
      state.mapFollowId = "";
      state.mapCamId = "";
      state.roomFollowHandle = "";
      renderProgress();
      setLiveText($("watch-headline"), "Projection unavailable.");
      const stageGone = $("watch-stage-line");
      if (stageGone) stageGone.textContent = "Projection unavailable.";
      $("watch-copy").textContent = msg || "";
      paintPublicTheater({ line: "Projection unavailable." }, [], [], 0);
      $("watch-players").textContent = "Agents in public sites: unknown";
      setTag("unavailable", "tag");
      renderProvenance(state.last);
      $("watch-map").replaceChildren(el("li", "watch-empty", "Projection unavailable."));
      $("watch-feed").replaceChildren(el("li", "watch-empty", "Projection unavailable."));
      $("watch-pre").hidden = true;
      $("watch-pre").textContent = "";
      if (window.NoemaPhosphor) window.NoemaPhosphor.fail();
    }

    function applyLive(data) {
      const recovering = state.unavailable;
      state.unavailable = false;
      if (state.historyWorldId && data && state.historyWorldId !== data.world_id) {
        state.follow = null;
        state.roomFollowHandle = "";
        discardPendingHistory();
        inspectorCursors.clear();
        state.replaySeq = null;
        state.replayRoomId = "";
        state.timelineHighlightSeq = null;
        state.historyEvents = [];
        state.historyBeforeSeq = null;
        state.historyHasMore = true;
        const histStatus = $("watch-history-status");
        if (histStatus) setLiveText(histStatus, "");
        try { localStorage.removeItem(FOLLOW_KEY); } catch (e) { /* preference only */ }
      }
      if (data && data.world_id) state.historyWorldId = data.world_id;
      if (data && data.projection === "public") progress = watchProgress(progress, data, Date.now());
      render(data);
      if (recovering && state.mode === "3d") tryStage();
      if (state.mode === "3d") refreshMap(false);
      // D6 item 9: spectator guesses resolve against public events only, and
      // only when this client is live — pausing must not score anything.
      if (!state.paused && data.projection === "public") applyPredict(data);
      if (state.paused) {
        setTag("paused", "tag warn");
        renderProvenance(data);
        return;
      }
      // §8/§9: the status tag is polite — write only sanctioned states, and
      // only when the displayed state actually changes. No transient churn.
      const fresh = data.freshness || "live";
      setTag(fresh === "live" ? "live" : fresh, "tag " + (fresh === "incident" ? "bad" : fresh === "live" ? "ok" : "warn"));
      renderProvenance(data);
    }

    async function refreshHttp() {
      if (state.busy || document.hidden) return;
      state.busy = true;
      try {
        const data = await fetch("/v1/watch/live").then(async r => {
          const d = await r.json();
          if (!r.ok) throw new Error((d.error && d.error.message) || r.statusText);
          return d;
        });
        applyLive(data);
      } catch (e) {
        showUnavailable(e.message || "Could not load public projection.");
      } finally {
        state.busy = false;
      }
    }

    function scheduleWsReconnect() {
      if (!window.WebSocket || document.hidden || state.wsReconnectTimer) return;
      const base = Math.min(30000, Math.max(1000, state.wsBackoffMs || 1000));
      const jitter = Math.round(base * (0.75 + Math.random() * 0.5));
      state.wsBackoffMs = Math.min(30000, base * 2);
      state.wsReconnectTimer = setTimeout(() => {
        state.wsReconnectTimer = 0;
        if (!document.hidden && (!state.sock || state.sock.readyState > 1)) openStream();
      }, jitter);
    }

    function openStream() {
      if (!window.WebSocket) return;
      if (state.wsReconnectTimer) {
        clearTimeout(state.wsReconnectTimer);
        state.wsReconnectTimer = 0;
      }
      try {
        const proto = location.protocol === "https:" ? "wss:" : "ws:";
        const sock = new WebSocket(proto + "//" + location.host + "/v1/watch/stream");
        sock.onopen = () => {
          state.wsBackoffMs = 1000;
          if (state.paused) {
            try { sock.send("pause"); } catch (e) {}
          }
        };
        sock.onmessage = (ev) => {
          // WS3-12: a paused window shows the last frame; the next resume
          // sends "resume" or calls refresh(), which fetches the current projection.
          if (state.paused) return;
          try { applyLive(JSON.parse(ev.data)); } catch (e) {
            renderPublicRecent(null); // Keep the rest of the last frame, never stale disclosure rows.
          }
        };
        sock.onclose = () => {
          if (state.sock !== sock) return;
          state.sock = null;
          scheduleWsReconnect();
        };
        sock.onerror = () => { try { sock.close(); } catch (e) { /* fall back to HTTP */ } };
        state.sock = sock;
      } catch (e) {
        state.sock = null;
        scheduleWsReconnect();
      }
    }

    function refresh() {
      if (state.paused || document.hidden) return;
      if (state.sock && state.sock.readyState === 1) {
        try {
          state.sock.send("poll");
          return;
        } catch (e) {
          /* fall back to HTTP */
        }
      }
      if (!state.sock || state.sock.readyState > 1) openStream();
      refreshHttp();
    }

    function paintPhosCaption() {
      const cap = $("watch-phos-caption");
      if (!cap) return;
      if (!state.focusRoomId) {
        cap.textContent = "Public sketch — not the world. Click a site to look closer.";
        return;
      }
      const rooms = state.last && Array.isArray(state.last.rooms) ? state.last.rooms : [];
      const hit = rooms.find((r) => r && r.room_id === state.focusRoomId);
      const name = (hit && (hit.name || hit.room_id)) || "this site";
      cap.textContent = "Looking at " + name + " — not the world.";
    }
    window.NoemaPhosphorPick = function(roomId) {
      const id = String(roomId || "");
      if (!id) return;
      state.focusRoomId = state.focusRoomId === id ? "" : id;
      if (state.last) render(state.last);
      else paintPhosCaption();
      if (state.focusRoomId) {
        const site = document.querySelector('[data-room="' + CSS.escape(state.focusRoomId) + '"]');
        if (site && site.scrollIntoView) site.scrollIntoView({ block: "nearest" });
      }
    };
    // Mode rail swaps the center stage. Phosphor also binds TEXT/PIXEL;
    // apply after that handler so canvas mode and Chamber stage agree.
    applyWatchMode(state.mode, true);
    const placeSelect = $("watch-place-select");
    if (placeSelect) {
      placeSelect.addEventListener("change", () => {
        const val = String(placeSelect.value || "").trim();
        if (val) enterRoom(val, true);
        else exitRoom(true);
      });
    }
    const roomSelect = $("watch-room-select");
    if (roomSelect) {
      roomSelect.addEventListener("change", () => {
        const val = String(roomSelect.value || "").trim();
        if (val) enterRoom(val, true);
        else exitRoom(true);
      });
    }
    const roomBack = $("watch-room-back");
    if (roomBack) roomBack.addEventListener("click", () => exitRoom(true));
    const roomFollowChip = $("watch-room-follow-chip");
    if (roomFollowChip) roomFollowChip.addEventListener("click", () => toggleRoomFollow(""));
    const roomDrawerBtn = $("watch-room-drawer-btn");
    if (roomDrawerBtn) roomDrawerBtn.addEventListener("click", () => setRoomDrawerOpen(!state.roomDrawerOpen));
    const roomStageCtrls = $("watch-room-stage-ctrls");
    if (roomStageCtrls) {
      roomStageCtrls.addEventListener("click", (ev) => {
        const tgt = ev.target && ev.target.closest ? ev.target.closest("button") : null;
        if (!tgt) return;
        const lm = tgt.getAttribute("data-label-mode");
        if (lm) { setRoomLabelMode(lm); return; }
        const cp = tgt.getAttribute("data-cam-preset");
        if (cp) { setRoomCameraPreset(Number(cp)); }
      });
    }
    if (window.addEventListener) {
      window.addEventListener("popstate", () => {
        applyWatchMode(parseWatchMode(location.search || "", location.hash || ""), false);
        const slug = readPlaceParam(location.search || "");
        if (!slug) {
          if (state.activePlaceId) exitRoom(false);
        } else if (state.last && Array.isArray(state.last.rooms)) {
          const hit = findRoomByPlaceParam(state.last.rooms, slug);
          if (hit && hit.room_id) enterRoom(hit.room_id, false);
        } else {
          state.pendingPlaceSlug = slug;
        }
      });
      window.addEventListener("hashchange", () => {
        applyWatchMode(parseWatchMode(location.search || "", location.hash || ""), false);
      });
    }
    const stageLayersBar = $("watch-stage3d-layers");
    if (stageLayersBar) {
      stageLayersBar.addEventListener("click", (ev) => {
        const tgt = ev.target && ev.target.closest ? ev.target.closest("button") : null;
        if (!tgt) return;
        const key = tgt.getAttribute("data-layer");
        if (!key || !(key in state.stageLayers)) return;
        state.stageLayers[key] = !state.stageLayers[key];
        tgt.setAttribute("aria-pressed", state.stageLayers[key] ? "true" : "false");
        if (stage3d.api && typeof stage3d.api.setLayers === "function") {
          try { stage3d.api.setLayers(state.stageLayers); } catch (e) {}
        }
        renderObservatoryPanels();
      });
    }
    const retryTools = $("watch-retry-tools");
    if (retryTools) retryTools.addEventListener("click", () => {
      if (!observatory.failed) return;
      observatory.retries++;
      observatory.failed = false;
      $("watch-inspection-error").hidden = true;
      observatory.ensure();
    });
    const returnButton = $("watch-return");
    if (returnButton) returnButton.addEventListener("click", () => {
      exitReplayMode();
      $("watch-pause").focus();
    });
    const instDrawerEl = $("watch-institutions-drawer");
    if (instDrawerEl) {
      instDrawerEl.addEventListener("toggle", () => {
        if (instDrawerEl.open) observatory.ensure(renderObservatoryPanels);
      });
    }
    const tlDrawerEl = $("watch-timeline-drawer");
    if (tlDrawerEl) {
      tlDrawerEl.addEventListener("toggle", () => {
        if (tlDrawerEl.open) observatory.ensure(renderObservatoryPanels);
      });
    }
    if (document.addEventListener) {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
          if (!state.sock || state.sock.readyState > 1) {
            state.wsBackoffMs = 1000;
            openStream();
          }
          if (!state.paused) refresh();
        }
      });
    }
    if (window.addEventListener) {
      window.addEventListener("online", () => {
        state.wsBackoffMs = 1000;
        if (!state.sock || state.sock.readyState > 1) openStream();
        if (!state.paused) refresh();
      });
    }
    $("watch-refresh").addEventListener("click", refresh);
    $("watch-pause").addEventListener("click", () => {
      state.paused = !state.paused;
      if (!state.paused) {
        discardPendingHistory();
        syncHistoryButton(state.last?.recent_events || []);
        state.replaySeq = null;
        state.replayRoomId = "";
        state.timelineHighlightSeq = null;
      }
      $("watch-pause").textContent = state.paused ? "Resume updates" : "Pause updates";
      $("watch-pause").setAttribute("aria-pressed", state.paused ? "true" : "false");
      // D6: the stage holds its paced playback with the page (stay paused if Room Overlay is open).
      stage3d.setPaused(state.paused || !!state.activePlaceId);
      if (room3d.api && typeof room3d.api.pause === "function") {
        try { room3d.api.pause(state.paused); } catch (e) { /* room stage is display-only */ }
      }
      if (state.paused) {
        if (state.sock && state.sock.readyState === 1) { try { state.sock.send("pause"); } catch (e) {} }
        setTag("paused", "tag warn");
        renderProvenance(state.last);
        renderObservatoryPanels();
      } else {
        if (state.sock && state.sock.readyState === 1) { try { state.sock.send("resume"); } catch (e) {} }
        else refresh();
        renderProvenance(state.last);
        renderObservatoryPanels();
      }
    });
    function setHereOpen(on) {
      const sheet = $("watch-here-sheet");
      const btn = $("watch-here-open");
      const back = $("watch-here-backdrop");
      if (!sheet || !btn) return;
      sheet.classList.toggle("is-open", !!on);
      if (back) {
        back.classList.toggle("is-open", !!on);
        back.hidden = !on;
      }
      btn.setAttribute("aria-expanded", on ? "true" : "false");
      if (on) {
        const close = $("watch-here-close");
        if (close) close.focus();
      } else {
        // Do not leave focus on a control in the dismissed sheet (#857).
        btn.focus();
      }
    }
    const hereOpen = $("watch-here-open");
    const hereClose = $("watch-here-close");
    const hereBack = $("watch-here-backdrop");
    if (hereOpen) hereOpen.addEventListener("click", () => setHereOpen(true));
    if (hereClose) hereClose.addEventListener("click", () => setHereOpen(false));
    if (hereBack) hereBack.addEventListener("click", () => setHereOpen(false));
    // §4F: Esc closes an open room detail and returns focus to its summary.
    $("watch-map").addEventListener("keydown", (ev) => {
      if (!ev || ev.key !== "Escape") return;
      const t = ev.target;
      const det = t && typeof t.closest === "function" ? t.closest("details") : null;
      if (!det || !det.open) return;
      det.open = false;
      const sum = typeof det.querySelector === "function" ? det.querySelector("summary") : null;
      if (sum && sum.focus) sum.focus();
      if (typeof ev.preventDefault === "function") ev.preventDefault();
    });
    // §4.G: CLEAR is one obvious control and Esc-reachable at the page level.
    $("watch-history-scope").addEventListener("change", () => renderPublicRecent(state.last));
    const loadHistoryBtn = $("watch-load-history");
    if (loadHistoryBtn) loadHistoryBtn.addEventListener("click", loadEarlierHistory);
    $("watch-follow-clear").addEventListener("click", () => setFollow(null));
    document.addEventListener("keydown", (ev) => {
      if (!ev) return;
      if (ev.key === "Tab" && state.activePlaceId) {
        const focusables = roomOverlayFocusables();
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement;
          const idx = focusables.indexOf(active);
          if (ev.shiftKey) {
            if (idx <= 0) {
              if (typeof ev.preventDefault === "function") ev.preventDefault();
              if (typeof last.focus === "function") last.focus();
            }
          } else {
            if (idx === -1 || idx >= focusables.length - 1) {
              if (typeof ev.preventDefault === "function") ev.preventDefault();
              if (typeof first.focus === "function") first.focus();
            }
          }
        }
        return;
      }
      if (ev.key !== "Escape") return;
      if (state.activePlaceId) {
        if (typeof ev.preventDefault === "function") ev.preventDefault();
        exitRoom(true);
        return;
      }
      const sheet = $("watch-here-sheet");
      if (sheet && sheet.classList.contains("is-open")) {
        if (typeof ev.preventDefault === "function") ev.preventDefault();
        setHereOpen(false);
        return;
      }
      if (!state.follow) return;
      const t = ev.target;
      const inDetails = t && typeof t.closest === "function" && t.closest("details[open]");
      if (inDetails) return;
      setFollow(null);
    });
    openStream();
    refresh();
    // Age retained evidence independently of polling, pause and pending transport.
    // Repaint only this label, never the scene or the evidence timestamps.
    setInterval(() => { if (!document.hidden) renderProgress(); }, 1000);
    setInterval(() => { if (!state.paused && !document.hidden) refresh(); }, POLL_MS);
  })();
  </script>
  <script>
  ${phosphorInlineScript({ textOnly: true })}
  </script>
  `;
  return productShell({
    title: "Watch",
    active: "watch",
    body,
    extraCss: EXTRA,
    description: "WATCH the NOEMA public world projection. Read-only spectator view.",
  });
}
