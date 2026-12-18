import { afterEach, describe, expect, it, vi } from 'vitest';
import { disbandArmy, recruitArmy, stepReturningWarriors, type Army } from '../../src/game/armies';
import { foodProjection, newEconomy } from '../../src/game/economy';
import type { GameEvent } from '../../src/game/events';
import { provinceName } from '../../src/game/names';
import type { Tribe } from '../../src/game/tribes';
import { t } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { armyMarchTarget, armyRowModel, battleReportModel, recruitPanelModel } from '../../src/ui/armyControl';
import { signedAmount } from '../../src/ui/breakdownModel';
import { battleToAutoOpen, newPlayerBattles } from '../../src/ui/battleAuto';
import { ArmyPanel } from '../../src/ui/armyPanel';
import { BattleModal } from '../../src/ui/battleModal';
import { chronicleLines } from '../../src/ui/chronicleModel';
import { EventFeed, newToasts } from '../../src/ui/eventFeed';
import { JournalPanel } from '../../src/ui/journalPanel';
import { ProvincePanel, provincePanelModel } from '../../src/ui/provincePanel';
import { armyOrderHover, resolveOrderClick } from '../../src/ui/sessionUnits';
import { SettleMode } from '../../src/ui/settlerControl';
import { newScouts } from '../../src/game/scouts';

function makeWorld(): World {
  const provinces: Province[] = [
    { id: 0, isLand: true, water: null, center: { x: 0, y: 0 }, neighbors: [1], biome: 'plains', cellCount: 150, coastal: false, lakeside: false },
    { id: 1, isLand: true, water: null, center: { x: 1, y: 0 }, neighbors: [0, 2, 3], biome: 'hills', cellCount: 150, coastal: false, lakeside: false },
    { id: 2, isLand: true, water: null, center: { x: 2, y: 0 }, neighbors: [1], biome: 'plains', cellCount: 150, coastal: false, lakeside: false },
    { id: 3, isLand: false, water: 'sea', center: { x: 1, y: 1 }, neighbors: [1], biome: 'ocean', cellCount: 150, coastal: false, lakeside: false },
  ];
  return {
    params: defaultParams('army-ui-test'),
    w: 4, h: 2,
    height: new Float32Array(8), temperature: new Float32Array(8), moisture: new Float32Array(8),
    arcana: new Float32Array(8), biome: new Uint8Array(8), riverMask: new Uint8Array(8), rivers: [],
    provinceOf: Uint16Array.of(0, 1, 2, 3, 0, 1, 2, 3),
    adjacency: [
      { a: 0, b: 1, length: 10, riverLength: 0, river: false, strait: false },
      { a: 1, b: 2, length: 10, riverLength: 6, river: true, strait: false },
    ],
    edgesOf: [[0], [0, 1], [1], []],
    provinces,
    biomes: [{ id: 'plains', nameKey: 'biome.plains', kind: 'land', fantasy: false, color: [100, 100, 100], detail: 'grass', priority: 0, when: {}, economy: { food: 141, wood: 24, stone: 5, capacity: 220, travelDays: 3, ways: ['herds'] } }],
  } as World;
}

function makeTribe(id: number, province: number, relation: Tribe['relation'] = 'peace'): Tribe {
  const world = makeWorld();
  return {
    id,
    name: 'Велгоры',
    colour: 2,
    eco: newEconomy(world, [province]),
    settlers: [],
    kin: false,
    parent: null,
    attitude: relation === 'war' ? -50 : 10,
    met: true,
    relation,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
  };
}

