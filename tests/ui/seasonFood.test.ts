import { afterEach, expect, it, vi } from 'vitest';
import type { Economy } from '../../src/game/economy';
import type { World } from '../../src/sim/world/types';
import { ResourceBar, resourceBarModel } from '../../src/ui/resourceBar';

afterEach(() => vi.unstubAllGlobals());

class TestElement {
  title = '';
  attributes = new Map<string, string>();
  style = { setProperty: () => {} };
  classList = { toggle: () => {} };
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

it('shows the monthly food change without a universal seasonal yield', () => {
  vi.stubGlobal('document', { createElement: () => new TestElement() });
  const parent = new TestElement();
  const bar = new ResourceBar(parent as unknown as HTMLElement);
  const world = { provinces: [] } as unknown as World;
  const eco: Economy = {
    provinces: [], food: 0, wood: 0, stone: 0, authority: 0,
    lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled: 0 },
    monthsRun: 0, seed: 'season', season: 'winter', famineStreak: 0, events: [],
    knownFinds: [], goalsDone: [], pending: null, lastChoiceMonth: {},
  };

  bar.update(eco, world);
  const cells = resourceBarModel(eco, world);
  expect(cells.slice(0, 4).map(({ title }) => title)).toEqual([
    'Население: 0',
    'Еда: прирост за месяц 0. Люди едят по 1 в месяц.\nИспортилось за месяц: 0\nЗапасов нет\nПрогноз при нынешнем населении, войске и хозяйстве.',
    'Дерево: прирост за месяц 0.',
    'Камень: прирост за месяц 0.',
  ]);
  // The cell tooltip is a hover card now, not a title attribute.
  expect(parent.children[0]?.children[0]?.children.map(({ title }) => title)).toEqual(['', '', '', '', '']);
  expect(cells[1]?.card?.note).toContain('Запасов нет');

  bar.update({ ...eco, season: 'spring' }, world);
  expect(resourceBarModel({ ...eco, season: 'spring' }, world)[1]?.title).toContain('Еда: прирост за месяц 0. Люди едят по 1 в месяц.');
});
