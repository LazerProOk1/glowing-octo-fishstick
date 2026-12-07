import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy } from '../../src/game/economy';
import { newScouts } from '../../src/game/scouts';
import { settlerDays } from '../../src/game/settlers';
import type { Tribe } from '../../src/game/tribes';
import { EXPLORED, UNKNOWN, VISIBLE, startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepDay, type DayState } from '../../src/ui/sessionStep';

function graphWorld(seed: string, edges: number[][]): World {
  const provinces: Province[] = edges.map((neighbors, id) => ({
    id, neighbors, biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
    cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams(seed), biomes: BASE_BIOMES, provinces } as World;
}

function makeTribe(world: World, provinces: number[]): Tribe {
  return {
    id: 2, name: 'Neighbours', colour: 0, eco: newEconomy(world, provinces), settlers: [],
    kin: false, parent: null, attitude: 0, met: false, lastGiftMonth: -99, lastTradeMonth: -99,
  };
}

function startDay(world: World, tribe: Tribe): DayState {
  return {
    eco: newEconomy(world, [0]), vis: startVisibility(world, [0]),
    scouts: newScouts(), settlers: [], tribes: [tribe],
  };
}

// Both the neighbour and ordinary rolls succeed in month nine for this seed.
const ROLL_SEED = 'neighbour-roll-1468';
const MONTH_TICK = 275; // 1 December, the ninth monthly step.

function disputeDay(world: World, met = true): DayState {
  const tribe = makeTribe(world, [2]);
  // Keep the tribe too small to dispatch its own settlers to the disputed province.
  tribe.eco = {
    ...tribe.eco, monthsRun: 8, provinces: tribe.eco.provinces.map((province) => ({ ...province, pop: 30 })),
  };
  const state = startDay(world, { ...tribe, met });
  return { ...state, eco: { ...state.eco, monthsRun: 8 } };
}

describe('neighbours in stepDay', () => {
  it('rolls neighbour choices only on the monthly day, ahead of ordinary choices', () => {
    const world = graphWorld(ROLL_SEED, [[1], [0, 2], [1]]);
    const state = disputeDay(world);

    expect(stepDay(state, world, MONTH_TICK - 1).eco.pending).toBeNull();
    expect(stepDay({ ...state, tribes: [] }, world, MONTH_TICK).eco.pending).not.toBeNull();
    expect(stepDay(state, world, MONTH_TICK).eco.pending).toMatchObject({
      id: 'borderDispute', tribe: 2, province: 1, tick: MONTH_TICK,
    });
  });

  it('never rolls over an existing pending choice', () => {
    const world = graphWorld(ROLL_SEED, [[1], [0, 2], [1]]);
    const state = disputeDay(world);
    const pending = { id: 'strangers' as const, province: 0, tick: 1 };

    expect(stepDay({ ...state, eco: { ...state.eco, pending } }, world, MONTH_TICK).eco.pending).toBe(pending);
  });

  it('puts queued contacts first, then new contacts, ahead of either random roll', () => {
    const world = graphWorld(ROLL_SEED, [[1, 2], [0, 2], [0, 1], []]);
    const state = disputeDay(world, false);
    const queued = { ...makeTribe(world, [3]), id: 3, met: true };

    expect(stepDay(state, world, MONTH_TICK).eco.pending).toMatchObject({ id: 'firstContact', tribe: 2 });
    const day = stepDay({
      ...state, eco: { ...state.eco, pendingContacts: [queued.id] }, tribes: [...(state.tribes ?? []), queued],
    }, world, MONTH_TICK);
    expect(day.eco.pending).toMatchObject({ id: 'firstContact', tribe: 3 });
    expect(day.eco.pendingContacts).toEqual([2]);
  });

  it('does not dispute a province targeted by travelling player settlers', () => {
    const world = graphWorld(ROLL_SEED, [[1], [0, 2], [1]]);
    const state = disputeDay(world);
    const day = stepDay({
      ...state, settlers: [{ home: 0, province: 0, next: 1, path: [], target: 1, progress: 0 }],
    }, world, MONTH_TICK);

    expect(day.settlers.map(({ target }) => target)).toEqual([1]);
    expect(day.eco.pending).toEqual(stepDay({ ...state, tribes: [] }, world, MONTH_TICK).eco.pending);
  });

  it('discovers finds in hidden provinces revealed by a first contact', () => {
    const world = graphWorld('neighbours-18', [[1], [0, 2], [1]]);
    const state = startDay(world, makeTribe(world, [1, 2]));

    const day = stepDay(state, world, 5);

    expect(day.vis).toEqual(new Uint8Array([VISIBLE, VISIBLE, EXPLORED]));
    expect(state.vis[2]).toBe(UNKNOWN);
    expect(day.eco.pending).toEqual({ id: 'firstContact', province: null, tick: 5, tribe: 2 });
    expect(day.eco.knownFinds).toEqual([2]);
    expect(day.eco.events).toContainEqual({ kind: 'found', tick: 5, province: 2, find: 'flint' });
  });

  it('reveals a met tribe’s new settlement next to known land even on a non-monthly day', () => {
    const world = graphWorld('neighbours-18', [[1], [0, 2], [1]]);
    const tribe: Tribe = {
      ...makeTribe(world, [1]), met: true,
      settlers: [{ home: 1, province: 1, next: 2, path: [], target: 2, progress: settlerDays(world, 2) - 1 }],
    };
    const state = startDay(world, tribe);

    const day = stepDay(state, world, 5);

    expect(day.tribes[0]?.eco.provinces.map(({ id }) => id)).toEqual([1, 2]);
    expect(day.vis[2]).toBe(EXPLORED);
    expect(day.eco.knownFinds).toEqual([2]);
    expect(day.eco.pending).toBeNull();
  });
});
