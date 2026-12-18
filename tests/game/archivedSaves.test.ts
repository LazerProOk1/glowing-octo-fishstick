import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legacyHistory } from '../../src/game/history';
import { parseGame, SAVE_VERSION, serializeGame } from '../../src/game/save';
import { restoreSessionState } from '../../src/ui/sessionRestore';
import { stepDay } from '../../src/ui/sessionStep';
import { line } from './saveFixtures';

const labels = ['v02', 'v03', 'v04', 'v05', 'v06', 'v07', 'v08', 'v09', 'v10', 'v11',
  'v12-calendar', 'v12-army', 'v13-army-calendar', 'v13-research', 'v14'];
const load = (label: string) => readFileSync(new URL('../fixtures/archived-saves/' + label + '.json', import.meta.url), 'utf8');

describe('actual save bytes from historical serializers', () => {
  it.each(labels)('restores %s and can save and continue the same state again', (label) => {
    const bytes = load(label);
    const raw = JSON.parse(bytes) as { eco: { food: number; wood: number; monthsRun: number }; clock: {tick: number} };
    const game = parseGame(bytes);
    expect(game, 'failed to parse').not.toBeNull();
    if (!game) throw new Error(label);
    expect(game.version).toBe(SAVE_VERSION);
    expect(game.eco.food).toBe(raw.eco.food);
    expect(game.eco.wood).toBe(raw.eco.wood);
    expect(game.eco.monthsRun).toBe(raw.eco.monthsRun);
    const world = line(8);
    const state = restoreSessionState(game, world);
    expect(state, 'failed to restore').not.toBeNull();
    if (!state) throw new Error(label);
    expect(state.clock.tick).toBe(raw.clock.tick);
    if (label === 'v12-army') expect(state.clock.history).toEqual(legacyHistory(raw.clock.tick, [1, 2]));
    expect(state.day.eco.pending?.id).toBe('drought');
    const again = parseGame(serializeGame({ ...state.day, worldKey: game.worldKey,
      clock: {tick: state.clock.tick, speed: state.clock.speed}, history: state.clock.history }));
    if (!again) throw new Error('second parse failed');
    const other = restoreSessionState(again, world);
    if (!other) throw new Error('second restore failed');
    expect(stepDay(other.day, world, raw.clock.tick + 1)).toEqual(stepDay(state.day, world, raw.clock.tick + 1));
  });
  it('never repairs a malformed calendar or a missing current calendar', () => {
    const raw = JSON.parse(load('v12-army')) as Record<string, unknown>;
    for (const history of [null, {}, false, { lastProcessedTick: 90 }]) {
      expect(parseGame(JSON.stringify({ ...raw, history }))).toBeNull();
    }
    for (const version of [13, SAVE_VERSION]) {
      expect(parseGame(JSON.stringify({ ...raw, version }))).toBeNull();
    }
  });
  it('keeps the existing deliberate rejection of pre-history v1 saves', () => {
    expect(parseGame(load('v01'))).toBeNull();
  });
});
