import { afterEach, expect, it, vi } from 'vitest';
import type { Economy } from '../../src/game/economy';
import type { World } from '../../src/sim/world/types';
import { ResourceBar } from '../../src/ui/resourceBar';

afterEach(() => vi.unstubAllGlobals());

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

it('shows the monthly food change without a universal seasonal yield', () => {
  vi.stubGlobal('document', { createElement: () => new TestElement() });
  const parent = new TestElement();
  const bar = new ResourceBar(parent as unknown as HTMLElement, () => { throw new Error('Unexpected selection'); });
  const world = { provinces: [] } as unknown as World;
  const eco: Economy = {
    provinces: [], food: 0, wood: 0, stone: 0, authority: 0,
    lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled: 0 },
    monthsRun: 0, seed: 'season', season: 'winter', famineStreak: 0, events: [],
    knownFinds: [], goalsDone: [], pending: null, lastChoiceMonth: -12,
  };

  bar.update(eco, world);
  expect(parent.children[0]?.children[0]?.children.slice(0, 4).map(({ title }) => title)).toEqual([
    'Население: 0',
    'Еда: прирост за месяц 0. Люди едят по 1 в месяц.\nИспортилось за месяц: 0\nХватит на: 0 мес.',
    'Дерево: прирост за месяц 0.',
    'Камень: прирост за месяц 0.',
  ]);

  bar.update({ ...eco, season: 'spring' }, world);
  expect(parent.children[0]?.children[0]?.children[1]?.title).toContain('Еда: прирост за месяц 0. Люди едят по 1 в месяц.');
});
