import { describe, expect, it } from 'vitest';
import { TRIBE_COLOURS, tribeColour } from '../../src/render/tribeColours';

function lab(hex: number): [number, number, number] {
  const lin = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => {
    const c = v / 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  }) as [number, number, number];
  const [r, g, b] = lin;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const dE = (a: number, b: number): number => {
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

describe('tribe colours', () => {
  it('has 20 colours, pairwise ΔE76 ≥ 15', () => {
    expect(TRIBE_COLOURS).toHaveLength(20);
    for (let i = 0; i < TRIBE_COLOURS.length; i++) {
      for (let j = i + 1; j < TRIBE_COLOURS.length; j++) {
        expect(dE(TRIBE_COLOURS[i]!, TRIBE_COLOURS[j]!), `${i} vs ${j}`).toBeGreaterThanOrEqual(15);
      }
    }
  });

  it('is muted (no neon) and mid-tone, and away from the player colour', () => {
    for (const c of TRIBE_COLOURS) {
      const [l, a, b] = lab(c);
      expect(l).toBeGreaterThan(40);
      expect(l).toBeLessThan(72);
      expect(Math.hypot(a, b)).toBeLessThanOrEqual(36);
      expect(dE(c, 0x96463a)).toBeGreaterThan(15);
    }
  });

  it('wraps indices', () => {
    expect(tribeColour(20)).toBe(TRIBE_COLOURS[0]);
    expect(tribeColour(-1)).toBe(TRIBE_COLOURS[19]);
  });
});
