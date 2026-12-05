import { expect, it } from "vitest";
import { canyonRidge, dispatchApron, rimHeight, serviceGalleries } from "../src/watch-room-foundations.js";

it("keeps the service arcade below the walkable floor and outside every room", () => {
  for (const kind of ["vault","archive","storage","relay","generator","foundry","outer","frontier","transit","civic"]) {
    const {stone, lamps} = serviceGalleries(kind);
    expect(lamps.length).toBeGreaterThan(0);
    expect(stone.length + lamps.length).toBeLessThan(450);
    for (const [x,y,z,w,h,d] of [...stone,...lamps]) {
      expect(y+h/2).toBeLessThan(-0.3);
      expect(Math.abs(x)-w/2 >= 7.9 || Math.abs(z)-d/2 >= 6.9).toBe(true);
    }
  }
});

it("opens the shaft wall on the camera side through a full orbit", () => {
  for (let i=0; i<360; i++) {
    const a=i*Math.PI/180;
    const x=Math.cos(a), z=Math.sin(a);
    expect(rimHeight(18*x,18*z,x,z,8)).toBe(-1);
    expect(rimHeight(-18*x,-18*z,x,z,8)).toBe(8);
  }
  expect(rimHeight(20,0,0,0,8)).toBe(-1);
});

it("keeps the storage dispatch apron enclosed beyond both markers", () => {
  const edge = 6.81, span = 2.6;
  const parts = dispatchApron(edge, span, 1, 2, 3);
  const lip = parts.find(([,y,,,h]) => y < 0 && h > 0.25);
  expect(lip[1] + lip[4]/2).toBeLessThan(0);
  const back = lip[2] + (lip[5]-0.1)/2;
  for (const [x,y,z,w,h,d] of parts) {
    if (y+h/2 > 0 && Math.abs(x)-w/2 < 2.4) expect(z-d/2).toBeGreaterThan(edge+1);
  }
  for (const height of [0.32,0.68]) {
    expect(parts.some(([x,y,z,w]) => !x && y===height && Math.abs(z-back)<1e-6 && w===2*span)).toBe(true);
    for (const sign of [-1,1]) {
      expect(parts.some(([x,y,z,,,d]) => x===sign*span && y===height &&
        Math.abs(z-d/2-edge)<1e-6 && Math.abs(z+d/2-back)<1e-6)).toBe(true);
      expect(parts.some(([x,y,z]) => x===sign*span && y>0.7 && Math.abs(z-back)<1e-6)).toBe(true);
    }
  }
});

it("keeps distinct canyon profiles outside the floor and below a reverse camera", () => {
  const profiles = new Set();
  for (const kind of ["storage","relay","generator","foundry","outer","transit","civic"]) {
    const heights = [];
    for (let i = 0; i < 64; i++) {
      const {x,z,width,h,top} = canyonRidge(kind,i);
      expect(Math.hypot(x,z) - width * 0.5).toBeGreaterThan(10.7);
      expect(rimHeight(x,z,x,z,top) - h * 0.68 + h * 0.67).toBeLessThan(0);
      heights.push(top);
    }
    expect(canyonRidge(kind,64)).toBeNull();
    profiles.add(heights.join(","));
  }
  expect(profiles.size).toBe(7);
  for (const kind of ["archive","vault","frontier"]) expect(canyonRidge(kind,0)).toBeNull();
});
