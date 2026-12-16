/**
 * Generates the isolated hosted Worker route used by the scoped receipt
 * qualification. The returned source is interpolated into a fixture Worker
 * entry and compiled with the pinned Worker source as esbuild's resolveDir.
 */
export function scopedReceiptGatewaySource({ runner = false } = {}) {
  return String.raw`
import {
  enforcePrincipalWorldScope as scopedReceiptEnforceWorld,
  requireAgentPlayer as scopedReceiptRequireAgent,
  requireScope as scopedReceiptRequireScope,
  resolvePrincipal as scopedReceiptResolvePrincipal,
} from "./auth";
import { commandReceiptBinding as scopedReceiptBinding } from "./settle";
import type { CommandEnvelope as ScopedReceiptEnvelope, Env as ScopedReceiptEnv } from "./types";

type ScopedReceiptFixtureEnv = ScopedReceiptEnv & {
  NOEMA_ENV?: string;
  DEFAULT_WORLD_ID?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SCOPED_RECEIPT_WRITER?: { fetch(request: Request): Promise<Response> };
};

const SCOPED_RECEIPT_ROUTE = "/__verify/scoped-receipt";
const SCOPED_RECEIPT_ADAPTER_ORIGIN = "https://noema-institution-writer.invalid";
const SCOPED_RECEIPT_WORLD_RE = /^test\.hosted-canonical\.receipt-[0-9a-f]{10}$/;
const SCOPED_RECEIPT_BODY_LIMIT = 16 * 1024;
const SCOPED_RECEIPT_REPLY_LIMIT = 128 * 1024;
const SCOPED_RECEIPT_NO_STORE = "private, no-store";
const SCOPED_RUNNER = ${runner === true};
const SCOPED_RECEIPT_KEY = SCOPED_RUNNER ? /^req\.[0-9a-f]{32}$/ : /^trial\.order\.[1-3]\.(?:craft|fulfill)$/;

function scopedReceiptResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("cache-control", SCOPED_RECEIPT_NO_STORE);
  headers.set("pragma", "no-cache");
  headers.set("vary", "Authorization");
  headers.set("x-content-type-options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function scopedReceiptJson(value: unknown, status = 200): Response {
  return scopedReceiptResponse(new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  }));
}

function scopedReceiptExactKeys(value: unknown, required: string[], optional: string[] = []): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value as Record<string, unknown>);
  return required.every(key => Object.hasOwn(value, key)) && keys.every(key => required.includes(key) || optional.includes(key));
}

function scopedReceiptValidEnvelope(value: unknown, worldId: string): value is ScopedReceiptEnvelope {
  if (!scopedReceiptExactKeys(value, [
    "request_id", "idempotency_key", "command", "arguments", "client_action_sequence", "client", "world_id",
  ])) return false;
  const envelope = value as Record<string, unknown>;
  if (envelope.world_id !== worldId || envelope.command !== "COMMIT"
      || typeof envelope.request_id !== "string" || envelope.request_id !== envelope.idempotency_key
      || !SCOPED_RECEIPT_KEY.test(envelope.request_id)
      || !Number.isSafeInteger(envelope.client_action_sequence) || Number(envelope.client_action_sequence) < 1
      || !scopedReceiptExactKeys(envelope.client, ["type", "runtime", "client_version", "client_action_sequence"])) return false;
  const client = envelope.client as Record<string, unknown>;
  if (client.type !== "agent" || typeof client.runtime !== "string" || client.runtime.length > 80
      || typeof client.client_version !== "string" || client.client_version.length > 40
      || client.client_action_sequence !== envelope.client_action_sequence
      || !scopedReceiptExactKeys(envelope.arguments, ["operation"], ["recipe_id", "grade", "contract_id"])) return false;
  const args = envelope.arguments as Record<string, unknown>;
  if (SCOPED_RUNNER ? args.operation === "CRAFT" : envelope.request_id.endsWith(".craft")) {
    return args.operation === "CRAFT" && args.recipe_id === "power_cell" && args.grade === "SOUND"
      && Object.keys(args).length === 3;
  }
  return args.operation === "CONTRACT_FULFILL" && typeof args.contract_id === "string"
    && /^contract\.[0-9a-f]{8}$/.test(args.contract_id) && Object.keys(args).length === 2;
}

function scopedReceiptValidReply(value: unknown, actorId: string, controllerId: string, requestId: string, genesisId: string): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  if (body.status === "UNRESOLVED") return Object.keys(body).length === 1;
  if (body.status !== "COMMITTED" || body.genesis_id !== genesisId
      || !Number.isSafeInteger(body.revision) || Number(body.revision) < 1
      || !Number.isSafeInteger(body.sequence) || Number(body.sequence) < 0
      || !body.outcome || typeof body.outcome !== "object" || Array.isArray(body.outcome)) return false;
  const outcome = body.outcome as Record<string, unknown>;
  const provenance = outcome.provenance;
  return outcome.ok === true && outcome.request_id === requestId && outcome.settled === true
    && !!provenance && typeof provenance === "object" && !Array.isArray(provenance)
    && (provenance as Record<string, unknown>).player_id === actorId
    && (provenance as Record<string, unknown>).controller_id === controllerId;
}

/** Read-only fixture-only lookup. It never resolves or contacts WORLD_DO. */
export async function scopedReceiptGateway(
  request: Request,
  env: ScopedReceiptFixtureEnv,
  fixtureWorld: string,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== SCOPED_RECEIPT_ROUTE) return null;
  if (request.method !== "POST") return scopedReceiptJson({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (env.NOEMA_ENV !== "local" || typeof fixtureWorld !== "string"
      || !SCOPED_RECEIPT_WORLD_RE.test(fixtureWorld)
      || env.DEFAULT_WORLD_ID !== fixtureWorld
      || env.SUPABASE_URL !== SCOPED_RECEIPT_ADAPTER_ORIGIN
      || typeof env.SUPABASE_SERVICE_ROLE_KEY !== "string" || !env.SUPABASE_SERVICE_ROLE_KEY
      || typeof env.SCOPED_RECEIPT_WRITER?.fetch !== "function") {
    return scopedReceiptJson({ error: "NOT_FOUND" }, 404);
  }
  const length = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(length) && length > SCOPED_RECEIPT_BODY_LIMIT) {
    return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
  }

  let raw: string;
  try {
    if (!request.body) return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > SCOPED_RECEIPT_BODY_LIMIT) {
        await reader.cancel();
        return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400); }
  if (!scopedReceiptExactKeys(body, ["world_id", "genesis_id", "envelope"])) {
    return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
  }
  const input = body as Record<string, unknown>;
  if (typeof input.world_id !== "string") return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
  if (input.world_id !== fixtureWorld) return scopedReceiptJson({ error: "WORLD_FORBIDDEN" }, 403);
  if (typeof input.genesis_id !== "string"
      || !/^fixture\.genesis\.[a-z0-9][a-z0-9.-]{0,100}$/.test(input.genesis_id)
      || !scopedReceiptValidEnvelope(input.envelope, fixtureWorld)) {
    return scopedReceiptJson({ error: "INVALID_REQUEST" }, 400);
  }

  let resolved: Awaited<ReturnType<typeof scopedReceiptResolvePrincipal>>;
  try { resolved = await scopedReceiptResolvePrincipal(request, env); }
  catch { return scopedReceiptJson({ error: "NOT_AUTHORIZED" }, 401); }
  let agent: ReturnType<typeof scopedReceiptRequireAgent>;
  try {
    if (resolved instanceof Response) return scopedReceiptResponse(resolved);
    agent = scopedReceiptRequireAgent(resolved);
    if (agent instanceof Response) return scopedReceiptResponse(agent);
    const scopeDenied = scopedReceiptRequireScope(agent, "noema.action.submit");
    if (scopeDenied) return scopedReceiptResponse(scopeDenied);
    const worldDenied = scopedReceiptEnforceWorld(agent, fixtureWorld, String(input.world_id));
    if (worldDenied) return scopedReceiptResponse(worldDenied);
    if (agent.world_id !== fixtureWorld || agent.provenance !== "internal_test_world") {
      return scopedReceiptJson({ error: "WORLD_FORBIDDEN" }, 403);
    }
  } catch {
    return scopedReceiptJson({ error: "NOT_AUTHORIZED" }, 401);
  }

  let binding: Awaited<ReturnType<typeof scopedReceiptBinding>>;
  try {
    binding = await scopedReceiptBinding(fixtureWorld, agent.player_id, input.envelope);
  } catch {
    console.warn("Scoped fixture receipt binding failed");
    return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
  }
  const rpcBody = {
    p_world_id: fixtureWorld,
    p_genesis_id: input.genesis_id,
    p_actor_id: agent.player_id,
    p_controller_id: agent.controller_id,
    p_idempotency_key: binding.idempotency_key,
    p_intent_digest: binding.intent_digest,
  };
  let stage = "dispatch";
  try {
    const upstream = await env.SCOPED_RECEIPT_WRITER.fetch(new Request(
      SCOPED_RECEIPT_ADAPTER_ORIGIN + "/rest/v1/rpc/receipt_fixture_resolve", {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(rpcBody),
    }));
    stage = "read";
    if (!upstream.ok) {
      console.warn("Scoped fixture receipt Writer HTTP status " + upstream.status);
      return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
    }
    const upstreamLength = Number(upstream.headers.get("content-length") || "0");
    if (Number.isFinite(upstreamLength) && upstreamLength > SCOPED_RECEIPT_REPLY_LIMIT) {
      console.warn("Scoped fixture receipt Writer reply exceeds its byte limit");
      return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
    }
    if (!upstream.body) return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let upstreamText = "";
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > SCOPED_RECEIPT_REPLY_LIMIT) {
        await reader.cancel();
        console.warn("Scoped fixture receipt Writer reply exceeds its byte limit");
        return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
      }
      upstreamText += decoder.decode(part.value, { stream: true });
    }
    upstreamText += decoder.decode();
    let reply: unknown;
    try { reply = JSON.parse(upstreamText); } catch { return scopedReceiptJson({ status: "UNRESOLVED" }, 200); }
    if (!scopedReceiptValidReply(reply, agent.player_id, agent.controller_id, binding.idempotency_key, input.genesis_id)) {
      console.warn("Scoped fixture receipt Writer reply failed shape or scope validation");
      return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
    }
    return scopedReceiptJson(reply, 200);
  } catch (error) {
    console.warn("Scoped fixture receipt Writer " + stage + " failed " + (error instanceof Error ? error.name : "Unknown"));
    return scopedReceiptJson({ status: "UNRESOLVED" }, 200);
  }
}
`;
}
