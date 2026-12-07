import { describe, expect, it, vi } from 'vitest';
import type { Economy } from '../../src/game/economy';
import type { Tribe } from '../../src/game/tribes';
import { EXPLORED, UNKNOWN, VISIBLE } from '../../src/game/visibility';
import { TRIBE_COLOURS } from '../../src/render/tribeColours';
import {
  metTribeLabels,
  ownerColours,
  sameProvinceIds,
  syncTribeView,
  visibleOwners,
} from '../../src/ui/tribeRender';

function tribe(id: number, colour: number, provinces: number[], met: boolean): Tribe {
  return {
    id,
    name: `Племя ${id}`,
    colour,
    eco: { provinces: provinces.map((pid) => ({ id: pid })) } as unknown as Economy,
    settlers: [],
    kin: false,
    parent: null,
    attitude: 0,
    met,
    lastGiftMonth: -99,
  };
}

describe('tribeRender helpers', () => {
  it('masks unexplored tribe provinces to 0 while keeping player and explored land', () => {
    const eco = { provinces: [{ id: 0 }] } as unknown as Economy;
    const tribes = [tribe(2, 0, [1, 2], true), tribe(3, 1, [3], false)];
    const vis = Uint8Array.of(VISIBLE, EXPLORED, UNKNOWN, UNKNOWN);

    expect(Array.from(visibleOwners(eco, tribes, vis))).toEqual([1, 2, 0, 0]);
  });

  it('maps ownerColours by tribe.id using TRIBE_COLOURS at tribe.colour', () => {
    const tribes = [tribe(2, 4, [1], true), tribe(22, 1, [2], true)];
    const colours = ownerColours(tribes);
    expect(colours[0]).toBe(0);
    expect(colours[1]).toBe(0);
    expect(colours[2]).toBe(TRIBE_COLOURS[4]);
    expect(colours[22]).toBe(TRIBE_COLOURS[1]);
  });

  it('builds tribe labels for met tribes only on their visible provinces', () => {
    const tribes = [
      tribe(2, 0, [1, 2], true),
      tribe(3, 1, [3, 4], false),
    ];
    const vis = Uint8Array.of(VISIBLE, VISIBLE, UNKNOWN, VISIBLE, VISIBLE);
    expect(metTribeLabels(tribes, vis, 'seed')).toEqual([
      { name: 'Племя 2', provinces: [1], colour: TRIBE_COLOURS[0] },
    ]);
  });

  it('checks province id arrays and syncs view and tooltip', () => {
    expect(sameProvinceIds([{ id: 1 }, { id: 2 }], [{ id: 1 }, { id: 2 }])).toBe(true);
    expect(sameProvinceIds([{ id: 1 }], [{ id: 1 }, { id: 2 }])).toBe(false);
    expect(sameProvinceIds([{ id: 1 }], [{ id: 3 }])).toBe(false);

    const view = {
      setOwnerColours: vi.fn(),
      setProvinceOwners: vi.fn(),
      setTribeLabels: vi.fn(),
      setWarOwners: vi.fn(),
    };
    const tooltip = { setTribes: vi.fn() };
    const eco = { provinces: [{ id: 0 }] } as unknown as Economy;
    const tribes = [{ ...tribe(2, 0, [1, 2], true), relation: 'war' as const }];
    const vis = Uint8Array.of(VISIBLE, VISIBLE, UNKNOWN);

    const owners = syncTribeView(view, eco, tribes, vis, 'seed', false, tooltip);
    expect(Array.from(owners)).toEqual([1, 2, 0]);
    expect(view.setOwnerColours).not.toHaveBeenCalled();
    expect(view.setProvinceOwners).toHaveBeenCalledWith(owners);
    expect(view.setTribeLabels).toHaveBeenCalledWith([{ name: 'Племя 2', provinces: [1], colour: TRIBE_COLOURS[0] }]);
    expect(view.setWarOwners).toHaveBeenCalledWith([2]);
    expect(tooltip.setTribes).toHaveBeenCalledWith(tribes);

    syncTribeView(view, eco, tribes, vis, 'seed', true);
    expect(view.setOwnerColours).toHaveBeenCalledWith([0, 0, TRIBE_COLOURS[0]]);
  });
});
