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

it.each([0.75, 0.81])("holds the end pose until idle takes over after a %s second step", step => {
  const clip = (name, from, to) => new AnimationClip(name, 1, [
    new NumberKeyframeTrack(".position[x]", [0, 1], [from, to]),
  ]);
  const visual = instantiate({ scene: new Group(), animations: [
    clip("idle", 2, 2), clip("repair", 3, 4),
  ] });
  visual.play("idle");
  visual.update(0);
  for (let cycle = 0; cycle < 2; cycle++) {
    visual.play("repair", true);
    visual.update(0.25);
    // The room requests idle before each mixer tick, including the last one.
    expect(visual.play("idle")).toBeUndefined();
    visual.update(step);
    expect(visual.root.position.x).toBeCloseTo(4);
    expect(visual.play("idle")).toBe(1);
    visual.update(0);
    expect(visual.root.position.x).toBeCloseTo(2);
  }
  visual.dispose();
});
