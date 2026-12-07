// Political layer GLSL (foreign tribes), injected into MAP_FRAGMENT after FOG_STATE_GLSL, FOG_GLSL
// and SOFT_GLSL (needs provState, uFogOn and Side). Owner index = A of the province state
// (provinceState.ts): 0 none, 1 player (drawn by the own-land ribbon and ink line), 2..255 tribe.
export const OWNER_GLSL = /* glsl */ `
uniform sampler2D uOwnerColours; // 256x1 RGBA8: rgb colour of owner index x (MapView.setOwnerColours)

uniform sampler2D uOwnerWar;     // 256x1 RGBA8: R = 1 for owners at war with the player (MapView.setWarOwners)

const float OWNER_WASH = 0.4;    // share of the tribe colour over the land (muted political map)
const float OWNER_LINE_A = 0.9;  // opacity of the owner border
const float OWNER_INK = 0.4;     // border tone: the tribe colour darkened
const vec3 WAR_INK = vec3(0.54, 0.23, 0.165); // #8a3b2a, border of land at war
const float WAR_HATCH_PX = 7.0;  // screen-space spacing of the war hatch
const float WAR_HATCH_A = 0.15;  // hatch darkening

float atWar(float o) {
  return texelFetch(uOwnerWar, ivec2(int(o), 0), 0).r;
}

float ownerOf(vec4 st) {
  return round(st.a * 255.0);
}

// Foreign owner colour of a province, premultiplied: rgb * on, on = 1 for tribe land the player
// has explored or sees (unknown land shows nothing; with the fog off everything counts as seen).
vec4 foreignWash(float id) {
  vec4 st = provState(id);
  float o = ownerOf(st);
  float on = o >= 2.0 && (uFogOn < 0.5 || st.r > 0.0) ? 1.0 : 0.0;
  return vec4(texelFetch(uOwnerColours, ivec2(int(o), 0), 0).rgb * on, on);
}

// Wash of the foreign owner's colour over the land side, blended across the equal-share line like
// the map mode fill, and a crisp line in a darker tone where the owner changes (each side of the
// line in its own owner's tone, so two tribes meet in a two-colour border).
vec3 ownerPaint(vec3 col, Side sd, float landMask, float lo, float hi) {
  if (sd.best < 0.0) return col;
  vec4 wb = foreignWash(sd.best);
  vec4 ws = wb;
  float line = 0.0;
  if (sd.second >= 0.0) {
    ws = foreignWash(sd.second);
    bool differs = ownerOf(provState(sd.best)) != ownerOf(provState(sd.second));
    if (differs && wb.a + ws.a > 0.0) line = 1.0 - smoothstep(lo, hi, sd.edgePx);
  }
  vec4 w = mix(ws, wb, clamp(sd.edgePx + 0.5, 0.0, 1.0));
  float warB = wb.a > 0.0 ? atWar(ownerOf(provState(sd.best))) : 0.0;
  float warS = ws.a > 0.0 && sd.second >= 0.0 ? atWar(ownerOf(provState(sd.second))) : 0.0;
  float war = mix(warS, warB, clamp(sd.edgePx + 0.5, 0.0, 1.0));
  vec2 sp = vUV * uView;
  float fr = fract((sp.x + sp.y) / WAR_HATCH_PX);
  float hatch = (1.0 - smoothstep(0.4, 1.1, min(fr, 1.0 - fr) * WAR_HATCH_PX * 0.7071)) * war * w.a;
  col = col * (1.0 - OWNER_WASH * w.a * landMask) + OWNER_WASH * landMask * w.rgb;
  col *= 1.0 - WAR_HATCH_A * hatch * landMask;
  vec3 ink = (wb.a > 0.0 ? wb.rgb : ws.rgb) * OWNER_INK;
  float warInk = max(wb.a > 0.0 ? warB : 0.0, ws.a > 0.0 ? warS : 0.0);
  ink = mix(ink, WAR_INK, warInk);
  return mix(col, ink, OWNER_LINE_A * line * landMask);
}
`;
