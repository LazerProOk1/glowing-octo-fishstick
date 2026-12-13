import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { resolveBiomes } from '../../src/content/registry';
import { recruitArmy, type ArmyState } from '../../src/game/armies';
import { slotCount } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import {
  allowedWays, authorityCap, defaultWay, diseaseChance, foodCap, foodForecast, foodProjection, newEconomy, provinceReport, setWay,
  shrineAuthority, stepEconomy, totalPop, winterFirewood, type Economy, type Way,
} from '../../src/game/economy';
import { foodOutlook } from '../../src/game/foodOutlook';
import { stepMusters } from '../../src/game/recruitment';
import { SETTLER_POP, canSendSettlers, sendSettlers, stepSettlers } from '../../src/game/settlers';
import { pickStartGroup } from '../../src/game/start';
import { startVisibility } from '../../src/game/visibility';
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

const plains = { food: 140, wood: 20, stone: 5, capacity: 220, travelDays: 3, ways: ['herds'] as Way[] };
type Site = Partial<Pick<Province, 'biome' | 'cellCount' | 'coastal' | 'lakeside' | 'neighbors'>>;
function tiny(economy: BiomeDef['economy'] = plains, sites: Site[] = [{}], seed = '1'): World {
  const biome: BiomeDef = {
    id: 'test_land', nameKey: 'biome.test_land', kind: 'land', fantasy: false,
    color: [100, 100, 100], detail: 'grass', priority: 0, when: {}, economy,
  };
  const provinces: Province[] = sites.map((site, id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
    biome: biome.id, cellCount: 100, coastal: false, lakeside: false, ...site,
  }));
  // These are the only World fields an economy reads.
  return { params: defaultParams(seed), biomes: [biome], provinces } as World;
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
        id, pop: [90, 40, 30][i], carry: 0, way: defaultWay(world, id),
        slots: Array<null>(slotCount(world.provinces[id]!.cellCount, [90, 40, 30][i])).fill(null),
      })),
      food: 60_000, wood: 5_000, stone: 0, authority: 1_000,
      lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled: 0 }, monthsRun: 0,
      seed: '1', events: [], famineStreak: 0,
    });
    expect(totalPop(economy)).toBe(160);
    expect(foodCap(economy)).toBe(146_000);
  });

  const biomeEconomies: [string, number, Way[]][] = [
    ['plains', 220, ['fields', 'herds', 'forage']], ['steppe', 140, ['herds', 'fields']],
    ['forest', 110, ['forage', 'fields']], ['jungle', 90, ['forage', 'fields']],
    ['hills', 90, ['herds', 'fields']], ['swamp', 50, ['forage']], ['taiga', 50, ['forage']],
    ['mountains', 25, ['herds']], ['tundra', 20, ['herds', 'forage']], ['desert', 15, ['herds']],
    ['glacier', 0, []], ['mushroom_forest', 150, ['forage', 'fields']], ['magic_forest', 120, ['forage']],
    ['ash_wastes', 15, ['herds']], ['crystal_mountains', 25, ['herds']],
  ];
  it.each(biomeEconomies)('uses the planned capacity and ordered inland ways for %s', (biome, cap, ways) => {
    const world = { ...tiny(plains, [{ biome }]), biomes: resolveBiomes({ fantasy: true }) };
    expect(provinceReport(newEconomy(world, [0]), world, 0)?.cap).toBe(cap);
    expect(allowedWays(world, 0)).toEqual(ways);
    expect(defaultWay(world, 0)).toBe(ways[0] ?? null);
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

  it('halves only production for six monthly steps and restores it on the seventh', () => {
    const world = tiny();
    const base = newEconomy(world, [0]);
    let economy: Economy = { ...base, provinces: [{ ...base.provinces[0]!, pop: 20, settling: 6 }] };
    const original = structuredClone(economy);
    const ticks = Array.from(monthStarts(1)).slice(0, 7);
    const initial = provinceReport(economy, world, 0)!;
    expect(initial).toMatchObject({ cap: 220, foodWorkers: 15, otherWorkers: 5, eat: 2_000 });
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
        food: Math.floor(produce.food / divisor) - eat - economy.lastMonth.spoiled,
        wood: Math.floor(produce.wood / divisor),
        stone: Math.floor(produce.stone / divisor),
      });
      expect(economy.provinces[0]?.settling ?? 0).toBe(Math.max(0, 5 - month));
      if (month === 0) expect(before).toEqual(original);
    }
  });

  it.each([
    { shore: {}, cap: 220, housed: 275 },
    { shore: { coastal: true }, cap: 260, housed: 325 },
    { shore: { lakeside: true }, cap: 260, housed: 325 },
    { shore: { coastal: true, lakeside: true }, cap: 260, housed: 325 },
  ])('uses absolute capacity with one shore bonus and housing: $shore', ({ shore, cap, housed }) => {
    const world = tiny(plains, [{ cellCount: 23, ...shore }, { cellCount: 320, ...shore }, {}]);
    const start = newEconomy(world, [0, 1]);
    expect(provinceReport(start, world, 0)?.cap).toBe(cap);
    expect(provinceReport(start, world, 1)?.cap).toBe(cap);
    const withHousing: Economy = {
      ...start, provinces: [{ ...start.provinces[0]!, slots: [{ building: 'housing', monthsLeft: 0 }] }],
    };
    expect(provinceReport(withHousing, world, 0)?.cap).toBe(housed);
    expect(provinceReport(start, world, 2)).toBeNull();
  });

  it('reports zero capacity and yields for a province without biome economy data', () => {
    const world = tiny(plains, [{ biome: 'missing' }]);
    const economy = newEconomy(world, [0]);
    expect(provinceReport(economy, world, 0)).toMatchObject({
      id: 0, pop: 90, cap: 0, foodWorkers: 0, otherWorkers: 90,
      produce: { food: 0, wood: 0, stone: 0 }, eat: 9_000, season: 'spring',
    });
  });

  it('carries fractional growth between months, even across a birth', () => {
    const world = tiny({ ...plains, capacity: 200 });
    let economy = newEconomy(world, [0]);
    economy = { ...economy, provinces: economy.provinces.map((province) => ({ ...province, pop: 100 })) };
    const history: number[][] = [];
    for (const tick of Array.from(monthStarts(1)).slice(0, 8)) {
      economy = stepEconomy(economy, world, tick);
      history.push([totalPop(economy), economy.provinces[0]!.carry]);
    }
    // With ample food at half capacity, growth starts at 1.4 people/month and tapers above half.
    expect(history).toEqual([
      [101, 80_000], [102, 159_972], [104, 39_860], [105, 119_412],
      [106, 198_712], [108, 77_704], [109, 155_912], [111, 33_644],
    ]);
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

  it('harvests a surplus in autumn and nothing in winter with the same field workers', () => {
    const world = tiny({ ...plains, ways: ['fields'] });
    const start = { ...newEconomy(world, [0]), food: 17_000 }; // No well-fed birth before measuring workers.
    const november = stepEconomy(start, world, 245);
    const december = stepEconomy(start, world, 275);
    const autumn = provinceReport(november, world, 0)!;
    const winter = provinceReport(december, world, 0)!;
    expect(autumn).toMatchObject({ season: 'autumn', pop: 90, foodWorkers: 65, produce: { food: 36_400 } });
    expect(winter).toMatchObject({ season: 'winter', pop: 90, foodWorkers: 65, produce: { food: 0 } });
  });

  it('starves with zero food and keeps all workers on food when yield is zero', () => {
    const world = tiny({ ...plains, food: 0, wood: 100, stone: 100 });
    const start = { ...newEconomy(world, [0]), food: 0 };
    expect(provinceReport(start, world, 0)).toMatchObject({
      foodWorkers: 90, otherWorkers: 0, produce: { food: 0, wood: 0, stone: 0 },
    });
    const april = stepEconomy(start, world, 31);
    expect(april.food).toBe(0);
    expect(totalPop(april)).toBe(72); // 20% of 90 unfed people.
    expect(april.lastMonth).toMatchObject({ food: 0, wood: 0, stone: 0, spoiled: 0 });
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
    const start = { ...newEconomy(world, [0]), food: 9_000 };
    const april = stepEconomy(start, world, 31);
    expect(april.food).toBe(0);
    expect(april.provinces).toEqual([{ ...start.provinces[0], moved: 0 }]);
  });

  it('loses a rounded-up 2% above capacity even with food in stock', () => {
    const world = tiny({ ...plains, capacity: 10 }, [{ cellCount: 119 }]);
    const april = stepEconomy(newEconomy(world, [0]), world, 31);
    expect(april.food).toBeGreaterThan(0);
    expect(totalPop(april)).toBe(88); // ceil(90 × 2%) = 2.
  });

  it.each([{ pop: 59, tier: 2 }, { pop: 149, tier: 3 }])('announces the town tier at $pop + 1 people only once', ({ pop, tier }) => {
    const world = tiny();
    const start = newEconomy(world, [0]);
    const provinces = [{ ...start.provinces[0]!, pop, carry: 120_000 }];
    const april = stepEconomy({ ...start, provinces, goalsDone: ['bigVillage'] }, world, 31);
    expect(totalPop(april)).toBe(pop + 1);
    expect(april.events).toEqual([{ kind: 'townGrew', tick: 31, province: 0, tier }]);
    expect(stepEconomy(april, world, 61).events).toEqual(april.events);
  });

  it.each([
    { draw: 4, seed: 'disease-601', cap: 220, tick: 31, deaths: 8 },
    { draw: 5, seed: 'disease-1062', cap: 220, tick: 31, deaths: 0 },
    { draw: 24, seed: 'disease-273', cap: 220, tick: 275, deaths: 8 },
    { draw: 25, seed: 'disease-111', cap: 220, tick: 275, deaths: 0 },
    { draw: 64, seed: 'disease-2123', cap: 90, tick: 31, deaths: 8 },
    { draw: 65, seed: 'disease-76', cap: 90, tick: 31, deaths: 0 },
    { draw: 84, seed: 'disease-305', cap: 90, tick: 275, deaths: 8 },
    { draw: 85, seed: 'disease-285', cap: 90, tick: 275, deaths: 0 },
  ])('uses the disease cutoff at draw $draw (cap $cap, tick $tick)', ({ seed, cap, tick, deaths }) => {
    const world = tiny({ ...plains, capacity: cap }, [{}], seed);
    const start = { ...newEconomy(world, [0]), food: 17_000 }; // Isolate disease deaths from births.
    const next = stepEconomy(start, world, tick);
    expect(next.events.filter(({ kind }) => kind === 'disease')).toEqual(deaths === 0
      ? [] : [{ kind: 'disease', tick, province: 0, deaths }]);
    expect(totalPop(next)).toBe(90 - deaths);
  });

  it('sends 15 settlers only if at least 15 people stay, and founds with the local default way', () => {
    const world = tiny({ ...plains, ways: ['forage'] }, [
      { neighbors: [1] }, { neighbors: [0], lakeside: true },
    ]);
    const base = newEconomy(world, [0]);
    const withPop = (pop: number) => ({ ...base, provinces: [{ ...base.provinces[0]!, pop }] });
    expect(SETTLER_POP).toBe(15);
    expect(canSendSettlers(withPop(29), [], 0)).toBe('noPeople');
    expect(canSendSettlers(withPop(30), [], 0)).toBeNull();
    const vis = startVisibility(world, [0]);
    const sent = sendSettlers(withPop(30), world, vis, [], 0, 1, 0);
    if (typeof sent === 'string') throw new Error(`Could not send settlers: ${sent}`);
    expect(totalPop(sent.eco)).toBe(15);
    let state: ReturnType<typeof stepSettlers> = sent;
    for (let tick = 1; tick <= 6; tick++) state = stepSettlers(state.eco, world, vis, state.groups, tick);
    expect(state.groups).toEqual([]);
    expect(state.eco.provinces[1]).toMatchObject({ id: 1, pop: 15, way: 'fish', settling: 6 });
  });

  it('adds fishing on coastal or lakeside provinces and defaults waterside forage biomes to fish', () => {
    const biomes = resolveBiomes({ fantasy: false });
    const world = {
      ...tiny(plains, [
        { biome: 'forest', coastal: true },
        { biome: 'plains', lakeside: true },
        { biome: 'glacier' },
        { biome: 'glacier', coastal: true },
        { biome: 'plains', isLand: false } as Site,
      ]),
      biomes,
    };
    expect(allowedWays(world, 0)).toEqual(['forage', 'fields', 'fish']);
    expect(defaultWay(world, 0)).toBe('fish');
    expect(allowedWays(world, 1)).toEqual(['fields', 'herds', 'forage', 'fish']);
    expect(defaultWay(world, 1)).toBe('fields');
    expect(allowedWays(world, 2)).toEqual([]);
    expect(defaultWay(world, 2)).toBeNull();
    expect(allowedWays(world, 3)).toEqual(['fish']);
    expect(defaultWay(world, 3)).toBe('fish');
    expect(allowedWays(world, 4)).toEqual([]);
    expect(defaultWay(world, 4)).toBeNull();
  });

  it('switches way of life with a 6-month food retrain penalty that does not stack with settling', () => {
    const world = tiny({ ...plains, food: 100, wood: 100, stone: 0, ways: ['herds', 'fields'] });
    const base = newEconomy(world, [0]);
    expect(setWay(base, world, 99, 'herds')).toBe('notOwn');
    expect(setWay(base, world, 0, 'fish')).toBe('notAllowed');
    expect(setWay(base, world, 0, 'herds')).toBe('same');

    const start: Economy = {
      ...base,
      provinces: [{ ...base.provinces[0]!, pop: 20, slots: [], settling: 6 }],
    };
    const snapshot = structuredClone(start);
    const switched = setWay(start, world, 0, 'fields');
    if (typeof switched === 'string') throw new Error(switched);
    expect(start).toEqual(snapshot);
    expect(switched.provinces[0]).toMatchObject({ way: 'fields', retrain: 6, settling: 6 });
    // Both settling (6) and retrain (6) active: food is halved once (not quartered).
    expect(provinceReport(switched, world, 0)?.produce).toEqual({ food: 300, wood: 0, stone: 0 });

    const soloStart: Economy = {
      ...base,
      provinces: [{ ...base.provinces[0]!, pop: 20, slots: [] }],
    };
    let eco = setWay(soloStart, world, 0, 'fields');
    if (typeof eco === 'string') throw new Error(eco);
    const ticks = Array.from(monthStarts(1)).slice(0, 7);
    for (const [month, tick] of ticks.entries()) {
      const expectedRetrain = Math.max(0, 6 - month);
      expect(eco.provinces[0]?.retrain).toBe(expectedRetrain);
      const report = provinceReport(eco, world, 0)!;
      const fullFood = report.pop * { spring: 30, summer: 70, autumn: 400, winter: 0 }[eco.season];
      expect(report.produce.food).toBe(month < 6 ? Math.floor(fullFood / 2) : fullFood);
      eco = stepEconomy(eco, world, tick);
    }
    expect(eco.provinces[0]?.retrain).toBe(0);
  });

  it('cancels retraining when switching back to the previous way, but not to a third one', () => {
    const world = tiny({ ...plains, ways: ['herds', 'fields', 'forage'] });
    const base = newEconomy(world, [0]);
    const there = setWay(base, world, 0, 'fields');
    if (typeof there === 'string') throw new Error(there);
    const back = setWay(there, world, 0, 'herds');
    if (typeof back === 'string') throw new Error(back);
    expect(back.provinces[0]).toMatchObject({ way: 'herds', retrain: 0 });

    const third = setWay(there, world, 0, 'forage');
    if (typeof third === 'string') throw new Error(third);
    expect(third.provinces[0]).toMatchObject({ way: 'forage', retrain: 6, prevWay: 'herds' });
    const home = setWay(third, world, 0, 'herds');
    if (typeof home === 'string') throw new Error(home);
    expect(home.provinces[0]).toMatchObject({ way: 'herds', retrain: 0 });
  });

  it('spoils 4% of monthly food above built granary protection', () => {
    const world = tiny({ ...plains, food: 0 });
    const base = newEconomy(world, [0]);
    const noGranary: Economy = {
      ...base,
      food: 60_000,
      provinces: [{ ...base.provinces[0]!, pop: 20, slots: [{ building: 'granary', monthsLeft: 1 }] }],
    };
    const afterNoGranary = stepEconomy(noGranary, world, 31);
    // stock = 60_000 - 2_000 = 58_000; unfinished granary protects 0 → spoiled = floor(58_000 * 4 / 100) = 2_320.
    expect(afterNoGranary.lastMonth.spoiled).toBe(2_320);
    expect(afterNoGranary.food).toBe(55_680);

    const withGranary: Economy = {
      ...base,
      food: 60_000,
      provinces: [{ ...base.provinces[0]!, pop: 20, slots: [{ building: 'granary', monthsLeft: 0 }] }],
    };
    const afterGranary = stepEconomy(withGranary, world, 31);
    // stock = 58_000, protected = 20_000 → spoiled = floor(38_000 * 4 / 100) = 1_520.
    expect(afterGranary.lastMonth.spoiled).toBe(1_520);
    expect(afterGranary.food).toBe(56_480);

    const safeStock: Economy = { ...withGranary, food: 22_000 };
    const afterSafe = stepEconomy(safeStock, world, 31);
    expect(afterSafe.lastMonth.spoiled).toBe(0);
    expect(afterSafe.food).toBe(20_000);
  });

  it('forecasts months until empty food stock purely using future seasons, spoilage, and penalties', () => {
    const world = tiny({ ...plains, food: 0, ways: ['herds'] });
    const base = newEconomy(world, [0]);
    const pop10: Economy = {
      ...base,
      provinces: [{ ...base.provinces[0]!, pop: 10, slots: [] }],
    };
    expect(foodForecast({ ...pop10, food: 0 }, world, 0)).toBe(0);
    // 10 people eat 1000/month with 0 production and 4% spoilage.
    const runsOutIn2 = { ...pop10, food: 1_900 };
    const before = structuredClone(runsOutIn2);
    expect(foodForecast(runsOutIn2, world, 0)).toBe(2);
    expect(runsOutIn2).toEqual(before);

    // Producing world with retrain and seasonal changes: forecast matches simulated months to depletion.
    const seasonalWorld = tiny({ ...plains, food: 100, ways: ['fields'] });
    const seasonalBase = newEconomy(seasonalWorld, [0]);
    const tight: Economy = {
      ...seasonalBase,
      food: 20_000,
      provinces: [{ ...seasonalBase.provinces[0]!, pop: 90, way: 'fields', retrain: 2, slots: [] }],
    };
    let expected = 12;
    let sim = tight;
    for (const [idx, tick] of Array.from(monthStarts(1)).entries()) {
      sim = stepEconomy({ ...sim, provinces: sim.provinces.map((p) => ({ ...p, pop: 90 })) }, seasonalWorld, tick);
      if (sim.food <= 0) {
        expected = idx + 1;
        break;
      }
    }
    expect(foodForecast(tight, seasonalWorld, 0)).toBe(expected);
    expect(foodForecast({ ...seasonalBase, food: 90_000 }, seasonalWorld, 0)).toBe(12);
  });

  it('projects the same food stock as the next monthly step after recruiting 20 warriors', () => {
    const world = tiny({ ...plains, food: 0 });
    const eco = { ...newEconomy(world, [0]), food: 9_500 };
    const ordered = recruitArmy<ArmyState>({ eco, world, tribes: [], armies: [] }, 0, 20);
    if (typeof ordered === 'string') throw new Error(ordered);
    expect(totalPop(ordered.eco)).toBe(90);
    expect(ordered.armies).toEqual([]);
    const monthStart = MONTH_DAYS[2]!;
    let recruited = ordered;
    // The total food demand must be unchanged throughout gathering, training and deployment.
    for (let day = 1; day <= 40; day++) {
      recruited = { ...recruited, ...stepMusters(recruited.eco, 1, recruited, day) };
      const field = recruited.armies.reduce((sum, a) => sum + a.warriors, 0);
      expect(foodProjection(recruited.eco, world, monthStart - 1, 1, field)[0]).toBe(480);
      expect(stepEconomy(recruited.eco, world, monthStart, false, field).food).toBe(480);
    }
    expect(recruited.eco.musterOrders).toEqual([]);
    expect(recruited.armies).toHaveLength(1);
    expect(totalPop(recruited.eco)).toBe(70);
    const warriors = recruited.armies[0]!.warriors;
    expect(warriors).toBe(20);
    const projected = foodProjection(recruited.eco, world, monthStart - 1, 1, warriors)[0];
    expect(projected).toBe(480); // 70 civilians and 20 warriors consume 9000 before spoilage.
    expect(projected).toBe(stepEconomy(recruited.eco, world, monthStart, false, warriors).food);
    expect(foodOutlook(recruited.eco, world, monthStart - 1, warriors).emptyMonth).toBe(5);
    const lessFood = { ...recruited.eco, food: 8_000 };
    expect(foodOutlook(lessFood, world, monthStart - 1, warriors).emptyMonth).toBe(4);
    expect(foodOutlook(lessFood, world, monthStart - 1).emptyMonth).toBe(5);
  });

  it.each(['1', 'worldbox', 'Бета-7', 'a', 'b'])('seed %s: 100 years are bounded and reproducible', (seed) => {
    const world = small(seed);
    const group = pickStartGroup(world);
    function run(check: boolean): Economy {
      let economy = newEconomy(world, group);
      for (const tick of monthStarts(100)) {
        economy = stepEconomy(economy, world, tick);
        if (!check) continue;
        const { provinces, food, wood, stone, authority, monthsRun, lastMonth } = economy;
        const inBounds = [food, wood, stone, authority, monthsRun, ...provinces.flatMap(({ id, pop, carry }) => [id, pop, carry])]
          .every((value) => Number.isSafeInteger(value) && value >= 0);
        expect(inBounds && Object.values(lastMonth).every(Number.isSafeInteger), `tick ${tick}`).toBe(true);
        expect(authority).toBeLessThanOrEqual(authorityCap(economy));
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

  it('scales the authority cap by owned province count', () => {
    const world = tiny(plains, Array.from({ length: 10 }, () => ({})));
    expect(authorityCap(newEconomy(world, [0, 1, 2]))).toBe(8_000);
    expect(authorityCap(newEconomy(world, Array.from({ length: 10 }, (_, i) => i)))).toBe(15_000);
  });

  it('burns winter firewood before clamping and raises disease risk when wood runs out', () => {
    const world = tiny({ ...plains, wood: 0 });
    const base = newEconomy(world, [0]);
    expect(winterFirewood('spring', 90)).toBe(0);
    expect(winterFirewood('winter', 90)).toBe(900);

    const warm = stepEconomy({ ...base, wood: 1_500 }, world, 275);
    expect(warm.wood).toBe(600);
    expect(warm.lastMonth.wood).toBe(-900);

    // Cold winter: 90 people need 900 wood, only 500 available -> wood goes to 0 and disease chance gets +20 per mille.
    expect(diseaseChance(90, 220, 'winter', false)).toBe(25);
    expect(diseaseChance(90, 220, 'winter', true)).toBe(45);
    const coldWorld = tiny({ ...plains, wood: 0 }, [{}], 'disease-273'); // draw 24: safe without cold (24 >= 25? no 24 < 25).
    const coldCheckWorld = tiny({ ...plains, wood: 0 }, [{}], 'disease-111'); // draw 25: safe at 25, hits with cold (+20 => 45)!
    const safeWinter = stepEconomy({ ...newEconomy(coldCheckWorld, [0]), food: 17_000, wood: 900 }, coldCheckWorld, 275);
    const coldWinter = stepEconomy({ ...newEconomy(coldCheckWorld, [0]), food: 17_000, wood: 899 }, coldCheckWorld, 275);
    expect(safeWinter.events.filter(({ kind }) => kind === 'disease')).toEqual([]);
    expect(coldWinter.wood).toBe(0);
    expect(coldWinter.events.filter(({ kind }) => kind === 'disease')).toEqual([{ kind: 'disease', tick: 275, province: 0, deaths: 8 }]);
    void coldWorld;
  });

  it('applies diminishing authority returns to completed shrines: floor(100/k)', () => {
    const world = tiny(plains, [{}, {}, {}, {}]);
    const base = newEconomy(world, [0, 1, 2, 3]);
    const withShrines = (count: number): Economy => ({
      ...base,
      provinces: base.provinces.map((p, i) => ({
        ...p,
        slots: i < count ? [{ building: 'shrine', monthsLeft: 0 }] : p.slots,
      })),
    });
    expect([0, 1, 2, 3, 4].map((n) => shrineAuthority(withShrines(n)))).toEqual([0, 100, 150, 183, 208]);
  });

  it('grows building slots when town tier rises and never shrinks existing slots', () => {
    const world = tiny(plains, [{ cellCount: 150 }]);
    const base = newEconomy(world, [0]);
    const start: Economy = {
      ...base,
      provinces: [{ ...base.provinces[0]!, pop: 59, carry: 120_000, slots: [{ building: 'farm', monthsLeft: 0 }, null] }],
    };
    const village = stepEconomy(start, world, 31);
    expect(village.provinces[0]!.pop).toBe(60);
    expect(village.provinces[0]!.slots).toEqual([{ building: 'farm', monthsLeft: 0 }, null, null]);

    const nearTown: Economy = {
      ...village,
      provinces: [{ ...village.provinces[0]!, pop: 149, carry: 220_000 }],
    };
    const town = stepEconomy(nearTown, world, 61);
    expect(town.provinces[0]!.pop).toBe(151);
    expect(town.provinces[0]!.slots).toHaveLength(4);

    // Shrinking population below 60 keeps existing slots intact.
    const shrunk = stepEconomy({
      ...town,
      food: 0,
      provinces: [{ ...town.provinces[0]!, pop: 40, carry: 0 }],
    }, world, 92);
    expect(shrunk.provinces[0]!.pop).toBeLessThan(60);
    expect(shrunk.provinces[0]!.slots).toHaveLength(4);
    expect(shrunk.provinces[0]!.slots[0]).toEqual({ building: 'farm', monthsLeft: 0 });
  });
});
