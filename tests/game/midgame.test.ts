import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import {
  AUTHORITY_CAP, authorityUpkeep, foodForecast, growthTenths, isWellFed, monthlyAuthority, monthlyPop,
  newEconomy, provinceReport, stepEconomy, totalPop, type Economy,
} from '../../src/game/economy';
import { GOALS } from '../../src/game/goals';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

type Site = Partial<Pick<Province, 'neighbors' | 'lakeside'>>;

function worldWith(sites: Site[]): World {
  const biome: BiomeDef = {
    id: 'test_land', nameKey: 'biome.test_land', kind: 'land', fantasy: false,
    color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
    economy: { food: 160, wood: 25, stone: 15, capacity: 100, travelDays: 3, ways: ['herds'] },
  };
  const provinces: Province[] = sites.map((site, id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
    biome: biome.id, cellCount: 100, coastal: false, lakeside: false, ...site,
  }));
  return { params: defaultParams('1'), biomes: [biome], provinces } as World;
}

function startWith(world: World, entries: [id: number, pop: number][]): Economy {
  const start = newEconomy(world, entries.map(([id]) => id));
  return {
    ...start, goalsDone: GOALS.map(({ id }) => id),
    provinces: start.provinces.map((province, index) => ({ ...province, pop: entries[index]![1] })),
  };
}

