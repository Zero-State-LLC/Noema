// Local conformance renderer, deliberately not a first-party agent client.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { writeFile, readFile, rm } from "node:fs/promises";
import { localBrowserRun } from "../scripts/local-browser-run.mjs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { build } from "../node_modules/esbuild/lib/main.js";

const root = dirname(fileURLToPath(import.meta.url));
const run = await localBrowserRun(resolve(root, ".."), process.env.JCODE_SCRATCH_DIR, "room-browser");
const temp = run.temp;
let server, browser;
const screenshots = [];
const ownedScreenshots = [];
let published = false;
try {
  await build({ entryPoints: [join(root, "room-browser-frames.ts")], bundle: true, platform: "node", format: "esm", outfile: join(temp, "frames.mjs"), logLevel: "silent" });
  const { authenticatedRoomFrames } = await import(pathToFileURL(join(temp, "frames.mjs")).href);
  const originalFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = () => { externalCalls++; throw new Error("External dispatch forbidden"); };
  let frames;
  try {
    assert.throws(() => globalThis.fetch("https://noema-outbound-control.invalid/application"), /External dispatch forbidden/);
    assert.equal(externalCalls, 1);
    externalCalls = 0;
    frames = await authenticatedRoomFrames();
  } finally { globalThis.fetch = originalFetch; }
  assert.equal(externalCalls, 0);
  const sources = ["src/play-ui.ts", "test/room-browser-frames.ts", "test/room-browser-qualification.mjs", "test/agent-http-do-fixture.ts", "scripts/local-browser-run.mjs"];
  const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async path => [path,
    createHash("sha256").update(await readFile(resolve(root, "..", path))).digest("hex")])));
  const source_hashes = await hashes();
  const receipt = { schema: "noema-local-authenticated-room-browser/1", source_base: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), generated_at: new Date().toISOString(), source_tree_clean: execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd: root, encoding: "utf8" }).trim() === "", source_hashes, browser: "", cases: [], controls: { outboundApplicationPositiveControl: true, outboundApplicationFetches: externalCalls }, limits: [
    "Real Worker gateway and DO handlers with local in-memory platform storage, not workerd or hosted SQL.",
    "Read-only local HTML wrapper around unchanged authenticated play_text, not an official client or human PLAY.",
    "CSS viewports and automated geometry/text checks, not physical devices or human comprehension/assistive technology.",
  ] };
  server = createServer((req, res) => {
    const frame = frames.find(f => req.url === `/${f.id}`);
    if (!frame) { res.writeHead(404).end(); return; }
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local room conformance</title><style>body{margin:1rem;font:1rem/1.5 monospace}main{max-width:70ch}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}</style></head><body><main><h1>Local room conformance</h1><pre id="room"></pre></main><script>document.getElementById("room").textContent=' + JSON.stringify(frame.text).replace(/</g, "\\u003c") + '</script></body></html>');
  });
  run.ownServer(server);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = await run.ownBrowser(chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE, headless: true, handleSIGINT: false, handleSIGTERM: false, args: ["--no-sandbox"] }));
  receipt.browser = browser.version();
  const page = await browser.newPage();
  const blocked = [];
  await page.route("**/*", route => {
    if (route.request().url().startsWith(base + "/")) return route.continue();
    blocked.push(route.request().url()); return route.abort();
  });
  const control = await page.goto("https://noema-outbound-control.invalid/probe").then(() => "escaped", () => "blocked");
  assert.equal(control, "blocked");
  assert.deepEqual(blocked, ["https://noema-outbound-control.invalid/probe"]);
  receipt.controls.outboundBrowserPositiveControl = true;
  for (const viewport of [{ width: 375, height: 812 }, { width: 1365, height: 900 }]) {
    await page.setViewportSize(viewport);
    for (const frame of frames) {
      await page.goto(`${base}/${frame.id}`);
      assert.equal(await page.locator("#room").textContent(), frame.text);
      assert.match(frame.text, /STATUS\nEnergy /);
      assert.match(frame.text, /\nHAPPENED\n/);
      assert(!/controller|settlement|research|sequence|PRIVATE_|room\.[\w-]+|entity\.[\w-]+/i.test(frame.text));
      const legalHintPresent = frame.legal.some(cmd => frame.text.toLowerCase().includes(cmd.toLowerCase()));
      // LOOK uses the established prose-only HAPPENED form. Do not invent a client
      // command section or misreport its known missing full-command hint as a pass.
      const legalRoutePresent = frame.legal.some(cmd => cmd.startsWith("move ") && frame.text.includes(`\n${cmd.slice(5)} `));
      assert(legalHintPresent || legalRoutePresent, "legal route or command must be readable");
      assert.equal(await page.locator("aside,nav,input,button,canvas").count(), 0);
      const geometry = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth, height: document.documentElement.scrollHeight }));
      assert(geometry.width <= geometry.viewport, "no horizontal overflow");
      const hash = createHash("sha256").update(frame.text).digest("hex");
      const twin = frames.find(f => f.id === frame.id.replace(/-\d$/, "-0"));
      const identicalRenderedPermutation = frame.text === twin.text;
      const screenshot = `${run.runId}-room-${viewport.width}-${frame.id}.png`;
      const bytes = await page.screenshot({ fullPage: true });
      screenshots.push({ path: resolve(process.env.JCODE_SCRATCH_DIR, screenshot), bytes });
      const screenshot_sha256 = createHash("sha256").update(bytes).digest("hex");
      receipt.cases.push({ viewport, id: frame.id, text_sha256: hash, screenshot, screenshot_sha256, geometry, literalTextParity: true, identicalRenderedPermutation, legalHintPresent, legalRoutePresent, noDashboardRail: true });
    }
  }
  assert(receipt.cases.every(c => c.identicalRenderedPermutation), "equivalent rendered permutations must include deterministic consequence hints, see receipt");
  assert.deepEqual(blocked, ["https://noema-outbound-control.invalid/probe"]);
  receipt.controls.blockedExternalBrowserRequests = blocked.length;
  receipt.controls.unexpectedOutboundBrowserRequests = 0;
  assert.deepEqual(await hashes(), source_hashes);
  receipt.controls.sourceHashesUnchanged = true;
  await run.close();
  await assert.rejects(fetch(base + "/ready"));
  receipt.controls.listenerClosed = true;
  for (const screenshot of screenshots) {
    await writeFile(screenshot.path, screenshot.bytes, { flag: "wx", mode: 0o600 });
    ownedScreenshots.push(screenshot.path);
  }
  const path = await run.receipt(process.env.ROOM_RECEIPT, receipt);
  published = true;
  console.log(JSON.stringify({ browser: receipt.browser, cases: receipt.cases.length, controls: receipt.controls, receipt: path }));
} finally {
  try { await run.close(); }
  finally { if (!published) await Promise.all(ownedScreenshots.map(path => rm(path))); }
}
