// Tribe colours for the political wash and tribe names: 20 muted mid-tones (CIE L* 44..68, chroma
// 20..34) picked by greedy farthest-point in CIELAB, away from the player brick and the parchment.
// Pairwise ΔE76 ≥ 16 (tests/render/tribeColours.test.ts). Ordered most-distinct first: tribe i gets
// colour i, so a few tribes are always well apart.

/** 0xRRGGBB, index = tribe palette index. */
export const TRIBE_COLOURS: readonly number[] = [
  0x306c9d, 0x21755c, 0xcf93be, 0x42b4c7, 0x6e6a33, 0xde928a, 0x865c6c, 0x96a6c9, 0x80b283, 0x0d7381,
  0x816ea3, 0x9a7861, 0x6ba095, 0x7c8b6a, 0x3f97c1, 0xbc7082, 0xc5946a, 0x9e985e, 0x4a7243, 0xc999a6,
];

/** Colour of palette index i (wraps around). */
export function tribeColour(i: number): number {
  const n = TRIBE_COLOURS.length;
  return TRIBE_COLOURS[((Math.trunc(i) % n) + n) % n] ?? 0x808080;
}
