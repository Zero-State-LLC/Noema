import { expect, it } from "vitest";
import { MeshStandardMaterial, ShaderLib, Texture } from "three";
import { hoodBounce } from "../src/watch-hood-bounce.js";

it("keeps the cached material and atlas intact across Follow changes", () => {
  const source = new MeshStandardMaterial({ map: new Texture() });
  const mesh = { material: source };
  let following = false;
  const isolated = hoodBounce(mesh, () => following);
  expect(isolated).toBe(mesh.material);
  expect(isolated).not.toBe(source);
  expect(isolated.map).toBe(source.map);
  expect(isolated.customProgramCacheKey()).not.toBe(source.customProgramCacheKey());
  const shader = { ...ShaderLib.standard, uniforms: {} };
  isolated.onBeforeCompile(shader);
  expect(shader.vertexShader).toContain("visorPoint = position;");
  expect(shader.fragmentShader).toContain("totalEmissiveRadiance += visorFill");
  expect(shader.uniforms.visorFill.value).toBe(0);
  following = true;
  expect(shader.uniforms.visorFill.value).toBe(1);
  following = false;
  expect(shader.uniforms.visorFill.value).toBe(0);
  let freed = false;
  source.addEventListener("dispose", () => { freed = true; });
  source.map.addEventListener("dispose", () => { freed = true; });
  isolated.dispose();
  expect(freed).toBe(false);
  source.map.dispose();
  source.dispose();
});

it("leaves unsupported material types unchanged", () => {
  const mat = {};
  const mesh = { material: mat };
  expect(hoodBounce(mesh, () => true)).toBeNull();
  expect(mesh.material).toBe(mat);
});
