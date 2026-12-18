import { afterEach, describe, expect, it, vi } from 'vitest';
import { newEconomy } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import type { HireError, Scout } from '../../src/game/scouts';
import { t } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { eventLines } from '../../src/ui/eventFeed';
import { ProvincePanel, provincePanelModel } from '../../src/ui/provincePanel';
import { ScoutPanel, scoutStatus } from '../../src/ui/scoutPanel';

const world: World = {
  params: defaultParams('scout-panel'),
  w: 3, h: 1,
  height: new Float32Array(3), temperature: new Float32Array(3), moisture: new Float32Array(3),
  arcana: new Float32Array(3), biome: new Uint8Array(3), riverMask: new Uint8Array(3), rivers: [],
  provinceOf: Uint16Array.of(0, 1, 2), adjacency: [], edgesOf: [[], [], []],
  provinces: [0, 1, 2].map((id) => ({
    id, isLand: true, cellCount: 150, biome: 'plains', water: null, center: { x: id, y: 0 },
    neighbors: [], coastal: false, lakeside: false,
  })),
  biomes: [],
};
const scout: Scout = { id: 1, province: 0, next: null, progress: 0, path: [], target: null, auto: false };
const moving: Scout = { ...scout, next: 1, path: [2], target: 2, progress: 1 };
const vis = Uint8Array.of(2, 2, 2);

describe('scoutStatus', () => {
  it('shows that an idle scout is waiting', () => {
    expect(scoutStatus(world, { list: [scout], nextId: 2 }, scout)).toBe('Ждёт приказа');
  });

  it('shows the final destination and the days remaining on a manual route', () => {
    expect(scoutStatus(world, { list: [moving], nextId: 2 }, moving))
      .toBe(`Идёт в «${provinceName(world.params.seed, 2)}» · 5 дн.`);
  });

  it('shows automatic exploration instead of a destination even while moving', () => {
    const exploring = { ...moving, auto: true };
    expect(scoutStatus(world, { list: [exploring], nextId: 2 }, exploring)).toBe('Разведывает сам');
  });

  it('shows exhaustion only when standing, not while following a manual route', () => {
    const exhausted = { ...scout, exhausted: true };
    const walking = { ...moving, exhausted: true };
    expect(scoutStatus(world, { list: [exhausted], nextId: 2 }, exhausted)).toBe('Вся доступная суша разведана');
    expect(scoutStatus(world, { list: [walking], nextId: 2 }, walking))
      .toBe(`Идёт в «${provinceName(world.params.seed, 2)}» · 5 дн.`);
  });
});

// Vitest runs in Node; track only the DOM operations these panels use.
class TestElement {
  children: TestElement[] = [];
  parent: TestElement | null = null;
  hidden = false;
  disabled = false;
  textContent = '';
  title = '';
  className = '';
  style = { setProperty: () => {}, width: '' };
  classList = { add: () => {} };
  attributes = new Map<string, string>();
  click?: () => void;

  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  focus(): void { testDocument.activeElement = this; }
  addEventListener(type: string, listener: () => void): void {
    if (type === 'click') this.click = listener;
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
    if (testDocument.activeElement === this) testDocument.activeElement = null;
    this.parent = null;
  }
}

const testDocument = { createElement: () => new TestElement(), activeElement: null as TestElement | null };

function mount() {
  testDocument.activeElement = null;
  vi.stubGlobal('document', testDocument);
  const root = new TestElement();
  return { root, parent: root as unknown as HTMLElement };
}

afterEach(() => vi.unstubAllGlobals());

