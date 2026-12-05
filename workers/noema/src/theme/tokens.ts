/**
 * Player-brand semantic tokens.
 * Authority: Noema-Specs docs/VISUAL-DESIGN.md
 * Presentation only. Do not invent world indices here.
 */

import { FONT_FACE_CSS, FONT_PRELOADS } from "./font-faces";

export const TOKEN = {
  surfaceWorld: "#0E1114",
  surfacePanel: "#161B20",
  surfaceBand: "#1C232B",
  surfaceInset: "#0A0C0E",
  surfaceRaised: "#1F262E",
  textPrimary: "#E8E4DC",
  textSecondary: "#A8A39A",
  textMachine: "#9BB8C4",
  textInverse: "#0E1114",
  stateActive: "#3DDCFF",
  stateWarning: "#FFB020",
  stateCritical: "#FF4D2E",
  stateUnknown: "#9B6DFF",
  stateEconomic: "#C6FF3D",
  stateSocial: "#C4A882",
  borderSubtle: "#2A333C",
} as const;

/**
 * Typefaces are served from this origin (public/assets/fonts/), not Google
 * Fonts: no third-party request, no render-blocking stylesheet. The @font-face
 * rules ride in an inline <style>; the two Latin faces every page paints first
 * are preloaded (fonts are fetched in CORS mode, hence crossorigin).
 */
export const FONT_LINKS = `${FONT_PRELOADS.map(
  (href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin/>`,
).join("\n")}
<style>${FONT_FACE_CSS}</style>`;

/** :root custom properties. No legacy --copper. */
export const TOKEN_CSS = `:root{
  color-scheme:dark;
  --color-surface-world:${TOKEN.surfaceWorld};
  --color-surface-panel:${TOKEN.surfacePanel};
  --color-surface-band:${TOKEN.surfaceBand};
  --color-surface-inset:${TOKEN.surfaceInset};
  --color-surface-raised:${TOKEN.surfaceRaised};
  --color-text-primary:${TOKEN.textPrimary};
  --color-text-secondary:${TOKEN.textSecondary};
  --color-text-machine:${TOKEN.textMachine};
  --color-text-inverse:${TOKEN.textInverse};
  --color-state-active:${TOKEN.stateActive};
  --color-state-warning:${TOKEN.stateWarning};
  --color-state-critical:${TOKEN.stateCritical};
  --color-state-unknown:${TOKEN.stateUnknown};
  --color-state-economic:${TOKEN.stateEconomic};
  --color-state-social:${TOKEN.stateSocial};
  --color-border-subtle:${TOKEN.borderSubtle};
  --color-border-focus:var(--color-state-active);
  --font-display:"Syne",system-ui,sans-serif;
  --font-interface:"IBM Plex Sans","Segoe UI",system-ui,sans-serif;
  --font-machine:"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace;
  --font-body:var(--font-interface);
  --font-mono:var(--font-machine);
  --void:var(--color-surface-world);
  --void-2:var(--color-surface-panel);
  --void-ink:var(--color-surface-inset);
  --panel:var(--color-surface-panel);
  --panel-2:var(--color-surface-band);
  --panel-hover:var(--color-surface-raised);
  --ink:var(--color-text-primary);
  --muted:color-mix(in srgb,var(--color-text-secondary) 58%,var(--color-text-primary));
  --faint:var(--color-text-secondary);
  --line:var(--color-border-subtle);
  --line-hot:color-mix(in srgb,var(--color-border-subtle) 52%,var(--color-text-secondary));
  --color-overlay:color-mix(in srgb,var(--color-surface-world) 50%,transparent);
  --color-rule-soft:color-mix(in srgb,var(--color-border-subtle) 45%,transparent);
  --color-cmd-bar:color-mix(in srgb,var(--color-surface-world) 92%,var(--color-surface-panel));
  --teal:var(--color-state-active);
  --ember:var(--color-state-critical);
  --ok:var(--color-state-active);
  --paper:var(--color-surface-panel);
  --paper-2:var(--color-surface-band);
  --r:2px;
  --r-md:.5rem;
  --r-lg:.75rem;
  --r-xl:1rem;
  --max:68rem;
  --pad:clamp(1rem,3.5vw,2.25rem);
  --space-2xs:.35rem;
  --space-xs:.55rem;
  --space-sm:.85rem;
  --space-md:1.25rem;
  --space-lg:2rem;
  --space-xl:3.25rem;
  --text-kicker:.72rem;
  --text-meta:.62rem;
  --text-ui:.84rem;
  --text-body:.86rem;
  --text-hero-line:clamp(1.35rem,3.4vw,2.35rem);
  --ease:cubic-bezier(.22,1,.36,1);
  --ease-spring:cubic-bezier(.32,.72,0,1);
  --z-skip:6;
  --z-nav:4;
}`;
