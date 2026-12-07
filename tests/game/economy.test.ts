import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { MONTH_DAYS } from '../../src/game/calendar';
import {
  foodCap, newEconomy, provinceReport, stepEconomy, totalPop,
  type Economy,
} from '../../src/game/economy';
import { pickStartGroup } from '../../src/game/start';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

const smallWorlds = new Map<string, World>();
function small(seed: string): World {
  const cached = smallWorlds.get(seed);
  if (cached) return cached;
  const params = defaultParams(seed);
  const world = generateWorld({ ...params, options: { ...params.options, size: 'small' } });
  smallWorlds.set(seed, world);
  return world;
}

const plains = { food: 140, wood: 20, stone: 5, capacity: 30 };
type Site = Partial<Pick<Province, 'biome' | 'cellCount' | 'coastal' | 'lakeside'>>;
function tiny(economy: BiomeDef['economy'] = plains, sites: Site[] = [{}]): World {
  const biome: BiomeDef = {
    id: 'test_land', nameKey: 'biome.test_land', kind: 'land', fantasy: false,
    color: [100, 100, 100], detail: 'grass', priority: 0, when: {}, economy,
  };
  const provinces: Province[] = sites.map((site, id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
    biome: biome.id, cellCount: 100, coastal: false, lakeside: false, ...site,
  }));
  // These are the only World fields an economy reads.
  return { biomes: [biome], provinces } as World;
}

function* monthStarts(years: number): Generator<number> {
  let tick = 0;
  for (let i = 0; i < years * 12; i++) {
    tick += MONTH_DAYS[(i + 2) % 12]!; // The game starts on 1 March.
    yield tick;
  }
}

