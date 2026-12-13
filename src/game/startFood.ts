import type { World } from '../sim/world/types';
import { FOOD_PER_PERSON, foodProjection, report, totalPop, type Economy } from './economy';

/** The same starting reserve requirement for every owner, before construction or research.
 * Selection is a one-off campaign operation; never call this from the daily simulation.
 */
export function hasSafeStartingFood(eco: Economy, world: World): boolean {
  if (eco.provinces.some(p => report(world, p, 'summer').cap < p.pop)) return false;
  const reserve = totalPop(eco) * FOOD_PER_PERSON;
  const path = foodProjection(eco, world, 0);
  return path.length === 12 && path.every(stock => stock > reserve);
}
