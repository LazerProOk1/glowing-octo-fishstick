import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/game/events';
import { isNeighbourEvent, JOURNAL_FILTERS, journalEntries } from '../../src/ui/journalPanel';

describe('journal neighbours filter', () => {
  it('includes «Соседи» chip after the base log filters', () => {
    expect(JOURNAL_FILTERS.map(({ id }) => id)).toEqual(['all', 'key', 'tribe', 'nature', 'neighbours']);
  });

  it('filters diplomacy, contact, secession and neighbour choice events under «neighbours»', () => {
    const events: GameEvent[] = [
      { kind: 'springStarts', tick: 0 },
      { kind: 'built', tick: 10, province: 1, building: 'farm' },
      { kind: 'metTribe', tick: 20, tribe: 2 },
      { kind: 'choiceMade', tick: 25, choice: 'wolves', option: 0 },
      { kind: 'choiceMade', tick: 30, choice: 'firstContact', option: 0 },
      { kind: 'giftGiven', tick: 40, tribe: 2, resource: 'food' },
      { kind: 'tradeDone', tick: 50, tribe: 2, give: 'food', get: 'stone' },
      { kind: 'neighbourChoice', tick: 60, choice: 'famineRequest', option: 0, tribe: 2 },
      { kind: 'seceded', tick: 70, tribe: 3, province: 4 },
      { kind: 'warDeclared', tick: 80, tribe: 2, by: 'tribe' },
      { kind: 'raid', tick: 90, tribe: 2, by: 'player', raids: 1, people: 2, food: 100 },
      { kind: 'peaceMade', tick: 100, tribe: 2, peaceKind: 'white' },
      { kind: 'pactSigned', tick: 110, tribe: 2, until: 130 },
      { kind: 'tributeStarts', tick: 120, tribe: 2, payer: 'tribe', food: 300, until: 140 },
      { kind: 'tributeEnds', tick: 130, tribe: 2, payer: 'tribe' },
      { kind: 'allianceFormed', tick: 140, tribe: 2, other: 3 },
      { kind: 'tribeWar', tick: 150, tribe: 2, other: 3, atWar: true },
    ];

    expect(events.filter(isNeighbourEvent).map(({ kind }) => kind)).toEqual([
      'metTribe', 'choiceMade', 'giftGiven', 'tradeDone', 'neighbourChoice', 'seceded',
      'warDeclared', 'raid', 'peaceMade', 'pactSigned', 'tributeStarts', 'tributeEnds', 'allianceFormed', 'tribeWar',
    ]);

    const rows = journalEntries(events, 'seed', 'neighbours');
    expect(rows).toHaveLength(14);
    expect(rows[0]?.text).toContain('объявило войну');
    expect(rows[13]?.text).toContain('Встречено племя');
  });
});
