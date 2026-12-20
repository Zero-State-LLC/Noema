import { STAGE_VIEW_CSS } from "./watch-stage-view";

export const WATCH_STYLES = `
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
  background:var(--void);color:var(--ink);font:550 .74rem/1.4 var(--font-mono);
  letter-spacing:.1em;text-transform:uppercase;
  animation:banner-in 240ms var(--ease) 1 both;
}
@keyframes banner-in{from{border-color:transparent}to{border-color:var(--color-state-warning)}}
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
