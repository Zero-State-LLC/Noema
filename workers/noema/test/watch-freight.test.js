import {expect, it} from "vitest";
import {freightPorch} from "../src/watch-freight.js";
import {roomPositions} from "../src/watch-room-blocking.js";

it.each([["storage","room.storage-district"],["transit","room.transit-ring"]])(
  "keeps %s loads on the outboard deck beyond the public aisle", (kind,room) => {
    const parts = freightPorch(kind);
    expect(parts.length).toBeLessThan(60);
    const [cx,,,span] = parts[0];
    const reserve = roomPositions([],[],room);
    const spots = Array.from({length:6},()=>reserve(null));
    for (const [x,y,z,w,h,d] of parts) {
      expect(Math.min(w,h,d)).toBeGreaterThan(0);
      expect(Math.abs(x-cx)+w/2).toBeLessThanOrEqual(span/2+0.001);
      expect(x-w/2).toBeGreaterThan(2.6);
      expect(x+w/2).toBeLessThan(7);
      if (y>0) expect(z-d/2).toBeGreaterThan(7);
      for (const [,pz] of spots) expect(z-d/2-pz).toBeGreaterThan(0.8);
    }
  });
it("leaves other district balconies unchanged",()=>{
  for(const kind of ["foundry","relay","vault","archive","civic","generator","outer","frontier"])
    expect(freightPorch(kind)).toEqual([]);
});

it("keeps the storage arrival between the rails and respects occupied spots", () => {
  const room = "room.storage-district";
  const place = roomPositions([],[],room);
  expect(place(null)).toEqual([0.2,0.8]);
  expect(place(null)).not.toEqual([0.2,0.8]);
  expect(roomPositions([], [{x:0.2,z:0.8}], room)(null)).not.toEqual([0.2,0.8]);
  expect(roomPositions([],[],room)({x:3,z:-1,serviceSpot:[3,0]})).toEqual([3,0]);
});

it("keeps idle residents clear of the Outer Works canopy without displacing service work", () => {
  const room = "room.outer-works";
  const place = roomPositions([], [], room);
  expect(place(null)).toEqual([1.4, 0.45]);
  expect(place(null)).not.toEqual([1.4, 0.45]);
  expect(roomPositions([], [{x:1.4,z:0.45}], room)(null)).not.toEqual([1.4, 0.45]);
  expect(roomPositions([], [], room)({x:3,z:-1,serviceSpot:[3,0]})).toEqual([3,0]);
});

it("reserves the Vault center away from the Up portal only when free", () => {
  const room = "room.infrastructure-vault";
  const place = roomPositions([], [], room);
  expect(place(null)).toEqual([0.1, 0.55]);
  expect(place(null)).not.toEqual([0.1, 0.55]);
  expect(roomPositions([], [{x:0,z:0}], room)(null)).not.toEqual([0.1, 0.55]);
});
