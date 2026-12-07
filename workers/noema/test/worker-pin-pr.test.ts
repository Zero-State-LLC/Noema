import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  extractWranglerVersionId,
  inferSourceCommit,
  patchSpecsCurrentState,
  pullRequestBody,
  reconcileAction,
  reconcileHostedLivePin,
  reconcilePullRequestBody,
  runCli,
  updateHostedLivePin,
  validatePinEqualsLive,
} from "../scripts/worker-pin-pr.mjs";

const SOURCE = "0123456789abcdef0123456789abcdef01234567";
const WORKER_VERSION = "11111111-2222-4333-8444-555555555555";

function compat() {
  return {
    schema_version: "noema-runtime-spec-compat/1.0",
    hosted_live: {
      world_id: "world.perihelion-reach-3",
      worker_version_id: "old-worker",
      specs_git: "26d840b13f789f2264c056bc6a97534e1977650d",
      official_client: "noema-client==0.3.5",
      note: "old note",
    },
  };
}

function live(worker = WORKER_VERSION) {
  return {
    product: "noema",
    stage: "0",
    env: "production",
    protocol_version: "1",
    world_id: "world.perihelion-reach-3",
    worker_version_id: worker,
    deployed_at: "2026-08-25T00:00:00.000Z",
  };
}

function ready(worldId = "world.perihelion-reach-3", genesisId = "genesis.abc123") {
  return { ready: true, world: { world_id: worldId, genesis_id: genesisId } };
}

describe("worker pin PR generator", () => {
  test("updates only after live evidence and records source commit plus deployment timestamp", () => {
    const result = updateHostedLivePin(compat(), {
      live: live(),
      ready: ready(),
      sourceCommit: SOURCE,
      expectedWorkerVersionId: WORKER_VERSION,
      fetchedAt: "2026-08-25T00:01:00.000Z",
      evidenceUrl: "https://noema.guru/version",
    });

    expect(result.previousWorkerVersionId).toBe("old-worker");
    expect(result.compat.hosted_live.worker_version_id).toBe(WORKER_VERSION);
    expect(result.compat.hosted_live.source_commit).toBe(SOURCE);
    expect(result.compat.hosted_live.deployed_at).toBe("2026-08-25T00:00:00.000Z");
    expect(result.compat.hosted_live.version_evidence).toMatchObject({
      url: "https://noema.guru/version",
      fetched_at: "2026-08-25T00:01:00.000Z",
      worker_version_id: WORKER_VERSION,
      source_commit: SOURCE,
      world_id: "world.perihelion-reach-3",
      genesis_id: "genesis.abc123",
      env: "production",
    });
    expect(result.compat.hosted_live.specs_git).toBe("26d840b13f789f2264c056bc6a97534e1977650d");
    expect(result.compat.hosted_live.note).toContain("READ from GET /version after successful production deployment");
    expect(result.compat.hosted_live.note).toContain("Genesis genesis.abc123");
    expect(() => validatePinEqualsLive(result.compat, live())).not.toThrow();
  });

  test("rejects live/pin mismatch", () => {
    expect(() => validatePinEqualsLive(compat(), live("other-worker"))).toThrow(
      /does not match live \/version/,
    );
  });

  test("rejects missing live deployment timestamp and invalid source commit", () => {
    expect(() => updateHostedLivePin(compat(), { live: { worker_version_id: "new" }, ready: ready(), sourceCommit: SOURCE, expectedWorkerVersionId: "new" })).toThrow(
      /missing deployed_at/,
    );
    expect(() => updateHostedLivePin(compat(), { live: live(), ready: ready(), sourceCommit: "main", expectedWorkerVersionId: WORKER_VERSION })).toThrow(
      /source commit/,
    );
  });

  test("rejects stale live evidence and missing authoritative ready fields", () => {
    expect(() => updateHostedLivePin(compat(), { live: live(), ready: ready(), sourceCommit: SOURCE, expectedWorkerVersionId: "99999999-2222-4333-8444-555555555555" })).toThrow(/does not match Wrangler deployment output/);
    expect(() => updateHostedLivePin(compat(), { live: live(), ready: ready("world.other"), sourceCommit: SOURCE, expectedWorkerVersionId: WORKER_VERSION })).toThrow(/world_id/);
    expect(() => updateHostedLivePin(compat(), { live: live(), ready: { ready: true, world: { world_id: "world.perihelion-reach-3" } }, sourceCommit: SOURCE, expectedWorkerVersionId: WORKER_VERSION })).toThrow(/genesis_id/);
  });

  test("extracts exactly one Worker version id from Wrangler output", () => {
    expect(extractWranglerVersionId(`Uploaded noema-worker\nWorker Version ID: ${WORKER_VERSION}\n`)).toBe(WORKER_VERSION);
    expect(() => extractWranglerVersionId("Uploaded noema-worker")).toThrow(/exactly one Worker version id/);
    expect(() => extractWranglerVersionId(`Worker Version ID: ${WORKER_VERSION}\nWorker Version ID: 99999999-2222-4333-8444-555555555555`)).toThrow(/exactly one Worker version id/);
  });

  test("CLI generates spec-compat edit, validates it, and writes review-preserving PR body", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noema-pin-"));
    const compatPath = path.join(dir, "spec-compat.json");
    const livePath = path.join(dir, "live-version.json");
    const bodyPath = path.join(dir, "body.md");
    fs.writeFileSync(compatPath, `${JSON.stringify(compat(), null, 2)}\n`);
    fs.writeFileSync(livePath, `${JSON.stringify(live(), null, 2)}\n`);
    const readyPath = path.join(dir, "ready.json");
    fs.writeFileSync(readyPath, `${JSON.stringify(ready(), null, 2)}\n`);

    runCli([
      "generate",
      "--compat",
      compatPath,
      "--live",
      livePath,
      "--ready",
      readyPath,
      "--expected-worker-version-id",
      WORKER_VERSION,
      "--source-commit",
      SOURCE,
      "--fetched-at",
      "2026-08-25T00:01:00.000Z",
      "--body-output",
      bodyPath,
    ]);
    runCli(["validate", "--compat", compatPath, "--live", livePath, "--ready", readyPath, "--expected-worker-version-id", WORKER_VERSION]);

    const updated = JSON.parse(fs.readFileSync(compatPath, "utf8"));
    expect(updated.hosted_live.worker_version_id).toBe(WORKER_VERSION);
    const body = fs.readFileSync(bodyPath, "utf8");
    expect(body).toContain("generated only after `npm run deploy` completed successfully");
    expect(body).toContain("CODEOWNERS review protection is preserved");
    expect(pullRequestBody(updateHostedLivePin(compat(), { live: live(), ready: ready(), sourceCommit: SOURCE, expectedWorkerVersionId: WORKER_VERSION }))).toContain(
      "Closes #554",
    );
  });
});

