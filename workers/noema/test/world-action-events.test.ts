import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { describe, expect, it } from "vitest";
import type { UnsettledEvent } from "../src/world-actions";

const root = fileURLToPath(new URL("../", import.meta.url));
const principal = { player_id: "player.a", controller_id: "ctrl.a", session_id: "session.a" };
function world() {
  return { world_id: "test.hosted-canonical.events", cycle: 8, sequence: 3, unsettled: [] as UnsettledEvent[] };
}

describe("per-command events", () => {
  it.each([
    [false, false, false],
    [false, true, true],
    [true, false, true],
    [true, true, true],
  ])("acknowledgement %s then %s gives settled=%s", async (first, next, expected) => {
    const { commandEvents } = await import("../src/world-actions/events");
    const w = world();
    const batch = commandEvents(w, principal, async ev => ev.sequence === 4 ? first : next);
    expect(batch.settled).toBe(false);
    const a = batch.pushEvent("ENTITY_UPDATE", { v: 1 });
    const b = batch.pushEvent("ENTITY_UPDATE", { v: 2 });
    expect(await batch.settleEv(a)).toBe(first);
    expect(batch.settled).toBe(first);
    expect(await batch.settleEv(b)).toBe(next);
    expect(batch.settled).toBe(expected);
    expect(w.unsettled).toEqual([a, b].filter((_, i) => !(i ? next : first))
      .map(ev => ({ ...ev, ...principal, cycle: 8 })));
    expect(batch.events).toEqual([a, b]);
  });

  it("keeps the first failed event once, including across commands", async () => {
    const { commandEvents } = await import("../src/world-actions/events");
    const w = world();
    const batch = commandEvents(w, principal, async () => false);
    const event = batch.pushEvent("ENTITY_UPDATE", { v: 1 });
    await batch.settleEv(event);
    w.cycle++;
    const retry = commandEvents(w, principal, async () => false);
    await retry.settleEv(event);
    expect(w.unsettled).toEqual([{ ...event, ...principal, cycle: 8 }]);
  });

  it.each(["WAIT", "LOOK", "INSPECT", "OBSERVATION_GENERATED"])(
    "%s normally observes but can explicitly advance the ledger", async type => {
      const { commandEvents } = await import("../src/world-actions/events");
      const w = world();
      const batch = commandEvents(w, principal, async () => true);
      const observation = batch.pushEvent(type, {});
      expect(observation.sequence).toBe(3);
      expect(observation.event_id).toMatch(/^evt\.obs\./);
      const committed = batch.pushEvent(type, {}, { ledger: true });
      expect(committed.sequence).toBe(4);
      expect(committed.event_id).toBe("evt.tw.events.000004");
      expect(batch.pushEvent("ENTITY_UPDATE", {}, { ledger: false }).sequence).toBe(4);
      expect(w.sequence).toBe(4);
    },
  );
});

it("applies the persisted ID and office projection checks across receipt sources", async () => {
  const { worldActionSources } = await import("../scripts/world-action-sources.mjs");
  const files = await worldActionSources(root);
  expect(files).toContain("src/world-actions.ts");
  expect(files).toContain("src/world-actions/observation.ts");
  expect(files).toContain("src/world-actions/events.ts");
  for (const file of files) {
    const source = await readFile(join(root, file), "utf8");
    expect(source, file).not.toMatch(/Math\.random\(\)/);
    expect(source, file).not.toContain("office_precedence: (o.office_precedence");
    expect(source, file).not.toContain("precedence_lines:");
  }
});

it("keeps the price and parsing modules free of display-only history", async () => {
  const { worldActionSources } = await import("../scripts/world-action-sources.mjs");
  const files = (await worldActionSources(root)).filter(name => name.startsWith("src/actions"));
  expect(files).toContain("src/actions.ts");
  expect(files).toContain("src/actions/model.ts");
  for (const file of files) {
    const source = await readFile(join(root, file), "utf8");
    expect(source, file).not.toContain("lore_attractors");
    expect(source, file).not.toContain("path_dependence");
  }
});

it("keeps all Controller contract templates discoverable in actions.ts", async () => {
  const { worldActionSources } = await import("../scripts/world-action-sources.mjs");
  const files = (await worldActionSources(root)).filter(name => name.startsWith("src/actions/"));
  expect(files).toContain("src/actions/structured.ts");
  for (const file of files) {
    expect(await readFile(join(root, file), "utf8"), file).not.toMatch(/cmd:\s*\x60/);
  }
});
