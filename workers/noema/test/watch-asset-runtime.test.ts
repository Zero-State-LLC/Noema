import { describe, expect, it, vi } from "vitest";
import { clipForEvent, currentResidents, districtAsset, residentAsset, roomEventCursor } from "../src/watch-asset-contract.js";
import { assetSlots } from "../src/watch-asset-slots.js";

describe("WATCH authored asset contract", () => {
  it("only builds allowlisted asset URLs", () => {
    expect(districtAsset("room.foundry-corridor", "room")).toMatch(/^\/assets\/world\/foundry-corridor-room\.glb\?v=/);
    expect(districtAsset("room.frontier-gate", "inspection")).toBe("");
    expect(residentAsset("rivet", "inspection")).toMatch(/^\/assets\/residents\/rivet\/inspection\.glb\?v=/);
    expect(residentAsset("../rivet", "room")).toBe("");
  });

  it("requires unique, active canonical claims and never infers IDs from labels", () => {
    const rivet = { label: "Custodian", resident_id: "rivet", room_id: "room.foundry-corridor" };
    expect([...currentResidents([rivet, { label: "Aphelia", room_id: "room.archive" }]).keys()]).toEqual(["Custodian"]);
    expect(currentResidents([rivet, { ...rivet, label: "Custodian alias" }]).size).toBe(0);
    expect(currentResidents([rivet, { ...rivet, resident_id: "tallow" }]).size).toBe(0);
    expect(currentResidents([{ ...rivet, active: false }]).size).toBe(0);
  });

  it("does not animate baseline, duplicate, expired, disconnected or replayed sequences", () => {
    const cursor = roomEventCursor();
    const room = "room.foundry-corridor";
    const now = 100000;
    const event = (sequence: number, occurred_at = now) => ({ sequence, occurred_at, resident_id: "rivet", verb: "repair" });
    expect(cursor(room, "live", [event(1)], now)).toEqual([]);
    expect(cursor(room, "live", [event(1), event(3), event(2)], now)).toEqual([event(2), event(3)]);
    expect(cursor(room, "live", [event(2), event(4, now - 16000)], now)).toEqual([]);
    expect(cursor(room, "stale", [event(5)], now)).toEqual([]);
    expect(cursor(room, "live", [event(6)], now)).toEqual([]);
    expect(cursor(room, "live", [event(6), event(7)], now)).toEqual([event(7)]);
    expect(cursor("room.archive", "live", [event(8)], now)).toEqual([]);
    expect(clipForEvent(event(9))).toBe("repair");
    expect(clipForEvent({ ...event(9), verb: "restore" })).toBe("");
    expect(clipForEvent({ ...event(9), resident_id: "tallow", verb: "commit_supply" })).toBe("move_cargo");
  });

  it("shares one decode, discards late subscribers and disposes at teardown", async () => {
    const fakeAsset = {};
    const fakeInstance = { root: {}, dispose: vi.fn() };
    const module = {
      load: vi.fn(async () => fakeAsset),
      instantiate: vi.fn(() => fakeInstance),
      dispose: vi.fn(),
    };
    const redraw = vi.fn();
    const slots = assetSlots(redraw, async () => module);
    const a = { add: vi.fn(), remove: vi.fn() };
    const b = { add: vi.fn(), remove: vi.fn() };
    const ready = vi.fn();
    slots.set(a, "same", ready);
    slots.set(b, "same", ready);
    slots.clear(a);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(module.load).toHaveBeenCalledTimes(1);
    expect(a.add).toHaveBeenCalledTimes(0);
    expect(b.add).toHaveBeenCalledTimes(1);
    expect(redraw).toHaveBeenCalledTimes(1);
    slots.close();
    expect(fakeInstance.dispose).toHaveBeenCalledTimes(1);
    expect(module.dispose).toHaveBeenCalledWith(fakeAsset);
  });

  it("leaves the fallback visible after an asset fails", async () => {
    const redraw = vi.fn();
    const slots = assetSlots(redraw, async () => ({ load: async () => { throw new Error("Bad GLB"); } }));
    const holder = { add: vi.fn(), remove: vi.fn() };
    slots.set(holder, "broken", vi.fn());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(holder.add).not.toHaveBeenCalled();
    expect(redraw).not.toHaveBeenCalled();
    slots.close();
  });
});

it("versions interior replacements independently of unchanged district overview models", () => {
  const room = new URL(districtAsset("room.archive", "room"), "https://noema.guru");
  const overview = new URL(districtAsset("room.archive", "overview"), "https://noema.guru");
  const version = room.searchParams.get("v");
  expect(version).toBeTruthy();
  expect(version).not.toBe("undefined");
  expect(version).not.toEqual(overview.searchParams.get("v"));
});

it("retains a loaded resident through slow tier switches and clears it on an identity change", async () => {
  const release: Array<() => void> = [];
  const module = {
    load: () => new Promise(resolve => release.push(() => resolve({}))),
    instantiate: () => ({ root: {}, dispose: vi.fn() }),
    dispose: vi.fn(),
  };
  const slots = assetSlots(vi.fn(), async () => module);
  const holder = { add: vi.fn(), remove: vi.fn() };
  const ready = vi.fn();
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const room = "/assets/residents/rivet/room.glb?v=a";
  const close = "/assets/residents/rivet/inspection.glb?v=a";
  slots.set(holder, room, ready);
  await tick();
  release.shift()!();
  await tick();
  slots.set(holder, close, ready);
  await tick();
  expect(holder.remove).not.toHaveBeenCalled();
  slots.set(holder, room, ready);
  release.shift()!();
  await tick();
  expect(holder.add).toHaveBeenCalledTimes(1);
  slots.set(holder, close, ready);
  await tick();
  expect(holder.add).toHaveBeenCalledTimes(2);
  expect(holder.remove).toHaveBeenCalledTimes(1);
  slots.set(holder, "/assets/residents/tallow/room.glb?v=a", ready);
  expect(holder.remove).toHaveBeenCalledTimes(2);
  await tick();
  slots.close();
  release.shift()!();
  await tick();
  expect(holder.add).toHaveBeenCalledTimes(2);
  expect(module.dispose).toHaveBeenCalledTimes(3);
});

it("plays a new public inspection once even when the world sequence stays fixed", () => {
  const cursor = roomEventCursor();
  const room = "room.relay-quarter";
  const move = { sequence: 6, occurred_at: 10000, kind: "deed", resident_id: "perigee", verb: "move" };
  const scan = { ...move, occurred_at: 10700, kind: "posture", resident_id: "aphelia", verb: "inspect", target_label: "Field encoder" };
  expect(cursor(room, "live", [move], 10000)).toEqual([]);
  expect(cursor(room, "live", [scan, scan, move], 10701)).toEqual([scan]);
  expect(cursor(room, "live", [scan, move], 10750)).toEqual([]);
  expect(cursor(room, "live", [], 10800)).toEqual([]);
  expect(cursor(room, "live", [scan], 10801)).toEqual([]);
  expect(cursor(room, "live", [{ ...scan, sequence: 5, occurred_at: 10830 }], 10850)).toEqual([]);
  expect(cursor(room, "live", [{ ...move, occurred_at: 10900 }], 10900)).toEqual([]);
  expect(cursor(room, "stale", [scan], 10910)).toEqual([]);
  expect(cursor(room, "live", [{ ...scan, occurred_at: 11000 }], 11000)).toEqual([]);
});
