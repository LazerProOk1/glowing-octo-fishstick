import { describe, expect, it } from 'vitest';
import { declutterTowns, recolourTownSvg, tribeTownFill, tribeTownInk } from '../../src/render/tribeTownLayer';

describe('tribe town colours', () => {
  it('darkens the tribe colour for the ink and tints parchment for the walls', () => {
    expect(tribeTownInk(0x806040)).toBe(0x403020);
    const fill = tribeTownFill(0x000000);
    expect((fill >> 16) & 255).toBeLessThan(0xef);
    expect((fill >> 16) & 255).toBeGreaterThan(0x80);
  });

  it('recolours both sprite colours in the SVG', () => {
    const svg = '<g fill="#efe6cf" stroke="#2e2618"/><path stroke="#2e2618"/>';
    const out = recolourTownSvg(svg, 0x806040);
    expect(out).not.toContain('#2e2618');
    expect(out).not.toContain('#efe6cf');
    expect(out.match(/#403020/g)).toHaveLength(2);
  });
});

describe('declutterTowns', () => {
  it('keeps the bigger of two overlapping towns and both once zoomed in', () => {
    const towns = [{ x: 0, y: 0, tier: 1 as const }, { x: 10, y: 0, tier: 3 as const }];
    expect(declutterTowns(towns, 1)).toEqual([false, true]);
    expect(declutterTowns(towns, 16)).toEqual([true, true]);
  });

  it('hides everything below the town zoom', () => {
    expect(declutterTowns([{ x: 0, y: 0, tier: 2 }], 0.1)).toEqual([false]);
  });
});
