import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import type { Army } from '../../src/game/armies';
import { newEconomy, type Economy } from '../../src/game/economy';
import { declareWar, peaceError, offerPeace } from '../../src/game/relations';
import { dateOfTick } from '../../src/game/calendar';
import { MEMORY_REASONS, type Tribe } from '../../src/game/tribes';
import { t } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { TribeWindow } from '../../src/ui/tribeWindow';
import { peaceLedger } from '../../src/ui/peaceLedger';
import { foodOutlook, playerFoodPayments } from '../../src/game/foodOutlook';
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
    expect(model.relationText).toBe('Перемирие до марта 3-го хозяйственного года');
    expect(model.pactText).toBe('Договор о ненападении до марта 4-го хозяйственного года');
    expect(model.tributeText).toBe('Платят нам: 13 еды/мес. (до сентября 3-го хозяйственного года)');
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
    const lowAuthEco = makeEco(world, [0], { seed: 'war-polish', authority: 500, monthsRun: 3 });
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
    expect(m1.tribute).toMatchObject({ disabled: true, chips: [{ text: '10 власти', short: true }] });
    expect(m1.tribute.note).toContain('начнут войну');

    const pactTribe = makeTribe(world, { attitude: 30, pactUntil: 40, tribute: { payer: 'player', food: 500, until: 20 } });
    const richEco = makeEco(world, [0], { authority: 2000, monthsRun: 12 });
    const m2 = tribeWindowModel(richEco, pactTribe, world);
    expect(m2.pact).toMatchObject({ disabled: true, reason: 'Уже действует договор о ненападении' });
    expect(m2.tribute).toMatchObject({ disabled: true, reason: 'Уже действует договор о ненападении' });
    expect(m2.war).toMatchObject({ disabled: true, reason: 'Уже действует договор о ненападении' });
    expect(m2.tributeTone).toBe('warning');

    const earlyWarTribe = makeTribe(world, { relation: 'war', warSince: 9 });
    const m3 = tribeWindowModel(richEco, earlyWarTribe, world);
    expect(m3.relationText).toMatch(/^Война · сменилось месяцев: 3 · мир с/);
    expect(m3.peaceWhite).toMatchObject({ disabled: true, reason: expect.stringContaining('1 июня 2-го хозяйственного года') });
    expect(m3.peaceTribute).toMatchObject({ disabled: true, reason: m3.peaceWhite.reason });

    const laterWarTribe = makeTribe(world, { relation: 'war', warSince: 4 });
    const m4 = tribeWindowModel(richEco, laterWarTribe, world);
    expect(m4.peaceWhite).toMatchObject({ disabled: true, reason: 'Откажутся: пока не прошло 12 мес. и они не слабее нас' });
    expect(m4.peaceTribute.disabled).toBe(false);
  });

  it('shows December 1 as the earliest peace date for a war declared June 30', () => {
    const world = makeWorld();
    const eco = makeEco(world, [0], { monthsRun: 3 });
    const tick = 121;
    expect(dateOfTick(tick)).toMatchObject({ month: 6, day: 30 });
    const declared = declareWar({ eco, tribes: [makeTribe(world)], tick }, 2);
    if (typeof declared === 'string') throw new Error(declared);
    const enemy = declared.tribes[0]!;
    const july = tribeWindowModel({ ...declared.eco, monthsRun: 4 }, enemy);
    expect(july.peaceWhite.reason).toBe('Мир можно предложить с 1 декабря 1-го хозяйственного года Срок обновляется в начале месяца.');
    expect(peaceError({ ...declared, eco: { ...declared.eco, monthsRun: 8 } }, 2, 'white')).toBe('tooSoon');
    expect(peaceError({ ...declared, eco: { ...declared.eco, monthsRun: 9 } }, 2, 'white')).not.toBe('tooSoon');
  });

  it('does not call 49 against 55 a much stronger opponent', () => {
    const world = makeWorld();
    const ownEco = { ...makeEco(world, [0]), provinces: [{ id: 0, pop: 520, way: null, carry: 0, slots: [] }] };
    const theirEco = { ...makeEco(world, [2]), provinces: [{ id: 2, pop: 470, way: null, carry: 0, slots: [] }] };
    const model = tribeWindowModel(ownEco, makeTribe(world, { eco: theirEco }));
    expect(model).toMatchObject({
      card: { ownStrength: 54.6, tribeStrength: 49.35, dangerWord: 'equal' },
      ownStrengthText: 'наша: 54,6', strengthText: '49,35 (равны)',
    });
  });

  it('explains why troops still gathering count in peace negotiations but not in ready strength', () => {
    const world = makeWorld();
    const ownEco = { ...makeEco(world, [0]), provinces: [{ id: 0, pop: 100, way: null, carry: 0, slots: [] }] };
    const theirEco = { ...makeEco(world, [1]), provinces: [{ id: 1, pop: 100, way: null, carry: 0, slots: [] }] };
    const enemy = makeTribe(world, { eco: theirEco, relation: 'war', warSince: 6 });
    const gathering: Army = {
      id: 1, owner: 1, province: 0, warriors: 10, startWarriors: 10, gatherDays: 2,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    };
    const model = tribeWindowModel(ownEco, enemy, world, [gathering]);
    expect(model.card).toMatchObject({ ownStrength: 10.5, tribeStrength: 10.5, dangerWord: 'equal' });
    expect(model.peaceWhite.disabled).toBe(false);
    expect(model.negotiationStrengthText).toBe('Для переговоров учитываются и воины на сборе. Сила: у них 10,5, у нас 21.');
    expect(tribeWindowModel(ownEco, enemy, world, [{ ...gathering, gatherDays: 0 }]).negotiationStrengthText).toBeNull();
  });

  it('uses all army warriors for the peace-tribute payer note in both directions', () => {
    const world = makeWorld();
    const ownEco = { ...makeEco(world, [0]), provinces: [{ id: 0, pop: 100, way: null, carry: 0, slots: [] }] };
    const theirEco = { ...makeEco(world, [1]), provinces: [{ id: 1, pop: 100, way: null, carry: 0, slots: [] }] };
    const enemy = makeTribe(world, { eco: theirEco, relation: 'war', warSince: 6 });
    const army = (id: number, owner: number, warriors: number, gatherDays: number): Army => ({
      id, owner, province: owner === 1 ? 0 : 1, warriors, startWarriors: warriors, gatherDays,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    });

    // Ready strengths are 10.5 against 21, but gathering makes the player stronger: the tribe pays.
    const playerGathering = army(1, 1, 40, 2);
    const weakEnemy = army(2, 2, 10, 0);
    expect(tribeWindowModel(ownEco, enemy, world, [playerGathering, weakEnemy]).peaceTribute.note)
      .toBe(t('act.peaceTributeTribe'));

    // The mirrored case: the tribe gathers, so the player pays.
    const playerReady = army(3, 1, 10, 0);
    const enemyGathering = army(4, 2, 40, 2);
    expect(tribeWindowModel(ownEco, enemy, world, [playerReady, enemyGathering]).peaceTribute.note)
      .toBe(t('act.peaceTributePlayer'));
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

describe('price of peace ledger', () => {
  it('quotes the action itself, preserves the refused floor and combines two schedules exactly once', () => {
    const world = makeWorld(), eco = makeEco(world, [0], { monthsRun: 12, food: 65_000 });
    const target = makeTribe(world, {relation:'war', warSince:0, refusedTributeFood:3_100,
      eco:makeEco(world,[1,2],{provinces:makeEco(world,[1,2]).provinces.map(p=>({...p,pop:400}))})});
    const old = makeTribe(world,{id:5,tribute:{payer:'player',food:300,until:15}});
    const ctx = {eco,tribes:[target,old],world,tick:365};
    const signed = offerPeace(ctx,2,'tribute');
    if(typeof signed==='string') throw Error(signed);
    const contract = signed.tribes[0]!.tribute!;
    const quote = peaceLedger(eco, target, ctx.tribes, world, 365, []);
    expect(quote?.offer).toEqual({payer:'player',food:contract.food,months:36,paid:0,branch:false});
    expect(quote?.offer?.food).toBeGreaterThanOrEqual(3100);
    expect(quote?.winter).toEqual(foodOutlook(eco,world,365,0,playerFoodPayments(signed.tribes,12)).winterMinimum);
    expect(quote?.without).toEqual(foodOutlook(eco,world,365,0,playerFoodPayments(ctx.tribes,12)).winterMinimum);
    expect(target.tribute).toBeUndefined();
  });
  it('reports the live remaining months, partial progress and no guaranteed income from a debtor', () => {
    const world=makeWorld(), eco=makeEco(world,[0]);
    const target=makeTribe(world,{tribute:{payer:'tribe',food:1300,until:14},tributeMonths:23});
    const result=peaceLedger(eco,target,[target],world,365,[]);
    expect(result?.active).toEqual({payer:'tribe',food:1300,months:2,paid:23,branch:false});
    expect(result?.winter).toEqual(foodOutlook(eco,world,365).winterMinimum);
    expect(peaceLedger(eco,{...target,parent:4},[target],world,365,[])?.active?.branch).toBe(true);
    expect(peaceLedger(eco,{...target,tribute:undefined},[target],world,365,[])).toBeNull();
  });
});