describe('settlement economy', () => {
  it('starts seed 1 with the core first, two neighbours and the initial stocks', () => {
    const world = small('1');
    const group = pickStartGroup(world);
    expect(group).toHaveLength(3);
    const economy = newEconomy(world, group);
    expect(economy).toEqual({
      provinces: [120, 50, 50].map((pop, i) => ({ id: group[i], pop, carry: 0 })),
      food: 30_000, wood: 5_000, stone: 0,
      lastMonth: { food: 0, wood: 0, stone: 0 }, monthsRun: 0,
    });
    expect(totalPop(economy)).toBe(220);
    expect(foodCap(economy)).toBe(182_000);
  });

  it('does nothing on tick 0 or mid-month and steps on 1 April without mutating the input', () => {
    const world = tiny();
    const start = newEconomy(world, [0]);
    const original = structuredClone(start);
    expect(stepEconomy(start, world, 0)).toBe(start);
    expect(stepEconomy(start, world, 1)).toBe(start);
    expect(stepEconomy(start, world, 30)).toBe(start);
    const april = stepEconomy(start, world, 31);
    expect(april).not.toBe(start);
    expect(april.monthsRun).toBe(1);
    expect(start).toEqual(original);
    expect(stepEconomy(april, world, 32)).toBe(april);
  });

  it.each([
    { shore: {}, foodWorkers: 40, produce: { food: 5_600, wood: 120, stone: 40 } },
    { shore: { coastal: true }, foodWorkers: 35, produce: { food: 5_600, wood: 200, stone: 50 } },
    { shore: { lakeside: true }, foodWorkers: 35, produce: { food: 5_600, wood: 200, stone: 50 } },
    { shore: { coastal: true, lakeside: true }, foodWorkers: 35, produce: { food: 5_600, wood: 200, stone: 50 } },
  ])('allocates workers and applies the fish bonus once: $shore', ({ shore, foodWorkers, produce }) => {
    const world = tiny({ food: 140, wood: 20, stone: 10, capacity: 15 }, [
      {}, { cellCount: 23, ...shore }, {},
    ]);
    const economy = newEconomy(world, [0, 1]);
    expect(provinceReport(economy, world, 1)).toEqual({
      id: 1, pop: 50, cap: 34, foodWorkers, otherWorkers: 50 - foodWorkers, produce, eat: 5_000,
    });
    expect(provinceReport(economy, world, 2)).toBeNull();
  });

  it('reports zero capacity and yields for a province without biome economy data', () => {
    const world = tiny(plains, [{ biome: 'missing' }]);
    const economy = newEconomy(world, [0]);
    expect(provinceReport(economy, world, 0)).toEqual({
      id: 0, pop: 120, cap: 0, foodWorkers: 120, otherWorkers: 0,
      produce: { food: 0, wood: 0, stone: 0 }, eat: 12_000,
    });
  });

  it('carries fractional growth between months, even across a birth', () => {
    const world = tiny({ ...plains, capacity: 20 });
    let economy = newEconomy(world, [0]);
    economy = { ...economy, provinces: [{ id: 0, pop: 100, carry: 0 }] };
    const populations: number[] = [];
    for (const tick of [31, 61, 92, 122]) {
      economy = stepEconomy(economy, world, tick);
      populations.push(totalPop(economy));
    }
    // Growth starts at 0.75 people per month and falls slightly after each birth.
    expect(populations).toEqual([100, 101, 102, 102]);
  });

  it('grows over a year when every month ends with food', () => {
    const world = tiny();
    let economy = newEconomy(world, [0]);
    const startPop = totalPop(economy);
    for (const tick of monthStarts(1)) {
      economy = stepEconomy(economy, world, tick);
      expect(economy.food).toBeGreaterThan(0);
    }
    expect(economy.monthsRun).toBe(12);
    expect(totalPop(economy)).toBeGreaterThan(startPop);
  });

  it('starves with zero food and keeps all workers on food when yield is zero', () => {
    const world = tiny({ food: 0, wood: 100, stone: 100, capacity: 30 });
    const start = { ...newEconomy(world, [0]), food: 0 };
    expect(provinceReport(start, world, 0)).toMatchObject({
      foodWorkers: 120, otherWorkers: 0, produce: { food: 0, wood: 0, stone: 0 },
    });
    const april = stepEconomy(start, world, 31);
    expect(april.food).toBe(0);
    expect(totalPop(april)).toBe(96); // 20% of 120 unfed people.
    expect(april.lastMonth).toEqual({ food: 0, wood: 0, stone: 0 });
  });

  it('rounds shortage deaths up and gives the proportional remainder to the largest province', () => {
    const world = tiny({ ...plains, food: 0 }, [{}, {}, {}]);
    const start = newEconomy(world, [2, 0, 1]);
    const provinces = start.provinces.map((province, i) => ({ ...province, pop: i === 2 ? 120 : 50 }));
    const april = stepEconomy({ ...start, provinces, food: 16_999 }, world, 31);
    // 5,001 hundredths short → 51 unfed people → 11 deaths (2, 2, 7).
    expect(april.provinces.map(({ id, pop }) => [id, pop])).toEqual([[2, 48], [0, 48], [1, 113]]);
    expect(april.food).toBe(0);
    expect(april.lastMonth.food).toBe(-16_999);
  });

  it('neither grows nor starves when consumption leaves exactly zero food', () => {
    const world = tiny({ ...plains, food: 0 });
    const start = { ...newEconomy(world, [0]), food: 12_000 };
    const april = stepEconomy(start, world, 31);
    expect(april.food).toBe(0);
    expect(april.provinces).toEqual(start.provinces);
  });

  it('loses a rounded-up 2% above capacity even with food in stock', () => {
    const world = tiny({ ...plains, capacity: 10 }, [{ cellCount: 119 }]);
    const april = stepEconomy(newEconomy(world, [0]), world, 31);
    expect(april.food).toBeGreaterThan(0);
    expect(totalPop(april)).toBe(117); // ceil(120 × 2%) = 3.
  });

  it('caps food before population growth and reports only the change actually stored', () => {
    const world = tiny({ ...plains, stone: 10 });
    const start = newEconomy(world, [0]);
    const april = stepEconomy({ ...start, food: 121_999 }, world, 31);
    // 95 food workers, 25 split into 16 wood and 9 stone workers; 1,300 net food.
    expect(april.food).toBe(122_000);
    expect(april.wood).toBe(5_320);
    expect(april.stone).toBe(90);
    expect(april.lastMonth).toEqual({ food: 1, wood: 320, stone: 90 });
    expect(totalPop(april)).toBe(121);
    expect(foodCap(april)).toBe(122_600);
  });

  it.each(['1', 'worldbox', 'Бета-7', 'a', 'b'])('seed %s: 100 years are bounded and reproducible', (seed) => {
    const world = small(seed);
    const group = pickStartGroup(world);
    function run(check: boolean): Economy {
      let economy = newEconomy(world, group);
      for (const tick of monthStarts(100)) {
        economy = stepEconomy(economy, world, tick);
        if (!check) continue;
        const { provinces, food, wood, stone, monthsRun, lastMonth } = economy;
        const inBounds = [food, wood, stone, monthsRun, ...provinces.flatMap(({ id, pop, carry }) => [id, pop, carry])]
          .every((value) => Number.isSafeInteger(value) && value >= 0);
        expect(inBounds && Object.values(lastMonth).every(Number.isSafeInteger), `tick ${tick}`).toBe(true);
      }
      return economy;
    }
    const end = run(true);
    expect(end.monthsRun).toBe(1_200);
    expect(end.food).toBeLessThanOrEqual(foodCap(end));
    for (const { id, pop } of end.provinces) {
      const report = provinceReport(end, world, id);
      expect(report).not.toBeNull();
      expect(pop).toBeLessThanOrEqual(report!.cap * 1.05 + 1);
    }
    expect(run(false)).toEqual(end);
  });
});
