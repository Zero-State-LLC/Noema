#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_VERSION_URL = "https://noema.guru/version";
const LIVE_PLAY_WORLD = "world.perihelion-reach-3";
const FROZEN_WORLDS = new Set(["world-01", "world.perihelion-reach"]);
const WORKER_VERSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PIN_BRANCH_PREFIX = "automation/worker-pin-";
export const SOURCE_COMMIT_ATTRIBUTION = "inferred-main-at-deployed-at";

function fail(message) {
  const error = new Error(message);
  error.noemaPinError = true;
  throw error;
}

export function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function normalizeLiveVersion(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail("live /version evidence must be a JSON object");
  }
  const workerVersionId = String(input.worker_version_id || "").trim();
  const deployedAt = String(input.deployed_at || "").trim();
  if (!workerVersionId) fail("live /version evidence is missing worker_version_id");
  if (!deployedAt) fail("live /version evidence is missing deployed_at");
  const deployedDate = new Date(deployedAt);
  if (Number.isNaN(deployedDate.valueOf())) {
    fail(`live /version deployed_at is not a valid timestamp: ${deployedAt}`);
  }
  return {
    product: typeof input.product === "string" ? input.product : undefined,
    stage: typeof input.stage === "string" ? input.stage : undefined,
    env: typeof input.env === "string" ? input.env : undefined,
    protocol_version:
      typeof input.protocol_version === "string" ? input.protocol_version : undefined,
    world_id: typeof input.world_id === "string" ? input.world_id : undefined,
    worker_version_id: workerVersionId,
    deployed_at: deployedDate.toISOString(),
    official_client: typeof input.official_client === "string" ? input.official_client : undefined,
    specs_git: typeof input.specs_git === "string" ? input.specs_git : undefined,
  };
}

export function normalizeReady(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("live /ready evidence must be a JSON object");
  if (typeof input.world_id === "string" && typeof input.genesis_id === "string") {
    const worldId = input.world_id.trim();
    const genesisId = input.genesis_id.trim();
    if (!worldId) fail("live /ready evidence is missing world.world_id");
    if (!genesisId) fail("live /ready evidence is missing world.genesis_id");
    return { world_id: worldId, genesis_id: genesisId };
  }
  const world = input.world && typeof input.world === "object" && !Array.isArray(input.world) ? input.world : null;
  const worldId = String(world?.world_id || "").trim();
  const genesisId = String(world?.genesis_id || "").trim();
  if (!worldId) fail("live /ready evidence is missing world.world_id");
  if (!genesisId) fail("live /ready evidence is missing world.genesis_id");
  if (input.ready !== true) fail("live /ready evidence is not ready=true");
  return { world_id: worldId, genesis_id: genesisId };
}

export function extractWranglerVersionId(output) {
  const matches = [...String(output || "").matchAll(/(?:worker\s+)?version(?:\s+id)?[^0-9a-f]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi)].map((m) => m[1].toLowerCase());
  const unique = [...new Set(matches)];
  if (unique.length !== 1) fail(`Wrangler deployment output must contain exactly one Worker version id, found ${unique.length}`);
  return unique[0];
}

export function validateSourceCommit(sourceCommit) {
  const value = String(sourceCommit || "").trim();
  if (!/^[0-9a-f]{40}$/i.test(value)) {
    fail(`source commit must be a 40-character git SHA, got: ${sourceCommit || ""}`);
  }
  return value.toLowerCase();
}

