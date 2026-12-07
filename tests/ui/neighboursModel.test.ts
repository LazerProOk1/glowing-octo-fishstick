import { describe, expect, it } from 'vitest';
import type { Economy } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import type { Tribe } from '../../src/game/tribes';
import { tribeColour } from '../../src/render/tribeColours';
import { approxTribePop, neighboursListModel, tribeCardModel, unseenTribeCount } from '../../src/ui/neighboursModel';

function makeEco(overrides: Partial<Economy> = {}): Economy {
  return {
    seed: 'neigh-test',
    provinces: [{ id: 0, pop: 50, carry: 0, way: null, slots: [] }],
    food: 10_000,
    wood: 5_000,
    stone: 1_000,
    authority: 2_000,
    monthsRun: 10,
    ...overrides,
  } as unknown as Economy;
}

function makeTribe(overrides: Partial<Tribe> = {}): Tribe {
  const eco = makeEco({
    provinces: [
      { id: 5, pop: 44, carry: 0, way: null, slots: [] },
      { id: 6, pop: 32, carry: 0, way: null, slots: [] },
    ],
    food: 5_000,
    wood: 4_000,
    stone: 1_000,
  });
  return {
    id: 2,
    name: 'Велгоры',
    colour: 3,
    eco,
    settlers: [],
    kin: false,
    parent: null,
    attitude: 0,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    ...overrides,
  };
}

describe('approxTribePop', () => {
  it('rounds population to nearest 10 with minimum 10 for positive counts', () => {
    expect(approxTribePop(0)).toBe(0);
    expect(approxTribePop(4)).toBe(10);
    expect(approxTribePop(74)).toBe(70);
    expect(approxTribePop(76)).toBe(80);
  });
});

describe('neighboursListModel', () => {
  it('includes only met tribes sorted by id, with kin badge, swatch, rounded pop and attitude bar', () => {
    const eco = makeEco();
    const unmet = makeTribe({ id: 2, met: false });
    const kin = makeTribe({ id: 4, name: null, origin: 6, kin: true, parent: 1, attitude: 35, colour: 1 });
    const older = makeTribe({ id: 3, name: 'Сувеки', attitude: -55, colour: 0 });

    const list = neighboursListModel(eco, [kin, unmet, older]);
    expect(list.map((c) => c.id)).toEqual([3, 4]);

    expect(list[0]).toMatchObject({
      id: 3,
      name: 'Сувеки',
      colour: `#${tribeColour(0).toString(16).padStart(6, '0')}`,
      kin: false,
      attitude: -55,
      attitudeWord: 'hostile',
      attitudeLabel: 'враждебны',
      attitudeRatio: (-55 + 100) / 200,
      provincesText: '2 провинции',
      peopleText: '~80 чел.',
    });

    expect(list[1]).toMatchObject({
      id: 4,
      name: `Родичи из ${provinceName(eco.seed, 6)}`,
      kin: true,
      attitudeWord: 'friendly',
      attitudeLabel: 'дружны',
    });
  });
});

describe('tribeCardModel diplomacy actions', () => {
  it('reuses action chips for food/wood gifts and flags shortfalls', () => {
    const tribe = makeTribe();
    const poor = makeEco({ food: 2_000, wood: 1_000 });
    const card = tribeCardModel(poor, tribe);
    expect(card.giftFood.disabled).toBe(true);
    expect(card.giftFood.chips[0]).toMatchObject({ text: '50 еды', short: true });
    expect(card.giftWood.disabled).toBe(true);
    expect(card.giftWood.chips[0]).toMatchObject({ text: '30 дерева', short: true });
    expect(card.giftBlocker).toBeNull();
  });

  it('shows gift cooldown reason and trade reasons (notFriendly, cooldown, theyLack)', () => {
    const eco = makeEco({ monthsRun: 12 });
    const cooling = makeTribe({ attitude: 25, lastGiftMonth: 11, lastTradeMonth: 10 });
    const c1 = tribeCardModel(eco, cooling);
    expect(c1.giftBlocker).toBe('Следующий дар — через 2 мес.');
    expect(c1.giftFood.disabled).toBe(true);
    expect(c1.tradeBlocker).toBe('Следующий обмен — через 4 мес.');
    expect(c1.tradeStone.disabled).toBe(true);
    expect(c1.tradeWood.disabled).toBe(true);

    const wary = makeTribe({ attitude: 10 });
    const c2 = tribeCardModel(eco, wary);
    expect(c2.tradeBlocker).toBe('Для обмена нужны отношения от +20');

    const lackStone = makeTribe({ attitude: 30 });
    lackStone.eco.stone = 1_000;
    lackStone.eco.wood = 4_000;
    const c3 = tribeCardModel(eco, lackStone);
    expect(c3.tradeBlocker).toBeNull();
    expect(c3.tradeStone).toMatchObject({ disabled: true, blocker: 'У племени не хватает камня' });
    expect(c3.tradeWood).toMatchObject({ disabled: false, blocker: null });
  });
});

describe('unseenTribeCount', () => {
  it('counts only newly met tribes once a seen set exists', () => {
    const tribes = [
      { id: 2, met: true },
      { id: 3, met: true },
      { id: 4, met: false },
    ];
    expect(unseenTribeCount(tribes, undefined)).toBe(0);
    expect(unseenTribeCount(tribes, new Set([2]))).toBe(1);
    expect(unseenTribeCount(tribes, new Set([2, 3]))).toBe(0);
  });
});
