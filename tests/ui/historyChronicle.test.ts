import { describe, expect, it } from 'vitest';
import { newHistory } from '../../src/game/history';
import { HISTORY_Q as Q } from '../../src/game/historyPacing';
import type { GameEvent } from '../../src/game/events';
import { chronicleLines } from '../../src/ui/chronicleModel';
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
    expect(lines[0]?.date).toContain('2900 г. до н. э.');
    expect(lines[2]?.date).toContain('2901 г. до н. э.');
    expect(chronicleLines(events, '1', undefined, undefined, history)).toEqual(lines);
  });
  it('marks the start of AD and does not invent an unknown timestamp', () => {
    expect(centuryText((3000 * 365 - 59) * Q)).toBe('Началась наша эра.');
    expect(eventDate(5, { ...newHistory(), lastProcessedTick: 10 })).toContain('Историческая дата неизвестна');
  });
});
