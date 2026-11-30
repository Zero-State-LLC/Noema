import { describe, expect, it } from "vitest";
import { laterTraceInputs, projectRoomTraces, publicTraces, type TraceRoom, type TraceSourceRef } from "../src/play-traces";

type Family = { name: string; room: TraceRoom; ref: TraceSourceRef; text: string; invalidate: (room: TraceRoom) => void };
const entity = (fields: NonNullable<TraceRoom["entities"]>[number]) => ({ entities: [{ entity_id: "entity.source", label: "relay", ...fields }] });
// Isolated sources stay below the cap: absence cannot be explained by truncation.
const families: Family[] = [
  { name: "scar flag", room: entity({ scar: true }), ref: { kind: "entity", entity_id: "entity.source", field: "scar" },
    text: "A scar remains (relay).", invalidate: r => { r.entities![0].scar = false; } },
  { name: "genesis RUIN", room: entity({ entity_type: "RUIN" }), ref: { kind: "entity", entity_id: "entity.source", field: "scar" },
    text: "A scar remains (relay).", invalidate: r => { r.entities![0].entity_type = "INFRASTRUCTURE"; } },
  { name: "repair plate", room: entity({ last_repair_cycle: 0, last_repair_handle: "Amber" }),
    ref: { kind: "entity", entity_id: "entity.source", field: "last_repair" }, text: "A maintenance plate names Amber as the last repairer.",
    invalidate: r => { delete r.entities![0].last_repair_cycle; } },
  { name: "unfinished work", room: entity({ in_progress: true }), ref: { kind: "entity", entity_id: "entity.source", field: "in_progress" },
    text: "Work is unfinished (relay).", invalidate: r => { r.entities![0].in_progress = false; } },
  { name: "unclaimed work", room: entity({ unclaimed: true }), ref: { kind: "entity", entity_id: "entity.source", field: "unclaimed" },
    text: "The relay is unclaimed.", invalidate: r => { r.entities![0].unclaimed = false; } },
  ...(["board", "shout", "institution_notice", "trade_notice"] as const).map(field => ({
    name: field, room: field === "board" ? { board: [{ text: "Public source", cycle: 0 }] } : { [field]: { text: "Public source", cycle: 0 } },
    ref: { kind: "room", field } as TraceSourceRef, text: "Public source", invalidate: (r: TraceRoom) => { delete r[field]; },
  })),
  { name: "public rumor", room: { public_rumor: {} }, ref: { kind: "room", field: "rumor" },
    text: "A public report concerns this site.", invalidate: r => { delete r.public_rumor; } },
  { name: "insignia", room: { org_marks: [{ org_id: "org.source", name: "Amber" }] }, ref: { kind: "org", org_id: "org.source", field: "insignia" },
    text: "Marks of Amber remain here.", invalidate: r => { r.org_marks = []; } },
  { name: "vacant-office memorial", room: { vacant_offices: [{ org_id: "org.source", org_name: "Amber", office_name: "Works" }] },
    ref: { kind: "org", org_id: "org.source", field: "memorial" }, text: "Works of Amber stands vacant.", invalidate: r => { r.vacant_offices = []; } },
];

describe("slices 26–27 isolated trace family provenance and invalidation", () => {
  it.each(families)("$name has an exact internal reference, bounded public wire and source-removal control", f => {
    const room = structuredClone(f.room);
    const before = structuredClone(room);
    expect(projectRoomTraces(room)).toEqual([{ kind: f.ref.field === "scar" ? "scar" : f.ref.kind === "entity" ? "construction" : "notice",
      text: f.text, visibility: "public", source_state_ref: f.ref }]);
    const wire = publicTraces(projectRoomTraces(room));
    expect(wire).toHaveLength(1);
    expect(Object.keys(wire[0]).sort()).toEqual(["kind", "text", "visibility"]);
    expect(wire[0].text.length).toBeLessThanOrEqual(160);
    expect(room).toEqual(before);
    expect(projectRoomTraces({ ...room, hidden: true })).toEqual([]);
    f.invalidate(room);
    expect(projectRoomTraces(room)).toEqual([]);
    // Recreating the read-time fixture restores the trace. No retained projector cache.
    expect(publicTraces(projectRoomTraces(structuredClone(before)))).toEqual(wire);
  });

  it.each(families.filter(f => f.ref.kind === "entity"))("$name omits a hidden or removed source with a required visible twin", f => {
    const room = structuredClone(f.room);
    expect(projectRoomTraces(room)).toHaveLength(1);
    room.entities![0].hidden = true;
    expect(projectRoomTraces(room)).toEqual([]);
    room.entities = [];
    expect(projectRoomTraces(room)).toEqual([]);
  });

  it("rumor provenance is a room field reference, not an invented unique claim id or claim content", () => {
    const input = { room_id: "room.source", entities: [{ entity_id: "entity.source" }], rumor: { claims: {
      a: { visibility: "PUBLIC", subject_ref: "room.source", origin_claim_id: "root.a" },
      b: { visibility: "PUBLIC", subject_ref: "entity.source", origin_claim_id: "root.b" },
    } } };
    expect(projectRoomTraces(laterTraceInputs(input))).toEqual([
      { kind: "notice", text: "A public report concerns this site.", visibility: "public", source_state_ref: { kind: "room", field: "rumor" } },
      { kind: "notice", text: "Accounts of this differ.", visibility: "public", source_state_ref: { kind: "room", field: "rumor" } },
    ]);
    input.rumor.claims.b.origin_claim_id = "root.a";
    expect(projectRoomTraces(laterTraceInputs(input))).toHaveLength(1);
    input.rumor.claims.a.visibility = "PRIVATE";
    input.rumor.claims.b.subject_ref = "room.elsewhere";
    expect(projectRoomTraces(laterTraceInputs(input))).toEqual([]);
  });

  it("retained source cycle is not a projector TTL, while cleared source is invalidated", () => {
    for (const cycle of [0, 1, 1_000_000]) {
      expect(projectRoomTraces({ shout: { text: "Retained source", cycle } })).toHaveLength(1);
    }
    expect(projectRoomTraces({})).toEqual([]);
  });
});
