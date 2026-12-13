import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import type { Army } from '../../src/game/armies';
import { newClock, SPEEDS } from '../../src/game/clock';
import { foodProjection, newEconomy } from '../../src/game/economy';
import { newScouts } from '../../src/game/scouts';
import type { Tribe } from '../../src/game/tribes';
import { EXPLORED, startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepSessionClock } from '../../src/ui/sessionStep';
import { invasionDays, ThreatMonitor } from '../../src/ui/threatAlerts';

const provinces: Province[] = [0, 1, 2].map((id) => ({
  id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 3), biome: 'plains', isLand: true,
  water: null, center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('threat'), biomes: BASE_BIOMES, provinces, adjacency: [], edgesOf: [[], [], []] } as unknown as World;
const enemy: Army = {
  owner: 2, id: 1, province: 1, warriors: 30, startWarriors: 30, task: 'march', target: null,
  path: [], daysLeft: 0, battle: null, occupyDays: 0,
};
const tribe: Tribe = {
  id: 2, name: null, colour: 0, eco: newEconomy(world, [2]), settlers: [], kin: false,
  parent: null, attitude: -50, met: true, relation: 'war', lastGiftMonth: -99, lastTradeMonth: -99,
};
const state = {
  eco: newEconomy(world, [0, 1]), tribes: [tribe], armies: [enemy], vis: startVisibility(world, [0, 1]),
  scouts: newScouts(), settlers: [],
};

describe('occupation warning', () => {
  it('pauses on the very first day of occupation at x30, resumes without repeated pauses, clears on capture', () => {
    const monitor = new ThreatMonitor();
    const fast = { ...newClock(), speed: SPEEDS.length - 1, paused: false };
    const checked: { tick: number; occupation: number; paused: boolean }[] = [];
    const warn = (day: Parameters<typeof invasionDays>[0], tick: number) => {
      const paused = monitor.check(day, world, tick);
      checked.push({ tick, occupation: day.armies[0]?.occupyDays ?? 0, paused });
      return paused;
    };
    let result = stepSessionClock(state, world, fast, 1_000, warn);
    // The first two days are combat with the four local militia, not occupation.
    expect(checked).toEqual([
      { tick: 1, occupation: 0, paused: false },
      { tick: 2, occupation: 0, paused: false },
      { tick: 3, occupation: 1, paused: true },
    ]);
    expect(result.clock).toMatchObject({ tick: 3, paused: true, carryMs: 0 });
    expect(result.day.armies[0]?.occupyDays).toBe(1);
    expect(monitor.invasionRows(state.eco.seed)[0]?.text).toContain('19 дн.');
    result = stepSessionClock(result.day, world, { ...result.clock, paused: false }, 1_000, warn);
    expect(result.clock).toMatchObject({ tick: 11, paused: false });
    expect(result.day.armies[0]?.occupyDays).toBe(9);
    for (let i = 0; i < 2; i++) result = stepSessionClock(result.day, world, result.clock, 1_000, warn);
    expect(result.clock).toMatchObject({ tick: 27, paused: false });
    expect(checked.filter(entry => entry.paused).map(entry => entry.tick)).toEqual([3]);
    expect(result.day.eco.provinces.map(({ id }) => id)).toEqual([0]);
    expect(monitor.invasionRows(state.eco.seed)).toEqual([]);
  });

  it('ignores fog, ongoing battles, retreat and peace; an optional invasion pause can be disabled', () => {
    const monitor = new ThreatMonitor();
    monitor.pauseInvasion = false;
    const active = { ...state, armies: [{ ...enemy, occupyDays: 5 }] };
    expect(monitor.check(active, world, 5)).toBe(false);
    expect(invasionDays(active).get(1)).toBe(15);
    expect(invasionDays({ ...active, vis: Uint8Array.of(2, EXPLORED, 2) }).size).toBe(0);
    expect(invasionDays({ ...active, armies: [{ ...enemy, occupyDays: 5, battle: 1 }] }).size).toBe(0);
    expect(invasionDays({ ...active, armies: [{ ...enemy, occupyDays: 5, path: [2] }] }).size).toBe(0);
    monitor.check({ ...active, tribes: [{ ...tribe, relation: 'peace' }] }, world, 5);
    expect(monitor.invasionRows(state.eco.seed)).toEqual([]);
  });
});

it('can pause for newly imminent shortages even at x30, without pausing again during the same risk', () => {
  const monitor = new ThreatMonitor();
  monitor.pauseFood = true;
  const fast = { ...newClock(), speed: SPEEDS.length - 1, paused: false };
  const warn = (day: Parameters<typeof invasionDays>[0], tick: number) => monitor.check(day, world, tick);
  const eco = { ...state.eco, food: 5_000, provinces: state.eco.provinces.map((p) => ({ ...p, way: null })) };
  const result = stepSessionClock({ ...state, eco, armies: [], tribes: [] }, world, fast, 1_000, warn);
  expect(result.clock).toMatchObject({ tick: 1, paused: true });
  expect(result.day.eco.food).toBe(5_000);
  expect(monitor.foodWarning).toContain('Риск голода');
  const next = stepSessionClock(result.day, world, { ...result.clock, paused: false }, 1_000, warn);
  expect(next.clock).toMatchObject({ tick: 9, paused: false });
  const recovered = { ...result.day, eco: { ...eco, food: 100_000 } };
  monitor.check(recovered, world, 9);
  expect(monitor.foodWarning).toBeNull();
  expect(monitor.check(result.day, world, 9)).toBe(true);
});

it('warns about a future winter shortage without consuming the optional imminent-risk pause', () => {
  const monitor = new ThreatMonitor();
  monitor.pauseFood = true;
  const eco = { ...state.eco, monthsRun: 5, food: 100_000, provinces: state.eco.provinces.map(p => ({ ...p, way: null })) };
  const tribute = { ...tribe, relation: 'peace' as const, tribute: { payer: 'player' as const, food: 3_000, until: 12 } };
  // August: the first shortage is still more than three months away.
  expect(monitor.check({ ...state, eco, armies: [], tribes: [tribute] }, world, 153)).toBe(false);
  expect(monitor.foodWarning).toContain('Зимний минимум: 0 в феврале');
  expect(monitor.foodWarning).toContain('дани');
  const november = { ...eco, monthsRun: 8, food: foodProjection(eco, world, 153, 3, 0, [3000, 3000, 3000])[2]! };
  expect(monitor.check({ ...state, eco: november, armies: [], tribes: [tribute] }, world, 245)).toBe(true);
  expect(monitor.check({ ...state, eco: november, armies: [], tribes: [tribute] }, world, 246)).toBe(false);
});
