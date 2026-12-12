import type { World } from '../sim/world/types';
import { dateOfTick } from './calendar';
import { foodProjection, type Economy } from './economy';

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
}

export function foodOutlook(eco: Economy, world: World, tick: number, armyWarriors = 0): FoodOutlook {
  const { month } = dateOfTick(tick);
  const monthAt = (elapsed: number): number => (month + elapsed) % 12 + 1;
  const path = foodProjection(eco, world, tick, 12, armyWarriors);
  let lowest = path[0] ?? eco.food;
  let lowestAt = 0;
  path.forEach((food, elapsed) => {
    if (food < lowest) {
      lowest = food;
      lowestAt = elapsed;
    }
  });
  const empty = path.findIndex((food) => food <= 0);
  return {
    // An empty store is empty now, in the current month.
    emptyMonth: eco.food <= 0 ? month : empty < 0 ? null : monthAt(empty),
    monthsUntilEmpty: eco.food <= 0 ? 0 : empty < 0 ? null : empty + 1,
    lowest: Math.max(0, lowest),
    lowestMonth: monthAt(lowestAt),
  };
}
