import { describe, expect, it } from 'vitest';
import { newEconomy, totalPop } from '../../src/game/economy';
import { manpower } from '../../src/game/manpower';
import { cancelMuster, orderMuster, stepMusters, validMusterOrders } from '../../src/game/recruitment';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world = { params: defaultParams('muster'), biomes: BASE_BIOMES,
  provinces: [0, 1, 2].map(id => ({ id, cellCount: 320, biome: 'plains', isLand: true, neighbors: [], coastal: false, lakeside: false })) } as unknown as World;

describe('gradual muster', () => {
  it('reserves national places and gathers before twenty days of training', () => {
    const initial = newEconomy(world, [0, 1, 2]);
    const state = { armies: [], tribes: [] };
    const order = orderMuster(initial, state, 1, 0, 20);
    if (typeof order === 'string') throw Error(order);
    expect(totalPop(order)).toBe(160);
    expect(order.wood).toBe(initial.wood - 2000);
    expect(manpower(order, [], 1).available).toBe(20);
    expect(orderMuster(order, state, 1, 0, 5)).toBe('limit');
    let next = stepMusters(order, 1, state);
    expect(totalPop(next.eco)).toBe(159);
    expect(next.armies).toEqual([]);
    while (next.eco.musterOrders?.[0]?.phase === 'gathering') next = stepMusters(next.eco, 1, { ...state, armies: next.armies });
    expect(totalPop(next.eco)).toBe(140);
    expect(manpower(next.eco, next.armies, 1).population).toBe(160);
    for (let i = 0; i < 19; i++) next = stepMusters(next.eco, 1, { ...state, armies: next.armies });
    expect(next.armies).toEqual([]);
    next = stepMusters(next.eco, 1, { ...state, armies: next.armies });
    expect(next.armies[0]?.warriors).toBe(20);
    expect(next.eco.musterOrders).toEqual([]);
    expect(manpower(next.eco, next.armies, 1).population).toBe(160);
  });

  it('refuses musters below 70 local control with a control error', () => {
    const initial = newEconomy(world, [0]);
    const low = { ...initial, provinces: initial.provinces.map(p => ({ ...p, control: 69 })) };
    expect(orderMuster(low, { armies: [], tribes: [] }, 1, 0, 10)).toBe('control');
    expect(typeof orderMuster({ ...low, provinces: low.provinces.map(p => ({ ...p, control: 70 })) }, { armies: [], tribes: [] }, 1, 0, 10)).toBe('object');
  });

  it('cancels only unpaid equipment and returns gathered people', () => {
    const initial = newEconomy(world, [0]);
    const state = { armies: [], tribes: [] };
    const order = orderMuster(initial, state, 1, 0, 20);
    if (typeof order === 'string') throw Error(order);
    const next = stepMusters(order, 1, state).eco;
    const cancelled = cancelMuster(next, 1);
    expect(cancelled.wood).toBe(initial.wood - 100);
    expect(cancelled.returningWarriors?.[0]?.warriors).toBe(1);
    expect(manpower(cancelled, [], 1).population).toBe(90);
    expect(validMusterOrders(JSON.parse(JSON.stringify(next)))).toBe(true);
    expect(validMusterOrders({ ...next, nextMusterId: 1 })).toBe(false);
  });
});