describe('mid-game economy', () => {
  it.each([[0, 0], [3, 0], [4, 45], [7, 240], [10, 525], [13, 900]])(
    'charges %i owned provinces %i hundredths of authority per month', (count, cost) => {
      expect(authorityUpkeep(count)).toBe(cost);
    },
  );

  it.each([
    { pops: [90], stock: 1_000, next: 1_090 },
    { pops: [90, 40, 30], stock: 1_000, next: 1_160 },
    { pops: [90, 40, 30, 15, 15], stock: 1_000, next: 1_090 },
    { pops: [90], stock: AUTHORITY_CAP - 20, next: AUTHORITY_CAP },
    { pops: [10, 10, 10, 10], stock: 1_000, next: 995 },
    { pops: [4, 4, 4, 4], stock: 5, next: 0 },
  ])('updates authority from populations $pops with stock $stock', ({ pops, stock, next }) => {
    const world = worldWith(pops.map(() => ({})));
    const start = startWith(world, pops.map((pop, id) => [id, pop]));
    const april = stepEconomy({ ...start, authority: stock }, world, 31);
    expect(april.authority).toBe(next);
    expect(april.lastMonth.authority).toBe(next - stock);
  });

  it('applies unrest to the month that spends all authority and goes below zero', () => {
    const world = worldWith([{}, {}, {}, {}, {}, {}, {}]);
    const start = {
      ...startWith(world, [[0, 30], [1, 10], [2, 10], [3, 10], [4, 10], [5, 10], [6, 10]]),
      authority: 149,
    };
    const exact = { ...start, authority: 150 };
    expect(monthlyAuthority(start, world)).toBe(-1);
    expect(monthlyAuthority(exact, world)).toBe(0);
    const atZero = stepEconomy(exact, world, 31);
    const inUnrest = stepEconomy(start, world, 31);
    expect(atZero).toMatchObject({ authority: 0, unrest: false });
    expect(inUnrest).toMatchObject({ authority: 0, unrest: true });
    expect(inUnrest.events).toContainEqual({ kind: 'unrestStarts', tick: 31 });
    expect(inUnrest.lastMonth).toMatchObject({ wood: 240, stone: 204 });
    expect(atZero.lastMonth).toMatchObject({ wood: 300, stone: 255 });

    const full = provinceReport(start, world, 0)!;
    const reduced = provinceReport({ ...start, unrest: true }, world, 0)!;
    expect(reduced).toEqual({ ...full, produce: { food: 2432, wood: 120, stone: 60 } });
    expect(inUnrest.lastMonth.food + inUnrest.lastMonth.spoiled)
      .toBeLessThan(atZero.lastMonth.food + atZero.lastMonth.spoiled);
    expect(foodForecast({ ...start, food: 1_000 }, world, 0)).toBe(1);
    expect(foodForecast({ ...exact, food: 1_000 }, world, 0)).toBeGreaterThan(1);

    const stillInUnrest = stepEconomy(inUnrest, world, 61);
    expect(stillInUnrest.events.filter(({ kind }) => kind === 'unrestStarts')).toHaveLength(1);
    const recovered = stepEconomy({ ...stillInUnrest, authority: 250 }, world, 92);
    expect(recovered.unrest).toBe(false);
    expect(recovered.events).toContainEqual({ kind: 'unrestEnds', tick: 92 });
  });

  it('uses opening food reserves and grants the bonus exactly at three months of food', () => {
    const world = worldWith([{}]);
    const start = startWith(world, [[0, 50]]);
    const ordinary = { ...start, food: 14_999 };
    const plenty = { ...start, food: 15_000 };
    expect(isWellFed(ordinary)).toBe(false);
    expect(isWellFed(plenty)).toBe(true);
    expect(stepEconomy(ordinary, world, 31).provinces[0]?.carry).toBe(25_000);
    expect(stepEconomy(plenty, world, 31).provinces[0]?.carry).toBe(45_000);
    expect(monthlyPop(50, 0, 100, false, true).growth).toBe(0);
    expect(growthTenths(50, 100, false)).toBe(2);
    expect(growthTenths(50, 100, true)).toBe(4);
  });

  it('migrates after growth, picks the lowest ratio and breaks ties by lower id', () => {
    const world = worldWith([
      { neighbors: [5, 1, 4, 3, 2] }, {}, { lakeside: true }, {}, {}, {},
    ]);
    const start = startWith(world, [[0, 69], [4, 50], [3, 40], [2, 56], [1, 41]]);
    start.provinces[0]!.carry = 99_999;
    const before = structuredClone(start);
    const april = stepEconomy(start, world, 31);
    expect(april.provinces.map(({ id, pop, moved }) => [id, pop, moved]))
      .toEqual([[0, 69, -1], [4, 50, 0], [3, 40, 0], [2, 57, 1], [1, 41, 0]]);
    expect(totalPop(april)).toBe(totalPop(start) + 1);
    expect(start).toEqual(before);
  });

  it('visits donors in economy order and never sends to a neighbour at 50% capacity', () => {
    const world = worldWith([{ neighbors: [2] }, { neighbors: [2] }, {}, { neighbors: [2] }]);
    const start = startWith(world, [[3, 70], [0, 70], [1, 69], [2, 49]]);
    const april = stepEconomy(start, world, 31);
    expect(april.provinces.map(({ id, moved }) => [id, moved])).toEqual([[3, -1], [0, 0], [1, 0], [2, 1]]);
    const may = stepEconomy(april, world, 61);
    expect(may.provinces.map(({ moved }) => moved)).toEqual([0, 0, 0, 0]);
  });

  it('sends 2% rounded down to only one neighbour even when others qualify', () => {
    const world = worldWith([{ neighbors: [1, 2] }, {}, {}]);
    const start = startWith(world, [[0, 109], [1, 12], [2, 10]]);
    const april = stepEconomy(start, world, 31);
    expect(april.provinces.map(({ moved }) => moved)).toEqual([-2, 0, 2]);
  });

  it('does not send people if disease pushes a donor below 70% capacity', () => {
    const world = worldWith([{ neighbors: [1] }, {}]);
    const start = { ...startWith(world, [[0, 70], [1, 20]]), seed: 'disease-601' };
    const april = stepEconomy(start, world, 31);
    expect(april.events).toContainEqual({ kind: 'disease', tick: 31, province: 0, deaths: 6 });
    expect(april.provinces.map(({ pop, moved }) => [pop, moved])).toEqual([[64, 0], [20, 0]]);
  });
});
