// Vellum's face and cloak share one atlas. Isolate the recess in bind space
// before skinning so that the bounce follows the head on both resident tiers.
export function hoodBounce(mesh, active) {
  if (!mesh.material?.isMeshStandardMaterial) return null;
  const material = mesh.material.clone();
  mesh.material = material;
  material.customProgramCacheKey = () => "vellum-hood-v1";
  material.onBeforeCompile = shader => {
    shader.uniforms.visorFill = { get value() { return active() ? 1 : 0; } };
    shader.vertexShader = "varying vec3 visorPoint;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nvisorPoint = position;");
    shader.fragmentShader = "uniform float visorFill;\nvarying vec3 visorPoint;\n" + shader.fragmentShader.replace(
      "#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      vec3 inset = (visorPoint - vec3(0.0, 1.727, 0.16)) / vec3(0.107, 0.087, 0.064);
      float mask = 1.0 - smoothstep(0.48, 1.0, length(inset));
      totalEmissiveRadiance += visorFill * mask * sqrt(diffuseColor.rgb) * vec3(0.55, 0.38, 0.27);`);
  };
  return material;
}
