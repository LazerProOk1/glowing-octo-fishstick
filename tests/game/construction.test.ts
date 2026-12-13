import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import {
  activeBuildOrders, cancelConstruction, canQueueBuilding, constructionCrews, constructionPrice, constructionRefund, moveConstruction,
  queueBuilding, stepConstruction, type ConstructionEconomy,
} from '../../src/game/construction';
import { canBuild, newEconomy, startBuilding } from '../../src/game/economy';
import { newResearch } from '../../src/game/tech/state';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function setup(pop = 120) {
  const provinces: Province[] = [0, 1].map(id => ({
    id, neighbors: [1 - id], biome: 'plains', isLand: true, water: null,
    center: { x: id, y: 0 }, cellCount: 450, coastal: false, lakeside: false,
  }));
  const world = { params: defaultParams('construction'), provinces, biomes: BASE_BIOMES } as World;
  const base = newEconomy(world, [0, 1]);
  const eco: ConstructionEconomy = { ...base, wood: 30_000, stone: 10_000,
    provinces: base.provinces.map(p => ({ ...p, pop })) };
  return { world, eco };
}

function ordered(result: ReturnType<typeof queueBuilding>): ConstructionEconomy {
  if (typeof result === 'string') throw new Error(result);
  return result;
}

describe('construction queue', () => {
  it('reserves and pays once, completes a farm exactly on day 60, and is immutable', () => {
    const { world, eco } = setup();
    const before = structuredClone(eco);
    const started = ordered(queueBuilding(eco, world, 0, 0, 'farm'));
    expect(started.wood).toBe(26_000);
    expect(started.provinces[0]?.slots[0]).toEqual({ building: 'farm', monthsLeft: 2 });
    expect(queueBuilding(started, world, 0, 0, 'farm')).toBe('slotBusy');
    let next = started;
    for (let tick = 1; tick <= 59; tick++) next = stepConstruction(next, tick);
    expect(next.wood).toBe(26_000);
    expect(next.constructionQueue?.[0]?.doneDays).toBe(59);
    expect(next.provinces[0]?.slots[0]?.monthsLeft).toBe(1);
    expect(next.events).toEqual([]);
    next = stepConstruction(next, 60);
    expect(next.constructionQueue).toEqual([]);
    expect(next.provinces[0]?.slots[0]).toEqual({ building: 'farm', monthsLeft: 0 });
    expect(next.events).toEqual([{ kind: 'built', tick: 60, province: 0, building: 'farm' }]);
    expect(next.wood).toBe(26_000);
    expect(stepConstruction(next, 61)).toBe(next);
    expect(eco).toEqual(before);
    expect(started.constructionQueue?.[0]?.doneDays).toBe(0);
  });

  it('uses the technology discount for checks, payment and refunds even after research changes', () => {
    const { world, eco } = setup();
    const research = { ...newResearch(), completed: { B02: 1 } };
    const discounted = { ...eco, research, wood: 3800 };
    expect(constructionPrice(discounted, 'farm')).toEqual({ wood: 3800, stone: 0 });
    const short = { ...discounted, wood: 3799 };
    expect(canQueueBuilding(short, world, 0, 0, 'farm')).toBe('noWood');
    expect(canBuild(short, world, 0, 0, 'farm')).toBe('noWood');
    expect(canBuild(discounted, world, 0, 0, 'farm')).toBeNull();
    const started = ordered(queueBuilding(discounted, world, 0, 0, 'farm'));
    expect(started.wood).toBe(0);
    expect(started.constructionQueue?.[0]?.paidWood).toBe(3800);
    expect(startBuilding(discounted, world, 0, 0, 'farm')).toEqual(started);
    let next = { ...started, research: newResearch() };
    for (let tick = 1; tick <= 15; tick++) {
      const stepped = stepConstruction(next, tick);
      next = { ...stepped, research: next.research };
    }
    expect(next.wood).toBe(0);
    expect(constructionRefund(next, 1)).toEqual({ wood: 2850, stone: 0, overflowWood: 0, overflowStone: 0 });
    expect(cancelConstruction(next, 1).wood).toBe(2850);
  });

  it('assigns two crews to distinct provinces and never advances two orders in one province', () => {
    const { world, eco } = setup();
    let next = ordered(queueBuilding(eco, world, 0, 0, 'sawmill'));
    next = ordered(queueBuilding(next, world, 0, 1, 'farm'));
    next = ordered(queueBuilding(next, world, 1, 0, 'farm'));
    expect(constructionCrews(next)).toBe(2);
    expect(activeBuildOrders(next).map(o => o.id)).toEqual([1, 3]);
    next = stepConstruction(next, 1);
    expect(next.constructionQueue?.map(o => o.doneDays)).toEqual([1, 0, 1]);
    for (let tick = 2; tick <= 30; tick++) next = stepConstruction(next, tick);
    expect(next.constructionQueue?.map(o => o.doneDays)).toEqual([0, 30]);
    next = stepConstruction(next, 31);
    expect(next.constructionQueue?.map(o => o.doneDays)).toEqual([1, 31]);
  });

  it('refunds the paid unused fraction, releases reservations and preserves progress on reorder', () => {
    const { world, eco } = setup(80);
    let next = ordered(queueBuilding(eco, world, 0, 0, 'farm'));
    next = ordered(queueBuilding(next, world, 0, 1, 'shrine'));
    for (let tick = 1; tick <= 15; tick++) next = stepConstruction(next, tick);
    expect(constructionRefund(next, 1)).toEqual({ wood: 3000, stone: 0, overflowWood: 0, overflowStone: 0 });
    next = moveConstruction(next, 2, 0);
    expect(next.constructionQueue?.map(o => o.doneDays)).toEqual([0, 15]);
    const refunded = cancelConstruction(next, 2);
    expect(refunded.wood - next.wood).toBe(4000);
    expect(refunded.stone - next.stone).toBe(1000);
    expect(refunded.provinces[0]?.slots[1]).toBeNull();
    expect(cancelConstruction(refunded, 2)).toBe(refunded);
  });

  it('skips contested and undersized settlements without blocking other orders', () => {
    const { world, eco } = setup();
    let next = ordered(queueBuilding(eco, world, 0, 0, 'farm'));
    next = ordered(queueBuilding(next, world, 1, 0, 'farm'));
    const contested = stepConstruction(next, 1, true, new Set([0]));
    expect(contested.constructionQueue?.map(o => o.doneDays)).toEqual([0, 1]);
    next = { ...next, provinces: next.provinces.map(p => p.id === 0 ? { ...p, pop: 14 } : p) };
    expect(stepConstruction(next, 1).constructionQueue?.map(o => o.doneDays)).toEqual([0, 1]);
  });
});
