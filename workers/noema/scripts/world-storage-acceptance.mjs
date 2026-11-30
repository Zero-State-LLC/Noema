import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = await mkdtemp(join(process.env.JCODE_SCRATCH_DIR || tmpdir(), "noema-world-storage-"));
let runtime;
const report = [];
try {
  const bundled = await build({ entryPoints: [join(root, "test/fixtures/world-storage-runtime.ts")], bundle: true, format: "esm", platform: "browser", write: false });
  // Miniflare 5's v4 converter currently drops durableObjectsPersist. Supply its
  // new persistence option too, so dispose/recreate genuinely tests disk state.
  const create = () => new Miniflare({ ...convertV4MiniflareOptions({ modules: true, script: bundled.outputFiles[0].text, compatibilityDate: "2026-11-01", durableObjects: { WORLD: { className: "World", useSQLite: false } }, durableObjectsPersist: join(temporary, "durable") }), resourcePersistencePath: join(temporary, "durable") });
  runtime = create();
  const invoke = async (input) => {
    const response = await runtime.dispatchFetch("http://local.invalid/", { method: "POST", body: JSON.stringify(input) });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result;
  };
  const probe = await invoke({ op: "probe" });
  console.log(JSON.stringify({ probe }));
  const nativeLimitObserved = probe.oversizedError.length > 0 && probe.transactionOversizedError.length > 0;
  const legacy128KiBLimitObserved = probe.sizes[0].error.length > 0;
  if (nativeLimitObserved) assert.match(probe.oversizedError, /128|too.?big|limit|size/i);
  assert.equal(probe.recovered, "recovered");
  report.push({ check: "native value-size and transaction recovery probe", nativeLimitObserved, legacy128KiBLimitObserved, ...probe });
  for (const count of [128, 129, 256]) {
    const result = await invoke({ op: "keys", count });
    assert.equal(result.persisted, result.error ? 0 : count, "Transaction must either commit all keys or none");
    report.push({ check: "changed keys transaction probe", ...result });
  }
  const makeWorld = (revision, size) => ({
    revision,
    players: Object.fromEntries(Array.from({ length: size }, (_, i) => [`player-${i}`, { id: `player-${i}`, inventory: { ore: i }, biography: `${revision}:${i}:` + "🌌世界".repeat(2500) }])),
    trades: Array.from({ length: 240 }, (_, i) => ({ id: `trade-${i}`, seller: `player-${i % size}`, buyer: `player-${(i + 1) % size}`, amount: i + revision })),
    replay_cache: Object.fromEntries(Array.from({ length: 160 }, (_, i) => [`action-${i}`, { status: 200, result: { player_id: `player-${i % size}`, revision, receipt: "receipt:" + "r".repeat(1200) } }])),
    edge: { empty: "", unicode: "\u0000🌌世界", bool: false, nil: null, number: 0 },
  });
  let expected;
  for (const [revision, size] of [[1, 600], [2, 700], [3, 500]]) {
    expected = makeWorld(revision, size);
    const bytes = Buffer.byteLength(JSON.stringify(expected));
    assert.ok(bytes > 2 * 1024 * 1024);
    const result = await invoke({ op: "save", world: expected });
    assert.deepEqual(result.world, expected);
    const chunks = result.keys.filter(key => key.startsWith("__noema_world_chunk:"));
    if (nativeLimitObserved) assert.ok(result.manifest?.__noema_world_snapshot__, "Oversized world must use chunked helper fallback");
    if (result.manifest?.__noema_world_snapshot__) {
      assert.ok(result.manifest.count > 1);
      assert.equal(chunks.length, result.manifest.count, "Replacement must remove all previous-generation chunks");
      assert.ok(chunks.every(key => key.startsWith(`__noema_world_chunk:${result.manifest.generation}:`)));
    } else assert.equal(chunks.length, 0);
    report.push({ check: "multi-MB snapshot replacement", revision, bytes, chunks: chunks.length });
    await runtime.dispose();
    runtime = create();
    const reloaded = await invoke({ op: "load" });
    assert.deepEqual(reloaded.world, expected);
    report.push({ check: "cold restart preserved complete players/trades/replay cache", revision });
  }
  const beforeFailure = await invoke({ op: "load" });
  const failed = await invoke({ op: "fail-save", world: makeWorld(99, 600) });
  assert.match(failed.rejected, /injected snapshot publication failure/);
  assert.deepEqual(failed.world, expected);
  assert.deepEqual(failed.keys, beforeFailure.keys, "Failed publication must leave no partial generation");
  await runtime.dispose();
  runtime = create();
  const afterFailureRestart = await invoke({ op: "load" });
  assert.deepEqual(afterFailureRestart.world, expected);
  assert.deepEqual(afterFailureRestart.keys, beforeFailure.keys);
  report.push({ check: "failed manifest publication rolls back all chunks and survives cold restart" });
  const small = { players: {}, trades: [], replay_cache: {}, revision: 4 };
  const result = await invoke({ op: "save", world: small });
  assert.deepEqual(result.world, small);
  assert.equal(result.keys.filter(key => key.startsWith("__noema_world_chunk:")).length, 0);
  report.push({ check: "small native snapshot replacement leaves no chunks" });
  const status = nativeLimitObserved ? "PASS" : "INCOMPLETE_NATIVE_LIMIT_NOT_ENFORCED";
  console.log(JSON.stringify({ status, report }, null, 2));
  if (!nativeLimitObserved) process.exitCode = 2;
} catch (error) {
  console.error(JSON.stringify({ status: "FAIL", report, error: String(error) }, null, 2));
  process.exitCode = 1;
} finally {
  if (runtime) await runtime.dispose();
  await rm(temporary, { recursive: true, force: true });
}
