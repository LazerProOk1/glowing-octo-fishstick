import { describe, expect, it } from 'vitest';
import { legacyHistory, newHistory } from '../../src/game/history';
import { HISTORY_Q as Q } from '../../src/game/historyPacing';
import type { GameEvent } from '../../src/game/events';
import { chronicleDate, chronicleLines } from '../../src/ui/chronicleModel';
import { logEntryItems } from '../../src/ui/logModel';
import { centuryText, eventDate } from '../../src/ui/historyModel';

describe('historical chronicle', () => {
  it('inserts one century separator in chronological order and retains the actual event date', () => {
    const marker = (36500 - 59) * Q;
    const history = { ...newHistory(), historyDayQ: marker + 25 * Q, lastProcessedTick: 1500,
      eventDates: { 1498: marker - 25 * Q } };
    const events: GameEvent[] = [
      { kind: 'settled', province: 1, tick: 1498 },
      { kind: 'famine', deaths: 4, tick: 1500 },
    ];
    const lines = chronicleLines(events, '1', undefined, undefined, history);
    expect(lines.map((line) => line.marker ?? false)).toEqual([false, true, false]);
    expect(lines[1]?.text).toBe('Начало 29-го века до н. э.');
    expect(lines[0]?.date).toBe('5-й год, апрель · ок. 2900 до н. э.');
    expect(lines[2]?.date).toBe('5-й год, апрель · ок. 2901 до н. э.');
    expect(chronicleLines(events, '1', undefined, undefined, history)).toEqual(lines);
  });
  it('marks the start of AD and does not invent an unknown timestamp', () => {
    expect(centuryText((3000 * 365 - 59) * Q)).toBe('Началась наша эра.');
    expect(eventDate(5, { ...newHistory(), lastProcessedTick: 10 })).toBe('1-й год, март · Историческая дата неизвестна');
  });
});

describe('separate economic and historical event dates', () => {
  it('uses the same exact label in the journal and chronicle', () => {
    const tick = 2 * 365 + 92; // Third economic year, 1 June.
    const history = { ...newHistory(), historyDayQ: 6 * 365 * Q, lastProcessedTick: tick };
    const event: GameEvent = { kind: 'settled', province: 1, tick };
    const expected = '3-й год, июнь · ок. 2994 до н. э.';
    expect(eventDate(tick, history)).toBe(expected);
    expect(chronicleDate(tick, history)).toBe(expected);
    expect(logEntryItems([event], '1', 'all', undefined, undefined, history)[0]?.row.date).toBe(expected);
    expect(chronicleLines([event], '1', undefined, undefined, history)[0]?.date).toBe(expected);
  });
  it('preserves stored and migrated dates and starts the next economic year in March', () => {
    const migrated = legacyHistory(365);
    expect(eventDate(364, migrated)).toBe('1-й год, февраль · ок. 2999 до н. э.');
    expect(eventDate(365, migrated)).toBe('2-й год, март · ок. 2999 до н. э.');
    const after = { ...newHistory(), lastProcessedTick: 400, historyDayQ: 4000 * 365 * Q,
      eventDates: { 365: (3000 * 365 - 59) * Q } };
    expect(eventDate(365, after)).toBe('2-й год, март · ок. 1 н. э.');
  });
});
