import { describe, expect, it } from 'vitest';
import type { Economy } from '../../src/game/economy';
import { foodProjection, setWay } from '../../src/game/economy';
import { foodOutlook } from '../../src/game/foodOutlook';
import { foodForecastModel, foodRecoveryHints, outlookLine, seasonStrip, waySection, wayWinterLine, yearlyPercent } from '../../src/ui/wayModel';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world = {
  params: { ...defaultParams, seed: 'w' },
  biomes: [{ id: 'plains', nameKey: 'biome.plains', economy: { ways: ['fields', 'herds'] } }],
  provinces: [{ id: 0, isLand: true, biome: 'plains', coastal: true, lakeside: false }],
} as unknown as World;

const eco = (food: number, spoiled = 0): Economy => ({
  provinces: [{ id: 0, pop: 30, way: 'fields', carry: 0, slots: [] }],
  food, wood: 0, stone: 0, authority: 0,
  lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled },
  monthsRun: 0, seed: 'w', season: 'spring', famineStreak: 0, events: [],
  knownFinds: [], goalsDone: [], pending: null, lastChoiceMonth: {},
}) as Economy;

describe('seasonStrip', () => {
  it('labels four seasons, shows zero as a dash and marks the current season', () => {
    const cells = seasonStrip('fields', 0); // tick 0 = March = spring
    expect(cells.map((c) => [c.label, c.text, c.current])).toEqual([
      ['Зима', '—', false], ['Весна', '30 %', true], ['Лето', '70 %', false], ['Осень', '400 %', false],
    ]);
    expect(cells[3]?.title).toBe('осень: 400 %');
  });
});

describe('yearlyPercent', () => {
  it('averages the four seasons', () => {
    expect(yearlyPercent('fields')).toBe(125);
    expect(yearlyPercent('herds')).toBe(95);
  });
});

describe('waySection', () => {
  it('offers allowed ways (fish on the coast), marks the current one and allows switching', () => {
    const section = waySection(world, 0, 'fields', 0, 0);
    expect(section?.choices.map((c) => [c.way, c.current])).toEqual([['fields', true], ['herds', false], ['fish', false]]);
    expect(section?.canSwitch).toBe(true);
    expect(section?.current.year).toBe('за год: 125 %');
    expect(section?.current.blurb).toContain('осенью огромный урожай');
  });
  it('does not offer a switch when only one way is allowed', () => {
    const single = {
      ...world, provinces: [{ id: 0, isLand: true, biome: 'plains', coastal: false, lakeside: false }],
      biomes: [{ id: 'plains', nameKey: 'biome.plains', economy: { ways: ['herds'] } }],
    } as unknown as World;
    expect(waySection(single, 0, 'herds', 0, 0)?.canSwitch).toBe(false);
  });
  it('shows retraining months only while positive; null without a way', () => {
    expect(waySection(world, 0, 'fields', 3, 0)?.retrain).toEqual({
      text: 'Переучиваются ещё 3 мес.: еды вдвое меньше',
      note: 'Вернуться к прежнему промыслу можно без потерь.',
    });
    expect(waySection(world, 0, 'fields', 0, 0)?.retrain).toBeNull();
    expect(waySection(world, 0, null, 0, 0)).toBeNull();
  });
});

describe('foodForecastModel', () => {
  it('warns when the store is about to run out', () => {
    const m = foodForecastModel(eco(0, 500), world, 0);
    expect(m.note).toBe('кончается');
    expect(m.lines.slice(0, 2)).toEqual(['Испортилось за месяц: 5', 'Запасов нет']);
    expect(m.lines).toContain('Зимний минимум не рассчитан: запас иссякает раньше.');
    expect(m.lines.some(line => line.includes('Амбар уменьшает порчу'))).toBe(true);
  });
  it('is silent with a large store and names the leanest month', () => {
    const m = foodForecastModel(eco(100_000_000), world, 0);
    expect(m.note).toBe('');
    expect(m.lines[1]).toMatch(/^До урожая хватит · меньше всего в [а-я]+: [\d\u202f]+$/);
    expect(m.lines.some(line => line.startsWith('Зимний минимум:'))).toBe(true);
  });
});

