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
    const base = { tick: 1 };
    const fixtures = {
      winterStarts: { ...base, kind: 'winterStarts' },
      springStarts: { ...base, kind: 'springStarts' },
      unrestStarts: { ...base, kind: 'unrestStarts' },
      unrestEnds: { ...base, kind: 'unrestEnds' },
      famine: { ...base, kind: 'famine', deaths: 1 },
      disease: { ...base, kind: 'disease', province: 1, deaths: 1 },
      built: { ...base, kind: 'built', province: 1, building: 'farm' },
      townGrew: { ...base, kind: 'townGrew', province: 1, tier: 2 },
      scoutHired: { ...base, kind: 'scoutHired', province: 1 },
      scoutArrived: { ...base, kind: 'scoutArrived', province: 1 },
      settled: { ...base, kind: 'settled', province: 1 },
      settleFailed: { ...base, kind: 'settleFailed', province: 1 },
      mapExplored: { ...base, kind: 'mapExplored' },
      found: { ...base, kind: 'found', province: 1, find: 'copper' },
      goalDone: { ...base, kind: 'goalDone', goal: 'granary' },
      choiceMade: { ...base, kind: 'choiceMade', choice: 'strangers', option: 1 },
      neighbourChoice: { ...base, kind: 'neighbourChoice', choice: 'famineRequest', option: 0, tribe: 2 },
      metTribe: { ...base, kind: 'metTribe', tribe: 2 },
      tribeRumours: { ...base, kind: 'tribeRumours', tribe: 2, province: 1 },
      unrestWarning: { ...base, kind: 'unrestWarning' },
      relocationStarted: { ...base, kind: 'relocationStarted', province: 1, target: 2, people: 10 },
      relocationRedirected: { ...base, kind: 'relocationRedirected', province: 1, target: 3, people: 9 },
      relocationArrived: { ...base, kind: 'relocationArrived', province: 2, people: 9, deaths: 1 },
      relocationLost: { ...base, kind: 'relocationLost', province: 1, deaths: 10 },
      relocationRefuge: { ...base, kind: 'relocationRefuge', province: 1, tribe: 2, people: 9, deaths: 1 },
      provinceAbandoned: { ...base, kind: 'provinceAbandoned', province: 1 },
      provinceReleased: { ...base, kind: 'provinceReleased', province: 1, tribe: 2 },
      controlWarning: { ...base, kind: 'controlWarning', province: 1 },
      seceded: { ...base, kind: 'seceded', tribe: 2, province: 1 },
      giftGiven: { ...base, kind: 'giftGiven', tribe: 2, resource: 'food' },
      tradeDone: { ...base, kind: 'tradeDone', tribe: 2, give: 'food', get: 'stone' },
      battleStarted: { ...base, kind: 'battleStarted', province: 1, enemy: 2 },
      battleEnded: { ...base, kind: 'battleEnded', province: 1, enemy: 2, report: {
        province: 1, attacker: { owner: 1, start: 20, end: 15 },
        defender: { owner: 2, start: 10, end: 3 }, winner: 1, terrain: 'plains',
        river: false, ratio: 200, reasons: { ours: [], theirs: [] },
      } },
      provinceCaptured: { ...base, kind: 'provinceCaptured', province: 1, from: 2 },
      provinceLost: { ...base, kind: 'provinceLost', province: 1, by: 2 },
      occupationWarning: { ...base, kind: 'occupationWarning', province: 1, by: 2 },
      warriorsReturned: { ...base, kind: 'warriorsReturned', province: 1, warriors: 19 },
      tribeDestroyed: { ...base, kind: 'tribeDestroyed', tribe: 2, by: 1 },
      victory: { ...base, kind: 'victory', reason: 'land' },
      defeat: { ...base, kind: 'defeat', reason: 'noLand' },
      warDeclared: { ...base, kind: 'warDeclared', tribe: 2, by: 'tribe' },
      tributeRefused: { ...base, kind: 'tributeRefused', tribe: 2 },
      raid: { ...base, kind: 'raid', tribe: 2, by: 'tribe', raids: 1, people: 1, food: 100 },
      peaceMade: { ...base, kind: 'peaceMade', tribe: 2, peaceKind: 'white' },
      pactSigned: { ...base, kind: 'pactSigned', tribe: 2, until: 120 },
      tributeStarts: { ...base, kind: 'tributeStarts', tribe: 2, payer: 'tribe', food: 100, until: 24 },
      tributeEnds: { ...base, kind: 'tributeEnds', tribe: 2, payer: 'tribe' },
      allianceFormed: { ...base, kind: 'allianceFormed', tribe: 2, other: 3 },
      tribeWar: { ...base, kind: 'tribeWar', tribe: 2, other: 3, atWar: true },
      armyReady: { ...base, kind: 'armyReady', province: 0, warriors: 10 },
      militaryLost: { ...base, kind: 'militaryLost', tribe: 2, warriors: 5 },
      technologyCompleted: { ...base, kind: 'technologyCompleted', technology: 'S01' },
      eraAdvanced: { ...base, kind: 'eraAdvanced', era: 'bronze', technology: 'S01' },
      knownTribeEraAdvanced: { ...base, kind: 'knownTribeEraAdvanced', tribe: 2, era: 'bronze' },
      researchFocusAvailable: { ...base, kind: 'researchFocusAvailable', source: 'farms' },
    } satisfies Record<GameEvent['kind'], GameEvent>;
    const keyKinds: ReadonlySet<GameEvent['kind']> = new Set<GameEvent['kind']>([
      'famine', 'disease', 'found', 'settled', 'settleFailed', 'goalDone', 'townGrew', 'mapExplored',
      'metTribe', 'tribeRumours', 'seceded', 'raid', 'battleEnded', 'provinceCaptured', 'provinceLost',
      'tribeDestroyed', 'victory', 'defeat', 'technologyCompleted', 'eraAdvanced', 'knownTribeEraAdvanced', 'controlWarning',
      'relocationStarted', 'relocationRedirected', 'relocationArrived', 'relocationLost', 'relocationRefuge', 'provinceAbandoned', 'provinceReleased',
    ]);
    for (const [kind, event] of Object.entries(fixtures)) {
      expect(event.kind).toBe(kind);
      expect(matchesFilter(event.kind, 'nature') !== matchesFilter(event.kind, 'tribe')).toBe(true);
      expect(matchesFilter(event.kind, 'all')).toBe(true);
      const rows = logEntries([event], 'seed', 'all');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.text).toBeTruthy();
      expect(logEntries([event], 'seed', 'key')).toHaveLength(keyKinds.has(event.kind) ? 1 : 0);
    }
    expect(LOG_FILTERS.map(({ id }) => id)).toEqual(['all', 'key', 'tribe', 'nature']);
  });
});
