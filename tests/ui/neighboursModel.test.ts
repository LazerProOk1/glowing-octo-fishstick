import { afterEach, describe, expect, it, vi } from 'vitest';
import { materialCap, type Economy } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import type { Tribe } from '../../src/game/tribes';
import { tribeColour } from '../../src/render/tribeColours';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import {
  approxTribePop,
  capitalDistances,
  neighboursListModel,
  supplierText,
  tribeCardModel,
  unseenTribeCount,
} from '../../src/ui/neighboursModel';
import { renderAttitudeMeter } from '../../src/ui/tribeActions';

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
    expect(c1.giftBlocker).toBe('Следующий дар — через 1 мес.');
    expect(c1.giftFood.disabled).toBe(true);
    expect(c1.tradeStone).toMatchObject({ disabled: true, blocker: 'Следующий обмен — через 1 мес.' });
    expect(c1.tradeWood).toMatchObject({ disabled: true, blocker: 'Следующий обмен — через 1 мес.' });

    const wary = makeTribe({ attitude: 5 });
    const c2 = tribeCardModel(eco, wary);
    expect(c2.tradeStone.blocker).toBe('Для обмена нужно отношение +10 или выше');

    const lackStone = makeTribe({ attitude: 30 });
    lackStone.eco.stone = 1_000;
    lackStone.eco.wood = 4_000;
    const c3 = tribeCardModel(eco, lackStone);
    expect(c3.tradeStone).toMatchObject({ disabled: true, blocker: 'У племени не хватает камня' });
    expect(c3.tradeWood).toMatchObject({ disabled: false, blocker: null });
    expect(tribeCardModel({ ...eco, food: 5_999 }, lackStone).tradeWood).toMatchObject({
      disabled: true, blocker: 'У нас не хватает еды для обмена', chips: [{ text: '60 еды → 30 дерева', short: true }],
    });
    expect(tribeCardModel({ ...eco, wood: materialCap(eco) }, lackStone).tradeWood).toMatchObject({
      disabled: true, blocker: 'Нет места для покупки: запасы полны', note: null,
    });
  });
});

function makeWorld(edges: readonly [number, number][], seaIds: readonly number[] = []): World {
  const count = 8;
  const seaSet = new Set(seaIds);
  const adj = Array.from({ length: count }, () => new Set<number>());
  for (const [a, b] of edges) {
    adj[a]!.add(b);
    adj[b]!.add(a);
  }
  const provinces: Province[] = Array.from({ length: count }, (_, id) => ({
    id,
    isLand: !seaSet.has(id),
    water: seaSet.has(id) ? 'sea' : null,
    center: { x: id, y: 0 },
    neighbors: [...adj[id]!].sort((a, b) => a - b),
    biome: 'plains',
    cellCount: 100,
    coastal: false,
    lakeside: false,
  }));
  return { params: defaultParams('dist-test'), provinces, biomes: [] } as unknown as World;
}

