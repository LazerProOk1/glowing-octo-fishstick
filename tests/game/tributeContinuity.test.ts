import { describe, expect, it } from 'vitest';
import { foodProjection, newEconomy } from '../../src/game/economy';
import { playerFoodPayments } from '../../src/game/foodOutlook';
import { GOALS } from '../../src/game/goals';
import { victoryProgress } from '../../src/game/outcome';
import { parseGame, serializeGame } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { eventRow } from '../../src/ui/eventFeed';
import { restoreSessionState } from '../../src/ui/sessionRestore';
import { stepDays, type SteppedDayState } from '../../src/ui/sessionStep';
import { line } from './saveFixtures';

// A deterministic, bounded contact map. Local production is simulated, not supplied by the test.
const raw = line(12);
const world = { ...raw, adjacency: [], edgesOf: raw.provinces.map(() => []) };
const inRate = 400, outRate = 700;
function rival(id: number, province: number): Tribe {
  return { id, name: 'Rival ' + id, origin: province, colour: id - 2, parent: null, kin: false,
    met: true, attitude: 80, lastGiftMonth: -99, settlers: [],
    eco: { ...newEconomy(world, [province]), monthsRun: 22, food: 55_000 } };
}
function reload(state: SteppedDayState, tick: number) {
  const save = parseGame(serializeGame({ ...state, worldKey: '#seed=1', clock: { tick, speed: 2 } }));
  const session = save && restoreSessionState(save, world);
  if (!session) throw new Error('Production save/restore rejected a live treaty');
  return session.day;
}
function setup() {
  const eco = { ...newEconomy(world, [0]), food: 50_000, monthsRun: 22, goalsDone: GOALS.map(g => g.id) };
  const debtor = { ...rival(2, 4), tribute: { payer: 'tribe' as const, until: 25, food: inRate }, tributeMonths: 22 };
  const second = { ...rival(3, 7), tributeMonths: 24 };
  const splinter = { ...rival(4, 10), name: null, kin: true, parent: 1,
    tribute: { payer: 'player' as const, until: 24, food: outRate } };
  const day = stepDays({ eco, vis: startVisibility(world, [0]), scouts: newScouts(), settlers: [],
    tribes: [debtor, second, splinter] }, world, 701, 0);
  return reload(day, 701);
}
function serial(state: SteppedDayState, tick: number): unknown {
  return JSON.parse(serializeGame({ ...state, worldKey: '#seed=1', clock: { tick, speed: 2 } }));
}
function ended(state: SteppedDayState) { return state.eco.events.filter(e => e.kind === 'tributeEnds'); }
function measure(state: SteppedDayState, startTick: number, next: number, expectedIncoming: number, expectedOutgoing: number) {
  const payments = playerFoodPayments(state.tribes, state.eco.monthsRun);
  expect(payments?.[0] ?? 0).toBe(expectedOutgoing);
  const conservative = foodProjection(state.eco, world, startTick, 1, 0, payments)[0]!;
  const actual = stepDays(state, world, startTick, next - startTick);
  expect(actual.eco.food).toBe(conservative + expectedIncoming);
  expect(actual.stats.tributesReceived - state.stats.tributesReceived).toBe(expectedIncoming);
  return actual;
}

describe('harvest, distinct treaty expiries, save/load, notification and victory share one month boundary', () => {
  it('resumes before each last payment; 23 is insufficient, 24 wins, 25 does not duplicate victory', () => {
    const start = setup();
    const feb = measure(start, 701, 702, inRate, outRate);
    expect(feb.eco.monthsRun).toBe(23);
    expect(feb.tribes[0]?.tributeMonths).toBe(23);
    expect(feb.outcome).toBeNull();
    expect(victoryProgress({ ...feb, world })).toMatchObject({ rivalsOnLandmass: 2, rivalsSubdued: 1 });
    expect(ended(feb)).toEqual([]);
    const marchEve = stepDays(feb, world, 702, 27);
    const march = measure(reload(marchEve, 729), 729, 730, inRate, outRate);
    expect(serial(march, 730)).toEqual(serial(stepDays(marchEve, world, 729, 1), 730));
    expect(march.tribes[0]?.tributeMonths).toBe(24);
    expect(march.tribes[2]?.tribute).toBeUndefined();
    expect(march.outcome).toEqual({ kind: 'victory', reason: 'subdued' });
    expect(ended(march)).toEqual([{ kind: 'tributeEnds', tick: 730, tribe: 4, payer: 'player' }]);
    expect(eventRow(ended(march)[0]!, '1', march.tribes).text).toContain('Мы больше не платим');
    const aprilEve = stepDays(march, world, 730, 30);
    const april = measure(reload(aprilEve, 760), 760, 761, inRate, 0);
    expect(serial(april, 761)).toEqual(serial(stepDays(aprilEve, world, 760, 1), 761));
    expect(april.tribes[0]?.tributeMonths).toBe(25);
    expect(april.tribes[0]?.tribute).toBeUndefined();
    expect(ended(april)).toHaveLength(2);
    expect(ended(april)[1]).toEqual({ kind: 'tributeEnds', tick: 761, tribe: 2, payer: 'tribe' });
    expect(eventRow(ended(april)[1]!, '1', april.tribes).text).toContain('больше не платит нам');
    const may = measure(april, 761, 791, 0, 0);
    expect(may.tribes[0]?.tributeMonths).toBe(25);
    expect(ended(may)).toHaveLength(2);
    expect(may.eco.events.filter(e => e.kind === 'victory')).toHaveLength(1);
  });
  it('an insolvent debtor does not contribute imaginary winter food or an earned month', () => {
    const start = setup();
    const debtor = start.tribes[0]!;
    start.tribes[0] = { ...debtor, eco: { ...debtor.eco, food: 0,
      provinces: debtor.eco.provinces.map(p => ({ ...p, way: null })) } };
    const feb = measure(start, 701, 702, 0, outRate);
    expect(feb.tribes[0]?.tributeMonths).toBe(22);
    expect(feb.outcome).toBeNull();
  });
});
