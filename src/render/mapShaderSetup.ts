import { Shader, UniformGroup, type GlProgram, type TextureSource } from 'pixi.js';

/** Initial bindings before a world and its textures are ready. */
export function createMapShader(
  glProgram: GlProgram,
  blank: TextureSource,
  atlas: TextureSource,
  cam: Float32Array,
  view: Float32Array,
  worldSize: Float32Array,
): { shader: Shader; uniforms: UniformGroup } {
  const uniforms = new UniformGroup({
    uCam: { value: cam, type: 'vec4<f32>' },
    uView: { value: view, type: 'vec2<f32>' },
    uWorldSize: { value: worldSize, type: 'vec2<f32>' },
    uHovered: { value: -1, type: 'f32' },
    uFill: { value: 0, type: 'f32' },
    uProvDataW: { value: 1, type: 'f32' },
    uFogOn: { value: 0, type: 'f32' },
    uAtlasInk: { value: 0, type: 'f32' },
    uWinter: { value: 0, type: 'f32' },
  });
  const shader = new Shader({
    glProgram,
    resources: {
      mapUniforms: uniforms,
      uTerrain: blank,
      uHeight: blank,
      uSurface: blank,
      uBiomeColor: blank,
      uSeaDepth: blank,
      uProvince: blank,
      uProvinceSea: blank,
      uPalette: blank,
      uAtlas: atlas,
      uProvData: blank,
      uProvState: blank,
      uFogField: blank,
      uOwnerColours: blank,
      uOwnerWar: blank,
    },
  });
  return { shader, uniforms };
}
