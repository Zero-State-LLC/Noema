// Local-only qualification. Requires an installed Playwright module and Chrome.
// No production target option. Output contains bounded observations, not acceptance.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { localBrowserRun } from "./local-browser-run.mjs";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = process.env.JCODE_SCRATCH_DIR;
const sha = data => createHash("sha256").update(data).digest("hex");
const sources = ["src/play-traces.ts", "src/watch-live.ts", "src/watch.ts", "src/play-ui.ts", "test/trace-browser-qualification-fixture.ts", "scripts/trace-browser-qualification.mjs", "scripts/local-browser-run.mjs"];
const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async f => [f, sha(await readFile(join(root, f)))])));
const before = await hashes();
let browser;
let server;
let base;
let active = { family: "scar", revision: 1 };
let reads = 0;
const receipt = { schema: "noema-local-trace-qualification/1", source_base: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  generated_at: new Date().toISOString(), source_tree_clean: execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd: root, encoding: "utf8" }).trim() === "", source_hashes: before, watch: [], ordering: [], consequences: [], controls: {}, limits: [
    "Local HTTP server, synthetic state and shipped WATCH renderer, not Worker/SQL/hosted readback.",
    "Consequence HTML is synthetic markup around shipped plain-text helpers, not an official client or restored human PLAY.",
    "CSS viewports are not physical devices, assistive technology or comprehension testing.",
    "Local containment CSP and blocked external requests are not production header verification.",
  ] };
