import { describe, expect, it } from 'vitest';
import { newClock, togglePause } from '../../src/game/clock';
import { topBarState } from '../../src/ui/topBar';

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
