import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { foodProjection, monthlyAuthority, newEconomy, stepEconomy } from '../../src/game/economy';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function tiny(neighbors: number[][], water?: number): World {
  const provinces: Province[] = neighbors.map((edges, id) => ({
    id, neighbors: edges, isLand: id !== water, water: id === water ? 'sea' : null,
    center: { x: id, y: 0 }, biome: 'plains', cellCount: 100, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
}

describe('distant village upkeep', () => {
  it('charges 10 hundredths per village beyond four land edges from the first province', () => {
    // Water province 8 cannot be used as a shortcut to province 5.
    const world = tiny([[1, 8], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6, 8], [5], [], [0, 5]], 8);
    const eco = newEconomy(world, [0, 4, 5, 6, 7]);
    // 330 income − 80 regular upkeep − 30 distant upkeep (5, 6, and unreachable 7).
    expect(monthlyAuthority(eco, world)).toBe(1_220);
    expect(stepEconomy(eco, world, 31, false).lastMonth.authority).toBe(220);
    // Changing the capital makes every owned province except the isolated one near.
    const movedCapital = { ...eco, provinces: [eco.provinces[1]!, eco.provinces[0]!, ...eco.provinces.slice(2)] };
    expect(monthlyAuthority(movedCapital, world)).toBe(1_240);
    expect(monthlyAuthority(newEconomy(world, []), world)).toBe(1_000);
  });

  it('includes distant upkeep when forecasting food losses due to unrest', () => {
    const world = tiny([[], []]);
    const start = newEconomy(world, [0, 1]);
    const eco = { ...start, authority: 0, provinces: start.provinces.map((p) => ({ ...p, pop: 3, way: 'herds' as const })) };
    expect(monthlyAuthority(eco, world)).toBe(-1);
    const next = stepEconomy(eco, world, 31, false);
    expect(next.unrest).toBe(true);
    expect(foodProjection(eco, world, 0, 1)).toEqual([next.food]);
  });
});
