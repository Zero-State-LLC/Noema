import { expect, it } from "vitest";
import { AnimationClip, Group, NumberKeyframeTrack } from "three";
import { instantiate } from "../src/watch-gltf-client.js";

it("samples authored poses immediately on load and reset, and blends live transitions", () => {
  const clip = (name, x) => new AnimationClip(name, 1, [
    new NumberKeyframeTrack(".position[x]", [0, 1], [x, x]),
  ]);
  const visual = instantiate({ scene: new Group(), animations: [clip("idle", 2), clip("walk", 4)] });
  visual.play("idle");
  visual.update(0);
  expect(visual.root.position.x).toBe(2);
  visual.play("walk");
  visual.update(0.09);
  expect(visual.root.position.x).toBeCloseTo(3);
  visual.reset();
  visual.play("idle");
  visual.update(0);
  expect(visual.root.position.x).toBe(2);
  visual.dispose();
});
