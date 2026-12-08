import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import type { Army } from '../../src/game/armies';
import { stepBattles, type Battle } from '../../src/game/battles';
import { newEconomy } from '../../src/game/economy';
import { ownersArray } from '../../src/game/owners';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, ProvinceEdge, World } from '../../src/sim/world/types';
import { eventRow } from '../../src/ui/eventFeed';
import { logEntries } from '../../src/ui/logModel';

function battleWorld(biome = 'plains', river = false): World {
  const provinces: Province[] = [0, 1, 2].map((id) => ({
    id,
    neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 3),
    biome: id === 1 ? biome : 'plains',
    isLand: true,
    water: null,
    center: { x: id * 10, y: 0 },
    cellCount: 320,
    coastal: false,
    lakeside: false,
  }));
  const adjacency: ProvinceEdge[] = [
    { a: 0, b: 1, length: 10, riverLength: river ? 6 : 0, river, strait: false },
    { a: 1, b: 2, length: 10, riverLength: 0, river: false, strait: false },
  ];
  const edgesOf = [[0], [0, 1], [1]];
  return { params: defaultParams('battle-test'), biomes: BASE_BIOMES, provinces, adjacency, edgesOf } as World;
}

function makeTribe(world: World, id: number, provinces: number[]): Tribe {
  return {
    id,
    name: `Tribe ${id}`,
    colour: id - 2,
    eco: newEconomy(world, provinces),
    settlers: [],
    kin: false,
    parent: null,
    attitude: -60,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    relation: 'war',
    warSince: 0,
  };
}

