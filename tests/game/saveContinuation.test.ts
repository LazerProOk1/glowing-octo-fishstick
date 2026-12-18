import { describe, expect, it } from 'vitest';
import { type Army } from '../../src/game/armies';
import { moveConstruction, queueBuilding, stepConstruction } from '../../src/game/construction';
import { newClock } from '../../src/game/clock';
import { newEconomy, totalPop, type Economy } from '../../src/game/economy';
import { capitalOf, controlOf, strengthenControl } from '../../src/game/governance';
import { manpower } from '../../src/game/manpower';
import { orderMuster } from '../../src/game/recruitment';
import { orderRelocation } from '../../src/game/relocation';
import { parseGame, serializeGame, type GameSnapshot } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { newStats } from '../../src/game/stats';
import { initializeTribeResearch } from '../../src/game/tech/integration';
import { newResearch, selectResearch } from '../../src/game/tech/state';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { initialSessionHistory, stampSessionEvents, stepSessionHistory } from '../../src/ui/sessionHistory';
import { restoreSessionState, type RestoredSession } from '../../src/ui/sessionRestore';
import { endedVictoryContinuation } from '../../src/ui/outcomeModel';
import { stepDays, stepSessionClock } from '../../src/ui/sessionStep';
import { line } from './saveFixtures';

const world = line(24);
const must = <T>(value: T | string | null): T => {
  if (value === null || typeof value === 'string') throw Error(String(value));
  return value;
};
function nation(eco: Economy): Tribe {
  return { id: 2, name: 'Neighbour', colour: 0, eco, settlers: [], kin: false, parent: null,
    attitude: 0, met: false, lastGiftMonth: -99, lastTradeMonth: -99, grudge: 0,
    relation: 'peace', wars: [], allies: [], memory: [], warEnds: {} };
}
function advance(state: RestoredSession, days: number): RestoredSession {
  let history = state.clock.history;
  const day = stepDays(state.day, world, state.clock.tick, days, updated => {
    history = stepSessionHistory(history, updated);
    return false;
  });
  return { day, clock: { ...state.clock, tick: state.clock.tick + days, history } };
}
function snapshot(state: RestoredSession): GameSnapshot {
  const { day, clock } = state;
  return { ...day, worldKey: 'continuation', clock: { tick: clock.tick, speed: clock.speed }, history: clock.history };
}
function load(state: RestoredSession): RestoredSession {
  return must(restoreSessionState(must(parseGame(serializeGame(snapshot(state)))), world));
}
function initial(): RestoredSession {
  const eco: Economy = { ...newEconomy(world, [0, 1, 2, 3]), capitalId: 1, food: 100_000, wood: 30_000, authority: 5000,
    research: must(selectResearch(newResearch(), 'economy', 'S04')) };
  eco.provinces[2] = { ...eco.provinces[2]!, pop: 45 };
  eco.provinces[3] = { ...eco.provinces[3]!, control: 45 };
  const queued = must(queueBuilding(must(queueBuilding(eco, world, 0, 0, 'farm')), world, 1, 0, 'granary'));
  const other = initializeTribeResearch(nation(newEconomy(world, [20, 21, 22])), world, 0);
  const tribes = [other];
  return { day: { eco: queued, vis: startVisibility(world, [0, 1, 2, 3]), scouts: newScouts(), settlers: [], tribes,
    armies: [], battles: [], stats: newStats(queued), outcome: null }, clock: { ...newClock(), history: initialSessionHistory(tribes) } };
}

