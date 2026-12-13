import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { newEconomy, totalPop } from '../../src/game/economy';
import { stepBattles } from '../../src/game/battles';
import { combatPower, raiseMilitia, releaseMilitia } from '../../src/game/militia';
import { restoreArmyOrigins, disbandArmy, marchError, stepReturningWarriors, type Army } from '../../src/game/armies';

const world = { params: defaultParams('militia'), biomes: BASE_BIOMES,
  provinces: [0, 1].map(id => ({ id, cellCount: 320, biome: 'plains', isLand: true, neighbors: [1-id], coastal: false, lakeside: false })) } as unknown as World;
const enemy: Army = { id: 1, owner: 2, province: 0, warriors: 20, startWarriors: 20, task: 'march',
  target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 };
const war = (a: number, b: number) => a !== b;

describe('local militia and military return', () => {
  it('detaches real residents, cannot march, and respects cooldown', () => {
    const eco = newEconomy(world, [0]);
    const raised = raiseMilitia(eco, 1, [enemy], war, 1);
    const militia = raised.armies[1]!;
    expect(militia.warriors).toBe(9);
    expect(combatPower(militia)).toBe(540);
    expect(totalPop(raised.eco)).toBe(81);
    expect(marchError({ ...raised, world, tribes: [] }, militia.id, 1)).toBe('gathering');
    const released = releaseMilitia(raised.eco, 1, [militia], war);
    expect(released.armies).toEqual([]);
    let returned = released.eco;
    for (let d = 0; d < 20; d++) returned = stepReturningWarriors(returned);
    expect(totalPop(returned)).toBe(90);
    expect(raiseMilitia(returned, 1, [enemy], war, 90).armies).toHaveLength(1);
    expect(raiseMilitia(returned, 1, [enemy], war, 91).armies).toHaveLength(2);
  });

  it('returns to recruitment origin via travel and twenty-day demobilisation', () => {
    const eco = newEconomy(world, [0, 1]);
    const army: Army = { ...enemy, owner: 1, province: 1, recruitmentOriginCounts: [{ province: 0, warriors: 20 }] };
    const result = disbandArmy({ eco, armies: [army], tribes: [], world }, 1);
    if (typeof result === 'string') throw Error(result);
    let next = result.eco;
    for (let d = 1; d <= 23; d++) next = stepReturningWarriors(next, d, world);
    expect(totalPop(next)).toBe(totalPop(eco));
    next = stepReturningWarriors(next, 24, world);
    expect(next.provinces[0]?.pop).toBe(110);
    expect(next.provinces[1]?.pop).toBe(40);
    expect(next.returningWarriors).toEqual([]);
  });
});

it('preserves legacy soldiers and chooses a reachable original owned settlement', () => {
  const eco = newEconomy(world, [0]);
  const legacy: Army = { ...enemy, owner: 1, province: 1, gatherDays: 11 };
  const migrated = restoreArmyOrigins([legacy], eco, [], world);
  expect(migrated[0]).toMatchObject({ warriors: 20, gatherDays: 11, kind: 'regular',
    recruitmentOriginCounts: [{ province: 0, warriors: 20 }] });
  expect(totalPop(eco)).toBe(90);
});

it('accounts for stranded returning people without teleportation', () => {
  const eco = { ...newEconomy(world, [0]), returningWarriors: [{ province: 1, warriors: 7, daysLeft: 20 }] };
  const stranded = stepReturningWarriors(eco, 1, world, () => true);
  expect(stranded.returningWarriors?.[0]).toMatchObject({ warriors: 7, daysLeft: 20, displaced: true });
  expect(totalPop(stranded)).toBe(90);
  let next = stranded;
  for (let d = 2; d <= 25; d++) next = stepReturningWarriors(next, d, world);
  expect(totalPop(next)).toBe(97);
  expect(next.returningWarriors).toEqual([]);
});

it('fights with militia in the normal battle engine, not legacy trainees', () => {
  const militia: Army = { ...enemy, id: 2, owner: 1, warriors: 9, startWarriors: 9, task: 'defend',
    kind: 'militia', militiaHome: 0, recruitmentOriginCounts: [{ province: 0, warriors: 9 }] };
  const trainee: Army = { ...militia, id: 3, kind: 'regular', militiaHome: undefined, warriors: 100,
    startWarriors: 100, gatherDays: 11, recruitmentOriginCounts: [{ province: 0, warriors: 100 }] };
  const fought = stepBattles({ armies: [enemy, militia, trainee], battles: [], world,
    owners: Int16Array.of(1, 2), tribes: [], ownSets: new Map([[1, new Set([0])], [2, new Set([1])]]),
    warCheck: war, arrivedFrom: new Map(), tick: 1, attritionProvinces: new Set() });
  expect(fought.battles[0]?.defender.startWarriors).toBe(9);
  expect(fought.armies.find(a => a.id === 3)).toMatchObject({ warriors: 100, battle: null, gatherDays: 11 });
  expect(fought.armies.find(a => a.id === 2)?.recruitmentOriginCounts).toEqual([{ province: 0, warriors: 8 }]);
});
