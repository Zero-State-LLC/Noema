import { expect, it } from "vitest";
// @ts-expect-error Three is packaged as a JavaScript dependency in the browser.
import { Group, Raycaster } from "three";
import { dressFrontierRoad, frontierLane } from "../src/watch-frontier-road.js";

const north = ["room.transit-ring","room.outer-works"].map(to_room_id => ({direction:"north", to_room_id}));

it("extends the two north arch centres behind the authored gate without crossing", () => {
  const route = (lane: number, d: number) => frontierLane(north[lane].to_room_id, d)!;
  expect(route(0,0)[0]).toBeCloseTo(-1.8602);
  expect(route(1,0)[0]).toBeCloseTo(1.8602);
  for (let i=0; i<=48; i++) {
    const [x,y,z] = route(0,i*.75);
    expect(route(1,i*.75)[0] - x).toBeGreaterThan(3.7);
    expect(z).toBeCloseTo(-6.5747-i*.75);
    expect(y).toBeLessThan(0);
  }
});

it("draws only advertised approaches and never adds selection targets", () => {
  const group = new Group();
  dressFrontierRoad(group, [{direction:"south",to_room_id:"room.transit-ring"},
    {direction:"north",to_room_id:"room.unknown"}]);
  expect(group.children).toHaveLength(0);
  dressFrontierRoad(group, [...north,...north]);
  expect(group.children).toHaveLength(1);
  const mesh = group.children[0];
  const hits: unknown[] = [];
  mesh.raycast(new Raycaster(), hits);
  expect(hits).toEqual([]);
  expect(mesh.userData).toEqual({});
  const {position,normal,color} = mesh.geometry.attributes;
  expect(position.count/3).toBeLessThan(8000);
  expect(color.count).toEqual(position.count);
  for (const attr of [position,normal,color]) expect(attr.array.every(Number.isFinite)).toBe(true);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it.each(north)("keeps the $to_room_id approach under its own arch and below the resident marker", exit => {
  const group = new Group();
  dressFrontierRoad(group, [exit, exit]);
  const mesh = group.children[0];
  const positions = mesh.geometry.attributes.position;
  const center = frontierLane(exit.to_room_id, 0)![0];
  const deck = [];
  for (let i = 0; i < positions.count; i++) {
    if (positions.getZ(i) <= -6.57) continue;
    deck.push(positions.getZ(i));
    expect(Math.abs(positions.getX(i) - center)).toBeLessThan(.9);
    expect(positions.getY(i)).toBeGreaterThan(0);
    expect(positions.getY(i)).toBeLessThan(.065);
  }
  expect(Math.min(...deck)).toBeCloseTo(-5.7);
  expect(Math.max(...deck)).toBeGreaterThan(2);
  mesh.geometry.dispose();
  mesh.material.dispose();
});
