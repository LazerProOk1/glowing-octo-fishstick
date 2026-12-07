import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { AUTHORITY_CAP, newEconomy, stepEconomy, type Economy, type ProvinceEco } from '../../src/game/economy';
import { findsOf } from '../../src/game/finds';
import { GOALS, activeGoals, checkGoals, goalProgress, goalReward, type GoalId } from '../../src/game/goals';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

const provinces: Province[] = Array.from({ length: 3000 }, (_, id) => ({
  id, neighbors: [], biome: 'hills', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const findAt = [...findsOf(world).keys()][0]!;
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
  secondVillage: (eco) => ({ ...eco, provinces: many(4) }),
  firstFind: (eco) => ({ ...eco, knownFinds: [findAt] }),
  ownFind: (eco) => ({ ...eco, knownFinds: [findAt], provinces: [village(findAt)] }),
  pop400: (eco) => ({ ...eco, provinces: [village(1000, 400)] }),
  fiveProvinces: (eco) => ({ ...eco, provinces: many(5) }),
  allWays: (eco) => ({
    ...eco, provinces: [village(1000, 20, 'herds'), village(1001, 20, 'fields'), village(1002, 20, 'forage')],
  }),
  eightProvinces: (eco) => ({ ...eco, provinces: many(8) }),
};

describe('goals', () => {
  it('lists ten goals with the planned rewards and three active ones', () => {
    expect(GOALS.map(({ id, reward }) => [id, reward])).toEqual([
      ['firstWinter', 5], ['pop250', 5], ['granary', 3], ['secondVillage', 5], ['firstFind', 3],
      ['ownFind', 5], ['pop400', 8], ['fiveProvinces', 8], ['allWays', 6], ['eightProvinces', 12],
    ]);
    const eco = newEconomy(world, []);
    expect(activeGoals(eco)).toEqual(['firstWinter', 'pop250', 'granary']);
    expect(activeGoals({ ...eco, goalsDone: ['pop250'] })).toEqual(['firstWinter', 'granary', 'secondVillage']);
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

  it('respects the authority cap', () => {
    const reached = { ...reach.eightProvinces(before('eightProvinces')), authority: AUTHORITY_CAP - 100 };
    expect(checkGoals(reached, world, 1).eco.authority).toBe(AUTHORITY_CAP);
  });

  it('reports numeric progress capped at the target', () => {
    const eco = { ...newEconomy(world, []), provinces: [village(1000, 212)] };
    expect(goalProgress(eco, world, 'pop250')).toEqual({ value: 212, target: 250 });
    expect(goalProgress(eco, world, 'pop400')).toEqual({ value: 212, target: 400 });
    expect(goalProgress({ ...eco, provinces: many(9) }, world, 'eightProvinces')).toEqual({ value: 8, target: 8 });
    expect(goalProgress(eco, world, 'granary')).toEqual({ value: 0, target: 1 });
  });

  it('is checked by the monthly economy step', () => {
    const eco = { ...reach.firstFind(before('firstFind')), lastChoiceMonth: 10_000 };
    const april = stepEconomy(eco, world, 31);
    expect(april.goalsDone).toContain('firstFind');
    expect(april.events.filter(({ kind }) => kind === 'goalDone')).toEqual([{ kind: 'goalDone', tick: 31, goal: 'firstFind' }]);
    const may = stepEconomy(april, world, 61);
    expect(may.events.filter(({ kind }) => kind === 'goalDone')).toHaveLength(1);
  });
});
