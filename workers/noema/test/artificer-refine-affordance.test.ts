import { expect, it } from "vitest";
import { declareFocusTrack } from "../src/focus";
import { ARTIFICER_TRACK, MASTERY_CATALOG_ID, type PracticeState } from "../src/practice";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

const room = "room.a";
const material = "FERROUS_ORE";
const recognizedItems = ["item.training-a", "item.training-b", "item.training-c"];

it.each([
  { practice: "maintained", lastWorked: 11, focus: false, expectedCompute: 0, available: true },
  { practice: "untrained", lastWorked: null, focus: false, expectedCompute: 1, available: false },
  { practice: "latent", lastWorked: 5, focus: false, expectedCompute: 1, available: false },
  { practice: "maintained through focus", lastWorked: 5, focus: true, expectedCompute: 0, available: true },
])("matches signed REFINE quotes with settled costs for $practice Artificer practice", async ({
  lastWorked, focus, expectedCompute, available,
}) => {
  const initial = fixtureWorld();
  initial.cycle = 17;
  initial.rooms[room].entities = [{
    entity_id: "entity.refine-workshop", label: "Workshop", entity_type: "INFRASTRUCTURE",
    infra_type: "workshop", condition: 90,
  }];
  const h = harness(initial);
  h.env.NOEMA_ENV = "local";
  const token = await h.agent();
  const enter = await h.command(token.access_token, "ENTER_WORLD");
  expect((await enter.json<Record<string, unknown>>()).ok).toBe(true);
  const seed = (await h.persistedWorld())!;
  const player = seed.players["player.boundary"];
  player.budgets.energy = 2;
  player.budgets.compute = 0;
  player.budgets.storage = 14;
  player.material_lots = [{ material, grade: "SOUND", amount: 2, origin_room_id: room }];
  if (lastWorked !== null) {
    const practice: PracticeState = {
      catalog_id: MASTERY_CATALOG_ID,
      tracks: { [ARTIFICER_TRACK]: recognizedItems },
      recognition: { [ARTIFICER_TRACK]: recognizedItems },
      last_work_cycle: { [ARTIFICER_TRACK]: lastWorked },
    };
    player.practice = practice;
  }
  if (focus) player.focus = declareFocusTrack(player.focus, "artificer", initial.cycle);
  await h.seedWorld(seed);

  const obsResponse = await h.command(token.access_token, "OBSERVE", {
    observation_schema: "noema.hosted-observation/1",
  });
  const observation = (await obsResponse.json<Record<string, any>>()).observation;
  expect(observation).toMatchObject({
    identity_schema: "noema.observation-identity/1", player_id: "player.boundary",
    world_id: initial.world_id, location: { room_id: room }, budgets: { energy: 2, compute: 0 },
  });
  const offers = observation.affordances.filter((entry: any) =>
    entry.action === "REFINE" && entry.verb === "COMMIT" && entry.operation === "REFINE" && entry.material === material,
  );

  const result = await h.command(token.access_token, "COMMIT", { operation: "REFINE", material });
  const reply = await result.json<Record<string, any>>();
  if (available) {
    expect(reply.ok).toBe(true);
    expect(reply.settled).toBe(true);
    expect(reply.events).toContainEqual(expect.objectContaining({
      event_type: "BUDGET_CONSUMED",
      payload: expect.objectContaining({ reason: "REFINE", cost_paid: { energy: 2, compute: 0 } }),
    }));
    expect(reply.observation.material_lots).toEqual([
      { material, grade: "REFINED", amount: 1, origin_room_id: room },
    ]);
  } else {
    expect(reply.ok).toBe(false);
    expect(reply.error.code).toBe("BUDGET_EXCEEDED");
    expect((await h.persistedWorld())?.players["player.boundary"].material_lots).toEqual(player.material_lots);
  }
  expect(offers).toEqual([expect.objectContaining({ requires: { energy: 2, compute: expectedCompute }, available })]);
});
