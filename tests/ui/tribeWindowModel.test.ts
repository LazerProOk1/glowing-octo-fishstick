import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { newEconomy, type Economy } from '../../src/game/economy';
import { MEMORY_REASONS, type Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { TribeWindow } from '../../src/ui/tribeWindow';
import { tribeWindowModel } from '../../src/ui/tribeWindowModel';

const plains: BiomeDef = {
  id: 'plains', nameKey: 'biome.plains', kind: 'land', fantasy: false,
  color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
  economy: { food: 120, wood: 20, stone: 5, capacity: 200, travelDays: 3, ways: ['herds'] },
};

function makeWorld(): World {
  const provinces: Province[] = [0, 1, 2].map((id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 },
    neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 3),
    biome: 'plains', cellCount: 120, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('window-test'), provinces, biomes: [plains] } as World;
}

function makeEco(world: World, provinces: number[], overrides: Partial<Economy> = {}): Economy {
  return {
    ...newEconomy(world, provinces),
    food: 10_000,
    wood: 5_000,
    stone: 2_000,
    authority: 2_500,
    monthsRun: 12,
    ...overrides,
  };
}

function makeTribe(world: World, overrides: Partial<Tribe> = {}): Tribe {
  return {
    id: 2,
    name: 'Велгоры',
    colour: 1,
    eco: makeEco(world, [1, 2]),
    settlers: [],
    kin: false,
    parent: null,
    attitude: 25,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    relation: 'peace',
    memory: [],
    ...overrides,
  };
}

describe('tribeWindowModel', () => {
  it('formats strength, danger, relation states, pact, tribute and reversed attitude memory', () => {
    const world = makeWorld();
    const eco = makeEco(world, [0], { monthsRun: 12 });
    const tribe = makeTribe(world, {
      attitude: -15,
      relation: 'truce',
      truceUntil: 24,
      pactUntil: 36,
      tribute: { payer: 'tribe', food: 1250, until: 30 },
      memory: [
        { reason: 'contact', value: 5, month: 4 },
        { reason: 'showStrength', value: -15, month: 9 },
        { reason: 'peace', value: 10, month: 12 },
      ],
    });

    const model = tribeWindowModel(eco, tribe, world);
    expect(model.strengthText).toContain('сильнее');
    expect(model.relation).toBe('truce');
    expect(model.relationText).toBe('Перемирие до марта 2998 г. до н. э.');
    expect(model.pactText).toBe('Договор о ненападении до марта 2997 г. до н. э.');
    expect(model.tributeText).toBe('Платят нам: 12,5 еды/мес. (до сентября 2998 г. до н. э.)');
    expect(model.tributeTone).toBe('positive');
    expect(model.memory).toEqual([
      { text: '+10 заключён мир · в этом месяце', tone: 'positive' },
      { text: '−15 вы показали силу · 3 мес. назад', tone: 'negative' },
      { text: '+5 первая встреча · 8 мес. назад', tone: 'positive' },
    ]);
  });

  it('supports every MemoryReason without missing translations', () => {
    const world = makeWorld();
    const eco = makeEco(world, [0], { monthsRun: 20 });
    const tribe = makeTribe(world, {
      memory: MEMORY_REASONS.map((reason, i) => ({ reason, value: i % 2 === 0 ? 5 : -5, month: 10 })),
    });
    const model = tribeWindowModel(eco, tribe, world);
    expect(model.memory).toHaveLength(MEMORY_REASONS.length);
    for (const item of model.memory) expect(item.text).not.toContain('memory.');
  });

  it('computes pact, tribute, war and peace action chips and inline error reasons', () => {
    const world = makeWorld();
    const lowAuthEco = makeEco(world, [0], { authority: 500, monthsRun: 12 });
    const calmTribe = makeTribe(world, { attitude: 5 });
    const m1 = tribeWindowModel(lowAuthEco, calmTribe, world);
    expect(m1.pact).toMatchObject({
      disabled: true,
      reason: 'Нужно отношение +20 или выше',
      chips: [{ text: '15 власти', short: true }],
    });
    expect(m1.war).toMatchObject({
      disabled: true,
      reason: null,
      chips: [{ text: '10 власти', short: true }],
    });
    expect(m1.tribute.disabled).toBe(false);

    const pactTribe = makeTribe(world, { attitude: 30, pactUntil: 40, tribute: { payer: 'player', food: 500, until: 20 } });
    const richEco = makeEco(world, [0], { authority: 2000, monthsRun: 12 });
    const m2 = tribeWindowModel(richEco, pactTribe, world);
    expect(m2.pact).toMatchObject({ disabled: true, reason: 'Уже действует договор о ненападении' });
    expect(m2.tribute).toMatchObject({ disabled: true, reason: 'Уже действует договор о ненападении' });
    expect(m2.war).toMatchObject({ disabled: true, reason: 'Уже действует договор о ненападении' });
    expect(m2.tributeTone).toBe('warning');

    const earlyWarTribe = makeTribe(world, { relation: 'war', warSince: 9 });
    const m3 = tribeWindowModel(richEco, earlyWarTribe, world);
    expect(m3.relationText).toBe('Война · 3 мес.');
    expect(m3.peaceWhite).toMatchObject({ disabled: true, reason: 'Мир возможен после 6 мес. войны (осталось 3 мес.)' });
    expect(m3.peaceTribute).toMatchObject({ disabled: true, reason: 'Мир возможен после 6 мес. войны (осталось 3 мес.)' });

    const laterWarTribe = makeTribe(world, { relation: 'war', warSince: 4 });
    const m4 = tribeWindowModel(richEco, laterWarTribe, world);
    expect(m4.peaceWhite).toMatchObject({ disabled: true, reason: 'Откажутся: пока не прошло 12 мес. и они не слабее нас' });
    expect(m4.peaceTribute.disabled).toBe(false);
  });
});

