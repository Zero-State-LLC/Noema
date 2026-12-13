import { describe, expect, it } from "vitest";
import { previewGenesis } from "../src/genesis";
import { cycle0ToWorld } from "../src/world-do";
import { applyWorldCommand, buildObservation, type WorldRuntime } from "../src/world-actions";
import type { CommandEnvelope, PlayerPrincipal } from "../src/types";

const guest: PlayerPrincipal = {
  player_id: "player.Guest", agent_id: "agent.Guest", controller_id: "ctrl.Guest", session_id: "sess.Guest",
  controller_type: "human", authentication_context: "local-participant", protocol_version: "1",
  scopes: ["noema.player.read", "noema.world.observe", "noema.action.submit"],
  world_id: "test.hosted-canonical.ewm-cutover", provenance: "isolated_field_trial",
};
const maker: PlayerPrincipal = {
  player_id: "player.Mica", agent_id: "agent.Mica", controller_id: "ctrl.Mica", session_id: "sess.Mica",
  controller_type: "agent", authentication_context: "agent-token", protocol_version: "1", scopes: guest.scopes,
};
const enter = { request_id: "enter", command: "ENTER_WORLD" };
const build = { request_id: "build", command: "BUILD",
  arguments: { operation: "BUILD_CONTRIBUTE", entity_id: "project.entry.annex" } };
function move(direction: string) {
  return { request_id: direction, command: "MOVE", arguments: { direction } };
}
async function trial() {
  const g = await previewGenesis({
    world_id: guest.world_id!, world_name: "Mesa", world_seed: "foundry-1", profile_id: "EWM_ENHANCED",
  });
  const w = Object.assign(cycle0ToWorld(g.cycle0), { frontier_version: "annex/1", participation_version: "field/1" }) as WorldRuntime;
  const settled: string[] = [];
  const run = (env: CommandEnvelope, p = guest, opts?: {}) =>
    applyWorldCommand(w, p, env, async e => { settled.push(e.event_id); return true; }, opts);
  const deny = async (env: CommandEnvelope, p = guest, opts?: {}) => {
    const before = structuredClone({ w, settled });
    expect(await run(env, p, opts)).toMatchObject({ ok: false });
    expect({ w, settled }).toEqual(before);
  };
  const offers = () => buildObservation(w, guest).affordances!;
  return { w, run, deny, offers, settled };
}

