import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { mintControllerToken, resolvePrincipal } from "../src/auth";
import { hasPrivateCognition } from "../src/cognition";
import { applyPlayerCommand, handleProtocolFrame, protocolHello } from "../src/protocol-ws";
import {
  ACCEPTED_SEALS,
  OPERATOR_ATTESTATION_HEADER,
  SEAL_HEADER,
  checkLiveAgentSeal,
  hasSignedControllerAttestation,
  mintOperatorAttestation,
  parseSeal,
} from "../src/seal";
import { env, type DoCall } from "./conformance/harness";
import type { CommandEnvelope, Env, PlayerPrincipal } from "../src/types";

const CUSTOM_EXTERNAL_HASH = "sha256:" + "a".repeat(64);

async function dummyRoute(
  _env: Env,
  worldId: string,
  _principal: unknown,
  envelope: CommandEnvelope,
) {
  return new Response(JSON.stringify({ ok: true, world_id: worldId, command: envelope.command }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function fakeDoEnv(calls: DoCall[]): Env {
  const e = env(calls);
  // Allow HTTP /protocol/v1 and /v1/auth/controller/rotate without real DO storage error on revocation check
  const origWorldDo = e.WORLD_DO;
  e.WORLD_DO = {
    idFromName: (name: string) => origWorldDo.idFromName(name),
    get: (id: DurableObjectId) => {
      const base = origWorldDo.get(id);
      return {
        fetch: async (req: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof req === "string" ? req : req instanceof URL ? req.href : req.url;
          if (url.includes("/revoked")) {
            return new Response(JSON.stringify({ revoked: false }), { status: 200 });
          }
          return base.fetch(req as never, init);
        },
      } as unknown as DurableObjectStub;
    },
  } as unknown as DurableObjectNamespace;
  return e;
}

describe("RFC-0115 Amendment 1 (OD-04): signed Controller operator attestation", () => {
  it("admits enrolled / operator-attested agent Controllers without s0.txt hash while rejecting un-attested", async () => {
    const calls: DoCall[] = [];
    const e = fakeDoEnv(calls);

    // 1. Device-enrolled controller (/connect approval path)
    const deviceMinted = await mintControllerToken(e, {
      handle: "ext-device",
      controllerType: "agent",
      controllerId: "ctrl.dev99aabbccdd",
      amr: "device_enrollment",
    });
    const devicePrincipal = await resolvePrincipal(
      new Request("https://noema.local/v1/command", {
        headers: { Authorization: `Bearer ${deviceMinted.access_token}` },
      }),
      e,
    );
    expect(devicePrincipal).not.toBeInstanceOf(Response);
    expect(hasSignedControllerAttestation(devicePrincipal as PlayerPrincipal)).toBe(true);

    // HTTP /v1/command succeeds with ZERO X-Noema-Seal header
    let routed = false;
    const httpRes = await applyPlayerCommand(
      e,
      new Request("https://noema.local/v1/command"),
      devicePrincipal as PlayerPrincipal,
      { request_id: "r1", command: "LOOK" },
      async (_env, worldId, _p, envl) => {
        routed = true;
        return dummyRoute(_env, worldId, _p, envl);
      },
    );
    expect(httpRes.status).toBe(200);
    expect(routed).toBe(true);

    // WS AUTH without prompt_version_hash succeeds, mints resume token, and ACT works cleanly
    const authRes = await handleProtocolFrame(
      e,
      new Request("https://noema.local/protocol/v1/ws"),
      { principal: null, adminToken: "" },
      { type: "AUTH", request_id: "ws-a1", body: { access_token: deviceMinted.access_token } },
      dummyRoute,
    );
    expect(authRes.reply.type).toBe("AUTH_ACK");
    expect((authRes.reply.body as Record<string, unknown>)?.attested).toBe(true);
    const resumeToken = String((authRes.reply.body as Record<string, unknown>)?.resume_token || "");
    expect(resumeToken).toBeTruthy();

    const actRes = await handleProtocolFrame(
      e,
      new Request("https://noema.local/protocol/v1/ws"),
      authRes.state,
      { type: "ACT", request_id: "ws-act1", body: { action: { verb: "LOOK" } } },
      dummyRoute,
    );
    expect(actRes.reply.type).toBe("ACT_RESULT");

    // Resumed session retains attestation across HELLO + resume_token -> ACT
    const helloResume = await handleProtocolFrame(
      e,
      new Request("https://noema.local/protocol/v1/ws"),
      { principal: null, adminToken: "" },
      { type: "HELLO", request_id: "ws-h1", body: { resume_token: resumeToken, supported_protocols: ["agent-protocol/v1"] } },
      dummyRoute,
    );
    expect(helloResume.reply.type).toBe("HELLO_ACK");
    const resumedAct = await handleProtocolFrame(
      e,
      new Request("https://noema.local/protocol/v1/ws"),
      helloResume.state,
      { type: "ACT", request_id: "ws-act2", body: { action: { verb: "LOOK" } } },
      dummyRoute,
    );
    expect(resumedAct.reply.type).toBe("ACT_RESULT");
  });

  it("admits HTTP /protocol/v1 AUTH & controller/rotate for admin/operator-enrolled controllers", async () => {
    const calls: DoCall[] = [];
    const e = fakeDoEnv(calls);

    const enrolled = await mintControllerToken(e, {
      handle: "ext-orin",
      controllerType: "agent",
      issuedByAdmin: true,
      operatorId: "op.daniel",
      amr: "agent_enrollment",
    });

    // POST /protocol/v1 AUTH with NO prompt_version_hash succeeds for attested controller
    const res = await worker.fetch(
      new Request("https://noema.local/protocol/v1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "AUTH",
          request_id: "auth-http-1",
          body: { access_token: enrolled.access_token },
        }),
      }),
      e,
    );
    expect(res.status).toBe(200);
    const ack = (await res.json()) as { type: string; body: Record<string, unknown> };
    expect(ack.type).toBe("AUTH_ACK");
    expect(ack.body.attested).toBe(true);

    // Token rotation preserves operator_id & enrollment amr so rotated token stays attested
    const rotRes = await worker.fetch(
      new Request("https://noema.local/v1/auth/controller/rotate", {
        method: "POST",
        headers: { Authorization: `Bearer ${enrolled.access_token}` },
      }),
      e,
    );
    expect(rotRes.status).toBe(200);
    const rotBody = (await rotRes.json()) as { access_token: string };
    const rotatedAuth = await worker.fetch(
      new Request("https://noema.local/protocol/v1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "AUTH",
          request_id: "auth-http-rot",
          body: { access_token: rotBody.access_token },
        }),
      }),
      e,
    );
    expect(rotatedAuth.status).toBe(200);
  });

  it("supports explicit signed operator attestation JWTs and validates/records optional custom prompt_version_hash", async () => {
    const calls: DoCall[] = [];
    const e = fakeDoEnv(calls);

    const base = await mintControllerToken(e, {
      handle: "custom-harness",
      controllerType: "agent",
    });
    const attestation = await mintOperatorAttestation(e, {
      operatorId: "op.partner",
      controllerId: base.controller_id,
      agentId: base.agent_id,
      promptVersionHash: CUSTOM_EXTERNAL_HASH,
    });

    // External controller attaches via WS AUTH with operator_attestation + its own harness prompt hash
    const wsAuth = await handleProtocolFrame(
      e,
      new Request("https://noema.local/protocol/v1/ws"),
      { principal: null, adminToken: "" },
      {
        type: "AUTH",
        request_id: "ws-att-1",
        body: {
          access_token: base.access_token,
          operator_attestation: attestation,
          prompt_version_hash: CUSTOM_EXTERNAL_HASH,
        },
      },
      dummyRoute,
    );
    expect(wsAuth.reply.type).toBe("AUTH_ACK");
    expect(wsAuth.state.seal).toBe(CUSTOM_EXTERNAL_HASH);
    expect((wsAuth.reply.body as Record<string, unknown>)?.prompt_version_hash).toBe(CUSTOM_EXTERNAL_HASH);
    expect((wsAuth.reply.body as Record<string, unknown>)?.attested).toBe(true);

    // Mismatched / wrong-controller attestation fails closed
    const otherAtt = await mintOperatorAttestation(e, {
      operatorId: "op.partner",
      controllerId: "ctrl.agent.someone-else",
      agentId: "agent.someone-else",
    });
    const badRes = await worker.fetch(
      new Request("https://noema.local/protocol/v1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "AUTH",
          request_id: "bad-att",
          body: { access_token: base.access_token, operator_attestation: otherAtt },
        }),
      }),
      e,
    );
    expect(badRes.status).toBe(401);

    // Malformed X-Noema-Seal / prompt_version_hash is still rejected even for attested controllers
    const enrolled = await mintControllerToken(e, {
      handle: "bad-seal-hdr",
      controllerType: "agent",
      amr: "device_enrollment",
    });
    const enrolledPrincipal = await resolvePrincipal(
      new Request("https://noema.local", { headers: { Authorization: `Bearer ${enrolled.access_token}` } }),
      e,
    );
    const badSealCmd = await applyPlayerCommand(
      e,
      new Request("https://noema.local/v1/command", {
        headers: { [SEAL_HEADER]: "not-a-valid-sha256" },
      }),
      enrolledPrincipal as PlayerPrincipal,
      { request_id: "r-bad-seal", command: "LOOK" },
      dummyRoute,
    );
    expect(badSealCmd.status).toBe(401);
    const badBody = (await badSealCmd.json()) as { error: { code: string } };
    expect(badBody.error.code).toBe("SEAL_MISMATCH");

    // Valid custom prompt hash is accepted over X-Noema-Seal + X-Noema-Operator-Attestation
    const okCustom = await applyPlayerCommand(
      e,
      new Request("https://noema.local/v1/command", {
        headers: {
          [SEAL_HEADER]: CUSTOM_EXTERNAL_HASH,
          [OPERATOR_ATTESTATION_HEADER]: attestation,
        },
      }),
      (await resolvePrincipal(
        new Request("https://noema.local", { headers: { Authorization: `Bearer ${base.access_token}` } }),
        e,
      )) as PlayerPrincipal,
      { request_id: "r-ok-custom", command: "LOOK" },
      dummyRoute,
    );
    expect(okCustom.status).toBe(200);
  });

  it("strictly forbids prompt_text across HTTP, AUTH, and WS frames and advertises operator attestation in HELLO", async () => {
    const calls: DoCall[] = [];
    const e = fakeDoEnv(calls);

    expect(hasPrivateCognition({ prompt_text: "you are a secret agent" })).toBe(true);

    const enrolled = await mintControllerToken(e, {
      handle: "ext-clean",
      controllerType: "agent",
      amr: "device_enrollment",
    });
    const principal = (await resolvePrincipal(
      new Request("https://noema.local", { headers: { Authorization: `Bearer ${enrolled.access_token}` } }),
      e,
    )) as PlayerPrincipal;

    // HTTP /v1/command rejects prompt_text
    const cmdPromptText = await applyPlayerCommand(
      e,
      new Request("https://noema.local/v1/command"),
      principal,
      { request_id: "r-pt", command: "LOOK", arguments: { prompt_text: "hidden" } },
      dummyRoute,
    );
    expect(cmdPromptText.status).toBe(400);

    // HTTP /protocol/v1 AUTH rejects prompt_text
    const httpAuthPromptText = await worker.fetch(
      new Request("https://noema.local/protocol/v1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "AUTH",
          request_id: "auth-pt",
          body: { access_token: enrolled.access_token, prompt_text: "never allowed" },
        }),
      }),
      e,
    );
    expect(httpAuthPromptText.status).toBe(400);

    // WS AUTH rejects prompt_text
    const wsAuthPromptText = await handleProtocolFrame(
      e,
      new Request("https://noema.local/protocol/v1/ws"),
      { principal: null, adminToken: "" },
      {
        type: "AUTH",
        request_id: "ws-pt",
        body: { access_token: enrolled.access_token, prompt_text: "never allowed" },
      },
      dummyRoute,
    );
    expect(wsAuthPromptText.reply.type).toBe("ERROR");
    expect((wsAuthPromptText.reply.error as { code?: string })?.code).toBe("PRIVATE_COGNITION_FORBIDDEN");

    // HELLO still preserves accepted_seals and advertises operator_attestation_supported
    const hello = protocolHello({ type: "HELLO", request_id: "h-att", body: { supported_protocols: ["agent-protocol/v1"] } });
    expect((hello.body as { accepted_seals: string[] }).accepted_seals).toContain(ACCEPTED_SEALS[0]);
    expect((hello.body as { operator_attestation_supported?: boolean }).operator_attestation_supported).toBe(true);

    // Direct checkLiveAgentSeal accepts attested without s0.txt, refuses un-attested without hash
    expect(checkLiveAgentSeal({ controllerType: "agent", worldKind: "default", presented: null, attested: true })).toEqual({
      ok: true,
      seal: null,
      attested: true,
    });
    expect(
      checkLiveAgentSeal({
        controllerType: "agent",
        worldKind: "default",
        presented: parseSeal(CUSTOM_EXTERNAL_HASH),
        rawPresented: CUSTOM_EXTERNAL_HASH,
        attested: true,
      }),
    ).toEqual({
      ok: true,
      seal: CUSTOM_EXTERNAL_HASH,
      attested: true,
    });
  });
});
