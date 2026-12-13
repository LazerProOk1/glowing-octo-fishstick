import { describe, expect, it } from 'vitest';
import { newEconomy } from '../../src/game/economy';
import { orderRelocation, stepRelocations } from '../../src/game/relocation';
import { parseGame, serializeGame, validSaveNeighboursForWorld, type GameSnapshot } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { startVisibility } from '../../src/game/visibility';
import { line } from './saveFixtures';

const world = line(4);
function snapshot(): GameSnapshot {
  const eco = { ...newEconomy(world, [0, 1, 2]), authority: 5000 };
  const ordered = orderRelocation(eco, world, { home: 0, target: 2, requested: 20, allowOvercrowding: true }, 0);
  if (typeof ordered === 'string') throw Error(ordered);
  return { worldKey: 'relocation-save', clock: { tick: 1, speed: 2 }, eco: stepRelocations(ordered, world, 1).eco,
    vis: startVisibility(world, [0, 1, 2]), scouts: newScouts(), settlers: [], tribes: [] };
}
describe('relocation persistence', () => {
  it('round-trips an active group and its next ID, and continues the same journey', () => {
    const state = snapshot();
    const saved = parseGame(serializeGame(state))!;
    expect(saved.eco.relocationGroups).toEqual(state.eco.relocationGroups);
    expect(saved.eco.nextRelocationId).toBe(2);
    expect(validSaveNeighboursForWorld(saved, world)).toBe(true);
    expect(stepRelocations(saved.eco, world, 2)).toEqual(stepRelocations(state.eco, world, 2));
    const captured = { ...state, eco: { ...state.eco, provinces: state.eco.provinces.filter(p => p.id !== 2) } };
    expect(validSaveNeighboursForWorld(parseGame(serializeGame(captured))!, world)).toBe(true);
  });

  it('round-trips an AI group through the same optional fields', () => {
    const state = snapshot();
    const nation = { id: 2, name: 'AI', colour: 0, eco: state.eco, settlers: [], kin: false, parent: null,
      met: false, attitude: 0, lastGiftMonth: -99 };
    const player = newEconomy(world, [3]);
    const saved = parseGame(serializeGame({ ...state, eco: player, tribes: [nation] }))!;
    expect(saved.tribes?.[0]?.eco.relocationGroups).toEqual(nation.eco.relocationGroups);
    expect(validSaveNeighboursForWorld(saved, world)).toBe(true);
    expect(saved.eco.relocationGroups).toBeUndefined();
  });

  it('does not materialize optional fields when loading a legacy empty state', () => {
    const state = snapshot();
    const raw = JSON.parse(serializeGame(state)) as { eco: Record<string, unknown> };
    delete raw.eco.relocationGroups;
    delete raw.eco.nextRelocationId;
    const saved = parseGame(JSON.stringify(raw))!;
    expect(Object.hasOwn(saved.eco, 'relocationGroups')).toBe(false);
    expect(Object.hasOwn(saved.eco, 'nextRelocationId')).toBe(false);
  });

  it('rejects bad counters, ids, duplicate homes and impossible group sizes', () => {
    const state = snapshot();
    const original = JSON.parse(serializeGame(state)) as { eco: { relocationGroups: Record<string, unknown>[]; nextRelocationId: number } };
    for (const patch of [{ people: 0 }, { initialPeople: 1 }, { id: 0 }, { foodCarry: 30 },
      { attritionCarry: 1000 }, { foodRemaining: -1 }, { daysLeft: 0 }, { displacedDays: 30 }, { path: [1, 2] }]) {
      const copy = structuredClone(original);
      Object.assign(copy.eco.relocationGroups[0]!, patch);
      expect(parseGame(JSON.stringify(copy))).toBeNull();
    }
    const duplicate = structuredClone(original);
    duplicate.eco.relocationGroups.push({ ...duplicate.eco.relocationGroups[0]!, id: 2 });
    duplicate.eco.nextRelocationId = 3;
    expect(parseGame(JSON.stringify(duplicate))).toBeNull();
    const stale = structuredClone(original);
    stale.eco.nextRelocationId = 1;
    expect(parseGame(JSON.stringify(stale))).toBeNull();
    const nonAdjacent = structuredClone(original);
    Object.assign(nonAdjacent.eco.relocationGroups[0]!, { next: 2, path: [] });
    const parsed = parseGame(JSON.stringify(nonAdjacent));
    expect(parsed).not.toBeNull();
    expect(validSaveNeighboursForWorld(parsed!, world)).toBe(false);
  });
});
