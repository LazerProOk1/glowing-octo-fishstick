import { describe, expect, it } from 'vitest';
import {
  disbandArmy, marchArmy, MAX_PLAYER_ARMIES, RECRUIT_SIZES, recruitArmy, setArmyTask,
  type Army, type RecruitSize,
} from '../../src/game/armies';
import { startBuilding, type BuildingId } from '../../src/game/buildings';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceOptions } from '../../src/game/choices';
import {
  FOOD_PER_PERSON, foodForecast, monthlyAuthority, newEconomy,
  totalPop, WATER_CAPACITY, type Economy,
} from '../../src/game/economy';
import { governance, projectedSettlement, upkeepForGovernance } from '../../src/game/governance';
import { holdFeast } from '../../src/game/feast';
import { discoverFinds } from '../../src/game/finds';
import { newScouts, hireScout, setScoutAuto } from '../../src/game/scouts';
import {
  canSendSettlers, sendSettlers, SETTLER_AUTHORITY, SETTLER_FOOD, SETTLER_WOOD,
  settleTargetError,
} from '../../src/game/settlers';
import { victoryProgress, type GameOutcome } from '../../src/game/outcome';
import { ownersArray } from '../../src/game/owners';
import { offerPeace, relationOf, WAR_COST } from '../../src/game/relations';
import { strength } from '../../src/game/strength';
import { pickStartGroup } from '../../src/game/start';
import { newStats } from '../../src/game/stats';
import { spawnTribes, type Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { stepDay, type SteppedDayState } from '../../src/ui/sessionStep';
import { performChoice, performWar } from '../../src/ui/tribeSession';

const YEARS = 100;
const YEAR_DAYS = MONTH_DAYS.reduce((sum, days) => sum + days, 0);
const BUILD_ORDER: readonly BuildingId[] = ['granary', 'farm', 'shrine', 'quarry'];
const LONG_BOT_BUDGET_MS = 60_000;

function trySettle(state: SteppedDayState, world: World, tick: number): boolean {
  const { eco, vis, settlers } = state;
  if (settlers.length > 0 || eco.provinces.length === 0) return false;
  const current = governance(eco, world);
  const netRate = monthlyAuthority(eco, world) - eco.authority;
  if (eco.authority < SETTLER_AUTHORITY || netRate < 100) return false;
  const pop = totalPop(eco);
  if (eco.wood < SETTLER_WOOD || eco.food < SETTLER_FOOD + pop * FOOD_PER_PERSON * 2) return false;
  if (foodForecast(eco, world, tick) < 6) return false;

  const homes = eco.provinces
    .filter(({ id }) => canSendSettlers(eco, settlers, id) === null)
    .sort((a, b) => b.pop - a.pop || a.id - b.id);
  if (homes.length === 0) return false;

  const owners = ownersArray(state);
  const frontier = [...new Set(eco.provinces.flatMap(({ id }) => world.provinces[id]!.neighbors))]
    .filter((target) => settleTargetError(eco, world, vis, target, owners) === null)
    .map((target) => {
      const province = world.provinces[target]!;
      const capacity = world.biomes.find(({ id }) => id === province.biome)?.economy?.capacity ?? 0;
      return { target, capacity: capacity + (province.coastal || province.lakeside ? WATER_CAPACITY : 0) };
    })
    .sort((a, b) => b.capacity - a.capacity || a.target - b.target);

  for (const { target } of frontier) {
    for (const { id: home } of homes) {
      const plan = projectedSettlement(eco, world, [target], home);
      if (plan.overload > 0 || netRate - (upkeepForGovernance(plan) - upkeepForGovernance(current)) < 100) continue;
      const order = sendSettlers(eco, world, vis, settlers, home, target, tick, owners);
      if (typeof order !== 'string') {
        state.eco = order.eco;
        state.settlers = order.groups;
        return true;
      }
    }
  }
  return false;
}

function maybeDeclareWar(state: SteppedDayState, world: World, tick: number): void {
  if (state.eco.authority < WAR_COST + 1000 || state.eco.wood < 9000) return;
  if (state.eco.provinces.length < 18) return;
  if (state.tribes.some((t) => t.relation === 'war')) return;
  const owners = ownersArray(state);
  const bordering = new Set(
    state.eco.provinces.flatMap(({ id }) => world.provinces[id]!.neighbors.map((n) => owners[n])),
  );
  const ownStrength = strength(state.eco);
  const candidates = state.tribes
    .filter((t) =>
      t.met && bordering.has(t.id) && relationOf(t, state.eco.monthsRun) === 'peace'
      && (t.pactUntil ?? 0) <= state.eco.monthsRun && (t.allies?.length ?? 0) <= 1
      && ownStrength >= strength(t.eco) * 1.4,
    )
    .sort((a, b) => (a.allies?.length ?? 0) - (b.allies?.length ?? 0) || a.eco.provinces.length - b.eco.provinces.length || a.id - b.id);
  const target = candidates[0];
  if (!target) return;
  const res = performWar(state.eco, state.tribes, tick, target.id, state.stats);
  if (res) {
    state.eco = res.eco;
    state.tribes = res.tribes;
    if (res.stats) state.stats = res.stats;
  }
}

function buildWhatFits(eco: Economy, world: World): Economy {
  for (const { id, slots } of eco.provinces) {
    const slot = slots.indexOf(null);
    if (slot < 0) continue;
    for (const building of BUILD_ORDER) {
      if (slots.some((entry) => entry?.building === building)) continue;
      const res = startBuilding(eco, world, id, slot, building);
      if (typeof res !== 'string') {
        eco = res;
        break;
      }
    }
  }
  return eco;
}

function manageWarArmies(state: SteppedDayState, world: World): void {
  const warTribes = state.tribes.filter((t) => t.relation === 'war' && t.eco.provinces.length > 0);
  if (warTribes.length === 0) {
    // Disband idle armies at home when at peace so workers return to production.
    for (const army of state.armies.slice()) {
      if (army.owner !== 1 || army.battle !== null) continue;
      if (state.eco.provinces.some((p) => p.id === army.province)) {
        const res = disbandArmy({ ...state, world }, army.id);
        if (typeof res !== 'string') {
          state.eco = res.eco;
          state.armies = res.armies;
        }
      } else if (army.task !== 'home') {
        state.armies = setArmyTask({ ...state, world }, army.id, 'home').armies;
      }
    }
    return;
  }

  // Disband depleted armies at home so slots can be refilled with fresh 30-warrior armies.
  for (const army of state.armies.slice()) {
    if (army.owner !== 1 || army.battle !== null || army.warriors >= 18) continue;
    if (state.eco.provinces.some((p) => p.id === army.province)) {
      const res = disbandArmy({ ...state, world }, army.id);
      if (typeof res !== 'string') {
        state.eco = res.eco;
        state.armies = res.armies;
      }
    }
  }

  // Recruit when at war, up to MAX_PLAYER_ARMIES, in a large border/home province.
  const ownSet = new Set(state.eco.provinces.map((p) => p.id));
  const invaders = state.armies.filter((a) => a.owner >= 2 && ownSet.has(a.province)).map((a) => a.province);
  const sortedEnemies = warTribes.slice().sort((a, b) => a.eco.provinces.length - b.eco.provinces.length || a.id - b.id);
  let playerArmies = state.armies.filter((a) => a.owner === 1);
  if (playerArmies.length < MAX_PLAYER_ARMIES) {
    const recruitProv = state.eco.provinces
      .filter((p) => p.pop >= 35)
      .sort((a, b) => b.pop - a.pop || a.id - b.id)[0];
    if (recruitProv) {
      const sizes: readonly RecruitSize[] = [...RECRUIT_SIZES].reverse();
      for (const size of sizes) {
        if (recruitProv.pop - size < 20) continue;
        const rec = recruitArmy({ ...state, world }, recruitProv.id, size);
        if (typeof rec !== 'string') {
          state.eco = rec.eco;
          state.armies = rec.armies;
          break;
        }
      }
    }
  }

  // Keep 1 army defending home if invaders exist; march idle armies together to border enemy provinces.
  const allEnemyProvs = new Set(sortedEnemies.flatMap((t) => t.eco.provinces.map((p) => p.id)));
  const primaryProvs = sortedEnemies[0]!.eco.provinces.map((p) => p.id);
  playerArmies = state.armies.filter((a) => a.owner === 1);
  const idleHome = playerArmies.filter((a) => a.battle === null && a.path.length === 0 && !allEnemyProvs.has(a.province));
  const totalIdleWarriors = idleHome.reduce((sum, a) => sum + a.warriors, 0);
  const borderEnemy = primaryProvs.find((id) => world.provinces[id]?.neighbors.some((n) => ownSet.has(n))) ?? primaryProvs[0];
  if (invaders.length > 0 && totalIdleWarriors >= 30) {
    for (const army of idleHome) {
      if (army.province === invaders[0]) continue;
      const marched = marchArmy({ ...state, world }, army.id, invaders[0]!);
      if (typeof marched !== 'string') state.armies = marched.armies;
    }
    return;
  }
  if (borderEnemy === undefined) return;
  if (idleHome.length >= 2 || (idleHome.length >= 1 && sortedEnemies[0]!.eco.provinces.length <= 2)) {
    for (const army of idleHome) {
      if (army.province === borderEnemy) continue;
      const marched = marchArmy({ ...state, world }, army.id, borderEnemy);
      if (typeof marched !== 'string') state.armies = marched.armies;
    }
  }
}

function checkStocks(eco: Economy, tribes: readonly Tribe[], armies: readonly Army[], label: string): void {
  const all: [number, Economy][] = [[1, eco], ...tribes.map((t): [number, Economy] => [t.id, t.eco])];
  for (const [id, e] of all) {
    const values = [e.food, e.wood, e.stone, e.authority, ...e.provinces.map((p) => p.pop)];
    for (const v of values) {
      if (!Number.isFinite(v) || v < 0) {
        throw new Error(`${label}: negative/invalid stock ${v} on owner ${id}`);
      }
    }
  }
  for (const army of armies) {
    if (!Number.isInteger(army.warriors) || army.warriors <= 0) {
      throw new Error(`${label}: invalid army ${army.id} warriors=${army.warriors}`);
    }
  }
}

function runLongGame(seed: string) {
  const params = defaultParams(seed);
  params.options.size = 'small';
  const world = generateWorld(params);
  const start = pickStartGroup(world);
  const vis = startVisibility(world, start);
  const eco = discoverFinds(newEconomy(world, start), world, vis, 0);
  const tribes = spawnTribes(world, start);
  const initialTribeCount = tribes.length;
  const initialTribeProvs = tribes.reduce((sum, t) => sum + t.eco.provinces.length, 0);

  let state: SteppedDayState = {
    eco,
    vis,
    scouts: newScouts(),
    settlers: [],
    tribes,
    armies: [],
    battles: [],
    stats: newStats(eco, 0),
    outcome: null,
  };

  let firstOutcome: { outcome: GameOutcome; year: number } | null = null;
  let year20Tribes = tribes.length;
  let year100Tribes = tribes.length;

  for (let tick = 1; tick <= YEARS * YEAR_DAYS; tick++) {
    const prevMonth = state.eco.monthsRun;
    state = stepDay(state, world, tick);
    const newMonth = state.eco.monthsRun !== prevMonth;

    if (firstOutcome === null && state.outcome !== null) {
      firstOutcome = { outcome: state.outcome, year: Math.ceil(tick / YEAR_DAYS) };
      if (state.outcome.kind === 'defeat') break;
    }

    if (state.eco.pending !== null) {
      const pending = state.eco.pending;
      let option = 0;
      if (pending.id === 'peaceOffer') {
        const tribe = state.tribes.find((t) => t.id === pending.tribe);
        const winning = tribe ? strength(state.eco) >= strength(tribe.eco) : false;
        option = pending.peaceKind === 'white' || (pending.peaceKind === 'tribute' && winning) ? 0 : 1;
      } else if (pending.id === 'tributeDemand') {
        option = 1;
      } else {
        const idx = choiceOptions(pending).findIndex((eff) => canAfford(state.eco, pending.province, eff));
        option = idx >= 0 ? idx : 0;
      }
      const res = performChoice(state.eco, state.tribes, world, tick, option, state.stats);
      if (!res) throw new Error(`seed ${seed} tick ${tick}: choice ${pending.id} option ${option} failed`);
      state = { ...state, eco: res.eco, tribes: res.tribes, stats: res.stats ?? state.stats };
    }

    if (newMonth) {
      checkStocks(state.eco, state.tribes, state.armies, `seed ${seed} month ${state.eco.monthsRun}`);
      if (state.scouts.list.length === 0 && state.eco.provinces.length > 0) {
        const hired = hireScout(state.eco, state.scouts, state.eco.provinces[0]!.id, tick);
        if (typeof hired !== 'string') {
          state.eco = hired.eco;
          state.scouts = setScoutAuto(hired.scouts, hired.scouts.nextId - 1, true);
        }
      }
      if (state.eco.authority < 1500) {
        const feast = holdFeast(state.eco);
        if (typeof feast !== 'string') state.eco = feast;
      }
      if (!state.tribes.some((t) => t.relation === 'war')) {
        state.eco = buildWhatFits(state.eco, world);
      }
      const expanded = trySettle(state, world, tick);
      if (!expanded && state.settlers.length === 0 && state.eco.monthsRun >= 240) {
        maybeDeclareWar(state, world, tick);
      }
      for (const warTribe of state.tribes) {
        if (warTribe.relation !== 'war') continue;
        // Offer white peace if fighting multiple fronts or losing ground.
        const multiFront = state.tribes.filter((t) => t.relation === 'war').length > 1;
        if (multiFront || state.eco.provinces.length < 15) {
          const peace = offerPeace({ eco: state.eco, tribes: state.tribes, world, tick, armies: state.armies }, warTribe.id, 'white');
          if (typeof peace !== 'string') {
            state.eco = peace.eco;
            state.tribes = peace.tribes;
          }
        }
      }
      manageWarArmies(state, world);
    }

    if (tick === 20 * YEAR_DAYS) year20Tribes = state.tribes.length;
    if (tick === YEARS * YEAR_DAYS) year100Tribes = state.tribes.length;
  }

  return {
    seed,
    initialTribeCount,
    initialTribeProvs,
    year20Tribes,
    year100Tribes,
    finalProvinces: state.eco.provinces.length,
    finalPop: totalPop(state.eco),
    finalTribeProvs: state.tribes.reduce((sum, t) => sum + t.eco.provinces.length, 0),
    firstOutcome,
    progress: victoryProgress({ eco: state.eco, tribes: state.tribes, world }),
    stats: state.stats,
  };
}

describe('100-year long game bot', () => {
  it.each(['1', '2', '3'])('runs 100 years cleanly on seed %s', (seed) => {
    const t0 = performance.now();
    const res = runLongGame(seed);
    const elapsedMs = Math.round(performance.now() - t0);
    console.log(
      `Seed ${seed} (${elapsedMs} ms): outcome=${JSON.stringify(res.firstOutcome)}, `
      + `progress=${JSON.stringify(res.progress)}, `
      + `tribes=${res.initialTribeCount}->y20:${res.year20Tribes}->y100:${res.year100Tribes}, `
      + `player=${res.finalProvinces}p/${res.finalPop}pop, stats=${JSON.stringify(res.stats)}`,
    );

    expect(elapsedMs).toBeLessThan(LONG_BOT_BUDGET_MS);
    expect(res.year20Tribes).toBeGreaterThan(0);
    const tribesChanged = res.year100Tribes !== res.initialTribeCount
      || res.finalTribeProvs !== res.initialTribeProvs
      || res.stats.wars > 0;
    expect(tribesChanged).toBe(true);
    if (res.firstOutcome?.outcome.kind === 'victory') {
      expect(res.firstOutcome.year).toBeGreaterThanOrEqual(20);
    }
  }, LONG_BOT_BUDGET_MS);
});
