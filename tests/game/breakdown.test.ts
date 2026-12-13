import { governance, governanceUpkeep } from '../../src/game/governance';
import { describe, expect, it } from 'vitest';
import { monthBreakdown, provinceBreakdown } from '../../src/game/breakdown';
import { MONTH_DAYS } from '../../src/game/calendar';
import {
  authorityCap, materialCap, monthlyAuthority, newEconomy, provinceReport, setWay, stepEconomy, totalPop, type Economy,
} from '../../src/game/economy';
import { findsOf } from '../../src/game/finds';
import { pickStartGroup } from '../../src/game/start';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

function small(seed: string): World {
  const params = defaultParams(seed);
  return generateWorld({ ...params, options: { ...params.options, size: 'small' } });
}

/** Month starts after tick 0, with the tick that precedes each one. */
function* months(count: number): Generator<{ before: number; at: number }> {
  let tick = 0;
  for (let i = 0; i < count; i++) {
    const at = tick + MONTH_DAYS[(i + 2) % 12]!;
    yield { before: tick, at };
    tick = at;
  }
}

/** Start group plus every province with a find, all known: salt, flint and upkeep beyond three. */
function crowdedState(world: World): Economy {
  const eco = newEconomy(world, pickStartGroup(world));
  const finds = [...findsOf(world).keys()].filter((id) => !eco.provinces.some((p) => p.id === id)).slice(0, 6);
  return {
    ...eco,
    provinces: [...eco.provinces, ...finds.map((id) => ({ ...eco.provinces[0]!, id, pop: 25, carry: 0, settling: 4 }))],
    knownFinds: [...findsOf(world).keys()].sort((a, b) => a - b),
    food: 140000,
  };
}

function scenarios(world: World): Record<string, Economy> {
  const start = newEconomy(world, pickStartGroup(world));
  const [first, second] = start.provinces;
  const retrain = setWay({ ...start, food: 30000 }, world, first!.id, first!.way === 'fields' ? 'forage' : 'fields');
  return {
    start,
    spoilage: { ...start, food: 90000 },
    famine: { ...start, food: 3000 },
    retrain: typeof retrain === 'string' ? start : retrain,
    settling: { ...start, provinces: start.provinces.map((p) => p.id === second!.id ? { ...p, settling: 6 } : p) },
    finds: crowdedState(world),
    building: {
      ...start,
      provinces: start.provinces.map((p, i) => i === 0 ? { ...p, slots: [{ building: 'granary', monthsLeft: 1 }, ...p.slots.slice(1)] } : p),
    },
  };
}

/** Give production in every resource and ample room for growth, regardless of the start biome. */
function productiveWorld(): World {
  const world = small('1');
  return {
    ...world,
    biomes: world.biomes.map((biome) => biome.economy
      ? { ...biome, economy: { ...biome.economy, capacity: 300, food: 200, wood: 100, stone: 100 } }
      : biome),
  };
}