it('explains seasonal production and storage and names only real military and tribute costs', () => {
  const safe = foodRecoveryHints(eco(10000), 0, false).join(' ');
  expect(safe).toContain('зимой поля не дают еды');
  expect(safe).toContain('Амбар уменьшает порчу');
  expect(safe).not.toContain('Войско');
  expect(safe).not.toContain('Дань');
  const risk = foodRecoveryHints(eco(10000), 20, true).join(' ');
  expect(risk).toContain('едят 20 в месяц');
  expect(risk).toContain('Дань уменьшает запасы');
});

describe('outlookLine', () => {
  it('names the month the store runs dry, or the leanest month and its stock', () => {
    expect(outlookLine({ emptyMonth: 4, lowest: 0, lowestMonth: 4 })).toBe('Кончится в апреле');
    expect(outlookLine({ emptyMonth: null, lowest: 12_050, lowestMonth: 6 })).toBe('До урожая хватит · меньше всего в июне: 120');
  });
});

describe('foodOutlook', () => {
  it('follows the month-by-month projection of the store', () => {
    const start = eco(5_000);
    const path = foodProjection(start, world, 0);
    const outlook = foodOutlook(start, world, 0);
    const empty = path.findIndex((food) => food <= 0);
    // tick 0 is 1 March: the first projected update is April.
    expect(outlook.emptyMonth).toBe(empty < 0 ? null : (3 + empty) % 12 + 1);
    expect(outlook.lowest).toBe(Math.max(0, Math.min(...path)));
    expect(foodOutlook(eco(0), world, 0).emptyMonth).toBe(3);
  });
});

describe('optional winter comparison for a province', () => {
  const terrain = { ...world, biomes: [{ ...world.biomes[0]!, economy: {
    capacity: 100, food: 130, wood: 80, stone: 0, ways: ['fields', 'herds'],
  } }] } as World;
  const debt = (payer: 'player' | 'tribe', until: number) => ({
    tribute: { payer, food: 500, until },
  } as import('../../src/game/tribes').Tribe);
  const troop = [{ owner: 1, warriors: 7 }, { owner: 2, warriors: 500 }];
  it('previews real switching and each outgoing installment without signing or applying anything', () => {
    const start = eco(100_000);
    const tribes = [debt('player', 3), debt('player', 6), debt('tribe', 7)];
    const section = waySection(terrain, 0, 'fields', 0, 0, { eco: start, armies: troop, tribes })!;
    const projected = section.winter?.();
    expect(projected?.outgoing).toBe(true);
    for (const { way } of section.choices) {
      const other = way === 'fields' ? start : setWay(start, terrain, 0, way);
      if (typeof other === 'string') throw Error(other);
      const expected = foodOutlook(other, terrain, 0, 7, [1000,1000,1000,500,500,500]);
      expect(projected?.options.get(way)).toEqual(expected);
    }
    const minimum = (way: 'fields' | 'herds') => projected?.options.get(way)?.winterMinimum?.stock;
    expect(Number.isFinite(minimum('fields'))).toBe(true);
    expect(minimum('fields')).not.toBe(minimum('herds'));
    expect(start.provinces[0]?.way).toBe('fields');
    expect(start.provinces[0]?.retrain).toBeUndefined();
    expect(waySection(terrain, 0, 'fields', 0, 2, {eco:start, armies:troop, tribes})?.winter?.()).toBe(projected);
    expect(waySection(terrain, 0, 'fields', 0, 32, {eco:start, armies:troop, tribes})?.winter?.()).not.toBe(projected);
  });
  it('does not present a store that is already empty as a future loss', () => {
    const line = wayWinterLine(foodOutlook(eco(0), terrain, 0));
    expect(line).toContain('Запасов нет');
    expect(line).not.toContain('Кончится в');
  });
  it('honours free switch-back, and never counts promised incoming food', () => {
    const initial = eco(30_000);
    const trained = setWay(initial, terrain, 0, 'herds');
    if (typeof trained === 'string') throw Error(trained);
    const section = waySection(terrain,0,'herds',6,200,{eco:trained,armies:[],tribes:[debt('tribe',9)]})!;
    const comparison = section.winter?.();
    expect(comparison?.outgoing).toBe(false);
    expect(comparison?.options.get('fields')).toEqual(foodOutlook(initial,terrain,200));
    expect(comparison?.options.get('herds')).toEqual(foodOutlook(trained,terrain,200));
  });
});
