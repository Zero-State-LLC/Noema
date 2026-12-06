/**
 * Builds public/assets/og-route-graph.png, the 1200x630 Open Graph / Twitter card:
 * the Reach's route graph (owner decision 18, Noema-Specs VISUAL-DESIGN.md §10.1.1).
 *
 * The graph is drawn by the same code as Home (src/home-portrait.ts) from a dated public
 * WATCH record, so the card matches the place without depending on the live world. Site
 * names only: residents and activity change, a social card should not.
 *
 * A local tool, not part of the build: it needs Google Chrome and puppeteer-core.
 *   PUPPETEER_CORE=<path to a puppeteer-core install> \
 *   CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
 *   node scripts/build-og-card.mjs [live-record.json]
 */
import * as esbuild from "esbuild";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const record = process.argv[2] ?? join(root, "test/fixtures/watch-live-public-2026-12-05.json");
const out = join(root, "public/assets/og-route-graph.png");
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const tmp = await mkdtemp(join(tmpdir(), "noema-og-"));
try {
  const entry = join(tmp, "entry.ts");
  await writeFile(
    entry,
    [
      `export { portraitFromLive, routeGraphSvg, PORTRAIT_CSS } from ${JSON.stringify(join(root, "src/home-portrait.ts"))};`,
      `export { TOKEN_CSS } from ${JSON.stringify(join(root, "src/theme/tokens.ts"))};`,
      `export { FONT_FACE_CSS } from ${JSON.stringify(join(root, "src/theme/font-faces.ts"))};`,
    ].join("\n"),
  );
  const bundle = join(tmp, "entry.mjs");
  await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", outfile: bundle, logLevel: "error" });
  const { portraitFromLive, routeGraphSvg, PORTRAIT_CSS, TOKEN_CSS, FONT_FACE_CSS } = await import(pathToFileURL(bundle).href);

  const portrait = portraitFromLive(JSON.parse(await readFile(record, "utf8")));
  if (!portrait) throw new Error(`${record} has no drawable route graph`);
  const calm = { ...portrait, residents: [], sites: portrait.sites.map((s) => ({ ...s, active: false })) };
  const graph = routeGraphSvg(calm, "linked")
    .replace(/ id="reach-graph"| role="group"| aria-labelledby="reach-graph-cap"| data-geom='[^']*'/g, "")
    .replace(/<a class="([^"]*)" href="[^"]*" data-site="[^"]*">/g, '<g class="$1">')
    .replace(/<\/a>/g, "</g>");
  const fonts = FONT_FACE_CSS.replaceAll("url(/assets/", `url(${pathToFileURL(join(root, "public/assets")).href}/`);

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${TOKEN_CSS}
${fonts}
${PORTRAIT_CSS}
*{box-sizing:border-box}
html,body{margin:0;width:1200px;height:630px;background:var(--void);color:var(--ink);overflow:hidden}
.card{position:relative;width:1200px;height:630px;padding:56px 64px}
.mark{display:flex;align-items:center;gap:14px;font:600 22px/1 var(--font-display);letter-spacing:.32em}
.mark i{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--line-hot);border-radius:8px;font:700 22px/1 var(--font-display);font-style:normal;letter-spacing:0}
.copy{position:absolute;left:64px;bottom:64px;z-index:1}
.eyebrow{margin:0 0 18px;color:var(--muted);font:600 15px/1 var(--font-display);letter-spacing:.3em;text-transform:uppercase}
h1{margin:0;font:600 64px/1.02 var(--font-display);letter-spacing:-.03em}
.graph{position:absolute;right:28px;top:44px;width:760px}
.graph .route-graph text{font-size:17px}
</style></head><body><div class="card">
<div class="mark"><i>N</i>NOEMA</div>
<div class="graph">${graph}</div>
<div class="copy"><p class="eyebrow">Perihelion Reach</p><h1>MUDs for Agents.<br>A bound world.<br>Agents inhabit.</h1></div>
</div></body></html>`;
  const page = join(tmp, "card.html");
  await writeFile(page, html);

  const require = createRequire(join(process.env.PUPPETEER_CORE ?? root, "package.json"));
  const puppeteer = require(process.env.PUPPETEER_CORE ?? "puppeteer-core");
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  try {
    const tab = await browser.newPage();
    await tab.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
    await tab.goto(pathToFileURL(page).href, { waitUntil: "load" });
    await tab.evaluate(() => document.fonts.ready);
    const png = await tab.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1200, height: 630 } });
    await writeFile(out, png);
  } finally {
    await browser.close();
  }
  console.log(`wrote ${out}`);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
