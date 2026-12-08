import { describe, expect, it } from 'vitest';
import { FOOD_PER_PERSON, foodProjection } from '../../src/game/economy';
import { pickStartGroup } from '../../src/game/start';
import { spawnTribes, tribeName } from '../../src/game/tribes';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams, type WorldSize } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

function landWithin(world: World, sources: readonly number[], steps: number): Set<number> {
  const seen = new Set(sources);
  let rim = [...sources];
  for (let step = 0; step < steps && rim.length > 0; step++) {
    rim = rim.flatMap((id) => world.provinces[id]!.neighbors.filter((neighbor) => {
      if (!world.provinces[neighbor]!.isLand || seen.has(neighbor)) return false;
      seen.add(neighbor);
      return true;
    }));
  }
  return seen;
}

describe('spawnTribes', { timeout: 60_000 }, () => {
  // Seed 1's nearby ring can only fit one fed, well-spaced pair.
  it.each<[string, WorldSize, number]>([['1', 'small', 1], ['2', 'small', 2], ['worldbox', 'medium', 3]])(
    'seed %s (%s): %i nearby tribes, deterministic, well-spaced and fed through the first year', (seed, size, nearCount) => {
      const params = defaultParams(seed);
      params.options.size = size;
      const world = generateWorld(params);
      const playerIds = pickStartGroup(world);
      const tribes = spawnTribes(world, playerIds);
      const land = world.provinces.filter(({ isLand }) => isLand).length;
      expect(spawnTribes(world, [...playerIds].reverse())).toEqual(tribes);
      expect(tribes).toHaveLength(Math.min(20, Math.max(8, Math.round(land / 250))));
      expect(new Set(tribes.map(({ name }) => name)).size).toBe(tribes.length);

      const tooClose = landWithin(world, playerIds, 3);
      const near = landWithin(world, playerIds, 6);
      const nearTribes = tribes.filter(({ eco }) => eco.provinces.some(({ id }) => near.has(id)));
      expect(nearTribes).toHaveLength(nearCount);
      expect(nearTribes.every((t) => t.eco.provinces.length >= 2)).toBe(true);
      expect(nearTribes.some((t) => t.growthBonus === 20)).toBe(true);
      for (const [i, tribe] of tribes.entries()) {
        expect(tribe).toMatchObject({
          id: i + 2, colour: i, kin: false, met: false, grudge: 0, settlers: [], lastGiftMonth: -99,
        });
        const { provinces } = tribe.eco;
        const pops = provinces.map(({ pop }) => pop);
        const total = pops.reduce((s, p) => s + p, 0);
        if (provinces.length === 3) {
          expect(pops).toEqual([100, 60, 60]);
        } else {
          expect(pops).toEqual([60, 30]);
        }
        const [core, village] = provinces.map(({ id }) => id);
        expect(world.provinces[core!]!.neighbors).toContain(village);
        expect(landWithin(world, [core!], Infinity).size).toBeGreaterThanOrEqual(25);
        for (const { id } of provinces) {
          expect(world.provinces[id]!.isLand).toBe(true);
          expect(tooClose.has(id)).toBe(false);
        }
        for (const id of landWithin(world, provinces.map(({ id }) => id), 3)) tooClose.add(id);
        const projection = foodProjection(tribe.eco, world, 0);
        expect(projection).toHaveLength(12);
        expect(Math.min(...projection)).toBeGreaterThan(FOOD_PER_PERSON * total);
      }
    },
  );

  it('does not spawn on isolated islets', () => {
    const params = defaultParams('islets');
    params.options.size = 'small';
    const world = generateWorld(params);
    const islets = { ...world, provinces: world.provinces.map((p) => ({ ...p, neighbors: [] })) };
    expect(spawnTribes(islets, [])).toEqual([]);
  });

  it.each(['names', '27', '91'])('generates distinct plural name prefixes and letter sets for seed %s', (seed) => {
    const names = Array.from({ length: 20 }, (_, i) => tribeName(seed, i));
    expect(new Set(names.map((name) => name.slice(0, 3))).size).toBe(names.length);
    expect(new Set(names.map((name) => [...name.toLowerCase()].sort().join(''))).size).toBe(names.length);
    expect(names.every((name) => /^[А-Я][а-я]+[иы]$/u.test(name))).toBe(true);
  });
});