describe('distance and sorting in neighboursListModel', () => {
  it('computes BFS step distance over land neighbors from the player capital', () => {
    // 0 (capital) - 1 - 2 - 3; 0 - 4 (sea) - 5 (island)
    const world = makeWorld([[0, 1], [1, 2], [2, 3], [0, 4], [4, 5]], [4]);
    const dist = capitalDistances(world, 0);
    expect(dist.get(0)).toBe(0);
    expect(dist.get(3)).toBe(3);
    expect(dist.has(4)).toBe(false);
    expect(dist.has(5)).toBe(false);

    const eco = makeEco({ provinces: [{ id: 0, pop: 50, carry: 0, way: null, slots: [] }] });
    const near = makeTribe({ id: 2, eco: makeEco({ provinces: [{ id: 2, pop: 30, carry: 0, way: null, slots: [] }, { id: 3, pop: 30, carry: 0, way: null, slots: [] }] }) });
    const island = makeTribe({ id: 3, eco: makeEco({ provinces: [{ id: 5, pop: 40, carry: 0, way: null, slots: [] }] }) });

    const cNear = tribeCardModel(eco, near, world);
    expect(cNear.distanceSteps).toBe(2);
    expect(cNear.distanceText).toBe('2 шага');
    expect(cNear.provinceIds).toEqual([2, 3]);

    const cIsland = tribeCardModel(eco, island, world);
    expect(cIsland.distanceSteps).toBeNull();
    expect(cIsland.distanceText).toBeNull();
  });

  it('sorts met tribes by nearest distance, attitude, or strength', () => {
    const world = makeWorld([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
    const eco = makeEco({ provinces: [{ id: 0, pop: 50, carry: 0, way: null, slots: [] }] });
    const tCloseWeakLow = makeTribe({
      id: 2, attitude: -20,
      eco: makeEco({ provinces: [{ id: 1, pop: 25, carry: 0, way: null, slots: [] }] }),
    });
    const tMidStrongMid = makeTribe({
      id: 3, attitude: 10,
      eco: makeEco({ provinces: [{ id: 3, pop: 120, carry: 0, way: null, slots: [] }] }),
    });
    const tFarFriendlyMid = makeTribe({
      id: 4, attitude: 45,
      eco: makeEco({ provinces: [{ id: 5, pop: 60, carry: 0, way: null, slots: [] }] }),
    });
    const tribes = [tFarFriendlyMid, tMidStrongMid, tCloseWeakLow];

    expect(neighboursListModel(eco, tribes, world, 'nearest').map((c) => c.id)).toEqual([2, 3, 4]);
    expect(neighboursListModel(eco, tribes, world, 'attitude').map((c) => c.id)).toEqual([4, 3, 2]);
    expect(neighboursListModel(eco, tribes, world, 'strength').map((c) => c.id)).toEqual([3, 4, 2]);
    expect(neighboursListModel(eco, tribes, world, 'population').map((c) => c.id)).toEqual([3, 4, 2]);
  });

  it('finds the nearest met supplier with an available exchange regardless of sorting', () => {
    const world = makeWorld([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
    const eco = makeEco();
    const supplier = (id: number, province: number, attitude: number, met = true): Tribe => makeTribe({
      id, name: String(id), attitude, met, eco: makeEco({
        stone: 5_000, provinces: [{ id: province, pop: 40, carry: 0, way: null, slots: [] }],
      }),
    });
    const hidden = supplier(2, 1, 80, false);
    const blocked = supplier(3, 2, 0);
    const near = supplier(4, 3, 20);
    const far = supplier(5, 5, 30);
    expect(supplierText(neighboursListModel(eco, [far, blocked, near, hidden], world, 'attitude'), 'stone'))
      .toBe('Камень: ближайший обмен — «4» (3 шага)');
    expect(supplierText(neighboursListModel(eco, [blocked, hidden], world), 'stone')).toContain('сейчас не купить');
    expect(supplierText(neighboursListModel(eco, [hidden], world), 'stone')).toContain('ещё неизвестны');
  });

  it('adds relation status, pact flag and danger word to tribe cards', () => {
    const eco = makeEco({ monthsRun: 10, provinces: [{ id: 0, pop: 100, carry: 0, way: null, slots: [] }] });
    const warTribe = makeTribe({
      id: 2,
      relation: 'war',
      warSince: 6,
      pactUntil: 20,
      eco: makeEco({ provinces: [{ id: 1, pop: 200, carry: 0, way: null, slots: [] }] }),
    });
    const card = tribeCardModel(eco, warTribe);
    expect(card).toMatchObject({
      relation: 'war',
      warMonths: 4,
      hasPact: true,
      dangerWord: 'muchStronger',
      dangerLabel: 'намного сильнее',
    });
  });
});

describe('renderAttitudeMeter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the signed attitude number next to the attitude word', () => {
    const fakeNode = () => {
      const node = {
        className: '',
        textContent: '',
        title: '',
        style: {} as Record<string, string>,
        children: [] as unknown[],
        setAttribute: () => {},
        append(...items: unknown[]) {
          this.children.push(...items);
        },
      };
      return node;
    };
    vi.stubGlobal('document', { createElement: () => fakeNode() });

    const textOf = (node: unknown): string => {
      const n = node as { textContent?: string; children?: unknown[] };
      return (n.textContent ?? '') + (n.children ?? []).map(textOf).join('');
    };

    const pos = renderAttitudeMeter({ attitude: 25, attitudeWord: 'calm', attitudeLabel: 'спокойны', attitudeRatio: 0.625 });
    const neg = renderAttitudeMeter({ attitude: -55, attitudeWord: 'hostile', attitudeLabel: 'враждебны', attitudeRatio: 0.225 });
    expect(textOf(pos)).toContain('спокойны (+25)');
    expect(textOf(neg)).toContain('враждебны (−55)');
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
