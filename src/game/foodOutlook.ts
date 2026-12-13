import type { World } from '../sim/world/types';
import { dateOfTick } from './calendar';
import { foodProjection, type Economy } from './economy';
import type { Tribe } from './tribes';

/**
 * The food store over the next twelve monthly updates. Months are calendar months (1–12) of the
 * update; `emptyMonth` is when the store first runs dry, null when it lasts the whole year;
 * `lowest` (hundredths) is the smallest stock on the way and `lowestMonth` when it happens.
 */
export interface FoodOutlook {
  emptyMonth: number | null;
  monthsUntilEmpty: number | null;
  lowest: number;
  lowestMonth: number;
  /** Lowest projected stock in a winter month within the next twelve updates; null if stopped earlier. */
  winterMinimum: { stock: number; month: number } | null;
}

/** Conservative forecast: outgoing signed payments only, without assuming that debtors can pay.
 * The final payment is due on the expiry boundary, as in the actual relation step.
 */
export function playerFoodPayments(tribes: readonly Tribe[], month: number): number[] | undefined {
  let payments: number[] | undefined;
  for (const { tribute } of tribes) {
    if (!tribute || tribute.payer !== 'player' || tribute.until <= month || tribute.food <= 0) continue;
    payments ??= Array.from({ length: 12 }, () => 0);
    for (let i = 0; i < Math.min(12, tribute.until - month); i++) payments[i]! += tribute.food;
  }
  return payments;
}

export function foodOutlook(eco: Economy, world: World, tick: number, armyWarriors = 0,
  outgoingPayments?: readonly number[],
): FoodOutlook {
  const { month } = dateOfTick(tick);
  const monthAt = (elapsed: number): number => (month + elapsed) % 12 + 1;
  const path = foodProjection(eco, world, tick, 12, armyWarriors, outgoingPayments);
  let lowest = path[0] ?? eco.food;
  let lowestAt = 0;
  let winterMinimum: FoodOutlook['winterMinimum'] = null;
  for (const [elapsed, food] of path.entries()) {
    if (food < lowest) {
      lowest = food;
      lowestAt = elapsed;
    }
    const projectedMonth = monthAt(elapsed);
    if (projectedMonth === 12 || projectedMonth <= 2) {
      const stock = Math.max(0, food);
      if (winterMinimum === null || stock < winterMinimum.stock) winterMinimum = { stock, month: projectedMonth };
    }
  }
  const empty = path.findIndex((food) => food <= 0);
  return {
    // An empty store is empty now, in the current month.
    emptyMonth: eco.food <= 0 ? month : empty < 0 ? null : monthAt(empty),
    monthsUntilEmpty: eco.food <= 0 ? 0 : empty < 0 ? null : empty + 1,
    lowest: Math.max(0, lowest),
    lowestMonth: monthAt(lowestAt), winterMinimum,
  };
}
