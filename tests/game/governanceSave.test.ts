import { describe, expect, it } from 'vitest';
import { controlOf } from '../../src/game/governance';
import { parseGame, serializeGame } from '../../src/game/save';
import { played } from './saveFixtures';

describe('governance save compatibility', () => {
  it('defaults old fields without resetting explicit control', () => {
    const state = played();
    const raw = JSON.parse(serializeGame(state)) as Record<string, unknown>;
    const eco = raw.eco as Record<string, unknown>;
    delete eco.capitalId;
    for (const p of eco.provinces as Record<string, unknown>[]) {
      delete p.control;
      delete p.lowControlMonths;
    }
    const migrated = parseGame(JSON.stringify(raw))!;
    expect(migrated.eco.capitalId).toBe(state.eco.provinces[0]?.id);
    expect(migrated.eco.provinces.every(p => controlOf(p) === 100)).toBe(true);
    const changed = { ...state.eco, capitalId: state.eco.provinces[1]!.id,
      provinces: state.eco.provinces.map(p => ({ ...p, control: 17, lowControlMonths: 2, lastControlActionTick: 30 })) };
    expect(parseGame(serializeGame({ ...state, eco: changed }))?.eco).toEqual(changed);
  });
  it('rejects invalid control and stale capital IDs', () => {
    const state = played();
    for (const value of [-1, 101, 2.5, '40']) {
      const raw = JSON.parse(serializeGame(state)) as { eco: { provinces: Record<string, unknown>[] } };
      raw.eco.provinces[0]!.control = value;
      expect(parseGame(JSON.stringify(raw))).toBeNull();
    }
    expect(parseGame(serializeGame({ ...state, eco: { ...state.eco, capitalId: 999 } }))).toBeNull();
  });
});
