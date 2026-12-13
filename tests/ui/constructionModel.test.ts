import { describe, expect, it } from 'vitest';
import { queueBuilding, moveConstruction, stepConstruction } from '../../src/game/construction';
import { newEconomy } from '../../src/game/economy';
import { newResearch } from '../../src/game/tech/state';
import { MARK_BUILD_READY, MARK_BUILD_WAIT, MARK_BUILD_BLOCKED } from '../../src/render/provinceState';
import { BUILD_CATEGORIES, constructionMarks, constructionModel, sortBuildCandidates, type BuildState } from '../../src/ui/constructionModel';
import { line } from '../game/saveFixtures';

function setup(): BuildState {
  const world = line(4);
  const eco = newEconomy(world, [0, 1]);
  return { world, eco: { ...eco, wood: 30_000, stone: 5000,
    provinces: eco.provinces.map(p => ({ ...p, pop: 120 })) }, armies: [], tribes: [] };
}
function place(state: BuildState, province: number, slot: number, building: 'farm' | 'granary'): BuildState {
  const eco = queueBuilding(state.eco, state.world, province, slot, building);
  if (typeof eco === 'string') throw new Error(eco);
  return { ...state, eco };
}

describe('construction window model', () => {
  it('includes granary in the catalogue and uses the same candidate status for map and list', () => {
    const state = setup();
    expect(BUILD_CATEGORIES.flatMap(c => [...c.buildings] as string[])).toContain('granary');
    state.eco.provinces[1]!.slots.fill({ building: 'farm', monthsLeft: 0 });
    const m = constructionModel(state, 'granary');
    expect(m.catalog.find(c => c.id === 'granary')).toMatchObject({ days: 90, price: { wood: 5000, stone: 0 } });
    expect(m.rows.map(r => [r.id, r.status, r.error])).toEqual([[0, 'ready', null], [1, 'blocked', 'badSlot']]);
    expect(constructionMarks(4, m.rows)).toEqual(Uint8Array.of(MARK_BUILD_READY, MARK_BUILD_BLOCKED, 0, 0));
    expect(sortBuildCandidates(m.rows, 'population').map(p => p.id)).toEqual([0, 1]);
    expect(m.rows[0]?.gain).toEqual({ kind: 'storage', value: 20_000 });
    const shortage = constructionModel({ ...state, eco: { ...state.eco, wood: 0 } }, 'granary');
    expect(shortage.rows[0]?.error).toBe('noWood');
    expect(constructionMarks(4, shortage.rows)[0]).toBe(MARK_BUILD_WAIT);
  });

  it('shows actual progress, remaining days and current priority without advancing time on reorder', () => {
    let state = place(setup(), 0, 0, 'farm');
    state = place(state, 0, 1, 'granary');
    state = place(state, 1, 0, 'farm');
    const before = constructionModel(state, 'granary');
    expect(before.queue.map(o => [o.active, o.timing?.finish])).toEqual([[true, 60], [false, 150], [true, 60]]);
    state = { ...state, eco: stepConstruction(state.eco, 1) };
    state = { ...state, eco: moveConstruction(state.eco, 2, 0) };
    const after = constructionModel(state, 'granary');
    expect(after.queue.map(o => [o.id, o.active, o.doneDays])).toEqual([[2, true, 0], [1, false, 1], [3, true, 1]]);
    expect(after.queue[1]?.refund?.wood).toBe(3920);
    expect(after.queue[1]?.timing?.finish).toBe(149);
    const next = stepConstruction(state.eco, 2);
    expect(next.constructionQueue?.map(o => o.doneDays)).toEqual([1, 1, 2]);
  });

  it('uses research prices and shows temporary control and population blockers', () => {
    const state = setup();
    state.eco = { ...state.eco, research: { ...newResearch(), completed: { B02: 1 } },
      provinces: state.eco.provinces.map((p, i) => i === 0 ? { ...p, control: 40 } : { ...p, pop: 14 }) };
    const model = constructionModel(state, 'farm');
    expect(model.price.wood).toBe(3800);
    expect(model.rows.map(p => [p.blocker, p.status, p.timing])).toEqual([
      ['control', 'waiting', null], ['population', 'waiting', null],
    ]);
    expect(model.rows.every(p => p.error === null)).toBe(true);
    expect(constructionMarks(4, model.rows)).toEqual(Uint8Array.of(MARK_BUILD_WAIT, MARK_BUILD_WAIT, 0, 0));
  });
});