class TestElement {
  children: TestElement[] = [];
  parent: TestElement | null = null;
  hidden = false;
  disabled = false;
  tabIndex = -1;
  textContent = '';
  title = '';
  className = '';
  type = '';
  style = { setProperty: () => {}, width: '' };
  classes = new Set<string>();
  classList = {
    add: (...names: string[]) => { for (const n of names) this.classes.add(n); },
    toggle: (name: string, force?: boolean) => {
      if (force === undefined) {
        if (this.classes.has(name)) this.classes.delete(name);
        else this.classes.add(name);
      } else if (force) this.classes.add(name);
      else this.classes.delete(name);
    },
  };
  attributes = new Map<string, string>();
  listeners = new Map<string, ((ev: unknown) => void)[]>();

  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  focus(): void { testDoc.activeElement = this; }
  addEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  trigger(type: string, ev: unknown = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
  append(...children: TestElement[]): void {
    for (const child of children) this.insertBefore(child, null);
  }
  replaceChildren(...children: TestElement[]): void {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }
  insertBefore(child: TestElement, before: TestElement | null): void {
    child.remove();
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
    child.parent = this;
  }
  remove(): void {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    if (testDoc.activeElement === this) testDoc.activeElement = null;
    this.parent = null;
  }
}

const testDoc = { createElement: () => new TestElement(), activeElement: null as TestElement | null };

function mount() {
  testDoc.activeElement = null;
  vi.stubGlobal('document', testDoc);
  vi.stubGlobal('HTMLElement', TestElement);
  const root = new TestElement();
  return { root, parent: root as unknown as HTMLElement };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('armyRowModel & ArmyPanel', () => {
  const world = makeWorld();
  const eco = newEconomy(world, [0]);
  const seed = world.params.seed;

  it('formats tasks, battle badge, occupation progress, and button reasons', () => {
    const marching: Army = {
      id: 1, owner: 1, province: 1, warriors: 21, startWarriors: 21,
      task: 'march', target: 2, path: [2], daysLeft: 6, battle: null, occupyDays: 12,
    };
    const tribe = makeTribe(2, 2, 'war');
    const state = { eco, tribes: [tribe], armies: [marching], world };
    const row = armyRowModel(state, marching, 1, 1);
    expect(row.warriors).toBe('21 воин');
    expect(row.location).toBe(`В «${provinceName(seed, 1)}»`);
    expect(row.taskText).toBe(`Идёт к «${provinceName(seed, 2)}» · 6 дн.`);
    expect(row.occupyText).toBeNull();
    expect(row.occupyRatio).toBe(0);
    expect(row.march.pressed).toBe(true);
    expect(row.home.disabled).toBe(false);
    expect(row.disband.disabled).toBe(true);
    expect(row.disband.reason).toBe('Распустить можно только в своей провинции');

    const fighting: Army = { ...marching, province: 0, task: 'defend', path: [], target: null, daysLeft: 0, battle: 4, occupyDays: 0 };
    const fightRow = armyRowModel({ eco, tribes: [tribe], armies: [fighting], world }, fighting, null, null);
    expect(fightRow.inBattle).toBe(true);
    expect(fightRow.taskText).toBe('Защищает');
    expect(fightRow.defend.disabled).toBe(true);
    expect(fightRow.march.disabled).toBe(true);
    expect(fightRow.home.disabled).toBe(true);
    expect(fightRow.disband.disabled).toBe(true);
    expect(fightRow.reasons).toEqual(['Отряд сейчас в бою']);

    const staying: Army = { ...marching, province: 0, task: 'defend', path: [], target: null, daysLeft: 0 };
    const homeRow = armyRowModel({ eco, tribes: [], armies: [staying], world }, staying, null, null);
    expect(homeRow.home.disabled).toBe(true);
    expect(homeRow.home.reason).toBe(t('army.err.alreadyHome'));

    const gathering: Army = { ...staying, gatherDays: 12 };
    const gatherRow = armyRowModel({ eco, tribes: [], armies: [gathering], world }, gathering, null, null);
    expect(gatherRow.gatheringText).toBe('Собирается · готов через 12 дн.');
    expect(gatherRow.march.disabled).toBe(true);
    expect(gatherRow.defend.disabled).toBe(true);
    expect(gatherRow.home.disabled).toBe(true);
    expect(gatherRow.disband.disabled).toBe(false);
  });

  it('clears the 19/20 bar when the province is captured', () => {
    const { root, parent } = mount();
    const panel = new ArmyPanel(parent, { onDefend: vi.fn(), onMarch: vi.fn(), onHome: vi.fn(), onDisband: vi.fn(), onShow: vi.fn() });
    const occupier: Army = {
      id: 1, owner: 1, province: 1, warriors: 19, startWarriors: 20,
      task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 19,
    };
    const ctx = { eco, tribes: [makeTribe(2, 1, 'war')], armies: [occupier], world };
    panel.update(ctx, null, null);
    const bar = root.children[0]!.children[0]!.children[3]!;
    expect(bar.hidden).toBe(false);
    expect(bar.children[0]!.textContent).toBe('Занятие земли: 19 из 20 дн.');
    panel.update({ ...ctx, eco: newEconomy(world, [0, 1]), armies: [{ ...occupier, occupyDays: 0 }] }, null, null);
    expect(bar.hidden).toBe(true);
    expect(bar.children[0]!.textContent).toBe('');
    expect(bar.children[1]!.children[0]!.style.width).toBe('0%');
  });

  it('shows the last disbanded army until its 19 warriors return', () => {
    const { root, parent } = mount();
    const panel = new ArmyPanel(parent, { onDefend: vi.fn(), onMarch: vi.fn(), onHome: vi.fn(), onDisband: vi.fn(), onShow: vi.fn() });
    const army: Army = {
      id: 1, owner: 1, province: 0, warriors: 19, startWarriors: 20,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    };
    const ctx = disbandArmy({ eco, tribes: [], armies: [army], world }, 1);
    if (typeof ctx === 'string') throw new Error(ctx);
    panel.update(ctx, null, null);
    const returning = root.children[0]!.children.find((node) => node.className === 'army-panel__returning-list')!;
    const line = () => returning.children[1]!.children[0]?.textContent;
    expect(returning.hidden).toBe(false);
    expect(line()).toBe(`19 воинов → «${provinceName(eco.seed, 0)}» · 20 дн.`);
    let updated = ctx.eco;
    for (let tick = 1; tick <= 19; tick++) updated = stepReturningWarriors(updated, tick);
    panel.update({ ...ctx, eco: updated }, null, null);
    expect(line()).toMatch(/1 дн\.$/);
    updated = stepReturningWarriors(updated, 20);
    panel.update({ ...ctx, eco: updated }, null, null);
    expect(returning.hidden).toBe(true);
    expect(line()).toBeUndefined();
    expect(updated.provinces[0]?.pop).toBe(eco.provinces[0]!.pop + 19);
  });

  it('renders army rows and dispatches task/march/disband callbacks', () => {
    const { root, parent } = mount();
    const handlers = { onDefend: vi.fn(), onMarch: vi.fn(), onHome: vi.fn(), onDisband: vi.fn(), onShow: vi.fn() };
    const panel = new ArmyPanel(parent, handlers);
    const card = root.children[0]!;
    const army: Army = {
      id: 3, owner: 1, province: 0, warriors: 20, startWarriors: 20,
      task: 'home', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    };
    panel.update({ eco, tribes: [], armies: [army], world }, null, 3);
    const row = card.children[0]!;
    expect(row.classes.has('army-panel__row--selected')).toBe(true);
    const actions = row.children[4]!;
    const [defendBtn, marchBtn, homeBtn, disbandBtn, showBtn] = actions.children;
    expect(homeBtn!.disabled).toBe(true);
    expect(disbandBtn!.disabled).toBe(false);
    expect(showBtn!.textContent).toBe('К отряду');
    defendBtn!.trigger('click');
    marchBtn!.trigger('click');
    disbandBtn!.trigger('click');
    showBtn!.trigger('click');
    expect(handlers.onDefend).toHaveBeenCalledWith(3);
    expect(handlers.onMarch).toHaveBeenCalledWith(3);
    expect(handlers.onDisband).toHaveBeenCalledWith(3);
    expect(handlers.onShow).toHaveBeenCalledWith(3);
  });
});

describe('march mode hover & click', () => {
  const world = makeWorld();
  const eco = newEconomy(world, [0]);
  const army: Army = {
    id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20,
    task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
  };

  it('computes path days for valid targets and marchError reasons for invalid ones', () => {
    const peaceful = makeTribe(2, 2, 'peace');
    const state = { eco, tribes: [peaceful], armies: [army], world };
    // Province 1 is neutral hills -> 6 days from 0.
    expect(armyMarchTarget(state, 1, 1)).toEqual({ kind: 'valid', days: 6 });
    expect(armyOrderHover(state, 1, 1)).toEqual({ hintText: null, tooltipInfo: '6 дн. пути' });

    // Province 3 is sea -> notLand.
    expect(armyMarchTarget(state, 1, 3)).toMatchObject({ kind: 'invalid', error: 'notLand', text: t('army.marchErr.notLand') });
    expect(armyOrderHover(state, 1, 3)).toEqual({ hintText: t('army.marchErr.notLand'), tooltipInfo: t('army.marchErr.notLand') });

    // Province 2 belongs to a peaceful tribe -> notAllowed.
    expect(armyMarchTarget(state, 1, 2)).toMatchObject({ kind: 'invalid', error: 'notAllowed', text: t('army.marchErr.notAllowed') });
  });

  it('sets march on valid click and returns hint on invalid click', () => {
    const state = { eco, tribes: [], armies: [army], world };
    const bad = resolveOrderClick({
      order: { kind: 'army', id: 1 }, target: 3, world, eco, vis: Uint8Array.of(2, 2, 2, 2),
      clock: null, scouts: newScouts(), settlers: [], tribes: [], armies: [army],
      settleMode: new SettleMode(new TestElement() as unknown as HTMLElement),
    });
    expect(bad).toEqual({ kind: 'hint', text: t('army.marchErr.notLand') });

    const ok = resolveOrderClick({
      order: { kind: 'army', id: 1 }, target: 2, world, eco, vis: Uint8Array.of(2, 2, 2, 2),
      clock: null, scouts: newScouts(), settlers: [], tribes: [], armies: state.armies,
      settleMode: new SettleMode(new TestElement() as unknown as HTMLElement),
    });
    expect(ok.kind).toBe('done');
    if (ok.kind === 'done') {
      expect(ok.armies?.[0]).toMatchObject({ task: 'march', target: 2, path: [1, 2] });
    }
  });
});

describe('province card recruitment', () => {
  const world = makeWorld();
  const vis = Uint8Array.of(2, 2, 2, 2);

  it('builds 10/20/30 chips with people & wood cost and inline recruitError reasons', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.pop = 160;
    eco.wood = 1500; // 15 wood: enough for 10, not 20 or 30
    const partial = recruitPanelModel(eco, [], 0);
    expect(partial.chips.map((c) => c.disabled)).toEqual([false, true, true]);
    expect(partial.reason).toBe('На 20, 30: не хватает дерева');

    eco.provinces[0]!.pop = 25;
    expect(recruitPanelModel(eco, [], 0).reason).toBe(t('army.recruitErr.noPeople'));

    eco.provinces[0]!.pop = 90;
    eco.wood = 5000;
    const armies: Army[] = [1, 2, 3].map((id) => ({
      id, owner: 1, province: 0, warriors: 10, startWarriors: 10,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    }));
    const full = recruitPanelModel(eco, armies, 0);
    expect(full.reason).toBe(t('army.recruitErr.limit'));
    expect(full.limitText).toBe(t('army.limitText').replace('{current}', '3').replace('{max}', '2'));
    expect(recruitPanelModel(eco, [], 0).limitText).toBeNull();
  });

  it('renders recruit chips on own province card and triggers onRecruit', () => {
    const { root, parent } = mount();
    const eco = newEconomy(world, [0]);
    eco.wood = 5000;
    eco.provinces[0]!.pop = 160;
    const onRecruit = vi.fn();
    const panel = new ProvincePanel(parent, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), undefined, onRecruit);
    panel.update(provincePanelModel(world, eco, vis, 0, null, 0, [], []));
    const recruitEl = root.children[0]!.children.at(-3)!;
    expect(recruitEl.hidden).toBe(false);
    expect(recruitEl.children[0]!.textContent).toBe('Собрать войско');
    const chips = recruitEl.children[1]!.children;
    expect(chips.map((c) => c.children[0]!.textContent)).toEqual(['10', '20', '30']);
    expect(chips[2]!.children[2]!.textContent).toContain('Еда в след. мес.');
    chips[1]!.trigger('click');
    expect(onRecruit).toHaveBeenCalledExactlyOnceWith(0, 20);
  });

  it('previews the 30-person recruitment using its actual resulting economy', () => {
    const eco = { ...newEconomy(world, [0]), wood: 5000 };
    eco.provinces[0]!.pop = 160;
    const result = recruitArmy({ eco, tribes: [], armies: [], world }, 0, 30);
    if (typeof result === 'string') throw new Error(result);
    const before = foodProjection(eco, world, 0, 1)[0]!;
    const projected = { ...result.eco, provinces: result.eco.provinces.map(p => ({ ...p, pop: p.pop - 30 })) };
    const after = foodProjection(projected, world, 0, 1, 30)[0]!;
    expect(result.eco.provinces[0]?.pop).toBe(eco.provinces[0]!.pop);
    const chip = recruitPanelModel(eco, [], 0, world).chips.find(({ size }) => size === 30);
    expect(chip?.forecast).toContain(signedAmount(after - before));
    expect(chip?.card.note).toContain(t('outlook.conditional'));
  });

  it('warns when the first two signed payments exhaust food after choosing a recruitment chip', () => {
    const eco = { ...newEconomy(world, [0]), wood: 5000, monthsRun: 12 };
    eco.provinces[0]!.pop = 160;
    const tick = 365;
    const first = foodProjection(eco, world, tick, 1)[0]!;
    const order = recruitArmy({ eco, tribes: [], armies: [], world }, 0, 30);
    if (typeof order === 'string') throw Error(order);
    const after = foodProjection({ ...order.eco, provinces: order.eco.provinces.map(p => ({ ...p, pop: p.pop - 30 })) }, world, tick, 1, 30)[0]!;
    expect(first).toBeGreaterThan(after);
    const signed = after + 1;
    const tribes: Tribe[] = [
      { ...makeTribe(2, 1), tribute: { food: signed - 2500, payer: 'player', until: 13 } },
      { ...makeTribe(3, 2), tribute: { food: 2500, payer: 'player', until: 15 } },
      { ...makeTribe(4, 2), tribute: { food: 100000, payer: 'tribe', until: 15 } },
    ];
    const chip = recruitPanelModel(eco, [], 0, world, tick, tribes).chips.find(({ size }) => size === 30);
    expect(chip?.forecast).toContain('Кончится в апреле');
    expect(chip?.forecast).toContain(signedAmount(signed - first));
    expect(chip?.card.note).toContain(t('outlook.payments'));
  });

});

