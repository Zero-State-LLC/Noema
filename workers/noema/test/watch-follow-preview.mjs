/** Test-only loopback preview. Synthetic bounded public evidence, never a live world. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = await build({ entryPoints: [join(root, "src/watch.ts")], bundle: true, write: false, platform: "node", format: "esm", target: "es2022" });
const { watchHtml } = await import("data:text/javascript;base64," + Buffer.from(output.outputFiles[0].contents).toString("base64"));
const names = ["normal", "duplicate", "removed", "hidden", "stale", "incident", "quiet", "advance", "regress", "catchup", "incomparable", "hostile", "fail"];
let scenario = "normal";
const clock = 1796050800000; // Fixed synthetic evidence time, not server arrival time.
function fixture() {
  const rooms = [
    { room_id: "room.generator-hall", name: "Generator Hall", description: "Synthetic public workshop for local WATCH qualification.", tags: ["industrial"], public_player_labels: ["Rivet"], players_present: 1, active: true, entities: [], traces: [], exits: [{ direction: "east", to_room_id: "room.relay-quarter" }] },
    { room_id: "room.relay-quarter", name: "Relay Quarter", description: "Synthetic relay site.", tags: ["relay"], public_player_labels: ["Wren"], players_present: 1, active: true, entities: [], traces: [], exits: [{ direction: "west", to_room_id: "room.generator-hall" }] },
  ];
  const agents = [
    { label: "Rivet", room_id: rooms[0].room_id, room_name: rooms[0].name, office: "Public caretaker", last_action: "Repaired the public relay", last_action_at: clock, active: true },
    { label: "Wren", room_id: rooms[1].room_id, room_name: rooms[1].name, office: "", last_action: "Restored a public plate", last_action_at: clock, active: false },
  ];
  const events = [
    { sequence: 12, cycle: 5, tier: "NOTABLE", projection_id: "repair", actor_label: "Rivet", room_id: rooms[0].room_id, glyph: "infra", line: "Rivet repaired the public relay.", verb: "REPAIR", consequence: "The projected relay condition improved.", occurred_at: clock },
    { sequence: 11, cycle: 5, tier: "NORMAL", projection_id: "restore", actor_label: "Wren", room_id: rooms[1].room_id, glyph: "infra", line: "Wren restored a public plate.", verb: "RESTORE", consequence: "A restored plate is publicly recorded.", occurred_at: clock - 1000 },
  ];
  let sequence = 12, cycle = 5;
  let freshness = "live";
  if (scenario === "duplicate") agents.push({ ...agents[0] });
  if (scenario === "removed") { agents.shift(); rooms[0].public_player_labels = []; rooms[0].players_present = 0; }
  // Hidden site is omitted from the public projection, including its roster/events.
  if (scenario === "hidden") {
    agents.shift(); rooms.shift(); events.shift();
    for (const r of rooms) r.exits = r.exits.filter(exit => rooms.some(room => room.room_id === exit.to_room_id));
  }
  if (scenario === "stale" || scenario === "incident") freshness = scenario;
  if (scenario === "quiet") { events.length = 0; for (const a of agents) { a.active = false; a.last_action = ""; } }
  if (scenario === "advance") sequence = 13;
  if (scenario === "regress") { sequence = 8; cycle = 4; }
  if (scenario === "incomparable") { sequence = 11; cycle = 6; }
  if (scenario === "hostile") { events[0].line = "Rivet recorded <img src=x onerror=alert(1)>"; events[0].consequence = "&lt;script&gt; stays literal"; }
  for (const [i, event] of events.entries()) { event.sequence = Math.min(event.sequence, sequence - i); event.cycle = cycle; }
  return { schema_version: "watch-live/1.0", projection: "public", world_id: "world.synthetic-watch-preview", cycle, sequence, freshness, world_mode: "simulated", world_status: "TEST FIXTURE ONLY", players_present: agents.length, rooms, agents, recent_events: events, notable_event: events[0] || null };
}
const allowedAssets = new Set(["watch-stage.js", "watch-room-stage.js", "watch-observatory.js", "three-vendor.js", "THREE-LICENSE.txt", "THREE-NOTICE.txt"]);
function environmentScript(url) {
  const noWebgl = url.searchParams.get("preview_no_webgl") === "1";
  const reduceMotion = url.searchParams.get("preview_reduce_motion") === "1";
  if (!noWebgl && !reduceMotion) return "";
  return '<script id="watch-preview-environment">' + `
  // TEST ONLY: environment emulation. Product code, fetch and location stay untouched.
  (() => {
    if (${noWebgl}) {
      const nativeContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
        if (["webgl", "webgl2", "experimental-webgl"].includes(String(kind).toLowerCase())) return null;
        return nativeContext.call(this, kind, ...args);
      };
    }
    if (${reduceMotion}) {
      const nativeMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = function(query) {
        const result = nativeMatchMedia(query);
        if (String(query).trim() !== "(prefers-reduced-motion: reduce)") return result;
        return new Proxy(result, { get(target, key) {
          if (key === "matches") return true;
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        }});
      };
    }
  })();` + '</script>';
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Noema-Preview", "synthetic-test-only");
  try {
    if (req.method !== "GET") { res.writeHead(405); return res.end("GET only, no world mutations."); }
    if (url.pathname === "/_fixture") {
      const next = url.searchParams.get("case");
      if (!names.includes(next)) { res.writeHead(400); return res.end("Cases: " + names.join(", ")); }
      scenario = next;
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ test_only: true, scenario, cases: names }));
    }
    if (url.pathname === "/watch" || url.pathname === "/watch/world" || url.pathname === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(watchHtml({ mode: url.searchParams.get("mode") || undefined }).replace(/<head\b[^>]*>/, match => match + environmentScript(url)).replace("<body", '<body data-test-only="synthetic-watch-preview"').replace("</body>", '<aside role="note" style="position:fixed;bottom:0;left:0;z-index:9999;background:#111;color:#fff;padding:4px 12px;font:12px monospace">SYNTHETIC LOCAL WATCH FIXTURE. Not a live world.</aside></body>'));
    }
    if (url.pathname === "/v1/watch/live" || url.pathname === "/v1/watch/map") {
      if (scenario === "fail") { res.writeHead(503); return res.end("Synthetic unavailable read"); }
      const live = fixture();
      const data = url.pathname.endsWith("/map") ? { projection: "public", world_id: live.world_id, cycle: live.cycle, sequence: live.sequence, freshness: live.freshness, base: { rooms: live.rooms.map((r, i) => ({ ...r, x: i * 2, y: 0 })) }, layers: [], health: {} } : live;
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify(data));
    }
    if (url.pathname.startsWith("/assets/") && allowedAssets.has(basename(url.pathname)) && url.pathname === "/assets/" + basename(url.pathname)) {
      const name = basename(url.pathname);
      res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/plain; charset=utf-8");
      return res.end(await readFile(join(root, "public/assets", name)));
    }
    res.writeHead(404); res.end("Test-only route not provided. No backend proxy exists.");
  } catch (error) { res.writeHead(500); res.end("Local fixture error: " + error.message); }
});
// Stream intentionally unsupported. Actual candidate falls back to its existing HTTP path.
server.on("upgrade", (_req, socket) => socket.destroy());
const check = process.argv.includes("--check");
const port = check ? 0 : Number(process.env.WATCH_PREVIEW_PORT || 8798);
assert(Number.isInteger(port) && port >= 0 && port <= 65535, "valid loopback port required");
await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
if (check) {
  try {
    const html = await (await fetch(base + "/watch/world?public=1")).text();
    assert(html.includes("function publicFollowModel(")); assert(html.includes("SYNTHETIC LOCAL WATCH FIXTURE"));
    assert(!html.includes('id="watch-preview-environment"'));
    const flagged = await (await fetch(base + "/watch/world?public=1&preview_no_webgl=1&preview_reduce_motion=1")).text();
    assert(flagged.includes('<script id="watch-preview-environment">'), "explicit environment flags must precede product scripts");
    const environment = flagged.match(/<script id="watch-preview-environment">([\s\S]*?)<\/script>/)[1];
    assert(flagged.indexOf('id="watch-preview-environment"') < flagged.indexOf("const POLL_MS"));
    for (const [noWebgl, reduceMotion] of [[true, true], [true, false], [false, true], [false, false]]) {
      class Canvas { getContext(kind) { return { native: kind }; } }
      const normalMedia = { matches: false, media: "(min-width: 861px)" };
      const motionMedia = { matches: false, media: "(prefers-reduced-motion: reduce)", addEventListener() { return this === motionMedia; } };
      const window = { matchMedia: query => query === motionMedia.media ? motionMedia : normalMedia };
      const url = new URL(base + "/watch/world?preview_no_webgl=" + Number(noWebgl) + "&preview_reduce_motion=" + Number(reduceMotion));
      const source = environmentScript(url).replace(/^<script[^>]*>|<\/script>$/g, "");
      runInNewContext(source, { window, HTMLCanvasElement: Canvas });
      assert.equal(new Canvas().getContext("webgl") === null, noWebgl);
      assert.equal(new Canvas().getContext("webgl2") === null, noWebgl);
      assert.deepEqual(new Canvas().getContext("2d"), { native: "2d" });
      assert.equal(window.matchMedia(motionMedia.media).matches, reduceMotion);
      assert.equal(window.matchMedia(motionMedia.media).addEventListener(), true);
      assert.equal(window.matchMedia(normalMedia.media), normalMedia);
    }
    assert(!/fetch|WebSocket|location\s*=/.test(environment.replace(/\/\/[^\n]*/g, "")), "environment flags must not override I/O or location");
    for (const name of ["watch-stage.js", "watch-room-stage.js", "watch-observatory.js", "three-vendor.js"]) assert.equal((await fetch(base + "/assets/" + name)).status, 200);
    for (const name of names.filter(name => name !== "fail")) {
      await fetch(base + "/_fixture?case=" + name);
      const data = await (await fetch(base + "/v1/watch/live")).json();
      assert.equal(data.projection, "public"); assert(data.agents.length <= 3); assert(data.recent_events.length <= 2);
      assert(data.recent_events.every(event => event.sequence <= data.sequence));
      if (name === "hidden") assert(!JSON.stringify(data).includes("room.generator-hall"));
    }
    await fetch(base + "/_fixture?case=fail"); assert.equal((await fetch(base + "/v1/watch/live")).status, 503);
    assert.equal((await fetch(base + "/v1/command", { method: "POST" })).status, 405);
    console.log("PASS: real watchHtml, 4 actual WATCH bundles, 13 bounded fixture scenarios, 4 environment flag combinations, failure and mutation refusal. No production backend.");
  } finally { await new Promise(resolve => server.close(resolve)); }
} else console.log("Synthetic loopback WATCH preview: " + base + "/watch/world?public=1\nCases: " + base + "/_fixture?case=normal\nNo production backend, no world mutations, no WebSocket stream.");