const run = await localBrowserRun(root, scratch, "trace-browser");
const temp = run.temp;
try {
  await build({ entryPoints: [join(root, "test/trace-browser-qualification-fixture.ts")], bundle: true, platform: "node", format: "esm", outfile: join(temp, "fixture.mjs"), logLevel: "silent" });
  const fixture = await import(pathToFileURL(join(temp, "fixture.mjs")).href);
  const syntheticPage = text => '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic room qualification</title><style>body{margin:1rem;font-family:monospace;font-size:1rem;line-height:1.5}main{max-width:70ch}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}</style><main><p>Local synthetic presentation, not an inhabit UI.</p><pre id="room"></pre></main><script>document.getElementById("room").textContent=' + JSON.stringify(text).replace(/</g, "\\u003c") + '</script></html>';
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  const faultNeedle = 'item.append(document.createTextNode(t && t.text ? String(t.text) : ""));';
  assert.equal(fixture.watchPage.split(faultNeedle).length, 2, "fault must touch exactly one generated trace sink");
  const faultyPage = fixture.watchPage.replace(faultNeedle, 'item.innerHTML = t && t.text ? String(t.text) : "";');
  server = createServer((req, res) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'none'; img-src 'self' data:; connect-src 'self'; object-src 'none'");
    if (req.url === "/v1/watch/live") {
      reads++;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(fixture.watchFrame(active.family, active.revision)));
    } else if (req.url?.startsWith("/watch") || req.url?.startsWith("/fault")) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(req.url.startsWith("/fault") ? faultyPage : fixture.watchPage);
    } else if (req.url?.startsWith("/ordering/")) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(syntheticPage(fixture.orderingText(req.url.endsWith("/1"))));
    } else if (req.url?.startsWith("/consequence/")) {
      const c = fixture.consequences.find(c => c.id === req.url.split("/")[2]);
      if (!c) { res.writeHead(404).end(); return; }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(syntheticPage(c.text));
    } else if (req.url === "/ready") {
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ ready: true }));
    } else { res.writeHead(404).end(); }
  });
  run.ownServer(server);
  server.on("upgrade", (_req, socket) => socket.destroy());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await run.ownBrowser(chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE, headless: true, handleSIGINT: false, handleSIGTERM: false, args: ["--no-sandbox"] }));
  receipt.browser = browser.version();
  const context = await browser.newContext();
  const blocked = [];
  await context.route("**/*", route => {
    if (route.request().url().startsWith(base + "/")) return route.continue();
    blocked.push(route.request().url()); return route.abort();
  });
  // A real attempted request to a reserved non-routable name must reach the route guard.
  const control = await context.newPage();
  const response = await control.goto("https://noema-outbound-control.invalid/probe").then(() => "escaped", () => "blocked");
  assert.equal(response, "blocked");
  assert.deepEqual(blocked, ["https://noema-outbound-control.invalid/probe"]);
  await control.close();
  receipt.controls.outboundBrowserPositiveControl = true;
  // Suppress only WATCH's 10s poll to isolate startup/manual-refresh evidence.
  await context.addInitScript(() => {
    const original = window.setInterval;
    window.setInterval = (fn, ms, ...args) => ms === 10000 ? 0 : original(fn, ms, ...args);
  });
  const page = await context.newPage();
  const openTraceDetails = async () => {
    await page.locator(".watch-traces").evaluate(node => {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (parent.tagName === "DETAILS") parent.open = true;
      }
    });
    assert(await page.locator(".watch-traces .watch-exit").first().isVisible());
  };
  for (const viewport of [{ width: 375, height: 812 }, { width: 1365, height: 900 }]) {
    await page.setViewportSize(viewport);
    for (const family of ["scar", "repair", "insignia", "memorial", "board", "shout", "institution_notice", "trade_notice"]) {
      active = { family, revision: 1 };
      const expected = revision => fixture.watchFrame(family, revision).rooms[0].traces.map(t => t.text);
      assert(expected(1).length > 0, "visible positive twin must exist below cap");
      const count = reads;
      await page.goto(base + "/watch?mode=text");
      await page.bringToFront();
      await page.waitForFunction(texts => JSON.stringify([...document.querySelectorAll(".watch-traces .watch-exit")].map(n => n.textContent)) === JSON.stringify(texts), expected(1));
      await openTraceDetails();
      const clean = async () => page.evaluate(() => ({
        texts: [...document.querySelectorAll(".watch-traces .watch-exit")].map(n => n.textContent),
        allTextNodes: [...document.querySelectorAll(".watch-traces .watch-exit")].every(n => n.childNodes.length === 1 && n.firstChild.nodeType === 3),
        elements: document.querySelectorAll(".watch-traces img,.watch-traces script,.watch-traces b,.watch-traces em").length,
        executed: globalThis.traceProbe === 1,
      }));
      const first = await clean();
      assert.deepEqual(first.texts, expected(1)); assert(first.allTextNodes); assert.equal(first.elements, 0); assert(!first.executed);
      assert(!first.texts.join(" ").includes(fixture.forbidden)); assert(!first.texts.join(" ").includes("HIDDEN_TRACE_SENTINEL"));
      await page.evaluate(() => { globalThis.oldTraceNode = document.querySelector(".watch-traces .watch-exit"); });
      active.revision = 2;
      await page.locator("#watch-refresh").click();
      await page.waitForFunction(texts => JSON.stringify([...document.querySelectorAll(".watch-traces .watch-exit")].map(n => n.textContent)) === JSON.stringify(texts), expected(2));
      await openTraceDetails();
      const second = await clean();
      assert(second.allTextNodes); assert.equal(second.elements, 0); assert(!second.executed);
      const freshNode = await page.evaluate(() => globalThis.oldTraceNode !== document.querySelector(".watch-traces .watch-exit"));
      assert(freshNode); assert(reads >= count + 2);
      receipt.watch.push({ viewport, family, traceCount: first.texts.length, startupLiteralTextNodes: true, refreshLiteralTextNodes: true, nativeDetailsOpened: true, hiddenAndForbiddenAbsent: true, freshNode, localReads: reads - count });
    }
    await page.goto(base + "/ordering/0");
    const firstOrdering = await page.locator("#room").textContent();
    await page.goto(base + "/ordering/1");
    assert.equal(await page.locator("#room").textContent(), firstOrdering);
    assert.equal(firstOrdering, fixture.orderingText(false));
    receipt.ordering.push({ viewport, equivalentPermutations: 2, identicalRenderedText: true, surface: "synthetic-markup" });
    for (const c of fixture.consequences) {
      assert.equal(c.beat.outcome, c.outcome);
      await page.goto(base + "/consequence/" + c.id);
      assert.equal(await page.locator("#room").textContent(), c.text);
      assert(c.text.includes(`\nHAPPENED\n${c.beat.tried}\n${c.publicOutcome}\n`));
      assert(c.text.includes("Energy 9\nAttention 8")); assert(c.text.includes("INSPECT relay"));
      const metrics = await page.evaluate(() => {
        const n = document.querySelector("#room"), r = n.getBoundingClientRect(), style = getComputedStyle(n);
        return { horizontalOverflow: document.documentElement.scrollWidth > innerWidth, clipped: n.scrollHeight > n.clientHeight,
          contentHeight: r.height, viewportHeight: innerHeight, fontSize: style.fontSize, lineHeight: style.lineHeight };
      });
      assert(!metrics.horizontalOverflow); assert(!metrics.clipped);
      receipt.consequences.push({ viewport, case: c.id, internalOutcome: c.outcome, publicOutcome: c.publicOutcome,
        sameText: true, legalActionVisibleInText: true, metrics, surface: "synthetic-markup" });
    }
  }
  // Benign private generated-output fault. Same network/CSP policy, no source edit.
  active = { family: "scar", revision: 1 };
  await page.goto(base + "/fault?mode=text");
  await page.waitForFunction(() => globalThis.traceProbe === 1);
  assert.equal(await page.locator(".watch-traces img").count(), 1);
  receipt.controls.generatedHtmlSinkDetected = true;
  await page.goto(base + "/watch?mode=text");
  await page.waitForSelector(".watch-traces .watch-exit", { state: "attached" });
  await openTraceDetails();
  assert.equal(await page.locator(".watch-traces img").count(), 0);
  assert.equal(await page.evaluate(() => globalThis.traceProbe === 1), false);
  receipt.controls.cleanOutputRestored = true;
  await context.close();
  await browser.close(); browser = null;
  await new Promise(resolve => server.close(resolve)); server = null;
  await assert.rejects(fetch(base + "/v1/watch/live"));
  receipt.controls.localListenerClosed = true;
  assert.deepEqual(await hashes(), before);
  receipt.controls.productionSourceHashesUnchanged = true;
  assert.deepEqual(blocked, ["https://noema-outbound-control.invalid/probe"]);
  receipt.controls.unexpectedOutboundBrowserRequests = 0;
  await run.close();
  const out = await run.receipt(process.env.TRACE_RECEIPT, receipt);
  console.log(JSON.stringify({ browser: receipt.browser, watchCases: receipt.watch.length, orderingCases: receipt.ordering.length, consequenceCases: receipt.consequences.length, controls: receipt.controls, receipt: out }));
} finally {
  await run.close();
}
