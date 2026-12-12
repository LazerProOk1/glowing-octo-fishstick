import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { authorityCap, newEconomy, stepEconomy, type Economy, type ProvinceEco } from '../../src/game/economy';
import { holdFeast } from '../../src/game/feast';
import { discoverFinds, findsOf } from '../../src/game/finds';
import { GOALS, activeGoals, checkGoals, goalProgress, goalReward, type GoalId } from '../../src/game/goals';
import { sendSettlers, settlerDays, stepSettlers } from '../../src/game/settlers';
import { startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

const provinces: Province[] = Array.from({ length: 3000 }, (_, id) => ({
  id, neighbors: id === 0 ? [1] : id === 1 ? [0] : [], biome: 'hills', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const [findAt, find2, find3] = [...findsOf(world).keys()];
const noFind = provinces.find(({ id }) => !findsOf(world).has(id))!.id;

function village(id: number, pop = 20, way: ProvinceEco['way'] = 'herds'): ProvinceEco {
  return { id, pop, carry: 0, slots: [null], way };
}

/** Three small villages without a find, with every goal but `goal` done. */
function before(goal: GoalId): Economy {
  const eco = newEconomy(world, []);
  return {
    ...eco,
    provinces: [noFind, noFind + 1000, noFind + 2000].map((id) => village(id)),
    goalsDone: GOALS.map(({ id }) => id).filter((id) => id !== goal),
  };
}

const many = (count: number) => Array.from({ length: count }, (_, i) => village(1000 + i));

const reach: Record<GoalId, (eco: Economy) => Economy> = {
  firstWinter: (eco) => ({ ...eco, monthsRun: 12 }),
  pop250: (eco) => ({ ...eco, provinces: [village(1000, 210), ...eco.provinces.slice(1)] }),
  granary: (eco) => ({
    ...eco, provinces: [{ ...village(1000), slots: [{ building: 'granary', monthsLeft: 0 }] }],
  }),
  feastDone: (eco) => ({ ...eco, lastFeastMonth: 0 }),
  secondVillage: (eco) => ({ ...eco, provinces: many(4) }),
  firstFind: (eco) => ({ ...eco, knownFinds: [findAt!] }),
  ownFind: (eco) => ({ ...eco, knownFinds: [findAt!], provinces: [village(findAt!)] }),
  pop400: (eco) => ({ ...eco, provinces: [village(1000, 400)] }),
  fiveProvinces: (eco) => ({ ...eco, provinces: many(5) }),
  allWays: (eco) => ({
    ...eco, provinces: [village(1000, 20, 'herds'), village(1001, 20, 'fields'), village(1002, 20, 'forage')],
  }),
  eightProvinces: (eco) => ({ ...eco, provinces: many(8) }),
  pop1000: (eco) => ({ ...eco, provinces: [village(1000, 1000)] }),
  twelveProvinces: (eco) => ({ ...eco, provinces: many(12) }),
  threeFinds: (eco) => ({
    ...eco, knownFinds: [findAt!, find2!, find3!], provinces: [village(findAt!), village(find2!), village(find3!)],
  }),
  bigVillage: (eco) => ({ ...eco, provinces: [village(1000, 100), village(1001, 20)] }),
};

describe('goals', () => {
  it('lists fifteen goals with the planned rewards', () => {
    expect(GOALS.map(({ id, reward }) => [id, reward])).toEqual([
      ['firstWinter', 5], ['pop250', 5], ['granary', 3], ['feastDone', 3], ['secondVillage', 5], ['firstFind', 3],
      ['ownFind', 5], ['pop400', 8], ['fiveProvinces', 8], ['allWays', 6], ['eightProvinces', 12],
      ['pop1000', 10], ['twelveProvinces', 8], ['threeFinds', 8], ['bigVillage', 6],
    ]);
  });

  it('prioritizes feasible construction, settlement and exploration', () => {
    const eco = { ...newEconomy(world, [0]), provinces: [village(0, 50)] };
    expect(activeGoals(eco, world)).toEqual(['granary', 'secondVillage', 'firstFind']);
    const recovering = { ...eco, unrest: true, goalsDone: ['firstWinter', 'firstFind'] as GoalId[], knownFinds: [findAt!] };
    expect(activeGoals(recovering, world)).toEqual(['granary', 'ownFind', 'pop250']);
  });

  it('does not prioritize expansion when no suitable neighboring province is free', () => {
    const eco = { ...newEconomy(world, [0]), provinces: [village(0, 50)] };
    const isolated = { ...world, provinces: provinces.map((p) => p.id === 0 ? { ...p, neighbors: [] } : p) };
    const noLand = { ...world, provinces: provinces.map((p) => p.id === 1 ? { ...p, isLand: false } : p) };
    const barren = { ...world, provinces: provinces.map((p) => p.id === 1 ? { ...p, biome: 'glacier' } : p) };
    const cases: [Economy, World][] = [
      [eco, isolated], [eco, noLand], [eco, barren],
      [{ ...eco, provinces: [...eco.provinces, village(1)] }, world],
    ];
    for (const [state, map] of cases) {
      expect(activeGoals(state, map)).toEqual(['granary', 'firstFind', 'firstWinter']);
    }
  });

  it('does not prioritize expansion into an occupied frontier', () => {
    const eco = { ...newEconomy(world, [0]), provinces: [village(0, 50)] };
    // Province 1 is the only border target and belongs to a known rival tribe.
    const owners = Int16Array.from({ length: 3000 }, (_, i) => i === 1 ? 2 : 0);
    expect(activeGoals(eco, world, owners)).not.toContain('secondVillage');
    // With no ownership information the legacy potential-target behaviour stays.
    expect(activeGoals(eco, world)).toContain('secondVillage');
  });

  it('does not prioritize expansion while every eligible origin has a settler on the road', () => {
    const eco = { ...newEconomy(world, [0]), provinces: [village(0, 50)] };
    const activeSettlers = [{ home: 0, province: 0, next: 1, progress: 0, path: [1], target: 1 }];
    expect(activeGoals(eco, world)).toContain('secondVillage');
    expect(activeGoals(eco, world, undefined, activeSettlers)).not.toContain('secondVillage');
  });

  it('prioritizes expansion from a distant eligible origin only if a land route exists', () => {
    const map = { ...world, provinces: provinces.map((p) => ({
      ...p, neighbors: p.id === 0 ? [1] : p.id === 1 ? [0, 2] : p.id === 2 ? [1] : [],
    })) };
    const eco = { ...newEconomy(map, [0, 1]), provinces: [village(0, 50), village(1, 17)] };
    expect(activeGoals(eco, map)).toContain('secondVillage');
    const disconnected = { ...map, provinces: map.provinces.map((p) => ({
      ...p, neighbors: p.id === 0 ? [] : p.neighbors.filter((id) => id !== 0),
    })) };
    expect(activeGoals(eco, disconnected)).not.toContain('secondVillage');
  });

  it('never pairs tribe-wide population thresholds, even when few goals remain', () => {
    const remaining = ['pop250', 'pop400', 'pop1000', 'fiveProvinces', 'eightProvinces'] as GoalId[];
    const eco = { ...newEconomy(world, [0]), provinces: [village(0, 50)],
      goalsDone: GOALS.map(({ id }) => id).filter((id) => !remaining.includes(id)) };
    expect(activeGoals(eco, world)).toEqual(['fiveProvinces', 'pop250', 'eightProvinces']);
  });

  it.each(GOALS.map(({ id }) => id))('%s triggers exactly once and pays its reward', (goal) => {
    const start = before(goal);
    expect(checkGoals(start, world, 7).events).toEqual([]);
    expect(goalProgress(start, world, goal).value).toBeLessThan(goalProgress(start, world, goal).target);

    const reached = reach[goal](start);
    const { eco, events } = checkGoals(reached, world, 7);
    expect(events).toEqual([{ kind: 'goalDone', tick: 7, goal }]);
    expect(eco.authority).toBe(reached.authority + goalReward(goal) * 100);
    expect(eco.goalsDone).toContain(goal);
    expect(goalProgress(reached, world, goal).value).toBe(goalProgress(reached, world, goal).target);

    expect(checkGoals(eco, world, 8)).toEqual({ eco, events: [] });
  });

  it('respects the scaled authority cap', () => {
    const reached = reach.eightProvinces(before('eightProvinces'));
    const cap = authorityCap(reached);
    expect(checkGoals({ ...reached, authority: cap - 100 }, world, 1).eco.authority).toBe(cap);
  });

  it('reports numeric progress capped at the target', () => {
    const eco = { ...newEconomy(world, []), provinces: [village(1000, 212)] };
    expect(goalProgress(eco, world, 'pop250')).toEqual({ value: 212, target: 250 });
    expect(goalProgress(eco, world, 'pop400')).toEqual({ value: 212, target: 400 });
    expect(goalProgress({ ...eco, provinces: many(9) }, world, 'eightProvinces')).toEqual({ value: 8, target: 8 });
    expect(goalProgress(eco, world, 'granary')).toEqual({ value: 0, target: 1 });
  });

  it('is checked by the monthly economy step', () => {
    const eco = { ...reach.firstFind(before('firstFind')), lastChoiceMonth: {} };
    const april = stepEconomy(eco, world, 31);
    expect(april.goalsDone).toContain('firstFind');
    expect(april.events.filter(({ kind }) => kind === 'goalDone')).toEqual([{ kind: 'goalDone', tick: 31, goal: 'firstFind' }]);
    const may = stepEconomy(april, world, 61);
    expect(may.events.filter(({ kind }) => kind === 'goalDone')).toHaveLength(1);
  });

  it('still earns the feast goal once after a valid feast', () => {
    const fed = holdFeast(before('feastDone'));
    if (typeof fed === 'string') throw new Error(fed);
    const reached = checkGoals(fed, world, 1);
    expect(reached.events).toEqual([{ kind: 'goalDone', tick: 1, goal: 'feastDone' }]);
    expect(checkGoals(reached.eco, world, 2).events).toEqual([]);
  });

  it('completes ownFind immediately when a province with a discovered find is settled', () => {
    const home = noFind;
    const target = findAt!;
    const linked = provinces.map((p) => p.id === home ? { ...p, neighbors: [target] }
      : p.id === target ? { ...p, neighbors: [home] } : p);
    const localWorld = { ...world, provinces: linked };
    const vis = startVisibility(localWorld, [home]);
    const start = discoverFinds(newEconomy(localWorld, [home]), localWorld, vis, 0);
    expect(start.knownFinds).toContain(target);
    const sent = sendSettlers(start, localWorld, vis, [], home, target, 0);
    if (typeof sent === 'string') throw new Error(sent);
    let state = sent;
    const days = settlerDays(localWorld, target);
    for (let tick = 1; tick <= days; tick++) state = stepSettlers(state.eco, localWorld, vis, state.groups, tick);
    expect(state.groups).toEqual([]);
    expect(state.eco.provinces.some((p) => p.id === target)).toBe(true);
    expect(state.eco.goalsDone).toContain('ownFind');
    expect(state.eco.events).toContainEqual({ kind: 'goalDone', tick: days, goal: 'ownFind' });
    expect(checkGoals(state.eco, localWorld, days + 1).events).not.toContainEqual(
      expect.objectContaining({ kind: 'goalDone', goal: 'ownFind' }),
    );
  });
});
