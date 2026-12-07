import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, type Economy } from '../../src/game/economy';
import { newScouts } from '../../src/game/scouts';
import { KIN_ATTITUDE_GOOD, KIN_ATTITUDE_GRUDGE, stepSecession } from '../../src/game/secession';
import type { Tribe } from '../../src/game/tribes';
import { EXPLORED, VISIBLE, startVisibility } from '../../src/game/visibility';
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

  it('splits the farthest eligible province and any provinces reachable only through it at 12 months', () => {
    // 0 (capital) - 1 - 2 (pop 40) - 3 (pop 20, < 30 so cannot lead secession itself, goes with 2!)
    const world = graphWorld([[1], [0, 2], [1, 3], [2]]);
    let eco = withPops(world, [[0, 80], [1, 50], [2, 40], [3, 20]], { unrest: true, unrestMonths: 11 });
    const existing: Tribe = {
      id: 2, name: 'Велгоры', colour: 0, eco: newEconomy(world, []), settlers: [],
      kin: false, parent: null, attitude: 0, met: true, lastGiftMonth: -99, lastTradeMonth: -99,
    };
    const res = stepSecession(eco, [existing], world, 360);
    eco = res.eco;

    expect(eco.unrestMonths).toBe(0);
    expect(eco.provinces.map(({ id }) => id)).toEqual([0, 1]);
    expect(eco.events.at(-1)).toEqual({ kind: 'seceded', tick: 360, tribe: 3, province: 2 });
    expect(res.tribes).toHaveLength(2);

    const kin = res.tribes[1]!;
    expect(kin).toMatchObject({
      id: 3,
      name: null,
      origin: 2,
      colour: 1,
      kin: true,
      parent: 1,
      met: true,
      lastGiftMonth: -99,
      lastTradeMonth: -99,
    });
    expect([KIN_ATTITUDE_GOOD, KIN_ATTITUDE_GRUDGE]).toContain(kin.attitude);
    expect(kin.eco.provinces.map(({ id }) => id)).toEqual([2, 3]);
    expect(kin.eco.provinces.map(({ pop }) => pop)).toEqual([40, 20]);
  });

  it('never splits the capital and always keeps at least 2 provinces for the player', () => {
    const world = graphWorld([[1], [0, 2], [1]]);
    // Only 2 provinces: cannot secede even after 12 months.
    const two = withPops(world, [[0, 80], [1, 50]], { unrest: true, unrestMonths: 11 });
    const resTwo = stepSecession(two, [], world, 360);
    expect(resTwo.eco.provinces.map(({ id }) => id)).toEqual([0, 1]);
    expect(resTwo.tribes).toEqual([]);

    // 3 provinces 0 - 1 (pop 50) - 2 (pop 20): splitting 1 would take 2 too, leaving only 1 (< 2)!
    const chain = withPops(world, [[0, 80], [1, 50], [2, 20]], { unrest: true, unrestMonths: 11 });
    const resChain = stepSecession(chain, [], world, 360);
    expect(resChain.eco.provinces.map(({ id }) => id)).toEqual([0, 1, 2]);
    expect(resChain.tribes).toEqual([]);
  });

  it('integrates with stepDay on unrest, keeping newborn kin attitude exact and updating fog', () => {
    // 7 provinces keep upkeep (200) above population authority (97) so unrest persists across the step.
    const world = graphWorld([[1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5]]);
    const eco = withPops(world, [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 40], [6, 20]], {
      authority: 0,
      unrest: true,
      unrestMonths: 11,
      goalsDone: ['firstWinter', 'pop250', 'granary', 'feastDone', 'secondVillage', 'firstFind', 'ownFind',
        'pop400', 'fiveProvinces', 'allWays', 'eightProvinces', 'pop1000', 'twelveProvinces', 'threeFinds', 'bigVillage'],
    });
    const vis = startVisibility(world, [0, 1, 2, 3, 4, 5, 6]);
    const day = stepDay({ eco, vis, scouts: newScouts(), settlers: [], tribes: [] }, world, 31);
    expect(day.eco.provinces.map(({ id }) => id)).toEqual([0, 1, 2, 3, 4]);
    expect(day.tribes).toHaveLength(1);
    const kin = day.tribes[0]!;
    expect(kin.origin).toBe(5);
    expect(kin.eco.provinces.map(({ id }) => id)).toEqual([5, 6]);
    expect([KIN_ATTITUDE_GOOD, KIN_ATTITUDE_GRUDGE]).toContain(kin.attitude);
    // Province 6 no longer borders player (0..4), so its visibility downgrades from VISIBLE to EXPLORED.
    expect(day.vis[5]).toBe(VISIBLE);
    expect(day.vis[6]).toBe(EXPLORED);
  });
});
