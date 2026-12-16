/** Loaded only by the isolated signed commission verification bundle. */
import { requireAgentPlayer, resolvePrincipal } from "./auth";
import { applyPlayerCommand } from "./protocol-ws";
import type { Env } from "./types";

type FixtureEnv = Env & { FIXTURE_ANNEX_COMMISSION?: string };

const route = "/v1/fixture/annex-commission";
const lifecycleRoute = "/v1/fixture/annex-lifecycle";
const initiativeRoute = "/v1/fixture/annex-initiative";
const fixtureWorld = /^test\.hosted-canonical\.fixture-commission-[a-f0-9]{10}$/;
const fixtureGenesis = "fixture.genesis.annex";
const fixtureProject = "project.test.1";
const headers = { "Cache-Control": "private, no-store" };
const fields = [
  "world_id", "genesis_id", "expected_revision", "expected_sequence", "project_id",
  "project_revision", "topology_revision", "idempotency_key",
] as const;
const lifecycleFields = [...fields, "operation"] as const;
const lifecycleOperations = new Set([
  "PROJECT_PROPOSE", "PROJECT_AUTHORIZE", "PROJECT_FUND", "COLLABORATOR_JOIN",
  "TASK_ASSIGN", "TASK_ACCEPT", "TASK_PROGRESS", "TASK_COMPLETE", "PROJECT_VALIDATE", "TASK_REASSIGN",
]);

function refusal(status: number, code: string) {
  return Response.json({ ok: false, error: { code } }, { status, headers });
}

function privateResponse(response: Response) {
  const privateHeaders = new Headers(response.headers);
  privateHeaders.set("Cache-Control", "private, no-store");
  return new Response(response.body, {
    status: response.status, statusText: response.statusText, headers: privateHeaders,
  });
}

function safeCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

async function readPacket(request: Request, expectedWorld: string, lifecycle: boolean) {
  if (request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return null;
  }
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > 2048) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  const expectedFields = lifecycle ? lifecycleFields : fields;
  if (Object.keys(value).length !== expectedFields.length || expectedFields.some(field => !Object.hasOwn(value, field))) {
    return null;
  }
  if (value.world_id !== expectedWorld || value.genesis_id !== fixtureGenesis || value.project_id !== fixtureProject
      || !safeCounter(value.expected_revision) || !safeCounter(value.expected_sequence)
      || !safeCounter(value.project_revision) || !safeCounter(value.topology_revision)
      || typeof value.idempotency_key !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value.idempotency_key)) {
    return null;
  }
  let operation: string | undefined;
  if (lifecycle) {
    if (typeof value.operation !== "string" || !lifecycleOperations.has(value.operation)
        || (value.project_revision === 0) !== (value.operation === "PROJECT_PROPOSE")) {
      return null;
    }
    operation = value.operation;
  }
  return {
    revision: value.expected_revision,
    sequence: value.expected_sequence,
    projectRevision: value.project_revision,
    topologyRevision: value.topology_revision,
    key: value.idempotency_key,
    operation,
  };
}