export function updateHostedLivePin(compat, options) {
  if (!compat || typeof compat !== "object" || Array.isArray(compat)) {
    fail("spec-compat.json must be a JSON object");
  }
  if (!compat.hosted_live || typeof compat.hosted_live !== "object" || Array.isArray(compat.hosted_live)) {
    fail("spec-compat.json is missing hosted_live object");
  }
  const live = normalizeLiveVersion(options.live);
  const ready = normalizeReady(options.ready);
  const expectedWorkerVersionId = String(options.expectedWorkerVersionId || "").trim().toLowerCase();
  if (!expectedWorkerVersionId) fail("expected Wrangler worker version id is required");
  if (live.worker_version_id.toLowerCase() !== expectedWorkerVersionId) {
    fail(`live /version worker_version_id (${live.worker_version_id}) does not match Wrangler deployment output (${expectedWorkerVersionId})`);
  }
  if (live.world_id !== ready.world_id) {
    fail(`live /version world_id (${live.world_id || "missing"}) does not match live /ready world.world_id (${ready.world_id})`);
  }
  const sourceCommit = validateSourceCommit(options.sourceCommit);
  const fetchedAt = new Date(options.fetchedAt || new Date()).toISOString();
  const evidenceUrl = options.evidenceUrl || DEFAULT_VERSION_URL;
  const previousWorkerVersionId = compat.hosted_live.worker_version_id || null;

  const next = structuredClone(compat);
  next.hosted_live.worker_version_id = live.worker_version_id;
  next.hosted_live.source_commit = sourceCommit;
  next.hosted_live.deployed_at = live.deployed_at;
  next.hosted_live.version_evidence = {
    url: evidenceUrl,
    fetched_at: fetchedAt,
    worker_version_id: live.worker_version_id,
    deployed_at: live.deployed_at,
    source_commit: sourceCommit,
    world_id: ready.world_id,
    genesis_id: ready.genesis_id,
    env: live.env,
    protocol_version: live.protocol_version,
  };
  next.hosted_live.note =
    `Production PLAY default. Worker ${live.worker_version_id} published ${live.deployed_at}, ` +
    `READ from GET /version after successful production deployment of source commit ${sourceCommit}. ` +
    `Generated post-deploy pin PR evidence fetched ${fetchedAt} from ${evidenceUrl}; ` +
    `world_id ${ready.world_id} and Genesis ${ready.genesis_id} were derived from live /version + /ready. ` +
    `Prior worker_version_id was ${previousWorkerVersionId || "unknown"}. ` +
    `A new worker_version_id does not imply a Specs pin change; specs_git remains the live build's Specs alignment unless changed by the deployed source. ` +
    `Prior PLAY world.perihelion-reach-2 / genesis.dbeb43d198ce81b1 is not reseeding. Frozen first world remains genesis.ef578f4ffceeccd0 on world-01 (operator-only).`;

  validatePinEqualsLive(next, live);
  return { compat: next, live, ready, sourceCommit, previousWorkerVersionId, fetchedAt, evidenceUrl, expectedWorkerVersionId };
}

export function validatePinEqualsLive(compat, liveInput) {
  const live = normalizeLiveVersion(liveInput);
  const pinned = compat?.hosted_live?.worker_version_id;
  if (pinned !== live.worker_version_id) {
    fail(
      `hosted_live.worker_version_id (${pinned || "missing"}) does not match live /version (${live.worker_version_id})`,
    );
  }
  return true;
}

