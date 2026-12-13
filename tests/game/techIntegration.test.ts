import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, provinceReport, stepEconomy } from '../../src/game/economy';
import { researchInputs, stepEconomyResearch } from '../../src/game/tech/integration';
import { newResearch, selectResearch } from '../../src/game/tech/state';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world = {
  params: defaultParams('tech-integration'), biomes: BASE_BIOMES,
  provinces: [0, 1].map((id) => ({
    id, isLand: true, water: null, cellCount: 320, center: { x: id, y: 0 },
    biome: 'plains', neighbors: [1 - id], coastal: false, lakeside: false,
  })),
  adjacency: [{ a: 0, b: 1, length: 10, riverLength: 4, river: false, strait: false }],
  edgesOf: [[0], [0]],
} as World;

describe('research integration', () => {
  it('counts completed practical buildings and derives real monthly capacity', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.slots = [{ building: 'farm', monthsLeft: 0 }, { building: 'farm', monthsLeft: 1 }];
    const inputs = researchInputs(eco, world, [], 1, 0);
    expect(inputs.counts.farm).toBe(1);
    expect(inputs.counts.riverFarm).toBe(1);
    expect(inputs.population).toBe(90);
    eco.research = selectResearch(newResearch(), 'economy', 'S04')!;
    const after = stepEconomyResearch(eco, [], world, [], [], 30).eco;
    expect(after.research?.progress.S04).toBe(770);
    expect(eco.research.progress).toEqual({});
  });

  it('applies agricultural research to production without modifying the neutral economy', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.way = 'fields';
    eco.season = 'summer';
    const base = provinceReport(eco, world, 0)!.produce.food;
    const advanced = { ...eco, research: { ...newResearch(), completed: { S04: 1 } } };
    expect(provinceReport(advanced, world, 0)!.produce.food).toBeGreaterThan(base);
    expect(provinceReport(eco, world, 0)!.produce.food).toBe(base);
    expect(stepEconomy(advanced, world, 0)).toBe(advanced);
  });
});