describe('monthBreakdown', () => {
  it('uses the same food consumption for 30 warriors as a monthly economy step', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    const projection = monthBreakdown(eco, world, 30, 30);
    const next = stepEconomy(eco, world, 31, false, 30);
    expect(projection.food.lines).toContainEqual({ key: 'armyEat', amount: -3000, detail: { people: 30 } });
    expect(projection.food.total).toBe(next.food - eco.food);
  });

  for (const seed of ['1', '2']) {
    const world = small(seed);
    for (const [name, initial] of Object.entries(scenarios(world))) {
      it(`totals equal the next stepEconomy change (seed ${seed}, ${name})`, () => {
        let eco = initial;
        let checked = 0;
        for (const { before, at } of months(30)) {
          const breakdown = monthBreakdown(eco, world, before);
          for (const key of ['food', 'wood', 'stone', 'authority', 'population'] as const) {
            expect(breakdown[key].total, key).toBe(breakdown[key].lines.reduce((sum, line) => sum + line.amount, 0));
          }
          const next = stepEconomy(eco, world, at);
          // Disease draws and goal rewards are not part of the monthly numbers.
          const exceptional = next.events.some((e) => e.tick === at && (e.kind === 'disease' || e.kind === 'goalDone'));
          if (!exceptional) {
            expect(breakdown.food.total, `food @${at}`).toBe(next.food - eco.food);
            expect(breakdown.wood.total, `wood @${at}`).toBe(next.wood - eco.wood);
            expect(breakdown.stone.total, `stone @${at}`).toBe(next.stone - eco.stone);
            expect(breakdown.authority.total, `authority @${at}`).toBe(next.authority - eco.authority);
            expect(breakdown.population.total, `pop @${at}`).toBe(totalPop(next) - totalPop(eco));
            checked++;
          }
          eco = next;
        }
        expect(checked).toBeGreaterThan(10);
      });
    }
  }

  it('names the lines the player sees: ways, eating, spoilage, upkeep, finds', () => {
    const world = small('1');
    const eco = crowdedState(world);
    const breakdown = monthBreakdown({ ...eco, food: 140000 }, world, 0);
    const keys = (lines: { key: string }[]) => lines.map((line) => line.key);
    expect(keys(breakdown.food.lines)).toEqual(expect.arrayContaining(['way', 'eat', 'spoil', 'settling']));
    expect(breakdown.food.lines.find((line) => line.key === 'eat')).toMatchObject({ amount: -totalPop(eco) * 100 });
    expect(breakdown.authority.lines.map((line) => line.key)).toEqual(expect.arrayContaining(['people', 'finds', 'upkeep']));
    expect(breakdown.authority.lines.find((line) => line.key === 'upkeep')?.detail).toEqual({ burden: governance(eco, world).burden, capacity: governance(eco, world).capacity });
    // Lines with nothing to say are dropped; the disease risk is always shown.
    expect(breakdown.population.lines.at(-1)).toMatchObject({ key: 'disease', amount: 0 });
  });

  it('combines disconnected land and overload into one upkeep and matches the monthly change', () => {
    const base = productiveWorld();
    const provinces = base.provinces.filter(({ isLand }) => isLand).slice(0, 6);
    const world = {
      ...base,
      provinces: base.provinces.map((p) => {
        const i = provinces.indexOf(p);
        return i < 0 ? p : { ...p, neighbors: [provinces[i - 1]?.id, provinces[i + 1]?.id].filter((id) => id !== undefined) };
      }),
    };
    const eco = newEconomy(world, [0, 1, 4, 5].map((i) => provinces[i]!.id));
    const forecast = monthBreakdown(eco, world, 0).authority;
    expect(governance(eco, world)).toMatchObject({ burden: 10, capacity: 8, overload: 2 });
    expect(forecast.lines).toContainEqual({ key: 'upkeep', amount: -310, detail: { burden: 10, capacity: 8 } });
    expect(forecast.total).toBe(stepEconomy(eco, world, MONTH_DAYS[2], false).lastMonth.authority);
    const near = { ...eco, provinces: eco.provinces.slice(0, -1) };
    expect(governanceUpkeep(near, world)).toBeLessThan(governanceUpkeep(eco, world));
  });

  it('adds a retrain penalty line after a change of way', () => {
    const world = small('1');
    const start = newEconomy(world, pickStartGroup(world));
    const id = start.provinces[0]!.id;
    const changed = setWay(start, world, id, start.provinces[0]!.way === 'fields' ? 'forage' : 'fields');
    if (typeof changed === 'string') return;
    const lines = monthBreakdown(changed, world, 0).food.lines;
    expect(lines.find((line) => line.key === 'retrain')?.amount ?? 0).toBeLessThanOrEqual(0);
  });

  it('explains shrine income and the authority shortfall that cuts all production', () => {
    const base = productiveWorld();
    const ids = base.provinces.filter(({ isLand }) => isLand).slice(0, 8).map(({ id }) => id);
    // Six direct neighbours and one disconnected province; no dependence on map generation topology.
    const world = { ...base, provinces: base.provinces.map(p => {
      const i = ids.indexOf(p.id);
      return i < 0 ? p : { ...p, neighbors: i === 0 ? ids.slice(1, 7) : i === 7 ? [] : [ids[0]!] };
    }) };
    const eco = newEconomy(world, ids);
    eco.authority = 0;
    eco.provinces = eco.provinces.map((p, i) => ({
      ...p, pop: i === 0 ? 8 : 9, way: 'fields',
      slots: i < 2 ? [{ building: 'shrine', monthsLeft: i }] : p.slots,
    }));
    const forecast = monthBreakdown(eco, world, 0);
    expect(forecast.authority.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'people', amount: 106, detail: { people: 71 } }),
      expect.objectContaining({ key: 'shrines', amount: 100 }),
      { key: 'upkeep', amount: -440, detail: { burden: 11, capacity: 7 } },
      { key: 'unrestAuthority', amount: 234 },
    ]));
    expect(forecast.authority.total).toBe(0);
    const next = stepEconomy(eco, world, MONTH_DAYS[2]);
    expect(next.unrest).toBe(true);
    // The shortfall offset is positive so that the section still sums to the actual change.
    const raw = monthlyAuthority(eco, world);
    expect(forecast.authority.total).toBe(Math.max(0, Math.min(authorityCap(eco), raw)) - eco.authority);
    for (const resource of ['food', 'wood', 'stone'] as const) {
      const line = forecast[resource].lines.find(({ key }) => key === 'unrest');
      expect(line?.amount).toBeLessThan(0);
      expect(line?.detail).toEqual({ percent: resource === 'food' ? 10 : 20 });
      expect(forecast[resource].total).toBe(next[resource] - eco[resource]);
    }
    const recovered = monthBreakdown({ ...eco, authority: 234, unrest: true }, world, 0);
    expect(recovered.food.lines.some(({ key }) => key === 'unrest')).toBe(false);
    expect(recovered.authority.total).toBe(-234);
  });

  it('separates ordinary growth from the bonus when opening stores cover two months of food', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    eco.provinces[0]!.pop = 145;
    eco.food = totalPop(eco) * 200;
    const forecast = monthBreakdown(eco, world, 0).population;
    expect(forecast.lines).toContainEqual({ key: 'growth', amount: 1 });
    expect(forecast.lines).toContainEqual({ key: 'plenty', amount: 1 });
    expect(forecast.total).toBe(2);
    expect(monthBreakdown({ ...eco, food: eco.food - 1 }, world, 0).population.total).toBe(1);
  });

  it('explains growth in a young settlement and counts actual crowding losses', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    const [young, crowded, nearlyFull] = eco.provinces;
    const cap = (id: number) => provinceReport(eco, world, id)!.cap;
    young!.pop = 12;
    young!.carry = cap(young!.id) * 700;
    crowded!.pop = cap(crowded!.id) + 1;
    nearlyFull!.pop = cap(nearlyFull!.id) - 1;
    eco.food = totalPop(eco) * 200;
    const lines = monthBreakdown(eco, world, 0).population.lines;
    expect(lines).toContainEqual({ key: 'plenty', amount: 1 });
    expect(lines).toContainEqual({ key: 'crowd', amount: -Math.ceil(crowded!.pop * 2 / 100), detail: { n: 1 } });
  });

  it('keeps unmet consumption separate from storage overflow and clamps existing materials', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    eco.provinces = eco.provinces.map((province) => ({ ...province, way: null }));
    eco.food = 150;
    eco.wood = materialCap(eco) + 1000;
    eco.stone = materialCap(eco) + 1000;
    const forecast = monthBreakdown(eco, world, 0);
    expect(forecast.food.lines).toContainEqual({ key: 'unmet', amount: 15850, detail: { people: 159 } });
    expect(forecast.food.lines.some(({ key }) => key === 'cap')).toBe(false);
    expect(forecast.food.total).toBe(-150);
    const next = stepEconomy(eco, world, MONTH_DAYS[2]);
    for (const resource of ['wood', 'stone'] as const) {
      expect(next[resource]).toBe(materialCap(next));
      expect(forecast[resource].total).toBe(next.lastMonth[resource]);
      expect(forecast[resource].total).toBeLessThan(-1000);
    }
  });

  it('lists projected arrivals and departures without changing total tribe population', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    eco.provinces[0]!.pop = 240;
    const forecast = monthBreakdown(eco, world, 0).population;
    expect(forecast.lines).toContainEqual({ key: 'movedIn', amount: 4 });
    expect(forecast.lines).toContainEqual({ key: 'movedOut', amount: -4 });
    expect(forecast.total).toBe(1);
  });

  it('explains winter firewood, cold disease risk when wood runs out, and diminishing shrines', () => {
    const world = productiveWorld();
    const base = newEconomy(world, pickStartGroup(world));
    // November tick = 245 (next month is December, winter).
    const warmWinter = monthBreakdown({ ...base, wood: 5_000 }, world, 245);
    expect(warmWinter.wood.lines).toContainEqual({ key: 'firewood', amount: -totalPop(base) * 10 });
    expect(warmWinter.population.lines.some(({ key }) => key === 'cold')).toBe(false);

    const noWoodWorld = {
      ...world,
      biomes: world.biomes.map((b) => b.economy ? { ...b, economy: { ...b.economy, wood: 0 } } : b),
    };
    const coldWinter = monthBreakdown({ ...base, wood: 500 }, noWoodWorld, 245);
    expect(coldWinter.wood.lines).toContainEqual({ key: 'firewood', amount: -500 });
    expect(coldWinter.wood.total).toBe(-500);
    expect(coldWinter.population.lines).toContainEqual({ key: 'cold', amount: 0 });
    expect(coldWinter.population.lines.at(-1)).toMatchObject({ key: 'disease', amount: 0, detail: { percent: 4 } });

    const shrines = {
      ...base,
      provinces: base.provinces.map((p, i) => ({
        ...p,
        slots: i < 2 ? [{ building: 'shrine' as const, monthsLeft: 0 }, ...p.slots.slice(1)] : p.slots,
      })),
    };
    expect(monthBreakdown(shrines, world, 0).authority.lines)
      .toContainEqual({ key: 'shrines', amount: 150, detail: { n: 2 } });
  });
});

