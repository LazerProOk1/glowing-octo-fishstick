import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/game/buildings';
import { newEconomy, startBuilding, type Slot } from '../../src/game/economy';
import { newResearch } from '../../src/game/tech/state';
import { t } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { buildingSlotModel, buildMenuModel, granaryGuide } from '../../src/ui/buildMenu';

const world = {
  params: defaultParams('construction'), provinces: [{ id: 0, cellCount: 300, isLand: true }], biomes: [],
} as unknown as World;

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
    expect(menu?.find(({ id }) => id === 'granary')?.cost).toBe(t('build.wood').replace('{n}', '50'));
    expect(menu?.find(({ id }) => id === 'shrine')?.cost).toBe(
      `${t('build.wood').replace('{n}', '40')} · ${t('build.stone').replace('{n}', '10')}`,
    );
  });

  it('explains resource shortages and province limits while leaving valid choices enabled', () => {
    const economy = newEconomy(world, [0]);
    const province = economy.provinces[0]!;
    province.slots[0] = { building: 'sawmill', monthsLeft: 0 };
    economy.wood = 4000;
    const menu = buildMenuModel(economy, world, 0, 1);
    expect(menu?.map(({ reason }) => reason)).toEqual([
      null, t('build.maxReached'), t('build.noStoneHere'), 'Нужно ещё 10 дерева', 'Нужно ещё 10 дерева', 'Нужно ещё 10 камня',
    ]);
  });

  it('shows a busy explanation for every option in a free slot while construction is underway', () => {
    const economy = startBuilding(newEconomy(world, [0]), world, 0, 0, 'farm');
    if (typeof economy === 'string') throw new Error(economy);
    expect(buildMenuModel(economy, world, 0, 1)?.map(({ reason }) => reason)).toEqual(
      BUILDINGS.map(() => t('build.busy')),
    );
  });

  it('shows the actual research-adjusted price and exact shortage', () => {
    const economy = { ...newEconomy(world, [0]), wood: 3799,
      research: { ...newResearch(), completed: { B02: 1 } } };
    const menu = buildMenuModel(economy, world, 0, 0);
    expect(menu?.find(c => c.id === 'farm')).toMatchObject({
      cost: t('build.wood').replace('{n}', '38'),
      reason: t('build.needWood').replace('{n}', '0,01'),
    });
    expect(menu?.find(c => c.id === 'granary')?.cost).toBe(t('build.wood').replace('{n}', '47,5'));
    const funded = { ...economy, wood: 3800 };
    expect(buildMenuModel(funded, world, 0, 0)?.find(c => c.id === 'farm')?.reason).toBeNull();
    const result = startBuilding(funded, world, 0, 0, 'farm');
    if (typeof result === 'string') throw new Error(result);
    expect(result.wood).toBe(0);
  });

  it('does not offer construction in a water province even if its id appears in economy state', () => {
    const economy = newEconomy(world, [0]);
    const water = { ...world, provinces: [{ ...world.provinces[0]!, isLand: false }] };
    expect(buildMenuModel(economy, water, 0, 0)).toBeNull();
    expect(granaryGuide(economy, water)).toBeNull();
    expect(startBuilding(economy, water, 0, 0, 'farm')).toBe('notOwn');
  });

  it('does not show a menu for occupied slots, invalid slots, or provinces the player does not own', () => {
    const economy = newEconomy(world, [0]);
    economy.provinces[0]!.slots[0] = { building: 'sawmill', monthsLeft: 0 };
    expect(buildMenuModel(economy, world, 0, 0)).toBeNull();
    expect(buildMenuModel(economy, world, 0, -1)).toBeNull();
    expect(buildMenuModel(economy, world, 0, 4)).toBeNull();
    expect(buildMenuModel(economy, world, 1, 0)).toBeNull();
  });
});

describe('buildMenuModel effects', () => {
  it('adds what a building would give in this province now', () => {
    const plains = {
      id: 'plains', economy: { food: 100, wood: 30, stone: 10, capacity: 200, travelDays: 3, ways: ['fields'] },
    };
    const rich = { ...world, biomes: [plains], provinces: [{ id: 0, cellCount: 300, isLand: true, biome: 'plains' }] } as unknown as World;
    const economy = { ...newEconomy(rich, [0]), season: 'summer' as const };
    const effect = (id: string) => buildMenuModel(economy, rich, 0, 1)?.find((choice) => choice.id === id)?.effect;
    expect(effect('farm')).toMatch(/^\+25% еды · \+\d+ в мес\.$/);
    expect(effect('housing')).toBe(`${t('effect.housing')} · +50 чел.`);
    expect(effect('granary')).toBe(t('effect.granary'));
  });
});

describe('buildingSlotModel', () => {
  it('distinguishes empty, under construction, and completed slots', () => {
    const farm: Slot = { building: 'farm', monthsLeft: 2 };
    expect(buildingSlotModel(null)).toBeNull();
    expect(buildingSlotModel(farm)).toMatchObject({ progress: 0 });
    expect(buildingSlotModel({ ...farm, monthsLeft: 1 })).toEqual({
      id: 'farm', name: t('building.farm'), title: t('build.remaining').replace('{n}', '1'), progress: 0.5, remaining: 'ещё 1 мес.',
      card: { title: t('building.farm'), value: 'ещё 1 мес.', rows: [], note: t('effect.farm') },
    });
    expect(buildingSlotModel({ ...farm, monthsLeft: 0 })).toEqual({
      id: 'farm', name: t('building.farm'), title: `${t('building.farm')}: ${t('effect.farm')}`, progress: null, remaining: null,
      card: { title: t('building.farm'), value: '', rows: [], note: t('effect.farm') },
    });
  });
});

describe('granaryGuide', () => {
  it('finds an available slot without paying, then points to the three-month countdown', () => {
    const economy = newEconomy(world, [0]);
    const wood = economy.wood;
    expect(granaryGuide(economy, world)).toEqual({ province: 0, slot: 0, kind: 'choose' });
    expect(economy.wood).toBe(wood);
    expect(economy.provinces[0]?.slots[0]).toBeNull();

    const started = startBuilding(economy, world, 0, 0, 'granary');
    if (typeof started === 'string') throw new Error(started);
    expect(granaryGuide(started, world)).toEqual({ province: 0, slot: 0, kind: 'working' });
    expect(buildingSlotModel(started.provinces[0]?.slots[0] ?? null)?.remaining).toBe('ещё 3 мес.');
    expect(granaryGuide({ ...started, goalsDone: ['granary'] }, world)).toBeNull();
  });

  it('keeps guidance available when the menu can explain a shortage', () => {
    expect(granaryGuide({ ...newEconomy(world, [0]), wood: 0 }, world)).toEqual({ province: 0, slot: 0, kind: 'choose' });
  });

  it('prefers a place ready to build and stops when the first granary is complete', () => {
    const two = { ...world, provinces: [...world.provinces, { ...world.provinces[0]!, id: 1 }] };
    const economy = newEconomy(two, [0, 1]);
    economy.provinces[0]!.slots[0] = { building: 'farm', monthsLeft: 1 };
    expect(granaryGuide(economy, two)).toEqual({ province: 1, slot: 0, kind: 'choose' });
    economy.provinces[0]!.slots[0] = { building: 'granary', monthsLeft: 0 };
    expect(granaryGuide(economy, two)).toBeNull();
  });
});
