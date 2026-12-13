import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { restoreArmyOrigins, stepArmies, type Army } from '../../src/game/armies';
import { newEconomy, totalPop } from '../../src/game/economy';
import { parseGame, serializeGame, SAVE_VERSION, validSaveNeighboursForWorld } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world = { params: defaultParams('army-legacy'), biomes: BASE_BIOMES,
  provinces: [0, 1].map(id => ({ id, cellCount: 320, biome: 'plains', isLand: true, neighbors: [1-id],
    coastal: false, lakeside: false })) } as unknown as World;

describe('military save migration', () => {
  it('loads v11 training as already detached people with remaining days intact', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.pop -= 20;
    const army: Army = { id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20, task: 'defend',
      target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0, gatherDays: 2 };
    const raw = JSON.parse(serializeGame({ worldKey: '#army-legacy', clock: { tick: 10, speed: 0 },
      eco, vis: Uint8Array.of(2, 0), scouts: newScouts(), settlers: [], tribes: [], armies: [army], battles: [] })) as Record<string, unknown>;
    raw.version = 11;
    const saved = parseGame(JSON.stringify(raw))!;
    expect(saved.version).toBe(SAVE_VERSION);
    expect(validSaveNeighboursForWorld(saved, world)).toBe(true);
    let armies = restoreArmyOrigins(saved.armies, saved.eco, [], world);
    expect(armies[0]).toMatchObject({ warriors: 20, gatherDays: 2, recruitmentOriginCounts: [{ province: 0, warriors: 20 }] });
    for (let d = 0; d < 2; d++) armies = stepArmies(armies, world, Int16Array.of(1, 0), new Map([[1, new Set([0])]]), () => false).armies;
    expect(armies[0]?.gatherDays).toBeUndefined();
    expect(totalPop(saved.eco) + armies[0]!.warriors).toBe(90);
  });
});
