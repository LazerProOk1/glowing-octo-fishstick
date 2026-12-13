import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { stepTribes } from '../../src/game/ai';
import { buildingDef, startBuilding, type BuildingId } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceDef, resolveChoice, rollChoice } from '../../src/game/choices';
import {
  FOOD_PER_PERSON, WATER_CAPACITY, foodForecast, monthlyAuthority,
  newEconomy, report, stepEconomy, totalPop, type Economy,
} from '../../src/game/economy';
import {
  SETTLER_AUTHORITY, SETTLER_FOOD, SETTLER_POP, SETTLER_WOOD,
  canSendSettlers, sendSettlers, settleTargetError, stepSettlers, type Settlers,
} from '../../src/game/settlers';
import { governance, projectedSettlement, upkeepForGovernance } from '../../src/game/governance';
import { discoverFinds } from '../../src/game/finds';
import { ownersArray } from '../../src/game/owners';
import { pickStartGroup } from '../../src/game/start';
import { spawnTribes } from '../../src/game/tribes';
import { startVisibility, updateVisibility } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

const YEAR_DAYS = MONTH_DAYS.reduce((sum, days) => sum + days, 0);
const BUILD_ORDER = ['farm', 'granary'] as const satisfies readonly BuildingId[];
const CENTURY_BUDGET_MS = 60_000;

function sendNextSettlers(
  eco: Economy, world: World, vis: Uint8Array, groups: readonly Settlers[], tick: number, owners: Int16Array,
) {
  const current = governance(eco, world);
  const nextBalance = monthlyAuthority(eco, world) - SETTLER_AUTHORITY - SETTLER_POP;
  if (nextBalance < 0) return null;

  const homes = eco.provinces.filter(p => (p.control ?? 100) >= 70 && canSendSettlers(eco, groups, p.id) === null);
  if (homes.length === 0) return null;

  const claimed = new Set(groups.map(({ target }) => target));
  // Prefer room to grow over whichever province happens to come first in the map data.
  const frontier = [...new Set(eco.provinces.flatMap(({ id }) => world.provinces[id]!.neighbors))]
    .filter((target) => !claimed.has(target) && settleTargetError(eco, world, vis, target, owners) === null)
    .map((target) => {
      const province = world.provinces[target]!;
      const economy = world.biomes.find(({ id }) => id === province.biome)?.economy;
      const capacity = (economy?.capacity ?? 0) + (province.coastal || province.lakeside ? WATER_CAPACITY : 0);
      return { target, capacity };
    }).sort((a, b) => b.capacity - a.capacity || a.target - b.target);
  for (const { target } of frontier) {
    const plan = projectedSettlement(eco, world, [...claimed, target], homes[0]!.id);
    if (plan.overload > 0 || nextBalance < upkeepForGovernance(plan) - upkeepForGovernance(current)) continue;
    // Prefer a short trip from a neighbouring village, then try the other homes in founding order.
    const neighbors = world.provinces[target]!.neighbors;
    const ordered = [...homes.filter(({ id }) => neighbors.includes(id)),
      ...homes.filter(({ id }) => !neighbors.includes(id))];
    for (const { id: home } of ordered) {
      const order = sendSettlers(eco, world, vis, groups, home, target, tick, owners);
      if (typeof order !== 'string') return order;
    }
  }
  return null;
}

