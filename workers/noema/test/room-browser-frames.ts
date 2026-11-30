/** Local browser data only. No product client and no provider dispatch. */
import { fixtureWorld, harness } from "./agent-http-do-fixture";
import type { CommandResult } from "../src/types";

export async function authenticatedRoomFrames() {
  const frames: Array<{ id: string; text: string; legal: string[] }> = [];
  for (const reverse of [false, true]) {
    const world = fixtureWorld();
    world.rooms["room.a"].entities.push({ entity_id: "entity.amber", label: "Amber", entity_type: "SITE", condition: 60 });
    world.rooms["room.a"].board = [{ text: "A public plate remains.", cycle: 0 }];
    if (reverse) world.rooms["room.a"].entities.reverse();
    const h = harness(world);
    const token = (await h.agent()).access_token;
    for (const command of ["ENTER_WORLD", "LOOK", "WAIT", "MOVE"]) {
      const response = await h.command(token, command, command === "MOVE" ? { direction: "east" } : {});
      const result = await response.json() as CommandResult;
      if (response.status !== 200 || !result.ok || !result.observation?.play_text) throw new Error(`No authorized ${command} frame`);
      if (command === "ENTER_WORLD") continue;
      frames.push({ id: `${command.toLowerCase()}-${Number(reverse)}`, text: result.observation.play_text,
        legal: (result.observation.affordances || []).filter(a => a.available !== false && a.cmd?.trim()).map(a => a.cmd!.trim()) });
    }
  }
  return frames;
}
