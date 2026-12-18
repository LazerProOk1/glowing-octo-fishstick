import { describe, expect, it, vi } from 'vitest';
import { newClock, SPEEDS, togglePause } from '../../src/game/clock';
import type { Tribe } from '../../src/game/tribes';
import { TopBar, topBarState, warPillsModel } from '../../src/ui/topBar';

it('keeps the full date visible at all speeds and shows pause next to its button', () => {
  const nodes: { className: string; textContent: string; hidden: boolean; attrs: Map<string, string> }[] = [];
  vi.stubGlobal('document', { createElement: () => {
    const node = {
      className: '', textContent: '', hidden: false, attrs: new Map<string, string>(), append() {},
      setAttribute(key: string, value: string) { this.attrs.set(key, value); }, addEventListener() {},
      querySelectorAll: () => [], replaceChildren() {}, classList: { add() {}, toggle() {} }, style: { setProperty() {} },
    };
    nodes.push(node);
    return node;
  } });
  try {
    const bar = new TopBar(document.createElement('div'), { setSpeed() {}, togglePause() {} });
    const find = (name: string) => nodes.find(({ className }) => className === `topbar__${name}`)!;
    const paused = { ...newClock(), tick: 306 };
    for (const [speed] of SPEEDS.entries()) {
      for (const clock of [paused, togglePause(paused)]) {
        bar.update({ ...clock, speed });
        const speeds = nodes.filter(({ attrs }) => attrs.get('aria-label')?.includes(' — ×'));
        expect(speeds).toHaveLength(SPEEDS.length);
        expect(speeds.map(({ attrs }) => attrs.get('aria-pressed'))).toEqual(
          SPEEDS.map((_, index) => String(index === speed)),
        );
        expect(find('daymonth').textContent).toBe('1 января');
        expect(find('year').textContent).toBe('2999 г. до н. э.');
        expect(find('pause-label')).toMatchObject({ textContent: 'Пауза', hidden: !clock.paused });
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('topBarState', () => {
  it('start: paused, speed 3, 1 March 3000 BC', () => {
    expect(topBarState(newClock())).toEqual({
      dayMonth: '1 марта',
      year: '3000 г. до н. э.',
      yearProgress: 59 / 365,
      season: 'spring',
      speed: 2,
      paused: true,
    });
  });
  it('date follows the tick, pause follows the clock', () => {
    const c = togglePause({ ...newClock(), tick: 31 });
    expect(topBarState(c)).toEqual({
      dayMonth: '1 апреля',
      year: '3000 г. до н. э.',
      yearProgress: 90 / 365,
      season: 'spring',
      speed: 2,
      paused: false,
    });
  });
  it('resets year progress on 1 January and updates season', () => {
    expect(topBarState({ ...newClock(), tick: 306 })).toEqual({
      dayMonth: '1 января',
      year: '2999 г. до н. э.',
      yearProgress: 0,
      season: 'winter',
      speed: 2,
      paused: true,
    });
    expect(topBarState({ ...newClock(), tick: 92 }).season).toBe('summer');
    expect(topBarState({ ...newClock(), tick: 184 }).season).toBe('autumn');
  });
});

describe('warPillsModel', () => {
  it('shows at most 2 war pills and keeps their labels unchanged across a month boundary', () => {
    const tribe = (id: number, name: string, relation: Tribe['relation'], warSince?: number): Tribe => ({
      id, name, colour: 0, eco: {} as Tribe['eco'], settlers: [], kin: false, parent: null,
      attitude: 0, met: true, lastGiftMonth: -99, relation, warSince,
    });
    const tribes = [
      tribe(5, 'Пятые', 'peace'),
      tribe(4, 'Четвёртые', 'war', 7),
      tribe(2, 'Вторые', 'war', 10),
      tribe(3, 'Третьи', 'war', 2),
    ];
    expect(warPillsModel([tribe(5, 'Пятые', 'peace')], 10, 's')).toEqual({ pills: [], moreCount: 0, moreTribeId: null });
    const expected = {
      pills: [
        { tribeId: 2, text: 'Война: Вторые' },
        { tribeId: 3, text: 'Война: Третьи' },
      ],
      moreCount: 1,
      moreTribeId: 4,
    };
    expect(warPillsModel(tribes, 10, 's')).toEqual(expected);
    expect(warPillsModel(tribes, 11, 's')).toEqual(expected);
  });
});
