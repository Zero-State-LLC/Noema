import { roomEventCursor } from "../src/watch-asset-contract.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enrichEntity } from "../src/actions";
import { durableEnrollmentStore, requestAgentEnrollment } from "../src/enrollment";
import { mintAdminSession } from "../src/admin-auth";
import { canonicalWorldState } from "../src/canonical-state";
import { PRESENCE_IDLE_MS } from "../src/ops";
import { buildWatchLive, type WatchPlayerIn } from "../src/watch-live";
import { fixtureWorld, harness, ORIGIN, WORLD } from "./agent-http-do-fixture";

const residents = ["aphelia", "tallow", "rivet", "vellum", "cantor", "perigee"] as const;
const handles = ["Aphelia-Founder", "Tallow-Quartermaster", "Rivet-Custodian", "Vellum-Archivist", "Cantor-Speaker", "Perigee-Surveyor"];

describe("WATCH public resident binding", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["enrolled", "operator-minted"] as const)(
    "binds six %s Controllers with authorized HTTP and preserves world truth across restart",
    async (admission) => {
      let now = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => now);
      const world = fixtureWorld();
      world.rooms["room.a"].entities = [
        enrichEntity({ entity_id: "entity.dynamo", label: "Dynamo", entity_type: "INFRASTRUCTURE", condition: 40 }),
        enrichEntity({ entity_id: "entity.salvage", label: "Salvage cache", entity_type: "RESOURCE", stock_resource: "materials", stock_amount: 3 }),
      ];
      const h = harness(world);
      h.env.NOEMA_ENV = "test";
      h.env.ADMIN_OPERATOR_TOKEN = "fixture-only-watch-admin";
      const admin = await mintAdminSession(h.env, h.env.ADMIN_OPERATOR_TOKEN);
      if (admin instanceof Response) throw new Error("Could not mint the local operator session");
      const controllers: Array<{ access_token: string; player_id: string; controller_id: string }> = [];
      const store = durableEnrollmentStore(h.env);
      for (const [index, handle] of handles.entries()) {
        if (admission === "operator-minted") {
          const minted = await h.hit("/v1/admin/controller-token", { handle, controller_type: "agent" }, admin.access_token);
          expect(minted.status).toBe(200);
          controllers.push(await minted.json());
          continue;
        }
        let token = "";
        const request = await requestAgentEnrollment(h.env, new Request(ORIGIN), { handle, email: `resident${index}@example.test` }, {
          store,
          sendMail: async ({ text }) => {
            const link = text.match(/https:\/\/[^\s]+\?[^\s]*[?&]t=[^\s]+/)?.[0];
            if (link) token = new URL(link).searchParams.get("t") ?? "";
          },
        });
        expect(request.status).toBe(200);
        expect(token).toBeTruthy();
        const { enrollment_id } = await request.json() as { enrollment_id: string };
        const approval = await h.hit("/v1/admin/agent/enroll/decide", { enrollment_id, token, decision: "approve" }, admin.access_token);
        expect(approval.status).toBe(200);
        controllers.push(await approval.json() as { access_token: string; player_id: string; controller_id: string });
      }
      expect(new Set(controllers.map((actor) => actor.controller_id)).size).toBe(6);
      const bind = (i: number, resident_id?: string, public_activity = true, token = admin.access_token) =>
        h.hit("/v1/operator/player/public-activity", { player_id: controllers[i].player_id, resident_id, public_activity }, token);
      const snapshot = async () => {
        const response = await h.hit("/v1/watch/live");
        expect(response.status).toBe(200);
        return response.json() as Promise<Record<string, any>>;
      };
      expect((await bind(0, "aphelia", true, controllers[0].access_token)).status).toBe(403);
      for (const actor of controllers) {
        expect(await (await h.command(actor.access_token, "ENTER_WORLD")).json()).toMatchObject({ ok: true });
      }
      await snapshot();
      const roster = async () => {
        const response = await h.hit("/v1/admin/overview", undefined, admin.access_token);
        expect(response.status).toBe(200);
        const { world } = await response.json() as Record<string, any>;
        return { available: world.available_residents, rows: [...world.live_players, ...world.system_actors] };
      };
      expect((await bind(0)).status).toBe(200);
      const unbound = await roster();
      expect(unbound.available).toEqual(expect.arrayContaining([...residents]));
      expect(unbound.rows).toContainEqual(expect.objectContaining({
        player_id: controllers[0].player_id, resident_eligible: true, present_now: true, public_activity: true,
      }));
      expect((await snapshot()).agents.some((agent: { resident_id?: string }) => agent.resident_id)).toBe(false);
      const before = h.liveWorld();
      expect(before).toBeTruthy();
      const beforeTruth = canonicalWorldState(before!);
      expect((await bind(0, "reach-maint3")).status).toBe(400);
      for (const [index, id] of residents.entries()) {
        const response = await bind(index, id);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ resident_id: id, public_activity: true });
      }
      expect((await bind(0, "rivet")).status).toBe(409);
      expect(canonicalWorldState(h.liveWorld()!)).toEqual(beforeTruth);
      h.restart();
      const initial = await snapshot();
      const published = await roster();
      expect(published.available).toEqual([]);
      expect(published.rows.filter(row => row.resident_visible)).toHaveLength(6);
      const expectedCensus = admission === "enrolled" ? 6 : 0;
      expect(initial.players_present).toBe(expectedCensus);
      expect(initial.agents.map((agent: { resident_id: string }) => agent.resident_id)).toEqual(residents);
      expect(initial.rooms.find((room: { room_id: string }) => room.room_id === "room.a").occupants)
        .toEqual(residents.map((resident_id, index) => ({ resident_id, label: handles[index] })));
      expect(initial.recent_events.every((event: { resident_id?: string }) => !event.resident_id)).toBe(true);

      const rivet = controllers[2].access_token;
      expect(await (await h.command(rivet, "HARVEST", { entity_id: "entity.salvage", amount: 1 })).json()).toMatchObject({ ok: true });
      const baseline = await snapshot();
      // Reading public equipment does not increment the world sequence.
      const events = (state: Record<string, any>) =>
        state.rooms.find((room: { room_id: string }) => room.room_id === "room.a").room_activity;
      const cursor = roomEventCursor();
      expect(cursor("room.a", "live", events(baseline), now)).toEqual([]);
      now += 700;
      expect(await (await h.command(controllers[0].access_token, "INSPECT", { target_id: "entity.dynamo" })).json())
        .toMatchObject({ ok: true });
      const inspected = await snapshot();
      console.log("TRACE", now, JSON.stringify([events(baseline)[0],events(inspected)[0]]));
      expect(inspected.sequence).toBe(baseline.sequence);
      expect(cursor("room.a", "live", events(inspected), now)).toEqual([
        expect.objectContaining({ resident_id: "aphelia", verb: "inspect", target_label: "Dynamo" }),
      ]);
      expect(cursor("room.a", "live", events(inspected), now)).toEqual([]);

      expect(await (await h.command(rivet, "REPAIR", { entity_id: "entity.dynamo" })).json()).toMatchObject({ ok: true });
      const repaired = await snapshot();
      expect(repaired.rooms.find((room: { room_id: string }) => room.room_id === "room.a").room_activity).toEqual(expect.arrayContaining([
        expect.objectContaining({ resident_id: "rivet", verb: "repair", target_label: "Dynamo", repair_outcome: "improved" }),
      ]));
      const moved = await h.command(rivet, "MOVE", { target_id: "east" });
      expect(await moved.json()).toMatchObject({ ok: true });
      const afterMove = await snapshot();
      expect(afterMove.recent_events).toEqual(expect.arrayContaining([
        expect.objectContaining({ resident_id: "rivet", room_id: "room.b", verb: "move" }),
      ]));
      for (const actor of controllers) {
        expect(JSON.stringify(afterMove)).not.toContain(actor.player_id);
        expect(JSON.stringify(afterMove)).not.toContain(actor.controller_id);
      }
      expect((await bind(2, undefined, false)).status).toBe(200);
      const withdrawn = await roster();
      expect(withdrawn.available).toEqual([]);
      expect(withdrawn.rows).toContainEqual(expect.objectContaining({
        resident_id: "rivet", resident_visible: false, public_activity: false,
      }));
      const disabled = await snapshot();
      expect(disabled.agents.some((agent: { resident_id?: string }) => agent.resident_id === "rivet")).toBe(false);
      expect((await bind(2, "rivet")).status).toBe(200);
      const rebound = await snapshot();
      expect(rebound.recent_events.every((event: { resident_id?: string }) => event.resident_id !== "rivet")).toBe(true);

      now += PRESENCE_IDLE_MS + 1;
      const expired = await snapshot();
      expect(expired.sequence).toBe(rebound.sequence);
      expect(expired.players_present).toBe(0);
      expect(expired.agents).toEqual([]);
      expect(await (await h.command(rivet, "LOOK")).json()).toMatchObject({ ok: true });
      const restored = await snapshot();
      expect(restored.agents).toEqual([expect.objectContaining({ resident_id: "rivet", room_id: "room.b" })]);
      expect(restored.players_present).toBe(expectedCensus ? 1 : 0);
    },
  );

  it("attributes only post-binding ledger events and suppresses hidden, anonymous, expired and duplicate bindings", () => {
    const now = Date.now();
    const world = fixtureWorld();
    const player: WatchPlayerIn = {
      player_id: "player.real-rivet", handle: handles[2], room_id: "room.a",
      entered: true, last_seen_ms: now, controller_type: "agent", actor_kind: "live",
      public_activity: true, watch_resident: { id: "rivet", enabled: true, after_sequence: 5 },
    };
    const collision = { ...player, player_id: "player.lookalike", watch_resident: undefined };
    const repair = (sequence: number, player_id: string | undefined, to: number, room_id = "room.a") => ({
      sequence, player_id, handle: handles[2], event_type: "ENTITY_UPDATE",
      payload: { operation: "REPAIR", entity_id: "entity.box", from: 40, to, room_id },
    });
    const events = [
      repair(4, player.player_id, 90),
      repair(6, player.player_id, 60),
      repair(7, collision.player_id, 90),
      repair(8, undefined, 90),
      repair(9, player.player_id, 100),
      repair(10, player.player_id, 100, "room.hidden"),
    ];
    const project = (players: WatchPlayerIn[]) => buildWatchLive({
      world_id: WORLD, sequence: 10, cycle: 1, now, rooms: world.rooms, players, events,
    }) as Record<string, any>;
    const snapshot = project([player, collision]);
    expect(snapshot.agents.filter((agent: { resident_id?: string }) => agent.resident_id)).toHaveLength(1);
    const activity = snapshot.rooms.find((room: { room_id: string }) => room.room_id === "room.a").room_activity;
    expect(activity.filter((event: { resident_id?: string }) => event.resident_id)).toMatchObject([
      { sequence: 9, resident_id: "rivet", verb: "repair", repair_outcome: "fully_recovered" },
      { sequence: 6, resident_id: "rivet", verb: "repair", repair_outcome: "improved" },
    ]);
    for (const excluded of [
      { ...player, last_seen_ms: now - PRESENCE_IDLE_MS - 1 },
      { ...player, handle: player.player_id },
      { ...player, room_id: "room.hidden" },
      { ...player, actor_kind: "system" as const, player_id: "player.reach-maint3" },
    ]) {
      expect(JSON.stringify(project([excluded, collision]))).not.toContain('"resident_id"');
    }
    expect(JSON.stringify(project([player, { ...collision, watch_resident: player.watch_resident }]))).not.toContain('"resident_id"');
    const system = project([{ ...player, actor_kind: "system" }]);
    expect(system.players_present).toBe(0);
    expect(system.agents).toEqual([expect.objectContaining({ resident_id: "rivet" })]);
    expect(system.rooms.find((room: { room_id: string }) => room.room_id === "room.a")).toMatchObject({
      players_present: 0, occupants: [{ resident_id: "rivet", label: handles[2] }],
    });
  });
});
