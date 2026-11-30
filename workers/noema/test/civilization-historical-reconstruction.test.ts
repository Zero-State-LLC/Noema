/** Test-only historical qualification. Real Gateway, DO, authorization and reducers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintControllerToken } from "../src/auth";
import { enrichEntity } from "../src/actions";
import type { CommandResult } from "../src/types";
import { fixtureWorld, harness } from "./agent-http-do-fixture";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network forbidden"); })));
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); }
});

function historicalWorld() {
  const w = fixtureWorld();
  // Finite initial history, not a fabricated successful command or mid-scenario repair.
  // A retained DESTROYED archive and an operating present-day relay disagree.
  w.rooms["room.a"].entities = [
    enrichEntity({ entity_id: "entity.relay", label: "relay", entity_type: "INFRASTRUCTURE", condition: 80 }),
    enrichEntity({ entity_id: "entity.ledger", label: "ledger", entity_type: "ARTIFACT",
      archive_subject_entity_id: "entity.relay", archive_claim: "DESTROYED" }),
  ];
  return w;
}

async function scene() {
  const h = harness(historicalWorld());
  const author = (await h.agent()).access_token;
  const outsider = (await mintControllerToken(h.env, {
    handle: "Historian outsider", controllerType: "agent", playerId: "player.historical-outsider",
  })).access_token;
  async function invoke(token: string, command: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
    const response = await h.command(token, command, args, extra);
    expect(response.status).toBe(200);
    return await response.json() as CommandResult;
  }
  async function act(command: string, args: Record<string, unknown> = {}, token = author, extra: Record<string, unknown> = {}) {
    const body = await invoke(token, command, args, extra);
    expect(body, `${command} ${JSON.stringify(args)}`).toMatchObject({ ok: true });
    return body;
  }
  await act("ENTER_WORLD");
  await act("ENTER_WORLD", {}, outsider);
  // Normalize empty discovery via actual reads before refusal baselines.
  await act("LOOK");
  await act("LOOK", {}, outsider);
  const records = async () => (await h.persistedWorld())!.reconstructions || {};
  async function evidence() {
    await act("INSPECT", { target_id: "entity.ledger" });
    await act("INSPECT", { target_id: "entity.relay" });
  }
  async function offer(operation: string, id?: string) {
    // Recovery is an accepted in-world action, never a budget patch.
    await act("WAIT");
    await act("WAIT");
    const looked = await act("LOOK");
    const hit = looked.observation?.affordances?.find(a => a.operation === operation &&
      (!id || a.reconstruction_id === id || a.subject_ref === id));
    expect(hit, `discoverable ${operation}`).toMatchObject({ available: true });
    return hit!;
  }
  return { h, author, outsider, invoke, act, records, evidence, offer };
}

async function protectedProjection(s: Awaited<ReturnType<typeof scene>>) {
  const w = (await s.h.persistedWorld())!;
  return { rooms: w.rooms, reconstructions: w.reconstructions || {}, evidence_fragments: w.evidence_fragments,
    players: Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id,
      { room_id: p.room_id, budgets: p.budgets, discovery: p.discovery }])) };
}

describe("civilization historical reconstruction through actual HTTP runtime", () => {
  it("discovers conflicting evidence, records privately, publishes and supersedes with restart/replay", async () => {
    const s = await scene();
    const initial = await s.act("LOOK");
    expect(initial.observation?.affordances?.some(a => a.operation === "RECONSTRUCT")).toBe(false);
    await s.evidence();
    const discovered = (await s.h.persistedWorld())!.players["player.boundary"].discovery;
    expect(discovered).toMatchObject({ archives: { "entity.relay": "DESTROYED" }, inspects: { "entity.relay": "OPERATING" } });
    const create = await s.offer("RECONSTRUCT", "entity.relay");
    expect(create.evidence).toEqual(["LIVE_INSPECT", "ARCHIVE_CLAIM"]);
    const claim = "PRIVATE_HISTORICAL_ACCOUNT: archive destruction conflicts with an operating relay.";
    const created = await s.act("COMMIT", { operation: create.operation, subject_ref: create.subject_ref,
      claim, evidence: create.evidence, visibility: create.visibility }, s.author, { idempotency_key: "historical.create" });
    const [id] = Object.keys(await s.records());
    const original = (await s.records())[id];
    expect(original).toMatchObject({ claim, status: "RECORDED", epistemic: "CONTESTED", visibility: "PRIVATE" });
    expect(original.evidence_refs).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "LIVE_INSPECT", subject_ref: "entity.relay", label: "OPERATING" }),
      expect.objectContaining({ kind: "ARCHIVE_CLAIM", subject_ref: "entity.relay", label: "DESTROYED" }),
    ]));
    expect(created.events?.filter(e => e.event_type === "ENTITY_CREATE")).toHaveLength(1);
    const other = await s.act("LOOK", {}, s.outsider);
    expect(JSON.stringify(other.observation)).not.toContain(claim);
    expect(other.observation?.affordances?.some(a => a.reconstruction_id === id)).toBe(false);
    s.h.restart();
    const beforeReplay = await protectedProjection(s);
    const replay = await s.act("COMMIT", { operation: create.operation, subject_ref: create.subject_ref,
      claim, evidence: create.evidence, visibility: create.visibility }, s.author, { idempotency_key: "historical.create" });
    expect(replay.events).toEqual(created.events);
    expect(await protectedProjection(s)).toEqual(beforeReplay);
    for (const path of ["/v1/watch/map", "/v1/watch/live"]) {
      const response = await s.h.hit(`${path}?include_private=true&player_id=player.boundary`);
      expect(response.status).toBe(200);
      const serialized = JSON.stringify(await response.json());
      expect(serialized).not.toContain(claim);
      expect(serialized).not.toContain(id);
    }
    const publish = await s.offer("RECONSTRUCT_PUBLISH", id);
    await s.act("COMMIT", { operation: publish.operation, reconstruction_id: publish.reconstruction_id,
      visibility: publish.visibility }, s.author, { idempotency_key: "historical.publish" });
    expect((await s.records())[id]).toEqual({ ...original, visibility: "PUBLIC" });
    s.h.restart();
    const published = await protectedProjection(s);
    await s.act("COMMIT", { operation: publish.operation, reconstruction_id: publish.reconstruction_id,
      visibility: publish.visibility }, s.author, { idempotency_key: "historical.publish" });
    expect(await protectedProjection(s)).toEqual(published);
    const revise = await s.offer("RECONSTRUCT_SUPERSEDE", id);
    const revision = await s.act("COMMIT", { operation: revise.operation, reconstruction_id: revise.reconstruction_id,
      claim: revise.claim, evidence: revise.evidence }, s.author, { idempotency_key: "historical.revise" });
    const records = await s.records();
    expect(Object.keys(records)).toHaveLength(2);
    const replacement = Object.values(records).find(r => r.reconstruction_id !== id)!;
    expect(records[id]).toEqual({ ...original, visibility: "PUBLIC", status: "SUPERSEDED" });
    expect(replacement).toMatchObject({ supersedes_reconstruction_id: id, status: "RECORDED",
      epistemic: "CONTESTED", claim: revise.claim, subject_ref: original.subject_ref });
    expect(revision.events?.filter(e => ["ENTITY_CREATE", "ENTITY_UPDATE"].includes(e.event_type)).map(e => e.event_type))
      .toEqual(["ENTITY_CREATE", "ENTITY_UPDATE"]);
    s.h.restart();
    const after = await protectedProjection(s);
    await s.act("COMMIT", { operation: revise.operation, reconstruction_id: revise.reconstruction_id,
      claim: revise.claim, evidence: revise.evidence }, s.author, { idempotency_key: "historical.revise" });
    expect(await protectedProjection(s)).toEqual(after);
    expect((await s.h.persistedWorld())!.rooms["room.a"].entities.find(e => e.entity_id === "entity.relay")!.condition).toBe(80);
    expect(s.h.calls.some(c => c.path === "/command")).toBe(true);
    expect(s.h.writes.some(w => w.key === "world")).toBe(true);
  });

  it.each(["unaccessed", "invented-kind", "foreign-publish", "foreign-supersede", "institutional", "unknown"] as const)(
    "rejects %s without changing records, evidence, rooms or budgets", async failure => {
      const s = await scene();
      let args: Record<string, unknown> = { operation: "RECONSTRUCT", subject_ref: "entity.relay",
        claim: "Unentitled account", evidence: ["LIVE_INSPECT"] };
      let token = s.author;
      if (failure !== "unaccessed") {
        await s.evidence();
        const create = await s.offer("RECONSTRUCT", "entity.relay");
        await s.act("COMMIT", { operation: create.operation, subject_ref: create.subject_ref,
          claim: create.claim, evidence: create.evidence, visibility: create.visibility });
        const [id] = Object.keys(await s.records());
        if (failure === "invented-kind") args.evidence = ["OMNISCIENT_HISTORY"];
        if (failure === "foreign-publish" || failure === "foreign-supersede") {
          token = s.outsider;
          args = { operation: failure === "foreign-publish" ? "RECONSTRUCT_PUBLISH" : "RECONSTRUCT_SUPERSEDE",
            reconstruction_id: id, visibility: "PUBLIC", claim: "Foreign revision" };
        }
        if (failure === "institutional") args = { operation: "RECONSTRUCT_PUBLISH", reconstruction_id: id,
          visibility: "INSTITUTIONAL", org_id: "org.nonexistent" };
        if (failure === "unknown") args = { operation: "RECONSTRUCT_SUPERSEDE",
          reconstruction_id: "recon.absent", claim: "Unknown revision" };
      }
      const before = await protectedProjection(s);
      const result = await s.invoke(token, "COMMIT", args);
      expect(result).toMatchObject({ ok: false, error: { code: failure === "unknown" ? "NOT_FOUND" : "FORBIDDEN" } });
      expect(result.events || []).toEqual([]);
      expect(await protectedProjection(s)).toEqual(before);
    });
});
