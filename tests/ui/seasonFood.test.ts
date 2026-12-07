import { afterEach, expect, it, vi } from 'vitest';
import type { Economy } from '../../src/game/economy';
import type { World } from '../../src/sim/world/types';
import { ResourceBar, seasonFoodTooltip } from '../../src/ui/resourceBar';

afterEach(() => vi.unstubAllGlobals());

it('explains the seasonal food yield in all four seasons', () => {
  expect(seasonFoodTooltip('winter')).toBe('Сейчас зима: еды добывают 40% от обычного.');
  expect(seasonFoodTooltip('spring')).toBe('Сейчас весна: еды добывают 100% от обычного.');
  expect(seasonFoodTooltip('summer')).toBe('Сейчас лето: еды добывают 120% от обычного.');
  expect(seasonFoodTooltip('autumn')).toBe('Сейчас осень: еды добывают 130% от обычного.');
});

class TestElement {
  title = '';
  attributes = new Map<string, string>();
  style = { setProperty: () => {} };
  children: TestElement[] = [];

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  addEventListener(): void { /* No events are dispatched in this test. */ }

  append(...children: TestElement[]): void {
    this.children.push(...children);
  }

  replaceChildren(...children: TestElement[]): void {
    this.children = children;
  }
}

it('appends the season to the food tooltip only and refreshes it as the season changes', () => {
  vi.stubGlobal('document', { createElement: () => new TestElement() });
  const parent = new TestElement();
  const bar = new ResourceBar(parent as unknown as HTMLElement, () => { throw new Error('Unexpected selection'); });
  const world = { provinces: [] } as unknown as World;
  const eco: Economy = {
    provinces: [], food: 0, wood: 0, stone: 0, authority: 0,
    lastMonth: { food: 0, wood: 0, stone: 0, authority: 0 },
    monthsRun: 0, seed: 'season', season: 'winter', famineStreak: 0, events: [],
  };

  bar.update(eco, world);
  expect(parent.children[0]?.children[0]?.children.slice(0, 4).map(({ title }) => title)).toEqual([
    'Население: 0',
    'Еда: прирост за месяц 0. Люди едят по 1 в месяц. Сейчас зима: еды добывают 40% от обычного.',
    'Дерево: прирост за месяц 0.',
    'Камень: прирост за месяц 0.',
  ]);

  expect(parent.children[0]?.children[0]?.children[4]?.title).not.toContain(seasonFoodTooltip('winter'));
  bar.update({ ...eco, season: 'spring' }, world);
  expect(parent.children[0]?.children[0]?.children[1]?.title).toContain('Сейчас весна: еды добывают 100% от обычного.');
});
