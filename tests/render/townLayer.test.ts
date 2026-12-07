import { describe, expect, it } from 'vitest';
import { MAX_ZOOM } from '../../src/render/camera';
import { townScreenHeight, townTier } from '../../src/render/townLayer';

describe('townTier', () => {
  it.each([[0, 1], [149, 1], [150, 2], [399, 2], [400, 3], [1000, 3]])(
    'maps %i people to tier %i', (pop, tier) => expect(townTier(pop)).toBe(tier),
  );
});

describe('townScreenHeight', () => {
  it('hides towns below 0.6 px per cell', () => {
    expect(townScreenHeight(1, 0)).toBe(0);
    expect(townScreenHeight(2, -1)).toBe(0);
    expect(townScreenHeight(2, Number.NaN)).toBe(0);
    expect(townScreenHeight(3, 0.599)).toBe(0);
    expect(townScreenHeight(1, 0.6)).toBeGreaterThan(0);
  });

  it.each([[1, 36], [2, 44], [3, 54]] as const)('grows tier %i smoothly within bounds', (tier, base) => {
    const start = townScreenHeight(tier, 0.6);
    const middle = townScreenHeight(tier, Math.sqrt(0.6 * MAX_ZOOM));
    const end = townScreenHeight(tier, MAX_ZOOM);
    expect(start).toBeCloseTo(base * 0.75);
    expect(middle).toBeCloseTo(base);
    expect(end).toBeCloseTo(base * 1.25);
    expect(townScreenHeight(tier, 0.601)).toBeGreaterThan(start);
    expect(townScreenHeight(tier, MAX_ZOOM + 1)).toBe(end);
  });
});
