import { describe, expect, it } from 'vitest';
import { exploredFade, fullLabelZoom } from '../../src/render/labelLayer';

describe('exploredFade', () => {
  it('is 0 below the fade start, 1 at full zoom and above, monotonic between', () => {
    expect(exploredFade(0, 2)).toBe(0);
    expect(exploredFade(1.4, 2)).toBe(0);
    expect(exploredFade(Number.NaN, 2)).toBe(0);
    expect(exploredFade(2, 2)).toBe(1);
    expect(exploredFade(5, 2)).toBe(1);
    const a = exploredFade(1.6, 2);
    const b = exploredFade(1.8, 2);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(1);
  });
});

describe('fullLabelZoom', () => {
  it('scales inversely with the typical province span', () => {
    expect(fullLabelZoom(100 * 100, 100)).toBeCloseTo(9);
    expect(fullLabelZoom(400 * 400, 100)).toBeCloseTo(fullLabelZoom(100 * 100, 100) / 4);
    expect(Number.isFinite(fullLabelZoom(100, 0))).toBe(true);
  });
});
