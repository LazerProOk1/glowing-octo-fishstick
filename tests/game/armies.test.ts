import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import {
  armyViews, disbandArmy, disbandError, marchArmy, marchError, pathDays,
  recruitArmy, recruitError, setArmyTask, stepArmies, stepArmyAttrition,
  type ArmyState,
} from '../../src/game/armies';
import { armyStepDays } from '../../src/game/armyPath';
import { FOOD_PER_PERSON, newEconomy, stepEconomy, totalPop } from '../../src/game/economy';
import { ownersArray } from '../../src/game/owners';
import { stepRelations } from '../../src/game/raids';
import { newScouts } from '../../src/game/scouts';
import { strength, warriors } from '../../src/game/strength';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, ProvinceEdge, World } from '../../src/sim/world/types';
import { stepDay } from '../../src/ui/sessionStep';

function makeWorld(
  edges: number[][],
  biomes: string[] = [],
  riverPairs: [number, number][] = [],
): World {
  const provinces: Province[] = edges.map((neighbors, id) => ({
    id,
    neighbors,
    biome: biomes[id] ?? 'plains',
    isLand: true,
    water: null,
    center: { x: id * 10, y: 0 },
    cellCount: 320,
    coastal: false,
    lakeside: false,
  }));
  const adjacency: ProvinceEdge[] = [];
  const edgesOf: number[][] = edges.map(() => []);
  const riverSet = new Set(riverPairs.map(([a, b]) => (a < b ? `${a}:${b}` : `${b}:${a}`)));
  for (let a = 0; a < edges.length; a++) {
    for (const b of edges[a]!) {
      if (a >= b) continue;
      const idx = adjacency.length;
      const river = riverSet.has(`${a}:${b}`);
      adjacency.push({ a, b, length: 10, riverLength: river ? 6 : 0, river, strait: false });
      edgesOf[a]!.push(idx);
      edgesOf[b]!.push(idx);
    }
  }
  return { params: defaultParams('army-test'), biomes: BASE_BIOMES, provinces, adjacency, edgesOf } as World;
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
    attitude: 0,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    relation: 'peace',
    wars: [],
    allies: [],
    memory: [],
    warEnds: {},
    ...overrides,
  };
}

describe('army recruitment, disband, food and strength', () => {
  it('recruits 10/20/30 warriors, deducts pop and wood, enforces max 3 armies, and disbands back to pop', () => {
    const world = makeWorld([[1], [0]]);
    let state: ArmyState = {
      eco: { ...newEconomy(world, [0, 1]), wood: 10_000 },
      tribes: [],
      armies: [],
      world,
    };
    expect(recruitError(state, 1, 10)).toBeNull();
    const res1 = recruitArmy(state, 0, 30);
    expect(typeof res1).not.toBe('string');
    if (typeof res1 === 'string') throw new Error(res1);
    state = res1;
    expect(state.eco.provinces[0]!.pop).toBe(60); // 90 - 30
    expect(state.eco.wood).toBe(7_000); // 10000 - 3000
    expect(state.armies).toHaveLength(1);
    expect(state.armies[0]).toMatchObject({ owner: 1, province: 0, warriors: 30, startWarriors: 30, task: 'defend' });

    // Province 1 has pop 40 -> after 20 has 20 (<30), cannot recruit again there.
    state = recruitArmy(state, 1, 20) as ArmyState;
    expect(recruitError(state, 1, 10)).toBe('noPeople');

    state = recruitArmy(state, 0, 10) as ArmyState;
    expect(recruitError(state, 0, 10)).toBe('limit'); // Max 3 player armies
    expect(recruitError({ ...state, eco: { ...state.eco, wood: 900 }, armies: [] }, 0, 10)).toBe('noWood');
    expect(recruitError(state, 99, 10)).toBe('notOwn');

    // Disband returns warriors to own province pop after 20 days (returningWarriors list).
    const disbanded = disbandArmy(state, state.armies[0]!.id);
    if (typeof disbanded === 'string') throw new Error(disbanded);
    expect(disbanded.armies).toHaveLength(2);
    expect(disbanded.eco.provinces[0]!.pop).toBe(50); // 90 - 30 - 10 (warriors not yet returned)
    expect(disbanded.eco.returningWarriors).toEqual([{ province: 0, warriors: 30, daysLeft: 20 }]);
    expect(disbandError(disbanded, 999)).toBe('notFound');

    // Cannot disband in non-own province or during battle.
    const abroad = { ...state, armies: [{ ...state.armies[0]!, province: 5 }] };
    expect(disbandError(abroad, abroad.armies[0]!.id)).toBe('notOwn');
    const fighting = { ...state, armies: [{ ...state.armies[0]!, battle: 1 }] };
    expect(disbandError(fighting, fighting.armies[0]!.id)).toBe('inBattle');
  });

  it('feeds warriors from owner food without counting them in totalPop, and adds 1.0 strength per warrior', () => {
    const world = makeWorld([[1], [0]]);
    const eco = newEconomy(world, [0]); // 90 pop, 60000 food (> 50000+54000? no, cap is 104000; 4% spoilage applies over 0 protected)
    const noArmy = stepEconomy(eco, world, 31, true, 0);
    const withArmy = stepEconomy(eco, world, 31, true, 30);
    // 30 warriors eat 3000 food before 4% spoilage -> net difference is 3000 * 96% = 2880.
    expect(withArmy.food).toBe(noArmy.food - Math.round(30 * FOOD_PER_PERSON * 96 / 100));
    expect(totalPop(withArmy)).toBe(totalPop(noArmy));
    expect(withArmy.authority).toBe(noArmy.authority);

    expect(warriors(eco, 0)).toBe(9);
    expect(warriors(eco, 30)).toBe(39);
    expect(strength(eco, 30)).toBe(39 * 1.05);
  });
});

