import { describe, expect, it } from 'vitest';
import { authorityCap, materialCap, type Economy } from '../../src/game/economy';
import type { Tribe } from '../../src/game/tribes';
import { feastBlocker, pactChips, scoutBlocker, scoutChips, settleBlocker, settleChips, tradeChips, warChips } from '../../src/ui/actionChips';

const eco = (pop: number, food: number, wood: number, authority: number): Economy => ({
  provinces: [{ id: 0, pop, way: null, carry: 0, slots: [] }], food, wood, stone: 0, authority,
}) as unknown as Economy;

describe('scoutChips', () => {
  it('prices a scout in people and food, all payable', () => {
    const chips = scoutChips(eco(40, 10_000, 0, 0), 0);
    expect(chips.map(({ text, short }) => [text, short])).toEqual([['1 чел.', false], ['30 еды', false]]);
  });
  it('marks food short with an «есть N из M» card', () => {
    const chips = scoutChips(eco(40, 1_900, 0, 0), 0);
    expect(chips[1]).toMatchObject({ short: true, card: { title: 'Еда', value: 'есть 19 из 30' } });
  });
});

describe('settleChips', () => {
  it('lists people, food, wood and authority; flags only the unaffordable ones', () => {
    const chips = settleChips(eco(60, 9_000, 1_000, 700), 0);
    expect(chips.map(({ text, short }) => [text, short])).toEqual([
      ['15 чел.', false], ['60 еды', false], ['30 дерева', true], ['10 власти', true],
    ]);
    expect(chips[3]?.card?.value).toBe('есть 7 из 10');
    expect(chips[0]?.card).toBeNull();
  });
});

describe('blockers', () => {
  it('names limits that are not prices and ignores price errors', () => {
    expect(scoutBlocker('limit')).toBe('Разведчиков: 2 из 2');
    expect(scoutBlocker('noPeople')).toBe('Нужно не меньше 3 жителей');
    expect(scoutBlocker('noFood')).toBeNull();
    expect(scoutBlocker(null)).toBeNull();
    expect(settleBlocker('busy')).toBe('Группа уже в пути');
    expect(settleBlocker('noPeople')).toBe('Нужно не меньше 30 жителей');
    expect(settleBlocker('noWood')).toBeNull();
  });
});

describe('relation chips', () => {
  it('prices pact and war in authority and marks shortfalls', () => {
    expect(pactChips(eco(40, 0, 0, 1500))).toEqual([{ text: '15 власти', short: false, card: null }]);
    expect(warChips(eco(40, 0, 0, 1000))).toEqual([{ text: '10 власти', short: false, card: null }]);
    expect(pactChips(eco(40, 0, 0, 900))[0]).toMatchObject({ short: true, card: { value: 'есть 9 из 15' } });
    expect(warChips(eco(40, 0, 0, 900))[0]).toMatchObject({ short: true, card: { value: 'есть 9 из 10' } });
  });
});

it('shows actual capped trade output and the food shortfall on the same chip', () => {
  const buyer = eco(40, 5900, 0, 1000);
  const seller = { eco: { ...buyer, stone: 4500 } } as Tribe;
  expect(tradeChips(buyer, seller, 'stone')[0]).toMatchObject({ text: '60 еды → 45 камня', short: true });
  expect(tradeChips({ ...buyer, food: 6000, stone: materialCap(buyer) - 125 }, seller, 'stone')[0])
    .toMatchObject({ text: '60 еды → 1,25 камня', short: false });
});

it('shows a feast blocker at the authority cap even when the price is payable', () => {
  const ready = eco(40, 10_000, 3_000, 0);
  expect(feastBlocker({ ...ready, authority: authorityCap(ready) })).toBe('Власть вождя уже на пределе.');
});
