import { describe, expect, it } from 'vitest';
import { constructionCrews, queueBuilding, moveConstruction, stepConstruction } from '../../src/game/construction';
import { newEconomy } from '../../src/game/economy';
import { newResearch } from '../../src/game/tech/state';
import { MARK_BUILD_READY, MARK_BUILD_WAIT, MARK_BUILD_BLOCKED, MARK_BUILD_SELECTED } from '../../src/render/provinceState';
import { BUILD_CATEGORIES, constructionMarks, constructionModel, sortBuildCandidates, type BuildState } from '../../src/ui/constructionModel';
import { line } from '../game/saveFixtures';
import { applyBuildCommand } from '../../src/ui/sessionBuild';
import { candidateStatus } from '../../src/ui/constructionElements';
import { crewGrowth, crewGrowthText, slotGrowth, slotGrowthText } from '../../src/ui/constructionLimits';
import { expandSlots } from '../../src/game/buildings';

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
    expect(m.rows[0]?.gain).toEqual({ kind: 'storage', value: 20_000, materialStorage: 20_000, spoilageSaved: 800 });
    expect(constructionMarks(4, m.rows, 0)).toEqual(Uint8Array.of(MARK_BUILD_READY + MARK_BUILD_SELECTED, MARK_BUILD_BLOCKED, 0, 0));
    const shortage = constructionModel({ ...state, eco: { ...state.eco, wood: 0 } }, 'granary');
    expect(shortage.rows[0]?.error).toBe('noWood');
    expect(constructionMarks(4, shortage.rows)[0]).toBe(MARK_BUILD_WAIT);
    const poor = constructionModel({ ...state, eco: { ...state.eco, food: 0 } }, 'granary');
    expect(poor.rows[0]?.gain.spoilageSaved).toBeLessThan(800);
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

  it('applies live commands without a clock and rejects a stale reserved slot', () => {
    let state = setup();
    const order = applyBuildCommand(state, { kind: 'place', province: 0, slot: 0, building: 'granary' });
    if (typeof order === 'string') throw new Error(order);
    state = { ...state, eco: order };
    expect(applyBuildCommand(state, { kind: 'place', province: 0, slot: 0, building: 'farm' })).toBeTypeOf('string');
    state = place(state, 1, 0, 'farm');
    const paused = applyBuildCommand(state, { kind: 'move', id: 2, index: 0 });
    if (typeof paused === 'string') throw new Error(paused);
    expect(paused.constructionQueue?.map(o => [o.id, o.doneDays])).toEqual([[2, 0], [1, 0]]);
    const running = stepConstruction(paused, 1);
    const reordered = applyBuildCommand({ ...state, eco: running }, { kind: 'move', id: 1, index: 0 });
    if (typeof reordered === 'string') throw new Error(reordered);
    expect(reordered.constructionQueue?.map(o => [o.id, o.doneDays])).toEqual([[1, 1], [2, 1]]);
    const cancelled = applyBuildCommand({ ...state, eco: reordered }, { kind: 'cancel', id: 2 });
    if (typeof cancelled === 'string') throw new Error(cancelled);
    expect(cancelled.provinces[1]?.slots[0]).toBeNull();
    expect(cancelled.wood - reordered.wood).toBe(3920);
    expect(applyBuildCommand({ ...state, eco: cancelled }, { kind: 'cancel', id: 2 })).toBeTypeOf('string');
  });

  it('explains the existing crew thresholds and excludes low control, tiny settlements and enemy presence', () => {
    const state = setup();
    const [a, b] = state.eco.provinces;
    const eco = { ...state.eco, provinces: [{ ...a!, pop: 90 }, { ...b!, pop: 70 }] };
    expect(constructionModel({ ...state, eco }, 'farm').crewGrowth).toEqual({ population: 160, target: 240, missing: 80 });
    expect(crewGrowthText(crewGrowth(eco, new Set()))).toBe('Следующая бригада: 160 из 240 жителей (ещё 80).');
    for (const [pop, crews, target] of [[239, 1, 240], [240, 2, 360], [359, 2, 360], [360, 3, 480], [479, 3, 480], [480, 4, null]] as const) {
      const current = { ...eco, provinces: [{ ...a!, pop }] };
      expect(constructionCrews(current)).toBe(crews);
      expect(crewGrowth(current, new Set())).toEqual({ population: pop, target, missing: target === null ? 0 : target - pop });
    }
    const blocked = { ...eco, provinces: [{ ...a!, pop: 300, control: 69 }, { ...b!, pop: 240 }] };
    expect(crewGrowth(blocked, new Set())).toEqual({ population: 240, target: 360, missing: 120 });
    expect(crewGrowth(blocked, new Set([b!.id]))).toEqual({ population: 0, target: 240, missing: 240 });
    expect(crewGrowth({ ...eco, provinces: [{ ...a!, pop: 14 }, { ...b!, pop: 239 }] }, new Set())).toEqual({ population: 239, target: 240, missing: 1 });
    expect(crewGrowthText(crewGrowth({ ...eco, provinces: [{ ...a!, pop: 480 }] }, new Set()))).toBe('Все 4 бригады доступны.');
  });

  it('explains full slots at each town tier, monthly expansion and permanent slots after population loss', () => {
    const state = setup();
    const p = state.eco.provinces[0]!;
    const cells = state.world.provinces[p.id]!.cellCount;
    const full = { ...p, pop: 59, slots: Array.from({ length: 3 }, () => ({ building: 'farm' as const, monthsLeft: 0 })) };
    const eco = { ...state.eco, provinces: [full, ...state.eco.provinces.slice(1)] };
    const candidate = constructionModel({ ...state, eco }, 'granary').rows.find(r => r.id === p.id)!;
    expect(candidate.error).toBe('badSlot');
    expect(candidate.growth).toEqual({ base: 3, max: 5, pending: 0, nextPopulation: 60, reserved: false });
    expect(candidateStatus(candidate)).toBe('Нет свободного места · Ещё место при 60 жителях.');
    expect(slotGrowthText(slotGrowth(cells, { ...full, pop: 60 }))).toBe('Новое место откроется при следующем месячном обновлении.');
    const expanded = expandSlots(full.slots, cells, 60);
    expect(expanded).toHaveLength(4);
    expect(slotGrowth(cells, { pop: 60, slots: expanded }).nextPopulation).toBe(150);
    expect(slotGrowth(cells, { pop: 20, slots: expanded }).nextPopulation).toBe(150);
    const largest = expandSlots(expanded, cells, 150);
    expect(largest).toHaveLength(5);
    expect(slotGrowthText(slotGrowth(cells, { pop: 20, slots: largest }))).toBe('Предел мест на этой земле: 5.');
    expect(slotGrowth(cells, { pop: 59, slots: [{ building: 'granary', monthsLeft: 1 }] }).reserved).toBe(true);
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
