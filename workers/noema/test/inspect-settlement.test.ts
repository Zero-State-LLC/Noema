import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { openApiAvailable, openApiRpcPresent } from "../scripts/settlement-chain.mjs";

const SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../scripts/inspect-settlement.mjs"),
  "utf8",
);

describe("inspect-settlement.mjs", () => {
  it("does not POST to settlement RPC paths", () => {
    expect(SRC).not.toMatch(/\/rest\/v1\/rpc\/noema_commit_canonical_settlement/);
    expect(SRC).not.toMatch(/\/rest\/v1\/rpc\/noema_adopt_live_world_head/);
    expect(SRC).not.toMatch(/method:\s*["']POST["']/);
    expect(SRC).toMatch(/application\/openapi\+json/);
    expect(SRC).toMatch(/openapi_unavailable/);
  });

  it("treats missing OpenAPI as unavailable and never invents RPC presence", () => {
    expect(openApiAvailable(404, { paths: {} })).toBe(false);
    expect(openApiAvailable(200, { parse_error: true, bytes: 12 })).toBe(false);
    expect(openApiAvailable(200, { swagger: "2.0" })).toBe(false);
    expect(openApiAvailable(200, { paths: {} })).toBe(true);
    expect(openApiRpcPresent({ paths: { "/rpc/noema_commit_canonical_settlement": {} } }, "noema_commit_canonical_settlement")).toBe(true);
    expect(openApiRpcPresent({ paths: { "/rpc/other": {} } }, "noema_adopt_live_world_head")).toBe(false);
  });
});

describe("command receipt rollout preflight", () => {
  it("requires both command RPCs before a production deployment", async () => {
    const { spawnSync } = await import("node:child_process");
    const script = join(dirname(fileURLToPath(import.meta.url)), "../scripts/inspect-settlement.mjs");
    const legacy = ["noema_commit_canonical_settlement", "noema_adopt_live_world_head"];
    const required = ["noema_commit_command_settlement", "noema_get_command_settlement"];
    for (const missing of [[], [required[0]], [required[1]]]) {
      const paths = Object.fromEntries([...legacy, ...required.filter(n => !missing.includes(n))].map(n => ["/rpc/" + n, {}]));
      const stub = `globalThis.fetch = async url => Response.json(url.endsWith("/rest/v1/") ? {paths:${JSON.stringify(paths)}} : []);`;
      const run = spawnSync(process.execPath, [
        "--import", "data:text/javascript," + encodeURIComponent(stub),
        script, "--require-command-receipts",
      ], { encoding: "utf8", env: { ...process.env, SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture" } });
      expect(run.status).toBe(missing.length ? 1 : 0);
      expect(JSON.parse(run.stdout).command_receipts.missing).toEqual(missing);
    }
  });
});