const OLD_WORKER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const NEXT_WORKER = "541e95f9-ce2b-477d-b6d7-6300a0a2a727";
const INFERRED = "036bac5d77076d9ee2ce1547db88813d26e8d639";
const EARLIER = "d32a7a831dbf79a8a476d09db974cac27e45190d";

function specsState() {
  return [
    "evidence_commits:",
    `  live_worker_version_id: ${OLD_WORKER}`,
    "runtimes:",
    "  production_alpha:",
    `    live_worker_version_id: ${OLD_WORKER}`,
    "    live_deployed_at: 2026-12-07T03:02:33.217233Z",
    `    live_source_commit: ${"a0e241901d5a1420685ed08aaf5cd3c88361b7f5"}`,
    "    official_client_pin: noema-client==0.3.5",
    "    pin_note: >-",
    `      Current live is ${OLD_WORKER}, deployed`,
    "      2026-12-07T03:02:33.217233Z from Noema source a0e24190.",
    "  historical_gate:",
    "    live_worker_version_id: 22222222-2222-4222-8222-222222222222",
    "",
  ].join("\n");
}

describe("live pin reconciler", () => {
  test("infers the main commit at or before deployed_at and skips a later one", () => {
    expect(inferSourceCommit([
      { sha: EARLIER, committedAt: "2026-12-07T00:59:50Z" },
      { sha: INFERRED, committedAt: "2026-12-07T03:45:26Z" },
    ], "2026-12-07T01:00:52Z")).toBe(EARLIER);
    expect(inferSourceCommit([
      { sha: EARLIER, committedAt: "2026-12-07T00:59:50Z" },
      { sha: INFERRED, committedAt: "2026-12-07T03:45:26Z" },
    ], "2026-12-07T03:46:06Z")).toBe(INFERRED);
  });

  test("dry-run reports the pin and leaves spec-compat.json bytes alone", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noema-pin-"));
    const compatPath = path.join(dir, "spec-compat.json");
    const livePath = path.join(dir, "live-version.json");
    const readyPath = path.join(dir, "ready.json");
    const bodyPath = path.join(dir, "body.md");
    const planPath = path.join(dir, "plan.json");
    const base = compat();
    base.hosted_live.official_client = "noema-client==0.3.5";
    const original = `${JSON.stringify(base, null, 2)}\n`;
    fs.writeFileSync(compatPath, original);
    fs.writeFileSync(livePath, `${JSON.stringify({ ...live(NEXT_WORKER), official_client: "noema-client==9.9.9" }, null, 2)}\n`);
    fs.writeFileSync(readyPath, `${JSON.stringify(ready(), null, 2)}\n`);

    const plan = runCli([
      "reconcile",
      "--dry-run",
      "--compat", compatPath,
      "--live", livePath,
      "--ready", readyPath,
      "--source-commit", INFERRED,
      "--fetched-at", "2026-12-07T03:47:00.000Z",
      "--body-output", bodyPath,
      "--plan-output", planPath,
    ]);

    expect(fs.readFileSync(compatPath, "utf8")).toBe(original);
    expect(plan.action).toBe("pin");
    expect(plan.branch).toBe(`automation/worker-pin-${NEXT_WORKER}`);
    expect(plan.dry_run).toBe(true);
    expect(plan.warnings.join("\n")).toContain("official_client");
    const body = fs.readFileSync(bodyPath, "utf8");
    expect(body).toContain("INFERRED");
    expect(body).toContain("inferred-main-at-deployed-at");
    expect(body).not.toContain("npm run deploy");
    expect(body).not.toContain("Closes #554");
  });

  test("the plan keeps main's pin after reconcile rewrites the compat file", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noema-pin-"));
    const compatPath = path.join(dir, "spec-compat.json");
    const livePath = path.join(dir, "live-version.json");
    const readyPath = path.join(dir, "ready.json");
    const planPath = path.join(dir, "plan.json");
    fs.writeFileSync(compatPath, `${JSON.stringify(compat(), null, 2)}\n`);
    fs.writeFileSync(livePath, `${JSON.stringify(live(NEXT_WORKER), null, 2)}\n`);
    fs.writeFileSync(readyPath, `${JSON.stringify(ready(), null, 2)}\n`);

    const plan = runCli([
      "reconcile",
      "--compat", compatPath,
      "--live", livePath,
      "--ready", readyPath,
      "--source-commit", INFERRED,
      "--fetched-at", "2026-12-07T03:47:00.000Z",
      "--plan-output", planPath,
    ]);

    expect(JSON.parse(fs.readFileSync(compatPath, "utf8")).hosted_live.worker_version_id).toBe(NEXT_WORKER);
    expect(plan.pinned_worker_version_id).toBe("old-worker");
    expect(runCli([
      "decide",
      "--pinned", plan.pinned_worker_version_id,
      "--live", NEXT_WORKER,
      "--branch-pins-live", "false",
    ]).action).toBe("create");
  });

  test("apply updates the worker pin and a second pass is up to date", () => {
    const result = reconcileHostedLivePin(compat(), {
      live: live(NEXT_WORKER),
      ready: ready(),
      sourceCommit: INFERRED,
      fetchedAt: "2026-12-07T03:47:00.000Z",
    });
    expect(result.action).toBe("pin");
    expect(result.compat.hosted_live.worker_version_id).toBe(NEXT_WORKER);
    expect(result.compat.hosted_live.source_commit).toBe(INFERRED);
    expect(result.compat.hosted_live.note).toContain("INFERRED");
    expect(result.compat.hosted_live.note).not.toContain("successful production deployment");
    expect(result.compat.hosted_live.specs_git).toBe("26d840b13f789f2264c056bc6a97534e1977650d");

    const again = reconcileHostedLivePin(result.compat, {
      live: live(NEXT_WORKER),
      ready: ready(),
    });
    expect(again.action).toBe("up-to-date");
    expect(again.branch).toBe(result.branch);
  });

  test("refuses a frozen world and keeps one open pull request per live version", () => {
    expect(() => reconcileHostedLivePin(compat(), {
      live: { ...live(), world_id: "world-01" },
      ready: ready("world-01", "genesis.ef578f4ffceeccd0"),
      sourceCommit: INFERRED,
    })).toThrow(/frozen world/);

    const open = { number: 4, headRefName: `automation/worker-pin-${OLD_WORKER}` };
    expect(reconcileAction({
      pinnedVersion: OLD_WORKER,
      liveVersion: NEXT_WORKER,
      openPrs: [open, { number: 9, headRefName: "feat/other" }],
    })).toEqual({
      action: "create",
      branch: `automation/worker-pin-${NEXT_WORKER}`,
      close: [open],
    });
    expect(reconcileAction({
      pinnedVersion: OLD_WORKER,
      liveVersion: NEXT_WORKER,
      openPrs: [{ number: 5, headRefName: `automation/worker-pin-${NEXT_WORKER}` }],
    }).action).toBe("already-open");
    expect(reconcileAction({
      pinnedVersion: NEXT_WORKER,
      liveVersion: NEXT_WORKER,
      openPrs: [open],
    })).toMatchObject({ action: "up-to-date", close: [open] });
    expect(reconcileAction({
      pinnedVersion: OLD_WORKER,
      liveVersion: NEXT_WORKER,
      openPrs: [],
      branchPinsLive: true,
    }).action).toBe("reopen");
    expect(reconcilePullRequestBody(reconcileHostedLivePin(compat(), {
      live: live(NEXT_WORKER),
      ready: ready(),
      sourceCommit: INFERRED,
      fetchedAt: "2026-12-07T03:47:00.000Z",
    }))).toContain("official_client_pin");
  });

  test("patches only the live Specs pin and a dry-run writes nothing", () => {
    const original = specsState();
    const patched = patchSpecsCurrentState(original, {
      workerVersionId: NEXT_WORKER,
      deployedAt: "2026-12-07T03:46:06.618055Z",
      sourceCommit: INFERRED,
    });
    expect(patched.changed).toBe(true);
    expect(patched.narrativeUpdated).toBe(true);
    expect(patched.text).toContain(`evidence_commits:\n  live_worker_version_id: ${NEXT_WORKER}`);
    expect(patched.text).toContain(`    live_worker_version_id: ${NEXT_WORKER}`);
    expect(patched.text).toContain(`    live_source_commit: ${INFERRED}`);
    expect(patched.text).toContain("official_client_pin: noema-client==0.3.5");
    expect(patched.text).toContain("22222222-2222-4222-8222-222222222222");
    expect(patched.text).toContain(`Prior reconciled live was ${OLD_WORKER}`);
    expect(patchSpecsCurrentState(patched.text, {
      workerVersionId: NEXT_WORKER,
      deployedAt: "2026-12-07T03:46:06.618055Z",
      sourceCommit: INFERRED,
    }).changed).toBe(false);
    const shortSource = patched.text.replace(INFERRED, INFERRED.slice(0, 8));
    expect(patchSpecsCurrentState(shortSource, {
      workerVersionId: NEXT_WORKER,
      deployedAt: "2026-12-07T03:46:06.618055Z",
      sourceCommit: INFERRED,
    }).changed).toBe(false);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noema-specs-pin-"));
    const statePath = path.join(dir, "current-state.v1.yaml");
    fs.writeFileSync(statePath, original);
    const plan = runCli([
      "patch-specs",
      "--dry-run",
      "--state", statePath,
      "--worker-version-id", NEXT_WORKER,
      "--deployed-at", "2026-12-07T03:46:06.618055Z",
      "--source-commit", INFERRED,
    ]);
    expect(fs.readFileSync(statePath, "utf8")).toBe(original);
    expect(plan.action).toBe("pin");
    expect(plan.dry_run).toBe(true);
  });
});
