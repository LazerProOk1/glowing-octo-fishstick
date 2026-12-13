import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { stepTribes } from '../../src/game/ai';
import type { Army } from '../../src/game/armies';
import { newEconomy, stepEconomy, totalPop } from '../../src/game/economy';
import { settlerDays, type Settlers } from '../../src/game/settlers';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function tiny(graph: [neighbors: number[], biome?: string][]): World {
  const provinces: Province[] = graph.map(([neighbors, biome = 'plains'], id) => ({
    id, neighbors, biome, isLand: true, water: null, center: { x: id, y: 0 },
    cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
}

function tribe(world: World, id: number, home: number): Tribe {
  return {
    id, name: `Tribe ${id}`, colour: id - 2, kin: false, parent: null, attitude: 0, met: false,
    lastGiftMonth: -100, eco: { ...newEconomy(world, [home]), wood: 20_000, authority: 3500 }, settlers: [],
  };
}

describe('neighbour AI', () => {
  it('builds and recruits on month boundaries, then moves every day', () => {
    const world = tiny([[[1, 2, 3]], [[0], 'forest'], [[0]], [[0]]]);
    const player = newEconomy(world, [2]);
    const vis = new Uint8Array(world.provinces.length);
    const initial = [tribe(world, 2, 0)];
    expect(stepTribes(initial, world, player, vis, [], 30)).toBe(initial);
    let tribes = stepTribes(initial, world, player, vis, [], 31);
    expect(tribes[0]!.eco.provinces[0]!.slots[0]).toEqual({ building: 'granary', monthsLeft: 3 });
    expect(tribes[0]!.settlers).toMatchObject([{ target: 3, next: 3, progress: 0 }]);
    const travel = settlerDays(world, 3);
    for (let day = 1; day <= travel; day++) {
      tribes = stepTribes(tribes, world, player, vis, [], 31 + day);
      if (day < travel) expect(tribes[0]!.settlers[0]!.progress).toBe(day);
    }
    expect(tribes[0]!.settlers).toEqual([]);
    expect(tribes[0]!.eco.provinces.map(({ id }) => id)).toEqual([0, 3]);
    expect(tribes[0]!.eco.monthsRun).toBe(1);
    expect(tribes[0]!.eco.events).toEqual([]);
    expect(vis).toEqual(new Uint8Array(world.provinces.length));
  });

  it('advances queued AI construction every day, pausing where a hostile army stands', () => {
    const world = tiny([[[1, 2, 3]], [[0], 'forest'], [[0]], [[0]]]);
    const player = newEconomy(world, [2]);
    const vis = new Uint8Array(world.provinces.length);
    let tribes = stepTribes([tribe(world, 2, 0)], world, player, vis, [], 31);
    expect(tribes[0]!.eco.constructionQueue).toMatchObject([{ province: 0, slot: 0, building: 'granary', totalDays: 90, doneDays: 0 }]);
    const army: Army = { id: 1, owner: 1, province: 0, warriors: 10, startWarriors: 10, task: 'defend',
      target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 };
    const atWar = [{ ...tribes[0]!, relation: 'war' as const }];
    expect(stepTribes(atWar, world, player, vis, [], 32, [army])[0]!.eco.constructionQueue?.[0]?.doneDays).toBe(0);
    for (let t = 32; t <= 60; t++) tribes = stepTribes(tribes, world, player, vis, [], t);
    expect(tribes[0]!.eco.constructionQueue?.[0]?.doneDays).toBe(29);
    expect(tribes[0]!.eco.provinces[0]!.slots[0]).toEqual({ building: 'granary', monthsLeft: 3 });
    tribes = stepTribes(tribes, world, player, vis, [], 61);
    expect(tribes[0]!.eco.constructionQueue?.[0]?.doneDays).toBe(30);
    expect(tribes[0]!.eco.provinces[0]!.slots[0]).toEqual({ building: 'granary', monthsLeft: 2 });
  });

  it('prioritizes a shrine when a loyal compact nation approaches its capacity', () => {
    const world = tiny([[[1, 2, 3, 4]], [[0]], [[0]], [[0]], [[0, 5]], [[4]]]);
    const eco = newEconomy(world, [0, 1, 2, 3, 4]);
    const nation = { ...tribe(world, 2, 0), eco: { ...eco, stone: 2000, wood: 20000, authority: 1000,
      provinces: eco.provinces.map(p => ({ ...p, pop: 12 })) } };
    const player = newEconomy(world, [5]);
    const next = stepTribes([nation], world, player, new Uint8Array(6), [], 31)[0]!;
    expect(next.eco.provinces[0]!.slots[0]).toEqual({ building: 'shrine', monthsLeft: 3 });
    expect(next.eco.stone).toBe(stepEconomy(nation.eco, world, 31, false).stone - 1000);
  });

  it('reserves the player’s active destination without preventing other departures', () => {
    const world = tiny([[[1, 2]], [[0, 3]], [[0], 'forest'], [[1]]]);
    const player = newEconomy(world, [3]);
    const groups: Settlers[] = [{ home: 3, province: 3, next: 1, progress: 0, path: [], target: 1 }];
    const [next] = stepTribes([tribe(world, 2, 0)], world, player, new Uint8Array(4), groups, 31);
    expect(next!.settlers).toMatchObject([{ target: 2 }]);
  });

  it('adds 30 to target capacity within eight land steps of the capital', () => {
    const graph: Parameters<typeof tiny>[0] = Array.from({ length: 8 }, (_, id) => [
      id === 0 ? [1] : [id - 1, id + 1],
    ]);
    // The tribe (10) can reach hills at distance 8 and forest at distance 9.
    const world = tiny([...graph, [[7, 9, 10], 'hills'], [[8, 10], 'forest'], [[8, 9]]]);
    const player = newEconomy(world, [0]);
    const neighbour = tribe(world, 2, 10);
    const vis = new Uint8Array(world.provinces.length);
    expect(stepTribes([neighbour], world, player, vis, [], 31)[0]!.settlers).toMatchObject([{ target: 8 }]);

    // Once both are outside the radius, the larger province wins.
    world.provinces[1]!.isLand = false;
    expect(stepTribes([neighbour], world, player, vis, [], 31)[0]!.settlers).toMatchObject([{ target: 9 }]);
  });

  it('skips diplomatic reservations for all tribes until the exclusive player month', () => {
    const world = tiny([[[1, 2]], [[0, 3]], [[0], 'forest'], [[1]], [[]]]);
    const player = newEconomy(world, [3]);
    const tribes = [tribe(world, 2, 0), { ...tribe(world, 3, 4), reservations: { 1: 13 } }];
    const vis = new Uint8Array(world.provinces.length);
    expect(stepTribes(tribes, world, { ...player, monthsRun: 12 }, vis, [], 31)[0]!.settlers)
      .toMatchObject([{ target: 2 }]);
    expect(stepTribes(tribes, world, { ...player, monthsRun: 13 }, vis, [], 31)[0]!.settlers)
      .toMatchObject([{ target: 1 }]);
  });

  it('does not settle a reserved province even if the tribe started travelling before the claim', () => {
    const world = tiny([[[1]], [[0, 2]], [[1]]]);
    const neighbour = { ...tribe(world, 2, 0), reservations: { 1: 13 } };
    neighbour.settlers = [{ home: 0, province: 0, next: 1, progress: settlerDays(world, 1) - 1, path: [], target: 1 }];
    const player = { ...newEconomy(world, [2]), monthsRun: 12 };
    const [next] = stepTribes([neighbour], world, player, new Uint8Array(3), [], 10);
    expect(next!.eco.provinces.map(({ id }) => id)).toEqual([0]);
    expect(next!.settlers).toEqual([]);
    expect(totalPop(next!.eco)).toBe(totalPop(neighbour.eco) + 15);
  });

  it('chooses the largest free destination and feasts only at low authority', () => {
    const world = tiny([[[1, 2, 3]], [[0], 'forest'], [[0]], [[0], 'hills']]);
    const player = newEconomy(world, [3]);
    const vis = new Uint8Array(4);
    const low = tribe(world, 2, 0);
    low.eco.authority = 1000;
    const [next] = stepTribes([low], world, player, vis, [], 31);
    expect(next!.eco.lastFeastMonth).toBe(1);
    expect(next!.eco.authority).toBe(1000 + 135 + 600 - 1000);
    expect(next!.settlers).toMatchObject([{ target: 2 }]);

    const high = tribe(world, 2, 0);
    const [noFeast] = stepTribes([high], world, player, vis, [], 31);
    expect(noFeast!.eco.lastFeastMonth).toBe(high.eco.lastFeastMonth);
  });

  it('lets only one tribe found a contested target and gives the loser its people back', () => {
    const world = tiny([[[2]], [[2]], [[0, 1]], [[]]]);
    const player = newEconomy(world, [3]);
    const vis = new Uint8Array(4);
    const racing = [0, 1].map((home) => ({
      ...tribe(world, home + 2, home),
      settlers: [{ home, province: home, next: 2, progress: settlerDays(world, 2) - 1, path: [], target: 2 }],
    }));
    const next = stepTribes(racing, world, player, vis, [], 10);
    expect(next.map(({ eco }) => eco.provinces.map(({ id }) => id))).toEqual([[0, 2], [1]]);
    expect(totalPop(next[1]!.eco)).toBe(totalPop(racing[1]!.eco) + 15);
    expect(next.map(({ settlers, eco }) => [settlers, eco.events])).toEqual([[[], []], [[], []]]);
    const claimedByPlayer = stepTribes(racing, world, newEconomy(world, [2, 3]), vis, [], 10);
    expect(claimedByPlayer.map(({ eco }) => eco.provinces.map(({ id }) => id))).toEqual([[0], [1]]);
  });

  it('never gets goal rewards for its population or finished granary', () => {
    const world = tiny([[[]], [[]]]);
    const player = newEconomy(world, [1]);
    const neighbor = tribe(world, 2, 0);
    const capital = neighbor.eco.provinces[0]!;
    capital.pop = 130;
    capital.slots[0] = { building: 'granary', monthsLeft: 1 };
    const [next] = stepTribes([neighbor], world, player, new Uint8Array(2), [], 31);
    expect(next!.eco.authority).toBe(3500 + 195);
    expect(next!.eco.goalsDone).toEqual([]);
    expect(next!.eco.events).toEqual([]);
    expect(next!.eco.pending).toBeNull();
  });
});
