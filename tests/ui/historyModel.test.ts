import { describe, expect, it } from 'vitest';
import { newClock } from '../../src/game/clock';
import { advanceHistory, newHistory } from '../../src/game/history';
import { historicalAnchor, HISTORY_Q } from '../../src/game/historyPacing';
import { calendarPresentation, economicYear, historicalLabel } from '../../src/ui/historyModel';
import { topBarState } from '../../src/ui/topBar';

describe('historical top bar', () => {
  it('labels economic and historical dates separately', () => {
    const history = advanceHistory(newHistory());
    const clock = { ...newClock(), tick: 1, history };
    const state = topBarState(clock);
    expect(state.dayMonth).toBe('2 марта');
    expect(state.year).toBe('3000–2951 гг. до н. э.');
    expect(state.yearProgress).toBe(1 / 365);
    expect(calendarPresentation(clock).tooltip.split('\n')).toContain('Идёт 1-й хозяйственный год; сейчас за один год проходит около 25 лет истории.');
    expect(calendarPresentation(clock).tooltip).toContain('стандартный');
  });
  it('shows month names in late history without altering economic seasons', () => {
    const history = { ...newHistory(), historyDayQ: historicalAnchor(2026) * HISTORY_Q };
    const clock = { ...newClock(), tick: 306, history };
    expect(topBarState(clock).season).toBe('winter');
    expect(topBarState(clock).year).toBe('Март 2026 г. н. э.');
    expect(calendarPresentation(clock).tooltip.split('\n')).toContain('Идёт 1-й хозяйственный год; сейчас за один год проходит около 0,5 года истории.');
    expect(calendarPresentation({ ...clock, history: { ...history, lateCalendar: 'oneToOne' } }).tooltip.split('\n'))
      .toContain('Идёт 1-й хозяйственный год; сейчас за один год проходит около 1 года истории.');
    expect(historicalLabel({ year: -1, month: 12, day: 31 }, 5)).toBe('1 г. до н. э.');
  });
});

describe('adaptive historical precision', () => {
  const bc = (year: number) => ({ year, month: 3, day: 1 });
  it('uses a year, decade, half-century or century according to the current rate', () => {
    expect(historicalLabel(bc(-2994), 10)).toBe('2994 г. до н. э.');
    expect(historicalLabel(bc(-2994), 12.5)).toBe('2990-е гг. до н. э.');
    expect(historicalLabel(bc(-2994), 20)).toBe('2990-е гг. до н. э.');
    expect(historicalLabel(bc(-2994), 20.01)).toBe('3000–2951 гг. до н. э.');
    expect(historicalLabel(bc(-2994), 50)).toBe('3000–2951 гг. до н. э.');
    expect(historicalLabel(bc(-2994), 50.01)).toBe('30-й век до н. э.');
    expect(historicalLabel(bc(-2994), 150)).toBe('30-й век до н. э.');
  });
  it('keeps ancient labels stable and never includes a year zero in ranges', () => {
    expect(historicalLabel(bc(-3000), 25)).toBe(historicalLabel(bc(-2951), 25));
    expect(historicalLabel(bc(-2950), 25)).toBe('2950–2901 гг. до н. э.');
    expect(historicalLabel(bc(-1), 25)).toBe('50–1 гг. до н. э.');
    expect(historicalLabel(bc(1), 25)).toBe('1–50 гг. н. э.');
    expect(historicalLabel(bc(100), 75)).toBe('1-й век н. э.');
    expect(historicalLabel(bc(101), 75)).toBe('2-й век н. э.');
  });
  it('counts economic years from the March start, independently of history', () => {
    expect([0, 305, 364, 365, 729, 730].map(economicYear)).toEqual([1, 1, 1, 2, 2, 3]);
    const history = { ...newHistory(), boostQ: 30000 };
    const clock = { ...newClock(), tick: 730, history };
    const model = calendarPresentation(clock);
    expect(model.historicalLabel).toBe('30-й век до н. э.');
    expect(model.tooltip.split('\n')).toContain('Идёт 3-й хозяйственный год; сейчас за один год проходит около 75 лет истории.');
  });
});
