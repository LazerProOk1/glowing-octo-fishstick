import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { GATHER_DAYS, marchArmy, recruitArmy, WOOD_PER_WARRIOR, type Army } from '../../src/game/armies';
import { PEACE_WARRIOR_PERCENT, stepArmyAi, WAR_WARRIOR_PERCENT } from '../../src/game/armyAi';
import { newEconomy, totalPop } from '../../src/game/economy';
import { declareWar, WAR_COST } from '../../src/game/relations';
import { newScouts } from '../../src/game/scouts';
import { pickStartGroup } from '../../src/game/start';
import { musterByOwner } from '../../src/game/strength';
import { spawnTribes, type Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepDay, type DayState } from '../../src/ui/sessionStep';

function graphWorld(edges: number[][]): World {
  const provinces: Province[] = edges.map((neighbors, id) => ({
    id,
    neighbors,
    biome: 'plains',
    isLand: true,
    water: null,
    center: { x: id * 10, y: 0 },
    cellCount: 320,
    coastal: false,
    lakeside: false,
  }));
  return { params: defaultParams('ai-army'), biomes: BASE_BIOMES, provinces, adjacency: [], edgesOf: provinces.map(() => []) } as unknown as World;
}

function makeTribe(world: World, id: number, provinces: number[], overrides: Partial<Tribe> = {}): Tribe {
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
    wars: [],
    allies: [],
    memory: [],
    warEnds: {},
    ...overrides,
  };
}

