import { expect, it } from "vitest";
import { storageTransfer } from "../src/watch-storage-transfer.js";

it("keeps stock transfer fittings below ankle height and outside the north and dispatch aisles", () => {
  const parts = storageTransfer();
  expect(parts.length).toBeLessThan(64);
  for (const [x, y, z, w, h, d] of parts) {
    expect(y + h/2).toBeLessThan(0.024);
    expect(Math.abs(x) - w/2).toBeGreaterThan(2.2);
    expect(z + d/2).toBeLessThan(3.9);
    expect(Math.min(w,h,d)).toBeGreaterThan(0);
  }
});

it("joins the staggered stock pads to the two full-size GLB hoist anchors without a gap", () => {
  const parts = storageTransfer();
  function covered(x,z) {
    return parts.some(([cx,,cz,w,,d]) => Math.abs(x-cx) <= w/2 + 0.001 && Math.abs(z-cz) <= d/2 + 0.001);
  }
  for (const [x, z, stock] of [[-3.0038, 1.7236, -5.24], [3.0038, 3.2248, 5.24]]) {
    expect(covered(x,-1.4525)).toBe(true);
    for (const offset of [-0.41, 0.41]) {
      for (let j=0; j<=100; j++) {
        const t=j/100;
        expect(covered(x+offset, -1.4525*(1-t) + z*t)).toBe(true);
        expect(covered(x*(1-t)+stock*t, z+offset)).toBe(true);
      }
    }
  }
});
