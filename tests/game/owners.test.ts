import { describe, expect, it } from 'vitest';
import type { Economy } from '../../src/game/economy';
import { ownerOf, ownersArray } from '../../src/game/owners';

const territory = (...ids: number[]): Pick<Economy, 'provinces'> => ({
  provinces: ids.map((id) => ({ id, pop: 30, carry: 0, slots: [], way: null })),
});

describe('ownersArray', () => {
  it('uses the visibility length but includes owned provinces even in the fog', () => {
    const owners = ownersArray({
      eco: territory(0, 4),
      tribes: [{ id: 2, eco: territory(2) }, { id: 130, eco: territory(5) }],
      vis: new Uint8Array([2, 2, 0, 1, 0, 0, 0]),
    });
    expect(owners).toEqual(new Int16Array([1, 0, 2, 0, 1, 130, 0]));
    expect(ownerOf(owners, 5)).toBe(130);
    expect(ownerOf(owners, 3)).toBe(0);
    expect(ownerOf(owners, -1)).toBe(0);
    expect(ownerOf(owners, owners.length)).toBe(0);
  });

  it('rebuilds from current territory without mutating the previous snapshot', () => {
    const vis = new Uint8Array(3);
    const before = ownersArray({ eco: territory(0, 1), tribes: [], vis });
    const after = ownersArray({ eco: territory(0), tribes: [{ id: 2, eco: territory(1) }], vis });
    expect(ownerOf(before, 1)).toBe(1);
    expect(ownerOf(after, 1)).toBe(2);
  });
});
