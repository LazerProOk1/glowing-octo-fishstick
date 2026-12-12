import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/game/events';
import { LOG_FILTERS, logEntries, matchesFilter } from '../../src/ui/logModel';

const events: GameEvent[] = [
  { kind: 'springStarts', tick: 0 },
  { kind: 'scoutHired', tick: 10, province: 1 },
  { kind: 'famine', tick: 20, deaths: 3 },
  { kind: 'settled', tick: 30, province: 2 },
  { kind: 'built', tick: 40, province: 1, building: 'farm' },
];
const kinds = (filter: Parameters<typeof logEntries>[2]) =>
  logEntries(events, 'seed', filter).map(({ date }) => date);

describe('logEntries', () => {
  it('lists everything, newest first', () => {
    const rows = logEntries(events, 'seed', 'all');
    expect(rows).toHaveLength(5);
    expect(rows[0]?.icon).toBe('built');
    expect(rows[4]?.date).toBe('1 марта 3000 г. до н. э.');
  });

  it('filters by kind', () => {
    expect(kinds('key')).toHaveLength(2); // famine, settled
    expect(kinds('nature')).toHaveLength(2); // spring, famine
    expect(kinds('tribe')).toHaveLength(3); // scout, settled, built
  });

  it('shows the selected stranger option in the tribe journal', () => {
    const [row] = logEntries([{ kind: 'choiceMade', tick: 2, choice: 'strangers', option: 1 }], 'seed', 'tribe');
    expect(row?.text).toBe('Чужаки у стоянки — Обменяться');
  });

  it('prefers the known fallen tribe name over the saved first-contact name', () => {
    const event = { kind: 'choiceMade', tick: 2, choice: 'firstContact', option: 0, tribe: 2, tribeName: 'Прежние' } as const;
    const [row] = logEntries([event], 'seed', 'tribe', [], [{ id: 2, name: 'Павшие', origin: 1 }]);
    expect(row?.text).toBe('Встреча с племенем «Павшие» — Поднести дары');
  });

  it('puts every event kind into nature or tribe, and nature+tribe never overlap', () => {
    const all: GameEvent['kind'][] = ['winterStarts', 'springStarts', 'famine', 'disease', 'built', 'townGrew',
      'scoutHired', 'scoutArrived', 'settled', 'settleFailed', 'mapExplored', 'found', 'goalDone', 'choiceMade',
      'metTribe', 'unrestWarning', 'seceded', 'giftGiven', 'tradeDone'];
    for (const kind of all) {
      expect(matchesFilter(kind, 'nature') !== matchesFilter(kind, 'tribe')).toBe(true);
      expect(matchesFilter(kind, 'all')).toBe(true);
    }
    expect(LOG_FILTERS.map(({ id }) => id)).toEqual(['all', 'key', 'tribe', 'nature']);
  });
});