function playCentury(world: World) {
  const start = pickStartGroup(world);
  let eco = newEconomy(world, start);
  let vis = startVisibility(world, start);
  eco = discoverFinds(eco, world, vis, 0);
  let tribes = spawnTribes(world, start);
  const tribeCount = tribes.length;
  let choices = 0;
  let groups: Settlers[] = [];
  let year20 = 0;
  let year20Provinces = 0;
  let min = totalPop(eco);
  let settled = 0;
  const snapshots = [];
  let ownedCount = 0;
  let lastAttemptEco: Economy | undefined;

  for (let tick = 0; tick <= 100 * YEAR_DAYS; tick++) {
    const month = eco.monthsRun;
    eco = stepEconomy(eco, world, tick);
    if (eco.monthsRun !== month) eco = rollChoice(eco, { world, tick, scouts: 0 });
    const { pending } = eco;
    let choiceArrivals = 0;
    if (pending !== null) {
      const { options } = choiceDef(pending.id);
      const option = options.findIndex((effect) => canAfford(eco, pending.province, effect));
      const resolved = resolveChoice(eco, world, option, tick);
      if (typeof resolved === 'string') throw new Error(`choice ${pending.id}: ${resolved}`);
      choiceArrivals = Math.max(0, options[option]?.pop ?? 0);
      eco = resolved;
      choices++;
    }
    if (groups.length > 0) {
      const count = eco.provinces.length;
      ({ eco, groups } = stepSettlers(eco, world, vis, groups, tick, ownersArray({ eco, tribes, vis })));
      if (eco.provinces.length > count) {
        settled += eco.provinces.length - count;
        vis = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), []);
        eco = discoverFinds(eco, world, vis, tick);
      }
    }
    const population = totalPop(eco);
    if (eco.monthsRun !== month) {
      const capacity = eco.provinces.reduce((sum, province) => sum + report(world, province, eco.season).cap, 0);
      // People who join after the monthly population update have not faced its overcrowding check yet.
      expect(population, `seed ${eco.seed}, month ${eco.monthsRun}, capacity ${capacity}, choice arrivals ${choiceArrivals}`)
        .toBeLessThanOrEqual(capacity + choiceArrivals);
    }
    if (tick === 20 * YEAR_DAYS) {
      year20 = population;
      year20Provinces = eco.provinces.length;
    }

    let reservedWood = 0;
    const management = governance(eco, world);
    for (const province of eco.provinces) {
      const slot = province.slots.indexOf(null);
      if (slot < 0 || province.slots.some(s => (s?.monthsLeft ?? 0) > 0)) {
        // Preserve the initial food-building reserve even while the capital is busy.
        if (province.id === start[0] && tick < YEAR_DAYS && slot >= 0) {
          const pending = BUILD_ORDER.find(id => !province.slots.some(s => s?.building === id));
          if (pending) reservedWood = buildingDef(pending).wood * 100;
        }
        continue;
      }
      const local = report(world, province, eco.season);
      const order: readonly BuildingId[] = management.burden + 2 >= management.capacity
        ? [...BUILD_ORDER, 'shrine', ...(province.pop * 100 >= local.cap * 85 ? ['housing' as const] : [])]
        : [...BUILD_ORDER, ...(province.pop * 100 >= local.cap * 85 ? ['housing' as const] : [])];
      for (const candidate of order.filter(id => !province.slots.some(s => s?.building === id))) {
        const result = startBuilding(eco, world, province.id, slot, candidate);
        if (typeof result !== 'string') { eco = result; break; }
        if (province.id === start[0] && tick < YEAR_DAYS) { reservedWood = buildingDef(candidate).wood * 100; break; }
      }
    }

    if (eco !== lastAttemptEco) {
      lastAttemptEco = eco;
      if (
        tick < 100 * YEAR_DAYS
        && eco.wood >= SETTLER_WOOD + reservedWood
        // Leave three months of food behind so a new village does not interrupt bonus growth.
        && eco.food >= SETTLER_FOOD + population * FOOD_PER_PERSON * 3
        && foodForecast(eco, world, tick) >= 9
      ) {
        const order = sendNextSettlers(eco, world, vis, groups, tick, ownersArray({ eco, tribes, vis }));
        if (order) ({ eco, groups } = order);
      }
    }
    tribes = stepTribes(tribes, world, eco, vis, groups, tick);
    const count = tribes.reduce((sum, tribe) => sum + tribe.eco.provinces.length, eco.provinces.length);
    if (count !== ownedCount) {
      ownedCount = count;
      const seen = new Set<number>();
      for (const economy of [eco, ...tribes.map(({ eco }) => eco)]) {
        for (const { id } of economy.provinces) {
          if (seen.has(id)) throw new Error(`seed ${eco.seed}, day ${tick}: overlapping province ${id}`);
          seen.add(id);
        }
      }
    }
    if (tick === 10 * YEAR_DAYS || tick === 20 * YEAR_DAYS || tick === 30 * YEAR_DAYS) {
      snapshots.push({
        year: tick / YEAR_DAYS, player: { population: totalPop(eco), provinces: eco.provinces.length },
        tribes: tribes.map(({ id, eco }) => ({ id, population: totalPop(eco), provinces: eco.provinces.length, capacity: governance(eco, world).capacity })),
      });
    }
    min = Math.min(min, totalPop(eco));
  }

  return {
    year20, year20Provinces, year100: totalPop(eco), min, settled, provinces: eco.provinces.length,
    finds: eco.knownFinds.length, goals: eco.goalsDone.length, choices, tribeCount, snapshots,
  };
}

