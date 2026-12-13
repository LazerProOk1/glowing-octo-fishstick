import { describe, expect, it } from 'vitest';
import { newEconomy, report } from '../../src/game/economy';
import { capitalOf, capturedControl, governance, governanceUpkeep, projectedSettlement, strengthenControl, updateControl } from '../../src/game/governance';
import { line } from './saveFixtures';

describe('governance', () => {
  const world = line(12);
  it('keeps three connected starting provinces stable', () => {
    const eco = newEconomy(world, [0, 1, 2]);
    expect(governance(eco, world)).toMatchObject({ capacity: 7, burden: 3, overload: 0 });
    expect(governanceUpkeep(eco, world)).toBe(0);
    expect(updateControl(eco, world, false, false).provinces.map(p => p.control)).toEqual([100, 100, 100]);
  });
  it('prioritizes the explicit capital and loses control in overloaded distant conquests', () => {
    const base = newEconomy(world, [0, 1, 2, 8, 9]);
    const eco = { ...base, provinces: base.provinces.map(p => p.id >= 8 ? capturedControl(p) : p).reverse() };
    const plan = governance(eco, world);
    expect(plan).toMatchObject({ capacity: 7, burden: 13, overload: 6 });
    expect(plan.provinces.map(p => p.id)).toEqual([0, 1, 2, 8, 9]);
    expect(plan.provinces[4]).toMatchObject({ distance: null, uncovered: 5 });
    const next = updateControl(eco, world, false, false);
    expect(next.provinces.find(p => p.id === 9)?.control).toBe(0);
    expect(next.provinces.find(p => p.id === 9)?.lowControlMonths).toBe(1);
  });
  it('recovers once the load is removed and connection restored', () => {
    const base = newEconomy(world, [0, 1, 2]);
    const eco = { ...base, provinces: base.provinces.map(p => p.id === 2 ? { ...p, control: 18, lowControlMonths: 2 } : p) };
    const next = updateControl(eco, world, false, false);
    expect(next.provinces[2]).toMatchObject({ control: 24, lowControlMonths: 0 });
    expect(capitalOf({ ...eco, provinces: eco.provinces.slice(1) })).toBe(1);
  });
  it('combines production penalties without reducing consumption or capacity', () => {
    const p = newEconomy(world, [0]).provinces[0]!;
    const full = report(world, p, 'summer', 0, false, true);
    const low = report(world, { ...p, control: 30 }, 'summer', 0, false, true);
    expect(low.eat).toBe(full.eat);
    expect(low.cap).toBe(full.cap);
    expect(low.produce.food).toBeLessThan(full.produce.food);
    expect(low.produce.food).toBeLessThanOrEqual(Math.ceil(full.produce.food * 0.6));
  });
  it('does not count the same departing people twice in projected capacity', () => {
    const eco = newEconomy(world, [0, 1, 2]);
    const before = governance(eco, world);
    expect(projectedSettlement(eco, world, [3], 0).capacity).toBe(before.capacity);
    expect(projectedSettlement(eco, world, [3], 0).burden).toBe(4);
  });
  it('strengthens only connected land with payment and cooldown', () => {
    const base = newEconomy(world, [0, 1, 8]);
    const eco = { ...base, provinces: base.provinces.map(p => ({ ...p, control: 90 })) };
    const result = strengthenControl(eco, world, 1, 0)!;
    expect(result.provinces[1]?.control).toBe(100);
    expect(result.authority).toBe(eco.authority - 800);
    expect(result.food).toBe(eco.food - 2000);
    expect(strengthenControl(eco, world, 8, 0)).toBeNull();
    expect(strengthenControl({ ...result, authority: 1000, provinces: result.provinces.map(p => ({ ...p, control: 80 })) }, world, 1, 89)).toBeNull();
  });
});