describe("isolated field participant", () => {
  it("preserves a regular agent named Guest outside the participant variant", async () => {
    const { w, run, deny } = await trial();
    delete w.participation_version;
    await deny(enter);
    const regular = { ...maker, player_id: guest.player_id, agent_id: guest.agent_id };
    expect((await run(enter, regular)).ok).toBe(true);
    expect(buildObservation(w, regular).affordances?.some(a => a.operation === "SURVEY_SITE")).toBe(true);
    w.participation_version = "field/1";
    await deny(enter);
  });

  it("keeps the receipt binding only in the existing idempotency cache", async () => {
    const { w, run } = await trial();
    const receipt = await run(enter);
    expect(receipt.ok).toBe(true);
    expect(receipt).not.toHaveProperty("receipt_intent_digest");
    const digest = w.seen_idempotency["player.Guest::enter"].receipt_intent_digest;
    expect(digest).toMatch(/^sha256:/);
    w.seen_idempotency = {};
    expect(JSON.stringify(w)).not.toContain(digest);
  });

  it("checks variant and exact identity before cache lookup, rejects changed intent and overrides", async () => {
    const { w, run, deny } = await trial();
    expect((await run(enter)).ok).toBe(true);
    for (const patch of [
      { player_id: maker.player_id }, { controller_type: "agent" }, { controller_type: "hybrid" },
      { agent_id: "other" }, { session_id: "other" }, { controller_id: "other" }, { kind: "human" },
      { authentication_context: "jwt" }, { role: "owner" }, { protocol_version: "2" },
      { provenance: undefined }, { scopes: [] }, { scopes: [...guest.scopes, "admin"] }, { world_id: "prod" },
    ]) await deny(enter, { ...guest, ...patch } as PlayerPrincipal);
    for (const patch of [{ world_id: "prod" }, { frontier_version: undefined }, { participation_version: undefined },
      { participation_version: "other" }]) {
      const prior = { ...w };
      Object.assign(w, patch);
      await deny(enter);
      Object.assign(w, prior);
    }
    await deny(enter, guest, {});
    for (const patch of [{ command: "WAIT" }, { idempotency_key: "enter" }, { player_id: guest.player_id },
      { arguments: { line: "wait" } }, { arguments: null }, { request_id: "" }, { command: "enter_world" },
      { world_id: guest.world_id }, { budgets: {} }]) await deny({ ...enter, ...patch } as CommandEnvelope);
    w.players[guest.player_id].controlling_session_id = "another";
    await deny(enter);
  });

  it("restricts participation to the current gantry and reciprocal annex route, then allows withdrawal", async () => {
    const { w, run, deny, offers, settled } = await trial();
    await deny({ request_id: "wait", command: "WAIT" });
    expect((await run(enter)).ok).toBe(true);
    expect(offers().every(a => a.verb === "WAIT" || a.operation === "HARVEST")).toBe(true);
    await deny(move("down"));
    await deny(build);
    await deny({ request_id: "write", command: "MESSAGE", arguments: { text: "x" } });
    await deny({ request_id: "survey", command: "BUILD", arguments: { operation: "SURVEY_SITE", entity_id: "site.entry.up" } });
    expect((await run(enter, maker)).ok).toBe(true);
    const entity_id = buildObservation(w, maker).location!.entities.find(
      e => e.harvestable && e.stock_resource === "materials" && (e.stock_amount ?? 0) >= 6,
    )!.entity_id;
    expect((await run({ request_id: "get", command: "HARVEST", arguments: { entity_id, amount: 5 } }, maker)).ok).toBe(true);
    for (const operation of ["SURVEY_SITE", "EXTEND"]) {
      expect((await run({ request_id: operation, command: "BUILD", arguments: { operation, entity_id: "site.entry.up" } }, maker)).ok).toBe(true);
    }
    expect(offers().find(a => a.verb === "BUILD")).toMatchObject({
      available: false, operation: "BUILD_CONTRIBUTE", target_label: "annex gantry", requires: { storage: 1 },
    });
    await deny(build);
    const harvest = { request_id: "haul", command: "COMMIT", arguments: { operation: "HARVEST", amount: 1, entity_id } };
    for (const patch of [{ amount: 2 }, { amount: "1" }, { entity_id: "unknown" }, { line: "wait" }]) {
      await deny({ ...harvest, arguments: { ...harvest.arguments, ...patch } });
    }
    await deny({ ...harvest, command: "HARVEST" });
    expect((await run(harvest)).ok).toBe(true);
    w.annex!.surveyor_id = guest.player_id;
    await deny(build);
    w.annex!.surveyor_id = maker.player_id;
    const result = await run(build);
    expect(result.ok).toBe(true);
    expect(w.annex?.phase).toBe("open");
    const before = structuredClone({ w, settled });
    expect(await run(build)).toEqual(result);
    expect({ w, settled }).toEqual(before);
    await deny({ ...build, request_id: "again" });
    expect(offers().filter(a => a.verb === "MOVE").map(a => a.target_id)).toEqual(["up"]);
    await deny(move("down"));
    const returnEdge = w.rooms[w.entry_room_id + ".annex"].exits[0];
    returnEdge.to_room_id = "room.archive";
    await deny(move("up"));
    returnEdge.to_room_id = w.entry_room_id;
    for (const direction of ["up", "down"]) expect((await run(move(direction))).ok).toBe(true);
    expect((await run({ request_id: "wait", command: "WAIT", arguments: {} })).ok).toBe(true);
    expect((await run({ request_id: "leave", command: "LEAVE_WORLD" })).ok).toBe(true);
    expect(w.players[guest.player_id].entered).toBe(false);
    await deny({ ...harvest, request_id: "later" });
  });
});
