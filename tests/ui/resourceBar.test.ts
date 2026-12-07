import { describe, expect, it } from 'vitest';
import type { Economy } from '../../src/game/economy';
import { resourceBarModel } from '../../src/ui/resourceBar';
import { formatInt } from '../../src/i18n/ru';

const start: Economy = {
  provinces: [{ id: 1, pop: 120, carry: 0, slots: [] }, { id: 2, pop: 50, carry: 0, slots: [] }, { id: 3, pop: 50, carry: 0, slots: [] }],
  food: 30000,
  wood: 5000,
  stone: 0,
  authority: 1000,
  lastMonth: { food: 0, wood: 0, stone: 0, authority: 0 },
  monthsRun: 0,
  seed: 't',
  season: 'spring',
  famineStreak: 0,
  events: [],
};

describe('resourceBarModel', () => {
  it('shows the settlement population and whole stocks in order, with storage caps and grouped digits', () => {
    expect(resourceBarModel(start).map(({ label, value, cap, delta }) => [label, value, cap, delta])).toEqual([
      ['Население', '220', '', ''],
      ['Еда', '300', ' / 1\u202f820', ''],
      ['Дерево', '50', ' / 740', ''],
      ['Камень', '0', ' / 740', ''],
    ]);
  });

  it('floors hundredths, signs visible deltas and gives food its monthly tooltip', () => {
    const cells = resourceBarModel({
      ...start,
      food: 31299,
      wood: 4499,
      stone: 99,
      lastMonth: { food: 1499, wood: -501, stone: 99, authority: 0 },
    });
    const [, food, wood, stone] = cells;
    expect(food).toMatchObject({
      value: '312', delta: '+14', title: 'Еда: прирост за месяц +14. Люди едят по 1 в месяц.',
    });
    expect(wood).toMatchObject({ value: '44', delta: '−6', title: 'Дерево: прирост за месяц −6.' });
    expect(stone).toMatchObject({ value: '0', delta: '', title: 'Камень: прирост за месяц 0.' });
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