/** 5,000 connected land provinces guarantee the spawn cap in a reproducible stress run. */
function crowdedWorld(): World {
  const width = 100, height = 50;
  const provinces: Province[] = Array.from({ length: width * height }, (_, id) => {
    const x = id % width, y = Math.floor(id / width);
    const neighbors = [];
    if (x > 0) neighbors.push(id - 1);
    if (x + 1 < width) neighbors.push(id + 1);
    if (y > 0) neighbors.push(id - width);
    if (y + 1 < height) neighbors.push(id + width);
    return {
      id, neighbors, biome: x % 3 === 0 ? 'hills' : x % 3 === 1 ? 'forest' : 'plains',
      center: { x, y }, water: null, isLand: true, coastal: true, lakeside: false, cellCount: 320,
    };
  });
  return { params: defaultParams('century-20'), biomes: BASE_BIOMES, provinces } as World;
}

function expectTribesToGrow(result: ReturnType<typeof playCentury>, context: string): void {
  if (process.env.CENTURY_REPORT === '1') {
    console.table(result.snapshots.map(({ year, player, tribes }) => ({
      year,
      playerPopulation: player.population,
      playerProvinces: player.provinces,
      tribes: tribes.length,
      tribePopulation: tribes.reduce((sum, { population }) => sum + population, 0),
      tribeProvincesById: tribes.map(({ id, provinces }) => `${id}:${provinces}`).join(', '),
    })));
  }
  const year30 = result.snapshots.find(({ year }) => year === 30)!;
  const detail = `${context}; year 30: ${JSON.stringify(year30)}`;
  for (const tribe of year30.tribes) {
    expect(tribe.population, detail).toBeGreaterThan(0);
    expect(tribe.provinces, detail).toBeGreaterThanOrEqual(3);
    // The specification replaces the arbitrary AI-only cap with shared capacity.
    expect(tribe.provinces, detail).toBeLessThanOrEqual(tribe.capacity + 1);
  }
}

describe('living economy over a century', () => {
  it.each(['1', '2'])('keeps the tribe alive and bounded on seed %s', (seed) => {
    const params = defaultParams(seed);
    params.options.size = 'small';
    const result = playCentury(generateWorld(params));
    const context = `seed ${seed}: ${JSON.stringify(result)}`;
    expect(result.tribeCount, context).toBeGreaterThanOrEqual(8);
    expectTribesToGrow(result, context);
    expect(result.min, context).toBeGreaterThan(0);
    expect(result.settled, context).toBeGreaterThan(0);
    expect(result.choices, context).toBeGreaterThan(0);
    expect(result.goals, context).toBeGreaterThan(0);
    expect(result.year20Provinces, context).toBeGreaterThanOrEqual(8);
    expect(result.year20, context).toBeGreaterThanOrEqual(450);
    // The bot now reaches about 2,930 people by year 20; allow roughly 20% headroom.
    expect(result.year20, context).toBeLessThanOrEqual(3500);
    expect(result.year100, context).toBeGreaterThan(result.year20);
  }, CENTURY_BUDGET_MS);

  it('runs a century with 20 active neighbours within the budget', () => {
    const start = performance.now();
    const result = playCentury(crowdedWorld());
    const elapsed = performance.now() - start;
    const context = `20-tribe run: ${JSON.stringify(result)}`;
    expect(result.tribeCount, context).toBe(20);
    expectTribesToGrow(result, context);
    expect(result.min, context).toBeGreaterThan(0);
    expect(elapsed, context).toBeLessThan(CENTURY_BUDGET_MS);
  }, CENTURY_BUDGET_MS);
});
