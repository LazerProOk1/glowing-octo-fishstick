import { describe, expect, it } from 'vitest';
import { stepTribes } from '../../src/game/ai';
import { planConstruction } from '../../src/game/aiConstruction';
import { conquestPolicy, recoverTerritory, recoveryNeeded } from '../../src/game/aiRecovery';
import { stepArmyAi } from '../../src/game/armyAi';
import type { Army } from '../../src/game/armies';
import { constructionCrews, queueBuilding } from '../../src/game/construction';
import { newEconomy, type Economy } from '../../src/game/economy';
import { governance, strengthenControl } from '../../src/game/governance';
import { orderWorldRelocation } from '../../src/game/relocationWorld';
import { newScouts } from '../../src/game/scouts';
import { settlerDays, stepTribeSettlers, type Settlers } from '../../src/game/settlers';
import { stepDay, type DayState } from '../../src/ui/sessionStep';
import { newResearch } from '../../src/game/tech/state';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { line } from './saveFixtures';

function nation(eco: Economy, id = 2): Tribe {
  return { id, name: String(id), colour: id - 2, eco, settlers: [], kin: false, parent: null,
    attitude: 0, met: true, lastGiftMonth: -99, relation: 'peace', wars: [], allies: [], warEnds: {} };
}
const army = (province: number, owner = 2): Army => ({
  id: owner, owner, province, warriors: 12, startWarriors: 12, task: 'defend',
  target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
});

