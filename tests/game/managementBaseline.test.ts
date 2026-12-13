import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { disbandArmy, recruitArmy, stepReturningWarriors, type ArmyState } from '../../src/game/armies';
import { stepMusters } from '../../src/game/recruitment';
import { otherMilitaryPeople } from '../../src/game/manpower';
import { newEconomy, totalPop } from '../../src/game/economy';
import { SETTLER_POP, sendSettlers, stepSettlers } from '../../src/game/settlers';
import { startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function setup(): World {
  const provinces: Province[] = [0, 1].map((id) => ({
    id, neighbors: [1 - id], biome: 'plains', isLand: true, water: null,
    center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('management-baseline'), provinces, biomes: BASE_BIOMES } as World;
}

describe('management baseline: uninterrupted population transfers', () => {
  it('counts recruitment and demobilisation exactly once', () => {
    const world = setup();
    const start: ArmyState = { eco: newEconomy(world, [0]), world, tribes: [], armies: [] };
    const census = (state: ArmyState): number => totalPop(state.eco)
      + state.armies.reduce((sum, a) => sum + a.warriors, 0)
      + otherMilitaryPeople(state.eco);
    const before = structuredClone(start);
    const recruited = recruitArmy(start, 0, 20);
    if (typeof recruited === 'string') throw new Error(recruited);
    expect(census(recruited)).toBe(census(start));
    expect(start).toEqual(before);
    let ready = recruited;
    for (let day = 0; day < 40; day++) {
      ready = { ...ready, ...stepMusters(ready.eco, 1, ready) };
      expect(census(ready)).toBe(census(start));
    }
    const disbanded = disbandArmy(ready, ready.armies[0]!.id);
    if (typeof disbanded === 'string') throw new Error(disbanded);
    expect(census(disbanded)).toBe(census(start));
    let state = disbanded;
    for (let tick = 1; tick <= 20; tick++) {
      state = { ...state, eco: stepReturningWarriors(state.eco, tick) };
      expect(census(state)).toBe(census(start));
    }
    expect(totalPop(state.eco)).toBe(totalPop(start.eco));
    expect(state.eco.returningWarriors).toEqual([]);
  });

  it('conserves residents plus settlers on an uninterrupted founding trip', () => {
    const world = setup();
    const eco = newEconomy(world, [0]);
    const vis = startVisibility(world, [0]);
    const sent = sendSettlers(eco, world, vis, [], 0, 1, 0);
    if (typeof sent === 'string') throw new Error(sent);
    let state = sent;
    expect(totalPop(state.eco) + state.groups.length * SETTLER_POP).toBe(totalPop(eco));
    for (let tick = 1; tick <= 100 && state.groups.length > 0; tick++) {
      state = stepSettlers(state.eco, world, vis, state.groups, tick);
      expect(totalPop(state.eco) + state.groups.length * SETTLER_POP).toBe(totalPop(eco));
    }
    expect(state.groups).toEqual([]);
    expect(state.eco.provinces.map(p => p.id)).toEqual([0, 1]);
  });
});
