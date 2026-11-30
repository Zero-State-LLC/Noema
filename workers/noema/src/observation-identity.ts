import type { CommandResult, Observation, PlayerPrincipal } from "./types";
import type { WorldRuntime } from "./world-actions";

const IDENTITY_KEYS = ["identity_schema", "world_id", "genesis_id", "controller_id", "profile", "protocol", "revision"] as const;

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && [...value].length <= 256 &&
    value.trim() === value && !/\p{Cc}/u.test(value);
}

function coordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Publication only. Never modify a reducer result, its idempotency cache, or world state.
 * This is called only after authenticated command admission, not for public WATCH.
 * Meta revision is deliberately not used: replayed observations can predate it.
 */
export function publishObservationIdentity(
  result: CommandResult,
  principal: PlayerPrincipal,
  world: Pick<WorldRuntime, "world_id"> | null,
  meta: { genesis_id?: string } | null,
): CommandResult {
  if (!result.observation) return result;
  const snapshot = result.observation;
  const observation: Observation = { ...snapshot };
  for (const key of IDENTITY_KEYS) delete observation[key];
  const valid = principal.controller_type === "agent" && principal.protocol_version === "1" &&
    identifier(principal.player_id) && identifier(principal.controller_id) &&
    identifier(world?.world_id) && identifier(meta?.genesis_id) &&
    snapshot.player_id === principal.player_id && coordinate(snapshot.cycle) && coordinate(snapshot.sequence) &&
    (snapshot.world_id === undefined || snapshot.world_id === world?.world_id) &&
    (snapshot.genesis_id === undefined || snapshot.genesis_id === meta?.genesis_id) &&
    (snapshot.controller_id === undefined || snapshot.controller_id === principal.controller_id) &&
    (snapshot.identity_schema === undefined || snapshot.identity_schema === "noema.observation-identity/1") &&
    (snapshot.profile === undefined || snapshot.profile === "hosted") &&
    (snapshot.protocol === undefined || snapshot.protocol === "agent-protocol/v1");
  if (valid) {
    Object.assign(observation, {
      identity_schema: "noema.observation-identity/1",
      world_id: world!.world_id,
      genesis_id: meta!.genesis_id,
      player_id: principal.player_id,
      controller_id: principal.controller_id,
      profile: "hosted",
      protocol: "agent-protocol/v1",
    });
  }
  return { ...result, observation };
}
