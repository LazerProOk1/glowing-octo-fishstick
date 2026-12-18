// Alternate cartographic treatment. All marks use world coordinates: panning moves the sheet,
// not the ink. No new textures, time uniform, state queries or terrain reads.
export const ATLAS_GLSL = /* glsl */ `
uniform float uAtlasInk;

// Continuous contour near one of the true elevation levels. Anti-alias in screen pixels and
// suppress contours whose levels have become closer than three pixels.
float etchedContour(float height, float dh) {
  float level = height * 23.0;
  float width = dh * 23.0;
  float dist = abs(fract(level + 0.5) - 0.5);
  return (1.0 - smoothstep(0.20 * width, max(1e-5, 1.15 * width), dist))
       * (1.0 - smoothstep(0.19, 0.32, width));
}

// Registration crosses signify blank, unsurveyed paper. Their position has no relation to the
// biome, altitude, river or owner below the fog. Stay sparse across the full zoom range.
vec3 blankAtlas(vec2 p, float zoom, float paper) {
  vec2 q = abs(fract(p / 24.0 + 0.5) - 0.5) * 24.0 * zoom;
  float shortArm = 1.0 - smoothstep(0.28, 1.0, min(q.x, q.y));
  float longArm = 1.0 - smoothstep(2.2, 3.2, max(q.x, q.y));
  float mark = shortArm * longArm * smoothstep(0.95, 2.4, zoom);
  return vec3(0.267, 0.248, 0.216) * (1.0 + paper * 0.42) + vec3(0.085, 0.076, 0.064) * mark;
}
`;
