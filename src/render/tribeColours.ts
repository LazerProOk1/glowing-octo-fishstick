// Tribe colours for the political wash and tribe names: 20 muted mid-tones (CIE L* 42..64, chroma
// 24..38) picked by greedy farthest-point in CIELAB. No greens or teals (hue 95..245°): they vanished
// on forest and grass. Each stays ΔE76 ≥ 24 from the land biome colours and ΔE76 > 23 from the player
// brick #a5523f; pairwise ΔE76 ≥ 15 (tests/render/tribeColours.test.ts). Ordered most-distinct first:
// tribe i gets colour i, so a few tribes are always well apart.

/** 0xRRGGBB, index = tribe palette index. */
export const TRIBE_COLOURS: readonly number[] = [
  0xcd8d60, 0x30a5d8, 0x755793, 0x7b6327, 0xcc84b1, 0x9696c3, 0x36698a, 0x875469, 0xc98d7e, 0x5172b1,
  0xba637b, 0xa581c0, 0xde8086, 0x9f5a8a, 0x6c9cdb, 0x937296, 0x6390b4, 0x60608a, 0x067eb4, 0xc08799,
];

/** Colour of palette index i (wraps around). */
export function tribeColour(i: number): number {
  const n = TRIBE_COLOURS.length;
  return TRIBE_COLOURS[((Math.trunc(i) % n) + n) % n] ?? 0x808080;
}
