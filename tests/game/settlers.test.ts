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

function sent(eco: Economy, world: World, vis: Uint8Array, home: number, target: number, groups: readonly Settlers[] = []) {
  const result = sendSettlers(eco, world, vis, groups, home, target, 0);
  if (typeof result === 'string') throw new Error(`Could not send settlers: ${result}`);
  return result;
}

describe('settler orders', () => {
  it('requires an owned home, enough people and resources, and no other group from the same source', () => {
    const world = tiny([[[1]], [[0, 2]], [[1]]]);
    const eco = newEconomy(world, [0, 1]);
    const vis = startVisibility(world, [0, 1]);
    const { groups } = sent(eco, world, vis, 1, 2);
    const cases = [
      [eco, [], 2, 'notOwn'],
      [{ ...eco, provinces: eco.provinces.map((p) => ({ ...p, pop: 29 })) }, [], 1, 'noPeople'],
      [{ ...eco, food: 5999 }, [], 1, 'noFood'],
      [{ ...eco, wood: 2999 }, [], 1, 'noWood'],
      [{ ...eco, authority: 999 }, [], 1, 'noAuthority'],
      [eco, groups, 1, 'busy'],
    ] as const;
    for (const [economy, active, home, error] of cases) {
      expect(canSendSettlers(economy, active, home)).toBe(error);
      expect(sendSettlers(economy, world, vis, active, home, 2, 0)).toBe(error);
    }
    // Another source province is NOT busy when province 1 already has a group en route.
    expect(canSendSettlers(eco, groups, 0)).toBeNull();

    const exact = {
      ...eco, food: 6000, wood: 3000, authority: 1000,
      provinces: eco.provinces.map((p) => p.id === 1 ? { ...p, pop: 30 } : p),
    };
    freezeEconomy(exact);
    expect([SETTLER_POP, SETTLER_FOOD, SETTLER_WOOD, SETTLER_AUTHORITY]).toEqual([15, 6000, 3000, 1000]);
    expect(canSendSettlers(exact, [], 1)).toBeNull();
    const result = sent(exact, world, vis, 1, 2);
    expect(result.eco).toMatchObject({ food: 0, wood: 0, authority: 0, stone: exact.stone, events: [] });
    expect(result.eco.provinces.map(({ pop }) => pop)).toEqual([90, 15]);
    expect(result).toEqual(sent(exact, world, vis, 1, 2));
  });

  it('blocks new departures during unrest, but lets a group already travelling settle', () => {
    const world = tiny([[[1]], [[0]]]);
    const calm = newEconomy(world, [0]);
    const vis = startVisibility(world, [0]);
    const unrest = { ...calm, unrest: true };
    freezeEconomy(unrest);
    expect(canSendSettlers(unrest, [], 0)).toBe('unrest');
    expect(sendSettlers(unrest, world, vis, [], 0, 1, 0)).toBe('unrest');

    const { eco, groups } = sent(calm, world, vis, 0, 1);
    const arrived = stepSettlers({ ...eco, unrest: true }, world, vis, [{
      ...groups[0]!, progress: settlerDays(world, 1) - 1,
    }], 6);
    expect(arrived.groups).toEqual([]);
    expect(arrived.eco.events).toContainEqual({ kind: 'settled', province: 1, tick: 6 });
  });

  it('can send a distant group when the only adjacent settlement has 17 people', () => {
    const world = tiny([[[1]], [[0, 2]], [[1]]]);
    const original = newEconomy(world, [0, 1]);
    const eco = { ...original, provinces: original.provinces.map((province) =>
      province.id === 1 ? { ...province, pop: 17 } : province) };
    const vis = startVisibility(world, [0, 1]);
    vis[2] = EXPLORED;
    freezeEconomy(eco);
    expect(sendSettlers(eco, world, vis, [], 1, 2, 0)).toBe('noPeople');
    const result = sent(eco, world, vis, 0, 2);
    expect(result.groups[0]).toMatchObject({ home: 0, next: 1, path: [2], target: 2 });
    expect(result.eco.provinces.map(({ pop }) => pop)).toEqual([75, 17]);
    expect(settlersDaysLeft(world, result.groups[0]!)).toBe(12);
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
      expect(sendSettlers(eco, world, vis, [], 0, target, 0)).toBe(error);
    }
    expect(settleTargetError(eco, world, vis, 5)).toBeNull();
    expect(sendSettlers(eco, world, vis, [], 0, 5, 0)).toBe('unreachable');
    expect(sent(eco, world, vis, 2, 5).groups[0]!.next).toBe(5);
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
    let state: { eco: Economy; groups: Settlers[] } = sent(start, world, vis, 0, 2);
    expect(state.groups).toEqual([{ home: 0, province: 0, next: 1, progress: 0, path: [2], target: 2 }]);
    expect([settlerDays(world, 1), settlerDays(world, 2)]).toEqual([6, 10]);
    expect(settlersDaysLeft(world, state.groups[0]!)).toBe(16);
    expect(vis[3]).toBe(UNKNOWN);

    for (let tick = 1; tick <= 16; tick++) {
      freezeEconomy(state.eco);
      Object.freeze(state.groups[0]!.path);
      Object.freeze(state.groups[0]);
      const result = stepSettlers(state.eco, world, vis, state.groups, tick);
      expect(stepSettlers(state.eco, world, vis, state.groups, tick)).toEqual(result);
      expect(vis).toEqual(before);
      if (tick < 16) {
        expect(result.eco).toBe(state.eco);
        expect(result.groups[0]).toMatchObject(tick < 6
          ? { province: 0, next: 1, progress: tick, path: [2] }
          : { province: 1, next: 2, progress: tick - 6, path: [] });
        expect(settlersDaysLeft(world, result.groups[0]!)).toBe(16 - tick);
      }
      state = result;
    }

    expect(state.groups).toEqual([]);
    expect(state.eco.provinces[2]).toEqual({
      id: 2, pop: 15, carry: 0, control: 75, slots: [null, null, null], settling: 6, way: 'forage',
    });
    expect(state.eco.events).toEqual([{ kind: 'settled', province: 2, tick: 16 }]);
    expect(stepSettlers(state.eco, world, vis, [], 17).eco).toBe(state.eco);
    expect(updateVisibility(world, vis, state.eco.provinces.map(({ id }) => id), [])[3]).toBe(VISIBLE);
  });

  it('starts a village in a coastal forest with fishing', () => {
    const world = tiny([[[1]], [[0], 'forest']]);
    world.provinces[1]!.coastal = true;
    const vis = startVisibility(world, [0]);
    let state: { eco: Economy; groups: Settlers[] } = sent(newEconomy(world, [0]), world, vis, 0, 1);
    for (let tick = 1; tick <= settlerDays(world, 1); tick++) {
      state = stepSettlers(state.eco, world, vis, state.groups, tick);
    }
    expect(state.groups).toEqual([]);
    expect(state.eco.provinces[1]?.way).toBe('fish');
  });

  it('starts at half production and returns to normal after six monthly updates', () => {
    const world = tiny([[[1]], [[0]]]);
    const vis = startVisibility(world, [0]);
    let state: { eco: Economy; groups: Settlers[] } = sent(newEconomy(world, [0]), world, vis, 0, 1);
    for (let tick = 1; tick <= 6; tick++) state = stepSettlers(state.eco, world, vis, state.groups, tick);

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
    let state: { eco: Economy; groups: Settlers[] } = sent(start, world, vis, 0, 1);
    const lostTarget = { ...state.eco, provinces: [...state.eco.provinces, newEconomy(world, [1]).provinces[0]!] };
    freezeEconomy(lostTarget);
    state.eco = lostTarget;
    for (let tick = 1; tick < 6; tick++) state = stepSettlers(state.eco, world, vis, state.groups, tick);
    expect(state.groups).toHaveLength(1);
    expect(state.eco).toBe(lostTarget);
    Object.freeze(state.groups[0]!.path);
    Object.freeze(state.groups[0]);
    const failed = stepSettlers(state.eco, world, vis, state.groups, 6);
    expect(failed.groups).toEqual([]);
    expect(failed.eco.provinces).toEqual([start.provinces[0], lostTarget.provinces[1]]);
    expect(failed.eco).toMatchObject({
      food: lostTarget.food, wood: lostTarget.wood, authority: lostTarget.authority,
      events: [{ kind: 'settleFailed', province: 1, tick: 6 }],
    });
    expect(stepSettlers(state.eco, world, vis, state.groups, 6)).toEqual(failed);
  });

  it('rejects foreign-owned land at departure and rechecks ownership on arrival', () => {
    const world = tiny([[[1]], [[0]]]);
    const vis = startVisibility(world, [0]);
    const start = newEconomy(world, [0]);
    const owners = Int16Array.of(1, 2);
    expect(settleTargetError(start, world, vis, 1, owners)).toBe('taken');
    expect(sendSettlers(start, world, vis, [], 0, 1, 0, owners)).toBe('taken');
    expect(settleTargetError(start, world, vis, 0, owners)).toBe('owned');

    const order = sent(start, world, vis, 0, 1);
    const tick = settlerDays(world, 1);
    const groups = order.groups.map((group) => ({ ...group, progress: tick - 1 }));
    const result = stepSettlers(order.eco, world, vis, groups, tick, owners);
    expect(result.groups).toEqual([]);
    expect(result.eco.provinces).toEqual(start.provinces);
    expect(result.eco.food).toBe(order.eco.food);
    expect(result.eco.events).toEqual([{ kind: 'settleFailed', province: 1, tick }]);
    expect(owners).toEqual(Int16Array.of(1, 2));
  });

  it('flies multiple groups from distinct sources simultaneously and resolves racing arrivals cleanly', () => {
    const world = tiny([[[2]], [[2]], [[0, 1]]]);
    const vis = startVisibility(world, [0, 1]);
    const started = newEconomy(world, [0, 1]);
    const base = {
      ...started,
      provinces: started.provinces.map((p) => p.id === 1 ? { ...p, pop: 50 } : p),
      food: 20_000, wood: 10_000, authority: 3_000,
    };
    const first = sent(base, world, vis, 0, 2);
    const second = sent(first.eco, world, vis, 1, 2, first.groups);
    expect(second.groups).toHaveLength(2);
    expect(canSendSettlers(second.eco, second.groups, 0)).toBe('busy');
    expect(canSendSettlers(second.eco, second.groups, 1)).toBe('busy');

    let state = second;
    for (let tick = 1; tick <= settlerDays(world, 2); tick++) {
      state = stepSettlers(state.eco, world, vis, state.groups, tick);
    }
    expect(state.groups).toEqual([]);
    expect(state.eco.provinces.map(({ id }) => id)).toEqual([0, 1, 2]);
    // Group 0 founded province 2; group 1 returned its 15 people to home 1.
    expect(state.eco.provinces[1]?.pop).toBe(50);
    expect(state.eco.events).toEqual([
      { kind: 'settled', province: 2, tick: 6 },
      { kind: 'settleFailed', province: 2, tick: 6 },
    ]);
  });
});
