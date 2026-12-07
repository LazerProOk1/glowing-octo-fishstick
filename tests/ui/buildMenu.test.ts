import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/game/buildings';
import { newEconomy, startBuilding, type Slot } from '../../src/game/economy';
import { t } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { buildingSlotModel, buildMenuModel } from '../../src/ui/buildMenu';

const world = {
  params: defaultParams('construction'), provinces: [{ id: 0, cellCount: 300 }],
} as World;

describe('buildMenuModel', () => {
  it('lists the catalog in order with localized terms and omits zero costs', () => {
    const economy = { ...newEconomy(world, [0]), stone: 2000 };
    const menu = buildMenuModel(economy, world, 0, 1);
    expect(menu?.map(({ id }) => id)).toEqual(BUILDINGS.map(({ id }) => id));
    expect(menu?.find(({ id }) => id === 'farm')).toEqual({
      id: 'farm', name: t('building.farm'), effect: t('effect.farm'),
      cost: t('build.wood').replace('{n}', '40'), duration: t('build.months').replace('{n}', '2'),
      reason: null,
    });
    expect(menu?.find(({ id }) => id === 'granary')?.cost).toBe(
      `${t('build.wood').replace('{n}', '40')} · ${t('build.stone').replace('{n}', '20')}`,
    );
  });

  it('explains resource shortages and province limits while leaving valid choices enabled', () => {
    const economy = newEconomy(world, [0]);
    const province = economy.provinces[0]!;
    province.slots[0] = { building: 'sawmill', monthsLeft: 0 };
    economy.wood = 4000;
    const menu = buildMenuModel(economy, world, 0, 1);
    expect(menu?.map(({ reason }) => reason)).toEqual([
      null, t('build.maxReached'), null, t('build.noWood'), t('build.noStone'),
    ]);
  });

  it('shows a busy explanation for every option in a free slot while construction is underway', () => {
    const economy = startBuilding(newEconomy(world, [0]), world, 0, 0, 'farm');
    if (typeof economy === 'string') throw new Error(economy);
    expect(buildMenuModel(economy, world, 0, 1)?.map(({ reason }) => reason)).toEqual(
      BUILDINGS.map(() => t('build.busy')),
    );
  });

  it('does not show a menu for occupied slots, invalid slots, or provinces the player does not own', () => {
    const economy = newEconomy(world, [0]);
    economy.provinces[0]!.slots[0] = { building: 'sawmill', monthsLeft: 0 };
    expect(buildMenuModel(economy, world, 0, 0)).toBeNull();
    expect(buildMenuModel(economy, world, 0, -1)).toBeNull();
    expect(buildMenuModel(economy, world, 0, 3)).toBeNull();
    expect(buildMenuModel(economy, world, 1, 0)).toBeNull();
  });
});

describe('buildingSlotModel', () => {
  it('distinguishes empty, under construction, and completed slots', () => {
    const farm: Slot = { building: 'farm', monthsLeft: 2 };
    expect(buildingSlotModel(null)).toBeNull();
    expect(buildingSlotModel(farm)).toMatchObject({ progress: 0 });
    expect(buildingSlotModel({ ...farm, monthsLeft: 1 })).toEqual({
      id: 'farm', name: t('building.farm'), title: t('build.remaining').replace('{n}', '1'), progress: 0.5,
      card: { title: 'Ферма', value: 'ещё 1 мес.', rows: [], note: t('effect.farm') },
    });
    expect(buildingSlotModel({ ...farm, monthsLeft: 0 })).toEqual({
      id: 'farm', name: t('building.farm'), title: `${t('building.farm')}: ${t('effect.farm')}`, progress: null,
      card: { title: 'Ферма', value: '', rows: [], note: t('effect.farm') },
    });
  });
});
