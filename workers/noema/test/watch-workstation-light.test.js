import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { workstationLight } from "../src/watch-workstation-light.js";

it.each([
  ["generator","generator-hall","controls"],
  ["relay","relay-quarter","console:3.85"],
  ["transit","transit-ring","transit:1"],
  ["civic","civic-exchange","merchant counter 1"],
  ["storage","storage-district","dispatch"],
  ["outer","outer-works","survey"],
  ["frontier","frontier-gate","boundary"],
])("keeps %s task lighting above the exported workstation", (kind, room, name) => {
  const glb = readFileSync(new URL("../public/assets/world/" + room + "-room.glb", import.meta.url));
  const { nodes } = JSON.parse(glb.subarray(20,20 + glb.readUInt32LE(12)).toString());
  const [x,y,z] = nodes.find(n => n.name === "workstation:" + name).translation;
  const { task, bounce, fill, sun } = workstationLight(kind);
  expect(Math.hypot(task[0] - 1.31*x, task[2] - 1.39*z)).toBeLessThan(1);
  expect(task[1]).toBeGreaterThan(y);
  expect(sun).toBeGreaterThan(1);
  for (const [px,py,pz,power] of [task,bounce,fill]) {
    expect(Math.abs(px)).toBeLessThan(8);
    expect(Math.abs(pz)).toBeLessThan(7);
    expect(py).toBeGreaterThan(2);
    expect(power).toBeGreaterThan(0);
  }
});

it("preserves the furnace and subterranean lighting setups", () => {
  for (const kind of ["foundry","vault","archive","unknown"]) expect(workstationLight(kind)).toBeNull();
});
