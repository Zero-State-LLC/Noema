import { describe, expect, it } from "vitest";
import { laterTraceInputs, projectRoomTraces, publicTraces, type TraceRoom } from "../src/play-traces";
import { playTextFromObservation, type LocationObs } from "../src/play-ui";

const location: LocationObs = {
  room_id: "room.order", name: "Qualification room", description: "A local fixture, not a live room.",
  condition: "The relay needs attention.",
  entities: [
    { entity_id: "entity.z", label: "zinc", entity_type: "INFRASTRUCTURE", condition: 70 },
    { entity_id: "entity.a", label: "amber", entity_type: "INFRASTRUCTURE", condition: 40 },
  ],
  exits: [{ direction: "west", to_room_id: "room.w", to_room_name: "West" },
    { direction: "east", to_room_id: "room.e", to_room_name: "East" }],
};
const budgets = { energy: 9, attention: 8, compute: 7, storage: 6, influence: 5 };
function roomText(room: TraceRoom, reverse = false) {
  return playTextFromObservation({ location: { ...location,
    entities: reverse ? [...location.entities].reverse() : location.entities,
    exits: reverse ? [...location.exits].reverse() : location.exits,
    traces: publicTraces(projectRoomTraces(room)),
  }, budgets, consequence: "The plate remains." });
}

describe("slice 29 equivalent observation ordering", () => {
  it("keeps HERE, EXITS, STATUS, TRACES and HAPPENED in the existing order", () => {
    const room: TraceRoom = { entities: [
      { entity_id: "entity.z", label: "zinc", scar: true },
      { entity_id: "entity.a", label: "amber", scar: true },
    ], board: [{ text: "Current board", cycle: 0 }] };
    const text = roomText(room);
    expect(roomText({ ...room, entities: [...room.entities!].reverse() }, true)).toBe(text);
    const sections = ["PRESSURE", "HERE", "EXITS", "STATUS", "TRACES", "HAPPENED"];
    expect(sections.map(section => text.indexOf(`\n${section}\n`))).toEqual(
      [...sections.map(section => text.indexOf(`\n${section}\n`))].sort((a, b) => a - b));
    expect(text).toContain("Energy 9\nAttention 8\nCompute 7\nStorage 6\nInfluence 5");
    expect(text).not.toMatch(/entity\.[az]|room\.order|source_state_ref/);
  });

  it("selects the same capped org traces when canonical org and office insertion order changes", () => {
    const a = { org_id: "org.a", name: "Amber", offices: {
      z: { status: "VACANT", display_name: "Zinc" }, a: { status: "VACANT", display_name: "Amber" },
    } };
    const z = { org_id: "org.z", name: "Zinc", offices: {} };
    const entities = [{ entity_id: "entity.a", owner_id: a.org_id }, { entity_id: "entity.z", owner_id: z.org_id }];
    const first = laterTraceInputs({ room_id: location.room_id, entities, orgs: [a, z] });
    const second = laterTraceInputs({ room_id: location.room_id, entities: [...entities].reverse(),
      orgs: [z, { ...a, offices: { a: a.offices.a, z: a.offices.z } }] });
    const before = structuredClone({ first, second });
    expect(projectRoomTraces(first)).toEqual(projectRoomTraces(second));
    expect({ first, second }).toEqual(before);
    expect(roomText(first)).toBe(roomText(second, true));
    expect(projectRoomTraces(first).map(t => t.text)).toEqual([
      "Marks of Amber remain here.", "Marks of Zinc remain here.", "Amber of Amber stands vacant.",
    ]);
  });

  it("preserves deterministic provenance when duplicate org display names collapse to one public mark", () => {
    const orgs = [{ org_id: "org.z", name: "Amber" }, { org_id: "org.a", name: "Amber" }];
    const entities = orgs.map(org => ({ entity_id: `entity.${org.org_id}`, owner_id: org.org_id }));
    const inputs = (values: typeof orgs) => laterTraceInputs({ room_id: location.room_id, entities, orgs: values });
    const first = projectRoomTraces(inputs(orgs));
    expect(first).toEqual(projectRoomTraces(inputs([...orgs].reverse())));
    expect(first).toHaveLength(1);
    expect(first[0].source_state_ref).toEqual({ kind: "org", org_id: "org.a", field: "insignia" });
  });

  it("sorts direct projector org and office arrays without mutating source inputs", () => {
    const room: TraceRoom = { org_marks: [{ org_id: "org.z", name: "Zinc" }, { org_id: "org.a", name: "Amber" }],
      vacant_offices: [{ org_id: "org.a", org_name: "Amber", office_name: "Zinc" },
        { org_id: "org.a", org_name: "Amber", office_name: "Amber" }] };
    const before = structuredClone(room);
    const reverse = { org_marks: [...room.org_marks!].reverse(), vacant_offices: [...room.vacant_offices!].reverse() };
    expect(projectRoomTraces(room)).toEqual(projectRoomTraces(reverse));
    expect(room).toEqual(before);
  });

  it("breaks repair-plate label ties by canonical entity id, not input insertion order", () => {
    const entities = [
      { entity_id: "entity.z", label: "relay", last_repair_cycle: 1, last_repair_handle: "Zinc" },
      { entity_id: "entity.a", label: "relay", last_repair_cycle: 1, last_repair_handle: "Amber" },
    ];
    expect(projectRoomTraces({ entities })).toEqual(projectRoomTraces({ entities: [...entities].reverse() }));
    expect(roomText({ entities })).toBe(roomText({ entities: [...entities].reverse() }, true));
  });
});
