/** Persisted consumed-source controls shared only by this qualification lane. */
import { fixtureWorld, harness } from "./agent-http-do-fixture";
import { emptyRumor, type ClaimRecord } from "../src/rumor";
import type { ObservationTrace } from "../src/types";
type PublicLive = Record<string, unknown> & { world_id: string; rooms: Array<{ room_id: string; traces?: ObservationTrace[] }> };
type PublicMap = Record<string, unknown> & { world_id: string; health: { reconstruction_fidelity: number } };
export type PublicBodies = {
  "/v1/watch/live": PublicLive;
  "/watch/live": PublicLive;
  "/v1/watch/map": PublicMap;
  "/watch/map.json": PublicMap;
};
export { harness };
export const PRIVATE = "PRIVATE_CONSUMED_SOURCE_2633";
export const HIDDEN = "HIDDEN_CONSUMED_SOURCE_2633";
export const authored = '<img src=x onerror="globalThis.publicProbe=1">λ';
export function projectionWorld(revision = 1) {
  const world = fixtureWorld();
  world.sequence = revision;
  world.rooms["room.a"].entities = [{ entity_id: "entity.public", entity_type: "RUIN", label: `${revision} ${authored}`, scar: true },
    { entity_id: "entity.hidden", entity_type: "RUIN", label: HIDDEN, hidden: true }];
  world.rumor = emptyRumor();
  for (const visibility of ["PRIVATE", "INSTITUTIONAL", "PUBLIC"] as const) {
    const id = `claim.${visibility}`;
    const claim: ClaimRecord = { claim_id: id, originator_ref: "player.source", subject_ref: "room.b", content: `${PRIVATE}_${visibility}`,
      created_cycle: 0, origin_class: "RECONSTRUCTION", visibility, origin_claim_id: id };
    world.rumor.claims[id] = claim;
  }
  world.reconstructions = Object.fromEntries((["PRIVATE", "INSTITUTIONAL", "PUBLIC"] as const).map((visibility, i) => [visibility, {
    reconstruction_id: `recon.${visibility}`, author_player_id: "player.source", subject_ref: "entity.public", claim: `${PRIVATE}_${visibility}`,
    evidence_refs: [], created_cycle: 0, status: "RECORDED" as const, epistemic: "OPEN" as const, visibility,
    fidelity: [0.91, 0.83, 0.25][i], controllers: [91, 83, 2][i],
  }]));
  return world;
}
export async function publicBodies(h: ReturnType<typeof harness>) {
  const entries = await Promise.all(["/v1/watch/live", "/watch/live", "/v1/watch/map", "/watch/map.json"].map(async path => {
    const response = await h.hit(path, undefined, undefined, "");
    if (response.status !== 200) throw new Error(`${path}: ${response.status}`);
    return [path, await response.json()] as const;
  }));
  return Object.fromEntries(entries) as PublicBodies;
}
