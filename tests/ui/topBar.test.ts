import { describe, expect, it } from 'vitest';
import { newClock, togglePause } from '../../src/game/clock';
import type { Tribe } from '../../src/game/tribes';
import { topBarState, warPillsModel } from '../../src/ui/topBar';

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
  it('shows at most 2 war pills with months and +N overflow count', () => {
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
    expect(warPillsModel(tribes, 10, 's')).toEqual({
      pills: [
        { tribeId: 2, text: 'Война: Вторые · 0 мес.' },
        { tribeId: 3, text: 'Война: Третьи · 8 мес.' },
      ],
      moreCount: 1,
      moreTribeId: 4,
    });
  });
});
