import { describe, expect, it } from 'vitest';
import { newClock } from '../../src/game/clock';
import { newEconomy } from '../../src/game/economy';
import { eventHistoryDayQ, newHistory } from '../../src/game/history';
import { HISTORY_Q as Q } from '../../src/game/historyPacing';
import { newScouts } from '../../src/game/scouts';
import { startVisibility } from '../../src/game/visibility';
import { stepSessionClock, type DayState } from '../../src/ui/sessionStep';
import { line, played } from '../game/saveFixtures';
import { newResearch } from '../../src/game/tech/state';
import { newStats } from '../../src/game/stats';
import { initialSessionHistory, stepSessionHistory } from '../../src/ui/sessionHistory';
import type { SteppedDayState } from '../../src/ui/sessionStep';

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
    let single = stepSessionClock(before, world, fast, 34, () => false);
    for (let i = 1; i < batched.clock.tick; i++) single = stepSessionClock(single.day, world, single.clock, 34, () => false);
    const plain = stepSessionClock(before, world, { ...fast, history: undefined }, 1000, () => false);
    expect(single.clock.history).toEqual(batched.clock.history);
    expect(batched.day).toEqual(plain.day);
  });
});

describe('world research drives historical acceleration', () => {
  it('accelerates early Bronze Age consensus, even for an undiscovered founder', () => {
    const snapshot = played();
    const neighbours = [
      { ...snapshot.tribes[0]!, id: 2, met: false },
      { ...snapshot.tribes[0]!, id: 3, met: true },
    ];
    // A real completed technology map, including the Bronze Age gateway.
    const bronze = { ...newResearch(), completed: {
      S01: 1, S02: 2, S03: 3, S04: 4, S05: 5, S06: 6, S07: 7, S08: 8, S09: 9, S10: 10, B01: 31,
    } };
    const base: SteppedDayState = {
      eco: { ...snapshot.eco, events: [], research: newResearch() },
      tribes: neighbours.map(t => ({ ...t, eco: { ...t.eco, events: [], research: newResearch() } })),
      vis: snapshot.vis, scouts: snapshot.scouts, settlers: [], armies: [], battles: [],
      stats: newStats(snapshot.eco), outcome: null,
    };
    const leader = { ...base, eco: { ...base.eco, research: bronze } };
    const developed = { ...leader, tribes: base.tribes.map(t => ({ ...t, eco: { ...t.eco, research: bronze } })) };
    let normal = initialSessionHistory(neighbours);
    let alone = normal;
    let ahead = normal;
    for (let tick = 1; tick <= 62; tick++) {
      normal = stepSessionHistory(normal, base);
      alone = stepSessionHistory(alone, tick < 31 ? base : leader);
      ahead = stepSessionHistory(ahead, tick < 31 ? base : developed);
      if (tick === 31) {
        expect(ahead.consensusEra).toBe(1);
        expect(ahead.boostQ).toBe(Q); // New consensus takes effect on the next day.
      }
    }
    expect(normal.consensusEra).toBe(0);
    expect(alone.consensusEra).toBe(0);
    expect(alone.historyDayQ).toBe(normal.historyDayQ);
    expect(alone.boostQ).toBe(normal.boostQ);
    expect(ahead.consensusEra).toBe(1);
    expect(ahead.founderRecords.map(r => r.highestEra)).toEqual([1, 1, 1]);
    expect(ahead.boostQ).toBeGreaterThan(Q);
    expect(ahead.historyDayQ).toBeGreaterThan(normal.historyDayQ);
    expect(ahead.lastProcessedTick).toBe(normal.lastProcessedTick);
  });
});
