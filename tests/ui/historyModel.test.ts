import { describe, expect, it } from 'vitest';
import { newClock } from '../../src/game/clock';
import { advanceHistory, newHistory } from '../../src/game/history';
import { historicalAnchor, HISTORY_Q } from '../../src/game/historyPacing';
import { calendarPresentation, historicalLabel } from '../../src/ui/historyModel';
import { topBarState } from '../../src/ui/topBar';

describe('historical top bar', () => {
  it('labels economic and historical dates separately', () => {
    const history = advanceHistory(newHistory());
    const clock = { ...newClock(), tick: 1, history };
    const state = topBarState(clock);
    expect(state.dayMonth).toBe('Хоз. день: 2 марта');
    expect(state.year).toBe('История: 3000-е гг. до н. э.');
    expect(state.yearProgress).toBe(1 / 365);
    expect(calendarPresentation(clock).tooltip).toContain('25 ист. лет');
    expect(calendarPresentation(clock).tooltip).toContain('стандартный');
  });
  it('shows month names in late history without altering economic seasons', () => {
    const history = { ...newHistory(), historyDayQ: historicalAnchor(2026) * HISTORY_Q };
    const clock = { ...newClock(), tick: 306, history };
    expect(topBarState(clock).season).toBe('winter');
    expect(topBarState(clock).year).toBe('История: Март 2026 г. н. э.');
    expect(historicalLabel({ year: -1, month: 12, day: 31 }, 25)).toBe('1 г. до н. э.');
  });
});
