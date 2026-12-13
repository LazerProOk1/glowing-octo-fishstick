import { describe, expect, it } from 'vitest';
import { advanceHistory, centuryMarkers, eventHistoryDayQ, historicalDate, legacyHistory, newHistory, retainEventDates, updateDevelopment } from '../../src/game/history';
import { consensusEra, historicalAnchor, HISTORY_Q as Q, nominalPaceQ, targetBoostQ } from '../../src/game/historyPacing';

describe('historical calendar', () => {
  it('starts on 1 March and runs 25 historical years per economic cycle', () => {
    let h = newHistory();
    expect(historicalDate(h.historyDayQ)).toEqual({ day: 1, month: 3, year: -3000 });
    for (let i = 0; i < 365; i++) h = advanceHistory(h);
    expect(historicalDate(h.historyDayQ)).toEqual({ day: 1, month: 3, year: -2975 });
    expect(h.lastProcessedTick).toBe(365);
  });
  it('uses the nominal profiles and smoothly changes the reciprocal pace', () => {
    expect(nominalPaceQ(0, 'short', 'profile')).toBe(200);
    expect(nominalPaceQ(0, 'epic', 'profile')).toBe(800);
    expect(nominalPaceQ(historicalAnchor(1750) * Q, 'standard', 'profile')).toBe(2400);
    expect(nominalPaceQ(historicalAnchor(2010) * Q, 'standard', 'profile')).toBe(20000);
    expect(nominalPaceQ(historicalAnchor(2010) * Q, 'epic', 'oneToOne')).toBe(Q);
  });
  it('requires a fixed quorum and remembers extinct founders', () => {
    expect(consensusEra([0, 0, 0, 0, 0, 2])).toBe(0);
    expect(consensusEra([0, 0, 1, 1, 1, 1])).toBe(1);
    let h = newHistory([1, 2, 3]);
    h = updateDevelopment(h, new Map([[1, 2], [4, 5]]), true);
    expect(h.consensusEra).toBe(0);
    h = updateDevelopment(h, new Map([[2, 2]]), true);
    expect(h.consensusEra).toBe(2);
    expect(advanceHistory(h).boostQ).toBe(Q + 28);
    expect(targetBoostQ(historicalAnchor(2000) * Q, 5)).toBe(Q);
  });
  it('keeps event dates through migration and produces unique century markers', () => {
    const before = legacyHistory(100);
    const after = advanceHistory(before);
    const stamped = retainEventDates(before, after, [99, 101]);
    expect(eventHistoryDayQ(stamped, 99)).toBe(99 * Q);
    expect(eventHistoryDayQ(stamped, 101)).toBe(after.historyDayQ);
    const crossing = { ...newHistory(), historyDayQ: (36500 - 59) * Q };
    expect(centuryMarkers(crossing)).toEqual([crossing.historyDayQ]);
    expect(historicalDate(crossing.historyDayQ)).toEqual({ day: 1, month: 1, year: -2900 });
    expect(centuryMarkers(JSON.parse(JSON.stringify(crossing)))).toEqual(centuryMarkers(crossing));
  });
});
