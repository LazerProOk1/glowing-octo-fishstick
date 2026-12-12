import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../src/game/events';
import { provinceName } from '../../src/game/names';
import type { Scout } from '../../src/game/scouts';
import { tribeName } from '../../src/game/tribes';
import { EventFeed, eventLines, newToasts, TOAST_MS } from '../../src/ui/eventFeed';
import { IDLE_REMIND_DAYS, idleReminder, newIdleScouts } from '../../src/ui/hud';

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
      [`${name} — теперь деревня`, 'neutral', 'town'],
      [`${name} — теперь город`, 'neutral', 'town'],
    ]);
  });

  it('uses the grammatical gender of each finished building', () => {
    const variants = [
      ['farm', 'построена пашня'], ['sawmill', 'построена делянка'], ['quarry', 'построена каменоломня'],
      ['granary', 'построен амбар'], ['housing', 'построены жилища'], ['shrine', 'построено святилище'],
    ] as const;
    for (const [building, message] of variants) {
      expect(eventLines([{ kind: 'built', tick: 1, province: 7, building }], seed)[0]).toMatchObject({
        text: `${provinceName(seed, 7)}: ${message}`,
        tone: 'neutral',
        icon: 'built',
      });
    }
  });

  it('formats neighbour, diplomacy and secession events', () => {
    const tName = tribeName(seed, 0);
    const pName = provinceName(seed, 4);
    expect(eventLines([
      { kind: 'metTribe', tick: 1, tribe: 2 },
      { kind: 'unrestWarning', tick: 2 },
      { kind: 'seceded', tick: 3, tribe: 3, province: 4 },
      { kind: 'giftGiven', tick: 4, tribe: 2, resource: 'food' },
      { kind: 'tradeDone', tick: 5, tribe: 2, give: 'food', get: 'stone' },
    ], seed).map(({ text, tone }) => [text, tone])).toEqual([
      [`Встречено племя «${tName}»`, 'neutral'],
      ['Дальние деревни ропщут', 'warning'],
      [`Отделились родичи: «Родичи из ${pName}»`, 'warning'],
      [`Племени «${tName}» отправлен дар еды`, 'neutral'],
      [`Обмен с племенем «${tName}»: еда за камень`, 'neutral'],
    ]);
  });

  it('shows the specific decision, including contact with a since-fallen tribe', () => {
    expect(eventLines([
      { kind: 'choiceMade', tick: 1, choice: 'firstContact', option: 0, tribe: 2 },
      { kind: 'choiceMade', tick: 2, choice: 'firstContact', option: 1 },
      { kind: 'choiceMade', tick: 3, choice: 'quarrel', option: 0 },
    ], seed, [], [{ id: 2, name: 'Павшие', origin: 4 }]).map(({ text }) => text)).toEqual([
      'Встреча с племенем «Павшие» — Поднести дары',
      'Встреча с племенем — Держаться настороже',
      'Спор за угодья — Отдать угодья другому селению',
    ]);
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

describe('newToasts order', () => {
  it('sorts toasts by in-game date', () => {
    const late: GameEvent = { kind: 'famine', tick: 400, deaths: 1 };
    const early: GameEvent = { kind: 'famine', tick: 380, deaths: 2 };
    expect(newToasts([], [late, early])).toEqual([early, late]);
  });
});

describe('newToasts', () => {
  it('keeps only new important events, at most three', () => {
    const famine: GameEvent = { kind: 'famine', tick: 1, deaths: 2 };
    const built: GameEvent = { kind: 'built', tick: 2, province: 1, building: 'farm' };
    const found: GameEvent = { kind: 'found', tick: 3, province: 1, find: 'flint' };
    expect(newToasts([famine], [famine, winter, built, found])).toEqual([found]);
    const many = Array.from({ length: 5 }, (_, tick): GameEvent => ({ kind: 'famine', tick, deaths: 1 }));
    expect(newToasts([], many)).toEqual(many.slice(-3));
  });

  it('toasts only raids on the player, leaving player raids for the journal', () => {
    const onPlayer: GameEvent = { kind: 'raid', tick: 1, tribe: 2, by: 'tribe', raids: 1, people: 3, food: 200 };
    const byPlayer: GameEvent = { kind: 'raid', tick: 2, tribe: 2, by: 'player', raids: 2, people: 5, food: 400 };
    expect(newToasts([], [onPlayer, byPlayer])).toEqual([onPlayer]);
  });

  it('announces exploration exhaustion once and does not repeat the idle reminder for that scout', () => {
    const scout: Scout = { id: 1, province: 0, next: null, progress: 0, path: [], target: null, auto: false };
    const announced = new Set<number>();
    const roster = { list: [scout], nextId: 2 };
    expect(newIdleScouts(roster, announced)).toEqual([1]);
    const first = idleReminder(announced.size > 0, 0, null);
    expect(first).toEqual({ show: true, remindAt: IDLE_REMIND_DAYS });

    const exhausted: GameEvent = { kind: 'mapExplored', tick: 1 };
    expect(newToasts([], [exhausted])).toEqual([exhausted]);
    expect(newToasts([exhausted], [exhausted])).toEqual([]);
    newIdleScouts({ ...roster, list: [{ ...scout, exhausted: true }] }, announced);
    const after = idleReminder(announced.size > 0, 1, first.remindAt);
    expect(after).toEqual({ show: false, remindAt: null });
    expect(idleReminder(announced.size > 0, IDLE_REMIND_DAYS * 2, after.remindAt).show).toBe(false);

    expect(newIdleScouts({ ...roster, list: [{ ...scout, exhausted: true }, { ...scout, id: 2 }] }, announced)).toEqual([2]);
    expect(idleReminder(announced.size > 0, IDLE_REMIND_DAYS * 2, after.remindAt).show).toBe(true);
  });
});

describe('EventFeed', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('toasts only new important events, keeps three, fades them after 8 s, ignores history', () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { createElement: () => new TestElement() });
    const parent = new TestElement();
    const feed = new EventFeed(parent as unknown as HTMLElement);
    const root = parent.firstChild!;
    const history = Array.from({ length: 4 }, (_, tick): GameEvent => ({ kind: 'famine', tick, deaths: 1 }));

    feed.update(history, seed);
    expect(root.hidden).toBe(true);
    expect(root.children).toHaveLength(0);

    const famine: GameEvent = { kind: 'famine', tick: 10, deaths: 3 };
    feed.update([...history, winter, famine], seed);
    expect(root.hidden).toBe(false);
    expect(root.children).toHaveLength(1);
    expect(root.children[0]?.children[1]?.children[1]?.textContent).toBe('Голод: умерло 3 чел.');

    const more = Array.from({ length: 3 }, (_, i): GameEvent => ({ kind: 'mapExplored', tick: 20 + i }));
    feed.update([...history, winter, famine, ...more], seed);
    expect(root.children).toHaveLength(3);
    expect(root.children.every((row) => row.children[1]?.children[1]?.textContent !== 'Голод: умерло 3 чел.')).toBe(true);

    vi.advanceTimersByTime(TOAST_MS);
    expect(root.children).toHaveLength(0);
    expect(root.hidden).toBe(true);

    feed.update([famine], 'other');
    expect(root.children).toHaveLength(0);
  });
});
