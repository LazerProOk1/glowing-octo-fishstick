import { describe, expect, it } from 'vitest';
import { queueBuilding, stepConstruction } from '../../src/game/construction';
import { newEconomy } from '../../src/game/economy';
import { parseGame, serializeGame, SAVE_VERSION } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { line, played } from './saveFixtures';

describe('construction save compatibility', () => {
  it('round-trips paid player and AI queues and resumes exact progress without a second charge', () => {
    const world = line(8);
    const state = played();
    const queued = queueBuilding({ ...newEconomy(world, [0, 1]), wood: 20_000 }, world, 0, 0, 'farm');
    const ai = queueBuilding(state.tribes[0]!.eco, world, 6, 0, 'granary');
    if (typeof queued === 'string' || typeof ai === 'string') throw new Error('placement');
    const partial = stepConstruction(queued, 91);
    const snapshot = { ...state, clock: { tick: 91, speed: 0 }, eco: partial,
      tribes: [{ ...state.tribes[0]!, eco: ai }], settlers: [], scouts: newScouts() };
    const saved = parseGame(serializeGame(snapshot));
    expect(saved?.version).toBe(SAVE_VERSION);
    expect(saved?.eco).toEqual(partial);
    expect(saved?.tribes?.[0]?.eco).toEqual(ai);
    let resumed = saved!.eco;
    let direct = partial;
    for (let tick = 92; tick <= 150; tick++) {
      resumed = stepConstruction(resumed, tick);
      direct = stepConstruction(direct, tick);
    }
    expect(resumed).toEqual(direct);
    expect(resumed.wood).toBe(partial.wood);
    expect(resumed.events).toContainEqual({ kind: 'built', tick: 150, province: 0, building: 'farm' });
  });

  it('migrates legacy paid slots for both owners, preserving completed buildings and stocks', () => {
    const world = line(8);
    const state = played();
    const legacy = { ...newEconomy(world, [0]), wood: 2345,
      provinces: [{ ...newEconomy(world, [0]).provinces[0]!,
        slots: [{ building: 'farm' as const, monthsLeft: 1 }, { building: 'housing' as const, monthsLeft: 0 }] }] };
    const tribe = state.tribes[0]!;
    const ai = { ...tribe.eco, provinces: tribe.eco.provinces.map((p, i) => i === 0
      ? { ...p, slots: [{ building: 'granary' as const, monthsLeft: 2 }, ...p.slots.slice(1)] } : p) };
    const saved = parseGame(serializeGame({ ...state, eco: legacy, tribes: [{ ...tribe, eco: ai }] }));
    expect(saved?.eco.wood).toBe(2345);
    expect(saved?.eco.provinces).toEqual(legacy.provinces);
    expect(saved?.eco.constructionQueue).toEqual([{ id: 1, province: 0, slot: 0, building: 'farm',
      totalDays: 60, doneDays: 30, paidWood: 4000, paidStone: 0 }]);
    expect(saved?.tribes?.[0]?.eco.constructionQueue?.[0]).toMatchObject({ totalDays: 90, doneDays: 30, paidWood: 5000 });
    let resumed = saved!.eco;
    for (let tick = 91; tick <= 119; tick++) resumed = stepConstruction(resumed, tick);
    expect(resumed.provinces[0]?.slots[0]?.monthsLeft).toBe(1);
    resumed = stepConstruction(resumed, 120);
    expect(resumed.provinces[0]?.slots).toEqual([{ building: 'farm', monthsLeft: 0 }, { building: 'housing', monthsLeft: 0 }]);
    expect(resumed.wood).toBe(2345);
  });

  it('rejects broken reservations, invalid progress and inflated paid prices', () => {
    const state = played();
    const world = line(8);
    const eco = queueBuilding({ ...newEconomy(world, [0]), wood: 20_000 }, world, 0, 0, 'farm');
    if (typeof eco === 'string') throw new Error(eco);
    const order = eco.constructionQueue![0]!;
    for (const constructionQueue of [
      [], [order, order], [{ ...order, province: 5 }], [{ ...order, slot: 5 }],
      [{ ...order, doneDays: 60 }], [{ ...order, paidWood: 9000 }],
      [{ ...order, building: 'granary' as const }],
    ]) {
      expect(parseGame(serializeGame({ ...state, eco: { ...eco, constructionQueue } }))).toBeNull();
    }
  });
});
