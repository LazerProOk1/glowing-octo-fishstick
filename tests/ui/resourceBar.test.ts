import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { authorityCap, localPopulationAuthority, materialCap, stepEconomy, type Economy } from '../../src/game/economy';
import { newResearch } from '../../src/game/tech/state';
import { provinceName } from '../../src/game/names';
import { formatInt } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { provinceListModel, resourceBarModel, formatBarInt } from '../../src/ui/resourceBar';

const start: Economy = {
  provinces: [
    { id: 1, pop: 90, way: 'fields', carry: 0, slots: [] },
    { id: 2, pop: 40, way: 'fields', carry: 0, slots: [] },
    { id: 3, pop: 30, way: 'fields', carry: 0, slots: [] },
  ],
  food: 60000,
  wood: 5000,
  stone: 0,
  authority: 1000,
  lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled: 0 },
  monthsRun: 0,
  seed: 't',
  season: 'spring',
  famineStreak: 0,
  knownFinds: [], goalsDone: [], pending: null, lastChoiceMonth: {},
  events: [],
};

describe('resourceBarModel', () => {
  it('shows the settlement population and whole stocks in order, with storage caps and grouped digits', () => {
    expect(resourceBarModel(start).map(({ label, value, cap, delta }) => [label, value, cap, delta])).toEqual([
      ['Население', '160', '', ''],
      ['Еда', '600', ' / 1\u202f460', ''],
      ['Дерево', '50', ' / 620', ''],
      ['Камень', '0', ' / 620', ''],
      ['Власть вождя', '10', ' / 80', ''],
    ]);
  });

  it('floors hundredths, signs visible deltas and gives food its monthly tooltip', () => {
    const cells = resourceBarModel({
      ...start,
      food: 31299,
      wood: 4499,
      stone: 99,
      lastMonth: { ...start.lastMonth, food: 1499, wood: -501, stone: 99 },
    });
    const [, food, wood, stone] = cells;
    expect(food).toMatchObject({
      value: '312', delta: '+14', title: 'Еда: прирост за месяц +14. Люди едят по 1 в месяц.',
    });
    // Truncated toward zero, like the whole part of the hover card's «Итого» (−5,01 → −5).
    expect(wood).toMatchObject({ value: '44', delta: '−5', title: 'Дерево: прирост за месяц −5.' });
    expect(stone).toMatchObject({ value: '0', delta: '', title: 'Камень: прирост за месяц 0.' });
  });

  it('marks a full wood stock at the exact cap and clears the hint when storage grows', () => {
    const cap = materialCap(start);
    const hint = 'Запас дерева полон. Постройте амбар (он увеличивает и склад материалов) или потратьте дерево.';
    const wood = (eco: Economy) => resourceBarModel(eco, world, 0).find(c => c.resource === 'wood')!;
    const full = { ...start, wood: cap };
    expect(wood(full).note).toBe('полон');
    expect(wood(full).card?.note).toContain(hint);
    expect(wood(full).title).toContain(hint);
    expect(wood({ ...full, wood: cap + 1 }).note).toBe('полон');
    expect(wood({ ...full, wood: cap - 1 }).note).toBeUndefined();
    expect(wood({ ...full, wood: cap - 1 }).title).not.toContain(hint);
    expect(wood({ ...full, provinces: full.provinces.map((p, i) => i === 0
      ? { ...p, slots: [{ building: 'granary' as const, monthsLeft: 0 }] } : p) }).note).toBeUndefined();
    expect(resourceBarModel(full).find(c => c.resource === 'wood')?.title).toContain(hint);
    expect(resourceBarModel({ ...full, stone: cap }).find(c => c.resource === 'stone')?.note).toBeUndefined();
  });

  it('shows fractional monthly authority gains and losses with cap, and «предел» when full', () => {
    const provinces: Economy['provinces'] = [...start.provinces, { id: 4, pop: 20, way: 'fields', carry: 0, slots: [] }];
    const gain = resourceBarModel({ ...start, provinces, authority: 1050, lastMonth: { ...start.lastMonth, authority: 130 } }).at(-1);
    const loss = resourceBarModel({ ...start, authority: 1049, lastMonth: { ...start.lastMonth, authority: -50 } }).at(-1);

    expect(gain).toMatchObject({ resource: 'authority', value: '11', cap: ' / 90', delta: '+1,3/мес.' });
    expect(gain?.title).toBe('Власть вождя: за месяц +1,3. Содержание земель: неизвестно без карты.');
    expect(loss).toMatchObject({ value: '10', cap: ' / 80', delta: '−0,5/мес.' });

    const cappedEco: Economy = { ...start, authority: authorityCap(start) };
    const atCap = resourceBarModel(cappedEco, world, 0).at(-1);
    expect(atCap).toMatchObject({ value: '80', cap: ' / 80', delta: 'предел' });
    expect(atCap?.card?.note).toContain('теряется');
    expect(atCap?.card?.note).toContain('Потратьте власть на основание поселений, переселение или укрепление контроля.');

    const nineProvinces: Province[] = Array.from({ length: 9 }, (_, id) => ({
      id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
      biome: 'plains', cellCount: 150, coastal: false, lakeside: false,
    }));
    const droppingEco: Economy = {
      ...start,
      authority: authorityCap({ provinces: nineProvinces.map(({ id }) => ({ id, pop: 10, way: 'herds' as const, carry: 0, slots: [] })) }),
      provinces: nineProvinces.map(({ id }) => ({ id, pop: 10, way: 'herds' as const, carry: 0, slots: [] })),
    };
    const dropping = resourceBarModel(droppingEco, {
      ...world,
      provinces: nineProvinces,
    }, 0).at(-1);
    expect(dropping?.delta).toBe('предел');
    expect(dropping?.card?.total?.amount).toMatch(/^−/);
  });
});

