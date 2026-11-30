#!/usr/bin/env node
/** Offline JSON UTF-8 proxy only. Never contacts a Worker, DO, database or API. */
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const jsonBytes = value => Buffer.byteLength(JSON.stringify(value), "utf8");
export const MAX_FIXTURE_BYTES = 2 * 1024 * 1024;
export const MAX_EXPANDED_BYTES = 16 * 1024 * 1024;

export function measureReplayCache(world, budgetBytes = 128 * 1024) {
  if (!Number.isSafeInteger(budgetBytes) || budgetBytes <= 0) throw new Error("positive integer budget required");
  if (!world || typeof world !== "object" || !world.seen_idempotency || Array.isArray(world.seen_idempotency)) {
    throw new Error("world.seen_idempotency object required");
  }
  const cache = world.seen_idempotency;
  const entries = Object.entries(cache);
  if (entries.length > 200 || jsonBytes(world) > MAX_EXPANDED_BYTES) throw new Error("bounded fixture exceeded");
  const base = { ...world, seen_idempotency: {} };
  const withoutObservation = Object.fromEntries(entries.map(([key, result]) => {
    const { observation: _omitted, ...rest } = result;
    return [key, rest];
  }));
  const sizes = entries.map(([, result]) => jsonBytes(result));
  const total = jsonBytes(world);
  const empty = jsonBytes(base);
  const cacheBytes = jsonBytes(cache);
  return {
    entries: entries.length,
    world_bytes: total,
    base_world_bytes: empty,
    cache_object_bytes: cacheBytes,
    cache_incremental_bytes: total - empty,
    cache_fraction: Number(((total - empty) / total).toFixed(6)),
    result_bytes: { min: sizes.length ? Math.min(...sizes) : 0, max: sizes.length ? Math.max(...sizes) : 0, sum: sizes.reduce((a, b) => a + b, 0) },
    hypothetical_without_observation_world_bytes: jsonBytes({ ...world, seen_idempotency: withoutObservation }),
    exact_split: { world_value_bytes: empty, cache_value_bytes: cacheBytes, largest_result_bytes: sizes.length ? Math.max(...sizes) : 0 },
    illustrative_budget_bytes: budgetBytes,
    over_budget_bytes: Math.max(0, total - budgetBytes),
  };
}

export function reportFixture(fixture) {
  if (fixture.fixture_kind !== "offline-storage-qualification-v1") throw new Error("offline fixture marker required");
  if (!Array.isArray(fixture.samples) || fixture.samples.length !== 3) throw new Error("three bounded real-handler samples required");
  const rows = [0, 1, 28, 56, 200].map(count => {
    const seen_idempotency = Object.fromEntries(Array.from({ length: count }, (_, i) => [
      `player.fixture::sample.${String(i).padStart(3, "0")}`,
      fixture.samples[i % fixture.samples.length].result,
    ]));
    return measureReplayCache({ ...fixture.world, seen_idempotency });
  });
  return {
    schema: "offline-replay-cache-bytes/v1",
    metric: "JSON UTF-8 bytes, not Cloudflare serialized value size or a production capacity claim",
    sample_commands: fixture.samples.map(sample => sample.command),
    expansion: "Round-robin copies of real LOOK, INSPECT and MOVE results with fixed-width synthetic keys. No policy applied.",
    rows,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error("usage: node scripts/measure-replay-cache.mjs LOCAL_FIXTURE.json");
    const path = process.argv[2];
    if (/^https?:/i.test(path)) throw new Error("local fixture paths only");
    if (statSync(path).size > MAX_FIXTURE_BYTES) throw new Error("bounded fixture exceeded");
    const fixture = JSON.parse(readFileSync(path, "utf8"));
    console.log(JSON.stringify(reportFixture(fixture), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