describe('AI recovery and shared commands', () => {
  it('releases unsustainable enclaves before secession and avoids repeated capture and loss in a three-year bot run', () => {
    const world = line(12);
    const player = newEconomy(world, [11]);
    const initial = newEconomy(world, [0, 1, 2, 8, 9]);
    const eco = { ...initial, authority: 5000, food: 100_000,
      provinces: initial.provinces.map(p => p.id >= 8 ? { ...p, control: 35, lowControlMonths: 0 } : p) };
    expect(governance(eco, world).overload).toBe(6);
    let state: DayState = { eco: player, tribes: [nation(eco)], armies: [], battles: [],
      scouts: newScouts(), settlers: [], vis: startVisibility(world, [11]) };
    const ownership = new Map<number, boolean[]>([[8, [true]], [9, [true]]]);
    const released = new Set<number>();
    for (let tick = 1; tick <= 3 * 365; tick++) {
      state = stepDay(state, world, tick);
      const parent = state.tribes?.find(t => t.id === 2);
      expect(parent).toBeDefined();
      for (const e of parent!.eco.events) if (e.kind === 'provinceReleased') released.add(e.province);
      // Track real ownership every day, including captures between monthly decisions.
      for (const [id, history] of ownership) {
        const owned = parent!.eco.provinces.some(p => p.id === id);
        if (history.at(-1) !== owned) history.push(owned);
      }
      if (tick === 31) {
        const child = state.tribes?.find(t => t.parent === 2 && t.origin === 9);
        expect(child?.releasePactUntil).toBe(parent!.eco.monthsRun + 24);
        expect(released.has(9)).toBe(true);
      }
      if (tick === 61) expect(released.has(8)).toBe(true);
    }
    const parent = state.tribes!.find(t => t.id === 2)!;
    expect([...released].sort((a, b) => a - b)).toEqual(expect.arrayContaining([8, 9]));
    expect(governance(parent.eco, world).overload).toBeLessThan(6);
    for (const history of ownership.values()) {
      // A later sustainable reconquest is allowed, but a second loss is a collapse cycle.
      expect(history.slice(0, 2)).toEqual([true, false]);
      expect(history.length).toBeLessThanOrEqual(3);
    }
    expect(parent.eco.provinces.some(p => p.id === 0)).toBe(true);
  });

  it('strengthens a recoverable settlement with exactly the player command', () => {
    const world = line(8);
    const player = newEconomy(world, [7]);
    const base = newEconomy(world, [0, 1, 2]);
    const eco = { ...base, authority: 5000, food: 100_000,
      provinces: base.provinces.map(p => p.id === 2 ? { ...p, control: 50 } : p) };
    const tribe = nation(eco);
    const state = { eco: player, tribes: [tribe], armies: [], battles: [], settlers: [] };
    const result = recoverTerritory(state, tribe, world, governance(eco, world), 31, new Set());
    expect(result?.[0]?.eco).toEqual(strengthenControl(eco, world, 2, 31));
    expect(result?.[0]?.eco.authority).toBe(4200);
    expect(result?.[0]?.eco.food).toBe(98_000);
  });

  it('consolidates a small connected village instead of founding a nonviable breakaway tribe', () => {
    const world = line(8);
    const player = newEconomy(world, [7]);
    const base = newEconomy(world, [0, 1, 2, 3, 4]);
    const eco = { ...base, food: 100_000, authority: 5000,
      provinces: base.provinces.map(p => ({ ...p, pop: 12, control: p.id === 4 ? 35 : 100 })) };
    const plan = governance(eco, world);
    expect(plan).toMatchObject({ capacity: 5, burden: 7, overload: 2 });
    const tribe = nation(eco);
    const state = { eco: player, tribes: [tribe], armies: [], battles: [], settlers: [] };
    const result = recoverTerritory(state, tribe, world, plan, 31, new Set());
    expect(result).toHaveLength(1);
    expect(result?.[0]?.eco).toEqual(strengthenControl(eco, world, 4, 31));
    expect(result?.[0]?.eco.provinces.map(p => p.id)).toEqual([0, 1, 2, 3, 4]);
  });

  it('lets a small independent nation save settler wood and expand using the shared minimum population', () => {
    const world = line(8);
    const player = newEconomy(world, [7]);
    const base = newEconomy(world, [0]);
    const eco = { ...base, food: 30_000, authority: 3500, wood: 3000,
      provinces: base.provinces.map(p => ({ ...p, pop: 31 })) };
    const tribe = { ...nation(eco), kin: true, parent: 3, origin: 0 };
    const next = stepTribes([tribe], world, player, startVisibility(world, [7]), [], 31);
    expect(next).toHaveLength(1);
    expect(next[0]?.settlers).toMatchObject([{ home: 0, target: 1 }]);
    expect(next[0]?.eco.constructionQueue ?? []).toEqual([]);
    expect(next[0]?.eco.provinces[0]?.pop).toBeGreaterThanOrEqual(15);
  });

  it('does not lock a tiny independent village into a construction order it cannot advance', () => {
    const world = line(4);
    const base = newEconomy(world, [0]);
    const eco = { ...base, wood: 10_000, provinces: base.provinces.map(p => ({ ...p, pop: 9 })) };
    expect(planConstruction(eco, world, governance(eco, world), new Set(), 31, 0)).toBe(eco);
  });

  it('does not allocate arrival snapshots while an AI settler is still travelling', () => {
    const world = line(4);
    const eco = newEconomy(world, [0]);
    const group = { home: 0, province: 0, next: 1, progress: 0, path: [], target: 1 };
    let reads = 0;
    const vis = () => { reads++; return startVisibility(world, [0]); };
    const owners = () => { reads++; return Int16Array.of(2, 0, 0, 0); };
    const days = settlerDays(world, 1);
    let groups: Settlers[] = [group];
    for (let tick = 1; tick < days; tick++) {
      const result = stepTribeSettlers(eco, world, vis, groups, tick, owners);
      expect(result.eco).toBe(eco);
      expect(reads).toBe(0);
      groups = result.groups;
    }
    const arrived = stepTribeSettlers(eco, world, vis, groups, days, owners);
    expect(reads).toBe(2);
    expect(arrived.groups).toEqual([]);
    expect(arrived.eco.provinces.map(p => p.id)).toEqual([0, 1]);
  });

  it('orders a safe evacuation no more often than every third month and pays exactly the shared costs', () => {
    const world = line(12);
    const player = newEconomy(world, [11]);
    const base = newEconomy(world, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const eco = { ...base, monthsRun: 3, authority: 10_000, food: 120_000, wood: 30_000,
      provinces: base.provinces.map(p => ({ ...p, pop: p.id === 8 ? 60 : 20, control: p.id === 8 ? 35 : 100 })) };
    const tribe = nation(eco);
    const state = { eco: player, tribes: [tribe], armies: [], battles: [], settlers: [] };
    const result = recoverTerritory(state, tribe, world, governance(eco, world), 90, new Set());
    const expected = orderWorldRelocation(state, world, 2, { home: 8, target: 0, requested: 45 }, 90);
    if (typeof expected === 'string') throw Error(expected);
    expect(result).toEqual(expected.tribes);
    expect(result?.[0]?.eco.relocationGroups).toHaveLength(1);
    const moved = result![0]!;
    expect(recoverTerritory({ ...state, tribes: [moved] }, moved, world, governance(moved.eco, world), 91, new Set())).toBeNull();
  });

  it('keeps construction within crew plus two waiting orders and uses actual researched prices', () => {
    const world = line(10);
    world.biomes = world.biomes.map(b => b.economy ? { ...b, economy: { ...b.economy, food: 1 } } : b);
    const base = newEconomy(world, [0, 1, 2, 3, 4, 5]);
    const eco = { ...base, food: 0, wood: 30_000, stone: 10_000,
      research: { ...newResearch(), completed: { B02: 1 } } };
    let next = planConstruction(eco, world, governance(eco, world), new Set(), 31, 0);
    expect(next.constructionQueue?.[0]?.building).toBe('farm');
    expect(next).toEqual(queueBuilding(eco, world, 0, 0, 'farm'));
    for (let i = 0; i < 10; i++) next = planConstruction(next, world, governance(next, world), new Set(), 31, 0);
    expect(next.constructionQueue!.length).toBeLessThanOrEqual(constructionCrews(next) + 2);
    expect(next.constructionQueue!.every(o => o.paidWood === 3800)).toBe(true);
  });

  it('reserves the same conquest only once and limits distinct targets cumulatively', () => {
    const world = line(12);
    const base = newEconomy(world, [0, 1, 2]);
    // Capacity 7, burden 3, maximum planned burden 8 (125% rounded down).
    const policy = conquestPolicy(base, world);
    expect(policy.reserve(3)).toBe(true); // connected: +2
    expect(policy.reserve(3)).toBe(true); // same destination, no duplicate reservation
    expect(policy.allows(5)).toBe(true); // disconnected: +5, alone fits
    expect(policy.reserve(5)).toBe(false); // jointly exceeds capacity
  });

  it('declines further offensive orders during overload but can defend its own land', () => {
    const world = line(12);
    const player = newEconomy(world, [3, 4]);
    const base = newEconomy(world, [0, 1, 2, 8, 9]);
    const eco = { ...base, provinces: base.provinces.map(p => p.id >= 8 ? { ...p, control: 30 } : p) };
    const policy = conquestPolicy(eco, world);
    expect(recoveryNeeded(eco, governance(eco, world))).toBe(true);
    expect(policy.allows(2)).toBe(true);
    expect(policy.allows(3)).toBe(false);
    const tribe = { ...nation(eco), relation: 'war' as const };
    const defended = stepArmyAi({ eco: player, tribes: [tribe], armies: [army(2)], world });
    expect(defended.armies.find(a => a.owner === 2)).toMatchObject({ task: 'defend', target: null });
    const invaded = stepArmyAi({ eco: player, tribes: [tribe], armies: [army(1), { ...army(2, 1), warriors: 5 }], world });
    expect(invaded.armies.find(a => a.owner === 2)).toMatchObject({ task: 'defend', target: 2 });
  });
});
