import { describe, expect, it } from 'vitest';
import { monthBreakdown } from '../../src/game/breakdown';
import { startBuilding, type BuildingId } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceDef, resolveChoice } from '../../src/game/choices';
import { newEconomy, provinceReport, totalPop, WATER_CAPACITY, type Economy } from '../../src/game/economy';
import { projectedSettlement } from '../../src/game/governance';
import { holdFeast } from '../../src/game/feast';
import { discoverFinds } from '../../src/game/finds';
import { newScouts } from '../../src/game/scouts';
import { canSendSettlers, sendSettlers, settleTargetError } from '../../src/game/settlers';
import { pickStartGroup } from '../../src/game/start';
import { startVisibility } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { stepDay, type DayState } from '../../src/ui/sessionStep';

const YEARS = 15;
const YEAR_DAYS = MONTH_DAYS.reduce((sum, days) => sum + days, 0);
const BUILD_ORDER = ['granary', 'farm', 'shrine', 'quarry'] as const satisfies readonly BuildingId[];

function trySettle(state: DayState, world: World, tick: number): void {
  const { eco, vis, settlers } = state;
  const claimed = new Set(settlers.map(({ target }) => target));
  const frontier = [...new Set(eco.provinces.flatMap(({ id }) => world.provinces[id]!.neighbors))]
    .filter((target) => !claimed.has(target) && settleTargetError(eco, world, vis, target) === null)
    .map((target) => {
      const province = world.provinces[target]!;
      const capacity = world.biomes.find(({ id }) => id === province.biome)?.economy?.capacity ?? 0;
      return { target, capacity: capacity + (province.coastal || province.lakeside ? WATER_CAPACITY : 0) };
    }).sort((a, b) => b.capacity - a.capacity || a.target - b.target);
  for (const { target } of frontier) {
    // Spend the largest village's surplus first, so a young settlement is not emptied at 30.
    const ordered = state.eco.provinces
      .filter(({ id }) => canSendSettlers(state.eco, state.settlers, id) === null)
      .sort((a, b) => b.pop - a.pop || a.id - b.id);
    if (ordered.length === 0) return;
    for (const { id: home } of ordered) {
      const plan = projectedSettlement(state.eco, world, [...state.settlers.map(g => g.target), target], home);
      if (plan.overload > 0) continue;
      const order = sendSettlers(state.eco, world, vis, state.settlers, home, target, tick);
      if (typeof order === 'string') continue;
      ({ eco: state.eco, groups: state.settlers } = order);
      break;
    }
  }
}

function buildWhatFits(eco: Economy, world: World): Economy {
  for (const { id, slots } of eco.provinces) {
    const slot = slots.indexOf(null);
    if (slot < 0) continue;
    for (const building of BUILD_ORDER) {
      // Give each province at most one building of each kind.
      if (slots.some((entry) => entry?.building === building)) continue;
      const result = startBuilding(eco, world, id, slot, building);
      if (typeof result === 'string') continue;
      eco = result;
      break;
    }
  }
  return eco;
}

function yearSnapshot(eco: Economy, year: number, unrest: number, famine: number, deaths: number) {
  return {
    year, pop: totalPop(eco), provinces: eco.provinces.length,
    authority: eco.authority / 100, food: eco.food / 100, stone: eco.stone / 100, wood: eco.wood / 100,
    unrest, famine, deaths,
  };
}

