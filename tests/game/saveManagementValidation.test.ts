import { describe, expect, it } from 'vitest';
import { parseGame, serializeGame } from '../../src/game/save';
import { settlerDays } from '../../src/game/settlers';
import { restoreSessionState } from '../../src/ui/sessionRestore';
import { line, played } from './saveFixtures';

describe('management save validation', () => {
  it.each([11, 12, 13, 14])('rejects duplicate province records before migrating v%i paid slots', version => {
    const state = played();
    const raw = JSON.parse(serializeGame(state)) as { version: number; eco: { provinces: unknown[] }; tribes: { eco: { provinces: unknown[] } }[] };
    raw.version = version;
    const duplicatePlayer = structuredClone(raw);
    duplicatePlayer.eco.provinces.push(duplicatePlayer.eco.provinces[0]);
    expect(parseGame(JSON.stringify(duplicatePlayer))).toBeNull();
    const duplicateAI = structuredClone(raw);
    duplicateAI.tribes[0]!.eco.provinces.push(duplicateAI.tribes[0]!.eco.provinces[0]);
    expect(parseGame(JSON.stringify(duplicateAI))).toBeNull();
  });

  it('rejects repeated departing groups for the same home in either economy', () => {
    const state = played();
    expect(parseGame(serializeGame({ ...state, settlers: [...state.settlers, { ...state.settlers[0]! }] }))).toBeNull();
    const tribe = state.tribes[0]!;
    expect(parseGame(serializeGame({ ...state, tribes: [{ ...tribe, settlers: [...tribe.settlers, { ...tribe.settlers[0]! }] }] }))).toBeNull();
  });

  it('rejects fractional, negative and unsafe population, stocks and reserved wood', () => {
    const state = played();
    const p = state.eco.provinces[0]!;
    for (const patch of [{ pop: -1 }, { pop: 1.5 }, { pop: Number.MAX_SAFE_INTEGER + 1 }, { carry: -1 }, { carry: 1.5 }]) {
      const eco = { ...state.eco, provinces: [{ ...p, ...patch }, ...state.eco.provinces.slice(1)] };
      expect(parseGame(serializeGame({ ...state, eco }))).toBeNull();
    }
    for (const patch of [{ food: -1 }, { wood: 1.5 }, { stone: Number.MAX_SAFE_INTEGER + 1 }, { authority: -1 }]) {
      expect(parseGame(serializeGame({ ...state, eco: { ...state.eco, ...patch } }))).toBeNull();
    }
    const requested = Number.MAX_SAFE_INTEGER;
    const eco = { ...state.eco, nextMusterId: 2, musterOrders: [{
      id: 1, province: p.id, requested, gathered: 0, gatherCarry: 0,
      trainingDaysLeft: 20, phase: 'gathering' as const, paidWood: requested * 100,
    }] };
    expect(parseGame(serializeGame({ ...state, eco }))).toBeNull();
  });

  it('validates player paths and own land before mounting the restored world', () => {
    const state = played();
    const world = line(8);
    const group = state.settlers[0]!;
    const valid = parseGame(serializeGame(state));
    expect(valid && restoreSessionState(valid, world)).not.toBeNull();
    for (const patch of [{ home: 4 }, { next: 4 }, { path: [4] }, { progress: settlerDays(world, group.next!) }, { next: null }]) {
      const saved = parseGame(serializeGame({ ...state, settlers: [{ ...group, ...patch }] }));
      expect(saved).not.toBeNull(); // Shape is valid; the world-specific check rejects it.
      expect(restoreSessionState(saved!, world)).toBeNull();
    }
    const water = { ...world, provinces: world.provinces.map(p => p.id === 0 ? { ...p, isLand: false } : p) };
    expect(restoreSessionState(valid!, water)).toBeNull();
    const malformed = { ...state, settlers: [{ ...group, progress: -1 }] };
    expect(parseGame(serializeGame(malformed))).toBeNull();
  });
});
