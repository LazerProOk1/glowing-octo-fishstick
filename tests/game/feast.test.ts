import { describe, expect, it } from 'vitest';
import { newEconomy } from '../../src/game/economy';
import { feastAuthorityGain, feastError, holdFeast } from '../../src/game/feast';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world = { params: defaultParams('1') } as World;
const start = () => ({ ...newEconomy(world, []), food: 10_000, wood: 3_000 });

describe('holdFeast', () => {
  it.each([-6, -12, undefined])('accepts exact costs on the first month (last feast: %s)', (lastFeastMonth) => {
    const eco = Object.freeze({ ...start(), lastFeastMonth });
    expect(holdFeast(eco)).toEqual({
      ...eco, food: 0, wood: 0, authority: eco.authority + 600, lastFeastMonth: 0,
    });
  });

  it.each([
    [{ food: 9_999 }, 'noFood'],
    [{ wood: 2_999 }, 'noWood'],
  ] as const)('rejects insufficient stocks (%j)', (stocks, error) => {
    expect(holdFeast({ ...start(), ...stocks })).toBe(error);
  });

  it('can replenish authority during unrest', () => {
    const eco = { ...start(), unrest: true, authority: 0 };
    expect(holdFeast(eco)).toMatchObject({ food: 0, wood: 0, authority: 600 });
  });

  const fourVillages = [0, 1, 2, 3].map((id) => ({ id, pop: 20, carry: 0, slots: [], way: null }));

  it('rejects a feast at 90 / 90 without spending stocks or starting a cooldown', () => {
    const eco = Object.freeze({ ...start(), authority: 9_000, provinces: fourVillages, lastFeastMonth: undefined });
    expect(feastError(eco)).toBe('noAuthorityRoom');
    expect(feastAuthorityGain(eco)).toBe(0);
    expect(holdFeast(eco)).toBe('noAuthorityRoom');
    expect(eco).toMatchObject({ food: 10_000, wood: 3_000, authority: 9_000 });
    expect(eco.lastFeastMonth).toBeUndefined();
  });

  it('adds only the two remaining authority at 88 / 90', () => {
    const eco = { ...start(), authority: 8_800, provinces: fourVillages };
    expect(feastError(eco)).toBeNull();
    expect(feastAuthorityGain(eco)).toBe(200);
    expect(holdFeast(eco)).toMatchObject({ food: 0, wood: 0, authority: 9_000, lastFeastMonth: 0 });
  });

  it('blocks a repeat before six months and respects the authority cap', () => {
    const first = holdFeast(start());
    if (typeof first === 'string') throw new Error(first);
    const stocked = { ...first, food: 10_000, wood: 3_000, authority: 4_900 };
    expect(holdFeast(stocked)).toBe('tooSoon');
    expect(holdFeast({ ...stocked, monthsRun: 5 })).toBe('tooSoon');
    expect(holdFeast({ ...stocked, monthsRun: 6 })).toMatchObject({
      food: 0, wood: 0, authority: 5_000, lastFeastMonth: 6,
    });
  });
});
