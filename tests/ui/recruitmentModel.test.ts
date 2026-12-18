import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { recruitArmy, type Army, type ArmyState } from '../../src/game/armies';
import { monthBreakdown } from '../../src/game/breakdown';
import type { Tribe } from '../../src/game/tribes';
import { newEconomy, foodProjection } from '../../src/game/economy';
import { projectMusters } from '../../src/game/recruitment';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';
import { militaryForecastLine, militaryFoodForecast, militaryStrengthHint, militarySummary, recruitmentPreview } from '../../src/ui/recruitmentModel';

const world = { params: defaultParams('muster-preview'), biomes: BASE_BIOMES,
  provinces: [{ id: 0, cellCount: 320, biome: 'plains', isLand: true, neighbors: [], center: { x: 0, y: 0 }, coastal: false, lakeside: false }],
  adjacency: [], edgesOf: [[]],
} as unknown as World;

describe('military forecast text', () => {
  it('shows whole food units and the actual calendar month of the minimum', () => {
    const stock = [58802, 47099, 47100, ...Array.from({ length: 8 }, () => 50000), 48099];
    expect(militaryForecastLine({ stock, firstShortage: null, minimum: 47099 }, 0))
      .toBe('Через год: 480 (минимум 470 в мае).');
  });

  it('uses the earliest exact minimum and wraps December into January', () => {
    const stock = [100099, 100099, ...Array.from({ length: 10 }, () => 120098)];
    expect(militaryForecastLine({ stock, firstShortage: null, minimum: 100099 }, 275))
      .toBe('Через год: 1\u202f200 (минимум 1\u202f000 в январе).');
  });

  it('does not present a fictitious annual stock after depletion', () => {
    const stock = [40099, 0, ...Array.from({ length: 10 }, () => null)];
    expect(militaryForecastLine({ stock, firstShortage: 2, minimum: 0 }, 275))
      .toBe('Еда закончится в феврале (через 2 мес.).');
    expect(militaryForecastLine({ stock, firstShortage: 0, minimum: 0 }, 275))
      .toBe('Запас еды уже исчерпан.');
  });

  it('warns even when the first shortage is exactly at the end of the year', () => {
    const stock = [...Array.from({ length: 11 }, () => 199), 0];
    expect(militaryForecastLine({ stock, firstShortage: 12, minimum: 0 }, 0))
      .toBe('Еда закончится в марте (через 12 мес.).');
  });

  it('formats the projection of all reserved recruits, not only people already gathered', () => {
    const eco = newEconomy(world, [0]);
    const state: ArmyState = { world, eco, armies: [], tribes: [] };
    const preview = recruitmentPreview(state, 0, 20, 0);
    expect(preview).not.toBeNull();
    if (!preview) throw Error('recruitment failed');
    const order = { id: 1, province: 0, requested: 20, gathered: 0, gatherCarry: 0,
      trainingDaysLeft: 20, phase: 'gathering' as const, paidWood: 2000 };
    const ordered = { ...state, eco: { ...eco, wood: eco.wood - 2000, musterOrders: [order], nextMusterId: 2 } };
    const forecast = militaryFoodForecast(ordered, 0);
    const projected = projectMusters(ordered.eco, 0);
    const path = foodProjection(projected.eco, world, 0, 12, projected.warriors);
    expect(preview.stock).toEqual(Array.from({ length: 12 }, (_, i) => path[i] === undefined ? null : Math.max(0, path[i]!)));
    expect(militaryForecastLine(preview, 0)).toBe(militaryForecastLine(forecast, 0));
    expect(preview.after).toBe(70);
  });
});

function treaty(id: number, payer: 'player' | 'tribe', until: number, food: number): Tribe {
  return { id, name: null, colour: id, kin: false, parent: null, settlers: [],
    attitude: 0, lastGiftMonth: -99, met: true, eco: newEconomy(world, []), tribute: { payer, until, food } };
}

it('includes both signed outgoing schedules through their individual expiry months, never expected incoming food', () => {
  const eco = { ...newEconomy(world, [0]), monthsRun: 12, food: 90000 };
  const tribes = [treaty(2, 'player', 13, 4200), treaty(3, 'player', 15, 2500),
    treaty(4, 'tribe', 24, 70000), treaty(5, 'player', 12, 40000)];
  const state: ArmyState = { eco, world, tribes, armies: [] };
  const tick = 365;
  // The calendar is independent of treaty dates. Pay both in the first month, then just the
  // longer agreement for its two remaining months. Never assume that our debtor can pay us.
  const expectedPayments = [6700, 2500, 2500];
  const order = recruitArmy(state, 0, 20);
  if (typeof order === 'string') throw Error(order);
  const projected = projectMusters(order.eco, 0);
  const before = monthBreakdown(eco, world, tick).food.total;
  const after = monthBreakdown(projected.eco, world, tick, projected.warriors).food.total;
  const expected = (economy: ArmyState['eco'], warriors = 0) => {
    const path = foodProjection(economy, world, tick, 12, warriors, expectedPayments);
    expect(path).toHaveLength(12);
    expect(path[11]).toBeGreaterThan(0);
    return path;
  };
  expect(militaryFoodForecast(state, tick).stock).toEqual(expected(eco));
  expect(recruitmentPreview(state, 0, 20, tick)).toMatchObject({
    stock: expected(projected.eco, projected.warriors), food: after - 6700, foodDelta: after - before,
  });
});

it('does not pay more signed tribute than available food in the one-month recruitment estimate', () => {
  const eco = { ...newEconomy(world, [0]), monthsRun: 12, food: 50000 };
  const state: ArmyState = { eco, world, tribes: [treaty(2, 'player', 13, 900000)], armies: [] };
  expect(recruitmentPreview(state, 0, 20, 365)).toMatchObject({
    food: -50000, foodDelta: 0, firstShortage: 1, minimum: 0, stock: [0, ...Array.from({ length: 11 }, () => null)],
  });
});

it('explains the actual readiness formula including militia weighting and territory bonus', () => {
  const eco = newEconomy(world, [0]);
  eco.provinces[0]!.pop = 100;
  const army = (id: number, count: number, extra: Partial<Army> = {}): Army => ({
    id, owner: 1, province: 0, warriors: count, startWarriors: count, task: 'defend',
    target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0, ...extra,
  });
  const state: ArmyState = { eco, world, tribes: [], armies: [
    army(1, 10), army(2, 3, { kind: 'militia' }), army(3, 20, { gatherDays: 10 }), army(4, 50, { owner: 2 }),
  ] };
  expect(militarySummary(state).strength).toBe(22.05);
  expect(militaryStrengthHint(state)).toBe('Готовые воины: 10. Действующее ополчение: 3 × 60%. Вместе, с округлением вниз: 11. Расчётный резерв: 10 (10% мирных жителей). Бонус к сумме: +5% (5% за поселение, до 50%). Сбор, обучение и возвращение не учитываются.');
});
