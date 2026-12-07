import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, provinceReport, stepEconomy, type Economy } from '../../src/game/economy';
import {
  SETTLER_AUTHORITY, SETTLER_FOOD, SETTLER_POP, SETTLER_WOOD, canSendSettlers, sendSettlers,
  settleTargetError, settlerDays, settlersDaysLeft, stepSettlers, type Settlers,
} from '../../src/game/settlers';
import { EXPLORED, UNKNOWN, VISIBLE, startVisibility, updateVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function tiny(graph: [neighbors: number[], biome?: string][]): World {
  const provinces: Province[] = graph.map(([neighbors, biome = 'plains'], id) => {
    const isLand = biome !== 'coast';
    return { id, neighbors, biome, isLand, water: isLand ? null : 'sea', center: { x: id, y: 0 },
      cellCount: 320, coastal: false, lakeside: false };
  });
  return { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
}

function freezeEconomy(eco: Economy): void {
  for (const province of eco.provinces) {
    Object.freeze(province.slots);
    Object.freeze(province);
  }
  Object.freeze(eco.provinces);
  Object.freeze(eco.events);
  Object.freeze(eco);
}

function sent(eco: Economy, world: World, vis: Uint8Array, home: number, target: number) {
  const result = sendSettlers(eco, world, vis, null, home, target, 0);
  if (typeof result === 'string') throw new Error(`Could not send settlers: ${result}`);
  return result;
}

describe('settler orders', () => {
  it('requires an owned home, enough people and resources, and no other group', () => {
    const world = tiny([[[1]], [[0, 2]], [[1]]]);
    const eco = newEconomy(world, [0, 1]);
    const vis = startVisibility(world, [0, 1]);
    const { group } = sent(eco, world, vis, 1, 2);
    const cases = [
      [eco, null, 2, 'notOwn'],
      [{ ...eco, provinces: eco.provinces.map((p) => ({ ...p, pop: 34 })) }, null, 1, 'noPeople'],
      [{ ...eco, food: 5999 }, null, 1, 'noFood'],
      [{ ...eco, wood: 2999 }, null, 1, 'noWood'],
      [{ ...eco, authority: 999 }, null, 1, 'noAuthority'],
      [eco, group, 0, 'busy'],
    ] as const;
    for (const [economy, active, home, error] of cases) {
      expect(canSendSettlers(economy, active, home)).toBe(error);
      expect(sendSettlers(economy, world, vis, active, home, 2, 0)).toBe(error);
    }

    const exact = {
      ...eco, food: 6000, wood: 3000, authority: 1000,
      provinces: eco.provinces.map((p) => p.id === 1 ? { ...p, pop: 35 } : p),
    };
    freezeEconomy(exact);
    expect([SETTLER_POP, SETTLER_FOOD, SETTLER_WOOD, SETTLER_AUTHORITY]).toEqual([15, 6000, 3000, 1000]);
    expect(canSendSettlers(exact, null, 1)).toBeNull();
    const result = sent(exact, world, vis, 1, 2);
    expect(result.eco).toMatchObject({ food: 0, wood: 0, authority: 0, stone: exact.stone, events: [] });
    expect(result.eco.provinces.map(({ pop }) => pop)).toEqual([90, 20]);
    expect(result).toEqual(sent(exact, world, vis, 1, 2));
  });

  it('blocks new departures during unrest, but lets a group already travelling settle', () => {
    const world = tiny([[[1]], [[0]]]);
    const calm = newEconomy(world, [0]);
    const vis = startVisibility(world, [0]);
    const unrest = { ...calm, unrest: true };
    freezeEconomy(unrest);
    expect(canSendSettlers(unrest, null, 0)).toBe('unrest');
    expect(sendSettlers(unrest, world, vis, null, 0, 1, 0)).toBe('unrest');

    const { eco, group } = sent(calm, world, vis, 0, 1);
    const arrived = stepSettlers({ ...eco, unrest: true }, world, vis, {
      ...group, progress: settlerDays(world, 1) - 1,
    }, 6);
    expect(arrived.group).toBeNull();
    expect(arrived.eco.events).toContainEqual({ kind: 'settled', province: 1, tick: 6 });
  });

  it('requires known, free, habitable land next to any owned province and reachable from home', () => {
    const world = tiny([
      [[1]], [[0, 2], 'coast'], [[1, 3, 4, 5]], [[2], 'glacier'], [[2]], [[2, 6]], [[5]],
    ]);
    const eco = newEconomy(world, [0, 2]);
    freezeEconomy(eco);
    const vis = startVisibility(world, [0, 2]);
    vis[4] = UNKNOWN;
    vis[5] = EXPLORED;
    vis[6] = EXPLORED;
    const before = vis.slice();
    const cases = [[-1, 'notLand'], [1, 'notLand'], [2, 'owned'], [3, 'barren'], [4, 'unknown'],
      [6, 'notAdjacent']] as const;
    for (const [target, error] of cases) {
      expect(settleTargetError(eco, world, vis, target)).toBe(error);
      expect(sendSettlers(eco, world, vis, null, 0, target, 0)).toBe(error);
    }
    expect(settleTargetError(eco, world, vis, 5)).toBeNull();
    expect(sendSettlers(eco, world, vis, null, 0, 5, 0)).toBe('unreachable');
    expect(sent(eco, world, vis, 2, 5).group.next).toBe(5);
    expect(vis).toEqual(before);
  });
});

describe('settler journey', () => {
  it('walks two steps at double scout time, then founds and reveals a village', () => {
    const world = tiny([[[1]], [[0, 2]], [[1, 3], 'forest'], [[2]]]);
    const vis = startVisibility(world, [0, 1]);
    const before = vis.slice();
    const start = newEconomy(world, [0, 1]);
    freezeEconomy(start);
    let state: { eco: Economy; group: Settlers | null } = sent(start, world, vis, 0, 2);
    expect(state.group).toEqual({ home: 0, province: 0, next: 1, progress: 0, path: [2], target: 2 });
    expect([settlerDays(world, 1), settlerDays(world, 2)]).toEqual([6, 10]);
    expect(settlersDaysLeft(world, state.group!)).toBe(16);
    expect(vis[3]).toBe(UNKNOWN);

    for (let tick = 1; tick <= 16; tick++) {
      freezeEconomy(state.eco);
      Object.freeze(state.group!.path);
      Object.freeze(state.group);
      const result = stepSettlers(state.eco, world, vis, state.group, tick);
      expect(stepSettlers(state.eco, world, vis, state.group, tick)).toEqual(result);
      expect(vis).toEqual(before);
      if (tick < 16) {
        expect(result.eco).toBe(state.eco);
        expect(result.group).toMatchObject(tick < 6
          ? { province: 0, next: 1, progress: tick, path: [2] }
          : { province: 1, next: 2, progress: tick - 6, path: [] });
        expect(settlersDaysLeft(world, result.group!)).toBe(16 - tick);
      }
      state = result;
    }

    expect(state.group).toBeNull();
    expect(state.eco.provinces[2]).toEqual({
      id: 2, pop: 15, carry: 0, slots: [null, null, null], settling: 6, way: 'forage',
    });
    expect(state.eco.events).toEqual([{ kind: 'settled', province: 2, tick: 16 }]);
    expect(stepSettlers(state.eco, world, vis, null, 17).eco).toBe(state.eco);
    expect(updateVisibility(world, vis, state.eco.provinces.map(({ id }) => id), [])[3]).toBe(VISIBLE);
  });

  it('starts a village in a coastal forest with fishing', () => {
    const world = tiny([[[1]], [[0], 'forest']]);
    world.provinces[1]!.coastal = true;
    const vis = startVisibility(world, [0]);
    let state: { eco: Economy; group: Settlers | null } = sent(newEconomy(world, [0]), world, vis, 0, 1);
    for (let tick = 1; tick <= settlerDays(world, 1); tick++) {
      state = stepSettlers(state.eco, world, vis, state.group, tick);
    }
    expect(state.group).toBeNull();
    expect(state.eco.provinces[1]?.way).toBe('fish');
  });

  it('starts at half production and returns to normal after six monthly updates', () => {
    const world = tiny([[[1]], [[0]]]);
    const vis = startVisibility(world, [0]);
    let state: { eco: Economy; group: Settlers | null } = sent(newEconomy(world, [0]), world, vis, 0, 1);
    for (let tick = 1; tick <= 6; tick++) state = stepSettlers(state.eco, world, vis, state.group, tick);

    let { eco } = state;
    const normalProduction = () => provinceReport({
      ...eco, provinces: eco.provinces.map((province) => ({ ...province, settling: 0 })),
    }, world, 1)!.produce;
    const normal = normalProduction();
    expect(provinceReport(eco, world, 1)!.produce).toEqual({
      food: Math.floor(normal.food / 2), wood: Math.floor(normal.wood / 2), stone: Math.floor(normal.stone / 2),
    });
    for (const [index, tick] of [31, 61, 92, 122, 153, 184].entries()) {
      eco = stepEconomy(eco, world, tick);
      expect(eco.provinces[1]!.settling ?? 0).toBe(5 - index);
    }
    expect(provinceReport(eco, world, 1)!.produce).toEqual(normalProduction());
  });

  it('returns people to their home on arrival if the target became owned; supplies stay spent', () => {
    const world = tiny([[[1]], [[0]]]);
    const vis = startVisibility(world, [0]);
    const start = newEconomy(world, [0]);
    let state: { eco: Economy; group: Settlers | null } = sent(start, world, vis, 0, 1);
    const lostTarget = { ...state.eco, provinces: [...state.eco.provinces, newEconomy(world, [1]).provinces[0]!] };
    freezeEconomy(lostTarget);
    state.eco = lostTarget;
    for (let tick = 1; tick < 6; tick++) state = stepSettlers(state.eco, world, vis, state.group, tick);
    expect(state.group).not.toBeNull();
    expect(state.eco).toBe(lostTarget);
    Object.freeze(state.group!.path);
    Object.freeze(state.group);
    const failed = stepSettlers(state.eco, world, vis, state.group, 6);
    expect(failed.group).toBeNull();
    expect(failed.eco.provinces).toEqual([start.provinces[0], lostTarget.provinces[1]]);
    expect(failed.eco).toMatchObject({
      food: lostTarget.food, wood: lostTarget.wood, authority: lostTarget.authority,
      events: [{ kind: 'settleFailed', province: 1, tick: 6 }],
    });
    expect(stepSettlers(state.eco, world, vis, state.group, 6)).toEqual(failed);
  });
});
