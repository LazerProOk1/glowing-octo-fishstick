import { describe, expect, it } from 'vitest';
import { stepTribes } from '../../src/game/ai';
import { planConstruction } from '../../src/game/aiConstruction';
import { conquestPolicy, recoverTerritory, recoveryNeeded } from '../../src/game/aiRecovery';
import { stepArmyAi } from '../../src/game/armyAi';
import type { Army } from '../../src/game/armies';
import { dateOfTick } from '../../src/game/calendar';
import { constructionCrews, queueBuilding } from '../../src/game/construction';
import { newEconomy, type Economy } from '../../src/game/economy';
import { governance, strengthenControl } from '../../src/game/governance';
import { orderWorldRelocation } from '../../src/game/relocationWorld';
import { stepRelations } from '../../src/game/raids';
import { stepSecession } from '../../src/game/secession';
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
  it('releases an unsustainable enclave before secession and does not recapture it in a three-year bot run', () => {
    const world = line(12);
    const player = newEconomy(world, [11]);
    const initial = newEconomy(world, [0, 1, 2, 8, 9]);
    const eco = { ...initial, authority: 5000, food: 100_000,
      provinces: initial.provinces.map(p => p.id >= 8 ? { ...p, control: 18, lowControlMonths: 2 } : p) };
    expect(governance(eco, world).overload).toBe(6);
    let tribes = [nation(eco)];
    let armies: Army[] = [];
    let playerEco = player;
    const vis = startVisibility(world, [11]);
    let firstRelease = false;
    const ownership = new Map<number, number[]>([[8, [2]], [9, [2]]]);
    for (let tick = 1; tick <= 3 * 365; tick++) {
      tribes = stepTribes(tribes, world, playerEco, vis, [], tick, armies);
      if (dateOfTick(tick).day !== 1) continue;
      const before = tribes.find(t => t.id === 2)!;
      if (tick === 31) {
        expect(before.eco.events.some(e => e.kind === 'provinceReleased')).toBe(true);
        firstRelease = true;
      }
      ({ eco: playerEco, tribes } = stepSecession(playerEco, tribes, world, tick, armies));
      // Exercise real diplomacy and army planning, including the release pact.
      playerEco = { ...playerEco, monthsRun: before.eco.monthsRun };
      ({ eco: playerEco, tribes } = stepRelations({ eco: playerEco, tribes, armies, tick }, world));
      ({ tribes, armies } = stepArmyAi({ eco: playerEco, tribes, armies, world, tick }));
      for (const [id, history] of ownership) {
        const owner = tribes.find(t => t.eco.provinces.some(p => p.id === id))?.id ?? 0;
        if (history.at(-1) !== owner) history.push(owner);
      }
    }
    const parent = tribes.find(t => t.id === 2)!;
    expect(firstRelease).toBe(true);
    expect(parent.eco.events.some(e => e.kind === 'provinceReleased')).toBe(true);
    expect(governance(parent.eco, world).overload).toBeLessThan(6);
    for (const history of ownership.values()) {
      expect(history.slice(1)).not.toContain(2);
      expect(history.length).toBeGreaterThan(1);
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

  it('declines further offensive orders during overload but can defend its own land', () => {
    const world = line(12);
    const player = newEconomy(world, [3, 4]);
    const base = newEconomy(world, [0, 1, 2, 8, 9]);
    const eco = { ...base, provinces: base.provinces.map(p => p.id >= 8 ? { ...p, control: 30 } : p) };
    const policy = conquestPolicy(eco, world);
    expect(recoveryNeeded(eco, governance(eco, world))).toBe(true);
    expect(policy(2)).toBe(true);
    expect(policy(3)).toBe(false);
    const tribe = { ...nation(eco), relation: 'war' as const };
    const defended = stepArmyAi({ eco: player, tribes: [tribe], armies: [army(2)], world });
    expect(defended.armies.find(a => a.owner === 2)).toMatchObject({ task: 'defend', target: null });
    const invaded = stepArmyAi({ eco: player, tribes: [tribe], armies: [army(1), { ...army(2, 1), warriors: 5 }], world });
    expect(invaded.armies.find(a => a.owner === 2)).toMatchObject({ task: 'defend', target: 2 });
  });
});