describe('AI army decisions', () => {
  it(`recruits up to ${WAR_WARRIOR_PERCENT}% pop across at most 2 armies in biggest province at war, and disbands to ${PEACE_WARRIOR_PERCENT}% at peace`, () => {
    const world = graphWorld([[1], [0, 2], [1, 3], [2]]);
    const eco = newEconomy(world, [0]);
    const tribe = makeTribe(world, 2, [2, 3], { relation: 'war' });
    tribe.eco.provinces[0]!.pop = 100;
    tribe.eco.provinces[1]!.pop = 50;
    tribe.eco.wood = 5000;

    // WAR_WARRIOR_PERCENT of 150 warriors, split into at most 2 armies in province 2 (biggest).
    const expectedWar = Math.floor(150 * WAR_WARRIOR_PERCENT / 100);
    const warStep = stepArmyAi({ eco, tribes: [tribe], armies: [], world });
    const aiArmies = warStep.armies.filter((a) => a.owner === 2);
    expect(aiArmies.length).toBeGreaterThanOrEqual(1);
    expect(aiArmies.length).toBeLessThanOrEqual(2);
    expect(aiArmies.every((a) => a.province === 2)).toBe(true);
    expect(aiArmies.reduce((sum, a) => sum + a.warriors, 0)).toBe(expectedWar);
    expect(aiArmies.every((a) => a.gatherDays === GATHER_DAYS)).toBe(true);
    expect(musterByOwner(warStep.armies).get(2)).toEqual({ ready: 0, gathering: expectedWar });
    expect(totalPop(tribe.eco)).toBe(150);
    expect(tribe.eco.wood).toBe(5000);
    const recruitedEco = warStep.tribes[0]!.eco;
    expect(recruitedEco.provinces.map(({ pop }) => pop)).toEqual([100 - expectedWar, 50]);
    expect(recruitedEco.wood).toBe(5000 - expectedWar * WOOD_PER_WARRIOR);

    // At peace, disbands excess back down to PEACE_WARRIOR_PERCENT of pop.
    const peaceTribe: Tribe = { ...warStep.tribes[0]!, relation: 'peace' };
    const peaceStep = stepArmyAi({ eco, tribes: [peaceTribe], armies: warStep.armies, world });
    const popNow = totalPop(peaceStep.tribes[0]!.eco);
    const leftWarriors = peaceStep.armies.reduce((sum, a) => sum + a.warriors, 0);
    expect(leftWarriors).toBeLessThanOrEqual(Math.floor(popNow * PEACE_WARRIOR_PERCENT / 100) + 1);
  });

  it('targets weakest enemy army within 6 steps, prefers undefended player provinces, and retreats when outnumbered 2x', () => {
    // 0 (player defended), 1 (player undefended, >3 steps from player army), 2 (AI), 3 (player army weak), 4 (AI army)
    // Graph: 0-2-1, 2-3, 2-4. So province 1 is 2 steps from 0, not undefended by 3-step rule.
    // Change graph to make province 1 >3 steps from player army: 0-2-3-1 (3 steps), still not enough.
    // Use 0-2-3-4-1 (4 steps) to make province 1 undefended.
    const world = graphWorld([[2], [4], [0, 3], [2, 4], [3, 1]]);
    const eco = newEconomy(world, [0, 1]);
    const tribe = makeTribe(world, 2, [2], { relation: 'war' });
    const armies: Army[] = [
      { id: 1, owner: 1, province: 0, warriors: 40, startWarriors: 40, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 1, province: 3, warriors: 10, startWarriors: 10, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 3, owner: 2, province: 2, warriors: 18, startWarriors: 18, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ];
    // Weakest enemy army within 6 steps is at province 3 (10 < 2*18).
    const step1 = stepArmyAi({ eco, tribes: [tribe], armies, world });
    expect(step1.armies.find((a) => a.id === 3)!.target).toBe(3);

    // Without weak enemy armies in range, prefers undefended player province 1 (no player army within 3 steps).
    const step2 = stepArmyAi({ eco, tribes: [tribe], armies: [armies[0]!, armies[2]!], world });
    expect(step2.armies.find((a) => a.id === 3)!.target).toBe(1);

    // In enemy land (province 0) when outnumbered >= 2x locally, retreats home.
    // AI army at province 0 (player land), player army at province 0 (same province).
    const outnumbered: Army[] = [
      { id: 1, owner: 1, province: 0, warriors: 50, startWarriors: 50, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 3, owner: 2, province: 0, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ];
    const step3 = stepArmyAi({ eco, tribes: [tribe], armies: outnumbered, world });
    expect(step3.armies.find((a) => a.id === 3)!.task).toBe('home');
  });
});

function runWarBot(world: World, years: number) {
  const start = pickStartGroup(world);
  let state: DayState & { tribes: Tribe[]; armies: Army[]; battles: never[] } = {
    eco: newEconomy(world, start),
    tribes: spawnTribes(world, start).map((t) => ({ ...t, attitude: -60, met: true })),
    scouts: newScouts(),
    settlers: [],
    vis: startVisibility(world, start),
    armies: [],
    battles: [],
  };
  let battlesEnded = 0;
  let captures = 0;
  let tribesDestroyed = 0;
  const failures: string[] = [];

  for (let tick = 1; tick <= years * 365; tick++) {
    const prevMonth = state.eco.monthsRun;
    state = stepDay(state, world, tick) as typeof state;
    const newMonth = state.eco.monthsRun !== prevMonth;

    for (const ev of state.eco.events) {
      if (ev.tick !== tick) continue;
      if (ev.kind === 'battleEnded') battlesEnded++;
      if (ev.kind === 'provinceCaptured') captures++;
      if (ev.kind === 'tribeDestroyed') tribesDestroyed++;
    }

    if (state.eco.pending !== null) {
      state.eco = { ...state.eco, pending: null };
    }

    if (newMonth && state.eco.monthsRun % 3 === 0) {
      // Declare war on a neighbour if not at war yet.
      if (!state.tribes.some((t) => t.relation === 'war') && state.eco.authority >= WAR_COST && state.tribes.length > 0) {
        const targetTribe = state.tribes.find((t) => t.relation === 'peace' && (t.pactUntil ?? 0) <= state.eco.monthsRun);
        if (targetTribe) {
          const warRes = declareWar({ eco: state.eco, tribes: state.tribes, tick, armies: state.armies }, targetTribe.id);
          if (typeof warRes !== 'string') {
            state.eco = warRes.eco;
            state.tribes = warRes.tribes;
          }
        }
      }
      // Player bot recruits up to 3 armies and marches on warring enemy provinces.
      const bigProv = state.eco.provinces.slice().sort((a, b) => b.pop - a.pop || a.id - b.id)[0];
      if (bigProv && state.armies.filter((a) => a.owner === 1).length < 3 && bigProv.pop >= 40 && state.eco.wood >= 3000) {
        const rec = recruitArmy({ ...state, world, tick }, bigProv.id, 30);
        if (typeof rec !== 'string') {
          state.eco = rec.eco;
          state.armies = rec.armies;
        }
      }
      const warEnemy = state.tribes.find((t) => t.relation === 'war' && t.eco.provinces.length > 0);
      if (warEnemy) {
        const targetProv = warEnemy.eco.provinces[0]!.id;
        for (const army of state.armies) {
          if (army.owner === 1 && army.battle === null && army.path.length === 0) {
            const marched = marchArmy({ ...state, world, tick }, army.id, targetProv);
            if (typeof marched !== 'string') state.armies = marched.armies;
          }
        }
      }
      for (const a of state.armies) {
        if (!Number.isInteger(a.warriors) || a.warriors <= 0) failures.push(`invalid army ${a.id}`);
      }
    }
  }
  return { state, battlesEnded, captures, tribesDestroyed, failures };
}

describe('scripted war bot & performance', () => {
  it.each(['1', '2'])('runs 30 years of scripted war deterministically on seed %s', (seed) => {
    const params = defaultParams(seed);
    params.options.size = 'small';
    const world = generateWorld(params);
    const run = runWarBot(world, 30);
    console.log(`Seed ${seed} war bot (30y): battles=${run.battlesEnded}, captures=${run.captures}, destroyed=${run.tribesDestroyed}, remainingTribes=${run.state.tribes.length}`);
    expect(run.failures).toEqual([]);
    expect(run.battlesEnded).toBeGreaterThan(0);
    expect(run.captures + run.tribesDestroyed).toBeGreaterThan(0);
    if (seed === '1') {
      const repeat = runWarBot(world, 30);
      expect(repeat.battlesEnded).toBe(run.battlesEnded);
      expect(repeat.captures).toBe(run.captures);
      expect(repeat.tribesDestroyed).toBe(run.tribesDestroyed);
      expect(repeat.state.armies).toEqual(run.state.armies);
    }
  }, 60_000);

  it('runs 20 tribes x 50 years with wars within performance budget', () => {
    const width = 100;
    const height = 50;
    const provinces: Province[] = Array.from({ length: width * height }, (_, id) => {
      const x = id % width;
      const y = Math.floor(id / width);
      const neighbors: number[] = [];
      if (x > 0) neighbors.push(id - 1);
      if (x + 1 < width) neighbors.push(id + 1);
      if (y > 0) neighbors.push(id - width);
      if (y + 1 < height) neighbors.push(id + width);
      return {
        id, isLand: true, water: null, cellCount: 300, center: { x, y },
        biome: 'plains', neighbors, coastal: false, lakeside: false,
      };
    });
    const world: World = {
      params: defaultParams('war-perf'), w: width, h: height,
      height: new Float32Array(), temperature: new Float32Array(), moisture: new Float32Array(), arcana: new Float32Array(),
      biomes: BASE_BIOMES, biome: new Uint8Array(), riverMask: new Uint8Array(), rivers: [],
      provinceOf: new Uint16Array(), provinces, adjacency: [], edgesOf: provinces.map(() => []),
    };
    const start = [0, 1, width];
    let tribes = spawnTribes(world, start);
    expect(tribes).toHaveLength(20);
    // Put neighbouring pairs at war from day 1 to exercise full army AI & battles.
    tribes = tribes.map((t, i) => {
      const rival = tribes[i ^ 1];
      if (!rival || rival.id === t.id) return t;
      return { ...t, wars: [rival.id], warEnds: { [rival.id]: 600 } };
    });
    let state: DayState = {
      eco: newEconomy(world, start),
      tribes,
      scouts: newScouts(),
      settlers: [],
      vis: startVisibility(world, start),
      armies: [],
      battles: [],
    };
    const t0 = performance.now();
    for (let tick = 1; tick <= 50 * 365; tick++) {
      state = stepDay(state, world, tick);
      if (state.eco.pending !== null) state.eco = { ...state.eco, pending: null };
    }
    const elapsedMs = performance.now() - t0;
    console.log(`Perf 20 tribes x 50 years with wars: ${Math.round(elapsedMs)} ms`);
    expect(elapsedMs).toBeLessThan(15_000);
  }, 60_000);
});
