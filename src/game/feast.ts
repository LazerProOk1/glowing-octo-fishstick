import { authorityCap, type Economy } from './economy';

export type FeastError = 'noFood' | 'noWood' | 'tooSoon';

export const FEAST_FOOD = 10_000;
export const FEAST_WOOD = 3_000;
export const FEAST_AUTHORITY = 600;
export const FEAST_COOLDOWN_MONTHS = 6;

/** Monthly updates left before the next feast is allowed; 0 means now. */
export function feastWait(eco: Economy): number {
  if (eco.lastFeastMonth === undefined) return 0;
  return Math.max(0, FEAST_COOLDOWN_MONTHS - (eco.monthsRun - eco.lastFeastMonth));
}

export function holdFeast(eco: Economy): Economy | FeastError {
  if (feastWait(eco) > 0) return 'tooSoon';
  if (eco.food < FEAST_FOOD) return 'noFood';
  if (eco.wood < FEAST_WOOD) return 'noWood';
  return {
    ...eco,
    food: eco.food - FEAST_FOOD,
    wood: eco.wood - FEAST_WOOD,
    authority: Math.min(authorityCap(eco), eco.authority + FEAST_AUTHORITY),
    lastFeastMonth: eco.monthsRun,
  };
}
