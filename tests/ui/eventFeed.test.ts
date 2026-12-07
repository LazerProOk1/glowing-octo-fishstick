import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../src/game/events';
import { provinceName } from '../../src/game/names';
import { EventFeed, eventLines } from '../../src/ui/eventFeed';

const seed = 'feed';
const winter: GameEvent = { kind: 'winterStarts', tick: 275 };
const spring: GameEvent = { kind: 'springStarts', tick: 365 };

describe('eventLines', () => {
  it('formats dates and puts the latest items at the bottom, including events on the same day', () => {
    const famine: GameEvent = { kind: 'famine', tick: 365, deaths: 12 };
    expect(eventLines([winter, spring, famine], seed)).toEqual([
      { date: '1 декабря 3000 г. до н. э.', text: 'Пришла зима: еды добывают меньше', tone: 'neutral', icon: 'winter' },
      { date: '1 марта 2999 г. до н. э.', text: 'Пришла весна', tone: 'neutral', icon: 'spring' },
      { date: '1 марта 2999 г. до н. э.', text: 'Голод: умерло 12 чел.', tone: 'warning', icon: 'famine' },
    ]);
  });

  it('returns only the last five events without changing the input', () => {
    const events = Array.from({ length: 8 }, (_, tick): GameEvent => ({ kind: 'famine', tick, deaths: tick + 1 }));
    expect(eventLines(events, seed).map(({ text }) => text)).toEqual(
      [4, 5, 6, 7, 8].map((n) => `Голод: умерло ${n} чел.`),
    );
    expect(events.map(({ tick }) => tick)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('formats province names, losses, and the two growth tiers', () => {
    const name = provinceName(seed, 7);
    expect(eventLines([
      { kind: 'disease', tick: 1, province: 7, deaths: 8 },
      { kind: 'townGrew', tick: 2, province: 7, tier: 2 },
      { kind: 'townGrew', tick: 3, province: 7, tier: 3 },
    ], seed).map(({ text, tone, icon }) => [text, tone, icon])).toEqual([
      [`«${name}»: болезнь, умерло 8 чел.`, 'warning', 'disease'],
      [`${name} стал деревней`, 'neutral', 'town'],
      [`${name} стал городом`, 'neutral', 'town'],
    ]);
  });

  it('uses the grammatical gender of each finished building', () => {
    const variants = [
      ['farm', 'построена ферма'], ['sawmill', 'построена лесопилка'], ['quarry', 'построена каменоломня'],
      ['granary', 'построен амбар'], ['housing', 'построено жильё'],
    ] as const;
    for (const [building, message] of variants) {
      expect(eventLines([{ kind: 'built', tick: 1, province: 7, building }], seed)[0]).toMatchObject({
        text: `${provinceName(seed, 7)}: ${message}`,
        tone: 'neutral',
        icon: 'built',
      });
    }
  });
});

// Only the node operations used by the feed; the project runs its unit tests without a DOM.
class TestElement {
  hidden = false;
  textContent = '';
  children: TestElement[] = [];
  parent: TestElement | undefined;
  style = { setProperty: () => {} };

  setAttribute(): void {}

  get firstChild(): TestElement | null { return this.children[0] ?? null; }

  get nextSibling(): TestElement | null {
    if (!this.parent) return null;
    return this.parent.children[this.parent.children.indexOf(this) + 1] ?? null;
  }

  append(...children: TestElement[]): void {
    for (const child of children) this.insertBefore(child, null);
  }

  insertBefore(child: TestElement, before: TestElement | null): void {
    child.remove();
    const index = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(index, 0, child);
    child.parent = this;
  }

  remove(): void {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = undefined;
  }
}

describe('EventFeed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('retains existing rows when adding an event and evicting the oldest; reset hides the feed', () => {
    vi.stubGlobal('document', { createElement: () => new TestElement() });
    const parent = new TestElement();
    const feed = new EventFeed(parent as unknown as HTMLElement);
    const root = parent.firstChild!;
    const events = Array.from({ length: 8 }, (_, tick): GameEvent => ({ kind: 'famine', tick, deaths: 1 }));

    expect(root.hidden).toBe(true);
    feed.update(events, seed);
    expect(root.hidden).toBe(false);
    expect(root.children).toHaveLength(5);
    const previousRows = root.children.slice();

    feed.update(events.slice(), seed);
    expect(root.firstChild).toBe(previousRows[0]);
    feed.update([...events.slice(1), winter], seed);
    expect(root.children).toHaveLength(5);
    previousRows.slice(1).forEach((row, index) => expect(root.children[index]).toBe(row));
    expect(previousRows[0]?.parent).toBeUndefined();
    expect(root.children.at(-1)?.children[1]?.children[1]?.textContent).toBe('Пришла зима: еды добывают меньше');

    feed.update([], '');
    expect(root.hidden).toBe(true);
    expect(root.children).toHaveLength(0);
    feed.update(events, seed);
    expect(root.firstChild).not.toBe(previousRows[0]);
  });
});
