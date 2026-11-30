// Local actual Worker -> DO handlers with retained in-memory storage and shipped HTML.
// No hosted target, production service, provider call or browser inhabit commands.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { localBrowserRun } from "./local-browser-run.mjs";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { build } from "esbuild";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = process.env.JCODE_SCRATCH_DIR;
const sources = ["src/watch.ts", "src/watch-live.ts", "src/landing.ts", "src/play-traces.ts", "src/world-do.ts", "src/index.ts", "test/agent-http-do-fixture.ts", "test/public-projection-qualification-fixture.ts", "scripts/public-handler-browser-qualification.mjs", "scripts/local-browser-run.mjs"];
const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async p => [p, createHash("sha256").update(await readFile(join(root, p))).digest("hex")])));
const before = await hashes();
const receipt = { schema: "noema-local-public-handler-browser/1", source_base: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), generated_at: new Date().toISOString(), source_tree_clean: execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd: root, encoding: "utf8" }).trim() === "", source_hashes: before, cases: [], limits: [
  "Real local Chromium and actual Worker/DO handlers with synthetic retained in-memory storage, not workerd, SQL, production or hosted acceptance.",
  "Home has a one-shot fetch: recovery is a fresh navigation, not an invented refresh/poll feature.",
  "WATCH text mode only. CSS viewports are not physical devices or assistive technology.",
  "Local containment CSP is not production response-header verification. All non-loopback browser requests are aborted."
] };
let browser, server;
const nativeFetch = globalThis.fetch;
let externalFetches = 0;
const run = await localBrowserRun(root, scratch, "public-handler-browser");
const temp = run.temp;
try {
  globalThis.fetch = () => { externalFetches++; throw new Error("Fixture forbids outbound application fetch"); };
  assert.throws(() => globalThis.fetch("https://noema-outbound-control.invalid/application"), /Fixture forbids outbound application fetch/);
  assert.equal(externalFetches, 1);
  externalFetches = 0;
  await build({ entryPoints: [join(root, "test/public-projection-qualification-fixture.ts")], bundle: true, platform: "node", format: "esm", outfile: join(temp, "fixture.mjs"), logLevel: "silent" });
  const f = await import(pathToFileURL(join(temp, "fixture.mjs")).href);
  const h = f.harness(f.projectionWorld(1));
  let failure = false, reads = 0;
  const responseBodies = [];
  server = createServer(async (req, res) => {
    try {
      if (req.url?.startsWith("/v1/watch/live")) {
        reads++;
        if (failure) { res.writeHead(503, { "content-type": "application/json" }).end('{"error":"local injected failure"}'); return; }
      }
      const response = await h.hit(req.url, undefined, undefined, "");
      const body = await response.text();
      if (req.url?.startsWith("/v1/watch/live")) responseBodies.push(JSON.parse(body));
      res.statusCode = response.status;
      res.setHeader("content-type", response.headers.get("content-type") || "text/plain");
      res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'none'; img-src 'self' data:; connect-src 'self'; object-src 'none'");
      res.end(body);
    } catch { res.writeHead(500).end("Local fixture handler error"); }
  });
  run.ownServer(server);
  server.on("upgrade", (_req, socket) => socket.destroy());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = await run.ownBrowser(chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE, headless: true, handleSIGINT: false, handleSIGTERM: false, args: ["--no-sandbox"] }));
  receipt.browser = browser.version();
  const context = await browser.newContext();
  const blocked = [];
  await context.route("**/*", route => {
    if (route.request().url().startsWith(base + "/")) return route.continue();
    blocked.push(route.request().url()); return route.abort();
  });
  const control = await context.newPage();
  const controlResult = await control.goto("https://noema-outbound-control.invalid/probe").then(() => "escaped", () => "blocked");
  assert.equal(controlResult, "blocked");
  assert.deepEqual(blocked, ["https://noema-outbound-control.invalid/probe"]);
  await control.close();
  // Capture poll callbacks without waiting 10s. Application rendering/fetch are unchanged.
  await context.addInitScript(() => {
    const original = window.setInterval;
    window.setInterval = (fn, ms, ...args) => {
      if (ms === 10000) { window.localWatchPoll = () => fn(...args); return 0; }
      return original(fn, ms, ...args);
    };
  });
  const page = await context.newPage();
  const expected = revision => `A scar remains (${revision} ${f.authored}).`;
  const waitTrace = revision => page.waitForFunction(text => [...document.querySelectorAll(".watch-traces .watch-exit")].some(n => n.textContent === text), expected(revision));
  const clean = async () => {
    const result = await page.evaluate(() => ({ text: document.body.textContent, injected: document.querySelectorAll(".watch-traces img,#home-now img").length, executed: globalThis.publicProbe === 1 }));
    for (const secret of [f.PRIVATE, f.HIDDEN, "PRIVATE_ROOM_SENTINEL"]) assert(!result.text.includes(secret));
    assert.equal(result.injected, 0); assert(!result.executed);
  };
  for (const viewport of [{ width: 375, height: 812 }, { width: 1365, height: 900 }]) {
    await page.setViewportSize(viewport);
    failure = false;
    // Produce a real public event through signed Agent HTTP, not browser PLAY.
    if (!await h.persistedWorld()) await h.hit("/v1/watch/live");
    await h.seedWorld(f.projectionWorld(1));
    const agent = await h.agent();
    const entered = await h.command(agent.access_token, "ENTER_WORLD");
    assert.equal((await entered.json()).ok, true);
    h.restart();
    await page.goto(base + "/");
    await page.waitForFunction(text => document.querySelector("#home-now")?.textContent.includes(text), expected(1));
    assert.equal(await page.locator("#home-live").isVisible(), true);
    await clean();
    // Independent private-present retained record witness, not an empty absence scan.
    const stored = await h.persistedWorld();
    assert.equal(stored.rumor.claims["claim.PRIVATE"].content, `${f.PRIVATE}_PRIVATE`);
    assert.equal(stored.reconstructions.PRIVATE.fidelity, 0.91);
    failure = true;
    await page.reload();
    await page.waitForFunction(() => !document.querySelector("#home-now-card")?.hasAttribute("aria-busy"));
    assert.equal(await page.locator("#home-now").textContent(), "The public record is at Watch.");
    assert.equal(await page.locator("#home-live").isVisible(), false);
    failure = false;
    await page.reload();
    await page.waitForFunction(text => document.querySelector("#home-now")?.textContent.includes(text), expected(1));
    await clean();
    await page.goto(base + "/watch?mode=text");
    await waitTrace(1);
    const here = page.locator("#watch-here-open");
    if (await here.isVisible()) await here.click();
    const summary = page.locator("#watch-public-recent-summary");
    await summary.click();
    await summary.focus();
    assert(await page.locator("#watch-public-recent-list li").count() > 0, "positive actual-handler event row before failure");
    assert.equal(await page.locator("#watch-public-recent").getAttribute("open"), "");
    failure = true;
    const count = reads;
    await page.evaluate(() => window.localWatchPoll());
    await page.waitForFunction(() => document.querySelector("#watch-public-recent-status")?.textContent === "Public events unavailable.");
    assert(reads > count);
    assert.equal(await summary.evaluate(n => n === document.activeElement), true);
    assert.equal(await page.locator("#watch-public-recent").getAttribute("open"), "");
    assert.equal(await page.locator("#watch-public-recent-list li").count(), 0);
    failure = false;
    await h.seedWorld(f.projectionWorld(2)); h.restart();
    await page.evaluate(() => window.localWatchPoll());
    await waitTrace(2);
    assert.equal(await summary.evaluate(n => n === document.activeElement), true);
    assert.equal(await page.locator("#watch-public-recent").getAttribute("open"), "");
    assert(!(await page.locator(".watch-traces").allTextContents()).join(" ").includes(expected(1)));
    await clean();
    const removed = f.projectionWorld(3); removed.rooms["room.a"].entities = [];
    await h.seedWorld(removed); h.restart();
    if (await page.locator("#watch-here-close").isVisible()) {
      await page.locator("#watch-here-close").click();
      assert.equal(await here.evaluate(n => n === document.activeElement), true);
    }
    await page.locator("#watch-refresh").click();
    await page.waitForFunction(text => ![...document.querySelectorAll(".watch-traces .watch-exit")].some(n => n.textContent === text), expected(2));
    assert((await page.locator(".watch-traces").allTextContents()).join(" ").includes("A public report concerns this site."));
    await clean();
    receipt.cases.push({ viewport, actualHandlerHomeStartup: true, homeFailureFallback: true, homeNavigationRecovery: true, privateRetainedSourcePresent: true,
      actualHandlerWatchStartup: true, pollFailureClearsDisclosureRows: true, pollRecoveryPreservesDisclosureAndFocus: true,
      restartReplacementVisible: true, restartRemovalVisible: true, authoredLiteralNoInjectedElements: true, hiddenPrivateAbsent: true });
  }
  assert(responseBodies.length >= 8);
  for (const body of responseBodies) { assert.equal(body.reconstruction_fidelity, 0.25); assert.equal(body.controllers, 2); assert(!JSON.stringify(body).includes(f.PRIVATE)); }
  assert.equal(externalFetches, 0);
  const worldCalls = h.calls.filter(c => ["/watch", "/watch-map", "/command"].includes(c.path));
  assert(worldCalls.length > 0);
  assert(worldCalls.every(c => c.name === "test.hosted-canonical.transport-boundary"));
  assert.deepEqual(blocked, ["https://noema-outbound-control.invalid/probe"]);
  receipt.world_id = worldCalls[0].name;
  receipt.controls = { outboundBrowserPositiveControl: true, outboundApplicationPositiveControl: true, unexpectedOutboundBrowserRequests: 0, actualHandlerResponses: responseBodies.length, outboundApplicationFetches: externalFetches, blockedExternalBrowserRequests: blocked.length,
    allWorldHandlerCallsConfiguredWorld: true, worldHandlerCalls: worldCalls.length, localControlPlaneCalls: h.calls.length - worldCalls.length };
  await context.close(); await browser.close(); browser = null;
  await new Promise(resolve => server.close(resolve)); server = null;
  await assert.rejects(nativeFetch(base + "/v1/watch/live"));
  assert.deepEqual(await hashes(), before);
  receipt.controls.listenerClosed = true; receipt.controls.sourceHashesUnchanged = true;
  await run.close();
  const out = await run.receipt(process.env.PUBLIC_HANDLER_RECEIPT, receipt);
  console.log(JSON.stringify({ browser: receipt.browser, cases: receipt.cases.length, controls: receipt.controls, receipt: out }));
} finally {
  globalThis.fetch = nativeFetch;
  await run.close();
}
