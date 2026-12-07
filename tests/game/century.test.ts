import { describe, expect, it } from 'vitest';
import { buildingDef, startBuilding, type BuildingId } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceDef, resolveChoice, rollChoice } from '../../src/game/choices';
import {
  FOOD_PER_PERSON, WATER_CAPACITY, authorityUpkeep, foodForecast, monthlyAuthority,
  newEconomy, report, stepEconomy, totalPop, type Economy,
} from '../../src/game/economy';
import {
  SETTLER_AUTHORITY, SETTLER_FOOD, SETTLER_POP, SETTLER_WOOD,
  canSendSettlers, sendSettlers, settleTargetError, stepSettlers, type Settlers,
} from '../../src/game/settlers';
import { discoverFinds } from '../../src/game/finds';
import { pickStartGroup } from '../../src/game/start';
import { startVisibility, updateVisibility } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const YEAR_DAYS = MONTH_DAYS.reduce((sum, days) => sum + days, 0);
const BUILD_ORDER = ['farm', 'granary'] as const satisfies readonly BuildingId[];

function sendNextSettlers(eco: Economy, world: World, vis: Uint8Array, groups: readonly Settlers[], tick: number) {
  const count = eco.provinces.length + groups.length;
  const addedUpkeep = authorityUpkeep(count + 1) - authorityUpkeep(count);
  // Account for both the new upkeep and the authority production lost while settlers travel.
  const nextBalance = monthlyAuthority(eco, world) - SETTLER_AUTHORITY - SETTLER_POP - addedUpkeep;
  if (nextBalance < 0) return null;

  const homes = eco.provinces.filter(({ id }) => canSendSettlers(eco, groups, id) === null);
  if (homes.length === 0) return null;

  const claimed = new Set(groups.map(({ target }) => target));
  // Prefer room to grow over whichever province happens to come first in the map data.
  const frontier = [...new Set(eco.provinces.flatMap(({ id }) => world.provinces[id]!.neighbors))]
    .filter((target) => !claimed.has(target) && settleTargetError(eco, world, vis, target) === null)
    .map((target) => {
      const province = world.provinces[target]!;
      const economy = world.biomes.find(({ id }) => id === province.biome)?.economy;
      const capacity = (economy?.capacity ?? 0) + (province.coastal || province.lakeside ? WATER_CAPACITY : 0);
      return { target, capacity };
    }).sort((a, b) => b.capacity - a.capacity || a.target - b.target);
  for (const { target } of frontier) {
    // Prefer a short trip from a neighbouring village, then try the other homes in founding order.
    const neighbors = world.provinces[target]!.neighbors;
    const ordered = [...homes.filter(({ id }) => neighbors.includes(id)),
      ...homes.filter(({ id }) => !neighbors.includes(id))];
    for (const { id: home } of ordered) {
      const order = sendSettlers(eco, world, vis, groups, home, target, tick);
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
  let choices = 0;
  let groups: Settlers[] = [];
  let year20 = 0;
  let year20Provinces = 0;
  let min = totalPop(eco);
  let settled = 0;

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
      ({ eco, groups } = stepSettlers(eco, world, vis, groups, tick));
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
    for (const province of eco.provinces) {
      const building = BUILD_ORDER.find((id) => !province.slots.some((slot) => slot?.building === id));
      if (!building) continue;
      const slot = province.slots.indexOf(null);
      if (slot < 0) continue;
      const result = startBuilding(eco, world, province.id, slot, building);
      if (typeof result !== 'string') {
        eco = result;
      } else if (province.id === start[0] && tick < YEAR_DAYS) {
        reservedWood = buildingDef(building).wood * 100;
      }
    }

    if (
      tick < 100 * YEAR_DAYS
      && eco.wood >= SETTLER_WOOD + reservedWood
      // Leave three months of food behind so a new village does not interrupt bonus growth.
      && eco.food >= SETTLER_FOOD + population * FOOD_PER_PERSON * 3
      && foodForecast(eco, world, tick) >= 9
    ) {
      const order = sendNextSettlers(eco, world, vis, groups, tick);
      if (order) ({ eco, groups } = order);
    }
    min = Math.min(min, totalPop(eco));
  }

  return {
    year20, year20Provinces, year100: totalPop(eco), min, settled, provinces: eco.provinces.length,
    finds: eco.knownFinds.length, goals: eco.goalsDone.length, choices,
  };
}

describe('living economy over a century', () => {
  it.each(['1', '2'])('keeps the tribe alive and bounded on seed %s', (seed) => {
    const params = defaultParams(seed);
    params.options.size = 'small';
    const result = playCentury(generateWorld(params));
    const context = `seed ${seed}: ${JSON.stringify(result)}`;
    expect(result.min, context).toBeGreaterThan(0);
    expect(result.settled, context).toBeGreaterThan(0);
    expect(result.choices, context).toBeGreaterThan(0);
    expect(result.goals, context).toBeGreaterThan(0);
    expect(result.year20Provinces, context).toBeGreaterThanOrEqual(8);
    expect(result.year20, context).toBeGreaterThanOrEqual(450);
    // The bot now reaches about 2,930 people by year 20; allow roughly 20% headroom.
    expect(result.year20, context).toBeLessThanOrEqual(3500);
    expect(result.year100, context).toBeGreaterThan(result.year20);
  }, 60_000);
});