export async function fixtureAnnexCommission(request: Request, env: FixtureEnv): Promise<Response | null> {
  const requestUrl = new URL(request.url);
  const path = requestUrl.pathname;
  const lifecycle = path === lifecycleRoute;
  const initiative = path === initiativeRoute;
  if (!lifecycle && !initiative && path !== route) return null;
  if (request.method !== (initiative ? "GET" : "POST") || env.NOEMA_ENV !== "local" || env.FIXTURE_ANNEX_COMMISSION !== "1"
      || !env.DEFAULT_WORLD_ID || !fixtureWorld.test(env.DEFAULT_WORLD_ID)) {
    return refusal(404, "FIXTURE_ANNEX_UNAVAILABLE");
  }

  const principal = await resolvePrincipal(request, env);
  if (principal instanceof Response) return privateResponse(principal);
  const agent = requireAgentPlayer(principal);
  if (agent instanceof Response) return privateResponse(agent);
  if (agent.authentication_context !== "controller_token"
      || !agent.scopes.includes("noema.world.observe")
      || (!initiative && !agent.scopes.includes("noema.action.submit"))) {
    return refusal(403, "FIXTURE_ANNEX_AUTH_REFUSED");
  }
  const packet = initiative ? null : await readPacket(request, env.DEFAULT_WORLD_ID, lifecycle);
  if ((!initiative && !packet) || (initiative && requestUrl.search)) return refusal(400, "FIXTURE_ANNEX_REQUEST_REFUSED");
  const expectedWorld = env.DEFAULT_WORLD_ID;

  const result = await applyPlayerCommand(env, request, agent, {
    world_id: expectedWorld,
    command: initiative ? "OBSERVE" : lifecycle ? "FIXTURE_ANNEX_LIFECYCLE" : "FIXTURE_ANNEX_COMMISSION",
    request_id: packet?.key ?? "fixture.annex.initiative",
    ...(packet ? { idempotency_key: packet.key } : {}), arguments: {},
  }, async (boundEnv, worldId) => {
    if (worldId !== expectedWorld) return refusal(403, "FIXTURE_ANNEX_SCOPE_REFUSED");
    const serviceKey = boundEnv.SUPABASE_SERVICE_ROLE_KEY;
    let url: URL;
    try {
      url = new URL(boundEnv.SUPABASE_URL || "");
    } catch {
      return refusal(503, "FIXTURE_ANNEX_WRITER_UNAVAILABLE");
    }
    if (!serviceKey || url.protocol !== "https:" || !url.hostname.endsWith(".invalid")
        || url.port || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      return refusal(503, "FIXTURE_ANNEX_WRITER_UNAVAILABLE");
    }
    try {
      const rpc = initiative ? "fixture_read_annex_initiative"
        : lifecycle ? "fixture_apply_annex_lifecycle" : "fixture_commit_annex_commission";
      const identity = { p_world: worldId, p_actor: agent.player_id, p_controller: agent.controller_id };
      const writer = await fetch(new URL("/rest/v1/rpc/" + rpc, url).href, {
        method: "POST",
        headers: {
          apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json", Accept: "application/json",
        },
        body: JSON.stringify(packet ? {
          ...identity, p_genesis: fixtureGenesis, p_revision: packet.revision, p_sequence: packet.sequence,
          p_project_revision: packet.projectRevision, p_topology_revision: packet.topologyRevision,
          p_key: packet.key,
          ...(lifecycle ? { p_operation: packet.operation } : {}),
        } : identity),
      });
      if (!writer.ok) {
        return writer.status >= 500 ? refusal(503, "FIXTURE_ANNEX_SETTLEMENT_UNCERTAIN")
          : refusal(409, "FIXTURE_ANNEX_WRITER_REFUSED");
      }
      const body: unknown = await writer.json();
      if (initiative && body === null) return refusal(404, "FIXTURE_ANNEX_OBSERVATION_UNAVAILABLE");
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return refusal(503, "FIXTURE_ANNEX_SETTLEMENT_UNCERTAIN");
      }
      if (initiative) {
        const observation = body as Record<string, unknown>;
        if (observation.schema !== "annex-initiative-observation/1"
            || observation.world_id !== worldId || observation.genesis_id !== fixtureGenesis
            || observation.player_id !== agent.player_id || observation.controller_id !== agent.controller_id
            || !safeCounter(observation.revision) || !safeCounter(observation.sequence)
            || !safeCounter(observation.topology_revision)) return refusal(503, "FIXTURE_ANNEX_OBSERVATION_UNAVAILABLE");
      }
      return Response.json(body, { headers });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      console.warn("ANNEX_FIXTURE_WRITER_TRANSPORT", JSON.stringify({
        redirect: /redirect/i.test(message),
        network: /network|fetch|connect|DNS|resolve/i.test(message),
        internal: /internal|unexpected/i.test(message),
        request: /request|stream|body/i.test(message),
      }));
      return refusal(503, "FIXTURE_ANNEX_SETTLEMENT_UNCERTAIN");
    }
  });
  return privateResponse(result);
}
