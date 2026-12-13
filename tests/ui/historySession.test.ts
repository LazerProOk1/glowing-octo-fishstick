import { describe, expect, it } from 'vitest';
import { newClock } from '../../src/game/clock';
import { newEconomy } from '../../src/game/economy';
import { eventHistoryDayQ, newHistory } from '../../src/game/history';
import { HISTORY_Q as Q } from '../../src/game/historyPacing';
import { newScouts } from '../../src/game/scouts';
import { startVisibility } from '../../src/game/visibility';
import { stepSessionClock, type DayState } from '../../src/ui/sessionStep';
import { line } from '../game/saveFixtures';

describe('historical clock integration', () => {
  const world = line(8);
  const state = (): DayState => ({
    eco: { ...newEconomy(world, [0]), events: [{ kind: 'settled', province: 0, tick: 0 }] },
    vis: startVisibility(world, [0]), scouts: newScouts(), settlers: [], tribes: [],
  });
  const running = () => ({ ...newClock(), speed: 4, paused: false, history: newHistory() });
  it('advances exactly the committed ticks and not the unused part of an interrupted frame', () => {
    const before = state();
    const result = stepSessionClock(before, world, running(), 1000, (_day, tick) => tick === 2);
    expect(result.clock.tick).toBe(2);
    expect(result.clock.paused).toBe(true);
    expect(result.clock.history?.lastProcessedTick).toBe(2);
    expect(result.clock.history?.historyDayQ).toBe(50 * Q);
    expect(eventHistoryDayQ(result.clock.history!, 0)).toBe(0);
    const paused = stepSessionClock(result.day, world, result.clock, 1000, () => false);
    expect(paused.clock.history).toEqual(result.clock.history);
  });
  it('matches one-tick batches and preserves the economic state', () => {
    const before = state();
    const fast = running();
    const batched = stepSessionClock(before, world, fast, 1000, () => false);
    let single = { day: batched.day, clock: fast };
    // First call starts from the same unadvanced economic state.
    single = stepSessionClock(before, world, fast, 34, () => false);
    for (let i = 1; i < batched.clock.tick; i++) single = stepSessionClock(single.day, world, single.clock, 34, () => false);
    const plain = stepSessionClock(before, world, { ...fast, history: undefined }, 1000, () => false);
    expect(single.clock.history).toEqual(batched.clock.history);
    expect(batched.day).toEqual(plain.day);
  });
});
