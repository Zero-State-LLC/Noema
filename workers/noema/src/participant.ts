// Local fixture only. The hosted gateway never issues this principal.
import type { CommandEnvelope, ObservationAffordance, PlayerPrincipal } from "./types";
import type { WorldRuntime } from "./world-actions";

const guest = {
  player_id: "player.Guest", agent_id: "agent.Guest", controller_id: "ctrl.Guest", session_id: "sess.Guest",
  controller_type: "human", authentication_context: "local-participant", protocol_version: "1",
  world_id: "test.hosted-canonical.ewm-cutover", provenance: "isolated_field_trial",
};
const scopes = ["noema.player.read", "noema.world.observe", "noema.action.submit"];

export function fieldClaim(w: WorldRuntime, p: PlayerPrincipal) {
  return p.authentication_context === guest.authentication_context || p.provenance === guest.provenance ||
    (w.participation_version !== undefined && (p.player_id === guest.player_id || p.controller_type !== "agent"));
}

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}

export function fieldParticipant(w: WorldRuntime, p: PlayerPrincipal) {
  const existing = w.players?.[guest.player_id];
  return w.world_id === guest.world_id && w.frontier_version === "annex/1" &&
    w.participation_version === "field/1" &&
    exact(p, [...Object.keys(guest), "scopes"]) && Object.entries(guest).every(([k, v]) => p[k] === v) &&
    Array.isArray(p.scopes) && p.scopes.length === scopes.length && scopes.every((s, i) => p.scopes[i] === s) &&
    (!existing || (existing.controller_type === "human" && existing.controlling_session_id === guest.session_id &&
      existing.lifecycle_status === "ACTIVE"));
}

// Check syntax before replay. Current availability applies to new actions only.
export function fieldCommand(e: CommandEnvelope, gantry: string) {
  if (!exact(e, ["request_id", "command"]) && !exact(e, ["request_id", "command", "arguments"])) return false;
  if (typeof e.request_id !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(e.request_id)) return false;
  const a = e.arguments;
  switch (e.command) {
    case "ENTER_WORLD":
    case "LEAVE_WORLD":
    case "WAIT":
      return !Object.hasOwn(e, "arguments") || exact(a, []);
    case "MOVE":
      return exact(a, ["direction"]) && (a.direction === "up" || a.direction === "down");
    case "BUILD":
      return exact(a, ["operation", "entity_id"]) && a.operation === "BUILD_CONTRIBUTE" && a.entity_id === gantry;
    case "COMMIT":
      return exact(a, ["operation", "entity_id", "amount"]) && a.operation === "HARVEST" &&
        a.amount === 1 && typeof a.entity_id === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(a.entity_id);
    default:
      return false;
  }
}

export function fieldOffer(w: WorldRuntime, a: ObservationAffordance, gantry: string) {
  const actor = w.players[guest.player_id];
  if (!actor?.entered) return false;
  const origin = w.entry_room_id;
  const annex = origin + ".annex";
  switch (a.verb) {
    case "WAIT":
      return true;
    case "BUILD":
      return a.operation === "BUILD_CONTRIBUTE" && a.target_id === gantry;
    case "COMMIT":
      return a.operation === "HARVEST" && w.rooms[actor.room_id]?.entities.some(e =>
        e.entity_id === a.target_id && e.stock_resource === "materials");
    case "MOVE": {
      if (w.annex?.phase !== "open" || w.annex.parent_room_id !== origin) return false;
      const up = w.rooms[origin]?.exits.filter(e => e.direction.toLowerCase() === "up");
      const down = w.rooms[annex]?.exits.filter(e => e.direction.toLowerCase() === "down");
      return up?.length === 1 && up[0].to_room_id === annex && down?.length === 1 && down[0].to_room_id === origin &&
        ((actor.room_id === origin && a.target_id === "up") || (actor.room_id === annex && a.target_id === "down"));
    }
    default:
      return false;
  }
}
