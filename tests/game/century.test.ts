import { describe, expect, it } from 'vitest';
import { buildingDef, startBuilding, type BuildingId } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceDef, resolveChoice, rollChoice } from '../../src/game/choices';
import { foodForecast, newEconomy, stepEconomy, totalPop, type Economy } from '../../src/game/economy';
import {
  SETTLER_FOOD, SETTLER_WOOD, canSendSettlers, sendSettlers, settleTargetError, stepSettlers, type Settlers,
} from '../../src/game/settlers';
import { discoverFinds } from '../../src/game/finds';
import { pickStartGroup } from '../../src/game/start';
import { startVisibility, updateVisibility } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const YEAR_DAYS = MONTH_DAYS.reduce((sum, days) => sum + days, 0);
const BUILD_ORDER = ['farm', 'granary'] as const satisfies readonly BuildingId[];

function sendNextSettlers(eco: Economy, world: World, vis: Uint8Array, tick: number) {
  const homes = eco.provinces.filter(({ id }) => canSendSettlers(eco, null, id) === null);
  if (homes.length === 0) return null;

  const frontier = new Set(eco.provinces.flatMap(({ id }) => world.provinces[id]!.neighbors));
  for (const target of frontier) {
    if (settleTargetError(eco, world, vis, target) !== null) continue;
    // Prefer a short trip from a neighbouring village, then try the other homes in founding order.
    const neighbors = world.provinces[target]!.neighbors;
    const ordered = [...homes.filter(({ id }) => neighbors.includes(id)),
      ...homes.filter(({ id }) => !neighbors.includes(id))];
    for (const { id: home } of ordered) {
      const order = sendSettlers(eco, world, vis, null, home, target, tick);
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
  let group: Settlers | null = null;
  let year20 = 0;
  let year20Provinces = 0;
  let min = totalPop(eco);
  let max = min;
  let settled = 0;

  for (let tick = 0; tick <= 100 * YEAR_DAYS; tick++) {
    const month = eco.monthsRun;
    eco = stepEconomy(eco, world, tick);
    if (eco.monthsRun !== month) eco = rollChoice(eco, { world, tick, scouts: 0 });
    const { pending } = eco;
    if (pending !== null) {
      const option = choiceDef(pending.id).options.findIndex((effect) => canAfford(eco, pending.province, effect));
      const resolved = resolveChoice(eco, world, option, tick);
      if (typeof resolved === 'string') throw new Error(`choice ${pending.id}: ${resolved}`);
      eco = resolved;
      choices++;
    }
    if (group !== null) {
      const count = eco.provinces.length;
      ({ eco, group } = stepSettlers(eco, world, vis, group, tick));
      if (eco.provinces.length > count) {
        settled++;
        vis = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), []);
        eco = discoverFinds(eco, world, vis, tick);
      }
    }
    const population = totalPop(eco);
    if (tick === 20 * YEAR_DAYS) {
      year20 = population;
      year20Provinces = eco.provinces.length;
    }
    max = Math.max(max, population);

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
      && group === null
      && eco.wood >= SETTLER_WOOD + reservedWood
      && eco.food >= SETTLER_FOOD + 20_000
      && foodForecast(eco, world, tick) >= 9
    ) {
      const order = sendNextSettlers(eco, world, vis, tick);
      if (order) ({ eco, group } = order);
    }
    min = Math.min(min, totalPop(eco));
  }

  return {
    year20, year20Provinces, year100: totalPop(eco), min, max, settled, provinces: eco.provinces.length,
    finds: eco.knownFinds.length, goals: eco.goalsDone.length, choices,
  };
}

describe('living economy over a century', () => {
  it.each(['1', '2'])('keeps the tribe alive and bounded on seed %s', (seed) => {
    const params = defaultParams(seed);
    params.options.size = 'small';
    const result = playCentury(generateWorld(params));
    expect(result.min, `seed ${seed}: ${JSON.stringify(result)}`).toBeGreaterThan(0);
    expect(result.settled, `seed ${seed}: ${JSON.stringify(result)}`).toBeGreaterThan(0);
    expect(result.choices, `seed ${seed}: ${JSON.stringify(result)}`).toBeGreaterThan(0);
    expect(result.goals, `seed ${seed}: ${JSON.stringify(result)}`).toBeGreaterThan(0);
    expect(result.max, `seed ${seed}: ${JSON.stringify(result)}`).toBeLessThan(3000);
    expect(result.year20, `seed ${seed}: ${JSON.stringify(result)}`).toBeGreaterThanOrEqual(250);
    expect(result.year20, `seed ${seed}: ${JSON.stringify(result)}`).toBeLessThanOrEqual(1200);
    expect(result.year100, `seed ${seed}: ${JSON.stringify(result)}`).toBeGreaterThan(result.year20);
  }, 60_000);
});