describe('ScoutPanel', () => {
  it('turns the empty list into a real route without hiring or repeating it after a hire', () => {
    const { root, parent } = mount();
    const open = vi.fn();
    const eco = newEconomy(world, [0]);
    const panel = new ScoutPanel(parent, vi.fn(), vi.fn(), open);
    const origin = root.children[0]!.children.at(-1)!;
    expect(origin.hidden).toBe(true);
    panel.updateOrigin(eco);
    expect(origin.hidden).toBe(false);
    expect(origin.textContent).toContain(provinceName(eco.seed, 0));
    origin.click?.();
    expect(open).toHaveBeenCalledWith(0);
    panel.update(world, { list: [scout], nextId: 2 }, null);
    expect(origin.hidden).toBe(true);
    panel.clear();
    expect(origin.hidden).toBe(true);
  });

  it('updates status and controls in place, keeping focus and dispatching the scout ID', () => {
    const { root, parent } = mount();
    const leadScout = vi.fn();
    const toggleAuto = vi.fn();
    const panel = new ScoutPanel(parent, leadScout, toggleAuto);
    const card = root.children[0]!;
    const [hint0, empty, howTo] = card.children;
    expect(empty!.hidden).toBe(false);
    expect(howTo!.textContent).toBe(t('scout.howToHire'));

    panel.update(world, { list: [scout, { ...scout, id: 2 }], nextId: 3 }, null);
    const [row, otherRow, hint] = card.children;
    expect(hint).toBe(hint0);
    expect(empty!.hidden).toBe(true);
    const [glyph, details, actions] = row!.children;
    const [lead, auto] = actions!.children;
    expect(glyph?.attributes.get('aria-hidden')).toBe('true');
    expect(details!.children.map((child) => child.textContent)).toEqual(['Разведчик 1', 'Ждёт приказа']);
    expect(otherRow!.attributes.get('aria-label')).toBe('Разведчик 2');
    expect(hint?.hidden).toBe(true);

    lead!.focus();
    lead!.click?.();
    expect(leadScout).toHaveBeenCalledWith(1);
    panel.update(world, { list: [{ ...moving, auto: true }, { ...scout, id: 2, auto: true }], nextId: 3 }, 1);
    expect(card.children[0]).toBe(row);
    expect(testDocument.activeElement).toBe(lead);
    expect(details!.children[1]!.textContent).toBe('Выбор цели вручную');
    expect(lead!.attributes.get('aria-pressed')).toBe('true');
    expect(lead!.textContent).toBe('Отменить');
    expect(hint?.hidden).toBe(false);
    expect(hint?.textContent).toContain('Приказ выключит «Сам»');
    expect(otherRow!.children[1]!.children[1]!.textContent).toBe(t('scout.exploring'));
    const otherAuto = otherRow!.children[2]!.children[1]!;
    expect(otherAuto.attributes.get('aria-pressed')).toBe('true');
    otherAuto.click?.();
    expect(toggleAuto).toHaveBeenCalledWith(2);
    expect(auto!.attributes.get('aria-pressed')).toBe('true');
    panel.update(world, { list: [{ ...moving, auto: true }], nextId: 3 }, null);
    expect(details!.children[1]!.textContent).toBe('Разведывает сам');
    expect(auto!.attributes.get('aria-pressed')).toBe('true');
    expect(hint?.hidden).toBe(true);

    panel.clear();
    expect(empty!.hidden).toBe(false);
    expect(card.children).toEqual([hint, empty, howTo]);
    panel.update(world, { list: [scout], nextId: 2 }, null);
    expect(card.children[0]).not.toBe(row);
    panel.update(world, { list: [], nextId: 2 }, null);
    expect(empty!.hidden).toBe(false);
  });

});

