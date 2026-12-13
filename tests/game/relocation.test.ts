import { describe, expect, it } from 'vitest';
import { OCCUPY_DAYS, type Army } from '../../src/game/armies';
import { stepOccupation } from '../../src/game/occupation';
import { newEconomy, totalPop, type Economy } from '../../src/game/economy';
import { manpower } from '../../src/game/manpower';
import { cancelRelocation, orderRelocation, previewRelocation, relocationPeople, stepRelocations } from '../../src/game/relocation';
import { lostRelocations, orderWorldRelocation, stepWorldRelocations } from '../../src/game/relocationWorld';
import { newScouts } from '../../src/game/scouts';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { stepDay } from '../../src/ui/sessionStep';
import { line } from './saveFixtures';

const world = line(7);
world.biomes = world.biomes.map(b => b.economy ? { ...b, economy: { ...b.economy, travelDays: 5 } } : b);
function start(): Economy {
  const eco = newEconomy(world, [0, 1, 2, 3, 4, 5]);
  return { ...eco, food: 100_000, wood: 30_000, authority: 10_000,
    provinces: eco.provinces.map(p => ({ ...p, pop: p.id === 5 ? 60 : 20, control: p.id === 5 ? 40 : 100 })) };
}
const request = { home: 5, target: 0, requested: 60, fullEvacuation: true, allowOvercrowding: true };
function ordered(eco = start(), tick = 0): Economy {
  const next = orderRelocation(eco, world, request, tick);
  if (typeof next === 'string') throw Error(next);
  return next;
}
const localPop = (eco: Economy, id: number) => eco.provinces.find(p => p.id === id)?.pop;
function advance(eco: Economy, from: number, to: number): Economy {
  for (let tick = from; tick <= to; tick++) {
    const next = stepRelocations(eco, world, tick);
    expect(next.refugees).toEqual([]);
    eco = next.eco;
  }
  return eco;
}
function tribe(id: number, eco: Economy): Tribe {
  return { id, name: String(id), colour: id - 2, eco, settlers: [], kin: false, parent: null,
    attitude: 0, met: true, lastGiftMonth: -99, lastTradeMonth: -99 };
}

