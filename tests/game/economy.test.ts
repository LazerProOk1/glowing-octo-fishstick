import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { slotCount } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import {
  AUTHORITY_CAP, foodCap, newEconomy, provinceReport, stepEconomy, totalPop,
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

const plains = { food: 140, wood: 20, stone: 5, capacity: 30, travelDays: 3 };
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
  return { params: defaultParams('1'), biomes: [biome], provinces } as World;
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
    expect(economy).toMatchObject({
      provinces: group.map((id, i) => ({
        id, pop: i === 0 ? 120 : 50, carry: 0,
        slots: Array<null>(slotCount(world.provinces[id]!.cellCount)).fill(null),
      })),
      food: 30_000, wood: 5_000, stone: 0, authority: 1_000,
      lastMonth: { food: 0, wood: 0, stone: 0, authority: 0 }, monthsRun: 0,
      seed: '1', events: [], famineStreak: 0,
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
    { count: 1, pop: 120, stock: 1_000, next: 1_120 },
    { count: 3, pop: 220, stock: 1_000, next: 1_220 },
    { count: 5, pop: 320, stock: 1_000, next: 1_220 },
    { count: 1, pop: 120, stock: AUTHORITY_CAP - 20, next: AUTHORITY_CAP },
    { count: 4, pop: 40, stock: 1_000, next: 990 },
    { count: 4, pop: 40, stock: 5, next: 0 },
  ])('updates authority from $pop people across $count provinces with stock $stock', ({ count, pop, stock, next }) => {
    const sites = Array.from({ length: count }, () => ({}));
    const world = tiny(plains, sites);
    const start = newEconomy(world, Array.from(sites.keys()));
    const provinces = pop === 40 ? start.provinces.map((province) => ({ ...province, pop: 10 })) : start.provinces;
    const april = stepEconomy({ ...start, provinces, authority: stock }, world, 31);
    expect(april.authority).toBe(next);
    expect(april.lastMonth.authority).toBe(next - stock);
  });

  it('halves only production for six monthly steps and restores it on the seventh', () => {
    const world = tiny();
    const base = newEconomy(world, [0]);
    let economy: Economy = { ...base, provinces: [{ ...base.provinces[0]!, pop: 20, settling: 6 }] };
    const original = structuredClone(economy);
    const ticks = Array.from(monthStarts(1)).slice(0, 7);
    const initial = provinceReport(economy, world, 0)!;
    expect(initial).toMatchObject({ cap: 300, foodWorkers: 15, otherWorkers: 5, eat: 2_000 });
    expect(initial.produce).toEqual({ food: 1_050, wood: 40, stone: 2 });
    expect(stepEconomy(economy, world, 30)).toBe(economy);
    for (const [month, tick] of ticks.entries()) {
      const before = economy;
      economy = stepEconomy(before, world, tick);
      const { produce, eat } = provinceReport({
        ...before, season: economy.season, provinces: [{ ...before.provinces[0]!, settling: 0 }],
      }, world, 0)!;
      const divisor = month < 6 ? 2 : 1;
      expect(economy.lastMonth).toMatchObject({
        food: Math.floor(produce.food / divisor) - eat,
        wood: Math.floor(produce.wood / divisor),
        stone: Math.floor(produce.stone / divisor),
      });
      expect(economy.provinces[0]?.settling ?? 0).toBe(Math.max(0, 5 - month));
      if (month === 0) expect(before).toEqual(original);
    }
  });

  it.each([
    { shore: {}, foodWorkers: 36, produce: { food: 5_040, wood: 180, stone: 50 } },
    { shore: { coastal: true }, foodWorkers: 32, produce: { food: 5_120, wood: 240, stone: 60 } },
    { shore: { lakeside: true }, foodWorkers: 32, produce: { food: 5_120, wood: 240, stone: 60 } },
    { shore: { coastal: true, lakeside: true }, foodWorkers: 32, produce: { food: 5_120, wood: 240, stone: 60 } },
  ])('allocates workers and applies the fish bonus once: $shore', ({ shore, foodWorkers, produce }) => {
    const world = tiny({ food: 140, wood: 20, stone: 10, capacity: 15, travelDays: 3 }, [
      {}, { cellCount: 23, ...shore }, {},
    ]);
    const economy = newEconomy(world, [0, 1]);
    expect(provinceReport(economy, world, 1)).toEqual({
      id: 1, pop: 50, cap: 34, foodWorkers, otherWorkers: 50 - foodWorkers, produce, eat: 5_000,
      season: 'spring',
    });
    expect(provinceReport(economy, world, 2)).toBeNull();
  });

  it('reports zero capacity and yields for a province without biome economy data', () => {
    const world = tiny(plains, [{ biome: 'missing' }]);
    const economy = newEconomy(world, [0]);
    expect(provinceReport(economy, world, 0)).toEqual({
      id: 0, pop: 120, cap: 0, foodWorkers: 120, otherWorkers: 0,
      produce: { food: 0, wood: 0, stone: 0 }, eat: 12_000, season: 'spring',
    });
  });

  it('carries fractional growth between months, even across a birth', () => {
    const world = tiny({ ...plains, capacity: 20 });
    let economy = newEconomy(world, [0]);
    economy = { ...economy, provinces: economy.provinces.map((province) => ({ ...province, pop: 100 })) };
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

  it('produces less food in winter than in autumn at the same population', () => {
    const world = tiny({ ...plains, capacity: 12 });
    const start = newEconomy(world, [0]);
    const november = stepEconomy(start, world, 245);
    const december = stepEconomy(start, world, 275);
    const autumn = provinceReport(november, world, 0)!;
    const winter = provinceReport(december, world, 0)!;
    expect(autumn).toMatchObject({ season: 'autumn', pop: 120, foodWorkers: 86 });
    expect(winter).toMatchObject({ season: 'winter', pop: 120, foodWorkers: 86 });
    expect(winter.produce.food).toBeLessThan(autumn.produce.food);
    expect(november.lastMonth.food).toBe(3_652);
    expect(december.lastMonth.food).toBe(-7_184);
  });

  it('starves with zero food and keeps all workers on food when yield is zero', () => {
    const world = tiny({ food: 0, wood: 100, stone: 100, capacity: 30, travelDays: 3 });
    const start = { ...newEconomy(world, [0]), food: 0 };
    expect(provinceReport(start, world, 0)).toMatchObject({
      foodWorkers: 120, otherWorkers: 0, produce: { food: 0, wood: 0, stone: 0 },
    });
    const april = stepEconomy(start, world, 31);
    expect(april.food).toBe(0);
    expect(totalPop(april)).toBe(96); // 20% of 120 unfed people.
    expect(april.lastMonth).toMatchObject({ food: 0, wood: 0, stone: 0 });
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
    // 86 food workers, 34 split into 22 wood and 12 stone workers; 40 net food.
    expect(april.food).toBe(122_000);
    expect(april.wood).toBe(5_440);
    expect(april.stone).toBe(120);
    expect(april.lastMonth).toMatchObject({ food: 1, wood: 440, stone: 120 });
    expect(totalPop(april)).toBe(121);
    expect(foodCap(april)).toBe(122_600);
  });

  it.each(['1', 'worldbox', 'Бета-7', 'a', 'b'])('seed %s: 100 years are bounded and reproducible', (seed) => {
    const world = small(seed);
    const group = pickStartGroup(world);
    function run(check: boolean): { economy: Economy; hadDisease: boolean } {
      let economy = newEconomy(world, group);
      let hadDisease = false;
      for (const tick of monthStarts(100)) {
        economy = stepEconomy(economy, world, tick);
        hadDisease ||= economy.events.some((event) => event.kind === 'disease');
        if (!check) continue;
        const { provinces, food, wood, stone, authority, monthsRun, lastMonth } = economy;
        const inBounds = [food, wood, stone, authority, monthsRun, ...provinces.flatMap(({ id, pop, carry }) => [id, pop, carry])]
          .every((value) => Number.isSafeInteger(value) && value >= 0);
        expect(inBounds && Object.values(lastMonth).every(Number.isSafeInteger), `tick ${tick}`).toBe(true);
        expect(authority).toBeLessThanOrEqual(AUTHORITY_CAP);
      }
      return { economy, hadDisease };
    }
    const first = run(true);
    const { economy: end } = first;
    expect(end.monthsRun).toBe(1_200);
    expect(end.food).toBeLessThanOrEqual(foodCap(end));
    for (const { id, pop } of end.provinces) {
      const report = provinceReport(end, world, id);
      expect(report).not.toBeNull();
      expect(pop).toBeLessThanOrEqual(report!.cap * 1.05 + 1);
    }
    expect(run(false)).toEqual(first);
    if (seed === '1') expect(first.hadDisease).toBe(true);
    if (seed === '1' || seed === 'worldbox') {
      const finalPopulations = end.provinces.map(({ pop }) => pop);
      const message = `Seed ${seed}: final populations after 100 years: [${finalPopulations.join(', ')}]`;
      expect(finalPopulations, message).toHaveLength(3);
      expect(finalPopulations.every((pop) => pop > 0), message).toBe(true);
    }
  });
});