const plains: BiomeDef = {
  id: 'plains', nameKey: 'biome.plains', kind: 'land', fantasy: false,
  color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
  economy: { food: 100, wood: 0, stone: 0, capacity: 220, travelDays: 3, ways: ['fields', 'herds'] },
};
const provinces: Province[] = [0, 1, 2, 3].map((id) => ({
  id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
  biome: plains.id, cellCount: 150, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('list'), provinces, biomes: [plains] } as World;

it('shows actual discounted governance upkeep, exactly as charged by the monthly economy', () => {
  const eco: Economy = { ...start, capitalId: 1, authority: 5000,
    provinces: [...start.provinces, { id: 0, pop: 20, way: 'fields', carry: 0, slots: [] }],
    research: { ...newResearch(), completed: { B04: 0 } } };
  // Four isolated settlements: burden 13, capacity 8; (300 + 250) × 90% = 495.
  const next = stepEconomy(eco, world, 31, false);
  expect(eco.authority + localPopulationAuthority(eco) - next.authority).toBe(495);
  const authority = resourceBarModel(eco, world, 0).at(-1)!;
  expect(authority.title).toContain('Содержание земель: −4,95.');
  expect(authority.card?.rows).toContainEqual({ label: 'Управление землями (13/8)', amount: '−4,95', tone: 'negative' });
});

it('explains army food separately from civilian food and includes it in the balance', () => {
  const baseline = resourceBarModel(start, world, 0).find(({ resource }) => resource === 'food');
  const food = resourceBarModel(start, world, 0, 30).find(({ resource }) => resource === 'food');
  expect(food?.card?.rows).toContainEqual({ label: 'Питание войска · 30 чел.', amount: '−30', tone: 'negative' });
  expect(food?.card?.total).not.toEqual(baseline?.card?.total);
  expect(food?.card?.note).toContain('при нынешнем населении, войске и хозяйстве');
});

describe('provinceListModel', () => {
  it('lists owned provinces in order with localized biome, capacity and current monthly net food', () => {
    const eco: Economy = { ...start, provinces: [
      { id: 2, pop: 120, way: 'herds', carry: 0, slots: [{ building: 'farm', monthsLeft: 0 }] },
      { id: 1, pop: 20, way: 'herds', carry: 0, slots: [{ building: 'farm', monthsLeft: 1 }], settling: 6 },
    ] };
    const rows = provinceListModel(world, eco);

    expect(rows.map(({ id, name, biome, population, food, statuses }) => ({ id, name, biome, population, food, statuses }))).toEqual([
      { id: 2, name: provinceName('list', 2), biome: 'равнины', population: '120 / 220', food: '+30', statuses: [] },
      { id: 1, name: provinceName('list', 1), biome: 'равнины', population: '20 / 220', food: '−10', statuses: ['building', 'settling'] },
    ]);
    expect(provinceListModel(world, { ...eco, provinces: [] })).toEqual([]);
  });

  it('marks populated provinces during actual shared-store famine, not merely local food deficits', () => {
    const eco: Economy = { ...start, season: 'winter', provinces: [
      { id: 1, pop: 50, way: 'fields', carry: 0, slots: [], settling: 0 },
      { id: 2, pop: 0, way: 'fields', carry: 0, slots: [] },
    ] };
    expect(provinceListModel(world, eco)[0]).toMatchObject({ food: '−50', statuses: [] });
    expect(provinceListModel(world, { ...eco, food: 0, famineStreak: 1 }).map(({ statuses }) => statuses)).toEqual([['hungry'], []]);
  });

  it('sorts provinces by people (default), monthly food, or ability to send settlers', () => {
    const eco: Economy = {
      ...start,
      food: 10_000,
      wood: 10_000,
      authority: 5_000,
      provinces: [
        { id: 0, pop: 20, way: 'herds', carry: 0, slots: [{ building: 'farm', monthsLeft: 0 }] },
        { id: 1, pop: 120, way: 'fields', carry: 0, slots: [] },
        { id: 2, pop: 60, way: 'herds', carry: 0, slots: [] },
      ],
    };
    expect(provinceListModel(world, eco).map(({ id }) => id)).toEqual([1, 2, 0]);
    expect(provinceListModel(world, eco, 'food').map(({ id }) => id)).toEqual([0, 2, 1]);
    const busy = [{ home: 1, province: 1, next: 2, progress: 0, path: [], target: 2 }];
    expect(provinceListModel(world, eco, 'settlers', busy).map(({ id, canSettle }) => [id, canSettle])).toEqual([
      [2, true], [1, false], [0, false],
    ]);
  });
});

describe('formatInt', () => {
  it('groups thousands with a thin space and keeps the minus sign', () => {
    expect(formatInt(10850)).toBe('10 850');
    expect(formatInt(197647)).toBe('197 647');
    expect(formatInt(999)).toBe('999');
    expect(formatInt(-1234)).toBe('−1 234');
  });
});

describe('formatBarInt', () => {
  it('keeps 4-digit numbers intact and abbreviates >= 10 000 as «12,3 тыс.»', () => {
    expect(formatBarInt(9999)).toBe('9 999');
    expect(formatBarInt(10000)).toBe('10 тыс.');
    expect(formatBarInt(12345)).toBe('12,3 тыс.');
    expect(formatBarInt(-12345)).toBe('−12,3 тыс.');
  });

  it('abbreviates large resource stocks and caps in the top bar while keeping exact numbers in hover cards', () => {
    const bigEco: Economy = {
      ...start,
      provinces: Array.from({ length: 10 }, (_, i) => ({
        id: i, pop: 200, way: 'herds' as const, carry: 0, slots: [],
      })),
      food: 1_234_500,
      wood: 1_050_000,
    };
    const bigWorld = {
      ...world,
      provinces: Array.from({ length: 10 }, (_, id) => ({
        id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
        biome: plains.id, cellCount: 150, coastal: false, lakeside: false,
      })),
    } as World;
    const cells = resourceBarModel(bigEco, bigWorld, 0);
    expect(cells[0]).toMatchObject({ value: '2\u202f000' });
    expect(cells[1]).toMatchObject({ value: '12,3 тыс.', cap: ' / 12,5 тыс.' });
    expect(cells[1]?.card?.value).toBe('12\u202f345 / 12\u202f500');
    expect(cells[2]).toMatchObject({ value: '10,5 тыс.', cap: ' / 4\u202f300' });
  });
});

describe('resourceBarModel hover cards', () => {
  it('has no cards without a world, and a card per cell with one', () => {
    expect(resourceBarModel(start).map(({ card }) => card)).toEqual([null, null, null, null, null]);
    const eco: Economy = { ...start, provinces: start.provinces.map((p) => ({ ...p, way: 'herds' as const })) };
    const cells = resourceBarModel(eco, world, 0);
    expect(cells.every(({ card }) => card !== null)).toBe(true);
    const food = cells[1]!.card!;
    expect(food.title).toBe('Прогноз на апрель');
    expect(food.rows.map(({ label }) => label)).toContain('Едят 160 чел.');
    expect(food.total?.label).toBe('Итого за месяц');

    // November tick (250 days after 1 March) -> next month is December (winter): food forecast header & wood burn.
    const winterCells = resourceBarModel(eco, world, 250);
    expect(winterCells[1]!.card!.title).toBe('Прогноз на декабрь');
    const wood = winterCells[2]!;
    expect(wood.delta).toBe('−16');
    expect(wood.card!.rows.map(({ label }) => label)).toContain('Дрова на зиму');
    expect(wood.card!.total?.amount).toBe('−16');
  });
});


it('includes the outgoing food tribute in the next-month breakdown and forecast', () => {
  const eco = { ...start, food: 100_000 };
  const tribe = {
    id: 2, name: 'test', colour: 0, eco: start, settlers: [], kin: false, parent: null,
    attitude: 0, met: true, lastGiftMonth: -99, tribute: { payer: 'player' as const, food: 3000, until: 2 },
  };
  const food = resourceBarModel(eco, world, 0, 0, [], [tribe]).find(c => c.resource === 'food')!;
  expect(food.card?.rows).toContainEqual({ label: 'Дань по действующим договорам', amount: '−30', tone: 'negative' });
  expect(food.card?.note).toContain('Учтена исходящая дань');
});