describe('army pathing, movement legality, tasks and attrition', () => {
  it('unlocks orders only after the twentieth day of gathering', () => {
    const world = makeWorld([[1], [0]]);
    const eco = newEconomy(world, [0]);
    const recruited = recruitArmy<ArmyState>({ eco, world, tribes: [], armies: [] }, 0, 20);
    if (typeof recruited === 'string') throw new Error(recruited);
    const owners = Int16Array.of(1, 0);
    const ownSets = new Map([[1, new Set([0])]]);
    const nextDay = (state: ArmyState): ArmyState => ({
      ...state, armies: stepArmies(state.armies, world, owners, ownSets, () => false).armies,
    });
    let state = recruited;
    for (let day = 0; day < 19; day++) state = nextDay(state);
    const id = state.armies[0]!.id;
    expect(state.armies[0]?.gatherDays).toBe(1);
    expect(marchArmy(state, id, 1)).toBe('gathering');
    expect(setArmyTask(state, id, 'home')).toBe(state);

    state = nextDay(state);
    expect(state.armies[0]?.gatherDays).toBeUndefined();
    expect(setArmyTask(state, id, 'home').armies[0]?.task).toBe('home');
    const marching = marchArmy(state, id, 1);
    if (typeof marching === 'string') throw new Error(marching);
    expect(marching.armies[0]?.path).toEqual([1]);
  });

  it('computes exact terrain and river crossing step days', () => {
    const world = makeWorld(
      [[1], [0, 2], [1, 3], [2, 4], [3, 5], [4]],
      ['plains', 'hills', 'mountains', 'forest', 'swamp', 'jungle'],
      [[2, 3]],
    );
    expect(armyStepDays(world, 0, 1)).toBe(6); // hills 4 * 1.5
    expect(armyStepDays(world, 1, 2)).toBe(8); // mountains 4 * 2
    expect(armyStepDays(world, 2, 3)).toBe(7); // forest 5 + river 2
    expect(armyStepDays(world, 3, 4)).toBe(5); // swamp 5
    expect(armyStepDays(world, 4, 5)).toBe(5); // jungle 5

    const state: ArmyState = {
      eco: newEconomy(world, [0]),
      tribes: [],
      armies: [{
        id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20,
        task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
      }],
      world,
    };
    expect(pathDays(state, 1, 5)).toBe(6 + 8 + 7 + 5 + 5);
  });

  it('blocks marching into or through peace/truce/pact land and allows war/free/own land', () => {
    const world = makeWorld([[1], [0, 2], [1, 3], [2]]);
    const peaceTribe = makeTribe(world, 2, [1], { relation: 'peace' });
    const truceTribe = makeTribe(world, 2, [1], { relation: 'truce', truceUntil: 99 });
    const pactTribe = makeTribe(world, 2, [1], { relation: 'peace', pactUntil: 99 });
    const warTribe = makeTribe(world, 2, [1], { relation: 'war', warSince: 0 });
    const baseArmy = {
      id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20,
      task: 'defend' as const, target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    };

    for (const tribe of [peaceTribe, truceTribe, pactTribe]) {
      const s: ArmyState = { eco: newEconomy(world, [0]), tribes: [tribe], armies: [baseArmy], world };
      expect(marchError(s, 1, 1)).toBe('notAllowed');
      expect(marchError(s, 1, 2)).toBe('blocked');
    }

    const warState: ArmyState = { eco: newEconomy(world, [0]), tribes: [warTribe], armies: [baseArmy], world };
    expect(marchError(warState, 1, 2)).toBeNull();
    const marched = marchArmy(warState, 1, 2) as ArmyState;
    expect(marched.armies[0]!.path).toEqual([1, 2]);
    expect(marched.armies[0]!.daysLeft).toBe(4);

    // Check progress selector across days.
    const vis = startVisibility(world, [0]);
    const day1 = stepDay({ eco: marched.eco, vis, scouts: newScouts(), settlers: [], tribes: [...marched.tribes], armies: [...marched.armies], battles: [] }, world, 1);
    expect(armyViews({ armies: day1.armies, world })[0]!.progress).toBe(0.25);
    const day4 = [2, 3, 4].reduce((d, tick) => stepDay(d, world, tick), day1);
    expect(day4.armies[0]!.province).toBe(1);
    expect(day4.armies[0]!.path).toEqual([2]);
    const day8 = [5, 6, 7, 8].reduce((d, tick) => stepDay(d, world, tick), day4);
    expect(day8.armies[0]!.province).toBe(2);
    expect(day8.armies[0]!.path).toEqual([]);
    expect(armyViews({ armies: day8.armies, world })[0]!.progress).toBe(0);
  });

  it('defend intercepts enemy within 3 steps and home returns to nearest own province', () => {
    const world = makeWorld([[1], [0, 2], [1, 3], [2, 4], [3, 5], [4]]);
    const eco = newEconomy(world, [0, 1]);
    const enemy = makeTribe(world, 2, [4, 5], { relation: 'war', warSince: 0 });
    const owners = ownersArray({ eco, tribes: [enemy], vis: new Uint8Array(6) });
    const ownSets = new Map<number, Set<number>>([[1, new Set([0, 1])], [2, new Set([4, 5])]]);
    const warCheck = (a: number, b: number) => a !== b;

    // Enemy at province 3 (adjacent to own province 1? No, 3 is 2 steps from 1, 3 steps from 0;
    // at province 2 enemy IS adjacent to own province 1 and within 2 steps of defender at 0).
    const defFar = stepArmies([
      { id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 2, province: 5, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ], world, owners, ownSets, warCheck);
    expect(defFar.armies[0]!.path).toEqual([]); // Enemy at 5 is neither in/adjacent to own nor within 3 steps

    const defNear = stepArmies([
      { id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 2, province: 2, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ], world, owners, ownSets, warCheck);
    expect(defNear.armies[0]!.target).toBe(2);
    expect(defNear.armies[0]!.path).toEqual([1, 2]);

    // Home task paths back to nearest own province (1).
    const awayState: ArmyState = {
      eco,
      tribes: [enemy],
      armies: [{ id: 1, owner: 1, province: 3, warriors: 20, startWarriors: 20, task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 }],
      world,
    };
    const homing = setArmyTask(awayState, 1, 'home');
    expect(homing.armies[0]!.task).toBe('home');
    expect(homing.armies[0]!.target).toBe(1);
    expect(homing.armies[0]!.path).toEqual([2, 1]);
  });

  it('applies enemy/free land attrition and food shortage attrition, and suppresses raids near armies', () => {
    const world = makeWorld([[1], [0, 2], [1]]);
    const eco = newEconomy(world, [0]);
    const enemy = makeTribe(world, 2, [2], { relation: 'war', warSince: 0 });
    const owners = ownersArray({ eco, tribes: [enemy], vis: new Uint8Array(3) });

    const attr30 = stepArmyAttrition([
      { id: 1, owner: 1, province: 1, warriors: 25, startWarriors: 25, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 1, province: 1, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ], owners, eco, [enemy], 30, false);
    expect(attr30.armies[0]!.warriors).toBe(24); // min 1 when > 20
    expect(attr30.armies[1]!.warriors).toBe(20); // <= 20 takes 0 periodic attrition

    // Food shortage attrition only on foreign/free land (not own land).
    const hungry = stepArmyAttrition([
      { id: 1, owner: 1, province: 2, warriors: 100, startWarriors: 100, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ], owners, { ...eco, food: 0 }, [enemy], 31, true);
    expect(hungry.armies[0]!.warriors).toBe(97); // -3% on food shortage

    // Raids blocked when an army is within 2 steps of the border.
    const w2 = makeWorld([[1], [0]]);
    const e2 = makeTribe(w2, 2, [1], { relation: 'war', warSince: 0 });
    const p2 = newEconomy(w2, [0]);
    const blocked = stepRelations({
      eco: { ...p2, monthsRun: 1 },
      tribes: [e2],
      tick: 31,
      armies: [{ id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 }],
    }, w2);
    expect(blocked.eco.events.some((ev) => ev.kind === 'raid')).toBe(false);
  });
});
