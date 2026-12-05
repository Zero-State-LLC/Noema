import { describe, it, expect } from "vitest";
import { publicFollowModel, watchProgress, unnamedPlayers } from "../src/watch-follow";
import { URL } from "node:url";
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
const rooms = [{ room_id: "room.a", name: "Hall", public_player_labels: ["Rivet"] }];
const agents = [{ label: "Rivet", room_id: "room.a", last_action: "REPAIR" }];
describe("public inhabitant follow", () => {
  it("keeps serialized browser helpers free of bundler-only names", () => {
    const source = readFileSync(new URL("../src/watch-follow.ts", import.meta.url), "utf8");
    const code = transformSync(source, { loader: "ts", keepNames: true, format: "esm" }).code;
    for (const name of ["publicFollowModel", "watchProgress"]) {
      const start = code.indexOf("function " + name + "(");
      expect(start).toBeGreaterThanOrEqual(0);
      expect(code.slice(start, code.indexOf("\n}\n", start))).not.toContain("__name(");
    }
  });
  it("resolves only unique currently public roster occupancy", () => {
    expect(publicFollowModel({ projection: "public", rooms, agents }, "Rivet").roomId).toBe("room.a");
    for (const data of [
      { rooms, agents },
      { projection: "public", rooms, agents: [...agents, ...agents] },
      { projection: "public", rooms: [...rooms, { ...rooms[0], room_id: "room.b" }], agents },
      { projection: "public", rooms: [{ ...rooms[0], hidden: true }], agents },
      { projection: "public", rooms, agents: [] },
    ]) expect(publicFollowModel(data, "Rivet").roomId).toBe("");
  });
  it("bounds history, rejects private/hidden events and ambiguous actor attribution", () => {
    const ev = { sequence: 3, actor_label: "Rivet", room_id: "room.a", line: "<img onerror=alert(1)>", verb: "REPAIR" };
    const data = { projection: "public", rooms, agents, recent_events: [ev, ev, { ...ev, sequence: 4, visibility: "private" }, { ...ev, sequence: 5, room_id: "room.hidden" }, { ...ev, sequence: 6, event_type: "MESSAGE" }] };
    expect(publicFollowModel(data, "Rivet").events).toEqual([ev]);
    expect(publicFollowModel({ ...data, agents: [...agents, ...agents] }, "Rivet").events).toEqual([]);
    expect(publicFollowModel({ ...data, recent_events: Array.from({ length: 1000 }, (_, sequence) => ({ ...ev, sequence })) }, "Rivet").events.length).toBeLessThanOrEqual(8);
  });
  it("distinguishes refresh from observed progress and resets on world change", () => {
    const a = watchProgress(null, { world_id: "w", cycle: 1, sequence: 2 }, 100);
    const b = watchProgress(a, { world_id: "w", cycle: 1, sequence: 2 }, 200);
    expect(b.refreshedAt).toBe(200);
    expect(b.progressAt).toBeNull();
    const c = watchProgress(b, { world_id: "w", cycle: 1, sequence: 3 }, 300);
    expect(c.progressAt).toBe(300);
    expect(watchProgress(c, { world_id: "other", cycle: 1, sequence: 4 }, 400).progressAt).toBeNull();
    expect(watchProgress(c, { world_id: "w", cycle: 1, sequence: 99, freshness: "stale" }, 500)).toMatchObject({ refreshedAt: 500, progressAt: 300, unchanged: false });
  });
  it("preserves same-world high-water through regression, incomparable and malformed reads", () => {
    const base = watchProgress(null, { world_id: "w", cycle: 5, sequence: 10 }, 100);
    const advanced = watchProgress(base, { world_id: "w", cycle: 5, sequence: 12 }, 200);
    for (const bad of [
      { world_id: "w", cycle: 4, sequence: 8 },
      { world_id: "w", cycle: 6, sequence: 11 },
      { world_id: "w", cycle: 4, sequence: 13 },
      { world_id: "w", cycle: false, sequence: 13 },
      { world_id: "w", cycle: 5, sequence: "13" },
    ]) {
      const regressed = watchProgress(advanced, bad, 300);
      expect(regressed).toMatchObject({ world: "w", cycle: 5, sequence: 12, progressAt: 200, refreshedAt: 300, unchanged: false });
      const caughtUp = watchProgress(regressed, { world_id: "w", cycle: 5, sequence: 12 }, 400);
      expect(caughtUp.progressAt).toBe(200);
      expect(watchProgress(caughtUp, { world_id: "w", cycle: 6, sequence: 13 }, 500).progressAt).toBe(500);
    }
  });
});

it("follows a bound public system resident with no player census entry only on unique agreement", () => {
  const occupant = { label: "Rivet", resident_id: "rivet" };
  const room = { room_id: "room.a", occupants: [occupant] };
  const agent = { ...occupant, active: true, public_activity: true, room_id: room.room_id };
  const data = { projection: "public", rooms: [room], agents: [agent] };
  expect(unnamedPlayers({ ...room, players_present: 1 })).toBe(1);
  expect(unnamedPlayers({ ...room, players_present: 1, public_player_labels: ["Rivet"] })).toBe(0);
  expect(publicFollowModel(data, "Rivet").roomId).toBe("room.a");
  for (const change of [
    { rooms: [{ ...room, occupants: [occupant, occupant] }] },
    { rooms: [{ ...room, hidden: true }] },
    { rooms: [room, { ...room, room_id: "room.b" }] },
    { agents: [{ ...agent, public_activity: false }] },
    { agents: [{ ...agent, resident_id: "other" }] },
    { agents: [agent, { ...agent, label: "Other" }] },
  ]) expect(publicFollowModel({ ...data, ...change }, "Rivet").roomId).toBe("");
});