describe('civilian relocation', () => {
  it('previews willingness and prepays the exact costs, then conserves people except deterministic deaths', () => {
    const eco = start();
    const before = structuredClone(eco);
    expect(previewRelocation(eco, world, request)).toMatchObject({
      requested: 60, departures: 34, refusals: 26, willingness: 58, route: [4, 3, 2, 1, 0],
      days: 50, food: 13600, wood: 1700, authority: 1600,
    });
    let moving = ordered(eco);
    expect(eco).toEqual(before);
    expect(moving).toMatchObject({ food: 86400, wood: 28300, authority: 8400, nextRelocationId: 2 });
    expect(localPop(moving, 5)).toBe(26);
    expect(localPop(moving, 0)).toBe(20);
    expect(relocationPeople(moving)).toBe(34);
    expect(manpower(moving, [], 1).population).toBe(totalPop(eco));
    expect(moving.relocationGroups?.[0]).toMatchObject({ id: 1, province: 5, next: 4, daysLeft: 10 });
    const halfway = advance(moving, 1, 49);
    expect(localPop(halfway, 0)).toBe(20);
    expect(halfway.relocationGroups?.[0]).toMatchObject({ province: 1, next: 0, daysLeft: 1 });
    moving = advance(halfway, 50, 50);
    expect(moving.relocationGroups).toEqual([]);
    expect(localPop(moving, 0)).toBe(53);
    expect(totalPop(moving)).toBe(totalPop(eco) - 1);
    expect(moving.food).toBe(94400); // 5600 hundredths of prepaid food consumed.
    expect(moving.events.at(-1)).toEqual({ kind: 'relocationArrived', tick: 50, province: 0, people: 33, deaths: 1 });
    expect(advance(ordered(eco), 1, 50)).toEqual(moving);
  });

  it('rejects invalid requests, unsafe shortcuts, overcrowding and any insufficient stock atomically', () => {
    const eco = start();
    expect(previewRelocation(eco, world, { ...request, fullEvacuation: false })).toBe('noPeople');
    expect(previewRelocation(eco, world, { ...request, requested: 1 })).toBe('noPeople');
    expect(previewRelocation(eco, world, { ...request, target: 5 })).toBe('sameProvince');
    expect(previewRelocation(eco, world, request, new Set([3]))).toBe('unreachable');
    const disconnected = { ...eco, provinces: eco.provinces.filter(p => p.id !== 3) };
    expect(previewRelocation(disconnected, world, request)).toBe('unreachable');
    const crowded = { ...eco, provinces: eco.provinces.map(p => p.id === 0 ? { ...p, pop: 10000 } : p) };
    expect(orderRelocation(crowded, world, { ...request, allowOvercrowding: false }, 0)).toBe('overcrowding');
    for (const [stock, amount, error] of [['food', 13599, 'noFood'], ['wood', 1699, 'noWood'], ['authority', 1599, 'noAuthority']] as const) {
      const poor = { ...eco, [stock]: amount };
      const before = structuredClone(poor);
      expect(orderRelocation(poor, world, request, 0)).toBe(error);
      expect(poor).toEqual(before);
    }
    const exact = ordered({ ...eco, food: 13600, wood: 1700, authority: 1600 });
    expect(exact).toMatchObject({ food: 0, wood: 0, authority: 0 });
    let active = ordered(eco);
    expect(orderRelocation(active, world, { ...request, requested: 20 }, 0)).toBe('busy');
    for (const home of [1, 2]) {
      const next = orderRelocation(active, world, { home, target: 0, requested: 5, allowOvercrowding: true }, 0);
      if (typeof next === 'string') throw Error(next);
      active = next;
    }
    expect(active.relocationGroups?.map(g => g.id)).toEqual([1, 2, 3]);
    expect(orderRelocation(active, world, { home: 3, target: 0, requested: 5 }, 0)).toBe('limit');
  });

  it('reroutes from the actual position after a destination is captured, preserving people and elapsed travel', () => {
    const initial = ordered();
    const moving = advance(initial, 1, 20);
    const group = moving.relocationGroups![0]!;
    expect(group).toMatchObject({ province: 3, next: 2, elapsedDays: 20, people: 34 });
    const enemy: Tribe = { ...tribe(2, newEconomy(world, [6])), relation: 'war', warSince: 0 };
    const army: Army = { id: 1, owner: 2, province: 0, warriors: 30, startWarriors: 30, task: 'march',
      target: null, path: [], daysLeft: 0, battle: null, occupyDays: OCCUPY_DAYS - 1 };
    const occupation = stepOccupation({ eco: moving, tribes: [enemy], armies: [army], battles: [],
      owners: Int16Array.of(1, 1, 1, 1, 1, 1, 2), warCheck: (a, b) => a !== b, tick: 20 });
    const captured = occupation.eco;
    expect(captured.provinces.some(p => p.id === 0)).toBe(false);
    expect(captured.relocationGroups).toEqual(moving.relocationGroups);
    const redirected = stepWorldRelocations(captured, occupation.tribes, occupation.armies, occupation.battles, world, 21).eco;
    expect(redirected.relocationGroups?.[0]).toMatchObject({ province: 3, target: 2, next: 2, daysLeft: 9, elapsedDays: 21, people: 34 });
    expect(localPop(redirected, 2)).toBe(localPop(captured, 2));
    expect(redirected.events.at(-1)).toEqual({ kind: 'relocationRedirected', tick: 21, province: 3, target: 2, people: 34 });
    const arrived = advance(redirected, 22, 30);
    expect(localPop(arrived, 2)).toBe(53);
    expect(arrived.relocationGroups).toEqual([]);
    expect(totalPop(arrived)).toBe(totalPop(captured) + 33);
    expect(arrived.events.at(-1)).toMatchObject({ kind: 'relocationArrived', province: 2, people: 33, deaths: 1 });
  });

  it('derives contested land from the actual enemy army before accepting an order', () => {
    const eco = start();
    const enemy = { ...tribe(2, newEconomy(world, [6])), relation: 'war' as const, warSince: 0 };
    const army: Army = { id: 1, owner: 2, province: 3, warriors: 20, startWarriors: 20, task: 'march',
      target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 };
    const state = { eco, tribes: [enemy], armies: [army], battles: [] };
    expect(orderWorldRelocation(state, world, 1, request, 0)).toBe('unreachable');
    expect(eco.relocationGroups).toBeUndefined();
  });

  it('cancels by travelling back and does not refund wood or authority', () => {
    const moving = advance(ordered(), 1, 10);
    const result = cancelRelocation(moving, world, 1);
    if (typeof result === 'string') throw Error(result);
    expect(localPop(result, 5)).toBe(26);
    expect(result.relocationGroups?.[0]).toMatchObject({ province: 4, target: 5, next: 5, daysLeft: 10 });
    const returned = advance(result, 11, 20);
    expect(localPop(returned, 5)).toBe(60);
    expect(returned.wood).toBe(moving.wood);
    expect(returned.authority).toBe(moving.authority);
    expect(returned.events.at(-1)).toMatchObject({ kind: 'relocationArrived', province: 5, people: 34, deaths: 0 });
  });

  it('uses the winter and exhausted-provision attrition rates with integer carry', () => {
    const moving = ordered();
    const group = { ...moving.relocationGroups![0]!, foodRemaining: 0, people: 34, attritionCarry: 950 };
    const next = stepRelocations({ ...moving, relocationGroups: [group] }, world, 275).eco.relocationGroups![0]!;
    expect(next).toMatchObject({ people: 33, attritionCarry: 52, foodRemaining: 0, foodCarry: 10, elapsedDays: 1 });
  });

  it('resolves thirty displaced days into local independent refuge or explicit losses', () => {
    const moving = advance(ordered(), 1, 10);
    const stranded = { ...moving, provinces: moving.provinces.filter(p => p.id === 0) };
    let state: { eco: Economy; tribes: Tribe[] } = { eco: stranded, tribes: [] };
    for (let tick = 11; tick <= 39; tick++) state = stepWorldRelocations(state.eco, state.tribes, [], [], world, tick);
    expect(state.eco.relocationGroups?.[0]).toMatchObject({ province: 4, next: null, displacedDays: 29, elapsedDays: 39 });
    expect(state.tribes).toEqual([]);
    const refuge = stepWorldRelocations(state.eco, state.tribes, [], [], world, 40);
    expect(refuge.eco.relocationGroups).toEqual([]);
    expect(refuge.tribes[0]).toMatchObject({ parent: 1, origin: 4, pactUntil: 24, eco: { capitalId: 4, provinces: [{ id: 4, pop: 33 }] } });
    expect(refuge.eco.events.at(-1)).toMatchObject({ kind: 'relocationRefuge', province: 4, people: 33, deaths: 1 });
    const enemy = tribe(2, newEconomy(world, [4]));
    const blocked = stepWorldRelocations(state.eco, [enemy], [], [], world, 40);
    expect(blocked.tribes).toEqual([enemy]);
    expect(blocked.eco.events.at(-1)).toEqual({ kind: 'relocationLost', tick: 40, province: 4, deaths: 34 });
  });

  it('does not silently delete travelling civilians when their former owner is destroyed', () => {
    const moving = advance(ordered(), 1, 10);
    const former = tribe(2, moving);
    const player = { ...newEconomy(world, [6]), fallenTribes: [{ id: 2, name: 'Former' }] };
    const result = lostRelocations(player, [former], [], [], [], world, 11);
    expect(result.tribes[0]).toMatchObject({ id: 3, parent: 2, origin: 4, eco: { provinces: [{ id: 4, pop: 34 }] } });
    expect(result.eco.events.at(-1)).toMatchObject({ kind: 'relocationRefuge', people: 34, deaths: 0 });
    const occupied = { ...newEconomy(world, [4, 6]), fallenTribes: player.fallenTribes };
    const lost = lostRelocations(occupied, [former], [], [], [], world, 11);
    expect(lost.tribes).toEqual([]);
    expect(lost.eco.events.at(-1)).toMatchObject({ kind: 'relocationLost', deaths: 34 });
  });

  it('advances one actual session day and applies the same daily rules to AI owners', () => {
    const eco = ordered();
    const state = { eco, vis: startVisibility(world, eco.provinces.map(p => p.id)), scouts: newScouts(), settlers: [] };
    const next = stepDay(state, world, 1);
    expect(next.eco.relocationGroups).toEqual(stepRelocations(eco, world, 1).eco.relocationGroups);
    const player = newEconomy(world, []);
    const ai = stepWorldRelocations(player, [tribe(2, eco)], [], [], world, 1);
    expect(ai.eco).toBe(player);
    expect(ai.tribes[0]?.eco.relocationGroups).toEqual(next.eco.relocationGroups);
  });
});
