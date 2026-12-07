import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { authorityCap, newEconomy, stepEconomy, type Economy, type ProvinceEco } from '../../src/game/economy';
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
  it('lists fifteen goals with the planned rewards and three active ones', () => {
    expect(GOALS.map(({ id, reward }) => [id, reward])).toEqual([
      ['firstWinter', 5], ['pop250', 5], ['granary', 3], ['feastDone', 3], ['secondVillage', 5], ['firstFind', 3],
      ['ownFind', 5], ['pop400', 8], ['fiveProvinces', 8], ['allWays', 6], ['eightProvinces', 12],
      ['pop1000', 10], ['twelveProvinces', 8], ['threeFinds', 8], ['bigVillage', 6],
    ]);
    const eco = newEconomy(world, []);
    expect(activeGoals(eco)).toEqual(['firstWinter', 'pop250', 'granary']);
    expect(activeGoals({ ...eco, goalsDone: ['pop250'] })).toEqual(['firstWinter', 'granary', 'feastDone']);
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
  });
});