function playMidgame(world: World) {
  const start = pickStartGroup(world);
  const vis = startVisibility(world, start);
  const initialEco = discoverFinds(newEconomy(world, start), world, vis, 0);
  let state: DayState = { eco: initialEco, vis, settlers: [], scouts: newScouts() };
  const years: ReturnType<typeof yearSnapshot>[] = [];
  const founded = new Map<number, number>();
  const peak = new Map<number, number>();
  let earlyVillages: { id: number; foundedDay: number; pop: number; peak: number; cap: number }[] = [];
  let unrest = 0, famine = 0, deaths = 0;
  let unrestStreak = 0, longestUnrest = 0;
  let choices = 0, feasts = 0;

  for (let tick = 0; tick <= YEARS * YEAR_DAYS; tick++) {
    const before = state.eco;
    if (tick > 0) {
      const next = stepDay(state, world, tick);
      state = { eco: next.eco, vis: next.vis, scouts: next.scouts, settlers: next.settlers };
    }
    const { eco } = state;
    const newMonth = eco.monthsRun !== before.monthsRun;
    for (const { id } of eco.provinces.slice(before.provinces.length)) founded.set(id, tick);

    if (newMonth) {
      unrestStreak = eco.unrest ? unrestStreak + 1 : 0;
      longestUnrest = Math.max(longestUnrest, unrestStreak);
      if (eco.unrest) unrest++;
      // The bot sends settlers from any home at 35 people, so a snapshot at year 8 catches
      // villages right after a departure; their peak is what shows they are no longer stuck.
      for (const { id, pop } of eco.provinces) {
        const arrival = founded.get(id);
        if (arrival === undefined || arrival > 3 * YEAR_DAYS) continue;
        peak.set(id, Math.max(peak.get(id) ?? 0, pop));
      }
      if (eco.famineStreak > 0) {
        famine++;
        // The chronicle logs only the start of a streak. Get losses for this month from its pre-step stocks and flows.
        const { population } = monthBreakdown(before, world, tick - 1);
        deaths -= population.lines.find(({ key }) => key === 'starve')?.amount ?? 0;
      }
    }

    const { pending } = eco;
    if (pending !== null) {
      const option = choiceDef(pending.id).options.findIndex((effect) => canAfford(eco, pending.province, effect));
      const resolved = resolveChoice(eco, world, option, tick);
      if (typeof resolved === 'string') throw new Error(`choice ${pending.id}: ${resolved}`);
      state.eco = resolved;
      choices++;
    }

    if (tick > 0 && tick % YEAR_DAYS === 0) {
      const year = tick / YEAR_DAYS;
      years.push(yearSnapshot(state.eco, year, unrest, famine, deaths));
      unrest = famine = deaths = 0;
      if (year === 8) {
        earlyVillages = state.eco.provinces.flatMap(({ id, pop }) => {
          const arrival = founded.get(id);
          if (arrival === undefined || arrival > 3 * YEAR_DAYS) return [];
          return [{ id, foundedDay: arrival, pop, peak: peak.get(id) ?? pop, cap: provinceReport(state.eco, world, id)?.cap ?? 0 }];
        });
      }
    }

    if ((tick === 0 || newMonth) && tick < YEARS * YEAR_DAYS) {
      // No forecast, upkeep buffer, or resource reserves: spend as soon as the game permits it.
      trySettle(state, world, tick);
      const feast = holdFeast(state.eco);
      if (typeof feast !== 'string') {
        state.eco = feast;
        feasts++;
        // The feast can unlock a departure that was blocked by low authority.
        trySettle(state, world, tick);
      }
      state.eco = buildWhatFits(state.eco, world);
    }
  }

  return { years, earlyVillages, longestUnrest, choices, feasts };
}

describe('greedy midgame balance', () => {
  it.each(['1', '2'])('can grow without sustained famine or unrest on seed %s', (seed) => {
    const params = defaultParams(seed);
    params.options.size = 'small';
    const { years, earlyVillages, longestUnrest, choices, feasts } = playMidgame(generateWorld(params));
    const end = years[YEARS - 1]!;
    const famineDeaths = years.slice(9).reduce((sum, year) => sum + year.deaths, 0);
    console.log([
      `Seed ${seed}: year-end stocks; unrest and famine in months, deaths from famine only`,
      Object.keys(end).join('\t'),
      ...years.map((year) => Object.values(year).join('\t')),
      JSON.stringify({ longestUnrest, famineDeathsYears10To15: famineDeaths, earlyVillagesAtYear8: earlyVillages, choices, feasts }),
    ].join('\n'));

    const failures: string[] = [];
    if (end.provinces < 12) failures.push(`Year 15: ${end.provinces} provinces (need at least 12)`);
    if (end.pop < 550) failures.push(`Year 15: ${end.pop} people (need at least 550)`);
    if (famineDeaths > 15) failures.push(`Years 10–15: ${famineDeaths} famine deaths (limit 15)`);
    if (longestUnrest > 24) failures.push(`Longest unrest: ${longestUnrest} consecutive months (limit 24)`);
    if (!earlyVillages.some(({ peak }) => peak >= 30)) {
      failures.push(`No province founded by year 3 reached 30 people by year 8: ${JSON.stringify(earlyVillages)}`);
    }
    expect(failures, `Seed ${seed} balance targets`).toEqual([]);
  }, 60_000);
});