describe('provinceBreakdown', () => {
  it('separates the completed quarry’s flat output from worker output and unrest', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    const province = eco.provinces[0]!;
    province.slots[0] = { building: 'quarry', monthsLeft: 1 };
    const before = provinceBreakdown(eco, world, province.id)!.stone;
    expect(before.lines.some(({ key }) => key === 'quarry')).toBe(false);
    province.slots[0].monthsLeft = 0;
    const calm = provinceBreakdown(eco, world, province.id)!.stone;
    expect(calm.lines).toContainEqual({ key: 'quarry', amount: 300 });
    expect(calm.total).toBe(before.total + 300);
    const unrest = provinceBreakdown({ ...eco, unrest: true }, world, province.id)!.stone;
    expect(unrest.total).toBe(Math.floor(calm.total * 80 / 100));
    const noStone = {
      ...world,
      biomes: world.biomes.map((biome) => biome.economy ? { ...biome, economy: { ...biome.economy, stone: 0 } } : biome),
    };
    expect(provinceBreakdown(eco, noStone, province.id)!.stone).toEqual({ total: 0, lines: [] });
  });

  it('matches the numbers of the province card', () => {
    const world = small('1');
    const eco = crowdedState(world);
    for (const { id } of eco.provinces) {
      const report = provinceReport(eco, world, id)!;
      const breakdown = provinceBreakdown(eco, world, id)!;
      expect(breakdown.food.total).toBe(report.produce.food - report.eat);
      expect(breakdown.wood.total).toBe(report.produce.wood);
      expect(breakdown.stone.total).toBe(report.produce.stone);
    }
    expect(provinceBreakdown(eco, world, -1)).toBeNull();
  });

  it('shows current unrest separately from settling penalties', () => {
    const world = productiveWorld();
    const eco = newEconomy(world, pickStartGroup(world));
    const province = eco.provinces[0]!;
    province.settling = 1;
    const calm = provinceBreakdown(eco, world, province.id)!;
    const unrest = provinceBreakdown({ ...eco, unrest: true }, world, province.id)!;
    for (const resource of ['food', 'wood', 'stone'] as const) {
      const penalty = unrest[resource].lines.find(({ key }) => key === 'unrest')?.amount ?? 0;
      expect(penalty).toBeLessThan(0);
      expect(unrest[resource].total).toBe(calm[resource].total + penalty);
      expect(unrest[resource].lines.find(({ key }) => key === 'settling'))
        .toEqual(calm[resource].lines.find(({ key }) => key === 'settling'));
    }
  });
});
