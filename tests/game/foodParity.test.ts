import { describe, expect, it } from 'vitest';
import { planPeacefulOrders, stepTribes } from '../../src/game/ai';
import { dateOfTick, YEAR_DAYS } from '../../src/game/calendar';
import { foodProjection, newEconomy, stepEconomy, totalPop, type Economy } from '../../src/game/economy';
import { discoverFinds } from '../../src/game/finds';
import { foodOutlook, playerFoodPayments } from '../../src/game/foodOutlook';
import { governanceLoad } from '../../src/game/governance';
import { GOALS } from '../../src/game/goals';
import { ownersArray } from '../../src/game/owners';
import { stepSettlers } from '../../src/game/settlers';
import { pickStartGroup } from '../../src/game/start';
import { hasSafeStartingFood } from '../../src/game/startFood';
import { newResearch } from '../../src/game/tech/state';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { line } from './saveFixtures';

function nation(eco: Economy, id = 2): Tribe {
  return { id, name: String(id), colour: 0, eco, settlers: [], kin: false, parent: null,
    attitude: 0, met: false, lastGiftMonth: -99, relation: 'peace', wars: [], allies: [] };
}

function grid(seed: string): World {
  const size = 8;
  const base = line(size * size);
  return { ...base, params: defaultParams(seed), adjacency: [], edgesOf: base.provinces.map(() => []),
    provinces: base.provinces.map(p => {
      const x = p.id % size, y = Math.floor(p.id / size);
      return { ...p, center: { x, y }, coastal: true,
        biome: (x + y) % 3 === 2 ? 'forest' : 'plains',
        neighbors: [x > 0 ? p.id - 1 : -1, x < size - 1 ? p.id + 1 : -1,
          y > 0 ? p.id - size : -1, y < size - 1 ? p.id + size : -1].filter(id => id >= 0) };
    }) };
}

const start = [0, 1, 8];

/** Separate copies of the same starting economy and map, so one bot cannot starve the other
 * through war, territorial competition or player-only story choices. The human-controlled
 * bot uses actual player economy and settler steps, not an AI owner with a different label.
 */
function runPeacefulBots(world: World) {
  const initial = newEconomy(world, start);
  const known = startVisibility(world, start);
  let player = nation(discoverFinds(initial, world, known, 0), 1);
  let tribes = [nation(discoverFinds(initial, world, known, 0))];
  const emptyPlayer = newEconomy(world, []);
  const emptyVis = new Uint8Array(world.provinces.length);
  const noThreats = new Set<number>();
  const snapshots: { year: number; playerPop: number; aiPop: number; playerLand: number; aiLand: number }[] = [];
  for (let tick = 1; tick <= 25 * YEAR_DAYS; tick++) {
    const monthly = dateOfTick(tick).day === 1;
    let eco = stepEconomy(player.eco, world, tick, true);
    let groups = player.settlers;
    let vis = startVisibility(world, eco.provinces.map(p => p.id));
    if (groups.length) {
      const count = eco.provinces.length;
      const settled = stepSettlers(eco, world, vis, groups, tick);
      eco = settled.eco;
      groups = settled.groups;
      if (eco.provinces.length !== count) {
        vis = startVisibility(world, eco.provinces.map(p => p.id));
        eco = discoverFinds(eco, world, vis, tick);
      }
    }
    player = { ...player, eco, settlers: groups };
    if (monthly) {
      player = planPeacefulOrders(player, world, governanceLoad(eco, world), noThreats, 0,
        ownersArray({ eco, tribes: [], vis }), new Set(groups.map(g => g.target)), noThreats, tick);
    }
    const before = tribes[0]!.eco.provinces.length;
    tribes = stepTribes(tribes, world, emptyPlayer, emptyVis, [], tick);
    // In a real session research integration discovers owned finds for AI; do the same here
    // without introducing a research-strategy difference in the controlled food experiment.
    const ai = tribes.find(t => t.id === 2)!;
    if (ai.eco.provinces.length !== before) {
      const nextVis = startVisibility(world, ai.eco.provinces.map(p => p.id));
      tribes = tribes.map(t => t.id === 2 ? { ...t, eco: discoverFinds(t.eco, world, nextVis, tick) } : t);
    }
    if (tick === 10 * YEAR_DAYS || tick === 25 * YEAR_DAYS) {
      const opponent = tribes.find(t => t.id === 2)!.eco;
      snapshots.push({ year: tick / YEAR_DAYS, playerPop: totalPop(player.eco), aiPop: totalPop(opponent),
        playerLand: player.eco.provinces.length, aiLand: opponent.provinces.length });
    }
  }
  return snapshots;
}

