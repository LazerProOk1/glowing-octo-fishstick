// Administrative paint only on explicitly marked owned provinces. Values below 64 do not
// interfere with existing settler/recruitment marks. The disconnected bit adds a cross hatch.
export const LANDS_GLSL = /* glsl */ `
vec4 landAdminPaint(float value, vec2 screen) {
  int mark = int(round(value * 255.0));
  if (mark <= 0 || mark >= 64) return vec4(0.0);
  if (mark <= 7 && mark != 4) {
    int status = mark & 3;
    vec3 buildColour = status == 1 ? vec3(0.28, 0.43, 0.27) : status == 2 ? vec3(0.64, 0.51, 0.28) : vec3(0.42, 0.40, 0.36);
    float alpha = (status == 1 ? 0.34 : 0.29) + (mark >= 5 ? 0.24 : 0.0);
    return vec4(buildColour * alpha, alpha);
  }
  int band = mark / 16;
  bool disconnected = (mark & 8) != 0;
  vec3 colour = band == 1 ? PLAYER : band == 2 ? vec3(0.64, 0.51, 0.28) : vec3(0.54, 0.23, 0.165);
  float opacity = band == 1 ? 0.13 : 0.25;
  float stripe = abs(fract((screen.x + screen.y) / 8.0) - 0.5);
  float crossStripe = abs(fract((screen.x - screen.y) / 9.0) - 0.5);
  if (band == 3) opacity += 0.16 * (1.0 - smoothstep(0.04, 0.15, stripe));
  if (disconnected) {
    colour = mix(colour, vec3(0.31, 0.28, 0.23), 0.22);
    opacity += 0.18 * (1.0 - smoothstep(0.04, 0.15, crossStripe));
  }
  return vec4(colour * opacity, opacity);
}
`;