describe('full session save continuation', () => {
  it('resumes all simultaneous orders and historical time exactly at a non-month boundary', () => {
    const first = advance(initial(), 31);
    const { day, clock } = first;
    const farm = day.eco.constructionQueue?.find(o => o.building === 'farm');
    const granary = day.eco.constructionQueue?.find(o => o.building === 'granary');
    expect(farm?.doneDays).toBeGreaterThan(0);
    expect(granary?.doneDays).toBe(0);
    const reordered = moveConstruction(day.eco, granary!.id, 0);
    expect(reordered.constructionQueue?.map(o => o.id)).toEqual([granary!.id, farm!.id]);
    const strengthened = must(strengthenControl(reordered, world, 3, clock.tick));
    const ordered = must(orderMuster(strengthened, day, 1, 0, 20));
    const moving = must(orderRelocation(ordered, world, { home: 2, target: 0, requested: 15, allowOvercrowding: true }, clock.tick));
    const history = stampSessionEvents(clock.history, moving, day.tribes);
    const mid = advance({ day: { ...day, eco: moving }, clock: { ...clock, history } }, 3);
    const order = mid.day.eco.musterOrders?.[0];
    expect(order?.phase).toBe('gathering');
    expect(order?.gathered).toBeGreaterThan(0);
    expect(order?.gathered).toBeLessThan(20);
    const group = mid.day.eco.relocationGroups?.[0];
    expect(group?.elapsedDays).toBe(3);
    expect(group?.foodCarry).toBeGreaterThanOrEqual(0);
    expect(mid.day.eco.constructionQueue?.map(o => o.id)).toEqual([granary!.id, farm!.id]);
    expect(mid.day.eco.constructionQueue?.[0]?.doneDays).toBe(3);
    expect(mid.day.eco.research?.active.economy).toBe('S04');
    expect(mid.day.eco.research?.progress.S04).toBeGreaterThan(0);
    expect(mid.day.tribes[0]?.eco.research).toBeDefined();
    expect(capitalOf(mid.day.eco)).toBe(1);
    expect(mid.day.eco.provinces.find(p => p.id === 3)?.lastControlActionTick).toBe(31);
    expect(controlOf(mid.day.eco.provinces.find(p => p.id === 3)!)).toBeLessThan(100);

    const restored = load(mid);
    expect(restored).toEqual(mid);
    expect(manpower(restored.day.eco, restored.day.armies, 1)).toEqual(manpower(mid.day.eco, mid.day.armies, 1));
    const continuous = advance(mid, 150);
    const resumed = advance(restored, 150);
    expect(resumed).toEqual(continuous);
    expect(resumed.day.eco.musterOrders).toEqual([]);
    expect(resumed.day.eco.relocationGroups).toEqual([]);
    expect(resumed.day.eco.constructionQueue).toEqual([]);
    expect(resumed.day.eco.provinces[0]?.slots[0]?.building).toBe('farm');
    expect(resumed.day.eco.provinces[0]?.slots[0]?.monthsLeft).toBe(0);
    expect(resumed.day.eco.provinces[1]?.slots[0]?.monthsLeft).toBe(0);
    expect(resumed.day.armies.some(a => a.owner === 1 && a.warriors > 0)).toBe(true);
    // A second round trip also exercises completed orders and the newer history stamps.
    expect(load(resumed)).toEqual(resumed);
  });
});

