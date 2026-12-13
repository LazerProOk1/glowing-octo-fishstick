import { describe, expect, it } from 'vitest';
import { advanceHistory, legacyHistory, newHistory } from '../../src/game/history';
import { parseGame, serializeGame } from '../../src/game/save';
import { line, played } from './saveFixtures';
import { initialSessionHistory } from '../../src/ui/sessionHistory';
import { restoreSessionState } from '../../src/ui/sessionRestore';

describe('historical save', () => {
  it('migrates v11 without changing the displayed date or economic clock', () => {
    const state = played();
    const raw = JSON.parse(serializeGame(state)) as Record<string, unknown>;
    raw.version = 11;
    delete raw.history;
    const saved = parseGame(JSON.stringify(raw));
    expect(saved?.history).toEqual(legacyHistory(state.clock.tick, [1, 2]));
    expect(saved?.clock).toEqual(state.clock);
  });
  it('round-trips the accumulator and continues identically', () => {
    const state = played();
    let history = newHistory([1, 2]);
    for (let i = 0; i < state.clock.tick; i++) history = advanceHistory(history);
    const saved = parseGame(serializeGame({ ...state, history }));
    expect(saved?.history).toEqual(history);
    expect(advanceHistory(saved!.history!)).toEqual(advanceHistory(history));
  });
  it('rejects missing and malformed current-version history', () => {
    const state = played();
    const raw = JSON.parse(serializeGame(state)) as Record<string, unknown>;
    const history = raw.history as Record<string, unknown>;
    for (const patch of [{ historyDayQ: -1 }, { boostQ: 30001 }, { profile: 'bad' },
      { lastProcessedTick: 0 }, { founderRecords: [] }, { eventDates: { 999: 1 } }, { historyDayQ: 0 }]) {
      expect(parseGame(JSON.stringify({ ...raw, history: { ...history, ...patch } }))).toBeNull();
    }
    delete raw.history;
    expect(parseGame(JSON.stringify(raw))).toBeNull();
  });
});

describe('campaign settings', () => {
  it.each([
    ['short', 'profile'], ['standard', 'profile'], ['epic', 'profile'],
    ['short', 'oneToOne'], ['standard', 'oneToOne'], ['epic', 'oneToOne'],
  ] as const)('preserves %s / %s on session restore', (profile, late) => {
    const state = played();
    let history = initialSessionHistory(state.tribes, profile, late);
    for (let i = 0; i < state.clock.tick; i++) history = advanceHistory(history);
    const saved = parseGame(serializeGame({ ...state, history }));
    expect(saved).not.toBeNull();
    expect(saved?.history).toEqual(history);
    const restored = restoreSessionState(saved!, line(8));
    expect(restored?.clock.history).toEqual(history);
  });
  it('defaults to Standard without a late-calendar override', () => {
    expect(initialSessionHistory([])).toMatchObject({ profile: 'standard', lateCalendar: 'profile' });
  });
});
