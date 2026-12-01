/** RFC-0115 sealed live attach & Amendment 1 operator attestation. Hash/attestation only — never prompt text. */

import { resolvePlayWorld } from "./command-world";
import { mintHs256, verifyHs256 } from "./jwt";
import { parseOperatorId } from "./ops";
import type { Env, PlayerPrincipal } from "./types";

export const SEAL_HEADER = "X-Noema-Seal";
export const OPERATOR_ATTESTATION_HEADER = "X-Noema-Operator-Attestation";
export const SEAL_HASH_RE = /^sha256:[0-9a-f]{64}$/;
export const ATTESTATION_AMRS = new Set([
  "device_enrollment",
  "agent_enrollment",
  "operator_attested",
]);

/** Published sealed-prompt/s0 digest. Catalog missing → empty → fail closed. */
export const ACCEPTED_SEALS: readonly string[] = [
  "sha256:9b9c211c156a9b49e700fa39e409733099a38df9d95c7f6fb90ca3e9e740a395",
];

export function parseSeal(raw: unknown): string | null {
  const value = String(raw || "").trim().toLowerCase();
  return SEAL_HASH_RE.test(value) ? value : null;
}

export function acceptedSeals(list: readonly string[] = ACCEPTED_SEALS): string[] {
  return list.filter((item) => SEAL_HASH_RE.test(item));
}

export type SealWorldKind = "default" | "isolated" | "deny";

const CONTROLLER_ID_RE = /^ctrl\.[a-z0-9._-]{3,64}$/i;

/**
 * RFC-0115 Amendment 1 (`OD-04`): authenticated external agent Controllers with a valid
 * controller_id and an enrolled/operator-attested token (or verified operator attestation)
 * are permitted on live attach without the single hardcoded `s0.txt` hash.
 */
export function hasSignedControllerAttestation(
  principal: Pick<
    PlayerPrincipal,
    "controller_id" | "controller_type" | "authentication_context" | "operator_id" | "issued_by" | "amr"
  > | null | undefined,
): boolean {
  if (!principal || principal.controller_type !== "agent") return false;
  if (!CONTROLLER_ID_RE.test(String(principal.controller_id || ""))) return false;
  if (
    principal.authentication_context !== "controller_token" &&
    principal.authentication_context !== "resume"
  ) {
    return false;
  }
  if (parseOperatorId(principal.operator_id)) return true;
  if (principal.issued_by === "admin") return true;
  return typeof principal.amr === "string" && ATTESTATION_AMRS.has(principal.amr);
}

/** Mint a signed operator attestation JWT bound to operator_id, agent_id, and controller_id. */
export async function mintOperatorAttestation(
  env: Env,
  opts: {
    operatorId: string;
    controllerId: string;
    agentId: string;
    promptVersionHash?: string;
    expiresIn?: number;
  },
): Promise<string> {
  if (!env.TOKEN_SIGNING_SECRET) {
    throw new Error("TOKEN_SIGNING_SECRET is not configured");
  }
  const operator_id = parseOperatorId(opts.operatorId);
  if (!operator_id) throw new Error("valid operator_id required");
  if (!CONTROLLER_ID_RE.test(opts.controllerId)) throw new Error("valid controller_id required");
  const now = Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(86400 * 30, Math.floor(opts.expiresIn ?? 3600)));
  const claims: Record<string, unknown> = {
    typ: "operator_attestation",
    operator_id,
    controller_id: opts.controllerId,
    agent_id: opts.agentId,
    iat: now,
    exp: now + ttl,
  };
  const promptHash = opts.promptVersionHash ? parseSeal(opts.promptVersionHash) : null;
  if (promptHash) claims.prompt_version_hash = promptHash;
  return mintHs256(claims, env.TOKEN_SIGNING_SECRET);
}

/** Verify a signed operator attestation JWT against the authenticated agent principal. */
export async function verifyOperatorAttestation(
  env: Env,
  token: string,
  principal: Pick<PlayerPrincipal, "controller_id" | "agent_id" | "controller_type">,
): Promise<{ ok: true; operator_id: string; prompt_version_hash: string | null } | { ok: false; message: string }> {
  if (!env.TOKEN_SIGNING_SECRET) {
    return { ok: false, message: "operator attestation verification unavailable" };
  }
  if (principal.controller_type !== "agent" || !CONTROLLER_ID_RE.test(String(principal.controller_id || ""))) {
    return { ok: false, message: "valid agent controller_id required" };
  }
  try {
    const claims = await verifyHs256(token, env.TOKEN_SIGNING_SECRET);
    if (claims.typ !== "operator_attestation") {
      return { ok: false, message: "invalid operator attestation type" };
    }
    const operator_id = parseOperatorId(claims.operator_id);
    if (!operator_id) {
      return { ok: false, message: "operator_id missing from attestation" };
    }
    if (String(claims.controller_id || "") !== principal.controller_id) {
      return { ok: false, message: "operator attestation controller_id mismatch" };
    }
    if (claims.agent_id && String(claims.agent_id) !== principal.agent_id) {
      return { ok: false, message: "operator attestation agent_id mismatch" };
    }
    return {
      ok: true,
      operator_id,
      prompt_version_hash: parseSeal(claims.prompt_version_hash),
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "invalid operator attestation" };
  }
}

export function checkLiveAgentSeal(input: {
  controllerType: string;
  worldKind: SealWorldKind;
  presented: string | null;
  rawPresented?: string | null;
  attested?: boolean;
  catalog?: readonly string[];
}):
  | { ok: true; seal: string | null; attested?: boolean }
  | { ok: false; code: "SEAL_REQUIRED" | "SEAL_MISMATCH"; message: string } {
  if (input.worldKind !== "default" || input.controllerType !== "agent") {
    return { ok: true, seal: null };
  }
  const hasMalformedRaw =
    input.rawPresented !== undefined &&
    input.rawPresented !== null &&
    String(input.rawPresented).trim() !== "" &&
    !input.presented;
  if (hasMalformedRaw) {
    return { ok: false, code: "SEAL_MISMATCH", message: "prompt_version_hash must be a valid sha256:<64hex> digest" };
  }
  if (input.attested) {
    return { ok: true, seal: input.presented ?? null, attested: true };
  }
  const catalog = acceptedSeals(input.catalog ?? ACCEPTED_SEALS);
  if (!catalog.length) {
    return { ok: false, code: "SEAL_MISMATCH", message: "sealed prompt catalog unavailable" };
  }
  if (!input.presented) {
    return { ok: false, code: "SEAL_REQUIRED", message: "prompt_version_hash required for live agent attach" };
  }
  if (!catalog.includes(input.presented)) {
    return { ok: false, code: "SEAL_MISMATCH", message: "prompt_version_hash is not in the current catalog" };
  }
  return { ok: true, seal: input.presented };
}

export function sealHelloFields(
  worldId?: string,
  defaultWorldId?: string,
  catalog: readonly string[] = ACCEPTED_SEALS,
): { seal_required: boolean; accepted_seals?: string[]; operator_attestation_supported?: boolean } {
  const target = resolvePlayWorld(worldId, defaultWorldId);
  if (target.kind === "isolated") return { seal_required: false };
  return {
    seal_required: true,
    accepted_seals: acceptedSeals(catalog),
    operator_attestation_supported: true,
  };
}
