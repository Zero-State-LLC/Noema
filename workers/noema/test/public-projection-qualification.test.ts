import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeExcerptFromLive } from "../src/landing";
import { WORLD } from "./agent-http-do-fixture";
import { harness, projectionWorld, publicBodies, PRIVATE, HIDDEN, authored, type PublicBodies } from "./public-projection-qualification-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => { try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.unstubAllGlobals(); } });
const traces = (body: PublicBodies["/v1/watch/live"], room = "room.a") => body.rooms.find(r => r.room_id === room)?.traces ?? [];

describe("slices 26-33 persisted public projection qualification", () => {
  it("consumes retained rumor/reconstruction records, selecting public evidence rather than private/institutional values after restart", async () => {
    const h = harness(projectionWorld());
    for (const restarted of [false, true]) {
      if (restarted) h.restart();
      const bodies = await publicBodies(h);
      const stored = await h.persistedWorld();
      for (const visibility of ["PRIVATE", "INSTITUTIONAL", "PUBLIC"]) {
        expect(stored?.rumor?.claims[`claim.${visibility}`].content).toBe(`${PRIVATE}_${visibility}`);
        expect(stored?.reconstructions?.[visibility].claim).toBe(`${PRIVATE}_${visibility}`);
      }
      const live = bodies["/v1/watch/live"];
      expect(live).toMatchObject({ reconstruction_fidelity: 0.25, controllers: 2 });
      expect(traces(live, "room.b")).toEqual([{ kind: "notice", visibility: "public", text: "A public report concerns this site." }]);
      expect(JSON.stringify(traces(live, "room.b"))).not.toContain("Accounts of this differ.");
      expect(bodies["/v1/watch/map"].health.reconstruction_fidelity).toBe(0.25);
      expect(bodies["/watch/live"]).toEqual(live);
      expect(bodies["/watch/map.json"]).toEqual(bodies["/v1/watch/map"]);
      for (const body of Object.values(bodies)) {
        expect(JSON.stringify(body)).not.toContain(PRIVATE);
        expect(JSON.stringify(body)).not.toContain(HIDDEN);
        expect(JSON.stringify(body)).not.toContain("PRIVATE_ROOM_SENTINEL");
      }
      expect(homeExcerptFromLive(live).join("\n")).toContain(`A scar remains (1 ${authored}).`);
    }
    // Private records are consumed inputs, but changing their metrics, identity,
    // subject and text cannot change any of the four public projections.
    const privateChanged = (await h.persistedWorld())!;
    const baseline = await publicBodies(h);
    Object.assign(privateChanged.rumor!.claims["claim.PRIVATE"], { content: "PRIVATE_REPLACEMENT_2633", subject_ref: "room.a", origin_claim_id: "claim.PUBLIC" });
    Object.assign(privateChanged.reconstructions!.PRIVATE, { claim: "PRIVATE_REPLACEMENT_2633", fidelity: 0.73, controllers: 73, subject_ref: "room.b" });
    await h.seedWorld(privateChanged);
    h.restart();
    expect(await publicBodies(h)).toEqual(baseline);
    // Counterfactual retained-source controls: publishing a second root changes
    // the generic public trace, deleting public evidence removes it entirely.
    const changed = (await h.persistedWorld())!;
    Object.assign(changed.rumor!.claims["claim.PRIVATE"], { subject_ref: "room.b", origin_claim_id: "claim.PRIVATE" });
    changed.rumor!.claims["claim.PRIVATE"].visibility = "PUBLIC";
    await h.seedWorld(changed);
    expect(traces((await publicBodies(h))["/v1/watch/live"], "room.b").map(t => t.text)).toContain("Accounts of this differ.");
    delete changed.rumor!.claims["claim.PRIVATE"];
    delete changed.rumor!.claims["claim.PUBLIC"];
    delete changed.reconstructions!.PUBLIC;
    await h.seedWorld(changed);
    h.restart();
    const removed = await publicBodies(h);
    expect(traces(removed["/v1/watch/live"], "room.b")).toEqual([]);
    expect(removed["/v1/watch/live"]).toMatchObject({ reconstruction_fidelity: 0, controllers: 1 });
    expect(removed["/v1/watch/map"].health.reconstruction_fidelity).toBe(0);
  });

  it("ignores visitor-selected worlds and private modes across all anonymous aliases without changing retained state", async () => {
    const h = harness(projectionWorld());
    const bodies = await publicBodies(h);
    const before = await h.persistedWorld();
    const writes = h.writes.length;
    for (const [path, expected] of Object.entries(bodies)) {
      const response = await h.hit(`${path}?world_id=world.visitor&world=world.other&mode=research&player_id=player.source&include_private=true`, undefined, undefined, "", {
        "x-noema-world-id": "world.header", "x-world-id": "world.alternate",
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(expected);
    }
    expect(await h.persistedWorld()).toEqual(before);
    expect(h.writes).toHaveLength(writes);
    expect(h.calls.every(c => c.name === WORLD)).toBe(true);
  });

  it("reprojects authored sources, replacement and removal from retained state rather than stale cached traces", async () => {
    const h = harness(projectionWorld(1));
    const first = (await publicBodies(h))["/v1/watch/live"];
    expect(traces(first).map(t => t.text)).toEqual([`A scar remains (1 ${authored}).`]);
    expect(JSON.stringify(traces(first))).not.toContain("source_state_ref");
    await h.seedWorld(projectionWorld(2));
    h.restart();
    const second = (await publicBodies(h))["/v1/watch/live"];
    expect(traces(second).map(t => t.text)).toEqual([`A scar remains (2 ${authored}).`]);
    const removed = projectionWorld(3);
    removed.rooms["room.a"].entities = [];
    await h.seedWorld(removed);
    h.restart();
    expect(traces((await publicBodies(h))["/v1/watch/live"])).toEqual([]);
    expect(traces(first)).not.toEqual(traces(second));
  });

  it.each([false, true])("keeps deterministic repair cap ties through actual handler hydration (reverse=%s)", async reverse => {
    const world = projectionWorld();
    world.rooms["room.a"].entities = ["d", "c", "b", "a"].map(id => ({ entity_id: `entity.${id}`, label: "relay", entity_type: "INFRASTRUCTURE", last_repair_cycle: 0, last_repair_handle: id.toUpperCase() }));
    if (reverse) world.rooms["room.a"].entities.reverse();
    const h = harness(world);
    for (const restart of [false, true]) {
      if (restart) h.restart();
      expect(traces((await publicBodies(h))["/v1/watch/live"]).map(t => t.text)).toEqual(["A", "B", "C"].map(name => `A maintenance plate names ${name} as the last repairer.`));
    }
  });

  it("excludes hidden retained rooms/entities and isolates the configured public target on every alias", async () => {
    const target = "test.hosted-canonical.public-2633";
    const isolated = projectionWorld();
    isolated.world_id = target;
    isolated.rooms["room.a"].name = "Isolated visible twin";
    const defaultWorld = projectionWorld();
    defaultWorld.rooms["room.a"].name = "DEFAULT_WORLD_EXCLUSION_SENTINEL";
    const h = harness(defaultWorld, target, isolated, target);
    for (const restart of [false, true]) {
      if (restart) h.restart();
      const bodies = await publicBodies(h);
      for (const body of Object.values(bodies)) {
        expect(body.world_id).toBe(target);
        expect(JSON.stringify(body)).toContain("Isolated visible twin");
        for (const hidden of [HIDDEN, "PRIVATE_ROOM_SENTINEL", "DEFAULT_WORLD_EXCLUSION_SENTINEL"]) expect(JSON.stringify(body)).not.toContain(hidden);
      }
    }
    expect(h.calls.every(c => c.name === target)).toBe(true);
    expect(h.writes.every(w => w.name === target)).toBe(true);
  });
});
