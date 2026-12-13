import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { BUILDINGS, slotCount } from '../../src/game/buildings';
import {
  canBuild, foodCap, newEconomy, provinceReport, startBuilding, stepEconomy, type ProvinceEco,
} from '../../src/game/economy';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function setup(cellCount = 450) {
  const biome: BiomeDef = {
    id: 'test_land', nameKey: 'biome.test_land', kind: 'land', fantasy: false,
    color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
    economy: { food: 200, wood: 20, stone: 10, capacity: 120, travelDays: 3, ways: ['fields'] },
  };
  const provinces: Province[] = [0, 1, 2].map((id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
    biome: biome.id, cellCount, coastal: false, lakeside: false,
  }));
  // Only the world fields read by the economy are needed here.
  const world = { params: defaultParams('1'), biomes: [biome], provinces } as World;
  const eco = newEconomy(world, [0, 1]);
  return { world, eco };
}

/** Construction now advances on every economic day, not on sparse month boundaries. */
function advance(eco: ReturnType<typeof newEconomy>, world: World, from: number, through: number) {
  for (let tick = from; tick <= through; tick++) eco = stepEconomy(eco, world, tick);
  return eco;
}

describe('buildings', () => {
  it.each([[0, 1], [149, 1], [150, 2], [299, 2], [300, 3], [449, 3], [450, 4], [900, 4]])(
    'allocates %i cells to %i base slots and adds +1 for a village at 90 pop', (cells, slots) => {
      const { eco } = setup(cells);
      expect(slotCount(cells)).toBe(slots);
      expect(slotCount(cells, 60)).toBe(Math.min(6, slots + 1));
      expect(slotCount(cells, 150)).toBe(Math.min(6, slots + 2));
      expect(eco.provinces[0]?.slots).toEqual(Array<null>(Math.min(6, slots + 1)).fill(null));
      expect(eco.provinces[1]?.slots).toEqual(Array<null>(slots).fill(null));
    },
  );

  it('lists prices in whole units but pays the exact stock cost upfront without mutating the input', () => {
    const { world, eco } = setup();
    expect(BUILDINGS.find(({ id }) => id === 'granary')).toMatchObject({ wood: 50, stone: 0 });
    const funded = { ...eco, wood: 5_000 };
    const before = structuredClone(funded);
    expect(canBuild(funded, world, 0, 2, 'granary')).toBeNull();
    const started = startBuilding(funded, world, 0, 2, 'granary');
    if (typeof started === 'string') throw new Error(started);
    expect(started).not.toBe(funded);
    expect(started).toMatchObject({ wood: 0, stone: 0, food: funded.food, events: [] });
    expect(started.provinces[0]?.slots).toEqual([null, null, { building: 'granary', monthsLeft: 3 }, null, null]);
    expect(started.provinces[1]).toEqual(before.provinces[1]);
    expect(funded).toEqual(before);
  });

  it.each([
    { province: 2, slot: 0, building: 'farm', wood: 5_000, stone: 0, error: 'notOwn' },
    { province: 0, slot: -1, building: 'farm', wood: 5_000, stone: 0, error: 'badSlot' },
    { province: 0, slot: 5, building: 'farm', wood: 5_000, stone: 0, error: 'badSlot' },
    { province: 0, slot: 0, building: 'farm', wood: 3_999, stone: 0, error: 'noWood' },
    { province: 0, slot: 0, building: 'granary', wood: 4_999, stone: 0, error: 'noWood' },
    { province: 0, slot: 0, building: 'shrine', wood: 3_999, stone: 1_000, error: 'noWood' },
    { province: 0, slot: 0, building: 'shrine', wood: 4_000, stone: 999, error: 'noStone' },
  ] as const)('rejects a build with $error without changing stocks or slots', ({ province, slot, building, wood, stone, error }) => {
    const { world, eco } = setup();
    const current = { ...eco, wood, stone };
    const before = structuredClone(current);
    expect(canBuild(current, world, province, slot, building)).toBe(error);
    expect(startBuilding(current, world, province, slot, building)).toBe(error);
    expect(current).toEqual(before);
  });

  it('only allows a quarry where the local biome yields stone', () => {
    const { world, eco } = setup();
    expect(canBuild(eco, world, 0, 0, 'quarry')).toBeNull();
    const biome = world.biomes[0]!;
    const noStone = { ...world, biomes: [{ ...biome, economy: { ...biome.economy!, stone: 0 } }] };
    expect(canBuild(eco, noStone, 0, 0, 'quarry')).toBe('noStoneHere');
    expect(startBuilding(eco, noStone, 0, 0, 'quarry')).toBe('noStoneHere');
    const withoutCatalog = { params: world.params, provinces: world.provinces } as World;
    expect(canBuild(eco, withoutCatalog, 0, 0, 'quarry')).toBe('noStoneHere');
  });

  it.each([1, 90])('adds 300 stone with %i people, once the quarry is complete', (pop) => {
    const { world, eco } = setup();
    const core = { ...eco.provinces[0]!, pop };
    const start = { ...eco, provinces: [core, eco.provinces[1]!] };
    const unfinished = startBuilding(start, world, 0, 0, 'quarry');
    if (typeof unfinished === 'string') throw new Error(unfinished);
    const baseStone = pop === 1 ? 0 : 150;
    expect(provinceReport(start, world, 0)?.produce.stone).toBe(baseStone);
    expect(provinceReport(unfinished, world, 0)?.produce.stone).toBe(baseStone);
    const day60 = advance(unfinished, world, 1, 60);
    if (pop === 1) {
      expect(day60.constructionQueue?.[0]?.doneDays).toBe(0);
      expect(day60.events.filter(e => e.kind === 'built')).toEqual([]);
    } else {
      expect(day60.events).toContainEqual({ kind: 'built', tick: 60, province: 0, building: 'quarry' });
    }
    // The effect of an already finished quarry remains independent of population.
    const without = advance(start, world, 1, 60);
    const complete = pop === 1 ? { ...without, provinces: without.provinces.map(p => p.id === 0
      ? { ...p, slots: [{ building: 'quarry' as const, monthsLeft: 0 }, ...p.slots.slice(1)] } : p) } : day60;
    expect(provinceReport(complete, world, 0)?.produce.stone)
      .toBe(provinceReport(without, world, 0)!.produce.stone + 300);
  });

  it('pays for and completes a shrine, then earns 100 hundredths of authority per month', () => {
    const { world, eco } = setup();
    const funded = { ...eco, wood: 4_000, stone: 1_000 };
    expect(BUILDINGS.find(({ id }) => id === 'shrine')).toMatchObject({ wood: 40, stone: 10, authority: 100 });
    const started = startBuilding(funded, world, 0, 0, 'shrine');
    if (typeof started === 'string') throw new Error(started);
    expect(started).toMatchObject({ wood: 0, stone: 0 });
    expect(started.provinces[0]?.slots[0]).toEqual({ building: 'shrine', monthsLeft: 3 });

    let withShrine = started;
    let without = funded;
    for (let tick = 1; tick <= 122; tick++) {
      withShrine = stepEconomy(withShrine, world, tick);
      without = stepEconomy(without, world, tick);
      if ([31, 61, 92, 122].includes(tick)) {
        expect(withShrine.lastMonth.authority - without.lastMonth.authority).toBe(tick >= 92 ? 100 : 0);
      }
    }
    expect(withShrine.events).toContainEqual({ kind: 'built', tick: 90, province: 0, building: 'shrine' });
    expect(canBuild(withShrine, world, 0, 1, 'shrine')).toBe('maxReached');
  });

  it('rejects a busy province, an occupied slot and a duplicate sawmill, but allows a different province', () => {
    const { world, eco } = setup();
    const started = startBuilding({ ...eco, wood: 20_000 }, world, 0, 0, 'sawmill');
    if (typeof started === 'string') throw new Error(started);
    expect(canBuild(started, world, 0, 1, 'farm')).toBe('busy');
    expect(startBuilding(started, world, 0, 1, 'farm')).toBe('busy');
    expect(canBuild(started, world, 1, 0, 'farm')).toBeNull();

    const april = advance(started, world, 1, 31);
    expect(canBuild(april, world, 0, 0, 'farm')).toBe('slotBusy');
    expect(startBuilding(april, world, 0, 0, 'farm')).toBe('slotBusy');
    expect(canBuild(april, world, 0, 1, 'sawmill')).toBe('maxReached');
    expect(startBuilding(april, world, 0, 1, 'sawmill')).toBe('maxReached');
  });

  it('finishes a farm after exactly 60 days and increases food yield only once built', () => {
    const { world, eco } = setup();
    const started = startBuilding(eco, world, 0, 0, 'farm');
    if (typeof started === 'string') throw new Error(started);
    const before = structuredClone(started);
    const day30 = advance(started, world, 1, 30);
    expect(day30.constructionQueue?.[0]?.doneDays).toBe(30);
    expect(day30.monthsRun).toBe(started.monthsRun);

    const april = stepEconomy(day30, world, 31);
    expect(april.provinces[0]?.slots[0]).toEqual({ building: 'farm', monthsLeft: 1 });
    expect(april.events.filter(({ kind }) => kind === 'built')).toEqual([]);
    const aprilReport = provinceReport(april, world, 0)!;
    expect(aprilReport.produce.food).toBe(aprilReport.foodWorkers * 60);

    const day59 = advance(april, world, 32, 59);
    expect(day59.provinces[0]?.slots[0]?.monthsLeft).toBe(1);
    const day60 = stepEconomy(day59, world, 60);
    expect(day60.provinces[0]?.slots[0]?.monthsLeft).toBe(0);
    const may = stepEconomy(day60, world, 61);
    expect(may.provinces[0]?.slots[0]).toEqual({ building: 'farm', monthsLeft: 0 });
    expect(may.events.filter(({ kind }) => kind === 'built')).toEqual([
      { kind: 'built', tick: 60, province: 0, building: 'farm' },
    ]);
    const mayReport = provinceReport(may, world, 0)!;
    expect(mayReport.produce.food).toBe(mayReport.foodWorkers * 75);
    expect(mayReport.produce.food).toBeGreaterThan(aprilReport.produce.food);
    expect(april.provinces[0]?.slots[0]?.monthsLeft).toBe(1);
    expect(started).toEqual(before);
  });

  it('adds the farm bonuses together and multiplies them by the seasonal yield', () => {
    const { world, eco } = setup();
    const farms = {
      ...eco,
      provinces: eco.provinces.map<ProvinceEco>((province) => province.id === 0 ? {
        ...province,
        slots: [{ building: 'farm', monthsLeft: 0 }, { building: 'farm', monthsLeft: 0 }, null, null],
      } : province),
    };
    const core = provinceReport(farms, world, 0)!;
    const neighbor = provinceReport(farms, world, 1)!;
    expect(core.produce.food).toBe(core.foodWorkers * 90);
    expect(neighbor.produce.food).toBe(neighbor.foodWorkers * 60);
    const summer = { ...farms, season: 'summer' as const };
    expect(provinceReport(summer, world, 0)?.produce.food).toBe(core.foodWorkers * 210);
    expect(provinceReport(summer, world, 1)?.produce.food).toBe(neighbor.foodWorkers * 140);
  });

  it('adds completed housing bonuses to population capacity, ignoring unfinished housing', () => {
    const { world, eco } = setup();
    const one = startBuilding({ ...eco, wood: 20_000 }, world, 0, 0, 'housing');
    if (typeof one === 'string') throw new Error(one);
    expect(provinceReport(one, world, 0)?.cap).toBe(120);
    const may = advance(one, world, 1, 61);
    expect(provinceReport(may, world, 0)?.cap).toBe(150);

    const two = startBuilding(may, world, 0, 1, 'housing');
    if (typeof two === 'string') throw new Error(two);
    const july = advance(two, world, 62, 122);
    expect(provinceReport(july, world, 0)?.cap).toBe(180);
    expect(provinceReport(july, world, 1)?.cap).toBe(120);
  });

  it('adds 20,000 hundredths to food storage only once a granary is built', () => {
    const { world, eco } = setup();
    const started = startBuilding(eco, world, 0, 0, 'granary');
    if (typeof started === 'string') throw new Error(started);
    let without = eco;
    let withGranary = started;
    for (let tick = 1; tick <= 92; tick++) {
      without = stepEconomy(without, world, tick);
      withGranary = stepEconomy(withGranary, world, tick);
      expect(foodCap(withGranary) - foodCap(without)).toBe(tick >= 90 ? 20_000 : 0);
    }
  });
});
