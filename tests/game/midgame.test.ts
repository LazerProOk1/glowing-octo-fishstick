import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import {
  foodForecast, growthTenths, isWellFed, materialCap, monthlyAuthority, monthlyPop,
  newEconomy, provinceReport, stepEconomy, totalPop, type Economy,
} from '../../src/game/economy';
import { governanceUpkeep } from '../../src/game/governance';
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

/** Keep all villages one step from the capital to isolate ordinary upkeep. */
function compactWorld(count: number): World {
  return worldWith(Array.from({ length: count }, (_, id) => ({
    neighbors: id === 0 ? Array.from({ length: count - 1 }, (_, i) => i + 1) : [0],
  })));
}

describe('mid-game economy', () => {
  it.each([[0, 0], [3, 0], [4, 30], [7, 120], [10, 210], [13, 300]])(
    'charges %i compact fully covered provinces %i hundredths per month', (count, cost) => {
      const world = compactWorld(count);
      const eco = startWith(world, Array.from({ length: count }, (_, id): [number, number] => [id, 100]));
      expect(governanceUpkeep(eco, world)).toBe(cost);
    },
  );

  it.each([
    { pops: [91], stock: 1_000, next: 1_136 },
    { pops: [90, 40, 30], stock: 1_000, next: 1_240 },
    { pops: [90, 40, 30, 15, 15], stock: 1_000, next: 1_225 },
    { pops: [90], stock: 5_980, next: 6_000 },
    { pops: [5, 5, 5, 6], stock: 1_000, next: 1_001 },
    { pops: [4, 4, 4, 4], stock: 5, next: 0 },
  ])('updates authority from populations $pops with stock $stock', ({ pops, stock, next }) => {
    const world = compactWorld(pops.length);
    const start = startWith(world, pops.map((pop, id) => [id, pop]));
    const april = stepEconomy({ ...start, authority: stock }, world, 31);
    expect(april.authority).toBe(next);
    expect(april.lastMonth.authority).toBe(next - stock);
  });

  it('applies unrest to the month that spends all authority and goes below zero', () => {
    const world = compactWorld(7);
    const start = {
      ...startWith(world, [[0, 30], [1, 10], [2, 10], [3, 10], [4, 10], [5, 10], [6, 10]]),
      authority: 34,
    };
    // 90 people: income 135, capacity 6, burden 7, upkeep 120 + 50 = 170.
    const exact = { ...start, authority: 35 };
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
    expect(reduced).toEqual({ ...full, produce: { food: 2736, wood: 120, stone: 60 } });
    expect(atZero.lastMonth.food + atZero.lastMonth.spoiled).toBe(760);
    expect(inUnrest.lastMonth.food + inUnrest.lastMonth.spoiled).toBe(-216);
    expect(foodForecast({ ...start, food: 216 }, world, 0)).toBe(1);
    expect(foodForecast({ ...exact, food: 216 }, world, 0)).toBeGreaterThan(1);

    const stillInUnrest = stepEconomy(inUnrest, world, 61);
    expect(stillInUnrest.events.filter(({ kind }) => kind === 'unrestStarts')).toHaveLength(1);
    const recovered = stepEconomy({ ...stillInUnrest, authority: 250 }, world, 92);
    expect(recovered.unrest).toBe(false);
    expect(recovered.events).toContainEqual({ kind: 'unrestEnds', tick: 92 });
  });

  it('uses opening food reserves and grants the bonus exactly at two months of food', () => {
    const world = worldWith([{}]);
    const start = startWith(world, [[0, 50]]);
    const ordinary = { ...start, food: 9_999 };
    const plenty = { ...start, food: 10_000 };
    expect(isWellFed(ordinary)).toBe(false);
    expect(isWellFed(plenty)).toBe(true);
    expect(stepEconomy(ordinary, world, 31).provinces[0]?.carry).toBe(40_000);
    expect(stepEconomy(plenty, world, 31).provinces[0]?.carry).toBe(70_000);
    expect(monthlyPop(50, 0, 100, false, true).growth).toBe(0);
    expect(growthTenths(50, 100, false)).toBe(4);
    expect(growthTenths(50, 100, true)).toBe(7);
  });

  it('grows a new settlement like a village of 26, without bypassing crowding', () => {
    expect(monthlyPop(15, 0, 100, true)).toMatchObject({ pop: 15, carry: 20_000 });
    expect(monthlyPop(15, 0, 100, true, true)).toMatchObject({ pop: 15, carry: 35_000 });
    expect(growthTenths(15, 100)).toBe(2);
    expect(growthTenths(15, 100, true)).toBe(3);
    expect(monthlyPop(15, 0, 20, true, true)).toMatchObject({ pop: 15, carry: 3_500 });
    expect(growthTenths(15, 20, true)).toBe(1);
    expect(monthlyPop(20, 0, 20, true, true)).toMatchObject({ pop: 20, carry: 0 });
  });

  it('discards material production over the storage cap', () => {
    const world = worldWith([{}]);
    const start = { ...startWith(world, [[0, 50]]), wood: 39_999, stone: 39_998 };
    const april = stepEconomy(start, world, 31);
    expect(april).toMatchObject({ wood: 40_000, stone: 40_000, lastMonth: { wood: 1, stone: 2 } });
  });

  it('clamps both existing material stocks when famine lowers the storage cap', () => {
    const place = worldWith([{}]);
    const biome = place.biomes[0]!;
    const world = { ...place, biomes: [{ ...biome, economy: { ...biome.economy!, food: 0 } }] };
    const start = { ...startWith(world, [[0, 50]]), wood: 40_000, stone: 40_000, food: 0 };
    expect(materialCap(start)).toBe(40_000);
    const april = stepEconomy(start, world, 31);
    expect(totalPop(april)).toBe(40);
    expect(materialCap(april)).toBe(38_000);
    expect(april).toMatchObject({ wood: 38_000, stone: 38_000, lastMonth: { wood: -2_000, stone: -2_000 } });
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
