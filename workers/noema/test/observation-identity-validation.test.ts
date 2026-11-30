import { expect, test } from "vitest";
import { publishObservationIdentity } from "../src/observation-identity";
import type { CommandResult, PlayerPrincipal } from "../src/types";

const principal: PlayerPrincipal = {
  player_id: "player.identity", agent_id: "agent.identity", session_id: "session.identity",
  controller_id: "ctrl.identity", controller_type: "agent", protocol_version: "1",
  scopes: ["noema.world.observe"], authentication_context: "test",
};
const world = { world_id: "world.identity" };
const meta = { genesis_id: "genesis.identity", revision: 99 };
const result = (): CommandResult => ({ ok: true, request_id: "identity", observation: {
  player_id: principal.player_id, cycle: 2, sequence: 3, available_actions: [],
} });
const extension = ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol", "revision"];
function legacy(value: CommandResult) {
  for (const key of extension) expect(value.observation).not.toHaveProperty(key);
}

test("publication creates fresh result/observation without mutating frozen inputs or attributing current revision to an old snapshot", () => {
  const input = result();
  Object.freeze(input.observation);
  Object.freeze(input);
  Object.freeze(principal);
  Object.freeze(world);
  Object.freeze(meta);
  const published = publishObservationIdentity(input, principal, world, meta);
  expect(published).not.toBe(input);
  expect(published.observation).not.toBe(input.observation);
  expect(published.observation).toMatchObject({ cycle: 2, sequence: 3, identity_schema: "noema.observation-identity/1" });
  expect(published.observation).not.toHaveProperty("revision");
  legacy(input);
});

test.each([undefined, null, "", " genesis", "genesis ", "gen\nesis", "gen\u007fesis", "gen\u0085esis", "x".repeat(257), true, 42])(
  "missing/malformed genesis %j omits the whole extension", (genesis_id) => {
    legacy(publishObservationIdentity(result(), principal, world, { genesis_id } as any));
  },
);

test.each(["world_id", "player_id", "controller_id"])("invalid %s cannot produce an extension", (field) => {
  for (const invalid of ["", " trailing ", "bad\u0000id", "x".repeat(257)]) {
    const p = { ...principal, ...(field !== "world_id" ? { [field]: invalid } : {}) };
    const w = field === "world_id" ? { world_id: invalid } : world;
    legacy(publishObservationIdentity(result(), p, w, meta));
  }
});

test.each(["cycle", "sequence"])("malformed snapshot %s cannot produce identity", (key) => {
  for (const invalid of [true, false, -1, 1.5, NaN, Infinity, "3"]) {
    const input = result();
    (input.observation as any)[key] = invalid;
    legacy(publishObservationIdentity(input, principal, world, meta));
  }
});

test.each(["player_id", "controller_id", "world_id", "genesis_id"])("conflicting snapshot %s is not relabeled as authenticated identity", (key) => {
  const input = result();
  Object.assign(input.observation!, { [key]: "other.identity", identity_schema: "noema.observation-identity/1", revision: 99 });
  legacy(publishObservationIdentity(input, principal, world, meta));
  expect((input.observation as any)[key]).toBe("other.identity");
});

test("missing world/meta and unsupported principal protocol/controller preserve only legacy observation", () => {
  legacy(publishObservationIdentity(result(), principal, null, meta));
  legacy(publishObservationIdentity(result(), principal, world, null));
  legacy(publishObservationIdentity(result(), { ...principal, protocol_version: "2" }, world, meta));
  legacy(publishObservationIdentity(result(), { ...principal, controller_type: "human" }, world, meta));
});

test("no observation is added to a rejection", () => {
  const failed: CommandResult = { ok: false, request_id: "failed", error: { code: "NOT_AUTHORIZED", message: "no" } };
  expect(publishObservationIdentity(failed, principal, world, meta)).toBe(failed);
});

test.each([
  { identity_schema: "noema.observation-identity/2" },
  { profile: "offline" },
  { protocol: "agent-protocol/v2" },
])("incompatible cached identity marker %j is not silently upgraded", (marker) => {
  const input = result();
  Object.assign(input.observation!, marker);
  legacy(publishObservationIdentity(input, principal, world, meta));
});