describe('battle report modal, journal, toasts & chronicle', () => {
  const world = makeWorld();
  const seed = world.params.seed;
  const tribe = makeTribe(2, 2, 'war');
  const battleEvent: Extract<GameEvent, { kind: 'battleEnded' }> = {
    kind: 'battleEnded',
    tick: 15,
    province: 1,
    enemy: 2,
    report: {
      province: 1,
      attacker: { owner: 1, start: 30, end: 11 },
      defender: { owner: 2, start: 65, end: 52 },
      winner: 2,
      terrain: 'hills',
      river: true,
      ratio: 217,
      reasons: { ours: ['riverCrossing', 'attrition'], theirs: ['terrainHills', 'outnumbered'] },
    },
  };

  it('builds battle report model with sides, winner, terrain and reason sentences', () => {
    const model = battleReportModel(battleEvent, seed, [tribe]);
    expect(model.won).toBe(false);
    expect(model.title).toBe(`Поражение у «${provinceName(seed, 1)}»`);
    expect(model.sides[0]).toMatchObject({ name: 'Мы', role: 'нападали', start: 30, end: 11, isWinner: false });
    expect(model.sides[1]).toMatchObject({ name: '«Велгоры»', role: 'оборонялись', start: 65, end: 52, isWinner: true });
    expect(model.winnerText).toBe('Племя «Велгоры»');
    expect(model.terrainText).toBe('холмы · переправа через реку');
    expect(model.reasons).toEqual([
      'Их было в 2,2 раза больше.',
      'Враг держал холмы (+25 %).',
      'Наша переправа через реку (−20 %).',
      'Наше войско устало в чужой земле.',
    ]);
    expect(model.whyOurs).toEqual(['Наша переправа через реку (−20 %).', 'Наше войско устало в чужой земле.']);
    expect(model.whyTheirs).toEqual(['Их было в 2,2 раза больше.', 'Враг держал холмы (+25 %).']);
  });

  it('accepts the old flat reason list and shows it under «У нас»', () => {
    const legacy = {
      ...battleEvent,
      report: { ...battleEvent.report, reasons: ['terrainHills', 'riverCrossing'] },
    } as unknown as typeof battleEvent;
    const model = battleReportModel(legacy, seed, [tribe]);
    expect(model.whyOurs).toHaveLength(2);
    expect(model.whyTheirs).toEqual(['Их было в 2,2 раза больше.']);
  });

  it('auto-opens the first battle and every lost battle, but not later wins', () => {
    const won = { ...battleEvent, report: { ...battleEvent.report, winner: 1 } };
    expect(newPlayerBattles([], [battleEvent])).toEqual([battleEvent]);
    expect(newPlayerBattles([battleEvent], [battleEvent])).toEqual([]);
    expect(battleToAutoOpen([won], false)).toBe(won);
    expect(battleToAutoOpen([won], true)).toBeNull();
    expect(battleToAutoOpen([battleEvent], true)).toBe(battleEvent);
    expect(battleToAutoOpen([], true)).toBeNull();
  });

  it('opens BattleModal from clicking a battleEnded journal row or toast', () => {
    vi.useFakeTimers();
    const { root, parent } = mount();
    const modal = new BattleModal(parent);
    const onBattle = vi.fn((ev: Extract<GameEvent, { kind: 'battleEnded' }>) => modal.open(ev, seed, [tribe]));

    const journal = new JournalPanel(onBattle);
    journal.update([battleEvent], seed, [tribe]);
    const list = journal.element.children[1] as unknown as TestElement;
    list.children[0]!.trigger('click');
    expect(onBattle).toHaveBeenCalledTimes(1);
    expect(modal.isOpen).toBe(true);
    expect(modal.close()).toBe(true);
    expect(modal.isOpen).toBe(false);

    const feed = new EventFeed(parent, onBattle);
    feed.update([], seed);
    feed.update([battleEvent], seed, () => true, [tribe]);
    const feedRoot = root.children[1]!;
    feedRoot.children[0]!.trigger('click');
    expect(onBattle).toHaveBeenCalledTimes(2);
    expect(modal.isOpen).toBe(true);
  });

  it('toasts battleStarted only near own land, plus capture/loss/destroyed, and puts tribeDestroyed in chronicle', () => {
    const startedNear: GameEvent = { kind: 'battleStarted', tick: 1, province: 1, enemy: 2 };
    const startedFar: GameEvent = { kind: 'battleStarted', tick: 1, province: 2, enemy: 2 };
    const captured: GameEvent = { kind: 'provinceCaptured', tick: 2, province: 1, from: 2 };
    const lost: GameEvent = { kind: 'provinceLost', tick: 3, province: 0, by: 2 };
    const destroyed: GameEvent = { kind: 'tribeDestroyed', tick: 4, tribe: 2, by: 1 };

    const near = (p: number) => p === 0 || p === 1;
    expect(newToasts([], [startedNear, startedFar], near)).toEqual([startedNear]);
    expect(newToasts([], [captured, lost, destroyed], near)).toEqual([captured, lost, destroyed]);

    const lines = chronicleLines([destroyed], seed, [tribe]);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.text).toBe('Племя «Велгоры» уничтожено.');
  });
});
