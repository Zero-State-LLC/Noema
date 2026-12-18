import type { PlayerPrincipal } from "./types";
import type { WorldRuntime } from "./world-actions";
import { CHAMBER_MAP_ENTRY_ROOM_ID } from "./chamber-map-graph";

export function counterEnabled(w: WorldRuntime) {
  return w.counter_version === "counter/1" && w.grid_version === "grid/1" &&
    w.foundry_version === "foundry/1" && w.industry_version === "industry/1";
}

export function ramblerEnabled(w: WorldRuntime) {
  return w.rambler_version === "rambler/1" && w.paths_version === "paths/1" &&
    counterEnabled(w) && w.entry_room_id === CHAMBER_MAP_ENTRY_ROOM_ID;
}

export function commonsEnabled(w: WorldRuntime) {
  return w.commons_version === "commons/1" && ramblerEnabled(w);
}

export function yardEnabled(w: WorldRuntime) {
  return w.yard_version === "yard/1" && commonsEnabled(w) && w.participation_version === "field/1" &&
    w.frontier_version === "annex/1" && w.world_id === "test.hosted-canonical.ewm-cutover";
}

export function handoverEnabled(w: WorldRuntime) {
  return w.handover_version === "handover/1" && yardEnabled(w);
}

// Local fixture only. The hosted gateway never issues this principal.
export const guest = Object.freeze({
  player_id: "player.Guest", agent_id: "agent.Guest", controller_id: "ctrl.Guest", session_id: "sess.Guest",
  controller_type: "human", authentication_context: "local-participant", protocol_version: "1",
  world_id: "test.hosted-canonical.ewm-cutover", provenance: "isolated_field_trial",
});
const scopes = ["noema.player.read", "noema.world.observe", "noema.action.submit"];

export function fieldClaim(w: WorldRuntime, p: PlayerPrincipal) {
  return p.authentication_context === guest.authentication_context || p.provenance === guest.provenance ||
    (w.participation_version !== undefined && (p.player_id === guest.player_id || p.controller_type !== "agent"));
}

export function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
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