describe('battles math, terrain, river, break and reports', () => {
  it('applies hills +25%, mountains +50%, forest +10% to defender and river -20% to attacker for first 3 days', () => {
    // 1000 vs 1000 in hills across river:
    // Defender power = 1000 * 1.25 = 1250 -> attacker loses ceil(1250 * 4 / 1000) = 5 on day 1.
    // Attacker power (days < 3) = 1000 * 0.8 = 800 -> defender loses ceil(800 * 4 / 1000) = 4 on day 1.
    const world = battleWorld('hills', true);
    const eco = newEconomy(world, [0]);
    const tribe = makeTribe(world, 2, [1, 2]);
    const owners = ownersArray({ eco, tribes: [tribe], vis: new Uint8Array(3) });
    const ownSets = new Map<number, Set<number>>([[1, new Set([0])], [2, new Set([1, 2])]]);
    const warCheck = (a: number, b: number) => a !== b;

    const armies: Army[] = [
      { id: 1, owner: 1, province: 1, warriors: 1000, startWarriors: 1000, task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 2, province: 1, warriors: 1000, startWarriors: 1000, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ];
    let step = stepBattles({
      armies,
      battles: [],
      world,
      owners,
      tribes: [tribe],
      ownSets,
      warCheck,
      arrivedFrom: new Map([[1, 0]]),
      tick: 1,
      attritionProvinces: new Set(),
    });
    expect(step.events).toEqual([{ kind: 'battleStarted', tick: 1, province: 1, enemy: 2 }]);
    expect(step.battles[0]).toMatchObject({ river: true, terrain: 'hills', days: 1 });
    expect(step.armies.find((a) => a.id === 1)!.warriors).toBe(995); // lost 5
    expect(step.armies.find((a) => a.id === 2)!.warriors).toBe(996); // lost 4

    // Days 2 and 3 still have river penalty; day 4 does not!
    for (const tick of [2, 3]) {
      step = stepBattles({
        armies: step.armies, battles: step.battles, world, owners, tribes: [tribe],
        ownSets, warCheck, arrivedFrom: new Map(), tick, attritionProvinces: new Set(),
      });
    }
    const defBeforeDay4 = step.armies.find((a) => a.id === 2)!.warriors;
    const attBeforeDay4 = step.armies.find((a) => a.id === 1)!.warriors;
    step = stepBattles({
      armies: step.armies, battles: step.battles, world, owners, tribes: [tribe],
      ownSets, warCheck, arrivedFrom: new Map(), tick: 4, attritionProvinces: new Set(),
    });
    const defAfterDay4 = step.armies.find((a) => a.id === 2)!.warriors;
    // Without river penalty: attPower = attBeforeDay4 (around 985) -> ceil(985 * 4 / 1000) = 4
    expect(defBeforeDay4 - defAfterDay4).toBe(Math.ceil(attBeforeDay4 * 4 / 1000));

    // Check mountains (+50%) and forest (+10%) on 1000v1000.
    for (const [biome, expectedLoss] of [['mountains', 6], ['forest', 5]] as const) {
      const w = battleWorld(biome, false);
      const res = stepBattles({
        armies, battles: [], world: w, owners, tribes: [tribe], ownSets, warCheck,
        arrivedFrom: new Map([[1, 0]]), tick: 1, attritionProvinces: new Set(),
      });
      expect(res.armies.find((a) => a.id === 1)!.warriors).toBe(1000 - expectedLoss);
    }
  });

  it('breaks when warriors < 40% of battle start, retreats to nearest own province with -10%, and formats report', () => {
    const world = battleWorld('hills', true);
    const eco = newEconomy(world, [0]);
    const tribe = makeTribe(world, 2, [1, 2]);
    const owners = ownersArray({ eco, tribes: [tribe], vis: new Uint8Array(3) });
    const ownSets = new Map<number, Set<number>>([[1, new Set([0])], [2, new Set([1, 2])]]);
    const warCheck = (a: number, b: number) => a !== b;

    // 50 player attackers vs 200 hills defenders across river -> player loses and breaks < 20.
    let armies: Army[] = [
      { id: 1, owner: 1, province: 1, warriors: 50, startWarriors: 50, task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 2, province: 1, warriors: 200, startWarriors: 200, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ];
    let battles: Battle[] = [];
    let endedTick = 0;
    const allEvents = [];
    for (let tick = 1; tick <= 60; tick++) {
      const res = stepBattles({
        armies, battles, world, owners, tribes: [tribe], ownSets, warCheck,
        arrivedFrom: tick === 1 ? new Map([[1, 0]]) : new Map(),
        tick,
        attritionProvinces: new Set(),
      });
      armies = res.armies;
      battles = res.battles;
      allEvents.push(...res.events);
      if (res.events.some((e) => e.kind === 'battleEnded')) {
        endedTick = tick;
        break;
      }
    }
    expect(endedTick).toBeGreaterThan(0);
    expect(battles).toEqual([]);
    const retreated = armies.find((a) => a.id === 1)!;
    expect(retreated.province).toBe(0); // retreated to nearest own province
    expect(retreated.battle).toBeNull();
    expect(retreated.warriors).toBeLessThan(20); // <40% of 50 minus 10% retreat loss

    const endEvent = allEvents.find((e) => e.kind === 'battleEnded');
    expect(endEvent?.kind).toBe('battleEnded');
    if (endEvent?.kind !== 'battleEnded') throw new Error('expected battleEnded');
    expect(endEvent.report.winner).toBe(2);
    expect(endEvent.report.reasons).toEqual({
      ours: ['riverCrossing'],
      theirs: ['outnumbered', 'terrainHills'],
    });

    const row = eventRow(endEvent, world.params.seed, [tribe]);
    expect(row.text).toContain('Поражение');
    expect(row.text).toContain('враг держал холмы (+25 %)');
    expect(row.text).toContain('переправа через реку (−20 %)');
    expect(row.text).toContain('их было в 4 раза больше');

    const logRows = logEntries([
      ...allEvents,
      { kind: 'provinceCaptured', tick: endedTick + 1, province: 1, from: 2 },
      { kind: 'provinceLost', tick: endedTick + 2, province: 0, by: 2 },
      { kind: 'tribeDestroyed', tick: endedTick + 3, tribe: 2, by: 1 },
    ], world.params.seed, 'key', [tribe]);
    expect(logRows).toHaveLength(4); // battleEnded + capture + loss + destroyed are key toasts/entries
  });
});
