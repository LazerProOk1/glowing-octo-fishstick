import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { newEconomy, startBuilding } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { provincePanelModel } from '../../src/ui/provincePanel';

const plains: BiomeDef = {
  id: 'plains', nameKey: 'biome.plains', kind: 'land', fantasy: false,
  color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
  economy: { food: 141, wood: 24, stone: 5, capacity: 220, travelDays: 3, ways: ['herds'] },
};

function tiny(cellCount = 150, biome = plains): World {
  const provinces: Province[] = [0, 1].map((id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
    biome: biome.id, cellCount, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('panel-test'), provinces, biomes: [biome] } as World;
}

describe('provincePanelModel', () => {
  it('does not expose an owned province under fog or show a missing selection', () => {
    const world = tiny();
    const economy = newEconomy(world, [0]);
    const vis = Uint8Array.of(0, 1, 1);

    expect(provincePanelModel(world, economy, vis, 0)).toBeNull();
    expect(provincePanelModel(world, economy, vis, 2)).toBeNull();
    expect(provincePanelModel(world, economy, vis, null)).toBeNull();
  });

  it('does not open a panel for visible water', () => {
    const world = tiny();
    const [land, water] = world.provinces;
    world.provinces = [land!, { ...water!, isLand: false, water: 'sea', biome: 'ocean' }];

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 1)).toBeNull();
  });

  it('shows location and what settling would give for a visible neutral province', () => {
    const world = tiny();
    const model = provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 1);

    expect(model).toMatchObject({
      name: provinceName(world.params.seed, 1), biome: 'Равнины', place: 'Равнины',
      status: 'Ничейная земля', find: null, owned: null,
    });
    expect(model && 'settle' in model ? model.settle.rows.map(({ label }) => label) : [])
      .toEqual(expect.arrayContaining(['Прокормит людей', 'Камень', 'Содержание власти']));
    expect(model).not.toHaveProperty('size');
  });

  it('lists departures to explored land and keeps the adjacent 17-person settlement blocked', () => {
    const world = tiny();
    world.provinces = [[1], [0, 2], [1]].map((neighbors, id) => ({ ...world.provinces[0]!, id, neighbors }));
    const economy = newEconomy(world, [0, 1]);
    economy.provinces[1]!.pop = 17;
    expect(provincePanelModel(world, economy, Uint8Array.of(2, 2, 1), 2)).toMatchObject({
      departure: { target: 2, origins: [
        { home: 0, days: 12, reason: null },
        { home: 1, days: null, reason: 'Нужно не меньше 30 жителей' },
      ] },
    });
  });

  it('exposes a visible three-month countdown for a new granary', () => {
    const world = tiny();
    const economy = startBuilding(newEconomy(world, [0]), world, 0, 0, 'granary');
    if (typeof economy === 'string') throw new Error(economy);
    const model = provincePanelModel(world, economy, Uint8Array.of(2, 1), 0);
    expect(model && 'construction' in model ? model.construction.slots[0]?.building : null).toMatchObject({
      id: 'granary', remaining: 'ещё 3 мес.',
    });
  });

  it('shows population and floors fractional positive net flows for an owned province', () => {
    const world = tiny();

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned).toEqual({
      control: 100, pop: 90, cap: 220, population: '90 из 220', fill: 90 / 220,
      growth: '+1,2 в мес.', // well fed: the start store covers at least two months of eating
      tier: {
        label: 'деревня',
        card: {
          title: 'Деревня',
          value: '+1 место под постройку',
          rows: [],
          note: 'От 150 жителей станет городом (+2 места).',
        },
      },
      populationCard: expect.objectContaining({ value: '90 из 220', total: expect.objectContaining({ amount: '220' }) }),
      foodWorkers: 64, otherWorkers: 26,
      workCards: expect.objectContaining({ food: expect.objectContaining({ value: '64' }) }),
      flow: { food: '0', wood: '+5', stone: '0' }, slots: 3,
      cards: expect.objectContaining({ food: expect.objectContaining({ title: 'Еда' }) }),
      way: expect.objectContaining({ current: expect.objectContaining({ way: 'herds' }), retrain: null }),
    });
  });

  it('explains the population cap by land, water and housing, and says tight when full', () => {
    const world = tiny(10, { ...plains, economy: { food: 82, wood: 0, stone: 0, capacity: 8, travelDays: 3, ways: ['herds'] } });
    world.provinces[0] = { ...world.provinces[0]!, coastal: true };
    const owned = provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned;
    expect(owned?.populationCard.rows.map(({ label, amount }) => [label, amount])).toEqual([
      ['Земля: равнины', '+8'], ['Вода рядом', '+40'],
    ]);
    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)).toMatchObject({ place: 'Равнины · у воды' });
  });

  it('shows «тесно» when the province is at its cap', () => {
    const world = tiny(10, { ...plains, economy: { food: 82, wood: 0, stone: 0, capacity: 8, travelDays: 3, ways: ['herds'] } });
    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned?.growth).toBe('тесно');
  });

  it('floors a fractional food deficit and caps the meter when a province is overcrowded', () => {
    const world = tiny(10, { ...plains, economy: { food: 82, wood: 0, stone: 0, capacity: 8, travelDays: 3, ways: ['herds'] } });

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned).toMatchObject({
      pop: 90, cap: 8, population: '90 из 8', fill: 1, flow: { food: '−17', wood: '0', stone: '0' }, slots: 2,
    });
  });

  it.each([[149, 2], [150, 3], [300, 4], [450, 5], [600, 5]])(
    'shows %i cells with %i building slots', (cells, slots) => {
      const world = tiny(cells);
      expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1), 0)?.owned?.slots).toBe(slots);
    },
  );

  it('explains the «За месяц» numbers with this province\'s own lines', () => {
    const world = tiny();
    const cards = provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned?.cards;
    expect(cards?.food.rows.map(({ label }) => label)).toEqual(['Стада · 1 провинция · весна ×100 %', 'Едят 90 чел.']);
    expect(cards?.wood.rows.map(({ label }) => label)).toEqual(['Работа · 1 провинция']);
  });

  it('shows town tier on owned provinces with slot bonus tooltip', () => {
    const world = tiny();
    const eco = newEconomy(world, [0]);
    const tierOf = (pop: number) => {
      eco.provinces[0]!.pop = pop;
      return provincePanelModel(world, eco, Uint8Array.of(1, 1), 0)?.owned?.tier;
    };
    expect(tierOf(59)).toMatchObject({ label: 'стоянка', card: { title: 'Стоянка' } });
    expect(tierOf(60)).toMatchObject({ label: 'деревня', card: { value: '+1 место под постройку' } });
    expect(tierOf(149)).toMatchObject({ label: 'деревня', card: { value: '+1 место под постройку' } });
    expect(tierOf(150)).toMatchObject({ label: 'город', card: { value: '+2 места под постройку' } });
  });

  it('shows net growth and migration parts when people moved this month', () => {
    const world = tiny();
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.pop = 25;
    eco.provinces[0]!.moved = -1;
    // cap=220, pop=25, wellFed -> growthTenths = floor(10 * 25 * 14 * 220 / (1000 * 220)) = 3
    expect(provincePanelModel(world, eco, Uint8Array.of(1, 1), 0)?.owned?.growth)
      .toBe('−0,7 в мес. (+0,3 рождается · −1 ушло в другое селение)');

    eco.provinces[0]!.moved = 1;
    expect(provincePanelModel(world, eco, Uint8Array.of(1, 1), 0)?.owned?.growth)
      .toBe('+1,3 в мес. (+0,3 рождается · +1 пришло из другого селения)');
  });

  it('names the likely migration counterpart neighbor and never says «к соседям»', () => {
    const world = tiny();
    world.provinces = [
      { ...world.provinces[0]!, neighbors: [1] },
      { ...world.provinces[1]!, neighbors: [0] },
    ];
    const eco = newEconomy(world, [0, 1]);
    eco.provinces[0]!.pop = 25;
    eco.provinces[0]!.moved = -2;
    eco.provinces[1]!.pop = 25;
    eco.provinces[1]!.moved = 2;

    const outLine = provincePanelModel(world, eco, Uint8Array.of(1, 1), 0)?.owned?.growth;
    const inLine = provincePanelModel(world, eco, Uint8Array.of(1, 1), 1)?.owned?.growth;
    expect(outLine).toBe(`−1,7 в мес. (+0,3 рождается · −2 ушло в «${provinceName(world.params.seed, 1)}»)`);
    expect(inLine).toBe(`+2,3 в мес. (+0,3 рождается · +2 пришло из «${provinceName(world.params.seed, 0)}»)`);
    expect(outLine).not.toContain('сосед');
    expect(inLine).not.toContain('сосед');
  });

  it('opens a visible met tribe province in foreign mode with tribe info and diplomacy actions', () => {
    const world = tiny();
    const eco = newEconomy(world, [0]);
    const tribeEco = newEconomy(world, [1]);
    const tribe: Tribe = {
      id: 2, name: 'Велгоры', colour: 2, eco: tribeEco, settlers: [], kin: false, parent: null,
      attitude: 25, met: true, lastGiftMonth: -99, lastTradeMonth: -99,
    };

    const model = provincePanelModel(world, eco, Uint8Array.of(1, 1), 1, null, 0, [tribe]);
    expect(model).toMatchObject({
      name: provinceName(world.params.seed, 1),
      owned: null,
      foreign: {
        id: 2,
        name: 'Велгоры',
        attitudeLabel: 'спокойны',
        giftFood: { label: 'Дар еды', disabled: false },
        giftWood: { label: 'Дар дерева', disabled: false },
        tradeStone: { label: 'Купить камень', chips: [{ text: '60 еды → 45 камня' }] },
        tradeWood: { label: 'Купить дерево', chips: [{ text: '60 еды → 30 дерева' }] },
      },
    });
    expect(model).not.toHaveProperty('construction');
    expect(model).not.toHaveProperty('hire');
    expect(model).not.toHaveProperty('settle');

    const unmet = { ...tribe, met: false };
    const neutral = provincePanelModel(world, eco, Uint8Array.of(1, 1), 1, null, 0, [unmet]);
    expect(neutral).toMatchObject({ status: 'Ничейная земля', owned: null, departure: null });
    expect(neutral).not.toHaveProperty('foreign');
  });
});