describe('v11–v14 migration without replaying costs or departures', () => {
  for (const version of [11, 12, 13, 14]) {
    it(`loads v${version} with already paid legacy construction and gathering army`, () => {
      const strip = (eco: Economy): Economy => {
        const old = { ...eco, provinces: eco.provinces.map(p => {
          const copy = { ...p };
          delete copy.control; delete copy.lowControlMonths; delete copy.lastControlActionTick; delete copy.lastMilitiaTick;
          return copy;
        }) };
        delete old.capitalId; delete old.research; delete old.constructionQueue;
        delete old.musterOrders; delete old.nextMusterId; delete old.relocationGroups; delete old.nextRelocationId;
        return old;
      };
      const player = newEconomy(world, [0, 1, 2]);
      player.monthsRun = 3;
      player.wood = 14_000; // 20,000 before paying for the farm and 20 soldiers.
      player.provinces[0] = { ...player.provinces[0]!, pop: 70,
        slots: [{ building: 'farm', monthsLeft: 1 }, ...player.provinces[0]!.slots.slice(1)] };
      const ai = newEconomy(world, [20, 21, 22]);
      ai.monthsRun = 3;
      ai.wood = 5000;
      ai.provinces[0] = { ...ai.provinces[0]!, slots: [{ building: 'granary', monthsLeft: 2 }, ...ai.provinces[0]!.slots.slice(1)] };
      const army: Army = { id: 1, owner: 1, province: 0, warriors: 20, startWarriors: 20, task: 'defend',
        target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0, gatherDays: 3 };
      const before: GameSnapshot = { worldKey: 'legacy', clock: { tick: 93, speed: 2 }, eco: strip(player),
        tribes: [nation(strip(ai))], armies: [army], battles: [], vis: startVisibility(world, [0, 1, 2]),
        scouts: newScouts(), settlers: [], stats: newStats(player) };
      const raw = JSON.parse(serializeGame(before)) as Record<string, unknown>;
      raw.version = version;
      if (version === 11) delete raw.history;
      const saved = must(parseGame(JSON.stringify(raw)));
      const restored = must(restoreSessionState(saved, world));
      const { eco, armies, tribes } = restored.day;
      expect(eco.wood).toBe(player.wood);
      expect(eco.food).toBe(player.food);
      expect(eco.authority).toBe(player.authority);
      expect(totalPop(eco)).toBe(totalPop(player));
      expect(manpower(eco, armies, 1).population).toBe(totalPop(player) + 20);
      expect(armies).toEqual([{ ...army, kind: 'regular', recruitmentOriginCounts: [{ province: 0, warriors: 20 }] }]);
      expect(eco.musterOrders).toBeUndefined();
      expect(eco.relocationGroups).toBeUndefined();
      expect(eco.constructionQueue).toEqual([{ id: 1, province: 0, slot: 0, building: 'farm',
        totalDays: 60, doneDays: 30, paidWood: 4000, paidStone: 0 }]);
      expect(tribes[0]?.eco.wood).toBe(ai.wood);
      expect(totalPop(tribes[0]!.eco)).toBe(totalPop(ai));
      expect(tribes[0]?.eco.constructionQueue?.[0]).toMatchObject({ doneDays: 30, paidWood: 5000 });
      expect(eco.research).toEqual(newResearch());
      expect(capitalOf(eco)).toBe(0);
      expect(eco.provinces.every(p => controlOf(p) === 100)).toBe(true);
      const ready = advance(restored, 3);
      expect(ready.day.armies[0]?.gatherDays).toBeUndefined();
      expect(ready.day.armies[0]?.warriors).toBe(20);
      expect(totalPop(ready.day.eco)).toBe(totalPop(player));
      expect(ready.day.eco.wood).toBe(player.wood);
      let built = eco;
      for (let tick = 94; tick < 124; tick++) built = stepConstruction(built, tick);
      expect(built.provinces[0]?.slots[0]?.monthsLeft).toBe(0);
      expect(built.wood).toBe(player.wood);
      expect(load(restored)).toEqual(restored);
    });
  }
});

describe('terminal defeat saves', () => {
  it('restores a completed campaign with no land, but rejects a live campaign with no land', () => {
    const start = initial();
    const eco = { ...start.day.eco, provinces: [], constructionQueue: [] };
    delete eco.capitalId;
    const state: RestoredSession = {
      ...start, day: { ...start.day, eco, outcome: { kind: 'defeat', reason: 'noLand' } },
    };
    const saved = must(parseGame(serializeGame(snapshot(state))));
    expect(restoreSessionState(saved, world)?.day.outcome).toEqual({ kind: 'defeat', reason: 'noLand' });
    expect(restoreSessionState({ ...saved, outcome: null }, world)).toBeNull();
    expect(restoreSessionState({ ...saved, eco: start.day.eco }, world)).toBeNull();
  });
});

describe('landless continuation of a previously won campaign', () => {
  const prior = { kind: 'victory' as const, reason: 'land' as const, tick: 0 };
  const lostSave = () => {
    const start = initial();
    const eco = { ...start.day.eco, provinces: [], constructionQueue: [], events: [prior] };
    delete eco.capitalId;
    return { ...start, day: { ...start.day, eco, outcome: { kind: 'victory' as const, reason: 'land' as const } } };
  };
  it('restores a pre-fix won save without fabricating a second outcome or losing the original event', () => {
    const restored = load(lostSave());
    expect(restored.day.outcome).toEqual({ kind: 'victory', reason: 'land' });
    expect(restored.day.eco.events).toContainEqual(prior);
    expect(restored.day.eco.events.some(e => e.kind === 'defeat')).toBe(false);
    expect(load(restored).day.eco.events).toEqual(restored.day.eco.events);
  });
  it('can stop on the exact landless day at maximum speed without re-awarding victory', () => {
    const old = lostSave();
    const result = stepSessionClock(old.day, world, { ...old.clock, paused: false, speed: 4 }, 250,
      day => endedVictoryContinuation(day.outcome, day.eco.provinces.length));
    expect(result.clock).toMatchObject({ tick: 1, paused: true, carryMs: 0 });
    expect(result.day.eco.events.filter(e => e.kind === 'victory')).toEqual([prior]);
    expect(result.day.eco.events.some(e => e.kind === 'defeat')).toBe(false);
  });
});