class FakeEl {
  hidden = false;
  disabled = false;
  tabIndex = 0;
  textContent = '';
  className = '';
  title = '';
  dataset: Record<string, string> = {};
  style = { setProperty: () => {}, backgroundColor: '', width: '' };
  children: FakeEl[] = [];
  listeners = new Map<string, ((e: unknown) => void)[]>();
  classList = { add: (...c: string[]) => { this.className += ` ${c.join(' ')}`; } };
  setAttribute(): void {}
  append(...items: FakeEl[]): void { this.children.push(...items); }
  replaceChildren(...items: FakeEl[]): void { this.children = [...items]; }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  click(): void {
    for (const fn of this.listeners.get('click') ?? []) fn({ target: this });
  }
  focus(): void {}
  querySelector(): null { return null; }
}

describe('TribeWindow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens, triggers relation actions, and closes via close()', () => {
    vi.stubGlobal('document', { createElement: () => new FakeEl(), activeElement: null });
    const parent = new FakeEl();
    const handlers = {
      onGift: vi.fn(),
      onTrade: vi.fn(),
      onPact: vi.fn(),
      onTribute: vi.fn(),
      onWar: vi.fn(),
      onPeace: vi.fn(),
    };
    const win = new TribeWindow(parent as unknown as HTMLElement, handlers);
    const world = makeWorld();
    const eco = makeEco(world, [0], { monthsRun: 12 });
    const tribe = makeTribe(world, { attitude: 30 });

    win.open(2, eco, [tribe], world);
    expect(win.openTribeId).toBe(2);
    const root = parent.children[0]!;
    expect(root.hidden).toBe(false);

    const buttons: FakeEl[] = [];
    const collect = (node: FakeEl): void => {
      if (node.dataset.tribeAction) buttons.push(node);
      for (const child of node.children) collect(child);
    };
    collect(root);

    buttons.find((b) => b.dataset.tribeAction === '2:pact')?.click();
    buttons.find((b) => b.dataset.tribeAction === '2:tribute')?.click();
    buttons.find((b) => b.dataset.tribeAction === '2:war')?.click();
    expect(handlers.onPact).toHaveBeenCalledWith(2);
    expect(handlers.onTribute).toHaveBeenCalledWith(2);
    expect(handlers.onWar).toHaveBeenCalledWith(2);

    expect(win.close()).toBe(true);
    expect(win.openTribeId).toBeNull();
    expect(root.hidden).toBe(true);
    expect(win.close()).toBe(false);
  });
});
