import { buildWatchLive, type WatchRoomIn } from "../src/watch-live";
import { watchHtml } from "../src/watch";
import { laterTraceInputs, projectRoomTraces, publicTraces, type LaterTraceOrg } from "../src/play-traces";
import { fourBeatFromResult, playTextFromObservation } from "../src/play-ui";

export const marker = '<img src=x onerror="globalThis.traceProbe=1">';
export const forbidden = "FORBIDDEN_NOTICE_SENTINEL";
export const watchPage = watchHtml({ mode: "text" });
export function watchFrame(family: string, revision: number) {
  const authored = `${revision} ${marker}`;
  const entity = { entity_id: "entity.visible", entity_type: "INFRASTRUCTURE", label: "relay" };
  const room: WatchRoomIn = { room_id: "room.qualification", name: "Local trace fixture", description: "Synthetic public projection.", exits: [], entities: [entity] };
  let organizations: LaterTraceOrg[] = [];
  if (family === "repair") Object.assign(entity, { last_repair_cycle: 0, last_repair_handle: "<b>Amber</b>" + revision });
  else if (family === "insignia" || family === "memorial") {
    Object.assign(entity, { owner_id: "org.qualification" });
    organizations = [{ org_id: "org.qualification", name: authored,
      offices: family === "memorial" ? { works: { status: "VACANT", display_name: `<em>Works ${revision}</em>` } } : {} }];
  } else Object.assign(entity, { scar: true, label: authored });
  room.entities.push({ entity_id: "entity.hidden", entity_type: "RUIN", label: "HIDDEN_TRACE_SENTINEL", hidden: true });
  if (family === "board") Object.assign(room, { board: [{ text: forbidden, cycle: 0 }] });
  if (family === "shout") Object.assign(room, { shout: { text: forbidden, cycle: 0 } });
  if (family === "institution_notice") Object.assign(room, { institution_notice: { text: forbidden, cycle: 0, org_id: "org.qualification" } });
  if (family === "trade_notice") Object.assign(room, { trade_notice: { text: forbidden, cycle: 0 } });
  return buildWatchLive({ world_id: "test.hosted-canonical.trace-browser-qualification", cycle: 0, sequence: revision,
    rooms: { [room.room_id]: room }, organizations, players: [], events: [], now: 1_700_000_000_000 });
}

export function orderingText(reverse: boolean) {
  const entities = [
    { entity_id: "entity.z", label: "relay", entity_type: "INFRASTRUCTURE", last_repair_cycle: 0, last_repair_handle: "Zinc", owner_id: "org.z" },
    { entity_id: "entity.a", label: "relay", entity_type: "INFRASTRUCTURE", last_repair_cycle: 0, last_repair_handle: "Amber", owner_id: "org.a" },
  ];
  const exits = [{ direction: "west", to_room_id: "room.west", to_room_name: "West" }, { direction: "east", to_room_id: "room.east", to_room_name: "East" }];
  const orgs = [{ org_id: "org.z", name: "Zinc" }, { org_id: "org.a", name: "Amber" }];
  if (reverse) { entities.reverse(); exits.reverse(); orgs.reverse(); }
  return playTextFromObservation({ location: { room_id: "room.order", name: "Local ordering fixture", description: "Equivalent observation permutations.",
    entities, exits, traces: publicTraces(projectRoomTraces({ entities, ...laterTraceInputs({ room_id: "room.order", entities, orgs }) })) },
    budgets: { energy: 9, attention: 8 }, consequence: "The plate remains." });
}

export const consequences = [
  { id: "success", input: { command: "repair", ok: true, consequence: "The relay is repaired." }, outcome: "ok", publicOutcome: "ok" },
  { id: "failure", input: { command: "repair", ok: false, errorCode: "BUDGET_EXCEEDED" }, outcome: "fail", publicOutcome: "fail" },
  { id: "partial", input: { command: "message", ok: true, partial: true, consequence: "The message is delayed." }, outcome: "partial", publicOutcome: "partial" },
  { id: "wait", input: { command: "WAIT", ok: true, consequence: "You rest. Energy +1." }, outcome: "wait", publicOutcome: "ok" },
  { id: "wait-at-cap", input: { command: "WAIT", ok: true, consequence: "You rest. Energy +0." }, outcome: "wait", publicOutcome: "ok" },
  { id: "rejected-wait", input: { command: "WAIT", ok: false, partial: true, errorCode: "WORLD_PAUSED" }, outcome: "fail", publicOutcome: "fail" },
  { id: "partial-wait", input: { command: "WAIT", ok: true, partial: true, consequence: "Only part of the rest completed." }, outcome: "partial", publicOutcome: "partial" },
].map(c => {
  const beat = fourBeatFromResult({ ...c.input, affordances: [{ cmd: "INSPECT relay", available: true }] });
  return { ...c, beat, text: playTextFromObservation({ location: {
    room_id: "room.qualification", name: "Local consequence fixture", description: "A relay stands by the east passage.",
    entities: [{ entity_id: "entity.relay", label: "relay", entity_type: "INFRASTRUCTURE", condition: 60 }],
    exits: [{ direction: "east", to_room_id: "room.east", to_room_name: "Hall" }],
    traces: [{ kind: "construction", text: "A maintenance plate remains.", visibility: "public" }],
  }, budgets: { energy: 9, attention: 8, compute: 7, storage: 6, influence: 5 } }, beat) };
});