export function pullRequestBody(result) {
  const evidence = result.live;
  return [
    "## Post-deployment Worker pin update",
    "",
    "This PR was generated only after `npm run deploy` completed successfully in the production deployment workflow. It does not write to `main` directly.",
    "",
    "### Live `/version` evidence",
    "",
    `- Evidence URL: ${result.evidenceUrl}`,
    `- Fetched at: ${result.fetchedAt}`,
    `- Worker version id: ${evidence.worker_version_id}`,
    `- Deployed at: ${evidence.deployed_at}`,
    `- Source commit deployed by workflow: ${result.sourceCommit}`,
    `- Wrangler deployment output Worker version id: ${result.expectedWorkerVersionId}`,
    `- World id: ${result.ready.world_id}`,
    `- Genesis id: ${result.ready.genesis_id}`,
    evidence.env ? `- Environment: ${evidence.env}` : null,
    evidence.protocol_version ? `- Protocol version: ${evidence.protocol_version}` : null,
    "",
    "### Validation",
    "",
    "- `spec-compat.json hosted_live.worker_version_id` was updated from live `/version` evidence.",
    "- The workflow re-runs the pin validator after the edit, rejecting stale live `/version` responses, live/pin mismatch, and `/version` vs `/ready` world mismatch before opening or updating the PR.",
    "- Scheduled `pin-currency` drift monitoring is preserved as an independent monitor.",
    "- CODEOWNERS review protection is preserved because this is a normal pull request.",
    "",
    "Closes #554 when merged.",
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export function pinBranch(workerVersionId) {
  const id = String(workerVersionId || "").trim().toLowerCase();
  if (!WORKER_VERSION_ID.test(id)) fail(`worker version id must be a UUID, got: ${workerVersionId || ""}`);
  return `${PIN_BRANCH_PREFIX}${id}`;
}

// The workflow asks git (`rev-list --before`) instead of posting main's history
// into this process. This is the same choice, kept here so the tests can run it.
export function inferSourceCommit(commits, deployedAt) {
  const target = new Date(deployedAt).getTime();
  if (Number.isNaN(target)) fail(`deployed_at is not a valid timestamp: ${deployedAt}`);
  if (!Array.isArray(commits) || commits.length === 0) fail("commit list is empty");
  let best = null;
  for (const commit of commits) {
    const when = new Date(commit?.committedAt).getTime();
    if (Number.isNaN(when) || when > target) continue;
    if (!best || when > best.when) best = { sha: commit.sha, when };
  }
  if (!best) fail(`no commit at or before ${deployedAt}`);
  return validateSourceCommit(best.sha);
}

function assertLivePlayWorld(live, ready) {
  if (FROZEN_WORLDS.has(live.world_id) || FROZEN_WORLDS.has(ready.world_id)) {
    fail(`refusing to pin frozen world ${live.world_id || ready.world_id}`);
  }
  if (ready.world_id !== LIVE_PLAY_WORLD) {
    fail(`refusing to pin live world ${ready.world_id}; expected ${LIVE_PLAY_WORLD}`);
  }
}

function pinWarnings(compat, rawLive) {
  const warnings = [];
  const pinnedClient = compat?.hosted_live?.official_client;
  const liveClient = rawLive?.official_client;
  if (typeof liveClient === "string" && typeof pinnedClient === "string" && liveClient !== pinnedClient) {
    warnings.push(
      `GET /version official_client is ${liveClient}; spec-compat.json hosted_live.official_client is ${pinnedClient}. Left unchanged.`,
    );
  }
  const pinnedSpecs = compat?.hosted_live?.specs_git;
  const liveSpecs = rawLive?.specs_git;
  if (typeof liveSpecs === "string" && typeof pinnedSpecs === "string" && liveSpecs !== pinnedSpecs) {
    warnings.push(
      `GET /version specs_git is ${liveSpecs}; spec-compat.json hosted_live.specs_git is ${pinnedSpecs}. Left unchanged.`,
    );
  }
  return warnings;
}

/**
 * @param {object} compat
 * @param {object} options
 * @returns {{
 *   action: "pin" | "up-to-date",
 *   branch: string,
 *   title: string,
 *   pinnedWorkerVersionId: string,
 *   compat: { hosted_live: { worker_version_id: string, source_commit: string, note: string, specs_git: string, official_client?: string } },
 *   warnings: string[],
 * }}
 */
export function reconcileHostedLivePin(compat, options) {
  const live = normalizeLiveVersion(options.live);
  const ready = normalizeReady(options.ready);
  assertLivePlayWorld(live, ready);
  const pinned = String(compat?.hosted_live?.worker_version_id || "");
  const branch = pinBranch(live.worker_version_id);
  const title = `chore: pin live Worker ${live.worker_version_id}`;
  const warnings = pinWarnings(compat, options.live);
  if (pinned.toLowerCase() === live.worker_version_id.toLowerCase()) {
    return {
      action: "up-to-date",
      branch,
      title,
      pinnedWorkerVersionId: pinned,
      live,
      ready,
      warnings,
      compat,
      sourceCommitAttribution: SOURCE_COMMIT_ATTRIBUTION,
    };
  }
  const sourceCommit = validateSourceCommit(options.sourceCommit);
  const result = updateHostedLivePin(compat, {
    live: options.live,
    ready: options.ready,
    sourceCommit,
    expectedWorkerVersionId: live.worker_version_id,
    evidenceUrl: options.evidenceUrl,
    fetchedAt: options.fetchedAt,
  });
  result.compat.hosted_live.note =
    `Production PLAY default. Worker ${live.worker_version_id} published ${live.deployed_at}, ` +
    `READ from GET /version by the live-pin reconciler. This publish did not run deploy-worker-pin-pr.yml. ` +
    `Source commit ${sourceCommit} is INFERRED as origin/main at deployed_at; GET /version does not report a source commit. ` +
    `Evidence fetched ${result.fetchedAt} from ${result.evidenceUrl}; ` +
    `world_id ${ready.world_id} and Genesis ${ready.genesis_id} were derived from live /version + /ready. ` +
    `Prior worker_version_id was ${result.previousWorkerVersionId || "unknown"}. ` +
    `A new worker_version_id does not imply a Specs pin change; specs_git remains the live build's Specs alignment unless changed by the deployed source. ` +
    `Prior PLAY world.perihelion-reach-2 / genesis.dbeb43d198ce81b1 is not reseeding. Frozen first world remains genesis.ef578f4ffceeccd0 on world-01 (operator-only).`;
  return {
    action: "pin",
    branch,
    title,
    pinnedWorkerVersionId: pinned,
    sourceCommitAttribution: SOURCE_COMMIT_ATTRIBUTION,
    warnings,
    ...result,
  };
}

export function reconcilePullRequestBody(result) {
  const evidence = result.live;
  const warnings = result.warnings || [];
  return [
    "## Live Worker pin reconciliation",
    "",
    "GET https://noema.guru/version and `spec-compat.json` `hosted_live.worker_version_id` disagree. This pull request records the live Worker. Publication stays on the dispatch-only deploy workflow. `main` is not pushed.",
    "",
    "### Live `/version` evidence",
    "",
    `- Evidence URL: ${result.evidenceUrl}`,
    `- Fetched at: ${result.fetchedAt}`,
    `- Worker version id: ${evidence.worker_version_id}`,
    `- Deployed at: ${evidence.deployed_at}`,
    `- Previous pin: ${result.previousWorkerVersionId || "unknown"}`,
    `- World id: ${result.ready.world_id}`,
    `- Genesis id: ${result.ready.genesis_id}`,
    evidence.env ? `- Environment: ${evidence.env}` : null,
    evidence.protocol_version ? `- Protocol version: ${evidence.protocol_version}` : null,
    "",
    "### Source commit",
    "",
    `- \`${result.sourceCommit}\` is INFERRED as the \`origin/main\` commit whose committer time is at or before \`deployed_at\` (${SOURCE_COMMIT_ATTRIBUTION}).`,
    "- GET /version reports the version id and the deploy time. It does not report a source commit, and this publish has no Wrangler log from `deploy-worker-pin-pr.yml`.",
    "",
    "### Specs current-state",
    "",
    "The companion Noema-Specs pull request updates `evidence_commits.live_worker_version_id`, `runtimes.production_alpha.live_worker_version_id`, `live_deployed_at`, and `live_source_commit`.",
    "`official_client_pin` stays as recorded. Specs `validate_direction.py` requires `psr1_client_version` to equal that field, so a client bump is a separate change.",
    "",
    warnings.length ? "### Warnings" : null,
    warnings.length ? "" : null,
    ...warnings.map((warning) => `- ${warning}`),
    warnings.length ? "" : null,
    "### Validation",
    "",
    "- `hosted_live.worker_version_id` is taken from live `/version`.",
    "- `/version` world_id must match `/ready` world.world_id, and that world must be `world.perihelion-reach-3`.",
    "- One open pin pull request per live version, on branch `automation/worker-pin-<worker_version_id>`.",
    "- Scheduled `pin-currency` still fails while `main` disagrees with live `/version`.",
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/**
 * @param {{
 *   pinnedVersion?: string,
 *   liveVersion: string,
 *   openPrs?: { number: number, headRefName: string }[],
 *   branchPinsLive?: boolean,
 * }} input
 * @returns {{ action: "up-to-date" | "already-open" | "reopen" | "create", branch: string, close: { number: number, headRefName: string }[] }}
 */
export function reconcileAction({ pinnedVersion, liveVersion, openPrs = [], branchPinsLive = false }) {
  const branch = pinBranch(liveVersion);
  const pinnedId = String(pinnedVersion || "").trim().toLowerCase();
  const liveId = String(liveVersion || "").trim().toLowerCase();
  const open = Array.isArray(openPrs) ? openPrs : [];
  const close = open.filter(
    (pr) => String(pr?.headRefName || "").startsWith(PIN_BRANCH_PREFIX) && pr.headRefName !== branch,
  );
  if (pinnedId === liveId) return { action: "up-to-date", branch, close };
  if (open.some((pr) => pr.headRefName === branch)) return { action: "already-open", branch, close };
  if (branchPinsLive) return { action: "reopen", branch, close };
  return { action: "create", branch, close };
}

export function patchSpecsCurrentState(text, fields) {
  const workerVersionId = String(fields.workerVersionId || "").trim().toLowerCase();
  if (!WORKER_VERSION_ID.test(workerVersionId)) {
    fail(`worker version id must be a UUID, got: ${fields.workerVersionId || ""}`);
  }
  const sourceCommit = validateSourceCommit(fields.sourceCommit);
  const deployedAt = String(fields.deployedAt || "").trim();
  if (!deployedAt || Number.isNaN(new Date(deployedAt).valueOf())) {
    fail(`deployed_at is not a valid timestamp: ${fields.deployedAt || ""}`);
  }
  const lines = String(text).split("\n");
  let section = null;
  let subsection = null;
  const counts = { evidence: 0, production: 0, deployed: 0, source: 0 };
  let previousWorker = null;
  let previousSource = null;
  let evidenceAlready = false;
  let productionAlready = false;
  for (let i = 0; i < lines.length; i += 1) {
    // Pin keys are bare identifiers. A hyphen or a dot in the key is not one of
    // those fields, so the line stays as written.
    const match = /^(\s*)([A-Za-z0-9_]+):(.*)$/.exec(lines[i]);
    if (!match) continue;
    const indent = match[1].length;
    const key = match[2];
    if (indent === 0) {
      section = key;
      subsection = null;
      continue;
    }
    if (section === "runtimes" && indent === 2) {
      subsection = key;
      continue;
    }
    if (section === "evidence_commits" && indent === 2 && key === "live_worker_version_id") {
      counts.evidence += 1;
      evidenceAlready = match[3].trim().split(/\s+/)[0].toLowerCase() === workerVersionId;
      lines[i] = `  live_worker_version_id: ${workerVersionId}`;
      continue;
    }
    if (section !== "runtimes" || subsection !== "production_alpha" || indent !== 4) continue;
    if (key === "live_worker_version_id") {
      counts.production += 1;
      previousWorker = match[3].trim().split(/\s+/)[0];
      productionAlready = previousWorker.toLowerCase() === workerVersionId;
      lines[i] = `    live_worker_version_id: ${workerVersionId}`;
    } else if (key === "live_deployed_at") {
      counts.deployed += 1;
      lines[i] = `    live_deployed_at: ${deployedAt}`;
    } else if (key === "live_source_commit") {
      counts.source += 1;
      previousSource = match[3].trim().split(/\s+/)[0];
      lines[i] = `    live_source_commit: ${sourceCommit}`;
    }
  }
  if (counts.evidence !== 1 || counts.production !== 1 || counts.deployed !== 1 || counts.source !== 1) {
    fail(`current-state pin fields were not found uniquely: ${JSON.stringify(counts)}`);
  }
  // The worker version id is the pin. A short source commit beside the same id
  // is already recorded; rewriting it would open a pull request every run.
  if (evidenceAlready && productionAlready) {
    return {
      text: String(text),
      changed: false,
      narrativeUpdated: false,
      workerVersionId,
      sourceCommit,
      deployedAt,
      previousWorker,
    };
  }
  let narrativeUpdated = false;
  if (previousWorker && previousWorker !== workerVersionId) {
    const currentLine = /^(\s+)Current live is ([0-9a-f-]{36}), deployed\s*$/;
    const nextLine = /^(\s+)(\S+) from Noema source ([0-9a-f]{7,40})\.\s*$/;
    for (let i = 0; i < lines.length - 1; i += 1) {
      const current = currentLine.exec(lines[i]);
      const next = nextLine.exec(lines[i + 1]);
      if (!current || !next || current[2] !== previousWorker) continue;
      const pad = current[1];
      lines[i] = `${pad}Current live is ${workerVersionId}, deployed`;
      lines[i + 1] = `${pad}${deployedAt} from Noema source ${sourceCommit}.`;
      const prior = `${pad}Prior reconciled live was ${previousWorker}${previousSource ? ` (source ${previousSource})` : ""}.`;
      if (!lines[i + 2] || !lines[i + 2].includes(previousWorker)) lines.splice(i + 2, 0, prior);
      narrativeUpdated = true;
      break;
    }
  }
  const nextText = lines.join("\n");
  return {
    text: nextText,
    changed: nextText !== String(text),
    narrativeUpdated,
    workerVersionId,
    sourceCommit,
    deployedAt,
    previousWorker,
  };
}

export function specsPullRequestBody(result) {
  return [
    "## Specs live Worker pin",
    "",
    `Records Worker \`${result.workerVersionId}\` from GET https://noema.guru/version, deployed \`${result.deployedAt}\`.`,
    "",
    "### Fields",
    "",
    "- `evidence_commits.live_worker_version_id`",
    "- `runtimes.production_alpha.live_worker_version_id`",
    "- `runtimes.production_alpha.live_deployed_at`",
    "- `runtimes.production_alpha.live_source_commit`",
    "",
    `\`${result.sourceCommit}\` is INFERRED as Noema \`origin/main\` at \`deployed_at\` (${SOURCE_COMMIT_ATTRIBUTION}).`,
    result.narrativeUpdated
      ? "The `pin_note` sentence that begins `Current live is` now names this Worker. The previous id stays on the next line."
      : "The `pin_note` narrative was left as it stood. The structured fields above are the freshness pin.",
    "",
    "`official_client_pin` is unchanged. `validate_direction.py` requires `psr1_client_version` to equal it.",
    "",
    "This pull request records the live Worker. It publishes nothing.",
    "",
  ].join("\n");
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { command, dryRun: false };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--dry-run") {
      opts.dryRun = true;
      continue;
    }
    if (!arg.startsWith("--")) fail(`unexpected positional argument: ${arg}`);
    const key = arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const value = rest[i + 1];
    if (!value || value.startsWith("--")) fail(`missing value for ${arg}`);
    opts[key] = value;
    i += 1;
  }
  return opts;
}

function writeJsonFile(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function writePlan(opts, plan) {
  const json = `${JSON.stringify(plan, null, 2)}\n`;
  if (opts.planOutput) fs.writeFileSync(path.resolve(opts.planOutput), json, "utf8");
  console.log(json.trimEnd());
  return plan;
}

function publicPlan(result) {
  return {
    action: result.action,
    branch: result.branch,
    title: result.title,
    pinned_worker_version_id: result.pinnedWorkerVersionId || null,
    live_worker_version_id: result.live?.worker_version_id || null,
    deployed_at: result.live?.deployed_at || null,
    source_commit: result.sourceCommit || null,
    source_commit_attribution: result.sourceCommitAttribution || null,
    warnings: result.warnings || [],
  };
}

export function runCli(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const commands = new Set([
    "generate",
    "validate",
    "extract-wrangler-version",
    "reconcile",
    "decide",
    "patch-specs",
  ]);
  if (!commands.has(opts.command)) {
    fail("usage: worker-pin-pr.mjs <generate|validate|extract-wrangler-version|reconcile|decide|patch-specs> [--dry-run]");
  }
  if (opts.command === "decide") {
    if (!opts.pinned || !opts.live) fail("--pinned and --live are required");
    const openPrs = opts.openPrs ? readJsonFile(path.resolve(opts.openPrs)) : [];
    const decision = reconcileAction({
      pinnedVersion: opts.pinned,
      liveVersion: opts.live,
      openPrs,
      branchPinsLive: opts.branchPinsLive === "true",
    });
    return writePlan(opts, decision);
  }
  if (opts.command === "patch-specs") {
    if (!opts.state || !opts.workerVersionId || !opts.deployedAt || !opts.sourceCommit) {
      fail("--state, --worker-version-id, --deployed-at, and --source-commit are required");
    }
    const statePath = path.resolve(opts.state);
    const original = fs.readFileSync(statePath, "utf8");
    const patched = patchSpecsCurrentState(original, {
      workerVersionId: opts.workerVersionId,
      deployedAt: opts.deployedAt,
      sourceCommit: opts.sourceCommit,
    });
    if (!opts.dryRun && patched.changed) fs.writeFileSync(statePath, patched.text, "utf8");
    if (opts.bodyOutput && patched.changed) {
      fs.writeFileSync(path.resolve(opts.bodyOutput), specsPullRequestBody(patched), "utf8");
    }
    return writePlan(opts, {
      action: patched.changed ? "pin" : "up-to-date",
      changed: patched.changed,
      narrative_updated: patched.narrativeUpdated,
      worker_version_id: patched.workerVersionId,
      previous_worker_version_id: patched.previousWorker,
      source_commit: patched.sourceCommit,
      deployed_at: patched.deployedAt,
      dry_run: opts.dryRun,
    });
  }
  if (opts.command === "reconcile") {
    if (!opts.compat || !opts.live || !opts.ready) fail("--compat, --live, and --ready are required");
    const compatPath = path.resolve(opts.compat);
    const original = fs.readFileSync(compatPath, "utf8");
    const result = reconcileHostedLivePin(readJsonFile(compatPath), {
      live: readJsonFile(path.resolve(opts.live)),
      ready: readJsonFile(path.resolve(opts.ready)),
      sourceCommit: opts.sourceCommit,
      evidenceUrl: opts.evidenceUrl,
      fetchedAt: opts.fetchedAt,
    });
    if (result.action === "pin" && !opts.dryRun) writeJsonFile(compatPath, result.compat);
    if (opts.dryRun && fs.readFileSync(compatPath, "utf8") !== original) {
      fail("dry-run wrote spec-compat.json");
    }
    if (result.action === "pin" && opts.bodyOutput) {
      fs.writeFileSync(path.resolve(opts.bodyOutput), reconcilePullRequestBody(result), "utf8");
    }
    return writePlan(opts, { ...publicPlan(result), dry_run: opts.dryRun });
  }
  if (opts.command === "extract-wrangler-version") {
    if (!opts.deployOutput) fail("--deploy-output is required");
    const versionId = extractWranglerVersionId(fs.readFileSync(path.resolve(opts.deployOutput), "utf8"));
    console.log(versionId);
    return { ok: true, worker_version_id: versionId };
  }
  if (!opts.compat) fail("--compat is required");
  if (!opts.live) fail("--live is required");

  const compatPath = path.resolve(opts.compat);
  const livePath = path.resolve(opts.live);
  const compat = readJsonFile(compatPath);
  const live = normalizeLiveVersion(readJsonFile(livePath));
  if (!opts.ready) fail("--ready is required");
  if (!opts.expectedWorkerVersionId) fail("--expected-worker-version-id is required");
  const ready = normalizeReady(readJsonFile(path.resolve(opts.ready)));

  if (opts.command === "validate") {
    validatePinEqualsLive(compat, live);
    if (live.worker_version_id.toLowerCase() !== String(opts.expectedWorkerVersionId).trim().toLowerCase()) fail("live /version does not match expected Wrangler worker version id");
    if (live.world_id !== ready.world_id) fail("live /version world_id does not match live /ready world.world_id");
    console.log(`Pin matches live Worker ${live.worker_version_id}`);
    return { ok: true, live, ready };
  }

  const result = updateHostedLivePin(compat, {
    live,
    ready,
    sourceCommit: opts.sourceCommit,
    expectedWorkerVersionId: opts.expectedWorkerVersionId,
    evidenceUrl: opts.evidenceUrl || DEFAULT_VERSION_URL,
    fetchedAt: opts.fetchedAt,
  });
  writeJsonFile(compatPath, result.compat);
  if (opts.bodyOutput) {
    fs.writeFileSync(path.resolve(opts.bodyOutput), pullRequestBody(result), "utf8");
  }
  console.log(`Updated hosted_live.worker_version_id ${result.previousWorkerVersionId || "<unset>"} -> ${result.live.worker_version_id}`);
  return result;
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  try {
    runCli();
  } catch (error) {
    console.error(error?.message || error);
    process.exit(1);
  }
}
