import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { queueBuilding } from '../../src/game/construction';
import { newEconomy, type Economy } from '../../src/game/economy';
import { newScouts } from '../../src/game/scouts';
import { newResearch, type ResearchState } from '../../src/game/tech/state';
import { KIN_ATTITUDE_GOOD, KIN_ATTITUDE_GRUDGE, stepSecession } from '../../src/game/secession';
import type { Tribe } from '../../src/game/tribes';
import { VISIBLE, startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepDay } from '../../src/ui/sessionStep';

function graphWorld(edges: number[][]): World {
  const provinces: Province[] = edges.map((neighbors, id) => ({
    id, neighbors, biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
    cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('secede-seed'), biomes: BASE_BIOMES, provinces } as World;
}

function withPops(world: World, pops: [id: number, pop: number][], patch: Partial<Economy> = {}): Economy {
  const base = newEconomy(world, pops.map(([id]) => id));
  return {
    ...base,
    provinces: base.provinces.map((p, i) => ({ ...p, pop: pops[i]![1] })),
    ...patch,
  };
}

describe('secession', () => {
  it('warns at 6 consecutive unrest months and resets counter when unrest ends', () => {
    const world = graphWorld([[1], [0, 2], [1]]);
    let eco = withPops(world, [[0, 60], [1, 40], [2, 40]], { unrest: true });
    let tribes: Tribe[] = [];

    for (let m = 1; m <= 5; m++) {
      ({ eco, tribes } = stepSecession(eco, tribes, world, m * 30));
      expect(eco.unrestMonths).toBe(m);
      expect(eco.events).toEqual([]);
    }
    ({ eco, tribes } = stepSecession(eco, tribes, world, 180));
    expect(eco.unrestMonths).toBe(6);
    expect(eco.events).toEqual([{ kind: 'unrestWarning', tick: 180 }]);

    // Unrest ends at month 7 -> counter resets.
    ({ eco, tribes } = stepSecession({ ...eco, unrest: false }, tribes, world, 210));
    expect(eco.unrestMonths).toBe(0);
    expect(tribes).toEqual([]);
  });

  it('splits a province after three low-control months, not national unrest alone', () => {
    const world = graphWorld([[1], [0, 2], [1, 3], [2]]);
    const before = withPops(world, [[0, 80], [1, 50], [2, 40], [3, 20]], { unrest: true, unrestMonths: 11 });
    expect(stepSecession(before, [], world, 360).tribes).toEqual([]);
    const eco = { ...before, provinces: before.provinces.map(p => p.id === 3 ? { ...p, control: 10, lowControlMonths: 3 } : p) };
    const existing: Tribe = {
      id: 2, name: 'Велгоры', colour: 0, eco: newEconomy(world, []), settlers: [],
      kin: false, parent: null, attitude: 0, met: true, lastGiftMonth: -99, lastTradeMonth: -99,
    };
    const res = stepSecession(eco, [existing], world, 360);
    expect(res.eco.provinces.map(p => p.id)).toEqual([0, 1, 2]);
    expect(res.eco.events.at(-1)).toEqual({ kind: 'seceded', tick: 360, tribe: 3, province: 3 });
    const kin = res.tribes[1]!;
    expect(kin).toMatchObject({ id: 3, parent: 1, kin: true, met: true, colour: 1, origin: 3 });
    expect([KIN_ATTITUDE_GOOD, KIN_ATTITUDE_GRUDGE]).toContain(kin.attitude);
    expect(kin.eco.provinces).toEqual([{ ...eco.provinces[3]!, control: 75, lowControlMonths: 0 }]);
    expect(kin.eco.capitalId).toBe(3);
    for (const resource of ['food', 'wood', 'stone'] as const) {
      expect(kin.eco[resource]).toBe(Math.floor(eco[resource] * 20 / 190));
      expect(kin.eco[resource] + res.eco[resource]).toBe(eco[resource]);
    }
  });

  it('drops the seceding province’s queued construction without refund; the kin keeps only finished work', () => {
    const world = graphWorld([[1], [0, 2], [1]]);
    const base = withPops(world, [[0, 80], [1, 50], [2, 40]], { wood: 10_000 });
    const queued = queueBuilding(base, world, 2, 0, 'farm');
    if (typeof queued === 'string') throw Error(queued);
    const eco = { ...queued, provinces: queued.provinces.map(p => p.id === 2 ? { ...p, control: 10, lowControlMonths: 3 } : p) };
    const res = stepSecession(eco, [], world, 360);
    expect(res.eco.constructionQueue).toEqual([]);
    const kin = res.tribes[0]!.eco;
    expect(kin.provinces[0]!.slots[0]).toBeNull();
    expect(res.eco.wood + kin.wood).toBe(eco.wood);
  });

  it('never splits the capital, defers without IDs, and applies the same threshold to AI', () => {
    const world = graphWorld([[1], [0, 2], [1]]);
    const base = withPops(world, [[0, 80], [1, 50]]);
    const eco = { ...base, provinces: base.provinces.map(p => ({ ...p, control: 10, lowControlMonths: 3 })) };
    const res = stepSecession(eco, [], world, 360);
    expect(res.eco.provinces.map(p => p.id)).toEqual([0]);
    const exhausted = { ...eco, fallenTribes: Array.from({ length: 254 }, (_, i) => ({ id: i + 2, name: 'old' })) };
    expect(stepSecession(exhausted, [], world, 360).eco.provinces).toEqual(eco.provinces);
    const ai: Tribe = { id: 2, name: 'AI', colour: 0, eco, settlers: [], kin: false, parent: null,
      attitude: 0, met: true, lastGiftMonth: -99, lastTradeMonth: -99 };
    const player = newEconomy(world, [2]);
    const split = stepSecession(player, [ai], world, 360);
    expect(split.tribes[0]?.eco.provinces.map(p => p.id)).toEqual([0]);
    expect(split.tribes[1]).toMatchObject({ parent: 2, eco: { capitalId: 1 } });
  });

  it('ends musters in a seceding province and passes known research to the child', () => {
    const world = graphWorld([[1], [0, 2], [1]]);
    const base = withPops(world, [[0, 80], [1, 50], [2, 60]]);
    const research: ResearchState = { ...newResearch(), completed: { S01: 10 } };
    const order = { id: 1, province: 2, requested: 10, gathered: 4, gatherCarry: 0, trainingDaysLeft: 20, phase: 'gathering' as const, paidWood: 1000 };
    const eco: Economy = { ...base, research, musterOrders: [order], nextMusterId: 2,
      provinces: base.provinces.map(p => p.id === 2 ? { ...p, control: 10, lowControlMonths: 3 } : p) };
    const res = stepSecession(eco, [], world, 360);
    expect(res.eco.musterOrders).toEqual([]);
    const kin = res.tribes[0]!.eco;
    expect(kin.research?.completed).toEqual({ S01: 10 });
    expect(kin.returningWarriors).toEqual([{ province: 2, warriors: 4, daysLeft: 20 }]);
    expect(res.eco.returningWarriors ?? []).toEqual([]);
  });

  it('integrates with stepDay, updating fog after independence', () => {
    const world = graphWorld([[1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5]]);
    const base = withPops(world, [[0, 80], [1, 40], [2, 30], [5, 40], [6, 20]]);
    const eco = { ...base, provinces: base.provinces.map(p => p.id === 6 ? { ...p, control: 0, lowControlMonths: 2 } : p) };
    const vis = startVisibility(world, eco.provinces.map(p => p.id));
    const day = stepDay({ eco, vis, scouts: newScouts(), settlers: [], tribes: [] }, world, 31);
    expect(day.eco.provinces.map(p => p.id)).toEqual([0, 1, 2, 5]);
    expect(day.tribes).toHaveLength(1);
    expect(day.tribes[0]?.origin).toBe(6);
    expect(day.vis[6]).toBe(VISIBLE);
    expect(day.vis[4]).toBe(VISIBLE);
  });
});
