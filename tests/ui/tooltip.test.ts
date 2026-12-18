import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveBiomes } from '../../src/content/registry';
import type { Economy } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { fogInfo, provinceInfo, ProvinceTooltip } from '../../src/ui/tooltip';

function province(p: Partial<Province>): Province {
  return { id: 0, isLand: true, water: null, cellCount: 1, center: { x: 0, y: 0 }, biome: 'plains', neighbors: [], coastal: false, lakeside: false, ...p };
}

describe('provinceInfo', () => {
  const biomes = resolveBiomes({});
  it('a lake is labelled "Озеро · вода"', () => {
    expect(provinceInfo(province({ isLand: false, water: 'lake', biome: 'lake' }), biomes)).toBe('Озеро · вода');
  });
  it('sea and land', () => {
    expect(provinceInfo(province({ isLand: false, water: 'sea', biome: 'ocean' }), biomes)).toBe('Океан · море');
    expect(provinceInfo(province({ biome: 'taiga', coastal: true }), biomes)).toBe('Тайга · суша · прибрежная');
  });
});

describe('fogInfo', () => {
  it('shows navigable ground without disclosing its biome or whether it is coastal', () => {
    expect(fogInfo(province({ biome: 'taiga', coastal: true }))).toBe('Неизведанная земля');
  });
  it('does not disclose the type of water before exploration', () => {
    expect(fogInfo(province({ isLand: false, water: 'sea', biome: 'ocean' }))).toBe('Неизведанное море');
    expect(fogInfo(province({ isLand: false, water: 'lake', biome: 'lake' }))).toBe('Неизведанное море');
  });
});

class FakeNode {
  hidden = false;
  textContent: string | null = '';
  className = '';
  style: Record<string, string> = {};
  offsetWidth = 100;
  offsetHeight = 40;
  children: FakeNode[] = [];
  append(...nodes: FakeNode[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: FakeNode[]): void { this.children = [...nodes]; }
  setAttribute(): void {}
  remove(): void {}
}

class FakeCanvas {}

describe('ProvinceTooltip hiding', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('hides on pointerleave of canvas, click or drag, wheel zoom, flight, and blur', () => {
    const listeners = new Map<string, Set<(e: unknown) => void>>();
    const fakeWindow = {
      innerWidth: 1000,
      innerHeight: 700,
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (e: unknown) => void) {
        listeners.get(type)?.delete(fn);
      },
      emit(type: string, event: Record<string, unknown> = {}) {
        for (const fn of listeners.get(type) ?? []) fn(event);
      },
    };
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', { createElement: () => new FakeNode() });
    vi.stubGlobal('HTMLCanvasElement', FakeCanvas);

    const parent = new FakeNode();
    const tooltip = new ProvinceTooltip(parent as unknown as HTMLElement);
    const root = parent.children[0]!;
    const canvas = new FakeCanvas();
    const world = { params: defaultParams('tip'), provinces: [province({ id: 0 })], biomes: resolveBiomes({}) } as World;
    tooltip.setWorld(world);

    fakeWindow.emit('pointermove', { clientX: 50, clientY: 50, buttons: 0, target: canvas });
    tooltip.setProvince(0);
    expect(root.hidden).toBe(false);

    // Click / pan start hides immediately and stays hidden on pointerup until pointer moves again.
    fakeWindow.emit('pointerdown', {});
    expect(root.hidden).toBe(true);
    fakeWindow.emit('pointermove', { clientX: 51, clientY: 51, buttons: 1, target: canvas });
    expect(root.hidden).toBe(true);
    fakeWindow.emit('pointerup', {});
    expect(root.hidden).toBe(true);

    fakeWindow.emit('pointermove', { clientX: 52, clientY: 52, buttons: 0, target: canvas });
    expect(root.hidden).toBe(false);

    // Wheel zoom hides even if hover province updates synchronously during zoom.
    fakeWindow.emit('wheel', {});
    tooltip.setProvince(0);
    expect(root.hidden).toBe(true);

    fakeWindow.emit('pointermove', { clientX: 54, clientY: 54, buttons: 0, target: canvas });
    expect(root.hidden).toBe(false);

    // Leaving canvas hides immediately.
    fakeWindow.emit('pointerleave', { target: canvas });
    expect(root.hidden).toBe(true);

    fakeWindow.emit('pointermove', { clientX: 56, clientY: 56, buttons: 0, target: canvas });
    expect(root.hidden).toBe(false);
    tooltip.hide();
    tooltip.setProvince(0);
    expect(root.hidden).toBe(true);

    fakeWindow.emit('pointermove', { clientX: 58, clientY: 58, buttons: 0, target: canvas });
    expect(root.hidden).toBe(false);
    fakeWindow.emit('blur', {});
    expect(root.hidden).toBe(true);

    tooltip.destroy();
    expect([...listeners.values()].every((set) => set.size === 0)).toBe(true);
  });

  it('shows tribe name and attitude word on a met tribe province', () => {
    const listeners = new Map<string, Set<(e: unknown) => void>>();
    const fakeWindow = {
      innerWidth: 1000,
      innerHeight: 700,
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => listeners.get(type)?.delete(fn),
    };
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', { createElement: () => new FakeNode() });
    vi.stubGlobal('HTMLCanvasElement', FakeCanvas);

    const parent = new FakeNode();
    const tooltip = new ProvinceTooltip(parent as unknown as HTMLElement);
    const root = parent.children[0]!;
    const world = {
      params: defaultParams('tip-tribe'),
      provinces: [province({ id: 0 }), province({ id: 1 })],
      biomes: resolveBiomes({}),
    } as World;
    const tribe: Tribe = {
      id: 2, name: 'Велгоры', colour: 0,
      eco: { provinces: [{ id: 1 }] } as unknown as Economy,
      settlers: [], kin: false, parent: null, attitude: 35, met: true, lastGiftMonth: -99,
    };
    tooltip.setWorld(world);
    tooltip.setTribes([tribe]);

    // Knowing a tribe does not reveal the locations it owns in uncharted territory.
    tooltip.setVisibility(new Uint8Array([2, 0]));
    tooltip.setProvince(1);
    expect(root.children[0]?.textContent).toBe('Неизведанная земля');
    expect(root.children[1]?.hidden).toBe(true);
    expect(root.children[2]?.hidden).toBe(true);

    tooltip.setVisibility(new Uint8Array([2, 1]));
    tooltip.setProvince(1);
    expect(root.children[0]?.textContent).toBe(provinceName(world.params.seed, 1));
    expect(root.children[1]?.hidden).toBe(false);
    expect(root.children[1]?.textContent).toBe('Велгоры · дружны');
    expect(root.children[2]?.hidden).toBe(false);

    tooltip.setProvince(0);
    expect(root.children[1]?.hidden).toBe(true);
    tooltip.destroy();
  });
});
