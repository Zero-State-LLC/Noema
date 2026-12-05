import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { expect, it } from "vitest";
import { chamberMapRooms } from "../src/chamber-map-graph";
import { districtAsset, residentAsset, residentIds } from "../src/watch-asset-contract.js";

interface Node {
  name?: string;
  translation?: number[];
  extras?: { semantic?: string; direction?: string; targetRoomId?: string; cutaway?: boolean };
}

function model(url: string): { nodes: Node[]; animations?: { name: string }[] } {
  const bytes = readFileSync(new URL("../public" + url.split("?")[0], import.meta.url));
  expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  return JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
}

for (const room of Object.values(chamberMapRooms())) {
  it("matches every public route to a unique authored doorway in " + room.room_id, () => {
    const { nodes } = model(districtAsset(room.room_id, "room"));
    const gates = nodes.filter(n => n.extras?.semantic === "public exit");
    expect(gates).toHaveLength(room.exits.length);
    const positions = new Set<string>();
    for (const exit of room.exits) {
      const matches = gates.filter(n => n.extras?.direction === exit.direction &&
        n.extras?.targetRoomId === exit.to_room_id);
      expect(matches).toHaveLength(1);
      const xyz = matches[0].translation!;
      expect(xyz).toHaveLength(3);
      expect(xyz.every(Number.isFinite)).toBe(true);
      positions.add(xyz.join(","));
    }
    expect(positions.size).toBe(room.exits.length);
  });
}

it("retains the two independently removable Foundry obstructions", () => {
  const { nodes } = model(districtAsset("room.foundry-corridor", "room"));
  expect(nodes.filter(n => n.extras?.cutaway).map(n => n.name).sort())
    .toEqual(["cutaway_dynamo_pipe", "cutaway_east_post"]);
});

it("ships the first idle pose for all resident detail tiers", () => {
  for (const id of residentIds) for (const tier of ["overview", "room", "inspection"]) {
    const { animations } = model(residentAsset(id, tier));
    expect(animations?.map(a => a.name.toLowerCase())).toContain("idle");
  }
});