describe('scout hiring', () => {
  const economy = newEconomy(world, [0]);

  it('shows food and one person as the cost only in an owned province', () => {
    expect(provincePanelModel(world, economy, vis, 0)).toMatchObject({
      hire: { chips: [expect.objectContaining({ text: '1 чел.' }), expect.objectContaining({ text: '30 еды' })], blocker: null, disabled: false },
    });
    expect(provincePanelModel(world, economy, vis, 1)).not.toHaveProperty('hire');
  });

  it.each<[HireError, string | null]>([
    ['notOwn', null], ['noFood', null], ['noPeople', 'Нужно не меньше 3 жителей'], ['limit', 'Разведчиков: 2 из 2'],
  ])('disables on %s and names only non-price blockers', (error, blocker) => {
    expect(provincePanelModel(world, economy, vis, 0, error)).toMatchObject({ hire: { blocker, disabled: true } });
  });

  it('calls hire for the selected province and keeps cost and disabled reason visible', () => {
    const { root, parent } = mount();
    const onHire = vi.fn();
    const panel = new ProvincePanel(parent, vi.fn(), vi.fn(), onHire, vi.fn());
    panel.update(provincePanelModel(world, economy, vis, 0));
    const hire = root.children[0]!.children.at(-2)!;
    const [button, chips, reason] = hire.children;
    expect(hire.hidden).toBe(false);
    expect(button!.textContent).toBe(t('scout.hire'));
    expect(chips!.children[0]!.children.map(({ textContent }) => textContent)).toEqual(['1 чел.', '30 еды']);
    button!.focus();
    button!.click?.();
    expect(onHire).toHaveBeenCalledExactlyOnceWith(0);

    panel.update(provincePanelModel(world, economy, vis, 0));
    expect(testDocument.activeElement).toBe(button);
    panel.update(provincePanelModel(world, economy, vis, 0, 'noFood'));
    expect(button!.disabled).toBe(true);
    expect(reason!.hidden).toBe(true);
    panel.update(provincePanelModel(world, economy, vis, 0, 'limit'));
    expect(button!.disabled).toBe(true);
    expect(reason!.hidden).toBe(false);
    expect(reason!.textContent).toBe('Разведчиков: 2 из 2');
    expect(testDocument.activeElement).toBe(reason);
    button!.click?.();
    expect(onHire).toHaveBeenCalledTimes(1);
    panel.update(provincePanelModel(world, economy, vis, 0));
    expect(reason!.hidden).toBe(true);
    expect(testDocument.activeElement).toBe(button);
    panel.update(provincePanelModel(world, economy, vis, 1));
    expect(hire.hidden).toBe(true);
  });
});

it('only sends settlers from the selected owned province when departure is allowed', () => {
  const { root, parent } = mount();
  const economy = newEconomy(world, [0]);
  const onSettle = vi.fn();
  const panel = new ProvincePanel(parent, vi.fn(), vi.fn(), vi.fn(), onSettle);
  const action = root.children[0]!.children.at(-1)!;
  const [button, chips, reason] = action.children;
  panel.update(provincePanelModel(world, economy, vis, 0));
  panel.setSettlerAction(0, null);
  expect(action.hidden).toBe(false);
  expect(chips!.children[0]!.children.map(({ textContent }) => textContent))
    .toEqual(['15 чел.', '60 еды', '30 дерева', '10 власти']);
  button!.click?.();
  expect(onSettle).toHaveBeenCalledExactlyOnceWith(0);

  button!.focus();
  panel.setSettlerAction(0, 'busy');
  expect(button!.disabled).toBe(true);
  expect(reason!.textContent).toBe('Группа уже в пути');
  expect(testDocument.activeElement).toBe(reason);
  button!.click?.();
  expect(onSettle).toHaveBeenCalledTimes(1);

  panel.update(provincePanelModel(world, economy, vis, 1));
  panel.setSettlerAction(1, 'notOwn');
  expect(action.hidden).toBe(true);
});

it('uses binoculars for all three scouting events', () => {
  const seed = world.params.seed;
  const name = provinceName(seed, 0);
  const rows = eventLines([
    { kind: 'scoutHired', province: 0, tick: 1 },
    { kind: 'scoutArrived', province: 0, tick: 2 },
    { kind: 'mapExplored', tick: 3 },
  ], seed);
  expect(rows.map(({ icon }) => icon)).toEqual(['explore', 'explore', 'explore']);
  expect(rows.map(({ text }) => text)).toEqual([
    t('event.scoutHired').replace('{name}', name), t('event.scoutArrived').replace('{name}', name), t('event.mapExplored'),
  ]);
});