describe('food and growth parity', () => {
  it('uses the same food, disease, winter fuel, military demand and growth rules for the two owner modes', () => {
    const world = grid('parity-winter');
    const base = newEconomy(world, start);
    const eco: Economy = { ...base, goalsDone: GOALS.map(g => g.id), food: 12_000, wood: 0,
      research: { ...newResearch(), completed: { S02: 1, S03: 2, S04: 3 } },
      provinces: base.provinces.map(p => ({ ...p, way: 'fields',
        slots: [{ building: 'granary', monthsLeft: 0 }, { building: 'farm', monthsLeft: 0 }] })),
      musterOrders: [{ id: 1, province: 0, requested: 10, gathered: 5, gatherCarry: 0,
        trainingDaysLeft: 20, phase: 'gathering', paidWood: 1000 }],
    };
    const player = stepEconomy(eco, world, 275, true, 20);
    const ai = stepEconomy(eco, world, 275, false, 20);
    expect(player.famineStreak).toBeGreaterThan(0);
    expect(player).toEqual({ ...ai, events: player.events });
    expect(player.events.some(e => e.kind === 'famine')).toBe(true);
    expect(ai.events).toEqual([]);
  });

  it.each(['parity-1', 'parity-2'])('keeps player and AI growth within a factor of two under the same peaceful policy (%s)', seed => {
    const snapshots = runPeacefulBots(grid(seed));
    expect(snapshots).toHaveLength(2);
    for (const s of snapshots) {
      const msg = JSON.stringify(s);
      expect(Math.min(s.playerPop, s.aiPop), msg).toBeGreaterThan(160);
      expect(Math.min(s.playerLand, s.aiLand), msg).toBeGreaterThanOrEqual(3);
      expect(Math.max(s.playerPop, s.aiPop), msg).toBeLessThanOrEqual(2 * Math.min(s.playerPop, s.aiPop));
      expect(Math.max(s.playerLand, s.aiLand), msg).toBeLessThanOrEqual(2 * Math.min(s.playerLand, s.aiLand));
    }
    expect(Math.min(snapshots[1]!.playerPop, snapshots[1]!.aiPop)).toBeGreaterThan(320);
    expect(Math.min(snapshots[1]!.playerLand, snapshots[1]!.aiLand)).toBeGreaterThan(3);
  });

  it('chooses a food-safe player start instead of an overcrowded but geographically eligible one', () => {
    const base = line(6);
    const world = { ...base, adjacency: [], edgesOf: base.provinces.map(() => []),
      provinces: base.provinces.map(p => ({ ...p, biome: p.id < 3 ? 'taiga' : 'plains',
        coastal: false, neighbors: p.neighbors.filter(id => (id < 3) === (p.id < 3)) })) };
    expect(hasSafeStartingFood(newEconomy(world, [0, 1, 2]), world)).toBe(false);
    expect(hasSafeStartingFood(newEconomy(world, [3, 4, 5]), world)).toBe(true);
    for (let i = 0; i < 12; i++) {
      const seeded = { ...world, params: defaultParams('food-start-' + i) };
      const group = pickStartGroup(seeded);
      expect([...group].sort((a, b) => a - b)).toEqual([3, 4, 5]);
      expect(pickStartGroup(seeded)).toEqual(group);
    }
  });
});

describe('winter stock and known food payments', () => {
  it('includes the last payment, ignores expected receipts, and does not change neutral projections', () => {
    const world = grid('payments');
    const eco = newEconomy(world, start);
    const tribes = [
      { ...nation(eco, 2), tribute: { payer: 'player' as const, food: 1000, until: 2 } },
      { ...nation(eco, 3), tribute: { payer: 'player' as const, food: 500, until: 1 } },
      { ...nation(eco, 4), tribute: { payer: 'tribe' as const, food: 9999, until: 10 } },
    ];
    const payments = playerFoodPayments(tribes, 0);
    expect(payments).toEqual([1500, 1000, ...Array.from({ length: 10 }, () => 0)]);
    expect(playerFoodPayments(tribes, 1)).toEqual([1000, ...Array.from({ length: 11 }, () => 0)]);
    expect(playerFoodPayments(tribes, 2)).toBeUndefined();
    const neutral = foodProjection(eco, world, 0, 1)[0]!;
    expect(foodProjection(eco, world, 0, 1, 0, payments)).toEqual([neutral - 1500]);
    expect(foodProjection(eco, world, 0, 1, 0, [0])).toEqual([neutral]);
    expect(foodProjection(eco, world, 0, 12, 0, [1_000_000])).toEqual([0]);
  });

  it('takes the minimum of the actual winter entries, not the annual minimum or an invented future value', () => {
    const world = grid('winter-min');
    const eco = { ...newEconomy(world, start), food: 140_000 };
    const path = foodProjection(eco, world, 245);
    // November is tick 245: December, January, February are the next three entries.
    expect(path.length).toBeGreaterThanOrEqual(3);
    const winter = path.slice(0, 3);
    const minimum = Math.min(...winter);
    expect(foodOutlook(eco, world, 245).winterMinimum).toEqual({
      stock: Math.max(0, minimum), month: [12, 1, 2][winter.indexOf(minimum)],
    });
    const empty = { ...eco, food: 0, provinces: eco.provinces.map(p => ({ ...p, way: null })) };
    expect(foodOutlook(empty, world, 0).winterMinimum).toBeNull();
    expect(foodOutlook(empty, world, 245).winterMinimum).toEqual({ stock: 0, month: 12 });
  });
});
